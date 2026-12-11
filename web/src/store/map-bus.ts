// Per-frame and imperative links between the map view and Inside MuScriptor, kept out of React (nothing per frame
// goes through React). The map view publishes morph frames and the shown layer; the diagram asks for a layer.
type MorphListener = (from: number, to: number, t: number) => void;
type LayerListener = (layer: number) => void;

const morph = new Set<MorphListener>();
const layer = new Set<LayerListener>();
let requester: LayerListener | null = null;
let current: number | null = null;

export const mapBus = {
  /** Map view: every frame of a layer morph. */
  morph(from: number, to: number, t: number): void { morph.forEach((f) => f(from, to, t)); },
  /** Map view: the layer now shown. */
  layer(l: number): void { current = l; layer.forEach((f) => f(l)); },
  get currentLayer(): number | null { return current; },
  onMorph(f: MorphListener): () => void { morph.add(f); return () => morph.delete(f); },
  onLayer(f: LayerListener): () => void { layer.add(f); return () => layer.delete(f); },
  /** Map view: who handles layer requests. */
  handleRequests(f: LayerListener | null): void { requester = f; },
  /** Diagram: ask the map to morph to a layer. */
  requestLayer(l: number): void { requester?.(l); },
};
