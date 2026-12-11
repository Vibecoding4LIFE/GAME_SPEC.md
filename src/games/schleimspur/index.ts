// Schleimspur – snake / tron arena for up to 12 players. 'shared': the host simulates one grid world at 30 Hz,
// clients send direction changes only and render trails incrementally from compact delta snapshots.

import type { GameModule, HostCtx, HostGame } from '../../core/game-api';
import type { PlayerId, Ranking } from '../../core/types';
import { SchleimGame } from './logic';
import { SchleimClient } from './client';

export class SchleimHost implements HostGame {
  game!: SchleimGame;
  private running = false;

  init(ctx: HostCtx): void {
    this.game = new SchleimGame(ctx.players.map((p) => p.id), ctx.durationSec, ctx.speed, ctx.seed);
  }
  start(): void { this.running = true; }

  /** Input: `{ d: 0..3 }` (0 up, 1 right, 2 down, 3 left). Anything else, reversals and queue overflow are ignored. */
  input(playerId: PlayerId, input: unknown): void {
    if (!this.running || typeof input !== 'object' || input === null) return;
    this.game.turn(playerId, (input as { d?: unknown }).d);
  }
  update(dt: number): void { if (this.running) this.game.update(dt); }
  snapshot(): unknown { return this.game.snapshot(); }
  botInput(playerId: PlayerId, difficulty: 1 | 2 | 3): unknown | null { return this.running ? this.game.bot(playerId, difficulty) : null; }
  isOver(): boolean { return this.game.over; }
  result(): Ranking { return this.game.result(); }
}

const schleimspur: GameModule = {
  meta: {
    id: 'schleimspur',
    name: 'Schleimspur',
    emoji: '🐍',
    description: 'Lenke deine Schleimschlange, sammle Tropfen und lass die anderen in deine Spur knallen. Wer crasht, kommt nach 3 Sekunden zurück!',
    category: 'arena',
    formats: ['ffa', 'highscore'],
    minPlayers: 2,
    maxPlayers: 12,
    durationSec: 60,
    netMode: 'shared',
    controls: {
      kind: ['buttons', 'swipe', 'keys'],
      buttons: [{ id: 'left', label: '◀' }, { id: 'right', label: '▶' }],
      hint: 'Links/Rechts-Knöpfe oder wischen – nicht in Spuren und Wände fahren!',
      keyboardHint: 'Pfeiltasten oder WASD',
    },
    theme: { bg: '#0f3b2e', accent: '#7dff4f' },
    music: { bpm: 140, mood: 'funky' },
  },
  createHost: () => new SchleimHost(),
  createClient: () => new SchleimClient(),
};

export default schleimspur;
