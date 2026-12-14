/**
 * 公式块导出格式设置（settings.json 的 `export` 对象，用户需求 #7）。
 *
 * 设计边界与 editor-settings 相同：
 * - 逐字段解析；非法/空集合回落到默认 `["png"]` 并只 warn 一次；
 * - 只产出 `{ export: ... }` 补丁，走宿主合并写；
 * - 面板保证“至少一种格式”：取消最后一项时回滚并给出可见原因；
 * - 格式顺序固定为 svg → png → webp，避免菜单顺序随勾选历史漂移。
 */

import { t } from "../../i18n/index.ts";

export type ExportFormat = "svg" | "png" | "webp";

export const exportFormatOrder: readonly ExportFormat[] = ["svg", "png", "webp"];

/** 格式标签是产品名，不翻译；放在这里以保持菜单与设置一致。 */
export const exportFormatLabels: Readonly<Record<ExportFormat, string>> = Object.freeze({
  svg: "SVG",
  png: "PNG",
  webp: "WebP",
});

export type ExportSettings = Readonly<{
  /** 面板导出菜单可用格式；至少一项。 */
  readonly formats: readonly ExportFormat[];
  /** 导出成功后再把产物写入系统剪贴板。 */
  readonly copyToClipboard: boolean;
  /** 多格式时，导出快捷键打开菜单还是直接导出首选格式。 */
  readonly shortcutMode: "menu" | "preferred";
  readonly preferredFormat: ExportFormat;
  /** Take over SiYuan's native export/PDF preview so \t{} becomes Typst. Default on; advanced kill switch. */
  readonly nativeExport: boolean;
}>;

export const defaultExportSettings: ExportSettings = Object.freeze({
  formats: Object.freeze(["png"]) as readonly ExportFormat[],
  copyToClipboard: false,
  shortcutMode: "menu",
  preferredFormat: "png",
  nativeExport: true,
});

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isExportFormat = (value: unknown): value is ExportFormat =>
  typeof value === "string" && (exportFormatOrder as readonly string[]).includes(value);

/** 读取格式集合：去重、按固定顺序、过滤未知项；空集合回默认。 */
export function parseExportFormats(
  raw: unknown,
  warn: (message: string) => void = (message) => console.warn(message),
): readonly ExportFormat[] {
  if (!Array.isArray(raw)) return defaultExportSettings.formats;
  const selected = new Set<ExportFormat>();
  let invalid = 0;
  for (const value of raw) {
    if (isExportFormat(value)) selected.add(value);
    else invalid += 1;
  }
  const formats = exportFormatOrder.filter((format) => selected.has(format));
  if (formats.length === 0) {
    if (invalid > 0 || raw.length > 0) {
      try {
        warn("[typst] 导出格式设置无法识别，已使用默认 PNG");
      } catch {
        // 日志失败不能变成加载失败。
      }
    }
    return defaultExportSettings.formats;
  }
  return Object.freeze(formats);
}

export function parseExportSettings(
  raw: unknown,
  warn?: (message: string) => void,
): ExportSettings {
  if (!isRecord(raw)) return defaultExportSettings;
  const copy = raw.copyToClipboard;
  const shortcutMode = raw.shortcutMode === "preferred" ? "preferred" : "menu";
  const preferredFormat = isExportFormat(raw.preferredFormat) && parseExportFormats(raw.formats, warn).includes(raw.preferredFormat)
    ? raw.preferredFormat : "png";
  return {
    formats: parseExportFormats(raw.formats, warn),
    copyToClipboard: copy === true ? true : copy === false || copy === undefined ? false : defaultExportSettings.copyToClipboard,
    shortcutMode,
    preferredFormat,
    nativeExport: raw.nativeExport === false ? false : true,
  };
}

/** 只产出 `export` 补丁；合并写由宿主的 write_settings_patch 负责。 */
export function exportSettingsPatch(next: ExportSettings): { export: ExportSettings } {
  return { export: next };
}

export type ExportSettingsWriteResult =
  | { readonly ok: true; readonly value: ExportSettings; readonly draft?: boolean }
  | { readonly ok: false; readonly reason: string };

export type ExportSettingsStore = Readonly<{
  get(): ExportSettings;
  update(patch: Partial<ExportSettings>): Promise<ExportSettingsWriteResult>;
}>;

