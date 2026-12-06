import assert from "node:assert/strict";
import test from "node:test";
import {
  applySymbolCompletion,
  builtinSymbolSource,
  findCompletionToken,
  moveSelection,
  searchSymbols,
  shouldAcceptKey,
} from "../../src/features/completion/symbol-search.ts";

const ids = (query) => searchSymbols(query).map((match) => match.entry.id);

test("检索：验收点名的 alpha / nabla / mat / cases / sum / integral 都能命中", () => {
  assert.equal(ids("alpha")[0], "symbol:alpha");
  assert.equal(ids("nabla")[0], "symbol:nabla");
  assert.equal(ids("mat")[0], "function:mat");
  assert.equal(ids("cases")[0], "function:cases");
  assert.equal(ids("sum")[0], "function:sum");
  assert.equal(ids("integral")[0], "function:integral");
});

test("检索：大小写、反斜杠前缀、中文别名都能搜", () => {
  assert.equal(ids("Alpha")[0], "symbol:alpha");
  assert.equal(ids("\\nabla")[0], "symbol:nabla");
  assert.equal(ids("矩阵")[0], "function:mat");
  assert.equal(ids("积分")[0], "function:integral");
  assert.equal(ids("梯度")[0], "symbol:nabla");
});

test("检索：前缀优先于包含，且空查询不返回结果", () => {
  const matches = searchSymbols("a");
  assert.ok(matches.length > 0);
  assert.equal(matches[0].rank <= 1, true, "首个结果应是精确/前缀命中");
  assert.deepEqual(searchSymbols(""), []);
  assert.deepEqual(searchSymbols("   "), []);
});

test("检索：limit 生效，签名也能被搜到", () => {
  assert.equal(searchSymbols("a", { limit: 3 }).length, 3);
  assert.ok(searchSymbols("sum_(i=1)^n").some((match) => match.entry.id === "function:sum"));
});

test("检索：数据源可替换（后续知识库接口）", () => {
  const custom = { entries: [{ id: "custom:1", typst: "foo", latex: "\\foo", aliases: ["自定义"] }] };
  assert.deepEqual(searchSymbols("自定义", { source: custom }).map((m) => m.entry.id), ["custom:1"]);
  assert.deepEqual(searchSymbols("alpha", { source: custom }), [], "换数据源后不应再命中内置符号");
});

test("补全：只替换 token 区间，别名不误改原文", () => {
  const source = "x + alph + y";
  const applied = applySymbolCompletion(source, { from: 4, to: 8 }, builtinSymbolSource.entries.find((e) => e.id === "symbol:alpha"), "typst");
  assert.equal(applied, "x + alpha + y");
  assert.equal(source, "x + alph + y", "原字符串不得被修改");
});

test("补全：按方言插入不同文本", () => {
  const frac = builtinSymbolSource.entries.find((entry) => entry.id === "function:frac");
  assert.equal(applySymbolCompletion("fr", { from: 0, to: 2 }, frac, "typst"), "frac(");
  assert.equal(applySymbolCompletion("fr", { from: 0, to: 2 }, frac, "katex"), "\\frac{");
});

test("补全：非法区间返回 null（调用方保持原文）", () => {
  const entry = builtinSymbolSource.entries[0];
  for (const range of [{ from: -1, to: 2 }, { from: 3, to: 1 }, { from: 0, to: 999 }, { from: 1.5, to: 2 }]) {
    assert.equal(applySymbolCompletion("abc", range, entry, "typst"), null, JSON.stringify(range));
  }
});

test("键盘：输入法组合期间不接受导航/确认键", () => {
  assert.equal(shouldAcceptKey({ key: "ArrowDown" }), true);
  assert.equal(shouldAcceptKey({ key: "Enter" }), true);
  assert.equal(shouldAcceptKey({ key: "ArrowDown", isComposing: true }), false);
  assert.equal(shouldAcceptKey({ key: "Enter", keyCode: 229 }), false);
  assert.equal(shouldAcceptKey({ key: "a" }), false, "普通字符不归补全处理");
});

test("键盘：上下键在列表内环绕移动", () => {
  assert.equal(moveSelection(0, 1, 3), 1);
  assert.equal(moveSelection(2, 1, 3), 0);
  assert.equal(moveSelection(0, -1, 3), 2);
  assert.equal(moveSelection(0, 1, 0), -1);
});

test("token 定位：只取光标前的字母串，支持反斜杠前缀", () => {
  assert.deepEqual(findCompletionToken("x + alph", 8), { query: "alph", from: 4, to: 8 });
  assert.deepEqual(findCompletionToken("\\nab", 4), { query: "nab", from: 0, to: 4 });
  assert.equal(findCompletionToken("x + ", 4), null, "没有字母时不提示");
  assert.equal(findCompletionToken("alph ", 5), null, "光标前是空格不提示");
  assert.equal(findCompletionToken("abc", -1), null);
  assert.equal(findCompletionToken("abc", 99), null);
});

test("complete Unicode aliases at whole-token boundaries only", () => {
  const source = "🧪 + 梯度 + y";
  assert.deepEqual(findCompletionToken(source, 7), {query:"梯度",from:5,to:7});
  assert.deepEqual(findCompletionToken("x\n矩阵", 4), {query:"矩阵",from:2,to:4});
  for (const [draft, caret] of [["alphab",4], ["x_alph",6], ["42alph",6], ["alph2",4], ["alph\n",5], ["a".repeat(33),33]]) {
    assert.equal(findCompletionToken(draft, caret), null, `${draft}:${caret}`);
  }
});

test("do not complete in quoted strings, comments or an explicit wrapper prefix", () => {
  for (const [draft, caret, dialect] of [
    ['"alph"', 5, "typst"], ['// 梯度', 5, "typst"], ['/* alph */', 7, "typst"],
    ['% alph', 6, "katex"], ['\\traw{/* alph */}', 13, "katex"], ['\\t{alph}', 2, "katex"],
  ]) assert.equal(findCompletionToken(draft, caret, dialect), null, draft);
  assert.deepEqual(findCompletionToken('\\traw{梯度}', 8, 'katex'), {query:'梯度',from:6,to:8});
});

test("rank best alias across entries, keep Greek case, and deduplicate shared knowledge IDs", () => {
  assert.equal(ids('Gamma')[0], 'symbol:Gamma');
  assert.equal(ids('gamma')[0], 'symbol:gamma');
  assert.equal(ids('Gamm')[0], 'symbol:Gamma');
  assert.equal(ids('gamm')[0], 'symbol:gamma');
  const entry = {id:'knowledge:first', typst:'unit', latex:'\\unit', aliases:['preunit','units']};
  const exact = {...entry, id:'knowledge:second', aliases:['unit']};
  const result = searchSymbols('unit', {source:{entries:[entry, exact, entry]}});
  assert.deepEqual(result.map(row => [row.entry.id, row.rank]), [['knowledge:second',0], ['knowledge:first',1]]);
});
