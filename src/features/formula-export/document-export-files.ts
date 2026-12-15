import { throwIfAborted } from "../../libs/abort-compat.ts";
import { sanitizeSvg } from "../../renderer/svg-sanitizer.ts";
import { defaultSvgLayoutUnitsPerEm } from "../../renderer/svg-layout.ts";
import { FormulaExportFailure, runWithExportSignal, type ExportResult } from "./document-export-job.ts";
import { buildPortableZip } from "./portable-zip.ts";
import { safeExportMathMl } from "./export-mathml.ts";
import { isOwnedRasterAssetPath, type CapturedMarkup } from "./document-export-host.ts";
import type { NavEntry } from "../structure-tags/navigation.ts";

export type DocumentExportFormat = "portable" | "compact";
export type ExportRaster = Readonly<{ bytes: Uint8Array; mime: "image/png" | "image/jpeg" | "image/webp" | "image/gif" }>;
export type ExportFileIssue = Readonly<{ id: string; code: string }>;
export type PackagedDocument = Readonly<{ format: DocumentExportFormat; blob: Blob; filename: string;
  report: Readonly<{ formulas: number; exportedFormulas: number; failedFormulas: number;
    cachedOrRepeated: number; rendered: number; uniqueSvgFiles: number; failures: readonly ExportFileIssue[] }> }>;
// Brand artifacts authored by the inert serializer. A caller cannot obtain a
// printable frame by passing an arbitrary Blob, even if it labels it text/html.
const portableArtifacts = new WeakMap<PackagedDocument, ReadonlySet<string>>();
// Keep the block ID mapping private. Only generated document anchors leave SiYuan.
type PdfTarget = Readonly<Pick<NavEntry, "kind" | "title"> & {id:string}>;
const pdfTargets = new WeakMap<PackagedDocument, readonly PdfTarget[]>();
export function readPdfTargets(artifact: PackagedDocument): readonly PdfTarget[] {
  return pdfTargets.get(artifact) ?? [];
}
export function isSerializedPortableDocument(artifact: PackagedDocument): boolean {
  return portableArtifacts.has(artifact);
}
/** Check the own emitted image slots, not arbitrary data URLs or strings in the document body. */
export function isSerializedPortableImageSource(artifact: PackagedDocument, src: string): boolean {
  return portableArtifacts.get(artifact)?.has(src) === true;
}

export type DocumentPackagingOptions = Readonly<{ signal: AbortSignal; format: DocumentExportFormat;
  navigation?: readonly NavEntry[];
  loadAsset?: (path: string, signal: AbortSignal, limitBytes: number) => Promise<ExportRaster | null>;
  /** Private receipt of emitted members, not part of the artifact or its report. */
  onMembership?: (members: Readonly<{ svgFormulaIds: readonly string[]; rasterPaths: readonly string[] }>) => void;
  yieldToHost?: () => Promise<void> }>;

