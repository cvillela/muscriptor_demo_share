// <explore-help>: the extended "How to explore" card (opens on "The map"): tab "The map" (as <map-help>) and tab "Your tracks"
// (drag a ring, the four sound modes, their settings), each with a tiny looping SVG scene. Still under reduced motion.
const GESTURES = [["Scroll", "zoom in and out"], ["Drag", "turn the map around"], ["Right-drag or Shift + drag", "move it sideways"],
  ["Double-click", "fit every sound back in view"]];
const MAPITEMS = [["Points", "Each point is one instrument sound. Hover it to hear it (turn sound on first)."],
  ["Distance", "Sounds the model hears as alike sit close together; very different ones sit far apart."],
  ["Color", "Similar colors mean similar sounds, even far apart. The Color menu can also color by instrument family or group."],
  ["Layer", "Click a layer under Inside MuScriptor: the points glide to what that layer holds."],
  ["Two maps", "Two layouts of the same sounds: one keeps small neighbourhoods tight, the other shows broader families."],
  ["Re-center", "Brings the whole map back into view."]];

// a deterministic little map: three clusters of dots (viewBox 160 x 90)
const CL = [[34, 46, "#e879c9"], [118, 28, "#f2a64a"], [112, 68, "#7be36a"]];
function dots(dim = []) {
  let s = 7, out = "";
  const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  CL.forEach(([cx, cy, c], k) => { for (let i = 0; i < 26; i++) {
    const a = r() * 6.283, d = Math.sqrt(r()) * 15;
    out += `<circle cx="${(cx + Math.cos(a) * d * 1.3).toFixed(1)}" cy="${(cy + Math.sin(a) * d).toFixed(1)}" r="1.5" fill="${c}" opacity="${dim.includes(k) ? .15 : .75}"/>`; } });
  return out;
}
const ring = (inner = "") => `<g><circle r="5.5" fill="none" stroke="#fff" stroke-width="1.6"/><circle r="1.6" fill="#fff"/>${inner}</g>`;
const steps = (pts, dur, extra = "") => `<animateTransform attributeName="transform" type="translate" calcMode="discrete" dur="${dur}s" repeatCount="indefinite" values="${pts.map((p) => p.join(" ")).join(";")}" ${extra}/>`;
let uid = 0;  // unique ids for the SMIL pulses (each restarts itself after a pause)
const pulse = (x, y, c, begin, dur = 2) => { const id = `pl${uid++}`, again = `${begin}s;${id}.end+${(dur - .6).toFixed(1)}s`;
  return `<circle cx="${x}" cy="${y}" r="2" fill="none" stroke="${c}" stroke-width="1.2" opacity="0">
  <animate id="${id}" attributeName="r" values="2;9" dur=".6s" begin="${again}"/><animate attributeName="opacity" values=".9;0" dur=".6s" begin="${again}"/></circle>`; };

