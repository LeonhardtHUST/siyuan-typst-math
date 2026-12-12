// SiYuan measures each wrapped line in a mirror with 8px horizontal padding.
// Round line heights to whole pixels because its gutter uses integer clientHeight.
export const appearanceChoices = {
  editorFontSize: [0, 12, 13, 14, 15, 16, 17, 18, 20, 22, 24, 28],
  editorLineHeight: [1.4, 1.5, 1.6, 1.75, 2],
  editorPadding: [4, 6, 8, 12, 16],
  guideOffset: [2, 3, 4, 5, 6],
};
export type AppearanceKey = keyof typeof appearanceChoices;
export type EditorAppearance = Record<AppearanceKey, number>;
export const appearanceKeys = Object.keys(appearanceChoices) as AppearanceKey[];
export const defaultAppearance: Readonly<EditorAppearance> = Object.freeze({
  editorFontSize: 0,
  editorLineHeight: 1.6,
  editorPadding: 8,
  guideOffset: 4,
});

export function parseAppearance(raw: Record<string, unknown>, invalid: string[] = []): EditorAppearance {
  const result = { ...defaultAppearance };
  for (const key of appearanceKeys) {
    const value = raw[key];
    if (value === undefined) continue;
    if (typeof value === "number" && appearanceChoices[key].includes(value)) result[key] = value;
    else invalid.push(key);
  }
  return result;
}

export type AppearanceSource = {
  read(): EditorAppearance & { monoFont: string };
  subscribe(refresh: () => void): () => void;
};

export function editorMetrics(settings: EditorAppearance, hostSize = 14) {
  const size = settings.editorFontSize || hostSize || 14;
  const vertical = settings.editorPadding;
  return {
    size,
    line: Math.round(size * settings.editorLineHeight),
    vertical,
    horizontal: vertical + 4,
  };
}
