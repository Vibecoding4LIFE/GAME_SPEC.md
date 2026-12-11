import type { PlayerId, RoomState } from '../../core/types';
import type { Session } from '../../net/session-api';
import { audio } from '../../audio';
import { t } from '../../i18n';
import { h } from '../dom';
import { avatar } from '../kit';
import { gameInfo } from '../catalog';
import type { Screen } from '../router';

const LINES = 12;
function facts(s: RoomState): string[] {
  const out: string[] = [];
  const ranked = [...s.players].filter((p) => !p.spectator).sort((a, b) => (s.totals[b.id] ?? 0) - (s.totals[a.id] ?? 0));
  if (ranked.length >= 2) {
    const [a, b] = ranked; const gap = (s.totals[a.id] ?? 0) - (s.totals[b.id] ?? 0);
    out.push(gap === 0 ? t('fact.tie', { a: a.name, b: b.name }) : t('fact.gap', { n: gap, a: a.name, b: b.name }));
    out.push(t('fact.lead', { a: a.name, n: s.totals[a.id] ?? 0 }));
  }
  const wins: Record<PlayerId, number> = {};
  for (const r of s.history) for (const p of r.ranking.placements) if (p.place === 1) wins[p.playerId] = (wins[p.playerId] ?? 0) + 1;
  const noWin = ranked.filter((p) => !wins[p.id]);
  if (noWin.length && s.history.length >= 2) out.push(t('fact.noWin', { a: noWin[noWin.length - 1].name }));
  const best = Object.entries(wins).sort((a, b) => b[1] - a[1])[0];
  if (best && best[1] >= 2) out.push(t('fact.wins', { a: s.players.find((p) => p.id === best[0])?.name ?? '?', n: best[1] }));
  return out;
}

export function createTransitionScreen(session: Session): Screen {
  const st = session.state!;
  const next = st.playlist[st.round + 1];
  const g = next ? gameInfo(next) : null;
  const fl = facts(st);
  const fact = fl.length ? fl[Math.floor(Math.random() * fl.length)] : t('fact.default');
  const total = Math.max(1000, st.phaseEndsAt - session.now());
  const bar = h('i');
  let pick: string | null = null;
  const candidates = [...st.players].filter((p) => !p.spectator).slice(0, 4);
  const pollBtns = candidates.map((p) => {
    const b = h('button', { type: 'button', class: 'poll-b', style: `--c:${p.color}` }, avatar(p, 40), h('span', null, p.name));
    b.addEventListener('click', () => { pick = p.id; audio.sfx('score'); pollBtns.forEach((x) => x.classList.toggle('on', x === b)); void pick; });
    return b;
  });
  const el = h('div', { class: 'transition', style: g ? `--bg:${g.theme.bg};--ac:${g.theme.accent}` : '' },
    h('div', { class: 'tr-line' }, h('span', { class: 'tr-quote', 'aria-hidden': 'true' }, '“'), h('p', null, t(`trans.line${1 + Math.floor(Math.random() * LINES)}`))),
    h('div', { class: 'tr-fact card' }, h('small', null, t('trans.factLabel')), h('p', null, fact)),
    candidates.length >= 2 ? h('div', { class: 'tr-poll card' }, h('small', null, t('trans.poll')), h('div', { class: 'poll' }, pollBtns), h('small', { class: 'soon' }, t('trans.pollSoon'))) : null,
    g ? h('div', { class: 'tr-next' }, h('span', { class: 'tr-next-e' }, g.emoji), h('div', null, h('small', null, t('trans.next')), h('b', null, g.name))) : null,
    h('div', { class: 'tr-bar', 'aria-hidden': 'true' }, bar));
  let raf = 0, alive = true;
  const tick = () => { if (!alive) return; const rem = Math.max(0, st.phaseEndsAt - session.now()); bar.style.width = `${Math.min(100, (rem / total) * 100)}%`; raf = requestAnimationFrame(tick); };
  return { el, shown: () => { audio.music('intro'); raf = requestAnimationFrame(tick); }, destroy: () => { alive = false; cancelAnimationFrame(raf); } };
}
