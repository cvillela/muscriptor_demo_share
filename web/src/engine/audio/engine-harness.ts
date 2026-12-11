// Test harness for the engine facade over a FakePort and FakeTicker, with sample loads that resolve at
// once or when the test says so. Used only by engine*.test.ts.
import { vi } from "vitest";
import { createAudioEngine, type AudioEngineOptions } from "./engine";
import { FakePort, FakeTicker } from "./fake-port";
import type { EngineNote, PointInfo } from "./types";

export const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const POINTS: PointInfo[] = [{ isDrum: false, rangeLow: 0, rangeHigh: 127, homePitch: 60 }];

/** A note every 0.25 s on each track; `pitchAt` picks the pitch from the start time. */
export function notesUntil(seconds: number, tracks = 1, pitchAt: (t: number) => number = () => 60): EngineNote[] {
  const notes: EngineNote[] = [];
  for (let t = 0; t < seconds; t += 0.25) {
    for (let track = 0; track < tracks; track++) {
      notes.push({ start: t, end: t + 0.2, pitch: pitchAt(t), track });
    }
  }
  return notes;
}

export function setup(options: AudioEngineOptions = {}, autoLoad = true) {
  const port = new FakePort();
  const ticker = new FakeTicker();
  const pending: (() => void)[] = [];
  const source = {
    load: vi.fn(() => new Promise<ArrayBuffer>((resolve) => {
      if (autoLoad) resolve(new ArrayBuffer(500));
      else pending.push(() => resolve(new ArrayBuffer(500)));
    })),
  };
  let endWait: () => void = () => {};
  const wait = vi.fn(() => new Promise<void>((resolve) => (endWait = resolve)));
  const onEnded = vi.fn();
  const resolver = { pointFor: () => 0 };
  const engine = createAudioEngine({ port, source, points: POINTS, resolver, ticker, wait, onEnded, options });
  const loadAll = async () => {
    for (const r of pending.splice(0)) r();
    await flush();
  };
  return { port, ticker, source, engine, wait, onEnded, loadAll, endWait: () => endWait() };
}
