import type { Placeholder, SnippetExpansion } from "./snippets.ts";

const maxDepth = 8;

type Frame = Readonly<{
  index: number;
  slots: readonly Placeholder[];
  end: number;
}>;

export type DraftSnippetSession = Readonly<{ text: string; frames: readonly Frame[] }>;
export type DraftSnippetStep = Readonly<{
  session: DraftSnippetSession | null;
  from: number;
  to: number;
}>;

const validRange = (length: number, from: number, to: number) =>
  Number.isSafeInteger(from) && Number.isSafeInteger(to) && 0 <= from && from <= to && to <= length;

export const activeDraftSlot = (session: DraftSnippetSession | null): Placeholder | undefined => {
  const frame = session?.frames.at(-1);
  return frame?.slots[frame.index];
};

export const draftSlotContains = (session: DraftSnippetSession | null, text: string, from: number, to: number): boolean => {
  const slot = activeDraftSlot(session);
  return session?.text === text && slot !== undefined && validRange(text.length, from, to) &&
    slot.from <= from && to <= slot.to;
};

/** Rebase absolute UTF-16 ranges only when all bytes outside the active slot are unchanged. */
export function rebaseDraftSnippet(session: DraftSnippetSession | null, next: string): DraftSnippetSession | null {
  if (session === null) return null;
  const slot = activeDraftSlot(session);
  if (slot === undefined) return null;
  if (session.text === next) return session;
  const prefix = session.text.slice(0, slot.from), suffix = session.text.slice(slot.to);
  if (next.length < prefix.length + suffix.length || !next.startsWith(prefix) || !next.endsWith(suffix)) return null;
  const delta = next.length - session.text.length;
  return { text: next, frames: session.frames.map(frame => ({
    ...frame,
    end: frame.end + delta,
    slots: frame.slots.map((range, index) => index < frame.index ? range : index === frame.index
      ? { ...range, to: range.to + delta }
      : { ...range, from: range.from + delta, to: range.to + delta }),
  })) };
}

export function insertDraftSnippet(
  before: string,
  from: number,
  to: number,
  expansion: SnippetExpansion,
  previous: DraftSnippetSession | null,
): Readonly<{ text: string; selection: DraftSnippetStep }> | null {
  if (!validRange(before.length, from, to) || expansion.text.length === 0) return null;
  let last = 0;
  for (const slot of expansion.placeholders) {
    if (!validRange(expansion.text.length, slot.from, slot.to) || slot.from < last || slot.from === slot.to) return null;
    last = slot.to;
  }
  const nested = draftSlotContains(previous, before, from, to);
  if (nested && (previous?.frames.length ?? 0) >= maxDepth) return null;
  const text = before.slice(0, from) + expansion.text + before.slice(to);
  const parent = nested ? rebaseDraftSnippet(previous, text) : null;
  if (expansion.placeholders.length === 0) {
    const end = from + expansion.text.length;
    return { text, selection: { session: parent, from: end, to: end } };
  }
  const frame: Frame = { index: 0, end: from + expansion.text.length, slots: expansion.placeholders.map(slot => ({
    ...slot, from: slot.from + from, to: slot.to + from,
  })) };
  return { text, selection: {
    session: { text, frames: [...(parent?.frames ?? []), frame] },
    from: frame.slots[0].from,
    to: frame.slots[0].to,
  } };
}

/** No wraparound trap. Tab after the last slot moves to the end once; the next Tab leaves the field. */
export function moveDraftSnippet(session: DraftSnippetSession, direction: 1 | -1): DraftSnippetStep | null {
  for (let depth = session.frames.length - 1; depth >= 0; depth -= 1) {
    const frame = session.frames[depth];
    const index = frame.index + direction;
    const slot = frame.slots[index];
    if (slot === undefined) continue;
    return { from: slot.from, to: slot.to, session: {
      text: session.text, frames: [...session.frames.slice(0, depth), { ...frame, index }],
    } };
  }
  if (direction < 0 || session.frames.length === 0) return null;
  const end = session.frames[0].end;
  return { session: null, from: end, to: end };
}
