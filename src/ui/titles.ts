// Final-ceremony titles for everyone, derived from state.history + state.totals.
import type { PlayerId, RoomState } from '../core/types';

export interface PlayerTitle { key: string; emoji: string }
const FALLBACK: PlayerTitle[] = [
  { key: 'title.f1', emoji: '🎉' }, { key: 'title.f2', emoji: '🍀' }, { key: 'title.f3', emoji: '🤝' },
  { key: 'title.f4', emoji: '🌈' }, { key: 'title.f5', emoji: '🎈' }, { key: 'title.f6', emoji: '😎' },
];

/**
 * Competition ranking for a list of totals sorted high -> low: equal totals share the better place
 * (30, 30, 17 -> 1, 1, 3). Same rule as core/scoring.ts `standings()`, but works on any sorted list.
 */
export function sharedPlaces(sortedTotals: number[]): number[] {
  const out: number[] = [];
  sortedTotals.forEach((v, i) => out.push(i > 0 && sortedTotals[i - 1] === v ? out[i - 1] : i + 1));
  return out;
}

/** Everybody ranked by match points, with shared places for ties. */
export function rankedStandings(s: RoomState): { id: PlayerId; place: number; points: number }[] {
  const ids = standings(s);
  const pts = ids.map((id) => s.totals[id] ?? 0);
  const places = sharedPlaces(pts);
  return ids.map((id, i) => ({ id, place: places[i], points: pts[i] }));
}

export function standings(s: RoomState): PlayerId[] {
  return [...s.players.filter((p) => !p.spectator || s.totals[p.id] != null)].sort((a, b) => (s.totals[b.id] ?? 0) - (s.totals[a.id] ?? 0)).map((p) => p.id);
}

export function computeTitles(s: RoomState): Record<PlayerId, PlayerTitle> {
  const ids = standings(s);
  const n = ids.length;
  const stat: Record<string, { wins: number; seconds: number; lasts: number; hl: number; fast: number; rounds: number }> = {};
  for (const id of ids) stat[id] = { wins: 0, seconds: 0, lasts: 0, hl: 0, fast: 0, rounds: 0 };
  for (const r of s.history) {
    const maxPlace = Math.max(...r.ranking.placements.map((p) => p.place), 1);
    for (const p of r.ranking.placements) {
      const st = stat[p.playerId]; if (!st) continue;
      st.rounds++;
      if (p.place === 1) st.wins++; if (p.place === 2) st.seconds++;
      if (p.place === maxPlace && r.ranking.placements.length >= 3) st.lasts++;
    }
    for (const hl of r.ranking.highlights) { const st = stat[hl.playerId]; if (!st) continue; st.hl++; if (/finger|reaktion|schnell|blitz/i.test(hl.title)) st.fast++; }
  }
  // rank after half of the rounds -> comeback
  const half = Math.ceil(s.history.length / 2);
  const mid: Record<string, number> = {};
  for (const r of s.history.slice(0, half)) for (const p of r.ranking.placements) mid[p.playerId] = (mid[p.playerId] ?? 0) + (p.points ?? 0);
  const midRank = [...ids].sort((a, b) => (mid[b] ?? 0) - (mid[a] ?? 0));

  const cands: { id: string; key: string; emoji: string; score: number }[] = [];
  ids.forEach((id, rank) => {
    const st = stat[id];
    if (rank === 0) cands.push({ id, key: 'title.king', emoji: '👑', score: 1000 });
    if (st.wins >= 2) cands.push({ id, key: 'title.wins', emoji: '🏅', score: 100 + st.wins });
    const cb = midRank.indexOf(id) - rank;
    if (s.history.length >= 3 && cb >= 2) cands.push({ id, key: 'title.comeback', emoji: '🚀', score: 80 + cb });
    if (st.fast >= 1) cands.push({ id, key: 'title.reaction', emoji: '⚡', score: 70 + st.fast });
    if (st.hl >= 2) cands.push({ id, key: 'title.highlight', emoji: '🌟', score: 60 + st.hl });
    if (st.lasts >= 2) cands.push({ id, key: 'title.unlucky', emoji: '🐦', score: 50 + st.lasts });
    if (st.seconds >= 2) cands.push({ id, key: 'title.silver', emoji: '🥈', score: 45 + st.seconds });
    if (st.lasts === 0 && st.rounds >= 3) cands.push({ id, key: 'title.steady', emoji: '🛡️', score: 30 });
    if (rank === n - 1 && n >= 3) cands.push({ id, key: 'title.lantern', emoji: '🏮', score: 20 });
  });
  cands.sort((a, b) => b.score - a.score);
  const out: Record<string, PlayerTitle> = {};
  const used = new Set<string>();
  for (const c of cands) { if (out[c.id] || used.has(c.key)) continue; out[c.id] = { key: c.key, emoji: c.emoji }; used.add(c.key); }
  let f = 0;
  for (const id of ids) if (!out[id]) out[id] = FALLBACK[f++ % FALLBACK.length];
  return out;
}
