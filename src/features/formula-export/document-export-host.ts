import { equationRefAttribute, formatEquationNumber, type EquationTarget } from "../equation-reference/outline.ts";
import { referenceTemplateAttribute } from "../equation-reference/template.ts";
import { expandExportFootnotes, inlineReference, paragraphReference, type FootnoteAliases, type ReferenceInput, type ReferenceTable, type ExportLink } from "./document-export-references.ts";
import { captureExportSnapshot, FormulaExportFailure, type ExportFormula, type ExportSnapshot } from "./document-export-job.ts";
import { createSavedEquationCollector, savedOutlineProjectedTypes } from "../equation-reference/saved-outline.ts";

export type CapturedMarkup = Readonly<{
  anchors?: ReadonlyMap<string,string | null>;
  snapshot: ExportSnapshot;
  parts: readonly (string | { readonly formulaId: string } | { readonly assetId: string })[];
  assets: readonly Readonly<{ id: string; path: string; alt: string }>[];
  /** Legacy explicit head marker, captured from the same inert kernel HTML. */
  typstMarker?: boolean;
  issues: readonly Readonly<{ id: string; code: string }>[];
}>;

type Part = CapturedMarkup["parts"][number];
type PendingPart = Part | { anchor: string; issueId: string } | { equation: 'target'|'reference'; blockId:string; issueId:string };
const htmlNamespace = "http://www.w3.org/1999/xhtml";
const maxMarkupUnits = 16 * 1024 * 1024;
const maxSerializedUnits = 32 * 1024 * 1024;
const maxNodes = 200_000;
const maxDepth = 128;
const tags = new Set(("a abbr article aside b bdi bdo blockquote br caption cite code col colgroup dd del details dfn div dl dt em figcaption figure " +
  "footer h1 h2 h3 h4 h5 h6 header hr i ins kbd li main mark nav ol p pre q rp rt ruby s samp section small span strong sub summary sup " +
  "table tbody td tfoot th thead time tr u ul var wbr").split(" "));
const voidTags = new Set(["br", "col", "hr", "wbr"]);
const dropped = new Set(("applet audio base button canvas embed form iframe link meta noembed noframes noscript object script select " +
  "style template textarea title video xmp").split(" "));
const alignTags = new Set("caption div h1 h2 h3 h4 h5 h6 p table tbody td tfoot th thead tr".split(" "));
const cellTags = new Set(["td", "th"]);
const verticalAlignTags = new Set(["td", "th", "tr", "thead", "tbody", "tfoot"]);
const widthTags = new Set(["col", "colgroup", "table", "td", "th"]);
const textMarks = new Set(["strong", "em", "s", "strike", "u", "code", "mark", "sup", "sub", "kbd", "tag"]);
const imageChrome = new Set(["protyle-action", "protyle-action__drag", "img__net"]);
const blockContextTags = new Set("blockquote div h1 h2 h3 h4 h5 h6 li ol p pre table td th ul".split(" "));
const urlAttrs = ["href", "data-href", "src", "data-src", "srcset", "background", "poster", "cite", "ping"];
const anchorName = /^[\w.:-]{1,128}$/;
const htmlEscape = (value: string) => value.replace(/[&<>"']/g, (char) => {
  switch (char) {
    case "&": return "&amp;";
    case "<": return "&lt;";
    case ">": return "&gt;";
    case '"': return "&quot;";
    default: return "&#39;";
  }
});
const attribute = (name: string, value: string) => ` ${name}="${htmlEscape(value)}"`;

/** Validate the decoded path, not a URL. A caller must still validate asset
 * access/bytes and encode each returned segment for any read. */
export function isOwnedRasterAssetPath(path: string): boolean {
  if (typeof path !== "string" || path.length > 1024 || !path.startsWith("assets/")) return false;
  const segments = path.slice("assets/".length).split("/");
  return segments.length <= 24 && segments.every((segment) => /^[\p{L}\p{N}_-][\p{L}\p{M}\p{N} ._()+,&'-]{0,239}$/u.test(segment) &&
    !/[\s.]$/.test(segment) && !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9]) *(?:\.|$)/i.test(segment)) &&
    /\.(?:png|jpe?g|gif|webp)$/i.test(segments[segments.length - 1]);
}

