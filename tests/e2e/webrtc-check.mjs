// Starts vite, opens host + 2 players in separate browser contexts, checks the links become p2p
// and a debug-tap round runs. Usage: node tests/e2e/webrtc-check.mjs
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright'); // preinstalled globally
import { spawn } from 'node:child_process';
const port = 5181;
const vite = spawn('node_modules/.bin/vite', [ '--port', String(port), '--strictPort', '--bypass-lock'], { stdio: 'pipe' });
await new Promise((r) => { vite.stdout.on('data', (d) => String(d).includes('Local') && r()); vite.stderr.on('data', (d) => process.stderr.write(d)); });
console.log('vite up');
const url = `http://localhost:${port}/tests/e2e/net-harness.html`;
const browser = await chromium.launch();
const pages = [];
for (let i = 0; i < 3; i++) { const ctx = await browser.newContext(); const p = await ctx.newPage(); p.on('pageerror', (e) => console.log('pageerror', i, e.message)); await p.goto(url); await p.waitForFunction(() => window.h); pages.push(p); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  const code = await pages[0].evaluate(() => h.create('Host'));
  console.log('room', code);
  await pages[1].evaluate((c) => h.join(c, 'Anna'), code);
  await pages[2].evaluate((c) => h.join(c, 'Ben'), code);
  await sleep(8000);
  for (const p of pages) console.log(JSON.stringify(await p.evaluate(() => h.info())));
  for (const p of pages) await p.evaluate(() => h.ready());
  await pages[0].evaluate(() => h.host({ a: 'debugStartGame', gameId: 'debug-tap' }));
  for (let t = 0; t < 40; t++) { await pages[1].evaluate(() => h.input({ tap: 1 })); await pages[2].evaluate(() => h.input({ tap: 1 })); await sleep(100); }
  await sleep(12000);
  for (const p of pages) console.log(JSON.stringify(await p.evaluate(() => h.info())));
} finally { for (const p of pages) await p.evaluate(() => h.leave()).catch(() => {}); await browser.close(); vite.kill(); }
