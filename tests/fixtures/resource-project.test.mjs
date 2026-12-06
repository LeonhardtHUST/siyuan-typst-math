import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import ASSETS_LOCK from "../../scripts/assets-lock.json" with { type: "json" };
import { createResourceProjectDataset } from "../../scripts/test/resource-project.mjs";
import {
  FIXTURE_DATASET_NAMES,
  FIXTURE_SCHEMA_VERSION,
  createFixtureDataset,
  getFixtureDataset,
  listFixtureDatasets,
} from "../../scripts/test/fixtures.mjs";

const EXPECTED_CASE_SPECS = [
  ["resource-project-relative-import", "relative-import", "design-pass"],
  ["resource-project-image-csv", "resource-data", "design-pass"],
  ["resource-project-local-package-font", "local-package-font", "needs-runtime-setup"],
  ["resource-project-escape-rejected", "path-rejection", "rejected"],
  ["resource-project-absolute-path-rejected", "path-rejection", "rejected"],
  ["resource-project-remote-url-rejected", "path-rejection", "rejected"],
  ["resource-project-dependency-changed", "dependency-change", "recompile-required"],
  ["resource-project-multipage", "multipage", "design-pass"],
];
const REQUIRED_PROJECT_PATHS = ["main.typ", "chapters/section.typ", "image-csv.typ", "font-request.typ", "multipage.typ", "rejected/escape.typ", "rejected/absolute.typ", "rejected/remote.typ", "data/points.csv", "assets/diagram.svg", "packages/example/typst.toml", "packages/example/lib.typ", "fonts/fixture-font-placeholder.bin"];

function readUtf8Sha256(text) {
  return createHash("sha256").update(Buffer.from(text, "utf8")).digest("hex");
}

