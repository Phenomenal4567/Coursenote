import fs from 'fs'
import { defineConfig } from '@playwright/test'

const localChromeFallback = 'C:/Users/Phenomenal/AppData/Local/ms-playwright/chromium-1223/chrome-win64/chrome.exe'
const executablePath =
  process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ||
  (fs.existsSync(localChromeFallback) ? localChromeFallback : undefined)

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3000',
    trace: 'off',
    launchOptions: executablePath ? { executablePath } : undefined,
  },
})
