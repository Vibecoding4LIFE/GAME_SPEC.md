// Shared ranking helpers for mini-games.
import type { Placement } from './types';

/** Rank by score; equal scores share a place and the next place skips (1, 1, 3). */
export function rankByScore(scores: Record<string, number>, higherIsBetter = true): Placement[] {
  const ids = Object.keys(scores).sort((a, b) => (higherIsBetter ? scores[b] - scores[a] : scores[a] - scores[b]));
  const out: Placement[] = [];
  ids.forEach((playerId, i) => {
    const tied = i > 0 && scores[ids[i - 1]] === scores[playerId];
    out.push({ playerId, place: tied ? out[i - 1].place : i + 1, score: scores[playerId] });
  });
  return out;
}

/** Screen areas covered by the framework over a game's `el` (CSS px): HUD strip on top, live ranking on the right. */
export const OVERLAY = { top: 0, right: 90 } as const;
