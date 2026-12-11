// Fetch with progress, cancellation and retry with exponential backoff. Returns raw bytes or parsed JSON;
// decoding and contract checks live in the loaders. Only the browser's HTTP cache is used (no own cache).
import { ContractError } from "./contract-error";

export interface Progress {
  readonly url: string;
  readonly loaded: number;
  /** Content-Length when the server sent one (compressed size if the response is encoded). */
  readonly total: number | null;
}

export interface FetchOptions {
  signal?: AbortSignal | undefined;
  /** Called as bytes arrive; files of a multi-file load report under their own URL. */
  onProgress?: ((progress: Progress) => void) | undefined;
  /** Retries after the first try, for network errors, 408, 429 and 5xx. Default 3. */
  retries?: number | undefined;
  /** First backoff delay; doubles every retry. Default 300 ms. */
  backoffMs?: number | undefined;
  /** The fetch to use (tests inject one). Default: globalThis.fetch. */
  fetch?: typeof fetch | undefined;
}

export interface ByteRange {
  readonly offset: number;
  readonly length: number;
}

/** An HTTP failure (`status` set) or a network failure (`status` null). */
export class FetchError extends Error {
  override readonly name = "FetchError";
  constructor(message: string, readonly url: string, readonly status: number | null) {
    super(message);
  }
}

const RETRY_STATUS = new Set([408, 429]);

function isRetryable(err: unknown, signal: AbortSignal | undefined): boolean {
  if (signal?.aborted || !(err instanceof FetchError)) return false;
  return err.status === null || err.status >= 500 || RETRY_STATUS.has(err.status);
}

function isAbort(err: unknown, signal: AbortSignal | undefined): boolean {
  if (signal?.aborted) return true; // whatever reason the abort carried, it is not a network error
  return err instanceof Error && (err.name === "AbortError" || err.name === "TimeoutError");
}

function sleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function networkError(err: unknown, url: string): FetchError {
  const message = err instanceof Error ? err.message : String(err);
  return new FetchError(`network error fetching ${url}: ${message}`, url, null);
}

async function readBody(res: Response, url: string, onProgress: FetchOptions["onProgress"]): Promise<ArrayBuffer> {
  if (onProgress === undefined || res.body === null) return res.arrayBuffer();
  const header = Number(res.headers.get("content-length"));
  const total = Number.isFinite(header) && header > 0 ? header : null;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let loaded = 0;
  onProgress({ url, loaded, total });
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    loaded += value.byteLength;
    onProgress({ url, loaded, total });
  }
  const out = new Uint8Array(loaded);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out.buffer;
}

function rangeHeaders(range: ByteRange | undefined): Record<string, string> | undefined {
  return range && { Range: `bytes=${range.offset}-${range.offset + range.length - 1}` };
}

function fitRange(buf: ArrayBuffer, status: number, range: ByteRange, url: string): ArrayBuffer {
  // A server that ignores Range answers 200 with the whole file.
  const bytes = status === 206 ? buf : buf.slice(range.offset, range.offset + range.length);
  if (bytes.byteLength !== range.length) {
    throw new ContractError(`${url}: range ${range.offset}+${range.length} returned ${bytes.byteLength} bytes`);
  }
  return bytes;
}

async function fetchOnce(url: string, opts: FetchOptions, range: ByteRange | undefined): Promise<ArrayBuffer> {
  const doFetch = opts.fetch ?? globalThis.fetch;
  let res: Response;
  try {
    res = await doFetch(url, { signal: opts.signal ?? null, headers: rangeHeaders(range) ?? {} });
  } catch (err) {
    throw isAbort(err, opts.signal) ? err : networkError(err, url);
  }
  if (!res.ok) throw new FetchError(`HTTP ${res.status} fetching ${url}`, url, res.status);
  let buf: ArrayBuffer;
  try {
    buf = await readBody(res, url, opts.onProgress);
  } catch (err) {
    throw isAbort(err, opts.signal) ? err : networkError(err, url);
  }
  return range ? fitRange(buf, res.status, range, url) : buf;
}

/** Fetches `url` (or one byte range of it) as an ArrayBuffer, retrying transient failures. */
export async function fetchBytes(url: string, opts: FetchOptions = {}, range?: ByteRange): Promise<ArrayBuffer> {
  const retries = opts.retries ?? 3;
  const backoff = opts.backoffMs ?? 300;
  for (let attempt = 0; ; attempt++) {
    opts.signal?.throwIfAborted();
    try {
      return await fetchOnce(url, opts, range);
    } catch (err) {
      if (attempt >= retries || !isRetryable(err, opts.signal)) throw err;
    }
    await sleep(backoff * 2 ** attempt, opts.signal);
  }
}

/** Fetches and parses a JSON file; invalid JSON is a ContractError. */
export async function fetchJson(url: string, opts: FetchOptions = {}): Promise<unknown> {
  const text = new TextDecoder().decode(await fetchBytes(url, opts));
  try {
    return JSON.parse(text) as unknown;
  } catch (err) {
    throw new ContractError(`${url}: not valid JSON (${(err as Error).message})`);
  }
}

/**
 * Runs parallel fetches that share one cancellation: when one fails, or `opts.signal` aborts, the others
 * are aborted too. `start` receives the options to pass on to each fetch.
 */
export async function fetchAll<T extends readonly Promise<unknown>[]>(
  opts: FetchOptions, start: (opts: FetchOptions) => T,
): Promise<{ -readonly [K in keyof T]: Awaited<T[K]> }> {
  const inner = new AbortController();
  const outer = opts.signal;
  const onAbort = () => inner.abort(outer?.reason);
  outer?.throwIfAborted();
  outer?.addEventListener("abort", onAbort, { once: true });
  try {
    return (await Promise.all(start({ ...opts, signal: inner.signal }))) as { -readonly [K in keyof T]: Awaited<T[K]> };
  } catch (err) {
    inner.abort(err);
    throw err;
  } finally {
    outer?.removeEventListener("abort", onAbort);
  }
}

/** `path` relative to the folder of `base` (a manifest's URL), as an absolute URL. */
export function resolveUrl(path: string, base: string): string {
  const absoluteBase = URL.canParse(base) ? base : new URL(base, globalThis.location?.href).href;
  return new URL(path, absoluteBase).href;
}
