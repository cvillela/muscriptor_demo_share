// Draws the visible lanes from the audio clock every frame while playing (once when paused): nothing per frame goes
// through React. The window keeps the playhead a quarter in from the left. Clicking a lane seeks there.
import { useEffect, useMemo } from "react";
import type { LoadedSong } from "../../data/song";
import { playerActions, playerEngine } from "../../store/player";
import { loopSpans } from "../../data/song-loops";
import { drawLane, notesByTrack } from "./lane";
import { trackColour } from "../../ui/track-style";

export const WINDOW_S = 9;
const LEAD = .25;

export function useLanes(rows: React.RefObject<HTMLDivElement | null>, song: LoadedSong | null, playing: boolean): void {
  const lanes = useMemo(() => {
    if (!song) return null;
    const n = song.song.notes;
    return notesByTrack(n.start, n.end, n.pitch, n.track, song.tracks.length);
  }, [song]);

  useEffect(() => {
    const host = rows.current;
    if (!host || !song || !lanes) return;
    const visible = new Set<HTMLCanvasElement>();
    const io = new IntersectionObserver((es) => es.forEach((e) => {
      if (e.isIntersecting) visible.add(e.target as HTMLCanvasElement); else visible.delete(e.target as HTMLCanvasElement);
    }), { root: host });
    const canvases = [...host.querySelectorAll<HTMLCanvasElement>("canvas[data-k]")];
    canvases.forEach((c) => io.observe(c));
    const beats = song.beatGrid?.beats ?? [], loops = loopSpans(song.song.loops);
    let raf = 0;
    const draw = (all = false) => {
      const now = playerEngine.current?.songTimeForDisplay() ?? 0, t0 = Math.max(0, now - WINDOW_S * LEAD);
      for (const cv of all ? canvases : visible) {
        const k = Number(cv.dataset.k), t = song.tracks[k]!;
        drawLane(cv, lanes[k]!, { t0, span: WINDOW_S, now, colour: trackColour(k), lo: t.pitch_min, hi: t.pitch_max, drum: t.is_drum, beats,
          loops, label: cv === canvases[0] });
      }
      if (playing) raf = requestAnimationFrame(() => draw());
    };
    const seek = (e: MouseEvent) => {
      const cv = (e.target as HTMLElement).closest("canvas"), eng = playerEngine.current;
      if (!cv || !eng) return;
      const now = eng.songTimeForDisplay(), t0 = Math.max(0, now - WINDOW_S * LEAD), r = cv.getBoundingClientRect();
      const to = t0 + (e.clientX - r.left) / r.width * WINDOW_S;
      void (playerActions.seek ? playerActions.seek(to) : eng.seek(to)).then(() => draw(true));
    };
    const redraw = () => draw(true);
    draw(true);
    host.addEventListener("click", seek); addEventListener("resize", redraw);
    return () => { cancelAnimationFrame(raf); io.disconnect(); host.removeEventListener("click", seek); removeEventListener("resize", redraw); };
  }, [rows, song, lanes, playing]);
}
