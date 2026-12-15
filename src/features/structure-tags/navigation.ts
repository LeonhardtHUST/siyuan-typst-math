import { sequenceGlyph, buildEquationOutline, equationBlockEvents, equationLabelAttribute, equationMarkerSource,
  equationStyleAttribute, formatEquationNumber, type EquationOutlineEvent } from "../equation-reference/outline.ts";
import { defaultFormat, formatTag, type TagEngine, type TagFormat } from "./template.ts";
import { counters, type TagType } from "./catalog.ts";

export type NavEntry = {blockId:string; title:string; kind:"tag"|"equation"; anchor:string; line?:number};
export const tagAttribute = "custom-typst-structure";
export const blockIdPattern = /^\d{14}-[a-z0-9]{7}$/;
type Stamp = {id:string; type:string; title:string; numbered:boolean; fallback:Pick<TagType,"zh"|"en"|"short"|"counter">};
export type Group = Stamp & {members:string[]; caption:string; compact:string; source:string};
type Block = {id:string; value:string; tags:Stamp[]; heading:number};
type Node = {ID?:string; Type?:string; Properties?:Record<string,string>; Children?:Node[]; HeadingLevel?:number; Data?:string};

export function stamp(id:string, tag:TagType, title:string, numbered:boolean):Stamp {
  const {zh,en,short,counter} = tag;
  return {id,type:tag.id,title:title.trim(),numbered,fallback:{zh,en,short,counter}};
}

// URL encoding survives SiYuan's IAL, HTML and Markdown attribute round trips.
function decode(value:string):Stamp[] {
  if (!value) return [];
  if (value.length <= 65536) {
    try {
      const list = JSON.parse(decodeURIComponent(value));
      if (Array.isArray(list) && list.length <= 32 && new Set(list.map(x=>x.id)).size === list.length &&
          list.every(x=>typeof x.id === "string" && /^[a-z0-9-]{1,64}$/.test(x.id) &&
            typeof x.type === "string" && /^[a-z0-9-]{1,80}$/.test(x.type) &&
            typeof x.numbered === "boolean" && counters.includes(x.fallback.counter) &&
            [x.title,x.fallback.zh,x.fallback.en,x.fallback.short].every(v=>typeof v === "string" && v.length <= 160 && !/[\x00-\x1f]/.test(v)))) return list;
    } catch { /* Refuse to overwrite unfamiliar data. */ }
  }
  throw Error("invalid-tag");
}

