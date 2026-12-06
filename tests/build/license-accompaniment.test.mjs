import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

const pinned = {
  fontPath: "public/fonts/NotoSerifCJKsc-Regular.otf",
  fontBytes: 24543080,
  fontSha256: "2a2eae2628df83556c54018c41e20fa532c1b862c5256ae8b3f23feb918d12ca",
  licensePath: "public/licenses/noto-cjk/LICENSE",
  licenseBytes: 4128,
  licenseSha256: "ebc109078c06f79af74cf2b27454c262830d12a65749f0e2bf25d1ac1db7a02a",
  copyrightPath: "public/licenses/noto-cjk/COPYRIGHT",
  copyrightBytes: 678,
  copyrightSha256: "9fb94a8b84149521a317a22c0eb81547a7fd20a5cdcc42e7e21cecfabf31c0e6",
  sourcePath: "public/licenses/typst-assets/NOTICE",
  sourceBytes: 22100,
  sourceSha256: "e33cd2ec7ac4730aff2497293c4012cfeb2560099563cc2fafc30ff120433d06",
  sourceFirstLine: 10,
  sourceLastLine: 95,
  rootLicensePath: "LICENSE",
  publicLicensePath: "public/LICENSE",
  sourceJsonPath: "public/licenses/noto-cjk/SOURCE.json",
  apacheLicensePath: "public/licenses/typst-assets/LICENSE",
  apacheLicenseSha256: "62c7a1e35f56406896d7aa7ca52d0cc0d272ac022b5d2796e7d6905db8a3636a",
  upstreamRepository: "notofonts/noto-cjk",
  upstreamCommit: "f8d157532fbfaeda587e826d4cd5b21a49186f7c",
  upstreamEvidencePath: "_manifest/spdx_2.2/manifest.spdx.json",
};

const embeddedNameIds = [0, 7, 13, 14];

function repositoryFile(relativePath) {
  return fileURLToPath(new URL(`../../${relativePath}`, import.meta.url));
}

function sha256Of(contents) {
  return createHash("sha256").update(contents).digest("hex");
}

function lineStartOffsets(contents) {
  const offsets = [0];
  for (let index = 0; index < contents.length; index += 1) {
    if (contents[index] === 0x0a) offsets.push(index + 1);
  }
  return offsets;
}

function sliceSourceLines(contents, firstLine, lastLine) {
  const offsets = lineStartOffsets(contents);
  const start = offsets[firstLine - 1];
  const end = offsets[lastLine];
  if (start === undefined || end === undefined) throw new Error(`line range ${firstLine}-${lastLine} is outside the source text`);
  return contents.subarray(start, end);
}

function assertWithinBounds(contents, start, length, label) {
  if (!Number.isInteger(start) || !Number.isInteger(length) || start < 0 || length < 0 || start + length > contents.length) {
    throw new Error(`${label} is outside the font bounds`);
  }
}

function decodeNameText(contents, start, length, platform) {
  assertWithinBounds(contents, start, length, "name string");
  if (platform === 0 || platform === 3) {
    if (length % 2 !== 0) throw new Error(`UTF-16BE name string has odd byte length ${length}`);
    let text = "";
    for (let index = 0; index < length; index += 2) text += String.fromCharCode(contents.readUInt16BE(start + index));
    return text;
  }
  if (platform === 1) return contents.toString("latin1", start, start + length);
  throw new Error(`unsupported name platform ${platform}`);
}

