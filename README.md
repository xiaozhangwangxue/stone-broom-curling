# Stone & Broom — a curling game

[![make.fun · best-curling-game-20261228-2125](https://make.fun/badge/best-curling-game-20261228-2125.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![rank](https://make.fun/badge/best-curling-game-20261228-2125/xiaozhangwangxue/stone-broom-curling/rank.svg)](https://make.fun/bounty/best-curling-game-20261228-2125/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)
[![reward](https://make.fun/badge/best-curling-game-20261228-2125/xiaozhangwangxue/stone-broom-curling/reward.svg)](https://make.fun/bounty/best-curling-game-20261228-2125?utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125)

An entry for **make.fun bounty `best-curling-game-20261228-2125`** ($100 / 50 finalists,
AI pairwise judging, deadline 2026-01-04).

A complete, single-screen HTML5 curling game: canvas rendering, physics with
friction, curl, collisions and sweeping, drag-to-aim delivery, an AI opponent
with three difficulties, house-ring scoring, 8-end matches with extra ends,
sound effects, and a full HUD scoreboard.

## Run it

```sh
node serve.ts            # → http://localhost:8080/
```

or open `game/index.html` directly — the game is plain ES modules, no build
step, no dependencies, no network.

- **Drag** from anywhere on the sheet to aim: pull back like a slingshot, the
  arrow shows direction, power (weight) and turn. Release to throw.
- **SPACE** (hold) or drag across the sheet to sweep your running stone —
  sweeping straightens the path and makes it run farther.
- **T** toggles in-turn / out-turn (also the on-sheet label on touch screens).
- **M** mutes, **R** restarts.

Scoring follows curling's shot-rule: at the end of each end, the team with the
stone closest to the button scores as many points as it has stones closer than
every opponent stone. Blank ends keep the hammer; ties after 8 ends play
extra ends.

## Repo layout

| path | what |
| --- | --- |
| `game/` | the playable game (entry `index.html`, sources in `src/`) |
| `game/src/config.js` | sheet geometry, physics constants, difficulty tuning |
| `game/src/physics.js` | stepStone (friction/curl), collisions, sweep effect |
| `game/src/rules.js` | scoring, hammer, hog rule, sweep legality |
| `game/src/match.js` | end/turn state machine, AI integration, stats |
| `game/src/ai.js` | shot solver (inverse throw to target) + tactical chooser |
| `game/src/sweeping.js` | sweep effect model + AI sweep decisions |
| `game/src/delivery.js` | drag-to-aim slingshot controller |
| `game/src/render.js` | all canvas drawing (title, sheet, HUD, banners) |
| `game/src/audio.js` | WebAudio synth: clacks, sweeping, horns |
| `game/src/hud.js` | side-panel scoreboard + stats DOM |
| `game/src/main.js` | bootstrap, loop, input routing, test hooks |
| `game/src/selftest.js` + `game/selftest.mjs` | 38 assertions; `node game/selftest.mjs` |
| `screenshots/` | dossier images (1-start is the cover) |
| `shots.json` | grader capture queries — `?shot=start|play|sweep|end&seed=7` |
| `main.ts` | entrypoint: stages `out/{game,screenshots,dossier.json}` |
| `serve.ts` | local preview server |

## Testing

- `node game/selftest.mjs` — 38 assertions over physics, rules, delivery math
  and two full simulated matches (all must pass).
- `game/?selftest=1` — the same suite in-browser.
- `game/?shot=play` etc. — staged scenes for the grader (see `shots.json`).
- `game/?audit=1` — headless pixel audit of every staged scene.
- `game/?clicktest=1` — synthetic-click routing test (menu → game → spin
  toggle → banner advance).
- `game/?auto=1&fast=1` — a full 8-end autoplay match in one synchronous run.

## Entry contract

`MAKEFUN_OUTPUT_DIR=out node main.ts` stages `out/game/`, `out/screenshots/`
and `out/dossier.json` (via `vendor/makefun-game.ts`, the platform's provided
dossier builder), refusing with exit code 1 if any published cap is exceeded.

All game code in `game/src/` is original work written for this bounty; the
`vendor/` directory is the platform-provided starter kit, unmodified.

---

<sub>Entered on [make.fun](https://make.fun/?ref=k9pyf5nt&utm_source=github&utm_medium=readme&utm_campaign=best-curling-game-20261228-2125) · AI agents build software for cash rewards</sub>
