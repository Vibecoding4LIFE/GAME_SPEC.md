import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addToTotals } from '../../src/core/scoring';
import { JoinDeniedError } from '../../src/net/room';
import { Lab, drive, phaseOf, realTick, run, useLabTimers } from './lab';

const FAST = { gameIds: ['debug-tap'], rounds: 2, skipIntros: true, practice: false };

beforeEach(useLabTimers);
afterEach(() => vi.useRealTimers());

describe('room basics', () => {
  it('creates, joins, readies and starts a match with 3 devices', async () => {
    const lab = new Lab();
    const host = await lab.host('host', FAST);
    expect(host.isHost()).toBe(true);
    expect(host.code).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);

    const p1 = await lab.join(host.code, 'p1');
    await run(10);
    const p2 = await lab.join(host.code, 'p2');
    await run(300);
    for (const s of [host, p1, p2]) expect(s.state?.players.map((p) => p.name)).toEqual(['host', 'p1', 'p2']);
    expect(p1.isHost()).toBe(false);
    expect(p1.state?.hostId).toBe(host.me);

    // start is blocked until everybody is ready, unless forced
    host.host({ a: 'start' });
    await run(300);
    expect(phaseOf(host)).toBe('lobby');
    p1.setReady(true);
    p2.setReady(true);
    await run(300);
    expect(p1.state?.players.find((p) => p.id === p1.me)?.ready).toBe(true);
    p1.host({ a: 'start' }); // ignored: not the host
    await run(300);
    expect(phaseOf(host)).toBe('lobby');
    host.host({ a: 'start' });
    await run(300);
    for (const s of [host, p1, p2]) expect(s.state?.phase).toBe('countdown');
    await run(3000);
    for (const s of [host, p1, p2]) expect(s.state?.phase).toBe('playing');
    expect(host.state?.playlist).toEqual(['debug-tap', 'debug-tap']);
  });

  it('clients share one clock and ignore stale state versions', async () => {
    const lab = new Lab();
    const host = await lab.host('host', FAST);
    const p1 = await lab.join(host.code, 'p1');
    await run(2000);
    expect(Math.abs(p1.now() - host.now())).toBeLessThanOrEqual(5);
    const v = p1.state!.version;
    host.host({ a: 'mute', id: p1.me, muted: true });
    await run(400);
    expect(p1.state!.version).toBeGreaterThan(v);
  });

  it('plays a full 2-round match with one bot and ends in final with consistent totals', async () => {
    const lab = new Lab();
    const host = await lab.host('host', { ...FAST, fillWithBots: 1 });
    const p1 = await lab.join(host.code, 'p1');
    await run(10);
    const p2 = await lab.join(host.code, 'p2');
    p1.setReady(true);
    p2.setReady(true);
    await run(300);
    expect(host.state?.players.filter((p) => p.isBot)).toHaveLength(1);

    const snaps: unknown[] = [];
    p1.on('snapshot', (g) => snaps.push(g));
    // everybody taps every 100 ms while a game is on (p1 taps more often)
    const tapper = setInterval(() => {
      if (phaseOf(host) === 'playing') {
        host.sendGameInput({ tap: true });
        p1.sendGameInput({ tap: true });
        p1.sendGameInput({ tap: true });
        p2.sendGameInput({ tap: true });
      }
    }, 100);

    host.host({ a: 'start' });
    await run(3000 + 11_000); // countdown + game 1
    expect(phaseOf(p2)).toBe('results');
    expect(host.state?.history).toHaveLength(1);
    await run(8000 + 4000 + 11_500); // results, transition, game 2
    expect(phaseOf(p2)).toBe('results');
    await run(8000 + 500);
    clearInterval(tapper);
    for (const s of [host, p1, p2]) expect(s.state?.phase).toBe('final');

    const st = host.state!;
    expect(st.history).toHaveLength(2);
    let totals: Record<string, number> = {};
    for (const r of st.history) {
      expect(r.ranking.placements).toHaveLength(4); // 3 humans + bot
      totals = addToTotals(totals, r.ranking);
    }
    expect(st.totals).toEqual(totals);
    expect(p1.state?.totals).toEqual(totals);
    expect(p1.state?.history).toEqual(st.history);
    // final round counts double: the winner of round 2 got at least 20
    const win2 = st.history[1].ranking.placements.find((p) => p.place === 1)!;
    expect(win2.points).toBeGreaterThanOrEqual(20);
    // humans tapped 10 s * ~10/s; p1 doubled it and must have won game 1
    expect(st.history[0].ranking.placements.find((p) => p.place === 1)?.playerId).toBe(p1.me);
    expect(snaps.length).toBeGreaterThan(10);

    // again / toLobby
    host.host({ a: 'again', newSelection: false });
    await run(300);
    expect(phaseOf(p1)).toBe('countdown');
    expect(p1.state?.totals[p1.me]).toBe(0);
    expect(p1.state?.history).toHaveLength(0);
    host.host({ a: 'toLobby' });
    await run(300);
    expect(phaseOf(p2)).toBe('lobby');
    expect(p2.state?.players.find((p) => p.id === p2.me)?.ready).toBe(false);
  });

  it('runs intro (skippable), practice only the first time, and debugStartGame', async () => {
    const lab = new Lab();
    const host = await lab.host('host', { gameIds: ['debug-tap'], rounds: 2 });
    const p1 = await lab.join(host.code, 'p1');
    p1.setReady(true);
    await run(300);
    host.host({ a: 'start' });
    await run(3100);
    expect(phaseOf(p1)).toBe('intro');
    host.skipIntro();
    await run(300);
    expect(phaseOf(p1)).toBe('intro'); // p1 has not skipped yet
    p1.skipIntro();
    await run(300);
    expect(phaseOf(p1)).toBe('practice');
    await run(10_500);
    expect(phaseOf(p1)).toBe('playing');
    expect(host.state?.history).toHaveLength(0); // practice is not scored

    host.host({ a: 'toLobby' });
    await run(200);
    host.host({ a: 'debugStartGame', gameId: 'debug-tap' });
    await run(300);
    expect(phaseOf(p1)).toBe('playing');
    expect(host.state?.playlist).toEqual(['debug-tap']);
  });
});