function readNameTableRecords(fontContents) {
  if (fontContents.length < 12) throw new Error("font is too short to hold an sfnt header");
  const tableCount = fontContents.readUInt16BE(4);
  if (12 + tableCount * 16 > fontContents.length) throw new Error("sfnt table directory exceeds the font bounds");
  let nameTableOffset = -1;
  let nameTableLength = 0;
  for (let index = 0; index < tableCount; index += 1) {
    const tableRecordStart = 12 + index * 16;
    if (fontContents.toString("latin1", tableRecordStart, tableRecordStart + 4) === "name") {
      nameTableOffset = fontContents.readUInt32BE(tableRecordStart + 8);
      nameTableLength = fontContents.readUInt32BE(tableRecordStart + 12);
    }
  }
  if (nameTableOffset < 0) throw new Error("font has no name table");
  if (nameTableLength < 6) throw new Error("name table is too short to hold its header");
  assertWithinBounds(fontContents, nameTableOffset, nameTableLength, "name table");
  const format = fontContents.readUInt16BE(nameTableOffset);
  if (format !== 0) throw new Error(`unsupported name table format ${format}`);
  const recordCount = fontContents.readUInt16BE(nameTableOffset + 2);
  const stringOffset = fontContents.readUInt16BE(nameTableOffset + 4);
  if (nameTableOffset + 6 + recordCount * 12 > nameTableOffset + nameTableLength) throw new Error("name records exceed the name table");
  const records = [];
  for (let index = 0; index < recordCount; index += 1) {
    const recordStart = nameTableOffset + 6 + index * 12;
    const platform = fontContents.readUInt16BE(recordStart);
    const encoding = fontContents.readUInt16BE(recordStart + 2);
    const language = fontContents.readUInt16BE(recordStart + 4);
    const nameId = fontContents.readUInt16BE(recordStart + 6);
    const length = fontContents.readUInt16BE(recordStart + 8);
    const offset = fontContents.readUInt16BE(recordStart + 10);
    if (stringOffset + offset + length > nameTableLength) throw new Error(`name record ${index} string exceeds the name table`);
    const text = decodeNameText(fontContents, nameTableOffset + stringOffset + offset, length, platform);
    records.push({ platform, encoding, language, nameId, byteLength: length, text });
  }
  return records;
}

function recordsForNameId(records, nameId) {
  return records.filter((record) => record.nameId === nameId);
}

async function readStoredFiles() {
  const license = await readFile(repositoryFile(pinned.licensePath));
  const copyright = await readFile(repositoryFile(pinned.copyrightPath));
  const source = await readFile(repositoryFile(pinned.sourcePath));
  const rootLicense = await readFile(repositoryFile(pinned.rootLicensePath));
  const publicLicense = await readFile(repositoryFile(pinned.publicLicensePath));
  const apacheLicense = await readFile(repositoryFile(pinned.apacheLicensePath));
  const sourceDocument = JSON.parse(await readFile(repositoryFile(pinned.sourceJsonPath), "utf8"));
  return { license, copyright, source, rootLicense, publicLicense, apacheLicense, sourceDocument };
}