/** 串行化写，规则与 editor-settings 相同：后一次基于前一次确认值。 */
export function createExportSettingsStore(
  initial: ExportSettings,
  write: (patch: Record<string, unknown>) => Promise<void>,
): ExportSettingsStore {
  let current = initial;
  let queue: Promise<unknown> = Promise.resolve();
  const update = (patch: Partial<ExportSettings>): Promise<ExportSettingsWriteResult> => {
    const run = async (): Promise<ExportSettingsWriteResult> => {
      const formats = parseExportFormats(patch.formats ?? current.formats);
      const next: ExportSettings = {
        formats,
        copyToClipboard: patch.copyToClipboard ?? current.copyToClipboard,
        shortcutMode: patch.shortcutMode ?? current.shortcutMode,
        preferredFormat: patch.preferredFormat ?? current.preferredFormat,
        nativeExport: patch.nativeExport ?? current.nativeExport,
      };
      try {
        await write(exportSettingsPatch(next) as unknown as Record<string, unknown>);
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

export type ExportSettingsItem = Readonly<{
  title: string;
  description: string;
  element: HTMLElement;
}>;

type ItemDocument = Pick<Document, "createElement">;

const attachStatus = (documentRef: ItemDocument, container: HTMLElement): HTMLElement => {
  const status = documentRef.createElement("div");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  status.setAttribute("data-export-settings-status", "1");
  status.setAttribute("style", "margin-top:4px;font-size:12px;min-height:1em;");
  container.append(status);
  return status;
};

/** 按设置项分别显示格式、快捷键、首选格式和两个开关。 */
export function buildExportSettingsItems(
  documentRef: ItemDocument,
  store: ExportSettingsStore,
): ExportSettingsItem[] {
  const items: ExportSettingsItem[] = [];
  // 每行独立反馈保存结果，避免搜索时把错误提示藏在其他条目下。
  const addRow = (title: string, description: string, control: HTMLElement, sync: () => void) => {
    const element = documentRef.createElement("div");
    control.setAttribute("aria-label", title);
    element.append(control);
    const status = attachStatus(documentRef, element);
    items.push({ title, description, element });
    let revision = 0;
    const update = (patch: Partial<ExportSettings>) => {
      const current = ++revision;
      status.textContent = t("common.saving");
      void store.update(patch).then(result => {
        if (revision !== current) return;
        if (result.ok === false) {
          sync();
          status.textContent = t("common.saveFailed", { reason: result.reason });
          return;
        }
        status.textContent = result.draft ? "" : t("common.saved");
      });
    };
    return { status, update };
  };

  const labelRow = documentRef.createElement("div");
  labelRow.setAttribute("role", "group");
  labelRow.setAttribute("style", "display:flex;flex-wrap:wrap;gap:12px;align-items:center;");
  const boxes = new Map<ExportFormat, HTMLInputElement>();
  for (const format of exportFormatOrder) {
    const label = documentRef.createElement("label");
    label.setAttribute("style", "display:inline-flex;align-items:center;gap:6px;min-height:24px;cursor:pointer;");
    const input = documentRef.createElement("input") as HTMLInputElement;
    input.setAttribute("type", "checkbox");
    input.setAttribute("data-export-format", format);
    input.checked = store.get().formats.includes(format);
    label.append(input);
    const text = documentRef.createElement("span");
    text.textContent = exportFormatLabels[format];
    label.append(text);
    labelRow.append(label);
    boxes.set(format, input);
  }
  const formatsRow = addRow(t("settings.export.title"), t("settings.export.description"), labelRow, () => {
    for (const [format, input] of boxes) input.checked = store.get().formats.includes(format);
  });
  for (const input of boxes.values()) {
    input.addEventListener("change", () => {
      // 连续勾选时上一笔可能还未写入，直接从控件读取最新组合。
      const formats = exportFormatOrder.filter(format => boxes.get(format)?.checked);
      if (formats.length === 0) {
        input.checked = true;
        formatsRow.status.textContent = t("settings.export.atLeastOne");
        return;
      }
      formatsRow.update({ formats });
    });
  }

  const shortcutMode = documentRef.createElement("select");
  shortcutMode.setAttribute("class", "b3-select");
  shortcutMode.setAttribute("data-export-shortcut-mode", "1");
  for (const [value, label] of [
    ["menu", t("settings.export.shortcutMode.menu")],
    ["preferred", t("settings.export.shortcutMode.preferred")],
  ]) {
    const option = documentRef.createElement("option");
    option.value = value;
    option.textContent = label;
    shortcutMode.append(option);
  }
  const preferred = documentRef.createElement("select");
  preferred.setAttribute("class", "b3-select");
  preferred.setAttribute("data-export-preferred-format", "1");
  for (const format of exportFormatOrder) {
    const option = documentRef.createElement("option");
    option.value = format;
    option.textContent = exportFormatLabels[format];
    preferred.append(option);
  }
  const syncMode = () => {
    shortcutMode.value = store.get().shortcutMode;
    preferred.disabled = shortcutMode.value !== "preferred";
  };
  syncMode();
  const modeRow = addRow(t("settings.export.shortcutMode"), t("settings.export.shortcutMode.description"), shortcutMode, syncMode);
  shortcutMode.addEventListener("change", () => {
    const value = shortcutMode.value === "preferred" ? "preferred" : "menu";
    preferred.disabled = value !== "preferred";
    modeRow.update({ shortcutMode: value });
  });
  const syncPreferred = () => { preferred.value = store.get().preferredFormat; };
  syncPreferred();
  const preferredRow = addRow(
    t("settings.export.preferredFormat"), t("settings.export.preferredFormat.description"), preferred, syncPreferred,
  );
  preferred.addEventListener("change", () => {
    preferredRow.update({ preferredFormat: isExportFormat(preferred.value) ? preferred.value : "png" });
  });

  const addToggle = (attribute: string, key: "copyToClipboard" | "nativeExport", title: string, description: string) => {
    const input = documentRef.createElement("input");
    input.setAttribute("type", "checkbox");
    input.setAttribute(attribute, "1");
    const sync = () => { input.checked = store.get()[key]; };
    sync();
    const row = addRow(title, description, input, sync);
    input.addEventListener("change", () => row.update({ [key]: input.checked }));
  };
  addToggle(
    "data-export-copy", "copyToClipboard", t("settings.export.copyToClipboard"), t("settings.export.copyToClipboard.description"),
  );
  addToggle("data-export-native", "nativeExport", t("settings.export.nativeExport"), t("settings.export.nativeExportHint"));
  return items;
}
