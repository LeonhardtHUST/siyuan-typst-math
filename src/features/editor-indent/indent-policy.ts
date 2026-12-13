/**
 * WP-B R5：公式编辑器的缩进纯逻辑。
 *
 * 本模块没有任何 DOM 依赖，也不读取设置：缩进方式与宽度由调用方以
 * `{mode, width}` 注入（见 PLAN-20261208 §3.1 冻结接口），因此可以在 Node 里
 * 直接单测。两个编辑界面共用同一套规则：
 *
 * - 宿主原生公式编辑面板：`Tab` / `Shift+Tab` 的结果写回 textarea；
 * - 插件草稿对话框：换行缩进与缩进对齐线共用这里的规则（Tab 语义不变）。
 *
 * 约定：
 * - 行以 `\n` 分隔（textarea.value 已由浏览器规范化，不出现 `\r`）；
 * - 「列」指把制表符按 `width` 展开后的视觉列，从 0 起；
 * - 所有函数对越界、反向或非数值的选区都做钳制或返回 null，绝不产生越界偏移。
 */

export type IndentMode = "tab" | "spaces";

export type IndentOptions = Readonly<{
  mode: IndentMode;
  width: number;
}>;

/** 一次缩进编辑：把 `source[from, to)` 替换为 `insert`，然后选中 `[selectionFrom, selectionTo)`。 */
export type IndentEdit = Readonly<{
  from: number;
  to: number;
  insert: string;
  selectionFrom: number;
  selectionTo: number;
}>;

export const minIndentWidth = 1;
export const maxIndentWidth = 8;

export const defaultIndentOptions: IndentOptions = Object.freeze({
  mode: "tab",
  width: 4,
});

const clampIndex = (value: unknown, length: number): number | null => {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return null;
  }
  const truncated = Math.trunc(value);
  if (truncated < 0) {
    return 0;
  }
  if (truncated > length) {
    return length;
  }
  return truncated;
};

const isIndentChar = (char: string): boolean => char === " " || char === "\t";

const isBlankLine = (line: string): boolean => {
  for (const char of line) {
    if (!isIndentChar(char)) {
      return false;
    }
  }
  return true;
};

/** 非法值逐项回落默认（与设置解析规则一致：未知 mode → tab，宽度夹到 1–8）。 */
export function normalizeIndentOptions(
  options: Partial<IndentOptions> | null | undefined,
): IndentOptions {
  const mode: IndentMode = options?.mode === "spaces" ? "spaces" : "tab";
  const rawWidth = options?.width;
  const parsedWidth =
    typeof rawWidth === "number" && Number.isFinite(rawWidth)
      ? Math.trunc(rawWidth)
      : defaultIndentOptions.width;
  const width = Math.min(maxIndentWidth, Math.max(minIndentWidth, parsedWidth));
  return { mode, width };
}

/** 一级缩进的字面文本：制表符，或 `width` 个空格。 */
export function indentUnit(options: Partial<IndentOptions> | null | undefined): string {
  const normalized = normalizeIndentOptions(options);
  return normalized.mode === "tab" ? "\t" : " ".repeat(normalized.width);
}

/** 把视觉列 `column` 推进到下一个制表位（tab stop）。 */
export const nextTabStop = (column: number, width: number): number =>
  (Math.floor(column / width) + 1) * width;

/**
 * 行首空白（空格与制表符）展开后的视觉宽度。
 * 纯空白行返回它自身的宽度；没有缩进的行返回 0。
 */
export function indentColumnsOf(
  line: string,
  options: Partial<IndentOptions> | null | undefined,
): number {
  const { width } = normalizeIndentOptions(options);
  let column = 0;
  for (const char of line) {
    if (!isIndentChar(char)) {
      break;
    }
    column = char === "\t" ? nextTabStop(column, width) : column + 1;
  }
  return column;
};

type LineIndex = Readonly<{
  lines: string[];
  /** 每一行第一个字符在 source 中的偏移。 */
  starts: number[];
}>;

const indexLines = (source: string): LineIndex => {
  const lines = source.split("\n");
  const starts: number[] = [];
  let offset = 0;
  for (const line of lines) {
    starts.push(offset);
    offset += line.length + 1;
  }
  return { lines, starts };
};

const lineAt = (index: LineIndex, offset: number): number => {
  let low = 0;
  let high = index.starts.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (index.starts[middle] <= offset) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return low;
};

/** 选区覆盖的行范围（含首尾）。选区终点恰好落在下一行行首时不含该行。 */
const selectedLineRange = (
  index: LineIndex,
  from: number,
  to: number,
): { first: number; last: number } => {
  const first = lineAt(index, from);
  let last = lineAt(index, to);
  if (to > from && last > first && index.starts[last] === to) {
    last -= 1;
  }
  return { first, last };
};

