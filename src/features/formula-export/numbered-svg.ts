/**
 * E2-06 / E4-02: optional equation number baked into an exported image.
 *
 * The number is *not* part of the formula's rendered SVG. When the user opts in,
 * the exported copy gets a group of vector glyphs and a wider viewBox. The cached
 * SVG and the on-screen preview are untouched. Like every other export path this
 * helper is pure and deterministic: the same inputs always produce the same SVG,
 * and it refuses anything it cannot parse rather than emitting a half-edited
 * document.
 *
 * Security: the only caller-provided string that reaches the output is the
 * number, and it must match a bounded numbering pattern, so no markup, entities or
 * CSS can be injected through it.
 */

import { numberGlyphs } from "./number-glyphs.ts";

export type NumberedSvgFailure =
  | "invalid-svg"
  | "invalid-number"
  | "unsupported-viewbox"
  | "already-numbered"
  | "too-large";

export type NumberedSvgResult =
  | Readonly<{ ok: true; svg: string; viewBox: Readonly<{ x: number; y: number; width: number; height: number }> }>
  | Readonly<{ ok: false; reason: NumberedSvgFailure }>;

// Keep the legacy bare numeric API. Display labels use parentheses, including
// lower-case Roman numerals and hyphenated chapter numbers.
const NUMBER_PATTERN = /^(?:\((?:\d{1,4}(?:\.\d{1,4}){0,6}|\d{1,4}-\d{1,4}|[A-Z]{1,3}|[ivxlcdm]{1,16})\)|\d{1,4}(?:\.\d{1,4}){0,5})$/;
const TYPST_NUMBER = /^\(T-(?:\d{1,4}(?:\.\d{1,4}){0,6}|C\d{1,4}\.\d{1,4}|N\d{1,4}|[A-Z]{1,3}|R\.[IVXLCDM]{1,16})\)$/;
const UNICODE_ROMAN = /^(?:[Ⅰ-Ⅿ]{1,16}|[ⅰ-ⅿ]{1,16}|\((?:[Ⅰ-Ⅿ]{1,16}|[ⅰ-ⅿ]{1,16})\))$/;
const CIRCLED = /^[①-⑳㉑-㉟㊱-㊿]$/;
const BRACKETED = /^〔(?:5[1-9]|[6-9]\d|[1-9]\d{2,3}|[A-Z]{1,3})〕$/;
const NUMBER_ATTRIBUTE = "data-export-equation-number";
const MAX_INPUT_BYTES = 8 * 1024 * 1024;
const GAP = 12; // space between the formula and the number column
const COLUMN = 48; // width reserved for the number column

// In SVG image contexts, webfonts from the editor are unavailable. Place the
// same glyph outlines directly, using their advances in 1000 units per em.
function numberPaths(number: string) {
  let advance = 0;
  let paths = "";
  // Normalize only after validating the original label. This maps the allowed
  // Roman and circled code points onto the same components as the webfont.
  for (const char of number.normalize("NFKC")) {
    const [width, d] = numberGlyphs[char];
    paths += `<path transform="translate(${advance} 0)" d="${d}"/>`;
    advance += width;
  }
  if (CIRCLED.test(number)) {
    const [width, ring] = numberGlyphs["○"];
    const scale = advance === 500 ? 0.87 : 0.72;
    const x = (width - advance * scale) / 2;
    const y = 250 - 333 * scale;
    return { advance: width, paths: `<path d="${ring}"/><g transform="translate(${x} ${y}) scale(${scale})">${paths}</g>` };
  }
  return { advance, paths };
}

/**
 * @param svg Serialized SVG of the rendered formula.
 * @param number Display number, e.g. `1`, `2.3`, `(4.1)`.
 */
export function withEquationNumber(svg: string, number: string): NumberedSvgResult {
  if (typeof svg !== "string" || typeof number !== "string") return { ok: false, reason: "invalid-svg" };
  if (svg.length === 0 || svg.length > MAX_INPUT_BYTES) return { ok: false, reason: "too-large" };
  if (![NUMBER_PATTERN, TYPST_NUMBER, UNICODE_ROMAN, CIRCLED, BRACKETED].some(pattern => pattern.test(number))) {
    return { ok: false, reason: "invalid-number" };
  }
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

  const { advance, paths } = numberPaths(number);
  // Default Typst math is 13pt. Keep its label legible on short formulas
  // without letting a tall fraction enlarge the label as well.
  const scale = Math.min(13, height * 0.9) / 1000;
  const column = Math.max(COLUMN, Math.ceil(advance * scale) + 4);
  const centerX = x + width + GAP + column / 2;
  const centerY = y + height / 2;
  const nextViewBox = `${x} ${y} ${width + GAP + column} ${height}`;

  const nextOpening = openingTag[0].replace(/\bviewBox\s*=\s*"[^"]*"/i, `viewBox="${nextViewBox}"`);
  const body = svg.slice(openingTag.index + openingTag[0].length, closing);
  // Invert the font Y axis and align the NewCM math axis (250 units)
  // with the visual centre. Valid labels contain no XML metacharacters.
  const label =
    `<g ${NUMBER_ATTRIBUTE}="1" aria-label="${number}" fill="currentColor" ` +
    `transform="translate(${centerX} ${centerY}) scale(${scale} ${-scale}) translate(${-advance / 2} -250)">` +
    `${paths}</g>`;
  const head = svg.slice(0, openingTag.index);
  return {
    ok: true,
    svg: `${head}${nextOpening}${body}${label}</svg>`,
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
