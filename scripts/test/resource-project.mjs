import { createHash } from "node:crypto";
import ASSETS_LOCK from "../assets-lock.json" with { type: "json" };

const FIXTURE_SCHEMA_VERSION = 1;
const RESOURCE_PROJECT_ID = "resource-project";
const PROJECT_ROOT = "/project";
const FONT_PLACEHOLDER_TEXT = "FIXTURE-FONT-PLACEHOLDER-NOT-A-REAL-FONT";
const SVG_SOURCE = '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="16"><rect width="24" height="16" fill="#336699"/></svg>';
const CSV_SOURCE = 'name,value,label\nalpha,1,"甲"\nbeta,2,"乙"';
const MAIN_SOURCE = ['#set page(width: auto, height: auto)', '#import "chapters/section.typ": section-body', "#section-body", "中文正文：相对导入与分页资源设计。"].join("\n");
const SECTION_SOURCE = ["#let section-body = [相对导入章节]", "= 相对导入章节", "中文段落保留 CRLF 行尾。"].join("\r\n");
const IMAGE_CSV_SOURCE = ["#set page(width: auto, height: auto)", '#let points-text = read("data/points.csv")', '#image("assets/diagram.svg", width: 12pt)', "中文资源：CSV 与 SVG 源文件。"].join("\n");
const FONT_REQUEST_SOURCE = ['#import "@local/example:0.0.0": example-mark', '#set text(font: "Fixture Font Placeholder")', "#example-mark", "中文：等待运行时字体与本地包。"].join("\n");
const ESCAPE_SOURCE = ['#import "../../outside.typ": leaked', "中文：越界导入应被拒绝。"].join("\n");
const ABSOLUTE_SOURCE = ['#import "/opt/shared/lib.typ": host-library', "中文：宿主绝对路径应被拒绝。"].join("\n");
const REMOTE_SOURCE = ['#import "https://example.invalid/packages/lib.typ": remote-library', "中文：远程 URL 应被拒绝。"].join("\n");
const MULTIPAGE_SOURCE = ['#set heading(numbering: "1.1")', "#set page(width: auto, height: auto)", "= 多页设计第一章", "参见 @fig:demo 与 @eq:main。", "#pagebreak()", "= 多页设计第二章", "#figure([中文图内容], caption: [中文图注]) <fig:demo>", "$ E = m c^2 $ <eq:main>"].join("\n");
const PACKAGE_MANIFEST_SOURCE = ["[package]", 'name = "example"', 'version = "0.0.0"', 'entrypoint = "lib.typ"'].join("\n");
const PACKAGE_ENTRY_SOURCE = ["#let example-mark = [本地虚拟包标记]", "中文：本地虚拟包内容。"].join("\n");
const CHANGED_PACKAGE_ENTRY_SOURCE = ["#let example-mark = [本地虚拟包标记二版]", "中文：依赖内容变化。"].join("\n");
const ASSET_LOCK_SEED = Object.freeze({ sourcePath: "scripts/assets-lock.json", loadedBy: "static-json-import", schemaVersion: ASSETS_LOCK.schemaVersion, verifiedIdentity: Object.freeze({ ...ASSETS_LOCK.verifiedIdentities[0] }) });

function readSha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function detectLineEndings(text) {
  if (text.includes("\r\n")) return "crlf";
  return text.includes("\n") ? "lf" : "none";
}

function createTextFile(relativePath, text, mediaType) {
  const buffer = Buffer.from(text, "utf8");
  return { path: `${PROJECT_ROOT}/${relativePath}`, relativePath, mediaType, encoding: "utf-8", lineEndings: detectLineEndings(text), bytes: buffer.byteLength, sha256: readSha256(buffer), role: "source", text };
}

function createBinaryFile(relativePath, sourceText) {
  const buffer = Buffer.from(sourceText, "utf8");
  return { path: `${PROJECT_ROOT}/${relativePath}`, relativePath, mediaType: "application/octet-stream", encoding: "base64", bytes: buffer.byteLength, sha256: readSha256(buffer), role: "font-bytes", payload: buffer.toString("base64"), renderable: false, isRealFont: false, validFont: false };
}

function createProjectFiles() {
  return [
    createTextFile("main.typ", MAIN_SOURCE, "text/typst"),
    createTextFile("chapters/section.typ", SECTION_SOURCE, "text/typst"),
    createTextFile("image-csv.typ", IMAGE_CSV_SOURCE, "text/typst"),
    createTextFile("font-request.typ", FONT_REQUEST_SOURCE, "text/typst"),
    createTextFile("multipage.typ", MULTIPAGE_SOURCE, "text/typst"),
    createTextFile("rejected/escape.typ", ESCAPE_SOURCE, "text/typst"),
    createTextFile("rejected/absolute.typ", ABSOLUTE_SOURCE, "text/typst"),
    createTextFile("rejected/remote.typ", REMOTE_SOURCE, "text/typst"),
    createTextFile("data/points.csv", CSV_SOURCE, "text/csv"),
    createTextFile("assets/diagram.svg", SVG_SOURCE, "image/svg+xml"),
    createTextFile("packages/example/typst.toml", PACKAGE_MANIFEST_SOURCE, "application/toml"),
    createTextFile("packages/example/lib.typ", PACKAGE_ENTRY_SOURCE, "text/typst"),
    createBinaryFile("fonts/fixture-font-placeholder.bin", FONT_PLACEHOLDER_TEXT),
  ];
}