function readBufferSha256(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

function findFile(dataset, relativePath) {
  return dataset.projectFiles.find((fileEntry) => fileEntry.relativePath === relativePath);
}

test("covers every required resource project design case", () => {
  const dataset = createResourceProjectDataset();
  assert.deepEqual(dataset.cases.map((caseEntry) => [caseEntry.caseId, caseEntry.category, caseEntry.expected.outcome]), EXPECTED_CASE_SPECS);
  assert.equal(dataset.cases.length, EXPECTED_CASE_SPECS.length);
  assert.equal(dataset.metadata.caseCount, EXPECTED_CASE_SPECS.length);
  assert.deepEqual(dataset.metadata.categories, [...new Set(EXPECTED_CASE_SPECS.map((specification) => specification[1]))]);
});

test("marks the dataset uncompiled, design-only and free of runtime claims", () => {
  const dataset = createResourceProjectDataset();
  assert.deepEqual([dataset.schemaVersion, dataset.datasetId, dataset.validationState, dataset.compilerValidation, dataset.expectedKind], [FIXTURE_SCHEMA_VERSION, "resource-project", "uncompiled", "not-run", "design"]);
  assert.deepEqual([dataset.metadata.schemaVersion, dataset.metadata.datasetId, dataset.metadata.validationState, dataset.metadata.compilerValidation, dataset.metadata.expectedKind], [FIXTURE_SCHEMA_VERSION, "resource-project", "uncompiled", "not-run", "design"]);
  assert.deepEqual([dataset.metadata.fixtureOnly, dataset.metadata.compilerExecuted, dataset.metadata.deterministic, dataset.metadata.environmentDependent, dataset.metadata.randomnessUsed, dataset.metadata.generatedAt], [true, false, true, false, false, null]);
  assert.deepEqual([dataset.metadata.networkAccessed, dataset.metadata.packageRegistryAccessed, dataset.metadata.downloadsPerformed, dataset.metadata.wasmLoaded, dataset.metadata.realWorkspaceAccessed, dataset.metadata.fontCompiled], [false, false, false, false, false, false]);
  assert.equal(dataset.metadata.generatedBy, "scripts/test/resource-project.mjs");
  for (const caseEntry of dataset.cases) {
    assert.equal(caseEntry.compilerValidation, "not-run");
    assert.equal(caseEntry.expectedKind, "design");
    assert.equal(typeof caseEntry.expected.outcome, "string");
  }
});

test("keeps every project file inside the virtual project root", () => {
  const dataset = createResourceProjectDataset();
  assert.deepEqual(dataset.projectFiles.map((fileEntry) => fileEntry.relativePath), REQUIRED_PROJECT_PATHS);
  assert.equal(new Set(REQUIRED_PROJECT_PATHS).size, REQUIRED_PROJECT_PATHS.length);
  for (const fileEntry of dataset.projectFiles) {
    assert.ok(fileEntry.path.startsWith("/project/"));
    assert.equal(fileEntry.path, `/project/${fileEntry.relativePath}`);
    assert.ok(!fileEntry.relativePath.startsWith("/"));
    assert.ok(!fileEntry.relativePath.includes("\\"));
    assert.ok(!fileEntry.relativePath.split("/").includes(".."));
    assert.ok(Number.isSafeInteger(fileEntry.bytes) && fileEntry.bytes > 0);
    assert.match(fileEntry.sha256, /^[0-9a-f]{64}$/);
  }
});

test("computes byte length and SHA-256 from every actual fixture body", () => {
  const dataset = createResourceProjectDataset();
  for (const fileEntry of dataset.projectFiles) {
    if (Object.hasOwn(fileEntry, "text")) {
      assert.equal(fileEntry.bytes, Buffer.byteLength(fileEntry.text, "utf8"));
      assert.equal(fileEntry.sha256, readUtf8Sha256(fileEntry.text));
      assert.equal(Object.hasOwn(fileEntry, "payload"), false);
    } else {
      const payloadBuffer = Buffer.from(fileEntry.payload, "base64");
      assert.equal(fileEntry.bytes, payloadBuffer.byteLength);
      assert.equal(fileEntry.sha256, readBufferSha256(payloadBuffer));
      assert.equal(Object.hasOwn(fileEntry, "text"), false);
    }
  }
});

test("preserves CRLF line endings and mixed Chinese text in source bodies", () => {
  const dataset = createResourceProjectDataset();
  const sectionFile = findFile(dataset, "chapters/section.typ");
  assert.equal(sectionFile.lineEndings, "crlf");
  assert.ok(sectionFile.text.includes("\r\n"));
  assert.equal(sectionFile.text.replaceAll("\r\n", "").includes("\n"), false);
  assert.equal(findFile(dataset, "main.typ").lineEndings, "lf");
  assert.ok(findFile(dataset, "main.typ").text.includes("中文正文"));
  assert.ok(findFile(dataset, "multipage.typ").text.includes("多页设计"));
  assert.ok(findFile(dataset, "data/points.csv").text.includes("甲"));
});

test("describes CSV and SVG as source resources rather than safe output HTML", () => {
  const dataset = createResourceProjectDataset();
  assert.equal(dataset.metadata.resourceCount, 3);
  const csvDescriptor = dataset.resources.find((resourceEntry) => resourceEntry.resourceId === "fixture-csv");
  const svgDescriptor = dataset.resources.find((resourceEntry) => resourceEntry.resourceId === "fixture-svg-source");
  const fontDescriptor = dataset.resources.find((resourceEntry) => resourceEntry.resourceId === "fixture-font-placeholder");
  assert.deepEqual([csvDescriptor.role, csvDescriptor.renderedAsHtml, csvDescriptor.outputArtifact], ["tabular-source", false, false]);
  assert.deepEqual([svgDescriptor.role, svgDescriptor.outputArtifact, svgDescriptor.sanitizedOutput, svgDescriptor.treatedAsSafeHtml], ["source-resource", false, false, false]);
  assert.equal(svgDescriptor.path, findFile(dataset, "assets/diagram.svg").path);
  assert.equal(svgDescriptor.sha256, findFile(dataset, "assets/diagram.svg").sha256);
  assert.deepEqual([fontDescriptor.role, fontDescriptor.renderable, fontDescriptor.isRealFont], ["font-bytes", false, false]);
  assert.equal(findFile(dataset, "assets/diagram.svg").text.startsWith("<svg "), true);
  assert.equal(findFile(dataset, "assets/diagram.svg").mediaType, "image/svg+xml");
});

test("declares synthetic font bytes design-only and keeps the real asset lock honest", () => {
  const dataset = createResourceProjectDataset();
  const fontFile = findFile(dataset, "fonts/fixture-font-placeholder.bin");
  const lockIdentity = ASSETS_LOCK.verifiedIdentities[0];
  assert.deepEqual(
    [dataset.fontLock.fontSource, dataset.fontLock.role, dataset.fontLock.verificationState, dataset.fontLock.runtimeRequirement],
    ["fixture-font-placeholder", "font-bytes", "design-only", "needs-runtime-setup"],
  );
  assert.deepEqual(
    [dataset.fontLock.canCompileAtDesignTime, dataset.fontLock.payloadRenderable, dataset.fontLock.isRealFont, fontFile.renderable, fontFile.isRealFont, fontFile.validFont],
    [false, false, false, false, false, false],
  );
  assert.equal(dataset.fontLock.fixturePayloadSha256, fontFile.sha256);
  assert.ok(Buffer.from(fontFile.payload, "base64").toString("utf8").includes("FIXTURE-FONT-PLACEHOLDER"));
  assert.deepEqual(
    [dataset.metadata.fontSource, dataset.metadata.fontFixtureIsRealFont, dataset.metadata.fontPayloadRenderable],
    ["fixture-font-placeholder", false, false],
  );
  assert.equal(dataset.assetLockReference.sourcePath, "scripts/assets-lock.json");
  assert.equal(dataset.assetLockReference.loadedBy, "static-json-import");
  assert.deepEqual(dataset.assetLockReference.verifiedIdentity, lockIdentity);
  assert.equal(dataset.metadata.realAssetSha256, lockIdentity.sha256);
  assert.notEqual(dataset.metadata.fixtureFontSha256, lockIdentity.sha256);
  assert.deepEqual([dataset.assetLockReference.fixtureBytesMatchVerifiedAsset, dataset.metadata.realAssetFingerprintUsedForFixtureBytes], [false, false]);
});

test("derives a synthetic local package lock without downloading a package", () => {
  const dataset = createResourceProjectDataset();
  assert.deepEqual(
    [dataset.projectPackage.namespace, dataset.projectPackage.packageName, dataset.projectPackage.version, dataset.projectPackage.virtual, dataset.projectPackage.universePackage, dataset.projectPackage.downloaded],
    ["local", "example", "0.0.0", true, false, false],
  );
  assert.equal(dataset.projectPackage.lockDerivedSynthetic, true);
  assert.equal(dataset.projectPackage.entrySha256, findFile(dataset, "packages/example/lib.typ").sha256);
  assert.equal(dataset.projectPackage.manifestSha256, findFile(dataset, "packages/example/typst.toml").sha256);
  assert.equal(dataset.projectPackage.lockSha256, readUtf8Sha256(dataset.projectPackage.lockText));
  assert.ok(dataset.projectPackage.lockText.includes('"version": "0.0.0"'));
  assert.ok(dataset.projectPackage.lockText.includes('"downloaded": false'));
  assert.deepEqual([dataset.metadata.localPackageVersion, dataset.metadata.universePackage], ["0.0.0", false]);
});

test("resolves relative imports and rejects escape, absolute and remote references", () => {
  const dataset = createResourceProjectDataset();
  const relativeCase = dataset.cases.find((caseEntry) => caseEntry.caseId === "resource-project-relative-import");
  assert.deepEqual([relativeCase.importRefs[0].expectedResolution, Boolean(findFile(dataset, "chapters/section.typ"))], ["accepted", true]);
  const rejectedCases = dataset.cases.filter((caseEntry) => caseEntry.expected.outcome === "rejected");
  assert.deepEqual(
    rejectedCases.map((caseEntry) => [caseEntry.expected.rejectionCode, caseEntry.importRefs[0].specifier, caseEntry.importRefs[0].expectedResolution]),
    [
      ["path-escape", "../../outside.typ", "rejected"],
      ["absolute-path", "/opt/shared/lib.typ", "rejected"],
      ["remote-url", "https://example.invalid/packages/lib.typ", "rejected"],
    ],
  );
  assert.equal(dataset.projectFiles.every((fileEntry) => fileEntry.path.startsWith("/project/")), true);
});

test("records a dependency fingerprint change that forbids cache reuse", () => {
  const dataset = createResourceProjectDataset();
  const change = dataset.dependencyChange;
  const changeCase = dataset.cases.find((caseEntry) => caseEntry.caseId === "resource-project-dependency-changed");
  assert.deepEqual([change.previousVersion, change.currentVersion], ["0.0.0", "0.0.1"]);
  assert.equal(change.previousEntrySha256, readUtf8Sha256(change.previousEntryText));
  assert.equal(change.currentEntrySha256, readUtf8Sha256(change.currentEntryText));
  assert.notEqual(change.previousEntrySha256, change.currentEntrySha256);
  assert.equal(change.previousLockSha256, readUtf8Sha256(change.previousLockText));
  assert.equal(change.currentLockSha256, readUtf8Sha256(change.currentLockText));
  assert.notEqual(change.previousLockSha256, change.currentLockSha256);
  assert.deepEqual([change.fingerprintChanged, change.versionChanged, change.cacheReuseExpected], [true, true, false]);
  assert.deepEqual([changeCase.expected.outcome, changeCase.expected.cacheReuse], ["recompile-required", false]);
});

test("keeps page breaks, numbering and reference labels literal in the multipage case", () => {
  const dataset = createResourceProjectDataset();
  const multipageFile = findFile(dataset, "multipage.typ");
  const multipageCase = dataset.cases.find((caseEntry) => caseEntry.caseId === "resource-project-multipage");
  assert.ok(multipageFile.text.includes("#pagebreak()"));
  assert.ok(multipageFile.text.includes('#set heading(numbering: "1.1")'));
  assert.equal(multipageCase.expected.pageCountAtLeast, 2);
  assert.deepEqual(multipageCase.references.map((referenceEntry) => referenceEntry.label), ["fig:demo", "eq:main"]);
  for (const referenceEntry of multipageCase.references) {
    assert.ok(multipageFile.text.includes(referenceEntry.syntax));
  }
});

test("rejects unknown options and non-object options", () => {
  assert.throws(() => createResourceProjectDataset(null), TypeError);
  assert.throws(() => createResourceProjectDataset([]), TypeError);
  assert.throws(() => createResourceProjectDataset("options"), TypeError);
  assert.throws(() => createResourceProjectDataset({ count: 10 }), TypeError);
  assert.throws(() => createResourceProjectDataset({ extra: true }), TypeError);
});

test("returns byte-identical pure JSON on repeated calls without shared mutable state", () => {
  const firstDataset = createResourceProjectDataset();
  const secondDataset = createResourceProjectDataset();
  assert.equal(JSON.stringify(firstDataset), JSON.stringify(secondDataset));
  assert.deepEqual(JSON.parse(JSON.stringify(firstDataset)), firstDataset);
  const originalSource = firstDataset.projectFiles[0].text;
  firstDataset.projectFiles[0].text = "mutated";
  firstDataset.cases[0].expected.outcome = "mutated";
  firstDataset.resources[0].sha256 = "mutated";
  firstDataset.fontLock.payloadRenderable = true;
  firstDataset.assetLockReference.verifiedIdentity.sha256 = "mutated";
  const thirdDataset = createResourceProjectDataset();
  assert.equal(thirdDataset.projectFiles[0].text, originalSource);
  assert.deepEqual(
    [thirdDataset.cases[0].expected.outcome, thirdDataset.fontLock.payloadRenderable],
    ["design-pass", false],
  );
  assert.notEqual(thirdDataset.resources[0].sha256, "mutated");
  assert.notEqual(thirdDataset.assetLockReference.verifiedIdentity.sha256, "mutated");
});

test("registers resource-project as the sixth dataset through every fixture entry point", () => {
  assert.deepEqual(listFixtureDatasets(), ["small", "cache-order", "race", "large-unique", "large-repeat", "resource-project"]);
  assert.deepEqual([...FIXTURE_DATASET_NAMES], listFixtureDatasets());
  assert.equal(FIXTURE_DATASET_NAMES.length, 6);
  assert.equal(JSON.stringify(createFixtureDataset("resource-project")), JSON.stringify(createResourceProjectDataset()));
  assert.equal(JSON.stringify(getFixtureDataset("resource-project")), JSON.stringify(createFixtureDataset("resource-project")));
  for (const datasetName of FIXTURE_DATASET_NAMES) {
    const dataset = createFixtureDataset(datasetName);
    assert.deepEqual(
      [dataset.schemaVersion, dataset.metadata.schemaVersion, dataset.metadata.fixtureOnly, dataset.metadata.compilerExecuted, dataset.metadata.deterministic],
      [FIXTURE_SCHEMA_VERSION, FIXTURE_SCHEMA_VERSION, true, false, true],
    );
  }
});
