import { equationRowRanges, parseEquationRows } from "./row-labels.ts";
import { type EquationStyle } from "./outline.ts";

export function rowEditor(box: HTMLTextAreaElement, base: string, inherited: EquationStyle) {
  const source = box.value;
  const ranges = equationRowRanges(source);
  const labels = parseEquationRows(source);
  if (ranges.length === 1 && !labels.length) return null;
  const rows = ranges.flatMap(({start,end}, line) => end > start ? [{line, text:source.slice(start,end).trim().replace(/\s+/g, " ").slice(0,36)}] : []);
  if (!rows.length) return null;
  const caret = box.selectionEnd;
  const selected = rows.filter(row => ranges[row.line].start <= caret).pop() ?? rows[0];
  return {
    rows, labels, selected: selected.line, inherited,
    initial(line:number) {
      const current = labels.find(row => row.line === line);
      let label = current?.label ?? base + "-r" + (line + 1);
      if (!current) {
        let suffix = 1;
        while (labels.some(row => row.label === label)) label = base + "-r" + (line + 1) + "-" + ++suffix;
      }
      return { label, style:current?.style ?? inherited };
    },
    apply(line:number, label:string|null, style:EquationStyle) {
      const range = ranges[line];
      if (!range || box.value !== source || box.disabled || box.readOnly || !box.isConnected) return false;
      const marker = label ? `/* <${label}>${style === inherited ? "" : " " + style} */` : "";
      let from = range.markerStart ?? range.end;
      const to = range.markerEnd ?? range.end;
      if (!marker && range.markerStart !== undefined && source[from-1] === " ") from--;
      const text = marker && range.markerStart === undefined ? " " + marker : marker;
      if (source.slice(from, to) === text) return true;
      const doc = box.ownerDocument;
      box.focus({ preventScroll:true });
      if (box.value !== source || doc.activeElement !== box) return false;
      box.setSelectionRange(from, to);
      try { doc.execCommand?.(text ? "insertText" : "delete", false, text); }
      catch { /* Fall back only when the browser left the draft untouched. */ }
      if (box.value === source) {
        box.setRangeText(text, from, to, "end");
        box.dispatchEvent(new Event("input", { bubbles:true }));
      }
      if (box.value !== source.slice(0,from) + text + source.slice(to)) return false;
      // Continue typing inside the equation, ahead of the hidden annotation.
      box.setSelectionRange(range.end, range.end);
      return true;
    },
  };
}
