// CDP-only probe in the isolated desktop fixture. Its transient math nodes never invoke kernel writes.
(() => {
  const gateName = "__e102CacheGate";
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const assert = (value, message) => { if (!value) throw new Error(message); };
  function install() {
    assert(!globalThis[gateName], "cache probe is already installed");
    const descriptor = Object.getOwnPropertyDescriptor(Worker.prototype, "postMessage");
    assert(typeof descriptor?.value === "function", "native Worker.postMessage unavailable");
    const workers = new WeakSet();
    const records = [];
    const hook = function postMessage(...args) {
      const [message] = args;
      const job = message?.kind === "compile" ? message.job : null;
      const ctx = job?.context;
      const isInitialization = message?.kind === "initialize" && message.protocolVersion === 1 &&
        message.engine?.sdkVersion === "0.6.1-rc3" && new URL(message.assetBaseUrl, location.href).pathname.includes("/plugins/siyuan-typst-plugin-next/");
      const result = Reflect.apply(descriptor.value, this, args);
      if (isInitialization) {
        workers.add(this);
        records.push({ kind: "initialize", generation: message.generation, instance: message.workerInstanceId });
      } else if (ctx && workers.has(this)) {
        records.push({ kind: "compile", jobId: job.jobId, generation: message.generation, display: ctx.display,
          baselinePolicy: ctx.baselinePolicy, templateVersion: ctx.templateVersion, source: ctx.source,
          resources: ctx.resources.map(({ virtualPath, sha256, sizeBytes }) => ({ virtualPath, sha256, sizeBytes })) });
      }
      return result;
    };
    Object.defineProperty(Worker.prototype, "postMessage", { ...descriptor, value: hook });
    const state = {
      records, service: 0,
      hitService() { this.service += 1; },
      restore() {
        if (Worker.prototype.postMessage === hook) Object.defineProperty(Worker.prototype, "postMessage", descriptor);
        delete globalThis[gateName];
      },
    };
    Object.defineProperty(globalThis, gateName, { value: state, configurable: true });
    return { installed: Worker.prototype.postMessage === hook, service: 0, records: 0 };
  }

  const visible = (e) => {
    const rect = e?.getBoundingClientRect();
    return !!rect && rect.width > 0 && rect.height > 0 && getComputedStyle(e).visibility === "visible";
  };
  async function until(read, timeout, label) {
    const deadline = performance.now() + timeout;
    do {
      const value = read();
      if (value) return value;
      await wait(30);
    } while (performance.now() < deadline);
    throw new Error(`timed out: ${label}`);
  }
  const notes = (docId) => [...document.querySelectorAll(".protyle[data-node-id], .protyle[data-doc-id]")]
    .filter((protyle) => (protyle.getAttribute("data-doc-id") || protyle.getAttribute("data-node-id")) === docId && visible(protyle))
    .flatMap((protyle) => [...protyle.querySelectorAll(".protyle-wysiwyg")])
    .filter((node) => visible(node) && node.getAttribute("data-doc-type") !== "title");
  const previewOf = (node) => node.querySelector("[data-typst-preview]")?.shadowRoot;
  const parseKey = (raw) => {
    const resourcePrefix = "math-resources/v1:";
    const [base, attachments] = raw.startsWith(resourcePrefix) ? JSON.parse(raw.slice(resourcePrefix.length)) : [raw, []];
    assert(base.startsWith("typst-compile-context/v1:"), "unexpected presentation key version");
    return { context: JSON.parse(base.slice(base.indexOf(":") + 1)), attachments };
  };
  const sha256 = async (value) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value))),
    (byte) => byte.toString(16).padStart(2, "0")).join("");
  const raw = (source) => `\\traw{${source}}`;
  const math = (source) => `\\t{${source}}`;

  async function run({ docId, docBId }) {
    const state = globalThis[gateName];
    const report = { passed: false, docId, docBId: docBId ?? null, stages: [], error: null };
    const wrappers = [];
    try {
      assert(state && typeof state.hitService === "function", "pre-navigation Worker measurement was not installed");
      assert(/^\d{14}-[a-z0-9]{7}$/.test(docId), "invalid fixture doc id");
      const ready = (id) => until(() => {
        const editors = notes(id).filter((node) => node.querySelector('span[data-type~="inline-math"] .katex'));
        return editors.length === 1 ? editors[0] : null;
      }, 10000, "active synthetic editor with native KaTeX control");
      let root = await ready(docId);
      const native = root.querySelector('span[data-type~="inline-math"] .katex');
      assert(visible(native), "native KaTeX marker must be visible");
      assert(!root.querySelector("[data-typst-preview]"), "synthetic control doc must not prewarm a Typst preview");
      assert(state.records.length === 0 && state.service === 0, "fixture prewarmed Typst before measurement");
      report.nativeControl = { visible: true, noTypstWorker: true };

      async function attempt(name, { display = "block", surface = "editor", source, expectedService, expectedCompile }) {
        const before = { service: state.service, records: state.records.length };
        const wrapper = document.createElement("div");
        wrapper.dataset.e102CacheExercise = name;
        wrapper.setAttribute("contenteditable", "false");
        if (surface === "table-cell") wrapper.classList.add("table__cell-rich");
        const node = document.createElement(display === "inline" ? "span" : "div");
        node.setAttribute("data-type", display === "inline" ? "inline-math" : "NodeMathBlock");
        node.setAttribute("data-content", source);
        if (display === "block") { node.className = "render-node"; node.append(document.createElement("div")); }
        wrapper.append(node);
        wrappers.push(wrapper);
        root.prepend(wrapper);
        const svg = await until(() => {
          const shadow = previewOf(node);
          const diagnostic = shadow?.querySelector('[data-typst-diagnostic="compile-error"], [data-typst-diagnostic="infrastructure-error"]');
          assert(!diagnostic, `${name} rendered a diagnostic: ${diagnostic?.textContent}`);
          const rendered = shadow?.querySelector("svg");
          return rendered && visible(rendered) ? rendered : null;
        }, expectedCompile === 1 ? 20000 : 7000, `${name} visible SVG`);
        // Let any immediate duplicate observer dispatch become observable; do not infer a hit from elapsed time.
        await wait(120);
        const rawKey = node.getAttribute("data-render-typst");
        assert(rawKey, `${name} did not commit a presentation key`);
        const { context, attachments } = parseKey(rawKey);
        const viewBox = svg.viewBox.baseVal;
        const painted = svg.getBBox();
        const ink = [painted.x, painted.y, painted.width, painted.height];
        // Sanitization assigns fresh scoped IDs on each mount. Compare actual ink and shape,
        // not serialized ID text which must differ even on a genuine presentation hit.
        const shapes = [...svg.querySelectorAll("path,rect")].map((shape) => [shape.tagName,
          ...["d", "x", "y", "width", "height", "transform"].map((name) => shape.getAttribute(name))]);
        const renders = [...svg.querySelectorAll("use")].map((use) => {
          const box = use.getBBox();
          return [box.x, box.y, box.width, box.height];
        });
        const record = {
          name, keySha256: await sha256(rawKey), inkSha256: await sha256(JSON.stringify({ ink, shapes, renders })), ink,
          mode: context.mode, display: context.display, surface: context.surface, attachments,
          width: viewBox.width, height: viewBox.height,
          serviceDelta: state.service - before.service,
          compiled: state.records.slice(before.records).filter((entry) => entry.kind === "compile")
            .map(({ source: prepared, ...rest }) => ({ ...rest, containsSource: prepared.includes(context.source) })),
        };
        report.stages.push(record);
        assert(context.surface === surface && context.display === display, `${name} wrong display/surface in key`);
        assert(viewBox.width > 0 && viewBox.height > 0 && painted.width > 0 && painted.height > 0, `${name} nonpositive ink or geometry`);
        assert(record.serviceDelta === expectedService,
          `${name} expected ${expectedService} compile service calls, got ${record.serviceDelta}`);
        assert(record.compiled.length === expectedCompile,
          `${name} expected ${expectedCompile} actual Worker compile messages, got ${record.compiled.length}`);
        assert(record.compiled.every((message) => message.display === display && message.containsSource && message.templateVersion === "prepared-v1"),
          `${name} Worker got wrong context`);
        return { record, svg, rawKey, context, wrapper };
      }
      const cold = { expectedService: 1, expectedCompile: 1 };
      const artifactHit = { expectedService: 1, expectedCompile: 0 };
      const presentedHit = { expectedService: 0, expectedCompile: 0 };
      const equal = (lhs, rhs, label) => assert(lhs === rhs, `${label} differs`);
      const notEqual = (lhs, rhs, label) => assert(lhs !== rhs, `${label} unexpectedly equal`);
      const body = '"E102CacheGlyphSeed"';
      const src = math(body);
      const first = await attempt("cold-editor", { source: src, ...cold });
      const same = await attempt("presented-editor-hit", { source: src, ...presentedHit });
      equal(same.rawKey, first.rawKey, "same-surface LRU key");
      equal(same.record.inkSha256, first.record.inkSha256, "same-surface rendered ink");
      const other = await attempt("artifact-cross-surface-hit", { source: src, surface: "table-cell", ...artifactHit });
      const { surface: _a, ...editorContext } = first.context;
      const { surface: _b, ...tableContext } = other.context;
      equal(JSON.stringify(tableContext), JSON.stringify(editorContext), "context other than surface");
      notEqual(other.rawKey, first.rawKey, "distinct presentation keys");
      equal(other.record.width, first.record.width, "cross-surface geometry width");
      equal(other.record.height, first.record.height, "cross-surface geometry height");
      const otherAgain = await attempt("presented-table-cell-hit", { source: src, surface: "table-cell", ...presentedHit });
      equal(otherAgain.rawKey, other.rawKey, "second surface now has its own presentation");
      equal(otherAgain.record.inkSha256, other.record.inkSha256, "same stored table ink");

      const blockThenInline = await attempt("block-first-inline-second", { display: "inline", source: src, ...cold });
      equal(blockThenInline.record.compiled[0].baselinePolicy, "inline-metadata", "inline math baseline query");
      notEqual(blockThenInline.rawKey, first.rawKey, "block vs inline presentation key");
      const reversed = math('"E102ReverseGlyphSeed"');
      const inlineFirst = await attempt("inline-first", { display: "inline", source: reversed, ...cold });
      const blockSecond = await attempt("inline-first-block-second", { source: reversed, ...cold });
      equal(blockSecond.record.compiled[0].baselinePolicy, "none", "block has no inline baseline query");
      notEqual(inlineFirst.rawKey, blockSecond.rawKey, "inline vs block presentation key");
      const rawSecond = await attempt("math-first-raw-second", { source: raw(body), ...cold });
      equal(rawSecond.context.source, first.context.source, "raw/math body identity");
      assert(rawSecond.context.mode === "raw" && first.context.mode === "math", "raw/math key lost its discriminator");
      const inverseBody = '"E102RawFirstSeed"';
      const rawFirst = await attempt("raw-first", { source: raw(inverseBody), ...cold });
      const mathSecond = await attempt("raw-first-math-second", { source: math(inverseBody), ...cold });
      equal(rawFirst.context.source, mathSecond.context.source, "raw-first/math body identity");
      notEqual(rawFirst.rawKey, mathSecond.rawKey, "raw vs math presentation key");

      const beforeTheme = { service: state.service, records: state.records.length };
      const themedPath = same.svg.querySelector(".outline_glyph path, path.outline_glyph");
      assert(themedPath, "missing cached SVG path using the host glyph paint policy");
      same.wrapper.style.setProperty("--b3-graph-doc-point", "rgb(171, 23, 41)");
      const red = getComputedStyle(themedPath).fill;
      same.wrapper.style.setProperty("--b3-graph-doc-point", "rgb(23, 87, 155)");
      const blue = getComputedStyle(themedPath).fill;
      equal(red, "rgb(171, 23, 41)", "first host theme color propagation");
      equal(blue, "rgb(23, 87, 155)", "second host theme color propagation");
      await wait(120);
      equal(state.service, beforeTheme.service, "host paint variable change does not call compile service");
      equal(state.records.length, beforeTheme.records, "theme does not post Worker messages");
      report.theme = { red, blue, noCompile: true };

      assert(/^\d{14}-[a-z0-9]{7}$/.test(docBId) && docBId !== docId, "second real fixture is required for document-relative isolation");
      const sizeResource = raw('#let w = int(read("e102-cache-size.txt"))\n#rect(width: w * 1pt, height: 9pt, fill: rgb("7f1629"), stroke: none)');
      const fileA = await attempt("resource-a-cold", { source: sizeResource, ...cold });
      const fileAWarm = await attempt("resource-a-new-surface-artifact-hit", { source: sizeResource, surface: "table-cell", ...artifactHit });
      const expectedPath = "/project/e102-cache-size.txt";
      const shaA = await sha256("37");
      const shaB = await sha256("79");
      equal(fileA.record.compiled[0].resources.length, 1, "fixture A real manifest size");
      equal(fileA.record.compiled[0].resources[0].virtualPath, expectedPath, "fixture A mount path");
      equal(fileA.record.compiled[0].resources[0].sha256, shaA, "fixture A attached digest");
      equal(fileAWarm.record.width, fileA.record.width, "resource-bearing warm output width");
      for (const wrapper of wrappers) wrapper.remove();
      assert(typeof window.openFileByURL === "function", "native second document navigation unavailable");
      window.openFileByURL(`siyuan://blocks/${docBId}?focus=1`);
      root = await ready(docBId);
      const fileB = await attempt("resource-b-same-relative-name", { source: sizeResource, ...cold });
      equal(fileB.record.compiled[0].resources.length, 1, "fixture B real manifest size");
      equal(fileB.record.compiled[0].resources[0].virtualPath, expectedPath, "fixture B mount path");
      equal(fileB.record.compiled[0].resources[0].sha256, shaB, "fixture B attached digest");
      assert(fileB.record.width > 2 * fileA.record.width, "distinct file bytes must produce visibly distinct box widths");
      notEqual(fileB.rawKey, fileA.rawKey, "document-local resource identity");
      equal(JSON.stringify(fileB.context), JSON.stringify(fileA.context), "base context independent of resource bytes");
      report.resources = { reference: expectedPath, shaA, shaB, widthA: fileA.record.width, widthB: fileB.record.width };
      report.initializations = state.records.filter((message) => message.kind === "initialize");
      equal(report.initializations.length, 1, "one actual Typst worker initialization");
      report.totals = { service: state.service, compile: state.records.filter((message) => message.kind === "compile").length };
      report.passed = true;
    } catch (error) {
      report.error = error instanceof Error ? error.message : String(error);
      report.counters = state ? { service: state.service, kinds: state.records.map((message) => message.kind) } : null;
    } finally {
      for (const wrapper of wrappers) wrapper.remove();
      state?.restore();
    }
    return report;
  }
  return { install, run };
})()
