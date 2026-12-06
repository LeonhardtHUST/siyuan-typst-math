import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

const pinned = {
  licensePath: "public/licenses/typst-sdk/LICENSE",
  licenseBytes: 11548,
  licenseSha256: "1e7bedecf839e7b4aa9d5aa6c70a5e83f0a82c916d19248f30c1495b92a0cae0",
  licenseLineCount: 201,
  appendixMarker: "APPENDIX: How to apply the Apache License to your work.",
  appendixByteOffset: 10354,
  sourceJsonPath: "public/licenses/typst-sdk/SOURCE.json",
  packagesWithLicenseText: ["@myriaddreamin/typst.ts", "@myriaddreamin/typst-all-in-one.ts"],
  packagesWithDeclarationOnly: ["@myriaddreamin/typst-ts-web-compiler", "@myriaddreamin/typst-ts-renderer"],
  packageVersion: "0.6.1-rc3",
  declaredSpdxLicense: "Apache-2.0",
};

const apacheMarkers = [
  "Apache License",
  "Version 2.0, January 2004",
  "TERMS AND CONDITIONS FOR USE, REPRODUCTION, AND DISTRIBUTION",
  "1. Definitions.",
  "2. Grant of Copyright License.",
  "3. Grant of Patent License.",
  "4. Redistribution.",
  "5. Submission of Contributions.",
  "6. Trademarks.",
  "7. Disclaimer of Warranty.",
  "8. Limitation of Liability.",
  "9. Accepting Warranty or Additional Liability.",
  "END OF TERMS AND CONDITIONS",
  "APPENDIX: How to apply the Apache License to your work.",
];

function repositoryFile(relativePath) {
  return fileURLToPath(new URL(`../../${relativePath}`, import.meta.url));
}

function packageDirectory(packageName) {
  return fileURLToPath(new URL(`../../node_modules/${packageName}/`, import.meta.url));
}

function sha256Of(contents) {
  return createHash("sha256").update(contents).digest("hex");
}

