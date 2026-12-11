// Assignments: which point plays a channel's notes at each moment of the song. `pointAt` is pure,
// allocation-free and O(1); the unit index comes from the assignment's own UnitMap (units.ts).
//   static      one point for the whole song (a dragged marker);
//   path        one node per unit from startUnit on; the first node before it, the last after the end;
//   walk        nodes appended as the navigation worker delivers them; when the buffer runs dry, the
//               last node holds (and the start node before the first delivery);
//   randomNote  each note picks a member of a seeded pool by hashing (seed, channel, noteIndex), so a
//               seek or a replay gives every note the same timbre.
import type { Mask } from "../navigation/mask";
import { Mulberry32 } from "../navigation/rng";
import type { UnitMap } from "./units";

export interface StaticAssignment {
  readonly kind: "static";
  readonly point: number;
}

export interface PathAssignment {
  readonly kind: "path";
  readonly nodes: Int32Array;
  readonly units: UnitMap;
  readonly startUnit: number;
}

/** A growable node buffer, one node per unit. Mutated only by the walk feeder (walk-feed.ts). */
export class WalkBuffer {
  nodes: Int32Array;
  length = 0;
  /** The session ended (stuck): no more nodes will come. */
  ended = false;

  constructor(capacity = 64) {
    this.nodes = new Int32Array(Math.max(1, capacity));
  }

  /** Appends `src[from..count)`, growing by doubling. */
  append(src: ArrayLike<number>, from = 0, count = src.length): void {
    this.reserve(this.length + Math.max(0, count - from));
    for (let i = from; i < count; i++) this.nodes[this.length++] = src[i] as number;
  }

  /** Appends `node` `count` times (holding it over those units). */
  fill(node: number, count: number): void {
    this.reserve(this.length + Math.max(0, count));
    for (let i = 0; i < count; i++) this.nodes[this.length++] = node;
  }

  /** Holds the last node (or `empty` when there is none) until the buffer is `length` long. */
  holdUntil(length: number, empty: number): void {
    const need = length - this.length;
    if (need > 0) this.fill(this.length === 0 ? empty : (this.nodes[this.length - 1] as number), need);
  }

  private reserve(need: number): void {
    if (need <= this.nodes.length) return;
    const grown = new Int32Array(Math.max(need, this.nodes.length * 2));
    grown.set(this.nodes.subarray(0, this.length));
    this.nodes = grown;
  }

  truncate(length: number): void {
    this.length = Math.max(0, Math.min(this.length, length));
  }
}

export interface WalkAssignment {
  readonly kind: "walk";
  /** The navigation session feeding the buffer (replaced by a transition). */
  sessionId: number;
  readonly units: UnitMap;
  readonly startUnit: number;
  /** Played until the first node arrives. */
  readonly startNode: number;
  readonly buffer: WalkBuffer;
}

export interface RandomNoteAssignment {
  readonly kind: "randomNote";
  readonly mask: Mask;
  readonly seed: number;
  readonly poolSize: number;
  /** The members drawn once from the mask (randomPool); every note plays one of them. */
  readonly pool: Int32Array;
}

export type Assignment = StaticAssignment | PathAssignment | WalkAssignment | RandomNoteAssignment;

/**
 * Default random-note pool size (how many different sounds a track can pick from); tune it by
 * ear. The pool is not preloaded as a whole: the planner fetches the (point, pitch) pairs that the
 * deterministic picks will play within its horizon, like any other assignment.
 */
export const POOL_SIZE_DEFAULT = 16;

/** A 32-bit integer hash of (seed, channel, noteIndex) (murmur3 finalizer over a mixed key). */
export function noteHash(seed: number, channel: number, noteIndex: number): number {
  let h = Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13) ^ channel, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 16) ^ noteIndex, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Draws up to `poolSize` distinct members of `mask`, seeded (partial Fisher-Yates over mulberry32). */
export function randomPool(mask: Mask, seed: number, poolSize = POOL_SIZE_DEFAULT): Int32Array {
  const members: number[] = [];
  for (let i = 0; i < mask.length; i++) if (mask[i] !== 0) members.push(i);
  const take = Math.min(Math.max(0, Math.floor(poolSize)), members.length);
  const rng = new Mulberry32(seed);
  for (let i = 0; i < take; i++) {
    const j = i + (rng.nextU32() % (members.length - i));
    const tmp = members[i] as number;
    members[i] = members[j] as number;
    members[j] = tmp;
  }
  return Int32Array.from(members.slice(0, take));
}

export function randomNoteAssignment(mask: Mask, seed: number, poolSize = POOL_SIZE_DEFAULT): RandomNoteAssignment {
  return { kind: "randomNote", mask, seed, poolSize, pool: randomPool(mask, seed, poolSize) };
}

function clampIndex(i: number, length: number): number {
  return i < 0 ? 0 : i >= length ? length - 1 : i;
}

/** The point an assignment plays at `unitIndex` for `channel`'s note `noteIndex`; -1 when it has none. */
export function pointAt(a: Assignment, unitIndex: number, channel: number, noteIndex: number): number {
  switch (a.kind) {
    case "static":
      return a.point;
    case "path":
      return a.nodes.length === 0 ? -1 : (a.nodes[clampIndex(unitIndex - a.startUnit, a.nodes.length)] as number);
    case "walk": {
      const b = a.buffer;
      if (b.length === 0) return a.startNode;
      return b.nodes[clampIndex(unitIndex - a.startUnit, b.length)] as number;
    }
    case "randomNote":
      if (a.pool.length === 0) return -1;
      return a.pool[noteHash(a.seed, channel, noteIndex) % a.pool.length] as number;
  }
}

/** Whether `pointAt` reads a unit index (static and random-note assignments do not). */
export function usesUnits(a: Assignment): a is PathAssignment | WalkAssignment {
  return a.kind === "path" || a.kind === "walk";
}
