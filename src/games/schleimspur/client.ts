// Schleimspur client: rebuilds every trail from compact delta snapshots (turn vertices), extrapolates the heads
// between snapshots and draws a follow camera. Controls: ◀ ▶ buttons (relative), swipe (absolute), arrows / WASD, gamepad.

import type { ClientCtx, ClientGame } from '../../core/game-api';
import { mountControls, type Controls } from '../../input';
import { isTouch } from '../../ui/dom';
import { applyTrail, cellsPerSec, DIRS, newTrail, type TrailState } from './logic';

interface CS {
  alive: boolean; ghost: boolean; dir: number; gen: number;
  hx: number; hy: number; len: number; score: number; respawn: number;
  trail: TrailState; phase: number; snapT: number;
  ex: number; ey: number;      // error offset that decays after a snapshot (smooth correction)
  px: number; py: number;      // last drawn head position (cells)
}
interface Part { x: number; y: number; vx: number; vy: number; life: number; c: string; r: number }
interface Float { x: number; y: number; text: string; life: number; c: string }

const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';
const VIEW_CELLS = 30;
const MAX_CELL_PX = 30;

export class SchleimClient implements ClientGame {
  private ctx!: ClientCtx;
  private root!: HTMLElement;
  private g!: CanvasRenderingContext2D;
  private cw!: () => number;
  private ch!: () => number;
  private controls: Controls | null = null;
  private offs: (() => void)[] = [];
  private alive = true;
  private resizeCanvas: () => void = () => {};
  private resizeTimers: number[] = [];
  private size = 0;
  private sn: CS[] = [];
  private pickups: number[] = [];
  private left = 0;
  private duration = 60;
  private time = 0;
  private got = false;
  private myIdx = -1;
  private want = 0;
  private lastSend = 0;
  private parts: Part[] = [];
  private floats: Float[] = [];
  private camX = 0;
  private camY = 0;
  private shake = 0;
  private reduced = false;
  private btns: HTMLElement[] = [];
  /** Test/debug counters. */
  stats = { snaps: 0, keyframes: 0, gaps: 0 };

