import { describe, expect, it } from 'vitest';
import { createRng } from '../../src/core/rng';

describe('rng', () => {
  it('is deterministic for the same seed and differs between seeds', () => {
    const a = createRng(42);
    const b = createRng(42);
    const seqA = Array.from({ length: 20 }, () => a.next());
    const seqB = Array.from({ length: 20 }, () => b.next());
    expect(seqA).toEqual(seqB);
    expect(Array.from({ length: 20 }, () => createRng(43).next())).not.toEqual(seqA);
  });

  it('stays in range', () => {
    const r = createRng(7);
    for (let i = 0; i < 1000; i++) {
      const x = r.next();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
      const n = r.int(3, 6);
      expect(n).toBeGreaterThanOrEqual(3);
      expect(n).toBeLessThanOrEqual(6);
    }
  });

  it('shuffles into a permutation, pick returns members', () => {
    const r = createRng(1);
    const arr = [1, 2, 3, 4, 5, 6, 7, 8];
    expect([...r.shuffle([...arr])].sort()).toEqual(arr);
    expect(arr).toContain(r.pick(arr));
    expect(createRng(5).shuffle([...arr])).toEqual(createRng(5).shuffle([...arr]));
  });
});
