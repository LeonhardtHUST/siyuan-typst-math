import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { buildNativeFormulaMap, nativeFormulaKey, svgDataUri } from "../../src/features/native-export/formula-image-map.ts";
import { transformNativeExportMath } from "../../src/features/native-export/export-math-transform.ts";
import { buildPreviewTransformScript, escapeInlineScriptJson, injectPreviewTransform } from "../../src/features/native-export/preview-transform.ts";
import { createNativeExportFetch, installNativeExportTakeoverOn } from "../../src/features/native-export/native-export-hooks.ts";
import { repairMathContentAttributes } from "../../src/features/formula-export/repair-math-content.ts";

const docId = "20261210145958-2rhhsyf";

function resultWithSvg(source, display = "inline") {
  return {
    snapshot: { docId, title: "t", formulas: [{ id: "f-1", source, display }] },
    rows: [{ formula: { id: "f-1", source, display }, imageKey: "key-1" }],
    images: [{ key: "key-1", image: { svg: "<svg xmlns=\"http://www.w3.org/2000/svg\"><path d=\"M0 0\"/></svg>", width: 12.5, height: 8, baselineEm: 0.25 } }],
    failures: [], stats: { total: 1, failed: 0, rendered: 1, reused: 0 },
  };
}

function fakeDocument(nodes) {
  return {
    createElement() {
      return {
        set innerHTML(value) { this._html = value; },
        get innerHTML() { return nodes.map((node) => node.innerHTML).join(""); },
        content: { querySelectorAll: () => nodes },
      };
    },
  };
}

function fakeNode({ tagName = "SPAN", attrs = {} } = {}) {
  const map = new Map(Object.entries(attrs));
  const node = {
    tagName,
    innerHTML: "",
    getAttribute: (name) => map.has(name) ? map.get(name) : null,
    setAttribute: (name, value) => { map.set(name, value); },
    removeAttribute: (name) => { map.delete(name); },
    has: (name) => map.has(name),
    value: (name) => map.get(name),
  };
  return node;
}

test("svg data URI is UTF-8 safe and keyed by display + source", () => {
  assert.match(svgDataUri("<svg><text>中文</text></svg>"), /^data:image\/svg\+xml;base64,/);
  assert.equal(nativeFormulaKey("inline", "a\nb"), nativeFormulaKey("inline", "a\nb"));
  assert.notEqual(nativeFormulaKey("inline", "a\nb"), nativeFormulaKey("block", "a\nb"));
});

test("buildNativeFormulaMap turns baked SVG rows into data URI images", () => {
  const built = buildNativeFormulaMap(resultWithSvg("\\t{ a }"), { sanitize: () => ({ ok: true, svg: "<svg/>" }) });
  assert.equal(built.stats.entries, 1);
  const image = built.map[nativeFormulaKey("inline", "\\t{ a }")];
  assert.ok(image);
  assert.match(image.src, /^data:image\/svg\+xml;base64,/);
  assert.equal(image.width, 12.5);
  assert.equal(image.baselineEm, 0.25);
});

test("buildNativeFormulaMap skips MathML and conflicting duplicates", () => {
  const mathml = resultWithSvg("\\t{ a }");
  mathml.images[0].image = { mathml: "<math/>" };
  assert.equal(buildNativeFormulaMap(mathml, { sanitize: () => ({ ok: true, svg: "<svg/>" }) }).stats.mathml, 1);

  const conflict = resultWithSvg("\\t{ a }");
  conflict.rows.push({ formula: { id: "f-2", source: "\\t{ a }", display: "inline" }, imageKey: "key-2" });
  conflict.images.push({ key: "key-2", image: { svg: "<svg id=\"other\"/>", width: 9, height: 9 } });
  conflict.rows.push(conflict.rows[0]); // A third occurrence must not resolve the conflict.
  const built = buildNativeFormulaMap(conflict, { sanitize: () => ({ ok: true, svg: "<svg/>" }) });
  assert.equal(built.stats.conflicts, 1);
  assert.equal(built.map[nativeFormulaKey("inline", "\\t{ a }")], undefined);
});

