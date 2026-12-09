export const svgNamespace = "http://www.w3.org/2000/svg";
export const xlinkNamespace = "http://www.w3.org/1999/xlink";
const xmlnsNamespace = "http://www.w3.org/2000/xmlns/";

export type SvgSanitizerLimits = {
  maxSourceBytes: number; maxNodes: number; maxDepth: number;
  maxAttributesPerElement: number; maxAttributeValueLength: number;
};

export const defaultSvgSanitizerLimits: SvgSanitizerLimits = {
  maxSourceBytes: 8 * 1024 * 1024, maxNodes: 50000, maxDepth: 128,
  maxAttributesPerElement: 128, maxAttributeValueLength: 1024 * 1024,
};

export type SvgSanitizeErrorReason =
  | "invalid-source" | "source-too-large" | "invalid-xml-character"
  | "active-content-forbidden" | "unique-scope-unavailable"
  | "dom-parser-unavailable" | "xml-serializer-unavailable" | "dom-construction-unavailable"
  | "parse-failed" | "doctype-forbidden" | "processing-instruction-forbidden"
  | "multiple-roots" | "root-missing" | "root-not-svg" | "root-namespace-invalid"
  | "limit-exceeded" | "serialize-failed" | "internal-error";

export interface XmlLikeAttribute {
  readonly name: string; readonly localName?: string | null;
  readonly namespaceURI?: string | null; readonly value: string;
}

export interface XmlLikeNode {
  readonly nodeType: number; readonly localName?: string | null;
  readonly namespaceURI?: string | null; readonly childNodes?: ArrayLike<XmlLikeNode>;
  readonly attributes?: ArrayLike<XmlLikeAttribute> | null; readonly data?: string | null;
}

export interface SvgSanitizerOutputNode { readonly nodeType: number }

export interface SvgSanitizerOutputElement extends SvgSanitizerOutputNode {
  readonly localName: string; readonly namespaceURI: string | null;
  setAttribute(qualifiedName: string, value: string): void;
  setAttributeNS(namespaceURI: string | null, qualifiedName: string, value: string): void;
  appendChild(node: SvgSanitizerOutputNode): unknown;
}

export interface SvgSanitizerOutputDocument {
  readonly documentElement: SvgSanitizerOutputElement | null;
  createElementNS(namespaceURI: string | null, qualifiedName: string): SvgSanitizerOutputElement;
  createTextNode(data: string): SvgSanitizerOutputNode;
}

export interface XmlLikeDocument {
  readonly documentElement: XmlLikeNode | null; readonly doctype?: unknown;
  readonly childNodes?: ArrayLike<XmlLikeNode>;
  readonly implementation?: {
    createDocument(namespaceURI: string | null, qualifiedName: string, doctype?: null): SvgSanitizerOutputDocument;
  };
}

export interface SvgSanitizerParser { parseFromString(source: string, mimeType: string): XmlLikeDocument }
export interface SvgSanitizerSerializer { serializeToString(node: SvgSanitizerOutputElement): string }

export type SvgSanitizerOptions = {
  parserFactory?: () => SvgSanitizerParser;
  serializerFactory?: () => SvgSanitizerSerializer;
  limits?: Partial<SvgSanitizerLimits>;
  scopeFactory?: () => string;
  themeStyle?: "dynamic" | "none" | "static-ink";
  /** Ignore only the pinned renderer's text-selection overlay and non-paint metadata for static export. */
  typstStaticPage?: boolean;
};

export type SvgSanitizeSuccess = {
  ok: true; svg: string; element?: SVGSVGElement;
  removedElements: number; removedAttributes: number;
};

export type SvgSanitizeFailure = { ok: false; reason: SvgSanitizeErrorReason; detail: string | null };

export type SvgSanitizeResult = SvgSanitizeSuccess | SvgSanitizeFailure;

const allowedChildElements = new Set([
  // E3-03：公式里可以引用图片（Typst 会把图片内嵌成 data: URI）。只放行标签，
  // href 还要过 allowImageHref：仅接受 data:image/(png|jpeg|gif|webp);base64 或片段引用。
  "image",
  "g", "defs", "path", "use", "symbol", "clipPath", "mask", "linearGradient", "radialGradient",
  "stop", "rect", "circle", "ellipse", "line", "polyline", "polygon", "text", "tspan",
  "title", "desc",
]);

const allowedAttributes = new Set([
  "id", "class", "style", "type", "viewBox", "width", "height", "x", "y", "x1", "y1", "x2",
  "y2", "cx", "cy", "r", "rx", "ry", "fx", "fy", "fr", "refX", "refY", "offset", "d",
  "transform", "gradientTransform", "gradientUnits", "spreadMethod", "stop-color", "stop-opacity",
  "fill", "fill-opacity", "fill-rule", "stroke", "stroke-width", "stroke-opacity",
  "stroke-linecap", "stroke-linejoin", "stroke-miterlimit", "stroke-dasharray",
  "stroke-dashoffset", "opacity", "clip-rule", "clip-path", "mask", "clipPathUnits", "maskUnits",
  "maskContentUnits", "preserveAspectRatio", "overflow", "pathLength", "text-anchor",
  "dominant-baseline", "font-family", "font-size", "font-weight", "font-style", "letter-spacing",
  "href", "data-width", "data-height", "data-typst-theme", "data-typst-layout", "data-render-typst",
  "data-tid", "data-page-width", "data-page-height", "data-hint",
]);

const lengthAttributes = new Set([
  "width", "height", "x", "y", "x1", "y1", "x2", "y2", "cx", "cy", "r", "rx", "ry", "fx", "fy",
  "fr", "refX", "refY", "stroke-width", "stroke-dashoffset", "font-size", "letter-spacing",
]);

