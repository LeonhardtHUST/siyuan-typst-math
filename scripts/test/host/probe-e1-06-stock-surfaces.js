// Read-only DOM observation for the isolated stock Electron restart fixture.
(({origin, docs, linkBlock}) => {
  if (location.origin !== origin || !Array.isArray(docs) || docs.length !== 2 ||
      ![...docs, linkBlock].every((s) => /^\d{14}-[a-z0-9]{7}$/.test(s))) return null;
  const bounds = (e) => {
    const r = e?.getBoundingClientRect();
    return r?.width > 0 && r.height > 0 && getComputedStyle(e).visibility === 'visible' ?
      {x:r.x,y:r.y,width:r.width,height:r.height} : null;
  };
  const target = (e) => {
    const box = bounds(e);
    if (!box) return null;
    const x = box.x + box.width / 2, y = box.y + box.height / 2;
    const hit = document.elementFromPoint(x, y);
    return { x, y, hittable: e === hit || e.contains(hit) };
  };
  const panes = [...document.querySelectorAll('.layout-tab-container .protyle[data-node-id]')]
    .filter(p => docs.includes(p.dataset.nodeId) && !p.closest('.block__popover'));
  const editor = panes.find(p => bounds(p));
  const rows = (r) => [...r?.querySelectorAll('.protyle-wysiwyg [data-subtype="math"][data-content]') ?? []]
    .filter(e => e.closest('.protyle') === r)
    .map(e => {
      const svgs = [...e.querySelectorAll('[data-typst-preview]')].map(p => p.shadowRoot?.querySelector('svg')).filter(Boolean);
      const [svg] = svgs;
      return { source:e.dataset.content, block:e.closest('[data-node-id]')?.dataset.nodeId ?? null,
        type:e.dataset.type, table:!!e.closest('.table__cell-rich, td'), claimed:e.hasAttribute('data-render-typst'),
        nodeVisible:!!bounds(e), svgVisible:!!bounds(svg), svgs:svgs.length,
        katexVisible:!!bounds(e.querySelector('.katex:not(.katex-error)')) };
    });
  const tabHeaders = [...document.querySelectorAll('.layout-tab-bar [data-id]')];
  const livePopovers = [...document.querySelectorAll('.block__popover .protyle')].filter(bounds);
  return {
    href:location.href, mode:window.__typstNextRenderMode?.get() ?? null, active:editor?.dataset.nodeId ?? null,
    tabs:panes.map(p => { const tab = p.closest('.layout-tab-container [data-id]')?.dataset.id ?? null;
      const header = tabHeaders.find(h => h.dataset.id === tab);
      return { doc:p.dataset.nodeId, tab, header:target(header), className:header?.className ?? null, visible:!!bounds(p) }; }),
    math:rows(editor),
    hover:target(editor?.querySelector(`[data-href="siyuan://blocks/${linkBlock}"]`)),
    popovers:livePopovers.map(p => ({doc:p.dataset.nodeId ?? null, root:p.dataset.id ?? null, nestedInTab:panes.some(t => t.contains(p)), math:rows(p)})),
    samplePanes:[...document.querySelectorAll('.protyle[data-node-id]')].slice(0,12).map(p=>({doc:p.dataset.nodeId,tab:p.dataset.id??null,className:p.className,parent:p.parentElement?.className??null,visible:!!bounds(p)})),
    sampleHeaders:tabHeaders.slice(0,12).map(h=>({id:h.dataset.id,className:h.className, text:h.textContent.trim().slice(0,80), target:target(h)})),
    floatSettings:{mode:window.siyuan?.config?.editor?.floatWindowMode, delay:window.siyuan?.config?.editor?.floatWindowDelay},
  };
})
