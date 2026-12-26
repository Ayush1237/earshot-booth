// Earshot booth controller: screens, audio, ring, leaderboard and staff settings.
import { createSession, transition } from "./session.js";
import { STAGES } from "./schedule.js";
import { createStore, dayKey, cleanInitials } from "./board.js";
import { createAudio } from "./audio.js";
import { createRing } from "./ui/ring.js";

const $ = id => document.getElementById(id);
const IDLE_MS = 20000;
const GAP_MS = 550; // pause between an answer and the next cue
const CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const demoSeed = new URLSearchParams(location.search).get("demo");
const DEMO = demoSeed && /^\d+$/.test(demoSeed) ? { seed: Number(demoSeed), rounds: 0, log: [], t0: 0 } : null;
if (DEMO) {
  // The recorder calls syncFlash() once its recording is running.
  DEMO.syncFlash = () => new Promise(resolve => {
    const flash = document.createElement("div");
    flash.style.cssText = "position:fixed;inset:0;background:#ff00ff;z-index:99";
    document.body.append(flash);
    requestAnimationFrame(() => requestAnimationFrame(() => {
      DEMO.t0 = performance.now();
      setTimeout(() => { flash.remove(); resolve(); }, 400);
    }));
  });
  // Screen recordings don't show the mouse, so draw one.
  const cur = document.createElement("div");
  cur.style.cssText = "position:fixed;left:0;top:0;width:28px;height:28px;margin:-14px 0 0 -14px;border-radius:50%;border:3px solid #0f2236;background:rgba(255,255,255,.6);pointer-events:none;z-index:98;transition:transform .12s";
  document.body.append(cur);
  addEventListener("pointermove", e => { cur.style.left = e.clientX + "px"; cur.style.top = e.clientY + "px"; }, true);
  addEventListener("pointerdown", () => { cur.style.transform = "scale(.6)"; setTimeout(() => { cur.style.transform = ""; }, 140); }, true);
}

// ---------- settings and storage ----------
const SETTINGS_KEY = "earshot.settings";
const settings = Object.assign({ volume: 0.8, lengthS: 60 }, safeJSON(localStorage.getItem(SETTINGS_KEY)));
function safeJSON(s) { try { return JSON.parse(s) || {}; } catch { return {}; } }
const saveSettings = () => localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
const countKey = () => "earshot.count." + dayKey();
const bumpCount = () => localStorage.setItem(countKey(), String(Number(localStorage.getItem(countKey()) || 0) + 1));

const channel = "BroadcastChannel" in window ? new BroadcastChannel("earshot") : null;
const store = createStore({ storage: localStorage, channel, onStorage: h => addEventListener("storage", h) });

// ---------- audio (created on the first gesture, as browsers require) ----------
let audio = null;
async function ensureAudio() {
  if (!audio) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    audio = createAudio(new Ctx({ latencyHint: "interactive" }));
    if (DEMO) logAudio(audio);
    audio.setVolume(settings.volume);
  }
  await audio.resume();
  return audio;
}

// ---------- screens ----------
let screen = "attract";
let idleTimer = 0;
const timers = new Set();
const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); return t; };
const clearTimers = () => { timers.forEach(clearTimeout); timers.clear(); };

function go(event) {
  const next = transition(screen, event);
  if (next === screen && event !== "staffReset") return;
  if (event === "staffReset" || next === "attract") clearTimers();
  screen = next;
  document.body.dataset.screen = screen;
  armIdle();
  ENTER[screen]?.();
}
function armIdle() {
  clearTimeout(idleTimer);
  if (screen === "check" || screen === "results" || screen === "initials") idleTimer = setTimeout(() => {
    if (screen === "initials") saveInitials(); else go("idle");
  }, IDLE_MS);
}
addEventListener("pointerdown", armIdle, true);
addEventListener("keydown", armIdle, true);

const announce = text => { $("announce").textContent = text; };

// ---------- ring ----------
const ring = createRing($("ring"), { onPick: angle => onPick(angle) });

