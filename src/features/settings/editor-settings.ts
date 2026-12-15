import {
  appearanceChoices, appearanceKeys, defaultAppearance, editorMetrics, parseAppearance,
  type AppearanceKey, type EditorAppearance,
} from "../../editor/appearance.ts";
import { validMotionFactor } from "../../editor/motion.ts";
import { t } from "../../i18n/index.ts";
import {
  buildToolbarSettings, defaultToolbarButtons, parseToolbarButtons, type ToolbarButtonId,
} from "./toolbar-settings.ts";
import {
  maxInlineMarginPx,
  minInlineMarginPx,
  type InlineMarginMode,
} from "../inline-margin.ts";
import {
  defaultShortcuts,
  eventToShortcut,
  isRecordingModifier,
  normalizeShortcut,
} from "./shortcut-settings.ts";

export { defaultToolbarButtons, type ToolbarButtonId };

/**
 * WP-D：公式编辑体验设置（settings.json 的 `editor` 对象）。
 *
 * 设计边界（PLAN-20261208 §2.4 / §3.1）：
 * - 解析是逐字段的：未知/非法值回落到默认并只 warn 一次，绝不因一个新字段丢掉旧设置；
 * - 写入只产出 `{ editor: {...} }` 补丁，由宿主 `write_settings_patch` 合并写；
 * - store 只在写成功（含读回确认）后提交内存值，避免界面显示"已保存"而磁盘没有；
 * - 面板用纯 DOM，不依赖 Solid，也不读取全局设置；宿主设置页先更新草稿，点击保存后写入。
 */

const shortcutLabels = {
  shortcutFind: "settings.editor.shortcut.find",
  shortcutReplace: "settings.editor.shortcut.replace",
  shortcutExportImage: "settings.editor.shortcut.exportImage",
  shortcutPin: "settings.editor.shortcut.pin",
  shortcutClose: "settings.editor.shortcut.close",
} as const;
type ShortcutKey = keyof typeof shortcutLabels;
const shortcutKeys = Object.keys(shortcutLabels) as ShortcutKey[];

export type IndentMode = "tab" | "spaces";

/** Enter 的默认动作；Shift+Enter 由 `swapEnterShiftEnter` 决定是否交换。 */
export type EnterAction = "newline" | "finish";
/** `finish` 后的焦点去向；找不到下一行时一律退化为新建一行。 */
export type EnterTarget = "nextLineStart" | "nextLineEnd" | "newLine";
/** 编译失败时的行为：立即呈现 / 编辑期间保留上次成功结果（变灰）/ 回退 KaTeX。 */
export type RenderFailurePolicy = "immediate" | "ghost" | "fallback";
/** 查看关键词文档所需的单击动作。 */
export type DocsTrigger = "click" | "ctrlClick" | "altClick" | "shiftClick" | "metaClick";
export const docsTriggers: readonly DocsTrigger[] = ["ctrlClick", "click", "altClick", "shiftClick", "metaClick"];

const assistDefaults = {
  autoCorrect: true,
  repeatUndo: true,
  checkSyntax: true,
  rainbow: true,
  hoverTips: true,
  // 文档速览默认 Ctrl + hover；已保存的普通悬停偏好仍可显式关闭此项。
  ctrlHover: true,
  releaseHide: true,
  ctrlDocs: true,
};
type AssistSettings = typeof assistDefaults;

export type EditorSettings = Readonly<EditorAppearance & AssistSettings & Record<ShortcutKey, string> & {
  readonly docsTrigger: DocsTrigger;
  /** 正文里连续输入 $$ 或 ￥￥ 时建立行内公式（R2）。 */
  readonly autoInlineMath: boolean;
  /** 空公式的 Backspace / Ctrl+Z 回退到原符号（R3）。 */
  readonly restoreSymbols: boolean;
  /** 公式编辑面板 Tab 的缩进方式（R5）。 */
  readonly indentMode: IndentMode;
  /** 空格数量；同时是制表符的显示宽度（1–8，R5/R6）。 */
  readonly indentWidth: number;
  /** 缩进对齐线（R6）。 */
  readonly indentGuides: boolean;
  /** Enter 的默认动作（#3）：换行或完成。 */
  readonly enterAction: EnterAction;
  /** true 时交换 Enter 与 Shift+Enter 的角色（#3）。 */
  readonly swapEnterShiftEnter: boolean;
  /** 完成后的焦点去向（#3）。 */
  readonly enterTarget: EnterTarget;
  /** 编译失败行为（#4）。 */
  readonly renderFailure: RenderFailurePolicy;
  /** 行内公式左右 margin 总开关；默认关闭，关闭时完全不应用（值为 0 也等同不加）。 */
  readonly inlineMarginEnabled: boolean;
  /** 行内公式左侧 margin（px，0–64）。 */
  readonly inlineMarginLeft: number;
  /** 行内公式右侧 margin（px，0–64）。 */
  readonly inlineMarginRight: number;
  /** adjacent：仅紧贴文本的一侧应用；always：该侧有值就应用（两侧独立）。 */
  readonly inlineMarginMode: InlineMarginMode;
  /** Visible controls in left-to-right order. The host close button is always available. */
  readonly toolbarButtons: readonly ToolbarButtonId[];
  /** 点击公式编辑器外部时自动关闭；默认关闭。 */
  readonly blurCloseEnabled: boolean;
  /** 仅控制编辑区软换行，不改动公式源码。 */
  readonly wordWrap: boolean;
  readonly motionFactor: number;
  /** 公式编辑框内容变化时自动提交/保存。 */
  readonly autoSaveEnabled: boolean;
  /** 插件界面字体；空串跟随思源。 */
  readonly uiFont: string;
  /** 公式编辑器/历史的等宽字体；空串跟随思源代码字体。 */
  readonly monoFont: string;
}>;

