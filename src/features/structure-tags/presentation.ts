import type { TagEngine } from "./template.ts";

export type TagRenderer = (source:string,signal:AbortSignal)=>Promise<Element|null>;
const marker = "data-typst-tag-render";
export const presentationCss = `
.protyle-wysiwyg [data-typst-structure-title] > .protyle-attr:has(> [${marker}]) {
  display:flex;left:0;right:0;justify-content:flex-end;pointer-events:none;opacity:1;
}
.protyle-wysiwyg [data-typst-structure-title] > .protyle-attr > :not([${marker}]) {pointer-events:auto}
.protyle-wysiwyg:not(.protyle-wysiwyg--attr) [data-typst-structure-title]:not(:hover) > .protyle-attr:has(> [${marker}]) > :not([${marker}]) {opacity:0}
.protyle-wysiwyg [data-typst-structure-title]:has(> .protyle-attr > [${marker}])::before {visibility:hidden}
.protyle-wysiwyg .protyle-attr > [${marker}] {
  position:absolute;left:1em;right:.5em;top:calc(12px + .18em);height:1.45em;
  display:flex;align-items:center;overflow:hidden;pointer-events:none;white-space:nowrap;
  font-weight:400;line-height:1;color:var(--b3-theme-primary);
}`;

// Only use the non-editable attribute gutter. The shadow contents are excluded
// from SiYuan's clipboard, editing transactions and saved document tree.
export function tagPresentation(render:TagRenderer) {
  const jobs = new Map<HTMLElement,{key:string;abort:AbortController;slot?:HTMLElement}>();
  const queue = new Map<HTMLElement,()=>Promise<void>>();
  let active=0;
  const pump = () => {
    while (active<2 && queue.size) {
      const [el,task]=queue.entries().next().value!;
      queue.delete(el);
      active++;
      void task().catch(()=>{}).finally(()=>{active--;pump();});
    }
  };
  function clear(el:HTMLElement) {
    queue.delete(el);
    const job=jobs.get(el);
    jobs.delete(el);
    job?.abort.abort();
    job?.slot?.remove();
  }
  function paint(el:HTMLElement,engine:TagEngine,sources:string[]) {
    const gutter=el.querySelector<HTMLElement>(":scope > .protyle-attr");
    if (!gutter || !sources.length || sources.some(s=>!s)) {
      clear(el);
      for (const clone of gutter?.querySelectorAll("["+marker+"]") ?? []) clone.remove();
      return;
    }
    const key=JSON.stringify([engine,sources]);
    const prior=jobs.get(el);
    if (prior?.key===key && (!prior.slot || prior.slot.parentElement===gutter)) return;
    clear(el);
    for (const clone of gutter.querySelectorAll("["+marker+"]")) clone.remove();
    const job={key,abort:new AbortController(),slot:undefined as HTMLElement|undefined};
    jobs.set(el,job);
    queue.set(el,async()=>{
      const slot=el.ownerDocument.createElement("span");
      slot.setAttribute(marker,engine);
      slot.setAttribute("aria-label",el.getAttribute("data-typst-structure-title") ?? "");
      const root=slot.attachShadow({mode:"open"});
      for (const source of sources) {
        const node=await render(source,job.abort.signal);
        if (!node || job.abort.signal.aborted || !gutter.isConnected) return;
        if (root.childElementCount) root.append("　/　");
        root.append(node);
      }
      slot.style.fontSize=(parseFloat(getComputedStyle(el).fontSize)*.86)+"px";
      job.slot=slot;
      gutter.append(slot);
    });
    pump();
  }
  return {paint,clear,reset(){for (const el of jobs.keys()) clear(el);}};
}
