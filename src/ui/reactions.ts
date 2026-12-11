// Emoji/sticker reaction bar (client rate-limited) + floating reaction layer.
import type { Session } from '../net/session-api';
import { h } from './dom';
import { audio } from '../audio';
import { reducedMotion } from '../core/app-settings';

export const REACTIONS = ['😂', '🔥', '👏', '😱', '❤️', '🎉', '💩', '👑'];
let layer: HTMLElement | null = null;
export function initReactionLayer(root: HTMLElement): void { layer = h('div', { class: 'react-layer', 'aria-hidden': 'true' }); root.appendChild(layer); }

export function floatReaction(emoji: string, who?: string): void {
  if (!layer) return;
  if (layer.childElementCount > 24) return;
  const x = 8 + Math.random() * 84;
  const el = h('div', { class: 'react-float' + (reducedMotion() ? ' still' : ''), style: `left:${x}%;--dx:${(Math.random() - 0.5) * 80}px` },
    h('span', { class: 'react-e' }, emoji), who ? h('span', { class: 'react-n' }, who) : null);
  layer.appendChild(el);
  setTimeout(() => el.remove(), 2600);
}

export function createReactionBar(session: Session): HTMLElement {
  const sent: number[] = [];
  const bar = h('div', { class: 'react-bar', role: 'group', 'aria-label': '😀' });
  for (const e of REACTIONS) {
    const b = h('button', { type: 'button', class: 'react-b', 'aria-label': e }, e);
    b.addEventListener('click', () => {
      const now = performance.now();
      while (sent.length && now - sent[0] > 5000) sent.shift();
      if (sent.length >= 6 || (sent.length && now - sent[sent.length - 1] < 350)) { b.classList.add('shake'); setTimeout(() => b.classList.remove('shake'), 300); return; }
      sent.push(now);
      audio.sfx('pop', { pitch: 1 + Math.random() * 0.4 });
      session.react(e);
      floatReaction(e);
    });
    bar.appendChild(b);
  }
  return bar;
}
