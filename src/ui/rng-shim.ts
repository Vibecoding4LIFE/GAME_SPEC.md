// Uses src/core/rng.ts (createRng) when present; falls back to an identical-contract mulberry32
// so the UI builds even before the net/core agent has delivered it.
import type { Rng } from '../core/game-api';

const mods = import.meta.glob<{ createRng?: (seed: number) => Rng }>('../core/rng.ts', { eager: true });
const real = Object.values(mods)[0]?.createRng;

function mulberry(seed: number): Rng {
  let a = seed >>> 0;
  const next = () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return {
    next,
    int: (min, max) => min + Math.floor(next() * (max - min + 1)),
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    shuffle: (arr) => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; },
  };
}
export const createRng: (seed: number) => Rng = real ?? mulberry;
