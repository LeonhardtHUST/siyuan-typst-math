// Only runs inside a verified, owned Linux Electron workspace.
(() => {
  const key = "__e106StockUnload";
  const plugin = "siyuan-typst-plugin-next";
  const pluginPath = `/plugins/${plugin}/`;
  const workerPath = `${pluginPath}typst-worker.mjs`;
  const fixtureSources = ["e+f", "g+h", "i+j"];
  const pendingSource = "g+h+1234";
  const requireThat = (condition, message) => { if (!condition) throw new Error(message); };
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  async function until(reader, label, timeout = 15000) {
    const start = performance.now();
    for (;;) {
      const value = reader();
      if (value) return value;
      if (performance.now() - start >= timeout) throw new Error(`Timed out: ${label}`);
      await sleep(30);
    }
  }
  const box = (element) => {
    const r = element?.getBoundingClientRect();
    if (!r || r.width <= 0 || r.height <= 0 || getComputedStyle(element).visibility !== "visible") return null;
    return { width: r.width, height: r.height };
  };
  const coreRequests = () => performance.getEntriesByType("resource").filter(({name}) => {
    const url = new URL(name);
    return url.origin === location.origin && (url.pathname === workerPath || url.pathname.startsWith(`${pluginPath}fonts/`) || url.pathname.startsWith(`${pluginPath}wasm/`));
  }).map(({name, initiatorType, transferSize}) => ({ path: new URL(name).pathname, initiatorType, transferSize }));
  const pluginStack = () => new Error().stack?.includes(`plugin:${plugin}`) === true;

  function install() {
    requireThat(location.hostname === "127.0.0.1" && !globalThis[key], "Use a fresh loopback fixture");
    const NativeWorker = Worker;
    const NativeObserver = MutationObserver;
    const eventAdd = EventTarget.prototype.addEventListener;
    const eventRemove = EventTarget.prototype.removeEventListener;
    const events = [];
    const observers = [];
    const pageListeners = [];
    const ports = new Map();
    let actorCounter = 0, lifetime = 0, held = null, armed = false;
    const record = (kind, detail = {}) => {
      requireThat(events.length < 1000, "E1-06 probe trace overflow");
      const result = { seq: events.length + 1, time: performance.now(), kind, ...detail };
      events.push(result);
      return result;
    };
    const tup = (m, id = m.jobId ?? null) => [m.workerInstanceId, m.generation, id].join("/");
    function wrappedWorker(url, opts) {
      const parsed = new URL(url, location.href);
      const worker = new NativeWorker(url, opts);
      if (parsed.origin !== location.origin || parsed.pathname !== workerPath) return worker;
      const actor = ++actorCounter;
      const registrations = new Map(), submitted = new Map();
      const methods = { send: worker.postMessage, stop: worker.terminate };
      ports.set(actor, registrations);
      record("construct", { actor, url: parsed.href, type: opts?.type });
      worker.addEventListener = function(type, listener, options) {
        requireThat(typeof listener === "function" && !registrations.has(listener), "Unexpected Worker listener form");
        const wrapped = function (event) {
          if (type !== "message" || !event.isTrusted || event.data?.protocolVersion !== 1) return listener.call(this, event);
          const m = event.data;
          if (m.kind === "ready") record("ready", { actor, tuple: tup(m) });
          if (m.kind === "result") {
            const source = submitted.get(tup(m));
            requireThat(typeof source === "string", "Worker result lacks an owned dispatch");
            submitted.delete(tup(m));
            const { width, height } = m.outcome?.artifact?.pages?.[0]?.viewBox ?? {};
            const details = { actor, tuple: tup(m), source, outcome: m.outcome?.type, width: width ?? null, height: height ?? null };
            record("result", details);
            if (armed && source.includes(pendingSource)) {
              requireThat(!held && m.outcome?.type === "success" && width > 0 && height > 0, "Expected an actual successful stale result");
              armed = false;
              held = { listener, worker, event, details };
              record("held", details);
              return;
            }
          }
          return listener.call(this, event);
        };
        Reflect.apply(eventAdd, this, [type, wrapped, options]);
        registrations.set(listener, { type, wrapped, options });
        record("worker-listener-add", { actor, type });
      };
      worker.removeEventListener = function(type, listener, options) {
        const row = registrations.get(listener);
        Reflect.apply(eventRemove, this, [type, row?.wrapped ?? listener, options]);
        if (row?.type === type) { registrations.delete(listener); record("worker-listener-remove", { actor, type }); }
      };
      worker.postMessage = function(...args) {
        const m = args[0];
        const tuple = m?.protocolVersion === 1 && m.kind === "compile" ? tup(m, m.job.jobId) : null;
        const result = Reflect.apply(methods.send, this, args);
        if (tuple !== null) {
          const source = m.job.context.source;
          requireThat(!submitted.has(tuple), "Duplicate compile tuple");
          submitted.set(tuple, source);
          record("compile", { actor, tuple, source });
        }
        if (m?.protocolVersion === 1 && m.kind === "initialize") record("initialize", { actor, assetCount: m.assets.length });
        return result;
      };
      worker.terminate = function(...args) {
        const result = Reflect.apply(methods.stop, this, args);
        record("terminate", { actor, listeners: registrations.size });
        return result;
      };
      return worker;
    }
    Object.setPrototypeOf(wrappedWorker, NativeWorker);
    wrappedWorker.prototype = NativeWorker.prototype;
    function wrappedObserver(callback) {
      const observedLifetime = lifetime > 0 && pluginStack() ? lifetime : 0;
      if (!observedLifetime) return new NativeObserver(callback);
      const row = { lifetime: observedLifetime, observes: 0, disconnects: 0, callbacks: 0 };
      observers.push(row);
      const observer = new NativeObserver(function(...args) { row.callbacks++; return Reflect.apply(callback, this, args); });
      const observe = observer.observe, disconnect = observer.disconnect;
      observer.observe = function(...args) { const v = Reflect.apply(observe, this, args); row.observes++; return v; };
      observer.disconnect = function(...args) { const v = Reflect.apply(disconnect, this, args); row.disconnects++; return v; };
      return observer;
    }
    Object.setPrototypeOf(wrappedObserver, NativeObserver);
    wrappedObserver.prototype = NativeObserver.prototype;
    const capture = (options) => typeof options === "boolean" ? options : options?.capture === true;
    function add(type, listener, options) {
      const result = Reflect.apply(eventAdd, this, [type, listener, options]);
      if (lifetime > 0 && (this === document || this === window) && listener && pluginStack() && !options?.once && !options?.signal) {
        const active = pageListeners.find((r) => !r.removed && r.target === this && r.type === type && r.listener === listener && r.capture === capture(options));
        if (!active) pageListeners.push({ lifetime, target: this, type, listener, capture: capture(options), removed: false });
      }
      return result;
    }
    function remove(type, listener, options) {
      const result = Reflect.apply(eventRemove, this, [type, listener, options]);
      for (const row of pageListeners) if (row.target === this && row.type === type && row.listener === listener && row.capture === capture(options)) row.removed = true;
      return result;
    }
    globalThis.Worker = wrappedWorker;
    globalThis.MutationObserver = wrappedObserver;
    EventTarget.prototype.addEventListener = add;
    EventTarget.prototype.removeEventListener = remove;
    const state = {
      events, observers, ports, record,
      beginLifetime: () => ++lifetime,
      listeners: () => pageListeners.map(({lifetime, type, target, removed}) => ({ lifetime, type, target: target === document ? "document" : "window", removed })),
      arm() { requireThat(!armed && !held, "Cannot arm multiple held completions"); armed = true; },
      getHeld: () => held?.details ?? null,
      replay() {
        requireThat(held && held.event.isTrusted, "Only the original browser-delivered message may be replayed");
        held.listener.call(held.worker, held.event);
        return record("replayed-old-listener", { actor: held.details.actor, tuple: held.details.tuple, originalEventTrusted: true });
      },
      restore() {
        if (globalThis.Worker === wrappedWorker) globalThis.Worker = NativeWorker;
        if (globalThis.MutationObserver === wrappedObserver) globalThis.MutationObserver = NativeObserver;
        if (EventTarget.prototype.addEventListener === add) EventTarget.prototype.addEventListener = eventAdd;
        if (EventTarget.prototype.removeEventListener === remove) EventTarget.prototype.removeEventListener = eventRemove;
        delete globalThis[key];
      },
    };
    Object.defineProperty(globalThis, key, { configurable: true, value: state });
    return { installed: true, coreAtInstall: coreRequests() };
  }

  const activeBody = (docId) => [...document.querySelectorAll('.protyle[data-node-id]')]
    .filter((e) => e.dataset.nodeId === docId && box(e)).flatMap((e) => [...e.querySelectorAll('.protyle-wysiwyg')]).find((e) => box(e) && e.querySelector('[data-content]'));
  const formula = (body, source) => [...body.querySelectorAll('[data-content]')].find((e) => e.dataset.content === source &&
    (e.matches('div.render-node[data-type="NodeMathBlock"]') || e.matches('span[data-type~="inline-math"]')));
  function describe(node) {
    const wrappers = [...node.querySelectorAll('[data-typst-preview]')];
    const svgs = wrappers.map((w) => w.shadowRoot?.querySelector('svg')).filter(Boolean);
    const svg = svgs.length === 1 ? svgs[0] : null;
    return { source: node.dataset.content, type: node.dataset.type, table: !!node.closest('[data-type="NodeTable"],table'),
      previewCount: wrappers.length, svgVisible: !!box(svg), svgCount: svgs.length,
      stale: svg?.getAttribute('data-typst-diagnostic') ?? null, katexVisible: !!box(node.querySelector('.katex:not(.katex-error)')),
      claimed: node.hasAttribute('data-render-typst'), fallback: node.getAttribute('data-typst-katex-fallback'),
      nodeBox: box(node) };
  }
  const isKatex = (row) => row && row.previewCount === 0 && row.svgCount === 0 && !row.claimed && row.katexVisible && row.nodeBox;
  const isTypst = (row) => row && row.previewCount === 1 && row.svgCount === 1 && row.svgVisible && row.claimed && row.stale === null && row.nodeBox;
  const style = () => !!document.getElementById(`${plugin}-style`);
  const mode = () => globalThis.__typstNextRenderMode?.get();
  const setMode = (value) => globalThis.__typstNextRenderMode.set(value);
  async function toggle(enabled) {
    const response = await fetch('/api/petal/setPetalEnabled', { method: 'POST', redirect: 'error',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify({ packageName: plugin, enabled }) });
    const reply = await response.json();
    requireThat(response.status === 200 && reply.code === 0 && reply.data?.name === plugin && reply.data.enabled === enabled,
      `Native enable=${enabled} refused: ${reply.code} ${reply.msg}`);
    return { status: response.status, enabled: reply.data.enabled };
  }

  async function run({docId, secondDocId, origin}) {
    const s = globalThis[key];
    const report = { passed: false, error: null, cold: null, steps: [] };
    let edited = null;
    try {
      requireThat(s && location.origin === origin && secondDocId !== docId && [docId, secondDocId].every((id) => /^\d{14}-[a-z0-9]{7}$/.test(id)), "Verified fixture only");
      const firstLife = s.beginLifetime();
      requireThat(style() && mode() === "katex-first" && typeof window.openFileByURL === "function", "Missing native startup mode/API");
      await window.openFileByURL(`siyuan://blocks/${docId}`);
      const state = (sources = fixtureSources) => {
        const body = activeBody(docId);
        if (!body) return null;
        const nodes = sources.map((source) => formula(body, source));
        return nodes.every(Boolean) ? { nodes, rows: nodes.map(describe) } : null;
      };
      const all = async (predicate, label, sources) => await until(() => {
        const found = state(sources);
        return found?.rows.every(predicate) ? found : false;
      }, label);
      const cold = await all(isKatex, "native stock inline, block and table math in restored KaTeX mode");
      requireThat(cold.rows[0].type.includes('inline-math') && cold.rows[1].type === 'NodeMathBlock' && cold.rows[2].table,
        "All three formulas must come from the real expected host structures");
      report.cold = { rows: cold.rows, runtimeRequests: coreRequests(), events: s.events.slice() };
      requireThat(report.cold.runtimeRequests.length === 0 && report.cold.events.length === 0, "Ordinary KaTeX document initialized Typst");
      await setMode('typst-first');
      const firstWarm = await all(isTypst, "visible native Typst in all three surfaces");
      report.steps.push({ name: 'typst-first', rows: firstWarm.rows });
      await setMode('katex-first');
      report.steps.push({ name: 'mode-katex-restored', rows: (await all(isKatex, 'visible KaTeX after switching back')).rows });
      await setMode('typst-first');
      const warmedAgain = await all(isTypst, 'Typst after restoring the saved mode');
      report.steps.push({ name: 'mode-typst-restored', rows: warmedAgain.rows });
      edited = warmedAgain.nodes[1];
      s.arm();
      edited.setAttribute('data-content', pendingSource);
      const original = await until(s.getHeld, "actual Worker completion kept before delivery");
      requireThat(original.actor === 1 && original.outcome === 'success', 'First plugin lifetime must have one real Worker');
      const beforeStop = globalThis.__typstNextRenderMode;
      report.steps.push({ name: 'disable-in-flight', native: await toggle(false), original });
      await until(() => !style() && mode() === undefined && s.events.some((e) => e.kind === 'terminate' && e.actor === 1), "native disable and Worker terminate");
      const disabled = await all(isKatex, "visible native KaTeX after disable", [fixtureSources[0], pendingSource, fixtureSources[2]]);
      requireThat(!s.ports.get(1)?.size, 'Old Worker listeners survived unload');
      report.firstLifetimeObservers = s.observers.filter((r) => r.lifetime === firstLife);
      requireThat(report.firstLifetimeObservers.some((r) => r.observes > 0) && report.firstLifetimeObservers.every((r) => r.observes === 0 || r.disconnects > 0), 'Old mounted protyle observers did not disconnect');
      const beforeReplay = JSON.stringify(disabled.rows);
      s.replay();
      await sleep(100);
      requireThat(JSON.stringify(state([fixtureSources[0], pendingSource, fixtureSources[2]])?.rows) === beforeReplay, 'Old result rewrote the disabled DOM');
      report.steps.push({ name: 'disabled-late-result-ignored', rows: disabled.rows });
      // Restore the original transient DOM source before reenabling; never call a document write API.
      edited.setAttribute('data-content', fixtureSources[1]);
      edited.removeAttribute('data-render');
      const nextLife = s.beginLifetime();
      const enabled = await toggle(true);
      await until(() => style() && mode() === 'typst-first' && globalThis.__typstNextRenderMode !== beforeStop, 'native enable restores persisted typst-first in a new instance');
      const recovered = await all(isTypst, 're-enabled plugin rebuilds all three SVGs');
      requireThat(s.events.filter((e) => e.kind === 'construct').length === 2 && s.events.filter((e) => e.kind === 'compile' && e.actor === 2).length >= 3,
        'Expected a new Worker and actual fresh dispatches, not reuse of previous plugin caches');
      const afterEnable = JSON.stringify(recovered.rows);
      s.replay();
      await sleep(100);
      requireThat(JSON.stringify(state()?.rows) === afterEnable, 'Old listener overwrote the new plugin result');
      report.steps.push({ name: 'enabled-persisted-typst', native: enabled, rows: recovered.rows });
      await setMode('katex-first');
      await all(isKatex, 'second mode switch restores KaTeX');
      // A native newly mounted tab exercises the new instance's subscribe/observe
      // path. Mode refresh alone does not create a Protyle MutationObserver.
      await window.openFileByURL(`siyuan://blocks/${secondDocId}`);
      await until(() => {
        const current = activeBody(secondDocId);
        const control = current && formula(current, 'c+d');
        return control && isKatex(describe(control)) && s.observers.some((r) => r.lifetime === nextLife && r.observes > 0);
      }, 'second real KaTeX tab and scoped observation');
      await window.openFileByURL(`siyuan://blocks/${docId}`);
      const returned = await all(isKatex, 'previous document remains visible after returning from native tab');
      report.steps.push({ name: 'native-two-tab-return', docIds: [docId, secondDocId], rows: returned.rows });
      report.steps.push({ name: 'second-native-disable', native: await toggle(false) });
      await until(() => !style() && mode() === undefined && s.events.some((e) => e.kind === 'terminate' && e.actor === 2), 'fresh-instance cleanup');
      requireThat(!s.ports.get(2)?.size, 'Second Worker listeners survived unload');
      const observed = s.observers.filter((r) => r.lifetime === nextLife);
      const listeners = s.listeners().filter((r) => r.lifetime === nextLife);
      report.secondLifetime = { observed, listeners };
      requireThat(observed.some((r) => r.observes > 0) && observed.every((r) => r.observes === 0 || r.disconnects > 0), 'Native observers from the second instance did not disconnect');
      requireThat(['click', 'dblclick', 'keydown', 'storage'].every((type) => listeners.some((r) => r.type === type)) &&
        listeners.every((r) => r.removed), 'Expected owned document/window listeners to be installed and then removed');
      await all(isKatex, 'visible KaTeX after repeated shut down');
      s.beginLifetime();
      report.steps.push({ name: 'reenabled-persisted-katex', native: await toggle(true) });
      await until(() => style() && mode() === 'katex-first', 'final enable restores saved katex-first');
      await all(isKatex, 'final stock KaTeX after real enable');
      requireThat(s.events.filter((e) => e.kind === 'construct').length === 2, 'KaTeX-only final mode started another Worker');
      report.passed = true;
    } catch (error) {
      report.error = String(error?.stack ?? error);
      const body = activeBody(docId);
      report.failureState = { activeDocIds: [...document.querySelectorAll('.protyle[data-node-id]')].filter(box).map(e => e.dataset.nodeId),
        formulas: [...body?.querySelectorAll('[data-content]') ?? []].slice(0, 16).map(e => ({ ...describe(e), html: e.outerHTML.slice(0, 440) })),
        body: body?.textContent.slice(0, 500) ?? null,
        editors: [...document.querySelectorAll('.protyle[data-node-id]')].filter(e => e.dataset.nodeId === docId).map(e =>
          [...e.querySelectorAll('.protyle-wysiwyg')].map(w => ({ box: box(w), text: w.textContent.slice(0, 500), html: w.innerHTML.slice(0, 800) }))) };
    }
    finally {
      if (edited && edited.dataset.content !== fixtureSources[1]) edited.setAttribute('data-content', fixtureSources[1]);
      report.trace = s?.events ?? [];
      report.runtimeRequests = coreRequests();
      report.final = { style: style(), mode: mode() ?? null };
      s?.restore();
    }
    return report;
  }
  return { install, run };
})()
