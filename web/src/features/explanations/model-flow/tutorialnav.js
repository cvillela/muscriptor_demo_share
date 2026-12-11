// "◂ Previous" / "Next ▸" under a tutorial animation (<decode-flow>, <map-build>): one step back or forward.
export const NAV_CSS = `
.nav { display: flex; justify-content: space-between; gap: 8px; margin-top: 8px; }
.nav button { font: 600 13px var(--mf-font, inherit); color: var(--accent); background: transparent; border: 1px solid var(--accent);
  border-radius: 999px; padding: 5px 14px; cursor: pointer; }
.nav button:hover { filter: brightness(1.12); } .nav button:focus-visible { outline: 2px solid var(--fg); outline-offset: 2px; }
`;

export function addNav(root, onPrev, onNext) {
  const nav = document.createElement("div"); nav.className = "nav"; root.appendChild(nav);
  for (const [text, fn] of [["◂ Previous", onPrev], ["Next ▸", onNext]]) {
    const b = document.createElement("button"); b.textContent = text; b.onclick = fn; nav.appendChild(b);
  }
}
