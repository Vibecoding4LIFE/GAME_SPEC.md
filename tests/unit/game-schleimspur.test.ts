import { describe, expect, it } from 'vitest';
import schleimspur, { SchleimHost } from '../../src/games/schleimspur';
import { SchleimGame, applyTrail, arenaSize, cellsPerSec, newTrail, reconstructBody, rankByScore, START_LEN, RESPAWN_S, INVULN_S, GROW, type Snake } from '../../src/games/schleimspur/logic';
import { createRng } from '../../src/core/rng';
import type { HostCtx } from '../../src/core/game-api';
import type { Player } from '../../src/core/types';

const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);
const mkPlayers = (n: number): Player[] => ids(n).map((id, i) => ({ id, name: id, emoji: '🙂', color: '#00ff00', joinedAt: i, connected: true, ready: true, isBot: i > 0, muted: false, spectator: false }));
const mkCtx = (n: number, dur = 20, speed: 1 | 2 | 3 = 2): HostCtx => ({
  players: mkPlayers(n), settings: {} as never, seed: 5, rng: createRng(5), durationSec: dur, difficulty: 2, speed, now: () => 0, snapshotHz: 10, broadcast: () => {}, sendTo: () => {},
});
const STEP = 1 / 30;

/** Run `n` host steps (one full grid step takes ~ 1/cps s; advance until stepCount grows). */
function advanceSteps(g: SchleimGame, steps: number) {
  const target = g.stepCount + steps;
  let guard = 0;
  while (g.stepCount < target && guard++ < 10000) g.update(STEP);
}
/** Wipe the world and put one controlled snake somewhere simple. */
function setup(n = 2, dur = 60) {
  const g = new SchleimGame(ids(n), dur, 2, 1);
  g.update(0);
  return g;
}
function put(g: SchleimGame, idx: number, x: number, y: number, dir: number, len = 4, invuln = 0) {
  const s = g.snakes[idx];
  for (const c of s.cells) if (g.occ[c] === idx) g.occ[c] = -1;
  const [dx, dy] = [[0, -1], [1, 0], [0, 1], [-1, 0]][dir];
  s.cells = []; s.len = len; s.grow = 0; s.dir = dir; s.queue = []; s.alive = true; s.invuln = invuln;
  for (let k = len - 1; k >= 0; k--) { const c = (y - dy * k) * g.size + (x - dx * k); s.cells.push(c); if (!invuln) g.occ[c] = idx; }
  s.verts = [s.cells[0]]; s.vTimes = [g.elapsed]; s.vc = 1; s.gen++;
  (g as unknown as { lastDirs: number[] }).lastDirs[idx] = dir;
}
const headXY = (g: SchleimGame, s: Snake) => { const h = g.head(s); return [h % g.size, (h / g.size) | 0]; };

