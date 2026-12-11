import type { RoomState } from '../../core/types';
import type { Session } from '../../net/session-api';
import { audio } from '../../audio';
import { reducedMotion } from '../../core/app-settings';
import { t } from '../../i18n';
import { h } from '../dom';
import { avatar, btn, placeSymbol } from '../kit';
import { createConfetti } from '../confetti';
import { computeTitles, standings } from '../titles';
import { vibrate } from '../device';
import type { Screen } from '../router';

export function createFinalScreen(session: Session, a: { leave(): void }): Screen {
  let st: RoomState = session.state!;
  const order = standings(st);
  const byId = (id: string) => st.players.find((p) => p.id === id)!;
  const titles = computeTitles(st);
  const rm = reducedMotion();
  const slot = (i: number, cls: string, delay: number) => {
    const id = order[i]; if (!id) return h('div', { class: `pod ${cls} empty` });
    const p = byId(id);
    return h('div', { class: `pod ${cls} p${i + 1}`, style: `--d:${rm ? 0 : delay}s;--c:${p.color}` },
      h('div', { class: 'pod-who' }, i === 0 ? h('div', { class: 'trophy', 'aria-hidden': 'true' }, '🏆') : null, avatar(p, i === 0 ? 76 : 56), h('b', null, p.name), h('small', null, t('final.pts', { n: st.totals[id] ?? 0 }))),
      h('div', { class: 'pod-block' }, h('span', { class: 'pod-n' }, String(i + 1)), h('i', { class: 'sym' }, placeSymbol(i + 1))));
  };
  const winner = order[0] ? byId(order[0]) : null;
  const titleGrid = h('div', { class: 'titles' }, order.map((id, i) => {
    const p = byId(id); const ti = titles[id];
    return h('div', { class: `title-card${id === session.me ? ' me' : ''}`, style: `--c:${p.color};--i:${i}` }, avatar(p, 44), h('div', null, h('b', null, p.name), h('span', { class: 'ttl' }, `${ti.emoji} ${t(ti.key)}`)), h('span', { class: 'tpts' }, String(st.totals[id] ?? 0)));
  }));
  const actions = h('div', { class: 'final-actions' });
  const renderActions = () => {
    actions.replaceChildren(...(session.isHost() ? [
      btn(t('final.again'), { kind: 'pink', class: 'big', onClick: () => session.host({ a: 'again', newSelection: false }) }),
      btn(t('final.newSel'), { kind: 'yellow', onClick: () => session.host({ a: 'again', newSelection: true }) }),
      btn(t('final.toLobby'), { kind: 'cyan', onClick: () => session.host({ a: 'toLobby' }) }),
    ] : [h('p', { class: 'waiting' }, h('span', { class: 'dots' }, h('i'), h('i'), h('i')), t('final.waitHost'))]), btn(t('final.leave'), { kind: 'ghost', onClick: a.leave }));
  };
  renderActions();
  const el = h('div', { class: 'final' },
    h('header', { class: 'final-head' }, h('h1', null, t('final.title')), winner ? h('p', null, t('final.winner', { name: winner.name })) : null),
    h('div', { class: 'final-cols' },
      h('div', { class: 'final-left' }, h('div', { class: 'podium big' }, slot(1, 'second', 1.4), slot(0, 'first', 2.4), slot(2, 'third', 0.6))),
      h('div', { class: 'final-right' }, h('h3', null, t('final.titles')), titleGrid)),
    actions);
  const cf = createConfetti(el);
  const timers: number[] = [];
  return {
    el,
    update(s) { st = s; renderActions(); },
    shown() {
      audio.music('final');
      if (rm) return;
      timers.push(window.setTimeout(() => { audio.sfx('win'); vibrate([60, 40, 60, 40, 160]); cf.burst(el.clientWidth / 2, el.clientHeight * 0.35, 140); cf.rain(true); }, 2500));
      timers.push(window.setTimeout(() => cf.burst(el.clientWidth * 0.2, el.clientHeight * 0.5, 60), 3300));
      timers.push(window.setTimeout(() => cf.burst(el.clientWidth * 0.8, el.clientHeight * 0.5, 60), 3600));
    },
    destroy() { timers.forEach(clearTimeout); cf.destroy(); },
  };
}
