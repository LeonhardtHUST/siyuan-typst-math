import { inlineReference, paragraphReference, resolveExportReferences, type ExportReferences, type ReferenceInput, type ReferenceTable } from "../formula-export/document-export-references.ts";
import type { NavEntry } from "../structure-tags/navigation.ts";

// The two Markdown renderers have different list markers, heading levels and
// inline annotations. Match in source order, including *unlabelled* blocks,
// so the second copy of a formula does not link to the first one.
const ial = /\{:\s+id="(\d{14}-[a-z0-9]{7})"(?:\s+[^\n]*?)?\}\s*$/;
const item = /^(?:- |\* |\+ |\d+[.)] )\{:\s+id="(\d{14}-[a-z0-9]{7})"[^}]*\}/;
const quoted = /^(?:\s*> ?)+/;
const listing = /^(?:[-+*]|\d+[.)])\s+/;

function textKey(text: string) {
  return text.trim().replace(quoted, "").replace(listing, "").replace(/^#{1,6}\s+/, "")
    .replace(/^\[[xX ]\]\s+/, "").replace(/[\u200b\ufeff]/g, "").trim();
}

function sourceLines(source: string) {
  const lines: string[] = [];
  const protectedLines = new Set<number>();
  const positions = new Map<string, number>();
  let start = 0, quoteStart = -1, listStart = -1;
  const superblocks: number[] = [];
  let closed: number | undefined;
  let fence = "";
  for (let line of source.split(/\r?\n/)) {
    const content = line.trim().replace(quoted, "");
    if (!fence) {
      if (/^\{\{\{(?:row|col)?$/.test(content)) {
        superblocks.push(lines.length);
        continue;
      }
      if (content === "}}}" && superblocks.length) {
        closed = superblocks.pop();
        continue;
      }
      const attrs = ial.exec(content);
      if (attrs?.index === 0) {
        const parent = !line.match(quoted) && quoteStart >= 0 ? quoteStart :
          line === content && listStart >= 0 ? listStart : start;
        const position = closed ?? parent;
        if (position < lines.length) positions.set(attrs[1], position);
        closed = undefined;
        if (line === content) quoteStart = listStart = -1;
        start = lines.length;
        continue;
      }
      const list = item.exec(content);
      if (list) {
        if (listStart < 0) listStart = lines.length;
        positions.set(list[1], lines.length);
        line = line.replace(list[0], "");
      }
      if (line.match(quoted) && quoteStart < 0) quoteStart = lines.length;
      fence = /^(?:```+|~~~+|\$\$$)/.exec(list ? line.trim().replace(quoted, "") : content)?.[0] ?? "";
    } else if (content === fence) fence = "";
    const key = textKey(line);
    if (key && fence) protectedLines.add(lines.length);
    if (key) lines.push(key);
  }
  return { lines, positions, protectedLines };
}

function bodyStart(lines: string[]) {
  if (lines[0]?.trim() !== "---" || !/^\w+:/.test(lines[1] ?? "")) return 0;
  const end = lines.findIndex((line, i) => i > 0 && /^(?:---|\.\.\.)\s*$/.test(line));
  return end < 0 ? 0 : end + 1;
}

// Match the transformed body to its source. Exact matches provide boundaries
// around lines SiYuan rewrites (e.g. a block reference or a renamed asset).
function matchLines(lines: string[], source: string[], start: number) {
  const keys: string[] = [], indexes: number[] = [];
  for (let i = start; i < lines.length; i++) {
    const key = textKey(lines[i]);
    if (key) { keys.push(key); indexes.push(i); }
  }
  const result = new Map<number, number>();
  let j = keys.length === source.length + 1 && /^# /.test(lines[indexes[0]]) ? 1 : 0;
  for (let i = 0; i < source.length && j < keys.length; i++) {
    if (keys[j] !== source[i]) {
      // Use bounded lookahead rather than a quadratic diff on long documents.
      const shift = keys.slice(j + 1, j + 13).indexOf(source[i]);
      const skip = source.slice(i + 1, i + 13).indexOf(keys[j]);
      if (shift >= 0 && (skip < 0 || shift < skip)) j += shift + 1;
      else if (skip >= 0 && (shift < 0 || skip < shift)) { i += skip; continue; }
      else {
        const left = i > 0 && j > 0 && source[i-1] === keys[j-1] && result.get(i-1) === indexes[j-1];
        const right = i+1 < source.length && source[i+1] === keys[j+1];
        if (!right && !(left && keys.length - j === source.length - i)) continue;
      }
    }
    result.set(i, indexes[j++]);
  }
  return result;
}

function label(title: string) {
  return title.replace(/[\r\n\t]+/g, " ").replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/[\\[\]*_`~$|]/g, "\\$&");
}

const reference = /\(\((\d{14}-[a-z0-9]{7}) "([^"\n]{1,200})"\)\)/g;
const paragraph = /^\{:\s+id="(\d{14}-[a-z0-9]{7})"[^\n]*?\bcustom-typst-equation-ref="([^"]+)"/;
function plainAnchors(text:string) {
  return text.replace(reference, "$2")
    .replace(/\[([^\]\n]{1,200})\]\((?:#|siyuan:\/\/blocks\/)\d{14}-[a-z0-9]{7}\)/g, "$1")
    .replace(/\[\^\d+\]/g, "");
}

// Ignore inline code and math examples without dropping real references on the same line.
function citations(text:string) {
  const examples = text.matchAll(/(`+)[^`]*?\1|\$[^$]*?\$/g);
  let example = examples.next().value;
  return [...text.matchAll(reference)].filter(match => {
    while (example && example.index + example[0].length <= match.index!) example = examples.next().value;
    return (!example || match.index! < example.index) && text[match.index! - 1] !== "\\";
  });
}

// Verify each exact surrounding string rather than globally replacing “Typst”.
// SiYuan emits local links, footnotes, or plain anchors depending on settings.
function rewriteLine(source:string, exported:string, links:ReferenceTable) {
  let result = "", start = 0, index = 0;
  for (const match of citations(source)) {
    const before = source.slice(start, match.index);
    if (!exported.startsWith(before, index)) return exported;
    index += before.length;
    const [raw,id,anchor] = match;
    const marker = [raw, "["+anchor+"](#"+id+")", "["+anchor+"](siyuan://blocks/"+id+")", anchor]
      .find(text => exported.startsWith(text, index));
    if (!marker) return exported;
    const ref = inlineReference(id, anchor);
    const link = ref && links[ref.key];
    index += marker.length;
    result += before + (link ? "[" + label(link.text) + "](siyuan://blocks/" + link.blockId + ")" : marker);
    const note = /^\[\^\d+\]/.exec(exported.slice(index));
    if (note) { result += note[0]; index += note[0].length; }
    start = match.index! + raw.length;
  }
  return exported.slice(index) === source.slice(start) ? result + exported.slice(index) : exported;
}

export async function markdownReferences(docId:string, markdown:string, kramdown:string, options:ExportReferences, signal:AbortSignal) {
  if (!kramdown.includes("((") && !kramdown.includes("custom-typst-equation-ref")) return markdown;
  const source = sourceLines(kramdown);
  const inputs:ReferenceInput[] = [];
  const paragraphs = new Map<number, ReferenceInput>();
  const inline = new Set<number>();
  for (const line of kramdown.split(/\r?\n/)) {
    const attrs = line.trim().replace(quoted, "");
    const match = paragraph.exec(attrs);
    if (!match) continue;
    const ref = paragraphReference(docId, match[1], match[2], /\bcustom-typst-reference-template="([^"]+)"/.exec(attrs)?.[1] ?? null);
    if (!ref) continue;
    const position = source.positions.get(match[1]);
    if (position === undefined) continue;
    paragraphs.set(position,ref);
    inputs.push(ref);
  }
  source.lines.forEach((line, i) => {
    if (source.protectedLines.has(i) || !line.includes("((")) return;
    for (const match of citations(line)) {
      const ref = inlineReference(match[1], match[2]);
      if (ref) { inputs.push(ref); inline.add(i); }
    }
  });
  if (!inputs.length) return markdown;
  const links = await resolveExportReferences(docId, inputs, options, signal);
  const eol = markdown.includes("\r\n") ? "\r\n" : "\n";
  const lines = markdown.split(eol);
  const mapping = matchLines(lines.map(plainAnchors), source.lines.map(plainAnchors), bodyStart(lines));
  for (const i of inline) {
    const at = mapping.get(i);
    if (at === undefined) continue;
    const key = textKey(lines[at]);
    const start = lines[at].indexOf(key);
    if (start >= 0) lines[at] = lines[at].slice(0,start) + rewriteLine(source.lines[i], key, links) + lines[at].slice(start + key.length);
  }
  for (const [i, ref] of paragraphs) {
    const at = mapping.get(i);
    const link = links[ref.key];
    if (at !== undefined && link) lines[at] += " [" + label(link.text) + "](siyuan://blocks/" + link.blockId + ")";
  }
  return lines.join(eol);
}

export function markdownNavigation(markdown: string, kramdown: string, entries: readonly NavEntry[], english: boolean) {
  if (!entries.length || markdown.includes("<!-- typst-math-toc -->")) return markdown;
  const eol = markdown.includes("\r\n") ? "\r\n" : "\n";
  const lines = markdown.split(eol);
  const start = bodyStart(lines);
  const source = sourceLines(kramdown);
  const mapping = matchLines(lines, source.lines, start);
  const items: string[] = [], targets = new Map<number, string[]>();
  const used = new Set<string>();
  for (const entry of entries) {
    const pos = source.positions.get(entry.blockId);
    const line = pos === undefined ? undefined : mapping.get(pos);
    if (line === undefined || !/^[a-zA-Z0-9_-]+$/.test(entry.anchor) || used.has(entry.anchor)) continue;
    used.add(entry.anchor);
    const markers = targets.get(line) ?? [];
    markers.push('<a id="' + entry.anchor + '"></a>');
    targets.set(line, markers);
    items.push("- [" + label(entry.title) + "](#" + entry.anchor + ")");
  }
  if (!items.length) return markdown;
  for (const [line, markers] of targets) {
    const prefix = lines[line].match(/^(?:\s*> ?)*(?:\s*(?:[-*+]|\d+[.)])\s+(?:\[[Xx ]\]\s+)?)/)?.[0];
    const anchors = markers.join("");
    // Preserve list membership, task markers, fences and display math delimiters.
    const quote = lines[line].match(quoted)?.[0];
    if (prefix) {
      const body = lines[line].slice(prefix.length);
      const indent = prefix.replace(/(?:[-*+]|\d+[.)])\s+(?:\[[Xx ]\]\s+)?$/, marker =>
        " ".repeat(marker.split("[")[0].length));
      const block = /^(?:\$\$|```|~~~|#{1,6}\s|> )/.test(body);
      lines[line] = prefix + anchors + (block ? eol + (quote ?? "") + eol + indent : "") + body;
    }
    else if (quote) lines[line] = quote + anchors + eol + quote + eol + lines[line];
    else lines[line] = anchors + eol + eol + lines[line];
  }
  let at = start;
  while (at < lines.length && !lines[at].trim()) at++;
  if (at < (mapping.get(0) ?? start) && /^# /.test(lines[at])) at++;
  lines.splice(at, 0, "", "<!-- typst-math-toc -->", english ? "**Tags and equations**" : "**标签与公式**",
    "", ...items, "");
  return lines.join(eol);
}
