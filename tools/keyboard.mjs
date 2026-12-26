#!/usr/bin/env node
// Keyboard-only playthrough: no mouse at all, from attract to the saved score.
//   node tools/keyboard.mjs
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { signedDiff } from "../js/angles.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = 8095;
const server = spawn(process.execPath, [path.join(ROOT, "tools", "serve.mjs"), String(PORT)], { stdio: "ignore" });
let failed = false;
const fail = msg => { console.error("FAIL:", msg); failed = true; };

try {
  await new Promise(r => setTimeout(r, 600));
  const browser = await chromium.launch({
    channel: process.env.CHROME_PATH ? undefined : "chrome",
    executablePath: process.env.CHROME_PATH || undefined,
    args: ["--autoplay-policy=no-user-gesture-required"],
  });
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(String(e)));
  await page.addInitScript(() => localStorage.setItem("earshot.settings", JSON.stringify({ volume: 0.5, lengthS: 12 })));
  await page.goto(`http://127.0.0.1:${PORT}/`);
  const screen = () => page.evaluate(() => window.earshot.screen());
  const focused = () => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);

  if (await focused() !== "btn-play") fail(`Play is not focused on load (focus: ${await focused()})`);
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => window.earshot.screen() === "check");
  for (let k = 0; k < 2; k++) {
    await page.waitForFunction(() => !!window.earshot.checkWant());
    const want = await page.evaluate(() => window.earshot.checkWant());
    await page.keyboard.press(want === "left" ? "ArrowLeft" : "ArrowRight");
    await page.waitForTimeout(150);
  }
  await page.waitForFunction(() => window.earshot.screen() === "play");
  await page.waitForFunction(() => window.earshot.pending() !== null);
  if (await focused() !== "ring") fail(`ring is not focused during play (focus: ${await focused()})`);

  // Aim with the arrow keys: 15-degree steps, then Enter. Track the aim the way the ring does.
  let aim = 0, answered = 0;
  while (await screen() === "play") {
    const t = await page.evaluate(() => window.earshot.pending());
    if (!t) { await page.waitForTimeout(40); continue; }
    let d = signedDiff(Math.round(t.azimuth / 15) * 15, aim);
    while (Math.abs(d) >= 15) {
      await page.keyboard.press(d > 0 ? "ArrowRight" : "ArrowLeft");
      aim = (aim + (d > 0 ? 15 : -15) + 360) % 360;
      d = signedDiff(Math.round(t.azimuth / 15) * 15, aim);
    }
    await page.keyboard.press("Enter");
    answered++;
    await page.waitForTimeout(100);
  }
  const sum = await page.evaluate(() => window.earshot.summary());
  if (!sum || sum.trials < 3) fail(`too few answers by keyboard (${sum?.trials})`);
  if (sum && sum.medianError > 8) fail(`keyboard aim is off: median ${sum.medianError}°`);
  const s = await screen();
  if (s === "initials") {
    await page.keyboard.type("KEY");
    await page.keyboard.press("Shift"); // non-letter keys must not change a slot
    await page.keyboard.press("Enter");
  } else {
    if (await focused() !== "btn-done") fail(`results: Next player not focused (focus: ${await focused()})`);
    await page.keyboard.press("Enter");
  }
  // Enter must save at once, not via the 20-second idle fallback.
  await page.waitForFunction(() => window.earshot.screen() === "attract", null, { timeout: 3000 });
  if (s === "initials") {
    const rows = await page.locator("#board li .who").allTextContents();
    if (!rows.includes("KEY")) fail(`keyboard initials not saved (board: ${rows.join(", ")})`);
  }
  if (errors.length) fail("page errors: " + errors.join("; "));
  console.log(`keyboard round: ${sum?.trials} answers, median ${sum?.medianError}°, ended on ${s}`);
  await browser.close();
  if (!failed) console.log("OK: full round with keyboard only");
} catch (e) {
  fail(e.stack || e);
} finally {
  server.kill();
  process.exitCode = failed ? 1 : 0;
  setTimeout(() => process.exit(), 200);
}
