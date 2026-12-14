export const equationStyles = ['decimal', 'chapter', 'section', 'roman', 'roman-upper', 'circled', 'alphabetic'] as const;
export type EquationStyle = typeof equationStyles[number];
export const equationLabelPattern = /^eq:[a-z][a-z0-9_-]{0,63}$/;

type Range = { start: number; end: number; markerStart?: number; markerEnd?: number };
type Row = Range & { label?: string; style?: EquationStyle };
type EquationRow = { label: string; line: number; style?: EquationStyle };

// Offsets are UTF-16 positions in the editor's original text. A physical
// newline is whitespace in Typst math. Only a standalone backslash splits rows.
function scan(source: string, visit?: (row: Row, line: number) => void): number {
  const wrapper = /^\s*\\t\{/.exec(source);
  const start = wrapper && /}\s*$/.test(source) ? wrapper[0].length : 0;
  const limit = start ? source.lastIndexOf("}") : source.length;
  let line = 0, depth = 0;
  let row: Row = { start, end: start };
  let previous: Row | undefined;
  function finishPrevious() {
    if (previous) visit?.(previous, line - 1);
    previous = undefined;
  }
  function marker(from: number, end: number) {
    const target = previous ?? row;
    if (depth || target.end === target.start) return;
    const value = source.slice(from + 2, end - 2).trim();
    const parts = /^<([^>]+)>(?:\s+(\S+))?$/.exec(value);
    if (!parts || !equationLabelPattern.test(parts[1])) return;
    const style = equationStyles.find(item => item === parts[2]);
    if (parts[2] && !style) return;
    target.markerStart = from;
    target.markerEnd = end;
    target.label = parts[1];
    target.style = style;
    if (previous) row.start = row.end = end;
  }
  let i = start;
  while (i < limit) {
    const ch = source[i++];
    if (/\s/.test(ch)) {
      if (ch === "\n" || ch === "\r") finishPrevious();
      continue;
    }
    if (ch === "/" && source[i] === "/") {
      while (i < limit && source[i] !== "\n" && source[i] !== "\r") i++;
      continue;
    }
    if (ch === "/" && source[i] === "*") {
      const from = i - 1;
      i++;
      let nesting = 1;
      while (i < limit && nesting) {
        const c = source[i++];
        if (c === "/" && source[i] === "*") { nesting++; i++; }
        else if (c === "*" && source[i] === "/") { nesting--; i++; }
      }
      if (!nesting) marker(from, i);
      continue;
    }
    if (ch === "\\" && (i === limit || /\s/.test(source[i])) && !depth) {
      finishPrevious();
      previous = row;
      line++;
      row = { start: i, end: i };
      continue;
    }
    finishPrevious();
    if (ch === '"') {
      while (i < limit) {
        const c = source[i++];
        if (c === '"') break;
        if (c === "\\" && i < limit) i++;
      }
    } else if (ch === "`") {
      const from = i - 1;
      while (source[i] === "`") i++;
      const fence = source.slice(from, i);
      const close = source.indexOf(fence, i);
      i = close < 0 ? limit : Math.min(limit, close + fence.length);
    } else if (ch === "\\" && i < limit) i++;
    else if ("([{".includes(ch)) depth++;
    else if (")]}".includes(ch) && depth) depth--;
    // A label followed by more math was not at the end of the row.
    row.end = i;
    row.label = undefined;
    row.style = undefined;
    row.markerStart = row.markerEnd = undefined;
  }
  finishPrevious();
  visit?.(row, line);
  return line + 1;
}

export function equationRowCount(source: string): number {
  return scan(source);
}

export function equationRowRanges(source: string): Range[] {
  const ranges: Range[] = [];
  scan(source, ({ start, end, markerStart, markerEnd }) => {
    ranges.push(markerStart === undefined ? { start, end } : { start, end, markerStart, markerEnd });
  });
  return ranges;
}

export function parseEquationRows(source: string, limit = Infinity): EquationRow[] {
  const rows: EquationRow[] = [];
  if (!source.includes("eq:") || !source.includes("/*")) return rows;
  scan(source, (row, line) => {
    if (row.label && rows.length < limit) rows.push({ label: row.label, line, ...(row.style ? {style: row.style} : {}) });
  });
  return rows;
}
