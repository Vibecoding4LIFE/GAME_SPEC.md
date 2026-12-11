// Ballon-Pump: pure, deterministic rules (no DOM). The host owns every secret burst limit.
// The limits come from a host-only random stream (`secretSeed` is NOT ctx.seed, which every client knows),
// they never appear in snapshots or events. Clients only learn "strain" hints and "burst" results.

import type { Highlight, PlayerId, Ranking } from '../../core/types';
import { createRng } from '../../core/rng';
import type { Rng } from '../../core/game-api';

export const MIN_LIMIT = 5;
export const MAX_LIMIT = 30;
/** Max pumps accepted per message. */
export const MAX_PUMPS_PER_MSG = 6;
/** Sustained pump rate the host accepts (pumps / s) and the token bucket size. */
export const PUMP_RATE = 12;
export const BUCKET = 6;
export const LOCK_AFTER_BANK = 0.25;
export const LOCK_AFTER_BURST = 1.0;

/** Points of a balloon pumped n times: grows faster than linear, so greed is rewarded (and punished). */
export const balloonValue = (n: number): number => Math.round(n * (1 + n / 16));

/** Secret limit: the pump number that makes the balloon burst. Triangular distribution 5..30 (mean ~17). */
export function drawLimit(rng: Rng): number {
  return MIN_LIMIT + Math.floor(((rng.next() + rng.next()) / 2) * (MAX_LIMIT - MIN_LIMIT + 1));
}

/** Creak hint: 0 none, 1 "it creaks". Fuzzy on purpose (not every close call creaks, rare false alarms). */
export function strainFor(remaining: number, rng: Rng): 0 | 1 {
  if (remaining <= 2) return rng.next() < 0.65 ? 1 : 0;
  if (remaining <= 5) return rng.next() < 0.12 ? 1 : 0;
  return 0;
}

export function rankByScore(scores: Record<string, number>, higherIsBetter = true) {
  const ids = Object.keys(scores).sort((a, b) => (higherIsBetter ? scores[b] - scores[a] : scores[a] - scores[b]));
  return ids.map((playerId, i) => {
    let place = i + 1;
    for (let j = i - 1; j >= 0 && scores[ids[j]] === scores[playerId]; j--) place = j + 1;
    return { playerId, place, score: scores[playerId] };
  });
}

export interface BalloonState {
  banked: number;
  n: number;          // pumps on the current balloon
  bid: number;        // balloon id, increases with every new balloon
  limit: number;      // SECRET
  strain: 0 | 1;
  bursts: number;
  banks: number;
  bestBank: number;
  lockUntil: number;
  tokens: number;
}

export type PumpResult =
  | { kind: 'ignored' }
  | { kind: 'pump'; n: number; strain: 0 | 1 }
  | { kind: 'bank'; n: number; value: number; total: number; strain: 0 | 1 }
  | { kind: 'burst'; n: number };

export interface BotMem { target: number; bid: number; next: number }

export class BalloonGame {
  readonly ids: PlayerId[];
  readonly st: Record<PlayerId, BalloonState> = {};
  elapsed = 0;
  private secret: Rng;
  private botRng: Rng;
  private bots: Record<PlayerId, BotMem> = {};

  constructor(ids: PlayerId[], readonly durationSec: number, secretSeed: number) {
    this.ids = [...ids];
    this.secret = createRng(secretSeed >>> 0);
    this.botRng = createRng((secretSeed ^ 0x9e3779b9) >>> 0);
    for (const id of ids) this.st[id] = { banked: 0, n: 0, bid: 1, limit: drawLimit(this.secret), strain: 0, bursts: 0, banks: 0, bestBank: 0, lockUntil: 0, tokens: BUCKET };
  }

  get over(): boolean { return this.elapsed >= this.durationSec; }

  update(dt: number): void {
    if (this.over) return;
    this.elapsed += dt;
    for (const id of this.ids) { const s = this.st[id]; s.tokens = Math.min(BUCKET, s.tokens + dt * PUMP_RATE); }
  }

  private newBalloon(s: BalloonState, lock: number): void {
    s.n = 0; s.bid++; s.limit = drawLimit(this.secret); s.strain = 0; s.lockUntil = this.elapsed + lock;
  }

