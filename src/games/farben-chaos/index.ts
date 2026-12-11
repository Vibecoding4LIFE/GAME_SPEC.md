// Farben-Chaos (Stroop): pick the INK colour of a colour word. Same sequence for everybody (seeded);
// clients send {i, choice, t}; the host re-checks everything against the seeded sequence.

import type { ClientCtx, ClientGame, GameModule, HostCtx, HostGame } from '../../core/game-api';
import type { Highlight, PlayerId, Ranking } from '../../core/types';
import {
  FREEZE_MS, FUTURE_TOLERANCE_MS, MAX_SKIP, MIN_ANSWER_MS, SEQUENCE_LENGTH, botAnswer, correctChoice, generateSequence,
  parseAnswer, rankByScore, scoreAnswer, type Item,
} from './logic';
import { ChaosView } from './render';

interface PState { next: number; availAt: number; score: number; streak: number; best: number; right: number; wrong: number; fastest: number; botWait: number; botPick: number }

class ChaosHost implements HostGame {
  private ctx!: HostCtx;
  private seq: Item[] = [];
  private st: Record<PlayerId, PState> = {};
  private startAt = 0;
  private started = false;
  private botRng: HostCtx['rng'] | null = null;

  init(ctx: HostCtx): void {
    this.ctx = ctx;
    this.seq = generateSequence(ctx.rng, ctx.difficulty);
    for (const p of ctx.players) this.st[p.id] = { next: 0, availAt: 0, score: 0, streak: 0, best: 0, right: 0, wrong: 0, fastest: Infinity, botWait: -1, botPick: 0 };
  }

  start(): void {
    this.started = true;
    this.startAt = this.ctx.now();
    for (const s of Object.values(this.st)) s.availAt = this.startAt - 400; // clients start a little earlier/later
  }

  private over(): boolean { return this.started && this.ctx.now() - this.startAt >= this.ctx.durationSec * 1000 + 300; }

  input(playerId: PlayerId, input: unknown): void {
    const s = this.st[playerId];
    if (!s || !this.started || this.over()) return;
    const a = parseAnswer(input);
    if (!a || a.i < s.next || a.i - s.next > MAX_SKIP) return;       // in order; only a few lost messages may be bridged
    if (a.t > this.ctx.now() + FUTURE_TOLERANCE_MS) return;          // stamped in the future
    if (a.t < s.availAt) return;                                     // stamped before the item was available
    if (a.i > s.next) { s.streak = 0; s.next = a.i; }                // dropped messages: skipped items score nothing
    const rt = a.t - s.availAt;
    const right = rt >= MIN_ANSWER_MS && a.choice === correctChoice(this.seq[a.i]);
    // too fast an answer is treated as wrong (it still advances the index so honest clients stay in sync)
    const step = scoreAnswer(right, rt, s.streak);
    s.score += step.delta; s.streak = step.streak; s.best = Math.max(s.best, s.streak);
    if (right) { s.right++; s.fastest = Math.min(s.fastest, rt); } else s.wrong++;
    s.next++;
    s.availAt = a.t + (right ? 0 : FREEZE_MS);
    s.botWait = -1;
  }

  update(): void { /* time-driven only through ctx.now() */ }

  snapshot(): { s: number[]; n: number[] } {
    const ps = this.ctx.players;
    return { s: ps.map((p) => this.st[p.id].score), n: ps.map((p) => this.st[p.id].next) };
  }

  botInput(playerId: PlayerId, difficulty: 1 | 2 | 3): unknown | null {
    const s = this.st[playerId];
    if (!s || !this.started || s.next >= SEQUENCE_LENGTH) return null;
    this.botRng ??= this.ctx.rng;
    const now = this.ctx.now();
    if (s.botWait < 0) {
      const a = botAnswer(this.botRng, difficulty, correctChoice(this.seq[s.next]));
      s.botWait = Math.max(now, s.availAt) + a.delayMs; s.botPick = a.choice;
    }
    if (now < s.botWait) return null;
    return { i: s.next, choice: s.botPick, t: s.botWait };
  }

  isOver(): boolean { return this.over(); }

  result(): Ranking {
    const scores: Record<PlayerId, number> = {};
    for (const p of this.ctx.players) scores[p.id] = this.st[p.id].score;
    const placements = rankByScore(scores, true);
    const highlights: Highlight[] = [];
    const ids = this.ctx.players.map((p) => p.id);
    const streak = ids.reduce((b, id) => (this.st[id].best > (this.st[b]?.best ?? 0) ? id : b), '');
    if (streak && this.st[streak].best >= 3) highlights.push({ title: 'Längste Serie', playerId: streak, detail: `${this.st[streak].best} richtig am Stück` });
    const fast = ids.filter((id) => this.st[id].fastest < Infinity).sort((a, b) => this.st[a].fastest - this.st[b].fastest)[0];
    if (fast) highlights.push({ title: 'Schnellster Finger', playerId: fast, detail: `${(this.st[fast].fastest / 1000).toFixed(2).replace('.', ',')} s` });
    const blind = ids.filter((id) => this.st[id].wrong >= 3).sort((a, b) => this.st[b].wrong - this.st[a].wrong)[0];
    if (blind && ids.length > 1) highlights.push({ title: 'Farbenblind?', playerId: blind, detail: `${this.st[blind].wrong} Fehler` });
    return { placements, highlights };
  }
}

class ChaosClient implements ClientGame {
  private view!: ChaosView;
  init(ctx: ClientCtx, el: HTMLElement): void {
    this.view = new ChaosView(ctx, el, generateSequence(ctx.rng, ctx.difficulty));
  }
  start(): void { this.view.begin(); }
  applySnapshot(s: unknown): void { this.view.applySnapshot(s as { s: number[]; n: number[] }); }
  render(dt: number): void { this.view.render(dt); }
  hud(): string { return this.view.hud(); }
  end(): void { this.view.destroy(); }
}

const farbenChaos: GameModule = {
  meta: {
    id: 'farben-chaos',
    name: 'Farben-Chaos',
    emoji: '🎨',
    description: 'Das Wort sagt eine Farbe, die Schrift hat eine andere! Wähle die richtige Farbe, so schnell du kannst.',
    category: 'action',
    formats: ['ffa', 'highscore'],
    minPlayers: 1,
    maxPlayers: 12,
    durationSec: 40,
    netMode: 'parallel',
    controls: { kind: ['choice'], hint: 'Tippe die Farbe der Schrift', keyboardHint: 'Tasten 1 bis 4' },
    theme: { bg: '#1c1038', accent: '#ff4fd8' },
    music: { bpm: 132, mood: 'funky' },
  },
  createHost: () => new ChaosHost(),
  createClient: () => new ChaosClient(),
};

export default farbenChaos;
