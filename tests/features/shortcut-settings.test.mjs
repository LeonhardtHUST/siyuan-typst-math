import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultShortcuts,
  eventToShortcut,
  findShortcutsForPlatform,
  matchesShortcut,
  normalizeShortcut,
  shortcutHint,
} from "../../src/features/settings/shortcut-settings.ts";

test("shortcut parser normalizes modifiers, aliases and clears empty values", () => {
  assert.equal(normalizeShortcut(defaultShortcuts.exportImage), "Ctrl+Alt+D");
  assert.equal(normalizeShortcut(defaultShortcuts.pin), "Ctrl+Alt+P");
  assert.equal(normalizeShortcut(defaultShortcuts.close), "Escape");
  assert.equal(normalizeShortcut("alt+ctrl+d"), "Ctrl+Alt+D");
  assert.equal(normalizeShortcut("cmd+option+p"), "Alt+Meta+P");
  assert.equal(normalizeShortcut("esc"), "Escape");
  assert.equal(normalizeShortcut("Control+Alt+KeyD"), "");
  assert.equal(normalizeShortcut(""), "");
  assert.equal(normalizeShortcut("Ctrl+"), "");
});

test("keyboard events match only the exact configured combination", () => {
  const event = { key: "d", ctrlKey: true, altKey: true };
  assert.equal(eventToShortcut(event), "Ctrl+Alt+D");
  assert.equal(matchesShortcut(event, "Ctrl+Alt+D"), true);
  assert.equal(matchesShortcut(event, "Ctrl+D"), false);
  assert.equal(matchesShortcut({ key: "Escape" }, "Escape"), true);
  assert.equal(matchesShortcut({ key: "Escape", ctrlKey: true }, "Escape"), false);
  assert.equal(matchesShortcut({ key: "Shift" }, "Shift"), false);
});

test("hover hint appends the normalized shortcut only when configured", () => {
  assert.equal(shortcutHint("关闭", "esc"), "关闭 (Escape)");
  assert.equal(shortcutHint("导出", "Ctrl+Alt+D"), "导出 (Ctrl+Alt+D)");
  assert.equal(shortcutHint("关闭", ""), "关闭");
});

test("formula search follows VS Code defaults by platform, including Option-modified keyboard layouts", () => {
  assert.deepEqual(findShortcutsForPlatform("Linux x86_64"), {find: "Ctrl+F", replace: "Ctrl+H"});
  assert.deepEqual(findShortcutsForPlatform("Win32"), {find: "Ctrl+F", replace: "Ctrl+H"});
  const mac = findShortcutsForPlatform("MacIntel");
  assert.equal(matchesShortcut({key:"f", metaKey:true}, mac.find), true);
  assert.equal(matchesShortcut({key:"ƒ", code:"KeyF", metaKey:true, altKey:true}, mac.replace), true);
  assert.equal(defaultShortcuts.find, findShortcutsForPlatform(globalThis.navigator?.platform).find);
  assert.equal(defaultShortcuts.replace, findShortcutsForPlatform(globalThis.navigator?.platform).replace);
});
