/**
 * Native export takeover: formula image map.
 *
 * The takeover reuses the document-export compiler (`exporter.bake`) instead of
 * introducing a second renderer. `ExportResult` already contains one sanitized
 * SVG per formula; this module turns those pairs into a small lookup keyed by
 * display mode + raw `data-content`, plus a data URI that can be embedded in the
 * kernel-generated export HTML without touching SiYuan's source.
 *
 * Security: the SVG is sanitized again here with a per-formula id scope. The
 * resulting `<img>` carries a base64 data URI only; no script, event attribute
 * or external URL is introduced into the host export page.
 */

import { sanitizeSvg } from "../../renderer/svg-sanitizer.ts";
import type { ExportImage, ExportResult } from "../formula-export/document-export-job.ts";

export type NativeFormulaImage = Readonly<{
  src: string;
  width: number;
  height: number;
  baselineEm?: number;
}>;

export type NativeFormulaMap = Readonly<Record<string, NativeFormulaImage>>;

export type NativeFormulaMapStats = Readonly<{
  entries: number;
  mathml: number;
  rejected: number;
  conflicts: number;
  bytes: number;
}>;

export type NativeFormulaMapResult = Readonly<{
  map: NativeFormulaMap;
  stats: NativeFormulaMapStats;
}>;

export type BuildFormulaMapOptions = Readonly<{
  /** Injectable for tests; production uses the pinned SVG sanitizer. */
  sanitize?: typeof sanitizeSvg;
  /** Hard ceiling for embedded data URIs; beyond it the map is partial and the caller falls back per formula. */
  maxBytes?: number;
}>;

export const nativeImageBudget = 48 * 1024 * 1024;
export const nativeBlockIdPattern = /^\d{14}-[a-z0-9]{7}$/;

/** Include the owning block when known, so a merged document cannot borrow another block's rendering mode. */
export function nativeFormulaKey(display: "inline" | "block", source: string, blockId?: string): string {
  return JSON.stringify([display, source, blockId ?? null]);
}

function finiteDimension(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0 && value <= 100_000;
}

/** UTF-8 safe base64 data URI; chunked so large formulas do not blow the argument stack. */
export function svgDataUri(svg: string): string {
  const bytes = new TextEncoder().encode(svg);
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return `data:image/svg+xml;base64,${btoa(binary)}`;
}

export function buildNativeFormulaMap(result: ExportResult, options: BuildFormulaMapOptions = {}): NativeFormulaMapResult {
  const sanitize = options.sanitize ?? sanitizeSvg;
  const maxBytes = options.maxBytes ?? nativeImageBudget;
  const map: Record<string, NativeFormulaImage> = Object.create(null) as Record<string, NativeFormulaImage>;
  const sources = new Map<string, string | null>();
  const ambiguous = new Set<string>();
  const images = new Map(result.images.map(({ key, image }) => [key, image]));
  let entries = 0, mathml = 0, rejected = 0, bytes = 0;
  let scope = 0;

  // Check all occurrences before materializing any image. Once a source is
  // ambiguous, a later duplicate must not reintroduce it into the lookup.
  for (const { formula, imageKey } of result.rows) {
    const key = nativeFormulaKey(formula.display, formula.source, formula.blockId);
    if (sources.has(key) && sources.get(key) !== imageKey) ambiguous.add(key);
    sources.set(key, imageKey);
  }
  for (const [key, imageKey] of sources) {
    if (ambiguous.has(key)) continue;
    const value: ExportImage | undefined = imageKey === null ? undefined : images.get(imageKey);
    if (value === undefined) { rejected += 1; continue; }
    if ("mathml" in value) { mathml += 1; continue; }
    if (!finiteDimension(value.width) || !finiteDimension(value.height) ||
        (value.baselineEm !== undefined && !Number.isFinite(value.baselineEm))) {
      rejected += 1;
      continue;
    }
    const clean = sanitize(value.svg, {
      scopeFactory: () => `nx${(++scope).toString(36).padStart(5, "0")}`,
      themeStyle: "static-ink",
    });
    if (clean.ok !== true || clean.svg.length === 0) { rejected += 1; continue; }
    const src = svgDataUri(clean.svg);
    if (bytes + src.length > maxBytes) { rejected += 1; continue; }
    const entry: NativeFormulaImage = Object.freeze({
      src,
      width: value.width,
      height: value.height,
      ...(value.baselineEm === undefined ? {} : { baselineEm: value.baselineEm }),
    });
    map[key] = entry;
    entries += 1;
    bytes += src.length;
  }

  return Object.freeze({
    map: Object.freeze(map) as NativeFormulaMap,
    stats: Object.freeze({ entries, mathml, rejected, conflicts: ambiguous.size, bytes }),
  });
}