async function readLocalFont() {
  try {
    return await readFile(repositoryFile(pinned.fontPath));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

function absentFontReason() {
  return `local font ${pinned.fontPath} is absent because git-ignored assets were not fetched; run scripts/fetch-assets.mjs to exercise the font checks`;
}

test("public/LICENSE is a byte-for-byte copy of the root GPL text", async () => {
  const stored = await readStoredFiles();
  assert.equal(stored.rootLicense.length, stored.publicLicense.length);
  assert.equal(sha256Of(stored.publicLicense), sha256Of(stored.rootLicense));
  assert.deepEqual(stored.publicLicense, stored.rootLicense);
  const rootText = stored.rootLicense.toString("utf8");
  assert.equal(rootText.includes("GNU GENERAL PUBLIC LICENSE"), true);
  assert.equal(rootText.includes("Version 3, 29 June 2007"), true);
  assert.notEqual(sha256Of(stored.publicLicense), pinned.licenseSha256);
});

test("the Noto font bytes still match the pinned upstream SPDX manifest digest", async (context) => {
  const font = await readLocalFont();
  if (font === null) return context.skip(absentFontReason());
  assert.equal(font.length, pinned.fontBytes);
  assert.equal(sha256Of(font), pinned.fontSha256);
});

test("each transcribed name ID has exactly one authoritative en-US record", async (context) => {
  const font = await readLocalFont();
  if (font === null) return context.skip(absentFontReason());
  const records = readNameTableRecords(font);
  assert.equal(records.length, 18);
  for (const nameId of embeddedNameIds) {
    const matches = recordsForNameId(records, nameId);
    assert.equal(matches.length, 1, `name ID ${nameId} must have exactly one record`);
    assert.equal(matches[0].platform, 3);
    assert.equal(matches[0].encoding, 1);
    assert.equal(matches[0].language, 0x0409);
    assert.equal(matches[0].byteLength > 0, true);
  }
});

test("COPYRIGHT transcribes the embedded copyright, trademark and license records verbatim", async (context) => {
  const font = await readLocalFont();
  if (font === null) return context.skip(absentFontReason());
  const stored = await readStoredFiles();
  assert.equal(stored.copyright.length, pinned.copyrightBytes);
  assert.equal(sha256Of(stored.copyright), pinned.copyrightSha256);
  const copyrightText = stored.copyright.toString("utf8");
  const records = readNameTableRecords(font);
  for (const nameId of embeddedNameIds) {
    const embedded = recordsForNameId(records, nameId)[0].text;
    assert.equal(copyrightText.includes(embedded), true, `name ID ${nameId} text is missing from COPYRIGHT`);
  }
  assert.equal(copyrightText.includes("© 2017-2024 Adobe (http://www.adobe.com/)."), true);
  assert.equal(copyrightText.includes("Noto is a trademark of Google Inc."), true);
  assert.equal(copyrightText.includes("http://scripts.sil.org/OFL"), true);
});

test("LICENSE is the exact OFL range of the pinned NOTICE bytes", async () => {
  const stored = await readStoredFiles();
  assert.equal(stored.source.length, pinned.sourceBytes);
  assert.equal(sha256Of(stored.source), pinned.sourceSha256);
  assert.equal(stored.license.length, pinned.licenseBytes);
  assert.equal(sha256Of(stored.license), pinned.licenseSha256);
  const extracted = sliceSourceLines(stored.source, pinned.sourceFirstLine, pinned.sourceLastLine);
  assert.equal(extracted.length, pinned.licenseBytes);
  assert.equal(sha256Of(extracted), pinned.licenseSha256);
  assert.deepEqual(stored.license, extracted);
  const licenseText = stored.license.toString("utf8");
  assert.equal(licenseText.startsWith("-----------------------------------------------------------\n"), true);
  assert.equal(licenseText.endsWith("OTHER DEALINGS IN THE FONT SOFTWARE.\n"), true);
  const offsets = lineStartOffsets(stored.source);
  const nextSectionText = stored.source.subarray(offsets[pinned.sourceLastLine], offsets[pinned.sourceLastLine + 1]).toString("utf8");
  assert.equal(nextSectionText.startsWith("===="), true);
});

test("the OFL text keeps its title, five conditions, termination and disclaimer", async () => {
  const stored = await readStoredFiles();
  const licenseText = stored.license.toString("utf8");
  assert.equal(licenseText.includes("SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007"), true);
  assert.equal(licenseText.includes("PREAMBLE"), true);
  assert.equal(licenseText.includes("DEFINITIONS"), true);
  assert.equal(licenseText.includes("PERMISSION & CONDITIONS"), true);
  assert.equal(licenseText.includes("TERMINATION"), true);
  assert.equal(licenseText.includes("DISCLAIMER"), true);
  const conditionMarkers = licenseText.match(/^[1-5]\) /gm);
  assert.equal(conditionMarkers.length, 5);
});

test("no Libertinus or other component text leaks into the Noto accompaniment", async () => {
  const stored = await readStoredFiles();
  const licenseText = stored.license.toString("utf8");
  const copyrightText = stored.copyright.toString("utf8");
  const accompanimentText = `${licenseText}\n${copyrightText}`;
  for (const forbidden of ["Libertinus", "Linux Libertine", "Biolinum", "STIX Fonts", "GUST Font License", "Bitstream Vera", "CC0 1.0 Universal"]) {
    assert.equal(accompanimentText.includes(forbidden), false, `${forbidden} leaked into the Noto accompaniment`);
  }
  assert.equal(licenseText.includes("Reserved Font Name"), true);
  assert.equal(copyrightText.includes("Reserved Font Name"), false);
});

test("SOURCE.json describes the shipped bytes, the extraction range and the upstream identity", async (context) => {
  const stored = await readStoredFiles();
  const document = stored.sourceDocument;
  assert.equal(document.declaredSpdxLicense, "OFL-1.1");
  assert.equal(document.upstreamUnverifiedNotoOriginalLicenseFile, true);
  assert.equal(document.storedFiles.license.bytes, stored.license.length);
  assert.equal(document.storedFiles.license.sha256, sha256Of(stored.license));
  assert.equal(document.storedFiles.copyright.bytes, stored.copyright.length);
  assert.equal(document.storedFiles.copyright.sha256, sha256Of(stored.copyright));
  assert.equal(document.storedFiles.rootLicenseCopy.bytes, stored.rootLicense.length);
  assert.equal(document.storedFiles.rootLicenseCopy.sha256, sha256Of(stored.rootLicense));
  assert.equal(document.storedFiles.rootLicenseCopy.copyIsByteIdentical, true);
  assert.equal(document.font.bytes, pinned.fontBytes);
  assert.equal(document.font.sha256, pinned.fontSha256);
  assert.equal(document.licenseTextOrigin.isNotoOriginalLicenseFile, false);
  assert.equal(document.licenseTextOrigin.sourceFile, pinned.sourcePath);
  assert.equal(document.licenseTextOrigin.sourceFileBytes, stored.source.length);
  assert.equal(document.licenseTextOrigin.sourceFileSha256, sha256Of(stored.source));
  assert.equal(document.licenseTextOrigin.sourceRangeBytes, stored.license.length);
  assert.equal(document.licenseTextOrigin.sourceRangeSha256, sha256Of(stored.license));
  assert.equal(document.licenseTextOrigin.storedSha256EqualsSourceRange, true);
  assert.equal(document.licenseTextOrigin.sourceLineRange.firstLine, pinned.sourceFirstLine);
  assert.equal(document.licenseTextOrigin.sourceLineRange.lastLine, pinned.sourceLastLine);
  assert.equal(document.upstreamLicenseDeclaration.repository, pinned.upstreamRepository);
  assert.equal(document.upstreamLicenseDeclaration.commit, pinned.upstreamCommit);
  assert.equal(document.upstreamLicenseDeclaration.evidencePath, pinned.upstreamEvidencePath);
  assert.equal(document.upstreamLicenseDeclaration.declaredSpdxLicense, "OFL-1.1");
  assert.equal(document.upstreamLicenseDeclaration.manifestDeclaredFontSha256, pinned.fontSha256);
  assert.equal(document.upstreamLicenseDeclaration.matchesLocalFontSha256, true);
  const expectedPrefix = `https://github.com/${pinned.upstreamRepository}/blob/${pinned.upstreamCommit}/`;
  assert.equal(document.upstreamLicenseDeclaration.manifestEvidenceUrl.startsWith(expectedPrefix), true);
  assert.equal(document.upstreamLicenseDeclaration.manifestEvidenceUrl.endsWith(pinned.upstreamEvidencePath), true);
  assert.equal(document.reservedFontName.designationObserved, false);
  assert.equal(document.legalBoundary.statements.length >= 4, true);
  assert.equal(document.openItems.length >= 1, true);
  const font = await readLocalFont();
  await context.test("embedded name records match the local font name table", { skip: font === null ? absentFontReason() : false }, () => {
    const records = readNameTableRecords(font);
    for (const entry of document.embeddedNameRecords) {
      assert.equal(entry.text, recordsForNameId(records, entry.nameId)[0].text);
    }
  });
});

test("the Noto accompaniment is not interchangeable with the Apache or GUST texts", async () => {
  const stored = await readStoredFiles();
  assert.equal(sha256Of(stored.apacheLicense), pinned.apacheLicenseSha256);
  const apacheText = stored.apacheLicense.toString("utf8");
  assert.equal(apacheText.includes("Apache License"), true);
  assert.equal(apacheText.includes("SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007"), false);
  const gustoText = sliceSourceLines(stored.source, 98, 131).toString("utf8");
  assert.equal(gustoText.includes("GUST Font License"), true);
  assert.notEqual(sha256Of(stored.apacheLicense), sha256Of(stored.license));
  assert.notEqual(sha256Of(Buffer.from(gustoText, "utf8")), sha256Of(stored.license));
  const licenseText = stored.license.toString("utf8");
  assert.equal(licenseText.includes("Apache License"), false);
  assert.equal(licenseText.includes("Version 2.0, January 2004"), false);
  assert.equal(licenseText.includes("GUST"), false);
  assert.equal(licenseText.includes("Bitstream"), false);
});
