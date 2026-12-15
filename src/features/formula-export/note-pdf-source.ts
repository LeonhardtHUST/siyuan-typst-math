import { throwIfAborted } from "../../libs/abort-compat.ts";
import { defaultSvgLayoutUnitsPerEm } from "../../renderer/svg-layout.ts";
import { sha256Hex } from "../../typst/runtime-assets.ts";
import { protocolLimits } from "../../typst/worker-protocol.ts";
import type { DocumentDependency, DocumentDependencies } from "../typst-document/dependencies.ts";
import { isSerializedPortableDocument, isSerializedPortableImageSource, readPdfTargets, type PackagedDocument } from "./document-export-files.ts";
import { FormulaExportFailure, runWithExportSignal } from "./document-export-job.ts";

export type GeneratedNotePdfInput = Readonly<{ report: PackagedDocument["report"]; filename: string }>;
type Payload = Readonly<{ source: string; resources: DocumentDependencies }>;
const generated = new WeakMap<GeneratedNotePdfInput, Payload>();

/** Read only our own generated credential. No caller receives the backing resource bytes. */
export function readGeneratedNotePdf(input: unknown): Payload | null {
  const payload = input !== null && typeof input === "object" ? generated.get(input as GeneratedNotePdfInput) : undefined;
  if (!payload) return null;
  return Object.freeze({source: payload.source, resources: Object.freeze(payload.resources.map(resource =>
    Object.freeze({...resource, bytes: resource.bytes.slice()})))});
}

const htmlNs = "http://www.w3.org/1999/xhtml";
const mathNs = "http://www.w3.org/1998/Math/MathML";
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", {fatal: true});
const maxArtifactBytes = 96 * 1024 * 1024; // portable serializer's materialized ceiling
const maxFileBytes = Math.min(2 * 1024 * 1024, protocolLimits.maxResourceBytes);
const maxResourceBytes = Math.min(8 * 1024 * 1024, protocolLimits.maxTotalResourceBytes);
const maxFiles = Math.min(64, protocolLimits.maxResources);
const maxNodes = 40_000;
const maxDepth = 48;
const asciiWhitespace = /^[\t\n\f\r ]*$/;

// Do not use JSON.stringify: its \uXXXX syntax is not Typst's \u{...}.
// No saved markup is emitted into Typst content blocks or code expressions.
function literal(value: string): string {
  if (value.length > protocolLimits.maxSourceBytes) throw new FormulaExportFailure("budget");
  return `"${value.replace(/["\\\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, char =>
    char === '"' || char === "\\" ? `\\${char}` : `\\u{${char.charCodeAt(0).toString(16)}}`)}"`;
}
const text = (value: string) => `text(${literal(value)})`;
const raw = (value: string, block = false) => `raw(${literal(value)}, block: ${block})`;

/** Typst 0.13 raw blocks do not soft-wrap. Bound line width without dropping code points. */
function wrapRawBlock(value: string): string {
  const parts: string[] = [];
  let columns = 0;
  for (const char of value) {
    if (char === "\n" || char === "\r") {
      parts.push(char); columns=0; continue;
    }
    const width = char === "\t" ? 8 : char.codePointAt(0)! > 0x7f ? 2 : 1;
    if (columns + width > 60) { parts.push("\n"); columns=0; }
    parts.push(char); columns+=width;
  }
  return parts.join("");
}
const compactSpace = (value: string) => value.replace(/[\t\n\f\r ]+/g, " ");
const isElement = (node: Node): node is Element => node.nodeType === 1;
const isHtml = (node: Element, name: string) => node.namespaceURI === htmlNs && node.localName === name;
const blank = (node: Node) => node.nodeType === 8 || node.nodeType === 3 && asciiWhitespace.test(node.nodeValue ?? "");
const children = (node: Node) => Array.from(node.childNodes);

