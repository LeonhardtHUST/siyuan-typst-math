// 子集清单里的每个 typst 示例都必须真的可编译——这一条正是复核指出的缺口：
// 清单曾把 `cases(a, x > 0; b, ...)`（非法）当作示例，而没有任何测试编译清单本身。
import assert from "node:assert/strict";
import test from "node:test";
import { structuralSubset, symbolTable } from "../../src/features/conversion/subset.ts";
import { convertTypstToLatex } from "../../src/features/conversion/typst-to-latex.ts";

test("清单完整性：结构子集条目都有 latex/typst 且标注可逆性", () => {
  assert.ok(structuralSubset.length >= 15, `结构子集应至少 15 项，实际 ${structuralSubset.length}`);
  for (const entry of structuralSubset) {
    assert.ok(entry.latex.length > 0, `${entry.id} 缺 latex`);
    assert.ok(entry.typst.length > 0, `${entry.id} 缺 typst`);
    assert.equal(typeof entry.reversible, "boolean", `${entry.id} 缺 reversible`);
    if (!entry.reversible) assert.ok(typeof entry.loss === "string" && entry.loss.length > 0, `${entry.id} 不可逆但没写损失说明`);
  }
});

test("清单里的 typst 示例都能被反向转换器接受（形状合法）", () => {
  for (const entry of structuralSubset) {
    const outcome = convertTypstToLatex(entry.typst);
    assert.equal(outcome.status, "converted", `${entry.id} 的 typst 示例被拒绝：${outcome.reason}`);
  }
});

test("清单的 latex 示例与 symbolTable 都不含明显占位符", () => {
  for (const entry of structuralSubset) {
    assert.equal(/TODO|FIXME|xxx/.test(entry.latex + entry.typst), false, `${entry.id} 含占位符`);
  }
  assert.ok(symbolTable.size >= 40, `符号表应至少 40 条，实际 ${symbolTable.size}`);
});
