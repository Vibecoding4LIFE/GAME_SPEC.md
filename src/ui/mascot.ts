// Moderator mascot "Blitz": peeks in with a speech bubble. Subtitle text is always shown;
// the voice (speechSynthesis) is optional and controlled in settings.
import { audio } from '../audio';
import { h } from './dom';

const SVG = `<svg viewBox="0 0 100 100" aria-hidden="true">
<g class="m-body"><circle cx="50" cy="56" r="38" fill="#ffd23f" stroke="#12062b" stroke-width="5"/>
<path d="M22 30 L30 12 L42 26 L50 8 L58 26 L70 12 L78 30" fill="#ff3d7f" stroke="#12062b" stroke-width="4" stroke-linejoin="round"/>
<g class="m-eyes"><ellipse cx="36" cy="52" rx="9" ry="11" fill="#fff" stroke="#12062b" stroke-width="3"/><ellipse cx="64" cy="52" rx="9" ry="11" fill="#fff" stroke="#12062b" stroke-width="3"/>
<circle cx="38" cy="54" r="4.5" fill="#12062b"/><circle cx="62" cy="54" r="4.5" fill="#12062b"/></g>
<path class="m-mouth" d="M33 72 Q50 90 67 72 Q50 78 33 72Z" fill="#12062b" stroke="#12062b" stroke-width="3" stroke-linejoin="round"/>
<circle cx="24" cy="68" r="5" fill="#ff8ce0" opacity=".8"/><circle cx="76" cy="68" r="5" fill="#ff8ce0" opacity=".8"/></g></svg>`;

class Mascot {
  private root: HTMLElement | null = null;
  private bubble!: HTMLElement;
  private timer = 0;
  private enabled = true;

  init(parent: HTMLElement): void {
    const fig = h('div', { class: 'mascot-fig' });
    fig.innerHTML = SVG; // constant markup
    this.bubble = h('div', { class: 'mascot-bubble', role: 'status', 'aria-live': 'polite' });
    this.root = h('div', { class: 'mascot' }, fig, this.bubble);
    parent.appendChild(this.root);
  }

  /** Hide completely (e.g. during a running game). */
  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on) this.hide();
  }

  say(text: string, o: { ms?: number; speak?: boolean } = {}): void {
    if (!this.root || !this.enabled) return;
    this.bubble.textContent = text;
    this.root.classList.add('on');
    clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.hide(), o.ms ?? Math.max(3200, text.length * 85));
    if (o.speak !== false) audio.speak(text);
  }

  hide(): void { this.root?.classList.remove('on'); clearTimeout(this.timer); }
}
export const mascot = new Mascot();
