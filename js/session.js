// One round of play, driven by an injected clock so it is fully testable, plus the
// booth's screen flow as a transition table.
import { makeSchedule } from "./schedule.js";
import { scoreAnswer, summarize } from "./scoring.js";

export const SCREENS = Object.freeze(["attract", "check", "play", "results", "initials"]);

const FLOW = {
  attract: { start: "check" },
  check: { checked: "play", idle: "attract", cancel: "attract" },
  play: { timeUp: "results" },
  results: { qualified: "initials", done: "attract", idle: "attract" },
  initials: { saved: "attract", idle: "attract" },
};

/** Next screen for an event. Unknown events leave the screen unchanged; staffReset always goes home. */
export function transition(screen, event) {
  if (event === "staffReset") return "attract";
  return FLOW[screen]?.[event] ?? screen;
}

export function createSession({ seed, durationMs = 60000 } = {}) {
  const schedule = makeSchedule(seed);
  let startedAt = null, next = 0, pending = null;
  const answers = [];

  const over = now => startedAt !== null && now - startedAt >= durationMs;

  return {
    seed,
    durationMs,
    begin(now) { startedAt = now; },
    timeLeft: now => Math.max(0, durationMs - (now - startedAt)),
    isOver: over,
    /** Start the next trial at time `now` (when its cue begins). Null when the round is over. */
    present(now) {
      if (over(now) || next >= schedule.length) { pending = null; return null; }
      pending = { trial: schedule[next++], at: now };
      return pending.trial;
    },
    pending: () => pending?.trial ?? null,
    /** Record the player's direction. Null when nothing is waiting or time is up. */
    answer(guess, now) {
      if (!pending || over(now)) return null;
      const { trial, at } = pending;
      pending = null;
      const res = { ...scoreAnswer(trial.azimuth, guess, now - at), trial };
      answers.push(res);
      return res;
    },
    results: () => answers.slice(),
    summary: () => summarize(answers),
  };
}
