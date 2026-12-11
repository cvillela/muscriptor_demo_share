// <model-flow>: an animated diagram of MuScriptor: audio -> mel spectrogram -> prefix
// (the sound + its instrument) -> 14 decoder blocks -> norm -> head -> the next command, fed back. The layer the
// map shows is highlighted and follows its morphs (the state just before the model names the instrument, state A).
// Buttons (flowcontrols.js): play through the layers, "Watch MuScriptor write" (decodeflow.js), "How the map is made"
// (mapbuild.js). The instrument in the prefix and in the output cycles through examples.
// Self-contained web component (SVG, shadow DOM), placed apart from the map and driven by it:
//   <model-flow layers="1,3,5,7,10,13" active="13"></model-flow>
//   el.setLayer(13); el.morph(from, to, t /* 0..1 */);  el.addEventListener("layerpick", (e) => e.detail.layer)
// Animates only while on screen; still under prefers-reduced-motion. Theme with --mf-* CSS variables.
import { CONTROLS_CSS, addControls } from "./flowcontrols.js";

const NS = "http://www.w3.org/2000/svg";
const W = 1280, H = 384, TOP = 54, Y = 138, X0 = 362, BW = 38, GAP = 10, BLOCKS = 14, START = 112, END = 1150;
const bx = (i) => X0 + i * (BW + GAP);  // left edge of block i
const INSTR = ["violin", "piano", "trumpet", "drums", "flute", "bass", "organ", "guitar"];
// what each map layer holds, in plain words. Reading the maps: the stated instrument makes
// early layers tight, separate clusters; later layers keep clusters but show timbre within and between them, and
// sounds move more gradually through the space
const DEPTH = {
  1: "Early in the model: the stated instrument already splits the sounds into tight, separate clusters.",
  3: "Still early: one tight cluster per instrument, little detail inside it.",
  5: "Halfway: the clusters loosen and sounds inside them start to spread out by timbre.",
  7: "Halfway: differences of timbre show, inside the clusters and between them.",
  10: "Late: sounds shift more gradually across the map; neighbours sound more alike.",
  13: "The last layer: timbre shapes the space most, inside the clusters and between them.",
};

