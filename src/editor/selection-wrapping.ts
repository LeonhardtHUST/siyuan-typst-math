import { findMatchingBracket } from "../features/formula-editor/brackets.ts";

export type SelectionDirection = "forward" | "backward" | "none";

export type SelectionWrapPairs = {
  [key: string]: string;
};

export type SelectionWrapInput = {
  value: string;
  selectionStart: number;
  selectionEnd: number;
  selectionDirection?: SelectionDirection;
  key: string;
  code?: string;
  shiftKey?: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  keyCode?: number;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  readOnly?: boolean;
  disabled?: boolean;
  pairs?: SelectionWrapPairs;
};

export type SelectionWrapPlan = {
  from: number;
  to: number;
  text: string;
  expectedValue: string;
  selectionStart: number;
  selectionEnd: number;
  selectionDirection: SelectionDirection;
};

export type SelectionWrapFailureReason =
  | "exec-command-unavailable"
  | "exec-command-rejected"
  | "exec-command-threw"
  | "focus-failed"
  | "stale-selection"
  | "value-mismatch"
  | "target-unavailable";

export type SelectionWrapFailure = {
  reason: SelectionWrapFailureReason;
  expectedValue: string;
  actualValue: string;
  plan: SelectionWrapPlan;
};

export type SelectionWrappingOptions = {
  skip?: (start: number, end: number) => boolean;
  onFailure?: (failure: SelectionWrapFailure) => void;
  insertText?: (textarea: HTMLTextAreaElement, text: string) => boolean;
  pairs?: SelectionWrapPairs;
};

export type SelectionWrappingController = {
  dispose: () => void;
};

export const defaultSelectionWrapPairs: SelectionWrapPairs = Object.freeze({
  "(": ")",
  "[": "]",
  "{": "}",
  "<": ">",
  '"': '"',
  "|": "|",
});

const highSurrogateMin = 0xd800;
const highSurrogateMax = 0xdbff;
const lowSurrogateMin = 0xdc00;
const lowSurrogateMax = 0xdfff;

const splitsSurrogatePair = (value: string, index: number): boolean => {
  if (index <= 0 || index >= value.length) return false;
  const before = value.charCodeAt(index - 1);
  const after = value.charCodeAt(index);
  return (
    before >= highSurrogateMin &&
    before <= highSurrogateMax &&
    after >= lowSurrogateMin &&
    after <= lowSurrogateMax
  );
};

const normalizeDirection = (
  direction: SelectionDirection | undefined,
): SelectionDirection => {
  if (direction === "forward" || direction === "backward") return direction;
  return "none";
};

export const planSelectionWrap = (
  input: SelectionWrapInput,
): SelectionWrapPlan | null => {
  if (typeof input.value !== "string") return null;
  if (typeof input.key !== "string" || input.key.length !== 1) return null;
  if (input.readOnly === true || input.disabled === true) return null;
  if (input.isComposing === true || input.keyCode === 229) return null;
  if (input.ctrlKey === true || input.metaKey === true || input.altKey === true) {
    return null;
  }
  const from = input.selectionStart;
  const to = input.selectionEnd;
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to)) return null;
  if (from < 0 || to > input.value.length || from >= to) return null;
  if (splitsSurrogatePair(input.value, from)) return null;
  if (splitsSurrogatePair(input.value, to)) return null;
  const pairs = input.pairs ?? defaultSelectionWrapPairs;
  if (!Object.prototype.hasOwnProperty.call(pairs, input.key)) return null;
  const close = pairs[input.key];
  if (typeof close !== "string" || close.length === 0) return null;
  const selected = input.value.slice(from, to);
  const open = input.key;
  const text = `${open}${selected}${close}`;
  const selectionStart = from + open.length;
  const selectionEnd = selectionStart + selected.length;
  return {
    from,
    to,
    text,
    expectedValue: `${input.value.slice(0, from)}${text}${input.value.slice(to)}`,
    selectionStart,
    selectionEnd,
    selectionDirection: normalizeDirection(input.selectionDirection),
  };
};

// Unlike <, > and |, these cannot be comparison or relation operators.
const brackets = new Map([["(", ")"], ["[", "]"], ["{", "}"]]);
const openingBrackets = new Map([...brackets].map(([open, close]) => [close, open]));

// Shift+[ produces { on common layouts. The selected opener disambiguates
// square and curly brackets; prefer the actual character on other layouts.
const unwrapKeys = new Map([
  ["(", ["9", "Digit9"]], ["[", ["{", "BracketLeft"]], ["{", ["[", "BracketLeft"]],
  ["<", [",", "Comma"]], ['"', ["'", "Quote"]], ["|", ["\\", "Backslash"]],
]);

