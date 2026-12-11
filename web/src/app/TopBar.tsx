// The top bar: "MuScriptor by Kyutai"; Color, Map 1 / Map 2, Auto-rotate, Re-center, Sound, How to explore.
import { useMapStore, type ColourMode, type MapName, type RingSize } from "../store/map";
import { Dropdown, type DropdownItem } from "../ui/Dropdown";
import { Segmented } from "../ui/Segmented";
import { InsidePanel } from "../features/explanations/InsidePanel";
import "../features/explanations/explore-help/explorehelp.js";

const LAYERS = [1, 3, 5, 7, 10, 13];

const sw = (bg: string) => <span className="sw" style={{ background: bg }} />;
const COLOURS: DropdownItem<ColourMode>[] = [
  { value: "umap", label: "timbre (UMAP)", sub: "sounds that are alike get alike colors, from three more map dimensions",
    swatch: sw("linear-gradient(90deg,#ff4fd8,#39f2ae,#ffe14f,#4fb2ff)") },
  { value: "family", label: "instrument family", sub: "17 broad families: keyboards, guitars, basses, brass, drum kicks…",
    swatch: sw("linear-gradient(90deg,#e8604c 0 25%,#4cc3e8 0 50%,#e8c84c 0 75%,#8c6cf0 0)") },
  { value: "group", label: "instrument group", sub: "96: MuScriptor’s 35 instrument groups, and each drum piece on its own",
    swatch: sw("repeating-linear-gradient(90deg,#e8604c 0 3px,#4ce88e 0 6px,#4c7de8 0 9px,#e8c84c 0 12px)") },
];
const MAPS: { value: MapName; label: string }[] = [{ value: "primary", label: "Map 1" }, { value: "second", label: "Map 2" }];
const RINGS: { value: RingSize; label: string }[] = [{ value: "big", label: "Big" }, { value: "small", label: "Small" }, { value: "off", label: "Off" }];

export function TopBar() {
  const s = useMapStore();
  return (
    <header className="top">
      <div className="brand"><h1>MuScriptor</h1><span>by Kyutai</span></div>
      <InsidePanel layers={LAYERS} />
      <span className="sp" />
      <Dropdown label="Color points by" lead="Color" items={COLOURS} value={s.colourMode} onChange={s.setColourMode} align="right" />
      <Segmented label="Map" items={MAPS} value={s.mapName} onChange={s.setMapName} />
      <div className="seg-labelled"><span>Rings</span><Segmented label="Track rings on the map" items={RINGS} value={s.rings} onChange={s.setRings} /></div>
      <button type="button" className="pill" aria-pressed={s.autoRotate} onClick={s.toggleAutoRotate}>Auto-rotate</button>
      <button type="button" className="pill" onClick={s.requestRecentre}>Re-center</button>
      <button type="button" className="pill" aria-pressed={s.sound} onClick={s.toggleSound}>{s.sound ? "Hover sample sound: on" : "Hover sample sound: off"}</button>
      <explore-help />
    </header>
  );
}
