import { describe, expect, it, vi } from "vitest";
import type { PointInfo } from "../audio/types";
import { maskOnly } from "../navigation/mask";
import { WalkBuffer, type Assignment } from "./assignments";
import { allowedFor, compatible, kindMask } from "./compatibility";
import { RevoicingResolver } from "./resolver";
import { TrackModel, type TrackInfo } from "./tracks";
import { unitMap } from "./units";

const melodic: PointInfo = { isDrum: false, rangeLow: 21, rangeHigh: 108, homePitch: 60 };
const drum: PointInfo = { isDrum: true, rangeLow: 36, rangeHigh: 36, homePitch: 36 };
const POINTS = [melodic, melodic, melodic, drum, drum];
const TRACKS: TrackInfo[] = [{ track: 0, isDrum: false }, { track: 2, isDrum: true }];

function setup(compatibility: "any" | "same-kind" = "same-kind") {
  const sink = { addChannel: vi.fn(), removeChannel: vi.fn() };
  const resolver = new RevoicingResolver();
  const onRelease = vi.fn();
  const initial = (t: TrackInfo): Assignment => ({ kind: "static", point: t.isDrum ? 3 : 0 });
  const model = new TrackModel({ sink, resolver, points: POINTS, tracks: TRACKS, initial, compatibility, onRelease });
  return { sink, resolver, model, onRelease };
}

describe("track model: duplicates", () => {
  it("starts with one original channel per track and drives no channel calls", () => {
    const { sink, model, resolver } = setup();
    expect(model.channels()).toEqual([0, 2]);
    expect(model.channelsFor(2)).toEqual([2]);
    expect(sink.addChannel).not.toHaveBeenCalled();
    expect([resolver.pointFor(0, 0, 0), resolver.pointFor(2, 0, 0)]).toEqual([0, 3]);
  });

  it("duplicates over the same notes with a fresh channel id and its own assignment", () => {
    const { sink, model, resolver } = setup();
    const a = model.duplicate(0, { kind: "static", point: 1 });
    const b = model.duplicate(a, { kind: "static", point: 2 });
    expect([a, b]).toEqual([3, 4]);
    expect(sink.addChannel.mock.calls).toEqual([[3, 0], [4, 0]]);
    expect(model.channelsFor(0)).toEqual([0, 3, 4]);
    expect(model.trackOfChannel(4)).toBe(0);
    // Per-channel resolution: same note, three timbres.
    expect([0, 3, 4].map((ch) => resolver.pointFor(ch, 7, 1.5))).toEqual([0, 1, 2]);
  });

  it("removes a duplicate (removeChannel, released assignment) and never reuses its id", () => {
    const { sink, model, resolver, onRelease } = setup();
    const dup = model.duplicate(2, { kind: "static", point: 4 });
    model.remove(dup);
    expect(sink.removeChannel.mock.calls).toEqual([[dup]]);
    expect(onRelease).toHaveBeenCalledWith({ kind: "static", point: 4 });
    expect(model.channelsFor(2)).toEqual([2]);
    expect(resolver.pointFor(dup, 0, 0)).toBe(-1);
    expect(model.duplicate(2, { kind: "static", point: 3 })).toBe(dup + 1);
  });

  it("refuses to remove an original track or an unknown channel", () => {
    const { model, sink } = setup();
    expect(() => model.remove(0)).toThrow(/original/);
    expect(() => model.remove(42)).toThrow(/no channel/);
    expect(sink.removeChannel).not.toHaveBeenCalled();
    expect(model.isDuplicate(0)).toBe(false);
  });

  it("keeps channel lists stable until they change", () => {
    const { model } = setup();
    const before = model.channelsFor(0);
    expect(model.channelsFor(0)).toBe(before);
    model.duplicate(0, { kind: "static", point: 1 });
    expect(model.channelsFor(0)).not.toBe(before);
    expect(model.channelsFor(99)).toEqual([]);
  });
});

