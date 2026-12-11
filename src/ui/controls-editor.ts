// Controls editor: drag & drop widgets, size/opacity/handedness/stick mode/sensitivity, live test area.
import type { ControlPrefs } from '../core/game-api';
import { loadControlPrefs, resetControlPrefs, saveControlPrefs, positionOf, widgetsFor } from '../input/prefs';
import { mountControls, type Controls } from '../input';
import { t } from '../i18n';
import { clamp, h, ICONS } from './dom';
import { btn, iconBtn, seg, slider, toggle } from './kit';
import { CATALOG, gameInfo, pickableGames } from './catalog';
import { vibrate } from './device';

export function openControlEditor(startGameId?: string): { close(): void } {
  const games = pickableGames().metas;
  let gameId = startGameId && (games.some((g) => g.id === startGameId) || CATALOG.some((g) => g.id === startGameId)) ? startGameId : (games.find((g) => widgetsFor(g.controls).length)?.id ?? games[0].id);
  let prefs: ControlPrefs = loadControlPrefs(gameId);
  let mode: 'arrange' | 'test' = 'arrange';
  let live: Controls | null = null;

  const stage = h('div', { class: 'ed-stage' });
  const readout = h('div', { class: 'ed-read', 'aria-live': 'off' });
  const note = h('div', { class: 'ed-note' });
  const panel = h('div', { class: 'ed-panel' });
  const select = h('select', { class: 'inp ed-select', 'aria-label': t('ctl.game') }, [...new Map([...games, ...CATALOG].map((g) => [g.id, g])).values()].map((g) => h('option', { value: g.id, selected: g.id === gameId }, `${g.emoji} ${g.name}`)));
  select.addEventListener('change', () => { gameId = select.value; prefs = loadControlPrefs(gameId); rebuild(); });
  const root = h('div', { class: 'editor', role: 'dialog', 'aria-modal': 'true', 'aria-label': t('ctl.title') },
    h('header', { class: 'page-head' }, h('h1', null, t('ctl.title')), select, btn(t('common.done'), { kind: 'mint', onClick: () => close() })),
    h('div', { class: 'ed-main' }, h('div', { class: 'ed-stage-wrap' }, stage, readout), panel));

  const save = () => saveControlPrefs(gameId, prefs);

  function proxies() {
    stage.replaceChildren(h('div', { class: 'ed-label' }, mode === 'arrange' ? t('ctl.arrangeHint') : t('ctl.testHint')));
    live?.destroy(); live = null;
    const layout = gameInfo(gameId).controls;
    const ws = widgetsFor(layout);
    note.textContent = '';
    if (!ws.length) stage.append(h('div', { class: 'ed-none' }, t('ctl.none')));
    if (layout.keyboardHint) stage.append(h('div', { class: 'ed-kb' }, '⌨ ' + layout.keyboardHint));
    if (mode === 'test') {
      readout.textContent = '—';
      const down = new Set<string>();
      let sv = { x: 0, y: 0 };
      const upd = () => { readout.textContent = `${t('ctl.stick')}: ${sv.x.toFixed(2)} / ${sv.y.toFixed(2)}   ${t('ctl.buttons')}: ${[...down].join(' ') || '–'}`; };
      live = mountControls(stage, { controlPrefs: prefs, haptics: vibrate }, layout, {
        onStick: (x, y) => { sv = { x, y }; upd(); }, onButton: (id, d) => { if (d) down.add(id); else down.delete(id); upd(); },
      }, { touchUi: true });
      return;
    }
    readout.textContent = '';
    for (const w of ws) {
      const pos = positionOf(prefs, layout, w.id);
      const size = w.kind === 'stick' ? 150 * prefs.scale : Math.max(56, 78 * prefs.scale);
      const el = h('div', { class: `ed-drag ${w.kind}`, style: `left:${pos.x * 100}%;top:${pos.y * 100}%;width:${size}px;height:${size}px;opacity:${prefs.opacity}`, tabIndex: 0, role: 'button', 'aria-label': `${w.kind === 'stick' ? t('ctl.stick') : w.label} – ${t('ctl.drag')}` },
        w.kind === 'stick' ? h('i', { class: 'ctl-knob' }) : w.label || w.id.toUpperCase());
      let id = -1;
      const setPos = (x: number, y: number) => { prefs.positions[w.id] = { x, y }; el.style.left = `${x * 100}%`; el.style.top = `${y * 100}%`; };
      el.addEventListener('pointerdown', (e) => { id = e.pointerId; el.setPointerCapture(id); el.classList.add('drag'); e.preventDefault(); });
      el.addEventListener('pointermove', (e) => {
        if (e.pointerId !== id) return;
        const r = stage.getBoundingClientRect();
        setPos(clamp((e.clientX - r.left) / r.width, 0.06, 0.94), clamp((e.clientY - r.top) / r.height, 0.1, 0.94));
      });
      const end = (e: PointerEvent) => { if (e.pointerId !== id) return; id = -1; el.classList.remove('drag'); save(); };
      el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
      el.addEventListener('keydown', (e) => {
        const step = 0.02; const p = { ...positionOf(prefs, layout, w.id) };
        if (e.key === 'ArrowLeft') p.x -= step; else if (e.key === 'ArrowRight') p.x += step; else if (e.key === 'ArrowUp') p.y -= step; else if (e.key === 'ArrowDown') p.y += step; else return;
        e.preventDefault(); setPos(clamp(p.x, 0.06, 0.94), clamp(p.y, 0.1, 0.94)); save();
      });
      stage.append(el);
    }
  }

  function buildPanel() {
    const modeSeg = seg<'arrange' | 'test'>(null, [{ value: 'arrange', label: t('ctl.arrange') }, { value: 'test', label: t('ctl.test') }], mode, (v) => { mode = v; modeSeg.set(v); proxies(); });
    const mirror = () => { for (const k of Object.keys(prefs.positions)) prefs.positions[k] = { x: 1 - prefs.positions[k].x, y: prefs.positions[k].y }; };
    panel.replaceChildren(
      modeSeg.el,
      slider(t('ctl.size'), prefs.scale, 0.6, 1.6, 0.05, (v) => { prefs.scale = v; save(); proxies(); }, (v) => `${Math.round(v * 100)}%`).el,
      slider(t('ctl.opacity'), prefs.opacity, 0.2, 1, 0.05, (v) => { prefs.opacity = v; save(); proxies(); }).el,
      slider(t('ctl.sens'), prefs.sensitivity, 0.5, 2, 0.05, (v) => { prefs.sensitivity = v; save(); }, (v) => `${v.toFixed(2)}×`).el,
      toggle(t('ctl.left'), prefs.leftHanded, (v) => { prefs.leftHanded = v; mirror(); save(); proxies(); }).el,
      toggle(t('ctl.floating'), prefs.floatingStick, (v) => { prefs.floatingStick = v; save(); proxies(); }, t('ctl.floatingHint')).el,
      btn(t('ctl.reset'), { kind: 'danger', onClick: () => { resetControlPrefs(gameId); prefs = loadControlPrefs(gameId); rebuild(); } }));
  }
  function rebuild() { buildPanel(); proxies(); }

  (document.getElementById('modal-root') ?? document.body).appendChild(root);
  rebuild();
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', key);
  function close() { live?.destroy(); document.removeEventListener('keydown', key); root.remove(); }
  void iconBtn; void ICONS;
  return { close };
}
