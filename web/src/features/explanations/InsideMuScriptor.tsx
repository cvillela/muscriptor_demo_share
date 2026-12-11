// Inside MuScriptor: the <model-flow> diagram, always open in the bottom row. It follows the map's layer and its
// morphs (map bus, outside React) and asks the map for a layer when a tap is clicked. Scaled as a whole to ~47% of the
// window width (600-1120 px), so its proportions never change.
import { useEffect, useRef } from "react";
import { mapBus } from "../../store/map-bus";
import "./model-flow/modelflow.js";

interface FlowElement extends HTMLElement { setLayer(l: number): void; morph(from: number, to: number, t: number): void }

const NATIVE_WIDTH = 1080;
export const flowWidth = (windowWidth: number): number => Math.min(Math.max(600, windowWidth * .47), 1120);

export function InsideMuScriptor({ layers }: { layers: number[] }) {
  const ref = useRef<FlowElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const sheet = new CSSStyleSheet();
    const size = () => {  // the diagram is scaled as a whole; its pop-ups are not (they open at their own size)
      const z = flowWidth(innerWidth) / NATIVE_WIDTH;
      el.style.zoom = String(z);
      sheet.replaceSync(`dialog { zoom: ${1 / z}; }`);
      if (el.shadowRoot && !el.shadowRoot.adoptedStyleSheets.includes(sheet)) el.shadowRoot.adoptedStyleSheets = [...el.shadowRoot.adoptedStyleSheets, sheet];
    };
    const pick = (e: Event) => mapBus.requestLayer((e as CustomEvent<{ layer: number }>).detail.layer);
    size(); addEventListener("resize", size);
    el.addEventListener("layerpick", pick);
    const offMorph = mapBus.onMorph((a, b, t) => el.morph(a, b, t));
    const offLayer = mapBus.onLayer((l) => el.setLayer(l));
    if (mapBus.currentLayer !== null) el.setLayer(mapBus.currentLayer);
    return () => { removeEventListener("resize", size); el.removeEventListener("layerpick", pick); offMorph(); offLayer(); };
  }, []);
  return <model-flow ref={ref} layers={layers.join(",")} active={String(layers[layers.length - 1] ?? 13)} />;
}
