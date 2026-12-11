// The authoritative room logic. Runs only on the host's device (RoomSession owns the instance and
// wires it to the transport). It validates every ToHost message, owns the RoomState, drives the
// match state machine (lobby -> countdown -> [intro -> practice -> playing -> results ->
// transition]* -> final) with timers on the host clock, and hosts the current game.
//
// Output goes through EngineDeps, so the engine can be reasoned about without any transport:
//   send(to, m)  one player (to === me delivers locally)      sendAll(m)  everybody else ('*')
//   publish(s)   a sanitised full RoomState (debounced to <= 5/s by the engine)

import { AVATAR_COLORS, AVATAR_EMOJIS, DEFAULT_SETTINGS, resolveDuration } from '../core/defaults';
import type { GameModule, HostCtx } from '../core/game-api';
import { buildPlaylist } from '../core/playlist';
import { createRng, randomSeed } from '../core/rng';
import { GAMES } from '../core/registry';
import { addToTotals, awardPoints, isMatchOver } from '../core/scoring';
import type { Player, PlayerId, Profile, RoomSettings, RoomState } from '../core/types';
import { GameRunner } from './game-runner';
import type { HostAction, ToHost, ToPlayer } from './protocol';
import { PROTOCOL_VERSION } from './protocol';
import { cleanName, cleanProfile, cleanSettingsPatch, hashPassword } from './sanitize';
import type { LinkBudget } from './transport';
import { RATES } from './transport';

export const PHASE_MS = { countdown: 3000, intro: 6000, practice: 10_000, results: 8000, transition: 4000 } as const;
const PUBLISH_MIN_MS = 200;          // state broadcasts: max 5/s
const REACT_MIN_MS = 1500;           // 1 reaction per player per 1.5 s
const LOBBY_GHOST_MS = 20_000;       // a disconnected player disappears from the lobby after this
const PLAY_GRACE_MS = 1500;          // safety net behind the game's own isOver()
const INPUT_BURST = 30;              // host-side input limiter: burst size and refill per second
const INPUT_PER_SEC = 60;
const BOT_NAMES = ['Robo', 'Bleep', 'Klaus-Bot', 'Pixel', 'Turbo', 'Nuss', 'Blinki', 'Zack', 'Dosi', 'Fips', 'Bumm'];

export interface EngineDeps {
  me: PlayerId;
  now(): number;
  send(to: PlayerId, m: ToPlayer): void;
  sendAll(m: ToPlayer): void;
  publish(state: RoomState): void;
  budgetFor(peer: PlayerId): LinkBudget;
  linkOf(peer: PlayerId): 'p2p' | 'relay' | 'none';
  setSimulatedLatency(ms: number): void;
  /** The password hash changed (or was taken over): RoomSession keeps it in memory for a later host change. */
  onPasswordHash?(hash: string): void;
  games?: readonly GameModule[];
}

export function createInitialState(code: string, host: Player, settings: Partial<RoomSettings>): RoomState {
  return {
    code,
    version: 1,
    hostId: host.id,
    players: [host],
    settings: { ...DEFAULT_SETTINGS, ...settings },
    phase: 'lobby',
    phaseEndsAt: 0,
    playlist: [],
    round: 0,
    totals: {},
    history: [],
    seed: 0,
    matchId: '',
    kicked: [],
  };
}

export class HostEngine {
  private s: RoomState;
  private readonly games: readonly GameModule[];
  private present = new Map<PlayerId, number>();
  private readonly goneSince = new Map<PlayerId, number>();
  private readonly lastReact = new Map<PlayerId, number>();
  private readonly lastSnap = new Map<PlayerId, number>();
  private readonly lastRate = new Map<PlayerId, number>();
  private readonly inSeq = new Map<PlayerId, number>();
  private readonly inBucket = new Map<PlayerId, { tokens: number; at: number }>();
  private readonly skips = new Set<PlayerId>();
  private participants = new Set<PlayerId>();
  private runner: GameRunner | null = null;
  private phaseTimer: ReturnType<typeof setTimeout> | null = null;
  private pubTimer: ReturnType<typeof setTimeout> | null = null;
  private sweepTimer: ReturnType<typeof setInterval> | null = null;
  private pubQueued = false;
  private lastPub = 0;
  private matchSeed = randomSeed();
  private pwHash: Promise<string> = Promise.resolve('');
  private pwHashNow = '';                 // resolved value of pwHash ('' = no password)
  private pwSeq = 0;                      // guards against out-of-order async hashing
  private skipPracticeOnce = false;
  private resumeRound = false;
  private readonly heard = new Map<PlayerId, number>();