const keywordAttributes: Record<string, readonly string[]> = {
  "fill-rule": ["nonzero", "evenodd"], "clip-rule": ["nonzero", "evenodd"],
  "stroke-linecap": ["butt", "round", "square"], "stroke-linejoin": ["miter", "round", "bevel"],
  "gradientUnits": ["userSpaceOnUse", "objectBoundingBox"],
  "clipPathUnits": ["userSpaceOnUse", "objectBoundingBox"],
  "maskUnits": ["userSpaceOnUse", "objectBoundingBox"],
  "maskContentUnits": ["userSpaceOnUse", "objectBoundingBox"],
  "spreadMethod": ["pad", "reflect", "repeat"], "overflow": ["visible", "hidden", "scroll", "auto"],
  "text-anchor": ["start", "middle", "end"],
  "dominant-baseline": ["auto", "middle", "central", "hanging", "text-top", "text-bottom", "alphabetic", "ideographic"],
  "font-style": ["normal", "italic", "oblique"],
  "data-typst-layout": ["measured", "unmeasured", "invalid", "skipped"],
};

const cssProperties = new Set([
  "fill", "stroke", "stroke-width", "stroke-opacity", "fill-opacity", "opacity", "fill-rule",
  "clip-rule", "stroke-linecap", "stroke-linejoin", "stroke-dasharray", "stroke-dashoffset",
  "stroke-miterlimit", "font-size", "font-weight", "font-style", "font-family", "text-anchor",
  "clip-path", "mask", "display", "margin", "vertical-align",
]);

const paintVariables = new Set(["var(--glyph_fill)", "var(--glyph_stroke)", "var(--b3-graph-doc-point)"]);

const namedColors = new Set([
  "black", "silver", "gray", "grey", "white", "maroon", "red", "purple", "fuchsia", "green",
  "lime", "olive", "yellow", "navy", "blue", "teal", "aqua", "orange",
]);

const transformFunctions = new Set(["matrix", "translate", "scale", "rotate", "skewX", "skewY"]);

const decimalPattern = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const lengthPattern = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?(?:px|em|ex|pt|pc|mm|cm|in|%)?$/;
const cssLengthPattern = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:em|px|pt)?$/;
const fragmentIdPattern = /^[A-Za-z0-9_][A-Za-z0-9_.+\/-]{0,127}$/;
const classTokenPattern = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;
const colorFunctionPattern = /^(rgba?|hsla?)\(([^()]{1,64})\)$/;
const cssFamilyPattern = /^[A-Za-z][A-Za-z0-9 _-]{0,63}(?:, ?[A-Za-z][A-Za-z0-9 _-]{0,63})*$/;
const pathDataPattern = /^[0-9eE+\-.,\sMmLlHhVvCcSsQqTtAaZz]+$/;
const transformCharacterPattern = /^[0-9eE+\-.,\s()A-Za-z]+$/;
const transformNamePattern = /[A-Za-z]+/g;
const preserveAspectRatioPattern = /^(?:none|x(?:Min|Mid|Max)Y(?:Min|Mid|Max))(?: (?:meet|slice))?$/;
const tokenPattern = /^[A-Za-z0-9+/._-]{1,32}$/;
const testIdPattern = /^[A-Za-z0-9_.:-]{1,128}$/;
const dataThemePattern = /^[A-Za-z0-9_-]{1,64}$/;
const renderKeyPattern = /^[A-Za-z0-9_-]{1,128}$/;
const splitPattern = /[\s,]+/;
const whitespaceSplitPattern = /\s+/;
const cssHuePattern = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:deg)?$/;
const scopeClassPrefix = "typst-safe-";
const scopeTokenPattern = /^[A-Za-z][A-Za-z0-9]{5,31}$/;
const maxClassTokens = 32;

class SvgSanitizeAbort extends Error {
  readonly reason: SvgSanitizeErrorReason;
  readonly detail: string | null;
  constructor(reason: SvgSanitizeErrorReason, detail: string | null = null) {
    super(reason);
    this.reason = reason;
    this.detail = detail;
  }
}

function abort(reason: SvgSanitizeErrorReason, detail: string | null = null): never {
  throw new SvgSanitizeAbort(reason, detail);
}

function nodeItems<T>(items: ArrayLike<T> | null | undefined): T[] {
  const collected: T[] = [];
  if (!items) return collected;
  for (let index = 0; index < items.length; index += 1) collected.push(items[index]);
  return collected;
}

function matchesAsciiCaseInsensitive(source: string, start: number, token: string): boolean {
  if (start + token.length > source.length) return false;
  for (let offset = 0; offset < token.length; offset += 1) {
    const actual = source.charCodeAt(start + offset);
    const expected = token.charCodeAt(offset);
    if (actual !== expected && actual !== expected - 32) return false;
  }
  return true;
}

function isSpaceCode(code: number): boolean {
  return code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d;
}

function isNameCode(code: number): boolean {
  if (code >= 0x41 && code <= 0x5a) return true;
  if (code >= 0x61 && code <= 0x7a) return true;
  if (code >= 0x30 && code <= 0x39) return true;
  return code === 0x5f || code === 0x2d || code === 0x2e || code === 0x3a;
}

function isEventAttributeName(localName: string): boolean {
  return localName.length >= 2 && localName.slice(0, 2).toLowerCase() === "on";
}

type StartTagScan = { localName: string; endIndex: number; selfClosing: boolean };

