// Plan a text-only block replacement for an exact kramdown snapshot. It does
// not persist or imply that stock updateBlock can apply it conditionally.
const blockMath = /^([ \t]*\$\$\r?\n)([\s\S]*?)(\r?\n[ \t]*\$\$[ \t]*(?:\r?\n\{:[^\r\n]*\})?[ \t\r\n]*)$/;

export const prepareBlockFormulaMarkdown = (markdown: string, expected: string, draft: string): string | null => {
  const match = blockMath.exec(markdown);
  if (match === null || match[2] !== expected || !draft.trim() || draft.includes("$$") || draft.includes("\x00")) return null;
  return `${match[1]}${draft}${match[3]}`;
};
