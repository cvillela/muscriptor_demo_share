import { describe, expect, it } from "vitest";
import { flush, notesUntil, setup } from "./engine-harness";
import { advance, fakeBuffer } from "./fake-port";

describe("engine: preroll", () => {
  it("fetches the first window before starting the clock", async () => {
    const h = setup({}, false);
    h.engine.setSong(notesUntil(10));
    h.engine.setOriginal(fakeBuffer(10));
    const playing = h.engine.play();
    await flush();
    expect(h.engine.isPlaying).toBe(false);
    expect(h.source.load).toHaveBeenCalled();
    h.port.currentTime = 0.3;
    await h.loadAll();
    await playing;
    expect(h.engine.isPlaying).toBe(true);
    expect(h.engine.transport.anchorTime).toBeCloseTo(0.35, 12);
    expect(h.ticker.fn).not.toBeNull();
    expect(h.port.sources[0]!.startArgs).toEqual({ when: 0.35, offset: 0 }); // original, same anchor
  });

  it("starts anyway when the preroll times out", async () => {
    const h = setup({ prerollTimeoutMs: 1500 }, false);
    h.engine.setSong(notesUntil(10));
    const playing = h.engine.play();
    await flush();
    expect(h.wait).toHaveBeenCalledWith(1500);
    h.endWait();
    await playing;
    expect(h.engine.isPlaying).toBe(true);
  });

  it("does not start if paused during the preroll", async () => {
    const h = setup({}, false);
    h.engine.setSong(notesUntil(10));
    const playing = h.engine.play();
    h.engine.pause();
    await h.loadAll();
    await playing;
    expect(h.engine.isPlaying).toBe(false);
  });
});

describe("engine: playback", () => {
  it("plays every note after a preroll, with no late notes", async () => {
    const h = setup();
    h.engine.setSong(notesUntil(4, 2));
    await h.engine.play();
    advance(h.port, h.ticker, 1.95);
    const voices = h.port.started().filter((s) => s.buffer?.duration === 0.5);
    // Now = 1.95 s of context = 1.9 s of song; the 150 ms look-ahead reaches 2.05: 9 onsets x 2 tracks.
    expect(voices).toHaveLength(18);
    expect(h.engine.stats()).toMatchObject({ lateNotes: 0, missedDeadline: 0 });
    expect(h.engine.stats().bytes).toBeGreaterThan(0);
  });

  it("seeks while playing: fades out, prefetches, resumes at the target", async () => {
    const h = setup();
    h.engine.setSong(notesUntil(20));
    await h.engine.play();
    advance(h.port, h.ticker, 1);
    const before = h.port.started().length;
    await h.engine.seek(12);
    expect(h.engine.isPlaying).toBe(true);
    advance(h.port, h.ticker, 1);
    expect(h.engine.songTime()).toBeCloseTo(12.95, 6);
    expect(h.port.sources.slice(0, before).every((s) => s.stopTime !== null)).toBe(true);
  });

  it("seeks while paused without starting", async () => {
    const h = setup();
    h.engine.setSong(notesUntil(20));
    await h.engine.seek(7);
    expect(h.engine.isPlaying).toBe(false);
    expect(h.engine.songTime()).toBe(7);
  });

});

describe("engine: song end and loops", () => {
  it("stops at the end of the song and reports it", async () => {
    const h = setup();
    h.engine.setSong(notesUntil(1));
    await h.engine.play();
    advance(h.port, h.ticker, 2);
    expect(h.engine.isPlaying).toBe(false);
    expect(h.onEnded).toHaveBeenCalledTimes(1);
  });

  it("changes the loop after what is already scheduled, restarting the original there", async () => {
    const h = setup();
    h.engine.setSong(notesUntil(10));
    h.engine.setOriginal(fakeBuffer(10));
    await h.engine.play();
    advance(h.port, h.ticker, 0.5);
    h.engine.setLoop({ start: 0, end: 1 });
    const restarted = h.port.sources.filter((s) => s.loop);
    expect(restarted).toHaveLength(1);
    expect(restarted[0]!.startArgs!.when).toBeCloseTo(0.5 + 0.15, 9);
    advance(h.port, h.ticker, 3);
    expect(h.engine.isPlaying).toBe(true);
    expect(h.engine.songTime()).toBeLessThan(1);
  });
});

describe("engine: mixer, channels, display", () => {
  it("creates one channel per track and adds or removes channels by id", () => {
    const h = setup();
    h.engine.setSong(notesUntil(1, 3));
    expect(h.engine.mixer.channelIds()).toEqual([0, 1, 2]);
    h.engine.addChannel(10, 1);
    expect(h.engine.mixer.channelsFor(1).map((c) => c.id)).toEqual([1, 10]);
    h.engine.setSolo(10, true);
    expect(h.engine.mixer.isAudible(1)).toBe(false);
    h.engine.removeChannel(10);
    expect(h.engine.mixer.isAudible(1)).toBe(true);
    h.engine.setMute(2, true);
    h.engine.setGain(0, 0.5);
    h.engine.setBlend(0);
    expect(h.engine.mixer.isAudible(2)).toBe(false);
    expect(h.engine.mixer.getBlend()).toBe(0);
    expect(() => h.engine.setSong([notesUntil(1)[1]!, notesUntil(1)[0]!])).toThrow();
  });

  it("exposes latency-compensated song time for visuals", async () => {
    const h = setup();
    h.engine.setSong(notesUntil(10));
    await h.engine.play();
    advance(h.port, h.ticker, 2);
    h.port.outputLatency = 0.1;
    expect(h.engine.songTime() - h.engine.songTimeForDisplay()).toBeCloseTo(0.1, 9);
  });

  it("prefetches on request and frees everything on dispose", async () => {
    const h = setup();
    h.engine.prefetch([{ point: 0, pitch: 60 }, { point: 0, pitch: 61 }]);
    await flush();
    expect(h.engine.cache.has(0, 61)).toBe(true);
    h.engine.dispose();
    expect(h.engine.stats().bytes).toBe(0);
    await h.engine.play();
    expect(h.engine.isPlaying).toBe(false);
  });
});