  /** Validate and apply one client message `{ id: balloonId, p?: pumps(1..6), b?: 1 }`. */
  apply(pid: PlayerId, input: unknown): PumpResult {
    const s = this.st[pid];
    if (!s || this.over || typeof input !== 'object' || input === null) return { kind: 'ignored' };
    const m = input as { id?: unknown; p?: unknown; b?: unknown };
    if (m.id !== s.bid) return { kind: 'ignored' }; // stale (balloon already gone) or forged
    if (this.elapsed < s.lockUntil) return { kind: 'ignored' };
    let k = 0;
    if (m.p !== undefined) {
      if (typeof m.p !== 'number' || !Number.isInteger(m.p) || m.p < 1 || m.p > MAX_PUMPS_PER_MSG) return { kind: 'ignored' };
      k = m.p;
    }
    const bank = m.b === 1;
    if (!k && !bank) return { kind: 'ignored' };
    for (let i = 0; i < k; i++) {
      if (s.tokens < 1) break; // faster than a human can tap: extra pumps are dropped
      s.tokens -= 1;
      s.n++;
      if (s.n >= s.limit) {
        const n = s.n;
        s.bursts++;
        this.newBalloon(s, LOCK_AFTER_BURST);
        return { kind: 'burst', n };
      }
      s.strain = strainFor(s.limit - s.n, this.secret);
    }
    if (bank && s.n >= 1) {
      const n = s.n;
      const value = balloonValue(n);
      s.banked += value; s.banks++; s.bestBank = Math.max(s.bestBank, value);
      this.newBalloon(s, LOCK_AFTER_BANK);
      return { kind: 'bank', n, value, total: s.banked, strain: 0 };
    }
    return k ? { kind: 'pump', n: s.n, strain: s.strain } : { kind: 'ignored' };
  }

  /** Bot decision, same message format as a real client. */
  bot(pid: PlayerId, difficulty: 1 | 2 | 3): unknown | null {
    const s = this.st[pid];
    if (!s || this.over) return null;
    let b = this.bots[pid];
    if (!b) b = this.bots[pid] = { target: 0, bid: -1, next: 0.6 + this.botRng.next() };
    if (this.elapsed < b.next || this.elapsed < s.lockUntil) return null;
    const r = this.botRng;
    if (b.bid !== s.bid) {
      b.bid = s.bid;
      // risk profile: easy = timid and erratic, normal = near the sweet spot, hard = greedy but reads the creaking
      const mean = [8, 12, 14][difficulty - 1];
      const sd = [4, 3, 2][difficulty - 1];
      b.target = Math.max(2, Math.round(mean + (r.next() + r.next() + r.next() - 1.5) * 2 * sd));
    }
    const rate = [2.2, 3.5, 5.5][difficulty - 1];
    b.next = this.elapsed + (1 / rate) * (0.7 + r.next() * 0.6) + (s.n === 0 ? [0.8, 0.45, 0.2][difficulty - 1] : 0);
    const nearEnd = this.durationSec - this.elapsed < 3; // bank what we have before the final bell
    const wantBank = s.n >= 1 && (s.n >= b.target || nearEnd || (difficulty === 3 && s.strain === 1 && s.n >= 6) || (difficulty === 2 && s.strain === 1 && r.next() < 0.5));
    if (wantBank && !(difficulty === 1 && r.next() < 0.08)) return { id: s.bid, b: 1 };
    return { id: s.bid, p: 1 };
  }

  scores(): Record<PlayerId, number> {
    return Object.fromEntries(this.ids.map((id) => [id, this.st[id].banked]));
  }

  result(): Ranking {
    const placements = rankByScore(this.scores());
    const highlights: Highlight[] = [];
    let bold: PlayerId | null = null;
    for (const id of this.ids) if (this.st[id].bestBank > (bold ? this.st[bold].bestBank : 0)) bold = id;
    if (bold) highlights.push({ title: 'Mutigster Pumper', playerId: bold, detail: `${this.st[bold].bestBank} Punkte auf einmal` });
    let unlucky: PlayerId | null = null;
    for (const id of this.ids) if (this.st[id].bursts > (unlucky ? this.st[unlucky].bursts : 0)) unlucky = id;
    if (unlucky) highlights.push({ title: 'Pechvogel', playerId: unlucky, detail: `${this.st[unlucky].bursts}x geplatzt` });
    return { placements, highlights };
  }

  /** Public state only: [banked, pumps, balloonId, strain, bursts] per player in `ids` order. No limits. */
  snapshot(): { t: number; p: number[][] } {
    return {
      t: Math.max(0, Math.round((this.durationSec - this.elapsed) * 10) / 10),
      p: this.ids.map((id) => { const s = this.st[id]; return [s.banked, s.n, s.bid, s.strain, s.bursts]; }),
    };
  }
}
