/**
 * 静态资产源解析（ADR-012，用户需求 #10）。
 *
 * 只决定**主线程取资产字节**的 base URL；Worker 脚本、协议里的 `assetBaseUrl`
 * 与同源校验完全不变。CDN 内容永远以 bundle 内 `scripts/assets-lock.json` 的
 * size+SHA-256 为唯一信任锚（校验在 worker-client），这里只做 URL 与版本钉住：
 *
 * - 默认 `direct`：原样使用站点部署前缀（`/plugins/<name>/` 或反向代理前缀）；
 * - `jsdelivr`：只允许 `https://cdn.jsdelivr.net/npm/siyuan-typst-math@<X.Y.Z>/`，
 *   版本必须严格等于运行中的插件版本（不接受 latest/范围/预发布版本）；
 * - 任何非法输入都返回失败原因，由调用方回退 direct，绝不猜测或跟随重定向。
 */

export type AssetSource = "direct" | "jsdelivr";

export type AssetFetchPlan =
  | Readonly<{ kind: "direct"; baseUrl: string }>
  | Readonly<{ kind: "jsdelivr"; baseUrl: string; fallbackBaseUrl: string }>;

export type AssetSourceRejection =
  | "invalid-source"
  | "invalid-package"
  | "invalid-version"
  | "invalid-direct-base";

export type AssetSourceResolution =
  | Readonly<{ ok: true; plan: AssetFetchPlan }>
  | Readonly<{ ok: false; reason: AssetSourceRejection; detail: string }>;

/** 固定 CDN 源；不提供自定义 origin，避免扩展信任面。 */
export const jsdelivrAssetOrigin = "https://cdn.jsdelivr.net";

/** 严格 X.Y.Z：预发布/构建元数据/范围版本一律不用于 CDN（会随发布漂移）。 */
const exactVersionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
/** npm 包名（本插件不使用 scope）；只允许 URL 安全字符。 */
const packageNamePattern = /^[A-Za-z0-9][A-Za-z0-9._-]*$/;
const unsafePathPattern = /[\\\x00-\x1f\x7f?#%]/;

/**
 * 校验站点部署前缀：站点相对路径或绝对 http(s) URL，必须以 `/` 结尾，
 * 不允许凭据、query、fragment、反斜杠、百分号编码与 `.`/`..` 段。
 */
export function canonicalDirectAssetBase(value: unknown): string | null {
  if (typeof value !== "string" || value.length === 0 || value.length > 512) return null;
  if (unsafePathPattern.test(value)) return null;
  // 先按原文拒绝点段：URL 解析会把 /a/../b 规范成 /b，规范化后就看不出穿越了。
  if (value.split("/").some((segment) => segment === "." || segment === "..")) return null;
  let url: URL;
  try {
    url = new URL(value, "https://asset.invalid");
  } catch {
    return null;
  }
  if (value.startsWith("/")) {
    if (value.startsWith("//")) return null;
    if (url.origin !== "https://asset.invalid") return null;
  } else if (url.protocol !== "https:" && url.protocol !== "http:") {
    return null;
  }
  if (url.username !== "" || url.password !== "" || url.search !== "" || url.hash !== "") return null;
  if (!url.pathname.endsWith("/") || url.pathname.includes("//")) return null;
  if (url.pathname.split("/").some((segment) => segment === "." || segment === "..")) return null;
  return value;
}

/** 只生成精确版本的 npm CDN base；调用方必须先保证版本合法。 */
export function jsdelivrPackageBase(packageName: string, version: string): string {
  return `${jsdelivrAssetOrigin}/npm/${packageName}@${version}/`;
}

/**
 * 解析设置值 → 实际 fetch 计划。`direct` 永远成功（只要 base 合法）；
 * `jsdelivr` 的非法版本/包名返回失败，由调用方回退 direct。
 */
export function resolveAssetFetchPlan(input: Readonly<{
  source: unknown;
  directBaseUrl: unknown;
  packageName: unknown;
  pluginVersion: unknown;
}>): AssetSourceResolution {
  const directBaseUrl = canonicalDirectAssetBase(input.directBaseUrl);
  if (directBaseUrl === null) {
    return { ok: false, reason: "invalid-direct-base", detail: "direct asset base must be a canonical URL or site-relative path ending in /" };
  }
  const source: AssetSource = input.source === "jsdelivr" ? "jsdelivr" : "direct";
  if (input.source !== undefined && input.source !== "direct" && input.source !== "jsdelivr") {
    return { ok: false, reason: "invalid-source", detail: `unknown asset source ${JSON.stringify(input.source)}` };
  }
  if (source === "direct") {
    return { ok: true, plan: { kind: "direct", baseUrl: directBaseUrl } };
  }
  if (typeof input.packageName !== "string" || !packageNamePattern.test(input.packageName)) {
    return { ok: false, reason: "invalid-package", detail: "npm package name is not canonical" };
  }
  if (typeof input.pluginVersion !== "string" || !exactVersionPattern.test(input.pluginVersion)) {
    return { ok: false, reason: "invalid-version", detail: "CDN requires an exact X.Y.Z plugin version" };
  }
  return {
    ok: true,
    plan: {
      kind: "jsdelivr",
      baseUrl: jsdelivrPackageBase(input.packageName, input.pluginVersion),
      fallbackBaseUrl: directBaseUrl,
    },
  };
}

export type AssetFetchFailureReason = "network-or-blocked" | "http-status" | "digest" | "invalid-url";

/** 仅在日志/UI 归类使用；回退判定本身是“任何异常”。 */
export function classifyAssetFetchFailure(error: unknown): AssetFetchFailureReason {
  const record = typeof error === "object" && error !== null ? error as { status?: unknown; message?: unknown } : null;
  if (typeof record?.status === "number") return "http-status";
  const message = typeof record?.message === "string" ? record.message : String(error ?? "");
  if (/integrity|digest|size mismatch|bytes do not match/i.test(message)) return "digest";
  if (/invalid url|must be absolute|canonical/i.test(message)) return "invalid-url";
  return "network-or-blocked";
}
