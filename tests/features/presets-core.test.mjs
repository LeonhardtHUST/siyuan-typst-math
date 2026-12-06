import assert from "node:assert/strict";
import test from "node:test";
import { resolvePresets } from "../../src/features/presets/presets.ts";

test("E3-01：Typst 允许连字符标识符，`base-size` 不应被判成非法宏名", () => {
  const resolved = resolvePresets([
    { scope: "global", preamble: "#set text(size: base-size)", macros: { "base-size": "11pt" } },
  ]);
  const dropped = resolved.droppedMacros ?? [];
  assert.equal(dropped.length, 0, `连字符宏名被误丢：${JSON.stringify(dropped)}`);
  assert.equal(resolved.macros["base-size"], "11pt");

  // 仍然拒绝非法形态：数字开头、结尾连字符、双连字符、中文、空格
  for (const bad of ["1abc", "abc-", "a--b", "名字", "a b"]) {
    const result = resolvePresets([{ scope: "global", preamble: "", macros: { [bad]: "1" } }]);
    assert.ok((result.droppedMacros ?? []).some((entry) => entry.name === bad), `${bad} 应被拒绝`);
  }
});
