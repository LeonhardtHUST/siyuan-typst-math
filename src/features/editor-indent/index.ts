export {
  applyShiftTab,
  applyTab,
  defaultIndentOptions,
  indentColumnsOf,
  indentUnit,
  nextTabStop,
  normalizeIndentOptions,
  type IndentEdit,
  type IndentMode,
  type IndentOptions,
} from "./indent-policy.ts";
export {
  computeIndentGuides,
  installIndentGuides,
  maxIndentGuideLines,
  maxIndentGuides,
  type IndentGuide,
  type IndentGuides,
  type IndentGuidesOptions,
} from "./indent-guides.ts";
export { commitIndentEdit } from "./textarea-indent.ts";
