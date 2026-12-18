/**
 * 公式历史记录的用户设置（`settings.json` 的 `history` 对象）。
 *
 * 与 `editor-settings.ts` 同一套路：逐字段解析、非法回落、只产出 `{history:{...}}`
 * 补丁；但这里多一层**收窄**语义——用户只能在上限内收紧保留策略，不能放宽
 * `formula-history/types.ts` 的硬上限（尤其是单文档与总量字节）。
 *
 * 历史是常驻存储：默认值刻意保守（30 秒、50 条、14 天、1 MiB/文档、16 MiB 总量），
 * 并且 UI 同时提供「清空历史」与占用显示，避免用户无感堆积。
 */

import {
  defaultRetentionPolicy,
  kib,
  mib,
  type RetentionPolicy,
} from "../formula-history/types.ts";

export type HistorySettings = Readonly<{
  /** 会话撤销与磁盘检查点独立。 */
  undoSteps: number;
  undoMemoryMiB: number;
  undoMergeMs: number;
  enabled: boolean;
  /** 公式编辑期间自动捕获检查点的最小间隔（秒）。 */
  intervalSec: number;
  maxPerFormula: number;
  /** 0 表示不按时间淘汰。 */
  maxAgeDays: number;
  /** 单文档分片压缩字节预算。 */
  maxDocumentBytes: number;
  /** 全部分片压缩字节总预算。 */
  maxTotalBytes: number;
}>;

export const defaultHistorySettings: HistorySettings = Object.freeze({
  undoSteps: 100,
  undoMemoryMiB: 16,
  undoMergeMs: 600,
  enabled: true,
  intervalSec: 30,
  maxPerFormula: 50,
  maxAgeDays: 14,
  maxDocumentBytes: 720 * kib,
  maxTotalBytes: 16 * mib,
});

export const historyIntervalOptions: readonly number[] = [15, 30, 60, 120, 300];
export const historyCheckpointOptions: readonly number[] = [10, 25, 50, 100];
export const historyAgeOptions: readonly number[] = [1, 7, 14, 30, 0];
export const historyDocumentBytesOptions: readonly number[] = [256 * kib, 512 * kib, 720 * kib];
export const historyTotalBytesOptions: readonly number[] = [4 * mib, 8 * mib, 16 * mib];

import { t } from "../../i18n/index.ts";

/**
 * 用户策略 → 存储内核的 RetentionPolicy。
 * `maxDocuments` 不在 UI 里开放：由硬上限统一控制（100），避免一份设置同时管两处。
 */
export function retentionPolicyFromSettings(settings: HistorySettings): RetentionPolicy {
  return {
    maxPerFormula: settings.maxPerFormula,
    maxAgeDays: settings.maxAgeDays,
    maxDocumentBytes: settings.maxDocumentBytes,
    maxTotalBytes: settings.maxTotalBytes,
    maxDocuments: defaultRetentionPolicy.maxDocuments,
  };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const nearestOption = (value: number, options: readonly number[]): number =>
  options.reduce((best, option) => Math.abs(option - value) < Math.abs(best - value) ? option : best, options[0]);

const readBoolean = (value: unknown, fallback: boolean, invalid: string[]): boolean => {
  if (value === undefined) return fallback;
  if (value === true || value === false) return value;
  invalid.push("enabled");
  return fallback;
};

const readNumber = (
  value: unknown,
  fallback: number,
  options: readonly number[],
  invalid: string[],
): number => {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    invalid.push("number");
    return fallback;
  }
  return nearestOption(Math.trunc(value), options);
};

const undoBounds = {
  undoSteps: [0, 500],
  undoMemoryMiB: [1, 128],
  undoMergeMs: [0, 2000],
} as const;
type UndoKey = keyof typeof undoBounds;

function undoValue(key: UndoKey, value: unknown, invalid?: string[]) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    if (value !== undefined) invalid?.push(key);
    return defaultHistorySettings[key];
  }
  const [min, max] = undoBounds[key];
  return Math.max(min, Math.min(max, Math.trunc(value)));
}

