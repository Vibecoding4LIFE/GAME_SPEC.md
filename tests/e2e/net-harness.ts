// Browser harness: exposes the real session factory (hybrid: WebRTC + Supabase) to Playwright.
import { createSessionFactory } from '../../src/net/room';
import type { Session } from '../../src/net/session-api';

const f = createSessionFactory();
let s: Session | null = null;
const snaps: unknown[] = [];
const w = window as unknown as Record<string, unknown>;
w.h = {
  async create(name: string) { s = await f.create({ name, emoji: '🐸', color: '#20d48a' }); hook(); return s.code; },
  async join(code: string, name: string) { s = await f.join(code, { name, emoji: '🦊', color: '#ff3d7f' }); hook(); return s.me; },
  ready() { s!.setReady(true); },
  host(a: unknown) { s!.host(a as never); },
  input(d: unknown) { s!.sendGameInput(d); },
  info() { return { me: s!.me, host: s!.isHost(), link: s!.link(), phase: s!.state?.phase, players: s!.state?.players.map((p) => ({ n: p.name, link: p.link, ping: p.pingMs })), totals: s!.state?.totals, snaps: snaps.length }; },
  async leave() { await s!.leave(); },
};
function hook() { s!.on('snapshot', (g) => { snaps.push(g); }); }
