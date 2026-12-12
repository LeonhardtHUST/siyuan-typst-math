/**
 * E2-06 导出核心：把影子 DOM 里的渲染结果变成**可外部打开的独立 SVG**。
 *
 * 三条验收要求在这里落地：
 *   - 「透明/背景」：默认透明；要求背景时插入最底层 `<rect>`，颜色由调用方给（主题色）。
 *   - 「倍率/分辨率」：`scale` 同时放大 `width`/`height`，`viewBox` 保持不变（矢量放大不失真）。
 *   - 「主题颜色正确」：渲染出的 SVG 用 CSS 变量（`--typst-math-fill` 等）着色，
 *     外部打开时没有这些变量 → 会变黑/消失。因此导出前必须把 `var(--x)` 解析成具体颜色。
 *
 * 安全：导出结果**不得**引用任何外部资源。带 `href`/`xlink:href`/`url(...)` 指向外部的元素
 * 直接拒绝（抛出），而不是"尽力清理"——静默清理会让用户以为导出的就是屏幕上看到的。
 */

export type ExportColorMap = Readonly<Record<string, string>>;

export type ExportSvgOptions = {
  /** 放大倍数，默认 1；只影响 width/height，不影响 viewBox。 */
  readonly scale?: number;
  /** 背景色；不传表示透明。 */
  readonly background?: string | null;
  /** CSS 变量 → 具体颜色（如 `{ "--b3-graph-doc-point": "#3b3b3b" }`）。 */
  readonly colorMap?: ExportColorMap;
};

export class ExportError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "ExportError";
    this.code = code;
  }
}

