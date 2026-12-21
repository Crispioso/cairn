import { defineConfig, devices } from '@playwright/test';

// Needs the local backend: `npm run backend:start` (writes .env.test.local).
const PORT = 4173;

export default defineConfig({
  testDir: 'e2e',
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    // The proxy switch is shared by all tests, so the browsers run one after the other.
    { name: 'webkit', use: { ...devices['Desktop Safari'] }, dependencies: ['chromium'] },
  ],
  webServer: [
    {
      // Switchable proxy in front of PowerSync (setOffline doesn't cut its connection).
      command: 'node e2e/network-proxy.mjs',
      url: 'http://127.0.0.1:8091/health',
      reuseExistingServer: !process.env.CI,
    },
    {
      // Test build: points at the local stack and exposes window.__daybook. Served with a real
      // service worker (localhost counts as a secure context).
      command: `npm run build:test && npx vite preview --mode test --outDir dist-test --port ${PORT}`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
    },
  ],
});