// ---------- board rendering ----------
let highlight = null; // {day, at} of the entry just saved
function renderBoard() {
  const day = dayKey();
  const list = $("board");
  const rows = store.load(day);
  list.textContent = "";
  if (!rows.length) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "No scores yet today. Be the first.";
    list.append(li);
    return;
  }
  for (const r of rows.slice(0, 8)) {
    const li = document.createElement("li");
    if (highlight && highlight.day === day && highlight.at === r.at) li.className = "you";
    const who = document.createElement("span"); who.className = "who"; who.textContent = r.initials;
    const pts = document.createElement("span"); pts.className = "pts"; pts.textContent = r.score.toLocaleString("en-US");
    li.append(who, pts);
    list.append(li);
  }
}
store.subscribe(day => { if (day === dayKey()) renderBoard(); });

// ---------- attract ----------
const ENTER = {};
ENTER.attract = () => {
  ring.setEnabled(false);
  ring.clearMarks();
  ring.setListening(true);
  $("countdown").textContent = "";
  renderBoard();
  $("btn-play").focus({ preventScroll: true });
  later(() => { highlight = null; renderBoard(); }, 10000);
};
$("btn-play").addEventListener("click", async () => { await ensureAudio(); go("start"); });

// ---------- headphone check ----------
let checkOrder = [], checkIndex = 0;
ENTER.check = () => {
  ring.setListening(false);
  checkOrder = Math.random() < 0.5 ? ["left", "right"] : ["right", "left"];
  checkIndex = 0;
  $("check-text").textContent = "You'll hear a chirp in one ear. Tap that side.";
  $("check-status").textContent = "";
  $("btn-left").focus({ preventScroll: true });
  later(playCheck, 500);
};
function playCheck() {
  if (screen !== "check") return;
  audio.playCheck(checkOrder[checkIndex]);
  later(() => { if (screen === "check") $("check-status").textContent = "Didn't hear it? It plays again."; }, 3000);
  later(playCheck, 4000 + checkIndex); // replays until answered; cancelled on screen change
}
function answerCheck(side) {
  if (screen !== "check") return;
  clearTimers();
  const want = checkOrder[checkIndex];
  if (side === want) {
    checkIndex++;
    if (checkIndex === checkOrder.length) {
      $("check-status").textContent = "Both ears work. Get ready.";
      later(() => go("checked"), 700);
      return;
    }
    $("check-status").textContent = "Good. One more.";
  } else {
    $("check-status").textContent = `That chirp was in your ${want} ear. If the headphones are on backwards, turn them around.`;
  }
  later(playCheck, 900);
}
$("btn-left").addEventListener("click", () => answerCheck("left"));
$("btn-right").addEventListener("click", () => answerCheck("right"));

// ---------- play ----------
let session = null, score = 0, raf = 0, waiting = false;

ENTER.play = () => {
  const seed = DEMO ? DEMO.seed + DEMO.rounds++ : (Date.now() ^ (Math.random() * 2 ** 32)) >>> 0;
  session = createSession({ seed, durationMs: settings.lengthS * 1000 });
  score = 0;
  $("hud-score").textContent = "0";
  $("hud-time").textContent = fmtTime(session.durationMs);
  ring.clearMarks();
  ring.setEnabled(false);
  showStage(1);
  // Countdown 3, 2, 1, then go.
  audio.countdown();
  ["3", "2", "1"].forEach((n, i) => later(() => { $("countdown").textContent = n; }, i * 600));
  later(() => {
    $("countdown").textContent = "";
    session.begin(performance.now());
    ring.focus();
    tick();
    nextTrial();
  }, 1800);
};

