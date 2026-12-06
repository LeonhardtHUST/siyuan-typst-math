import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

const sourcesPath = fileURLToPath(new URL("../../public/licenses/SOURCES.json", import.meta.url));
const assetsLockPath = fileURLToPath(new URL("../../scripts/assets-lock.json", import.meta.url));

const legalTexts = [
  {
    storedPath: "public/licenses/typst-assets/LICENSE",
    bytes: 9723,
    sha256: "62c7a1e35f56406896d7aa7ca52d0cc0d272ac022b5d2796e7d6905db8a3636a",
  },
  {
    storedPath: "public/licenses/typst-assets/NOTICE",
    bytes: 22100,
    sha256: "e33cd2ec7ac4730aff2497293c4012cfeb2560099563cc2fafc30ff120433d06",
  },
  {
    storedPath: "public/licenses/typst-dev-assets/LICENSE",
    bytes: 9723,
    sha256: "62c7a1e35f56406896d7aa7ca52d0cc0d272ac022b5d2796e7d6905db8a3636a",
  },
  {
    storedPath: "public/licenses/typst-dev-assets/NOTICE",
    bytes: 42509,
    sha256: "731867d8ad792758b7fe65f604088ad35e5853ab761b1d57e31a09379a98e38f",
  },
];

const inriaFiles = [
  "InriaSerif-Bold.ttf",
  "InriaSerif-BoldItalic.ttf",
  "InriaSerif-Italic.ttf",
  "InriaSerif-Regular.ttf",
];

function repositoryPath(storedPath) {
  return fileURLToPath(new URL(`../../${storedPath}`, import.meta.url));
}

function sha256Of(contents) {
  return createHash("sha256").update(contents).digest("hex");
}

function compareStrings(left, right) {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function globToRegExp(pattern) {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]*");
  return new RegExp(`^${escaped}$`);
}

function noticeBasenames(globValue) {
  return globValue.split(", ").map((token) => token.split("/").pop());
}

function containsKey(value, key) {
  if (Array.isArray(value)) return value.some((item) => containsKey(item, key));
  if (value !== null && typeof value === "object") {
    return Object.keys(value).some((name) => name === key || containsKey(value[name], key));
  }
  return false;
}

async function readSources() {
  return JSON.parse(await readFile(sourcesPath, "utf8"));
}

async function readAssetsLock() {
  return JSON.parse(await readFile(assetsLockPath, "utf8"));
}

test("pinned legal texts still match their exact byte counts and digests", async () => {
  for (const legal of legalTexts) {
    const contents = await readFile(repositoryPath(legal.storedPath));
    assert.equal(contents.length, legal.bytes, `${legal.storedPath} byte count drifted`);
    assert.equal(sha256Of(contents), legal.sha256, `${legal.storedPath} digest drifted`);
  }
});

test("sources entries agree with the legal texts that are on disk", async () => {
  const document = await readSources();
  assert.equal(document.schemaVersion, "1.1");
  assert.equal(document.revision.legalTextBytesModified, false);
  assert.equal(document.boundary.task25ModifiedLegalTexts, false);
  assert.equal(document.sources.length, legalTexts.length);
  const storedPaths = document.sources.map((entry) => entry.storedPath);
  assert.deepEqual([...storedPaths].sort(compareStrings), legalTexts.map((legal) => legal.storedPath).sort(compareStrings));
  for (const legal of legalTexts) {
    const entry = document.sources.find((candidate) => candidate.storedPath === legal.storedPath);
    assert.ok(entry, `${legal.storedPath} has no sources entry`);
    assert.equal(entry.bytes, legal.bytes);
    assert.equal(entry.sha256, legal.sha256);
    const contents = await readFile(repositoryPath(legal.storedPath));
    assert.equal(sha256Of(contents), legal.sha256);
  }
  const licenseEntries = document.sources.filter((entry) => entry.id.endsWith("/LICENSE"));
  assert.equal(licenseEntries.length, 2);
  for (const entry of licenseEntries) {
    assert.equal(entry.sha256, legalTexts[0].sha256);
    assert.equal(entry.bytes, legalTexts[0].bytes);
  }
});

