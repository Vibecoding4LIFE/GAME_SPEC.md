import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../src/core/defaults';
import type { GameModule } from '../../src/core/game-api';
import { buildPlaylist } from '../../src/core/playlist';
import { createRng } from '../../src/core/rng';
import type { Category, RoomSettings } from '../../src/core/types';

const game = (id: string, category: Category = 'action', min = 2, max = 12, hidden = false): GameModule => ({
  meta: { id, category, minPlayers: min, maxPlayers: max, hidden } as GameModule['meta'],
  createHost: () => { throw new Error('unused'); },
  createClient: () => { throw new Error('unused'); },
});
const games = [game('a'), game('b', 'brain'), game('c', 'race'), game('d', 'brain', 4, 6), game('h', 'action', 1, 12, true)];
const build = (patch: Partial<RoomSettings>, n = 4, seed = 1) => buildPlaylist({ ...DEFAULT_SETTINGS, ...patch }, n, createRng(seed), games);

describe('buildPlaylist', () => {
  it('skips hidden games unless named explicitly', () => {
    expect(build({ rounds: 25 })).not.toContain('h');
    expect(build({ rounds: 2, gameIds: ['h'] })).toEqual(['h', 'h']);
  });

  it('25 rounds = every eligible game once, no repeats within a block', () => {
    const list = build({ rounds: 25 });
    expect([...list].sort()).toEqual(['a', 'b', 'c', 'd']);
    const long = build({ rounds: 8 });
    expect([...long.slice(0, 4)].sort()).toEqual(['a', 'b', 'c', 'd']);
    expect([...long.slice(4)].sort()).toEqual(['a', 'b', 'c', 'd']);
  });

  it('never repeats a game back to back across blocks', () => {
    for (let seed = 1; seed < 30; seed++) {
      const l = build({ rounds: 10 }, 4, seed);
      l.forEach((id, i) => i > 0 && expect(id).not.toBe(l[i - 1]));
    }
  });

  it('respects player count fit, categories and exclusions', () => {
    expect(build({ rounds: 25 }, 3)).not.toContain('d');
    expect(build({ rounds: 25 }, 8)).not.toContain('d');
    expect(build({ rounds: 25, categories: { ...DEFAULT_SETTINGS.categories, brain: false } })).toEqual(expect.not.arrayContaining(['b', 'd']));
    expect(build({ rounds: 25, excludedGameIds: ['a'] })).not.toContain('a');
  });

  it('fixed follows registry order, custom follows gameIds, random is seeded', () => {
    expect(build({ rounds: 25, order: 'fixed' })).toEqual(['a', 'b', 'c', 'd']);
    expect(build({ rounds: 3, order: 'custom', gameIds: ['c', 'a', 'b'] })).toEqual(['c', 'a', 'b']);
    expect(build({ rounds: 4, order: 'fixed', gameIds: ['c', 'a'] })).toEqual(['a', 'c', 'a', 'c']);
    expect(build({ rounds: 4 }, 4, 9)).toEqual(build({ rounds: 4 }, 4, 9));
  });

  it('returns an empty list when nothing fits', () => {
    expect(build({ rounds: 3 }, 1)).toEqual([]);
  });
});
