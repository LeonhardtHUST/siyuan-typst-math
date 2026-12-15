import type { Keyword } from "./keyword-analysis.ts";

export { analyzeDocumentSymbols, keywords, traceKeyword } from "./keyword-analysis.ts";
export type { Keyword, Location, Occurrence } from "./keyword-analysis.ts";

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
