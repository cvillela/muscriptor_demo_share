// Keeps walk buffers filled from the navigation engine's walk sessions. New nodes (walk steps, transition paths) go
// through a queue and are written only outside the frozen window (freeze.ts): units from the playhead to
// `lead` seconds ahead keep the nodes that were planned for them. A buffer that ends inside or before the
// window is first padded with its last node (what pointAt was already holding), so late content always
// lands after the window, never behind the playhead.
// Under a loop, a cut rewrites the loop's units in playback order (a "cycle"), each one once the playhead
// has left it, so a preset change is heard on the next pass. walkUnderLoop "repeat" (default) leaves the
// loop's nodes alone otherwise; "continue" keeps rewriting them every pass, so the walk keeps wandering.
// A generation counter per walk drops replies that a newer cut made stale; a failed session holds.
import { type WalkAssignment, WalkBuffer } from "./assignments";
import { type FeederClock, FREEZE_LEAD_SECONDS, FreezeWindow } from "./freeze";
import type { RevoicingNav } from "./nav";
import type { UnitMap } from "./units";
import type { WalkParams } from "../navigation/protocol";

/** Steps asked for at least, per request. */
export const WALK_BATCH_DEFAULT = 32;

export type WalkUnderLoop = "repeat" | "continue";

export interface FeederOptions {
  /** The playhead and loop; without it nothing is frozen (tests, offline use). */
  readonly clock?: FeederClock | null;
  readonly lead?: number;
  readonly batch?: number;
  readonly walkUnderLoop?: WalkUnderLoop;
}

export type WalkTuning = Omit<WalkParams, "start">;

interface Cycle {
  readonly first: number;
  readonly last: number;
  next: number;
  left: number;
}

interface FeedState {
  generation: number;
  /** No requests while a cut swaps sessions, or after the walk ended or failed. */
  held: boolean;
  /** Drop the next delivered node (a resumed session repeats the node it starts from). */
  skipFirst: boolean;
  inFlight: Promise<void> | null;
  error: unknown;
  params: WalkTuning;
  queue: number[];
  /** The node the next content continues from (a new session starts here). */
  tail: number;
  cycle: Cycle | null;
}

const DONE: Promise<void> = Promise.resolve();

export class WalkFeeder {
  private readonly state = new Map<WalkAssignment, FeedState>();
  private readonly fz = new FreezeWindow();
  private readonly clock: FeederClock | null;
  private readonly lead: number;
  private readonly batch: number;
  private readonly underLoop: WalkUnderLoop;

  constructor(private readonly nav: RevoicingNav, options: FeederOptions = {}) {
    this.clock = options.clock ?? null;
    this.lead = options.lead ?? FREEZE_LEAD_SECONDS;
    this.batch = options.batch ?? WALK_BATCH_DEFAULT;
    this.underLoop = options.walkUnderLoop ?? "repeat";
  }

  /** Opens a session from `params.start`; its first node plays at `startUnit`. */
  async open(params: WalkParams, units: UnitMap, startUnit: number): Promise<WalkAssignment> {
    const sessionId = await this.nav.openWalk(params);
    const walk: WalkAssignment = {
      kind: "walk", sessionId, units, startUnit, startNode: params.start, buffer: new WalkBuffer(),
    };
    const { start, ...tuning } = params;
    this.state.set(walk, {
      generation: 0, held: false, skipFirst: false, inFlight: null, error: null, params: tuning, queue: [],
      tail: start, cycle: null,
    });
    return walk;
  }

  /** Writes what may be written now and resolves once the buffer covers `untilUnit` (or can't grow). */
  ensure(walk: WalkAssignment, untilUnit: number): Promise<void> {
    const st = this.state.get(walk);
    if (st === undefined) return DONE;
    this.drain(walk, st);
    if (this.underLoop === "continue" && !st.held && st.cycle === null && this.fz.inLoop) {
      void this.resume(walk, this.cut(walk).generation); // a fresh cycle that keeps rewriting the loop
    }
    if (st.held || walk.buffer.ended || this.wanted(walk, st, untilUnit) <= 0) return st.inFlight ?? DONE;
    if (st.inFlight !== null) return st.inFlight.then(() => this.ensure(walk, untilUnit));
    const run = this.fill(walk, st, untilUnit).finally(() => {
      if (st.inFlight === run) st.inFlight = null;
    });
    st.inFlight = run;
    return run;
  }

  error(walk: WalkAssignment): unknown {
    return this.state.get(walk)?.error ?? null;
  }
  generation(walk: WalkAssignment): number {
    return this.state.get(walk)?.generation ?? -1;
  }
  /** The walk parameters in force (the mask a transition falls back to). */
  params(walk: WalkAssignment): WalkTuning | undefined {
    return this.state.get(walk)?.params;
  }