function findProjectFile(projectFiles, relativePath) {
  return projectFiles.find((fileEntry) => fileEntry.relativePath === relativePath);
}

function pickResource(projectFiles, relativePath) {
  const fileEntry = findProjectFile(projectFiles, relativePath);
  return { path: fileEntry.path, bytes: fileEntry.bytes, sha256: fileEntry.sha256 };
}

function createResourceDescriptors(projectFiles) {
  return [
    { resourceId: "fixture-csv", role: "tabular-source", ...pickResource(projectFiles, "data/points.csv"), outputArtifact: false, renderedAsHtml: false },
    { resourceId: "fixture-svg-source", role: "source-resource", ...pickResource(projectFiles, "assets/diagram.svg"), outputArtifact: false, sanitizedOutput: false, treatedAsSafeHtml: false },
    { resourceId: "fixture-font-placeholder", role: "font-bytes", ...pickResource(projectFiles, "fonts/fixture-font-placeholder.bin"), renderable: false, isRealFont: false },
  ];
}

function createPackageLockText(entrySha256, version) {
  return JSON.stringify({ schemaVersion: 1, source: "local-virtual-fixture", packageName: "example", version, entrySha256, downloaded: false }, null, 2);
}

function createAssetLockReference(fontFile) {
  const verifiedIdentity = ASSET_LOCK_SEED.verifiedIdentity;
  return { ...ASSET_LOCK_SEED, verifiedIdentity: { ...verifiedIdentity }, fixtureFontSha256: fontFile.sha256, fixtureBytesMatchVerifiedAsset: fontFile.sha256 === verifiedIdentity.sha256 };
}

function createCase(caseId, category, entryRelativePath, expected, extras = {}) {
  return { caseId, category, compilerValidation: "not-run", expectedKind: "design", expected, entryRelativePath, entryPath: `${PROJECT_ROOT}/${entryRelativePath}`, resourceRelativePaths: [], importRefs: [], ...extras };
}

function createCases(fontLock, dependencyChange) {
  return [
    createCase("resource-project-relative-import", "relative-import", "main.typ", { outcome: "design-pass", importResolution: "relative", pageCountAtLeast: 1 }, {
      resourceRelativePaths: ["chapters/section.typ"],
      importRefs: [{ specifier: "chapters/section.typ", kind: "relative", expectedResolution: "accepted" }],
    }),
    createCase("resource-project-image-csv", "resource-data", "image-csv.typ", { outcome: "design-pass", resourceDataParsedAtDesignTime: false, pageCountAtLeast: 1 }, {
      resourceRelativePaths: ["data/points.csv", "assets/diagram.svg"],
    }),
    createCase("resource-project-local-package-font", "local-package-font", "font-request.typ", { outcome: "needs-runtime-setup", requiresLocalPackage: true, requiresFontBytes: true }, {
      fontLockId: fontLock.descriptorId,
      importRefs: [{ specifier: "@local/example:0.0.0", kind: "local-package", expectedResolution: "needs-runtime" }],
    }),
    createCase("resource-project-escape-rejected", "path-rejection", "rejected/escape.typ", { outcome: "rejected", rejectionCode: "path-escape" }, {
      importRefs: [{ specifier: "../../outside.typ", kind: "relative-escape", expectedResolution: "rejected" }],
    }),
    createCase("resource-project-absolute-path-rejected", "path-rejection", "rejected/absolute.typ", { outcome: "rejected", rejectionCode: "absolute-path" }, {
      importRefs: [{ specifier: "/opt/shared/lib.typ", kind: "absolute-path", expectedResolution: "rejected" }],
    }),
    createCase("resource-project-remote-url-rejected", "path-rejection", "rejected/remote.typ", { outcome: "rejected", rejectionCode: "remote-url" }, {
      importRefs: [{ specifier: "https://example.invalid/packages/lib.typ", kind: "remote-url", expectedResolution: "rejected" }],
    }),
    createCase("resource-project-dependency-changed", "dependency-change", "packages/example/lib.typ", { outcome: "recompile-required", cacheReuse: false, fingerprintChanged: true, versionChanged: true }, {
      dependencyChange,
    }),
    createCase("resource-project-multipage", "multipage", "multipage.typ", { outcome: "design-pass", pageCountAtLeast: 2, numberingStyle: "1.1" }, {
      references: [{ label: "fig:demo", syntax: "@fig:demo" }, { label: "eq:main", syntax: "@eq:main" }],
    }),
  ];
}

