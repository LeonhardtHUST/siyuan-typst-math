import { checkMath, protectedSpan, type MathIssue } from "../../editor/correction.ts";
import { classifyTypstIdentifier, lookupMathHelp } from "../../editor/math-language.ts";
import { operators } from "../../editor/typst-terms.ts";
import { currentLocale } from "../../i18n/index.ts";
import { resolveEditorTypstDraft } from "../formula-editor/preview-source.ts";
import { digest } from "./arguments.ts";

type Engine = "typst" | "katex";
export type SyntaxReport = {
  status: "clean" | "warning" | "error" | "unchecked";
  method: "typst-math" | "katex-structure" | "raw-structure" | "none";
  issues: MathIssue[];
  capped: boolean;
  cached: boolean;
  reason?: string;
};

// In math mode a bare letter can take an adjacent argument into its script.
// Numbers and grouped scripts behave differently. Leave named calls alone.
function scriptWarnings(source: string): MathIssue[] {
  const draft = resolveEditorTypstDraft(source, "typst");
  if (!draft || draft.raw) return [];
  const { content, offset } = draft;
  const issues: MathIssue[] = [];
  const name = /[\p{L}]+/uy;
  for (let i = 0; i < content.length && issues.length < 20;) {
    const span = protectedSpan(content, i);
    if (span) { i = span.end; continue; }
    const op = content[i++];
    if (op !== "^" && op !== "_") continue;
    let end: number;
    if (content[i] === '"') {
      const quoted = protectedSpan(content, i);
      if (!quoted || quoted.open) continue;
      end = quoted.end;
    } else {
      name.lastIndex = i;
      const token = name.exec(content)?.[0];
      if (!token) continue;
      const namedSymbol = classifyTypstIdentifier(token) === "symbol" &&
        !Object.prototype.hasOwnProperty.call(operators, token);
      if (!namedSymbol && Array.from(token).length !== 1) continue;
      end = name.lastIndex;
    }
    if (!"([{".includes(content[end])) continue;
    const start = end + offset;
    const script = op === "_" ? "下标" : "上标";
    issues.push({ start, end: start, severity: "warning", fix: " ",
      message: `括号可能被排进${script}。若括号属于主式，在它前面插入空格。若整个调用属于${script}，保留原样。` });
  }
  return issues;
}

// Two-letter products are ambiguous with preset names. Suggest, never rewrite.
// Skip code, fields, calls, longer identifiers and explicit local bindings.
function productWarnings(content: string, offset: number) {
  const issues: MathIssue[] = [];
  const bound = new Set<string>();
  const word = /[\p{L}\p{N}]+/uy;
  const binding = /#let\s+([A-Za-z]{2})\b/y;
  for (let i = 0; i < content.length && issues.length < 20;) {
    const span = protectedSpan(content, i);
    if (span) {
      binding.lastIndex = i;
      const name = binding.exec(content)?.[1];
      if (name) bound.add(name);
      i = span.end;
      continue;
    }
    word.lastIndex = i;
    const name = word.exec(content)?.[0];
    if (!name) { i++; continue; }
    const from = i;
    i = word.lastIndex;
    if (!/^[a-zA-Z]{2}$/.test(name) || content[from - 1] === "." || content[i] === "." ||
        content[i] === "(" || bound.has(name) || classifyTypstIdentifier(name) !== "identifier" ||
        lookupMathHelp(name, "en_US")) continue;
    const fix = name[0] + " " + name[1];
    issues.push({ start: offset + from, end: offset + i, severity: "warning", fix,
      message: `Typst 会将 ${name} 读作一个名字。若表示乘积，写 ${fix} 或 ${name[0]} dot ${name[1]}。已定义的名字请保留。` });
  }
  return issues;
}

