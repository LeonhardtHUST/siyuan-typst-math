import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";

const licenseDirectory = new URL("../../public/licenses/siyuan-print-pdf/", import.meta.url);
const upstreamLicense = {
  upstreamPath: "LICENSE",
  bytes: 1067,
  sha256: "a6895f2bc9fbda12bdcd8e96cb43fd068f935d31b3bbb624e14977f76a27bc54",
};

test("the Print to PDF MIT notice matches the pinned upstream license and source record", async () => {
  const [license, source] = await Promise.all([
    readFile(new URL("LICENSE", licenseDirectory)),
    readFile(new URL("SOURCE.json", licenseDirectory), "utf8").then(JSON.parse),
  ]);
  assert.equal(source.upstreamRepository, "https://github.com/JeffeyChou/siyuan-print-pdf");
  assert.equal(source.commit, "07e6203fd064ec0433e14dd70762b64d1fbfd987");
  assert.equal(source.license, "MIT");
  assert.deepEqual(source.storedFiles.LICENSE, upstreamLicense);
  assert.equal(license.length, upstreamLicense.bytes);
  assert.equal(createHash("sha256").update(license).digest("hex"), upstreamLicense.sha256);
});
