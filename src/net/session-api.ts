// The API the UI uses to talk to a room. Implemented by net/room.ts (RoomSession).
// UI code must only depend on this interface (plus core/types), never on transports directly.

import type { Player, PlayerId, Profile, RoomSettings, RoomState } from '../core/types';
import type { HostAction } from './protocol';

export type SessionStatus = 'connecting' | 'connected' | 'reconnecting' | 'closed';

export interface SessionEvents {
  state: (s: RoomState) => void;                       // every authoritative state change
  status: (st: SessionStatus) => void;
  react: (from: PlayerId, emoji: string) => void;      // emoji/sticker reactions
  denied: (reason: 'password' | 'full' | 'kicked' | 'version' | 'started') => void;
  /** Game layer hooks (used by ui/game-stage.ts) */
  snapshot: (g: unknown, tick: number) => void;
  gameEvent: (e: unknown) => void;
}

export interface Session {
  readonly code: string;
  readonly me: PlayerId;
  readonly state: RoomState | null;
  readonly status: SessionStatus;
  isHost(): boolean;
  meAsPlayer(): Player | undefined;

  on<K extends keyof SessionEvents>(ev: K, cb: SessionEvents[K]): () => void;

  setReady(ready: boolean): void;
  updateProfile(p: Profile): void;
  react(emoji: string): void;
  skipIntro(): void;
  /** Ask the host to start the match. Allowed for every player unless settings.hostOnlyStart; the host checks that all are ready. */
  requestStart(): void;
  sendGameInput(d: unknown): void;     // rate-limited inside

  /** Host only (ignored for others). */
  host(action: HostAction): void;
  updateSettings(patch: Partial<RoomSettings>): void;

  /** Shared clock (ms) – identical on all devices within ±ping/2. */
  now(): number;
  link(): 'p2p' | 'relay' | 'none';
  leave(): Promise<void>;
}

export interface SessionFactory {
  /** Create a new room as host. */
  create(profile: Profile, settings?: Partial<RoomSettings>): Promise<Session>;
  /** Join an existing room by code. Rejoins with the same player id if this device was here before. */
  join(code: string, profile: Profile, password?: string): Promise<Session>;
}