const escape = (input: string) => input.replace(/[&<>"']/g, (c) => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]!));
const encoder = new TextEncoder();
const maxMarkupBytes = 96 * 1024 * 1024;
const maxSingleRasterBytes = 8 * 1024 * 1024;
const maxTotalRasterBytes = 24 * 1024 * 1024;
const maxRasterReadAttempts = 256;
const rasterHeaders = {
  "image/png": { ext:"png", magic:[137,80,78,71,13,10,26,10] },
  "image/jpeg": { ext:"jpg", magic:[255,216,255] },
  "image/webp": { ext:"webp", magic:[82,73,70,70] },
  "image/gif": { ext:"gif", magic:[71,73,70,56] },
} as const;

const saneRasterSize = (w:number,h:number) => w > 0 && h > 0 && w <= 8192 && h <= 8192 && w*h <= 24_000_000;
function jpegSizeIsBounded(b:Uint8Array, dv:DataView):boolean {
  // Reach a Start of Frame before any scan data; segment lengths are bounded by the file.
  for (let offset=2; offset+4<b.length;) {
    if (b[offset++] !== 0xff) return false;
    while (offset < b.length && b[offset] === 0xff) offset++;
    const marker = b[offset++];
    if (marker === 0xda || marker === 0xd9 || offset+2>b.length) return false;
    const length = dv.getUint16(offset);
    if (length < 2 || offset+length>b.length) return false;
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4,0xc8,0xcc].includes(marker)) {
      return length >= 8 && saneRasterSize(dv.getUint16(offset+5),dv.getUint16(offset+3));
    }
    offset+=length;
  }
  return false;
}
function webpSizeIsBounded(b:Uint8Array,dv:DataView):boolean {
  if (b.length < 25 || dv.getUint32(4,true)+8 !== b.length) return false;
  const tag = dv.getUint32(12), len = dv.getUint32(16,true);
  if (len+20>b.length) return false;
  if (tag===0x56503858 && len>=10) {
    const read24 = (i:number) => b[i]+(b[i+1]<<8)+(b[i+2]<<16);
    return saneRasterSize(read24(24)+1,read24(27)+1);
  }
  if (tag===0x5650384c && len>=5 && b[20]===0x2f) {
    const flags=dv.getUint32(21,true);
    return saneRasterSize((flags & 0x3fff)+1,((flags>>>14)&0x3fff)+1);
  }
  if (tag===0x56503820 && len>=10 && b[23]===0x9d && b[24]===1 && b[25]===0x2a) {
    return saneRasterSize(dv.getUint16(26,true)&0x3fff,dv.getUint16(28,true)&0x3fff);
  }
  return false;
}
async function rasterInfo(asset: ExportRaster | null, signal: AbortSignal) {
  if (asset === null || !(asset.bytes instanceof Uint8Array) || asset.bytes.byteLength > maxSingleRasterBytes ||
      !Object.prototype.hasOwnProperty.call(rasterHeaders, asset.mime)) return null;
  const {ext, magic} = rasterHeaders[asset.mime];
  const b = asset.bytes;
  if (b.length < 20 || !magic.every((n,i)=>b[i]===n) || (ext === 'webp' && ![87,69,66,80].every((n,i)=>b[8+i]===n)) ||
      (ext === 'gif' && (b[4] !== 55 && b[4] !== 57 || b[5] !== 97))) return null;
  const dv = new DataView(b.buffer,b.byteOffset,b.byteLength);
  if (ext === 'png' && (b.length < 45 || dv.getUint32(8) !== 13 || dv.getUint32(12) !== 0x49484452 ||
      !saneRasterSize(dv.getUint32(16),dv.getUint32(20)) || dv.getUint32(b.length-8) !== 0x49454e44)) return null;
  if (ext === 'gif' && (!saneRasterSize(dv.getUint16(6,true),dv.getUint16(8,true)) || b[b.length-1] !== 0x3b)) return null;
  if (ext === 'jpg' && (!jpegSizeIsBounded(b,dv) || b[b.length-2] !== 0xff || b[b.length-1] !== 0xd9)) return null;
  if (ext === 'webp' && !webpSizeIsBounded(b,dv)) return null;
  const bytes = new Uint8Array(b);
  if (typeof createImageBitmap === 'function') {
    const decode = createImageBitmap(new Blob([bytes],{type:asset.mime}));
    try {
      const bitmap = await runWithExportSignal(signal,()=>decode);
      if (!saneRasterSize(bitmap.width,bitmap.height)) return null;
    } catch { throwIfAborted(signal); return null; }
    finally { void decode.then(bitmap=>bitmap.close(),()=>{}); }
  }
  return { ext, bytes };
}

function dataImage(mime: string, bytes: Uint8Array): string {
  const chunks: string[] = [];
  // Multiples of 3 keep intermediate base64 fragments unpadded.
  const stride = 12_288;
  for (let offset = 0; offset < bytes.length; offset += stride) {
    const chunk = bytes.subarray(offset, offset + stride);
    let text = "";
    for (const n of chunk) text += String.fromCharCode(n);
    chunks.push(btoa(text));
  }
  return `data:${mime};base64,${chunks.join("")}`;
}

