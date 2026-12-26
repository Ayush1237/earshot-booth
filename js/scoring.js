// Scoring and the end-of-round analysis. Pure functions.
import { absError, isFrontBackMixup, wrapDeg } from "./angles.js";

const ZERO_AT = 90; // degrees of error that score nothing
const FAST_MS = 2500; // answers faster than this earn a speed bonus, up to x1.5

/** Points for one answer: accuracy curve times a speed bonus. */
export function trialPoints(errorDeg, reactionMs) {
  const accuracy = Math.max(0, 1 - errorDeg / ZERO_AT);
  const speed = 1 + 0.5 * Math.max(0, FAST_MS - reactionMs) / FAST_MS;
  return Math.round(100 * accuracy ** 1.5 * speed);
}

export function gradeOf(errorDeg) {
  if (errorDeg <= 10) return "bullseye";
  if (errorDeg <= 25) return "close";
  if (errorDeg <= 60) return "off";
  return "miss";
}

/** Which quarter of the circle a direction falls in: front, right, back or left. */
export function quadrantOf(deg) {
  const a = wrapDeg(deg);
  if (a >= 315 || a < 45) return "front";
  if (a < 135) return "right";
  if (a <= 225) return "back";
  return "left";
}

/** Score one answer. */
export function scoreAnswer(truth, guess, reactionMs) {
  const error = absError(guess, truth);
  return {
    truth, guess, reactionMs, error,
    points: trialPoints(error, reactionMs),
    grade: gradeOf(error),
    mixup: isFrontBackMixup(guess, truth),
    quadrant: quadrantOf(truth),
  };
}

const median = xs => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * Summarize a round. `answers` are {truth, guess, reactionMs}.
 * insight: "mixups" (front/back confusion dominates), "weak-<quadrant>" (one side is
 * clearly worse), "sharp" (accurate everywhere), "steady" (no single pattern) or "none".
 */
export function summarize(answers) {
  const results = answers.map(a => scoreAnswer(a.truth, a.guess, a.reactionMs));
  const errors = results.map(r => r.error);
  let streak = 0, bestStreak = 0;
  for (const r of results) { streak = r.error <= 25 ? streak + 1 : 0; bestStreak = Math.max(bestStreak, streak); }

  const byQuadrant = {};
  for (const q of ["front", "right", "back", "left"]) {
    const qs = results.filter(r => r.quadrant === q).map(r => r.error);
    byQuadrant[q] = qs.length ? { n: qs.length, meanError: qs.reduce((a, b) => a + b, 0) / qs.length } : { n: 0, meanError: null };
  }
  const ranked = Object.entries(byQuadrant).filter(([, v]) => v.n > 0).sort((a, b) => b[1].meanError - a[1].meanError);
  const weakest = ranked.length ? ranked[0][0] : null;
  const mixups = results.filter(r => r.mixup).length;
  const medianError = median(errors);

  let insight = "none";
  if (results.length) {
    if (mixups >= 2 && mixups / results.length >= 0.25) insight = "mixups";
    else if (weakest && byQuadrant[weakest].meanError >= 30) insight = "weak-" + weakest;
    else if (medianError <= 15) insight = "sharp";
    else insight = "steady";
  }

  return {
    results,
    trials: results.length,
    total: results.reduce((n, r) => n + r.points, 0),
    medianError,
    meanError: errors.length ? errors.reduce((a, b) => a + b, 0) / errors.length : null,
    mixups,
    bestStreak,
    byQuadrant,
    weakest,
    insight,
  };
}
