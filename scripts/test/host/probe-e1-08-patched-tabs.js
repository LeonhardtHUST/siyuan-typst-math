// CDP preload for the sole page of the owned frozen Web fixture. A Worker reply
// can be deferred, but is never fabricated, and no native tab or formula is cloned.
(() => {
  if (location.hostname !== '127.0.0.1' || globalThis.__e108Tabs) return;
  const plugin = 'siyuan-typst-plugin-next';
  const path = `/plugins/${plugin}/typst-worker.mjs`;
  const NativeWorker = Worker;
  const events = [], inputs = [], held = new Map(), identities = new WeakMap();
  const id = (object) => object && (identities.get(object) || (identities.set(object, ++nextId), nextId));
  let nextId = 0, actors = 0, arm = null, native;
  const log = (kind, fields = {}) => events.push({seq: events.length + 1, kind, ...fields});
  const rect = (element) => {
    if (!element) return null;
    const {x, y, width, height} = element.getBoundingClientRect();
    return {x, y, width, height};
  };
  const visible = (element) => {
    const box = rect(element);
    return !!box && box.width > 0 && box.height > 0 && element.checkVisibility({checkOpacity:true, checkVisibilityCSS:true});
  };
  const panelSelector = '.layout-tab-container > [data-id]';
  const headerSelector = '.layout-tab-bar [data-type="tab-header"][data-id]';
  const nodeSelector = '.protyle-wysiwyg [data-subtype="math"][data-content]';
  for (const type of ['contextmenu', 'click', 'mouseover']) {
    document.addEventListener(type, (ev) => {
      const target = ev.target instanceof Element && ev.target.closest('[data-id],[data-href],.item__close');
      if (!target) return;
      const key = target.getAttribute('data-id') ?? target.getAttribute('data-href') ?? 'tab-close';
      inputs.push({kind:type, key, trusted:ev.isTrusted, x:ev.clientX, y:ev.clientY});
    }, true);
  }
  function wrappedWorker(url, options) {
    const worker = new NativeWorker(url, options);
    const resolved = new URL(url, location.href);
    if (resolved.origin !== location.origin || resolved.pathname !== path) return worker;
    const actor = ++actors, jobs = new Map(), listeners = new Map();
    const {postMessage, addEventListener, removeEventListener, terminate} = worker;
    const tuple = (m) => `${m.workerInstanceId}/${m.generation}/${m.job?.jobId ?? m.jobId ?? '-'}`;
    log('construct', {actor, url:resolved.href, type:options?.type, native:worker instanceof NativeWorker});
    worker.postMessage = function (...args) {
      const [m] = args;
      const result = Reflect.apply(postMessage, this, args);
      if (m?.protocolVersion !== 1) return result;
      const t = tuple(m);
      if (m.kind === 'compile') {
        const {source, display, baselinePolicy, templateVersion, resources} = m.job.context;
        const context = {source, display, baselinePolicy, templateVersion,
          resources: resources.map(({virtualPath, sha256, sizeBytes}) => ({virtualPath, sha256, sizeBytes}))};
        jobs.set(t, context);
        log('compile', {actor, tuple:t, ...context});
      } else if (m.kind === 'initialize' || m.kind === 'cancel' || m.kind === 'dispose') {
        log(m.kind, {actor, tuple:t, sdkVersion:m.engine?.sdkVersion, deadlineMs:m.deadlineMs});
      }
      return result;
    };
    worker.addEventListener = function(type, listener, options) {
      const wrapped = type === 'message' && typeof listener === 'function' && function (event) {
        const m = event.data;
        if (event.isTrusted && m?.protocolVersion === 1 && ['ready','result','error'].includes(m.kind)) {
          const t = tuple(m), page = m.outcome?.artifact?.pages?.[0];
          const result = {actor, tuple:t, trusted:true, message:m.kind, outcome:m.outcome?.type,
            code:m.code ?? m.outcome?.code, viewBox:page?.viewBox ?? null, svgBytes:page?.svg?.length ?? 0};
          if (arm && m.kind === 'result' && jobs.get(t)?.source.includes(arm.marker)) {
            held.set(arm.label, {event, listener, worker, result});
            log('hold', {...result, label:arm.label});
            arm = null;
            return;
          }
          log('receive', result);
        }
        return Reflect.apply(listener, this, [event]);
      };
      if (wrapped) listeners.set(listener, wrapped);
      return Reflect.apply(addEventListener, this, [type, wrapped || listener, options]);
    };
    worker.removeEventListener = function(type, listener, options) {
      const wrapped = type === 'message' ? listeners.get(listener) : undefined;
      if (wrapped) {
        listeners.delete(listener);
        log('remove-message-listener', {actor});
      }
      return Reflect.apply(removeEventListener, this, [type, wrapped ?? listener, options]);
    };
    worker.terminate = function(...args) {
      const result = Reflect.apply(terminate, this, args);
      log('terminate', {actor, replyListeners:listeners.size});
      return result;
    };
    return worker;
  }
  Object.setPrototypeOf(wrappedWorker, NativeWorker);
  wrappedWorker.prototype = NativeWorker.prototype;
  globalThis.Worker = wrappedWorker;

  function describe(node) {
    const preview = node.querySelector('[data-typst-preview]');
    const svg = preview?.shadowRoot?.querySelector('svg');
    const bbox = svg && visible(svg) && svg.getBBox();
    const key = node.getAttribute('data-render-typst');
    const vb = svg?.viewBox.baseVal;
    return {node:id(node), block:node.closest('[data-node-id]')?.dataset.nodeId ?? null, source:node.getAttribute('data-content'), key,
      box:rect(node), svg:visible(svg), hasSvg:!!svg, viewBox:svg?.getAttribute('viewBox') ?? null,
      svgBounds:vb && [vb.x,vb.y,vb.width,vb.height],
      ink:bbox ? [bbox.x,bbox.y,bbox.width,bbox.height] : null,
      katex:visible(node.querySelector('.katex')), preview:!!preview};
  }
  function snapshot() {
    const tabs = [...document.querySelectorAll(headerSelector)].filter(visible).map((el) => ({
      id:el.dataset.id, title:el.querySelector('.item__text')?.textContent, box:rect(el), header:id(el),
      pane:el.closest('[data-type="wnd"]')?.dataset.id ?? null,
      doc:el.querySelector('[data-document-title-id]')?.dataset.documentTitleId ?? null,
      focused:el.classList.contains('item--focus'),
    }));
    const editors = [...document.querySelectorAll('.protyle')].flatMap((root) => {
      const panel = root.closest(panelSelector);
      const doc = root.getAttribute('data-doc-id') || root.getAttribute('data-node-id');
      if (!panel || !/^\d{14}-[a-z0-9]{7}$/.test(doc) || root.closest('.block__popover,.protyle-preview') || !visible(root) ||
          !visible(root.querySelector('.protyle-wysiwyg'))) return [];
      return [{doc, root:id(root), panel:id(panel),
        tab:panel.dataset.id, box:rect(root), rows:[...root.querySelectorAll(nodeSelector)].filter(visible).map(describe)}];
    });
    return {href:location.href, frontend:document.documentElement.getAttribute('data-frontend'),
      mode:globalThis.__typstNextRenderMode?.get() ?? null, tabs, editors, inputs:inputs.slice(),
      live:{style:!!document.getElementById(`${plugin}-style`), marks:document.querySelectorAll('[data-render-typst],[data-typst-preview],[data-typst-katex-fallback]').length}};
  }
  function target(selector) {
    const candidates = [...document.querySelectorAll(selector)].filter(visible);
    if (candidates.length !== 1) return {count:candidates.length, menu:[...document.querySelectorAll('.b3-menu [data-id]')].filter(visible).map(e => e.dataset.id)};
    const element = candidates[0], {x,y,width,height} = rect(element);
    const point = {x:Math.round(x + width / 2), y:Math.round(y + height / 2)};
    return {count:1, ...point, hit:element.contains(document.elementFromPoint(point.x, point.y)), element:element.outerHTML.slice(0,260)};
  }
  let serviceCalls = 0;
  const wait = (ms) => new Promise(resolve => setTimeout(resolve, ms));
  function editorByTab(tab) {
    return [...document.querySelectorAll(panelSelector)].find(panel => panel.dataset.id === tab)?.querySelector('.protyle-content > .protyle-wysiwyg');
  }
  // Only these detached-on-exit exercises use transient DOM. Native tab identity,
  // native document resolution, cancellation and unload are measured separately.
  async function cacheOrder(tabs) {
    const report = {passed:false, stages:[], theme:[], error:null};
    const roots = tabs.map(editorByTab);
    const wrappers = [];
    const assert = (value,message) => { if (!value) throw Error(message); };
    const warm = new Map();
    try {
      assert(roots.length === 2 && roots.every(visible), 'Expected two visible verified editors for transient cache cases');
      const cases = {
        positive: ['block-math','inline-math','block-raw','inline-raw','block-math','inline-math','block-raw','inline-raw'],
        reverse: ['inline-raw','block-raw','inline-math','block-math','inline-raw','block-raw','inline-math','block-math'],
        interleave: ['block-math','inline-raw','block-math','block-raw','inline-raw','inline-math','block-raw','inline-math'],
      };
      for (const [order, sequence] of Object.entries(cases)) {
        const marker = `E108Cache${order}`;
        const body = `"${marker}"`;
        for (const [step, context] of sequence.entries()) {
          const [display, mode] = context.split('-');
          const lookup = `${order}:${context}`;
          const expected = warm.get(lookup) ?? null;
          const rootIndex = expected ? 1 - expected.rootIndex : step % 2;
          const wrapper = document.createElement('div');
          wrapper.dataset.e108Cache = `${order}-${step}`;
          wrapper.contentEditable = 'false';
          const element = document.createElement(display === 'block' ? 'div' : 'span');
          element.dataset.type = display === 'block' ? 'NodeMathBlock' : 'inline-math';
          element.dataset.content = `\\${mode === 'raw' ? 'traw' : 't'}{${body}}`;
          if (display === 'block') { element.className = 'render-node'; element.append(document.createElement('div')); }
          wrapper.append(element);
          wrappers.push(wrapper);
          const before = {seq:events.length, service:serviceCalls};
          const evidence = {order,step:step+1,display,mode,rootIndex,cold:!expected,workerDelta:null,serviceDelta:null};
          report.stages.push(evidence);
          roots[rootIndex].prepend(wrapper);
          const deadline = performance.now() + 10000;
          let presented;
          do {
            const shadow = element.querySelector('[data-typst-preview]')?.shadowRoot;
            const diagnostic = shadow?.querySelector('[data-typst-diagnostic]');
            assert(!diagnostic, `${order}/${context} unexpected diagnostic: ${diagnostic?.textContent}`);
            const result = describe(element);
            if (result.svg && result.key) { presented = result; break; }
            await wait(40);
          } while (performance.now() < deadline);
          assert(presented, `${order}/${context} did not render a visible preview`);
          await wait(110);
          const keyPrefix = 'typst-compile-context/v1:';
          assert(presented.key.startsWith(keyPrefix), `${order}/${context} wrong presentation key version`);
          const keyContext = JSON.parse(presented.key.slice(keyPrefix.length));
          const stages = events.slice(before.seq);
          const posted = stages.filter(event => event.kind === 'compile');
          const terminals = stages.filter(event => event.kind === 'receive' && event.message === 'result');
          Object.assign(evidence, {key:presented.key, viewBox:presented.viewBox, ink:presented.ink, workerDelta:posted.length,
            serviceDelta:serviceCalls-before.service, posted, terminals});
          assert(keyContext.display === display && keyContext.mode === mode && keyContext.source === body,
            `${order}/${context} wrong exact presentation context`);
          assert(evidence.ink[2] > 0 && evidence.ink[3] > 0, `${order}/${context} nonpositive ink`);
          assert(evidence.workerDelta === +!expected && evidence.serviceDelta === +!expected, `${order}/${context} wrong Worker or service delta`);
          if (expected) {
            assert(evidence.key === expected.key && evidence.viewBox === expected.viewBox &&
              JSON.stringify(evidence.ink) === JSON.stringify(expected.ink) && rootIndex !== expected.rootIndex,
              `${order}/${context} cross-view warm output did not match its own cold output`);
          } else {
            const policy = display === 'inline' && mode === 'math' ? 'inline-metadata' : 'none';
            assert(![...warm.values()].some(other => other.key === evidence.key), `${order}/${context} cold key collision`);
            assert(posted[0].source.includes(body) && posted[0].display === display && posted[0].baselinePolicy === policy && !posted[0].resources.length &&
              terminals.length === 1 && terminals[0].tuple === posted[0].tuple && terminals[0].actor === posted[0].actor &&
              terminals[0].trusted && terminals[0].outcome === 'success' && terminals[0].svgBytes > 0,
              `${order}/${context} wrong trusted compiler outcome or context`);
            warm.set(lookup,evidence);
          }
          if (display === 'block' && mode === 'math' && expected) {
            const svg = element.querySelector('[data-typst-preview]').shadowRoot.querySelector('svg');
            const path = svg.querySelector('.outline_glyph path, path.outline_glyph');
            assert(path, `${order} missing theme-aware cached glyph`);
            const beforeTheme = {seq:events.length, service:serviceCalls};
            wrapper.style.setProperty('--b3-graph-doc-point','rgb(171, 23, 41)');
            const red = getComputedStyle(path).fill;
            wrapper.style.setProperty('--b3-graph-doc-point','rgb(23, 87, 155)');
            const blue = getComputedStyle(path).fill;
            await wait(110);
            const theme = {order,red,blue,workerDelta:events.slice(beforeTheme.seq).filter(event => event.kind === 'compile').length,
              serviceDelta:serviceCalls-beforeTheme.service,sameKey:element.dataset.renderTypst === evidence.key};
            report.theme.push(theme);
            assert(red === 'rgb(171, 23, 41)' && blue === 'rgb(23, 87, 155)' && !theme.workerDelta && !theme.serviceDelta && theme.sameKey,
              `${order} live theme paint recompiled or changed cache identity`);
          }
          wrapper.remove();
        }
      }
      report.passed = true;
    } catch (error) { report.error = String(error); }
    finally { for (const wrapper of wrappers) wrapper.remove(); }
    return report;
  }
  globalThis.__e108Tabs = {
    snapshot, target, cacheOrder, hitService:() => { serviceCalls++; },
    worker:() => events.slice(),
    arm(label, marker) {
      if (arm || held.has(label) || !/^e108-[a-z]+\.txt$/.test(marker)) throw Error('Invalid hold');
      arm = {label, marker};
      return true;
    },
    release(label) {
      const h = held.get(label);
      if (!h?.event.isTrusted) throw Error('Missing genuine held event');
      log('deliver-held', {label, actor:h.result.actor, tuple:h.result.tuple, trusted:h.event.isTrusted});
      Reflect.apply(h.listener, h.worker, [h.event]);
      held.delete(label);
      return true;
    },
    captureNative(requireHost) { native = requireHost('siyuan')?.ProtyleMethod; },
    hasNative:() => typeof native?.mathRender === 'function',
  };
})();
