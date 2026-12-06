/**
 * E2-05 参数化片段：**声明式**生成文本 + 占位符，不执行任何脚本。
 *
 * 安全约束（总计划：「必需，声明式片段，不执行任意脚本」/「禁止 eval/任意 window 脚本」）：
 * 展开逻辑全部是普通函数与字符串拼接：**不做任何动态求值，也不访问全局对象**。
 * 有一条测试直接扫描本文件源码来守住这条。
 *
 * 其他验收点：
 *   - `mat(3,3)`、`casesn(3)`、对齐式/向量 → `expandSnippet`
 *   - Tab/Shift-Tab 占位符 → `jumpPlaceholder`（环绕）
 *   - 嵌套撤销 → `createSnippetSession`（逐步 undo，回到插入前）
 *   - 快捷键冲突 → `findShortcutConflicts`
 */

export type SnippetDialect = "katex" | "typst";

export type Placeholder = {
  /** 在展开文本中的起止（不含）。 */
  readonly from: number;
  readonly to: number;
  /** 占位符初值（通常是 `#1` 之类，便于识别）。 */
  readonly label: string;
};

export type SnippetExpansion = {
  readonly text: string;
  readonly placeholders: readonly Placeholder[];
};

export type SnippetParams = {
  /** mat(rows, cols) / casesn(n) 的行列或分支数。 */
  readonly rows?: number;
  readonly cols?: number;
  readonly count?: number;
};

const clampCount = (value: number | undefined, fallback: number, max: number): number => {
  if (!Number.isSafeInteger(value) || (value ?? 0) <= 0) return fallback;
  return Math.min(Math.max(1, value as number), max);
};

/** matrix：Typst 用 `mat(a, b; c, d)`，KaTeX 用 `\\begin{pmatrix}` 行。 */
const matrixSnippet = (rows: number, cols: number, dialect: SnippetDialect): SnippetExpansion => {
  const cells: string[] = [];
  for (let row = 0; row < rows; row += 1) {
    for (let col = 0; col < cols; col += 1) {
      cells.push(`#{${row + 1}${col + 1}}`);
    }
  }
  if (dialect === "typst") {
    const rowsText: string[] = [];
    for (let row = 0; row < rows; row += 1) {
      rowsText.push(cells.slice(row * cols, (row + 1) * cols).join(", "));
    }
    return replaceHashesWithPlaceholders(`mat(${rowsText.join("; ")})`);
  }
  const body: string[] = [];
  for (let row = 0; row < rows; row += 1) {
    body.push(cells.slice(row * cols, (row + 1) * cols).join(" & "));
  }
  return replaceHashesWithPlaceholders(`\\begin{pmatrix} ${body.join(" \\\\ ")} \\end{pmatrix}`);
};

/** 把 `#{11}` 这类楔子换成真正的占位符区间（去掉楔子字符本身）。 */
const replaceHashesWithPlaceholders = (raw: string): SnippetExpansion => {
  let text = "";
  const placeholders: Placeholder[] = [];
  let index = 0;
  while (index < raw.length) {
    if (raw[index] === "#" && raw[index + 1] === "{") {
      const end = raw.indexOf("}", index + 2);
      if (end !== -1) {
        const label = raw.slice(index + 2, end);
        const at = text.length;
        const placeholderText = label;
        text += placeholderText;
        placeholders.push({ from: at, to: text.length, label: `#${label}` });
        index = end + 1;
        continue;
      }
    }
    text += raw[index];
    index += 1;
  }
  return { text, placeholders };
};

const casesSnippet = (count: number, dialect: SnippetDialect): SnippetExpansion => {
  const rows: string[] = [];
  for (let index = 0; index < count; index += 1) {
    // Math identifiers such as v1 are not defined variables in Typst.
    // Render distinct valid math seeds; each seed stays one selected field.
    rows.push(dialect === "typst"
      ? `#{v_(${index + 1})} & #{c_(${index + 1})}`
      : `#{v${index + 1}} & #{c${index + 1}}`);
  }
  if (dialect === "typst") {
    return replaceHashesWithPlaceholders(`cases(${rows.join(", ")})`);
  }
  return replaceHashesWithPlaceholders(`\\begin{cases} ${rows.join(" \\\\ ")} \\end{cases}`);
};

const alignedSnippet = (dialect: SnippetDialect): SnippetExpansion => {
  if (dialect === "typst") {
    // Typst 里对齐靠 & 在数学块内生效：给出两行等号对齐的最小片段。
    return replaceHashesWithPlaceholders("mat(#{a} & = #{b}; #{c} & = #{d})");
  }
  return replaceHashesWithPlaceholders("\\begin{aligned} #{a} &= #{b} \\\\ #{c} &= #{d} \\end{aligned}");
};

