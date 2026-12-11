// Seeded random numbers (mulberry32). Every device that uses the same seed sees the same sequence,
// which is what keeps "parallel" games (maze, runner, quiz order ...) identical for everyone.

import type { Rng } from './game-api';

export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  const next = (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (min: number, maxInclusive: number): number => min + Math.floor(next() * (maxInclusive - min + 1));
  return {
    next,
    int,
    pick: <T>(arr: readonly T[]): T => arr[int(0, arr.length - 1)],
    shuffle: <T>(arr: T[]): T[] => {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = int(0, i);
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }
      return arr;
    },
  };
}

/** Non-deterministic 32-bit seed for a new match. */
export function randomSeed(): number {
  return Math.floor(Math.random() * 4294967296) >>> 0;
}

/** Independent stream derived from a seed and a label, e.g. forkRng(ctx.seed, 'bots') on the host,
 *  so bot dice rolls never shift the shared sequence that every device generates from ctx.seed. */
export function forkRng(seed: number, label: string): Rng {
  let h = seed >>> 0;
  for (let i = 0; i < label.length; i++) h = Math.imul(h ^ label.charCodeAt(i), 0x9e3779b1) >>> 0;
  return createRng(h);
}
