#!/usr/bin/env node
// Records the demo video: a scripted round in Chrome, the game's real sounds rendered
// offline from the same audio engine and lined up with the picture, plus captions.
//   node tools/record-demo.mjs        -> out/earshot-demo.mp4
// The input is scripted (a seeded player with human-like timing and errors). The video
// says so on screen. Every sound and every screen is the game's real output.
import { chromium } from "playwright-core";
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { makeRng } from "../js/schedule.js";
import { mirrorFrontBack, absError, wrapDeg } from "../js/angles.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "out");
const PORT = 8091;
const W = 1920, H = 1080;
const SEED = 2027;

await fs.mkdir(OUT, { recursive: true });
for (const f of await fs.readdir(OUT)) if (f.endsWith(".webm")) await fs.rm(path.join(OUT, f));
const server = spawn(process.execPath, [path.join(ROOT, "tools", "serve.mjs"), String(PORT)], { stdio: "ignore" });
await new Promise(r => setTimeout(r, 600));

const browser = await chromium.launch({ channel: process.env.CHROME_PATH ? undefined : "chrome", executablePath: process.env.CHROME_PATH || undefined, args: ["--autoplay-policy=no-user-gesture-required"] });
const context = await browser.newContext({ viewport: { width: W, height: H }, recordVideo: { dir: OUT, size: { width: W, height: H } } });
await context.addInitScript(() => localStorage.setItem("earshot.settings", JSON.stringify({ volume: 0.8, lengthS: 60 })));

