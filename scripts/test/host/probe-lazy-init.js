(() => {
  const pluginPrefix = "/plugins/siyuan-typst-plugin-next/";
  const resources = performance.getEntriesByType("resource").map((e) => e.name);
  const pluginResources = resources.filter((n) => n.indexOf(pluginPrefix) >= 0);
  const byKind = { index: 0, worker: 0, fonts: 0, wasm: 0, other: 0 };
  for (const url of pluginResources) {
    if (url.endsWith("/index.js")) byKind.index += 1;
    else if (url.endsWith("typst-worker.mjs")) byKind.worker += 1;
    else if (url.indexOf("/fonts/") >= 0) byKind.fonts += 1;
    else if (url.indexOf("/wasm/") >= 0) byKind.wasm += 1;
    else byKind.other += 1;
  }
  const allWysiwyg = Array.from(document.querySelectorAll(".protyle-wysiwyg"));
  const scope = allWysiwyg.find((w) => w.querySelector('[data-type="NodeMathBlock"], span[data-type="inline-math"]')) || allWysiwyg[0] || document;
  const blocks = Array.from(scope.querySelectorAll('[data-type="NodeMathBlock"]'));
  return JSON.stringify({
    href: location.href,
    style: !!document.getElementById("siyuan-typst-plugin-next-style"),
    modeApi: typeof window.__typstNextRenderMode,
    pluginResources: byKind,
    pluginResourceTotal: pluginResources.length,
    containers: scope.querySelectorAll("[data-typst-preview]").length,
    claimed: blocks.filter((b) => b.hasAttribute("data-render-typst")).length,
    hostKatexBlocks: blocks.filter((b) => !!b.querySelector(".katex")).length,
    blockHeights: blocks.map((b) => {
      const h = b.firstElementChild;
      const r = h ? h.getBoundingClientRect() : null;
      return r ? Math.round(r.height) : null;
    }),
  });
})()
