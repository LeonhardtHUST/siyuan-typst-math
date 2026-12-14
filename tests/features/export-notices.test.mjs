import assert from "node:assert/strict";
import test from "node:test";
import { exportFailureDetail } from "../../src/features/export-notices.ts";
import { ExportError } from "../../src/features/formula-export/svg-export.ts";
import { setLocaleForTesting } from "../../src/i18n/index.ts";

test("export reasons give a localized next step without exposing internal codes", (t) => {
  t.after(() => setLocaleForTesting(null));
  const cases = [
    ["no-preview", /切换到预览/, /Switch.*preview/],
    ["png-unavailable", /下载 SVG/, /download an SVG/],
    ["webp-unavailable", /PNG 或 SVG/, /PNG or SVG/],
    ["write-rejected", /剪贴板权限/, /clipboard permissions/],
    ["unconfirmed-upload", /检查图片是否已经上传/, /before uploading again/],
    [new ExportError("external-reference", "资源错误"), /移除外部引用/, /Remove those references/],
    ["unknown", /检查预览/, /Check the preview/],
  ];
  for (const [reason, zh, en] of cases) {
    setLocaleForTesting("zh_CN");
    assert.match(exportFailureDetail(reason), zh);
    setLocaleForTesting("en_US");
    assert.match(exportFailureDetail(reason), en);
  }
});

test("unrecognized errors keep bounded single-line details and never look up inherited keys", () => {
  assert.equal(exportFailureDetail("HTTP 413"), "HTTP 413");
  assert.equal(exportFailureDetail(new Error("Disk\nfull")), "Disk full");
  assert.equal(exportFailureDetail("constructor"), "constructor");
  assert.equal(exportFailureDetail("x".repeat(1000)).length, 200);
  assert.equal(exportFailureDetail(undefined), exportFailureDetail("export-failed"));
});
