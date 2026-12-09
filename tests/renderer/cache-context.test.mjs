import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  compileContextKeyPrefix,
  compileContextKeyVersion,
  createCompileContextKey,
  StringLruCache,
} from "../../src/renderer/cache.ts";
import {
  applyBlockPresentationTheme,
  blockPresentationThemeAttribute,
} from "../../src/renderer/block-presentation.ts";
import { cjkTextRule } from "../../src/renderer/math-source-template.ts";

const indexSource = await readFile(new URL("../../src/index.ts", import.meta.url), "utf8");

const assetIdentity = Object.freeze({
  sdkVersion: "0.6.1-rc3",
  compilerSha256: "a".repeat(64),
  rendererSha256: "b".repeat(64),
  fontDigest: "c".repeat(64),
  resourceLockDigest: "d".repeat(64),
  fontAssetCount: 23,
  fontAssetBytes: 52123456,
  lockedAssetCount: 25,
});

const preset = Object.freeze({
  version: "preset-v1",
  textSizePt: 13,
  unitsPerEm: 11,
  displayScale: 1,
  colorMode: "theme",
});

const theme = Object.freeze({
  version: "siyuan-theme-v1",
  attribute: blockPresentationThemeAttribute,
  glyphFillVariable: "--typst-math-fill",
  glyphStrokeVariable: "--typst-math-stroke",
  application: "before-cache-serialization",
});

const style = Object.freeze({
  textSizePt: 13,
  unitsPerEm: 11,
  postprocessVersion: "svg-ink-v1-static-safe",
  presentationPolicyVersion: "static-v2",
  presetVersion: "preset-v1",
});

const dependencies = Object.freeze({
  "font-assets": "fonts-v0.13.1",
  "web-compiler": "typst-ts-web-compiler@0.6.1-rc3",
  renderer: "typst-ts-renderer@0.6.1-rc3",
});

function renderContext(overrides = {}) {
  return {
    keyKind: "math-render",
    source: "x",
    display: "inline",
    mode: "math",
    engine: "typst",
    engineDecision: "t-prefix",
    surface: "editor",
    maxWidth: false,
    templateVersion: "template-v1",
    engineVersion: "0.6.1-rc3",
    fontVersion: "fonts-v0.13.1",
    preambleVersion: cjkTextRule,
    presetVersion: "preset-v1",
    preset,
    themeVersion: "siyuan-theme-v1",
    theme,
    style,
    output: "svg",
    postprocessVersion: "svg-ink-v1-static-safe",
    assets: assetIdentity,
    dependencies,
    ...overrides,
  };
}

function keyFor(overrides) {
  return createCompileContextKey(renderContext(overrides));
}

function payloadOf(key) {
  assert.ok(key.startsWith(compileContextKeyPrefix));
  return JSON.parse(key.slice(compileContextKeyPrefix.length));
}

function themeFixture(text) {
  const styleNode = {
    tagName: "style",
    textContent: text,
    attributes: new Map(),
    getAttribute(name) {
      return this.attributes.get(name) ?? null;
    },
    setAttribute(name, value) {
      this.attributes.set(name, String(value));
    },
  };
  return { tagName: "svg", firstElementChild: styleNode, styleNode };
}

test("keeps the canonical whole-JSON key instead of a truncated hash", () => {
  assert.equal(compileContextKeyVersion, 1);
  const key = keyFor();
  assert.equal(key, `${compileContextKeyPrefix}${JSON.stringify(payloadOf(key))}`);
  assert.ok(key.length > 500, "the full context must be present, not a 16-character digest");
  const source = `第一行\r\n😀${"x".repeat(120)}`;
  const longKey = keyFor({ source });
  assert.equal(payloadOf(longKey).source, source);
  assert.ok(longKey.includes(JSON.stringify(source)));
});

test("separates raw and math output for block and inline displays", () => {
  const blockMath = keyFor({ display: "block", mode: "math" });
  const blockRaw = keyFor({ display: "block", mode: "raw" });
  const inlineMath = keyFor({ display: "inline", mode: "math" });
  const inlineRaw = keyFor({ display: "inline", mode: "raw" });
  assert.equal(new Set([blockMath, blockRaw, inlineMath, inlineRaw]).size, 4);
});

