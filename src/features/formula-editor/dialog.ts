import { anchorToolDialog } from "../../editor/tool-popup.ts";
import { panelPopupMotion } from "../../editor/panel-motion.ts";
import { copyEditorSelection } from "../../editor/formula-copy.ts";
import type { HoverProbe, ExpressionHover } from "../../editor/expression-hover.ts";
/**
 * E2-02 公式编辑器的对话框 DOM。
 *
 * 与 `editor.ts` 的分工：那边是状态机（能不能存、存的结果），这边只负责"把状态画出来 + 把事件传出去"。
 * 校验时机（防抖、编译）和写回都由调用方负责，这样 VM 里可以确定性地测交互，不必等真实编译。
 */
import { buttonState, describeEditorStatus, type FormulaEditorModel } from "./editor.ts";
import { planIndentedNewline } from "../editor-indent/newline.ts";
import { planBracketEdit } from "../../editor/selection-wrapping.ts";
import { isMathText } from "../../editor/correction.ts";
import { findMatchingBracket, wrapSelection } from "./brackets.ts";
import { installDraftHighlight, type DraftHighlightIndent } from "./highlight.ts";
import {
  createHistory,
  currentSnapshot,
  pushSnapshot,
  redoSnapshot,
  undoSnapshot,
  type History,
  type Snapshot,
} from "./history.ts";
import { expandSnippet, snippetIds, type SnippetId } from "../snippets/snippets.ts";
import {
  draftSlotContains,
  insertDraftSnippet,
  moveDraftSnippet,
  rebaseDraftSnippet,
  type DraftSnippetSession,
} from "../snippets/draft-session.ts";
import { defaultSnippetPreferences, type SnippetPreferenceError, type SnippetPreferences, type SnippetPreferenceStore } from "../snippets/preferences.ts";
import {
  applySymbolCompletion,
  findCompletionToken,
  moveSelection,
  searchSymbols,
  shouldAcceptKey,
  type MathDialectName,
  type SymbolMatch,
  type SymbolSource,
} from "../completion/symbol-search.ts";
import { t } from "../../i18n/index.ts";

let nextSuggestionId = 0;

type SuggestionLease = Readonly<{
  draft: string;
  dialect: MathDialectName;
  token: NonNullable<ReturnType<typeof findCompletionToken>>;
}>;

export type EditorElementLike = {
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  append(...children: EditorElementLike[]): void;
  addEventListener(type: string, listener: (event: any) => void): void;
  textContent?: string | null;
  value?: string;
  /** 让控件获得焦点（textarea 才有）。 */
  focus?: () => void;
  /** 文本输入控件的光标位置（textarea 才有）。 */
  selectionStart?: number;
  selectionEnd?: number;
  disabled?: boolean;
  hidden?: boolean;
  className?: string;
  style?: { cssText?: string } & Record<string, unknown>;
  children?: unknown;
};

export type EditorDocumentLike = {
  createElement(tag: string): EditorElementLike;
  body: EditorElementLike;
};

export type FormulaEditorCallbacks = {
  readonly origin?: HTMLElement;
  readonly hoverProbe?: HoverProbe;
  readonly bindTracker?: ExpressionHover["bindTracker"];
  /** Optional local knowledge source; querying it never performs I/O. */
  readonly symbolSource?: SymbolSource;
  readonly readSymbolSource?: () => SymbolSource;
  readonly snippetPreferenceStore?: SnippetPreferenceStore;
  readonly onInput: (draft: string) => void;
  readonly onSave: () => void;
  readonly onCancel: () => void;
  readonly onCopy: () => void;
  /** 输入法组合开始/结束：组合期间不应触发校验或保存。 */
  readonly onComposition: (composing: boolean) => void;
  /** 缩进设定（以闭包注入）：对话框用它处理换行缩进、绘制缩进对齐线，Tab 的候选/占位符/移焦语义不变。 */
  readonly indentOptions?: DraftHighlightIndent;
  /** 打开公式历史面板（由调用方注入存储/恢复；对话框只提供右上角入口与挂载点）。 */
  readonly onHistory?: (host: EditorElementLike, fill: (source: string) => void) => void;
};

export type FormulaEditorDialog = {
  readonly element: EditorElementLike;
  /** 把最新状态画到 DOM 上（幂等；每次状态变化后调用）。 */
  readonly update: (model: FormulaEditorModel) => void;
  /** 当前建议列表（E2-04）；测试与调用方都可读。 */
  readonly suggestions: () => readonly SymbolMatch[];
  /** 预览区域元素（E2-02 实时编译预览把 SVG 挂到这里）。 */
  readonly preview: () => EditorElementLike;
  /** 预览状态文案（编译中/成功/失败）；传 null 表示清空。 */
  readonly setPreviewStatus: (text: string | null) => void;
  /**
   * 预览诊断：每条带可选中的源区间；点击后把 textarea 的选区移到该处（E2-02/E2-03 的「错误行跳转」）。
   */
  readonly setPreviewDiagnostics: (
    items: readonly { readonly message: string; readonly from: number; readonly to: number; readonly navigable?: boolean }[],
  ) => void;
  readonly selectDraft: () => void;
  readonly destroy: (immediate?: boolean) => void;
};

