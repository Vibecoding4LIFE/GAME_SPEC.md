// Bundles tests/e2e/net-smoke.mts for Node (vite SSR build, no extra tooling needed) and runs it.
import { build } from 'vite';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outDir = path.join(root, 'node_modules/.cache/net-smoke');
await build({
  root,
  configFile: false,
  logLevel: 'warn',
  build: { ssr: path.join(root, 'tests/e2e/net-smoke.mts'), outDir, emptyOutDir: true, target: 'node20', rollupOptions: { output: { entryFileNames: 'net-smoke.mjs' } } },
});
const r = spawnSync('node', [path.join(outDir, 'net-smoke.mjs')], { stdio: 'inherit' });
process.exit(r.status ?? 1);