  /**
   * Cuts the walk after its frozen window and holds: closes the session, drops queued and in-flight
   * content, and returns the node at the cut (where new content continues from) and the new generation.
   */
  cut(walk: WalkAssignment): { node: number; generation: number } {
    const st = this.require(walk);
    const b = walk.buffer;
    const fz = this.fz.update(walk.units, this.clock, this.lead);
    b.holdUntil(1, walk.startNode);
    let c: number;
    if (fz.inLoop && fz.loopLast >= walk.startUnit) {
      const first = Math.max(fz.loopFirst, walk.startUnit);
      const last = fz.loopLast;
      this.padTo(walk, last);
      b.truncate(last - walk.startUnit + 1);
      c = fz.lastPlayback >= first && fz.lastPlayback <= last ? fz.lastPlayback : last;
      const left = this.underLoop === "continue" ? Infinity : last - first + 1;
      st.cycle = { first, last, next: c === last ? first : c + 1, left };
    } else {
      c = fz.lastLinear === -Infinity ? walk.startUnit + b.length - 1 : Math.max(fz.lastLinear, walk.startUnit);
      this.padTo(walk, c);
      b.truncate(c - walk.startUnit + 1);
      st.cycle = null;
    }
    b.ended = false;
    Object.assign(st, { held: true, inFlight: null, skipFirst: false, queue: [] });
    st.generation++;
    st.tail = b.nodes[c - walk.startUnit] as number;
    void this.nav.closeWalk(walk.sessionId).catch(() => undefined);
    return { node: st.tail, generation: st.generation };
  }

  /** Queues nodes (e.g. a transition path) after a cut, if `generation` is still current. */
  push(walk: WalkAssignment, generation: number, nodes: ArrayLike<number>, from = 0): boolean {
    const st = this.require(walk);
    if (st.generation !== generation) return false;
    for (let i = from; i < nodes.length; i++) st.queue.push(nodes[i] as number);
    if (st.queue.length > 0) st.tail = st.queue[st.queue.length - 1]!;
    this.drain(walk, st);
    return true;
  }

  /** Marks a held walk as ended: once its queue is written it holds its last node. */
  end(walk: WalkAssignment, generation: number): void {
    const st = this.require(walk);
    if (st.generation === generation) walk.buffer.ended = true;
  }

  /** Opens a new session from the tail with `params` (default: the current ones) and resumes feeding. */
  async resume(walk: WalkAssignment, generation: number, params?: WalkTuning): Promise<boolean> {
    const st = this.require(walk);
    const tuning = params ?? st.params;
    let session: number;
    try {
      session = await this.nav.openWalk({ ...tuning, start: st.tail });
    } catch (err) {
      if (st.generation === generation) this.fail(walk, st, err);
      return false;
    }
    if (st.generation !== generation || this.state.get(walk) !== st) {
      void this.nav.closeWalk(session).catch(() => undefined);
      return false;
    }
    // A new session starts with empty tabu memory: the walk may revisit nodes from before the cut.
    Object.assign(st, { params: tuning, held: false, skipFirst: true });
    walk.sessionId = session;
    return true;
  }

  close(walk: WalkAssignment): void {
    const st = this.state.get(walk);
    if (st === undefined) return;
    st.generation++;
    this.state.delete(walk);
    void this.nav.closeWalk(walk.sessionId).catch(() => undefined);
  }

  private wanted(walk: WalkAssignment, st: FeedState, untilUnit: number): number {
    if (st.cycle !== null) return Math.min(st.cycle.left, this.batch) - st.queue.length;
    return untilUnit - walk.startUnit + 1 - walk.buffer.length - st.queue.length;
  }

  private async fill(walk: WalkAssignment, st: FeedState, untilUnit: number): Promise<void> {
    const generation = st.generation;
    while (!st.held && !walk.buffer.ended && this.wanted(walk, st, untilUnit) > 0) {
      const count = Math.max(this.batch, this.wanted(walk, st, untilUnit) + (st.skipFirst ? 1 : 0));
      let reply;
      try {
        reply = await this.nav.walkSteps(walk.sessionId, count);
      } catch (err) {
        if (st.generation === generation) this.fail(walk, st, err);
        return;
      }
      if (st.generation !== generation) return;
      const from = st.skipFirst ? 1 : 0;
      st.skipFirst = false;
      this.push(walk, generation, reply.nodes, from);
      if (reply.ended || reply.nodes.length === 0) walk.buffer.ended = true;
    }
  }

  /** Writes queued nodes where allowed: cycle units outside the window, or appended after it. */
  private drain(walk: WalkAssignment, st: FeedState): void {
    const fz = this.fz.update(walk.units, this.clock, this.lead);
    if (st.cycle !== null && st.cycle.left === Infinity && !fz.inLoop) st.cycle = null;
    let head = 0;
    while (head < st.queue.length && st.cycle !== null) {
      const cy = st.cycle;
      if (fz.has(cy.next)) break;
      walk.buffer.nodes[cy.next - walk.startUnit] = st.queue[head++]!;
      cy.next = cy.next === cy.last ? cy.first : cy.next + 1;
      if (--cy.left === 0) st.cycle = null;
    }
    if (head < st.queue.length && st.cycle === null) {
      this.padTo(walk, fz.lastLinear);
      walk.buffer.append(st.queue, head);
      head = st.queue.length;
    }
    if (head > 0) st.queue.splice(0, head);
  }

  /** Pads the buffer with its last node so that it covers `unit`. */
  private padTo(walk: WalkAssignment, unit: number): void {
    walk.buffer.holdUntil(unit - walk.startUnit + 1, walk.startNode);
  }

  private fail(walk: WalkAssignment, st: FeedState, err: unknown): void {
    st.error = err;
    st.held = true;
    walk.buffer.ended = true;
  }

  private require(walk: WalkAssignment): FeedState {
    const st = this.state.get(walk);
    if (st === undefined) throw new Error("walk is not fed by this feeder (closed or foreign)");
    return st;
  }
}
