import assert from "node:assert/strict";
import test from "node:test";
import {
  LOCATE_JOB_SOURCE_PATH_PATTERN,
  locateCompileDiagnostic,
  locateCompileOutcome,
  mapDiagnosticRange,
} from "../../src/renderer/diagnostic-source-map.ts";
import { classifyCompileOutcome } from "../../src/renderer/compile-outcome.ts";
import { prepareMathSource } from "../../src/renderer/math-source-template.ts";

// 口径：worker/引擎报告的是 **0 基行号 + 0 基 Unicode 代码点列**，输出给用户的是
// **1 基行号 + 1 基代码点列**。这个口径由真实引擎实测确定，见
// docs/engineering/evidence/E1-05/engine-range-convention.json；本文件末尾用实测
// 原样 range 做回归钉死，防止再次退回 1 基或 UTF-16 解析。

// 期望值只由“内容自身”独立推导：只看 content 里的换行与字符下标。
function userPositionOf(content, offset) {
  const before = content.slice(0, offset);
  const lines = before.split("\n");
  return `${lines.length}:${[...lines.at(-1)].length + 1}`;
}

function userRangeOf(content, start, end) {
  return `${userPositionOf(content, start)}-${userPositionOf(content, end)}`;
}

// 组合源里的引擎坐标（0 基行 + 0 基代码点列），由测试自己算，不经过被测实现。
function enginePositionOf(source, offset) {
  const before = source.slice(0, offset).split("\n");
  return `${before.length - 1}:${[...before.at(-1)].length}`;
}

function engineRangeOf(source, start, end) {
  return `${enginePositionOf(source, start)}-${enginePositionOf(source, end)}`;
}

// 手工上下文：content 在 source 中的位置由测试自己用 indexOf 指定，
// 与实现无关（实现必须只用传入的 userOffset，不做搜索）。
function handcrafted(source, content) {
  const userOffset = source.indexOf(content);
  assert.notEqual(userOffset, -1, "test fixture must embed the content");
  return { composedSource: source, userOffset, userLength: content.length };
}

function mapped(context, range) {
  return mapDiagnosticRange({ ...context, range });
}

test("range 落在用户内容内时换算为用户相对行列并跨行正确", () => {
  const content = "ab\ncd";
  const source = "head\nab\ncd\ntail";
  const context = handcrafted(source, content);
  assert.equal(context.userOffset, 5);
  // 内容整体：组合源 (1,0) 到 (2,2)。
  assert.deepEqual(mapped(context, "1:0-2:2"), {
    origin: "user",
    userRange: userRangeOf(content, 0, 5),
  });
  assert.equal(mapped(context, "1:0-2:2").userRange, "1:1-2:3");
  // 中间跨行：内容首行第 2 列到次行第 2 列。
  assert.equal(mapped(context, "1:1-2:1").userRange, "1:2-2:2");
  // 只落在内容第二行。
  assert.equal(mapped(context, "2:0-2:1").userRange, "2:1-2:2");
});

test("行内模板下用户内容从中列开始：首行列号减去前缀列偏移，后续行不再偏移", () => {
  const content = "x+y\nz";
  const prepared = prepareMathSource({ content, raw: false, display: "inline" });
  const context = {
    composedSource: prepared.source,
    userOffset: prepared.userOffset,
    userLength: content.length,
  };
  const prefixLine = prepared.source.slice(0, prepared.userOffset).split("\n").pop();
  // 内容从同一行 "$pin(\"l1\")" 之后开始。
  assert.equal(prefixLine, '$pin("l1")');
  const startLine = prepared.source.slice(0, prepared.userOffset).split("\n").length - 1;
  const startColumn = [...prefixLine].length;
  assert.equal(mapped(context, `${startLine}:${startColumn}-${startLine}:${startColumn + 3}`).userRange, "1:1-1:4");
  assert.equal(mapped(context, `${startLine + 1}:0-${startLine + 1}:1`).userRange, "2:1-2:2");
});

