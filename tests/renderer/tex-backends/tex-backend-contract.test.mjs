/**
 * CON-01 · 契约 B（`ARCHITECTURE-FREEZE.md` §6）的边界断言：
 * 三态不可混淆、身份描述符是纯数据、工厂在未加载时的行为、T-1 源码门禁、
 * 以及"本模块未接线 / 未引入依赖"的可复核证据。
 *
 * 这些都是**结构性**断言（不渲染真实公式），与 `temml-backend.test.mjs` 的真实
 * conformance 互补：那边验行为，这边验边界。
 */

import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  createTexBackend,
  describeTexBackendIdentity,
  texBackendIdentities,
} from "../../../src/renderer/tex-backends/index.ts";
import { createKatexReferenceBackend } from "../../../src/renderer/tex-backends/katex-reference.ts";

const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const BACKEND_DIR = join(REPO_ROOT, "src/renderer/tex-backends");
const SOURCE_FILES = ["types.ts", "support.ts", "temml-backend.ts", "katex-reference.ts", "index.ts"];

const temmlStub = (markup = "<math><mi>x</mi></math>") => ({
  version: "9.9.9-stub",
  renderToString(expression) {
    if (expression === "\\ce{H2O}") return "<math><mi>H</mi></math>";
    if (expression === "\\frac{1}") {
      const error = new Error("Unexpected end of input");
      error.name = "ParseError";
      error.position = 8;
      throw error;
    }
    return markup;
  },
});

const katexStub = {
  version: "8.8.8-stub",
  renderToString(expression, options = {}) {
    if (expression === "\\ce{H2O}") return '<span class="katex"><math><mi>H</mi></math></span>';
    if (expression === "\\frac{1}") {
      const error = new Error("KaTeX parse error: Unexpected end of input");
      error.name = "ParseError";
      error.position = 8;
      throw error;
    }
    return options.output === "mathml"
      ? '<span class="katex"><math><mi>x</mi></math></span>'
      : '<span class="katex"><span class="katex-html">x</span></span>';
  },
};

/** 三态字段白名单：多一个字段、少一个字段都算违约。 */
const RENDERED_KEYS = ["backend", "diagnostics", "kind", "markup", "output", "version"];
const UNAVAILABLE_KEYS = ["backend", "detail", "kind"];
const INVALID_KEYS = ["detail", "diagnostics", "kind"];

const keysOf = (value) => Object.keys(value).sort();

test("三态互斥：rendered / unavailable / invalid 的字段集合各自封闭", async () => {
  const temml = createTexBackend("temml", { load: async () => temmlStub() });
  await temml.load();
  const rendered = temml.render("x", { displayMode: false });
  const invalid = temml.render("\\frac{1}", { displayMode: false });
  const notLoaded = createTexBackend("temml");
  const unavailable = notLoaded.render("x", { displayMode: false });

  assert.equal(rendered.kind, "rendered");
  assert.deepEqual(keysOf(rendered), RENDERED_KEYS);
  assert.equal(invalid.kind, "invalid");
  assert.deepEqual(keysOf(invalid), INVALID_KEYS);
  assert.equal(unavailable.kind, "unavailable");
  assert.deepEqual(keysOf(unavailable), UNAVAILABLE_KEYS);

  // 跨分支读字段必须拿不到东西（不是 undefined 值，而是键根本不存在）。
  assert.equal("markup" in unavailable, false);
  assert.equal("version" in unavailable, false);
  assert.equal("diagnostics" in unavailable, false);
  assert.equal("markup" in invalid, false);
  assert.equal("backend" in invalid, false);
  assert.equal("detail" in rendered, false);

  // rendered 的 diagnostics 只允许 warning/info（错误必须走 invalid）。
  for (const diagnostic of rendered.diagnostics) {
    assert.notEqual(diagnostic.severity, "error");
  }
  // invalid 的 diagnostics 必须有 error，且结构完整（range 可为 null）。
  assert.ok(invalid.diagnostics.length >= 1);
  assert.equal(invalid.diagnostics[0].severity, "error");
  assert.equal(invalid.diagnostics[0].range !== null, true);
  assert.equal(Object.getPrototypeOf(invalid.diagnostics[0].range), Object.prototype);

  // 三态都是纯数据（可 JSON 往返，不携带函数/句柄）。
  for (const outcome of [rendered, invalid, unavailable]) {
    assert.deepEqual(JSON.parse(JSON.stringify(outcome)), outcome);
  }
});

