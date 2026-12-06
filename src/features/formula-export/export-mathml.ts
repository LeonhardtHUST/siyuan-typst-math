// KaTeX already exposes MathML without the HTML renderer's font dependencies.
// This isolated serializer retains mathematical structure, never host markup.
import { FormulaExportFailure } from "./document-export-job.ts";

const namespace = "http://www.w3.org/1998/Math/MathML";
const tags = new Set(("math semantics annotation mrow mi mn mo mtext mspace mfrac msqrt mroot mstyle menclose " +
  "mover munder munderover msup msub msubsup mmultiscripts mprescripts none mtable mtr mtd mpadded mphantom").split(" "));
const attrs = new Set(("display mathvariant mathsize mathcolor mathbackground scriptlevel displaystyle class stretchy symmetric " +
  "largeop movablelimits form separator fence accent accentunder lspace rspace minsize maxsize width height depth " +
  "linethickness bevelled columnalign rowalign columnspacing rowspacing columnlines rowlines framespacing frame equalrows equalcolumns " +
  "columnspan rowspan align rowspacing columnspacing voffset notation encoding").split(" "));
const safeValue = /^[A-Za-z0-9#.,%+_() -]{1,256}$/;
const escape = (s:string) => s.replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));

export function safeExportMathMl(raw: string): string {
  if (typeof raw !== "string" || raw.length > 256_000 || typeof document === "undefined" ||
      /<!\s*(?:doctype|entity)|<\?/i.test(raw)) throw new FormulaExportFailure("presentation");
  // Inert template does not fetch from a discarded href/src or expand a DTD.
  const template = document.createElement("template");
  template.innerHTML = raw;
  const math = [...template.content.querySelectorAll("math")];
  if (math.length !== 1 || math[0].namespaceURI !== namespace) throw new FormulaExportFailure("presentation");
  let nodes = 0;
  const build = (node: Node, depth: number): string => {
    if (++nodes > 10_000 || depth > 80) throw new FormulaExportFailure("budget");
    if (node.nodeType === 3) return escape(node.nodeValue ?? "");
    if (node.nodeType !== 1) throw new FormulaExportFailure("presentation");
    const element = node as Element;
    const tag = element.localName;
    if (element.namespaceURI !== namespace || !tags.has(tag)) throw new FormulaExportFailure("presentation");
    let encodedAttrs = tag === "math" ? ` xmlns="${namespace}"` : "";
    for (const { localName, value, namespaceURI } of [...element.attributes]) {
      if (localName === "xmlns" && tag === "math" && value === namespace) continue;
      if (localName === "class" && value === "") continue;
      if (localName === "encoding" && tag === "annotation" && value === "application/x-tex") {
        encodedAttrs += ' encoding="application/x-tex"';
        continue;
      }
      if (namespaceURI !== null || !attrs.has(localName) || !safeValue.test(value) || /\b(?:url|var)\s*\(/i.test(value) || localName === "encoding") {
        throw new FormulaExportFailure("presentation");
      }
      encodedAttrs += ` ${localName}="${escape(value)}"`;
    }
    if (tag === "annotation" && [...element.childNodes].some(child => child.nodeType !== 3)) throw new FormulaExportFailure("presentation");
    return `<${tag}${encodedAttrs}>${[...element.childNodes].map(child=>build(child,depth+1)).join("")}</${tag}>`;
  };
  return build(math[0],0);
}
