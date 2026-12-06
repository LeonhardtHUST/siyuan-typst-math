/**
 * E3-05 自定义字体（用户导入）的**规划层**：把"文件字节"变成可随 worker 初始化一起下发的资源清单。
 *
 * 为什么要这一层：worker 的字体是从 `InitializeMessage.assets`（role="font"）里取的字节，
 * 不是 URL——`preloadRemoteFonts` 接受的是 ArrayBuffer 列表。所以导入字体 = 生成一条带
 * `sizeBytes`/`sha256`/`payload(bytes)` 的清单项，再由主线程随初始化消息下发。
 *
 * 约束（对应验收「资源预算明确」）：
 *   - 单个字体与总量都有上限，超限**明确拒绝**并说明是哪一项；
 *   - 摘要由调用方提供（浏览器用 SubtleCrypto、Node 用 crypto），本层不假定运行环境；
 *   - 非法/空输入拒绝，不生成"半条"清单项。
 */

export type CustomFontInput = {
  /** 导入时的原始文件名，用于展示与去重。 */
  readonly fileName: string;
  readonly bytes: Uint8Array;
  /** 可选：字体家族（导入时用 cmap/name 解析得到时传进来）。 */
  readonly family?: string;
};

export type CustomFontAsset = {
  readonly virtualPath: string;
  readonly role: "font";
  readonly sizeBytes: number;
  readonly sha256: string;
  readonly fileName: string;
  readonly family: string | null;
  readonly payload: { readonly type: "bytes"; readonly bytes: ArrayBuffer };
};

export type CustomFontPlan =
  | { readonly ok: true; readonly assets: readonly CustomFontAsset[]; readonly totalBytes: number }
  | { readonly ok: false; readonly reason: "too-large-single" | "too-large-total" | "empty" | "duplicate" | "digest-failed"; readonly detail: string };

export type CustomFontLimits = {
  readonly maxSingleBytes: number;
  readonly maxTotalBytes: number;
};

export const defaultCustomFontLimits: CustomFontLimits = {
  maxSingleBytes: 16 * 1024 * 1024, // 单个字体 16 MiB：CJK 全量字体约 24 MiB，会被拒（应改用系统 CJK）
  maxTotalBytes: 32 * 1024 * 1024,
};

const usableName = (name: string): string => name.replace(/[\\/:*?"<>|]/g, "_").trim();

/**
 * 规划导入结果。`digest` 由调用方提供（异步），返回十六进制 SHA-256。
 * 任何一项超限/重复/空都会整体拒绝——不做"部分导入"，避免用户以为全都进来了。
 */
export const planCustomFontImport = async (
  inputs: readonly CustomFontInput[],
  digest: (bytes: Uint8Array) => Promise<string>,
  existing: readonly { readonly fileName: string; readonly sizeBytes: number }[] = [],
  limits: CustomFontLimits = defaultCustomFontLimits,
): Promise<CustomFontPlan> => {
  if (inputs.length === 0) return { ok: false, reason: "empty", detail: "没有选择任何字体文件" };
  const assets: CustomFontAsset[] = [];
  const seen = new Set(existing.map((entry) => entry.fileName));
  let totalBytes = existing.reduce((sum, entry) => sum + entry.sizeBytes, 0);

  for (const input of inputs) {
    const fileName = usableName(input.fileName ?? "");
    if (fileName.length === 0 || !/\.(ttf|otf)$/i.test(fileName)) {
      return { ok: false, reason: "empty", detail: `不支持的字体文件名：${input.fileName}` };
    }
    if (seen.has(fileName)) return { ok: false, reason: "duplicate", detail: `已经导入过：${fileName}` };
    const size = input.bytes?.byteLength ?? 0;
    if (size === 0) return { ok: false, reason: "empty", detail: `${fileName} 是空文件` };
    if (size > limits.maxSingleBytes) {
      return {
        ok: false,
        reason: "too-large-single",
        detail: `${fileName} 有 ${(size / 1048576).toFixed(1)} MiB，超过单个上限 ${(limits.maxSingleBytes / 1048576).toFixed(0)} MiB`,
      };
    }
    totalBytes += size;
    if (totalBytes > limits.maxTotalBytes) {
      return {
        ok: false,
        reason: "too-large-total",
        detail: `导入后总量 ${(totalBytes / 1048576).toFixed(1)} MiB 超过上限 ${(limits.maxTotalBytes / 1048576).toFixed(0)} MiB`,
      };
    }
    let sha256: string;
    try {
      sha256 = await digest(input.bytes);
    } catch (error) {
      return { ok: false, reason: "digest-failed", detail: `${fileName} 摘要计算失败：${error instanceof Error ? error.message : String(error)}` };
    }
    if (typeof sha256 !== "string" || sha256.length !== 64) {
      return { ok: false, reason: "digest-failed", detail: `${fileName} 摘要格式非法` };
    }
    seen.add(fileName);
    const copy = new Uint8Array(input.bytes);
    assets.push({
      // 虚拟路径放在 /project/custom-fonts/ 下：worker 只按字节注册字体，路径仅用于去重与日志。
      virtualPath: `/project/custom-fonts/${fileName}`,
      role: "font",
      sizeBytes: size,
      sha256,
      fileName,
      family: typeof input.family === "string" && input.family.trim().length > 0 ? input.family.trim() : null,
      payload: { type: "bytes", bytes: copy.buffer },
    });
  }
  return { ok: true, assets, totalBytes };
};
