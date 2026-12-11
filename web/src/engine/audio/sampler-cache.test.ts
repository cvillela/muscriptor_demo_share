import { describe, expect, it, vi } from "vitest";
import { fakeBuffer } from "./fake-port";
import { SamplerCache, decodedBytes, type CacheOptions } from "./sampler-cache";

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A sample source whose loads resolve only when the test says so. */
function deferredSource() {
  const calls: { point: number; pitch: number; signal: AbortSignal; resolve: () => void; reject: () => void }[] = [];
  const source = {
    load: vi.fn((point: number, pitch: number, signal: AbortSignal) =>
      new Promise<ArrayBuffer>((res, rej) => {
        calls.push({ point, pitch, signal, resolve: () => res(new ArrayBuffer(500)), reject: () => rej(new Error("404")) });
      })),
  };
  return { source, calls };
}

function makeCache(options: CacheOptions = {}) {
  const { source, calls } = deferredSource();
  // 500 bytes -> 0.5 s mono at 48 kHz -> 96,000 decoded bytes.
  const cache = new SamplerCache(source, (d) => Promise.resolve(fakeBuffer(d.byteLength / 1000)), options);
  return { cache, source, calls };
}

const BYTES = decodedBytes(fakeBuffer(0.5));

describe("sampler cache: lookups and dedupe", () => {
  it("counts bytes as length x channels x 4", () => {
    expect(BYTES).toBe(24000 * 4);
    expect(decodedBytes(fakeBuffer(1, 2))).toBe(48000 * 2 * 4);
  });

  it("dedupes requests, never blocks get, and counts hits and misses", async () => {
    const { cache, source, calls } = makeCache();
    expect(cache.get(3, 60)).toBeNull();
    cache.prefetch(3, 60);
    cache.prefetch(3, 60);
    expect(source.load).toHaveBeenCalledTimes(1);
    expect(cache.get(3, 60)).toBeNull(); // still loading
    calls[0]!.resolve();
    await flush();
    expect(cache.get(3, 60)?.duration).toBe(0.5);
    cache.prefetch(3, 60);
    expect(source.load).toHaveBeenCalledTimes(1);
    expect(cache.stats).toMatchObject({ hits: 1, misses: 2, bytes: BYTES });
  });

  it("resolves ready() when the request settles", async () => {
    const { cache, calls } = makeCache();
    cache.prefetch(1, 40);
    let done = false;
    void cache.ready(1, 40).then(() => (done = true));
    await flush();
    expect(done).toBe(false);
    calls[0]!.resolve();
    await flush();
    expect(done).toBe(true);
    await expect(cache.ready(9, 9)).resolves.toBeUndefined();
  });
});

describe("sampler cache: LRU eviction by decoded bytes", () => {
  it("evicts the least recently used buffers beyond the budget", async () => {
    const { cache, calls } = makeCache({ budgetBytes: BYTES * 3 });
    for (const p of [1, 2, 3]) cache.prefetch(p, 60, p);
    for (const c of calls) c.resolve();
    await flush();
    expect(cache.get(1, 60)).not.toBeNull(); // 1 is now the most recent
    cache.prefetch(4, 60);
    calls[3]!.resolve();
    await flush();
    expect(cache.has(2, 60)).toBe(false);
    expect([1, 3, 4].every((p) => cache.has(p, 60))).toBe(true);
    expect(cache.stats).toMatchObject({ bytes: BYTES * 3, evictions: 1 });
  });

  it("treats a prefetch of a decoded sample as a use, so it is not evicted", async () => {
    const { cache, calls } = makeCache({ budgetBytes: BYTES * 2 });
    cache.prefetch(1, 60, 1);
    calls[0]!.resolve();
    await flush();
    cache.prefetch(2, 60, 2);
    calls[1]!.resolve();
    await flush();
    cache.prefetch(1, 60, 3); // due again soon: the prefetch walker touches it
    cache.prefetch(3, 60, 4);
    calls[2]!.resolve();
    await flush();
    expect(cache.has(1, 60)).toBe(true);
    expect(cache.has(2, 60)).toBe(false);
    expect(cache.has(3, 60)).toBe(true);
  });

  it("keeps a single buffer larger than the budget", async () => {
    const { cache, calls } = makeCache({ budgetBytes: BYTES / 2 });
    cache.prefetch(1, 60);
    calls[0]!.resolve();
    await flush();
    expect(cache.has(1, 60)).toBe(true);
  });
});

