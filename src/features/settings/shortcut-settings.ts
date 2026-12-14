/**
 * 公式编辑器快捷键的纯解析/匹配层。
 *
 * 存储格式固定为 `Ctrl+Alt+D` 这类可读字符串；空字符串表示未设置。
 * 这里不碰 DOM，事件到组合键的转换由调用方传入最小按键字段。
 */
export type ShortcutKeyEvent = Readonly<{
  key: string;
  code?: string;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  metaKey?: boolean;
}>;

export type ShortcutDefaults = Readonly<{
  find: string;
  replace: string;
  exportImage: string;
  pin: string;
  close: string;
}>;

export const defaultShortcuts: ShortcutDefaults = Object.freeze({
  ...findShortcutsForPlatform(globalThis.navigator?.platform),
  exportImage: "Ctrl+Alt+D",
  pin: "Ctrl+Alt+P",
  close: "Escape",
});

export function findShortcutsForPlatform(platform = ""): Pick<ShortcutDefaults, "find" | "replace"> {
  return /^Mac/i.test(platform)
    ? { find: "Meta+F", replace: "Alt+Meta+F" }
    : { find: "Ctrl+F", replace: "Ctrl+H" };
}

const modifierOrder = ["Ctrl", "Alt", "Shift", "Meta"] as const;

const keyAliases: Readonly<Record<string, string>> = Object.freeze({
  esc: "Escape",
  escape: "Escape",
  space: "Space",
  spacebar: "Space",
  enter: "Enter",
  return: "Enter",
  tab: "Tab",
  backspace: "Backspace",
  delete: "Delete",
  del: "Delete",
  up: "ArrowUp",
  down: "ArrowDown",
  left: "ArrowLeft",
  right: "ArrowRight",
  arrowup: "ArrowUp",
  arrowdown: "ArrowDown",
  arrowleft: "ArrowLeft",
  arrowright: "ArrowRight",
  home: "Home",
  end: "End",
  pageup: "PageUp",
  pagedown: "PageDown",
});

const isModifierKey = (value: string): boolean =>
  modifierOrder.includes(value as (typeof modifierOrder)[number]);

const normalizeKey = (value: string): string | null => {
  const raw = value.trim();
  if (raw.length === 0) return null;
  const alias = keyAliases[raw.toLowerCase()];
  if (alias !== undefined) return alias;
  if (/^[a-z]$/i.test(raw)) return raw.toUpperCase();
  if (/^[0-9]$/.test(raw)) return raw;
  if (/^F(?:[1-9]|1[0-2])$/i.test(raw)) return raw.toUpperCase();
  return null;
};

/** 把用户存储值归一为 `Ctrl+Alt+D` / `Escape`；无法识别返回空串。 */
export function normalizeShortcut(value: unknown): string {
  if (typeof value !== "string") return "";
  const parts = value.split("+").map((part) => part.trim()).filter(Boolean);
  if (parts.length === 0) return "";
  const modifiers = new Set<string>();
  let key: string | null = null;
  for (const part of parts) {
    const lower = part.toLowerCase();
    const normalized = lower === "control" || lower === "ctrl" ? "Ctrl"
      : lower === "cmd" || lower === "command" || lower === "meta" ? "Meta"
      : lower === "option" || lower === "alt" ? "Alt"
      : lower === "shift" ? "Shift"
      : part;
    if (isModifierKey(normalized)) {
      modifiers.add(normalized);
      continue;
    }
    const normalizedKey = normalizeKey(normalized);
    if (normalizedKey === null || key !== null) return "";
    key = normalizedKey;
  }
  if (key === null) return "";
  return [...modifierOrder.filter((modifier) => modifiers.has(modifier)), key].join("+");
}

/** 读取键盘事件；只有修饰键时返回空串，交给调用方忽略。 */
export function eventToShortcut(event: ShortcutKeyEvent): string {
  const key = normalizeKey(event.key) ?? (event.code?.startsWith("Key") ? event.code.slice(3) : null);
  if (key === null) return "";
  const modifiers = [
    event.ctrlKey === true ? "Ctrl" : "",
    event.altKey === true ? "Alt" : "",
    event.shiftKey === true ? "Shift" : "",
    event.metaKey === true ? "Meta" : "",
  ].filter(Boolean);
  return [...modifiers, key].join("+");
}

/** 事件是否匹配已归一化的快捷键；空快捷键永远不匹配。 */
export function matchesShortcut(event: ShortcutKeyEvent, shortcut: string): boolean {
  const expected = normalizeShortcut(shortcut);
  if (expected.length === 0) return false;
  return eventToShortcut(event) === expected;
}

/** 工具栏 title/aria-label 右侧追加的提示；空快捷键不追加。 */
export function shortcutHint(label: string, shortcut: string): string {
  const normalized = normalizeShortcut(shortcut);
  return normalized.length === 0 ? label : `${label} (${normalized})`;
}

export function isRecordingModifier(event: ShortcutKeyEvent): boolean {
  return ["Control", "Alt", "Shift", "Meta"].includes(event.key) ||
    (event.key === "Unidentified" && event.code !== undefined && /^(Control|Alt|Shift|Meta)/.test(event.code));
}
