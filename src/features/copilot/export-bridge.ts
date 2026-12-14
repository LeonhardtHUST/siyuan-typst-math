/** One selected SiYuan frontend renders the saved formula and uploads the asset. */
export type ExportJob = Readonly<{
  documentId: string;
  blockId: string;
  slot: number;
  revision: string;
  source: string;
  engine: "typst" | "katex";
  display: "inline" | "block";
  format: "svg" | "png" | "webp" | "mathml";
  scale: number;
  background: string | null;
  equationNumber: string | null;
}>;

export type ExportResult = { ok: true; path: string; bytes: number } | { ok: false; error: string };

export interface ExportRpc {
  bind(method: string, handler: (...args: unknown[]) => unknown): Promise<unknown>;
  broadcast(method: string, params: string[]): Promise<unknown>;
}

type Pending = {
  job: ExportJob;
  token?: string;
  validate?: () => Promise<boolean>;
  state: "waiting" | "claimed" | "checking" | "uploading";
  timer: ReturnType<typeof setTimeout>;
  resolve: (result: ExportResult) => void;
};

const failure = (error: string): ExportResult => ({ ok: false, error });

/** Never forward arbitrary RPC payloads, host errors or untrusted links to the model. */
function receipt(task: Pending, value: unknown): ExportResult {
  const result = value as Record<string, unknown> | null;
  if (result?.ok === false && typeof result.error === "string" && /^[a-z][a-z0-9-]{0,63}$/.test(result.error)) {
    return failure(result.error);
  }
  const ext = task.job.format === "mathml" ? "mml" : task.job.format;
  if (task.state === "uploading" && result?.ok === true &&
      typeof result.path === "string" && /^assets\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,254}$/.test(result.path) &&
      result.path.endsWith("." + ext) &&
      typeof result.bytes === "number" && Number.isSafeInteger(result.bytes) && result.bytes > 0) {
    return { ok: true, path: result.path, bytes: result.bytes };
  }
  return failure("export-unconfirmed");
}

export function createExportBridge(rpc?: ExportRpc) {
  const pending = new Map<string, Pending>();
  let ready = false;

  function finish(id: string, result: ExportResult) {
    const task = pending.get(id);
    if (!task) return;
    clearTimeout(task.timer);
    pending.delete(id);
    task.resolve(result);
  }

  function claimExport(id: unknown) {
    if (typeof id !== "string") return null;
    const task = pending.get(id);
    if (!task || task.state !== "waiting") return null;
    // No await between the check and the claim. Other open windows see only the ID.
    task.token = crypto.randomUUID();
    task.state = "claimed";
    clearTimeout(task.timer);
    task.timer = setTimeout(() => finish(id, failure("export-unconfirmed")), 45_000);
    return { token: task.token, job: task.job };
  }

  async function validateExport(id: unknown, token: unknown) {
    if (typeof id !== "string" || typeof token !== "string") return false;
    const task = pending.get(id);
    if (!task || task.token !== token || task.state !== "claimed") return false;
    task.state = "checking";
    try {
      if (task.validate && !await task.validate()) {
        finish(id, failure("stale"));
        return false;
      }
    } catch {
      finish(id, failure("read-failed"));
      return false;
    }
    // A timeout or cancellation during the snapshot check must prevent upload.
    if (pending.get(id) !== task) return false;
    task.state = "uploading";
    return true;
  }

  function completeExport(id: unknown, token: unknown, result: unknown) {
    if (typeof id !== "string" || typeof token !== "string") return false;
    const task = pending.get(id);
    if (!task || task.token !== token) return false;
    finish(id, receipt(task, result));
    return true;
  }

  async function bind() {
    if (!rpc || ready) return;
    await rpc.bind("claimExport", claimExport);
    await rpc.bind("validateExport", validateExport);
    await rpc.bind("completeExport", completeExport);
    ready = true;
  }

  async function request(job: ExportJob, validate?: () => Promise<boolean>): Promise<ExportResult> {
    if (!rpc || !ready) return failure("frontend-unavailable");
    if (pending.size >= 4) return failure("busy");
    const id = crypto.randomUUID();
    return new Promise(resolve => {
      const unavailable = () => {
        if (pending.get(id)?.state === "waiting") finish(id, failure("frontend-unavailable"));
      };
      const timer = setTimeout(unavailable, 3_000);
      pending.set(id, { job, validate, state: "waiting", timer, resolve });
      // Do not await broadcast: even a stalled transport must respect the deadline.
      try {
        rpc.broadcast("formulaExport", [id]).catch(unavailable);
      } catch { unavailable(); }
    });
  }

  return { bind, request };
}
