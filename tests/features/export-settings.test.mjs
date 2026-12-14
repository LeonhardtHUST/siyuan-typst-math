import assert from "node:assert/strict";
import test from "node:test";
import { t } from "../../src/i18n/index.ts";
import {
  buildExportSettingsItems,
  createExportSettingsStore,
  defaultExportSettings,
  exportSettingsPatch,
  parseExportFormats,
  parseExportSettings,
} from "../../src/features/settings/export-settings.ts";

const createFakeDocument = () => {
  const createElement = (tag) => {
    const element = {
      tagName: String(tag).toUpperCase(),
      attributes: new Map(),
      listeners: [],
      children: [],
      textContent: "",
      value: "",
      checked: false,
      parentNode: null,
      setAttribute(name, value) { this.attributes.set(name, String(value)); },
      getAttribute(name) { return this.attributes.get(name) ?? null; },
      removeAttribute(name) { this.attributes.delete(name); },
      append(...nodes) { for (const node of nodes) { node.parentNode = this; this.children.push(node); } },
      addEventListener(type, listener) { this.listeners.push({ type, listener }); },
      fire(type, event = {}) { for (const entry of this.listeners) if (entry.type === type) entry.listener(event); },
    };
    return element;
  };
  return { createElement };
};

const controls = (items, attribute) => {
  const found = [];
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    const marker = node.getAttribute?.(attribute);
    if (marker) found.push(node);
    for (const child of node.children ?? []) visit(child);
  };
  for (const item of items) visit(item.element);
  return found;
};

test("export defaults to PNG and rejects empty/unknown sets with one warning", () => {
  assert.deepEqual(defaultExportSettings.formats, ["png"]);
  assert.deepEqual(parseExportSettings(undefined).formats, ["png"]);
  assert.deepEqual(parseExportSettings({ formats: [] }).formats, ["png"]);
  assert.deepEqual(parseExportFormats(["webp", "svg", "webp"]), ["svg", "webp"]);
  const warnings = [];
  assert.deepEqual(parseExportFormats(["gif"], (message) => warnings.push(message)), ["png"]);
  assert.equal(warnings.length, 1);
  // Valid-but-partial stays as-is; only an empty result falls back.
  assert.deepEqual(parseExportFormats(["webp"]), ["webp"]);
});

test("export patch only writes the export object", () => {
  const settings = parseExportSettings({ formats: ["svg", "png"] });
  assert.deepEqual(exportSettingsPatch(settings), { export: settings });
});

test("export store commits after the merged write and rolls back on failure", async () => {
  const writes = [];
  const store = createExportSettingsStore(defaultExportSettings, async (patch) => { writes.push(patch); });
  const result = await store.update({ formats: ["svg", "webp"] });
  assert.equal(result.ok, true);
  assert.deepEqual(writes[0], { export: { formats: ["svg", "webp"], copyToClipboard: false, shortcutMode: "menu", preferredFormat: "png", nativeExport: true } });
  assert.deepEqual(store.get().formats, ["svg", "webp"]);

  const failing = createExportSettingsStore(defaultExportSettings, async () => {
    throw new Error("readback mismatch");
  });
  const failed = await failing.update({ formats: ["svg"] });
  assert.equal(failed.ok, false);
  assert.match(failed.reason, /readback mismatch/);
  assert.deepEqual(failing.get().formats, ["png"]);
});

test("each export preference has its own title, explanation, control and status", () => {
  const store = createExportSettingsStore(defaultExportSettings, async () => {});
  const items = buildExportSettingsItems(createFakeDocument(), store);
  const fields = [
    ["data-export-format", "settings.export.title"],
    ["data-export-shortcut-mode", "settings.export.shortcutMode"],
    ["data-export-preferred-format", "settings.export.preferredFormat"],
    ["data-export-copy", "settings.export.copyToClipboard"],
    ["data-export-native", "settings.export.nativeExport"],
  ];
  assert.equal(items.length, fields.length);
  for (const [index, [attribute, titleKey]] of fields.entries()) {
    const row = items[index];
    assert.equal(row.title, t(titleKey));
    assert.ok(row.description && !row.description.startsWith("settings.export."));
    assert.equal(row.element.children[0].getAttribute("aria-label"), row.title);
    assert.ok(controls([row], attribute).length);
    assert.equal(controls([row], "data-export-settings-status").length, 1);
  }
});

