import { abortReason } from "../libs/abort-compat.ts";
import {
  CompileScheduler,
  type JobPriority,
  type MeasuredResult,
  type SchedulerCounts,
  type SchedulerJob,
  type SchedulerOutcome,
} from "./scheduler.ts";

/**
 * 组合根与 CompileScheduler 之间的最小适配层。
 *
 * 职责边界：
 * - 把一个 DOM 节点（`target`）映射成稳定的 scheduler consumerId；
 * - 把 RenderRequestGate 的 revision 与调度代际（generation）原样映射进调度器；
 * - 把真实 worker 编译入口作为可注入执行器交给调度器（每个任务注册一次）；
 * - 把调度结果翻译成 success / cancelled / superseded，基础设施错误保持异常抛出。
 *
 * 它不合成模板、不碰 DOM、不缓存 SVG，也不改写 worker 协议或缓存键。
 *
 * 生产接入说明：当前 index.ts 的两个 compile 点尚未切换到本适配层（证据见
 * docs/engineering/evidence/E1-03/scheduler-adapter.json）。本文件先冻结适配层的
 * revision/generation/共享执行/取消隔离/dispose/releaseConsumer 语义，避免在
 * E1-01 宿主回填行为测试尚未迁移时直接改变主线程时序。
 */

export type CompileExecution<Result> = (
  signal: AbortSignal,
) =>
  | Result
  | MeasuredResult<Result>
  | Promise<Result | MeasuredResult<Result>>;

export type CompileSchedulerAdapterRequest<Result> = {
  /** 渲染节点；同一节点的多次请求共享 consumerId 与 revision 序列。 */
  readonly target: object;
  /** RenderRequestGate 的 revision。 */
  readonly revision: number;
  /** 与 RenderRequestGate / 展示缓存一致的键；跨节点同 key 同 source 只执行一次。 */
  readonly key: string;
  /** 完整 Typst 程序（模板已由调用方合成）。 */
  readonly source: string;
  /** 缺省 visible；调用方不得为同一 key/source 提交不同执行器。 */
  readonly priority?: JobPriority;
  /** 可选调度代际；缺省取适配器当前代际。 */
  readonly generation?: number;
  /**
   * 真实编译入口。调度器对同一 key/source 只保留首个注册的执行器；
   * 后续同 key 订阅者复用该任务，不会再次调用自己的执行器。
   */
  readonly execute: CompileExecution<Result>;
};

export type CompileSchedulerAdapterSuccess<Result> = {
  readonly status: "success";
  readonly result: Result;
  readonly bytes: number;
  readonly jobId: number;
  readonly generation: number;
};

export type CompileSchedulerAdapterCancelled = {
  readonly status: "cancelled";
  readonly reason: string;
  readonly jobId: number | null;
  readonly generation: number;
};

export type CompileSchedulerAdapterSuperseded = {
  readonly status: "superseded";
  readonly reason: string;
  readonly jobId: number | null;
  readonly generation: number;
};

export type CompileSchedulerAdapterOutcome<Result> =
  | CompileSchedulerAdapterSuccess<Result>
  | CompileSchedulerAdapterCancelled
  | CompileSchedulerAdapterSuperseded;

/** 调度器把执行器异常折叠为 infrastructure-error 后，适配层重新抛出原始异常前的占位类型。 */
export class CompileSchedulerAdapterError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "CompileSchedulerAdapterError";
    this.code = code;
  }
}

export type CompileSchedulerAdapterOptions<Result> = {
  readonly now?: () => number;
  readonly measureOutput?: (result: Result) => number;
  readonly maxQueuedJobs?: number;
  readonly maxQueuedBytes?: number;
  readonly maxSourceBytes?: number;
  readonly maxOutputBytes?: number;
  readonly agingMs?: number;
};

type TrackedExecution<Result> = {
  execute: CompileExecution<Result> | null;
  waiters: number;
  failure?: { readonly reason: unknown };
};

function readTarget(value: unknown): object {
  if (typeof value !== "object" || value === null) {
    throw new TypeError("compile scheduler request.target must be an object");
  }
  return value as object;
}

