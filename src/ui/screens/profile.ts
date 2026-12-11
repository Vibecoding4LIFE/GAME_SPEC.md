import type { Profile } from '../../core/types';
import { AVATAR_COLORS, AVATAR_EMOJIS } from '../../core/defaults';
import { cleanName, randomProfile } from '../../core/profile';
import { audio } from '../../audio';
import { t } from '../../i18n';
import { h } from '../dom';
import { avatar, btn, iconBtn } from '../kit';
import { ICONS } from '../dom';
import type { Screen } from '../router';

export interface ProfileOpts { initial?: Profile | null; submitLabel: string; onDone(p: Profile): void; onBack(): void }

/** Name + emoji + colour picker with live preview. */
export function createProfileScreen(o: ProfileOpts): Screen {
  const p: Profile = { ...(o.initial ?? randomProfile()) };
  const preview = h('div', { class: 'prof-prev' });
  const name = h('input', { class: 'inp big-inp', type: 'text', maxLength: 16, value: p.name, placeholder: t('profile.namePh'), autocomplete: 'nickname', enterKeyHint: 'done' });
  const nameChip = h('div', { class: 'prof-name' });
  const paint = () => {
    preview.replaceChildren(avatar(p, 112));
    nameChip.textContent = cleanName(name.value) || t('profile.namePh');
    emojis.forEach((b, i) => b.classList.toggle('on', AVATAR_EMOJIS[i] === p.emoji));
    colors.forEach((b, i) => b.classList.toggle('on', AVATAR_COLORS[i] === p.color));
    go.disabled = cleanName(name.value).length < 1;
  };
  const emojis = AVATAR_EMOJIS.map((e) => { const b = h('button', { type: 'button', class: 'pick-e', 'aria-label': e }, e); b.addEventListener('click', () => { p.emoji = e; audio.sfx('tap'); paint(); }); return b; });
  const colors = AVATAR_COLORS.map((c, i) => {
    const b = h('button', { type: 'button', class: 'pick-c', style: `--c:${c}`, 'aria-label': `${t('profile.color')} ${i + 1}` }, h('span', { class: 'sym', 'aria-hidden': 'true' }, ['●', '▲', '■', '◆', '★', '✚', '♥', '♠', '♣', '⬟', '✦', '⬢'][i]));
    b.addEventListener('click', () => { p.color = c; audio.sfx('tap'); paint(); });
    return b;
  });
  const go = btn(o.submitLabel, { kind: 'pink', class: 'big', onClick: () => { p.name = cleanName(name.value); o.onDone(p); } });
  const dice = btn('🎲 ' + t('profile.random'), { kind: 'ghost', onClick: () => { const r = randomProfile(); Object.assign(p, r); name.value = r.name; paint(); } });
  name.addEventListener('input', paint);
  name.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !go.disabled) go.click(); });
  const el = h('div', { class: 'page prof' },
    h('header', { class: 'page-head' }, iconBtn(ICONS.back, t('common.back'), o.onBack), h('h1', null, t('profile.title'))),
    h('div', { class: 'prof-body' },
      h('div', { class: 'prof-left' }, preview, nameChip, dice),
      h('div', { class: 'prof-right' },
        h('label', { class: 'row col' }, h('span', { class: 'row-label' }, t('profile.name')), name),
        h('div', { class: 'row col' }, h('span', { class: 'row-label' }, t('profile.emoji')), h('div', { class: 'pick-grid' }, emojis)),
        h('div', { class: 'row col' }, h('span', { class: 'row-label' }, t('profile.color')), h('div', { class: 'pick-grid colors' }, colors)))),
    h('footer', { class: 'page-foot' }, go));
  paint();
  return { el, shown: () => { if (!o.initial) name.select(); } };
}
