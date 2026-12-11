// The piano card's title bar: play/pause, the time (written per frame from the audio clock, not through React),
// the song picker and the Original <-> MuScriptor mix.
import { useEffect, useRef } from "react";
import { playerEngine, usePlayerStore } from "../../store/player";
import { useSongs } from "../../store/songs";
import { Dropdown } from "../../ui/Dropdown";
import { applyMix, songChanged, togglePlay } from "./session";

/** The mix slider leans to the original: its middle is blend 0.3. blend = position^MIX_CURVE. */
const MIX_CURVE = Math.log(.3) / Math.log(.5);
export const blendOf = (position: number): number => position ** MIX_CURVE;
export const positionOf = (blend: number): number => blend ** (1 / MIX_CURVE);

export const fmtTime = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

function useClockText(el: React.RefObject<HTMLSpanElement | null>, duration: number, playing: boolean): void {
  useEffect(() => {
    let raf = 0, last = "";
    const write = () => {
      const t = playerEngine.current?.songTimeForDisplay() ?? 0, txt = `${fmtTime(t)} / ${fmtTime(duration)}`;
      if (el.current && txt !== last) { el.current.textContent = txt; last = txt; }
      if (playing) raf = requestAnimationFrame(write);
    };
    write();
    return () => cancelAnimationFrame(raf);
  }, [el, duration, playing]);
}

export function Transport() {
  const { list, id, song, select } = useSongs();
  const { playing, blend, setBlend, muted, soloed } = usePlayerStore();
  const time = useRef<HTMLSpanElement>(null);
  useClockText(time, song?.song.duration_s ?? 0, playing);
  useEffect(() => { if (id && song) void songChanged(id, song); }, [id, song]);
  useEffect(() => { applyMix(); }, [blend, muted, soloed]);
  const items = list.map((s) => ({ value: s.id, label: s.title, sub: s.artist, tail: s.artist }));
  return (
    <div className="transport">
      <button type="button" className="play" aria-label={playing ? "Pause" : "Play"} disabled={!song} onClick={() => void togglePlay(id, song)}>
        {playing
          ? <svg width="10" height="12" aria-hidden="true"><rect width="3.5" height="12" fill="currentColor" /><rect x="6.5" width="3.5" height="12" fill="currentColor" /></svg>
          : <svg width="11" height="12" aria-hidden="true"><path d="M1 0l10 6-10 6z" fill="currentColor" /></svg>}
      </button>
      <span className="time" ref={time} />
      {items.length > 0 && id && <Dropdown label="Song" items={items} value={id} onChange={(v) => void select(v)} />}
      {song && song.song.source_url.startsWith("http") && <a className="credit" href={song.song.source_url} target="_blank" rel="noreferrer"
        title="Where this recording comes from, and its licence">{song.song.source_url.includes("freemusicarchive") ? "Free Music Archive" : "archive.org"} · {song.song.license}</a>}
      <label className="mix">Original
        <input type="range" min={0} max={1} step={0.01} value={positionOf(blend)} onChange={(e) => setBlend(blendOf(+e.target.value))}
          aria-label="Mix between the original recording and MuScriptor's tracks" /> MuScriptor</label>
    </div>
  );
}
