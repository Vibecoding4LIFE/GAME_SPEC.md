// Display info for all 25 planned games. Used as fallback when a game is not yet in the registry
// (intro cards, settings pick-list preview, mock mode). Real games win: see gameInfo().
import { GAMES, getGame } from '../core/registry';
import type { GameMeta } from '../core/game-api';
import type { Category } from '../core/types';

type Stub = [id: string, name: string, emoji: string, cat: Category, min: number, max: number, desc: string, hint: string, bg: string, accent: string];
const STUBS: Stub[] = [
  ['tipp-tempo', 'Tipp-Tempo', '👆', 'action', 2, 12, 'Wer tippt in der Zeit am häufigsten? Schnapp dir Power-Ups.', 'Tippe so schnell du kannst', '#3a0f6e', '#ffd23f'],
  ['ampel-reflex', 'Ampel-Reflex', '🚦', 'action', 2, 12, 'Bei Grün so schnell wie möglich drücken. Fehlstarts kosten Punkte.', 'Tippe bei Grün', '#0f3d3a', '#22e3a0'],
  ['farben-chaos', 'Farben-Chaos', '🎨', 'action', 2, 12, 'Das Wort sagt eine Farbe, die Schrift zeigt eine andere. Wähle die richtige.', 'Tippe die Farbe der Schrift', '#4a0f55', '#ff8ce0'],
  ['zahlen-jagd', 'Zahlen-Jagd', '🔢', 'action', 2, 12, 'Tippe die Zahlen von 1 bis 30 in der richtigen Reihenfolge.', 'Tippe die nächste Zahl', '#0f2d5c', '#35c8ff'],
  ['ballon-pump', 'Ballon-Pump', '🎈', 'action', 2, 12, 'Pumpe den Ballon auf und sichere Punkte, bevor er platzt.', 'Halte zum Pumpen, tippe zum Sichern', '#5c1235', '#ff3d7f'],
  ['bomben-weitergabe', 'Bomben-Weitergabe', '💣', 'action', 3, 12, 'Gib die tickende Bombe weiter. Wer sie beim Knall hat, ist raus.', 'Tippe auf einen Mitspieler', '#3b1010', '#ff7a3d'],
  ['kart-sprint', 'Kart-Sprint', '🏎️', 'race', 2, 12, 'Top-Down-Rennen mit Drift und Items auf kurzen Strecken.', 'Joystick lenkt, Knopf driftet', '#103a1c', '#a3ff4f'],
  ['lauf-dschungel', 'Lauf-Dschungel', '🌴', 'race', 2, 12, 'Endless-Runner mit gleichem Level für alle, inklusive Geistern.', 'Tippe zum Springen', '#0f4a2a', '#22e3a0'],
  ['labyrinth-rennen', 'Labyrinth-Rennen', '🌀', 'race', 2, 12, 'Gleiches Labyrinth für alle. Wer zuerst am Ziel ist, gewinnt.', 'Joystick bewegt dich', '#2a1a6e', '#9b6bff'],
  ['eis-hockey', 'Eis-Hockey', '🏒', 'arena', 2, 4, 'Rutschiges Mini-Hockey als Turnier.', 'Joystick bewegt den Schläger', '#0f3a5c', '#35c8ff'],
  ['auto-fussball', 'Auto-Fußball', '⚽', 'arena', 2, 12, 'Kleine Autos schießen den Ball ins Tor.', 'Joystick lenkt, Knopf boostet', '#0f4a2f', '#22e3a0'],
  ['schleimspur', 'Schleimspur', '🐍', 'arena', 2, 12, 'Alle wachsen gleichzeitig. Wer fremde Spuren berührt, scheidet aus.', 'Joystick steuert deine Schleimspur', '#1a4a0f', '#a3ff4f'],
  ['koenigsteich', 'Königsteich', '🧊', 'arena', 2, 12, 'Schubs die anderen von der schrumpfenden Eisscholle.', 'Joystick bewegt, Knopf schubst', '#0f3a5c', '#8de7ff'],
  ['muenzen-fang', 'Münzen-Fang', '🪙', 'arena', 2, 12, 'Sammle Münzen und blockiere die anderen.', 'Joystick bewegt dich', '#4a360f', '#ffd23f'],
  ['kanonen-duell', 'Kanonen-Duell', '💥', 'arena', 2, 12, 'Winkel und Kraft einstellen und gegnerische Türme treffen.', 'Ziehen zum Zielen, loslassen feuert', '#4a1a0f', '#ff7a3d'],
  ['team-tauziehen', 'Team-Tauziehen', '🪢', 'arena', 2, 12, 'Zwei Teams, wildes Tippen im Takt.', 'Tippe im Takt', '#5c1235', '#ff3d7f'],
  ['quiz-rakete', 'Quiz-Rakete', '🚀', 'brain', 2, 12, 'Schnelle Quizfragen. Je schneller, desto höher steigt die Rakete.', 'Tippe die richtige Antwort', '#1a1a6e', '#35c8ff'],
  ['schaetz-duell', 'Schätz-Duell', '🫘', 'brain', 2, 12, 'Wer am nächsten an der richtigen Zahl liegt, gewinnt.', 'Gib deine Schätzung ein', '#3a2a0f', '#ffd23f'],
  ['wortblitz', 'Wortblitz', '🔤', 'brain', 2, 12, 'Finde so viele Wörter wie möglich aus denselben Buchstaben.', 'Tippe Buchstaben nacheinander', '#0f4a4a', '#00e5c7'],
  ['luegen-detektiv', 'Lügen-Detektiv', '🕵️', 'brain', 3, 12, 'Wahr oder gelogen? Überzeuge oder durchschaue die anderen.', 'Tippe und stimme ab', '#3a0f4a', '#8b5cff'],
  ['memory-blitz', 'Memory-Blitz', '🧠', 'memory', 2, 12, 'Merke dir eine wachsende Folge aus Farben und Tönen.', 'Tippe die Folge nach', '#4a0f55', '#ff8ce0'],
  ['rhythmus-party', 'Rhythmus-Party', '🥁', 'memory', 2, 12, 'Tippe im Takt der Musik auf die Noten.', 'Tippe im Takt', '#3a0f6e', '#9b6bff'],
  ['wackel-turm', 'Wackel-Turm', '🧱', 'memory', 2, 12, 'Stapele Blöcke so genau wie möglich.', 'Tippe zum Absetzen', '#5c360f', '#ff7a3d'],
  ['mal-raten', 'Mal-Raten', '✏️', 'creative', 3, 12, 'Einer zeichnet, die anderen raten.', 'Zeichne mit dem Finger', '#0f3a5c', '#35c8ff'],
  ['showdown', '1-2-34 Showdown', '🏆', 'creative', 2, 12, 'Das große Finale mit Blitz-Aufgaben in vier Stufen.', 'Folge den Anweisungen', '#5c0f3a', '#ffd23f'],
];

