import test from "node:test";
import assert from "node:assert/strict";
import { createFormula } from "../../src/features/copilot/create.ts";
import { createSyntaxChecker } from "../../src/features/copilot/syntax.ts";

const documentId = "20261219000000-abcdefg";
const blockId = "20261219000001-abcdefg";
const input = { documentId, source: "\\t{sqrt(x)}", engine: "typst" };

function fixture() {
  const tree = { ID: documentId, Type: "NodeDocument", Children: [] };
  const state = { sent: 0, calls: 0, globalMode: "katex-first", reads: 0, tree };
  const host = {
    settings: async () => ({ globalMode: state.globalMode }),
    tree: async () => {
      if (++state.reads === state.changeAt) tree.Properties = { updated: "changed" };
      return structuredClone(tree);
    },
    post: async (path, body) => {
      state.calls++;
      state.path = path;
      state.body = body;
      if (state.offline) throw Error("private host details");
      tree.Children.push({ Type: "NodeMathBlock", ID: blockId,
        Children: [{ Type: "NodeMathBlockContent", Data: state.saved ?? body.data.slice(3, -3) }] });
      return [{ doOperations: [{ id: blockId }] }];
    },
  };
  const check = createSyntaxChecker();
  state.call = args => createFormula({ ...input, ...args }, host, state.globalMode, () => state.sent++, check);
  return state;
}

test("create previews the checked block, confirms the appended source and rejects replay", async () => {
  const state = fixture();
  const preview = await state.call({});
  assert.equal(preview.applied, false);
  assert.equal(preview.syntax.status, "clean");
  assert.equal(preview.markdown, "$$\n" + input.source + "\n$$");
  assert.equal(state.calls, 0);
  const apply = { revision: preview.revision, apply: true };
  const saved = await state.call(apply);
  assert.equal(saved.applied, true);
  assert.equal(saved.blockId, blockId);
  assert.equal(saved.syntax.status, "clean");
  assert.equal(saved.syntax.cached, true);
  assert.equal(state.path, "/api/block/appendBlock");
  assert.deepEqual(state.body, { dataType: "markdown", data: preview.markdown, parentID: documentId });
  assert.equal((await state.call(apply)).error, "stale");
  assert.equal(state.calls, 1);
});

test("create checks drafts before writing and refuses ambiguous block boundaries or an engine mismatch", async () => {
  const state = fixture();
  const args = { source: "x^{", engine: "katex" };
  const preview = await state.call(args);
  assert.equal(preview.syntax.status, "error");
  const failure = await state.call({ ...args, revision: preview.revision, apply: true });
  assert.equal(failure.error, "syntax-error");
  assert.deepEqual(failure.syntax.issues, preview.syntax.issues);
  for (const source of ["x\n$$\nextra", "x\n{: id=\"x\"}", "x &amp; y"]) {
    assert.equal((await state.call({ source, engine: "katex" })).error, "invalid-replacement");
  }
  assert.equal((await state.call({ source: "x" })).error, "language-mismatch");
  assert.equal((await state.call({ engine: "katex" })).error, "language-mismatch");
  assert.equal(state.sent, 0);
});

test("create binds previews to source, settings and the document through the final recheck", async () => {
  const state = fixture();
  const { revision } = await state.call({});
  const apply = { revision, apply: true };
  assert.equal((await state.call({ ...apply, source: "\\t{y}" })).error, "stale");
  state.globalMode = "typst-first";
  assert.equal((await state.call(apply)).error, "stale");
  state.globalMode = "katex-first";
  state.changeAt = state.reads + 2;
  assert.equal((await state.call(apply)).error, "stale");
  assert.equal(state.sent, 0);
});

test("create consumes an uncertain append and reports failed readback without disclosing host errors", async () => {
  for (const mode of [{ offline: true }, { saved: "different" }]) {
    const state = Object.assign(fixture(), mode);
    const { revision } = await state.call({});
    const apply = { revision, apply: true };
    const result = await state.call(apply);
    assert.equal(result.error, "unconfirmed");
    assert.equal(result.syntax.status, "clean");
    assert.doesNotMatch(JSON.stringify(result), /private host details/);
    assert.equal((await state.call(apply)).error, "stale");
    assert.equal(state.calls, 1);
  }
});

test("concurrent first previews keep both one-use revisions until the document changes", async () => {
  const state = fixture();
  state.offline = true;
  const drafts = [{}, { source: "x+1", engine: "katex" }];
  const previews = await Promise.all(drafts.map(args => state.call(args)));
  for (const [index, { revision }] of previews.entries()) {
    const args = { ...drafts[index], revision, apply: true };
    assert.equal((await state.call(args)).error, "unconfirmed");
    assert.equal((await state.call(args)).error, "stale");
  }
  assert.equal(state.calls, 2);
});
