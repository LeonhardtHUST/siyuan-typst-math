#!/usr/bin/env python3
"""Verify the pinned local ZIP/source pair without extracting or publishing either.

Run from the repository root. Public availability and legal acceptance are
explicitly outside this gate. The known compiler/renderer build provenance is
validated; this tool does not rebuild the WASM.
"""

import argparse
import hashlib
import json
import re
import subprocess
import sys
import tarfile
import tomllib
import zipfile
import zlib
from pathlib import Path, PurePosixPath


MPL = {
    "resvg-0.43.0", "usvg-0.43.0", "rpds-1.1.1", "archery-1.2.1", "option-ext-0.2.0",
}
HY_PH = "a3d18dada329f0893c55d56b456877472234304ce9c63480325dfe9ce211e257"
TOP = "e105-rc3-warning-source/"
BASE = "typst.ts-6b489ea8-corresponding-source"
HEX = re.compile(r"[a-f0-9]{64}")


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def hash_file(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def safe_members(archive, prefix):
    seen = set()
    for member in archive:
        name = member.name
        parts = PurePosixPath(name).parts
        require(parts and name == "/".join(parts) and parts[0] == prefix
                and all(p not in (".", "..") for p in parts) and "\\" not in name,
                f"unsafe archive path: {name}")
        require(name not in seen and (member.isfile() or member.isdir()), f"duplicate or nonregular member: {name}")
        seen.add(name)
        yield member


def zip_read(archive, name, maximum):
    info = archive.getinfo(name)
    require(info.file_size <= maximum, f"oversize ZIP member: {name}")
    return archive.read(info)


def bounded_gunzip(data, expected):
    decoder = zlib.decompressobj(16 + zlib.MAX_WBITS)
    output = decoder.decompress(data, expected + 1)
    require(len(output) == expected and decoder.eof and not decoder.unused_data,
            "gzip transport does not decode to the declared size")
    return output


def bounded_brotli(data, expected):
    try:
        import brotli  # type: ignore[import-not-found]
    except ImportError:
        # CI images may not ship the Python brotli module; Node is guaranteed by
        # the release workflow and its zlib exposes the same decoder.
        script = (
            "const z=require('zlib');const chunks=[];"
            "process.stdin.on('data',d=>chunks.push(d)).on('end',()=>{"
            "const out=z.brotliDecompressSync(Buffer.concat(chunks),"
            f"{{maxOutputLength:{expected}}});"
            "process.stdout.write(out);});"
        )
        result = subprocess.run(["node", "-e", script], input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        require(result.returncode == 0, "Brotli transport decode failed (python brotli and Node both unavailable)")
        output = result.stdout
    else:
        output = brotli.decompress(data)
    require(len(output) == expected, "Brotli transport does not decode to the declared size")
    return output


def read_locked_asset(archive, path, locked, maximum):
    """Read a pinned runtime asset from a raw or packed release ZIP.

    A packed release replaces the raw file with its transport plus
    `asset-storage.json`; this gate still has to prove the shipped binary bytes
    before it can pair the package with the corresponding source offer.
    """
    try:
        data = zip_read(archive, path, maximum)
    except KeyError:
        storage = json.loads(zip_read(archive, "asset-storage.json", 1 << 20))
        entries = {entry["path"]: entry for entry in storage.get("assets", [])}
        entry = entries.get(path)
        require(entry is not None, f"missing asset entry for {path}")
        require(entry["rawSize"] == locked["size"] and entry["rawSha256"] == locked["sha256"],
                f"asset identity differs from the lock: {path}")
        transport = zip_read(archive, entry["transport"]["path"], maximum * 2)
        require(len(transport) == entry["transport"]["size"]
                and sha(transport) == entry["transport"]["sha256"],
                f"transport digest mismatch: {path}")
        codec = entry["transport"]["codec"]
        if codec == "gzip":
            data = bounded_gunzip(transport, entry["rawSize"])
        elif codec == "br":
            data = bounded_brotli(transport, entry["rawSize"])
        else:
            raise ValueError(f"unsupported transport codec {codec!r}: {path}")
        require(sha(data) == entry["rawSha256"], f"decoded transport differs from the manifest: {path}")
    require(len(data) == locked["size"] and sha(data) == locked["sha256"],
            f"asset differs from pinned lock: {path}")
    return data


def run(package, supplement):
    with zipfile.ZipFile(package) as zip_file:
        names = zip_file.namelist()
        require(len(set(names)) == len(names), "duplicate ZIP member")
        manifest_path = "licenses/typst-sdk/COMPILER-REBUILD.json"
        manifest_bytes = zip_read(zip_file, manifest_path, 65536)
        require(manifest_bytes == Path("public", manifest_path).read_bytes(), "bundled compiler manifest differs from reviewed source")
        manifest = json.loads(manifest_bytes)
        require(manifest["schemaVersion"] == 1 and manifest["sourceSupplement"]["filename"] == supplement.name, "unrecognized supplement")
        expected = manifest["sourceSupplement"]["sha256"]
        require(HEX.fullmatch(expected) and hash_file(supplement) == expected, "supplement digest mismatch")
        compiler = manifest["compiler"]
        locked = {a["path"]: a for a in json.loads(Path("scripts/assets-lock.json").read_bytes())["assets"]}
        wasm = {}
        for name in ("typst_ts_web_compiler_bg.wasm", "typst_ts_renderer_bg.wasm"):
            path = f"wasm/{name}"
            data = read_locked_asset(zip_file, path, locked[path], 32 * 1024 * 1024)
            digest = sha(data)
            require(digest == locked[path]["sha256"], f"WASM differs from pinned lock: {path}")
            wasm[path] = digest
        require(wasm[compiler["path"]] == compiler["sha256"], "compiler provenance differs from ZIP")
        notes = zip_read(zip_file, "RELEASE_NOTES.md", 65536).decode()
        urls = re.findall(r"https://crates\.io/api/v1/crates/([a-z0-9_-]+)/([0-9.]+)/download", notes)
        require(len(urls) == len(MPL) and {f"{n}-{v}" for n, v in urls} == MPL, "missing versioned MPL source notice")
        attr_base = "licenses/wasm-third-party/csl-attribution/"
        notices = {
            f"{attr_base}SOURCE.json": 2 * 1024 * 1024,
            f"{attr_base}ATTRIBUTION.md": 2 * 1024 * 1024,
            "licenses/wasm-third-party/THIRD-PARTY-LICENSES.txt": 8 * 1024 * 1024,
        }
        for path, maximum in notices.items():
            require(zip_read(zip_file, path, maximum) == Path("public", path).read_bytes(), f"bundled notice differs from reviewed source: {path}")
        attribution = json.loads(zip_read(zip_file, f"{attr_base}SOURCE.json", notices[f"{attr_base}SOURCE.json"]))
        require(len(attribution["entries"]) == 81 and len(attribution["locales"]) == 56, "incomplete CSL attribution")

    wanted = {
        compiler["sourcePatch"]: compiler["sourcePatchSha256"],
        "patches/typst_ts_web_compiler.mjs": compiler["glueSha256BeforeCspTransform"],
        "supplemental/hyph-sk.tex": HY_PH,
    }
    outer_count = 0
    items = {}
    with tarfile.open(supplement, "r:gz") as outer:
        for m in safe_members(outer, TOP.rstrip("/")):
            outer_count += 1
            path = m.name.removeprefix(TOP)
            if path not in wanted and path != f"{BASE}.tar.gz":
                continue
            require(m.isfile(), f"source member is not a file: {path}")
            with outer.extractfile(m) as stream:
                items[path] = hashlib.file_digest(stream, "sha256").hexdigest()
        require(all(items.get(k) == v for k, v in wanted.items()), "patch, glue or GPL hyphenation source digest mismatch")
        require(items.get(f"{BASE}.tar.gz") == manifest["buildInputs"]["baseCorrespondingSourceArchiveSha256"], "nested archive digest mismatch")
        vendor_records = {}
        vendor_files = {crate: {} for crate in MPL}
        nested_count = 0
        lock_digest = None
        lock_packages = {}
        # Read the authenticated nested source archive through the tar stream;
        # no path is copied to disk or interpreted as executable.
        nested_member = outer.getmember(f"{TOP}{BASE}.tar.gz")
        with outer.extractfile(nested_member) as source_stream, tarfile.open(fileobj=source_stream, mode="r|gz") as nested:
            for m in safe_members(nested, BASE):
                nested_count += 1
                path = m.name.removeprefix(f"{BASE}/")
                if path == "src/typst.ts/Cargo.lock":
                    require(m.isfile() and m.size < 1024 * 1024, "invalid Cargo.lock member")
                    with nested.extractfile(m) as stream:
                        lock_data = stream.read()
                    lock_digest = sha(lock_data)
                    lock_packages = {f"{p['name']}-{p['version']}": p.get("checksum")
                                     for p in tomllib.loads(lock_data.decode())["package"]}
                parts = path.split("/", 2)
                if len(parts) != 3 or parts[0] != "vendor" or parts[1] not in MPL or not m.isfile():
                    continue
                _, crate, relative = parts
                with nested.extractfile(m) as stream:
                    if relative == ".cargo-checksum.json":
                        require(m.size < 1024 * 1024, "invalid crate checksum manifest")
                        checked = json.load(stream)
                        require(HEX.fullmatch(checked.get("package", "")) and checked["files"], "empty crate checksum manifest")
                        vendor_records[crate] = checked
                    else:
                        vendor_files[crate][relative] = hashlib.file_digest(stream, "sha256").hexdigest()
        require(set(vendor_records) == MPL, "source archive does not include all five MPL crate manifests")
        require(lock_digest == compiler["cargoLockSha256"], "Cargo.lock provenance mismatch")
        for crate, rec in vendor_records.items():
            require(rec["package"] == lock_packages.get(crate), f"crate checksum differs from Cargo.lock: {crate}")
            require(rec["files"] == vendor_files[crate], f"missing, unexpected, or changed crate source files: {crate}")
    return {
        "pass": True,
        "packageSha256": hash_file(package),
        "supplementSha256": expected,
        "wasm": wasm,
        "checkedSourceMembers": items,
        "archiveEntries": {"supplement": outer_count, "nested": nested_count},
        "cargoLockSha256": lock_digest,
        "mplCrateArchiveSha256": {k: v["package"] for k, v in vendor_records.items()},
        "verifiedMplFiles": {k: len(v) for k, v in vendor_files.items()},
        "csl": {"styles": 81, "locales": 56},
        "publicAvailabilityVerified": False,
        "rebuildPerformed": False,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("zip", type=Path)
    parser.add_argument("supplement", type=Path)
    args = parser.parse_args()
    try:
        result = run(args.zip, args.supplement)
    except (OSError, ValueError, KeyError, EOFError, tarfile.TarError, zipfile.BadZipFile) as error:
        print(f"source-offer check failed: {error}", file=sys.stderr)
        sys.exit(1)
    print(json.dumps(result, indent=2, sort_keys=True))
