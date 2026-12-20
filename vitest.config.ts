import { defineConfig } from 'vitest/config';
import { readdirSync, readFileSync } from 'node:fs';

export default defineConfig({
  // Same embedded migrations as the hosted function (scripts/build-api.mjs).
  plugins: [
    {
      name: 'radda-migrations',
      resolveId: (id) => (id === 'virtual:radda-migrations' ? '\0radda-migrations' : null),
      load: (id) =>
        id === '\0radda-migrations'
          ? `export default ${JSON.stringify(readdirSync('server/migrations').filter((f) => f.endsWith('.sql')).sort().map((name) => ({ name, sql: readFileSync(`server/migrations/${name}`, 'utf8').replace(/\r\n/g, '\n') })))};`
          : null,
    },
  ],
  test: {
    include: ['tests/unit/**/*.test.ts', 'tests/community/**/*.test.ts'],
    environment: 'node',
    // The community tests start a real Postgres (PGlite) and run ffmpeg.
    testTimeout: 60_000,
    hookTimeout: 120_000,
  },
});
