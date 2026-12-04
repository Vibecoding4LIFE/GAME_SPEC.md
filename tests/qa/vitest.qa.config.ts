// QA (qa-pruefer): eigene Vitest-Konfiguration für Prüf-Simulationen, die nicht Teil von `npm test` sind.
// Aufruf: npx vitest run -c tests/qa/vitest.qa.config.ts
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    root: fileURLToPath(new URL('../..', import.meta.url)),
    include: ['tests/qa/**/*.qa.test.ts'],
    environment: 'node',
    testTimeout: 120_000,
  },
});
