// Building path assignments. A→B over N units asks the navigation engine for an exact-length path (one node per unit)
// with glide-sized limits; when that fails (no path, capped search, or N above maxPoints) it falls back to
// the unconstrained shortest path resampled to N nodes. "Through a selection" chains A→B legs and splits
// the units between legs in proportion to each leg's cost.
import { NavError } from "../navigation/errors";
import type { Mask } from "../navigation/mask";
import type { PathAssignment } from "./assignments";
import type { RevoicingNav } from "./nav";
import type { UnitMap } from "./units";

/** Glide limits: exact paths above this many points go straight to the resampled fallback. */
export const GLIDE_MAX_POINTS = 64;
/** Glide limits: about 0.25 s of exact-length search in the worst case. */
export const GLIDE_MAX_EXPANSIONS = 50_000;

export interface GlideOptions {
  readonly allowed?: Mask | null;
  readonly maxPoints?: number;
  readonly maxExpansions?: number;
  readonly signal?: AbortSignal;
}

/** `count` nodes at evenly spaced indices of `path` (repeating nodes when the path is shorter). */
export function resample(path: ArrayLike<number>, count: number): Int32Array {
  const out = new Int32Array(Math.max(0, count));
  const last = path.length - 1;
  if (last < 0) throw new RangeError("cannot resample an empty path");
  if (count === 1) out[0] = path[last] as number;
  for (let i = 0; count > 1 && i < count; i++) out[i] = path[Math.round((i * last) / (count - 1))] as number;
  return out;
}

function searchOpts(opts: GlideOptions) {
  return {
    allowed: opts.allowed ?? null,
    ...(opts.signal === undefined ? {} : { signal: opts.signal }),
  };
}

/** The exact-length path of `points` nodes, or null when it fails within the glide limits. */
async function tryExact(nav: RevoicingNav, start: number, goal: number, points: number,
  opts: GlideOptions): Promise<Int32Array | null> {
  const maxPoints = opts.maxPoints ?? GLIDE_MAX_POINTS;
  if (points < 2 || points > maxPoints) return null;
  try {
    const reply = await nav.exactPath(start, goal, points, {
      ...searchOpts(opts), maxPoints, maxExpansions: opts.maxExpansions ?? GLIDE_MAX_EXPANSIONS,
    });
    return reply === null || reply.capped ? null : reply.path;
  } catch (err) {
    if (err instanceof NavError && err.code === "too-many-points") return null;
    throw err;
  }
}

/** The unconstrained shortest path, or null when the goal is unreachable. */
async function plainPath(nav: RevoicingNav, start: number, goal: number, opts: GlideOptions) {
  return nav.path(start, goal, searchOpts(opts));
}

/** A→B in exactly `units` nodes (exact path, else resampled shortest path); null if B is unreachable. */
export async function glideNodes(nav: RevoicingNav, start: number, goal: number, units: number,
  opts: GlideOptions = {}): Promise<Int32Array | null> {
  if (!Number.isInteger(units) || units < 1) throw new RangeError(`units must be an integer >= 1 (got ${units})`);
  if (units === 1) return Int32Array.of(goal);
  const exact = await tryExact(nav, start, goal, units, opts);
  if (exact !== null) return exact;
  const plain = await plainPath(nav, start, goal, opts);
  return plain === null ? null : resample(plain.path, units);
}

/** The index maximising `score` among legs where `ok` holds (first wins ties). */
function argBest(n: number, ok: (i: number) => boolean, score: (i: number) => number): number {
  let best = -1;
  for (let i = 0; i < n; i++) if (ok(i) && (best < 0 || score(i) > score(best))) best = i;
  return best;
}

/**
 * Splits `steps` (>= number of legs) between legs in proportion to `costs`, at least one each: floors of
 * the exact shares, then the remainder by largest fraction (or taken back where the minimum overshot).
 */
export function splitSteps(costs: readonly number[], steps: number): number[] {
  const legs = costs.length;
  const total = costs.reduce((s, c) => s + Math.max(0, c), 0);
  const share = costs.map((c) => (total > 0 ? (Math.max(0, c) / total) * steps : steps / legs));
  const out = share.map((s) => Math.max(1, Math.floor(s)));
  let diff = steps - out.reduce((s, v) => s + v, 0);
  for (; diff > 0; diff--) out[argBest(legs, () => true, (i) => share[i]! - out[i]!)]! += 1;
  for (; diff < 0; diff++) out[argBest(legs, (i) => out[i]! > 1, (i) => out[i]! - share[i]!)]! -= 1;
  return out;
}

/**
 * Through a selection: waypoints[0] → waypoints[1] → … in exactly `units` nodes, waypoints shared
 * between legs. Null when a leg is unreachable.
 */
export async function selectionNodes(nav: RevoicingNav, waypoints: readonly number[], units: number,
  opts: GlideOptions = {}): Promise<Int32Array | null> {
  if (waypoints.length < 2) throw new RangeError("a selection path needs at least two waypoints");
  if (waypoints.length === 2) return glideNodes(nav, waypoints[0]!, waypoints[1]!, units, opts);
  const legs = waypoints.slice(1).map((goal, i) => [waypoints[i]!, goal] as const);
  const plains = await Promise.all(legs.map(([a, b]) => plainPath(nav, a, b, opts)));
  if (plains.some((p) => p === null)) return null;
  const steps = units - 1;
  if (steps < legs.length) {
    const joined = plains.flatMap((p, i) => Array.from(p!.path).slice(i === 0 ? 0 : 1));
    return resample(joined, units);
  }
  const split = splitSteps(plains.map((p) => p!.cost), steps);
  const parts = await Promise.all(legs.map(async ([a, b], i) =>
    (await tryExact(nav, a, b, split[i]! + 1, opts)) ?? resample(plains[i]!.path, split[i]! + 1)));
  const out = new Int32Array(units);
  let at = 0;
  parts.forEach((part, i) => {
    out.set(i === 0 ? part : part.subarray(1), at);
    at += i === 0 ? part.length : part.length - 1;
  });
  return out;
}

export function pathAssignment(nodes: Int32Array, units: UnitMap, startUnit: number): PathAssignment {
  if (nodes.length === 0) throw new RangeError("a path needs at least one node");
  return { kind: "path", nodes, units, startUnit };
}
