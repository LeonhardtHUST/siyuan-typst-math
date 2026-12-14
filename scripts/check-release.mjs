import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { lstat, readFile, readdir } from "node:fs/promises";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { inflateRawSync } from "node:zlib";

import { ASSET_STORAGE_FILE, PACKED_ASSET_DIRECTORY } from "../src/typst/asset-storage.ts";
import {
  ManifestError, loadManifest, readAssetStorage, validateManifest,
  verifyAssetStorage, verifyAssets,
} from "./verify-assets.mjs";

export const MAX_ARCHIVE_BYTES = 64 * 1024 * 1024;
export const MAX_ARCHIVE_ENTRIES = 256;
export const MAX_ENTRY_BYTES = 64 * 1024 * 1024;
export const MAX_TOTAL_UNCOMPRESSED_BYTES = 128 * 1024 * 1024;
export const MAX_CENTRAL_DIRECTORY_BYTES = 16 * 1024 * 1024;
export const MAX_ICON_BYTES = 64 * 1024;
export const MAX_PREVIEW_BYTES = 512 * 1024;
export const EXPECTED_LOCKED_ASSET_COUNT = 25;
export const ICON_WIDTH = 160;
export const ICON_HEIGHT = 160;
export const RECOMMENDED_PREVIEW_WIDTH = 1024;
export const RECOMMENDED_PREVIEW_HEIGHT = 768;

const ZIP_LOCAL_SIGNATURE = 0x04034b50;
const ZIP_CENTRAL_SIGNATURE = 0x02014b50;
const ZIP_END_SIGNATURE = 0x06054b50;
const ZIP64_LOCATOR_SIGNATURE = 0x07064b50;
const ZIP64_EXTRA_FIELD_ID = 0x0001;
const ZIP_FLAG_ENCRYPTED = 0x0001;
const ZIP_FLAG_STRONG_ENCRYPTION = 0x0040;
const ZIP_FLAG_DATA_DESCRIPTOR = 0x0008;
const ZIP_METHOD_STORED = 0;
const ZIP_METHOD_DEFLATED = 8;
const ZIP_MAX_UINT32 = 0xffffffff;

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_HEADER_BYTES = 33;

const SEMVER_PATTERN = /^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(?:-[0-9A-Za-z](?:[0-9A-Za-z.-]*[0-9A-Za-z])?)?(?:\+[0-9A-Za-z](?:[0-9A-Za-z.-]*[0-9A-Za-z])?)?$/;
const APP_VERSION_PATTERN = /^[0-9]+\.[0-9]+\.[0-9]+$/;
const PLUGIN_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)+$/;
const LANGUAGE_TAG_PATTERN = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
const GITHUB_REPOSITORY_PATTERN = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const MARKDOWN_IMAGE_PATTERN = /!\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g;
const REMOTE_REFERENCE_PATTERN = /^[A-Za-z][A-Za-z0-9+.-]*:/;

const KNOWN_BACKENDS = new Set([
  "all",
  "windows",
  "linux",
  "darwin",
  "docker",
  "android",
  "ios",
  "harmony",
]);
const KNOWN_FRONTENDS = new Set([
  "all",
  "desktop",
  "desktop-window",
  "mobile",
  "browser-desktop",
  "browser-mobile",
]);

const LEGAL_TEXT_PATHS = [
  "licenses/noto-cjk/COPYRIGHT",
  "licenses/noto-cjk/LICENSE",
  "licenses/noto-cjk/upstream/LICENSE",
  "licenses/typst-assets/LICENSE",
  "licenses/typst-assets/NOTICE",
  "licenses/typst-dev-assets/LICENSE",
  "licenses/typst-dev-assets/NOTICE",
  "licenses/typst-sdk/LICENSE",
  "licenses/idb/LICENSE",
  "licenses/typst/LICENSE",
  "licenses/typst/NOTICE",
  "licenses/wasm-third-party/THIRD-PARTY-LICENSES.txt",
  "licenses/wasm-third-party/supplemental/hypher-0.1.5-pattern-notices.txt",
  "licenses/wasm-third-party/supplemental/numerals-0.1.4-LICENCE",
  "licenses/wasm-third-party/supplemental/qcms-0.3.0-COPYING",
  "licenses/wasm-third-party/supplemental/seahash-4.1.0-LICENSE",
  "licenses/wasm-third-party/csl-attribution/ATTRIBUTION.md",
  // OPT-TYPLET-01：typlet 0.2.0 是新的生产依赖。它的 JS 是 Typst / typst-codex 的
  // TypeScript 移植（均 Apache-2.0），MathML 样式来自 Typst，另带 W3C MathML Core 声明。
  "licenses/typlet/LICENSE",
  "licenses/typlet/THIRD_PARTY_NOTICES.md",
  "licenses/typlet/Apache-2.0.txt",
  "licenses/typlet/W3C-2023.txt",
  "licenses/brotli-dec-wasm/LICENSE-MIT.txt",
  "licenses/brotli-dec-wasm/LICENSE-Apache.txt",
  "licenses/siyuan-print-pdf/LICENSE",
];
const LICENSE_METADATA_PATHS = [
  "licenses/SOURCES.json",
  "licenses/noto-cjk/SOURCE.json",
  "licenses/typst-sdk/SOURCE.json",
  "licenses/idb/SOURCE.json",
  "licenses/typst/SOURCE.json",
  "licenses/wasm-third-party/SOURCE.json",
  "licenses/wasm-third-party/supplemental/SOURCE.json",
  "licenses/wasm-third-party/csl-attribution/SOURCE.json",
  "licenses/typlet/SOURCE.json",
  "licenses/brotli-dec-wasm/SOURCE.json",
  "licenses/siyuan-print-pdf/SOURCE.json",
];
const REQUIRED_ROOT_FILES = [
  "index.js",
  "LICENSE",
  "CREDITS.md",
  "MARKETPLACE.md",
  "RELEASE_NOTES.md",
];

class ReleaseCheckError extends Error {
  constructor(message) {
    super(message);
    this.name = "ReleaseCheckError";
  }
}