  constructor(state: RoomState, private readonly d: EngineDeps) {
    this.s = structuredClone(state);
    this.s.kicked ??= []; // states from older builds
    this.games = d.games ?? GAMES;
    this.setPassword(this.s.settings.password);
    this.sweepTimer = setInterval(() => this.sweep(), 5000);
    if (this.bots().length !== this.s.settings.fillWithBots) this.setBotCount(this.s.settings.fillWithBots);
  }

  // ------------------------------------------------------------ lifecycle

  /** Take over a room after the previous host vanished. `remainingMs` = time left in the current phase. */
  takeOver(remainingMs: number, pwHash = ''): void {
    const s = this.s;
    s.hostId = this.d.me;
    // The plain password never travels. The previous host sent us its HASH privately (ToPlayer 'pw'),
    // so we keep enforcing it; the kicked list already came with the last RoomState.
    s.settings.password = '';
    this.pwSeq++;
    this.pwHash = Promise.resolve(pwHash);
    this.pwHashNow = pwHash;
    this.d.onPasswordHash?.(pwHash);
    this.sharePassword();
    const me = this.find(this.d.me);
    if (me) me.connected = true;
    if (s.phase === 'playing' || s.phase === 'practice') {
      // Abort the round without scoring and restart it after a short filler.
      this.skipPracticeOnce = s.phase === 'playing';
      this.resumeRound = true;
      this.setPhase('transition', PHASE_MS.transition);
    } else if (s.phaseEndsAt > 0) {
      this.setPhase(s.phase, Math.max(500, remainingMs));
    }
    this.dirty();
  }

  stop(): void {
    this.runner?.stop();
    this.runner = null;
    for (const t of [this.phaseTimer, this.pubTimer]) if (t) clearTimeout(t);
    if (this.sweepTimer) clearInterval(this.sweepTimer);
    this.phaseTimer = this.pubTimer = this.sweepTimer = null;
  }

  publicState(): RoomState {
    const copy = structuredClone(this.s);
    copy.settings.password = '';
    return copy;
  }

  /** Presence changed: `present` maps player id -> joinedAt for everyone currently in the channel. */
  onPresence(present: Map<PlayerId, number>): void {
    this.present = present;
    const t = this.d.now();
    for (const p of this.s.players) {
      if (p.isBot || p.id === this.d.me) continue;
      // A peer we just heard from is alive even if presence has not caught up yet.
      const here = present.has(p.id) || t - (this.heard.get(p.id) ?? -Infinity) < 3000;
      if (p.connected !== here) {
        p.connected = here;
        if (here) this.goneSince.delete(p.id);
        else this.goneSince.set(p.id, t);
        this.dirty();
      }
    }
    this.refreshLinks();
    this.checkAllSkipped();
  }

  /** Link types / budgets may have changed: update `Player.link` and tell relay peers their input rate. */
  refreshLinks(): void {
    for (const p of this.s.players) {
      if (p.isBot || p.id === this.d.me || !p.connected) continue;
      const link = this.d.linkOf(p.id);
      const next = link === 'none' ? undefined : link;
      if (p.link !== next) {
        p.link = next;
        this.dirty();
      }
      const hz = this.d.budgetFor(p.id).inputHz;
      if (this.lastRate.get(p.id) !== hz) {
        this.lastRate.set(p.id, hz);
        if (next === 'relay') this.d.send(p.id, { t: 'rate', inputHz: hz });
      }
    }
  }

  // ------------------------------------------------------------ incoming messages

