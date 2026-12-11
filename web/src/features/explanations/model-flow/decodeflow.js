// <decode-flow> ("Watch MuScriptor write"): how MuScriptor writes a score, one command at a time. Each step runs through
// the layers on the residual stream and ends in a few candidates; the likeliest is written. Before an instrument,
// the step pauses: the state it uses (at the command just before the instrument, marked purple) is the one the map
// reads (state A), the moment the model has to sum up the sound's timbre. Self-contained web component (SVG, shadow
// DOM), independent of the map's layer. Opened from <model-flow>.   el.play(), el.stop()
import { NAV_CSS, addNav } from "./tutorialnav.js";

const NS = "http://www.w3.org/2000/svg";
const W = 900, H = 466, L0 = 262, LW = 12, LG = 9, LAYERS = 14, SY = 105;
const lx = (i) => L0 + i * (LW + LG);
// a short score in plain words; `inst` marks an instrument; `at` = the listening head in the audio (0..1)
const STEPS = [
  { tok: "time 0.0 s", at: 0, c: [["time 0.0 s", .92], ["time 0.1 s", .05], ["end", .01]] },
  { tok: "piano", inst: 1, at: 0, c: [["piano", .81], ["organ", .09], ["harp", .04]] },
  { tok: "start note", at: 0, c: [["start note", .95], ["stop note", .03], ["time 0.1 s", .01]] },
  { tok: "C4", at: 0, c: [["C4", .74], ["C3", .15], ["G4", .06]] },
  { tok: "E4", at: 0, c: [["E4", .69], ["time 0.5 s", .2], ["G4", .07]] },
  { tok: "time 0.5 s", at: .3, c: [["time 0.5 s", .66], ["time 0.4 s", .2], ["time 0.6 s", .1]] },
  { tok: "bass", inst: 1, at: .3, c: [["bass", .77], ["cello", .12], ["tuba", .05]] },
  { tok: "start note", at: .3, c: [["start note", .94], ["stop note", .04], ["time 0.6 s", .01]] },
  { tok: "C2", at: .3, c: [["C2", .83], ["C1", .09], ["G2", .05]] },
  { tok: "time 0.8 s", at: .5, c: [["time 0.8 s", .61], ["time 0.7 s", .22], ["time 1.0 s", .1]] },
  { tok: "drums", inst: 1, at: .5, c: [["drums", .9], ["piano", .04], ["bass", .03]] },
  { tok: "kick", at: .5, c: [["kick", .72], ["snare", .17], ["tom", .06]] },
  { tok: "time 1.0 s", at: .7, c: [["time 1.0 s", .7], ["time 1.1 s", .18], ["time 0.9 s", .08]] },
  { tok: "piano", inst: 1, at: .7, c: [["piano", .86], ["organ", .06], ["guitar", .04]] },
  { tok: "stop note", at: .7, c: [["stop note", .89], ["start note", .07], ["end", .02]] },
  { tok: "C4", at: .7, c: [["C4", .9], ["E4", .06], ["G4", .02]] },
  { tok: "E4", at: .7, c: [["E4", .88], ["C4", .07], ["end", .03]] },
  { tok: "end", at: 1, c: [["end", .86], ["time 1.6 s", .1], ["stop note", .02]] },
];
const PER_ROW = 7;
const LOOP = [[745, 172], [745, 194], [215, 194], [215, 114]];  // the picked command, back into the model's input

