# Earshot

**A 60-second headphone game for an esports booth. A footstep plays somewhere around you; point to where you heard it. At the end you see how accurate your ears really are.**

Built by Ayush Jaiswal and Ayush Srivastava for the Cloud9 x JetBrains: Sky's The Limit Hackathon 2026, Category 3 (Event Mini Game).

![Results screen with the hearing map](screenshots/results.png)

## Why a sound game

In tactical shooters, hearing where a footstep came from often decides a round before anyone is on screen. Booth games usually test reflexes: click the target fast. Earshot tests the skill you can't see, and it tells each player something true about their own hearing. That includes the most common headphone error: hearing a sound from behind as if it came from in front, or the other way round.

## How a round works

1. **Headphone check.** A chirp plays in one ear and the player taps that side, twice, in random order. Swapped or dead earcups are caught before the round starts, so scores stay fair.
2. **60 seconds of footsteps.** Each cue plays from a direction around the player's head. The player taps the direction on the ring (mouse, touch, or arrow keys plus Enter). The faster and closer the answer, the more points it earns.

   | Stage | What changes |
   |---|---|
   | 1. Front half | Sounds come only from ahead |
   | 2. Full circle | Sounds can come from behind |
   | 3. Short steps | Each cue has fewer footfalls |
   | 4. Decoy | A metal clink plays from another direction at the same time |
3. **Results.** The score, the typical miss in degrees, the number of front/back mix-ups, the best streak, and a one-line insight, for example "Sounds behind you were your weakest side, 53° off on average."
4. **Hearing map.** Each answer is drawn in its own ring, from the outside in, like tree rings. A red dot marks where the sound was and a blue dot where the player pointed; the arc between them is the error. Front/back mix-ups are dotted, so the pattern of a player's hearing is visible at a glance.
5. **Today's best ears.** A top score goes on the daily board with three arcade initials. No names, emails or accounts.

## Built for a booth

- **Clean reset.** The check, results and initials screens return to the start after 20 seconds without input, and the results screen leaves after 30 seconds at most. Nothing from the last player stays on screen.
- **Second-monitor leaderboard.** Open `leaderboard.html` in a second window on the booth's second screen. It updates the moment a score is saved, through the browser's own broadcast channel and local storage. No server and no Wi-Fi.
- **Offline.** A service worker caches the game after the first load, so a dropped venue network doesn't stop the line.
- **Staff panel.** Press **Ctrl + Shift + S** to set the volume and round length, test both ears, open the leaderboard window, clear today's board, or see how many rounds were played today.
- **Tested for all-day use.** The soak test plays hundreds of rounds back to back in one page without reloading. It checks that the ring clears every time, the page doesn't grow, and memory stays flat (see [Testing](#testing)).

## How the sound works

Every sound is synthesized in code. There are no recordings and no music.

- **Footstep:** each footfall is a short band-passed noise scuff plus a low, falling thump. Heel and toe sound slightly different.
- **Direction:** each cue goes through the Web Audio `PannerNode` in HRTF mode, which filters the sound the way a head and outer ears would for that direction.
- **Decoy:** a short metallic clink from at least 90° away, clearly a different object from a footstep.

`npm run audio-check` renders cues offline through the same engine and measures what reaches each ear:

| Direction | Right ear leads by | Right minus left, high band | High-frequency share |
|---|---|---|---|
| 0° ahead | 0.00 ms | +0.0 dB | 0.021 |
| 45° | 0.40 ms | +14.1 dB | 0.028 |
| 90° right | 0.75 ms | +17.7 dB | 0.031 |
| 135° | 0.42 ms | +11.5 dB | 0.015 |
| 180° behind | 0.00 ms | +0.0 dB | 0.013 |
| 270° left | -0.75 ms | -17.7 dB | 0.031 |

Ahead and behind reach both ears identically in time and level. The only difference between them is tone: the sound from behind carries less high-frequency energy (0.013 against 0.021). That is why front/back mix-ups happen on headphones, and it is what the results screen explains to the player.

## Run it

No build step and no runtime dependencies.

```
npm run serve
```

Open http://127.0.0.1:8090/ with headphones on. For the booth, open http://127.0.0.1:8090/leaderboard.html in a second window on the second monitor. Any static host works too.

## Testing

```
npm install        # dev only: playwright-core for the browser checks
npm test           # unit tests for every rule (angles, schedule, scoring, board, session flow)
npm run smoke      # two full rounds in Chrome with real mouse clicks, plus the leaderboard window
npm run keyboard   # one full round with the keyboard only
npm run audio-check
npm run soak       # 500 back-to-back rounds in one page
```

The browser checks use the installed Google Chrome. Set `CHROME_PATH` to use another Chromium build.

## Code map

| File | What it holds |
|---|---|
| `js/angles.js` | Direction math: wrap, signed difference, front/back mirror test, screen point to angle, angle to Web Audio position |
| `js/schedule.js` | Seeded trial list: four stages, a minimum gap between consecutive sounds, decoy placement |
| `js/scoring.js` | Points (accuracy curve times speed bonus), grades, quadrants, round summary and insight |
| `js/board.js` | Daily leaderboard model, initials cleaning, storage and broadcast sync |
| `js/session.js` | One round on an injected clock, and the booth's screen flow as a transition table |
| `js/audio.js` | The sound engine |
| `js/ui/ring.js` | The direction ring: pointer, touch and keyboard input, and the hearing-map marks |
| `js/app.js` | Wires screens, audio, ring, board and the staff panel |
| `js/leaderboard-page.js` | The second-monitor board |
| `sw.js` | Offline cache |

All game rules live in pure modules with unit tests. Only `audio.js` and the UI touch the browser.

More detail: [METHODOLOGY.md](METHODOLOGY.md).

## Accessibility and privacy

- Playable with the mouse only, touch only, or the keyboard only, with visible focus.
- Answers are announced to screen readers through a live region.
- Respects the reduced-motion setting.
- The game is about hearing. A player with hearing loss in one ear will see it in their map, and the headphone check tells them which side failed.
- No accounts, no network calls, no personal data. Scores are three letters and a number, kept in the browser's local storage.

## Credits

- Font: Big Shoulders Display by The Big Shoulders Project Authors, SIL Open Font License 1.1 (`fonts/OFL.txt`).
- All code, sounds and graphics are original to this project.
- Earshot is not affiliated with or endorsed by Riot Games, and uses no names, art, sounds or data from any game.

## License

MIT. See [LICENSE](LICENSE).