test("shortcut mode enables the preferred format and restores both controls on write failure", async () => {
  const store = createExportSettingsStore(defaultExportSettings, async (patch) => {
    if (patch.export.shortcutMode === "menu") throw new Error("not written");
  });
  const items = buildExportSettingsItems(createFakeDocument(), store);
  const [mode] = controls(items, "data-export-shortcut-mode");
  const [preferred] = controls(items, "data-export-preferred-format");
  assert.equal(preferred.disabled, true);
  mode.value = "preferred";
  mode.fire("change");
  assert.equal(preferred.disabled, false);
  await new Promise(setImmediate);
  assert.equal(store.get().shortcutMode, "preferred");
  mode.value = "menu";
  mode.fire("change");
  assert.equal(preferred.disabled, true);
  await new Promise(setImmediate);
  assert.equal(mode.value, "preferred");
  assert.equal(preferred.disabled, false);
  const statuses = controls(items, "data-export-settings-status");
  assert.match(statuses[1].textContent, /not written/);
  assert.equal(statuses[2].textContent, "");
});

test("draft export updates do not claim that settings have been saved", async () => {
  let draft = defaultExportSettings;
  const items = buildExportSettingsItems(createFakeDocument(), {
    get: () => draft,
    update: async patch => {
      draft = { ...draft, ...patch };
      return { ok: true, draft: true, value: draft };
    },
  });
  const [copy] = controls(items, "data-export-copy");
  copy.checked = true;
  copy.fire("change");
  await new Promise(setImmediate);
  assert.equal(draft.copyToClipboard, true);
  assert.ok(controls(items, "data-export-settings-status").every(status => !status.textContent));
});

test("export panel exposes the native export takeover switch", async () => {
  const { createElement } = createFakeDocument();
  const writes = [];
  const store = createExportSettingsStore(defaultExportSettings, async (patch) => { writes.push(patch); });
  const items = buildExportSettingsItems({ createElement }, store);
  const native = controls(items, "data-export-native");
  assert.equal(native.length, 1, "the panel renders exactly one native export control");
  assert.equal(native[0].checked, true, "native export takeover defaults to on");
  assert.equal(native[0].getAttribute("aria-label"), t("settings.export.nativeExport"));

  native[0].checked = false;
  native[0].fire("change");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(writes.length, 1);
  assert.equal(writes[0].export.nativeExport, false);
  assert.equal(store.get().nativeExport, false);

  // 写入失败：复选框回滚到 store 的确认值。
  const failing = createExportSettingsStore(defaultExportSettings, async () => {
    throw new Error("readback mismatch");
  });
  const failItems = buildExportSettingsItems({ createElement }, failing);
  const [failNative] = controls(failItems, "data-export-native");
  failNative.checked = false;
  failNative.fire("change");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(failNative.checked, true);
  assert.equal(failing.get().nativeExport, true);
});

test("export panel keeps at least one format and persists a canonical order", async () => {
  const { createElement } = createFakeDocument();
  const writes = [];
  const store = createExportSettingsStore(defaultExportSettings, async (patch) => { writes.push(patch); });
  const items = buildExportSettingsItems({ createElement }, store);
  const boxes = controls(items, "data-export-format");
  assert.deepEqual(boxes.map((box) => box.getAttribute("data-export-format")), ["svg", "png", "webp"]);
  const [svg, png, webp] = boxes;
  assert.equal(png.checked, true);

  // 取消唯一一项：回滚并给出提示，不写设置。
  png.checked = false;
  png.fire("change");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(png.checked, true);
  assert.equal(writes.length, 0);

  svg.checked = true;
  svg.fire("change");
  webp.checked = true;
  webp.fire("change");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.equal(writes.length, 2);
  assert.deepEqual(writes[1].export.formats, ["svg", "png", "webp"]);
  assert.deepEqual(store.get().formats, ["svg", "png", "webp"]);

  // 取消 PNG（仍有两项）：成功写入，顺序仍为 svg → webp。
  png.checked = false;
  png.fire("change");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(store.get().formats, ["svg", "webp"]);

  // 两项可以缩减到一项，不能取消最后一项。
  webp.checked = false;
  webp.fire("change");
  await new Promise(setImmediate);
  assert.deepEqual(store.get().formats, ["svg"]);
  svg.checked = false;
  svg.fire("change");
  assert.equal(svg.checked, true);
  assert.equal(controls(items, "data-export-settings-status")[0].textContent, t("settings.export.atLeastOne"));
});
