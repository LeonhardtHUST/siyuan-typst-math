import { equationStyles, type EquationStyle } from "../equation-reference/row-labels.ts";
import { tagNote, type TagType } from "./catalog.ts";

export type TagEngine = "typst" | "katex";
export type TagFormat = {typst:string;katex:string;style:"auto"|EquationStyle};

export function presets(engine:TagEngine):string[] {
  const normal = ["{en} {number}", "{short} {number}", "{zh} {number}"];
  return [...normal,...normal.map(s=>engine==="typst" ? "bold("+s+")" : "\\textbf{"+s+"}")];
}
export function defaultFormat(english:boolean):TagFormat {
  const template = presets("typst")[english ? 0 : 2];
  return {typst:template,katex:template,style:"auto"};
}
const token = /\{(en|zh|short|note|title|number)\}/g;
const run = /\{(?:en|zh|short|note|title|number)\}(?:[ ]*\{(?:en|zh|short|note|title|number)\})*/g;
function valid(template:unknown):template is string {
  return typeof template==="string" && template.length<=512 && !/[\x00-\x1f]/.test(template) &&
    /\{(?:en|zh|short|note|title|number)\}/.test(template);
}

export function readFormat(raw:unknown,english:boolean):TagFormat {
  const result = defaultFormat(english);
  if (raw && typeof raw==="object") {
    const data = raw as Partial<TagFormat>;
    for (const key of ["typst","katex"] as const) if (valid(data[key])) result[key]=data[key];
    result.style=equationStyles.find(s=>s===data.style) ?? "auto";
  }
  return result;
}

function texText(text:string) {
  return text.replace(/[\\{}#$%&_~^]/g,x=>({
    "\\":"\\textbackslash{}", "~":"\\textasciitilde{}", "^":"\\textasciicircum{}",
  }[x] ?? "\\"+x));
}

// Static syntax is authored by the template editor. Fields from documents and
// imported catalogs are literals, never a second round of template or code.
export function formatTag(template:string, engine:TagEngine, tag:TagType, number:string, title:string, english:boolean) {
  if (!valid(template)) throw Error("template");
  const fields = {...tag,number,title,note:tagNote(tag,english)};
  const fill = (s:string) => s.replace(token, (_,key:keyof typeof fields)=>fields[key]);
  const suffix = title && !template.includes("{title}") ? (english ? " ("+title+")" : "（"+title+"）") : "";
  // Bookmarks cannot carry math markup. Strip formatting before inserting
  // literal values so a title containing parentheses or TeX survives intact.
  const plain = engine==="typst" ? template.replace(/\b(?:bold|italic|upright)\(([^()]*)\)/g,"$1").replace(/"/g,"")
    : template.replace(/\\(?:textbf|textit|text|mathbf|mathrm|boldsymbol)\{((?:[^{}]|\{[^{}]*\})*)\}/g,"$1").replace(/\\[,; ]/g," ");
  const text = fill(plain).trim()+suffix;
  const source = template.replace(run,(part:string,offset:number)=>{
    const value = fill(part).trim();
    const prefix = template.slice(0,offset);
    if (engine==="katex") {
      const escaped = texText(value);
      return /\\(?:text|textbf|textit)\{[^{}]*$/.test(prefix) ? escaped : "\\text{"+escaped+"}";
    }
    const literal = JSON.stringify(value);
    if ((prefix.replace(/\\./g,"").match(/"/g)?.length ?? 0)%2) return literal.slice(1,-1);
    // Typst's math bold() alone leaves quoted words at regular text weight.
    if (!/\bbold\(\s*$/.test(prefix)) return literal;
    // The bundled CJK face has a single weight. Thicken those outlines too.
    const stroke = /\p{Script=Han}/u.test(value) ? "stroke:0.025em," : "";
    return '#text(weight:"bold",'+stroke+literal+')';
  }) + (suffix ? (engine==="typst" ? " "+JSON.stringify(suffix) : "\\text{"+texText(suffix)+"}") : "");
  if (!text.trim() || source.length>8192) throw Error("template");
  return {source,text};
}