const vectorSnippet = (dialect: SnippetDialect): SnippetExpansion => {
  if (dialect === "typst") {
    return replaceHashesWithPlaceholders("vec(#{x}, #{y}, #{z})");
  }
  return replaceHashesWithPlaceholders("\\begin{pmatrix} #{x} \\\\ #{y} \\\\ #{z} \\end{pmatrix}");
};

export type SnippetId = "mat" | "casesn" | "aligned" | "vector";

export const snippetIds: readonly SnippetId[] = ["mat", "casesn", "aligned", "vector"];

/**
 * 展开片段。参数非法时回落到默认值（不抛错），保证"点一下就有东西"。
 * 上限只用于防止 UI 误传巨大数字造成卡顿。
 */
export const expandSnippet = (
  id: SnippetId,
  dialect: SnippetDialect,
  params: SnippetParams = {},
): SnippetExpansion => {
  switch (id) {
    case "mat": {
      const rows = clampCount(params.rows, 2, 20);
      const cols = clampCount(params.cols, 2, 20);
      return matrixSnippet(rows, cols, dialect);
    }
    case "casesn":
      return casesSnippet(clampCount(params.count, 2, 20), dialect);
    case "aligned":
      return alignedSnippet(dialect);
    case "vector":
      return vectorSnippet(dialect);
    default:
      return { text: "", placeholders: [] };
  }
};

/** Tab/Shift-Tab 在占位符之间环绕移动；没有占位符时返回 -1。 */
export const jumpPlaceholder = (index: number, direction: 1 | -1, total: number): number => {
  if (total <= 0) return -1;
  const next = (index + direction) % total;
  return next < 0 ? next + total : next;
};

export type SnippetSession = {
  readonly source: string;
  readonly expansion: SnippetExpansion;
  readonly activeIndex: number;
  /** 撤销栈：插入前文本与每次移动后的焦点位置。 */
  readonly history: readonly { readonly source: string; readonly activeIndex: number }[];
};

export const createSnippetSession = (source: string, expansion: SnippetExpansion): SnippetSession => ({
  source,
  expansion,
  activeIndex: expansion.placeholders.length > 0 ? 0 : -1,
  // 只记"插入前的状态"：撤销到这里即回到插入前（activeIndex = -1）。
  history: [{ source, activeIndex: -1 }],
});

/** 移动焦点；把**移动前**的状态压栈，撤销时逐级回退。 */
export const advanceSnippetSession = (session: SnippetSession, direction: 1 | -1): SnippetSession => {
  const nextIndex = jumpPlaceholder(session.activeIndex, direction, session.expansion.placeholders.length);
  if (nextIndex === session.activeIndex) return session;
  return {
    ...session,
    activeIndex: nextIndex,
    history: [...session.history, { source: session.source, activeIndex: session.activeIndex }],
  };
};

/** 逐级撤销：先回到上一个焦点，最后一步回到插入前。 */
export const undoSnippetSession = (session: SnippetSession): SnippetSession => {
  if (session.history.length === 0) return session;
  const history = session.history.slice(0, -1);
  const previous = session.history[session.history.length - 1];
  return { ...session, source: previous.source, activeIndex: previous.activeIndex, history };
};

export type ShortcutBinding = {
  readonly keys: string;
  readonly snippetId: SnippetId;
};

export type ShortcutConflict = {
  readonly keys: string;
  readonly snippetIds: readonly SnippetId[];
};

/** 找出重复绑定的快捷键（同一个 keys 绑了多个片段）。 */
export const findShortcutConflicts = (
  bindings: readonly ShortcutBinding[],
): readonly ShortcutConflict[] => {
  const byKeys = new Map<string, SnippetId[]>();
  for (const binding of bindings) {
    const normalized = binding.keys.trim().toLowerCase();
    const list = byKeys.get(normalized) ?? [];
    list.push(binding.snippetId);
    byKeys.set(normalized, list);
  }
  const conflicts: ShortcutConflict[] = [];
  for (const [keys, snippetIds] of byKeys) {
    if (snippetIds.length > 1) {
      conflicts.push({ keys, snippetIds: [...new Set(snippetIds)] });
    }
  }
  return conflicts;
};

/** 冲突时的处理策略：保留首个绑定，其余冲突项被丢弃（返回最终生效的绑定）。 */
export const resolveShortcuts = (
  bindings: readonly ShortcutBinding[],
): { readonly effective: readonly ShortcutBinding[]; readonly conflicts: readonly ShortcutConflict[] } => {
  const seen = new Set<string>();
  const effective: ShortcutBinding[] = [];
  for (const binding of bindings) {
    const normalized = binding.keys.trim().toLowerCase();
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    effective.push(binding);
  }
  return { effective, conflicts: findShortcutConflicts(bindings) };
};
