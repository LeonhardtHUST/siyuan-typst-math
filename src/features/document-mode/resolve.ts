/** Shared by the editor and SiYuan's kernel runtime. Keep presentation and locale dependencies out. */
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
