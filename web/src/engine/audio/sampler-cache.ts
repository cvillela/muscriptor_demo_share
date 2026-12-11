// Decoded samples keyed by (point, pitch). Requests are deduped, queued by due time behind a
// concurrency cap (so prefetching never starves the notes due next), abortable, and evicted
// least-recently-used by decoded bytes. `get` never blocks: it returns a buffer or null.
import type { PortBuffer } from "./context";
import type { SampleSource } from "./types";

export interface CacheOptions {
  /** Decoded-bytes budget (length x channels x 4). */
  readonly budgetBytes?: number;
  /** Requests loading at once. */
  readonly maxConcurrent?: number;
  /** Of those, how many may be bulk requests (no due time), so due notes never wait. */
  readonly maxBulk?: number;
  /** A failed (point, pitch) is not retried for this long, so a missing file does not storm. */
  readonly retryMs?: number;
  readonly nowMs?: () => number;
}

export const DEFAULT_BUDGET_BYTES = 256 * 1024 * 1024;

const PENDING = 0;
const LOADING = 1;
const READY = 2;

interface Entry {
  readonly key: number;
  readonly point: number;
  readonly pitch: number;
  state: number;
  due: number;
  buffer: PortBuffer | null;
  bytes: number;
  controller: AbortController | null;
  /** Loading without a due time (counted against maxBulk). */
  bulk: boolean;
  waiters: (() => void)[] | null;
}

export interface CacheStats {
  hits: number;
  misses: number;
  bytes: number;
  evictions: number;
  failures: number;
}

export function decodedBytes(buffer: PortBuffer): number {
  return buffer.length * buffer.numberOfChannels * 4;
}

function keyOf(point: number, pitch: number): number {
  return point * 256 + pitch;
}

export class SamplerCache {
  readonly stats: CacheStats = { hits: 0, misses: 0, bytes: 0, evictions: 0, failures: 0 };
  /** Map order is recency order: a hit moves its entry to the end. */
  private readonly entries = new Map<number, Entry>();
  private readonly pending: Entry[] = [];
  private readonly failedAt = new Map<number, number>();
  private loading = 0;
  private bulkLoading = 0;
  private readonly budget: number;
  private readonly maxConcurrent: number;
  private readonly maxBulk: number;
  private readonly retryMs: number;
  private readonly nowMs: () => number;

  constructor(
    private readonly source: SampleSource,
    private readonly decode: (data: ArrayBuffer) => Promise<PortBuffer>,
    options: CacheOptions = {},
  ) {
    this.budget = options.budgetBytes ?? DEFAULT_BUDGET_BYTES;
    this.maxConcurrent = options.maxConcurrent ?? 6;
    this.maxBulk = Math.min(options.maxBulk ?? 2, this.maxConcurrent);
    this.retryMs = options.retryMs ?? 5000;
    this.nowMs = options.nowMs ?? (() => Date.now());
  }

  get inFlight(): number {
    return this.loading;
  }
  get queued(): number {
    return this.pending.length;
  }

  /** The decoded buffer, or null (counted as a miss). Never waits. */
  get(point: number, pitch: number): PortBuffer | null {
    const key = keyOf(point, pitch);
    const entry = this.entries.get(key);
    if (entry === undefined || entry.state !== READY) {
      this.stats.misses++;
      return null;
    }
    this.stats.hits++;
    this.entries.delete(key);
    this.entries.set(key, entry);
    return entry.buffer;
  }

  has(point: number, pitch: number): boolean {
    return this.entries.get(keyOf(point, pitch))?.state === READY;
  }

  /**
   * Requests a sample needed at `due` (any monotonic time; earlier = sooner; Infinity = bulk). Deduped.
   * A sample already decoded counts as used: it moves to the recent end, so it is not evicted.
   */
  prefetch(point: number, pitch: number, due = Infinity): void {
    const key = keyOf(point, pitch);
    const existing = this.entries.get(key);
    if (existing !== undefined) {
      if (existing.state === PENDING && due < existing.due) existing.due = due;
      if (existing.state === READY) {
        this.entries.delete(key);
        this.entries.set(key, existing);
      }
      return;
    }
    const failed = this.failedAt.get(key);
    if (failed !== undefined && this.nowMs() - failed < this.retryMs) return;
    const entry: Entry = {
      key, point, pitch, state: PENDING, due, buffer: null, bytes: 0, controller: null, bulk: false,
      waiters: null,
    };
    this.entries.set(key, entry);
    this.pending.push(entry);
    this.pump();
  }

