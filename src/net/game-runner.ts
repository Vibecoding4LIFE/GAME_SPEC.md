// Runs one HostGame on the host: fixed 30 Hz simulation, bot input, snapshot emission.
// Uses setInterval (not requestAnimationFrame) so it keeps running in a background tab, and an
// accumulator so a throttled timer (1 Hz in background tabs) catches up with several steps.

import type { HostCtx, HostGame } from '../core/game-api';
import type { PlayerId, Ranking } from '../core/types';

export const SIM_HZ = 30;
const STEP_S = 1 / SIM_HZ;
const MAX_STEPS_PER_TICK = 60; // never catch up more than 2 s at once

export interface RunnerDeps {
  game: HostGame;
  ctx: HostCtx;
  bots: PlayerId[];
  now(): number;
  /** Current snapshot rate (may change when links change). */
  snapshotHz(): number;
  onSnapshot(snapshot: unknown, tick: number): void;
  onOver(): void;
}

export class GameRunner {
  private timer: ReturnType<typeof setInterval> | null = null;
  private last = 0;
  private acc = 0;
  private sinceSnap = 0;
  private tick = 0;

  constructor(private readonly d: RunnerDeps) {}

  start(): void {
    this.d.game.init(this.d.ctx);
    this.d.game.start();
    this.last = this.d.now();
    this.timer = setInterval(() => this.step(), 1000 / SIM_HZ);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  get running(): boolean {
    return this.timer !== null;
  }

  input(player: PlayerId, input: unknown): void {
    this.d.game.input(player, input);
  }

  /** Result at the end (also valid when forced to end by the phase timer). */
  finish(): Ranking {
    this.stop();
    return this.d.game.result();
  }

  /** One last snapshot so clients show the final state. */
  flushSnapshot(): void {
    this.d.onSnapshot(this.d.game.snapshot(), ++this.tick);
  }

  private step(): void {
    const t = this.d.now();
    const dtMs = Math.max(0, t - this.last);
    this.last = t;
    this.acc += dtMs / 1000;
    this.sinceSnap += dtMs / 1000;

    let steps = 0;
    while (this.acc >= STEP_S && steps < MAX_STEPS_PER_TICK) {
      for (const bot of this.d.bots) {
        const input = this.d.game.botInput(bot, this.d.ctx.difficulty);
        if (input != null) this.d.game.input(bot, input);
      }
      this.d.game.update(STEP_S);
      this.acc -= STEP_S;
      steps++;
    }
    if (steps === MAX_STEPS_PER_TICK) this.acc = 0; // drop the backlog instead of spiralling

    const over = this.d.game.isOver();
    if (over || this.sinceSnap >= 1 / Math.max(0.5, this.d.snapshotHz()) - STEP_S / 2) {
      this.sinceSnap = 0;
      this.flushSnapshot();
    }
    if (over) {
      this.stop();
      this.d.onOver();
    }
  }
}
