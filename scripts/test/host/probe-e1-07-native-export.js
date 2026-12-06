/* Frozen Web observation only: no EventBus emit, render/compile hook, API calls, or DOM clicks. */
(() => {
  const dialogSelector = "[data-typst-document-export]";
  const stateSelector = "[data-export-status]";
  const labels = {
    portable: "Typst 公式文档导出：便携 HTML · Portable HTML",
    compact: "Typst 公式文档导出：紧凑 ZIP · Compact ZIP",
  };
  const control = {
    download: `${dialogSelector} [data-export-download]`,
    cancel: `${dialogSelector} [data-export-cancel]`,
    issues: `${dialogSelector} details summary`,
  };
  const dialogs = [];
  const clicks = [];
  let artifactChunks = null;
  const dialogState = new WeakMap();
  const text = (e) => (e?.textContent ?? "").replace(/\s+/g, " ").trim();
  const visible = (e) => e?.checkVisibility({checkOpacity: true, checkVisibilityCSS: true});
  const labelOf = (e) => text(e.querySelector(".b3-menu__label") ?? e);
  const view = (d) => ({
    heading: text(d.querySelector("h2")), title: text(d.querySelector("h2 + p")), open: d.open,
    stage: d.querySelector(stateSelector)?.dataset.stage ?? null,
    status: text(d.querySelector(stateSelector)), disabled: d.querySelector("[data-export-download]")?.disabled,
    issues: Array.from(d.querySelectorAll("details li"), text), detailsHidden: d.querySelector("details")?.hidden,
    detailsOpen: d.querySelector("details")?.open,
    issuesVisible: Array.from(d.querySelectorAll("details li")).filter(visible).map(text),
  });
  const remember = (d) => {
    if (!dialogState.has(d)) {
      const state = {index: dialogs.length, addedAt: performance.now(), stages: [], progress: [], closed: false};
      dialogs.push(state);
      dialogState.set(d, state);
    }
    return dialogState.get(d);
  };
  const mark = (row, stage) => {
    if (stage && stage !== row.stages.at(-1)) row.stages.push(stage);
  };
  const observer = new MutationObserver((records) => {
    const touched = new Set();
    for (const r of records) {
      if (r.type === "attributes") {
        if (!r.target.matches(stateSelector)) continue;
        const d = r.target.closest(dialogSelector);
        if (!d) continue;
        // oldValue recovers intermediate synchronous progress, in original mutation order.
        mark(remember(d), r.oldValue);
        touched.add(d);
      } else {
        for (const n of r.addedNodes) {
          if (n.nodeType === 1 && n.matches(dialogSelector)) { remember(n); touched.add(n); }
        }
        for (const n of r.removedNodes) {
          if (n.nodeType === 1 && n.matches(dialogSelector)) {
            remember(n).closed = true;
            touched.add(n);
          }
        }
      }
    }
    for (const d of touched) {
      const row = remember(d);
      row.last = view(d);
      mark(row, row.last.stage);
      const progress = /^公式 (\d+)\/(\d+).*失败 (\d+)/.exec(row.last.status);
      if (row.last.stage === "compile" && progress) {
        const [, completed, total, failed] = progress.map(Number);
        const previous = row.progress.at(-1);
        if ((!previous || completed >= previous.completed + 100 || completed === total) && completed !== previous?.completed && row.progress.length < 125) {
          row.progress.push({completed, total, failed, text: row.last.status});
        }
      }
    }
  });
  observer.observe(document, {subtree: true, childList: true, attributes: true, attributeFilter: ["data-stage"], attributeOldValue: true});
  document.addEventListener("click", (event) => {
    const e = event.target instanceof Element ? event.target : null;
    if (!e || clicks.length >= 40) return;
    const item = e.closest("button.b3-menu__item");
    const target = e.closest(".protyle-title__icon, .protyle-breadcrumb [data-type='doc']") ? "doc-menu" :
      e.closest(control.download) ? "download" : e.closest(control.cancel) ? "cancel" : e.closest(control.issues) ? "issues" :
        Object.keys(labels).find((k) => item && labelOf(item) === labels[k]);
    if (target) clicks.push({target, trusted: event.isTrusted, stage: e.closest(dialogSelector) ? view(e.closest(dialogSelector)).stage : null});
  }, {capture: true, passive: true});

  function target(kind, docId) {
    let candidates;
    if (kind === "menu") {
      const roots = [...document.querySelectorAll(".layout-tab-container .protyle")].filter((p) =>
        p.querySelector(`.protyle-title[data-node-id="${CSS.escape(docId)}"], .protyle-background[data-node-id="${CSS.escape(docId)}"], .protyle-breadcrumb [data-node-id="${CSS.escape(docId)}"]`));
      candidates = roots.flatMap((r) => [...r.querySelectorAll(".protyle-title__icon")].filter(visible));
      if (!candidates.length) candidates = roots.flatMap((r) => [...r.querySelectorAll(".protyle-breadcrumb [data-type='doc']")].filter(visible));
    } else if (kind === "plugin") {
      candidates = [...document.querySelectorAll('.b3-menu[data-from] button[data-id="plugin"]')].filter(visible);
    } else if (labels[kind]) {
      candidates = [...document.querySelectorAll('.b3-menu button[data-id="plugin"] .b3-menu__submenu button.b3-menu__item')].filter((e) => visible(e) && labelOf(e) === labels[kind]);
    } else {
      candidates = [...document.querySelectorAll(control[kind])].filter(visible);
    }
    const [e] = candidates;
    if (candidates.length !== 1) return {count: candidates.length};
    // Frozen menu may be internally scrollable; scroll only the native item into view, then hit-test.
    e.scrollIntoView({block: "nearest", inline: "nearest"});
    const r = e.getBoundingClientRect();
    const x = r.left + r.width / 2, y = r.top + r.height / 2;
    return {count: 1, x, y, hit: e.contains(document.elementFromPoint(x, y)), disabled: !!e.disabled,
      text: labelOf(e), tag: e.tagName, classes: e.className,
      menu: e.closest(".b3-menu")?.getAttribute("data-from") ?? null};
  }

  // The downloaded HTML is parsed in an inert template, with no navigation or resource requests.
  function inspect(html) {
    const template = document.createElement("template");
    template.innerHTML = html;
    const f = template.content;
    const rows = [...f.querySelectorAll("[data-formula-id]")].map((e) => {
      const image = e.querySelector("img");
      const math = e.querySelector("math");
      return {id: e.dataset.formulaId, display: e.matches(".formula--block") ? "block" : e.matches(".formula--inline") ? "inline" : null,
        source: image?.getAttribute("alt") ?? text(e.querySelector("code")), image: image?.getAttribute("src") ?? null,
        width: image ? Number(image.getAttribute("width")) : null, height: image ? Number(image.getAttribute("height")) : null,
        mathMl: math ? math.outerHTML : null, formulaFailure: e.matches(".export-failure"),
        fraction: Array.from(math?.querySelector("mfrac")?.children ?? [], text)};
    });
    // Return a unique resource table, not an entire repeated base64 payload for every formula.
    const resources = [...new Set(rows.flatMap((r) => r.image ? [r.image] : []))];
    for (const r of rows) { if (r.image) r.image = resources.indexOf(r.image); }
    return {rows, resources, title: text(f.querySelector("title")), main: !!f.querySelector("main"),
      issues: [...f.querySelectorAll(".export-report li")].map(text),
      otherImages: [...f.querySelectorAll("img:not([data-formula-id] img)")].map((i) => ({src: i.getAttribute("src"), alt: i.getAttribute("alt")})),
      csp: f.querySelector('meta[http-equiv="Content-Security-Policy"]')?.content ?? null,
      activeNodes: f.querySelectorAll("script,iframe,object,embed,link,base,form,svg").length,
      externalAttributes: [...f.querySelectorAll("[src],[href],[srcset]")].map((e) => e.getAttribute("src") ?? e.getAttribute("href") ?? e.getAttribute("srcset")).filter((x) => /^(?:\/|[a-z][a-z0-9+.-]*:)/i.test(x) && !x.startsWith("data:")),
    };
  }

  function readArtifactChunk(chunk, done = false) {
    if (chunk === null) { artifactChunks = {parts: [], units: 0}; return true; }
    if (!artifactChunks || typeof chunk !== "string" || chunk.length > 1024 * 1024 ||
        (artifactChunks.units += chunk.length) > 64 * 1024 * 1024) throw new Error("Unexpected gate artifact input size");
    artifactChunks.parts.push(chunk);
    if (!done) return true;
    const html = artifactChunks.parts.join("");
    artifactChunks = null;
    return inspect(html);
  }

  // E1-08 can count actual native Worker outcomes without injecting job messages.
  // Only the fixed fixture's exact source shapes are retained; no generic note capture.
  const uniqueWorker = {constructed:0, initialized:[], terminals:[], compiles:[], terminated:0};
  if (globalThis.__e108UniqueWorkerMeasurement === true && location.hostname === '127.0.0.1') {
    const NativeWorker = Worker;
    function observeWorker(url, options) {
      const worker = new NativeWorker(url, options);
      const resolved = new URL(url, location.href);
      if (resolved.origin !== location.origin || resolved.pathname !== '/plugins/siyuan-typst-plugin-next/typst-worker.mjs') return worker;
      const actor = ++uniqueWorker.constructed;
      const jobs = new Map();
      const {postMessage, terminate} = worker;
      const tuple = (m) => `${m.workerInstanceId}/${m.generation}/${m.job?.jobId ?? m.jobId ?? '-'}`;
      worker.addEventListener('message', (event) => {
        const m = event.data;
        if (!event.isTrusted || m?.protocolVersion !== 1 || m.kind !== 'result' || !jobs.has(tuple(m))) return;
        const key = tuple(m);
        const job = jobs.get(key);
        jobs.delete(key);
        const page = m.outcome?.artifact?.pages?.[0];
        uniqueWorker.terminals.push({actor,key,...job,type:m.outcome?.type,trusted:true,
          bounds:page?.viewBox ?? null,svgBytes:page?.svg?.length ?? 0});
      });
      worker.postMessage = function(...args) {
        const result = Reflect.apply(postMessage,this,args);
        const m = args[0];
        if (m?.protocolVersion !== 1) return result;
        if (m.kind === 'initialize') uniqueWorker.initialized.push({actor,tuple:tuple(m),sdk:m.engine?.sdkVersion});
        if (m.kind === 'compile') {
          const {source, display} = m.job.context;
          const match = /#rect\(width: (\d+)pt, height: 7pt, fill: red, stroke: none\)/.exec(source);
          const invalid = source.includes('e108uniqueinvalid');
          if (match || invalid) {
            const key = tuple(m);
            const job = {width:match ? Number(match[1]) : null, display, invalid};
            jobs.set(key,job);
            uniqueWorker.compiles.push({actor,key,...job});
          }
        }
        return result;
      };
      worker.terminate = function(...args) { uniqueWorker.terminated++; return Reflect.apply(terminate,this,args); };
      return worker;
    }
    Object.setPrototypeOf(observeWorker, NativeWorker);
    observeWorker.prototype = NativeWorker.prototype;
    globalThis.Worker = observeWorker;
  }

  function uniqueViewport(docId) {
    const editors = [...document.querySelectorAll('.layout-tab-container .protyle[data-node-id]')].filter(el =>
      el.dataset.nodeId === docId && visible(el));
    if (editors.length !== 1) return {editors:editors.length};
    const body = editors[0].querySelector('.protyle-content > .protyle-wysiwyg');
    if (!body) return {editors:1};
    const blocks = body.querySelectorAll('[data-type="NodeMathBlock"]').length;
    const inline = body.querySelectorAll('[data-type~="inline-math"]').length;
    return {editors:1, docId, blocks, inline, total:blocks + inline,
      storedBlocksMounted:[...body.children].filter(el => el.hasAttribute('data-node-id')).length,
      editorBox:body.getBoundingClientRect().toJSON()};
  }

  globalThis.__e107Probe = Object.freeze({target, inspect, readArtifactChunk, uniqueViewport, uniqueWorker:() => uniqueWorker, observe: () => ({
    dialogs, clicks, live: [...document.querySelectorAll(dialogSelector)].map(view),
    menu: [...document.querySelectorAll(".b3-menu[data-from] button.b3-menu__item")].filter(visible).slice(0, 55).map(labelOf),
  })});
})();