// The generated styles use a single color or var() at each level. Follow only
// the selected branch: an absent fallback variable is harmless if the first
// choice is defined. Bound chains supplied by a theme, including cycles.
function resolveColor(expression: string, colorMap: ExportColorMap): string {
  let color = expression;
  for (let i = 0; i < 16; i++) {
    const variable = /^var\(\s*(--[\w-]+)\s*(?:,([\s\S]*))?\)$/.exec(color);
    if (!variable) {
      if (/^(?:#[a-f\d]{3,8}|[a-z]+|(?:rgba?|hsla?|hwb|(?:ok)?l(?:ab|ch)|color)\([\w.,%/+\s-]+\))$/i.test(color)) return color;
      break;
    }
    color = colorMap[variable[1]]?.trim() || variable[2]?.trim() || "";
  }
  throw new ExportError("unresolved-variable", `无法解析 CSS 变量 ${expression}（导出后颜色会丢失）`);
}

/** Find the matching ')' of each outer var(), including nested color functions. */
export const resolveCssVariables = (value: string, colorMap: ExportColorMap): string => {
  const start = /\bvar\(\s*--/g;
  let cursor = 0, result = "";
  for (let match; (match = start.exec(value)) !== null;) {
    let end = start.lastIndex, depth = 1;
    while (end < value.length && depth > 0) {
      if (value[end] === "(") depth++;
      if (value[end] === ")") depth--;
      end++;
    }
    if (depth !== 0) throw new ExportError("unresolved-variable", "CSS 变量缺少右括号");
    result += value.slice(cursor, match.index) + resolveColor(value.slice(match.index, end), colorMap);
    cursor = start.lastIndex = end;
  }
  return result + value.slice(cursor);
};

const readLength = (value: string | null): number | null => {
  if (value === null) return null;
  const matched = /^\s*([0-9]*\.?[0-9]+)/.exec(value);
  if (matched === null) return null;
  const parsed = Number(matched[1]);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

/** 从 viewBox 取原始尺寸；没有 viewBox 时退回 width/height。 */
export const readIntrinsicSize = (
  viewBox: string | null,
  width: string | null,
  height: string | null,
): { readonly width: number; readonly height: number } => {
  if (typeof viewBox === "string") {
    const parts = viewBox.trim().split(/[\s,]+/).map(Number);
    if (parts.length === 4 && parts.every(Number.isFinite) && parts[2] > 0 && parts[3] > 0) {
      return { width: parts[2], height: parts[3] };
    }
  }
  const w = readLength(width);
  const h = readLength(height);
  if (w !== null && h !== null) return { width: w, height: h };
  throw new ExportError("missing-size", "SVG 缺少可用的 viewBox 或 width/height");
};

const externalRefPattern = /(?:href|src)\s*=\s*["'](?!#)[^"']+["']|url\(\s*["']?(?:https?:|\/\/|data:(?!image\/png;base64,))[^)]*\)/i;

/**
 * 生成独立 SVG 文本。
 * 输入是**已序列化**的 SVG（通常是 shadow root 里那个），这里负责：尺寸、背景、变量解析、外部引用检查。
 */
export const buildExportSvg = (serialized: string, options: ExportSvgOptions = {}): string => {
  if (typeof serialized !== "string" || serialized.trim().length === 0) {
    throw new ExportError("empty-input", "没有可导出的 SVG");
  }
  if (!/^\s*<svg[\s>]/i.test(serialized.trim())) {
    throw new ExportError("not-svg", "输入不是 <svg> 根元素");
  }
  const scale = options.scale ?? 1;
  if (!Number.isFinite(scale) || scale <= 0) {
    throw new ExportError("bad-scale", "倍率必须是正数");
  }
  if (externalRefPattern.test(serialized)) {
    throw new ExportError("external-reference", "导出内容引用了外部资源，已拒绝导出");
  }

  let svg = serialized.trim();
  const viewBoxMatch = /viewBox\s*=\s*["']([^"']+)["']/i.exec(svg);
  const widthMatch = /<svg[^>]*\swidth\s*=\s*["']([^"']+)["']/i.exec(svg);
  const heightMatch = /<svg[^>]*\sheight\s*=\s*["']([^"']+)["']/i.exec(svg);
  const size = readIntrinsicSize(viewBoxMatch?.[1] ?? null, widthMatch?.[1] ?? null, heightMatch?.[1] ?? null);

  const colorMap = options.colorMap ?? {};
  // 先解析整份文档里的 var(...)，避免外部打开时颜色丢失。
  svg = resolveCssVariables(svg, colorMap);

  // 尺寸：删掉已有 width/height，统一写成 "数值px"，避免 em/百分比在外部失效。
  svg = svg.replace(/(<svg[^>]*?)\swidth\s*=\s*["'][^"']*["']/i, "$1");
  svg = svg.replace(/(<svg[^>]*?)\sheight\s*=\s*["'][^"']*["']/i, "$1");
  const exportWidth = Number((size.width * scale).toFixed(3));
  const exportHeight = Number((size.height * scale).toFixed(3));
  svg = svg.replace(/<svg/i, `<svg width="${exportWidth}px" height="${exportHeight}px"`);

  // 命名空间：外部打开需要 xmlns（序列化结果通常已有，缺了就补）。
  if (!/\sxmlns\s*=/.test(svg.slice(0, 2000))) {
    svg = svg.replace(/<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  }

  if (typeof options.background === "string" && options.background.trim().length > 0) {
    const rect = `<rect x="0" y="0" width="100%" height="100%" fill="${options.background.trim()}"/>`;
    svg = svg.replace(/(<svg[^>]*>)/i, `$1${rect}`);
  }

  return svg;
};

/** 导出文件名：带公式摘要，避免同名覆盖。 */
export const exportFileName = (svg: string, extension: "svg" | "png" | "webp"): string => {
  let hash = 0;
  for (let index = 0; index < svg.length; index += 1) {
    hash = (hash * 31 + svg.charCodeAt(index)) % 0xffffffff;
  }
  return `typst-formula-${hash.toString(16).padStart(8, "0")}.${extension}`;
};

/**
 * 读取当前呈现层的覆盖色、插件配色和旧缓存使用的宿主变量。
 */
export const readThemeColors = (read: (name: string) => string | null): ExportColorMap => {
  const names = [
    "--glyph_fill", "--glyph_stroke", "--typst-math-fill", "--typst-math-stroke",
    "--b3-theme-on-background", "--b3-graph-doc-point", "--b3-border-color",
  ];
  const map: Record<string, string> = {};
  for (const name of names) {
    const value = read(name);
    if (typeof value === "string" && value.trim().length > 0) map[name] = value.trim();
  }
  return map;
};
