import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import test, { after } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { deflateRawSync, deflateSync, gzipSync } from "node:zlib";

import { transportPathFor } from "../../src/typst/asset-storage.ts";
import {
  MAX_ENTRY_BYTES,
  MAX_ICON_BYTES,
  MAX_PREVIEW_BYTES,
  inventoryReleaseArchive,
  parseArguments,
  validateRelease,
} from "../../scripts/check-release.mjs";

const scriptPath = fileURLToPath(new URL("../../scripts/check-release.mjs", import.meta.url));
const temporaryPrefix = join(resolve(tmpdir()), "siyuan-typst-release-");
const temporaryDirectories = [];

after(async () => {
  for (const directory of temporaryDirectories) {
    assertTemporaryPath(directory);
    await rm(directory, { recursive: true, force: true });
  }
});

function assertTemporaryPath(directory) {
  assert.equal(isAbsolute(directory), true, `temporary path must be absolute: ${directory}`);
  assert.equal(directory.startsWith(temporaryPrefix), true, `temporary path must stay under ${temporaryPrefix}`);
}

async function createTemporaryDirectory() {
  const directory = resolve(await mkdtemp(join(tmpdir(), "siyuan-typst-release-")));
  assertTemporaryPath(directory);
  temporaryDirectories.push(directory);
  return directory;
}

function sha256OfBytes(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function buildCrc32Table() {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let value = index;
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) === 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
    }
    table[index] = value >>> 0;
  }
  return table;
}

const CRC32_TABLE = buildCrc32Table();

