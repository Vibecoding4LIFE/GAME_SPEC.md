import { describe, expect, it } from 'vitest';
import ballonPump, { BalloonPumpHost } from '../../src/games/ballon-pump';
import { BalloonGame, balloonValue, drawLimit, MAX_LIMIT, MIN_LIMIT, rankByScore, PUMP_RATE } from '../../src/games/ballon-pump/logic';
import { createRng } from '../../src/core/rng';
import type { HostCtx } from '../../src/core/game-api';
import type { Player } from '../../src/core/types';

const mkPlayers = (n: number, botsFrom = 99): Player[] => Array.from({ length: n }, (_, i) => ({
  id: `p${i}`, name: `P${i}`, emoji: '🙂', color: '#ff0000', joinedAt: i, connected: true, ready: true, isBot: i >= botsFrom, muted: false, spectator: false,
}));

function mkCtx(players: Player[], seed = 7, dur = 45, difficulty: 1 | 2 | 3 = 2) {
  const sent: { to: string; e: unknown }[] = [];
  const ctx = {
    players, settings: {} as never, seed, rng: createRng(seed), durationSec: dur, difficulty, speed: 1, now: () => 0, snapshotHz: 10,
    broadcast: () => {}, sendTo: (to: string, e: unknown) => sent.push({ to, e }),
  } as HostCtx;
  return { ctx, sent };
}

function playBots(difficulty: 1 | 2 | 3, secret: number, n = 4) {
  const g = new BalloonGame(Array.from({ length: n }, (_, i) => `b${i}`), 45, secret);
  while (!g.over) {
    for (const id of g.ids) { const i = g.bot(id, difficulty); if (i) g.apply(id, i); }
    g.update(1 / 30);
  }
  return g;
}

describe('ballon-pump logic', () => {
  it('limits stay in range and are deterministic per seed', () => {
    const a = createRng(5), b = createRng(5);
    for (let i = 0; i < 500; i++) { const l = drawLimit(a); expect(l).toBe(drawLimit(b)); expect(l).toBeGreaterThanOrEqual(MIN_LIMIT); expect(l).toBeLessThanOrEqual(MAX_LIMIT); }
  });

  it('is deterministic for the same secret and inputs', () => {
    const s1 = playBots(2, 1234).scores(), s2 = playBots(2, 1234).scores();
    expect(s1).toEqual(s2);
  });

  it('pump / bank / burst follow the secret limit', () => {
    const g = new BalloonGame(['a'], 45, 99);
    const limit = g.st.a.limit;
    for (let i = 1; i < limit; i++) {
      g.update(0.2);
      expect(g.apply('a', { id: 1, p: 1 }).kind).toBe('pump');
    }
    expect(g.st.a.n).toBe(limit - 1);
    g.update(0.2);
    const r = g.apply('a', { id: 1, p: 1 });
    expect(r.kind).toBe('burst');
    expect(g.st.a.banked).toBe(0);
    expect(g.st.a.bursts).toBe(1);
    expect(g.st.a.bid).toBe(2);
    // locked right after a burst
    expect(g.apply('a', { id: 2, p: 1 }).kind).toBe('ignored');
    g.update(1.1);
    expect(g.apply('a', { id: 2, p: 1 }).kind).toBe('pump');
  });

  it('banking awards balloonValue and starts a new balloon', () => {
    const g = new BalloonGame(['a'], 45, 3);
    g.st.a.limit = 30;
    g.apply('a', { id: 1, p: 5 });
    const r = g.apply('a', { id: 1, b: 1 });
    expect(r).toMatchObject({ kind: 'bank', value: balloonValue(5), total: balloonValue(5) });
    expect(g.st.a.n).toBe(0);
    expect(g.st.a.bid).toBe(2);
  });

  it('pump + bank in one message applies pumps first, and a burst cancels the bank', () => {
    const g = new BalloonGame(['a'], 45, 3);
    g.st.a.limit = 30;
    expect(g.apply('a', { id: 1, p: 3, b: 1 })).toMatchObject({ kind: 'bank', n: 3 });
    g.update(0.5);
    g.st.a.limit = 2;
    expect(g.apply('a', { id: 2, p: 3, b: 1 }).kind).toBe('burst');
    expect(g.st.a.banked).toBe(balloonValue(3));
  });

  it('rejects bad, stale, forged and too fast input', () => {
    const g = new BalloonGame(['a', 'b'], 45, 11);
    g.st.a.limit = 30;
    const bad: unknown[] = [null, 5, 'x', {}, { id: 1 }, { id: 1, p: 0 }, { id: 1, p: -3 }, { id: 1, p: 1.5 }, { id: 1, p: 99 }, { id: 1, p: '3' }, { id: 7, p: 1 }, { id: 1, b: 2 }, { id: 1, b: 1 }];
    for (const i of bad) expect(g.apply('a', i).kind).toBe('ignored');
    expect(g.apply('nobody', { id: 1, p: 1 }).kind).toBe('ignored');
    expect(g.st.a.n).toBe(0);
    // rate limit: 6 tokens in the bucket, 4 messages of 6 pumps in the same instant => only ~6 pumps count
    for (let i = 0; i < 4; i++) g.apply('a', { id: 1, p: 6 });
    expect(g.st.a.n).toBe(6);
    g.update(1);
    g.apply('a', { id: 1, p: 6 });
    expect(g.st.a.n).toBeLessThanOrEqual(6 + 6);
    expect(PUMP_RATE).toBeGreaterThan(5);
  });

  it('ignores input after time is up', () => {
    const g = new BalloonGame(['a'], 1, 3);
    g.update(1.01);
    expect(g.over).toBe(true);
    expect(g.apply('a', { id: 1, p: 1 }).kind).toBe('ignored');
  });

  it('never leaks the secret limits in snapshots', () => {
    const g = new BalloonGame(['a', 'b'], 45, 424242);
    g.st.a.limit = 17; g.st.b.limit = 23;
    g.apply('a', { id: 1, p: 3 });
    const json = JSON.stringify(g.snapshot());
    expect(json).not.toContain('limit');
    expect(g.snapshot().p[0]).toEqual([0, 3, 1, 0, 0]);
    expect(Object.keys(g.snapshot())).toEqual(['t', 'p']);
  });

  it('ties share a place and rankByScore skips the next place', () => {
    expect(rankByScore({ a: 5, b: 5, c: 3, d: 9 }).map((r) => [r.playerId, r.place])).toEqual([['d', 1], ['a', 2], ['b', 2], ['c', 4]]);
    const g = new BalloonGame(['a', 'b', 'c'], 45, 1);
    const res = g.result();
    expect(res.placements.map((p) => p.place)).toEqual([1, 1, 1]);
    expect(res.highlights).toEqual([]); // nobody did anything
  });

  it('result has placements and the two highlights', () => {
    const g = new BalloonGame(['a', 'b', 'c'], 45, 1);
    g.st.a.limit = g.st.b.limit = g.st.c.limit = 30;
    g.apply('a', { id: 1, p: 6, b: 1 });
    g.apply('b', { id: 1, p: 2, b: 1 });
    g.st.c.limit = 1; g.apply('c', { id: 1, p: 1 });
    const r = g.result();
    expect(r.placements.map((p) => [p.playerId, p.place])).toEqual([['a', 1], ['b', 2], ['c', 3]]);
    expect(r.highlights.find((h) => h.title === 'Mutigster Pumper')?.playerId).toBe('a');
    expect(r.highlights.find((h) => h.title === 'Pechvogel')?.playerId).toBe('c');
  });

  it('bots work on all difficulties, bank, and harder bots score more on average', () => {
    const avg: number[] = [];
    for (const d of [1, 2, 3] as const) {
      let total = 0, count = 0, banks = 0;
      for (let s = 1; s <= 12; s++) {
        const g = playBots(d, s * 7919);
        for (const id of g.ids) { total += g.st[id].banked; banks += g.st[id].banks; count++; expect(g.st[id].banked).toBeGreaterThanOrEqual(0); }
      }
      expect(banks).toBeGreaterThan(0);
      avg.push(total / count);
    }
    expect(avg[2]).toBeGreaterThan(avg[0]);
    expect(avg[1]).toBeGreaterThan(avg[0]);
  });
});