const page = await context.newPage();
await page.goto(`http://127.0.0.1:${PORT}/?demo=${SEED}`);
const now = () => page.evaluate(() => performance.now());
const marks = {}; // caption cues in page time
const rng = makeRng(99);
const gauss = () => { let u = 0, v = 0; while (!u) u = rng(); while (!v) v = rng(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const sleep = ms => page.waitForTimeout(ms);

async function moveClick(x, y) {
  await page.mouse.move(x, y, { steps: 14 });
  await sleep(60);
  await page.mouse.click(x, y);
}
const center = async sel => { const b = await page.locator(sel).boundingBox(); return [b.x + b.width / 2, b.y + b.height / 2]; };

await page.mouse.move(W * 0.15, H * 0.8);
await sleep(2500); // let the recorder settle, then mark time zero
await page.evaluate(() => window.earshot.syncFlash());
await sleep(4500);
marks.play = await now();
await moveClick(...await center("#btn-play"));
await page.waitForFunction(() => window.earshot.screen() === "check");
for (let k = 0; k < 2; k++) {
  await page.waitForFunction(() => !!window.earshot.checkWant());
  await sleep(1200);
  const want = await page.evaluate(() => window.earshot.checkWant());
  await moveClick(...await center(want === "left" ? "#btn-left" : "#btn-right"));
}
await page.waitForFunction(() => window.earshot.screen() === "play");
await page.waitForFunction(() => window.earshot.pending() !== null, null, { timeout: 8000 });
const box = await page.locator("#ring").boundingBox();
const cx = box.x + box.width / 2, cy = box.y + box.height / 2, rr = box.width * 0.36;
let firstMixup = null, seen = -1;
while (await page.evaluate(() => window.earshot.screen()) === "play") {
  const t = await page.evaluate(() => window.earshot.pending());
  if (!t || t.index === seen) { await sleep(30); continue; }
  seen = t.index;
  // A plausible player: better ahead than behind, some front/back mix-ups, one decoy grab.
  const spread = [0, 9, 13, 16, 19][t.stage];
  let guess = t.azimuth + gauss() * spread;
  const canMix = absError(mirrorFrontBack(t.azimuth), t.azimuth) > 60;
  const r = rng();
  if (t.stage >= 2 && canMix && r < (t.stage === 2 ? 0.22 : 0.12)) {
    guess = mirrorFrontBack(t.azimuth) + gauss() * 10;
    if (firstMixup === null) firstMixup = await now();
  } else if (t.stage === 4 && t.decoyAzimuth != null && r > 0.92) guess = t.decoyAzimuth + gauss() * 8;
  guess = wrapDeg(guess);
  await sleep(650 + rng() * 700);
  if (await page.evaluate(() => window.earshot.screen()) !== "play") break;
  const a = guess * Math.PI / 180;
  await moveClick(cx + rr * Math.sin(a), cy - rr * Math.cos(a));
}
marks.results = await now();
await sleep(6500);
let lbPage = null, lbStart = 0, saveAt = 0;
if (await page.evaluate(() => window.earshot.screen()) === "initials") {
  marks.initials = await now();
  // Open the second-monitor board (recorded as its own clip) before saving.
  lbPage = await context.newPage();
  lbStart = Date.now();
  await lbPage.goto(`http://127.0.0.1:${PORT}/leaderboard.html`);
  await page.bringToFront();
  await sleep(800);
  for (const ch of "ACE") { await page.keyboard.press(ch); await sleep(450); }
  await sleep(600);
  saveAt = Date.now();
  await moveClick(...await center("#btn-save"));
} else {
  await moveClick(...await center("#btn-done"));
}
await page.waitForFunction(() => window.earshot.screen() === "attract");
marks.board = await now();
await sleep(3500);
marks.staff = await now();
await page.keyboard.press("Control+Shift+S");
await sleep(3500);
await page.keyboard.press("Escape");
await sleep(1500);
marks.end = await now();

const demo = await page.evaluate(() => window.earshot.demoLog());
const summary = await page.evaluate(() => window.earshot.summary());
const mainVideo = await page.video().path();
const lbVideo = lbPage ? await lbPage.video().path() : null;
await page.close();
if (lbPage) await lbPage.close();

// ---- render the soundtrack offline from the logged sound calls ----
const durS = (marks.end - demo.t0) / 1000 + 1;
const render = await browser.newPage();
await render.goto(`http://127.0.0.1:${PORT}/leaderboard.html`);
const b64 = await render.evaluate(async ({ log, durS }) => {
  const { createAudio } = await import("/js/audio.js");
  const SR = 44100;
  const ctx = new OfflineAudioContext(2, Math.ceil(SR * durS), SR);
  const a = createAudio(ctx);
  a.setVolume(0.8);
  const offset = { playCue: 0.03, playCheck: 0.03, feedback: 0.01, countdown: 0.05, finish: 0.02 };
  for (const e of log) a[e.name](...e.args, e.t / 1000 + offset[e.name]);
  const buf = await ctx.startRendering();
  const L = buf.getChannelData(0), R = buf.getChannelData(1);
  const pcm = new Int16Array(L.length * 2);
  for (let i = 0; i < L.length; i++) {
    pcm[2 * i] = Math.max(-1, Math.min(1, L[i])) * 32767;
    pcm[2 * i + 1] = Math.max(-1, Math.min(1, R[i])) * 32767;
  }
  let s = ""; const u8 = new Uint8Array(pcm.buffer);
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return btoa(s);
}, { log: demo.log, durS });
await browser.close();
server.kill();

const pcm = Buffer.from(b64, "base64");
const wav = Buffer.alloc(44 + pcm.length);
wav.write("RIFF", 0); wav.writeUInt32LE(36 + pcm.length, 4); wav.write("WAVE", 8); wav.write("fmt ", 12);
wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(2, 22); wav.writeUInt32LE(44100, 24);
wav.writeUInt32LE(44100 * 4, 28); wav.writeUInt16LE(4, 32); wav.writeUInt16LE(16, 34); wav.write("data", 36); wav.writeUInt32LE(pcm.length, 40);
pcm.copy(wav, 44);
const wavPath = path.join(OUT, "soundtrack.wav");
await fs.writeFile(wavPath, wav);

// ---- find the magenta sync frame in the recording ----
const probe = execFileSync("ffmpeg", ["-hide_banner", "-i", mainVideo, "-t", "20", "-vf", "scale=8:8,format=rgb24", "-f", "rawvideo", "-"], { maxBuffer: 1 << 26, stdio: ["ignore", "pipe", "ignore"] });
const fpsOut = execFileSync("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=r_frame_rate", "-of", "csv=p=0", mainVideo]).toString().trim();
const [fn, fd] = fpsOut.split("/").map(Number);
const fps = fn / (fd || 1);
let v0 = null;
for (let f = 0; f * 192 < probe.length; f++) {
  const px = probe.subarray(f * 192 + 27 * 3, f * 192 + 27 * 3 + 3); // a pixel near the middle
  if (px[0] > 200 && px[1] < 60 && px[2] > 200) { v0 = f / fps; break; }
}
if (v0 === null) throw new Error("sync frame not found");
const start = v0 + 0.5; // cut the flash
const toVideo = pt => (pt - demo.t0) / 1000 + v0 - start;
const endT = toVideo(marks.end);

// ---- captions ----
const cueTimes = demo.log.filter(e => e.name === "playCue");
const stageAt = st => { const e = cueTimes.find(c => c.args[0].stage === st); return e ? toVideo(demo.t0 + e.t) : null; };
const countdownAt = toVideo(demo.t0 + demo.log.find(e => e.name === "countdown").t);
const caps = [
  [0.2, 4.3, "Earshot: a 60-second headphone game for an esports booth"],
  [0.2, 6.5, "Scripted demo player. Every sound and screen is the game's real output.", "small"],
  [toVideo(marks.play) + 0.6, countdownAt, "Headphone check: a chirp in one ear. Tap that side."],
  [countdownAt, stageAt(1) + 4, "Footsteps play from around your head. Point to where you heard them."],
  [stageAt(2), stageAt(2) + 4.5, "Stage 2: now from anywhere, including behind you"],
  firstMixup ? [toVideo(firstMixup) + 0.9, toVideo(firstMixup) + 5, "Dotted arc: a front/back mix-up, the classic headphone illusion"] : null,
  stageAt(3) ? [stageAt(3), stageAt(3) + 4, "Stage 3: shorter footsteps"] : null,
  stageAt(4) ? [stageAt(4), stageAt(4) + 4.5, "Stage 4: a metal clink plays too. Find the footsteps."] : null,
  [toVideo(marks.results) + 0.4, toVideo(marks.results) + 6.2, "The hearing map: every answer in its own ring, outside in"],
  marks.initials ? [toVideo(marks.initials) + 0.3, toVideo(marks.board), "Top scores go on today's board. Three letters, no accounts."] : null,
  [toVideo(marks.board), toVideo(marks.staff), "Back to the start, ready for the next fan"],
  [toVideo(marks.staff) + 0.2, endT, "Staff panel: volume, round length, clear the board"],
].filter(Boolean);
// One caption at a time: trim the earlier caption if it has been up 2.5 s, else delay the later one.
const main = caps.filter(c => c[3] !== "small").sort((x, y) => x[0] - y[0]);
for (let i = 1; i < main.length; i++) {
  const prev = main[i - 1], cur = main[i];
  if (cur[0] < prev[1]) {
    if (cur[0] - prev[0] >= 2.5) prev[1] = cur[0] - 0.05;
    else { const len = cur[1] - cur[0]; cur[0] = prev[1] + 0.05; cur[1] = Math.max(cur[1], cur[0] + Math.min(len, 3.5)); }
  }
}
caps.splice(0, caps.length, ...main, ...caps.filter(c => c[3] === "small"));
const ts = s => { s = Math.max(0, s); const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = (s % 60).toFixed(2); return `${h}:${String(m).padStart(2, "0")}:${x.padStart(5, "0")}`; };
const ass = `[Script Info]
ScriptType: v4.00+
PlayResX: ${W}
PlayResY: ${H}

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: cap,Segoe UI,40,&H00F6F3EE,&H00F6F3EE,&H00362210,&HE0362210,1,0,0,0,100,100,0,0,3,18,0,2,80,80,46,1
Style: top,Segoe UI,40,&H00F6F3EE,&H00F6F3EE,&H00362210,&HE0362210,1,0,0,0,100,100,0,0,3,18,0,8,80,80,40,1
Style: small,Segoe UI,32,&H00F6F3EE,&H00F6F3EE,&H00362210,&HE0362210,0,0,0,0,100,100,0,0,3,12,0,8,80,80,30,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
${caps.map(([a, b, text, style]) => `Dialogue: 0,${ts(a)},${ts(b)},${style || "cap"},,0,0,0,,${text}`).join("\n")}
`;
const assPath = path.join(OUT, "captions.ass");
await fs.writeFile(assPath, ass);

// ---- assemble ----
const mainMp4 = path.join(OUT, "main.mp4");
const subFilter = `subtitles=captions.ass`;
execFileSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error",
  "-ss", start.toFixed(3), "-t", endT.toFixed(3), "-i", mainVideo,
  "-ss", (start - v0).toFixed(3), "-t", endT.toFixed(3), "-i", wavPath,
  "-vf", `fps=30,${subFilter}`, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-c:a", "aac", "-b:a", "160k", "-shortest", mainMp4], { cwd: OUT });

let final = mainMp4;
if (lbVideo && saveAt) {
  const lbFrom = Math.max(0, (saveAt - lbStart) / 1000 - 1.2);
  const lbAss = path.join(OUT, "lb.ass");
  await fs.writeFile(lbAss, ass.split("[Events]")[0] + `[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:00.20,0:00:05.00,top,,0,0,0,,Second monitor: the board updates live, with no network
`);
  const lbMp4 = path.join(OUT, "lb.mp4");
  execFileSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", "-ss", lbFrom.toFixed(3), "-t", "5", "-i", lbVideo,
    "-f", "lavfi", "-t", "5", "-i", "anullsrc=r=44100:cl=stereo",
    "-vf", "fps=30,subtitles=lb.ass", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-c:a", "aac", "-b:a", "160k", "-shortest", lbMp4], { cwd: OUT });
  // Put the leaderboard clip right after the save, before the staff panel.
  const cut = toVideo(marks.board) + 0.8;
  final = path.join(OUT, "earshot-demo.mp4");
  execFileSync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", "-i", mainMp4, "-i", lbMp4, "-filter_complex",
    `[0:v]trim=0:${cut.toFixed(3)},setpts=PTS-STARTPTS[v0];[0:a]atrim=0:${cut.toFixed(3)},asetpts=PTS-STARTPTS[a0];` +
    `[0:v]trim=${cut.toFixed(3)},setpts=PTS-STARTPTS[v2];[0:a]atrim=${cut.toFixed(3)},asetpts=PTS-STARTPTS[a2];` +
    `[v0][a0][1:v][1:a][v2][a2]concat=n=3:v=1:a=1[v][a]`, "-map", "[v]", "-map", "[a]",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-c:a", "aac", "-b:a", "160k", final], { cwd: OUT });
} else {
  await fs.copyFile(mainMp4, path.join(OUT, "earshot-demo.mp4"));
  final = path.join(OUT, "earshot-demo.mp4");
}
const dur = execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", final]).toString().trim();
console.log(`demo: ${final} (${Number(dur).toFixed(1)} s); round: ${summary.trials} answers, ${summary.total} points, median ${summary.medianError}°, mix-ups ${summary.mixups}; sync frame at ${v0.toFixed(3)} s`);
process.exit(0);
