/**
 * E2-03 的括号匹配与跳转：给定光标位置，找出与之配对的括号；以及用括号包裹选区。
 *
 * 规则与 `syntax.ts` 的校验保持一致：字符串（"…"）与注释（// … 与 /\* … \*\/）里的括号不参与匹配，
 * 否则 `"("` 这种输入会把配对算错。
 */

const pairs: Readonly<Record<string, string>> = { "(": ")", "[": "]", "{": "}" };
const closers: Readonly<Record<string, string>> = { ")": "(", "]": "[", "}": "{" };

export type BracketPair = {
  /** 起点（较左的那个括号）偏移。 */
  readonly from: number;
  /** 终点（较右的那个括号）偏移）。 */
  readonly to: number;
  /** 是否在光标处找到了配对（false 表示未配对/不合法）。 */
  readonly matched: boolean;
};

/** 把字符串与注释区间算出来，供匹配时跳过。 */
const ignoredRanges = (source: string): readonly (readonly [number, number])[] => {
  const ranges: (readonly [number, number])[] = [];
  let index = 0;
  while (index < source.length) {
    const char = source[index];
    const next = source[index + 1];
    if (char === "\\" && next && /[()[\]{}"\\]/.test(next)) {
      ranges.push([index, index + 2]);
      index += 2;
      continue;
    }
    if (char === '"') {
      const start = index;
      index += 1;
      while (index < source.length) {
        if (source[index] === "\\") {
          index += 2;
          continue;
        }
        if (source[index] === '"') {
          index += 1;
          break;
        }
        index += 1;
      }
      ranges.push([start, index]);
      continue;
    }
    if (char === "/" && next === "/") {
      const start = index;
      while (index < source.length && source[index] !== "\n") index += 1;
      ranges.push([start, index]);
      continue;
    }
    if (char === "/" && next === "*") {
      const start = index;
      index += 2;
      let depth = 1;
      while (index < source.length && depth > 0) {
        if (source.startsWith("/*", index)) { depth += 1; index += 2; }
        else if (source.startsWith("*/", index)) { depth -= 1; index += 2; }
        else index += 1;
      }
      ranges.push([start, index]);
      continue;
    }
    index += 1;
  }
  return ranges;
};


/**
 * 找配对括号。
 * `caret` 可以紧跟在括号之后（如 `foo(|`）或紧贴在括号之前（如 `foo|)`）；
 * 找不到时返回 `{ from: caret, to: caret, matched: false }`。
 */
export const findMatchingBracket = (source: string, caret: number): BracketPair => {
  const unmatched: BracketPair = { from: caret, to: caret, matched: false };
  if (typeof source !== "string" || source.length === 0) return unmatched;
  if (!Number.isSafeInteger(caret) || caret < 0 || caret > source.length) return unmatched;
  const ranges = ignoredRanges(source);
  // Prefer the bracket immediately before the caret.
  const position = [caret - 1, caret].find((offset) =>
    offset >= 0 && offset < source.length &&
    (pairs[source[offset]] !== undefined || closers[source[offset]] !== undefined) &&
    !ranges.some(([from, to]) => offset >= from && offset < to));
  if (position === undefined) return unmatched;

  // Process all bracket kinds together. Matching only one kind would accept
  // crossed delimiters such as `([)]` and jump to a syntactically wrong range.
  const stack: number[] = [];
  let rangeIndex = 0;
  for (let index = 0; index < source.length; index += 1) {
    const ignored = ranges[rangeIndex];
    if (ignored !== undefined && index === ignored[0]) {
      index = ignored[1] - 1;
      rangeIndex += 1;
      continue;
    }
    const char = source[index];
    if (pairs[char] !== undefined) stack.push(index);
    else if (closers[char] !== undefined) {
      const from = stack.pop();
      if (from === undefined || source[from] !== closers[char]) {
        if (index === position || from === position || stack.includes(position)) return unmatched;
        stack.length = 0;
      } else if (from === position || index === position) {
        return { from, to: index, matched: true };
      }
    }
  }
  return unmatched;
};

export type WrapResult = {
  readonly text: string;
  /** 包裹后应选中的区间（原选区内容）。 */
  readonly selectionFrom: number;
  readonly selectionTo: number;
};

/** 用括号包裹选区；选区非法时返回 null（调用方保持原文）。 */
export const wrapSelection = (
  source: string,
  from: number,
  to: number,
  open: string,
  close: string,
): WrapResult | null => {
  if (typeof source !== "string") return null;
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to)) return null;
  if (from < 0 || to < from || to > source.length) return null;
  if (open.length === 0 || close.length === 0) return null;
  const text = `${source.slice(0, from)}${open}${source.slice(from, to)}${close}${source.slice(to)}`;
  return { text, selectionFrom: from + open.length, selectionTo: to + open.length };
};
