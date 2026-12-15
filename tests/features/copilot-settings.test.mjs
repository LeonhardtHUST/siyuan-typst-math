import assert from "node:assert/strict";
import test from "node:test";
import { createSettingsTools } from "../../src/features/copilot/settings.ts";

function storage(initial) {
  const state = { text: initial, writes: 0, modes: [] };
  const host = {
    modeChanged: mode => state.modes.push(mode),
    readSettings: async () => state.text,
    writeSettings: async text => { state.writes++; state.text = text; },
  };
  const run = createSettingsTools(host);
  return { host, state, settings: (args = {}) => run("formula_settings", args) };
}

test("settings expose only named preferences and merge deeply without changing unrelated configuration", async () => {
  const original = { editor: { size: 20 }, private: "not for the model", assets: { future: 1 },
    usage: { infinity: "infinity", nabla: "gradient", future: "keep" } };
  const { state, settings } = storage(JSON.stringify(original));
  const current = await settings();
  assert.deepEqual(current.current, { mode: "katex-first", lightMath: "off", assetSource: "direct",
    usage: { infinity: "infinity", nabla: "gradient" } });
  assert.ok(!JSON.stringify(current).includes("not for the model"));
  const patch = { mode: "typst-first", assetSource: "jsdelivr", lightMath: "on", usage: { infinity: "oo" } };
  const preview = await settings(patch);
  assert.equal(preview.next.usage.nabla, "gradient");
  assert.equal(preview.applied, false);
  assert.equal(state.writes, 0);
  const result = await settings({ ...patch, revision: preview.revision, apply: true });
  assert.equal(result.applied, true);
  assert.equal(result.reloadRequired, true);
  assert.deepEqual(JSON.parse(state.text), { ...original, mode: "typst-first", lightMath: "on",
    assets: { source: "jsdelivr", future: 1 }, usage: { infinity: "oo", nabla: "gradient", future: "keep" } });
  assert.equal(result.revision, (await settings()).revision);
  const cleared = await settings({ usage: { infinity: "" }, revision: result.revision, apply: true });
  assert.deepEqual(cleared.next.usage, { nabla: "gradient" });
  assert.equal((await settings({ ...patch, apply: true, revision: preview.revision })).error, "stale");
  assert.equal(state.writes, 2);
  assert.deepEqual(state.modes, ["typst-first"]);
});

test("settings refuse unsupported fields, corrupted data, byte overflow, stale edits and uncertain writes", async () => {
  const { state, host, settings } = storage(null);
  for (const args of [{ path: "anything" }, { mode: "other" }, { usage: { "future": "x" } },
    { usage: { infinity: "custom" } }, { assetSource: "other" }, { lightMath: true }, { apply: true }]) {
    assert.equal((await settings(args)).error, "invalid-arguments");
  }
  const args = { mode: "typst-first", apply: true };
  assert.equal((await settings(args)).error, "stale");
  const initial = await settings();
  let reads = 0;
  host.readSettings = async () => ++reads > 1 ? "{}" : null;
  assert.equal((await settings({ ...args, revision: initial.revision })).error, "stale");
  host.readSettings = async () => state.text;
  state.text = "[]";
  assert.equal((await settings()).error, "invalid-settings");
  state.text = JSON.stringify({ usage: null });
  assert.equal((await settings({ usage: { infinity: "oo" } })).error, "invalid-settings");
  state.text = JSON.stringify({ unrelated: "字".repeat(23000) });
  assert.equal((await settings()).error, "over-budget");
  state.text = null;
  assert.equal(state.writes, 0);
  host.writeSettings = async () => { state.text = "{}"; };
  assert.equal((await settings({ ...args, revision: initial.revision })).error, "unconfirmed");
  assert.deepEqual(state.modes, []);
  host.writeSettings = async () => { throw new Error("private note data"); };
  assert.deepEqual(await settings({ ...args, revision: (await settings()).revision }), { ok: false, error: "unconfirmed" });
});

