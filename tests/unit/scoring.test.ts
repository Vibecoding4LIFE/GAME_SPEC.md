import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '../../src/core/defaults';
import { addToTotals, awardPoints, computeTitles, isMatchOver, standings, teamStandings } from '../../src/core/scoring';
import type { Player, Ranking, RoomSettings, RoundRecord } from '../../src/core/types';

const player = (id: string, team?: 0 | 1): Player => ({
  id, name: id, emoji: '😎', color: '#fff', joinedAt: 0, connected: true, ready: true, isBot: false, muted: false, spectator: false, team,
});
const ranking = (...places: [string, number][]): Ranking => ({
  placements: places.map(([playerId, place]) => ({ playerId, place, score: 0 })),
  highlights: [],
});
const settings = (patch: Partial<RoomSettings> = {}): RoomSettings => ({ ...DEFAULT_SETTINGS, comebackBonus: false, finalDouble: false, ...patch });
const pts = (r: Ranking) => Object.fromEntries(r.placements.map((p) => [p.playerId, p.points]));

describe('awardPoints', () => {
  const ps = [player('a'), player('b'), player('c'), player('d')];

  it('gives place points and lets ties share the better place', () => {
    const r = awardPoints({ ranking: ranking(['a', 1], ['b', 2], ['c', 2], ['d', 4]), participants: ps, totals: {}, settings: settings(), isFinalRound: false });
    expect(pts(r)).toEqual({ a: 10, b: 7, c: 7, d: 4 });
  });

  it('doubles on the final round only when enabled', () => {
    const input = { ranking: ranking(['a', 1], ['b', 2], ['c', 3], ['d', 4]), participants: ps, totals: {} };
    expect(pts(awardPoints({ ...input, settings: settings({ finalDouble: true }), isFinalRound: true })).a).toBe(20);
    expect(pts(awardPoints({ ...input, settings: settings({ finalDouble: true }), isFinalRound: false })).a).toBe(10);
    expect(pts(awardPoints({ ...input, settings: settings({ finalDouble: false }), isFinalRound: true })).a).toBe(10);
  });

  it('gives the comeback bonus to whoever was last, but not when everybody is level', () => {
    const base = { ranking: ranking(['a', 1], ['b', 2], ['c', 3], ['d', 4]), participants: ps, settings: settings({ comebackBonus: true }), isFinalRound: false };
    expect(pts(awardPoints({ ...base, totals: { a: 5, b: 5, c: 3, d: 1 } })).d).toBe(4 + 2);
    expect(pts(awardPoints({ ...base, totals: { a: 5, b: 5, c: 3, d: 1 } })).c).toBe(5);
    expect(pts(awardPoints({ ...base, totals: {} })).d).toBe(4);
  });

  it('puts players missing from the ranking on the last place', () => {
    const r = awardPoints({ ranking: ranking(['a', 1], ['b', 2]), participants: ps, totals: {}, settings: settings(), isFinalRound: false });
    expect(r.placements).toHaveLength(4);
    expect(pts(r).c).toBe(5); // place 3
    expect(pts(r).d).toBe(5);
  });

  it('team mode: team points are the rounded average of the members', () => {
    const teams = [player('a', 0), player('b', 0), player('c', 1), player('d', 1)];
    const r = awardPoints({ ranking: ranking(['a', 1], ['c', 2], ['b', 3], ['d', 4]), participants: teams, totals: {}, settings: settings({ teamMode: true }), isFinalRound: false });
    // team 0: (10 + 5) / 2 = 7.5 -> 8, team 1: (7 + 4) / 2 = 5.5 -> 6
    expect(pts(r)).toEqual({ a: 8, b: 8, c: 6, d: 6 });
  });
});

