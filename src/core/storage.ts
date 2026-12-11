// Versioned, failure-tolerant localStorage wrapper. All keys live under "1234:v1:".
// Bump VERSION to invalidate old data after incompatible changes.
const NS = '1234';
const VERSION = 'v1';
const full = (k: string) => `${NS}:${VERSION}:${k}`;

export function loadJson<T>(k: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(full(k));
    if (raw == null) return fallback;
    const v = JSON.parse(raw) as T;
    return v ?? fallback;
  } catch {
    return fallback;
  }
}

export function saveJson(k: string, v: unknown): boolean {
  try {
    localStorage.setItem(full(k), JSON.stringify(v));
    return true;
  } catch {
    return false; // private mode / quota
  }
}

export function removeKey(k: string): void {
  try { localStorage.removeItem(full(k)); } catch { /* ignore */ }
}

/** Merge stored data onto defaults; only keeps keys whose type matches the default's type. */
export function mergeDefaults<T extends object>(defaults: T, stored: unknown): T {
  const out = { ...defaults } as Record<string, unknown>;
  if (stored && typeof stored === 'object') {
    for (const [k, v] of Object.entries(stored as Record<string, unknown>)) {
      if (k in defaults && typeof v === typeof (defaults as Record<string, unknown>)[k]) out[k] = v;
    }
  }
  return out as T;
}
