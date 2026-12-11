// How a transcribed track is named and coloured in the piano card.
import type { Track } from "../data/types/song";

const GM_DRUMS: Record<number, string> = {
  35: "Kick 2", 36: "Kick", 37: "Side stick", 38: "Snare", 39: "Hand clap", 40: "Electric snare", 41: "Low floor tom",
  42: "Closed hi-hat", 43: "High floor tom", 44: "Pedal hi-hat", 45: "Low tom", 46: "Open hi-hat", 47: "Low-mid tom",
  48: "High-mid tom", 49: "Crash cymbal", 50: "High tom", 51: "Ride cymbal", 52: "Chinese cymbal", 53: "Ride bell",
  54: "Tambourine", 55: "Splash cymbal", 56: "Cowbell", 57: "Crash cymbal 2", 58: "Vibraslap", 59: "Ride cymbal 2",
  60: "High bongo", 61: "Low bongo", 62: "Mute high conga", 63: "Open high conga", 64: "Low conga", 65: "High timbale",
  66: "Low timbale", 67: "High agogo", 68: "Low agogo", 69: "Cabasa", 70: "Maracas", 71: "Short whistle", 72: "Long whistle",
  73: "Short guiro", 74: "Long guiro", 75: "Claves", 76: "High wood block", 77: "Low wood block", 78: "Mute cuica",
  79: "Open cuica", 80: "Mute triangle", 81: "Open triangle",
};

/** "clean_electric_guitar" -> "Clean electric guitar"; drums by their GM piece. */
export function trackName(t: Track): string {
  if (t.is_drum) return GM_DRUMS[t.drum_note ?? -1] ?? `Drum ${t.drum_note}`;
  const s = t.group_name.replace(/_/g, " ").replace(/\bprogram (\d+)/, "program $1");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** Lane colours per track. */
const PALETTE = ["#e879c9", "#7be36a", "#f2a64a", "#4fb2ff", "#c08cff", "#39f2ae", "#ff6b6b", "#ffe14f", "#5ee0e0", "#ff9ad5"];
export const trackColour = (k: number): string => PALETTE[k % PALETTE.length]!;

/** Melodic tracks first (busiest first), then drum pieces (busiest first). Returns indices into `tracks`. */
export function trackOrder(tracks: readonly Track[]): number[] {
  const idx = tracks.map((_, i) => i);
  return idx.sort((a, b) => Number(tracks[a]!.is_drum) - Number(tracks[b]!.is_drum) || tracks[b]!.n_notes - tracks[a]!.n_notes);
}
