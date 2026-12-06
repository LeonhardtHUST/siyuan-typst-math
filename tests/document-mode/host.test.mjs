import assert from "node:assert/strict";
import test from "node:test";
import { createDocumentModeHost } from "../../src/features/document-mode/host.ts";

/** 内存内核：attrs 以 id → { name: value } 存储；remove 语义由 null 表达。 */
const createKernel = (initial = {}) => {
  const store = new Map(Object.entries(initial).map(([id, attrs]) => [id, { ...attrs }]));
  const calls = [];
  const post = async (path, body) => {
    calls.push([path, body]);
    if (path === "/api/attr/getBlockAttrs") {
      const attrs = store.get(body.id);
      if (attrs === undefined) return { code: -1, msg: "block not found" };
      return { code: 0, data: { attrs: { ...attrs } } };
    }
    if (path === "/api/attr/setBlockAttrs") {
      const attrs = store.get(body.id) ?? {};
      for (const [name, value] of Object.entries(body.attrs)) {
        if (value === null) delete attrs[name];
        else attrs[name] = value;
      }
      store.set(body.id, attrs);
      return { code: 0 };
    }
    return { code: -1, msg: `unexpected ${path}` };
  };
  return { store, calls, host: createDocumentModeHost(post) };
};

test("读取：无属性 → 跟随全局", async () => {
  const { host } = createKernel({ doc1: {} });
  assert.deepEqual(await host.readMode("doc1"), { mode: "follow", conflict: false });
});

test("a successful but malformed attribute read is not a follow state and cannot authorize a write", async () => {
  for (const data of [null,undefined,[],{attrs:null},{attrs:[]},{ "custom-katexmath":1 },{attrs:{"custom-typstmath":false}}]) {
    const calls=[];
    const host=createDocumentModeHost(async path=>{ calls.push(path);return {code:0,data}; });
    await assert.rejects(host.applyMode("doc1","katex"),/invalid (?:policy )?attribute/);
    assert.deepEqual(calls,["/api/attr/getBlockAttrs"]);
  }
});

test("读取：块不存在 → 抛错而不是当作跟随", async () => {
  const { host } = createKernel({});
  await assert.rejects(() => host.readMode("missing"), /getBlockAttrs failed/);
});

test("写入 Typst：设属性、写后读回一致", async () => {
  const { host, store } = createKernel({ doc1: {} });
  const after = await host.applyMode("doc1", "typst");
  assert.deepEqual(after, { mode: "typst", conflict: false });
  assert.equal(store.get("doc1")["custom-typstmath"], "1");
  assert.equal(store.get("doc1")["custom-katexmath"], undefined);
});

test("Typst → KaTeX：对立属性被删除，不会同时存在", async () => {
  const { host, store, calls } = createKernel({ doc1: { "custom-typstmath": "1" } });
  const after = await host.applyMode("doc1", "katex");
  assert.deepEqual(after, { mode: "katex", conflict: false });
  assert.equal(store.get("doc1")["custom-typstmath"], undefined, "对立属性必须被移除");
  assert.equal(store.get("doc1")["custom-katexmath"], "1");
  const write = calls.find(([path]) => path === "/api/attr/setBlockAttrs");
  assert.deepEqual(write[1].attrs, { "custom-typstmath": null, "custom-katexmath": "1" }, "一次写入里同时清与设");
});

test("切回跟随全局：两个属性都被移除", async () => {
  const { host, store } = createKernel({ doc1: { "custom-katexmath": "1" } });
  const after = await host.applyMode("doc1", "follow");
  assert.deepEqual(after, { mode: "follow", conflict: false });
  assert.deepEqual(store.get("doc1"), {});
});

test("幂等：已是目标档位时不产生写调用", async () => {
  const { host, calls } = createKernel({ doc1: { "custom-typstmath": "1" } });
  await host.applyMode("doc1", "typst");
  assert.equal(calls.filter(([path]) => path === "/api/attr/setBlockAttrs").length, 0);
});

test("冲突态（两属性并存）→ 切任一档位都会清理", async () => {
  const { host, store } = createKernel({ doc1: { "custom-typstmath": "1", "custom-katexmath": "1" } });
  const after = await host.applyMode("doc1", "katex");
  assert.deepEqual(after, { mode: "katex", conflict: false });
  assert.equal(store.get("doc1")["custom-typstmath"], undefined);
});

test("宿主不支持 null 删除时：写后读回校验失败并抛错（不静默）", async () => {
  const store = new Map([["doc1", { "custom-typstmath": "1" }]]);
  const post = async (path, body) => {
    if (path === "/api/attr/getBlockAttrs") return { code: 0, data: { attrs: { ...store.get(body.id) } } };
    if (path === "/api/attr/setBlockAttrs") {
      const attrs = store.get(body.id) ?? {};
      for (const [name, value] of Object.entries(body.attrs)) {
        if (value !== null) attrs[name] = value; // 故意忽略 null：模拟不支持删除的宿主
      }
      store.set(body.id, attrs);
      return { code: 0 };
    }
    return { code: -1 };
  };
  const host = createDocumentModeHost(post);
  await assert.rejects(() => host.applyMode("doc1", "katex"), /document mode not applied/);
});

test("two separate views choosing opposite modes never leave both mode properties enabled", async () => {
  const state = { "custom-sentinel": "keep" };
  const writes = [];
  // Both read calls see follow before either resumes; set calls then race.
  const post = async (path, body) => {
    if (path.endsWith("getBlockAttrs")) return { code: 0, data: { ...state } };
    for (const [key,value] of Object.entries(body.attrs)) {
      if (value===null) delete state[key]; else state[key]=value;
    }
    writes.push({ ...state });
    return { code: 0 };
  };
  const first=createDocumentModeHost(post), second=createDocumentModeHost(post);
  const results=await Promise.allSettled([first.applyMode("doc1","typst"),second.applyMode("doc1","katex")]);
  assert.equal(writes.length,2);
  assert.ok(writes.every(attrs=>!(attrs["custom-typstmath"]&&attrs["custom-katexmath"])));
  assert.equal(state["custom-sentinel"],"keep");
  assert.ok(results.some(outcome=>outcome.status==="fulfilled"&&outcome.value.mode==="katex"));
});

test("setBlockAttrs 失败 → 抛错", async () => {
  const post = async (path) => (path === "/api/attr/getBlockAttrs"
    ? { code: 0, data: { attrs: {} } }
    : { code: -1, msg: "readonly notebook" });
  const host = createDocumentModeHost(post);
  await assert.rejects(() => host.applyMode("doc1", "typst"), /setBlockAttrs failed.*readonly/);
});
