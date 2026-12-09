import { t } from "../../i18n/index.ts";

/**
 * WP-D：公式编辑体验设置（settings.json 的 `editor` 对象）。
 *
 * 设计边界（PLAN-20261208 §2.4 / §3.1）：
 * - 解析是逐字段的：未知/非法值回落到默认并只 warn 一次，绝不因一个新字段丢掉旧设置；
 * - 写入只产出 `{ editor: {...} }` 补丁，由宿主 `write_settings_patch` 合并写；
 * - store 只在写成功（含读回确认）后提交内存值，避免界面显示"已保存"而磁盘没有；
 * - 面板用纯 DOM，不依赖 Solid，也不读取全局设置；控件变更立即尝试保存，失败原因可见。
 */

export type IndentMode = "tab" | "spaces";

/** Enter 的默认动作；Shift+Enter 由 `swapEnterShiftEnter` 决定是否交换。 */
export type EnterAction = "newline" | "finish";
/** `finish` 后的焦点去向；找不到下一行时一律退化为新建一行。 */
export type EnterTarget = "nextLineStart" | "nextLineEnd" | "newLine";
/** 编译失败时的行为：立即呈现 / 编辑期间保留上次成功结果（变灰）/ 回退 KaTeX。 */
export type RenderFailurePolicy = "immediate" | "ghost" | "fallback";

export type EditorSettings = Readonly<{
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
}>;

export const defaultEditorSettings: EditorSettings = Object.freeze({
  autoInlineMath: true,
  restoreSymbols: true,
  indentMode: "tab",
  indentWidth: 4,
  indentGuides: true,
  enterAction: "newline",
  swapEnterShiftEnter: false,
  enterTarget: "nextLineEnd",
  renderFailure: "ghost",
});

export const minEditorIndentWidth = 1;
export const maxEditorIndentWidth = 8;

const indentModes: readonly IndentMode[] = ["tab", "spaces"];
const enterActions: readonly EnterAction[] = ["newline", "finish"];
const enterTargets: readonly EnterTarget[] = ["nextLineStart", "nextLineEnd", "newLine"];
const renderFailurePolicies: readonly RenderFailurePolicy[] = ["immediate", "ghost", "fallback"];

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
  const auto = readBoolean(raw.autoInlineMath, defaultEditorSettings.autoInlineMath);
  const restore = readBoolean(raw.restoreSymbols, defaultEditorSettings.restoreSymbols);
  const mode = readIndentMode(raw.indentMode, defaultEditorSettings.indentMode);
  const width = readIndentWidth(raw.indentWidth, defaultEditorSettings.indentWidth);
  const guides = readBoolean(raw.indentGuides, defaultEditorSettings.indentGuides);
  const enterAction = readChoice(raw.enterAction, defaultEditorSettings.enterAction, enterActions);
  const swapEnter = readBoolean(raw.swapEnterShiftEnter, defaultEditorSettings.swapEnterShiftEnter);
  const enterTarget = readChoice(raw.enterTarget, defaultEditorSettings.enterTarget, enterTargets);
  const failurePolicy = readChoice(raw.renderFailure, defaultEditorSettings.renderFailure, renderFailurePolicies);
  if (auto.invalid) invalid.push("autoInlineMath");
  if (restore.invalid) invalid.push("restoreSymbols");
  if (mode.invalid) invalid.push("indentMode");
  if (width.invalid) invalid.push("indentWidth");
  if (guides.invalid) invalid.push("indentGuides");
  if (enterAction.invalid) invalid.push("enterAction");
  if (swapEnter.invalid) invalid.push("swapEnterShiftEnter");
  if (enterTarget.invalid) invalid.push("enterTarget");
  if (failurePolicy.invalid) invalid.push("renderFailure");
  if (invalid.length > 0) {
    try {
      warn(`[typst] 设置里的公式编辑项无法识别，已按默认处理：${invalid.join("、")}`);
    } catch {
      // A logging failure must not turn a recoverable setting into a load failure.
    }
  }
  return {
    autoInlineMath: auto.value,
    restoreSymbols: restore.value,
    indentMode: mode.value,
    indentWidth: width.value,
    indentGuides: guides.value,
    enterAction: enterAction.value,
    swapEnterShiftEnter: swapEnter.value,
    enterTarget: enterTarget.value,
    renderFailure: failurePolicy.value,
  };
}

/** 只产出 `editor` 补丁；合并写由宿主的 write_settings_patch 负责，不能整文件覆盖。 */
export function editorSettingsPatch(next: EditorSettings): { editor: EditorSettings } {
  return { editor: next };
}