function readStartTag(source: string, start: number): StartTagScan {
  let index = start + 1;
  const nameStart = index;
  while (index < source.length && isNameCode(source.charCodeAt(index))) index += 1;
  if (index === nameStart) abort("invalid-source", "element-name");
  const qualifiedName = source.slice(nameStart, index);
  const localName = qualifiedName.slice(qualifiedName.lastIndexOf(":") + 1);
  while (true) {
    while (index < source.length && isSpaceCode(source.charCodeAt(index))) index += 1;
    if (index >= source.length) abort("invalid-source", "tag");
    if (source.charCodeAt(index) === 0x3e) return { localName, endIndex: index + 1, selfClosing: false };
    if (source.startsWith("/>", index)) return { localName, endIndex: index + 2, selfClosing: true };
    const attributeStart = index;
    while (index < source.length && isNameCode(source.charCodeAt(index))) index += 1;
    if (index === attributeStart) abort("invalid-source", "attribute-name");
    const attributeName = source.slice(attributeStart, index);
    const attributeLocalName = attributeName.slice(attributeName.lastIndexOf(":") + 1);
    if (isEventAttributeName(attributeLocalName)) abort("active-content-forbidden", "event-attribute");
    while (index < source.length && isSpaceCode(source.charCodeAt(index))) index += 1;
    if (index >= source.length || source.charCodeAt(index) !== 0x3d) abort("invalid-source", "attribute-value");
    index += 1;
    while (index < source.length && isSpaceCode(source.charCodeAt(index))) index += 1;
    if (index >= source.length) abort("invalid-source", "attribute-value");
    const quote = source.charCodeAt(index);
    if (quote !== 0x22 && quote !== 0x27) abort("invalid-source", "attribute-quote");
    const valueEnd = source.indexOf(source.charAt(index), index + 1);
    if (valueEnd < 0) abort("invalid-source", "attribute-quote");
    index = valueEnd + 1;
  }
}

function skipScriptBody(source: string, start: number): number {
  const tagStart = source.indexOf("<", start);
  if (tagStart < 0) abort("invalid-source", "script-body");
  if (!matchesAsciiCaseInsensitive(source, tagStart, "</script")) abort("invalid-source", "script-body");
  const end = source.indexOf(">", tagStart);
  if (end < 0) abort("invalid-source", "script-body");
  return end + 1;
}

function preflightActiveContent(source: string): void {
  let index = 0;
  while (index < source.length) {
    const tagStart = source.indexOf("<", index);
    if (tagStart < 0) return;
    if (source.startsWith("<!--", tagStart)) {
      const end = source.indexOf("-->", tagStart + 4);
      if (end < 0) abort("invalid-source", "comment");
      index = end + 3;
      continue;
    }
    if (source.startsWith("<![CDATA[", tagStart)) {
      const end = source.indexOf("]]>", tagStart + 9);
      if (end < 0) abort("invalid-source", "cdata");
      index = end + 3;
      continue;
    }
    if (source.startsWith("<?", tagStart)) {
      const end = source.indexOf("?>", tagStart + 2);
      if (end < 0) abort("invalid-source", "processing-instruction");
      index = end + 2;
      continue;
    }
    if (source.startsWith("<!", tagStart)) {
      const end = source.indexOf(">", tagStart + 2);
      if (end < 0) abort("invalid-source", "declaration");
      index = end + 1;
      continue;
    }
    if (source.startsWith("</", tagStart)) {
      const end = source.indexOf(">", tagStart + 2);
      if (end < 0) abort("invalid-source", "end-tag");
      index = end + 1;
      continue;
    }
    const tag = readStartTag(source, tagStart);
    if (!tag.selfClosing && tag.localName.toLowerCase() === "script") {
      index = skipScriptBody(source, tag.endIndex);
      continue;
    }
    index = tag.endIndex;
  }
}

function scanMarkupDeclarations(source: string): void {
  let declarationStart = 0;
  while (declarationStart < source.length) {
    const code = source.charCodeAt(declarationStart);
    if (isSpaceCode(code) || code === 0xfeff) declarationStart += 1;
    else break;
  }
  let index = source.indexOf("<");
  while (index >= 0) {
    if (matchesAsciiCaseInsensitive(source, index, "<!doctype")) abort("doctype-forbidden");
    if (source.startsWith("<?", index)) {
      const afterName = source.charCodeAt(index + 5);
      const isDeclaration =
        index === declarationStart &&
        matchesAsciiCaseInsensitive(source, index, "<?xml") &&
        (afterName === 0x20 || afterName === 0x09 || afterName === 0x0a || afterName === 0x0d || afterName === 0x3f);
      if (!isDeclaration) abort("processing-instruction-forbidden");
    }
    index = source.indexOf("<", index + 1);
  }
}

function validateSource(source: string, maxSourceBytes: number): void {
  let byteCount = 0;
  for (let index = 0; index < source.length; index += 1) {
    const code = source.charCodeAt(index);
    if (code === 0xfffe || code === 0xffff) abort("invalid-xml-character");
    if (code < 0x20 && code !== 0x09 && code !== 0x0a && code !== 0x0d) abort("invalid-xml-character");
    if (code < 0x80) byteCount += 1;
    else if (code < 0x800) byteCount += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      const next = source.charCodeAt(index + 1);
      if (next < 0xdc00 || next > 0xdfff) abort("invalid-xml-character");
      byteCount += 4;
      index += 1;
    } else if (code >= 0xdc00 && code <= 0xdfff) abort("invalid-xml-character");
    else byteCount += 3;
    if (byteCount > maxSourceBytes) abort("source-too-large");
  }
  scanMarkupDeclarations(source);
}

function resolveLimits(overrides: Partial<SvgSanitizerLimits> | undefined): SvgSanitizerLimits {
  const resolved: SvgSanitizerLimits = { ...defaultSvgSanitizerLimits };
  if (overrides === undefined) return resolved;
  for (const key of Object.keys(defaultSvgSanitizerLimits) as (keyof SvgSanitizerLimits)[]) {
    const value = overrides[key];
    if (typeof value === "number" && Number.isSafeInteger(value) && value > 0) resolved[key] = value;
  }
  return resolved;
}

let scopeSequence = 0;

function createDefaultScopeToken(): string {
  const cryptoSource = globalThis.crypto;
  if (!cryptoSource || typeof cryptoSource.getRandomValues !== "function") {
    abort("unique-scope-unavailable", "crypto");
  }
  const bytes = new Uint8Array(4);
  cryptoSource.getRandomValues(bytes);
  let randomPart = "";
  for (const byte of bytes) randomPart += byte.toString(16).padStart(2, "0");
  scopeSequence += 1;
  return `t${scopeSequence.toString(36)}${randomPart}`;
}

