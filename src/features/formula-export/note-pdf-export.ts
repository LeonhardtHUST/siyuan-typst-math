import { createAbortScope, throwIfAborted } from "../../libs/abort-compat.ts";
import type { TypstNotePdfCompileService } from "../../typst/worker-service.ts";
import { protocolLimits } from "../../typst/worker-protocol.ts";
import type { PackagedDocument } from "./document-export-files.ts";
import { FormulaExportFailure, runWithExportSignal } from "./document-export-job.ts";
import { prepareNotePdfSource } from "./note-pdf-source.ts";

export type ExportedNotePdf = Readonly<Pick<PackagedDocument, "blob" | "filename" | "report">>;

/** Reuse the isolated Worker for exactly one generated note, not the editor's compiler or the last file-picker VFS. */
export async function compileExportedNotePdf(options: Readonly<{
  document: Document;
  artifact: PackagedDocument;
  signal: AbortSignal;
  create: () => TypstNotePdfCompileService;
}>): Promise<ExportedNotePdf> {
  const { document, artifact, create } = options;
  const scope = createAbortScope({ parents: [options.signal], timeoutMs: 90_000 });
  const { signal } = scope;
  let worker: TypstNotePdfCompileService | undefined;
  try {
    const input = await runWithExportSignal(signal, () => prepareNotePdfSource(document, artifact, signal));
    throwIfAborted(signal);
    const lease = worker = create();
    const result = await runWithExportSignal(signal, () => lease.compileNotePdf(input, signal));
    throwIfAborted(signal);
    if (result.kind === "cancelled") throw new DOMException("PDF generation cancelled", "AbortError");
    if (result.kind === "compile-error") throw new FormulaExportFailure("compile");
    const bytes = new Uint8Array(result.bytes);
    if (bytes.byteLength < 5 || bytes.byteLength > protocolLimits.maxPdfOutputBytes ||
        bytes[0] !== 37 || bytes[1] !== 80 || bytes[2] !== 68 || bytes[3] !== 70 || bytes[4] !== 45) {
      throw new FormulaExportFailure("presentation");
    }
    // Do not retain the compiler/VFS with the ready download or publish a
    // result after cancellation; callers only receive inert PDF bytes.
    const blob = new Blob([bytes], {type: "application/pdf"});
    throwIfAborted(signal);
    const warnings = result.diagnostics.filter(item => item.severity === "warning").length;
    const report = warnings === 0 ? input.report : Object.freeze({...input.report, failures:Object.freeze([
      ...input.report.failures, {id:"pdf", code:"pdf-typst-layout-warning"},
    ])});
    return Object.freeze({blob, filename:input.filename, report});
  } finally {
    scope.dispose();
    worker?.dispose();
  }
}
