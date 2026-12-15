import { lookupMathHelp, mathScanBudget, tokenizeMathSource, type MathToken } from "./math-language.ts";
import { resolveEditorTypstDraft } from "../features/formula-editor/preview-source.ts";
import type { FormulaLocator } from "../features/formula-index/index.ts";

export type Keyword = { name: string; from: number; to: number };
export type Location = Pick<FormulaLocator, "blockId" | "slot" | "source"> & { engine?: "typst" | "katex" };
type Position = Pick<Location, "blockId" | "slot"> & Pick<Keyword, "from" | "to"> & { line: number; column: number };
type Kind = "function" | "variable" | "parameter";
type Role = "definition" | "call" | "reference";
export type Occurrence = Keyword & Location & Position & {
  ordinal: number; role: Role; kind: Kind; definition?: Position;
};

type Token = { -readonly [K in keyof MathToken]: MathToken[K] } & { line: number; column: number; name?: string };
type Binding = { position: Position; kind: Kind };
type Declaration = { kind: Kind; scopeEnd?: number };
type Word = Keyword & Pick<Occurrence, "role" | "kind" | "line" | "column"> & { scopeEnd?: number };
const reserved = /^(let|set|show|import|include|if|else|for|in|while|return|break|continue|context|true|false|none|auto)$/;

// Skip literals but keep their boundaries so that e.g. f("x") = 1 isn't
// mistaken for a function declaration. Positions refer to the wrapped draft.
function lex(content: string, offset: number) {
  const tokens: Token[] = [];
  let line = 1, start = 0, cursor = 0, skip = 0;
  for (const token of tokenizeMathSource(content, "typst")) {
    if (token.from < skip || token.kind === "comment" || !token.text.trim()) continue;
    if (token.text.includes("`") && token.kind !== "string") {
      const open = token.from + token.text.indexOf("`");
      let end = open + 1;
      while (content[end] === "`") end++;
      const close = content.indexOf(content.slice(open, end), end);
      skip = close < 0 ? content.length : close + end - open;
    }
    while (cursor < token.from) {
      const c = content[cursor++];
      if (c === "\r" || c === "\n") {
        if (c === "\r" && content[cursor] === "\n") cursor++;
        line++;
        start = cursor;
      }
    }
    const word: Token = { ...token, text:token.text.trim(), line, column: token.from - start + 1 + (line === 1 ? offset : 0) };
    if (token.kind === "identifier" || token.kind === "command") {
      const name = token.text.replace(/^#/, "");
      if (content[token.from - 1] !== "\\" && content[token.from - 1] !== "." &&
          !reserved.test(name) && !lookupMathHelp(name, "en_US")) word.name = name;
    }
    // A simple attached subscript distinguishes e.g. g_T(f) from g_S(f).
    const base = tokens[tokens.length - 2], separator = tokens[tokens.length - 1];
    const join = separator?.text === "_" || (separator?.text === "-" &&
      (base?.kind === "command" || ["let", "#let"].includes(tokens[tokens.length - 3]?.text)));
    if (base?.name && join && base.to === separator.from && separator.to === word.from &&
        (word.kind === "identifier" || word.kind === "number" || word.kind === "symbol")) {
      base.to = word.to;
      tokens.pop();
    } else tokens.push(word);
  }
  for (const token of tokens) {
    if (!token.name || token.text.length === token.to - token.from) continue;
    token.text = content.slice(token.from, token.to);
    token.name = token.text.replace(/^#/, "");
  }
  return tokens;
}

// Math is notation, not a shared Typst runtime. Only recognize a standalone
// left-hand side or explicit let, never the last term of a sum or a comparison.
function declarations(tokens: Token[], raw: boolean) {
  const definitions = new Map<number, Declaration>();
  const closes = new Map<number, number>();
  const stack: number[] = [];
  const braces: number[] = [];
  const text = (i: number) => tokens[i]?.text;
  let math = !raw, codeLine = -1, callEnd = -1;
  for (let i = 0; i < tokens.length; i++) {
    if (text(i) === "(" || text(i) === "{") stack.push(i);
    if (text(i) === ")" || text(i) === "}") {
      const open = stack.pop();
      if (open !== undefined && (text(open) === "(") === (text(i) === ")")) closes.set(open, i);
    }
  }
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.text === "{") braces.push(i);
    if (token.text === "}") braces.pop();
    if (token.text === "$" && raw) math = !math;
    if (token.text === "#let") codeLine = token.line;
    if (token.text === ";" && !braces.length) codeLine = -1;
    if (token.kind === "command" && text(i + 1) === "(") callEnd = Math.max(callEnd, closes.get(i + 1) ?? -1);
    if (!token.name) continue;
    const letBinding = text(i - 1) === "#let" || text(i - 1) === "let";
    if (!math && !braces.length && i > callEnd && codeLine !== token.line && token.kind !== "command" && !letBinding) {
      token.name = undefined;
      continue;
    }
    const before = text(i - 1) === "&" ? i - 2 : i - 1;
    if (!letBinding && before >= 0 && tokens[before].line === token.line &&
        ![";", "\\", "$"].includes(text(before))) continue;
    let open = text(i + 1) === "(" ? i + 1 : -1;
    let eq = open < 0 ? i + 1 : (closes.get(open) ?? -2) + 1;
    if (text(eq) === "&") eq++;
    if (text(eq) === ":") eq++;
    if (text(eq) === "&") eq++;
    if (!["=", "≔", "≜"].includes(text(eq)) || ["=", ">"].includes(text(eq + 1))) continue;
    let body = eq + 1;
    const params: number[] = [];
    if (letBinding && open < 0 && tokens[body]?.name && text(body + 1) === "=" && text(body + 2) === ">") {
      params.push(body);
      body += 3;
    } else if (letBinding && open < 0 && text(body) === "(") {
      const close = closes.get(body);
      if (close !== undefined && text(close + 1) === "=" && text(close + 2) === ">") {
        open = body;
        body = close + 3;
      }
    }
    if (open >= 0) {
      const close = closes.get(open)!;
      for (let j = open + 1; j < close; j++) {
        if (tokens[j].name && (j === open + 1 || text(j - 1) === ",")) params.push(j);
        else if (!letBinding && text(j) !== ",") { params.length = 0; break; }
      }
      if (close > open + 1 && !params.length && !letBinding) continue;
    }
    const scopeEnd = braces.length ? closes.get(braces[braces.length - 1]) ?? tokens.length : undefined;
    definitions.set(i, { kind: open >= 0 || params.length ? "function" : "variable", scopeEnd });
    if (!params.length) continue;
    let end = body;
    while (end < (scopeEnd ?? tokens.length) && ![";", "\\", "#let"].includes(text(end))) {
      if (end > body && tokens[end].line !== tokens[end - 1].line &&
          (letBinding || !["+", "-", "*", "/", "="].includes(text(end - 1)))) break;
      end = (closes.get(end) ?? end) + 1;
    }
    for (const param of params) definitions.set(param, {kind:"parameter", scopeEnd:end});
  }
  return definitions;
}

