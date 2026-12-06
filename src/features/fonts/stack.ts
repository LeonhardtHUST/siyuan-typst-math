/**
 * E3-05 的字体栈与字符覆盖判定层（纯逻辑，便于单测）。
 *
 * 验收要求对应：
 *   - 「数学字体与 CJK/拉丁混排」→ `buildFontStack` 按用途（数学/正文）给出有序字体栈；
 *   - 「酉/阈」这类 CJK 与符号混排 → `classifyChar` 判定字符类别，交给 `coversChar` 逐个查覆盖；
 *   - 「缺字提示」→ `findMissingGlyphs` 返回缺失字符与其所在文本位置（1 基码点列）；
 *   - 「切字体/导入/移除触发依赖失效」→ `fontStackFingerprint` 只对字体栈 + 字体内摘要取指纹；
 *   - 「许可提示和资源预算明确」→ `describeFontBudget` 给出总字节数/数量与许可标签，超预算时明确超限。
 *
 * 这一层不读文件、不碰 wasm：字体是否真的含某个字形由调用方（字体解析器）回答。
 */

export type FontRole = "math" | "text";

export type FontFace = {
  /** 家族名（与 Typst 里写的名字一致）。 */
  readonly family: string;
  /** 内容摘要（字体文件 SHA-256 或等价标识）。 */
  readonly digest: string;
  /** 字节数，用于资源预算。 */
  readonly sizeBytes: number;
  /** 许可标识（如 `OFL-1.1`）；缺失时预算报告里明确标注。 */
  readonly license?: string;
  /** 该字体实际覆盖的码点（调用方用字体解析器得出）。 */
  readonly codepoints?: ReadonlySet<number>;
};

export type FontStack = {
  readonly role: FontRole;
  /** 有序家族名；Typst 里按顺序回退。 */
  readonly families: readonly string[];
};

/** CJK 统一表意文字主要区间（含扩展 A 与兼容区）。 */
const cjkRanges: readonly (readonly [number, number])[] = [
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xf900, 0xfaff],
  [0x3000, 0x303f],
  [0xff00, 0xffef],
];

const isCjk = (codePoint: number): boolean =>
  cjkRanges.some(([from, to]) => codePoint >= from && codePoint <= to);

/** 粗分类：够用来决定"哪个字体负责"，不追求 Unicode 全量精确。 */
export const classifyChar = (char: string): "latin" | "cjk" | "symbol" | "space" | "other" => {
  const codePoint = char.codePointAt(0);
  if (codePoint === undefined) return "other";
  if (/\s/.test(char)) return "space";
  if (isCjk(codePoint)) return "cjk";
  // ASCII 可见字符与拉丁扩展
  if ((codePoint >= 0x20 && codePoint <= 0x7e) || (codePoint >= 0xa0 && codePoint <= 0x24f)) {
    // 数学里常用的 ASCII 符号单独归类，便于"数学字体负责"的判断
    if (/[+\-*/=<>()[\]{}|^_&%$#~,.;:!?']/.test(char)) return "symbol";
    return "latin";
  }
  return "symbol";
};

/**
 * 构建字体栈：数学字体在前，CJK 字体兜底；顺序即回退顺序。
 * `fallback` 里已经有同名项时去重但保持首次出现的位置。
 */
export const buildFontStack = (role: FontRole, primary: readonly string[], fallback: readonly string[]): FontStack => {
  const families: string[] = [];
  const seen = new Set<string>();
  for (const family of [...primary, ...fallback]) {
    const name = typeof family === "string" ? family.trim() : "";
    if (name.length === 0 || seen.has(name)) continue;
    seen.add(name);
    families.push(name);
  }
  return { role, families };
};

/** 字体是否覆盖该字符；没给 codepoints 时视为"未知"，按 false 处理并让调用方决定策略。 */
export const coversChar = (face: FontFace, char: string): boolean => {
  const codePoint = char.codePointAt(0);
  if (codePoint === undefined) return false;
  if (face.codepoints === undefined) return false;
  return face.codepoints.has(codePoint);
};

export type MissingGlyph = {
  readonly char: string;
  readonly codePoint: number;
  /** 1 基的行号与**码点列**（与诊断口径一致）。 */
  readonly line: number;
  readonly column: number;
};

/**
 * 找出字体栈里没有任何字体覆盖的字符。
 * 只报**非空白**字符：空白缺字没有意义，报出来只会制造噪声。
 */
export const findMissingGlyphs = (
  text: string,
  faces: readonly FontFace[],
): readonly MissingGlyph[] => {
  if (typeof text !== "string" || text.length === 0) return [];
  const missing: MissingGlyph[] = [];
  const seen = new Set<number>();
  let line = 1;
  let column = 0;
  for (const char of Array.from(text)) {
    if (char === "\n") {
      line += 1;
      column = 0;
      continue;
    }
    column += 1;
    const kind = classifyChar(char);
    const codePoint = char.codePointAt(0);
    if (kind === "space" || codePoint === undefined) continue;
    if (seen.has(codePoint)) continue;
    const covered = faces.some((face) => coversChar(face, char));
    if (covered) continue;
    seen.add(codePoint);
    missing.push({ char, codePoint, line, column });
  }
  return missing;
};

/** 字体栈指纹：只含角色 + 有序家族 + 每个家族的字体摘要（切字体/导入/移除都会变）。 */
export const fontStackFingerprint = (stack: FontStack, faces: readonly FontFace[]): string => {
  const byFamily = new Map(faces.map((face) => [face.family, face]));
  const parts = stack.families.map((family) => {
    const face = byFamily.get(family);
    return `${family}:${face?.digest ?? "missing"}`;
  });
  return `${stack.role}|${parts.join("|")}`;
};

export type FontBudget = {
  readonly count: number;
  readonly totalBytes: number;
  readonly limitBytes: number;
  readonly exceeded: boolean;
  /** 未声明许可的家族（验收要求"许可提示明确"）。 */
  readonly missingLicense: readonly string[];
};

/** 资源预算与许可提示：超限要明确 false 而不是截断；缺许可要把家族名列出来。 */
export const describeFontBudget = (
  faces: readonly FontFace[],
  limitBytes: number,
): FontBudget => {
  const limit = Number.isFinite(limitBytes) && limitBytes > 0 ? limitBytes : 0;
  const totalBytes = faces.reduce((sum, face) => sum + (Number.isFinite(face.sizeBytes) ? face.sizeBytes : 0), 0);
  const missingLicense = faces
    .filter((face) => typeof face.license !== "string" || face.license.trim().length === 0)
    .map((face) => face.family);
  return {
    count: faces.length,
    totalBytes,
    limitBytes: limit,
    exceeded: limit > 0 && totalBytes > limit,
    missingLicense,
  };
};
