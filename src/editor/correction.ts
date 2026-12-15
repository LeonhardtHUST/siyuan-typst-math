import { currentLocale } from "../i18n/index.ts";
import { mathScanBudget } from "./math-language.ts";
import { planSelectionWrap } from "./selection-wrapping.ts";

type Span = { end: number; open?: boolean; missing?: string };
const closing = new Map([["(", ")"], ["[", "]"], ["{", "}"]]);

/** End offsets are UTF-16 offsets, as in textarea.selectionStart. */
function literal(source: string, start: number): Span | undefined {
  const ch = source[start];
  let i = start + 1;
  if (ch === '"') {
    while (i < source.length) {
      if (source[i] === "\\") i += 2;
      else if (source[i++] === '"') return { end: i };
    }
    return { end: source.length, open: true, missing: '"' };
  }
  if (ch === "`") {
    while (source[i] === "`") i++;
    if (i - start === 2) return { end: i };
    const end = source.indexOf(source.slice(start, i), i);
    return end < 0 ? { end: source.length, open: true } : { end: end + i - start };
  }
  if (ch === "/" && source[i] === "/") {
    while (i < source.length && !/[\r\n]/.test(source[i])) i++;
    return { end: i, open: true };
  }
  if (ch === "/" && source[i] === "*") {
    let depth = 1;
    i++;
    while (i < source.length) {
      if (source.startsWith("/*", i)) { depth++; i += 2; }
      else if (source.startsWith("*/", i)) {
        i += 2;
        if (--depth === 0) return { end: i };
      } else i++;
    }
    return { end: i, open: true, missing: "*/" };
  }
  if (ch === "\\" && !/\s/.test(source[i] ?? "")) {
    if (i === source.length) return { end: i, open: true };
    return { end: i + (source.codePointAt(i)! > 0xffff ? 2 : 1) };
  }
}

/** Treat code calls and their trailing content blocks as opaque. A markup
 * paragraph may contain unmatched parentheses, so only count [] inside it. */
export function protectedSpan(source: string, start: number): Span | undefined {
  const simple = literal(source, start);
  if (simple) return simple;
  if (source[start] !== "#" && !source.startsWith("text[", start) && !source.startsWith("text(", start)) return;
  let i = start + 1;
  while (i < source.length && /[\p{L}\p{N}_.-]/u.test(source[i])) i++;
  while (closing.has(source[i])) {
    const stack = [closing.get(source[i++])!];
    while (i < source.length && stack.length) {
      const top = stack[stack.length - 1];
      if (top === "]" && source[i] === "#") {
        i++;
        while (i < source.length && /[\p{L}\p{N}_.-]/u.test(source[i])) i++;
        if (closing.has(source[i])) stack.push(closing.get(source[i++])!);
        continue;
      }
      const span = top === "]" && source[i] === '"' ? undefined : literal(source, i);
      if (span) { i = span.end; continue; }
      const ch = source[i++];
      if (ch === top) stack.pop();
      else if (closing.has(ch) && (top !== "]" || ch === "[")) stack.push(closing.get(ch)!);
    }
    if (stack.length) return { end: i, open: true };
  }
  return { end: i };
}

/** Is the insertion point inside text, a comment, an escape, or embedded code? */
export function isMathText(source: string, position: number): boolean {
  if (source.length > mathScanBudget) return true;
  for (let i = 0; i < position && i < source.length;) {
    const span = protectedSpan(source, i);
    if (!span) { i++; continue; }
    if (position < span.end || (position === span.end && span.open)) return true;
    i = span.end;
  }
  return false;
}

const punctuation = new Map([
  ["。", "."], ["、", ","], ["【", "["], ["】", "]"], ["￥", "$"],
  ["《", "<"], ["》", ">"],
  ["“", '"'], ["”", '"'], ["‘", "'"], ["’", "'"], ["　", " "],
]);
const widePairs = new Map([
  ["（", "）"], ["【", "】"], ["［", "］"], ["｛", "｝"], ["＜", "＞"],
  ["“", "”"], ["”", "”"], ["＂", "＂"], ["｜", "｜"], ["《", "》"],
]);

