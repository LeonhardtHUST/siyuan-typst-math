import { tokenizeMathSource, type MathDialect } from "../../editor/math-language.ts";
import { indentUnit, type IndentEdit, type IndentOptions } from "./indent-policy.ts";

const closing = new Map([["(", ")"], ["[", "]"], ["{", "}"]]);

/** 保留光标左侧的行首缩进，遇到左括号多缩进一级。普通换行交回原有处理。 */
export function planIndentedNewline(
  source: string,
  from: number,
  to: number,
  options: Partial<IndentOptions>,
  dialect: MathDialect,
): IndentEdit | null {
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) ||
      from <= 0 || from > to || to > source.length) return null;

  const lineStart = source.lastIndexOf("\n", from - 1) + 1;
  const before = source.slice(lineStart, from);
  const base = /^[ \t]*/.exec(before)![0];
  const trimmed = before.trimEnd();
  const close = closing.get(trimmed.at(-1) ?? "");
  // 仅在可能需要加深缩进时检查语法，跳过注释、字符串和转义括号。
  const opens = close !== undefined && trimmed.at(-2) !== "\\" &&
    tokenizeMathSource(source.slice(0, lineStart + trimmed.length), dialect).at(-1)?.kind === "bracket";
  if (!opens && !base) return null;

  const inner = "\n" + base + (opens ? indentUnit(options) : "");
  const caret = from + inner.length;
  // 在空括号中换行时，右括号另起一行，与原行对齐。
  const insert = opens && source[to] === close ? inner + "\n" + base : inner;
  return { from, to, insert, selectionFrom: caret, selectionTo: caret };
}
