import { describe, expect, it } from 'vitest';
import { rankByScore } from '../../src/core/ranking';
import { createRng, forkRng } from '../../src/core/rng';

describe('rankByScore', () => {
  it('shares places on ties and skips', () => {
    const r = rankByScore({ a: 30, b: 17, c: 30, d: 5 });
    expect(r.map((p) => [p.playerId, p.place])).toEqual([['a', 1], ['c', 1], ['b', 3], ['d', 4]]);
  });
  it('supports lower-is-better', () => {
    expect(rankByScore({ a: 300, b: 200 }, false)[0].playerId).toBe('b');
  });
});

describe('forkRng', () => {
  it('is deterministic and independent of the base stream', () => {
    expect(forkRng(42, 'bots').next()).toBe(forkRng(42, 'bots').next());
    expect(forkRng(42, 'bots').next()).not.toBe(createRng(42).next());
    expect(forkRng(42, 'bots').next()).not.toBe(forkRng(42, 'other').next());
  });
});
