import { expandViewBoxToInk, type SvgViewBox } from "./svg-geometry.ts";

export type SvgLayoutTarget = {
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  getBBox(): { x: number; y: number; width: number; height: number };
};

export type SvgLayoutOptions = {
  unitsPerEm?: number;
  raw?: boolean;
};

export type SvgLayoutStatus = "applied" | "unchanged" | "skipped" | "invalid" | "unmeasured";

export type SvgLayoutMetrics = {
  originalViewBox: SvgViewBox | null;
  targetViewBox: SvgViewBox | null;
  inkBounds: SvgViewBox | null;
  originalDataWidth: number | null;
  originalDataHeight: number | null;
  effectiveDataWidth: number | null;
  effectiveDataHeight: number | null;
  widthEm: number | null;
  heightEm: number | null;
  scaleX: number | null;
  scaleY: number | null;
  unitsPerEm: number | null;
};

export type SvgLayoutResult = {
  status: SvgLayoutStatus;
  changed: boolean;
  metrics: SvgLayoutMetrics;
  reason: string | null;
  limitations: readonly string[];
};

export const defaultSvgLayoutUnitsPerEm = 11;

const inkCoverageLimitation =
  "getBBox covers fill geometry only; stroke, marker, filter and browser paint extents are unverified";

const standInLimitation =
  "structural SVG stand-ins verify arithmetic only; no browser layout, screenshot or host container was measured";

const numberPattern = "[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?";
const separatorPattern = "(?:\\s*,\\s*|\\s+)";
const viewBoxPattern = new RegExp(
  `^\\s*(${numberPattern})${separatorPattern}(${numberPattern})${separatorPattern}(${numberPattern})${separatorPattern}(${numberPattern})\\s*$`,
);
const plainNumberPattern = new RegExp(`^${numberPattern}$`);

function createMetrics(unitsPerEm: number | null): SvgLayoutMetrics {
  return {
    originalViewBox: null,
    targetViewBox: null,
    inkBounds: null,
    originalDataWidth: null,
    originalDataHeight: null,
    effectiveDataWidth: null,
    effectiveDataHeight: null,
    widthEm: null,
    heightEm: null,
    scaleX: null,
    scaleY: null,
    unitsPerEm,
  };
}

function parseViewBox(value: string | null): SvgViewBox | null {
  if (value === null) {
    return null;
  }
  const parts = viewBoxPattern.exec(value);
  if (parts === null) {
    return null;
  }
  const viewBoxX = Number(parts[1]);
  const viewBoxY = Number(parts[2]);
  const viewBoxWidth = Number(parts[3]);
  const viewBoxHeight = Number(parts[4]);
  if (!Number.isFinite(viewBoxX) || !Number.isFinite(viewBoxY)) {
    return null;
  }
  if (!Number.isFinite(viewBoxWidth) || viewBoxWidth <= 0) {
    return null;
  }
  if (!Number.isFinite(viewBoxHeight) || viewBoxHeight <= 0) {
    return null;
  }
  return { x: viewBoxX, y: viewBoxY, width: viewBoxWidth, height: viewBoxHeight };
}

function parsePositiveNumber(value: string | null): number | null {
  if (value === null) {
    return null;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || !plainNumberPattern.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }
  return parsed;
}

function parseInkBounds(value: unknown): SvgViewBox | null {
  if (value === null || value === undefined || typeof value !== "object") {
    return null;
  }
  const candidate = value as { x?: unknown; y?: unknown; width?: unknown; height?: unknown };
  if (typeof candidate.x !== "number" || !Number.isFinite(candidate.x)) {
    return null;
  }
  if (typeof candidate.y !== "number" || !Number.isFinite(candidate.y)) {
    return null;
  }
  if (typeof candidate.width !== "number" || !Number.isFinite(candidate.width)) {
    return null;
  }
  if (typeof candidate.height !== "number" || !Number.isFinite(candidate.height)) {
    return null;
  }
  if (candidate.width <= 0 || candidate.height <= 0) {
    return null;
  }
  return { x: candidate.x, y: candidate.y, width: candidate.width, height: candidate.height };
}

function hasSvgLayoutTarget(value: unknown): value is SvgLayoutTarget {
  if (value === null || value === undefined || typeof value !== "object") {
    return false;
  }
  const candidate = value as Partial<SvgLayoutTarget>;
  return (
    typeof candidate.getAttribute === "function" &&
    typeof candidate.setAttribute === "function" &&
    typeof candidate.getBBox === "function"
  );
}

function formatViewBox(viewBox: SvgViewBox): string {
  return `${viewBox.x} ${viewBox.y} ${viewBox.width} ${viewBox.height}`;
}