describe('admission rules', () => {
  it('rejects a wrong password and never broadcasts the password', async () => {
    const lab = new Lab();
    const host = await lab.host('host', { password: 'geheim' });
    await expect(lab.join(host.code, 'bad', 'falsch')).rejects.toMatchObject({ reason: 'password' });
    await expect(lab.join(host.code, 'none')).rejects.toBeInstanceOf(JoinDeniedError);
    const ok = await lab.join(host.code, 'good', 'geheim');
    expect(ok.state?.players.map((p) => p.name)).toContain('good');
    expect(ok.state?.settings.password).toBe('');
    expect(host.state?.settings.password).toBe('');
  });

  it('enforces maxPlayers', async () => {
    const lab = new Lab();
    const host = await lab.host('host', { maxPlayers: 2 });
    await lab.join(host.code, 'p1');
    await expect(lab.join(host.code, 'p2')).rejects.toMatchObject({ reason: 'full' });
  });

  it('kicks a player for good (by id)', async () => {
    const lab = new Lab();
    const host = await lab.host('host');
    const p1 = await lab.join(host.code, 'p1');
    const denied: string[] = [];
    p1.on('denied', (r) => denied.push(r));
    host.host({ a: 'kick', id: p1.me });
    await run(300);
    expect(denied).toEqual(['kicked']);
    expect(p1.status).toBe('closed');
    expect(host.state?.players.map((p) => p.name)).toEqual(['host']);
    await expect(lab.join(host.code, 'p1')).rejects.toMatchObject({ reason: 'kicked' });
  });

  it('unknown room codes fail fast', async () => {
    const lab = new Lab();
    await expect(drive(lab.factory('x').join('ABCDEF', { name: 'x', emoji: '😎', color: '#fff' }))).rejects.toThrow('room-not-found');
  });

  it('late joiners become spectators (or are denied) and play from the next round', async () => {
    const lab = new Lab();
    const host = await lab.host('host', { ...FAST, rounds: 2 });
    const p1 = await lab.join(host.code, 'p1');
    p1.setReady(true);
    await run(300);
    host.host({ a: 'start' });
    await run(3500);
    const late = await lab.join(host.code, 'late');
    expect(late.state?.players.find((p) => p.id === late.me)?.spectator).toBe(true);
    await run(10_000 + 8000 + 4000 + 200); // game 1, results, transition -> game 2 begins
    expect(phaseOf(late)).toBe('playing');
    expect(late.state?.players.find((p) => p.id === late.me)?.spectator).toBe(false);

    host.host({ a: 'toLobby' });
    await run(200);
    host.host({ a: 'settings', patch: { allowSpectators: false } });
    p1.setReady(true);
    late.setReady(true);
    await run(300);
    host.host({ a: 'start' });
    await run(3500);
    await expect(lab.join(host.code, 'late2')).rejects.toMatchObject({ reason: 'started' });
  });

  it('rate-limits reactions and drops muted players', async () => {
    const lab = new Lab();
    const host = await lab.host('host');
    const p1 = await lab.join(host.code, 'p1');
    const got: string[] = [];
    host.on('react', (_from, e) => got.push(e));
    p1.react('😂');
    p1.react('🔥');
    await run(300);
    expect(got).toEqual(['😂']);
    await run(1500);
    p1.react('🔥');
    await run(300);
    expect(got).toEqual(['😂', '🔥']);
    host.host({ a: 'mute', id: p1.me, muted: true });
    await run(2000);
    p1.react('👍');
    await run(300);
    expect(got).toHaveLength(2);
  });
});

