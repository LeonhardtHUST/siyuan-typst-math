import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  createNativeMathEditorEnhancer,
} from "../../src/editor/native-math-editor.ts";

// DOM, input and host lifecycle scenarios run in native-editing.browser.mjs.
const moduleSource = await readFile(
  new URL("../../src/editor/native-math-editor.ts", import.meta.url),
  "utf8",
);

test("creating the manager in a non-DOM environment never touches the document", () => {
  assert.equal(typeof globalThis.document, "undefined");
  assert.equal(typeof globalThis.window, "undefined");
  let resolveCalls = 0;
  const enhancer = createNativeMathEditorEnhancer({
    resolveDialect: () => {
      resolveCalls += 1;
      return "typst";
    },
  });
  assert.equal(resolveCalls, 0);
  for (const detail of [null, undefined, 42, "detail", {}, { toolbar: null }]) {
    assert.equal(enhancer.enhance(detail), false);
  }
  assert.equal(resolveCalls, 0);
  assert.doesNotThrow(() => enhancer.dispose());
  assert.doesNotThrow(() => enhancer.dispose());
});

test("module source avoids unsafe DOM, global listeners, timers and fallback writes", () => {
  const forbidden = [
    /innerHTML/,
    /outerHTML/,
    /insertAdjacent/,
    /document\.body/,
    /document\.addEventListener/,
    /window\.addEventListener/,
    /setTimeout/,
    /setInterval/,
    /requestAnimationFrame/,
    /new Function/,
    /\beval\(/,
    /console\./,
    /\.value\s*=(?!=)/,
  ];
  for (const pattern of forbidden) {
    assert.doesNotMatch(moduleSource, pattern);
  }
  // Enter 换行必须用原生 setRangeText 替换选区（不写 value、不丢撤销/宿主监听）；
  // 只允许这一种调用形态。
  assert.match(moduleSource, /setRangeText\(insert, start, end, "end"\)/);
  assert.match(moduleSource, /queueMicrotask\(/);
  assert.match(moduleSource, /export function createNativeMathEditorEnhancer/);
});
