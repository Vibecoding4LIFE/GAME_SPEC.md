import { describe, expect, it } from 'vitest';
import type { HostCtx } from '../../src/core/game-api';
import { createRng } from '../../src/core/rng';
import type { Player } from '../../src/core/types';
import mod from '../../src/games/ampel-reflex';
import { FALSE_START_MS, MISS_MS, botPlan, judgeTap, parseTap, planRound, rankByScore, roundCount } from '../../src/games/ampel-reflex/logic';

const player = (id: string, isBot = false): Player => ({ id, name: id, emoji: '😎', color: '#fff', joinedAt: 0, connected: true, ready: true, isBot, muted: false, spectator: false });

function setup(ids: string[], bots: string[] = [], difficulty: 1 | 2 | 3 = 2, seed = 7, durationSec = 40) {
  const clock = { t: 1_000_000 };
  const events: any[] = [];
  const ctx = {
    players: ids.map((i) => player(i, bots.includes(i))), settings: {} as any, seed, rng: createRng(seed), durationSec, difficulty, speed: 1 as const,
    now: () => clock.t, snapshotHz: 10, broadcast: (e: unknown) => events.push(e), sendTo: () => {},
  } as HostCtx;
  const host = mod.createHost();
  host.init(ctx); host.start();
  const advance = (ms: number, step = 33) => { for (let x = 0; x < ms; x += step) { clock.t += step; for (const b of bots) { const i = host.botInput(b, difficulty); if (i != null) host.input(b, i); } host.update(step / 1000); } };
  /** advance until the round announces green; returns green time */
  const toGreen = () => { for (let i = 0; i < 400; i++) { advance(33); const g = events.filter((e) => e.k === 'g').pop(); if (g && g.r === (host.snapshot() as any).r) return g.g as number; } throw new Error('no green'); };
  /** advance the clock to green + offset (ms), then deliver a tap stamped with that time */
  const tapAt = (id: string, g: number, off: number) => { const target = g + off; if (clock.t < target) advance(target - clock.t, 1); host.input(id, { r: (host.snapshot() as any).r, t: target }); };
  return { host, ctx, clock, events, advance, toGreen, tapAt };
}

describe('ampel logic', () => {
  it('plans are deterministic per seed', () => {
    const a = planRound(createRng(5), 8, 2), b = planRound(createRng(5), 8, 2);
    expect(a).toEqual(b);
    expect(a.waitMs).toBeGreaterThanOrEqual(1600);
  });
  it('round count scales with duration', () => { expect(roundCount(40)).toBe(5); expect(roundCount(10)).toBe(2); expect(roundCount(500)).toBe(8); });
  it('judges taps', () => {
    expect(judgeTap(1000 + 187, 1000)).toEqual({ ms: 187, falseStart: false, missed: false });
    expect(judgeTap(1000 + 99, 1000).falseStart).toBe(true);
    expect(judgeTap(900, 1000).ms).toBe(FALSE_START_MS);
    expect(judgeTap(1000 + 5000, 1000)).toMatchObject({ ms: MISS_MS, missed: true });
  });
  it('rejects malformed input', () => {
    for (const bad of [null, 1, 'x', {}, { r: 'a', t: 1 }, { r: 1.5, t: 1 }, { r: 0, t: NaN }, { r: 0, t: Infinity }, { r: -1, t: 1 }]) expect(parseTap(bad)).toBeNull();
    expect(parseTap({ r: 0, t: 5 })).toEqual({ r: 0, t: 5 });
  });
  it('ties share a place', () => {
    const r = rankByScore({ a: 500, b: 500, c: 900, d: 100 }, false);
    expect(r.map((x) => x.place)).toEqual([1, 2, 2, 4].map((_, i) => [1, 2, 2, 4][i]).map((p, i) => (i === 1 || i === 2 ? 2 : p)));
  });
  it('bot plans: hard faster than easy on average, mostly valid', () => {
    const avg = (d: 1 | 2 | 3) => { const r = createRng(3); let s = 0, n = 0; for (let i = 0; i < 400; i++) { const p = botPlan(r, d); if (p !== null && p > 0) { s += p; n++; } } return s / n; };
    expect(avg(3)).toBeLessThan(avg(2)); expect(avg(2)).toBeLessThan(avg(1));
    expect(avg(3)).toBeGreaterThan(150);
  });
});

