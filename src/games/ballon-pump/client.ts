// Ballon-Pump client: canvas drawing + input. The client never knows a burst limit; it only shows what the host
// reports (pump count, creak hint, bank, burst). Own pumps are batched into <= ~12 messages / s.

import type { ClientCtx, ClientGame } from '../../core/game-api';
import { mountControls, type Controls } from '../../input';
import { balloonValue } from './logic';

interface Pl { banked: number; n: number; bid: number; strain: number; bursts: number }
interface Part { x: number; y: number; vx: number; vy: number; r: number; vr: number; life: number; max: number; c: string; w: number; h: number }
interface Float { x: number; y: number; text: string; life: number; c: string; size: number }
interface Vis { disp: number; kick: number; pop: number; wob: number; bankFlash: number }

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const FLUSH_MS = 80;
const HOLD_MS = 130;
const MAX_N = 26;

const shade = (hex: string, amt: number): string => {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return hex;
  const v = parseInt(m[1], 16);
  const f = (c: number) => Math.max(0, Math.min(255, Math.round(amt >= 0 ? c + (255 - c) * amt : c * (1 + amt))));
  return `rgb(${f(v >> 16)},${f((v >> 8) & 255)},${f(v & 255)})`;
};

export class BalloonClient implements ClientGame {
  private ctx!: ClientCtx;
  private root!: HTMLElement;
  private g!: CanvasRenderingContext2D;
  private cw!: () => number;
  private ch!: () => number;
  private controls: Controls | null = null;
  private btnBar!: HTMLElement;
  private pumpBtn!: HTMLButtonElement;
  private bankBtn!: HTMLButtonElement;
  private offs: (() => void)[] = [];
  private alive = true;
  private resizeCanvas: () => void = () => {};
  private resizeTimers: number[] = [];

  private pl: Pl[] = [];
  private vis: Vis[] = [];
  private idx = new Map<string, number>();
  private myIdx = -1;
  private left = 0;
  private time = 0;
  private parts: Part[] = [];
  private floats: Float[] = [];
  private shake = 0;
  private bang = 0;
  private reduced = false;

  // own balloon (authoritative values from the host)
  private myBid = 1;
  private myN = 0;
  private myStrain = 0;
  private pending = 0;     // pumps tapped but not yet sent
  private inflight = 0;    // pumps sent, host answer not seen yet
  private lastSend = 0;
  private flushTimer = 0;
  private lockT = 0;       // local lockout (s) after bank / burst, mirrors the host
  private holdTimer = 0;
  private holding = false;

  init(ctx: ClientCtx, el: HTMLElement): void {
    this.ctx = ctx;
    this.reduced = document.documentElement.classList.contains('rm');
    this.root = document.createElement('div');
    this.root.style.cssText = 'position:absolute;inset:0;touch-action:none;';
    el.appendChild(this.root);
    const cv = ctx.createCanvas(this.root);
    this.g = cv.ctx; this.cw = cv.width; this.ch = cv.height; this.resizeCanvas = cv.resize;
    ctx.players.forEach((p, i) => { this.idx.set(p.id, i); this.pl.push({ banked: 0, n: 0, bid: 1, strain: 0, bursts: 0 }); this.vis.push({ disp: 0, kick: 0, pop: 0, wob: i * 1.7, bankFlash: 0 }); });
    this.myIdx = this.idx.get(ctx.me) ?? -1;
    ctx.onEvent = (e) => this.onEvent(e);

    this.btnBar = document.createElement('div');
    this.btnBar.style.cssText = 'position:absolute;left:10px;right:10px;bottom:calc(10px + env(safe-area-inset-bottom,0px));display:flex;gap:10px;z-index:6;';
    const mk = (label: string, bg: string, flex: number) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.style.cssText = `flex:${flex};min-height:72px;border-radius:26px;border:4px solid #0b0320;background:${bg};color:#0b0320;font:900 22px ${FONT};box-shadow:0 6px 0 #0b0320;touch-action:none;user-select:none;-webkit-user-select:none;cursor:pointer;`;
      b.disabled = ctx.isSpectator;
      return b;
    };
    this.pumpBtn = mk('💨 PUMPEN', '#ffd23f', 1.5);
    this.bankBtn = mk('✅ SICHERN', '#22e3a0', 1);
    this.btnBar.append(this.pumpBtn, this.bankBtn);
    this.root.appendChild(this.btnBar);