export const defaultEditorSettings: EditorSettings = Object.freeze({
  ...defaultAppearance,
  ...assistDefaults,
  docsTrigger: "ctrlClick",
  autoInlineMath: true,
  restoreSymbols: true,
  indentMode: "tab",
  indentWidth: 4,
  indentGuides: true,
  enterAction: "newline",
  swapEnterShiftEnter: false,
  enterTarget: "nextLineEnd",
  renderFailure: "ghost",
  inlineMarginEnabled: false,
  inlineMarginLeft: 0,
  inlineMarginRight: 0,
  inlineMarginMode: "adjacent",
  toolbarButtons: defaultToolbarButtons,
  shortcutFind: defaultShortcuts.find,
  shortcutReplace: defaultShortcuts.replace,
  shortcutExportImage: defaultShortcuts.exportImage,
  shortcutPin: defaultShortcuts.pin,
  shortcutClose: defaultShortcuts.close,
  blurCloseEnabled: false,
  wordWrap: true,
  motionFactor: 1,
  autoSaveEnabled: false,
  uiFont: "",
  monoFont: "",
});

export const minEditorIndentWidth = 1;
export const maxEditorIndentWidth = 8;

const indentModes: readonly IndentMode[] = ["tab", "spaces"];
const enterActions: readonly EnterAction[] = ["newline", "finish"];
const enterTargets: readonly EnterTarget[] = ["nextLineStart", "nextLineEnd", "newLine"];
const renderFailurePolicies: readonly RenderFailurePolicy[] = ["immediate", "ghost", "fallback"];
const inlineMarginModes: readonly InlineMarginMode[] = ["adjacent", "always"];

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const readBoolean = (value: unknown, fallback: boolean): { value: boolean; invalid: boolean } => {
  if (value === undefined) return { value: fallback, invalid: false };
  if (value === true || value === false) return { value, invalid: false };
  return { value: fallback, invalid: true };
};

const readIndentMode = (value: unknown, fallback: IndentMode): { value: IndentMode; invalid: boolean } => {
  if (value === undefined) return { value: fallback, invalid: false };
  if (typeof value === "string" && (indentModes as readonly string[]).includes(value)) {
    return { value: value as IndentMode, invalid: false };
  }
  return { value: fallback, invalid: true };
};

/** 逐字段解析字符串枚举；未知值回默认并计入一次汇总警告。 */
const readChoice = <T extends string>(
  value: unknown,
  fallback: T,
  allowed: readonly T[],
): { value: T; invalid: boolean } => {
  if (value === undefined) return { value: fallback, invalid: false };
  if (typeof value === "string" && (allowed as readonly string[]).includes(value)) {
    return { value: value as T, invalid: false };
  }
  return { value: fallback, invalid: true };
};

const readIndentWidth = (value: unknown, fallback: number): { value: number; invalid: boolean } => {
  if (value === undefined) return { value: fallback, invalid: false };
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return { value: fallback, invalid: true };
  }
  const rounded = Math.trunc(value);
  // 越界是"可修复的非法值"：夹取而不是回默认，减少用户重填。
  const clamped = Math.min(maxEditorIndentWidth, Math.max(minEditorIndentWidth, rounded));
  return { value: clamped, invalid: rounded !== value || clamped !== rounded };
};

/**
 * 行内公式 margin（px）：与缩进宽度同一策略——非法类型回默认，越界/小数夹取或截断
 * 到 0–64 的整数并计入警告。默认值 0 本身合法，不会触发警告。
 */
const readInlineMarginPx = (value: unknown, fallback: number): { value: number; invalid: boolean } => {
  if (value === undefined) return { value: fallback, invalid: false };
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return { value: fallback, invalid: true };
  }
  const rounded = Math.trunc(value);
  const clamped = Math.min(maxInlineMarginPx, Math.max(minInlineMarginPx, rounded));
  return { value: clamped, invalid: rounded !== value || clamped !== rounded };
};

/**
 * 解析 `settings.json` 里的 `editor` 字段。`null/undefined/非对象` 全部回默认。
 * `warn` 默认只打印一次汇总，避免设置页面每次打开刷屏。
 */