function fmtTime(ms) {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function showStage(n) {
  const st = STAGES[n - 1];
  $("stage-name").textContent = st.name;
  [...$("stage-steps").children].forEach((li, i) => {
    li.className = i + 1 < n ? "done" : i + 1 === n ? "now" : "";
  });
  $("play-hint").textContent = {
    1: "Sounds come only from ahead for now.",
    2: "Now from anywhere, including behind you.",
    3: "Shorter footsteps. Listen hard.",
    4: "A metal clink plays too. Ignore it, find the footsteps.",
  }[n];
}

function tick() {
  if (screen !== "play" || !session) return;
  const now = performance.now();
  $("hud-time").textContent = fmtTime(session.timeLeft(now));
  if (session.isOver(now)) { endRound(); return; }
  raf = requestAnimationFrame(tick);
}

function nextTrial() {
  if (screen !== "play") return;
  const trial = session.present(performance.now());
  if (!trial) { endRound(); return; }
  if (STAGES[trial.stage - 1] && $("stage-name").textContent !== STAGES[trial.stage - 1].name) showStage(trial.stage);
  audio.playCue(trial);
  ring.setListening(true);
  ring.setEnabled(true);
  waiting = true;
}

function onPick(angle) {
  if (screen !== "play" || !waiting) return;
  const res = session.answer(angle, performance.now());
  if (!res) return;
  waiting = false;
  ring.setEnabled(false);
  ring.setListening(false);
  ring.addMark(res);
  audio.feedback(res.grade);
  score += res.points;
  $("hud-score").textContent = score.toLocaleString("en-US");
  announce(`${res.error} degrees off${res.mixup ? ", front and back mixed up" : ""}. ${res.points} points.`);
  later(nextTrial, GAP_MS);
}

function endRound() {
  if (screen !== "play") return;
  cancelAnimationFrame(raf);
  waiting = false;
  ring.setEnabled(false);
  ring.setListening(false);
  audio.finish();
  bumpCount();
  go("timeUp");
}

// ---------- results ----------
const INSIGHT = {
  mixups: s => `You mixed up front and back ${s.mixups} times. That's the classic headphone illusion: from the front or from behind, a sound reaches both ears with the same timing, so your brain relies on small changes in tone. Sounds behind you are a little duller.`,
  "weak-back": s => `Sounds behind you were your weakest side, ${Math.round(s.byQuadrant.back.meanError)}° off on average.`,
  "weak-front": s => `Sounds ahead of you were your weakest side, ${Math.round(s.byQuadrant.front.meanError)}° off on average. Often that's sounds from behind heard as in front.`,
  "weak-left": s => `Your left side was weakest, ${Math.round(s.byQuadrant.left.meanError)}° off on average.`,
  "weak-right": s => `Your right side was weakest, ${Math.round(s.byQuadrant.right.meanError)}° off on average.`,
  sharp: s => `Sharp ears. Half your answers were within ${Math.round(s.medianError)}° of the sound.`,
  steady: s => `Half your answers were within ${Math.round(s.medianError)}°. No single blind spot stood out.`,
  none: () => "No answers this round. Put the headphones on and try again.",
};

let lastSummary = null;
ENTER.results = () => {
  const s = session.summary();
  lastSummary = s;
  ring.settle();
  $("res-score").textContent = s.total.toLocaleString("en-US");
  $("res-median").textContent = s.medianError == null ? "-" : `${Math.round(s.medianError)}°`;
  $("res-mixups").textContent = `${s.mixups} of ${s.trials}`;
  $("res-streak").textContent = String(s.bestStreak);
  $("res-insight").textContent = INSIGHT[s.insight](s);
  renderBoard();
  $("btn-done").focus({ preventScroll: true });
  announce(`Round over. ${s.total} points.`);
  if (s.total > 0 && store.qualifies(dayKey(), s.total)) go("qualified");
  else later(() => { if (screen === "results") go("done"); }, 30000);
};
$("btn-done").addEventListener("click", () => go("done"));

// ---------- initials ----------
let letters = [0, 0, 0], slotIndex = 0;
ENTER.initials = () => {
  letters = [0, 0, 0];
  slotIndex = 0;
  renderInitials();
  $("btn-save").focus({ preventScroll: true });
};
function renderInitials() {
  const box = $("initials");
  box.textContent = "";
  letters.forEach((li, i) => {
    const slot = document.createElement("div");
    slot.className = "slot" + (i === slotIndex ? " active" : "");
    const up = document.createElement("button");
    up.type = "button"; up.textContent = "▲"; up.setAttribute("aria-label", `Letter ${i + 1} up`);
    up.onclick = () => { slotIndex = i; letters[i] = (letters[i] + 1) % CHARS.length; renderInitials(); };
    const out = document.createElement("output");
    out.textContent = CHARS[li];
    out.onclick = () => { slotIndex = i; renderInitials(); };
    const down = document.createElement("button");
    down.type = "button"; down.textContent = "▼"; down.setAttribute("aria-label", `Letter ${i + 1} down`);
    down.onclick = () => { slotIndex = i; letters[i] = (letters[i] + CHARS.length - 1) % CHARS.length; renderInitials(); };
    slot.append(up, out, down);
    box.append(slot);
  });
}
function saveInitials() {
  if (screen !== "initials" || !lastSummary) return;
  const at = Date.now();
  const res = store.add(dayKey(), { initials: cleanInitials(letters.map(i => CHARS[i]).join("")), score: lastSummary.total, at });
  highlight = res.rank ? { day: dayKey(), at } : null;
  go("saved");
}
$("btn-save").addEventListener("click", saveInitials);
addEventListener("keydown", e => {
  if (screen === "initials" && !e.ctrlKey && !e.metaKey) {
    const ch = e.key.length === 1 ? e.key.toUpperCase() : "";
    if (ch && CHARS.includes(ch)) { letters[slotIndex] = CHARS.indexOf(ch); slotIndex = Math.min(2, slotIndex + 1); renderInitials(); e.preventDefault(); }
    else if (e.key === "Backspace") { slotIndex = Math.max(0, slotIndex - 1); renderInitials(); e.preventDefault(); }
    else if (e.key === "Enter") { saveInitials(); e.preventDefault(); }
  } else if (screen === "check" && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
    e.preventDefault(); answerCheck(e.key === "ArrowLeft" ? "left" : "right");
  } else if (screen === "attract" && (e.key === "Enter" || e.key === " ") && document.activeElement === document.body) {
    e.preventDefault(); $("btn-play").click();
  }
});

// ---------- staff panel ----------
const staff = $("staff");
function openStaff() {
  $("staff-volume").value = Math.round(settings.volume * 100);
  $("staff-length").value = String(settings.lengthS);
  $("staff-count").textContent = localStorage.getItem(countKey()) || "0";
  staff.showModal();
}
addEventListener("keydown", e => {
  if (e.ctrlKey && e.shiftKey && (e.key === "S" || e.key === "s")) { e.preventDefault(); openStaff(); }
});
$("staff-volume").addEventListener("input", e => {
  settings.volume = Number(e.target.value) / 100; saveSettings(); audio?.setVolume(settings.volume);
});
$("staff-length").addEventListener("change", e => { settings.lengthS = Number(e.target.value); saveSettings(); });
$("staff-test").addEventListener("click", async () => {
  const a = await ensureAudio(); a.playCheck("left"); setTimeout(() => a.playCheck("right"), 700);
});
$("staff-board").addEventListener("click", () => window.open("leaderboard.html", "earshot-board", "popup,width=900,height=700"));
$("staff-reset").addEventListener("click", () => {
  if (confirm("Clear today's leaderboard? This can't be undone.")) { store.reset(dayKey()); highlight = null; renderBoard(); }
});
staff.addEventListener("close", () => { if (screen !== "play") go("staffReset"); });

// ---------- offline cache ----------
if ("serviceWorker" in navigator && location.protocol !== "file:") {
  navigator.serviceWorker.register("sw.js").catch(() => {});
}

// Hooks for the automated booth tests (tools/soak.mjs). They only read state or press
// the same buttons a player would.
// Demo mode (?demo=SEED): fixed seeds, and a log of every sound with its page time, so the
// demo video's soundtrack can be rendered offline from the same engine and lined up with
// the screen recording. A magenta frame at load marks time zero for that alignment.
function logAudio(a) {
  for (const name of ["playCue", "playCheck", "feedback", "countdown", "finish"]) {
    const fn = a[name];
    a[name] = (...args) => { DEMO.log.push({ name, args, t: performance.now() - DEMO.t0 }); return fn(...args); };
  }
}

window.earshot = {
  screen: () => screen,
  pending: () => session?.pending() ?? null,
  pick: angle => onPick(angle),
  check: side => answerCheck(side),
  checkWant: () => checkOrder[checkIndex],
  summary: () => lastSummary,
  demoLog: () => (DEMO ? { t0: DEMO.t0, log: DEMO.log } : null),
  syncFlash: () => DEMO?.syncFlash(),
};

go("staffReset");
