import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { EngineNote, PointInfo } from "../audio/types";
import { FakeNav } from "./fake-nav";
import { Planner } from "./planner";
import { RevoicingResolver } from "./resolver";
import { PlanRunner, RUNNER_INTERVAL_MS } from "./runner";
import { unitMap } from "./units";
import { WalkFeeder } from "./walk-feed";

const POINTS: PointInfo[] = Array.from({ length: 20 }, () => ({ isDrum: false, rangeLow: 0, rangeHigh: 127, homePitch: 60 }));
const NOTES: EngineNote[] = Array.from({ length: 240 }, (_, k) => ({ start: k * 0.25, end: k * 0.25 + 0.2, pitch: 40 + (k % 30), track: 0 }));

function setup() {
  const resolver = new RevoicingResolver();
  resolver.set(0, { kind: "static", point: 4 });
  const nav = new FakeNav(20);
  const feeder = new WalkFeeder(nav, { batch: 8 });
  const planner = new Planner({
    notes: NOTES, channels: { channelsFor: () => [0] }, resolver, points: POINTS,
    policy: { outOfRange: "skip", unknownRange: "assume-full" }, feeder,
  });
  const clock = { isPlaying: false, time: 0, songTime() { return this.time; }, loop: null as { start: number; end: number } | null };
  const sink = { prefetch: vi.fn() };
  const runner = new PlanRunner({ planner, sink, clock, contextTime: () => 100 + clock.time });
  return { resolver, nav, feeder, planner, clock, sink, runner };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("plan runner: timer and pause", () => {
  it("plans at once on start, then on its timer, with due times in context seconds", () => {
    const { clock, sink, runner } = setup();
    clock.isPlaying = true;
    runner.start();
    expect(runner.passes).toBe(1);
    const [point, pitch, due] = sink.prefetch.mock.calls[0]!;
    expect([point, pitch, due]).toEqual([4, 40, 100]);
    vi.advanceTimersByTime(RUNNER_INTERVAL_MS * 4);
    expect(runner.passes).toBe(5);
    clock.time = 10;
    vi.advanceTimersByTime(RUNNER_INTERVAL_MS);
    expect(sink.prefetch).toHaveBeenLastCalledWith(4, expect.any(Number), expect.any(Number));
    const dues = sink.prefetch.mock.calls.slice(-30).map((c) => c[2] as number);
    expect(Math.min(...dues)).toBeGreaterThanOrEqual(110);
  });

  it("stops on pause (by itself, or on stop) and plans nothing while stopped", () => {
    const { clock, runner } = setup();
    clock.isPlaying = true;
    runner.start();
    vi.advanceTimersByTime(RUNNER_INTERVAL_MS * 2);
    clock.isPlaying = false;
    vi.advanceTimersByTime(RUNNER_INTERVAL_MS);
    expect(runner.isRunning).toBe(false);
    const passes = runner.passes;
    vi.advanceTimersByTime(RUNNER_INTERVAL_MS * 10);
    expect(runner.passes).toBe(passes);
    clock.isPlaying = true;
    runner.start();
    runner.stop();
    vi.advanceTimersByTime(RUNNER_INTERVAL_MS * 10);
    expect(runner.passes).toBe(passes + 1);
  });

});

describe("plan runner: preroll and seek", () => {
  it("waits for the clock when started before it plays (engine preroll)", () => {
    const { clock, runner } = setup();
    runner.start();
    vi.advanceTimersByTime(RUNNER_INTERVAL_MS * 3);
    expect(runner.isRunning).toBe(true);
    clock.isPlaying = true;
    vi.advanceTimersByTime(RUNNER_INTERVAL_MS);
    expect(runner.passes).toBe(2);
  });

  it("re-plans on seek, after the walks cover the new position", async () => {
    const { clock, sink, runner, feeder, resolver } = setup();
    const walk = await feeder.open({ start: 2 }, unitMap({ kind: "seconds", seconds: 1 }), 0);
    resolver.set(0, walk);
    const seek = runner.seek(40);
    expect(runner.passes).toBe(1);
    await seek;
    expect(runner.passes).toBe(2);
    expect(walk.buffer.length).toBeGreaterThanOrEqual(57); // 40 s + 8 s window + 8 s walk lead
    const points = new Set(sink.prefetch.mock.calls.map((c) => c[0]));
    expect(points.has(resolver.pointFor(0, 160, 40))).toBe(true);
    expect(clock.isPlaying).toBe(false);
  });
});