const CSS = `
:host { display: block; --accent: var(--mf-accent, #39f2ae); --fg: var(--mf-fg, #efefef); --muted: var(--mf-muted, #8d97a8);
  --line: var(--mf-line, #2a3242); --block: var(--mf-block, #141820); --ink: var(--mf-ink, #0b0d12); font-family: var(--mf-font, inherit); }
svg { width: 100%; height: auto; display: block; overflow: visible; }
text { fill: var(--muted); font-size: 15px; }
.title { fill: var(--fg); font-weight: 600; font-size: 16px; }
.mono { font-family: var(--mf-mono, ui-monospace, monospace); font-size: 13px; }
.block { fill: var(--block); stroke: var(--line); transition: fill .4s; }
.block.mapped { stroke: color-mix(in srgb, var(--accent) 30%, var(--line)); }
.sub { stroke: var(--line); }
.wire { stroke: var(--line); stroke-width: 2; fill: none; }
.loop { stroke: var(--muted); stroke-width: 1.4; fill: none; stroke-dasharray: 4 6; opacity: .7; }
.arrow { fill: var(--muted); opacity: .7; }
.chip { fill: var(--block); stroke: var(--line); }
.pill { fill: color-mix(in srgb, var(--accent) 14%, var(--block)); stroke: color-mix(in srgb, var(--accent) 55%, var(--line)); }
.next { fill: var(--block); stroke: var(--accent); stroke-dasharray: 5 4; }
.tok { fill: var(--fg); font-size: 14px; }
.tap { fill: var(--block); stroke: var(--muted); stroke-width: 1.2; cursor: pointer; transition: fill .3s, stroke .3s; }
.tap:hover { stroke: var(--accent); }
.tap.on { fill: var(--accent); stroke: var(--accent); }
.tapline { stroke: var(--line); stroke-width: 1.2; }
.spot { fill: url(#spot); stroke: var(--accent); stroke-width: 1.5; }
.p, .cell { fill: var(--accent); }
.bar { fill: var(--muted); }
.caption { fill: var(--fg); font-size: 15px; } .caption .hl { fill: var(--accent); font-weight: 700; }
.hint { fill: var(--muted); font-size: 13px; }
.depth { fill: var(--muted); font-size: 14px; }
.grad { stroke: var(--muted); stroke-width: 1; opacity: .6; } .gradt { fill: var(--muted); font-size: 12px; }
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

class ModelFlow extends HTMLElement {
  connectedCallback() {
    if (this.svg) return;
    this.layers = (this.getAttribute("layers") || "1,3,5,7,10,13").split(",").map(Number);
    this.pos = +(this.getAttribute("active") ?? 13);  // highlighted layer, fractional while morphing
    const root = this.attachShadow({ mode: "open" });
    el("style", {}, root).textContent = CSS + CONTROLS_CSS;
    const wrap = document.createElement("div"); wrap.className = "wrap"; root.appendChild(wrap);
    this.svg = el("svg", { viewBox: `0 ${TOP} ${W} ${H - TOP}`, role: "img", "aria-label": "MuScriptor's layers; the map shows what the highlighted layer holds" }, wrap);
    this.build();
    this.tour = addControls(this, root, wrap);
    this.still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    new IntersectionObserver(([e]) => { this.visible = e.isIntersecting; this.kick(); }).observe(this);
    this.place(this.pos);
  }

  static get observedAttributes() { return ["active"]; }
  attributeChangedCallback(n, _, v) { if (n === "active" && this.svg) this.setLayer(+v); }

  setLayer(L) { this.pos = L; this.place(L); this.tour?.arrived(L); }
  pick(L) { this.dispatchEvent(new CustomEvent("layerpick", { detail: { layer: L }, bubbles: true, composed: true })); }
  morph(from, to, t) {  // slide the highlight between two map layers, eased
    const e = t < .5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
    this.place(from + (to - from) * e);
  }

  build() {
    const s = this.svg, defs = el("defs", {}, s);
    const g = el("linearGradient", { id: "spot", x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
    el("stop", { offset: 0, style: "stop-color: var(--accent); stop-opacity: .34" }, g);
    el("stop", { offset: 1, style: "stop-color: var(--accent); stop-opacity: .06" }, g);
    const f = el("filter", { id: "glow", x: "-50%", y: "-50%", width: "200%", height: "200%" }, defs);
    el("feGaussianBlur", { stdDeviation: 4, result: "b" }, f);
    const m = el("feMerge", {}, f); el("feMergeNode", { in: "b" }, m); el("feMergeNode", { in: "SourceGraphic" }, m);
    const mk = el("marker", { id: "head", viewBox: "0 0 10 10", refX: 8, refY: 5, markerWidth: 7, markerHeight: 7, orient: "auto-start-reverse" }, defs);
    el("path", { d: "M0 0 L10 5 L0 10 z", class: "arrow" }, mk);
    el("path", { class: "wire", d: `M${START} ${Y} H${END}` }, s);
    this.buildInputs(s);
    this.buildDecoder(s);
    this.buildOutputs(s);
    this.caption = el("text", { x: W / 2, y: 338, "text-anchor": "middle", class: "caption" }, s);
    this.depth = el("text", { x: W / 2, y: 364, "text-anchor": "middle", class: "depth" }, s);
    this.parts = el("g", { filter: "url(#glow)" }, s);
    this.flow = Array.from({ length: 22 }, (_, i) => ({ x: START + i * (END - START) / 22, dot: el("circle", { r: 2.6, class: "p" }, this.parts) }));
    this.reads = [];
  }

  buildInputs(s) {
    this.bars = Array.from({ length: 15 }, (_, i) => el("rect", { x: 22 + i * 5.6, width: 3, rx: 1.5, class: "bar" }, s));
    label(s, 62, 214, "audio", "title");
    el("rect", { x: 140, y: 96, width: 92, height: 84, rx: 6, class: "chip" }, s);
    this.cells = [];
    for (let c = 0; c < 9; c++) for (let r = 0; r < 8; r++)
      this.cells.push({ c, r, e: el("rect", { x: 145 + c * 9.4, y: 101 + r * 9.6, width: 8, height: 8.2, rx: 1.5, class: "cell" }, s) });
    label(s, 186, 214, "mel spectrogram", "title");
    el("rect", { x: 256, y: 96, width: 76, height: 84, rx: 6, class: "chip" }, s);  // prefix: the sound + its instrument
    for (let i = 0; i < 7; i++) el("rect", { x: 264 + i * 9, y: 104, width: 6, height: 34, rx: 1.5, class: "cell", opacity: .25 + .1 * (i % 3) }, s);
    el("rect", { x: 262, y: 148, width: 64, height: 24, rx: 12, class: "pill" }, s);
    this.inTok = label(s, 294, 165, INSTR[0], "tok mono");
    label(s, 294, 214, "prefix", "title");
  }

  buildDecoder(s) {
    this.spot = el("rect", { y: 70, width: BW + 12, height: 140, rx: 11, class: "spot", filter: "url(#glow)" }, s);
    this.blocks = [];
    for (let i = 0; i < BLOCKS; i++) {
      const x = bx(i), mapped = this.layers.includes(i);
      this.blocks.push(el("rect", { x, y: 76, width: BW, height: 128, rx: 8, class: `block${mapped ? " mapped" : ""}` }, s));
      el("line", { x1: x + 7, x2: x + BW - 7, y1: 108, y2: 108, class: "sub" }, s);  // attention | feed-forward
      el("line", { x1: x + 7, x2: x + BW - 7, y1: 172, y2: 172, class: "sub" }, s);
      label(s, x + BW / 2, 196, String(i), "mono");
    }
    this.taps = {};
    for (const L of this.layers) {
      const x = bx(L) + BW / 2;
      el("line", { x1: x, x2: x, y1: 204, y2: 236, class: "tapline" }, s);
      const t = el("circle", { cx: x, cy: 242, r: 7, class: "tap", tabindex: 0, role: "button", "aria-label": `map what layer ${L} holds` }, s);
      const pick = () => { this.tour?.stop(); this.pick(L); };
      t.addEventListener("click", pick);
      t.addEventListener("keydown", (e) => (e.key === "Enter" || e.key === " ") && pick());
      this.taps[L] = t;
    }
    label(s, bx(this.layers[0]) - 6, 247, "click a layer to map what it holds →", "hint", "end");
    el("line", { x1: bx(0), x2: bx(BLOCKS - 1) + BW, y1: 268, y2: 268, class: "grad", "marker-end": "url(#head)" }, s);  // depth: sound -> instrument
    label(s, bx(0), 284, "tight instrument clusters", "gradt", "start");
    label(s, bx(BLOCKS - 1) + BW, 284, "finer timbre detail", "gradt", "end");
  }

  buildOutputs(s) {
    el("rect", { x: 1036, y: 110, width: 34, height: 56, rx: 6, class: "chip" }, s); label(s, 1053, 186, "norm", "mono");
    el("rect", { x: 1080, y: 110, width: 34, height: 56, rx: 6, class: "chip" }, s); label(s, 1097, 186, "head", "mono");
    this.next = el("rect", { x: 1150, y: 120, width: 120, height: 36, rx: 8, class: "next" }, s);  // the command it writes next
    this.outTok = label(s, 1210, 143, INSTR[0], "tok mono");
  }

  place(pos) {  // highlight at a fractional layer position (between map layers while morphing)
    const L = Math.max(0, Math.min(BLOCKS - 1, pos)), x = bx(Math.floor(L)) + (L % 1) * (BW + GAP);
    this.spot.setAttribute("x", x - 6);
    this.blocks.forEach((b, i) => (b.style.fill = Math.abs(i - L) < .5 ? "color-mix(in srgb, var(--accent) 20%, var(--block))" : ""));
    const near = this.layers.reduce((a, b) => (Math.abs(b - pos) < Math.abs(a - pos) ? b : a));
    for (const [k, t] of Object.entries(this.taps)) t.classList.toggle("on", +k === near);
    this.caption.replaceChildren();
    const a = el("tspan", { class: "hl" }, this.caption); a.textContent = `The map shows what layer ${near} holds, `;
    const b = el("tspan", {}, this.caption); b.textContent = "read at the moment just before the model names the instrument.";
    this.depth.textContent = DEPTH[near] ?? "";
    this.activeX = bx(Math.round(L)) + BW / 2;
    if (this.still) this.paint(0);
  }

  kick() { if (!this.raf && this.visible && !this.still) this.raf = requestAnimationFrame((t) => this.tick(t)); }

  tick(now) {
    this.raf = null;
    if (!this.visible) return;
    const dt = Math.min(.05, (now - (this.last ?? now)) / 1000); this.last = now;
    this.paint(dt, now / 1000);
    this.raf = requestAnimationFrame((t) => this.tick(t));
  }

  paint(dt, t = 0) {
    const k = Math.floor(t / 2.8) % INSTR.length;  // the example instrument: prefix and output change together
    if (k !== this.instK) { this.instK = k; this.inTok.textContent = this.outTok.textContent = INSTR[k]; }
    this.bars.forEach((b, i) => { const h = 8 + 26 * Math.abs(Math.sin(t * 2.1 + i * .7) * Math.sin(t * .9 + i * .31)); b.setAttribute("y", Y - h / 2); b.setAttribute("height", h); });
    for (const { c, r, e } of this.cells) e.setAttribute("opacity", .08 + .8 * Math.max(0, Math.sin((c - t * 3.2) * .9 + r * 1.3) * Math.cos(r * .8 - t * .7)) ** 2);
    this.next.setAttribute("stroke-dashoffset", -t * 12);
    for (const p of this.flow) this.movePart(p, dt);
    this.reads = this.reads.filter((r) => { r.y += dt * 70; r.dot.setAttribute("cy", r.y); r.dot.setAttribute("opacity", 1 - (r.y - Y) / 110); if (r.y > 236) { r.dot.remove(); return false; } return true; });
  }

  movePart(p, dt) {
    const before = p.x;
    p.x += dt * 150;
    if (p.x > END) p.x = START;
    if (before < this.activeX && p.x >= this.activeX && this.reads.length < 10)  // the map reads the state here
      this.reads.push({ y: Y, dot: el("circle", { cx: this.activeX, cy: Y, r: 2.4, class: "p" }, this.parts) });
    const k = Math.min(1, Math.max(0, (p.x - X0) / (bx(BLOCKS - 1) + BW - X0)));
    p.dot.setAttribute("cx", p.x); p.dot.setAttribute("cy", Y + Math.sin(p.x * .05) * 1.5);
    p.dot.setAttribute("opacity", p.x < X0 ? .35 : .35 + .65 * k);
    p.dot.setAttribute("r", Math.abs(p.x - this.activeX) < BW / 2 ? 3.6 : 2.6);
  }
}

if (!customElements.get("model-flow")) customElements.define("model-flow", ModelFlow);
export { ModelFlow };
