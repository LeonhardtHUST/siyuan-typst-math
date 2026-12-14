import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  cjkTextRule,
  mathSourceContentOffset,
  prepareMathSource,
} from "../../src/renderer/math-source-template.ts";

const baseline = JSON.parse(
  await readFile(
    new URL("../fixtures/prepared-source-baseline.json", import.meta.url),
    "utf8",
  ),
);

const sha256 = (value) =>
  createHash("sha256").update(value, "utf8").digest("hex");

const casesFor = (display, raw) =>
  baseline.cases.filter((item) => item.display === display && item.raw === raw);

const pagePreamble =
  "\n#set page(height: auto, width: auto, margin: 0pt)\n#set text(size: 13pt)\n";

test("the frozen fixture covers 24 cases across the four source variants", () => {
  assert.equal(baseline.schemaVersion, 1);
  assert.equal(baseline.templateVersion, "template-v1");
  assert.equal(baseline.cases.length, 24);
  for (const [display, raw] of [
    ["block", true],
    ["block", false],
    ["inline", true],
    ["inline", false],
  ]) {
    assert.equal(
      casesFor(display, raw).length,
      6,
      `${display}/${raw} must keep six captured cases`,
    );
  }
});

test("only the math text font rule differs from the frozen programs", () => {
  for (const item of baseline.cases) {
    const prepared = prepareMathSource({
      content: item.content,
      raw: item.raw,
      display: item.display,
    });
    const original = item.raw ? prepared.source : prepared.source.replace(cjkTextRule, baseline.cjkTextRule);
    assert.equal(original, item.prepared, `${item.id}: prepared source drifted`);
    assert.equal(
      Buffer.byteLength(original, "utf8"),
      item.bytes,
      `${item.id}: byte length drifted`,
    );
    assert.equal(sha256(original), item.sha256, `${item.id}: sha256 drifted`);
  }
});

test("userOffset points at the embedded content, never at a lookalike template run", () => {
  for (const item of baseline.cases) {
    const prepared = prepareMathSource({
      content: item.content,
      raw: item.raw,
      display: item.display,
    });
    assert.equal(typeof prepared.userOffset, "number");
    assert.equal(
      prepared.source.slice(prepared.userOffset, prepared.userOffset + item.content.length),
      item.content,
      `${item.id}: userOffset must point at the user content`,
    );
    assert.equal(
      prepared.userOffset,
      mathSourceContentOffset({ raw: item.raw, display: item.display }),
      `${item.id}: variant offset must match the prepared offset`,
    );
    assert.equal(
      prepared.userOffset >= 0 && Number.isInteger(prepared.userOffset),
      true,
      `${item.id}: userOffset must be a non-negative integer index`,
    );
  }
});

test("userOffset is derived from the concatenation point even when content repeats template text", () => {
  // 这段内容本身就是模板字符串；只能用拼接位置定位，indexOf 会命中前缀里那一次。
  const content = '$pin("l1")';
  const prepared = prepareMathSource({ content, raw: false, display: "inline" });
  assert.notEqual(prepared.source.indexOf(content), prepared.userOffset);
  assert.equal(prepared.source.lastIndexOf(content), prepared.userOffset);
  assert.equal(
    prepared.source.slice(prepared.userOffset, prepared.userOffset + content.length),
    content,
  );

  const ruleContent = cjkTextRule;
  const block = prepareMathSource({ content: ruleContent, raw: false, display: "block" });
  // 模板里本来就有一份 cjkTextRule，用户内容起点必须晚于它。
  assert.equal(block.source.indexOf(ruleContent), pagePreamble.length);
  assert.equal(block.userOffset, pagePreamble.length + ruleContent.length + "\n\n$ ".length);
  assert.equal(block.source.split(ruleContent).length - 1, 2);

  // 空内容时 offsets 仍成立，userOffset 就是前缀长度。
  const empty = prepareMathSource({ content: "", raw: false, display: "block" });
  assert.equal(empty.userOffset, block.userOffset);
  assert.equal(empty.source.length, block.userOffset + " $\n".length);
});

