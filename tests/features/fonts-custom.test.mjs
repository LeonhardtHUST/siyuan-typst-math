import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { defaultCustomFontLimits, planCustomFontImport } from "../../src/features/fonts/custom.ts";

const digest = async (bytes) => createHash("sha256").update(bytes).digest("hex");
const bytes = (size, fill = 1) => new Uint8Array(size).fill(fill);

test("正常导入：生成 role=font 的清单项，含体积与摘要", async () => {
  const plan = await planCustomFontImport(
    [{ fileName: "MyFont.ttf", bytes: bytes(1024), family: "My Font" }],
    digest,
  );
  assert.equal(plan.ok, true);
  assert.equal(plan.assets.length, 1);
  const [asset] = plan.assets;
  assert.equal(asset.role, "font");
  assert.equal(asset.virtualPath, "/project/custom-fonts/MyFont.ttf");
  assert.equal(asset.sizeBytes, 1024);
  assert.equal(asset.sha256.length, 64);
  assert.equal(asset.family, "My Font");
  assert.equal(asset.payload.bytes.byteLength, 1024);
  assert.equal(plan.totalBytes, 1024);
});

test("单个超限与总量超限都整体拒绝（不做部分导入）", async () => {
  const single = await planCustomFontImport([{ fileName: "big.ttf", bytes: bytes(defaultCustomFontLimits.maxSingleBytes + 1) }], digest);
  assert.equal(single.ok, false);
  assert.equal(single.reason, "too-large-single");
  assert.match(single.detail, /超过单个上限/);

  const total = await planCustomFontImport(
    [{ fileName: "a.ttf", bytes: bytes(6 * 1048576) }, { fileName: "b.ttf", bytes: bytes(6 * 1048576) }],
    digest,
    [{ fileName: "existing.ttf", sizeBytes: 30 * 1048576 }],
    { maxSingleBytes: 16 * 1048576, maxTotalBytes: 32 * 1048576 },
  );
  assert.equal(total.ok, false);
  assert.equal(total.reason, "too-large-total");
});

test("重复文件名、空文件、非字体扩展名都拒绝", async () => {
  const duplicate = await planCustomFontImport([{ fileName: "a.ttf", bytes: bytes(10) }], digest, [{ fileName: "a.ttf", sizeBytes: 10 }]);
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.reason, "duplicate");

  const emptyBytes = await planCustomFontImport([{ fileName: "a.ttf", bytes: bytes(0) }], digest);
  assert.equal(emptyBytes.ok, false);
  assert.equal(emptyBytes.reason, "empty");

  const wrongExt = await planCustomFontImport([{ fileName: "a.png", bytes: bytes(10) }], digest);
  assert.equal(wrongExt.ok, false);
  assert.match(wrongExt.detail, /不支持的字体文件名/);

  const none = await planCustomFontImport([], digest);
  assert.equal(none.ok, false);
  assert.equal(none.reason, "empty");
});

test("摘要失败或格式非法时拒绝（不生成半条清单）", async () => {
  const failing = await planCustomFontImport([{ fileName: "a.ttf", bytes: bytes(10) }], async () => { throw new Error("boom"); });
  assert.equal(failing.ok, false);
  assert.equal(failing.reason, "digest-failed");
  assert.match(failing.detail, /boom/);

  const short = await planCustomFontImport([{ fileName: "a.ttf", bytes: bytes(10) }], async () => "abc");
  assert.equal(short.ok, false);
  assert.equal(short.reason, "digest-failed");
});

test("文件名会被清洗（去掉路径分隔符等）", async () => {
  const plan = await planCustomFontImport([{ fileName: "../evil/name.ttf", bytes: bytes(10) }], digest);
  assert.equal(plan.ok, true);
  assert.equal(plan.assets[0].fileName, ".._evil_name.ttf");
});
