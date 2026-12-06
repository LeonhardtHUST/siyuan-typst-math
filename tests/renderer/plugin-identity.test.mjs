import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PLUGIN_NAME, mockHostHtml } from "../../scripts/test/plugin-fixture-server.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const readRepositoryText = (relativePath) => fs.readFileSync(path.join(repositoryRoot, relativePath), "utf8");
const manifest = JSON.parse(readRepositoryText("plugin.json"));
const pluginSource = readRepositoryText("src/index.ts");
const expectedStyleId = "siyuan-typst-math-style";
const expectedWindowApi = "__typstNextRenderMode";

test("plugin manifest declares the next runtime identity", () => {
  assert.equal(manifest.name, "siyuan-typst-math");
});

test("runtime source uses the next style id, window api and registry id", () => {
  assert.ok(pluginSource.includes(`style_element.id = "${expectedStyleId}"`));
  assert.ok(pluginSource.includes(`(window as any).${expectedWindowApi} = render_mode_api`));
  assert.ok(pluginSource.includes(`.${expectedWindowApi} === render_mode_api`));
  assert.equal(/__typstRenderMode/.test(pluginSource), false);
  assert.equal(pluginSource.includes("siyuan-typst-plugin-style"), false);
  assert.ok(pluginSource.includes(`registerMathRenderer("${manifest.name}"`));
  assert.ok(pluginSource.includes(`unregisterMathRenderer("${manifest.name}")`));
  assert.equal(pluginSource.includes('MathRenderer("typst"'), false);
});

test("register and unregister use the same next registry id", () => {
  const registered = [...pluginSource.matchAll(/\bregisterMathRenderer\("([^"]+)"/g)].map((match) => match[1]);
  const unregistered = [...pluginSource.matchAll(/unregisterMathRenderer\("([^"]+)"/g)].map((match) => match[1]);
  assert.deepEqual(registered, [manifest.name]);
  assert.deepEqual(unregistered, [manifest.name]);
});

test("fixture plugin name, style id, mode api and asset prefix follow the next id", () => {
  assert.equal(PLUGIN_NAME, "siyuan-typst-math");
  assert.ok(mockHostHtml.includes(`new PluginClass({ name: "${PLUGIN_NAME}" })`));
  assert.ok(mockHostHtml.includes(`document.getElementById("${expectedStyleId}")`));
  assert.ok(mockHostHtml.includes(expectedWindowApi));
  assert.equal(mockHostHtml.includes("__typstRenderMode"), false);
  assert.ok(mockHostHtml.includes(`/plugins/${PLUGIN_NAME}/`));
  assert.equal(mockHostHtml.includes("siyuan-typst-plugin-style"), false);
});

test("document syntax, custom attributes and cache identity stay unchanged", () => {
  for (const token of [
    "custom-typstmath",
    "custom-katexmath",
    "data-typst-math-marker",
    "data-typst-math=",
    "data-render-typst",
    "svg-ink-v1",
  ]) {
    assert.ok(pluginSource.includes(token), token);
  }
  assert.ok(mockHostHtml.includes("custom-typstmath"));
  assert.ok(mockHostHtml.includes("data-typst-math"));
});
