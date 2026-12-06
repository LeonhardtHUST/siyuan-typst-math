import assert from "node:assert/strict";
import test from "node:test";
import {
  describePresetLocation,
  parseRangeStartLine,
  sanitizeDiagnosticMessage,
} from "../../src/features/presets/diagnostic-hint.ts";
import { resolvePresets } from "../../src/features/presets/presets.ts";

const resolved = resolvePresets([
  { scope: "builtin", preamble: "#let b = 1", macros: {} },
  { scope: "global", preamble: "#set text(size: base-size)\n#let g = 2", macros: { "base-size": "11pt" } },
]);

// builtin 占 1 行、global 占 2 行 → 合成源码里 preamble 从第 4 行开始
const mapping = { preambleStartLine: 4, preambleLineCount: 3, resolved };

test("落在预设区间的诊断能定位到层与行（range 为 0 基）", () => {
  // mapping.preambleStartLine = 4 → 第 4 行对应 range 的 3
  assert.equal(describePresetLocation(mapping, "3:1-3:5"), "（预设 builtin 层第 1 行）");
  assert.equal(describePresetLocation(mapping, "4:1-4:30"), "（预设 global 层第 1 行）");
  assert.equal(describePresetLocation(mapping, "5:1-5:9"), "（预设 global 层第 2 行）");
});

test("落在预设之外或无法解析时不提示", () => {
  assert.equal(describePresetLocation(mapping, "2:1-2:2"), null, "第 3 行在预设之前");
  assert.equal(describePresetLocation(mapping, "6:1-6:2"), null, "第 7 行超出预设");
  assert.equal(describePresetLocation(mapping, null), null);
  assert.equal(describePresetLocation(null, "4:1-4:2"), null);
  assert.equal(describePresetLocation({ ...mapping, preambleLineCount: 0 }, "4:1-4:2"), null);
});

test("range 解析：worker 报的是 0 基行号，转成 1 基（真机实测 4:16 对应第 5 行）", () => {
  assert.equal(parseRangeStartLine("4:16-4:38"), 5);
  assert.equal(parseRangeStartLine("0:1-0:2"), 1);
  assert.equal(parseRangeStartLine("12:3-12:9"), 13);
  assert.equal(parseRangeStartLine("abc"), null);
  assert.equal(parseRangeStartLine(null), null);
});

test("消息里的内部 job 路径必须被剔除（不向用户暴露实现细节）", () => {
  const raw = "</project/.jobs/job-3.typ, 3:16-3:25>: unknown variable: base-size";
  const cleaned = sanitizeDiagnosticMessage(raw);
  assert.doesNotMatch(cleaned, /job-\d+\.typ/);
  assert.match(cleaned, /公式/);
  assert.equal(sanitizeDiagnosticMessage("plain message"), "plain message");
  assert.match(sanitizeDiagnosticMessage("in job-12.typ at 3:1"), /公式/);
});

test("内部 job 路径判定：用于把诊断的 path 置空", async () => {
  const { isInternalJobPath } = await import("../../src/features/presets/diagnostic-hint.ts");
  assert.equal(isInternalJobPath("/project/.jobs/job-7.typ"), true);
  assert.equal(isInternalJobPath("job-7.typ"), true);
  assert.equal(isInternalJobPath("/project/main.typ"), false);
  assert.equal(isInternalJobPath(""), false);
  assert.equal(isInternalJobPath(null), false);
});

test("行映射与真实模板一致：预设从第 pagePreambleLineCount 行开始", async () => {
  const { prepareMathSource, pagePreambleLineCount } = await import("../../src/renderer/math-source-template.ts");
  const preamble = "#let keep = 1\n#set text(size: totally-undefined-name)";
  const prepared = prepareMathSource({ content: "x", raw: false, display: "block", preamble });
  const lines = prepared.source.split("\n");
  // 断言"映射公式算出来的起始行"就是真实起始行（防止再次差一行）
  const realStart = lines.findIndex((line) => line === "#let keep = 1") + 1;
  assert.equal(realStart, pagePreambleLineCount, `真实起始行 ${realStart} 与 pagePreambleLineCount ${pagePreambleLineCount} 必须一致`);
});
