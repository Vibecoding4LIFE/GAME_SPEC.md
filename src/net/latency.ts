// Tiny helper for "simulated latency" (debug menu): delays outgoing work by a fixed amount.

export class OutDelay {
  ms = 0;

  run(fn: () => void): void {
    if (this.ms > 0) setTimeout(fn, this.ms);
    else fn();
  }
}