const CSS = `
:host { display: block; --accent: var(--mf-accent, #39f2ae); --read: var(--mf-read, #b18cff); --fg: var(--mf-fg, #efefef);
  --muted: var(--mf-muted, #8d97a8); --line: var(--mf-line, #2a3242); --block: var(--mf-block, #141820); font-family: var(--mf-font, inherit); }
svg { width: 100%; height: auto; display: block; }
text { fill: var(--muted); font-size: 14px; }
.title { fill: var(--fg); font-weight: 600; font-size: 16px; }
.mono { font-family: var(--mf-mono, ui-monospace, monospace); font-size: 13px; }
.chip { fill: var(--block); stroke: var(--line); }
.cell { fill: var(--accent); }
.head { stroke: var(--fg); stroke-width: 2; }
.layer { fill: var(--block); stroke: var(--line); transition: fill .15s; }
.layer.lit { fill: color-mix(in srgb, var(--accent) 30%, var(--block)); }
.layer.readlit { fill: color-mix(in srgb, var(--read) 45%, var(--block)); stroke: var(--read); }
.stream { stroke: var(--line); stroke-width: 2; }
.pulse { fill: var(--accent); } .pulse.read { fill: var(--read); }
.bar { fill: color-mix(in srgb, var(--muted) 35%, transparent); transition: width .5s ease-out; }
.bar.win { fill: var(--accent); }
.cand { fill: var(--fg); } .cand.dim { fill: var(--muted); }
.tok rect { fill: var(--block); stroke: var(--line); } .tok text { fill: var(--fg); }
.tok.inst rect { stroke: var(--accent); } .tok.src rect { stroke: var(--read); stroke-width: 2; }
.tok.new rect { fill: color-mix(in srgb, var(--accent) 16%, var(--block)); }
.call { fill: color-mix(in srgb, var(--read) 10%, var(--block)); stroke: var(--read); }
.callh { fill: var(--read); font-weight: 700; font-size: 15px; } .callt { fill: var(--fg); font-size: 14px; }
.loop { stroke: var(--muted); stroke-width: 1.4; fill: none; stroke-dasharray: 4 5; opacity: .75; }
.arrow { fill: var(--muted); opacity: .75; } .back { fill: var(--accent); }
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

class DecodeFlow extends HTMLElement {
  connectedCallback() {
    if (this.svg) return;
    const root = this.attachShadow({ mode: "open" });
    el("style", {}, root).textContent = CSS + NAV_CSS;
    this.svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "How MuScriptor writes a score, one command at a time" }, root);
    this.build();
    addNav(root, () => this.back(), () => this.skip());
    this.still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  disconnectedCallback() { this.stop(); }

  skip() {  // finish the current command now and start the next one
    if (this.still || !this.cur) return;
    clearTimeout(this.timer);
    if (this.cur.phase === "think") this.write(this.cur);
    this.call.setAttribute("opacity", 0);
    this.next();
  }

  back() {  // one command back: the score is rewritten up to it and that command plays again
    if (this.still) return;
    clearTimeout(this.timer);
    const j = Math.max(0, this.cur ? (this.cur.phase === "think" ? this.cur.i - 1 : this.cur.i) : STEPS.length - 1);
    this.stream.replaceChildren(); this.chips = [];
    for (let i = 0; i < j; i++) this.addToken(STEPS[i], i);
    for (let i = 1; i < j; i++) if (STEPS[i].inst) this.chips[i - 1].classList.add("src");
    this.stream.querySelectorAll(".new").forEach((n) => n.classList.remove("new"));
    this.call.setAttribute("opacity", 0);
    this.k = j; this.next();
  }

  build() {
    const s = this.svg;
    const mk = el("marker", { id: "hd", viewBox: "0 0 10 10", refX: 8, refY: 5, markerWidth: 7, markerHeight: 7, orient: "auto-start-reverse" }, el("defs", {}, s));
    el("path", { d: "M0 0 L10 5 L0 10 z", class: "arrow" }, mk);
    label(s, 110, 34, "audio in", "title");
    el("rect", { x: 30, y: 50, width: 160, height: 110, rx: 8, class: "chip" }, s);
    this.cells = [];
    for (let c = 0; c < 16; c++) for (let r = 0; r < 10; r++)
      this.cells.push({ c, r, e: el("rect", { x: 36 + c * 9.4, y: 56 + r * 10, width: 8, height: 8.6, rx: 1.5, class: "cell" }, s) });
    this.headLine = el("line", { y1: 48, y2: 162, class: "head" }, s);
    label(s, (L0 + lx(LAYERS - 1) + LW) / 2, 34, "MuScriptor's layers", "title");
    el("line", { x1: 190, x2: 590, y1: SY, y2: SY, class: "stream" }, s);
    this.layers = Array.from({ length: LAYERS }, (_, i) => el("rect", { x: lx(i), y: 58, width: LW, height: 94, rx: 3, class: "layer" }, s));
    el("path", { class: "loop", d: "M" + LOOP.map((p) => p.join(" ")).join(" L"), "marker-end": "url(#hd)" }, s);
    label(s, 480, 212, "each picked command goes back in as the next input", "mono");
    this.backDot = el("circle", { r: 4.5, class: "back", opacity: 0 }, s);
    this.pulse = el("circle", { cx: 190, cy: SY, r: 5, class: "pulse", opacity: 0 }, s);
    label(s, 735, 34, "its top candidates", "title");
    this.cands = [0, 1, 2].map((i) => ({
      bar: el("rect", { x: 712, y: 58 + i * 36, height: 26, rx: 5, width: 0, class: "bar" }, s),
      name: label(s, 604, 76 + i * 36, "", "cand mono", "start"),
      p: label(s, 878, 76 + i * 36, "", "mono", "end"),
    }));
    label(s, 30, 246, "the score it writes, one command at a time", "title", "start");
    this.stream = el("g", {}, s);
    this.call = el("g", { opacity: 0 }, s);
    el("rect", { x: 30, y: 380, width: 848, height: 70, rx: 10, class: "call" }, this.call);
    label(this.call, 50, 408, "Purple: this is the moment the map reads what each layer holds.", "callh", "start");
    label(this.call, 50, 432, "It is the step just before it names the instrument: to choose, it has to sum up the sound's timbre.", "callt", "start");
  }

  play() {
    this.stop();
    this.k = 0; this.chips = []; this.stream.replaceChildren(); this.call.setAttribute("opacity", 0);
    if (this.still) { STEPS.forEach((st, i) => this.addToken(st, i)); this.show(STEPS[1], true); this.call.setAttribute("opacity", 1); return; }
    this.t0 = performance.now();
    this.raf = requestAnimationFrame((t) => this.tick(t));
    this.next();
  }

  stop() { clearTimeout(this.timer); cancelAnimationFrame(this.raf); this.timer = this.raf = null; }

  next() {  // one command: run the layers, weigh candidates, pick, write; slow down before an instrument
    if (this.k >= STEPS.length) { this.cur = null; this.timer = setTimeout(() => this.play(), 3500); return; }
    const st = STEPS[this.k], i = this.k++;
    this.at = st.at;
    this.run = { t0: performance.now(), dur: st.inst ? 2600 : 1300, read: !!st.inst };
    if (st.inst) { this.call.setAttribute("opacity", 1); this.chips[i - 1]?.classList.add("src"); }
    this.show(st, false);
    this.cur = { st, i, phase: "think" };
    this.timer = setTimeout(() => {
      this.write(this.cur);
      this.timer = setTimeout(() => { this.call.setAttribute("opacity", 0); this.next(); }, st.inst ? 2200 : 900);
    }, st.inst ? 4200 : 1700);
  }

  write(cur) { cur.phase = "written"; this.show(cur.st, true); this.addToken(cur.st, cur.i); this.fed = performance.now(); }

  show(st, picked) {
    st.c.forEach(([name, p], j) => {
      const c = this.cands[j];
      c.bar.setAttribute("width", picked || j > 0 ? Math.max(6, p * 140) : 6);
      c.bar.classList.toggle("win", picked && j === 0);
      c.name.textContent = name; c.name.classList.toggle("dim", picked && j > 0);
      c.p.textContent = picked ? `${Math.round(p * 100)}%` : "";
    });
  }

  addToken(st, i) {
    const x = 30 + (i % PER_ROW) * 121, y = 262 + Math.floor(i / PER_ROW) * 36;
    this.stream.querySelectorAll(".new").forEach((n) => n.classList.remove("new"));
    const g = el("g", { class: `tok new${st.inst ? " inst" : ""}` }, this.stream);
    el("rect", { x, y, width: 113, height: 28, rx: 7 }, g);
    label(g, x + 56.5, y + 19, st.tok, "mono");
    this.chips[i] = g;
  }

  tick(now) {  // audio picture, listening head, and the step's pulse running along the residual stream
    const t = (now - this.t0) / 1000, x = 36 + (this.at ?? 0) * 150;
    this.headLine.setAttribute("x1", x); this.headLine.setAttribute("x2", x);
    for (const { c, r, e } of this.cells) e.setAttribute("opacity", .07 + .75 * Math.max(0, Math.sin(c * .8 + r * 1.1 + Math.sin(c * .37) * 3) * Math.cos(r * .6 - t * .4)) ** 2);
    const u = this.run ? Math.min(1, (now - this.run.t0) / this.run.dur) : 1, px = 190 + u * 400;
    this.pulse.setAttribute("cx", px); this.pulse.setAttribute("opacity", u < 1 ? 1 : 0);
    this.pulse.classList.toggle("read", !!this.run?.read);
    this.layers.forEach((r, i) => {
      const lit = u < 1 && Math.abs(px - (lx(i) + LW / 2)) < 14;
      r.classList.toggle("lit", lit && !this.run.read);
      r.classList.toggle("readlit", lit && this.run.read);
    });
    this.feedBack(now);
    this.raf = requestAnimationFrame((n) => this.tick(n));
  }

  feedBack(now) {  // a dot runs along the loop for 0.9 s after a command is written
    const u = this.fed ? (now - this.fed) / 900 : 1;
    this.backDot.setAttribute("opacity", u < 1 ? 1 : 0);
    if (u >= 1) return;
    const lens = LOOP.slice(1).map((p, i) => Math.hypot(p[0] - LOOP[i][0], p[1] - LOOP[i][1]));
    let d = u * lens.reduce((a, b) => a + b), i = 0;
    while (i < lens.length - 1 && d > lens[i]) d -= lens[i++];
    const f = d / lens[i], [a, b] = [LOOP[i], LOOP[i + 1]];
    this.backDot.setAttribute("cx", a[0] + (b[0] - a[0]) * f); this.backDot.setAttribute("cy", a[1] + (b[1] - a[1]) * f);
  }
}

if (!customElements.get("decode-flow")) customElements.define("decode-flow", DecodeFlow);
export { DecodeFlow };
