import assetLock from "../../scripts/assets-lock.json" with { type: "json" };
import pluginManifest from "../../plugin.json" with { type: "json" };
import type { EngineIdentity } from "./worker-protocol.ts";

export type RuntimeAsset = Readonly<{ path: string; size: number; sha256: string }>;

export const runtimeSdkVersion = "0.6.1-rc3" as const;
export const runtimePluginName = pluginManifest.name;
export const runtimeAssetVirtualRoot = "/project/.typst-assets/";
export const runtimeAssets: readonly RuntimeAsset[] = Object.freeze(
  assetLock.assets.map((asset) => Object.freeze({ ...asset })),
);
export const runtimeAssetBytes = runtimeAssets.reduce((total, asset) => total + asset.size, 0);

export function runtimeAssetVirtualPath(asset: RuntimeAsset): string {
  return `${runtimeAssetVirtualRoot}${asset.path}`;
}

/**
 * True when the current page cannot use WebCrypto at all, which is what an
 * insecure context (http:// on a non-localhost origin) looks like.
 */
export const webCryptoUnavailable = (): boolean =>
  typeof globalThis.crypto?.subtle?.digest !== "function";

/** Message a user can act on; the raw error only names a browser API. */
export const webCryptoHint =
  "当前页面无法使用 WebCrypto（安全上下文），Typst 无法校验 Worker 资源，已退回 KaTeX。请改用 https:// 或 http://localhost 打开，或使用桌面客户端。 · WebCrypto is unavailable on this page (insecure context), so Typst cannot verify its worker assets and falls back to KaTeX. Open the app over https:// or http://localhost, or use the desktop client.";

export async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  if (webCryptoUnavailable()) {
    throw new Error("Verified Worker assets require WebCrypto SHA-256");
  }
  const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function digestText(text: string): Promise<string> {
  const encoded = new TextEncoder().encode(text);
  const bytes = new ArrayBuffer(encoded.byteLength);
  new Uint8Array(bytes).set(encoded);
  return sha256Hex(bytes);
}

let engineIdentity: Promise<EngineIdentity> | null = null;

export function getRuntimeEngineIdentity(): Promise<EngineIdentity> {
  if (engineIdentity !== null) return engineIdentity;
  engineIdentity = (async () => {
    const compiler = runtimeAssets.find((asset) => asset.path === "wasm/typst_ts_web_compiler_bg.wasm");
    const renderer = runtimeAssets.find((asset) => asset.path === "wasm/typst_ts_renderer_bg.wasm");
    if (!compiler || !renderer) throw new Error("Pinned Worker WASM assets are missing");
    const fontAssets = runtimeAssets.filter((asset) => asset.path.startsWith("fonts/"));
    const [fontDigest, resourceLockDigest] = await Promise.all([
      digestText(JSON.stringify(fontAssets)),
      digestText(JSON.stringify({ schemaVersion: assetLock.schemaVersion, assets: runtimeAssets })),
    ]);
    return Object.freeze({
      sdkVersion: runtimeSdkVersion,
      compilerSha256: compiler.sha256,
      rendererSha256: renderer.sha256,
      fontDigest,
      resourceLockDigest,
    });
  })();
  engineIdentity.catch(() => { engineIdentity = null; });
  return engineIdentity;
}
