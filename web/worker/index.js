/* global Response, Headers, URL */
// The demo's Worker: /data/<key> reads <key> from the private R2 bucket (binding DATA), with HTTP Range
// (sample packs are read one note at a time) and conditional requests; everything else is the built page (ASSETS).
// Only the exported folders are reachable, and nothing lists the bucket.

const PREFIX = "/data/";
const KEY = /^(packs|points|maps|nav\/graph|songs)\/[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/;
const CACHE = "public, max-age=86400";       // packs, maps, graph: large and stable
const CACHE_JSON = "public, max-age=300";    // index.json, song.json, markers.json, labels: may change between deploys

/** "bytes a-b/size" for the part R2 returned. */
function contentRange(range, size) {
  if ("suffix" in range) return `bytes ${size - range.suffix}-${size - 1}/${size}`;
  const start = range.offset ?? 0;
  const end = range.length !== undefined ? start + range.length - 1 : size - 1;
  return `bytes ${start}-${end}/${size}`;
}

/** The R2 object for one request, as a Response (200, 206, 304, 404 or 416). */
async function serveData(request, env, key) {
  if (!KEY.test(key) || key.includes("..")) return new Response("Not found", { status: 404 });
  const hasRange = request.headers.has("range");
  let object;
  try {
    object = await env.DATA.get(key, { range: request.headers, onlyIf: request.headers });
  } catch {
    return new Response("Range not satisfiable", { status: 416 });
  }
  if (object === null) return new Response("Not found", { status: 404 });
  const headers = new Headers();
  object.writeHttpMetadata(headers);
  headers.set("etag", object.httpEtag);
  headers.set("accept-ranges", "bytes");
  headers.set("cache-control", key.endsWith(".json") ? CACHE_JSON : CACHE);
  if (!("body" in object)) return new Response(null, { status: 304, headers });
  if (hasRange && object.range) {
    headers.set("content-range", contentRange(object.range, object.size));
    return new Response(request.method === "HEAD" ? null : object.body, { status: 206, headers });
  }
  return new Response(request.method === "HEAD" ? null : object.body, { status: 200, headers });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith(PREFIX)) return env.ASSETS.fetch(request);
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", { status: 405, headers: { allow: "GET, HEAD" } });
    }
    return serveData(request, env, decodeURIComponent(url.pathname.slice(PREFIX.length)));
  },
};
