import { describe, expect, it } from 'vitest';
import type { HostCtx } from '../../src/core/game-api';
import { createRng } from '../../src/core/rng';
import type { Player } from '../../src/core/types';
import mod from '../../src/games/farben-chaos';
import { SEQUENCE_LENGTH, correctChoice, generateSequence, parseAnswer, rankByScore, scoreAnswer } from '../../src/games/farben-chaos/logic';

const player = (id: string, isBot = false): Player => ({ id, name: id, emoji: '😎', color: '#fff', joinedAt: 0, connected: true, ready: true, isBot, muted: false, spectator: false });

function setup(ids: string[], bots: string[] = [], difficulty: 1 | 2 | 3 = 2, seed = 9, durationSec = 40) {
  const clock = { t: 5_000_000 };
  const ctx = {
    players: ids.map((i) => player(i, bots.includes(i))), settings: {} as any, seed, rng: createRng(seed), durationSec, difficulty, speed: 1 as const,
    now: () => clock.t, snapshotHz: 10, broadcast: () => {}, sendTo: () => {},
  } as HostCtx;
  const seq = generateSequence(createRng(seed), difficulty); // what every client computes
  const host = mod.createHost(); host.init(ctx); host.start();
  const advance = (ms: number, step = 33) => { for (let x = 0; x < ms; x += step) { clock.t += step; for (const b of bots) { const i = host.botInput(b, difficulty); if (i != null) host.input(b, i); } host.update(step / 1000); } };
  return { host, clock, seq, advance };
}

describe('farben-chaos logic', () => {
  it('same seed gives same sequence, other seed differs', () => {
    expect(generateSequence(createRng(4), 2)).toEqual(generateSequence(createRng(4), 2));
    expect(generateSequence(createRng(4), 2)).not.toEqual(generateSequence(createRng(5), 2));
    expect(generateSequence(createRng(4), 2)).toHaveLength(SEQUENCE_LENGTH);
  });
  it('word mode only appears on hard; ink differs from word mostly', () => {
    expect(generateSequence(createRng(1), 2).some((i) => i.mode === 1)).toBe(false);
    expect(generateSequence(createRng(1), 3).some((i) => i.mode === 1)).toBe(true);
    const seq = generateSequence(createRng(1), 2);
    expect(seq.filter((i) => i.word !== i.ink).length).toBeGreaterThan(seq.length * 0.8);
  });
  it('scoring: wrong costs, streak and speed pay', () => {
    expect(scoreAnswer(false, 500, 5)).toEqual({ delta: -10, streak: 0, correct: false });
    const a = scoreAnswer(true, 500, 0), b = scoreAnswer(true, 2400, 0), c = scoreAnswer(true, 500, 6);
    expect(a.delta).toBeGreaterThan(b.delta); expect(c.delta).toBeGreaterThan(a.delta);
  });
  it('validates input shape', () => {
    for (const bad of [null, 'x', {}, { i: -1, choice: 0, t: 1 }, { i: 0, choice: 4, t: 1 }, { i: 0, choice: 1.5, t: 1 }, { i: 0, choice: 0, t: NaN }, { i: 1e6, choice: 0, t: 1 }]) expect(parseAnswer(bad)).toBeNull();
    expect(parseAnswer({ i: 0, choice: 3, t: 1 })).not.toBeNull();
  });
  it('ties share a place', () => { expect(rankByScore({ a: 5, b: 5, c: 9, d: 1 }).map((r) => r.place)).toEqual([1, 2, 2, 4]); });
});

describe('farben-chaos host', () => {
  it('rechecks correctness from the seeded sequence', () => {
    const s = setup(['a', 'b']);
    s.advance(1000);
    s.host.input('a', { i: 0, choice: correctChoice(s.seq[0]), t: s.clock.t });
    s.host.input('b', { i: 0, choice: (correctChoice(s.seq[0]) + 1) % 4, t: s.clock.t });
    const snap: any = s.host.snapshot();
    expect(snap.s[0]).toBeGreaterThan(0);
    expect(snap.s[1]).toBe(-10);
  });
  it('ignores out-of-order, repeated, future and unknown input', () => {
    const s = setup(['a']);
    s.advance(1000);
    const t = s.clock.t;
    s.host.input('a', { i: 30, choice: 0, t });                // far beyond item 0
    s.host.input('a', { i: 0, choice: correctChoice(s.seq[0]), t: t + 5000 }); // future
    s.host.input('zzz', { i: 0, choice: 0, t });
    s.host.input('a', 'junk');
    expect((s.host.snapshot() as any).n).toEqual([0]);
    s.host.input('a', { i: 0, choice: correctChoice(s.seq[0]), t });
    s.host.input('a', { i: 0, choice: correctChoice(s.seq[0]), t });  // replay
    expect((s.host.snapshot() as any).n).toEqual([1]);
  });
  it('bridges a few dropped messages without desync', () => {
    const s = setup(['a']); s.advance(1000);
    s.host.input('a', { i: 3, choice: correctChoice(s.seq[3]), t: s.clock.t });
    expect((s.host.snapshot() as any).n).toEqual([4]);
  });
  it('answers faster than 150 ms count as wrong and cannot farm points', () => {
    const s = setup(['a']);
    s.advance(1000);
    let t = s.clock.t;
    s.host.input('a', { i: 0, choice: correctChoice(s.seq[0]), t });
    for (let i = 1; i < 50; i++) { t += 20; s.clock.t = t; s.host.input('a', { i, choice: correctChoice(s.seq[i]), t }); }
    const sn: any = s.host.snapshot(); expect(sn.n[0]).toBeLessThan(5); expect(sn.s[0]).toBeLessThan(25);
  });
  it('ends after the duration; ranking + highlights', () => {
    const s = setup(['a', 'b']);
    let i = 0;
    for (let k = 0; k < 20; k++) { s.advance(700); s.host.input('a', { i, choice: correctChoice(s.seq[i]), t: s.clock.t }); i++; }
    expect(s.host.isOver()).toBe(false);
    s.advance(40_000);
    expect(s.host.isOver()).toBe(true);
    const r = s.host.result();
    expect(r.placements[0].playerId).toBe('a');
    expect(r.placements[1].place).toBe(2);
    expect(r.highlights.length).toBeGreaterThan(0); expect(r.highlights.length).toBeLessThanOrEqual(3);
  });
  it('tie when nobody plays', () => {
    const s = setup(['a', 'b']); s.advance(1000);
    expect(s.host.result().placements.map((p) => p.place)).toEqual([1, 1]);
  });
  it('bots: harder bots score more', () => {
    const score = (d: 1 | 2 | 3) => { const s = setup(['x', 'b1', 'b2'], ['b1', 'b2'], d); s.advance(41_000); expect(s.host.isOver()).toBe(true); const r = s.host.result(); return r.placements.filter((p) => p.playerId !== 'x').reduce((a, p) => a + p.score, 0) / 2; };
    const e = score(1), n = score(2), h = score(3);
    expect(e).toBeGreaterThan(0); expect(n).toBeGreaterThan(e); expect(h).toBeGreaterThan(n);
  });
});