test("serves inline/block and raw/math entries in forward and reverse order", () => {
  const contexts = [
    renderContext({ display: "block", mode: "math" }),
    renderContext({ display: "inline", mode: "math" }),
    renderContext({ display: "block", mode: "raw" }),
    renderContext({ display: "inline", mode: "raw" }),
  ];
  for (const order of [contexts, [...contexts].reverse()]) {
    const cache = new StringLruCache({ maxEntries: 8, maxBytes: 64 * 1024 });
    const entries = order.map((context, index) => {
      const key = createCompileContextKey(context);
      const value = `svg-${context.display}-${context.mode}-${index}`;
      assert.equal(cache.set(key, value), true);
      return { key, value };
    });
    for (const entry of entries) {
      assert.equal(cache.get(entry.key), entry.value);
    }
    assert.equal(cache.size, contexts.length);
  }
});

test("reuses one entry for an identical full context", () => {
  const first = keyFor();
  const second = keyFor();
  assert.equal(first, second);
  const cache = new StringLruCache({ maxEntries: 4, maxBytes: 64 * 1024 });
  cache.set(first, "svg");
  assert.equal(cache.get(second), "svg");
  assert.equal(cache.size, 1);
});

test("isolates surfaces and maxWidth hints from the editor cache", () => {
  const editor = keyFor();
  const popover = keyFor({ surface: "popover" });
  const exportBake = keyFor({ surface: "export-bake" });
  const wideExport = keyFor({ surface: "export-bake", maxWidth: true });
  assert.notEqual(editor, popover);
  assert.notEqual(editor, exportBake);
  assert.notEqual(exportBake, wideExport);
  assert.notEqual(editor, keyFor({ maxWidth: true }));
  assert.equal(payloadOf(wideExport).surface, "export-bake");
  assert.equal(payloadOf(wideExport).maxWidth, true);
});

test("isolates theme, preset, font and resource identities", () => {
  const base = keyFor();
  const variants = [
    keyFor({ themeVersion: "siyuan-theme-v2" }),
    keyFor({ theme: { ...theme, glyphFillVariable: "--b3-theme-on-background" } }),
    keyFor({ presetVersion: "preset-v2" }),
    keyFor({ preset: { ...preset, textSizePt: 14 } }),
    keyFor({ fontVersion: "fonts-v0.14.0" }),
    keyFor({ assets: { ...assetIdentity, compilerSha256: "0".repeat(64) } }),
    keyFor({ assets: { ...assetIdentity, rendererSha256: "1".repeat(64) } }),
    keyFor({ assets: { ...assetIdentity, fontDigest: "2".repeat(64) } }),
    keyFor({ assets: { ...assetIdentity, fontAssetBytes: assetIdentity.fontAssetBytes + 1 } }),
    keyFor({ assets: { ...assetIdentity, resourceLockDigest: "3".repeat(64) } }),
    keyFor({ postprocessVersion: "svg-ink-v2" }),
    keyFor({ output: "pdf" }),
    keyFor({ templateVersion: "template-v2" }),
    keyFor({ preambleVersion: `${cjkTextRule}\n#set text(size: 14pt)` }),
    keyFor({ style: { ...style, presentationPolicyVersion: "static-v3" } }),
    keyFor({ engine: "katex" }),
    keyFor({ engineDecision: "raw-prefix" }),
  ];
  for (const variant of variants) {
    assert.notEqual(base, variant);
  }
});

test("keeps explicit near-collision JSON pairs distinct", () => {
  const quotedSource = keyFor({ source: 'a","b":"c' });
  const boundarySource = keyFor({ source: "a", b: "c" });
  assert.notEqual(quotedSource, boundarySource);
  assert.equal(payloadOf(quotedSource).source, 'a","b":"c');
  assert.equal(payloadOf(boundarySource).source, "a");

  const left = keyFor({ templateVersion: "v1x", fontVersion: "y" });
  const right = keyFor({ templateVersion: "v1", fontVersion: "xy" });
  assert.notEqual(left, right, "adjacent string fields must not collapse into one concatenation");
  assert.equal(payloadOf(left).templateVersion, "v1x");
  assert.equal(payloadOf(right).fontVersion, "xy");
});

test("does not depend on the legacy djb2 value for uniqueness", () => {
  // djb2("aaar") === djb2("aac0") === 2090068442；旧实现截断该值做键。
  const djb2CollisionLeft = keyFor({ source: "aaar" });
  const djb2CollisionRight = keyFor({ source: "aac0" });
  assert.notEqual(djb2CollisionLeft, djb2CollisionRight);
  assert.equal(payloadOf(djb2CollisionLeft).source, "aaar");
  assert.equal(payloadOf(djb2CollisionRight).source, "aac0");
});