describe('ampel host', () => {
  it('same seed gives the same schedule', () => {
    const a = setup(['a', 'b'], [], 2, 11), b = setup(['a', 'b'], [], 2, 11);
    expect(a.toGreen() - a.clock.t).toBe(b.toGreen() - b.clock.t);
  });
  it('measures reaction from the green time', () => {
    const s = setup(['a', 'b']);
    const g = s.toGreen();
    s.tapAt('a', g, 200);
    s.host.input('a', { r: 0, t: g + 120 }); // second tap ignored
    s.tapAt('b', g, 350);
    s.advance(100);
    const snap: any = s.host.snapshot();
    expect(snap.s).toEqual([200, 350]);
    expect(snap.ph).toBe(2);
  });
  it('treats early and sub-100ms taps as false starts with penalty', () => {
    const s = setup(['a', 'b', 'c']);
    const g = s.toGreen();
    s.host.input('a', { r: 0, t: g - 400 });
    s.tapAt('b', g, 60);
    s.tapAt('c', g, 250);
    s.advance(100);
    const snap: any = s.host.snapshot();
    expect(snap.s).toEqual([FALSE_START_MS, FALSE_START_MS, 250]);
    expect(snap.f).toEqual([1, 1, 0]);
  });
  it('ignores cheating / bad input', () => {
    const s = setup(['a', 'b']);
    const g = s.toGreen();
    s.host.input('a', { r: 0, t: s.clock.t + 5000 }); // future
    s.host.input('a', { r: 3, t: g + 200 });            // wrong round
    s.host.input('ghost', { r: 0, t: g + 200 });        // unknown player
    s.host.input('a', 'junk'); s.host.input('a', { r: 0, t: 'x' });
    s.advance(100);
    expect((s.host.snapshot() as any).ph).toBe(0);
    s.tapAt('a', g, 200);
    s.advance(50);
    expect((s.host.snapshot() as any).ph).toBe(0); // b has not answered yet
  });
  it('missing answers count as missed and the game ends with ranking + highlights', () => {
    const s = setup(['a', 'b']);
    let rounds = 0;
    while (!s.host.isOver() && rounds < 20) {
      const g = s.toGreen();
      s.tapAt('a', g, 180 + rounds * 10);
      s.advance(3500);
      rounds++;
    }
    expect(s.host.isOver()).toBe(true);
    expect(rounds).toBe(5);
    const r = s.host.result();
    expect(r.placements[0]).toMatchObject({ playerId: 'a', place: 1 });
    expect(r.placements[1]).toMatchObject({ playerId: 'b', place: 2, score: MISS_MS * 5 });
    expect(r.highlights.length).toBeGreaterThan(0);
    expect(r.highlights[0]).toMatchObject({ title: 'Schnellster Finger', playerId: 'a' });
    expect(r.highlights.length).toBeLessThanOrEqual(3);
  });
  it('equal scores tie', () => {
    const s = setup(['a', 'b']);
    s.advance(1000);
    const r = s.host.result();
    expect(r.placements.map((p) => p.place)).toEqual([1, 1]);
  });
  it.each([1, 2, 3] as const)('bots play full game at difficulty %i with plausible totals', (d) => {
    const s = setup(['x', 'b1', 'b2', 'b3'], ['b1', 'b2', 'b3'], d);
    for (let i = 0; i < 60 * 30 && !s.host.isOver(); i++) s.advance(33);
    expect(s.host.isOver()).toBe(true);
    const r = s.host.result();
    expect(r.placements).toHaveLength(4);
    const bots = r.placements.filter((p) => p.playerId !== 'x');
    const avg = bots.reduce((a, p) => a + p.score, 0) / bots.length / 5;
    if (d === 3) { expect(avg).toBeGreaterThan(180); expect(avg).toBeLessThan(450); }
    if (d === 1) expect(avg).toBeGreaterThan(400);
  });
  it('result shape', () => {
    const s = setup(['a']);
    const r = s.host.result();
    expect(r.placements[0]).toHaveProperty('place');
    expect(Array.isArray(r.highlights)).toBe(true);
  });
});
