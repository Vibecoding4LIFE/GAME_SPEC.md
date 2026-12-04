// QA Phase 1, 2. Abnahme (qa-pruefer): Nachprüfung von K-1 (Vorwarnungen im Bild), M-2 (falsche Reaktion bestraft),
// M-3 (HUD-Größe), Kleinkram und UI-Feinschliff. Alles im sandboxed iframe-Harness (Nachbau der Artifact-Vorschau).
// Aufruf: npx playwright test -c tests/qa/playwright.qa.config.ts phase1-nachpruefung
// Ergebnisse: docs/qa/phase-1/abnahme2/*.png / *.json
import { test, expect, type CDPSession, type Frame, type Page } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import { startGame, tapAt, watchConsole } from '../e2e/helpers';

const HARNESS = 'http://127.0.0.1:4174/iframe-harness.html';
const OUT = 'docs/qa/phase-1/abnahme2';
mkdirSync(OUT, { recursive: true });

interface W {
  rodState: string; tension: number; zone: { lo: number; hi: number } | null; behavior: string | null; pullDir: string | null;
  snag: { count: number; needed: number } | null; lastEscape: string | null; drillLog: string[]; catchCardOpen: boolean;
  telegraph: string | null; frozen: boolean; hudZoom: number; input: { mode: string; steer: number; reeling: boolean };
}
type Hooks = Record<string, (...a: unknown[]) => unknown>;
const st = (f: Frame): Promise<W> => f.evaluate(() => {
  const w = (window as unknown as { __KK: { welt: W } }).__KK.welt;
  return { ...w, hooks: undefined, drillLog: [...w.drillLog], input: { ...w.input } } as W;
});
const hook = (f: Frame, name: string, ...args: unknown[]) =>
  f.evaluate(([n, a]) => ((window as unknown as { __KK: { welt: { hooks: Hooks } } }).__KK.welt.hooks[n as string] as (...x: unknown[]) => unknown)(...(a as unknown[])), [name, args] as const);
const waitState = (f: Frame, states: string[], timeout = 20_000) =>
  f.waitForFunction((s) => s.includes((window as unknown as { __KK: { welt: { rodState: string } } }).__KK.welt.rodState), states, { timeout, polling: 'raf' });
const relevant = (e: string[]) => e.filter((x) => !/GL Driver|GPU stall/.test(x));
const sleep = (p: Page, ms: number) => p.waitForTimeout(ms);

async function openFrame(page: Page, cdp: CDPSession | null): Promise<Frame> {
  await page.goto(HARNESS);
  const el = await page.waitForSelector('#game');
  const f = await el.contentFrame();
  if (!f) throw new Error('kein iframe');
  await startGame(f, cdp);
  return f;
}
async function fresh(f: Frame): Promise<void> {
  await hook(f, 'resetSave');
  await f.waitForFunction(() => (window as unknown as { __KK?: { welt?: { rodState: string } } }).__KK?.welt?.rodState === 'Idle', null, { timeout: 30_000 });
  const go = f.locator('.intro__go');
  if (await go.isVisible().catch(() => false)) await go.click();
  await hook(f, 'setPhase', 'Tag');
  await hook(f, 'setWeather', 'Sonnig');
}

// ------------------------------------------------------------------ 1. K-1: Vorwarnungen in Echtzeit und angehalten

const CASES: [string, string, string, boolean][] = [
  ['Zappler', 'spike', 'F002', false], ['Sprinter', 'sprint', 'F014', false], ['Taucher', 'dive', 'F010', false],
  ['Springer', 'jump', 'F012', false], ['Zickzack', 'zigzag', 'F008', false], ['Trickser', 'flee', 'F004', true],
  ['Versteckspieler', 'cover', 'F004', true], ['Aufblaeher', 'inflate', 'F004', true], ['Stromer', 'shock', 'F004', true],
  ['Blinker', 'invisible', 'F004', true], ['Hitzkopf', 'heat', 'F004', true],
];

