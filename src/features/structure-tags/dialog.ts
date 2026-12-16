import { panelPopupMotion } from "../../editor/panel-motion.ts";
import { mountToolPopup } from "../../editor/tool-popup.ts";
import { tagNote, type TagType } from "./catalog.ts";
import { stamp, type Group, type Structure } from "./navigation.ts";

type Options = {
  document: Document;
  origin?: HTMLElement;
  english: boolean;
  items: TagType[];
  data: Structure;
  selected: string[];
  jump: (blockId:string) => void;
  save: (id:string, members:string[], next?:ReturnType<typeof stamp>) => Promise<void>;
};

const css = `
[data-typst-tag-dialog] :is(.tag-nav,.tag-members,.tag-row,.tag-check) {
  display:flex;align-items:center;gap:4px;min-width:0;flex-wrap:wrap;
}
[data-typst-tag-dialog] .tag-nav {border-bottom:1px solid var(--b3-border-color);padding-bottom:7px}
[data-typst-tag-dialog] .tag-nav [aria-pressed=true] {background:var(--b3-theme-primary-lightest);color:var(--b3-theme-primary)}
[data-typst-tag-dialog] .tag-nav small {margin-inline-start:auto;color:var(--b3-theme-on-surface)}
[data-typst-tag-dialog] .tag-list {max-height:min(360px,45vh);overflow:auto;overscroll-behavior:contain;scrollbar-width:thin}
[data-typst-tag-dialog] .tag-row {padding:5px 1px;gap:2px}
[data-typst-tag-dialog] .tag-row + .tag-row {border-top:1px solid var(--b3-border-color)}
[data-typst-tag-dialog] .tag-row [data-tag-action=jump] {
  min-width:100px;flex:1;display:block;text-align:start;white-space:normal;overflow-wrap:anywhere;color:var(--b3-theme-on-background);
}
[data-typst-tag-dialog] .tag-row small {display:block;font-size:11px;font-weight:400;color:var(--b3-theme-on-surface)}
[data-typst-tag-dialog] .tag-row [data-selected] small {color:var(--b3-theme-primary)}
[data-typst-tag-dialog] .tag-members > span {margin-inline-end:auto;color:var(--b3-theme-on-surface)}
[data-typst-tag-dialog] .tag-check {cursor:pointer;gap:6px}
[data-typst-tag-dialog] .tag-check input {margin:0;accent-color:var(--b3-theme-primary)}
[data-typst-tag-dialog] [data-tag-action=dissolve] {margin-inline-end:auto;color:var(--b3-theme-error)}
[data-typst-tag-dialog] [data-tag-action=confirm] {background:var(--b3-theme-error)}
[data-typst-tag-dialog] section button.b3-button {height:auto;min-height:26px;padding:4px 7px;font-size:12px}
[data-typst-tag-dialog] section > input.b3-text-field {width:100%;height:28px;padding-block:0;box-sizing:border-box}
[data-typst-tag-dialog] section > .tag-help {color:var(--b3-theme-on-surface);font-size:12px;overflow-wrap:anywhere}
[data-typst-tag-dialog] section > [role=status]:empty {display:none}
`;

type Handle = (immediate?:boolean) => void;
const instances = new WeakMap<Document, Handle>();

async function copyText(doc:Document, text:string) {
  const clipboard = doc.defaultView?.navigator.clipboard;
  if (clipboard) {
    try { await clipboard.writeText(text); return true; }
    catch { /* Some host windows expose the Clipboard API but decline the request. */ }
  }
  const previous = doc.activeElement as HTMLElement | null;
  const input = doc.createElement("textarea");
  input.value = text;
  input.style.cssText = "position:fixed;opacity:0;pointer-events:none";
  doc.body.append(input);
  try {
    input.select();
    return doc.execCommand("copy");
  } catch { return false; }
  finally { input.remove(); previous?.focus({preventScroll:true}); }
}

