import type { NavEntry } from "../structure-tags/navigation.ts";
import { createAbortScope, throwIfAborted } from "../../libs/abort-compat.ts";
import { captureDocumentMarkup, type CapturedMarkup } from "./document-export-host.ts";
import { createDocumentExportRunner, FormulaExportFailure, runWithExportSignal, type ExportJobOptions, type ExportProgress, type ExportResult } from "./document-export-job.ts";
import { packageDocumentExport, type DocumentExportFormat, type PackagedDocument } from "./document-export-files.ts";
import { nativeDocumentExportInput } from "./document-export-input.ts";
import { toWorkspacePath } from "../resources/kernel-file.ts";

type Input = ReturnType<typeof nativeDocumentExportInput>;
type EnginePlan = Readonly<{ prepare: ExportJobOptions["prepare"];
  /** Optional readback for non-HTML snapshot dependencies. */
  assertCurrent?: (signal: AbortSignal) => Promise<void>;
  /** Last synchronous fence after all async dependency reads. */
  assertPublication?: () => void;
  /** Private, per-run evidence for the given published Typst SVG formula IDs. */
  resourceVersions?: (formulaIds: readonly string[]) => Iterable<readonly [workspacePath: string, sha256: string]> }>;
export type ExportPipelineProgress = Readonly<{ stage: "read" | "compile" | "assemble" | "verify" } & Partial<ExportProgress>>;
export type ExportPipelineOptions = Readonly<{
  navigation?(docId:string, signal:AbortSignal):Promise<readonly NavEntry[]>;
  document: Document;
  input?: Input;
  createPlan: (capture: CapturedMarkup, attrs: Awaited<ReturnType<Input["attrs"]>>, signal: AbortSignal) => Promise<EnginePlan> | EnginePlan;
  yieldToHost?: () => Promise<void>;
}>;

