// Dev-only Vite middleware: serves the data the page reads from $MUSCRIPTOR_DATA under /data/, as the files are on disk,
// with HTTP Range (audio seeks). Only the folders below are exposed; nothing else of the data drive is reachable.
// Production serves the same paths from R2.
import fs from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

const ROOT = process.env.MUSCRIPTOR_DATA ?? "data";
// Only what deploys (export/ = the bucket root: maps, nav graph, packs, point ids, songs), so dev matches production.
const ALLOWED = ["export/"];
const BLOCKED: string[] = [];
const TYPES: Record<string, string> = { ".json": "application/json", ".f32": "application/octet-stream", ".u32": "application/octet-stream",
  ".mp3": "audio/mpeg", ".wav": "audio/wav", ".flac": "audio/flac", ".mid": "audio/midi", ".webm": "audio/webm", ".pack": "application/octet-stream", ".bin": "application/octet-stream" };

function resolve(urlPath: string): string | null {
  const rel = decodeURIComponent(urlPath.replace(/^\/data\//, "").split("?")[0] ?? "");
  if (rel.includes("..") || BLOCKED.includes(rel) || !ALLOWED.some((a) => rel.startsWith(a))) return null;
  return path.join(ROOT, rel);
}

export function dataServer(): Plugin {
  return {
    name: "muscriptor-data",
    configureServer(server) {
      server.middlewares.use("/data/", (req, res, next) => {
        const file = resolve(`/data${req.url ?? ""}`);
        if (!file || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.statusCode = 404; res.end(); return; }
        const size = fs.statSync(file).size, m = /bytes=(\d*)-(\d*)/.exec(req.headers.range ?? "");
        res.setHeader("Content-Type", TYPES[path.extname(file)] ?? "application/octet-stream");
        res.setHeader("Accept-Ranges", "bytes");
        if (!m) { res.setHeader("Content-Length", size); fs.createReadStream(file).pipe(res); return; }
        const a = m[1] ? +m[1] : Math.max(0, size - +(m[2] || 0)), b = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
        if (a > b || a >= size) { res.statusCode = 416; res.end(); return; }
        res.statusCode = 206;
        res.setHeader("Content-Range", `bytes ${a}-${b}/${size}`);
        res.setHeader("Content-Length", b - a + 1);
        fs.createReadStream(file, { start: a, end: b }).pipe(res);
        void next;
      });
    },
  };
}