function crc32Of(buffer) {
  let crc = 0xffffffff;
  for (let index = 0; index < buffer.length; index += 1) {
    crc = CRC32_TABLE[(crc ^ buffer[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBytes = Buffer.from(type, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32Of(Buffer.concat([typeBytes, data])), 0);
  return Buffer.concat([length, typeBytes, data, crc]);
}

function createPng(width, height, { extraBytes = 0 } = {}) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.writeUInt8(8, 8);
  header.writeUInt8(0, 9);
  header.writeUInt8(0, 10);
  header.writeUInt8(0, 11);
  header.writeUInt8(0, 12);
  const scanlines = Buffer.alloc((width + 1) * height);
  const image = Buffer.concat([
    signature,
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(scanlines)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
  return extraBytes > 0 ? Buffer.concat([image, Buffer.alloc(extraBytes, 0x41)]) : image;
}

function buildZip(entries) {
  const localParts = [];
  const centralParts = [];
  let localOffset = 0;
  for (const entry of entries) {
    const nameBytes = Buffer.from(entry.name, "utf8");
    const data = entry.data;
    const method = entry.method ?? 0;
    const compressed = method === 8 ? deflateRawSync(data) : data;
    const crc = crc32Of(data);
    const descriptor = entry.descriptor === true;
    const flags = descriptor ? 0x0008 : (entry.flags ?? 0);
    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(flags, 6);
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(descriptor ? 0 : crc, 14);
    localHeader.writeUInt32LE(descriptor ? 0 : compressed.length, 18);
    localHeader.writeUInt32LE(descriptor ? 0 : data.length, 22);
    localHeader.writeUInt16LE(nameBytes.length, 26);
    localHeader.writeUInt16LE(0, 28);
    localParts.push(localHeader, nameBytes, compressed);
    if (descriptor) {
      const descriptorBytes = Buffer.alloc(16);
      descriptorBytes.writeUInt32LE(0x08074b50, 0);
      descriptorBytes.writeUInt32LE(crc, 4);
      descriptorBytes.writeUInt32LE(compressed.length, 8);
      descriptorBytes.writeUInt32LE(data.length, 12);
      localParts.push(descriptorBytes);
    }
    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(flags, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(compressed.length, 20);
    centralHeader.writeUInt32LE(data.length, 24);
    centralHeader.writeUInt16LE(nameBytes.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(localOffset, 42);
    centralParts.push(centralHeader, nameBytes);
    localOffset += localHeader.length + nameBytes.length + compressed.length + (descriptor ? 16 : 0);
  }
  const centralBuffer = Buffer.concat(centralParts);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(entries.length, 8);
  endRecord.writeUInt16LE(entries.length, 10);
  endRecord.writeUInt32LE(centralBuffer.length, 12);
  endRecord.writeUInt32LE(localOffset, 16);
  endRecord.writeUInt16LE(0, 20);
  return Buffer.concat([...localParts, centralBuffer, endRecord]);
}

function endRecordOffset(zipBuffer) {
  return zipBuffer.length - 22;
}

function centralDirectoryOffset(zipBuffer) {
  return zipBuffer.readUInt32LE(endRecordOffset(zipBuffer) + 16);
}

function findCentralEntryOffset(zipBuffer, targetName) {
  const totalEntries = zipBuffer.readUInt16LE(endRecordOffset(zipBuffer) + 10);
  let offset = centralDirectoryOffset(zipBuffer);
  for (let entryIndex = 0; entryIndex < totalEntries; entryIndex += 1) {
    const nameLength = zipBuffer.readUInt16LE(offset + 28);
    const extraLength = zipBuffer.readUInt16LE(offset + 30);
    const commentLength = zipBuffer.readUInt16LE(offset + 32);
    const name = zipBuffer.toString("utf8", offset + 46, offset + 46 + nameLength);
    if (name === targetName) return offset;
    offset += 46 + nameLength + extraLength + commentLength;
  }
  throw new Error(`central directory entry not found: ${targetName}`);
}

async function collectDirectoryEntries(rootDirectory) {
  const files = [];
  async function visit(currentDirectory, prefix) {
    const entries = await readdir(currentDirectory, { withFileTypes: true });
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const relativeName = prefix.length === 0 ? entry.name : `${prefix}/${entry.name}`;
      const absolutePath = join(currentDirectory, entry.name);
      if (entry.isDirectory()) {
        await visit(absolutePath, relativeName);
        continue;
      }
      files.push({ name: relativeName, data: await readFile(absolutePath) });
    }
  }
  await visit(rootDirectory, "");
  return files;
}

function basePlugin() {
  return {
    name: "siyuan-typst-math",
    author: "LeonhardtHUST",
    url: "https://github.com/LeonhardtHUST/siyuan-typst-math",
    version: "0.1.0",
    minAppVersion: "3.0.12",
    disabledInPublish: true,
    backends: ["all"],
    frontends: ["all"],
    displayName: {
      default: "Typst Next",
      "zh-CN": "Typst Next",
    },
    description: {
      default: "Experimental Typst math rendering for SiYuan.",
      "zh-CN": "为思源提供实验性 Typst 数学公式渲染。",
    },
    readme: {
      default: "README.md",
      "zh-CN": "README_zh_CN.md",
    },
    icon: "icon.png",
    preview: "preview.png",
    keywords: ["typst", "math"],
  };
}

function basePackage() {
  return {
    name: "siyuan-typst-math",
    version: "0.1.0",
    author: "LeonhardtHUST",
    repository: "https://github.com/LeonhardtHUST/siyuan-typst-math",
    license: "GPL-3.0-only",
  };
}

function readmeText(language) {
  const intro =
    language === "zh-CN"
      ? "Typst Next 是 siyuan-typst-plugin 的维护分支。"
      : "Typst Next is the maintained continuation of siyuan-typst-plugin.";
  return [
    "# Typst Next",
    "",
    intro,
    "",
    "https://github.com/LeonhardtHUST/siyuan-typst-math",
    "",
    "![Showcase](./asset/showcase.png)",
    "",
  ].join("\n");
}

const legalTexts = {
  "licenses/noto-cjk/COPYRIGHT": "Noto CJK copyright notice.\n",
  "licenses/noto-cjk/LICENSE": "Noto CJK license text.\n",
  "licenses/noto-cjk/upstream/LICENSE": "Noto CJK upstream license file.\n",
  "licenses/typst-assets/LICENSE": "Typst assets license text.\n",
  "licenses/typst-assets/NOTICE": "Typst assets notice text.\n",
  "licenses/typst-dev-assets/LICENSE": "Typst dev assets license text.\n",
  "licenses/typst-dev-assets/NOTICE": "Typst dev assets notice text.\n",
  "licenses/typst-sdk/LICENSE": "Typst SDK license text.\n",
  "licenses/idb/LICENSE": "idb ISC license text.\n",
  "licenses/typst/LICENSE": "Typst license text.\n",
  "licenses/typst/NOTICE": "Typst notice text.\n",
  "licenses/wasm-third-party/THIRD-PARTY-LICENSES.txt": "WASM crate licenses.\n",
  "licenses/wasm-third-party/supplemental/hypher-0.1.5-pattern-notices.txt": "hypher pattern notices.\n",
  "licenses/wasm-third-party/supplemental/numerals-0.1.4-LICENCE": "numerals licence.\n",
  "licenses/wasm-third-party/supplemental/qcms-0.3.0-COPYING": "qcms copying.\n",
  "licenses/wasm-third-party/supplemental/seahash-4.1.0-LICENSE": "seahash MIT text.\n",
  "licenses/wasm-third-party/csl-attribution/ATTRIBUTION.md": "# CSL attribution\n",
  "licenses/SOURCES.json": "{}\n",
  "licenses/noto-cjk/SOURCE.json": "{}\n",
  "licenses/typst-sdk/SOURCE.json": "{}\n",
  "licenses/idb/SOURCE.json": "{}\n",
  "licenses/typst/SOURCE.json": "{}\n",
  "licenses/wasm-third-party/SOURCE.json": "{}\n",
  "licenses/wasm-third-party/supplemental/SOURCE.json": "{}\n",
  "licenses/wasm-third-party/csl-attribution/SOURCE.json": "{}\n",
  // OPT-TYPLET-01：typlet 0.2.0 是新的生产依赖，四份法律文本 + 一份元数据随包。
  "licenses/typlet/LICENSE": "Typlet MIT license text.\n",
  "licenses/typlet/THIRD_PARTY_NOTICES.md": "# Third-party notices\n",
  "licenses/typlet/Apache-2.0.txt": "Apache License 2.0 text.\n",
  "licenses/typlet/W3C-2023.txt": "W3C license text.\n",
  "licenses/typlet/SOURCE.json": "{}\n",
  "licenses/brotli-dec-wasm/LICENSE-MIT.txt": "brotli-dec-wasm MIT license text.\n",
  "licenses/brotli-dec-wasm/LICENSE-Apache.txt": "brotli-dec-wasm Apache-2.0 license text.\n",
  "licenses/brotli-dec-wasm/SOURCE.json": "{}\n",
  "licenses/siyuan-print-pdf/LICENSE": "siyuan-print-pdf MIT license text.\n",
  "licenses/siyuan-print-pdf/SOURCE.json": '{"license":"MIT"}\n',
};

async function createReleaseFixture() {
  const workspace = await createTemporaryDirectory();
  const distDirectory = join(workspace, "dist");
  const publicDirectory = join(workspace, "public");
  await mkdir(distDirectory, { recursive: true });
  const plugin = basePlugin();
  const packageManifest = basePackage();
  const pluginText = `${JSON.stringify(plugin, null, 2)}\n`;
  const packageText = `${JSON.stringify(packageManifest, null, 2)}\n`;
  const creditsText = "# Credits\n\nTypst Next contributors.\n";
  const licenseText = "GNU GENERAL PUBLIC LICENSE\nVersion 3, 29 June 2007\n";
  const marketplaceText = "# Typst Next marketplace notes\n";
  const releaseNotesText = "# Typst Next release notes\n";
  const manifestPath = join(workspace, "plugin.json");
  const packagePath = join(workspace, "package.json");
  const creditsSourcePath = join(workspace, "CREDITS.md");
  const licenseSourcePath = join(workspace, "LICENSE");
  const assetsManifestPath = join(workspace, "scripts", "assets-lock.json");
  const archivePath = join(workspace, "package.zip");
  await writeFile(manifestPath, pluginText);
  await writeFile(packagePath, packageText);
  await writeFile(creditsSourcePath, creditsText);
  await writeFile(licenseSourcePath, licenseText);
  const fontBytes = Buffer.from("synthetic font payload");
  const assetLock = {
    schemaVersion: 1,
    sourceObservation: "local-snapshot",
    totalBytes: fontBytes.length,
    assets: [
      {
        path: "fonts/Test-Regular.ttf",
        size: fontBytes.length,
        sha256: sha256OfBytes(fontBytes),
      },
    ],
  };
  await mkdir(dirname(assetsManifestPath), { recursive: true });
  await writeFile(assetsManifestPath, `${JSON.stringify(assetLock, null, 2)}\n`);
  const fixture = {
    workspace,
    distDirectory,
    publicDirectory,
    publicSourcePath: publicDirectory,
    manifestPath,
    packagePath,
    creditsSourcePath,
    licenseSourcePath,
    assetsManifestPath,
    archivePath,
    plugin,
    packageManifest,
    distEntries: async () => collectDirectoryEntries(distDirectory),
    writeDistFile: async (relativePath, contents) => {
      const absolutePath = join(distDirectory, ...relativePath.split("/"));
      await mkdir(dirname(absolutePath), { recursive: true });
      await writeFile(absolutePath, contents);
    },
    removeDistFile: async (relativePath) => {
      await rm(join(distDirectory, ...relativePath.split("/")), { force: true });
    },
    writePublicFile: async (relativePath, contents) => {
      const absolutePath = join(publicDirectory, ...relativePath.split("/"));
      await mkdir(dirname(absolutePath), { recursive: true });
      await writeFile(absolutePath, contents);
    },
    removePublicFile: async (relativePath) => {
      await rm(join(publicDirectory, ...relativePath.split("/")), { force: true });
    },
    rebuildArchive: async (entriesOverride) => {
      const entries =
        entriesOverride ??
        (await collectDirectoryEntries(distDirectory)).map((entry) => ({
          name: entry.name,
          data: entry.data,
        }));
      await writeFile(archivePath, buildZip(entries));
    },
  };
  await fixture.writeDistFile("plugin.json", pluginText);
  await fixture.writeDistFile("README.md", readmeText("en"));
  await fixture.writeDistFile("README_zh_CN.md", readmeText("zh-CN"));
  await fixture.writeDistFile("MARKETPLACE.md", marketplaceText);
  await fixture.writeDistFile("RELEASE_NOTES.md", releaseNotesText);
  await fixture.writeDistFile("CREDITS.md", creditsText);
  await fixture.writeDistFile("LICENSE", licenseText);
  await fixture.writeDistFile("index.js", "module.exports = {};\n");
  await fixture.writeDistFile("index.css", "");
  await fixture.writeDistFile("icon.png", createPng(160, 160));
  await fixture.writeDistFile("preview.png", createPng(1024, 768));
  await fixture.writeDistFile("asset/showcase.png", createPng(64, 64));
  await fixture.writeDistFile("fonts/Test-Regular.ttf", fontBytes);
  for (const [relativePath, contents] of Object.entries(legalTexts)) {
    await fixture.writeDistFile(relativePath, contents);
    await fixture.writePublicFile(relativePath, contents);
  }
  // The release check compares packaged marketplace notes, release notes and
  // readmes against the repository root, so the positive control needs sources.
  for (const [relativePath, contents] of Object.entries({
    "README.md": readmeText("en"),
    "README_zh_CN.md": readmeText("zh-CN"),
    "MARKETPLACE.md": marketplaceText,
    "RELEASE_NOTES.md": releaseNotesText,
  })) {
    await writeFile(join(workspace, ...relativePath.split("/")), contents);
  }
  await fixture.rebuildArchive();
  return fixture;
}

function releaseOptions(fixture) {
  return {
    root: fixture.distDirectory,
    archivePath: fixture.archivePath,
    manifestPath: fixture.manifestPath,
    packagePath: fixture.packagePath,
    creditsSourcePath: fixture.creditsSourcePath,
    licenseSourcePath: fixture.licenseSourcePath,
    publicSourcePath: fixture.publicSourcePath,
    assetsManifestPath: fixture.assetsManifestPath,
  };
}

async function updatePlugin(fixture, mutate) {
  const plugin = structuredClone(fixture.plugin);
  mutate(plugin);
  fixture.plugin = plugin;
  const pluginText = `${JSON.stringify(plugin, null, 2)}\n`;
  await writeFile(fixture.manifestPath, pluginText);
  await fixture.writeDistFile("plugin.json", pluginText);
  await fixture.rebuildArchive();
}

async function updatePackage(fixture, mutate) {
  const packageManifest = structuredClone(fixture.packageManifest);
  mutate(packageManifest);
  fixture.packageManifest = packageManifest;
  await writeFile(fixture.packagePath, `${JSON.stringify(packageManifest, null, 2)}\n`);
}

function errorMessages(report) {
  return report.errors.map((error) => error.message);
}

function warningMessages(report) {
  return report.warnings.map((warning) => warning.message);
}

test("accepts a synthetic release that satisfies every gate", async () => {
  const fixture = await createReleaseFixture();
  const report = await validateRelease(releaseOptions(fixture));
  assert.deepEqual(errorMessages(report), []);
  assert.equal(report.ok, true);
  assert.equal(report.pluginName, "siyuan-typst-math");
  assert.equal(report.version, "0.1.0");
  assert.equal(report.assets.checked, 1);
  // 23 → 35：E0-04 新增 idb（GAP-01）、noto-cjk/upstream（OBL-01）、typst NOTICE/LICENSE 与 WASM 第三方许可（B-1）共 12 个法律文件。
  // 35 → 38：E6-02 新增 seahash 上游 MIT 正文、CSL 署名清单及其 SOURCE.json。
  // 38 → 43：OPT-TYPLET-01 新增 typlet 的 LICENSE / THIRD_PARTY_NOTICES / Apache-2.0 /
  // W3C-2023 四份法律文本与 SOURCE.json（生产依赖，必须随包）。
  // 43 → 46：brotli-dec-wasm 新增 MIT/Apache 两份许可与 SOURCE.json。
  // 46 → 48：siyuan-print-pdf 新增 MIT 许可与 SOURCE.json。
  assert.equal(report.archive.entries, 48);
  assert.equal(report.archive.files, 48);
  assert.equal(
    warningMessages(report).some((message) => message.includes("disabledInPublish")),
    true,
  );
  assert.equal(
    warningMessages(report).some((message) => message.includes("web publishing service is disabled, not marketplace listing")),
    true,
  );
  assert.equal(
    warningMessages(report).some((message) => message.includes("cannot be published to the marketplace")),
    false,
  );
});

test("accepts a deflate archive that uses data descriptors", async () => {
  const fixture = await createReleaseFixture();
  const entries = (await fixture.distEntries()).map((entry) => ({
    name: entry.name,
    data: entry.data,
    method: 8,
    descriptor: true,
  }));
  await writeFile(fixture.archivePath, buildZip(entries));
  const report = await validateRelease(releaseOptions(fixture));
  assert.deepEqual(errorMessages(report), []);
  assert.equal(report.ok, true);
});

test("inventories exact ZIP bytes and sorts file payloads independently of archive layout", () => {
  const manifest = Buffer.from("{}\r\n");
  const script = Buffer.from("// synthetic fixture\n");
  const binary = Buffer.from([0x00, 0xff, 0x80]);
  const empty = Buffer.alloc(0);
  const entries = [
    { name: "plugin.json", data: manifest },
    { name: "empty/", data: empty },
    { name: "index.js", data: script },
    { name: "asset/é.txt", data: binary },
    { name: "Z.txt", data: empty },
  ];
  const storedZip = buildZip(entries);
  const repackedZip = buildZip([...entries].reverse().map((entry) => (
    entry.name === "asset/é.txt" ? { ...entry, method: 8, descriptor: true } : entry
  )));
  const expectedMembers = [
    { path: "Z.txt", size: 0, sha256: sha256OfBytes(empty) },
    { path: "asset/é.txt", size: binary.length, sha256: sha256OfBytes(binary) },
    { path: "index.js", size: script.length, sha256: sha256OfBytes(script) },
    { path: "plugin.json", size: manifest.length, sha256: sha256OfBytes(manifest) },
  ];
  assert.notEqual(sha256OfBytes(storedZip), sha256OfBytes(repackedZip));
  for (const zip of [storedZip, repackedZip]) {
    assert.deepEqual(inventoryReleaseArchive(zip), {
      entries: 5,
      files: 4,
      compressedBytes: zip.length,
      uncompressedBytes: manifest.length + script.length + binary.length,
      sha256: sha256OfBytes(zip),
      directories: 1,
      fileMembers: expectedMembers,
    });
  }
});

test("fails closed when dist has not been built and does not create files", async () => {
  const fixture = await createReleaseFixture();
  const missingRoot = join(fixture.workspace, "missing-dist");
  const report = await validateRelease({ ...releaseOptions(fixture), root: missingRoot });
  assert.equal(report.ok, false);
  assert.equal(report.errors.length, 1);
  assert.equal(report.errors[0].check, "dist");
  assert.match(report.errors[0].message, /production build/);
  assert.equal(existsSync(missingRoot), false);
  assert.equal(existsSync(join(fixture.workspace, "package.zip")), true);
});

test("rejects drift between plugin, package, repository, author, and version", async () => {
  const fixture = await createReleaseFixture();
  await updatePlugin(fixture, (plugin) => {
    plugin.name = "siyuan-typst-plugin";
  });
  await updatePackage(fixture, (packageManifest) => {
    packageManifest.name = "siyuan-typst-math-fork";
    packageManifest.repository = "https://github.com/Other/siyuan-typst-plugin-other";
    packageManifest.author = "OtherAuthor";
    packageManifest.version = "9.9.9";
  });
  const report = await validateRelease(releaseOptions(fixture));
  const messages = errorMessages(report).join("\n");
  assert.match(messages, /must match plugin.name/);
  assert.match(messages, /package\.json name/);
  assert.match(messages, /package\.json repository/);
  assert.match(messages, /package\.json author/);
  assert.match(messages, /package\.json version/);
  assert.match(messages, /repository name/);
});

test("rejects invalid semantic versions and minAppVersion values", async () => {
  const fixture = await createReleaseFixture();
  await updatePlugin(fixture, (plugin) => {
    plugin.version = "v0.1.0";
    plugin.minAppVersion = "3";
  });
  await updatePackage(fixture, (packageManifest) => {
    packageManifest.version = "v0.1.0";
  });
  const report = await validateRelease(releaseOptions(fixture));
  const messages = errorMessages(report).join("\n");
  assert.match(messages, /simple semantic version/);
  assert.match(messages, /dotted numeric app version/);
});

test("rejects unknown backends and frontends", async () => {
  const fixture = await createReleaseFixture();
  await updatePlugin(fixture, (plugin) => {
    plugin.backends = ["all", "symbian"];
    plugin.frontends = ["all", "terminal"];
  });
  const report = await validateRelease(releaseOptions(fixture));
  const messages = errorMessages(report).join("\n");
  assert.match(messages, /plugin\.backends contains an unknown value: "symbian"/);
  assert.match(messages, /plugin\.frontends contains an unknown value: "terminal"/);
});

test("rejects underscore language tags in manifest maps", async () => {
  const fixture = await createReleaseFixture();
  await updatePlugin(fixture, (plugin) => {
    plugin.readme = { default: "README.md", zh_CN: "README_zh_CN.md" };
  });
  const report = await validateRelease(releaseOptions(fixture));
  assert.match(errorMessages(report).join("\n"), /must use BCP 47 tags/);
});

test("rejects missing root README, marketplace, and release notes files", async () => {
  const fixture = await createReleaseFixture();
  await fixture.removeDistFile("README.md");
  await fixture.rebuildArchive();
  assert.match(errorMessages(await validateRelease(releaseOptions(fixture))).join("\n"), /README\.md/);
  await fixture.writeDistFile("README.md", readmeText("en"));
  await fixture.removeDistFile("MARKETPLACE.md");
  await fixture.rebuildArchive();
  assert.match(errorMessages(await validateRelease(releaseOptions(fixture))).join("\n"), /MARKETPLACE\.md/);
  await fixture.writeDistFile("MARKETPLACE.md", "# Typst Next marketplace notes\n");
  await fixture.removeDistFile("RELEASE_NOTES.md");
  await fixture.rebuildArchive();
  assert.match(errorMessages(await validateRelease(releaseOptions(fixture))).join("\n"), /RELEASE_NOTES\.md/);
});

test("rejects a README that does not declare the repository identity", async () => {
  const fixture = await createReleaseFixture();
  await fixture.writeDistFile("README.md", "# Legacy Typst Plugin\n");
  await fixture.rebuildArchive();
  const report = await validateRelease(releaseOptions(fixture));
  assert.match(errorMessages(report).join("\n"), /does not declare the repository identity/);
});

test("rejects missing CREDITS and drift from the source CREDITS", async () => {
  const fixture = await createReleaseFixture();
  await fixture.removeDistFile("CREDITS.md");
  await fixture.rebuildArchive();
  assert.match(errorMessages(await validateRelease(releaseOptions(fixture))).join("\n"), /CREDITS\.md/);
  await fixture.writeDistFile("CREDITS.md", "# Credits\n\nDifferent credits.\n");
  await fixture.rebuildArchive();
  const report = await validateRelease(releaseOptions(fixture));
  assert.match(errorMessages(report).join("\n"), /does not match the source CREDITS\.md/);
});

test("rejects a tampered CSL attribution list even when only the packaged copy changed", async () => {
  // Adversarial check run by hand against a real out-of-tree candidate on 2026-12-06:
  // editing the packaged ATTRIBUTION.md made the gate fail. This keeps that property
  // in the suite, because the CSL list is an OBL-14 obligation artefact.
  const fixture = await createReleaseFixture();
  await fixture.writeDistFile("licenses/wasm-third-party/csl-attribution/ATTRIBUTION.md", "# CSL attribution\n\nTampered.\n");
  await fixture.rebuildArchive();
  const messages = errorMessages(await validateRelease(releaseOptions(fixture))).join("\n");
  assert.match(messages, /packaged licenses\/wasm-third-party\/csl-attribution\/ATTRIBUTION\.md does not match the source/);
});

test("rejects a packaged RELEASE_NOTES.md that differs from the source", async () => {
  const fixture = await createReleaseFixture();
  const staleText = "# Typst Next release notes\n\nStale paragraph from an earlier release.\n";
  await fixture.writeDistFile("RELEASE_NOTES.md", staleText);
  await fixture.rebuildArchive();
  const report = await validateRelease(releaseOptions(fixture));
  assert.equal(report.ok, false);
  const sourceBytes = await readFile(join(fixture.workspace, "RELEASE_NOTES.md"));
  assert.ok(
    errorMessages(report).includes(
      `packaged RELEASE_NOTES.md does not match the source RELEASE_NOTES.md ` +
        `(source ${sha256OfBytes(sourceBytes)}, package ${sha256OfBytes(Buffer.from(staleText))})`,
    ),
    errorMessages(report).join(" | "),
  );
});

test("rejects a packaged MARKETPLACE.md that differs from the source", async () => {
  const fixture = await createReleaseFixture();
  const staleText = "# Typst Next marketplace notes\n\nStale listing copy.\n";
  await fixture.writeDistFile("MARKETPLACE.md", staleText);
  await fixture.rebuildArchive();
  const report = await validateRelease(releaseOptions(fixture));
  assert.equal(report.ok, false);
  assert.match(
    errorMessages(report).join("\n"),
    /packaged MARKETPLACE\.md does not match the source MARKETPLACE\.md/,
  );
});

test("rejects a packaged readme that differs from its source readme", async () => {
  const fixture = await createReleaseFixture();
  // The identity claim stays intact, so only the source-vs-packaged digest can object.
  await fixture.writeDistFile("README.md", `${readmeText("en")}\nStale paragraph.\n`);
  await fixture.rebuildArchive();
  const report = await validateRelease(releaseOptions(fixture));
  const messages = errorMessages(report).join("\n");
  assert.match(messages, /packaged README\.md does not match the source README\.md/);
  assert.equal(messages.includes("does not declare the repository identity"), false);
});

test("rejects a packaged LICENSE that differs from the source LICENSE", async () => {
  const fixture = await createReleaseFixture();
  // Still a phrasal GPLv3 stub, so only the source-vs-packaged digest can object.
  await fixture.writeDistFile("LICENSE", "GNU GENERAL PUBLIC LICENSE\nVersion 3\n\nTruncated.\n");
  await fixture.rebuildArchive();
  const report = await validateRelease(releaseOptions(fixture));
  assert.match(errorMessages(report).join("\n"), /packaged LICENSE does not match the source LICENSE/);
});

test("rejects a LICENSE that is identical in source and package but is not the GPLv3 text", async () => {
  const fixture = await createReleaseFixture();
  const mitText = "MIT License\n";
  await writeFile(fixture.licenseSourcePath, mitText);
  await fixture.writeDistFile("LICENSE", mitText);
  await fixture.rebuildArchive();
  const report = await validateRelease(releaseOptions(fixture));
  assert.match(errorMessages(report).join("\n"), /packaged LICENSE is not the GPL version 3 text/);
});

test("rejects a packaged legal text that differs from its source", async () => {
  const fixture = await createReleaseFixture();
  await fixture.writeDistFile(
    "licenses/typst/LICENSE",
    "Typst license text.\n\nTruncated after the first paragraph.\n",
  );
  await fixture.rebuildArchive();
  const report = await validateRelease(releaseOptions(fixture));
  assert.match(
    errorMessages(report).join("\n"),
    /packaged licenses\/typst\/LICENSE does not match the source/,
  );
});

test("rejects byte drift in the Print to PDF license and source metadata", async () => {
  const fixture = await createReleaseFixture();
  const paths = ["licenses/siyuan-print-pdf/LICENSE", "licenses/siyuan-print-pdf/SOURCE.json"];
  // Even changing only a newline must fail while dist and the rebuilt ZIP agree.
  for (const path of paths) await fixture.writeDistFile(path, `${legalTexts[path]}\n`);
  await fixture.rebuildArchive();
  const report = await validateRelease(releaseOptions(fixture));
  assert.equal(report.ok, false);
  assert.equal(report.errors.length, paths.length);
  for (const path of paths) {
    assert.ok(report.errors.some(({ check, message }) =>
      check === "license" && message.startsWith(`packaged ${path} does not match the source ${path} (`),
    ), path);
  }
});

test("reports a missing public legal text source instead of throwing", async () => {
  const fixture = await createReleaseFixture();
  await fixture.removePublicFile("licenses/typst/LICENSE");
  await fixture.rebuildArchive();
  const report = await validateRelease(releaseOptions(fixture));
  assert.equal(report.ok, false);
  assert.match(
    errorMessages(report).join("\n"),
    /cannot read source licenses\/typst\/LICENSE/,
  );
});

test("rejects locked asset hash drift", async () => {
  const fixture = await createReleaseFixture();
  const fontBytes = await readFile(join(fixture.distDirectory, "fonts", "Test-Regular.ttf"));
  await fixture.writeDistFile("fonts/Test-Regular.ttf", Buffer.alloc(fontBytes.length, 0x42));
  await fixture.rebuildArchive();
  const report = await validateRelease(releaseOptions(fixture));
  assert.match(errorMessages(report).join("\n"), /locked asset hash-mismatch: fonts\/Test-Regular\.ttf/);
});

test("rejects README local image references missing from the package", async () => {
  const fixture = await createReleaseFixture();
  await fixture.writeDistFile(
    "README.md",
    [
      "# Typst Next",
      "",
      "https://github.com/LeonhardtHUST/siyuan-typst-math",
      "",
      "![Missing](asset/missing.png)",
      "",
    ].join("\n"),
  );
  await fixture.rebuildArchive();
  const report = await validateRelease(releaseOptions(fixture));
  assert.match(errorMessages(report).join("\n"), /references local image "asset\/missing\.png"/);
});

test("accepts structurally valid README showcase images", async () => {
  const fixture = await createReleaseFixture();
  const report = await validateRelease(releaseOptions(fixture));
  assert.equal(report.ok, true);
  assert.equal(
    errorMessages(report).some((message) => message.includes("readme image")),
    false,
    errorMessages(report).join(" | "),
  );
});

test("rejects a truncated local PNG referenced by a README", async () => {
  const fixture = await createReleaseFixture();
  // Header-only stub: the IHDR is intact but the chunk stream stops before IEND.
  await fixture.writeDistFile("asset/showcase.png", createPng(64, 64).subarray(0, 33));
  await fixture.rebuildArchive();
  const report = await validateRelease(releaseOptions(fixture));
  const messages = errorMessages(report).join("\n");
  assert.match(messages, /readme image "\.\/asset\/showcase\.png" in README\.md/);
  assert.match(messages, /does not end with an IEND chunk/);
});

test("rejects a local PNG referenced by a README with a corrupt IDAT CRC", async () => {
  const fixture = await createReleaseFixture();
  const image = Buffer.from(createPng(64, 64));
  const idatStart = 8 + 25;
  const idatLength = image.readUInt32BE(idatStart);
  image[idatStart + 8 + idatLength] ^= 0xff;
  await fixture.writeDistFile("asset/showcase.png", image);
  await fixture.rebuildArchive();
  const report = await validateRelease(releaseOptions(fixture));
  const messages = errorMessages(report).join("\n");
  assert.match(messages, /readme image "\.\/asset\/showcase\.png" in README\.md/);
  assert.match(messages, /has a chunk with an invalid CRC: IDAT/);
});

test("rejects icon dimension and size budget violations", async () => {
  const fixture = await createReleaseFixture();
  await fixture.writeDistFile("icon.png", createPng(32, 32));
  await fixture.rebuildArchive();
  assert.match(
    errorMessages(await validateRelease(releaseOptions(fixture))).join("\n"),
    /packaged icon must be 160x160/,
  );
  await fixture.writeDistFile("icon.png", createPng(160, 160, { extraBytes: MAX_ICON_BYTES }));
  await fixture.rebuildArchive();
  assert.match(
    errorMessages(await validateRelease(releaseOptions(fixture))).join("\n"),
    new RegExp(`smaller than ${MAX_ICON_BYTES} bytes`),
  );
});

test("warns about a non-recommended preview size but rejects an oversized preview", async () => {
  const fixture = await createReleaseFixture();
  await fixture.writeDistFile("preview.png", createPng(2120, 1608));
  await fixture.rebuildArchive();
  const warnedReport = await validateRelease(releaseOptions(fixture));
  assert.equal(warnedReport.ok, true);
  assert.match(warningMessages(warnedReport).join("\n"), /recommended size is 1024x768/);
  await fixture.writeDistFile("preview.png", createPng(1024, 768, { extraBytes: MAX_PREVIEW_BYTES }));
  await fixture.rebuildArchive();
  const failedReport = await validateRelease(releaseOptions(fixture));
  assert.match(errorMessages(failedReport).join("\n"), new RegExp(`smaller than ${MAX_PREVIEW_BYTES} bytes`));
});

test("walks the PNG chunk stream of packaged images", async () => {
  const fixture = await createReleaseFixture();
  const validIcon = createPng(160, 160);
  const iconErrors = async () => {
    const report = await validateRelease(releaseOptions(fixture));
    return report.errors
      .map((error) => error.message)
      .filter((message) => message.includes("packaged icon"))
      .join("\n");
  };
  const writeIcon = async (bytes) => {
    await fixture.writeDistFile("icon.png", bytes);
    await fixture.rebuildArchive();
  };

  // Positive control: a well-formed PNG still reports no icon error.
  assert.equal(await iconErrors(), "");

  // 33-byte header-only stub: signature + IHDR chunk, no IDAT and no IEND.
  await writeIcon(validIcon.subarray(0, 33));
  assert.match(await iconErrors(), /does not end with an IEND chunk/);

  // Truncated PNG: cut inside the trailing IEND CRC, then just before IEND.
  await writeIcon(validIcon.subarray(0, validIcon.length - 2));
  assert.match(await iconErrors(), /is truncated inside chunk IEND/);
  await writeIcon(validIcon.subarray(0, validIcon.length - 12));
  assert.match(await iconErrors(), /does not end with an IEND chunk/);

  // Corrupted IDAT CRC byte. The IHDR chunk occupies bytes 8..33, so the IDAT
  // chunk starts at 33 and its type field at 37.
  const idatTypeOffset = 37;
  assert.equal(validIcon.toString("ascii", idatTypeOffset, idatTypeOffset + 4), "IDAT");
  const idatLength = validIcon.readUInt32BE(idatTypeOffset - 4);
  const corruptedCrc = Buffer.from(validIcon);
  corruptedCrc[idatTypeOffset + 4 + idatLength] ^= 0xff;
  await writeIcon(corruptedCrc);
  assert.match(await iconErrors(), /has a chunk with an invalid CRC: IDAT/);

  // Trailing bytes after IEND are not part of the chunk stream.
  await writeIcon(createPng(160, 160, { extraBytes: 1 }));
  assert.match(await iconErrors(), /has trailing bytes after the IEND chunk/);

  // IHDR + IEND with no IDAT payload.
  const headerOnly = Buffer.concat([
    validIcon.subarray(0, 8),
    validIcon.subarray(8, 33),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
  await writeIcon(headerOnly);
  assert.match(await iconErrors(), /has no IDAT chunk before the IEND chunk/);
});

test("rejects archive path traversal and duplicate entries", async () => {
  const fixture = await createReleaseFixture();
  const entries = await fixture.distEntries();
  await writeFile(
    fixture.archivePath,
    buildZip([...entries, { name: "../escape.txt", data: Buffer.from("escape") }]),
  );
  assert.match(
    errorMessages(await validateRelease(releaseOptions(fixture))).join("\n"),
    /archive entry name "\.\.\/escape\.txt" contains relative path segments/,
  );
  await writeFile(
    fixture.archivePath,
    buildZip([...entries, { name: entries[0].name, data: entries[0].data }]),
  );
  assert.match(
    errorMessages(await validateRelease(releaseOptions(fixture))).join("\n"),
    /archive contains a duplicate entry/,
  );
});

test("rejects an archive nested under a parent directory", async () => {
  const fixture = await createReleaseFixture();
  const entries = (await fixture.distEntries()).map((entry) => ({
    name: `bundle/${entry.name}`,
    data: entry.data,
  }));
  await writeFile(fixture.archivePath, buildZip(entries));
  const report = await validateRelease(releaseOptions(fixture));
  assert.match(errorMessages(report).join("\n"), /nested under the parent directory "bundle\/"/);
});

test("every accompanied legal text and license metadata file is individually required", async () => {
  // 以前只有整体夹具通过，没有逐项断言；撤掉任一条要求（例如 idb，E0-04 GAP-01）都不会被测试发现。
  assert.ok("licenses/idb/LICENSE" in legalTexts);
  assert.ok("licenses/idb/SOURCE.json" in legalTexts);
  assert.ok("licenses/noto-cjk/upstream/LICENSE" in legalTexts);
  assert.ok("licenses/typst/NOTICE" in legalTexts);
  assert.ok("licenses/wasm-third-party/THIRD-PARTY-LICENSES.txt" in legalTexts);
  for (const relativePath of Object.keys(legalTexts)) {
    const fixture = await createReleaseFixture();
    await fixture.removeDistFile(relativePath);
    await fixture.rebuildArchive();
    const report = await validateRelease(releaseOptions(fixture));
    assert.equal(report.ok, false, `${relativePath} must be required`);
    assert.ok(
      errorMessages(report).includes(`required package file is missing: ${relativePath}`),
      `expected a missing-file error for ${relativePath}, saw ${errorMessages(report).join(" | ")}`,
    );
  }
});

test("rejects archive byte drift, missing files, and unexpected files", async () => {
  const fixture = await createReleaseFixture();
  const entries = await fixture.distEntries();
  const distScript = await readFile(join(fixture.distDirectory, "index.js"));
  const archiveScript = Buffer.alloc(distScript.length, 0x41);
  const divergentZip = buildZip(entries.map((entry) => (
    entry.name === "index.js" ? { ...entry, data: archiveScript } : entry
  )));
  await writeFile(fixture.archivePath, divergentZip);
  const divergentRun = spawnSync(
    process.execPath,
    [scriptPath, "--root", fixture.distDirectory, "--json"],
    { cwd: fixture.workspace, encoding: "utf8" },
  );
  assert.equal(divergentRun.status, 1, divergentRun.stderr);
  const divergentReport = JSON.parse(divergentRun.stdout);
  assert.equal(divergentReport.ok, false);
  assert.deepEqual(divergentReport.errors, [{
    check: "archive",
    message: "archive entry bytes differ from dist for 1 file(s): index.js",
  }]);
  assert.equal(divergentReport.archive.sha256, sha256OfBytes(divergentZip));
  assert.deepEqual(divergentReport.archive.fileMembers.find((entry) => entry.path === "index.js"), {
    path: "index.js",
    size: archiveScript.length,
    sha256: sha256OfBytes(archiveScript),
  });
  await writeFile(
    fixture.archivePath,
    buildZip(entries.filter((entry) => entry.name !== "README.md")),
  );
  assert.match(
    errorMessages(await validateRelease(releaseOptions(fixture))).join("\n"),
    /archive is missing 1 dist file/,
  );
  await writeFile(
    fixture.archivePath,
    buildZip([...entries, { name: "extra.txt", data: Buffer.from("extra") }]),
  );
  assert.match(
    errorMessages(await validateRelease(releaseOptions(fixture))).join("\n"),
    /archive contains 1 file\(s\) absent from dist/,
  );
});

test("rejects a dist manifest that drifts from the source manifest", async () => {
  // Adversarial audit 2026-12-06: bumping only the packaged plugin.json version was
  // caught twice — by the manifest-vs-source comparison and by the archive-vs-dist
  // comparison. This pins the first of those.
  const fixture = await createReleaseFixture();
  const manifest = JSON.parse(await readFile(join(fixture.distDirectory, "plugin.json"), "utf8"));
  manifest.version = "9.9.9";
  await fixture.writeDistFile("plugin.json", `${JSON.stringify(manifest, null, 2)}\n`);
  const messages = errorMessages(await validateRelease(releaseOptions(fixture))).join("\n");
  assert.match(messages, /dist\/plugin\.json differs from the source plugin\.json/);
});

test("rejects invalid ZIP entries and emits no archive inventory", async () => {
  const fixture = await createReleaseFixture();
  const entries = await fixture.distEntries();
  const validZip = buildZip(entries);
  const variants = [
    {
      mutate: (zipBuffer) => zipBuffer.writeUInt32LE(0xffffffff, endRecordOffset(zipBuffer) + 16),
      expected: /ZIP64/,
    },
    {
      mutate: (zipBuffer) => zipBuffer.writeUInt16LE(1, endRecordOffset(zipBuffer) + 4),
      expected: /multiple disks/,
    },
    {
      mutate: (zipBuffer) => zipBuffer.writeUInt16LE(1, centralDirectoryOffset(zipBuffer) + 8),
      expected: /encrypted entry/,
    },
    {
      mutate: (zipBuffer) => zipBuffer.writeUInt16LE(99, centralDirectoryOffset(zipBuffer) + 10),
      expected: /unsupported compression method 99/,
    },
    {
      mutate: (zipBuffer) => zipBuffer.writeUInt32LE(MAX_ENTRY_BYTES + 1, centralDirectoryOffset(zipBuffer) + 24),
      expected: /exceeds the \d+ byte entry limit/,
    },
    {
      mutate: (zipBuffer) => {
        const centralOffset = findCentralEntryOffset(zipBuffer, "index.js");
        const localOffset = zipBuffer.readUInt32LE(centralOffset + 42);
        zipBuffer.writeUInt32LE((zipBuffer.readUInt32LE(centralOffset + 16) ^ 0xffffffff) >>> 0, centralOffset + 16);
        zipBuffer.writeUInt32LE((zipBuffer.readUInt32LE(localOffset + 14) ^ 0xffffffff) >>> 0, localOffset + 14);
      },
      expected: /fails its CRC check/,
    },
    {
      mutate: (zipBuffer) => {
        const centralOffset = findCentralEntryOffset(zipBuffer, "index.js");
        const localOffset = zipBuffer.readUInt32LE(centralOffset + 42);
        zipBuffer[localOffset + 30] = zipBuffer[localOffset + 30] ^ 0x01;
      },
      expected: /local header name mismatch/,
    },
  ];
  for (const variant of variants) {
    const copy = Buffer.from(validZip);
    variant.mutate(copy);
    assert.throws(() => inventoryReleaseArchive(copy), variant.expected);
    await writeFile(fixture.archivePath, copy);
    const report = await validateRelease(releaseOptions(fixture));
    assert.match(errorMessages(report).join("\n"), variant.expected);
    assert.equal(report.ok, false);
    assert.equal(report.archive, null);
  }
});

test("rejects central-directory entries whose names differ only by case", () => {
  const entries = [
    { name: "plugin.json", data: Buffer.from('{"name":"siyuan-typst-math"}\n') },
    { name: "index.js", data: Buffer.from("module.exports = {};\n") },
    { name: "one.bin", data: Buffer.from([0x01, 0x02, 0x03]) },
    { name: "two.bin", data: Buffer.from([0x04, 0x05, 0x06]) },
  ];
  const zipBuffer = buildZip(entries);
  // Positive control: the untouched archive is fully accepted.
  assert.equal(inventoryReleaseArchive(zipBuffer).files, entries.length);
  // Rename "two.bin" to "ONE.BIN" in the central directory and in its
  // same-length local header. Only case differs from the earlier "one.bin"
  // entry and both headers stay byte-identical, so no name/length/structure
  // check can fire before the case-folded duplicate rejection.
  const renamed = Buffer.from(zipBuffer);
  const centralOffset = findCentralEntryOffset(renamed, "two.bin");
  const localOffset = renamed.readUInt32LE(centralOffset + 42);
  const caseVariant = Buffer.from("ONE.BIN", "utf8");
  assert.equal(caseVariant.length, Buffer.byteLength("two.bin", "utf8"));
  caseVariant.copy(renamed, centralOffset + 46);
  caseVariant.copy(renamed, localOffset + 30);
  assert.throws(
    () => inventoryReleaseArchive(renamed),
    /archive contains a duplicate entry: ONE\.BIN/,
  );
});

test("rejects overlapping local entry ranges", () => {
  // The overlap is observable only after every per-entry check passes. A STORED
  // first entry cannot be used: changing its declared compressed size is caught
  // first as "inconsistent stored sizes". A DEFLATED first entry can declare a
  // compressed extent one byte into the next local header: its deflate stream
  // still inflates to the declared uncompressed size with a matching CRC (the
  // trailing byte is ignored), and only the post-loop range comparison sees the
  // overlap. This case is therefore reachable from the public API.
  const entries = [
    { name: "plugin.json", data: Buffer.from('{"name":"siyuan-typst-math"}\n'), method: 8 },
    { name: "index.js", data: Buffer.from("module.exports = {};\n") },
    { name: "asset/a.bin", data: Buffer.from([0x07, 0x08, 0x09, 0x0a]) },
  ];
  const zipBuffer = buildZip(entries);
  assert.equal(inventoryReleaseArchive(zipBuffer).files, entries.length);
  const overlapping = Buffer.from(zipBuffer);
  const centralOffset = findCentralEntryOffset(overlapping, "plugin.json");
  const localOffset = overlapping.readUInt32LE(centralOffset + 42);
  const nextLocalOffset = overlapping.readUInt32LE(
    findCentralEntryOffset(overlapping, "index.js") + 42,
  );
  const compressedSize = overlapping.readUInt32LE(centralOffset + 20);
  const localNameLength = Buffer.byteLength("plugin.json", "utf8");
  // The two ranges are adjacent before surgery, so one extra byte is enough.
  assert.equal(localOffset + 30 + localNameLength + compressedSize, nextLocalOffset);
  overlapping.writeUInt32LE(compressedSize + 1, centralOffset + 20);
  overlapping.writeUInt32LE(compressedSize + 1, localOffset + 18);
  assert.throws(
    () => inventoryReleaseArchive(overlapping),
    /archive contains overlapping local entries/,
  );
});

test("rejects a stored entry whose declared compressed and uncompressed sizes disagree", () => {
  const entries = [
    { name: "plugin.json", data: Buffer.from('{"name":"siyuan-typst-math"}\n') },
    { name: "index.js", data: Buffer.from("module.exports = {};\n") },
  ];
  const zipBuffer = buildZip(entries); // method 0: STORED
  assert.equal(inventoryReleaseArchive(zipBuffer).files, entries.length);
  const inconsistent = Buffer.from(zipBuffer);
  const centralOffset = findCentralEntryOffset(inconsistent, "index.js");
  const localOffset = inconsistent.readUInt32LE(centralOffset + 42);
  const compressedSize = inconsistent.readUInt32LE(centralOffset + 20);
  // A STORED entry starts with equal declared sizes; shrinking the compressed
  // size by one in both headers keeps the CRC, flags, method and every range
  // valid, so the stored-size agreement check is the first failure.
  assert.equal(compressedSize, inconsistent.readUInt32LE(centralOffset + 24));
  inconsistent.writeUInt32LE(compressedSize - 1, centralOffset + 20);
  inconsistent.writeUInt32LE(compressedSize - 1, localOffset + 18);
  assert.throws(
    () => inventoryReleaseArchive(inconsistent),
    /archive entry "index\.js" has inconsistent stored sizes/,
  );
});

test("rejects unconsumed bytes between the central directory and the end record", () => {
  const entries = [
    { name: "plugin.json", data: Buffer.from('{"name":"siyuan-typst-math"}\n') },
    { name: "index.js", data: Buffer.from("module.exports = {};\n") },
  ];
  const zipBuffer = buildZip(entries);
  assert.equal(inventoryReleaseArchive(zipBuffer).files, entries.length);
  const endOffset = endRecordOffset(zipBuffer);
  const centralSize = zipBuffer.readUInt32LE(endOffset + 12);
  const centralStart = centralDirectoryOffset(zipBuffer);
  const directoryEnd = centralStart + centralSize;
  const padding = Buffer.alloc(7, 0x5a);
  const padded = Buffer.concat([
    zipBuffer.subarray(0, directoryEnd),
    padding,
    zipBuffer.subarray(directoryEnd),
  ]);
  // Growing the EOCD's central-directory size to cover the inserted bytes keeps
  // the directory inside the end record and every entry well-formed; the entry
  // walk nevertheless stops before the declared end, leaving padding unconsumed.
  const paddedEndOffset = endRecordOffset(padded);
  assert.equal(paddedEndOffset, directoryEnd + padding.length); // the end record moved right by the padding

  padded.writeUInt32LE(centralSize + padding.length, paddedEndOffset + 12);
  assert.equal(padded.readUInt32LE(paddedEndOffset + 16), centralStart);
  assert.equal(centralStart + padded.readUInt32LE(paddedEndOffset + 12), paddedEndOffset);
  assert.throws(
    () => inventoryReleaseArchive(padded),
    /archive central directory contains trailing data/,
  );
});

test("runs through the CLI with JSON output and exit codes", async () => {
  const fixture = await createReleaseFixture();
  const validRun = spawnSync(
    process.execPath,
    [scriptPath, "--root", fixture.distDirectory, "--json"],
    { cwd: fixture.workspace, encoding: "utf8" },
  );
  assert.equal(validRun.status, 0, validRun.stderr);
  const validReport = JSON.parse(validRun.stdout);
  assert.equal(validReport.ok, true);
  assert.deepEqual(validReport.archive, inventoryReleaseArchive(await readFile(fixture.archivePath)));
  await fixture.removeDistFile("README.md");
  await fixture.rebuildArchive();
  const failedRun = spawnSync(
    process.execPath,
    [scriptPath, "--root", fixture.distDirectory, "--json"],
    { cwd: fixture.workspace, encoding: "utf8" },
  );
  assert.equal(failedRun.status, 1, failedRun.stderr);
  const failedReport = JSON.parse(failedRun.stdout);
  assert.equal(failedReport.ok, false);
  assert.equal(
    failedReport.errors.some((error) => error.message.includes("README.md")),
    true,
  );
});

test("imports without side effects or creating files", async () => {
  const emptyDirectory = await createTemporaryDirectory();
  const scriptUrl = pathToFileURL(scriptPath).href;
  const result = spawnSync(
    process.execPath,
    ["--input-type=module", "-e", `await import(${JSON.stringify(scriptUrl)});`],
    { cwd: emptyDirectory, encoding: "utf8" },
  );
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(await readdir(emptyDirectory), []);
});

test("parses CLI arguments and rejects malformed flags", () => {
  const options = parseArguments(["--root", "dist", "--archive", "package.zip", "--json"]);
  assert.equal(options.root, "dist");
  assert.equal(options.archivePath, "package.zip");
  assert.equal(options.json, true);
  assert.throws(() => parseArguments(["--unknown"]), /unknown argument/);
  assert.throws(() => parseArguments(["--root"]), /requires a value/);
});

// --- packed asset storage ---------------------------------------------------
async function packFixture(fixture, { raw = Buffer.from("packed font payload ∫ 中文\n".repeat(300)) } = {}) {
  const sha256 = sha256OfBytes(raw);
  await writeFile(
    fixture.assetsManifestPath,
    `${JSON.stringify({ schemaVersion: 1, sourceObservation: "local-snapshot", totalBytes: raw.length, assets: [{ path: "fonts/Test-Regular.ttf", size: raw.length, sha256 }] }, null, 2)}\n`,
  );
  const transport = gzipSync(raw, { level: 9 });
  const transportSha256 = sha256OfBytes(transport);
  const transportPath = transportPathFor("fonts/Test-Regular.ttf", transportSha256);
  const storage = {
    schema: 1,
    assets: [{
      path: "fonts/Test-Regular.ttf",
      rawSize: raw.length,
      rawSha256: sha256,
      transport: { path: transportPath, codec: "gzip", size: transport.length, sha256: transportSha256 },
    }],
  };
  await fixture.writeDistFile(transportPath, transport);
  await fixture.writeDistFile("asset-storage.json", `${JSON.stringify(storage, null, 2)}\n`);
  await fixture.removeDistFile("fonts/Test-Regular.ttf");
  await fixture.rebuildArchive();
  return { raw, transport, transportPath, storage, sha256 };
}

test("accepts a packed release that replays the locked bytes", async () => {
  const fixture = await createReleaseFixture();
  await packFixture(fixture);
  const report = await validateRelease(releaseOptions(fixture));
  assert.deepEqual(errorMessages(report), []);
  assert.equal(report.ok, true);
  assert.equal(report.assets.storage, "packed");
  assert.equal(report.assets.checked, 1);
  assert.equal(report.assets.packedAssets, 1);
  assert.equal(report.assets.rawAssets, 0);
});

test("rejects a packed release that also ships the raw asset", async () => {
  const fixture = await createReleaseFixture();
  const packed = await packFixture(fixture);
  await fixture.writeDistFile("fonts/Test-Regular.ttf", packed.raw);
  await fixture.rebuildArchive();
  const report = await validateRelease(releaseOptions(fixture));
  assert.equal(report.ok, false);
  assert.match(errorMessages(report).join("\n"), /duplicate-storage/);
});

test("rejects a transport whose bytes do not match the manifest", async () => {
  const fixture = await createReleaseFixture();
  const packed = await packFixture(fixture);
  const tampered = Buffer.from(packed.transport);
  tampered[tampered.length - 1] ^= 0xff;
  await fixture.writeDistFile(packed.transportPath, tampered);
  await fixture.rebuildArchive();
  const report = await validateRelease(releaseOptions(fixture));
  assert.equal(report.ok, false);
  assert.match(errorMessages(report).join("\n"), /transport-(size|hash)-mismatch|transport-decode-error/);
});

test("rejects missing assets when the manifest covers a raw removal", async () => {
  const fixture = await createReleaseFixture();
  const packed = await packFixture(fixture);
  await fixture.removeDistFile(packed.transportPath);
  await fixture.rebuildArchive();
  const report = await validateRelease(releaseOptions(fixture));
  assert.equal(report.ok, false);
  assert.match(errorMessages(report).join("\n"), /transport-missing/);
});
