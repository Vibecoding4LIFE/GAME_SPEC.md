// Fully local fake room for developing/screenshot-testing the UI without a network.
//   ?mock=1                      -> lobby with 3-4 fake players joining one by one; the host (you) starts the match
//   &phase=results|final|...     -> jump straight into a phase (with fake history); add &hold=1 to freeze there
//   &deny=password|full|...      -> join() fails with that reason;  &spectator=1 -> you are a spectator
// The playing phase mounts any registered game (client) and runs its HostGame locally; with an empty registry the UI shows a placeholder.
import { DEFAULT_SETTINGS, resolveDuration } from '../core/defaults';
import type { HostCtx, HostGame } from '../core/game-api';
import { GAMES, getGame } from '../core/registry';
import type { Phase, Player, PlayerId, Profile, Ranking, RoomSettings, RoomState, RoundRecord } from '../core/types';
import { CATALOG } from '../ui/catalog';
import { createRng } from '../ui/rng-shim';
import type { HostAction } from './protocol';
import type { Session, SessionEvents, SessionFactory, SessionStatus } from './session-api';

const FAKES: Profile[] = [
  { name: 'Lisa', emoji: '🦊', color: '#ff3d7f' }, { name: 'Tom', emoji: '🐙', color: '#2ec5ff' },
  { name: 'Mia', emoji: '🦄', color: '#20d48a' }, { name: 'Jonas', emoji: '🤖', color: '#ffb000' }, { name: 'Emma', emoji: '🐼', color: '#8b5cff' },
];
const EMOJIS = ['😂', '🔥', '👏', '😱', '❤️', '🎉'];
const HL_TITLES = ['Schnellster Finger', 'Knappster Sieg', 'Comeback des Spiels', 'Präziseste Treffer'];
const q = new URLSearchParams(location.search);

type Listeners = { [K in keyof SessionEvents]: Set<SessionEvents[K]> };

class MockSession implements Session {
  readonly me: PlayerId = 'me';
  state: RoomState;
  status: SessionStatus = 'connecting';
  private ls: Listeners = { state: new Set(), status: new Set(), react: new Set(), denied: new Set(), snapshot: new Set(), gameEvent: new Set() };
  private timers: number[] = [];
  private phaseTimer = 0;
  private phaseNext: (() => void) | undefined;
  private hold = q.get('hold') === '1';
  private hostGame: HostGame | null = null;
  private hostLoop = 0;
  private fakeN = 0;

  constructor(profile: Profile, isHost: boolean, settings: Partial<RoomSettings> | undefined, readonly code: string) {
    const now = Date.now();
    const meP: Player = this.mkPlayer('me', profile, now + (isHost ? 0 : 5000), false);
    meP.spectator = q.get('spectator') === '1';
    this.state = {
      code, version: 1, hostId: isHost ? 'me' : 'p0', players: [meP], settings: { ...DEFAULT_SETTINGS, ...settings }, phase: 'lobby', phaseEndsAt: 0,
      playlist: [], round: 0, totals: {}, history: [], seed: 1, matchId: 'm0', kicked: [],
    };
    if (!isHost) this.addFake(0, now);
    const target = Math.min(5, Math.max(3, Number(q.get('bots') ?? 3 + (code.charCodeAt(0) % 2))));
    const phase = q.get('phase') as Phase | null;
    if (phase && phase !== 'lobby') { const n = Math.min(11, Math.max(1, Number(q.get('bots') ?? 4))); while (this.fakeN < n) this.addFake(this.fakeN, now); this.fakeN = n; this.jumpTo(phase); }
    else {
      for (let i = this.fakeN; i < target; i++) this.at(900 + (i - this.fakeN) * 1100, () => { this.addFake(i, Date.now()); this.emit(); });
      this.loopLobby();
    }
    setTimeout(() => { this.status = 'connected'; this.ls.status.forEach((f) => f('connected')); }, 250);
    if (q.get('flaky') === '1') { setTimeout(() => this.setStatus('reconnecting'), 4000); setTimeout(() => this.setStatus('connected'), 8000); }
  }

