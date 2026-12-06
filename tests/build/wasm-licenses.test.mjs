import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

// Offline checks for the crate-level license material that accompanies the two
// bundled WASM binaries (public/wasm/*.wasm, compiled Typst + Rust crates).
// No network and no node_modules are needed.

const paths = {
  typstSource: "public/licenses/typst/SOURCE.json",
  typstDir: "public/licenses/typst/",
  aggregate: "public/licenses/wasm-third-party/THIRD-PARTY-LICENSES.txt",
  aggregateSource: "public/licenses/wasm-third-party/SOURCE.json",
  inventory: "docs/licenses/wasm-crates.json",
};

const HEADER_RE = /^==== (\S+) (\S+) \((.*)\) ====$/;

function repositoryFile(relativePath) {
  return fileURLToPath(new URL(`../../${relativePath}`, import.meta.url));
}

async function readBytes(relativePath) {
  return readFile(repositoryFile(relativePath));
}

async function readJson(relativePath) {
  return JSON.parse(await readFile(repositoryFile(relativePath), "utf8"));
}

function sha256Of(contents) {
  return createHash("sha256").update(contents).digest("hex");
}

// Split the aggregate into header blocks: [{ name, version, license, body }]
function parseAggregate(text) {
  const blocks = [];
  let current = null;
  for (const line of text.split("\n")) {
    const match = HEADER_RE.exec(line);
    if (match) {
      current = { name: match[1], version: match[2], license: match[3], lines: [] };
      blocks.push(current);
    } else if (current) {
      current.lines.push(line);
    }
  }
  return blocks.map(({ lines, ...rest }) => ({ ...rest, body: lines.join("\n") }));
}

// Text between "---- file: <path> (...) ----" and "---- end of file: <path> ----"
function fileBodies(body) {
  const bodies = [];
  const re = /^---- file: (.+?) \(sha256 ([0-9a-f]{64}), (\d+) bytes(?:, CRLF normalized to LF)?\) ----\n([\s\S]*?)^---- end of file: \1 ----$/gm;
  for (const m of body.matchAll(re)) bodies.push({ path: m[1], sha256: m[2], bytes: Number(m[3]), text: m[4] });
  return bodies;
}

const crateKey = (name, version) => `${name} ${version}`;

test("Typst NOTICE and LICENSE match the bytes/sha256 recorded in SOURCE.json", async () => {
  const source = await readJson(paths.typstSource);
  assert.equal(source.commit, "f238f4e52ae25b195868dc64b344b95b85a63a41");
  const names = source.files.map((f) => f.file).sort();
  assert.deepEqual(names, ["LICENSE", "NOTICE"]);
  for (const entry of source.files) {
    const contents = await readBytes(`${paths.typstDir}${entry.file}`);
    assert.equal(contents.length, entry.bytes, `${entry.file} byte length`);
    assert.equal(sha256Of(contents), entry.sha256, `${entry.file} sha256`);
    assert.equal(entry.copyIsByteIdentical, true);
    assert.ok(entry.url.includes(source.commit), `${entry.file} url pins the fork commit`);
  }
  const notice = (await readBytes(`${paths.typstDir}NOTICE`)).toString("utf8");
  assert.match(notice, /^Licenses for third party components used by this project can be found below\./);
  const license = (await readBytes(`${paths.typstDir}LICENSE`)).toString("utf8");
  assert.match(license, /Apache License\s+Version 2\.0, January 2004/);
});

test("THIRD-PARTY-LICENSES.txt matches the bytes/sha256 recorded in its SOURCE.json", async () => {
  const source = await readJson(paths.aggregateSource);
  const contents = await readBytes(paths.aggregate);
  assert.equal(contents.length, source.bytes, "aggregate byte length");
  assert.equal(sha256Of(contents), source.sha256, "aggregate sha256");
  assert.equal(contents.includes(Buffer.from("\r\n")), false, "aggregate is LF-only");
  const inventory = await readJson(paths.inventory);
  assert.equal(source.crateCount, inventory.crates.length);
  assert.equal(source.inputCommit.commit, inventory.commit);
});

test("CREDITS records the current WASM license aggregate bytes and SHA-256 prefix", async () => {
  const credits = (await readBytes("CREDITS.md")).toString("utf8");
  const rows = credits.split(/\r?\n/).filter((line) =>
    /^\| \[[^\]]+\]\(([^)]+)\) \|/.exec(line)?.[1] === paths.aggregate,
  );
  assert.equal(rows.length, 1, `expected one CREDITS table row for ${paths.aggregate}`);
  const contents = await readBytes(paths.aggregate);
  const expected = `${contents.length.toLocaleString("en-US")} / \`${sha256Of(contents).slice(0, 8)}…\``;
  assert.equal(rows[0].split("|").at(-2).trim(), expected, "aggregate bytes / SHA-256 prefix");
});