for (const proj of ['desktop', 'iphone']) {
  test(`K-1 Vorwarnungen im iframe (${proj}): Echtzeit-Serie + angehaltenes Bild`, async ({ page }, info) => {
    test.skip(info.project.name !== proj, proj);
    test.setTimeout(900_000);
    const errors = watchConsole(page);
    const f = await openFrame(page, null);
    await fresh(f);
    await hook(f, 'autopilot', true);
    const res: Record<string, unknown> = {};
    for (const [beh, action, fish, force] of CASES) {
      await hook(f, 'forceFish', fish);
      await hook(f, 'forceBehavior', force ? beh : null);
      const r: Record<string, unknown> = {};
      // a) Echtzeit: sobald die Vorwarnung gezeichnet wird, 3 Bilder hintereinander (ohne Anhalten)
      for (let attempt = 0; attempt < 4 && !r.live; attempt++) {
        await waitState(f, ['Sinking', 'Waiting', 'Idle', 'Casting'], 30_000);
        await waitState(f, ['Sinking', 'Waiting'], 30_000);
        await hook(f, 'skipWait');
        const hit = await f.waitForFunction((a) => {
          const w = (window as unknown as { __KK: { welt: { telegraph: string | null; rodState: string } } }).__KK.welt;
          return w.telegraph === a ? 'tele' : ['Caught', 'Escaped'].includes(w.rodState) ? 'end' : false;
        }, action, { timeout: 60_000, polling: 'raf' }).then((h) => h.jsonValue()).catch(() => 'timeout');
        if (hit === 'tele') {
          const shots: string[] = [];
          for (let i = 0; i < 3; i++) {
            const p = `${OUT}/k1-${proj}-${beh.toLowerCase()}-live${i}.png`;
            const tg = (await st(f)).telegraph;
            await page.screenshot({ path: p });
            shots.push(`${p} (telegraph vorher: ${tg})`);
          }
          r.live = shots;
        }
        await waitState(f, ['Caught', 'Escaped'], 90_000).catch(() => undefined);
        if ((await st(f)).catchCardOpen) await hook(f, 'closeCatchCard');
      }
      // b) angehalten (Hook freezeAtTelegraph), nach 350 ms Animation
      await hook(f, 'freezeAtTelegraph', action);
      for (let attempt = 0; attempt < 4 && !r.frozen; attempt++) {
        await waitState(f, ['Sinking', 'Waiting'], 30_000);
        await hook(f, 'skipWait');
        await f.waitForFunction(() => {
          const w = (window as unknown as { __KK: { welt: { frozen: boolean; rodState: string } } }).__KK.welt;
          return w.frozen || ['Caught', 'Escaped'].includes(w.rodState);
        }, null, { timeout: 60_000 });
        if ((await st(f)).frozen) {
          await sleep(page, 350);
          const p = `${OUT}/k1-${proj}-${beh.toLowerCase()}-frozen.png`;
          await page.screenshot({ path: p });
          r.frozen = p;
          await hook(f, 'freezeAtTelegraph', null);
        }
        await hook(f, 'resume');
        await waitState(f, ['Caught', 'Escaped'], 90_000).catch(() => undefined);
        if ((await st(f)).catchCardOpen) await hook(f, 'closeCatchCard');
      }
      await hook(f, 'freezeAtTelegraph', null);
      res[beh] = r;
      writeFileSync(`${OUT}/k1-${proj}.json`, JSON.stringify(res, null, 1));
    }
    expect(relevant(errors)).toEqual([]);
  });
}

// ------------------------------------------------------------------ 2. M-2: Gegenprobe im Browser (Tastatur)

interface Ctl { primary(d: boolean): Promise<void>; steer(d: -1 | 0 | 1): Promise<void>; rodUp(): Promise<void>; tap(): Promise<void>; retrieve(): Promise<void>; release(): Promise<void> }
function keyboardCtl(page: Page): Ctl {
  const held = new Set<string>();
  const set = async (k: string, on: boolean) => {
    if (on && !held.has(k)) { await page.keyboard.down(k); held.add(k); }
    if (!on && held.has(k)) { await page.keyboard.up(k); held.delete(k); }
  };
  return {
    primary: (d) => set('Space', d),
    steer: async (d) => { await set('KeyA', d === -1); await set('KeyD', d === 1); },
    rodUp: () => page.keyboard.press('KeyW'),
    tap: async () => { await set('Space', false); await page.keyboard.press('Space'); },
    retrieve: () => page.keyboard.press('KeyR'),
    release: async () => { for (const k of [...held]) await set(k, false); },
  };
}

