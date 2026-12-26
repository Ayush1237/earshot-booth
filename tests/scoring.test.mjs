import { test } from "node:test";
import assert from "node:assert/strict";
import { trialPoints, gradeOf, quadrantOf, summarize } from "../js/scoring.js";

test("a perfect instant answer scores the maximum, and 90 degrees off scores nothing", () => {
  assert.equal(trialPoints(0, 0), 150);
  assert.equal(trialPoints(90, 300), 0);
  assert.equal(trialPoints(170, 300), 0);
});

test("points fall with error and with slower answers, but never below the accuracy floor", () => {
  assert.ok(trialPoints(10, 800) > trialPoints(30, 800));
  assert.ok(trialPoints(10, 500) > trialPoints(10, 2000));
  assert.equal(trialPoints(10, 2500), trialPoints(10, 9000)); // no penalty past 2.5 s, only no bonus
  assert.ok(Number.isInteger(trialPoints(17, 1234)));
});

test("grades follow fixed error bands", () => {
  assert.equal(gradeOf(4), "bullseye");
  assert.equal(gradeOf(10), "bullseye");
  assert.equal(gradeOf(25), "close");
  assert.equal(gradeOf(60), "off");
  assert.equal(gradeOf(61), "miss");
});

test("quadrants are centred on front, right, back and left", () => {
  assert.equal(quadrantOf(0), "front");
  assert.equal(quadrantOf(44), "front");
  assert.equal(quadrantOf(316), "front");
  assert.equal(quadrantOf(90), "right");
  assert.equal(quadrantOf(180), "back");
  assert.equal(quadrantOf(225), "back");
  assert.equal(quadrantOf(270), "left");
});

const r = (truth, guess, ms, extra = {}) => ({ truth, guess, reactionMs: ms, ...extra });

test("summarize totals points, errors, mix-ups and streaks", () => {
  const s = summarize([
    r(0, 5, 600), // bullseye
    r(30, 150, 900), // front/back mix-up
    r(90, 100, 700), // bullseye
    r(180, 170, 800), // bullseye
    r(200, 340, 1000), // mix-up
    r(270, 330, 1200), // off
  ]);
  assert.equal(s.trials, 6);
  assert.equal(s.mixups, 2);
  assert.equal(s.bestStreak, 2);
  assert.equal(s.medianError, (10 + 60) / 2);
  assert.equal(s.total, s.results.reduce((n, x) => n + x.points, 0));
  assert.equal(s.results[1].mixup, true);
  assert.equal(s.results[0].grade, "bullseye");
});

test("summarize finds the weakest direction and picks an insight", () => {
  const mixy = summarize([r(20, 160, 900), r(160, 25, 900), r(340, 200, 900), r(90, 92, 500)]);
  assert.equal(mixy.insight, "mixups");
  const rear = summarize([r(0, 2, 600), r(90, 95, 600), r(270, 268, 600), r(180, 120, 600), r(200, 250, 600)]);
  assert.equal(rear.weakest, "back");
  assert.equal(rear.insight, "weak-back");
  const sharp = summarize([r(0, 2, 600), r(90, 95, 600), r(180, 178, 600), r(270, 268, 600)]);
  assert.equal(sharp.insight, "sharp");
});

test("summarize handles an empty session", () => {
  const s = summarize([]);
  assert.equal(s.total, 0);
  assert.equal(s.trials, 0);
  assert.equal(s.medianError, null);
  assert.equal(s.insight, "none");
});