  handle(from: PlayerId, msg: ToHost): void {
    this.heard.set(from, this.d.now());
    if (msg.t === 'hello') return void this.onHello(from, msg);
    const p = this.find(from);
    if (!p) return;
    switch (msg.t) {
      case 'ready':
        if (this.s.phase === 'lobby' && p.ready !== (msg.ready === true)) {
          p.ready = msg.ready === true;
          this.dirty();
        }
        break;
      case 'profile':
        Object.assign(p, cleanProfile(msg.profile));
        this.dirty();
        break;
      case 'react':
        this.onReact(p, msg.emoji);
        break;
      case 'in':
        this.onInput(p, msg.s, [msg.d]);
        break;
      case 'inb':
        if (Array.isArray(msg.ds)) this.onInput(p, msg.s, msg.ds.slice(0, 64));
        break;
      case 'skip':
        if (this.s.phase === 'intro') {
          this.skips.add(from);
          this.checkAllSkipped();
        }
        break;
      case 'ping':
        this.d.send(from, { t: 'pong', c: msg.c, h: this.d.now() });
        if (typeof msg.r === 'number' && Math.abs((p.pingMs ?? -99) - msg.r) > 20) {
          p.pingMs = Math.round(msg.r);
          this.dirty();
        }
        break;
      case 'bye':
        this.onBye(p);
        break;
      case 'start':
        // Any admitted player may start once everyone is ready (startMatch checks that); with hostOnlyStart only the host.
        // Force start stays a host action ('host' message).
        if (this.s.phase === 'lobby' && (from === this.s.hostId || !this.s.settings.hostOnlyStart)) this.startMatch(false);
        break;
      case 'host':
        if (from === this.s.hostId) this.onAction(msg.action);
        break;
    }
  }

  private async onHello(from: PlayerId, msg: Extract<ToHost, { t: 'hello' }>): Promise<void> {
    const s = this.s;
    if (msg.clientVersion !== PROTOCOL_VERSION) return this.d.send(from, { t: 'denied', reason: 'version' });
    if (s.kicked.includes(from)) return this.d.send(from, { t: 'denied', reason: 'kicked' });

    const known = this.find(from);
    if (known) {
      // Rejoin: same id keeps place, points and profile.
      known.connected = true;
      this.goneSince.delete(from);
      this.inSeq.delete(from);
      this.dirty();
      this.d.send(from, { t: 'state', s: this.publicState() });
      return this.sendPassword(from);
    }

    const need = await this.pwHash;
    if (need && msg.pwHash !== need) return this.d.send(from, { t: 'denied', reason: 'password' });
    if (this.find(from)) return; // joined meanwhile (duplicate hello)
    const started = s.phase !== 'lobby';
    if (started && !s.settings.allowSpectators) return this.d.send(from, { t: 'denied', reason: 'started' });
    if (!started && this.activePlayers().length >= s.settings.maxPlayers) return this.d.send(from, { t: 'denied', reason: 'full' });

    const player = this.newPlayer(from, cleanProfile(msg.profile), this.present.get(from) ?? this.d.now());
    player.spectator = started;
    s.players.push(player);
    this.assignTeams();
    this.dirty();
    this.d.send(from, { t: 'state', s: this.publicState() });
    this.sendPassword(from);
  }

  private onBye(p: Player): void {
    this.heard.delete(p.id);
    if (this.s.phase === 'lobby') this.removePlayer(p.id);
    else {
      p.connected = false;
      this.goneSince.set(p.id, this.d.now());
    }
    this.dirty();
  }

  private onReact(p: Player, emoji: unknown): void {
    const t = this.d.now();
    if (p.muted || typeof emoji !== 'string' || emoji.length === 0 || [...emoji].length > 6) return;
    if (t - (this.lastReact.get(p.id) ?? -Infinity) < REACT_MIN_MS) return;
    this.lastReact.set(p.id, t);
    this.broadcast({ t: 'react', from: p.id, emoji });
  }

