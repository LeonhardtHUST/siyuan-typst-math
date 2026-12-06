// CDP expression; caller owns the isolated host and fixture. No fixture creation or persistence.
// Evaluate `(${probeText})({ origin, docId, cases, recreate: true })`; result is a JSON-safe object.
(({ origin, docId, rootSelector = '.protyle[data-node-id]', cases = [], recreate = false,
  profile = 'candidate', maxBlockGapEm = 1.25, maxUnexplainedSlackPx = 2, tolerancePx = 0.5 } = {}) => {
  const source = 'f " Riemann 可积" arrow.r.double f " Lebesgue 可积",';
  if (typeof origin !== 'string' || location.origin !== origin || typeof docId !== 'string' || !docId) {
    return { ready: false, pass: false, reason: 'explicit fixture origin and document id required' };
  }
  if (!['candidate', 'legacy'].includes(profile) || (profile === 'legacy' && recreate) ||
    !Number.isFinite(maxBlockGapEm) || maxBlockGapEm <= 0 || !Number.isFinite(maxUnexplainedSlackPx) || maxUnexplainedSlackPx < 0 ||
    !Number.isFinite(tolerancePx) || tolerancePx < 0 ||
    !Array.isArray(cases) || cases.some((c) => !c || typeof c.id !== 'string' || c.id === 'riemann' ||
      typeof c.source !== 'string' || !['block-control', 'raw-control', 'inline-control'].includes(c.role)) ||
    new Set(cases.map((c) => c.id)).size !== cases.length) {
    return { ready: false, pass: false, reason: 'invalid options (legacy is read-only)' };
  }
  const roots = [...document.querySelectorAll(rootSelector)].filter((el) =>
    el.getAttribute('data-node-id') === docId && el.getClientRects().length &&
    el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0);
  if (roots.length !== 1) return { ready: false, pass: false, rootMatches: roots.length, reason: 'fixture root is absent or ambiguous' };
  const root = roots[0];
  const num = (s) => Number.parseFloat(s) || 0;
  const xywh = ({ x, y, width, height }) => ({ x, y, width, height });
  const positive = (r) => r && Object.values(r).every(Number.isFinite) && r.width > 0 && r.height > 0;
  const margins = (outer, inner) => ({
    left: inner.x - outer.x, top: inner.y - outer.y,
    right: outer.x + outer.width - inner.x - inner.width,
    bottom: outer.y + outer.height - inner.y - inner.height,
  });
  const edges = (r, fn) => ({ left: fn(r.left, 'x'), right: fn(r.right, 'x'), top: fn(r.top, 'y'), bottom: fn(r.bottom, 'y') });
  const contains = (m, eps = tolerancePx) => Object.values(m).every((v) => v >= -eps);
  const parent = (el) => el.assignedSlot ?? el.parentElement ?? el.getRootNode().host ?? null;
  function mapRect(r, m) {
    const pts = [[r.x, r.y], [r.x + r.width, r.y], [r.x, r.y + r.height], [r.x + r.width, r.y + r.height]];
    const x = pts.map(([x, y]) => m.a * x + m.c * y + m.e);
    const y = pts.map(([x, y]) => m.b * x + m.d * y + m.f);
    return { x: Math.min(...x), y: Math.min(...y), width: Math.max(...x) - Math.min(...x), height: Math.max(...y) - Math.min(...y) };
  }
  const clipping = (value) => ['hidden', 'clip', 'auto', 'scroll', 'overlay'].includes(value);
  function cssBox(el) {
    const cs = getComputedStyle(el);
    const rect = xywh(el.getBoundingClientRect());
    const border = [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth].map(num);
    const padding = [cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft].map(num);
    const client = { x: el.clientLeft, y: el.clientTop, width: el.clientWidth, height: el.clientHeight };
    const allowBox = cs.display !== 'contents' && cs.display !== 'inline';
    const scale = { x: el.offsetWidth ? rect.width / el.offsetWidth : 1, y: el.offsetHeight ? rect.height / el.offsetHeight : 1 };
    const clientPx = allowBox ? {
      x: rect.x + client.x * scale.x, y: rect.y + client.y * scale.y,
      width: client.width * scale.x, height: client.height * scale.y,
    } : null;
    return {
      tag: el.localName, id: el.id || null, classes: el.getAttribute('class'), nodeId: el.getAttribute('data-node-id'),
      rect, client, clientPx, scroll: { x: el.scrollLeft, y: el.scrollTop, width: el.scrollWidth, height: el.scrollHeight },
      display: cs.display, position: cs.position, visibility: cs.visibility, opacity: cs.opacity,
      alignItems: cs.alignItems, flexDirection: cs.flexDirection, writingMode: cs.writingMode, inlineHeight: el.style?.height || null,
      cssToScreen: scale,
      width: cs.width, height: cs.height, boxSizing: cs.boxSizing, minHeight: cs.minHeight, maxHeight: cs.maxHeight, maxWidth: cs.maxWidth,
      lineHeight: cs.lineHeight, fontSize: cs.fontSize, verticalAlign: cs.verticalAlign,
      margin: [cs.marginTop, cs.marginRight, cs.marginBottom, cs.marginLeft], padding, border,
      overflow: [cs.overflowX, cs.overflowY], overflowClipMargin: cs.overflowClipMargin ?? null,
      clip: cs.clip, clipPath: cs.clipPath, maskImage: cs.maskImage, contain: cs.contain,
      borderRadius: cs.borderRadius,
      cornerRadii: [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomRightRadius, cs.borderBottomLeftRadius],
      transform: cs.transform, scale: cs.scale, rotate: cs.rotate,
    };
  }
  function specialClip(box, inkPx) {
    const unmodeled = box.clipPath !== 'none' || box.clip !== 'auto' ||
      (box.maskImage !== 'none' && box.maskImage !== '') || /\b(?:paint|strict|content)\b/.test(box.contain) ||
      (box.overflow.includes('clip') && box.overflowClipMargin !== null && box.overflowClipMargin !== '0px');
    const borderGap = margins(box.rect, inkPx);
    const radiusPx = (value, axis) => {
      if (/^\d+(?:\.\d+)?%$/.test(value)) return num(value) / 100 * (axis === 'x' ? box.rect.width : box.rect.height);
      if (/^\d+(?:\.\d+)?px$/.test(value)) return num(value) * box.cssToScreen[axis];
      return null;
    };
    const corners = box.overflow.some(clipping) ? [['left','top'], ['right','top'], ['right','bottom'], ['left','bottom']].map(([x,y], i) => {
      // No need to model the ellipse: an ink box entirely beyond either outer border radius
      // cannot enter the affected corner. CSS radius normalization only shrinks that region.
      const pair = (box.cornerRadii[i] ?? '').split(/\s+/);
      const rx = radiusPx(pair[0], 'x');
      const ry = radiusPx(pair[1] ?? pair[0], 'y');
      return { corner: `${y}-${x}`, radiusPx: { x: rx, y: ry }, inkSlackToBorderPx: { x: borderGap[x], y: borderGap[y] },
        clear: rx === 0 || ry === 0 || (rx !== null && borderGap[x] >= rx) || (ry !== null && borderGap[y] >= ry) };
    }) : [];
    return { unmodeled, corners, inkClearOfSpecialClip: !unmodeled && corners.every(({ clear }) => clear) };
  }
  function blockSlackProfile(box, viewportPx, inkPx, displayFrame) {
    const scaleY = box.cssToScreen.y;
    const outerTop = (box.padding[0] + box.border[0]) * scaleY;
    const outerBottom = (box.padding[2] + box.border[2]) * scaleY;
    // The stock direct .katex-display frame adds its own distinct padding.
    // Attribute those known insets, not margins or arbitrary descendant gaps.
    const frameTop = displayFrame ? (displayFrame.padding[0] + displayFrame.border[0]) * displayFrame.cssToScreen.y : 0;
    const frameBottom = displayFrame ? (displayFrame.padding[2] + displayFrame.border[2]) * displayFrame.cssToScreen.y : 0;
    const top = outerTop + frameTop;
    const bottom = outerBottom + frameBottom;
    const minHeight = /^\d+(?:\.\d+)?px$/.test(box.minHeight) ? num(box.minHeight) * scaleY : null;
    const borderMinHeight = minHeight === null ? null : box.boxSizing === 'border-box' ? Math.max(minHeight, outerTop + outerBottom) : minHeight + outerTop + outerBottom;
    const centeredRow = ['flex', 'inline-flex'].includes(box.display) && box.alignItems === 'center' &&
      ['row', 'row-reverse'].includes(box.flexDirection) && box.writingMode === 'horizontal-tb';
    // Attribution only: even an exactly centered host minimum does not excuse excess
    // whitespace around a block whose Typst layout is expected to be compact.
    const floorBinds = !box.inlineHeight && centeredRow && minHeight !== null &&
      Math.abs(box.rect.height - borderMinHeight) <= tolerancePx && borderMinHeight >= viewportPx.height + top + bottom;
    const extraForFloorPerSidePx = floorBinds ? (borderMinHeight - viewportPx.height - top - bottom) / 2 : 0;
    const actual = margins(box.rect, viewportPx);
    const expected = { top: top + extraForFloorPerSidePx, bottom: bottom + extraForFloorPerSidePx };
    const unexplained = { top: actual.top - expected.top, bottom: actual.bottom - expected.bottom };
    const beyondCompactProfilePx = { top: actual.top - top, bottom: actual.bottom - bottom };
    const internalPx = viewportPx.height - inkPx.height;
    const internalLimitPx = maxBlockGapEm * num(box.fontSize) * scaleY + tolerancePx;
    const inCompactProfile = Math.max(Math.abs(beyondCompactProfilePx.top), Math.abs(beyondCompactProfilePx.bottom)) <=
      maxUnexplainedSlackPx + tolerancePx;
    const insetBudgetPx = 0.75 * num(box.fontSize) * scaleY;
    const frameInsetsPlausible = Math.max(top, bottom) <= insetBudgetPx + tolerancePx;
    return { actualPx: { top: actual.top, bottom: actual.bottom }, paddingAndBorderPx: { top, bottom },
      frameInsetsPx: { top: frameTop, bottom: frameBottom }, insetBudgetPx, frameInsetsPlausible,
      computedMinHeightPx: minHeight, borderMinHeightPx: borderMinHeight, centeredRow, floorBinds, extraForFloorPerSidePx,
      expectedIncludingFloorPx: expected, unexplainedAfterFloorPx: unexplained, beyondCompactProfilePx, inCompactProfile, internalPx, internalLimitPx,
      pass: num(box.fontSize) > 0 && Math.min(actual.top, actual.bottom) >= -tolerancePx &&
        frameInsetsPlausible && inCompactProfile && internalPx >= -tolerancePx && internalPx <= internalLimitPx };
  }
  function measurement(node, svg) {
    const viewBox = xywh(svg.viewBox.baseVal);
    const ink = xywh(svg.getBBox());
    const matrix = svg.getScreenCTM();
    if (!positive(viewBox) || !positive(ink) || !matrix) return { available: false, viewBox, ink, reason: 'missing positive viewBox/getBBox or screen CTM' };
    const ctm = Object.fromEntries(['a', 'b', 'c', 'd', 'e', 'f'].map((k) => [k, matrix[k]]));
    const cssPxPerSvgUnit = { x: Math.hypot(ctm.a, ctm.b), y: Math.hypot(ctm.c, ctm.d) };
    const axisAligned = Math.abs(ctm.b) < 1e-6 && Math.abs(ctm.c) < 1e-6 && ctm.a > 0 && ctm.d > 0;
    const inkPx = mapRect(ink, ctm);
    const mappedViewBoxPx = mapRect(viewBox, ctm);
    const svgBox = cssBox(svg);
    // getBoundingClientRect is a border-box; SVG's paint viewport is its content box.
    const insets = svgBox.border.map((v, i) => v + svgBox.padding[i]);
    const borderBox = svgBox.boxSizing === 'border-box';
    const unitX = svgBox.rect.width / (num(svgBox.width) + (borderBox ? 0 : insets[1] + insets[3]) || svgBox.rect.width || 1);
    const unitY = svgBox.rect.height / (num(svgBox.height) + (borderBox ? 0 : insets[0] + insets[2]) || svgBox.rect.height || 1);
    const viewportInsets = insets.map((v, i) => v * (i % 2 ? unitX : unitY));
    const viewportPx = { x: svgBox.rect.x + viewportInsets[3], y: svgBox.rect.y + viewportInsets[0],
      width: svgBox.rect.width - viewportInsets[1] - viewportInsets[3], height: svgBox.rect.height - viewportInsets[0] - viewportInsets[2] };
    if (!positive(viewportPx) || !positive(inkPx)) return { available: false, viewBox, ink, ctm, viewportPx, reason: 'unlaid-out SVG viewport' };
    const nodeBox = cssBox(node);
    const slack = margins(nodeBox.rect, viewportPx);
    const svgSpecialClip = specialClip(svgBox, inkPx);
    const ancestors = [];
    let displayFrame = null;
    for (let el = parent(svg); el; el = parent(el)) {
      const box = cssBox(el);
      if (parent(el) === node && el.classList.contains('katex-display')) displayFrame = box;
      const [x, y] = box.overflow.map(clipping);
      const clipSlackPx = box.clientPx ? margins(box.clientPx, inkPx) : null;
      const clipDetails = specialClip(box, inkPx);
      // HTML document scrolling clips at the browser viewport, recorded separately below.
      const delegatedToViewport = el === document.documentElement || el === document.scrollingElement;
      const axisChecks = !clipSlackPx || delegatedToViewport ? { x: null, y: null } : {
        x: x ? Math.min(clipSlackPx.left, clipSlackPx.right) >= -tolerancePx : null,
        y: y ? Math.min(clipSlackPx.top, clipSlackPx.bottom) >= -tolerancePx : null,
      };
      ancestors.push({ ...box, isFormulaNode: el === node, isFixtureRoot: el === root,
        clipSlackPx, clips: { x, y }, axisChecks, delegatedToViewport, clipDetails, nonRectangularClip: !clipDetails.inkClearOfSpecialClip });
    }
    const slackProfile = blockSlackProfile(nodeBox, viewportPx, inkPx, displayFrame);
    const vv = window.visualViewport;
    const layoutViewportPx = { x: 0, y: 0, width: document.documentElement.clientWidth, height: document.documentElement.clientHeight };
    const visualViewportPx = vv ? { x: vv.offsetLeft, y: vv.offsetTop, width: vv.width, height: vv.height, scale: vv.scale } : null;
    const screenViewportSlackPx = margins(visualViewportPx ?? layoutViewportPx, inkPx);
    const viewBoxSlack = margins(viewBox, ink);
    const viewBoxSlackPx = margins(mappedViewBoxPx, inkPx);
    const svgViewportSlackPx = margins(viewportPx, inkPx);
    const svgClippedAxes = svgBox.overflow.map(clipping);
    return {
      available: true, viewBox, ink, ctm, axisAligned, cssPxPerSvgUnit, inkPx, mappedViewBoxPx, viewportPx,
      svgBox, svgSpecialClip, formulaBox: nodeBox, ancestors, slackProfile,
      svgAttributes: Object.fromEntries(['viewBox', 'data-width', 'data-height', 'width', 'height', 'preserveAspectRatio', 'style'].map((name) => [name, svg.getAttribute(name)])),
      browserViewport: { layoutViewportPx, visualViewportPx, screenViewportSlackPx, devicePixelRatio: window.devicePixelRatio,
        inkOnscreen: contains(screenViewportSlackPx) },
      slack: { viewBoxUnits: viewBoxSlack, viewBoxPx: viewBoxSlackPx,
        viewBoxNormalized: edges(viewBoxSlack, (v, axis) => v / (axis === 'x' ? viewBox.width : viewBox.height)),
        svgViewportPx: svgViewportSlackPx, formulaToViewportPx: slack, formulaToInkPx: margins(nodeBox.rect, inkPx),
        verticalFormulaMinusViewportPx: nodeBox.rect.height - viewportPx.height,
        verticalViewportMinusInkPx: viewportPx.height - inkPx.height },
      checks: {
        viewBoxContainsInk: axisAligned && contains(viewBoxSlackPx),
        svgViewportContainsInk: axisAligned && contains(svgViewportSlackPx),
        svgOverflowClipsInk: axisAligned && ((svgClippedAxes[0] && Math.min(svgViewportSlackPx.left, svgViewportSlackPx.right) < -tolerancePx) ||
          (svgClippedAxes[1] && Math.min(svgViewportSlackPx.top, svgViewportSlackPx.bottom) < -tolerancePx)),
        rectangularAncestorsDoNotClip: axisAligned && ancestors.every((a) => a.axisChecks.x !== false && a.axisChecks.y !== false),
        svgHasNoSpecialClip: svgSpecialClip.inkClearOfSpecialClip,
        noSpecialAncestorClip: ancestors.every((a) => a.clipDetails.inkClearOfSpecialClip),
        visiblyStyled: [svgBox, ...ancestors].every((a) => a.visibility === 'visible' && a.opacity !== '0'),
        scaleIsUniform: axisAligned && Math.abs(cssPxPerSvgUnit.x / cssPxPerSvgUnit.y - 1) < 0.02,
        blockHasBoundedVerticalSlack: slackProfile.pass,
      },
    };
  }
  const select = 'div[data-type="NodeMathBlock"], span[data-type~="inline-math"]';
  const nodes = [...root.querySelectorAll(select)].filter((el) => root.matches('.protyle') ? el.closest('.protyle') === root : true);
  const allCases = [{ id: 'riemann', role: 'target', source }, ...cases];
  const matches = allCases.map((entry) => ({ entry, nodes: nodes.filter((el) =>
    el.matches('span[data-type~="inline-math"]') === (entry.role === 'inline-control') && el.getAttribute('data-content') === entry.source &&
    (entry.nodeId === undefined || el.closest('[data-node-id]')?.getAttribute('data-node-id') === entry.nodeId)) }));
  function read({ entry, nodes }) {
    if (nodes.length !== 1) return { ...entry, matchCount: nodes.length, available: false, pass: false };
    const [node] = nodes;
    const previews = [...node.querySelectorAll('[data-typst-preview], .typst-display')];
    if (profile === 'legacy') previews.push(node.firstElementChild, node.firstElementChild?.firstElementChild);
    const svgs = [...new Set(previews)].flatMap((p) =>
      [...(p?.shadowRoot?.children ?? [])].filter((el) => el.localName === 'svg' && el.namespaceURI === 'http://www.w3.org/2000/svg'));
    const layout = node.getAttribute('data-typst-layout');
    const claimed = node.hasAttribute('data-render-typst');
    const info = { ...entry, nodeId: node.closest('[data-node-id]')?.getAttribute('data-node-id'), matchCount: 1, svgCount: svgs.length, layout, claimed };
    if (svgs.length !== 1) return { ...info, available: false, pass: false };
    const [svg] = svgs;
    try {
      const geometry = measurement(node, svg);
      const c = geometry.checks;
      const mathBlock = entry.role === 'block-control' || entry.role === 'target';
      const pass = profile === 'legacy' ? null : !!(geometry.available && claimed && c.visiblyStyled && (mathBlock ?
        layout === 'measured' && c.viewBoxContainsInk && c.svgViewportContainsInk && c.rectangularAncestorsDoNotClip &&
        c.svgHasNoSpecialClip && c.noSpecialAncestorClip && c.scaleIsUniform && c.blockHasBoundedVerticalSlack :
        entry.role === 'raw-control' ? layout === 'skipped' : layout === null && c.rectangularAncestorsDoNotClip));
      return { ...info, available: geometry.available, geometry, pass };
    } catch (err) { return { ...info, available: false, pass: false, error: String(err) }; }
  }
  const rows = matches.map(read);
  const ready = rows.every((row) => row.available);
  let controlledRecreation = { requested: recreate, performed: false, pass: !recreate };
  if (recreate && ready && rows[0].pass) {
    const node = matches[0].nodes[0];
    const svg = [...node.querySelectorAll('[data-typst-preview], .typst-display')].flatMap((p) =>
      [...(p.shadowRoot?.children ?? [])]).find((el) => el.localName === 'svg');
    const before = rows[0].geometry;
    const attrs = ['viewBox', 'height', 'style'];
    const saved = attrs.map((name) => [name, svg.getAttribute(name)]);
    const top = before.ink.y + Math.min(before.ink.height / 4, Math.max(0.729, 2 * tolerancePx / before.cssPxPerSvgUnit.y));
    const proposed = { ...before.viewBox, y: top, height: before.viewBox.y + before.viewBox.height - top };
    let after, error;
    try {
      svg.setAttribute('viewBox', [proposed.x, proposed.y, proposed.width, proposed.height].join(' '));
      svg.style.setProperty('height', `${num(before.svgBox.height) * proposed.height / before.viewBox.height}px`, 'important');
      svg.style.setProperty('overflow', 'hidden', 'important');
      after = measurement(node, svg);
    } catch (err) { error = String(err); }
    finally {
      for (const [name, value] of saved) value === null ? svg.removeAttribute(name) : svg.setAttribute(name, value);
    }
    const restored = matches.map(read);
    // The controlled mutation never writes source, renderer keys, host styles, or persistent state.
    const unchanged = restored.map((row, i) => JSON.stringify(row) === JSON.stringify(rows[i]));
    const sameInk = !!after?.ink && Object.keys(before.ink).every((k) => Math.abs(before.ink[k] - after.ink[k]) < 0.001);
    controlledRecreation = {
      requested: true, performed: true, kind: 'same-dom-synthetic-top-clip-not-legacy-binary', proposed, saved, after, error,
      sameInk, restoredTarget: unchanged[0], restoredControls: unchanged.slice(1),
      pass: !!(sameInk && after?.checks?.svgOverflowClipsInk && !after.checks.viewBoxContainsInk && unchanged.every(Boolean)),
    };
  }
  return {
    schema: 'e1-06-height-v1', docId, profile, ready, pass: profile === 'legacy' ? null : ready && rows.every((r) => r.pass) && controlledRecreation.pass,
    thresholds: { tolerancePx, maxBlockGapEm, maxUnexplainedSlackPx }, rows, controlledRecreation,
    genuineHistoricalArtifact: { executionVerifiedByProbe: false, note: 'Legacy profile measures a caller-supplied DOM only; runner must independently bind old archive identity. The synthetic comparison is never an artifact run.' },
    limits: ['getBBox models graphic geometry, not antialiasing, stroke/marker/filter painted extents',
      'client box clipping is checked only for axis-aligned rectangular overflow; CSS clip paths, masks and paint containment are reported, not modeled',
      'browser viewport visibility is reported separately: ordinary document scrolling is not itself an SVG height defect',
      'slack limit is a test profile heuristic, not a universal design or baseline guarantee'],
  };
})
