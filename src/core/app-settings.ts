// Per-device app settings (audio, accessibility, graphics). Persisted in localStorage.
import { loadJson, mergeDefaults, saveJson } from './storage';

export interface AppSettings {
  volMaster: number; volMusic: number; volSfx: number; volVoice: number; // 0..1
  mute: boolean;
  voiceOn: boolean;            // moderator speaks (speechSynthesis)
  lang: 'de' | 'en';
  colorBlind: boolean;
  bigText: boolean;
  reducedMotion: boolean;
  highContrast: boolean;
  quality: 'low' | 'medium' | 'high';
  dataSaver: boolean;
  keepAwake: boolean;
  haptics: boolean;
  hapticStrength: number;      // 0.5..1.5
}

const prefersReduced = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export const DEFAULT_APP_SETTINGS: AppSettings = {
  volMaster: 0.8, volMusic: 0.6, volSfx: 0.8, volVoice: 0.8, mute: false, voiceOn: false,
  lang: 'de', colorBlind: false, bigText: false, reducedMotion: prefersReduced, highContrast: false,
  quality: 'medium', dataSaver: false, keepAwake: true, haptics: true, hapticStrength: 1,
};

let current: AppSettings = mergeDefaults(DEFAULT_APP_SETTINGS, loadJson<unknown>('settings', null));
const listeners = new Set<(s: AppSettings, changed: (keyof AppSettings)[]) => void>();

export const getSettings = (): Readonly<AppSettings> => current;
export const reducedMotion = (): boolean => current.reducedMotion;

export function setSettings(patch: Partial<AppSettings>): void {
  const changed = (Object.keys(patch) as (keyof AppSettings)[]).filter((k) => patch[k] !== current[k]);
  if (!changed.length) return;
  current = { ...current, ...patch };
  saveJson('settings', current);
  applyDocumentClasses();
  for (const l of listeners) l(current, changed);
}

export function resetSettings(): void { setSettings({ ...DEFAULT_APP_SETTINGS }); }

export function onSettings(cb: (s: AppSettings, changed: (keyof AppSettings)[]) => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

/** Mirror accessibility settings to <html> classes (CSS reacts to them). */
export function applyDocumentClasses(): void {
  const c = document.documentElement.classList;
  c.toggle('cb', current.colorBlind);
  c.toggle('big', current.bigText);
  c.toggle('rm', current.reducedMotion);
  c.toggle('hc', current.highContrast);
  c.toggle('q-low', current.quality === 'low' || current.dataSaver);
  document.documentElement.lang = current.lang;
}
