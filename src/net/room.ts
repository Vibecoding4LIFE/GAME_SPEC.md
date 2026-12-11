// RoomSession: the Session implementation the UI talks to, plus the factory that creates/joins rooms.
//
// Roles. Every device runs a RoomSession; exactly one of them (the host) additionally owns a
// HostEngine (host-engine.ts) that holds the authoritative state. Players never talk to each
// other: they send ToHost messages to the host and receive ToPlayer messages from it.
//
// Host election. The host is the connected, non-bot player with the earliest joinedAt. Everybody
// watches presence; when the current host (state.hostId) has been gone for HOST_GRACE_MS, the
// elected player builds a HostEngine from the last RoomState it received and takes over (bots move
// with it, a running round is restarted without scoring). Security state survives the change: the kicked
// list travels inside RoomState, and the password HASH reaches every admitted player privately
// (ToPlayer 'pw', point-to-point, kept in memory as `pwKnown`) so the new host keeps enforcing it.
// Split-brain. If two devices ever host the same room (e.g. a partition heals), the one with the later
// joinedAt steps down as soon as it sees the other host's traffic and re-hellos as a client.
// Reconnect. A device whose connection dropped stops acting as host, then sends `hello` again; the
// same player id (kept in storage under `r:<CODE>:me`) gets its place and points back.

import { DEFAULT_SETTINGS } from '../core/defaults';
import type { Player, PlayerId, Profile, RoomSettings, RoomState } from '../core/types';
import { ClockSync } from './clock';
import { HostEngine, createInitialState } from './host-engine';
import { HybridTransport } from './hybrid';
import type { Envelope, HostAction, ToHost, ToPlayer } from './protocol';
import { PROTOCOL_VERSION } from './protocol';
import { cleanProfile, hashPassword } from './sanitize';
import type { Session, SessionEvents, SessionFactory, SessionStatus } from './session-api';
import { SupabaseRelay } from './supabase-relay';
import type { Transport } from './transport';
import { RATES } from './transport';

export const ROOM_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const ROOM_CODE_LENGTH = 6;
const HOST_GRACE_MS = 2500;       // presence must stay empty this long before a takeover
const ELECT_RETRY_MS = 3000;
const HELLO_RETRY_MS = 1000;
const JOIN_TIMEOUT_MS = 8000;
const PRESENCE_WAIT_MS = 3000;
const PEER_WAIT_MS = 5000;
const INPUT_QUEUE_MAX = 256;   // safety cap only; inputs are batched, not dropped
const P2P_INPUT_HZ = 15;

export class JoinDeniedError extends Error {
  constructor(readonly reason: 'password' | 'full' | 'kicked' | 'version' | 'started') {
    super(`denied:${reason}`);
  }
}
export class RoomNotFoundError extends Error {
  constructor() {
    super('room-not-found');
  }
}

const TO_HOST_TYPES = new Set(['hello', 'ready', 'profile', 'react', 'in', 'inb', 'skip', 'ping', 'bye', 'start', 'host']);

type Listeners = { [K in keyof SessionEvents]: Set<SessionEvents[K]> };

export interface SessionOptions {
  transport?: (me: PlayerId) => Transport;
  storage?: Storage;
  now?: () => number;
}

class RoomSession implements Session {
  state: RoomState | null = null;
  status: SessionStatus = 'connecting';

  private engine: HostEngine | null = null;
  private readonly clock: ClockSync;
  private readonly listeners: Listeners = { state: new Set(), status: new Set(), react: new Set(), denied: new Set(), snapshot: new Set(), gameEvent: new Set() };
  private present = new Map<PlayerId, number>();
  private firstPresence: (() => void) | null = null;
  private peerArrived: (() => void) | null = null;
  private electTimer: ReturnType<typeof setTimeout> | null = null;
  private helloTimer: ReturnType<typeof setInterval> | null = null;
  private pwHash = '';
  /** Latest password hash the host told us ('' = none), null = nothing heard yet. Used when WE become host. */
  private pwKnown: string | null = null;
  private admitted = false;
  private joinWaiter: { ok: () => void; fail: (e: Error) => void } | null = null;
  // client input limiter
  private readonly inputQueue: unknown[] = [];
  private inputSeq = 0;
  private lastInputAt = 0;
  private inputTimer: ReturnType<typeof setTimeout> | null = null;
  private relayInputHz: number = RATES.relay.inputHz;

