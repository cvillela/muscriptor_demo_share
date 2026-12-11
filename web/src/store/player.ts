// The player's choices (play state, mix, mute/solo) shared by the transport, the piano card and the map.
// The audio engine itself is not React state: features reach it through `playerEngine` (per-frame reads of song time).
import { create } from "zustand";
import type { AudioEngine } from "../engine/audio/engine";

/** How a track picks its sound (the track panel; features/player/modes.ts builds the engine assignment). */
export interface TrackModeState {
  kind: "fixed" | "ab" | "random" | "walk";
  /** Only from: allowed groups (empty = whole map). */
  groups: number[];
  /** Random: a new sound every note or every bar. */
  every: "note" | "bar";
  /** Walk: one step per beat or per bar; wander 0..1. */
  step: "beat" | "bar";
  wander: number;
  /** A to B: the picked sound B (-1 = not yet) and how many bars the trip takes. */
  target: number;
  bars: number;
}

interface PlayerState {
  playing: boolean;
  /** 0 = original recording only, 1 = MuScriptor's tracks only (equal-power crossfade). */
  blend: number;
  muted: Record<number, boolean>;
  soloed: Record<number, boolean>;
  /** The point (map sound) playing each track, index = track; -1 = none yet. */
  voices: number[];
  /** Tracks the visitor re-voiced: their ring sits on the chosen sound instead of MuScriptor's place for the track. */
  moved: Record<number, boolean>;
  /** The track the visitor is working on (its panel is open or its ring was clicked): its ring is highlighted; -1 = none. */
  focus: number;
  setFocus: (k: number) => void;
  /** The track waiting for its B to be picked on the map (-1 = none): the next click on the map picks it. */
  picking: number;
  setPicking: (k: number) => void;
  /** Each track's sound mode; missing = Fixed. */
  modes: Record<number, TrackModeState>;
  setVoices: (v: number[]) => void;
  /** A new song: stopped, nothing muted or soloed. */
  reset: () => void;
  setPlaying: (p: boolean) => void;
  setBlend: (b: number) => void;
  toggleMute: (track: number) => void;
  toggleSolo: (track: number) => void;
}

export const usePlayerStore = create<PlayerState>((set) => ({
  playing: false,
  blend: .3,
  muted: {},
  soloed: {},
  voices: [],
  moved: {},
  modes: {},
  focus: -1,
  setFocus: (focus) => set({ focus }),
  picking: -1,
  setPicking: (picking) => set({ picking }),
  setVoices: (voices) => set({ voices }),
  reset: () => set({ playing: false, muted: {}, soloed: {}, voices: [], moved: {}, modes: {}, focus: -1 }),
  setPlaying: (playing) => set({ playing }),
  setBlend: (blend) => set({ blend }),
  toggleMute: (t) => set((s) => ({ muted: { ...s.muted, [t]: !s.muted[t] } })),
  toggleSolo: (t) => set((s) => ({ soloed: { ...s.soloed, [t]: !s.soloed[t] } })),
}));

/** Actions other features may call without importing the player feature (set by features/player/session.ts). */
export const playerActions: {
  preview: ((point: number) => void) | null;
  /** Re-voice a track with one sound (Fixed mode: a dragged ring). */
  setVoice: ((track: number, point: number) => void) | null;
  /** Change a track's sound mode. */
  setMode: ((track: number, mode: TrackModeState) => void) | null;
  /** A to B: the visitor picked B for a track (a click on the map while picking). */
  setTarget: ((track: number, point: number) => void) | null;
  /** Back to the track's starting sound, Fixed. */
  resetTrack: ((track: number) => void) | null;
  /** The sound a track is playing right now (follows Random, Walk, A to B), -1 = none. Cheap: called per frame. */
  currentPoint: ((track: number) => number) | null;
  /** Jump to a song time; walks and A-to-B trips carry on from there (they are anchored to the playhead). */
  seek: ((t: number) => Promise<void>) | null;
} = { preview: null, setVoice: null, setMode: null, setTarget: null, resetTrack: null, currentPoint: null, seek: null };

/** The live engine, once the visitor has pressed play (browsers start audio only after a gesture). */
export const playerEngine: { current: AudioEngine | null } = { current: null };
