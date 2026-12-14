import { throwIfAborted, withAbortScope } from "../../libs/abort-compat.ts";
import { FormulaExportFailure, type ExportImage } from "../formula-export/document-export-job.ts";
import type { ExportJob, ExportResult } from "./export-bridge.ts";
import { renderFormulaExport } from "./export-renderer.ts";

type Handler = (id: unknown) => Promise<void>;
type Rpc = {
  bind(method: string, handler: Handler): void;
  unbind(method: string, handler: Handler): void;
  call: {
    claimExport(id: string): Promise<{ token: string; job: ExportJob } | null>;
    validateExport(id: string, token: string): Promise<boolean>;
    completeExport(id: string, token: string, result: ExportResult): Promise<boolean>;
  };
};

async function encode(job: ExportJob, image: ExportImage) {
  if (job.format === "mathml" && "mathml" in image) {
    return new Blob([image.mathml], {type: "application/mathml+xml"});
  }
  if (job.format === "mathml" || !("svg" in image)) throw new FormulaExportFailure("presentation");
  return renderFormulaExport(image, { ...job, format: job.format });
}

export function installFormulaExportClient(plugin: unknown, render: (job: ExportJob, signal: AbortSignal) => Promise<ExportImage>) {
  const rpc = (plugin as {kernel?: {rpc?: Rpc}}).kernel?.rpc;
  if (!rpc?.bind) return () => {};
  const lifetime = new AbortController();
  const handle = async (id: unknown) => {
    if (typeof id !== "string" || lifetime.signal.aborted) return;
    const claim = await rpc.call.claimExport(id).catch(() => null);
    if (!claim) return;
    const {job, token} = claim;
    let uploading = false;
    const result = await withAbortScope({parents: [lifetime.signal], timeoutMs: 40_000}, async (signal): Promise<ExportResult> => {
      const image = await render(job, signal);
      throwIfAborted(signal);
      const file = await encode(job, image);
      if (!file.size || file.size > 16 * 1024 * 1024) throw new FormulaExportFailure("budget");
      const name = "typst-formula-" + crypto.randomUUID() + "." + (job.format === "mathml" ? "mml" : job.format);
      const form = new FormData();
      form.append("assetsDirPath", "/assets/");
      form.append("file[]", file, name);
      throwIfAborted(signal);
      if (await rpc.call.validateExport(id, token) !== true) return {ok: false, error: "stale"};
      throwIfAborted(signal);
      uploading = true;
      const response = await fetch("/api/asset/upload", {method: "POST", body: form, redirect: "error", signal});
      if (!response.ok) return {ok: false, error: "upload-http-" + response.status};
      const payload = await response.json();
      const path = payload?.data?.succMap?.[name];
      if (payload?.code !== 0 || typeof path !== "string") return {ok: false, error: "export-unconfirmed"};
      return {ok: true, path, bytes: file.size};
    }).catch((error): ExportResult => ({ok: false, error: uploading ? "export-unconfirmed" :
      error instanceof FormulaExportFailure ? error.code : "export-failed"}));
    await rpc.call.completeExport(id, token, result).catch(() => false);
  };
  rpc.bind("formulaExport", handle);
  return () => {
    lifetime.abort();
    rpc.unbind("formulaExport", handle);
  };
}
