import assert from "node:assert/strict";
import test from "node:test";
import {
  assetSourceLabel,
  buildAssetSettingsItems,
  createAssetSettingsStore,
  defaultAssetSettings,
  parseAssetSettings,
} from "../../src/features/settings/asset-settings.ts";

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

const findSelect = (items) => {
  let found = null;
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (node.getAttribute?.("data-asset-setting") === "source") found = node;
    for (const child of node.children ?? []) visit(child);
  };
  for (const item of items) visit(item.element);
  return found;
};

const statusText = (items) => {
  let text = "";
  const visit = (node) => {
    if (!node || typeof node !== "object") return;
    if (node.getAttribute?.("data-asset-settings-status") === "1") text = node.textContent;
    for (const child of node.children ?? []) visit(child);
  };
  for (const item of items) visit(item.element);
  return text;
};

test("asset source defaults to direct and rejects unknown values", () => {
  assert.deepEqual(defaultAssetSettings, { source: "direct" });
  assert.deepEqual(parseAssetSettings(undefined), { source: "direct" });
  assert.deepEqual(parseAssetSettings({ source: "direct" }), { source: "direct" });
  assert.deepEqual(parseAssetSettings({ source: "jsdelivr" }), { source: "jsdelivr" });
  const warnings = [];
  assert.deepEqual(parseAssetSettings({ source: "github" }, (message) => warnings.push(message)), { source: "direct" });
  assert.equal(warnings.length, 1);
});

test("asset store serialises writes and only commits confirmed values", async () => {
  const writes = [];
  const store = createAssetSettingsStore(defaultAssetSettings, async (patch) => { writes.push(patch); });
  const first = store.update({ source: "jsdelivr" });
  const second = store.update({ source: "direct" });
  await Promise.all([first, second]);
  assert.deepEqual(writes, [{ assets: { source: "jsdelivr" } }, { assets: { source: "direct" } }]);
  assert.deepEqual(store.get(), { source: "direct" });

  const failing = createAssetSettingsStore(defaultAssetSettings, async () => {
    throw new Error("host refused");
  });
  const failed = await failing.update({ source: "jsdelivr" });
  assert.equal(failed.ok, false);
  assert.deepEqual(failing.get(), { source: "direct" });
});

test("asset panel explains reload and the experimental CDN status", async () => {
  const { createElement } = createFakeDocument();
  const store = createAssetSettingsStore(defaultAssetSettings, async () => {});
  const items = buildAssetSettingsItems({ createElement }, store, { cdnVerified: false });
  assert.equal(items.length, 1);
  assert.match(items[0].description, /重新加载/);
  assert.match(items[0].description, /实验/);
  assert.match(assetSourceLabel("jsdelivr"), /jsDelivr/);
  const select = findSelect(items);
  assert.equal(select.value, "direct");

  select.value = "jsdelivr";
  select.fire("change");
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.match(statusText(items), /重新加载/);
  assert.match(statusText(items), /尚未在真实思源笔记验证/);
  assert.deepEqual(store.get(), { source: "jsdelivr" });
});
