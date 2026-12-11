// Debug / test mode ("?debug=1"): a small floating bug button for the host that opens a sheet with
// bots, every registered game (hidden ones too) with a "start now" button, simulated latency, per-player
// link/ping and "skip phase". The flag is remembered in sessionStorage because app.ts later replaces
// the URL with the invite link (which has no ?debug).
import { GAMES } from '../core/registry';
import type { RoomState } from '../core/types';
import type { Session } from '../net/session-api';
import { t } from '../i18n';
import { h, setKids } from './dom';
import { btn, openSheet, slider } from './kit';
import { gameInfo } from './catalog';

const KEY = 'debug';

/** True when the URL had ?debug=1 (now or earlier in this tab). Call once at start-up to persist it. */
export function isDebug(): boolean {
  try {
    if (new URLSearchParams(location.search).has('debug')) sessionStorage.setItem(KEY, '1');
    return sessionStorage.getItem(KEY) === '1';
  } catch {
    return new URLSearchParams(location.search).has('debug');
  }
}

export interface DebugHost { readonly activeSession: Session | null; onUpdate?: () => void }

let latency = 0; // remembered between openings of the sheet

export function initDebugMenu(root: HTMLElement, app: DebugHost): void {
  if (!isDebug()) return;
  const fab = h('button', { class: 'dbg-fab', type: 'button', 'aria-label': t('dbg.open'), title: t('dbg.open'), hidden: true }, '🐞');
  fab.addEventListener('click', () => { const s = app.activeSession; if (s?.isHost()) openDebugSheet(s); });
  root.appendChild(fab);
  const prev = app.onUpdate;
  app.onUpdate = () => { prev?.(); fab.hidden = !app.activeSession?.isHost(); };
}

function openDebugSheet(session: Session): void {
  const phase = h('div', { class: 'dbg-phase' });
  const skip = btn(t('dbg.skip'), { kind: 'yellow', onClick: () => session.host({ a: 'debugSkipPhase' }) });
  const bots = h('div', { class: 'dbg-bots' });
  const players = h('ul', { class: 'dbg-players' });
  const ping = slider(t('dbg.ping'), latency, 0, 500, 10, (v) => { latency = v; session.host({ a: 'debugPing', ms: v }); }, (v) => t('dbg.pingVal', { n: Math.round(v) }));

  const paint = (s: RoomState) => {
    phase.textContent = t('dbg.phase', { p: `${s.phase}${s.playlist.length ? ` (${s.round + 1}/${s.playlist.length})` : ''}` });
    skip.disabled = s.phase === 'lobby' || s.phase === 'final';
    const botList = s.players.filter((p) => p.isBot);
    setKids(bots,
      h('b', null, `${t('dbg.bots')}: ${botList.length}`),
      h('div', { class: 'dbg-row' },
        btn(`+ ${t('dbg.addBot')}`, { kind: 'mint', disabled: s.phase !== 'lobby', onClick: () => session.host({ a: 'addBot' }) }),
        btn(`− ${t('dbg.removeBot')}`, { kind: 'ghost', disabled: s.phase !== 'lobby' || botList.length === 0, onClick: () => { const b = botList[botList.length - 1]; if (b) session.host({ a: 'removeBot', id: b.id }); } })),
      s.phase !== 'lobby' ? h('small', null, t('dbg.botsHint')) : null);
    setKids(players, ...s.players.map((p) => h('li', null,
      h('span', null, `${p.emoji} ${p.name}`),
      h('span', { class: 'tag' }, p.isBot ? 'BOT' : !p.connected ? t('lobby.offline') : p.link === 'p2p' ? 'P2P' : p.link === 'relay' ? 'Relay' : '–'),
      h('b', null, p.pingMs != null && !p.isBot ? `${Math.round(p.pingMs)} ms` : ''))));
  };

  const list = h('div', { class: 'dbg-games' }, GAMES.map((g) => {
    const info = gameInfo(g.meta.id);
    return h('div', { class: 'dbg-game' },
      h('span', { class: 'dbg-ge' }, info.emoji),
      h('div', null, h('b', null, info.name), h('small', null, `${g.meta.id}${g.meta.hidden ? ` · ${t('dbg.hidden')}` : ''}`)),
      btn(t('dbg.start'), { kind: 'pink', class: 'dbg-go', onClick: () => { session.host({ a: 'debugStartGame', gameId: g.meta.id }); sheet.close(); } }));
  }));

  const body = h('div', { class: 'dbg' },
    h('section', null, phase, skip),
    h('section', null, bots),
    h('section', null, ping.el),
    h('section', null, h('h3', null, t('dbg.players')), players),
    h('section', null, h('h3', null, t('dbg.games')), list));
  const off = session.on('state', paint);
  const sheet = openSheet(t('dbg.title'), body, { onClose: off });
  if (session.state) paint(session.state);
}
