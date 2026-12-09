/**
 * 把 `applyTab` / `applyShiftTab` 的结果写回宿主的原生 textarea。
 *
 * 与候选确认（走 `execCommand`，让浏览器记撤销）不同，缩进编辑是整段替换，
 * `execCommand("insertText")` 无法表达多行选区的改写，因此这里直接写 value、
 * 设置选区，再派发一个合成的 `input` 事件，让宿主与高亮层照常同步。
 */
import type { IndentEdit } from "./indent-policy.ts";

const buildInputEvent = (textarea: HTMLTextAreaElement): Event | null => {
  const doc = textarea.ownerDocument as Document | null | undefined;
  const view = doc?.defaultView as (Window & typeof globalThis) | null | undefined;
  const init = { bubbles: true };
  try {
    const InputEventCtor = view?.InputEvent as
      | (new (type: string, init?: EventInit) => Event)
      | undefined;
    if (typeof InputEventCtor === "function") {
      return new InputEventCtor("input", init);
    }
    const EventCtor = view?.Event as
      | (new (type: string, init?: EventInit) => Event)
      | undefined;
    if (typeof EventCtor === "function") {
      return new EventCtor("input", init);
    }
  } catch {
    return null;
  }
  try {
    if (typeof doc?.createEvent === "function") {
      const event = doc.createEvent("Event");
      event.initEvent("input", true, false);
      return event;
    }
  } catch {
    return null;
  }
  return null;
};

/**
 * 应用一次缩进编辑：聚焦 → 写 value → 设置选区 → 派发合成 `input`。
 * 返回是否已写入 value；选区设置失败时也保留已写入的文本（与原生输入一致）。
 */
export function commitIndentEdit(
  textarea: HTMLTextAreaElement,
  edit: IndentEdit,
): boolean {
  if (!textarea || typeof textarea.value !== "string") {
    return false;
  }
  const source = textarea.value;
  if (
    edit.from < 0 ||
    edit.to < edit.from ||
    edit.to > source.length
  ) {
    return false;
  }
  try {
    textarea.focus();
  } catch {
    // 焦点只是尽力而为；按键本就来自该 textarea。
  }
  textarea.value = `${source.slice(0, edit.from)}${edit.insert}${source.slice(edit.to)}`;
  try {
    textarea.setSelectionRange(edit.selectionFrom, edit.selectionTo);
  } catch {
    // 浏览器会自行钳制；替身 DOM 可能没有该方法。
  }
  const event = buildInputEvent(textarea);
  if (event) {
    try {
      textarea.dispatchEvent(event);
    } catch {
      // 监听器异常不应中断缩进编辑本身。
    }
  }
  return true;
}