export function parseHistorySettings(
  raw: unknown,
  warn: (message: string) => void = (message) => console.warn(message),
): HistorySettings {
  if (!isRecord(raw)) return defaultHistorySettings;
  const invalid: string[] = [];
  const enabled = readBoolean(raw.enabled, defaultHistorySettings.enabled, invalid);
  const intervalSec = readNumber(raw.intervalSec, defaultHistorySettings.intervalSec, historyIntervalOptions, invalid);
  const maxPerFormula = readNumber(raw.maxPerFormula, defaultHistorySettings.maxPerFormula, historyCheckpointOptions, invalid);
  const maxAgeDays = readNumber(raw.maxAgeDays, defaultHistorySettings.maxAgeDays, historyAgeOptions, invalid);
  const maxDocumentBytes = readNumber(raw.maxDocumentBytes, defaultHistorySettings.maxDocumentBytes, historyDocumentBytesOptions, invalid);
  const maxTotalBytes = readNumber(raw.maxTotalBytes, defaultHistorySettings.maxTotalBytes, historyTotalBytesOptions, invalid);
  const settings: HistorySettings = {
    undoSteps: undoValue("undoSteps", raw.undoSteps, invalid),
    undoMemoryMiB: undoValue("undoMemoryMiB", raw.undoMemoryMiB, invalid),
    undoMergeMs: undoValue("undoMergeMs", raw.undoMergeMs, invalid),
    enabled,
    intervalSec,
    maxPerFormula,
    maxAgeDays,
    maxDocumentBytes,
    maxTotalBytes,
  };
  if (invalid.length > 0) {
    try {
      warn(`[typst] 设置里的公式历史项无法识别，已按最近档位/默认处理：${invalid.join("、")}`);
    } catch {
      // Logging must not fail a settings parse.
    }
  }
  return settings;
}

export function historySettingsPatch(next: HistorySettings): { history: HistorySettings } {
  return { history: next };
}

export type HistorySettingsWriteResult =
  | { readonly ok: true; readonly value: HistorySettings; readonly draft?: boolean }
  | { readonly ok: false; readonly reason: string };

export type HistorySettingsStore = Readonly<{
  get(): HistorySettings;
  update(patch: Partial<HistorySettings>): Promise<HistorySettingsWriteResult>;
}>;

