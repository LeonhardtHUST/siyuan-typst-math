import { addExportReferenceLinks, expandExportFootnotes, type ReferenceTable } from "../formula-export/document-export-references.ts";
/**
 * Native PDF preview: inject a self-contained transform before the preview
 * page requests `/api/export/exportPreviewHTML`.
 *
 * The preview page is a kernel-served document with inline script. We cannot
 * import plugin code there, so the map and the DOM transform are serialized
 * into one small script. The script both overrides `fetch` (the normal path,
 * before `Protyle.mathRender` sees the content) and installs a bounded
 * MutationObserver fallback for hosts where `fetch` was captured earlier.
 *
 * Only plugin-generated JSON and a constant script body are concatenated. The
 * map values are data URIs; `</script`, line separators and HTML-significant
 * characters are escaped before insertion.
 */

import { mathContentRepairPattern } from "../formula-export/repair-math-content.ts";
import type { NavEntry } from "../structure-tags/navigation.ts";
import { addPdfNavigation } from "./pdf-navigation.ts";
import { nativeBlockIdPattern, nativeImageBudget, type NativeFormulaMap } from "./formula-image-map.ts";

const scriptEndTag = /<\/script/gi;

export function escapeInlineScriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

const previewRepair = `var repairPattern=new RegExp(${JSON.stringify(mathContentRepairPattern)},"g");
function repair(html){
  return html.replace(repairPattern,function(_,p,v,s){
    if(v.indexOf('"')===-1)return p+v+s;
    return p+v.replace(/&/g,"&amp;").replace(/"/g,"&quot;").replace(/</g,"&lt;").replace(/>/g,"&gt;")+s;
  });
}`;

