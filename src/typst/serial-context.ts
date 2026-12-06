export type SerialContextOperation<Context, Result> = (
  context: Context,
) => Result | Promise<Result>;

export type SerialContextRelease<Context> = (context: Context) => Promise<void> | void;

export type SerialContextOptions<Context> = {
  readonly create: () => Promise<Context>;
  readonly release?: SerialContextRelease<Context>;
  readonly rotateAfter?: number;
  readonly maxQueued?: number;
  readonly onRotationError?: (failure: unknown) => void;
};

export type SerialContextSnapshot = {
  readonly queued: number;
  readonly active: number;
  readonly generation: number;
  readonly disposed: boolean;
};

const defaultMaxQueued = 256;

export class SerialContextDisposedError extends Error {
  constructor() {
    super("serial context executor is disposed");
    this.name = "SerialContextDisposedError";
  }
}

export class SerialContextQueueFullError extends Error {
  readonly maxQueued: number;

  constructor(maxQueued: number) {
    super(`serial context queue cannot accept more than ${maxQueued} jobs`);
    this.name = "SerialContextQueueFullError";
    this.maxQueued = maxQueued;
  }
}

type SerialQueuedJob<Context> = {
  readonly operation: (context: Context) => unknown;
  readonly resolve: (value: unknown) => void;
  readonly reject: (failure: unknown) => void;
};

type SerialContextHolder<Context> = { readonly value: Context };

type SerialContextFailure = { readonly error: unknown };

export class SerialContextExecutor<Context> {
  private readonly create: () => Promise<Context>;
  private readonly release: SerialContextRelease<Context> | undefined;
  private readonly onRotationError: ((failure: unknown) => void) | undefined;
  private readonly rotateAfter: number;
  private readonly maxQueued: number;
  private readonly queue: SerialQueuedJob<Context>[] = [];
  private current: SerialContextHolder<Context> | null = null;
  private tail: Promise<void> = Promise.resolve();
  private active = 0;
  private generation = 0;
  private completedSinceRotation = 0;
  private disposed = false;
  private disposePromise: Promise<void> | null = null;
  private releaseFailure: SerialContextFailure | null = null;
  private disposalFailure: SerialContextFailure | null = null;

  constructor(options: SerialContextOptions<Context>) {
    const settings = options as SerialContextOptions<Context> | null | undefined;
    if (
      settings === null ||
      settings === undefined ||
      typeof settings.create !== "function"
    ) {
      throw new TypeError("serial context executor requires a create function");
    }
    if (settings.release !== undefined && typeof settings.release !== "function") {
      throw new TypeError("serial context executor release must be a function");
    }
    const rotationHandler = settings.onRotationError;
    if (rotationHandler !== undefined && typeof rotationHandler !== "function") {
      throw new TypeError("serial context executor onRotationError must be a function");
    }
    const rotateAfter = settings.rotateAfter ?? 0;
    if (!Number.isSafeInteger(rotateAfter) || rotateAfter < 0) {
      throw new RangeError("serial context rotateAfter must be a non-negative safe integer");
    }
    const maxQueued = settings.maxQueued ?? defaultMaxQueued;
    if (!Number.isSafeInteger(maxQueued) || maxQueued < 0) {
      throw new RangeError("serial context maxQueued must be a non-negative safe integer");
    }
    this.create = settings.create;
    this.release = settings.release;
    this.onRotationError = settings.onRotationError;
    this.rotateAfter = rotateAfter;
    this.maxQueued = maxQueued;
  }

  snapshot(): SerialContextSnapshot {
    return {
      queued: this.queue.length,
      active: this.active,
      generation: this.generation,
      disposed: this.disposed,
    };
  }

  lastReleaseFailure(): unknown {
    return this.releaseFailure === null ? undefined : this.releaseFailure.error;
  }

  run<Result>(operation: SerialContextOperation<Context, Result>): Promise<Result> {
    if (this.disposed) {
      return this.rejectRun<Result>(new SerialContextDisposedError());
    }
    if (this.queue.length >= this.maxQueued) {
      return this.rejectRun<Result>(new SerialContextQueueFullError(this.maxQueued));
    }
    if (typeof operation !== "function") {
      return this.rejectRun<Result>(new TypeError("operation must be callable"));
    }
    const promise = new Promise<Result>((resolve, reject) => {
      this.queue.push({
        operation: (context) => operation(context),
        resolve: (value) => resolve(value as Result),
        reject,
      });
    });
    this.schedulePump();
    return promise;
  }