const css = `:root{color-scheme:light;font:normal 1rem/1.55 system-ui,sans-serif;color:#202124;background:#fff}
body{margin:0 auto;padding:1.5rem;max-width:70rem;overflow-wrap:anywhere} img{max-width:100%;height:auto}
.equation-number,.equation-reference a{font-family:"New Computer Modern Math",math,serif}
p{margin:.4em 0 .8em}.formula--block img{display:block;margin:.6em auto}.formula--inline{white-space:normal}
table{border-collapse:collapse;max-width:100%} td,th{border:1px solid #aaa;padding:.25em .5em} pre{white-space:pre-wrap}
.export-failure,.export-report{color:#8b2020} .export-report{border-top:1px solid #bbb;margin-top:2rem} .export-failure code{white-space:pre-wrap}`;
/** Keep the inline image's width and descent in the same units as the live Typst renderer. */
export function portableInlineImageStyle({width,height,baselineEm}: {width:number;height:number;baselineEm?:number}): string {
  const widthEm = width / defaultSvgLayoutUnitsPerEm;
  // The baseline is measured from the top of the SVG; CSS offsets its bottom.
  const descent = baselineEm === undefined ? "" : `;vertical-align:${baselineEm - height / defaultSvgLayoutUnitsPerEm}em`;
  return `width:${widthEm}em${descent}`;
}
const safeName = (title: string) => {
  const compact = title.normalize("NFC").replace(/[^\p{L}\p{N}_.-]+/gu,"-").replace(/^[.\-]+|[.\-]+$/g, "");
  // Keep the 80-code-unit cap without retaining the high surrogate of a split pair.
  const base = compact.slice(0, 80).replace(/[\uD800-\uDBFF]$/u, "");
  return `${base || "document"}-math`;
};

