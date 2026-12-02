// ------------------------------------------------------------------
// Playwright settings for HRMNest.
// Runs in a VISIBLE Chromium window (headed) so the tester can watch.
// ------------------------------------------------------------------
const { defineConfig } = require('@playwright/test');
const { env, envKey } = require('./config/environments');

// Every run gets its own report folder: reports/<env>_<date-time>/
// Test Lab names the folder of the runs it starts (RUN_DIR). A run started in VS Code or a terminal gets a
// new folder each time: VS Code keeps one Playwright process for many runs, and the RUN_DIR an earlier run
// set here must not be reused (30-Nov-2026: every VS Code run wrote into the same folder).
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const givenRunDir = process.env.RUN_DIR && process.env.RUN_DIR !== process.env.TESTLAB_OWN_RUN_DIR ? process.env.RUN_DIR : '';
const runDir = givenRunDir || `reports/${envKey}_${stamp}`;
process.env.RUN_DIR = runDir; // shared with the summary reporter
process.env.TESTLAB_OWN_RUN_DIR = givenRunDir ? '' : runDir;   // "this folder was named here, not by Test Lab"

// ---------- Speed and parallel browsers (chosen by a Test Lab Admin on the Runs page) ----------
//   RUN_SPEED   watch      = visible, 0.4 s pause between actions (default — the tester can follow)
//               fast       = visible, no pauses
//               background = no window, no pauses (overnight runs)
//   RUN_WORKERS 1–6 browsers at the same time (default 1).
// With more than one browser, tests are split in two groups:
//   • "parallel"       — safe to run side by side, on up to RUN_WORKERS browsers
//   • "one-at-a-time"  — tests that would clash if two ran together (the same employee checking in / applying
//                        leave, the branch clock moved for midnight, organisation-wide settings, sign-in/out,
//                        long business flows). They run on ONE browser, next to the parallel group.
// Speed plan (user's decisions, 2-Dec-2026): "fast" is the default; "watch" only on request or for Smoke. Test Lab
// sends the speed it chose (Runs page: Automatic = Smoke watch, big runs background, the rest fast). A run from a
// terminal or VS Code without RUN_SPEED: watch for Smoke (--grep @smoke), fast otherwise.
const grepAt = process.argv.findIndex((a) => a === '--grep' || a === '-g');
const smokeOnly = grepAt >= 0 && /@smoke\b/.test(process.argv[grepAt + 1] || '');
const SPEED = ['watch', 'fast', 'background'].includes(process.env.RUN_SPEED) ? process.env.RUN_SPEED : (smokeOnly ? 'watch' : 'fast');
const WORKERS = Math.min(6, Math.max(1, Number(process.env.RUN_WORKERS) || 1));
// Speed-ups of Phase 1 (utils/settle.js, envHealth.js, signIn): on unless RUN_SPEEDUPS=off — a run the old way, to
// compare before and after (Runs page › Speed-ups, Test Lab Admin). Traces: off by default (they slow every test and
// can hold a typed password); on for "Try to reproduce" (RUN_TRACE=on) and in a run the old way.
const SPEEDUPS = String(process.env.RUN_SPEEDUPS || 'on').toLowerCase() !== 'off';
const TRACE = String(process.env.RUN_TRACE || '').toLowerCase() === 'on' || !SPEEDUPS;
process.env.RUN_SPEED = SPEED;                       // what this run uses, for the run summary (reporters/summary-reporter.js)
process.env.RUN_SPEEDUPS = SPEEDUPS ? 'on' : 'off';
process.env.RUN_TRACE = TRACE ? 'on' : 'off';
const { ONE_AT_A_TIME } = require('./config/parallel');   // the list is shared with Test Lab's time estimate

// ---------- Browser type (Runs page; Test Lab runs each chosen type one after another) ----------
//   RUN_BROWSER chromium = Playwright's own Chromium (default) · chrome = installed Google Chrome
//               edge = installed Microsoft Edge · firefox = Playwright's Firefox
const BROWSER = ['chromium', 'chrome', 'edge', 'firefox'].includes(process.env.RUN_BROWSER) ? process.env.RUN_BROWSER : 'chromium';
const BROWSER_USE = {
  // background (no window): Playwright's full Chromium in its new headless mode (channel "chromium"), which behaves
  // like the visible browser — not the slimmer "headless shell"
  chromium: SPEED === 'background' ? { browserName: 'chromium', channel: 'chromium' } : { browserName: 'chromium' },
  chrome: { browserName: 'chromium', channel: 'chrome' },
  edge: { browserName: 'chromium', channel: 'msedge' },
  firefox: { browserName: 'firefox' },
}[BROWSER];

module.exports = defineConfig({
  testDir: './tests',
  outputDir: `${runDir}/artifacts`,      // screenshots, videos, traces
  timeout: 300_000,                       // one test may take up to 5 min (HRMNest's first page load can be very slow)
  expect: { timeout: 15_000 },
  fullyParallel: false,                   // tests inside one file always run in order (their data chain)
  workers: WORKERS,                       // 1 = one test at a time; 2–6 = several browsers (Admin choice)
  retries: 0,                             // failures are investigated, never hidden by a retry
  projects: WORKERS > 1
    ? [
      { name: 'parallel', testIgnore: ONE_AT_A_TIME },
      { name: 'one-at-a-time', testMatch: ONE_AT_A_TIME, workers: 1 },
    ]
    : [{ name: 'all' }],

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
    ...BROWSER_USE,                       // Chromium / Chrome / Edge / Firefox
    headless: SPEED === 'background',     // VISIBLE browser unless the Admin chose "background"
    viewport: { width: 1440, height: 850 },
    launchOptions: {
      // pause between actions so steps can be followed ("watch"); none in "fast" / "background"
      slowMo: SPEED === 'watch' ? Number(process.env.SLOWMO ?? 400) : 0,
      args: BROWSER === 'firefox' ? [] : ['--window-size=1460,950'],   // a Chromium-family option
    },
    actionTimeout: 20_000,
    navigationTimeout: 150_000,           // the app's main script has taken 40 s+ to download on a slow day
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',           // evidence for Failed cases (tester's rule, 30-Nov-2026)
    trace: TRACE ? 'retain-on-failure' : 'off',
  },
});
