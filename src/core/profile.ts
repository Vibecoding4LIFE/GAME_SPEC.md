// Local player profile (name/emoji/colour) – saved per device.
import type { Profile } from './types';
import { AVATAR_COLORS, AVATAR_EMOJIS } from './defaults';
import { loadJson, saveJson } from './storage';

const ADJ = ['Flotter', 'Wilder', 'Cooler', 'Lauter', 'Flinker', 'Kluger', 'Mutiger', 'Frecher', 'Bunter', 'Wackeliger'];
const NOUN = ['Fuchs', 'Pinguin', 'Panda', 'Blitz', 'Keks', 'Drache', 'Tiger', 'Pilot', 'Waschbär', 'Käfer'];
const pick = <T,>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];

export function randomProfile(): Profile {
  return { name: `${pick(ADJ)} ${pick(NOUN)}`.slice(0, 16), emoji: pick(AVATAR_EMOJIS), color: pick(AVATAR_COLORS) };
}

export function cleanName(n: string): string {
  return n.replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 16);
}

/** Returns the saved profile or null (first start -> ask the player). */
export function loadProfile(): Profile | null {
  const p = loadJson<Partial<Profile> | null>('profile', null);
  if (!p || typeof p.name !== 'string' || !p.name) return null;
  return { name: cleanName(p.name), emoji: p.emoji || AVATAR_EMOJIS[0], color: p.color || AVATAR_COLORS[0] };
}
export const saveProfile = (p: Profile): void => { saveJson('profile', p); };
