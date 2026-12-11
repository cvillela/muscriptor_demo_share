import { describe, expect, it } from "vitest";
import { ContractError } from "./contract-error";
import { fetchAll, FetchError, fetchBytes, fetchJson, type Progress, resolveUrl } from "./fetch";
import { BASE, fakeServer } from "./fixture-server";

const FAST = { retries: 3, backoffMs: 0 };

describe("fetchBytes", () => {
  it("returns the bytes and reports progress up to the total", async () => {
    const server = fakeServer();
    const events: Progress[] = [];
    const buf = await fetchBytes(`${BASE}points/instrument.bin`, { fetch: server.fetch, onProgress: (p) => events.push(p) });
    expect(buf.byteLength).toBe(96);
    expect(events[0]).toEqual({ url: `${BASE}points/instrument.bin`, loaded: 0, total: 96 });
    expect(events.at(-1)).toEqual({ url: `${BASE}points/instrument.bin`, loaded: 96, total: 96 });
  });

});

describe("fetchBytes retries", () => {
  it("retries 5xx and 429, then succeeds", async () => {
    const server = fakeServer();
    server.fail("song.json", 503, 2);
    server.fail("presets.json", 429, 1);
    await fetchBytes(`${BASE}song.json`, { ...FAST, fetch: server.fetch });
    await fetchBytes(`${BASE}presets.json`, { ...FAST, fetch: server.fetch });
    expect(server.requests.filter((r) => r.path === "song.json")).toHaveLength(3);
    expect(server.requests.filter((r) => r.path === "presets.json")).toHaveLength(2);
  });

  it("gives up after the retries with the last HTTP error", async () => {
    const server = fakeServer();
    server.fail("song.json", 500, 10);
    const err = await fetchBytes(`${BASE}song.json`, { retries: 2, backoffMs: 0, fetch: server.fetch }).catch((e) => e);
    expect(err).toBeInstanceOf(FetchError);
    expect((err as FetchError).status).toBe(500);
    expect(server.requests).toHaveLength(3);
  });

  it("does not retry a 404", async () => {
    const server = fakeServer();
    await expect(fetchBytes(`${BASE}missing.bin`, { ...FAST, fetch: server.fetch })).rejects.toThrow(/HTTP 404/);
    expect(server.requests).toHaveLength(1);
  });

  it("retries network errors", async () => {
    let calls = 0;
    const flaky = (async () => {
      calls += 1;
      if (calls === 1) throw new TypeError("connection reset");
      return new Response(new Uint8Array([1, 2, 3]));
    }) as typeof fetch;
    expect((await fetchBytes("https://x.test/a", { ...FAST, fetch: flaky })).byteLength).toBe(3);
  });

});

describe("fetchBytes cancellation and ranges", () => {
  it("stops at once when aborted, also during backoff", async () => {
    const server = fakeServer();
    const before = new AbortController();
    before.abort();
    await expect(fetchBytes(`${BASE}song.json`, { fetch: server.fetch, signal: before.signal })).rejects.toThrow();
    expect(server.requests).toHaveLength(0);

    server.fail("song.json", 503, 5);
    const during = new AbortController();
    const pending = fetchBytes(`${BASE}song.json`, { retries: 5, backoffMs: 60_000, fetch: server.fetch, signal: during.signal });
    await new Promise((r) => setTimeout(r, 10));
    during.abort(new Error("cancelled"));
    await expect(pending).rejects.toThrow("cancelled");
    expect(server.requests).toHaveLength(1);
  });

  it("reports an abort with a custom reason as that reason, not as a network error", async () => {
    const reason = new Error("user left");
    const ctl = new AbortController();
    const failing = (async () => {
      ctl.abort(reason);
      throw reason;
    }) as typeof fetch;
    const err = await fetchBytes(`${BASE}song.json`, { ...FAST, fetch: failing, signal: ctl.signal }).catch((e: unknown) => e);
    expect(err).toBe(reason);
    expect(err).not.toBeInstanceOf(FetchError);
  });

  it("fetches a byte range, and slices when the server ignores Range", async () => {
    const server = fakeServer();
    const range = { offset: 2, length: 4 };
    const viaRange = await fetchBytes(`${BASE}points/instrument.bin`, { fetch: server.fetch }, range);
    expect(server.requests[0]?.range).toBe("bytes=2-5");
    const ignoring = (async () => new Response(new Uint8Array([0, 1, 2, 3, 4, 5, 6, 7]))) as typeof fetch;
    const sliced = await fetchBytes("https://x.test/p", { fetch: ignoring }, range);
    expect(viaRange.byteLength).toBe(4);
    expect([...new Uint8Array(sliced)]).toEqual([2, 3, 4, 5]);
  });
});

describe("fetchJson", () => {
  it("parses JSON and reports invalid JSON as a contract error", async () => {
    const server = fakeServer();
    server.override("bad.json", "{ nope");
    expect(await fetchJson(`${BASE}samples.json`, { fetch: server.fetch })).toHaveProperty("format");
    await expect(fetchJson(`${BASE}bad.json`, { fetch: server.fetch })).rejects.toBeInstanceOf(ContractError);
  });
});

describe("fetchAll", () => {
  it("aborts the other fetches when one fails", async () => {
    let siblingSignal: AbortSignal | undefined;
    const err = await fetchAll({}, (o) => {
      siblingSignal = o.signal;
      return [Promise.reject(new Error("boom")), new Promise<never>(() => {})] as const;
    }).catch((e) => e);
    expect((err as Error).message).toBe("boom");
    expect(siblingSignal?.aborted).toBe(true);
  });
});

describe("resolveUrl", () => {
  it("resolves paths against the manifest's folder", () => {
    expect(resolveUrl("group_id.bin", "https://cdn.test/export/points/points.json")).toBe(
      "https://cdn.test/export/points/group_id.bin",
    );
  });
});
