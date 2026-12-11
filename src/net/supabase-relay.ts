// Transport over Supabase Realtime (Broadcast + Presence). Used for presence, WebRTC signalling and
// as the fallback relay when a P2P link is not available.
//
// Channels (see docs/DESIGN.md for the message budget; Free = 100 events/s per project, every
// delivered copy counts):
//   r:<CODE>             presence (key = player id, meta {joinedAt}) + host -> everyone broadcast ('*').
//   r:<CODE>:p:<ID>      private pair channel of player ID. ID subscribes to it; the host subscribes to
//                        it as well. Host -> ID and ID -> host both travel here, and with `self:false`
//                        each message is delivered to exactly one other client (2 events per message).
//
// Deviation from "player -> host goes to the host's inbox": a shared host inbox would have to be
// subscribed by every player (to send on it) and would fan every input out to all of them
// (N copies per input). The pair channel avoids that.

import { createClient, type RealtimeChannel, type SupabaseClient } from '@supabase/supabase-js';
import type { PlayerId } from '../core/types';
import type { Envelope } from './protocol';
import { OutDelay } from './latency';
import type { PresenceInfo, Transport } from './transport';

const DEFAULT_URL = 'https://wvaycgwwoxblgplzilyd.supabase.co';
const DEFAULT_KEY = 'sb_publishable_g5be-dz7Mi_ftdTM3Ery1w_PGB6I8Ue';
const EVENT = 'm';
const SUBSCRIBE_TIMEOUT_MS = 10_000;
const MAX_QUEUE = 40;

export interface RelayOptions {
  url?: string;
  key?: string;
}

interface Pair {
  channel: RealtimeChannel;
  ready: boolean;
  queue: Envelope[];
}

export class SupabaseRelay implements Transport {
  private client: SupabaseClient | null = null;
  private main: RealtimeChannel | null = null;
  private readonly pairs = new Map<PlayerId, Pair>();
  private code = '';
  private joinedAt = 0;
  private host: PlayerId = '';
  private msgCb: (env: Envelope) => void = () => {};
  private presenceCb: (peers: PresenceInfo[]) => void = () => {};
  private connCb: (up: boolean) => void = () => {};
  private readonly delay = new OutDelay();
  private peers: PresenceInfo[] = [];

  constructor(
    readonly me: PlayerId,
    private readonly opts: RelayOptions = {},
  ) {}

  async connect(code: string, joinedAt: number): Promise<void> {
    this.code = code;
    this.joinedAt = joinedAt;
    const env = import.meta.env as Record<string, string | undefined> | undefined;
    this.client = createClient(this.opts.url ?? env?.VITE_SUPABASE_URL ?? DEFAULT_URL, this.opts.key ?? env?.VITE_SUPABASE_KEY ?? DEFAULT_KEY, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      realtime: { params: { eventsPerSecond: 60 } },
    });

    const main = this.client.channel(`r:${code}`, { config: { broadcast: { self: false, ack: false }, presence: { key: this.me } } });
    main.on('broadcast', { event: EVENT }, ({ payload }) => this.msgCb(payload as Envelope));
    main.on('presence', { event: 'sync' }, () => this.emitPresence());
    this.main = main;

    await Promise.all([
      this.subscribe(main, () => void main.track({ joinedAt: this.joinedAt })),
      this.openPair(this.me).ready,
    ]);
  }

  send(env: Envelope): void {
    this.delay.run(() => {
      if (env.to === '*') {
        this.fire(this.main, env);
      } else {
        // The host talks on the receiver's pair channel; everybody else on their own (= to the host).
        const pairId = this.host === this.me ? env.to : this.me;
        this.fire(this.pairFor(pairId), env);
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

  linkOf(peer: PlayerId): 'relay' | 'none' {
    return this.peers.some((p) => p.id === peer) ? 'relay' : 'none';
  }

  /** The host listens on the pair channel of every player; players only on their own. */
  setHost(hostId: PlayerId): void {
    this.host = hostId;
    this.syncPairs();
  }

  setSimulatedLatency(ms: number): void {
    this.delay.ms = ms;
  }

  async disconnect(): Promise<void> {
    const client = this.client;
    this.client = null;
    this.main = null;
    this.pairs.clear();
    if (client) await client.removeAllChannels();
  }

  // ------------------------------------------------------------ internals

  /** Subscribe and resolve at the first SUBSCRIBED; later SUBSCRIBED = supabase-js rejoined. */
  private subscribe(channel: RealtimeChannel, onJoined?: () => void): Promise<void> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('relay-timeout')), SUBSCRIBE_TIMEOUT_MS);
      let first = true;
      channel.subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          onJoined?.();
          if (first) {
            first = false;
            clearTimeout(timer);
            resolve();
          } else if (channel === this.main) {
            this.connCb(true);
          }
        } else if (channel === this.main && (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED')) {
          this.connCb(false);
        }
      });
    });
  }

  /** Open (or return) the pair channel of `id` with a listener for incoming envelopes. */
  private openPair(id: PlayerId): { ready: Promise<void> } {
    const existing = this.pairs.get(id);
    if (existing) return { ready: Promise.resolve() };
    const channel = this.client!.channel(`r:${this.code}:p:${id}`, { config: { broadcast: { self: false, ack: false } } });
    channel.on('broadcast', { event: EVENT }, ({ payload }) => this.msgCb(payload as Envelope));
    const pair: Pair = { channel, ready: false, queue: [] };
    this.pairs.set(id, pair);
    const ready = this.subscribe(channel, () => {
      pair.ready = true;
      pair.queue.splice(0).forEach((e) => this.fire(pair.channel, e));
    });
    ready.catch(() => this.pairs.delete(id)); // retried on the next send
    return { ready };
  }

  private pairFor(id: PlayerId): Pair | null {
    if (!this.client) return null;
    this.openPair(id);
    return this.pairs.get(id) ?? null;
  }

  private fire(target: RealtimeChannel | Pair | null, env: Envelope): void {
    if (!target) return;
    if ('channel' in target) {
      if (!target.ready) {
        if (target.queue.length < MAX_QUEUE) target.queue.push(env);
        return;
      }
      target = target.channel;
    }
    target.send({ type: 'broadcast', event: EVENT, payload: env }).catch(() => {});
  }

  /** Host: listen on every present player's pair channel; others: only on our own. */
  private syncPairs(): void {
    if (!this.client) return;
    const wanted = new Set<PlayerId>([this.me]);
    if (this.host === this.me) this.peers.forEach((p) => wanted.add(p.id));
    for (const id of wanted) this.openPair(id);
    for (const [id, pair] of this.pairs) {
      if (!wanted.has(id)) {
        this.pairs.delete(id);
        void this.client.removeChannel(pair.channel);
      }
    }
  }

  private emitPresence(): void {
    const state = this.main?.presenceState<{ joinedAt: number }>() ?? {};
    this.peers = Object.entries(state).map(([id, metas]) => ({
      id,
      joinedAt: Math.min(...metas.map((m) => m.joinedAt)),
      online: true,
    }));
    this.syncPairs();
    this.presenceCb(this.peers);
  }
}
