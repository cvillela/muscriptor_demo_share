import { describe, expect, it } from "vitest";
import { NavError } from "../navigation/errors";
import { pointAt } from "./assignments";
import { nodes, settle, TestClock, units, walkFrom } from "./fake-nav";
import { FreezeWindow } from "./freeze";

describe("walk feeder", () => {
  it("fills the buffer up to the asked unit, batch by batch, then stops asking", async () => {
    const { nav, feeder, walk } = await walkFrom(10, 2);
    await feeder.ensure(walk, 7); // units 2..7 = 6 nodes
    expect(nodes(walk)).toEqual([10, 11, 12, 13, 14, 15]);
    expect(nav.calls.filter((c) => c.startsWith("steps"))).toEqual(["steps 1 6"]);
    await feeder.ensure(walk, 5);
    expect(nav.calls.length).toBe(2);
    expect(pointAt(walk, 20, 0, 0)).toBe(15); // dry: holds the last node
  });

  it("keeps one request in flight per walk", async () => {
    const { nav, feeder, walk } = await walkFrom(0);
    nav.stepDelay = 3;
    await Promise.all([feeder.ensure(walk, 2), feeder.ensure(walk, 9)]);
    expect(walk.buffer.length).toBeGreaterThanOrEqual(10);
    expect(nav.calls.filter((c) => c.startsWith("steps"))).toEqual(["steps 1 4", "steps 1 6"]);
  });

  it("holds the last node when the session fails", async () => {
    const { nav, feeder, walk } = await walkFrom(5);
    await feeder.ensure(walk, 1);
    nav.sessions.clear();
    await feeder.ensure(walk, 10);
    expect(feeder.error(walk)).toBeInstanceOf(NavError);
    expect(walk.buffer.ended).toBe(true);
    expect(pointAt(walk, 10, 0, 0)).toBe(nodes(walk).at(-1));
  });

  it("closes its session", async () => {
    const { nav, feeder, walk } = await walkFrom(5);
    feeder.close(walk);
    expect(nav.closed).toEqual([1]);
    await feeder.ensure(walk, 10);
    expect(walk.buffer.length).toBe(0);
  });
});

describe("walk feeder: the frozen window", () => {
  it("writes late steps after the window, holding what was planned before it", async () => {
    const clock = new TestClock();
    const { nav, feeder, walk } = await walkFrom(10, 0, { clock, lead: 2 });
    nav.latency = 4;
    const pending = feeder.ensure(walk, 9);
    clock.t = 6.5; // the playhead ran past the empty buffer while the worker was busy
    for (let i = 0; i < 4; i++) nav.tick();
    await pending;
    expect(nodes(walk).slice(0, 9)).toEqual(new Array(9).fill(10)); // units 0-8: the held start node
    expect(nodes(walk).slice(9, 12)).toEqual([10, 11, 12]); // the walk starts after the window
  });

  it("computes linear and looped windows", () => {
    const fz = new FreezeWindow();
    const clock = new TestClock();
    clock.t = 3.5;
    fz.update(units, clock, 2);
    expect([fz.a1, fz.b1, fz.b2, fz.lastLinear, fz.lastPlayback, fz.inLoop]).toEqual([3, 5, -1, 5, 5, false]);
    clock.loop = { start: 10, end: 20 };
    clock.t = 19.2;
    fz.update(units, clock, 2);
    expect([fz.a1, fz.b1, fz.a2, fz.b2, fz.lastPlayback, fz.inLoop]).toEqual([19, 19, 10, 11, 11, true]);
    expect([fz.has(12), fz.has(10), fz.has(19), fz.has(18)]).toEqual([false, true, true, false]);
    clock.t = 5; // before the loop: wraps at its end too, but the playhead is not inside it
    fz.update(units, clock, 2);
    expect([fz.b1, fz.inLoop]).toEqual([7, false]);
    fz.update(units, null, 2);
    expect([fz.has(0), fz.lastLinear]).toEqual([false, -Infinity]);
  });

  it("pads a dry buffer before late content in a loop window too", async () => {
    const clock = new TestClock();
    const { feeder, walk } = await walkFrom(10, 0, { clock, lead: 2 });
    clock.loop = { start: 2, end: 6 };
    clock.t = 5.5;
    await settle();
    await feeder.ensure(walk, 8);
    expect(nodes(walk).slice(0, 6)).toEqual(new Array(6).fill(10)); // through the loop's last unit
  });
});