  constructor(
    readonly code: string,
    readonly me: PlayerId,
    private readonly joinedAt: number,
    private profile: Profile,
    private readonly transport: Transport,
    private readonly nowFn: () => number,
  ) {
    this.clock = new ClockSync({
      localNow: nowFn,
      sendPing: (c, rtt) => this.sendToHost({ t: 'ping', c, r: rtt || undefined }),
    });
    transport.onMessage((env) => this.onEnvelope(env));
    transport.onPresence((peers) => this.onPresence(peers));
    transport.onConnection?.((up) => this.onConnection(up));
    transport.onLinkChange?.(() => this.engine?.refreshLinks());
  }

  // ------------------------------------------------------------ Session API

  isHost(): boolean {
    return this.engine !== null;
  }

  meAsPlayer(): Player | undefined {
    return this.state?.players.find((p) => p.id === this.me);
  }

  on<K extends keyof SessionEvents>(ev: K, cb: SessionEvents[K]): () => void {
    (this.listeners[ev] as Set<SessionEvents[K]>).add(cb);
    return () => (this.listeners[ev] as Set<SessionEvents[K]>).delete(cb);
  }

  setReady(ready: boolean): void {
    this.sendToHost({ t: 'ready', ready });
  }

  updateProfile(p: Profile): void {
    this.profile = cleanProfile(p);
    this.sendToHost({ t: 'profile', profile: this.profile });
  }

  react(emoji: string): void {
    this.sendToHost({ t: 'react', emoji });
  }

  skipIntro(): void {
    this.sendToHost({ t: 'skip' });
  }

  requestStart(): void {
    this.sendToHost({ t: 'start' });
  }

  /** Rate limited (15 msgs/s on p2p, the host-assigned budget on relay). Pending inputs are batched into one
   *  reliable message per slot, so nothing is lost even at 1 msg/s on a crowded relay. */
  sendGameInput(d: unknown): void {
    if (this.engine) return this.engine.handle(this.me, { t: 'in', d, s: ++this.inputSeq });
    this.inputQueue.push(d);
    while (this.inputQueue.length > INPUT_QUEUE_MAX) this.inputQueue.shift();
    this.pumpInput();
  }

  host(action: HostAction): void {
    this.engine?.handle(this.me, { t: 'host', action });
  }

  updateSettings(patch: Partial<RoomSettings>): void {
    this.host({ a: 'settings', patch });
  }

  now(): number {
    return this.engine ? this.nowFn() : this.clock.now();
  }

  link(): 'p2p' | 'relay' | 'none' {
    const hostId = this.state?.hostId;
    if (!hostId) return 'none';
    if (hostId !== this.me) return this.transport.linkOf(hostId);
    const peers = this.state!.players.filter((p) => !p.isBot && p.id !== this.me && p.connected);
    if (peers.length === 0) return 'p2p';
    return peers.every((p) => this.transport.linkOf(p.id) === 'p2p') ? 'p2p' : 'relay';
  }

  async leave(): Promise<void> {
    if (this.status === 'closed') return;
    if (!this.engine) this.sendToHost({ t: 'bye' });
    this.setStatus('closed');
    this.engine?.stop();
    this.engine = null;
    this.clock.stop();
    for (const t of [this.electTimer, this.inputTimer]) if (t) clearTimeout(t);
    if (this.helloTimer) clearInterval(this.helloTimer);
    await this.transport.disconnect();
  }

  // ------------------------------------------------------------ start-up (called by the factory)