test("CRLF 内容：\\r\\n 算一个行分隔符，\\r 不留在行内抵消列号", () => {
  const content = "ab\r\ncd";
  const source = "head\r\nab\r\ncd\r\nend";
  const context = handcrafted(source, content);
  assert.equal(context.userOffset, 6);
  // 组合源该行是 "ab"：与引擎同口径，行终止符不计入行内列号。
  assert.equal(mapped(context, "1:0-1:2").userRange, "1:1-1:3");
  // 内容第二行 "cd"：列号不因上一行的 CRLF 偏移。
  assert.equal(mapped(context, "2:0-2:1").userRange, "2:1-2:2");
  const crlfSource = "head\r\na\r\nb";
  const crlfContext = handcrafted(crlfSource, "a\r\nb");
  // "b" 在组合源第 3 行（0 基第 2 行），内容第 2 行第 1 列。
  assert.equal(mapped(crlfContext, "2:0-2:1").userRange, "2:1-2:2");
});

test("代理对按 Unicode 代码点计列（😀 占一列，不是两列）", () => {
  const content = "😀+x";
  const source = "head\n😀+x";
  const context = handcrafted(source, content);
  assert.equal(context.userLength, 4);
  // 代码点列：😀=第 1 列、+=第 2 列、x=第 3 列；UTF-16 列会分别多算 1。
  assert.equal(mapped(context, "1:1-1:3").userRange, "1:2-1:4");
  assert.equal(mapped(context, "1:2-1:3").userRange, "1:3-1:4");
  // 若按 UTF-16 解析，(1,3) 会被当成行尾越界而退回模板坐标——这里明确不允许。
  assert.notEqual(mapped(context, "1:1-1:3").origin, "template");
});

test("content 也在模板里出现多次时仍以拼接位置为准，不误判为模板文本", () => {
  const content = '$pin("l1")';
  const prepared = prepareMathSource({ content, raw: false, display: "inline" });
  const context = {
    composedSource: prepared.source,
    userOffset: prepared.userOffset,
    userLength: content.length,
  };
  // 前缀里本来就有一次 "$pin(\"l1\")"；用户内容起点必须是第二次出现的位置。
  assert.notEqual(prepared.source.indexOf(content), prepared.userOffset);
  assert.equal(prepared.source.lastIndexOf(content), prepared.userOffset);
  assert.equal(
    prepared.source.slice(prepared.userOffset, prepared.userOffset + content.length),
    content,
  );
  // 指向前缀里那一次（模板区）仍判为模板。
  const prefixOffset = prepared.source.indexOf(content);
  assert.deepEqual(
    mapped(context, engineRangeOf(prepared.source, prefixOffset, prefixOffset + 2)),
    { origin: "template", userRange: null },
  );
  // 指向用户内容那一次则判为用户区。
  assert.equal(
    mapped(context, engineRangeOf(prepared.source, prepared.userOffset, prepared.userOffset + 1)).userRange,
    "1:1-1:2",
  );
});

test("内容长度为零的公式一律判为模板位置", () => {
  const context = { composedSource: "head\n", userOffset: 5, userLength: 0 };
  assert.deepEqual(mapped(context, "0:0-0:1"), { origin: "template", userRange: null });
  assert.deepEqual(mapped(context, "1:0-1:0"), { origin: "template", userRange: null });
});

test("range 整体落在模板区（起点早于用户内容或全部在尾部）判为 template", () => {
  const content = "ab";
  const context = handcrafted("head\nab\ntail", content);
  assert.deepEqual(mapped(context, "0:0-0:2"), { origin: "template", userRange: null });
  assert.deepEqual(mapped(context, "2:0-2:2"), { origin: "template", userRange: null });
});

