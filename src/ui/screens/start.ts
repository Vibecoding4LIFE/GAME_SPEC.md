import { h } from '../dom';
import { btn } from '../kit';
import { t } from '../../i18n';
import type { Screen } from '../router';
import { audio } from '../../audio';
import type { Profile } from '../../core/types';
import { avatar } from '../kit';

export function logo(): HTMLElement {
  const parts: [string, string][] = [['1', 'c1'], ['-', 'dash'], ['2', 'c2'], ['-', 'dash'], ['3', 'c3'], ['4', 'c4']];
  return h('div', { class: 'logo', role: 'img', 'aria-label': '1-2-34' },
    parts.map(([ch, cls], i) => h('span', { class: `lg ${cls}`, style: `--i:${i}`, 'aria-hidden': 'true' }, ch)));
}

export interface StartActions { create(): void; join(): void; leaderboards(): void; stats(): void; settings(): void; howto(): void; profile(): void; me: Profile | null }

export function createStartScreen(a: StartActions): Screen {
  const confettiBg = h('div', { class: 'bg-confetti', 'aria-hidden': 'true' },
    Array.from({ length: 18 }, (_, i) => h('i', { style: `--i:${i};--x:${(i * 53) % 100}%;--s:${8 + ((i * 7) % 14)}px;--d:${6 + ((i * 3) % 7)}s` })));
  const menu = h('div', { class: 'start-menu' },
    btn(t('start.create'), { kind: 'pink', class: 'big', onClick: a.create }),
    btn(t('start.join'), { kind: 'yellow', class: 'big', onClick: a.join }),
    h('div', { class: 'tile-row' },
      tile('🏆', t('start.leaderboards'), a.leaderboards),
      tile('📊', t('start.stats'), a.stats),
      tile('⚙️', t('start.settings'), a.settings),
      tile('❓', t('start.howto'), a.howto)));
  const meBtn = a.me ? h('button', { type: 'button', class: 'me-chip', 'aria-label': t('start.profile'), on: { click: () => { audio.sfx('click'); a.profile(); } } }, avatar(a.me, 34), h('span', null, a.me.name)) : null;
  const el = h('div', { class: 'start' }, confettiBg, meBtn,
    h('div', { class: 'start-hero' }, logo(), h('p', { class: 'tagline' }, t('start.tagline'))),
    menu);
  return { el, shown: () => audio.music('start') };
}

function tile(emoji: string, label: string, on: () => void): HTMLElement {
  const b = h('button', { class: 'tile', type: 'button' }, h('span', { class: 'tile-e', 'aria-hidden': 'true' }, emoji), h('span', null, label));
  b.addEventListener('click', () => { audio.sfx('click'); on(); });
  return b;
}
