import type { MathSourceInsertion } from "./math-source-template.ts";
import type { CompileDiagnostic, CompileOutcome } from "./compile-outcome.ts";

/**
 * 把 worker 诊断位置映射回用户公式源码。
 *
 * 输入是主线程合成好的完整 Typst 程序（composedSource）、用户内容在其中的
 * UTF-16 起始下标与长度，以及 worker 报告的 range（形如 "6:10-6:15"）。
 * 输出只有两种来源：落在用户内容里是 "user" 并给出内容相对行列，其余一律
 * "template" 并让调用方保留虚拟路径的原样显示。
 *
 * 口径约定（2026-11-24 用真实引擎实测确定，见
 * docs/engineering/evidence/E1-05/engine-range-convention.json）：
 * - **引擎输出是 0 基行号 + 0 基 Unicode 代码点列**。实测依据：用户内容位于
 *   模板前缀之后（0 基第 6 行）时，主文件诊断报 "6:…"；同一行 `$ a + 𝕏 + nopeF $`
 *   里 `nopeF` 的三种口径下标分别是 代码点 10 / UTF-16 11 / UTF-8 字节 13，
 *   引擎报列 10，只有代码点口径吻合。
 *   因此不能按 1 基或 UTF-16 解析，否则单行公式会被判成模板（功能静默失效），
 *   多行公式会整体错一行、错两列。
 * - 列按 Unicode 代码点计（代理对占 1 列，与 UTF-16 代码单元不同）。
 * - 输出给用户显示的行列是 **1 基**（内容首行第 1 行、首列第 1 列），
 *   列同样是代码点，便于人眼对准字符。
 * - 行分隔与引擎同口径：`\r\n`、`\n` 与**单个** `\r` 都是行分隔符。只按 "\n" 切会让含
 *   孤立 `\r` 的公式整体错行（引擎把单个 `\r` 当换行）。CRLF 的两个字节算一个分隔符，
 *   行内文本不含行终止符，列号因此不被 `\r` 抵消。
 * - 只有起点落在用户内容区间内才判 "user"。终点越界（列超出所在行、行/列超出
 *   组合源）收敛到用户内容末尾并保留 "user"：宁可给出用户可见的近似尾部位置，
 *   也不把整条诊断退回模板坐标。
 * - 起点在用户区之前/之后、内容长度为 0、行列非法或不是 "行:列-行:列"、
 *   终点早于起点，都判 "template"。
 */
export type UserSourceContext = {
  /** 主线程合成的完整 Typst 程序。 */
  readonly composedSource: string;
  /** 用户内容在 composedSource 中的 UTF-16 起始下标（由模板拼接位置给出）。 */
  readonly userOffset: number;
  /** 用户内容的 UTF-16 长度。 */
  readonly userLength: number;
  /** 编译副本插入的 ASCII 片段，位置为公式内从 1 开始的行号和代码点列。 */
  readonly insertions?: readonly MathSourceInsertion[];
};

export type MappedDiagnosticRange = {
  readonly origin: "user" | "template";
  /** 用户内容相对行列（"2:3-2:4"，1 基）；origin 为 template 时恒为 null。 */
  readonly userRange: string | null;
};

type EnginePosition = {
  /** 0 基行号（引擎口径）。 */
  readonly line: number;
  /** 0 基代码点列号（引擎口径）。 */
  readonly column: number;
};

type ParsedRange = {
  readonly start: EnginePosition;
  readonly end: EnginePosition;
};

/**
 * worker 里主文件的虚拟路径：/project/.jobs/job-N.typ。
 * 其它 path（包内文件、别的源文件）的 range 属于另一套行号空间，不能拿来映射。
 */
export const LOCATE_JOB_SOURCE_PATH_PATTERN = /^\/project\/\.jobs\/job-\d+\.typ$/;

const rangePattern = /^(\d+):(\d+)-(\d+):(\d+)$/;
const maxPositionDigits = 10;

const templateRange: MappedDiagnosticRange = { origin: "template", userRange: null };

/** 引擎行列是 0 基，所以合法下界是 0 而不是 1。 */
function parsePosition(text: string): number | null {
  if (text.length === 0 || text.length > maxPositionDigits) return null;
  const value = Number(text);
  if (!Number.isSafeInteger(value) || value < 0) return null;
  return value;
}

function parseRange(range: unknown): ParsedRange | null {
  if (typeof range !== "string") return null;
  const matched = rangePattern.exec(range);
  if (matched === null) return null;
  const startLine = parsePosition(matched[1]);
  const startColumn = parsePosition(matched[2]);
  const endLine = parsePosition(matched[3]);
  const endColumn = parsePosition(matched[4]);
  if (startLine === null || startColumn === null || endLine === null || endColumn === null) return null;
  return {
    start: { line: startLine, column: startColumn },
    end: { line: endLine, column: endColumn },
  };
}

/** 与引擎同口径的行切分：`\r\n`、`\n`、单个 `\r` 都是行分隔符，行内文本不含终止符。 */
function splitLines(text: string): string[] {
  return text.split(/\r\n|\r|\n/);
}

/** 代码点长度：代理对算 1（引擎列口径）。 */
function codePointLength(text: string): number {
  let count = 0;
  for (const _ of text) count += 1;
  return count;
}

/**
 * 引擎行列 → 用户内容相对行列。
 * 起点与终点分开处理：起点越界判 template，终点越界收敛到内容末尾。
 */
