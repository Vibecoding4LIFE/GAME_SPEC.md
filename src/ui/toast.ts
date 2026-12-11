// Toasts and the sticky connection banner.
import { h } from './dom';

let toastRoot: HTMLElement;
let bannerEl: HTMLElement;
export function initToasts(root: HTMLElement): void {
  bannerEl = h('div', { class: 'conn-banner', role: 'status', 'aria-live': 'polite', hidden: true });
  toastRoot = h('div', { class: 'toasts', 'aria-live': 'polite' });
  root.append(bannerEl, toastRoot);
}
export function toast(text: string, kind: 'info' | 'bad' | 'good' = 'info', ms = 3200): void {
  const el = h('div', { class: `toast ${kind}` }, text);
  toastRoot.appendChild(el);
  setTimeout(() => { el.classList.add('out'); setTimeout(() => el.remove(), 250); }, ms);
}
/** Sticky banner at the top (e.g. "Verbindung wird wiederhergestellt"). Pass null to hide. */
export function setBanner(text: string | null, kind: 'warn' | 'bad' = 'warn'): void {
  if (!bannerEl) return;
  bannerEl.hidden = !text;
  bannerEl.className = `conn-banner ${kind}`;
  bannerEl.textContent = text ?? '';
}
