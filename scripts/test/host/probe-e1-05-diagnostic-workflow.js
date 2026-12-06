// Opt-in patched Web fixture only. Observe genuine Worker messages and replay the
// native host's mathRender on the exact mounted block; never invoke an editor save.
(() => {
  if (location.protocol !== "http:" || location.hostname !== "127.0.0.1" ||
      location.pathname !== "/stage/build/desktop/" || window.__e105Diagnostics) return;
  const pluginName = "siyuan-typst-plugin-next";
  const workerUrl = `${location.origin}/plugins/${pluginName}/typst-worker.mjs`;
  const warningText = "unknown font family: e1warningprobe-571fbc1e";
  const warning = 'a + #text(font: "e1warningprobe-571fbc1e")[x]';
  const unknown = "a + b\nc + \u{1D54F} + nope4";
  const unknownText = "unknown variable: nope4";
  const unknownRange = "2:9-2:14"; // 1-based, Unicode code points, not UTF-16.
  const marker = '<img src="e105-marker">';
  const panic = `a + #panic(${JSON.stringify(marker)})`;
  // Typst prints panic arguments in debug form, including escaped inner quotes.
  const panicText = `panicked with: ${JSON.stringify(marker)}`;
  const corrected = "a + b + c + d + e + f + g";
  const seed = "\\t{ a+b }";
  const controlSource = "\\frac{1}{2}";
  const diag = "data-typst-diagnostic";
  const idPattern = /^\d{14}-[a-z0-9]{7}$/;
  const workload = { warning, unknown, panic, corrected };
  const requireThat = (condition, message) => { if (!condition) throw new Error(message); };
  const nextTick = () => new Promise((resolve) => setTimeout(resolve, 25));
  const visible = (node) => {
    if (!node?.isConnected) return false;
    const bounds = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    return bounds.width > 0 && bounds.height > 0 && style.visibility === "visible" && style.display !== "none";
  };

  const events = [];
  const listenerCleanups = [];
  let actor = 0;
  let overflow = false;
  let nativeMethod = null;
  let started = false;
  const record = (row) => {
    if (events.length < 100) events.push({ seq: events.length + 1, ...row });
    else overflow = true;
  };
  const NativeWorker = window.Worker;
  function Worker(url, options) {
    // Forward the original arguments and constructor semantics. No interception of
    // readiness, traffic, transfers, error handling, timing, or delivered results.
    const worker = Reflect.construct(NativeWorker, arguments, new.target);
    if (new URL(url, location.href).href !== workerUrl) return worker;
    const current = ++actor;
    record({ kind: "worker", actor: current, url: workerUrl, type: options?.type ?? null });
    const pending = new Map();
    const send = worker.postMessage;
    const key = (m, jobId) => JSON.stringify([m.workerInstanceId, m.generation, jobId]);
    const receive = (event) => {
      const m = event.data;
      if (!event.isTrusted || m?.protocolVersion !== 1 || m.kind !== "result") return;
      const tuple = key(m, m.jobId);
      const request = pending.get(tuple);
      if (!request) return;
      pending.delete(tuple);
      const outcome = m.outcome;
      const box = outcome?.artifact?.pages?.[0]?.viewBox;
      record({ kind: "result", actor: current, tuple, caseName: request.caseName,
        diagnostics: outcome?.diagnostics ?? [], outcome: outcome?.type ?? null, wireCacheHit: outcome?.cache?.hit ?? null,
        hasArtifact: !!outcome?.artifact, format: outcome?.artifact?.format ?? null,
        geometry: box ? { width: box.width, height: box.height } : null });
    };
    const postMessage = function (m) {
      const dispatched = Reflect.apply(send, this, arguments);
      if (m?.protocolVersion === 1 && m.kind === "compile") {
        const context = m.job?.context;
        const caseName = Object.keys(workload).find((name) => context?.source?.includes(workload[name]));
        if (caseName) {
          const tuple = key(m, m.job.jobId);
          const request = { kind: "compile", actor: current, tuple, caseName, mode: context.mode,
            display: context.display, format: context.format, program: context.source };
          pending.set(tuple, request);
          record(request);
        }
      }
      return dispatched;
    };
    worker.addEventListener("message", receive);
    worker.postMessage = postMessage;
    listenerCleanups.push(() => {
      worker.removeEventListener("message", receive);
      if (worker.postMessage === postMessage) worker.postMessage = send;
    });
    return worker;
  }
  Object.setPrototypeOf(Worker, NativeWorker);
  Worker.prototype = NativeWorker.prototype;
  window.Worker = Worker;

  function captureNative(requireSiyuan) {
    // Called by the non-pausing CDP condition in the installed plugin's CJS wrapper,
    // where require is the native host's plugin API loader, not a window shim.
    if (nativeMethod !== null || typeof requireSiyuan !== "function") return;
    const owner = requireSiyuan("siyuan")?.ProtyleMethod;
    if (typeof owner?.mathRender === "function") nativeMethod = { owner, fn: owner.mathRender };
  }

  function readPreview(target) {
    const previews = [...target.querySelectorAll("[data-typst-preview]")];
    const root = previews[0]?.shadowRoot;
    const svg = root?.firstElementChild?.localName === "svg" ? root.firstElementChild : null;
    const panels = [...(root?.children ?? [])].filter((n) => n.localName === "div" && n.hasAttribute(diag));
    const panel = panels[0] ?? null;
    const bounds = svg?.getBoundingClientRect();
    const box = svg?.viewBox.baseVal;
    return { svg, panel, evidence: {
      previewCount: previews.length, svgCount: [...(root?.children ?? [])].filter((n) => n.localName === "svg").length,
      panelCount: panels.length, panelStatus: panel?.getAttribute(diag) ?? null,
      panelVisible: visible(panel), lines: panel ? [...panel.children].map((line) => line.textContent) : [],
      stale: svg?.getAttribute(diag) ?? null, svgVisible: visible(svg),
      geometry: box ? { width: box.width, height: box.height } : null,
      bounds: bounds ? { width: bounds.width, height: bounds.height } : null,
      renderKey: target.getAttribute("data-render-typst"), hostRenderMarker: target.hasAttribute("data-render"),
      fallback: target.getAttribute("data-typst-katex-fallback"), katex: !!target.querySelector(".katex"),
      imageElements: (root?.querySelectorAll("img").length ?? 0) + target.querySelectorAll("img").length,
    } };
  }

  function warningUserRange(program, range) {
    if (range == null) return null;
    const parts = /^(\d+):(\d+)-(\d+):(\d+)$/.exec(range);
    const offset = program.indexOf(warning);
    requireThat(parts && offset >= 0, "Malformed Worker warning range or source");
    const [sl, sc, el, ec] = parts.slice(1).map(Number);
    const prefix = program.slice(0, offset).split("\n");
    const line = prefix.length - 1;
    const col = [...prefix.at(-1)].length;
    requireThat(sl === line && el === line && sc >= col && ec >= sc && ec <= col + [...warning].length,
      "Worker warning range is outside the exact user source");
    return `1:${sc - col + 1}-1:${ec - col + 1}`;
  }

  async function run({ origin, docId, fixtureIds, expected }) {
    const result = { passed: false, failure: null, sourceEdits: "mounted DOM attribute only", baseline: null, steps: [], worker: [] };
    let target;
    let seedSource;
    try {
      requireThat(!started && location.origin === origin && idPattern.test(docId) && fixtureIds.length === 2 &&
        new Set(fixtureIds).size === 2 && fixtureIds.every((id) => id !== docId && idPattern.test(id)), "Fresh isolated fixture IDs required");
      started = true;
      requireThat(nativeMethod && nativeMethod.owner.mathRender === nativeMethod.fn, "Native SiYuan plugin API mathRender unavailable");
      const take = () => window.__e1RegistrySnapshot(origin, docId, fixtureIds);
      const baseline = take();
      const ok = baseline?.math.find((row) => row.id === expected.id && row.node === expected.node);
      const other = baseline?.math.find((row) => row.id !== expected.id);
      requireThat(baseline?.matchingRoots === 1 && baseline.mode === "typst-first" && baseline.math.length === 2 &&
        baseline.trace.length === expected.traceLength && ok?.source === seed && other?.source === controlSource && other.katexVisible,
      "Native diagnostic workflow requires the verified E1-01 baseline");
      const findBlock = (id) => {
        const nodes = [...document.querySelectorAll(`.protyle-wysiwyg [data-type="NodeMathBlock"][data-node-id="${CSS.escape(id)}"]`)].filter(visible);
        requireThat(nodes.length === 1, `Expected exactly one visible fixture block: ${id}`);
        return nodes[0];
      };
      const located = findBlock(ok.id);
      const control = findBlock(other.id);
      const controlKatex = control.querySelector(".katex");
      const controlMarker = control.getAttribute("data-render");
      const controlFallback = control.getAttribute("data-typst-katex-fallback");
      const controlContent = controlKatex?.outerHTML;
      const root = located.closest(".protyle-wysiwyg");
      requireThat(root && control.closest(".protyle-wysiwyg") === root && located.getAttribute("data-content") === seed,
        "Exact same-editor successful and KaTeX control blocks required");
      target = located;
      seedSource = seed;
      const initial = readPreview(target);
      result.baseline = { node: ok.node, id: ok.id, controlId: other.id, source: seed, ...initial.evidence };
      const assertControl = () => {
        requireThat(findBlock(ok.id) === target && findBlock(other.id) === control &&
          target.closest(".protyle-wysiwyg") === root && control.closest(".protyle-wysiwyg") === root &&
          control.getAttribute("data-content") === controlSource && control.getAttribute("data-render") === controlMarker &&
          control.getAttribute("data-typst-katex-fallback") === controlFallback &&
          control.querySelector(".katex") === controlKatex && controlKatex.outerHTML === controlContent && visible(controlKatex) &&
          !control.querySelector("[data-typst-preview]"), "Native KaTeX control or mounted target was disturbed");
      };
      const assertCurrentSvg = (e) => {
        requireThat(e.previewCount === 1 && e.svgCount === 1 && e.svgVisible && e.geometry.width > 0 && e.geometry.height > 0 &&
          e.renderKey && e.hostRenderMarker && e.fallback === null && !e.katex && e.imageElements === 0,
        "Expected one positive-geometry native Typst preview and no KaTeX/fallback/image");
      };
      assertCurrentSvg(initial.evidence);
      requireThat(initial.evidence.panelCount === 0 && initial.evidence.stale === null, "Baseline SVG is not clean");
      let lastClaim = baseline.trace.filter((e) => e.id === ok.id && e.stage === "claim").at(-1).call;

      async function replay(stage, source, workerCase) {
        assertControl();
        const traceStart = take().trace.length;
        const workerStart = events.length;
        const step = { stage, source, registry: [], worker: [], dom: null };
        result.steps.push(step);
        target.setAttribute("data-content", source);
        // E1-02 native replay pattern: clear only the host short circuit, keep
        // the owned preview, and let the trusted adapter create the real claim.
        target.removeAttribute("data-render");
        let rejected;
        const native = Reflect.apply(nativeMethod.fn, nativeMethod.owner,
          [target, undefined, false, { surface: "editor", rootID: docId, docMode: "editable" }]);
        Promise.resolve(native).catch((error) => { rejected = error; });
        const deadline = performance.now() + 10000;
        let view;
        do {
          requireThat(!rejected, `Native mathRender rejected: ${rejected?.message ?? rejected}`);
          const snapshot = take();
          requireThat(snapshot?.trace.length < 256 && !overflow, "Registry or Worker evidence reached its cap");
          step.registry = snapshot.trace.slice(traceStart);
          step.worker = events.slice(workerStart);
          view = readPreview(target);
          step.dom = view.evidence;
          if (step.registry.some((e) => ["release", "fallback-batch", "katex-render"].includes(e.stage))) {
            throw new Error(`${stage} unexpectedly entered the native KaTeX fallback`);
          }
          if (step.registry.some((e) => e.stage === "visible")) break;
          await nextTick();
        } while (performance.now() < deadline);
        const [claim, claimRecord, rendered] = step.registry;
        requireThat(step.registry.map((e) => e.stage).join(",") === "claim,claim-record,render-result,visible" &&
          claim.call !== null && claim.call !== lastClaim && claim.detail === `${pluginName}/${pluginName}` &&
          claimRecord.detail === claim.detail && rendered.detail === true &&
          step.registry.every((e) => e.id === ok.id && e.node === ok.node && e.source === source && e.call === claim.call),
        `${stage} did not complete exactly one new native registry claim on the same node/source`);
        lastClaim = claim.call;
        requireThat(target.getAttribute("data-content") === source, "Live formula source changed during native replay");
        assertControl();
        assertCurrentSvg(step.dom);
        if (workerCase) {
          const [sent, received] = step.worker;
          requireThat(step.worker.length === 2 && sent.kind === "compile" && received.kind === "result" &&
            sent.caseName === workerCase && received.caseName === workerCase && sent.mode === "document" &&
            sent.display === "block" && sent.format === "svg" && sent.actor === received.actor && sent.tuple === received.tuple,
          `${stage} did not receive its exact trusted Worker result`);
        } else requireThat(step.worker.length === 0, "Restoring the seed dispatched an unexpected probe workload");
        return { ...view, step, wire: step.worker[1] };
      }
      const explicit = (source) => `\\t{${source}}`;
      const assertSuccess = ({ wire }) => {
        requireThat(wire.outcome === "success" && wire.format === "svg" && wire.geometry?.width > 0 && wire.geometry?.height > 0,
          "Worker did not return a real positive-geometry SVG success");
      };
      const assertError = ({ step, wire, svg }, lastGood, message, range) => {
        step.retainedLastGoodSvg = svg === lastGood;
        requireThat(wire.outcome === "compile-error" && !wire.hasArtifact &&
          wire.diagnostics.some((d) => d.severity === "error" && d.message.includes(message)), "Expected genuine Worker compile-error without an artifact");
        requireThat(step.retainedLastGoodSvg && step.dom.stale === "stale-preview" && step.dom.panelCount === 1 &&
          step.dom.panelStatus === "compile-error" && step.dom.panelVisible && step.dom.lines.some((line) =>
            line.startsWith(range ? `[error] <用户公式 ${range}>: ` : "[error]") && line.includes(message)),
        "Error panel did not coexist with the same stale last-good SVG or lost the literal/mapped diagnostic");
      };
      const warned = await replay("warning", explicit(warning), "warning");
      assertSuccess(warned);
      const warningEntry = warned.wire.diagnostics.find((d) => d.severity === "warning" && d.message === warningText);
      requireThat(warningEntry && warned.wire.diagnostics.every((d) => d.severity !== "error"), "Missing genuine warning-only Worker diagnostic");
      const userRange = warningUserRange(warned.step.worker[0].program, warningEntry.range);
      warned.step.userRange = userRange;
      requireThat(warned.svg !== initial.svg && warned.step.dom.renderKey !== initial.evidence.renderKey &&
        warned.step.dom.stale === null && warned.step.dom.panelCount === 1 && warned.step.dom.panelStatus === "warning" &&
        warned.step.dom.panelVisible && warned.step.dom.lines.some((line) =>
          line.startsWith(userRange ? `[warning] <用户公式 ${userRange}>: ` : "[warning] ") && line.endsWith(warningText)) &&
        !warned.step.dom.lines.some((line) => line.startsWith("[error]")), "Current SVG and warning were not visible together without stale/fallback");

      const failed = await replay("unknown-variable", explicit(unknown), "unknown");
      failed.step.expectedUserRange = unknownRange;
      assertError(failed, warned.svg, unknownText, unknownRange);
      const markup = await replay("literal-markup", explicit(panic), "panic");
      assertError(markup, warned.svg, panicText);
      const literalLine = [...markup.panel.children].find((line) => line.textContent.includes(panicText));
      requireThat(literalLine && literalLine.childNodes.length === 1 && literalLine.firstChild.nodeType === Node.TEXT_NODE &&
        !markup.panel.querySelector("img"), "Panic marker is not exclusively literal diagnostic text");
      markup.step.literalTextNode = true;

      const recovered = await replay("corrected", explicit(corrected), "corrected");
      assertSuccess(recovered);
      requireThat(recovered.svg !== warned.svg && recovered.step.dom.renderKey !== markup.step.dom.renderKey &&
        recovered.step.dom.stale === null && recovered.step.dom.panelCount === 0 && recovered.wire.diagnostics.length === 0,
      "Correcting the formula did not produce a new clean SVG");
      const retried = await replay("reenter-unknown-variable", explicit(unknown), "unknown");
      retried.step.expectedUserRange = unknownRange;
      assertError(retried, recovered.svg, unknownText, unknownRange);
      requireThat(retried.step.dom.renderKey === failed.step.dom.renderKey && retried.wire.tuple !== failed.wire.tuple,
        "Same failing key did not recompile independently without reusing the old last-good SVG");
      const restored = await replay("restore-seed", seed);
      requireThat(restored.svg !== recovered.svg && restored.step.dom.panelCount === 0 && restored.step.dom.stale === null,
        "Original live formula source did not return to a clean SVG");
      await nextTick();
      assertControl();
      const settled = take();
      requireThat(settled.trace.length === baseline.trace.length + result.steps.length * 4 &&
        events.filter((e) => e.kind === "worker").length === 1 && events[0]?.type === "module" && !overflow,
      "Unexpected additional native claim, fallback or Worker restart");
      result.controlUnchanged = true;
      result.passed = true;
    } catch (error) {
      result.failure = error?.message ?? String(error);
    } finally {
      if (target && target.getAttribute("data-content") !== seedSource) target.setAttribute("data-content", seedSource);
      if (window.Worker === Worker) window.Worker = NativeWorker;
      listenerCleanups.forEach((cleanup) => cleanup());
      result.worker = events.slice();
    }
    return result;
  }

  window.__e105Diagnostics = { captureNative, run, hasNative: () => nativeMethod !== null };
})();
