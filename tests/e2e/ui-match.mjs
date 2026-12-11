// Real end-to-end: 3 separate browsers play through the real UI over real Supabase (+WebRTC).
// Usage: node tests/e2e/ui-match.mjs   (screenshots -> test-results/)
import { createRequire } from 'node:module';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const port = 5185, out = 'test-results';
mkdirSync(out, { recursive: true });
const vite = spawn('node_modules/.bin/vite', ['--config', 'tests/e2e/vite.e2e.config.ts', '--port', String(port), '--strictPort', '--bypass-lock'], { stdio: 'pipe' });
vite.stderr.on('data', (d) => process.stderr.write(d));
for (let t = 0; t < 60; t++) { try { await fetch(`http://localhost:${port}/`); break; } catch { await new Promise((r) => setTimeout(r, 500)); } }
const base = `http://localhost:${port}/`;
const browser = await chromium.launch();
const errors = [];
async function page(name) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
  p.on('console', (m) => m.type() === 'error' && errors.push(`${name} console: ${m.text()}`));
  return p;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = (p, n) => p.screenshot({ path: `${out}/${n}.png` });
try {
  const host = await page('host');
  await host.goto(base + '?auto=create&debug=1');
  await host.waitForSelector('.code-big .code-ch', { timeout: 20000 });
  const code = (await host.locator('.code-big').innerText()).replace(/\s/g, '');
  console.log('room', code);
  const players = [];
  for (const name of ['Anna', 'Ben']) {
    const p = await page(name);
    await p.goto(base + '?debug=1&r=' + code);
    await p.getByPlaceholder('Name eingeben').fill(name, { timeout: 15000 });
    await p.getByRole('button', { name: 'Weiter' }).click();
    await p.waitForSelector('.code-big', { timeout: 20000 });
    players.push(p);
  }
  await sleep(4000);
  await shot(host, 'e2e-lobby-host');
  for (const p of players) await p.getByRole('button', { name: 'Ich bin bereit' }).click();
  await sleep(1500);
  // no real games yet -> play the hidden debug game
  await host.evaluate(() => window.__s.updateSettings({ gameIds: ['debug-tap'], rounds: 2, order: 'custom' }));
  await sleep(800);
  await host.getByRole('button', { name: /Los geht/ }).click();
  const deadline = Date.now() + 120000;
  let lastPhase = '', i = 0;
  while (Date.now() < deadline) {
    const ph = await host.evaluate(() => window.__s.state.phase);
    if (ph !== lastPhase) { console.log('phase', ph); lastPhase = ph; await sleep(700); /* let the screen wipe finish, else the shot shows its coloured bars */ await shot(players[0], `e2e-${String(++i).padStart(2, '0')}-${ph}`); }
    if (ph === 'playing') for (const p of players) await p.mouse.click(195, 500).catch(() => {});
    if (ph === 'final') break;
    await sleep(250);
  }
  await sleep(2500);
  await shot(players[0], 'e2e-final-anna');
  const seen = [];
for (const p of [host, ...players]) { const r = await p.evaluate(() => ({ me: window.__s.meAsPlayer()?.name, link: window.__s.link(), phase: window.__s.state.phase, totals: window.__s.state.totals })); seen.push(r); console.log(JSON.stringify({ ...r, totals: Object.values(r.totals) })); }
const same = seen.every((r) => r.phase === 'final' && JSON.stringify(r.totals) === JSON.stringify(seen[0].totals));
console.log(same ? 'final reached, totals identical on all 3 devices' : 'MISMATCH: not all devices in final with identical totals');
if (!same) process.exitCode = 1;
} finally {
  console.log('errors:', errors.length ? errors.join('\n') : 'none');
  await browser.close(); vite.kill();
}
