import { afterEach, describe, expect, it, vi } from "vitest";
import type { LiveWalk } from "./nav-modes";
import { addWalk, dropAllWalks, startFeeding } from "./walks";

function stuckWalk(nodes: number[]): LiveWalk {
  const buffer = { nodes: Int32Array.from(nodes), length: nodes.length, ended: true };
  return { walk: { kind: "walk", buffer } as unknown as LiveWalk["walk"], units: { indexAt: () => 0 } as unknown as LiveWalk["units"],
    feeder: { ensure: vi.fn(), close: vi.fn() } as unknown as LiveWalk["feeder"] };
}

describe("walks keep walking", () => {
  afterEach(() => { dropAllWalks(); vi.useRealTimers(); });

  it("restarts a stuck walk from its last sound, and from a random sound when it gets stuck again at once", () => {
    vi.useFakeTimers();
    const restart = vi.fn();
    startFeeding({ songTime: () => 0, restart, randomStart: () => 999 });
    addWalk(3, stuckWalk([10, 11, 12, 13, 14, 15]));
    vi.advanceTimersByTime(300);
    expect(restart).toHaveBeenLastCalledWith(3, 15);
    addWalk(3, stuckWalk([15, 16]), true);   // the restarted walk ends after 2 steps
    vi.advanceTimersByTime(300);
    expect(restart).toHaveBeenLastCalledWith(3, 999);
  });
});
