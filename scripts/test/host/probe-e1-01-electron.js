// Pure CDP observation; deliberately does not depend on or change the URL or active tab.
(({ origin, docId }) => {
  if (location.origin !== origin) return null;
  const visible = (e) => {
    const r = e?.getBoundingClientRect();
    return !!r && r.width > 0 && r.height > 0 && getComputedStyle(e).visibility === "visible";
  };
  const editors = Array.from(document.querySelectorAll(".protyle[data-node-id]"))
    .filter((root) => visible(root) && root.querySelector(".protyle-wysiwyg"));
  const root = editors.find((editor) => editor.getAttribute("data-node-id") === docId);
  const nodes = Array.from(root?.querySelectorAll('[data-type="NodeMathBlock"], span[data-type~="inline-math"]') ?? [])
    .filter((node) => node.closest(".protyle") === root && node.closest(".protyle-wysiwyg"));
  return {
    href: location.href, frontend: document.documentElement.getAttribute("data-frontend"),
    mode: window.__typstNextRenderMode?.get() ?? null,
    activeDocIds: editors.map((editor) => editor.getAttribute("data-node-id")),
    rootProbe: Array.from(document.querySelectorAll(".protyle")).filter(visible).map((editor) => ({
      rootId: editor.getAttribute("data-node-id"),
      wysiwygIds: Array.from(editor.querySelectorAll(".protyle-wysiwyg")).map((node) => node.getAttribute("data-node-id")),
      blocks: Array.from(editor.querySelectorAll('[data-type="NodeMathBlock"]')).map((node) => node.getAttribute("data-node-id")),
    })),
    math: nodes.map((node) => {
      const previews = Array.from(node.querySelectorAll("[data-typst-preview]"));
      const shadow = previews[0]?.shadowRoot;
      const svg = shadow?.querySelector("svg");
      const box = svg?.viewBox.baseVal;
      const content = node.getAttribute("data-content");
      const paths = new Set();
      if (svg && content?.includes("A酉阈")) {
        const definitions = new Map(Array.from(svg.querySelectorAll("[id]"), (def) => [def.id, def]));
        for (const use of svg.querySelectorAll("use")) {
          const ref = use.getAttribute("href") ?? use.getAttributeNS("http://www.w3.org/1999/xlink", "href");
          const def = ref?.startsWith("#") ? definitions.get(ref.slice(1)) : undefined;
          const path = def?.getAttribute("d") ?? def?.querySelector("path")?.getAttribute("d");
          const ink = use.getBBox();
          if (path && ink.width > 0 && ink.height > 0) paths.add(path);
        }
      }
      return {
        id: node.closest("[data-node-id]")?.getAttribute("data-node-id"),
        display: node.matches('span[data-type~="inline-math"]') ? "inline" : "block",
        content, claimed: node.hasAttribute("data-render-typst"),
        layout: node.getAttribute("data-typst-layout"), previews: previews.length,
        svgVisible: visible(svg), width: box?.width ?? 0, height: box?.height ?? 0,
        katex: !!node.querySelector(".katex"), katexVisible: visible(node.querySelector(".katex")),
        diagnostic: shadow?.querySelector("[data-typst-diagnostic]")?.textContent ?? null,
        glyphPathCount: paths.size,
      };
    }),
  };
})
