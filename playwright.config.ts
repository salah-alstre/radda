import { defineConfig, devices } from '@playwright/test';
import { resolve } from 'node:path';

// Tests run against the production build (vite preview), including the worker and WASM paths.
const chromiumArgs = [
  '--use-fake-device-for-media-stream',
  '--use-fake-ui-for-media-stream',
  `--use-file-for-fake-audio-capture=${resolve('fixtures/voice.wav')}`,
  '--autoplay-policy=no-user-gesture-required',
];

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 180_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4173',
    acceptDownloads: true,
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      // No community backend configured: the site and studio must work fully without it.
      command: 'npx vite preview --port 4173 --strictPort --bypass-lock',
      url: 'http://localhost:4173',
      reuseExistingServer: true,
      timeout: 60_000,
    },
    {
      // A real local Postgres (PGlite, in memory) and file storage for the community specs.
      // Test data only: it disappears when the server stops.
      command: 'npx vite preview --port 4175 --strictPort --bypass-lock',
      url: 'http://localhost:4175',
      reuseExistingServer: false,
      timeout: 90_000,
      env: { RADDA_LOCAL_DB: 'memory', RADDA_DEV_TOOLS: '1', RADDA_LOCAL_DB_PORT: '54335' },
    },
  ],
  projects: [
    {
      name: 'chromium-desktop',
      testIgnore: /community\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 860 }, launchOptions: { args: chromiumArgs }, permissions: ['microphone'] },
    },
    {
      name: 'chromium-phone',
      testMatch: /(smoke|layers|ui|audit|site|pwa)\.spec\.ts/,
      use: { ...devices['Pixel 7'], launchOptions: { args: chromiumArgs } },
    },
    {
      name: 'webkit-iphone',
      testMatch: /(smoke|audit|site)\.spec\.ts/,
      use: { ...devices['iPhone 13'] },
    },
    {
      name: 'webkit-desktop',
      testMatch: /(smoke|audio|layers|ui|visual|typography|studio|library|formats|audit|site)\.spec\.ts/,
      use: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 800 } },
    },
    {
      name: 'community-desktop',
      testMatch: /community\.spec\.ts/,
      grepInvert: /@mobile/,
      use: { ...devices['Desktop Chrome'], baseURL: 'http://localhost:4175', viewport: { width: 1366, height: 860 }, launchOptions: { args: chromiumArgs } },
    },
    {
      name: 'community-phone',
      testMatch: /community\.spec\.ts/,
      grep: /@mobile/,
      use: { ...devices['Pixel 7'], baseURL: 'http://localhost:4175', launchOptions: { args: chromiumArgs } },
    },
    {
      name: 'community-iphone',
      testMatch: /community\.spec\.ts/,
      grep: /@mobile/,
      use: { ...devices['iPhone 13'], baseURL: 'http://localhost:4175' },
    },
  ],
});
