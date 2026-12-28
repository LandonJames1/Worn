import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: 'tests',
  testMatch: '*.e2e.ts',
  timeout: 45_000,
  expect: { timeout: 15_000 },
  workers: 1,
  outputDir: 'test-results',
  use: { actionTimeout: 15_000, ...devices['iPhone 15'], baseURL: 'http://localhost:4173/Worn/test/' },
  webServer: { command: 'npx vite preview', url: 'http://localhost:4173/Worn/test/', reuseExistingServer: false },
});