test("inria declaration quotes the upstream notice literally", async () => {
  const document = await readSources();
  const notice = await readFile(repositoryPath("public/licenses/typst-dev-assets/NOTICE"), "utf8");
  assert.equal(notice.includes("Inria fonts in assets/fonts/Inria*.ttf"), true);
  assert.equal(notice.includes("Copyright 2017 The Inria Sans Project Authors"), true);
  assert.equal(notice.includes("The SIL Open Font License Version 1.1 applies to:"), true);
  const family = document.fontFamilies.find((entry) => entry.component === "Inria");
  assert.ok(family, "fontFamilies must record the Inria section");
  assert.equal(family.repository, "typst/typst-dev-assets");
  assert.equal(family.upstreamNoticeGlob, "assets/fonts/Inria*.ttf");
  assert.equal(family.declaredLicense, "SIL Open Font License 1.1");
  assert.equal(family.declaredCopyright, "Copyright 2017 The Inria Sans Project Authors");
  assert.equal(family.noticeSection, "The SIL Open Font License Version 1.1 applies to:");
  assert.equal(family.distributedByPlugin, true);
  assert.equal(family.evidenceClass, "sourceDeclaration");
  assert.equal("bundledPathGlob" in family, false);
  const lock = await readAssetsLock();
  const matcher = globToRegExp("Inria*.ttf");
  for (const name of inriaFiles) {
    assert.equal(matcher.test(name), true, `${name} does not match the Inria notice glob`);
    assert.equal(lock.assets.some((asset) => asset.path === `fonts/${name}`), true, `${name} missing from assets-lock.json`);
    assert.equal(document.pluginBundle.includes(`public/fonts/${name}`), true, `${name} missing from pluginBundle`);
  }
});

test("every font family records a literal notice path instead of a distribution path", async () => {
  const document = await readSources();
  const notices = {
    "typst/typst-assets": await readFile(repositoryPath("public/licenses/typst-assets/NOTICE"), "utf8"),
    "typst/typst-dev-assets": await readFile(repositoryPath("public/licenses/typst-dev-assets/NOTICE"), "utf8"),
  };
  assert.equal(containsKey(document, "bundledPathGlob"), false);
  for (const family of document.fontFamilies) {
    assert.equal(typeof family.upstreamNoticeGlob, "string", `${family.component} has no upstreamNoticeGlob`);
    assert.equal(typeof family.distributedByPlugin, "boolean", `${family.component} has no distribution flag`);
    assert.equal(family.evidenceClass, "sourceDeclaration");
    for (const token of family.upstreamNoticeGlob.split(", ")) {
      assert.equal(notices[family.repository].includes(token), true, `${family.component} path ${token} is not literal notice text`);
    }
  }
});

test("undistributed notice components are excluded from the plugin bundle", async () => {
  const document = await readSources();
  const excludedFamilies = document.fontFamilies.filter((entry) => entry.distributedByPlugin === false);
  assert.equal(excludedFamilies.length, 8);
  assert.equal(document.explicitExclusions.length, excludedFamilies.length);
  const bundleNames = document.pluginBundle.map((entry) => entry.split("/").pop());
  for (const family of excludedFamilies) {
    const exclusion = document.explicitExclusions.find((entry) => entry.component === family.component);
    assert.ok(exclusion, `${family.component} must be listed in explicitExclusions`);
    assert.equal(exclusion.repository, family.repository);
    assert.equal(exclusion.distributedByPlugin, false);
    for (const basename of noticeBasenames(family.upstreamNoticeGlob)) {
      const matcher = globToRegExp(basename);
      assert.equal(bundleNames.some((existing) => matcher.test(existing)), false, `${family.component} must not be bundled`);
    }
  }
  const fira = document.explicitExclusions.find((entry) => entry.component === "Fira Math");
  assert.ok(fira);
  assert.equal(fira.upstreamNoticeGlob, "assets/fonts/FiraMath*.otf");
  assert.equal(fira.declaredLicense, "SIL Open Font License 1.1");
  assert.equal(fira.declaredCopyright, "Copyright (C) 2018--2021 by Xiangdong Zeng <xdzeng96@gmail.com>");
  const notice = await readFile(repositoryPath("public/licenses/typst-dev-assets/NOTICE"), "utf8");
  assert.equal(notice.includes(fira.declaredCopyright), true);
  assert.equal(notice.includes(fira.upstreamNoticeGlob), true);
});

