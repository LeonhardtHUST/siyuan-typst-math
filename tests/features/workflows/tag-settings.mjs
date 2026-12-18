import { createTagSession } from "../../../src/features/structure-tags/session.ts";
import { toolPopupCss } from "../../../src/editor/tool-popup.ts";
import { openTagDialog } from "../../../src/features/structure-tags/dialog.ts";
import { documentStructure, planChange, stamp } from "../../../src/features/structure-tags/navigation.ts";
import { defaultFormat, presets } from "../../../src/features/structure-tags/template.ts";
import { mountTagSettings } from "../../../src/features/structure-tags/settings.ts";
import {
  readCatalog, catalogDelta, exportCatalog, importCatalog, defaultCatalog, tagNote,
} from "../../../src/features/structure-tags/catalog.ts";

async function waitFor(condition, description) {
  const deadline = performance.now() + 3000;
  while (!condition()) {
    if (performance.now() >= deadline) throw Error("Timed out waiting for " + description);
    await new Promise(resolve => setTimeout(resolve, 16));
  }
}

export async function tagSettings() {
  const assert = (ok, reason) => { if (!ok) throw Error(reason); };
  const root = document.createElement("div");
  document.body.append(root);
  const builtins = defaultCatalog();
  let saved = [], writes = 0, reject = false;
  const get = () => readCatalog(saved);
  const save = async items => {
    if (reject) throw Error("offline");
    saved = catalogDelta(items);
    writes++;
  };
  const mount = english => mountTagSettings(root, get, save, english);
  const find = selector => root.querySelector(selector);
  const action = name => find('[data-tag-action="' + name + '"]');
  const field = key => find('[name="' + key + '"]');
  const choose = id => find('[data-tag-id="' + id + '"]').click();
  const click = async name => {
    action(name).click();
    await Promise.resolve();
  };
  const upload = async data => {
    const files = new DataTransfer();
    files.items.add(new File([data], "tags.json", {type:"application/json"}));
    const input = find("input[type=file]");
    input.files = files.files;
    await input.onchange();
  };

  mount(false);
  assert(new Set(builtins.map(item => item.id)).size === builtins.length &&
    builtins.every(item => item.zh && item.en && item.short && item.note), "complete presets");
  choose("theorem");
  assert(field("short").value === "Thm." && field("counter").value === "result" && action("delete").hidden, "preset");
  await click("delete");
  assert(!writes && action("confirm").hidden, "built-in deletion refused");
  field("short").value = "Th.";
  await click("save");
  assert(saved.length === 1 && saved[0].id === "theorem" && saved[0].short === "Th.", "save only overrides");
  await click("new");
  field("zh").value = "猜测";
  field("en").value = "Guess";
  field("short").value = "G.";
  field("note").value = "<em>draft</em>";
  reject = true;
  await click("save");
  assert(find("[role=alert]") && field("en").value === "Guess" && writes === 1, "keep failed draft");
  reject = false;
  await click("save");
  const id = saved[1].id;
  assert(saved.length === 2 && id.startsWith("custom-") && !find("em"), "add custom tag");
  const exported = exportCatalog(get());
  assert(importCatalog(exported).length === builtins.length + 1, "full export");
  await click("delete");
  await click("cancel");
  assert(saved.length === 2, "cancel delete");
  await click("delete");
  await click("confirm");
  assert(saved.length === 1 && !get().some(item => item.id === id), "delete custom tag");
  await upload(exported);
  await click("confirm");
  assert(saved.length === 2 && saved[1].id === id, "import preserves ID");
  const previous = writes;
  for (const invalid of ["{", JSON.stringify({...JSON.parse(exported), version:0}),
    JSON.stringify({...JSON.parse(exported), items:[saved[1], saved[1]]})]) {
    await upload(invalid);
    assert(find("[role=alert]") && writes === previous && action("confirm").hidden, "reject invalid import");
  }
  mount(true);
  root.style.width = "320px";
  choose("proof");
  const proof = builtins.find(item => item.id === "proof");
  assert(field("note").value === tagNote(proof, true) && field("short").value === "Proof", "English hints");
  assert(root.scrollWidth <= root.clientWidth, "narrow layout");
  await click("save");
  assert(!saved.some(item => item.id === proof.id), "preserve localized notes");
  await click("reset");
  await click("confirm");
  assert(!saved.length && get().length === builtins.length, "reset");
  await tagTemplates(root, assert);
  await tagGroups(assert);
}