  /**
   * Connect and report who else is in the channel. `expectPeers` (joining) waits a little longer for
   * the host's presence to show up: it may have been tracked only moments ago.
   */
  async connect(expectPeers: boolean): Promise<string[]> {
    const wait = (arm: (resolve: () => void) => void, ms: number) =>
      new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, ms);
        arm(() => (clearTimeout(timer), resolve()));
      });
    const first = wait((resolve) => (this.firstPresence = resolve), PRESENCE_WAIT_MS);
    await this.transport.connect(this.code, this.joinedAt);
    await first;
    const others = () => [...this.present.keys()].filter((id) => id !== this.me);
    if (expectPeers && others().length === 0) await wait((resolve) => (this.peerArrived = resolve), PEER_WAIT_MS);
    return others();
  }

  startAsHost(settings: Partial<RoomSettings>): void {
    const me: Player = { ...this.profile, id: this.me, joinedAt: this.joinedAt, connected: true, ready: true, isBot: false, muted: false, spectator: false };
    this.becomeEngine(createInitialState(this.code, me, settings));
    this.setStatus('connected');
  }

  /** Send `hello` until the host answers with the room state (or denies us). */
  async startAsPlayer(password: string): Promise<void> {
    this.pwHash = await hashPassword(this.code, password);
    const done = new Promise<void>((ok, fail) => {
      this.joinWaiter = { ok, fail };
      setTimeout(() => fail(new Error('timeout')), JOIN_TIMEOUT_MS);
    });
    this.startHello();
    try {
      await done;
    } finally {
      this.joinWaiter = null;
    }
  }

  // ------------------------------------------------------------ host side

  private becomeEngine(state: RoomState): void {
    this.engine = new HostEngine(state, {
      me: this.me,
      now: this.nowFn,
      send: (to, m) => (to === this.me ? this.onToPlayer(this.me, m) : this.transport.send({ from: this.me, to, m })),
      sendAll: (m) => this.transport.send({ from: this.me, to: '*', m }),
      publish: (s) => {
        this.transport.send({ from: this.me, to: '*', m: { t: 'state', s } });
        this.applyState(s);
      },
      budgetFor: (peer) => this.transport.budgetFor?.(peer) ?? RATES.p2p,
      linkOf: (peer) => this.transport.linkOf(peer),
      setSimulatedLatency: (ms) => this.transport.setSimulatedLatency(ms),
      onPasswordHash: (h) => (this.pwKnown = h),
    });
    this.transport.setHost(this.me);
    this.clock.stop();
    this.engine.onPresence(this.present);
    this.applyState(this.engine.publicState());
  }

  private takeOver(): void {
    const last = this.state;
    if (!last) return;
    const remaining = last.phaseEndsAt > 0 ? last.phaseEndsAt - this.clock.now() : 0;
    this.becomeEngine(last);
    this.engine?.takeOver(remaining, this.pwKnown ?? this.pwHash);
    this.setStatus('connected');
  }

  private onEnvelope(env: Envelope): void {
    if (env.to !== '*' && env.to !== this.me) return;
    const m = env.m;
    if (m.t === 'sig') return;
    if (this.engine) {
      if (TO_HOST_TYPES.has(m.t) && env.from !== this.me) this.engine.handle(env.from, m as ToHost);
      else if ((m.t === 'state' || m.t === 'snap') && env.from !== this.me) this.onRivalHost(env.from, m);
    } else if (!TO_HOST_TYPES.has(m.t) || m.t === 'react') {
      this.onToPlayer(env.from, m as ToPlayer);
    }
  }

  // ------------------------------------------------------------ player side

  private onToPlayer(from: PlayerId, m: ToPlayer): void {
    const hostId = this.state?.hostId;
    switch (m.t) {
      case 'state':
        if (from === this.me || from === m.s.hostId) this.acceptState(m.s);
        break;
      case 'denied':
        this.joinWaiter?.fail(new JoinDeniedError(m.reason));
        this.emit('denied', m.reason);
        break;
      case 'pw':
        if (from === hostId) this.pwKnown = m.h;
        break;
      case 'kicked':
        this.emit('denied', 'kicked');
        void this.leave();
        break;
      default:
        if (from !== this.me && from !== hostId) return; // only the host speaks to players
        if (m.t === 'snap') this.emit('snapshot', m.g, m.k);
        else if (m.t === 'ev') this.emit('gameEvent', m.e);
        else if (m.t === 'react') this.emit('react', m.from, m.emoji);
        else if (m.t === 'pong') this.clock.onPong(m.c, m.h);
        else if (m.t === 'rate') this.relayInputHz = m.inputHz;
    }
  }

  /**
   * We are host and somebody else sent host traffic (a RoomState of its own, or game snapshots): two hosts.
   * The earliest joinedAt keeps hosting (ties: smaller id). The loser steps down and re-hellos; the winner
   * re-publishes at once so the loser (and any player that follows it) learns who won.
   */
  private onRivalHost(from: PlayerId, m: Extract<ToPlayer, { t: 'state' | 'snap' }>): void {
    if (m.t === 'state' && m.s.hostId !== from) return; // relayed state, not from a host
    if (m.t === 'state' && m.s.code !== this.code) return;
    const theirs = this.present.get(from) ?? (m.t === 'state' ? m.s.players.find((p) => p.id === from)?.joinedAt : undefined);
    if (theirs === undefined) return;
    const iWin = this.joinedAt < theirs || (this.joinedAt === theirs && this.me < from);
    if (iWin) return void this.engine?.assertHost();
    this.engine?.stop();
    this.engine = null;
    this.pwHash = this.pwKnown ?? this.pwHash; // our hello must carry the room's password hash
    this.admitted = true;                       // we are in this room already; just ask the winner to keep our seat
    if (m.t === 'state') this.acceptState(m.s);
    this.startHello();
  }

  /** Newer version wins. A different host is accepted once (host change) if that host is present. */
  private acceptState(s: RoomState): void {
    const cur = this.state;
    if (cur && s.version <= cur.version && !(s.hostId !== cur.hostId && this.present.has(s.hostId))) return;
    if (s.players.some((p) => p.id === this.me)) {
      this.admitted = true;
      if (this.helloTimer) clearInterval(this.helloTimer);
      this.helloTimer = null;
    } else if (!this.admitted) {
      return; // a broadcast that predates our admission: keep saying hello
    } else {
      this.startHello(); // we were dropped from the room (e.g. lobby ghost sweep): ask to be added again
    }
    this.applyState(s);
    if (this.status !== 'connected') this.setStatus('connected');
    this.joinWaiter?.ok();
  }

  private applyState(s: RoomState): void {
    const hostChanged = this.state?.hostId !== s.hostId;
    this.state = s;
    if (hostChanged && s.hostId !== this.me) {
      this.transport.setHost(s.hostId);
      this.clock.start();
    }
    this.emit('state', s);
  }

  private startHello(): void {
    const send = () => {
      const s = this.state;
      const known = s && s.hostId !== this.me && this.present.has(s.hostId) ? [s.hostId] : [...this.present.keys()].filter((id) => id !== this.me);
      for (const to of known) {
        this.transport.send({ from: this.me, to, m: { t: 'hello', profile: this.profile, pwHash: this.pwHash, clientVersion: PROTOCOL_VERSION } });
      }
    };
    if (this.helloTimer) clearInterval(this.helloTimer);
    send();
    this.helloTimer = setInterval(send, HELLO_RETRY_MS);
  }

  private sendToHost(m: ToHost): void {
    if (this.engine) this.engine.handle(this.me, m);
    else if (this.state) this.transport.send({ from: this.me, to: this.state.hostId, m });
  }

  private pumpInput(): void {
    if (this.inputTimer || this.inputQueue.length === 0) return;
    const hostId = this.state?.hostId;
    const hz = hostId && this.transport.linkOf(hostId) === 'p2p' ? P2P_INPUT_HZ : this.relayInputHz;
    const wait = this.lastInputAt + 1000 / hz - this.nowFn();
    if (wait > 0) {
      this.inputTimer = setTimeout(() => ((this.inputTimer = null), this.pumpInput()), wait);
      return;
    }
    this.lastInputAt = this.nowFn();
    this.sendToHost({ t: 'inb', ds: this.inputQueue.splice(0), s: ++this.inputSeq });
    this.pumpInput();
  }

  // ------------------------------------------------------------ presence and host election

  private onPresence(peers: { id: PlayerId; joinedAt: number }[]): void {
    this.present = new Map(peers.map((p) => [p.id, p.joinedAt]));
    this.present.set(this.me, this.joinedAt);
    this.firstPresence?.();
    this.firstPresence = null;
    if (peers.some((p) => p.id !== this.me)) this.peerArrived?.();
    if (this.engine) this.engine.onPresence(this.present);
    else if (this.status === 'reconnecting' && this.state?.hostId === this.me && this.present.size === 1) this.takeOver(); // we were the host and nobody else is left
    else this.watchHost();
  }

  /** Start (or cancel) the takeover countdown depending on whether the host is still around. */
  private watchHost(): void {
    const s = this.state;
    if (!s || this.status === 'closed') return;
    if (this.present.has(s.hostId) && s.hostId !== this.me) {
      if (this.electTimer) clearTimeout(this.electTimer);
      this.electTimer = null;
    } else if (!this.electTimer && this.status === 'connected') {
      this.electTimer = setTimeout(() => this.elect(), HOST_GRACE_MS);
    }
  }

  private elect(): void {
    this.electTimer = null;
    const s = this.state;
    if (!s || this.engine || this.status !== 'connected') return;
    if (this.present.has(s.hostId) && s.hostId !== this.me) return;
    const next = s.players
      .filter((p) => !p.isBot && p.id !== s.hostId && this.present.has(p.id))
      .sort((a, b) => a.joinedAt - b.joinedAt || a.id.localeCompare(b.id))[0];
    if (next?.id === this.me) this.takeOver();
    else this.electTimer = setTimeout(() => this.elect(), ELECT_RETRY_MS); // the elected player may still be coming
  }

  private onConnection(up: boolean): void {
    if (this.status === 'closed') return;
    if (!up) {
      // We cannot reach anybody: stop acting as host (the others will elect a new one).
      this.engine?.stop();
      this.engine = null;
      this.setStatus('reconnecting');
    } else {
      this.startHello();
    }
  }

  // ------------------------------------------------------------ events

  private setStatus(st: SessionStatus): void {
    if (this.status === st) return;
    this.status = st;
    this.emit('status', st);
  }

  private emit<K extends keyof SessionEvents>(ev: K, ...args: Parameters<SessionEvents[K]>): void {
    for (const cb of [...this.listeners[ev]]) (cb as (...a: Parameters<SessionEvents[K]>) => void)(...args);
  }
}

