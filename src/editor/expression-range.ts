import { tokenizeMathSource, type MathToken } from "./math-language.ts";

const rowBreak = (token: MathToken) => token.kind === "comment" ||
  /[\r\n]/.test(token.text) || ["\\", "&", "$"].includes(token.text);
const relation = /^(?:[=<>:,;]|=>|->|arrow|approx|equiv|in|lt|gt|le|ge|neq)$/;
const sign = /^[+−-]$/;
const largeOperator = /^(?:integral|sum|product|∫|∑|∏)$/;
const name = /^(?:function|identifier|symbol|keyword)$/;

// A factor is a base with all its attachments. Only an ordinary bracket group
// has an editable inner scope. Script groups always belong to their base.
type Factor = { start: number; end: number; open?: number; close?: number };

/** Return a half-open UTF-16 range in the original textarea source. */
export function expressionAt(source: string, offset: number) {
  const all = tokenizeMathSource(source, "typst");
  const hit = all.findIndex(t => t.from <= offset && offset < t.to);
  if (hit < 0 || rowBreak(all[hit]) || !all[hit].text.trim()) return null;

  // Stop even on a physical newline without a Typst line-break command.
  // A wrapped visual line, in contrast, is still part of this same row.
  let left = hit, right = hit + 1;
  while (left && !rowBreak(all[left - 1])) left--;
  while (right < all.length && !rowBreak(all[right])) right++;
  const tokens = all.slice(left, right).filter(t => t.text.trim());
  const index = tokens.indexOf(all[hit]);
  const text = (i: number) => tokens[i]?.text ?? "";
  const range = (start: number, end: number) => ({ from: tokens[start].from, to: tokens[end - 1].to });
  const pairs = new Map<number, number>();
  const stack: number[] = [];
  tokens.forEach((t, i) => {
    if (t.kind !== "bracket") return;
    if ("([{".includes(t.text)) stack.push(i);
    else {
      const open = stack.pop();
      if (open !== undefined && "([{".indexOf(text(open)) === ")]}".indexOf(t.text)) pairs.set(open, i);
    }
  });

  function atom(start: number): Factor {
    let end = start + 1;
    const named = name.test(tokens[start].kind);
    if (named) {
      while (text(end) === "." && tokens[end + 1] && name.test(tokens[end + 1].kind)
          && tokens[end - 1].to === tokens[end].from && tokens[end].to === tokens[end + 1].from) end += 2;
    }
    const open = named && text(end) === "(" && tokens[end - 1].to === tokens[end].from ? end : start;
    const close = pairs.get(open);
    return close === undefined ? { start, end } : { start, end: close + 1, open, close };
  }

  function factor(start: number): Factor {
    const base = atom(start);
    while (/^[_^]$/.test(text(base.end))) {
      const arg = tokens[base.end + 1];
      if (!arg || arg.kind === "operator" || (arg.kind === "bracket" && !pairs.has(base.end + 1))) break;
      base.end = atom(base.end + 1).end;
    }
    return base;
  }

  let begin = 0, limit = tokens.length;
  while (begin < limit) {
    const factors: Factor[] = [];
    for (let i = begin; i < limit;) {
      const item = factor(i);
      factors.push(item);
      i = item.end;
    }
    const at = factors.findIndex(f => index < f.end);
    const { start, end, open, close } = factors[at];
    const head = text(start);
    const next = factors[at + 1];
    if (largeOperator.test(head)) {
      // Bounds and parenthesized sums are already grouped, so only a
      // same-level binary sign or relation ends the operand.
      let stop = end;
      for (let j = at + 1; j < factors.length; j++) {
        const op = text(factors[j].start);
        if (relation.test(op) || (j > at + 1 && sign.test(op))) break;
        stop = factors[j].end;
      }
      return range(start, stop);
    }
    if (head === "dif" && next && !relation.test(text(next.start)) && !sign.test(text(next.start))) {
      return range(start, next.end);
    }
    if (open !== undefined && close !== undefined && open < index && index < close) {
      begin = open + 1;
      limit = close;
      continue;
    }
    if (tokens[start].kind === "bracket" && open === undefined) return null;
    if (name.test(tokens[start].kind) && text(end) === "(" && !pairs.has(end)) return null;
    if (head === "/" && at > 0 && next) return range(factors[at - 1].start, next.end);
    if (tokens[start].kind === "operator") {
      if (/^[,;_^]$/.test(head)) return null;
      let l = at, r = at;
      while (l > 0 && !relation.test(text(factors[l - 1].start))) l--;
      while (r + 1 < factors.length && !relation.test(text(factors[r + 1].start))) r++;
      return range(factors[l].start, factors[r].end);
    }
    return range(start, end);
  }
  return null;
}