test("rendered.output 由后端能力决定：Temml 恒 mathml，KaTeX 按请求（缺省 html）", async () => {
  const temml = createTexBackend("temml", { load: async () => temmlStub() });
  await temml.load();
  assert.equal(temml.output, "mathml");
  assert.equal(temml.render("x", { displayMode: false }).output, "mathml");
  assert.equal(temml.render("x", { displayMode: false, output: "mathml" }).output, "mathml");

  const katex = createKatexReferenceBackend({ load: async () => katexStub });
  await katex.load();
  assert.equal(katex.output, "html");
  const byDefault = katex.render("x", { displayMode: false });
  const byRequest = katex.render("x", { displayMode: false, output: "mathml" });
  assert.equal(byDefault.kind, "rendered");
  assert.equal(byDefault.output, "html");
  assert.match(byDefault.markup, /katex-html/);
  assert.equal(byRequest.kind, "rendered");
  assert.equal(byRequest.output, "mathml");
  assert.match(byRequest.markup, /<math/);
});

test("身份描述符是纯数据：字段固定、已冻结、可 JSON 往返、无函数", () => {
  const katex = describeTexBackendIdentity("katex");
  const temml = describeTexBackendIdentity("temml");

  assert.deepEqual(katex, { id: "katex", version: "0.19.0", output: "html", extraTransferBytes: 0 });
  assert.deepEqual(temml, { id: "temml", version: "0.14.0", output: "mathml", extraTransferBytes: 93_250 });

  for (const descriptor of [katex, temml]) {
    assert.equal(Object.isFrozen(descriptor), true);
    assert.deepEqual(JSON.parse(JSON.stringify(descriptor)), descriptor);
    assert.deepEqual(Object.keys(descriptor).sort(), ["extraTransferBytes", "id", "output", "version"]);
    for (const value of Object.values(descriptor)) {
      assert.notEqual(typeof value, "function");
      assert.notEqual(value, undefined);
    }
  }
  // 同一 id 每次给同一（冻结的）对象：调用方不能通过返回值污染身份表。
  assert.equal(describeTexBackendIdentity("temml"), temml);

  // 集合视图：KaTeX 在前（默认不变），Temml 净增传输量 > 0（宿主已自带 KaTeX）。
  assert.equal(texBackendIdentities.length, 2);
  assert.deepEqual(texBackendIdentities.map((descriptor) => descriptor.id), ["katex", "temml"]);
  assert.equal(texBackendIdentities[0].extraTransferBytes, 0);
  assert.ok(texBackendIdentities[1].extraTransferBytes > 0);
  assert.equal(Object.isFrozen(texBackendIdentities), true);
});

test("createTexBackend(\"temml\") 未加载：返回实例，render 得 unavailable，load 不 reject", async () => {
  const backend = createTexBackend("temml");
  assert.equal(backend.id, "temml");
  assert.equal(backend.output, "mathml");
  assert.equal(typeof backend.load, "function");
  assert.equal(typeof backend.render, "function");
  // 构造零副作用：此时必须还没加载。
  const immediate = backend.render("\\frac{a}{b}", { displayMode: true });
  assert.equal(immediate.kind, "unavailable");
  assert.match(immediate.detail, /^temml-not-loaded: /);

  // 仓库没有 temml 依赖 → 真实 load() 必然 unavailable，但绝不 reject。
  let state;
  await assert.doesNotReject(async () => {
    state = await backend.load();
  });
  assert.ok(state.kind === "unavailable" || state.kind === "loaded");
  if (state.kind === "unavailable") {
    assert.equal(typeof state.detail, "string");
    assert.ok(state.detail.length > 0);
    assert.equal(backend.render("x", { displayMode: false }).kind, "unavailable");
  }
});

test("createTexBackend(\"katex\") 未加载：同样先给实例、render 得 unavailable", async () => {
  const backend = createTexBackend("katex");
  assert.equal(backend.id, "katex");
  assert.equal(backend.output, "html");
  const immediate = backend.render("x", { displayMode: false });
  assert.equal(immediate.kind, "unavailable");
  assert.match(immediate.detail, /^katex-not-loaded: /);
  await assert.doesNotReject(async () => {
    await backend.load();
  });
});

