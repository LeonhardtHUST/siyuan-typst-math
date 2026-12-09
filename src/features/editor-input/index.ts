/**
 * WP-C 模块出口：`$$` / `￥￥` 快捷建式与符号回退。
 *
 * 接线（src/index.ts，唯一写者）：
 * ```ts
 * const editorInput = installEditorInput(document, {
 *   settings: () => editorSettingsStore.get(),
 *   protyleOf: (root) => protyleRoots.get(root) ?? null,
 *   hostEvents: {
 *     onEditorOpen: (listener) => {
 *       const handler = (event: CustomEvent) => listener(event.detail);
 *       eventBus.on("open-noneditableblock", handler);
 *       return () => eventBus.off("open-noneditableblock", handler);
 *     },
 *   },
 * });
 * ```
 * 本模块不 import 设置模块（选项以最小结构体注入），也不新增依赖。
 */
export {
  installEditorInput,
  type EditorInputController,
  type EditorInputHostEvents,
  type EditorInputOptions,
  type EditorInputSettings,
} from "./installer.ts";

export {
  createSessionRegistry,
  hasEmptyFormulaContent,
  isFormulaSessionValid,
  type FormulaSession,
  type FormulaSessionKind,
  type FormulaSessionOrigin,
  type SessionRegistry,
  type SessionValidityOptions,
} from "./session.ts";

export {
  formulaSessionTtlMs,
  hasOtherContentBeyondShortcut,
  hostBlockSessionGraceMs,
  isImeComposition,
  isShortcutInputType,
  matchTrailingShortcut,
  shortcutSymbolPairs,
  stripZeroWidth,
  type ShortcutSymbols,
} from "./symbol-shortcut.ts";
