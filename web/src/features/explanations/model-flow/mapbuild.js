// <map-build> ("How the map is made"): four scenes, looping. 1 each sound becomes 768 numbers (MuScriptor's state
// just before it names the instrument); 2 UMAP squeezes them to 6 while keeping who sits near whom; 3 x y z place
// the sound, r g b colour it: close means the model hears two sounds as alike, far means different timbres;
// 4 copies the model hears as identical merge into one (dedupe), and isolated points are left out.
// Illustrative data, not the real map. Self-contained web component (SVG, shadow DOM).   el.play(), el.stop()
import { NAV_CSS, addNav } from "./tutorialnav.js";

const NS = "http://www.w3.org/2000/svg";
const W = 900, H = 450, CX = 600, CY = 236;
const FAMS = [["strings", "#39f2ae", [-.55, .25, .1]], ["brass", "#ffb84d", [.15, .55, -.2]], ["keys", "#6fb8ff", [.55, .05, .3]],
  ["guitars", "#ff7aa8", [.25, -.45, -.25]], ["drums", "#c9a3ff", [-.35, -.5, .35]], ["synths", "#f2e85c", [-.05, .0, -.55]]];
const SOUNDS = [["violin", 0], ["trumpet", 1], ["piano", 2], ["guitar", 3], ["snare", 4]];
const SCENES = [  // [start s, caption]
  [0, "Each sound becomes 768 numbers: what one of MuScriptor's layers holds just before it names the instrument."],
  [7, "UMAP squeezes 768 numbers into 6, keeping who sits near whom."],
  [13, "x, y, z place each sound; the other 3 give its colour. Close = the model hears them as alike."],
  [22, "Copies the model hears as identical merge into one; far-off strays are left out."],
];
const LOOP = 31;
const MOTION = [0, 8, 13, 23];  // where each scene's motion starts: Previous/Next land here, so a jump shows a change at once

const CSS = `
:host { display: block; --fg: var(--mf-fg, #efefef); --muted: var(--mf-muted, #8d97a8); --line: var(--mf-line, #2a3242);
  --block: var(--mf-block, #141820); --accent: var(--mf-accent, #39f2ae); font-family: var(--mf-font, inherit); }
svg { width: 100%; height: auto; display: block; }
text { fill: var(--muted); font-size: 14px; }
.cap { fill: var(--fg); font-size: 16px; font-weight: 600; }
.mono { font-family: var(--mf-mono, ui-monospace, monospace); font-size: 13px; }
.name { fill: var(--fg); }
.dim { stroke: var(--line); stroke-dasharray: 3 4; }
.near { stroke: var(--accent); stroke-width: 1.5; } .far { stroke: var(--muted); stroke-width: 1.2; stroke-dasharray: 5 5; }
.count { fill: var(--accent); font-family: var(--mf-mono, ui-monospace, monospace); font-size: 15px; font-weight: 700; }
.note { margin: 6px 0 0; color: var(--muted); font-size: 12.5px; line-height: 1.45; }
`;

function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}
function label(parent, x, y, text, cls = "", anchor = "middle") {
  const t = el("text", { x, y, "text-anchor": anchor, class: cls }, parent); t.textContent = text; return t;
}
const rnd = (() => { let s = 7; return () => ((s = (s * 16807) % 2147483647) / 2147483647); })();
const gauss = () => (rnd() + rnd() + rnd() - 1.5) * .55;
const ease = (u) => (u < .5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);
const seg = (t, a, b) => Math.min(1, Math.max(0, (t - a) / (b - a)));