test("load() 幂等：并发调用共享同一次注入加载", async () => {
  let loads = 0;
  const backend = createTexBackend("temml", {
    load: async () => {
      loads += 1;
      await new Promise((resolve) => setTimeout(resolve, 5));
      return temmlStub();
    },
  });
  const [first, second, third] = await Promise.all([backend.load(), backend.load(), backend.load()]);
  assert.equal(loads, 1);
  assert.deepEqual(first, second);
  assert.deepEqual(second, third);
  assert.equal((await backend.load()).kind, "loaded");
  assert.equal(loads, 1);
});

test("未知 id 属编程错误：工厂与描述符都抛 TypeError（不是静默回落）", () => {
  assert.throws(() => createTexBackend("mathjax"), TypeError);
  assert.throws(() => describeTexBackendIdentity("typst"), TypeError);
});

test("T-1 源码门禁：tex-backends 源码零全局/零 DOM、零 eval、零 window.katex 写点", async () => {
  for (const file of SOURCE_FILES) {
    const raw = await readFile(join(BACKEND_DIR, file), "utf8");
    // 去注释后再断言：说明性注释里允许出现 "window.katex" 字样（禁令原文），代码里不允许。
    const code = raw.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[^:])\/\/[^\n]*/g, "$1 ");
    const label = `src/renderer/tex-backends/${file}`;

    assert.doesNotMatch(code, /\bwindow\b/, `${label} 出现 window 访问`);
    assert.doesNotMatch(code, /\bdocument\b/, `${label} 出现 document 访问`);
    assert.doesNotMatch(code, /\bglobalThis\b/, `${label} 出现 globalThis 访问`);
    assert.doesNotMatch(code, /\bnew Function\b|\beval\s*\(/, `${label} 出现动态求值`);
    // AC-13/AC-14：不新增 Worker / blob: / 运行时 script 注入。
    assert.doesNotMatch(code, /\bnew Worker\b|\bcreateObjectURL\b|\bcreateElement\b|\bblob:/, `${label} 出现 Worker/blob/script 注入面`);
    // 宿主 KaTeX 句柄（window.katex / globalThis.katex / host.katex）在本模块完全不可见。
    assert.doesNotMatch(code, /\bkatex\s*=\s*[^=]/, `${label} 出现 katex 赋值`);
    assert.doesNotMatch(
      code,
      /\b(?:window|globalThis|host|siyuan|document)\s*\.\s*katex\b/,
      `${label} 触及宿主 katex 句柄`,
    );
    // 也不得反向依赖上层：features/index 属禁止修改范围，样板实现不得耦合生产路由。
    assert.doesNotMatch(code, /from\s+"\.\.\/features\//, `${label} 依赖 features/`);
    assert.doesNotMatch(code, /from\s+"\.\.\/\.\.\/index\.ts"/, `${label} 依赖 src/index.ts`);
  }
});

test("未接线证据：src/ 中除 tex-backends 自身外无任何引用，package.json 无 temml/katex 依赖", async () => {
  const entries = await readdir(join(REPO_ROOT, "src"), { recursive: true, withFileTypes: true });
  const offenders = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".ts")) continue;
    const absolute = join(entry.parentPath ?? entry.path, entry.name);
    if (absolute.startsWith(BACKEND_DIR)) continue;
    const content = await readFile(absolute, "utf8");
    if (content.includes("tex-backends")) offenders.push(absolute.slice(REPO_ROOT.length + 1));
  }
  assert.deepEqual(offenders, [], "有生产模块引用了 tex-backends（本模块必须保持未接线）");

  const manifest = JSON.parse(await readFile(join(REPO_ROOT, "package.json"), "utf8"));
  for (const field of ["dependencies", "devDependencies"]) {
    assert.equal("temml" in (manifest[field] ?? {}), false, `${field} 不得含 temml（依赖决策未做）`);
    assert.equal("katex" in (manifest[field] ?? {}), false, `${field} 不得含 katex（宿主自带）`);
  }
});
