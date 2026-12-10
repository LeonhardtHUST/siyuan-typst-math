/*
 * Print layout adapted from JeffeyChou/siyuan-print-pdf v0.1.0, pageCss/previewCss.
 * Copyright (c) 2026 JeffeyChou — MIT, see public/licenses/siyuan-print-pdf/LICENSE.
 * Source: https://github.com/JeffeyChou/siyuan-print-pdf/blob/07e6203fd064ec0433e14dd70762b64d1fbfd987/src/index.ts#L445-L479
 * Adapted to the inert portable export DOM; no authored/theme/plugin CSS is accepted.
 */

export type BrowserPrintPaper = "a4" | "letter";
export type BrowserPrintPage = Readonly<{
  paper: BrowserPrintPaper;
  landscape: boolean;
  marginMm: number;
}>;

const papers = Object.freeze({ a4: [210, 297], letter: [215.9, 279.4] } as const);
export const defaultBrowserPrintPage: BrowserPrintPage = Object.freeze({
  paper: "a4", landscape: false, marginMm: 15,
});

/** Only fixed paper names and bounded numbers reach CSS; no user/host markup is interpolated. */
export function browserPrintLayout(page: BrowserPrintPage = defaultBrowserPrintPage) {
  const { paper, landscape, marginMm } = page;
  if ((paper !== "a4" && paper !== "letter") || typeof landscape !== "boolean" ||
      !Number.isInteger(marginMm) || marginMm < 8 || marginMm > 30) {
    throw new RangeError("Unsupported print page configuration");
  }
  const [width, height] = papers[paper];
  const size = landscape ? { widthMm: height, heightMm: width } : { widthMm: width, heightMm: height };
  // Use an explicitly sized paper-width frame while images and math settle.
  // In print, keep figures/rows intact where possible, but allow whole tables
  // and long code blocks to continue onto a subsequent page.
  const css = `@page { size: ${paper} ${landscape ? "landscape" : "portrait"}; margin: ${marginMm}mm; }
@media print {
  html, body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  body { margin: 0; }
  main { width: auto; max-width: none; margin: 0; padding: 0; }
  h1, h2, h3, h4, h5, h6 { break-after: avoid; }
  table { display: table; width: auto; max-width: 100%; }
  thead { display: table-header-group; }
  td, th { white-space: normal; overflow-wrap: anywhere; }
  pre { white-space: pre-wrap; overflow-wrap: anywhere; overflow: visible; }
  img { max-width: 100%; }
  tr, figure, img, .formula--block { break-inside: avoid; }
}`;
  return Object.freeze({ ...size, css });
}