function assertOptionObject(options) {
  if (typeof options !== "object" || options === null || Array.isArray(options)) {
    throw new TypeError(`${RESOURCE_PROJECT_ID} options must be a plain object`);
  }
  const optionKeys = Object.keys(options);
  if (optionKeys.length > 0) {
    throw new TypeError(`${RESOURCE_PROJECT_ID} does not accept option ${optionKeys[0]}`);
  }
}

function finalizeResourceProjectDataset(datasetBody, datasetMetadata) {
  return {
    schemaVersion: FIXTURE_SCHEMA_VERSION,
    datasetId: RESOURCE_PROJECT_ID,
    validationState: "uncompiled",
    compilerValidation: "not-run",
    expectedKind: "design",
    ...datasetBody,
    metadata: {
      schemaVersion: FIXTURE_SCHEMA_VERSION, datasetId: RESOURCE_PROJECT_ID, validationState: "uncompiled", compilerValidation: "not-run", expectedKind: "design",
      fixtureOnly: true, compilerExecuted: false, deterministic: true, environmentDependent: false, randomnessUsed: false, generatedAt: null,
      generatedBy: "scripts/test/resource-project.mjs",
      ...datasetMetadata,
    },
  };
}

export function createResourceProjectDataset(options = {}) {
  assertOptionObject(options);
  const projectFiles = createProjectFiles();
  const resources = createResourceDescriptors(projectFiles);
  const fontFile = findProjectFile(projectFiles, "fonts/fixture-font-placeholder.bin");
  const packageManifest = findProjectFile(projectFiles, "packages/example/typst.toml");
  const packageEntry = findProjectFile(projectFiles, "packages/example/lib.typ");
  const fontLock = {
    descriptorId: "fixture-font-lock", fontSource: "fixture-font-placeholder", role: "font-bytes", verificationState: "design-only",
    runtimeRequirement: "needs-runtime-setup", canCompileAtDesignTime: false, payloadRenderable: false, isRealFont: false,
    fixturePayloadPath: fontFile.path, fixturePayloadBytes: fontFile.bytes, fixturePayloadSha256: fontFile.sha256,
  };
  const previousEntrySha256 = readSha256(Buffer.from(PACKAGE_ENTRY_SOURCE, "utf8"));
  const currentEntrySha256 = readSha256(Buffer.from(CHANGED_PACKAGE_ENTRY_SOURCE, "utf8"));
  const previousLockText = createPackageLockText(previousEntrySha256, "0.0.0");
  const currentLockText = createPackageLockText(currentEntrySha256, "0.0.1");
  const dependencyChange = {
    packageName: "example", previousVersion: "0.0.0", currentVersion: "0.0.1", previousEntryText: PACKAGE_ENTRY_SOURCE, currentEntryText: CHANGED_PACKAGE_ENTRY_SOURCE,
    previousEntrySha256, currentEntrySha256, previousLockText, currentLockText,
    previousLockSha256: readSha256(Buffer.from(previousLockText, "utf8")), currentLockSha256: readSha256(Buffer.from(currentLockText, "utf8")),
    fingerprintChanged: true, versionChanged: true, cacheReuseExpected: false,
  };
  const cases = createCases(fontLock, dependencyChange);
  const packageLockText = createPackageLockText(packageEntry.sha256, "0.0.0");
  const projectPackage = {
    namespace: "local", packageName: "example", version: "0.0.0", virtual: true, universePackage: false, registryPackage: false, downloaded: false,
    lockDerivedSynthetic: true, entryPath: packageEntry.path, manifestPath: packageManifest.path,
    entrySha256: packageEntry.sha256, manifestSha256: packageManifest.sha256, lockText: packageLockText, lockSha256: readSha256(Buffer.from(packageLockText, "utf8")),
  };
  const datasetBody = { projectRoot: PROJECT_ROOT, projectFiles, resources, projectPackage, fontLock, dependencyChange, assetLockReference: createAssetLockReference(fontFile), cases };
  const categories = [...new Set(cases.map((caseEntry) => caseEntry.category))];
  return finalizeResourceProjectDataset(datasetBody, {
    caseCount: cases.length, categories, projectFileCount: projectFiles.length, resourceCount: resources.length,
    networkAccessed: false, packageRegistryAccessed: false, downloadsPerformed: false, wasmLoaded: false, realWorkspaceAccessed: false, fontCompiled: false,
    fontSource: fontLock.fontSource, fontFixtureIsRealFont: false, fontPayloadRenderable: false,
    localPackageVersion: projectPackage.version, universePackage: false,
    assetLockSource: ASSET_LOCK_SEED.sourcePath, assetLockLoadedBy: ASSET_LOCK_SEED.loadedBy,
    fixtureFontSha256: fontFile.sha256, realAssetSha256: ASSET_LOCK_SEED.verifiedIdentity.sha256, realAssetFingerprintUsedForFixtureBytes: false,
  });
}
