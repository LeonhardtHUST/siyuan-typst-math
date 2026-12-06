/**
 * 预览诊断的坐标换算：把「行:列」（1 基、按 Unicode 码点计列）换成源字符串里的偏移。
 *
 * 为什么要单独一层：编译器诊断给的是行列，textarea 需要的是偏移；直接按 UTF-16 长度算列，
 * 遇到代理对（emoji/罕见汉字）会偏一位——这正是 E1-05 里踩过的坑。
 */

export type DiagnosticAnchor = {
  readonly message: string;
  /** `行:列` 或 `行:列-行:列`（1 基，列按码点）。 */
  readonly range: string | null;
};

export type DiagnosticTarget = {
  readonly message: string;
  readonly from: number;
  readonly to: number;
};

const codePoints = (value: string): string[] => Array.from(value);

/** 把 `1:2-1:6` 解析成起止行列；格式不符返回 null。 */
export const parseUserRange = (
  range: string | null | undefined,
): { readonly startLine: number; readonly startColumn: number; readonly endLine: number; readonly endColumn: number } | null => {
  if (typeof range !== "string") return null;
  const matched = /^(\d+):(\d+)(?:-(\d+):(\d+))?$/.exec(range.trim());
  if (matched === null) return null;
  const startLine = Number(matched[1]);
  const startColumn = Number(matched[2]);
  const endLine = matched[3] === undefined ? startLine : Number(matched[3]);
  const endColumn = matched[4] === undefined ? startColumn : Number(matched[4]);
  if (![startLine, startColumn, endLine, endColumn].every(Number.isSafeInteger)) return null;
  return { startLine, startColumn, endLine, endColumn };
};

/** 每行的起始偏移（按真实换行长度：CRLF 记 2，LF/CR 记 1）。 */
const lineStartOffsets = (source: string): number[] => {
  const starts = [0];
  const pattern = /\r\n|\r|\n/g;
  let matched: RegExpExecArray | null;
  while ((matched = pattern.exec(source)) !== null) {
    starts.push(matched.index + matched[0].length);
  }
  return starts;
};

/** 行列 → 偏移（1 基，列按码点）。越界时夹到合法范围，绝不返回 NaN。 */
export const offsetOfLineColumn = (source: string, line: number, column: number): number => {
  if (typeof source !== "string" || source.length === 0) return 0;
  const starts = lineStartOffsets(source);
  if (!Number.isSafeInteger(line) || line < 1) return 0;
  if (line > starts.length) return source.length;
  const lineStart = starts[line - 1];
  const lineEnd = line < starts.length ? starts[line] : source.length;
  const lineText = source.slice(lineStart, lineEnd);
  const points = codePoints(lineText);
  const columnIndex = Number.isSafeInteger(column) && column > 0 ? Math.min(column - 1, points.length) : 0;
  return Math.min(lineStart + points.slice(0, columnIndex).join("").length, source.length);
};

/** 把一批诊断锚点换算成可选中的目标区间；无法解析的锚点保留消息、区间夹到 0。 */
export const resolveDiagnosticTargets = (
  source: string,
  anchors: readonly DiagnosticAnchor[],
): readonly DiagnosticTarget[] =>
  anchors.map((anchor) => {
    const parsed = parseUserRange(anchor.range);
    if (parsed === null) {
      return { message: anchor.message, from: 0, to: 0 };
    }
    const from = offsetOfLineColumn(source, parsed.startLine, parsed.startColumn);
    const to = offsetOfLineColumn(source, parsed.endLine, parsed.endColumn);
    return { message: anchor.message, from, to: Math.max(from, to) };
  });
