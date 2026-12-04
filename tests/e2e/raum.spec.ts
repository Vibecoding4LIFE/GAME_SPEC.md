// Phase-2-Abnahme (H, B4-Frühtests): 4 Spieler spielen eine Runde Wettangeln über einen echten Transport.
// Offline: 4 Tabs im selben Browser-Kontext (BroadcastChannel). Bots spielen (`?bot=1`), die Bedienung des
// Warteraums (Erstellen, Beitreten per Link, Bereit) läuft über die echte Oberfläche.
// `?testdauer=90` verkürzt die Runde; die echte 5-Minuten-Runde läuft mit CTD_E2E_LANG=1.
// Supabase: läuft nur mit CTD_E2E_SUPABASE=1 (anonyme Anmeldung muss im Projekt eingeschaltet sein).
import { mkdirSync } from 'node:fs';
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { watchConsole } from './helpers';

interface NetState {
  code: string; phase: string; round: number; synced: boolean; isHost: boolean; userId: string; aborted: string | null; myCatches: number; feed: number; channel: string;
  scores: Record<string, number | null>;
  results: { id: string; place: number; points: number; coins: number }[] | null;
  budget: { history: { round: number; roomSends: number; sent: number; received: number }[]; summary: string };
}
type Win = { __KK?: { scene?: string; net?: NetState } };

const net = (p: Page) => p.evaluate(() => (window as unknown as Win).__KK?.net ?? null);
const scene = (p: Page) => p.evaluate(() => (window as unknown as Win).__KK?.scene ?? '');

async function waitNet(p: Page, fn: string, timeout: number): Promise<void> {
  await p.waitForFunction(`(() => { const n = window.__KK && window.__KK.net; return !!n && (${fn}); })()`, null, { timeout, polling: 250 });
}

async function startPage(ctx: BrowserContext, url: string): Promise<{ page: Page; errors: string[] }> {
  const page = await ctx.newPage();
  const errors = watchConsole(page);
  await page.goto(url);
  await page.locator('.ld__prompt').click({ timeout: 30_000 });
  return { page, errors };
}

/** „Raum erstellen“ – das Startmenü nimmt Klicks erst 500 ms nach dem Öffnen an (Schutz vor Geister-Klicks). */
async function create(page: Page): Promise<void> {
  await page.locator('.net-create').waitFor({ state: 'visible' });
  await page.waitForTimeout(700);
  await page.locator('.net-create').click();
}

async function room(browser: Browser, backend: 'lokal' | 'supabase', players: number, dauer: number | null) {
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 640 } });
  const extra = `netz=${backend}&bot=1${dauer ? `&testdauer=${dauer}` : ''}`;
  const host = await startPage(ctx, `/?${extra}&name=Gastgeber`);
  await create(host.page);
  await waitNet(host.page, 'n.synced && n.code.length === 6', 30_000);
  const code = (await net(host.page))?.code as string;
  const all = [host];
  for (let i = 2; i <= players; i++) {
    const p = await startPage(ctx, `/?raum=${code}&${extra}&name=Spieler${i}`);
    await waitNet(p.page, 'n.synced', 30_000);
    all.push(p);
  }
  // Warteraum: alle sehen alle; „Bereit (x/4)“ über den Knopf
  for (const p of all) await expect(p.page.locator('.net-player')).toHaveCount(players, { timeout: 15_000 });
  for (const p of all) await p.page.locator('.net-ready').click();
  return { ctx, code, all };
}

const sameScores = async (pages: Page[]) => {
  const s = await Promise.all(pages.map(async (p) => JSON.stringify((await net(p))?.results)));
  return { s, ok: s.every((x) => x === s[0] && x !== 'null') };
};