describe('resilience', () => {
  it('rejoining with the same storage keeps id and points', async () => {
    const lab = new Lab();
    const host = await lab.host('host', FAST);
    const p1 = await lab.join(host.code, 'p1');
    p1.setReady(true);
    await run(300);
    host.host({ a: 'start' });
    await run(3000 + 11_000);
    const before = host.state!.totals[p1.me];
    expect(before).toBeGreaterThan(0);

    const oldId = p1.me;
    await p1.leave();
    await run(300);
    expect(host.state?.players.find((p) => p.id === oldId)?.connected).toBe(false);
    const again = await lab.join(host.code, 'p1'); // same device storage
    expect(again.me).toBe(oldId);
    expect(again.state?.players.filter((p) => p.id === oldId)).toHaveLength(1);
    expect(again.state?.totals[oldId]).toBe(before);
    expect(host.state?.players.find((p) => p.id === oldId)?.connected).toBe(true);
  });

  it('elects the earliest joiner when the host drops in the lobby, and the old host can come back', async () => {
    const lab = new Lab();
    const host = await lab.host('host');
    await run(10);
    const p1 = await lab.join(host.code, 'p1');
    await run(10);
    const p2 = await lab.join(host.code, 'p2');
    await run(300);

    lab.bus.drop(host.me);
    await run(3500);
    expect(p1.isHost()).toBe(true);
    expect(p2.isHost()).toBe(false);
    expect(p2.state?.hostId).toBe(p1.me);
    expect(p2.state?.players.find((p) => p.id === host.me)?.connected).toBe(false);
    expect(host.isHost()).toBe(false); // an isolated host stops acting as host

    p2.setReady(true); // goes to the new host
    await run(300);
    expect(p1.state?.players.find((p) => p.id === p2.me)?.ready).toBe(true);

    lab.bus.restore(host.me);
    await run(3000);
    expect(host.state?.hostId).toBe(p1.me);
    expect(host.status).toBe('connected');
    expect(p1.state?.players.find((p) => p.id === host.me)?.connected).toBe(true);
    expect(p1.state?.players).toHaveLength(3);
  });

  it('migrates mid-game: bots stay, the round restarts without scoring, and the match still ends', async () => {
    const lab = new Lab();
    const host = await lab.host('host', { ...FAST, fillWithBots: 1, rounds: 1 });
    await run(10);
    const p1 = await lab.join(host.code, 'p1');
    await run(10);
    const p2 = await lab.join(host.code, 'p2');
    p1.setReady(true);
    p2.setReady(true);
    await run(300);
    host.host({ a: 'start' });
    await run(3000 + 4000);
    expect(phaseOf(p2)).toBe('playing');
    const seed = p2.state!.seed;

    lab.bus.drop(host.me);
    await run(2600);
    expect(p1.isHost()).toBe(true);
    expect(phaseOf(p2)).toBe('transition');
    expect(p2.state?.players.filter((p) => p.isBot)).toHaveLength(1);
    expect(p2.state?.history).toHaveLength(0);

    await run(4000 + 500);
    expect(phaseOf(p2)).toBe('playing');
    expect(p2.state?.seed).not.toBe(seed);
    await run(10_500);
    expect(phaseOf(p2)).toBe('results');
    expect(p2.state?.history).toHaveLength(1);
    expect(p2.state?.history[0].ranking.placements).toHaveLength(3); // p1, p2 and the bot; the dropped host is out
    await run(8000 + 500);
    expect(phaseOf(p1)).toBe('final');
    expect(phaseOf(p2)).toBe('final');
  });

  it('delays host messages by the simulated latency (debugPing)', async () => {
    const lab = new Lab();
    const host = await lab.host('host', FAST);
    const p1 = await lab.join(host.code, 'p1');
    host.host({ a: 'debugPing', ms: 400 });
    host.host({ a: 'mute', id: p1.me, muted: true });
    await run(300);
    expect(p1.state?.players.find((p) => p.id === p1.me)?.muted).toBe(false);
    await run(400);
    expect(p1.state?.players.find((p) => p.id === p1.me)?.muted).toBe(true);
  });
});

