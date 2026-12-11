// Minimal screen system: one active screen, wipe transition between screens.
import type { RoomState } from '../core/types';
import { reducedMotion } from '../core/app-settings';

export interface Screen {
  el: HTMLElement;
  update?(s: RoomState): void;
  /** Called after the screen became visible. */
  shown?(): void;
  destroy?(): void;
}

export class Router {
  private cur: Screen | null = null;
  private pending: Screen | null = null;
  private busy = false;
  constructor(private layer: HTMLElement, private wipe: HTMLElement) {}

  get current(): Screen | null { return this.cur; }

  show(next: Screen, o: { wipe?: boolean } = {}): void {
    if (this.pending) { this.pending.destroy?.(); this.pending.el.remove(); }
    if (!o.wipe || reducedMotion() || !this.cur) { this.pending = null; this.swap(next); return; }
    this.pending = next;
    if (this.busy) return;
    this.busy = true;
    this.wipe.classList.remove('go'); void this.wipe.offsetWidth; this.wipe.classList.add('go');
    setTimeout(() => { const p = this.pending; this.pending = null; if (p) this.swap(p); }, 230);
    setTimeout(() => { this.wipe.classList.remove('go'); this.busy = false; if (this.pending) this.show(this.pending, { wipe: false }); }, 560);
  }

  private swap(next: Screen): void {
    const old = this.cur;
    if (old) { old.destroy?.(); old.el.remove(); }
    next.el.classList.add('screen');
    this.layer.appendChild(next.el);
    this.cur = next;
    next.shown?.();
  }
}
