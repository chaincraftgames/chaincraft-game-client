// The playtest shell page: one iframe per seat (as chaincraft-web's playtest does) and a live event log.

import type { LaunchMode } from "@chaincraftgames/client-launch";

export interface ShellSeat {
  label: string;
  /** Carries the seat's token. */
  url: string;
}

export interface ShellInfo {
  title: string;
  mode: LaunchMode;
  /** Origin of the client, allowed as a frame source. */
  clientOrigin: string;
  seats: ShellSeat[];
}

const escapeHtml = (text: string): string =>
  text.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

// Safe inside <script>: no "</script>" or "<!--" can be formed.
const jsonForScript = (value: unknown): string => JSON.stringify(value).replace(/</g, "\\u003c");

export function shellCsp(info: ShellInfo, nonce: string): string {
  return [
    "default-src 'none'",
    `script-src 'nonce-${nonce}'`,
    `style-src 'nonce-${nonce}'`,
    "connect-src 'self'",
    `frame-src ${info.clientOrigin}`,
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
}

const STYLE = `
* { box-sizing: border-box; }
body { margin: 0; font: 14px/1.4 system-ui, sans-serif; background: #111; color: #ddd; display: flex; flex-direction: column; height: 100vh; }
header { padding: 8px 12px; display: flex; gap: 12px; align-items: baseline; border-bottom: 1px solid #333; }
header h1 { font-size: 15px; margin: 0; }
header .meta { color: #999; }
main { flex: 1; display: grid; grid-template-columns: minmax(0, 1fr) 320px; min-height: 0; }
#stage { display: flex; flex-direction: column; gap: 8px; padding: 8px; min-height: 0; }
#chips { display: flex; flex-wrap: wrap; gap: 6px; }
#chips button { background: #222; color: #ddd; border: 1px solid #444; border-radius: 4px; padding: 3px 10px; cursor: pointer; }
#chips button[aria-pressed="true"] { background: #2d4f7c; border-color: #4a7bbf; }
#grid { position: relative; flex: 1; display: grid; grid-auto-rows: minmax(0, 1fr); gap: 8px; min-height: 0; }
.seat { display: flex; flex-direction: column; min-height: 0; border: 1px solid #333; border-radius: 6px; overflow: hidden; background: #000; }
.seat.off { position: absolute; left: -10000px; top: 0; width: 800px; height: 600px; }
.seat .head { display: flex; justify-content: space-between; padding: 4px 10px; background: #1b1b1b; }
.seat .head a { color: #8ab4f8; }
.seat iframe { flex: 1; width: 100%; min-height: 0; border: 0; background: #fff; }
.seat .play { padding: 16px; }
aside { border-left: 1px solid #333; display: flex; flex-direction: column; min-height: 0; }
aside h2 { font-size: 13px; margin: 0; padding: 8px 12px; border-bottom: 1px solid #333; }
#status { color: #999; font-weight: normal; }
#log { list-style: none; margin: 0; padding: 0; overflow: auto; flex: 1; font: 12px/1.4 ui-monospace, monospace; }
#log li { padding: 4px 12px; border-bottom: 1px solid #222; }
#log li.leak { background: #4a1010; color: #ffb4b4; }
#log time { color: #777; margin-right: 6px; }
`;

const SCRIPT = `
const data = JSON.parse(document.getElementById("data").textContent);
const seats = data.seats;
const framed = data.mode === "playtest";
const grid = document.getElementById("grid");
const chips = document.getElementById("chips");
let visible = new Set(seats.length <= 4 ? seats.map((_, i) => i) : [0]);

// Every iframe stays mounted: removing one would reload the client and drop its connection.
const sections = seats.map((seat, i) => {
  const section = document.createElement("section");
  section.className = "seat";
  const head = document.createElement("div");
  head.className = "head";
  const label = document.createElement("span");
  label.textContent = seat.label;
  const open = document.createElement("a");
  open.href = seat.url;
  open.target = "_blank";
  open.rel = "noopener noreferrer";
  open.textContent = framed ? "Open in tab" : "Open";
  open.title = framed ? "Opens a second connection for this seat" : "Play mode launches top-level, as on the platform";
  head.append(label, open);
  section.append(head);
  if (framed) {
    const frame = document.createElement("iframe");
    frame.src = seat.url;
    frame.title = seat.label;
    frame.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms");
    frame.allow = "fullscreen; autoplay; clipboard-write";
    frame.referrerPolicy = "no-referrer";
    section.append(frame);
  } else {
    const note = document.createElement("p");
    note.className = "play";
    note.textContent = "Play mode is not framed. Open the seat in its own tab.";
    section.append(note);
  }
  grid.append(section);
  return section;
});

const pick = (i, add) => {
  if (!add) visible = new Set([i]);
  else if (visible.has(i) && visible.size > 1) visible.delete(i);
  else visible.add(i);
  render();
};

const chipButtons = [];
if (seats.length > 1 && framed) {
  seats.forEach((seat, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = seat.label;
    b.title = "Click to show only this seat. Cmd/Shift-click to add or remove it.";
    if (i < 9) b.setAttribute("aria-keyshortcuts", String(i + 1));
    b.addEventListener("click", (e) => pick(i, e.metaKey || e.shiftKey));
    chips.append(b);
    chipButtons.push(b);
  });
  const all = document.createElement("button");
  all.type = "button";
  all.textContent = "All";
  all.addEventListener("click", () => { visible = new Set(seats.map((_, i) => i)); render(); });
  chips.append(all);
  chipButtons.push(all);
}

function render() {
  if (!framed) visible = new Set(seats.map((_, i) => i));
  const n = visible.size;
  const cols = n <= 1 ? 1 : n <= 4 ? 2 : Math.ceil(Math.sqrt(n));
  grid.style.gridTemplateColumns = "repeat(" + cols + ", minmax(0, 1fr))";
  sections.forEach((s, i) => {
    const on = visible.has(i);
    s.classList.toggle("off", !on);
    s.setAttribute("aria-hidden", String(!on));
    const frame = s.querySelector("iframe");
    if (frame) frame.tabIndex = on ? 0 : -1;
  });
  chipButtons.forEach((b, i) => b.setAttribute("aria-pressed", String(i < seats.length ? visible.has(i) : n === seats.length)));
}
render();

// Number keys pick a seat while the shell has focus; inside an iframe, keys go to the client.
window.addEventListener("keydown", (e) => {
  if (!framed || e.metaKey || e.ctrlKey || e.altKey) return;
  const i = Number(e.key) - 1;
  if (i >= 0 && i < seats.length) pick(i, e.shiftKey);
});

const log = document.getElementById("log");
const statusEl = document.getElementById("status");
const events = new EventSource("/events");
events.onopen = () => { statusEl.textContent = "live"; };
events.onerror = () => { statusEl.textContent = "launcher stopped"; };
events.onmessage = (m) => {
  const e = JSON.parse(m.data);
  const li = document.createElement("li");
  if (e.leak) li.className = "leak";
  const time = document.createElement("time");
  time.textContent = new Date(e.at).toLocaleTimeString();
  li.append(time, document.createTextNode(e.text));
  log.prepend(li);
};
`;

export function renderShell(info: ShellInfo, nonce: string): string {
  const seats = info.seats.length === 1 ? "1 seat" : `${info.seats.length} seats`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="referrer" content="no-referrer">
<title>${escapeHtml(info.title)} · dev launcher</title>
<style nonce="${nonce}">${STYLE}</style>
</head>
<body>
<header><h1>${escapeHtml(info.title)}</h1><span class="meta">${info.mode} · ${seats} · chaincraft-dev-launcher</span></header>
<main>
<div id="stage"><div id="chips" role="group" aria-label="Visible seats"></div><div id="grid"></div></div>
<aside><h2>Events <span id="status">connecting</span></h2><ul id="log"></ul></aside>
</main>
<script id="data" type="application/json">${jsonForScript({ mode: info.mode, seats: info.seats })}</script>
<script nonce="${nonce}">${SCRIPT}</script>
</body>
</html>`;
}
