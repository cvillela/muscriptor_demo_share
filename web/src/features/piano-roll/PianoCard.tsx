// The piano-roll card: the transport in its title bar (passed in by the page) and one fixed-height row per
// track (name, the sound playing it, M, S, settings, its lane), scrolling vertically, across almost the whole bottom
// of the page.
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { mapBundle, type MapBundle } from "../../data/map-bundle";
import type { Track } from "../../data/types/song";
import { usePlayerStore } from "../../store/player";
import { useSongs } from "../../store/songs";
import { trackColour, trackName, trackOrder } from "../../ui/track-style";
import { TrackPanel } from "./TrackPanel";
import { useLanes } from "./useLanes";
import "./piano.css";

function useLabels(): MapBundle["labels"] | null {
  const [labels, setLabels] = useState<MapBundle["labels"] | null>(null);
  useEffect(() => { let live = true; mapBundle().then((b) => { if (live) setLabels(b.labels); }, () => {}); return () => { live = false; }; }, []);
  return labels;
}

const SLIDERS = <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1 3h8M1 7h8" stroke="currentColor" strokeWidth="1.2" />
  <circle cx="3.5" cy="3" r="1.4" fill="currentColor" /><circle cx="6.5" cy="7" r="1.4" fill="currentColor" /></svg>;

const TAG: Record<string, string> = { walk: "Walk", ab: "A→B", random: "Random" };

/** What changed on a track, or null when it plays MuScriptor's original choice. */
function changeTag(kind: string | undefined, moved: boolean): string | null {
  if (kind && TAG[kind]) return TAG[kind]!;
  return moved ? "new sound" : null;
}

function TrackRow({ k, t, sound, open, onOpen }: { k: number; t: Track; sound: string; open: boolean; onOpen: () => void }) {
  const { muted, soloed, toggleMute, toggleSolo } = usePlayerStore();
  const tag = usePlayerStore((s) => changeTag(s.modes[k]?.kind, !!s.moved[k]));
  return (
    <div className={`tr${open ? " sel" : ""}${tag ? " changed" : ""}`}>
      <div className="ctl"><i style={{ background: trackColour(k) }} />
        <span className="nm">{trackName(t)}<small>{tag && <em className="tag" title="This track no longer plays its original sound">{tag}</em>}{sound}</small></span>
        <button type="button" className={muted[k] ? "on" : ""} aria-pressed={!!muted[k]} title="Mute" onClick={() => toggleMute(k)}>M</button>
        <button type="button" className={soloed[k] ? "on" : ""} aria-pressed={!!soloed[k]} title="Solo" onClick={() => toggleSolo(k)}>S</button>
        <button type="button" className={open ? "open" : ""} aria-expanded={open} title="How this track picks its sound" aria-label="Sound settings for this track" onClick={onOpen}>{SLIDERS}</button>
      </div>
      <canvas data-k={k} aria-label={`${trackName(t)} notes; click to jump there`} />
    </div>
  );
}

export function PianoCard({ transport }: { transport: ReactNode }) {
  const { song, list, error } = useSongs();
  const { playing, voices } = usePlayerStore();
  const labels = useLabels(), rows = useRef<HTMLDivElement>(null), panel = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(-1), [extra, setExtra] = useState(0);
  const setFocus = usePlayerStore((s) => s.setFocus);
  const toggle = (k: number) => { const next = open === k ? -1 : k; setOpen(next); setFocus(next); };
  useEffect(() => {   // one panel at a time; the card grows upwards by the panel's height
    if (!panel.current) { setExtra(0); return; }
    const ro = new ResizeObserver(() => setExtra(panel.current?.getBoundingClientRect().height ?? 0));
    ro.observe(panel.current);
    return () => ro.disconnect();
  }, [open, song]);
  useLanes(rows, song, playing);
  const order = song ? trackOrder(song.tracks) : [];
  const soundOf = (k: number) => {
    const v = voices[k];
    if (v === undefined) return "finding its sound…";
    if (v < 0 || !labels) return "no samples yet";
    return labels.instruments[labels.instrument[v]!] ?? "";
  };
  return (
    <section className="song" aria-label="Song tracks" style={{ height: `calc(var(--roll-h) + ${extra}px)` }}>
      {transport}
      <div className="rows" ref={rows}>
        {song && order.map((k) => <Fragment key={`${song.song.id}-${k}`}>
          <TrackRow k={k} t={song.tracks[k]!} sound={soundOf(k)} open={open === k} onOpen={() => toggle(k)} />
          {open === k && <div ref={panel}><TrackPanel k={k} labels={labels} /></div>}
        </Fragment>)}
        {!song && <p className="empty">{error ? `The song could not load: ${error}` : list.length ? "Loading the song…" : "Loading the songs…"}</p>}
      </div>
    </section>
  );
}