function resolveScopeToken(options: SvgSanitizerOptions): string {
  if (options.scopeFactory === undefined) return createDefaultScopeToken();
  let token: unknown = null;
  try {
    token = options.scopeFactory();
  } catch {
    abort("unique-scope-unavailable", "scope-factory");
  }
  if (typeof token !== "string" || !scopeTokenPattern.test(token)) {
    abort("unique-scope-unavailable", "scope-factory");
  }
  return token;
}

function createDefaultParser(): SvgSanitizerParser {
  if (typeof DOMParser !== "function") abort("dom-parser-unavailable");
  return new DOMParser() as unknown as SvgSanitizerParser;
}

function createDefaultSerializer(): SvgSanitizerSerializer {
  if (typeof XMLSerializer !== "function") abort("xml-serializer-unavailable");
  return new XMLSerializer() as unknown as SvgSanitizerSerializer;
}

type AnalysisState = { nodes: number; ids: Map<string, string>; observedIds:Set<string>; scope: string };

function analyzeElement(
  node: XmlLikeNode, depth: number, parentSurvives: boolean,
  state: AnalysisState, limits: SvgSanitizerLimits,
): void {
  state.nodes += 1;
  if (state.nodes > limits.maxNodes) abort("limit-exceeded", "nodes");
  if (depth > limits.maxDepth) abort("limit-exceeded", "depth");
  const attributes = nodeItems(node.attributes);
  if (attributes.length > limits.maxAttributesPerElement) abort("limit-exceeded", "attributes");
  const localName = node.localName ?? "";
  const allowed =
    (node.namespaceURI ?? null) === svgNamespace &&
    (depth === 1 ? localName === "svg" : allowedChildElements.has(localName));
  const survives = parentSurvives && allowed;
  for (const attribute of attributes) {
    const attributeNamespace = attribute.namespaceURI ?? null;
    if (attributeNamespace === xmlnsNamespace) continue;
    const value = attribute.value ?? "";
    if (value.length > limits.maxAttributeValueLength) abort("limit-exceeded", "attribute-value");
    if((attribute.localName??attribute.name)==='id')state.observedIds.add(value);
    if (
      survives && (attributeNamespace === null || attributeNamespace === "") &&
      (attribute.localName ?? attribute.name) === "id" &&
      fragmentIdPattern.test(value) && !state.ids.has(value)
    ) {
      state.ids.set(value, `${state.scope}-i${state.ids.size}`);
    }
  }
  for (const child of nodeItems(node.childNodes)) analyzeNode(child, depth + 1, survives, state, limits);
}

function analyzeNode(
  node: XmlLikeNode, depth: number, parentSurvives: boolean,
  state: AnalysisState, limits: SvgSanitizerLimits,
): void {
  if (node.nodeType === 7) abort("processing-instruction-forbidden");
  if (node.nodeType === 1) {
    analyzeElement(node, depth, parentSurvives, state, limits);
    return;
  }
  if (node.nodeType === 3 || node.nodeType === 4) {
    state.nodes += 1;
    if (state.nodes > limits.maxNodes) abort("limit-exceeded", "nodes");
  }
}

function analyzeTree(root: XmlLikeNode, limits: SvgSanitizerLimits, scope: string): AnalysisState {
  const state: AnalysisState = { nodes: 0, ids: new Map(), observedIds:new Set(), scope };
  analyzeElement(root, 1, true, state, limits);
  return state;
}

type BuildState = {
  document: SvgSanitizerOutputDocument; ids: Map<string, string>; claimedIds: Set<string>;
  scope: string; themeStyle: NonNullable<SvgSanitizerOptions["themeStyle"]>; removedElements: number; removedAttributes: number;
  limits: SvgSanitizerLimits; usesXlink: boolean; typstStaticPage:boolean; observedIds:ReadonlySet<string>;
};

function canonicalKeyword(value: string, allowedValues: readonly string[]): string | null {
  const normalized = value.trim().toLowerCase();
  for (const candidate of allowedValues) if (candidate.toLowerCase() === normalized) return candidate;
  return null;
}

function sanitizeOpacity(value: string): string | null {
  const trimmed = value.trim();
  if (decimalPattern.test(trimmed)) {
    const parsed = Number(trimmed);
    return parsed >= 0 && parsed <= 1 ? trimmed : null;
  }
  return isPercentage(trimmed) ? trimmed : null;
}

function isPercentage(token: string): boolean {
  if (!token.endsWith("%")) return false;
  const numberText = token.slice(0, -1);
  if (!decimalPattern.test(numberText)) return false;
  const parsed = Number(numberText);
  return parsed >= 0 && parsed <= 100;
}

function sanitizeDashArray(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.toLowerCase() === "none") return "none";
  if (trimmed.length === 0 || trimmed.length > 4096) return null;
  const parts = trimmed.split(splitPattern);
  if (parts.length === 0 || parts.length > 64) return null;
  return parts.every((part) => lengthPattern.test(part)) ? trimmed : null;
}

function sanitizeViewBox(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 256) return null;
  const components = trimmed.split(splitPattern);
  if (components.length !== 4) return null;
  return components.every((component) => decimalPattern.test(component) && Number.isFinite(Number(component)))
    ? trimmed
    : null;
}

function sanitizeTransform(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 4096 || !transformCharacterPattern.test(trimmed)) return null;
  const functionNames = trimmed.match(transformNamePattern);
  if (functionNames === null || functionNames.length === 0) return null;
  return functionNames.every((name) => transformFunctions.has(name)) ? trimmed : null;
}

function parseUrlFragment(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.length < 3 || trimmed.length > 200) return null;
  if (!trimmed.toLowerCase().startsWith("url(") || !trimmed.endsWith(")")) return null;
  let inner = trimmed.slice(4, -1).trim();
  const quote = inner.charAt(0);
  if ((quote === "\"" || quote === "'") && inner.endsWith(quote)) inner = inner.slice(1, -1).trim();
  if (!inner.startsWith("#")) return null;
  const fragmentId = inner.slice(1);
  return fragmentIdPattern.test(fragmentId) ? fragmentId : null;
}

