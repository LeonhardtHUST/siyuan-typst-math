/**
 * E2-02 公式编辑器的核心：**状态机 + DOM 组装**，编译校验与写回都靠注入。
 *
 * 为什么先做这一层：编辑器的难点不在弹窗，而在"什么时候允许保存"——
 * 未改动、正在保存、校验失败、外部已被改动，都必须有明确状态，否则用户会丢改动或覆盖别人。
 * 把这些做成纯逻辑后可以逐条测试；接宿主（CodeMirror、真实编译、事务写回）只是注入实现。
 *
 * 本层不碰宿主 API、不直接读 DOM 事件以外的任何全局。
 */

import { t } from "../../i18n/index.ts";

export type FormulaDialect = "katex" | "typst";
export type FormulaDisplay = "inline" | "block";

export type FormulaEditorTarget = {
  readonly id: string;
  /** 打开时的原始源；保存前的并发检查以它为基准。 */
  readonly source: string;
  readonly dialect: FormulaDialect;
  readonly display: FormulaDisplay;
  /** No confirmed host compare-and-save + document history capability. */
  readonly reviewOnly?: boolean;
};

export type ValidationIssue = {
  readonly severity: "error" | "warning";
  readonly message: string;
};

export type ValidationResult =
  | { readonly ok: true; readonly issues: readonly ValidationIssue[] }
  | { readonly ok: false; readonly issues: readonly ValidationIssue[] };

/**
 * 保存结果：
 *   - written：写回成功；
 *   - stale：外部已改动，拒绝覆盖（必须让用户决定，不能自动重试）；
 *   - rejected：宿主拒绝（例如只读/加密笔记本）；
 *   - failed：其它失败，带消息。
 */
export type SaveOutcome =
  | { readonly status: "written" }
  | { readonly status: "stale"; readonly actual: string }
  | { readonly status: "rejected"; readonly message: string }
  | { readonly status: "failed"; readonly message: string };

export type EditorStatus = "editing" | "saving" | "saved" | "failed" | "stale";

export type FormulaEditorModel = {
  readonly target: FormulaEditorTarget;
  /** 当前草稿（工作副本）。 */
  readonly draft: string;
  readonly status: EditorStatus;
  /** 最近一次校验结果；未校验时为 null。 */
  readonly validation: ValidationResult | null;
  /** 失败/冲突时给用户看的说明。 */
  readonly message: string | null;
  /** 输入法组合中（中文 IME）：组合期间不触发校验与保存。 */
  readonly composing: boolean;
};

export const createFormulaEditorModel = (target: FormulaEditorTarget): FormulaEditorModel => ({
  target,
  draft: target.source,
  status: "editing",
  validation: null,
  message: null,
  composing: false,
});

export const isDirty = (model: FormulaEditorModel): boolean => model.draft !== model.target.source;

/** 是否允许保存：有改动、未在保存、未在输入法组合中、且没有 error 级问题。 */
export const canSave = (model: FormulaEditorModel): boolean => {
  if (model.target.reviewOnly === true || !isDirty(model)) return false;
  if (model.status === "saving" || model.status === "saved") return false;
  if (model.composing) return false;
  if (model.draft.trim().length === 0) return false;
  const issues = model.validation?.issues ?? [];
  return !issues.some((issue) => issue.severity === "error");
};

export type EditorHooks = {
  /** 校验草稿（编译试跑）。抛错视为 error。 */
  readonly validate: (source: string) => Promise<ValidationResult>;
  /** 写回；实现方必须自己做写前源版本核对。 */
  readonly save: (source: string, expectedSource: string) => Promise<SaveOutcome>;
};

/** 编辑草稿：输入法组合期间只更新草稿，不触发校验（避免 IME 中途半成品被判定为错误）。 */
export const editDraft = (model: FormulaEditorModel, draft: string): FormulaEditorModel => ({
  ...model,
  draft,
  status: model.status === "saved" ? "editing" : model.status,
});

export const setComposing = (model: FormulaEditorModel, composing: boolean): FormulaEditorModel => ({
  ...model,
  composing,
});

/** 校验一次；组合中或未改动时直接返回原状态（不做无谓编译）。 */
export const validateDraft = async (
  model: FormulaEditorModel,
  hooks: EditorHooks,
): Promise<FormulaEditorModel> => {
  if (model.composing || !isDirty(model)) {
    return model;
  }
  try {
    const validation = await hooks.validate(model.draft);
    return { ...model, validation, message: null };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      ...model,
      validation: { ok: false, issues: [{ severity: "error", message }] },
      message,
    };
  }
};

/**
 * 保存。`expectedSource` 用**打开时的原始源**，不是上一次保存后的源——
 * 这样"保存过一次后外部又改了"仍然会被识别为 conflict，而不是覆盖。
 */
export const saveDraft = async (
  model: FormulaEditorModel,
  hooks: EditorHooks,
): Promise<FormulaEditorModel> => {
  if (!canSave(model)) {
    return model;
  }
  const saving: FormulaEditorModel = { ...model, status: "saving", message: null };
  let outcome: SaveOutcome;
  try {
    outcome = await hooks.save(model.draft, model.target.source);
  } catch (error) {
    outcome = { status: "failed", message: error instanceof Error ? error.message : String(error) };
  }
  switch (outcome.status) {
    case "written":
      return { ...saving, status: "saved", message: null };
    case "stale":
      return {
        ...saving,
        status: "stale",
        message: t("dialog.formula.status.staleMessage", { actual: JSON.stringify(outcome.actual) }),
      };
    case "rejected":
      return { ...saving, status: "failed", message: outcome.message };
    case "failed":
      return { ...saving, status: "failed", message: outcome.message };
    default:
      return { ...saving, status: "failed", message: t("dialog.formula.status.unknownResult") };
  }
};

/** 对话框该有的按钮禁用态；UI 直接用，避免各处重复推导。 */
export const buttonState = (
  model: FormulaEditorModel,
): { readonly save: boolean; readonly cancel: boolean; readonly copy: boolean } => ({
  save: canSave(model),
  // 保存中不允许关闭，避免"点了取消但写回已经在路上"。
  cancel: model.status !== "saving",
  copy: model.draft.length > 0,
});

/**
 * 状态的单语描述（E2-07『入口/状态清楚』）。
 *
 * 文案由 i18n 字典给出，语言随宿主；不再在 UI 里拼 `zh · en`。
 */
export const describeEditorStatus = (model: FormulaEditorModel): string => {
  if (model.status === "saving") return t("common.saving");
  if (model.status === "saved") return t("common.saved");
  if (model.status === "stale") return model.message ?? t("dialog.formula.status.stale");
  if (model.status === "failed") return model.message ?? t("dialog.formula.status.failed");
  if (model.composing) return t("dialog.formula.status.composing");
  const issues = model.validation?.issues ?? [];
  const errors = issues.filter((issue) => issue.severity === "error");
  if (errors.length > 0) {
    return t("dialog.formula.status.cannotSave", { message: errors[0].message });
  }
  const warnings = issues.filter((issue) => issue.severity === "warning");
  if (warnings.length > 0) {
    return t("dialog.formula.status.savableWarning", { message: warnings[0].message });
  }
  if (model.target.reviewOnly === true) return t("dialog.formula.status.draftOnly");
  return isDirty(model)
    ? t("dialog.formula.status.modified")
    : t("dialog.formula.status.unchanged");
};
