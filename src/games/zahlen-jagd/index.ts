// Zahlen-Jagd: tap 1..N in order, faster than the others. Same seeded layout for all; the client reports
// "I have found n numbers, the n-th at shared time t"; the host checks order and plausibility.

import type { ClientCtx, ClientGame, GameModule, HostCtx, HostGame } from '../../core/game-api';
import type { Highlight, PlayerId, Ranking } from '../../core/types';
import {
  COUNT_BY_DIFFICULTY, FUTURE_TOLERANCE_MS, MAX_JUMP, MIN_STEP_MS, botStepMs, makeLayout, parseFound, progressScore, rankByScore,
} from './logic';
import { HuntView } from './render';

interface PState { prog: number; lastT: number; lastMs: number; finishMs: number; wrong: number; botAt: number; botSlip: boolean }

class HuntHost implements HostGame {
  private ctx!: HostCtx;
  private count = 30;
  private st: Record<PlayerId, PState> = {};
  private startAt = 0;
  private started = false;

  init(ctx: HostCtx): void {
    this.ctx = ctx;
    this.count = COUNT_BY_DIFFICULTY[ctx.difficulty];
    for (const p of ctx.players) this.st[p.id] = { prog: 0, lastT: 0, lastMs: 0, finishMs: 0, wrong: 0, botAt: -1, botSlip: false };
  }

  start(): void {
    this.started = true;
    this.startAt = this.ctx.now();
    for (const s of Object.values(this.st)) s.lastT = this.startAt - 500;
  }

  input(playerId: PlayerId, input: unknown): void {
    const s = this.st[playerId];
    if (!s || !this.started || s.prog >= this.count || this.isOver()) return;
    const f = parseFound(input);
    if (!f) return;
    const jump = f.n - s.prog;
    if (jump < 1 || jump > MAX_JUMP || f.n > this.count) return;           // only the next number (bridging a few lost messages)
    if (f.t > this.ctx.now() + FUTURE_TOLERANCE_MS) return;                // stamped in the future
    if (f.t - s.lastT < jump * MIN_STEP_MS) return;                        // faster than a human can tap
    s.prog = f.n; s.lastT = f.t; s.lastMs = Math.max(0, f.t - this.startAt);
    s.wrong = Math.max(s.wrong, f.w);
    if (s.prog >= this.count) s.finishMs = s.lastMs;
  }

  update(): void { /* ctx.now() driven */ }

  snapshot(): { p: number[] } {
    return { p: this.ctx.players.map((p) => this.st[p.id].prog) };
  }

  botInput(playerId: PlayerId, difficulty: 1 | 2 | 3): unknown | null {
    const s = this.st[playerId];
    if (!s || !this.started || s.prog >= this.count) return null;
    const now = this.ctx.now();
    if (s.botAt < 0) {
      const b = botStepMs(this.ctx.rng, difficulty);
      s.botAt = Math.max(now, this.startAt + 700) + b.ms; s.botSlip = b.slip;
      if (s.prog === 0 && s.botAt < this.startAt + 900) s.botAt = this.startAt + 900;
    }
    if (now < s.botAt) return null;
    const out = { n: s.prog + 1, t: s.botAt, w: s.wrong + (s.botSlip ? 1 : 0) };
    s.botAt = -1; s.wrong = out.w;
    return out;
  }

  isOver(): boolean {
    if (!this.started) return false;
    const all = this.ctx.players.length > 0 && this.ctx.players.every((p) => this.st[p.id].prog >= this.count);
    return all || this.ctx.now() - this.startAt >= this.ctx.durationSec * 1000;
  }

  result(): Ranking {
    const scores: Record<PlayerId, number> = {};
    for (const p of this.ctx.players) { const s = this.st[p.id]; scores[p.id] = progressScore(s.prog, s.lastMs, this.ctx.durationSec); }
    const placements = rankByScore(scores, true);
    const highlights: Highlight[] = [];
    const ids = this.ctx.players.map((p) => p.id);
    const winner = placements[0];
    if (winner && this.st[winner.playerId].prog >= this.count) highlights.push({ title: 'Zahlen-Jäger', playerId: winner.playerId, detail: `alle ${this.count} in ${(this.st[winner.playerId].finishMs / 1000).toFixed(1).replace('.', ',')} s` });
    const clean = ids.filter((id) => this.st[id].prog >= this.count && this.st[id].wrong === 0).sort((a, b) => this.st[a].finishMs - this.st[b].finishMs)[0];
    if (clean && ids.length > 1) highlights.push({ title: 'Ohne Fehltipp', playerId: clean, detail: 'sauber durchgetippt' });
    const clumsy = ids.filter((id) => this.st[id].wrong >= 3).sort((a, b) => this.st[b].wrong - this.st[a].wrong)[0];
    if (clumsy && ids.length > 1) highlights.push({ title: 'Wilder Finger', playerId: clumsy, detail: `${this.st[clumsy].wrong} Fehltipps` });
    if (highlights.length === 0) {
      const top = placements[0];
      if (top) highlights.push({ title: 'Meiste Zahlen', playerId: top.playerId, detail: `${this.st[top.playerId].prog} von ${this.count}` });
    }
    return { placements, highlights: highlights.slice(0, 3) };
  }
}

class HuntClient implements ClientGame {
  private view!: HuntView;
  init(ctx: ClientCtx, el: HTMLElement): void {
    const count = COUNT_BY_DIFFICULTY[ctx.difficulty];
    this.view = new HuntView(ctx, el, makeLayout(ctx.rng, count), count);
  }
  start(): void { this.view.begin(); }
  applySnapshot(s: unknown): void { this.view.applySnapshot(s as { p: number[] }); }
  render(dt: number): void { this.view.render(dt); }
  hud(): string { return this.view.hud(); }
  end(): void { this.view.destroy(); }
}

const zahlenJagd: GameModule = {
  meta: {
    id: 'zahlen-jagd',
    name: 'Zahlen-Jagd',
    emoji: '🔢',
    description: 'Die Zahlen liegen wild verstreut. Tippe sie der Reihe nach an, schneller als die anderen!',
    category: 'action',
    formats: ['ffa', 'highscore'],
    minPlayers: 1,
    maxPlayers: 12,
    durationSec: 60,
    netMode: 'parallel',
    controls: { kind: ['tap'], hint: 'Tippe 1, 2, 3 … der Reihe nach' },
    theme: { bg: '#0d2a3a', accent: '#ffb02e' },
    music: { bpm: 140, mood: 'hype' },
  },
  createHost: () => new HuntHost(),
  createClient: () => new HuntClient(),
};

export default zahlenJagd;