function isRgbChannel(token: string): boolean {
  if (token.endsWith("%")) return isPercentage(token);
  return /^\d{1,3}$/.test(token) && Number(token) <= 255;
}

function isAlphaChannel(token: string): boolean {
  if (token.endsWith("%")) return isPercentage(token);
  if (!decimalPattern.test(token)) return false;
  const parsed = Number(token);
  return parsed >= 0 && parsed <= 1;
}

function sanitizeColorFunction(value: string): string | null {
  const match = colorFunctionPattern.exec(value);
  if (match === null) return null;
  const kind = match[1];
  const tokens = match[2].replace(/\//g, " ").split(splitPattern).filter((token) => token.length > 0);
  if (tokens.length !== 3 && tokens.length !== 4) return null;
  if (kind === "rgb" || kind === "rgba") {
    if (!tokens.slice(0, 3).every(isRgbChannel)) return null;
  } else if (!cssHuePattern.test(tokens[0]) || !isPercentage(tokens[1]) || !isPercentage(tokens[2])) {
    return null;
  }
  if (tokens.length === 4 && !isAlphaChannel(tokens[3])) return null;
  return `${kind}(${tokens.join(", ")})`;
}

function sanitizePaint(value: string, ids: Map<string, string> | null): string | null {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > 512) return null;
  const lowered = trimmed.toLowerCase();
  if (lowered === "none" || lowered === "currentcolor" || lowered === "transparent") return lowered;
  if (trimmed.startsWith("#")) {
    return /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(trimmed) ? lowered : null;
  }
  if (lowered.startsWith("url(")) {
    if (ids === null) return null;
    const fragmentId = parseUrlFragment(trimmed);
    const mapped = fragmentId === null ? undefined : ids.get(fragmentId);
    return mapped === undefined ? null : `url(#${mapped})`;
  }
  if (trimmed.startsWith("var(")) return paintVariables.has(trimmed) ? trimmed : null;
  if (namedColors.has(lowered)) return lowered;
  if (lowered.startsWith("rgb(") || lowered.startsWith("rgba(") || lowered.startsWith("hsl(") || lowered.startsWith("hsla(")) {
    return sanitizeColorFunction(lowered);
  }
  return null;
}

function sanitizeCssLength(value: string): string | null {
  const trimmed = value.trim();
  return trimmed.length > 0 && trimmed.length <= 64 && cssLengthPattern.test(trimmed) ? trimmed : null;
}

function sanitizeMargin(value: string): string | null {
  const tokens = value.trim().split(whitespaceSplitPattern);
  if (tokens.length === 0 || tokens.length > 4) return null;
  return tokens.every((token) => token.toLowerCase() === "auto" || sanitizeCssLength(token) !== null)
    ? tokens.join(" ")
    : null;
}

function sanitizeVerticalAlign(value: string): string | null {
  const keyword = canonicalKeyword(value, ["baseline", "middle", "top", "bottom", "text-top", "text-bottom", "sub", "super"]);
  return keyword ?? sanitizeCssLength(value);
}

function sanitizeFontWeight(value: string): string | null {
  const normalized = value.trim().toLowerCase();
  if (normalized === "normal" || normalized === "bold" || normalized === "bolder" || normalized === "lighter") {
    return normalized;
  }
  return /^[1-9]00$/.test(normalized) ? normalized : null;
}

function sanitizeClipReference(value: string, ids: Map<string, string>): string | null {
  if (value.trim().toLowerCase() === "none") return "none";
  const fragmentId = parseUrlFragment(value);
  const mapped = fragmentId === null ? undefined : ids.get(fragmentId);
  return mapped === undefined ? null : `url(#${mapped})`;
}

function sanitizeCssValue(property: string, value: string, ids: Map<string, string>): string | null {
  switch (property) {
    case "fill": case "stroke": return sanitizePaint(value, ids);
    case "fill-rule": case "clip-rule": return canonicalKeyword(value, ["nonzero", "evenodd"]);
    case "stroke-linecap": return canonicalKeyword(value, ["butt", "round", "square"]);
    case "stroke-linejoin": return canonicalKeyword(value, ["miter", "round", "bevel"]);
    case "opacity": case "fill-opacity": case "stroke-opacity": return sanitizeOpacity(value);
    case "stroke-width": case "stroke-dashoffset": case "font-size": return sanitizeCssLength(value);
    case "stroke-dasharray": return sanitizeDashArray(value);
    case "stroke-miterlimit":
      return decimalPattern.test(value.trim()) && Number.isFinite(Number(value)) ? value.trim() : null;
    case "font-weight": return sanitizeFontWeight(value);
    case "font-style": return canonicalKeyword(value, ["normal", "italic", "oblique"]);
    case "font-family": return cssFamilyPattern.test(value.trim()) ? value.trim() : null;
    case "text-anchor": return canonicalKeyword(value, ["start", "middle", "end"]);
    case "clip-path": case "mask": return sanitizeClipReference(value, ids);
    case "display": return canonicalKeyword(value, ["block", "inline"]);
    case "margin": return sanitizeMargin(value);
    case "vertical-align": return sanitizeVerticalAlign(value);
    default: return null;
  }
}

function parseDeclarations(input: string, ids: Map<string, string>): string[] | null {
  if (input.length > 16384) return null;
  const declarations: string[] = [];
  let index = 0;
  while (index < input.length) {
    while (index < input.length && (input.charAt(index) === ";" || /\s/.test(input.charAt(index)))) index += 1;
    if (index >= input.length) break;
    const colon = input.indexOf(":", index);
    if (colon < 0) return null;
    const property = input.slice(index, colon).trim().toLowerCase();
    if (!cssProperties.has(property)) return null;
    let end = input.indexOf(";", colon + 1);
    if (end < 0) end = input.length;
    const rawValue = input.slice(colon + 1, end).trim();
    if (rawValue.length === 0 || rawValue.length > 512) return null;
    const normalized = sanitizeCssValue(property, rawValue, ids);
    if (normalized === null) return null;
    declarations.push(`${property}:${normalized}`);
    index = end + 1;
  }
  return declarations.length > 0 ? declarations : null;
}

