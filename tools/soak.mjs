#!/usr/bin/env node
// Booth soak test: many back-to-back sessions in one page without reloading, the way a
// booth runs all day. Fails if the JS heap or the DOM keeps growing, or a reset is missed.
//   node tools/soak.mjs [--sessions N] [--length S]
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? Number(args[i + 1]) : dflt; };
const SESSIONS = opt("--sessions", 100);
const LENGTH = opt("--length", 4); // seconds per round; short rounds stress the transitions
const PORT = 8096;

const server = spawn(process.execPath, [path.join(ROOT, "tools", "serve.mjs"), String(PORT)], { stdio: "ignore" });
let failed = false;
const fail = msg => { console.error("FAIL:", msg); failed = true; };

try {
  await new Promise(r => setTimeout(r, 600));
  const browser = await chromium.launch({
    channel: process.env.CHROME_PATH ? undefined : "chrome",
    executablePath: process.env.CHROME_PATH || undefined,
    args: ["--autoplay-policy=no-user-gesture-required", "--enable-precise-memory-info", "--js-flags=--expose-gc"],
  });
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(String(e)));
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  await page.addInitScript(len => localStorage.setItem("earshot.settings", JSON.stringify({ volume: 0.5, lengthS: len })), LENGTH);
  await page.goto(`http://127.0.0.1:${PORT}/`);

  const sample = () => page.evaluate(() => {
    if (window.gc) window.gc();
    // The board legitimately fills up to 8 rows, so count its nodes separately.
    const boardNodes = document.querySelectorAll("#board *").length;
    return {
      heap: performance.memory.usedJSHeapSize,
      nodes: document.getElementsByTagName("*").length - boardNodes,
      rows: document.querySelectorAll("#board li").length,
      marks: document.querySelectorAll(".mark").length,
    };
  });

  const samples = [];
  const started = Date.now();
  for (let i = 1; i <= SESSIONS; i++) {
    await page.click("#btn-play");
    await page.waitForFunction(() => window.earshot.screen() === "check");
    for (let k = 0; k < 2; k++) {
      await page.waitForFunction(() => !!window.earshot.checkWant());
      await page.evaluate(() => window.earshot.check(window.earshot.checkWant()));
      await page.waitForTimeout(30);
    }
    await page.waitForFunction(() => window.earshot.screen() === "play");
    // Answer every cue, a little off target, until the round ends.
    await page.evaluate(() => new Promise(resolve => {
      const loop = () => {
        const s = window.earshot.screen();
        if (s !== "play") return resolve();
        const t = window.earshot.pending();
        if (t) window.earshot.pick((t.azimuth + 12) % 360);
        setTimeout(loop, 40);
      };
      loop();
    }));
    const s = await page.evaluate(() => window.earshot.screen());
    if (s === "initials") await page.click("#btn-save");
    else if (s === "results") await page.click("#btn-done");
    else fail(`session ${i}: unexpected screen ${s}`);
    await page.waitForFunction(() => window.earshot.screen() === "attract");
    const m = await sample();
    if (m.marks !== 0) fail(`session ${i}: ${m.marks} marks left on the ring after reset`);
    if (m.rows > 8) fail(`session ${i}: board shows ${m.rows} rows`);
    samples.push(m);
    if (i % 10 === 0 || i === 1) console.log(`session ${i}: heap ${(m.heap / 1e6).toFixed(2)} MB, DOM nodes ${m.nodes} (+ board ${m.rows} rows)`);
  }

  // Compare the first and last tenth of the run, after warm-up.
  const tenth = Math.max(1, Math.floor(SESSIONS / 10));
  const avg = (xs, k) => xs.reduce((n, x) => n + x[k], 0) / xs.length;
  const early = samples.slice(1, 1 + tenth), late = samples.slice(-tenth);
  const heapGrowth = avg(late, "heap") / avg(early, "heap");
  const nodeGrowth = avg(late, "nodes") - avg(early, "nodes");
  console.log(`heap early ${(avg(early, "heap") / 1e6).toFixed(2)} MB, late ${(avg(late, "heap") / 1e6).toFixed(2)} MB (x${heapGrowth.toFixed(2)}); DOM node change ${nodeGrowth.toFixed(1)}`);
  if (heapGrowth > 1.5) fail(`heap grew x${heapGrowth.toFixed(2)}`);
  if (Math.abs(nodeGrowth) > 5) fail(`DOM grew by ${nodeGrowth} nodes`);
  if (errors.length) fail("console errors:\n  " + errors.slice(0, 10).join("\n  "));
  await browser.close();
  if (!failed) console.log(`OK: ${SESSIONS} back-to-back sessions in ${((Date.now() - started) / 60000).toFixed(1)} min, clean resets, no growth, no console errors`);
} catch (e) {
  fail(e.stack || e);
} finally {
  server.kill();
  process.exitCode = failed ? 1 : 0;
  setTimeout(() => process.exit(), 200);
}
