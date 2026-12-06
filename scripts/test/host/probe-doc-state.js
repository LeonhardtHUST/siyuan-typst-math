(() => {
  // 页面里可能有多个 .protyle-wysiwyg（多页签/浮窗）；必须选真正装着数学节点的那个，
  // 否则会量到别的空容器上，得出"0 个公式"的假结论。
  const allWysiwyg = Array.from(document.querySelectorAll(".protyle-wysiwyg"));
  const wysiwyg = allWysiwyg.find((w) => w.querySelector('[data-type="NodeMathBlock"], span[data-type="inline-math"]')) || allWysiwyg[0] || null;
  const scope = wysiwyg || document;
  const blocks = Array.from(scope.querySelectorAll('[data-type="NodeMathBlock"]'));
  const inlines = Array.from(scope.querySelectorAll('span[data-type="inline-math"]'));
  const holderInfo = (block) => {
    const h = block.firstElementChild;
    if (!h) return null;
    const r = h.getBoundingClientRect();
    return {
      className: String(h.className || ""),
      children: Array.from(h.children).map((c) => c.tagName.toLowerCase() + (c.className ? "." + String(c.className).split(" ")[0] : "")),
      height: Math.round(r.height),
      katex: !!h.querySelector(".katex"),
      text: (h.innerText || "").replace(/\s+/g, " ").slice(0, 40),
    };
  };
  return JSON.stringify({
    href: location.href,
    scoped: !!wysiwyg,
    wysiwygCount: allWysiwyg.length,
    style: !!document.getElementById("siyuan-typst-plugin-next-style"),
    modeApi: typeof window.__typstNextRenderMode,
    protyle: typeof window.Protyle,
    containers: scope.querySelectorAll("[data-typst-preview]").length,
    containerDiagnostics: Array.from(scope.querySelectorAll("[data-typst-preview]")).map((c) => {
      const sr = c.shadowRoot;
      const diag = sr ? sr.querySelector("[data-typst-diagnostic]") : null;
      return diag ? String(diag.getAttribute("data-typst-diagnostic")) : null;
    }),
    containerText: Array.from(scope.querySelectorAll("[data-typst-preview]")).map((c) => {
      const sr = c.shadowRoot;
      return sr ? (sr.textContent || "").replace(/\s+/g, " ").slice(0, 80) : "";
    }),
    styleNodes: document.querySelectorAll("#siyuan-typst-plugin-next-style").length,
    totalNodes: document.querySelectorAll("[data-node-id]").length,
    tableCellsWithMath: scope.querySelectorAll("td span[data-type='inline-math'], th span[data-type='inline-math']").length,
    blocks: blocks.map((b) => ({
      inTable: !!b.closest("table"),
      content: (b.getAttribute("data-content") || "").slice(0, 20).replace(/\s+/g, " "),
      hasRenderTypst: b.hasAttribute("data-render-typst"),
      layout: b.getAttribute("data-typst-layout"),
      hasTypstDiagnostic: b.hasAttribute("data-typst-diagnostic"),
      fallback: b.hasAttribute("data-typst-katex-fallback"),
      hostRender: b.getAttribute("data-render"),
      holder: holderInfo(b),
    })),
    inlines: inlines.map((i) => {
      const r = i.getBoundingClientRect();
      const cell = i.closest("td, th");
      return {
        inTable: !!cell,
        cellSelector: cell ? cell.tagName.toLowerCase() : null,
        content: (i.getAttribute("data-content") || "").slice(0, 16),
        hasRenderTypst: i.hasAttribute("data-render-typst"),
        fallback: i.hasAttribute("data-typst-katex-fallback"),
        hostRender: i.getAttribute("data-render"),
        katex: !!i.querySelector(".katex"),
        width: Math.round(r.width),
        height: Math.round(r.height),
        text: (i.innerText || "").replace(/\s+/g, " ").slice(0, 24),
      };
    }),
  });
})()
