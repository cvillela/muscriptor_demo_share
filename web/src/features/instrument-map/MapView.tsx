// The instrument map, full-bleed behind the page: the two shipped maps through MapController, driven by the top bar
// (store) and by Inside MuScriptor (map bus). Hover shows the instrument and its group and plays its sound.
import { useCallback, useEffect, useRef, useState } from "react";
import { MapController } from "../../engine/map/controller";
import { mapBus } from "../../store/map-bus";
import { useMapStore } from "../../store/map";
import { HoverSound } from "./hover-sound";
import { mapBundle, type MapBundle } from "../../data/map-bundle";
import { TrackRings } from "./TrackRings";
import { usePickTarget } from "./usePickTarget";
import { useHover } from "./useHover";

const ZOOM = .72;  // camera distance after fitting the view

function frame(c: MapController): void {
  c.engine.fitView();
  c.engine.controls.r *= ZOOM; c.engine.controls.update(); c.engine.dirty = true;
}

export function MapView({ bottomInset }: { bottomInset: number }) {
  const host = useRef<HTMLDivElement>(null);
  const [ctl, setCtl] = useState<MapController | null>(null);
  const [data, setData] = useState<MapBundle | null>(null);
  const [error, setError] = useState<string | null>(null);
  const audio = useRef<HoverSound | null>(null);
  const s = useMapStore();

  useEffect(() => {
    let live = true;
    mapBundle().then((d) => { if (live) setData(d); }, (e: Error) => { if (live) setError(e.message); });
    return () => { live = false; };
  }, []);

  useEffect(() => {
    if (!data || !host.current) return;
    const c = new MapController(host.current, data.maps, useMapStore.getState().mapName, data.labels,
      { onMorph: (a, b, t) => mapBus.morph(a, b, t), onLayer: (l) => mapBus.layer(l) });
    c.engine.onError = setError;
    mapBus.handleRequests((l) => c.showLayer(l));
    mapBus.layer(c.layer);
    frame(c); setCtl(c);
    if (import.meta.env.DEV) Object.assign((window as unknown as { __muscriptor?: object }).__muscriptor ?? {}, { ctl: c });   // dev console only
    return () => { mapBus.handleRequests(null); c.dispose(); setCtl(null); };
  }, [data]);

  useEffect(() => { ctl?.setMap(s.mapName); if (ctl) frame(ctl); }, [ctl, s.mapName]);
  useEffect(() => { ctl?.setColourMode(s.colourMode); }, [ctl, s.colourMode]);
  useEffect(() => { ctl?.engine.setAutoRotate(s.autoRotate); }, [ctl, s.autoRotate]);
  useEffect(() => { if (ctl && s.recentre) frame(ctl); }, [ctl, s.recentre]);
  useEffect(() => { if (data) audio.current ??= new HoverSound(data); void audio.current?.enable(s.sound); }, [s.sound, data]);
  useEffect(() => { ctl?.engine.setCentreOffset(0, -bottomInset * .45); }, [ctl, bottomInset]);

  const onPoint = useCallback((i: number) => { void audio.current?.play(i); }, []);
  const tip = useHover(ctl, data, onPoint);
  usePickTarget(ctl);
  return (
    <>
      <div ref={host} className="map" aria-label="Instrument map: 18,703 instrument sounds placed by MuScriptor's hidden states" role="img" />
      <TrackRings ctl={ctl} labels={data?.labels ?? null} />
      {!ctl && <p className="map-status">{error ? `The map could not load: ${error}` : "Loading the map…"}</p>}
      {tip && <div className="map-tip" style={{ left: tip.x + 14, top: tip.y + 14 }}><b>{tip.instrument}</b><span>{tip.group}</span></div>}
    </>
  );
}
