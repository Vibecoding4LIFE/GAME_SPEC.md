// Shared data types for 1-2-34. These are the contracts between net, ui and games.
// Keep them serialisable (plain JSON) – everything here may travel over the network.

export type PlayerId = string;

export interface Profile {
  name: string;          // max 16 chars, filtered
  emoji: string;         // avatar emoji
  color: string;         // hex, one of AVATAR_COLORS
  hat?: string;          // cosmetic unlock id (phase 4)
}

export interface Player extends Profile {
  id: PlayerId;
  joinedAt: number;      // ms epoch, used for host election (earliest connected = host)
  connected: boolean;
  ready: boolean;
  isBot: boolean;
  muted: boolean;        // host muted this player's emojis/stickers
  spectator: boolean;    // joined mid-game, plays from next round
  team?: 0 | 1;          // team mode
  pingMs?: number;       // last measured round trip
  link?: 'p2p' | 'relay';
}

export type Category = 'action' | 'race' | 'arena' | 'brain' | 'memory' | 'creative';
export type Format = 'ffa' | 'team' | 'duel' | '1vAll' | 'highscore';
export type GameOrder = 'random' | 'fixed' | 'custom';
export type WinCondition = { kind: 'rounds' } | { kind: 'firstTo'; points: number };
export type Duration = 'short' | 'normal' | 'long' | number; // number = seconds

export interface RoomSettings {
  rounds: number;                    // 3, 5, 10, 25 ... (25 = all games)
  duration: Duration;
  pointsPerPlace: number[];          // index 0 = 1st place
  finalDouble: boolean;              // final round counts double
  order: GameOrder;
  teamMode: boolean;                 // 2 teams vs. everyone for themselves
  difficulty: 1 | 2 | 3;             // easy / normal / hard (also bots)
  speed: 1 | 2 | 3;
  categories: Record<Category, boolean>;
  gameIds: string[];                 // explicit selection (order=custom/fixed), empty = all allowed
  excludedGameIds: string[];
  win: WinCondition;
  comebackBonus: boolean;            // last place gets bonus points
  skipIntros: boolean;
  practice: boolean;                 // 10 s practice before first round of each game
  lobbyName: string;
  password: string;                  // '' = none; only the hash travels (see room.ts)
  maxPlayers: number;                // 2..12
  hideCode: boolean;
  hostOnlyStart: boolean;
  allowSpectators: boolean;
  fillWithBots: number;              // number of bots to add
  customWords: string[];             // for drawing / word games
  customQuestions: { q: string; a: string[]; correct: number }[];
}

export type Phase =
  | 'lobby'
  | 'countdown'      // 3-2-1 before the match
  | 'intro'          // intro card for the next game
  | 'practice'
  | 'playing'
  | 'results'        // results of one game
  | 'transition'     // fun filler between games
  | 'final';         // ceremony

export interface Placement {
  playerId: PlayerId;
  place: number;      // 1-based; ties share a place
  score: number;      // game-specific raw score, displayed
  points?: number;    // match points awarded (filled by scoring.ts)
}

export interface Highlight {
  title: string;      // e.g. "Schnellster Finger"
  playerId: PlayerId;
  detail?: string;    // e.g. "212 ms"
}

export interface Ranking {
  placements: Placement[];
  highlights: Highlight[];
}

export interface RoundRecord {
  gameId: string;
  ranking: Ranking;
}

/** The authoritative room state. Owned by the host, mirrored to everyone. */
export interface RoomState {
  code: string;
  version: number;              // increments on every change (clients ignore older)
  hostId: PlayerId;
  players: Player[];
  settings: RoomSettings;
  phase: Phase;
  phaseEndsAt: number;          // shared clock ms (see net/clock.ts), 0 = no timer
  playlist: string[];           // game ids for this match
  round: number;                // index into playlist
  totals: Record<PlayerId, number>;  // match points
  history: RoundRecord[];
  seed: number;                 // seed for the current game
  matchId: string;
  /** Players the host removed for good. Travels with the state so a new host after a host change still denies them. */
  kicked: PlayerId[];
}
