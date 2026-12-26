#!/usr/bin/env node
// Measures the real output of Earshot's sound engine. Renders cues offline in Chrome
// (same audio.js, same HRTF panner) and checks that each direction lands where it should:
// right-side sounds louder in the right ear, left in the left, front and back balanced.
//   node tools/audio-check.mjs
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 8093;
const server = spawn(process.execPath, [path.join(ROOT, "tools", "serve.mjs"), String(PORT)], { stdio: "ignore" });
let failed = false;
const fail = msg => { console.error("FAIL:", msg); failed = true; };

try {
  await new Promise(r => setTimeout(r, 600));
  const browser = await chromium.launch({ channel: process.env.CHROME_PATH ? undefined : "chrome", executablePath: process.env.CHROME_PATH || undefined });
  const page = await browser.newPage();
  await page.goto(`http://127.0.0.1:${PORT}/leaderboard.html`);
  const rows = await page.evaluate(async () => {
    const { createAudio } = await import("/js/audio.js");
    const out = [];
    for (const az of [0, 45, 90, 135, 180, 225, 270, 315]) {
      const ctx = new OfflineAudioContext(2, 48000 * 1.2, 48000);
      const a = createAudio(ctx);
      a.playCue({ azimuth: az, cueMs: 700, decoyAzimuth: null }, 0.05);
      const buf = await ctx.startRendering();
      const L = buf.getChannelData(0), R = buf.getChannelData(1);
      // Level difference in the high band (first difference = simple high-pass), where the
      // head's shadow works, and time difference by cross-correlation within +-1 ms.
      const hp = d => { const o = new Float32Array(d.length); for (let i = 1; i < d.length; i++) o[i] = d[i] - d[i - 1]; return o; };
      const energy = d => { let s = 0; for (const x of d) s += x * x; return s; };
      const hl = hp(L), hr = hp(R);
      const ild = 10 * Math.log10(energy(hr) / energy(hl));
      let best = 0, lag = 0;
      for (let k = -48; k <= 48; k++) { // 48 samples = 1 ms at 48 kHz
        let s = 0;
        for (let i = 48; i < L.length - 48; i++) s += L[i] * R[i + k];
        if (s > best) { best = s; lag = k; }
      }
      const hfShare = (energy(hl) + energy(hr)) / (energy(L) + energy(R));
      // lag > 0: the right ear's copy comes later, so the sound is on the left.
      out.push({ az, ild, itdMs: -lag / 48, hf: hfShare });
    }
    return out;
  });
  for (const r of rows) console.log(`azimuth ${String(r.az).padStart(3)}°: high-band level right-minus-left ${r.ild >= 0 ? "+" : ""}${r.ild.toFixed(1)} dB, right ear leads by ${r.itdMs.toFixed(2)} ms, high-frequency share ${r.hf.toFixed(3)}`);
  const by = az => rows.find(r => r.az === az);
  if (!(by(90).ild > 6 && by(90).itdMs > 0.3)) fail("90° (right) does not reach the right ear first and louder");
  if (!(by(270).ild < -6 && by(270).itdMs < -0.3)) fail("270° (left) does not reach the left ear first and louder");
  if (Math.abs(by(0).ild) > 1 || Math.abs(by(180).ild) > 1 || Math.abs(by(0).itdMs) > 0.05 || Math.abs(by(180).itdMs) > 0.05) fail("front or back is not balanced between the ears");
  for (const az of [45, 135]) if (!(by(az).ild > 2 && by(az).itdMs > 0.1)) fail(`${az}° is not on the right`);
  for (const az of [225, 315]) if (!(by(az).ild < -2 && by(az).itdMs < -0.1)) fail(`${az}° is not on the left`);
  if (!(by(180).hf < by(0).hf)) fail("sounds behind are not duller than sounds ahead");
  console.log(`front vs back high-frequency share: ${by(0).hf.toFixed(3)} vs ${by(180).hf.toFixed(3)}`);
  await browser.close();
  if (!failed) console.log("OK: every direction reaches the correct ear first and louder; front and back are balanced; sounds behind are duller");
} catch (e) {
  fail(e.stack || e);
} finally {
  server.kill();
  process.exitCode = failed ? 1 : 0;
  setTimeout(() => process.exit(), 200);
}
