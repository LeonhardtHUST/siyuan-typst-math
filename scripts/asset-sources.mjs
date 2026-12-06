const TYPST_TS_VERSION = "0.6.1-rc3";
const FONT_ASSETS_VERSION = "v0.13.1";
const NOTO_COMMIT = "f8d157532fbfaeda587e826d4cd5b21a49186f7c";

const typstAssetsFonts = [
  "DejaVuSansMono-Bold.ttf",
  "DejaVuSansMono-BoldOblique.ttf",
  "DejaVuSansMono-Oblique.ttf",
  "DejaVuSansMono.ttf",
  "LibertinusSerif-Bold.otf",
  "LibertinusSerif-BoldItalic.otf",
  "LibertinusSerif-Italic.otf",
  "LibertinusSerif-Regular.otf",
  "LibertinusSerif-Semibold.otf",
  "LibertinusSerif-SemiboldItalic.otf",
  "NewCM10-Bold.otf",
  "NewCM10-BoldItalic.otf",
  "NewCM10-Italic.otf",
  "NewCM10-Regular.otf",
  "NewCMMath-Bold.otf",
  "NewCMMath-Book.otf",
  "NewCMMath-Regular.otf",
];

const typstDevAssetsFonts = [
  "InriaSerif-Bold.ttf",
  "InriaSerif-BoldItalic.ttf",
  "InriaSerif-Italic.ttf",
  "InriaSerif-Regular.ttf",
  "Roboto-Regular.ttf",
];

const sourceEntry = (path, url) => Object.freeze({ path, url });

const fontSources = (repository, files) =>
  files.map((file) =>
    sourceEntry(
      `fonts/${file}`,
      `https://cdn.jsdelivr.net/gh/${repository}@${FONT_ASSETS_VERSION}/files/fonts/${file}`,
    ),
  );

export const checkedInCompilerAsset = "wasm/typst_ts_web_compiler_bg.wasm";
export const ASSET_SOURCES = Object.freeze([
  // The pinned warning backport is a new build, not the upstream npm payload.
  sourceEntry(checkedInCompilerAsset, null),
  sourceEntry(
    "wasm/typst_ts_renderer_bg.wasm",
    `https://cdn.jsdelivr.net/npm/@myriaddreamin/typst-ts-renderer@${TYPST_TS_VERSION}/pkg/typst_ts_renderer_bg.wasm`,
  ),
  ...fontSources("typst/typst-assets", typstAssetsFonts),
  ...fontSources("typst/typst-dev-assets", typstDevAssetsFonts),
  sourceEntry(
    "fonts/NotoSerifCJKsc-Regular.otf",
    `https://raw.githubusercontent.com/notofonts/noto-cjk/${NOTO_COMMIT}/Serif/OTF/SimplifiedChinese/NotoSerifCJKsc-Regular.otf`,
  ),
]);

export class SourceTableError extends Error {
  constructor(message) {
    super(message);
    this.name = "SourceTableError";
  }
}

export function validateSourceTable(assets, sources = ASSET_SOURCES) {
  if (!Array.isArray(assets)) throw new SourceTableError("locked assets must be an array");
  if (!Array.isArray(sources)) throw new SourceTableError("source table must be an array");
  const sourceUrls = new Map();
  for (const [index, source] of sources.entries()) {
    const label = `sources[${index}]`;
    if (source === null || typeof source !== "object" || Array.isArray(source)) {
      throw new SourceTableError(`${label} must be an object`);
    }
    const keys = Object.keys(source).sort();
    if (keys.length !== 2 || keys[0] !== "path" || keys[1] !== "url") {
      throw new SourceTableError(`${label} must contain exactly path and url`);
    }
    if (typeof source.path !== "string" || source.path.length === 0) {
      throw new SourceTableError(`${label} path must be a non-empty string`);
    }
    if (sourceUrls.has(source.path)) {
      throw new SourceTableError(`${label} path is duplicated: ${source.path}`);
    }
    if (source.url === null && source.path === checkedInCompilerAsset) {
      sourceUrls.set(source.path, null);
      continue;
    }
    if (typeof source.url !== "string" || source.url.length === 0) {
      throw new SourceTableError(`${label} url must be a non-empty string`);
    }
    let parsedUrl = null;
    try {
      parsedUrl = new URL(source.url);
    } catch {
      throw new SourceTableError(`${label} url is not a valid URL`);
    }
    if (parsedUrl.protocol !== "https:") throw new SourceTableError(`${label} url must use https`);
    if (parsedUrl.username.length > 0 || parsedUrl.password.length > 0) {
      throw new SourceTableError(`${label} url must not carry credentials`);
    }
    if (parsedUrl.hash.length > 0) throw new SourceTableError(`${label} url must not carry a fragment`);
    sourceUrls.set(source.path, source.url);
  }
  const lockedPaths = new Set();
  for (const asset of assets) {
    if (asset === null || typeof asset !== "object" || typeof asset.path !== "string" || asset.path.length === 0) {
      throw new SourceTableError("locked asset is malformed");
    }
    if (!sourceUrls.has(asset.path)) throw new SourceTableError(`locked asset has no source: ${asset.path}`);
    if (lockedPaths.has(asset.path)) throw new SourceTableError(`locked asset is duplicated: ${asset.path}`);
    lockedPaths.add(asset.path);
  }
  for (const sourcePath of sourceUrls.keys()) {
    if (!lockedPaths.has(sourcePath)) throw new SourceTableError(`source is not locked: ${sourcePath}`);
  }
  if (sourceUrls.size !== lockedPaths.size) throw new SourceTableError("source table and lock disagree");
  return assets.map((asset) => Object.freeze({ path: asset.path, url: sourceUrls.get(asset.path) }));
}
