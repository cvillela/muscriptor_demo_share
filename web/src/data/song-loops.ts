// A song's looping chunks (song.json `loops`) as time spans, touching chunks merged (chunks 14, 15, 16 -> one span).
export interface Span { start: number; end: number }

export function loopSpans(loops: readonly { start_s: number; end_s: number }[]): Span[] {
  const out: Span[] = [];
  for (const l of [...loops].sort((a, b) => a.start_s - b.start_s)) {
    const last = out[out.length - 1];
    if (last && l.start_s <= last.end + 1e-6) last.end = Math.max(last.end, l.end_s);
    else out.push({ start: l.start_s, end: l.end_s });
  }
  return out;
}