function scan(source: string): Word[] {
  const parsed = resolveEditorTypstDraft(source, "typst");
  if (!parsed) return [];
  const {content, offset, raw} = parsed;
  const tokens = lex(content, offset);
  const definitions = declarations(tokens, raw);
  const words: Word[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const {name, from, to, line, column} = tokens[i];
    if (!name) continue;
    const definition = definitions.get(i);
    const call = tokens[i + 1]?.text === "(";
    words.push({name, from:from + offset, to:to + offset, line, column,
      role:definition ? "definition" : call ? "call" : "reference",
      kind:definition?.kind ?? (call ? "function" : "variable"),
      scopeEnd:definition?.scopeEnd === undefined ? undefined : (tokens[definition.scopeEnd]?.from ?? content.length) + offset,
    });
  }
  return words;
}

export function keywords(source: string): Keyword[] {
  return scan(source);
}

// Cache only lexical analysis of immutable saved rows. Binding depends on
// document order, and the current editor draft can replace a saved row.
const scanned = new WeakMap<Location, Word[]>();
export function analyzeDocumentSymbols(rows: readonly Location[], name?: string) {
  const occurrences: Occurrence[] = [];
  const bindings = new Map<string, Binding>();
  let truncated = false;
  for (let index = 0; index < rows.length; index++) {
    const row = rows[index];
    const {source, slot, blockId} = row;
    if (row.engine === "katex") continue;
    if (name && !source.includes(name)) continue;
    if (source.length > mathScanBudget) { truncated = true; continue; }
    let words = scanned.get(row);
    if (!words) { words = scan(source); scanned.set(row, words); }
    const locals = new Map<string, (Binding & {end:number})[]>();
    for (const word of words) {
      if (name && word.name !== name) continue;
      if (occurrences.length >= 100_000) return {occurrences, truncated:true};
      const {from, to, line, column, role} = word;
      const position = {blockId, slot, from, to, line, column};
      const stack = locals.get(word.name) ?? [];
      while (stack.length && stack[stack.length - 1].end <= from) stack.pop();
      let binding: Binding | undefined = stack[stack.length - 1] ?? bindings.get(word.name);
      if (role === "definition") {
        binding = {position, kind:word.kind};
        if (word.scopeEnd !== undefined) {
          stack.push({...binding, end:word.scopeEnd});
          locals.set(word.name, stack);
        } else bindings.set(word.name, binding);
      }
      occurrences.push({...position, name:word.name, source, ordinal:index + 1, role,
        kind:binding?.kind ?? word.kind, definition:binding?.position});
    }
  }
  return {occurrences, truncated};
}

export function traceKeyword(rows: readonly Location[], current: Location, word: Keyword) {
  const index = rows.findIndex(row => row.blockId === current.blockId && row.slot === current.slot);
  const snapshot = index < 0 ? [current] : rows.slice();
  if (index >= 0) snapshot[index] = current;
  const {occurrences, truncated} = analyzeDocumentSymbols(snapshot, word.name);
  const focus = occurrences.find(hit => hit.blockId === current.blockId && hit.slot === current.slot && hit.from === word.from);
  const related = focus ? occurrences.filter(hit => hit !== focus && hit.definition === focus.definition) : [];
  const definition = related.find(hit => hit.role === "definition");
  const hits = definition ? [definition, ...related.filter(hit => hit !== definition)] : related;
  return {hits, focus, complete:index >= 0, truncated};
}