test("every inventoried crate has exactly one header block in the aggregate and vice versa", async () => {
  const inventory = await readJson(paths.inventory);
  const blocks = parseAggregate((await readBytes(paths.aggregate)).toString("latin1"));
  const fromInventory = inventory.crates.map((c) => crateKey(c.name, c.version));
  const fromAggregate = blocks.map((b) => crateKey(b.name, b.version));
  assert.equal(new Set(fromInventory).size, fromInventory.length, "inventory has no duplicate name+version");
  assert.equal(new Set(fromAggregate).size, fromAggregate.length, "aggregate has no duplicate header");
  assert.deepEqual([...fromAggregate].sort(), [...fromInventory].sort());
  // aggregate keeps the inventory order (sorted by name, then version)
  assert.deepEqual(fromAggregate, fromInventory);
  const licenseByKey = new Map(inventory.crates.map((c) => [crateKey(c.name, c.version), c.license ?? "NO DECLARED LICENSE"]));
  for (const b of blocks) assert.equal(b.license, licenseByKey.get(crateKey(b.name, b.version)), `license expression for ${b.name} ${b.version}`);
});

test("every crate with license files has their non-empty text under its header", async () => {
  const inventory = await readJson(paths.inventory);
  const blocks = new Map(parseAggregate((await readBytes(paths.aggregate)).toString("latin1")).map((b) => [crateKey(b.name, b.version), b]));
  const missing = new Set(inventory.summary.missingLicenseText.map((m) => crateKey(m.name, m.version)));
  for (const crate of inventory.crates) {
    const key = crateKey(crate.name, crate.version);
    const block = blocks.get(key);
    const expected = [...crate.licenseFiles, ...crate.noticeFiles];
    if (expected.length === 0) {
      assert.ok(missing.has(key), `${key} has no license files and must be listed in summary.missingLicenseText`);
      assert.ok(block.body.includes(`[no license file in crate source; declared license: ${crate.license}]`), `${key} no-file marker`);
      continue;
    }
    assert.ok(!missing.has(key), `${key} has license files but is listed as missing`);
    const bodies = fileBodies(block.body);
    assert.deepEqual(bodies.map((b) => b.path).sort(), expected.map((f) => f.path).sort(), `${key} file list`);
    for (const f of expected) {
      const body = bodies.find((b) => b.path === f.path);
      assert.equal(body.sha256, f.sha256, `${key} ${f.path} sha256 label`);
      assert.equal(body.bytes, f.bytes, `${key} ${f.path} bytes label`);
      assert.ok(body.text.trim().length > 0, `${key} ${f.path} has non-empty text`);
      if (!f.crlfNormalizedToLf) {
        // verbatim copy: the original bytes (plus at most one separator LF) sit between the markers
        const text = Buffer.from(body.text, "latin1");
        const exact = text.length === f.bytes ? text : text.subarray(0, text.length - 1);
        assert.equal(exact.length, f.bytes, `${key} ${f.path} verbatim length`);
        assert.equal(sha256Of(exact), f.sha256, `${key} ${f.path} verbatim sha256`);
      } else {
        assert.equal(body.text.includes("\r"), false, `${key} ${f.path} normalized to LF`);
      }
    }
  }
});

test("Apache-2.0 NOTICE files and the Typst NOTICE are reproduced", async () => {
  const inventory = await readJson(paths.inventory);
  const typstNotice = await readBytes(`${paths.typstDir}NOTICE`);
  const aggregate = await readBytes(paths.aggregate);
  assert.ok(aggregate.includes(typstNotice), "aggregate contains the Typst NOTICE verbatim");
  const typstCrates = inventory.crates.filter((c) => c.source?.includes("Myriad-Dreamin/typst.git") && c.role === "linked");
  assert.ok(typstCrates.length >= 10, "typst fork crates are inventoried");
  for (const c of typstCrates) {
    assert.ok(c.noticeFiles.some((f) => f.sha256 === sha256Of(typstNotice)), `${c.name} carries the Typst NOTICE`);
  }
  assert.equal(inventory.summary.notices.length, inventory.crates.reduce((n, c) => n + c.noticeFiles.length, 0));
});

test("inventory records the shipped WASM binaries and the documented limits", async () => {
  const inventory = await readJson(paths.inventory);
  assert.equal(inventory.commit, "6b489ea8c8f11e7cceb61386365a5c9d3b4cd699");
  const files = inventory.wasm.map((w) => w.file).sort();
  assert.deepEqual(files, ["public/wasm/typst_ts_renderer_bg.wasm", "public/wasm/typst_ts_web_compiler_bg.wasm"]);
  for (const w of inventory.wasm) {
    assert.match(w.sha256, /^[0-9a-f]{64}$/);
    assert.ok(w.bytes > 0);
    assert.equal(w.target, "wasm32-unknown-unknown");
    assert.ok(Array.isArray(w.features) && w.features.length > 0);
    assert.deepEqual(w.registryCratePathsInBinaryNotInInventory, [], `${w.file}: every crate path seen in the binary is inventoried`);
  }
  const limits = inventory.limits.join("\n");
  assert.match(limits, /NOT rebuilt/);
  assert.match(limits, /approximates/);
  for (const c of inventory.crates) {
    assert.ok(["linked", "proc-macro-or-host-only", "rust-std-library"].includes(c.role), `${c.name} role`);
    if (c.role !== "proc-macro-or-host-only") assert.ok(c.inWasm.length > 0, `${c.name} inWasm`);
  }
});