export const CATALOG: GameMeta[] = STUBS.map(([id, name, emoji, category, minPlayers, maxPlayers, description, hint, bg, accent]) => ({
  id, name, emoji, description, category, formats: ['ffa'], minPlayers, maxPlayers, durationSec: 45, netMode: 'parallel',
  controls: { kind: id.includes('hockey') || id.includes('kart') || id.includes('labyrinth') || id.includes('schleim') || id.includes('muenzen') || id.includes('koenig') || id.includes('fussball') ? ['joystick', 'buttons'] : ['tap'], buttons: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }], hint, keyboardHint: 'Pfeiltasten / WASD, Leertaste' },
  theme: { bg, accent }, music: { bpm: 110 + (id.length % 6) * 4, mood: (['hype', 'funky', 'tense', 'chill', 'epic'] as const)[id.length % 5] },
}));

/** Registered game meta, or catalog fallback, or a neutral placeholder for unknown ids. */
export function gameInfo(id: string): GameMeta {
  return getGame(id)?.meta ?? CATALOG.find((g) => g.id === id) ?? {
    ...CATALOG[0], id, name: id, emoji: '🎲', description: '', theme: { bg: '#2b1566', accent: '#ffd23f' },
  };
}

/** What the host can pick from: registered games, or the full catalog as a preview when none are registered. */
export function pickableGames(): { metas: GameMeta[]; preview: boolean } {
  const real = GAMES.map((g) => g.meta).filter((m) => !m.hidden);
  return real.length ? { metas: real, preview: false } : { metas: CATALOG, preview: true };
}
