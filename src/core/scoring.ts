// Pure scoring helpers: match points per game, win condition, standings and end-of-match titles.
//
// Team mode: every player still gets an individual place from the game, but match points are
// per TEAM. Team points = the AVERAGE (rounded) of its members' place points, so a team with
// fewer players is not punished. Every member receives the team's points, so `totals` is equal
// within a team and team standings are the average of member totals.

import type { Highlight, Player, PlayerId, Placement, Ranking, RoomSettings, RoomState, RoundRecord } from './types';

export const COMEBACK_BONUS = 2;

export interface AwardInput {
  ranking: Ranking;
  participants: Player[];            // who took part (bots included, spectators excluded)
  totals: Record<PlayerId, number>;  // totals BEFORE this round
  settings: RoomSettings;
  isFinalRound: boolean;
}

/**
 * Fill `points` of every placement. Ties share the better place's points (the game already gives
 * tied players the same `place`). Participants missing from the ranking (left mid-game) are
 * appended on the last place. finalDouble doubles the place points of the last round; the
 * comeback bonus (+2, flat, after doubling) goes to whoever was last in the totals before the round.
 */
export function awardPoints(input: AwardInput): Ranking {
  const { ranking, participants, totals, settings, isFinalRound } = input;
  const placements = completePlacements(ranking.placements, participants);
  const mult = isFinalRound && settings.finalDouble ? 2 : 1;
  const placePoints = (p: Placement) => (settings.pointsPerPlace[p.place - 1] ?? 0) * mult;
  const byId = new Map(participants.map((p) => [p.id, p]));

  const base = new Map<PlayerId, number>(placements.map((p) => [p.playerId, placePoints(p)]));
  if (settings.teamMode) {
    for (const team of [0, 1] as const) {
      const members = placements.filter((p) => byId.get(p.playerId)?.team === team);
      if (members.length === 0) continue;
      const avg = Math.round(members.reduce((s, p) => s + (base.get(p.playerId) ?? 0), 0) / members.length);
      for (const m of members) base.set(m.playerId, avg);
    }
  }

  const bonusIds = settings.comebackBonus ? new Set(lastPlace(totals, participants, settings.teamMode)) : new Set<PlayerId>();
  return {
    highlights: ranking.highlights,
    placements: placements.map((p) => ({
      ...p,
      points: (base.get(p.playerId) ?? 0) + (bonusIds.has(p.playerId) ? COMEBACK_BONUS : 0),
    })),
  };
}

function completePlacements(placements: Placement[], participants: Player[]): Placement[] {
  const ids = new Set(participants.map((p) => p.id));
  const kept = placements.filter((p) => ids.has(p.playerId));
  const missing = participants.filter((p) => !kept.some((k) => k.playerId === p.id));
  const lastPlace = kept.length + 1;
  return [...kept, ...missing.map((p) => ({ playerId: p.id, place: lastPlace, score: 0 }))];
}

/** Players (or whole team) with the lowest total. Nobody if everybody is level. */
export function lastPlace(totals: Record<PlayerId, number>, participants: Player[], teamMode: boolean): PlayerId[] {
  if (participants.length < 2) return [];
  const value = (p: Player) => (teamMode ? teamTotal(totals, participants, p.team) : (totals[p.id] ?? 0));
  const values = participants.map(value);
  const min = Math.min(...values);
  if (min === Math.max(...values)) return [];
  return participants.filter((p) => value(p) === min).map((p) => p.id);
}

function teamTotal(totals: Record<PlayerId, number>, players: Player[], team: 0 | 1 | undefined): number {
  const members = players.filter((p) => p.team === team);
  return members.length ? members.reduce((s, p) => s + (totals[p.id] ?? 0), 0) / members.length : 0;
}

export function addToTotals(totals: Record<PlayerId, number>, ranking: Ranking): Record<PlayerId, number> {
  const out = { ...totals };
  for (const p of ranking.placements) out[p.playerId] = (out[p.playerId] ?? 0) + (p.points ?? 0);
  return out;
}

/** True when the match ends after the round that was just scored (`round` = its index). */
export function isMatchOver(round: number, playlistLength: number, totals: Record<PlayerId, number>, settings: RoomSettings): boolean {
  if (round + 1 >= playlistLength) return true;
  if (settings.win.kind === 'firstTo') return Math.max(0, ...Object.values(totals)) >= settings.win.points;
  return false;
}

export interface Standing {
  playerId: PlayerId;
  points: number;
  place: number; // 1-based, ties share (1,1,3)
}

export function standings(totals: Record<PlayerId, number>, players: Player[]): Standing[] {
  const sorted = players
    .filter((p) => !p.spectator)
    .map((p) => ({ playerId: p.id, points: totals[p.id] ?? 0 }))
    .sort((a, b) => b.points - a.points);
  const out: Standing[] = [];
  sorted.forEach((s, i) => out.push({ ...s, place: i > 0 && sorted[i - 1].points === s.points ? out[i - 1].place : i + 1 }));
  return out;
}

export interface TeamStanding {
  team: 0 | 1;
  points: number;
  members: PlayerId[];
}

export function teamStandings(totals: Record<PlayerId, number>, players: Player[]): TeamStanding[] {
  const active = players.filter((p) => !p.spectator);
  return ([0, 1] as const)
    .map((team) => ({
      team,
      points: Math.round(teamTotal(totals, active, team)),
      members: active.filter((p) => p.team === team).map((p) => p.id),
    }))
    .sort((a, b) => b.points - a.points);
}

// ---------------------------------------------------------------- titles

