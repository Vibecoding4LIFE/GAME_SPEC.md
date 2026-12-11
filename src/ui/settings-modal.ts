// Settings sheet, reachable from every screen via the gear button.
import { DEFAULT_APP_SETTINGS, getSettings, resetSettings, setSettings, type AppSettings } from '../core/app-settings';
import { audio } from '../audio';
import { t } from '../i18n';
import { h } from './dom';
import { btn, openSheet, seg, slider, toggle } from './kit';
import { openControlEditor } from './controls-editor';
import { vibrate } from './device';

let openNow: { close(): void } | null = null;

export function openSettings(ctx: { gameId?: string } = {}): void {
  if (openNow) return;
  const s = getSettings();
  const set = <K extends keyof AppSettings>(k: K) => (v: AppSettings[K]) => setSettings({ [k]: v } as Partial<AppSettings>);
  const vol = (label: string, k: 'volMaster' | 'volMusic' | 'volSfx' | 'volVoice', sound?: () => void) => {
    const f = slider(label, s[k], 0, 1, 0.01, (v) => set(k)(v));
    f.el.querySelector('input')?.addEventListener('change', () => sound?.());
    return f.el;
  };
  const group = (title: string, ...kids: HTMLElement[]) => h('section', { class: 'set-group' }, h('h3', null, title), ...kids);
  const body = h('div', { class: 'settings' },
    group(t('set.audio'),
      toggle(t('set.mute'), s.mute, set('mute')).el,
      vol(t('set.master'), 'volMaster', () => audio.sfx('score')),
      vol(t('set.music'), 'volMusic'),
      vol(t('set.sfx'), 'volSfx', () => audio.sfx('coin')),
      vol(t('set.voice'), 'volVoice', () => audio.speak(t('set.voiceTest'))),
      toggle(t('set.voiceOn'), s.voiceOn, (v) => { set('voiceOn')(v); if (v) audio.speak(t('set.voiceTest')); }, t('set.voiceHint')).el),
    group(t('set.lang'),
      seg<'de' | 'en'>(null, [{ value: 'de', label: 'Deutsch' }, { value: 'en', label: 'English' }], s.lang, (v) => { set('lang')(v); close(); }).el),
    group(t('set.access'),
      toggle(t('set.colorBlind'), s.colorBlind, set('colorBlind'), t('set.colorBlindHint')).el,
      toggle(t('set.bigText'), s.bigText, set('bigText')).el,
      toggle(t('set.reduced'), s.reducedMotion, set('reducedMotion'), t('set.reducedHint')).el,
      toggle(t('set.contrast'), s.highContrast, set('highContrast')).el),
    group(t('set.gfx'),
      seg<AppSettings['quality']>(t('set.quality'), [{ value: 'low', label: t('set.q.low') }, { value: 'medium', label: t('set.q.med') }, { value: 'high', label: t('set.q.high') }], s.quality, set('quality')).el,
      toggle(t('set.dataSaver'), s.dataSaver, set('dataSaver'), t('set.dataSaverHint')).el),
    group(t('set.device'),
      toggle(t('set.keepAwake'), s.keepAwake, set('keepAwake')).el,
      toggle(t('set.haptics'), s.haptics, (v) => { set('haptics')(v); if (v) vibrate(40); }).el,
      slider(t('set.hapticStrength'), s.hapticStrength, 0.5, 1.5, 0.1, (v) => set('hapticStrength')(v), (v) => `${Math.round(v * 100)}%`).el),
    group(t('set.controls'),
      btn('🎮 ' + t('set.controlsEdit'), { kind: 'cyan', onClick: () => { close(); openControlEditor(ctx.gameId); } })),
    btn(t('set.reset'), { kind: 'ghost', onClick: () => { resetSettings(); close(); } }));
  const sheet = openSheet(t('set.title'), body, { onClose: () => { openNow = null; } });
  const close = () => sheet.close();
  openNow = sheet;
  void DEFAULT_APP_SETTINGS;
}