export function createHistorySettingsStore(
  initial: HistorySettings,
  write: (patch: Record<string, unknown>) => Promise<void>,
): HistorySettingsStore {
  let current = initial;
  let queue: Promise<unknown> = Promise.resolve();
  const update = (patch: Partial<HistorySettings>): Promise<HistorySettingsWriteResult> => {
    const run = async (): Promise<HistorySettingsWriteResult> => {
      const next: HistorySettings = {
        undoSteps: undoValue("undoSteps", patch.undoSteps ?? current.undoSteps),
        undoMemoryMiB: undoValue("undoMemoryMiB", patch.undoMemoryMiB ?? current.undoMemoryMiB),
        undoMergeMs: undoValue("undoMergeMs", patch.undoMergeMs ?? current.undoMergeMs),
        enabled: patch.enabled ?? current.enabled,
        intervalSec: patch.intervalSec ?? current.intervalSec,
        maxPerFormula: patch.maxPerFormula ?? current.maxPerFormula,
        maxAgeDays: patch.maxAgeDays ?? current.maxAgeDays,
        maxDocumentBytes: patch.maxDocumentBytes ?? current.maxDocumentBytes,
        maxTotalBytes: patch.maxTotalBytes ?? current.maxTotalBytes,
      };
      try {
        await write(historySettingsPatch(next) as unknown as Record<string, unknown>);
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

export type HistoryPanelBridge = Readonly<{
  /** 打开文档历史浏览器；由 index.ts 注入，读取存储与恢复都在那边完成。 */
  openBrowser: () => void;
  /** 清空全部历史（需在 UI 里二次确认）；返回后刷新占用显示。 */
  clearAll: () => Promise<{ ok: boolean; reason?: string }>;
  stats: () => { documents: number; checkpoints: number; compressedBytes: number; lastError?: string | null };
}>;

export type HistorySettingsItem = Readonly<{
  title: string;
  description: string;
  element: HTMLElement;
}>;

const labelWithControl = (documentRef: Pick<Document, "createElement">, text: string, control: HTMLElement): HTMLElement => {
  const label = documentRef.createElement("label");
  label.setAttribute("style", "display:flex;align-items:center;gap:6px;cursor:pointer;");
  const span = documentRef.createElement("span");
  span.textContent = text;
  label.append(span, control);
  return label;
};

const attachStatus = (documentRef: Pick<Document, "createElement">, container: HTMLElement): HTMLElement => {
  const status = documentRef.createElement("div");
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  status.setAttribute("data-history-settings-status", "1");
  status.setAttribute("style", "margin-top:4px;font-size:12px;min-height:1em;");
  container.append(status);
  return status;
};

const formatBytes = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes >= mib) return `${(bytes / mib).toFixed(1)} MiB`;
  if (bytes >= kib) return `${Math.round(bytes / kib)} KiB`;
  return `${bytes} B`;
};

const failureReason = (result: HistorySettingsWriteResult): string =>
  result.ok ? "" : ("reason" in result ? result.reason : "unknown write failure");

/**
 * 为一个控件建一个保存函数：同一控件的变更共用计数，**排空后**才用 store 的确认值回写。
 *
 * 旧实现每次 `change` 都新建 `bindWrite`，失败会立刻把控件回滚成旧值；若用户已经改了下一次，
 * 回滚就会覆盖更新的意图（store 随后提交新值 → 界面与磁盘不一致）。状态文字也会在后一次
 * 写入尚未完成时就写"已保存"。这里把计数与最终文案放进闭包，只有该控件没有在途写入时
 * 才更新状态并 `sync()` 回写控件。
 */
const writeBindings = new WeakMap<
  HTMLElement,
  { inflight: number; outcome: string; syncs: Set<() => void> }
>();

const createWriteBinding = (status: HTMLElement, sync: () => void) => {
  const state = writeBindings.get(status) ?? { inflight: 0, outcome: "", syncs: new Set<() => void>() };
  state.syncs.add(sync);
  writeBindings.set(status, state);
  return (work: () => Promise<HistorySettingsWriteResult>): void => {
    state.inflight += 1;
    status.textContent = t("common.saving");
    let task: Promise<HistorySettingsWriteResult>;
    try {
      task = work();
    } catch (error) {
      task = Promise.reject(error);
    }
    void task
      .catch((error: unknown): HistorySettingsWriteResult => ({
        ok: false,
        reason: error instanceof Error ? error.message : String(error),
      }))
      .then((result) => {
        state.inflight -= 1;
        state.outcome = result.ok ? (result.draft ? "" : t("common.saved")) : t("common.saveFailed", { reason: failureReason(result) });
        // 仍有更新排队时先不动控件也不改状态：否则会把更新的意图回滚成旧值，或提前写"已保存"。
        if (state.inflight === 0) {
          status.textContent = state.outcome;
          for (const apply of state.syncs) apply();
        }
      });
  };
};

const selectControl = (
  documentRef: Pick<Document, "createElement">,
  marker: string,
  options: readonly { value: string; label: string }[],
  current: string,
): HTMLSelectElement => {
  const select = documentRef.createElement("select") as HTMLSelectElement;
  select.setAttribute("class", "b3-select");
  select.setAttribute("data-history-setting", marker);
  for (const option of options) {
    const element = documentRef.createElement("option");
    element.setAttribute("value", option.value);
    element.textContent = option.label;
    select.append(element);
  }
  select.value = current;
  return select;
};

const intervalLabel = (seconds: number): string =>
  seconds >= 60
    ? t("settings.history.interval.minutes", { minutes: seconds / 60 })
    : t("settings.history.interval.seconds", { seconds });

/**
 * 历史设置条目。`bridge` 负责浏览器/清空动作，设置模块只渲染与持久化策略。
 * 返回的条目顺序即设置面板顺序：开关 → 捕获频率 → 保留 → 预算 → 会话撤销 → 浏览器。
 */
export function buildHistorySettingsItems(
  documentRef: Pick<Document, "createElement">,
  store: HistorySettingsStore,
  bridge: HistoryPanelBridge,
): HistorySettingsItem[] {
  const items: HistorySettingsItem[] = [];

  const enabledBox = documentRef.createElement("div");
  {
    const input = documentRef.createElement("input");
    input.setAttribute("type", "checkbox");
    input.setAttribute("data-history-setting", "enabled");
    input.checked = store.get().enabled;
    input.setAttribute("aria-label", t("settings.history.enabled.label"));
    enabledBox.append(input);
    const status = attachStatus(documentRef, enabledBox);
    const update = createWriteBinding(status, () => { input.checked = store.get().enabled; });
    input.addEventListener("change", () => {
      const value = input.checked;
      update(() => store.update({ enabled: value }));
    });
    items.push({
      title: t("settings.history.enabled.title"),
      description: t("settings.history.enabled.description"),
      element: enabledBox,
    });
  }

  const intervalBox = documentRef.createElement("div");
  {
    const select = selectControl(
      documentRef,
      "intervalSec",
      historyIntervalOptions.map((value) => ({ value: String(value), label: intervalLabel(value) })),
      String(store.get().intervalSec),
    );
    select.setAttribute("aria-label", t("settings.history.interval.label"));
    intervalBox.append(select);
    const status = attachStatus(documentRef, intervalBox);
    const update = createWriteBinding(status, () => { select.value = String(store.get().intervalSec); });
    select.addEventListener("change", () => {
      const value = Number(select.value);
      update(() => store.update({ intervalSec: value }));
    });
    items.push({
      title: t("settings.history.interval.title"),
      description: t("settings.history.interval.description"),
      element: intervalBox,
    });
  }

  const retentionBox = documentRef.createElement("div");
  {
    const perFormula = selectControl(
      documentRef,
      "maxPerFormula",
      historyCheckpointOptions.map((value) => ({ value: String(value), label: t("settings.history.retention.perFormula", { count: value }) })),
      String(store.get().maxPerFormula),
    );
    const age = selectControl(
      documentRef,
      "maxAgeDays",
      historyAgeOptions.map((value) => ({ value: String(value), label: value === 0 ? t("settings.history.retention.ageNever") : t("settings.history.retention.ageDays", { days: value }) })),
      String(store.get().maxAgeDays),
    );
    retentionBox.append(
      labelWithControl(documentRef, t("settings.history.retention.perFormulaLabel"), perFormula),
      labelWithControl(documentRef, t("settings.history.retention.ageLabel"), age),
    );
    const status = attachStatus(documentRef, retentionBox);
    // 两个下拉共用一个状态行，但各自保留自己的在途计数与回写目标。
    const updatePerFormula = createWriteBinding(status, () => { perFormula.value = String(store.get().maxPerFormula); });
    const updateAge = createWriteBinding(status, () => { age.value = String(store.get().maxAgeDays); });
    perFormula.addEventListener("change", () => {
      const value = Number(perFormula.value);
      updatePerFormula(() => store.update({ maxPerFormula: value }));
    });
    age.addEventListener("change", () => {
      const value = Number(age.value);
      updateAge(() => store.update({ maxAgeDays: value }));
    });
    items.push({
      title: t("settings.history.retention.title"),
      description: t("settings.history.retention.description"),
      element: retentionBox,
    });
  }

  const budgetBox = documentRef.createElement("div");
  {
    const docBytes = selectControl(
      documentRef,
      "maxDocumentBytes",
      historyDocumentBytesOptions.map((value) => ({ value: String(value), label: t("settings.history.budget.perDocument", { size: formatBytes(value) }) })),
      String(store.get().maxDocumentBytes),
    );
    const totalBytes = selectControl(
      documentRef,
      "maxTotalBytes",
      historyTotalBytesOptions.map((value) => ({ value: String(value), label: t("settings.history.budget.total", { size: formatBytes(value) }) })),
      String(store.get().maxTotalBytes),
    );
    budgetBox.append(
      labelWithControl(documentRef, t("settings.history.budget.perDocumentLabel"), docBytes),
      labelWithControl(documentRef, t("settings.history.budget.totalLabel"), totalBytes),
    );
    const status = attachStatus(documentRef, budgetBox);
    const updateDocBytes = createWriteBinding(status, () => { docBytes.value = String(store.get().maxDocumentBytes); });
    const updateTotalBytes = createWriteBinding(status, () => { totalBytes.value = String(store.get().maxTotalBytes); });
    docBytes.addEventListener("change", () => {
      const value = Number(docBytes.value);
      updateDocBytes(() => store.update({ maxDocumentBytes: value }));
    });
    totalBytes.addEventListener("change", () => {
      const value = Number(totalBytes.value);
      updateTotalBytes(() => store.update({ maxTotalBytes: value }));
    });
    items.push({
      title: t("settings.history.budget.title"),
      description: t("settings.history.budget.description"),
      element: budgetBox,
    });
  }

  for (const key of Object.keys(undoBounds) as UndoKey[]) {
    const [min, max] = undoBounds[key];
    const title = t("settings.history." + key + ".title");
    const box = documentRef.createElement("div");
    const input = documentRef.createElement("input");
    input.setAttribute("type", "number");
    input.setAttribute("class", "b3-text-field");
    input.setAttribute("min", String(min));
    input.setAttribute("max", String(max));
    input.setAttribute("data-history-setting", key);
    input.setAttribute("aria-label", title);
    box.append(input);
    const sync = () => { input.value = String(store.get()[key]); };
    sync();
    const update = createWriteBinding(attachStatus(documentRef, box), sync);
    input.addEventListener("change", () => {
      if (!input.value.trim()) return sync();
      const value = undoValue(key, Number(input.value));
      update(() => store.update({ [key]: value }));
    });
    items.push({ title, description: t("settings.history." + key + ".description", { min, max }), element: box });
  }

  const browserBox = documentRef.createElement("div");
  {
    const summary = documentRef.createElement("div");
    summary.setAttribute("data-history-summary", "1");
    summary.setAttribute("style", "margin-bottom:6px;font-size:12px;");
    const renderSummary = () => {
      const stats = bridge.stats();
      summary.textContent = t("settings.history.summary", { documents: stats.documents, checkpoints: stats.checkpoints, bytes: formatBytes(stats.compressedBytes) });
      if (stats.lastError) summary.textContent += ` · ${t("settings.history.summaryError", { reason: stats.lastError })}`;
    };
    renderSummary();
    const open = documentRef.createElement("button");
    open.setAttribute("type", "button");
    open.setAttribute("class", "b3-button b3-button--outline");
    open.setAttribute("data-history-browser", "1");
    open.textContent = t("settings.history.open");
    open.addEventListener("click", () => bridge.openBrowser());
    const clear = documentRef.createElement("button");
    clear.setAttribute("type", "button");
    clear.setAttribute("class", "b3-button b3-button--outline");
    clear.setAttribute("data-history-clear", "1");
    clear.textContent = t("settings.history.clear");
    browserBox.append(summary, open, clear);
    const status = attachStatus(documentRef, browserBox);
    const disarm = () => {
      clear.textContent = t("settings.history.clear");
      if (status.textContent === t("historyUi.clearWarning")) status.textContent = "";
    };
    clear.addEventListener("blur", disarm);
    clear.addEventListener("click", () => {
      if (clear.textContent !== t("historyUi.clearConfirm")) {
        clear.textContent = t("historyUi.clearConfirm");
        status.textContent = t("historyUi.clearWarning");
        return;
      }
      disarm();
      void (async () => {
        status.textContent = t("settings.history.clearing");
        const result = await bridge.clearAll();
        if (result.ok) {
          status.textContent = t("settings.history.cleared");
          renderSummary();
          return;
        }
        status.textContent = t("settings.history.clearFailed", { reason: result.reason ?? t("common.writeUnconfirmed") });
      })();
    });
    items.push({
      title: t("settings.history.browser.title"),
      description: t("settings.history.browser.description"),
      element: browserBox,
    });
  }

  return items;
}
