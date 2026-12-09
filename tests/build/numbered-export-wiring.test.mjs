import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasCode } from './source-assertions.mjs';

// The numbered-export behaviour is split between a pure helper (covered by unit
// tests) and the entry point that wires it up. A full raster assertion would need
// a real render fixture, so this pins the wiring itself: a future edit that drops
// the numbered viewBox from the raster dimensions, or that stops forwarding the
// option, fails here instead of silently exporting an unnumbered or squashed image.

const repositoryRoot = fileURLToPath(new URL('../../', import.meta.url));
const source = readFileSync(join(repositoryRoot, 'src', 'index.ts'), 'utf8');

test('the PNG renderer derives raster size from the numbered viewBox', () => {
  const render = source.slice(source.indexOf('const render_export_png = async'));
  const body = render.slice(0, render.indexOf('const download_export_png'));
  assert.equal(hasCode(body, 'withEquationNumber(exported.svg'), true, 'the numbered branch must be live code, not a comment');
  assert.equal(hasCode(body, 'width = numbered.viewBox.width'), true);
  assert.equal(hasCode(body, 'height = numbered.viewBox.height'), true);
  // Raster dimensions must come from the (possibly widened) locals, not from the
  // un-numbered export.
  assert.equal(hasCode(body, '{ width: width * scale, height: height * scale, background, mime: options.mime ?? "image/png" }'), true);
  assert.equal(hasCode(body, 'mime: options.mime ?? "image/png"'), true, 'the export format is forwarded to the rasterizer');
  assert.equal(hasCode(body, '{ width: exported.width * scale'), false);
});

test('every export action forwards the numbering choice', () => {
  const dialog = source.slice(source.indexOf('const open_formula_png_options'));
  const body = dialog.slice(0, dialog.indexOf('const export_typst_block'));
  assert.equal(hasCode(body, 'equationNumber: numbering'), true, 'run() passes the choice');
  assert.equal(hasCode(body, 'save_png_to_assets(target, { ...value, equationNumber: numbering }'), true, 'insert forwards it');
  assert.equal(hasCode(body, 'const numbering = numberChoice();'), true);
  assert.equal(hasCode(body, 'numbering === "stale"'), true, 'a stale revision cancels the export');
  // Default off: the checkbox starts unchecked and is disabled without a number.
  assert.equal(hasCode(body, 'numberField.checked = false'), true);
  assert.equal(hasCode(body, 'numberField.disabled = numberAtOpen?.ok !== true'), true);
});

test('the inserted width is scaled through the pure helper, not inline arithmetic', () => {
  const save = source.slice(source.indexOf('const save_png_to_assets = async'));
  const body = save.slice(0, save.indexOf('let capture_code_preview'));
  assert.equal(hasCode(body, 'numberedDisplayWidth(display_width, rendered.width'), true);
});