function compareStrings(left, right) {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function licenseLikeFiles(entries) {
  return entries.filter((entry) => /^(LICENSE|NOTICE|COPYING)(\.[^./\\]+)*$/i.test(entry.split(/[\\/]/).pop()));
}

async function readSourceDocument() {
  return JSON.parse(await readFile(repositoryFile(pinned.sourceJsonPath), "utf8"));
}

const installedPackagesPresent = existsSync(packageDirectory("@myriaddreamin/typst.ts"));
const requireInstalledPackages = process.env.TYPST_REQUIRE_SDK_LICENSE_FILES === "1";

test("stored SDK license matches the pinned byte count and digest", async () => {
  const stored = await readFile(repositoryFile(pinned.licensePath));
  assert.equal(stored.length, pinned.licenseBytes);
  assert.equal(sha256Of(stored), pinned.licenseSha256);
});

test("stored SDK license is the complete Apache-2.0 text", async () => {
  const stored = await readFile(repositoryFile(pinned.licensePath));
  const licenseText = stored.toString("utf8");
  for (const marker of apacheMarkers) {
    assert.equal(licenseText.includes(marker), true, `missing marker: ${marker}`);
  }
  assert.equal(licenseText.endsWith("\n   limitations under the License."), true);
  assert.equal(licenseText.replace(/\r\n/g, "").includes("\n"), false, "license mixes line ending styles");
  assert.equal(licenseText.split("\r\n").length, pinned.licenseLineCount);
  assert.equal(stored.indexOf(Buffer.from(pinned.appendixMarker, "utf8")), pinned.appendixByteOffset);
  assert.equal(/[^\x00-\x7F]/.test(licenseText), false);
  assert.notEqual(stored[0], 0xef, "license must not start with a UTF-8 BOM");
  assert.notEqual(stored[stored.length - 1], 0x0a, "license must not end with a trailing newline");
});

test("SOURCE.json stored license entry agrees with the file on disk", async () => {
  const stored = await readFile(repositoryFile(pinned.licensePath));
  const document = await readSourceDocument();
  assert.equal(document.schemaVersion, "1.0");
  assert.equal(document.declaredSpdxLicense, pinned.declaredSpdxLicense);
  assert.equal(document.storedFiles.license.path, pinned.licensePath);
  assert.equal(document.storedFiles.license.bytes, stored.length);
  assert.equal(document.storedFiles.license.sha256, sha256Of(stored));
  assert.equal(document.storedFiles.license.lineEndings, "CRLF");
  assert.equal(document.storedFiles.license.lines, pinned.licenseLineCount);
  assert.equal(document.storedFiles.license.terminatedWithNewline, false);
  assert.equal(document.storedFiles.license.appendixByteOffset, pinned.appendixByteOffset);
  assert.equal(document.storedFiles.license.copyIsByteIdentical, true);
  assert.equal(document.storedFiles.license.copiedFrom, "node_modules/@myriaddreamin/typst.ts/LICENSE");
});

test("SOURCE.json records the four pinned packages with their declared license", async () => {
  const document = await readSourceDocument();
  assert.equal(document.packages.length, 4);
  const recordedNames = document.packages.map((entry) => entry.name).sort(compareStrings);
  const expectedNames = [...pinned.packagesWithLicenseText, ...pinned.packagesWithDeclarationOnly].sort(compareStrings);
  assert.deepEqual(recordedNames, expectedNames);
  assert.equal(new Set(recordedNames).size, 4);
  for (const entry of document.packages) {
    assert.equal(entry.version, pinned.packageVersion);
    assert.equal(entry.manifestLicenseField, pinned.declaredSpdxLicense);
    assert.equal(typeof entry.name, "string");
  }
});

test("only the two packages that ship license text claim source text", async () => {
  const document = await readSourceDocument();
  for (const entry of document.packages) {
    if (pinned.packagesWithLicenseText.includes(entry.name)) {
      assert.equal(entry.declarationOnly, false);
      assert.equal(entry.sourceTextFile, `node_modules/${entry.name}/LICENSE`);
      assert.equal(entry.sourceTextBytes, pinned.licenseBytes);
      assert.equal(entry.sourceTextSha256, pinned.licenseSha256);
      assert.equal(entry.noticeFile, null);
    } else {
      assert.equal(entry.declarationOnly, true);
      assert.equal(entry.sourceTextFile, null);
      assert.equal(entry.sourceTextBytes, null);
      assert.equal(entry.sourceTextSha256, null);
      assert.equal(entry.sourceTextOrigin, null);
      const missing = entry.missingUpstreamLicenseCopy;
      assert.equal(missing.status, "open");
      assert.deepEqual(missing.observedLicenseFiles, []);
      assert.match(missing.evidence, /no LICENSE, NOTICE or COPYING/i);
      assert.match(missing.limitation, /declared SPDX identifier/);
    }
  }
  assert.equal(document.packageOutcomeSummary.allFourPackagesHaveOriginalLicenseText, false);
  assert.deepEqual(
    [...document.packageOutcomeSummary.packagesWithOriginalLicenseTextAccompaniedHere].sort(compareStrings),
    [...pinned.packagesWithLicenseText].sort(compareStrings),
  );
  assert.deepEqual(
    [...document.packageOutcomeSummary.packagesWithManifestDeclarationOnly].sort(compareStrings),
    [...pinned.packagesWithDeclarationOnly].sort(compareStrings),
  );
});

test("metadata keeps WASM, upstream identity and transitive limits open", async () => {
  const document = await readSourceDocument();
  assert.equal(document.metadataSource.networkUsed, false);
  assert.equal(document.metadataSource.upstreamRepositoryAuthenticated, false);
  assert.equal(document.embeddedBinaryObservation.wasmAssociationToSourceUnverified, true);
  assert.equal(document.embeddedBinaryObservation.verifiedInThisTask, false);
  assert.equal(document.buildAndDistribution.publicDirectoryCopiedByDefaultBuild, true);
  assert.equal(document.buildAndDistribution.buildRunInThisTask, false);
  assert.equal(document.scopeAndBoundary.repositoryLicenseModified, false);
  assert.match(document.scopeAndBoundary.repositoryLicense, /GPL-3\.0-only/);
  assert.equal(document.scopeAndBoundary.doesNotEstablish.some((entry) => /transitive dependency/.test(entry)), true);
  assert.equal(document.scopeAndBoundary.doesNotEstablish.some((entry) => /WASM/.test(entry)), true);
  assert.equal(document.openItems.some((entry) => /WASM/.test(entry)), true);
  assert.equal(document.openItems.some((entry) => /no LICENSE/.test(entry)), true);
  assert.equal(document.legalBoundary.statements.length >= 4, true);
  assert.equal(document.legalBoundary.statements.some((entry) => /lawyer review or signature/.test(entry) && /none is required/.test(entry)), true);
});

test(
  "installed npm packages match the recorded version, declaration and source bytes",
  { skip: installedPackagesPresent || requireInstalledPackages ? false : "node_modules/@myriaddreamin packages are not installed; stored license and self-contained metadata checks above still run" },
  async () => {
    assert.equal(installedPackagesPresent, true, "Install the pinned SDK packages before running the strict source-license comparison");
    const stored = await readFile(repositoryFile(pinned.licensePath));
    const document = await readSourceDocument();
    const recordedTexts = [];
    for (const entry of document.packages) {
      const manifest = JSON.parse(await readFile(packageDirectory(entry.name) + "package.json", "utf8"));
      assert.equal(manifest.name, entry.name);
      assert.equal(manifest.version, pinned.packageVersion);
      assert.equal(manifest.license, pinned.declaredSpdxLicense);
      const entries = await readdir(packageDirectory(entry.name), { recursive: true });
      const observedLicenseFiles = licenseLikeFiles(entries);
      if (entry.sourceTextFile !== null) {
        assert.equal(observedLicenseFiles.length >= 1, true, `${entry.name} has no license file on disk`);
        const localText = await readFile(repositoryFile(entry.sourceTextFile));
        assert.equal(localText.length, entry.sourceTextBytes);
        assert.equal(sha256Of(localText), entry.sourceTextSha256);
        assert.deepEqual(localText, stored, `${entry.name} license text differs from the shipped copy`);
        recordedTexts.push(localText);
      } else {
        assert.deepEqual(observedLicenseFiles, [], `${entry.name} unexpectedly ships a license file`);
      }
    }
    assert.equal(recordedTexts.length, 2);
    assert.deepEqual(recordedTexts[0], recordedTexts[1]);
  },
);
