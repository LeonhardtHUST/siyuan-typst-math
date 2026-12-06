import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { formatFontBudgetSummary, parseFontManifest } from "../../src/features/fonts/manifest.ts";

const manifestJson = await readFile(new URL("../../public/font-manifest.json", import.meta.url), "utf8");

test("清单可解析，且与真实字体一致（23 个文件、约 32 MiB）", () => {
  const manifest = parseFontManifest(manifestJson);
  assert.ok(manifest);
  assert.equal(manifest.count, 23);
  assert.ok(manifest.totalBytes > 30 * 1048576, "总量应在 30 MiB 以上");
  assert.deepEqual(manifest.missingLicense, [], "随包字体都应匹配到许可");
  for (const font of manifest.fonts) {
    assert.ok(font.sha256.length === 64, `${font.file} 应有 sha256`);
  }
});

test("摘要包含体积、家族、许可，且不超预算时不报警", () => {
  const manifest = parseFontManifest(manifestJson);
  assert.ok(manifest);
  const summary = formatFontBudgetSummary(manifest, 64 * 1048576);
  assert.match(summary.text, /共 23 个字体文件/);
  assert.match(summary.text, /MiB（上限 64\.0 MiB）/);
  assert.match(summary.text, /家族：/);
  assert.match(summary.text, /许可：/);
  assert.equal(summary.exceeded, false);
  assert.doesNotMatch(summary.text, /⚠/);
});

test("超预算与缺许可都要显式提示", () => {
  const manifest = parseFontManifest(manifestJson);
  assert.ok(manifest);
  const exceeded = formatFontBudgetSummary(manifest, 1024);
  assert.equal(exceeded.exceeded, true);
  assert.match(exceeded.text, /⚠ 已超出资源预算/);

  const withMissing = { ...manifest, missingLicense: ["Custom.ttf"] };
  assert.match(formatFontBudgetSummary(withMissing, 0).text, /未匹配到许可声明/);
});

test("未设上限（0）不判超限；坏清单返回 null", () => {
  const manifest = parseFontManifest(manifestJson);
  assert.ok(manifest);
  const summary = formatFontBudgetSummary(manifest, 0);
  assert.equal(summary.exceeded, false);
  assert.match(summary.text, /未设上限/);

  assert.equal(parseFontManifest("not json"), null);
  assert.equal(parseFontManifest('{"fonts":[]}'), null);
});
