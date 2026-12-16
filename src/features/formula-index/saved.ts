import { throwIfAborted } from "../../libs/abort-compat.ts";
import { indexFormulaSnapshot, type FormulaCandidate, type FormulaIndex } from './index.ts';
import { nativeDocumentExportInput } from '../formula-export/document-export-input.ts';
import { documentModeAttributes, readBlockOverride, type BlockOverride } from "../document-mode/mode.ts";
import type { EquationOutline } from '../equation-reference/outline.ts';
import { createSavedEquationCollector, savedOutlineProjectedTypes } from '../equation-reference/saved-outline.ts';

const id = /^\d{14}-[a-z0-9]{7}$/;
const excluded = new Set(['script','iframe','template','object','embed','svg','pre','code','style','textarea']);

const ownerTags = new Set(['div','p','li','blockquote','h1','h2','h3','h4','h5','h6','table','td','th']);

type SavedFormulaDocument = Extract<FormulaIndex<null>,{ok:false}> |
  Readonly<{ok:true; formulas:Extract<FormulaIndex<null>,{ok:true}>; outline:EquationOutline; overrides: ReadonlyMap<string, BlockOverride>}>;

/** Read the native preview representation, never attach HTML or load linked assets. */
export function indexSavedFormulaMarkup(document: Document, documentId: string, html: string): SavedFormulaDocument {
  if (!id.test(documentId)) return { ok:false, reason:'unknown-document' };
  if (html.length > 16 * 1024 * 1024) return { ok:false, reason:'over-budget' };
  const template = document.createElement('template');
  template.innerHTML = html;
  const rows: FormulaCandidate<null>[] = [];
  const overrides = new Map<string, BlockOverride>();
  const outline = createSavedEquationCollector(documentId);
  let visited = 0, units = 0;
  type Owner = Readonly<{ element: Element; blockId: string }>;
  function visit(element: Element, owner: Owner | null, depth: number): 'over-budget' | 'unlocatable' | null {
    if (++visited > 200_000 || depth > 128) return 'over-budget';
    const tag = element.localName;
    const get = (key: string) => element.getAttribute(key);
    const type = get('data-type') ?? '';
    if (element.namespaceURI !== 'http://www.w3.org/1999/xhtml' || excluded.has(tag) || savedOutlineProjectedTypes.has(type) ||
        element.classList.contains('footnotes-defs-div') || element.classList.contains('protyle-wysiwyg__embed') || type.split(/\s+/).includes('code')) return null;
    const nativeId = get('data-node-id'), exportId = get('id');
    const hasNativeId = nativeId !== null && id.test(nativeId), hasExportId = exportId !== null && id.test(exportId);
    const conflicting = hasNativeId && hasExportId && nativeId !== exportId;
    const direct = conflicting ? '' : hasNativeId ? nativeId : hasExportId ? exportId : '';
    const subtype = get('data-subtype');
    const kind = subtype === 'math' ? tag === 'div' ? 'block' : tag === 'span' ? 'inline' : null : null;
    if (subtype === 'math' && kind === null) return 'unlocatable';
    outline.add(element,kind==='block');
    if (kind !== null) {
      const source = get('data-content');
      if (source === null || (element.closest('td,th') && /<br\s*\/?>/i.test(source))) return 'unlocatable';
      units += source.length;
      if (rows.length >= 2048 || units > 512 * 1024) return 'over-budget';
      if (kind === "block") {
        const { override } = readBlockOverride({
          [documentModeAttributes.typst]: get(documentModeAttributes.typst),
          [documentModeAttributes.katex]: get(documentModeAttributes.katex),
        });
        if (override) overrides.set(direct, override);
      }
      rows.push({node:null,kind,source,blockId:kind === 'block' ? direct : owner?.blockId ?? '', owner:kind === 'block' ? element : owner?.element});
      return null;
    }
    const next = ownerTags.has(tag) && (conflicting || direct) ? {element,blockId:direct} : owner;
    for (let child = element.firstElementChild; child; child = child.nextElementSibling) {
      const failure = visit(child,next,depth+1);
      if (failure) return failure;
    }
    return null;
  }
  for (let node = template.content.firstElementChild; node; node = node.nextElementSibling) {
    const failure = visit(node,null,1);
    if (failure) return {ok:false,reason:failure};
  }
  const formulas = indexFormulaSnapshot(documentId,rows);
  if (formulas.ok === false) return formulas;
  return {ok:true,formulas,outline:outline.finish(),overrides};
}

export async function loadSavedFormulaIndex(document: Document, documentId: string, signal: AbortSignal): Promise<SavedFormulaDocument> {
  const html = await nativeDocumentExportInput().preview(documentId,signal);
  throwIfAborted(signal);
  return indexSavedFormulaMarkup(document,documentId,html);
}