describe('match flow', () => {
  it('addToTotals accumulates', () => {
    const r: Ranking = { highlights: [], placements: [{ playerId: 'a', place: 1, score: 0, points: 10 }] };
    expect(addToTotals({ a: 3, b: 1 }, r)).toEqual({ a: 13, b: 1 });
  });

  it('ends after the last round or when someone reaches firstTo', () => {
    expect(isMatchOver(1, 3, { a: 1 }, settings())).toBe(false);
    expect(isMatchOver(2, 3, { a: 1 }, settings())).toBe(true);
    const first = settings({ win: { kind: 'firstTo', points: 30 } });
    expect(isMatchOver(0, 5, { a: 29, b: 3 }, first)).toBe(false);
    expect(isMatchOver(0, 5, { a: 30, b: 3 }, first)).toBe(true);
  });

  it('standings share places on ties; team standings average', () => {
    const ps = [player('a', 0), player('b', 0), player('c', 1)];
    expect(standings({ a: 10, b: 10, c: 4 }, ps).map((s) => s.place)).toEqual([1, 1, 3]);
    expect(teamStandings({ a: 10, b: 6, c: 4 }, ps).map((t) => [t.team, t.points])).toEqual([[0, 8], [1, 4]]);
  });
});

describe('computeTitles', () => {
  const ps = ['a', 'b', 'c', 'd'].map((id) => player(id));
  const round = (order: string[], speedHero?: string): RoundRecord => ({
    gameId: 'x',
    ranking: {
      placements: order.map((playerId, i) => ({ playerId, place: i + 1, score: 0, points: [10, 7, 5, 4][i] })),
      highlights: speedHero ? [{ title: 'Schnellster Finger', playerId: speedHero }] : [],
    },
  });

  it('gives every player exactly one title and recognises the classics', () => {
    const history = [round(['d', 'a', 'b', 'c'], 'b'), round(['d', 'a', 'b', 'c']), round(['a', 'd', 'b', 'c'], 'b'), round(['a', 'b', 'd', 'c'])];
    const totals = { a: 28, b: 23, c: 16, d: 28 };
    const titles = computeTitles({ history, totals, players: ps });
    expect(Object.keys(titles).sort()).toEqual(['a', 'b', 'c', 'd']);
    expect(titles.b.label).toBe('Reaktions-König');
    expect(titles.c.label).toBe('Pechvogel');
    expect(new Set(Object.values(titles).map((t) => t.label)).size).toBe(4);
  });

  it('detects the comeback player', () => {
    const history = [round(['b', 'c', 'd', 'a']), round(['b', 'c', 'd', 'a']), round(['a', 'b', 'c', 'd']), round(['a', 'b', 'c', 'd']), round(['a', 'b', 'c', 'd'])];
    const totals = { a: 4 + 4 + 30, b: 10 + 10 + 21, c: 7 + 7 + 15, d: 5 + 5 + 12 };
    expect(computeTitles({ history, totals, players: ps }).a.label).toBe('Comeback-Meister');
  });

  it('works with an empty history', () => {
    const titles = computeTitles({ history: [], totals: {}, players: ps });
    expect(Object.keys(titles)).toHaveLength(4);
  });
});

describe('standings ties', () => {
  it('equal totals share a place (30/30/17 -> 1,1,3)', () => {
    const mk = (id: string) => ({ id, name: id, emoji: '😎', color: '#fff', joinedAt: 0, connected: true, ready: true, isBot: false, muted: false, spectator: false });
    const players = [mk('c'), mk('a'), mk('b'), mk('d')];
    const s = standings({ a: 30, b: 30, c: 17, d: 17 }, players);
    expect(s.map((x) => x.place)).toEqual([1, 1, 3, 3]);
    expect(standings({ a: 5, b: 9, c: 9, d: 0 }, players).map((x) => x.place)).toEqual([1, 1, 3, 4]);
  });
});

describe('ui shared places', () => {
  it('sharedPlaces gives 30/30/17 -> 1,1,3', async () => {
    const { sharedPlaces } = await import('../../src/ui/titles');
    expect(sharedPlaces([30, 30, 17])).toEqual([1, 1, 3]);
    expect(sharedPlaces([9, 7, 7, 7, 1])).toEqual([1, 2, 2, 2, 5]);
    expect(sharedPlaces([])).toEqual([]);
  });
});