export function layoutBlockMathSvg(
  target: SvgLayoutTarget,
  options: SvgLayoutOptions = {},
): SvgLayoutResult {
  if (options.raw === true) {
    return {
      status: "skipped",
      changed: false,
      metrics: createMetrics(null),
      reason: "raw output keeps its deliberate crop",
      limitations: [],
    };
  }
  const unitsPerEm = options.unitsPerEm ?? defaultSvgLayoutUnitsPerEm;
  if (!Number.isFinite(unitsPerEm) || unitsPerEm <= 0) {
    return {
      status: "invalid",
      changed: false,
      metrics: createMetrics(null),
      reason: "unitsPerEm must be a finite positive number",
      limitations: [],
    };
  }
  if (!hasSvgLayoutTarget(target)) {
    return {
      status: "invalid",
      changed: false,
      metrics: createMetrics(unitsPerEm),
      reason: "target must expose getAttribute, setAttribute and getBBox",
      limitations: [],
    };
  }
  const metrics = createMetrics(unitsPerEm);
  const originalViewBox = parseViewBox(target.getAttribute("viewBox"));
  const originalDataWidth = parsePositiveNumber(target.getAttribute("data-width"));
  const originalDataHeight = parsePositiveNumber(target.getAttribute("data-height"));
  metrics.originalViewBox = originalViewBox;
  metrics.originalDataWidth = originalDataWidth;
  metrics.originalDataHeight = originalDataHeight;
  if (originalViewBox === null) {
    return {
      status: "invalid",
      changed: false,
      metrics,
      reason: "viewBox must contain four finite numbers with positive width and height",
      limitations: [],
    };
  }
  if (originalDataWidth === null || originalDataHeight === null) {
    return {
      status: "invalid",
      changed: false,
      metrics,
      reason: "data-width and data-height must be finite positive numbers",
      limitations: [],
    };
  }
  let measuredInk: unknown;
  try {
    measuredInk = target.getBBox();
  } catch {
    return {
      status: "unmeasured",
      changed: false,
      metrics,
      reason: "getBBox threw before any attribute was written",
      limitations: [inkCoverageLimitation],
    };
  }
  const inkBounds = parseInkBounds(measuredInk);
  if (inkBounds === null) {
    return {
      status: "unmeasured",
      changed: false,
      metrics,
      reason: "getBBox returned no positive-area ink",
      limitations: [inkCoverageLimitation],
    };
  }
  metrics.inkBounds = inkBounds;
  let targetViewBox: SvgViewBox;
  try {
    targetViewBox = expandViewBoxToInk(originalViewBox, inkBounds);
  } catch {
    return {
      status: "invalid",
      changed: false,
      metrics,
      reason: "expanding the viewBox to the measured ink overflowed",
      limitations: [],
    };
  }
  metrics.targetViewBox = targetViewBox;
  const scaleX = targetViewBox.width / originalViewBox.width;
  const scaleY = targetViewBox.height / originalViewBox.height;
  const effectiveDataWidth = (originalDataWidth * targetViewBox.width) / originalViewBox.width;
  const effectiveDataHeight = (originalDataHeight * targetViewBox.height) / originalViewBox.height;
  const widthEm = effectiveDataWidth / unitsPerEm;
  const heightEm = effectiveDataHeight / unitsPerEm;
  metrics.scaleX = scaleX;
  metrics.scaleY = scaleY;
  metrics.effectiveDataWidth = effectiveDataWidth;
  metrics.effectiveDataHeight = effectiveDataHeight;
  metrics.widthEm = widthEm;
  metrics.heightEm = heightEm;
  const computedValues = [scaleX, scaleY, effectiveDataWidth, effectiveDataHeight, widthEm, heightEm];
  if (!computedValues.every((value) => Number.isFinite(value) && value > 0)) {
    return {
      status: "invalid",
      changed: false,
      metrics,
      reason: "computed layout metrics must be finite and positive",
      limitations: [],
    };
  }
  const limitations = [inkCoverageLimitation, standInLimitation];
  const viewBoxIsOriginal =
    targetViewBox.x === originalViewBox.x &&
    targetViewBox.y === originalViewBox.y &&
    targetViewBox.width === originalViewBox.width &&
    targetViewBox.height === originalViewBox.height;
  if (viewBoxIsOriginal) {
    return {
      status: "unchanged",
      changed: false,
      metrics,
      reason: "measured ink stays inside the original viewBox",
      limitations,
    };
  }
  const viewBoxText = formatViewBox(targetViewBox);
  const dataWidthText = String(effectiveDataWidth);
  const dataHeightText = String(effectiveDataHeight);
  const widthText = `${widthEm}em`;
  const heightText = `${heightEm}em`;
  target.setAttribute("viewBox", viewBoxText);
  target.setAttribute("data-width", dataWidthText);
  target.setAttribute("data-height", dataHeightText);
  target.setAttribute("width", widthText);
  target.setAttribute("height", heightText);
  return {
    status: "applied",
    changed: true,
    metrics,
    reason: null,
    limitations,
  };
}
