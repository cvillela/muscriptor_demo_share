// "Inside MuScriptor" next to the title: a card that expands into the full diagram under the title,
// with simple layer buttons and an Auto mode below it. Auto walks the layers 1 -> 13 -> 1, moving on each time the map
// has arrived (as <model-flow>'s own auto tour does), until stopped.
import { useEffect, useRef, useState } from "react";
import { mapBus } from "../../store/map-bus";
import { Chevron } from "../../ui/Chevron";
import { InsideMuScriptor } from "./InsideMuScriptor";

const PAUSE_MS = 350;

function useLayer(): number | null {
  const [layer, setLayer] = useState<number | null>(mapBus.currentLayer);
  useEffect(() => mapBus.onLayer(setLayer), []);
  return layer;
}

function useAutoTour(layers: number[], on: boolean): void {
  const dir = useRef(1);
  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const next = (now: number | null) => {
      const k = layers.indexOf(now ?? layers[0]!);
      if (k + dir.current < 0 || k + dir.current >= layers.length) dir.current = -dir.current;
      timer = setTimeout(() => mapBus.requestLayer(layers[k + dir.current]!), PAUSE_MS);
    };
    const off = mapBus.onLayer(next);
    next(mapBus.currentLayer);
    return () => { off(); clearTimeout(timer); };
  }, [layers, on]);
}

export function InsidePanel({ layers }: { layers: number[] }) {
  const [open, setOpen] = useState(false), [auto, setAuto] = useState(false);
  const layer = useLayer();
  useAutoTour(layers, auto);
  return (
    <div className="inside">
      <button type="button" className="inside-card" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span><b>Inside MuScriptor</b><small>{layer === null ? "the model's layers" : `the map shows what layer ${layer} holds`}</small></span><Chevron />
      </button>
      <div className="inside-layers" role="group" aria-label="Layer shown on the map">
        <span>Layer</span>
        {layers.map((l) => (
          <button key={l} type="button" className={l === layer ? "on" : ""} aria-pressed={l === layer} onClick={() => { setAuto(false); mapBus.requestLayer(l); }}>{l}</button>))}
        <button type="button" className={`auto${auto ? " on" : ""}`} aria-pressed={auto} onClick={() => setAuto(!auto)}>Auto</button>
      </div>
      {open && <div className="inside-full"><InsideMuScriptor layers={layers} /></div>}
    </div>
  );
}