  private onInput(p: Player, seq: number, inputs: unknown[]): void {
    const phase = this.s.phase;
    if ((phase !== 'playing' && phase !== 'practice') || !this.runner || !this.participants.has(p.id) || p.isBot) return;
    const last = this.inSeq.get(p.id);
    if (typeof seq === 'number') {
      if (last !== undefined && seq <= last) return; // duplicate or reordered
      this.inSeq.set(p.id, seq);
    }
    const t = this.d.now();
    const b = this.inBucket.get(p.id) ?? { tokens: INPUT_BURST, at: t };
    b.tokens = Math.min(INPUT_BURST, b.tokens + ((t - b.at) / 1000) * INPUT_PER_SEC);
    b.at = t;
    this.inBucket.set(p.id, b);
    // One token per message (not per batched input): batching exists so slow links lose nothing.
    if (b.tokens < 1) return;
    b.tokens -= 1;
    for (const d of inputs) this.runner.input(p.id, d);
  }

  // ------------------------------------------------------------ host actions

  private onAction(a: HostAction): void {
    const s = this.s;
    switch (a.a) {
      case 'settings':
        if (s.phase === 'lobby') this.patchSettings(a.patch);
        break;
      case 'start':
        if (s.phase === 'lobby') this.startMatch(a.force === true);
        break;
      case 'kick': {
        if (a.id === this.d.me || !this.find(a.id)) break;
        s.kicked.push(a.id);
        this.d.send(a.id, { t: 'kicked' });
        this.removePlayer(a.id);
        this.dirty();
        break;
      }
      case 'mute':
        this.update(a.id, (p) => (p.muted = a.muted === true));
        break;
      case 'rename':
        this.update(a.id, (p) => (p.name = cleanName(a.name)));
        break;
      case 'team':
        if (a.team === 0 || a.team === 1) this.update(a.id, (p) => (p.team = a.team));
        break;
      case 'addBot':
        if (s.phase === 'lobby') this.setBotCount(this.bots().length + 1);
        break;
      case 'removeBot':
        if (s.phase === 'lobby' && this.find(a.id)?.isBot) this.setBotCount(this.bots().length - 1, a.id);
        break;
      case 'toLobby':
        this.toLobby();
        break;
      case 'again':
        this.again(a.newSelection === true);
        break;
      case 'debugStartGame':
        this.debugStart(a.gameId);
        break;
      case 'debugSkipPhase':
        this.skipPhase();
        break;
      case 'debugPing':
        this.d.setSimulatedLatency(Math.max(0, Math.min(2000, Number(a.ms) || 0)));
        break;
    }
  }

  private patchSettings(raw: Partial<RoomSettings>): void {
    const patch = cleanSettingsPatch(raw, this.s.settings);
    if ('password' in patch) this.setPassword(patch.password ?? '');
    Object.assign(this.s.settings, patch);
    if ('fillWithBots' in patch) this.setBotCount(patch.fillWithBots ?? 0);
    this.assignTeams();
    this.dirty();
  }

  // ------------------------------------------------------------ match state machine

  private startMatch(force: boolean): void {
    const humans = this.activePlayers().filter((p) => !p.isBot && p.connected);
    if (!force && humans.some((p) => p.id !== this.d.me && !p.ready)) return;
    if (this.activePlayers().filter((p) => p.connected).length < 2) return;
    this.newMatch(true);
  }

  /** Reset points and start the countdown. `newSelection` builds a fresh playlist. */
  private newMatch(newSelection: boolean): boolean {
    const s = this.s;
    s.players = s.players.filter((p) => p.connected || p.isBot);
    s.players.forEach((p) => {
      p.spectator = false;
      p.ready = true;
    });
    this.assignTeams();
    if (newSelection || s.playlist.length === 0) {
      this.matchSeed = randomSeed();
      s.playlist = buildPlaylist(s.settings, s.players.length, createRng(this.matchSeed), this.games);
    }
    if (s.playlist.length === 0) return false;
    s.matchId = `${this.d.now().toString(36)}-${this.matchSeed.toString(36)}`;
    s.round = 0;
    s.totals = Object.fromEntries(s.players.map((p) => [p.id, 0]));
    s.history = [];
    this.setPhase('countdown', PHASE_MS.countdown);
    this.dirty();
    return true;
  }

