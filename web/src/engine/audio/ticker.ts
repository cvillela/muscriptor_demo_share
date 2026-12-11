// Tick sources for the look-ahead scheduler. Main-thread timers are throttled in background tabs (to
// about 1 Hz), so the browser app should prefer the Worker ticker; tests use the setInterval one.
import type { TickSource } from "./types";

/** The default: a plain setInterval on the calling thread. */
export function intervalTicker(): TickSource {
  let handle: ReturnType<typeof setInterval> | null = null;
  const stop = () => {
    if (handle !== null) clearInterval(handle);
    handle = null;
  };
  return {
    start(fn, intervalMs) {
      stop();
      handle = setInterval(fn, intervalMs);
    },
    stop,
    dispose: stop,
  };
}

const WORKER_SOURCE = `let h = null;
onmessage = (e) => {
  if (h !== null) clearInterval(h);
  h = e.data > 0 ? setInterval(() => postMessage(0), e.data) : null;
};`;

/**
 * A ticker whose timer runs in a dedicated Worker, which browsers do not throttle like the main
 * thread. The Worker is created on first start and kept (stop only pauses it, so a play or seek right
 * after a pause gets ticks at once); dispose ends it. Falls back to `intervalTicker` without Workers.
 */
export function workerTicker(): TickSource {
  if (typeof Worker === "undefined" || typeof Blob === "undefined") return intervalTicker();
  let worker: Worker | null = null;
  return {
    start(fn, intervalMs) {
      if (worker === null) {
        const url = URL.createObjectURL(new Blob([WORKER_SOURCE], { type: "text/javascript" }));
        worker = new Worker(url);
        URL.revokeObjectURL(url);
      }
      worker.onmessage = fn;
      worker.postMessage(intervalMs);
    },
    stop() {
      worker?.postMessage(0);
    },
    dispose() {
      worker?.terminate();
      worker = null;
    },
  };
}
