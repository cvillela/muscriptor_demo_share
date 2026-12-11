// The audio session behind the transport (framework-free): creates the audio engine's AudioEngine on the first press of play
// (browsers start audio only after a gesture), loads the chosen song and its original recording, and mirrors the
// player store (mix, mute, solo) into the engine.
import { AudioEngine } from "../../engine/audio/engine";
import { startAudio, type AudioPort } from "../../engine/audio/context";
import { loudnessPort } from "../../engine/audio/loudness";
import { balanceGains, bufferRms } from "../../engine/audio/mix-balance";
import { workerTicker } from "../../engine/audio/ticker";
import type { PointInfo } from "../../engine/audio/types";
import { fetchBytes } from "../../data/fetch";
import { PACKS_BASE } from "../../data/base-url";
import { mapBundle, type MapBundle } from "../../data/map-bundle";
import { PackSampleSource } from "../../data/sampler-packs";
import type { LoadedSong } from "../../data/song";
import { playerActions, playerEngine, usePlayerStore } from "../../store/player";
import { originalUrl, useSongs } from "../../store/songs";
import { loopSpans, type Span } from "../../data/song-loops";
import { RevoicingResolver } from "../../engine/revoicing/resolver";
import { guardLoops, holding, withoutLoops } from "./loop-guard";
import { allowedMask, assignmentFor, DEFAULT_MODE, type TrackMode } from "./modes";
import { addWalk, dropAllWalks, dropWalk, startFeeding } from "./walks";
import { switchWhenReady } from "./warm-up";
import type { Assignment } from "../../engine/revoicing/assignments";
import type { EngineNote } from "../../engine/audio/types";
import { previewPoint } from "./preview";
import { candidates } from "./voices";

let voices: number[] = [];
/** Which sound plays each channel's notes (channel = track index; duplicates later): the re-voicing engine's resolver. */
export const resolver = new RevoicingResolver();
let current: LoadedSong | null = null;
let startVoices: number[] = [];
let engineNotes: EngineNote[] = [];   // the notes the engine plays (looping chunks left out): note indices match its
let points: PointInfo[] = [];
let trackNotes = new Map<number, Int32Array>();   // per track: indices into engineNotes, by start time

/** Index (into engineNotes) of the track's last note starting at or before t, or its first note. */
function noteAt(track: number, t: number): number {
  const idx = trackNotes.get(track);
  if (!idx?.length) return -1;
  let lo = 0, hi = idx.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (engineNotes[idx[mid]!]!.start <= t) lo = mid; else hi = mid - 1; }
  return idx[lo]!;
}
playerActions.currentPoint = (track) => {
  const a = resolver.get(track);
  if (!a) return -1;
  if (a.kind === "static") return a.point;
  const t = playerEngine.current?.songTimeForDisplay() ?? 0;
  if (a.kind !== "randomNote") return resolver.pointFor(track, 0, t);
  const i = noteAt(track, t);
  return i < 0 ? a.pool[0] ?? -1 : resolver.pointFor(track, i, engineNotes[i]!.start);
};

/** Give a track a new assignment; while playing, only once its first samples are loaded (no gap, no late notes). */
function assign(track: number, a: Assignment): Promise<void> {
  return switchWhenReady(playerEngine.current, engineNotes, points, track, a, () => resolver.set(track, a));
}
/** Hear a sound, unless the song is playing (then the track itself plays it). */
const audition = (point: number) => { if (!usePlayerStore.getState().playing) void previewPoint(point); };
let labelsNow: MapBundle["labels"] | null = null;
startFeeding({   // walks fed ahead of the playhead, restarted when they get stuck (walks.ts)
  songTime: () => playerEngine.current?.songTime() ?? 0,
  restart: (track, start) => { const mode = usePlayerStore.getState().modes[track]; if (mode?.kind === "walk") void setMode(track, mode, start, true); },
  randomStart: (track) => {
    if (!labelsNow) return voices[track] ?? -1;
    const mask = allowedMask(labelsNow, usePlayerStore.getState().modes[track]?.groups ?? []), ids: number[] = [];
    mask.forEach((v, i) => { if (v) ids.push(i); });
    return ids[Math.floor(Math.random() * ids.length)] ?? voices[track] ?? -1;
  },
});
let rawPort: AudioPort | null = null;
let loops: Span[] = [];
let stopGuard: () => void = () => {};
const CROSSFADE_S = .25;   // mixer gain ramps: the crossfade into and out of a looping chunk (and mute/solo fades)
let loadedId: string | null = null;
let source: PackSampleSource | null = null;
const PROBES = 24;  // how many candidates per track to try before giving up (packs not rendered yet)