function rasterAssetPath(src: string): string | null {
  if (src.length > 3072 || !src.startsWith("assets/")) return null;
  try {
    // Decode per component, refusing encoded separators instead of reinterpreting them as paths.
    const decoded = src.split("/").map((segment) => decodeURIComponent(segment));
    if (decoded.some((segment) => segment.includes("/"))) return null;
    const path = decoded.join("/");
    return isOwnedRasterAssetPath(path) ? path : null;
  } catch {
    return null;
  }
}

const validBlockId = (id: string | null): id is string => id !== null && id.length === 22 && /^\d{14}-[a-z0-9]{7}$/.test(id);
function nativeBlockId(node: Element, issue: (code: string) => void): string | undefined {
  const id = node.getAttribute("id"), nodeId = node.getAttribute("data-node-id");
  if (validBlockId(id) && validBlockId(nodeId) && id !== nodeId) { issue("ambiguous-block-id"); return undefined; }
  return validBlockId(nodeId) ? nodeId : validBlockId(id) ? id : undefined;
}

function safeAttributes(node: Element, tag: string, issue: (code: string) => void): string {
  let attrs = "";
  function keep(name: string, pattern: RegExp) {
    const value = node.getAttribute(name);
    if (value === null) return;
    if (pattern.test(value)) attrs += attribute(name, value);
    else issue("unsupported-attribute");
  }
  const title = node.getAttribute("title");
  if (title !== null) attrs += attribute("title", title);
  keep("dir", /^(?:ltr|rtl|auto)$/i);
  keep("lang", /^[a-z0-9-]{1,40}$/i);
  if (tag === "ol") {
    keep("start", /^-?\d{1,9}$/);
    keep("type", /^[1AaIi]$/);
    if (node.hasAttribute("reversed")) attrs += " reversed";
  }
  if (tag === "li") keep("value", /^-?\d{1,9}$/);
  if (cellTags.has(tag)) {
    keep("colspan", /^[1-9]\d{0,2}$/);
    keep("rowspan", /^(?:0|[1-9]\d{0,4})$/);
    if (tag === "th") keep("scope", /^(?:row|col|rowgroup|colgroup)$/i);
  }
  if (tag === "col" || tag === "colgroup") keep("span", /^[1-9]\d{0,2}$/);
  if (tag === "details" && node.hasAttribute("open")) attrs += " open";

  // Only translate these native layout declarations to inert presentational
  // attributes. No authored CSS (not even an apparently safe style string) is copied.
  const align = /^(?:left|right|center|justify)$/;
  const valign = /^(?:top|middle|bottom|baseline)$/;
  const width = /^(?:[1-9]\d{0,3}|100%|[1-9]\d?%)$/;
  const layout = new Map<string, string>();
  const layoutAttr = (name: string, allowed: boolean, pattern: RegExp) => {
    const value = node.getAttribute(name)?.trim().toLowerCase();
    if (value === undefined) return;
    if (allowed && pattern.test(value)) layout.set(name, value);
    else issue("unsupported-attribute");
  };
  layoutAttr("align", alignTags.has(tag), align);
  layoutAttr("valign", verticalAlignTags.has(tag), valign);
  layoutAttr("width", widthTags.has(tag), width);
  for (const style of (node.getAttribute("style") ?? "").split(";")) {
    if (!style.trim()) continue;
    const match = /^\s*([a-z-]+)\s*:\s*([a-z0-9%]+)\s*$/i.exec(style);
    const prop = match?.[1].toLowerCase(), val = match?.[2].toLowerCase() ?? "";
    if (prop === "text-align" && alignTags.has(tag) && align.test(val)) layout.set("align", val);
    else if (prop === "vertical-align" && verticalAlignTags.has(tag) && valign.test(val)) layout.set("valign", val);
    else if (prop === "width" && widthTags.has(tag) && width.test(val.replace(/px$/, ""))) layout.set("width", val.replace(/px$/, ""));
    else issue("unsupported-style");
  }
  for (const [name, value] of layout) attrs += attribute(name, value);
  return attrs;
}

