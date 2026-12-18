import type { HistorySettings } from "../settings/history-settings.ts";
import type { SessionHistory } from "./ui.ts";
import { captureKey, type HistoryCaptureRequest } from "./capture.ts";

type Limits = Pick<HistorySettings, "undoSteps" | "undoMemoryMiB" | "undoMergeMs">;
type State = { value: string; start: number; end: number; origin: "edit" | "checkpoint" | "document" };
type Timeline = { states: State[]; current: number; bytes: number; refresh?: () => void };
type Session = SessionHistory & { fill(source: string): void; rebase(): void; dispose(finalKey?: string): void };
const bytes = (state: State) => 128 + state.value.length * 2;

export function sessionKey(request: HistoryCaptureRequest | null) {
  if (!request) return;
  if (request.display === "block") return captureKey(request);
  // A slot alone can refer to a different atom after a paragraph edit.
  if (request.context.inlineSiblings !== undefined)
    return JSON.stringify([captureKey(request), request.context.inlineSiblings]);
}

// Closed editors retain only bounded plain data. Never retain the editor,
// its document or its event handlers as part of the undo cache.
export function createFormulaSessions(limits: Limits) {
  const saved = new Map<string, Timeline>();
  const active = new Map<HTMLTextAreaElement, Session>();
  const recent = new Set<Timeline>();
  let total = 0;
  const reset = (line: Timeline) => {
    total -= line.bytes;
    line.states.length = line.bytes = 0;
    line.current = -1;
    recent.delete(line);
  };
  function trim(line: Timeline) {
    const max = limits.undoMemoryMiB * 1024 * 1024;
    while (line.states.length && (line.states.length > limits.undoSteps + 1 || total > max || !limits.undoSteps)) {
      // Evict from the end furthest from the cursor, preserving adjacent redo.
      const left = line.current >= line.states.length / 2;
      const removed = left ? line.states.shift()! : line.states.pop()!;
      if (left) line.current--;
      line.bytes -= bytes(removed);
      total -= bytes(removed);
    }
    if (!line.states.length) recent.delete(line);
  }
  function enforce() {
    for (const line of recent) {
      if (total <= limits.undoMemoryMiB * 1024 * 1024) break;
      trim(line);
      line.refresh?.();
    }
  }
  function mount(box: HTMLTextAreaElement, key?: string): Session {
    active.get(box)?.dispose();
    const line: Timeline = (key ? saved.get(key) : undefined) ?? { states: [], current: -1, bytes: 0 };
    if (key) saved.delete(key);
    const listeners = new Set<() => void>();
    line.refresh = () => listeners.forEach(fn => fn());
    let composing = false, restoring = false, disposed = false;
    let lastType = "", lastTime = 0;
    const current = () => line.states[line.current];
    const state = (origin: State["origin"]): State => ({
      value: box.value, start: box.selectionStart, end: box.selectionEnd, origin,
    });
    function push(next: State, merge = false) {
      if (!limits.undoSteps) return;
      if (merge) line.current--;
      for (const removed of line.states.splice(line.current + 1)) {
        line.bytes -= bytes(removed);
        total -= bytes(removed);
      }
      line.current = line.states.push(next) - 1;
      line.bytes += bytes(next);
      total += bytes(next);
      recent.delete(line);
      recent.add(line);
      enforce();
      if (line.states.length > limits.undoSteps + 1) trim(line);
      line.refresh?.();
    }
    // SiYuan may have replayed a document transaction while the panel was
    // closed. Align to a known state without writing anything to the document.
    if (current()?.value !== box.value) {
      const match = line.states.map(item => item.value).lastIndexOf(box.value);
      if (match >= 0) line.current = match;
      else push(state("document"));
    }
    function rememberSelection() {
      const item = current();
      if (!item || item.value !== box.value) return;
      if (item.start !== box.selectionStart || item.end !== box.selectionEnd) lastType = "";
      item.start = box.selectionStart;
      item.end = box.selectionEnd;
    }
    function record(type = "") {
      if (disposed || composing || restoring || !limits.undoSteps || current()?.value === box.value) return;
      const now = Date.now();
      const group = /^(insertText|deleteContentBackward|deleteContentForward)$/.test(type) ? type : "";
      const merge = !!group && group === lastType && limits.undoMergeMs > 0 && now - lastTime <= limits.undoMergeMs &&
        line.current > 0 && line.current === line.states.length - 1;
      push(state("edit"), merge);
      lastTime = now;
      lastType = group;
    }
    const usable = () => !disposed && !composing && !box.disabled && !box.readOnly && box.isConnected;
    function apply(item: State) {
      lastType = "";
      restoring = true;
      try {
        box.value = item.value;
        box.focus({ preventScroll: true });
        box.setSelectionRange(item.start, item.end);
        // Reuse the same render, checkpoint and native save path as typing.
        box.dispatchEvent(new Event("input", { bubbles: true }));
      } finally { restoring = false; }
      line.refresh?.();
    }
    function jump(index: number) {
      if (!usable() || !line.states[index] || index === line.current) return;
      rememberSelection();
      line.current = index;
      apply(current());
    }
    function move(event: Event, redo: boolean) {
      if (!usable() || !limits.undoSteps || !current() || !event.cancelable) return;
      // The empty, newly-created inline editor has its own undo-creation command.
      if (!box.value && line.states.length === 1) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      record();
      jump(line.current + (redo ? 1 : -1));
    }
    function keydown(event: KeyboardEvent) {
      if (event.isComposing || event.keyCode === 229 || event.defaultPrevented ||
          !(event.ctrlKey || event.metaKey) || event.altKey) return;
      const k = event.key.toLowerCase();
      if (k === "z" || (k === "y" && !event.shiftKey)) move(event, event.shiftKey || k === "y");
    }
    function before(event: InputEvent) {
      if (event.defaultPrevented || event.isComposing || composing || restoring) return;
      if (event.inputType === "historyUndo" || event.inputType === "historyRedo")
        move(event, event.inputType === "historyRedo");
      else rememberSelection();
    }
    function input(event: Event) {
      const change = event as InputEvent;
      if (!change.isComposing) record(change.inputType);
    }
    function start() { rememberSelection(); composing = true; }
    function finish() { composing = false; record(); }
    function boundary() { lastType = ""; }
    const events = { keydown, beforeinput: before, input, compositionstart:start, compositionend:finish, blur:boundary };
    for (const [type, fn] of Object.entries(events)) box.addEventListener(type, fn as EventListener, true);
    const session: Session = {
      read: () => line,
      jump,
      rebase() {
        lastType = "";
        if (!current()) push(state("document"));
      },
      subscribe(refresh) { listeners.add(refresh); return () => listeners.delete(refresh); },
      fill(value) {
        if (!usable() || value === box.value) return;
        rememberSelection();
        const item: State = { value, start:value.length, end:value.length, origin:"checkpoint" };
        if (!limits.undoSteps) {
          box.focus();
          box.select();
          if (box.ownerDocument.execCommand?.("insertText", false, value)) return;
        }
        push(item);
        apply(item);
      },
      dispose(finalKey = key) {
        if (disposed) return;
        disposed = true;
        active.delete(box);
        for (const [type, fn] of Object.entries(events)) box.removeEventListener?.(type, fn as EventListener, true);
        listeners.clear();
        delete line.refresh;
        if (!finalKey || line.states.length < 2) { reset(line); return; }
        const prior = saved.get(finalKey);
        if (prior) reset(prior);
        saved.set(finalKey, line);
        while (saved.size > 256) {
          const oldest = saved.keys().next().value!;
          reset(saved.get(oldest)!);
          saved.delete(oldest);
        }
      },
    };
    active.set(box, session);
    return session;
  }
  return {
    mount,
    get: (box: HTMLTextAreaElement) => active.get(box),
    configure(next: Limits) {
      limits = next;
      for (const line of recent) { trim(line); line.refresh?.(); }
      if (!next.undoSteps) saved.clear();
      else for (const session of active.values()) session.rebase();
    },
    clear() {
      saved.clear();
      for (const line of recent) { reset(line); line.refresh?.(); }
      for (const session of active.values()) session.rebase();
    },
  };
}
