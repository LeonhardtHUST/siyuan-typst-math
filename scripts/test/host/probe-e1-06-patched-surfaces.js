// Frozen host CDP logpoints are the only source of registry trace events. This
// collector and the read-only DOM selectors never create or rerender a surface.
(() => {
  const trace = [];
  const ids = new WeakMap();
  let sequence = 0;
  let overflow = false;
  const identity = (obj) => {
    if (!obj) return null;
    if (!ids.has(obj)) ids.set(obj, ++sequence);
    return ids.get(obj);
  };
  const box = (element) => {
    if (!element) return null;
    const { x, y, width, height } = element.getBoundingClientRect();
    return { x, y, width, height };
  };
  const visible = (element) => {
    const bounds = box(element);
    return !!bounds && bounds.width > 0 && bounds.height > 0 &&
      element.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  };
  const tabSelector = '.layout-tab-bar [data-type="tab-header"][data-id]';
  const region = (node) => {
    const root = node.closest('.protyle');
    const popup = node.closest('.block__popover');
    const preview = node.closest('.protyle-preview');
    const tabPanel = root?.closest('.layout-tab-container > [data-id]');
    return { root: identity(root), tab: tabPanel?.dataset.id ?? null,
      popup: identity(popup), preview: identity(preview),
      block: node.closest('[data-node-id]')?.getAttribute('data-node-id') ?? null,
      cell: node.closest('td,th')?.tagName ?? null, rich: !!node.closest('.table__cell-rich') };
  };
  function frameState(node) {
    return { render: node.getAttribute('data-render'), marked: node.hasAttribute('data-render-typst'),
      previews: node.querySelectorAll('[data-typst-preview]').length,
      hostFrame: identity(node.firstElementChild), innerHolder: identity(node.firstElementChild?.firstElementChild),
      cursor: !!node.querySelector('.protyle-cursor') };
  }
  window.__e1RegistryLog = (stage, node, context, detail = null) => {
    if (!node) return;
    if (trace.length >= 512) { overflow = true; return; }
    trace.push({ stage, node: identity(node), source: node.getAttribute('data-content'), ...region(node),
      call: identity(context), detail,
      context: context ? { surface: context.surface, docMode: context.docMode, rootID: context.rootID,
        isBlock: context.isBlock, connected: context.isConnected, source: context.source } : null });
  };
  function snapshot(origin, cases, engine) {
    if (location.origin !== origin) throw new Error('Wrong fixture origin');
    const mode = window.__typstNextRenderMode?.get();
    const tabs = Array.from(document.querySelectorAll(tabSelector)).map((e) => ({
      id: e.dataset.id, title: e.querySelector('.item__text')?.textContent ?? e.textContent.trim(),
      visible: visible(e), selected: e.classList.contains('item--focus'),
    }));
    const rows = cases.map((expected) => {
      const candidates = Array.from(document.querySelectorAll('[data-subtype="math"][data-content]')).filter((element) => {
        if (element.getAttribute('data-content') !== expected.source) return false;
        const { block, tab, popup, preview } = region(element);
        if (expected.area === 'popup') return !!popup && block === expected.block && visible(element.closest('.block__popover'));
        if (expected.area === 'preview') return !popup && !!preview && tab === expected.tab && visible(element.closest('.protyle-preview'));
        return !!tab && !popup && !preview && block === expected.block && visible(element.closest('.protyle-wysiwyg'));
      });
      return { expected, candidates: candidates.map((element) => {
        const node = identity(element);
        const previews = Array.from(element.querySelectorAll('[data-typst-preview]'));
        const svg = previews[0]?.shadowRoot?.querySelector('svg');
        const isBlock = element.tagName === 'DIV';
        const katex = element.querySelector('.katex');
        const typography = element.closest('.b3-typography');
        const provedRegion = region(element);
        const events = trace.filter((event) => event.node === node);
        const latestClaim = events.findLast((event) => event.stage === 'claim');
        const steps = latestClaim ? events.filter((event) => event.call === latestClaim.call) : [];
        const lastKatex = events.findLastIndex((event) => event.stage === 'katex-render' && event.detail === 'string');
        const fromRegistry = !!latestClaim && latestClaim.call !== null &&
          latestClaim.detail === 'siyuan-typst-plugin-next/siyuan-typst-plugin-next' &&
          latestClaim.context.surface === expected.surface && latestClaim.context.docMode === expected.docMode &&
          latestClaim.context.isBlock === expected.isBlock && latestClaim.context.connected &&
          latestClaim.context.source === expected.source &&
          (!('contextRoot' in expected) || latestClaim.context.rootID === expected.contextRoot) &&
          steps.map((event) => event.stage).join(',') === 'claim,claim-record,render-result,visible' &&
          steps[1].detail === latestClaim.detail && steps[2].detail === true &&
          events.indexOf(steps[3]) > lastKatex;
        const claimed = element.hasAttribute('data-render-typst');
        const fallback = element.getAttribute('data-typst-katex-fallback');
        const output = { claimed, fallback, previews: previews.length, svg: box(svg),
          svgVisible: visible(svg), svgViewBox: svg?.getAttribute('viewBox') ?? null,
          katex: !!katex, katexBox: box(katex), katexVisible: visible(katex),
          previewKeyboardEdit: previews.some(p => p.hasAttribute('tabindex') || p.getAttribute('role') === 'button') };
        const tabMatched = expected.area !== 'editor' || tabs.some((tab) =>
          tab.id === provedRegion.tab && tab.selected && tab.visible && tab.title === expected.title);
        const structureMatches = expected.isBlock === isBlock && tabMatched &&
          (!expected.cell || provedRegion.cell === expected.cell);
        const typstOutput = structureMatches && claimed && previews.length === 1 &&
          output.svgVisible && !!output.svgViewBox && !output.katexVisible;
        const nativeKatex = structureMatches && !claimed && !fallback && !previews.length &&
          output.katexVisible && lastKatex >= 0 && (!latestClaim || lastKatex > events.indexOf(latestClaim));
        return { node, tag: element.tagName, nodeBox: box(element), ...provedRegion,
          typographyAncestor: typography?.getAttribute('class') ?? null,
          nodeHtml: element.outerHTML.slice(0, 350), frame: isBlock ? frameState(element) : null,
          output, events, fromRegistry, typstOutput, nativeKatex,
          passed: engine === 'katex' ? nativeKatex :
            typstOutput && (expected.allowDomScan === true || (fromRegistry && !katex)) };
      }) };
    });
    return { mode, href: location.href, frontend: document.documentElement.getAttribute('data-frontend'),
      rows, tabs, popups: document.querySelectorAll('.block__popover').length,
      previews: Array.from(document.querySelectorAll('.protyle-preview')).filter(visible).length,
      overflow, traceLength: trace.length,
      passed: !overflow && (cases.every((item) => item.expectDisabled === true) ? mode === undefined : mode === `${engine}-first`) && rows.every((row) =>
        row.candidates.length === 1 && row.candidates[0].passed) };
  }
  // Obtain coordinates only for a visible native target; verify the browser hit target.
  function target(selector, text) {
    const candidates = Array.from(document.querySelectorAll(selector)).filter((e) =>
      visible(e) && (text === undefined || e.textContent.trim() === text));
    if (candidates.length !== 1) return { count: candidates.length };
    const element = candidates[0];
    const rect = box(element);
    const x = Math.round(rect.x + rect.width / 2);
    const y = Math.round(rect.y + rect.height / 2);
    const hit = document.elementFromPoint(x, y);
    return { count: 1, x, y, hit: !!hit && element.contains(hit),
      target: element.outerHTML.slice(0, 320), hitTarget: hit?.outerHTML.slice(0, 180) ?? null };
  }
  let nativeImport = null;
  let nativeMathApi = null;
  let lateTarget = null;
  const lateSource = 'c+d+932016';
  function captureNative(requireHost) {
    const module = requireHost('siyuan');
    nativeMathApi = module?.ProtyleMethod ?? null;
    nativeImport = { nativeMathRender: typeof module?.ProtyleMethod?.mathRender,
      globalMathRender: typeof window.Protyle?.mathRender };
  }
  function tabSwitch(root) {
    root?.querySelectorAll('[data-subtype="math"]').forEach((node) =>
      window.__e1RegistryLog('native-switch-protyle', node, null, frameState(node)));
  }
  function dispatchTransient(origin, docId, blockId) {
    if (location.origin !== origin || ![docId, blockId].every(s => /^\d{14}-[a-z0-9]{7}$/.test(s)) ||
        lateTarget || typeof nativeMathApi?.mathRender !== 'function') throw new Error('Expected verified fixture/native host only');
    const candidates = [...document.querySelectorAll(`div[data-type="NodeMathBlock"][data-node-id="${blockId}"][data-content="c+d"]`)]
      .filter(node => visible(node) && node.closest('.protyle')?.getAttribute('data-node-id') === docId &&
        node.closest('.protyle-wysiwyg') && !node.closest('.block__popover,.protyle-preview'));
    if (candidates.length !== 1 || !window.__typstNextRenderMode || window.__typstNextRenderMode.get() !== 'typst-first') throw new Error('Expected one active mounted synthetic block');
    const [node] = candidates;
    lateTarget = node;
    globalThis.__e106LateReply.arm(lateSource);
    node.setAttribute('data-content', lateSource);
    node.removeAttribute('data-render');
    void Promise.resolve(nativeMathApi.mathRender(node, undefined, true, {surface:'editor',rootID:docId,docMode:'editable'})).catch(() => undefined);
    return {id:identity(node), source:lateSource};
  }
  function restoreTransient() {
    if (!lateTarget) return false;
    if (lateTarget.getAttribute('data-content') === lateSource) {
      lateTarget.setAttribute('data-content','c+d');
      lateTarget.removeAttribute('data-render');
    }
    lateTarget = null;
    return true;
  }
  window.__e106Patched = { snapshot, target, frameState, captureNative, tabSwitch, dispatchTransient, restoreTransient,
    hasNative: () => nativeImport?.nativeMathRender === 'function', nativeImport: () => nativeImport,
    trace: () => ({ overflow, trace: trace.slice() }) };
})();
