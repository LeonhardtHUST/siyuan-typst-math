import { lookupMathHelp, tokenizeMathSource } from "./math-language.ts";
import { resolveEditorTypstDraft } from "../features/formula-editor/preview-source.ts";
import type { FormulaLocator } from "../features/formula-index/index.ts";

export type Keyword = { name: string; from: number; to: number };
export type Location = Pick<FormulaLocator, "blockId" | "slot" | "source">;
export type Occurrence = Location & Keyword & { ordinal: number };

// These are spelling matches, not bindings. Each formula is a separate Typst program.
export function keywords(source: string): Keyword[] {
  const parsed = resolveEditorTypstDraft(source, "typst");
  if (!parsed) return [];
  const { content, offset } = parsed;
  const words: Keyword[] = [];
  let skip = 0;
  for (const token of tokenizeMathSource(content, "typst")) {
    if (token.from < skip) continue;
    if (token.text.includes("`") && token.kind !== "string" && token.kind !== "comment") {
      const start = token.from + token.text.indexOf("`");
      let end = start + 1;
      while (content[end] === "`") end++;
      const close = content.indexOf(content.slice(start, end), end);
      skip = close < 0 ? content.length : close + end - start;
      continue;
    }
    if (token.kind !== "identifier" && token.kind !== "command") continue;
    const name = token.text.replace(/^#/, "");
    if (content[token.from - 1] === "\\" || content[token.from - 1] === "." ||
        /^(let|set|show|import|include|if|else|for|in|while|return|context|true|false|none|auto)$/.test(name) ||
        lookupMathHelp(name, "en_US")) continue;
    words.push({ name, from: token.from + offset, to: token.to + offset });
  }
  return words;
}

// Rows are immutable and owned by a saved snapshot. Discard the tokens with it.
const scanned = new WeakMap<Location, Keyword[]>();
export function earlier(rows: readonly Location[], current: Location, word: Keyword) {
  const at = rows.findIndex(row => row.blockId === current.blockId && row.slot === current.slot);
  const hits: Occurrence[] = [];
  // The editor can have a newer draft than the saved preview.
  const end = Math.max(0, at);
  for (let i = 0; i <= end; i++) {
    const row = i === end ? current : rows[i];
    if (!row.source.includes(word.name)) continue;
    const tokens = scanned.get(row) ?? keywords(row.source);
    if (i < end) scanned.set(row, tokens);
    for (const token of tokens) {
      if (token.name === word.name && (i < end || token.from < word.from)) {
        hits.push({ ...row, ...token, ordinal: at < 0 ? 0 : i + 1 });
        if (hits.length === 101) return { hits, complete: at >= 0 };
      }
    }
  }
  return { hits, complete: at >= 0 };
}

// One color probe for the entire formula. Distinct colors distinguish repeated
// identifiers and avoid one compile per glyph or mouse move.
export function keywordProbe(body: string, words: Keyword[]) {
  if (!words.length || words.length > 128 || /#1a9b/i.test(body)) return null;
  // Leave declarations untouched. Only mark the subsequent math expression.
  const declaration = body.lastIndexOf("#let ");
  const start = declaration < 0 ? 0 : body.indexOf(";", declaration) + 1;
  if (declaration >= 0 && !start) return null;
  let marked = "", offset = 0;
  const colors = new Map<string, Keyword>();
  for (const word of words) {
    const { from, to } = word;
    if (from < start || body[from] === "#" || body[to] === "." || body[from - 1] === "#") continue;
    const color = "#1a9b" + colors.size.toString(16).padStart(2, "0");
    colors.set(color, word);
    marked += body.slice(offset, from) + '#text(fill:rgb("' + color + '"), $' + body.slice(from, to) + '$)';
    if (body[to] === "(" || body[to] === "[") marked += " ";
    offset = to;
  }
  return colors.size ? { body: marked + body.slice(offset), colors } : null;
}

export function mapPaint(svg: Element, probe: Element, colors: Map<string, Keyword>) {
  const selector = ".typst-text use, .typst-shape";
  const actual = svg.querySelectorAll(selector);
  const marked = probe.querySelectorAll(selector);
  const result = new Map<Keyword, Element[]>();
  if (actual.length !== marked.length) return result;
  for (let i = 0; i < marked.length; i++) {
    if (actual[i].localName !== marked[i].localName) return new Map<Keyword, Element[]>();
    const paint = marked[i].closest(".typst-text") ?? marked[i];
    const word = colors.get(paint.getAttribute("fill")?.toLowerCase() ?? "");
    if (!word) continue;
    const elements = result.get(word) ?? [];
    elements.push(actual[i]);
    result.set(word, elements);
  }
  return result;
}