export function parseEditorSettings(
  raw: unknown,
  warn: (message: string) => void = (message) => console.warn(message),
): EditorSettings {
  if (!isRecord(raw)) {
    return defaultEditorSettings;
  }
  const invalid: string[] = [];
  const appearance = parseAppearance(raw, invalid);
  const assist = { ...assistDefaults };
  for (const key of Object.keys(assist) as (keyof AssistSettings)[]) {
    const result = readBoolean(raw[key], assist[key]);
    if (result.invalid) invalid.push(key);
    assist[key] = result.value;
  }
  const docsTrigger = readChoice(raw.docsTrigger, defaultEditorSettings.docsTrigger, docsTriggers);
  if (docsTrigger.invalid) invalid.push("docsTrigger");
  const auto = readBoolean(raw.autoInlineMath, defaultEditorSettings.autoInlineMath);
  const restore = readBoolean(raw.restoreSymbols, defaultEditorSettings.restoreSymbols);
  const mode = readIndentMode(raw.indentMode, defaultEditorSettings.indentMode);
  const width = readIndentWidth(raw.indentWidth, defaultEditorSettings.indentWidth);
  const guides = readBoolean(raw.indentGuides, defaultEditorSettings.indentGuides);
  const enterAction = readChoice(raw.enterAction, defaultEditorSettings.enterAction, enterActions);
  const swapEnter = readBoolean(raw.swapEnterShiftEnter, defaultEditorSettings.swapEnterShiftEnter);
  const enterTarget = readChoice(raw.enterTarget, defaultEditorSettings.enterTarget, enterTargets);
  const failurePolicy = readChoice(raw.renderFailure, defaultEditorSettings.renderFailure, renderFailurePolicies);
  const inlineMarginEnabled = readBoolean(raw.inlineMarginEnabled, defaultEditorSettings.inlineMarginEnabled);
  const inlineMarginLeft = readInlineMarginPx(raw.inlineMarginLeft, defaultEditorSettings.inlineMarginLeft);
  const inlineMarginRight = readInlineMarginPx(raw.inlineMarginRight, defaultEditorSettings.inlineMarginRight);
  const inlineMarginMode = readChoice(raw.inlineMarginMode, defaultEditorSettings.inlineMarginMode, inlineMarginModes);
  const toolbarButtons = parseToolbarButtons(raw.toolbarButtons, invalid);
  const shortcuts = {} as Record<ShortcutKey, string>;
  for (const key of shortcutKeys) {
    const value = raw[key];
    shortcuts[key] = typeof value === "string" ? normalizeShortcut(value) : defaultEditorSettings[key];
    if (value !== undefined && value !== shortcuts[key]) invalid.push(key);
  }
  const blurClose = readBoolean(raw.blurCloseEnabled, defaultEditorSettings.blurCloseEnabled);
  if (raw.motionFactor !== undefined && !validMotionFactor(raw.motionFactor)) invalid.push("motionFactor");
  const wrap = readBoolean(raw.wordWrap, defaultEditorSettings.wordWrap);
  const autoSave = readBoolean(raw.autoSaveEnabled, defaultEditorSettings.autoSaveEnabled);
  const uiFont = readFontFamily(raw.uiFont, defaultEditorSettings.uiFont);
  const monoFont = readFontFamily(raw.monoFont, defaultEditorSettings.monoFont);
  if (auto.invalid) invalid.push("autoInlineMath");
  if (restore.invalid) invalid.push("restoreSymbols");
  if (mode.invalid) invalid.push("indentMode");
  if (width.invalid) invalid.push("indentWidth");
  if (guides.invalid) invalid.push("indentGuides");
  if (enterAction.invalid) invalid.push("enterAction");
  if (swapEnter.invalid) invalid.push("swapEnterShiftEnter");
  if (enterTarget.invalid) invalid.push("enterTarget");
  if (failurePolicy.invalid) invalid.push("renderFailure");
  if (inlineMarginEnabled.invalid) invalid.push("inlineMarginEnabled");
  if (inlineMarginLeft.invalid) invalid.push("inlineMarginLeft");
  if (inlineMarginRight.invalid) invalid.push("inlineMarginRight");
  if (inlineMarginMode.invalid) invalid.push("inlineMarginMode");
  if (blurClose.invalid) invalid.push("blurCloseEnabled");
  if (wrap.invalid) invalid.push("wordWrap");
  if (autoSave.invalid) invalid.push("autoSaveEnabled");
  if (uiFont.invalid) invalid.push("uiFont");
  if (monoFont.invalid) invalid.push("monoFont");
  if (invalid.length > 0) {
    try {
      warn(`[typst] 设置里的公式编辑项无法识别，已按默认处理：${invalid.join("、")}`);
    } catch {
      // A logging failure must not turn a recoverable setting into a load failure.
    }
  }
  return {
    ...appearance,
    ...assist,
    docsTrigger: docsTrigger.value,
    autoInlineMath: auto.value,
    restoreSymbols: restore.value,
    indentMode: mode.value,
    indentWidth: width.value,
    indentGuides: guides.value,
    enterAction: enterAction.value,
    swapEnterShiftEnter: swapEnter.value,
    enterTarget: enterTarget.value,
    renderFailure: failurePolicy.value,
    inlineMarginEnabled: inlineMarginEnabled.value,
    inlineMarginLeft: inlineMarginLeft.value,
    inlineMarginRight: inlineMarginRight.value,
    inlineMarginMode: inlineMarginMode.value,
    toolbarButtons,
    ...shortcuts,
    blurCloseEnabled: blurClose.value,
    wordWrap: wrap.value,
    motionFactor: validMotionFactor(raw.motionFactor) ? raw.motionFactor : 1,
    autoSaveEnabled: autoSave.value,
    uiFont: uiFont.value,
    monoFont: monoFont.value,
  };
}

/** 字体名允许空串（跟随思源）；拒绝控制字符和超长值，避免把非法 CSS 写进设置。 */
const readFontFamily = (value: unknown, fallback: string): { value: string; invalid: boolean } => {
  if (value === undefined) return { value: fallback, invalid: false };
  if (typeof value !== "string") return { value: fallback, invalid: true };
  const trimmed = value.trim();
  if (trimmed.length > 128 || /[\u0000-\u001f\u007f]/.test(trimmed)) return { value: fallback, invalid: true };
  return { value: trimmed, invalid: false };
};

/** 只产出 `editor` 补丁；合并写由宿主的 write_settings_patch 负责，不能整文件覆盖。 */
export function editorSettingsPatch(next: EditorSettings): { editor: EditorSettings } {
  return { editor: next };
}

export type EditorSettingsWriteResult =
  | { readonly ok: true; readonly value: EditorSettings; readonly draft?: boolean }
  | { readonly ok: false; readonly reason: string };

export type EditorSettingsStore = Readonly<{
  get(): EditorSettings;
  update(patch: Partial<EditorSettings>): Promise<EditorSettingsWriteResult>;
}>;

/** 串行化写：并发 update 排队，后一次基于前一次已确认的值，避免互相覆盖。 */
export function createEditorSettingsStore(
  initial: EditorSettings,
  write: (patch: Record<string, unknown>) => Promise<void>,
): EditorSettingsStore {
  let current = initial;
  let queue: Promise<unknown> = Promise.resolve();
  const update = (patch: Partial<EditorSettings>): Promise<EditorSettingsWriteResult> => {
    const run = async (): Promise<EditorSettingsWriteResult> => {
      const next = { ...current };
      for (const key of Object.keys(current) as (keyof EditorSettings)[]) {
        if (typeof patch[key] === typeof current[key]) Object.assign(next, { [key]: patch[key] });
      }
      Object.assign(next, parseAppearance(next));
      if (!validMotionFactor(next.motionFactor)) next.motionFactor = current.motionFactor;
      if (patch.toolbarButtons !== undefined) next.toolbarButtons = parseToolbarButtons(patch.toolbarButtons);
      // 即使没有语义变化也写一次：用户可能只是想确认当前值，且省掉 UI 分支。
      try {
        await write(editorSettingsPatch(next) as unknown as Record<string, unknown>);
      } catch (error) {
        return { ok: false, reason: error instanceof Error ? error.message : String(error) };
      }
      current = next;
      return { ok: true, value: next };
    };
    const result = queue.then(run, run);
    queue = result.catch(() => undefined);
    return result;
  };
  return {
    get: () => current,
    update,
  };
}

