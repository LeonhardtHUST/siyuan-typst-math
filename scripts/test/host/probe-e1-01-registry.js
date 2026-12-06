// Installed before the isolated fixture navigates. Conditional CDP logpoints supply host events.
(() => {
  const trace = [];
  const nodes = new WeakMap();
  const calls = new WeakMap();
  const lastClaim = new WeakMap();
  let nextNode = 0;
  let nextCall = 0;
  function idFor(map, key, next) {
    if (!key || typeof key !== "object") return null;
    if (!map.has(key)) map.set(key, next());
    return map.get(key);
  }
  window.__e1RegistryLog = (stage, node, call, detail = null) => {
    if (!node || trace.length >= 256) return;
    if (stage === "claim") lastClaim.set(node, call);
    const id = node.closest("[data-node-id]")?.getAttribute("data-node-id") ?? null;
    trace.push({ stage, id, node: idFor(nodes, node, () => ++nextNode),
      call: idFor(calls, call ?? lastClaim.get(node), () => ++nextCall), detail, source: node.getAttribute("data-content") });
  };
  window.__e1RegistrySnapshot = (origin, docId, fixtureIds) => {
    if (location.origin !== origin) return null;
    // This older frontend need not put a document ID on the editor. Bind the viewport
    // to both exact kernel-read fixture IDs in a shared visible Protyle instead.
    const roots = Array.from(document.querySelectorAll(".protyle")).filter((root) => root.getClientRects().length > 0);
    const matching = roots.filter((root) => fixtureIds.every((id) =>
      Array.from(root.querySelectorAll(`[data-type="NodeMathBlock"][data-node-id="${CSS.escape(id)}"]`)).some(
        (node) => node.closest(".protyle") === root && node.getClientRects().length > 0,
      ),
    ));
    const root = matching.length === 1 ? matching[0] : null;
    const math = Array.from(root?.querySelectorAll('[data-type="NodeMathBlock"]') ?? []).filter(
      (node) => node.closest(".protyle") === root && node.closest(".protyle-wysiwyg"),
    ).map((node) => {
      const previews = Array.from(node.querySelectorAll("[data-typst-preview]"));
      const svg = previews[0]?.shadowRoot?.querySelector("svg");
      const katex = node.querySelector(".katex");
      const bounds = katex?.getBoundingClientRect();
      const styles = katex ? getComputedStyle(katex) : null;
      return {
        id: node.getAttribute("data-node-id"), node: nodes.get(node) ?? null,
        source: node.getAttribute("data-content"), previews: previews.length,
        claimed: node.hasAttribute("data-render-typst"),
        width: svg?.viewBox.baseVal.width ?? 0, height: svg?.viewBox.baseVal.height ?? 0,
        katex: !!katex, katexVisible: !!(bounds && bounds.width > 0 && bounds.height > 0 && styles.visibility === "visible" && styles.display !== "none"),
        fallback: node.getAttribute("data-typst-katex-fallback"),
      };
    });
    return { docId, href: location.href, mode: window.__typstNextRenderMode?.get(), matchingRoots: matching.length, math, trace: trace.slice() };
  };
})();
