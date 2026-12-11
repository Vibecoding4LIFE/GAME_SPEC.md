// Hybrid transport: WebRTC data channels where possible, the relay (Supabase) everywhere else.
//
// - The host offers a P2P link to every present player (see webrtc.ts). Until a link is open - and
//   whenever it closes - traffic to that peer goes through the relay. Attempts time out after
//   `p2pTimeoutMs` (6 s) and are retried a few times. Messages go over exactly one path, never both.
// - Relay budget (Supabase Free: 100 events/s per project, each delivered copy counts). Let n = number
//   of present players WITHOUT an open P2P link, s = snapshot Hz and i = input Hz per relay peer:
//     snapshot cost / s : n + 1   when nobody has P2P (one broadcast: 1 send + n deliveries)
//                         2 * n   otherwise (one point-to-point message each: 1 send + 1 delivery)
//     input cost / s    : 2 * n * i   (1 send + 1 delivery)
//     relayEvents(s, i) = snapshotCost * s + 2 * n * i
//   We want relayEvents + RESERVED <= RELAY_BUDGET (70/s, RESERVED = 10/s for presence, state, pings,
//   signalling). Start at the nominal RATES.relay (5 Hz, 6 Hz) and scale both by
//   f = min(1, (RELAY_BUDGET - RESERVED) / relayEvents), never below 1 Hz (12 relay peers still fit:
//   13 + 24 = 37 events/s). The result is exposed through budgetFor() / relayLoad().

import type { PlayerId } from '../core/types';
import type { Envelope } from './protocol';
import { OutDelay } from './latency';
import type { LinkBudget, PresenceInfo, Transport } from './transport';
import { RATES } from './transport';
import { WebRtcStar } from './webrtc';

export const RELAY_BUDGET = 70;
export const RELAY_RESERVED = 10;
const MAX_ATTEMPTS = 3;
const RETRY_MS = 10_000;

export interface HybridOptions {
  p2pTimeoutMs?: number;
  /** Force WebRTC on/off (default: on when RTCPeerConnection exists). */
  rtc?: boolean;
}

export interface RelayLoad {
  relayPeers: number;
  budget: LinkBudget;
  eventsPerSec: number;
}

/** Pure budget formula, see header comment. */
export function relayBudget(relayPeers: number, anyP2p: boolean): RelayLoad {
  const nominal = RATES.relay;
  const n = relayPeers;
  if (n === 0) return { relayPeers: 0, budget: nominal, eventsPerSec: 0 };
  const events = (s: number, i: number) => (anyP2p ? 2 * n : n + 1) * s + 2 * n * i;
  const f = Math.min(1, (RELAY_BUDGET - RELAY_RESERVED) / events(nominal.snapshotHz, nominal.inputHz));
  const round = (x: number) => Math.floor(x * 10) / 10; // round down: never exceed the budget
  const budget = { snapshotHz: round(Math.max(1, nominal.snapshotHz * f)), inputHz: round(Math.max(1, nominal.inputHz * f)) };
  return { relayPeers: n, budget, eventsPerSec: events(budget.snapshotHz, budget.inputHz) };
}

export class HybridTransport implements Transport {
  private readonly star: WebRtcStar | null;
  private readonly timeoutMs: number;
  private host: PlayerId = '';
  private peers: PresenceInfo[] = [];
  private readonly attempts = new Map<PlayerId, { tries: number; timer: ReturnType<typeof setTimeout> | null }>();
  private msgCb: (env: Envelope) => void = () => {};
  private presenceCb: (peers: PresenceInfo[]) => void = () => {};
  private linkCb: (peer: PlayerId) => void = () => {};
  private readonly delay = new OutDelay();

  constructor(
    readonly me: PlayerId,
    private readonly relay: Transport,
    opts: HybridOptions = {},
  ) {
    this.timeoutMs = opts.p2pTimeoutMs ?? 6000;
    const rtc = opts.rtc ?? WebRtcStar.supported();
    this.star = rtc
      ? new WebRtcStar({
          sendSignal: (to, sig) => this.relay.send({ from: this.me, to, m: { t: 'sig', ...sig } }),
          onMessage: (env) => this.msgCb(env),
          onLink: (peer, open) => this.onLink(peer, open),
        })
      : null;

    relay.onMessage((env) => {
      if (env.m.t === 'sig') void this.star?.handleSignal(env.from, env.m).catch(() => {});
      else this.msgCb(env);
    });
    relay.onPresence((peers) => {
      this.peers = peers;
      this.reconcile();
      this.presenceCb(peers);
    });
  }

  connect(code: string, joinedAt: number): Promise<void> {
    return this.relay.connect(code, joinedAt);
  }

