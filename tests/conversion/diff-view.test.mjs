import assert from "node:assert/strict";
import test from "node:test";
import { buildConversionPlan } from "../../src/features/conversion/plan.ts";
import { buildDiffRows, renderDiff } from "../../src/features/conversion/diff-view.ts";
import { t } from "../../src/i18n/index.ts";

/** 极小的 DOM 替身：够用即可，重点验证结构、勾选状态与文案。 */
const createFakeDocument = () => {
  const all = [];
  const createElement = (tag) => {
    const element = {
      tagName: tag.toUpperCase(),
      attributes: new Map(),
      listeners: [],
      children: [],
      textContent: "",
      checked: false,
      setAttribute(name, value) { this.attributes.set(name, String(value)); },
      getAttribute(name) { return this.attributes.get(name) ?? null; },
      append(...nodes) { for (const node of nodes) { this.children.push(node); node.parent = this; } },
      addEventListener(type, listener) { this.listeners.push({ type, listener }); },
      /** 模拟用户点击复选框。 */
      toggle(next) {
        this.checked = next;
        for (const entry of this.listeners) if (entry.type === "change") entry.listener();
      },
      find(predicate, out = []) {
        if (predicate(this)) out.push(this);
        for (const child of this.children) if (typeof child.find === "function") child.find(predicate, out);
        return out;
      },
    };
    all.push(element);
    return element;
  };
  return { document: { createElement }, all };
};

const plan = buildConversionPlan(
  [
    { id: "ok", source: "\\frac{1}{2}" },
    { id: "lossy", source: "\\left( x \\right)" },
    { id: "bad", source: "\\unknowncmd" },
    { id: "same", source: "x" },
  ],
  "latex-to-typst",
);

test("diff 行：状态、可勾选性与默认勾选符合计划语义", () => {
  const rows = buildDiffRows(plan);
  assert.equal(rows.length, 4);
  const byId = new Map(rows.map((row) => [row.id, row]));

  assert.equal(byId.get("ok").selectable, true);
  assert.equal(byId.get("ok").defaultSelected, true);
  assert.deepEqual(byId.get("ok").badges, [t("conversion.badge.convertible")]);
  assert.equal(byId.get("ok").target, "frac(1, 2)");

  assert.equal(byId.get("lossy").selectable, true);
  assert.equal(byId.get("lossy").defaultSelected, false, "不可逆项默认不勾");
  assert.deepEqual(byId.get("lossy").badges, [t("conversion.badge.convertible"), t("conversion.badge.lossy")]);
  assert.ok(byId.get("lossy").notes[0].includes("尺寸"));

  assert.equal(byId.get("bad").selectable, false, "拒绝项不可勾选");
  assert.deepEqual(byId.get("bad").badges, [t("conversion.badge.unsupported")]);
  assert.ok(byId.get("bad").notes[0].startsWith(t("conversion.refusedNote", { reason: "" }).trimEnd()));

  assert.equal(byId.get("same").selectable, false, "无变化项不可勾选");
  assert.deepEqual(byId.get("same").badges, [t("conversion.badge.unchanged")]);
});

test("渲染：结构、右栏文案与拒绝行的『不替换』提示", () => {
  const rows = buildDiffRows(plan);
  const { document } = createFakeDocument();
  const controller = renderDiff(rows, { document });

  assert.equal(controller.element.getAttribute("class"), "typst-conversion-diff");
  const lines = controller.element.children;
  assert.equal(lines.length, 4);

  const okLine = lines.find((line) => line.getAttribute("data-id") === "ok");
  assert.ok(okLine);
  assert.equal(okLine.getAttribute("class").includes("row--converted"), true);
  const checkbox = okLine.children.find((child) => child.getAttribute("type") === "checkbox");
  assert.ok(checkbox, "可转换行必须有复选框");
  assert.equal(checkbox.checked, true);

  const badLine = lines.find((line) => line.getAttribute("data-id") === "bad");
  assert.equal(badLine.getAttribute("class").includes("row--refused"), true);
  assert.equal(badLine.children.some((child) => child.getAttribute("type") === "checkbox"), false, "拒绝行不能有复选框");
  const rightColumn = badLine.find((node) => node.getAttribute("class") === "typst-conversion-diff__target")[0];
  assert.equal(rightColumn.textContent, t("conversion.keptAsIs"));
});

test("勾选交互：defaultSelected 与用户切换都反映到 selectedIds", () => {
  const rows = buildDiffRows(plan);
  const { document } = createFakeDocument();
  const toggles = [];
  const controller = renderDiff(rows, { document, onToggle: (id, selected) => toggles.push([id, selected]) });

  assert.deepEqual(controller.selectedIds(), ["ok"], "默认只勾可逆项");

  const lossyLine = controller.element.children.find((line) => line.getAttribute("data-id") === "lossy");
  const lossyCheckbox = lossyLine.children.find((child) => child.getAttribute("type") === "checkbox");
  lossyCheckbox.toggle(true);
  assert.deepEqual(controller.selectedIds(), ["ok", "lossy"]);
  assert.deepEqual(toggles, [["lossy", true]]);

  const okLine = controller.element.children.find((line) => line.getAttribute("data-id") === "ok");
  okLine.children.find((child) => child.getAttribute("type") === "checkbox").toggle(false);
  assert.deepEqual(controller.selectedIds(), ["lossy"]);
  assert.deepEqual(toggles.at(-1), ["ok", false]);
});

test("渲染不依赖真实浏览器：所有文本都通过 textContent 写入", () => {
  const rows = buildDiffRows(plan);
  const { document } = createFakeDocument();
  const controller = renderDiff(rows, { document });
  // 验证没有使用 innerHTML：替身上没有该属性，若实现用了会抛错；这里再断言文本完整。
  const lossyLine = controller.element.children.find((line) => line.getAttribute("data-id") === "lossy");
  const source = lossyLine.find((node) => node.getAttribute("class") === "typst-conversion-diff__source")[0];
  assert.equal(source.textContent, "\\left( x \\right)");
});
