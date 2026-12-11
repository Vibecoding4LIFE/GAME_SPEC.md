import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ClockSync } from '../../src/net/clock';
import { RELAY_BUDGET, relayBudget } from '../../src/net/hybrid';
import { cleanName, cleanProfile, cleanSettingsPatch } from '../../src/net/sanitize';
import { DEFAULT_SETTINGS } from '../../src/core/defaults';

describe('sanitize', () => {
  it('trims, strips control characters, limits to 16 and masks bad words', () => {
    expect(cleanName('  Anna\u0000\u0007  ')).toBe('Anna');
    expect(cleanName('x'.repeat(40))).toHaveLength(16);
    expect(cleanName('Du Arschloch')).toBe('Du *********');
    expect(cleanName('   ')).toBe('Spieler');
    expect(cleanProfile({ name: 'A', emoji: '', color: 'red' }).color).toMatch(/^#/);
  });

  it('clamps settings patches and drops junk', () => {
    const p = cleanSettingsPatch({ rounds: 999, maxPlayers: 1, difficulty: 9 as never, bogus: 1 } as never, DEFAULT_SETTINGS);
    expect(p).toEqual({ rounds: 25, maxPlayers: 2, difficulty: 3 });
  });
});

describe('relay budget', () => {
  it('stays under the budget for every player count and keeps nominal rates when few', () => {
    expect(relayBudget(0, false).eventsPerSec).toBe(0);
    expect(relayBudget(2, false).budget).toEqual({ snapshotHz: 5, inputHz: 6 });
    for (let n = 1; n <= 11; n++) {
      for (const anyP2p of [false, true]) {
        const l = relayBudget(n, anyP2p);
        expect(l.eventsPerSec + 10).toBeLessThanOrEqual(RELAY_BUDGET);
        expect(l.budget.snapshotHz).toBeGreaterThanOrEqual(1);
      }
    }
  });
});

describe('ClockSync', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('estimates the host offset using the lowest-RTT sample', async () => {
    const HOST_AHEAD = 5000;
    let n = 0;
    const clock: ClockSync = new ClockSync({
      sendPing: (c) => {
        // Every ping takes 50 ms there and back, except the third (200 ms out, skews the estimate).
        const slow = n++ === 2;
        const out = slow ? 200 : 25;
        setTimeout(() => clock.onPong(c, c + out + HOST_AHEAD), out + 25);
      },
    });
    clock.start();
    await vi.advanceTimersByTimeAsync(1000);
    expect(Math.abs(clock.offsetMs - HOST_AHEAD)).toBeLessThanOrEqual(2);
    expect(clock.rttMs).toBe(50);
    expect(Math.abs(clock.now() - (Date.now() + HOST_AHEAD))).toBeLessThanOrEqual(2);
    clock.stop();
  });
});
