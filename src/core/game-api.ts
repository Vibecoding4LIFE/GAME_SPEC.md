// The contract every mini-game implements. One folder per game in src/games/<id>/,
// exporting a `GameModule` as default from index.ts. Register it in core/registry.ts.
//
// Mapping to the brief's lifecycle words:
//   init/start/input/update/ergebnis(result) -> HostGame (authoritative, runs only on the host)
//   init/start/render/ende(end)              -> ClientGame (runs on every device, host included)
//
// netMode:
//   'parallel' – every device simulates its own copy from the same seed (runner, maze, quiz...).
//                The client sends progress via ctx.send() (<= 4 msgs/s) and its final score; the host
//                checks plausibility and ranks. Host snapshot() can be tiny (e.g. everyone's progress).
//   'shared'   – one world simulated on the host (arena, kart, snake). Clients send inputs only when
//                they change; the host sends snapshot() at ctx.snapshotHz; clients interpolate.

import type { Category, Format, PlayerId, Ranking, RoomSettings, Player } from './types';

export type ControlKind = 'tap' | 'buttons' | 'joystick' | 'swipe' | 'tilt' | 'draw' | 'keys' | 'choice';

export interface ControlLayout {
  kind: ControlKind[];               // what the game uses
  buttons?: { id: string; label: string }[];  // for 'buttons'
  hint: string;                      // short control hint shown on the intro card (German)
  keyboardHint?: string;             // PC hint, e.g. "Leertaste"
}

export interface GameMeta {
  id: string;                        // kebab-case, == folder name
  name: string;                      // German display name
  emoji: string;                     // icon on cards
  description: string;               // max 2 sentences
  category: Category;
  formats: Format[];
  minPlayers: number;
  maxPlayers: number;
  durationSec: number;               // default length at duration 'normal'
  netMode: 'parallel' | 'shared';
  controls: ControlLayout;
  theme: { bg: string; accent: string };   // per-game look
  music: { bpm: number; mood: 'hype' | 'tense' | 'chill' | 'funky' | 'epic' };
  /** Test/debug games: never picked for normal playlists, only when named explicitly in settings.gameIds. */
  hidden?: boolean;
}

/** Shared deterministic helpers handed to games. */
export interface Rng {
  next(): number;                    // [0,1)
  int(min: number, maxInclusive: number): number;
  pick<T>(arr: readonly T[]): T;
  shuffle<T>(arr: T[]): T[];
}

export interface CommonCtx {
  players: Player[];                 // participants (no spectators)
  settings: RoomSettings;
  seed: number;
  rng: Rng;                          // seeded with `seed` – identical on every device
  durationSec: number;               // resolved from settings.duration
  difficulty: 1 | 2 | 3;
  speed: 1 | 2 | 3;
  now(): number;                     // shared clock in ms (same on all devices, ±ping/2)
}

export interface HostCtx extends CommonCtx {
  snapshotHz: number;                // how often snapshot() is broadcast (lower on relay)
  /** Send a one-off event to everyone (e.g. "bomb exploded"). Keep rare. */
  broadcast(event: unknown): void;
  /** Send to one player only (e.g. their secret word). */
  sendTo(playerId: PlayerId, event: unknown): void;
}

export interface ClientCtx extends CommonCtx {
  me: PlayerId;
  isSpectator: boolean;
  /** Send input/progress to the host. Rate-limited by the framework (max ~15/s). */
  send(input: unknown): void;
  /** Called by the framework when the host sends a one-off event. Set by the game. */
  onEvent?: (event: unknown) => void;
  audio: GameAudio;
  haptics(pattern: number | number[]): void;
  /** Pixel ratio + safe-area aware canvas helper. */
  createCanvas(el: HTMLElement): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D; resize(): void; width(): number; height(): number };
  /** Read the player's control customisation for this game (size/position/opacity/handedness). */
  controlPrefs: ControlPrefs;
  t(key: string, vars?: Record<string, string | number>): string;
}

export interface ControlPrefs {
  scale: number;                     // 0.6..1.6
  opacity: number;                   // 0.2..1
  leftHanded: boolean;
  floatingStick: boolean;            // stick appears where the thumb lands
  sensitivity: number;               // 0.5..2
  positions: Record<string, { x: number; y: number }>; // control id -> normalised position
}

export interface GameAudio {
  sfx(name: SfxName, opts?: { pitch?: number; volume?: number }): void;
  setIntensity(x: number): void;     // 0..1, music speeds up / gets busier when time runs out
}

export type SfxName =
  | 'tap' | 'click' | 'hit' | 'miss' | 'score' | 'coin' | 'powerup' | 'explode' | 'pop'
  | 'countdown' | 'go' | 'win' | 'lose' | 'error' | 'whoosh' | 'tick' | 'jump' | 'splash' | 'buzz';

export interface HostGame {
  init(ctx: HostCtx): void;
  start(): void;
  input(playerId: PlayerId, input: unknown): void;
  update(dt: number): void;          // seconds, fixed step (1/30)
  snapshot(): unknown;               // small, JSON
  botInput(playerId: PlayerId, difficulty: 1 | 2 | 3): unknown | null; // called every update for bots
  isOver(): boolean;
  result(): Ranking;
}

export interface ClientGame {
  init(ctx: ClientCtx, el: HTMLElement): void;
  start(): void;
  applySnapshot(snapshot: unknown): void;
  render(dt: number): void;          // called from requestAnimationFrame
  /** Optional: short text for the HUD (e.g. "Runde 2/5"). */
  hud?(): string;
  end(): void;                       // remove listeners, stop timers
}

export interface GameModule {
  meta: GameMeta;
  createHost(): HostGame;
  createClient(): ClientGame;
}

export type { PlayerId, Ranking };
