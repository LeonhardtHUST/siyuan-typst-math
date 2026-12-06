/**
 * E3-06 独立 typst 代码块：**识别与取源**（规则层）。
 *
 * 真机实测的 DOM 形状（不是猜的）：
 *   - 容器：`div.code-block[data-type="NodeCodeBlock"][data-node-id]`
 *   - 语言：`.protyle-action__language` 的 `textContent`（如 `typst`）
 *   - 源码：`.hljs` 的 `textContent`（**不是** `data-content`——代码块没有这个属性）
 *
 * 只认语言标签为 typst 的块；其它语言一律不碰（"不迁移或取代现有数学节点"同样适用于代码块）。
 */

export const typstBlockLanguageTags: readonly string[] = ["typst", "typ"];

export type TypstBlockDetection =
  | { readonly ok: true; readonly nodeId: string; readonly source: string; readonly language: string }
  | {
      readonly ok: false;
      readonly reason: "not-code-block" | "not-typst-language" | "empty-source";
      readonly detail: string;
    };

type ElementLike = {
  readonly tagName?: string;
  getAttribute?: (name: string) => string | null;
  querySelector?: (selector: string) => unknown;
  textContent?: string | null;
};

const textOf = (node: unknown): string => {
  if (typeof node !== "object" || node === null) return "";
  const text = (node as { textContent?: unknown }).textContent;
  return typeof text === "string" ? text : "";
};

/** 判断并取出 typst 代码块的源码；任何一步不满足都返回明确原因。 */
export const detectTypstBlock = (element: ElementLike | null | undefined): TypstBlockDetection => {
  if (element === null || element === undefined) {
    return { ok: false, reason: "not-code-block", detail: "元素为空" };
  }
  const type = element.getAttribute?.("data-type") ?? "";
  if (type !== "NodeCodeBlock") {
    return { ok: false, reason: "not-code-block", detail: `data-type=${JSON.stringify(type)} 不是 NodeCodeBlock` };
  }
  const languageNode = element.querySelector?.(".protyle-action__language") ?? null;
  const language = textOf(languageNode).trim().toLowerCase();
  if (!typstBlockLanguageTags.includes(language)) {
    return { ok: false, reason: "not-typst-language", detail: `语言标签是 ${JSON.stringify(language)}，不是 typst` };
  }
  const sourceNode = element.querySelector?.(".hljs") ?? null;
  const source = textOf(sourceNode).replace(/\n+$/, (match) => (match.length > 0 ? "\n" : ""));
  if (source.trim().length === 0) {
    return { ok: false, reason: "empty-source", detail: "代码块内容为空" };
  }
  const nodeId = element.getAttribute?.("data-node-id") ?? "";
  return { ok: true, nodeId, source, language };
};
