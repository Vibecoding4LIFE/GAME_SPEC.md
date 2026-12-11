// One-call controls for mini-games:
//
//   const c = mountControls(el, ctx, meta.controls, { onStick: (x, y) => ..., onButton: (id, down) => ... });
//   ... c.stick() ... c.isDown('a') ...   c.destroy() in end()
//
// Builds touch widgets (stick/buttons) from the layout + the player's ControlPrefs, plus keyboard and gamepad on PC.
import type { ClientCtx, ControlLayout } from '../core/game-api';
import { widgetsFor, positionOf } from './prefs';
import { createButton, createStick } from './widgets';
import { createGamepad, createKeyboard } from './keys';
import { h, isTouch } from '../ui/dom';
import type { SwipeDir } from './swipe';

export interface ControlHandlers {
  onStick?(x: number, y: number): void;               // combined touch + keyboard + gamepad, -1..1
  onButton?(id: string, down: boolean): void;
  onSwipe?(dir: SwipeDir): void;                      // arrow keys on PC when the layout has no joystick
}
export interface Controls {
  stick(): { x: number; y: number };
  isDown(id: string): boolean;
  /** Hide/show on-screen widgets (e.g. while the game is waiting). */
  setVisible(v: boolean): void;
  destroy(): void;
}
export { createSwipe } from './swipe';
export type { SwipeDir } from './swipe';
export { createTilt, requestTiltPermission, tiltSupported } from './tilt';
export { createDrawSurface, renderStrokes } from './draw';
export type { Stroke } from './draw';
export { createKeyboard, createGamepad } from './keys';
export { loadControlPrefs, saveControlPrefs, resetControlPrefs, DEFAULT_PREFS, widgetsFor, positionOf } from './prefs';
export { applyDeadZone, STICK_DEAD } from './widgets';

export function mountControls(
  el: HTMLElement,
  ctx: Pick<ClientCtx, 'controlPrefs' | 'haptics'>,
  layout: ControlLayout,
  hd: ControlHandlers,
  opts: { touchUi?: boolean } = {},
): Controls {
  const layer = h('div', { class: 'ctl-layer' });
  el.appendChild(layer);
  const prefs = ctx.controlPrefs;
  const src = { touch: { x: 0, y: 0 }, key: { x: 0, y: 0 }, pad: { x: 0, y: 0 } };
  let out = { x: 0, y: 0 };
  const emit = () => {
    const best = [src.touch, src.key, src.pad].reduce((a, b) => (Math.hypot(b.x, b.y) > Math.hypot(a.x, a.y) ? b : a));
    if (best.x !== out.x || best.y !== out.y) { out = { x: best.x, y: best.y }; hd.onStick?.(out.x, out.y); }
  };
  const down = new Set<string>();
  const btnDefs = widgetsFor(layout).filter((w) => w.kind === 'button');
  const setBtn = (id: string, d: boolean) => {
    if (d === down.has(id)) return;
    if (d) down.add(id); else down.delete(id);
    hd.onButton?.(id, d);
  };
  const showTouch = opts.touchUi ?? isTouch();
  const disposers: (() => void)[] = [];
  const hasStick = layout.kind.includes('joystick');
  if (showTouch) {
    for (const w of widgetsFor(layout)) {
      const pos = positionOf(prefs, layout, w.id);
      if (w.kind === 'stick') {
        const s = createStick(layer, { prefs, pos, onChange: (x, y) => { src.touch = { x, y }; emit(); }, haptic: () => ctx.haptics(6) });
        disposers.push(s.destroy);
      } else {
        const b = createButton(layer, { id: w.id, label: w.label, prefs, pos, onChange: (d) => setBtn(w.id, d), haptic: () => ctx.haptics(10) });
        disposers.push(b.destroy);
      }
    }
  }
  disposers.push(createKeyboard({
    onStick: (x, y) => { src.key = { x, y }; emit(); },
    onButton: (i, d) => { const b = btnDefs[i]; if (b) setBtn(b.id, d); },
    onArrow: (dir) => { if (!hasStick) hd.onSwipe?.(dir); },
  }));
  disposers.push(createGamepad({
    onStick: (x, y) => { src.pad = { x, y }; emit(); },
    onButton: (i, d) => { const b = btnDefs[i]; if (b) setBtn(b.id, d); },
  }));
  return {
    stick: () => out,
    isDown: (id) => down.has(id),
    setVisible: (v) => { layer.style.display = v ? '' : 'none'; },
    destroy: () => { disposers.forEach((d) => d()); layer.remove(); },
  };
}