test("起点在用户内容内但终点越过用户区：截断到用户末尾并保留 user 来源", () => {
  const content = "ab";
  const context = handcrafted("head\nab\nTAIL", content);
  // 取舍：越界的终点收敛到用户内容末尾（1:3），而不是整条退回模板坐标。
  assert.deepEqual(mapped(context, "1:0-2:2"), { origin: "user", userRange: "1:1-1:3" });
  // 终点列/行超出组合源自身时同样按“终点越界”截断，起点合法即可。
  assert.deepEqual(mapped(context, "1:0-1:99"), { origin: "user", userRange: "1:1-1:3" });
  assert.deepEqual(mapped(context, "1:0-8:0"), { origin: "user", userRange: "1:1-1:3" });
});

test("非法或越界的 range 一律判为 template", () => {
  const context = handcrafted("head\nab\ntail", "ab");
  for (const range of [
    null,
    undefined,
    "",
    "1:0",
    "1:0-1",
    "-1:0-1:2",
    "1:-1-1:2",
    "a:0-1:2",
    "1:0-1:2-3:1",
    " 1:0-1:2",
    "1:0-1:2 ",
    "1:0-1:2\n",
    // 内容只有 "ab" 两列，第 9 列越界。
    "1:8-1:9",
    "1:2-1:1",
    "1:1.5-1:2",
    // 10 位以上一律拒绝。
    "12345678901:0-1:2",
    // 起点在内容第二行之后。
    "9:0-9:2",
  ]) {
    assert.deepEqual(
      mapped(context, range),
      { origin: "template", userRange: null },
      `range ${JSON.stringify(range)} must stay in template space`,
    );
  }
});

test("上下文自身不一致（长度/偏移越界、source 非字符串）时不做映射", () => {
  const source = "head\nab";
  assert.deepEqual(
    mapDiagnosticRange({ composedSource: source, userOffset: 5, userLength: 3, range: "1:0-1:1" }),
    { origin: "template", userRange: null },
  );
  assert.deepEqual(
    mapDiagnosticRange({ composedSource: source, userOffset: -1, userLength: 2, range: "1:0-1:1" }),
    { origin: "template", userRange: null },
  );
  assert.deepEqual(
    mapDiagnosticRange({ composedSource: source, userOffset: 5, userLength: 1.5, range: "1:0-1:1" }),
    { origin: "template", userRange: null },
  );
  assert.deepEqual(
    mapDiagnosticRange({ composedSource: 42, userOffset: 5, userLength: 2, range: "1:0-1:1" }),
    { origin: "template", userRange: null },
  );
});

test("classify 产物保持原样，location 只由 locateCompileOutcome 附加", () => {
  const content = "ab";
  const prepared = prepareMathSource({ content, raw: false, display: "block" });
  const context = {
    composedSource: prepared.source,
    userOffset: prepared.userOffset,
    userLength: content.length,
  };
  const range = engineRangeOf(prepared.source, prepared.userOffset, prepared.userOffset + 2);
  const outcome = classifyCompileOutcome({
    diagnostics: [
      {
        severity: "error",
        message: "unknown variable: y",
        path: "/project/.jobs/job-3.typ",
        range,
      },
    ],
  });
  // 既有数据结构不变：classify 产物里没有新字段，既有 deepEqual 断言不受影响。
  assert.equal("origin" in outcome.diagnostics[0], false);
  assert.equal("userRange" in outcome.diagnostics[0], false);
  const located = locateCompileOutcome(outcome, context);
  assert.equal(located.status, "compile-error");
  assert.equal(located.diagnostics[0].origin, "user");
  assert.equal(located.diagnostics[0].userRange, "1:1-1:3");
  // 原 outcome 未被改写。
  assert.equal("origin" in outcome.diagnostics[0], false);
  // 消息、路径、原始 range 全部保留，供模板来源回退显示。
  assert.equal(located.diagnostics[0].path, "/project/.jobs/job-3.typ");
  assert.equal(located.diagnostics[0].range, range);
});

