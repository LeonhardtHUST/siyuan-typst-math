import { buildEquationOutline, equationBlockEvents, equationSource, equationStyleAttribute, equationLabelAttribute, equationRefAttribute, type EquationOutline, type EquationOutlineEvent } from './outline.ts';

const nativeId = /^\d{14}-[a-z0-9]{7}$/;
const maxEvents = 4096;
const refTags = new Set(['div','p','li','blockquote','h1','h2','h3','h4','h5','h6','table','td','th']);
export const savedOutlineProjectedTypes = new Set(['NodeBlockQueryEmbed','NodeAttributeView','NodeCustomBlock','NodeIFrame','NodeWidget','NodeCodeBlock']);

/** The native saved markup is already inert. Call once per admitted element, in tree order. */
export function createSavedEquationCollector(documentId:string) {
  const events: EquationOutlineEvent[] = [];
  const owners = new Map<string,Element>();
  let invalidIdentity = false;
  let overBudget = false;
  let hasAnnotations = false;
  return {
    add(element:Element, isBlockMath:boolean): Readonly<{blockId:string;target:boolean;reference:boolean}> | null {
      const tag = element.localName;
      const heading = /^h([1-6])$/.exec(tag);
      const label = isBlockMath ? element.getAttribute(equationLabelAttribute) : null;
      const reference = refTags.has(tag) ? element.getAttribute(equationRefAttribute) : null;
      const source = isBlockMath ? equationSource(element) : "";
      if (!heading && label===null && reference===null && !source) return null;
      const id = element.getAttribute('id') ?? '', dataId = element.getAttribute('data-node-id') ?? '';
      const native = nativeId.test(dataId), exported = nativeId.test(id);
      const blockId = native && exported && id!==dataId ? '' : native ? dataId : exported ? id : '';
      // ProtylePreview prepends an h1 with the document ID. It is a title, not a section.
      if (blockId === documentId) return null;
      const targets = isBlockMath ? equationBlockEvents(blockId, source, label, element.getAttribute(equationStyleAttribute)) : [];
      if (!heading && !targets.length && reference===null) return null;
      hasAnnotations ||= targets.length > 0 || reference!==null;
      overBudget ||= targets.length + events.length > maxEvents;
      const previous = owners.get(blockId);
      if (!blockId || (previous!==undefined && previous!==element)) invalidIdentity = true;
      if (!overBudget) {
        owners.set(blockId,element);
        if (heading) events.push({kind:'heading',blockId,level:Number(heading[1])});
        events.push(...targets);
        if (reference!==null) events.push({kind:'reference',blockId,label:reference});
        overBudget = events.length > maxEvents;
      }
      return {blockId,target:targets.length > 0,reference:reference!==null};
    },
    finish(includeHeadings = false): EquationOutline {
      if (!hasAnnotations && !includeHeadings) return buildEquationOutline([]);
      if (overBudget) return {ok:false,reason:'over-budget'};
      if (invalidIdentity) return {ok:false,reason:'ambiguous-block'};
      return buildEquationOutline(events,documentId);
    },
  };
}