async function castAndHook(page: Page, f: Frame, c: Ctl): Promise<boolean> {
  for (let attempt = 0; attempt < 5; attempt++) {
    await waitState(f, ['Idle'], 15_000);
    await c.primary(true);
    await waitState(f, ['Casting'], 5_000);
    await sleep(page, 400);
    await c.primary(false);
    await waitState(f, ['Sinking', 'Waiting']);
    await sleep(page, 700);
    if ((await st(f)).snag) { await c.retrieve(); continue; }
    await hook(f, 'skipWait');
    await waitState(f, ['Bite'], 20_000);
    await c.tap();
    await waitState(f, ['Reeling', 'Escaped'], 5_000);
    return (await st(f)).rodState === 'Reeling';
  }
  return false;
}

type Mode = 'gut' | 'naiv' | 'kurbeln';
/** gut: reagiert auf Vorwarnung/Aktion (wie 1. Abnahme); naiv: Spannung mittig, nie lenken/hochreißen; kurbeln: immer. */
async function playDrill(f: Frame, c: Ctl, mode: Mode): Promise<{ outcome: string; s: number; actions: string[]; maxT: number }> {
  const t0 = Date.now();
  let idx = 0; let tele: string | null = null; let action: string | null = null; let snag = false; let lastTap = 0;
  let lastDir = 'left'; let maxT = 0; const actions: string[] = [];
  for (;;) {
    const w = await st(f);
    if (w.rodState !== 'Reeling') break;
    if (Date.now() - t0 > 120_000) break;
    maxT = Math.max(maxT, w.tension);
    const log = w.drillLog;
    if (log.length < idx) idx = 0;
    for (const e of log.slice(idx)) {
      if (e.startsWith('telegraph:')) { tele = e.slice(10); if (tele === 'dive' && mode === 'gut') await c.rodUp(); }
      else if (e.startsWith('action:')) { action = e.slice(7); tele = null; actions.push(action); if (action === 'dive' && mode === 'gut') await c.rodUp(); }
      else if (e === 'actionEnd') action = null;
      else if (e === 'snag') { snag = true; lastTap = 0; }
      else if (e === 'snagFreed') snag = false;
    }
    idx = log.length;
    if (mode === 'kurbeln') { await c.primary(true); continue; }
    const z = w.zone ?? { lo: 0.4, hi: 0.6 };
    const mid = (z.lo + z.hi) / 2;
    let target = mid;
    if (mode === 'gut') {
      const now = new Set([`t:${tele}`, `a:${action}`]);
      if (now.has('t:jump') || now.has('a:jump')) target = 0.15;
      if (now.has('t:flee') || now.has('a:fake') || now.has('a:flee')) target = z.lo * 0.7;
      if (now.has('t:inflate') || now.has('a:inflate')) target = z.lo;
      if (now.has('a:sprint') || now.has('a:dive')) target = (z.lo + mid) / 2;
      if (w.behavior === 'Hitzkopf') target = (z.lo + mid) / 2;
      const dir = w.pullDir ?? lastDir;
      lastDir = dir;
      let steer: -1 | 0 | 1 = dir === 'left' ? 1 : dir === 'right' ? -1 : 0;
      if (now.has('a:shock')) steer = (-steer) as -1 | 0 | 1;
      await c.steer(steer);
    }
    if (snag) {
      await c.primary(false);
      if (Date.now() - lastTap >= 500) { await c.tap(); lastTap = Date.now(); }
    } else await c.primary(w.tension < target);
  }
  await c.release();
  const end = await st(f);
  return { outcome: end.rodState === 'Caught' ? 'caught' : `escaped:${end.lastEscape}`, s: Math.round((Date.now() - t0) / 100) / 10, actions, maxT: Math.round(maxT * 100) / 100 };
}

