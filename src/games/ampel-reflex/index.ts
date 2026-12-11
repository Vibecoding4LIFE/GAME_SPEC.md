// Ampel-Reflex: tap as soon as the light turns green. The host owns the green moment (shared clock),
// clients report the shared-clock time of their tap and the host computes the reaction.

import type { ClientCtx, ClientGame, GameModule, HostCtx, HostGame } from '../../core/game-api';
import type { Highlight, PlayerId, Ranking } from '../../core/types';
import {
  FUTURE_TOLERANCE_MS, GREEN_LEAD_MS, MISS_MS, REVEAL_MS, ROUND_GRACE_MS,
  botPlan, judgeTap, parseTap, planRound, rankByScore, roundCount, type Fake,
} from './logic';
import { AmpelView } from './render';
import type { AmpelSnap } from './render';

/** Phases: 0 waiting for green, 1 before the first round, 2 showing the result, 3 all rounds done. */
class AmpelHost implements HostGame {
  private ctx!: HostCtx;
  private rounds = 5;
  private slotSec = 8;
  private r = -1;
  private ph: 0 | 1 | 2 | 3 = 1;
  private startAt = 0;
  private roundStart = 0;
  private greenAt = 0;
  private revealUntil = 0;
  private announced = false;
  private fakes: Fake[] = [];
  private sums: Record<PlayerId, number> = {};
  private falseStarts: Record<PlayerId, number> = {};
  private best: Record<PlayerId, number> = {};
  private res: Record<PlayerId, number> = {};   // result in the current round
  private last: Record<PlayerId, number> = {};  // result of the last finished round
  private plans: Record<PlayerId, number | null> = {};
  private started = false;

  init(ctx: HostCtx): void {
    this.ctx = ctx;
    this.rounds = roundCount(ctx.durationSec);
    this.slotSec = ctx.durationSec / this.rounds;
    for (const p of ctx.players) { this.sums[p.id] = 0; this.falseStarts[p.id] = 0; this.last[p.id] = 0; }
  }

  start(): void {
    this.started = true;
    this.startAt = this.ctx.now();
    this.revealUntil = this.startAt + 500;
    this.ph = 1;
  }

  private beginRound(): void {
    const now = this.ctx.now();
    this.r++;
    const plan = planRound(this.ctx.rng, this.slotSec, this.ctx.difficulty);
    this.roundStart = now;
    this.greenAt = now + plan.waitMs;
    this.fakes = plan.fakes.map((f) => ({ at: now + f.at, kind: f.kind }));
    this.res = {};
    this.plans = {};
    this.announced = false;
    this.ph = 0;
    this.ctx.broadcast({ k: 'r', r: this.r, fk: this.fakes.map((f) => [f.at, f.kind]) });
  }

  private finishRound(): void {
    for (const p of this.ctx.players) {
      const v = this.res[p.id] ?? MISS_MS;
      this.res[p.id] = v;
      this.sums[p.id] += v;
      this.last[p.id] = v;
    }
    this.ph = 2;
    this.revealUntil = this.ctx.now() + REVEAL_MS;
    if (this.r >= this.rounds - 1) this.ph = 3;
  }

  input(playerId: PlayerId, input: unknown): void {
    if (!this.started || this.ph !== 0 || !(playerId in this.sums)) return;
    const tap = parseTap(input);
    if (!tap || tap.r !== this.r || playerId in this.res) return;
    if (tap.t > this.ctx.now() + FUTURE_TOLERANCE_MS) return; // claims to have tapped in the future
    if (tap.t < this.roundStart - 1000) return;
    const v = judgeTap(tap.t, this.greenAt);
    if (v.falseStart) this.falseStarts[playerId]++;
    else if (!v.missed && (this.best[playerId] === undefined || v.ms < this.best[playerId])) this.best[playerId] = v.ms;
    this.res[playerId] = v.ms;
  }

  update(): void {
    if (!this.started || this.ph === 3) return;
    const now = this.ctx.now();
    if (this.ph === 1 || this.ph === 2) {
      if (now >= this.revealUntil && now - this.startAt < this.ctx.durationSec * 1000) this.beginRound();
      return;
    }
    if (!this.announced && now >= this.greenAt - GREEN_LEAD_MS) {
      this.announced = true;
      this.ctx.broadcast({ k: 'g', r: this.r, g: this.greenAt });
    }
    const all = this.ctx.players.every((p) => p.id in this.res);
    if ((all && now >= this.greenAt + 1) || now >= this.greenAt + MISS_MS + ROUND_GRACE_MS) this.finishRound();
  }

