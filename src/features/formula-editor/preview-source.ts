export type EditorTypstDraft = {
  readonly content: string;
  readonly raw: boolean;
  readonly offset: number;
};

/** The draft shows the persisted wrapper; the compiler must see only its body. */
export function resolveEditorTypstDraft(draft: string, dialect: "typst" | "katex"): EditorTypstDraft | null {
  // 草稿里 Shift+Enter 产生的尾部换行不应让 `\t{...}` 包装失效。
  const wrapped = draft.trimEnd();
  for (const [prefix, raw] of [["\\traw{", true], ["\\t{", false]] as const) {
    if (!wrapped.startsWith(prefix)) continue;
    return wrapped.endsWith("}") ? { content: wrapped.slice(prefix.length, -1), raw, offset: prefix.length } : null;
  }
  return dialect === "typst" ? { content: draft, raw: false, offset: 0 } : null;
}
