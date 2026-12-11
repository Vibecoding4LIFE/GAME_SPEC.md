// Canvas view of Zahlen-Jagd: numbers on a seeded layout, progress strip of all players on top.
import type { ClientCtx } from '../../core/game-api';
import { PENALTY_MS, placeNumbers, type Layout, type Spot } from './logic';

const HUES = [8, 32, 50, 140, 170, 200, 260, 300];
const HELP_AFTER_MS = 4000;

export class HuntView {
  private cv: ReturnType<ClientCtx['createCanvas']>;
  private g: CanvasRenderingContext2D;
  private next = 1;
  private wrong = 0;
  private freezeUntil = 0;
  private lastProgressAt = 0;
  private spots: Spot[] = [];
  private spotKey = '';
  private prog: number[];
  private myIdx: number;
  private doneAt = 0;
  private startAt = 0;
  private fx: { x: number; y: number; t: number; size: number; n: number }[] = [];
  private off: (() => void)[] = [];
  private area = { x: 0, y: 0, w: 0, h: 0 };

  constructor(private ctx: ClientCtx, el: HTMLElement, private layout: Layout, private count: number) {
    this.cv = ctx.createCanvas(el);
    this.g = this.cv.ctx;
    this.prog = ctx.players.map(() => 0);
    this.myIdx = ctx.players.findIndex((p) => p.id === ctx.me);
    const down = (e: PointerEvent) => { e.preventDefault(); const r = this.cv.canvas.getBoundingClientRect(); this.tapAt(e.clientX - r.left, e.clientY - r.top); };
    this.cv.canvas.addEventListener('pointerdown', down);
    this.cv.canvas.style.touchAction = 'none';
    this.off.push(() => this.cv.canvas.removeEventListener('pointerdown', down));
  }

  begin(): void { this.startAt = performance.now(); this.lastProgressAt = performance.now(); }

  applySnapshot(s: { p: number[] }): void { if (Array.isArray(s.p)) this.prog = s.p; }

  hud(): string {
    return this.next > this.count ? 'Geschafft!' : `Suche die ${this.next}`;
  }

  /** Keep clear of the live-ranking overlay on small screens. */
  private padR(w: number): number { return w < 130 ? 0 : 88; }

  private layoutNow(): void {
    const w = this.cv.width(), h = this.cv.height();
    const padR = this.padR(w);
    const per = Math.max(1, Math.floor((w - padR - 8) / 64));
    const rows = Math.ceil(this.ctx.players.length / per);
    const top = Math.min(rows, 3) * 22 + 6;
    this.area = { x: 0, y: top, w: w - padR, h: h - top - 36 };
    const key = `${this.area.w}|${this.area.h}`;
    if (key === this.spotKey) return;
    this.spotKey = key;
    this.spots = placeNumbers(this.layout, this.area.w, this.area.h);
  }

  private tapAt(px: number, py: number): void {
    if (this.ctx.isSpectator || this.next > this.count) return;
    const now = performance.now();
    if (now < this.freezeUntil) return;
    if (this.cv.width() < 80 || this.cv.height() < 120) return;
    this.layoutNow();
    const x = px - this.area.x, y = py - this.area.y;
    let hit: Spot | null = null, bd = Infinity;
    for (const s of this.spots) {
      if (s.n < this.next) continue;
      const d = Math.hypot(s.x - x, s.y - y);
      if (d <= s.size / 2 + 4 && d < bd) { hit = s; bd = d; }
    }
    if (!hit) return;
    if (hit.n === this.next) {
      this.fx.push({ x: hit.x, y: hit.y, t: 0, size: hit.size, n: hit.n });
      this.next++; this.lastProgressAt = now;
      this.ctx.send({ n: this.next - 1, t: this.ctx.now(), w: this.wrong });
      this.ctx.audio.sfx('pop', { pitch: 0.9 + (this.next / this.count) * 0.6 });
      this.ctx.haptics(8);
      if (this.next > this.count) { this.doneAt = now; this.ctx.audio.sfx('win'); this.ctx.haptics([30, 40, 80]); }
    } else {
      this.wrong++;
      this.freezeUntil = now + PENALTY_MS;
      this.ctx.audio.sfx('error'); this.ctx.haptics([50, 30, 50]);
    }
  }