test("transform replaces inline and block placeholders, leaves missing sources native", () => {
  const inline = fakeNode({ tagName: "SPAN", attrs: { "data-subtype": "math", "data-content": "\\t{ a }" } });
  const block = fakeNode({ tagName: "DIV", attrs: { "data-subtype": "math", "data-content": "\\t{ b }" } });
  const missing = fakeNode({ tagName: "SPAN", attrs: { "data-subtype": "math", "data-content": "\\t{ missing }" } });
  const built = buildNativeFormulaMap(resultWithSvg("\\t{ a }"), { sanitize: () => ({ ok: true, svg: "<svg/>" }) });
  const blockBuilt = buildNativeFormulaMap(resultWithSvg("\\t{ b }", "block"), { sanitize: () => ({ ok: true, svg: "<svg/>" }) });
  const map = { ...built.map, ...blockBuilt.map };
  const transformed = transformNativeExportMath("<p>ignored</p>", map, fakeDocument([inline, block, missing]));
  assert.equal(transformed.total, 3);
  assert.equal(transformed.replaced, 2);
  assert.equal(transformed.missing, 1);
  assert.match(inline.innerHTML, /data-typst-native-export="inline"/);
  assert.match(block.innerHTML, /data-typst-native-export="block"/);
  assert.equal(inline.has("data-content"), false);
  assert.equal(inline.has("data-subtype"), false);
  assert.equal(missing.has("data-content"), true, "unmapped formula must stay for the native renderer");
});

test("owning block prevents a merged block with the same source from borrowing the SVG", () => {
  const source = "\\t{ a }";
  const formula = resultWithSvg(source);
  formula.rows[0].formula.blockId = docId;
  const built = buildNativeFormulaMap(formula, { sanitize: () => ({ ok: true, svg: "<svg/>" }) });
  const matching = fakeNode({ attrs: { "data-content": source } });
  const merged = fakeNode({ attrs: { "data-content": source } });
  matching.parentElement = fakeNode({ tagName: "DIV", attrs: { "data-node-id": docId } });
  merged.parentElement = fakeNode({ tagName: "DIV", attrs: { "data-node-id": "20261210145959-2rhhsyf" } });
  const transformed = transformNativeExportMath("raw", built.map, fakeDocument([matching, merged]));
  assert.equal(transformed.replaced, 1);
  assert.equal(transformed.missing, 1);
  assert.equal(merged.value("data-content"), source);
});

test("repairMathContentAttributes escapes quotes only inside malformed data-content", () => {
  const malformed = '<span data-type="inline-math" data-subtype="math" data-content="\\t{ "速度" = v / t }" contenteditable="false"></span>';
  const repaired = repairMathContentAttributes(malformed);
  assert.match(repaired, /data-content="\\t\{ &quot;速度&quot; = v \/ t \}"/);
  assert.match(repaired, /contenteditable="false"/);
  const valid = '<span data-type="inline-math" data-content="\\t{ a &quot;b&quot; }" contenteditable="false"></span>';
  assert.equal(repairMathContentAttributes(valid), valid);
  const unrelated = '<div data-content="unrelated" class="other">text</div>';
  assert.equal(repairMathContentAttributes(unrelated + malformed), unrelated + repaired);
  const block = '<div data-node-id="20261210145958-2rhhsyf" data-type="NodeMathBlock" data-content="\\t{ "x" }" data-subtype="math"></div>';
  assert.match(repairMathContentAttributes(block), /data-content="\\t\{ &quot;x&quot; \}"/);
});

test("preview script escapes JSON and injects before head scripts", () => {
  const map = { [nativeFormulaKey("inline", "</script><x>")]: { src: "data:image/svg+xml;base64,AA", width: 1, height: 1 } };
  const script = buildPreviewTransformScript(map);
  assert.ok(script.includes("__typstNativeExport"));
  assert.ok(script.includes("exportPreviewHTML"));
  assert.ok(script.includes("function repair(html)"));
  assert.ok(script.includes("&quot;"));
  assert.equal(script.includes("</script><x>"), false);
  const html = "<html><head><script src=\"host.js\"></script></head><body></body></html>";
  const injected = injectPreviewTransform(html, script);
  assert.ok(injected.indexOf("<script>(function") > injected.indexOf("<head>"));
  assert.ok(injected.indexOf("<script>(function") < injected.indexOf("host.js"));
  assert.equal(escapeInlineScriptJson("</script>").includes("</script>"), false);
});

