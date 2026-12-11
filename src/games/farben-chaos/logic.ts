// Pure rules of "Farben-Chaos" (Stroop): sequence generation, validation and scoring.
import type { Rng } from '../../core/game-api';

export interface ColorDef { id: number; name: string; word: string; hex: string; symbol: string }
/** Fixed order = button order. Every colour has its own shape so colour alone is never needed. */
export const COLORS: readonly ColorDef[] = [
  { id: 0, name: 'Rot', word: 'ROT', hex: '#ff3d52', symbol: '●' },
  { id: 1, name: 'Blau', word: 'BLAU', hex: '#3b8cff', symbol: '■' },
  { id: 2, name: 'Grün', word: 'GRÜN', hex: '#2fe071', symbol: '▲' },
  { id: 3, name: 'Gelb', word: 'GELB', hex: '#ffd42a', symbol: '◆' },
];

/** One task: a colour word printed in `ink`. mode 0 = pick the ink colour, mode 1 = pick the colour the WORD names. */
export interface Item { word: number; ink: number; mode: 0 | 1 }

export const SEQUENCE_LENGTH = 400;
/** Fastest believable time between two answers (ms); also the client-side double-tap guard. */
export const MIN_ANSWER_MS = 150;
/** After a wrong answer the client freezes input for this long (ms). */
export const FREEZE_MS = 350;
export const FUTURE_TOLERANCE_MS = 250;
/** The input queue may drop old messages: the host bridges at most this many missing items. */
export const MAX_SKIP = 7;

/** Chance of a "pick the WORD" task: only on hard. */
export const WORD_MODE_P: Record<1 | 2 | 3, number> = { 1: 0, 2: 0, 3: 0.25 };
/** Chance that word and ink are the same colour (easy rounds). */
export const CONGRUENT_P: Record<1 | 2 | 3, number> = { 1: 0.2, 2: 0.1, 3: 0.08 };

export function generateSequence(rng: Rng, difficulty: 1 | 2 | 3, length = SEQUENCE_LENGTH): Item[] {
  const out: Item[] = [];
  for (let i = 0; i < length; i++) {
    const word = rng.int(0, 3);
    const same = rng.next() < CONGRUENT_P[difficulty];
    let ink = word;
    if (!same) { ink = rng.int(0, 2); if (ink >= word) ink++; }
    const mode: 0 | 1 = rng.next() < WORD_MODE_P[difficulty] ? 1 : 0;
    out.push({ word, ink, mode });
  }
  return out;
}

export const correctChoice = (it: Item): number => (it.mode === 1 ? it.word : it.ink);

export interface ScoreStep { delta: number; streak: number; correct: boolean }

/** Points for one answer. rtMs = time since the item was available. */
export function scoreAnswer(correct: boolean, rtMs: number, streak: number): ScoreStep {
  if (!correct) return { delta: -10, streak: 0, correct };
  const speed = Math.round(10 * Math.max(0, Math.min(1, (2500 - rtMs) / 1900))); // 10 at <= 600 ms, 0 at >= 2.5 s
  const s = streak + 1;
  return { delta: 10 + speed + Math.min(8, s - 1) * 2, streak: s, correct };
}

export function parseAnswer(input: unknown): { i: number; choice: number; t: number } | null {
  if (!input || typeof input !== 'object') return null;
  const { i, choice, t } = input as Record<string, unknown>;
  if (typeof i !== 'number' || !Number.isInteger(i) || i < 0 || i >= SEQUENCE_LENGTH) return null;
  if (typeof choice !== 'number' || !Number.isInteger(choice) || choice < 0 || choice > 3) return null;
  if (typeof t !== 'number' || !Number.isFinite(t)) return null;
  return { i, choice, t };
}

export const BOT_MODEL: Record<1 | 2 | 3, { acc: number; mean: number; sd: number }> = {
  1: { acc: 0.7, mean: 1750, sd: 450 },
  2: { acc: 0.86, mean: 1150, sd: 300 },
  3: { acc: 0.95, mean: 760, sd: 160 },
};

/** Bot decision for one item: how long it thinks and which button it pushes. */
export function botAnswer(rng: Rng, difficulty: 1 | 2 | 3, correct: number): { delayMs: number; choice: number } {
  const m = BOT_MODEL[difficulty];
  const gauss = (rng.next() + rng.next() + rng.next() - 1.5) * 2;
  const delayMs = Math.max(MIN_ANSWER_MS + 100, Math.round(m.mean + gauss * m.sd));
  if (rng.next() < m.acc) return { delayMs, choice: correct };
  let c = rng.int(0, 2); if (c >= correct) c++;
  return { delayMs, choice: c };
}

export function rankByScore(scores: Record<string, number>, higherIsBetter = true) {
  const ids = Object.keys(scores).sort((a, b) => (higherIsBetter ? scores[b] - scores[a] : scores[a] - scores[b]));
  return ids.map((playerId, i) => {
    let place = i + 1;
    for (let j = i - 1; j >= 0 && scores[ids[j]] === scores[playerId]; j--) place = j + 1;
    return { playerId, place, score: scores[playerId] };
  });
}
