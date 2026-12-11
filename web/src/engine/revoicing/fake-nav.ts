// Test-only: a scripted navigation client. Walks step through the nodes start, start + 1, ... (mod n,
// skipping nodes outside `allowed`); paths and exact paths come from overridable functions; every call is
// recorded. Imported by *.test.ts only; never by app code.
import { NavError } from "../navigation/errors";
import type { Mask } from "../navigation/mask";
import type { NavResults, PathReply, WalkParams } from "../navigation/protocol";
import type { WalkAssignment } from "./assignments";
import type { FeederClock } from "./freeze";
import type { RevoicingNav } from "./nav";
import type { LoopRange } from "./planner";
import { unitMap } from "./units";
import { WalkFeeder, type FeederOptions } from "./walk-feed";

interface Session {
  node: number;
  started: boolean;
  allowed: Mask | null;
}

export class FakeNav implements RevoicingNav {
  readonly calls: string[] = [];
  readonly sessions = new Map<number, Session>();
  readonly closed: number[] = [];
  exact: (start: number, goal: number, points: number, maxPoints: number) => PathReply | null = () => null;
  plain: (start: number, goal: number) => PathReply | null = (a, b) => reply([a, b], 1);
  trans: (current: number, target: Mask) => PathReply | null = (current, target) =>
    reply([current, target.indexOf(1)], 1);
  /** Walk steps answer after this many microtask hops (0 = next microtask). */
  stepDelay = 0;
  /** Every reply waits for this many `tick()` calls (simulated worker latency); transitions may differ. */
  latency = 0;
  transLatency: number | null = null;
  private readonly waiting: { left: number; resolve: () => void }[] = [];
  private nextSession = 1;

  /** One unit of simulated time: releases the replies whose latency has run out. */
  tick(): void {
    for (let i = this.waiting.length - 1; i >= 0; i--) {
      const w = this.waiting[i]!;
      if (--w.left <= 0) {
        this.waiting.splice(i, 1);
        w.resolve();
      }
    }
  }

  private wait(ticks: number): Promise<void> {
    if (ticks <= 0) return Promise.resolve();
    return new Promise((resolve) => this.waiting.push({ left: ticks, resolve }));
  }

  constructor(readonly n = 100) {}

  async path(start: number, goal: number): Promise<NavResults["path"]> {
    this.calls.push(`path ${start} ${goal}`);
    await this.wait(this.latency);
    return this.plain(start, goal);
  }

  async exactPath(start: number, goal: number, points: number,
    opts: { maxPoints?: number; maxExpansions?: number } = {}): Promise<NavResults["exactPath"]> {
    this.calls.push(`exact ${start} ${goal} ${points} max=${opts.maxPoints} exp=${opts.maxExpansions}`);
    const maxPoints = opts.maxPoints ?? 128;
    if (points > maxPoints) throw new NavError("too-many-points", "too many");
    return this.exact(start, goal, points, maxPoints);
  }

  async transition(current: number, target: Mask): Promise<NavResults["transition"]> {
    this.calls.push(`transition ${current}`);
    await this.wait(this.transLatency ?? this.latency);
    return this.trans(current, target);
  }

  async openWalk(params: WalkParams): Promise<number> {
    const id = this.nextSession++;
    this.calls.push(`open ${id} from ${params.start}`);
    await this.wait(this.latency);
    this.sessions.set(id, { node: params.start, started: false, allowed: params.allowed ?? null });
    return id;
  }

  async walkSteps(session: number, count: number): Promise<NavResults["walkSteps"]> {
    for (let i = 0; i < this.stepDelay; i++) await Promise.resolve();
    await this.wait(this.latency);
    const s = this.sessions.get(session);
    if (s === undefined) throw new NavError("invalid-request", `no walk session ${session}`);
    this.calls.push(`steps ${session} ${count}`);
    const nodes = new Int32Array(count);
    for (let i = 0; i < count; i++) {
      if (s.started) s.node = this.nextAllowed(s);
      s.started = true;
      nodes[i] = s.node;
    }
    return { nodes, kinds: new Uint8Array(count), ended: false };
  }

  async closeWalk(session: number): Promise<null> {
    this.closed.push(session);
    this.sessions.delete(session);
    return null;
  }

  private nextAllowed(s: Session): number {
    let v = s.node;
    for (let k = 0; k < this.n; k++) {
      v = (v + 1) % this.n;
      if (s.allowed === null || s.allowed[v] !== 0) return v;
    }
    return s.node;
  }
}

export function reply(path: number[], cost: number, capped = false): PathReply {
  return { path: Int32Array.from(path), cost, capped };
}

/** Lets pending promise chains settle. */
export async function settle(hops = 20): Promise<void> {
  for (let i = 0; i < hops; i++) await Promise.resolve();
}

export const units = unitMap({ kind: "seconds", seconds: 1 });
export const nodes = (w: WalkAssignment) => [...w.buffer.nodes.subarray(0, w.buffer.length)];

export class TestClock implements FeederClock {
  t = 0;
  loop: LoopRange | null = null;
  songTime(): number {
    return this.t;
  }
}

export async function walkFrom(start: number, startUnit = 0, options: FeederOptions = { batch: 4 }) {
  const nav = new FakeNav(100);
  const feeder = new WalkFeeder(nav, { batch: 4, ...options });
  const walk = await feeder.open({ start }, units, startUnit);
  return { nav, feeder, walk };
}