/** The first candidate whose sample pack exists (packs may still be missing); -1 if none of the first PROBES. */
async function firstWithSamples(list: number[]): Promise<number> {
  for (const i of list.slice(0, PROBES)) if (await source!.index(i).then(() => true, () => false)) return i;
  return -1;
}

function pointInfo(b: MapBundle): PointInfo[] {
  const L = b.labels;
  return L.group.map((_, i) => ({ isDrum: L.drum[i] === 1, rangeLow: L.range_low[i]!, rangeHigh: L.range_high[i]!, homePitch: L.home_pitch[i]! }));
}

async function engine(): Promise<AudioEngine> {
  if (playerEngine.current) return playerEngine.current;
  const [port, b] = await Promise.all([startAudio(), mapBundle()]);
  rawPort = port;
  playerEngine.current ??= new AudioEngine({
    port: loudnessPort(port), source: packs(b), points: (points = pointInfo(b)),   // samples evened out; the original is not
    resolver, ticker: workerTicker(), options: { rampTime: CROSSFADE_S },
    onEnded: () => usePlayerStore.getState().setPlaying(false),
  });
  return playerEngine.current;
}

function packs(b: MapBundle): PackSampleSource { return (source ??= new PackSampleSource(PACKS_BASE, b.pointIds)); }

let voicesFor: string | null = null;
/** Each track's starting sound (shown on the map at once, played once audio starts). */
export async function prepareVoices(id: string, song: LoadedSong): Promise<void> {
  if (voicesFor === id) return;
  voicesFor = id;
  const b = await mapBundle();
  packs(b);
  const markers = useSongs.getState().markers?.tracks ?? {};
  // the track's own nearest sounds first (song markers), then the central sounds of its group (stand-in)
  const ok = (p: number) => (b.labels.pitch_ok?.[p] ?? 1) === 1;   // prefer sounds verified to play in tune
  const lists = candidates(song.tracks, b.labels, b.maps.primary!.positions[b.maps.primary!.layers.indexOf(13)]!)
    .map((list, k) => { const all = [...(markers[song.tracks[k]!.id]?.neighbours ?? []), ...list]; return [...all.filter(ok), ...all.filter((p) => !ok(p))]; });
  const v = await Promise.all(lists.map(firstWithSamples));
  if (voicesFor !== id) return;
  voices = v; current = song; startVoices = v.slice();
  v.forEach((p, k) => { if (p >= 0) resolver.set(k, { kind: "static", point: p }); else resolver.delete(k); });
  usePlayerStore.getState().setVoices(v);
}

/** Load a song into the engine (if it exists yet): notes, default sounds per track, the original recording. */
export async function loadSongAudio(id: string, song: LoadedSong): Promise<void> {
  const e = playerEngine.current;
  if (!e || loadedId === id) return;
  loadedId = id;
  await prepareVoices(id, song);
  loops = loopSpans(song.song.loops);
  const notes = withoutLoops(song.notes, loops);   // looping chunks play the recording instead (loop-guard.ts)
  engineNotes = notes;
  const byTrack = new Map<number, number[]>();
  notes.forEach((n, i) => (byTrack.get(n.track) ?? byTrack.set(n.track, []).get(n.track)!).push(i));
  trackNotes = new Map([...byTrack].map(([t, l]) => [t, Int32Array.from(l)]));
  e.setSong(notes);
  stopGuard(); stopGuard = guardLoops(e, loops, () => usePlayerStore.getState().blend);
  applyMix();
  const audio = await fetchBytes(originalUrl(id)).catch(() => null);
  let rms: number | null = null;
  if (audio && rawPort && loadedId === id) {
    const buf = await rawPort.decode(audio);
    rms = bufferRms(buf as unknown as AudioBuffer);
    e.setOriginal(buf);
  }
  // tracks level with each other, and the re-voiced mix as loud as the recording (mix-balance.ts)
  const gains = balanceGains(notes, (t) => song.tracks[t]?.is_drum ?? false, song.song.duration_s, rms);
  for (const [t, g] of gains) e.setGain(t, g);
}

