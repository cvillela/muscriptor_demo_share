// What the visitor has chosen for the map (top bar), shared by the top bar, the map view and the explainers.
import { create } from "zustand";

export type ColourMode = "umap" | "family" | "group";
export type MapName = "primary" | "second";
export type RingSize = "big" | "small" | "off";

interface MapState {
  colourMode: ColourMode;
  mapName: MapName;
  autoRotate: boolean;
  sound: boolean;
  /** The track rings on the map: full size, small (to enjoy the map), or hidden. */
  rings: RingSize;
  setRings: (r: RingSize) => void;
  /** Bumped by the Re-center button; the map view fits its view when it changes. */
  recentre: number;
  setColourMode: (m: ColourMode) => void;
  setMapName: (m: MapName) => void;
  toggleAutoRotate: () => void;
  toggleSound: () => void;
  requestRecentre: () => void;
}

export const useMapStore = create<MapState>((set) => ({
  colourMode: "umap",
  mapName: "primary",
  autoRotate: false,
  sound: false,
  rings: "big",
  setRings: (rings) => set({ rings }),
  recentre: 0,
  setColourMode: (colourMode) => set({ colourMode }),
  setMapName: (mapName) => set({ mapName }),
  toggleAutoRotate: () => set((s) => ({ autoRotate: !s.autoRotate })),
  toggleSound: () => set((s) => ({ sound: !s.sound })),
  requestRecentre: () => set((s) => ({ recentre: s.recentre + 1 })),
}));
