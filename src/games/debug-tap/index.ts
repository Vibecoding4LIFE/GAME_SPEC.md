// Debug game used to prove the whole loop end to end: 10 seconds, every tap = +1 point.
// 'shared' netMode on purpose (host owns the scores, clients only send taps). Hidden from normal
// playlists; start it with settings.gameIds = ['debug-tap'] or the debugStartGame host action.

import type { ClientCtx, ClientGame, GameModule, HostCtx, HostGame } from '../../core/game-api';
import type { PlayerId, Ranking } from '../../core/types';

interface Snapshot {
  scores: Record<PlayerId, number>;
  left: number; // seconds remaining
}

/** Bot taps per second by difficulty (easy, normal, hard). */
const BOT_TAPS_PER_SEC = [2, 4, 6] as const;
const STEP = 1 / 30;

class DebugTapHost implements HostGame {
  private ctx!: HostCtx;
  private scores: Record<PlayerId, number> = {};
  private elapsed = 0;
  private running = false;

  init(ctx: HostCtx): void {
    this.ctx = ctx;
    this.scores = Object.fromEntries(ctx.players.map((p) => [p.id, 0]));
  }

  start(): void {
    this.running = true;
  }

  input(playerId: PlayerId, input: unknown): void {
    if (this.running && !this.isOver() && playerId in this.scores && (input as { tap?: boolean } | null)?.tap) this.scores[playerId]++;
  }

  update(dt: number): void {
    if (this.running) this.elapsed += dt;
  }

  snapshot(): Snapshot {
    return { scores: this.scores, left: Math.max(0, this.ctx.durationSec - this.elapsed) };
  }

  botInput(_playerId: PlayerId, difficulty: 1 | 2 | 3): unknown | null {
    return this.ctx.rng.next() < BOT_TAPS_PER_SEC[difficulty - 1] * STEP ? { tap: true } : null;
  }

  isOver(): boolean {
    return this.elapsed >= this.ctx.durationSec;
  }

  result(): Ranking {
    const sorted = Object.entries(this.scores).sort((a, b) => b[1] - a[1]);
    const placements = sorted.map(([playerId, score], i) => ({
      playerId,
      score,
      place: i > 0 && sorted[i - 1][1] === score ? 0 : i + 1,
    }));
    placements.forEach((p, i) => (p.place = p.place || placements[i - 1].place));
    const top = placements[0];
    return { placements, highlights: top && top.score > 0 ? [{ title: 'Schnellster Finger', playerId: top.playerId, detail: `${top.score} Taps` }] : [] };
  }
}

/** Plain-DOM client: one big button and the live scores. */
class DebugTapClient implements ClientGame {
  private ctx!: ClientCtx;
  private root!: HTMLElement;
  private board!: HTMLElement;
  private onDown = (e: Event) => {
    e.preventDefault();
    this.ctx.send({ tap: true });
    this.ctx.audio.sfx('tap');
  };

  init(ctx: ClientCtx, el: HTMLElement): void {
    this.ctx = ctx;
    this.root = document.createElement('div');
    this.root.style.cssText = 'display:flex;flex-direction:column;gap:12px;height:100%;padding:12px;box-sizing:border-box';
    this.board = document.createElement('div');
    const button = document.createElement('button');
    button.textContent = 'TAP!';
    button.disabled = ctx.isSpectator;
    button.style.cssText = 'flex:1;font-size:48px;border-radius:32px;border:0;background:#ffb000;touch-action:manipulation';
    button.addEventListener('pointerdown', this.onDown);
    this.root.append(this.board, button);
    el.append(this.root);
  }

  start(): void {}

  applySnapshot(snapshot: unknown): void {
    const s = snapshot as Snapshot;
    const name = (id: PlayerId) => this.ctx.players.find((p) => p.id === id)?.name ?? id;
    this.board.textContent = `${Math.ceil(s.left)} s  |  ` + Object.entries(s.scores).map(([id, n]) => `${name(id)}: ${n}`).join('  ');
  }

  render(): void {}

  hud(): string {
    return 'Tippe so schnell du kannst!';
  }

  end(): void {
    this.root.remove();
  }
}

const debugTap: GameModule = {
  meta: {
    id: 'debug-tap',
    name: 'Debug-Tap',
    emoji: '👆',
    description: 'Testspiel: Tippe in 10 Sekunden so oft du kannst.',
    category: 'action',
    formats: ['ffa', 'highscore'],
    minPlayers: 1,
    maxPlayers: 12,
    durationSec: 10,
    netMode: 'shared',
    controls: { kind: ['tap'], hint: 'Tippe auf den Knopf', keyboardHint: 'Leertaste' },
    theme: { bg: '#20242f', accent: '#ffb000' },
    music: { bpm: 120, mood: 'hype' },
    hidden: true,
  },
  createHost: () => new DebugTapHost(),
  createClient: () => new DebugTapClient(),
};

export default debugTap;
