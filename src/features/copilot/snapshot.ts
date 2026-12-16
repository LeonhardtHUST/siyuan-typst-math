import { documentModeAttributes, readBlockOverride, readDocumentMode } from "../document-mode/resolve.ts";
import {
  buildEquationOutline, defaultEquationStyle, equationBlockEvents, equationMarkerSource, equationLabelAttribute, equationRefAttribute,
  equationStyleAttribute, formatEquationNumber, parseInlineEquationAnchor, type EquationOutlineEvent, type EquationStyle,
} from "../equation-reference/outline.ts";
import { savedOutlineProjectedTypes } from "../equation-reference/saved-outline.ts";

type Engine = "typst" | "katex";
type Reason = "raw-prefix" | "t-prefix" | "block-attribute" | "doc-attribute" | "doc-marker" | "global-default";
export type SnapshotRow = {
  blockId: string;
  slot: number;
  kind: "block" | "inline";
  source: string;
  engine: Engine;
  reason: Reason;
  label: string | null;
  style: EquationStyle | null;
  number: string | null;
  lineNumbers?: { line: number; label: string; style: EquationStyle; number: string | null }[];
};

const blockIdPattern = /^\d{14}-[a-z0-9]{7}$/;

type RecordNode = Record<string, unknown>;
function record(value: unknown): RecordNode {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid-snapshot");
  return value as RecordNode;
}
function children(node: RecordNode): unknown[] {
  if (node.Children === undefined) return [];
  if (!Array.isArray(node.Children)) throw new Error("invalid-snapshot");
  return node.Children;
}
function asString(value: unknown): string {
  if (typeof value !== "string") throw new Error("invalid-snapshot");
  return value;
}

function properties(node: RecordNode) {
  const attrs = node.Properties === undefined ? {} : record(node.Properties);
  if (attrs.id && attrs.id !== node.ID) throw new Error("ambiguous-block");
  for (const key of [documentModeAttributes.typst, documentModeAttributes.katex, equationLabelAttribute, equationRefAttribute, equationStyleAttribute]) {
    if (attrs[key] !== undefined && asString(attrs[key]).length > 256) throw new Error("over-budget");
  }
  return attrs as Record<string, string | undefined>;
}

// Match the editor's first five top-level blocks, not comments in pasted code or embeds.
function hasMarker(root: RecordNode): boolean {
  for (const child of children(root).slice(0, 5)) {
    const block = record(child);
    if (block.Type === "NodeHTMLBlock") return /<!--\s*typst-math\s*-->/.test(asString(block.Data));
    if (block.Type !== "NodeParagraph") return false;
    let text = "";
    for (const part of children(block)) {
      const node = record(part);
      if (node.Type === "NodeText") text += asString(node.Data ?? "");
      else if (node.Type === "NodeTextMark" && node.TextMarkInlineMathContent === undefined)
        text += asString(node.TextMarkTextContent ?? "").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
      else return false;
    }
    text = text.replace(/[\u200b-\u200d\ufeff]/g, "").trim();
    if (text) return /^<!--\s*typst-math\s*-->$/.test(text);
  }
  return false;
}

function mathContent(node: RecordNode): string {
  const content = children(node).filter(child => record(child).Type === node.Type + "Content");
  if (content.length !== 1) throw new Error("invalid-formula");
  return asString(record(content[0]).Data);
}

