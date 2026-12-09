/**
 * 行内公式左右 margin 的纯逻辑。
 *
 * 本模块不读设置、不碰 DOM、不产出样式字符串：设置解析（含警告）在
 * `settings/editor-settings.ts`，调用方把 `EditorSettings` 或本模块的归一结果传进来，
 * 先拿到 0–64px 的归一值，再拿到"这一侧要不要加 margin"的布尔计划，最后才落成样式。
 *
 * 边界约定：
 * - 未启用（默认）时两侧都不应用，即使存了数值——默认关闭等于零行为变化；
 * - 宽度单位是 px，只接受 0–64 的整数：越界夹取、小数截断、非数值回落 0；
 * - 0 值等于"不加"，调用方不需要再判一次 0px；
 * - `adjacent` 只在该侧紧贴文本时应用（行首/行尾没有相邻文本就不加，避免行内公式与
 *   段落边缘之间凭空多出一段间距）；`always` 不看相邻文本，该侧有值就应用；
 * - 两侧独立判断：左侧没有文本不影响右侧的应用。
 */

export type InlineMarginMode = "adjacent" | "always";

/** 全角标点按“哪一侧有视觉留白”分类；留白侧朝向公式时视为邻接空白。 */
export const fullwidthPunctuationBlankSides = Object.freeze({
  /** 墨迹靠左、右侧留白；作为公式左侧邻接标点时，公式左侧视为邻接空白。 */
  right: "，。、；：！？）》」』】〕〗〙〛",
  /** 墨迹靠右、左侧留白；作为公式右侧邻接标点时，公式右侧视为邻接空白。 */
  left: "（《「『【〔〖〘〚",
});

/** 返回标点的视觉留白侧；普通字符返回 null。 */
export function fullwidthPunctuationBlankSide(char: string): "left" | "right" | null {
  if (char.length !== 1) return null;
  if (fullwidthPunctuationBlankSides.right.includes(char)) return "right";
  if (fullwidthPunctuationBlankSides.left.includes(char)) return "left";
  return null;
}

/**
 * 标点处于公式某侧时，是否形成“该侧邻接空白”。
 * formulaSide=left 表示标点在公式左侧，需要标点右侧留白；
 * formulaSide=right 表示标点在公式右侧，需要标点左侧留白。
 */
export function punctuationAdjacentToFormulaBlank(char: string, formulaSide: "left" | "right"): boolean {
  const blank = fullwidthPunctuationBlankSide(char);
  return blank !== null && (formulaSide === "left" ? blank === "right" : blank === "left");
}

/** 归一后的行内公式 margin：`left/right` 已保证是 0–64 的整数。 */
export type InlineMarginSettings = Readonly<{
  enabled: boolean;
  /** 左侧 margin（px，0–64）。 */
  left: number;
  /** 右侧 margin（px，0–64）。 */
  right: number;
  mode: InlineMarginMode;
}>;

export const minInlineMarginPx = 0;
export const maxInlineMarginPx = 64;

export const defaultInlineMarginSettings: InlineMarginSettings = Object.freeze({
  enabled: false,
  left: 0,
  right: 0,
  mode: "adjacent",
});

/**
 * 宽松输入：既接受 `settings/editor-settings.ts` 的 `inlineMargin*` 字段，也接受本模块
 * 的归一结果（`enabled/left/right/mode`）。两者同时出现时以设置字段为准。
 * 这样 `resolveInlineMarginPlan(normalizeInlineMarginSettings(raw), ...)` 不会静默
 * 退化成"关闭"。
 */
export type InlineMarginSettingsSource = Readonly<{
  inlineMarginEnabled?: unknown;
  inlineMarginLeft?: unknown;
  inlineMarginRight?: unknown;
  inlineMarginMode?: unknown;
  enabled?: unknown;
  left?: unknown;
  right?: unknown;
  mode?: unknown;
}>;

/** 行内公式两侧是否紧贴文本；调用方按 DOM 里的真实相邻节点计算。 */
export type InlineMarginAdjacency = Readonly<{
  leftText: boolean;
  rightText: boolean;
}>;

export type InlineMarginPlan = Readonly<{
  applyLeft: boolean;
  applyRight: boolean;
}>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** 设置字段优先；缺失（undefined）时才看归一字段，两个来源不会互相覆盖。 */
const readSource = (record: Record<string, unknown>, settingsKey: string, normalizedKey: string): unknown => {
  const value = record[settingsKey];
  return value === undefined ? record[normalizedKey] : value;
};

/** 非数值回落到 0；小数截断；越界夹取。绝不返回 NaN/Infinity。 */
const readMarginPx = (value: unknown): number => {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return minInlineMarginPx;
  }
  const rounded = Math.trunc(value);
  return Math.min(maxInlineMarginPx, Math.max(minInlineMarginPx, rounded));
};

/**
 * 把设置里的原始字段归一成可安全消费的 margin。
 *
 * 纯函数：非法类型回落 0/adjacent，不警告（逐一 warn 由设置解析负责），
 * 因此可以在渲染热路径上对每个公式调用。
 */
export function normalizeInlineMarginSettings(
  raw: InlineMarginSettingsSource | null | undefined,
): InlineMarginSettings {
  const record = isRecord(raw) ? raw : null;
  if (record === null) {
    return defaultInlineMarginSettings;
  }
  return {
    enabled: readSource(record, "inlineMarginEnabled", "enabled") === true,
    left: readMarginPx(readSource(record, "inlineMarginLeft", "left")),
    right: readMarginPx(readSource(record, "inlineMarginRight", "right")),
    mode: readSource(record, "inlineMarginMode", "mode") === "always" ? "always" : "adjacent",
  };
}

/**
 * 决定一次行内渲染要不要在左/右加 margin。
 *
 * - 关闭 → 两侧都不加；
 * - 该侧值为 0 → 不加；
 * - adjacent → 只在该侧紧贴文本时加（左右独立判断，只有布尔 `true` 算"有文本"）；
 * - always → 不看相邻文本，该侧有值就加。
 */
export function resolveInlineMarginPlan(
  settings: InlineMarginSettingsSource | null | undefined,
  context?: Partial<InlineMarginAdjacency> | null,
): InlineMarginPlan {
  const margin = normalizeInlineMarginSettings(settings);
  if (!margin.enabled) {
    return { applyLeft: false, applyRight: false };
  }
  const adjacentOnly = margin.mode !== "always";
  const applies = (value: number, hasNeighborText: boolean): boolean =>
    value > minInlineMarginPx && (!adjacentOnly || hasNeighborText);
  return {
    applyLeft: applies(margin.left, context?.leftText === true),
    applyRight: applies(margin.right, context?.rightText === true),
  };
}
