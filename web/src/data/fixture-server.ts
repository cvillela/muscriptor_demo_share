// Test support: a fake `fetch` serving contracts/fixtures/ from disk at BASE, with overrides (to make bad
// inputs), scripted failures, Range requests and a log of what was asked for. Used by the *.test.ts files.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const FIXTURES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../contracts/fixtures");
export const BASE = "https://fixtures.test/";

export interface Served {
  readonly path: string;
  readonly range: string | null;
}

export interface FakeServer {
  readonly fetch: typeof fetch;
  readonly requests: Served[];
  /** Serves `body` (bytes, text, or a value to JSON-encode) at `rel` instead of the fixture file. */
  override(rel: string, body: Uint8Array | string | object): void;
  /** The next `times` requests for `rel` answer HTTP `status`. */
  fail(rel: string, status: number, times?: number): void;
}

/** A fixture file's bytes in their own ArrayBuffer. */
export function fixtureBytes(rel: string): Uint8Array<ArrayBuffer> {
  return new Uint8Array(fs.readFileSync(path.join(FIXTURES, rel)));
}

export function fixtureJson(rel: string): unknown {
  return JSON.parse(fs.readFileSync(path.join(FIXTURES, rel), "utf8")) as unknown;
}

/** Every fixture file under `dir` (relative to FIXTURES), '/'-separated. */
export function fixtureFiles(dir = ""): string[] {
  const entries = fs.readdirSync(path.join(FIXTURES, dir), { withFileTypes: true });
  return entries.flatMap((e) => {
    const rel = dir ? `${dir}/${e.name}` : e.name;
    return e.isDirectory() ? fixtureFiles(rel) : [rel];
  });
}

function toBytes(body: Uint8Array | string | object): Uint8Array<ArrayBuffer> {
  if (body instanceof Uint8Array) return new Uint8Array(body);
  return new TextEncoder().encode(typeof body === "string" ? body : JSON.stringify(body));
}

function rangeResponse(bytes: Uint8Array<ArrayBuffer>, header: string): Response {
  const match = /^bytes=(\d+)-(\d+)$/.exec(header);
  if (match === null) return new Response(null, { status: 416 });
  const slice = bytes.slice(Number(match[1]), Number(match[2]) + 1);
  return new Response(slice, { status: 206, headers: { "content-length": String(slice.byteLength) } });
}

export function fakeServer(): FakeServer {
  const overrides = new Map<string, Uint8Array<ArrayBuffer>>();
  const failures = new Map<string, { status: number; times: number }>();
  const requests: Served[] = [];
  const fakeFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    init?.signal?.throwIfAborted();
    const url = String(input);
    if (!url.startsWith(BASE)) throw new TypeError(`fake server: ${url} is not under ${BASE}`);
    const rel = url.slice(BASE.length);
    const range = new Headers(init?.headers).get("range");
    requests.push({ path: rel, range });
    const failure = failures.get(rel);
    if (failure !== undefined && failure.times > 0) {
      failure.times -= 1;
      return new Response(null, { status: failure.status });
    }
    const file = path.join(FIXTURES, rel);
    const bytes = overrides.get(rel) ?? (fs.existsSync(file) ? fixtureBytes(rel) : null);
    if (bytes === null) return new Response(null, { status: 404 });
    if (range !== null) return rangeResponse(bytes, range);
    return new Response(bytes, { status: 200, headers: { "content-length": String(bytes.byteLength) } });
  };
  return {
    fetch: fakeFetch as typeof fetch,
    requests,
    override: (rel, body) => void overrides.set(rel, toBytes(body)),
    fail: (rel, status, times = 1) => void failures.set(rel, { status, times }),
  };
}