// All document settings and callable names are authored here. Only typed strings
// and constrained, generated numbers are inserted into the program.
const header = `#set page(paper: "a4", margin: 20mm)
#set text(font: ("Libertinus Serif", "Noto Serif CJK SC"), size: 11pt)
#set par(leading: 0.65em)
`;
const wrappers = new Map([
  ["strong", "strong"], ["b", "strong"], ["em", "emph"], ["i", "emph"], ["cite", "emph"], ["dfn", "emph"],
  ["var", "emph"], ["u", "underline"], ["ins", "underline"], ["s", "strike"], ["del", "strike"],
  ["mark", "highlight"], ["sup", "super"], ["sub", "sub"], ["q", "quote"],
]);
const flow = new Set(["div", "article", "section", "main", "figure", "figcaption", "aside", "header", "footer", "nav"]);
const ignoredTags = new Set(["script", "style", "template", "iframe", "object", "embed", "audio", "video", "canvas"]);
const codeTags = new Set(["pre", "code", "kbd", "samp"]);
const tableFlowOnly = new Set(["pre", "img", "table", "ul", "ol", "blockquote"]);

function needsFullWidth(cell: Element): boolean {
  const stack = children(cell);
  let visited = 0;
  while (stack.length) {
    if (++visited > maxNodes) throw new FormulaExportFailure("budget");
    const node = stack.pop()!;
    if (!isElement(node)) continue;
    if (node.namespaceURI === mathNs || tableFlowOnly.has(node.localName)) return true;
    for (const child of children(node)) stack.push(child);
  }
  return false;
}

function size(width: number, height: number) {
  return width > 0 && height > 0 && width <= 8192 && height <= 8192 && width * height <= 24_000_000
    ? {width, height} : null;
}

/** Lightweight format/dimension fence in addition to the packager's raster check. */
function rasterSize(kind: "png" | "jpg", bytes: Uint8Array<ArrayBuffer>) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (kind === "png") {
    if (bytes.length < 45 || view.getUint32(0) !== 0x89504e47 || view.getUint32(4) !== 0x0d0a1a0a ||
        view.getUint32(8) !== 13 || view.getUint32(12) !== 0x49484452) return null;
    let data = false;
    for (let offset = 8, chunks = 0; offset + 12 <= bytes.length && chunks++ < 4096;) {
      const length = view.getUint32(offset), tag = view.getUint32(offset + 4);
      const end = offset + 12 + length;
      if (end > bytes.length || tag === 0x6163544c || tag === 0x6663544c || tag === 0x66644154) return null; // APNG
      if (tag === 0x49444154 && length > 0) data = true;
      if (tag === 0x49454e44) return data && length === 0 && end === bytes.length
        ? size(view.getUint32(16), view.getUint32(20)) : null;
      offset = end;
    }
    return null;
  }
  if (bytes.length < 20 || view.getUint16(0) !== 0xffd8 || view.getUint16(bytes.length - 2) !== 0xffd9) return null;
  let dimensions: ReturnType<typeof size> = null;
  for (let offset = 2; offset + 4 < bytes.length;) {
    if (bytes[offset++] !== 0xff) return null;
    while (bytes[offset] === 0xff) offset++;
    const marker = bytes[offset++];
    if (offset + 2 > bytes.length) return null;
    const length = view.getUint16(offset);
    if (length < 2 || offset + length > bytes.length) return null;
    if (marker === 0xda) return length >= 6 && offset + length < bytes.length - 2 ? dimensions : null;
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (dimensions || length < 8 || bytes[offset + 2] !== 8) return null;
      dimensions = size(view.getUint16(offset + 5), view.getUint16(offset + 3));
    }
    offset += length;
  }
  return null;
}

function svgUsable(bytes: Uint8Array<ArrayBuffer>): boolean {
  // This is not a sanitizer: provenance is mandatory. The serializer already
  // removed active/foreign nodes and all nonlocal references. The stricter PDF
  // subset also avoids nested raster decodes (including animation) inside SVG.
  try {
    const xml = decoder.decode(bytes);
    return /^<svg[\s>]/.test(xml) && !/<(?:[\w.-]+:)?(?:foreignObject|image)\b/i.test(xml);
  } catch { return false; }
}

type ResourceKind = "svg" | "png" | "jpg";
type ImageError = "pdf-image-unavailable" | "pdf-image-format" | "pdf-image-budget";
type ImageResource = Readonly<{ path: string; kind: ResourceKind; width?: number; height?: number }>;
const imageMimes = new Map<string, ResourceKind>([["svg+xml", "svg"], ["png", "png"], ["jpeg", "jpg"]]);