function halfWidth(ch: string): string | undefined {
  if (ch.length !== 1) return;
  if (/[！-／：-＠［-｀｛-～]/.test(ch)) return String.fromCharCode(ch.charCodeAt(0) - 0xfee0);
  return punctuation.get(ch);
}

type Snapshot = {
  value: string;
  start: number;
  end: number;
  direction: HTMLTextAreaElement["selectionDirection"];
};
type Edit = { from: number; to: number; text: string; wrapped: boolean };
type Repeat = { after: Snapshot; original: string; revert: Edit };

const snapshot = (box: HTMLTextAreaElement): Snapshot => ({
  value: box.value, start: box.selectionStart, end: box.selectionEnd, direction: box.selectionDirection,
});

function plan(before: Snapshot, data: string, previous?: Repeat): Edit | undefined {
  const key = halfWidth(data);
  if (!key) return;
  const { start, end, value, direction } = before;
  if (previous && previous.original === data && previous.after.value === value
    && previous.after.start === start && previous.after.end === end) return previous.revert;
  if (isMathText(value, start) || (start !== end && isMathText(value, end))) return;
  const wrap = planSelectionWrap({
    value, selectionStart: start, selectionEnd: end, selectionDirection: direction, key,
  });
  return { from: start, to: end, text: wrap?.text ?? key, wrapped: !!wrap };
}

/** Prefer a native undoable insertion. Non-cancellable IME commits can only
 * be replaced after checking that nothing except that selection changed. */
export function installCorrection(
  box: HTMLTextAreaElement,
  read: () => { autoCorrect: boolean; repeatUndo: boolean },
): () => void {
  let previous: Repeat | undefined;
  let composition: Snapshot | undefined;
  let pending: Snapshot | undefined;
  let applying = false;
  const enabled = () => !box.readOnly && !box.disabled && box.isConnected !== false && read().autoCorrect;
  function apply(before: Snapshot, data: string, event?: InputEvent) {
    const last = previous;
    previous = undefined;
    if (!enabled() || !data) return;
    const edit = plan(before, data, read().repeatUndo ? last : undefined);
    if (!edit) return;
    const { value, start, end, direction } = before;
    const { from, to, text, wrapped } = edit;
    const original = box.value;
    const committed = !event;
    if (committed && original !== value.slice(0, start) + data + value.slice(end)) return;
    const expected = value.slice(0, from) + text + value.slice(to);
    applying = true;
    try {
      event?.preventDefault();
      const doc = box.ownerDocument;
      const replaceTo = committed ? to - (end - start) + data.length : to;
      if (!committed && doc.activeElement === box && typeof doc.execCommand === "function") {
        box.setSelectionRange(from, replaceTo);
        try { doc.execCommand("insertText", false, text); } catch { /* use setRangeText below */ }
      }
      const manual = box.value === original && expected !== original;
      if (manual) box.setRangeText(text, from, replaceTo, "end");
      if (box.value !== expected) return;
      const caret = from + text.length;
      box.setSelectionRange(wrapped ? from + 1 : caret, wrapped ? caret - 1 : caret, direction);
      if (edit !== last?.revert && read().repeatUndo) {
        const wide = wrapped ? data + value.slice(start, end) + (widePairs.get(data) ?? data) : data;
        previous = { after: snapshot(box), original: data, revert: { from, to: caret, text: wide, wrapped } };
      }
      if (manual && (!committed || composition)) {
        const EventCtor = doc.defaultView?.Event ?? Event;
        box.dispatchEvent(new EventCtor("input", { bubbles: true }));
      }
    } finally {
      applying = false;
    }
  }
  const beforeInput = (event: InputEvent) => {
    if (applying || composition || event.isComposing) return;
    pending = undefined;
    if (event.defaultPrevented || event.inputType !== "insertText" || !event.data || !enabled()) {
      previous = undefined;
      return;
    }
    if (event.cancelable) apply(snapshot(box), event.data, event);
    else pending = snapshot(box);
  };
  const input = (event: InputEvent) => {
    if (applying || composition || event.isComposing) return;
    const before = pending;
    pending = undefined;
    if (before && event.inputType === "insertText") apply(before, event.data ?? "");
    else if (previous?.after.value !== box.value) previous = undefined; // Chromium may queue execCommand input after beforeinput.
  };
  const begin = () => { composition = snapshot(box); pending = undefined; };
  const finish = (event: CompositionEvent) => {
    const before = composition;
    try { if (before) apply(before, event.data); }
    finally { composition = undefined; }
  };
  const reset = () => { composition = pending = previous = undefined; };
  const clearRepeat = () => { previous = undefined; };
  box.addEventListener("beforeinput", beforeInput, { capture: true });
  box.addEventListener("input", input as EventListener, { capture: true });
  box.addEventListener("compositionstart", begin, { capture: true });
  box.addEventListener("compositionend", finish, { capture: true });
  box.addEventListener("blur", reset);
  box.addEventListener("pointerdown", clearRepeat);
  return () => {
    box.removeEventListener("beforeinput", beforeInput, { capture: true });
    box.removeEventListener("input", input as EventListener, { capture: true });
    box.removeEventListener("compositionstart", begin, { capture: true });
    box.removeEventListener("compositionend", finish, { capture: true });
    box.removeEventListener("blur", reset);
    box.removeEventListener("pointerdown", clearRepeat);
    reset();
  };
}

