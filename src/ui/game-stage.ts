// Full-screen game stage: builds the ClientCtx from the Session, mounts the game's ClientGame,
// runs the rAF loop and draws the HUD (time, own points, live ranking, practice banner).
import { resolveDuration } from '../core/defaults';
import type { ClientCtx, ClientGame } from '../core/game-api';
import { getGame } from '../core/registry';
import type { RoomState } from '../core/types';
import type { Session } from '../net/session-api';
import { audio } from '../audio';
import { loadControlPrefs } from '../input/prefs';
import { t } from '../i18n';
import { avatar } from './kit';
import { clamp, fmtTime, h } from './dom';
import { createGameCanvas, vibrate } from './device';
import { createRng } from './rng-shim';
import { gameInfo } from './catalog';
import { mascot } from './mascot';
import { sharedPlaces } from './titles';
import type { Screen } from './router';

export function createGameStage(session: Session): Screen {
  let state: RoomState = session.state!;
  const gameId = state.playlist[state.round];
  const mod = getGame(gameId);
  const meta = gameInfo(gameId);
  const practice = state.phase === 'practice';
  const me = session.meAsPlayer();
  const spectator = !!me?.spectator;
  const disposers: (() => void)[] = [];

  // --- DOM -----------------------------------------------------------------------------
  const gameEl = h('div', { class: 'stage-game' });
  const timeNum = h('b', { class: 'time-num' }, '0:00');
  const timeBar = h('i');
  const timePill = h('div', { class: 'time-pill' }, timeNum, h('div', { class: 'time-bar' }, timeBar));
  const pts = h('b', { class: 'pts-num' }, '0');
  const ptsChip = h('div', { class: 'pts-chip' }, me ? avatar(me, 30) : null, pts, h('small', null, t('hud.points')));
  const hudText = h('div', { class: 'hud-text' });
  const rank = h('ol', { class: 'live-rank', 'aria-label': t('hud.ranking') });
  // Practice / spectator hint lives INSIDE the HUD strip (it replaces the points chip, which is meaningless
  // there), so it never covers the game area below the strip.
  const mode = practice ? h('div', { class: 'mode-pill', title: t('hud.practice'), 'aria-label': t('hud.practice') }, h('b', null, t('hud.practiceShort')), h('small', null, t('hud.practiceSub')))
    : spectator ? h('div', { class: 'mode-pill spec', title: t('hud.spectating'), 'aria-label': t('hud.spectating') }, h('b', null, t('hud.specShort')), h('small', null, t('hud.specSub'))) : null;
  const hud = h('div', { class: 'hud' }, h('div', { class: 'hud-top' }, mode ?? ptsChip, timePill, h('div', { class: 'hud-gap' })), hudText, rank);
  const el = h('div', { class: 'stage', style: `--bg:${meta.theme.bg};--ac:${meta.theme.accent}` }, gameEl, hud);

  // --- ClientCtx -----------------------------------------------------------------------
  const players = state.players.filter((p) => !p.spectator);
  let client: ClientGame | null = null;
  const ctx: ClientCtx = {
    players, settings: state.settings, seed: state.seed, rng: createRng(state.seed),
    durationSec: practice ? 10 : resolveDuration(state.settings.duration, meta.durationSec),
    difficulty: state.settings.difficulty, speed: state.settings.speed, now: () => session.now(),
    me: session.me, isSpectator: spectator,
    send: (i) => { if (!spectator) session.sendGameInput(i); },
    audio, haptics: vibrate,
    createCanvas: (host) => createGameCanvas(host, disposers),
    controlPrefs: loadControlPrefs(gameId),
    t,
  };

  let failed = false;
  const fail = (e: unknown) => { if (failed) return; failed = true; console.error('[game]', e); el.append(h('div', { class: 'stage-error' }, t('stage.error'))); };
  if (mod) {
    try { client = mod.createClient(); client.init(ctx, gameEl); } catch (e) { fail(e); client = null; }
  } else {
    gameEl.appendChild(placeholder(meta.emoji, meta.name, meta.theme.accent));
  }
  disposers.push(session.on('snapshot', (g) => { try { client?.applySnapshot(g); } catch (e) { fail(e); } }));
  disposers.push(session.on('gameEvent', (e) => { try { ctx.onEvent?.(e); } catch (er) { fail(er); } }));

  // --- loop ----------------------------------------------------------------------------
  let raf = 0, alive = true, last = performance.now(), hudAcc = 1, total = 0, lastSec = -1;
  const loop = (now: number) => {
    if (!alive) return;
    const dt = Math.min(0.1, (now - last) / 1000); last = now;
    try { client?.render(dt); } catch (e) { fail(e); }
    hudAcc += dt;
    if (hudAcc >= 0.1) { hudAcc = 0; paintHud(); }
    raf = requestAnimationFrame(loop);
  };
  function paintHud() {
    const end = state.phaseEndsAt;
    if (end) {
      const left = Math.max(0, end - session.now());
      if (!total || left > total) total = left;
      timeNum.textContent = fmtTime(left);
      timeBar.style.width = `${total ? clamp((left / total) * 100, 0, 100) : 0}%`;
      timePill.classList.toggle('low', left < 6000);
      const sec = Math.ceil(left / 1000);
      if (sec !== lastSec) { lastSec = sec; if (sec > 0 && sec <= 5) audio.sfx('tick', { pitch: 1 + (5 - sec) * 0.05 }); }
      if (!practice) audio.setIntensity(clamp(1 - left / Math.max(1, total * 0.55), 0, 1));
    } else { timeNum.textContent = '∞'; timeBar.style.width = '100%'; }
    pts.textContent = String(state.totals[session.me] ?? 0);
    hudText.textContent = (() => { try { return client?.hud?.() ?? ''; } catch { return ''; } })();
  }
  function paintRank() {
    const order = [...state.players.filter((p) => !p.spectator)].sort((a, b) => (state.totals[b.id] ?? 0) - (state.totals[a.id] ?? 0));
    const top = order.slice(0, 5);
    const mine = order.findIndex((p) => p.id === session.me);
    const rows = top.map((p, i) => ({ p, i }));
    if (mine >= 5) rows.push({ p: order[mine], i: mine });
    const places = sharedPlaces(order.map((p) => state.totals[p.id] ?? 0)); // ties share a place
    rank.replaceChildren(...rows.map(({ p, i }) => h('li', { class: p.id === session.me ? 'me' : '', style: `--c:${p.color}` },
      h('span', { class: 'lr-pos' }, String(places[i])), h('span', { class: 'lr-e' }, p.emoji), h('b', null, String(state.totals[p.id] ?? 0)))));
  }
  paintRank(); paintHud();

  return {
    el,
    update(s) { state = s; paintRank(); },
    shown() {
      audio.music('game', meta.music);
      audio.setIntensity(0);
      mascot.setEnabled(false);
      try { client?.start(); } catch (e) { fail(e); }
      last = performance.now();
      raf = requestAnimationFrame(loop);
    },
    destroy() {
      alive = false; cancelAnimationFrame(raf);
      try { client?.end(); } catch { /* ignore */ }
      disposers.forEach((d) => d());
      audio.setIntensity(0);
      mascot.setEnabled(true);
    },
  };
}

/** Shown when a game id is not registered (mock/preview): lets you test sound + haptics. */
function placeholder(emoji: string, name: string, accent: string): HTMLElement {
  let n = 0;
  const count = h('b', { class: 'ph-count' }, '0');
  const big = h('button', { type: 'button', class: 'ph-tap', style: `--ac:${accent}` }, emoji);
  big.addEventListener('pointerdown', () => { n++; count.textContent = String(n); audio.sfx(n % 5 === 0 ? 'coin' : 'tap', { pitch: 1 + (n % 7) * 0.06 }); vibrate(12); big.classList.remove('bump'); void big.offsetWidth; big.classList.add('bump'); });
  return h('div', { class: 'placeholder' }, h('h2', null, name), big, count, h('p', null, t('stage.placeholder')));
}
