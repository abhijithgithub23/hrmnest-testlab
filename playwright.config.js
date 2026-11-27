// ------------------------------------------------------------------
// Playwright settings for HRMNest.
// Runs in a VISIBLE Chromium window (headed) so the tester can watch.
// ------------------------------------------------------------------
const { defineConfig } = require('@playwright/test');
const { env, envKey } = require('./config/environments');

// Every run gets its own report folder: reports/<env>_<date-time>/
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const runDir = process.env.RUN_DIR || `reports/${envKey}_${stamp}`;
process.env.RUN_DIR = runDir; // shared with the summary reporter

module.exports = defineConfig({
  testDir: './tests',
  outputDir: `${runDir}/artifacts`,      // screenshots, videos, traces
  timeout: 90_000,                        // one test may take up to 90 s
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,                             // one test at a time, in file order
  retries: 0,                             // failures are investigated, never hidden by a retry

  // Production safety: only tests tagged @prod-safe (read-only) can ever run there.
  grep: env.isProduction ? /@prod-safe/ : undefined,

  reporter: [
    ['list'],
    ['html', { outputFolder: `${runDir}/html`, open: 'never' }],
    ['json', { outputFile: `${runDir}/results.json` }],
    ['./reporters/summary-reporter.js'],
  ],

  use: {
    baseURL: env.baseUrl,
    browserName: 'chromium',
    headless: false,                      // VISIBLE browser (tester requirement)
    viewport: { width: 1440, height: 850 },
    launchOptions: {
      slowMo: Number(process.env.SLOWMO ?? 400), // ms pause between actions, so steps can be followed
      args: ['--window-size=1460,950'],
    },
    actionTimeout: 20_000,
    navigationTimeout: 45_000,
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    trace: 'retain-on-failure',
  },
});