describe("sampler cache: cancellation", () => {
  it("aborts a loading request and ignores its late result", async () => {
    const { cache, calls } = makeCache();
    cache.prefetch(5, 50);
    cache.cancel(5, 50);
    expect(calls[0]!.signal.aborted).toBe(true);
    calls[0]!.resolve();
    await flush();
    expect(cache.has(5, 50)).toBe(false);
    expect(cache.stats.bytes).toBe(0);
    expect(cache.inFlight).toBe(0);
  });

  it("retainOnly aborts irrelevant requests and keeps ready buffers", async () => {
    const { cache, calls } = makeCache();
    cache.prefetch(1, 60);
    calls[0]!.resolve();
    await flush();
    cache.prefetch(2, 60);
    cache.prefetch(3, 60);
    cache.retainOnly((point) => point === 3);
    expect(calls[1]!.signal.aborted).toBe(true);
    expect(calls[2]!.signal.aborted).toBe(false);
    expect(cache.has(1, 60)).toBe(true);
  });
});

describe("sampler cache: concurrency and priority", () => {
  it("caps loads in flight and serves the earliest due first", async () => {
    const { cache, calls } = makeCache({ maxConcurrent: 2 });
    const dues = [5, 1, 4, 2, 3];
    dues.forEach((due, i) => cache.prefetch(i, 60, due));
    expect(calls.map((c) => c.point)).toEqual([0, 1]);
    expect(cache.queued).toBe(3);
    cache.prefetch(2, 60, 0.5); // re-requested sooner: moves up
    calls[0]!.resolve();
    await flush();
    expect(calls.map((c) => c.point)).toEqual([0, 1, 2]);
    calls[1]!.resolve();
    calls[2]!.resolve();
    await flush();
    expect(calls.map((c) => c.point)).toEqual([0, 1, 2, 3, 4]);
  });

  it("lets bulk requests (no due time) take at most their share of the slots", async () => {
    const { cache, calls } = makeCache({ maxConcurrent: 6, maxBulk: 2 });
    for (let p = 0; p < 10; p++) cache.prefetch(p, 60); // e.g. a whole new instrument
    expect(cache.inFlight).toBe(2);
    cache.prefetch(50, 60, 1); // a note due now still gets a slot at once
    cache.prefetch(51, 60, 2);
    expect(calls.map((c) => c.point)).toEqual([0, 1, 50, 51]);
    calls[0]!.resolve();
    await flush();
    expect(calls.map((c) => c.point)).toEqual([0, 1, 50, 51, 2]);
    expect(cache.inFlight).toBe(4);
    cache.cancel(1, 60); // an aborted bulk load frees its share
    expect(calls.map((c) => c.point)).toEqual([0, 1, 50, 51, 2, 3]);
  });

  it("does not retry a failed sample until the retry delay passes", async () => {
    let now = 0;
    const { cache, source, calls } = makeCache({ retryMs: 1000, nowMs: () => now });
    cache.prefetch(7, 70);
    calls[0]!.reject();
    await flush();
    expect(cache.stats.failures).toBe(1);
    cache.prefetch(7, 70);
    expect(source.load).toHaveBeenCalledTimes(1);
    now = 1500;
    cache.prefetch(7, 70);
    expect(source.load).toHaveBeenCalledTimes(2);
  });
});
