// Schleimspur: pure, deterministic rules (no DOM) for a grid snake / tron arena with up to 12 snakes.
//
// RULES (documented choice: everybody keeps playing)
//  * Square grid, side = 22 + 2 * players cells. All snakes move one cell per global step (same speed, slight ramp-up).
//  * A snake is a slime trail of `len` cells behind its head; pickups ("Schleimtropfen") make it 3 cells longer.
//  * Hitting the wall, any snake body (also your own) or a head-on collision kills you. The trail's owner gets +5 (kill credit).
//  * Dead snakes drop a few pickups, respawn after 3 s with 2 s invulnerability (ghost: no collisions, no trail occupancy),
//    start length 4 and a penalty of -5 points (the total never drops below 0).
//  * SCORE = whole seconds survived + 5 * pickups + 5 * kill credits - 5 * deaths (>= 0).
//
// NETWORK MODEL (see snapshot()): trails are polylines of "turn vertices" (cell indices). Snapshots carry head cell,
// direction, length, a per-life vertex counter and only the vertices added in the last ~1.2 s (redundancy against dropped
// unreliable packets) plus a full keyframe every 2.5 s. The client rebuilds the body from the vertices and trims it to `len`.

import { createRng } from '../../core/rng';
import type { Rng } from '../../core/game-api';
import type { Highlight, PlayerId, Ranking } from '../../core/types';

