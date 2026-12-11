import { describe, expect, it } from "vitest";
import { flush, notesUntil, setup } from "./engine-harness";
import { advance, fakeBuffer } from "./fake-port";

describe("engine: seek waits for its preroll", () => {
  it("resumes only once the target window is loaded, or after the timeout", async () => {
    const h = setup({}, false);
    h.engine.setSong(notesUntil(20, 1, (t) => 40 + Math.floor(t))); // new pitches every second
    const playing = h.engine.play();
    await flush();
    await h.loadAll();
    await playing;
    advance(h.port, h.ticker, 1);
    const seeking = h.engine.seek(12);
    await flush();
    expect(h.engine.isPlaying).toBe(false);
    expect(h.engine.songTime()).toBe(12);
    await h.loadAll();
    await seeking;
    expect(h.engine.isPlaying).toBe(true);
    expect(h.engine.transport.anchorTime).toBeCloseTo(h.port.currentTime + 0.05, 9);
    const timedOut = h.engine.seek(16.5);
    await flush();
    expect(h.engine.isPlaying).toBe(false);
    h.endWait();
    await timedOut;
    expect(h.engine.isPlaying).toBe(true);
  });
});

describe("engine: loop region and the recording", () => {
  it("clamps the loop to the recording so the clock and the recording wrap together", async () => {
    const h = setup();
    h.engine.setSong(notesUntil(12));
    h.engine.setOriginal(fakeBuffer(10));
    h.engine.setLoop({ start: 2, end: 12 });
    expect(h.engine.transport.loop).toEqual({ start: 2, end: 10 });
    await h.engine.play();
    expect(h.port.sources[0]).toMatchObject({ loop: true, loopStart: 2, loopEnd: 10 });
    expect(() => h.engine.setLoop({ start: 11, end: 12 })).toThrow(RangeError);
    h.engine.setOriginal(fakeBuffer(8)); // a shorter recording re-clamps the region asked for
    expect(h.engine.transport.loop).toEqual({ start: 2, end: 8 });
    expect(h.port.sources.filter((s) => s.loopEnd === 8)).toHaveLength(1);
  });

  it("keeps the playhead continuous when the loop is set while playing", async () => {
    const h = setup();
    h.engine.setSong(notesUntil(10));
    await h.engine.play();
    advance(h.port, h.ticker, 2);
    let last = h.engine.songTime();
    h.engine.setLoop({ start: 1, end: 3 });
    expect(h.engine.songTime()).toBeCloseTo(last, 12);
    for (let i = 0; i < 300; i++) {
      h.port.currentTime += 0.001;
      const now = h.engine.songTime();
      expect(now - last).toBeCloseTo(0.001, 9);
      last = now;
    }
  });

});

describe("engine: loop handle drags", () => {
  it("keeps the playhead exact while a loop handle is dragged (40 changes, 16 ms apart)", async () => {
    const h = setup();
    h.engine.setSong(notesUntil(20));
    await h.engine.play();
    advance(h.port, h.ticker, 2);
    let last = h.engine.songTime();
    let maxError = 0;
    let nextTick = h.port.currentTime + 0.025;
    for (let k = 0; k < 40; k++) {
      for (let ms = 0; ms < 16; ms++) {
        h.port.currentTime += 0.001;
        if (h.port.currentTime >= nextTick - 1e-9) {
          h.ticker.fn?.(); // the scheduler tick moves the horizon between changes
          nextTick += 0.025;
        }
        const now = h.engine.songTime();
        maxError = Math.max(maxError, Math.abs(now - last - 0.001));
        last = now;
      }
      h.engine.setLoop({ start: 1, end: 6 + k * 0.05 });
    }
    expect(maxError).toBeLessThan(1e-6); // the reviewer saw 0.117 s before the fix
    expect(h.engine.stats().missedDeadline).toBe(0);
  });

});

describe("engine: recording decoded late", () => {
  it("starts a recording decoded after play in sync at once, and stops a removed one", async () => {
    const h = setup();
    h.engine.setSong(notesUntil(10));
    await h.engine.play();
    advance(h.port, h.ticker, 1);
    h.engine.setOriginal(fakeBuffer(10));
    const original = h.port.sources.find((s) => s.buffer?.duration === 10)!;
    const when = h.port.currentTime + 0.05;
    expect(original.startArgs!.when).toBeCloseTo(when, 9);
    expect(original.startArgs!.offset).toBeCloseTo(h.engine.transport.songTimeAt(when), 9);
    h.engine.setOriginal(null);
    expect(original.stopTime).not.toBeNull();
  });
});

describe("engine: muted channels and cleanup", () => {
  it("voices muted channels at gain 0, with a bounded voice count", async () => {
    const h = setup();
    const notes = Array.from({ length: 500 }, (_, i) => ({ start: i * 0.01, end: i * 0.01 + 5, pitch: 60, track: 0 }));
    h.engine.setSong(notes);
    h.engine.setMute(0, true);
    await h.engine.play();
    advance(h.port, h.ticker, 3);
    expect(h.port.started().length).toBeGreaterThan(250); // unmute sounds at once: voices exist
    expect(h.engine.stats().activeVoices).toBeLessThanOrEqual(64); // cap 32 + a tick of steal fades
  });

  it("sweeps finished voices after pause and stops ticking once idle", async () => {
    const h = setup();
    h.engine.setSong(notesUntil(10, 2));
    await h.engine.play();
    advance(h.port, h.ticker, 1);
    h.engine.pause();
    expect(h.engine.stats().activeVoices).toBeGreaterThan(0);
    advance(h.port, h.ticker, 0.3);
    expect(h.engine.stats().activeVoices).toBe(0);
    expect(h.ticker.fn).toBeNull();
  });

  it("lets the last notes ring after the song ends, then sweeps them", async () => {
    const h = setup();
    h.engine.setSong(notesUntil(1));
    await h.engine.play();
    advance(h.port, h.ticker, 1.2);
    expect(h.onEnded).toHaveBeenCalledTimes(1);
    advance(h.port, h.ticker, 1);
    expect(h.engine.stats().activeVoices).toBe(0);
    expect(h.ticker.fn).toBeNull();
  });
});