describe('schleimspur rules', () => {
  it('arena scales with player count', () => {
    expect(arenaSize(2)).toBeLessThan(arenaSize(6));
    expect(arenaSize(6)).toBeLessThan(arenaSize(12));
    expect(cellsPerSec(1, 0)).toBeLessThan(cellsPerSec(3, 0));
    expect(cellsPerSec(2, 1)).toBeGreaterThan(cellsPerSec(2, 0));
  });

  it('spawns every snake alive, invulnerable, inside the arena and not overlapping', () => {
    const g = new SchleimGame(ids(12), 60, 2, 3);
    const seen = new Set<number>();
    for (const s of g.snakes) { expect(s.alive).toBe(true); expect(s.invuln).toBeGreaterThan(0); for (const c of s.cells) { expect(c).toBeGreaterThanOrEqual(0); expect(c).toBeLessThan(g.size * g.size); expect(seen.has(c)).toBe(false); seen.add(c); } }
  });

  it('moves one cell per step and can turn 90 degrees but not reverse', () => {
    const g = setup();
    put(g, 0, 10, 10, 1);
    expect(g.turn('p0', 3)).toBe(false); // reverse
    expect(g.turn('p0', 1)).toBe(false); // same direction
    expect(g.turn('p0', 2)).toBe(true);
    expect(g.turn('p0', 3)).toBe(true);  // second queued turn is relative to the first
    expect(g.turn('p0', 0)).toBe(false); // queue full
    advanceSteps(g, 1);
    expect(headXY(g, g.snakes[0])).toEqual([10, 11]);
    advanceSteps(g, 1);
    expect(headXY(g, g.snakes[0])).toEqual([9, 11]);
  });

  it('rejects cheating / malformed input', () => {
    const g = setup();
    put(g, 0, 10, 10, 1);
    for (const d of [-1, 4, 1.5, '1', null, undefined, NaN, {}, [1], 99]) expect(g.turn('p0', d)).toBe(false);
    expect(g.turn('ghost', 0)).toBe(false);
    const host = new SchleimHost(); host.init(mkCtx(3)); host.start();
    for (const inp of [null, 5, 'x', {}, { d: 'up' }, { d: 7 }]) host.input('p0', inp);
    expect(host.game.snakes[0].queue.length).toBe(0);
    host.input('p0', { d: (host.game.snakes[0].dir + 1) & 3 });
    expect(host.game.snakes[0].queue.length).toBe(1);
  });

  it('wall kills, penalty applies, respawn after 3 s with invulnerability', () => {
    const g = setup();
    put(g, 0, g.size - 2, 10, 1);
    put(g, 1, 5, 5, 2);
    g.snakes[0].surv = 20; // 20 s survived so far
    advanceSteps(g, 1);
    expect(g.snakes[0].alive).toBe(true); // last cell in the arena
    advanceSteps(g, 1);
    const s = g.snakes[0];
    expect(s.alive).toBe(false);
    expect(s.deaths).toBe(1);
    expect(g.score(s)).toBe(20 - 5);
    expect(s.cells.length).toBe(0);
    expect([...g.occ].filter((o) => o === 0).length).toBe(0);
    let t = 0;
    while (!s.alive && t < 6) { g.update(STEP); t += STEP; }
    expect(t).toBeGreaterThanOrEqual(RESPAWN_S - 0.1);
    expect(t).toBeLessThan(RESPAWN_S + 0.5);
    expect(s.invuln).toBeGreaterThan(INVULN_S - 0.3);
    expect(s.cells.length).toBe(START_LEN);
  });

  it('hitting another trail kills you and credits the owner', () => {
    const g = setup(3);
    put(g, 0, 10, 10, 1, 6);     // runs right across row 10
    put(g, 1, 14, 14, 0, 4);     // heads up into p0's trail further right
    put(g, 2, 3, 3, 2);
    // p1 moves up along x=14: rows 13, 12, 11, 10 -> p0 needs to be at x=14 by then; place a long wall instead
    put(g, 0, 20, 10, 1, 12);    // body covers x 9..20 on row 10
    advanceSteps(g, 3);          // p1 at y=11
    expect(g.snakes[1].alive).toBe(true);
    advanceSteps(g, 1);          // p1 enters row 10
    // p0 has moved on 4 cells (x 24); its tail (len 12) still covers x>=13 so (14,10) is occupied
    expect(g.snakes[1].alive).toBe(false);
    expect(g.snakes[0].kills).toBe(1);
    expect(g.snakes[0].alive).toBe(true);
    expect(g.score(g.snakes[0])).toBeGreaterThanOrEqual(5);
  });

  it('self collision kills without kill credit', () => {
    const g = setup();
    put(g, 0, 10, 10, 1, 10);
    put(g, 1, 40, 40, 1, 4);
    g.turn('p0', 2); advanceSteps(g, 1);
    g.turn('p0', 3); advanceSteps(g, 1);
    g.turn('p0', 0); advanceSteps(g, 1); // goes up into the own body (len 10 is long enough)
    advanceSteps(g, 1);
    expect(g.snakes[0].alive).toBe(false);
    expect(g.snakes[0].kills).toBe(0);
  });

  it('head-on collision kills both, no kill credit', () => {
    const g = setup();
    put(g, 0, 10, 20, 1, 4);
    put(g, 1, 12, 20, 3, 4);
    advanceSteps(g, 1); // both move into (11,20)
    expect(g.snakes[0].alive).toBe(false);
    expect(g.snakes[1].alive).toBe(false);
    expect(g.snakes[0].kills + g.snakes[1].kills).toBe(0);
  });

  it('moving into the cell your own tail just left is legal; growing closes the gap', () => {
    const g = setup();
    put(g, 0, 10, 10, 1, 4);
    put(g, 1, 40, 40, 1, 4);
    g.turn('p0', 2); advanceSteps(g, 1);
    g.turn('p0', 3); advanceSteps(g, 1);
    g.turn('p0', 0); advanceSteps(g, 1); // tail leaves (10,10) as the head arrives there
    expect(g.snakes[0].alive).toBe(true);
  });

  it('pickups grow the snake and score; dead snakes drop pickups; ghosts pass through', () => {
    const g = setup();
    put(g, 0, 10, 10, 1, 4);
    put(g, 1, 40, 40, 2, 4);
    g.pickups = [11 + 10 * g.size];
    advanceSteps(g, 1);
    const s = g.snakes[0];
    expect(s.pickups).toBe(1);
    expect(s.len).toBe(START_LEN + GROW);
    advanceSteps(g, GROW + 1);
    expect(s.cells.length).toBe(START_LEN + GROW);
    // ghost: put p1 in front of p0's body - no collision, and it leaves no occupancy
    put(g, 1, 14, 9, 2, 4, 5);
    const before = g.occ.filter((o) => o === 1).length;
    expect(before).toBe(0);
    advanceSteps(g, 2);
    expect(g.snakes[1].alive).toBe(true);
    // death drops pickups
    put(g, 0, g.size - 1, 20, 1, 12);
    const n = g.pickups.length;
    advanceSteps(g, 1);
    expect(g.snakes[0].alive).toBe(false);
    expect(g.pickups.length).toBeGreaterThan(n);
  });

  it('is deterministic for a seed with bots, and score never negative', () => {
    const run = () => {
      const g = new SchleimGame(ids(6), 30, 2, 99);
      while (!g.over) { for (const id of g.ids) { const i = g.bot(id, 2); if (i) g.turn(id, i.d); } g.update(STEP); }
      return JSON.stringify(g.scores()) + JSON.stringify(g.snapshot());
    };
    expect(run()).toBe(run());
    const g = new SchleimGame(ids(4), 5, 2, 1);
    g.snakes[0].deaths = 50;
    expect(g.score(g.snakes[0])).toBe(0);
  });

  it('occupancy stays consistent with bodies for 12 bots over a whole round', () => {
    const g = new SchleimGame(ids(12), 60, 3, 4);
    while (!g.over) {
      for (const id of g.ids) { const i = g.bot(id, 3); if (i) g.turn(id, i.d); }
      g.update(STEP);
      if (g.stepCount % 50 === 0) {
        const owned = new Map<number, number>();
        g.occ.forEach((o) => { if (o >= 0) owned.set(o, (owned.get(o) ?? 0) + 1); });
        g.snakes.forEach((s, i) => { expect(owned.get(i) ?? 0).toBeLessThanOrEqual(s.cells.length); if (!s.alive) expect(owned.get(i) ?? 0).toBe(0); });
      }
    }
  });
});