function toUserPosition(
  position: EnginePosition,
  userStartLine: number,
  userStartColumn: number,
  contentLines: readonly string[],
  clampToContentEnd: boolean,
): { readonly line: number; readonly column: number } | null {
  let line = position.line - userStartLine;
  let column = position.column;
  if (line === 0) column -= userStartColumn;
  if (line < 0 || column < 0) return null;
  if (line >= contentLines.length) {
    if (!clampToContentEnd) return null;
    // 终点落在内容之后：收敛到最后一个内容行的末尾。
    line = contentLines.length - 1;
    return { line: line + 1, column: codePointLength(contentLines[line]) + 1 };
  }
  const lineLength = codePointLength(contentLines[line]);
  if (column > lineLength) {
    if (!clampToContentEnd) return null;
    return { line: line + 1, column: lineLength + 1 };
  }
  return { line: line + 1, column: column + 1 };
}

function formatRange(
  start: { readonly line: number; readonly column: number },
  end: { readonly line: number; readonly column: number },
): string {
  return `${start.line}:${start.column}-${end.line}:${end.column}`;
}

export type DiagnosticRangeInput = UserSourceContext & {
  /** worker 报告的原始 range（0 基行 + 0 基代码点列，"行:列-行:列"）；缺失或格式不符时判 template。 */
  readonly range: string | null;
};

/**
 * 纯映射：不做任何字符串搜索，用户区边界由原文长度及编译时插入的片段决定。
 * 非法或越界的输入一律返回 template，让呈现层回退到原有虚拟路径。
 */
export function mapDiagnosticRange(
  input: DiagnosticRangeInput | null | undefined,
): MappedDiagnosticRange {
  const source = input?.composedSource;
  const userOffset = input?.userOffset;
  const userLength = input?.userLength;
  if (typeof source !== "string") return templateRange;
  // 先做 typeof 收窄（Number.isSafeInteger 不会让 TS 把 number | undefined 收窄成 number）。
  if (typeof userOffset !== "number" || typeof userLength !== "number") return templateRange;
  if (!Number.isSafeInteger(userOffset) || !Number.isSafeInteger(userLength)) return templateRange;
  // 内容长度为 0 时用户区没有任何位置，全部按模板处理。
  if (userLength <= 0 || userOffset < 0) return templateRange;
  const insertions = input?.insertions ?? [];
  const userEnd = userOffset + userLength + insertions.reduce((n, part) => n + part.length, 0);
  if (userEnd > source.length) return templateRange;
  const parsed = parseRange(input?.range);
  if (parsed === null) return templateRange;

  const prefix = source.slice(0, userOffset);
  const prefixLines = splitLines(prefix);
  const userStartLine = prefixLines.length - 1;
  const userStartColumn = codePointLength(prefixLines[prefixLines.length - 1]);
  const contentLines = splitLines(source.slice(userOffset, userEnd));

  const start = toUserPosition(parsed.start, userStartLine, userStartColumn, contentLines, false);
  if (start === null) return templateRange;
  const end = toUserPosition(parsed.end, userStartLine, userStartColumn, contentLines, true);
  // 终点早于起点说明上下文不一致，退回模板坐标；同点（零宽区间）保留。
  if (end === null) return templateRange;
  if (end.line < start.line) return templateRange;
  if (end.line === start.line && end.column < start.column) return templateRange;
  // 包装字符不跨行，只扣除当前行、诊断位置之前的插入部分。
  const original = (point: NonNullable<typeof start>) => {
    let column = point.column;
    for (const part of insertions) {
      if (part.line === point.line && part.column < point.column) {
        column -= Math.min(part.length, point.column - part.column);
      }
    }
    return { line: point.line, column };
  };
  return { origin: "user", userRange: formatRange(original(start), original(end)) };
}

/**
 * 单条诊断的定位：只有本任务源文件（job-N.typ，或协议里缺 path 时的回退）
 * 且不是包诊断时才尝试映射，避免把包内文件的行号误标成用户公式位置。
 */
export function locateCompileDiagnostic(
  diagnostic: CompileDiagnostic,
  context: UserSourceContext,
): CompileDiagnostic {
  // package 可能是 null、也可能缺字段，还可能被上游填成空字符串（真实宿主里就出现过 ""）。
  // 只要没有包名就算主文件诊断；否则真实宿主的诊断会一直退回虚拟路径。
  const hasPackage = typeof diagnostic.package === "string" && diagnostic.package.length > 0;
  const isJobSource =
    !hasPackage &&
    (diagnostic.path === null || LOCATE_JOB_SOURCE_PATH_PATTERN.test(diagnostic.path));
  if (!isJobSource) return { ...diagnostic, origin: "template", userRange: null };
  const mapped = mapDiagnosticRange({ ...context, range: diagnostic.range });
  if (mapped.origin !== "user") return { ...diagnostic, origin: "template", userRange: null };
  return { ...diagnostic, origin: "user", userRange: mapped.userRange };
}

/** 呈现前附加位置来源；diagnostics 为空时原样返回，不做多余拷贝。 */
export function locateCompileOutcome(
  outcome: CompileOutcome,
  context: UserSourceContext,
): CompileOutcome {
  if (outcome.diagnostics.length === 0) return outcome;
  return {
    ...outcome,
    diagnostics: outcome.diagnostics.map((diagnostic) => locateCompileDiagnostic(diagnostic, context)),
  };
}
