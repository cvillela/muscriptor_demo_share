// Everything the page needs from the release folder (maps, labels) and the export (point ids), loaded once and shared by the map
// view and the player.
import { MAPS_BASE, POINT_IDS_URL } from "./base-url";
import { loadLabels, loadManifest, loadMap, type LoadedMap, type MapLabels } from "./release-maps";
import { loadPointIds } from "./sampler-packs";



export interface MapBundle { maps: Record<string, LoadedMap>; labels: MapLabels; pointIds: string[] }

async function load(): Promise<MapBundle> {
  const man = await loadManifest(MAPS_BASE);
  const names = Object.keys(man.maps);
  const [loaded, labels, pointIds] = await Promise.all([Promise.all(names.map((n) => loadMap(MAPS_BASE, man, n))),
    loadLabels(MAPS_BASE, man), loadPointIds(POINT_IDS_URL, man.n)]);
  return { maps: Object.fromEntries(loaded.map((m) => [m.name, m])), labels, pointIds };
}

let shared: Promise<MapBundle> | null = null;
/** The bundle, fetched once per page; a failed load is retried on the next call. */
export function mapBundle(): Promise<MapBundle> {
  shared ??= load().catch((e: unknown) => { shared = null; throw e; });
  return shared;
}
