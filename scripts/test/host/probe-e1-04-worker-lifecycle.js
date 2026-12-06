// Isolated Linux Electron only: production Worker timers, untouched clock and real Typst outcomes.
(() => {
  const key = "__e104WorkerLifecycle";
  const base = "/plugins/siyuan-typst-plugin-next/";
  const jobTag = /E104_(?:HARD_TIMEOUT|ROTATE_\d+|CREATE_FAIL|RECOVER|INIT_SLOW)/;
  const assert = (value, label) => { if (!value) throw new Error(label); };
  const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  async function until(read, label, timeout = 7000) {
    const started = performance.now();
    while (performance.now() - started < timeout) {
      const result = read();
      if (result) return result;
      await delay(20);
    }
    throw new Error(`timed out: ${label}`);
  }
  function install() {
    assert(!globalThis[key] && location.hostname === "127.0.0.1", "fresh loopback fixture required");
    const native = Worker;
    const nativeFetch = globalThis.fetch;
    const nativeAdd = EventTarget.prototype.addEventListener;
    const events = [];
    const byKey = new Map();
    const assetReads = [];
    let actor = 0;
    let inFlight = null;
    let heldOriginal = null;
    let failNextConstruction = false;
    let holdNextAsset = false;
    let releaseAssetBody = null;
    const record = (kind, extra = {}) => {
      assert(events.length < 2500, "worker probe trace budget");
      const item = { kind, seq: events.length + 1, time: performance.now(), ...extra };
      events.push(item);
      return item;
    };
    const identity = (a, m, id = m.jobId) => ({ actor: a, workerInstanceId: m.workerInstanceId, generation: m.generation, jobId: id ?? null });
    const idOf = (i) => [i.actor, i.workerInstanceId, i.generation, i.jobId].join("/");
    const fetchProbe = async function (input, options) {
      const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url, location.href);
      const asset = url.origin === location.origin && url.pathname.startsWith(base) ? url.pathname.slice(base.length) : "";
      const watch = asset.startsWith("fonts/") || asset.startsWith("wasm/");
      const result = await Reflect.apply(nativeFetch, this, [input, options]);
      if (!watch) return result;
      assetReads.push({ path: asset, status: result.status, mime: result.headers.get("content-type"), url: result.url });
      if (holdNextAsset) {
        holdNextAsset = false;
        const nativeBody = result.arrayBuffer;
        result.arrayBuffer = async function () {
          const bytes = await Reflect.apply(nativeBody, this, []);
          assert(options?.signal && !options.signal.aborted && !releaseAssetBody, "cold asset read requires a live native session signal");
          record("asset-body-held", { path: asset, actualByteLength: bytes.byteLength, status: result.status });
          options.signal.addEventListener("abort", () => record("asset-signal-abort", { path: asset }), { once: true });
          // The HTTP body is real and already arrived. Withhold its delivery to the client,
          // even at abort, until recovery proves the obsolete session cannot commit it.
          await new Promise((resolve) => { releaseAssetBody = resolve; });
          record("asset-body-released", { path: asset, aborted: options.signal.aborted, actualByteLength: bytes.byteLength });
          return bytes;
        };
      }
      return result;
    };
    const wrapper = function Worker(url, options) {
      assert(new.target, "Worker must be constructed with new");
      const resolved = new URL(url, location.href);
      if (resolved.origin !== location.origin || resolved.pathname !== `${base}typst-worker.mjs`) return new native(url, options);
      if (failNextConstruction) {
        failNextConstruction = false;
        record("injected-constructor-failure", { url: resolved.href, subsequentActor: actor + 1 });
        throw new Error("isolated E1-04 rotation constructor failure");
      }
      const worker = new native(url, options);
      const current = ++actor;
      const send = worker.postMessage;
      const stop = worker.terminate;
      record("worker-constructor", { actor: current, url: resolved.href, type: options?.type ?? "classic" });
      nativeAdd.call(worker, "message", (event) => {
        const m = event.data;
        if (!event.isTrusted || m?.protocolVersion !== 1) return;
        const envelope = identity(current, m);
        if (m.kind === "ready") record("worker-ready", envelope);
        if (m.kind !== "result") return;
        const id = idOf(envelope);
        const tag = byKey.get(id);
        const { width, height } = m.outcome?.artifact?.pages?.[0]?.viewBox ?? {};
        record("worker-result", { ...envelope, tag, outcome: m.outcome?.type, width: width ?? null, height: height ?? null });
        if (current === 1 && tag === "E104_HARD_TIMEOUT" && heldOriginal === null) {
          event.stopImmediatePropagation();
          heldOriginal = envelope;
          record("worker-result-withheld", { ...envelope, tag });
          return;
        }
        if (inFlight !== id) record("serial-violation", { waiting: inFlight, received: id });
        inFlight = null;
      }, true);
      worker.postMessage = function (...args) {
        const m = args[0];
        const known = m?.protocolVersion === 1;
        // Capture the actual manifest before postMessage transfers its buffers.
        const manifest = known && m.kind === "initialize" ? m.assets.map((entry) => ({ virtualPath: entry.virtualPath,
          sha256: entry.sha256, actualByteLength: entry.payload.bytes.byteLength, sizeBytes: entry.sizeBytes, role: entry.role })) : null;
        const result = Reflect.apply(send, this, args);
        if (manifest) record("worker-initialize", { ...identity(current, m), assetBaseUrl: m.assetBaseUrl, manifest });
        if (known && m.kind === "compile") {
          const envelope = identity(current, m, m.job.jobId);
          const id = idOf(envelope);
          if (inFlight !== null) record("serial-violation", { waiting: inFlight, dispatched: id });
          inFlight = id;
          const tag = String(m.job.context.source).match(jobTag)?.[0] ?? null;
          byKey.set(id, tag);
          record("worker-compile", { ...envelope, tag });
        }
        if (known && m.kind === "cancel") record("worker-cancel", identity(current, m));
        return result;
      };
      worker.terminate = function () {
        const result = Reflect.apply(stop, this, []);
        record("worker-terminate", { actor: current, pending: inFlight });
        // The owner can now create another Worker, but not while an old job still owns the lane.
        inFlight = null;
        return result;
      };
      return worker;
    };
    Object.setPrototypeOf(wrapper, native);
    wrapper.prototype = native.prototype;
    globalThis.Worker = wrapper;
    globalThis.fetch = fetchProbe;
    Object.defineProperty(globalThis, key, { configurable: true, value: {
      events, assetReads, mark: (stage) => record("mark", { stage }), failNext: () => { failNextConstruction = true; },
      holdOneAssetBody() {
        assert(!holdNextAsset && !releaseAssetBody && assetReads.length === 0, "asset delay only applies to a cold first request");
        holdNextAsset = true;
      },
      releaseHeldAsset() {
        assert(releaseAssetBody, "no pending native asset body to release");
        const release = releaseAssetBody;
        releaseAssetBody = null;
        release();
      },
      restore() {
        releaseAssetBody?.();
        if (globalThis.Worker === wrapper) globalThis.Worker = native;
        if (globalThis.fetch === fetchProbe) globalThis.fetch = nativeFetch;
        delete globalThis[key];
      },
    } });
    return { installed: globalThis.Worker === wrapper && globalThis.fetch === fetchProbe };
  }
  const visible = (node) => {
    const rect = node?.getBoundingClientRect();
    return !!rect && rect.width > 0 && rect.height > 0 && getComputedStyle(node).visibility === "visible";
  };
  async function run({ docId, initialization = false }) {
    const state = globalThis[key];
    const report = { passed: false, error: null, docId, trace: [], assetReads: [] };
    let wrapper;
    try {
      assert(state && /^\d{14}-[a-z0-9]{7}$/.test(docId), "verified native fixture required");
      const editors = [...document.querySelectorAll('.protyle[data-node-id]')].filter((node) => node.dataset.nodeId === docId && visible(node));
      const bodies = editors.flatMap((editor) => [...editor.querySelectorAll(".protyle-wysiwyg")])
        .filter((root) => visible(root) && visible(root.querySelector('[data-content="c+d"] .katex')));
      assert(bodies.length === 1 && window.__typstNextRenderMode?.get() === "katex-first", "native KaTeX control required before injecting a Typst candidate");
      assert(state.events.length === 0 && state.assetReads.length === 0, "opening the KaTeX-only document initialized Typst");
      report.katexCold = { workerConstructs: 0, wasmRequests: 0, fontRequests: 0, nativeVisible: true };
      const node = document.createElement("div");
      node.className = "render-node";
      node.setAttribute("data-type", "NodeMathBlock");
      node.append(document.createElement("div"));
      wrapper = document.createElement("div");
      wrapper.setAttribute("contenteditable", "false");
      wrapper.append(node);
      const setSource = (tag, width) => node.setAttribute("data-content", `\\traw{// ${tag}\n#rect(width: ${width}pt, height: 9pt, fill: red, stroke: none)}`);
      const first = (kind, filter = () => true) => state.events.find((e) => e.kind === kind && filter(e));
      const all = (kind, filter = () => true) => state.events.filter((e) => e.kind === kind && filter(e));
      const output = () => node.querySelector("[data-typst-preview]")?.shadowRoot;
      const checkSvg = (width) => {
        const svg = output()?.querySelector("svg");
        if (!visible(svg) || svg.viewBox.baseVal.width !== width || output().querySelector("[data-typst-diagnostic]")) return null;
        return { width: svg.viewBox.baseVal.width, height: svg.viewBox.baseVal.height };
      };
      if (initialization) {
        const controls = [];
        report.initialization = { controls, held: null, terminating: null, recovery: null };
        state.holdOneAssetBody();
        setSource("E104_INIT_SLOW", 67);
        bodies[0].prepend(wrapper);
        const held = report.initialization.held = await until(() => first("asset-body-held"), "real first font/WASM body gated", 20000);
        const started = first("worker-constructor", (e) => e.actor === 1);
        assert(started && held.status === 200 && held.actualByteLength > 0 && started.seq < held.seq,
          "asset gate did not hold a real cold native Worker initialization body");
        for (const boundary of [35000, 90000, 150000]) {
          await delay(Math.max(0, started.time + boundary - performance.now()));
          const observation = { elapsedMs: Math.round(performance.now() - started.time),
            nativeKatexVisible: visible(bodies[0].querySelector('[data-content="c+d"] .katex')),
            workerConstructs: all("worker-constructor").length, workerInitializes: all("worker-initialize").length,
            dispatchedJobs: all("worker-compile").length, prematureSvg: !!output()?.querySelector("svg"),
            prematureDiagnostic: !!output()?.querySelector("[data-typst-diagnostic]") };
          assert(observation.elapsedMs >= boundary - 20 && observation.nativeKatexVisible && observation.workerConstructs === 1 &&
            observation.workerInitializes === 0 && observation.dispatchedJobs === 0 && !observation.prematureSvg && !observation.prematureDiagnostic,
          `cold initialization did not wait without blocking the native document at ${boundary}ms`);
          controls.push(observation);
        }
        const terminated = report.initialization.terminating = await until(() => first("worker-terminate", (e) => e.actor === 1), "real 180s initialization watchdog", 55000);
        const elapsedMs = report.initialization.elapsedMs = Math.round(terminated.time - started.time);
        const abort = report.initialization.aborted = first("asset-signal-abort", (e) => e.path === held.path);
        assert(elapsedMs >= 179000 && elapsedMs < 196000 && abort && abort.seq < terminated.seq && terminated.pending === null,
          "cold watchdog did not abort and terminate the first Worker at the 180s initialization budget");
        const recovery = await until(() => first("worker-compile", (e) => e.actor === 2), "automatic initialization retry starts the original compile", 15000);
        const recovered = await until(() => checkSvg(67), "visible 67pt SVG after cold retry");
        assert(recovery.tag === "E104_INIT_SLOW" && recovery.generation === 2 && all("worker-constructor").length === 2,
          "one automatic cold retry must produce the original formula under a new generation");
        assert(state.assetReads.length === 26 && state.assetReads.filter(({ path }) => path === held.path).length === 2 &&
          all("worker-initialize").length === 1 && all("worker-ready").length === 1 && all("worker-compile").length === 1,
        "late first asset must refetch once on retry and never initialize the retired Worker");
        state.releaseHeldAsset();
        const late = await until(() => first("asset-body-released"), "release exact old response body after recovery");
        await delay(150);
        assert(late.aborted && late.actualByteLength === held.actualByteLength && all("worker-initialize").length === 1 &&
          all("worker-compile").length === 1 && checkSvg(67) && !first("serial-violation"), "old frozen body wrote into the replacement session");
        report.initialization.recovery = { recovered, dispatched: recovery, releasedLate: late };
        report.passed = true;
        return report;
      }
      setSource("E104_HARD_TIMEOUT", 41);
      bodies[0].prepend(wrapper);
      const sent = await until(() => first("worker-compile"), "cold Typst Worker dispatch", 20000);
      const withheld = await until(() => first("worker-result-withheld"), "withhold real successful Worker outcome");
      const original = first("worker-result", (event) => event.actor === withheld.actor && event.jobId === withheld.jobId);
      assert(!checkSvg(41) && withheld.actor === 1 && withheld.jobId === sent.jobId && original?.outcome === "success" &&
        original.workerInstanceId === sent.workerInstanceId && original.generation === sent.generation && original.width === 41 && original.height === 9,
        "withheld cold result is not the exact native 41×9 success of the first request");
      const terminated = await until(() => first("worker-terminate", (e) => e.actor === 1), "native hard timeout terminate", 40000);
      const elapsedMs = Math.round(terminated.time - sent.time);
      assert(elapsedMs >= 29000 && elapsedMs < 38000 && !first("worker-cancel"), "expected unmodified 30s job timeout, not a consumer cancellation");
      const retry = await until(() => first("worker-compile", (e) => e.actor === 2), "automatic retry on next generation", 15000);
      assert(retry.generation === sent.generation + 1 && retry.workerInstanceId !== sent.workerInstanceId && retry.tag === sent.tag && retry.jobId > sent.jobId,
        "recovery must be an automatic retry for the exact source on a fresh Worker session");
      const retrySvg = await until(() => checkSvg(41), "automatic retry SVG");
      report.timeout = { sent, withheld, terminated, elapsedMs, retry, svg: retrySvg };
      assert(state.assetReads.length === 25, "initial assets were missing, duplicated or refetched on retry");
      for (let i = 1; i < 400; i += 1) {
        const tag = `E104_ROTATE_${i}`;
        const width = i % 2 === 0 ? 47 : 43;
        setSource(tag, width);
        await until(() => first("worker-result", (e) => e.tag === tag && e.actor === 2 && e.outcome === "success") && checkSvg(width), `rotation qualifying compile ${i}`);
      }
      const qualifying = all("worker-result", (e) => e.actor === 2 && e.outcome === "success");
      assert(qualifying.length === 400 && all("worker-terminate").length === 1, "rotation boundary is not exactly 400 successful native outcomes");
      state.failNext();
      setSource("E104_CREATE_FAIL", 51);
      const replacementFailure = await until(() => first("injected-constructor-failure"), "automatic replacement constructor reached");
      const rotateTermination = first("worker-terminate", (e) => e.actor === 2);
      assert(rotateTermination && rotateTermination.seq > qualifying.at(-1).seq && rotateTermination.seq < replacementFailure.seq,
        "normal rotation must natively terminate the old Worker before replacement");
      let missingDiagnostic = null;
      const diagnostic = await until(() => {
        const diag = output()?.querySelector('[data-typst-diagnostic="infrastructure-error"]');
        return diag?.textContent?.trim() || null;
      }, "explicit failure on replacement constructor error", 3000).catch((error) => {
        missingDiagnostic = error.message;
        return null;
      });
      assert(!first("worker-compile", (e) => e.tag === "E104_CREATE_FAIL") && !first("worker-constructor", (e) => e.actor === 3),
        "failed rotation created or dispatched unexpected job");
      await delay(400); // allow the independent CDP target sampler to observe the live app with no plugin Worker
      setSource("E104_RECOVER", 59);
      const recovered = await until(() => first("worker-compile", (e) => e.tag === "E104_RECOVER" && e.actor === 3), "explicit next render boots a fresh worker");
      assert(recovered.generation === retry.generation + 1 && recovered.workerInstanceId !== retry.workerInstanceId && recovered.jobId > retry.jobId,
        "recovery must advance Worker tuple without resetting active document");
      const lastSvg = await until(() => checkSvg(59), "recovered Typst output");
      assert(!first("serial-violation") && all("worker-constructor").length === 3 && all("worker-ready").length === 3 &&
        state.assetReads.length === 25 && all("worker-initialize").every((event) => event.manifest.length === 25),
        "Worker showed overlapping protocol work or unexpected resource/initialization counts");
      assert(visible(bodies[0].querySelector('[data-content="c+d"] .katex')), "stock KaTeX control was disturbed by Worker recovery");
      report.rotation = { completedBeforeReplacement: qualifying.length, lastQualifying: qualifying.at(-1), rotateTermination, replacementFailure,
        diagnostic, missingDiagnostic, recovered, svg: lastSvg, sameDocumentStillVisible: true };
      assert(diagnostic, missingDiagnostic ?? "rotation diagnostic not shown");
      report.passed = true;
    } catch (error) {
      report.error = error?.message ?? String(error);
    } finally {
      wrapper?.remove();
      report.trace = state?.events.slice() ?? [];
      report.assetReads = state?.assetReads.slice() ?? [];
      state?.restore();
    }
    return report;
  }
  return { install, run };
})()
