// The song picker's list (songs/test/index.json) and the chosen song, loaded once and shared by the transport, the
// piano card and (later) the map markers.
import { create } from "zustand";
import { SONGS_BASE } from "../data/base-url";
import { fetchJson } from "../data/fetch";
import { loadSong, type LoadedSong } from "../data/song";

export interface SongEntry { id: string; title: string; artist: string; duration_s: number; song: string }

/** songs/<id>/markers.json (pipeline.songs.placement): where each track's own state sits on the shipped maps. */
export interface TrackMarker { n_states: number; neighbours: number[]; similarity: number[]; positions: Record<string, number[][]> }
export interface SongMarkers { layers: number[]; tracks: Record<string, TrackMarker> }

const DEFAULT_SONG = "earth-wind-fire-september";   // the first song shown; any other song of the list if it is missing

interface SongsState {
  list: SongEntry[];
  id: string | null;
  song: LoadedSong | null;
  /** null until loaded or when the song has none yet. */
  markers: SongMarkers | null;
  error: string | null;
  loadList: () => Promise<void>;
  select: (id: string) => Promise<void>;
}

export const useSongs = create<SongsState>((set, get) => ({
  list: [],
  id: null,
  song: null,
  markers: null,
  error: null,
  async loadList() {
    if (get().list.length) return;
    try {
      const list = ((await fetchJson(`${SONGS_BASE}/index.json`)) as { songs: SongEntry[] }).songs;
      set({ list });
      await get().select((list.find((s) => s.id === DEFAULT_SONG) ?? list[0])?.id ?? "");
    } catch (e) { set({ error: (e as Error).message }); }
  },
  async select(id) {
    const entry = get().list.find((s) => s.id === id);
    if (!entry || id === get().id) return;
    set({ id, song: null, markers: null, error: null });
    try {
      const [song, markers] = await Promise.all([loadSong(`${SONGS_BASE}/${entry.song}`),
        fetchJson(`${SONGS_BASE}/${id}/markers.json`, { retries: 0 }).then((m) => m as SongMarkers, () => null)]);
      if (get().id === id) set({ song, markers });
    } catch (e) { if (get().id === id) set({ error: (e as Error).message }); }
  },
}));

/** URL of a song's original recording: songs/<id>/audio.webm (the contract's audio.<ext>). */
export const originalUrl = (id: string): string => `${SONGS_BASE}/${id}/audio.webm`;
