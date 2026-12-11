// Input hygiene for anything a remote player sends: profile names, emoji, colours, settings, password.

import { ALL_CATEGORIES, AVATAR_COLORS } from '../core/defaults';
import type { Category, Profile, RoomSettings } from '../core/types';

export const MAX_NAME = 16;
// Small deliberate list (German + English); matches inside words are replaced, not the whole name.
const BAD_WORDS = /arschloch|scheiss|scheiß|fick|hure|wichser|nazi|hitler|fuck|shit|bitch|cunt|nigg|whore/gi;

/** Trim, strip control characters, limit to `max` characters and mask bad words. May return ''. */
export function cleanText(raw: unknown, max: number): string {
  const s = String(raw ?? '')
    .replace(/[\p{Cc}\p{Cf}]/gu, '') // control + invisible format characters
    .replace(/\s+/g, ' ')
    .trim();
  const cut = [...s].slice(0, max).join('').trim();
  return cut.replace(BAD_WORDS, (m) => '*'.repeat(m.length));
}

export function cleanName(raw: unknown): string {
  return cleanText(raw, MAX_NAME) || 'Spieler';
}

export function cleanProfile(p: Partial<Profile> | undefined): Profile {
  const color = typeof p?.color === 'string' && /^#[0-9a-f]{6}$/i.test(p.color) ? p.color : AVATAR_COLORS[0];
  const emoji = typeof p?.emoji === 'string' && p.emoji.length > 0 ? [...p.emoji].slice(0, 4).join('') : '😎';
  return { name: cleanName(p?.name), emoji, color, hat: typeof p?.hat === 'string' ? p.hat.slice(0, 24) : undefined };
}

const clamp = (n: unknown, lo: number, hi: number, fallback: number) =>
  typeof n === 'number' && Number.isFinite(n) ? Math.min(hi, Math.max(lo, Math.round(n))) : fallback;

const strList = (v: unknown, max: number): string[] | null =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, max).map((s) => s.slice(0, 200)) : null;

/** Validate a settings patch from the host UI; unknown or malformed fields are dropped. */
export function cleanSettingsPatch(patch: Partial<RoomSettings>, current: RoomSettings): Partial<RoomSettings> {
  const out: Partial<RoomSettings> = {};
  const p = patch as Record<string, unknown>;
  if ('rounds' in p) out.rounds = clamp(p.rounds, 1, 25, current.rounds);
  if ('duration' in p) out.duration = p.duration === 'short' || p.duration === 'long' || p.duration === 'normal' ? p.duration : clamp(p.duration, 5, 600, 60);
  if (Array.isArray(p.pointsPerPlace)) out.pointsPerPlace = p.pointsPerPlace.slice(0, 12).map((n) => clamp(n, 0, 100, 0));
  for (const k of ['finalDouble', 'teamMode', 'comebackBonus', 'skipIntros', 'practice', 'hideCode', 'hostOnlyStart', 'allowSpectators'] as const) {
    if (typeof p[k] === 'boolean') out[k] = p[k] as boolean;
  }
  if (p.order === 'random' || p.order === 'fixed' || p.order === 'custom') out.order = p.order;
  if ('difficulty' in p) out.difficulty = clamp(p.difficulty, 1, 3, current.difficulty) as 1 | 2 | 3;
  if ('speed' in p) out.speed = clamp(p.speed, 1, 3, current.speed) as 1 | 2 | 3;
  if (p.categories && typeof p.categories === 'object') {
    const cats = { ...current.categories };
    for (const c of ALL_CATEGORIES) if (typeof (p.categories as Record<string, unknown>)[c] === 'boolean') cats[c as Category] = (p.categories as Record<Category, boolean>)[c];
    out.categories = cats;
  }
  const gameIds = strList(p.gameIds, 40);
  if (gameIds) out.gameIds = gameIds;
  const excluded = strList(p.excludedGameIds, 40);
  if (excluded) out.excludedGameIds = excluded;
  const win = p.win as RoomSettings['win'] | undefined;
  if (win?.kind === 'rounds') out.win = { kind: 'rounds' };
  else if (win?.kind === 'firstTo') out.win = { kind: 'firstTo', points: clamp(win.points, 1, 10_000, 50) };
  if (typeof p.lobbyName === 'string') out.lobbyName = cleanText(p.lobbyName, 24);
  if (typeof p.password === 'string') out.password = p.password.slice(0, 32);
  if ('maxPlayers' in p) out.maxPlayers = clamp(p.maxPlayers, 2, 12, current.maxPlayers);
  if ('fillWithBots' in p) out.fillWithBots = clamp(p.fillWithBots, 0, 11, 0);
  const words = strList(p.customWords, 500);
  if (words) out.customWords = words;
  if (Array.isArray(p.customQuestions)) {
    out.customQuestions = (p.customQuestions as RoomSettings['customQuestions'])
      .filter((q) => q && typeof q.q === 'string' && Array.isArray(q.a) && typeof q.correct === 'number')
      .slice(0, 200)
      .map((q) => ({ q: q.q.slice(0, 200), a: q.a.slice(0, 6).map((x) => String(x).slice(0, 100)), correct: q.correct }));
  }
  return out;
}

/** SHA-256 hex of `<code>:<password>` (code as salt so equal passwords differ per room). */
export async function hashPassword(code: string, password: string): Promise<string> {
  if (!password) return '';
  const data = new TextEncoder().encode(`${code}:${password}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
