// Transport abstraction. room.ts only talks to this interface, so the underlying channel
// (Supabase relay, WebRTC, hybrid, or an in-memory fake for tests) can be swapped.

import type { PlayerId } from '../core/types';
import type { Envelope } from './protocol';

export interface PresenceInfo {
  id: PlayerId;
  joinedAt: number;   // first join time of this player id in this room (persisted across reconnects)
  online: boolean;
}

export interface Transport {
  readonly me: PlayerId;
  /** Connect to room `code`. Resolves once subscribed. */
  connect(code: string, joinedAt: number): Promise<void>;
  /** Send an envelope. to='*' broadcasts (host only), otherwise point-to-point. */
  send(env: Envelope): void;
  onMessage(cb: (env: Envelope) => void): void;
  /** Fires whenever the set of present peers changes (lobby membership, host election). */
  onPresence(cb: (peers: PresenceInfo[]) => void): void;
  /** Link quality per peer, for the lobby UI. */
  linkOf(peer: PlayerId): 'p2p' | 'relay' | 'none';
  /** Tell the transport who the host is (WebRTC builds a star around it). */
  setHost(hostId: PlayerId): void;
  /** Artificial latency for the debug menu. */
  setSimulatedLatency(ms: number): void;
  disconnect(): Promise<void>;
  /** Optional: per-peer snapshot/input rates the link can afford. Absent = p2p rates. */
  budgetFor?(peer: PlayerId): LinkBudget;
  /** Optional: fires when the underlying connection drops (false) or comes back (true). */
  onConnection?(cb: (up: boolean) => void): void;
  /** Optional: fires when the link type of a peer changed (p2p opened/closed). */
  onLinkChange?(cb: (peer: PlayerId) => void): void;
}

export interface LinkBudget {
  snapshotHz: number;
  inputHz: number;
}

/** Budget-friendly rates. Relay rates keep 12 players under Supabase Free's 100 events/s. */
export const RATES = {
  p2p: { snapshotHz: 20, inputHz: 30 },
  relay: { snapshotHz: 5, inputHz: 6 },
} as const;
