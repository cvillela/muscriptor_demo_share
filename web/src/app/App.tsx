// The demo page: the instrument map full-bleed, the top bar (Inside MuScriptor next
// to the title), and the piano-roll card across the bottom. The bottom row's height is passed to the map so it centres itself in the space above.
import { useEffect, useRef, useState } from "react";
import { MapView } from "../features/instrument-map/MapView";
import { PianoCard } from "../features/piano-roll/PianoCard";
import { Transport } from "../features/player/Transport";
import { useSongs } from "../store/songs";
import { TopBar } from "./TopBar";

export function App() {
  const bottom = useRef<HTMLDivElement>(null);
  const [inset, setInset] = useState(0);
  useEffect(() => { void useSongs.getState().loadList(); }, []);
  useEffect(() => {
    const ro = new ResizeObserver(() => setInset(bottom.current?.getBoundingClientRect().height ?? 0));
    if (bottom.current) ro.observe(bottom.current);
    return () => ro.disconnect();
  }, []);
  return (
    <>
      <MapView bottomInset={inset} />
      <TopBar />
      <div className="bottom" ref={bottom}>
        <PianoCard transport={<Transport />} />
      </div>
    </>
  );
}
