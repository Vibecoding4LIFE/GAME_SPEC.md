// Ballon-Pump – push your luck. 'parallel': every player has their own balloon, the host is the only one who
// knows the secret burst limits and decides pump / bank / burst. Clients send { id, p, b } and get the result back.

import type { GameModule, HostCtx, HostGame } from '../../core/game-api';
import type { PlayerId, Ranking } from '../../core/types';
import { BalloonGame } from './logic';
import { BalloonClient } from './client';

/** Host-only entropy. NOT derived from ctx.seed (every client knows that one). */
function secretSeed(): number {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c?.getRandomValues) return c.getRandomValues(new Uint32Array(1))[0];
  return Math.floor(Math.random() * 4294967296) >>> 0;
}

export class BalloonPumpHost implements HostGame {
  game!: BalloonGame;
  private ctx!: HostCtx;
  private running = false;
  private human = new Set<PlayerId>();

  constructor(private readonly fixedSecret?: number) {}

  init(ctx: HostCtx): void {
    this.ctx = ctx;
    this.game = new BalloonGame(ctx.players.map((p) => p.id), ctx.durationSec, this.fixedSecret ?? secretSeed());
    this.human = new Set(ctx.players.filter((p) => !p.isBot).map((p) => p.id));
  }

  start(): void { this.running = true; }

  input(playerId: PlayerId, input: unknown): void {
    if (!this.running) return;
    const r = this.game.apply(playerId, input);
    if (r.kind === 'ignored' || !this.human.has(playerId)) return;
    const bid = this.game.st[playerId].bid;
    if (r.kind === 'pump') this.ctx.sendTo(playerId, { k: 'p', bid, n: r.n, s: r.strain });
    else if (r.kind === 'bank') this.ctx.sendTo(playerId, { k: 'b', bid, n: r.n, v: r.value, t: r.total });
    else this.ctx.sendTo(playerId, { k: 'x', bid, n: r.n });
  }

  update(dt: number): void { if (this.running) this.game.update(dt); }
  snapshot(): unknown { return this.game.snapshot(); }
  botInput(playerId: PlayerId, difficulty: 1 | 2 | 3): unknown | null { return this.running ? this.game.bot(playerId, difficulty) : null; }
  isOver(): boolean { return this.game.over; }
  result(): Ranking { return this.game.result(); }
}

const ballonPump: GameModule = {
  meta: {
    id: 'ballon-pump',
    name: 'Ballon-Pump',
    emoji: '🎈',
    description: 'Pumpe deinen Ballon auf und sichere die Punkte, bevor er platzt! Wer zu gierig ist, verliert alles.',
    category: 'action',
    formats: ['ffa', 'highscore'],
    minPlayers: 2,
    maxPlayers: 12,
    durationSec: 45,
    netMode: 'parallel',
    controls: {
      kind: ['tap', 'buttons', 'keys'],
      buttons: [{ id: 'pump', label: 'Pumpen' }, { id: 'bank', label: 'Sichern' }],
      hint: 'Pumpen (tippen oder halten) – kurz vorm Platzen sichern!',
      keyboardHint: 'Leertaste = pumpen, Shift = sichern',
    },
    theme: { bg: '#1b2a6b', accent: '#ff4f8b' },
    music: { bpm: 132, mood: 'tense' },
  },
  createHost: () => new BalloonPumpHost(),
  createClient: () => new BalloonClient(),
};

export default ballonPump;
