import type { Session } from '../../net/session-api';
import { audio } from '../../audio';
import { t } from '../../i18n';
import { h } from '../dom';
import { vibrate } from '../device';
import type { Screen } from '../router';

/** Big "3, 2, 1, Los!" synchronised to the shared clock (phaseEndsAt). */
export function createCountdownScreen(session: Session): Screen {
  const num = h('div', { class: 'cd-num' });
  const el = h('div', { class: 'countdown' }, h('p', { class: 'cd-title' }, t('cd.title')), num, h('div', { class: 'cd-rings', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')));
  let last = -99, raf = 0, alive = true;
  const tick = () => {
    if (!alive) return;
    const end = session.state?.phaseEndsAt ?? 0;
    const rem = end ? end - session.now() : 3000;
    const n = rem <= 0 ? 0 : Math.min(3, Math.ceil(rem / 1000));
    if (n !== last) {
      last = n;
      num.textContent = n > 0 ? String(n) : t('cd.go');
      num.className = `cd-num ${n > 0 ? 'n' + n : 'go'}`;
      void num.offsetWidth; num.classList.add('pop');
      if (n > 0) { audio.sfx('countdown', { pitch: 1 + (3 - n) * 0.12 }); vibrate(30); } else { audio.sfx('go'); vibrate([60, 40, 120]); }
    }
    raf = requestAnimationFrame(tick);
  };
  return { el, shown: () => { audio.music('intro'); raf = requestAnimationFrame(tick); }, destroy: () => { alive = false; cancelAnimationFrame(raf); } };
}
