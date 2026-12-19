import { throwIfAborted, withAbortScope } from "../../libs/abort-compat.ts";
import { StringLruCache } from "../../renderer/cache.ts";
import type { CompileDiagnostic } from "../../renderer/compile-outcome.ts";
import { FormulaExportFailure } from "../formula-export/document-export-job.ts";
import type { DebugIssue, DebugJob, DebugResult } from "./debug-bridge.ts";

function category(message: string, severity: DebugIssue["severity"]): DebugIssue["code"] {
  if (/unknown variable|unknown symbol|unknown font/i.test(message)) return "unknown";
  if (/expected group|missing argument/i.test(message)) return "argument";
  if (/unclosed|delimiter|mismatched|expected ['`][\]}$)]/i.test(message)) return "delimiter";
  if (/argument|expected .*found|parameter/i.test(message)) return "argument";
  if (/undefined control sequence/i.test(message)) return "command";
  if (/double (sub|super)script/i.test(message)) return "script";
  if (/unexpected|expected|expression/i.test(message)) return "expression";
  return severity === "error" ? "compile" : "warning";
}

export function typstDebug(failed: boolean, items: readonly CompileDiagnostic[]): DebugResult {
  const issues: DebugIssue[] = [];
  for (const severity of ["error", "warning"] as const) {
    for (const item of items) {
      if (issues.length >= 12) break;
      if (item.severity !== severity || item.origin !== "user" || !item.userRange) continue;
      issues.push({severity, code: category(item.message, severity), userRange: item.userRange});
    }
    if (failed && severity === "error" && !issues.length) issues.push({severity, code:"compile"});
  }
  return {status: failed ? "error" : "passed", issues};
}

export function katexDebug(render: () => void): DebugResult {
  try {
    render();
    return {status: "passed", issues: []};
  } catch (error) {
    if (!(error instanceof Error) || error.name !== "ParseError") throw error;
    const {position, length} = error as Error & {position?: number; length?: number};
    const issue: DebugIssue = {severity:"error", code:category(error.message, "error")};
    if (typeof position === "number") {
      issue.start = position;
      issue.end = position + (length ?? 0);
    }
    return {status: "error", issues: [issue]};
  }
}

type Plan = {
  key: string;
  debug(signal: AbortSignal): Promise<DebugResult>;
  assertCurrent(signal: AbortSignal): Promise<void>;
};

// Keys come from the prepared compiler context. Revalidate each caller's own
// resource and setting snapshot even when another request did the work.
export function createDebugCache() {
  const cache = new StringLruCache({maxEntries: 128, maxBytes: 256 * 1024});
  const active = new Map<string, Promise<DebugResult>>();
  return async (plan: Plan, signal: AbortSignal): Promise<DebugResult> => {
    throwIfAborted(signal);
    const cached = cache.get(plan.key);
    let work = active.get(plan.key);
    const reused = cached !== undefined || !!work;
    if (!work && cached === undefined) {
      work = plan.debug(signal).finally(() => active.delete(plan.key));
      active.set(plan.key, work);
    }
    const result: DebugResult = cached !== undefined ? JSON.parse(cached) : await work!;
    await plan.assertCurrent(signal);
    throwIfAborted(signal);
    if (!reused && result.status !== "unavailable") cache.set(plan.key, JSON.stringify(result));
    return {...result, cached:reused};
  };
}

type Handler = (id: unknown) => Promise<void>;
type Rpc = {
  bind(method: string, handler: Handler): void;
  unbind(method: string, handler: Handler): void;
  call: {
    claimFormulaDebug(id: string): Promise<{token: string; job: DebugJob} | null>;
    completeFormulaDebug(id: string, token: string, result: DebugResult): Promise<boolean>;
  };
};

export function installFormulaDebugClient(plugin: unknown, prepare: (job: DebugJob, signal: AbortSignal) => Promise<Plan>) {
  const rpc = (plugin as {kernel?: {rpc?: Rpc}}).kernel?.rpc;
  if (!rpc?.bind) return () => {};
  const lifetime = new AbortController();
  const check = createDebugCache();
  const handle = async (id: unknown) => {
    if (typeof id !== "string" || lifetime.signal.aborted) return;
    const claim = await rpc.call.claimFormulaDebug(id).catch(() => null);
    if (!claim) return;
    const result = await withAbortScope({parents:[lifetime.signal], timeoutMs:40_000},
      async signal => check(await prepare(claim.job, signal), signal)).catch((error): DebugResult => ({
        status:"unavailable", reason:error instanceof FormulaExportFailure ? error.code : "compiler-unavailable",
      }));
    await rpc.call.completeFormulaDebug(id, claim.token, result).catch(() => false);
  };
  rpc.bind("formulaDebug", handle);
  return () => {
    lifetime.abort();
    rpc.unbind("formulaDebug", handle);
  };
}