describe('schleimspur snapshots', () => {
  function simulate(n: number, hz: number, dropEvery: number, secs = 40) {
    const g = new SchleimGame(ids(n), secs, 2, 11);
    const trails = ids(n).map(() => newTrail());
    const seen: { max: number; sum: number; keyMax: number; count: number } = { max: 0, sum: 0, keyMax: 0, count: 0 };
    let tickN = 0, mismatch = 0, checks = 0;
    const every = Math.round(30 / hz);
    for (let tick = 0; !g.over; tick++) {
      for (const id of g.ids) { const i = g.bot(id, 3); if (i) g.turn(id, i.d); }
      g.update(STEP);
      if (tick % every) continue;
      const snap = g.snapshot();
      const bytes = JSON.stringify(snap).length;
      seen.max = Math.max(seen.max, bytes); seen.sum += bytes; seen.count++;
      if (snap.k) seen.keyMax = Math.max(seen.keyMax, bytes);
      if (dropEvery && ++tickN % dropEvery === 0 && !snap.k) continue; // unreliable channel: lose some packets
      snap.s.forEach((a, i) => { if (a[0] & 4) applyTrail(trails[i], a, !!snap.k); });
      // a keyframe fully repairs everything
      if (snap.k || !dropEvery) {
        snap.s.forEach((a, i) => {
          if (!(a[0] & 4)) return;
          const mine = reconstructBody(trails[i], a[2], a[3], a[4], g.size);
          const host = g.snakes[i].cells;
          checks++;
          if (mine.join() !== host.join()) mismatch++;
        });
      }
    }
    return { ...seen, mismatch, checks, avg: seen.sum / seen.count };
  }

  it('lossless: delta snapshots rebuild every body exactly, keyframes too', () => {
    const r = simulate(12, 10, 0);
    expect(r.checks).toBeGreaterThan(100);
    expect(r.mismatch).toBe(0);
  });

  it('lossy: with every 3rd packet dropped, bodies are exact again on every keyframe', () => {
    const r = simulate(12, 10, 3);
    expect(r.mismatch).toBe(0);
  });

  it('lossy at 5 Hz still recovers (redundancy window covers dropped packets)', () => {
    expect(simulate(8, 5, 2).mismatch).toBe(0);
  });

  it('snapshot size for 12 players is small', () => {
    const r = simulate(12, 10, 0, 60);
    console.log(`[schleimspur] 12 players: avg ${Math.round(r.avg)} B, max ${r.max} B, largest keyframe ${r.keyMax} B`);
    expect(r.avg).toBeLessThan(1000);
    expect(r.max).toBeLessThan(2400);
  });

  it('duplicate / old snapshots are harmless', () => {
    const g = new SchleimGame(ids(2), 30, 2, 1);
    const t = newTrail();
    const gather = () => { for (let i = 0; i < 40; i++) { g.update(STEP); } return g.snapshot(); };
    const a = gather().s[0]; const a2 = gather().s[0];
    applyTrail(t, a, true); applyTrail(t, a2, false);
    const snapshotOfVerts = [...t.verts];
    applyTrail(t, a, false); applyTrail(t, a2, false);
    expect(t.verts).toEqual(snapshotOfVerts);
  });
});

