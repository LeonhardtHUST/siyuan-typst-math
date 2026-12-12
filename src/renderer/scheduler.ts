export type JobPriority = "edit" | "visible" | "preload" | "export";
export type SchedulerJob = {
  readonly jobId: number; readonly generation: number; readonly key: string; readonly source: string;
  readonly priority: JobPriority; readonly queuedAt: number; readonly startedAt: number;
};
export type MeasuredResult<Result> = { readonly value: Result; readonly bytes: number };
export type SchedulerBackend<Result> = (job: SchedulerJob, signal: AbortSignal) => Promise<Result | MeasuredResult<Result>>;
export type SchedulerOptions<Result> = {
  readonly execute: SchedulerBackend<Result>; readonly now?: () => number; readonly maxQueuedJobs?: number;
  readonly maxQueuedBytes?: number; readonly maxSourceBytes?: number; readonly maxOutputBytes?: number;
  readonly agingMs?: number; readonly measureOutput?: (result: Result) => number;
};
export type SchedulerRequest = {
  readonly consumerId: string; readonly revision: number; readonly generation?: number;
  readonly key: string; readonly source: string; readonly priority: JobPriority;
};
type OutcomeBase = { readonly subscriberId: number; readonly jobId: number | null; readonly generation: number };
export type SchedulerOutcome<Result> =
  | (OutcomeBase & { readonly status: "success"; readonly jobId: number; readonly result: Result; readonly bytes: number })
  | (OutcomeBase & { readonly status: "infrastructure-error"; readonly code: string; readonly message: string })
  | (OutcomeBase & { readonly status: "cancelled"; readonly reason: string })
  | (OutcomeBase & { readonly status: "superseded"; readonly reason: string });
export type SchedulerSubscription<Result> = {
  readonly promise: Promise<SchedulerOutcome<Result>>; readonly jobId: number | null; readonly subscriberId: number;
  cancel(): boolean;
};
export type SchedulerCounts = { readonly generation: number; readonly queued: number; readonly active: number; readonly subscriptions: number };
type ConsumerRecord<Result> = {
  lastRevision: number;
  acceptedKey: string | null;
  acceptedSource: string | null;
  readonly subscribers: Set<SubscriberRecord<Result>>;
};
type JobRecord<Result> = {
  readonly jobId: number; readonly generation: number; readonly key: string; readonly source: string;
  readonly sourceBytes: number; readonly keyBytes: number; readonly queuedAt: number; readonly sequence: number;
  readonly controller: AbortController; readonly subscribers: Set<SubscriberRecord<Result>>;
  priority: JobPriority; priorityRank: number; startedAt: number | null; active: boolean; retired: boolean; finishing: boolean;
};
type SubscriberRecord<Result> = {
  readonly subscriberId: number; readonly consumer: ConsumerRecord<Result>; readonly revision: number;
  readonly job: JobRecord<Result>; readonly resolve: (outcome: SchedulerOutcome<Result>) => void;
  readonly subscription: SchedulerSubscription<Result>; settled: boolean;
};
type Measurement<Result> =
  | { readonly ok: true; readonly value: Result; readonly bytes: number }
  | { readonly ok: false; readonly code: string; readonly message: string };
type ImmediateOutcome =
  | { readonly status: "infrastructure-error"; readonly code: string; readonly message: string }
  | { readonly status: "superseded"; readonly reason: string };
