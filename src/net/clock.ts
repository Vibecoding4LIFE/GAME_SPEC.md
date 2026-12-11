// Shared clock. The host's Date.now() is the reference; clients estimate their offset by pinging
// the host. Each sync round sends PING_SAMPLES pings; the sample with the smallest round trip
// wins (least queueing = most symmetric path). now() = local time + offset = host time.
// Re-synced every RESYNC_MS to follow clock drift.

export const PING_SAMPLES = 5;
export const PING_SPACING_MS = 120;
export const RESYNC_MS = 10_000;

export interface ClockOptions {
  /** Send a ping carrying the client send time `c`. */
  sendPing(c: number, lastRttMs: number): void;
  localNow?: () => number;
  /** Called after every completed sync round. */
  onSync?(rttMs: number, offsetMs: number): void;
}

export class ClockSync {
  private offset = 0;
  private rtt = 0;
  private best: { rtt: number; offset: number } | null = null;
  private samples = 0;
  private timers: ReturnType<typeof setTimeout>[] = [];
  private resync: ReturnType<typeof setInterval> | null = null;
  private readonly localNow: () => number;

  constructor(private readonly opts: ClockOptions) {
    this.localNow = opts.localNow ?? Date.now;
  }

  /** Shared (host) time in ms. */
  now(): number {
    return this.localNow() + this.offset;
  }

  get rttMs(): number {
    return this.rtt;
  }

  get offsetMs(): number {
    return this.offset;
  }

  start(): void {
    this.stop();
    this.burst();
    this.resync = setInterval(() => this.burst(), RESYNC_MS);
  }

  stop(): void {
    this.timers.forEach(clearTimeout);
    this.timers = [];
    if (this.resync) clearInterval(this.resync);
    this.resync = null;
  }

  /** Feed the host's `pong` (c = our send time, h = host clock at reply). */
  onPong(c: number, h: number): void {
    const t = this.localNow();
    const rtt = Math.max(0, t - c);
    const offset = h + rtt / 2 - t;
    if (!this.best || rtt < this.best.rtt) this.best = { rtt, offset };
    if (++this.samples >= PING_SAMPLES) this.commit();
  }

  private burst(): void {
    if (this.best) this.commit(); // a previous round that lost some pongs still counts
    this.best = null;
    this.samples = 0;
    for (let i = 0; i < PING_SAMPLES; i++) {
      this.timers.push(setTimeout(() => this.opts.sendPing(this.localNow(), this.rtt), i * PING_SPACING_MS));
    }
  }

  private commit(): void {
    if (!this.best) return;
    this.offset = this.best.offset;
    this.rtt = this.best.rtt;
    this.opts.onSync?.(this.rtt, this.offset);
    this.best = null;
    this.samples = 0;
  }
}
