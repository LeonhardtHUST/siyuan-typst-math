/**
 * E2-06 / E4-02: optional equation number baked into an exported image.
 *
 * The number is *not* part of the formula's rendered SVG. When the user opts in,
 * the exported copy gets one extra text node and a widened viewBox; the cached
 * SVG and the on-screen preview are untouched. Like every other export path this
 * helper is pure and deterministic: the same inputs always produce the same SVG,
 * and it refuses anything it cannot parse rather than emitting a half-edited
 * document.
 *
 * Security: the only caller-provided string that reaches the output is the
 * number, and it must match a bounded numbering pattern, so no markup, entities or
 * CSS can be injected through it.
 */

export type NumberedSvgFailure =
  | "invalid-svg"
  | "invalid-number"
  | "unsupported-viewbox"
  | "already-numbered"
  | "too-large";

export type NumberedSvgResult =
  | Readonly<{ ok: true; svg: string; viewBox: Readonly<{ x: number; y: number; width: number; height: number }> }>
  | Readonly<{ ok: false; reason: NumberedSvgFailure }>;

// Either bare ("2.3") or parenthesised as a whole ("(2.3)"); never half-parenthesised.
const NUMBER_PATTERN = /^(?:\(\d{1,4}(?:\.\d{1,4}){0,5}\)|\d{1,4}(?:\.\d{1,4}){0,5})$/;
const TYPST_NUMBER = /^\(T-(?:\d{1,4}(?:\.\d{1,4}){0,6}|C\d{1,4}\.\d{1,4}|N\d{1,4}|[A-Z]{1,3}|R\.[IVXLCDM]{1,16})\)$/;
const NUMBER_ATTRIBUTE = "data-export-equation-number";
const MAX_INPUT_BYTES = 8 * 1024 * 1024;
const GAP = 12; // space between the formula and the number column
const COLUMN = 48; // width reserved for the number column

const escapeAttribute = (value: string) => value.replace(/[&<>"']/g, (char) => {
  switch (char) {
    case "&": return "&amp;";
    case "<": return "&lt;";
    case ">": return "&gt;";
    case '"': return "&quot;";
    default: return "&#39;";
  }
});

/**
 * @param svg Serialized SVG of the rendered formula.
 * @param number Display number, e.g. `1`, `2.3`, `(4.1)`.
 */
export function withEquationNumber(svg: string, number: string): NumberedSvgResult {
  if (typeof svg !== "string" || typeof number !== "string") return { ok: false, reason: "invalid-svg" };
  if (svg.length === 0 || svg.length > MAX_INPUT_BYTES) return { ok: false, reason: "too-large" };
  if (!NUMBER_PATTERN.test(number) && !TYPST_NUMBER.test(number)) return { ok: false, reason: "invalid-number" };
  if (svg.includes(NUMBER_ATTRIBUTE)) return { ok: false, reason: "already-numbered" };
  if (!/^\s*<svg[\s>]/i.test(svg)) return { ok: false, reason: "invalid-svg" };
  const closing = svg.lastIndexOf("</svg>");
  if (closing < 0) return { ok: false, reason: "invalid-svg" };

  const openingTag = /<svg\b[^>]*>/i.exec(svg.slice(0, closing));
  if (openingTag === null) return { ok: false, reason: "invalid-svg" };
  const viewBoxMatch = /\bviewBox\s*=\s*"([^"]*)"/i.exec(openingTag[0]);
  if (viewBoxMatch === null) return { ok: false, reason: "unsupported-viewbox" };
  const parts = viewBoxMatch[1].trim().split(/[\s,]+/).map(Number);
  if (parts.length !== 4 || parts.some((value) => !Number.isFinite(value))) {
    return { ok: false, reason: "unsupported-viewbox" };
  }
  const [x, y, width, height] = parts;
  if (!(width > 0) || !(height > 0)) return { ok: false, reason: "unsupported-viewbox" };

  const fontSize = Math.max(6, Math.min(height * 0.45, COLUMN * 0.6));
  const column = TYPST_NUMBER.test(number) ? Math.max(COLUMN, Math.ceil(fontSize * number.length)) : COLUMN;
  const textX = x + width + GAP + column / 2;
  const textY = y + height / 2;
  const nextViewBox = `${x} ${y} ${width + GAP + column} ${height}`;

  const nextOpening = openingTag[0].replace(/\bviewBox\s*=\s*"[^"]*"/i, `viewBox="${nextViewBox}"`);
  const body = svg.slice(openingTag.index + openingTag[0].length, closing);
  const text =
    `<text ${NUMBER_ATTRIBUTE}="1" x="${textX}" y="${textY}" ` +
    `text-anchor="middle" dominant-baseline="central" ` +
    `font-family="Latin Modern Math, New Computer Modern Math, serif" ` +
    `font-size="${Number(fontSize.toFixed(3))}" fill="currentColor">${escapeAttribute(number)}</text>`;
  const head = svg.slice(0, openingTag.index);
  return {
    ok: true,
    svg: `${head}${nextOpening}${body}${text}</svg>`,
    viewBox: { x, y, width: width + GAP + column, height },
  };
}

/**
 * Display width for an inserted image whose exported copy carries a number.
 *
 * The plugin writes an explicit `width` so a 3× PNG is not shown at 3× size. A
 * numbered export is wider than the on-screen formula by the number column, so
 * the on-screen width must be scaled by the same ratio; otherwise the image is
 * letterboxed to the formula width. When the ratio cannot be derived the caller
 * gets `null` (no width hint) instead of a value known to be wrong.
 *
 * @param screenWidth Width of the SVG or MathML on screen, or null when unknown.
 * @param numberedWidth Width of the numbered export (its viewBox width).
 * @param unnumberedViewBox Original SVG viewBox or its parsed width for MathML previews.
 */
export function numberedDisplayWidth(
  screenWidth: number | null,
  numberedWidth: number,
  unnumberedViewBox: string | number,
): number | null {
  if (screenWidth === null || !Number.isFinite(screenWidth) || screenWidth <= 0) return null;
  if (!Number.isFinite(numberedWidth) || numberedWidth <= 0) return null;
  if (typeof unnumberedViewBox === "number") {
    if (!Number.isFinite(unnumberedViewBox) || unnumberedViewBox <= 0) return null;
    return Math.max(1, Math.round((screenWidth * numberedWidth) / unnumberedViewBox));
  }
  const parts = String(unnumberedViewBox ?? "").trim().split(/[\s,]+/).map(Number);
  if (parts.length !== 4 || parts.some((value) => !Number.isFinite(value)) || !(parts[2] > 0)) return null;
  return Math.max(1, Math.round((screenWidth * numberedWidth) / parts[2]));
}