class ArchiveError extends Error {
  constructor(message) {
    super(message);
    this.name = "ArchiveError";
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function trimmedString(value) {
  return typeof value === "string" ? value.trim() : "";
}

function addError(report, check, message) {
  report.errors.push({ check, message });
}

function addWarning(report, check, message) {
  report.warnings.push({ check, message });
}

function sha256OfBuffer(buffer) {
  return createHash("sha256").update(buffer).digest("hex");
}

async function hashFile(filePath) {
  const digest = createHash("sha256");
  let bytesRead = 0;
  for await (const chunk of createReadStream(filePath)) {
    bytesRead += chunk.length;
    digest.update(chunk);
  }
  return { sha256: digest.digest("hex"), size: bytesRead };
}

async function statOptional(filePath) {
  try {
    return await lstat(filePath);
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return null;
    throw error;
  }
}

async function readBytesOptional(filePath) {
  try {
    return await readFile(filePath);
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return null;
    throw error;
  }
}

function describeRelativePath(relativePath, requireFlat) {
  if (typeof relativePath !== "string") return "path must be a string";
  if (relativePath.length === 0) return "path must not be empty";
  if (relativePath.includes("\0")) return "path must not contain a NUL byte";
  if (relativePath.includes("\\")) return "path must use forward slashes only";
  if (isAbsolute(relativePath)) return "path must be relative to the package root";
  if (/^[A-Za-z]:/.test(relativePath)) return "path must not carry a Windows drive prefix";
  if (relativePath.endsWith("/")) return "path must not end with a slash";
  const segments = relativePath.split("/");
  if (segments.some((segment) => segment.length === 0)) return "path must not contain empty segments";
  if (segments.some((segment) => segment === "." || segment === "..")) {
    return "path must not contain '.' or '..' segments";
  }
  if (requireFlat && segments.length !== 1) return "path must be at the package root without subdirectories";
  return null;
}

function normalizeRepositoryUrl(value) {
  if (typeof value !== "string") return "";
  let normalized = value.trim();
  if (normalized.endsWith("/")) normalized = normalized.slice(0, -1);
  if (normalized.endsWith(".git")) normalized = normalized.slice(0, -4);
  if (normalized.endsWith("/")) normalized = normalized.slice(0, -1);
  return normalized;
}

function repositoryBasename(repositoryUrl) {
  const normalized = normalizeRepositoryUrl(repositoryUrl);
  const separatorIndex = normalized.lastIndexOf("/");
  return separatorIndex === -1 ? "" : normalized.slice(separatorIndex + 1);
}

function packageRepositoryUrl(packageManifest) {
  if (!isPlainObject(packageManifest)) return "";
  if (typeof packageManifest.repository === "string") return packageManifest.repository;
  if (isPlainObject(packageManifest.repository) && typeof packageManifest.repository.url === "string") {
    return packageManifest.repository.url;
  }
  return "";
}

function authorName(author) {
  if (typeof author === "string") return author.trim();
  if (isPlainObject(author) && typeof author.name === "string") return author.name.trim();
  return "";
}

function describeSampleNames(names, limit = 8) {
  const sorted = [...names].sort();
  const shown = sorted.slice(0, limit).join(", ");
  return sorted.length > limit ? `${shown}, ... (${sorted.length - limit} more)` : shown;
}

function checkLanguageMap(report, value, label) {
  if (!isPlainObject(value)) {
    addError(report, "manifest", `${label} must be an object keyed by BCP 47 language tags`);
    return;
  }
  if (trimmedString(value.default).length === 0) {
    addError(report, "manifest", `${label}.default must be a non-empty string`);
  }
  for (const [language, text] of Object.entries(value)) {
    if (language === "default") {
      if (typeof text !== "string") addError(report, "manifest", `${label}.default must be a string`);
      continue;
    }
    if (language.includes("_")) {
      addError(
        report,
        "manifest",
        `${label} language key "${language}" must use BCP 47 tags such as zh-CN, not underscores`,
      );
      continue;
    }
    if (!LANGUAGE_TAG_PATTERN.test(language)) {
      addError(report, "manifest", `${label} language key "${language}" is not a valid BCP 47 tag`);
    }
    if (typeof text !== "string" || text.trim().length === 0) {
      addError(report, "manifest", `${label}.${language} must be a non-empty string`);
    }
  }
}

function checkEnumArray(report, value, label, knownValues) {
  if (!Array.isArray(value) || value.length === 0) {
    addError(report, "manifest", `${label} must be a non-empty array`);
    return;
  }
  const seen = new Set();
  for (const item of value) {
    if (typeof item !== "string" || !knownValues.has(item)) {
      addError(report, "manifest", `${label} contains an unknown value: ${JSON.stringify(item)}`);
      continue;
    }
    if (seen.has(item)) addError(report, "manifest", `${label} contains a duplicate value: ${item}`);
    seen.add(item);
  }
}

async function readJsonDocument(filePath, check, label, report) {
  let raw = null;
  try {
    raw = await readFile(filePath);
  } catch (error) {
    addError(report, check, `cannot read ${label} at ${filePath}: ${error.code ?? error.message}`);
    return { raw: null, value: null };
  }
  try {
    return { raw, value: JSON.parse(raw.toString("utf8")) };
  } catch (error) {
    addError(report, check, `${label} at ${filePath} is not valid JSON: ${error.message}`);
    return { raw, value: null };
  }
}

function parsePng(bytes, label, report) {
  if (bytes.length < PNG_HEADER_BYTES) {
    addError(report, "image", `${label} is too small to be a PNG image`);
    return null;
  }
  if (!bytes.subarray(0, 8).equals(PNG_SIGNATURE)) {
    addError(report, "image", `${label} does not start with the PNG signature`);
    return null;
  }
  if (bytes.readUInt32BE(8) !== 13 || bytes.toString("ascii", 12, 16) !== "IHDR") {
    addError(report, "image", `${label} does not begin with a PNG IHDR chunk`);
    return null;
  }
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  if (width === 0 || height === 0) {
    addError(report, "image", `${label} declares an empty PNG size`);
    return null;
  }

  let offset = 8;
  let sawIdat = false;
  while (offset < bytes.length) {
    if (offset + 8 > bytes.length) {
      addError(report, "image", `${label} is truncated inside a PNG chunk header`);
      return null;
    }
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString("ascii", offset + 4, offset + 8);
    if (!/^[A-Za-z]{4}$/.test(type)) {
      addError(report, "image", `${label} has a chunk with an invalid type: ${JSON.stringify(type)}`);
      return null;
    }
    if (length > 0x7fffffff) {
      addError(report, "image", `${label} has a chunk with an out-of-range length`);
      return null;
    }
    if (offset + 12 + length > bytes.length) {
      addError(report, "image", `${label} is truncated inside chunk ${type}`);
      return null;
    }
    const typeBytes = bytes.subarray(offset + 4, offset + 8);
    const data = bytes.subarray(offset + 8, offset + 8 + length);
    const storedCrc = bytes.readUInt32BE(offset + 8 + length);
    if (storedCrc !== computeCrc32(Buffer.concat([typeBytes, data]))) {
      addError(report, "image", `${label} has a chunk with an invalid CRC: ${type}`);
      return null;
    }
    offset += 12 + length;
    if (type === "IDAT") sawIdat = true;
    if (type === "IEND") {
      if (length !== 0) {
        addError(report, "image", `${label} has an IEND chunk with a non-zero length`);
        return null;
      }
      if (!sawIdat) {
        addError(report, "image", `${label} has no IDAT chunk before the IEND chunk`);
        return null;
      }
      if (offset !== bytes.length) {
        addError(report, "image", `${label} has trailing bytes after the IEND chunk`);
        return null;
      }
      return { width, height };
    }
  }

  addError(report, "image", `${label} does not end with an IEND chunk`);
  return null;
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

function computeCrc32(buffer) {
  let crc = 0xffffffff;
  for (let index = 0; index < buffer.length; index += 1) {
    crc = CRC32_TABLE[(crc ^ buffer[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function decodeArchiveName(nameBytes) {
  const name = nameBytes.toString("utf8");
  if (!Buffer.from(name, "utf8").equals(nameBytes)) {
    throw new ArchiveError("archive entry name is not valid UTF-8");
  }
  return name;
}

function describeArchiveNameProblem(name) {
  if (name.length === 0) return "is empty";
  if (name.includes("\0")) return "contains a NUL byte";
  if (name.startsWith("/")) return "is absolute";
  if (/^[A-Za-z]:/.test(name)) return "carries a Windows drive prefix";
  if (name.includes("\\")) return "uses backslashes";
  if (/[\u0000-\u001f\u007f]/.test(name)) return "contains control characters";
  const isDirectory = name.endsWith("/");
  const body = isDirectory ? name.slice(0, -1) : name;
  if (body.length === 0) return "has an empty path";
  const segments = body.split("/");
  if (segments.some((segment) => segment.length === 0)) return "contains empty path segments";
  if (segments.some((segment) => segment === "." || segment === "..")) return "contains relative path segments";
  return null;
}

function checkExtraFields(extraBytes, label) {
  let offset = 0;
  while (offset + 4 <= extraBytes.length) {
    const fieldId = extraBytes.readUInt16LE(offset);
    const fieldSize = extraBytes.readUInt16LE(offset + 2);
    if (offset + 4 + fieldSize > extraBytes.length) {
      throw new ArchiveError(`${label} has a malformed extra field`);
    }
    if (fieldId === ZIP64_EXTRA_FIELD_ID) {
      throw new ArchiveError(`${label} uses ZIP64, which is not accepted`);
    }
    offset += 4 + fieldSize;
  }
  if (offset !== extraBytes.length) throw new ArchiveError(`${label} has a malformed extra field`);
}

function findEndOfCentralDirectory(buffer) {
  const lastPossibleOffset = buffer.length - 22;
  const firstPossibleOffset = Math.max(0, lastPossibleOffset - 0xffff);
  for (let offset = lastPossibleOffset; offset >= firstPossibleOffset; offset -= 1) {
    if (buffer.readUInt32LE(offset) !== ZIP_END_SIGNATURE) continue;
    const commentLength = buffer.readUInt16LE(offset + 20);
    if (offset + 22 + commentLength === buffer.length) return offset;
  }
  throw new ArchiveError("archive has no valid end-of-central-directory record");
}

function readEndOfCentralDirectory(buffer) {
  const offset = findEndOfCentralDirectory(buffer);
  if (offset >= 20 && buffer.readUInt32LE(offset - 20) === ZIP64_LOCATOR_SIGNATURE) {
    throw new ArchiveError("archive uses ZIP64, which is not accepted");
  }
  const diskNumber = buffer.readUInt16LE(offset + 4);
  const centralDirectoryDisk = buffer.readUInt16LE(offset + 6);
  const entriesOnDisk = buffer.readUInt16LE(offset + 8);
  const totalEntries = buffer.readUInt16LE(offset + 10);
  const centralDirectorySize = buffer.readUInt32LE(offset + 12);
  const centralDirectoryOffset = buffer.readUInt32LE(offset + 16);
  if (diskNumber !== 0 || centralDirectoryDisk !== 0 || entriesOnDisk !== totalEntries) {
    throw new ArchiveError("archive spans multiple disks, which is not accepted");
  }
  if (
    totalEntries === 0xffff ||
    centralDirectorySize === ZIP_MAX_UINT32 ||
    centralDirectoryOffset === ZIP_MAX_UINT32
  ) {
    throw new ArchiveError("archive uses ZIP64, which is not accepted");
  }
  if (totalEntries === 0) throw new ArchiveError("archive contains no entries");
  if (totalEntries > MAX_ARCHIVE_ENTRIES) {
    throw new ArchiveError(`archive contains ${totalEntries} entries, above the ${MAX_ARCHIVE_ENTRIES} limit`);
  }
  if (centralDirectorySize > MAX_CENTRAL_DIRECTORY_BYTES) {
    throw new ArchiveError(`archive central directory exceeds ${MAX_CENTRAL_DIRECTORY_BYTES} bytes`);
  }
  if (centralDirectoryOffset + centralDirectorySize > offset) {
    throw new ArchiveError("archive central directory exceeds its end record");
  }
  return {
    totalEntries,
    centralDirectoryOffset,
    centralDirectorySize,
    centralDirectoryEnd: centralDirectoryOffset + centralDirectorySize,
  };
}

function readCentralDirectoryEntries(buffer, endRecord) {
  const entries = [];
  const seenNames = new Set();
  let offset = endRecord.centralDirectoryOffset;
  for (let entryIndex = 0; entryIndex < endRecord.totalEntries; entryIndex += 1) {
    if (offset + 46 > endRecord.centralDirectoryEnd) {
      throw new ArchiveError("archive central directory is truncated");
    }
    if (buffer.readUInt32LE(offset) !== ZIP_CENTRAL_SIGNATURE) {
      throw new ArchiveError("archive central directory has an invalid entry signature");
    }
    const flags = buffer.readUInt16LE(offset + 8);
    const method = buffer.readUInt16LE(offset + 10);
    const crc = buffer.readUInt32LE(offset + 16);
    const compressedSize = buffer.readUInt32LE(offset + 20);
    const uncompressedSize = buffer.readUInt32LE(offset + 24);
    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    const diskStart = buffer.readUInt16LE(offset + 34);
    const localOffset = buffer.readUInt32LE(offset + 42);
    const entryEnd = offset + 46 + nameLength + extraLength + commentLength;
    if (entryEnd > endRecord.centralDirectoryEnd) {
      throw new ArchiveError("archive central directory entry is truncated");
    }
    if ((flags & ZIP_FLAG_ENCRYPTED) !== 0 || (flags & ZIP_FLAG_STRONG_ENCRYPTION) !== 0) {
      throw new ArchiveError("archive contains an encrypted entry");
    }
    if (method !== ZIP_METHOD_STORED && method !== ZIP_METHOD_DEFLATED) {
      throw new ArchiveError(`archive uses unsupported compression method ${method}`);
    }
    if (
      compressedSize === ZIP_MAX_UINT32 ||
      uncompressedSize === ZIP_MAX_UINT32 ||
      localOffset === ZIP_MAX_UINT32
    ) {
      throw new ArchiveError("archive uses ZIP64, which is not accepted");
    }
    if (diskStart !== 0) throw new ArchiveError("archive spans multiple disks, which is not accepted");
    const nameBytes = buffer.subarray(offset + 46, offset + 46 + nameLength);
    const name = decodeArchiveName(nameBytes);
    const nameProblem = describeArchiveNameProblem(name);
    if (nameProblem !== null) {
      throw new ArchiveError(`archive entry name "${name}" ${nameProblem}`);
    }
    const foldedName = name.toLowerCase();
    if (seenNames.has(foldedName)) throw new ArchiveError(`archive contains a duplicate entry: ${name}`);
    seenNames.add(foldedName);
    const extraStart = offset + 46 + nameLength;
    const extraBytes = buffer.subarray(extraStart, extraStart + extraLength);
    checkExtraFields(extraBytes, `archive entry "${name}"`);
    if (localOffset >= endRecord.centralDirectoryOffset) {
      throw new ArchiveError(`archive entry "${name}" points outside the local file data`);
    }
    if (uncompressedSize > MAX_ENTRY_BYTES) {
      throw new ArchiveError(`archive entry "${name}" exceeds the ${MAX_ENTRY_BYTES} byte entry limit`);
    }
    entries.push({
      name,
      nameBytes,
      flags,
      method,
      crc,
      compressedSize,
      uncompressedSize,
      localOffset,
      isDirectory: name.endsWith("/"),
    });
    offset = entryEnd;
  }
  if (offset !== endRecord.centralDirectoryEnd) {
    throw new ArchiveError("archive central directory contains trailing data");
  }
  return entries;
}

function readLocalEntryData(buffer, entry, centralDirectoryOffset) {
  const localOffset = entry.localOffset;
  if (localOffset + 30 > centralDirectoryOffset) {
    throw new ArchiveError(`archive entry "${entry.name}" has a truncated local header`);
  }
  if (buffer.readUInt32LE(localOffset) !== ZIP_LOCAL_SIGNATURE) {
    throw new ArchiveError(`archive entry "${entry.name}" has an invalid local header signature`);
  }
  const localFlags = buffer.readUInt16LE(localOffset + 6);
  const localMethod = buffer.readUInt16LE(localOffset + 8);
  const localCrc = buffer.readUInt32LE(localOffset + 14);
  const localCompressedSize = buffer.readUInt32LE(localOffset + 18);
  const localUncompressedSize = buffer.readUInt32LE(localOffset + 22);
  const localNameLength = buffer.readUInt16LE(localOffset + 26);
  const localExtraLength = buffer.readUInt16LE(localOffset + 28);
  const localNameStart = localOffset + 30;
  const localNameEnd = localNameStart + localNameLength;
  const localExtraEnd = localNameEnd + localExtraLength;
  if (localExtraEnd > centralDirectoryOffset) {
    throw new ArchiveError(`archive entry "${entry.name}" has a truncated local header`);
  }
  const localNameBytes = buffer.subarray(localNameStart, localNameEnd);
  if (!localNameBytes.equals(entry.nameBytes)) {
    throw new ArchiveError(`archive entry "${entry.name}" has a local header name mismatch`);
  }
  if (localFlags !== entry.flags || localMethod !== entry.method) {
    throw new ArchiveError(`archive entry "${entry.name}" has inconsistent local header flags or method`);
  }
  const localExtraBytes = buffer.subarray(localNameEnd, localExtraEnd);
  checkExtraFields(localExtraBytes, `archive entry "${entry.name}" local header`);
  if ((entry.flags & ZIP_FLAG_DATA_DESCRIPTOR) === 0) {
    if (
      localCrc !== entry.crc ||
      localCompressedSize !== entry.compressedSize ||
      localUncompressedSize !== entry.uncompressedSize
    ) {
      throw new ArchiveError(`archive entry "${entry.name}" has inconsistent local header sizes or CRC`);
    }
  }
  const dataStart = localExtraEnd;
  const dataEnd = dataStart + entry.compressedSize;
  if (dataEnd > centralDirectoryOffset) {
    throw new ArchiveError(`archive entry "${entry.name}" data exceeds the local file area`);
  }
  return {
    compressed: buffer.subarray(dataStart, dataEnd),
    rangeStart: localOffset,
    rangeEnd: dataEnd,
  };
}

function rejectOverlappingRanges(ranges) {
  const sorted = [...ranges].sort((left, right) => left.start - right.start);
  if (sorted.length === 0) return;
  if (sorted[0].start !== 0) throw new ArchiveError("archive does not begin with a local file header");
  let previousEnd = sorted[0].end;
  for (let index = 1; index < sorted.length; index += 1) {
    if (sorted[index].start < previousEnd) throw new ArchiveError("archive contains overlapping local entries");
    previousEnd = sorted[index].end;
  }
}

/** @param {Buffer} buffer */
function inspectArchive(buffer) {
  if (buffer.length === 0) throw new ArchiveError("archive is empty");
  if (buffer.length > MAX_ARCHIVE_BYTES) {
    throw new ArchiveError(`archive exceeds the ${MAX_ARCHIVE_BYTES} byte compressed limit`);
  }
  const endRecord = readEndOfCentralDirectory(buffer);
  const entries = readCentralDirectoryEntries(buffer, endRecord);
  const declaredTotalUncompressed = entries.reduce((total, entry) => total + entry.uncompressedSize, 0);
  if (declaredTotalUncompressed > MAX_TOTAL_UNCOMPRESSED_BYTES) {
    throw new ArchiveError(`archive declares more than ${MAX_TOTAL_UNCOMPRESSED_BYTES} uncompressed bytes`);
  }
  /** @type {Map<string, {size: number, sha256: string}>} */
  const files = new Map();
  const localRanges = [];
  let actualTotalUncompressed = 0;
  for (const entry of entries) {
    const localData = readLocalEntryData(buffer, entry, endRecord.centralDirectoryOffset);
    localRanges.push({ start: localData.rangeStart, end: localData.rangeEnd });
    if (entry.isDirectory) {
      if (entry.compressedSize !== 0 || entry.uncompressedSize !== 0) {
        throw new ArchiveError(`archive directory entry "${entry.name}" carries file data`);
      }
      continue;
    }
    let uncompressed = null;
    if (entry.method === ZIP_METHOD_STORED) {
      if (entry.compressedSize !== entry.uncompressedSize) {
        throw new ArchiveError(`archive entry "${entry.name}" has inconsistent stored sizes`);
      }
      uncompressed = localData.compressed;
    } else {
      try {
        uncompressed = inflateRawSync(localData.compressed, { maxOutputLength: MAX_ENTRY_BYTES + 1 });
      } catch (error) {
        throw new ArchiveError(`archive entry "${entry.name}" cannot be inflated: ${error.message}`);
      }
    }
    if (uncompressed.length !== entry.uncompressedSize) {
      throw new ArchiveError(`archive entry "${entry.name}" does not match its declared uncompressed size`);
    }
    if (uncompressed.length > MAX_ENTRY_BYTES) {
      throw new ArchiveError(`archive entry "${entry.name}" exceeds the ${MAX_ENTRY_BYTES} byte entry limit`);
    }
    actualTotalUncompressed += uncompressed.length;
    if (actualTotalUncompressed > MAX_TOTAL_UNCOMPRESSED_BYTES) {
      throw new ArchiveError(`archive exceeds the ${MAX_TOTAL_UNCOMPRESSED_BYTES} byte uncompressed limit`);
    }
    if (computeCrc32(uncompressed) !== entry.crc) {
      throw new ArchiveError(`archive entry "${entry.name}" fails its CRC check`);
    }
    files.set(entry.name, {
      size: uncompressed.length,
      sha256: sha256OfBuffer(uncompressed),
    });
  }
  rejectOverlappingRanges(localRanges);
  const fileNames = [...files.keys()];
  const topLevelNames = fileNames.filter((name) => !name.includes("/"));
  if (!topLevelNames.includes("plugin.json") || !topLevelNames.includes("index.js")) {
    const firstSegments = new Set(fileNames.map((name) => name.split("/")[0]));
    if (firstSegments.size === 1) {
      throw new ArchiveError(
        `archive entries are nested under the parent directory "${[...firstSegments][0]}/" instead of a flat package root`,
      );
    }
    throw new ArchiveError("archive must contain plugin.json and index.js at its root");
  }
  return {
    entries: entries.length,
    files,
    compressedBytes: buffer.length,
    uncompressedBytes: actualTotalUncompressed,
    sha256: sha256OfBuffer(buffer),
  };
}

/** @param {ReturnType<typeof inspectArchive>} archive */
function archiveEvidence(archive) {
  const fileMembers = [...archive.files]
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    .map(([path, { size, sha256 }]) => ({ path, size, sha256 }));
  return {
    entries: archive.entries,
    files: archive.files.size,
    compressedBytes: archive.compressedBytes,
    uncompressedBytes: archive.uncompressedBytes,
    sha256: archive.sha256,
    // Count only explicit directory entries admitted by the parser.
    directories: archive.entries - archive.files.size,
    fileMembers,
  };
}

/**
 * Returns byte evidence for a ZIP accepted by the bounded parser, or throws.
 * The ZIP digest covers the exact input bytes; member digests cover file payloads only.
 * This does not compare against dist or establish source provenance or license compliance.
 * @param {Buffer} bytes
 */
export function inventoryReleaseArchive(bytes) {
  return archiveEvidence(inspectArchive(bytes));
}

async function listDistFiles(rootDirectory) {
  const files = new Map();
  async function visit(currentDirectory, prefix) {
    const entries = await readdir(currentDirectory, { withFileTypes: true });
    entries.sort((left, right) => left.name.localeCompare(right.name));
    for (const entry of entries) {
      const relativeName = prefix.length === 0 ? entry.name : `${prefix}/${entry.name}`;
      const absolutePath = join(currentDirectory, entry.name);
      if (entry.isSymbolicLink()) {
        throw new ReleaseCheckError(`dist contains a symbolic link: ${relativeName}`);
      }
      if (entry.isDirectory()) {
        await visit(absolutePath, relativeName);
        continue;
      }
      if (!entry.isFile()) {
        throw new ReleaseCheckError(`dist contains an unsupported filesystem entry: ${relativeName}`);
      }
      const hashed = await hashFile(absolutePath);
      files.set(relativeName, { size: hashed.size, sha256: hashed.sha256 });
    }
  }
  await visit(rootDirectory, "");
  return files;
}

function createContext(options) {
  const rootDirectory = resolve(options.root ?? "dist");
  const sourceRoot = resolve(options.sourceRoot ?? dirname(rootDirectory));
  return {
    report: {
      ok: false,
      root: rootDirectory,
      archivePath: resolve(options.archivePath ?? join(sourceRoot, "package.zip")),
      sourceRoot,
      pluginName: null,
      version: null,
      errors: [],
      warnings: [],
      assets: null,
      archive: null,
    },
    rootDirectory,
    sourceRoot,
    manifestPath: resolve(options.manifestPath ?? join(sourceRoot, "plugin.json")),
    packagePath: resolve(options.packagePath ?? join(sourceRoot, "package.json")),
    creditsSourcePath: resolve(options.creditsSourcePath ?? join(sourceRoot, "CREDITS.md")),
    licenseSourcePath: resolve(options.licenseSourcePath ?? join(sourceRoot, "LICENSE")),
    publicSourcePath: resolve(options.publicSourcePath ?? join(sourceRoot, "public")),
    assetsManifestPath: resolve(options.assetsManifestPath ?? join(sourceRoot, "scripts", "assets-lock.json")),
    assetStoragePath: resolve(options.assetStoragePath ?? join(rootDirectory, ASSET_STORAGE_FILE)),
    archivePath: resolve(options.archivePath ?? join(sourceRoot, "package.zip")),
    assetManifest: options.assetManifest,
    plugin: null,
    packageManifest: null,
    sourceManifestBuffer: null,
    distManifestBuffer: null,
    requiredFiles: new Map(),
    distFiles: null,
    identityClaims: new Set(),
  };
}

async function loadSourceDocuments(context) {
  const pluginDocument = await readJsonDocument(context.manifestPath, "manifest", "plugin.json", context.report);
  const packageDocument = await readJsonDocument(context.packagePath, "package", "package.json", context.report);
  context.plugin = pluginDocument.value;
  context.sourceManifestBuffer = pluginDocument.raw;
  context.packageManifest = packageDocument.value;
}

async function requireDistFile(context, relativePath, { check = "files", allowEmpty = false, flat = false } = {}) {
  if (context.requiredFiles.has(relativePath)) return context.requiredFiles.get(relativePath);
  context.requiredFiles.set(relativePath, null);
  const pathProblem = describeRelativePath(relativePath, flat);
  if (pathProblem !== null) {
    addError(context.report, check, `invalid package path ${JSON.stringify(relativePath)}: ${pathProblem}`);
    return null;
  }
  const absolutePath = join(context.rootDirectory, ...relativePath.split("/"));
  let info = null;
  try {
    info = await lstat(absolutePath);
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") {
      addError(context.report, check, `required package file is missing: ${relativePath}`);
    } else {
      addError(context.report, check, `cannot inspect ${relativePath}: ${error.code ?? error.message}`);
    }
    return null;
  }
  if (info.isSymbolicLink()) {
    addError(context.report, check, `required package file must not be a symbolic link: ${relativePath}`);
    return null;
  }
  if (!info.isFile()) {
    addError(context.report, check, `required package path is not a regular file: ${relativePath}`);
    return null;
  }
  if (info.size === 0 && !allowEmpty) {
    addError(context.report, check, `required package file must not be empty: ${relativePath}`);
    return null;
  }
  const result = { relativePath, absolutePath, size: info.size };
  context.requiredFiles.set(relativePath, result);
  return result;
}

async function checkDistManifest(context) {
  let distManifestBytes = null;
  try {
    distManifestBytes = await readBytesOptional(join(context.rootDirectory, "plugin.json"));
  } catch (error) {
    addError(context.report, "manifest", `cannot read dist/plugin.json: ${error.code ?? error.message}`);
    return;
  }
  if (distManifestBytes === null) {
    addError(context.report, "manifest", "dist/plugin.json is missing from the package root");
    return;
  }
  context.distManifestBuffer = distManifestBytes;
  if (context.sourceManifestBuffer === null) return;
  const sourceDigest = sha256OfBuffer(context.sourceManifestBuffer);
  const distDigest = sha256OfBuffer(distManifestBytes);
  if (sourceDigest !== distDigest) {
    addError(
      context.report,
      "manifest",
      `dist/plugin.json differs from the source plugin.json (source ${sourceDigest}, dist ${distDigest})`,
    );
  }
}

async function checkIdentity(context) {
  const plugin = context.plugin;
  if (!isPlainObject(plugin)) return;
  const packageManifest = context.packageManifest;
  const pluginName = trimmedString(plugin.name);
  context.report.pluginName = pluginName.length === 0 ? null : pluginName;
  context.report.version = trimmedString(plugin.version).length === 0 ? null : plugin.version.trim();
  context.identityClaims.add(pluginName);
  if (!PLUGIN_NAME_PATTERN.test(pluginName)) {
    addError(context.report, "identity", `plugin.name must be a lowercase kebab-case package name: ${pluginName}`);
  }
  // The released identity is pinned by plugin.url repository name === plugin.name
  // (checked below), the kebab-case pattern above, and the README identity claim.
  // No fork-specific name suffix is required.
  if (isPlainObject(packageManifest) && packageManifest.name !== pluginName) {
    addError(
      context.report,
      "identity",
      `package.json name ${JSON.stringify(packageManifest.name)} must match plugin.name ${JSON.stringify(pluginName)}`,
    );
  }
  const pluginUrl = normalizeRepositoryUrl(plugin.url);
  if (pluginUrl.length === 0) {
    addError(context.report, "identity", "plugin.url must be a non-empty repository URL");
  } else if (!GITHUB_REPOSITORY_PATTERN.test(pluginUrl)) {
    addError(context.report, "identity", `plugin.url must be an https://github.com/<owner>/<repo> URL: ${pluginUrl}`);
  } else {
    context.identityClaims.add(pluginUrl);
    const repositoryName = repositoryBasename(pluginUrl);
    context.identityClaims.add(repositoryName);
    if (repositoryName !== pluginName) {
      addError(
        context.report,
        "identity",
        `plugin.url repository name ${JSON.stringify(repositoryName)} must match plugin.name ${JSON.stringify(pluginName)}`,
      );
    }
  }
  if (isPlainObject(packageManifest)) {
    const packageUrl = normalizeRepositoryUrl(packageRepositoryUrl(packageManifest));
    if (packageUrl.length === 0) {
      addError(context.report, "identity", "package.json repository must be a non-empty URL");
    } else if (pluginUrl.length > 0 && packageUrl !== pluginUrl) {
      addError(
        context.report,
        "identity",
        `package.json repository ${packageUrl} must match plugin.url ${pluginUrl}`,
      );
    }
    if (typeof packageManifest.license !== "string" || !packageManifest.license.startsWith("GPL-3.0")) {
      addError(context.report, "identity", "package.json license must declare GPL-3.0");
    }
  }
  const pluginAuthor = authorName(plugin.author);
  if (pluginAuthor.length === 0) {
    addError(context.report, "identity", "plugin.author must be a non-empty string");
  }
  if (isPlainObject(packageManifest)) {
    const packageAuthor = authorName(packageManifest.author);
    if (packageAuthor.length === 0) {
      addError(context.report, "identity", "package.json author must be a non-empty string");
    } else if (pluginAuthor.length > 0 && packageAuthor !== pluginAuthor) {
      addError(
        context.report,
        "identity",
        `package.json author ${JSON.stringify(packageAuthor)} must match plugin.author ${JSON.stringify(pluginAuthor)}`,
      );
    }
    if (packageManifest.version !== plugin.version) {
      addError(
        context.report,
        "identity",
        `package.json version ${JSON.stringify(packageManifest.version)} must match plugin.version ${JSON.stringify(plugin.version)}`,
      );
    }
  }
  if (!SEMVER_PATTERN.test(trimmedString(plugin.version))) {
    addError(context.report, "identity", `plugin.version must be a simple semantic version: ${plugin.version}`);
  }
  if (!APP_VERSION_PATTERN.test(trimmedString(plugin.minAppVersion))) {
    addError(
      context.report,
      "identity",
      `plugin.minAppVersion must be a dotted numeric app version: ${plugin.minAppVersion}`,
    );
  }
  checkEnumArray(context.report, plugin.backends, "plugin.backends", KNOWN_BACKENDS);
  checkEnumArray(context.report, plugin.frontends, "plugin.frontends", KNOWN_FRONTENDS);
  if (Object.prototype.hasOwnProperty.call(plugin, "disabledInPublish")) {
    if (typeof plugin.disabledInPublish !== "boolean") {
      addError(context.report, "identity", "plugin.disabledInPublish must be a boolean when present");
    } else if (plugin.disabledInPublish) {
      addWarning(
        context.report,
        "publish",
        "plugin.disabledInPublish is true; execution in SiYuan's web publishing service is disabled, not marketplace listing",
      );
    }
  }
  if (Object.prototype.hasOwnProperty.call(plugin, "keywords")) {
    if (
      !Array.isArray(plugin.keywords) ||
      plugin.keywords.length === 0 ||
      plugin.keywords.some((keyword) => typeof keyword !== "string" || keyword.trim().length === 0)
    ) {
      addError(context.report, "identity", "plugin.keywords must be a non-empty array of non-empty strings");
    }
  }
}

async function checkLocalImageReferences(context, readmePath, content) {
  const references = [...content.matchAll(MARKDOWN_IMAGE_PATTERN)].map((match) => match[1]);
  for (const reference of references) {
    if (REMOTE_REFERENCE_PATTERN.test(reference) || reference.startsWith("//") || reference.startsWith("#")) {
      continue;
    }
    if (reference.startsWith("/")) continue;
    let pathPart = reference.split(/[?#]/)[0];
    while (pathPart.startsWith("./")) pathPart = pathPart.slice(2);
    if (pathPart.length === 0) continue;
    const pathProblem = describeRelativePath(pathPart, false);
    if (pathProblem !== null) {
      addError(
        context.report,
        "readme",
        `${readmePath} has an unsafe local image reference ${JSON.stringify(reference)}: ${pathProblem}`,
      );
      continue;
    }
    const absolutePath = join(context.rootDirectory, ...pathPart.split("/"));
    const info = await statOptional(absolutePath);
    if (info === null || !info.isFile()) {
      addError(
        context.report,
        "readme",
        `${readmePath} references local image ${JSON.stringify(reference)}, which is not in the package`,
      );
      continue;
    }
    if (info.size === 0) {
      addError(context.report, "readme", `${readmePath} references an empty local image: ${reference}`);
      continue;
    }
    if (!pathPart.toLowerCase().endsWith(".png")) continue;
    let imageBytes = null;
    try {
      imageBytes = await readFile(absolutePath);
    } catch (error) {
      addError(
        context.report,
        "readme",
        `cannot read local image ${JSON.stringify(reference)} referenced by ${readmePath}: ` +
          `${error.code ?? error.message}`,
      );
      continue;
    }
    parsePng(imageBytes, `readme image ${JSON.stringify(reference)} in ${readmePath}`, context.report);
  }
}

async function checkReadmes(context) {
  const plugin = context.plugin;
  if (!isPlainObject(plugin)) return;
  const displayName = isPlainObject(plugin.displayName) ? trimmedString(plugin.displayName.default) : "";
  if (displayName.length > 0) context.identityClaims.add(displayName);
  const readmeMap = plugin.readme;
  if (!isPlainObject(readmeMap)) {
    addError(context.report, "manifest", "plugin.readme must be an object keyed by BCP 47 language tags");
    return;
  }
  checkLanguageMap(context.report, readmeMap, "plugin.readme");
  for (const [language, readmePath] of Object.entries(readmeMap)) {
    if (typeof readmePath !== "string" || readmePath.trim().length === 0) {
      addError(context.report, "manifest", `plugin.readme.${language} must be a non-empty file name`);
      continue;
    }
    const readmeFile = await requireDistFile(context, readmePath, {
      check: "readme",
      flat: true,
    });
    if (readmeFile === null) continue;
    let content = "";
    let packagedBytes = null;
    try {
      packagedBytes = await readFile(readmeFile.absolutePath);
      content = packagedBytes.toString("utf8");
    } catch (error) {
      addError(context.report, "readme", `cannot read packaged README ${readmePath}: ${error.code ?? error.message}`);
      continue;
    }
    await comparePackagedDocumentWithSource(context, readmePath, packagedBytes, "readme");
    const claimedIdentity = [...context.identityClaims].some(
      (claim) => claim.length > 0 && content.includes(claim),
    );
    if (!claimedIdentity) {
      addError(
        context.report,
        "readme",
        `${readmePath} does not declare the repository identity ` +
          `(expected one of: ${[...context.identityClaims].filter(Boolean).join(", ")})`,
      );
    }
    await checkLocalImageReferences(context, readmePath, content);
  }
}

async function checkRootDocuments(context) {
  const plugin = context.plugin;
  checkLanguageMap(context.report, isPlainObject(plugin) ? plugin.displayName : null, "plugin.displayName");
  checkLanguageMap(context.report, isPlainObject(plugin) ? plugin.description : null, "plugin.description");
  await checkReadmes(context);
  for (const relativePath of REQUIRED_ROOT_FILES) {
    await requireDistFile(context, relativePath, { check: "files", flat: true });
  }
  if (Array.isArray(plugin?.kernels) && plugin.kernels.length) {
    await requireDistFile(context, "kernel.js", { check: "files", flat: true });
    for (const name of ["formula_context", "formula_edit", "formula_number"]) {
      await requireDistFile(context, "skills/" + name + "/SKILL.md");
    }
  }
  await requireDistFile(context, "index.css", { check: "files", flat: true, allowEmpty: true });
  for (const relativePath of ["MARKETPLACE.md", "RELEASE_NOTES.md"]) {
    const rootDocument = await requireDistFile(context, relativePath, { check: "files", flat: true });
    if (rootDocument === null) continue;
    let packagedBytes = null;
    try {
      packagedBytes = await readFile(rootDocument.absolutePath);
    } catch (error) {
      addError(context.report, "files", `cannot read packaged ${relativePath}: ${error.code ?? error.message}`);
      continue;
    }
    await comparePackagedDocumentWithSource(context, relativePath, packagedBytes, "files");
  }
}

async function checkCredits(context) {
  const packagedCredits = await requireDistFile(context, "CREDITS.md", { check: "credits", flat: true });
  let sourceCredits = null;
  try {
    sourceCredits = await readFile(context.creditsSourcePath);
  } catch (error) {
    addError(
      context.report,
      "credits",
      `cannot read source CREDITS.md at ${context.creditsSourcePath}: ${error.code ?? error.message}`,
    );
    return;
  }
  if (packagedCredits === null) return;
  let packagedBytes = null;
  try {
    packagedBytes = await readFile(packagedCredits.absolutePath);
  } catch (error) {
    addError(context.report, "credits", `cannot read packaged CREDITS.md: ${error.code ?? error.message}`);
    return;
  }
  const sourceDigest = sha256OfBuffer(sourceCredits);
  const packagedDigest = sha256OfBuffer(packagedBytes);
  if (sourceDigest !== packagedDigest) {
    addError(
      context.report,
      "credits",
      `packaged CREDITS.md does not match the source CREDITS.md ` +
        `(source ${sourceDigest}, package ${packagedDigest})`,
    );
  }
}

async function comparePackagedDocumentWithSource(context, relativePath, packagedBytes, check) {
  const sourcePath = join(context.sourceRoot, ...relativePath.split("/"));
  let sourceBytes = null;
  try {
    sourceBytes = await readFile(sourcePath);
  } catch (error) {
    addError(
      context.report,
      check,
      `cannot read source ${relativePath} at ${sourcePath}: ${error.code ?? error.message}`,
    );
    return;
  }
  const sourceDigest = sha256OfBuffer(sourceBytes);
  const packagedDigest = sha256OfBuffer(packagedBytes);
  if (sourceDigest !== packagedDigest) {
    addError(
      context.report,
      check,
      `packaged ${relativePath} does not match the source ${relativePath} ` +
        `(source ${sourceDigest}, package ${packagedDigest})`,
    );
  }
}

async function compareLegalDocumentWithSource(context, relativePath, packagedBytes) {
  const sourcePath = join(context.publicSourcePath, ...relativePath.split("/"));
  let sourceBytes = null;
  try {
    sourceBytes = await readFile(sourcePath);
  } catch (error) {
    addError(
      context.report,
      "license",
      `cannot read source ${relativePath} at ${sourcePath}: ${error.code ?? error.message}`,
    );
    return;
  }
  const sourceDigest = sha256OfBuffer(sourceBytes);
  const packagedDigest = sha256OfBuffer(packagedBytes);
  if (sourceDigest !== packagedDigest) {
    addError(
      context.report,
      "license",
      `packaged ${relativePath} does not match the source ${relativePath} ` +
        `(source ${sourceDigest}, package ${packagedDigest})`,
    );
  }
}

async function checkLegalDocuments(context) {
  const licenseFile = await requireDistFile(context, "LICENSE", { check: "license", flat: true });
  if (licenseFile !== null) {
    let packagedBytes = null;
    try {
      packagedBytes = await readFile(licenseFile.absolutePath);
    } catch (error) {
      addError(context.report, "license", `cannot read packaged LICENSE: ${error.code ?? error.message}`);
    }
    if (packagedBytes !== null) {
      const licenseText = packagedBytes.toString("utf8");
      if (!licenseText.includes("GNU GENERAL PUBLIC LICENSE") || !licenseText.includes("Version 3")) {
        addError(context.report, "license", "packaged LICENSE is not the GPL version 3 text");
      }
      let sourceLicense = null;
      try {
        sourceLicense = await readFile(context.licenseSourcePath);
      } catch (error) {
        addError(
          context.report,
          "license",
          `cannot read source LICENSE at ${context.licenseSourcePath}: ${error.code ?? error.message}`,
        );
      }
      if (sourceLicense !== null) {
        const sourceDigest = sha256OfBuffer(sourceLicense);
        const packagedDigest = sha256OfBuffer(packagedBytes);
        if (sourceDigest !== packagedDigest) {
          addError(
            context.report,
            "license",
            `packaged LICENSE does not match the source LICENSE ` +
              `(source ${sourceDigest}, package ${packagedDigest})`,
          );
        }
      }
    }
  }
  for (const relativePath of LEGAL_TEXT_PATHS) {
    const legalFile = await requireDistFile(context, relativePath, { check: "license" });
    if (legalFile === null) continue;
    let packagedBytes = null;
    try {
      packagedBytes = await readFile(legalFile.absolutePath);
    } catch (error) {
      addError(
        context.report,
        "license",
        `cannot read packaged ${relativePath}: ${error.code ?? error.message}`,
      );
      continue;
    }
    await compareLegalDocumentWithSource(context, relativePath, packagedBytes);
  }
  for (const relativePath of LICENSE_METADATA_PATHS) {
    const metadataFile = await requireDistFile(context, relativePath, { check: "license" });
    if (metadataFile === null) continue;
    let packagedBytes = null;
    try {
      packagedBytes = await readFile(metadataFile.absolutePath);
      const metadata = JSON.parse(packagedBytes.toString("utf8"));
      if (!isPlainObject(metadata)) {
        addError(context.report, "license", `${relativePath} must contain a JSON object`);
      }
    } catch (error) {
      addError(context.report, "license", `${relativePath} is not valid JSON: ${error.message}`);
    }
    if (packagedBytes !== null) {
      await compareLegalDocumentWithSource(context, relativePath, packagedBytes);
    }
  }
}

async function checkImages(context) {
  const plugin = context.plugin;
  if (!isPlainObject(plugin)) return;
  const iconFile = await requireDistFile(context, plugin.icon, { check: "icon", flat: true });
  if (iconFile !== null) {
    let iconBytes = null;
    try {
      iconBytes = await readFile(iconFile.absolutePath);
    } catch (error) {
      addError(context.report, "icon", `cannot read packaged icon: ${error.code ?? error.message}`);
    }
    if (iconBytes !== null) {
      if (iconBytes.length >= MAX_ICON_BYTES) {
        addError(context.report, "icon", `packaged icon must be smaller than ${MAX_ICON_BYTES} bytes`);
      }
      const iconSize = parsePng(iconBytes, "packaged icon", context.report);
      if (iconSize !== null && (iconSize.width !== ICON_WIDTH || iconSize.height !== ICON_HEIGHT)) {
        addError(
          context.report,
          "icon",
          `packaged icon must be ${ICON_WIDTH}x${ICON_HEIGHT} PNG, found ${iconSize.width}x${iconSize.height}`,
        );
      }
    }
  }
  const previewFile = await requireDistFile(context, plugin.preview, { check: "preview", flat: true });
  if (previewFile !== null) {
    let previewBytes = null;
    try {
      previewBytes = await readFile(previewFile.absolutePath);
    } catch (error) {
      addError(context.report, "preview", `cannot read packaged preview: ${error.code ?? error.message}`);
    }
    if (previewBytes !== null) {
      if (previewBytes.length >= MAX_PREVIEW_BYTES) {
        addError(context.report, "preview", `packaged preview must be smaller than ${MAX_PREVIEW_BYTES} bytes`);
      }
      const previewSize = parsePng(previewBytes, "packaged preview", context.report);
      if (
        previewSize !== null &&
        (previewSize.width !== RECOMMENDED_PREVIEW_WIDTH || previewSize.height !== RECOMMENDED_PREVIEW_HEIGHT)
      ) {
        addWarning(
          context.report,
          "preview",
          `packaged preview is ${previewSize.width}x${previewSize.height}; ` +
            `the recommended size is ${RECOMMENDED_PREVIEW_WIDTH}x${RECOMMENDED_PREVIEW_HEIGHT}`,
        );
      }
    }
  }
}

async function checkAssets(context) {
  let manifest = context.assetManifest;
  if (manifest === undefined || manifest === null) {
    try {
      manifest = await loadManifest(context.assetsManifestPath);
    } catch (error) {
      if (!(error instanceof ManifestError)) throw error;
      addError(context.report, "assets", `cannot load the asset lock: ${error.message}`);
      return;
    }
  } else {
    try {
      manifest = validateManifest(manifest);
    } catch (error) {
      if (!(error instanceof ManifestError)) throw error;
      addError(context.report, "assets", `asset lock is invalid: ${error.message}`);
      return;
    }
  }
  let storage = null;
  try {
    storage = await readAssetStorage(context.rootDirectory, { path: context.assetStoragePath });
  } catch (error) {
    if (!(error instanceof ManifestError)) throw error;
    addError(context.report, "assets", `cannot read the packed asset storage: ${error.message}`);
    return;
  }
  if (storage === null) {
    // A stale packed directory without its manifest would ship redundant bytes
    // and leave the runtime on the raw path; reject the half-migrated tree.
    const packedDirectory = join(context.rootDirectory, PACKED_ASSET_DIRECTORY);
    let packedInfo = null;
    try {
      packedInfo = await lstat(packedDirectory);
    } catch (error) {
      if (error.code !== "ENOENT" && error.code !== "ENOTDIR") throw error;
    }
    if (packedInfo !== null) {
      addError(context.report, "assets", `${PACKED_ASSET_DIRECTORY}/ exists without ${ASSET_STORAGE_FILE}`);
    }
  }
  let result = null;
  try {
    result = storage === null
      ? await verifyAssets({ root: context.rootDirectory, manifest })
      : await verifyAssetStorage({ root: context.rootDirectory, manifest, storage: storage.parsed });
  } catch (error) {
    if (!(error instanceof ManifestError)) throw error;
    addError(context.report, "assets", `cannot verify locked assets: ${error.message}`);
    return;
  }
  if (storage !== null && result.codecs?.br > 0) {
    // Brotli transports cannot be decoded without the vendored WASM decoder.
    const decoder = await requireDistFile(context, "vendor/brotli-dec.wasm");
    if (decoder !== null && decoder.size < 1024) {
      addError(context.report, "assets", "vendor/brotli-dec.wasm is implausibly small");
    }
  }
  context.report.assets = {
    storage: storage === null ? "raw" : "packed",
    checked: result.checked,
    passed: result.passed,
    failed: result.failed,
    ...(storage === null
      ? {}
      : { packedAssets: result.packedAssets, rawAssets: result.rawAssets, transportBytes: result.transportBytes, codecs: result.codecs }),
  };
  for (const failure of result.failures) {
    const detail =
      failure.expectedSize === undefined
        ? ""
        : ` (expected ${failure.expectedSize} bytes, found ${failure.actualSize})`;
    addError(context.report, "assets", `locked asset ${failure.status}: ${failure.path}${detail}`);
  }
  if (result.checked === 0) {
    addError(context.report, "assets", "asset lock contains no entries");
  } else if (result.checked !== EXPECTED_LOCKED_ASSET_COUNT) {
    addWarning(
      context.report,
      "assets",
      `asset lock has ${result.checked} entries; this release line expects ${EXPECTED_LOCKED_ASSET_COUNT}`,
    );
  }
}

async function checkArchive(context) {
  const report = context.report;
  let archiveInfo = null;
  try {
    archiveInfo = await statOptional(context.archivePath);
  } catch (error) {
    addError(report, "archive", `cannot inspect archive ${context.archivePath}: ${error.code ?? error.message}`);
    return;
  }
  if (archiveInfo === null) {
    addError(
      report,
      "archive",
      `archive is missing at ${context.archivePath}; the build must produce it before release validation`,
    );
    return;
  }
  if (archiveInfo.isSymbolicLink() || !archiveInfo.isFile()) {
    addError(report, "archive", `archive is not a regular file: ${context.archivePath}`);
    return;
  }
  if (archiveInfo.size > MAX_ARCHIVE_BYTES) {
    addError(report, "archive", `archive exceeds the ${MAX_ARCHIVE_BYTES} byte compressed limit`);
    return;
  }
  let archiveBytes = null;
  try {
    archiveBytes = await readFile(context.archivePath);
  } catch (error) {
    addError(report, "archive", `cannot read archive: ${error.code ?? error.message}`);
    return;
  }
  let archive = null;
  try {
    archive = inspectArchive(archiveBytes);
  } catch (error) {
    if (!(error instanceof ArchiveError)) throw error;
    addError(report, "archive", error.message);
    return;
  }
  report.archive = archiveEvidence(archive);
  if (context.distFiles === null) {
    try {
      context.distFiles = await listDistFiles(context.rootDirectory);
    } catch (error) {
      addError(report, "archive", error.message);
      return;
    }
  }
  const distFiles = context.distFiles;
  const missing = [...distFiles.keys()].filter((name) => !archive.files.has(name));
  const unexpected = [...archive.files.keys()].filter((name) => !distFiles.has(name));
  const mismatched = [];
  for (const [name, distFile] of distFiles) {
    const archiveFile = archive.files.get(name);
    if (archiveFile === undefined) continue;
    if (archiveFile.size !== distFile.size || archiveFile.sha256 !== distFile.sha256) mismatched.push(name);
  }
  if (missing.length > 0) {
    addError(
      report,
      "archive",
      `archive is missing ${missing.length} dist file(s): ${describeSampleNames(missing)}`,
    );
  }
  if (unexpected.length > 0) {
    addError(
      report,
      "archive",
      `archive contains ${unexpected.length} file(s) absent from dist: ${describeSampleNames(unexpected)}`,
    );
  }
  if (mismatched.length > 0) {
    addError(
      report,
      "archive",
      `archive entry bytes differ from dist for ${mismatched.length} file(s): ${describeSampleNames(mismatched)}`,
    );
  }
}

export async function validateRelease(options = {}) {
  const context = createContext(options);
  let rootInfo = null;
  try {
    rootInfo = await statOptional(context.rootDirectory);
  } catch (error) {
    addError(
      context.report,
      "dist",
      `cannot inspect package root ${context.rootDirectory}: ${error.code ?? error.message}`,
    );
    return context.report;
  }
  if (rootInfo === null || !rootInfo.isDirectory()) {
    addError(
      context.report,
      "dist",
      `package root ${context.rootDirectory} does not exist; run the production build before this check`,
    );
    return context.report;
  }
  await loadSourceDocuments(context);
  await checkDistManifest(context);
  await checkIdentity(context);
  await checkRootDocuments(context);
  await checkCredits(context);
  await checkLegalDocuments(context);
  await checkImages(context);
  await checkAssets(context);
  try {
    context.distFiles = await listDistFiles(context.rootDirectory);
  } catch (error) {
    if (!(error instanceof ReleaseCheckError)) throw error;
    addError(context.report, "files", error.message);
  }
  await checkArchive(context);
  context.report.ok = context.report.errors.length === 0;
  return context.report;
}

const usage = [
  "usage: node scripts/check-release.mjs [--root <dir>] [--source-root <dir>] [--archive <file>] [--manifest <file>]",
  "       [--package <file>] [--assets <file>] [--json]",
  "  reads local dist and archive bytes only; never builds, downloads or creates package.zip",
].join("\n");

export function parseArguments(argv) {
  const options = { json: false, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--json") {
      options.json = true;
    } else if (argument === "--help" || argument === "-h") {
      options.help = true;
    } else if (
      argument === "--root" ||
      argument === "--archive" ||
      argument === "--manifest" ||
      argument === "--package" ||
      argument === "--assets" ||
      argument === "--source-root"
    ) {
      const value = argv[index + 1];
      if (value === undefined || value.length === 0 || value.startsWith("--")) {
        throw new ReleaseCheckError(`${argument} requires a value`);
      }
      if (argument === "--root") options.root = value;
      else if (argument === "--archive") options.archivePath = value;
      else if (argument === "--manifest") options.manifestPath = value;
      else if (argument === "--package") options.packagePath = value;
      else if (argument === "--source-root") options.sourceRoot = value;
      else options.assetsManifestPath = value;
      index += 1;
    } else {
      throw new ReleaseCheckError(`unknown argument: ${argument}`);
    }
  }
  return options;
}

export function formatReport(report) {
  const lines = [];
  for (const error of report.errors) lines.push(`error [${error.check}] ${error.message}`);
  for (const warning of report.warnings) lines.push(`warning [${warning.check}] ${warning.message}`);
  if (report.ok) {
    lines.push(`release check passed: ${report.pluginName}@${report.version}`);
  } else {
    lines.push(`release check failed: ${report.errors.length} error(s), ${report.warnings.length} warning(s)`);
  }
  return lines.join("\n");
}

async function runCli(argv) {
  let options = null;
  try {
    options = parseArguments(argv);
  } catch (error) {
    console.error(error.message);
    console.error(usage);
    return 2;
  }
  if (options.help) {
    console.log(usage);
    return 0;
  }
  const report = await validateRelease(options);
  if (options.json) console.log(JSON.stringify(report, null, 2));
  else console.log(formatReport(report));
  return report.ok ? 0 : 1;
}

const invokedPath = process.argv[1] === undefined ? "" : resolve(process.argv[1]);
if (invokedPath.length > 0 && invokedPath === resolve(fileURLToPath(import.meta.url))) {
  runCli(process.argv.slice(2)).then(
    (exitCode) => process.exit(exitCode),
    (error) => {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(2);
    },
  );
}
