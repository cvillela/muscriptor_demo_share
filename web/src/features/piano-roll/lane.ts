// One track's lane on a canvas: its notes in a time window, pitch mapped over the track's own range (drums centred),
// the beat grid, and the playhead. Canvas-only: the player redraws it from the audio clock, never through React.

export interface LaneNotes { start: Float32Array; end: Float32Array; pitch: Uint8Array }
export interface LaneView {
  t0: number; span: number; now: number; colour: string; lo: number; hi: number; drum: boolean; beats: readonly number[];
  /** Looping chunks (song.json loops): shaded; they play the recording instead of the MIDI. */
  loops?: readonly { start: number; end: number }[];
  /** Write the loop label on this lane (the top one). */
  label?: boolean;
}

function drawLoops(g: CanvasRenderingContext2D, v: LaneView, x: (t: number) => number, H: number): void {
  for (const l of v.loops ?? []) {
    if (l.end < v.t0 || l.start > v.t0 + v.span) continue;
    const a = Math.max(0, x(l.start)), b = x(l.end);
    g.fillStyle = "rgba(177,140,255,.13)"; g.fillRect(a, 0, b - a, H);
    g.fillStyle = "rgba(177,140,255,.6)"; g.fillRect(a, 0, 1, H); g.fillRect(b - 1, 0, 1, H);
    if (v.label && b - a > 160) { g.font = "11px Familjen Grotesk, sans-serif"; g.fillText("decoding loop: the original plays here", a + 6, 12); }
  }
}

/** Size the canvas backing store to its CSS box at the screen's pixel density; returns the 2D context or null. */
export function prepare(cv: HTMLCanvasElement): CanvasRenderingContext2D | null {
  const dpr = devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const g = cv.getContext("2d");
  g?.setTransform(dpr, 0, 0, dpr, 0, 0);
  return g;
}

export function drawLane(cv: HTMLCanvasElement, notes: LaneNotes, v: LaneView): void {
  const g = prepare(cv);
  if (!g) return;
  const W = cv.clientWidth, H = cv.clientHeight, x = (t: number) => (t - v.t0) / v.span * W;
  g.clearRect(0, 0, W, H);
  g.fillStyle = "rgba(232,236,241,.06)";
  for (const b of v.beats) if (b > v.t0 && b < v.t0 + v.span) g.fillRect(Math.round(x(b)), 0, 1, H);
  drawLoops(g, v, x, H);
  const range = Math.max(1, v.hi - v.lo + 2), nh = v.drum ? Math.max(3, H * .35) : Math.max(2, Math.min(5, H / range * 1.3));
  g.fillStyle = v.colour;
  for (let i = 0; i < notes.start.length; i++) {
    const s = notes.start[i]!, e = notes.end[i]!;
    if (e < v.t0 || s > v.t0 + v.span) continue;
    const y = v.drum ? H / 2 : H - (notes.pitch[i]! - v.lo + 1) / range * H;
    g.globalAlpha = s <= v.now && e >= v.now ? 1 : s < v.now ? .35 : .85;
    g.fillRect(x(s), y - nh / 2, Math.max(2, x(e) - x(s)), nh);
  }
  g.globalAlpha = 1;
  g.fillStyle = "#39f2ae";
  g.fillRect(x(v.now) - 1, 0, 2, H);
}

/** Split song notes by track into typed columns (done once per song). */
export function notesByTrack(start: readonly number[], end: readonly number[], pitch: readonly number[], track: readonly number[], nTracks: number): LaneNotes[] {
  const count = new Array<number>(nTracks).fill(0);
  for (const t of track) count[t] = (count[t] ?? 0) + 1;
  const out = count.map((c) => ({ start: new Float32Array(c), end: new Float32Array(c), pitch: new Uint8Array(c) }));
  const fill = new Array<number>(nTracks).fill(0);
  for (let i = 0; i < track.length; i++) {
    const t = track[i]!, j = fill[t]!++, o = out[t]!;
    o.start[j] = start[i]!; o.end[j] = end[i]!; o.pitch[j] = pitch[i]!;
  }
  return out;
}