  private beginRound(skipIntro: boolean): void {
    const s = this.s;
    s.players.filter((p) => p.spectator).forEach((p) => {
      p.spectator = false; // spectators join in with the next round
      s.totals[p.id] ??= 0;
    });
    s.seed = (this.matchSeed ^ Math.imul(s.round + 1, 0x9e3779b1)) >>> 0;
    this.skips.clear();
    if (skipIntro || s.settings.skipIntros) this.enterGame();
    else this.setPhase('intro', PHASE_MS.intro);
    this.dirty();
  }

  private enterGame(): void {
    const s = this.s;
    const firstTime = s.playlist.indexOf(s.playlist[s.round]) === s.round;
    const practice = s.settings.practice && firstTime && !this.skipPracticeOnce;
    this.skipPracticeOnce = false;
    this.startRunner(practice ? 'practice' : 'playing');
  }

  private startRunner(phase: 'practice' | 'playing'): void {
    const s = this.s;
    const mod = this.games.find((g) => g.meta.id === s.playlist[s.round]);
    if (!mod) return this.nextAfterResults(); // unknown game id: skip it
    const players = s.players.filter((p) => !p.spectator && (p.connected || p.isBot));
    this.runner?.stop();
    this.participants = new Set(players.map((p) => p.id));
    this.inSeq.clear();
    this.lastSnap.clear();
    const durationSec = resolveDuration(s.settings.duration, mod.meta.durationSec);
    const ctx: HostCtx = {
      players: structuredClone(players),
      settings: { ...structuredClone(s.settings), password: '' },
      seed: s.seed,
      rng: createRng(s.seed),
      durationSec,
      difficulty: s.settings.difficulty,
      speed: s.settings.speed,
      now: this.d.now,
      snapshotHz: this.snapshotHz(),
      broadcast: (e) => this.broadcast({ t: 'ev', e }),
      sendTo: (id, e) => this.d.send(id, { t: 'ev', e }),
    };
    this.runner = new GameRunner({
      game: mod.createHost(),
      ctx,
      bots: players.filter((p) => p.isBot).map((p) => p.id),
      now: this.d.now,
      snapshotHz: () => this.snapshotHz(),
      onSnapshot: (snap, k) => this.emitSnapshot(snap, k),
      onOver: () => this.onGameOver(),
    });
    // phaseEndsAt is the game's nominal end; the timer is only a safety net behind isOver().
    this.setPhase(phase, phase === 'practice' ? PHASE_MS.practice : durationSec * 1000, phase === 'playing' ? PLAY_GRACE_MS : 0);
    this.runner.start();
    this.dirty();
  }

  private onGameOver(): void {
    if (this.s.phase === 'practice') this.startRunner('playing');
    else if (this.s.phase === 'playing') this.finishGame();
  }

  private finishGame(): void {
    const runner = this.runner;
    if (!runner) return;
    const s = this.s;
    runner.flushSnapshot();
    const ranking = runner.finish();
    this.runner = null;
    const players = s.players.filter((p) => this.participants.has(p.id));
    const awarded = awardPoints({ ranking, participants: players, totals: s.totals, settings: s.settings, isFinalRound: s.round === s.playlist.length - 1 });
    s.history.push({ gameId: s.playlist[s.round], ranking: awarded });
    s.totals = addToTotals(s.totals, awarded);
    this.setPhase('results', PHASE_MS.results);
    this.dirty();
  }

  private nextAfterResults(): void {
    const s = this.s;
    if (isMatchOver(s.round, s.playlist.length, s.totals, s.settings)) {
      this.setPhase('final', 0);
    } else {
      s.round++;
      this.setPhase('transition', PHASE_MS.transition);
    }
    this.dirty();
  }

  private onPhaseEnd(): void {
    switch (this.s.phase) {
      case 'countdown':
        return this.beginRound(false);
      case 'transition': {
        const resume = this.resumeRound; // after a host change the interrupted round restarts without intro
        this.resumeRound = false;
        return this.beginRound(resume);
      }
      case 'intro':
        return this.enterGame();
      case 'practice':
        return this.onGameOver(); // practice is cut after 10 s
      case 'playing':
        return this.finishGame();
      case 'results':
        return this.nextAfterResults();
    }
  }