function sanitizeStyleAttribute(value: string, ids: Map<string, string>): string | null {
  const declarations = parseDeclarations(value, ids);
  return declarations === null ? null : declarations.join(";");
}

function sanitizeClassTokens(value: string): string | null {
  const trimmed = value.trim();
  if (trimmed.length === 0) return null;
  const tokens: string[] = [];
  for (const token of trimmed.split(whitespaceSplitPattern)) {
    if (token.length === 0) continue;
    if (token.toLowerCase().startsWith(scopeClassPrefix)) continue;
    if (!classTokenPattern.test(token)) continue;
    if (tokens.includes(token)) continue;
    if (tokens.length >= maxClassTokens) return null;
    tokens.push(token);
  }
  return tokens.length > 0 ? tokens.join(" ") : null;
}

function readClassAttribute(source: XmlLikeNode): string | null {
  for (const attribute of nodeItems(source.attributes)) {
    const attributeNamespace = attribute.namespaceURI ?? null;
    if (attributeNamespace !== null && attributeNamespace !== "") continue;
    if ((attribute.localName ?? attribute.name) === "class") return attribute.value ?? null;
  }
  return null;
}

function resolveRootClass(sourceRoot: XmlLikeNode, scope: string): string {
  const tokens: string[] = [];
  const rawClass = readClassAttribute(sourceRoot);
  if (rawClass !== null) {
    const sanitized = sanitizeClassTokens(rawClass);
    if (sanitized !== null) tokens.push(...sanitized.split(" "));
  }
  tokens.push(`${scopeClassPrefix}${scope}`);
  return tokens.join(" ");
}

function themeStyleSheet(scope: string, fixedInk: boolean): string {
  const rootSelector = `.${scopeClassPrefix}${scope}`;
  const ink = fixedInk ? "fill:#000;stroke:none" : "fill:var(--glyph_fill,var(--typst-math-fill,currentColor));stroke:var(--glyph_stroke,var(--typst-math-stroke,currentColor))";
  // Typst 的正文文字是 <g class="typst-text" fill="#000"><use ...>，只给 defs 里的
  // outline_glyph 上色不够：g/use 的 presentation attribute 会把黑色带到实际字形。
  const textInk = fixedInk ? "fill:#000!important;stroke:none!important" : "fill:var(--glyph_fill,var(--typst-math-fill,currentColor))!important;stroke:none!important";
  const shapeStroke = fixedInk ? "stroke:#000!important" : "stroke:var(--glyph_stroke,var(--typst-math-stroke,currentColor))!important";
  const shapeFill = fixedInk ? "fill:#000!important" : "fill:var(--glyph_fill,var(--typst-math-fill,currentColor))!important";
  return `${rootSelector}{fill:none}` +
    `${rootSelector} .outline_glyph path,${rootSelector} path.outline_glyph{${ink}}` +
    `${rootSelector} .typst-text,${rootSelector} .typst-text use{${textInk}}` +
    `${rootSelector} .typst-shape{${shapeStroke}}` +
    `${rootSelector} .typst-shape[fill]:not([fill="none"]){${shapeFill}}`;
}

function sanitizeAttributeValue(name: string, value: string, ids: Map<string, string>): string | null {
  if (lengthAttributes.has(name)) {
    const trimmed = value.trim();
    return trimmed.length > 0 && trimmed.length <= 128 && lengthPattern.test(trimmed) ? trimmed : null;
  }
  const keywords = keywordAttributes[name];
  if (keywords !== undefined) return canonicalKeyword(value, keywords);
  switch (name) {
    case "style": return sanitizeStyleAttribute(value, ids);
    case "fill": case "stroke": return sanitizePaint(value, ids);
    case "stop-color": return sanitizePaint(value, null);
    case "clip-path": case "mask": return sanitizeClipReference(value, ids);
    case "fill-opacity": case "stroke-opacity": case "stop-opacity": case "opacity": return sanitizeOpacity(value);
    case "stroke-dasharray": return sanitizeDashArray(value);
    case "stroke-miterlimit": case "pathLength":
      return decimalPattern.test(value.trim()) && Number.isFinite(Number(value)) ? value.trim() : null;
    case "viewBox": return sanitizeViewBox(value);
    case "data-width": case "data-height": {
      const trimmed = value.trim();
      return decimalPattern.test(trimmed) && Number.isFinite(Number(trimmed)) && Number(trimmed) >= 0 ? trimmed : null;
    }
    case "data-typst-theme": return dataThemePattern.test(value) ? value : null;
    case "data-render-typst": return renderKeyPattern.test(value) ? value : null;
    case "data-tid": return testIdPattern.test(value) ? value : null;
    case "data-hint": return value.length <= 512 ? value : null;
    case "data-page-width": case "data-page-height": {
      const trimmed = value.trim();
      return decimalPattern.test(trimmed) && Number.isFinite(Number(trimmed)) && Number(trimmed) >= 0 ? trimmed : null;
    }
    case "type": return tokenPattern.test(value) ? value : null;
    case "d": return value.length > 0 && pathDataPattern.test(value) ? value.trim() : null;
    case "transform": case "gradientTransform": return sanitizeTransform(value);
    case "preserveAspectRatio": {
      const trimmed = value.trim();
      return trimmed.length <= 64 && preserveAspectRatioPattern.test(trimmed) ? trimmed : null;
    }
    case "offset": return sanitizeOpacity(value);
    case "font-family": return cssFamilyPattern.test(value.trim()) ? value.trim() : null;
    case "font-weight": return sanitizeFontWeight(value);
    default: return null;
  }
}

