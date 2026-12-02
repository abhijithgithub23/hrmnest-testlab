// ------------------------------------------------------------------
// Playwright settings for HRMNest.
// Runs in a VISIBLE Chromium window (headed) so the tester can watch.
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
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
//   RUN_WORKERS 1–16 browsers at the same time (default 1; never more than the computer's processor cores).
// With more than one browser, tests run in lanes by what they touch (config/lanes.js, see laneProjects below).
// With the speed-ups off, the old split: "parallel" and "one-at-a-time" by file-name words (config/parallel.js).
// Speed plan (user's decisions, 2-Dec-2026): "fast" is the default; "watch" only on request or for Smoke. Test Lab
// sends the speed it chose (Runs page: Automatic = Smoke watch, big runs background, the rest fast). A run from a
// terminal or VS Code without RUN_SPEED: watch for Smoke (--grep @smoke), fast otherwise.
const grepAt = process.argv.findIndex((a) => a === '--grep' || a === '-g');
const smokeOnly = grepAt >= 0 && /@smoke\b/.test(process.argv[grepAt + 1] || '');
const SPEED = ['watch', 'fast', 'background'].includes(process.env.RUN_SPEED) ? process.env.RUN_SPEED : (smokeOnly ? 'watch' : 'fast');
// Phase 2: up to 16 browsers, never more than this computer has processor cores (Test Lab Runner: the tester's own)
const MAX_WORKERS = Math.max(1, Math.min(16, require('os').cpus().length || 1));
const WORKERS = Math.min(MAX_WORKERS, Math.max(1, Number(process.env.RUN_WORKERS) || 1));
// browsers for the Run-as employee's cases at the same time: one per employee login (Runs page, Test Lab Admin; 1 by default)
const EMPLOYEE_WORKERS = Math.min(WORKERS, Math.max(1, Number(process.env.RUN_EMPLOYEE_WORKERS) || 1));
// Speed-ups of Phase 1 (utils/settle.js, envHealth.js, signIn): on unless RUN_SPEEDUPS=off — a run the old way, to
// compare before and after (Runs page › Speed-ups, Test Lab Admin). Traces: off by default (they slow every test and
// can hold a typed password); on for "Try to reproduce" (RUN_TRACE=on) and in a run the old way.
const SPEEDUPS = String(process.env.RUN_SPEEDUPS || 'on').toLowerCase() !== 'off';
const TRACE = String(process.env.RUN_TRACE || '').toLowerCase() === 'on' || !SPEEDUPS;
process.env.RUN_SPEED = SPEED;                       // what this run uses, for the run summary (reporters/summary-reporter.js)
process.env.RUN_SPEEDUPS = SPEEDUPS ? 'on' : 'off';
process.env.RUN_TRACE = TRACE ? 'on' : 'off';
const { ONE_AT_A_TIME } = require('./config/parallel');   // the old split (file-name words): with the speed-ups off

// ---------- Lanes (speed plan, Phase 2, 2-Dec-2026): config/lanes.js ----------
// With several browsers, each test runs in the lane of what it touches:
//   parallel / parallel-chain  shares all browsers (a "chain" file keeps its tests in order)
//   employee                   the Run-as employee's own data: EMPLOYEE_WORKERS browsers, one per employee login
//   one-at-a-time              slow tests (long server waits), files not audited yet, written cases, titles without an ID
//   alone                      changes what everyone sees: at the very END, when every other lane has finished
// "alone" needs the run's case list (Test Lab's --grep of IDs): Playwright runs a run-last ("teardown") project in
// full, so its own filter is the chosen cases only. Without a case list (a terminal or VS Code run) those tests
// run one at a time beside the others, as before. The main process works the lanes out once; its browsers (worker
// processes) read the same result from RUN_LANES, so every process sees the same projects.
const laneProjects = () => require('./config/lanes').playwrightProjects({ runDir, employeeWorkers: EMPLOYEE_WORKERS });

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
  workers: WORKERS,                       // 1 = one test at a time; more = several browsers (Admin choice)
  retries: 0,                             // failures are investigated, never hidden by a retry
  projects: WORKERS <= 1
    ? [{ name: 'all' }]
    : SPEEDUPS
      ? laneProjects()                    // Phase 2: lanes (config/lanes.js)
      : [                                 // speed-ups off: the old split, for a before / after comparison
        { name: 'parallel', testIgnore: ONE_AT_A_TIME },
        { name: 'one-at-a-time', testMatch: ONE_AT_A_TIME, workers: 1 },
      ],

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