const SCENES = {
  drag: () => `${dots()}<g>${ring()}<animateTransform attributeName="transform" type="translate" dur="3.2s" repeatCount="indefinite"
    values="34 46;34 46;118 28;118 28" keyTimes="0;.25;.7;1" calcMode="spline" keySplines="0 0 1 1;.4 0 .2 1;0 0 1 1"/>
    <path d="M7 5l9 5-4 1.2 2.6 4.5-1.6.9-2.6-4.5-3 2.8z" fill="#fff" stroke="#0b0d12" stroke-width=".8" transform="translate(2 2) scale(.9)"/></g>`,
  fixed: () => `${dots()}<g transform="translate(34 46)">${ring()}</g>${[0, .5, 1, 1.5].map((b) => pulse(34, 46, "#39f2ae", b)).join("")}`,
  ab: () => `${dots()}<polyline points="34,46 58,44 80,38 100,32 118,28" fill="none" stroke="#39f2ae" stroke-width="1.2" stroke-dasharray="3 3"/>
    <text x="22" y="62" class="lbl">A</text><text x="124" y="20" class="lbl">B</text>
    <g>${ring()}${steps([[34, 46], [58, 44], [80, 38], [100, 32], [118, 28], [118, 28]], 4)}</g>`,
  random: () => `${dots([0])}<ellipse cx="118" cy="28" rx="24" ry="17" class="zone"/><ellipse cx="112" cy="68" rx="24" ry="17" class="zone"/>
    ${[[108, 24, 0], [126, 33, .4], [104, 70, .8], [121, 64, 1.2], [114, 22, 1.6], [99, 66, 2]].map(([x, y, b]) => pulse(x, y, "#fff", b, 2.4)).join("")}`,
  walk: () => `${dots()}<g>${ring()}${steps([[106, 66], [112, 70], [118, 64], [114, 58], [108, 62], [102, 70]], 4.8)}</g>`,
  step: () => `${dots()}<g>${ring()}${steps([[106, 66], [112, 70], [118, 64], [114, 58]], 3.2)}</g>
    <g transform="translate(10 82)"><line x1="0" y1="0" x2="140" y2="0" stroke="#4a525e"/>${[0, 35, 70, 105, 140].map((x) => `<line x1="${x}" y1="-4" x2="${x}" y2="4" stroke="#8a93a0"/>`).join("")}
    <circle r="2.4" fill="#39f2ae"><animate attributeName="cx" values="0;140" dur="3.2s" repeatCount="indefinite"/></circle></g>`,
  wander: () => `<g transform="translate(0 0) scale(.5)">${dots()}<g>${ring()}${steps([[106, 66], [110, 69], [113, 66], [110, 62]], 3.2)}</g><text x="14" y="172" class="lbl big">low: closest</text></g>
    <g transform="translate(80 0) scale(.5)">${dots()}<g>${ring()}${steps([[106, 66], [122, 58], [96, 72], [118, 74]], 3.2)}</g><text x="14" y="172" class="lbl big">high: bigger jumps</text></g>
    <line x1="80" y1="6" x2="80" y2="84" stroke="#2a3242"/>`,
  only: () => `${dots([0, 1])}<ellipse cx="112" cy="68" rx="24" ry="17" class="zone"/><g>${ring()}${steps([[104, 64], [114, 72], [120, 62], [108, 70]], 3.2)}</g>
    <text x="10" y="14" class="lbl">only: synths</text>`,
};
const TRACKS = [
  ["drag", "Drag a ring", "Each ring on the map is one track of the song. Drag it to another sound: from the next note on, the track plays with that sound."],
  ["fixed", "Fixed", "The track keeps one sound for the whole song. This is where every track starts."],
  ["ab", "A to B", "Pick a second sound, B. While the song plays, the track moves from its sound (A) to B one step at a time, through sounds that sit in between."],
  ["random", "Random", "Every bar is played by a different random sound from the groups you allow."],
  ["walk", "Walk", "The track wanders on its own from sound to neighbouring sound, so its timbre keeps drifting while the song plays."],
  ["step", "Step every", "How often the sound moves on: here one step per bar. Shorter means faster changes."],
  ["wander", "Wander", "How free each step is. Low: always the closest neighbour, a smooth drift. High: any sound nearby, bigger jumps."],
  ["only", "Only from", "Limits a track to the instrument groups you pick, for A to B, Random and Walk. Empty means the whole map."],
];
const OTHER = [["M and S", "Mute or solo a track."], ["Original and MuScriptor", "The slider blends the recording with the re-voiced tracks."],
  ["Duplicate track", "Plays the same notes with a second sound, with its own ring."], ["Back to original", "Returns the track to the sound MuScriptor chose for it."]];

