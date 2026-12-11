# How to build a 1-2-34 mini-game

Read this, `src/core/game-api.ts` (the contract) and `src/games/debug-tap/index.ts` (smallest working example)
before writing a game. Brief per game: `docs/PROMPT.md` section 4. Architecture: `docs/DESIGN.md`.

## Files

```
src/games/<id>/index.ts        default export: GameModule { meta, createHost, createClient }
src/games/<id>/logic.ts        pure, deterministic rules (no DOM) – unit-testable
src/games/<id>/render.ts       optional, canvas drawing helpers
tests/unit/game-<id>.test.ts   tests for logic.ts and for HostGame (init/start/input/update/result)
```

Games are registered automatically (`src/core/registry.ts` globs `src/games/*/index.ts`); never edit the registry. Do not edit shared files (core, net, ui, input,
audio). If you need something shared, write it inside your game folder and mention it in your report.

## Rules every game follows

1. **Host is the referee.** `HostGame` decides scores and ends the game. Never trust a client's claimed score
   blindly: for `parallel` games, clients send progress events and the host recomputes/validates (e.g. a
   client may only claim "found number 7" if 7 is the next number; reaction times < 100 ms count as false start).
2. **Inputs are reliable and batched** (never lost, but may arrive bundled, 1–15 times per second). Prefer
   idempotent/cumulative messages ("I have found 7 numbers", "balloon 4: pump 3 then bank") over raw events.
   Snapshots are unreliable (a newer one replaces a lost one): for 'shared' games with deltas add redundancy and
   periodic keyframes (see schleimspur).
3. **Network budget.** Snapshots must be small (aim < 1 KB; round numbers, short keys, arrays not objects).
   Clients send input only when it changes; the framework caps the rate. `ctx.snapshotHz` may be as low as 1–5 Hz
   on relay links – the client must interpolate/extrapolate between snapshots for anything that moves.
4. **Same randomness for all.** Use `ctx.rng` (seeded, identical on every device) for anything all players must
   share (levels, number positions, question order) and generate shared data first, in `init`. Host-only
   randomness (bots, hidden values) comes from `forkRng(ctx.seed, 'bots')` (`src/core/rng.ts`); real secrets
   that clients must not predict (e.g. balloon burst limits) need a seed from `crypto.getRandomValues`. Use
   `Math.random` only for cosmetic effects.
5. **Ties share a place** (`place` equal), next place skips (1, 1, 3). Use `rankByScore()` from `src/core/ranking.ts`.
6. **Time.** The game lasts `ctx.durationSec` (already scaled by the host's duration setting). Use
   `ctx.speed` (1–3) and `ctx.difficulty` (1–3) to scale tempo and bot skill. `isOver()` may end early
   (e.g. everyone finished or one survivor left).
7. **Bots.** `botInput(playerId, difficulty)` is called every host tick (30 Hz) for each bot. Return an input
   in the same format as a real client, or `null`. Bots must be beatable on 1, competitive on 2, strong on 3,
   and should look human (reaction delays, occasional mistakes).
8. **Beginners have a chance.** Add catch-up or luck elements where it fits, keep rules explainable in 2 sentences.
9. **Highlights.** `result()` returns 1–3 fun highlights (`{ title, playerId, detail }`, German), e.g.
   "Schnellster Finger – 212 ms", "Knappster Sieg".
10. **Spectators** (`ctx.isSpectator`) see the game but cannot send input.
11. **Practice.** The same game is created for the 10 s practice round and again for the real round; nothing
    may leak between instances. `end()` removes every listener, timer and DOM node.
12. **Accessibility.** Never rely on colour alone (add symbols/shapes/patterns). Read the player's settings from
    classes on `<html>`: `cb` colour-blind, `rm` reduced motion (no shake/flash), `big` big text, `hc` high
    contrast, `q-low` low graphics quality. Touch targets ≥ 44 px. Text ≥ 16 px.
13. **Performance.** Canvas 2D, one rAF loop (the framework calls `render(dt)`), no per-frame allocations in hot
    paths, no external assets (draw shapes/emoji, generate sounds via `ctx.audio`). Target 60 FPS on old phones.
14. **Language.** All player-facing text German, short, friendly. Code and comments English.

## Layout

`el` is the game area: full stage minus a ~58 px HUD strip at the top (time, points). The live ranking overlays
the right edge (~90 px), so keep important things away from the top-right corner. `hud()` text appears at the
bottom centre. Works in portrait and landscape phones and on desktop (mouse + keyboard).

## Helpers

```ts
// canvas (DPR + resize aware; width()/height() in CSS px)
const { canvas, ctx: g, width, height } = ctx.createCanvas(el);

// controls (touch widgets + keyboard + gamepad merged; applies the player's saved control prefs)
import { mountControls, createSwipe, createTilt, requestTiltPermission, createDrawSurface, renderStrokes } from '../../input';
const controls = mountControls(el, ctx, meta.controls, {
  onStick: (x, y) => {},            // -1..1, y down, radial dead zone already applied
  onButton: (id, down) => {},       // ids from meta.controls.buttons; Space/Shift/E/Q, gamepad A/B/X/Y
  onSwipe: (dir) => {},
});
// tap/choice layouts draw no widgets: handle pointerdown on your canvas/DOM yourself
const off = createSwipe(el, { onSwipe(dir, dx, dy, speed) {}, onTap(x, y) {} });

// audio + haptics (music is started by the stage from meta.music)
ctx.audio.sfx('coin', { pitch: 1.2 });   // names: see SfxName in game-api.ts
ctx.haptics([20, 30, 20]);

// safe areas
import { getSafeInsets } from '../../ui/device';
```

### Ranking and overlay

```ts
import { rankByScore, OVERLAY } from '../../core/ranking';
const placements = rankByScore(scores);           // ties share a place: 1, 1, 3
// keep important things OVERLAY.right px away from the right edge (live ranking overlay)
```

Practice rounds last 10 s (`ctx.durationSec` is 10): scale sub-rounds down so practice still shows the idea.

## Testing your game

1. Unit tests: `npx vitest run tests/unit/game-<id>.test.ts` – logic, bot behaviour on all 3 difficulties, tie
   handling, `isOver`, `result()` shape, validation of bad client input.
2. Visual test without network: run `node_modules/.bin/vite --port <free port> --bypass-lock`
   and open `/?mock=1&auto=create&game=<id>&phase=playing&hold=1&bots=3` with Playwright (`require('playwright')`
   via `createRequire` in .mjs; `chromium.launch()` needs no options; never run `playwright install`).
   Screenshot at 390x844, 844x390 and 1440x900, look at the images and fix problems. Stop your vite process
   afterwards (kill the vite PID, not only npx).
3. `npx tsc --noEmit` must pass.

## Report back

Files, how the host validates input, snapshot size estimate, bot behaviour, highlights, screenshots path,
anything you could not do.
