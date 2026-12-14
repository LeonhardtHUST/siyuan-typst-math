import assert from "node:assert/strict";
import test from "node:test";
import { renderFormulaExport } from "../../src/features/copilot/export-renderer.ts";

const preview = Object.freeze({
  svg: '<svg viewBox="0 0 120 20"><path d="M0 0L20 20"/></svg>',
  width: 120, height: 20,
});

function rasterizer(actualMime) {
  const calls = [];
  const context = {
    fillRect(...args) { calls.push(["fill", this.fillStyle, ...args]); },
    drawImage(_img, ...args) { calls.push(["draw", ...args]); },
  };
  const canvas = {
    getContext: () => context,
    toBlob: (done, mime) => done(new Blob(["bytes"], { type: actualMime ?? mime })),
  };
  const deps = {
    createImage: () => ({ set src(_url) { this.onload(); } }),
    createCanvas: () => canvas,
    createBlobUrl(blob) { calls.push(["source", blob]); return "blob:test"; },
    revokeBlobUrl(url) { calls.push(["revoke", url]); },
  };
  return { deps, canvas, calls };
}

test("SVG export applies scale, background and verified numbering only to the exported copy", async () => {
  const blob = await renderFormulaExport(preview, { format: "svg", scale: 2, background: "#abcdef", equationNumber: "(1)" });
  const svg = await blob.text();
  assert.equal(blob.type, "image/svg+xml");
  assert.match(svg, /width="360px" height="40px"/);
  assert.match(svg, /viewBox="0 0 180 20"/);
  assert.match(svg, /<rect [^>]*fill="#abcdef"/);
  assert.match(svg, /data-export-equation-number="1" aria-label="\(1\)".*<path transform=/);
  const plain = await (await renderFormulaExport(preview, { format: "svg", background: "transparent" })).text();
  assert.doesNotMatch(plain, /<rect|data-export-equation-number/);
  assert.match(plain, /width="120px" height="20px"/);
});

test("numbered PNG dimensions include the number column and reuse the normal canvas encoder", async () => {
  const { deps, calls } = rasterizer();
  const blob = await renderFormulaExport(preview, { format: "png", background: "white", equationNumber: "(1)" }, deps);
  assert.equal(blob.type, "image/png");
  assert.match(await calls[0][1].text(), /width="540px" height="60px"/);
  assert.deepEqual(calls.slice(1), [["revoke", "blob:test"], ["fill", "white", 0, 0, 540, 60], ["draw", 0, 0, 540, 60]]);
});

test("WebP cannot silently return PNG, and oversized canvases are rejected before allocation", async () => {
  const options = { format: "webp", scale: 4 };
  const { deps, canvas } = rasterizer();
  assert.equal((await renderFormulaExport(preview, options, deps)).type, "image/webp");
  assert.equal(canvas.width, 480);
  await assert.rejects(renderFormulaExport(preview, options, rasterizer("image/png").deps), /webp-unavailable/);
  const large = rasterizer();
  await assert.rejects(renderFormulaExport({ ...preview, width: 3000 }, options, large.deps), /webp-unavailable/);
  assert.equal(large.calls.length, 0);
});

test("export refuses malformed options and external references", async () => {
  for (const [options, error] of [
    [{ format: "unsupported" }, /unsupported-format/],
    [{ scale: 0 }, /bad-scale/],
    [{ scale: 5 }, /bad-scale/],
    [{ background: 'white" onload="x' }, /invalid-background/],
    [{ equationNumber: "unverified text" }, /invalid-number/],
  ]) await assert.rejects(renderFormulaExport(preview, { format: "svg", ...options }), error);
  await assert.rejects(renderFormulaExport({ ...preview, height: Infinity }, { format: "png" }), /missing-size/);
  const external = { ...preview, svg: '<svg viewBox="0 0 120 20"><image href="https://example.org/x"/></svg>' };
  await assert.rejects(renderFormulaExport(external, { format: "svg" }), { code: "external-reference" });
});

test("an expanded viewBox keeps the SVG background under overhanging glyphs", async () => {
  const expanded = { ...preview, svg: preview.svg.replace("0 0 120 20", "-2.5 -1 120 20") };
  const blob = await renderFormulaExport(expanded, { format: "svg", background: "#fff" });
  assert.match(await blob.text(), /<rect x="-2.5" y="-1" width="100%" height="100%" fill="#fff"/);
});