test("cjk rule is exported verbatim and only reaches math sources", () => {
  assert.equal(cjkTextRule.split("\n")[0], baseline.cjkTextRule.split("\n")[0]);
  for (const item of baseline.cases) {
    const prepared = prepareMathSource({
      content: item.content,
      raw: item.raw,
      display: item.display,
    }).source;
    const ruleCount = prepared.split(cjkTextRule).length - 1;
    if (item.raw) {
      assert.equal(ruleCount, 0, `${item.id}: raw source must not carry the cjk rule`);
      assert.equal(
        prepared.includes("#show math.text:"),
        false,
        `${item.id}: raw source must not switch math text fonts`,
      );
    } else {
      assert.equal(ruleCount, 1, `${item.id}: math source must carry the cjk rule once`);
      assert.ok(
        prepared.startsWith(pagePreamble + cjkTextRule),
        `${item.id}: cjk rule must follow the page preamble`,
      );
    }
  }
});

test("block math keeps display delimiters and no inline baseline scaffolding", () => {
  for (const item of casesFor("block", false)) {
    const prepared = prepareMathSource({
      content: item.content,
      raw: item.raw,
      display: item.display,
    }).source;
    assert.ok(
      prepared.endsWith(`\n$ ${item.content} $\n`),
      `${item.id}: block math must end with the display wrapper`,
    );
    assert.equal(prepared.includes("$pin("), false);
    assert.equal(prepared.includes("<label>"), false);
    assert.equal(prepared.includes("#let pin"), false);
  }
});

test("inline math keeps the pin state and the label baseline query", () => {
  for (const item of casesFor("inline", false)) {
    const prepared = prepareMathSource({
      content: item.content,
      raw: item.raw,
      display: item.display,
    }).source;
    assert.ok(
      prepared.endsWith(`$pin("l1")${item.content}$\n\n#context [\n#metadata(s.final().at("l1")) <label>\n]\n        `),
      `${item.id}: inline math must keep pin, label and the trailing indent`,
    );
    assert.equal(prepared.split("#let pin(t) = context {").length - 1, 1);
    assert.equal(prepared.split("<label>").length - 1, 1);
    assert.equal(prepared.split("$pin(").length - 1, 1);
  }
});

test("raw sources add no wrapper beyond the page preamble", () => {
  for (const item of baseline.cases.filter((entry) => entry.raw)) {
    const prepared = prepareMathSource({
      content: item.content,
      raw: item.raw,
      display: item.display,
    }).source;
    assert.equal(prepared, `${pagePreamble}\n${item.content}\n`);
  }
  for (const item of casesFor("inline", true)) {
    const block = prepareMathSource({
      content: item.content,
      raw: true,
      display: "block",
    }).source;
    const inline = prepareMathSource({
      content: item.content,
      raw: true,
      display: "inline",
    }).source;
    assert.equal(block, inline, `${item.id}: raw source must not depend on display`);
  }
});

test("user content survives untouched across all four variants", () => {
  const content =
    "a + b\r\n// 尾随空格  \r\n$& $$ ${cjkTextRule} ${typst_content} `\\` α 😀\u00a0\n";
  for (const [display, raw] of [
    ["block", true],
    ["block", false],
    ["inline", true],
    ["inline", false],
  ]) {
    const prepared = prepareMathSource({ content, raw, display });
    assert.equal(
      prepared.source.split(content).length - 1,
      1,
      `${display}/${raw}: content must be embedded verbatim`,
    );
    assert.equal(prepared.source.includes("\r\n"), true);
    assert.equal(prepared.source.includes("\u00a0"), true);
    assert.equal(prepared.source.includes("$$"), true);
    assert.equal(prepared.source.includes("$&"), true);
    assert.equal(
      prepared.source.slice(prepared.userOffset, prepared.userOffset + content.length),
      content,
      `${display}/${raw}: userOffset must survive multi-line content`,
    );
  }
});