test("preview script scopes fetch and returns the untouched response on transform failure", async () => {
  const origin = "https://127.0.0.1:6806";
  const url = `${origin}/api/export/exportPreviewHTML`;
  const original = new Response(JSON.stringify({ code: 0, data: { content: "raw" } }));
  let calls = 0;
  let transforms = 0;
  const window = { fetch: async () => { calls += 1; return original; } };
  const script = buildPreviewTransformScript({}).slice(8, -9);
  runInNewContext(script, {
    window, URL, location: new URL(origin), setTimeout() {},
    document: {
      readyState: "loading", addEventListener() {},
      createElement() { transforms += 1; throw new Error("template unavailable"); },
    },
  });
  assert.equal(await window.fetch(url), original);
  assert.equal(await window.fetch("https://elsewhere.test/api/export/exportPreviewHTML", { method: "POST" }), original);
  assert.equal(await window.fetch(url, { method: "POST" }), original);
  assert.equal(calls, 3);
  assert.equal(transforms, 1);
  assert.equal((await original.json()).data.content, "raw");
});

test("HTML export fetch is transformed and preserves response shape", async () => {
  const node = fakeNode({ tagName: "SPAN", attrs: { "data-subtype": "math", "data-content": "\\t{ a }" } });
  let calls = 0;
  const original = async (_input, _init) => {
    calls += 1;
    return new Response(JSON.stringify({ code: 0, data: { name: "doc", folder: "x", content: "raw" } }),
      { headers: { "content-type": "application/json" } });
  };
  const hook = createNativeExportFetch(original, {
    bake: async () => resultWithSvg("\\t{ a }"),
    document: fakeDocument([node]),
    origin: "https://127.0.0.1:6806",
    title: () => "doc",
    sanitize: () => ({ ok: true, svg: "<svg/>" }),
  });
  const response = await hook.fetch("/api/export/exportHTML", { method: "POST", body: JSON.stringify({ id: docId, pdf: false }) });
  const json = await response.json();
  assert.equal(calls, 1);
  assert.equal(json.data.name, "doc");
  assert.equal(json.data.folder, "x");
  assert.match(json.data.content, /data-typst-native-export="inline"/);
  assert.equal(json.data.content.includes("data-content"), false);
  assert.equal(hook.stats().htmlTransformed, 1);
});

test("PDF preview content is rehosted with the transform script", async () => {
  let received = null;
  const original = async (_input, init) => {
    received = init;
    return new Response(JSON.stringify({ code: 0, data: { url: "/export/temp/x" } }),
      { headers: { "content-type": "application/json" } });
  };
  const page = '<html><head></head><body data-export-pdf="true"><script>fetch("/api/export/exportPreviewHTML")</script></body></html>';
  const hook = createNativeExportFetch(original, {
    bake: async () => resultWithSvg("\\t{ a }"),
    document: fakeDocument([]),
    origin: "https://127.0.0.1:6806",
    sanitize: () => ({ ok: true, svg: "<svg/>" }),
  });
  const response = await hook.fetch("/api/export/exportTempContent", {
    method: "POST", body: JSON.stringify({ id: docId, content: page }),
  });
  assert.equal(response.status, 200);
  assert.ok(received);
  const body = JSON.parse(received.body);
  assert.equal(body.id, docId);
  assert.ok(body.content.includes("__typstNativeExport"));
  assert.ok(body.content.includes("data-export-pdf"));
  assert.equal(hook.stats().previewInjected, 1);
});

test("failed bake and unrelated requests pass through unchanged", async () => {
  let calls = 0;
  const original = async (input) => {
    calls += 1;
    return new Response(JSON.stringify({ code: 0, data: { content: "raw", url: "x" } }), { headers: { "content-type": "application/json" } });
  };
  const hook = createNativeExportFetch(original, {
    bake: async () => { throw new Error("boom"); },
    document: fakeDocument([]),
    origin: "https://127.0.0.1:6806",
    logger: { warn() {} },
  });
  const html = await hook.fetch("/api/export/exportHTML", { method: "POST", body: JSON.stringify({ id: docId, pdf: false }) });
  assert.equal((await html.json()).data.content, "raw");
  const other = await hook.fetch("/api/not-export", { method: "POST", body: "{}" });
  assert.equal((await other.json()).data.url, "x");
  assert.equal(calls, 2);
  assert.equal(hook.stats().htmlFallback, 1);
});