describe('schleimspur host + bots + result', () => {
  it('module meta', () => {
    expect(schleimspur.meta.id).toBe('schleimspur');
    expect(schleimspur.meta.netMode).toBe('shared');
    expect(schleimspur.meta.maxPlayers).toBe(12);
  });

  it('bots on all difficulties stay alive reasonably and quality rises with difficulty', () => {
    const avgDeaths: number[] = [];
    for (const d of [1, 2, 3] as const) {
      let deaths = 0, runs = 0;
      for (let seed = 1; seed <= 5; seed++) {
        const g = new SchleimGame(ids(6), 40, 2, seed * 13);
        while (!g.over) { for (const id of g.ids) { const i = g.bot(id, d); if (i) g.turn(id, i.d); } g.update(STEP); }
        deaths += g.snakes.reduce((a, s) => a + s.deaths, 0); runs++;
        expect(Object.values(g.scores()).every((v) => v >= 0)).toBe(true);
      }
      avgDeaths.push(deaths / runs);
    }
    console.log('[schleimspur] avg deaths per 6-snake 40 s round by difficulty', avgDeaths.map((x) => x.toFixed(1)).join(' / '));
    expect(avgDeaths[0]).toBeGreaterThan(avgDeaths[2]);
  });

  it('full host round: start gating, isOver, result shape, ties share a place', () => {
    const host = new SchleimHost();
    host.init(mkCtx(4, 8));
    host.update(1);
    expect(host.game.elapsed).toBe(0); // not started
    host.start();
    while (!host.isOver()) { for (const p of mkPlayers(4)) { const m = host.botInput(p.id, 2); if (m) host.input(p.id, m); } host.update(STEP); }
    const r = host.result();
    expect(r.placements).toHaveLength(4);
    expect(r.placements[0].place).toBe(1);
    expect(r.highlights.length).toBeGreaterThan(0);
    expect(r.highlights.every((h) => typeof h.title === 'string' && h.playerId.startsWith('p'))).toBe(true);
    expect(r.highlights.map((h) => h.title)).toEqual(expect.arrayContaining(['Längste Spur', 'Überlebenskünstler']));
    expect(rankByScore({ a: 3, b: 3, c: 1 }).map((x) => x.place)).toEqual([1, 1, 3]);
  });

  it('ignores input after the end', () => {
    const g = new SchleimGame(ids(2), 1, 2, 1);
    g.update(1.1);
    expect(g.turn('p0', (g.snakes[0].dir + 1) & 3)).toBe(false);
  });
});
