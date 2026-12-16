import type { ReferenceTable } from "../formula-export/document-export-references.ts";
import type { NavEntry } from "../structure-tags/navigation.ts";
/**
 * Native export takeover, renderer-level and host-agnostic.
 *
 * SiYuan's export path is:
 *   menu -> kernel export HTML -> (a) PDF preview window or (b) onExport()
 * The renderer fetches a content fragment for HTML and Android/iOS printing.
 * Electron PDF instead stores a temporary page that requests its preview
 * content in a separate window. Both paths preserve SiYuan's menus, options
 * and save workflow; the plugin does not call the native bridges.
 */

import type { ExportResult } from "../formula-export/document-export-job.ts";
import { buildNativeFormulaMap, type BuildFormulaMapOptions } from "./formula-image-map.ts";
import { transformNativeExportMath, type NativeExportDocument } from "./export-math-transform.ts";
import { buildPreviewTransformScript, injectPreviewTransform } from "./preview-transform.ts";

export type NativeExportBake = (docId: string, title: string, signal: AbortSignal) => Promise<ExportResult & {references?: ReferenceTable}>;

export type NativeExportHookStats = Readonly<{
  htmlRequests: number;
  htmlTransformed: number;
  htmlFallback: number;
  previewRequests: number;
  previewInjected: number;
  previewFallback: number;
  formulasReplaced: number;
  formulasMissing: number;
}>;

export type NativeExportHookOptions = Readonly<{
  navigation?(docId:string, signal:AbortSignal):Promise<readonly NavEntry[]>;
  bake: NativeExportBake;
  document: NativeExportDocument;
  /** Origin used to classify same-origin export calls; production uses location.origin. */
  origin: string;
  title?: () => string;
  /** Checked at request time: the mobile app prints the preview response from this renderer. */
  nativeMobilePrint?: () => boolean;
  timeoutMs?: number;
  maxMapBytes?: number;
  /** Injectable SVG sanitizer for unit tests; production uses the pinned one. */
  sanitize?: BuildFormulaMapOptions["sanitize"];
  logger?: Pick<Console, "warn">;
}>;

export type NativeExportHook = Readonly<{
  dispose(): void;
  stats(): NativeExportHookStats;
}>;

export type NativeExportFetch = NativeExportHook & Readonly<{ fetch: typeof fetch }>;

const docIdPattern = /^\d{14}-[a-z0-9]{7}$/;
const installedMarker = "__typstNativeExportFetch";
const defaultTimeoutMs = 45_000;

type JsonBody = Record<string, unknown>;

function parseJsonBody(init: RequestInit | undefined): JsonBody | null {
  if (init === undefined || typeof init.body !== "string" || init.body.length === 0) return null;
  try {
    const value = JSON.parse(init.body) as unknown;
    return value !== null && typeof value === "object" && !Array.isArray(value) ? value as JsonBody : null;
  } catch {
    return null;
  }
}

function sameOriginPath(input: RequestInfo | URL, origin: string): string | null {
  const raw = typeof input === "string" ? input : input instanceof URL ? input.href :
    typeof Request !== "undefined" && input instanceof Request ? input.url : String(input);
  try {
    const url = new URL(raw, origin);
    if (url.origin !== origin) return null;
    return url.pathname;
  } catch {
    return null;
  }
}

function isExportHtmlPath(path: string): boolean {
  // HTML (SiYuan) and HTML (Markdown) both return a `content` fragment that the
  // host renders with KaTeX; Word returns a docx directly and is left native.
  return path.endsWith("/api/export/exportHTML") || path.endsWith("/api/export/exportMdHTML");
}

function isPreviewContentPath(path: string): boolean {
  return path.endsWith("/api/export/exportTempContent");
}

function isPdfPreviewPage(content: string): boolean {
  // `renderPDF` sets data-export-pdf and requests exportPreviewHTML; other
  // consumers of exportTempContent (e.g. image previews) have neither.
  return content.includes('data-export-pdf="true"') && content.includes("/api/export/exportPreviewHTML");
}

function responseWithJson(text: string, response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("content-type", "application/json");
  headers.delete("content-length");
  headers.delete("content-encoding");
  return new Response(text, { status: response.status, statusText: response.statusText, headers });
}

async function withTimeout<T>(run: (signal: AbortSignal) => Promise<T>, timeoutMs: number, ...signals: Array<AbortSignal | null | undefined>): Promise<T> {
  const controller = new AbortController();
  const sources = signals.filter((signal): signal is AbortSignal => signal != null);
  const aborters = sources.map((signal) => () => controller.abort(signal.reason));
  const onAbort = () => rejectAbort(controller.signal.reason);
  let rejectAbort!: (reason: unknown) => void;
  const aborted = new Promise<never>((_resolve, reject) => { rejectAbort = reject; });
  const timer = setTimeout(() => controller.abort(new DOMException("Native export bake timed out", "TimeoutError")), Math.max(1, timeoutMs));
  controller.signal.addEventListener("abort", onAbort, { once: true });
  try {
    for (const [index, source] of sources.entries()) {
      const abort = aborters[index]!;
      if (source.aborted) {
        abort();
        return await aborted;
      }
      source.addEventListener("abort", abort, { once: true });
    }
    return await Promise.race([aborted, run(controller.signal)]);
  } finally {
    clearTimeout(timer);
    controller.signal.removeEventListener("abort", onAbort);
    sources.forEach((source, index) => source.removeEventListener("abort", aborters[index]!));
  }
}

function emptyStats(): NativeExportHookStats {
  return Object.freeze({ htmlRequests: 0, htmlTransformed: 0, htmlFallback: 0, previewRequests: 0,
    previewInjected: 0, previewFallback: 0, formulasReplaced: 0, formulasMissing: 0 });
}

