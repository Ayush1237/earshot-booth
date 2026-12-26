// Earshot's sound engine. Every sound is synthesized here: no recordings, no music.
// The footstep cue goes through an HRTF PannerNode, which filters it the way a head and
// outer ears would for a sound at that direction. Works with an AudioContext or an
// OfflineAudioContext (used to render the demo video's soundtrack).
import { angleToVector } from "./angles.js";

const STEP_EVERY = 0.17; // seconds between footfalls
const DISTANCE = 1.6; // metres from the listener's head

export function createAudio(ctx) {
  const master = ctx.createGain();
  master.gain.value = 0.8;
  master.connect(ctx.destination);

  // One second of white noise, reused by every footfall. Seeded so renders are repeatable.
  const noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = noise.getChannelData(0);
  let s = 0x9e3779b9;
  for (let i = 0; i < data.length; i++) {
    s ^= s << 13; s ^= s >>> 17; s ^= s << 5;
    data[i] = ((s >>> 0) / 4294967296) * 2 - 1;
  }

  function spatial(azimuth) {
    const p = ctx.createPanner();
    p.panningModel = "HRTF";
    p.distanceModel = "inverse";
    p.refDistance = 1;
    p.rolloffFactor = 0.6;
    const v = angleToVector(azimuth, DISTANCE);
    if (p.positionX) { p.positionX.value = v.x; p.positionY.value = v.y; p.positionZ.value = v.z; }
    else p.setPosition(v.x, v.y, v.z);
    p.connect(master);
    return p;
  }

  // One footfall: a filtered noise scuff plus a low body thump.
  function footfall(dest, t, level, bright) {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = bright;
    bp.Q.value = 0.9;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    src.connect(bp).connect(g).connect(dest);
    src.start(t, (t * 7.31) % 0.8, 0.1);

    const o = ctx.createOscillator();
    o.type = "sine";
    o.frequency.setValueAtTime(95, t);
    o.frequency.exponentialRampToValueAtTime(48, t + 0.07);
    const og = ctx.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(level * 0.7, t + 0.006);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.08);
    o.connect(og).connect(dest);
    o.start(t);
    o.stop(t + 0.1);
  }

  // The decoy: a short metallic clink, clearly a different object from a footstep.
  function clink(dest, t, level) {
    for (const [f, d] of [[2310, 0.18], [3470, 0.12], [5020, 0.07]]) {
      const o = ctx.createOscillator();
      o.type = "sine";
      o.frequency.value = f;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(level, t + 0.002);
      g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g).connect(dest);
      o.start(t);
      o.stop(t + d + 0.02);
    }
  }

  function tone(t, freq, dur, level, pan = 0) {
    const o = ctx.createOscillator();
    o.type = "triangle";
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(level, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    const sp = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
    if (sp) { sp.pan.value = pan; o.connect(g).connect(sp).connect(master); } else o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  return {
    context: ctx,
    setVolume(v) { master.gain.value = Math.max(0, Math.min(1, v)); },
    async resume() { if (ctx.state === "suspended" && ctx.resume) await ctx.resume(); },

    /**
     * Play one trial's cue. Returns {start, end} in context time.
     * Stage 3 and 4 cues are shorter (fewer footfalls), stage 4 adds the decoy.
     */
    playCue(trial, at = ctx.currentTime + 0.03) {
      const steps = Math.max(2, Math.round(trial.cueMs / 1000 / STEP_EVERY));
      const dest = spatial(trial.azimuth);
      for (let i = 0; i < steps; i++) {
        const t = at + i * STEP_EVERY;
        footfall(dest, t, 0.9, i % 2 ? 1900 : 2600); // heel and toe sound a little different
      }
      if (trial.decoyAzimuth != null) clink(spatial(trial.decoyAzimuth), at + STEP_EVERY * 0.5, 0.25);
      return { start: at, end: at + steps * STEP_EVERY };
    },

    /** Headphone check: a chirp hard in one ear. side is "left" or "right". */
    playCheck(side, at = ctx.currentTime + 0.03) {
      const pan = side === "left" ? -1 : 1;
      tone(at, 660, 0.16, 0.35, pan);
      tone(at + 0.18, 990, 0.2, 0.35, pan);
    },

    /** Short centred feedback after an answer. */
    feedback(grade, at = ctx.currentTime + 0.01) {
      if (grade === "bullseye") { tone(at, 1320, 0.12, 0.2); tone(at + 0.08, 1760, 0.14, 0.18); }
      else if (grade === "close") tone(at, 1100, 0.12, 0.18);
      else if (grade === "off") tone(at, 520, 0.12, 0.14);
      else tone(at, 220, 0.18, 0.16);
    },

    /** Three rising beeps before the round. Returns the time the round starts. */
    countdown(at = ctx.currentTime + 0.05) {
      [0, 1, 2].forEach(i => tone(at + i * 0.6, 600 + i * 150, 0.12, 0.22));
      tone(at + 1.8, 1200, 0.25, 0.25);
      return at + 1.8;
    },

    /** End-of-round chord. */
    finish(at = ctx.currentTime + 0.02) {
      [523.25, 659.25, 783.99].forEach((f, i) => tone(at + i * 0.07, f, 0.6, 0.15));
    },
  };
}
