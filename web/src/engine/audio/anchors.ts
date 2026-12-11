// Anchors of the transport: each maps context time to song time from its context instant on, with the
// loop in force. A loop change while playing adds an anchor in the future (the end of what is already
// scheduled); older anchors keep serving the times before it. The ring is preallocated: no allocation.

export interface Anchor {
  ctx: number;
  song: number;
  looping: boolean;
  loopStart: number;
  loopEnd: number;
}

/** Whether the loop applies to this anchor (a playhead already past loopEnd never wraps). */
export function wraps(a: Anchor): boolean {
  return a.looping && a.song < a.loopEnd;
}

/** Song time at `ctxTime` under anchor `a` (times before the anchor clamp to its song time). */
export function songAt(a: Anchor, ctxTime: number): number {
  const u = a.song + Math.max(0, ctxTime - a.ctx);
  if (!wraps(a) || u < a.loopEnd) return u;
  return a.loopStart + ((u - a.loopEnd) % (a.loopEnd - a.loopStart));
}

function blank(): Anchor {
  return { ctx: 0, song: 0, looping: false, loopStart: 0, loopEnd: 0 };
}

/**
 * Anchors in context-time order. An anchor is kept for a second after the clock passes the next one
 * (the display time trails the clock by the output latency), and a new one needs a scheduler tick in
 * between, so at most ceil(1.15 s / tick) are alive even while a loop handle is dragged. The capacity is
 * that plus 16 spare, sized from `tickMs` (default 25 ms, the engine's default tick): a shorter tick
 * needs a bigger ring, so whoever builds the ring with a non-default scheduler tick must pass it.
 */
export class AnchorRing {
  /** Anchors the ring can hold for scheduler ticks of `tickMs`. */
  static capacityFor(tickMs: number): number {
    if (!(tickMs > 0)) throw new RangeError("tickMs must be > 0");
    return Math.ceil(1150 / tickMs) + 16;
  }

  readonly capacity: number;
  private readonly items: Anchor[];
  private count = 1;

  constructor(tickMs = 25) {
    this.capacity = AnchorRing.capacityFor(tickMs);
    this.items = Array.from({ length: this.capacity }, blank);
  }

  get size(): number {
    return this.count;
  }
  /** The newest anchor: the one the scheduler walks. */
  get last(): Anchor {
    return this.items[this.count - 1]!;
  }

  /** The latest anchor whose context time is at or before `ctxTime` (else the oldest). */
  at(ctxTime: number): Anchor {
    for (let i = this.count - 1; i > 0; i--) {
      if (this.items[i]!.ctx <= ctxTime) return this.items[i]!;
    }
    return this.items[0]!;
  }

  /** Drops anchors no query reaches any more: those followed by one starting at or before `before`. */
  prune(before: number): void {
    let drop = 0;
    while (drop + 1 < this.count && this.items[drop + 1]!.ctx <= before) drop++;
    if (drop === 0) return;
    const items = this.items;
    for (let i = 0; i + drop < this.count; i++) {
      const kept = items[i + drop]!;
      items[i + drop] = items[i]!;
      items[i] = kept;
    }
    this.count -= drop;
  }

  /** Keeps only the newest anchor (play, pause, seek: nothing before it matters any more). */
  collapse(): Anchor {
    const items = this.items;
    const newest = items[this.count - 1]!;
    items[this.count - 1] = items[0]!;
    items[0] = newest;
    this.count = 1;
    return newest;
  }

  /**
   * Starts a new anchor at `ctx`, later than the newest one. At the same instant (two changes between
   * ticks) or with the ring full, the newest anchor is rewritten instead.
   */
  push(ctx: number): Anchor {
    if (ctx > this.last.ctx && this.count < this.capacity) this.count++;
    const a = this.last;
    a.ctx = ctx;
    return a;
  }
}
