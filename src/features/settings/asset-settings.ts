/**
 * 静态资产源设置（settings.json 的 `assets` 对象，用户需求 #10）。
 *
 * 默认 `direct`（同源 `/plugins/<name>/`），这是当前唯一在真实宿主验证过的路径。
 * `jsdelivr` 只是显示名与解析入口：真正是否放行由 ADR-012 与资产解析层决定；
 * 本模块不声称 CDN 已在宿主可用，也不在解析失败时偷偷切换来源。
 */

import { t } from "../../i18n/index.ts";

export type AssetSource = "direct" | "jsdelivr";

export const assetSources: readonly AssetSource[] = ["direct", "jsdelivr"];

/** 设置页显示名；在调用时取语言，避免插件加载时的宿主语言被固化。 */
export function assetSourceLabel(source: AssetSource): string {
  return source === "jsdelivr" ? t("settings.assets.jsdelivr") : t("settings.assets.direct");
}

export type AssetSettings = Readonly<{
  readonly source: AssetSource;
}>;

export const defaultAssetSettings: AssetSettings = Object.freeze({ source: "direct" });

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function parseAssetSettings(
  raw: unknown,
  warn: (message: string) => void = (message) => console.warn(message),
): AssetSettings {
  if (!isRecord(raw)) return defaultAssetSettings;
  const source = raw.source;
  if (source === undefined) return defaultAssetSettings;
  if (source === "direct" || source === "jsdelivr") return { source };
  try {
    warn("[typst] 资产源设置无法识别，已使用同源服务器");
  } catch {
    // 日志失败不能变成加载失败。
  }
  return defaultAssetSettings;
}

export function assetSettingsPatch(next: AssetSettings): { assets: AssetSettings } {
  return { assets: next };
}

export type AssetSettingsWriteResult =
  | { readonly ok: true; readonly value: AssetSettings; readonly draft?: boolean }
  | { readonly ok: false; readonly reason: string };

export type AssetSettingsStore = Readonly<{
  get(): AssetSettings;
  update(patch: Partial<AssetSettings>): Promise<AssetSettingsWriteResult>;
}>;

export function createAssetSettingsStore(
  initial: AssetSettings,
  write: (patch: Record<string, unknown>) => Promise<void>,
): AssetSettingsStore {
  let current = initial;
  let queue: Promise<unknown> = Promise.resolve();
  const update = (patch: Partial<AssetSettings>): Promise<AssetSettingsWriteResult> => {
    const run = async (): Promise<AssetSettingsWriteResult> => {
      const source = patch.source ?? current.source;
      const next: AssetSettings = { source };
      try {
        await write(assetSettingsPatch(next) as unknown as Record<string, unknown>);
      } catch (error) {
        return { ok: false, reason: error instanceof Error ? error.message : String(error) };
      }
      current = next;
      return { ok: true, value: next };
    };
    const result = queue.then(run, run);
    queue = result.catch(() => undefined);
    return result;
  };
  return { get: () => current, update };
}

export type AssetSettingsItem = Readonly<{
  title: string;
  description: string;
  element: HTMLElement;
}>;

type ItemDocument = Pick<Document, "createElement">;

export type AssetSettingsItemOptions = Readonly<{
  /** CDN 是否已通过真实宿主验证；false 时 UI 明确标注“实验中”。 */
  cdnVerified?: boolean;
}>;

export function buildAssetSettingsItems(
  documentRef: ItemDocument,
  store: AssetSettingsStore,
  options: AssetSettingsItemOptions = {},
): AssetSettingsItem[] {
  const box = documentRef.createElement("div");
  const select = documentRef.createElement("select");
  select.setAttribute("class", "b3-select");
  select.setAttribute("data-asset-setting", "source");
  select.setAttribute("aria-label", t("settings.assets.title"));
  for (const source of assetSources) {
    const option = documentRef.createElement("option");
    option.setAttribute("value", source);
    option.textContent = assetSourceLabel(source);
    // 未验证的 CDN 仍可选择并保存（设置写入不依赖 CDN），但 UI 先说明风险。
    select.append(option);
  }
  select.value = store.get().source;
  const status = documentRef.createElement("div");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  status.setAttribute("data-asset-settings-status", "1");
  status.setAttribute("style", "margin-top:4px;font-size:12px;min-height:1em;");
  box.append(select, status);

  select.addEventListener("change", () => {
    const source: AssetSource = select.value === "jsdelivr" ? "jsdelivr" : "direct";
    status.textContent = t("common.saving");
    void store.update({ source }).then((result) => {
      if (!result.ok) {
        select.value = store.get().source;
        status.textContent = t("common.saveFailed", { reason: "reason" in result ? result.reason : t("common.writeUnconfirmed") });
        return;
      }
      status.textContent = result.draft ? "" : source === "direct" || options.cdnVerified === true
        ? t("common.reloadRequired")
        : t("settings.assets.savedFallback");
    });
  });

  return [{
    title: t("settings.assets.title"),
    description: t("settings.assets.description")
      + (options.cdnVerified === true ? "" : t("settings.assets.descriptionExperimental")),
    element: box,
  }];
}