class MapBuild extends HTMLElement {
  connectedCallback() {
    if (this.svg) return;
    const root = this.attachShadow({ mode: "open" });
    el("style", {}, root).textContent = CSS + NAV_CSS;
    this.svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "How the instrument map is made from MuScriptor's states" }, root);
    this.build();
    const note = document.createElement("p"); note.className = "note"; root.appendChild(note);
    note.textContent = "About the sounds: every audio sample on the map comes from open-source sound libraries and is used here for non-commercial purposes only.";
    addNav(root, () => this.back(), () => this.skip());
    this.still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  disconnectedCallback() { this.stop(); }

  back() {  // to the start of this scene, or of the previous one when this one has just begun
    const t = this.still ? this.t ?? 0 : ((performance.now() - this.t0) / 1000) % LOOP;
    const starts = MOTION, cur = starts.filter((a) => a <= t + .05).pop() ?? 0;
    const to = t - cur < 1.2 ? (starts[starts.indexOf(cur) - 1] ?? starts[starts.length - 1]) : cur;
    if (this.still) { this.t = to; this.frame(to); return; }
    this.t0 += (t - to) * 1000;
  }

  skip() {  // jump to the start of the next scene (after the last one: the first)
    const t = this.still ? this.t ?? 0 : ((performance.now() - this.t0) / 1000) % LOOP;
    const nextStart = MOTION.find((a) => a > t + .05) ?? LOOP;
    if (this.still) { this.t = nextStart % LOOP; this.frame(this.t); return; }
    this.t0 -= (nextStart - t) * 1000;
  }

  build() {
    const s = this.svg;
    this.cap = label(s, 30, 34, "", "cap", "start");
    this.rows = SOUNDS.map(([name, f], i) => {
      const y = 92 + i * 56, g = el("g", {}, s);
      label(g, 30, y + 5, name, "name mono", "start");
      const bars = Array.from({ length: 96 }, (_, k) => el("rect", { x: 110 + k * 2.4, y: y - 14, width: 1.4, height: 28, fill: FAMS[f][1], opacity: .2 + .8 * rnd() }, g));
      const six = Array.from({ length: 6 }, (_, k) => el("rect", { x: 110 + k * 13, y: y - 14, width: 9, height: 28, rx: 2, fill: k < 3 ? "var(--fg)" : FAMS[f][1], opacity: 0 }, g));
      return { g, y, f, bars, six, dot: el("circle", { r: 6, fill: FAMS[f][1], opacity: 0 }, s) };
    });
    this.dims = label(s, 340, 410, "768 numbers", "mono");
    this.pts = [];
    FAMS.forEach(([, col, c], f) => {
      for (let k = 0; k < 42; k++) {
        const p = [c[0] + gauss() * .45, c[1] + gauss() * .45, c[2] + gauss() * .45], dup = k % 6 === 0;
        this.pts.push({ p, f, e: el("circle", { r: 3.2, fill: col, opacity: 0 }, s) });
        if (dup) this.pts.push({ p: p.map((x) => x + .012), f, dup: true, e: el("circle", { r: 3.2, fill: col, opacity: 0 }, s) });
      }
    });
    for (let k = 0; k < 4; k++) this.pts.push({ p: [gauss() * 2.2, 1.1 + rnd() * .3, gauss()], f: k % 6, stray: true, e: el("circle", { r: 3.2, fill: FAMS[k][1], opacity: 0 }, s) });
    this.near = el("line", { class: "near", opacity: 0 }, s); this.nearT = label(s, 0, 0, "close: heard as alike", "mono");
    this.far = el("line", { class: "far", opacity: 0 }, s); this.farT = label(s, 0, 0, "far: different timbre", "mono");
    this.count = label(s, CX, 430, "", "count");
  }

  proj(p, a) {  // slow turn around the vertical axis, light perspective
    const x = p[0] * Math.cos(a) + p[2] * Math.sin(a), z = -p[0] * Math.sin(a) + p[2] * Math.cos(a), k = 1 / (1.9 - z * .35);
    return [CX + x * 300 * k, CY - p[1] * 200 * k];
  }

  play() { this.stop(); this.t0 = performance.now(); if (this.still) { this.frame(16); return; } this.raf = requestAnimationFrame((t) => this.tick(t)); }
  stop() { cancelAnimationFrame(this.raf); this.raf = null; }
  tick(now) { this.frame(((now - this.t0) / 1000) % LOOP); this.raf = requestAnimationFrame((t) => this.tick(t)); }

  frame(t) {
    this.cap.textContent = [...SCENES].reverse().find(([a]) => t >= a)[1];
    const squeeze = ease(seg(t, 8, 11)), fly = ease(seg(t, 13, 15.5)), merge = ease(seg(t, 23, 26)), a = t * .12;
    this.dims.textContent = squeeze < .5 ? "768 numbers per sound" : "6 numbers: x y z + r g b";
    this.dims.setAttribute("opacity", 1 - fly);
    for (const r of this.rows) this.row(r, t, squeeze, fly, a);
    const show = seg(t, 13, 15);
    for (const q of this.pts) {
      const [x, y] = this.proj(q.p, a), gone = (q.dup || q.stray) ? merge : 0;
      q.e.setAttribute("cx", x); q.e.setAttribute("cy", y);
      q.e.setAttribute("opacity", show * .85 * (1 - gone) * (t > LOOP - 1 ? LOOP - t : 1));
    }
    this.links(t, a);
    this.count.textContent = t < 22 ? "" : merge < .5 ? "25,454 sounds" : "18,703 sounds on the map (6,591 copies merged, 160 strays left out)";
  }

  row(r, t, squeeze, fly, a) {  // the 768-number strip, then 6 numbers, then the sound flies into the map
    r.bars.forEach((b, k) => b.setAttribute("height", 28 * (1 - squeeze) * (seg(t, k * .03, k * .03 + .6))));
    r.six.forEach((b) => b.setAttribute("opacity", squeeze * (1 - fly)));
    r.g.querySelector("text").setAttribute("opacity", 1 - fly * .7);
    const target = this.proj(FAMS[r.f][2], a), from = [110 + 40, r.y];
    r.dot.setAttribute("cx", from[0] + (target[0] - from[0]) * fly); r.dot.setAttribute("cy", from[1] + (target[1] - from[1]) * fly);
    r.dot.setAttribute("opacity", fly > 0 && t < 22 ? 1 : 0);
  }

  links(t, a) {  // scene 3: a short link inside a family, a long one across families
    const on = seg(t, 16, 17) * (1 - seg(t, 21, 22));
    const [p1, p2] = [this.proj(FAMS[0][2], a), this.proj(FAMS[0][2].map((x, i) => x + (i === 0 ? .18 : 0)), a)];
    const [q1, q2] = [this.proj(FAMS[0][2], a), this.proj(FAMS[4][2], a)];
    for (const [ln, txt, A, B, dy] of [[this.near, this.nearT, p1, p2, -14], [this.far, this.farT, q1, q2, 18]]) {
      ln.setAttribute("x1", A[0]); ln.setAttribute("y1", A[1]); ln.setAttribute("x2", B[0]); ln.setAttribute("y2", B[1]);
      ln.setAttribute("opacity", on); txt.setAttribute("opacity", on);
      txt.setAttribute("x", (A[0] + B[0]) / 2); txt.setAttribute("y", (A[1] + B[1]) / 2 + dy);
    }
  }
}

if (!customElements.get("map-build")) customElements.define("map-build", MapBuild);
export { MapBuild };
