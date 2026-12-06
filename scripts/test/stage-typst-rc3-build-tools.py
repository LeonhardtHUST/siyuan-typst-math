#!/usr/bin/env python3
"""Download and verify pinned build tools; never modify default Rust or Node installs."""
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tomllib
import urllib.request

if len(sys.argv) != 2:
    raise SystemExit("usage: stage-typst-rc3-build-tools.py <new-absolute-run-directory>")
root = Path(sys.argv[1])
repo_tmp = Path(__file__).resolve().parents[2] / "tmp"
if root != root.resolve() or root.parent != repo_tmp or not root.name.startswith("e105-tools-"):
    raise SystemExit("require a new direct e105-tools-* child of the repository tmp directory")
root.mkdir(mode=0o700)
archives = root / "archives"
archives.mkdir()

def download(url, filename, expect=None):
    path = archives / filename
    digest = hashlib.sha256()
    with urllib.request.urlopen(url, timeout=75) as response, path.open("xb") as output:
        while block := response.read(1024 * 1024):
            output.write(block)
            digest.update(block)
    actual = digest.hexdigest()
    if expect is not None and actual != expect:
        raise RuntimeError(f"{filename}: expected {expect}, got {actual}")
    print(f"{actual}  {filename}", flush=True)
    return path

def unpack(archive, destination):
    destination.mkdir()
    subprocess.run(["tar", "-xf", archive, "--no-same-owner", "--no-same-permissions", "-C", destination], check=True)

manifest_url = "https://static.rust-lang.org/dist/channel-rust-1.88.0.toml"
manifest_sha = download(manifest_url + ".sha256", "rust-1.88.0.toml.sha256").read_text().split()[0]
manifest = tomllib.loads(download(manifest_url, "rust-1.88.0.toml", manifest_sha).read_text())
assert manifest["pkg"]["rust"]["version"].startswith("1.88.0 (6b00bc388 ")
components = [("rustc", "x86_64-unknown-linux-gnu"), ("cargo", "x86_64-unknown-linux-gnu"),
              ("rust-std", "x86_64-unknown-linux-gnu"), ("rust-std", "wasm32-unknown-unknown")]
inputs = []
prefix = root / "rust-1.88.0"
for name, platform in components:
    info = manifest["pkg"][name]["target"][platform]
    url, expected = info["xz_url"], info["xz_hash"]
    file = download(url, url.rsplit("/", 1)[1], expected)
    dst = root / f"unpack-{name}-{platform}"
    unpack(file, dst)
    installer, = dst.glob("*/install.sh")
    subprocess.run(["bash", installer, f"--prefix={prefix}", "--disable-ldconfig"], check=True)
    inputs.append({"file": str(file), "url": url, "sha256": expected})

extra = [
    ("https://github.com/wasm-bindgen/wasm-bindgen/releases/download/0.2.100/wasm-bindgen-0.2.100-x86_64-unknown-linux-musl.tar.gz",
     "63d6a38deb65bd7023c02bdf382ab66b0d2c0241c8582fd3413b5a808b8aeb5b"),
    ("https://github.com/WebAssembly/binaryen/releases/download/version_123/binaryen-version_123-x86_64-linux.tar.gz",
     "e959f2170af4c20c552e9de3a0253704d6a9d2766e8fdb88e4d6ac4bae9388fe"),
]
node_url = "https://nodejs.org/dist/v24.22.3/"
node_file = "node-v24.22.3-linux-x64.tar.xz"
checksums = download(node_url + "SHASUMS256.txt", "node24-SHASUMS256.txt").read_text()
node_sha, = (line.split()[0] for line in checksums.splitlines() if len(line.split()) == 2 and line.split()[1] == node_file)
extra.append((node_url + node_file, node_sha))
for url, expected in extra:
    name = url.rsplit("/", 1)[1]
    file = download(url, name, expected)
    unpack(file, root / name.split(".tar.", 1)[0])
    inputs.append({"file": str(file), "url": url, "sha256": expected})
(root / "download-inputs.json").write_text(json.dumps({"rustManifestSha256": manifest_sha, "archives": inputs}, indent=2) + "\n")
