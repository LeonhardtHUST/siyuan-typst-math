import assert from "node:assert/strict";
import test from "node:test";
import {
  describeDocumentMode,
  isAttributeEnabled,
  documentModeAttributes,
  documentModeMenuItems,
  readBlockOverride,
  planBlockOverrideUpdate,
  blockOverrideMenuItems,
  planDocumentModeUpdate,
  readDocumentMode,
} from "../../src/features/document-mode/mode.ts";

test("读取三态：两个属性都不写 → 跟随全局", () => {
  assert.deepEqual(readDocumentMode({}), { mode: "follow", conflict: false });
  assert.deepEqual(readDocumentMode({ "custom-typstmath": "" }), { mode: "follow", conflict: false });
  assert.deepEqual(readDocumentMode({ "custom-katexmath": "0" }), { mode: "follow", conflict: false });
});

test("读取三态：单属性生效", () => {
  assert.deepEqual(readDocumentMode({ "custom-typstmath": "1" }), { mode: "typst", conflict: false });
  assert.deepEqual(readDocumentMode({ "custom-katexmath": "1" }), { mode: "katex", conflict: false });
});

test("读取三态：两个属性同时为真 → 报冲突，运行时按 KaTeX（先判 katex）", () => {
  const state = readDocumentMode({ "custom-typstmath": "1", "custom-katexmath": "1" });
  assert.deepEqual(state, { mode: "katex", conflict: true }, "必须与运行时读取顺序一致");
  assert.match(describeDocumentMode(state), /同时设置了/);
  // 冲突时三个菜单项都不应被视为已勾选，避免用户误以为状态正常
  assert.deepEqual(documentModeMenuItems(state).map((item) => item.checked), [false, false, false]);
});

test("切换跟随全局 → Typst：写 typst 属性，无需移除", () => {
  const update = planDocumentModeUpdate(readDocumentMode({}), "typst");
  assert.deepEqual(update, { set: ["custom-typstmath"], remove: [] });
});

test("切换 Typst → KaTeX：先移除 typst 再写 katex（保证互斥）", () => {
  const update = planDocumentModeUpdate(readDocumentMode({ "custom-typstmath": "1" }), "katex");
  assert.deepEqual(update, { set: ["custom-katexmath"], remove: ["custom-typstmath"] });
});

test("切换 KaTeX → 跟随：只移除 katex，不写任何属性", () => {
  const update = planDocumentModeUpdate(readDocumentMode({ "custom-katexmath": "1" }), "follow");
  assert.deepEqual(update, { set: [], remove: ["custom-katexmath"] });
});

test("幂等：目标与当前相同 → 空更新", () => {
  for (const [attrs, target] of [
    [{}, "follow"],
    [{ "custom-typstmath": "1" }, "typst"],
    [{ "custom-katexmath": "1" }, "katex"],
  ]) {
    assert.deepEqual(planDocumentModeUpdate(readDocumentMode(attrs), target), { set: [], remove: [] });
  }
});

test("冲突态下选择任一档位都会清理另一个属性", () => {
  const conflict = readDocumentMode({ "custom-typstmath": "1", "custom-katexmath": "1" });
  const toTypst = planDocumentModeUpdate(conflict, "typst");
  assert.deepEqual(toTypst, { set: ["custom-typstmath"], remove: ["custom-katexmath"] });
  const toFollow = planDocumentModeUpdate(conflict, "follow");
  assert.deepEqual(toFollow, { set: [], remove: ["custom-typstmath", "custom-katexmath"] });
});

test("非法目标档位直接抛错", () => {
  assert.throws(() => planDocumentModeUpdate(readDocumentMode({}), "typst!"), /unknown document mode/);
});

test("菜单项三态互斥勾选", () => {
  assert.deepEqual(
    documentModeMenuItems(readDocumentMode({})).map((item) => item.checked),
    [true, false, false],
  );
  assert.deepEqual(
    documentModeMenuItems(readDocumentMode({ "custom-katexmath": "1" })).map((item) => item.checked),
    [false, false, true],
  );
  assert.deepEqual(documentModeMenuItems(readDocumentMode({})).map((item) => item.id), ["follow", "typst", "katex"]);
});

test("属性名是既有契约，不能漂移", () => {
  assert.equal(documentModeAttributes.typst, "custom-typstmath");
  assert.equal(documentModeAttributes.katex, "custom-katexmath");
});

test("历史取值写法：开启/关闭两组的判定与运行时共用同一实现", () => {
  for (const on of ["1", "true", "TRUE", "yes", "on", "enabled", " 1 "]) {
    assert.equal(isAttributeEnabled(on), true, `${on} 应算开启`);
  }
  for (const off of [null, undefined, "", "0", "false", "FALSE", "no", "off", "disabled"]) {
    assert.equal(isAttributeEnabled(off), false, `${String(off)} 应算关闭`);
  }
});

test("旧写法也能读成对应档位（yes / true / on）", () => {
  assert.equal(readDocumentMode({ "custom-typstmath": "true" }).mode, "typst");
  assert.equal(readDocumentMode({ "custom-typstmath": "yes" }).mode, "typst");
  assert.equal(readDocumentMode({ "custom-katexmath": "on" }).mode, "katex");
  assert.equal(readDocumentMode({ "custom-typstmath": "no" }).mode, "follow", "no 应视为关闭");
  assert.equal(readDocumentMode({ "custom-katexmath": "off" }).mode, "follow");
});

test("块级覆盖：读取优先级与互斥更新（ADR 方案 B）", () => {
  // 读取
  assert.deepEqual(readBlockOverride({}), { override: null, conflict: false });
  assert.deepEqual(readBlockOverride({ "custom-katexmath": "1" }), { override: "katex", conflict: false });
  assert.deepEqual(readBlockOverride({ "custom-typstmath": "yes" }), { override: "typst", conflict: false });
  assert.deepEqual(readBlockOverride({ "custom-typstmath": "1", "custom-katexmath": "1" }), { override: "katex", conflict: true });

  // 幂等
  assert.deepEqual(planBlockOverrideUpdate({ override: null, conflict: false }, "follow"), { set: [], remove: [] });
  assert.deepEqual(planBlockOverrideUpdate({ override: "katex", conflict: false }, "katex"), { set: [], remove: [] });

  // 设置与互斥
  assert.deepEqual(planBlockOverrideUpdate({ override: null, conflict: false }, "katex"), { set: ["custom-katexmath"], remove: [] });
  assert.deepEqual(planBlockOverrideUpdate({ override: "katex", conflict: false }, "typst"), { set: ["custom-typstmath"], remove: ["custom-katexmath"] });
  assert.deepEqual(planBlockOverrideUpdate({ override: "typst", conflict: false }, "follow"), { set: [], remove: ["custom-typstmath"] });
  assert.deepEqual(planBlockOverrideUpdate({ override: "katex", conflict: true }, "follow"), { set: [], remove: ["custom-typstmath", "custom-katexmath"] });

  // 菜单
  assert.deepEqual(blockOverrideMenuItems({ override: null, conflict: false }).map((item) => item.checked), [true, false, false]);
  assert.deepEqual(blockOverrideMenuItems({ override: "typst", conflict: false }).map((item) => item.checked), [false, true, false]);
});
