/**
 * 公式颜色方案（settings.json 的 `colorScheme` 对象）。
 *
 * r1：不再把 Typst 输出写死为宿主 `--b3-graph-doc-point`；所有渲染颜色都落在
 * `--typst-math-*` 变量上，预设负责给出一组可读的组合，custom 允许逐个覆盖。
 * auto 预设直接引用宿主动态变量，因此浅色/深色切换不需要重编译。
 */
import { t } from "../../i18n/index.ts";
import { editorPalettes } from "../../editor/editor-palettes.ts";

type PaletteId = keyof typeof editorPalettes;
type EditorColors = Readonly<{
  follow: boolean;
  activeLine: boolean;
  fixed: PaletteId;
  light: PaletteId;
  dark: PaletteId;
}>;

const editorDefaults: EditorColors = Object.freeze({
  follow: true, activeLine: true, fixed: "vscode-light", light: "vscode-light", dark: "vscode-dark",
});

function parseEditorColors(raw: unknown): EditorColors {
  if (!isRecord(raw)) return editorDefaults;
  const palette = (id: unknown, fallback: PaletteId) =>
    typeof id === "string" && Object.prototype.hasOwnProperty.call(editorPalettes, id) ? id as PaletteId : fallback;
  return {
    follow: typeof raw.follow === "boolean" ? raw.follow : editorDefaults.follow,
    activeLine: typeof raw.activeLine === "boolean" ? raw.activeLine : editorDefaults.activeLine,
    fixed: palette(raw.fixed, editorDefaults.fixed),
    light: palette(raw.light, editorDefaults.light),
    dark: palette(raw.dark, editorDefaults.dark),
  };
}

export type ColorSchemePreset = "auto" | "light" | "dark" | "sepia" | "high-contrast" | "custom";

export type ColorScheme = Readonly<{
  preset: ColorSchemePreset;
  editor?: EditorColors;
  /** glyph fill；auto 用 var(--b3-theme-on-background)。 */
  fill: string;
  stroke: string;
  /** 预览容器背景；默认透明，custom 可指定深色背景。 */
  background: string;
  error: string;
  warning: string;
  muted: string;
  hover: string;
  /** 余辉透明度，0.1–1。 */
  ghostOpacity: number;
}>;

export type ColorSchemeStore = Readonly<{
  get: () => ColorScheme;
  update: (patch: Partial<ColorScheme>) => Promise<ColorSchemeWriteResult>;
}>;

export type ColorSchemeWriteResult = { ok: true; draft?: boolean } | { ok: false; reason: string };

export const colorSchemePresets: Readonly<Record<Exclude<ColorSchemePreset, "custom">, ColorScheme>> = Object.freeze({
  auto: Object.freeze({
    preset: "auto",
    fill: "var(--b3-theme-on-background)",
    stroke: "var(--b3-theme-on-background)",
    background: "transparent",
    error: "var(--b3-theme-error, #d32f2f)",
    warning: "var(--b3-theme-warning, #9a6700)",
    muted: "var(--b3-theme-on-surface-light, #8a8f98)",
    hover: "var(--b3-theme-primary, #2563eb)",
    ghostOpacity: 0.55,
  }),
  light: Object.freeze({
    preset: "light",
    fill: "#1f2328",
    stroke: "#1f2328",
    background: "transparent",
    error: "#d32f2f",
    warning: "#9a6700",
    muted: "#6b7280",
    hover: "#2563eb",
    ghostOpacity: 0.55,
  }),
  dark: Object.freeze({
    preset: "dark",
    fill: "#e6edf3",
    stroke: "#e6edf3",
    background: "#0d1117",
    error: "#ff7b72",
    warning: "#d29922",
    muted: "#8b949e",
    hover: "#79c0ff",
    ghostOpacity: 0.55,
  }),
  sepia: Object.freeze({
    preset: "sepia",
    fill: "#3b2f2f",
    stroke: "#3b2f2f",
    background: "#f4ecd8",
    error: "#a31515",
    warning: "#8a6d00",
    muted: "#7a6a55",
    hover: "#a35d16",
    ghostOpacity: 0.55,
  }),
  "high-contrast": Object.freeze({
    preset: "high-contrast",
    fill: "#000000",
    stroke: "#000000",
    background: "#ffffff",
    error: "#b00020",
    warning: "#5c4300",
    muted: "#333333",
    hover: "#0000ff",
    ghostOpacity: 0.35,
  }),
});

export const defaultColorScheme: ColorScheme = colorSchemePresets.auto;

