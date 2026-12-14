// SiYuan escapes data-content once beyond the browser's attribute decoding.
// Match only syntax characters, never interpret the rest of the formula as HTML.
const entities: Record<string, string> = {
  amp: "&", quot: '"', apos: "'", lt: "<", gt: ">",
};

export function decodeFormulaAttribute(value: string): string {
  return value.replace(/&(amp|quot|apos|lt|gt|#(?:34|38|39|60|62)|#[xX](?:22|26|27|3[cCeE]));/g,
    (_, name: string) => {
      if (name[0] !== "#") return entities[name];
      const code = name[1] === "x" || name[1] === "X"
        ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      return String.fromCharCode(code);
    });
}

// Old shards mixed DOM captures with plain editor drafts. Literal double
// quotes identify drafts (SiYuan encodes them), including strings like "&amp;".
export function legacyFormulaSource(value: string): string {
  return value.includes('"') ? value : decodeFormulaAttribute(value);
}