  send(env: Envelope): void {
    this.delay.run(() => this.route(env));
  }

  onMessage(cb: (env: Envelope) => void): void {
    this.msgCb = cb;
  }

  onPresence(cb: (peers: PresenceInfo[]) => void): void {
    this.presenceCb = cb;
  }

  onConnection(cb: (up: boolean) => void): void {
    this.relay.onConnection?.(cb);
  }

  onLinkChange(cb: (peer: PlayerId) => void): void {
    this.linkCb = cb;
  }

  linkOf(peer: PlayerId): 'p2p' | 'relay' | 'none' {
    return this.star?.isOpen(peer) ? 'p2p' : this.relay.linkOf(peer);
  }

  budgetFor(peer: PlayerId): LinkBudget {
    return this.linkOf(peer) === 'p2p' ? RATES.p2p : this.relayLoad().budget;
  }

  /** Estimated relay usage and the per-peer rates derived from it (host side). */
  relayLoad(): RelayLoad {
    const others = this.peers.filter((p) => p.id !== this.me);
    const p2p = others.filter((p) => this.star?.isOpen(p.id)).length;
    return relayBudget(others.length - p2p, p2p > 0);
  }

  setHost(hostId: PlayerId): void {
    this.host = hostId;
    this.relay.setHost(hostId);
    if (hostId !== this.me) this.dropAttempts();
    this.reconcile();
  }

  setSimulatedLatency(ms: number): void {
    this.delay.ms = ms;
    this.relay.setSimulatedLatency(ms); // signalling and relay messages are delayed too
  }

  async disconnect(): Promise<void> {
    this.dropAttempts();
    this.star?.closeAll();
    await this.relay.disconnect();
  }

  // ------------------------------------------------------------ internals

  private route(env: Envelope): void {
    if (env.to !== '*') return this.sendTo(env.to, env);
    const targets = this.peers.filter((p) => p.id !== this.me);
    if (!targets.some((p) => this.star?.isOpen(p.id))) return this.relay.send(env); // one relay broadcast
    for (const p of targets) this.sendTo(p.id, { ...env, to: p.id });
  }

  private sendTo(peer: PlayerId, env: Envelope): void {
    if (!this.star?.send(peer, env)) this.relay.send(env);
  }

  /** Host: make sure every present player has (or is getting) a P2P link; forget the gone ones. */
  private reconcile(): void {
    if (!this.star) return;
    const present = new Set(this.peers.map((p) => p.id));
    for (const id of [...this.attempts.keys()]) {
      if (!present.has(id)) this.dropAttempt(id);
    }
    if (this.host !== this.me) return;
    for (const p of this.peers) {
      if (p.id !== this.me && !this.star.isOpen(p.id) && !this.attempts.has(p.id)) this.attempt(p.id, 0);
    }
  }

  private attempt(peer: PlayerId, tries: number): void {
    const entry = { tries: tries + 1, timer: null as ReturnType<typeof setTimeout> | null };
    this.attempts.set(peer, entry);
    this.star?.offerTo(peer).catch(() => {});
    entry.timer = setTimeout(() => {
      if (this.star?.isOpen(peer)) return;
      this.star?.close(peer); // timed out: stay on the relay and maybe try again later
      this.retryLater(peer, entry.tries);
    }, this.timeoutMs);
  }

  private retryLater(peer: PlayerId, tries: number): void {
    if (tries >= MAX_ATTEMPTS) return; // keep the entry so reconcile() does not start over
    this.attempts.set(peer, { tries, timer: setTimeout(() => this.reattempt(peer, tries), RETRY_MS) });
  }

  private reattempt(peer: PlayerId, tries: number): void {
    this.attempts.delete(peer);
    if (this.host === this.me && this.peers.some((p) => p.id === peer)) this.attempt(peer, tries);
  }

  private onLink(peer: PlayerId, open: boolean): void {
    const a = this.attempts.get(peer);
    if (open) {
      if (a?.timer) clearTimeout(a.timer);
      this.attempts.set(peer, { tries: 0, timer: null });
    } else if (this.host === this.me && this.peers.some((p) => p.id === peer)) {
      this.retryLater(peer, a?.tries || 1);
    }
    this.linkCb(peer);
  }

  private dropAttempt(peer: PlayerId): void {
    const a = this.attempts.get(peer);
    if (a?.timer) clearTimeout(a.timer);
    this.attempts.delete(peer);
    this.star?.close(peer);
  }

  private dropAttempts(): void {
    [...this.attempts.keys()].forEach((p) => this.dropAttempt(p));
  }
}
