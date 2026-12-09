/**
 * 渲染失败分类（用户问题 #4/#5 的共同底座）。
 *
 * 不是所有失败都该回退/擦除预览：`invalid-page-info`（空页面/零尺寸）与
 * `missing-result`（没有可渲染结果）在编辑过程中是**可恢复的空输出**。
 * 把这些当基础设施错误会走 KaTeX 回退，宿主随后写入空容器，公式块就"消失"。
 */

export type RenderFailureKind = "empty-output" | "infrastructure";

export type RenderFailureInfo = Readonly<{
  kind: RenderFailureKind;
  code: string;
  message: string;
}>;

const emptyCodes = new Set(["invalid-page-info", "missing-result"]);
const emptyMessage = /renderer page info must expose finite positive point sizes|renderer reported zero pages/i;

export function classifyRenderFailure(error: unknown): RenderFailureInfo {
  const record = typeof error === "object" && error !== null ? error as { name?: unknown; code?: unknown; message?: unknown } : null;
  const message = typeof record?.message === "string" ? record.message : String(error ?? "");
  const code = typeof record?.code === "string" ? record.code : "";
  const name = typeof record?.name === "string" ? record.name : "";
  if ((name === "TypstCompileServiceError" && emptyCodes.has(code)) || emptyMessage.test(message)) {
    return { kind: "empty-output", code: code || "invalid-page-info", message };
  }
  return { kind: "infrastructure", code, message };
}

export function isEmptyRenderFailure(error: unknown): boolean {
  return classifyRenderFailure(error).kind === "empty-output";
}

/**
 * 宿主公式编辑面板正在编辑该节点时，渲染必须冻结：
 * 宿主把 `data-editing="true"` 放在最近的块（块公式是自身，行内公式是父块）。
 * 这个判断只读 DOM，不依赖编辑器生命周期回调，能在任意扫描/注册表路径复用。
 */
export function isEditingFormula(element: Element | null | undefined): boolean {
  if (element === null || element === undefined) return false;
  try {
    const block = element.tagName?.toUpperCase?.() === "DIV"
      ? element
      : element.closest?.('[data-editing="true"]');
    if (block === null || block === undefined) return false;
    return block.getAttribute?.("data-editing") === "true" ||
      (element.tagName?.toUpperCase?.() !== "DIV" && element.closest?.('[data-editing="true"]') !== null);
  } catch {
    return false;
  }
}
