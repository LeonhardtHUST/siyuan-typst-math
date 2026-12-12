import assert from "node:assert/strict";
import test from "node:test";
import { inspectInlineRestore, restoreCheckpoint, validateRestoreTarget } from "../../src/features/formula-history/restore.ts";

const blockCheckpoint = (overrides = {}) => ({
  id: "cp-1",
  capturedAt: 1,
  docId: "doc",
  blockId: "blk",
  display: "block",
  slot: null,
  source: "\\t{a + b}",
  mode: "typst",
  context: { title: "", headingPath: "", before: "", after: "", blockText: "" },
  ...overrides,
});

const inlineCheckpoint = (overrides = {}) => ({
  ...blockCheckpoint(),
  display: "inline",
  slot: 1,
  context: { ...blockCheckpoint().context, inlineSiblings: JSON.stringify(["\\t{a}", "\\t{d}"]) },
  source: "\\t{c}",
  ...overrides,
});

const memoryMarkdown = (initial) => {
  const state = new Map(Object.entries(initial));
  const writes = [];
  return {
    writes,
    state,
    readMarkdown: async (id) => {
      if (!state.has(id)) throw new Error("not found");
      return state.get(id);
    },
    writeMarkdown: async (id, markdown) => {
      writes.push([id, markdown]);
      state.set(id, markdown);
    },
  };
};

test("block checkpoints restore only the formula content and read back exactly", async () => {
  const deps = memoryMarkdown({ blk: "$$\n\\t{old}\n$$" });
  const result = await restoreCheckpoint(blockCheckpoint(), { markdown: deps });
  assert.equal(result.ok, true);
  assert.equal(result.previousSource, "\\t{old}");
  assert.equal(result.restoredSource, "\\t{a + b}");
  assert.deepEqual(deps.writes, [["blk", "$$\n\\t{a + b}\n$$"]]);
  assert.equal(deps.state.get("blk"), "$$\n\\t{a + b}\n$$");
});

test("inline checkpoints locate the exact slot and keep sibling formulas untouched", async () => {
  const deps = memoryMarkdown({ parent: "前文 $\\t{a}$ 中间 $\\t{old}$ 后文 $\\t{d}$" });
  const result = await restoreCheckpoint(inlineCheckpoint({ blockId: "parent" }), { markdown: deps });
  assert.equal(result.ok, true);
  assert.equal(result.previousSource, "\\t{old}");
  assert.equal(deps.state.get("parent"), "前文 $\\t{a}$ 中间 $\\t{c}$ 后文 $\\t{d}$");
});

test("block restore preserves the block IAL (engine override, numbering attributes)", async () => {
  const deps = memoryMarkdown({ blk: "$$\n\\t{old}\n$$\n{: id=\"blk\" custom-typstmath=\"1\"}" });
  const result = await restoreCheckpoint(blockCheckpoint(), { markdown: deps });
  assert.equal(result.ok, true);
  assert.equal(deps.state.get("blk"), "$$\n\\t{a + b}\n$$\n{: id=\"blk\" custom-typstmath=\"1\"}");
});

test("block restore refuses missing blocks and non-math blocks without writing", async () => {
  const missing = memoryMarkdown({});
  assert.deepEqual(await restoreCheckpoint(blockCheckpoint(), { markdown: missing }), {
    ok: false, reason: "block-missing", detail: "not found",
  });
  assert.equal(missing.writes.length, 0);

  const notMath = memoryMarkdown({ blk: "plain paragraph" });
  assert.equal((await restoreCheckpoint(blockCheckpoint(), { markdown: notMath })).reason, "not-math-block");
  assert.equal(notMath.writes.length, 0);
});

test("inline restore refuses a missing slot and a slot-count change", async () => {
  const missing = memoryMarkdown({ parent: "只有一条 $\\t{a}$" });
  assert.equal((await restoreCheckpoint(inlineCheckpoint({ blockId: "parent", slot: 3 }), { markdown: missing })).reason, "slot-missing");
  assert.equal(missing.writes.length, 0);

  const shifting = {
    ...memoryMarkdown({ parent: "a $\\t{old}$ b" }),
    writeMarkdown: async (id, markdown) => {
      shifting.state.set(id, `${markdown} $\\t{extra}$`);
    },
    readMarkdown: async (id) => shifting.state.get(id),
  };
  shifting.state = new Map([["parent", "a $\\t{old}$ b"]]);
  const result = await restoreCheckpoint(inlineCheckpoint({ blockId: "parent", slot: 0, context: { ...blockCheckpoint().context, inlineSiblings: "[]" } }), { markdown: shifting });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "slot-count-changed");
});