function mapFragmentReference(state: BuildState, value: string): string | null {
  if (value.length < 2 || value.length > 129 || value.charCodeAt(0) !== 0x23) return null;
  const mapped = state.ids.get(value.slice(1));
  return mapped === undefined ? null : mapped;
}

/**
 * 图片 href 白名单：只允许**内嵌**的位图 data URI（base64）与片段引用。
 * 拒绝：http/https/file/相对路径/javascript/其它 data 类型——这也保证导出与渲染都不会发起网络请求。
 */
const embeddedImagePattern = /^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=\s]+$/i;
function applyImageHref(
  target: SvgSanitizerOutputElement, namespaceURI: string | null,
  qualifiedName: string, value: string, state: BuildState,
): boolean {
  const trimmed = value.trim();
  if (embeddedImagePattern.test(trimmed)) {
    target.setAttributeNS(namespaceURI, qualifiedName, trimmed);
    if (namespaceURI === xlinkNamespace) state.usesXlink = true;
    return true;
  }
  return applyFragmentReference(target, namespaceURI, qualifiedName, value, state);
}

function applyFragmentReference(
  target: SvgSanitizerOutputElement, namespaceURI: string | null,
  qualifiedName: string, value: string, state: BuildState,
): boolean {
  const mapped = mapFragmentReference(state, value);
  if (mapped === null) return false;
  target.setAttributeNS(namespaceURI, qualifiedName, `#${mapped}`);
  if (namespaceURI === xlinkNamespace) state.usesXlink = true;
  return true;
}