test("dispose restores pass-through semantics", async () => {
  let calls = 0;
  const original = async () => { calls += 1; return new Response("{}", { headers: { "content-type": "application/json" } }); };
  const hook = createNativeExportFetch(original, {
    bake: async () => { throw new Error("should not run"); },
    document: fakeDocument([]),
    origin: "https://127.0.0.1:6806",
  });
  hook.dispose();
  await hook.fetch("/api/export/exportHTML", { method: "POST", body: JSON.stringify({ id: docId, pdf: false }) });
  assert.equal(calls, 1);
});

const hookOptions = (overrides = {}) => ({
  bake: async () => resultWithSvg("\\t{ a }"),
  document: fakeDocument([]),
  origin: "https://127.0.0.1:6806",
  sanitize: () => ({ ok: true, svg: "<svg/>" }),
  ...overrides,
});

test("HTML transformation failure preserves the original response and does not repeat the export", async () => {
  let calls = 0;
  const original = new Response(JSON.stringify({ code: 0, data: { content: "raw" } }));
  const hook = createNativeExportFetch(async () => { calls += 1; return original; }, hookOptions({
    document: { createElement() { throw new Error("parser unavailable"); } }, logger: { warn() {} },
  }));
  const response = await hook.fetch("/api/export/exportHTML", { method: "POST", body: JSON.stringify({ id: docId }) });
  assert.equal(calls, 1);
  assert.equal(response, original);
  assert.equal((await response.json()).data.content, "raw");
});

test("native export timeout falls back even if the baker ignores cancellation", async () => {
  let signal;
  const original = new Response(JSON.stringify({ code: 0, data: { content: "raw" } }));
  const hook = createNativeExportFetch(async () => original, hookOptions({
    bake: (_id, _title, s) => { signal = s; return new Promise(() => {}); }, timeoutMs: 5, logger: { warn() {} },
  }));
  const response = await hook.fetch("/api/export/exportHTML", { method: "POST", body: JSON.stringify({ id: docId }) });
  assert.equal(response, original);
  assert.equal(signal.aborted, true);
  assert.equal(hook.stats().htmlFallback, 1);
});

test("exportMdHTML uses the same transform when placeholders match", async () => {
  const node = fakeNode({ tagName: "SPAN", attrs: { "data-subtype": "math", "data-content": "\\t{ a }" } });
  const paths = [];
  const original = async (input) => {
    paths.push(String(input));
    return new Response(JSON.stringify({ code: 0, data: { name: "md", folder: "x", content: "<p>markdown</p>" } }),
      { headers: { "content-type": "application/json" } });
  };
  const hook = createNativeExportFetch(original, {
    bake: async () => resultWithSvg("\\t{ a }"),
    document: fakeDocument([node]),
    origin: "https://127.0.0.1:6806",
    sanitize: () => ({ ok: true, svg: "<svg/>" }),
  });
  const response = await hook.fetch("/api/export/exportMdHTML", { method: "POST", body: JSON.stringify({ id: docId }) });
  const json = await response.json();
  assert.deepEqual(paths, ["/api/export/exportMdHTML"]);
  assert.match(json.data.content, /data-typst-native-export="inline"/);
  assert.equal(json.data.content.includes("data-content"), false);
  assert.equal(hook.stats().htmlRequests, 1);
  assert.equal(hook.stats().htmlTransformed, 1);
  assert.equal(hook.stats().formulasReplaced, 1);
});