export const DIRS: readonly [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // 0 up, 1 right, 2 down, 3 left
export const START_LEN = 4;
export const GROW = 3;
export const RESPAWN_S = 3;
export const INVULN_S = 2;
export const REDUNDANCY_S = 1.2;
export const KEYFRAME_S = 2.5;
export const POINTS = { pickup: 5, kill: 5, death: 5 };
export const MAX_PICKUPS = 28;
export const MAX_QUEUE = 2;

export const arenaSize = (players: number): number => 22 + 2 * Math.max(1, players);
/** Cells per second; `progress` 0..1 of the round (the game gets a bit faster). */
export const cellsPerSec = (speed: 1 | 2 | 3, progress: number): number => [7, 8.5, 10][speed - 1] * (1 + 0.25 * Math.min(1, Math.max(0, progress)));

export function rankByScore(scores: Record<string, number>, higherIsBetter = true) {
  const ids = Object.keys(scores).sort((a, b) => (higherIsBetter ? scores[b] - scores[a] : scores[a] - scores[b]));
  return ids.map((playerId, i) => {
    let place = i + 1;
    for (let j = i - 1; j >= 0 && scores[ids[j]] === scores[playerId]; j--) place = j + 1;
    return { playerId, place, score: scores[playerId] };
  });
}

export interface Snake {
  id: PlayerId;
  alive: boolean;
  dir: number;
  queue: number[];           // pending turns (absolute directions), each a 90 degree turn from the previous entry
  cells: number[];           // body cells, tail first, head last (ring would be faster, <= ~80 cells so fine)
  len: number;               // target length
  grow: number;              // cells still to grow
  verts: number[];           // turn vertices (cell indices), oldest first; last vertex <= head
  vTimes: number[];          // elapsed seconds when each vertex was added
  vc: number;                // number of vertices ever added in this life (absolute index of next vertex)
  gen: number;               // life counter
  invuln: number;            // seconds left
  respawnAt: number;
  bornAt: number;
  // stats
  pickups: number; kills: number; deaths: number; surv: number; maxLen: number; bestLife: number;
}

export class SchleimGame {
  readonly size: number;
  readonly ids: PlayerId[];
  readonly snakes: Snake[];
  readonly byId = new Map<PlayerId, Snake>();
  /** Cell owner (snake index) or -1. Ghost snakes occupy nothing. */
  readonly occ: Int8Array;
  pickups: number[] = [];
  elapsed = 0;
  stepCount = 0;
  private acc = 0;
  private rng: Rng;
  private botRng: Rng;
  private lastKey = -99;
  private botStep: number[];
  private lastDirs: number[] = [];

  constructor(ids: PlayerId[], readonly durationSec: number, readonly speed: 1 | 2 | 3, seed: number) {
    this.ids = [...ids];
    this.size = arenaSize(ids.length);
    this.occ = new Int8Array(this.size * this.size).fill(-1);
    this.rng = createRng(seed >>> 0);
    this.botRng = createRng((seed ^ 0x51ed270b) >>> 0);
    this.botStep = ids.map(() => -1);
    this.snakes = ids.map((id) => this.blank(id));
    this.snakes.forEach((s, i) => this.byId.set(s.id, s));
    // spawn on a ring, facing the centre
    const c = (this.size - 1) / 2, rad = this.size * 0.34;
    this.snakes.forEach((s, i) => {
      const a = (i / ids.length) * Math.PI * 2 - Math.PI / 2;
      const x = Math.round(c + Math.cos(a) * rad), y = Math.round(c + Math.sin(a) * rad);
      const dx = c - x, dy = c - y;
      const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0);
      this.place(s, i, x, y, dir, 1.5);
    });
    for (let i = 0; i < ids.length + 3; i++) this.spawnPickup();
  }

  private blank(id: PlayerId): Snake {
    return { id, alive: false, dir: 0, queue: [], cells: [], len: START_LEN, grow: 0, verts: [], vTimes: [], vc: 0, gen: 0, invuln: 0, respawnAt: 0, bornAt: 0, pickups: 0, kills: 0, deaths: 0, surv: 0, maxLen: START_LEN, bestLife: 0 };
  }

  get over(): boolean { return this.elapsed >= this.durationSec; }
  private cell(x: number, y: number): number { return y * this.size + x; }
  private inside(x: number, y: number): boolean { return x >= 0 && y >= 0 && x < this.size && y < this.size; }

  /** Put a snake into the arena (tail of START_LEN cells behind the head, bounded by the wall). */
  private place(s: Snake, idx: number, x: number, y: number, dir: number, invuln: number): void {
    s.alive = true; s.dir = dir; s.queue = []; s.cells = []; s.grow = 0; s.len = START_LEN; s.invuln = invuln;
    s.gen++; s.vc = 0; s.verts = []; s.vTimes = []; s.bornAt = this.elapsed;
    this.lastDirs[idx] = dir;
    const [dx, dy] = DIRS[dir];
    for (let k = START_LEN - 1; k >= 0; k--) {
      const cx = Math.min(this.size - 1, Math.max(0, x - dx * k)), cy = Math.min(this.size - 1, Math.max(0, y - dy * k));
      const ci = this.cell(cx, cy);
      if (s.cells[s.cells.length - 1] !== ci) s.cells.push(ci);
    }
    this.pushVertex(s, s.cells[0]);
    if (s.invuln <= 0) this.solidify(s, idx);
  }

  private pushVertex(s: Snake, c: number): void { s.verts.push(c); s.vTimes.push(this.elapsed); s.vc++; }

  /** Ghost becomes solid: claim free body cells. */
  private solidify(s: Snake, idx: number): void { for (const c of s.cells) if (this.occ[c] < 0) this.occ[c] = idx; }

  head(s: Snake): number { return s.cells[s.cells.length - 1]; }

  /** Queue a turn. Only a 90 degree turn relative to the last queued (or current) direction is accepted. */
  turn(id: PlayerId, d: unknown): boolean {
    const s = this.byId.get(id);
    if (!s || !s.alive || this.over || typeof d !== 'number' || !Number.isInteger(d) || d < 0 || d > 3) return false;
    const last = s.queue.length ? s.queue[s.queue.length - 1] : s.dir;
    if (d === last || ((d + 2) & 3) === last) return false;
    if (s.queue.length >= MAX_QUEUE) return false;
    s.queue.push(d);
    return true;
  }

  update(dt: number): void {
    if (this.over) return;
    this.elapsed += dt;
    for (const s of this.snakes) {
      if (s.alive) { s.surv += dt; if (s.invuln > 0) { s.invuln -= dt; if (s.invuln <= 0) { s.invuln = 0; this.solidify(s, this.snakes.indexOf(s)); } } }
      else if (this.elapsed >= s.respawnAt) this.respawn(s);
    }
    this.acc += dt * cellsPerSec(this.speed, this.elapsed / this.durationSec);
    let guard = 0;
    while (this.acc >= 1 && guard++ < 4) { this.acc -= 1; this.step(); }
  }

  private respawn(s: Snake): void {
    const idx = this.snakes.indexOf(s);
    const c = (this.size - 1) / 2;
    let bx = Math.round(c), by = Math.round(c), best = -1;
    for (let tries = 0; tries < 24; tries++) {
      const x = this.rng.int(4, this.size - 5), y = this.rng.int(4, this.size - 5);
      let free = 0;
      for (let yy = -3; yy <= 3; yy++) for (let xx = -3; xx <= 3; xx++) if (this.inside(x + xx, y + yy) && this.occ[this.cell(x + xx, y + yy)] < 0) free++;
      let near = 99;
      for (const o of this.snakes) if (o !== s && o.alive) { const h = this.head(o); near = Math.min(near, Math.abs((h % this.size) - x) + Math.abs(Math.floor(h / this.size) - y)); }
      const score = free + Math.min(near, 12);
      if (score > best) { best = score; bx = x; by = y; }
      if (free === 49 && near > 8) break;
    }
    const dx = c - bx, dy = c - by;
    const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0);
    this.place(s, idx, bx, by, dir, INVULN_S);
  }

  private step(): void {
    this.stepCount++;
    const n = this.snakes.length;
    // 1. directions + tails
    const target = new Array<number>(n).fill(-1);
    for (let i = 0; i < n; i++) {
      const s = this.snakes[i];
      if (!s.alive) continue;
      if (s.queue.length) s.dir = s.queue.shift()!;
      const h = this.head(s), hx = h % this.size, hy = (h / this.size) | 0;
      let [dx, dy] = DIRS[s.dir];
      if (s.invuln > 0 && !this.inside(hx + dx, hy + dy)) { // ghosts never die on walls: they turn away
        for (const nd of [(s.dir + 1) & 3, (s.dir + 3) & 3]) { const [ax, ay] = DIRS[nd]; if (this.inside(hx + ax, hy + ay)) { s.dir = nd; dx = ax; dy = ay; break; } }
      }
      if (s.grow > 0) s.grow--;
      else if (s.cells.length >= s.len) { const t = s.cells.shift()!; if (this.occ[t] === i) this.occ[t] = -1; }
      const nx = hx + dx, ny = hy + dy;
      target[i] = this.inside(nx, ny) ? this.cell(nx, ny) : -2;
      // vertex when the direction changed since the last step
      if (s.dir !== this.lastDir(s)) this.pushVertex(s, h);
    }
    // 2. deaths
    const dead: { i: number; killer: number }[] = [];
    const claim = new Map<number, number>();
    for (let i = 0; i < n; i++) if (target[i] >= 0 && this.snakes[i].invuln <= 0) claim.set(target[i], (claim.get(target[i]) ?? 0) + 1);
    for (let i = 0; i < n; i++) {
      const s = this.snakes[i];
      if (!s.alive || s.invuln > 0) continue;
      const t = target[i];
      if (t === -2) dead.push({ i, killer: -1 });
      else if (this.occ[t] >= 0) dead.push({ i, killer: this.occ[t] === i ? -1 : this.occ[t] });
      else if ((claim.get(t) ?? 0) > 1) dead.push({ i, killer: -1 }); // head-on: both die
    }
    // 3. move survivors
    const deadSet = new Set(dead.map((d) => d.i));
    for (let i = 0; i < n; i++) {
      const s = this.snakes[i];
      if (!s.alive || deadSet.has(i)) continue;
      const t = target[i];
      s.cells.push(t);
      if (s.invuln <= 0 && this.occ[t] < 0) this.occ[t] = i;
      const pi = this.pickups.indexOf(t);
      if (pi >= 0) { this.pickups.splice(pi, 1); s.grow += GROW; s.len += GROW; s.pickups++; this.spawnPickup(); }
      if (s.len > s.maxLen) s.maxLen = s.len;
      this.trimVerts(s);
    }
    // 4. apply deaths (after movement so kill credit goes to live snakes' trails)
    for (const d of dead) {
      if (d.killer >= 0 && d.killer !== d.i) this.snakes[d.killer].kills++;
      this.kill(d.i);
    }
    this.lastDirs = this.snakes.map((s) => s.dir);
  }

  private lastDir(s: Snake): number { const i = this.snakes.indexOf(s); return this.lastDirs[i] ?? s.dir; }

  /** Drop vertices that are completely behind the tail. */
  private trimVerts(s: Snake): void {
    const sz = this.size;
    let acc = 0;
    let px = this.head(s) % sz, py = (this.head(s) / sz) | 0;
    let keepFrom = 0;
    for (let k = s.verts.length - 1; k >= 0; k--) {
      const vx = s.verts[k] % sz, vy = (s.verts[k] / sz) | 0;
      acc += Math.abs(vx - px) + Math.abs(vy - py);
      px = vx; py = vy;
      if (acc >= s.len) { keepFrom = k; break; }
    }
    if (keepFrom > 0) { s.verts.splice(0, keepFrom); s.vTimes.splice(0, keepFrom); }
  }

  private kill(i: number): void {
    const s = this.snakes[i];
    if (!s.alive) return;
    s.alive = false; s.deaths++; s.respawnAt = this.elapsed + RESPAWN_S;
    s.bestLife = Math.max(s.bestLife, this.elapsed - s.bornAt);
    // drop pickups along the body
    for (let k = 1; k < s.cells.length && this.pickups.length < MAX_PICKUPS; k += 3) { const c = s.cells[k]; if (this.occ[c] === i && !this.pickups.includes(c)) this.pickups.push(c); }
    for (const c of s.cells) if (this.occ[c] === i) this.occ[c] = -1;
    s.cells = []; s.verts = []; s.vTimes = []; s.queue = []; s.invuln = 0;
  }

  private spawnPickup(): void {
    if (this.pickups.length >= MAX_PICKUPS) return;
    for (let tries = 0; tries < 30; tries++) {
      const c = this.cell(this.rng.int(1, this.size - 2), this.rng.int(1, this.size - 2));
      if (this.occ[c] < 0 && !this.pickups.includes(c)) { this.pickups.push(c); return; }
    }
  }

  score(s: Snake): number { return Math.max(0, Math.floor(s.surv) + POINTS.pickup * s.pickups + POINTS.kill * s.kills - POINTS.death * s.deaths); }

  scores(): Record<PlayerId, number> { return Object.fromEntries(this.snakes.map((s) => [s.id, this.score(s)])); }

  result(): Ranking {
    for (const s of this.snakes) if (s.alive) s.bestLife = Math.max(s.bestLife, this.elapsed - s.bornAt);
    const placements = rankByScore(this.scores());
    const highlights: Highlight[] = [];
    let longest: Snake | null = null;
    for (const s of this.snakes) if (s.maxLen > (longest?.maxLen ?? START_LEN)) longest = s;
    if (longest) highlights.push({ title: 'Längste Spur', playerId: longest.id, detail: `${longest.maxLen} Felder lang` });
    let survivor: Snake | null = null;
    for (const s of this.snakes) if (s.bestLife > (survivor?.bestLife ?? 0)) survivor = s;
    if (survivor) highlights.push({ title: 'Überlebenskünstler', playerId: survivor.id, detail: `${Math.round(survivor.bestLife)} s ohne Crash` });
    return { placements, highlights };
  }

  // ---------------------------------------------------------------- snapshots
  /**
   * Per snake: [state, gen, hx, hy, len, vc, score, ...verts]
   *   state = dir | alive << 2 | invuln << 3 ; dead snakes only carry [state, gen, 0, 0, 0, 0, score, respawnIn(s)]
   * Top level: t = seconds left, a = step phase 0..9, k = 1 on keyframes, u = pickup cells.
   * Delta: only vertices added within REDUNDANCY_S. Keyframe: all vertices still needed for the body.
   */
  snapshot(): { t: number; a: number; k: number; u: number[]; s: number[][] } {
    const key = this.elapsed - this.lastKey >= KEYFRAME_S;
    if (key) this.lastKey = this.elapsed;
    const s = this.snakes.map((sn) => {
      const state = sn.dir | (sn.alive ? 4 : 0) | (sn.invuln > 0 ? 8 : 0);
      if (!sn.alive) return [state, sn.gen, 0, 0, 0, 0, this.score(sn), Math.max(0, Math.ceil(sn.respawnAt - this.elapsed))];
      const h = this.head(sn);
      const out = [state, sn.gen, h % this.size, (h / this.size) | 0, sn.cells.length, sn.vc, this.score(sn)];
      let from = 0;
      if (!key) { from = sn.verts.length; while (from > 0 && this.elapsed - sn.vTimes[from - 1] <= REDUNDANCY_S) from--; }
      for (let k = from; k < sn.verts.length; k++) out.push(sn.verts[k]);
      return out;
    });
    return { t: Math.max(0, Math.round((this.durationSec - this.elapsed) * 10) / 10), a: Math.min(9, Math.floor(this.acc * 10)), k: key ? 1 : 0, u: this.pickups.slice(), s };
  }

  // ---------------------------------------------------------------- bots
  /** Returns a `{ d }` message (same as a real client) or null. Decides once per sim step. */
  bot(id: PlayerId, difficulty: 1 | 2 | 3): { d: number } | null {
    const i = this.snakes.findIndex((s) => s.id === id);
    const s = this.snakes[i];
    if (!s || !s.alive || this.over || this.botStep[i] === this.stepCount) return null;
    this.botStep[i] = this.stepCount;
    const r = this.botRng;
    const look = [2, 4, 7][difficulty - 1];
    const cur = s.queue.length ? s.queue[s.queue.length - 1] : s.dir;
    const h = this.head(s), hx = h % this.size, hy = (h / this.size) | 0;
    const free = (d: number, depth: number): number => {
      const [dx, dy] = DIRS[d];
      for (let k = 1; k <= depth; k++) {
        const x = hx + dx * k, y = hy + dy * k;
        if (!this.inside(x, y)) return k - 1;
        const c = this.cell(x, y);
        if (this.occ[c] >= 0 && !(k === 1 && this.occ[c] === i && this.snakes[i].cells[0] === c)) return k - 1;
        if (k <= 2 && difficulty >= 2 && this.nearOtherHead(c, i)) return k - 1;
      }
      return depth;
    };
    const ahead = free(cur, look);
    const miss = difficulty === 1 ? 0.35 : difficulty === 2 ? 0.06 : 0.01; // humans do not see everything
    if (ahead < look && r.next() > miss) {
      const l = (cur + 3) & 3, rr = (cur + 1) & 3;
      const fl = free(l, look * 2), fr = free(rr, look * 2);
      const pick = fl === fr ? (r.next() < 0.5 ? l : rr) : fl > fr ? l : rr;
      if (Math.max(fl, fr) > ahead) return { d: pick };
      return null;
    }
    // hunt pickups (smarter bots more often) and wander a bit
    const want = [0.02, 0.1, 0.25][difficulty - 1];
    if (r.next() < want && this.pickups.length) {
      let best = -1, bd = 1e9;
      for (const p of this.pickups) { const d = Math.abs((p % this.size) - hx) + Math.abs(((p / this.size) | 0) - hy); if (d < bd) { bd = d; best = p; } }
      const px = best % this.size, py = (best / this.size) | 0;
      const opts: number[] = [];
      if (px > hx) opts.push(1); else if (px < hx) opts.push(3);
      if (py > hy) opts.push(2); else if (py < hy) opts.push(0);
      for (const d of opts) if (d !== cur && ((d + 2) & 3) !== cur && free(d, 3) >= 3) return { d };
    } else if (difficulty === 1 && r.next() < 0.03) {
      const d = r.next() < 0.5 ? (cur + 1) & 3 : (cur + 3) & 3;
      if (free(d, 3) >= 3) return { d };
    }
    return null;
  }

  private nearOtherHead(c: number, me: number): boolean {
    const x = c % this.size, y = (c / this.size) | 0;
    for (let j = 0; j < this.snakes.length; j++) {
      if (j === me || !this.snakes[j].alive) continue;
      const h = this.head(this.snakes[j]);
      if (Math.abs((h % this.size) - x) + Math.abs(((h / this.size) | 0) - y) <= 1) return true;
    }
    return false;
  }
}