test("非本任务源文件的诊断（package 或别的 path）不会被误标成用户位置", () => {
  const content = "ab";
  const prepared = prepareMathSource({ content, raw: false, display: "block" });
  const context = {
    composedSource: prepared.source,
    userOffset: prepared.userOffset,
    userLength: content.length,
  };
  const inUserRange = engineRangeOf(prepared.source, prepared.userOffset, prepared.userOffset + 2);
  const base = { severity: "error", message: "boom", range: inUserRange };
  const packageDiagnostic = locateCompileDiagnostic(
    { ...base, package: "cetz", path: "lib.typ" },
    context,
  );
  assert.equal(packageDiagnostic.origin, "template");
  assert.equal(packageDiagnostic.userRange, null);
  const foreignPath = locateCompileDiagnostic(
    { ...base, package: null, path: "main.typ" },
    context,
  );
  assert.equal(foreignPath.origin, "template");
  // 没有 path 时按主文件处理（worker 协议目前总带 path，这里留回退）。
  const noPath = locateCompileDiagnostic({ ...base, package: null, path: null }, context);
  assert.equal(noPath.origin, "user");
  assert.equal(noPath.userRange, "1:1-1:3");
  assert.equal(
    LOCATE_JOB_SOURCE_PATH_PATTERN.test("/project/.jobs/job-12.typ"),
    true,
  );
  assert.equal(LOCATE_JOB_SOURCE_PATH_PATTERN.test("/project/.jobs/other.typ"), false);
});

test("package 为空字符串时仍按主文件诊断映射（真实宿主的实际形态）", () => {
  const content = " nope_undefined ";
  const prepared = prepareMathSource({ content, raw: false, display: "block" });
  const context = {
    composedSource: prepared.source,
    userOffset: prepared.userOffset,
    userLength: content.length,
  };
  const located = locateCompileDiagnostic(
    {
      severity: "error",
      message: "unknown variable: nope",
      package: "",
      path: "/project/.jobs/job-2.typ",
      range: "6:3-6:7",
    },
    context,
  );
  assert.equal(located.origin, "user");
  assert.equal(located.userRange, "1:2-1:6");
});

test("warning 诊断同样能带出用户位置，空诊断结果不做多余拷贝", () => {
  const content = "ab";
  const prepared = prepareMathSource({ content, raw: false, display: "block" });
  const context = {
    composedSource: prepared.source,
    userOffset: prepared.userOffset,
    userLength: content.length,
  };
  const outcome = classifyCompileOutcome({
    result: Uint8Array.from([1]),
    diagnostics: [
      {
        severity: "warning",
        message: "deprecated",
        path: "/project/.jobs/job-9.typ",
        range: engineRangeOf(prepared.source, prepared.userOffset, prepared.userOffset + 1),
      },
    ],
  });
  assert.equal(outcome.status, "success");
  const located = locateCompileOutcome(outcome, context);
  assert.equal(located.diagnostics[0].origin, "user");
  assert.equal(located.diagnostics[0].userRange, "1:1-1:2");
  const empty = locateCompileOutcome(
    classifyCompileOutcome({ result: Uint8Array.from([1]) }),
    context,
  );
  assert.equal(empty.diagnostics.length, 0);
});

test("判别式：列必须是代码点而不是 UTF-16（UTF-16 实现会给出 1:5-1:11）", () => {
  // content 首行 "a 𝕏 nopeF" 的代码点长度是 9、UTF-16 长度是 10。
  // 终点列 13 越界，按代码点收敛到 9+1=10；按 UTF-16 会收敛到 10+1=11。
  const content = "a \u{1D54F} nopeF";
  const prepared = prepareMathSource({ content, raw: false, display: "block" });
  const context = {
    composedSource: prepared.source,
    userOffset: prepared.userOffset,
    userLength: content.length,
  };
  assert.deepEqual(mapped(context, "6:6-6:13"), { origin: "user", userRange: "1:5-1:10" });
});