const documentId = "20261214104000-abcdefg";
const blockId = "20261214104000-hijklmn";
function workspace() {
  const block = { ID: blockId, Type: "NodeMathBlock", Properties: { name: "preserve" },
    Children: [{ Type: "NodeMathBlockContent", Data: "x+1" }] };
  const tree = { ID: documentId, Type: "NodeDocument", Properties: { "custom-katexmath": "1", extra: "keep" },
    Children: [{ Type: "NodeHTMLBlock", Data: "<!-- typst-math -->" }, block] };
  const writes = [];
  const host = {
    tree: async () => tree, root: async () => documentId,
    settings: async () => ({ globalMode: "katex-first", typstPreferences: {} }),
    async post(path, { id, attrs }) {
      const owner = id === blockId ? block : tree;
      if (path === "/api/attr/getBlockAttrs") return owner.Properties;
      if (path !== "/api/attr/setBlockAttrs") throw new Error("unexpected request");
      writes.push({ id, attrs });
      for (const [key, value] of Object.entries(attrs)) {
        if (value === null) delete owner.Properties[key];
        else owner.Properties[key] = value;
      }
    },
  };
  const run = createSettingsTools(host);
  return { block, tree, writes, host, mode: args => run("formula_mode", args) };
}

test("mode changes keep labels and source intact, including explicit wrappers and legacy markers", async () => {
  const { block, tree, mode, writes } = workspace();
  const doc = await mode({ documentId, mode: "follow" });
  assert.equal(doc.current.engine, "katex");
  assert.equal(doc.next.reason, "doc-marker");
  assert.equal(doc.next.engine, "typst");
  assert.equal(writes.length, 0);
  const released = await mode({ documentId, mode: "follow", revision: doc.revision, apply: true });
  assert.equal(released.applied, true);
  assert.deepEqual(tree.Properties, { extra: "keep" });
  const preview = await mode({ blockId, mode: "katex" });
  assert.equal(preview.current.engine, "typst");
  assert.equal(preview.next.engine, "katex");
  assert.equal((await mode({ blockId, mode: "katex", apply: true, revision: preview.revision })).applied, true);
  assert.deepEqual(block.Properties, { name: "preserve", "custom-katexmath": "1" });
  assert.equal(block.Children[0].Data, "x+1");
  block.Children[0].Data = "\\t{x+1}";
  const wrapped = await mode({ documentId, blockId });
  assert.equal(wrapped.current.mode, "katex");
  assert.equal(wrapped.current.engine, "typst");
  assert.equal(wrapped.current.reason, "t-prefix");
  assert.equal(writes.length, 2);
});

test("mode writes recheck the target, reject stale revisions, and never modify a non-math block", async () => {
  const { mode, block, host, writes } = workspace();
  assert.equal((await mode({})).error, "invalid-arguments");
  assert.equal((await mode({ blockId: documentId })).error, "block-only");
  const { revision } = await mode({ blockId });
  const change = { blockId, mode: "typst", revision, apply: true };
  assert.equal((await mode({ ...change, mode: "bad" })).error, "invalid-arguments");
  block.Children[0].Data = "x+2";
  assert.equal((await mode(change)).error, "stale");
  block.Children[0].Data = "x+1";
  host.root = async () => "20261214104000-zzzzzzz";
  assert.equal((await mode({ ...change, documentId })).error, "stale");
  assert.equal(writes.length, 0);
});

test("settings serialize confirmed writes and release the lock after the first request", async () => {
  const { settings, host, state } = storage(null);
  const { revision } = await settings();
  let release;
  const wait = new Promise(resolve => { release = resolve; });
  host.writeSettings = async text => { await wait; state.text = text; };
  const args = { lightMath: "on", apply: true, revision };
  const first = settings(args);
  assert.equal((await settings(args)).error, "busy");
  release();
  const verified = await first;
  assert.equal(verified.applied, true);
  assert.equal((await settings({ ...args, revision: verified.revision })).applied, true);
});

test("mode preserves a conflicting override unless explicitly repaired and detects a rejected host write", async () => {
  const { mode, host, block } = workspace();
  block.Properties["custom-typstmath"] = "1";
  block.Properties["custom-katexmath"] = "1";
  const current = await mode({ blockId });
  assert.equal(current.current.conflict, true);
  assert.equal(current.current.engine, "katex");
  const post = host.post;
  host.post = async (path, body) => path === "/api/attr/setBlockAttrs" ? null : post(path, body);
  assert.deepEqual(await mode({ blockId, mode: "typst", apply: true, revision: current.revision }),
    { ok: false, error: "unconfirmed" });
  host.post = post;
  assert.equal((await mode({ blockId, mode: "typst", apply: true, revision: current.revision })).applied, true);
  assert.deepEqual(block.Properties, { name: "preserve", "custom-typstmath": "1" });
});
