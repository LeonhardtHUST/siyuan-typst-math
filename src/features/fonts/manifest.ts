/**
 * E3-05『许可提示与资源预算明确』的展示层：解析 `font-manifest.json` 并生成可读摘要。
 *
 * 数据来源必须可追溯：家族/体积/摘要来自真实字体文件，许可来自随包许可清单；
 * 匹配不到许可的字体**不猜**，而是列进 `missingLicense` 并在摘要里显式提示。
 */

export type FontManifestEntry = {
  readonly family: string;
  readonly file: string;
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly license: { readonly component: string; readonly license: string } | null;
};

export type FontManifest = {
  readonly count: number;
  readonly totalBytes: number;
  readonly missingLicense: readonly string[];
  readonly fonts: readonly FontManifestEntry[];
};

export const parseFontManifest = (json: string): FontManifest | null => {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return null;
  }
  if (typeof raw !== "object" || raw === null) return null;
  const source = raw as { fonts?: unknown; totalBytes?: unknown; missingLicense?: unknown };
  if (!Array.isArray(source.fonts)) return null;
  const fonts: FontManifestEntry[] = [];
  for (const entry of source.fonts) {
    if (typeof entry !== "object" || entry === null) continue;
    const item = entry as Record<string, unknown>;
    if (typeof item.family !== "string" || typeof item.file !== "string" || typeof item.sizeBytes !== "number") continue;
    const license = typeof item.license === "object" && item.license !== null
      ? {
          component: String((item.license as Record<string, unknown>).component ?? ""),
          license: String((item.license as Record<string, unknown>).license ?? ""),
        }
      : null;
    fonts.push({
      family: item.family,
      file: item.file,
      sizeBytes: item.sizeBytes,
      sha256: typeof item.sha256 === "string" ? item.sha256 : "",
      license,
    });
  }
  if (fonts.length === 0) return null;
  const totalBytes = typeof source.totalBytes === "number"
    ? source.totalBytes
    : fonts.reduce((sum, font) => sum + font.sizeBytes, 0);
  const missingLicense = Array.isArray(source.missingLicense)
    ? source.missingLicense.filter((name): name is string => typeof name === "string")
    : fonts.filter((font) => font.license === null).map((font) => font.file);
  return { count: fonts.length, totalBytes, missingLicense, fonts };
};

const formatMiB = (bytes: number): string => `${(bytes / 1048576).toFixed(1)} MiB`;

export type FontBudgetSummary = {
  readonly text: string;
  readonly exceeded: boolean;
  readonly missingLicense: readonly string[];
  readonly families: readonly string[];
};

/**
 * 生成设置面板里展示的摘要文本。
 * `limitBytes` 为 0 表示不设上限（此时不判超限，避免把"未配置"当成"零预算"）。
 */
export const formatFontBudgetSummary = (
  manifest: FontManifest,
  limitBytes: number,
): FontBudgetSummary => {
  const limit = Number.isFinite(limitBytes) && limitBytes > 0 ? limitBytes : 0;
  const exceeded = limit > 0 && manifest.totalBytes > limit;
  const families = [...new Set(manifest.fonts.map((font) => font.family))].sort();
  const lines: string[] = [
    `共 ${manifest.count} 个字体文件，合计 ${formatMiB(manifest.totalBytes)}${limit > 0 ? `（上限 ${formatMiB(limit)}）` : "（未设上限）"}`,
    `家族：${families.join("、")}`,
  ];
  const licenses = [...new Set(manifest.fonts.map((font) => font.license?.license ?? "未知"))].sort();
  lines.push(`许可：${licenses.join("；")}`);
  if (manifest.missingLicense.length > 0) {
    lines.push(`⚠ 以下字体未匹配到许可声明，请勿对外分发：${manifest.missingLicense.join("、")}`);
  }
  if (exceeded) {
    lines.push(`⚠ 已超出资源预算 ${formatMiB(manifest.totalBytes - limit)}；请移除不用的字体或调整上限`);
  }
  return { text: lines.join("\n"), exceeded, missingLicense: manifest.missingLicense, families };
};
