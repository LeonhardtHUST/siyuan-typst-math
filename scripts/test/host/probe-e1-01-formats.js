// This expression is evaluated on the dedicated fixture page by siyuan-formats-stock-gate.ps1.
(async ({ origin, docId }) => {
  if (location.origin !== origin || new URLSearchParams(location.search).get("id") !== docId) return null;
  const root = Array.from(document.querySelectorAll(".protyle[data-node-id]")).find(
    (node) => node.getAttribute("data-node-id") === docId && node.getClientRects().length > 0,
  );
  if (!root) return null;

  const isInline = (node) => node.matches('span[data-type~="inline-math"]');
  // The title may own a separate wysiwyg inside this editor. Do not take the first wysiwyg.
  const nodes = Array.from(root.querySelectorAll('[data-type="NodeMathBlock"], span[data-type~="inline-math"]')).filter(
    (node) => node.closest(".protyle") === root && node.closest(".protyle-wysiwyg") !== null,
  );
  const math = await Promise.all(nodes.map(async (node) => {
    const previews = Array.from(node.querySelectorAll("[data-typst-preview]"));
    const shadow = previews[0]?.shadowRoot;
    const svg = shadow?.querySelector("svg");
    const viewBox = svg?.viewBox.baseVal;
    const source = node.getAttribute("data-content");
    const glyphs = [];
    // The mixed fixture contains one ASCII glyph and two CJK glyphs. Record their actual ink,
    // not just the equation box or the existence of <use>. Two identical tofu boxes cannot pass.
    if (svg && source?.includes("A\u9149\u9608")) {
      const defs = new Map(Array.from(svg.querySelectorAll("[id]"), (target) => [target.id, target]));
      for (const use of svg.querySelectorAll("use")) {
        const ref = use.getAttribute("href") ?? use.getAttributeNS("http://www.w3.org/1999/xlink", "href");
        const target = ref?.startsWith("#") ? defs.get(ref.slice(1)) : undefined;
        const path = target?.getAttribute("d") ?? target?.querySelector("path")?.getAttribute("d");
        const bbox = use.getBBox();
        const digest = path === undefined || path === null ? null : await crypto.subtle.digest("SHA-256", new TextEncoder().encode(path));
        glyphs.push({ ref, inkWidth: bbox.width, inkHeight: bbox.height, pathSha256: digest === null ? null :
          Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("") });
      }
    }
    return {
      id: node.closest("[data-node-id]")?.getAttribute("data-node-id"),
      display: isInline(node) ? "inline" : "block",
      source,
      claimed: node.hasAttribute("data-render-typst"),
      katex: !!node.querySelector(".katex"),
      previews: previews.length,
      layout: node.getAttribute("data-typst-layout"),
      diagnostic: shadow?.querySelector("[data-typst-diagnostic]")?.textContent ?? null,
      width: viewBox?.width ?? 0,
      height: viewBox?.height ?? 0,
      glyphs,
    };
  }));
  return JSON.stringify({ mode: window.__typstNextRenderMode?.get(), href: location.href,
    nowMs: Math.round(performance.now()), math });
})