// ---------------------------------------------------------------- factory

function randomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(ROOM_CODE_LENGTH));
  return [...bytes].map((b) => ROOM_CODE_ALPHABET[b % ROOM_CODE_ALPHABET.length]).join('');
}

export function normalizeCode(raw: string): string {
  return raw.trim().toUpperCase();
}

export function isValidCode(code: string): boolean {
  return code.length === ROOM_CODE_LENGTH && [...code].every((c) => ROOM_CODE_ALPHABET.includes(c));
}

function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() {
      return m.size;
    },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

export function createSessionFactory(opts: SessionOptions = {}): SessionFactory {
  const nowFn = opts.now ?? Date.now;
  const storage = opts.storage ?? (typeof localStorage !== 'undefined' ? localStorage : memoryStorage());
  const makeTransport = opts.transport ?? ((me: PlayerId) => new HybridTransport(me, new SupabaseRelay(me)));

  /** Player id + joinedAt of this device in this room (survives reloads). */
  const identity = (code: string): { id: PlayerId; joinedAt: number } => {
    const key = `r:${code}:me`;
    try {
      const saved = JSON.parse(storage.getItem(key) ?? 'null') as { id?: string; joinedAt?: number } | null;
      if (saved?.id && typeof saved.joinedAt === 'number') return { id: saved.id, joinedAt: saved.joinedAt };
    } catch {
      /* fall through to a fresh identity */
    }
    const fresh = { id: crypto.randomUUID(), joinedAt: nowFn() };
    try {
      storage.setItem(key, JSON.stringify(fresh));
    } catch {
      /* storage full / blocked: the room still works, just without rejoin */
    }
    return fresh;
  };

  const open = (code: string, profile: Profile): { session: RoomSession; joinedAt: number } => {
    const { id, joinedAt } = identity(code);
    return { session: new RoomSession(code, id, joinedAt, cleanProfile(profile), makeTransport(id), nowFn), joinedAt };
  };

  return {
    async create(profile, settings = {}) {
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = randomCode();
        const { session } = open(code, profile);
        const others = await session.connect(false);
        if (others.length === 0) {
          session.startAsHost({ ...DEFAULT_SETTINGS, ...settings });
          return session;
        }
        await session.leave(); // code already in use: try another one
      }
      throw new Error('no-free-room-code');
    },

    async join(rawCode, profile, password = '') {
      const code = normalizeCode(rawCode);
      if (!isValidCode(code)) throw new RoomNotFoundError();
      const { session } = open(code, profile);
      try {
        const others = await session.connect(true);
        if (others.length === 0) throw new RoomNotFoundError();
        await session.startAsPlayer(password);
        return session;
      } catch (e) {
        await session.leave();
        throw e;
      }
    },
  };
}
