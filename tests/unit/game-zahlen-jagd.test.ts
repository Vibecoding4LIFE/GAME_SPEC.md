import { describe, expect, it } from 'vitest';
import type { HostCtx } from '../../src/core/game-api';
import { createRng } from '../../src/core/rng';
import type { Player } from '../../src/core/types';
import mod from '../../src/games/zahlen-jagd';
import { COUNT_BY_DIFFICULTY, MIN_BUTTON_PX, makeLayout, parseFound, placeNumbers, progressScore, rankByScore } from '../../src/games/zahlen-jagd/logic';

const player = (id: string, isBot = false): Player => ({ id, name: id, emoji: '😎', color: '#fff', joinedAt: 0, connected: true, ready: true, isBot, muted: false, spectator: false });

function setup(ids: string[], bots: string[] = [], difficulty: 1 | 2 | 3 = 2, seed = 3, durationSec = 60) {
  const clock = { t: 9_000_000 };
  const ctx = {
    players: ids.map((i) => player(i, bots.includes(i))), settings: {} as any, seed, rng: createRng(seed), durationSec, difficulty, speed: 1 as const,
    now: () => clock.t, snapshotHz: 10, broadcast: () => {}, sendTo: () => {},
  } as HostCtx;
  const host = mod.createHost(); host.init(ctx); host.start();
  const advance = (ms: number, step = 33) => { for (let x = 0; x < ms; x += step) { clock.t += step; for (const b of bots) { const i = host.botInput(b, difficulty); if (i != null) host.input(b, i); } host.update(step / 1000); } };
  return { host, clock, advance };
}

describe('zahlen-jagd layout', () => {
  it('is deterministic per seed', () => {
    expect(makeLayout(createRng(8), 30)).toEqual(makeLayout(createRng(8), 30));
    expect(makeLayout(createRng(8), 30)).not.toEqual(makeLayout(createRng(9), 30));
    expect([...makeLayout(createRng(8), 30).order].sort((a, b) => a - b)).toEqual(Array.from({ length: 30 }, (_, i) => i + 1));
  });
  it.each([20, 30, 40])('no overlaps, inside the area, >= 44 px for %i numbers at many aspect ratios', (n) => {
    const layout = makeLayout(createRng(n), n);
    for (const [w, h] of [[300, 600], [306, 690], [760, 250], [844, 330], [1200, 780], [1000, 1000], [500, 900]]) {
      const spots = placeNumbers(layout, w, h);
      expect(spots).toHaveLength(n);
      for (const s of spots) {
        expect(s.size).toBeGreaterThanOrEqual(MIN_BUTTON_PX);
        expect(s.x - s.size / 2).toBeGreaterThanOrEqual(-0.01); expect(s.x + s.size / 2).toBeLessThanOrEqual(w + 0.01);
        expect(s.y - s.size / 2).toBeGreaterThanOrEqual(-0.01); expect(s.y + s.size / 2).toBeLessThanOrEqual(h + 0.01);
      }
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) expect(Math.hypot(spots[i].x - spots[j].x, spots[i].y - spots[j].y)).toBeGreaterThanOrEqual(spots[i].size - 0.01);
    }
  });
  it('validates input', () => {
    for (const bad of [null, 3, {}, { n: 0, t: 1 }, { n: 1.5, t: 1 }, { n: 1, t: NaN }, { n: 500, t: 1 }]) expect(parseFound(bad)).toBeNull();
    expect(parseFound({ n: 2, t: 5 })).toEqual({ n: 2, t: 5, w: 0 });
  });
  it('score: more numbers beat earlier time; earlier finishes win; ties share place', () => {
    expect(progressScore(10, 50000, 60)).toBeGreaterThan(progressScore(9, 1000, 60));
    expect(progressScore(30, 20000, 60)).toBeGreaterThan(progressScore(30, 25000, 60));
    expect(rankByScore({ a: 3, b: 3, c: 1 }).map((r) => r.place)).toEqual([1, 1, 3]);
  });
});