/** 一行减少一级缩进：对齐到上一个缩进停靠点。没有可移除的缩进时返回 null。 */
const dedentLine = (
  line: string,
  width: number,
): { text: string; removed: number; indentEnd: number; kept: number } | null => {
  const columns: number[] = [];
  let column = 0;
  let indentEnd = 0;
  while (indentEnd < line.length && isIndentChar(line[indentEnd])) {
    column =
      line[indentEnd] === "\t" ? nextTabStop(column, width) : column + 1;
    columns.push(column);
    indentEnd += 1;
  }
  if (columns.length === 0) {
    return null;
  }
  const indentColumn = columns[columns.length - 1];
  const target =
    indentColumn % width === 0
      ? indentColumn - width
      : Math.floor(indentColumn / width) * width;
  let kept = 0;
  for (const columnAfter of columns) {
    if (columnAfter > target) {
      break;
    }
    kept += 1;
  }
  const removed = indentEnd - kept;
  if (removed <= 0) {
    return null;
  }
  return {
    text: `${line.slice(0, kept)}${line.slice(indentEnd)}`,
    removed,
    indentEnd,
    kept,
  };
};

const editIsValid = (source: string, edit: IndentEdit): boolean => {
  const resultLength = source.length - (edit.to - edit.from) + edit.insert.length;
  return (
    Number.isSafeInteger(edit.from) &&
    Number.isSafeInteger(edit.to) &&
    Number.isSafeInteger(edit.selectionFrom) &&
    Number.isSafeInteger(edit.selectionTo) &&
    edit.from >= 0 &&
    edit.from <= edit.to &&
    edit.to <= source.length &&
    typeof edit.insert === "string" &&
    edit.selectionFrom >= 0 &&
    edit.selectionFrom <= edit.selectionTo &&
    edit.selectionTo <= resultLength
  );
};

/**
 * `Tab`：
 * - 光标（无选区）：在光标处插入一级缩进，光标落到缩进之后；
 * - 单行选区：选区被一级缩进替换（与宿主原先的「插入制表符」一致）；
 * - 多行选区：选中的每一行行首加一级缩进（纯空白行除外，避免产生行尾空白），
 *   选区继续覆盖这些行。
 */
export function applyTab(
  source: string,
  selectionFrom: number,
  selectionTo: number,
  options: Partial<IndentOptions> | null | undefined,
): IndentEdit | null {
  if (typeof source !== "string") {
    return null;
  }
  const from = clampIndex(selectionFrom, source.length);
  const to = clampIndex(selectionTo, source.length);
  if (from === null || to === null) {
    return null;
  }
  const unit = indentUnit(options);
  const start = Math.min(from, to);
  const end = Math.max(from, to);
  const index = indexLines(source);
  const { first, last } = selectedLineRange(index, start, end);
  if (last > first) {
    const indented: string[] = [];
    for (let line = first; line <= last; line += 1) {
      const text = index.lines[line];
      indented.push(isBlankLine(text) ? text : `${unit}${text}`);
    }
    const insert = indented.join("\n");
    const editFrom = index.starts[first];
    const edit = {
      from: editFrom,
      to: index.starts[last] + index.lines[last].length,
      insert,
      selectionFrom: editFrom,
      selectionTo: editFrom + insert.length,
    };
    return editIsValid(source, edit) ? edit : null;
  }
  const edit = {
    from: start,
    to: end,
    insert: unit,
    selectionFrom: start + unit.length,
    selectionTo: start + unit.length,
  };
  return editIsValid(source, edit) ? edit : null;
}

/**
 * `Shift+Tab`：当前行或选中的每一行减少一级缩进，对齐到上一个缩进停靠点。
 * - 光标：光标随本行移除的缩进一起左移（最多到 0）；
 * - 单行选区：选区同步左移；
 * - 多行选区：选区继续覆盖这些行。
 * 没有任何一行可减少缩进时返回 null。
 */
export function applyShiftTab(
  source: string,
  selectionFrom: number,
  selectionTo: number,
  options: Partial<IndentOptions> | null | undefined,
): IndentEdit | null {
  if (typeof source !== "string") {
    return null;
  }
  const from = clampIndex(selectionFrom, source.length);
  const to = clampIndex(selectionTo, source.length);
  if (from === null || to === null) {
    return null;
  }
  const start = Math.min(from, to);
  const end = Math.max(from, to);
  const { width } = normalizeIndentOptions(options);
  const index = indexLines(source);
  const { first, last } = selectedLineRange(index, start, end);
  if (last > first) {
    const dedented: string[] = [];
    let changed = false;
    for (let line = first; line <= last; line += 1) {
      const result = dedentLine(index.lines[line], width);
      changed = changed || result !== null;
      dedented.push(result === null ? index.lines[line] : result.text);
    }
    if (!changed) {
      return null;
    }
    const insert = dedented.join("\n");
    const editFrom = index.starts[first];
    const edit = {
      from: editFrom,
      to: index.starts[last] + index.lines[last].length,
      insert,
      selectionFrom: editFrom,
      selectionTo: editFrom + insert.length,
    };
    return editIsValid(source, edit) ? edit : null;
  }
  const lineStart = index.starts[first];
  const result = dedentLine(index.lines[first], width);
  if (result === null) {
    return null;
  }
  const shift = (position: number): number => {
    const local = position - lineStart;
    if (local <= result.kept) {
      return position;
    }
    if (local >= result.indentEnd) {
      return position - result.removed;
    }
    return lineStart + result.kept;
  };
  const edit = {
    from: lineStart,
    to: lineStart + index.lines[first].length,
    insert: result.text,
    selectionFrom: shift(start),
    selectionTo: shift(end),
  };
  return editIsValid(source, edit) ? edit : null;
}
