export const referenceTemplateAttribute = "custom-typst-reference-template";

// This parser also runs in the headless SiYuan kernel. No markup, expressions
// or recursive expansion: literals and substitutions are always plain text.
export function isReferenceTemplate(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 120 || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(value)) return false;
  return value.match(/\{(?:number|value)\}/g)?.length === 1 &&
    !/[{}]/.test(value.replace(/\{(?:number|value|label)\}/g, ""));
}

export function formatReference(template: string, number: string, label: string): string | null {
  if (!isReferenceTemplate(template)) return null;
  const bare = /^[①-⑳㉑-㉟㊱-㊿]$/.test(number) ? number.normalize("NFKC")
    : /^(?:\(.+\)|〔.+〕)$/.test(number) ? number.slice(1, -1) : number;
  return template.replace(/\{(number|value|label)\}/g, (_, key) =>
    key === "number" ? number : key === "value" ? bare : label);
}