function escapedAt(value: string, at: number): boolean {
  let count = 0;
  while (value[at - count - 1] === "\\") count++;
  return count % 2 !== 0;
}

function planUnwrap(input: SelectionWrapInput, skipAt?: SelectionWrappingOptions["skip"]): SelectionWrapPlan | null {
  const { value, selectionStart: from, selectionEnd: to, key, code } = input;
  if (!input.shiftKey || input.repeat || (input.ctrlKey && input.metaKey)) return null;
  if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 0 || to > value.length || to - from < 2) return null;
  const open = value[from];
  const close = (input.pairs ?? defaultSelectionWrapPairs)[open];
  const keys = unwrapKeys.get(open);
  if (!keys || !close || value[to - 1] !== close) return null;
  if (key !== open && key !== keys[0] && code !== keys[1]) return null;
  if (escapedAt(value, from) || skipAt?.(from, to)) return null;
  const selected = value.slice(from, to);
  if (brackets.has(open)) {
    const pair = findMatchingBracket(selected, 0);
    if (!pair.matched || pair.to !== selected.length - 1) return null;
  } else {
    // Don't strip the ends of two adjacent strings, absolute values or angles.
    let depth = 1;
    for (let i = 1; i < selected.length; i++) {
      if (selected[i] === "\\") { i++; continue; }
      if (selected[i] === close) {
        if (--depth === 0 && i !== selected.length - 1) return null;
      } else if (selected[i] === open) depth++;
    }
    if (depth !== 0) return null;
  }
  const text = selected.slice(1, -1);
  return {
    from, to, text, expectedValue: value.slice(0, from) + text + value.slice(to),
    selectionStart: from, selectionEnd: to - 2,
    selectionDirection: normalizeDirection(input.selectionDirection),
  };
}

export function planBracketEdit(
  input: SelectionWrapInput, skipAt?: SelectionWrappingOptions["skip"],
): SelectionWrapPlan | null {
  const { value, key, selectionStart: at, selectionEnd: end } = input;
  if (input.isComposing || input.keyCode === 229 || input.altKey || input.readOnly || input.disabled) return null;
  if (input.ctrlKey || input.metaKey) return planUnwrap(input, skipAt);
  if (at !== end) {
    const wrap = planSelectionWrap(input);
    return wrap && !skipAt?.(at, end) ? wrap : null;
  }
  if (!Number.isSafeInteger(at) || at < 0 || at > value.length) return null;
  const left = value[at - 1];
  const right = value[at];
  const remove = key === "Backspace" || key === "Delete";
  const skip = key === right && openingBrackets.has(key);
  const open = remove ? left : skip ? openingBrackets.get(key)! : key;
  const close = brackets.get(open);
  if (!close || (input.pairs && input.pairs[open] !== close)) return null;
  if (remove && close !== right) return null;
  if (!remove && !skip && right && !/[\s,;:)\]}]/.test(right)) return null;
  if (splitsSurrogatePair(value, at)) return null;

  const from = remove ? at - 1 : at;
  const to = remove ? at + 1 : at;
  // Check outside the delimiters so text(...) can still be closed or erased.
  if (escapedAt(value, from)) return null;
  const check = skip ? at + 1 : from;
  if (skipAt?.(check, check)) return null;
  if (skip) {
    const pair = findMatchingBracket(value, at + 1);
    if (!pair.matched || pair.to !== at) return null;
  }
  const text = remove || skip ? "" : open + close;
  const caret = remove ? from : at + 1;
  return {
    from, to, text, expectedValue: value.slice(0, from) + text + value.slice(to),
    selectionStart: caret, selectionEnd: caret, selectionDirection: "none",
  };
}

type ExecCommand = (
  commandId: string,
  showUI?: boolean,
  value?: string,
) => boolean;

const resolveExecCommand = (target: HTMLTextAreaElement): ExecCommand | null => {
  const ownerDocument = target.ownerDocument;
  if (!ownerDocument || typeof ownerDocument.execCommand !== "function") {
    return null;
  }
  return ownerDocument.execCommand.bind(ownerDocument);
};

const isTargetUnusable = (target: HTMLTextAreaElement): boolean =>
  target.readOnly === true ||
  target.disabled === true ||
  target.isConnected === false;

const controllers = new WeakMap<
  HTMLTextAreaElement,
  SelectionWrappingController
>();

