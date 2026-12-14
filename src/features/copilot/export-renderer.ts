import { rasterizePng, type RasterizeDeps } from "../formula-export/export-actions.ts";
import { withEquationNumber } from "../formula-export/numbered-svg.ts";
import { buildExportSvg } from "../formula-export/svg-export.ts";
import type { ExportFormat } from "../settings/export-settings.ts";

type PreparedPreview = Readonly<{ svg: string; width: number; height: number }>;
export type FormulaExportOptions = Readonly<{
  format: ExportFormat;
  scale?: number;
  background?: string | null;
  /** The frontend resolves the displayed number from the verified document outline. */
  equationNumber?: string | null;
}>;

const browserRasterizer: RasterizeDeps = {
  createImage: () => new Image() as unknown as ReturnType<RasterizeDeps["createImage"]>,
  createCanvas: () => document.createElement("canvas") as unknown as ReturnType<RasterizeDeps["createCanvas"]>,
  createBlobUrl: blob => URL.createObjectURL(blob),
  revokeBlobUrl: url => URL.revokeObjectURL(url),
};

/** Only accepts a sanitized static preview prepared by the frontend, never SVG from tool arguments. */
export async function renderFormulaExport(
  preview: PreparedPreview,
  options: FormulaExportOptions,
  deps: RasterizeDeps = browserRasterizer,
): Promise<Blob> {
  let { svg, width, height } = preview;
  const { format, equationNumber } = options;
  if (format !== "svg" && format !== "png" && format !== "webp") throw new Error("unsupported-format");
  const scale = options.scale ?? (format === "svg" ? 1 : 3);
  if (!Number.isInteger(scale) || scale < 1 || scale > 4) throw new Error("bad-scale");
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) throw new Error("missing-size");
  const background = options.background === "transparent" ? null : options.background ?? null;
  // SVG backgrounds are inserted as attribute values. Never forward arbitrary CSS or markup.
  if (background !== null && (typeof background !== "string" || !/^(?:white|#[a-f\d]{3}(?:[a-f\d]{3})?)$/i.test(background))) {
    throw new Error("invalid-background");
  }
  if (equationNumber != null) {
    const numbered = withEquationNumber(svg, equationNumber);
    if (numbered.ok === false) throw new Error(numbered.reason);
    svg = numbered.svg;
    ({ width, height } = numbered.viewBox);
  }
  if (format === "svg") {
    let serialized = buildExportSvg(svg, { scale, background });
    // The editor can expand the viewBox left/up to include overhanging glyphs.
    // Move the generated background with it, without touching the formula.
    if (background) {
      const box = /^<svg\b[^>]*\bviewBox=["']([^"']+)["']/i.exec(serialized)?.[1];
      const [x, y] = box?.trim().split(/[\s,]+/).map(Number) ?? [0, 0];
      if (Number.isFinite(x) && Number.isFinite(y) && (x || y)) {
        serialized = serialized.replace(/^(<svg\b[^>]*><rect) x="0" y="0"/i, `$1 x="${x}" y="${y}"`);
      }
    }
    return new Blob([serialized], { type: "image/svg+xml" });
  }
  if (Math.max(width, height) * scale > 16384 || width * height * scale ** 2 > 16777216) throw new Error("image-too-large");
  const blob = await rasterizePng(buildExportSvg(svg, { scale }), {
    width: width * scale, height: height * scale, background,
    mime: format === "webp" ? "image/webp" : "image/png",
  }, deps);
  if (!blob?.size) throw new Error(`${format}-unavailable`);
  return blob;
}
