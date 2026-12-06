export type RenderRequest = {
  readonly key: string;
  readonly revision: number;
  /**
   * 该请求被门控放弃时 abort：同一 target 被不同 key 的 run() 取代，或 invalidate()。
   * 正常 settle（resolve/reject）不 abort。
   */
  readonly signal: AbortSignal;
  isCurrent(): boolean;
};

/** abort 原因文本；superseded 与 invalidated 分开，便于调用方和测试辨认。 */
export const renderRequestAbortReasons = {
  superseded: "render request superseded",
  invalidated: "render request invalidated",
} as const;

export type RenderRequestAbortReason =
  keyof typeof renderRequestAbortReasons;

function createRenderRequestAbortReason(
  reason: RenderRequestAbortReason,
): DOMException {
  return new DOMException(renderRequestAbortReasons[reason], "AbortError");
}

export type RenderRequestJob<Result> = (
  request: RenderRequest,
) => Result | Promise<Result>;

export type RenderRequestResolver = (target: object) => string | null;

type RenderRequestRecord<Result> = {
  readonly key: string;
  readonly revision: number;
  readonly token: object;
  readonly promise: Promise<Result>;
  readonly controller: AbortController;
  settled: boolean;
};

const inlineBaselineValuePattern = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))pt$/;

export function parseInlineBaselineQuery(query: unknown): number {
  if (!Array.isArray(query)) {
    throw new TypeError("inline baseline query must be an array");
  }
  if (query.length === 0) {
    throw new RangeError("inline baseline query is empty");
  }
  const firstRecord = query[0];
  if (
    firstRecord === null ||
    typeof firstRecord !== "object" ||
    Array.isArray(firstRecord)
  ) {
    throw new TypeError("inline baseline query entry must be an object");
  }
  const value = (firstRecord as { value?: unknown }).value;
  if (typeof value !== "string") {
    throw new TypeError("inline baseline query entry must expose a string value");
  }
  const match = inlineBaselineValuePattern.exec(value.trim());
  if (match === null) {
    throw new TypeError(`inline baseline value "${value}" must use the pt unit`);
  }
  const baseline = Number(match[1]);
  if (!Number.isFinite(baseline)) {
    throw new RangeError(`inline baseline value "${value}" is not finite`);
  }
  if (baseline < 0) {
    throw new RangeError(`inline baseline value "${value}" must not be negative`);
  }
  return baseline;
}

export class RenderRequestGate<Result = void> {
  private readonly resolveKey: RenderRequestResolver;
  private readonly records = new WeakMap<object, RenderRequestRecord<Result>>();
  private readonly revisions = new WeakMap<object, number>();

  constructor(resolveKey: RenderRequestResolver) {
    this.resolveKey = resolveKey;
  }

  revision(target: object): number {
    return this.revisions.get(target) ?? 0;
  }

  pendingKey(target: object): string | null {
    const record = this.records.get(target);
    return record === undefined ? null : record.key;
  }

  run(
    target: object,
    key: string,
    job: RenderRequestJob<Result>,
  ): Promise<Result> {
    const existing = this.records.get(target);
    if (existing !== undefined && existing.key === key) {
      return existing.promise;
    }
    const revision = this.revision(target) + 1;
    this.revisions.set(target, revision);
    const token = {};
    let resolveRecord: (value: Result | PromiseLike<Result>) => void = () =>
      undefined;
    let rejectRecord: (reason?: unknown) => void = () => undefined;
    const promise = new Promise<Result>((resolve, reject) => {
      resolveRecord = resolve;
      rejectRecord = reject;
    });
    const controller = new AbortController();
    const record: RenderRequestRecord<Result> = {
      key,
      revision,
      token,
      promise,
      controller,
      settled: false,
    };
    this.records.set(target, record);
    // 先登记新记录再 abort 旧记录：abort 监听器里旧句柄必须已不再是 current。
    this.abortRecord(existing, "superseded");
    const request: RenderRequest = {
      key,
      revision,
      signal: controller.signal,
      isCurrent: () => this.isCurrent(target, record),
    };
    try {
      Promise.resolve(job(request)).then(resolveRecord, rejectRecord);
    } catch (error) {
      rejectRecord(error);
    }
    promise.then(
      () => this.settle(target, record),
      () => this.settle(target, record),
    );
    return promise;
  }

  invalidate(target: object): number {
    const record = this.records.get(target);
    this.records.delete(target);
    this.abortRecord(record, "invalidated");
    const revision = this.revision(target) + 1;
    this.revisions.set(target, revision);
    return revision;
  }

  /** abort 尚未 settle 的记录；已 settle 或已 abort 的记录不再触发。 */
  private abortRecord(
    record: RenderRequestRecord<Result> | undefined,
    reason: RenderRequestAbortReason,
  ): void {
    if (record === undefined || record.settled) {
      return;
    }
    record.controller.abort(createRenderRequestAbortReason(reason));
  }

  private isCurrent(
    target: object,
    record: RenderRequestRecord<Result>,
  ): boolean {
    if (this.records.get(target) !== record) {
      return false;
    }
    try {
      return this.resolveKey(target) === record.key;
    } catch {
      return false;
    }
  }

  private settle(target: object, record: RenderRequestRecord<Result>): void {
    // 先标记再清理：settle 之后即使记录还残留在 map 里（微任务窗口），也不再 abort。
    record.settled = true;
    if (this.records.get(target) === record) {
      this.records.delete(target);
    }
  }
}
