import assert from "node:assert/strict";
import test from "node:test";
import {
  detectWebpEncoding,
  exportButtonLabel,
  exportMenuItems,
} from "../../src/features/formula-export/export-menu.ts";
import { setLocaleForTesting } from "../../src/i18n/index.ts";

// 测试确定性：无宿主时 t() 默认就是 zh_CN，这里再显式固定一次。
setLocaleForTesting("zh_CN");

test("WebP capability follows encoded data and handles missing or throwing canvases", () => {
  const canvas = toDataURL => ({ createElement: () => ({ toDataURL }) });
  assert.equal(detectWebpEncoding(canvas(() => "data:image/webp;base64,AA==")), true);
  assert.equal(detectWebpEncoding(canvas(() => "data:image/png;base64,AA==")), false);
  assert.equal(detectWebpEncoding({}), false);
  assert.equal(detectWebpEncoding(canvas(() => { throw Error("encoding unavailable"); })), false);
});

test("exportButtonLabel / exportMenuItems 纯函数约定", () => {
  assert.equal(exportButtonLabel(["png"]), "导出为 PNG");
  assert.equal(exportButtonLabel(["webp"]), "导出为 WebP");
  assert.equal(exportButtonLabel(["svg", "png"]), "导出");
  assert.equal(exportButtonLabel([]), "导出");

  const items = exportMenuItems(["webp", "png", "svg", "png"], { webpSupported: false });
  assert.deepEqual(items.map((item) => item.format), ["svg", "png", "webp"], "固定顺序并去重");
  assert.deepEqual(items.map((item) => item.label), ["导出为 SVG", "导出为 PNG", "导出为 WebP"]);
  assert.deepEqual(items.map((item) => item.disabled), [false, false, true]);
  assert.equal(items[2].description, "当前环境不支持 WebP 导出");
  assert.equal(items[0].description, undefined);

  const enabled = exportMenuItems(["webp"], { webpSupported: true });
  assert.equal(enabled[0].disabled, false);
  assert.equal(enabled[0].description, undefined);
});
