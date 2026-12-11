// Test harness for the scheduler: real transport, mixer and cache over a FakePort, with voice starts and
// cache misses recorded per note index. Used only by scheduler*.test.ts.
import { vi } from "vitest";
import { Transport } from "./clock";
import { FakePort, FakeTicker } from "./fake-port";
import { Mixer } from "./mixer";
import { SamplerCache } from "./sampler-cache";
import { Scheduler, type SchedulerOptions } from "./scheduler";
import type { EngineNote, PointInfo } from "./types";
import { VoicePool } from "./voice";

export const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Deterministic sorted notes on track 0: n notes spread over `seconds` (mulberry32). */
export function randomNotes(n: number, seconds: number, seed = 7): EngineNote[] {
  let a = seed;
  const rnd = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const starts = Array.from({ length: n }, () => rnd() * seconds).sort((x, y) => x - y);
  return starts.map((start, i) => ({ start, end: start + 0.2, pitch: 40 + (i % 40), track: 0 }));
}

export const POINTS: PointInfo[] = [
  { isDrum: false, rangeLow: 0, rangeHigh: 127, homePitch: 60 },
  { isDrum: false, rangeLow: 60, rangeHigh: 64, homePitch: 62 },
  { isDrum: true, rangeLow: 36, rangeHigh: 36, homePitch: 36 },
];

export interface Played {
  readonly channel: number;
  readonly index: number;
  readonly when: number;
  readonly end: number | null;
  readonly at: number;
}

export function harness(notes: EngineNote[], options: SchedulerOptions = { prefetchHorizon: 0 }) {
  const port = new FakePort();
  const ticker = new FakeTicker();
  const transport = new Transport(port);
  const mixer = new Mixer(port);
  const voices = new VoicePool(port, { maxPerChannel: 10000 });
  const source = { load: vi.fn(async () => new ArrayBuffer(500)) };
  const cache = new SamplerCache(source, (d) => port.decode(d), { maxConcurrent: 1000, maxBulk: 1000 });
  const target = { point: 0 };
  let lastIndex = -1;
  const resolver = {
    pointFor: vi.fn((_channel: number, index: number) => ((lastIndex = index), target.point)),
  };
  const policy = { outOfRange: "skip", unknownRange: "assume-full" } as const;
  const deps = { port, transport, mixer, voices, cache, resolver, points: POINTS, policy };
  const scheduler = new Scheduler(deps, options);
  scheduler.setNotes(notes);
  mixer.addChannel(0, 0);
  const played: Played[] = [];
  vi.spyOn(voices, "start").mockImplementation((channel, _d, _b, when, end) => {
    played.push({ channel, index: lastIndex, when, end, at: port.currentTime });
  });
  const late: number[] = [];
  const get = cache.get.bind(cache);
  cache.get = (point, pitch) => {
    const buffer = get(point, pitch);
    if (buffer === null) late.push(lastIndex);
    return buffer;
  };
  ticker.start(() => scheduler.tick(), 25);
  const preload = async (point = 0) => {
    for (let p = 0; p < 128; p++) cache.prefetch(point, p);
    await flush();
  };
  return { port, ticker, transport, mixer, cache, source, resolver, target, scheduler, played, late, preload };
}

/** [first, last] of each run of consecutive indices. */
export function consecutiveRuns(idx: number[]): [number, number][] {
  const runs: [number, number][] = [];
  for (const i of idx) {
    const last = runs[runs.length - 1];
    if (last !== undefined && i === last[1] + 1) last[1] = i;
    else runs.push([i, i]);
  }
  return runs;
}
