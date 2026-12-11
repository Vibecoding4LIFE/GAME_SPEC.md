// On-screen widgets: virtual joystick (floating or fixed) and action buttons.
import type { ControlPrefs } from '../core/game-api';
import { h } from '../ui/dom';

export const STICK_DEAD = 0.12;

/** Scaled radial dead zone: |v|<dead -> 0, then re-mapped to 0..1 so there is no jump at the edge. */
export function applyDeadZone(x: number, y: number, dead = STICK_DEAD, sens = 1): { x: number; y: number; mag: number } {
  const m = Math.hypot(x, y);
  if (m < dead) return { x: 0, y: 0, mag: 0 };
  const s = Math.min(1, ((m - dead) / (1 - dead)) * sens);
  return { x: (x / m) * s, y: (y / m) * s, mag: s };
}

export interface StickOpts {
  prefs: ControlPrefs;
  pos: { x: number; y: number };        // default centre, normalised
  onChange(x: number, y: number): void; // -1..1, y down positive
  haptic?(): void;
}
export interface StickHandle { el: HTMLElement; vec(): { x: number; y: number }; destroy(): void }

/** Virtual joystick. Floating: the stick appears where the thumb lands inside its half-screen zone. Tracks one pointer id. */
export function createStick(parent: HTMLElement, o: StickOpts): StickHandle {
  const size = 150 * o.prefs.scale;
  const R = size / 2;
  const floating = o.prefs.floatingStick;
  const knob = h('div', { class: 'ctl-knob' });
  const base = h('div', { class: 'ctl-stick' + (floating ? ' float ghost' : ''), style: `width:${size}px;height:${size}px;opacity:${o.prefs.opacity}` }, knob);
  // zone: half screen on the stick side (floating) or just the stick (fixed)
  const zone = h('div', { class: 'ctl-zone' });
  const stickSideLeft = o.pos.x < 0.5;
  if (floating) zone.style.cssText = `left:${stickSideLeft ? 0 : 40}%;width:60%;top:25%;bottom:0`;
  else zone.style.cssText = 'display:none';
  const wrap = h('div', { class: 'ctl-wrap' }, zone, base);
  parent.appendChild(wrap);

  let ptr = -1;
  let cx = 0, cy = 0;
  let vec = { x: 0, y: 0 };
  const place = (x: number, y: number) => { base.style.left = `${x - R}px`; base.style.top = `${y - R}px`; };
  const home = () => { const r = parent.getBoundingClientRect(); place(o.pos.x * r.width, o.pos.y * r.height); cx = o.pos.x * r.width; cy = o.pos.y * r.height; };
  home();
  const ro = new ResizeObserver(() => { if (ptr < 0) home(); });
  ro.observe(parent);

  const move = (e: PointerEvent) => {
    const r = parent.getBoundingClientRect();
    let dx = e.clientX - r.left - cx, dy = e.clientY - r.top - cy;
    const len = Math.hypot(dx, dy);
    if (len > R) { dx = (dx / len) * R; dy = (dy / len) * R; }
    knob.style.transform = `translate(${dx}px,${dy}px)`;
    const v = applyDeadZone(dx / R, dy / R, STICK_DEAD, o.prefs.sensitivity);
    vec = { x: v.x, y: v.y };
    o.onChange(v.x, v.y);
  };
  const down = (e: PointerEvent) => {
    if (ptr >= 0) return;
    ptr = e.pointerId;
    const r = parent.getBoundingClientRect();
    if (floating) { cx = e.clientX - r.left; cy = e.clientY - r.top; place(cx, cy); base.classList.remove('ghost'); }
    base.classList.add('active');
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    o.haptic?.();
    move(e);
    e.preventDefault();
  };
  const up = (e: PointerEvent) => {
    if (e.pointerId !== ptr) return;
    ptr = -1;
    knob.style.transform = '';
    base.classList.remove('active');
    vec = { x: 0, y: 0 };
    o.onChange(0, 0);
    if (floating) { base.classList.add('ghost'); home(); }
  };
  const target = floating ? zone : base;
  target.addEventListener('pointerdown', down);
  target.addEventListener('pointermove', (e) => { if (e.pointerId === ptr) move(e); });
  target.addEventListener('pointerup', up);
  target.addEventListener('pointercancel', up);
  return { el: wrap, vec: () => vec, destroy: () => { ro.disconnect(); wrap.remove(); } };
}

export interface ButtonOpts {
  id: string; label: string; prefs: ControlPrefs; pos: { x: number; y: number };
  onChange(down: boolean): void; haptic?(): void;
}
export interface ButtonHandle { el: HTMLElement; down(): boolean; destroy(): void }

/** Round action button (multi-touch safe: tracks its own pointer id). */
export function createButton(parent: HTMLElement, o: ButtonOpts): ButtonHandle {
  const size = Math.max(56, 78 * o.prefs.scale);
  const el = h('button', {
    class: 'ctl-btn', type: 'button', 'aria-label': o.label || o.id,
    style: `width:${size}px;height:${size}px;left:${o.pos.x * 100}%;top:${o.pos.y * 100}%;opacity:${o.prefs.opacity}`,
  }, o.label || o.id.toUpperCase());
  parent.appendChild(el);
  let ptr = -1;
  const set = (d: boolean) => { el.classList.toggle('active', d); o.onChange(d); };
  el.addEventListener('pointerdown', (e) => { if (ptr >= 0) return; ptr = e.pointerId; el.setPointerCapture?.(e.pointerId); o.haptic?.(); set(true); e.preventDefault(); });
  const up = (e: PointerEvent) => { if (e.pointerId !== ptr) return; ptr = -1; set(false); };
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  return { el, down: () => ptr >= 0, destroy: () => el.remove() };
}