function readExecute<Result>(value: unknown): CompileExecution<Result> {
  if (typeof value !== "function") {
    throw new TypeError("compile scheduler request.execute must be a function");
  }
  return value as CompileExecution<Result>;
}

export class CompileSchedulerAdapter<Result> {
  private readonly scheduler: CompileScheduler<Result>;
  private readonly consumerIds = new WeakMap<object, string>();
  private readonly executions = new Map<number, TrackedExecution<Result>>();
  private readonly abortRelays = new Set<AbortController>();
  private nextConsumerId = 1;
  private disposed = false;

  constructor(options: CompileSchedulerAdapterOptions<Result> = {}) {
    this.scheduler = new CompileScheduler<Result>({
      execute: (job, signal) => this.runExecution(job, signal),
      measureOutput: options.measureOutput,
      now: options.now,
      maxQueuedJobs: options.maxQueuedJobs,
      maxQueuedBytes: options.maxQueuedBytes,
      maxSourceBytes: options.maxSourceBytes,
      maxOutputBytes: options.maxOutputBytes,
      agingMs: options.agingMs,
    });
  }

  get generation(): number {
    return this.scheduler.counts.generation;
  }

  get counts(): SchedulerCounts {
    return this.scheduler.counts;
  }

  /**
   * 提交一次编译。调用方 signal 只取消自己的订阅；任务还有其他订阅者时，
   * 真实编译继续执行，取消不会传染给其他节点。
   */
  async compile(
    request: CompileSchedulerAdapterRequest<Result>,
    signal?: AbortSignal,
  ): Promise<CompileSchedulerAdapterOutcome<Result>> {
    if (typeof request !== "object" || request === null) {
      throw new TypeError("compile scheduler request must be an object");
    }
    const target = readTarget(request.target);
    const execute = readExecute<Result>(request.execute);
    const consumerId = this.consumerIdFor(target);
    if (this.disposed) {
      return this.cancelled("disposed", null, this.generation);
    }
    if (signal !== undefined && signal.aborted) {
      return this.cancelled("caller-aborted", null, this.generation);
    }
    const subscription = this.scheduler.request({
      consumerId,
      revision: request.revision,
      generation: request.generation ?? this.generation,
      key: request.key,
      source: request.source,
      priority: request.priority ?? "visible",
    });
    const jobId = subscription.jobId;
    const execution = jobId === null ? undefined : this.trackSubscription(jobId, execute);
    let cancelledByCaller = false;
    const abortListener = () => {
      cancelledByCaller = true;
      subscription.cancel();
    };
    if (signal !== undefined) {
      signal.addEventListener("abort", abortListener, { once: true });
      // 监听器注册前已 abort 的 signal 不会补发事件，这里主动补一次。
      if (signal.aborted) abortListener();
    }
    try {
      const outcome = await subscription.promise;
      return this.mapOutcome(outcome, cancelledByCaller, execution?.failure);
    } finally {
      if (signal !== undefined) {
        signal.removeEventListener("abort", abortListener);
      }
      if (jobId !== null) {
        this.untrackSubscription(jobId);
      }
    }
  }

  /** 节点断开/销毁时释放其 consumer；节点再次渲染会获得新的 consumerId。 */
  releaseConsumer(target: object): boolean {
    const consumerId = this.consumerIds.get(target);
    if (consumerId === undefined) {
      return false;
    }
    this.consumerIds.delete(target);
    // consumerIdFor never reissues this ID, even for the same target.
    this.scheduler.releaseConsumer(consumerId, "single-use");
    return true;
  }

  /** Worker 重建/换池时使旧 generation 的请求和排队任务失效。 */
  reset(reason: string = "worker-restart"): void {
    if (this.disposed) {
      return;
    }
    this.abortActiveExecutions(reason);
    this.scheduler.reset(reason);
    this.executions.clear();
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.abortActiveExecutions("disposed");
    this.scheduler.dispose();
    this.executions.clear();
  }