const ACTIVE: [string, string, string | null][] = [
  ['Zappler', 'F002', null], ['Sprinter', 'F014', null], ['Taucher', 'F010', null], ['Springer', 'F012', null],
  ['Zickzack', 'F008', null], ['Trickser', 'F004', 'Trickser'], ['Versteckspieler', 'F004', 'Versteckspieler'],
  ['Aufblaeher', 'F004', 'Aufblaeher'], ['Stromer', 'F004', 'Stromer'], ['Blinker', 'F004', 'Blinker'], ['Hitzkopf', 'F004', 'Hitzkopf'],
];

test('M-2 Gegenprobe im Browser: je aktive Verhaltensart 3× naiv, 3× gut, 1× immer kurbeln', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'nur Desktop');
  test.setTimeout(3_000_000);
  const errors = watchConsole(page);
  const f = await openFrame(page, null);
  await fresh(f);
  const c = keyboardCtl(page);
  const out: Record<string, Record<Mode, unknown[]>> = {};
  for (const [beh, fish, force] of ACTIVE) {
    await hook(f, 'forceFish', fish);
    await hook(f, 'forceBehavior', force);
    out[beh] = { naiv: [], gut: [], kurbeln: [] };
    for (const [mode, n] of [['naiv', 3], ['gut', 3], ['kurbeln', 1]] as [Mode, number][]) {
      for (let i = 0; i < n; i++) {
        if (!(await castAndHook(page, f, c))) { out[beh][mode].push({ outcome: 'nicht gehakt' }); await sleep(page, 2600); continue; }
        out[beh][mode].push(await playDrill(f, c, mode));
        if ((await st(f)).catchCardOpen) await hook(f, 'closeCatchCard');
        else await sleep(page, 2600);
        await waitState(f, ['Idle'], 10_000).catch(() => undefined);
      }
    }
    writeFileSync(`${OUT}/m2-gegenprobe-browser.json`, JSON.stringify(out, null, 1));
  }
  expect(relevant(errors)).toEqual([]);
});

// ------------------------------------------------------------------ 3. M-3: HUD-Größe in der Vorschau + Raster mit HUD

