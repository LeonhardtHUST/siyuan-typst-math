// node tests/renderer/equation-picker.browser-verify.mjs
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { pathToFileURL } from "node:url";
import { build } from "esbuild";
import { searchEquations } from "../../src/features/equation-reference/picker-search.ts";
import { buildEquationOutline, equationBlockEvents } from "../../src/features/equation-reference/outline.ts";

import { keyOf } from "../../src/features/equation-reference/interdoc.ts";
import { createWorkspaceReferences } from "../../src/features/equation-reference/workspace.ts";

const db = new DatabaseSync(":memory:");
const id = n => "20261210000000-" + String(n).padStart(7, "0");
db.exec(`CREATE TABLE blocks (id, root_id, box, hpath, type, content, markdown, updated);
  CREATE TABLE attributes (block_id, name, value);`);
const books = [{id:id(10),name:"A"}, {id:id(11),name:"B"}];
const rows = [];
const docs = {};
for (const [doc, book, name, entries] of [
  [1,10,"Start",[[4,"eq:x","x = 1"]]],
  [2,10,"Second",[[5,"eq:y","y = 1"]]],
  [3,11,"Second",[[6,"eq:x","h(t) = t^2"],[7,null,"q(x)=x /* <eq:q> */ \\ g_T(x) = x /* <eq:g> */"]]],
]) {
  const events = [];
  for (const [n,label,source] of [[doc,null,""],...entries]) {
    const row = {id:id(n),root_id:id(doc),box:id(book),hpath:"/"+name,source};
    db.prepare("INSERT INTO blocks VALUES(?,?,?,?,?,?,?,?)").run(row.id,row.root_id,row.box,row.hpath,
      n===doc?"d":"m",source,source,n);
    if (n===doc) continue;
    rows.push(row);
    if (label) db.prepare("INSERT INTO attributes VALUES(?,'custom-typst-equation-label',?)").run(row.id,label);
    events.push(...equationBlockEvents(row.id,source,label,"decimal"));
  }
  docs[id(doc)] = buildEquationOutline(events,id(doc));
}
const deps = {
  post: async (path,{stmt,mode}) => {
    if (path==="/api/notebook/lsNotebooks") return {code:0,data:{notebooks:books}};
    assert.equal(path,"/api/query/sql");
    assert.equal(mode,"readonly");
    return {code:0,data:db.prepare(stmt).all()};
  },
  outline: async doc => docs[doc],
};
const search = async (query, scope="workspace") => (await searchEquations(deps,{documentId:id(1),scope,query})).matches;
assert.equal((await search("","document")).length,1);
assert.equal((await search("","notebook")).length,2);
assert.equal((await search("eq:x")).length,2);
assert.equal((await search("B/Second")).length,3);
assert.equal((await search("g_T(x)")).length,1);
assert.equal((await search("#3"))[0].target.label,"eq:g");
assert.equal((await search("@g_T"))[0].path,"/B/Second");
assert.equal((await search("' OR 1=1 --")).length,0);
await assert.rejects(searchEquations(deps,{documentId:"bad",scope:"document",query:""}));
// Drive the same SQLite lookup used in the editor and in the kernel, then pass
// the resolved display records into Chromium to check the actual pseudo-elements.
const service = createWorkspaceReferences({},deps.post,async (_,doc)=>docs[doc]);
const requests = [{blockId:id(4)},{blockId:id(5)},{blockId:id(6)},{blockId:id(7),label:"eq:g"},{blockId:id(1)}];
const read = ()=>service.resolve(id(1),requests,new AbortController().signal,docs[id(1)]);
const initial = await read();
const resolved = [...initial];
const incoming = [1,2,3].map(n=>({originId:id(n),blockId:id(4)}));
const batch = await service.resolve(id(1),incoming,new AbortController().signal);
assert.deepEqual(incoming.map(ref=>batch.get(keyOf(ref)).context.scope),["local","document","notebook"]);
db.exec("SAVEPOINT closed");
books.find(book=>book.id===id(11)).closed=true;
db.prepare("DELETE FROM blocks WHERE box=?").run(id(11));
const closed=await service.resolve(id(1),requests,new AbortController().signal,docs[id(1)],initial);
assert.equal(closed.get(keyOf(requests[2])).state,"unavailable");
db.exec("ROLLBACK TO closed");
db.exec("RELEASE closed");
delete books.find(book=>book.id===id(11)).closed;
assert.deepEqual(requests.map(ref=>initial.get(keyOf(ref)).state),["resolved","resolved","resolved","resolved","unrelated"]);
assert.equal(initial.get(keyOf(requests[3])).target.number,"N3");
db.prepare("UPDATE blocks SET hpath='/Ch 1/Second' WHERE root_id=?").run(id(3));
db.prepare("INSERT INTO blocks VALUES (?,?,?,?,?,?,?,?)").run(id(9),id(9),id(11),"/Ch 2/Second","d","Second","",1);
assert.deepEqual((await read()).get(keyOf(requests[2])).context.source,["B","Ch 1","Second"]);
service.rename({id:id(3),title:"Changed"});
assert.deepEqual((await read()).get(keyOf(requests[2])).context.source,["B","Changed"]);
// Move the original block, preserving its ID and using the destination's order.
db.prepare("UPDATE blocks SET root_id=?,box=?,hpath='/Second' WHERE id=?").run(id(2),id(10),id(6));
const prior=docs[id(2)];
docs[id(2)]=buildEquationOutline([...prior.events,...equationBlockEvents(id(6),"","eq:x","decimal")],id(2));
service.reset();
const moved=(await read()).get(keyOf(requests[2]));
assert.equal(moved.context.scope,"document");
assert.equal(moved.target.number,"N2");
docs[id(2)]=prior;
service.reset();
db.close();