export function buildPreviewTransformScript(map: NativeFormulaMap, navigation: readonly NavEntry[] = [], references?:ReferenceTable): string {
  const serialized = escapeInlineScriptJson(map);
  const links = references ? `
var addLinks=(${addExportReferenceLinks.toString()});
var references=JSON.parse(${JSON.stringify(escapeInlineScriptJson(references))});
var expand=(${expandExportFootnotes.toString()});
function link(root){expand(root,undefined,references);return addLinks(root,references);}` : "function link(){return false;}";
  const outline = navigation.length ? `
var TYPST_PDF_OUTLINE=false;
var addNavigation=(${addPdfNavigation.toString()});
var entries=JSON.parse(${JSON.stringify(escapeInlineScriptJson(navigation))});
function navigate(root){
  var version=Number(String(window.process?.versions?.electron || "").split(".")[0]);
  return addNavigation(root,entries,TYPST_PDF_OUTLINE && version>=36);
}` : "function navigate(){return false;}";
  return `<script>(function(){
"use strict";
${outline}
${links}
var MAP=JSON.parse(${JSON.stringify(serialized)});
var TOTAL=0,REPLACED=0,MISSING=0,NAVIGATED=false;
var blockIdPattern=new RegExp(${JSON.stringify(nativeBlockIdPattern.source)});
var selector='span[data-subtype="math"][data-content],div[data-subtype="math"][data-content]';
function findBlockId(node){
  for(var current=node;current;current=current.parentElement){
    var nodeId=current.getAttribute("data-node-id"),id=current.getAttribute("id");
    if(nodeId&&blockIdPattern.test(nodeId))return id&&blockIdPattern.test(id)&&id!==nodeId?false:nodeId;
    if(id&&blockIdPattern.test(id))return id;
  }
  return null;
}
function imageMarkup(display,image){
  var w=Math.max(1,Math.round(image.width*100)/100),h=Math.max(1,Math.round(image.height*100)/100);
  var shift=(typeof image.baselineEm==="number"&&isFinite(image.baselineEm))?(image.baselineEm-image.height/11):0;
  var style=display==="block"?"display:block;max-width:100%;height:auto;margin:0.6em auto;":
    "max-width:100%;height:auto;vertical-align:"+shift+"em;";
  var img=document.createElement("img");
  img.src=image.src;img.width=w;img.height=h;img.alt="";
  img.className="typst-native-export typst-native-export--"+display;
  img.setAttribute("style",style);
  img.setAttribute("data-typst-native-export",display);
  return img;
}
function replaceNode(node,budget){
  if(!node||!node.getAttribute)return false;
  var source=node.getAttribute("data-content");
  if(source===null||source==="")return false;
  var display=String(node.tagName||"").toLowerCase()==="div"?"block":"inline";
  var blockId=findBlockId(node);
  var image=blockId===false?undefined:MAP[JSON.stringify([display,source,blockId])];
  if(!image||image.src.length>budget.remaining)return false;
  budget.remaining-=image.src.length;
  node.innerHTML="";node.appendChild(imageMarkup(display,image));
  node.removeAttribute("data-content");node.removeAttribute("data-subtype");
  node.setAttribute("data-typst-native-export",display);
  return true;
}
${previewRepair}
function transform(html){
  var template=document.createElement("template");template.innerHTML=repair(html);
  NAVIGATED=link(template.content);
  var nodes=template.content.querySelectorAll(selector),budget={remaining:${nativeImageBudget}};
  for(var i=0;i<nodes.length;i++){TOTAL++;if(replaceNode(nodes[i],budget))REPLACED++;else MISSING++;}
  NAVIGATED=navigate(template.content)||NAVIGATED;
  return template.innerHTML;
}
var domBudget={remaining:${nativeImageBudget}};
function replaceInDom(root){
  var preview=root.getElementById("preview");
  if(!preview)return;
  var nodes=preview.querySelectorAll(selector);
  for(var i=0;i<nodes.length;i++){if(replaceNode(nodes[i],domBudget)){REPLACED++;}}
  var content=preview.querySelector(".protyle-wysiwyg");
  if(content){link(content);navigate(content);}
}
try{
  var nativeFetch=window.fetch;
  if(typeof nativeFetch==="function"){
    window.fetch=function(input,init){
      var method=(init&&init.method)||(input&&input.method)||"GET";
      if(String(method).toUpperCase()!=="POST")return nativeFetch.apply(this,arguments);
      var target;
      try{target=new URL((input&&input.url)||input,location.href);}catch(e){return nativeFetch.apply(this,arguments);}
      if(target.origin!==location.origin||target.pathname!=="/api/export/exportPreviewHTML")return nativeFetch.apply(this,arguments);
      return nativeFetch.apply(this,arguments).then(async function(response){
        if(!response||!response.ok)return response;
        try{
          var json=await response.clone().json();
          if(!json||json.code!==0||!json.data||typeof json.data.content!=="string")return response;
          var before=REPLACED;
          var html=transform(json.data.content);
          if(REPLACED===before&&!NAVIGATED)return response;
          json.data.content=html;
          var headers=new Headers(response.headers);headers.set("content-type","application/json");
          headers.delete("content-length");headers.delete("content-encoding");
          var result=new Response(JSON.stringify(json),{status:response.status,statusText:response.statusText,headers:headers});
          if(response.body)void response.body.cancel().catch(function(){});
          return result;
        }catch(e){return response;}
      });
    };
  }
}catch(e){console.warn("[typst] preview fetch hook failed",e);}
function scheduleReplace(){
  try{replaceInDom(document);}catch(e){}
}
if(document.readyState==="loading"){document.addEventListener("DOMContentLoaded",scheduleReplace,{once:true});}
else{scheduleReplace();}
setTimeout(scheduleReplace,500);
setTimeout(scheduleReplace,1500);
try{
  var observer=new MutationObserver(function(){scheduleReplace();});
  observer.observe(document.documentElement,{childList:true,subtree:true});
  setTimeout(function(){observer.disconnect();},10000);
}catch(e){}
window.__typstNativeExport={get stats(){return {total:TOTAL,replaced:REPLACED,missing:MISSING};}};
})();</script>`;
}

export function injectPreviewTransform(html: string, script: string): string {
  if (script.length === 0) return html;
  // Match only the stock Electron preview's config. Unknown templates keep
  // their own PDF postprocessing and still get the linked contents list.
  const config = /(const buildExportConfig\s*=\s*\(unPagedPageSize\)\s*=>\s*\{[^<]{0,2048}?pdfOptions:\s*\{)(?=\s*printBackground:\s*true,)/;
  if (script.includes("var TYPST_PDF_OUTLINE=false;") && config.test(html)) {
    html = html.replace(config, "$1generateTaggedPDF:true,generateDocumentOutline:true,");
    script = script.replace("var TYPST_PDF_OUTLINE=false;", "var TYPST_PDF_OUTLINE=true;");
  }
  const head = /<head(?:\s[^>]*)?>/i.exec(html);
  if (head !== null && head.index !== undefined) {
    const at = head.index + head[0].length;
    return `${html.slice(0, at)}${script}${html.slice(at)}`;
  }
  return `${script}${html}`;
}

/** Defensive: never let a map value terminate the inline script tag. */
export function hasUnsafeScriptEndTag(value: string): boolean {
  scriptEndTag.lastIndex = 0;
  return scriptEndTag.test(value);
}
