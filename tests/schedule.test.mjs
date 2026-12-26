import { test } from "node:test";
import assert from "node:assert/strict";
import { makeRng, makeSchedule, STAGES } from "../js/schedule.js";
import { absError, wrapDeg } from "../js/angles.js";

test("makeRng is deterministic per seed and stays in [0, 1)", () => {
  const a = makeRng(42), b = makeRng(42), c = makeRng(43);
  const sa = [a(), a(), a()], sb = [b(), b(), b()], sc = [c(), c(), c()];
  assert.deepEqual(sa, sb);
  assert.notDeepEqual(sa, sc);
  const r = makeRng(7);
  for (let i = 0; i < 1000; i++) { const x = r(); assert.ok(x >= 0 && x < 1); }
});

test("the same seed gives the same schedule", () => {
  assert.deepEqual(makeSchedule(123), makeSchedule(123));
  assert.notDeepEqual(makeSchedule(123), makeSchedule(124));
});

test("stages run in order: front half, full circle, short cues, decoy", () => {
  const s = makeSchedule(5);
  const stages = s.map(t => t.stage);
  for (let i = 1; i < stages.length; i++) assert.ok(stages[i] >= stages[i - 1]);
  assert.deepEqual([...new Set(stages)], [1, 2, 3, 4]);
  assert.equal(s.length, STAGES.reduce((n, st) => n + st.trials, 0));
});

test("stage 1 stays in the front half; later stages use the whole circle", () => {
  for (let seed = 1; seed <= 50; seed++) {
    const s = makeSchedule(seed);
    for (const t of s.filter(t => t.stage === 1)) assert.ok(absError(t.azimuth, 0) <= 90, `seed ${seed}: ${t.azimuth}`);
    const later = s.filter(t => t.stage > 1);
    assert.ok(later.some(t => absError(t.azimuth, 0) > 90), `seed ${seed}: no rear sound after stage 1`);
  }
});

test("consecutive sounds are at least 40 degrees apart", () => {
  for (let seed = 1; seed <= 50; seed++) {
    const s = makeSchedule(seed);
    for (let i = 1; i < s.length; i++) assert.ok(absError(s[i].azimuth, s[i - 1].azimuth) >= 40);
  }
});

test("cue length shrinks in stage 3, and only stage 4 has a decoy far from the target", () => {
  const s = makeSchedule(9);
  const cue = st => s.find(t => t.stage === st).cueMs;
  assert.ok(cue(3) < cue(2));
  for (const t of s) {
    if (t.stage < 4) assert.equal(t.decoyAzimuth, null);
    else assert.ok(absError(t.decoyAzimuth, t.azimuth) >= 90);
  }
});

test("azimuths are whole degrees in [0, 360)", () => {
  for (const t of makeSchedule(77)) {
    assert.equal(t.azimuth, wrapDeg(t.azimuth));
    assert.ok(Number.isInteger(t.azimuth));
  }
});
