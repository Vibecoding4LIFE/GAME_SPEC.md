// Placeholder pages (leaderboards, stats, how-to) and generic message screen.
import { t } from '../../i18n';
import { h, ICONS } from '../dom';
import { btn, iconBtn } from '../kit';
import { CATALOG } from '../catalog';
import type { Screen } from '../router';

export function createInfoPage(kind: 'leaderboards' | 'stats' | 'howto', onBack: () => void): Screen {
  const body = h('div', { class: 'info-body' });
  if (kind === 'howto') {
    body.append(h('ol', { class: 'howto' }, ['howto.1', 'howto.2', 'howto.3', 'howto.4', 'howto.5'].map((k, i) => h('li', null, h('b', { class: `n c${(i % 4) + 1}` }, String(i + 1)), h('span', null, t(k))))));
    body.append(h('h2', { class: 'sub' }, t('howto.games')), h('div', { class: 'game-grid' }, CATALOG.map((g) => h('div', { class: 'game-mini', style: `--bg:${g.theme.bg};--ac:${g.theme.accent}` }, h('span', { class: 'ge' }, g.emoji), h('span', null, g.name)))));
  } else {
    body.append(h('div', { class: 'empty' }, h('div', { class: 'empty-e' }, kind === 'leaderboards' ? '🏆' : '📊'), h('h2', null, t(`${kind}.title`)), h('p', null, t('soon.text'))));
  }
  const el = h('div', { class: 'page info' }, h('header', { class: 'page-head' }, iconBtn(ICONS.back, t('common.back'), onBack), h('h1', null, t(`${kind}.title`))), body);
  return { el };
}

export function createMessageScreen(o: { emoji: string; title: string; text: string; action: string; onAction(): void; secondary?: { label: string; on(): void } }): Screen {
  return {
    el: h('div', { class: 'page msg' }, h('div', { class: 'msg-card' }, h('div', { class: 'msg-e' }, o.emoji), h('h1', null, o.title), h('p', null, o.text),
      btn(o.action, { kind: 'pink', class: 'big', onClick: o.onAction }), o.secondary ? btn(o.secondary.label, { kind: 'ghost', onClick: o.secondary.on }) : null)),
  };
}

export function createLoadingScreen(): Screen & { progress(p: number): void } {
  const tips = ['loading.tip1', 'loading.tip2', 'loading.tip3', 'loading.tip4', 'loading.tip5', 'loading.tip6'];
  let i = Math.floor(Math.random() * tips.length);
  const tip = h('p', { class: 'tip' }, t(tips[i]));
  const bar = h('i');
  const timer = window.setInterval(() => { i = (i + 1) % tips.length; tip.classList.remove('swap'); void tip.offsetWidth; tip.classList.add('swap'); tip.textContent = t(tips[i]); }, 2600);
  const balls = h('div', { class: 'load-balls', 'aria-hidden': 'true' }, [0, 1, 2, 3].map((n) => h('i', { class: `c${n + 1}`, style: `--i:${n}` })));
  const el = h('div', { class: 'page loading' }, h('div', { class: 'load-card' }, balls, h('div', { class: 'load-title' }, t('loading.title')),
    h('div', { class: 'bar', role: 'progressbar', 'aria-valuemin': 0, 'aria-valuemax': 100 }, bar), tip));
  return { el, progress: (p) => { bar.style.width = `${Math.round(p * 100)}%`; }, destroy: () => clearInterval(timer) };
}