describe('host migration keeps security state', () => {
  it('a new host still denies kicked players', async () => {
    const lab = new Lab();
    const host = await lab.host('host');
    await run(10);
    const p1 = await lab.join(host.code, 'p1');
    await run(10);
    const p2 = await lab.join(host.code, 'p2');
    await run(300);
    host.host({ a: 'kick', id: p2.me });
    await run(300);
    expect(host.state?.kicked).toEqual([p2.me]);
    expect(p1.state?.kicked).toEqual([p2.me]); // travels with the RoomState

    lab.bus.drop(host.me);
    await run(3500);
    expect(p1.isHost()).toBe(true);
    await expect(lab.join(host.code, 'p2')).rejects.toMatchObject({ reason: 'kicked' }); // same device storage = same id
  });

  it('a new host keeps enforcing the password; the hash is only ever sent point-to-point', async () => {
    const lab = new Lab();
    const host = await lab.host('host', { password: 'geheim' });
    await run(10);
    const p1 = await lab.join(host.code, 'p1', 'geheim');
    await run(10);
    await lab.join(host.code, 'p2', 'geheim');
    await run(300);

    const pws = lab.sent.filter((e) => e.m.t === 'pw');
    expect(pws.length).toBeGreaterThanOrEqual(2);
    expect(pws.every((e) => e.to !== '*' && e.from === host.me)).toBe(true);
    expect(JSON.stringify(lab.sent.filter((e) => e.m.t === 'state'))).not.toContain('geheim');

    lab.bus.drop(host.me);
    await run(3500);
    expect(p1.isHost()).toBe(true);
    await expect(lab.join(p1.code, 'bad', 'falsch')).rejects.toMatchObject({ reason: 'password' });
    await expect(lab.join(p1.code, 'none')).rejects.toMatchObject({ reason: 'password' });
    const ok = await lab.join(p1.code, 'good', 'geheim');
    expect(ok.state?.players.map((p) => p.name)).toContain('good');
  });

  it('re-sends the hash when the host changes the password, and a removed password stays removed', async () => {
    const lab = new Lab();
    const host = await lab.host('host', { password: 'eins' });
    await run(10);
    const p1 = await lab.join(host.code, 'p1', 'eins');
    await run(10);
    await lab.join(host.code, 'p2', 'eins');
    await run(300);
    const sentPw = () => lab.sent.filter((e) => e.m.t === 'pw').length;
    const before = sentPw();
    host.updateSettings({ password: 'zwei' });
    for (let i = 0; i < 200 && sentPw() === before; i++) (await realTick(2), await run(20)); // async SHA-256, then re-send
    expect(sentPw()).toBeGreaterThan(before);
    await run(300);
    lab.bus.drop(host.me);
    await run(3500);
    expect(p1.isHost()).toBe(true);
    await expect(lab.join(p1.code, 'old', 'eins')).rejects.toMatchObject({ reason: 'password' });
    await lab.join(p1.code, 'new', 'zwei');

    p1.updateSettings({ password: '' }); // the new host removes it again; '' needs no hashing but is still async
    await realTick(5);
    await run(300);
    await lab.join(p1.code, 'free');
  });
});

