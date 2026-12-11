import { afterEach, expect, it, vi } from "vitest";
import { intervalTicker, workerTicker } from "./ticker";

afterEach(() => {
  vi.useRealTimers();
});

it("intervalTicker fires at its interval until stopped", () => {
  vi.useFakeTimers();
  const ticker = intervalTicker();
  const fn = vi.fn();
  ticker.start(fn, 25);
  vi.advanceTimersByTime(100);
  expect(fn).toHaveBeenCalledTimes(4);
  ticker.start(fn, 50); // restarting replaces the timer
  vi.advanceTimersByTime(100);
  expect(fn).toHaveBeenCalledTimes(6);
  ticker.stop();
  vi.advanceTimersByTime(100);
  expect(fn).toHaveBeenCalledTimes(6);
});

it("workerTicker creates one Worker, reuses it across stop and start, and ends it on dispose", () => {
  const created: FakeWorker[] = [];
  class FakeWorker {
    onmessage: (() => void) | null = null;
    readonly posted: number[] = [];
    terminated = false;
    constructor() {
      created.push(this);
    }
    postMessage(ms: number) {
      this.posted.push(ms);
    }
    terminate() {
      this.terminated = true;
    }
  }
  vi.stubGlobal("Worker", FakeWorker);
  try {
    const ticker = workerTicker();
    const fn = vi.fn();
    ticker.start(fn, 25);
    ticker.stop();
    ticker.start(fn, 25); // e.g. a seek: same Worker, ticking again at once
    expect(created).toHaveLength(1);
    expect(created[0]!.posted).toEqual([25, 0, 25]);
    created[0]!.onmessage?.();
    expect(fn).toHaveBeenCalledTimes(1);
    ticker.dispose?.();
    expect(created[0]!.terminated).toBe(true);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("workerTicker falls back to a plain interval where Workers do not exist (Node)", () => {
  vi.useFakeTimers();
  const ticker = workerTicker();
  const fn = vi.fn();
  ticker.start(fn, 25);
  vi.advanceTimersByTime(50);
  expect(fn).toHaveBeenCalledTimes(2);
  ticker.stop();
});
