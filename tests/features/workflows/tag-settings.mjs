import { toolPopupCss } from "../../../src/editor/tool-popup.ts";
import { openTagDialog } from "../../../src/features/structure-tags/dialog.ts";
import { documentStructure, planChange, stamp } from "../../../src/features/structure-tags/navigation.ts";
import { mountTagSettings } from "../../../src/features/structure-tags/settings.ts";
import {
  readCatalog, catalogDelta, exportCatalog, importCatalog, defaultCatalog, tagNote,
} from "../../../src/features/structure-tags/catalog.ts";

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
  const formula = tree.Children.at(-1);
  formula.Type = "NodeMathBlock";
  formula.Children = [{Type:"NodeMathBlockContent",Data:String.raw`a /* <eq:a> */ \ b /* <eq:b> */`}];
  const nav = read().navigation;
  assert(nav.map(n=>n.title).join("|") === "定义 1.1|定理 1.2|证明|断言 1|证明|断言 1|引理 2.1|式 (1)|式 (2)",
    "shared result numbering, local proof counters and sub-equations: "+nav.map(n=>n.title));
  assert(new Set(nav.map(n=>n.anchor)).size === nav.length, "unique targets within one block");
}
