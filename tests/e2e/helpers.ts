// Gemeinsame Helfer für die Welt-E2E-Tests: Konsole beobachten, Ladebildschirm durchtippen, Einführung schließen.
import type { CDPSession, Frame, Page } from '@playwright/test';

/** iframe-Harness (fremder Origin) auf PW_HARNESS_PORT, lädt das Spiel von PW_PORT (siehe playwright.config.ts). */
// Spiel und Harness brauchen verschiedene Origins: Harness immer 127.0.0.1, Spiel localhost
export const HARNESS_URL = `http://127.0.0.1:${process.env.PW_HARNESS_PORT ?? 4174}/iframe-harness.html?src=${encodeURIComponent(`http://localhost:${process.env.PW_PORT ?? 4173}/`)}`;

export function watchConsole(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('pageerror', (e) => errors.push(e.message));
  return errors;
}

/** Echte Touch-Ereignisse über CDP (Seitenkoordinaten, auch für Elemente in iframes). */
export async function touch(cdp: CDPSession, type: 'touchStart' | 'touchEnd', x = 0, y = 0, id = 1): Promise<void> {
  await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y, id }] });
}

export async function tapAt(cdp: CDPSession, x: number, y: number): Promise<void> {
  await touch(cdp, 'touchStart', x, y);
  await touch(cdp, 'touchEnd');
}

/** Wartet auf den Ladebildschirm, startet per Klick bzw. Touch und schließt die Einführung. */
export async function startGame(frame: Frame, cdp: CDPSession | null = null): Promise<void> {
  const prompt = frame.locator('.ld__prompt');
  await prompt.waitFor({ state: 'visible', timeout: 30_000 });
  if (cdp) {
    const b = await prompt.boundingBox();
    if (!b) throw new Error('Start-Knopf ohne Fläche');
    await tapAt(cdp, b.x + b.width / 2, b.y + b.height / 2);
  } else await prompt.click();
  await pickSolo(frame, cdp);
  await frame.waitForFunction(() => (window as unknown as { __KK?: { welt?: unknown } }).__KK?.welt !== undefined, null, { timeout: 30_000 });
  await closeIntro(frame, cdp);
}

/** Startmenü (Phase 2, netcode-coder): „Allein angeln“ wählen, falls es erscheint. */
export async function pickSolo(frame: Frame, cdp: CDPSession | null = null): Promise<void> {
  const solo = frame.locator('.net-solo');
  const ready = () => frame.evaluate(() => (window as unknown as { __KK?: { welt?: unknown } }).__KK?.welt !== undefined);
  for (let i = 0; i < 100; i++) {
    if (await ready()) return;
    if (await solo.isVisible().catch(() => false)) {
      // Erst tippen, wenn der Knopf ruhig steht (Öffnungsanimation), und wiederholen, falls der Tipp danebenging
      const b1 = await solo.boundingBox();
      await frame.waitForTimeout(150);
      const b = await solo.boundingBox();
      if (!b || !b1 || b.x !== b1.x || b.y !== b1.y) continue;
      if (cdp) await tapAt(cdp, b.x + b.width / 2, b.y + b.height / 2);
      else await solo.click();
      await frame.waitForTimeout(500);
      continue;
    }
    await frame.waitForTimeout(150);
  }
}

export async function closeIntro(frame: Frame, cdp: CDPSession | null = null): Promise<void> {
  const go = frame.locator('.intro__go');
  if (await go.isVisible().catch(() => false)) {
    if (cdp) {
      const b = await go.boundingBox();
      if (b) await tapAt(cdp, b.x + b.width / 2, b.y + b.height / 2);
    } else await go.click();
    await go.waitFor({ state: 'hidden' });
  }
}