export const installSelectionWrapping = (
  textarea: HTMLTextAreaElement,
  options: SelectionWrappingOptions = {},
): SelectionWrappingController => {
  const existing = controllers.get(textarea);
  if (existing) return existing;

  let composing = false;
  let disposed = false;

  const report = (
    reason: SelectionWrapFailureReason,
    plan: SelectionWrapPlan,
    actualValue: string,
  ): void => {
    if (typeof options.onFailure !== "function") return;
    try {
      options.onFailure({
        reason,
        expectedValue: plan.expectedValue,
        actualValue,
        plan,
      });
    } catch {
      return;
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (disposed) return;
    if (event.defaultPrevented === true) return;
    if (isTargetUnusable(textarea)) return;
    const start = textarea.selectionStart;
    const end = textarea.selectionEnd;
    const collapsed = start === end;
    const target = textarea;
    const before = target.value;
    const plan = planBracketEdit({
      value: before,
      selectionStart: start,
      selectionEnd: end,
      selectionDirection: target.selectionDirection,
      key: event.key,
      code: event.code,
      shiftKey: event.shiftKey,
      repeat: event.repeat,
      isComposing: composing || event.isComposing === true,
      keyCode: event.keyCode,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      altKey: event.altKey,
      readOnly: target.readOnly,
      disabled: target.disabled,
      pairs: options.pairs,
    }, options.skip);
    if (!plan) return;
    if (event.ctrlKey || event.metaKey) event.stopPropagation();
    if (collapsed && plan.expectedValue === before) {
      event.preventDefault();
      target.setSelectionRange(plan.selectionStart, plan.selectionEnd);
      return;
    }
    // If native editing is unavailable leave ordinary typing/deletion intact.
    if (!collapsed) event.preventDefault();
    let focusFailed = false;
    if (typeof target.focus === "function") {
      try {
        target.focus();
      } catch {
        focusFailed = true;
      }
    }
    if (focusFailed) {
      report("focus-failed", plan, target.value);
      return;
    }
    if (
      target.value !== before ||
      target.selectionStart !== start ||
      target.selectionEnd !== end ||
      isTargetUnusable(target)
    ) {
      report("stale-selection", plan, target.value);
      return;
    }
    const injected = options.insertText;
    let command: ExecCommand | null = null;
    if (typeof injected !== "function") {
      command = resolveExecCommand(target);
      if (!command) {
        report("exec-command-unavailable", plan, target.value);
        return;
      }
    }
    let applied = false;
    let threw = false;
    try {
      if (collapsed && !plan.text) target.setSelectionRange(plan.from, plan.to);
      applied =
        typeof injected === "function"
          ? injected(target, plan.text) === true
          : typeof command === "function" && command(plan.text ? "insertText" : "delete", false, plan.text) === true;
    } catch {
      threw = true;
    }
    const completed = target.value === plan.expectedValue;
    if (collapsed) {
      if (target.value !== before) event.preventDefault();
      else if (!plan.text) target.setSelectionRange(start, end);
    }
    if (!applied && !completed) {
      if (target.value !== before) {
        report("value-mismatch", plan, target.value);
      } else if (threw) {
        report("exec-command-threw", plan, target.value);
      } else {
        report("exec-command-rejected", plan, target.value);
      }
      return;
    }
    if (!completed) {
      report("value-mismatch", plan, target.value);
      return;
    }
    if (isTargetUnusable(target)) {
      report("target-unavailable", plan, target.value);
      return;
    }
    target.setSelectionRange(
      plan.selectionStart,
      plan.selectionEnd,
      plan.selectionDirection,
    );
  };

  const onCompositionStart = (): void => {
    composing = true;
  };

  const onCompositionEnd = (): void => {
    composing = false;
  };

  const onBlur = (): void => {
    composing = false;
  };

  const controller: SelectionWrappingController = {
    dispose: (): void => {
      if (disposed) return;
      disposed = true;
      composing = false;
      if (controllers.get(textarea) === controller) {
        controllers.delete(textarea);
      }
      textarea.removeEventListener("keydown", onKeyDown);
      textarea.removeEventListener("compositionstart", onCompositionStart);
      textarea.removeEventListener("compositionend", onCompositionEnd);
      textarea.removeEventListener("blur", onBlur);
    },
  };

  textarea.addEventListener("keydown", onKeyDown);
  textarea.addEventListener("compositionstart", onCompositionStart);
  textarea.addEventListener("compositionend", onCompositionEnd);
  textarea.addEventListener("blur", onBlur);
  controllers.set(textarea, controller);
  return controller;
};
