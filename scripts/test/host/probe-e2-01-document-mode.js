// Read-only observation and native hit testing for the owned frozen Web fixture.
(() => {
  const identities = new WeakMap(), inputs = [];
  let nextId = 0;
  const id = el => el && (identities.get(el) || (identities.set(el, ++nextId), nextId));
  const labels = {
    'doc-follow':'数学渲染：跟随全局档位 · Follow global · Math engine: 跟随全局档位 · Follow global',
    'doc-typst':'数学渲染：本文件强制 Typst · Force Typst · Math engine: 本文件强制 Typst · Force Typst',
    'doc-katex':'数学渲染：本文件强制 KaTeX · Force KaTeX · Math engine: 本文件强制 KaTeX · Force KaTeX',
    'block-follow':'本公式跟随文档档位 · Follow document · Formula override',
    'block-typst':'本公式强制 Typst · Force Typst · Formula override',
    'block-katex':'本公式强制 KaTeX · Force KaTeX · Formula override',
  };
  const label = el => (el?.querySelector('.b3-menu__label')?.textContent ?? '').trim().replace(/\s+/g,' ');
  const panelSelector = '.layout-tab-container > [data-id]';
  const headSelector = '.layout-tab-bar [data-type="tab-header"]';
  const editorSelector = '.protyle-content > .protyle-wysiwyg';
  const visible = el => !!el && el.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}) &&
    el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0;
  const selected = (scope, selector) => [...(scope?.querySelectorAll(selector) ?? [])].filter(visible);
  const menuItems = () => selected(document,'.b3-menu button.b3-menu__item');
  const attr = el => ({typst:el.getAttribute('custom-typstmath'),katex:el.getAttribute('custom-katexmath')});
  const menuState = () => menuItems().flatMap(el => {
    const value = label(el);
    return value ? [{id:el.dataset.id ?? null,label:value,from:el.closest('.b3-menu')?.getAttribute('data-from') ?? null}] : [];
  });
  for (const kind of ['click','contextmenu','mouseover']) document.addEventListener(kind, event => {
    if (!(event.target instanceof Element) || inputs.length >= 220) return;
    const e = event.target;
    const menu = e.closest('.b3-menu button.b3-menu__item');
    const gutter = e.closest('.protyle-gutters button[data-node-id]');
    const header = e.closest(headSelector);
    const link = e.closest('[data-href^="siyuan://blocks/"]');
    const key = menu && (Object.keys(labels).find(k => labels[k] === label(menu)) ?? menu.dataset.id) ||
      gutter?.dataset.nodeId || (e.closest('.protyle-title__icon,.protyle-breadcrumb [data-type="doc"]') && 'document-title') ||
      (header && e.closest('.item__close') && `close:${header.dataset.id}`) || link?.dataset.href ||
      header?.dataset.id || (kind === 'mouseover' && e.closest('[data-type="NodeMathBlock"][data-node-id]')?.dataset.nodeId);
    if (!key) return;
    inputs.push({kind,key,trust:event.isTrusted,from:menu?.closest('.b3-menu')?.getAttribute('data-from') ?? null});
  },true);
  function formula(el) {
    const container = el.querySelector('[data-typst-preview]');
    const svg = container?.shadowRoot?.querySelector('svg');
    const key = el.getAttribute('data-render-typst');
    // Typical keys are plain; record their stable decision/mode without the large asset section.
    let context;
    if (key?.startsWith('typst-compile-context/v1:')) {
      const decoded = JSON.parse(key.slice('typst-compile-context/v1:'.length));
      context = {decision:decoded.engineDecision,mode:decoded.mode,display:decoded.display,source:decoded.source};
    }
    const native = el.querySelector('.katex');
    const ink = visible(svg) && svg.getBBox();
    return {node:id(el),kind:el.tagName === 'SPAN' ? 'inline' : 'block',storedId:el.closest('[data-node-id]')?.dataset.nodeId ?? null,
      source:el.dataset.content,attrs:attr(el),claimed:!!key,context:context ?? null,svg:visible(svg),
      ink:ink ? [ink.x,ink.y,ink.width,ink.height] : null,viewBox:svg?.getAttribute('viewBox') ?? null,
      katex:visible(native),nativeText:native?.querySelector('.katex-html')?.textContent ?? null,
      fallback:el.getAttribute('data-typst-katex-fallback'),diagnostic:container?.shadowRoot?.querySelector('[data-typst-diagnostic]')?.textContent ?? null};
  }
  function snapshot() {
    const tabs = selected(document,headSelector).map(el => ({tab:el.dataset.id,pane:el.closest('[data-type="wnd"]')?.dataset.id,
      doc:el.querySelector('[data-document-title-id]')?.dataset.documentTitleId,title:el.querySelector('.item__text')?.textContent}));
    const editors = selected(document,panelSelector).flatMap(panel => {
      const root = panel.matches('.protyle') ? panel : panel.querySelector('.protyle[data-node-id]');
      const body = root?.querySelector(':scope > .protyle-content > .protyle-wysiwyg');
      if (!root?.dataset.nodeId || !visible(body)) return [];
      const nodes = [...body.querySelectorAll('div[data-type="NodeMathBlock"][data-content],span[data-type~="inline-math"][data-content]')];
      return [{doc:root.dataset.nodeId,tab:panel.dataset.id,root:id(root),body:id(body),attrs:attr(body),marker:!!body.querySelector('[data-typst-math-marker]'),rows:nodes.map(formula)}];
    });
    return {href:location.href,frontend:document.documentElement.getAttribute('data-frontend'),boot:document.documentElement.dataset.startupState,
      layout:!!globalThis.siyuan?.layout?.centerLayout?.children,mode:globalThis.__typstNextRenderMode?.get(),tabs,editors,inputs:inputs.slice()};
  }
  function target(kind, tab, block) {
    const panel = selected(document,panelSelector).find(e => e.dataset.id === tab);
    const head = selected(document,headSelector).find(e => e.dataset.id === tab);
    let candidates;
    if (kind === 'title') {
      candidates = selected(panel,'.protyle-title__icon');
      if (!candidates.length) candidates = selected(panel,'.protyle-breadcrumb [data-type="doc"]');
    } else if (kind === 'formula') {
      candidates = selected(panel,`${editorSelector} [data-type="NodeMathBlock"][data-node-id="${CSS.escape(block)}"]`);
    } else if (kind === 'paragraph') {
      candidates = selected(panel,`${editorSelector} [data-type="NodeParagraph"][data-node-id="${CSS.escape(block)}"]`);
    } else if (kind === 'gutter') {
      candidates = selected(panel,`.protyle-gutters button[data-node-id="${CSS.escape(block)}"]`);
    } else if (kind === 'header') candidates = head ? [head] : [];
    else if (kind === 'header-close') candidates = selected(head,'.item__close');
    else if (kind === 'fixture-link') candidates = selected(panel,`[data-href="siyuan://blocks/${CSS.escape(block)}"]`);
    else if (['split','splitLR','plugin'].includes(kind)) candidates = menuItems().filter(e => e.dataset.id === kind);
    else candidates = menuItems().filter(e => label(e) === labels[kind] && !!e.closest('.b3-menu button[data-id="plugin"] .b3-menu__submenu'));
    const [el] = candidates;
    if (candidates.length !== 1) return {count:candidates.length,menu:menuState()};
    if (kind !== 'gutter' && kind !== 'formula' && kind !== 'paragraph') el.scrollIntoView({block:'nearest',inline:'nearest'});
    const r = el.getBoundingClientRect();
    // The block frame has its own content hit target; avoid clicking it for gutter reveal.
    const x = Math.round(kind === 'formula' || kind === 'paragraph' ? r.left + Math.min(28,r.width/3) : r.left + r.width/2);
    const y = Math.round(r.top + r.height/2);
    return {count:1,x,y,hit:el.contains(document.elementFromPoint(x,y)),html:el.outerHTML.slice(0,340),label:label(el),
      from:el.closest('.b3-menu')?.getAttribute('data-from') ?? null};
  }
  const registry = [];
  let registryOverflow = false;
  globalThis.__e1RegistryLog = (stage,el,ctx,detail) => {
    if (!el?.closest('.protyle-wysiwyg')) return;
    if (registry.length >= 1500) { registryOverflow = true; return; }
    const panel = el.closest(panelSelector);
    registry.push({stage, node:id(el), call:id(ctx), tab:panel?.dataset.id ?? null, source:el.dataset.content,
      root:ctx?.rootID ?? null, isBlock:ctx?.isBlock ?? null, detail:detail ?? null, at:performance.now()});
  };
  globalThis.__e201Mode = {snapshot,target,menuState,registryCount:()=>registry.length,registry:()=>({rows:registry,overflow:registryOverflow})};
})();
