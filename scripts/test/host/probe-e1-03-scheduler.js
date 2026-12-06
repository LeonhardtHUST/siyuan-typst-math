// Isolated stock Electron only. Hold and replay real Typst Worker messages; never fabricate an outcome.
(() => {
  const name = "__e103SchedulerGate";
  const workerScript = "/plugins/siyuan-typst-plugin-next/typst-worker.mjs";
  const assert = (value, label) => { if (!value) throw new Error(label); };
  const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const raw = (tag, width, height = 8) => `\\traw{// ${tag}\n#rect(width: ${width}pt, height: ${height}pt, fill: red, stroke: none)}`;
  const tags = ["E103_OLD_SOURCE", "E103_NEW_SOURCE", "E103_DELETE", "E103_SHARED", "E103_TAB_SHARED"];
  const round = (n) => Math.round(n * 100) / 100;

  function install() {
    assert(!globalThis[name], "scheduler probe already installed");
    assert(location.hostname === "127.0.0.1" && /^https?:$/.test(location.protocol), "isolated loopback host required");
    const native = Worker;
    const nativeAdd = EventTarget.prototype.addEventListener;
    const fragment = Object.getOwnPropertyDescriptor(DocumentFragment.prototype, "replaceChildren");
    assert(typeof fragment?.value === "function", "native shadow mount method unavailable");
    const events = [];
    const hold = new Set();
    const held = new Map();
    const transient = new WeakMap();
    const shadowOwners = new WeakMap();
    let nextWorker = 0;
    let navigationModeSource = null;
    const record = (detail) => {
      assert(events.length < 500, "isolated probe trace exceeded its capacity");
      events.push({ seq: events.length + 1, ...detail });
    };
    const key = (actor, msg) => [actor, msg.workerInstanceId, msg.generation, msg.jobId].join("/");
    const summarize = (actor, d) => {
      const { width, height } = d.outcome?.artifact?.pages?.[0]?.viewBox ?? {};
      return { actor, jobId: d.jobId, generation: d.generation, instance: d.workerInstanceId,
        outcome: d.outcome?.type ?? null, width: width ?? null, height: height ?? null };
    };
    const wrapper = function Worker(url, options) {
      assert(new.target, "Worker must be constructed with new");
      const worker = new native(url, options);
      if (new URL(url, location.href).pathname !== workerScript) return worker;
      const actor = ++nextWorker;
      const compiled = new Map();
      const listeners = new WeakMap();
      const send = worker.postMessage;
      const add = worker.addEventListener;
      const remove = worker.removeEventListener;
      nativeAdd.call(worker, "message", (event) => {
        const data = event.data;
        if (data?.kind !== "result" || data.protocolVersion !== 1 || !event.isTrusted) return;
        const tag = compiled.get(key(actor, data)) ?? null;
        record({ kind: "native-result", tag, ...summarize(actor, data) });
        if (tag === null || !hold.delete(tag)) return;
        event.stopImmediatePropagation();
        held.set(tag, { worker, data, actor, deliveries: 0 });
        record({ kind: "held", tag, ...summarize(actor, data) });
      }, true);
      worker.postMessage = function (...args) {
        const sent = Reflect.apply(send, this, args);
        const d = args[0];
        if (d?.protocolVersion !== 1) return sent;
        if (d.kind === "compile") {
          const src = d.job.context.source;
          const tag = tags.find((token) => src.includes(token)) ??
            (navigationModeSource !== null && src.includes(navigationModeSource) ? "E103_MODE" : null);
          const normalized = { actor, workerInstanceId: d.workerInstanceId, generation: d.generation, jobId: d.job.jobId };
          compiled.set(key(actor, normalized), tag);
          record({ kind: "compile", tag, ...normalized, display: d.job.context.display });
        } else if (["cancel", "initialize", "dispose"].includes(d.kind)) {
          record({ kind: d.kind, actor, jobId: d.jobId ?? null, generation: d.generation, instance: d.workerInstanceId });
        }
        return sent;
      };
      worker.addEventListener = function (type, listener, options) {
        if (type !== "message" || typeof listener !== "function") return Reflect.apply(add, this, [type, listener, options]);
        let listening = listeners.get(listener);
        if (listening === undefined) {
          listening = function (e) {
            if (e.data?.kind !== "result" || e.data?.protocolVersion !== 1) return Reflect.apply(listener, this, [e]);
            const detail = { originalEvent: e.isTrusted, samePayload: [...held.values()].some((item) => item.data === e.data && item.worker === worker),
              tag: compiled.get(key(actor, e.data)) ?? null, ...summarize(actor, e.data) };
            try {
              const outcome = Reflect.apply(listener, this, [e]);
              record({ kind: "client-delivery", ...detail, returned: true });
              return outcome;
            } catch (error) {
              record({ kind: "client-delivery", ...detail, returned: false, error: String(error) });
              throw error;
            }
          };
          listeners.set(listener, listening);
        }
        return Reflect.apply(add, this, [type, listening, options]);
      };
      worker.removeEventListener = function (type, listener, options) {
        return Reflect.apply(remove, this, [type, type === "message" ? listeners.get(listener) ?? listener : listener, options]);
      };
      return worker;
    };
    Object.setPrototypeOf(wrapper, native);
    wrapper.prototype = native.prototype;
    globalThis.Worker = wrapper;
    const mount = function (...nodes) {
      const result = Reflect.apply(fragment.value, this, nodes);
      if (this instanceof ShadowRoot) {
        const owner = shadowOwners.get(this) ?? this.host.closest('[data-type="NodeMathBlock"], span[data-type~="inline-math"]');
        const target = owner ? transient.get(owner) : undefined;
        for (const node of nodes.flatMap((item) => item instanceof DocumentFragment ? [...item.children] : [item])) if (target && node?.tagName?.toLowerCase() === "svg") {
          const box = node.viewBox.baseVal;
          record({ kind: "svg-mount", target, connected: owner.isConnected, previewConnected: this.host.isConnected, width: box.width, height: box.height });
        }
      }
      return result;
    };
    Object.defineProperty(DocumentFragment.prototype, "replaceChildren", { ...fragment, value: mount });
    const state = {
      events, hold, held, transient,
      rememberShadow: (shadow, owner) => { if (shadow) shadowOwners.set(shadow, owner); },
      schedulerEvent(kind, node, schedulerJob, waiters, priority) {
        const target = transient.get(node);
        if (target) record({ kind: `scheduler-${kind}`, target, schedulerJob, waiters: waiters ?? null, priority });
      },
      modeSource(value) { navigationModeSource = value; },
      mark(stage) { record({ kind: "mark", stage }); return events.at(-1).seq; },
      deliver(tag, reason) {
        const result = held.get(tag);
        assert(result, `no real held outcome for ${tag}`);
        const previous = events.filter((e) => e.kind === "client-delivery").length;
        assert(!events.some((e) => e.kind === "client-delivery" && e.tag === tag && e.originalEvent), `original trusted result reached the client for ${tag}`);
        record({ kind: "dispatch-held", reason, tag, ...summarize(result.actor, result.data) });
        result.deliveries += 1;
        result.worker.dispatchEvent(new MessageEvent("message", { data: result.data }));
        const deliveries = events.filter((e) => e.kind === "client-delivery");
        const latest = deliveries.at(-1);
        assert(deliveries.length === previous + 1 && latest.tag === tag && latest.samePayload && latest.returned && !latest.originalEvent &&
          latest.actor === result.actor && latest.instance === result.data.workerInstanceId && latest.generation === result.data.generation && latest.jobId === result.data.jobId,
        `replay did not deliver the exact original payload with a normal production listener return for ${tag}`);
        return { ...latest };
      },
      restore() {
        if (globalThis.Worker === wrapper) globalThis.Worker = native;
        if (DocumentFragment.prototype.replaceChildren === mount) Object.defineProperty(DocumentFragment.prototype, "replaceChildren", fragment);
        delete globalThis[name];
      },
    };
    Object.defineProperty(globalThis, name, { value: state, configurable: true });
    return { installed: globalThis.Worker === wrapper && DocumentFragment.prototype.replaceChildren === mount };
  }

  async function until(predicate, label, timeout = 12000) {
    const start = performance.now();
    do {
      const value = predicate();
      if (value) return value;
      await wait(25);
    } while (performance.now() - start < timeout);
    throw new Error(`timeout: ${label}`);
  }
  const visible = (node) => {
    const bounds = node?.getBoundingClientRect();
    return !!bounds && bounds.width > 0 && bounds.height > 0 && getComputedStyle(node).visibility === "visible";
  };
  const shadowOf = (node) => node.querySelector("[data-typst-preview]")?.shadowRoot;
  function view(node) {
    const svg = shadowOf(node)?.querySelector("svg");
    return { connected: node.isConnected, source: node.getAttribute("data-content"),
      marked: node.hasAttribute("data-render-typst"), width: svg?.viewBox.baseVal.width ?? null,
      height: svg?.viewBox.baseVal.height ?? null, seenSvg: !!svg, svgVisible: visible(svg),
      nativeKatex: visible(node.querySelector(".katex")), diagnostic: !!shadowOf(node)?.querySelector("[data-typst-diagnostic]") };
  }
  function editorBody(docId) {
    const candidates = [...document.querySelectorAll(".protyle[data-doc-id], .protyle[data-node-id]")]
      .filter((p) => (p.getAttribute("data-doc-id") || p.getAttribute("data-node-id")) === docId && visible(p))
      .flatMap((p) => [...p.querySelectorAll(".protyle-wysiwyg")])
      .filter((p) => p.querySelector('span[data-type~="inline-math"][data-content="c+d"]') && visible(p));
    return candidates.length === 1 ? candidates[0] : null;
  }
  async function run({ docId, docBId }) {
    const state = globalThis[name];
    const report = { passed: false, docId, docBId, cases: {}, trace: [], error: null };
    const wrappers = [];
    const mode = window.__typstNextRenderMode;
    try {
      assert(state?.events.length === 0 && mode?.get() === "katex-first", "fixture not cold or in expected mode");
      assert(/^\d{14}-[a-z0-9]{7}$/.test(docId), "expected isolated synthetic id");
      const root = await until(() => editorBody(docId), "real fixture editor body");
      function add(target, source, body = root) {
        const wrapper = document.createElement("div");
        wrapper.setAttribute("contenteditable", "false");
        const node = document.createElement("div");
        node.className = "render-node";
        node.setAttribute("data-type", "NodeMathBlock");
        node.setAttribute("data-content", source);
        node.append(document.createElement("div"));
        state.transient.set(node, target);
        wrapper.append(node);
        wrappers.push(wrapper);
        body.prepend(wrapper);
        return { node, wrapper };
      }
      const result = (tag) => until(() => state.held.get(tag), `real held Worker result ${tag}`, 25000);
      const steps = (event) => state.events.filter(event);
      const isCancel = (job, e) => e.kind === "cancel" && e.actor === job.actor && e.instance === job.data.workerInstanceId &&
        e.generation === job.data.generation && e.jobId === job.data.jobId;
      function sharedAdmission(first, second) {
        const submissions = steps((e) => e.kind === "scheduler-submit" && [first, second].includes(e.target));
        assert(submissions.length === 2 && submissions[0].target === first && submissions[1].target === second &&
          submissions[0].schedulerJob !== null && submissions[0].schedulerJob === submissions[1].schedulerJob &&
          submissions[0].waiters === 1 && submissions[1].waiters === 2, "real adapter did not observe two subscriber nodes on one live scheduler job");
        return submissions;
      }
      const mountsOf = (target) => steps((e) => e.target === target && e.kind === "svg-mount");
      const requireSuccess = (tag, held, width) => {
        const page = held.data.outcome.artifact?.pages?.[0];
        assert(held.data.outcome.type === "success" && page && round(page.viewBox.width) === width, `${tag} genuine result geometry differs`);
      };
      async function requireView(node, width) {
        return await until(() => {
          const current = view(node);
          return current.svgVisible && round(current.width) === width && !current.diagnostic ? current : null;
        }, `visible ${width}pt SVG`);
      }

      state.mark("source-race:start");
      state.hold.add("E103_OLD_SOURCE");
      state.hold.add("E103_NEW_SOURCE");
      const sourceRace = add("source-race", raw("E103_OLD_SOURCE", 23));
      const old = await result("E103_OLD_SOURCE");
      requireSuccess("old source", old, 23);
      state.rememberShadow(shadowOf(sourceRace.node), sourceRace.node);
      assert(!view(sourceRace.node).seenSvg && mountsOf("source-race").length === 0, "held result mounted before release");
      sourceRace.node.setAttribute("data-content", raw("E103_NEW_SOURCE", 61, 11));
      const cancel = await until(() => state.events.find((e) => isCancel(old, e)), "old source Worker cancellation");
      const oldFirstDelivery = state.deliver("E103_OLD_SOURCE", "first delivery after source edit and real cancellation");
      const fresh = await result("E103_NEW_SOURCE");
      requireSuccess("new source", fresh, 61);
      assert(old.actor === fresh.actor && old.data.workerInstanceId === fresh.data.workerInstanceId && old.data.generation === fresh.data.generation && old.data.jobId !== fresh.data.jobId,
        "the two jobs must share one Worker session and have distinct job IDs");
      const obsoleteDuring = state.deliver("E103_OLD_SOURCE", "replay while new result pending");
      await wait(80);
      assert(!view(sourceRace.node).seenSvg && mountsOf("source-race").length === 0, "obsolete Worker result painted while new job was in flight");
      const freshDelivery = state.deliver("E103_NEW_SOURCE", "settle actual current result");
      const committed = await requireView(sourceRace.node, 61);
      const obsoleteAfter = state.deliver("E103_OLD_SOURCE", "replay after new commit");
      await wait(120);
      const after = view(sourceRace.node);
      assert(after.width === committed.width && after.source === committed.source && mountsOf("source-race").length === 1,
        "a stale or duplicate result caused a transient or final mount");
      report.cases.sourceRace = { cancel, oldFirstDelivery, obsoleteDuring, freshDelivery, committed, obsoleteAfter, after, mounts: mountsOf("source-race") };
      sourceRace.wrapper.remove();

      state.mark("mode-race:start");
      const native = root.querySelector('span[data-type~="inline-math"][data-content="c+d"]');
      assert(native && view(native).nativeKatex, "native inline KaTeX baseline missing");
      state.transient.set(native, "mode-race");
      state.modeSource("c+d");
      state.hold.add("E103_MODE");
      await mode.set("typst-first");
      const oldMode = await result("E103_MODE");
      assert(oldMode.data.outcome.type === "success" && view(native).marked && !view(native).seenSvg,
        "mode candidate is not an actual held successful result for the real pending node");
      state.rememberShadow(shadowOf(native), native);
      await mode.set("katex-first");
      const modeCancel = await until(() => state.events.find((e) => isCancel(oldMode, e)), "old-mode Worker cancellation");
      const restored = await until(() => {
        const details = view(native);
        return details.nativeKatex && !details.marked && !details.seenSvg ? details : null;
      }, "native KaTeX restored before delayed result");
      const modeReplay = state.deliver("E103_MODE", "first delivery under current KaTeX mode");
      await wait(120);
      const afterMode = view(native);
      assert(mode.get() === "katex-first" && afterMode.nativeKatex && !afterMode.marked && !afterMode.seenSvg && mountsOf("mode-race").length === 0,
        "old Typst result overwrote native KaTeX after mode switch");
      report.cases.modeRace = { cancelled: modeCancel, restored, delivery: modeReplay, after: afterMode, mounts: mountsOf("mode-race") };
      state.modeSource(null);

      state.mark("shared:start");
      state.hold.add("E103_SHARED");
      const sharedSrc = raw("E103_SHARED", 41);
      const first = add("shared-cancelled", sharedSrc);
      const shared = await result("E103_SHARED");
      requireSuccess("shared", shared, 41);
      const second = add("shared-survivor", sharedSrc);
      await until(() => steps((e) => e.kind === "scheduler-submit" && e.target === "shared-survivor").length > 0, "second DOM subscriber admitted on same job");
      const sharedSubmissions = sharedAdmission("shared-cancelled", "shared-survivor");
      state.rememberShadow(shadowOf(first.node), first.node);
      assert(view(first.node).marked && view(second.node).marked && !view(first.node).seenSvg && !view(second.node).seenSvg,
        "both real previews must be pending on the single held artifact");
      first.node.setAttribute("data-content", "c+d");
      await until(() => !view(first.node).marked, "only first subscriber invalidated by DOM source change");
      assert(!state.events.some((e) => isCancel(shared, e)), "cancelling one subscriber aborted the shared Worker task");
      const sharedDelivery = state.deliver("E103_SHARED", "settle with one live subscriber");
      const survivor = await requireView(second.node, 41);
      await wait(80);
      assert(!view(first.node).seenSvg && mountsOf("shared-cancelled").length === 0 && mountsOf("shared-survivor").length === 1 &&
        steps((e) => e.kind === "compile" && e.tag === "E103_SHARED").length === 1 && !state.events.some((e) => isCancel(shared, e)),
        "shared job was duplicated, cancelled or wrote into the retired consumer");
      report.cases.shared = { submissions: sharedSubmissions, delivery: sharedDelivery, survivor, cancelledConsumer: view(first.node), compileCount: 1, cancelCount: 0,
        mounts: [...mountsOf("shared-cancelled"), ...mountsOf("shared-survivor")] };
      first.wrapper.remove(); second.wrapper.remove();

      state.mark("deletion:start");
      state.hold.add("E103_DELETE");
      const deleted = add("deleted-node", raw("E103_DELETE", 57));
      const gone = await result("E103_DELETE");
      requireSuccess("deleted", gone, 57);
      state.rememberShadow(shadowOf(deleted.node), deleted.node);
      deleted.wrapper.remove();
      assert(!deleted.node.isConnected, "transient fixture node failed to disconnect");
      const deletedDelivery = state.deliver("E103_DELETE", "deliver real success after node disconnected");
      await wait(120);
      assert(!view(deleted.node).seenSvg && mountsOf("deleted-node").length === 0, "late result wrote into a disconnected node");
      report.cases.deleted = { delivery: deletedDelivery, after: view(deleted.node), mounts: mountsOf("deleted-node") };

      state.mark("native-tab-close:start");
      assert(/^\d{14}-[a-z0-9]{7}$/.test(docBId) && docBId !== docId, "second native tab fixture missing");
      const header = (title) => {
        const matches = [...document.querySelectorAll('.layout-tab-bar [data-type="tab-header"]')].filter((tab) =>
          tab.textContent.includes(title) && tab.querySelector(".item__close"));
        return matches.length === 1 ? matches[0] : null;
      };
      const oldTab = await until(() => header("E1-02 empty control A"), "native tab A header");
      assert(oldTab.classList.contains("item--focus"), "A must be active before starting the shared task");
      const tabSource = raw("E103_TAB_SHARED", 53);
      state.hold.add("E103_TAB_SHARED");
      const retire = add("closed-native-tab", tabSource);
      const tabResult = await result("E103_TAB_SHARED");
      requireSuccess("native tab shared", tabResult, 53);
      window.openFileByURL(`siyuan://blocks/${docBId}?focus=1`);
      const secondBody = await until(() => editorBody(docBId), "native second tab with same-origin editor");
      const newTab = await until(() => header("E1-02 empty control B"), "native tab B header");
      assert(newTab.classList.contains("item--focus") && oldTab.isConnected && !oldTab.classList.contains("item--focus") && retire.node.isConnected,
        "both native tabs must exist before invoking the native close control");
      const remain = add("live-native-tab", tabSource, secondBody);
      await until(() => steps((e) => e.kind === "scheduler-submit" && e.target === "live-native-tab").length > 0, "second native tab subscribes to held job");
      const tabSubmissions = sharedAdmission("closed-native-tab", "live-native-tab");
      state.rememberShadow(shadowOf(retire.node), retire.node);
      assert(!view(retire.node).seenSvg && !view(remain.node).seenSvg, "both views must be pending before closing one");
      const close = oldTab.querySelector(".item__close");
      assert(close, "no native close control for the exact A tab");
      close.click();
      await until(() => !oldTab.isConnected && !retire.node.isConnected && newTab.isConnected && !!editorBody(docBId), "native tab teardown while other view stays live");
      const closeSequence = state.mark("native-tab-close:closed");
      const releases = steps((e) => e.kind === "scheduler-release" && ["closed-native-tab", "live-native-tab"].includes(e.target));
      assert(releases.length === 1 && releases[0].target === "closed-native-tab" && releases[0].seq < closeSequence,
        "native close did not release exactly the retired scheduler consumer before replay");
      assert(!state.events.some((e) => isCancel(tabResult, e)), "closing one native tab aborted the shared Worker job");
      const tabDelivery = state.deliver("E103_TAB_SHARED", "release the original held result after native tab close");
      const liveTab = await requireView(remain.node, 53);
      await wait(80);
      assert(!view(retire.node).seenSvg && mountsOf("closed-native-tab").length === 0 && mountsOf("live-native-tab").length === 1 &&
        steps((e) => e.kind === "compile" && e.tag === "E103_TAB_SHARED").length === 1 && !state.events.some((e) => isCancel(tabResult, e)),
        "shared native-tab job was duplicated, cancelled, or wrote into the retired editor");
      report.cases.nativeTabClose = { titleClosed: "E1-02 empty control A", titleRetained: "E1-02 empty control B", via: "native .item__close click",
        closeSequence, submissions: tabSubmissions, releases, delivery: tabDelivery, survivingTab: liveTab, closedTab: view(retire.node), compileCount: 1, cancelCount: 0,
        mounts: [...mountsOf("closed-native-tab"), ...mountsOf("live-native-tab")] };
      report.passed = true;
    } catch (error) {
      report.error = error?.message ?? String(error);
    } finally {
      for (const wrapper of wrappers) wrapper.remove();
      if (mode?.get() === "typst-first") {
        try { await mode.set("katex-first"); } catch (error) { report.passed = false; report.error ??= String(error); }
      }
      report.finalMode = mode?.get() ?? null;
      report.trace = state?.events.slice() ?? [];
      state?.restore();
    }
    return report;
  }
  return { install, run };
})()
