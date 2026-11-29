// Dynamisch gebaute Text-Schlüssel des Mehrspieler-Teils existieren in de und en (B7).
import { describe, expect, it } from 'vitest';
import de from '../../src/i18n/de.json';
import en from '../../src/i18n/en.json';
import { AWARDS, EMOTES, EQUIPMENT_RULES, ROD_REASONS, SUPPORTED_MODES } from '../../src/net/messages';

const OPEN_FAILURES = ['auth', 'anonymAus', 'nichtKonfiguriert', 'gesperrt', 'voll', 'zeit', 'code', 'netz'];

describe('Mehrspieler-Texte', () => {
  const keys = [
    ...ROD_REASONS.map((r) => `net.reason.${r}`), ...AWARDS.map((a) => `net.award.${a}`), ...EMOTES.map((e) => `net.emote.${e}`),
    ...EQUIPMENT_RULES.map((e) => `net.equip.${e}`), ...SUPPORTED_MODES.map((m) => `net.mode.${m}`),
    ...OPEN_FAILURES.map((f) => `net.err.${f}`), 'net.aborted.hostBeendet', 'net.aborted.hostWeg',
  ];
  it.each([['de', de], ['en', en]] as const)('%s hat alle Schlüssel', (_l, table) => {
    expect(keys.filter((k) => !(k in (table as Record<string, string>)))).toEqual([]);
  });
});