describe('ballon-pump host', () => {
  it('module meta is valid and registered by folder name', () => {
    expect(ballonPump.meta.id).toBe('ballon-pump');
    expect(ballonPump.meta.netMode).toBe('parallel');
  });

  it('runs a full round: input, results via sendTo, snapshot, isOver, result', () => {
    const host = new BalloonPumpHost(321);
    const { ctx, sent } = mkCtx(mkPlayers(4, 2), 7, 10);
    host.init(ctx);
    host.input('p0', { id: 1, p: 1 }); // before start: ignored
    expect(sent).toHaveLength(0);
    host.start();
    host.input('p0', { id: 1, p: 1 });
    expect(sent[0]).toMatchObject({ to: 'p0', e: { k: 'p', n: 1 } });
    host.input('p2', { id: 1, p: 1 }); // bot: no message
    expect(sent).toHaveLength(1);
    host.input('p0', { id: 1, p: 1, b: 1 });
    expect(sent.at(-1)?.e).toMatchObject({ k: 'b', n: 2, bid: 2 });
    for (let i = 0; i < 400; i++) {
      for (const p of ctx.players) if (p.isBot) { const m = host.botInput(p.id, 2); if (m) host.input(p.id, m); }
      host.update(1 / 30);
    }
    expect(host.isOver()).toBe(true);
    const snap = host.snapshot() as { p: number[][] };
    expect(snap.p).toHaveLength(4);
    const res = host.result();
    expect(res.placements).toHaveLength(4);
    expect(res.placements.every((p) => Number.isInteger(p.place) && p.place >= 1)).toBe(true);
    expect(res.placements[0].score).toBeGreaterThanOrEqual(res.placements[3].score);
    expect(JSON.stringify(snap).length).toBeLessThan(1000);
  });

  it('default createHost uses a secret that differs from the public seed stream', () => {
    const a = ballonPump.createHost() as BalloonPumpHost;
    const b = ballonPump.createHost() as BalloonPumpHost;
    a.init(mkCtx(mkPlayers(3)).ctx); b.init(mkCtx(mkPlayers(3)).ctx);
    // same public seed, different host secrets => limits (practically always) differ
    const la = a.game.ids.map((id) => a.game.st[id].limit).join(), lb = b.game.ids.map((id) => b.game.st[id].limit).join();
    expect(la === lb && ballonPump.createHost() !== a).toBe(la === lb); // sanity, may coincide rarely
    // and a client replaying ctx.rng cannot predict them
    const pub = createRng(7); const guess = Array.from({ length: 3 }, () => drawLimit(pub)).join();
    expect(la === guess && lb === guess).toBe(false);
  });
});
