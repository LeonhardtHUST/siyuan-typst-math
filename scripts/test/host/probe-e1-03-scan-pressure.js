// Browser-side isolation probe: native Electron navigation + real getFile and Worker.
// No requests, compiler output, or renderer callbacks are fabricated.
(() => {
  const globalName = "__e103PressureGate";
  const workerPath = "/plugins/siyuan-typst-plugin-next/typst-worker.mjs";
  const filePattern = /e103-(?:scan|mutation)-\d{2}\.txt/g;
  const assert = (value, message) => { if (!value) throw new Error(message); };
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const round = (value) => Math.round(value * 100) / 100;
  const svgOf = (node) => node.querySelector("[data-typst-preview]")?.shadowRoot?.querySelector("svg");
  const renderedBox = (node) => {
    const svg = svgOf(node);
    const view = svg?.viewBox.baseVal;
    const box = svg?.getBoundingClientRect();
    if (!view || !box || box.width <= 0 || box.height <= 0 || getComputedStyle(svg).visibility !== "visible") return null;
    const ink = svg.getBBox();
    return { width: round(view.width), height: round(view.height), inkWidth: round(ink.width), inkHeight: round(ink.height) };
  };

  function install() {
    assert(!globalThis[globalName] && location.hostname === "127.0.0.1" && /^https?:$/.test(location.protocol),
      "fresh loopback fixture required");
    const nativeFetch = globalThis.fetch;
    const NativeWorker = globalThis.Worker;
    const events = [];
    const liveReads = new Map();
    const heldBodies = new Map();
    const refs = new Map();
    const jobs = new Map();
    const admitted = new Set();
    const firstRequests = new Map();
    let heldWorker, replayData, firstJob, limiter;
    let readId = 0, fetchPeak = 0, activePeak = 0, actor = 0;
    const record = (kind, detail = {}) => {
      const event = { seq: events.length + 1, kind, ...detail };
      events.push(event);
      return event;
    };
    const refOf = (text) => (String(text ?? "").match(filePattern) ?? []).map((name) => refs.get(name)).find(Boolean);
    const refOfNode = (node) => node instanceof Element ? refOf(node.getAttribute("data-content")) : undefined;
    const jobKey = (actor, value, jobId) => [actor, value.workerInstanceId, value.generation, jobId].join("/");
    const readCounts = () => ({ fetchLive: liveReads.size, fetchPeak, heldBodies: heldBodies.size });
    const tagged = (node, work) => {
      const ref = refOfNode(node);
      return ref ? [{ name: ref.name, cohort: ref.via, via: work.via }] : [];
    };
    const snapshot = (queues = false) => ({ ...readCounts(), activePeak, active: limiter?.counts.active ?? null,
      queued: limiter?.counts.queued ?? null,
      activeRefs: limiter ? [...limiter.active].flatMap(([node, attempt]) => tagged(node, attempt.work)) : [],
      ...(queues && limiter ? { queuedRefs: [...limiter.ordinary, ...limiter.urgent].flatMap(([node, work]) => tagged(node, work)) } : {}) });
    const state = {
      events, refs, holdBodies: true, onFirstCompile: null, error: null,
      mark: (stage) => record("mark", { stage, ...snapshot(true) }),
      held: () => [...heldBodies.keys()], snapshot,
      hasHeldResult: () => !!heldWorker,
      firstRequests,
      admission(stage, current, node, work) {
        try {
          const ref = refOfNode(node);
          if (!limiter && ref) limiter = current;
          if (!limiter || current !== limiter) {
            assert(!ref, "tagged work was dispatched through distinct admission windows");
            return;
          }
          assert(current.counts.active === current.active.size, "admission logpoint did not expose real active counter");
          activePeak = Math.max(activePeak, current.counts.active);
          if (ref && stage === "enter") {
            assert(!admitted.has(ref.name), `tagged attempt repeated: ${ref.name}`);
            admitted.add(ref.name);
            assert(node.isConnected && work.ownerRoot?.isConnected && work.display === "block" && (ref.via === "scan" || work.via === "mutation"),
              `wrong production dispatch path for ${ref.name}: ${work.via}`);
            if (ref.storedId !== null) assert(node.dataset.nodeId === ref.storedId, "scan did not enter on its persisted DOM node");
          }
          if (ref || stage !== "request") {
            const event = record(`admission-${stage}`, { ref: ref?.name ?? null, cohort: ref?.via ?? null, via: work.via, ...snapshot() });
            if (ref && stage === "request" && !firstRequests.has(ref.name)) firstRequests.set(ref.name, event);
          }
        } catch (error) { state.error ??= error.message; }
      },
      releaseBody(id) {
        const item = heldBodies.get(id);
        assert(item, `no native response body is held for request ${id}`);
        record("body-release", { id, ref: item.ref });
        item.resolve();
      },
      releaseWorker() {
        if (!heldWorker) return null;
        const { worker, data, key } = heldWorker;
        heldWorker = null;
        const release = record("worker-release", { key, ref: jobs.get(key).name });
        // Exact original trusted payload, delivered once. No synthetic artifact.
        replayData = data;
        try { worker.dispatchEvent(new MessageEvent("message", { data })); }
        finally { replayData = null; }
        return release;
      },
      restore() {
        state.onFirstCompile = null;
        state.holdBodies = false;
        for (const id of state.held()) state.releaseBody(id);
        state.releaseWorker();
        if (globalThis.fetch === fetchHook) globalThis.fetch = nativeFetch;
        if (globalThis.Worker === WorkerHook) globalThis.Worker = NativeWorker;
        delete globalThis[globalName];
      },
    };

    function fetchHook(input, init) {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      if (url.origin !== location.origin || url.pathname !== "/api/file/getFile" ||
          init?.method !== "POST" || typeof init.body !== "string") return Reflect.apply(nativeFetch, this, arguments);
      let path;
      try { path = JSON.parse(init.body)?.path; } catch { /* Not a synthetic file request. */ }
      const ref = refOf(path);
      if (!ref) return Reflect.apply(nativeFetch, this, arguments);
      const id = ++readId;
      const signal = init.signal;
      liveReads.set(id, ref.name);
      fetchPeak = Math.max(fetchPeak, liveReads.size);
      record("fetch-start", { id, ref: ref.name, path, hasSignal: signal instanceof AbortSignal, ...snapshot() });
      if (path !== ref.kernelPath) state.error ??= `wrong kernel path for ${ref.name}: ${path}`;
      if (!(signal instanceof AbortSignal)) state.error ??= `missing scan AbortSignal for ${ref.name}`;
      const onAbort = () => {
        record("fetch-abort", { id, ref: ref.name });
        heldBodies.get(id)?.reject(signal.reason);
      };
      signal?.addEventListener("abort", onAbort, { once: true });
      function finish(status) {
        heldBodies.delete(id);
        if (!liveReads.delete(id)) return;
        signal?.removeEventListener("abort", onAbort);
        record("fetch-end", { id, ref: ref.name, status, ...snapshot() });
      }
      // Preserve the native request and response, hold only delivery of its real body bytes.
      return Reflect.apply(nativeFetch, this, arguments).then((response) => {
        record("fetch-headers", { id, ref: ref.name, status: response.status, url: response.url });
        if (!response.ok || response.url !== url.href) {
          state.error ??= `unexpected native getFile response for ${ref.name}`;
          finish("http-error");
          return response;
        }
        const readNative = response.arrayBuffer.bind(response);
        Object.defineProperty(response, "arrayBuffer", { configurable: true, value: async () => {
          try {
            const bytes = await readNative();
            signal?.throwIfAborted();
            const content = new TextDecoder().decode(bytes);
            if (content !== String(ref.width)) state.error ??= `unexpected native file bytes for ${ref.name}`;
            record("body-read", { id, ref: ref.name, content, size: bytes.byteLength });
            if (state.holdBodies) {
              await new Promise((resolve, reject) => {
                heldBodies.set(id, { resolve, reject, ref: ref.name });
                record("body-held", { id, ref: ref.name, ...snapshot() });
                if (signal?.aborted) reject(signal.reason);
              });
            }
            signal?.throwIfAborted();
            finish("response-delivered");
            return bytes;
          } catch (error) { finish("body-rejected"); throw error; }
        } });
        return response;
      }).catch((error) => { finish("fetch-rejected"); throw error; });
    }

    function WorkerHook(url, options) {
      assert(new.target, "native Worker constructor requires new");
      const worker = new NativeWorker(url, options);
      const endpoint = new URL(url, location.href);
      if (endpoint.origin !== location.origin || endpoint.pathname !== workerPath) return worker;
      const id = ++actor;
      const post = worker.postMessage;
      const nativeAdd = worker.addEventListener;
      nativeAdd.call(worker, "message", (event) => {
        const data = event.data;
        if (!event.isTrusted || data?.protocolVersion !== 1 || data.kind !== "result") return;
        const key = jobKey(id, data, data.jobId);
        const job = jobs.get(key);
        if (!job) return;
        const box = data.outcome?.artifact?.pages?.[0]?.viewBox;
        record("worker-result", { key, ref: job.name, trusted: true, outcome: data.outcome?.type ?? null,
          pageCount: data.outcome?.artifact?.pages?.length ?? null,
          width: box?.width ?? null, height: box?.height ?? null,
          diagnostic: data.outcome?.diagnostic ?? null });
        if (job !== firstJob) return;
        assert(!heldWorker, "duplicate gated Worker result");
        event.stopImmediatePropagation();
        heldWorker = { worker, data, key };
      }, true);
      // Record actual deliveries in a capture listener installed before the production listener.
      nativeAdd.call(worker, "message", (event) => {
        const data = event.data;
        if (data?.protocolVersion !== 1 || data.kind !== "result") return;
        const key = jobKey(id, data, data.jobId);
        const job = jobs.get(key);
        if (job) record("worker-delivery", { key, ref: job.name, trusted: event.isTrusted, sameHeldPayload: replayData === data });
      }, true);
      worker.postMessage = function (...args) {
        const sent = Reflect.apply(post, this, args);
        const data = args[0];
        if (data?.protocolVersion === 1 && data.kind === "initialize") record("worker-init", { id, path: endpoint.pathname });
        if (data?.protocolVersion === 1 && data.kind === "compile") {
          const context = data.job.context;
          const ref = refOf(context.source);
          if (ref) {
            const key = jobKey(id, data, data.job.jobId);
            const job = { name: ref.name, key };
            if (jobs.has(key)) state.error ??= `duplicate Worker identity ${key}`;
            jobs.set(key, job);
            record("worker-compile", { ref: ref.name, key, display: context.display, resources: context.resources.map(
              ({ virtualPath, sha256, sizeBytes }) => ({ virtualPath, sha256, sizeBytes })), ...snapshot() });
            if (!firstJob) {
              firstJob = job;
              // Send the real job first. Insert connected mutations this turn,
              // before even the native Worker result can be dispatched back.
              try { state.onFirstCompile?.(); } catch (error) { state.error ??= error.message; }
            }
          }
        }
        return sent;
      };
      return worker;
    }
    Object.setPrototypeOf(WorkerHook, NativeWorker);
    WorkerHook.prototype = NativeWorker.prototype;
    globalThis.fetch = fetchHook;
    globalThis.Worker = WorkerHook;
    Object.defineProperty(globalThis, globalName, { value: state, configurable: true });
    return { installed: globalThis.fetch === fetchHook && globalThis.Worker === WorkerHook };
  }

  async function run({ docId, refs }) {
    const state = globalThis[globalName];
    const report = { passed: false, docId, stages: {}, renders: {}, error: null };
    const nodes = new Map();
    const wrappers = [];
    const events = (kind) => state.events.filter((event) => event.kind === kind);
    const check = () => assert(!state.error, state.error);
    const until = async (predicate, label, timeout = 15000) => {
      const deadline = performance.now() + timeout;
      do {
        check();
        const value = predicate();
        if (value) return value;
        await wait(25);
      } while (performance.now() < deadline);
      throw new Error(`timeout: ${label}`);
    };
    const exactCount = (kind, count) => assert(events(kind).length === count, `expected ${count} ${kind}, got ${events(kind).length}`);
    const mountBurst = (root, burst) => {
      assert(root.isConnected, "native editor disappeared before mutation burst");
      const fragment = document.createDocumentFragment();
      for (const ref of burst) {
        const wrapper = document.createElement("div");
        wrapper.contentEditable = "false";
        wrapper.dataset.e103PressureTransient = ref.name;
        const node = document.createElement("div");
        node.className = "render-node";
        node.dataset.type = "NodeMathBlock";
        node.dataset.content = ref.source;
        node.append(document.createElement("div"));
        wrapper.append(node);
        fragment.append(wrapper);
        nodes.set(ref.name, node);
        wrappers.push(wrapper);
      }
      root.append(fragment);
      assert(wrappers.every((wrapper) => wrapper.isConnected && wrapper.parentElement === root), "mutation burst must be connected under the real observer");
      report.stages.burstConnected = state.mark("mutation-burst-connected");
    };
    try {
      assert(state && /^\d{14}-[a-z0-9]{7}$/.test(docId) && window.__typstNextRenderMode?.get() === "katex-first", "cold stock editor required");
      const scan = refs.filter(({ via }) => via === "scan");
      const burst = refs.filter(({ via }) => via === "mutation");
      assert(scan.length === 32 && burst.length === 16 && new Set(refs.map(({ name }) => name)).size === refs.length, "bad fixture matrix");
      for (const ref of refs) state.refs.set(ref.name, ref);
      assert(state.events.length === 0, "instrumented front page warmed up fixture work");
      window.openFileByURL(`siyuan://blocks/${docId}?focus=1`);
      const root = await until(() => {
        const candidates = [...document.querySelectorAll(".protyle[data-node-id], .protyle[data-doc-id]")]
          .filter((editor) => (editor.dataset.docId || editor.dataset.nodeId) === docId && editor.getBoundingClientRect().height > 0)
          .flatMap((editor) => [...editor.querySelectorAll(".protyle-wysiwyg")])
          .filter((body) => body.querySelector('[data-type="NodeMathBlock"]'));
        return candidates.length === 1 ? candidates[0] : null;
      }, "native persisted pressure editor");
      assert(root.querySelector('span[data-type~="inline-math"][data-content="c+d"]'), "missing native KaTeX control");
      const storedNodes = [...root.querySelectorAll('[data-type="NodeMathBlock"]')];
      assert(storedNodes.length === scan.length, `native host did not expose all persisted math blocks: ${storedNodes.length}`);
      for (const ref of scan) {
        const matches = storedNodes.filter((node) => node.dataset.nodeId === ref.storedId && node.dataset.content === ref.source);
        assert(matches.length === 1, `native DOM did not preserve seeded id and raw source for ${ref.name}`);
        nodes.set(ref.name, matches[0]);
      }
      state.onFirstCompile = () => mountBurst(root, burst);

      await until(() => state.held().length >= 8, "eight real preflight bodies held before any compilation");
      await wait(180);
      check();
      exactCount("fetch-start", 8);
      exactCount("worker-compile", 0);
      const firstIds = state.held();
      report.stages.preflight = state.mark("preflight-saturated");
      // The stock host can mutate native KaTeX while the scan is queued and
      // update work.via for the same key. Distinguish first discovery from
      // that routing label and from the node's persisted/transient identity.
      assert(scan.every(({ name }) => state.firstRequests.get(name)?.via === "scan"), "native blocks were not first discovered by a full scan");
      assert(firstIds.length === 8 && report.stages.preflight.active === 8 && report.stages.preflight.fetchLive === 8 &&
        report.stages.preflight.queuedRefs.filter(({ cohort }) => cohort === "scan").length === scan.length - 8 &&
        report.stages.preflight.activeRefs.length === 8 && report.stages.preflight.activeRefs.every(({ via }) => via === "scan"),
      "initial native scan must have eight simultaneous preflights and full backlog");
      const firstId = firstIds[0];
      state.releaseBody(firstId);
      await until(() => state.hasHeldResult() && burst.every(({ name }) => state.firstRequests.get(name)?.via === "mutation"),
      "real first Worker result and all connected observer requests", 25000);
      await wait(150);
      check();
      exactCount("fetch-start", 8);
      exactCount("worker-compile", 1);
      exactCount("worker-delivery", 0);
      const [firstCompile] = events("worker-compile");
      assert(firstCompile.seq < report.stages.burstConnected.seq && report.stages.burstConnected.seq < events("worker-result")[0]?.seq,
        "transient mutation burst did not run between genuine compile dispatch and result");
      report.stages.overlap = state.mark("combined-backlog-first-worker-pending");
      assert(report.stages.overlap.active === 8 && report.stages.overlap.fetchLive === 7 && report.stages.overlap.heldBodies === 7 &&
        report.stages.overlap.queuedRefs.filter(({ cohort }) => cohort === "scan").length === scan.length - 8 &&
        report.stages.overlap.queuedRefs.filter(({ cohort, via }) => cohort === "mutation" && via === "mutation").length === burst.length,
      "observer did not share saturated scan window with first live compile and seven held preflights");

      const workerRelease = state.releaseWorker();
      await until(() => events("fetch-start").length >= 9 && state.held().length >= 8, "exactly one native refill after one slot retires");
      await wait(180);
      check();
      exactCount("fetch-start", 9);
      exactCount("worker-compile", 1);
      exactCount("worker-delivery", 1);
      const refill = events("fetch-start").at(-1);
      const settlement = events("admission-settle").find(({ ref }) => ref === firstCompile.ref);
      assert(settlement && workerRelease.seq < settlement.seq && settlement.seq < refill.seq && !firstIds.includes(refill.id) &&
        refill.active === 8 && refill.fetchLive === 8 && refill.queued >= scan.length + burst.length - 9,
      "exact one-slot refill did not follow the first admission settlement while backlog remained");
      report.stages.refill = state.mark("one-slot-refilled");
      assert(state.held().length === 8 && state.held().includes(refill.id) && !state.held().includes(firstId) &&
        report.stages.refill.queuedRefs.length === scan.length + burst.length - 9, "incorrect body was refilled");
      state.holdBodies = false;
      for (const id of state.held()) state.releaseBody(id);

      await until(() => state.snapshot().active === 0 && state.snapshot().queued === 0 && state.snapshot().fetchLive === 0 &&
        refs.every(({ name }) => nodes.get(name)?.isConnected && renderedBox(nodes.get(name)) !== null),
      "full production admission/resource drain and real SVGs on both sources", 45000);
      await wait(250);
      check();
      report.stages.drain = state.mark("drained");
      assert(report.stages.drain.activePeak === 8 && report.stages.drain.fetchPeak === 8 && report.stages.drain.active === 0 &&
        report.stages.drain.queued === 0 && report.stages.drain.fetchLive === 0, "combined peak/drain evidence is missing");
      const mixed = events("admission-enter").find(({ activeRefs, queued }) => queued > 0 &&
        ["scan", "mutation"].every((cohort) => activeRefs.some((active) => active.cohort === cohort)));
      assert(mixed, "no simultaneous admitted scan and observer attempts under shared backlog");
      report.stages.mixedAdmission = mixed;
      for (const kind of ["fetch-start", "fetch-headers", "body-read", "fetch-end", "worker-compile", "worker-result", "worker-delivery"]) exactCount(kind, refs.length);
      exactCount("body-held", 9);
      exactCount("body-release", 9);
      exactCount("fetch-abort", 0);
      exactCount("worker-init", 1);
      for (const ref of refs) {
        const only = (kind) => {
          const matches = events(kind).filter((event) => event.ref === ref.name);
          assert(matches.length === 1, `${ref.name} missing or duplicated ${kind}`);
          return matches[0];
        };
        const enter = only("admission-enter");
        const fetchStart = only("fetch-start");
        const fetchEnd = only("fetch-end");
        const compile = only("worker-compile");
        const result = only("worker-result");
        const delivery = only("worker-delivery");
        const settle = only("admission-settle");
        const box = renderedBox(nodes.get(ref.name));
        assert(enter.seq < fetchStart.seq && fetchStart.seq < fetchEnd.seq && fetchEnd.seq < compile.seq && compile.seq < result.seq &&
          result.seq < delivery.seq && delivery.seq < settle.seq && fetchStart.hasSignal && fetchEnd.status === "response-delivered",
        `wrong admission/file/Worker order for ${ref.name}`);
        assert(compile.key === result.key && compile.key === delivery.key && result.trusted && result.outcome === "success" && result.pageCount === 1 &&
          round(result.width) === ref.width && round(result.height) === 9 && delivery.trusted === (compile !== firstCompile) &&
          delivery.sameHeldPayload === (compile === firstCompile),
        `genuine Worker result mismatch for ${ref.name}`);
        const [resource] = compile.resources;
        assert(compile.display === "block" && compile.resources.length === 1 && resource.virtualPath === `/project/${ref.name}` &&
          resource.sha256 === ref.sha256 && resource.sizeBytes === String(ref.width).length,
        `Worker did not consume expected real file attachment for ${ref.name}`);
        assert(box?.width === ref.width && box.height === 9 && box.inkWidth > 0 && box.inkHeight > 0,
          `mounted SVG geometry mismatch for ${ref.name}`);
        report.renders[ref.name] = { via: ref.via, key: compile.key, ...box };
      }
      report.passed = true;
    } catch (error) {
      report.error = error?.message ?? String(error);
    } finally {
      for (const wrapper of wrappers) wrapper.remove();
      report.transientRemoved = wrappers.every((wrapper) => !wrapper.isConnected);
      report.final = state?.snapshot();
      state?.restore();
      report.trace = state?.events.slice() ?? [];
    }
    return report;
  }
  return { install, run };
})()