describe("track model: shared assignments and teardown", () => {
  it("releases a shared assignment only when its last channel lets go", () => {
    const { model, onRelease } = setup();
    const shared: Assignment = { kind: "static", point: 2 };
    model.setAssignment(0, shared);
    const dup = model.duplicate(0, shared);
    expect(model.usesOf(shared)).toBe(2);
    onRelease.mockClear();
    model.setAssignment(0, { kind: "static", point: 1 });
    expect(onRelease).not.toHaveBeenCalled();
    model.remove(dup);
    expect(onRelease.mock.calls).toEqual([[shared]]);
    model.setAssignment(0, model.assignment(0)!); // same object again: no release
    expect(onRelease).toHaveBeenCalledTimes(1);
  });

  it("dispose removes duplicates, releases each assignment once and forgets every channel", () => {
    const { model, sink, resolver, onRelease } = setup();
    const shared: Assignment = { kind: "static", point: 1 };
    const d1 = model.duplicate(0, shared);
    model.duplicate(d1, shared);
    onRelease.mockClear();
    model.dispose();
    expect(sink.removeChannel.mock.calls).toEqual([[3], [4]]);
    expect(onRelease).toHaveBeenCalledTimes(3); // the two originals' assignments and the shared one
    expect(model.channels()).toEqual([]);
    expect(resolver.pointFor(0, 0, 0)).toBe(-1);
  });

  it("leaves the model unchanged when the sink refuses a duplicate", () => {
    const { model, sink } = setup();
    sink.addChannel.mockImplementationOnce(() => {
      throw new Error("no");
    });
    expect(() => model.duplicate(0, { kind: "static", point: 1 })).toThrow("no");
    expect(model.channelsFor(0)).toEqual([0]);
  });
});

describe("track model: assignments and compatibility", () => {
  it("replaces an assignment and releases the old one", () => {
    const { model, onRelease, resolver } = setup();
    const path: Assignment = { kind: "path", nodes: Int32Array.of(1, 2), units: unitMap({ kind: "beat" }), startUnit: 0 };
    model.setAssignment(0, path);
    expect(onRelease).toHaveBeenCalledWith({ kind: "static", point: 0 });
    expect(resolver.pointFor(0, 0, 1.2)).toBe(2);
  });

  it("same-kind refuses a melodic point on a drum track; any allows it", () => {
    expect(() => setup("same-kind").model.setAssignment(2, { kind: "static", point: 0 })).toThrow(/not allowed/);
    expect(() => setup("same-kind").model.duplicate(0, { kind: "static", point: 4 })).toThrow(/not allowed/);
    expect(() => setup("any").model.setAssignment(2, { kind: "static", point: 0 })).not.toThrow();
  });

  it("checks every point of paths, random-note pools and walks under same-kind", () => {
    const { model } = setup("same-kind");
    const units = unitMap({ kind: "beat" });
    expect(() => model.setAssignment(0, { kind: "path", nodes: Int32Array.of(1, 4), units, startUnit: 0 }))
      .toThrow(/point 4/);
    const pool: Assignment = { kind: "randomNote", mask: maskOnly(5, [3, 1]), seed: 0, poolSize: 2, pool: Int32Array.of(3, 1) };
    expect(() => model.setAssignment(2, pool)).toThrow(/point 1/);
    const walk = { kind: "walk", sessionId: 1, units, startUnit: 0, startNode: 3, buffer: new WalkBuffer() } as const;
    expect(() => model.setAssignment(0, walk)).toThrow(/point 3/);
    expect(() => setup("any").model.setAssignment(2, pool)).not.toThrow();
  });

  it("builds the masks searches and pools use", () => {
    expect([...kindMask(POINTS, true)]).toEqual([0, 0, 0, 1, 1]);
    expect(allowedFor(POINTS, false, "any")).toBeNull();
    expect([...allowedFor(POINTS, false, "same-kind")!]).toEqual([1, 1, 1, 0, 0]);
    expect([...allowedFor(POINTS, true, "same-kind", maskOnly(5, [0, 4]))!]).toEqual([0, 0, 0, 0, 1]);
    expect(compatible(POINTS, true, 9, "any")).toBe(false);
  });
});