for (const proj of ['desktop', 'iphone', 'android-quer']) {
  test(`M-3 HUD-Größe im iframe (${proj})`, async ({ page }, info) => {
    test.skip(info.project.name !== proj, proj);
    test.setTimeout(240_000);
    const errors = watchConsole(page);
    const f = await openFrame(page, null);
    await fresh(f);
    const geo = await f.evaluate(() => {
      const k = (window as unknown as { __KK: { layout: { deviceZoom: number; gameWidth: number; gameHeight: number; orientation: string }; welt: { hudZoom: number } } }).__KK;
      const cv = document.querySelector('#game canvas') as HTMLCanvasElement;
      const r = cv.getBoundingClientRect();
      return { dpr: window.devicePixelRatio, inner: [innerWidth, innerHeight], canvasCss: [Math.round(r.width), Math.round(r.height)], deviceZoom: k.layout.deviceZoom, hudZoom: k.welt.hudZoom, orientation: k.layout.orientation };
    });
    const cssPerWorldPx = geo.deviceZoom / geo.dpr;
    const cssPerHudPx = geo.hudZoom / geo.dpr;
    const out: Record<string, unknown> = { ...geo, cssPerWorldPx, cssPerHudPx, hudFont10pxInCss: Math.round(10 * cssPerHudPx * 10) / 10 };
    await page.screenshot({ path: `${OUT}/m3-${proj}-1-bereit.png` });
    await hook(f, 'forceFish', 'F004');
    // Wurfkraft-Balken: Leertaste (Desktop) bzw. echter Touch auf den Hauptknopf halten
    const cdp = proj === 'desktop' ? null : await page.context().newCDPSession(page);
    if (cdp) {
      const b = await f.locator('.touch__cast').boundingBox();
      if (!b) throw new Error('kein Hauptknopf');
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ id: 1, x: b.x + b.width / 2, y: b.y + b.height / 2 }] });
    } else await page.keyboard.down('Space');
    await waitState(f, ['Casting'], 5_000).catch(() => undefined);
    await sleep(page, 350);
    await page.screenshot({ path: `${OUT}/m3-${proj}-2-kraft.png` });
    if (cdp) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); else await page.keyboard.up('Space');
    await waitState(f, ['Sinking', 'Waiting'], 10_000).catch(() => undefined);
    await sleep(page, 1200);
    await page.screenshot({ path: `${OUT}/m3-${proj}-3-warten.png` });
    await hook(f, 'autopilot', true);
    await waitState(f, ['Reeling'], 60_000);
    await sleep(page, 1500);
    await page.screenshot({ path: `${OUT}/m3-${proj}-4-drill.png` });
    // Raster in der Drill-Szene MIT HUD (Overlay aus): Läufe müssen Vielfache des Weltzooms in Gerätepixeln sein
    await f.evaluate(() => { const o = document.getElementById('overlay'); if (o) o.style.display = 'none'; });
    await sleep(page, 100);
    // nur die Spielfläche (Layout-Offset, Gerätepixel) – der Rand außerhalb gehört nicht zum Spielraster
    const cv = await f.evaluate(() => {
      const r = (document.querySelector('#game canvas') as HTMLCanvasElement).getBoundingClientRect();
      const l = (window as unknown as { __KK: { layout: { offsetX: number; offsetY: number; gameWidth: number; gameHeight: number; deviceZoom: number } } }).__KK.layout;
      const d = window.devicePixelRatio;
      return { x: r.x + l.offsetX / d, y: r.y + l.offsetY / d, w: (l.gameWidth * l.deviceZoom) / d, h: (l.gameHeight * l.deviceZoom) / d };
    });
    const fe = await page.locator('#game').boundingBox();
    const png = (await page.screenshot({ scale: 'device' })).toString('base64');
    await f.evaluate(() => { const o = document.getElementById('overlay'); if (o) o.style.display = ''; });
    const an = await page.context().newPage();
    await an.setContent('<!doctype html><body></body>');
    const z = geo.deviceZoom;
    const dpr = geo.dpr;
    const box = { x: ((fe?.x ?? 0) + cv.x) * dpr, y: ((fe?.y ?? 0) + cv.y) * dpr, w: cv.w * dpr, h: cv.h * dpr };
    const raster = await an.evaluate(async ({ png, box, z }) => {
      const img = new Image(); img.src = `data:image/png;base64,${png}`; await img.decode();
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
      const ctx = c.getContext('2d', { willReadFrequently: true })!; ctx.drawImage(img, 0, 0);
      const { data, width } = ctx.getImageData(0, 0, c.width, c.height);
      const col = (x: number, y: number) => { const i = (y * width + x) * 4; return (data[i]! << 16) | (data[i + 1]! << 8) | data[i + 2]!; };
      const x0 = Math.ceil(box.x) + 1, x1 = Math.min(c.width, Math.floor(box.x + box.w)) - 1, y0 = Math.ceil(box.y) + 1, y1 = Math.min(c.height, Math.floor(box.y + box.h)) - 1;
      let runs = 0, bad = 0; const samples: string[] = [];
      for (const hor of [true, false]) {
        const lines = hor ? [y0, y1] : [x0, x1]; const span = hor ? [x0, x1] : [y0, y1];
        for (let l = lines[0]!; l < lines[1]!; l += 3) {
          let prev = -1, start = span[0]!, first = true;
          for (let t = span[0]!; t < span[1]!; t++) {
            const cc = hor ? col(t, l) : col(l, t);
            if (cc === prev) continue;
            if (prev !== -1) { if (!first) { runs++; const len = t - start; if (len % z !== 0) { bad++; if (samples.length < 5) samples.push(`${hor ? 'Z' : 'S'} ${l}: ${len}px @${start}`); } } first = false; }
            prev = cc; start = t;
          }
        }
      }
      return { runs, bad, samples };
    }, { png, box, z });
    await an.close();
    out.rasterDrillMitHud = raster;
    await hook(f, 'autopilot', false);
    writeFileSync(`${OUT}/m3-${proj}.json`, JSON.stringify(out, null, 1));
    console.info(proj, JSON.stringify(out));
    expect.soft(raster.bad).toBe(0);
    expect(relevant(errors)).toEqual([]);
  });
}

