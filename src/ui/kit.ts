// Reusable UI building blocks: buttons, toggles, segmented controls, steppers, sliders, sheets, avatars.
import type { Player, Profile } from '../core/types';
import { audio } from '../audio';
import { h, ICONS, svgIcon, type Child } from './dom';
import { t } from '../i18n';

export interface BtnOpts { kind?: 'pink' | 'yellow' | 'mint' | 'cyan' | 'ghost' | 'danger'; icon?: string; onClick?: (e: MouseEvent) => void; class?: string; disabled?: boolean; sound?: boolean }
export function btn(label: Child, o: BtnOpts = {}): HTMLButtonElement {
  const b = h('button', { class: `btn ${o.kind ?? 'pink'} ${o.class ?? ''}`, type: 'button', disabled: !!o.disabled },
    o.icon ? svgIcon(o.icon) : null, h('span', { class: 'btn-label' }, label));
  b.addEventListener('click', (e) => { if (o.sound !== false) audio.sfx('click'); o.onClick?.(e); });
  return b;
}
export function iconBtn(icon: string, label: string, onClick: () => void, cls = ''): HTMLButtonElement {
  const b = h('button', { class: `icon-btn ${cls}`, type: 'button', 'aria-label': label, title: label }, svgIcon(icon));
  b.addEventListener('click', () => { audio.sfx('click'); onClick(); });
  return b;
}

export interface Field<T> { el: HTMLElement; set(v: T): void }

export function toggle(label: string, value: boolean, onChange: (v: boolean) => void, hint?: string): Field<boolean> {
  const input = h('input', { type: 'checkbox', role: 'switch', checked: value });
  const el = h('label', { class: 'row tgl' }, h('span', { class: 'row-text' }, h('span', { class: 'row-label' }, label), hint ? h('small', null, hint) : null), input, h('i', { class: 'tgl-knob', 'aria-hidden': 'true' }, svgIcon(ICONS.check, 'ico tgl-check')));
  input.addEventListener('change', () => { audio.sfx('tap'); onChange(input.checked); });
  return { el, set: (v) => { input.checked = v; } };
}

export interface SegOpt<V> { value: V; label: string; sym?: string }
export function seg<V>(label: string | null, opts: SegOpt<V>[], value: V, onChange: (v: V) => void): Field<V> {
  const btns = opts.map((o) => {
    const b = h('button', { type: 'button', class: 'seg-b', role: 'radio' }, o.sym ? h('span', { class: 'sym', 'aria-hidden': 'true' }, o.sym) : null, o.label);
    b.addEventListener('click', () => { audio.sfx('tap'); onChange(o.value); });
    return b;
  });
  const set = (v: V) => btns.forEach((b, i) => { const on = opts[i].value === v; b.classList.toggle('on', on); b.setAttribute('aria-checked', String(on)); });
  set(value);
  const el = h('div', { class: 'row col' }, label ? h('span', { class: 'row-label' }, label) : null, h('div', { class: 'seg', role: 'radiogroup' }, btns));
  return { el, set };
}

export function stepper(label: string, value: number, min: number, max: number, onChange: (v: number) => void, fmt: (v: number) => string = String, step = 1): Field<number> {
  let cur = value;
  const out = h('output', { class: 'step-val' }, fmt(value));
  const minus = h('button', { type: 'button', class: 'step-b', 'aria-label': '−' }, '−');
  const plus = h('button', { type: 'button', class: 'step-b', 'aria-label': '+' }, '+');
  const upd = () => { out.textContent = fmt(cur); minus.disabled = cur <= min; plus.disabled = cur >= max; };
  const go = (d: number) => { const v = Math.min(max, Math.max(min, cur + d)); if (v !== cur) { cur = v; upd(); audio.sfx('tap'); onChange(v); } };
  minus.addEventListener('click', () => go(-step));
  plus.addEventListener('click', () => go(step));
  upd();
  return { el: h('div', { class: 'row' }, h('span', { class: 'row-label' }, label), h('div', { class: 'stepper' }, minus, out, plus)), set: (v) => { cur = v; upd(); } };
}

