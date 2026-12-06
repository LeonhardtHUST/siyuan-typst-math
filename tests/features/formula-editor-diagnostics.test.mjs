import assert from "node:assert/strict";
import test from "node:test";
import {
  offsetOfLineColumn,
  parseUserRange,
  resolveDiagnosticTargets,
} from "../../src/features/formula-editor/diagnostics.ts";

test("解析行列表法：单点、区间、非法", () => {
  assert.deepEqual(parseUserRange("1:2-1:6"), { startLine: 1, startColumn: 2, endLine: 1, endColumn: 6 });
  assert.deepEqual(parseUserRange("3:4"), { startLine: 3, startColumn: 4, endLine: 3, endColumn: 4 });
  for (const bad of [null, undefined, "", "1-2", "a:b", "1:2-", "  "]) {
    assert.equal(parseUserRange(bad), null, String(bad));
  }
});

test("行列转偏移：单行、多行、CRLF", () => {
  assert.equal(offsetOfLineColumn("abc", 1, 1), 0);
  assert.equal(offsetOfLineColumn("abc", 1, 3), 2);
  assert.equal(offsetOfLineColumn("abc\ndef", 2, 1), 4);
  assert.equal(offsetOfLineColumn("abc\r\ndef", 2, 1), 5);
});

test("行列转偏移：代理对按码点计列（UTF-16 长度会偏）", () => {
  const source = "😀x";
  assert.equal(offsetOfLineColumn(source, 1, 1), 0);
  assert.equal(offsetOfLineColumn(source, 1, 2), 2, "第二个码点从 UTF-16 偏移 2 开始");
  assert.equal(offsetOfLineColumn(source, 1, 3), 3);
});

test("越界一律夹到合法范围，不返回 NaN", () => {
  assert.equal(offsetOfLineColumn("abc", 9, 1), 3);
  assert.equal(offsetOfLineColumn("abc", 1, 99), 3);
  assert.equal(offsetOfLineColumn("abc", 0, 0), 0);
  assert.equal(offsetOfLineColumn("", 1, 1), 0);
});

test("批量换算：无法解析的锚点保留消息、区间为 0", () => {
  const targets = resolveDiagnosticTargets("x + 1", [
    { message: "bad", range: "1:5-1:6" },
    { message: "no-range", range: null },
  ]);
  assert.deepEqual(targets[0], { message: "bad", from: 4, to: 5 });
  assert.deepEqual(targets[1], { message: "no-range", from: 0, to: 0 });
});
