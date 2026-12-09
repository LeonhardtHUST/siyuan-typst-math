/**
 * E3-02 的双栏 diff 视图模型与渲染（DOM 通过注入提供，便于在无浏览器环境测试）。
 *
 * 设计取舍：
 *   - 行 = 一条公式（与 plan.ts 的粒度一致），左栏原文、右栏转换结果；
 *   - 只有 `converted` 行可勾选；`refused` / `unchanged` 行灰显并给出原因；
 *   - 含不可逆构造的行**默认不勾选**，并显式标注丢失了什么（这正是"逐项确认"的意义）；
 *   - 渲染只产出 DOM、不写回，选择状态由调用方读回。
 */

import { t } from "../../i18n/index.ts";

export type DiffRow = {
  readonly id: string;
  readonly status: "converted" | "refused" | "unchanged";
  readonly source: string;
  readonly target: string;
  /** 可勾选：只有 converted 行。 */
  readonly selectable: boolean;
  /** 默认勾选：可转换且没有不可逆提示。 */
  readonly defaultSelected: boolean;
  /** 状态徽标文案（已按当前语言本地化，UI 直接展示）。 */
  readonly badges: readonly string[];
  /** 不可逆说明或拒绝原因。 */
  readonly notes: readonly string[];
};

/** 渲染所需的最小 DOM 接口；真实 `document` 天然满足。 */
export type DiffDocumentLike = {
  createElement(tag: string): DiffElementLike;
};

export type DiffElementLike = {
  setAttribute(name: string, value: string): void;
  append(...children: DiffElementLike[]): void;
  addEventListener(type: string, listener: () => void): void;
  textContent?: string | null;
  checked?: boolean;
  children?: unknown;
};

export type DiffRenderOptions = {
  readonly document: DiffDocumentLike;
  /** 勾选变化回调（id, selected）。 */
  readonly onToggle?: (id: string, selected: boolean) => void;
};

export type DiffController = {
  readonly element: DiffElementLike;
  readonly rows: readonly DiffRow[];
  /** 当前被勾选的 id（按行顺序）。 */
  selectedIds: () => readonly string[];
};

/** 由转换计划生成 diff 行。 */
export const buildDiffRows = (plan: {
  readonly items: readonly {
    readonly id: string;
    readonly status: "converted" | "refused" | "unchanged";
    readonly source: string;
    readonly target: string;
    readonly reason: string | null;
    readonly notes: readonly { readonly id: string; readonly message: string }[];
  }[];
}): readonly DiffRow[] => plan.items.map((item) => {
  const selectable = item.status === "converted";
  const notes: string[] = [];
  if (item.status === "refused" && item.reason !== null) {
    notes.push(t("conversion.refusedNote", { reason: item.reason }));
  }
  for (const note of item.notes) {
    notes.push(note.message);
  }
  const badges: string[] = [];
  if (item.status === "converted") badges.push(t("conversion.badge.convertible"));
  else if (item.status === "refused") badges.push(t("conversion.badge.unsupported"));
  else badges.push(t("conversion.badge.unchanged"));
  if (item.notes.length > 0) badges.push(t("conversion.badge.lossy"));
  return {
    id: item.id,
    status: item.status,
    source: item.source,
    target: item.target,
    selectable,
    defaultSelected: selectable && item.notes.length === 0,
    badges,
    notes,
  };
});

const setText = (element: DiffElementLike, text: string): void => {
  element.textContent = text;
};

/** 渲染：一个两栏列表，每行左侧原文、右侧结果，可选行带复选框。 */
export const renderDiff = (
  rows: readonly DiffRow[],
  options: DiffRenderOptions,
): DiffController => {
  const doc = options.document;
  const root = doc.createElement("div");
  root.setAttribute("class", "typst-conversion-diff");

  const selection = new Map<string, boolean>();
  const checkboxes = new Map<string, DiffElementLike>();

  for (const row of rows) {
    const line = doc.createElement("div");
    line.setAttribute("class", `typst-conversion-diff__row typst-conversion-diff__row--${row.status}`);
    line.setAttribute("data-id", row.id);

    if (row.selectable) {
      const checkbox = doc.createElement("input");
      checkbox.setAttribute("type", "checkbox");
      checkbox.checked = row.defaultSelected;
      selection.set(row.id, row.defaultSelected);
      checkboxes.set(row.id, checkbox);
      checkbox.addEventListener("change", () => {
        const next = checkbox.checked === true;
        selection.set(row.id, next);
        options.onToggle?.(row.id, next);
      });
      line.append(checkbox);
    } else {
      selection.set(row.id, false);
    }

    const badges = doc.createElement("span");
    badges.setAttribute("class", "typst-conversion-diff__badges");
    setText(badges, row.badges.join(" · "));
    line.append(badges);

    const columns = doc.createElement("div");
    columns.setAttribute("class", "typst-conversion-diff__columns");
    const left = doc.createElement("pre");
    left.setAttribute("class", "typst-conversion-diff__source");
    setText(left, row.source);
    const right = doc.createElement("pre");
    right.setAttribute("class", "typst-conversion-diff__target");
    // 拒绝/无变化的右栏写清楚"不会替换"，避免用户以为右栏就是结果。
    setText(right, row.selectable ? row.target : t("conversion.keptAsIs"));
    columns.append(left, right);
    line.append(columns);

    for (const note of row.notes) {
      const noteElement = doc.createElement("p");
      noteElement.setAttribute("class", "typst-conversion-diff__note");
      setText(noteElement, note);
      line.append(noteElement);
    }

    root.append(line);
  }

  return {
    element: root,
    rows,
    selectedIds: () => rows.filter((row) => selection.get(row.id) === true).map((row) => row.id),
  };
};