    if (!ctx.isSpectator) {
      const on = (t: EventTarget, ev: string, fn: (e: Event) => void) => { t.addEventListener(ev, fn); this.offs.push(() => t.removeEventListener(ev, fn)); };
      const down = (e: Event) => { e.preventDefault(); this.pumpDown(); };
      const up = () => this.pumpUp();
      for (const t of [this.pumpBtn, cv.canvas]) { on(t, 'pointerdown', down); on(t, 'pointerup', up); on(t, 'pointercancel', up); on(t, 'pointerleave', up); }
      on(this.bankBtn, 'pointerdown', (e) => { e.preventDefault(); this.bank(); });
      this.controls = mountControls(el, ctx, { kind: ['buttons'], buttons: [{ id: 'pump', label: '' }, { id: 'bank', label: '' }], hint: '' }, {
        onButton: (id, d) => { if (id === 'pump') (d ? this.pumpDown() : this.pumpUp()); else if (id === 'bank' && d) this.bank(); },
      }, { touchUi: false });
    }
  }

  start(): void {
    // The stage animates in with a CSS transform and createCanvas measures getBoundingClientRect(): re-measure once it settled.
    for (const ms of [0, 250, 600, 1200]) this.resizeTimers.push(window.setTimeout(() => this.alive && this.resizeCanvas(), ms));
  }

  hud(): string { return ''; }

  // ---------------------------------------------------------------- input
  private pumpDown(): void {
    if (this.holding) return;
    this.holding = true;
    this.pumpOnce();
    this.holdTimer = window.setInterval(() => this.pumpOnce(), HOLD_MS);
  }
  private pumpUp(): void { this.holding = false; clearInterval(this.holdTimer); }

  private pumpOnce(): void {
    if (!this.alive || this.lockT > 0 || this.left <= 0 && this.time > 1) return;
    this.pending++;
    const v = this.vis[this.myIdx];
    if (v) v.kick = 1;
    const n = this.shownN();
    this.ctx.audio.sfx('tap', { pitch: 0.7 + Math.min(1, n / MAX_N) * 0.9, volume: 0.6 });
    this.ctx.haptics(6);
    this.scheduleFlush();
  }

  private shownN(): number { return this.myN + this.pending + this.inflight; }

  private scheduleFlush(): void {
    const now = performance.now();
    const wait = Math.max(0, this.lastSend + FLUSH_MS - now);
    if (wait <= 0) this.flush(false);
    else if (!this.flushTimer) this.flushTimer = window.setTimeout(() => { this.flushTimer = 0; this.flush(false); }, wait);
  }

  private flush(bank: boolean): void {
    if (this.flushTimer) { clearTimeout(this.flushTimer); this.flushTimer = 0; }
    const k = Math.min(6, this.pending);
    if (!k && !bank) return;
    const msg: { id: number; p?: number; b?: 1 } = { id: this.myBid };
    if (k) msg.p = k;
    if (bank) msg.b = 1;
    this.pending -= k; this.inflight += k;
    this.lastSend = performance.now();
    this.ctx.send(msg);
    if (this.pending > 0) this.scheduleFlush();
  }

  private bank(): void {
    if (!this.alive || this.lockT > 0 || this.shownN() < 1) { if (this.lockT <= 0) this.ctx.audio.sfx('error', { volume: 0.4 }); return; }
    this.flush(true);
    this.pending = 0;
    this.lockT = 0.25;
  }

  // ---------------------------------------------------------------- host -> me
  private onEvent(e: unknown): void {
    const m = e as { k?: string; bid?: number; n?: number; s?: number; v?: number; t?: number };
    if (!m || typeof m.bid !== 'number') return;
    const v = this.vis[this.myIdx];
    const lay = this.layout();
    if (m.k === 'p') {
      if (m.bid < this.myBid || (m.bid === this.myBid && (m.n ?? 0) < this.myN)) return;
      this.myBid = m.bid; this.myN = m.n ?? 0; this.inflight = 0;
      if (m.s && !this.myStrain) { this.ctx.audio.sfx('buzz', { pitch: 1.4, volume: 0.5 }); this.ctx.haptics([10, 25, 10, 25, 10]); }
      this.myStrain = m.s ?? 0;
    } else if (m.k === 'b') {
      this.myBid = m.bid; this.myN = 0; this.myStrain = 0; this.inflight = 0; this.lockT = 0.25;
      this.pl[this.myIdx] && (this.pl[this.myIdx].banked = m.t ?? this.pl[this.myIdx].banked);
      if (v) v.bankFlash = 1;
      this.ctx.audio.sfx('coin', { pitch: 1 + Math.min(0.6, (m.v ?? 0) / 120) });
      this.ctx.haptics(25);
      this.floatText(lay.cx, lay.cy - lay.r, `+${m.v}`, '#22e3a0', 34);
      this.confetti(lay.cx, lay.cy, 18, ['#ffd23f', '#22e3a0', '#ffffff']);
    } else if (m.k === 'x') {
      this.burstMain(lay);
      this.myBid = m.bid; this.myN = 0; this.myStrain = 0; this.inflight = 0; this.pending = 0; this.lockT = 1.0;
      if (v) { v.disp = 0; }
    }
  }

  private burstMain(lay: { cx: number; cy: number; r: number }): void {
    const c = this.ctx.players[this.myIdx]?.color ?? '#ff4f8b';
    this.confetti(lay.cx, lay.cy, 70, [c, shade(c, 0.5), '#ffffff', '#ffd23f']);
    this.shake = this.reduced ? 0 : 0.5;
    this.bang = 1;
    this.ctx.audio.sfx('explode');
    this.ctx.haptics([70, 40, 140]);
  }

  // ---------------------------------------------------------------- host snapshots
  applySnapshot(snapshot: unknown): void {
    const s = snapshot as { t: number; p: number[][] };
    if (!s || !Array.isArray(s.p)) return;
    this.left = s.t;
    const lay = this.layout();
    s.p.forEach((a, i) => {
      const p = this.pl[i];
      if (!p) return;
      const [banked, n, bid, strain, bursts] = a;
      if (i === this.myIdx) {
        // own balloon: events are faster; take the snapshot when it is newer
        if (bid > this.myBid || (bid === this.myBid && n >= this.myN)) {
          const firstOfBalloon = bid > this.myBid;
          this.myBid = bid; this.myN = n; this.inflight = 0;
          if (firstOfBalloon) { this.pending = 0; }
          this.myStrain = strain;
        }
        if (bursts > p.bursts && this.lockT < 0.3) this.lockT = 1.0; // missed the event
        p.banked = banked; p.bursts = bursts; p.n = n; p.bid = bid; p.strain = strain;
        return;
      }
      const v = this.vis[i];
      const cell = lay.minis[i];
      if (bursts > p.bursts && cell) { this.confetti(cell.x, cell.y, 14, [this.ctx.players[i].color, '#ffffff']); v.pop = 1; this.ctx.audio.sfx('pop', { volume: 0.25, pitch: 1.2 }); }
      if (banked > p.banked && cell) { v.bankFlash = 1; this.floatText(cell.x, cell.y - 14, `+${banked - p.banked}`, '#22e3a0', 18); }
      p.banked = banked; p.n = n; p.bid = bid; p.strain = strain; p.bursts = bursts;
    });
  }

  // ---------------------------------------------------------------- layout
  private layout(): { cx: number; cy: number; r: number; minis: ({ x: number; y: number } | undefined)[]; minisBottom: number; btnTop: number; focus: number } {
    const W = this.cw(), H = this.ch();
    const btnH = H < 420 ? 64 : 84;
    this.btnBar.style.display = 'flex';
    this.pumpBtn.style.minHeight = this.bankBtn.style.minHeight = `${btnH}px`;
    const btnTop = H - btnH - 22;
    const focus = this.myIdx >= 0 ? this.myIdx : this.leader();
    const others = this.ctx.players.map((_, i) => i).filter((i) => i !== focus);
    const cellW = 58, cellH = 58;
    const perRow = Math.max(1, Math.floor((W - 100) / cellW));
    const rows = Math.ceil(others.length / perRow);
    const minis: ({ x: number; y: number } | undefined)[] = [];
    const rowW = Math.min(perRow, others.length) * cellW;
    const x0 = Math.max(6, (W - 100 - rowW) / 2 + 6);
    others.forEach((pi, k) => { minis[pi] = { x: x0 + (k % perRow) * cellW + cellW / 2, y: 8 + Math.floor(k / perRow) * cellH + 22 }; });
    const minisBottom = 8 + rows * cellH;
    const top = minisBottom + 26, bot = btnTop - 8;
    const cy = (top + bot) / 2;
    const r = Math.max(24, Math.min(W * 0.36, (bot - top) * 0.46));
    return { cx: W / 2, cy: cy - r * 0.08, r, minis, minisBottom, btnTop, focus };
  }

  private leader(): number {
    let b = 0;
    this.pl.forEach((p, i) => { if (p.banked > this.pl[b].banked) b = i; });
    return b;
  }

  // ---------------------------------------------------------------- effects
  private confetti(x: number, y: number, n: number, colors: string[]): void {
    const cnt = this.reduced ? Math.ceil(n / 4) : n;
    for (let i = 0; i < cnt && this.parts.length < 260; i++) {
      const a = Math.random() * Math.PI * 2, sp = 80 + Math.random() * 320;
      this.parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 120, r: Math.random() * 6, vr: (Math.random() - 0.5) * 16, life: 1.1 + Math.random() * 0.8, max: 1.9, c: colors[i % colors.length], w: 5 + Math.random() * 7, h: 4 + Math.random() * 5 });
    }
  }
  private floatText(x: number, y: number, text: string, c: string, size: number): void {
    if (this.floats.length < 30) this.floats.push({ x, y, text, c, size, life: 1 });
  }

  // ---------------------------------------------------------------- render
  render(dt: number): void {
    if (!this.alive) return;
    this.time += dt;
    this.lockT = Math.max(0, this.lockT - dt);
    const g = this.g, W = this.cw(), H = this.ch();
    g.lineJoin = 'round';
    const lay = this.layout();
    const acc = this.ctx.players[lay.focus]?.color ?? '#ff4f8b';

    // smooth sizes
    this.pl.forEach((p, i) => {
      const v = this.vis[i];
      const target = i === this.myIdx ? this.shownN() : p.n;
      v.disp += (target - v.disp) * Math.min(1, dt * 16);
      v.kick = Math.max(0, v.kick - dt * 6);
      v.pop = Math.max(0, v.pop - dt * 3);
      v.bankFlash = Math.max(0, v.bankFlash - dt * 2.5);
    });

    // background: party stripes + glow
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#2a3a9a'); bg.addColorStop(1, '#14194a');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.globalAlpha = 0.07; g.fillStyle = '#fff';
    for (let i = -2; i < 10; i++) { g.save(); g.translate(W / 2, H); g.rotate((i - 3.5) * 0.19); g.fillRect(-14, -H * 1.3, 28, H * 1.3); g.restore(); }
    g.globalAlpha = 1;

    g.save();
    if (this.shake > 0) { this.shake = Math.max(0, this.shake - dt); g.translate((Math.random() - 0.5) * 14 * this.shake * 2, (Math.random() - 0.5) * 14 * this.shake * 2); }

    // minis
    const leaderIdx = this.leader();
    this.ctx.players.forEach((pl, i) => {
      const c = lay.minis[i];
      if (!c) return;
      const p = this.pl[i], v = this.vis[i];
      const r = 9 + 11 * Math.min(1, v.disp / MAX_N);
      if (v.pop <= 0.6) this.drawBalloon(c.x, c.y + 2, r, pl.color, i, p.strain > 0, v.wob + this.time * 3, 0, pl.emoji, v.pop > 0 ? 0 : 1);
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `900 ${p.banked >= 1000 ? 14 : 17}px ${FONT}`;
      g.lineWidth = 4; g.strokeStyle = '#0b0320'; g.fillStyle = v.bankFlash > 0 ? '#22e3a0' : '#fff';
      g.strokeText(String(p.banked), c.x, c.y + 28); g.fillText(String(p.banked), c.x, c.y + 28);
      if (i === leaderIdx && p.banked > 0) { g.font = `16px ${FONT}`; g.fillText('👑', c.x - r - 4, c.y - r + 2); }
    });

    // main balloon
    this.drawMain(lay, acc);

    // floats + particles
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.life -= dt * 1.1; f.y -= 46 * dt;
      if (f.life <= 0) { this.floats.splice(i, 1); continue; }
      g.globalAlpha = Math.min(1, f.life * 1.6);
      g.font = `900 ${f.size}px ${FONT}`; g.textAlign = 'center'; g.lineWidth = 5; g.strokeStyle = '#0b0320'; g.fillStyle = f.c;
      g.strokeText(f.text, f.x, f.y); g.fillText(f.text, f.x, f.y);
    }
    g.globalAlpha = 1;
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i];
      p.life -= dt;
      if (p.life <= 0) { this.parts.splice(i, 1); continue; }
      p.vy += 520 * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.r += p.vr * dt; p.vx *= 0.985;
      g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.globalAlpha = Math.min(1, p.life * 2); g.fillStyle = p.c; g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h); g.restore();
    }
    g.globalAlpha = 1;
    g.restore();

    // bang text
    if (this.bang > 0) {
      this.bang = Math.max(0, this.bang - dt * 1.4);
      const s = 1 + (1 - this.bang) * 0.6;
      g.save(); g.translate(lay.cx, lay.cy); g.rotate(-0.12); g.scale(s, s); g.globalAlpha = Math.min(1, this.bang * 2);
      g.font = `900 ${Math.round(Math.min(W * 0.2, 84))}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 9; g.strokeStyle = '#0b0320'; g.fillStyle = '#ffd23f';
      g.strokeText('PENG!', 0, 0); g.fillText('PENG!', 0, 0); g.restore();
    }

    // status line
    const me = this.pl[this.myIdx];
    g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    g.font = `900 ${H < 420 ? 17 : 20}px ${FONT}`; g.lineWidth = 5; g.strokeStyle = '#0b0320'; g.fillStyle = '#fff';
    const label = this.ctx.isSpectator ? 'Du schaust zu' : `Gesichert: ${me?.banked ?? 0}`;
    g.strokeText(label, lay.cx, lay.btnTop - 4); g.fillText(label, lay.cx, lay.btnTop - 4);
    if (this.left > 0 && this.left <= 6 && this.shownN() > 0 && !this.ctx.isSpectator) {
      g.fillStyle = '#ff5d5d'; const t = 'Gleich vorbei – sichern!';
      g.strokeText(t, lay.cx, lay.btnTop - 30); g.fillText(t, lay.cx, lay.btnTop - 30);
    }
    this.pumpBtn.style.opacity = this.lockT > 0 ? '0.55' : '1';
    this.bankBtn.style.opacity = this.shownN() < 1 || this.lockT > 0 ? '0.55' : '1';
  }

  private drawMain(lay: { cx: number; cy: number; r: number; focus: number }, color: string): void {
    const g = this.g;
    const i = lay.focus;
    const v = this.vis[i];
    const own = i === this.myIdx;
    const n = own ? v.disp : v.disp;
    const frac = Math.min(1.1, n / MAX_N);
    const strain = own ? this.myStrain > 0 : this.pl[i].strain > 0;
    const rr = lay.r * (0.2 + 0.8 * Math.pow(Math.min(1, frac), 0.8)) * (1 + v.kick * 0.07);
    const sway = Math.sin(this.time * 1.6) * 3 + (strain ? (Math.random() - 0.5) * 6 : 0);
    const locked = own && this.lockT > 0.3;
    if (locked) { // after a pop: show the empty slot, new balloon follows
      g.font = `900 20px ${FONT}`; g.textAlign = 'center'; g.fillStyle = 'rgba(255,255,255,.8)'; g.fillText('Neuer Ballon …', lay.cx, lay.cy);
      return;
    }
    this.drawBalloon(lay.cx + sway, lay.cy, rr, color, i, strain, this.time * 2, strain ? 1 : 0, this.ctx.players[i]?.emoji ?? '', 1, true);
    // value in balloon
    const nn = Math.max(0, Math.round(own ? this.shownN() : this.pl[i].n));
    if (nn > 0) {
      const val = balloonValue(nn);
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.font = `900 ${Math.max(18, Math.round(rr * 0.5))}px ${FONT}`; g.lineWidth = 6; g.strokeStyle = '#0b0320'; g.fillStyle = '#fff';
      g.strokeText(`+${val}`, lay.cx + sway, lay.cy - rr * 0.02); g.fillText(`+${val}`, lay.cx + sway, lay.cy - rr * 0.02);
    } else if (own && this.left > 0) {
      g.font = `900 18px ${FONT}`; g.textAlign = 'center'; g.fillStyle = 'rgba(255,255,255,.85)'; g.fillText('Tippen oder halten zum Pumpen', lay.cx, lay.cy + rr + 34);
    }
    if (strain) { // creak marks
      g.strokeStyle = '#fff'; g.lineWidth = 3; g.globalAlpha = 0.5 + 0.5 * Math.sin(this.time * 30);
      for (let k = 0; k < 4; k++) { const a = -0.9 + k * 0.6; const x = lay.cx + Math.cos(a - 1.57) * rr * 1.12, y = lay.cy + Math.sin(a - 1.57) * rr * 1.15; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a - 1.57) * 12, y + Math.sin(a - 1.57) * 12); g.stroke(); }
      g.globalAlpha = 1;
    }
  }

  /** One balloon. `style` (player index) picks a pattern so colour is never the only cue. */
  private drawBalloon(x: number, y: number, r: number, color: string, style: number, strain: boolean, ph: number, stretch: number, emoji: string, alpha: number, big = false): void {
    const g = this.g;
    const rx = r * (0.9 - stretch * 0.06), ry = r * (1.05 + stretch * 0.1);
    const wob = Math.sin(ph) * (strain ? 0.05 : 0.02);
    g.save(); g.globalAlpha = alpha; g.translate(x, y); g.rotate(wob);
    // string
    g.strokeStyle = 'rgba(255,255,255,.7)'; g.lineWidth = big ? 3 : 1.5; g.beginPath(); g.moveTo(0, ry + r * 0.12);
    g.quadraticCurveTo(r * 0.35 * Math.sin(ph * 1.3), ry + r * 0.5, 0, ry + r * (big ? 0.95 : 0.7)); g.stroke();
    // body
    const grad = g.createRadialGradient(-rx * 0.35, -ry * 0.4, r * 0.1, 0, 0, ry * 1.1);
    grad.addColorStop(0, shade(color, strain ? 0.75 : 0.55)); grad.addColorStop(0.55, strain ? shade(color, 0.35) : color); grad.addColorStop(1, shade(color, -0.35));
    g.fillStyle = grad; g.strokeStyle = '#0b0320'; g.lineWidth = big ? 5 : 2.5;
    g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); g.fill();
    // pattern
    g.save(); g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); g.clip();
    g.fillStyle = 'rgba(255,255,255,.28)';
    const pat = style % 3;
    if (pat === 1) for (let k = -3; k <= 3; k += 2) g.fillRect(k * rx * 0.28 - rx * 0.1, -ry, rx * 0.2, ry * 2);
    else if (pat === 2) for (let a = 0; a < 6; a++) { g.beginPath(); g.arc(Math.cos(a * 1.05) * rx * 0.55, Math.sin(a * 2.1) * ry * 0.55, rx * 0.14, 0, 7); g.fill(); }
    g.restore();
    g.beginPath(); g.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); g.stroke();
    // knot
    g.fillStyle = shade(color, -0.3); g.beginPath(); g.moveTo(0, ry - 1); g.lineTo(-r * 0.14, ry + r * 0.15); g.lineTo(r * 0.14, ry + r * 0.15); g.closePath(); g.fill(); g.stroke();
    // shine
    g.fillStyle = 'rgba(255,255,255,.6)'; g.beginPath(); g.ellipse(-rx * 0.4, -ry * 0.45, rx * 0.12, ry * 0.2, -0.5, 0, Math.PI * 2); g.fill();
    if (emoji && (big ? r > 30 : r >= 12)) { g.font = `${Math.round(r * (big ? 0.5 : 0.8))}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(emoji, 0, big ? ry * 0.52 : 1); }
    g.restore();
  }

  end(): void {
    this.alive = false;
    this.resizeTimers.forEach(clearTimeout);
    this.pumpUp();
    clearTimeout(this.flushTimer);
    this.controls?.destroy();
    this.offs.forEach((f) => f());
    this.ctx.onEvent = undefined;
    this.root.remove();
  }
}
