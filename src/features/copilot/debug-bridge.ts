import type { ExportRpc } from "./export-bridge.ts";

export type DebugJob = Readonly<{
  documentId: string;
  blockId?: string;
  source: string;
  engine: "typst" | "katex";
  display: "block" | "inline";
}>;

// The frontend can transmit categories and positions only. In particular Typst
// panic messages, package paths and macro expansions may contain private data.
const hints = {
  unknown: "检查名称拼写、变量作用域和所用的预设定义。",
  delimiter: "检查括号、引号和数学分隔符是否配对。",
  argument: "检查函数参数的数量、类型、名称和逗号。",
  expression: "检查该位置是否缺少表达式或出现多余的符号。",
  command: "检查 LaTeX 命令拼写及 KaTeX 宏设置。",
  script: "检查上下标分组，避免重复的上下标。",
  compile: "引擎报告编译错误，请检查公式及预设。",
  warning: "引擎报告警告，请复核排版。",
};
export type DebugIssue = {
  code: keyof typeof hints;
  severity: "error" | "warning";
  userRange?: string;
  start?: number;
  end?: number;
  message?: string;
};
export type DebugResult = {
  status: "passed" | "error" | "unavailable";
  issues?: readonly DebugIssue[];
  reason?: string;
  cached?: boolean;
};

type Pending = {
  job: DebugJob;
  token?: string;
  timer: ReturnType<typeof setTimeout>;
  resolve: (result: DebugResult) => void;
};
const unavailable = (reason: string): DebugResult => ({status: "unavailable", reason});

function receipt(job: DebugJob, value: unknown): DebugResult {
  const result = value as DebugResult | null;
  if (result?.status === "unavailable") {
    const reason = result.reason;
    return unavailable(reason && ["context", "resource", "budget", "stale", "timeout"].includes(reason)
      ? reason : "compiler-unavailable");
  }
  const invalid = unavailable("invalid-diagnostics");
  if (!result || (result.status !== "passed" && result.status !== "error") ||
      !Array.isArray(result.issues) || result.issues.length > 12) return invalid;
  const issues: DebugIssue[] = [];
  for (const item of result.issues) {
    if (!item || typeof item.code !== "string" || !Object.prototype.hasOwnProperty.call(hints, item.code) ||
        (item.severity !== "error" && item.severity !== "warning")) return invalid;
    const code = item.code as DebugIssue["code"];
    const issue: DebugIssue = {code, severity: item.severity, message: hints[code]};
    if (job.engine === "typst" && typeof item.userRange === "string" &&
        /^\d{1,6}:\d{1,6}(?:-\d{1,6}:\d{1,6})?$/.test(item.userRange)) issue.userRange = item.userRange;
    if (job.engine === "katex" && Number.isSafeInteger(item.start) && Number.isSafeInteger(item.end) &&
        item.start >= 0 && item.start <= item.end && item.end <= job.source.length) {
      issue.start = item.start;
      issue.end = item.end;
    }
    issues.push(issue);
  }
  if (issues.some(item => item.severity === "error") !== (result.status === "error")) return invalid;
  return {status: result.status, issues, cached: result.cached === true};
}

export function createDebugBridge(rpc?: ExportRpc) {
  const pending = new Map<string, Pending>();
  let ready = false;
  function finish(id: string, result: DebugResult) {
    const task = pending.get(id);
    if (!task) return;
    pending.delete(id);
    clearTimeout(task.timer);
    task.resolve(result);
  }
  async function bind() {
    if (!rpc || ready) return;
    await rpc.bind("claimFormulaDebug", id => {
      if (typeof id !== "string") return null;
      const task = pending.get(id);
      if (!task || task.token) return null;
      task.token = crypto.randomUUID();
      clearTimeout(task.timer);
      task.timer = setTimeout(() => finish(id, unavailable("timeout")), 45_000);
      return {token: task.token, job: task.job};
    });
    await rpc.bind("completeFormulaDebug", (id, token, result) => {
      if (typeof id !== "string" || typeof token !== "string") return false;
      const task = pending.get(id);
      if (!task || task.token !== token) return false;
      finish(id, receipt(task.job, result));
      return true;
    });
    ready = true;
  }
  async function request(job: DebugJob): Promise<DebugResult> {
    if (!rpc || !ready) return unavailable("frontend-unavailable");
    if (pending.size >= 4) return unavailable("busy");
    const id = crypto.randomUUID();
    return new Promise(resolve => {
      const failed = () => {
        if (!pending.get(id)?.token) finish(id, unavailable("frontend-unavailable"));
      };
      pending.set(id, {job, resolve, timer: setTimeout(failed, 3000)});
      try { rpc.broadcast("formulaDebug", [id]).catch(failed); }
      catch { failed(); }
    });
  }
  return {bind, request};
}