export function documentStructure(tree:Node, docId:string, catalog:TagType[], english:boolean,
  format:TagFormat=defaultFormat(english), engine:TagEngine="typst") {
  if (tree.Type !== "NodeDocument" || tree.ID !== docId || !blockIdPattern.test(docId)) throw Error("document");
  const blocks = new Map<string,Block>();
  const events:EquationOutlineEvent[] = [];
  const groups = new Map<string,Group>();
  const types = new Map(catalog.map(t=>[t.id,t]));
  const stack = [...(tree.Children ?? [])].reverse();
  while (stack.length) {
    const node = stack.pop()!;
    const id = node.ID;
    if (id && blockIdPattern.test(id)) {
      if (blocks.has(id)) throw Error("duplicate");
      const attrs = node.Properties ?? {};
      const value = attrs[tagAttribute] ?? "";
      const tags = decode(value);
      const heading = node.Type === "NodeHeading" ? node.HeadingLevel ?? 1 : 0;
      blocks.set(id,{id,value,tags,heading});
      if (heading) events.push({kind:"heading",blockId:id,level:heading});
      if (node.Type === "NodeMathBlock") {
        const source = node.Children?.find(child=>child.Type==="NodeMathBlockContent")?.Data ?? "";
        events.push(...equationBlockEvents(id,equationMarkerSource(source),attrs[equationLabelAttribute],attrs[equationStyleAttribute]));
      }
      for (const item of tags) {
        const existing = groups.get(item.id);
        if (existing) existing.members.push(id);
        else groups.set(item.id,{...item,members:[id],caption:"",compact:"",source:""});
      }
    }
    if (node.Type !== "NodeBlockQueryEmbed" && node.Children) {
      for (let i=node.Children.length-1;i>=0;i--) stack.push(node.Children[i]);
    }
  }
  const outline = buildEquationOutline(events,docId);
  const equations = new Map<string,NavEntry[]>();
  if (outline.ok) for (const target of outline.targets) {
    const {blockId,line} = target;
    const list = equations.get(blockId) ?? [];
    list.push({kind:"equation",blockId,line,anchor:"eq-"+blockId+"-"+list.length,
      title:(english ? "Eq. " : "式 ")+formatEquationNumber(target.number)});
    equations.set(blockId,list);
  }
  const navigation:NavEntry[] = [];
  const levels:{level:number;number:number}[] = [];
  const siblings = new Map<string,number>();
  const series = new Map<string,number>();
  let proof = "";
  for (const {id,heading,tags} of blocks.values()) {
    if (heading) {
      while (levels.length && levels[levels.length-1].level >= heading) levels.pop();
      const parent = levels.map(x=>x.number).join(".");
      const number = (siblings.get(parent) ?? 0)+1;
      siblings.set(parent,number);
      levels.push({level:heading,number});
      proof = "";
    }
    const section = levels.map(x=>x.number).join(".");
    for (const item of tags) {
      const group = groups.get(item.id)!;
      if (group.members[0] !== id) continue;
      const tag = types.get(group.type) ?? {id:group.type,...group.fallback,note:""};
      if (["proof","proof-sketch","alternative-proof"].includes(group.type)) proof = group.id;
      let number = "";
      if (group.numbered) {
        const counter = tag.counter === "none" ? group.type : tag.counter;
        const local = counter === "claim" || counter === "step";
        const style = format.style;
        const scope = style === "section" || style === "auto" ? section :
          style === "chapter" ? String(levels[0]?.number ?? "") : "";
        const key = JSON.stringify([scope,counter,style==="auto" && local ? proof : ""]);
        const n = (series.get(key) ?? 0)+1;
        series.set(key,n);
        const prefix = style==="auto" && counter==="assumption" ? "H" :
          (style==="auto" && local) || !scope ? "" : scope+".";
        number = prefix+sequenceGlyph(style==="auto" ? "decimal" : style,n);
      }
      try {
        const result = formatTag(format[engine],engine,tag,number,group.title,english);
        group.caption = result.text;
        group.source = result.source;
      } catch {
        group.caption = [english ? tag.en : tag.zh,number,group.title].filter(Boolean).join(" ");
      }
      group.compact = [english ? tag.short : tag.zh,number].filter(Boolean).join(" ");
      navigation.push({kind:"tag",blockId:id,title:group.caption,anchor:"tag-"+group.id});
    }
    navigation.push(...(equations.get(id) ?? []));
  }
  return {blocks,groups,navigation};
}

export type Structure = ReturnType<typeof documentStructure>;

// Preserve overlapping groups. Editing one group never implicitly steals another group's blocks.
export function planChange(data:Structure, id:string, members:string[], next?:Stamp) {
  const selected = new Set(members);
  if (next && (!selected.size || next.id !== id || members.some(k=>!data.blocks.has(k)))) throw Error("selection");
  const changes = [];
  for (const block of data.blocks.values()) {
    const old = block.tags.findIndex(x=>x.id === id);
    const include = next && selected.has(block.id);
    if (!include && old < 0) continue;
    const tags = block.tags.filter(x=>x.id !== id);
    if (include) tags.splice(old < 0 ? tags.length : old,0,next);
    const value = tags.length ? encodeURIComponent(JSON.stringify(tags)) : "";
    decode(value);
    if (block.value !== value) changes.push({id:block.id,attrs:{[tagAttribute]:value}});
  }
  return changes;
}
