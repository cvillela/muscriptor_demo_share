// A preset (mask) change while a walk plays. The feeder cuts the walk after its frozen window (the
// units from the playhead to `lead` seconds ahead, wrapped through the loop; see freeze.ts), and from the
// node at the cut:
//   - already inside the new mask: no path; the walk resumes there under the new mask;
//   - otherwise: the navigation engine's transition path into the mask (one node per unit), then the walk resumes
//     from its end;
//   - unreachable mask: `onUnreachable` decides: "continue-old" (default) keeps walking under the old
//     mask, "hold" holds the cut node and ends the walk.
// Content that arrives late is written after the frozen window as it stands when it arrives (the walk
// holds the cut node until then), so a slow reply never changes a unit that was already planned. Under a
// loop the new content rewrites the loop's units in playback order, heard from the next pass. A newer
// transition on the same walk makes an older one's late results stale; they are dropped.
import type { Mask } from "../navigation/mask";
import type { WalkParams } from "../navigation/protocol";
import type { WalkAssignment } from "./assignments";
import type { RevoicingNav } from "./nav";
import type { WalkFeeder } from "./walk-feed";

export type TransitionOutcome = "resumed" | "transitioned" | "unreachable" | "stale" | "failed";

/** What a walk does when the new mask cannot be reached from the cut node. */
export type OnUnreachable = "continue-old" | "hold";

/** Walk parameters for the new mask (start comes from the cut, allowed is the new mask). */
export type TransitionTuning = Omit<WalkParams, "start" | "allowed">;

export interface TransitionOptions {
  readonly onUnreachable?: OnUnreachable;
}

export async function transitionWalk(nav: RevoicingNav, feeder: WalkFeeder, walk: WalkAssignment,
  mask: Mask, tuning: TransitionTuning, options: TransitionOptions = {}): Promise<TransitionOutcome> {
  const { node, generation } = feeder.cut(walk);
  const params = { ...tuning, allowed: mask };
  if (mask[node] !== 0) return settle(await feeder.resume(walk, generation, params), "resumed", feeder, walk, generation);
  let reply;
  try {
    reply = await nav.transition(node, mask);
  } catch {
    feeder.end(walk, generation);
    return settle(false, "failed", feeder, walk, generation);
  }
  if (feeder.generation(walk) !== generation) return "stale";
  if (reply === null) {
    if ((options.onUnreachable ?? "continue-old") === "hold") {
      feeder.end(walk, generation);
      return "unreachable";
    }
    return settle(await feeder.resume(walk, generation), "unreachable", feeder, walk, generation);
  }
  feeder.push(walk, generation, reply.path, 1);
  return settle(await feeder.resume(walk, generation, params), "transitioned", feeder, walk, generation);
}

function settle(ok: boolean, outcome: TransitionOutcome, feeder: WalkFeeder, walk: WalkAssignment,
  generation: number): TransitionOutcome {
  if (ok) return outcome;
  return feeder.generation(walk) === generation ? "failed" : "stale";
}
