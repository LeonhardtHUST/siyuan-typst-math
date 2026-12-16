import { addExportReferenceLinks, expandExportFootnotes, type ReferenceTable } from "../formula-export/document-export-references.ts";
/**
 * Native export takeover: replace kernel math placeholders with Typst images.
 *
 * SiYuan's kernel emits `<span data-type="inline-math" data-subtype="math"
 * data-content="...">` and `<div data-type="NodeMathBlock" data-subtype="math"
 * data-content="...">`. The host's own export pages later select
 * `[data-subtype="math"]` and hand the raw content to KaTeX. Replacing the
 * inner HTML with an `<img>` and removing `data-subtype`/`data-content` makes
 * the host renderer skip the node, while keeping the original tag and layout
 * classes for block/inline spacing.
 *
 * The parser is injected so unit tests can use a tiny document double; the
 * production path uses the real inert `<template>` parser.
 */

import { nativeBlockIdPattern, nativeFormulaKey, nativeImageBudget, type NativeFormulaMap } from "./formula-image-map.ts";
import { repairMathContentAttributes } from "../formula-export/repair-math-content.ts";
import type { NavEntry } from "../structure-tags/navigation.ts";
import { addPdfNavigation } from "./pdf-navigation.ts";

export type NativeExportElement = {
  tagName: string;
  parentElement?: NativeExportElement | null;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  innerHTML: string;
};

export type NativeExportTemplate = {
  innerHTML: string;
  content: Readonly<{ querySelectorAll(selector: string): ArrayLike<NativeExportElement> }>;
};

export type NativeExportDocument = Readonly<{
  createElement(tagName: "template"): NativeExportTemplate;
}>;

export type TransformMathResult = Readonly<{
  html: string;
  navigated?: boolean;
  total: number;
  replaced: number;
  missing: number;
  /** Present only when a node carries malformed attributes; kept native. */
  malformed: number;
}>;

const mathSelector = 'span[data-subtype="math"][data-content],div[data-subtype="math"][data-content]';

function findBlockId(node: NativeExportElement): string | null | undefined {
  for (let current: NativeExportElement | null | undefined = node; current != null; current = current.parentElement) {
    const nodeId = current.getAttribute("data-node-id");
    const id = current.getAttribute("id");
    if (nodeId !== null && nativeBlockIdPattern.test(nodeId)) {
      return id !== null && nativeBlockIdPattern.test(id) && id !== nodeId ? null : nodeId;
    }
    if (id !== null && nativeBlockIdPattern.test(id)) return id;
  }
  return undefined;
}

/**
 * Live inline SVG uses `vertical-align: -shiftEm`, where
 * shift = (viewBoxHeight - baselinePosition) / unitsPerEm. The worker reports
 * the baseline from the top in em (`baselineEm`), so the equivalent offset is
 * `baselineEm - height/11` (11 = defaultSvgLayoutUnitsPerEm).
 */
const inlineUnitsPerEm = 11;

function inlineShiftEm(image: { height: number; baselineEm?: number }): number {
  if (image.baselineEm === undefined || !Number.isFinite(image.baselineEm)) return 0;
  return image.baselineEm - image.height / inlineUnitsPerEm;
}

function imageMarkup(display: "inline" | "block", image: { src: string; width: number; height: number; baselineEm?: number }): string {
  const width = Math.max(1, Math.round(image.width * 100) / 100);
  const height = Math.max(1, Math.round(image.height * 100) / 100);
  const style = display === "block"
    ? "display:block;max-width:100%;height:auto;margin:0.6em auto;"
    : `max-width:100%;height:auto;vertical-align:${inlineShiftEm(image)}em;`;
  return `<img src="${image.src}" width="${width}" height="${height}" alt="" class="typst-native-export typst-native-export--${display}" style="${style}" data-typst-native-export="${display}">`;
}

/**
 * Replace every math placeholder that has a matching baked image. A missing
 * entry is left completely untouched, so the native path degrades to KaTeX for
 * that one formula instead of turning the whole export into a failure.
 */
export function transformNativeExportMath(
  html: string,
  map: NativeFormulaMap,
  document: NativeExportDocument,
  navigation: readonly NavEntry[] = [],
  references?: ReferenceTable,
): TransformMathResult {
  const template = document.createElement("template");
  template.innerHTML = repairMathContentAttributes(html);
  if (references) expandExportFootnotes(template.content as DocumentFragment, undefined, references);
  const nodes = template.content.querySelectorAll(mathSelector);
  let total = 0, replaced = 0, missing = 0, malformed = 0, bytes = 0;
  for (let index = 0; index < nodes.length; index += 1) {
    const node = nodes[index];
    if (node === undefined) continue;
    total += 1;
    const source = node.getAttribute("data-content");
    if (source === null || source.length === 0) {
      malformed += 1;
      continue;
    }
    const display = node.tagName.toLowerCase() === "div" ? "block" : "inline";
    const blockId = findBlockId(node);
    const image = blockId === null ? undefined : map[nativeFormulaKey(display, source, blockId)];
    if (image === undefined || bytes + image.src.length > nativeImageBudget) {
      missing += 1;
      continue;
    }
    node.innerHTML = imageMarkup(display, image);
    node.removeAttribute("data-content");
    node.removeAttribute("data-subtype");
    node.setAttribute("data-typst-native-export", display);
    bytes += image.src.length;
    replaced += 1;
  }
  const linked = references && addExportReferenceLinks(template.content as DocumentFragment, references);
  const navigated = (navigation.length && addPdfNavigation(template.content as DocumentFragment, navigation, false)) || linked;
  return Object.freeze({ html: template.innerHTML, total, replaced, missing, malformed, ...(navigated ? {navigated:true} : {}) });
}