async function verify({rows,docs,books,resolved}, createPicker, css, refreshInline, paste, installShortcut) {
  const assert = (value,name) => { if (!value) throw Error(name); };
  const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
  document.querySelector("style").textContent = css;
  const source = document.querySelector("[data-node-id]"), dom = source.firstElementChild;
  const root = source.parentElement;
  const calls = [];
  const instance = {transaction:(forward,undo)=>calls.push([forward,undo])};
  const own = rows[0].root_id;
  const host = {block:{rootID:own}, wysiwyg:{element:root},getInstance:()=>instance};
  const aliases = document.createElement("div");
  aliases.innerHTML = [rows[0].id,rows[1].id,rows[2].id,own].map(id=>
    '<span data-type="block-ref" data-subtype="s" data-id="'+id+'">Typst</span>').join(" ");
  root.append(aliases);
  const remote = new Map(resolved);
  const paint = ()=>refreshInline(root,docs[own],()=>true,"式 {number}",false,remote);
  paint();
  const [local,near,far,ordinary] = aliases.children;
  assert(local.dataset.typstReferenceText==="式 (1)" && near.dataset.typstReferenceText==="Second › 式 (1)","local or nearby");
  assert(far.dataset.typstReferenceText==="B › Second › 式 (1)" && far.textContent==="Typst","native text changed");
  assert(getComputedStyle(far,"::before").content.includes("svg") && getComputedStyle(far,"::after").content==='"式 (1)"',"duplicated breadcrumb");
  assert(!ordinary.hasAttribute("data-typst-reference-text"),"non-math alias hijacked");
  const info = remote.get(rows[2].id+"#");
  remote.set(rows[2].id+"#",{...info,state:"unavailable",previous:info.target});
  paint();
  assert(far.dataset.typstRefState==="unavailable" && far.dataset.typstReferenceText==="B › Second › 式 (1)","lost last verified display");
  aliases.remove();
  let slow = false, deleted = false;
  const picker = createPicker(document,{
    post:async(path,{stmt})=>{
      if (!stmt) return {code:0,data:{notebooks:books}};
      if (slow) await wait(100);
      return {code:0,data:stmt.includes("b.root_id=")?[rows[0]]:rows};
    },
    outline:async id=>docs[id],
    freshOutline:async id=>deleted ? null : docs[id],
    render:async()=>{
      const svg=document.createElementNS("http://www.w3.org/2000/svg","svg");
      svg.setAttribute("width","72");
      svg.setAttribute("height","20");
      return svg;
    },
  });
  const panel = ()=>document.querySelector('[data-typst-tool-popup=picker][role=dialog]');
  const results = ()=>[...panel().querySelectorAll('[role=option]')];
  const input = ()=>panel().querySelector("input");
  const key = code=>input().dispatchEvent(new KeyboardEvent("keydown",{key:code,cancelable:true,bubbles:true}));
  const open = async (repair,callback)=>{
    assert(picker.open(repair ?? source,own,host,repair,callback),"open");
    await wait(30);
    const r=panel().getBoundingClientRect();
    assert(r.width && r.right<=innerWidth && r.bottom<=innerHeight,"bounds");
    assert(input()===document.activeElement && results().length===5,"focus and result count");
  };
  dom.focus();
  getSelection().collapse(dom.firstChild,3);
  await open();
  key("ArrowDown");
  assert(results()[1].getAttribute("aria-selected")==="true","move selection");
  key("Enter");
  await wait(20);
  const inserted = dom.querySelector("[data-type=block-ref]");
  assert(!panel() && calls.length===1 && inserted.dataset.id===rows[1].id,"insert");
  assert(inserted.previousSibling.textContent==="One" && inserted.nextSibling.textContent==="Two","cursor");
  assert(!calls[0][1][0].data.includes("block-ref") && calls[0][0][0].data.includes("block-ref"),"undo");
  inserted.textContent = "See {number}";
  inserted.dataset.typstInlineEquationNumber = "(1)";
  await open(inserted);
  root.tabIndex = -1;
  root.focus(); // Native block-ref menus restore focus after invoking the action.
  await wait(140);
  assert(document.activeElement===input(),"repair lost focus to the editor");
  results()[4].click();
  await wait(20);
  assert(dom.querySelector("[data-type=block-ref]").textContent==="eq:g | See {number}","repair template");
  assert(calls.length===2 && !calls[1].flat().some(x=>x.data.includes("data-typst-")),"never persist presentation");
  await open();
  dom.append(" more");
  results()[0].click();
  await wait(20);
  assert(calls.length===2 && panel(),"stale insertion");
  key("Escape");
  assert(!panel(),"escape");
  let chosen;
  await open(undefined,(target,doc)=>{chosen=[target,doc];return true;});
  panel().querySelector('[data-scope=document]').click();
  await wait(10);
  assert(results().length===1,"scope");
  key("Enter");
  await wait(20);
  assert(chosen[1]===own && !panel() && calls.length===2,"paragraph callback");
  slow = true;
  picker.open(source,own,host);
  key("Escape");
  slow = false;
  await open();
  await wait(130);
  assert(results().length===5 && !document.querySelector("[inert]"),"stale query");
  deleted=true;
  key("Enter");
  await wait(15);
  assert(calls.length===2 && panel(),"confirmation trusted a deleted cached result");
  key("Escape");
  deleted = false;
  dom.textContent="One/eqrefTwo";
  dom.focus();
  getSelection().setBaseAndExtent(dom.firstChild,3,dom.firstChild,9);
  assert(picker.open(source,own,host,undefined,undefined,true),"slash picker");
  await wait(40);
  key("Enter");
  await wait(30);
  assert(dom.firstChild.textContent==="One" && dom.lastChild.textContent==="Two" &&
    dom.querySelector("[data-type=block-ref]") && calls.at(-1)[1][0].data.includes("/eqref"),"replace slash query and preserve undo");
  const stop = installShortcut(document,new WeakMap([[root,host]]),h=>picker.open(source,own,h,undefined,undefined,true));
  dom.textContent="One((Two";
  dom.focus();
  getSelection().collapse(dom.firstChild,5);
  const type = data=>dom.dispatchEvent(new InputEvent("beforeinput",{data,inputType:"insertText",bubbles:true,cancelable:true}));
  assert(type("a") && !panel() && !type("=") && panel(),"only ((= opens equation picker");
  await wait(160);
  root.focus();
  await wait(0);
  assert(input()===document.activeElement,"native hint stole focus after shortcut");
  key("Enter");
  await wait(30);
  const ref = dom.querySelector("[data-type=block-ref]");
  assert(ref && dom.firstChild.textContent==="One" && dom.lastChild.textContent==="Two" && !ref.textContent.includes("("),"shortcut stores a native anchor");
  stop();
  const convert = textPlain => {
    let result;
    const event = new CustomEvent("paste",{cancelable:true,detail:{
      textPlain,protyle:host,resolve:r=>result=r,
    }});
    paste(event);
    return event.defaultPrevented && result.siyuanHTML;
  };
  const shortcut = '(('+rows[0].id+' "eq:g"))';
  assert(convert(shortcut)==='<span data-type="block-ref" data-subtype="s" data-id="'+rows[0].id+'">eq:g</span>' && !convert("before "+shortcut) && !convert(shortcut.replace("eq:g","ordinary")),"scoped reference paste");
  picker.dispose();
  assert(!document.querySelector("[data-typst-tool-popup]"),"unload");
}
const work = mkdtempSync(join(tmpdir(),"equation-picker-"));
try {
  await build({stdin:{resolveDir:process.cwd(), contents:`
    import {refreshInline,equationLinksCss} from "./src/features/equation-reference/links.ts";
    import {createEquationPicker,pasteEquationReference,equationShortcut} from "./src/features/equation-reference/picker.ts";
    import {toolPopupCss} from "./src/editor/tool-popup.ts";
    (${verify})(${JSON.stringify({rows,docs,books,resolved})}, createEquationPicker, toolPopupCss+equationLinksCss, refreshInline,pasteEquationReference,equationShortcut)
      .then(()=>document.title="PASS",error=>document.title=error.stack);
  `},bundle:true,outfile:join(work,"app.js")});
  writeFileSync(join(work,"index.html"),`<!doctype html><meta charset="utf-8"><style></style>
  <main class="protyle-wysiwyg"><div data-node-id="${id(52)}" data-type="NodeParagraph"><div contenteditable="true">OneTwo</div></div></main>
  <script src="app.js"></script>`);
  for(const size of ["800,600","320,250"]) {
    const html=execFileSync(["/usr/bin/google-chrome","/usr/bin/chromium"].find(existsSync),
      ["--no-sandbox","--headless=new","--disable-gpu","--window-size="+size,"--user-data-dir="+join(work,"profile"),
        "--virtual-time-budget=4000","--dump-dom",pathToFileURL(join(work,"index.html")).href],
      {encoding:"utf8",stdio:["ignore","pipe","pipe"],timeout:20000});
    const result=html.match(/<title>([\s\S]*?)<\/title>/)?.[1];
    assert.equal(result,"PASS");
  }
  console.log("PASS: SQL scopes, source, symbols, number, keyboard insertion, repair, undo, stale searches, disposal");
} finally {rmSync(work,{recursive:true,force:true});}
