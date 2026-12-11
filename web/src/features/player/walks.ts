// Live walks per track: fed ahead of the playhead a few times a second, and kept walking. A walk "ends" when the
// navigator finds no open next step (every reachable neighbour is in its recent memory: a small, isolated pocket of
// the graph); the track would then freeze on its last sound. Instead it restarts from that sound with a fresh memory,
// and if it gets stuck again almost at once, from a random allowed sound.
import { feedWalk, type LiveWalk } from "./nav-modes";

const FEED_MS = 250;
const QUICK_STUCK = 4;   // a restarted walk that ends within this many steps jumps to a random sound

export interface WalkHost {
  songTime(): number;
  /** Start the track's walk again from `start` (re-anchored at the playhead). */
  restart(track: number, start: number): void;
  /** A random allowed sound for the track's walk. */
  randomStart(track: number): number;
}

const live = new Map<number, LiveWalk>();
const restarting = new Set<number>();
const quick = new Set<number>();

export function addWalk(track: number, w: LiveWalk, afterRestart = false): void {
  dropWalk(track);
  live.set(track, w); restarting.delete(track);
  if (afterRestart) quick.add(track); else quick.delete(track);
}

export function dropWalk(track: number): void {
  const w = live.get(track);
  if (w) w.feeder.close(w.walk);
  live.delete(track);
}

export function dropAllWalks(): void { [...live.keys()].forEach(dropWalk); restarting.clear(); quick.clear(); }

function tick(host: WalkHost): void {
  const t = host.songTime();
  live.forEach((w, track) => {
    const b = w.walk.buffer;
    if (!b.ended) { feedWalk(w, t); return; }
    if (restarting.has(track) || b.length === 0) return;
    restarting.add(track);
    const last = b.nodes[b.length - 1]!;
    host.restart(track, quick.has(track) && b.length < QUICK_STUCK ? host.randomStart(track) : last);
  });
}

let timer: ReturnType<typeof setInterval> | null = null;
export function startFeeding(host: WalkHost): void { timer ??= setInterval(() => tick(host), FEED_MS); }