  init(ctx: ClientCtx, el: HTMLElement): void {
    this.ctx = ctx;
    this.duration = ctx.durationSec;
    this.reduced = document.documentElement.classList.contains('rm');
    this.size = 22 + 2 * Math.max(1, ctx.players.length);
    this.camX = this.camY = this.size / 2;
    this.root = document.createElement('div');
    this.root.style.cssText = 'position:absolute;inset:0;touch-action:none;';
    el.appendChild(this.root);
    const cv = ctx.createCanvas(this.root);
    this.g = cv.ctx; this.cw = cv.width; this.ch = cv.height; this.resizeCanvas = cv.resize;
    this.sn = ctx.players.map(() => ({ alive: false, ghost: false, dir: 0, gen: 0, hx: 0, hy: 0, len: 4, score: 0, respawn: 0, trail: newTrail(), phase: 0, snapT: 0, ex: 0, ey: 0, px: 0, py: 0 }));
    this.myIdx = ctx.players.findIndex((p) => p.id === ctx.me);

    if (!ctx.isSpectator) {
      const mk = (label: string, side: 'left' | 'right', turn: 1 | 3) => {
        const b = document.createElement('button');
        b.textContent = label;
        b.setAttribute('aria-label', side === 'left' ? 'Links' : 'Rechts');
        b.style.cssText = `position:absolute;${side}:calc(10px + env(safe-area-inset-${side},0px));bottom:calc(14px + env(safe-area-inset-bottom,0px));width:96px;height:96px;border-radius:50%;border:4px solid #0b0320;background:rgba(125,255,79,.55);color:#0b0320;font:900 40px ${FONT};box-shadow:0 5px 0 #0b0320;touch-action:none;user-select:none;-webkit-user-select:none;z-index:6;cursor:pointer;`;
        const down = (e: Event) => { e.preventDefault(); e.stopPropagation(); this.turnRel(turn); };
        b.addEventListener('pointerdown', down);
        this.offs.push(() => b.removeEventListener('pointerdown', down));
        this.root.appendChild(b); this.btns.push(b);
      };
      mk('◀', 'left', 3); mk('▶', 'right', 1);
      if (!isTouch() && window.innerWidth > 900) this.btns.forEach((b) => { b.style.opacity = '0.35'; b.style.width = b.style.height = '64px'; b.style.fontSize = '26px'; });

      // swipe anywhere on the arena: fires as soon as the finger moved far enough, then re-anchors (continuous steering)
      let id = -1, sx = 0, sy = 0;
      const down = (e: PointerEvent) => { if (id < 0) { id = e.pointerId; sx = e.clientX; sy = e.clientY; } };
      const move = (e: PointerEvent) => {
        if (e.pointerId !== id) return;
        const dx = e.clientX - sx, dy = e.clientY - sy;
        if (Math.hypot(dx, dy) < 22) return;
        this.turnAbs(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0));
        sx = e.clientX; sy = e.clientY;
      };
      const up = (e: PointerEvent) => { if (e.pointerId === id) id = -1; };
      const cvs = cv.canvas;
      cvs.addEventListener('pointerdown', down); cvs.addEventListener('pointermove', move); cvs.addEventListener('pointerup', up); cvs.addEventListener('pointercancel', up);
      this.offs.push(() => { cvs.removeEventListener('pointerdown', down); cvs.removeEventListener('pointermove', move); cvs.removeEventListener('pointerup', up); cvs.removeEventListener('pointercancel', up); });

      let stickDir = -1;
      this.controls = mountControls(el, ctx, { kind: ['keys'], hint: '' }, {
        onSwipe: (d) => this.turnAbs(d === 'up' ? 0 : d === 'right' ? 1 : d === 'down' ? 2 : 3),
        onStick: (x, y) => {
          if (Math.hypot(x, y) < 0.6) { stickDir = -1; return; }
          const d = Math.abs(x) > Math.abs(y) ? (x > 0 ? 1 : 3) : (y > 0 ? 2 : 0);
          if (d !== stickDir) { stickDir = d; this.turnAbs(d); }
        },
      }, { touchUi: false });
    }
  }

  start(): void {
    // The stage animates in with a CSS transform and createCanvas measures getBoundingClientRect(): re-measure once it settled.
    for (const ms of [0, 250, 600, 1200]) this.resizeTimers.push(window.setTimeout(() => this.alive && this.resizeCanvas(), ms));
  }
  hud(): string { return ''; }

  // ---------------------------------------------------------------- input
  private turnRel(delta: 1 | 3): void { this.turnAbs((this.want + delta) & 3); }

  private turnAbs(d: number): void {
    const me = this.sn[this.myIdx];
    if (!me || !me.alive || !this.alive) return;
    if (d === this.want || ((d + 2) & 3) === this.want) return; // same / reverse: the host would drop it anyway
    const now = performance.now();
    if (now - this.lastSend < 30) return;
    this.lastSend = now;
    this.want = d;
    this.ctx.send({ d });
    this.ctx.audio.sfx('tap', { volume: 0.25, pitch: 1.3 });
    this.ctx.haptics(5);
  }

  // ---------------------------------------------------------------- snapshots
  applySnapshot(snapshot: unknown): void {
    const s = snapshot as { t: number; a: number; k: number; u: number[]; s: number[][] };
    if (!s || !Array.isArray(s.s)) return;
    this.got = true;
    this.stats.snaps++;
    if (s.k) this.stats.keyframes++;
    this.left = s.t;
    this.pickups = s.u;
    const now = performance.now();
    s.s.forEach((a, i) => {
      const c = this.sn[i];
      if (!c) return;
      const st = a[0];
      const alive = !!(st & 4);
      if (a[1] !== c.gen) { c.gen = a[1]; }
      c.score = a[6];
      if (!alive) {
        if (c.alive) this.onDeath(i, c);
        c.alive = false; c.ghost = false; c.respawn = a[7] ?? 0; c.trail = newTrail(); c.trail.gen = a[1];
        return;
      }
      if (!c.alive && i === this.myIdx) { this.want = st & 3; this.ctx.audio.sfx('go', { volume: 0.5 }); }
      c.alive = true; c.ghost = !!(st & 8);
      c.dir = st & 3; c.hx = a[2]; c.hy = a[3]; c.len = a[4];
      const wasGap = c.trail.gap;
      applyTrail(c.trail, a, !!s.k);
      if (c.trail.gap && !wasGap) this.stats.gaps++;
      // smooth head correction: remember where it was drawn, decay the difference
      const ph = s.a / 10;
      const nx = c.hx + DIRS[c.dir][0] * ph, ny = c.hy + DIRS[c.dir][1] * ph;
      if (c.snapT > 0 && Math.hypot(c.px - nx, c.py - ny) < 2) { c.ex = c.px - nx; c.ey = c.py - ny; } else { c.ex = 0; c.ey = 0; }
      c.phase = ph; c.snapT = now;
    });
    // own steering resync when the host disagrees for a while
    const me = this.sn[this.myIdx];
    if (me?.alive && performance.now() - this.lastSend > 400 && me.dir !== this.want) this.want = me.dir;
  }

  private lastScore = 0;

  private onDeath(i: number, c: CS): void {
    const col = this.ctx.players[i]?.color ?? '#7dff4f';
    this.splat(c.px, c.py, col, this.reduced ? 6 : 26);
    if (i === this.myIdx) { this.ctx.audio.sfx('explode', { volume: 0.8 }); this.ctx.haptics([60, 30, 120]); this.shake = this.reduced ? 0 : 0.4; this.floatAt(c.px, c.py - 1, '-5', '#ff5d5d'); }
    else if (this.visible(c.px, c.py)) this.ctx.audio.sfx('pop', { volume: 0.2, pitch: 0.8 });
  }

  private cps(): number { return cellsPerSec(this.ctx.speed, 1 - this.left / Math.max(1, this.duration)); }

  private splat(x: number, y: number, c: string, n: number): void {
    for (let k = 0; k < n && this.parts.length < 200; k++) { const a = Math.random() * 6.28, sp = 2 + Math.random() * 8; this.parts.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 0.6 + Math.random() * 0.6, c: k % 3 ? c : '#ffffff', r: 0.15 + Math.random() * 0.25 }); }
  }
  private floatAt(x: number, y: number, text: string, c: string): void { if (this.floats.length < 20) this.floats.push({ x, y, text, c, life: 1 }); }
  private visible(x: number, y: number): boolean {
    const cp = this.cellPx();
    return Math.abs(x - this.camX) * cp < this.cw() / 2 + cp && Math.abs(y - this.camY) * cp < this.ch() / 2 + cp;
  }

  private cellPx(): number { return Math.min(MAX_CELL_PX, Math.min(this.cw(), this.ch()) / Math.min(this.size, VIEW_CELLS)); }

  // ---------------------------------------------------------------- render
  render(dt: number): void {
    if (!this.alive) return;
    this.time += dt;
    const g = this.g, W = this.cw(), H = this.ch(), size = this.size;
    g.lineJoin = 'round';
    const cp = this.cellPx();
    const now = performance.now();
    const cps = this.cps();
    const decay = Math.exp(-dt * 12);

    // head positions (extrapolated)
    this.sn.forEach((c) => {
      if (!c.alive) return;
      const off = Math.min(c.phase + ((now - c.snapT) / 1000) * cps, c.phase + 1.5);
      c.ex *= decay; c.ey *= decay;
      c.px = Math.min(size, Math.max(-0.5, c.hx + DIRS[c.dir][0] * off + c.ex));
      c.py = Math.min(size, Math.max(-0.5, c.hy + DIRS[c.dir][1] * off + c.ey));
    });
    // score feedback
    const me = this.sn[this.myIdx];
    if (me) {
      if (me.score > this.lastScore && this.lastScore >= 0 && me.alive && this.got) {
        const d = me.score - this.lastScore;
        if (d >= 4) { this.ctx.audio.sfx('coin', { volume: 0.6 }); this.ctx.haptics(15); this.floatAt(me.px, me.py - 1, `+${d}`, '#ffd23f'); }
      }
      this.lastScore = me.score;
    }

    // camera
    const follow = me?.alive ? me : this.sn.reduce((b, c) => (c.alive && c.score >= (b?.score ?? -1) ? c : b), null as CS | null);
    const viewW = W / cp, viewH = H / cp;
    const tx = follow ? follow.px + 0.5 : size / 2, ty = follow ? follow.py + 0.5 : size / 2;
    const clampCam = (v: number, view: number) => (view >= size ? size / 2 : Math.min(size - view / 2, Math.max(view / 2, v)));
    const k = Math.min(1, dt * 7);
    this.camX += (clampCam(tx, viewW) - this.camX) * k; this.camY += (clampCam(ty, viewH) - this.camY) * k;
    const ox = W / 2 - this.camX * cp, oy = H / 2 - this.camY * cp;

    // background
    g.fillStyle = '#071d17'; g.fillRect(0, 0, W, H);
    g.save();
    if (this.shake > 0) { this.shake = Math.max(0, this.shake - dt); g.translate((Math.random() - 0.5) * 12 * this.shake * 2, (Math.random() - 0.5) * 12 * this.shake * 2); }
    g.translate(ox, oy);
    // floor
    const fl = g.createLinearGradient(0, 0, size * cp, size * cp);
    fl.addColorStop(0, '#12503c'); fl.addColorStop(1, '#0c3a2c');
    g.fillStyle = fl; g.fillRect(0, 0, size * cp, size * cp);
    g.strokeStyle = 'rgba(255,255,255,.05)'; g.lineWidth = 1; g.beginPath();
    for (let i = 0; i <= size; i += 2) { g.moveTo(i * cp, 0); g.lineTo(i * cp, size * cp); g.moveTo(0, i * cp); g.lineTo(size * cp, i * cp); }
    g.stroke();
    // wall (slime border)
    g.lineWidth = Math.max(4, cp * 0.5); g.strokeStyle = '#7dff4f'; g.globalAlpha = 0.8; g.strokeRect(-g.lineWidth / 2, -g.lineWidth / 2, size * cp + g.lineWidth, size * cp + g.lineWidth); g.globalAlpha = 1;

    // pickups
    for (const p of this.pickups) {
      const x = ((p % size) + 0.5) * cp, y = (((p / size) | 0) + 0.5) * cp;
      const pr = cp * (0.42 + 0.07 * Math.sin(this.time * 6 + p));
      g.fillStyle = 'rgba(255,240,120,.35)'; g.beginPath(); g.arc(x, y, pr * 2, 0, 7); g.fill();
      g.fillStyle = '#fff36b'; g.strokeStyle = '#ffffff'; g.lineWidth = Math.max(2, cp * 0.14);
      g.beginPath(); g.moveTo(x, y - pr * 1.4); g.quadraticCurveTo(x + pr * 1.2, y, x, y + pr); g.quadraticCurveTo(x - pr * 1.2, y, x, y - pr * 1.4); g.stroke(); g.fill();
    }

    // trails then heads (own on top)
    const order = this.sn.map((_, i) => i).sort((a, b) => (a === this.myIdx ? 1 : 0) - (b === this.myIdx ? 1 : 0));
    for (const i of order) if (this.sn[i].alive) this.drawBody(i, cp);
    for (const i of order) if (this.sn[i].alive) this.drawHead(i, cp);

    // particles + floats (world space)
    for (let i = this.parts.length - 1; i >= 0; i--) {
      const p = this.parts[i]; p.life -= dt;
      if (p.life <= 0) { this.parts.splice(i, 1); continue; }
      p.x += p.vx * dt; p.y += p.vy * dt; p.vx *= 0.96; p.vy *= 0.96;
      g.globalAlpha = Math.min(1, p.life * 2); g.fillStyle = p.c; g.beginPath(); g.arc((p.x + 0.5) * cp, (p.y + 0.5) * cp, p.r * cp, 0, 7); g.fill();
    }
    g.globalAlpha = 1;
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i]; f.life -= dt; f.y -= dt * 1.6;
      if (f.life <= 0) { this.floats.splice(i, 1); continue; }
      g.globalAlpha = Math.min(1, f.life * 2); g.font = `900 ${Math.max(16, cp * 1.3)}px ${FONT}`; g.textAlign = 'center'; g.lineWidth = 4; g.strokeStyle = '#0b0320'; g.fillStyle = f.c;
      g.strokeText(f.text, (f.x + 0.5) * cp, (f.y + 0.5) * cp); g.fillText(f.text, (f.x + 0.5) * cp, (f.y + 0.5) * cp);
    }
    g.globalAlpha = 1;
    g.restore();

    this.drawOverlay(W, H, me);
  }

  /** Body = polyline through the known turn vertices ending in the (extrapolated) head, cut to `len` cells from the head. */
  private drawBody(i: number, cp: number): void {
    const c = this.sn[i], g = this.g, size = this.size;
    const pts: number[] = [c.px + 0.5, c.py + 0.5];
    let remain = c.len - 1;
    let lx = c.px, ly = c.py;
    for (let k = c.trail.verts.length - 1; k >= 0 && remain > 0; k--) {
      const vx = c.trail.verts[k] % size, vy = (c.trail.verts[k] / size) | 0;
      const seg = Math.abs(vx - lx) + Math.abs(vy - ly);
      if (seg <= 0.0001) continue;
      if (seg >= remain) { const f = remain / seg; pts.push(lx + (vx - lx) * f + 0.5, ly + (vy - ly) * f + 0.5); remain = 0; break; }
      pts.push(vx + 0.5, vy + 0.5); remain -= seg; lx = vx; ly = vy;
    }
    if (pts.length < 4) return;
    const col = this.ctx.players[i]?.color ?? '#7dff4f';
    const w = cp;
    g.lineCap = 'round'; g.lineJoin = 'round';
    g.globalAlpha = c.ghost ? 0.4 + 0.2 * Math.sin(this.time * 20) : 1;
    const path = () => { g.beginPath(); g.moveTo(pts[0] * cp, pts[1] * cp); for (let k = 2; k < pts.length; k += 2) g.lineTo(pts[k] * cp, pts[k + 1] * cp); };
    path(); g.strokeStyle = '#0b0320'; g.lineWidth = w * 0.95; g.stroke();
    path(); g.strokeStyle = col; g.lineWidth = w * 0.7; g.stroke();
    // pattern (colour-blind safe): 0 plain, 1 dashes, 2 dots, 3 dark bands
    const pat = i % 4;
    if (pat !== 0) {
      path();
      if (pat === 1) { g.setLineDash([w * 0.7, w * 0.7]); g.strokeStyle = 'rgba(255,255,255,.75)'; g.lineWidth = w * 0.26; }
      else if (pat === 2) { g.setLineDash([0.1, w * 0.85]); g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = w * 0.34; }
      else { g.setLineDash([w * 0.35, w * 0.65]); g.strokeStyle = 'rgba(11,3,32,.6)'; g.lineWidth = w * 0.7; g.lineCap = 'butt'; }
      g.stroke(); g.setLineDash([]); g.lineCap = 'round';
    }
    g.globalAlpha = 1;
  }

  private drawHead(i: number, cp: number): void {
    const c = this.sn[i], g = this.g, p = this.ctx.players[i];
    const x = (c.px + 0.5) * cp, y = (c.py + 0.5) * cp;
    const r = cp * 0.62;
    g.globalAlpha = c.ghost ? 0.5 : 1;
    if (i === this.myIdx) { g.strokeStyle = '#fff'; g.lineWidth = Math.max(2, cp * 0.14); g.globalAlpha = 0.5 + 0.4 * Math.sin(this.time * 8); g.beginPath(); g.arc(x, y, r * 1.5, 0, 7); g.stroke(); g.globalAlpha = c.ghost ? 0.5 : 1; }
    g.fillStyle = p?.color ?? '#7dff4f'; g.strokeStyle = '#0b0320'; g.lineWidth = Math.max(2, cp * 0.14);
    g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); g.stroke();
    const [dx, dy] = DIRS[c.dir];
    if (cp >= 11 && p?.emoji) { g.font = `${Math.round(cp * 0.9)}px ${FONT}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#000'; g.fillText(p.emoji, x, y + cp * 0.04); }
    else { // eyes
      g.fillStyle = '#fff';
      for (const s of [-1, 1]) { g.beginPath(); g.arc(x + dx * r * 0.35 - dy * s * r * 0.4, y + dy * r * 0.35 + dx * s * r * 0.4, r * 0.26, 0, 7); g.fill(); }
    }
    g.globalAlpha = 1;
  }

  private drawOverlay(W: number, H: number, me: CS | undefined): void {
    const g = this.g;
    g.lineJoin = 'round';
    g.textBaseline = 'alphabetic';
    g.textAlign = 'left';
    // own stats (top-left of the game area)
    if (me && !this.ctx.isSpectator) {
      g.font = `900 17px ${FONT}`; g.lineWidth = 5; g.strokeStyle = '#0b0320'; g.fillStyle = '#fff';
      const t = `⭐ ${me.score}   📏 ${me.alive ? me.len : '–'}`;
      g.strokeText(t, 12, 26); g.fillText(t, 12, 26);
    }
    g.textAlign = 'center';
    if (!this.got) { g.font = `900 22px ${FONT}`; g.fillStyle = '#fff'; g.fillText('Gleich geht\'s los …', W / 2, H / 2); return; }
    if (me && !me.alive && !this.ctx.isSpectator) {
      g.font = `900 ${Math.min(44, W * 0.1)}px ${FONT}`; g.lineWidth = 8; g.strokeStyle = '#0b0320'; g.fillStyle = '#ffd23f';
      const t = me.respawn > 0 ? `Zurück in ${me.respawn} …` : 'Gleich zurück …';
      g.strokeText(t, W / 2, H * 0.4); g.fillText(t, W / 2, H * 0.4);
      g.font = `900 17px ${FONT}`; g.lineWidth = 5; g.fillStyle = '#fff';
      g.strokeText('Crash! -5 Punkte', W / 2, H * 0.4 + 30); g.fillText('Crash! -5 Punkte', W / 2, H * 0.4 + 30);
    } else if (me?.alive && me.ghost) {
      g.font = `900 17px ${FONT}`; g.lineWidth = 5; g.strokeStyle = '#0b0320'; g.fillStyle = '#fff';
      g.strokeText('Geist-Modus: kurz unverwundbar', W / 2, H * 0.3); g.fillText('Geist-Modus: kurz unverwundbar', W / 2, H * 0.3);
    }
  }

  end(): void {
    this.alive = false;
    this.resizeTimers.forEach(clearTimeout);
    this.controls?.destroy();
    this.offs.forEach((f) => f());
    this.root.remove();
  }
}