  private consumerIdFor(target: object): string {
    const existing = this.consumerIds.get(target);
    if (existing !== undefined) {
      return existing;
    }
    const created = `compile-consumer-${this.nextConsumerId}`;
    this.nextConsumerId += 1;
    this.consumerIds.set(target, created);
    return created;
  }

  private trackSubscription(jobId: number, execute: CompileExecution<Result>): TrackedExecution<Result> {
    const existing = this.executions.get(jobId);
    if (existing !== undefined) {
      existing.waiters += 1;
      return existing;
    }
    const execution = { execute, waiters: 1 };
    this.executions.set(jobId, execution);
    return execution;
  }

  private untrackSubscription(jobId: number): void {
    const execution = this.executions.get(jobId);
    if (execution === undefined) {
      return;
    }
    execution.waiters -= 1;
    if (execution.waiters === 0) {
      this.executions.delete(jobId);
    }
  }

  private async runExecution(
    job: SchedulerJob,
    signal: AbortSignal,
  ): Promise<Result | MeasuredResult<Result>> {
    const execution = this.executions.get(job.jobId);
    if (execution === undefined || execution.execute === null) {
      throw new CompileSchedulerAdapterError(
        "missing-executor",
        `no executor registered for job ${job.jobId}`,
      );
    }
    const execute = execution.execute;
    execution.execute = null;
    const relay = new AbortController();
    const forwardAbort = () => relay.abort(abortReason(signal));
    if (signal.aborted) {
      forwardAbort();
    } else {
      signal.addEventListener("abort", forwardAbort, { once: true });
    }
    this.abortRelays.add(relay);
    try {
      return await execute(relay.signal);
    } catch (error) {
      // 同一任务的所有等待者共享原始异常；已取消的任务不保留迟到的异常。
      if (!relay.signal.aborted && this.executions.get(job.jobId) === execution) {
        execution.failure = { reason: error };
      }
      throw error;
    } finally {
      signal.removeEventListener("abort", forwardAbort);
      this.abortRelays.delete(relay);
    }
  }

  private mapOutcome(
    outcome: SchedulerOutcome<Result>,
    cancelledByCaller: boolean,
    failure: TrackedExecution<Result>["failure"],
  ): CompileSchedulerAdapterOutcome<Result> {
    if (outcome.status === "success") {
      // 旧 generation 的结果不提交：reset/换池后，即使执行器在失效前已经产出结果，
      // 也只能作为取消返回，不能把它挂到新代际的节点上。
      if (outcome.generation !== this.scheduler.counts.generation) {
        return this.cancelled("generation", outcome.jobId, outcome.generation);
      }
      return {
        status: "success",
        result: outcome.result,
        bytes: outcome.bytes,
        jobId: outcome.jobId,
        generation: outcome.generation,
      };
    }
    if (outcome.status === "cancelled") {
      return this.cancelled(
        cancelledByCaller ? "caller-aborted" : outcome.reason,
        outcome.jobId,
        outcome.generation,
      );
    }
    if (outcome.status === "superseded") {
      return {
        status: "superseded",
        reason: outcome.reason,
        jobId: outcome.jobId,
        generation: outcome.generation,
      };
    }
    if (outcome.code === "disposed") {
      return this.cancelled("disposed", outcome.jobId, outcome.generation);
    }
    if (outcome.code === "execute-failed" && failure !== undefined) {
      throw failure.reason;
    }
    throw new CompileSchedulerAdapterError(outcome.code, outcome.message);
  }

  private cancelled(
    reason: string,
    jobId: number | null,
    generation: number,
  ): CompileSchedulerAdapterCancelled {
    return { status: "cancelled", reason, jobId, generation };
  }

  private abortActiveExecutions(reason: string): void {
    for (const relay of this.abortRelays) {
      relay.abort(reason);
    }
    this.abortRelays.clear();
  }
}

export function createCompileSchedulerAdapter<Result>(
  options: CompileSchedulerAdapterOptions<Result> = {},
): CompileSchedulerAdapter<Result> {
  return new CompileSchedulerAdapter<Result>(options);
}