// ------------------------------------------------------------------ 4. Kleinkram + UI-Feinschliff

test('Kleinkram: Schillernd in Eimer/Lexikon, Nachtwasser, UI bedienbar (Desktop, Maus)', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', 'nur Desktop');
  test.setTimeout(400_000);
  const errors = watchConsole(page);
  const f = await openFrame(page, null);
  await fresh(f);
  const out: Record<string, unknown> = {};
  for (const [p, w] of [['Tag', 'Sonnig'], ['Nacht', 'Sonnig'], ['Nacht', 'Gewitter']] as const) {
    await hook(f, 'setPhase', p); await hook(f, 'setWeather', w); await sleep(page, 1500);
    await page.screenshot({ path: `${OUT}/klein-welt-${p}-${w}.png` });
  }
  await hook(f, 'setPhase', 'Tag'); await hook(f, 'setWeather', 'Sonnig');
  // Schillernd fangen
  await hook(f, 'forceFish', 'F001'); await hook(f, 'forceShiny', true);
  await hook(f, 'autopilot', true);
  await waitState(f, ['Caught'], 90_000);
  await hook(f, 'autopilot', false);
  await sleep(page, 900);
  await page.screenshot({ path: `${OUT}/ui-fangkarte-schillernd.png` });
  await f.locator('.cc__bucket').click();
  await waitState(f, ['Idle'], 10_000);
  await hook(f, 'forceShiny', false);
  await hook(f, 'forceFish', 'F004');
  await hook(f, 'autopilot', true);
  await waitState(f, ['Caught'], 90_000);
  await hook(f, 'autopilot', false);
  await sleep(page, 900);
  await page.screenshot({ path: `${OUT}/ui-fangkarte.png` });
  await f.locator('.cc__bucket').click();
  await waitState(f, ['Idle'], 10_000);
  const btns = f.locator('.hud__btn');
  // Eimer
  await btns.nth(1).click();
  await f.locator('.bk__list, .bk__empty').first().waitFor();
  out.bucketRows = await f.locator('.bk__row').count();
  await sleep(page, 400);
  await page.screenshot({ path: `${OUT}/ui-eimer-schillernd.png` });
  await f.locator('.ui-dialog__close:visible').first().click();
  await sleep(page, 400);
  out.bucketClosedByButton = !(await f.locator('.bk__list').isVisible().catch(() => false));
  // Lexikon
  await btns.nth(0).click();
  await f.locator('.lx__grid').waitFor();
  await sleep(page, 300);
  await page.screenshot({ path: `${OUT}/ui-lexikon.png` });
  await f.locator('.lx__cell[data-id="F001"]').click();
  await sleep(page, 400);
  await page.screenshot({ path: `${OUT}/ui-lexikon-schillernd.png` });
  out.f001Stars = await f.locator('.lx__d-stars-text').textContent().catch(() => null);
  await page.keyboard.press('Escape');
  await sleep(page, 400);
  out.lexClosedByEsc = !(await f.locator('.lx__grid').isVisible().catch(() => false));
  // Einstellungen (Debug-Menü)
  await btns.nth(2).click();
  await sleep(page, 400);
  out.settingsOpen = await f.locator('.dbg').isVisible().catch(() => false);
  await page.screenshot({ path: `${OUT}/ui-einstellungen.png` });
  await f.locator('#dbg-time').selectOption({ index: 3 }).catch((e) => { out.settingsErr = String(e); });
  await f.locator('.ui-dialog__close:visible').first().click().catch(() => page.keyboard.press('Escape'));
  await sleep(page, 400);
  out.settingsClosed = !(await f.locator('.dbg').isVisible().catch(() => false));
  writeFileSync(`${OUT}/klein-ui-desktop.json`, JSON.stringify(out, null, 1));
  console.info(JSON.stringify(out));
  expect(relevant(errors)).toEqual([]);
});