export function applyMix(): void {
  const e = playerEngine.current, s = usePlayerStore.getState();
  if (!e) return;
  if (!holding(e, loops)) e.setBlend(s.blend);   // inside a looping chunk the guard holds the mix on the recording
  for (const [t, on] of Object.entries(s.muted)) e.setMute(Number(t), on);
  for (const [t, on] of Object.entries(s.soloed)) e.setSolo(Number(t), on);
}

/** Play or pause; the first call starts audio and loads the song. */
export async function togglePlay(id: string | null, song: LoadedSong | null): Promise<void> {
  const st = usePlayerStore.getState();
  if (st.playing) { playerEngine.current?.pause(); st.setPlaying(false); return; }
  if (!id || !song) return;
  const e = await engine();
  await loadSongAudio(id, song);
  if (e.songTime() >= e.duration - .25) await seek(0);   // at the end: Play starts the song again
  st.setPlaying(true);
  await e.play();
}

/** Seek to a song time (seconds). */
/**
 * Seek, then re-anchor walking and gliding tracks at the new playhead: each carries on from the sound it played just
 * before the seek (a finished A-to-B trip stays on B). Without this a walk or trip stays tied to the bar it began on.
 */
export async function seek(t: number): Promise<void> {
  const e = playerEngine.current;
  if (!e) return;
  const st = usePlayerStore.getState(), live: [number, TrackMode, number][] = [];
  for (const [k, mode] of Object.entries(st.modes)) {
    const track = Number(k);
    if (mode.kind === "walk" || mode.kind === "ab") live.push([track, mode, playerActions.currentPoint?.(track) ?? -1]);
  }
  await e.seek(Math.max(0, t));
  for (const [track, mode, from] of live) {
    if (from < 0) continue;
    if (mode.kind === "ab" && from === mode.target) { void assign(track, { kind: "static", point: from }); continue; }
    void setMode(track, mode, from);
  }
}
playerActions.seek = seek;

playerActions.preview = (p) => { void previewPoint(p); };
playerActions.setVoice = (track, point) => {   // the scheduler asks the resolver for every note, so the next note uses it
  voices = voices.slice(); voices[track] = point;
  dropWalk(track);
  void assign(track, { kind: "static", point });
  const st = usePlayerStore.getState();
  usePlayerStore.setState({ voices, moved: { ...st.moved, [track]: true }, modes: { ...st.modes, [track]: { ...(st.modes[track] ?? DEFAULT_MODE), kind: "fixed" } } });
  audition(point);
};
playerActions.setMode = (track, mode) => { void setMode(track, mode); };
playerActions.resetTrack = (track) => {
  const p = startVoices[track] ?? -1;
  voices = voices.slice(); voices[track] = p;
  if (p >= 0) void assign(track, { kind: "static", point: p });
  dropWalk(track);
  usePlayerStore.setState((s) => ({ voices, moved: { ...s.moved, [track]: false }, modes: { ...s.modes, [track]: DEFAULT_MODE } }));
};

/** Change how a track picks its sound (the track panel); modes that cannot run yet keep the current sound. */
async function setMode(track: number, mode: TrackMode, start?: number, restarted = false): Promise<void> {
  usePlayerStore.setState((s) => ({ modes: { ...s.modes, [track]: mode } }));
  const b = await mapBundle(), song = current;
  labelsNow = b.labels;
  if (!song) return;
  const has = (p: number) => packs(b).index(p).then(() => true, () => false);
  const r = await assignmentFor(mode, start ?? voices[track] ?? -1, song, b.labels, track, has, playerEngine.current?.songTime() ?? 0)
    .catch((e: unknown) => { console.error("track mode", e); return null; });
  if (!r || usePlayerStore.getState().modes[track] !== mode) return;
  if (r.walk) addWalk(track, r.walk, restarted); else dropWalk(track);
  await assign(track, r.assignment);
}
playerActions.setTarget = (track, point) => {
  const mode = usePlayerStore.getState().modes[track] ?? DEFAULT_MODE;
  usePlayerStore.getState().setPicking(-1);
  void setMode(track, { ...mode, kind: "ab", target: point });
  audition(point);
};

/** A new song was picked: stop, forget mute/solo, and load it if audio is already running. */
export async function songChanged(id: string, song: LoadedSong): Promise<void> {
  playerEngine.current?.pause();
  usePlayerStore.getState().reset();
  dropAllWalks();
  voicesFor = null;
  await prepareVoices(id, song);
  await loadSongAudio(id, song);
}
