import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'tests/e2e',
  outputDir: 'test-results',
  timeout: 30_000,
  expect: { timeout: 5000 },
  reporter: 'list',
  use: { channel: 'msedge', headless: true, viewport: { width: 1366, height: 768 } },
})
