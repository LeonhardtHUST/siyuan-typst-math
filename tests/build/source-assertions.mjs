// Helpers for structural source assertions.
//
// A plain `source.includes(snippet)` also matches a commented-out or
// documentation mention of the snippet, so a guard written that way can pass
// while the behaviour is gone. Mutation testing found the first version of this
// helper still let an *inline* trailing comment through (`code(); // width = …`),
// so the current version strips trailing `//` and `/* … */` comments while
// respecting string literals (a URL inside a string is not a comment).

/**
 * Remove comments from one line, leaving string literals untouched.
 * @param {string} line
 */
function stripComments(line) {
  let out = '';
  let quote = null;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    const next = line[index + 1];
    if (quote !== null) {
      out += char;
      if (char === '\\') { out += next ?? ''; index += 1; continue; }
      if (char === quote) quote = null;
      continue;
    }
    if (char === '"' || char === "'" || char === '`') { quote = char; out += char; continue; }
    if (char === '/' && next === '/') return out;
    if (char === '/' && next === '*') {
      const end = line.indexOf('*/', index + 2);
      if (end === -1) return out; // unterminated block comment: nothing live follows
      index = end + 1;
      continue;
    }
    out += char;
  }
  return out;
}

/** @param {string} source @param {'ts'|'yaml'} [kind] */
export function codeLines(source, kind = 'ts') {
  return String(source).split('\n').map((line) => {
    const trimmed = line.trim();
    if (kind === 'yaml') return trimmed.startsWith('#') ? '' : line;
    if (trimmed.startsWith('*') || trimmed.startsWith('/*')) return '';
    return stripComments(line);
  }).filter((line) => line.trim().length > 0);
}

/** @param {string} source @param {string} snippet @param {'ts'|'yaml'} [kind] */
export function hasCode(source, snippet, kind = 'ts') {
  return codeLines(source, kind).join('\n').includes(snippet);
}

/** @param {string} source @param {string} snippet @param {'ts'|'yaml'} [kind] */
export function indexOfCode(source, snippet, kind = 'ts') {
  return codeLines(source, kind).join('\n').indexOf(snippet);
}