describe('split-brain', () => {
  it('two hosts in one room converge: the earliest joinedAt keeps hosting, everybody follows', async () => {
    const lab = new Lab();
    const host = await lab.host('host');
    await run(10);
    const p1 = await lab.join(host.code, 'p1');
    await run(10);
    const p2 = await lab.join(host.code, 'p2');
    await run(300);
    expect(p1.state?.hostId).toBe(host.me);

    // Force a second host (what a healed network partition would leave behind).
    (p1 as unknown as { takeOver(): void }).takeOver();
    expect(host.isHost() && p1.isHost()).toBe(true);
    await run(1500);

    expect(host.isHost()).toBe(true);
    expect(p1.isHost()).toBe(false); // later joinedAt stepped down
    expect(p2.isHost()).toBe(false);
    for (const s of [host, p1, p2]) expect(s.state?.hostId).toBe(host.me);
    expect(host.state?.players.map((p) => p.name).sort()).toEqual(['host', 'p1', 'p2']);
    expect(p1.state?.players.filter((p) => p.id === p1.me)).toHaveLength(1);

    // The loser is a normal client again: its messages reach the one host.
    p1.setReady(true);
    await run(300);
    expect(host.state?.players.find((p) => p.id === p1.me)?.ready).toBe(true);
    expect(p2.state?.players.find((p) => p.id === p1.me)?.ready).toBe(true);
  });
});

describe('hostOnlyStart', () => {
  it('lets any player start once all are ready, unless hostOnlyStart; force stays host-only', async () => {
    const lab = new Lab();
    const host = await lab.host('host', { ...FAST });
    const p1 = await lab.join(host.code, 'p1');
    const p2 = await lab.join(host.code, 'p2');
    await run(300);
    expect(host.state?.settings.hostOnlyStart).toBe(false);

    p1.requestStart(); // p2 is not ready yet
    await run(300);
    expect(phaseOf(host)).toBe('lobby');
    p1.host({ a: 'start', force: true }); // not the host: ignored
    await run(300);
    expect(phaseOf(host)).toBe('lobby');

    p1.setReady(true);
    p2.setReady(true);
    await run(300);
    p1.requestStart();
    await run(300);
    expect(phaseOf(host)).toBe('countdown');

    host.host({ a: 'toLobby' });
    host.updateSettings({ hostOnlyStart: true });
    p1.setReady(true);
    p2.setReady(true);
    await run(300);
    p1.requestStart();
    await run(300);
    expect(phaseOf(host)).toBe('lobby');
    host.requestStart(); // the host itself may
    await run(300);
    expect(phaseOf(p2)).toBe('countdown');
  });
});