const CSS = `
:host { --accent: var(--mf-accent, #39f2ae); --btn: var(--help-color, #b18cff); --fg: #e8ecf1; --muted: #8a93a0; --line: #2a3242;
  position: relative; display: inline-block; font-family: var(--mf-font, inherit); }
.open { font: 500 13px var(--mf-font, inherit); color: var(--btn); background: rgba(11,13,18,.66); border: 1px solid var(--btn);
  border-radius: 999px; height: 30px; padding: 0 12px; cursor: pointer; backdrop-filter: blur(8px); }
button:focus-visible, [role=tab]:focus-visible { outline: 2px solid var(--fg); outline-offset: 2px; }
.card { position: absolute; top: calc(100% + 8px); right: 0; width: min(600px, 92vw); max-height: min(78vh, 820px); overflow: auto; padding: 14px 18px 16px;
  border: 1px solid var(--line); border-radius: 14px; background: rgba(17,20,27,.97); color: var(--fg); box-shadow: 0 18px 50px rgb(0 0 0 / .55); z-index: 50;
  scrollbar-width: thin; scrollbar-color: #2a303a transparent; }
.card[hidden] { display: none; }
.tabs { display: flex; gap: 4px; margin: 0 0 14px; border-bottom: 1px solid var(--line) }
[role=tab] { font: 500 14px var(--mf-font, inherit); color: var(--muted); background: none; border: 0; padding: 6px 10px 9px; cursor: pointer; border-bottom: 2px solid transparent; margin-bottom: -1px }
[role=tab][aria-selected=true] { color: var(--fg); border-color: var(--accent) }
h3 { margin: 4px 0 8px; font-size: 13px; color: var(--muted); font-weight: 500 }
.g { display: grid; grid-template-columns: auto 1fr; gap: 6px 12px; font-size: 13.5px; margin-bottom: 14px } .g b { font-weight: 600 } .g span { color: var(--muted) }
dl { margin: 0; display: grid; grid-template-columns: auto 1fr; gap: 7px 14px; font-size: 13.5px } dt { font-weight: 600 } dd { margin: 0; color: var(--muted); line-height: 1.45 }
.items { display: grid; grid-template-columns: 1fr 1fr; gap: 12px 16px; margin-bottom: 16px }
.item svg { width: 100%; aspect-ratio: 16 / 9; display: block; border-radius: 8px; background: #0b0d12; border: 1px solid var(--line) }
.item b { display: block; margin: 7px 0 2px; font-size: 14px; font-weight: 600 } .item p { margin: 0; color: var(--muted); font-size: 13px; line-height: 1.45 }
.lbl { fill: #c3cad3; font: 600 9px var(--mf-font, sans-serif) } .big { font-size: 15px } .zone { fill: rgba(57,242,174,.06); stroke: #39f2ae; stroke-width: .8; stroke-dasharray: 2 2 }
.x { position: absolute; top: 8px; right: 10px; font-size: 18px; line-height: 1; color: var(--muted); background: none; border: 0; cursor: pointer }
`;

class ExploreHelp extends HTMLElement {
  connectedCallback() {
    if (this.card) return;
    const root = this.attachShadow({ mode: "open" });
    const map = `<h3>Move around</h3><div class="g">${GESTURES.map(([a, b]) => `<b>${a}</b><span>${b}</span>`).join("")}</div>
      <h3>What you see</h3><dl>${MAPITEMS.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>`;
    const tracks = `<div class="items">${TRACKS.map(([id, t, p]) => `<div class="item"><svg viewBox="0 0 160 90" aria-hidden="true">${SCENES[id]()}</svg><b>${t}</b><p>${p}</p></div>`).join("")}</div>
      <h3>Also on each track</h3><dl>${OTHER.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("")}</dl>`;
    root.innerHTML = `<style>${CSS}</style><button class="open" aria-expanded="false">How to explore</button>
      <div class="card" hidden role="dialog" aria-label="How to explore"><button class="x" aria-label="Close">×</button>
      <div class="tabs" role="tablist"><button role="tab" aria-selected="true" data-t="map">The map</button><button role="tab" aria-selected="false" data-t="tracks">Your tracks</button></div>
      <div data-p="map">${map}</div><div data-p="tracks" hidden>${tracks}</div></div>`;
    this.card = root.querySelector(".card");
    const open = root.querySelector(".open");
    const set = (on) => { this.card.hidden = !on; open.setAttribute("aria-expanded", on); };
    open.onclick = () => set(this.card.hidden);
    root.querySelector(".x").onclick = () => set(false);
    root.querySelector(".tabs").onclick = (e) => { const t = e.target.closest("[role=tab]"); if (!t) return;
      root.querySelectorAll("[role=tab]").forEach((b) => b.setAttribute("aria-selected", b === t));
      root.querySelectorAll("[data-p]").forEach((p) => (p.hidden = p.dataset.p !== t.dataset.t)); };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) root.querySelectorAll("svg").forEach((s) => s.pauseAnimations());
    addEventListener("keydown", (e) => e.code === "Escape" && set(false));
    addEventListener("pointerdown", (e) => { if (!e.composedPath().includes(this)) set(false); });
  }
}
if (!customElements.get("explore-help")) customElements.define("explore-help", ExploreHelp);
