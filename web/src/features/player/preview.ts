// Hear one sound at its home pitch (a click on its ring, a drop while the song is stopped), outside the song's mix.
import { startAudio } from "../../engine/audio/context";
import { loudnessPort } from "../../engine/audio/loudness";
import { PACKS_BASE } from "../../data/base-url";
import { mapBundle } from "../../data/map-bundle";
import { PackSampleSource } from "../../data/sampler-packs";

let source: PackSampleSource | null = null;
let preview: { stop(): void } | null = null;
/** Play one sound at its home pitch (a click on its ring); stops the previous preview. Works before Play is pressed. */
export async function previewPoint(point: number): Promise<void> {
  if (point < 0) return;
  const [port, b] = await Promise.all([startAudio(), mapBundle()]);
  source ??= new PackSampleSource(PACKS_BASE, b.pointIds);
  const bytes = await source.load(point, b.labels.home_pitch[point]!, new AbortController().signal);
  const buf = await loudnessPort(port).decode(bytes);
  const ctx = (await import("tone")).getContext().rawContext as AudioContext;
  preview?.stop();
  const src = ctx.createBufferSource(), gain = ctx.createGain();
  src.buffer = buf as unknown as AudioBuffer; gain.gain.value = .9;
  src.connect(gain).connect(ctx.destination); src.start();
  preview = { stop: () => { gain.gain.setTargetAtTime(0, ctx.currentTime, .01); src.stop(ctx.currentTime + .05); } };
}