  // ---- helpers -------------------------------------------------------------------
  private mkPlayer(id: string, p: Profile, joinedAt: number, ready: boolean): Player {
    return { ...p, id, joinedAt, connected: true, ready, isBot: false, muted: false, spectator: false, team: 0, pingMs: 20 + Math.round(Math.random() * 80), link: 'p2p' };
  }
  private addFake(i: number, now: number) {
    const base = FAKES[i % FAKES.length];
    const p = this.mkPlayer(`p${i}`, i < FAKES.length ? base : { ...base, name: `${base.name} ${Math.floor(i / FAKES.length) + 1}` }, now - 1000 + i, false);
    if (i === 3) { p.link = 'relay'; p.pingMs = 210; }
    this.state.players.push(p); this.fakeN = Math.max(this.fakeN, i + 1);
  }
  private at(ms: number, fn: () => void) { this.timers.push(window.setTimeout(fn, ms)); }
  private setStatus(s: SessionStatus) { this.status = s; this.ls.status.forEach((f) => f(s)); }
  private emit() {
    this.state = { ...this.state, version: this.state.version + 1, players: this.state.players.map((p) => ({ ...p })) };
    this.ls.state.forEach((f) => f(this.state));
  }
  private loopLobby() {
    const tick = () => {
      const s = this.state;
      if (s.phase === 'lobby') {
        const bots = s.players.filter((p) => p.id.startsWith('p') && !p.isBot);
        if (bots.length) { const b = bots[Math.floor(Math.random() * bots.length)]; b.ready = b.ready ? Math.random() < 0.7 : Math.random() < 0.8; b.pingMs = 20 + Math.round(Math.random() * 120); this.emit(); }
      }
      if (['lobby', 'results', 'transition', 'final'].includes(s.phase) && s.players.length > 1 && Math.random() < 0.6) {
        const from = s.players[1 + Math.floor(Math.random() * (s.players.length - 1))];
        this.ls.react.forEach((f) => f(from.id, EMOJIS[Math.floor(Math.random() * EMOJIS.length)]));
      }
      this.timers.push(window.setTimeout(tick, 2200 + Math.random() * 2500));
    };
    this.timers.push(window.setTimeout(tick, 2500));
  }

  // ---- Session API ---------------------------------------------------------------
  isHost() { return this.state.hostId === this.me; }
  meAsPlayer() { return this.state.players.find((p) => p.id === this.me); }
  on<K extends keyof SessionEvents>(ev: K, cb: SessionEvents[K]): () => void {
    (this.ls[ev] as Set<SessionEvents[K]>).add(cb);
    return () => (this.ls[ev] as Set<SessionEvents[K]>).delete(cb);
  }
  setReady(ready: boolean) { const p = this.meAsPlayer(); if (p) { p.ready = ready; this.emit(); } }
  updateProfile(p: Profile) { Object.assign(this.meAsPlayer() ?? {}, p); this.emit(); }
  react(emoji: string) { void emoji; }
  requestStart() { if (!this.state.settings.hostOnlyStart || this.isHost()) this.startMatch(); }
  skipIntro() { if (this.state.phase === 'intro' && !this.hold) this.setPhase('intro', 800, () => this.afterIntro()); }
  sendGameInput(d: unknown) { try { this.hostGame?.input(this.me, d); } catch (e) { console.warn('[mock] host input', e); } }
  updateSettings(patch: Partial<RoomSettings>) { if (!this.isHost()) return; this.state.settings = { ...this.state.settings, ...patch }; this.emit(); }
  now() { return Date.now(); }
  link() { return 'p2p' as const; }
  async leave() { this.dispose(); this.setStatus('closed'); }

  host(a: HostAction) {
    const s = this.state;
    switch (a.a) {
      case 'settings': this.updateSettings(a.patch); break;
      case 'start': this.startMatch(); break;
      case 'kick': s.players = s.players.filter((p) => p.id !== a.id); this.emit(); break;
      case 'mute': { const p = s.players.find((x) => x.id === a.id); if (p) p.muted = a.muted; this.emit(); break; }
      case 'rename': { const p = s.players.find((x) => x.id === a.id); if (p) p.name = a.name; this.emit(); break; }
      case 'team': { const p = s.players.find((x) => x.id === a.id); if (p) p.team = a.team; this.emit(); break; }
      case 'addBot': { const n = s.players.filter((p) => p.isBot).length; const b = this.mkPlayer(`bot${Date.now() % 1e6}`, { name: `Bot ${n + 1}`, emoji: '🤖', color: '#9aa4b8' }, Date.now(), true); b.isBot = true; b.link = undefined; b.pingMs = 0; s.players.push(b); this.emit(); break; }
      case 'removeBot': s.players = s.players.filter((p) => p.id !== a.id); this.emit(); break;
      case 'toLobby': this.toLobby(); break;
      case 'again': if (a.newSelection) this.toLobby(); else this.startMatch(); break;
      case 'debugStartGame': this.startMatch([a.gameId]); break;
      case 'debugPing': break;
      case 'debugSkipPhase': if (this.state.phase !== 'lobby' && this.state.phase !== 'final') { const n = this.phaseNext; clearTimeout(this.phaseTimer); n?.(); } break;
    }
  }

