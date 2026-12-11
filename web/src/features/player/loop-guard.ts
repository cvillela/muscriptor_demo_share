// Chunks where MuScriptor's decoding looped (flagged in song.json `loops`) play the original recording instead of the
// MIDI (playback only, the transcription stays upstream's): their notes are not scheduled, and while
// the playhead is inside one the mix crossfades to the recording, then back to the visitor's slider.
import type { AudioEngine } from "../../engine/audio/engine";
import type { EngineNote } from "../../engine/audio/types";
import type { Span } from "../../data/song-loops";

export type { Span };

const POLL_MS = 40;

/** The song's notes without those that start inside a looping chunk. */
export function withoutLoops(notes: readonly EngineNote[], loops: readonly Span[]): EngineNote[] {
  if (!loops.length) return notes.slice();
  return notes.filter((n) => !loops.some((l) => n.start >= l.start && n.start < l.end));
}

export const inSpan = (t: number, spans: readonly Span[]): boolean => spans.some((s) => t >= s.start && t < s.end);

/** Watches the playhead; returns a stop function. `blend()` is the visitor's current slider value. */
export function guardLoops(engine: AudioEngine, loops: readonly Span[], blend: () => number): () => void {
  if (!loops.length) return () => {};
  let inside: boolean | null = null;
  const tick = () => {
    const now = inSpan(engine.songTime(), loops);
    if (now !== inside) { inside = now; engine.setBlend(now ? 0 : blend()); }
  };
  tick();
  const id = setInterval(tick, POLL_MS);
  return () => { clearInterval(id); engine.setBlend(blend()); };
}

/** Whether the guard currently holds the mix on the recording (so slider moves wait until the loop ends). */
export const holding = (engine: AudioEngine | null, loops: readonly Span[]): boolean => !!engine && inSpan(engine.songTime(), loops);