test.describe('Raum (Phase 2)', () => {
  test.skip(({ isMobile }) => isMobile, 'Mehrspieler-Abnahme nur in den Desktop-Profilen');

  test('4 Tabs offline: komplette Runde, Neuladen mitten in der Runde, Punkte überall gleich, Nachrichten gemessen', async ({ browser }) => {
    test.setTimeout(300_000);
    const { ctx, all } = await room(browser, 'lokal', 4, 90);
    const pages = all.map((p) => p.page);
    for (const p of pages) await waitNet(p, "n.phase === 'Fishing'", 20_000);
    // Neuladen eines Clients nach 25 s Angelzeit
    await pages[2]!.waitForTimeout(25_000);
    const before = await net(pages[2]!);
    await pages[2]!.reload();
    await pages[2]!.locator('.ld__prompt').click({ timeout: 30_000 });
    await waitNet(pages[2]!, 'n.synced && (n.phase === "Fishing" || n.phase === "Finale")', 30_000);
    const after = await net(pages[2]!);
    expect(after?.userId).toBe(before?.userId);
    expect(after?.feed).toBeGreaterThanOrEqual(before?.feed ?? 0);
    // Ende abwarten
    for (const p of pages) await waitNet(p, "n.phase === 'Results' && n.results !== null", 150_000);
    await expect(pages[0]!.locator('.net-result')).toHaveCount(4);
    const sc = await sameScores(pages);
    expect(sc.ok, sc.s.join('\n')).toBe(true);
    const res = (await net(pages[0]!))?.results ?? [];
    expect(res.reduce((s, r) => s + r.points, 0)).toBeGreaterThan(0);
    const reloadedId = after?.userId;
    expect(res.some((r) => r.id === reloadedId)).toBe(true);
    // zurück in den Warteraum, dann Nachrichtenzahl der Runde lesen (Host sieht alle Sendungen)
    for (const p of pages) await waitNet(p, "n.phase === 'Lobby'", 30_000);
    const hb = (await net(pages[0]!))?.budget;
    const r1 = hb?.history.find((h) => h.round === 1);
    console.log(`NACHRICHTEN offline 4 Spieler × 90 s: ${JSON.stringify(r1)} – ${hb?.summary}`);
    expect(r1?.roomSends ?? 0).toBeGreaterThan(0);
    expect(r1?.roomSends ?? Infinity).toBeLessThan(15000);
    for (const p of all) expect(p.errors, p.errors.join('\n')).toEqual([]);
    await ctx.close();
  });

  test('Host schließt den Tab → alle landen mit Meldung im Startmenü', async ({ browser }) => {
    test.setTimeout(120_000);
    const { ctx, all } = await room(browser, 'lokal', 3, 90);
    const pages = all.map((p) => p.page);
    for (const p of pages) await waitNet(p, "n.phase === 'Fishing'", 20_000);
    await pages[0]!.close({ runBeforeUnload: true });
    for (const p of pages.slice(1)) {
      await p.waitForFunction(() => (window as unknown as Win).__KK?.scene === 'menu', null, { timeout: 15_000 });
      await expect(p.locator('.net-toast')).toBeVisible();
      expect((await net(p))?.aborted).toBe('hostBeendet');
      await expect(p.locator('.net-solo')).toBeVisible();
    }
    for (const p of all.slice(1)) expect(p.errors, p.errors.join('\n')).toEqual([]);
    await ctx.close();
  });

  test('Host-Tab angehalten (Hintergrund simuliert): alle bekommen nach der Wartezeit „Verbindung verloren“', async ({ browser }) => {
    test.setTimeout(120_000);
    const { ctx, all } = await room(browser, 'lokal', 2, 90);
    const [h, c] = all.map((p) => p.page) as [Page, Page];
    for (const p of [h, c]) await waitNet(p, "n.phase === 'Fishing'", 20_000);
    // Headless-Seiten sind immer „sichtbar“; Page.setWebLifecycleState('frozen') wirkt dort nicht. Ersatz: virtuelle
    // Zeit des Host-Tabs anhalten → seine Timer (Host-Takt, Presence-Herzschlag) stehen still wie in einem
    // eingefrorenen Hintergrund-Tab.
    // (Fortsetzen ist so nicht möglich: Policy 'advance' lässt die Uhr des Tabs vorspringen. Kurze Pausen prüft
    // der Vitest-Fall „Host stürzt ab“ über die Presence-Wartezeit.)
    const cdp = await ctx.newCDPSession(h);
    await cdp.send('Emulation.setVirtualTimePolicy', { policy: 'pause' });
    await c.waitForTimeout(2_000);
    expect(await scene(c)).toBe('raum');
    const t0 = Date.now();
    await c.waitForFunction(() => (window as unknown as Win).__KK?.scene === 'menu', null, { timeout: 30_000 });
    console.log(`HINTERGRUND: Client bricht ${((Date.now() - t0) / 1000).toFixed(1)} s nach dem Anhalten des Host-Tabs ab`);
    expect((await net(c))?.aborted).toBe('hostWeg');
    await ctx.close();
  });

  test('Handy + PC gemischt (Touch-Kontext, Handy hochkant + PC-Fenster): Runde, Bildschirmfotos', async ({ browser }) => {
    test.setTimeout(240_000);
    // BroadcastChannel verbindet nur Tabs eines Kontexts → ein Kontext mit Touch, unterschiedliche Fenstergrößen
    const ctx = await browser.newContext({ hasTouch: true, viewport: { width: 1280, height: 720 } });
    const extra = 'netz=lokal&bot=1&testdauer=90';
    const pc = await startPage(ctx, `/?${extra}&name=PC`);
    await create(pc.page);
    await waitNet(pc.page, 'n.synced', 30_000);
    const code = (await net(pc.page))?.code as string;
    const phone = await ctx.newPage();
    const phoneErr = watchConsole(phone);
    await phone.setViewportSize({ width: 390, height: 844 });
    await phone.goto(`/?raum=${code}&${extra}&name=Handy`);
    await phone.locator('.ld__prompt').click({ timeout: 30_000 });
    await waitNet(phone, 'n.synced', 30_000);
    await expect(phone.locator('.net-player')).toHaveCount(2);
    mkdirSync('docs/qa/phase-2', { recursive: true });
    await pc.page.screenshot({ path: 'docs/qa/phase-2/warteraum-pc.png' });
    await phone.screenshot({ path: 'docs/qa/phase-2/warteraum-handy.png' });
    for (const p of [pc.page, phone]) await p.locator('.net-ready').click();
    for (const p of [pc.page, phone]) await waitNet(p, "n.phase === 'Fishing'", 20_000);
    await phone.waitForTimeout(15_000);
    await pc.page.screenshot({ path: 'docs/qa/phase-2/spiel-pc.png' });
    await phone.screenshot({ path: 'docs/qa/phase-2/spiel-handy.png' });
    await waitNet(pc.page, "n.phase === 'Finale'", 120_000);
    await pc.page.screenshot({ path: 'docs/qa/phase-2/finale-pc.png' });
    for (const p of [pc.page, phone]) await waitNet(p, "n.phase === 'Results' && n.results !== null", 120_000);
    await pc.page.waitForTimeout(500);
    await pc.page.screenshot({ path: 'docs/qa/phase-2/ergebnis-pc.png' });
    await phone.screenshot({ path: 'docs/qa/phase-2/ergebnis-handy.png' });
    const sc = await sameScores([pc.page, phone]);
    expect(sc.ok, sc.s.join('\n')).toBe(true);
    expect(pc.errors, pc.errors.join('\n')).toEqual([]);
    expect(phoneErr, phoneErr.join('\n')).toEqual([]);
    await ctx.close();
  });

  test('echte 5-Minuten-Runde offline (CTD_E2E_LANG=1)', async ({ browser }) => {
    test.skip(process.env.CTD_E2E_LANG !== '1', 'nur auf Anfrage (dauert ~6 min)');
    test.setTimeout(600_000);
    const { ctx, all } = await room(browser, 'lokal', 4, null);
    const pages = all.map((p) => p.page);
    for (const p of pages) await waitNet(p, "n.phase === 'Results' && n.results !== null", 420_000);
    const sc = await sameScores(pages);
    expect(sc.ok, sc.s.join('\n')).toBe(true);
    for (const p of pages) await waitNet(p, "n.phase === 'Lobby'", 30_000);
    const r1 = (await net(pages[0]!))?.budget.history.find((x) => x.round === 1);
    console.log(`NACHRICHTEN offline 4 Spieler × 5 min: ${JSON.stringify(r1)} – ${(await net(pages[0]!))?.budget.summary}`);
    console.log(`ERGEBNIS: ${sc.s[0]}`);
    expect(r1?.roomSends ?? Infinity).toBeLessThan(15000);
    await ctx.close();
  });

  test('Supabase im Browser: Raum erstellen erreicht das echte Projekt (Anmeldung aus → klare Meldung, sonst Kanal steht)', async ({ page }) => {
    test.setTimeout(90_000);
    const errors = watchConsole(page);
    await page.goto('/?netz=supabase&name=Probe');
    await page.locator('.ld__prompt').click({ timeout: 30_000 });
    await create(page);
    const status = page.locator('.net-menu .net-status');
    await page.waitForFunction(() => {
      const n = (window as unknown as Win).__KK?.net;
      const s = document.querySelector('.net-menu .net-status');
      return (n?.synced ?? false) || (s?.classList.contains('is-error') ?? false);
    }, null, { timeout: 45_000 });
    const n = await net(page);
    const text = (await status.textContent().catch(() => '')) ?? '';
    console.log(`SUPABASE BROWSER: ${n?.synced ? `Kanal ${n.channel}, Raum ${n.code}` : `Meldung: ${text}`}`);
    if (!n?.synced) {
      // Erwartet, solange die anonyme Anmeldung im Dashboard aus ist – jede andere Meldung (Netz) ist ein Fehler
      expect(text).toMatch(/anonym|anonymous/i);
      expect(errors.filter((e) => !/422|anonymous|Failed to load resource/i.test(e))).toEqual([]);
    }
  });

  test('Supabase: 2 Kontexte, Runde über das echte Projekt (CTD_E2E_SUPABASE=1)', async ({ browser }) => {
    test.skip(process.env.CTD_E2E_SUPABASE !== '1', 'anonyme Anmeldung im Projekt ist ausgeschaltet');
    test.setTimeout(300_000);
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const a = await startPage(ctxA, '/?netz=supabase&bot=1&testdauer=90&name=A');
    await create(a.page);
    await waitNet(a.page, 'n.synced', 30_000);
    const code = (await net(a.page))?.code as string;
    const b = await startPage(ctxB, `/?raum=${code}&netz=supabase&bot=1&name=B`);
    await waitNet(b.page, 'n.synced', 30_000);
    for (const p of [a.page, b.page]) await p.locator('.net-ready').click();
    for (const p of [a.page, b.page]) await waitNet(p, "n.phase === 'Results' && n.results !== null", 200_000);
    const sc = await sameScores([a.page, b.page]);
    expect(sc.ok, sc.s.join('\n')).toBe(true);
    await ctxA.close();
    await ctxB.close();
  });
});