  // ---- match driver ----------------------------------------------------------------
  private clearPhase() { clearTimeout(this.phaseTimer); this.stopHost(); }
  private setPhase(phase: Phase, ms: number, next?: () => void) {
    clearTimeout(this.phaseTimer);
    this.state.phase = phase;
    this.state.phaseEndsAt = ms > 0 ? Date.now() + ms : 0;
    this.emit();
    this.phaseNext = next;
    if (next && !this.hold) this.phaseTimer = window.setTimeout(next, ms);
  }
  private toLobby() { this.clearPhase(); const s = this.state; s.totals = {}; s.history = []; s.round = 0; s.players.forEach((p) => { if (!p.isBot) p.ready = false; p.spectator = false; }); this.setPhase('lobby', 0); }

  private participants() { return this.state.players.filter((p) => !p.spectator); }
  private buildPlaylist(force?: string[]): string[] {
    const s = this.state.settings;
    const real = GAMES.map((g) => g.meta).filter((m) => !m.hidden);
    const pool = real.length ? real : CATALOG;
    let ids = force ?? pool.filter((m) => s.categories[m.category] && !s.excludedGameIds.includes(m.id) && (s.gameIds.length === 0 || s.order === 'random' || s.gameIds.includes(m.id))).map((m) => m.id);
    if (!force && s.order !== 'random' && s.gameIds.length) ids = s.gameIds.filter((id) => ids.includes(id));
    else if (!force && s.order === 'random') ids = createRng(Date.now() & 0xffff).shuffle([...ids]);
    if (!ids.length) ids = pool.slice(0, 3).map((m) => m.id);
    return ids.slice(0, Math.max(1, Math.min(s.rounds, ids.length)));
  }
  private startMatch(force?: string[]) {
    this.clearPhase();
    const s = this.state;
    s.playlist = this.buildPlaylist(force); s.round = 0; s.history = []; s.matchId = `m${Date.now() % 1e6}`;
    s.totals = Object.fromEntries(this.participants().map((p) => [p.id, 0]));
    this.setPhase('countdown', 3700, () => this.enterIntro());
  }
  private enterIntro() {
    this.state.seed = Math.floor(Math.random() * 2 ** 31);
    if (this.state.settings.skipIntros) return this.afterIntro();
    this.setPhase('intro', 7000, () => this.afterIntro());
  }
  private afterIntro() { if (this.state.settings.practice) this.enterGame('practice'); else this.enterGame('playing'); }
  private gameMeta() { const id = this.state.playlist[this.state.round]; return getGame(id)?.meta ?? CATALOG.find((c) => c.id === id) ?? CATALOG[0]; }
  private enterGame(phase: 'practice' | 'playing') {
    const meta = this.gameMeta();
    const dur = phase === 'practice' ? 10 : Math.min(resolveDuration(this.state.settings.duration, meta.durationSec), q.get('full') === '1' ? 999 : 25);
    this.startHost(dur);
    this.setPhase(phase, dur * 1000, () => (phase === 'practice' ? this.enterGame('playing') : this.finishGame()));
  }
  private startHost(dur: number) {
    this.stopHost();
    const mod = getGame(this.state.playlist[this.state.round]);
    if (!mod) return;
    try {
      const s = this.state;
      const rng = createRng(s.seed);
      const ctx: HostCtx = {
        players: this.participants(), settings: s.settings, seed: s.seed, rng, durationSec: dur, difficulty: s.settings.difficulty, speed: s.settings.speed, now: () => Date.now(), snapshotHz: 20,
        broadcast: (e) => this.ls.gameEvent.forEach((f) => f(e)), sendTo: (id, e) => { if (id === this.me) this.ls.gameEvent.forEach((f) => f(e)); },
      };
      const g = mod.createHost(); g.init(ctx); g.start(); this.hostGame = g;
      let acc = 0, tick = 0;
      this.hostLoop = window.setInterval(() => {
        for (const p of ctx.players) if (p.id !== this.me) { const i = g.botInput(p.id, s.settings.difficulty); if (i != null) g.input(p.id, i); }
        g.update(1 / 30); acc += 1 / 30;
        if (acc >= 1 / ctx.snapshotHz) { acc = 0; const snap = g.snapshot(); this.ls.snapshot.forEach((f) => f(snap, tick++)); }
        if (g.isOver() && this.state.phase === 'playing' && !this.hold) this.finishGame();
      }, 33);
    } catch (e) { console.warn('[mock] host game failed', e); this.hostGame = null; }
  }
  private stopHost() { clearInterval(this.hostLoop); this.hostGame = null; }

