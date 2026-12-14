import assert from "node:assert/strict";
import test from "node:test";
import { createFormulaService } from "../../src/features/copilot/service.ts";
import { installFormulaExportClient } from "../../src/features/copilot/export-client.ts";

const blockId = "20261214120001-abcdefg";
const documentId = "20261214120000-abcdefg";

test("export respects saved source, engine, number and revision through the final read", async () => {
  const node = { Type: "NodeMathBlockContent", Data: "\\t{x+1}" };
  let uploads = 0;
  const service = createFormulaService({
    root: async () => documentId,
    settings: async () => ({globalMode: "katex-first", typstPreferences: {}}),
    tree: async () => ({ Type: "NodeDocument", ID: documentId, Children: [
      { Type: "NodeMathBlock", ID: blockId, Properties: {"custom-typst-equation-label":"eq:x"}, Children: [node] },
    ] }),
    async exportFile(job, validate) {
      assert.ok(job.equationNumber);
      assert.equal(job.scale, 3);
      assert.equal(await validate(), true);
      if (++uploads === 2) {
        node.Data = "y";
        assert.equal(await validate(), false);
        return {ok:false, error:"stale"};
      }
      return {ok:true, path:"assets/file.png", bytes:123};
    },
  });
  const run = (format, args = {}) => service("formula_export", {blockId, format, ...args});
  assert.equal((await run("source")).text, node.Data);
  assert.equal((await run("markdown")).text, "$$\n" + node.Data + "\n$$");
  assert.equal((await run("mathml")).error, "unsupported-engine");
  for (const extra of [{scale:5}, {background:"url(x)"}, {path:"asset"}, {apply:"true"}]) {
    assert.equal((await run("png", extra)).error, "invalid-arguments");
  }
  const {revision} = await run("png", {includeNumber:true});
  assert.equal(uploads, 0);
  const save = () => run("png", {includeNumber:true, revision, apply:true});
  assert.equal((await save()).markdown, "![formula](assets/file.png)");
  assert.equal((await save()).error, "stale");
  assert.equal((await save()).error, "stale");
  assert.equal(uploads, 2);
  assert.equal((await run("mathml")).engine, "katex");
  assert.equal((await run("svg")).error, "unsupported-engine");
  assert.equal((await service("formula_symbols", {blockId, query:"alpha"})).engine, "katex");
});

test("frontend ignores duplicate claims and blocks uploads on changed revisions and unload", async t => {
  let handler, valid = false, uploads = 0, last;
  const rpc = {
    bind(name, fn) { assert.equal(name,"formulaExport"); handler = fn; },
    unbind(name, fn) { assert.equal(handler, fn); handler = null; },
    call: {
      claimExport: async id => id === "other" ? null : {token:"token",job:{format:"mathml"}},
      validateExport: async () => valid,
      completeExport: async (_id, _token, result) => { last = result; },
    },
  };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    ++uploads;
    assert.equal(url, "/api/asset/upload");
    const file = options.body.get("file[]");
    assert.equal(await file.text(), "<math/>");
    assert.match(file.name, /\.mml$/);
    return Response.json({code:0,data:{succMap:{[file.name]:"assets/file.mml"}}});
  });
  const stop = installFormulaExportClient({kernel:{rpc}}, async () => ({mathml:"<math/>"}));
  await handler("other");
  assert.equal(last, undefined);
  await handler("old");
  assert.equal(last.error, "stale");
  assert.equal(uploads, 0);
  valid = true;
  await handler("current");
  assert.deepEqual(last, {ok:true,path:"assets/file.mml",bytes:7});
  const pending = handler("unload");
  stop();
  await pending;
  assert.equal(handler, null);
  assert.equal(uploads, 1);
});