export type EditorSettingsWriteResult =
  | { readonly ok: true; readonly value: EditorSettings }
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
      const next: EditorSettings = {
        autoInlineMath: patch.autoInlineMath ?? current.autoInlineMath,
        restoreSymbols: patch.restoreSymbols ?? current.restoreSymbols,
        indentMode: patch.indentMode ?? current.indentMode,
        indentWidth: patch.indentWidth ?? current.indentWidth,
        indentGuides: patch.indentGuides ?? current.indentGuides,
        enterAction: patch.enterAction ?? current.enterAction,
        swapEnterShiftEnter: patch.swapEnterShiftEnter ?? current.swapEnterShiftEnter,
        enterTarget: patch.enterTarget ?? current.enterTarget,
        renderFailure: patch.renderFailure ?? current.renderFailure,
      };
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
        state.outcome = result.ok ? t("common.saved") : describeWriteFailure(result);
        // 仍有更新排队时先不动控件也不改状态：否则会把更新的意图回滚成旧值，或提前写"已保存"。
        if (state.inflight === 0) {
          status.textContent = state.outcome;
          for (const apply of state.syncs) apply();
        }
      });
  };
};

/**
 * 九个设置条目（顺序即面板顺序）：自动建式、符号回退、缩进方式、缩进宽度、对齐线、
 * Enter 动作/交换修饰键/完成后焦点、编译失败策略。
 */