function copyAttributes(source: XmlLikeNode, target: SvgSanitizerOutputElement, state: BuildState, isRoot: boolean): void {
  // 当前元素是 <image> 吗？决定 href 走"内嵌图片白名单"还是"片段引用"。
  const isImageElement = (source.localName ?? "") === "image";
  for (const attribute of nodeItems(source.attributes)) {
    const attributeNamespace = attribute.namespaceURI ?? null;
    if (attributeNamespace === xmlnsNamespace) continue;
    const localName = attribute.localName ?? attribute.name;
    const value = typeof attribute.value === "string" ? attribute.value : "";
    if (value.length > state.limits.maxAttributeValueLength) { state.removedAttributes += 1; continue; }
    if (isEventAttributeName(localName)) { state.removedAttributes += 1; continue; }
    if (isRoot && (attributeNamespace === null || attributeNamespace === "") && localName === "class") continue;
    if (attributeNamespace === xlinkNamespace) {
      const applies = localName === "href" && (isImageElement
        ? applyImageHref(target, xlinkNamespace, "xlink:href", value, state)
        : applyFragmentReference(target, xlinkNamespace, "xlink:href", value, state));
      if (!applies) state.removedAttributes += 1;
      continue;
    }
    if (attributeNamespace !== null && attributeNamespace !== "") { state.removedAttributes += 1; continue; }
    if(state.typstStaticPage&&(localName==='data-tid'||localName==='data-hint'))continue;
    if(state.typstStaticPage&&isRoot&&localName==='style'&&value==='overflow: visible;'){
      target.setAttribute('overflow','visible');continue;
    }
    if (!allowedAttributes.has(localName)) { state.removedAttributes += 1; continue; }
    if (localName === "href") {
      // The renderer emits some blank glyph uses without any definition (e.g. spaces).
      // In an isolated SVG these paint nothing; never accept external refs or refs to removed IDs.
      if(state.typstStaticPage&&source.localName==='use'&&/^#g[A-Za-z0-9+/_-]{5,32}$/.test(value)&&!state.observedIds.has(value.slice(1)))continue;
      const applies = isImageElement
        ? applyImageHref(target, null, "href", value, state)
        : applyFragmentReference(target, null, "href", value, state);
      if (!applies) state.removedAttributes += 1;
      continue;
    }
    if (localName === "id") {
      const mapped = state.ids.get(value);
      if (mapped === undefined || state.claimedIds.has(value)) { state.removedAttributes += 1; continue; }
      state.claimedIds.add(value);
      target.setAttribute("id", mapped);
      continue;
    }
    if (localName === "class") {
      const sanitizedClass = sanitizeClassTokens(value);
      if (sanitizedClass === null) state.removedAttributes += 1;
      else target.setAttribute("class", sanitizedClass);
      continue;
    }
    const sanitized = sanitizeAttributeValue(localName, value, state.ids);
    if (sanitized === null) { state.removedAttributes += 1; continue; }
    target.setAttribute(localName, sanitized);
  }
}

function countElementNodes(node: XmlLikeNode): number {
  let count = node.nodeType === 1 ? 1 : 0;
  for (const child of nodeItems(node.childNodes)) count += countElementNodes(child);
  return count;
}

function staticTypstOverlay(node:XmlLikeNode,isRootChild:boolean):boolean {
  if(node.namespaceURI!==svgNamespace)return false;
  const attrs=nodeItems(node.attributes).filter(attr=>attr.namespaceURI!==xmlnsNamespace);
  const children=nodeItems(node.childNodes);
  if(isRootChild&&node.localName==='style')return attrs.length===1&&attrs[0]?.name==='type'&&attrs[0].value==='text/css'&&
    children.every(child=>(child.nodeType===3||child.nodeType===4)&&!(child.data??'').trim());
  if(node.localName!=='foreignObject'||attrs.length!==4||!['x','y','width','height'].every(key=>attrs.some(attr=>
    !attr.namespaceURI&&attr.name===key&&decimalPattern.test(attr.value)))||children.length!==1)return false;
  const div=children[0]!;
  if(div.namespaceURI!=='http://www.w3.org/1999/xhtml'||div.localName!=='div')return false;
  const divAttrs=nodeItems(div.attributes).filter(attr=>attr.namespaceURI!==xmlnsNamespace);
  return divAttrs.length===2&&divAttrs.some(attr=>!attr.namespaceURI&&attr.name==='class'&&attr.value==='tsel')&&
    divAttrs.some(attr=>!attr.namespaceURI&&attr.name==='style'&&/^font-size: \d+(?:\.\d+)?px$/.test(attr.value))&&
    nodeItems(div.childNodes).every(child=>child.nodeType===3);
}

function buildNode(source: XmlLikeNode, target: SvgSanitizerOutputElement, state: BuildState,isRootChild=false): void {
  if (source.nodeType === 3 || source.nodeType === 4) {
    const text = source.data ?? "";
    if (text.length > 0) target.appendChild(state.document.createTextNode(text));
    return;
  }
  if (source.nodeType !== 1) return;
  const localName = source.localName ?? "";
  if(state.typstStaticPage&&staticTypstOverlay(source,isRootChild))return;
  if ((source.namespaceURI ?? null) !== svgNamespace || !allowedChildElements.has(localName)) {
    state.removedElements += countElementNodes(source);
    return;
  }
  const element = state.document.createElementNS(svgNamespace, localName);
  copyAttributes(source, element, state, false);
  for (const child of nodeItems(source.childNodes)) buildNode(child, element, state);
  target.appendChild(element);
}

function createTrustedThemeStyle(state: BuildState): SvgSanitizerOutputElement {
  const element = state.document.createElementNS(svgNamespace, "style");
  element.appendChild(state.document.createTextNode(themeStyleSheet(state.scope,state.themeStyle==="static-ink")));
  return element;
}

function buildRoot(sourceRoot: XmlLikeNode, state: BuildState): SvgSanitizerOutputElement {
  const root = state.document.documentElement;
  if (root === null) abort("dom-construction-unavailable");
  root.setAttribute("class", resolveRootClass(sourceRoot, state.scope));
  copyAttributes(sourceRoot, root, state, true);
  if (state.themeStyle!=="none") root.appendChild(createTrustedThemeStyle(state));
  for (const child of nodeItems(sourceRoot.childNodes)) buildNode(child, root, state,true);
  if (state.usesXlink) root.setAttributeNS(xmlnsNamespace, "xmlns:xlink", xlinkNamespace);
  return root;
}

function parseSource(parser: SvgSanitizerParser, source: string): XmlLikeDocument {
  let parsed: XmlLikeDocument | null = null;
  try {
    parsed = parser.parseFromString(source, "image/svg+xml");
  } catch {
    abort("parse-failed");
  }
  if (!parsed) abort("parse-failed");
  return parsed;
}

function validateDocumentEnvelope(document: XmlLikeDocument): void {
  let topLevelElements = 0;
  for (const node of nodeItems(document.childNodes)) {
    if (node.nodeType === 1) topLevelElements += 1;
    else if (node.nodeType === 7) abort("processing-instruction-forbidden");
  }
  if (topLevelElements > 1) abort("multiple-roots");
  if (document.doctype) abort("doctype-forbidden");
}

export function sanitizeSvg(source: string, options: SvgSanitizerOptions = {}): SvgSanitizeResult {
  try {
    return sanitizeOrThrow(source, options);
  } catch (error) {
    if (error instanceof SvgSanitizeAbort) return { ok: false, reason: error.reason, detail: error.detail };
    return { ok: false, reason: "internal-error", detail: null };
  }
}

function sanitizeOrThrow(source: string, options: SvgSanitizerOptions): SvgSanitizeSuccess {
  if (typeof source !== "string") abort("invalid-source");
  const limits = resolveLimits(options.limits);
  validateSource(source, limits.maxSourceBytes);
  preflightActiveContent(source);
  const nativeDom = options.parserFactory === undefined && options.serializerFactory === undefined;
  const parser = options.parserFactory === undefined ? createDefaultParser() : options.parserFactory();
  if (!parser || typeof parser.parseFromString !== "function") abort("dom-parser-unavailable");
  const scope = resolveScopeToken(options);
  const parsedDocument = parseSource(parser, source);
  validateDocumentEnvelope(parsedDocument);
  const rootNode = parsedDocument.documentElement;
  if (!rootNode) abort("root-missing");
  const rootName = rootNode.localName ?? "";
  if (rootName === "parsererror") abort("parse-failed");
  if (rootName !== "svg") abort("root-not-svg");
  if ((rootNode.namespaceURI ?? null) !== svgNamespace) abort("root-namespace-invalid");
  const {ids,observedIds}=analyzeTree(rootNode,limits,scope);
  const implementation = parsedDocument.implementation;
  if (!implementation || typeof implementation.createDocument !== "function") abort("dom-construction-unavailable");
  let outputDocument: SvgSanitizerOutputDocument | null = null;
  try {
    outputDocument = implementation.createDocument(svgNamespace, "svg", null);
  } catch {
    abort("dom-construction-unavailable");
  }
  if (!outputDocument || typeof outputDocument.createElementNS !== "function" || typeof outputDocument.createTextNode !== "function") {
    abort("dom-construction-unavailable");
  }
  const state: BuildState = {
    document: outputDocument, ids, claimedIds: new Set(), scope, themeStyle:options.themeStyle??"dynamic",
    removedElements: 0, removedAttributes: 0, limits, usesXlink: false, typstStaticPage:options.typstStaticPage===true,observedIds,
  };
  const outputRoot = buildRoot(rootNode, state);
  const serializer = options.serializerFactory === undefined ? createDefaultSerializer() : options.serializerFactory();
  if (!serializer || typeof serializer.serializeToString !== "function") abort("xml-serializer-unavailable");
  let svg = "";
  try {
    svg = serializer.serializeToString(outputRoot);
  } catch {
    abort("serialize-failed");
  }
  if (typeof svg !== "string") abort("serialize-failed");
  return {
    ok: true,
    svg,
    element: nativeDom ? (outputRoot as unknown as SVGSVGElement) : undefined,
    removedElements: state.removedElements,
    removedAttributes: state.removedAttributes,
  };
}
