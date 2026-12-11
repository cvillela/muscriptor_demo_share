// One ring per track on the map, in the track's lane colour, following the camera, the layer morph and the drift
// (positions written after each drawn frame, outside React). A ring sits where MuScriptor's own state for the track
// points to (songs/<id>/markers.json); songs without markers show it on the track's starting sound; a track
// the visitor re-voiced shows it on the chosen sound; a track in Random, Walk or A to B shows it on the sound playing
// now, gliding there in GLIDE_MS. Click a ring to hear the track's sound, drag it to re-voice.
import { useEffect, useRef } from "react";
import type { MapLabels } from "../../data/release-maps";
import type { MapController } from "../../engine/map/controller";
import { useMapStore } from "../../store/map";
import { playerActions, usePlayerStore } from "../../store/player";
import { useSongs } from "../../store/songs";
import { trackColour, trackName } from "../../ui/track-style";
import { attachDrag } from "./ring-drag";

const LABEL_MIN_DRUM_NOTES = 20;
const GLIDE_MS = 250;

interface Ring {
  node: HTMLElement; k: number; point: number; perLayer: number[][] | undefined;
  /** Follows the playing sound (Random, Walk, A to B): the sound shown, and the glide from the previous one. */
  live: boolean; cur: number; from: number[] | null; t0: number;
}

/** Where a live ring is now: the playing sound, gliding from the previous one. */
function liveXYZ(r: Ring, ctl: MapController): number[] | null {
  const p = playerActions.currentPoint?.(r.k) ?? -1;
  if (p >= 0 && p !== r.cur) { r.from = r.cur >= 0 ? [...ctl.engine.pointAt(r.cur).p] : null; r.cur = p; r.t0 = performance.now(); }
  if (r.cur < 0) return null;
  const to = ctl.engine.pointAt(r.cur).p, u = Math.min(1, (performance.now() - r.t0) / GLIDE_MS);
  if (!r.from || u >= 1) return to;
  const e = u * u * (3 - 2 * u);
  return [0, 1, 2].map((j) => r.from![j]! + (to[j]! - r.from![j]!) * e);
}

function makeRing(host: HTMLElement, k: number, name: string, labelled: boolean): HTMLElement {
  const node = document.createElement("div");
  node.className = usePlayerStore.getState().focus === k ? "ring focus" : "ring";   // keep the highlight when rings are rebuilt
  node.dataset.k = String(k);
  node.style.setProperty("--c", trackColour(k));
  node.innerHTML = labelled ? `<b>${name}</b>` : "<b hidden></b>";
  node.title = `${name}: click to hear its sound, drag onto another sound to change it`;
  host.appendChild(node);
  return node;
}

export function TrackRings({ ctl, labels }: { ctl: MapController | null; labels: MapLabels | null }) {
  const host = useRef<HTMLDivElement>(null);
  const song = useSongs((s) => s.song), markers = useSongs((s) => s.markers);
  const voices = usePlayerStore((s) => s.voices), moved = usePlayerStore((s) => s.moved), modes = usePlayerStore((s) => s.modes);

  useEffect(() => {
    const el = host.current;
    if (!ctl || !el || !song) return;
    const rings: Ring[] = song.tracks.flatMap((t, k) => {
      const point = voices[k] ?? -1, marker = markers?.tracks[t.id];
      if (!marker && point < 0) return [];
      const name = trackName(t), node = makeRing(el, k, name, !t.is_drum || t.n_notes >= LABEL_MIN_DRUM_NOTES);
      const label = node.querySelector("b")!;
      attachDrag(node, ctl, {
        click: () => {
          const now = playerActions.currentPoint?.(k) ?? -1;
          playerActions.preview?.(now >= 0 ? now : point); usePlayerStore.getState().setFocus(k);
          node.classList.remove("playing"); void node.offsetWidth; node.classList.add("playing");
        },
        hover: (i) => { label.hidden = false; label.textContent = i < 0 || !labels ? name : `${name} → ${labels.instruments[labels.instrument[i]!]}`; },
        drop: (i) => playerActions.setVoice?.(k, i),
      });
      const live = (modes[k]?.kind ?? "fixed") !== "fixed";
      return [{ node, k, point, perLayer: moved[k] || live ? undefined : marker?.positions[ctl.mapName], live, cur: -1, from: null, t0: 0 }];
    });
    const xyz: [number, number, number] = [0, 0, 0];
    const place = () => {
      for (const r of rings) {
        if (r.node.classList.contains("dragging")) continue;
        const lx = r.live ? liveXYZ(r, ctl) : null;
        const p = lx ? ctl.engine.projectXYZ(lx) : r.perLayer ? ctl.engine.projectXYZ(ctl.overlayAt(r.perLayer, xyz)) : ctl.engine.project(r.point);
        r.node.style.display = p ? "" : "none";
        if (p) r.node.style.transform = `translate(${p[0]}px, ${p[1]}px)`;
      }
    };
    place();
    ctl.engine.onRender.add(place);
    return () => { ctl.engine.onRender.delete(place); rings.forEach((r) => r.node.remove()); };
  }, [ctl, song, markers, voices, moved, modes, labels]);

  const focus = usePlayerStore((s) => s.focus);
  useEffect(() => {   // highlight the ring of the track being worked on
    host.current?.querySelectorAll<HTMLElement>(".ring").forEach((n) => n.classList.toggle("focus", n.dataset.k === String(focus)));
  }, [focus, song, voices, moved, markers, modes, labels, ctl]);
  const size = useMapStore((s) => s.rings);
  return <div ref={host} className={`rings ${size}${focus >= 0 ? " has-focus" : ""}`} aria-hidden="true" />;
}
