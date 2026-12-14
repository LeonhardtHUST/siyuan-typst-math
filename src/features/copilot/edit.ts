import { extractMathBlockContent } from "../conversion/host-writeback.ts";
import { inlineMarkdownMatchesView, replaceInlineMathSpan } from "../formula-editor/inline-writeback.ts";

type Row = Readonly<{ kind: "block" | "inline"; slot: number; source: string }>;

// SiYuan's default getBlockKramdown mode emits the block's canonical IAL last.
// Never scan its custom attributes as prose or edit a formula-like value inside one.
const trailingIAL = /\r?\n\{:[^\r\n]*\}[ \t]*(?:\r?\n)*$/;

export function editMarkdown(markdown: string, rows: readonly Row[], slot: number, replacement: string): string {
  if (typeof replacement !== "string" || !replacement.trim() || /\x00|\$\$|^[ \t]*\{:|<span\b/im.test(replacement)) {
    throw new Error("invalid-replacement");
  }
  if (!Number.isSafeInteger(slot) || slot < 0 || !rows[slot] ||
      rows.some((row, i) => row.slot !== i || row.kind !== rows[slot].kind ||
        (i !== slot && (row.source === rows[slot].source || row.source === replacement)))) {
    throw new Error("stale-or-ambiguous");
  }
  const row = rows[slot];
  const ial = trailingIAL.exec(markdown)?.[0] ?? "";
  const body = markdown.slice(0, markdown.length - ial.length);
  // Lute can decode literal entities a second time on Markdown re-import.
  const entity = /&(?:#(?:[0-9]+|[xX][a-fA-F0-9]+)|[a-zA-Z][a-zA-Z0-9]*);/;
  if (entity.test(body) || entity.test(replacement)) throw new Error("unsupported-markdown");
  if (row.kind === "block") {
    if (rows.length !== 1 || row.source.includes("$$")) throw new Error("stale-or-ambiguous");
    let source: string;
    try { source = extractMathBlockContent(body); }
    catch { throw new Error("unsupported-markdown"); }
    if (source !== row.source) throw new Error("stale-or-ambiguous");
    // Replace the content only. The surrounding whitespace, line endings and IAL are host-owned.
    const open = /^\s*\$\$\r?\n/.exec(body)!;
    return body.slice(0, open[0].length) + replacement + body.slice(open[0].length + source.length) + ial;
  }

  if (/[\r\n]/.test(replacement)) throw new Error("invalid-replacement");
  if (/<span data-type="[^"]*inline-math/.test(body)) throw new Error("unsupported-markdown");
  if (!inlineMarkdownMatchesView(body, rows.map(row => row.source))) throw new Error("stale-or-ambiguous");
  // In Lute even a doubled backslash directly before the closing dollar hides it.
  const edited = replaceInlineMathSpan(body, slot, row.source, replacement);
  if (edited === null || replacement.endsWith("\\")) throw new Error("invalid-replacement");
  return edited + ial;
}

function withoutUpdateTime(markdown: string): string {
  return markdown.replace(trailingIAL, ial =>
    ial.replace(/^(\r?\n\{:(?: id="[^"]+")?) updated="\d{14}"/, "$1"));
}

/** Compare the entire expected Kramdown, allowing only SiYuan's own update timestamp to change. */
export function verifyMarkdown(before: string, after: string): boolean {
  return before === after || withoutUpdateTime(before) === withoutUpdateTime(after);
}
