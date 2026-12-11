// The preroll: before play() or seek() starts the clock, fetch the samples of the first window first,
// so the opening notes are not dropped as late. Gives up after a timeout and starts anyway.
import type { SamplerCache } from "./sampler-cache";
import type { Scheduler } from "./scheduler";

export function preroll(
  scheduler: Scheduler,
  cache: SamplerCache,
  from: number,
  windowSeconds: number,
  timeoutMs: number,
  wait: (ms: number) => Promise<void>,
): Promise<unknown> {
  const pending: Promise<void>[] = [];
  scheduler.forEachSample(from, from + windowSeconds, (point, pitch) => {
    cache.prefetch(point, pitch, 0); // due before anything the running scheduler asks for
    if (!cache.has(point, pitch)) pending.push(cache.ready(point, pitch));
  });
  if (pending.length === 0) return Promise.resolve();
  return Promise.race([Promise.all(pending), wait(timeoutMs)]);
}
