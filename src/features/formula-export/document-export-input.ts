import { abortReason, createAbortScope, throwIfAborted } from "../../libs/abort-compat.ts";
import { FormulaExportFailure } from "./document-export-job.ts";
import { isOwnedRasterAssetPath } from "./document-export-host.ts";
import type { ExportRaster } from "./document-export-files.ts";
import { repairMathContentAttributes } from "./repair-math-content.ts";

type Request = (path: string, init: RequestInit) => Promise<Response>;
const docPattern = /^\d{14}-[a-z0-9]{7}$/;
const previewMaxBytes = 24 * 1024 * 1024;
const assetMaxBytes = 8 * 1024 * 1024;
const attrMaxBytes = 1024 * 1024;
const jsonDecoder = new TextDecoder("utf-8", { fatal: true });

export async function readBoundedExportResponse(response: Response, limit: number, signal: AbortSignal): Promise<Uint8Array> {
  const size = Number(response.headers.get("content-length"));
  if (Number.isFinite(size) && size > limit) {
    void response.body?.cancel().catch(()=>{});
    throw new FormulaExportFailure("budget");
  }
  const reader = response.body?.getReader();
  if (!reader) throw new FormulaExportFailure("resource");
  const abortRead = () => { void reader.cancel(abortReason(signal)).catch(()=>{}); };
  signal.addEventListener("abort",abortRead,{once:true});
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      throwIfAborted(signal);
      const chunk = await reader.read();
      if (chunk.done) break;
      total += chunk.value.byteLength;
      if (total > limit) throw new FormulaExportFailure("budget");
      chunks.push(chunk.value);
    }
    throwIfAborted(signal);
  } catch (error) {
    void reader.cancel().catch(()=>{});
    throw error;
  } finally {
    signal.removeEventListener("abort",abortRead);
    reader.releaseLock();
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk,offset); offset += chunk.byteLength; }
  return bytes;
}

export function nativeDocumentExportInput(request: Request = (path, init) => fetch(new URL(path,window.location.origin), init)) {
  const post = async (path: string, id: string, limit: number, signal: AbortSignal): Promise<unknown> => {
    if (!docPattern.test(id)) throw new FormulaExportFailure("context");
    throwIfAborted(signal);
    const response = await request(path, { method:"POST", credentials:"same-origin", redirect:"error", cache:"no-store", signal,
      headers:{"content-type":"application/json"}, body:JSON.stringify({id}) });
    if (!response.ok || response.redirected) throw new FormulaExportFailure("resource");
    const parsed = JSON.parse(jsonDecoder.decode(await readBoundedExportResponse(response,limit,signal))) as {code?:unknown; data?:unknown};
    if (parsed === null || parsed.code !== 0 || parsed.data === null || typeof parsed.data !== "object") throw new FormulaExportFailure("resource");
    return parsed.data;
  };
  const reader = {
    async referenceSource(docId: string, signal: AbortSignal): Promise<string> {
      const data = await post("/api/block/getBlockKramdown",docId,previewMaxBytes,signal) as {kramdown?:unknown};
      return typeof data.kramdown === "string" ? data.kramdown : "";
    },
    async preview(docId: string, signal: AbortSignal): Promise<string> {
      const data = await post("/api/export/preview",docId,previewMaxBytes,signal) as {html?:unknown};
      if (typeof data.html !== "string") throw new FormulaExportFailure("resource");
      return repairMathContentAttributes(data.html);
    },
    async attrs(docId: string, signal: AbortSignal): Promise<Readonly<{typstOverride?:string; katexOverride?:string}>> {
      const data = await post("/api/attr/getBlockAttrs",docId,attrMaxBytes,signal) as Record<string,unknown>;
      const typstOverride = data["custom-typstmath"], katexOverride = data["custom-katexmath"];
      return Object.freeze({...(typeof typstOverride === "string" && typstOverride.length <= 128 ? {typstOverride}:{}),
        ...(typeof katexOverride === "string" && katexOverride.length <= 128 ? {katexOverride}:{})});
    },
    async asset(path: string, signal: AbortSignal, limitBytes = assetMaxBytes): Promise<ExportRaster | null> {
      if (!Number.isSafeInteger(limitBytes) || limitBytes <= 0 || limitBytes > assetMaxBytes) throw new FormulaExportFailure("budget");
      if (!isOwnedRasterAssetPath(path)) return null;
      const ext = /\.(png|jpe?g|gif|webp)$/i.exec(path)?.[1].toLowerCase();
      if (!ext) return null;
      const mime = ext === "png" ? "image/png" : ext === "gif" ? "image/gif" : ext === "webp" ? "image/webp" : "image/jpeg";
      throwIfAborted(signal);
      const url = `/${path.split("/").map(encodeURIComponent).join("/")}`;
      const response = await request(url,{method:"GET",credentials:"same-origin",redirect:"error",cache:"no-store",signal});
      if (!response.ok || response.redirected) return null;
      const reported = response.headers.get("content-type")?.split(";",1)[0].trim().toLowerCase();
      if (reported !== undefined && reported !== "application/octet-stream" && reported !== mime) {
        void response.body?.cancel().catch(()=>{});
        return null;
      }
      return {mime,bytes:await readBoundedExportResponse(response,limitBytes,signal)};
    },
  };
  const readPair = async (docId: string, parent: AbortSignal) => {
    const batch = new AbortController();
    const scope = createAbortScope({ parents: [parent, batch.signal] });
    const { signal } = scope;
    try {
      return await Promise.all([reader.preview(docId,signal),reader.attrs(docId,signal)]);
    } catch (error) {
      // Cancel the sibling without waiting for a request that may ignore abort.
      batch.abort(error);
      throw error;
    } finally {
      scope.dispose();
    }
  };
  return {
    ...reader,
    /** Kernel has no cross-endpoint transaction. Compare the same native reads
     * before publication; never combine a new HTML snapshot with an old result. */
    async snapshot(docId: string, signal: AbortSignal) {
      const [html, attrs] = await readPair(docId,signal);
      return Object.freeze({html,attrs,async assertCurrent(check:AbortSignal, matchesPreview: (markup:string)=>boolean = value=>value===html) {
        const [now, a] = await readPair(docId,check);
        throwIfAborted(check);
        if (a.typstOverride !== attrs.typstOverride || a.katexOverride !== attrs.katexOverride || !matchesPreview(now)) {
          throw new FormulaExportFailure("stale");
        }
      }});
    },
  };
}
