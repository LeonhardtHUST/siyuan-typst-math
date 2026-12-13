import { replacePreviewOutput } from "./render-preview.ts";
import { sanitizeSvg, type SvgSanitizeResult } from "./svg-sanitizer.ts";

export const svgPresentationPolicyVersion = "static-v2";

export const svgPresentationMarkerAttribute = "data-typst-sanitized";

export type SvgPresentationErrorReason =
  | "sanitize-failed"
  | "missing-native-element"
  | "invalid-root"
  | "invalid-geometry"
  | "dom-unavailable"
  | "import-failed"
  | "mount-failed"
  | "serialize-failed";

export class SvgPresentationError extends Error {
  readonly reason: SvgPresentationErrorReason;
  readonly detail: string | null;

  constructor(reason: SvgPresentationErrorReason, detail: string | null = null) {
    super(`svg presentation failed: ${reason}`);
    this.name = "SvgPresentationError";
    this.reason = reason;
    this.detail = detail;
  }
}

export type SvgSanitizerAdapter = (source: string) => SvgSanitizeResult;

export type SvgSerializerAdapter = {
  serializeToString(node: Element): string;
};

export type SvgPresentationTarget = {
  readonly ownerDocument: Pick<Document, "importNode">;
  readonly firstElementChild: Element | null;
  replaceChildren(...nodes: Node[]): void;
};

export type SvgPresentationOptions = {
  sanitizer?: SvgSanitizerAdapter;
  serializer?: SvgSerializerAdapter;
  policyVersion?: string;
};

const defaultSanitizer: SvgSanitizerAdapter = (source) => sanitizeSvg(source);

function defaultSerializer(): SvgSerializerAdapter {
  if (typeof XMLSerializer !== "function") {
    throw new SvgPresentationError("dom-unavailable", "XMLSerializer");
  }
  return new XMLSerializer();
}

function describeFailure(error: unknown): string {
  return error instanceof Error ? error.message : "unknown error";
}

function isSvgRoot(value: unknown): value is Element {
  if (value === null || value === undefined || typeof value !== "object") {
    return false;
  }
  const candidate = value as { tagName?: unknown; getAttribute?: unknown; setAttribute?: unknown };
  return (
    typeof candidate.tagName === "string" &&
    candidate.tagName.toLowerCase() === "svg" &&
    typeof candidate.getAttribute === "function" &&
    typeof candidate.setAttribute === "function"
  );
}

function resolvePolicyVersion(options: SvgPresentationOptions): string {
  return options.policyVersion ?? svgPresentationPolicyVersion;
}

const svgNamespace = "http://www.w3.org/2000/svg";
const presentedSvgUnitsPerEm = 11;
const maxPresentedGeometryLength = 256;
const svgNumberText = "[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?";
const svgNumberExpression = new RegExp(`^${svgNumberText}$`);
const svgSeparatorText = "(?:\\s*,\\s*|\\s+)";
const svgViewBoxExpression = new RegExp(
  `^\\s*(${svgNumberText})${svgSeparatorText}(${svgNumberText})${svgSeparatorText}(${svgNumberText})${svgSeparatorText}(${svgNumberText})\\s*$`,
);

function isPresentedDimension(value: string | null): boolean {
  if (value === null) {
    return false;
  }
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > maxPresentedGeometryLength) {
    return false;
  }
  if (!svgNumberExpression.test(trimmed)) {
    return false;
  }
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return false;
  }
  const emSize = parsed / presentedSvgUnitsPerEm;
  return Number.isFinite(emSize) && emSize > 0;
}

function isPresentedViewBox(value: string | null): boolean {
  if (value === null || value.length > maxPresentedGeometryLength) {
    return false;
  }
  const parts = svgViewBoxExpression.exec(value);
  if (parts === null) {
    return false;
  }
  const viewBoxX = Number(parts[1]);
  const viewBoxY = Number(parts[2]);
  const viewBoxWidth = Number(parts[3]);
  const viewBoxHeight = Number(parts[4]);
  if (![viewBoxX, viewBoxY, viewBoxWidth, viewBoxHeight].every(Number.isFinite)) {
    return false;
  }
  if (viewBoxWidth <= 0 || viewBoxHeight <= 0) {
    return false;
  }
  return Number.isFinite(viewBoxX + viewBoxWidth) && Number.isFinite(viewBoxY + viewBoxHeight);
}

