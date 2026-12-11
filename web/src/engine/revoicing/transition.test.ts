import { describe, expect, it } from "vitest";
import { maskOnly } from "../navigation/mask";
import { pointAt } from "./assignments";
import { nodes, reply, settle, TestClock, walkFrom } from "./fake-nav";
import { transitionWalk } from "./transition";

async function fed(start: number, t: number, extra: Parameters<typeof walkFrom>[2] = {}) {
  const clock = new TestClock();
  clock.t = -10; // fed before playback reaches the walk: nothing frozen yet
  const w = await walkFrom(start, 0, { clock, lead: 2, ...extra });
  await w.feeder.ensure(w.walk, 9); // units 0-9: start, start + 1, ...
  clock.t = t;
  return { clock, ...w };
}

describe("transitions", () => {
  it("cuts after the frozen window and resumes in place when the node is already inside the mask", async () => {
    const { nav, feeder, walk } = await fed(10, 1.5); // frozen units 1-3
    expect(await transitionWalk(nav, feeder, walk, maskOnly(100, [13, 40, 41]), {})).toBe("resumed");
    expect(nav.calls).not.toContain("transition 13");
    expect(nav.closed).toEqual([1]);
    expect(nodes(walk)).toEqual([10, 11, 12, 13]);
    await feeder.ensure(walk, 6);
    expect(nodes(walk)).toEqual([10, 11, 12, 13, 40, 41, 13]); // the new walk, without repeating 13
  });

  it("glides into the new mask along the transition path, then walks inside it", async () => {
    const { nav, feeder, walk } = await fed(10, 0.5); // frozen units 0-2
    nav.trans = (current) => reply([current, 50, 60], 2);
    expect(await transitionWalk(nav, feeder, walk, maskOnly(100, [60, 61, 62]), {})).toBe("transitioned");
    expect(nav.calls).toContain("open 2 from 60");
    await feeder.ensure(walk, 7);
    expect(nodes(walk)).toEqual([10, 11, 12, 50, 60, 61, 62, 60]);
  });

  it("writes a late reply after the window as it stands when the reply lands", async () => {
    const { clock, nav, feeder, walk } = await fed(10, 5); // cut at unit 7
    nav.transLatency = 8;
    nav.trans = (current) => reply([current, 50, 51], 2);
    const pending = transitionWalk(nav, feeder, walk, maskOnly(100, [51]), {});
    clock.t = 9.2; // the playhead moved on: units 9-11 are frozen now
    for (let i = 0; i < 8; i++) nav.tick();
    expect(await pending).toBe("transitioned");
    expect([8, 9, 10, 11].map((u) => pointAt(walk, u, 0, 0))).toEqual([17, 17, 17, 17]); // held, as planned
    expect([pointAt(walk, 12, 0, 0), pointAt(walk, 13, 0, 0)]).toEqual([50, 51]);
  });
});

describe("transitions: unreachable masks", () => {
  it("holds after an unreachable preset, then a later preset lands ahead of the playhead (repro)", async () => {
    const { clock, nav, feeder, walk } = await fed(10, 5, { lead: 2 });
    nav.trans = () => null;
    expect(await transitionWalk(nav, feeder, walk, maskOnly(100, [90]), {}, { onUnreachable: "hold" })).toBe("unreachable");
    await feeder.ensure(walk, 30);
    expect(nodes(walk)).toEqual([10, 11, 12, 13, 14, 15, 16, 17]); // ended: holds 17
    clock.t = 40;
    nav.trans = (current) => reply([current, 50, 51, 52], 3);
    expect(await transitionWalk(nav, feeder, walk, maskOnly(100, [52, 53]), {})).toBe("transitioned");
    expect(pointAt(walk, 40, 0, 0)).toBe(17); // the playhead's unit keeps the held node
    expect(pointAt(walk, 42, 0, 0)).toBe(17);
    expect([43, 44, 45].map((u) => pointAt(walk, u, 0, 0))).toEqual([50, 51, 52]);
  });

  it("keeps walking under the old mask by default", async () => {
    const { nav, feeder, walk } = await fed(10, 5);
    nav.trans = () => null;
    expect(await transitionWalk(nav, feeder, walk, maskOnly(100, [90]), { temperature: 1 })).toBe("unreachable");
    expect(nav.calls).toContain("open 2 from 17");
    await feeder.ensure(walk, 11);
    expect(nodes(walk)).toEqual([10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21]);
    expect(feeder.params(walk)).toEqual({}); // the old (unmasked) parameters stay in force
  });

  it("drops an older transition's late results", async () => {
    const { nav, feeder, walk } = await fed(10, 0.5);
    nav.trans = (current) => reply([current, 70], 1);
    const first = transitionWalk(nav, feeder, walk, maskOnly(100, [70]), {});
    const second = transitionWalk(nav, feeder, walk, maskOnly(100, [12, 80]), {});
    expect(await first).toBe("stale");
    expect(await second).toBe("resumed");
    await settle();
    await feeder.ensure(walk, 4);
    expect(nodes(walk)).toEqual([10, 11, 12, 80, 12, 80]); // one batch of 4, first dropped
  });
});

describe("transitions under a loop", () => {
  it("rewrites the loop in playback order, each unit once the playhead has left it", async () => {
    const { clock, nav, feeder, walk } = await fed(10, 0);
    await feeder.ensure(walk, 25);
    clock.loop = { start: 10, end: 20 };
    clock.t = 19.2; // frozen: 19, then 10-11 of the next pass; the cut is unit 11 (node 21)
    nav.trans = (current) => reply([current, 50, 51], 2);
    expect(await transitionWalk(nav, feeder, walk, maskOnly(100, [50, 51, 52, 53]), {})).toBe("transitioned");
    await feeder.ensure(walk, 30);
    const loopUnits = () => [10, 11, 12, 13, 14, 15, 16, 17, 18, 19].map((u) => pointAt(walk, u, 0, 0));
    expect(loopUnits()).toEqual([20, 21, 50, 51, 52, 53, 50, 51, 52, 29]); // frozen units untouched
    expect(walk.buffer.length).toBe(20); // nothing past the loop: it is not heard while looping
    clock.t = 10.4; // wrapped: 19 is free now
    await feeder.ensure(walk, 30);
    clock.t = 13; // 10 and 11 are free now
    await feeder.ensure(walk, 30);
    expect(loopUnits()).toEqual([50, 51, 50, 51, 52, 53, 50, 51, 52, 53]); // 19, then 10, 11 continue the walk
  });

  it("walkUnderLoop 'continue' keeps rewriting the loop every pass", async () => {
    const { clock, nav, feeder, walk } = await fed(10, 0, { walkUnderLoop: "continue" });
    clock.loop = { start: 4, end: 8 };
    const pass = async (from: number) => {
      for (let t = from; t < from + 4; t += 0.5) {
        clock.t = t;
        await feeder.ensure(walk, 9);
        await settle();
      }
      return [4, 5, 6, 7].map((u) => pointAt(walk, u, 0, 0));
    };
    const first = await pass(4);
    const second = await pass(4);
    expect(second).not.toEqual(first);
    expect(nav.calls.filter((c) => c.startsWith("open")).length).toBe(2); // one restart into the cycle
    clock.loop = null;
    clock.t = 8.5;
    await feeder.ensure(walk, 15);
    expect(walk.buffer.length).toBeGreaterThanOrEqual(16);
  });
});
