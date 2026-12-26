#!/usr/bin/env node
// Browser smoke test: plays full booth rounds in real Chrome and checks the whole loop.
//   node tools/smoke.mjs [--rounds N] [--length S] [--shots]
// Uses the installed Chrome (or CHROME_PATH). Screenshots go to out/ (git-ignored).
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (name, dflt) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : dflt; };
const ROUNDS = Number(opt("--rounds", 2));
const LENGTH = Number(opt("--length", 20));
const SHOTS = args.includes("--shots");
const PORT = 8097;
const OUT = path.join(ROOT, "out");

const server = spawn(process.execPath, [path.join(ROOT, "tools", "serve.mjs"), String(PORT)], { stdio: "ignore" });
const fail = msg => { console.error("FAIL:", msg); process.exitCode = 1; };

try {
  await new Promise(r => setTimeout(r, 600));
  await fs.mkdir(OUT, { recursive: true });
  const browser = await chromium.launch({
    channel: process.env.CHROME_PATH ? undefined : "chrome",
    executablePath: process.env.CHROME_PATH || undefined,
    args: ["--autoplay-policy=no-user-gesture-required"],
  });
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(String(e)));
  page.on("console", m => { if (m.type() === "error") errors.push(m.text()); });
  await page.addInitScript(len => {
    if (!localStorage.getItem("earshot.settings")) localStorage.setItem("earshot.settings", JSON.stringify({ volume: 0.8, lengthS: len }));
  }, LENGTH);
  await page.goto(`http://127.0.0.1:${PORT}/`);
  const screen = () => page.evaluate(() => window.earshot.screen());
  const shot = async name => { if (SHOTS) await page.screenshot({ path: path.join(OUT, name + ".png") }); };

  if (await screen() !== "attract") fail("did not start on attract");
  await shot("01-attract");

  for (let round = 1; round <= ROUNDS; round++) {
    await page.click("#btn-play");
    await page.waitForFunction(() => window.earshot.screen() === "check");
    await page.waitForTimeout(700);
    await shot("02-check");
    // Answer one side wrong first (round 1 only) to exercise the retry message.
    if (round === 1) {
      const want = await page.evaluate(() => window.earshot.checkWant());
      await page.click(want === "left" ? "#btn-right" : "#btn-left");
      const msg = await page.textContent("#check-status");
      if (!/backwards/.test(msg)) fail("wrong-ear message missing");
    }
    for (let i = 0; i < 2; i++) {
      const want = await page.evaluate(() => window.earshot.checkWant());
      await page.click(want === "left" ? "#btn-left" : "#btn-right");
      await page.waitForTimeout(200);
    }
    await page.waitForFunction(() => window.earshot.screen() === "play");
    await page.waitForFunction(() => window.earshot.pending() !== null, null, { timeout: 5000 });

    // Answer each trial with a deterministic spread of errors, through real pointer clicks.
    const box = await page.locator("#ring").boundingBox();
    const cx = box.x + box.width / 2, cy = box.y + box.height / 2, r = box.width * 0.4;
    let answered = 0, shotTaken = false;
    while (await screen() === "play") {
      const t = await page.evaluate(() => window.earshot.pending());
      if (!t) { await page.waitForTimeout(50); continue; }
      const offset = [3, -8, 15, -30, 140, 6][answered % 6]; // includes a far miss
      const a = (t.azimuth + offset) * Math.PI / 180;
      await page.mouse.click(cx + r * Math.sin(a), cy - r * Math.cos(a));
      answered++;
      if (answered === 9 && !shotTaken) { await page.waitForTimeout(120); await shot("03-play"); shotTaken = true; }
      await page.waitForTimeout(120);
    }
    const sum = await page.evaluate(() => window.earshot.summary());
    if (!sum || sum.trials < 3) fail(`round ${round}: too few trials scored (${sum?.trials})`);
    const s = await screen();
    if (s !== "results" && s !== "initials") fail(`round ${round}: ended on ${s}`);
    await page.waitForTimeout(400);
    await shot(`04-results-${round}`);
    if (s === "initials") {
      await page.keyboard.type(round === 1 ? "EAR" : "AJ" + round);
      await shot("05-initials");
      await page.click("#btn-save");
    } else {
      await page.click("#btn-done");
    }
    await page.waitForFunction(() => window.earshot.screen() === "attract");
    const rows = await page.locator("#board li .who").allTextContents();
    console.log(`round ${round}: ${sum.trials} answers, ${sum.total} points, median ${sum.medianError}°, mix-ups ${sum.mixups}, board [${rows.join(", ")}]`);
    if (round === 1 && !rows.includes("EAR")) fail("saved initials not on the board");
  }
  await shot("06-attract-after");

  // Second monitor: the leaderboard window shows the same board.
  const lb = await context.newPage();
  await lb.goto(`http://127.0.0.1:${PORT}/leaderboard.html`);
  const lbRows = await lb.locator("#board li .who").allTextContents();
  if (!lbRows.includes("EAR")) fail("leaderboard window missing the saved score");
  if (SHOTS) await lb.screenshot({ path: path.join(OUT, "07-leaderboard.png") });

  if (errors.length) fail("console errors:\n  " + errors.join("\n  "));
  await browser.close();
  if (!process.exitCode) console.log(`OK: ${ROUNDS} full rounds, leaderboard window in sync, no console errors`);
} catch (e) {
  fail(e.stack || e);
} finally {
  server.kill();
  setTimeout(() => process.exit(), 200);
}