const priorityRanks: Readonly<Record<JobPriority, number>> = Object.freeze({ edit: 0, visible: 1, preload: 2, export: 3 });
const defaultMaxQueuedJobs = 1024;
const defaultMaxQueuedBytes = 16 * 1024 * 1024;
const defaultMaxSourceBytes = 256 * 1024;
const defaultMaxOutputBytes = 8 * 1024 * 1024;
const defaultAgingMs = 5000;
const maximumErrorMessageLength = 400;
const textEncoder = new TextEncoder();
function readPositiveSafeInteger(value: unknown, name: string, fallback: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) throw new RangeError(`${name} must be a positive safe integer`);
  return value;
}
function readRequiredString(value: unknown, name: string): string {
  if (typeof value !== "string" || value.length === 0) throw new TypeError(`${name} must be a non-empty string`);
  return value;
}
function readNonNegativeSafeInteger(value: unknown, name: string): number {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value < 0) throw new RangeError(`${name} must be a non-negative safe integer`);
  return value;
}
function readPriority(value: unknown): JobPriority {
  if (value === "edit" || value === "visible" || value === "preload" || value === "export") return value;
  throw new TypeError("request.priority must be edit, visible, preload or export");
}
function readSchedulerRequest(input: unknown): SchedulerRequest {
  if (typeof input !== "object" || input === null || Array.isArray(input)) throw new TypeError("request must be an object");
  const record = input as Record<string, unknown>;
  const consumerId = readRequiredString(record.consumerId, "request.consumerId");
  const key = readRequiredString(record.key, "request.key");
  const source = record.source;
  if (typeof source !== "string") throw new TypeError("request.source must be a string");
  const revision = readNonNegativeSafeInteger(record.revision, "request.revision");
  const priority = readPriority(record.priority);
  const generation = record.generation === undefined ? undefined : readNonNegativeSafeInteger(record.generation, "request.generation");
  return Object.freeze({ consumerId, revision, generation, key, source, priority });
}
function utf8ByteLength(text: string): number { return textEncoder.encode(text).byteLength; }
function isNonNegativeSafeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
function describeError(error: unknown): string {
  try {
    const message = error instanceof Error ? error.message : String(error);
    return message.length > maximumErrorMessageLength ? message.slice(0, maximumErrorMessageLength) : message;
  } catch {
    return "unknown error";
  }
}
export class CompileScheduler<Result> {
  private readonly execute: SchedulerBackend<Result>;
  private readonly now: () => number;
  private readonly measureOutput: ((result: Result) => number) | null;
  private readonly maxQueuedJobs: number;
  private readonly maxQueuedBytes: number;
  private readonly maxSourceBytes: number;
  private readonly maxOutputBytes: number;
  private readonly agingMs: number;
  private readonly queued: JobRecord<Result>[] = [];
  private readonly jobsById = new Map<number, JobRecord<Result>>();
  private readonly liveByKey = new Map<string, number>();
  private readonly unsettled = new Map<number, SubscriberRecord<Result>>();
  private readonly consumers = new Map<string, ConsumerRecord<Result>>();
  private readonly releasedConsumers = new Set<string>();
  private generation = 1;
  private queuedBytes = 0;
  private nextJobId = 1;
  private nextSubscriberId = 1;
  private nextSequence = 1;
  private activeJob: JobRecord<Result> | null = null;
  private pumpScheduled = false;
  private disposed = false;
  constructor(options: SchedulerOptions<Result>) {
    if (typeof options !== "object" || options === null || Array.isArray(options)) throw new TypeError("scheduler options must be an object");
    if (typeof options.execute !== "function") throw new TypeError("scheduler options.execute must be a function");
    if (options.now !== undefined && typeof options.now !== "function") throw new TypeError("scheduler options.now must be a function");
    if (options.measureOutput !== undefined && typeof options.measureOutput !== "function") throw new TypeError("scheduler options.measureOutput must be a function");
    this.execute = options.execute;
    this.now = options.now === undefined ? Date.now : options.now;
    this.measureOutput = options.measureOutput === undefined ? null : options.measureOutput;
    this.maxQueuedJobs = readPositiveSafeInteger(options.maxQueuedJobs, "scheduler options.maxQueuedJobs", defaultMaxQueuedJobs);
    this.maxQueuedBytes = readPositiveSafeInteger(options.maxQueuedBytes, "scheduler options.maxQueuedBytes", defaultMaxQueuedBytes);
    this.maxSourceBytes = readPositiveSafeInteger(options.maxSourceBytes, "scheduler options.maxSourceBytes", defaultMaxSourceBytes);
    this.maxOutputBytes = readPositiveSafeInteger(options.maxOutputBytes, "scheduler options.maxOutputBytes", defaultMaxOutputBytes);
    this.agingMs = readPositiveSafeInteger(options.agingMs, "scheduler options.agingMs", defaultAgingMs);
    this.readClock();
  }
  get counts(): SchedulerCounts {
    return Object.freeze({ generation: this.generation, queued: this.queued.length, active: this.activeJob === null ? 0 : 1, subscriptions: this.unsettled.size });
  }
  request(input: SchedulerRequest): SchedulerSubscription<Result> {
    let request: SchedulerRequest;
    try {
      request = readSchedulerRequest(input);
    } catch (error) {
      return this.immediate({ status: "infrastructure-error", code: "invalid-request", message: describeError(error) });
    }
    if (this.disposed) return this.immediate({ status: "infrastructure-error", code: "disposed", message: "scheduler is disposed" });
    if (this.releasedConsumers.has(request.consumerId)) return this.immediate({ status: "superseded", reason: "consumer-released" });
    if (request.generation !== undefined && request.generation !== this.generation) return this.immediate({ status: "superseded", reason: "generation" });
    let consumer = this.consumers.get(request.consumerId);
    if (consumer === undefined) consumer = { lastRevision: -1, acceptedKey: null, acceptedSource: null, subscribers: new Set() };
    if (request.revision < consumer.lastRevision) return this.immediate({ status: "superseded", reason: "revision" });
    if (request.revision > consumer.lastRevision) {
      // revision 水位与已接纳身份分开：水位先推进（旧订阅立即失效，之后的更旧 revision 一律拒绝），
      // 但只有真正通过准入的请求才写入 acceptedKey/acceptedSource，避免拒绝路径留住调用方的大字符串。
      const staleSubscribers = [...consumer.subscribers];
      consumer.lastRevision = request.revision;
      consumer.acceptedKey = null;
      consumer.acceptedSource = null;
      this.consumers.set(request.consumerId, consumer);
      for (const staleSubscriber of staleSubscribers) this.settleSubscriber(staleSubscriber, this.supersededOutcome(staleSubscriber, "newer-revision"));
      // settleSubscriber 可能同步中止活动任务，AbortSignal 监听器由执行器注册、可同步重入
      // request/releaseConsumer/dispose。这里按重入后的最新状态重新判定，不放行更旧 revision。
      if (this.disposed) return this.immediate({ status: "infrastructure-error", code: "disposed", message: "scheduler is disposed" });
      // The adapter uses single-use IDs. Their records disappear on release
      // even when there is no permanent released-ID entry.
      if (this.consumers.get(request.consumerId) !== consumer) return this.immediate({ status: "superseded", reason: "consumer-released" });
      if (request.generation !== undefined && request.generation !== this.generation) return this.immediate({ status: "superseded", reason: "generation" });
      if (request.revision < consumer.lastRevision) return this.immediate({ status: "superseded", reason: "revision" });
    }
    if (request.revision === consumer.lastRevision && consumer.acceptedKey !== null) {
      if (consumer.acceptedKey !== request.key) return this.immediate({ status: "superseded", reason: "revision-key-conflict" });
      if (consumer.acceptedSource !== request.source) return this.immediate({ status: "infrastructure-error", code: "key-source-mismatch", message: "the same key was accepted for a different source" });
      const current = this.findCurrentSubscriber(consumer);
      if (current !== null) {
        this.upgradePriority(current.job, request.priority);
        return current.subscription;
      }
    }
    const sourceBytes = utf8ByteLength(request.source);
    if (sourceBytes > this.maxSourceBytes) return this.immediate({ status: "infrastructure-error", code: "source-too-large", message: `source is ${sourceBytes} bytes, limit ${this.maxSourceBytes}` });
    const liveJobId = this.liveByKey.get(request.key);
    if (liveJobId !== undefined) {
      const liveJob = this.jobsById.get(liveJobId);
      if (liveJob !== undefined) {
        if (liveJob.source !== request.source) return this.immediate({ status: "infrastructure-error", code: "key-source-mismatch", message: "the same key is already executing a different source" });
        this.acceptIdentity(consumer, request);
        this.upgradePriority(liveJob, request.priority);
        this.schedulePump();
        return this.createSubscriber(liveJob, consumer, request).subscription;
      }
      this.liveByKey.delete(request.key);
    }
    const keyBytes = utf8ByteLength(request.key);
    const jobBytes = sourceBytes + keyBytes;
    if (this.queued.length >= this.maxQueuedJobs) return this.immediate({ status: "infrastructure-error", code: "queue-full", message: `queued job limit ${this.maxQueuedJobs} reached` });
    if (this.queuedBytes + jobBytes > this.maxQueuedBytes) return this.immediate({ status: "infrastructure-error", code: "queued-bytes-full", message: `queued byte limit ${this.maxQueuedBytes} reached` });
    let queuedAt: number;
    try {
      queuedAt = this.readClock();
    } catch (error) {
      return this.immediate({ status: "infrastructure-error", code: "clock-invalid", message: describeError(error) });
    }
    this.acceptIdentity(consumer, request);
    const job: JobRecord<Result> = {
      jobId: this.nextJobId++, generation: this.generation, key: request.key, source: request.source, sourceBytes, keyBytes,
      queuedAt, sequence: this.nextSequence++, controller: new AbortController(), subscribers: new Set(),
      priority: request.priority, priorityRank: priorityRanks[request.priority], startedAt: null, active: false, retired: false, finishing: false,
    };
    this.jobsById.set(job.jobId, job);
    this.liveByKey.set(job.key, job.jobId);
    this.queued.push(job);
    this.queuedBytes += jobBytes;
    const subscriber = this.createSubscriber(job, consumer, request);
    this.schedulePump();
    return subscriber.subscription;
  }
  reset(reason: string = "worker-restart"): void {
    if (typeof reason !== "string" || reason.length === 0) throw new TypeError("reset reason must be a non-empty string");
    if (this.disposed) return;
    this.generation += 1;
    for (const subscriber of [...this.unsettled.values()]) this.settleSubscriber(subscriber, this.cancelledOutcome(subscriber, reason));
    this.queued.length = 0;
    this.queuedBytes = 0;
    this.liveByKey.clear();
    this.schedulePump();
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const subscriber of [...this.unsettled.values()]) this.settleSubscriber(subscriber, this.cancelledOutcome(subscriber, "disposed"));
    this.queued.length = 0;
    this.queuedBytes = 0;
    this.liveByKey.clear();
    // dispose 之后 request 一律以 disposed 拒绝，因此自有 consumer 水位与已释放标记不再有用途；
    // 仍运行时 releaseConsumer 的“释放后不可复用”契约不受影响。
    this.consumers.clear();
    this.releasedConsumers.clear();
  }
  /** External IDs stay retired. Only a caller issuing fresh IDs may opt out. */
  releaseConsumer(consumerId: string, policy: "remember" | "single-use" = "remember"): void {
    if (typeof consumerId !== "string" || consumerId.length === 0) throw new TypeError("consumerId must be a non-empty string");
    // dispose 已清空 consumer 与已释放标记；此后调用 releaseConsumer 不得重新写入标记。
    if (this.disposed) return;
    if (policy !== "single-use") this.releasedConsumers.add(consumerId);
    const consumer = this.consumers.get(consumerId);
    if (consumer === undefined) return;
    this.consumers.delete(consumerId);
    for (const subscriber of [...consumer.subscribers]) this.settleSubscriber(subscriber, this.cancelledOutcome(subscriber, "consumer-released"));
  }
  private readClock(): number {
    const value = this.now();
    if (typeof value !== "number" || !Number.isFinite(value)) throw new TypeError("scheduler clock must return a finite number");
    return value;
  }
  private findCurrentSubscriber(consumer: ConsumerRecord<Result>): SubscriberRecord<Result> | null {
    for (const subscriber of consumer.subscribers) if (!subscriber.settled) return subscriber;
    return null;
  }
  private upgradePriority(job: JobRecord<Result>, priority: JobPriority): void {
    const rank = priorityRanks[priority];
    if (rank >= job.priorityRank) return;
    job.priorityRank = rank;
    job.priority = priority;
  }
  /** 只有通过准入（或加入已确定的共享任务）的请求才记录精确 key/source。 */
  private acceptIdentity(consumer: ConsumerRecord<Result>, request: SchedulerRequest): void {
    consumer.acceptedKey = request.key;
    consumer.acceptedSource = request.source;
  }
  private createSubscriber(job: JobRecord<Result>, consumer: ConsumerRecord<Result>, request: SchedulerRequest): SubscriberRecord<Result> {
    const subscriberId = this.nextSubscriberId++;
    let resolveOutcome: (outcome: SchedulerOutcome<Result>) => void = () => {};
    const promise = new Promise<SchedulerOutcome<Result>>((resolve) => { resolveOutcome = resolve; });
    const subscription: SchedulerSubscription<Result> = Object.freeze({ promise, jobId: job.jobId, subscriberId, cancel: () => this.cancel(subscriberId) });
    const subscriber: SubscriberRecord<Result> = { subscriberId, consumer, revision: request.revision, job, resolve: resolveOutcome, subscription, settled: false };
    this.unsettled.set(subscriberId, subscriber);
    consumer.subscribers.add(subscriber);
    job.subscribers.add(subscriber);
    return subscriber;
  }
  private immediate(outcome: ImmediateOutcome): SchedulerSubscription<Result> {
    const subscriberId = this.nextSubscriberId++;
    let resolveOutcome: (outcome: SchedulerOutcome<Result>) => void = () => {};
    const promise = new Promise<SchedulerOutcome<Result>>((resolve) => { resolveOutcome = resolve; });
    resolveOutcome({ ...outcome, subscriberId, jobId: null, generation: this.generation });
    return Object.freeze({ promise, jobId: null, subscriberId, cancel: () => false });
  }
  private cancelledOutcome(subscriber: SubscriberRecord<Result>, reason: string): SchedulerOutcome<Result> {
    return { status: "cancelled", subscriberId: subscriber.subscriberId, jobId: subscriber.job.jobId, generation: subscriber.job.generation, reason };
  }
  private supersededOutcome(subscriber: SubscriberRecord<Result>, reason: string): SchedulerOutcome<Result> {
    return { status: "superseded", subscriberId: subscriber.subscriberId, jobId: subscriber.job.jobId, generation: subscriber.job.generation, reason };
  }
  private settleSubscriber(subscriber: SubscriberRecord<Result>, outcome: SchedulerOutcome<Result>): void {
    if (subscriber.settled) return;
    subscriber.settled = true;
    this.unsettled.delete(subscriber.subscriberId);
    subscriber.consumer.subscribers.delete(subscriber);
    subscriber.job.subscribers.delete(subscriber);
    if (subscriber.job.subscribers.size === 0 && !subscriber.job.finishing) this.retireJob(subscriber.job);
    subscriber.resolve(outcome);
  }
  private cancel(subscriberId: number): boolean {
    const subscriber = this.unsettled.get(subscriberId);
    if (subscriber === undefined) return false;
    this.settleSubscriber(subscriber, this.cancelledOutcome(subscriber, "cancelled"));
    return true;
  }
  private retireJob(job: JobRecord<Result>): void {
    if (job.retired || job.finishing) return;
    job.retired = true;
    if (this.liveByKey.get(job.key) === job.jobId) this.liveByKey.delete(job.key);
    if (job.active) {
      if (!job.controller.signal.aborted) job.controller.abort("no-subscribers");
      return;
    }
    const queueIndex = this.queued.indexOf(job);
    if (queueIndex >= 0) this.queued.splice(queueIndex, 1);
    this.queuedBytes -= job.sourceBytes + job.keyBytes;
    this.jobsById.delete(job.jobId);
  }
  private schedulePump(): void {
    if (this.disposed || this.pumpScheduled) return;
    this.pumpScheduled = true;
    queueMicrotask(() => {
      this.pumpScheduled = false;
      this.pump();
    });
  }
  private pump(): void {
    if (this.disposed || this.activeJob !== null) return;
    const job = this.pickNextJob();
    if (job === null) return;
    this.queued.splice(this.queued.indexOf(job), 1);
    this.queuedBytes -= job.sourceBytes + job.keyBytes;
    job.active = true;
    this.activeJob = job;
    let startedAt = job.queuedAt;
    try {
      startedAt = this.readClock();
    } catch {
      startedAt = job.queuedAt;
    }
    job.startedAt = startedAt;
    const view: SchedulerJob = Object.freeze({
      jobId: job.jobId, generation: job.generation, key: job.key, source: job.source,
      priority: job.priority, queuedAt: job.queuedAt, startedAt,
    });
    let execution: Promise<Result | MeasuredResult<Result>>;
    try {
      execution = Promise.resolve(this.execute(view, job.controller.signal));
    } catch (error) {
      this.finishExecution(job, { ok: false, error });
      return;
    }
    execution.then((value) => this.finishExecution(job, { ok: true, value }), (error: unknown) => this.finishExecution(job, { ok: false, error }));
  }
  private pickNextJob(): JobRecord<Result> | null {
    if (this.queued.length === 0) return null;
    let currentTime: number;
    try {
      currentTime = this.readClock();
    } catch (error) {
      const message = describeError(error);
      for (const queuedJob of [...this.queued]) {
        this.retireJob(queuedJob);
        this.failJob(queuedJob, "clock-invalid", message);
      }
      return null;
    }
    let selected: JobRecord<Result> | null = null;
    let selectedRank = 0;
    for (const job of this.queued) {
      const agedLevels = Math.floor(Math.max(0, currentTime - job.queuedAt) / this.agingMs);
      const effectiveRank = Math.max(0, job.priorityRank - agedLevels);
      if (selected === null || effectiveRank < selectedRank || (effectiveRank === selectedRank && job.sequence < selected.sequence)) {
        selected = job;
        selectedRank = effectiveRank;
      }
    }
    return selected;
  }
  private finishExecution(
    job: JobRecord<Result>,
    settlement: { readonly ok: true; readonly value: Result | MeasuredResult<Result> } | { readonly ok: false; readonly error: unknown },
  ): void {
    if (this.activeJob === job) this.activeJob = null;
    if (job.retired || job.finishing || job.generation !== this.generation || this.disposed || job.subscribers.size === 0) {
      this.jobsById.delete(job.jobId);
      if (this.liveByKey.get(job.key) === job.jobId) this.liveByKey.delete(job.key);
      this.schedulePump();
      return;
    }
    if (settlement.ok === false) {
      this.failJob(job, "execute-failed", describeError(settlement.error));
      return;
    }
    const measurement = this.readMeasurement(settlement.value);
    if (measurement.ok === false) {
      this.failJob(job, measurement.code, measurement.message);
      return;
    }
    const bytes = measurement.bytes;
    const value = measurement.value;
    if (bytes > this.maxOutputBytes) {
      this.failJob(job, "output-too-large", `output is ${bytes} bytes, limit ${this.maxOutputBytes}`);
      return;
    }
    this.completeJob(job, (subscriber) => ({
      status: "success", subscriberId: subscriber.subscriberId, jobId: job.jobId, generation: job.generation, result: value, bytes,
    }));
  }
  private failJob(job: JobRecord<Result>, code: string, message: string): void {
    this.completeJob(job, (subscriber) => ({
      status: "infrastructure-error", subscriberId: subscriber.subscriberId, jobId: job.jobId, generation: job.generation, code, message,
    }));
  }
  private readMeasurement(payload: Result | MeasuredResult<Result>): Measurement<Result> {
    try {
      if (this.measureOutput !== null) {
        const bytes = this.measureOutput(payload as Result);
        if (!isNonNegativeSafeInteger(bytes)) return { ok: false, code: "measurement-failed", message: "measureOutput must return a non-negative safe integer" };
        return { ok: true, value: payload as Result, bytes };
      }
      if (typeof payload !== "object" || payload === null) {
        return { ok: false, code: "unmeasured-output", message: "execute must return { value, bytes } when measureOutput is absent" };
      }
      if (!Object.prototype.hasOwnProperty.call(payload, "value") || !Object.prototype.hasOwnProperty.call(payload, "bytes")) {
        return { ok: false, code: "unmeasured-output", message: "execute must return { value, bytes } when measureOutput is absent" };
      }
      const candidate = payload as { readonly value?: unknown; readonly bytes?: unknown };
      if (!isNonNegativeSafeInteger(candidate.bytes)) return { ok: false, code: "measurement-failed", message: "result.bytes must be a non-negative safe integer" };
      return { ok: true, value: candidate.value as Result, bytes: candidate.bytes };
    } catch (error) {
      return { ok: false, code: "measurement-failed", message: describeError(error) };
    }
  }
  private completeJob(job: JobRecord<Result>, createOutcome: (subscriber: SubscriberRecord<Result>) => SchedulerOutcome<Result>): void {
    job.finishing = true;
    this.jobsById.delete(job.jobId);
    if (this.liveByKey.get(job.key) === job.jobId) this.liveByKey.delete(job.key);
    if (this.activeJob === job) this.activeJob = null;
    const subscribers = [...job.subscribers];
    job.subscribers.clear();
    for (const subscriber of subscribers) {
      subscriber.settled = true;
      this.unsettled.delete(subscriber.subscriberId);
      subscriber.consumer.subscribers.delete(subscriber);
      subscriber.resolve(createOutcome(subscriber));
    }
    this.schedulePump();
  }
}
