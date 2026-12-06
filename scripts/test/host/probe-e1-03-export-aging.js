// Runs only in the frozen loopback patched-host gate. Uses real host math rendering and export baking.
(() => {
  const workerPath = "/plugins/siyuan-typst-plugin-next/typst-worker.mjs";
  const tagExpr = /E103AGE_[A-Z0-9_]+/;
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const assert = (value, message) => { if (!value) throw new Error(message); };
  const tagOf = (source) => typeof source === "string" ? source.match(tagExpr)?.[0] ?? null : null;
  const traces = [];
  const waiting = new Set();
  const held = new Map();
  const restores = [];
  let native;
  let replacement;
  let actors = 0;

  function record(event) {
    assert(traces.length < 320, "export aging probe event cap reached");
    const item = { seq: traces.length + 1, clock: performance.now(), wall: Date.now(), ...event };
    traces.push(item);
    return item;
  }
  function install() {
    assert(location.origin === "http://127.0.0.1:38173" || location.hostname === "127.0.0.1", "expected isolated loopback page");
    assert(!native && typeof Worker === "function", "probe installed twice or Worker unavailable");
    native = Worker;
    replacement = function Worker(url, options) {
      assert(new.target, "Worker must be invoked with new");
      const worker = new native(url, options);
      if (new URL(url, location.href).pathname !== workerPath) return worker;
      const actor = ++actors;
      const compileTags = new Map();
      const wrapListeners = new WeakMap();
      const send = worker.postMessage;
      const add = worker.addEventListener;
      const remove = worker.removeEventListener;
      const tuple = (message, jobId) => `${message.workerInstanceId}/${message.generation}/${jobId}`;
      const dataIdentity = (data) => ({ actor, instance: data.workerInstanceId, generation: data.generation, jobId: data.jobId });
      function capture(event) {
        const data = event.data;
        if (!event.isTrusted || data?.kind !== "result" || data.protocolVersion !== 1) return;
        const tag = compileTags.get(tuple(data, data.jobId));
        if (tag === undefined) return;
        const { width, height } = data.outcome?.artifact?.pages?.[0]?.viewBox ?? {};
        record({ kind: "native-result", tag, ...dataIdentity(data), outcome: data.outcome?.type ?? null, width: width ?? null, height: height ?? null });
        if (waiting.delete(tag)) {
          event.stopImmediatePropagation();
          assert(!held.has(tag), `duplicate held result ${tag}`);
          held.set(tag, { worker, data, actor });
          record({ kind: "held", tag, ...dataIdentity(data) });
        }
      }
      add.call(worker, "message", capture, true);
      worker.postMessage = function (...args) {
        const result = Reflect.apply(send, this, args);
        const message = args[0];
        if (message?.kind === "compile" && message.protocolVersion === 1) {
          const tag = tagOf(message.job.context.source);
          if (tag !== null) {
            const jobId = message.job.jobId;
            compileTags.set(tuple(message, jobId), tag);
            record({ kind: "native-send", tag, ...dataIdentity({ ...message, jobId }) });
          }
        } else if (message?.kind === "cancel" && message.protocolVersion === 1) {
          const tag = compileTags.get(tuple(message, message.jobId));
          if (tag !== undefined) record({ kind: "native-cancel", tag, ...dataIdentity(message) });
        }
        return result;
      };
      worker.addEventListener = function (kind, fn, options) {
        if (kind !== "message" || typeof fn !== "function") return Reflect.apply(add, this, [kind, fn, options]);
        let listening = wrapListeners.get(fn);
        if (listening === undefined) {
          listening = function (event) {
            const data = event.data;
            const tag = data?.kind === "result" ? compileTags.get(tuple(data, data.jobId)) : undefined;
            if (tag === undefined) return Reflect.apply(fn, this, [event]);
            const info = { kind: "client-result", tag, ...dataIdentity(data), originalEvent: event.isTrusted, exactHeldMessage: held.get(tag)?.data === data };
            try {
              const value = Reflect.apply(fn, this, [event]);
              record({ ...info, returned: true });
              return value;
            } catch (error) {
              record({ ...info, returned: false });
              throw error;
            }
          };
          wrapListeners.set(fn, listening);
        }
        return Reflect.apply(add, this, [kind, listening, options]);
      };
      worker.removeEventListener = function (kind, fn, options) {
        return Reflect.apply(remove, this, [kind, kind === "message" ? wrapListeners.get(fn) ?? fn : fn, options]);
      };
      restores.push(() => {
        remove.call(worker, "message", capture, true);
        // Preserve the wrapper-to-listener mapping for later native remover calls.
        worker.postMessage = send;
      });
      return worker;
    };
    Object.setPrototypeOf(replacement, native);
    replacement.prototype = native.prototype;
    globalThis.Worker = replacement;
    return { installed: globalThis.Worker === replacement };
  }

  function schedulerSubmit(target, schedulerJob, waiters, priority, source) {
    const tag = tagOf(source);
    if (tag === null) return;
    record({ kind: "scheduler-submit", tag, schedulerJob, waiters: waiters ?? null, priority,
      connected: target instanceof Element ? target.isConnected : null,
      fixtureLabel: target?.getAttribute?.("data-e103-fixture") ?? null });
  }
  async function until(read, label, timeout = 10000) {
    const start = performance.now();
    while (performance.now() - start < timeout) {
      const value = read();
      if (value) return value;
      await sleep(25);
    }
    throw new Error(`timed out: ${label}`);
  }
  const seen = (kind, tag) => traces.find((event) => event.kind === kind && event.tag === tag);
  const formula = (tag, width) => `\\traw{// ${tag}\n#rect(width: ${width}pt, height: 8pt, fill: red, stroke: none)}`;
  function widthOf(svg) { return Math.round(svg?.viewBox.baseVal.width ?? 0); }
  function view(node) {
    const svg = node.querySelector("[data-typst-preview]")?.shadowRoot?.querySelector("svg");
    const bounds = svg?.getBoundingClientRect();
    return { width: widthOf(svg), svg: !!svg, visible: !!bounds && bounds.width > 0 && bounds.height > 0,
      katex: !!node.querySelector(".katex"), diagnostic: !!node.querySelector("[data-typst-preview]")?.shadowRoot?.querySelector("[data-typst-diagnostic]") };
  }

  async function run({ origin, docId, fixtureIds }) {
    const report = { passed: false, error: null, docId, fixtureIds, cases: {}, trace: [] };
    const transient = [];
    const cleanup = () => { for (const node of transient) node.remove(); };
    try {
      assert(location.origin === origin && location.hostname === "127.0.0.1", "fixture origin mismatch");
      assert(native && globalThis.Worker === replacement && actors === 1, "pre-open tap did not observe the warm native Typst Worker");
      assert(/^\d{14}-[a-z0-9]{7}$/.test(docId) && Array.isArray(fixtureIds) && fixtureIds.length === 2, "kernel fixture IDs required");
      const snapshot = window.__e1RegistrySnapshot?.(origin, docId, fixtureIds);
      assert(snapshot?.matchingRoots === 1 && snapshot.math.length === 2, "no uniquely verified native editor fixture");
      const markers = fixtureIds.map((id) => [...document.querySelectorAll(`[data-type="NodeMathBlock"][data-node-id="${CSS.escape(id)}"]`)]
        .filter((node) => node.closest(".protyle-wysiwyg") && node.getBoundingClientRect().height > 0));
      assert(markers.every((nodes) => nodes.length === 1), "expected exact mount for both persisted sentinel blocks");
      const body = markers[0][0].closest(".protyle-wysiwyg");
      assert(body === markers[1][0].closest(".protyle-wysiwyg"), "fixture math belongs to two editors");
      assert(typeof window.__siyuanBakeMathForExport === "function", "frozen patched host has no native bake entry");
      function submitVisible(tag, width) {
        const wrapper = document.createElement("div");
        wrapper.setAttribute("contenteditable", "false");
        const node = document.createElement("div");
        node.className = "render-node";
        node.dataset.type = "NodeMathBlock";
        node.dataset.subtype = "math";
        node.dataset.content = formula(tag, width);
        node.dataset.e103Fixture = tag;
        node.append(document.createElement("div"));
        wrapper.append(node);
        body.prepend(wrapper);
        transient.push(wrapper);
        // The production plugin observer sees the insertion in the real editor body.
        const finished = () => until(() => view(node).visible, `visible output ${tag}`, 7000);
        return { node, finished, tag };
      }
      function submitBake(tag, width) {
        const node = document.createElement("div");
        node.className = "render-node";
        node.dataset.type = "NodeMathBlock";
        node.dataset.subtype = "math";
        node.dataset.content = formula(tag, width);
        node.dataset.e103Fixture = tag;
        node.append(document.createElement("div"));
        return window.__siyuanBakeMathForExport(node.outerHTML);
      }
      async function admitted(tag, priority, connected) {
        const entry = await until(() => seen("scheduler-submit", tag), `${priority} admission for ${tag}`);
        const expectedLabel = connected === null ? null : tag;
        assert(entry.priority === priority && Number.isSafeInteger(entry.schedulerJob) && entry.waiters === 1 && entry.connected === connected && entry.fixtureLabel === expectedLabel,
          `wrong production scheduler identity for ${tag}`);
        return entry;
      }
      async function submitDraft(tag) {
        const target = markers.flat().find((node) => node.getAttribute("data-content") === "\\t{ a+b }");
        assert(target?.hasAttribute("data-render-typst"), "expected the settled real formula for the editor dialog");
        assert(!document.querySelector('[data-typst-formula-editor="1"]'), "unexpected existing dialog");
        target.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", ctrlKey: true, bubbles: true, cancelable: true }));
        const dialog = await until(() => document.querySelector('[data-typst-formula-editor="1"]'), "real plugin editor dialog");
        const field = dialog.querySelector("textarea.typst-formula-editor__input");
        const cancel = [...dialog.querySelectorAll("button")].find((button) => button.textContent === "取消 · Cancel");
        assert(field && cancel, "real editor input or cancel button missing");
        field.value = `mat(1,2;3,4) /* ${tag} */`;
        field.dispatchEvent(new Event("input", { bubbles: true }));
        return { dialog, cancel, tag };
      }
      function ensureNotDispatched(tags) {
        for (const tag of tags) assert(!seen("native-send", tag), `queued ${tag} dispatched while active real result was held`);
      }
      function settle(tag) {
        const v = held.get(tag);
        assert(v && !seen("client-result", tag), `no unconsumed genuine result to release for ${tag}`);
        const barrier = record({ kind: "release-held", tag });
        v.worker.dispatchEvent(new MessageEvent("message", { data: v.data }));
        const result = seen("client-result", tag);
        assert(result?.exactHeldMessage && result?.returned && !result?.originalEvent && result.actor === v.actor && result.instance === v.data.workerInstanceId &&
          result.generation === v.data.generation && result.jobId === v.data.jobId && result.seq > barrier.seq,
        `the real production listener did not receive/return the held ${tag} result`);
        return barrier;
      }
      function verifyBake(html, tag, width) {
        assert(typeof html === "string", "bake returned no HTML");
        const template = document.createElement("template");
        template.innerHTML = html;
        const node = template.content.querySelector(`[data-e103-fixture="${tag}"]`);
        const svg = node?.querySelector("svg");
        assert(node && svg && !node.querySelector(".katex") && widthOf(svg) === width &&
          /max-width:100%/.test(svg.getAttribute("style") ?? ""), `native export did not flatten the expected ${width}pt Typst SVG`);
        return { width: widthOf(svg), viewBox: svg.getAttribute("viewBox"), hasMaxWidth: true, flattened: true };
      }
      async function exercise(label, aged) {
        const base = `E103AGE_${label}`;
        const blockerTag = `${base}_ACTIVE`;
        const exportTag = `${base}_EXPORT`;
        const exportWidth = aged ? 67 : 47;
        const all = [];
        const editorRecords = [];
        const history = [];

        waiting.add(blockerTag);
        const blocker = submitVisible(blockerTag, aged ? 31 : 30);
        await admitted(blockerTag, "visible", true);
        const stoppedAt = await until(() => seen("held", blockerTag), "trusted blocker result captured");
        const blockerResult = seen("native-result", blockerTag);
        assert(blockerResult.outcome === "success" && !view(blocker.node).svg && !seen("client-result", blockerTag), "active lane was not held before client settlement");
        const bakePromise = submitBake(exportTag, exportWidth);
        const exportQueued = await admitted(exportTag, "export", false);
        all.push(exportTag);
        const pushEditor = async (suffix, width) => {
          const tag = `${base}_${suffix}`;
          const job = submitVisible(tag, width);
          editorRecords.push({ ...job, width });
          all.push(tag);
          history.push(await admitted(tag, "visible", true));
          ensureNotDispatched(all);
        };
        await pushEditor("EDITOR1", 32);
        if (aged) {
          await sleep(Math.max(0, exportQueued.clock + 5000 - performance.now()));
          await pushEditor("EDITOR2", 33);
          await sleep(Math.max(0, exportQueued.clock + 10000 - performance.now()));
          await pushEditor("EDITOR3", 34);
          await sleep(Math.max(0, exportQueued.clock + 15200 - performance.now()));
          await pushEditor("FRESH", 35);
        }
        const draft = await submitDraft(`${base}_DRAFT`);
        const editAdmission = await admitted(draft.tag, "edit", null);
        all.push(draft.tag);
        ensureNotDispatched(all);
        const release = settle(blockerTag);
        const waitMs = Math.round(release.clock - exportQueued.clock);
        if (aged) assert(waitMs >= 15000 && waitMs < 20000 && release.clock - history.at(-1).clock < 1200,
          "expected a production 15s aged export against a freshly admitted visible job");
        else assert(waitMs < 4500, "short-wait control unexpectedly crossed an aging boundary");
        await blocker.finished();
        const bakedHtml = await bakePromise;
        await Promise.all(editorRecords.map((job) => job.finished()));
        await sleep(100);
        const sent = traces.filter((event) => event.kind === "native-send" && all.includes(event.tag));
        const visibleTags = editorRecords.map((job) => job.tag);
        // EXPORT reaches rank 0 at 15s, tying both aged older visible jobs and
        // the newest edit. Its earlier sequence wins; otherwise the real edit leads.
        const expected = aged ? [exportTag, ...visibleTags.slice(0, 3), draft.tag, ...visibleTags.slice(3)]
          : [draft.tag, ...visibleTags, exportTag];
        assert(sent.length === expected.length && sent.every((event, index) => event.tag === expected[index]),
          `${label} actual Worker order ${sent.map((e) => e.tag).join(" ")} differs from ${expected.join(" ")}`);
        assert(sent.every((event) => event.seq > release.seq && event.actor === blockerResult.actor && event.instance === blockerResult.instance && event.generation === blockerResult.generation),
          "queued work must dispatch after release in the original warm Worker session");
        assert(!traces.some((event) => event.kind === "native-cancel" && [blockerTag, ...all].includes(event.tag)), "queue run involved unexpected cancellation");
        const bake = verifyBake(bakedHtml, exportTag, exportWidth);
        const draftSvg = await until(() => draft.dialog.querySelector('[data-preview="1"] svg'), "live Typst draft committed");
        const draftOutcome = seen("native-result", draft.tag);
        assert(draftOutcome?.outcome === "success" && widthOf(draftSvg) > 0 && widthOf(draftSvg) === Math.round(draftOutcome.width),
          "live editor preview did not mount the scheduled draft artifact");
        const renderedDraft = { tag: draft.tag, width: widthOf(draftSvg), viewBox: draftSvg.getAttribute("viewBox") };
        draft.cancel.click();
        await until(() => !draft.dialog.isConnected, "draft dialog cancelled without saving");
        const renderedVisible = editorRecords.map(({ node, tag, width }) => {
          const observation = view(node);
          assert(observation.visible && observation.width === width && !observation.katex && !observation.diagnostic,
            `visible native editor output mismatch for ${tag}`);
          return { tag, ...observation };
        });
        report.cases[label] = { exportQueued, editorAdmissions: history, editAdmission, blockerHeld: stoppedAt, blockerReleased: release, waitMs,
          actualDispatch: sent, nativeBake: bake, visibleEditor: renderedVisible, activeDraft: renderedDraft };
        cleanup();
      }
      await exercise("SHORT", false);
      await exercise("AGED", true);
      report.passed = true;
    } catch (error) {
      report.error = error?.message ?? String(error);
    } finally {
      cleanup();
      if (globalThis.Worker === replacement) globalThis.Worker = native;
      for (const restore of restores) restore();
      report.trace = traces.slice();
    }
    return report;
  }
  return { install, schedulerSubmit, run };
})()