test('UI per Touch im iframe (iPhone): Fang-Karte, Eimer, Lexikon, Einstellungen; Taucher im Uferhang', async ({ page }, info) => {
  test.skip(info.project.name !== 'iphone', 'nur iPhone');
  test.setTimeout(400_000);
  const errors = watchConsole(page);
  const cdp = await page.context().newCDPSession(page);
  const f = await openFrame(page, cdp);
  await fresh(f);
  const out: Record<string, unknown> = {};
  const tapEl = async (sel: string, nth = 0) => {
    const b = await f.locator(sel).nth(nth).boundingBox();
    if (!b) throw new Error(`${sel} ohne Fläche`);
    await tapAt(cdp, b.x + b.width / 2, b.y + b.height / 2);
  };
  // Taucher hochkant: Tauchgang-Bild (gehakter Fisch darf nicht im Uferhang stecken)
  await hook(f, 'forceFish', 'F010');
  await hook(f, 'autopilot', true);
  for (let i = 0; i < 3; i++) {
    await waitState(f, ['Reeling'], 60_000);
    const hit = await f.waitForFunction(() => {
      const w = (window as unknown as { __KK: { welt: { drillLog: string[]; rodState: string } } }).__KK.welt;
      return w.drillLog.includes('action:dive') ? 'dive' : w.rodState !== 'Reeling' ? 'end' : false;
    }, null, { timeout: 60_000, polling: 'raf' }).then((h) => h.jsonValue()).catch(() => 'timeout');
    if (hit === 'dive') { await sleep(page, 700); await page.screenshot({ path: `${OUT}/klein-iphone-taucher-tauchgang-${i}.png` }); }
    await waitState(f, ['Caught', 'Escaped'], 90_000).catch(() => undefined);
    if ((await st(f)).catchCardOpen) break;
    await waitState(f, ['Idle', 'Sinking', 'Waiting'], 10_000).catch(() => undefined);
  }
  await hook(f, 'autopilot', false);
  await waitState(f, ['Caught'], 60_000).catch(() => undefined);
  await sleep(page, 900);
  await page.screenshot({ path: `${OUT}/ui-iphone-fangkarte.png` });
  if (await f.locator('.cc__bucket').isVisible().catch(() => false)) await tapEl('.cc__bucket');
  await waitState(f, ['Idle'], 10_000).catch(() => undefined);
  out.cardClosedByTouch = !(await st(f)).catchCardOpen;
  await tapEl('.hud__btn', 1);
  await sleep(page, 500);
  out.bucketOpen = await f.locator('.bk__list, .bk__empty').first().isVisible().catch(() => false);
  await page.screenshot({ path: `${OUT}/ui-iphone-eimer.png` });
  await tapEl('.ui-dialog__close:visible').catch(() => undefined);
  await sleep(page, 500);
  await tapEl('.hud__btn', 0);
  await sleep(page, 500);
  out.lexOpen = await f.locator('.lx__grid').isVisible().catch(() => false);
  await page.screenshot({ path: `${OUT}/ui-iphone-lexikon.png` });
  await tapEl('.lx__cell[data-id="F010"]').catch(() => undefined);
  await sleep(page, 500);
  await page.screenshot({ path: `${OUT}/ui-iphone-lexikon-eintrag.png` });
  await tapEl('.ui-dialog__close:visible').catch(() => undefined);
  await sleep(page, 500);
  await tapEl('.hud__btn', 2);
  await sleep(page, 500);
  out.settingsOpen = await f.locator('.dbg').isVisible().catch(() => false);
  await page.screenshot({ path: `${OUT}/ui-iphone-einstellungen.png` });
  await tapEl('.ui-dialog__close:visible').catch(() => undefined);
  await sleep(page, 500);
  out.settingsClosed = !(await f.locator('.dbg').isVisible().catch(() => false));
  // danach noch ein Wurf per Touch: Spiel reagiert weiter
  await tapEl('.touch__cast');
  await sleep(page, 300);
  out.afterUiState = (await st(f)).rodState;
  writeFileSync(`${OUT}/klein-ui-iphone.json`, JSON.stringify(out, null, 1));
  console.info(JSON.stringify(out));
  expect(relevant(errors)).toEqual([]);
});