export function slider(label: string, value: number, min: number, max: number, step: number, onInput: (v: number) => void, fmt: (v: number) => string = (v) => `${Math.round(v * 100)}%`): Field<number> {
  const out = h('output', { class: 'sl-val' }, fmt(value));
  const input = h('input', { type: 'range', min, max, step, value, class: 'sl' });
  const paint = () => { const p = ((Number(input.value) - min) / (max - min)) * 100; input.style.setProperty('--p', `${p}%`); out.textContent = fmt(Number(input.value)); };
  input.addEventListener('input', () => { paint(); onInput(Number(input.value)); });
  paint();
  return { el: h('div', { class: 'row col' }, h('div', { class: 'row-h' }, h('span', { class: 'row-label' }, label), out), input), set: (v) => { input.value = String(v); paint(); } };
}

export function textField(label: string, value: string, onCommit: (v: string) => void, o: { max?: number; placeholder?: string; type?: string; area?: boolean; hint?: string } = {}): Field<string> {
  const input = (o.area
    ? h('textarea', { class: 'inp', rows: 3, maxLength: o.max ?? 2000, placeholder: o.placeholder ?? '' })
    : h('input', { class: 'inp', type: o.type ?? 'text', maxLength: o.max ?? 40, placeholder: o.placeholder ?? '', autocomplete: 'off' })) as HTMLInputElement;
  input.value = value;
  input.addEventListener('change', () => onCommit(input.value));
  return {
    el: h('label', { class: 'row col' }, h('span', { class: 'row-label' }, label), input, o.hint ? h('small', null, o.hint) : null),
    set: (v) => { if (document.activeElement !== input) input.value = v; },
  };
}

/** Avatar bubble: emoji on the player's colour. Team symbol for colour-blind players. */
export function avatar(p: Pick<Profile, 'emoji' | 'color'> & Partial<Pick<Player, 'team' | 'connected'>>, size = 56): HTMLElement {
  const el = h('div', { class: 'avatar', style: `--c:${p.color};width:${size}px;height:${size}px;font-size:${Math.round(size * 0.56)}px` }, h('span', null, p.emoji));
  if (p.connected === false) el.classList.add('off');
  return el;
}
export const teamSymbol = (team: 0 | 1 | undefined): string => (team === 0 ? '◆' : team === 1 ? '●' : '');
export const teamName = (team: 0 | 1 | undefined): string => (team === 0 ? t('team.a') : team === 1 ? t('team.b') : '');
export const placeSymbol = (place: number): string => (place === 1 ? '★' : place === 2 ? '▲' : place === 3 ? '■' : '');

/** Modal sheet (bottom sheet on phones, centered on desktop). Returns controls to close it. */
export function openSheet(title: string, body: HTMLElement, o: { onClose?: () => void; wide?: boolean } = {}): { close(): void; el: HTMLElement } {
  const prevFocus = document.activeElement as HTMLElement | null;
  const closeBtn = iconBtn(ICONS.close, t('common.close'), () => close(), 'sheet-x');
  const sheet = h('div', { class: 'sheet' + (o.wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
    h('div', { class: 'sheet-head' }, h('h2', null, title), closeBtn), h('div', { class: 'sheet-body' }, body));
  const back = h('div', { class: 'sheet-back' }, sheet);
  back.addEventListener('pointerdown', (e) => { if (e.target === back) close(); });
  const key = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', key);
  (document.getElementById('modal-root') ?? document.body).appendChild(back);
  let closed = false;
  function close() {
    if (closed) return; closed = true;
    document.removeEventListener('keydown', key);
    back.classList.add('out');
    setTimeout(() => back.remove(), 200);
    prevFocus?.focus?.();
    o.onClose?.();
  }
  closeBtn.focus();
  return { close, el: sheet };
}

export function chip(text: string, cls = ''): HTMLElement { return h('span', { class: `chip ${cls}` }, text); }
