// Optional extension to the E1-01 observer. The only mutation is the real settings save.
(() => {
  const preamble = "#show math.equation: it => [#rect(width: 73pt, height: 8pt, fill: red)]";
  let saveStarted = false;

  function observe(origin, docId, fixtureIds) {
    const snapshot = window.__e1RegistrySnapshot(origin, docId, fixtureIds);
    if (!snapshot) return null;
    for (const row of snapshot.math) {
      const selector = `[data-type="NodeMathBlock"][data-node-id="${CSS.escape(row.id)}"]`;
      const nodes = [...document.querySelectorAll(selector)].filter((node) =>
        node.closest(".protyle-wysiwyg") && node.getClientRects().length > 0,
      );
      const node = nodes.length === 1 ? nodes[0] : null;
      const svg = node?.querySelector("[data-typst-preview]")?.shadowRoot?.querySelector("svg");
      const bounds = svg?.getBoundingClientRect();
      row.renderKey = node?.getAttribute("data-render-typst") ?? null;
      row.visibleWidth = bounds?.width ?? 0;
      row.visibleHeight = bounds?.height ?? 0;
      row.svgVisible = !!(bounds && bounds.width > 0 && bounds.height > 0 &&
        getComputedStyle(svg).visibility === "visible" && getComputedStyle(svg).display !== "none");
    }
    return snapshot;
  }

  async function save(origin, docId, fixtureIds, expected) {
    if (saveStarted || location.origin !== origin || new URLSearchParams(location.search).get("typst-debug") !== "1") {
      throw new Error("Preset save is outside the isolated debug fixture or was already started");
    }
    const baseline = observe(origin, docId, fixtureIds);
    const row = baseline?.math.find(({ id, node }) => id === expected.id && node === expected.node);
    if (baseline?.matchingRoots !== 1 || baseline.trace.length !== expected.traceLength ||
        !row?.svgVisible || !row.renderKey || row.source !== expected.source) {
      throw new Error("Preset save requires the same settled registry baseline");
    }
    const settings = window.__typstNextSettings;
    if (typeof settings?.savePresets !== "function" || typeof settings.state !== "function") {
      throw new Error("Fixture plugin settings hook is unavailable");
    }
    const before = settings.state();
    if (before.preamble !== "") throw new Error("Unexpected pre-existing fixture preamble");
    saveStarted = true;
    const result = await settings.savePresets(preamble, "");
    return { baseline: row, traceStart: baseline.trace.length, preamble, result, before, after: settings.state(),
      legacyGlobalMathRender: typeof window.Protyle?.mathRender };
  }

  window.__e1RegistryPresetProbe = { observe, save };
})();