test("readback mismatch is reported, never silently accepted", async () => {
  const deps = {
    ...memoryMarkdown({ blk: "$$\n\\t{old}\n$$" }),
    writeMarkdown: async () => { /* host acknowledges but persists something else */ },
  };
  const result = await restoreCheckpoint(blockCheckpoint(), { markdown: deps });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "readback-mismatch");
});

test("invalid and unsupported checkpoint sources are rejected up front", () => {
  assert.equal(validateRestoreTarget(blockCheckpoint({ source: "  " })), "invalid-checkpoint");
  assert.equal(validateRestoreTarget(blockCheckpoint({ source: "a\rb" })), "source-unsupported");
  assert.equal(validateRestoreTarget(blockCheckpoint({ source: "a $$ b" })), "source-unsupported");
  assert.equal(validateRestoreTarget(blockCheckpoint({ slot: 0 })), "invalid-checkpoint");
  assert.equal(validateRestoreTarget(inlineCheckpoint({ slot: null })), "invalid-checkpoint");
  assert.equal(validateRestoreTarget(inlineCheckpoint({ source: "a\nb" })), "source-unsupported");
  assert.equal(validateRestoreTarget(blockCheckpoint()), null);
  assert.equal(validateRestoreTarget(inlineCheckpoint()), null);
});

test("write failure is surfaced with its detail and does not fake success", async () => {
  const deps = {
    ...memoryMarkdown({ blk: "$$\n\\t{old}\n$$" }),
    writeMarkdown: async () => { throw new Error("kernel readonly"); },
  };
  const result = await restoreCheckpoint(blockCheckpoint(), { markdown: deps });
  assert.equal(result.ok, false);
  assert.equal(result.reason, "write-failed");
  assert.match(result.detail, /readonly/);
});

test("inline restoration refuses legacy, ambiguous, inserted, removed or reordered slots before writing", async () => {
  const context = { ...blockCheckpoint().context, inlineSiblings: JSON.stringify(["a", "d"]) };
  const current = inlineCheckpoint({ source: "b", context });
  for (const [cp, before] of [
    [inlineCheckpoint({ context: blockCheckpoint().context }), "$a$ $b_new$ $d$"],
    [current, "$z$ $a$ $b_new$ $d$"],
    [current, "$b_new$ $d$"],
    [current, "$d$ $b_new$ $a$"],
    [current, "$b_new$ $a$ $d$"],
    [current, "$a$ $a$ $d$"],
    [inlineCheckpoint({ source: "a", context }), "$a$ $b_new$ $d$"],
  ]) {
    const markdown = memoryMarkdown({ blk: before });
    assert.equal((await inspectInlineRestore(cp, { markdown })).reason, "slot-unverified");
    assert.equal((await restoreCheckpoint(cp, { markdown })).reason, "slot-unverified");
    assert.deepEqual(markdown.writes, []);
  }
});

test("inline restoration rechecks the preview and detects sibling changes on readback", async () => {
  const cp = inlineCheckpoint({ source: "b", context: { ...blockCheckpoint().context, inlineSiblings: '["a"]' } });
  const markdown = memoryMarkdown({ blk: "$a$ $b_new$" });
  const preview = await inspectInlineRestore(cp, { markdown });
  assert.equal(preview.previousSource, "b_new");
  markdown.state.set("blk", "$a$ $user_edit$");
  assert.equal((await restoreCheckpoint(cp, { markdown }, preview.before)).reason, "slot-unverified");
  assert.deepEqual(markdown.writes, []);
  markdown.state.set("blk", preview.before);
  markdown.writeMarkdown = async (id, text) => markdown.state.set(id, text.replace("$a$", "$c$"));
  assert.equal((await restoreCheckpoint(cp, { markdown }, preview.before)).reason, "readback-mismatch");
});
