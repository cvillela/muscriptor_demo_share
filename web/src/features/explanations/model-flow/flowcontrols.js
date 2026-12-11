// The title row of <model-flow> (name + architecture) and its buttons: "auto tour" (asks the map for layer 1, then each next layer once the map has
// arrived, looping until stopped), and two pop-ups: "Watch MuScriptor write" (<decode-flow>) and "How the map is made" (<map-build>).
import "./decodeflow.js";
import "./mapbuild.js";

export const CONTROLS_CSS = `
.wrap { position: relative; }
.tools { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px 16px; margin-bottom: 6px; }
.ttl { display: grid; gap: 1px; } .ttl b { color: var(--fg); font-size: 17px; font-weight: 600; letter-spacing: -.01em; }
.ttl span { color: var(--muted); font-size: 13px; }
.ttl small { color: var(--muted); font-family: var(--mf-mono, ui-monospace, monospace); font-size: 11px; letter-spacing: .02em; opacity: .85; }
.btns { display: flex; flex-wrap: wrap; gap: 8px; }
.tools button { font: 600 13px var(--mf-font, inherit); border-radius: 999px; padding: 6px 14px; cursor: pointer; }
.how { color: var(--ink); background: var(--accent); border: 0; }
.ghost { color: var(--accent); background: transparent; border: 1px solid var(--accent); }
.ghost.on { color: var(--ink); background: var(--accent); }
.tools button:hover { filter: brightness(1.12); } .tools button:focus-visible { outline: 2px solid var(--fg); outline-offset: 2px; }
dialog { width: min(980px, 94vw); padding: 22px 24px 18px; border: 1px solid var(--line); border-radius: 16px; color: var(--fg);
  background: color-mix(in srgb, var(--block) 92%, black); box-shadow: 0 24px 80px rgb(0 0 0 / .6); }
dialog::backdrop { background: rgb(0 0 0 / .55); backdrop-filter: blur(4px); }
.close { position: absolute; top: 12px; right: 14px; font: 20px/1 var(--mf-font, inherit); color: var(--muted); background: none; border: 0; cursor: pointer; }
.close:hover { color: var(--fg); }
`;

export function addControls(comp, root, wrap) {
  const bar = document.createElement("div"); bar.className = "tools"; wrap.prepend(bar);
  bar.innerHTML = `<div class="ttl"><b>Inside MuScriptor</b><small>causal Transformer language model</small></div><div class="btns"></div>`;
  const btns = bar.querySelector(".btns");
  const button = (text, cls) => { const b = document.createElement("button"); b.className = cls; b.textContent = text; btns.appendChild(b); return b; };
  const play = button("auto tour", "ghost");
  popup(root, button("Watch MuScriptor write ▸", "how"), "decode-flow");
  popup(root, button("How the map is made ▸", "how"), "map-build");
  return new LayerTour(comp, play);
}

function popup(root, button, tag) {  // a modal holding one animation; it plays while open
  const dlg = document.createElement("dialog"); root.appendChild(dlg);
  dlg.innerHTML = `<button class="close" aria-label="Close">×</button><${tag}></${tag}>`;
  const anim = dlg.querySelector(tag);
  button.onclick = () => { dlg.showModal(); anim.play(); };
  dlg.querySelector(".close").onclick = () => dlg.close();
  dlg.addEventListener("close", () => anim.stop());
  dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });  // click outside closes
}

class LayerTour {  // layer 1 upward, looping; waits for the map to arrive at each layer (comp.setLayer) before the next
  constructor(comp, button) {
    Object.assign(this, { comp, button, on: false });
    button.onclick = () => (this.on ? this.stop() : this.start());
  }

  start() { this.on = true; this.i = 0; this.button.classList.add("on"); this.button.setAttribute("aria-pressed", "true"); this.step(); }

  stop() {
    this.on = false; this.want = null;
    clearTimeout(this.timer); clearTimeout(this.fallback);
    this.button.classList.remove("on"); this.button.setAttribute("aria-pressed", "false");
  }

  step() {
    if (!this.on) return;
    const L = this.comp.layers[this.i % this.comp.layers.length];
    this.want = L;
    clearTimeout(this.fallback);
    this.fallback = setTimeout(() => this.comp.setLayer(L), 6000);  // nothing drives a map: move on by itself
    this.comp.pick(L);
  }

  arrived(L) {
    if (!this.on || L !== this.want) return;
    this.want = null; clearTimeout(this.fallback); this.i++;
    this.timer = setTimeout(() => this.step(), 1300);
  }
}
