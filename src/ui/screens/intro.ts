import type { Category } from '../../core/types';
import type { Session } from '../../net/session-api';
import { audio } from '../../audio';
import { t } from '../../i18n';
import { h, isTouch } from '../dom';
import { btn, chip } from '../kit';
import { gameInfo } from '../catalog';
import { CAT_EMOJI } from '../host-settings';
import type { Screen } from '../router';

/** Mini animation placeholder per category (pure CSS, see .anim in styles.css). */
export function miniAnim(cat: Category): HTMLElement {
  return h('div', { class: `anim a-${cat}`, 'aria-hidden': 'true' }, [0, 1, 2, 3, 4].map((i) => h('i', { style: `--i:${i}` })));
}

export function createIntroScreen(session: Session): Screen {
  const st = session.state!;
  const id = st.playlist[st.round];
  const g = gameInfo(id);
  const total = Math.max(1000, st.phaseEndsAt - session.now());
  const spectator = !!session.meAsPlayer()?.spectator;
  const ringNum = h('b', null, String(Math.ceil(total / 1000)));
  const R = 44, C = 2 * Math.PI * R;
  const ringArc = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  for (const [k, v] of Object.entries({ class: 'ring-arc', cx: 50, cy: 50, r: R, fill: 'none', 'stroke-dasharray': C })) ringArc.setAttribute(k, String(v));
  const ring = h('div', { class: 'ring' });
  ring.innerHTML = `<svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="${R}" fill="none" class="ring-bg"/></svg>`;
  ring.querySelector('svg')!.appendChild(ringArc);
  ring.append(ringNum);
  let skipped = false;
  const skip = btn(t('intro.skip'), { kind: 'ghost', onClick: () => { skipped = true; skip.disabled = true; skip.querySelector('.btn-label')!.textContent = t('intro.skipped'); session.skipIntro(); } });
  const hints = [h('li', null, h('span', { class: 'hint-ico' }, '👆'), g.controls.hint)];
  if (!isTouch() && g.controls.keyboardHint) hints.push(h('li', null, h('span', { class: 'hint-ico' }, '⌨️'), g.controls.keyboardHint));
  const el = h('div', { class: 'intro', style: `--bg:${g.theme.bg};--ac:${g.theme.accent}` },
    h('div', { class: 'intro-top' }, chip(t('intro.round', { n: st.round + 1, of: st.playlist.length }), 'c2'), st.settings.finalDouble && st.round === st.playlist.length - 1 ? chip(t('intro.double'), 'c1') : null),
    h('article', { class: 'intro-card' },
      h('div', { class: 'intro-emoji', 'aria-hidden': 'true' }, g.emoji),
      h('h1', null, g.name),
      h('div', { class: 'intro-tags' }, chip(`${CAT_EMOJI[g.category]} ${t(`cat.${g.category}`)}`), chip(`👥 ${g.minPlayers}–${g.maxPlayers}`), g.formats.slice(0, 2).map((f) => chip(t(`fmt.${f}`)))),
      h('p', { class: 'intro-desc' }, g.description),
      miniAnim(g.category),
      h('ul', { class: 'intro-hints' }, hints)),
    h('div', { class: 'intro-bottom' }, ring, h('div', { class: 'intro-side' }, h('p', { class: 'intro-ready' }, spectator ? t('intro.spectator') : t('intro.ready')), spectator ? null : skip)));
  let raf = 0, alive = true;
  const tick = () => {
    if (!alive) return;
    const rem = Math.max(0, (session.state?.phaseEndsAt ?? 0) - session.now());
    ringArc.setAttribute('stroke-dashoffset', String(C * (1 - Math.min(1, rem / total))));
    ringNum.textContent = String(Math.ceil(rem / 1000));
    raf = requestAnimationFrame(tick);
  };
  void skipped;
  return { el, shown: () => { audio.music('intro'); audio.sfx('whoosh'); raf = requestAnimationFrame(tick); }, destroy: () => { alive = false; cancelAnimationFrame(raf); } };
}
