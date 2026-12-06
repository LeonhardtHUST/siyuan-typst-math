/** Limits expensive DOM scan attempts before plan preparation and scheduler admission. */
export interface ScanAdmissionOptions<Key, Work> {
  readonly limit: number;
  /** Called only for a repeated request with the same key and a running attempt. */
  readonly isSuperseded: (previous: Work, next: Work, key: Key) => boolean;
  readonly run: (key: Key, work: Work, signal: AbortSignal) => void | Promise<void>;
  readonly onError?: (error: unknown, key: Key) => void;
  /** Yields to input/visibility changes during sustained immediate completions. */
  readonly yieldAfter?: number;
  readonly scheduleYield?: (resume: () => void) => void;
}

type Attempt<Work> = { readonly work: Work; readonly controller: AbortController };

export class ScanAdmission<Key, Work> {
  private readonly ordinary = new Map<Key, Work>();
  private readonly urgent = new Map<Key, Work>();
  private readonly active = new Map<Key, Attempt<Work>>();
  private readonly options: ScanAdmissionOptions<Key, Work>;
  private readonly yieldAfter: number;
  private readonly scheduleYield: (resume: () => void) => void;
  private preferUrgent = true;
  private launched = 0;
  private yielding = false;
  private pumping = false;
  private stopped = false;

  constructor(options: ScanAdmissionOptions<Key, Work>) {
    this.options = options;
    const yieldAfter = options.yieldAfter ?? 32;
    if (!Number.isSafeInteger(options.limit) || options.limit < 1 || !Number.isSafeInteger(yieldAfter) || yieldAfter < 1) {
      throw new RangeError("scan admission requires positive integral limits");
    }
    this.yieldAfter = yieldAfter;
    this.scheduleYield = options.scheduleYield ?? ((resume) => { setTimeout(resume, 0); });
  }

  get counts(): { active: number; queued: number } {
    return { active: this.active.size, queued: this.ordinary.size + this.urgent.size };
  }

  request(key: Key, work: Work): void {
    if (this.stopped) return;
    const attempt = this.active.get(key);
    if (attempt !== undefined) {
      if (!attempt.controller.signal.aborted && !this.options.isSuperseded(attempt.work, work, key)) return;
      // Save the successor before abort: abort listeners can synchronously schedule again.
      this.urgent.set(key, work);
      attempt.controller.abort();
      return;
    }
    if (this.urgent.has(key)) this.urgent.set(key, work);
    else this.ordinary.set(key, work); // Map.set preserves the existing FIFO position.
    this.pump();
  }

  /** Remove matching queued work and retire matching attempts without reclaiming their slots early. */
  removeWhere(matches: (key: Key, work: Work) => boolean): void {
    if (this.stopped) return;
    for (const queue of [this.ordinary, this.urgent]) {
      for (const [key, work] of queue) if (matches(key, work)) queue.delete(key);
    }
    for (const [key, attempt] of this.active) if (matches(key, attempt.work)) attempt.controller.abort();
  }

  dispose(): void {
    if (this.stopped) return;
    this.stopped = true;
    this.ordinary.clear();
    this.urgent.clear();
    for (const attempt of this.active.values()) attempt.controller.abort();
  }

  private take(queue: Map<Key, Work>): [Key, Work] | undefined {
    for (const [key, work] of queue) {
      if (this.active.has(key)) continue;
      queue.delete(key);
      return [key, work];
    }
  }

  private next(): [Key, Work] | undefined {
    const urgent = this.preferUrgent;
    const first = urgent ? this.urgent : this.ordinary;
    const second = urgent ? this.ordinary : this.urgent;
    const preferred = this.take(first);
    if (preferred !== undefined) {
      this.preferUrgent = !urgent;
      return preferred;
    }
    // After falling back, the starved lane remains preferred the next time.
    return this.take(second);
  }

  private pump(): void {
    if (this.pumping || this.stopped || this.yielding) return;
    this.pumping = true;
    try {
      while (!this.stopped && this.active.size < this.options.limit && this.counts.queued !== 0) {
        if (this.launched >= this.yieldAfter) {
          this.yielding = true;
          this.scheduleYield(() => {
            this.yielding = false;
            this.launched = 0;
            this.pump();
          });
          break;
        }
        const entry = this.next();
        if (entry === undefined) break;
        const [key, work] = entry;
        const attempt = { work, controller: new AbortController() };
        this.active.set(key, attempt);
        this.launched += 1;
        void this.execute(key, attempt);
      }
    } finally {
      this.pumping = false;
    }
    if (this.active.size === 0 && this.counts.queued === 0) this.launched = 0;
  }

  private async execute(key: Key, attempt: Attempt<Work>): Promise<void> {
    try {
      await this.options.run(key, attempt.work, attempt.controller.signal);
    } catch (error) {
      if (!attempt.controller.signal.aborted) {
        try { this.options.onError?.(error, key); } catch { /* Observation does not affect the queue. */ }
      }
    } finally {
      this.active.delete(key);
      this.pump();
    }
  }
}