  private setPhase(phase: RoomState['phase'], ms: number, graceMs = 0): void {
    const s = this.s;
    if (this.phaseTimer) clearTimeout(this.phaseTimer);
    this.phaseTimer = null;
    if (phase !== 'practice' && phase !== 'playing' && this.runner) {
      this.runner.stop();
      this.runner = null;
    }
    s.phase = phase;
    s.phaseEndsAt = ms > 0 ? this.d.now() + ms : 0;
    if (ms > 0) this.phaseTimer = setTimeout(() => this.onPhaseEnd(), ms + graceMs);
  }

  private checkAllSkipped(): void {
    if (this.s.phase !== 'intro') return;
    const waiting = this.activePlayers().filter((p) => !p.isBot && p.connected);
    if (waiting.length > 0 && waiting.every((p) => this.skips.has(p.id))) this.enterGame();
  }

  private toLobby(): void {
    const s = this.s;
    this.setPhase('lobby', 0);
    s.players = s.players.filter((p) => p.connected || p.isBot);
    s.players.forEach((p) => {
      p.spectator = false;
      p.ready = p.isBot || p.id === this.d.me;
    });
    s.playlist = [];
    s.round = 0;
    s.totals = {};
    s.history = [];
    this.dirty();
  }

  private again(newSelection: boolean): void {
    if (this.s.phase === 'lobby') return;
    this.setPhase('lobby', 0); // stops a running game
    this.newMatch(newSelection);
  }

  private debugStart(gameId: string): void {
    const s = this.s;
    if (!this.games.some((g) => g.meta.id === gameId)) return;
    this.setPhase('lobby', 0);
    s.players.forEach((p) => (p.spectator = false));
    s.playlist = [gameId];
    s.round = 0;
    s.history = [];
    s.totals = Object.fromEntries(s.players.map((p) => [p.id, 0]));
    s.matchId = `debug-${this.d.now().toString(36)}`;
    this.matchSeed = randomSeed();
    this.skipPracticeOnce = true;
    this.beginRound(true);
  }

  // ------------------------------------------------------------ snapshots

  /** Highest snapshot rate any connected peer can take (the runner emits at this rate). */
  private snapshotHz(): number {
    const peers = this.humanPeers();
    return peers.length ? Math.max(...peers.map((p) => this.d.budgetFor(p.id).snapshotHz)) : RATES.p2p.snapshotHz;
  }

  private emitSnapshot(g: unknown, k: number): void {
    const msg: ToPlayer = { t: 'snap', g, k };
    this.d.send(this.d.me, msg); // host's own UI: always at full rate
    const t = this.d.now();
    const peers = this.humanPeers();
    const due = peers.filter((p) => t - (this.lastSnap.get(p.id) ?? 0) >= (1000 / this.d.budgetFor(p.id).snapshotHz) * 0.85);
    due.forEach((p) => this.lastSnap.set(p.id, t));
    if (due.length === peers.length && peers.length > 0) this.d.sendAll(msg);
    else due.forEach((p) => this.d.send(p.id, msg));
  }

  /** Connected human players other than the host (spectators included - they watch). */
  private humanPeers(): Player[] {
    return this.s.players.filter((p) => !p.isBot && p.id !== this.d.me && p.connected);
  }

  private broadcast(m: ToPlayer): void {
    this.d.send(this.d.me, m);
    this.d.sendAll(m);
  }

  // ------------------------------------------------------------ players, bots, teams

  private find(id: PlayerId): Player | undefined {
    return this.s.players.find((p) => p.id === id);
  }

  private update(id: PlayerId, fn: (p: Player) => void): void {
    const p = this.find(id);
    if (!p) return;
    fn(p);
    this.dirty();
  }

  private activePlayers(): Player[] {
    return this.s.players.filter((p) => !p.spectator);
  }

  private bots(): Player[] {
    return this.s.players.filter((p) => p.isBot);
  }

  private removePlayer(id: PlayerId): void {
    this.s.players = this.s.players.filter((p) => p.id !== id);
    delete this.s.totals[id];
    this.goneSince.delete(id);
  }

