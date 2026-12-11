// Pure rules of "Ampel-Reflex": round scheduling, reaction validation, scoring, bot model.
import type { Rng } from '../../core/game-api';

/** Reactions faster than this are physically impossible: counted as false start. */
export const MIN_REACTION_MS = 100;
/** No reaction within this time counts as "missed". */
export const MISS_MS = 1500;
/** A false start counts as the worst time plus this penalty. */
export const FALSE_START_MS = MISS_MS + 250;
/** Host waits this long after green for late packets before closing a round. */
export const ROUND_GRACE_MS = 300;
/** Pause showing the round result. */
export const REVEAL_MS = 1300;
/** Host announces the green moment this long before it happens. */
export const GREEN_LEAD_MS = 600;
/** Tolerated clock jitter for "tap time in the future". */
export const FUTURE_TOLERANCE_MS = 250;

export type FakeKind = 1 | 2 | 3; // 1 = yellow flicker, 2 = red "Grün?" text, 3 = light turns blue
export interface Fake { at: number; kind: FakeKind } // `at` = ms after round start (host clock)

export interface RoundPlan { waitMs: number; fakes: Fake[] }

/** Number of sub-rounds for a given game length (5 at the default 40 s). */
export function roundCount(durationSec: number): number {
  return Math.max(2, Math.min(8, Math.round(durationSec / 8)));
}

/** Random wait before green + fake-outs, fitted into the time slot of one round. */
export function planRound(rng: Rng, slotSec: number, difficulty: 1 | 2 | 3): RoundPlan {
  const maxWait = Math.max(2400, slotSec * 1000 - 3000);
  const waitMs = Math.round(1600 + rng.next() * (maxWait - 1600));
  const fakes: Fake[] = [];
  const n = waitMs > 2600 ? rng.int(0, difficulty) : rng.int(0, 1);
  let t = 700;
  for (let i = 0; i < n; i++) {
    t += rng.int(300, 800);
    if (t > waitMs - 450) break;
    fakes.push({ at: t, kind: rng.pick([1, 2, 3] as const) });
    t += 700;
  }
  return { waitMs, fakes };
}

export interface Verdict { ms: number; falseStart: boolean; missed: boolean }

/** Value of a tap at shared time `tapTime` for a round whose green moment is `greenAt`. */
export function judgeTap(tapTime: number, greenAt: number): Verdict {
  const r = Math.round(tapTime - greenAt);
  if (r < MIN_REACTION_MS) return { ms: FALSE_START_MS, falseStart: true, missed: false };
  if (r >= MISS_MS) return { ms: MISS_MS, falseStart: false, missed: true };
  return { ms: r, falseStart: false, missed: false };
}

/** Parse client input; null when malformed. */
export function parseTap(input: unknown): { r: number; t: number } | null {
  if (!input || typeof input !== 'object') return null;
  const { r, t } = input as { r?: unknown; t?: unknown };
  if (typeof r !== 'number' || !Number.isInteger(r) || r < 0 || r > 99) return null;
  if (typeof t !== 'number' || !Number.isFinite(t)) return null;
  return { r, t };
}

export const BOT_REACTION: Record<1 | 2 | 3, { mean: number; sd: number; falseP: number; missP: number }> = {
  1: { mean: 520, sd: 110, falseP: 0.14, missP: 0.06 },
  2: { mean: 340, sd: 70, falseP: 0.06, missP: 0.02 },
  3: { mean: 235, sd: 35, falseP: 0.02, missP: 0 },
};

/** Planned bot behaviour for one round: offset from green in ms (negative = false start), or null = no tap. */
export function botPlan(rng: Rng, difficulty: 1 | 2 | 3): number | null {
  const b = BOT_REACTION[difficulty];
  const u = rng.next();
  if (u < b.falseP) return -rng.int(80, 500);
  if (u < b.falseP + b.missP) return null;
  const gauss = (rng.next() + rng.next() + rng.next() - 1.5) * 2; // ~N(0,1) clipped to +-3
  return Math.max(MIN_REACTION_MS + 20, Math.round(b.mean + gauss * b.sd));
}

/** Rank by score; ties share a place (1,1,3). */
export function rankByScore(scores: Record<string, number>, higherIsBetter = true) {
  const ids = Object.keys(scores).sort((a, b) => (higherIsBetter ? scores[b] - scores[a] : scores[a] - scores[b]));
  return ids.map((playerId, i) => {
    let place = i + 1;
    for (let j = i - 1; j >= 0 && scores[ids[j]] === scores[playerId]; j--) place = j + 1;
    return { playerId, place, score: scores[playerId] };
  });
}
