// Builds the list of game ids for one match from the room settings and the game registry.

import type { GameModule } from './game-api';
import { GAMES } from './registry';
import type { Rng } from './game-api';
import type { RoomSettings } from './types';

/** `rounds` values at or above this mean "play every eligible game once". */
export const ALL_GAMES_ROUNDS = 25;

/**
 * Rules:
 * - hidden (debug) games are only used when named explicitly in `settings.gameIds`;
 * - `gameIds` non-empty = explicit selection (category switches do not apply to it);
 *   otherwise every non-hidden game whose category is enabled is a candidate;
 * - `excludedGameIds` and the min/max player fit always apply;
 * - order 'random' shuffles, 'fixed' follows registry order, 'custom' follows the order of `gameIds`;
 * - no game repeats before all candidates were used once (the list is cycled in blocks).
 */
export function buildPlaylist(
  settings: RoomSettings,
  playerCount: number,
  rng: Rng,
  games: readonly GameModule[] = GAMES,
): string[] {
  const explicit = settings.gameIds.length > 0;
  const base = explicit
    ? settings.gameIds.map((id) => games.find((g) => g.meta.id === id)).filter((g): g is GameModule => !!g)
    : games.filter((g) => !g.meta.hidden && settings.categories[g.meta.category]);
  const pool = base.filter(
    (g) =>
      !settings.excludedGameIds.includes(g.meta.id) &&
      playerCount >= g.meta.minPlayers &&
      playerCount <= g.meta.maxPlayers,
  );
  if (pool.length === 0) return [];

  const ids = pool.map((g) => g.meta.id);
  const registryIndex = (id: string) => games.findIndex((g) => g.meta.id === id);
  if (settings.order === 'fixed') ids.sort((a, b) => registryIndex(a) - registryIndex(b));

  const total = settings.rounds >= ALL_GAMES_ROUNDS ? ids.length : Math.max(1, Math.floor(settings.rounds));
  const out: string[] = [];
  while (out.length < total) {
    const block = settings.order === 'random' ? rng.shuffle([...ids]) : [...ids];
    // Avoid the same game twice in a row across a block boundary.
    if (block.length > 1 && out.length > 0 && block[0] === out[out.length - 1]) {
      [block[0], block[1]] = [block[1], block[0]];
    }
    out.push(...block);
  }
  return out.slice(0, total);
}
