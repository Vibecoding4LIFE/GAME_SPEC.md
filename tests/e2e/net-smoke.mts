// Live smoke test against the REAL Supabase project (relay path only: Node has no WebRTC).
// host + 2 players: create, join, ready, play debug-tap, all reach results/final with consistent
// totals, then the host leaves and a new host is elected. Prints the event usage it caused.
// Run: node tests/e2e/run-smoke.mjs   (bundles this file with vite --ssr, then runs it)

import { HybridTransport } from '../../src/net/hybrid';
import { createSessionFactory } from '../../src/net/room';
import type { Session } from '../../src/net/session-api';
import { SupabaseRelay } from '../../src/net/supabase-relay';
import type { Transport } from '../../src/net/transport';

const t0 = Date.now();
const log = (msg: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s] ${msg}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

let sent = 0;
let received = 0;
const counted = (me: string): Transport => {
  const t = new HybridTransport(me, new SupabaseRelay(me), { rtc: false });
  const send = t.send.bind(t);
  t.send = (env) => ((sent += 1), send(env));
  const onMessage = t.onMessage.bind(t);
  t.onMessage = (cb) => onMessage((env) => ((received += 1), cb(env)));
  return t;
};

function memStorage(): Storage {
  const m = new Map<string, string>();
  return { get length() { return m.size; }, clear: () => m.clear(), getItem: (k) => m.get(k) ?? null, key: (i) => [...m.keys()][i] ?? null, removeItem: (k) => void m.delete(k), setItem: (k, v) => void m.set(k, String(v)) };
}
const factory = () => createSessionFactory({ transport: counted, storage: memStorage() });
const profile = (name: string) => ({ name, emoji: '😎', color: '#ff3d7f' });

async function waitFor(what: string, cond: () => boolean, ms = 15_000): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > ms) throw new Error(`timeout waiting for: ${what} (players seen: ${all.map((x) => `${x.state?.players.length ?? '-'}/${x.state?.phase ?? '-'}/${x.status}`).join(' ')})`);
    await sleep(100);
  }
  log(`ok: ${what}`);
}
function check(what: string, ok: boolean): void {
  if (!ok) throw new Error(`check failed: ${what}`);
  log(`check: ${what}`);
}

const all: Session[] = [];
async function main(): Promise<void> {
  const host = await factory().create(profile('Host'), { gameIds: ['debug-tap'], rounds: 1, skipIntros: true, practice: false, duration: 5 });
  all.push(host);
  log(`room ${host.code} created`);
  const p1 = await factory().join(host.code, profile('P1'));
  all.push(p1);
  await sleep(50);
  const p2 = await factory().join(host.code, profile('P2'));
  all.push(p2);
  await waitFor('3 players visible everywhere', () => all.every((s) => s.state?.players.length === 3));

  p1.setReady(true);
  p2.setReady(true);
  await waitFor('all ready', () => host.state?.players.every((p) => p.ready) === true);
  host.host({ a: 'start' });
  await waitFor('playing', () => all.every((s) => s.state?.phase === 'playing'), 10_000);
  let snaps = 0;
  p1.on('snapshot', () => snaps++);
  const taps = setInterval(() => {
    host.sendGameInput({ tap: true });
    p1.sendGameInput({ tap: true });
    p2.sendGameInput({ tap: true });
  }, 250);
  await waitFor('results', () => all.every((s) => s.state?.phase === 'results'), 15_000);
  clearInterval(taps);
  const totals = JSON.stringify(host.state!.totals);
  check('totals identical on all devices', all.every((s) => JSON.stringify(s.state!.totals) === totals));
  check('every player scored in history', host.state!.history[0].ranking.placements.length === 3);
  check(`snapshots reached p1 over the relay (${snaps})`, snaps > 0);
  await waitFor('final', () => all.every((s) => s.state?.phase === 'final'), 12_000);

  log('host leaves ...');
  await host.leave();
  await waitFor('p1 elected host', () => p1.isHost() && p2.state?.hostId === p1.me, 15_000);
  p1.host({ a: 'toLobby' });
  await waitFor('new host runs the room (p2 sees lobby)', () => p2.state?.phase === 'lobby');
  check('old host pruned from the lobby, 2 players left', !p2.state!.players.some((p) => p.name === 'Host') && p2.state!.players.length === 2);
}

main()
  .then(() => log(`SMOKE TEST PASSED. envelopes sent=${sent} received=${received} (relay events ~ sent + received)`))
  .catch((e) => {
    console.error(`SMOKE TEST FAILED: ${e instanceof Error ? e.message : e}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.all(all.map((s) => s.leave().catch(() => {})));
    process.exit(process.exitCode ?? 0);
  });
