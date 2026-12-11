import './ui/styles.css';
import { applyDocumentClasses, getSettings } from './core/app-settings';
import { setLang } from './i18n';
import { audio } from './audio';
import { App } from './ui/app';
import { h, ICONS, svgIcon } from './ui/dom';
import { initWakeLock } from './ui/device';
import { mascot } from './ui/mascot';
import { initReactionLayer } from './ui/reactions';
import { Router } from './ui/router';
import { openSettings } from './ui/settings-modal';
import { initToasts } from './ui/toast';
import { initDebugMenu } from './ui/debug';
import { t } from './i18n';

applyDocumentClasses();
setLang(getSettings().lang);

const root = document.getElementById('app')!;
const screens = h('div', { id: 'screens' });
const wipe = h('div', { id: 'wipe', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i'));
const overlay = h('div', { id: 'overlay' });
const modal = h('div', { id: 'modal-root' });
root.append(screens, wipe, overlay, modal);

const app = new App(new Router(screens, wipe));
initToasts(overlay);
initReactionLayer(overlay);
mascot.init(overlay);
const gear = h('button', { class: 'gear', type: 'button', 'aria-label': t('set.title'), title: t('set.title') }, svgIcon(ICONS.gear));
gear.addEventListener('click', () => { audio.sfx('click'); openSettings({ gameId: app.stageGameId }); });
overlay.appendChild(gear);
initDebugMenu(overlay, app); // only with ?debug=1
initWakeLock();
window.addEventListener('contextmenu', (e) => { if ((e.target as HTMLElement).closest?.('.stage,.ctl-layer,.editor')) e.preventDefault(); });
void app.boot();
