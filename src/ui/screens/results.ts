import type { Placement, Player, RoomState } from '../../core/types';
import type { Session } from '../../net/session-api';
import { audio } from '../../audio';
import { reducedMotion } from '../../core/app-settings';
import { t } from '../../i18n';
import { h } from '../dom';
import { avatar, placeSymbol } from '../kit';
import { createConfetti } from '../confetti';
import { gameInfo } from '../catalog';
import { vibrate } from '../device';
import { sharedPlaces } from '../titles';
import type { Screen } from '../router';

const nameOf = (s: RoomState, id: string): Player | undefined => s.players.find((p) => p.id === id);

export function createResultsScreen(session: Session): Screen {
  let st: RoomState = session.state!;
  const rec = st.history[st.history.length - 1];
  const g = gameInfo(rec?.gameId ?? st.playlist[st.round]);
  const plc = [...(rec?.ranking.placements ?? [])].sort((a, b) => a.place - b.place || b.score - a.score);
  const gained: Record<string, number> = {};
  for (const p of plc) gained[p.playerId] = p.points ?? 0;
  const rm = reducedMotion();

  // podium: visual order 2nd, 1st, 3rd
  const top = plc.slice(0, 3);
  const slot = (p: Placement | undefined, cls: string, i: number) => {
    if (!p) return h('div', { class: `pod ${cls} empty` });
    const pl = nameOf(st, p.playerId);
    return h('div', { class: `pod ${cls} p${p.place}`, style: `--d:${rm ? 0 : [1.6, 0.9, 0.3][i]}s;--c:${pl?.color ?? '#fff'}` },
      h('div', { class: 'pod-who' }, pl ? avatar(pl, 52) : null, h('b', null, pl?.name ?? '?'), h('small', null, String(p.score)), h('span', { class: 'plus' }, `+${p.points ?? 0}`)),
      h('div', { class: 'pod-block' }, h('span', { class: 'pod-n' }, String(p.place)), h('i', { class: 'sym' }, placeSymbol(p.place))));
  };
  const podium = h('div', { class: 'podium' }, slot(top[1], 'second', 1), slot(top[0], 'first', 0), slot(top[2], 'third', 2));
  const rest = plc.slice(3);
  const restList = rest.length ? h('ol', { class: 'rest', start: 4 }, rest.map((p) => { const pl = nameOf(st, p.playerId); return h('li', null, h('span', { class: 'rk' }, String(p.place)), pl ? avatar(pl, 30) : null, h('span', { class: 'rn' }, pl?.name ?? '?'), h('small', null, String(p.score)), h('b', { class: 'plus' }, `+${p.points ?? 0}`)); })) : null;
  const hl = rec?.ranking.highlights.length ? h('div', { class: 'hls' }, rec.ranking.highlights.map((x) => { const pl = nameOf(st, x.playerId); return h('div', { class: 'hl' }, h('span', { class: 'hl-e' }, '✨'), h('div', null, h('b', null, x.title), h('small', null, `${pl?.emoji ?? ''} ${pl?.name ?? ''}${x.detail ? ' · ' + x.detail : ''}`))); })) : null;

  // overall standings with FLIP animation
  const final = [...st.players.filter((p) => !p.spectator || st.totals[p.id] != null)].sort((a, b) => (st.totals[b.id] ?? 0) - (st.totals[a.id] ?? 0));
  const prevTotal = (id: string) => (st.totals[id] ?? 0) - (gained[id] ?? 0);
  const before = [...final].sort((a, b) => prevTotal(b.id) - prevTotal(a.id));
  const list = h('ol', { class: 'standings' });
  const rows = new Map<string, { li: HTMLElement; pts: HTMLElement; mv: HTMLElement; pos: HTMLElement }>();
  for (const p of before) {
    const pts = h('b', { class: 'st-pts' }, String(prevTotal(p.id)));
    const mv = h('span', { class: 'mv' });
    const pos = h('span', { class: 'rk' }, '');
    const li = h('li', { class: p.id === session.me ? 'me' : '', style: `--c:${p.color}` }, pos, avatar(p, 34), h('span', { class: 'rn' }, p.name), mv, pts);
    rows.set(p.id, { li, pts, mv, pos }); list.appendChild(li);
  }
  // Rank numbers share places on equal totals (30/30/17 -> 1, 1, 3). `value` = the totals this list order is based on.
  const renumber = (value: (id: string) => number) => {
    const ids = [...list.children].map((li) => [...rows].find(([, r]) => r.li === li)?.[0] ?? '');
    const places = sharedPlaces(ids.map(value));
    ids.forEach((id, i) => { if (id) rows.get(id)!.pos.textContent = String(places[i]); });
  };
  renumber(prevTotal);
  const el = h('div', { class: 'results', style: `--ac:${g.theme.accent}` },
    h('header', { class: 'res-head' }, h('span', { class: 'res-e' }, g.emoji), h('h1', null, t('res.title', { name: g.name }))),
    h('div', { class: 'res-cols' },
      h('div', { class: 'res-left' }, plc.length ? podium : h('p', { class: 'hint' }, t('res.none')), restList, hl),
      h('div', { class: 'res-right' }, h('h3', null, t('res.overall')), list)));
  const cf = createConfetti(el);
  const timers: number[] = [];
  const later = (fn: () => void, ms: number) => { timers.push(window.setTimeout(fn, ms)); };

  const animateStandings = () => {
    const first = new Map([...rows].map(([id, r]) => [id, r.li.getBoundingClientRect().top]));
    const oldIdx = new Map(before.map((p, i) => [p.id, i]));
    for (const p of final) list.appendChild(rows.get(p.id)!.li);
    renumber((id) => st.totals[id] ?? 0);
    final.forEach((p, i) => {
      const r = rows.get(p.id)!;
      const d = (oldIdx.get(p.id) ?? i) - i;
      if (d !== 0) { r.mv.textContent = `${d > 0 ? '▲' : '▼'}${Math.abs(d)}`; r.mv.className = `mv ${d > 0 ? 'up' : 'down'}`; }
      if (!rm) {
        const dy = (first.get(p.id) ?? 0) - r.li.getBoundingClientRect().top;
        r.li.style.transition = 'none'; r.li.style.transform = `translateY(${dy}px)`;
        void r.li.offsetWidth;
        r.li.style.transition = 'transform .9s cubic-bezier(.2,.9,.25,1.15)'; r.li.style.transform = '';
      }
      const from = prevTotal(p.id), to = st.totals[p.id] ?? 0;
      if (rm || from === to) r.pts.textContent = String(to);
      else { const t0 = performance.now(); const step = (now: number) => { const k = Math.min(1, (now - t0) / 900); r.pts.textContent = String(Math.round(from + (to - from) * k)); if (k < 1) requestAnimationFrame(step); }; requestAnimationFrame(step); }
      if (gained[p.id]) r.li.classList.add('gain');
    });
    audio.sfx('whoosh');
  };

  return {
    el,
    update(s) { st = s; },
    shown() {
      audio.music('results');
      if (rm) { for (const p of final) rows.get(p.id)!.pts.textContent = String(st.totals[p.id] ?? 0); animateStandings(); return; }
      later(() => audio.sfx('pop', { pitch: 0.9 }), 300);
      later(() => audio.sfx('pop', { pitch: 1.1 }), 900);
      later(() => { audio.sfx('win'); vibrate([40, 30, 80]); const r = el.querySelector('.pod.first')?.getBoundingClientRect(), b = el.getBoundingClientRect(); if (r) cf.burst(r.left - b.left + r.width / 2, r.top - b.top + 40, 90); }, 1700);
      later(animateStandings, 3000);
    },
    destroy() { timers.forEach(clearTimeout); cf.destroy(); },
  };
}
