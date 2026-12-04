import { defineConfig, devices } from '@playwright/test';

// Ports per Umgebung einstellbar (PW_PORT, PW_HARNESS_PORT), damit parallel arbeitende Agenten sich nicht gegenseitig
// den gemeinsam genutzten Vorschau-Server beenden. Standard: 4173 (Spiel) und 4174 (iframe-Harness).
const PORT = Number(process.env.PW_PORT ?? 4173);
const HPORT = Number(process.env.PW_HARNESS_PORT ?? 4174);
process.env.PW_PORT = String(PORT);
process.env.PW_HARNESS_PORT = String(HPORT);

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  reporter: [['list']],
  use: {
    baseURL: process.env.PW_STATIC ? `http://127.0.0.1:${PORT}` : `http://localhost:${PORT}`,
    trace: 'off',
  },
  webServer: [
    {
      // PW_STATIC=1: dist/ statisch ausliefern (Vite 8 erlaubt nur einen `vite preview` je Projekt; parallele Agenten)
      command: process.env.PW_STATIC ? `python3 -m http.server ${PORT} --bind 127.0.0.1 --directory dist` : `npx vite preview --port ${PORT} --strictPort`,
      url: process.env.PW_STATIC ? `http://127.0.0.1:${PORT}` : `http://localhost:${PORT}`,
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      // zweiter Origin für tests/e2e/iframe.spec.ts (Spiel im sandboxed iframe wie in der Artifact-Vorschau)
      command: `python3 -m http.server ${HPORT} --bind 127.0.0.1 --directory tests/e2e/harness`,
      url: `http://127.0.0.1:${HPORT}/iframe-harness.html`,
      reuseExistingServer: true,
      timeout: 30_000,
    },
  ],
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 720 } } },
    { name: 'iphone', use: { ...devices['iPhone 13'], browserName: 'chromium' } },
    { name: 'android', use: { ...devices['Pixel 7'] } },
    { name: 'iphone-quer', use: { ...devices['iPhone 13 landscape'], browserName: 'chromium' } },
    { name: 'android-quer', use: { ...devices['Pixel 7 landscape'] } },
  ],
});
