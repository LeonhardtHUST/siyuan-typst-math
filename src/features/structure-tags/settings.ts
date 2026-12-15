import {
  counters, defaultCatalog, exportCatalog, fieldLimits, groups, importCatalog, isBuiltin,
  maxCatalogBytes, tagGroup, tagNote, validateCatalog, type TagType,
} from "./catalog.ts";
import { createTagTemplateEditor, type TemplateOptions } from "./template-settings.ts";

const styles = `
.typst-tag-settings {container-type:inline-size;width:100%;min-width:0;font-size:13px;line-height:1.5}
.typst-tag-settings .tag-actions {display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.typst-tag-settings .tag-actions small {margin-right:auto;color:var(--b3-theme-on-surface);font-size:12px}
.typst-tag-settings .tag-body {display:grid;grid-template-columns:minmax(165px, 2fr) minmax(235px, 3fr);gap:16px;margin-block:10px}
.typst-tag-settings :is(.tag-body, .tag-filters, .tag-fields) > * {min-width:0}
.typst-tag-settings .tag-filters {display:grid;gap:6px;grid-template-columns:1fr}
.typst-tag-settings .tag-fields {display:grid;grid-template-columns:1fr 1fr;gap:9px 10px}
.typst-tag-settings .tag-fields label {display:grid;gap:3px;color:var(--b3-theme-on-surface);font-size:12px}
.typst-tag-settings .tag-fields > :is(.tag-wide,.tag-actions) {grid-column:1/-1}
.typst-tag-settings :is(input, select).b3-text-field, .typst-tag-settings select.b3-select {
  min-width:0;width:100%;box-sizing:border-box;height:30px;padding-block:0;line-height:normal;color:var(--b3-theme-on-background)}
.typst-tag-settings .tag-list {max-height:242px;overflow:auto;margin-top:6px;scrollbar-width:thin;padding:2px}
.typst-tag-settings .tag-list .b3-button {
  display:flex;gap:6px;align-items:center;width:100%;justify-content:space-between;text-align:left;
  padding:5px 7px;border-radius:6px;font-size:13px;color:var(--b3-theme-on-background)}
.typst-tag-settings .tag-list span {overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.typst-tag-settings .tag-list span+span {font-size:12px;color:var(--b3-theme-on-surface);flex-shrink:0;max-width:45%}
.typst-tag-settings .tag-list [aria-pressed=true].b3-button {color:var(--b3-theme-primary);background:var(--b3-theme-primary-lightest)}
.typst-tag-settings .tag-list button:focus-visible {outline:2px solid var(--b3-theme-primary)}
.typst-tag-settings .tag-footer {min-height:1.5em;overflow-wrap:anywhere;color:var(--b3-theme-on-surface)}
.typst-tag-settings [data-tag-action=delete], .typst-tag-settings [role=alert] {color:var(--b3-theme-error)}
.typst-tag-settings [hidden] {display:none!important}
@container (max-width:440px) {
  .typst-tag-settings .tag-body {grid-template-columns:1fr;gap:12px}
  .typst-tag-settings .tag-filters {grid-template-columns:1fr 1fr}
  .typst-tag-settings .tag-list {max-height:126px}
}
@container (max-width:270px) {
  .typst-tag-settings :is(.tag-fields,.tag-filters) {grid-template-columns:1fr}
}
`;