/** 清空容器子节点：真实 DOM 与测试替身都能用（只读 children 可读，不要赋值）。 */
const clearChildren = (container: EditorElementLike): void => {
  const target = container as unknown as {
    replaceChildren?: (...nodes: EditorElementLike[]) => void;
    children?: readonly unknown[];
    removeChild?: (node: unknown) => void;
  };
  if (typeof target.replaceChildren === "function") {
    target.replaceChildren();
    return;
  }
  while ((target.children?.length ?? 0) > 0) {
    const first = target.children?.[0];
    if (first === undefined || target.removeChild === undefined) break;
    target.removeChild(first);
  }
};

export const createFormulaEditorDialog = (
  doc: EditorDocumentLike,
  initial: FormulaEditorModel,
  callbacks: FormulaEditorCallbacks,
): FormulaEditorDialog => {
  const overlay = doc.createElement(callbacks.origin ? "dialog" : "div");
  overlay.setAttribute("class", "typst-formula-editor");
  overlay.setAttribute("data-typst-formula-editor", "1");

  const panel = doc.createElement("div");
  panel.setAttribute("class", "typst-formula-editor__panel");

  const titleRow = doc.createElement("div");
  titleRow.setAttribute("class", "typst-formula-editor__title-row");
  titleRow.setAttribute("style", "display:flex;align-items:center;gap:8px;");
  const title = doc.createElement("div");
  title.setAttribute("class", "typst-formula-editor__title");
  title.textContent = initial.target.display === "block" ? t("dialog.formula.title.block") : t("dialog.formula.title.inline");
  const historyButton = doc.createElement("button");
  historyButton.setAttribute("type", "button");
  historyButton.setAttribute("class", "b3-button b3-button--outline typst-formula-editor__history-toggle");
  historyButton.setAttribute("data-typst-history-toggle", "1");
  historyButton.setAttribute("aria-expanded", "false");
  historyButton.textContent = t("dialog.formula.history.open");
  const historyMount = doc.createElement("div");
  historyMount.setAttribute("class", "typst-formula-editor__history");
  historyMount.setAttribute("data-typst-history-host", "1");
  historyMount.hidden = true;
  titleRow.append(title, historyButton);
  panel.append(titleRow, historyMount);

  const sourceWrapper = doc.createElement("div");
  sourceWrapper.setAttribute("class", "typst-formula-source");
  const textarea = doc.createElement("textarea");
  textarea.setAttribute("class", "typst-formula-editor__input");
  textarea.setAttribute("spellcheck", "false");
  textarea.setAttribute("wrap", "off");
  textarea.setAttribute("aria-label", t("dialog.formula.sourceLabel"));
  textarea.value = initial.draft;
  sourceWrapper.append(textarea);
  panel.append(sourceWrapper);

  const status = doc.createElement("div");
  status.setAttribute("class", "typst-formula-editor__status");
  panel.append(status);

  const suggestionList = doc.createElement("div");
  suggestionList.setAttribute("class", "typst-formula-editor__suggestions");
  const suggestionId = `typst-formula-suggestions-${++nextSuggestionId}`;
  suggestionList.setAttribute("id", suggestionId);
  suggestionList.setAttribute("role", "listbox");
  suggestionList.setAttribute("aria-label", t("dialog.formula.suggestionsLabel"));
  suggestionList.setAttribute("data-suggestions", "0");
  suggestionList.hidden = true;
  textarea.setAttribute("aria-controls", suggestionId);
  textarea.setAttribute("aria-autocomplete", "list");
  panel.append(suggestionList);

  const previewBox = doc.createElement("div");
  previewBox.setAttribute("class", "typst-formula-editor__preview");
  previewBox.setAttribute("data-preview", "1");
  panel.append(previewBox);

  const snippetBar = doc.createElement("div");
  snippetBar.setAttribute("class", "typst-formula-editor__snippets");
  const snippetStatus = doc.createElement("div");
  snippetStatus.setAttribute("role", "status");
  snippetStatus.setAttribute("class", "typst-formula-editor__snippet-status");
  snippetStatus.hidden = true;
  panel.append(snippetBar, snippetStatus);

  const footer = doc.createElement("div");
  footer.setAttribute("class", "typst-formula-editor__footer");
  const copyButton = doc.createElement("button");
  copyButton.setAttribute("class", "b3-button b3-button--outline");
  copyButton.textContent = t("dialog.formula.copy");
  const cancelButton = doc.createElement("button");
  cancelButton.setAttribute("class", "b3-button b3-button--outline");
  cancelButton.textContent = t("common.cancel");
  const saveButton = doc.createElement("button");
  saveButton.setAttribute("class", "b3-button b3-button--text");
  saveButton.textContent = t("common.save");
  footer.append(copyButton, cancelButton, saveButton);
  panel.append(footer);
  let historyOpen = false;
  const closeHistory = () => {
    historyOpen = false;
    historyButton.setAttribute("aria-expanded", "false");
    historyMount.hidden = true;
    clearChildren(historyMount);
    historyButton.textContent = t("dialog.formula.history.open");
  };
  (historyMount as unknown as { closeHistoryPanel?: () => void }).closeHistoryPanel = closeHistory;
  historyButton.addEventListener("click", () => {
    if (callbacks.onHistory === undefined) return;
    if (historyOpen) { closeHistory(); return; }
    historyOpen = true;
    historyButton.setAttribute("aria-expanded", "true");
    clearChildren(historyMount);
    callbacks.onHistory(historyMount as unknown as EditorElementLike, text => {
      if (destroyed || !historyOpen || isComposing() || current.status === "saving") return;
      rememberCursor();
      applySnapshot({ text, selectionFrom: text.length, selectionTo: text.length });
      recordSnapshot(false);
      closeHistory();
      textarea.focus?.();
    });
    historyMount.hidden = false;
    historyButton.textContent = t("dialog.formula.history.close");
  });
  overlay.append(panel);

  let current = initial;
  let history: History = pushSnapshot(createHistory(), {
    text: String(textarea.value ?? ""),
    selectionFrom: typeof textarea.selectionStart === "number" ? textarea.selectionStart : 0,
    selectionTo: typeof textarea.selectionEnd === "number" ? textarea.selectionEnd : 0,
  });
  let matches: readonly SymbolMatch[] = [];
  let activeIndex = 0;
  let suggestionLease: SuggestionLease | null = null;
  let suggestionGeneration = 0;
  let snippet: DraftSnippetSession | null = null;
  let preferences = defaultSnippetPreferences();
  let preferencesOpen = false;
  let preferencesPending = false;
  let clearPreferenceConfirmation: (() => void) | undefined;
  let closePreferences: (() => void) | undefined;
  let imeActive = false;
  let committedComposition: string | null = null;
  let previewGeneration = 0;
  let destroyed = false;

  const isComposing = () => imeActive || current.composing;
  const dialect = (): MathDialectName => (initial.target.dialect === "katex" ? "katex" : "typst");
  const highlight = installDraftHighlight(sourceWrapper, textarea, {
    indent: callbacks.indentOptions,
    hover: callbacks.hoverProbe && {
      probe: callbacks.hoverProbe,
      bindTracker: callbacks.bindTracker,
      previewHost: previewBox as unknown as HTMLElement,
      preview: () => (previewBox as unknown as HTMLElement).querySelector("svg"),
    },
  });
  const refreshHighlight = () => highlight?.update(dialect(), isComposing());

  const renderSuggestions = () => {
    const generation = ++suggestionGeneration;
    clearChildren(suggestionList);
    suggestionList.hidden = matches.length === 0;
    suggestionList.setAttribute("data-suggestions", String(matches.length));
    textarea.removeAttribute("aria-activedescendant");
    matches.forEach((match, index) => {
      const item = doc.createElement("div");
      const id = `${suggestionId}-${generation}-${index}`;
      item.setAttribute("id", id);
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", String(index === activeIndex));
      if (index === activeIndex) textarea.setAttribute("aria-activedescendant", id);
      item.setAttribute("class", index === activeIndex
        ? "typst-formula-editor__suggestion typst-formula-editor__suggestion--active"
        : "typst-formula-editor__suggestion");
      item.setAttribute("data-index", String(index));
      const signature = match.entry.signature ? `  ${match.entry.signature}` : "";
      item.textContent = `${match.entry.aliases[0] ?? match.entry.id}${signature}`;
      item.addEventListener("pointerdown", (event: { button: number; preventDefault(): void }) => {
        if (event.button === 0) event.preventDefault(); // keep the textarea selection and keyboard focus
      });
      item.addEventListener("click", () => {
        if (generation === suggestionGeneration) applySuggestion(index);
      });
      suggestionList.append(item);
    });
  };

  const dismissSuggestions = () => {
    suggestionLease = null;
    matches = [];
    activeIndex = 0;
    renderSuggestions();
  };

  const refreshSuggestions = () => {
    const draft = String(textarea.value ?? "");
    const caret = textarea.selectionStart ?? draft.length;
    const effectiveDialect = /^\\t(?:raw)?\{/.test(draft) ? "typst" : dialect();
    const token = (textarea.selectionEnd ?? caret) === caret && !isComposing()
      ? findCompletionToken(draft, caret, effectiveDialect) : null;
    if (token === null) { dismissSuggestions(); return; }
    // Automatic completion only follows an alias prefix, not an incidental
    // occurrence inside a function's signature (e.g. the `x` in `sqrt(x)`).
    const candidates = searchSymbols(token.query, { source: callbacks.readSymbolSource?.() ?? callbacks.symbolSource, dialect:effectiveDialect, limit: 6 })
      .filter(candidate => candidate.rank <= 1);
    const replacementFor = (match: SymbolMatch) => effectiveDialect === "typst" ? match.entry.typst : match.entry.latex;
    const literal = draft.slice(token.from, token.to);
    // An already complete canonical symbol must not make Tab/Enter rewrite
    // it to a lower-ranked near match or trap ordinary keyboard navigation.
    if (candidates.length === 0 || replacementFor(candidates[0]) === literal) { dismissSuggestions(); return; }
    matches = candidates.filter(candidate => replacementFor(candidate) !== literal);
    suggestionLease = { draft, dialect: effectiveDialect, token };
    activeIndex = 0;
    renderSuggestions();
  };

  const leaseCurrent = (): boolean => {
    if (suggestionLease === null || destroyed || isComposing() || current.status === "saving") return false;
    const {draft, token} = suggestionLease;
    return textarea.value === draft && (textarea.selectionStart ?? draft.length) === token.to &&
      (textarea.selectionEnd ?? token.to) === token.to;
  };

  const selection = () => {
    const text = String(textarea.value ?? "");
    const start = textarea.selectionStart ?? text.length;
    return { text, start, end: textarea.selectionEnd ?? start };
  };
  const selectRange = (from: number, to: number) => {
    textarea.selectionEnd = to;
    textarea.selectionStart = from;
  };
  const paintSnippet = () => {
    const frame = snippet?.frames.at(-1);
    snippetStatus.hidden = frame === undefined;
    snippetStatus.textContent = frame === undefined ? "" :
      t("dialog.formula.snippet.field", { index: frame.index + 1, total: frame.slots.length });
  };
  const snapshot = (): Snapshot => {
    const {text,start,end} = selection();
    return {text,selectionFrom:start,selectionTo:end,snippet};
  };
  const recordSnapshot = (coalesce: boolean) => {
    history = pushSnapshot(history, snapshot(), {coalesceWithPrevious: coalesce});
  };
  const rememberCursor = () => {
    const now = snapshot();
    if (currentSnapshot(history)?.text !== now.text) { history = pushSnapshot(history, now); return; }
    // Amend only the current context. Moving a caret must not truncate redo.
    const entries = [...history.entries];
    entries[history.index] = now;
    history = { ...history, entries };
  };
  const reconcileSnippet = () => {
    if (snippet === null) return;
    const {text,start,end} = selection();
    snippet = rebaseDraftSnippet(snippet, text);
    if (!draftSlotContains(snippet,text,start,end)) snippet = null;
    paintSnippet();
  };

  const applySnapshot = (state: Snapshot) => {
    textarea.value = state.text;
    selectRange(state.selectionFrom,state.selectionTo);
    snippet = state.snippet ?? null;
    reconcileSnippet();
    paintSnippet();
    dismissSuggestions();
    callbacks.onInput(state.text);
    refreshHighlight();
  };

  const createCount = (name: string, label: string) => {
    const container = doc.createElement("label");
    container.setAttribute("class", "typst-formula-editor__snippet-count");
    const title = doc.createElement("span");
    title.textContent = label;
    const select = doc.createElement("select");
    select.setAttribute("data-snippet-count", name);
    select.setAttribute("aria-label", label);
    for (let n = 1; n <= 20; n += 1) {
      const option = doc.createElement("option");
      option.setAttribute("value", String(n));
      option.textContent = String(n);
      select.append(option);
    }
    select.value = "2";
    container.append(title,select);
    snippetBar.append(container);
    return select;
  };
  const rows = createCount("rows", t("dialog.formula.count.rows"));
  const columns = createCount("columns", t("dialog.formula.count.columns"));
  const cases = createCount("cases", t("dialog.formula.count.cases"));
  const countOf = (control: EditorElementLike) => /^(?:[1-9]|1[0-9]|20)$/.test(control.value ?? "") ? Number(control.value) : 2;
  const insertSnippet = (id: SnippetId) => {
    if (isComposing() || current.status === "saving") return;
    const {text,start,end} = selection();
    if (snippet !== null && !draftSlotContains(snippet, text, start, end)) snippet = null;
    const effectiveDialect = /^\\t(?:raw)?\{/.test(text) ? "typst" : dialect();
    const expanded = expandSnippet(id, effectiveDialect, {
      rows: countOf(rows), cols: countOf(columns), count: countOf(cases),
    });
    const next = insertDraftSnippet(text,start,end,expanded,snippet);
    if (next === null) return;
    rememberCursor();
    textarea.value = next.text;
    selectRange(next.selection.from,next.selection.to);
    snippet = next.selection.session;
    paintSnippet();
    dismissSuggestions();
    textarea.focus?.();
    recordSnapshot(false);
    callbacks.onInput(next.text);
    refreshHighlight();
  };

  const snippetLabels: Record<SnippetId, string> = {
    mat: t("dialog.formula.snippet.mat"),
    casesn: t("dialog.formula.snippet.casesn"),
    aligned: t("dialog.formula.snippet.aligned"),
    vector: t("dialog.formula.snippet.vector"),
  };
  const groupedSnippets = doc.createElement("div");
  groupedSnippets.setAttribute("class", "typst-formula-editor__snippet-groups");
  snippetBar.append(groupedSnippets);
  const renderSnippetGroups = () => {
    clearChildren(groupedSnippets);
    const groups = new Map<string,EditorElementLike>();
    for (const {id,category,shortcut} of preferences.items) {
      let group = groups.get(category);
      if (group === undefined) {
        const label = category || t("dialog.formula.snippet.builtIn");
        group = doc.createElement("div");
        group.setAttribute("role", "group");
        group.setAttribute("aria-label", label);
        group.setAttribute("class", "typst-formula-editor__snippet-group");
        if (category !== "") {
          const name = doc.createElement("span");
          name.setAttribute("data-snippet-category", "1");
          name.textContent = category;
          group.append(name);
        }
        groups.set(category,group);
        groupedSnippets.append(group);
      }
      const button = doc.createElement("button");
      button.setAttribute("type", "button");
      button.setAttribute("class", "b3-button b3-button--outline typst-formula-editor__snippet");
      button.setAttribute("data-snippet", id);
      if (shortcut !== null) {
        button.setAttribute("title", `Alt+${shortcut}`);
        button.setAttribute("aria-keyshortcuts", `Alt+${shortcut}`);
      }
      button.textContent = snippetLabels[id];
      button.addEventListener("click", () => insertSnippet(id));
      group.append(button);
    }
  };
  renderSnippetGroups();

  const preferenceStore = callbacks.snippetPreferenceStore;
  if (preferenceStore !== undefined) {
    const preferenceToggle = doc.createElement("button");
    preferenceToggle.setAttribute("type", "button");
    preferenceToggle.setAttribute("class", "b3-button b3-button--outline");
    preferenceToggle.setAttribute("data-snippet-preferences-toggle", "1");
    preferenceToggle.textContent = t("dialog.formula.snippets.preferences");
    snippetBar.append(preferenceToggle);
    const form = doc.createElement("div");
    form.setAttribute("class", "typst-formula-editor__snippet-preferences");
    form.hidden = true;
    const fields = new Map<SnippetId,{category:EditorElementLike; shortcut:EditorElementLike}>();
    const appendField = (row: EditorElementLike, label: string, control: EditorElementLike) => {
      const field = doc.createElement("label");
      const text = doc.createElement("span");
      text.textContent = label;
      control.setAttribute("aria-label", label);
      field.append(text,control);
      row.append(field);
    };
    for (const id of snippetIds) {
      const row = doc.createElement("div");
      row.setAttribute("data-snippet-preference-row",id);
      const category = doc.createElement("input");
      category.setAttribute("type","text");
      category.setAttribute("maxlength","64");
      category.setAttribute("data-snippet-category-for",id);
      const shortcut = doc.createElement("select");
      shortcut.setAttribute("data-snippet-shortcut-for",id);
      for (const key of ["", ...Array.from({length:9}, (_,i) => String(i+1))]) {
        const option = doc.createElement("option");
        option.setAttribute("value", key);
        option.textContent = key === "" ? t("common.off") : `Alt+${key}`;
        shortcut.append(option);
      }
      appendField(row,t("dialog.formula.snippet.fieldCategory", { snippet: snippetLabels[id] }),category);
      appendField(row,t("dialog.formula.snippet.fieldShortcut"),shortcut);
      fields.set(id,{category,shortcut});
      form.append(row);
    }
    const info = doc.createElement("div");
    info.setAttribute("role","status");
    info.setAttribute("data-snippet-preferences-status","1");
    const save = doc.createElement("button");
    save.setAttribute("type","button");
    save.setAttribute("data-snippet-preferences-save","1");
    save.textContent = t("dialog.formula.snippets.save");
    const close = doc.createElement("button");
    close.setAttribute("type","button");
    close.textContent = t("dialog.formula.snippets.close");
    form.append(info,save,close);
    panel.append(form);
    let baseline: SnippetPreferences | null = null;
    let attempt = 0;
    const messages: Record<SnippetPreferenceError,string> = {
      invalid: t("dialog.formula.snippets.status.invalid"),
      "duplicate-shortcut": t("dialog.formula.snippets.status.duplicateShortcut"),
      unavailable: t("dialog.formula.snippets.status.unavailable"),
      conflict: t("dialog.formula.snippets.status.conflict"),
      busy: t("dialog.formula.snippets.status.busy"),
      unconfirmed: t("dialog.formula.snippets.status.unconfirmed"),
    };
    const fill = (value: SnippetPreferences) => {
      for (const item of value.items) {
        const field = fields.get(item.id)!;
        field.category.value = item.category;
        field.shortcut.value = item.shortcut ?? "";
      }
    };
    const lockFields = (disabled: boolean) => {
      for (const {category,shortcut} of fields.values()) { category.disabled = disabled; shortcut.disabled = disabled; }
      save.disabled = disabled;
    };
    const updateGroups = (value: SnippetPreferences) => {
      if (JSON.stringify(preferences) === JSON.stringify(value)) return;
      preferences = value;
      renderSnippetGroups();
    };
    closePreferences = () => {
      attempt += 1;
      clearPreferenceConfirmation?.();
      preferencesOpen = false;
      preferencesPending = false;
      form.hidden = true;
      preferenceToggle.focus?.();
    };
    close.addEventListener("click", () => closePreferences?.());
    preferenceToggle.addEventListener("click", () => {
      if (isComposing() || current.status === "saving") return;
      if (preferencesOpen) { closePreferences?.(); return; }
      const mine = ++attempt;
      preferencesOpen = true;
      form.hidden = false;
      baseline = null;
      info.textContent = t("dialog.formula.snippets.loading");
      lockFields(true);
      void preferenceStore.read().then(result => {
        if (destroyed || mine !== attempt) return;
        if (result.ok === false) { info.textContent = messages[result.reason]; return; }
        baseline = result.value;
        updateGroups(result.value);
        fill(result.value);
        lockFields(false);
        info.textContent = t("dialog.formula.snippets.loadedHint");
      });
    });
    save.addEventListener("click", () => {
      if (baseline === null || preferencesPending || !preferencesOpen || destroyed) return;
      const mine = attempt;
      preferencesPending = true;
      lockFields(true);
      const value = {version:1, items:snippetIds.map(id => {
        const field = fields.get(id)!;
        return {id,category:field.category.value ?? "",shortcut:field.shortcut.value || null};
      })};
      info.textContent = t("common.savingAndChecking");
      // Only the UI deadline is disposable; the in-flight save is left alone.
      const clearConfirmation = () => {
        if (clearPreferenceConfirmation !== clearConfirmation) return;
        clearPreferenceConfirmation = undefined;
        clearTimeout(deadline);
      };
      const deadline = setTimeout(() => {
        if (clearPreferenceConfirmation !== clearConfirmation) return;
        clearPreferenceConfirmation = undefined;
        if (!destroyed && mine === attempt) info.textContent = t("dialog.formula.snippets.unconfirmed");
      }, 8000);
      clearPreferenceConfirmation = clearConfirmation;
      void preferenceStore.save(baseline,value).then(result => {
        clearConfirmation();
        if (destroyed || mine !== attempt) return;
        preferencesPending = false;
        if (result.ok === false) {
          info.textContent = messages[result.reason];
          lockFields(result.reason === "conflict" || result.reason === "unavailable" || result.reason === "unconfirmed");
          return;
        }
        baseline = result.value;
        updateGroups(result.value);
        fill(result.value);
        lockFields(false);
        info.textContent = t("common.savedAndVerified");
      });
    });
    // Read asynchronously, without adding startup I/O or blocking draft editing.
    void preferenceStore.read().then(result => {
      if (!destroyed && attempt === 0 && result.ok) updateGroups(result.value);
    });
  }

  const applySuggestion = (index: number): boolean => {
    const lease = suggestionLease;
    const match = matches[index];
    if (lease === null || match === undefined || !leaseCurrent()) { dismissSuggestions(); return false; }
    const {draft, token, dialect: effectiveDialect} = lease;
    if (callbacks.readSymbolSource && !callbacks.readSymbolSource().entries.some(entry=>entry.id===match.entry.id &&
      entry.typst===match.entry.typst && entry.latex===match.entry.latex)) { dismissSuggestions(); return false; }
    const next = applySymbolCompletion(draft, token, match.entry, effectiveDialect);
    dismissSuggestions();
    if (next === null || next === draft) return false;
    if (snippet !== null) rememberCursor();
    textarea.value = next;
    const caret = token.from + (effectiveDialect === "typst" ? match.entry.typst : match.entry.latex).length;
    textarea.selectionEnd = caret;
    textarea.selectionStart = caret;
    reconcileSnippet();
    textarea.focus?.();
    recordSnapshot(false);
    callbacks.onInput(next);
    refreshHighlight();
    return true;
  };

  const commitInput = (value: string) => {
    reconcileSnippet();
    recordSnapshot(false);
    callbacks.onInput(value);
    refreshHighlight();
    refreshSuggestions();
  };
  textarea.addEventListener("copy", event => {
    if (!destroyed && !isComposing()) copyEditorSelection(event, textarea, initial.target.display);
  });
  textarea.addEventListener("beforeinput", () => {
    if (snippet !== null && !isComposing()) {
      reconcileSnippet();
      rememberCursor();
    }
  });
  textarea.addEventListener("input", (event?: { isComposing?: boolean }) => {
    if (isComposing() || event?.isComposing === true || current.status === "saving") return;
    const value = String(textarea.value ?? "");
    const duplicate = committedComposition === value;
    committedComposition = null;
    if (!duplicate) commitInput(value);
  });
  textarea.addEventListener("compositionstart", () => {
    if (snippet !== null) rememberCursor();
    imeActive = true;
    committedComposition = null;
    previewGeneration += 1;
    dismissSuggestions();
    refreshHighlight();
    callbacks.onComposition(true);
  });
  textarea.addEventListener("compositionend", () => {
    if (!imeActive) return;
    imeActive = false;
    const value = String(textarea.value ?? "");
    committedComposition = value;
    callbacks.onComposition(false);
    commitInput(value);
  });
  saveButton.addEventListener("click", () => {
    if (!isComposing() && buttonState(current).save) callbacks.onSave();
  });
  cancelButton.addEventListener("click", () => {
    if (!isComposing() && buttonState(current).cancel) callbacks.onCancel();
  });
  copyButton.addEventListener("click", () => {
    if (!isComposing() && buttonState(current).copy) callbacks.onCopy();
  });

  // 键盘操作（E2-07『无鼠标可完成主要操作』）：
  //   Ctrl/Cmd+S、Ctrl/Cmd+Enter 保存；Esc 取消；保存中忽略 Esc（避免"点了取消但写回已在路上"）。
  const onKeydown = (event: { key: string; code?: string; ctrlKey: boolean; metaKey: boolean; altKey?: boolean; shiftKey?: boolean; repeat?: boolean; isComposing?: boolean; keyCode?: number; preventDefault: () => void; stopPropagation: () => void }) => {
    // Escape and Enter belong to the IME while it owns the textarea, even
    // when the browser only reports the deprecated keyCode 229.
    if (isComposing() || event.isComposing === true || event.keyCode === 229) return;
    if (current.status === "saving") {
      event.stopPropagation();
      if (event.key === "Escape" || event.key === "Enter" || ((event.ctrlKey || event.metaKey) && /^(s|z|y)$/i.test(event.key))) event.preventDefault();
      return;
    }
    const withModifier = event.ctrlKey || event.metaKey;
    if (event.key === "Escape" && preferencesOpen) {
      event.preventDefault();
      event.stopPropagation();
      closePreferences?.();
      return;
    }
    if ((!withModifier || event.shiftKey) && !event.altKey && !textarea.disabled) {
      const { text, start, end } = selection();
      const edit = planBracketEdit({
        value: text, selectionStart: start, selectionEnd: end, key: event.key, code: event.code,
        ctrlKey: event.ctrlKey, metaKey: event.metaKey, shiftKey: event.shiftKey, repeat: event.repeat,
      }, (from, to) => dialect() === "typst" &&
        (isMathText(text, from) || (from !== to && isMathText(text, to))));
      if (edit) {
        event.preventDefault();
        event.stopPropagation();
        dismissSuggestions();
        if (edit.expectedValue === text) {
          selectRange(edit.selectionStart, edit.selectionEnd);
          rememberCursor();
        } else {
          rememberCursor();
          textarea.value = edit.expectedValue;
          selectRange(edit.selectionStart, edit.selectionEnd);
          commitInput(edit.expectedValue);
        }
        return;
      }
    }
    // Ctrl/Cmd+B：用圆括号包裹选区（E2-03 选区包裹）；组合期间不处理。
    if (withModifier && !event.altKey && (event.key === "b" || event.key === "B")) {
      const value = String(textarea.value ?? "");
      const from = typeof textarea.selectionStart === "number" ? textarea.selectionStart : 0;
      const to = typeof textarea.selectionEnd === "number" ? textarea.selectionEnd : from;
      const wrapped = wrapSelection(value, Math.min(from, to), Math.max(from, to), "(", ")");
      if (wrapped !== null) {
        event.preventDefault();
        event.stopPropagation();
        if (snippet !== null) rememberCursor();
        textarea.value = wrapped.text;
        selectRange(wrapped.selectionFrom, wrapped.selectionTo);
        reconcileSnippet();
        dismissSuggestions();
        recordSnapshot(false);
        callbacks.onInput(wrapped.text);
        refreshHighlight();
        return;
      }
    }
    // Option 可生成非 ASCII 字符，仅在草稿内的明确 Alt 组合使用物理键作兜底。
    const altOnly = event.altKey === true && !withModifier && !event.shiftKey;
    const physicalAlt = altOnly && /^[^\x00-\x7f]$/u.test(event.key)
      ? /^(?:Key([A-Z])|Digit([0-9]))$/.exec(event.code ?? "") : null;
    const altKey = (physicalAlt?.[1] ?? physicalAlt?.[2] ?? event.key).toLowerCase();
    if (altOnly && altKey === "j") {
      const value = String(textarea.value ?? "");
      const start = textarea.selectionStart ?? value.length;
      const end = textarea.selectionEnd ?? start;
      if (end - start > 1) return;
      const caret = end;
      const pair = findMatchingBracket(value, caret);
      if (pair.matched) {
        const at = caret - 1 === pair.from || caret - 1 === pair.to ? caret - 1 : caret;
        if (end !== start && at !== start) return;
        event.preventDefault();
        event.stopPropagation();
        const target = at === pair.from ? pair.to : pair.from;
        textarea.selectionEnd = target + 1;
        textarea.selectionStart = target;
        return;
      }
    }
    // Draft-local bindings only; browser, host and IME shortcuts stay intact.
    if (altOnly) {
      const binding = preferences.items.find(item => item.shortcut === altKey);
      if (binding !== undefined) {
        event.preventDefault();
        event.stopPropagation();
        insertSnippet(binding.id);
        return;
      }
    }
    // 建议列表打开时优先处理导航/确认键；输入法组合期间一律不拦（E2-04 约定）。
    // Ctrl/Cmd+Z 撤销、Ctrl/Cmd+Shift+Z 或 Ctrl+Y 重做（文本层面）。
    if (withModifier && !event.altKey) {
      const key = event.key.toLowerCase();
      const wantUndo = key === "z" && event.shiftKey !== true;
      const wantRedo = (key === "z" && event.shiftKey === true) || key === "y";
      if (wantUndo || wantRedo) {
        const step = wantUndo ? undoSnapshot(history) : redoSnapshot(history);
        if (step !== null) {
          event.preventDefault();
          event.stopPropagation();
          history = step.history;
          applySnapshot(step.snapshot);
          return;
        }
      }
    }
    if (!withModifier && !event.altKey && snippet !== null && (event.key === "Tab" || event.key === "Escape")) {
      reconcileSnippet();
      if (snippet !== null) {
        const step = event.key === "Tab" ? moveDraftSnippet(snippet, event.shiftKey ? -1 : 1) : null;
        snippet = step?.session ?? null;
        if (step !== null) selectRange(step.from,step.to);
        paintSnippet();
        dismissSuggestions();
        rememberCursor();
        if (step !== null || event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
      }
    }
    if (matches.length > 0 && !leaseCurrent()) dismissSuggestions();
    if (!withModifier && !event.altKey && !event.shiftKey && matches.length > 0) {
      if (event.key === "Escape") {
        dismissSuggestions();
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (shouldAcceptKey({ key: event.key })) {
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
          activeIndex = moveSelection(activeIndex, event.key === "ArrowDown" ? 1 : -1, matches.length);
          renderSuggestions();
        } else if (!applySuggestion(activeIndex)) return;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
    }
    if (event.key === "Enter" && !withModifier && !event.altKey && !textarea.disabled && callbacks.indentOptions) {
      const { text, start, end } = selection();
      let options;
      try {
        options = callbacks.indentOptions.options();
      } catch {
        return; // 读取设置失败时保留浏览器换行。
      }
      const edit = planIndentedNewline(text, start, end, options, dialect());
      if (edit) {
        event.preventDefault();
        event.stopPropagation();
        rememberCursor();
        textarea.value = text.slice(0, edit.from) + edit.insert + text.slice(edit.to);
        selectRange(edit.selectionFrom, edit.selectionTo);
        commitInput(textarea.value);
        return;
      }
    }
    if (event.key === "Escape") {
      if (buttonState(current).cancel) {
        event.preventDefault();
        event.stopPropagation();
        callbacks.onCancel();
      }
      return;
    }
    if (withModifier && (event.key === "s" || event.key === "S" || event.key === "Enter")) {
      event.preventDefault();
      event.stopPropagation();
      if (buttonState(current).save) {
        callbacks.onSave();
      }
    }
  };
  textarea.addEventListener("keydown", onKeydown);
  for (const event of ["selectionchange", "select", "keyup", "click"]) {
    textarea.addEventListener(event, () => {
      if (suggestionLease !== null && !leaseCurrent()) dismissSuggestions();
      if (snippet !== null && !isComposing()) {
        const {text,start,end} = selection();
        // input owns rebasing. A mere selection event must not guess that a
        // different source was an edit inside the active placeholder.
        if (text === snippet.text && !draftSlotContains(snippet, text, start, end)) {
          snippet = null;
          paintSnippet();
          rememberCursor();
        }
      }
    });
  }
  textarea.addEventListener("blur", () => {
    if (suggestionLease !== null) dismissSuggestions();
  });
  // 只处理**不是**从 textarea 冒泡上来的按键：textarea 自己已经处理过一次，
  // 若这里再处理一遍，任何漏写 stopPropagation 的分支都会双触发（如保存两次）。
  overlay.addEventListener("keydown", (event: Parameters<typeof onKeydown>[0] & { target?: unknown }) => {
    if (event.target === textarea) return;
    // A focused diagnostic/snippet/button owns plain Enter and arrow keys.
    // Do not let a stale completion list steal its keyboard activation.
    if (event.key === "Escape" || ((event.ctrlKey || event.metaKey) && /^(s|Enter)$/i.test(event.key))) {
      onKeydown(event);
    }
  });

  doc.body.append(overlay);
  const modal = overlay as unknown as HTMLDialogElement;
  const motion = panelPopupMotion("typst-formula-draft");
  let release: (() => void) | undefined;
  if (callbacks.origin && typeof modal.showModal === "function") {
    modal.setAttribute("data-typst-tool-popup", "draft");
    modal.setAttribute("aria-label", title.textContent);
    modal.addEventListener("cancel", event => {
      event.preventDefault();
      if (!destroyed && !isComposing() && buttonState(current).cancel) callbacks.onCancel();
    });
    try {
      modal.showModal();
      release = anchorToolDialog(modal, callbacks.origin);
      motion.open(modal);
    } catch (error) {
      release?.();
      modal.remove();
      highlight?.dispose();
      throw error;
    }
  }
  refreshHighlight();
  // 打开即聚焦输入框：快捷键挂在 textarea 上，不聚焦则 Esc / Ctrl+S / Ctrl+Z 全部失效
  // （真机复核抓到的缺陷；单测直接对节点派发事件会绕过这一点）。
  textarea.focus?.();

  return {
    element: overlay,
    suggestions: () => matches,
    setPreviewDiagnostics: (items) => {
      const generation = ++previewGeneration;
      const source = String(textarea.value ?? "");
      clearChildren(previewBox);
      previewBox.setAttribute("data-preview-state", items.length === 0 ? "idle" : "diagnostics");
      for (const item of items) {
        const navigable = item.navigable !== false && Number.isSafeInteger(item.from) && Number.isSafeInteger(item.to) &&
          item.from >= 0 && item.from <= item.to && item.to <= source.length;
        const row = doc.createElement(navigable ? "button" : "div");
        row.setAttribute("class", "typst-formula-editor__diagnostic");
        row.textContent = item.message;
        if (navigable) {
          row.setAttribute("type", "button");
          row.addEventListener("click", () => {
            if (destroyed || generation !== previewGeneration || isComposing() ||
                current.status === "saving" || String(textarea.value ?? "") !== source) return;
            textarea.focus?.();
            // DOM setters clamp independently; set the end first when jumping
            // forward so an existing selection cannot swallow the new start.
            textarea.selectionEnd = item.to;
            textarea.selectionStart = item.from;
          });
        }
        previewBox.append(row);
      }
    },
    preview: () => previewBox,
    setPreviewStatus: (text) => {
      previewGeneration += 1;
      clearChildren(previewBox);
      previewBox.setAttribute("data-preview-state", text === null ? "idle" : "text");
      if (text !== null) {
        const note = doc.createElement("div");
        note.setAttribute("class", "typst-formula-editor__preview-note");
        note.textContent = text;
        previewBox.append(note);
      }
    },
    update: (model) => {
      if (model.draft !== current.draft) {
        previewGeneration += 1;
        if (suggestionLease !== null) dismissSuggestions();
      }
      current = model;
      if (suggestionLease !== null && (isComposing() || model.status === "saving")) dismissSuggestions();
      // Never replace the browser's provisional IME text or selection.
      if (!isComposing() && String(textarea.value ?? "") !== model.draft) {
        textarea.value = model.draft;
        snippet = null;
        paintSnippet();
      }
      // 禁用态只从 buttonState 推导，避免 UI 与状态机各写一套规则。
      const buttons = buttonState(model);
      if (model.status === "saving") textarea.setAttribute("readonly","");
      else textarea.removeAttribute?.("readonly");
      saveButton.disabled = !buttons.save;
      cancelButton.disabled = !buttons.cancel;
      copyButton.disabled = !buttons.copy;
      status.textContent = describeEditorStatus(model);
      status.setAttribute("data-status", model.status);
      refreshHighlight();
    },
    selectDraft: () => {
      if (suggestionLease !== null) dismissSuggestions();
      textarea.focus?.();
      textarea.selectionStart = 0;
      textarea.selectionEnd = String(textarea.value ?? "").length;
    },
    destroy: (immediate = true) => {
      if (destroyed) { if (immediate) motion.reset(); return; }
      destroyed = true;
      closeHistory();
      clearPreferenceConfirmation?.();
      previewGeneration += 1;
      highlight?.dispose();
      if (release) {
        release();
        motion.close(modal, () => { modal.close(); modal.remove(); }, immediate);
        return;
      }
      const parent = (overlay as unknown as { parentNode?: { removeChild?: (node: unknown) => void } }).parentNode;
      if (parent?.removeChild) parent.removeChild(overlay);
    },
  };
};
