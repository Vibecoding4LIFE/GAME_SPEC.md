// QA Phase 1, 2. Abnahme (qa-pruefer): Gegenprobe M-2 auf Logik-Ebene, unabhängig vom Entwickler-Test.
// Für jede Verhaltensart: guter Spieler (reagiert auf Vorwarnungen), naiver Spieler (Spannung mittig, nie lenken,
// nie hochreißen, keine Reaktion auf Vorwarnungen, löst nur Hänger im Takt) und „immer kurbeln“.
// Zwei Fisch-Sätze: typischer W1-Fisch (wie tests/unit) und die Forelle F004 mit erzwungenem Verhalten (wie das
// QA-Browserskript). Ergebnis: docs/qa/phase-1/abnahme2/gegenprobe-logik.json
import { describe, expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { FIGHT_BEHAVIORS, type FightBehavior, type FishId } from '../../src/data/types';
import { runDrill } from '../unit/helpers/bots';
import { fishById, startLoadout } from '../unit/helpers/gameData';

const gear = startLoadout();
const OUT = 'docs/qa/phase-1/abnahme2';

const TYPICAL: Record<FightBehavior, FishId> = {
  Ruhig: 'F004', Zappler: 'F002', Sprinter: 'F014', Taucher: 'F010', Springer: 'F012', Zickzack: 'F008', Brocken: 'F003',
  Trickser: 'F004', Versteckspieler: 'F004', Aufblaeher: 'F004', Stromer: 'F004', Blinker: 'F004', Hitzkopf: 'F004',
};

type Row = { caught: number; n: number; reasons: Record<string, number>; first3: string[] };

function run(id: FishId, beh: FightBehavior, bot: 'good' | 'naive' | 'bad', seeds: number[]): Row {
  const row: Row = { caught: 0, n: seeds.length, reasons: {}, first3: [] };
  for (const seed of seeds) {
    const r = runDrill(fishById(id), gear, seed, bot, beh);
    const o = r.outcome ?? 'timeout';
    if (o === 'caught') row.caught++;
    row.reasons[o] = (row.reasons[o] ?? 0) + 1;
    if (seed <= 3) row.first3.push(o);
  }
  return row;
}

describe('QA M-2 Gegenprobe (Logik)', () => {
  it('alle 13 Verhaltensarten × 3 Spieler, Seeds 1–3 und 1–30', () => {
    const seeds30 = Array.from({ length: 30 }, (_, i) => i + 1);
    const out: Record<string, Record<string, Record<string, Row>>> = {};
    for (const set of ['typisch', 'F004'] as const) {
      out[set] = {};
      for (const beh of FIGHT_BEHAVIORS) {
        const id = set === 'typisch' ? TYPICAL[beh] : 'F004';
        out[set][beh] = {
          good: run(id, beh, 'good', seeds30),
          naive: run(id, beh, 'naive', seeds30),
          bad: run(id, beh, 'bad', seeds30),
        };
      }
    }
    mkdirSync(OUT, { recursive: true });
    writeFileSync(`${OUT}/gegenprobe-logik.json`, JSON.stringify(out, null, 1));
    const lines: string[] = [];
    for (const set of Object.keys(out)) for (const [beh, r] of Object.entries(out[set]!)) {
      lines.push(`${set.padEnd(7)} ${beh.padEnd(16)} gut ${r.good!.caught}/30  naiv ${r.naive!.caught}/30 [${r.naive!.first3.join(',')}]  kurbeln ${r.bad!.caught}/30 [${r.bad!.first3.join(',')}]`);
    }
    console.info(lines.join('\n'));
    expect(Object.keys(out.typisch!).length).toBe(13);
  });
});

describe('QA M-2 Zusatz: Dauer und Sonderfälle', () => {
  it('mittlere Drilldauer gut vs. naiv; Versteckspieler ohne Tippen; Zickzack falsch herum lenken', async () => {
    const { Rng } = await import('../../src/core/random');
    const { createDrill, stepDrill } = await import('../../src/game/drill');
    const { b } = await import('../unit/helpers/gameData');
    const DT = 1 / 60;
    const res: Record<string, unknown> = {};
    const mean = (xs: number[]) => Math.round((xs.reduce((a, x) => a + x, 0) / Math.max(1, xs.length)) * 10) / 10;
    for (const beh of ['Zickzack', 'Versteckspieler', 'Zappler', 'Blinker', 'Ruhig'] as FightBehavior[]) {
      const g: number[] = []; const n: number[] = [];
      for (let seed = 1; seed <= 30; seed++) {
        const rg = runDrill(fishById(TYPICAL[beh]), gear, seed, 'good', beh); if (rg.outcome === 'caught') g.push(rg.timeS);
        const rn = runDrill(fishById(TYPICAL[beh]), gear, seed, 'naive', beh); if (rn.outcome === 'caught') n.push(rn.timeS);
      }
      res[`dauer:${beh}`] = { gutS: mean(g), naivS: mean(n) };
    }
    // eigene Spieler-Varianten
    const custom = (beh: FightBehavior, id: FishId, mode: 'noTap' | 'wrongSteer', seed: number) => {
      const s = createDrill(fishById(id), gear, b, new Rng(seed), { sizeX: b.size.mu, forceBehavior: beh, world: 'W1', weather: 'Sonnig' });
      while (!s.outcome && s.elapsedS < 240) {
        const reel = s.tension < (s.zone.lo + s.zone.hi) / 2;
        const steer = mode === 'wrongSteer' ? (s.pullDir === 'left' ? -1 : s.pullDir === 'right' ? 1 : 0) : 0;
        stepDrill(s, { reel, steer, rodUp: false, tap: false }, DT);
      }
      return `${s.outcome ?? 'timeout'}@${s.elapsedS.toFixed(1)}`;
    };
    res['Versteckspieler ohne Tippen'] = [1, 2, 3].map((sd) => custom('Versteckspieler', 'F004', 'noTap', sd));
    res['Zickzack falsch herum gelenkt'] = [1, 2, 3].map((sd) => custom('Zickzack', 'F008', 'wrongSteer', sd));
    res['Sprinter falsch herum gelenkt'] = [1, 2, 3].map((sd) => custom('Sprinter', 'F014', 'wrongSteer', sd));
    writeFileSync(`${OUT}/gegenprobe-logik-zusatz.json`, JSON.stringify(res, null, 1));
    expect(res).toBeTruthy();
  });
});

describe('QA M-2 Zusatz: Reaktionszeit (Mensch reagiert verspätet)', () => {
  it('guter Spieler, der erst X s nach Aktionsbeginn reagiert (Vorwarnung ignoriert)', async () => {
    const { Rng } = await import('../../src/core/random');
    const { createDrill, stepDrill } = await import('../../src/game/drill');
    const { goodDrillBot, naiveDrillBot } = await import('../unit/helpers/bots');
    const { b } = await import('../unit/helpers/gameData');
    const DT = 1 / 60;
    const res: Record<string, Record<string, string>> = {};
    for (const [beh, id] of [['Sprinter', 'F014'], ['Taucher', 'F010'], ['Stromer', 'F004'], ['Trickser', 'F004'], ['Aufblaeher', 'F004'], ['Springer', 'F012']] as [FightBehavior, FishId][]) {
      res[beh] = {};
      for (const delay of [0, 0.2, 0.3, 0.4, 0.5, 0.7]) {
        let caught = 0;
        for (let seed = 1; seed <= 20; seed++) {
          const s = createDrill(fishById(id), gear, b, new Rng(seed), { sizeX: b.size.mu, forceBehavior: beh, world: 'W1', weather: 'Sonnig' });
          const mem = { lastTapS: -Infinity, lastDir: s.pullDir };
          let stageKey = ''; let since = 0;
          while (!s.outcome && s.elapsedS < 240) {
            const key = `${s.actionCount}:${s.stage.kind}`;
            if (key !== stageKey) { stageKey = key; since = 0; } else since += DT;
            // Vorwarnung wird nicht beachtet; ab Aktionsbeginn reagiert der Spieler nach `delay` s
            const active = s.stage.kind !== 'rest' && s.stage.kind !== 'telegraph';
            const input = active && since >= delay ? goodDrillBot(s, mem) : naiveDrillBot(s, mem);
            stepDrill(s, input, DT);
          }
          if (s.outcome === 'caught') caught++;
        }
        res[beh]![`${delay}s`] = `${caught}/20`;
      }
    }
    writeFileSync(`${OUT}/gegenprobe-logik-reaktionszeit.json`, JSON.stringify(res, null, 1));
    expect(res).toBeTruthy();
  });
});

describe('QA M-2 Zusatz: Reaktionszeit ab Vorwarnung', () => {
  it('guter Spieler reagiert X s nach Beginn der Vorwarnung (vorher naiv)', async () => {
    const { Rng } = await import('../../src/core/random');
    const { createDrill, stepDrill } = await import('../../src/game/drill');
    const { goodDrillBot, naiveDrillBot } = await import('../unit/helpers/bots');
    const { b } = await import('../unit/helpers/gameData');
    const DT = 1 / 60;
    const res: Record<string, Record<string, string>> = {};
    for (const [beh, id] of [['Trickser', 'F004'], ['Springer', 'F012'], ['Aufblaeher', 'F004'], ['Sprinter', 'F014'], ['Taucher', 'F010'], ['Stromer', 'F004']] as [FightBehavior, FishId][]) {
      res[beh] = {};
      for (const delay of [0, 0.15, 0.25, 0.3, 0.35, 0.4, 0.5]) {
        let caught = 0;
        for (let seed = 1; seed <= 20; seed++) {
          const s = createDrill(fishById(id), gear, b, new Rng(seed), { sizeX: b.size.mu, forceBehavior: beh, world: 'W1', weather: 'Sonnig' });
          const mem = { lastTapS: -Infinity, lastDir: s.pullDir };
          let teleAt = -Infinity; let lastAction = -1;
          while (!s.outcome && s.elapsedS < 240) {
            if (s.stage.kind === 'telegraph' && lastAction !== s.actionCount) { lastAction = s.actionCount; teleAt = s.elapsedS; }
            // Trickser: die Schein-Müdigkeit ist keine Vorwarnung → dort naiv (gierig)
            const inFake = s.stage.kind === 'fake';
            const aware = !inFake && s.stage.kind !== 'rest' && s.elapsedS - teleAt >= delay;
            stepDrill(s, aware ? goodDrillBot(s, mem) : naiveDrillBot(s, mem), DT);
          }
          if (s.outcome === 'caught') caught++;
        }
        res[beh]![`${delay}s`] = `${caught}/20`;
      }
    }
    writeFileSync(`${OUT}/gegenprobe-logik-reaktion-vorwarnung.json`, JSON.stringify(res));
    expect(res).toBeTruthy();
  });
});