export interface Title {
  id: string;        // stable key for i18n / icons
  label: string;     // German display text
  emoji: string;
  detail?: string;   // e.g. "3 Siege"
}

interface Stats {
  total: number;
  wins: number;
  seconds: number;
  lasts: number;
  topHalf: number;
  speed: number;     // highlights that mention speed / reactions
  rise: number;      // best climb in the ranking over the match
}

interface TitleRule {
  title: Omit<Title, 'detail'>;
  metric: (s: Stats) => number;
  min: number;
  detail?: (s: Stats) => string;
}

// Priority order: earlier titles are handed out first; each player gets exactly one title.
const RULES: TitleRule[] = [
  { title: { id: 'champion', label: 'Champion', emoji: '👑' }, metric: (s) => s.total, min: 1, detail: (s) => `${s.total} Punkte` },
  { title: { id: 'reaction', label: 'Reaktions-König', emoji: '⚡' }, metric: (s) => s.speed, min: 1, detail: (s) => `${s.speed}x am schnellsten` },
  { title: { id: 'comeback', label: 'Comeback-Meister', emoji: '🚀' }, metric: (s) => s.rise, min: 2, detail: (s) => `${s.rise} Plätze aufgeholt` },
  { title: { id: 'winner', label: 'Serien-Sieger', emoji: '🏆' }, metric: (s) => s.wins, min: 2, detail: (s) => `${s.wins} Spielsiege` },
  { title: { id: 'unlucky', label: 'Pechvogel', emoji: '🐦' }, metric: (s) => s.lasts, min: 2, detail: (s) => `${s.lasts}x Letzter` },
  { title: { id: 'steady', label: 'Dauerbrenner', emoji: '🔥' }, metric: (s) => s.topHalf, min: 3, detail: (s) => `${s.topHalf}x obere Hälfte` },
  { title: { id: 'close', label: 'Knapp daneben', emoji: '🥈' }, metric: (s) => s.seconds, min: 1, detail: (s) => `${s.seconds}x Zweiter` },
];

const FALLBACKS: Omit<Title, 'detail'>[] = [
  { id: 'party', label: 'Stimmungskanone', emoji: '🎉' },
  { id: 'guest', label: 'Überraschungsgast', emoji: '🎁' },
  { id: 'rock', label: 'Fels in der Brandung', emoji: '🪨' },
  { id: 'lucky', label: 'Glücksritter', emoji: '🎲' },
  { id: 'brave', label: 'Tapferer Teilnehmer', emoji: '🎈' },
  { id: 'team', label: 'Teamplayer', emoji: '🤝' },
];

const SPEED_WORDS = /schnell|reaktion|blitz|flink/i;

/** One title for every player, derived from the match history (places, highlights, totals). */
export function computeTitles(state: Pick<RoomState, 'history' | 'totals' | 'players'>): Record<PlayerId, Title> {
  const players = state.players.filter((p) => !p.spectator);
  const stats = computeStats(state.history, players.map((p) => p.id), state.totals);
  const result: Record<PlayerId, Title> = {};
  const free = () => players.filter((p) => !result[p.id]);

  for (const rule of RULES) {
    const candidates = free()
      .filter((p) => rule.metric(stats[p.id]) >= rule.min)
      // best metric first, then more match points, then id for a stable result on every device
      .sort((a, b) => rule.metric(stats[b.id]) - rule.metric(stats[a.id]) || stats[b.id].total - stats[a.id].total || a.id.localeCompare(b.id));
    const best = candidates[0];
    if (best) result[best.id] = { ...rule.title, detail: rule.detail?.(stats[best.id]) };
  }
  free()
    .sort((a, b) => a.id.localeCompare(b.id))
    .forEach((p, i) => (result[p.id] = { ...FALLBACKS[i % FALLBACKS.length] }));
  return result;
}

function computeStats(history: RoundRecord[], ids: PlayerId[], totals: Record<PlayerId, number>): Record<PlayerId, Stats> {
  const stats: Record<PlayerId, Stats> = {};
  for (const id of ids) stats[id] = { total: totals[id] ?? 0, wins: 0, seconds: 0, lasts: 0, topHalf: 0, speed: 0, rise: 0 };

  const running: Record<PlayerId, number> = Object.fromEntries(ids.map((id) => [id, 0]));
  const worstRank: Record<PlayerId, number> = Object.fromEntries(ids.map((id) => [id, 1]));
  let finalRank: Record<PlayerId, number> = Object.fromEntries(ids.map((id) => [id, 1]));

  for (const round of history) {
    const placements = round.ranking.placements.filter((p) => stats[p.playerId]);
    const worst = Math.max(1, ...placements.map((p) => p.place));
    for (const p of placements) {
      const s = stats[p.playerId];
      if (p.place === 1) s.wins++;
      if (p.place === 2) s.seconds++;
      if (p.place === worst && worst > 1) s.lasts++;
      if (p.place <= Math.ceil(placements.length / 2)) s.topHalf++;
      running[p.playerId] += p.points ?? 0;
    }
    for (const h of round.ranking.highlights as Highlight[]) {
      if (stats[h.playerId] && SPEED_WORDS.test(h.title)) stats[h.playerId].speed++;
    }
    finalRank = Object.fromEntries(ids.map((id) => [id, 1 + ids.filter((o) => running[o] > running[id]).length]));
    for (const id of ids) worstRank[id] = Math.max(worstRank[id], finalRank[id]);
  }
  for (const id of ids) stats[id].rise = worstRank[id] - finalRank[id];
  return stats;
}