export type MathIssue = {
  start: number;
  end: number;
  severity: "info" | "warning" | "error";
  message: string;
  fix?: string;
};

const texNames = new Map([
  ["infty", "infinity"], ["times", "times"], ["cdot", "dot"], ["leq", "<="],
  ["geq", ">="], ["neq", "!="], ["sum", "sum"], ["int", "integral"],
  ...("alpha beta gamma delta epsilon theta lambda pi sigma omega".split(" ").map(
    name => [name, name] as const,
  )),
]);

/** Fast local checks only. The compiler remains authoritative, especially
 * for variable names, user functions and deliberate asymmetric intervals. */
export function checkMath(source: string): MathIssue[] {
  const issues: MathIssue[] = [];
  if (source.length > mathScanBudget) return issues;
  const zh = currentLocale() === "zh_CN";
  const stack: number[] = [];
  const command = /\\([a-zA-Z]+)\b/y;
  for (let i = 0; i < source.length && issues.length < 100;) {
    const ch = source[i];
    const span = protectedSpan(source, i);
    if (span) {
      if (span.missing) {
        issues.push({ start: i, end: span.end, severity: "error",
          message: zh ? `末尾缺少 ${span.missing}` : `Missing ${span.missing} at the end`,
          fix: source.slice(i, span.end) + span.missing });
      } else if (ch === "\\") {
        command.lastIndex = i;
        const match = command.exec(source);
        const name = match && texNames.get(match[1]);
        if (name) {
          const fix = i > 0 && /[\p{L}\d]/u.test(source[i - 1]) ? " " + name : name;
          issues.push({ start: i, end: command.lastIndex, severity: "warning", fix,
            message: zh ? `Typst 中用 ${name} 表示 ${match[0]}` : `Use ${name} for ${match[0]} in Typst` });
        }
      }
      i = span.end;
      continue;
    }
    const half = halfWidth(ch);
    if (half) {
      issues.push({ start: i, end: i + 1, severity: "info", fix: half,
        message: zh ? `这里是全角字符「${ch}」，可换成「${half}」` : `Full-width “${ch}”. Replace with “${half}”?` });
    } else if (closing.has(ch)) stack.push(i);
    else if (")]}".includes(ch)) {
      const start = stack.pop();
      const expected = start === undefined ? undefined : closing.get(source[start]);
      if (expected !== ch) {
        const interval = expected && expected !== "}" && ch !== "}";
        const note = interval
          ? (zh ? "若这里表示区间，可以保留原样。" : " Keep as is for an interval.")
          : "";
        issues.push({ start: i, end: i + 1, severity: interval ? "warning" : "error",
          message: expected
            ? (zh ? `与 ${source[start!]} 配对的是 ${expected}。` : `Expected ${expected} to match ${source[start!]}.`) + note
            : (zh ? `找不到与 ${ch} 配对的左括号` : `No opening bracket for ${ch}`),
          fix: expected ?? "" });
      }
    } else if ("^_/".includes(ch) && /^\s*(?:$|[,;)}\]])/.test(source.slice(i + 1))) {
      issues.push({ start: i, end: i + 1, severity: "error", fix: "",
        message: zh ? `${ch} 后缺少表达式。可以补写，或删除 ${ch}。`
          : `Add an expression after ${ch} or remove ${ch}.` });
    }
    i++;
  }
  for (const start of stack) {
    if (issues.length >= 100) break;
    const close = closing.get(source[start])!;
    issues.push({ start, end: start + 1, severity: "error",
      message: zh ? `缺少右括号 ${close}` : `Missing closing bracket ${close}` });
  }
  return issues.sort((a, b) => a.start - b.start);
}