export function buildEditorSettingsItems(
  documentRef: Pick<Document, "createElement">,
  store: EditorSettingsStore,
): EditorSettingsItem[] {
  const items: EditorSettingsItem[] = [];

  const autoBox = documentRef.createElement("div");
  {
    const label = settingLabel(documentRef, t("settings.editor.autoInline.title"));
    const input = documentRef.createElement("input");
    input.setAttribute("type", "checkbox");
    input.setAttribute("data-editor-setting", "autoInlineMath");
    input.checked = store.get().autoInlineMath;
    label.append(input);
    autoBox.append(label);
    // 状态行在控件之后：失败原因不会把这一项顶到上一行，也不会跑到控件左边。
    const status = attachStatus(documentRef, autoBox);
    const update = createUpdateBinding(status, () => { input.checked = store.get().autoInlineMath; });
    input.addEventListener("change", () => {
      const value = input.checked;
      update(() => store.update({ autoInlineMath: value }));
    });
    items.push({
      title: t("settings.editor.autoInline.title"),
      description: t("settings.editor.autoInline.description"),
      element: autoBox,
    });
  }

  const restoreBox = documentRef.createElement("div");
  {
    const label = settingLabel(documentRef, t("settings.editor.restoreSymbols.title"));
    const input = documentRef.createElement("input");
    input.setAttribute("type", "checkbox");
    input.setAttribute("data-editor-setting", "restoreSymbols");
    input.checked = store.get().restoreSymbols;
    label.append(input);
    restoreBox.append(label);
    const status = attachStatus(documentRef, restoreBox);
    const update = createUpdateBinding(status, () => { input.checked = store.get().restoreSymbols; });
    input.addEventListener("change", () => {
      const value = input.checked;
      update(() => store.update({ restoreSymbols: value }));
    });
    items.push({
      title: t("settings.editor.restoreSymbols.title"),
      description: t("settings.editor.restoreSymbols.description"),
      element: restoreBox,
    });
  }

  const indentModeBox = documentRef.createElement("div");
  {
    const label = settingLabel(documentRef, t("settings.editor.indentMode.title"));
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
    label.append(select);
    indentModeBox.append(label);
    const status = attachStatus(documentRef, indentModeBox);
    const update = createUpdateBinding(status, () => { select.value = store.get().indentMode; });
    select.addEventListener("change", () => {
      const value = select.value === "spaces" ? "spaces" : "tab";
      update(() => store.update({ indentMode: value }));
    });
    items.push({
      title: t("settings.editor.indentMode.title"),
      description: t("settings.editor.indentMode.description"),
      element: indentModeBox,
    });
  }

  const indentWidthBox = documentRef.createElement("div");
  {
    const label = settingLabel(documentRef, t("settings.editor.indentWidth.title"));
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
    label.append(select);
    indentWidthBox.append(label);
    const status = attachStatus(documentRef, indentWidthBox);
    const update = createUpdateBinding(status, () => { select.value = String(store.get().indentWidth); });
    select.addEventListener("change", () => {
      const value = Number(select.value);
      const width = Number.isFinite(value) ? Math.min(maxEditorIndentWidth, Math.max(minEditorIndentWidth, Math.trunc(value))) : store.get().indentWidth;
      update(() => store.update({ indentWidth: width }));
    });
    items.push({
      title: t("settings.editor.indentWidth.title"),
      description: t("settings.editor.indentWidth.description"),
      element: indentWidthBox,
    });
  }

  const guidesBox = documentRef.createElement("div");
  {
    const label = settingLabel(documentRef, t("settings.editor.indentGuides.title"));
    const input = documentRef.createElement("input");
    input.setAttribute("type", "checkbox");
    input.setAttribute("data-editor-setting", "indentGuides");
    input.checked = store.get().indentGuides;
    label.append(input);
    guidesBox.append(label);
    const status = attachStatus(documentRef, guidesBox);
    const update = createUpdateBinding(status, () => { input.checked = store.get().indentGuides; });
    input.addEventListener("change", () => {
      const value = input.checked;
      update(() => store.update({ indentGuides: value }));
    });
    items.push({
      title: t("settings.editor.indentGuides.title"),
      description: t("settings.editor.indentGuides.description"),
      element: guidesBox,
    });
  }

  const enterActionBox = documentRef.createElement("div");
  {
    const label = settingLabel(documentRef, t("settings.editor.enterAction.title"));
    const select = documentRef.createElement("select");
    select.setAttribute("class", "b3-select");
    select.setAttribute("data-editor-setting", "enterAction");
    for (const [value, text] of [["newline", t("settings.editor.enterAction.newline")], ["finish", t("settings.editor.enterAction.finish")]] as const) {
      const option = documentRef.createElement("option");
      option.setAttribute("value", value);
      option.textContent = text;
      select.append(option);
    }
    select.value = store.get().enterAction;
    label.append(select);
    enterActionBox.append(label);
    const status = attachStatus(documentRef, enterActionBox);
    const update = createUpdateBinding(status, () => { select.value = store.get().enterAction; });
    select.addEventListener("change", () => {
      const value: EnterAction = select.value === "finish" ? "finish" : "newline";
      update(() => store.update({ enterAction: value }));
    });
    items.push({
      title: t("settings.editor.enterAction.title"),
      description: t("settings.editor.enterAction.description"),
      element: enterActionBox,
    });
  }

  const swapEnterBox = documentRef.createElement("div");
  {
    const label = settingLabel(documentRef, t("settings.editor.swapEnter.title"));
    const input = documentRef.createElement("input");
    input.setAttribute("type", "checkbox");
    input.setAttribute("data-editor-setting", "swapEnterShiftEnter");
    input.checked = store.get().swapEnterShiftEnter;
    label.append(input);
    swapEnterBox.append(label);
    const status = attachStatus(documentRef, swapEnterBox);
    const update = createUpdateBinding(status, () => { input.checked = store.get().swapEnterShiftEnter; });
    input.addEventListener("change", () => {
      const value = input.checked;
      update(() => store.update({ swapEnterShiftEnter: value }));
    });
    items.push({
      title: t("settings.editor.swapEnter.title"),
      description: t("settings.editor.swapEnter.description"),
      element: swapEnterBox,
    });
  }

  const enterTargetBox = documentRef.createElement("div");
  {
    const label = settingLabel(documentRef, t("settings.editor.enterTarget.title"));
    const select = documentRef.createElement("select");
    select.setAttribute("class", "b3-select");
    select.setAttribute("data-editor-setting", "enterTarget");
    for (const [value, text] of [
      ["nextLineStart", t("settings.editor.enterTarget.nextLineStart")],
      ["nextLineEnd", t("settings.editor.enterTarget.nextLineEnd")],
      ["newLine", t("settings.editor.enterTarget.newLine")],
    ] as const) {
      const option = documentRef.createElement("option");
      option.setAttribute("value", value);
      option.textContent = text;
      select.append(option);
    }
    select.value = store.get().enterTarget;
    label.append(select);
    enterTargetBox.append(label);
    const status = attachStatus(documentRef, enterTargetBox);
    const update = createUpdateBinding(status, () => { select.value = store.get().enterTarget; });
    select.addEventListener("change", () => {
      const value: EnterTarget = select.value === "nextLineStart" || select.value === "newLine"
        ? select.value
        : "nextLineEnd";
      update(() => store.update({ enterTarget: value }));
    });
    items.push({
      title: t("settings.editor.enterTarget.title"),
      description: t("settings.editor.enterTarget.description"),
      element: enterTargetBox,
    });
  }

  const failureBox = documentRef.createElement("div");
  {
    const label = settingLabel(documentRef, t("settings.editor.renderFailure.title"));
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
    label.append(select);
    failureBox.append(label);
    const status = attachStatus(documentRef, failureBox);
    const update = createUpdateBinding(status, () => { select.value = store.get().renderFailure; });
    select.addEventListener("change", () => {
      const value: RenderFailurePolicy = select.value === "ghost" || select.value === "fallback"
        ? select.value
        : "immediate";
      update(() => store.update({ renderFailure: value }));
    });
    items.push({
      title: t("settings.editor.renderFailure.title"),
      description: t("settings.editor.renderFailure.description"),
      element: failureBox,
    });
  }

  return items;
}