/** Builds artifacts only; the calling UI owns confirmation and download. */
export function createPortableDocumentExporter(options: ExportPipelineOptions) {
  const input = options.input ?? nativeDocumentExportInput();
  const runner = createDocumentExportRunner();
  const yieldToHost = options.yieldToHost ?? (() => new Promise<void>(resolve => setTimeout(resolve,0)));
  let current: AbortController | null = null;
  let disposed = false;
  const abort = () => current?.abort(new DOMException("Document export cancelled", "AbortError"));
  const verifySnapshot = async (
    signal: AbortSignal,
    engine: EnginePlan,
    captured: Awaited<ReturnType<Input["snapshot"]>>,
    markup: CapturedMarkup,
    verifyRasters?: () => Promise<void>,
  ) => {
    throwIfAborted(signal);
    const verify = engine.assertCurrent;
    if (verify) await runWithExportSignal(signal, () => verify(signal));
    if (verifyRasters) await verifyRasters();
    // Lute marshals attributes from Go maps; equal DOM can have a different
    // attribute order. Compare canonical export structure rather than bytes.
    const { docId, title } = markup.snapshot;
    await runWithExportSignal(signal, () => captured.assertCurrent(signal, html => html === captured.html ||
      JSON.stringify(captureDocumentMarkup(options.document, html, {docId, title})) === JSON.stringify(markup)));
  };
  return {
    get active() { return current !== null; },
    cancel: abort,
    dispose() { disposed = true; abort(); runner.clear(); },
    /**
     * Compile every Typst formula in the document without packaging an artifact.
     * The native-export takeover uses the same formula/SVG pairs as the plugin's
     * portable export, so both paths share one rendering contract and cache.
     */
    async bake(docId: string, title: string, signal?: AbortSignal): Promise<ExportResult> {
      if (disposed) throw new DOMException("Document exporter disposed", "AbortError");
      if (current !== null) throw new FormulaExportFailure("context");
      const own = new AbortController();
      current = own;
      const scope = signal === undefined ? undefined : createAbortScope({ parents: [own.signal, signal] });
      const combined = scope?.signal ?? own.signal;
      try {
        const captured = await runWithExportSignal(combined, () => input.snapshot(docId, combined));
        throwIfAborted(combined);
        const markup = captureDocumentMarkup(options.document, captured.html, {docId, title});
        const engine = await runWithExportSignal(combined, () => options.createPlan(markup, captured.attrs, combined));
        throwIfAborted(combined);
        const rendered = await runner.run(markup.snapshot, {signal: combined, prepare: engine.prepare, yieldToHost});
        await verifySnapshot(combined, engine, captured, markup);
        engine.assertPublication?.();
        throwIfAborted(combined);
        return rendered;
      } finally {
        scope?.dispose();
        if (current === own) current = null;
      }
    },
    async run(docId: string, title: string, format: DocumentExportFormat,
      progress?: (value: ExportPipelineProgress) => void): Promise<PackagedDocument> {
      if (disposed) throw new DOMException("Document exporter disposed", "AbortError");
      if (current !== null) throw new FormulaExportFailure("context");
      const own = new AbortController();
      current = own;
      const {signal} = own;
      const report = (stage: ExportPipelineProgress["stage"], state?: ExportProgress) =>
        progress?.(Object.freeze({stage,...state}));
      try {
        report("read");
        const captured = await runWithExportSignal(signal,()=>input.snapshot(docId,signal));
        throwIfAborted(signal);
        const markup = captureDocumentMarkup(options.document,captured.html,{docId,title});
        const engine = await runWithExportSignal(signal,()=>options.createPlan(markup,captured.attrs,signal));
        throwIfAborted(signal);
        const rendered = await runner.run(markup.snapshot,{signal,prepare:engine.prepare,
          progress:p=>report("compile",p),yieldToHost});
        throwIfAborted(signal);
        report("assemble");
        const assetVersions = new Map<string,{size:number; sha:string; mime:string}>();
        let svgFormulaIds: readonly string[] = [], rasterPaths: readonly string[] = [];
        const sha = async (bytes:Uint8Array) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new Uint8Array(bytes))),
          x=>x.toString(16).padStart(2,"0")).join("");
        const navigation = markup.anchors?.size ? await options.navigation?.(docId,signal) : undefined;
        const artifact = await packageDocumentExport(markup,rendered,{signal,format,navigation,
          async loadAsset(path, taskSignal, ceiling) {
            const asset = await input.asset(path,taskSignal,ceiling);
            if (asset && asset.bytes.byteLength > 0 && asset.bytes.byteLength <= ceiling) {
              const ownBytes = new Uint8Array(asset.bytes);
              assetVersions.set(path,{size:ownBytes.length,sha:await sha(ownBytes),mime:asset.mime});
              return {mime:asset.mime,bytes:ownBytes};
            }
            return asset;
          },
          onMembership(members) { ({svgFormulaIds,rasterPaths}=members); },
          yieldToHost});
        throwIfAborted(signal);
        report("verify");
        await verifySnapshot(signal, engine, captured, markup, async () => {
          // Verification never reads more than the captured bounded aggregate.
          for (const [path,version] of assetVersions) {
            try {
              const now = await runWithExportSignal(signal,()=>input.asset(path,signal,version.size));
              if (!now || now.mime !== version.mime || now.bytes.length !== version.size ||
                  await runWithExportSignal(signal,()=>sha(now.bytes)) !== version.sha) throw new FormulaExportFailure("stale");
            } catch { throwIfAborted(signal); throw new FormulaExportFailure("stale"); }
          }
        });
        engine.assertPublication?.();
        throwIfAborted(signal);
        if (engine.resourceVersions && svgFormulaIds.length > 0 && rasterPaths.length > 0) {
          const rasters = new Map<string,string>();
          for (const path of rasterPaths) {
            const version = assetVersions.get(path);
            // Packaging already admitted this decoded assets/ path.
            const workspacePath = toWorkspacePath(path);
            if (!version || workspacePath === null) throw new FormulaExportFailure("stale");
            rasters.set(workspacePath,version.sha);
          }
          // Agreement of captured bytes, not an atomic workspace snapshot.
          // A document-local shadow is a different origin, even when its
          // virtual reference matches the raster's path verbatim.
          for (const [path,sha] of engine.resourceVersions(svgFormulaIds)) {
            const raster = rasters.get(path);
            if (raster !== undefined && raster !== sha) throw new FormulaExportFailure("stale");
          }
        }
        return artifact;
      } finally {
        if (current === own) current = null;
      }
    },
  };
}