  private fakeRanking(): Ranking {
    const ps = this.participants(); const rng = createRng(Date.now() & 0xffff);
    const order = rng.shuffle([...ps]);
    const placements = order.map((p, i) => ({ playerId: p.id, place: i + 1, score: 900 - i * 90 - rng.int(0, 40) }));
    const hl = [0, 1].slice(0, Math.min(2, order.length)).map((i) => ({ title: HL_TITLES[(i + this.state.round) % HL_TITLES.length], playerId: order[(i * 2) % order.length].id, detail: i === 0 ? `${200 + rng.int(0, 90)} ms` : undefined }));
    return { placements, highlights: hl };
  }
  private applyRanking(r: Ranking): RoundRecord {
    const s = this.state; const last = s.round === s.playlist.length - 1;
    const maxPlace = Math.max(...r.placements.map((p) => p.place));
    for (const p of r.placements) {
      let pts = s.settings.pointsPerPlace[p.place - 1] ?? 0;
      if (s.settings.comebackBonus && p.place === maxPlace && r.placements.length >= 3) pts += 2;
      if (last && s.settings.finalDouble) pts *= 2;
      p.points = pts; s.totals[p.playerId] = (s.totals[p.playerId] ?? 0) + pts;
    }
    const rec = { gameId: s.playlist[s.round], ranking: r };
    s.history.push(rec); return rec;
  }
  private finishGame() {
    const hg = this.hostGame; let r: Ranking | null = null;
    try { r = hg ? hg.result() : null; } catch { r = null; }
    this.stopHost();
    this.applyRanking(r && r.placements.length ? r : this.fakeRanking());
    const last = this.state.round >= this.state.playlist.length - 1;
    this.setPhase('results', 11000, () => (last ? this.setPhase('final', 0) : this.setPhase('transition', 5500, () => { this.state.round++; this.enterIntro(); })));
  }

  /** Debug: jump into a phase with plausible history. */
  private jumpTo(phase: Phase) {
    const s = this.state;
    s.playlist = this.buildPlaylist(); while (s.playlist.length < 5) s.playlist.push(CATALOG[s.playlist.length * 3 % CATALOG.length].id);
    s.playlist = s.playlist.slice(0, 5);
    s.totals = Object.fromEntries(this.participants().map((p) => [p.id, 0]));
    const doneBefore = phase === 'results' || phase === 'transition' ? 3 : phase === 'final' ? 5 : 2;
    for (s.round = 0; s.round < doneBefore; s.round++) this.applyRanking(this.fakeRanking());
    s.round = phase === 'final' ? 4 : Math.min(doneBefore, 4) - (phase === 'results' || phase === 'transition' ? 1 : 0);
    const forced = q.get('game'); if (forced) s.playlist[s.round] = forced;
    if (q.get('ties') === '1') { // &ties=1: the top two share 30 points, the third has 17 (30/30/17 -> places 1, 1, 3)
      const ids = this.participants().map((x) => x.id);
      ids.forEach((id, i) => (s.totals[id] = i < 2 ? 30 : i === 2 ? 17 : Math.max(0, 14 - i * 2)));
    }
    s.seed = 4242; s.matchId = 'm-debug';
    this.me_ready();
    const meta = this.gameMeta();
    const dur = (ms: number) => ms;
    if (phase === 'countdown') this.setPhase('countdown', 3700, () => this.enterIntro());
    else if (phase === 'intro') this.setPhase('intro', dur(7000), () => this.afterIntro());
    else if (phase === 'practice') this.enterGame('practice');
    else if (phase === 'playing') this.enterGame('playing');
    else if (phase === 'results') this.setPhase('results', 11000, () => this.setPhase('transition', 5500));
    else if (phase === 'transition') this.setPhase('transition', 5500, () => { s.round++; this.enterIntro(); });
    else this.setPhase('final', 0);
    void meta;
  }
  private me_ready() { this.state.players.forEach((p) => { p.ready = true; }); }

  dispose() { this.timers.forEach(clearTimeout); clearTimeout(this.phaseTimer); this.stopHost(); }
}

const randCode = () => Array.from({ length: 6 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[Math.floor(Math.random() * 31)]).join('');

export function createMockFactory(): SessionFactory {
  return {
    async create(profile, settings) { await delay(300); return new MockSession(profile, true, settings, 'DEMO42'); },
    async join(code, profile, password) {
      await delay(400);
      const deny = q.get('deny');
      if (deny && !(deny === 'password' && password)) throw new Error(deny);
      return new MockSession(profile, false, undefined, code || randCode());
    },
  };
}
const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