// ---------------------------------------------------------------- client-side trail reconstruction (pure, shared with tests)
export interface TrailState { gen: number; verts: number[]; vBase: number; gap: boolean }
export const newTrail = (): TrailState => ({ gen: 0, verts: [], vBase: 0, gap: false });

/** Merge one alive-snake snapshot array `[state, gen, hx, hy, len, vc, score, ...verts]` into the trail. Idempotent, order tolerant. */
export function applyTrail(t: TrailState, a: number[], keyframe: boolean): void {
  if (a[1] !== t.gen) { t.gen = a[1]; t.verts = []; t.vBase = 0; t.gap = false; }
  const vc = a[5], m = a.length - 7, start = vc - m;
  if (keyframe) { t.verts = a.slice(7); t.vBase = start; t.gap = false; return; }
  const end = t.vBase + t.verts.length;
  if (vc <= end) return; // old or duplicate snapshot
  if (start <= end) { for (let j = end - start; j < m; j++) t.verts.push(a[7 + j]); }
  else { t.verts = a.slice(7); t.vBase = start; t.gap = true; } // lost packets: the older part returns with the next keyframe
  if (t.verts.length > 80) { t.verts.splice(0, t.verts.length - 60); t.vBase = vc - t.verts.length; }
}

/** Integer body cells (tail first, head last) from vertices + head, as the host would hold them. */
export function reconstructBody(t: TrailState, hx: number, hy: number, len: number, size: number): number[] {
  const pts: [number, number][] = t.verts.map((v) => [v % size, (v / size) | 0]);
  pts.push([hx, hy]);
  const out: number[] = [hy * size + hx];
  let remain = len - 1;
  for (let k = pts.length - 1; k > 0 && remain > 0; k--) {
    const [x1, y1] = pts[k], [x0, y0] = pts[k - 1];
    const dx = Math.sign(x0 - x1), dy = Math.sign(y0 - y1);
    const seg = Math.abs(x0 - x1) + Math.abs(y0 - y1);
    for (let j = 1; j <= seg && remain > 0; j++, remain--) out.push((y1 + dy * j) * size + (x1 + dx * j));
  }
  return out.reverse();
}