  /** Resolves once the request for (point, pitch) settles (ready, failed or cancelled). */
  ready(point: number, pitch: number): Promise<void> {
    const entry = this.entries.get(keyOf(point, pitch));
    if (entry === undefined || entry.state === READY) return Promise.resolve();
    return new Promise((resolve) => {
      (entry.waiters ??= []).push(resolve);
    });
  }

  /** Aborts a queued or loading request that became irrelevant. Ready buffers stay. */
  cancel(point: number, pitch: number): void {
    const entry = this.entries.get(keyOf(point, pitch));
    if (entry !== undefined && entry.state !== READY) this.drop(entry);
  }

  /** Aborts every queued or loading request for which `keep` is false. */
  retainOnly(keep: (point: number, pitch: number) => boolean): void {
    for (const entry of this.entries.values()) {
      if (entry.state !== READY && !keep(entry.point, entry.pitch)) this.drop(entry);
    }
  }

  /** Aborts everything and frees every buffer. */
  clear(): void {
    for (const entry of this.entries.values()) this.drop(entry);
    this.stats.bytes = 0;
  }

  private drop(entry: Entry): void {
    this.entries.delete(entry.key);
    if (entry.state === PENDING) this.pending.splice(this.pending.indexOf(entry), 1);
    if (entry.state === LOADING) {
      entry.controller?.abort();
      this.release(entry);
    }
    if (entry.state === READY) this.stats.bytes -= entry.bytes;
    this.settle(entry);
    this.pump();
  }

  private pump(): void {
    while (this.loading < this.maxConcurrent && this.pending.length > 0) {
      let best = 0;
      for (let i = 1; i < this.pending.length; i++) {
        if (this.pending[i]!.due < this.pending[best]!.due) best = i;
      }
      // The earliest is bulk, so all are: they wait while bulk requests fill their share.
      if (this.pending[best]!.due === Infinity && this.bulkLoading >= this.maxBulk) return;
      const entry = this.pending.splice(best, 1)[0]!;
      entry.state = LOADING;
      entry.controller = new AbortController();
      entry.bulk = entry.due === Infinity;
      this.loading++;
      if (entry.bulk) this.bulkLoading++;
      void this.load(entry, entry.controller.signal);
    }
  }

  private async load(entry: Entry, signal: AbortSignal): Promise<void> {
    let buffer: PortBuffer | null;
    try {
      buffer = await this.decode(await this.source.load(entry.point, entry.pitch, signal));
    } catch {
      buffer = null;
    }
    if (this.entries.get(entry.key) !== entry || signal.aborted) return; // cancelled meanwhile
    this.release(entry);
    entry.controller = null;
    if (buffer === null) {
      this.stats.failures++;
      this.failedAt.set(entry.key, this.nowMs());
      this.entries.delete(entry.key);
    } else {
      this.store(entry, buffer);
    }
    this.settle(entry);
    this.pump();
  }

  /** Frees the fetch slot a loading entry held. */
  private release(entry: Entry): void {
    this.loading--;
    if (entry.bulk) this.bulkLoading--;
    entry.bulk = false;
  }

  private store(entry: Entry, buffer: PortBuffer): void {
    entry.state = READY;
    entry.buffer = buffer;
    entry.bytes = decodedBytes(buffer);
    this.failedAt.delete(entry.key);
    this.entries.delete(entry.key);
    this.entries.set(entry.key, entry);
    this.stats.bytes += entry.bytes;
    this.evict(entry.key);
  }

  /** Frees least-recently-used ready buffers until under budget, never the one just stored. */
  private evict(keepKey: number): void {
    for (const entry of this.entries.values()) {
      if (this.stats.bytes <= this.budget) return;
      if (entry.state !== READY || entry.key === keepKey) continue;
      this.entries.delete(entry.key);
      this.stats.bytes -= entry.bytes;
      this.stats.evictions++;
    }
  }

  private settle(entry: Entry): void {
    const waiters = entry.waiters;
    entry.waiters = null;
    if (waiters !== null) for (const w of waiters) w();
  }
}
