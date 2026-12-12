import { resolveEditorTypstDraft } from "../formula-editor/preview-source.ts";

// https://typst.app/docs/reference/symbols/sym/
// https://typst.app/docs/reference/math/variants/ — cal(F) is a different alphabet.
export const pairs: readonly (readonly [string, string])[] = [
  ["infinity", "oo"], ["nabla", "gradient"], ["arrow.r.bar", "mapsto"],
  ["arrow.r.long.bar", "mapsto.long"],
  ...Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZ", c => [c + c, `bb(${c})`] as const),
];
export type Choices = Record<string, string>;
export type Counts = Record<string, number>;
const group = new Map(pairs.flatMap(([a,b]) => [[a,a],[b,a]] as const));

export function preferences(input: unknown): Choices {
  const result: Choices = {};
  if (input && typeof input === "object") {
    for (const [a,b] of pairs) {
      const choice = (input as Choices)[a];
      if (choice === a || choice === b) result[a] = choice;
    }
  }
  return result;
}

export function preferred(word: string, choices: Choices): string {
  const key = group.get(word);
  return key ? choices[key] ?? word : word;
}

// Require 20 observations and a two-sided 95% Wilson lower bound above 1/2.
// At p0 = 1/2 the score test reduces to this simple inequality.
export function learn(counts: Counts, existing: Choices): Choices {
  const result = { ...existing };
  for (const [a,b] of pairs) {
    const left = counts[a] ?? 0, right = counts[b] ?? 0;
    if (!result[a] && left + right >= 20 && Math.abs(left-right) > 1.96 * Math.sqrt(left+right)) {
      result[a] = left > right ? a : b;
    }
  }
  return result;
}

/** Only standalone math identifiers. An embedded code expression can bind a
 * name anywhere in its scope, so leave that entire formula alone. */
export function rewrite(source: string, typst: boolean, choices: Choices, counts: Counts): string | null {
  const draft = resolveEditorTypstDraft(source, typst ? "typst" : "katex");
  if (!draft) return null;
  let start = draft.offset, body = draft.content;
  if (draft.raw) {
    const math = /^(\s*\$)([^$]+)\$\s*$/.exec(body);
    if (!math) return null;
    start += math[1].length;
    body = math[2];
  }
  const parts: string[] = [], hits: string[] = [];
  let pos = 0;
  const tokens = /\/\/[^\r\n]*|\/\*|"(?:[^"\\]|\\[\s\S])*"|["#`$]|\\\S|bb\([A-Z]\)|[\p{L}\p{N}\p{M}.]+/gu;
  for (let match; (match = tokens.exec(body));) {
    const word = match[0], index = match.index;
    if (word === "/*") {
      let depth = 1;
      const commentStart = tokens.lastIndex;
      // Block comments nest. Do not risk rewriting a partially parsed scope.
      for (const marker of body.slice(commentStart).matchAll(/\/\*|\*\//g)) {
        depth += marker[0] === "/*" ? 1 : -1;
        if (!depth) { tokens.lastIndex = commentStart + marker.index! + 2; break; }
      }
      if (depth) return null;
      continue;
    }
    if (['"', "#", "`", "$"].includes(word) || word.startsWith("\\")) return null;
    if (word === "text" && (body[tokens.lastIndex] === "[" || body[tokens.lastIndex] === "(")) return null;
    if (!group.has(word)) continue;
    const end = index + word.length;
    if (/[\p{L}\p{N}\p{M}.]/u.test(body[index-1] ?? "") ||
        /[\p{L}\p{N}\p{M}.(:]/u.test(body[end] ?? "")) continue;
    hits.push(word);
    parts.push(body.slice(pos,index),preferred(word,choices));
    pos = end;
  }
  for (const word of hits) counts[word] = (counts[word] ?? 0) + 1;
  return source.slice(0,start) + parts.join("") + body.slice(pos) + source.slice(start+body.length);
}