test("keeps the 1024-entry / 16 MiB LRU budget and rejects one oversized entry", () => {
  const cache = new StringLruCache();
  assert.equal(cache.snapshot().maxEntries, 1024);
  assert.equal(cache.snapshot().maxBytes, 16 * 1024 * 1024);
  const key = keyFor();
  assert.equal(cache.set(key, "svg"), true);
  assert.equal(cache.set(keyFor({ source: "y" }), "x".repeat(16 * 1024 * 1024)), false);
  assert.equal(cache.get(key), "svg");
});

test("applies the theme substitution exactly once before cache serialization", () => {
  const fixture = themeFixture(
    ".glyph{fill:var(--glyph_fill,var(--typst-math-fill,currentColor));stroke:var(--glyph_stroke,var(--typst-math-stroke,currentColor))}",
  );
  applyBlockPresentationTheme(fixture);
  assert.equal(
    fixture.styleNode.textContent,
    ".glyph{fill:var(--glyph_fill,var(--typst-math-fill,currentColor));stroke:var(--glyph_stroke,var(--typst-math-stroke,currentColor))}" +
      "svg .typst-text,svg .typst-text use{fill:var(--glyph_fill,var(--typst-math-fill,currentColor))!important;stroke:none!important}" +
      "svg .typst-shape{stroke:var(--glyph_stroke,var(--typst-math-stroke,currentColor))!important}" +
      "svg .typst-shape[fill]:not([fill=\"none\"]){fill:var(--glyph_fill,var(--typst-math-fill,currentColor))!important}",
  );
  assert.equal(
    fixture.styleNode.getAttribute(blockPresentationThemeAttribute),
    "applied",
  );
  const applied = fixture.styleNode.textContent;
  applyBlockPresentationTheme(fixture);
  assert.equal(fixture.styleNode.textContent, applied, "cache-hit presentation must be idempotent");
  assert.equal(fixture.styleNode.textContent.includes("var(--glyph_fill)"), false);

  // 键里记录的映射策略必须和实际替换目标一致，否则缓存前后主题语义会分叉。
  assert.equal(payloadOf(keyFor()).theme.glyphFillVariable, "--typst-math-fill");
  assert.equal(payloadOf(keyFor()).theme.glyphStrokeVariable, "--typst-math-stroke");
  assert.equal(payloadOf(keyFor()).theme.application, "before-cache-serialization");
  assert.match(indexSource, /glyphFillVariable: "--typst-math-fill"/);
  assert.match(indexSource, /glyphStrokeVariable: "--typst-math-stroke"/);
  assert.match(indexSource, /application: "before-cache-serialization"/);
  assert.match(indexSource, /cache_presented_svg\(render_key, svgElem, compiled\.diagnostics/);
  assert.match(indexSource, /present_inline_svg_theme\(shadowRoot\)/);
});

test("index wiring carries every render-context field into the key", () => {
  const keyStart = indexSource.indexOf("const RENDER_TEMPLATE_VERSION");
  const keyEnd = indexSource.indexOf("const compile_service");
  assert.ok(keyStart >= 0 && keyEnd > keyStart);
  const keyBlock = indexSource.slice(keyStart, keyEnd);
  for (const field of [
    "keyKind",
    "source",
    "display",
    "mode",
    "engineDecision",
    "surface",
    "maxWidth",
    "templateVersion",
    "engineVersion",
    "fontVersion",
    "preambleVersion",
    "presetVersion",
    "preset",
    "themeVersion",
    "theme",
    "style",
    "output",
    "postprocessVersion",
    "assets",
    "dependencies",
  ]) {
    assert.match(keyBlock, new RegExp(`\\b${field}:`), `missing key field ${field}`);
  }
  assert.match(keyBlock, /assets: render_asset_identity/);
  assert.match(indexSource, /getRuntimeEngineIdentity\(\)/);
  assert.match(indexSource, /runtimeAssets\.find/);
  assert.match(indexSource, /fontDigest: engine_identity\.fontDigest/);
  assert.match(indexSource, /resourceLockDigest: engine_identity\.resourceLockDigest/);
});
