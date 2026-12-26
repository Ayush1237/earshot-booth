// Second-monitor leaderboard. Updates live from the game window through a
// BroadcastChannel and storage events, so it needs no network.
import { createStore, dayKey } from "./board.js";

const channel = "BroadcastChannel" in window ? new BroadcastChannel("earshot") : null;
const store = createStore({ storage: localStorage, channel, onStorage: h => addEventListener("storage", h) });
const list = document.getElementById("board");
let known = new Set();
let shownDay = null;

function render() {
  const day = dayKey();
  if (day !== shownDay) { known = new Set(); shownDay = day; }
  document.getElementById("lb-date").textContent = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  const rows = store.load(day);
  list.textContent = "";
  if (!rows.length) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "No scores yet today.";
    list.append(li);
  }
  const first = known.size === 0;
  for (const r of rows) {
    const li = document.createElement("li");
    const id = `${r.at}:${r.initials}`;
    if (!first && !known.has(id)) li.className = "new";
    known.add(id);
    const who = document.createElement("span"); who.className = "who"; who.textContent = r.initials;
    const pts = document.createElement("span"); pts.className = "pts"; pts.textContent = r.score.toLocaleString("en-US");
    li.append(who, pts);
    list.append(li);
  }
}
store.subscribe(render);
setInterval(render, 60000); // roll over at midnight
render();
