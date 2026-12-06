/**
 * E3-03 的资源**访问边界**：公式能引用哪些工作区路径。
 *
 * 背景（独立复核指出）：此前 `resolveResourcePath` 只挡住"逃出 `data/`"，
 * 但 `data/` 内部是**全部可读**的——包括 `data/.siyuan/`（内核配置与令牌）、`data/storage/`、
 * `data/plugins/`、`data/temp/` 等。公式只要写一个相对路径就能把内核内部文件读进编译器，
 * 这不符合最小权限。
 *
 * 边界（明确、可测）：
 *   - 允许：`assets/**`、各笔记本目录下的用户文件、根级普通文件；
 *   - 拒绝：内核内部目录（`.siyuan`、`storage`、`temp`、`plugins`、`widgets`、`snippets`、`public`、`emojis`、`templates`）——
 *     这些不是用户内容，公式没有理由读取；
 *   - 拒绝：任何 `..` 段（与路径解析层同口径，双保险）。
 *
 * 这是"least privilege"而不是"沙箱"：没有做每文档隔离，因为跨文档引用资源是合法用法。
 */

export type ResourcePolicyDecision =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: "kernel-internal" | "traversal" | "empty"; readonly detail: string };

/** 工作区根下不允许公式读取的目录（内核/系统用途）。 */
export const blockedTopLevelDirs: readonly string[] = [
  ".siyuan",
  "storage",
  "temp",
  "plugins",
  "widgets",
  "snippets",
  "public",
  "emojis",
  "templates",
  ".history",
];

/**
 * 判定一个**工作区相对路径**（已由 `resolveResourcePath` 处理掉远程/绝对/逃逸）是否可读。
 * `workspacePath` 是拼好 `data/` 前缀之后的内核路径（例如 `data/assets/x.png`）。
 */
export const decideResourceAccess = (workspacePath: string): ResourcePolicyDecision => {
  if (typeof workspacePath !== "string" || workspacePath.trim().length === 0) {
    return { ok: false, reason: "empty", detail: "路径为空" };
  }
  const normalized = workspacePath.replace(/\\/g, "/");
  const segments = normalized.split("/").filter((part) => part !== "" && part !== ".");
  if (segments.some((part) => part === "..")) {
    return { ok: false, reason: "traversal", detail: `路径包含 ..：${workspacePath}` };
  }
  if (segments[0] !== "data") {
    return { ok: false, reason: "kernel-internal", detail: `只能读取 data/ 下的内容：${workspacePath}` };
  }
  const top = (segments[1] ?? "").toLowerCase();
  if (blockedTopLevelDirs.includes(top)) {
    return {
      ok: false,
      reason: "kernel-internal",
      detail: `${top}/ 是内核内部目录，公式不能读取：${workspacePath}`,
    };
  }
  return { ok: true };
};