const operatorClass = new Map([..."+-−±∓×÷⋅·∗∪∩"].map(op => [op, "binary"]));
for (const op of "=≠<≤>≥∼≈≡∈∉⊂⊆→↔") operatorClass.set(op, "relation");
for (const op of "([{⟨") operatorClass.set(op, "opening");
for (const op of ")]}⟩") operatorClass.set(op, "closing");
for (const op of ",;") operatorClass.set(op, "punctuation");

function simpleMath(root: Element): string | null {
  let count = 0;
  const tokenTags = new Set(["mi", "mn", "mo", "mtext"]);
  function convert(node: Element, depth: number): string | null {
    if (++count > 128 || depth > 16 || node.namespaceURI !== mathNs) return null;
    const tag = node.localName, token = tokenTags.has(tag);
    const variant = node.getAttribute("mathvariant");
    for (const {localName, value} of Array.from(node.attributes)) {
      if ((tag === "math" && (localName === "xmlns" && value === mathNs || localName === "display" && /^(?:block|inline)$/.test(value))) ||
          (token && localName === "mathvariant" && /^(?:normal|italic|bold)$/.test(value)) ||
          (tag === "mo" && localName === "stretchy" && value === "false")) continue;
      return null;
    }
    const nodes = children(node);
    if (token) {
      if (nodes.some(child => child.nodeType !== 3)) return null;
      const value = node.textContent ?? "";
      if (value.length > 128) return null;
      const arg = text(value);
      if (tag === "mo") {
        const cls = operatorClass.get(value);
        // Unknown operators (e.g. integrals/variable-size delimiters) retain TeX
        // instead of pretending to map limits, stretch, or spacing correctly.
        return cls && variant === null ? `math.class(${literal(cls)}, ${arg})` : null;
      }
      if (tag === "mtext" || variant === "normal") return `math.upright(${arg})`;
      if (variant === "bold") return `math.bold(${arg})`;
      if ((tag === "mi" && Array.from(value).length === 1) || variant === "italic") return `math.italic(${arg})`;
      return arg;
    }
    const content = nodes.filter(child => !blank(child));
    if (!content.every(isElement)) return null;
    const presentation = tag === "semantics" ? content.filter(child => !(child.namespaceURI === mathNs && child.localName === "annotation")) : content;
    if (tag === "semantics" && presentation.length !== 1) return null;
    if (!["math", "semantics", "mrow", "mfrac", "msqrt", "mroot", "msup", "msub", "msubsup"].includes(tag)) return null;
    const mapped: string[] = [];
    for (const child of presentation) {
      const code = convert(child, depth + 1);
      if (code === null) return null;
      mapped.push(code);
    }
    const combined = mapped.length ? mapped.join(" + ") : "[]";
    const [a, b, c] = mapped;
    const n = mapped.length;
    switch (tag) {
      case "math": case "semantics": case "mrow": return `(${combined})`;
      case "msqrt": return n ? `math.sqrt(${combined})` : null;
      case "mfrac": return n === 2 ? `math.frac(${a}, ${b})` : null;
      case "mroot": return n === 2 ? `math.root(${b}, ${a})` : null;
      case "msup": return n === 2 ? `math.attach(${a}, t: ${b})` : null;
      case "msub": return n === 2 ? `math.attach(${a}, b: ${b})` : null;
      case "msubsup": return n === 3 ? `math.attach(${a}, b: ${b}, t: ${c})` : null;
      default: return null;
    }
  }
  return convert(root, 0);
}