export async function packageDocumentExport(capture: CapturedMarkup, result: ExportResult, options: DocumentPackagingOptions): Promise<PackagedDocument> {
  const { signal, format } = options;
  throwIfAborted(signal);
  if (format !== "compact" && format !== "portable") throw new FormulaExportFailure("context");
  const compact = format === "compact";
  const formulas = result.snapshot.formulas;
  if (capture.snapshot.docId !== result.snapshot.docId || capture.snapshot.title !== result.snapshot.title ||
      capture.snapshot.formulas.length !== formulas.length || result.rows.length !== formulas.length ||
      !formulas.every((item,i)=>{
        const other = capture.snapshot.formulas[i], row = result.rows[i]?.formula;
        return [other,row].every(x=>x?.id===item.id && x.source===item.source && x.display===item.display &&
          x.blockId===item.blockId && x.typstOverride===item.typstOverride && x.katexOverride===item.katexOverride);
      })) throw new FormulaExportFailure("context");
  const issues: ExportFileIssue[] = [...capture.issues.map(issue=>Object.freeze({id:issue.id, code:issue.code})), ...result.failures];
  const failures = new Map(result.failures.map(f=>[f.id,f.code]));
  const entries: {path:string; data:Uint8Array}[] = [];
  const sources = new Map<string, { src:string; width:number; height:number; baselineEm?:number } | {mathml:string}>();
  const inputKeys = new Set<string>();
  let slot = 0;
  let uniqueSvgFiles = 0;
  for (const {key, image} of result.images) {
    throwIfAborted(signal);
    const number = ++slot;
    if (number % 16 === 1 && options.yieldToHost) await runWithExportSignal(signal,options.yieldToHost);
    throwIfAborted(signal);
    if (inputKeys.has(key)) throw new FormulaExportFailure("context");
    inputKeys.add(key);
    if ("mathml" in image) {
      try { sources.set(key,{mathml:safeExportMathMl(image.mathml)}); } catch (error) {
        if (!(error instanceof FormulaExportFailure)) throw error;
      }
      continue;
    }
    // Each file has its own SVG resource/document. Also give definitions an
    // independent deterministic scope so reusing IDs cannot bind across resources.
    const clean = sanitizeSvg(image.svg, {scopeFactory:()=>`ex${number.toString(36).padStart(5,"0")}`,themeStyle:"static-ink"});
    if (!clean.ok || clean.removedElements > 0 || clean.removedAttributes > 0) continue;
    const bytes = encoder.encode(clean.svg);
    const path = `formula/f${++uniqueSvgFiles}.svg`;
    if (compact) entries.push({path, data:bytes});
    const {width,height,baselineEm} = image;
    sources.set(key, {src:compact ? path : dataImage("image/svg+xml", bytes), width, height,
      ...(baselineEm === undefined ? {} : {baselineEm})});
  }
  const rowById = new Map(result.rows.map(row=>[row.formula.id,row]));
  const usedFormulas = new Set<string>();
  const svgFormulaIds: string[] = [];
  const usedAssets = new Set<string>();
  const assetById = new Map(capture.assets.map(asset=>[asset.id,asset]));
  const acceptedAssetPaths = new Map<string, string | null>();
  const ownImageSources = new Set<string>();
  let rasterReadBytes = 0;
  let attempts = 0;
  const assetFor = async (id:string) => {
    const asset = assetById.get(id);
    if (!asset || usedAssets.has(id)) throw new FormulaExportFailure("context");
    usedAssets.add(id);
    let src: string | null = null;
    if (isOwnedRasterAssetPath(asset.path) && options.loadAsset) {
      if (acceptedAssetPaths.has(asset.path)) src = acceptedAssetPaths.get(asset.path) ?? null;
      else if (attempts < maxRasterReadAttempts && rasterReadBytes < maxTotalRasterBytes) {
        attempts++;
        const ceiling = Math.min(maxSingleRasterBytes,maxTotalRasterBytes-rasterReadBytes);
        // Reserve before dispatch. Failed HTTP/decoder reads can consume the full allowance;
        // refund only when the reader returned the actual bounded length, even if corrupt.
        rasterReadBytes += ceiling;
        try {
          const load = options.loadAsset;
          const input = await runWithExportSignal(signal,()=>load(asset.path, signal, ceiling));
          throwIfAborted(signal);
          if (input && input.bytes.byteLength <= ceiling) {
            rasterReadBytes -= ceiling-input.bytes.byteLength;
            const accepted = await rasterInfo(input,signal);
            if (accepted) {
              const path = `media/a${acceptedAssetPaths.size+1}.${accepted.ext}`;
              if (compact) entries.push({path,data:accepted.bytes});
              src = compact ? path : dataImage(input.mime, accepted.bytes);
            }
          }
        } catch { throwIfAborted(signal); }
        acceptedAssetPaths.set(asset.path,src);
      }
    }
    if (src === null) issues.push(Object.freeze({id, code:"attachment-unavailable"}));
    else if (!compact) ownImageSources.add(src);
    const alt = escape(asset.alt);
    return src === null ? `<span class="export-failure">[Image unavailable: ${alt}]</span>` :
      `<img src="${src}" alt="${alt}">`;
  };
  const body: string[] = [];
  let markupBytes = 0;
  const append = (part: string) => {
    // A repeated formula still consumes bytes in portable mode. Bound the
    // materialized output, not just the unique-image cache or ZIP payloads.
    if (markupBytes + part.length > maxMarkupBytes) throw new FormulaExportFailure("budget");
    markupBytes += encoder.encode(part).byteLength;
    if (markupBytes > maxMarkupBytes) throw new FormulaExportFailure("budget");
    body.push(part);
  };
  let partIndex = 0;
  let exportedFormulas = 0;
  for (const part of capture.parts) {
    if (partIndex++ % 64 === 0 && options.yieldToHost) await runWithExportSignal(signal,options.yieldToHost);
    throwIfAborted(signal);
    if (typeof part === "string") { append(part); continue; }
    if ("assetId" in part) { append(await assetFor(part.assetId)); continue; }
    const id = part.formulaId;
    const row = rowById.get(id);
    if (!row || usedFormulas.has(id)) throw new FormulaExportFailure("context");
    usedFormulas.add(id);
    const block = row.formula.display === "block";
    const tag = block ? "div" : "span";
    const cls = block ? "formula--block" : "formula--inline";
    const image = row.imageKey === null ? undefined : sources.get(row.imageKey);
    if (image === undefined) {
      const code = failures.get(id) ?? "presentation";
      if (!failures.has(id)) issues.push(Object.freeze({id,code}));
      append(`<${tag} class="${cls} export-failure" data-formula-id="${id}">[Formula unavailable: <code>${escape(row.formula.source)}</code>]</${tag}>`);
    } else if ("mathml" in image) {
      exportedFormulas++;
      append(`<${tag} class="${cls}" data-formula-id="${id}">${image.mathml}</${tag}>`);
    } else {
      exportedFormulas++;
      const inlineStyle = block ? "" : ` style="${portableInlineImageStyle(image)}"`;
      if (!compact) ownImageSources.add(image.src);
      append(`<${tag} class="${cls}" data-formula-id="${id}"><img src="${image.src}" width="${image.width}" height="${image.height}"${inlineStyle} alt="${escape(row.formula.source)}"></${tag}>`);
      if (options.onMembership) svgFormulaIds.push(id);
    }
  }
  if (usedFormulas.size !== formulas.length || usedAssets.size !== capture.assets.length) throw new FormulaExportFailure("context");
  throwIfAborted(signal);
  const missing = new Set(capture.issues.filter(issue=>issue.code === "missing-math-source").map(issue=>issue.id));
  const total = formulas.length+missing.size;
  const report = Object.freeze({formulas:total, exportedFormulas, failedFormulas:total-exportedFormulas,
    cachedOrRepeated:result.stats.reused, rendered:result.stats.rendered, uniqueSvgFiles, failures:Object.freeze(issues)});
  const failuresSection = issues.length === 0 ? "" : `<section class="export-report"><h2>Export issues</h2><ul>${issues.map(
    f=>`<li>${escape(f.id)}: ${escape(f.code)}</li>`).join("")}</ul></section>`;
  const targets: PdfTarget[] = [];
  for (const {blockId, title, kind} of options.navigation ?? []) {
    const id = capture.anchors?.get(blockId);
    // Duplicate anchors are ambiguous, especially in embedded copies of a note.
    if (!id || !/^doc-anchor-\d+$/.test(id)) continue;
    targets.push(Object.freeze({id, title, kind}));
  }
  const toc = !targets.length ? "" : `<nav class="export-outline" style="margin-bottom:1.5em">${targets.map(({id, title}) =>
    `<a href="#${id}" style="display:block;color:inherit;overflow-wrap:anywhere">${escape(title)}</a>`).join("")}</nav>`;
  const imgCsp = compact ? "data: 'self' file:" : "data:";
  const html = `<!doctype html><html lang="und"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${imgCsp}; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>${escape(result.snapshot.title)}</title><style>${css}</style></head><body>${toc}<main>${body.join("")}</main>${failuresSection}</body></html>`;
  const bytes = encoder.encode(html);
  if (bytes.byteLength > maxMarkupBytes) throw new FormulaExportFailure("budget");
  const filename = `${safeName(result.snapshot.title)}.${compact ? "zip" : "html"}`;
  if (options.yieldToHost) await runWithExportSignal(signal,options.yieldToHost);
  throwIfAborted(signal);
  const output = compact ? buildPortableZip([{ path:"index.html", data:bytes },
    { path:"report.json", data:encoder.encode(JSON.stringify(report,null,2)+"\n") },...entries],signal) : bytes;
  const blob = new Blob([new Uint8Array(output)], {type:compact?"application/zip":"text/html;charset=utf-8"});
  // A queued Cancel during CRC, encode or Blob assembly must win before a caller can publish.
  if (options.yieldToHost) await runWithExportSignal(signal,options.yieldToHost);
  throwIfAborted(signal);
  // Successful asset slots with a non-null source were emitted into the body.
  options.onMembership?.({svgFormulaIds,
    rasterPaths:[...acceptedAssetPaths].flatMap(([path,src])=>src===null ? [] : [path])});
  const artifact = Object.freeze({format, filename, blob, report});
  if (!compact) portableArtifacts.set(artifact, ownImageSources);
  if (!compact && targets.length) pdfTargets.set(artifact, Object.freeze(targets));
  return artifact;
}
