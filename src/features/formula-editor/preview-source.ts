export type EditorTypstDraft = {
  readonly content: string;
  readonly raw: boolean;
  readonly offset: number;
};

/** The draft shows the persisted wrapper; the compiler must see only its body. */
export function resolveEditorTypstDraft(draft: string, dialect: "typst" | "katex"): EditorTypstDraft | null {
  for (const [prefix, raw] of [["\\traw{", true], ["\\t{", false]] as const) {
    if (!draft.startsWith(prefix)) continue;
    return draft.endsWith("}") ? { content: draft.slice(prefix.length, -1), raw, offset: prefix.length } : null;
  }
  return dialect === "typst" ? { content: draft, raw: false, offset: 0 } : null;
}