  dispose(): Promise<void> {
    if (this.disposePromise !== null) {
      return this.disposePromise;
    }
    this.disposed = true;
    this.rejectQueued(new SerialContextDisposedError());
    this.disposePromise = this.finalizeDisposal();
    return this.disposePromise;
  }

  private rejectRun<Result>(failure: Error): Promise<Result> {
    const rejection = Promise.reject<Result>(failure);
    rejection.catch(() => undefined);
    return rejection;
  }

  private schedulePump(): void {
    const scheduled = this.tail.then(() => this.pump());
    this.tail = scheduled.then(() => undefined, () => undefined);
  }

  private async finalizeDisposal(): Promise<void> {
    await this.tail;
    const current = this.current;
    if (current !== null) {
      this.current = null;
      await this.releaseContext(current.value, true);
    }
    const failure = this.disposalFailure;
    this.disposalFailure = null;
    if (failure !== null) {
      throw failure.error;
    }
  }

  private rejectQueued(failure: Error): void {
    const queued = this.queue.splice(0, this.queue.length);
    for (const job of queued) {
      job.reject(failure);
    }
  }

  private async pump(): Promise<void> {
    while (this.queue.length > 0) {
      if (this.disposed) {
        this.rejectQueued(new SerialContextDisposedError());
        return;
      }
      let context: SerialContextHolder<Context> | null;
      try {
        context = await this.ensureContext();
      } catch (failure) {
        const job = this.queue.shift();
        if (job === undefined) {
          return;
        }
        if (this.disposed) {
          job.reject(new SerialContextDisposedError());
          this.rejectQueued(new SerialContextDisposedError());
          return;
        }
        job.reject(failure);
        continue;
      }
      if (context === null || this.disposed) {
        this.rejectQueued(new SerialContextDisposedError());
        return;
      }
      const job = this.queue.shift();
      if (job === undefined) {
        return;
      }
      this.active = 1;
      try {
        job.resolve(await job.operation(context.value));
      } catch (failure) {
        job.reject(failure);
      } finally {
        this.active = 0;
        this.completedSinceRotation += 1;
      }
      if (this.disposed) {
        this.rejectQueued(new SerialContextDisposedError());
        return;
      }
      await this.rotateIfNeeded();
    }
  }

  private async ensureContext(): Promise<SerialContextHolder<Context> | null> {
    const current = this.current;
    if (current !== null) {
      return current;
    }
    const created = await this.create();
    if (this.disposed) {
      await this.releaseContext(created, true);
      return null;
    }
    const holder: SerialContextHolder<Context> = { value: created };
    this.current = holder;
    this.generation += 1;
    return holder;
  }

  private async rotateIfNeeded(): Promise<void> {
    if (this.rotateAfter === 0 || this.completedSinceRotation < this.rotateAfter) {
      return;
    }
    this.completedSinceRotation = 0;
    if (this.disposed || this.current === null) {
      return;
    }
    let replacement: Context;
    try {
      replacement = await this.create();
    } catch (failure) {
      this.notifyRotationError(failure);
      return;
    }
    if (this.disposed) {
      await this.releaseContext(replacement, true);
      return;
    }
    const previous = this.current;
    this.current = { value: replacement };
    this.generation += 1;
    const failure = await this.releaseContext(previous.value, false);
    if (failure !== null) {
      this.notifyRotationError(failure.error);
    }
  }

  private async releaseContext(
    context: Context,
    duringDisposal: boolean,
  ): Promise<SerialContextFailure | null> {
    if (this.release === undefined) {
      return null;
    }
    try {
      await this.release(context);
      return null;
    } catch (failure) {
      const record: SerialContextFailure = { error: failure };
      this.releaseFailure = record;
      if (duringDisposal) {
        this.disposalFailure = record;
      }
      return record;
    }
  }

  private notifyRotationError(failure: unknown): void {
    try {
      this.onRotationError?.(failure);
    } catch {
      return;
    }
  }
}
