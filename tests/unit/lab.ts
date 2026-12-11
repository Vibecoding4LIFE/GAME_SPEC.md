// Test helpers: a "lab" of devices on one in-memory network, driven by fake timers.
import { vi } from 'vitest';
import type { Profile } from '../../src/core/types';
import type { Envelope } from '../../src/net/protocol';
import { MemoryBus } from '../../src/net/memory-transport';
import { createSessionFactory } from '../../src/net/room';
import type { Session } from '../../src/net/session-api';

export function memStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    clear: () => m.clear(),
    getItem: (k) => m.get(k) ?? null,
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => void m.delete(k),
    setItem: (k, v) => void m.set(k, String(v)),
  };
}

export const profile = (name: string): Profile => ({ name, emoji: '😎', color: '#ff3d7f' });

/** Fake timers, but keep setImmediate real so crypto.subtle (thread pool) can finish. */
export function useLabTimers(): void {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
}

export const run = (ms: number) => vi.advanceTimersByTimeAsync(ms);

export async function realTick(n = 3): Promise<void> {
  for (let i = 0; i < n; i++) await new Promise<void>((r) => (globalThis as unknown as { setImmediate(f: () => void): void }).setImmediate(r));
}

/** Advance fake time in small steps until `p` settles (needed when real async work like SHA-256 is involved). */
export async function drive<T>(p: Promise<T>, maxMs = 20_000): Promise<T> {
  let done = false;
  const guarded = p.finally(() => (done = true));
  guarded.catch(() => {});
  for (let t = 0; t < maxMs && !done; t += 50) {
    await realTick(2);
    await run(50);
  }
  return guarded;
}

export class Lab {
  readonly bus = new MemoryBus();
  /** One storage per device, like one browser each (keyed by device name). */
  readonly storages = new Map<string, Storage>();
  /** Every envelope any device sends (for asserting what travels point-to-point vs. broadcast). */
  readonly sent: Envelope[] = [];

  factory(device: string) {
    let storage = this.storages.get(device);
    if (!storage) this.storages.set(device, (storage = memStorage()));
    return createSessionFactory({
      transport: (me) => {
        const t = this.bus.transport(me);
        const send = t.send.bind(t);
        t.send = (env) => (this.sent.push(env), send(env));
        return t;
      },
      storage,
    });
  }

  async host(device = 'host', settings: Parameters<ReturnType<typeof createSessionFactory>['create']>[1] = {}): Promise<Session> {
    const s = await this.factory(device).create(profile(device), settings);
    await run(20);
    return s;
  }

  async join(code: string, device: string, password?: string): Promise<Session> {
    const s = await drive(this.factory(device).join(code, profile(device), password));
    await run(20);
    return s;
  }
}

export const phaseOf = (s: Session) => s.state?.phase;
