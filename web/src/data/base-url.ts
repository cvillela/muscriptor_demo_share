// Every place the page reads data from, in one module. The layout under the base mirrors the export folder
// ($MUSCRIPTOR_DATA/export, uploaded to the R2 bucket as is), so switching from the local disk to R2 changes no code:
// - local dev: `npm run dev` serves $MUSCRIPTOR_DATA under /data (web/dev/data-server.ts);
// - deployed: the Worker serves the same paths under /data from its R2 binding (private bucket, no keys in the page).
// Set VITE_DATA_BASE at build time only if the data ever lives at another URL.
export const DATA_BASE: string = import.meta.env.VITE_DATA_BASE ?? "/data";
/** The export (what is uploaded to the R2 bucket): $MUSCRIPTOR_DATA/export locally; the bucket root when deployed
 *  (build with VITE_EXPORT_BASE=/data, the Worker serving the bucket there). */
export const EXPORT_BASE: string = import.meta.env.VITE_EXPORT_BASE ?? `${DATA_BASE}/export`;
/** Playback sample packs, under anonymous point ids: packs/<point_id>.bin + .json. */
export const PACKS_BASE = `${EXPORT_BASE}/packs`;
/** Point ids in release row order (first 16 hex of sha256(sound_id)); never the internal sound ids. */
export const POINT_IDS_URL = `${EXPORT_BASE}/points/point_id.json`;
/** The shipped maps: manifest.json, labels.json, <map>/{positions.f32, colours.f32, look.json}. */
export const MAPS_BASE = `${EXPORT_BASE}/maps`;
/** The navigation graph over the shipped sounds (Walk, A to B): graph.json + CSR files. */
export const NAV_GRAPH_URL = `${EXPORT_BASE}/nav/graph/graph.json`;
/** Songs: index.json, then <id>/song.json, original.webm, markers.json: the demo songs (Free Music Archive and one
 *  archive.org release). */
export const SONGS_BASE = `${EXPORT_BASE}/songs`;
