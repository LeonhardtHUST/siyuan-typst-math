import { abortReason, throwIfAborted, withAbortScope } from "../../libs/abort-compat.ts";
import { StringLruCache } from "../../renderer/cache.ts";

export type ExportDisplay = "inline" | "block";
export type ExportFailureCode = "context" | "resource" | "compile" | "presentation" | "budget" | "stale";
export type ExportFormula = Readonly<{ id: string; source: string; display: ExportDisplay;
  blockId?: string; typstOverride?: string; katexOverride?: string }>;
export type ExportSnapshot = Readonly<{ docId: string; title: string; formulas: readonly ExportFormula[] }>;
export type ExportImage = Readonly<{ svg: string; width: number; height: number; baselineEm?: number }> | Readonly<{ mathml: string }>;
export type ExportFailure = Readonly<{ id: string; code: ExportFailureCode }>;
export type ExportResult = Readonly<{
  snapshot: ExportSnapshot;
  rows: readonly Readonly<{ formula: ExportFormula; imageKey: string | null }> [];
  images: readonly Readonly<{ key: string; image: ExportImage }> [];
  failures: readonly ExportFailure[];
  stats: Readonly<{ total: number; failed: number; rendered: number; reused: number }>;
}>;
export type ExportPlan = Readonly<{
  /** Versioned, complete identity: engine, prepared source, display, rendering settings and dependency digests. */
  key: string;
  render: (signal: AbortSignal) => Promise<ExportImage>;
}>;
export type ExportProgress = Readonly<{ completed: number; total: number; failed: number; rendered: number; reused: number }>;
export type ExportJobOptions = Readonly<{
  signal: AbortSignal;
  prepare: (formula: ExportFormula, signal: AbortSignal) => Promise<ExportPlan> | ExportPlan;
  progress?: (value: ExportProgress) => void;
  /** Yield back to the host at checkpoints so Cancel is actionable even on cache hits. */
  yieldToHost?: () => Promise<void>;
}>;

export class FormulaExportFailure extends Error {
  readonly code: ExportFailureCode;
  constructor(code: ExportFailureCode) { super(code); this.name = "FormulaExportFailure"; this.code = code; }
}

const maxFormulas = 12_000;
const maxInputUnits = 16 * 1024 * 1024;
const maxSvgUnits = 2 * 1024 * 1024;
const maxUniqueSvgUnits = 48 * 1024 * 1024;
const maxKeyUnits = 512 * 1024;
const finiteDimension = (value: number) => Number.isFinite(value) && value > 0 && value <= 100_000;

export function captureExportSnapshot(input: ExportSnapshot): ExportSnapshot {
  if (!/^[\w-]{1,128}$/.test(input.docId) || typeof input.title !== "string" || input.title.length > 1_024 ||
      !Array.isArray(input.formulas)) throw new FormulaExportFailure("context");
  if (input.formulas.length > maxFormulas) throw new FormulaExportFailure("budget");
  const ids = new Set<string>();
  let units = 0;
  const formulas = input.formulas.map(({ id, source, display, blockId, typstOverride, katexOverride }) => {
    const override = (value: string | undefined) => value === undefined || (typeof value === "string" && value.length <= 128);
    if (typeof id !== "string" || !/^[\w:-]{1,128}$/.test(id) || typeof source !== "string" ||
        (display !== "inline" && display !== "block") || ids.has(id) ||
        (blockId !== undefined && !/^\d{14}-[a-z0-9]{7}$/.test(blockId)) || !override(typstOverride) || !override(katexOverride) ||
        (display === "inline" && (typstOverride !== undefined || katexOverride !== undefined))) throw new FormulaExportFailure("context");
    ids.add(id);
    units += source.length;
    if (units > maxInputUnits) throw new FormulaExportFailure("budget");
    return Object.freeze({ id, source, display, ...(blockId === undefined ? {} : { blockId }),
      ...(typstOverride === undefined ? {} : { typstOverride }), ...(katexOverride === undefined ? {} : { katexOverride }) });
  });
  return Object.freeze({docId: input.docId, title: input.title, formulas: Object.freeze(formulas)});
}

function validImage(image: ExportImage): boolean {
  if (image == null || typeof image !== "object") return false;
  if ("mathml" in image) return typeof image.mathml === "string" && image.mathml.length > 0 && image.mathml.length <= 256_000;
  return typeof image.svg === "string" && image.svg.length > 0 && image.svg.length <= maxSvgUnits &&
    finiteDimension(image.width) && finiteDimension(image.height) &&
    (image.baselineEm === undefined || (Number.isFinite(image.baselineEm) && Math.abs(image.baselineEm) <= 100));
}