export const colorSchemeTokenRows = [
  { key: "fill", labelKey: "settings.colorScheme.fill" },
  { key: "stroke", labelKey: "settings.colorScheme.stroke" },
  { key: "background", labelKey: "settings.colorScheme.background" },
  { key: "error", labelKey: "settings.colorScheme.error" },
  { key: "warning", labelKey: "settings.colorScheme.warning" },
  { key: "muted", labelKey: "settings.colorScheme.muted" },
  { key: "hover", labelKey: "settings.colorScheme.hover" },
] as const;

const presets: readonly ColorSchemePreset[] = ["auto", "light", "dark", "sepia", "high-contrast", "custom"];
const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const colorPattern = /^(?:#[0-9a-fA-F]{3,8}|(?:rgb|hsl)a?\([0-9.,%\s/]+\)|var\(--[A-Za-z0-9_-]{1,80}\)|transparent)$/;
const safeColor = (value: unknown, fallback: string): string =>
  typeof value === "string" && value.length > 0 && value.length <= 96 && colorPattern.test(value.trim())
    ? value.trim() : fallback;

export function parseColorScheme(raw: unknown, warn: (message: string) => void = (message) => console.warn(message)): ColorScheme {
  if (!isRecord(raw)) return defaultColorScheme;
  const preset = typeof raw.preset === "string" && (presets as readonly string[]).includes(raw.preset)
    ? raw.preset as ColorSchemePreset : "auto";
  const base = preset === "custom" ? colorSchemePresets.light : colorSchemePresets[preset as Exclude<ColorSchemePreset, "custom">];
  const opacityRaw = typeof raw.ghostOpacity === "number" && Number.isFinite(raw.ghostOpacity) ? raw.ghostOpacity : base.ghostOpacity;
  const editor = parseEditorColors(raw.editor);
  const scheme: ColorScheme = {
    preset, editor,
    fill: safeColor(raw.fill, base.fill),
    stroke: safeColor(raw.stroke, base.stroke),
    background: safeColor(raw.background, base.background),
    error: safeColor(raw.error, base.error),
    warning: safeColor(raw.warning, base.warning),
    muted: safeColor(raw.muted, base.muted),
    hover: safeColor(raw.hover, base.hover),
    ghostOpacity: Math.min(1, Math.max(0.1, opacityRaw)),
  };
  if (preset !== "custom") {
    // 预设值为准；旧文件里的 custom 残留字段不应覆盖新预设。
    return { ...colorSchemePresets[preset as Exclude<ColorSchemePreset, "custom">], editor, ghostOpacity: scheme.ghostOpacity };
  }
  const invalid = colorSchemeTokenRows
    .map(({ key }) => key)
    .filter(key => raw[key] !== undefined && safeColor(raw[key], "") === "");
  if (invalid.length > 0) warn(`[typst] 颜色方案字段非法，已回落：${invalid.join("、")}`);
  return scheme;
}

export function colorSchemePatch(scheme: ColorScheme): { colorScheme: ColorScheme } {
  return { colorScheme: scheme };
}

export function colorSchemeVariables(scheme: ColorScheme, dark = false): Readonly<Record<string, string>> {
  const editor = scheme.editor ?? editorDefaults;
  const id = editor.follow ? (dark ? editor.dark : editor.light) : editor.fixed;
  const palette = editorPalettes[id];
  const tokens: Record<string, string> = {};
  for (const [key, value] of Object.entries(palette)) {
    if (key !== "name" && key !== "activeLine") tokens["--typst-editor-" + key] = value;
  }
  return {
    ...tokens,
    // Classic Light normally paints selected glyphs white. The transparent
    // textarea cannot recolor the syntax overlay, so soften only its backdrop.
    "--typst-editor-selection-ink": id === "idea-light" ? "25%" : "100%",
    "--typst-editor-active-line": editor.activeLine ? palette.activeLine : "transparent",
    "--typst-math-fill": scheme.fill,
    "--typst-math-stroke": scheme.stroke,
    "--typst-math-background": scheme.background,
    "--typst-math-error": scheme.error,
    "--typst-math-warning": scheme.warning,
    "--typst-math-muted": scheme.muted,
    "--typst-math-hover": scheme.hover,
    "--typst-math-ghost-opacity": String(scheme.ghostOpacity),
  };
}

export function createColorSchemeStore(
  initial: ColorScheme,
  save: (patch: { colorScheme: ColorScheme }) => Promise<ColorSchemeWriteResult>,
): ColorSchemeStore {
  let current = initial;
  let queue: Promise<ColorSchemeWriteResult> = Promise.resolve({ ok: true });
  return {
    get: () => current,
    update: (patch) => {
      const next = { ...current, ...patch };
      queue = queue.then(async () => {
        const result = await save(colorSchemePatch(next));
        if (result.ok) current = next;
        return result;
      }, async () => ({ ok: false, reason: t("common.saveFailed", { reason: "queue" }) }));
      return queue;
    },
  };
}

type ColorSchemeItem = { title: string; description: string; element: HTMLElement; syncPreview: () => void };

const row = (documentRef: Pick<Document, "createElement">, label: string, control: HTMLElement): HTMLElement => {
  const line = documentRef.createElement("div");
  line.setAttribute("style", "display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:center;column-gap:16px;padding:8px 12px;border-top:1px solid var(--b3-border-color);text-align:left;");
  const text = documentRef.createElement("span");
  text.textContent = label;
  text.setAttribute("style", "min-width:0;text-align:left;justify-self:start;");
  line.append(text, control);
  return line;
};

const statusOf = (documentRef: Pick<Document, "createElement">): HTMLElement => {
  const status = documentRef.createElement("span");
  status.setAttribute("role", "status");
  status.setAttribute("style", "font-size:12px;color:var(--b3-theme-on-surface);min-height:1.4em;display:block;");
  return status;
};

export function buildColorSchemeItems(
  documentRef: Pick<Document, "createElement">,
  store: ColorSchemeStore,
): ColorSchemeItem[] {
  const box = documentRef.createElement("div");
  box.setAttribute("style", "display:flex;flex-direction:column;gap:8px;width:100%;max-width:none;text-align:left;");
  const presetRow = documentRef.createElement("div");
  presetRow.setAttribute("style", "display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;text-align:left;");
  const presetLabel = documentRef.createElement("span");
  presetLabel.textContent = t("settings.colorScheme.preset");
  presetLabel.setAttribute("style", "text-align:left;");
  presetRow.append(presetLabel);
  const select = documentRef.createElement("select");
  select.setAttribute("class", "b3-select");
  select.setAttribute("data-color-scheme", "preset");
  select.setAttribute("aria-label", t("settings.colorScheme.preset"));
  for (const preset of presets) {
    const option = documentRef.createElement("option");
    option.value = preset;
    option.textContent = t(`settings.colorScheme.preset.${preset}`);
    select.append(option);
  }
  select.value = store.get().preset;
  select.setAttribute("style", "width:240px;max-width:60%;");
  presetRow.append(select);
  const table = documentRef.createElement("div");
  table.setAttribute("data-color-scheme-table", "1");
  table.setAttribute("style", "display:flex;flex-direction:column;width:100%;border:1px solid var(--b3-border-color);border-radius:6px;overflow:hidden;");
  const status = statusOf(documentRef);
  const opacity = documentRef.createElement("input");
  opacity.type = "number";
  opacity.min = "0.1";
  opacity.max = "1";
  opacity.step = "0.05";
  opacity.value = String(store.get().ghostOpacity);
  opacity.setAttribute("class", "b3-text-field");
  opacity.setAttribute("data-color-scheme", "ghostOpacity");
  opacity.setAttribute("aria-label", t("settings.colorScheme.ghostOpacity"));
  const controls = new Map<string, HTMLInputElement>();
  const previews = new Map<string, HTMLElement>();
  for (const token of colorSchemeTokenRows) {
    const input = documentRef.createElement("input");
    input.type = "color";
    input.setAttribute("data-color-scheme", token.key);
    input.setAttribute("aria-label", t(token.labelKey));
    input.setAttribute("style", "display:none;width:34px;height:24px;padding:0;border:1px solid var(--b3-border-color);border-radius:4px;");
    const swatch = documentRef.createElement("span");
    swatch.setAttribute("data-color-scheme-swatch", token.key);
    swatch.setAttribute("style", "display:inline-block;width:34px;height:24px;border:1px solid var(--b3-border-color);border-radius:4px;box-sizing:border-box;");
    previews.set(token.key, swatch);
    const value = store.get()[token.key];
    input.value = /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#1f2328";
    controls.set(token.key, input);
    const holder = documentRef.createElement("span");
    holder.setAttribute("style", "display:inline-flex;align-items:center;gap:4px;");
    holder.append(swatch, input);
    table.append(row(documentRef, t(token.labelKey), holder));
  }
  table.append(row(documentRef, t("settings.colorScheme.ghostOpacity"), opacity));
  const editorBox = documentRef.createElement("div");
  const linked = documentRef.createElement("div");
  const manual = documentRef.createElement("div");
  const editorStatus = statusOf(documentRef);
  const field = (key: keyof EditorColors, control: HTMLInputElement | HTMLSelectElement, parent = editorBox) => {
    const title = t(`settings.colorScheme.editor.${key}`);
    control.setAttribute("data-color-scheme", "editor." + key);
    control.setAttribute("aria-label", title);
    parent.append(row(documentRef, title, control));
    control.addEventListener("change", () => {
      const value = control.type === "checkbox" ? (control as HTMLInputElement).checked : control.value;
      write({ editor: { ...(store.get().editor ?? editorDefaults), [key]: value } });
    });
  };
  const toggle = (key: "follow" | "activeLine") => {
    const input = documentRef.createElement("input");
    input.type = "checkbox";
    input.className = "b3-switch";
    field(key, input);
    return input;
  };
  const picker = (key: "light" | "dark" | "fixed") => {
    const picker = documentRef.createElement("select");
    picker.className = "b3-select";
    picker.style.maxWidth = "min(52vw, 240px)";
    for (const [id, palette] of Object.entries(editorPalettes)) {
      const option = documentRef.createElement("option");
      option.value = id;
      option.textContent = palette.name;
      picker.append(option);
    }
    field(key, picker, key === "fixed" ? manual : linked);
    return picker;
  };
  const follow = toggle("follow");
  const light = picker("light"), dark = picker("dark"), fixed = picker("fixed");
  editorBox.append(linked, manual);
  const activeLine = toggle("activeLine");
  editorBox.append(editorStatus);
  const sync = () => {
    const scheme = store.get();
    const editor = scheme.editor ?? editorDefaults;
    follow.checked = editor.follow;
    linked.hidden = !editor.follow;
    manual.hidden = editor.follow;
    light.value = editor.light;
    dark.value = editor.dark;
    fixed.value = editor.fixed;
    activeLine.checked = editor.activeLine;
    select.value = scheme.preset;
    opacity.value = String(scheme.ghostOpacity);
    for (const token of colorSchemeTokenRows) {
      const input = controls.get(token.key)!;
      const value = scheme[token.key];
      input.disabled = scheme.preset !== "custom";
      input.value = /^#[0-9a-fA-F]{6}$/.test(value) ? value : "#1f2328";
      input.setAttribute("style", `display:${scheme.preset === "custom" ? "inline-block" : "none"};width:34px;height:24px;padding:0;border:1px solid var(--b3-border-color);border-radius:4px;`);
      const swatch = previews.get(token.key)!;
      swatch.setAttribute("style", `display:${scheme.preset === "custom" ? "none" : "inline-block"};width:34px;height:24px;border:1px solid var(--b3-border-color);border-radius:4px;box-sizing:border-box;background:${value === "transparent" ? "transparent" : value};`);
      swatch.setAttribute("title", value);
    }
  };
  box.append(presetRow, table, status);
  const write = (patch: Partial<ColorScheme>) => {
    const feedback = patch.editor ? editorStatus : status;
    feedback.textContent = t("common.saving");
    void store.update(patch).then((result) => {
      feedback.textContent = result.ok ? (result.draft ? "" : t("common.saved")) : t("common.saveFailed", { reason: "reason" in result ? result.reason : "unknown" });
      sync();
    });
  };
  select.addEventListener("change", () => {
    const preset = (presets as readonly string[]).includes(select.value) ? select.value as ColorSchemePreset : "auto";
    if (preset === "custom") {
      // 从当前可见预设继承具体色值，custom 输入框才有意义。
      const current = store.get();
      write({ preset: "custom", fill: current.fill.startsWith("var(") ? "#1f2328" : current.fill,
        stroke: current.stroke.startsWith("var(") ? "#1f2328" : current.stroke,
        background: current.background === "transparent" ? "#ffffff" : current.background,
        error: current.error.startsWith("var(") ? "#d32f2f" : current.error,
        warning: current.warning.startsWith("var(") ? "#9a6700" : current.warning,
        muted: current.muted.startsWith("var(") ? "#6b7280" : current.muted,
        hover: current.hover.startsWith("var(") ? colorSchemePresets.light.hover : current.hover });
      return;
    }
    write({ ...colorSchemePresets[preset as Exclude<ColorSchemePreset, "custom">], preset });
  });
  for (const token of colorSchemeTokenRows) {
    controls.get(token.key)!.addEventListener("change", () => write({ preset: "custom", [token.key]: controls.get(token.key)!.value }));
  }
  opacity.addEventListener("change", () => {
    const value = Number(opacity.value);
    write({ ghostOpacity: Number.isFinite(value) ? Math.min(1, Math.max(0.1, value)) : store.get().ghostOpacity });
  });
  sync();
  return [{
    title: t("settings.colorScheme.editor.title"),
    description: t("settings.colorScheme.editor.description"),
    element: editorBox,
    syncPreview: sync,
  }, {
    title: t("settings.colorScheme.title"),
    description: t("settings.colorScheme.description"),
    element: box,
    syncPreview: sync,
  }];
}
