// node tests/renderer/equation-rows.browser-verify.mjs [real-three-row.svg]
import { build } from "esbuild";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const page = mkdtempSync(join(tmpdir(), "equation-rows-"));
const chrome = ["/usr/bin/google-chrome","/usr/bin/chromium"].find(existsSync);
const entry = readFileSync("src/index.ts","utf8");
const css = entry.split('style_element.id = "siyuan-typst-math-style";')[1].split("`")[1].replace(/\$\{\w+\}/g,"");
const fixture = process.argv[2] ? readFileSync(process.argv[2],"utf8") :
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g class="typst-page"><g class="typst-group">' +
  [0,22,78].map((y,i) => `<g transform="translate(0,${y})"><g class="typst-group"><rect width="30" height="${i===1?52:16}"/></g></g>`).join("") +
  '</g></g></svg>';

async function verify(css, fixture, sanitize, refresh, clear, open, popupCss) {
  const assert = (ok, message) => { if (!ok) throw Error(message); };
  const style = document.createElement("style");
  style.textContent = css + popupCss + "body{font:18px/1.4 sans-serif} main{width:640px} .katex-display{padding:6px 0;overflow:auto}";
  document.head.append(style);
  const root = document.querySelector("main");
  const block = root.firstElementChild;
  const holder = block.firstElementChild;
  const viewport = holder.firstElementChild;
  const shadow = viewport.attachShadow({mode:"open"});
  const svg = sanitize(fixture);
  assert(svg.ok, JSON.stringify(svg.detail));
  shadow.innerHTML = svg.svg;
  const output = shadow.firstElementChild;
  output.style.cssText = "width:130px;height:200px;margin:auto;display:block";
  const rows = [...output.querySelectorAll(".typst-group")].filter(group =>
    !group.querySelector(".typst-group"));
  assert(rows.length===3,"expected 3 real SVG rows, got " + rows.length);
  const source = "a &= b /* <eq:a> */ \\ c &= d/e \\ e &= g^2 /* <eq:c> roman */";
  block.dataset.content = source;
  const paint = () => refresh(root, () => true);
  paint();
  assert(getComputedStyle(viewport).isolation === "isolate", "the hover backdrop must stay above the page background");
  const badge = label => shadow.querySelector('[data-typst-row-label="eq:' + label + '"]');
  const center = el => { const r=el.getBoundingClientRect();return r.top+r.height/2; };
  const gap = () => holder.getBoundingClientRect().right - badge("c").getBoundingClientRect().right;
  assert(badge("a")?.textContent === "(1)" && badge("c")?.textContent === "(ⅰ)", "wrong numbers");
  assert(!badge("b") && Math.abs(center(rows[2])-center(badge("c"))) < 1 && Math.abs(center(rows[0])-center(badge("a"))) < 1, "incorrect row centers");
  assert(Math.abs(gap()-36)<1, "default inset " + gap());
  const middle = el => { const r=el.getBoundingClientRect();return r.left+r.width/2; };
  assert(Math.abs(middle(output)-middle(holder))<1,"short formula off center");
  output.style.width="550px";
  assert(viewport.scrollWidth===viewport.clientWidth && output.getBoundingClientRect().right < badge("c").getBoundingClientRect().left,
    "wide formula should use free space on the left "+viewport.clientWidth);
  root.style.setProperty("--typst-equation-inset","1em");
  assert(Math.abs(gap()-18)<1, "adjusted inset " + gap());
  root.style.width="310px";
  output.style.width="900px";
  assert(viewport.clientWidth>245 && holder.scrollWidth===holder.clientWidth,"wasted narrow space "+viewport.clientWidth);
  viewport.scrollLeft=100;
  assert(viewport.scrollLeft===100 && Math.abs(gap()-18)<1,"number scrolled off");
  root.style.width="640px";
  output.style.width="130px";
  block.dataset.content = "a &= b \\ c &= d/e \\ e &= g^2";
  block.setAttribute("custom-typst-equation-label","eq:c");
  paint();
  assert(!badge("a") && Math.abs(center(rows[2])-center(badge("c")))<1, "legacy last row");
  const replacement = output.cloneNode(true);
  shadow.replaceChildren(replacement);
  await Promise.resolve();
  assert(badge("c"), "lost on cached SVG replacement");
  clear(root);
  assert(!badge("c") && !holder.hasAttribute("data-typst-row-aligned"),"stale row decoration");
  const box=document.querySelector("textarea");
  box.value=block.dataset.content;
  box.focus();
  box.setSelectionRange(12,12);
  let edits=0;
  box.oninput=()=>edits++;
  open(document,"eq:base",async()=>{throw Error("unexpected block save")},()=>false,()=>{},"decimal",undefined,undefined,
    {box,panel:box.parentElement,toggle:document.querySelector("button")}, {base:"eq:base",hasBlockLabel:false,inherited:"decimal"});
  const modal=document.querySelector("dialog");
  assert(modal.querySelector("[data-equation-position]").value==="1","caret row");
  modal.querySelector("input").value="eq:middle";
  modal.querySelector("[data-equation-save]").click();
  assert(box.value===block.dataset.content.replace("d/e","d/e /* <eq:middle> */") && edits===1,"draft edit " + box.value);
  document.execCommand("undo");
  assert(box.value===block.dataset.content,"native undo");
  const openRow=()=>open(document,"eq:base",async()=>{throw Error("unexpected block save")},()=>false,()=>{},"decimal",undefined,undefined,
    {box,panel:box.parentElement,toggle:document.querySelector("button"),equationRow:1}, {base:"eq:base",hasBlockLabel:true,inherited:"decimal"});
  box.setSelectionRange(0,0);
  openRow();
  const auto=document.querySelector("dialog:last-of-type");
  assert(auto.querySelector("[data-equation-position]").value==="1" && !auto.querySelector("input").value,"row override");
  auto.querySelector("[data-equation-save]").click();
  assert(box.value.includes("d/e /* <eq:base-r2> */") && box.selectionEnd===box.value.indexOf("d/e")+3,"continue before marker");
  openRow();
  const remove=document.querySelector("dialog:last-of-type [data-equation-remove]");
  assert(!remove.hidden,"missing remove action");
  remove.click();
  assert(box.value===block.dataset.content,"remove marker");

  let reads=0, jumped="", closed=false;
  window.Lute = {New:()=>({
    SetProtyleWYSIWYG(){}, SetTextMark(){}, SetBlockRef(on){this.refs=on;},
    Md2BlockDOM(){return '<div contenteditable="true">Typst <span data-type="block-ref" data-subtype="s" data-id="'+block.dataset.nodeId+'">'+
      (this.refs ? 'Typst' : 'missing')+'</span> <span data-type="inline-math" data-content="x^2"></span> <span data-type="block-ref" data-subtype="s" data-id="20261129182053-ext0001">Typst</span></div>';},
  })};
  const backlinks = {
    referenceTemplate:"式 {number}",
    templates:{referenceTemplate:"式 {number}",notebookReferenceTemplate:"{source}{separator}式 {number}"},
    resolve:async (_,requests)=>new Map(requests.map((ref,i)=>[ref.originId+":"+ref.blockId+"#",
      {state:"resolved",target:{number:i?"7":"4",label:"eq:test"},context:i?{scope:"notebook",source:["Book","Doc"]}:{scope:"local",source:[]}}])),
    render:async code=>{const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");svg.dataset.code=code;return svg;},
    blockId:block.dataset.nodeId, documentId:"20261129182053-doc0001", showFirst:false, rowsOnly:false,
    targets:async()=>[{blockId:block.dataset.nodeId,label:"eq:base",state:"unique",number:"4"}],
    post:async path=>{
      if(path==="/api/notebook/lsNotebooks")return {code:0,data:{notebooks:[{id:"book",name:"Notes"}]}};
      reads++;return {code:0,data:[{id:"20261129182053-src0001",root_id:"20261129182053-doc0001",box:"book",anchor:"Typst",source_text:"test",hpath:"/Doc",excerpt:"<i>excerpt</i>"}]};},
    open:id=>{jumped=id;return true;},
  };
  open(document,"eq:base",async()=>{},()=>false,()=>{closed=true;},"decimal",undefined,undefined,
    {box,panel:box.parentElement,toggle:document.querySelector("button")}, undefined, backlinks);
  const manage=document.querySelector("dialog:last-of-type");
  const draft=manage.querySelector("input");
  draft.value="eq:unsaved";
  assert(reads===0,"backlinks fetched before opening the tab");
  manage.querySelector("[data-equation-backlinks]").click();
  await new Promise(resolve=>setTimeout(resolve,0));
  let copied;
  Object.defineProperty(navigator,"clipboard",{configurable:true,value:{writeText:async text=>copied=text}});
  manage.querySelector(".typst-reference-copy button").click();
  assert(["式","Eq."].some(anchor=>copied==='(('+block.dataset.nodeId+' "'+anchor+'"))'),"copy saved target despite unsaved draft "+JSON.stringify(copied));
  const jump=manage.querySelector("[data-equation-jump]");
  assert(reads===1 && jump && !jump.querySelector("i") && jump.title==="/Notes/Doc\nTypst 式 (4) x^2 Book › Doc › 式 (7)","reference template, literal name and path "+JSON.stringify(jump?.title));
  assert(manage.querySelector("header svg[data-code]")?.dataset.code==="(4)" && !jump.querySelector(":scope > .typst-backlink-reference"),"single number belongs in the title");
  assert(jump.querySelector("svg[data-code]")?.dataset.code==="x^2","formula in excerpt was not rendered");
  assert(getComputedStyle(manage.querySelector("section")).display==="none","numbering form is hidden");
  manage.querySelector("[data-equation-tabs] button").click();
  assert(draft.value==="eq:unsaved" && !manage.querySelector("section").hidden,"number draft survives switching tabs");
  backlinks.targets=async()=>["eq:first","eq:later"].map((label,i)=>({blockId:block.dataset.nodeId,label,line:i,state:"unique",number:String(5+i)}));
  manage.querySelector("[data-equation-backlinks]").click();
  await new Promise(resolve=>setTimeout(resolve,0));
  const targetRow=manage.querySelector(".typst-reference-copy select");
  targetRow.selectedIndex=1;
  manage.querySelector(".typst-reference-copy button").click();
  assert(copied==='(('+block.dataset.nodeId+' "eq:later"))',"row shortcut stores label, never a fixed number");
  manage.querySelector("[data-equation-jump]").click();
  assert(closed && jumped==="20261129182053-src0001","source jump closes the dialog");
}
try {
  await build({ stdin:{resolveDir:process.cwd(),contents:`
    import {sanitizeSvg} from "./src/renderer/svg-sanitizer.ts";
    import {refreshEquationDisplay,clearEquationDisplay} from "./src/features/equation-reference/display.ts";
    import {openLabelDialog,backlinkCss} from "./src/features/equation-reference/label.ts";
    import {toolPopupCss} from "./src/editor/tool-popup.ts";
    (${verify})(${JSON.stringify(css)},${JSON.stringify(fixture)},sanitizeSvg,refreshEquationDisplay,clearEquationDisplay,openLabelDialog,toolPopupCss+backlinkCss)
      .then(()=>document.title="PASS",err=>document.title=err.stack);
  `}, bundle:true, outfile:join(page,"app.js") });
  writeFileSync(join(page,"index.html"),'<!doctype html><meta charset="utf-8"><main class="protyle-wysiwyg"><div data-node-id="20261129182053-eq00001" data-type="NodeMathBlock"><div class="katex-display"><div data-typst-preview="block"></div></div></div></main><section><button>#</button><textarea></textarea></section><script src="app.js"></script>');
  const html=execFileSync(chrome,["--no-sandbox","--headless=new","--disable-gpu","--user-data-dir="+join(page,"profile"),"--dump-dom",pathToFileURL(join(page,"index.html")).href],{encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:25000});
  const result=html.match(/<title>([\s\S]*?)<\/title>/)?.[1];
  if(result!=="PASS") throw Error(result ?? "Missing test result");
  console.log("PASS: selective numbering, unequal row heights, inset, scroll, rerender, toolbar, undo, backlink navigation");
} finally { rmSync(page,{recursive:true,force:true}); }
