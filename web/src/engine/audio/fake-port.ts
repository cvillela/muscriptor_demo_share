// Test double for AudioPort and TickSource: records every node, automation event and start/stop call,
// and lets tests drive time by hand. Used only by *.test.ts files.
import type {
  AudioPort,
  OutputTimestamp,
  PortBuffer,
  PortBufferSource,
  PortGain,
  PortNode,
  PortParam,
} from "./context";
import type { TickSource } from "./types";

export interface ParamEvent {
  readonly kind: "set" | "ramp" | "target" | "cancel";
  readonly value: number;
  readonly time: number;
  readonly tau?: number;
}

export class FakeParam implements PortParam {
  value = 1;
  readonly events: ParamEvent[] = [];
  setValueAtTime(value: number, time: number) {
    this.events.push({ kind: "set", value, time });
  }
  linearRampToValueAtTime(value: number, time: number) {
    this.events.push({ kind: "ramp", value, time });
  }
  setTargetAtTime(value: number, time: number, tau: number) {
    this.events.push({ kind: "target", value, time, tau });
  }
  cancelScheduledValues(time: number) {
    this.events.push({ kind: "cancel", value: 0, time });
  }
  last(): ParamEvent | undefined {
    return this.events[this.events.length - 1];
  }
}

export class FakeNode implements PortNode {
  readonly outputs: PortNode[] = [];
  disconnected = false;
  connect(destination: PortNode) {
    this.outputs.push(destination);
  }
  disconnect() {
    this.disconnected = true;
    this.outputs.length = 0;
  }
}

export class FakeGain extends FakeNode implements PortGain {
  readonly gain = new FakeParam();
}

export class FakeSource extends FakeNode implements PortBufferSource {
  buffer: PortBuffer | null = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  startArgs: { when: number; offset: number } | null = null;
  stopTime: number | null = null;
  start(when: number, offset = 0) {
    this.startArgs = { when, offset };
  }
  stop(when = 0) {
    this.stopTime = when;
  }
}

export function fakeBuffer(duration: number, channels = 1, sampleRate = 48000): PortBuffer {
  const length = Math.round(duration * sampleRate);
  return { duration, length, numberOfChannels: channels, sampleRate };
}

export class FakePort implements AudioPort {
  currentTime = 0;
  readonly sampleRate = 48000;
  outputLatency = 0;
  timestamp: OutputTimestamp | null = null;
  perfMs = 0;
  readonly destination = new FakeNode();
  readonly gains: FakeGain[] = [];
  readonly sources: FakeSource[] = [];
  /** Decoded duration per encoded byte length; default: 1 byte -> 1 ms. */
  durationOf: (data: ArrayBuffer) => number = (data) => data.byteLength / 1000;

  createGain(): FakeGain {
    const g = new FakeGain();
    this.gains.push(g);
    return g;
  }
  createBufferSource(): FakeSource {
    const s = new FakeSource();
    this.sources.push(s);
    return s;
  }
  decode(data: ArrayBuffer): Promise<PortBuffer> {
    return Promise.resolve(fakeBuffer(this.durationOf(data)));
  }
  outputTimestamp(): OutputTimestamp | null {
    return this.timestamp;
  }
  nowMs(): number {
    return this.perfMs;
  }
  /** Sources that were started (scheduled), in creation order. */
  started(): FakeSource[] {
    return this.sources.filter((s) => s.startArgs !== null);
  }
}

/** A tick source driven by `FakeClock.advance`. */
export class FakeTicker implements TickSource {
  fn: (() => void) | null = null;
  intervalMs = 0;
  start(fn: () => void, intervalMs: number) {
    this.fn = fn;
    this.intervalMs = intervalMs;
  }
  stop() {
    this.fn = null;
  }
}

/** Advances the port's clock in ticker-sized steps, firing the ticker after each step. */
export function advance(port: FakePort, ticker: FakeTicker, seconds: number, jitterMs = 0): void {
  const end = port.currentTime + seconds;
  let i = 0;
  while (port.currentTime < end - 1e-9) {
    const stepMs = (ticker.intervalMs || 25) + (i++ % 2 === 0 ? jitterMs : -jitterMs);
    port.currentTime = Math.min(end, port.currentTime + stepMs / 1000);
    port.perfMs += stepMs;
    ticker.fn?.();
  }
}
