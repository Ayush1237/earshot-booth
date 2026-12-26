# Methodology

## The problem we picked

Category 3 asks for a booth game that is quick, needs no tutorial, survives repeated play, and ideally shows off a skill that matters to competitive players. Most booth games measure reaction time. We picked a skill that matters just as much in tactical shooters and is almost never trained on its own: **sound localization**, knowing where a footstep came from.

A booth line gives each fan about a minute. So the design goal was: in 60 seconds, give a fan a score worth competing over, and one true thing about their own hearing they didn't know before.

## Approach

### 1. Make the sound believable and measurable
- Footsteps are synthesized (filtered noise scuff plus a low thump), so there are no licensed assets, and every run sounds the same for the same trial.
- Direction comes from the browser's HRTF panner, which applies the timing, level and tone changes a head and outer ears would.
- We do not assume it works; we measure it. `tools/audio-check.mjs` renders cues offline and reports the interaural time difference, the high-band level difference and the high-frequency share for eight directions (the table in the README). Sounds at 90° reach the right ear 0.75 ms earlier and 17.7 dB louder in the high band. Ahead and behind are identical in time and level, and differ only in tone.

### 2. Build difficulty in steps a newcomer can climb
A seeded schedule produces up to 40 trials in four stages: front half only, full circle, shorter cues, and a decoy clink. Consecutive sounds are at least 40° apart, so no answer is a repeat, and decoys sit at least 90° from the target. One seed always produces the same trial list, which makes rounds reproducible for testing.

### 3. Score accuracy first, speed second
- Points = 100 × accuracy^1.5 × speed bonus.
- Accuracy falls linearly from 1 at 0° error to 0 at 90°.
- The speed bonus is up to ×1.5 for an instant answer, falling to ×1 at 2.5 s; slower answers get no bonus and no penalty.
- The power curve rewards precise answers much more than roughly-right ones, so the board ranks hearing, not frantic clicking.

### 4. Turn the round into an insight
- **Front/back mix-up:** a wrong answer within 30° of the true direction mirrored across the left-right axis (for example, a sound at 30° heard at 150°). Directions within 30° of pure left or right are excluded, because there the mirror image is too close to the truth to tell a mix-up from an ordinary miss.
- **Weakest side:** the mean error for sounds ahead, right, behind and left.
- **The insight sentence:**
  - mix-ups when there are at least 2 and they make up at least a quarter of the answers;
  - otherwise the weakest side, if it averages 30° or more;
  - otherwise "sharp" when half the answers are within 15°;
  - otherwise "steady".
- **Hearing map:** draws every answer in its own lane, outside in, so the pattern stays readable even after 30+ answers.

### 5. Engineer for the booth, not the demo
- The screen flow is a transition table (`js/session.js`), so every screen has a defined way back to the start. Idle timers return to the start, and a staff reset works from any screen except mid-round.
- The leaderboard is a pure model with a thin storage layer. A second window follows it through `BroadcastChannel`, falling back to storage events, so it needs no network.
- A service worker caches the game for offline use.
- Tests: unit tests for every rule; browser tests for full rounds by mouse and by keyboard; and a soak test of 500 back-to-back rounds in one page, checking clean resets, a flat DOM and flat memory.

## What we found while building
- Measuring the whole sound gave only a 2.4 dB left-right difference at 90°, because the low thump reaches both ears almost equally. Measuring the high band and the timing, as the ears do, gave 17.7 dB and 0.75 ms. The game keeps the thump, since low frequencies carry the timing cue and make the step feel physical.
- Rear sounds carry clearly less high-frequency energy than front ones. That is the cue players must learn to use, so the results text tells them: sounds behind you are a little duller.
- A keyboard-only test found a real bug: non-letter keys changed the current initial, and Enter didn't save. It was fixed before any booth use.

## Limits, stated plainly
- **Earshot is a game, not a hearing test.** It uses a generic head model, not the player's own, so some front/back confusion is expected for everyone.
- Directions are on the horizontal plane only; there is no elevation.
- Headphones are required. Speakers make the check fail, which is the intended behaviour.
- Scores depend on the headphones used, so a booth should use one model for every player.