export type EditorSettingsItem = Readonly<{
  section: "editing" | "toolbar" | "appearance" | "rendering" | "assistance";
  syncPreview?: () => void;
  title: string;
  description: string;
  element: HTMLElement;
}>;

type ItemDocument = Pick<Document, "createElement">;

const settingLabel = (documentRef: ItemDocument, text: string): HTMLElement => {
  const label = documentRef.createElement("label");
  label.setAttribute("style", "display:flex;align-items:center;gap:6px;cursor:pointer;");
  const span = documentRef.createElement("span");
  span.textContent = text;
  label.append(span);
  return label;
};

const attachStatus = (documentRef: ItemDocument, container: HTMLElement): HTMLElement => {
  const status = documentRef.createElement("div");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  status.setAttribute("data-editor-settings-status", "1");
  status.setAttribute("style", "margin-top:4px;font-size:12px;min-height:1em;");
  container.append(status);
  return status;
};

const failureReason = (result: EditorSettingsWriteResult): string =>
  result.ok ? "" : ("reason" in result ? result.reason : "unknown write failure");

const describeWriteFailure = (result: EditorSettingsWriteResult): string =>
  result.ok ? "" : t("common.saveFailed", { reason: failureReason(result) });

/**
 * 为一个控件建一个保存函数：同一控件的变更共用计数，**排空后**才用 store 的确认值回写。
 *
 * 旧实现每次 `change` 都新建 `bindUpdate`，`pending` 标志因此从来没有跨事件生效，
 * 失败回滚会在用户已经改了下一次之后立刻把控件写成旧值（store 随后提交新值 → 界面与
 * 磁盘不一致），状态文字也会在后一次写入尚未完成时就写"已保存"。这里把计数与最终文案放进
 * 闭包，只有该控件没有在途写入时才更新状态并 `sync()` 回写控件，因此并发与失败都不会错位。
 */
const updateBindings = new WeakMap<
  HTMLElement,
  { inflight: number; outcome: string; syncs: Set<() => void> }
>();

const createUpdateBinding = (status: HTMLElement, sync: () => void) => {
  const state = updateBindings.get(status) ?? { inflight: 0, outcome: "", syncs: new Set<() => void>() };
  state.syncs.add(sync);
  updateBindings.set(status, state);
  return (work: () => Promise<EditorSettingsWriteResult>): void => {
    state.inflight += 1;
    status.textContent = t("common.saving");
    let task: Promise<EditorSettingsWriteResult>;
    try {
      task = work();
    } catch (error) {
      task = Promise.reject(error);
    }
    void task
      .catch((error: unknown): EditorSettingsWriteResult => ({
        ok: false,
        reason: error instanceof Error ? error.message : String(error),
      }))
      .then((result) => {
        state.inflight -= 1;
        state.outcome = result.ok ? (result.draft ? "" : t("common.saved")) : describeWriteFailure(result);
        // 仍有更新排队时先不动控件也不改状态：否则会把更新的意图回滚成旧值，或提前写"已保存"。
        if (state.inflight === 0) {
          status.textContent = state.outcome;
          for (const apply of state.syncs) apply();
        }
      });
  };
};