export function runWithExportSignal<T>(signal: AbortSignal, run: () => Promise<T> | T): Promise<T> {
  throwIfAborted(signal);
  return new Promise<T>((resolve, reject) => {
    const stop = () => reject(abortReason(signal));
    signal.addEventListener("abort", stop, { once: true });
    void Promise.resolve().then(() => { throwIfAborted(signal); return run(); }).then(resolve, reject)
      .finally(() => signal.removeEventListener("abort", stop));
  });
}

/** Per-plugin-lifetime incremental cache. No persistence; failed and cancelled jobs never populate it. */
export function createDocumentExportRunner() {
  const cache = new StringLruCache({ maxEntries: 2_048, maxBytes: 16 * 1024 * 1024 });
  let generation = new AbortController();
  return {
    clear() {
      cache.clear();
      const retired = generation;
      generation = new AbortController();
      retired.abort(new DOMException("Export runner disposed", "AbortError"));
    },
    async run(input: ExportSnapshot, options: ExportJobOptions): Promise<ExportResult> {
      return withAbortScope({ parents: [options.signal, generation.signal] }, async signal => {
        throwIfAborted(signal);
        const snapshot = captureExportSnapshot(input);
        const images = new Map<string, ExportImage>();
        const knownFailures = new Map<string, ExportFailureCode>();
        const fresh = new Set<string>();
        const failures: ExportFailure[] = [];
        const rows: { formula: ExportFormula; imageKey: string | null }[] = [];
        let rendered = 0, reused = 0, svgUnits = 0;
        const publish = () => options.progress?.(Object.freeze({ completed: rows.length, total: snapshot.formulas.length,
          failed: failures.length, rendered, reused }));
        const live = () => throwIfAborted(signal);
        publish();
        for (const formula of snapshot.formulas) {
          live();
          if (rows.length % 16 === 0 && options.yieldToHost) await runWithExportSignal(signal, options.yieldToHost);
          live();
          let phase: ExportFailureCode = "context";
          let key: string | null = null;
          try {
            const plan = await runWithExportSignal(signal, () => options.prepare(formula, signal));
            live();
            if (typeof plan.key !== "string" || plan.key.length === 0 || plan.key.length > maxKeyUnits) throw new FormulaExportFailure("context");
            key = plan.key;
            const failure = knownFailures.get(key);
            if (failure !== undefined) throw new FormulaExportFailure(failure);
            if (images.has(key)) reused++;
            else {
              phase = "compile";
              let image: ExportImage | undefined;
              const saved = cache.get(key);
              if (saved !== undefined) {
                try { image = JSON.parse(saved) as ExportImage; } catch { cache.delete(key); }
              }
              if (image !== undefined && !validImage(image)) { cache.delete(key); image = undefined; }
              const isFresh = image === undefined;
              if (image === undefined) {
                image = await runWithExportSignal(signal, () => plan.render(signal));
                live();
              }
              if (!validImage(image)) throw new FormulaExportFailure("presentation");
              const imageUnits = "mathml" in image ? image.mathml.length : image.svg.length;
              if (svgUnits + imageUnits > maxUniqueSvgUnits) throw new FormulaExportFailure("budget");
              svgUnits += imageUnits;
              if ("mathml" in image) images.set(key,Object.freeze({mathml:image.mathml}));
              else {
                const {svg,width,height,baselineEm} = image;
                images.set(key, Object.freeze({svg, width, height, ...(baselineEm === undefined ? {} : { baselineEm })}));
              }
              if (isFresh) { fresh.add(key); rendered++; }
              else reused++;
            }
            rows.push({ formula, imageKey: key });
          } catch (error) {
            live();
            const code = error instanceof FormulaExportFailure ? error.code : phase;
            if (key !== null) knownFailures.set(key, code);
            failures.push(Object.freeze({ id: formula.id, code }));
            rows.push({ formula, imageKey: null });
          }
          publish();
        }
        live();
        // Write only after the entire job finishes. No half-finished attempt can publish an increment.
        for (const key of fresh) cache.set(key, JSON.stringify(images.get(key)));
        return Object.freeze({ snapshot, rows: Object.freeze(rows.map(row=>Object.freeze(row))),
          images: Object.freeze([...images].map(([key, image])=>Object.freeze({ key, image }))), failures: Object.freeze(failures),
          stats: Object.freeze({ total: rows.length, failed: failures.length, reused, rendered }) });
      });
    },
  };
}
