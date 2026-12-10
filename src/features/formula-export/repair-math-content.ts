/**
 * SiYuan 3.8.12's kernel export HTML emits `data-content="\\t{ "x" }"` without
 * escaping the inner quotes. A browser parses that attribute as `\\t{ ` and the
 * rest becomes stray attributes, so both the plugin's own document export and
 * the native export path lose every quoted formula (e.g. CJK text in Typst).
 *
 * Repair only the shapes emitted by SiYuan's math exporter. Restrict the
 * workaround to its math tags and known following attributes, and leave
 * values without a raw quote byte-identical.
 */
const pattern = /(<(?:span|div)\b(?:\s+[\w:-]+(?:="[^"<>]*")?)*?\s+data-type="(?:inline-math|NodeMathBlock)"(?:\s+[\w:-]+(?:="[^"<>]*")?)*?\s+data-content=")([\s\S]*?)("(?=\s+(?:contenteditable|data-subtype)=|\s*>))/g;

/** Same stock-kernel workaround in the portable input and the independent PDF window. */
export const mathContentRepairPattern = pattern.source;

const escapeAttribute = (value: string): string => value
  .replace(/&/g, "&amp;")
  .replace(/"/g, "&quot;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;");

export function repairMathContentAttributes(html: string): string {
  if (typeof html !== "string" || !html.includes("data-content=") || !html.includes('"')) return html;
  return html.replace(pattern, (_match, prefix: string, value: string, suffix: string) => {
    if (!value.includes('"')) return `${prefix}${value}${suffix}`;
    return `${prefix}${escapeAttribute(value)}${suffix}`;
  });
}