/** Capture `data.html` from `/api/export/preview`, not editor DOM, patched trace
 * JSON, or an already-rendered preview. Lute ProtylePreview emits SPAN inline
 * math and DIV block math (often with a spinner). The DOM parses the outer HTML
 * encoding; data-content is retained exactly as the host would read it. Renderers
 * may apply host decoding separately. This is a static, lossy allowlist, not a
 * general HTML sanitizer: unsupported resources/structure are explicit issues. */
export function captureDocumentMarkup(document: Document, html: string, meta: {
  docId: string; title: string; collect?: ReferenceInput[]; links?: ReferenceTable; footnotes?: FootnoteAliases;
}): CapturedMarkup {
  const { docId, title } = captureExportSnapshot({ ...meta, formulas: [] });
  if (typeof html !== "string") throw new FormulaExportFailure("context");
  if (html.length > maxMarkupUnits) throw new FormulaExportFailure("budget");
  const template = document.createElement("template");
  // Even detached ordinary elements can initiate requests. Template contents
  // stay inert: never adopt, clone to the live DOM, or serialize these nodes.
  template.innerHTML = html;
  if (meta.footnotes?.size) expandExportFootnotes(template.content, meta.footnotes, meta.links);
  const prefix = Array.from(template.content.childNodes).slice(0, 12);
  let typstMarker = false;
  for (const node of prefix) {
    const text = (node.textContent ?? node.nodeValue ?? "").replace(/[\u200b\u200c\u200d\u2060\ufeff]/g, "").trim();
    if (!text) continue;
    if (node.nodeType === 1 && (node as Element).localName === "h1" && (node as Element).getAttribute("id") === docId) continue;
    const remark = /^<!--\s*typst-math\s*-->$/.test(text) || node.nodeType === 8 && /^typst-math$/.test(text);
    typstMarker = remark;
    break;
  }

  const formulas: ExportFormula[] = [];
  const assets: CapturedMarkup["assets"][number][] = [];
  const issues: CapturedMarkup["issues"][number][] = [];
  const pending: PendingPart[] = [];
  const anchors = new Map<string, string | null>();
  const equations = createSavedEquationCollector(docId);
  const equationAnchor = ({blockId,line}: Pick<EquationTarget, "blockId" | "line">) =>
    `typst-equation-${blockId}` + (line === undefined ? "" : `-row-${line + 1}`);
  const linkMarkup = (link: ExportLink) => {
    const href = link.local ? "#" + equationAnchor(link) : "siyuan://blocks/" + link.blockId;
    return `<span class="equation-reference"><a${attribute("href", href)}>${htmlEscape(link.text)}</a></span>`;
  };
  const lookup = (ref: ReferenceInput | null) => {
    if (!ref) return;
    meta.collect?.push(ref);
    return meta.links?.[ref.key];
  };
  let nodes = 0, mathOrdinal = 0, anchorOrdinal = 0, outputUnits = 0;
  const emit = (part: PendingPart) => {
    if (typeof part === "string") {
      outputUnits += part.length;
      if (outputUnits > maxSerializedUnits) throw new FormulaExportFailure("budget");
    }
    pending.push(part);
  };
  const addIssue = (id: string, code: string) => issues.push(Object.freeze({ id, code }));
  function targetAttr(node: Element, issue: (code: string) => void): string {
    const id = node.getAttribute("id") ?? node.getAttribute("data-node-id");
    if (id === null) return "";
    if (!anchorName.test(id)) { issue("unsupported-anchor"); return ""; }
    if (anchors.has(id)) { anchors.set(id, null); issue("duplicate-anchor"); return ""; }
    const generated = `doc-anchor-${++anchorOrdinal}`;
    anchors.set(id, generated);
    return attribute("id", generated);
  }
  type Context = { inCell: boolean; inNativeImage: boolean; inListItem: boolean; inCode: boolean; inLink?: boolean; projected?: boolean; blockId?: string };
  function walk(node: Node, depth: number, context: Context): void {
    if (++nodes > maxNodes || depth > maxDepth) throw new FormulaExportFailure("budget");
    const { inCell, inNativeImage, inListItem, inCode, blockId: containingBlockId } = context;
    if (node.nodeType === 3) { emit(htmlEscape(node.nodeValue ?? "")); return; }
    if (node.nodeType !== 1) return; // Comments / processing instructions are not document content.
    const element = node as Element;
    const tag = element.localName;
    const issueId = `markup-${nodes}`;
    const reported = new Set<string>();
    const issue = (code: string) => {
      if (!reported.has(code)) { reported.add(code); addIssue(issueId, code); }
    };
    const get = (name: string) => element.getAttribute(name);
    const subtype = get("data-subtype");
    const type = get("data-type");
    if (element.namespaceURI !== htmlNamespace || dropped.has(tag)) { issue("unsupported-element"); return; }
    // The preview's image wrapper contains editor chrome (e.g. an SVG icon
    // referencing the host sprite); it is not part of the attachment.
    const classes = get("class")?.split(/\s+/) ?? [];
    if (inNativeImage && tag === "span" && classes.some((name) => imageChrome.has(name))) return;
    const projected = context.projected === true || savedOutlineProjectedTypes.has(type ?? "") || classes.includes("protyle-wysiwyg__embed") || classes.includes("footnotes-defs-div");
    const semantics = projected || inCode || tag === "pre" || tag === "code" || type?.split(/\s+/).includes("code") ? null :
      equations.add(element, tag === "div" && subtype === "math");
    if ((meta.collect || meta.links) && !projected && !inCode && !context.inLink &&
        (tag === "span" || tag === "a") && !type?.split(/\s+/).includes("code")) {
      const href = get("href") ?? get("data-href");
      const native = type?.split(/\s+/).includes("block-ref") && subtype === "s";
      const blockId = (native ? get("data-id") ?? href?.match(/^#(\d{14}-[a-z0-9]{7})$/)?.[1] : null)
        ?? href?.match(/^siyuan:\/\/blocks\/(\d{14}-[a-z0-9]{7})$/)?.[1];
      if (blockId) {
        const link = lookup(inlineReference(blockId, element.textContent ?? ""));
        if (link) { emit(linkMarkup(link)); return; }
      }
    }
    const equationPart = (equation:'target'|'reference') => {
      if (equation === "reference" && semantics?.reference && (meta.collect || meta.links)) {
        const link = lookup(paragraphReference(docId, semantics.blockId, get(equationRefAttribute)!, get(referenceTemplateAttribute)));
        if (link) { emit(linkMarkup(link)); return; }
      }
      if (semantics?.[equation]) emit({ equation, blockId:semantics.blockId, issueId });
    };
    if (subtype === "math" && !inCode) {
      if (tag === "span" || tag === "div") {
        const id = `f-${++mathOrdinal}`;
        if (mathOrdinal > 12_000) throw new FormulaExportFailure("budget");
        const source = get("data-content");
        if (source === null || source === "") {
          addIssue(id, "missing-math-source");
          emit(tag === "div" ? "<div>[Formula source unavailable]</div>" : "[Formula source unavailable]");
          equationPart('target');
          equationPart('reference');
          return;
        }
        // For rich table cells Lute can use a literal <br/> attribute marker
        // for a newline. Do not conflate it with a user's literal formula text.
        if (inCell && /<br\s*\/?>/i.test(source)) addIssue(id, "math-source-encoding");
        const sourceOnly = Array.from(element.childNodes).every((child) => {
          if (child.nodeType === 3) return !(child.nodeValue ?? "").trim();
          if (child.nodeType === 8) return true;
          if (tag !== "div" || child.nodeType !== 1) return false;
          const spinner = child as Element;
          return spinner.namespaceURI === htmlNamespace && spinner.localName === "div" &&
            spinner.getAttribute("spin") === "1" && spinner.childNodes.length === 0;
        });
        if (!sourceOnly) addIssue(id, "unexpected-math-content");
        const display = tag === "div" ? "block" : "inline";
        const blockId = display === "block" ? nativeBlockId(element, issue) : containingBlockId;
        const override = (name: string) => {
          const value = display === "block" ? get(name) : null;
          if (value !== null && value.length > 128) { addIssue(id, "unsupported-math-override"); return undefined; }
          return value ?? undefined;
        };
        const typstOverride = override("custom-typstmath"), katexOverride = override("custom-katexmath");
        const anchor = targetAttr(element, issue);
        if (anchor) emit(`<${tag}${anchor}>`);
        formulas.push({ id, source, display, ...(blockId === undefined ? {} : { blockId }),
          ...(typstOverride === undefined ? {} : { typstOverride }), ...(katexOverride === undefined ? {} : { katexOverride }) });
        emit(Object.freeze({ formulaId: id }));
        equationPart('target');
        equationPart('reference');
        if (anchor) emit(`</${tag}>`);
        return;
      }
      issue("unsupported-math-node");
    }
    if (tag === "img") {
      const id = `asset-${assets.length + 1}`;
      const alt = get("alt") ?? "";
      const src = get("src");
      const nativeSrc = get("data-src");
      const path = src === null ? null : rasterAssetPath(src);
      if (get("srcset") !== null) issue("unsupported-image-variant");
      if ((get("style") ?? "").trim() || get("width") !== null || get("height") !== null) issue("unsupported-style");
      if (path === null || (nativeSrc !== null && rasterAssetPath(nativeSrc) !== path)) {
        // Includes inline data images, SVG, remote images and ambiguous lazy
        // source pairs. The alternative text stays visible without an image URL.
        issue("unsupported-image");
        emit(`<span>${htmlEscape(alt || "[Image unavailable]")}</span>`);
        return;
      }
      const anchor = targetAttr(element, issue);
      if (anchor) emit(`<span${anchor}>`);
      assets.push(Object.freeze({ id, path, alt }));
      emit(Object.freeze({ assetId: id }));
      if (anchor) emit("</span>");
      return;
    }
    if (tag === "input") {
      if (inListItem && get("type") === "checkbox" && element.hasAttribute("disabled")) {
        // Native task marker, reconstructed without any authored attributes.
        emit(element.hasAttribute("checked") ? '<input type="checkbox" disabled checked>' : '<input type="checkbox" disabled>');
      } else issue("unsupported-element");
      return;
    }
    if (tag === "div" && subtype && subtype !== "math" && get("data-content") !== null) {
      // Dynamic diagram/code renderers are not run in a static export. Keep
      // their plaintext source instead of silently outputting an empty DIV.
      issue("unsupported-embed");
      emit(`<pre><code>${htmlEscape(get("data-content") ?? "")}</code></pre>`);
      return;
    }
    if (type === "NodeAttributeView" || type === "NodeCustomBlock" || type === "NodeBlockQueryEmbed") issue("unsupported-embed");
    if (urlAttrs.some((name) => !(tag === "a" && name === "href") && element.hasAttribute(name))) issue("unsupported-resource");

    const allowed = tags.has(tag);
    if (!allowed) issue("unsupported-element");
    let marks: string[] = [];
    if (allowed) {
      if (tag === "span" || tag === "a") {
        marks = [...new Set((type?.split(/\s+/) ?? []).filter((name) => textMarks.has(name)))]
          .map((name) => name === "strike" ? "s" : name === "tag" ? "mark" : name);
      }
      emit(`<${tag}${targetAttr(element, issue)}${safeAttributes(element, tag, issue)}`);
      if (tag === "a") {
        const href = get("href");
        if (href?.startsWith("#") && anchorName.test(href.slice(1))) emit({ anchor: href.slice(1), issueId });
        else if (href !== null) issue("unsupported-link");
      }
      emit(">");
      if (voidTags.has(tag)) return;
      // HTML strips one opening line feed from PRE on each parse.
      if (tag === "pre") emit("\n");
      for (const mark of marks) emit(`<${mark}>`);
    }
    const childContext: Context = {
      blockId: (blockContextTags.has(tag) ? nativeBlockId(element, issue) : undefined) ?? containingBlockId,
      inCell: inCell || cellTags.has(tag),
      inNativeImage: inNativeImage || (tag === "span" && type === "img" && classes.includes("img")),
      inListItem: inListItem || tag === "li",
      inLink: context.inLink || tag === "a",
      inCode: inCode || tag === "pre" || tag === "code" || marks.includes("code"),
      projected,
    };
    for (const child of Array.from(element.childNodes)) walk(child, depth + 1, childContext);
    if (allowed) {
      for (const mark of marks.reverse()) emit(`</${mark}>`);
      if (cellTags.has(tag) || tag === 'li') equationPart('reference');
      emit(`</${tag}>`);
      if (!cellTags.has(tag) && tag !== 'li') equationPart('reference');
    }
  }
  const root: Context = { inCell: false, inNativeImage: false, inListItem: false, inCode: false };
  for (const node of Array.from(template.content.childNodes)) walk(node, 1, root);
  const outline = equations.finish();
  const targets = new Map<string,EquationTarget[]>();
  if (outline.ok) for (const row of outline.targets) {
    const list = targets.get(row.blockId);
    if (list) list.push(row); else targets.set(row.blockId,[row]);
  }
  const references = new Map(outline.ok ? outline.references.map(row=>[row.blockId,row]) : []);
  const parts: Part[] = [];
  let chunk: string[] = [];
  const flush = () => {
    if (chunk.length) { parts.push(chunk.join("")); chunk = []; }
  };
  for (const part of pending) {
    if (typeof part === "string") chunk.push(part);
    else if ("anchor" in part) {
      const target = anchors.get(part.anchor);
      if (target) chunk.push(attribute("href", `#${target}`));
      else addIssue(part.issueId, "unresolved-anchor");
    } else if ('equation' in part) {
      let annotation:string;
      if (outline.ok === false) {
        addIssue(part.issueId,`equation-${outline.reason}`);
        annotation='<span class="equation-unavailable">[Equation numbering unavailable]</span>';
      } else if (part.equation === 'target') {
        const group = targets.get(part.blockId);
        if (!group) {
          addIssue(part.issueId,'invalid-equation-label');
          annotation='<span class="equation-unavailable">[Invalid equation label]</span>';
        } else {
          annotation = group.map(target => {
            const caption = htmlEscape(formatEquationNumber(target.number)) + " " + htmlEscape(target.label);
            if (target.state==='conflict') {
              addIssue(part.issueId,'conflicting-equation-label');
              return `<span class="equation-unavailable">${caption} [Duplicate equation label]</span>`;
            }
            return `<span class="equation-number" id="${equationAnchor(target)}">${caption}</span>`;
          }).join(" ");
        }
      } else {
        const ref = references.get(part.blockId);
        if (ref?.target) {
          annotation=`<span class="equation-reference"><a href="#${equationAnchor(ref.target)}">${htmlEscape(formatEquationNumber(ref.target.number))} ${htmlEscape(ref.label)}</a></span>`;
        } else {
          addIssue(part.issueId,ref ? `equation-reference-${ref.resolution}` : 'invalid-equation-reference');
          annotation=`<span class="equation-unavailable">[Unresolved equation reference${ref ? `: ${htmlEscape(ref.label)}` : ''}]</span>`;
        }
      }
      outputUnits+=annotation.length;
      if (outputUnits > maxSerializedUnits) throw new FormulaExportFailure('budget');
      chunk.push(annotation);
    } else {
      flush();
      parts.push(part);
    }
  }
  flush();
  return Object.freeze({ anchors, snapshot: captureExportSnapshot({ docId, title, formulas }), parts: Object.freeze(parts),
    assets: Object.freeze(assets), issues: Object.freeze(issues), ...(typstMarker ? { typstMarker } : {}) });
}