async function tagGroups(assert) {
  const css = document.createElement("style");
  css.textContent = toolPopupCss;
  document.body.append(css);
  const id = i => "2026121512000" + i + "-abcdefg";
  const items = defaultCatalog();
  const tree = {
    ID:id(0), Type:"NodeDocument",
    Children:["NodeParagraph", "NodeMathBlock", "NodeList"].map((Type,i) => ({Type, ID:id(i+1), Properties:{}})),
  };
  const read = () => documentStructure(tree, id(0), items, false);
  let jumped, refused = false;
  const persist = async (key, members, next) => {
    if (refused) throw Error("stale");
    for (const {id, attrs} of planChange(read(), key, members, next)) {
      Object.assign(tree.Children.find(node => node.ID === id).Properties, attrs);
    }
  };
  const open = selected => openTagDialog({
    document, items, data:read(), english:false, selected, jump:value => { jumped = value; }, save:persist,
  });
  const modal = () => document.querySelector('[data-typst-tag-dialog][role=dialog]');
  const action = key => modal().querySelector('[data-tag-action="' + key + '"]');
  const field = key => modal().querySelector('[name="' + key + '"]');
  const edit = key => modal().querySelector('[data-group-id="' + key + '"] [data-tag-action=edit]').click();
  const toggle = () => document.dispatchEvent(new KeyboardEvent("keydown", {key:"Escape", bubbles:true, cancelable:true}));
  const click = async name => { action(name).click(); await Promise.resolve(); };
  const anchor = document.createElement("button");
  document.body.append(anchor);
  anchor.focus();
  const firstClose = open([id(1), id(2)]);
  assert(modal().getBoundingClientRect().width > 0 && field("numbered").offsetWidth < 55, "compact dialog");
  const position = modal().offsetLeft;
  modal().querySelector("header").dispatchEvent(new PointerEvent("pointerdown", {isPrimary:true, clientX:position}));
  window.dispatchEvent(new PointerEvent("pointermove", {clientX:position + 16}));
  window.dispatchEvent(new PointerEvent("pointerup"));
  assert(modal().offsetLeft === position + 16, "draggable window");
  field("search").value = "thm.";
  field("search").dispatchEvent(new Event("input"));
  assert(field("type").value === "theorem" && field("numbered").checked, "search and numbering");
  field("title").value = "采样";
  refused = true;
  await click("save");
  assert(modal().querySelector("[data-error]") && !read().groups.size, "failed edit remains open");
  refused = false;
  await click("save");
  assert(!modal() && document.activeElement === anchor, "restore focus");
  const result = [...read().groups.values()][0];
  assert(result.members.length === 2 && result.caption === "定理 1（采样）", "group two different block types");
  const initial = stamp("custom", {id:"custom-orphan", zh:"孤例", en:"Isolated", short:"Iso.", counter:"none"}, "", false);
  await persist(initial.id, [id(1)], initial);

  open([id(3)]);
  firstClose(true);
  assert(document.querySelectorAll("[data-typst-tag-dialog]").length === 1, "rapid reopen");
  await click("overview");
  edit(result.id);
  await click("include");
  await click("save");
  assert(read().groups.get(result.id).members.length === 3, "include blocks");
  open([id(1), id(2)]);
  await click("overview");
  edit(result.id);
  await click("exclude");
  await click("save");
  assert(read().groups.get(result.id).members.join() === id(3), "exclude selected blocks");
  open([]);
  edit(initial.id);
  assert(field("type").value === initial.type && !field("numbered").checked, "orphan name and rules");
  await click("dissolve");
  await click("confirm");
  assert(read().groups.size === 1 && read().groups.has(result.id), "remove only the chosen group");
  open([]);
  await click("jump");
  assert(jumped === id(3), "jump to new first member");
  const property = "--typst-motion-factor";
  const style = document.documentElement.style;
  const old = style.getPropertyValue(property);
  style.setProperty(property, "0");
  open([]);
  toggle();
  assert(!document.querySelector("[data-typst-tag-dialog]"), "escape without animation");
  style.setProperty(property, old);
  open([])(true);
  assert(!document.querySelector("[data-typst-tag-dialog]"), "host cleanup");
  css.remove();

  // Export and editor use the same order even if a heading level is skipped.
  tree.Children = [2,"definition","theorem","proof","claim","proof","claim",1,"lemma"].map((kind,i)=>
    typeof kind === "number" ? {ID:id(i+1),Type:"NodeHeading",HeadingLevel:kind} :
      {ID:id(i+1),Type:"NodeParagraph",Properties:{}});
  for (const [i,type] of [[2,"definition"],[3,"theorem"],[4,"proof"],[5,"claim"],[6,"proof"],[7,"claim"],[9,"lemma"]]) {
    const tag = items.find(t=>t.id===type);
    await persist("group"+i,[id(i)],stamp("group"+i,tag,"",tag.counter!=="none"));
  }
  // A restored window can mount tagged blocks before the document ID and
  // the kernel's first successful read. No user input should be necessary.
  const panel = document.createElement("div");
  panel.className = "protyle";
  panel.innerHTML = '<div class="protyle-wysiwyg"><div custom-typst-structure="saved" data-node-id="'+id(3)+'"><div class="protyle-attr"></div></div></div>';
  document.body.append(panel);
  const original = window.fetch;
  let reads = 0;
  window.fetch = async path => {
    if (path === "/api/block/getBlockInfo") return Response.json({code:0,data:{rootID:id(0),box:id(1),path:"/"+id(0)+".sy"}});
    assert(path === "/api/file/getFile","expected saved tree");
    return ++reads === 1 ? new Response(null,{status:503}) : Response.json(tree);
  };
  const session = createTagSession({
    doc:document, catalog:()=>items, english:false, docId:()=>panel.dataset.docId,
    engine:()=>"typst", format:()=>defaultFormat(false), render:async()=>document.createElement("span"),
  });
  const wait = ms=>new Promise(resolve=>setTimeout(resolve,ms));
  try {
    await wait(100);
    assert(!reads,"wait for document ID");
    panel.dataset.docId=id(0);
    await waitFor(() => panel.querySelector("[data-typst-structure-title]"), "restored tag title");
    assert(reads===2 && panel.querySelector("[data-typst-structure-title]")?.dataset.typstStructureTitle==="定理 1.2",
      "recover once after transient read failure");
    reads=0;
    session.invalidate();
    await waitFor(() => reads > 0, "first read after invalidation");
    assert(reads===1,"retry is pending");
    session.dispose();
    await wait(350);
    assert(reads===1 && !panel.querySelector("[data-typst-structure-member]"),"cancel retry on unload");
  } finally {
    session.dispose();
    window.fetch=original;
    panel.remove();
  }
  const formula = tree.Children.at(-1);
  formula.Type = "NodeMathBlock";
  formula.Children = [{Type:"NodeMathBlockContent",Data:String.raw`a /* <eq:a> */ \ b /* <eq:b> */`}];
  const nav = read().navigation;
  assert(nav.map(n=>n.title).join("|") === "定义 1.1|定理 1.2|证明|断言 1|证明|断言 1|引理 2.1|式 (1)|式 (2)",
    "shared result numbering, local proof counters and sub-equations: "+nav.map(n=>n.title));
  assert(new Set(nav.map(n=>n.anchor)).size === nav.length, "unique targets within one block");
  tree.Children[0].HeadingLevel = 1;
  tree.Children[7].HeadingLevel = 2;
  for (const [style,expected] of Object.entries({
    chapter:"1.3", section:"1.1.1", decimal:"3", roman:"ⅲ", "roman-upper":"Ⅲ", circled:"③", alphabetic:"C",
  })) {
    const doc = documentStructure(tree,id(0),items,true,{...defaultFormat(true),style});
    assert(doc.groups.get("group9").caption==="Lemma "+expected,style+" numbering");
    assert(doc.navigation.at(-1).title==="Eq. (2)", "equations stay independent");
  }
}