test("plugin bundle matches assets-lock without omission or duplication", async () => {
  const document = await readSources();
  const lock = await readAssetsLock();
  assert.equal(lock.assets.length, 25);
  assert.equal(document.pluginBundle.length, 25);
  assert.equal(new Set(document.pluginBundle).size, 25);
  assert.equal(document.boundary.task25ModifiedAssetsLock, false);
  const expected = lock.assets.map((asset) => `public/${asset.path}`);
  assert.deepEqual([...document.pluginBundle].sort(compareStrings), [...expected].sort(compareStrings));
  assert.equal(document.pluginBundle.filter((entry) => entry.startsWith("public/fonts/")).length, 23);
  assert.equal(document.pluginBundle.filter((entry) => entry.startsWith("public/wasm/")).length, 2);
  assert.deepEqual(document.pluginBundleCoverage.counts, { total: 25, fonts: 23, wasm: 2 });
});

test("distributed notice sections match exactly the fonts the plugin ships", async () => {
  const document = await readSources();
  const bundleFonts = document.pluginBundle
    .filter((entry) => entry.startsWith("public/fonts/"))
    .map((entry) => entry.split("/").pop());
  const distributedFamilies = document.fontFamilies.filter((entry) => entry.distributedByPlugin === true);
  assert.equal(distributedFamilies.length, 5);
  const matched = new Set();
  for (const family of distributedFamilies) {
    const basename = noticeBasenames(family.upstreamNoticeGlob)[0];
    const matcher = globToRegExp(basename);
    const hits = bundleFonts.filter((name) => matcher.test(name));
    assert.ok(hits.length > 0, `no bundled font matches ${family.component}`);
    hits.forEach((name) => matched.add(name));
  }
  assert.equal(matched.size, 22);
  const uncovered = bundleFonts.filter((name) => !matched.has(name));
  assert.deepEqual(uncovered, ["NotoSerifCJKsc-Regular.otf"]);
  const coverage = document.pluginBundleCoverage.notCoveredByBundledNotices.map((entry) => entry.path);
  assert.equal(coverage.length, 3);
  assert.equal(coverage.includes("public/fonts/NotoSerifCJKsc-Regular.otf"), true);
  assert.equal(coverage.includes("public/wasm/typst_ts_renderer_bg.wasm"), true);
  assert.equal(coverage.includes("public/wasm/typst_ts_web_compiler_bg.wasm"), true);
  for (const path of coverage) {
    assert.equal(document.pluginBundle.includes(path), true);
  }
  assert.equal(document.pluginBundleCoverage.coveredByBundledNotices.count, 22);
});

test("noto accompaniment and provenance remain openly unknown", async () => {
  const document = await readSources();
  const unknownIds = document.unknowns.map((entry) => entry.id);
  for (const required of [
    "commitBinding",
    "fontBinariesBytesNotCompared",
    "notoFullLicenseAccompaniment",
    "upstreamPathLayoutNotVerified",
    "legalCompatibilityNotAssessed",
  ]) {
    assert.equal(unknownIds.includes(required), true, `${required} must stay recorded as an unknown`);
  }
  assert.equal(document.priorObservationsNotReverified.commitBinding, "unknown");
  assert.equal(document.priorObservationsNotReverified["typst-assets"].reverifiedInThisTask, false);
  assert.equal(document.priorObservationsNotReverified["typst-dev-assets"].reverifiedInThisTask, false);
  const notoSubset = document.fontFamilies.find((entry) => entry.component.startsWith("Noto"));
  assert.ok(notoSubset);
  assert.equal(notoSubset.distributedByPlugin, false);
  for (const id of ["typst-assets/NOTICE", "typst-dev-assets/NOTICE"]) {
    const source = document.sources.find((entry) => entry.id === id);
    assert.match(source.textIdentity, /fontFamilies/);
    assert.match(source.textIdentity, /explicitExclusions/);
    assert.equal(source.truncated, false);
  }
  assert.equal(typeof document.pathFieldSemantics.upstreamNoticeGlob, "string");
  assert.match(document.pathFieldSemantics.upstreamNoticeGlob, /assets\/fonts/);
  assert.match(document.pathFieldSemantics.upstreamNoticeGlob, /files\/fonts/);
  assert.equal(document.boundary.task25UsedNetwork, false);
  assert.equal(document.boundary.task25RanBuildOrAbiOrFetch, false);
});