export function buildEditorSettingsItems(
  documentRef: Pick<Document, "createElement">,
  store: EditorSettingsStore,
): EditorSettingsItem[] {
  const items: EditorSettingsItem[] = [];

  const autoBox = documentRef.createElement("div");
  {
    const input = documentRef.createElement("input");
    input.setAttribute("type", "checkbox");
    input.setAttribute("data-editor-setting", "autoInlineMath");
    input.checked = store.get().autoInlineMath;
    input.setAttribute("aria-label", t("settings.editor.autoInline.title"));
    autoBox.append(input);
    // 状态行在控件之后：失败原因不会把这一项顶到上一行，也不会跑到控件左边。
    const status = attachStatus(documentRef, autoBox);
    const update = createUpdateBinding(status, () => { input.checked = store.get().autoInlineMath; });
    input.addEventListener("change", () => {
      const value = input.checked;
      update(() => store.update({ autoInlineMath: value }));
    });
    items.push({
      section: "editing",
      title: t("settings.editor.autoInline.title"),
      description: t("settings.editor.autoInline.description"),
      element: autoBox,
    });
  }

  const restoreBox = documentRef.createElement("div");
  {
    const input = documentRef.createElement("input");
    input.setAttribute("type", "checkbox");
    input.setAttribute("data-editor-setting", "restoreSymbols");
    input.checked = store.get().restoreSymbols;
    input.setAttribute("aria-label", t("settings.editor.restoreSymbols.title"));
    restoreBox.append(input);
    const status = attachStatus(documentRef, restoreBox);
    const update = createUpdateBinding(status, () => { input.checked = store.get().restoreSymbols; });
    input.addEventListener("change", () => {
      const value = input.checked;
      update(() => store.update({ restoreSymbols: value }));
    });
    items.push({
      section: "editing",
      title: t("settings.editor.restoreSymbols.title"),
      description: t("settings.editor.restoreSymbols.description"),
      element: restoreBox,
    });
  }

  const indentModeBox = documentRef.createElement("div");
  {
    const select = documentRef.createElement("select");
    select.setAttribute("class", "b3-select");
    select.setAttribute("data-editor-setting", "indentMode");
    for (const [value, text] of [["tab", t("settings.editor.indentMode.tab")], ["spaces", t("settings.editor.indentMode.spaces")]] as const) {
      const option = documentRef.createElement("option");
      option.setAttribute("value", value);
      option.textContent = text;
      select.append(option);
    }
    select.value = store.get().indentMode;
    select.setAttribute("aria-label", t("settings.editor.indentMode.title"));
    indentModeBox.append(select);
    const status = attachStatus(documentRef, indentModeBox);
    const update = createUpdateBinding(status, () => { select.value = store.get().indentMode; });
    select.addEventListener("change", () => {
      const value = select.value === "spaces" ? "spaces" : "tab";
      update(() => store.update({ indentMode: value }));
    });
    items.push({
      section: "editing",
      title: t("settings.editor.indentMode.title"),
      description: t("settings.editor.indentMode.description"),
      element: indentModeBox,
    });
  }

  const indentWidthBox = documentRef.createElement("div");
  {
    const select = documentRef.createElement("select");
    select.setAttribute("class", "b3-select");
    select.setAttribute("data-editor-setting", "indentWidth");
    for (let width = minEditorIndentWidth; width <= maxEditorIndentWidth; width += 1) {
      const option = documentRef.createElement("option");
      option.setAttribute("value", String(width));
      option.textContent = String(width);
      select.append(option);
    }
    select.value = String(store.get().indentWidth);
    select.setAttribute("aria-label", t("settings.editor.indentWidth.title"));
    indentWidthBox.append(select);
    const status = attachStatus(documentRef, indentWidthBox);
    const update = createUpdateBinding(status, () => { select.value = String(store.get().indentWidth); syncPreview(); });
    select.addEventListener("change", () => {
      const value = Number(select.value);
      const width = Number.isFinite(value) ? Math.min(maxEditorIndentWidth, Math.max(minEditorIndentWidth, Math.trunc(value))) : store.get().indentWidth;
      update(() => store.update({ indentWidth: width }));
    });
    items.push({
      section: "editing",
      title: t("settings.editor.indentWidth.title"),
      description: t("settings.editor.indentWidth.description"),
      element: indentWidthBox,
    });
  }

  const guidesBox = documentRef.createElement("div");
  {
    const input = documentRef.createElement("input");
    input.setAttribute("type", "checkbox");
    input.setAttribute("data-editor-setting", "indentGuides");
    input.checked = store.get().indentGuides;
    input.setAttribute("aria-label", t("appearance.showGuides"));
    guidesBox.append(input);
    const status = attachStatus(documentRef, guidesBox);
    const update = createUpdateBinding(status, () => { input.checked = store.get().indentGuides; syncPreview(); });
    input.addEventListener("change", () => {
      const value = input.checked;
      update(() => store.update({ indentGuides: value }));
    });
    items.push({
      section: "appearance",
      title: t("settings.editor.indentGuides.title"),
      description: t("settings.editor.indentGuides.description"),
      element: guidesBox,
    });
  }

  const enterActionBox = documentRef.createElement("div");
  {
    const select = documentRef.createElement("select");
    select.setAttribute("class", "b3-select");
    select.setAttribute("data-editor-setting", "enterAction");
    for (const [value, text] of [["newline", t("settings.editor.enterAction.newlineShiftFinish")], ["finish", t("settings.editor.enterAction.finishShiftNewline")]] as const) {
      const option = documentRef.createElement("option");
      option.setAttribute("value", value);
      option.textContent = text;
      select.append(option);
    }
    const effectiveEnter = (): EnterAction => store.get().swapEnterShiftEnter
      ? (store.get().enterAction === "finish" ? "newline" : "finish")
      : store.get().enterAction;
    select.value = effectiveEnter();
    select.setAttribute("aria-label", t("settings.editor.enterAction.title"));
    enterActionBox.append(select);
    const status = attachStatus(documentRef, enterActionBox);
    const update = createUpdateBinding(status, () => { select.value = effectiveEnter(); });
    select.addEventListener("change", () => {
      const value: EnterAction = select.value === "finish" ? "finish" : "newline";
      // 一个 dropdown 同时表达组合：写入 swap=false，旧 swap 字段只用于兼容旧配置。
      update(() => store.update({ enterAction: value, swapEnterShiftEnter: false }));
    });
    items.push({
      section: "editing",
      title: t("settings.editor.enterAction.title"),
      description: t("settings.editor.enterAction.description"),
      element: enterActionBox,
    });
  }

  const failureBox = documentRef.createElement("div");
  {
    const select = documentRef.createElement("select");
    select.setAttribute("class", "b3-select");
    select.setAttribute("data-editor-setting", "renderFailure");
    for (const [value, text] of [
      ["immediate", t("settings.editor.renderFailure.immediate")],
      ["ghost", t("settings.editor.renderFailure.ghost")],
      ["fallback", t("settings.editor.renderFailure.fallback")],
    ] as const) {
      const option = documentRef.createElement("option");
      option.setAttribute("value", value);
      option.textContent = text;
      select.append(option);
    }
    select.value = store.get().renderFailure;
    select.setAttribute("aria-label", t("settings.editor.renderFailure.title"));
    failureBox.append(select);
    const status = attachStatus(documentRef, failureBox);
    const update = createUpdateBinding(status, () => { select.value = store.get().renderFailure; });
    select.addEventListener("change", () => {
      const value: RenderFailurePolicy = select.value === "ghost" || select.value === "fallback"
        ? select.value
        : "immediate";
      update(() => store.update({ renderFailure: value }));
    });
    items.push({
      section: "rendering",
      title: t("settings.editor.renderFailure.title"),
      description: t("settings.editor.renderFailure.description"),
      element: failureBox,
    });
  }

  const inlineMarginBox = documentRef.createElement("div");
  {
    const row = documentRef.createElement("div");
    // flex-basis 100% 让控件行独占一行，状态行才真正落在控件之后而不是挤在同一行右侧。
    row.setAttribute("style", "display:flex;flex-wrap:wrap;align-items:center;gap:12px;flex:1 1 100%;");

    const enabledLabel = settingLabel(documentRef, t("settings.editor.inlineMargin.enabled"));
    const enabledInput = documentRef.createElement("input");
    enabledInput.setAttribute("type", "checkbox");
    enabledInput.setAttribute("data-editor-setting", "inlineMarginEnabled");
    enabledInput.checked = store.get().inlineMarginEnabled;
    enabledLabel.append(enabledInput);
    row.append(enabledLabel);

    const pxInput = (
      key: "inlineMarginLeft" | "inlineMarginRight",
      labelKey: string,
    ): HTMLInputElement => {
      const label = settingLabel(documentRef, t(labelKey));
      const input = documentRef.createElement("input");
      input.setAttribute("type", "number");
      // min/max/step 与服务端解析同一区间；浏览器只约束步进，越界仍由 change 处理器夹取。
      input.setAttribute("min", String(minInlineMarginPx));
      input.setAttribute("max", String(maxInlineMarginPx));
      input.setAttribute("step", "1");
      input.setAttribute("style", "width:5em;");
      input.setAttribute("data-editor-setting", key);
      input.value = String(store.get()[key]);
      label.append(input);
      row.append(label);
      return input;
    };
    const leftInput = pxInput("inlineMarginLeft", "settings.editor.inlineMargin.left");
    const rightInput = pxInput("inlineMarginRight", "settings.editor.inlineMargin.right");

    const modeLabel = settingLabel(documentRef, t("settings.editor.inlineMargin.mode"));
    const modeSelect = documentRef.createElement("select");
    modeSelect.setAttribute("class", "b3-select");
    modeSelect.setAttribute("data-editor-setting", "inlineMarginMode");
    for (const [value, text] of [
      ["adjacent", t("settings.editor.inlineMargin.mode.adjacent")],
      ["always", t("settings.editor.inlineMargin.mode.always")],
    ] as const) {
      const option = documentRef.createElement("option");
      option.setAttribute("value", value);
      option.textContent = text;
      modeSelect.append(option);
    }
    modeSelect.value = store.get().inlineMarginMode;
    modeLabel.append(modeSelect);
    row.append(modeLabel);

    inlineMarginBox.append(row);
    // 状态行在控件之后（与其它条目一致）：写入结果与失败原因不挤进控件行。
    const status = attachStatus(documentRef, inlineMarginBox);
    // 四个控件同属一组，共用一个写入绑定与状态行：任何一个控件成功后都会整体回写确认值，
    // 失败时也只回滚到磁盘上已确认的那一组值。
    const sync = () => {
      const current = store.get();
      enabledInput.checked = current.inlineMarginEnabled;
      leftInput.value = String(current.inlineMarginLeft);
      rightInput.value = String(current.inlineMarginRight);
      modeSelect.value = current.inlineMarginMode;
    };
    const update = createUpdateBinding(status, sync);
    const readPx = (input: HTMLInputElement, fallback: number): number => {
      const value = Number(input.value);
      if (!Number.isFinite(value)) return fallback;
      return Math.min(maxInlineMarginPx, Math.max(minInlineMarginPx, Math.trunc(value)));
    };
    enabledInput.addEventListener("change", () => {
      const value = enabledInput.checked;
      update(() => store.update({ inlineMarginEnabled: value }));
    });
    leftInput.addEventListener("change", () => {
      const value = readPx(leftInput, store.get().inlineMarginLeft);
      update(() => store.update({ inlineMarginLeft: value }));
    });
    rightInput.addEventListener("change", () => {
      const value = readPx(rightInput, store.get().inlineMarginRight);
      update(() => store.update({ inlineMarginRight: value }));
    });
    modeSelect.addEventListener("change", () => {
      const value: InlineMarginMode = modeSelect.value === "always" ? "always" : "adjacent";
      update(() => store.update({ inlineMarginMode: value }));
    });
    items.push({
      section: "rendering",
      title: t("settings.editor.inlineMargin.title"),
      description: t("settings.editor.inlineMargin.description"),
      element: inlineMarginBox,
    });
  }

  const fontBox = documentRef.createElement("div");
  {
    const row = documentRef.createElement("div");
    row.setAttribute("style", "display:flex;flex-direction:column;gap:8px;width:100%;");
    const fontRow = (
      key: "uiFont" | "monoFont",
      labelKey: string,
      placeholderKey: string,
      mono: boolean,
    ): HTMLInputElement => {
      const line = documentRef.createElement("div");
      line.setAttribute("style", "display:flex;align-items:center;gap:8px;flex-wrap:wrap;");
      const label = documentRef.createElement("span");
      label.textContent = t(labelKey);
      label.setAttribute("style", "min-width:150px;font:inherit;");
      const input = documentRef.createElement("input");
      input.setAttribute("type", "text");
      input.setAttribute("class", "b3-text-field");
      input.setAttribute("data-editor-setting", key);
      input.setAttribute("aria-label", t(labelKey));
      input.setAttribute("style", `flex:1 1 220px;min-width:160px;${mono ? "font-family:var(--typst-math-mono,var(--b3-font-family-code,monospace));" : "font-family:inherit;"}`);
      input.setAttribute("placeholder", t(placeholderKey));
      input.value = store.get()[key];
      line.append(label, input);
      row.append(line);
      return input;
    };
    const uiInput = fontRow("uiFont", "settings.editor.fonts.ui", "settings.editor.fonts.followSiyuan", false);
    const monoInput = fontRow("monoFont", "settings.editor.fonts.mono", "settings.editor.fonts.followSiyuan", true);
    fontBox.append(row);
    const status = attachStatus(documentRef, fontBox);
    const update = createUpdateBinding(status, () => {
      uiInput.value = store.get().uiFont;
      monoInput.value = store.get().monoFont;
      syncPreview();
    });
    for (const [input, key] of [[uiInput, "uiFont"], [monoInput, "monoFont"]] as const) {
      input.addEventListener("change", () => update(() => store.update({ [key]: input.value.trim() })));
    }
    items.push({
      section: "appearance",
      title: t("settings.editor.fonts.title"),
      description: t("settings.editor.fonts.description"),
      element: fontBox,
    });
  }

  {
    const toolbar = buildToolbarSettings(documentRef, store.get().toolbarButtons, toolbarButtons => {
      update(() => store.update({ toolbarButtons }));
    });
    const syncPreview = () => toolbar.sync(store.get().toolbarButtons);
    const update = createUpdateBinding(attachStatus(documentRef, toolbar.element), syncPreview);
    items.push({
      section: "toolbar",
      title: t("settings.editor.toolbar.title"),
      description: t("settings.editor.toolbar.description"),
      element: toolbar.element,
      syncPreview,
    });
  }

  {
    const box = documentRef.createElement("div");
    const row = documentRef.createElement("div");
    row.setAttribute("style", "display:flex;align-items:center;gap:12px;max-width:360px");
    const slider = documentRef.createElement("input");
    const title = t("appearance.motion");
    slider.setAttribute("type", "range");
    slider.setAttribute("min", "0");
    slider.setAttribute("max", "2");
    slider.setAttribute("step", "any");
    slider.setAttribute("aria-label", title);
    slider.setAttribute("data-editor-setting", "motionFactor");
    slider.setAttribute("style", "flex:1;min-width:0;accent-color:var(--b3-theme-primary)");
    const value = documentRef.createElement("output");
    value.setAttribute("style", "font-variant-numeric:tabular-nums;min-width:5em;text-align:end");
    const reset = documentRef.createElement("button");
    reset.setAttribute("type", "button");
    reset.setAttribute("class", "b3-button b3-button--text");
    reset.textContent = t("refTemplate.reset");
    row.append(slider, value, reset);
    box.append(row);
    const show = () => {
      const factor = Number(slider.value);
      const text = factor === 0 ? t("appearance.motionOff") : Number(factor.toFixed(3)) + "×";
      value.textContent = text;
      slider.setAttribute("aria-valuetext", text);
    };
    const sync = () => {
      slider.value = String(store.get().motionFactor ?? 1);
      show();
    };
    const update = createUpdateBinding(attachStatus(documentRef, box), sync);
    const save = () => {
      const motionFactor = Number(slider.value);
      if (validMotionFactor(motionFactor)) update(() => store.update({motionFactor}));
      else sync();
    };
    slider.addEventListener("input", show);
    slider.addEventListener("change", save);
    reset.addEventListener("click", () => { slider.value = "1"; show(); save(); });
    sync();
    items.push({section:"appearance", title, description:t("appearance.motionDescription"), element:box, syncPreview:sync});
  }

  const shortcutBox = documentRef.createElement("div");
  {
    const row = documentRef.createElement("div");
    row.setAttribute("style", "display:flex;flex-direction:column;gap:8px;width:100%;");
    const shortcutRow = (
      key: ShortcutKey,
      labelKey: string,
    ): { input: HTMLInputElement; clear: HTMLButtonElement } => {
      const line = documentRef.createElement("div");
      line.setAttribute("style", "display:flex;align-items:center;gap:8px;text-align:left;flex-wrap:wrap;");
      const label = documentRef.createElement("span");
      label.textContent = t(labelKey);
      label.setAttribute("style", "min-width:150px;text-align:left;");
      const holder = documentRef.createElement("span");
      holder.setAttribute("style", "display:inline-flex;align-items:center;gap:4px;");
      const input = documentRef.createElement("input");
      input.setAttribute("type", "text");
      input.setAttribute("readonly", "");
      input.setAttribute("data-editor-setting", key);
      input.setAttribute("aria-label", t(labelKey));
      input.setAttribute("style", "width:12em;text-align:center;");
      input.value = store.get()[key];
      input.setAttribute("placeholder", t("settings.editor.shortcut.placeholder"));
      const clear = documentRef.createElement("button");
      clear.setAttribute("type", "button");
      clear.setAttribute("class", "b3-button b3-button--text");
      clear.setAttribute("data-editor-setting", `${key}Clear`);
      clear.setAttribute("aria-label", t("settings.editor.shortcut.clear"));
      clear.setAttribute("title", t("settings.editor.shortcut.clear"));
      clear.setAttribute("style", "display:inline-flex;align-items:center;justify-content:center;flex:0 0 auto;width:24px;height:24px;min-width:24px;padding:0;line-height:0;box-sizing:border-box;color:var(--b3-theme-on-surface-light, rgba(95,99,104,.68));");
      clear.innerHTML = '<svg aria-hidden="true" style="display:block;flex:0 0 14px;width:14px;height:14px;margin:0;overflow:visible;fill:currentColor;"><use href="#iconClose" xlink:href="#iconClose"></use></svg>';
      holder.append(input, clear);
      line.append(label, holder);
      row.append(line);
      input.addEventListener("keydown", (event) => {
        event.preventDefault();
        event.stopPropagation();
        const keyboard = event as unknown as Parameters<typeof eventToShortcut>[0];
        if (isRecordingModifier(keyboard)) return;
        const value = eventToShortcut(keyboard);
        if (value.length === 0) return;
        input.value = value;
        update(() => store.update({ [key]: value }));
      });
      clear.addEventListener("click", () => {
        input.value = "";
        update(() => store.update({ [key]: "" }));
      });
      return { input, clear };
    };
    for (const key of shortcutKeys) shortcutRow(key, shortcutLabels[key]);
    const blurLabel = settingLabel(documentRef, t("settings.editor.shortcut.blurClose"));
    const blurInput = documentRef.createElement("input");
    blurInput.setAttribute("type", "checkbox");
    blurInput.setAttribute("data-editor-setting", "blurCloseEnabled");
    blurInput.checked = store.get().blurCloseEnabled;
    blurLabel.append(blurInput);
    row.append(blurLabel);
    shortcutBox.append(row);
    const status = attachStatus(documentRef, shortcutBox);
    const sync = () => {
      blurInput.checked = store.get().blurCloseEnabled;
      for (const key of shortcutKeys) {
        const input = shortcutBox.querySelector?.(`[data-editor-setting="${key}"]`) as HTMLInputElement | null;
        if (input) input.value = store.get()[key];
      }
    };
    const update = createUpdateBinding(status, sync);
    blurInput.addEventListener("change", () => update(() => store.update({ blurCloseEnabled: blurInput.checked })));
    items.push({
      section: "editing",
      title: t("settings.editor.shortcut.title"),
      description: t("settings.editor.shortcut.description"),
      element: shortcutBox,
    });
  }

  const appearance = documentRef.createElement("div");
  const fields = documentRef.createElement("div");
  fields.setAttribute("style", "display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,132px),1fr));gap:12px;width:100%");
  const preview = documentRef.createElement("pre");
  preview.setAttribute("aria-label", t("appearance.preview"));
  const sample = documentRef.createElement("span");
  sample.textContent = "mat(1, 2; 3, 4)";
  const line = documentRef.createElement("span");
  const guide = documentRef.createElement("span");
  guide.setAttribute("aria-hidden", "true");
  line.setAttribute("style", "position:relative");
  line.append(guide, sample);
  const prefix = documentRef.createElement("span");
  const suffix = documentRef.createElement("span");
  suffix.textContent = "\n)";
  preview.append(prefix, line, suffix);
  const reset = documentRef.createElement("button");
  reset.setAttribute("type", "button");
  reset.textContent = t("appearance.reset");
  appearance.append(fields, preview, reset);
  const status = attachStatus(documentRef, appearance);
  const selectors = new Map<AppearanceKey, HTMLSelectElement>();
  const syncPreview = () => {
    const settings = store.get();
    const appearance = parseAppearance(settings);
    for (const [key, field] of selectors) field.value = String(appearance[key]);
    const m = editorMetrics(appearance);
    prefix.textContent = "det(\n" + " ".repeat(settings.indentWidth);
    preview.setAttribute("style", `width:100%;box-sizing:border-box;overflow:auto;margin:4px 0;white-space:pre;
      border:1px solid var(--b3-border-color);border-radius:6px;background:var(--b3-theme-surface);
      font-size:${m.size}px;line-height:${m.line}px;padding:${m.vertical}px ${m.horizontal}px`);
    if (preview.style) preview.style.fontFamily = settings.monoFont || "var(--b3-font-family-editor-code,var(--b3-font-family-code,monospace))";
    guide.setAttribute("style", `position:absolute;left:-${appearance.guideOffset}px;top:0;bottom:0;
      border-left:1px solid currentColor;opacity:${settings.indentGuides ? 0.4 : 0}`);
  };
  const update = createUpdateBinding(status, syncPreview);
  for (const key of appearanceKeys) {
    const label = settingLabel(documentRef, t("appearance." + key));
    label.setAttribute("style", "display:grid;gap:4px;min-width:0");
    const field = documentRef.createElement("select");
    field.setAttribute("class", "b3-select");
    field.setAttribute("data-editor-setting", key);
    for (const value of appearanceChoices[key]) {
      const option = documentRef.createElement("option");
      option.setAttribute("value", String(value));
      option.textContent = !value ? t("appearance.follow") : key === "editorLineHeight" ? value + " ×"
        : key === "editorPadding" ? value + " / " + (value + 4) + " px" : value + " px";
      field.append(option);
    }
    selectors.set(key, field);
    field.addEventListener("change", () => {
      const value = Number(field.value);
      update(() => store.update({ [key]: value }));
    });
    label.append(field);
    fields.append(label);
  }
  reset.addEventListener("click", () => update(() => store.update(defaultAppearance)));
  syncPreview();
  items.push({ section: "appearance", title: t("appearance.title"), description: t("appearance.description"),
    element: appearance, syncPreview });
  for (const key of Object.keys(assistDefaults) as (keyof AssistSettings)[]) {
    const box = documentRef.createElement("div");
    const title = t("assist." + key);
    const input = documentRef.createElement("input");
    input.setAttribute("type", "checkbox");
    input.setAttribute("data-editor-setting", key);
    input.checked = store.get()[key];
    input.setAttribute("aria-label", title);
    box.append(input);
    const status = attachStatus(documentRef, box);
    const update = createUpdateBinding(status, () => { input.checked = store.get()[key]; });
    input.addEventListener("change", () => {
      const checked = input.checked;
      update(() => store.update({ [key]: checked }));
    });
    items.push({ section: "assistance", title, description: t("assist." + key + ".description"), element: box });
  }
  const docsBox = documentRef.createElement("div");
  const docsSelect = documentRef.createElement("select");
  docsSelect.setAttribute("class", "b3-select");
  docsSelect.setAttribute("data-editor-setting", "docsTrigger");
  docsSelect.setAttribute("aria-label", t("assist.docsTrigger"));
  for (const value of docsTriggers) {
    const option = documentRef.createElement("option");
    option.setAttribute("value", value);
    option.textContent = t("assist.docsTrigger." + value);
    docsSelect.append(option);
  }
  docsSelect.value = store.get().docsTrigger;
  docsBox.append(docsSelect);
  const docsStatus = attachStatus(documentRef, docsBox);
  const updateDocs = createUpdateBinding(docsStatus, () => { docsSelect.value = store.get().docsTrigger; });
  docsSelect.addEventListener("change", () => {
    const value = docsSelect.value as DocsTrigger;
    if (docsTriggers.includes(value)) updateDocs(() => store.update({ docsTrigger: value }));
  });
  items.push({ section: "assistance", title: t("assist.docsTrigger"), description: t("assist.docsTrigger.description"), element: docsBox });
  return items;
}
