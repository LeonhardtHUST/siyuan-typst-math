(() => {
  const out = { containers: [], nodes: [] };
  for (const c of Array.from(document.querySelectorAll('[data-typst-preview]'))) {
    const sr = c.shadowRoot;
    const svg = sr ? sr.querySelector("svg") : null;
    out.containers.push({
      kind: c.getAttribute("data-typst-preview"),
      tag: c.tagName,
      parentType: c.parentElement ? (c.parentElement.getAttribute("data-type") || c.parentElement.className || c.parentElement.tagName) : null,
      hasShadow: !!sr,
      hasSvg: !!svg,
      viewBox: svg ? svg.getAttribute("viewBox") : null,
      w: svg ? svg.getAttribute("width") : null,
      h: svg ? svg.getAttribute("height") : null,
      shadowLen: sr ? sr.innerHTML.length : 0,
      hasScript: sr ? !!sr.querySelector("script") : false,
      diag: sr ? ((sr.querySelector("[data-typst-diagnostic]") || {}).getAttribute ? sr.querySelector("[data-typst-diagnostic]").getAttribute("data-typst-diagnostic") : "none") : "no-shadow",
      text: sr ? ((sr.textContent || "").replace(/\s+/g, " ").slice(0, 80)) : null,
    });
  }
  for (const n of Array.from(document.querySelectorAll('[data-type="NodeMathBlock"], span[data-type="inline-math"]'))) {
    const r = n.getBoundingClientRect();
    out.nodes.push({
      content: (n.getAttribute("data-content") || "").slice(0, 18),
      key: n.hasAttribute("data-render-typst"),
      layout: n.getAttribute("data-typst-layout"),
      fallback: n.hasAttribute("data-typst-katex-fallback"),
      rect: { w: Math.round(r.width), h: Math.round(r.height) },
    });
  }
  return JSON.stringify(out);
})()