  private newPlayer(id: PlayerId, profile: Profile, joinedAt: number, isBot = false): Player {
    return { ...profile, id, joinedAt, connected: true, ready: isBot, isBot, muted: false, spectator: false };
  }

  /** Make the number of bots equal `count` (bounded by free slots); optionally remove a specific one. */
  private setBotCount(count: number, removeId?: PlayerId): void {
    const s = this.s;
    if (removeId) this.removePlayer(removeId);
    while (this.bots().length > count) this.removePlayer(this.bots()[this.bots().length - 1].id);
    while (this.bots().length < count && this.activePlayers().length < s.settings.maxPlayers) {
      const n = this.bots().length;
      const id = `bot-${Math.floor(Math.random() * 1e9).toString(36)}`;
      const profile = { name: BOT_NAMES[n % BOT_NAMES.length], emoji: AVATAR_EMOJIS[(n * 3 + 1) % AVATAR_EMOJIS.length], color: AVATAR_COLORS[(n * 5 + 2) % AVATAR_COLORS.length] };
      s.players.push(this.newPlayer(id, profile, this.d.now(), true));
    }
    s.settings.fillWithBots = this.bots().length;
    this.assignTeams();
    this.dirty();
  }

  /** Team mode: give every player without a team to the smaller team. */
  private assignTeams(): void {
    if (!this.s.settings.teamMode) return;
    const count = (t: 0 | 1) => this.s.players.filter((p) => p.team === t).length;
    for (const p of this.s.players) if (p.team === undefined) p.team = count(0) <= count(1) ? 0 : 1;
  }

  private setPassword(pw: string): void {
    const seq = ++this.pwSeq;
    const hashing = hashPassword(this.s.code, pw);
    this.pwHash = hashing;
    void hashing.then((h) => {
      if (seq !== this.pwSeq) return; // a newer password (or a takeover) superseded this one
      const changed = h !== this.pwHashNow;
      this.pwHashNow = h;
      this.d.onPasswordHash?.(h);
      if (changed) this.sharePassword(); // password changed: every admitted player gets the new hash
    });
  }

  /** Private, point-to-point: the hash never goes into RoomState or a broadcast. */
  private sendPassword(to: PlayerId): void {
    if (this.pwHashNow) this.d.send(to, { t: 'pw', h: this.pwHashNow });
  }

  private sharePassword(): void {
    for (const p of this.humanPeers()) this.d.send(p.id, { t: 'pw', h: this.pwHashNow }); // '' too: tells clients the password is gone
  }

  /** Debug: end the current phase timer right now. */
  private skipPhase(): void {
    if (this.s.phase === 'lobby' || this.s.phase === 'final') return;
    if (this.phaseTimer) clearTimeout(this.phaseTimer);
    this.phaseTimer = null;
    this.onPhaseEnd();
  }

  /** Split-brain: another host is publishing in our room. Re-publish right away so it sees us and the later joiner steps down. */
  assertHost(): void {
    this.dirty();
  }

  /** Lobby ghosts (disconnected for a while) disappear. */
  private sweep(): void {
    if (this.s.phase !== 'lobby') return;
    const t = this.d.now();
    for (const [id, since] of this.goneSince) {
      if (t - since >= LOBBY_GHOST_MS) {
        this.removePlayer(id);
        this.dirty();
      }
    }
  }

  // ------------------------------------------------------------ publishing

  /** Mark the state as changed; publishes at most every 200 ms (coalesced within one tick). */
  private dirty(): void {
    this.s.version++;
    if (this.pubQueued || this.pubTimer) return;
    this.pubQueued = true;
    queueMicrotask(() => {
      this.pubQueued = false;
      const wait = this.lastPub + PUBLISH_MIN_MS - this.d.now();
      if (wait <= 0) this.publishNow();
      else this.pubTimer = setTimeout(() => ((this.pubTimer = null), this.publishNow()), wait);
    });
  }

  private publishNow(): void {
    this.lastPub = this.d.now();
    this.d.publish(this.publicState());
  }
}
