/**
 * E2-01 的文档级三态（跟随全局 / 强制 Typst / 强制 KaTeX）纯逻辑层。
 *
 * 存储契约（与既有实现一致，不能改）：
 *   - 强制 Typst：文档属性 `custom-typstmath=1`
 *   - 强制 KaTeX：文档属性 `custom-katexmath=1`
 *   - 跟随全局：两个属性都不写
 *
 * 三条硬规则：
 *   1. **互斥**：切换档位时先清对立属性再写目标属性；两者同时存在属异常状态，必须能被识别。
 *   2. **幂等**：目标与当前相同则返回空更新，不产生多余写操作。
 *   3. **只动这两个属性**：不碰其它属性、不碰正文，写回由调用方用宿主事务完成。
 */

import { t } from "../../i18n/index.ts";

export type DocumentMode = "follow" | "typst" | "katex";

export const documentModeAttributes: Readonly<Record<Exclude<DocumentMode, "follow">, string>> = {
  typst: "custom-typstmath",
  katex: "custom-katexmath",
};

export type DocumentModeState = {
  readonly mode: DocumentMode;
  /** 两个互斥属性同时为真时为 true；此时 mode 取 "katex"（与运行时优先级一致）但仍须提示。 */
  readonly conflict: boolean;
};

export type DocumentModeUpdate = {
  /** 需要写入为 "1" 的属性（最多一个）。 */
  readonly set: readonly string[];
  /** 需要移除的属性（最多一个）。 */
  readonly remove: readonly string[];
};

/**
 * 属性取值是否表示"开启"。
 *
 * 历史真值 `1` / `true` / `yes` / `on` 均开启；缺失、空串及
 * `0` / `false` / `no` / `off` / `disabled` 关闭。
 * **这是运行时与 UI 共用的唯一判定**（index.ts 的文档级判定也调它），避免两处口径漂移。
 */
export const isAttributeEnabled = (value: string | null | undefined): boolean => {
  if (value === null || value === undefined) return false;
  const normalized = value.trim().toLowerCase();
  if (normalized === "") return false;
  return !["0", "false", "no", "off", "disabled"].includes(normalized);
};

/** 从文档属性读出三态；同时存在两个属性时报告冲突。 */
export const readDocumentMode = (
  attributes: Readonly<Record<string, string | null | undefined>>,
): DocumentModeState => {
  const typst = isAttributeEnabled(attributes[documentModeAttributes.typst]);
  const katex = isAttributeEnabled(attributes[documentModeAttributes.katex]);
  // 与运行时保持一致：**先判 katex**，两个属性并存时 KaTeX 赢（R4_GLOBAL_RENDER_CONTRACT 的读取顺序）。
  if (typst && katex) return { mode: "katex", conflict: true };
  if (typst) return { mode: "typst", conflict: false };
  if (katex) return { mode: "katex", conflict: false };
  return { mode: "follow", conflict: false };
};

/**
 * 计算把文档从 `current` 切到 `target` 所需的最小更新。
 * 幂等：相同则返回空操作。
 */
export const planDocumentModeUpdate = (
  current: DocumentModeState,
  target: DocumentMode,
): DocumentModeUpdate => {
  if (target !== "follow" && target !== "typst" && target !== "katex") {
    throw new TypeError(`unknown document mode: ${String(target)}`);
  }
  const wanted = target === "follow" ? null : documentModeAttributes[target];
  if (current.mode === target && !current.conflict) {
    return { set: [], remove: [] };
  }
  // 先把两个互斥属性都移除（含冲突态），再按需要写入目标属性。
  const remove = [
    documentModeAttributes.typst,
    documentModeAttributes.katex,
  ].filter((name) => name !== wanted);
  return {
    set: wanted === null ? [] : [wanted],
    remove: remove.filter((name) => {
      // 只有当前确实存在的属性才需要出现在 remove 里，便于调用方逐项确认。
      if (name === documentModeAttributes.typst) {
        return current.mode === "typst" || current.conflict;
      }
      return current.mode === "katex" || current.conflict;
    }),
  };
};

/** 菜单项（三态互斥勾选）；`checked` 供宿主菜单渲染。 */
export const documentModeMenuItems = (
  current: DocumentModeState,
): readonly { readonly id: DocumentMode; readonly label: string; readonly checked: boolean }[] => [
  { id: "follow", label: t("menu.documentMode.follow"), checked: current.mode === "follow" && !current.conflict },
  { id: "typst", label: t("menu.documentMode.typst"), checked: current.mode === "typst" && !current.conflict },
  { id: "katex", label: t("menu.documentMode.katex"), checked: current.mode === "katex" && !current.conflict },
];

/** 冲突时给用户的一句话说明（不能静默按 Typst 处理）。 */
export const describeDocumentMode = (state: DocumentModeState): string => {
  if (state.conflict) {
    return t("menu.documentMode.conflict");
  }
  if (state.mode === "typst") return t("menu.documentMode.active.typst");
  if (state.mode === "katex") return t("menu.documentMode.active.katex");
  return t("menu.documentMode.follow");
};

/**
 * 单公式覆盖（ADR-single-formula-override 方案 B）：写在**公式块自身**的属性上。
 *
 * 真机验证：块属性会被宿主镜像到 `DIV[data-type="NodeMathBlock"]` 元素上，
 * 因此渲染路径可以直接读元素属性，不需要额外 IO。
 *
 * 优先级：块级覆盖 > 文档属性 > 旧头标记 > 全局档位。
 */
export type BlockOverride = "typst" | "katex" | null;

export const readBlockOverride = (
  attributes: Readonly<Record<string, string | null | undefined>>,
): { readonly override: BlockOverride; readonly conflict: boolean } => {
  const typst = isAttributeEnabled(attributes[documentModeAttributes.typst]);
  const katex = isAttributeEnabled(attributes[documentModeAttributes.katex]);
  // 与文档级一致：并存时 KaTeX 优先（保持仓库既有读取顺序）。
  if (katex) return { override: "katex", conflict: typst };
  if (typst) return { override: "typst", conflict: false };
  return { override: null, conflict: false };
};

/** 把块的覆盖设成 target（"follow" 表示清除覆盖）；与文档级一样保持互斥、幂等。 */
export const planBlockOverrideUpdate = (
  current: { readonly override: BlockOverride; readonly conflict: boolean },
  target: "follow" | "typst" | "katex",
): DocumentModeUpdate => {
  const wanted = target === "follow" ? null : documentModeAttributes[target];
  const alreadyApplied = target === "follow" ? current.override === null : current.override === target;
  if (alreadyApplied && !current.conflict) {
    return { set: [], remove: [] };
  }
  const remove = [documentModeAttributes.typst, documentModeAttributes.katex]
    .filter((name) => name !== wanted)
    .filter((name) => name === documentModeAttributes.typst
      ? current.override === "typst" || current.conflict
      : current.override === "katex" || current.conflict);
  return { set: wanted === null ? [] : [wanted], remove };
};

/** 块级菜单项（互斥勾选）；标签与文档级同构，避免两套措辞。 */
export const blockOverrideMenuItems = (
  current: { readonly override: BlockOverride; readonly conflict: boolean },
): readonly { readonly id: "follow" | "typst" | "katex"; readonly label: string; readonly checked: boolean }[] => [
  { id: "follow", label: t("menu.documentMode.block.follow"), checked: current.override === null && !current.conflict },
  { id: "typst", label: t("menu.documentMode.block.typst"), checked: current.override === "typst" && !current.conflict },
  { id: "katex", label: t("menu.documentMode.block.katex"), checked: current.override === "katex" && !current.conflict },
];
