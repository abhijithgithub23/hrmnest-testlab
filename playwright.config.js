// ------------------------------------------------------------------
// Playwright settings for HRMNest.
// Runs in a VISIBLE Chromium window (headed) so the tester can watch.
// Smoke tests pause between steps (SLOWMO, default 400 ms) so they can be followed;
// Sanity, Regression and E2E run without pauses, because they are long
// (tester's decision, 27-Nov-2026). Still visible, still one test at a time.
// ------------------------------------------------------------------
const { defineConfig } = require('@playwright/test');
const { env, envKey } = require('./config/environments');

// Every run gets its own report folder: reports/<env>_<date-time>/
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const runDir = process.env.RUN_DIR || `reports/${envKey}_${stamp}`;
process.env.RUN_DIR = runDir; // shared with the summary reporter

// Production safety: only tests tagged @prod-safe (read-only) can ever run there.
// (Each part below has its own filter, so the rule is written into both.)
const smokeTests = env.isProduction ? /^(?=.*@smoke)(?=.*@prod-safe)/ : /@smoke/;
const otherTests = env.isProduction ? /@prod-safe/ : /.*/;

const windowSize = ['--window-size=1460,950'];
const smokePause = Number(process.env.SLOWMO ?? 400);   // ms between actions in Smoke tests

module.exports = defineConfig({
  testDir: './tests',
  outputDir: `${runDir}/artifacts`,      // screenshots, videos, traces
  timeout: 90_000,                        // one test may take up to 90 s
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,                             // one test at a time, in file order
  retries: 0,                             // failures are investigated, never hidden by a retry

  reporter: [
    ['list'],
    ['html', { outputFolder: `${runDir}/html`, open: 'never' }],
    ['json', { outputFile: `${runDir}/results.json` }],
    ['./reporters/summary-reporter.js'],
  ],

  use: {
    baseURL: env.appUrl,                  // e.g. https://us13.hrmnest.com/app/
    browserName: 'chromium',
    headless: false,                      // VISIBLE browser (tester requirement)
    viewport: { width: 1440, height: 850 },
    actionTimeout: 20_000,
    navigationTimeout: 45_000,
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    trace: 'retain-on-failure',
  },

  // Two parts of every run: Smoke tests with pauses, everything else without.
  // A test belongs to exactly one part (by its @smoke tag), so nothing runs twice.
  projects: [
    { name: 'smoke', grep: smokeTests, use: { launchOptions: { slowMo: smokePause, args: windowSize } } },
    { name: 'other', grep: otherTests, grepInvert: /@smoke/, use: { launchOptions: { slowMo: 0, args: windowSize } } },
  ],
});