test("variant offsets differ per template and stay content independent", () => {
  const offsets = {
    raw: mathSourceContentOffset({ raw: true, display: "block" }),
    block: mathSourceContentOffset({ raw: false, display: "block" }),
    inline: mathSourceContentOffset({ raw: false, display: "inline" }),
  };
  assert.equal(mathSourceContentOffset({ raw: true, display: "inline" }), offsets.raw);
  assert.ok(offsets.raw < offsets.block);
  assert.ok(offsets.block < offsets.inline);
  for (const content of ["", "x", "a\nb", "😀"]) {
    assert.equal(prepareMathSource({ content, raw: true, display: "block" }).userOffset, offsets.raw);
    assert.equal(prepareMathSource({ content, raw: false, display: "block" }).userOffset, offsets.block);
    assert.equal(prepareMathSource({ content, raw: false, display: "inline" }).userOffset, offsets.inline);
  }
});

test("quoted text keeps surrounding spaces while bare math atoms use native spacing", async () => {
  const { createEngine, loadPinnedAssetBytes, compileOne } = await import("../../scripts/test/opt-bench-engine.mjs");
  const engine = await createEngine(await loadPinnedAssetBytes());
  for (const display of ["inline", "block"]) {
    const render = async (content, rule = cjkTextRule) => {
      const { source } = prepareMathSource({ display, content, raw: false });
      const result = await compileOne(engine, source.replace(cjkTextRule, rule), "/spacing.typ");
      assert.equal(result.status, "success", JSON.stringify(result.diagnostics));
      return result.svgSha256;
    };
    for (const [spaced, compact] of [
      ["lim_(u arrow 0)", "lim_(u→0)"],
      ["1 x", "1x"],
      ["2.5 x", "2.5x"],
      ["1 2", "12"],
    ]) {
      assert.equal(await render(spaced), await render(compact), display + " " + spaced);
    }
    for (const term of ["²", "①", "❤️", "π", "酉"]) {
      assert.equal(await render(`x ${term} y`), await render(`x ${term} y`, ""), display + " " + term);
    }
    for (const term of ['"a"', '"π"', '"→"', '"酉"', '"a\u0302"', '"..."', '"1"', '"①"', '"A酉\\nB酉"']) {
      const tight = await render(`x${term}y`);
      const left = await render(`x ${term}y`);
      const right = await render(`x${term} y`);
      const both = await render(`x ${term} y`);
      assert.equal(new Set([tight, left, right, both]).size, 4, display + " " + term);
    }
    assert.notEqual(await render('#text("1") x "1" y'), await render('#text("1") x"1"y'), display);
    assert.equal(await render('1 x "1" y'), await render('1x "1" y'), display);
    assert.notEqual(await render('x "ab" y'), await render('x"ab"y'), display);
    assert.notEqual(await render('"a b"'), await render('"ab"'), display);
    assert.equal(await render("x 22"), await render("x 22", ""), display);
    assert.notEqual(await render("1 quad x"), await render("1x"), display);
    const mixed = '"Def. 4.3.1 (酉空间与酉变换)"';
    assert.equal(await render(mixed), await render(mixed, baseline.cjkTextRule), display);
  }
});

test("quoted number spacing leaves raw input, comments and string parameters intact", () => {
  for (const content of ['op("1")', 'mat(delim: "1", a)', '#text("1")', '/* x "1" y */ x', '// x "1" y', 'x "1']) {
    const prepared = prepareMathSource({ content, raw: false, display: "block" });
    assert.ok(prepared.source.includes(content));
    assert.equal(prepared.insertions, undefined);
  }
  const raw = prepareMathSource({ content: '$ x "1" y $', raw: true, display: "block" });
  assert.ok(raw.source.includes('$ x "1" y $'));
});