  render(dt: number): void {
    const g = this.g, w = this.cv.width(), h = this.cv.height();
    if (w < 80 || h < 120) return;
    this.layoutNow();
    const now = performance.now();
    g.fillStyle = '#0d2a3a'; g.fillRect(0, 0, w, h);
    this.drawProgress(g, w);
    const frozen = now < this.freezeUntil;
    const help = !frozen && this.next <= this.count && now - this.lastProgressAt > HELP_AFTER_MS;
    g.save(); g.translate(this.area.x, this.area.y);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const s of this.spots) {
      if (s.n < this.next) continue;
      const hue = HUES[s.n % HUES.length];
      const isNext = s.n === this.next;
      const pulse = help && isNext ? 1 + Math.sin(now / 150) * 0.08 : 1;
      const r = (s.size / 2) * pulse;
      g.beginPath(); g.arc(s.x, s.y, r, 0, 7);
      g.fillStyle = frozen ? `hsl(${hue} 20% 38%)` : `hsl(${hue} 78% 58%)`; g.fill();
      g.lineWidth = help && isNext ? 5 : 3; g.strokeStyle = help && isNext ? '#fff' : 'rgba(0,0,0,.4)'; g.stroke();
      g.fillStyle = '#10202b'; g.font = `900 ${Math.max(18, Math.round(s.size * (s.n >= 10 ? 0.44 : 0.52)))}px system-ui, sans-serif`;
      g.fillText(String(s.n), s.x, s.y + 1);
    }
    // pop effects for found numbers
    this.fx = this.fx.filter((f) => (f.t += dt) < 0.35);
    for (const f of this.fx) {
      const k = f.t / 0.35;
      g.globalAlpha = 1 - k; g.beginPath(); g.arc(f.x, f.y, (f.size / 2) * (1 + k * 0.7), 0, 7);
      g.lineWidth = 4; g.strokeStyle = '#fff'; g.stroke(); g.globalAlpha = 1;
    }
    g.restore();

    if (frozen) {
      g.fillStyle = 'rgba(255,40,60,.18)'; g.fillRect(0, 0, w, h);
      g.fillStyle = '#fff'; g.font = '900 34px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.strokeStyle = 'rgba(0,0,0,.6)'; g.lineWidth = 6;
      const txt = `Falsch! Die ${this.next} fehlt`;
      g.strokeText(txt, (w - this.padR(w)) / 2, h / 2); g.fillText(txt, (w - this.padR(w)) / 2, h / 2);
    }
    if (this.next > this.count) {
      const cx = (w - this.padR(w)) / 2;
      g.fillStyle = 'rgba(13,42,58,.85)'; g.fillRect(0, h * 0.3, w, h * 0.34);
      g.fillStyle = '#ffd23a'; g.font = '900 44px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText('Geschafft! 🏁', cx, h * 0.42);
      g.fillStyle = '#fff'; g.font = '700 22px system-ui, sans-serif';
      g.fillText(`${((this.doneAt - this.startAt) / 1000).toFixed(1).replace('.', ',')} s – warte auf die anderen`, cx, h * 0.52);
    }
  }

  private drawProgress(g: CanvasRenderingContext2D, w: number): void {
    const padR = this.padR(w);
    const per = Math.max(1, Math.floor((w - padR - 8) / 64));
    const cw = (w - padR - 8) / per;
    g.textAlign = 'left'; g.textBaseline = 'middle'; g.font = '16px system-ui, sans-serif';
    this.ctx.players.forEach((p, i) => {
      if (Math.floor(i / per) >= 3) return;
      const x = 4 + (i % per) * cw, y = 14 + Math.floor(i / per) * 22;
      const me = i === this.myIdx;
      const frac = Math.min(1, (me ? this.next - 1 : this.prog[i] ?? 0) / this.count);
      g.fillStyle = '#fff'; g.fillText(p.emoji, x, y);
      const bx = x + 22, bw = cw - 28;
      g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(bx, y - 4, bw, 8);
      g.fillStyle = me ? '#ffd23a' : p.color; g.fillRect(bx, y - 4, bw * frac, 8);
      if (frac >= 1) { g.fillStyle = '#fff'; g.fillRect(bx + bw - 2, y - 6, 2, 12); }
    });
  }

  destroy(): void {
    this.off.forEach((f) => f());
    this.cv.canvas.remove();
  }
}