/**
 * Build a wrapped fetch. Tests call this directly with a mock `original`;
 * production uses `installNativeExportTakeoverOn`.
 */
export function createNativeExportFetch(original: typeof fetch, options: NativeExportHookOptions): NativeExportFetch {
  const lifecycle = new AbortController();
  const counters = { htmlRequests: 0, htmlTransformed: 0, htmlFallback: 0, previewRequests: 0,
    previewInjected: 0, previewFallback: 0, formulasReplaced: 0, formulasMissing: 0 };
  const title = options.title ?? (() => "");
  const timeoutMs = options.timeoutMs ?? defaultTimeoutMs;
  const logger = options.logger ?? console;

  const bakeMap = async (docId: string, signal: AbortSignal) => {
    const result = await options.bake(docId, title(), signal);
    const mapped = buildNativeFormulaMap(result, {
      ...(options.sanitize === undefined ? {} : { sanitize: options.sanitize }),
      ...(options.maxMapBytes === undefined ? {} : { maxBytes: options.maxMapBytes }),
    });
    const navigation = await options.navigation?.(docId,signal);
    return mapped.stats.entries === 0 && !navigation?.length && !result.references ? null : {...mapped,navigation,references:result.references};
  };

  const wrapped = async function (input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    if (lifecycle.signal.aborted) return original(input, init);
    const path = sameOriginPath(input, options.origin);
    if (path === null || init === undefined || init.method?.toUpperCase() !== "POST") {
      return original(input, init);
    }
    const body = parseJsonBody(init);
    if (body === null) return original(input, init);

    let mobilePrint = false;
    if (path === "/api/export/exportPreviewHTML" && body.pdf === true) {
      try { mobilePrint = options.nativeMobilePrint?.() === true; }
      catch { /* Failure to detect a bridge must not block the host's request. */ }
    }
    if (mobilePrint || isExportHtmlPath(path)) {
      counters.htmlRequests += 1;
      const docId = body.id;
      if (typeof docId !== "string" || !docIdPattern.test(docId) || (!mobilePrint && body.pdf === true)) {
        return original(input, init);
      }
      // Native export can write files/folders. Dispatch once; any subsequent
      // parse or transform failure returns the original, still-readable response.
      const response = await original(input, init);
      if (!response.ok || lifecycle.signal.aborted) return response;
      try {
        const json = await response.clone().json() as { code?: unknown; data?: { content?: unknown } } | null;
        if (json?.code !== 0 || typeof json.data?.content !== "string") return response;
        const mapped = await withTimeout((signal) => bakeMap(docId, signal), timeoutMs, init.signal, lifecycle.signal);
        if (mapped === null) {
          counters.htmlFallback += 1;
          return response;
        }
        const transformed = transformNativeExportMath(json.data.content, mapped.map, options.document, mobilePrint ? mapped.navigation : undefined, mapped.references);
        counters.formulasMissing += transformed.missing;
        if (transformed.replaced === 0 && !transformed.navigated) {
          counters.htmlFallback += 1;
          return response;
        }
        json.data.content = transformed.html;
        const transformedResponse = responseWithJson(JSON.stringify(json), response);
        if (response.body !== null) void response.body.cancel().catch(() => {});
        counters.htmlTransformed += 1;
        counters.formulasReplaced += transformed.replaced;
        return transformedResponse;
      } catch (error) {
        logger.warn("[typst] native HTML export takeover fell back:", error);
        counters.htmlFallback += 1;
        return response;
      }
    }

    if (isPreviewContentPath(path)) {
      counters.previewRequests += 1;
      const docId = body.id;
      const content = body.content;
      if (typeof docId !== "string" || !docIdPattern.test(docId) || typeof content !== "string" || !isPdfPreviewPage(content)) {
        return original(input, init);
      }
      let nextInit = init;
      try {
        const mapped = await withTimeout((signal) => bakeMap(docId, signal), timeoutMs, init.signal, lifecycle.signal);
        if (mapped !== null) {
          const nextBody = JSON.stringify({ ...body, content: injectPreviewTransform(content, buildPreviewTransformScript(mapped.map,mapped.navigation,mapped.references)) });
          const headers = new Headers(init.headers);
          headers.delete("content-length");
          nextInit = { ...init, body: nextBody, headers };
          counters.previewInjected += 1;
        } else {
          counters.previewFallback += 1;
        }
      } catch (error) {
        logger.warn("[typst] native PDF preview takeover fell back:", error);
        counters.previewFallback += 1;
      }
      return original(input, nextInit);
    }

    return original(input, init);
  } as typeof fetch & { [installedMarker]?: boolean };

  wrapped[installedMarker] = true;
  return Object.freeze({
    fetch: wrapped,
    dispose() {
      delete wrapped[installedMarker];
      lifecycle.abort();
    },
    stats: () => Object.freeze({ ...counters }),
  });
}

/**
 * Install on a window-like object. The disposer restores the exact previous
 * fetch only when our wrapper is still the current one, so a later installer
 * is never clobbered.
 */
export function installNativeExportTakeoverOn(
  target: { fetch: typeof fetch },
  options: NativeExportHookOptions,
): NativeExportHook {
  const original = target.fetch;
  if ((original as typeof fetch & { [installedMarker]?: boolean })[installedMarker] === true) {
    return Object.freeze({ dispose() {}, stats: emptyStats });
  }
  const created = createNativeExportFetch(original, options);
  target.fetch = created.fetch;
  return Object.freeze({
    dispose() {
      if (target.fetch === created.fetch) target.fetch = original;
      created.dispose();
    },
    stats: created.stats,
  });
}
