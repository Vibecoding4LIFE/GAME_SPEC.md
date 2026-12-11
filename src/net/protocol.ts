// Wire protocol between host and players. All messages are small JSON objects with a `t` tag.
// Routing rule: players only ever send to the host; the host sends to one player or to all.

import type { PlayerId, Profile, RoomState } from '../core/types';

/** Player -> host */
export type ToHost =
  | { t: 'hello'; profile: Profile; pwHash: string; clientVersion: string } // join / rejoin
  | { t: 'ready'; ready: boolean }
  | { t: 'profile'; profile: Profile }
  | { t: 'react'; emoji: string }                         // emoji / sticker reaction (rate-limited)
  | { t: 'in'; d: unknown; s: number }                    // single game input (host-local path), s = seq
  | { t: 'inb'; ds: unknown[]; s: number }                // batch of game inputs, sent reliably, s = seq of the batch
  | { t: 'skip' }                                         // "I know this game" on intro card
  | { t: 'ping'; c: number; r?: number }                  // clock sync, c = client send time, r = last measured RTT
  | { t: 'bye' }                                          // player leaves on purpose
  | { t: 'start' }                                        // any player may start once everyone is ready (unless settings.hostOnlyStart)
  | { t: 'host'; action: HostAction };                    // only accepted from the host player itself

export type HostAction =
  | { a: 'settings'; patch: Partial<RoomState['settings']> }
  | { a: 'start'; force?: boolean }
  | { a: 'kick'; id: PlayerId }
  | { a: 'mute'; id: PlayerId; muted: boolean }
  | { a: 'rename'; id: PlayerId; name: string }
  | { a: 'team'; id: PlayerId; team: 0 | 1 }
  | { a: 'addBot' }
  | { a: 'removeBot'; id: PlayerId }
  | { a: 'toLobby' }
  | { a: 'again'; newSelection: boolean }
  | { a: 'debugStartGame'; gameId: string }
  | { a: 'debugPing'; ms: number }
  | { a: 'debugSkipPhase' };                              // end the current phase timer right now (debug menu)

/** Host -> player(s) */
export type ToPlayer =
  | { t: 'state'; s: RoomState }                          // full authoritative room state
  | { t: 'snap'; g: unknown; k: number }                  // game snapshot, k = tick
  | { t: 'ev'; e: unknown }                               // one-off game event
  | { t: 'react'; from: PlayerId; emoji: string }
  | { t: 'pong'; c: number; h: number }                   // h = host clock at reply
  | { t: 'denied'; reason: 'password' | 'full' | 'kicked' | 'version' | 'started' }
  | { t: 'rate'; inputHz: number }                        // host tells a relay peer its input budget
  | { t: 'kicked' }
  // Current password hash, sent point-to-point to every admitted player and NEVER inside RoomState or a broadcast.
  // Players keep it in memory so a newly elected host can keep enforcing the password. '' = no password.
  | { t: 'pw'; h: string };

/** WebRTC signalling, carried over the relay by net/hybrid.ts and never seen by room.ts. */
export interface SigMsg {
  t: 'sig';
  k: 'offer' | 'answer' | 'ice';
  d: unknown;          // RTCSessionDescriptionInit or RTCIceCandidateInit
}

export type AnyMsg = ToHost | ToPlayer | SigMsg;

/** Envelope used on every transport. */
export interface Envelope {
  from: PlayerId;
  to: PlayerId | '*';      // '*' = everyone
  m: AnyMsg;
}

export const PROTOCOL_VERSION = '1';
