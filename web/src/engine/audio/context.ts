// The only module that touches Tone.js or Web Audio globals. Everything else talks to the narrow
// AudioPort below (imported with `import type`, so tests never load Tone) and runs in Node on a fake.
import * as Tone from "tone";

export interface PortParam {
  value: number;
  setValueAtTime(value: number, time: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
  setTargetAtTime(target: number, time: number, timeConstant: number): unknown;
  cancelScheduledValues(time: number): unknown;
}

export interface PortNode {
  connect(destination: PortNode): unknown;
  disconnect(): void;
}

export interface PortGain extends PortNode {
  readonly gain: PortParam;
}

/** A decoded buffer: 32-bit float PCM at the context's sample rate. */
export interface PortBuffer {
  readonly duration: number;
  readonly length: number;
  readonly numberOfChannels: number;
  readonly sampleRate: number;
}

export interface PortBufferSource extends PortNode {
  buffer: PortBuffer | null;
  loop: boolean;
  loopStart: number;
  loopEnd: number;
  start(when: number, offset?: number, duration?: number): void;
  stop(when?: number): void;
}

export interface OutputTimestamp {
  /** Context time being heard at `performanceTime` (ms, same clock as `nowMs`). */
  readonly contextTime: number;
  readonly performanceTime: number;
}

/** Everything the engine needs from Web Audio. Nodes are the native ones: no wrapper per note. */
export interface AudioPort {
  readonly currentTime: number;
  readonly sampleRate: number;
  /** Seconds between the graph and the speakers (outputLatency + baseLatency when known). */
  readonly outputLatency: number;
  readonly destination: PortNode;
  createGain(): PortGain;
  createBufferSource(): PortBufferSource;
  decode(data: ArrayBuffer): Promise<PortBuffer>;
  /** `getOutputTimestamp()` when the browser gives a usable one, else null. */
  outputTimestamp(): OutputTimestamp | null;
  /** performance.now(), in ms. */
  nowMs(): number;
}

/** Adapts any AudioContext (native or Tone's raw context) to the port. */
export function createAudioPort(ctx: AudioContext): AudioPort {
  return {
    get currentTime() {
      return ctx.currentTime;
    },
    sampleRate: ctx.sampleRate,
    get outputLatency() {
      return (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
    },
    destination: ctx.destination as unknown as PortNode,
    createGain: () => ctx.createGain() as unknown as PortGain,
    createBufferSource: () => ctx.createBufferSource() as unknown as PortBufferSource,
    decode: (data) => ctx.decodeAudioData(data),
    outputTimestamp: () => readOutputTimestamp(ctx),
    nowMs: () => performance.now(),
  };
}

function readOutputTimestamp(ctx: AudioContext): OutputTimestamp | null {
  if (typeof ctx.getOutputTimestamp !== "function") return null;
  const ts = ctx.getOutputTimestamp();
  const contextTime = ts.contextTime ?? 0;
  const performanceTime = ts.performanceTime ?? 0;
  // Some browsers return zeros until audio actually flows.
  if (contextTime <= 0 || performanceTime <= 0) return null;
  return { contextTime, performanceTime };
}

export interface StartAudioOptions {
  /** "playback" favours larger, glitch-free buffers; visuals compensate with songTimeForDisplay. */
  readonly latencyHint?: AudioContextLatencyCategory;
}

let shared: AudioPort | null = null;

/**
 * Creates Tone's context once and resumes it. Call it from a user gesture (click, key press): browsers
 * keep audio suspended until then. Idempotent: later calls (a second gesture, React StrictMode) only
 * resume the same context and return the same port, so no AudioContext leaks; their options are
 * ignored.
 */
export async function startAudio(options: StartAudioOptions = {}): Promise<AudioPort> {
  if (shared === null) {
    const tone = new Tone.Context({ latencyHint: options.latencyHint ?? "playback", lookAhead: 0 });
    Tone.setContext(tone, true);
    shared = createAudioPort(tone.rawContext as AudioContext);
  }
  await Tone.start();
  return shared;
}
