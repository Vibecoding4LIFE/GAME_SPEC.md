// Per-game, per-device control customisation (stored in localStorage) + default widget layout.
import type { ControlLayout, ControlPrefs } from '../core/game-api';
import { loadJson, removeKey, saveJson } from '../core/storage';

export const DEFAULT_PREFS: ControlPrefs = { scale: 1, opacity: 0.8, leftHanded: false, floatingStick: true, sensitivity: 1, positions: {} };

export function loadControlPrefs(gameId: string): ControlPrefs {
  const s = loadJson<Partial<ControlPrefs>>(`controls:${gameId}`, {});
  return { ...DEFAULT_PREFS, ...s, positions: { ...(s.positions ?? {}) } };
}
export const saveControlPrefs = (gameId: string, p: ControlPrefs): void => { saveJson(`controls:${gameId}`, p); };
export const resetControlPrefs = (gameId: string): void => removeKey(`controls:${gameId}`);

export interface WidgetDef { id: string; kind: 'stick' | 'button'; label: string }

/** Which on-screen widgets a layout needs. */
export function widgetsFor(layout: ControlLayout): WidgetDef[] {
  const out: WidgetDef[] = [];
  if (layout.kind.includes('joystick')) out.push({ id: 'stick', kind: 'stick', label: '' });
  if (layout.kind.includes('buttons')) {
    const bs = layout.buttons?.length ? layout.buttons : [{ id: 'a', label: 'A' }];
    for (const b of bs) out.push({ id: b.id, kind: 'button', label: b.label });
  }
  return out;
}

const BTN_SPOTS: [number, number][] = [[0.86, 0.8], [0.7, 0.84], [0.8, 0.6], [0.64, 0.66], [0.9, 0.52], [0.55, 0.8]];

/** Default centre of a widget in normalised (0..1) screen coordinates; mirrored when left-handed. */
export function defaultPosition(layout: ControlLayout, id: string, leftHanded: boolean): { x: number; y: number } {
  const ws = widgetsFor(layout);
  let p = { x: 0.17, y: 0.76 };
  if (id !== 'stick') {
    const bi = Math.max(0, ws.filter((w) => w.kind === 'button').findIndex((w) => w.id === id));
    const [x, y] = BTN_SPOTS[bi % BTN_SPOTS.length];
    p = { x, y };
  }
  return leftHanded ? { x: 1 - p.x, y: p.y } : p;
}

export function positionOf(prefs: ControlPrefs, layout: ControlLayout, id: string): { x: number; y: number } {
  return prefs.positions[id] ?? defaultPosition(layout, id, prefs.leftHanded);
}