describe('zahlen-jagd host', () => {
  it('count depends on difficulty', () => { expect(COUNT_BY_DIFFICULTY).toEqual({ 1: 20, 2: 30, 3: 40 }); });
  it('accepts next numbers in order and rejects the rest', () => {
    const s = setup(['a', 'b']); s.advance(1000);
    s.host.input('a', { n: 1, t: s.clock.t });
    s.advance(300);
    s.host.input('a', { n: 2, t: s.clock.t });
    s.host.input('a', { n: 2, t: s.clock.t });                 // repeat
    s.host.input('a', { n: 1, t: s.clock.t });                 // backwards
    s.host.input('a', { n: 20, t: s.clock.t });                // way ahead
    s.host.input('a', { n: 4, t: s.clock.t + 99999 });         // future
    s.host.input('ghost', { n: 1, t: s.clock.t }); s.host.input('a', 'x');
    expect((s.host.snapshot() as any).p).toEqual([2, 0]);
  });
  it('bridges lost messages only when time allows', () => {
    const s = setup(['a']); s.advance(2000);
    s.host.input('a', { n: 4, t: s.clock.t });                 // 4 numbers within 2.5 s: plausible
    expect((s.host.snapshot() as any).p).toEqual([4]);
    s.host.input('a', { n: 9, t: s.clock.t + 10 });            // 5 more in 10 ms: impossible
    expect((s.host.snapshot() as any).p).toEqual([4]);
  });
  it('rejects superhuman tapping', () => {
    const s = setup(['a']); s.advance(1000);
    let n = 0; for (let i = 1; i <= 10; i++) { s.host.input('a', { n: i, t: s.clock.t }); n = (s.host.snapshot() as any).p[0]; }
    expect(n).toBeLessThanOrEqual(1);
  });
  it('ends early when all finished, first finisher wins, ties share', () => {
    const s = setup(['a', 'b', 'c'], [], 1); // 20 numbers
    s.advance(500);
    for (let n = 1; n <= 20; n++) { s.advance(200); s.host.input('a', { n, t: s.clock.t }); if (n <= 10) s.host.input('c', { n, t: s.clock.t }); }
    expect(s.host.isOver()).toBe(false);
    s.advance(100);
    for (let n = 11; n <= 20; n++) { s.advance(200); s.host.input('b', { n: n - 10, t: s.clock.t }); }
    const r0 = s.host.result();
    expect(r0.placements[0].playerId).toBe('a');
    expect(r0.placements.map((p) => p.playerId)).toEqual(['a', 'c', 'b']);
    expect(r0.highlights.length).toBeGreaterThan(0);
  });
  it('isOver when everybody finished', () => {
    const s = setup(['a'], [], 1); s.advance(300);
    for (let n = 1; n <= 20; n++) { s.advance(200); s.host.input('a', { n, t: s.clock.t }); }
    expect(s.host.isOver()).toBe(true);
    expect(s.host.result().placements[0]).toMatchObject({ playerId: 'a', place: 1 });
  });
  it('nobody plays: tie and time-out', () => {
    const s = setup(['a', 'b'], [], 2, 1, 5); s.advance(5100);
    expect(s.host.isOver()).toBe(true);
    expect(s.host.result().placements.map((p) => p.place)).toEqual([1, 1]);
  });
  it.each([1, 2, 3] as const)('bots progress plausibly at difficulty %i', (d) => {
    const s = setup(['x', 'b1', 'b2', 'b3'], ['b1', 'b2', 'b3'], d); s.advance(20_000);
    const p = (s.host.snapshot() as any).p.slice(1) as number[];
    const avg = p.reduce((a, b) => a + b, 0) / 3;
    const per = { 1: 11, 2: 19, 3: 29 }[d];
    expect(avg).toBeGreaterThan(per * 0.5); expect(avg).toBeLessThan(per * 1.6);
  });
  it('hard bots finish before easy bots', () => {
    const t = (d: 1 | 2 | 3) => { const s = setup(['x', 'b'], ['b'], d, 3, 100); let ms = 0; while (!(s.host.snapshot() as any).p[1] || (s.host.snapshot() as any).p[1] < COUNT_BY_DIFFICULTY[d]) { s.advance(33); ms += 33; if (ms > 99_000) break; } return ms / COUNT_BY_DIFFICULTY[d]; };
    expect(t(3)).toBeLessThan(t(1));
  });
});
