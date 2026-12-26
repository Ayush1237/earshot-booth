// Seeded difficulty schedule. Every session is a fixed list of trials built from one seed,
// so a session can be replayed exactly (tests, the demo video, a disputed booth score).
import { absError, wrapDeg } from "./angles.js";

/**
 * The four stages, in order. A 60-second session usually ends somewhere in stage 3 or 4;
 * the list is long enough that a fast player never runs out of trials.
 */
export const STAGES = Object.freeze([
  Object.freeze({ stage: 1, name: "Front half", trials: 6, arc: "front", cueMs: 700, decoy: false }),
  Object.freeze({ stage: 2, name: "Full circle", trials: 8, arc: "full", cueMs: 700, decoy: false }),
  Object.freeze({ stage: 3, name: "Short steps", trials: 8, arc: "full", cueMs: 350, decoy: false }),
  Object.freeze({ stage: 4, name: "Decoy", trials: 18, arc: "full", cueMs: 350, decoy: true }),
]);

const MIN_GAP = 40; // degrees between consecutive sounds
const DECOY_GAP = 90; // degrees between a target and its decoy

/** mulberry32: small, fast, deterministic PRNG returning floats in [0, 1). */
export function makeRng(seed) {
  let s = seed >>> 0;
  return function next() {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pick(rng, arc) {
  // Front arc: -90..90 inclusive. Full circle: 0..359.
  return arc === "front" ? wrapDeg(Math.floor(rng() * 181) - 90) : Math.floor(rng() * 360);
}

/** Build the trial list for one session. */
export function makeSchedule(seed) {
  const rng = makeRng(seed);
  const trials = [];
  let prev = null;
  for (const st of STAGES) {
    for (let i = 0; i < st.trials; i++) {
      let azimuth;
      do azimuth = pick(rng, st.arc); while (prev !== null && absError(azimuth, prev) < MIN_GAP);
      let decoyAzimuth = null;
      if (st.decoy) {
        do decoyAzimuth = Math.floor(rng() * 360); while (absError(decoyAzimuth, azimuth) < DECOY_GAP);
      }
      trials.push({ index: trials.length, stage: st.stage, azimuth, cueMs: st.cueMs, decoyAzimuth });
      prev = azimuth;
    }
  }
  return trials;
}