/** Parse one saved SiYuan document. Never use IDs of projected blocks or rendered HTML. */
export function parseSnapshot(tree: unknown, documentId: string, mode: "typst-first" | "katex-first") {
  const root = record(tree);
  if (root.Type !== "NodeDocument" || !blockIdPattern.test(documentId) || root.ID !== documentId)
    throw new Error("wrong-document");
  if (mode !== "typst-first" && mode !== "katex-first") throw new Error("invalid-mode");
  const doc = readDocumentMode(properties(root)).mode;
  const marker = doc === "follow" && hasMarker(root);
  const documentEngine: Engine = doc !== "follow" ? doc : marker || mode === "typst-first" ? "typst" : "katex";
  const documentReason: Reason = doc !== "follow" ? "doc-attribute" : marker ? "doc-marker" : "global-default";
  const events: EquationOutlineEvent[] = [];
  const rows: SnapshotRow[] = [];
  const nativeReferences: { blockId: string; targetBlockId: string; slot: number; label?: string }[] = [];
  const referenceSlots = new Map<string, number>();
  const seen = new Set([documentId]);
  const owners = new Map<string, unknown>();
  const slots = new Map<string, number>();
  let count = 0, units = 0;

  function visit(value: unknown, parent: RecordNode | undefined, depth: number) {
    if (++count > 200_000 || depth > 128 || events.length > 4096) throw new Error("over-budget");
    const node = record(value);
    const type = asString(node.Type);
    if (type === "NodeDocument") throw new Error("wrong-document");
    if (savedOutlineProjectedTypes.has(type) || type === "NodeHTMLBlock") return;
    const attrs = properties(node);
    const id = node.ID === undefined ? "" : asString(node.ID);
    if (!id && type === "NodeParagraph") throw new Error("unlocatable");
    if (id) {
      if (!blockIdPattern.test(id) || seen.has(id)) throw new Error("ambiguous-block");
      seen.add(id);
      if (type === "NodeParagraph") owners.set(id, node);
      const ref = attrs[equationRefAttribute];
      if (ref !== undefined) events.push({ kind: "reference", blockId: id, label: ref });
    }
    if (type === "NodeHeading") {
      if (!id || typeof node.HeadingLevel !== "number") throw new Error("invalid-heading");
      events.push({ kind: "heading", blockId: id, level: node.HeadingLevel });
    }
    const marks = type === "NodeTextMark" ? asString(node.TextMarkType ?? "").split(/\s+/) : null;
    const mark = marks?.includes("inline-math");
    if (!mark && node.TextMarkInlineMathContent !== undefined) throw new Error("invalid-formula");
    // Match links.ts exactly. A static ((ID "Typst")) is distinct from a
    // paragraph's label reference and may occur more than once in the same block.
    const targetBlockId = node.TextMarkBlockRefID;
    const anchor = !mark && marks?.includes("block-ref") && node.TextMarkBlockRefSubtype === "s"
      ? parseInlineEquationAnchor(node.TextMarkTextContent) : null;
    if (anchor && typeof targetBlockId === "string" && blockIdPattern.test(targetBlockId) &&
        typeof parent?.ID === "string") {
      if (nativeReferences.length >= 4096) throw new Error("over-budget");
      const blockId = parent.ID;
      const slot = referenceSlots.get(blockId) ?? 0;
      referenceSlots.set(blockId, slot + 1);
      nativeReferences.push({ blockId, targetBlockId, slot, ...(anchor.label ? { label: anchor.label } : {}) });
    }
    const block = type === "NodeMathBlock";
    if (mark || block || type === "NodeInlineMath") {
      const owner = block ? node : parent;
      if (!owner || !owner.ID) throw new Error("unlocatable");
      const blockId = asString(owner.ID);
      owners.set(blockId, owner);
      // A literal "&lt;" may itself be formula text. Do not decode the saved payload twice.
      const source = mark ? asString(node.TextMarkInlineMathContent) : mathContent(node);
      units += source.length;
      if (rows.length >= 2048 || units > 512 * 1024) throw new Error("over-budget");
      const wrapped = source.trimEnd();
      const override = readBlockOverride(attrs).override;
      let engine: Engine = documentEngine;
      let reason: Reason = documentReason;
      if (wrapped.startsWith("\\traw{") && wrapped.endsWith("}")) {
        engine = "typst"; reason = "raw-prefix";
      } else if (wrapped.startsWith("\\t{") && wrapped.endsWith("}")) {
        engine = "typst"; reason = "t-prefix";
      } else if (override) {
        engine = override; reason = "block-attribute";
      }
      const targets = block ? equationBlockEvents(blockId, equationMarkerSource(source), attrs[equationLabelAttribute], attrs[equationStyleAttribute]) : [];
      if (events.length + targets.length > 4096) throw new Error("over-budget");
      events.push(...targets);
      const slot = slots.get(blockId) ?? 0;
      slots.set(blockId, slot + 1);
      const row: SnapshotRow = { blockId, slot, kind: block ? "block" : "inline", source, engine, reason,
        label: null, style: null, number: null };
      for (const event of targets) {
        if (event.kind !== "equation") continue;
        if (event.line === undefined) {
          row.label = event.label;
          row.style = event.style ?? null;
        } else {
          (row.lineNumbers ??= []).push({ line: event.line, label: event.label, style: event.style ?? defaultEquationStyle, number: null });
        }
      }
      rows.push(row);
      return;
    }
    for (const child of children(node)) visit(child, id ? node : parent, depth + 1);
  }
  for (const child of children(root)) visit(child, undefined, 1);
  const outline = buildEquationOutline(events, documentId);
  if (outline.ok === false) throw new Error(outline.reason);
  const numbers = new Map(outline.targets.filter(t => t.state === "unique").map(t => [t.label, formatEquationNumber(t.number)]));
  for (const row of rows) {
    if (row.label) row.number = numbers.get(row.label) ?? null;
    for (const item of row.lineNumbers ?? []) item.number = numbers.get(item.label) ?? null;
  }
  return { documentEngine, documentReason, rows, outline, owners, nativeReferences };
}
