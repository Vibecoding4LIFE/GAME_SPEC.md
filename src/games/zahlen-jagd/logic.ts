// Pure rules of "Zahlen-Jagd": count per difficulty, seeded layout, plausibility checks, bot model, scoring.
import type { Rng } from '../../core/game-api';

export const COUNT_BY_DIFFICULTY: Record<1 | 2 | 3, number> = { 1: 20, 2: 30, 3: 40 };
/** Fastest believable time between two found numbers (ms). */
export const MIN_STEP_MS = 120;
/** The client input queue may drop old messages, so the host bridges at most this many numbers per message. */
export const MAX_JUMP = 8;
export const FUTURE_TOLERANCE_MS = 250;
/** Freeze after a wrong tap (client side). */
export const PENALTY_MS = 800;
export const MIN_BUTTON_PX = 44;

/** Seeded, aspect-ratio independent layout: the order numbers are dealt over the cells, plus a jitter per number. */
export interface Layout { order: number[]; jit: number[] /* [jx0, jy0, jx1, jy1, ...] in -1..1 per slot */ }

export function makeLayout(rng: Rng, count: number): Layout {
  const order = rng.shuffle(Array.from({ length: count }, (_, i) => i + 1));
  const jit: number[] = [];
  for (let i = 0; i < count; i++) jit.push(rng.next() * 2 - 1, rng.next() * 2 - 1);
  return { order, jit };
}

export interface Grid { cols: number; rows: number; cw: number; ch: number; size: number }

/** Choose the grid whose cells are largest for a w x h area (any aspect ratio). */
export function fitGrid(count: number, w: number, h: number): Grid {
  let best: Grid | null = null;
  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    const cw = w / cols, ch = h / rows, m = Math.min(cw, ch);
    if (!best || m > Math.min(best.cw, best.ch)) best = { cols, rows, cw, ch, size: 0 };
  }
  const g = best!;
  const m = Math.min(g.cw, g.ch);
  g.size = Math.min(m, Math.max(MIN_BUTTON_PX, m * 0.84)); // never larger than the cell => no overlaps
  return g;
}

export interface Spot { n: number; x: number; y: number; size: number } // px centres inside w x h

/** Pixel positions of all numbers for an area. Jitter never pushes two buttons into each other. */
export function placeNumbers(layout: Layout, w: number, h: number): Spot[] {
  const count = layout.order.length;
  const g = fitGrid(count, w, h);
  const cells = g.cols * g.rows;
  const out: Spot[] = [];
  for (let i = 0; i < count; i++) {
    const cell = Math.floor((i * cells) / count);
    const cx = (cell % g.cols + 0.5) * g.cw, cy = (Math.floor(cell / g.cols) + 0.5) * g.ch;
    const sx = Math.max(0, g.cw - g.size) / 2, sy = Math.max(0, g.ch - g.size) / 2;
    out.push({ n: layout.order[i], x: cx + layout.jit[i * 2] * sx, y: cy + layout.jit[i * 2 + 1] * sy, size: g.size });
  }
  return out;
}

export function parseFound(input: unknown): { n: number; t: number; w: number } | null {
  if (!input || typeof input !== 'object') return null;
  const { n, t, w } = input as Record<string, unknown>;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 1 || n > 99) return null;
  if (typeof t !== 'number' || !Number.isFinite(t)) return null;
  const wrong = typeof w === 'number' && Number.isFinite(w) ? Math.max(0, Math.min(99, Math.floor(w))) : 0;
  return { n, t, w: wrong };
}

/** Single sortable score: numbers found dominate, an earlier last number is better. Higher is better. */
export function progressScore(found: number, lastMs: number, durationSec: number): number {
  const frac = Math.min(1, Math.max(0, lastMs / (durationSec * 1000)));
  return found * 10000 + (9999 - Math.floor(9999 * frac));
}

export const BOT_MODEL: Record<1 | 2 | 3, { mean: number; sd: number; slipP: number }> = {
  1: { mean: 1750, sd: 500, slipP: 0.08 },
  2: { mean: 1050, sd: 300, slipP: 0.05 },
  3: { mean: 680, sd: 160, slipP: 0.03 },
};

/** Time the bot needs for the next number (ms), including an occasional wrong-tap freeze. */
export function botStepMs(rng: Rng, difficulty: 1 | 2 | 3): { ms: number; slip: boolean } {
  const m = BOT_MODEL[difficulty];
  const gauss = (rng.next() + rng.next() + rng.next() - 1.5) * 2;
  const slip = rng.next() < m.slipP;
  return { ms: Math.max(MIN_STEP_MS + 80, Math.round(m.mean + gauss * m.sd)) + (slip ? PENALTY_MS : 0), slip };
}

export function rankByScore(scores: Record<string, number>, higherIsBetter = true) {
  const ids = Object.keys(scores).sort((a, b) => (higherIsBetter ? scores[b] - scores[a] : scores[a] - scores[b]));
  return ids.map((playerId, i) => {
    let place = i + 1;
    for (let j = i - 1; j >= 0 && scores[ids[j]] === scores[playerId]; j--) place = j + 1;
    return { playerId, place, score: scores[playerId] };
  });
}
