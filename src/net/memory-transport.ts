// In-process transport for unit tests. One MemoryBus = the "internet"; each peer gets a
// MemoryTransport. Supports latency, dropping a peer (network loss) and restoring it.
// Delivery is always asynchronous (microtask, or setTimeout when latency > 0) like a real network.

import type { PlayerId } from '../core/types';
import type { Envelope } from './protocol';
import { OutDelay } from './latency';
import type { LinkBudget, PresenceInfo, Transport } from './transport';
import { RATES } from './transport';

export class MemoryBus {
  /** Latency applied to every delivery (ms). */
  latencyMs = 0;
  private readonly rooms = new Map<string, Map<PlayerId, MemoryTransport>>();

  transport(me: PlayerId, link: 'p2p' | 'relay' = 'p2p'): MemoryTransport {
    return new MemoryTransport(this, me, link);
  }

  /** Simulate a lost connection: the peer disappears from presence and hears nothing. */
  drop(id: PlayerId): void {
    for (const room of this.rooms.values()) room.get(id)?.setUp(false);
  }

  /** Bring a dropped peer back (like supabase-js rejoining). */
  restore(id: PlayerId): void {
    for (const room of this.rooms.values()) room.get(id)?.setUp(true);
  }

  /** @internal */
  room(code: string): Map<PlayerId, MemoryTransport> {
    let r = this.rooms.get(code);
    if (!r) this.rooms.set(code, (r = new Map()));
    return r;
  }

  /** @internal */
  deliver(fn: () => void, extraMs: number): void {
    const ms = this.latencyMs + extraMs;
    if (ms > 0) setTimeout(fn, ms);
    else queueMicrotask(fn);
  }
}

export class MemoryTransport implements Transport {
  joinedAt = 0;
  up = false;
  private code = '';
  private msgCb: (env: Envelope) => void = () => {};
  private presenceCb: (peers: PresenceInfo[]) => void = () => {};
  private connCb: (up: boolean) => void = () => {};
  private readonly delay = new OutDelay();

  constructor(
    private readonly bus: MemoryBus,
    readonly me: PlayerId,
    private readonly link: 'p2p' | 'relay',
  ) {}

  async connect(code: string, joinedAt: number): Promise<void> {
    this.code = code;
    this.joinedAt = joinedAt;
    this.bus.room(code).set(this.me, this);
    this.up = true;
    this.publishPresence();
  }

  send(env: Envelope): void {
    if (!this.up) return;
    const wire = structuredClone(env); // like a real network: receivers never share objects
    this.delay.run(() => {
      for (const peer of this.bus.room(this.code).values()) {
        if (peer === this || !peer.up) continue;
        if (env.to !== '*' && env.to !== peer.me) continue;
        this.bus.deliver(() => peer.up && peer.msgCb(wire), 0);
      }
    });
  }

  onMessage(cb: (env: Envelope) => void): void {
    this.msgCb = cb;
  }

  onPresence(cb: (peers: PresenceInfo[]) => void): void {
    this.presenceCb = cb;
  }

  onConnection(cb: (up: boolean) => void): void {
    this.connCb = cb;
  }

  linkOf(peer: PlayerId): 'p2p' | 'relay' | 'none' {
    const t = this.bus.room(this.code).get(peer);
    return t?.up ? this.link : 'none';
  }

  budgetFor(): LinkBudget {
    return this.link === 'p2p' ? RATES.p2p : RATES.relay;
  }

  setHost(): void {
    /* no star topology in memory: everybody can reach everybody */
  }

  setSimulatedLatency(ms: number): void {
    this.delay.ms = ms;
  }

  async disconnect(): Promise<void> {
    this.up = false;
    this.bus.room(this.code).delete(this.me);
    this.publishPresence();
  }

  /** @internal drop / restore */
  setUp(up: boolean): void {
    if (this.up === up) return;
    this.up = up;
    this.connCb(up);
    this.publishPresence();
  }

  private publishPresence(): void {
    for (const peer of this.bus.room(this.code).values()) {
      this.bus.deliver(() => {
        if (!peer.up) return;
        const list = [...this.bus.room(this.code).values()].filter((t) => t.up);
        peer.presenceCb(list.map((t) => ({ id: t.me, joinedAt: t.joinedAt, online: true })));
      }, 0);
    }
  }
}
