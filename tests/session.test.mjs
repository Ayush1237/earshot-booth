import { test } from "node:test";
import assert from "node:assert/strict";
import { createSession, transition, SCREENS } from "../js/session.js";

test("a session presents trials in schedule order and scores answers", () => {
  const s = createSession({ seed: 11, durationMs: 60000 });
  s.begin(1000);
  const t0 = s.present(1000);
  assert.equal(t0.index, 0);
  const res = s.answer(t0.azimuth, 1600);
  assert.equal(res.error, 0);
  assert.equal(res.reactionMs, 600);
  assert.ok(res.points > 100);
  const t1 = s.present(2000);
  assert.equal(t1.index, 1);
  assert.equal(s.results().length, 1);
});

test("answers are ignored when no trial is waiting", () => {
  const s = createSession({ seed: 3 });
  s.begin(0);
  assert.equal(s.answer(90, 10), null);
  s.present(0);
  assert.ok(s.answer(90, 500));
  assert.equal(s.answer(90, 600), null); // double tap
});

test("the clock ends the session and blocks late answers", () => {
  const s = createSession({ seed: 3, durationMs: 5000 });
  s.begin(0);
  s.present(4000);
  assert.equal(s.timeLeft(4500), 500);
  assert.equal(s.isOver(4999), false);
  assert.equal(s.isOver(5000), true);
  assert.equal(s.answer(0, 5200), null);
  assert.equal(s.present(5200), null);
});

test("summary is computed from the answered trials only", () => {
  const s = createSession({ seed: 8, durationMs: 60000 });
  s.begin(0);
  let now = 0;
  for (let i = 0; i < 5; i++) {
    const t = s.present(now);
    s.answer(t.azimuth + 5, now + 700);
    now += 1500;
  }
  s.present(now); // presented but never answered
  const sum = s.summary();
  assert.equal(sum.trials, 5);
  assert.equal(sum.medianError, 5);
});

test("screen transitions follow the booth loop", () => {
  assert.deepEqual(SCREENS, ["attract", "check", "play", "results", "initials"]);
  assert.equal(transition("attract", "start"), "check");
  assert.equal(transition("check", "checked"), "play");
  assert.equal(transition("play", "timeUp"), "results");
  assert.equal(transition("results", "qualified"), "initials");
  assert.equal(transition("results", "done"), "attract");
  assert.equal(transition("initials", "saved"), "attract");
  for (const s of ["check", "results", "initials"]) assert.equal(transition(s, "idle"), "attract");
  assert.equal(transition("play", "idle"), "play"); // never yank a player mid-round
  assert.equal(transition("attract", "timeUp"), "attract"); // unknown events change nothing
  for (const s of SCREENS) assert.equal(transition(s, "staffReset"), "attract");
});