  snapshot(): AmpelSnap {
    const ps = this.ctx.players;
    return {
      r: this.r, n: this.rounds, ph: this.ph,
      g: this.announced || this.ph !== 0 ? this.greenAt : 0,
      fk: this.ph === 0 ? this.fakes.map((f) => [f.at, f.kind]) : [],
      s: ps.map((p) => this.sums[p.id]),
      l: ps.map((p) => (this.ph === 0 ? 0 : this.last[p.id])),
      f: ps.map((p) => this.falseStarts[p.id]),
    };
  }

  botInput(playerId: PlayerId): unknown | null {
    if (this.ph !== 0 || playerId in this.res) return null;
    const bot = this.ctx.players.find((p) => p.id === playerId);
    if (!bot?.isBot) return null;
    if (!(playerId in this.plans)) this.plans[playerId] = botPlan(this.ctx.rng, this.ctx.difficulty);
    const off = this.plans[playerId];
    if (off === null) return null;
    const when = this.greenAt + off;
    if (this.ctx.now() < when) return null;
    return { r: this.r, t: when };
  }

  isOver(): boolean {
    if (!this.started) return false;
    return (this.ph === 3 && this.ctx.now() >= this.revealUntil) || this.ctx.now() - this.startAt >= this.ctx.durationSec * 1000 + 1500;
  }

  result(): Ranking {
    // A round that was cut off counts as missed for everyone who had not answered.
    if (this.ph === 0 && this.r >= 0) this.finishRound();
    const missing = Math.max(0, this.rounds - Math.max(0, this.r + 1));
    const scores: Record<PlayerId, number> = {};
    for (const p of this.ctx.players) scores[p.id] = this.sums[p.id] + missing * MISS_MS;
    const placements = rankByScore(scores, false);
    const highlights: Highlight[] = [];
    const fastest = Object.entries(this.best).sort((a, b) => a[1] - b[1])[0];
    if (fastest) highlights.push({ title: 'Schnellster Finger', playerId: fastest[0], detail: `${fastest[1]} ms` });
    const jumpy = Object.entries(this.falseStarts).filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1])[0];
    if (jumpy) highlights.push({ title: 'Ungeduldigster (Fehlstarts)', playerId: jumpy[0], detail: `${jumpy[1]}x zu früh` });
    const steady = placements.find((p) => this.falseStarts[p.playerId] === 0 && p.place === 1);
    if (steady && highlights.length < 3 && this.rounds >= 3) highlights.push({ title: 'Eiskalt', playerId: steady.playerId, detail: `Ø ${Math.round(steady.score / this.rounds)} ms` });
    return { placements, highlights };
  }
}

class AmpelClient implements ClientGame {
  private ctx!: ClientCtx;
  private view!: AmpelView;
  private offKey: (() => void) | null = null;

  init(ctx: ClientCtx, el: HTMLElement): void {
    this.ctx = ctx;
    this.view = new AmpelView(ctx, el);
    ctx.onEvent = (e) => this.view.onEvent(e);
    const key = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !e.repeat) { e.preventDefault(); this.view.tap(); }
    };
    window.addEventListener('keydown', key);
    this.offKey = () => window.removeEventListener('keydown', key);
  }

  start(): void { this.view.begin(); }
  applySnapshot(s: unknown): void { this.view.applySnapshot(s as AmpelSnap); }
  render(dt: number): void { this.view.render(dt); }
  hud(): string { return this.view.hud(); }
  end(): void {
    this.offKey?.();
    this.ctx.onEvent = undefined;
    this.view.destroy();
  }
}

const ampelReflex: GameModule = {
  meta: {
    id: 'ampel-reflex',
    name: 'Ampel-Reflex',
    emoji: '🚦',
    description: 'Tippe, sobald die Ampel auf Grün springt. Vorsicht vor Täuschungen: Wer zu früh tippt, bekommt Strafzeit!',
    category: 'action',
    formats: ['ffa', 'highscore'],
    minPlayers: 1,
    maxPlayers: 12,
    durationSec: 40,
    netMode: 'parallel',
    controls: { kind: ['tap'], hint: 'Tippe erst bei Grün!', keyboardHint: 'Leertaste' },
    theme: { bg: '#10202b', accent: '#33e06a' },
    music: { bpm: 112, mood: 'tense' },
  },
  createHost: () => new AmpelHost(),
  createClient: () => new AmpelClient(),
};

export default ampelReflex;
