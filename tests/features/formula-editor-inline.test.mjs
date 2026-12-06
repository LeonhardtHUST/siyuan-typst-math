import assert from "node:assert/strict";
import test from "node:test";
import {
  findInlineMathSpans,
  readInlineMathSpan,
  replaceInlineMathSpan,
  writeInlineFormula,
} from "../../src/features/formula-editor/inline-writeback.ts";

const paragraph = "前面文字 $\\t{ a + b }$ 后面文字";

test("扫描行内公式：位置与内容都正确", () => {
  const spans = findInlineMathSpans(paragraph);
  assert.equal(spans.length, 1);
  assert.equal(spans[0].content, "\\t{ a + b }");
  assert.equal(paragraph.slice(spans[0].from, spans[0].to), "$\\t{ a + b }$");
});

test("扫描：多条、块级公式、转义与代码围栏都不误判", () => {
  assert.equal(findInlineMathSpans("$a$ 和 $b$").length, 2);
  assert.equal(findInlineMathSpans("$$\nblock\n$$").length, 0, "块级公式不是行内");
  assert.equal(findInlineMathSpans("价格 \\$5 与 $x$").length, 1, "转义的 $ 不算定界符");
  assert.equal(findInlineMathSpans("```\n$x$\n```").length, 0, "代码围栏内不解析");
  assert.equal(findInlineMathSpans("未闭合 $abc").length, 0, "未闭合不当成行内公式");
});

test("替换：只改目标那一条，正文与其他公式不动", () => {
  const source = "A $x$ B $y$ C";
  const replaced = replaceInlineMathSpan(source, 1, "y", "y + 1");
  assert.equal(replaced, "A $x$ B $y + 1$ C");
});

test("替换：当前内容与期望不符时返回 null（调用方据此走 stale）", () => {
  assert.equal(replaceInlineMathSpan(paragraph, 0, "\\t{ z + 9 }", "\\t{ a + c }"), null);
  assert.equal(replaceInlineMathSpan(paragraph, 5, "\\t{ a + b }", "x"), null, "越界也返回 null");
});

test("写回：成功路径读→比对→替换→写→读回校验", async () => {
  const store = new Map([["blk", paragraph]]);
  const calls = [];
  const deps = {
    async readMarkdown(id) { calls.push(["read", id]); return store.get(id); },
    async writeMarkdown(id, markdown) { calls.push(["write", id]); store.set(id, markdown); },
  };
  const outcome = await writeInlineFormula({ blockId: "blk", index: 0, expectedContent: "\\t{ a + b }", expectedMarkdown: paragraph, nextContent: "\\t{ a + c }" }, deps);
  assert.deepEqual(outcome, { status: "written" });
  assert.equal(store.get("blk"), "前面文字 $\\t{ a + c }$ 后面文字", "只替换该段，正文保留");
  assert.deepEqual(calls.map(([kind]) => kind), ["read", "write", "read"]);
});

test("写回：外部已改动 → stale，不写", async () => {
  const store = new Map([["blk", paragraph.replace("a + b", "z + 9")]]);
  const writes = [];
  const deps = {
    async readMarkdown(id) { return store.get(id); },
    async writeMarkdown(id, markdown) { writes.push(markdown); store.set(id, markdown); },
  };
  const outcome = await writeInlineFormula({ blockId: "blk", index: 0, expectedContent: "\\t{ a + b }", expectedMarkdown: paragraph, nextContent: "\\t{ a + c }" }, deps);
  assert.equal(outcome.status, "stale");
  assert.equal(outcome.actual, "\\t{ z + 9 }");
  assert.deepEqual(writes, [], "stale 时绝不能写");
});

test("an inserted equal-source sibling cannot redirect inline writeback to the wrong formula", async () => {
  const expectedMarkdown = "first $a$, second $x$, end\n{: id=\"owned\" custom-note=\"keep\"}";
  const external = "inserted $x$, first $a$, second $x$, end\n{: id=\"owned\" custom-note=\"keep\"}";
  // The ordinal still sees exactly x after an equal formula moves into that slot.
  const stale = external.replace("first $a$", "first $x$");
  assert.equal(readInlineMathSpan(stale,1),"x");
  let writes=0;
  const result = await writeInlineFormula({blockId:"owned",index:1,expectedContent:"x",expectedMarkdown,nextContent:"y"},{
    async readMarkdown(){return stale;},async writeMarkdown(){writes++;},
  });
  assert.equal(result.status,"stale");
  assert.equal(writes,0);
});

test("a draft must stay exactly one inline math span before any parent write", async () => {
  for(const nextContent of ["x$ outside $z", "x\nnext", "x\rnext", "x\\", ""]){
    let writes=0;
    const result=await writeInlineFormula({blockId:"blk",index:0,expectedContent:"x",expectedMarkdown:"before $x$ after",nextContent},{
      async readMarkdown(){return "before $x$ after";},async writeMarkdown(){writes++;},
    });
    assert.equal(result.status,"failed");
    assert.equal(writes,0);
  }
});

test("写回：找不到目标 / 写入抛错 / 读回不一致都返回 failed", async () => {
  const missing = await writeInlineFormula(
    { blockId: "blk", index: 3, expectedContent: "x", expectedMarkdown: paragraph, nextContent: "y" },
    { async readMarkdown() { return paragraph; }, async writeMarkdown() {} },
  );
  assert.equal(missing.status, "failed");

  const throwing = await writeInlineFormula(
    { blockId: "blk", index: 0, expectedContent: "\\t{ a + b }", expectedMarkdown: paragraph, nextContent: "\\t{ a + c }" },
    { async readMarkdown() { return paragraph; }, async writeMarkdown() { throw new Error("readonly"); } },
  );
  assert.equal(throwing.status, "failed");
  assert.match(throwing.message, /readonly/);

  const notApplied = await writeInlineFormula(
    { blockId: "blk", index: 0, expectedContent: "\\t{ a + b }", expectedMarkdown: paragraph, nextContent: "\\t{ a + c }" },
    { async readMarkdown() { return paragraph; }, async writeMarkdown() {} },
  );
  assert.equal(notApplied.status, "failed");
  assert.match(notApplied.message, /写入后校验不一致/);
});
