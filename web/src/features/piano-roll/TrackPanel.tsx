// A track's sound panel, opened by the settings button after M and S, below the track's row.
// Row 1: the mode (Fixed, A to B, Random, Walk), what it does, Back to original. Row 2: the mode's settings side by
// side, with "Only from" (groups). Walk and A to B need the navigation graph over the shipped sounds: shown, not yet
// playable.
import type { MapLabels } from "../../data/release-maps";
import { playerActions, usePlayerStore, type TrackModeState } from "../../store/player";
import { GroupPicker } from "../../ui/GroupPicker";
import { Info } from "../../ui/Info";
import { Segmented } from "../../ui/Segmented";

type Kind = TrackModeState["kind"];
const MODES: { value: Kind; label: string }[] = [{ value: "fixed", label: "Fixed" }, { value: "ab", label: "A to B" },
  { value: "random", label: "Random" }, { value: "walk", label: "Walk" }];
const DESC: Record<Kind, string> = {
  fixed: "Plays one sound for the whole song. Drag the track's ring on the map to pick another.",
  ab: "Moves from its sound to one you pick, through neighbouring sounds, while the song plays.",
  random: "Every bar is played by a random sound from the chosen groups.",
  walk: "Drifts on its own through neighbouring sounds while the song plays.",
};
const DEFAULT: TrackModeState = { kind: "fixed", groups: [], every: "bar", step: "bar", wander: .5, target: -1, bars: 8 };

function Param({ label, tip, children }: { label: string; tip?: string; children: React.ReactNode }) {
  return <div className="param"><span>{label}{tip && <Info text={tip} />}</span>{children}</div>;
}

function Settings({ mode, set, labels }: { mode: TrackModeState; set: (m: TrackModeState) => void; labels: MapLabels | null }) {
  const only = labels && <Param label="Only from" tip="Limit the sounds this track can use to the groups you choose (the same 96 groups as the map colors). Leave empty to use the whole map.">
    <GroupPicker names={labels.groups} value={mode.groups} onChange={(groups) => set({ ...mode, groups })} /></Param>;
  if (mode.kind === "random") return <div className="vrow">{only}</div>;
  if (mode.kind === "walk") return <div className="vrow">
    <Param label="Step every" tip="How often the sound moves on to a neighbouring one: on every beat, or on every bar.">
      <Segmented small label="Step every" value={mode.step} onChange={(step) => set({ ...mode, step })}
        items={[{ value: "beat", label: "beat" }, { value: "bar", label: "bar" }]} /></Param>
    <Param label="Wander" tip="Low: always the closest neighbour, a slow, smooth drift. High: any nearby sound, bigger and less predictable jumps.">
      <input type="range" min={0} max={1} step={.05} defaultValue={mode.wander} aria-label="Wander"
        onPointerUp={(e) => set({ ...mode, wander: +e.currentTarget.value })} onKeyUp={(e) => set({ ...mode, wander: +e.currentTarget.value })} />
      <span className="val">{mode.wander < .34 ? "low" : mode.wander < .67 ? "medium" : "high"}</span></Param>
    {only}</div>;
  if (mode.kind === "ab") return <AbSettings mode={mode} set={set} labels={labels} only={only} />;
  return null;
}

function AbSettings({ mode, set, labels, only }: { mode: TrackModeState; set: (m: TrackModeState) => void; labels: MapLabels | null; only: React.ReactNode }) {
  const k = usePlayerStore((s) => s.focus), picking = usePlayerStore((s) => s.picking), setPicking = usePlayerStore((s) => s.setPicking);
  const b = mode.target >= 0 && labels ? labels.instruments[labels.instrument[mode.target]!] : "not set";
  return <div className="vrow">
    <Param label="Destination" tip="Click this, then click any sound on the map: the track travels there.">
      <button type="button" className={`pill small${picking === k ? " on" : ""}`} aria-pressed={picking === k}
        onClick={() => setPicking(picking === k ? -1 : k)}>{picking === k ? "Click a sound on the map…" : "Pick B on the map"}</button>
      <span className="val">{b}</span></Param>
    <Param label="Takes" tip="How long the trip from A (the track's sound now) to B lasts, one step per bar through neighbouring sounds.">
      <input type="range" min={2} max={32} step={1} defaultValue={mode.bars} aria-label="Bars the trip takes"
        onPointerUp={(e) => set({ ...mode, bars: +e.currentTarget.value })} onKeyUp={(e) => set({ ...mode, bars: +e.currentTarget.value })}
        onInput={(e) => { const v = e.currentTarget.nextElementSibling; if (v) v.textContent = `${e.currentTarget.value} bars`; }} />
      <span className="val">{mode.bars} bars</span></Param>
    {only}</div>;
}

export function TrackPanel({ k, labels }: { k: number; labels: MapLabels | null }) {
  const mode = usePlayerStore((s) => s.modes[k]) ?? DEFAULT;
  const set = (m: TrackModeState) => playerActions.setMode?.(k, m);
  return (
    <div className="voice">
      <div className="vrow">
        <Segmented small label="How this track picks its sound" items={MODES} value={mode.kind} onChange={(kind) => set({ ...mode, kind })} />
        <p className="vdesc">{DESC[mode.kind]}</p>
        <div className="vact"><button type="button" className="pill small" onClick={() => playerActions.resetTrack?.(k)}>Back to original</button></div>
      </div>
      <Settings mode={mode} set={set} labels={labels} />
    </div>
  );
}