test("installer wraps window.fetch once and dispose restores the exact previous fetch", async () => {
  const calls = [];
  const baseFetch = async (input) => {
    calls.push(String(input));
    return new Response(JSON.stringify({ code: 0, data: { content: "raw" } }), { headers: { "content-type": "application/json" } });
  };
  const target = { fetch: baseFetch };
  const node = fakeNode({ tagName: "SPAN", attrs: { "data-subtype": "math", "data-content": "\\t{ a }" } });
  const options = hookOptions({ document: fakeDocument([node]) });

  const first = installNativeExportTakeoverOn(target, options);
  const wrapped = target.fetch;
  assert.notEqual(wrapped, baseFetch, "installing must replace window.fetch");
  assert.equal(calls.length, 0, "installation must not issue a request by itself");

  const second = installNativeExportTakeoverOn(target, options);
  assert.equal(target.fetch, wrapped, "a second install must not stack another wrapper");
  assert.equal(second.stats().htmlRequests, 0);
  second.dispose();
  assert.equal(target.fetch, wrapped, "disposing the no-op installer must not unwrap the live one");

  const response = await target.fetch("/api/export/exportHTML", { method: "POST", body: JSON.stringify({ id: docId, pdf: false }) });
  const json = await response.json();
  assert.equal(calls.length, 1);
  assert.match(json.data.content, /data-typst-native-export="inline"/);
  assert.equal(first.stats().htmlRequests, 1);
  assert.equal(first.stats().htmlTransformed, 1);

  first.dispose();
  assert.equal(target.fetch, baseFetch, "dispose restores the exact previous fetch");
  // 保留旧包装引用的调用方也必须退回透传。
  const after = await wrapped("/api/export/exportHTML", { method: "POST", body: JSON.stringify({ id: docId, pdf: false }) });
  assert.equal((await after.json()).data.content, "raw");
  assert.equal(calls.length, 2);
});

test("mobile print transforms the fragment supplied to onExport, without modifying the request or adding a script", async () => {
  const path = "/api/export/exportPreviewHTML";
  const body = JSON.stringify({ id: docId, pdf: true, blockRefMode: 2, merge: true });
  let calls = 0, bakeCalls = 0;
  const hook = createNativeExportFetch(async (input, init) => {
    calls += 1;
    assert.equal(input, path);
    assert.equal(init.body, body);
    return Response.json({ code: 0, data: { name: "for-print", content: "raw" } });
  }, hookOptions({
    nativeMobilePrint: () => true,
    bake: async () => { bakeCalls += 1; return resultWithSvg("\\t{ a }"); },
    document: fakeDocument([fakeNode({ attrs: { "data-content": "\\t{ a }" } })]),
  }));
  const result = await hook.fetch(path, { method: "POST", body });
  const { data } = await result.json();
  assert.equal(data.name, "for-print");
  assert.match(data.content, /<img src="data:image\/svg\+xml;base64,/);
  assert.doesNotMatch(data.content, /<script/);
  assert.equal(calls, 1);
  assert.equal(bakeCalls, 1);
});

test("preview POST is untouched for browser, non-print, invalid id, other origin and other routes", async () => {
  const preview = "/api/export/exportPreviewHTML";
  const requests = [
    [preview, { id: docId, pdf: true }, false],
    [preview, { id: docId, pdf: true }, () => { throw Error("bridge not available"); }],
    [preview, { id: docId, pdf: false }, true],
    [preview, { id: "invalid", pdf: true }, true],
    ["https://elsewhere.test" + preview, { id: docId, pdf: true }, true],
    ["/unrelated" + preview, { id: docId, pdf: true }, true],
  ];
  for (const [url, body, mobile] of requests) {
    const original = Response.json({ code: 0, data: { content: "native" } });
    let calls = 0;
    const hook = createNativeExportFetch(async () => { calls += 1; return original; }, hookOptions({
      nativeMobilePrint: typeof mobile === "function" ? mobile : () => mobile,
      bake: () => assert.fail("must not try to bake non-print preview"),
    }));
    assert.equal(await hook.fetch(url, { method: "POST", body: JSON.stringify(body) }), original);
    assert.equal(calls, 1);
  }
});

test("disposing an older installer never clobbers a later fetch replacement", async () => {
  const baseFetch = async () => new Response("{}", { headers: { "content-type": "application/json" } });
  const target = { fetch: baseFetch };
  const hook = installNativeExportTakeoverOn(target, hookOptions());
  const replacement = async () => new Response("{}", { headers: { "content-type": "application/json" } });
  target.fetch = replacement;
  hook.dispose();
  assert.equal(target.fetch, replacement);
});