export function openTagDialog(options:Options): Handle {
  const {document:doc, data, english, items} = options;
  instances.get(doc)?.(true);
  const selected = [...new Set(options.selected)];
  const groups = [...data.groups.values()];
  const tr = (zh:string, en:string) => english ? en : zh;
  const el = <K extends keyof HTMLElementTagNameMap>(tag:K, text = "", style = "") => {
    const node = doc.createElement(tag);
    if (style) node.className = style;
    if (text) node.textContent = text;
    return node;
  };
  const button = (action:string, title:string, click:()=>void, primary = false) => {
    const node = el("button", title, primary ? "b3-button" : "b3-button b3-button--text");
    node.type = "button";
    node.dataset.tagAction = action;
    node.onclick = click;
    return node;
  };
  const searchField = (hint:string) => {
    const node = el("input", "", "b3-text-field");
    node.name = "search";
    node.type = "search";
    node.placeholder = hint;
    node.setAttribute("aria-label", hint);
    return node;
  };
  const modal = el("dialog");
  modal.open = true;
  modal.dataset.typstTagDialog = "";
  const heading = tr("文档结构标签", "Document tags");
  modal.setAttribute("aria-label", heading);
  const header = el("header");
  const dismiss = button("close", "×", () => close());
  dismiss.setAttribute("aria-label", tr("关闭", "Close"));
  header.append(el("strong", heading), dismiss);
  const body = el("section");
  const status = el("p");
  status.setAttribute("role", "status");
  const nav = el("div", "", "tag-nav");
  const create = button("new", tr("新建", "New"), () => edit());
  const overview = button("overview", tr(`全部标签 (${groups.length})`, `All tags (${groups.length})`), showGroups);
  if (selected.length) nav.append(create);
  nav.append(overview);
  if (selected.length) nav.append(el("small", tr(`已选 ${selected.length} 块`, `${selected.length} selected`)));
  modal.append(el("style", css), header, body);

  const motion = panelPopupMotion("typst-structure-tags");
  let closed = false;
  let saving = false;
  const popup = mountToolPopup(modal, header, "numbering", motion, options.origin, () => {
    closed = true;
  }, () => {
    if (instances.get(doc) === close) instances.delete(doc);
  });
  function close(immediate = false) {
    if (closed && immediate) motion.reset();
    else popup.close(immediate);
  }
  instances.set(doc, close);
  modal.onclose = () => close();

  function tell(message:string, error = false) {
    status.textContent = message;
    status.toggleAttribute("data-error", error);
  }
  function display(content:HTMLElement[], focus:HTMLElement, fresh = false) {
    tell("");
    create.setAttribute("aria-pressed", String(fresh));
    overview.setAttribute("aria-pressed", String(!fresh));
    body.replaceChildren(nav, ...content, status);
    modal.scrollTop = 0;
    popup.refresh();
    focus.focus({preventScroll:true});
  }
  async function save(id:string, members:string[], next?:ReturnType<typeof stamp>) {
    if (closed || saving) return;
    saving = true;
    body.inert = true;
    tell(tr("正在保存…", "Saving…"));
    try {
      await options.save(id, members, next);
      close();
    } catch {
      if (!closed) {
        body.inert = false;
        tell(tr("未能确认标签已保存。请重新打开标签列表，检查这些块后再试。",
          "Could not confirm the change. Reopen the list and check the blocks before retrying."), true);
        status.tabIndex = -1;
        status.focus();
      }
    } finally { saving = false; }
  }

  function showGroups() {
    if (!groups.length) {
      display([el("div", tr("选中一个或多个块，从块菜单添加结构标签。",
        "Select one or more blocks and add a tag from the block menu."), "tag-help")], overview);
      return;
    }
    const query = searchField(tr("搜索标签、简写或小标题", "Search tags, short forms or titles"));
    const list = el("div", "", "tag-list");
    const chosen = new Set(selected);
    const rows = groups.map(group => {
      const preset = items.find(item => item.id === group.type) ?? group.fallback;
      const matching = group.members.filter(id => chosen.has(id)).length;
      const row = el("div", "", "tag-row");
      row.dataset.groupId = group.id;
      const jump = button("jump", group.caption, () => {
        popup.close(false, false);
        options.jump(group.members[0]);
      });
      jump.title = tr("跳转到首块", "Go to the first block");
      jump.toggleAttribute("data-selected", !!matching);
      const n = group.members.length;
      const info = matching ? tr(`${n} 块，选中 ${matching} 块`, `${n} blocks, ${matching} selected`) :
        tr(`${n} 块`, n === 1 ? "1 block" : `${n} blocks`);
      jump.append(el("small", info));
      const copy = button("copy", tr("复制", "Copy"), async () => {
        const ok = await copyText(doc, group.compact);
        if (!closed && row.isConnected) tell(ok ? tr(`已复制“${group.compact}”`, `Copied “${group.compact}”`) :
          tr(`复制失败，请手动复制“${group.compact}”。`, `Copy failed. Copy “${group.compact}” manually.`), !ok);
      });
      copy.title = tr(`复制短式“${group.compact}”`, `Copy short form “${group.compact}”`);
      row.append(jump, copy, button("edit", tr("编辑", "Edit"), () => edit(group)));
      return {row, matching, text:[group.caption, group.compact, preset.zh, preset.en, preset.short].join(" ").toLowerCase()};
    });
    // Keep the document order within each partition and put relevant groups first.
    rows.sort((a,b) => Number(!!b.matching) - Number(!!a.matching));
    function filter() {
      const term = query.value.trim().toLowerCase();
      list.replaceChildren(...rows.filter(item => item.text.includes(term)).map(item => item.row));
      tell(list.childElementCount ? "" : tr("没有匹配的标签", "No matching tags"));
    }
    query.oninput = filter;
    filter();
    display([query, list], query);
  }

  function edit(group?:Group) {
    const members = new Set(group?.members ?? selected);
    const chosen = new Set(selected);
    const query = searchField(tr("搜索标签名称或简写", "Search by name or short form"));
    const type = el("select", "", "b3-select");
    type.name = "type";
    const label = el("label", tr("标签", "Tag"));
    label.append(type);
    const title = el("input", "", "b3-text-field");
    title.name = "title";
    title.maxLength = 160;
    title.value = group?.title ?? "";
    title.placeholder = tr("可选，如采样定理", "Optional, e.g. Sampling theorem");
    const titleLabel = el("label", tr("小标题", "Title"));
    titleLabel.append(title);
    const numbered = el("input");
    numbered.name = "numbered";
    numbered.type = "checkbox";
    const check = el("label", tr("显示编号", "Number this group"), "tag-check");
    check.prepend(numbered);
    const toggle = el("div");
    toggle.append(check);
    const note = el("p");
    const tags = new Map(items.map(item => [item.id, item]));
    // A deleted custom type remains editable on the group that saved its snapshot.
    if (group && !tags.has(group.type)) {
      tags.set(group.type, {id:group.type, ...group.fallback,
        note:tr("此标签已从词表移除，当前保留原来的名称。", "This tag keeps its original name after removal from the list.")});
    }
    let current = group?.type ?? (tags.has("definition") ? "definition" : items[0]?.id);
    const controls = el("footer");
    const submit = button("save", tr("保存", "Save"), () => {
      const tag = tags.get(type.value);
      if (!tag || !members.size) return;
      const id = group?.id ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("");
      void save(id, [...members], stamp(id, tag, title.value, numbered.checked));
    }, true);

    const choose = () => {
      const tag = tags.get(type.value);
      note.textContent = tag ? tagNote(tag, english) : tr("未找到标签，请换个关键词。", "No matching tags. Try another search.");
      submit.disabled = !tag;
      if (tag && tag.id !== current) {
        numbered.checked = tag.id === group?.type ? group.numbered : tag.counter !== "none";
        current = tag.id;
      }
    };
    const filter = () => {
      const term = query.value.trim().toLowerCase();
      type.replaceChildren();
      for (const tag of tags.values()) {
        if (![tag.zh, tag.en, tag.short].some(text => text.toLowerCase().includes(term))) continue;
        const option = el("option", english ? tag.en : tag.zh + " (" + tag.short + ")");
        option.value = tag.id;
        option.selected = current === tag.id;
        type.append(option);
      }
      choose();
    };
    numbered.checked = group?.numbered ?? tags.get(current)?.counter !== "none";
    query.oninput = filter;
    type.onchange = choose;
    filter();

    const membership = el("div", "", "tag-members");
    const total = el("span");
    membership.append(total);
    const include = button("include", tr("加入所选块", "Add selected"), () => {
      selected.forEach(id => members.add(id));
      refreshMembers();
    });
    const exclude = button("exclude", tr("移除所选块", "Remove selected"), () => {
      selected.forEach(id => members.delete(id));
      refreshMembers();
    });
    function refreshMembers() {
      total.textContent = tr(`共 ${members.size} 块`, members.size === 1 ? "1 block" : `${members.size} blocks`);
      include.disabled = selected.every(id => members.has(id));
      exclude.disabled = selected.every(id => !members.has(id)) || [...members].every(id => chosen.has(id));
      exclude.title = exclude.disabled && selected.every(id => members.has(id)) ?
        tr("至少保留一个块。若要移除全部块，请解散此组。", "Keep at least one block or dissolve the group.") : "";
    }
    refreshMembers();
    if (group && selected.length) membership.append(include, exclude);
    if (group) {
      const dissolve = button("dissolve", tr("解散此组", "Dissolve"), () => {
        const notice = el("div", tr(`解散“${group.caption}”？只移除此组标签，保留正文和其他标签。`,
          `Dissolve “${group.caption}”? The blocks and their other tags will stay in place.`), "tag-help");
        const buttons = el("footer");
        const cancel = button("cancel", tr("取消", "Cancel"), () => {
          display(content, dissolve);
        });
        buttons.append(cancel, button("confirm", tr("解散", "Dissolve"), () => void save(group.id, []), true));
        display([notice, buttons], cancel);
      });
      controls.append(dissolve);
    }
    controls.append(button("cancel", tr("取消", "Cancel"), group ? showGroups : () => close()), submit);
    title.onkeydown = event => {
      if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        submit.click();
      }
    };
    const content = [query, label, note, titleLabel, toggle, membership, controls];
    display(content, group ? title : query, !group);
  }

  if (selected.length) edit();
  else showGroups();
  return close;
}
