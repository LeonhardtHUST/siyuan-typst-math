import assert from "node:assert/strict";
import test from "node:test";
import {
  colorSchemePresets,
  colorSchemeVariables,
  createColorSchemeStore,
  defaultColorScheme,
  parseColorScheme,
} from "../../src/features/settings/color-scheme-settings.ts";

test("auto follows host theme variables and dark is a concrete readable preset", () => {
  const auto = parseColorScheme({ preset: "auto" });
  assert.equal(auto.fill, "var(--b3-theme-on-background)");
  assert.equal(auto.stroke, "var(--b3-theme-on-background)");
  assert.equal(auto.background, "transparent");
  assert.equal(defaultColorScheme.preset, "auto");
  assert.equal(colorSchemePresets.dark.fill, "#e6edf3");
  assert.equal(colorSchemePresets.dark.background, "#0d1117");
  assert.equal(colorSchemePresets.dark.ghostOpacity, 0.55);
});

test("custom scheme accepts safe colors and clamps ghost opacity", () => {
  const scheme = parseColorScheme({ preset: "custom", fill: "#123456", stroke: "rgb(1, 2, 3)", background: "#fff", error: "#f00", warning: "#ff0", muted: "#777", ghostOpacity: 4 });
  assert.equal(scheme.preset, "custom");
  assert.equal(scheme.fill, "#123456");
  assert.equal(scheme.stroke, "rgb(1, 2, 3)");
  assert.equal(scheme.ghostOpacity, 1);
  const variables = colorSchemeVariables(scheme);
  assert.equal(variables["--typst-math-fill"], "#123456");
  assert.equal(variables["--typst-math-background"], "#fff");
  assert.equal(variables["--typst-math-ghost-opacity"], "1");
});

test("invalid custom fields fall back and non-custom presets ignore stale overrides", () => {
  const warnings = [];
  const scheme = parseColorScheme({ preset: "custom", fill: "url(evil)", stroke: "#000" }, (message) => warnings.push(message));
  assert.equal(scheme.fill, colorSchemePresets.light.fill);
  assert.equal(scheme.stroke, "#000");
  assert.equal(warnings.length, 1);
  const dark = parseColorScheme({ preset: "dark", fill: "#000" });
  assert.equal(dark.fill, colorSchemePresets.dark.fill);
});

test("store commits only after a confirmed save and serializes writes", async () => {
  let active = 0;
  const saved = [];
  const store = createColorSchemeStore(defaultColorScheme, async (patch) => {
    active += 1;
    assert.equal(active, 1, "writes must not overlap");
    await Promise.resolve();
    saved.push(patch.colorScheme);
    active -= 1;
    return { ok: true };
  });
  await store.update({ fill: "#111111" });
  await store.update({ fill: "#222222" });
  assert.equal(store.get().fill, "#222222");
  assert.equal(saved.length, 2);
});

test("hover accent follows presets and supports legacy and custom schemes", () => {
  for (const scheme of Object.values(colorSchemePresets)) {
    const resolved = parseColorScheme({ preset: scheme.preset, hover: "#abcdef" });
    assert.ok(scheme.hover);
    assert.equal(colorSchemeVariables(resolved)["--typst-math-hover"], scheme.hover);
  }
  const legacy = parseColorScheme({ preset: "custom" });
  assert.equal(legacy.hover, colorSchemePresets.light.hover);
  const custom = parseColorScheme({ preset: "custom", hover: "#abcd12" });
  assert.equal(colorSchemeVariables(custom)["--typst-math-hover"], "#abcd12");
  const warnings = [];
  const invalid = parseColorScheme({ preset: "custom", hover: "url(evil)" }, warning => warnings.push(warning));
  assert.equal(invalid.hover, legacy.hover);
  assert.match(warnings[0], /hover/);
});