test("真实引擎实测：孤立 \\r 也当换行，映射不得整体错一行（range 7:4-7:9）", () => {
  // 2026-11-24 实测：content "a\rb + nopeZ" → 引擎 7:4-7:9；正确结果是第 2 行第 5 列。
  const content = "a\rb + nopeZ";
  const prepared = prepareMathSource({ content, raw: false, display: "block" });
  const context = {
    composedSource: prepared.source,
    userOffset: prepared.userOffset,
    userLength: content.length,
  };
  assert.deepEqual(mapped(context, "7:4-7:9"), { origin: "user", userRange: "2:5-2:10" });
});

test("真实引擎实测：CRLF 不会额外插一行（range 7:4-7:9）", () => {
  const content = "a\r\nb + nopeY";
  const prepared = prepareMathSource({ content, raw: false, display: "block" });
  const context = {
    composedSource: prepared.source,
    userOffset: prepared.userOffset,
    userLength: content.length,
  };
  assert.deepEqual(mapped(context, "7:4-7:9"), { origin: "user", userRange: "2:5-2:10" });
});

// ── 真实引擎回归钉死 ───────────────────────────────────────────────────────
// 下面两条 range 是 2026-11-24 用 @myriaddreamin/typst.ts 0.6.1-rc3 在 Node 内
// （真实 WASM、无 DOM、无宿主）对同一模板实测得到的原样输出，见
// docs/engineering/evidence/E1-05/engine-range-convention.json。
// 若实现退回 1 基行号，这两条会立刻失败；UTF-16 列由下面的判别式用例覆盖
// （生产模板前缀全是 ASCII，单靠这两条观察不到列单位差异）。
test("真实引擎实测：单行公式的星面字符列按代码点解析（range 6:6-6:11）", () => {
  const content = "a \u{1D54F} nopeF";
  const prepared = prepareMathSource({ content, raw: false, display: "block" });
  const context = {
    composedSource: prepared.source,
    userOffset: prepared.userOffset,
    userLength: content.length,
  };
  // 块级模板共 8 行（0 基 0..7），用户内容落在 0 基第 6 行，"nopeF" 起于代码点第 6 列。
  const lines = prepared.source.split("\n");
  assert.equal(lines.length, 8);
  assert.equal(lines[6].startsWith("$ a \u{1D54F} nopeF"), true);
  // 内容 "a 𝕏 nopeF" 里 nopeF 起于代码点第 5 列（a=1、空格=2、𝕏=3、空格=4、n=5）；
  // 组合源该行前面还有模板 "$ " 两列，所以引擎列 6 必须减 2 才是用户列。
  assert.deepEqual(mapped(context, "6:6-6:11"), { origin: "user", userRange: "1:5-1:10" });
  // 反证：若按 1 基解析（行 6 → 1 基第 6 行 = 空模板行），会退回模板坐标。
  assert.equal(mapped(context, "6:6-6:11").origin, "user");
});

test("真实引擎实测：多行公式第二行的定位不会整体错一行（range 7:8-7:13）", () => {
  const content = "a + b\nc + \u{1D54F} + nope4";
  const prepared = prepareMathSource({ content, raw: false, display: "block" });
  const context = {
    composedSource: prepared.source,
    userOffset: prepared.userOffset,
    userLength: content.length,
  };
  assert.deepEqual(mapped(context, "7:8-7:13"), { origin: "user", userRange: "2:9-2:14" });
});

test("quoted numbers preserve diagnostic columns after multiple insertions and CRLF", () => {
  const content = 'x "1" y\r\n𝕏 "2" a "3" nope';
  for (const display of ["block", "inline"]) {
    const prepared = prepareMathSource({ content, raw: false, display });
    const start = prepared.source.indexOf("nope");
    const context = { ...prepared, composedSource: prepared.source, userLength: content.length };
    assert.equal(prepared.insertions.length, 6);
    assert.equal(mapped(context, engineRangeOf(prepared.source, start, start + 4)).userRange,
      userRangeOf(content, content.indexOf("nope"), content.length));
  }
});