export async function prepareNotePdfSource(document: Document, artifact: PackagedDocument, signal: AbortSignal): Promise<GeneratedNotePdfInput> {
  throwIfAborted(signal);
  if (!isSerializedPortableDocument(artifact)) throw new FormulaExportFailure("context");
  if (artifact.blob.size > maxArtifactBytes) throw new FormulaExportFailure("budget");
  const html = await runWithExportSignal(signal, () => artifact.blob.text());
  throwIfAborted(signal);
  const template = document.createElement("template");
  // Do not append/adopt nodes, create an image, consult resolved URLs, or copy CSS.
  // If Trusted Types disallows this sink, let preparation fail rather than bypassing it.
  template.innerHTML = html;
  const top = Array.from(template.content.children);
  const mains = top.filter(node => isHtml(node, "main")), titles = top.filter(node => isHtml(node, "title"));
  if (mains.length !== 1 || titles.length !== 1) throw new FormulaExportFailure("presentation");
  const main = mains[0], title = titles[0].textContent ?? "";
  const targets = readPdfTargets(artifact);
  const bookmarks = new Map<string, (typeof targets)[number][]>();
  for (const target of targets) {
    const group = bookmarks.get(target.id) ?? [];
    group.push(target);
    bookmarks.set(target.id, group);
  }
  const chunks: string[] = [];
  const resources: DocumentDependency[] = [];
  const layouts: PackagedDocument["report"]["failures"][number][] = [];
  // The packager uses one canonical base64 encoding per MIME. Sharing by
  // registered data URL deduplicates bytes even across different local paths.
  const usedSources = new Map<string, ImageResource | ImageError>();
  const seenIssues = new Map<string, Set<string>>();
  let sourceBytes = 0, resourceBytes = 0, nodes = 0;

  function emit(fragment: string) {
    if (sourceBytes + fragment.length > protocolLimits.maxSourceBytes) throw new FormulaExportFailure("budget");
    sourceBytes += encoder.encode(fragment).byteLength;
    if (sourceBytes > protocolLimits.maxSourceBytes) throw new FormulaExportFailure("budget");
    chunks.push(fragment);
  }
  function report(id: string, code: string) {
    const codes = seenIssues.get(id) ?? new Set<string>();
    if (codes.has(code)) return;
    codes.add(code); seenIssues.set(id, codes);
    layouts.push(Object.freeze({id, code}));
  }

  async function register(src: string): Promise<ImageResource | ImageError> {
    if (!isSerializedPortableImageSource(artifact, src)) return "pdf-image-unavailable";
    const prior = usedSources.get(src);
    if (prior) return prior;
    const prefix = /^data:image\/(svg\+xml|png|jpeg|gif|webp);base64,/.exec(src);
    const kind = prefix && imageMimes.get(prefix[1]);
    if (!kind) return "pdf-image-format";
    const encodedLength = src.length - prefix[0].length;
    const padding = src.endsWith("==") ? 2 : src.endsWith("=") ? 1 : 0;
    const length = encodedLength / 4 * 3 - padding;
    let result: ImageResource | ImageError = "pdf-image-format";
    if (encodedLength % 4 !== 0 || length <= 0) return result;
    if (length > maxFileBytes || resources.length >= maxFiles || resourceBytes + length > maxResourceBytes) {
      result = "pdf-image-budget";
    } else {
      let bytes: Uint8Array<ArrayBuffer> | null = null;
      try {
        const binary = atob(src.slice(prefix[0].length));
        if (binary.length === length) bytes = Uint8Array.from(binary, c => c.charCodeAt(0));
      } catch { /* Refuse malformed data without passing it to the Worker. */ }
      if (bytes) {
        const dimensions = kind === "svg" ? null : rasterSize(kind, bytes);
        if (dimensions || kind === "svg" && svgUsable(bytes)) {
          const sha256 = await runWithExportSignal(signal, () => sha256Hex(bytes.buffer));
          throwIfAborted(signal);
          result = {path: `pdf-assets/a${resources.length + 1}.${kind}`, kind, ...dimensions};
          resources.push(Object.freeze({path: result.path, role: "asset", bytes, sha256}));
          resourceBytes += bytes.byteLength;
        }
      }
    }
    usedSources.set(src, result);
    return result;
  }

  async function image(node: Element, id: string, displayMath: boolean) {
    const alt = node.getAttribute("alt") ?? "";
    const resource = await register(node.getAttribute("src") ?? "");
    if (typeof resource === "string") {
      report(id, resource);
      emit(`#text("[Image unavailable: ")#${text(alt)}#text("]")`);
      return;
    }
    const {path, kind, width, height} = resource;
    if (kind !== "svg") {
      const w = Math.min(width! * 0.75, 400, 450 * width! / height!);
      emit(`#box[#image(${literal(path)}, width: ${Math.max(w, 0.01).toFixed(3)}pt, alt: ${literal(alt)})]`);
      return;
    }
    const w = Number(node.getAttribute("width")), h = Number(node.getAttribute("height"));
    if (!(w > 0 && w <= 100_000 && h > 0 && h <= 100_000)) {
      report(id, "pdf-image-sizing");
      emit(`#box[#image(${literal(path)}, width: 3em, alt: ${literal(alt)})]`);
      return;
    }
    const scale = Math.min(1, (displayMath ? 40 : 30) * defaultSvgLayoutUnitsPerEm / w,
      (displayMath ? 34 : 18) * defaultSvgLayoutUnitsPerEm / h);
    if (scale < 1) report(id, "pdf-image-sizing");
    const widthEm = Math.max(0.001, scale * w / defaultSvgLayoutUnitsPerEm).toFixed(4);
    const spec = `#image(${literal(path)}, width: ${widthEm}em, alt: ${literal(alt)})`;
    const style = node.getAttribute("style") ?? "";
    const offset = /(?:^|;)vertical-align:(-?\d+(?:\.\d+)?)em$/.exec(style);
    const descent = offset ? -Number(offset[1]) * scale : 0;
    if (!displayMath && Math.abs(descent) > 4) report(id, "pdf-image-sizing");
    const baseline = Math.max(-4, Math.min(4, descent)).toFixed(4);
    emit(displayMath ? `#align(center)[${spec}]\n` : `#box(baseline: ${baseline}em)[${spec}]`);
  }

  function math(node: Element, id: string, display: boolean) {
    const converted = simpleMath(node);
    if (converted !== null) { emit(`#math.equation(block: ${display}, ${converted})`); return; }
    report(id, "pdf-math-source");
    const semantics = children(node).find(child => isElement(child) && child.namespaceURI === mathNs && child.localName === "semantics");
    const annotation = semantics && children(semantics).find(child => isElement(child) && child.namespaceURI === mathNs &&
      child.localName === "annotation" && child.getAttribute("encoding") === "application/x-tex");
    const source = annotation?.textContent || node.textContent || "[Formula source unavailable]";
    emit(`#${raw(display ? wrapRawBlock(source) : source, display)}`);
  }

  const readChildren = async (node: Node, depth: number, formulaId?: string, displayMath = false) => {
    for (const child of children(node)) await walk(child, depth + 1, formulaId, displayMath);
  };
  async function table(node: Element, depth: number, id: string) {
    const rows: {node: Element; cells: Element[]}[] = [];
    const extra: Node[] = [];
    let structuralLoss = false, hasColumnLayout = false;
    const row = (tr: Element) => {
      const cells: Element[] = [];
      for (const cell of children(tr)) {
        if (isElement(cell) && (isHtml(cell, "td") || isHtml(cell, "th"))) cells.push(cell);
        else if (!blank(cell)) { structuralLoss = true; }
      }
      rows.push({node: tr, cells});
    };
    for (const child of children(node)) {
      if (blank(child)) continue;
      if (isElement(child) && isHtml(child, "tr")) row(child);
      else if (isElement(child) && ["tbody", "thead", "tfoot"].some(name => isHtml(child, name))) {
        if (hasLayout(child)) report(id, "pdf-layout-attributes");
        for (const tr of children(child)) {
          if (isElement(tr) && isHtml(tr, "tr")) row(tr);
          else if (!blank(tr)) structuralLoss = true;
        }
      } else if (isElement(child) && (isHtml(child, "colgroup") || isHtml(child, "col"))) {
        hasColumnLayout = true;
      } else extra.push(child);
    }
    let columns = 0;
    for (const {node: tr, cells} of rows) {
      columns = Math.max(columns, cells.length);
      if (hasLayout(tr)) report(id, "pdf-layout-attributes");
    }
    const linear = structuralLoss || !columns || columns > 8 || rows.length > 64 || columns * rows.length > 256 ||
      rows.some(({cells}) => cells.some(cell => needsFullWidth(cell) ||
        ["rowspan", "colspan"].some(attr => ![null, "1"].includes(cell.getAttribute(attr)))));
    if (linear) { report(id, "pdf-table-linearized"); await readChildren(node, depth); return; }
    if (hasColumnLayout) report(id, "pdf-layout-attributes");
    for (const item of extra) await walk(item, depth + 1);
    emit(`#table(columns: (${"1fr, ".repeat(columns)}), inset: 5pt,\n`);
    for (const {cells} of rows) {
      for (let col = 0; col < columns; col++) {
        emit("[");
        if (cells[col]) await walk(cells[col], depth + 3);
        emit("],\n");
      }
    }
    emit(")\n\n");
  }

  function hasLayout(node: Element) {
    return ["align", "valign", "width", "dir", "lang", "title", "style"].some(name => node.hasAttribute(name));
  }
  async function list(node: Element, depth: number, id: string) {
    const ordered = node.localName === "ol";
    const start = node.getAttribute("start");
    const validStart = start !== null && /^[1-9]\d{0,8}$/.test(start);
    if (ordered && ((start !== null && !validStart) || node.hasAttribute("reversed") ||
        ![null, "1"].includes(node.getAttribute("type")))) report(id, "pdf-list-numbering");
    const items = children(node).filter(child => !blank(child));
    if (!items.length) return;
    if (!items.every(child => isElement(child) && isHtml(child, "li"))) report(id, "pdf-element-as-content");
    emit(ordered ? `#enum(${validStart ? `start: ${Number(start)}, ` : ""}` : "#list(");
    for (const item of items) {
      emit("["); await walk(item, depth + 1); emit("],\n");
    }
    emit(")\n\n");
  }

  async function walk(node: Node, depth: number, formulaId?: string, displayMath = false): Promise<void> {
    const index = ++nodes;
    if (index > maxNodes || depth > maxDepth) throw new FormulaExportFailure("budget");
    // Yield real host turns, not merely microtasks, during long synchronous DOM walks.
    if (index % 256 === 0) await runWithExportSignal(signal, () => new Promise<void>(resolve => setTimeout(resolve, 0)));
    throwIfAborted(signal);
    if (node.nodeType === 3) {
      const value = compactSpace(node.nodeValue ?? "");
      if (value) emit(`#${text(value)}`);
      return;
    }
    if (!isElement(node)) return;
    const tag = node.localName;
    const ownId = node.getAttribute("data-formula-id");
    const id = ownId && /^[\w:-]{1,128}$/.test(ownId) ? ownId : formulaId ?? `pdf-${index}`;
    if (node.namespaceURI === mathNs && tag === "math") {
      math(node, id, displayMath || node.getAttribute("display") === "block"); return;
    }
    if (node.namespaceURI !== htmlNs || ignoredTags.has(tag)) {
      report(id, "pdf-element-as-content"); emit('#text("[Unsupported element]")'); return;
    }
    for (const entry of bookmarks.get(node.getAttribute("id") ?? "") ?? []) {
      // Keep named destinations attached to the start of the exported block.
      // Numbered equations already carry their visible caption in the body.
      emit(`#heading(level: 7)[#${text(entry.title)}]\n`);
      if (entry.kind === "tag") emit(`#block(sticky: true, below: 0.3em, strong(${text(entry.title)}))\n`);
    }
    const formulaBlock = (node.getAttribute("class") ?? "").split(/\s+/).includes("formula--block");
    const inner = () => readChildren(node, depth, ownId ? id : formulaId, formulaBlock || displayMath);
    if (tag === "colgroup" || tag === "col") return; // table() accounts for column layout once
    if (tag !== "img" && hasLayout(node)) report(id, "pdf-layout-attributes");
    if (tag === "img") { await image(node, id, displayMath); return; }
    if (tag === "table") { await table(node, depth, id); return; }
    if (tag === "ol" || tag === "ul") { await list(node, depth, id); return; }
    if (tag === "br" || tag === "wbr") { emit(tag === "br" ? "#linebreak()" : '#text("\\u{200b}")'); return; }
    if (tag === "hr") { emit("\n\n#line(length: 100%, stroke: 0.5pt)\n\n"); return; }
    if (tag === "input" && node.getAttribute("type") === "checkbox" && node.hasAttribute("disabled")) {
      emit(`#${text(node.hasAttribute("checked") ? "[x] " : "[ ] ")}`); return;
    }
    if (tag === "a" && node.hasAttribute("href")) report(id, "pdf-link-as-text");
    if (tag === "li" && node.hasAttribute("value")) report(id, "pdf-list-numbering");
    if (codeTags.has(tag)) {
      // HTML code serialization only has text and explicit line breaks in this
      // subset. Preserve preformatted whitespace and don't evaluate it as Typst.
      const stack: {node: Node; depth: number}[] = [{node, depth}];
      const values: string[] = [];
      let units = 0;
      while (stack.length) {
        const item = stack.pop()!;
        if (++nodes > maxNodes || item.depth > maxDepth) throw new FormulaExportFailure("budget");
        const value = item.node.nodeType === 3 ? item.node.nodeValue ?? "" : isElement(item.node) && isHtml(item.node, "br") ? "\n" : null;
        if (value !== null) {
          units += value.length;
          if (units > protocolLimits.maxSourceBytes) throw new FormulaExportFailure("budget");
          values.push(value);
        } else {
          if (isElement(item.node) && !codeTags.has(item.node.localName)) report(id, "pdf-element-as-content");
          const next = children(item.node);
          for (let i = next.length - 1; i >= 0; i--) stack.push({node: next[i], depth: item.depth + 1});
        }
      }
      const code = values.join("");
      emit(`#${raw(tag === "pre" ? wrapRawBlock(code) : code, tag === "pre")}`);
      if (tag === "pre") emit("\n\n");
      return;
    }
    const heading = /^h([1-6])$/.exec(tag);
    const wrapper = wrappers.get(tag);
    if (heading) { emit(`#heading(level: ${Number(heading[1])})[`); await inner(); emit("]\n\n"); }
    else if (tag === "p") { emit("#par["); await inner(); emit("]\n\n"); }
    else if (tag === "blockquote") { emit("#quote(block: true, quotes: false)["); await inner(); emit("]\n\n"); }
    else if (wrapper) { emit(`#${wrapper}[`); await inner(); emit("]"); }
    else if (tag === "caption" || tag === "th") { emit("#strong["); await inner(); emit("]"); if (tag === "caption") emit("\n\n"); }
    else if (tag === "td" || tag === "span" || tag === "a" || tag === "li") await inner();
    else if (tag === "tr") {
      let cell = false;
      for (const child of children(node)) {
        if (blank(child)) continue;
        if (cell) emit('#text(" | ")');
        await walk(child, depth + 1);
        cell = true;
      }
      if (cell) emit("\n\n");
    } else {
      if (!flow.has(tag) && !["tbody", "thead", "tfoot"].includes(tag)) report(id, "pdf-element-as-content");
      await inner();
      if (flow.has(tag)) emit("\n\n");
    }
  }

  emit(header);
  // Real headings occupy levels 1–6. A zero-size heading is still a PDF
  // outline entry in Typst and sits under the nearest preceding section.
  if (targets.length) emit("#show heading.where(level: 7): it => block(height: 0pt, above: 0pt, below: 0pt, sticky: true)[]\n");
  emit(`#set document(title: ${literal(title)})\n`);
  const first = children(main).find(node => !blank(node));
  if (title.trim() && !(first && isElement(first) && isHtml(first, "h1") && compactSpace(first.textContent ?? "").trim() === compactSpace(title).trim())) {
    emit(`#block(above: 0pt, below: 12pt)[#text(size: 20pt, weight: "bold", ${literal(compactSpace(title))})]\n\n`);
  }
  for (const child of children(main)) {
    if (!blank(child)) await walk(child, 1);
  }
  throwIfAborted(signal);
  const failures = Object.freeze([...artifact.report.failures.map(issue => Object.freeze({...issue})), ...layouts]);
  const receipt = Object.freeze({ filename: artifact.filename.replace(/\.html$/, ".pdf"), report: Object.freeze({...artifact.report, failures}) });
  generated.set(receipt, Object.freeze({source: chunks.join(""), resources: Object.freeze(resources)}));
  return receipt;
}