// KaTeX braces group arguments. Ordinary parentheses may be deliberately
// unmatched. A TeX control symbol consumes the following character, even %.
function texIssues(source: string) {
  const stack: number[] = [];
  const issues: MathIssue[] = [];
  for (let i = 0; i < source.length && issues.length < 100; i++) {
    const c = source[i];
    if (c === "%") {
      while (i < source.length && !/[\r\n]/.test(source[i])) i++;
    } else if (c === "\\") {
      if (source.startsWith("\\verb", i) && !/[A-Za-z]/.test(source[i + 5] ?? "")) {
        const start = i + (source[i + 5] === "*" ? 6 : 5);
        const end = source.indexOf(source[start], start + 1);
        if (end >= 0) { i = end; continue; }
      }
      if (++i === source.length) issues.push({ start: i - 1, end: i, severity: "error", message: "反斜杠后缺少命令。" });
    } else if (c === "{") stack.push(i);
    else if (c === "}" && stack.pop() === undefined)
      issues.push({ start: i, end: i + 1, severity: "error", message: "多余的右花括号。", fix: "" });
    else if ((c === "^" || c === "_") && /^\s*(?:$|[}^_])/.test(source.slice(i + 1)))
      issues.push({ start: i, end: i + 1, severity: "error", message: "上下标缺少表达式。" });
  }
  for (const start of stack.slice(0, 100 - issues.length))
    issues.push({ start, end: start + 1, severity: "error", message: "缺少右花括号 }。" });
  return issues;
}

export function unchecked(reason: string): SyntaxReport {
  return { status: "unchecked", method: "none", issues: [], capped: false, cached: false, reason };
}

function analyze(source: string, engine: Engine): SyntaxReport {
  const draft = resolveEditorTypstDraft(source, engine);
  const method = engine === "katex" ? "katex-structure" : draft?.raw ? "raw-structure" : "typst-math";
  let issues: MathIssue[];
  let capped = false;
  if (!source.trim() || (draft && !draft.content.trim())) {
    issues = [{ start: 0, end: source.length, severity: "error", message: "公式内容为空。" }];
  } else if (engine === "katex") {
    issues = texIssues(source);
  } else if (!draft) {
    issues = [{ start: source.length, end: source.length, severity: "error", fix: "}", message: "Typst 包装缺少右花括号。" }];
  } else if (draft.raw) {
    // Markup is not math. Only the outer wrapper has been checked here.
    return { ...unchecked("needs-compiler"), method };
  } else {
    const { content, offset } = draft;
    issues = checkMath(content).map(({ start, end, fix, ...issue }) =>
      ({ ...issue, start: start + offset, end: end + offset, ...(fix !== undefined && fix.length <= 128 ? { fix } : {}) }));
    const scripts = scriptWarnings(source);
    const products = productWarnings(content, offset);
    capped = scripts.length === 20 || products.length === 20;
    issues.push(...scripts, ...products);
  }
  // Keep a blocking error visible even when the short response is capped.
  const rank = { error: 0, warning: 1, info: 2 };
  issues.sort((a, b) => rank[a.severity] - rank[b.severity] || a.start - b.start);
  const status = issues.some(issue => issue.severity === "error") ? "error" : issues.length ? "warning" : "clean";
  return { status, method, issues: issues.slice(0, 100), capped: capped || issues.length >= 100, cached: false };
}

// Session-local LRU. Never persist source, revisions, or diagnostics. After
// digest resolves, lookup and computation are synchronous even for concurrent calls.
export function createSyntaxChecker(capacity = 96) {
  const cache = new Map<string, SyntaxReport>();
  return async (source: string, engine: Engine, limit = 5): Promise<SyntaxReport> => {
    if (source.length > 65536) return unchecked("over-budget");
    const key = await digest([engine, currentLocale(), source]);
    const hit = cache.get(key);
    const report = hit ?? analyze(source, engine);
    cache.delete(key);
    cache.set(key, report);
    if (cache.size > capacity) cache.delete(cache.keys().next().value!);
    return { ...report, cached: !!hit, capped: report.capped || report.issues.length > limit,
      issues: report.issues.slice(0, limit).map(issue => ({ ...issue })) };
  };
}