export function validatePresentedSvgGeometry(root: Element): void {
  if (!isSvgRoot(root)) {
    throw new SvgPresentationError("invalid-root", "presented preview root must be an svg element");
  }
  if (root.namespaceURI !== svgNamespace) {
    throw new SvgPresentationError("invalid-root", "presented preview root must use the SVG namespace");
  }
  if (!isPresentedDimension(root.getAttribute("data-width"))) {
    throw new SvgPresentationError(
      "invalid-geometry",
      "data-width must be a finite positive decimal with a finite em size",
    );
  }
  if (!isPresentedDimension(root.getAttribute("data-height"))) {
    throw new SvgPresentationError(
      "invalid-geometry",
      "data-height must be a finite positive decimal with a finite em size",
    );
  }
  if (!isPresentedViewBox(root.getAttribute("viewBox"))) {
    throw new SvgPresentationError(
      "invalid-geometry",
      "viewBox must contain four finite numbers with positive sizes and finite edges",
    );
  }
}

export function mountSanitizedSvg(
  target: SvgPresentationTarget,
  svg: string,
  options: SvgPresentationOptions = {},
): SVGSVGElement {
  if (typeof svg !== "string" || svg.length === 0) {
    throw new SvgPresentationError("sanitize-failed", "empty-svg");
  }
  const sanitizer = options.sanitizer ?? defaultSanitizer;
  let result: SvgSanitizeResult;
  try {
    result = sanitizer(svg);
  } catch (error) {
    throw new SvgPresentationError("sanitize-failed", describeFailure(error));
  }
  if (result.ok !== true) {
    throw new SvgPresentationError("sanitize-failed", result.reason);
  }
  const element = result.element;
  if (element === undefined || element === null) {
    throw new SvgPresentationError("missing-native-element", "sanitizer produced no native svg element");
  }
  if (!isSvgRoot(element)) {
    throw new SvgPresentationError("invalid-root", "sanitizer element is not an svg root");
  }
  const documentRef = target === null || target === undefined ? null : target.ownerDocument;
  if (!documentRef || typeof documentRef.importNode !== "function") {
    throw new SvgPresentationError("dom-unavailable", "target ownerDocument.importNode");
  }
  let imported: SVGSVGElement;
  try {
    imported = documentRef.importNode(element as SVGSVGElement, true);
  } catch (error) {
    throw new SvgPresentationError("import-failed", describeFailure(error));
  }
  if (!isSvgRoot(imported)) {
    throw new SvgPresentationError("invalid-root", "imported node is not an svg root");
  }
  try {
    imported.setAttribute(svgPresentationMarkerAttribute, resolvePolicyVersion(options));
  } catch (error) {
    throw new SvgPresentationError("mount-failed", describeFailure(error));
  }
  validatePresentedSvgGeometry(imported);
  try {
    replacePreviewOutput(target, imported);
  } catch (error) {
    throw new SvgPresentationError("mount-failed", describeFailure(error));
  }
  return imported;
}

export function serializePresentedSvg(
  root: Element,
  options: SvgPresentationOptions = {},
): string {
  if (!isSvgRoot(root)) {
    throw new SvgPresentationError("invalid-root", "only an svg root can be serialized");
  }
  let serializer: SvgSerializerAdapter;
  try {
    serializer = options.serializer ?? defaultSerializer();
  } catch (error) {
    if (error instanceof SvgPresentationError) {
      throw error;
    }
    throw new SvgPresentationError("dom-unavailable", describeFailure(error));
  }
  let serialized: string;
  try {
    serialized = serializer.serializeToString(root);
  } catch (error) {
    throw new SvgPresentationError("serialize-failed", describeFailure(error));
  }
  if (typeof serialized !== "string" || serialized.length === 0) {
    throw new SvgPresentationError("serialize-failed", "empty-serialization");
  }
  return serialized;
}

export function secureExistingSvg(
  target: SvgPresentationTarget,
  options: SvgPresentationOptions = {},
): "trusted" | "sanitized" | "cleared" | "absent" {
  const existing = target === null || target === undefined ? null : target.firstElementChild;
  if (!isSvgRoot(existing)) {
    return "absent";
  }
  if (existing.getAttribute(svgPresentationMarkerAttribute) === resolvePolicyVersion(options)) {
    return "trusted";
  }
  try {
    mountSanitizedSvg(target, serializePresentedSvg(existing, options), options);
    return "sanitized";
  } catch {
    try {
      target.replaceChildren();
    } catch (error) {
      throw new SvgPresentationError("mount-failed", describeFailure(error));
    }
    return "cleared";
  }
}