export function mountTagSettings(
  root: HTMLElement, get: () => TagType[], save: (items: TagType[]) => Promise<void>, english: boolean,
  options?: TemplateOptions,
): void {
  const doc = root.ownerDocument;
  const tr = (zh:string, en:string) => english ? en : zh;
  const el = <T extends keyof HTMLElementTagNameMap>(tag:T, css = "", text = "") => {
    const node = doc.createElement(tag);
    if (css) node.className = css;
    if (text) node.textContent = text;
    return node;
  };
  const button = (action:string, title:string, primary = false) => {
    const node = el("button", primary ? "b3-button" : "b3-button b3-button--text", title);
    node.type = "button";
    node.dataset.tagAction = action;
    return node;
  };
  const select = (title:string, values:readonly string[], labels:string[]) => {
    const field = el("select", "b3-select");
    field.setAttribute("aria-label", title);
    values.forEach((value, i) => {
      const option = el("option", "", labels[i]);
      option.value = value;
      field.append(option);
    });
    return field;
  };

  const page = el("div", "typst-tag-settings");
  const actions = el("div", "tag-actions");
  const count = el("small");
  const add = button("new", tr("新增标签", "New tag"), true);
  const upload = button("import", tr("导入", "Import"));
  const download = button("export", tr("导出", "Export"));
  const reset = button("reset", tr("重置", "Reset"));
  const file = el("input");
  file.type = "file";
  file.accept = ".json,application/json";
  file.hidden = true;
  actions.append(count, add, upload, download, reset, file);

  const body = el("div", "tag-body");
  const sidebar = el("div");
  const filters = el("div", "tag-filters");
  const query = el("input", "b3-text-field b3-text-field--text");
  query.type = "search";
  query.placeholder = tr("搜索名称、简称或备注", "Search tags and notes");
  query.setAttribute("aria-label", query.placeholder);
  const group = select(tr("标签分类", "Category"), ["", ...groups], english ?
    ["All tags", "Concepts", "Results", "Proofs", "Examples", "Engineering", "Custom"] :
    ["全部标签", "前提与概念", "结果与判断", "证明与计算", "解释与例证", "物理与工程", "自定义"]);
  filters.append(query, group);
  const list = el("div", "tag-list");
  sidebar.append(filters, list);

  const fields = el("div", "tag-fields");
  const names = {
    en:tr("英文全称", "Full English name"), zh:tr("中文名", "Chinese name"),
    short:tr("英文简称", "English abbreviation"), note:tr("备注", "Note"), counter:tr("编号方式", "Numbering"),
  };
  const input = (key:keyof typeof fieldLimits) => {
    const field = el("input", "b3-text-field b3-text-field--text");
    field.type = "text";
    field.maxLength = fieldLimits[key];
    field.required = key !== "note";
    return field;
  };
  const controls = {
    en:input("en"), short:input("short"), zh:input("zh"),
    counter:select(names.counter, counters, english ?
      ["Unnumbered", "Shared results", "Examples", "Exercises", "Claims per proof", "Steps per proof", "Assumptions (H)"] :
      ["不编号", "定义与结果共用", "例题", "练习", "证明内的断言", "证明内的步骤", "假设 (H)"]),
    note:input("note"),
  };
  const keys = Object.keys(controls) as (keyof typeof controls)[];
  for (const key of keys) {
    const label = el("label", ["en", "note", "counter"].includes(key) ? "tag-wide" : "", names[key]);
    controls[key].name = key;
    label.append(controls[key]);
    fields.append(label);
  }
  const editActions = el("div", "tag-actions");
  const kind = el("small");
  const remove = button("delete", tr("删除", "Delete"));
  const undo = button("undo", tr("撤销修改", "Revert"));
  const submit = button("save", tr("保存", "Save"), true);
  editActions.append(kind, remove, undo, submit);
  fields.append(editActions);
  body.append(sidebar, fields);

  const footer = el("div", "tag-footer tag-actions");
  const message = el("span");
  const confirm = button("confirm", tr("确认", "Confirm"), true);
  const cancel = button("cancel", tr("取消", "Cancel"));
  footer.append(message, confirm, cancel);
  let items = get();
  page.append(el("style", "", styles));
  const editor = options && createTagTemplateEditor(doc, english,
    () => items.find(item => item.id === "theorem")!, options);
  if (editor) page.append(editor.section);
  page.append(actions, body, footer);
  root.replaceChildren(page);
  let selected: TagType | undefined;
  let baseline: string[];
  const dirty = () => keys.some((key,i) => controls[key].value !== baseline[i]);
  const report = (text = "", error = false) => {
    confirm.hidden = cancel.hidden = true;
    message.setAttribute("role", error ? "alert" : "status");
    message.textContent = text;
    actions.inert = body.inert = false;
  };
  const ask = (text:string, accept:()=>void) => {
    const previous = doc.activeElement as HTMLElement | null;
    report(text);
    confirm.hidden = cancel.hidden = false;
    actions.inert = body.inert = true;
    confirm.onclick = () => { report(); accept(); };
    cancel.onclick = () => { report(); previous?.focus(); };
    cancel.focus();
  };
  footer.onkeydown = event => {
    if (event.key === "Escape" && !cancel.hidden) {
      event.preventDefault();
      event.stopPropagation();
      cancel.click();
    }
  };
  const switchTo = (next:TagType | undefined) => {
    const change = () => {
      edit(next);
      controls[english ? "en" : "zh"].focus();
    };
    if (dirty()) ask(tr("放弃未保存的修改？", "Discard unsaved changes?"), change);
    else change();
  };
  function renderList() {
    const term = query.value.trim().toLowerCase();
    const visible = items.filter(item => (!group.value || group.value === tagGroup(item.id)) &&
      [item.zh, item.en, item.short, tagNote(item, english)].some(value => value.toLowerCase().includes(term)));
    count.textContent = tr(`${visible.length} / ${items.length} 个标签`, `${visible.length} / ${items.length} tags`);
    list.replaceChildren();
    for (const item of visible) {
      const row = el("button", "b3-button b3-button--text");
      row.type = "button";
      row.dataset.tagId = item.id;
      row.setAttribute("aria-pressed", String(selected?.id === item.id));
      row.title = [item.zh, item.en, tagNote(item, english)].join("\n");
      row.append(el("span", "", english ? item.en : item.zh), el("span", "", item.short));
      row.onclick = () => { if (selected?.id !== item.id) switchTo(item); };
      list.append(row);
    }
    if (!visible.length) list.append(el("small", "", tr("没有匹配的标签", "No matching tags")));
  }
  function edit(next:TagType | undefined) {
    selected = next;
    report();
    for (const key of keys) controls[key].value = next ? (key === "note" ? tagNote(next, english) : next[key]) :
      (key === "counter" ? "none" : "");
    baseline = keys.map(key => controls[key].value);
    const basic = next && isBuiltin(next.id);
    kind.textContent = basic ? tr("基本标签", "Built-in") : tr("自定义标签", "Custom");
    remove.hidden = !next || !!basic;
    undo.textContent = next ? tr("撤销修改", "Revert") : tr("取消", "Cancel");
    renderList();
  }
  function problem(error: unknown) {
    const code = error instanceof Error ? error.message : "";
    if (code === "size") return tr("最多保存 512 个标签，导入文件不能超过 512 KB。", "Limit the list to 512 tags and the file to 512 KB.");
    if (code === "duplicate") return tr("标签 ID 或英文全称重复。", "Tag IDs and English names must be unique.");
    const key = keys.find(field => field === code);
    if (key) return tr(`请检查「${names[key]}」的内容和长度。`, `Check the value and length of “${names[key]}”.`);
    return tr("无法读取标签列表。请选择本插件导出的 JSON 文件。", "Choose a JSON tag list exported by this plugin.");
  }
  async function persist(next:TagType[], focus?:string) {
    let clean: TagType[];
    try {
      clean = validateCatalog(next);
      if (new Blob([exportCatalog(clean)]).size > maxCatalogBytes) throw Error("size");
    }
    catch (error) { report(problem(error), true); return; }
    report(tr("正在保存…", "Saving…"));
    actions.inert = body.inert = true;
    try {
      await save(clean);
    } catch {
      report(tr("标签列表未保存。请检查设置文件大小和思源连接后重试。", "Could not save tags. Check the settings size and SiYuan connection."), true);
      return;
    }
    items = clean;
    editor?.refresh();
    query.value = group.value = "";
    edit(items.find(row => row.id === focus) ?? items[0]);
    list.querySelector<HTMLElement>('[aria-pressed=true]')?.scrollIntoView({block:"nearest"});
    report(tr("标签列表已保存", "Tags saved"));
  }

  query.oninput = group.onchange = renderList;
  add.onclick = () => switchTo(undefined);
  undo.onclick = () => edit(selected ?? items[0]);
  submit.onclick = () => {
    const {zh, en, short, note, counter} = controls;
    for (const field of [zh, en, short]) {
      if (field.value.trim()) continue;
      field.focus();
      report(tr("请填写英文全称、英文简称和中文名。无需缩写时，简称可填全称。", "Enter both names and a short form. Use the full name if appropriate."), true);
      return;
    }
    const tag:TagType = {
      id:selected?.id ?? "custom-" + Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join(""), zh:zh.value, en:en.value, short:short.value,
      note:selected && note.value === tagNote(selected, english) ? selected.note : note.value,
      counter:counter.value as TagType["counter"],
    };
    void persist(selected ? items.map(row => row.id === tag.id ? tag : row) : [...items, tag], tag.id);
  };
  remove.onclick = () => {
    if (!selected || isBuiltin(selected.id)) return;
    const title = english ? selected.en : selected.zh;
    ask(tr(`从标签列表中删除“${title}”？`, `Remove “${title}” from the list?`),
      () => void persist(items.filter(row => row.id !== selected?.id)));
  };
  reset.onclick = () => ask(tr("恢复基本标签的默认设置并移除所有自定义标签？",
    "Restore built-in defaults and remove all custom tags?"), () => void persist(defaultCatalog()));
  download.onclick = () => {
    const blob = new Blob([exportCatalog(items)], {type:"application/json"});
    const url = URL.createObjectURL(blob);
    const link = el("a");
    link.href = url;
    link.download = "typst-structure-tags.json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    report(tr("已导出保存过的标签列表", "Exported the saved tag list"));
  };
  upload.onclick = () => file.click();
  file.onchange = async () => {
    const data = file.files?.[0];
    file.value = "";
    if (!data) return;
    actions.inert = body.inert = true;
    try {
      if (data.size > maxCatalogBytes) throw Error("size");
      const next = importCatalog(await data.text());
      ask(tr(`用导入的 ${next.length} 个标签替换当前列表？`, `Replace the current list with ${next.length} imported tags?`),
        () => void persist(next));
    } catch (error) { report(problem(error), true); }
  };
  edit(items[0]);
}