/** Only edit horizontal whitespace. Keep shorthand operators, escaped
 * delimiters, call syntax, alignment points and named arguments intact. */
export function beautifyMath(source: string, options: { spaces: boolean; lines: boolean }): string {
  if (source.length > mathScanBudget || (!options.lines && !options.spaces)) return source;
  const lineBreak = source.includes("\r\n") ? "\r\n" : "\n";
  const operator = /[+\-=<>!:~*|.]+/y;
  const binary = /^(?:[+=<>-]|!=|<=|>=|:=|==|=>|->|<-|<->|<=>)$/;
  let result = "";
  let last = 0;
  for (let i = 0; i < source.length;) {
    const span = protectedSpan(source, i);
    if (span) { i = span.end; continue; }
    const ch = source[i];
    if (options.lines && ch === "\\" && /[ \t]/.test(source[i + 1])) {
      let end = i + 1;
      while (end < source.length && /[ \t]/.test(source[end])) end++;
      if (end < source.length && !/[\r\n]/.test(source[end])) {
        result += source.slice(last, i + 1) + lineBreak;
        last = end;
      }
      i = end;
      continue;
    }
    if (!options.spaces) { i++; continue; }
    const separator = ch === "," || ch === ";";
    operator.lastIndex = i;
    const op = separator ? ch : operator.exec(source)?.[0];
    if (!op) { i++; continue; }
    const after = i + op.length;
    let left = i;
    let right = after;
    while (left > last && /[ \t]/.test(source[left - 1])) left--;
    while (right < source.length && /[ \t]/.test(source[right])) right++;
    const exponent = (op === "+" || op === "-") && /\d/.test(source[i - 2])
      && /[eE]/.test(source[i - 1]) && /\d/.test(source[after]);
    if (source[left - 1] === "\\" || exponent) {
      i = after;
      continue;
    }
    if (!separator && (!binary.test(op) || left <= last ||
      /[\s(\[{,;^_+\-=/\\]/.test(source[left - 1]))) {
      i = after;
      continue;
    }
    if (right < source.length && !/[\r\n)\]};,]/.test(source[right])) {
      result += source.slice(last, left) + (separator || source[left - 1] === "&" ? "" : " ") + op + " ";
      last = right;
    }
    i = right;
  }
  return result + source.slice(last);
}