async function tagTemplates(root, assert) {
  let engine = "typst", saved = defaultFormat(false), calls = 0;
  let hold, finish, fail = false, refuse = false;
  const result = value => {
    const node = document.createElement("span");
    node.textContent = value;
    return node;
  };
  mountTagSettings(root, defaultCatalog, async () => {}, false, {
    engine: () => engine, get: () => saved,
    save: async value => {
      if (refuse) throw Error("offline");
      saved = value;
    },
    async render(value, signal) {
      calls++;
      if (fail) return null;
      if (hold) {
        hold = false;
        return new Promise(resolve => { finish = () => {
          assert(signal.aborted, "cancel superseded preview");
          resolve(result("stale"));
        }; });
      }
      return result(engine + " " + value);
    },
  });
  const section = root.querySelector("[data-tag-template]");
  const find = selector => section.querySelector(selector);
  const action = key => find('[data-template-action="' + key + '"]');
  const source = find('[name=tag-format]');
  const style = find('[name=tag-style]');
  const output = find("[data-tag-preview]");
  const choices = [...section.querySelectorAll('[data-template-action=preset]')];
  const tick = () => new Promise(resolve => setTimeout(resolve, 0));
  const changeEngine = async next => {
    engine = next;
    section.dispatchEvent(new Event("typst-tag-engine-change"));
    await tick();
  };
  // The template editor starts hidden until its first ResizeObserver delivery.
  // Wait for a rendered preview before editing, as a timer tick can precede layout.
  await waitFor(() => calls > 0 && !action("save").disabled, "initial tag preview");
  assert(choices.length === 6 && style.options.length === 8, "presets and styles");
  assert(root.scrollWidth <= root.clientWidth, "narrow preview");
  for (let i = 0; i < 6; i++) {
    choices[i].click();
    assert(source.value === presets(engine)[i] && choices[i].getAttribute("aria-pressed") === "true", "choose preset");
  }
  const start = source.value.indexOf("{zh}");
  source.setSelectionRange(start, start + 4);
  find('[data-template-key="short"]').click();
  assert(source.value.includes("{short}") && !source.value.includes("{zh}") &&
    source.selectionStart === start + 7 && source.selectionEnd === start + 7, "replace selection");
  style.value = "roman-upper";
  style.dispatchEvent(new Event("change"));
  await waitFor(() => !action("save").disabled, "Roman numeral preview");
  assert(output.textContent.includes("Ⅰ") && !action("save").disabled, "live Roman numeral preview");
  const before = source.value;
  refuse = true;
  await action("save").onclick();
  assert(find("[role=alert]") && saved.style === "auto" && source.value === before, "preserve unsaved draft");
  refuse = false;
  await action("save").onclick();
  assert(saved.typst === before && saved.style === "roman-upper", "persist active engine");
  hold = true;
  choices[0].click();
  const draft = source.value;
  await changeEngine("katex");
  finish();
  await tick();
  assert(source.value === saved.katex && output.textContent.startsWith("katex "), "stable after engine switch");
  choices[4].click();
  await tick();
  await action("save").onclick();
  assert(saved.katex === presets(engine)[4] && saved.typst === before, "leave other draft unsaved");
  await changeEngine("typst");
  assert(source.value === draft, "remember draft by engine");
  source.value = "";
  source.dispatchEvent(new Event("input"));
  await waitFor(() => source.getAttribute("aria-invalid") === "true", "invalid template feedback");
  assert(source.getAttribute("aria-invalid") === "true" && action("save").disabled, "invalid template");
  fail = true;
  action("reset").click();
  await tick();
  assert(action("save").disabled && !action("retry").hidden, "decline unrendered template");
  fail = false;
  action("retry").click();
  await tick();
  assert(!action("save").disabled && source.value === defaultFormat(false).typst &&
      style.value === "auto" && calls > 0, "restore default and retry");
}
