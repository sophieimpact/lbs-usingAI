// @ts-check
const { defineConfig } = require('@playwright/test');
const fs = require('fs');

// Managed sandboxes pre-install Chromium here; CI installs via `npx playwright install chromium`.
const PREINSTALLED_CHROMIUM = '/opt/pw-browsers/chromium';

module.exports = defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://127.0.0.1:8347',
    launchOptions: fs.existsSync(PREINSTALLED_CHROMIUM)
      ? { executablePath: PREINSTALLED_CHROMIUM }
      : {},
  },
  webServer: {
    command: 'python3 -m http.server 8347 --bind 127.0.0.1',
    url: 'http://127.0.0.1:8347/index.html',
    reuseExistingServer: !process.env.CI,
  },
});
