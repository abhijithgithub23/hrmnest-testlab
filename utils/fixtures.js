// ------------------------------------------------------------------
// Shared test setup for every spec: import { test, expect } from here
// instead of '@playwright/test'.
//
// App-file cache: HRMNest's script and style files (/app/assets/…) are large
// (~10 MB) and have a version code in their name, so a file never changes.
// The first test downloads each file once and keeps it in .cache/assets;
// every later test and run loads it from disk. This only speeds up loading —
// every action and check still goes to the real HRMNest server.
//
// Speed plan, Phase 1 (2-Dec-2026):
//   • every page counts its open requests from the start (utils/settle.js: wait for the app, not the clock)
//   • preflight: before the first test of each browser, does HRMNest answer at all? (utils/envHealth.js)
//   • stop early: while HRMNest is down, tests are skipped as "Not run – environment down" instead of each one
//     waiting minutes to fail. RUN_SPEEDUPS=off switches both off (a before/after comparison run).
// ------------------------------------------------------------------
const base = require('@playwright/test');
const fs = require('fs');
const path = require('path');

const CACHE_DIR = path.resolve(__dirname, '../.cache/assets');
fs.mkdirSync(CACHE_DIR, { recursive: true });

const { releaseLogins } = require('./loginPool');
const { track, speedupsOn } = require('./settle');
const health = require('./envHealth');
const { readState, saveState } = require('./runState');

const PREFLIGHT_FRESH_MS = 5 * 60_000;     // one look per run is enough; another browser starting later looks again after 5 min

const test = base.test.extend({
  // With several browsers: hand back the HRMNest logins this browser borrowed, after every test
  // (one HRMNest login may be in only one browser at a time — utils/loginPool.js)
  _loginPool: [async ({}, use) => { await use(); releaseLogins(); }, { auto: true }],

  // Every page a test opens counts its requests from its very first one (utils/settle.js): also a second tab, or a
  // page in a browser window of its own (browser.newContext(), e.g. a second user), not only the test's own page
  _trackPages: [async ({ browser }, use) => {
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async (...args) => { const context = await newContext(...args); context.on('page', track); return context; };
    await use();
    browser.newContext = newContext;
  }, { scope: 'worker', auto: true }],

  // Preflight (once per run): does HRMNest answer? Only the address is opened, not the app (no sign-in).
  _preflight: [async ({ browser }, use) => {
    if (speedupsOn() && !(Date.now() - (readState('environment').preflightAt || 0) < PREFLIGHT_FRESH_MS)) {
      saveState('environment', { preflightAt: Date.now() });
      const { env } = require('../config/environments');
      const context = await browser.newContext();
      try {
        const res = await context.newPage().then((p) => p.goto(`${env.baseUrl.replace(/\/$/, '')}/app/`, { waitUntil: 'commit', timeout: 60_000 }));
        if (res && res.status() >= 500) health.markDown(`HRMNest answered ${res.status()} before the run started`);
      } catch (err) {
        health.markDown(`HRMNest did not answer before the run started (${String(err.message || err).split('\n')[0].slice(0, 120)})`);
      } finally { await context.close().catch(() => {}); }
    }
    await use();
  }, { scope: 'worker', auto: true }],

  // Stop early while HRMNest is down; count environment failures after each test
  _environment: [async ({}, use, testInfo) => {
    if (!speedupsOn()) return use();
    const reason = health.skipReason();
    if (reason) {
      testInfo.annotations.push({ type: 'Failure type', description: `Environment issue: ${reason}` });
      testInfo.skip(true, reason);
    }
    await use();
    const errorText = (testInfo.errors || []).map((e) => e.message || '').join('\n');
    const failureType = testInfo.annotations.filter((a) => a.type === 'Failure type').map((a) => a.description).join(' ');
    health.recordResult({ status: testInfo.status, errorText, failureType });
  }, { auto: true }],

  // Phase 2 lanes (config/lanes.js): an "alone" case that must stay in its place waits until every running test has
  // finished, and no test starts while it runs (utils/laneLocks.js); a case of the employee lane keeps an employee login
  // for its whole run, so no other browser works on that employee's data at the same time
  _lanes: [async ({}, use, testInfo) => {
    const file = process.env.RUN_LANES_FILE;
    if (!speedupsOn() || !file || ['all', 'start'].includes(testInfo.project.name)) return use();
    let g; try { g = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return use(); }
    const id = require('../config/lanes').idOf(testInfo.title);
    let release = null;
    if (g.inPlace?.length && testInfo.project.name !== 'alone') {
      const locks = require('./laneLocks');
      const begin = Date.now();
      const note = (description) => testInfo.annotations.push({ type: 'Lane', description });
      release = g.inPlace.includes(id)
        ? await locks.exclusive(id, { onWait: () => note('Runs alone in its place: first waited for the running tests to finish') })
        : await locks.shared(id, { onWait: () => note('Waited while another case ran alone') });
      testInfo.setTimeout(testInfo.timeout + (Date.now() - begin));      // the waiting does not count against the test
    }
    // written cases (step runner) are not in the audit and often work on the Run-as employee (e.g. the LP leave cases):
    // they keep the employee login too, as they ran with the employee cases on one browser before Phase 2
    if (g.holdEmployee?.includes(id) || /manual[\\/]step-cases\.spec\.js$/.test(testInfo.file)) {
      const { envKey } = require('../config/environments');
      require('./loginPool').loginIndex(envKey.toUpperCase(), 'EMPLOYEE');   // handed back after the test (_loginPool)
    }
    try { await use(); } finally { release?.(); }
  }, { auto: true }],

  // Employee cases on several browsers (Phase 2): the facts of employee logins 2, 3 … are read once per run, before
  // the first employee-lane test that could use them (utils/employeePool.js)
  _employeeFacts: [async ({ browser }, use, testInfo) => {
    const count = Number(process.env.RUN_EMPLOYEE_WORKERS) || 1;
    if (count > 1 && testInfo.project.name === 'employee') await require('./employeePool').ensureFacts(browser, count);
    await use();
  }, { auto: true }],

  page: async ({ page }, use) => {
    track(page);                       // counts open requests from the first one (utils/settle.js)
    page.context().on('page', track);  // and a tab the test opens next to it (context.newPage(), a popup)
    await page.route(/\/app\/assets\/[^?]+\.(js|css|woff2?|png|svg|jpg)(\?.*)?$/, async (route) => {
      const url = new URL(route.request().url());
      const file = path.join(CACHE_DIR, url.host + '_' + path.basename(url.pathname));
      if (fs.existsSync(file)) {
        const type = { '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg' }[path.extname(file)] || 'application/octet-stream';
        return route.fulfill({ status: 200, body: fs.readFileSync(file), headers: { 'content-type': type } });
      }
      try {
        const response = await route.fetch({ timeout: 600_000 });
        if (response.ok()) fs.writeFileSync(file, await response.body());
        return route.fulfill({ response });
      } catch { return route.continue(); }
    });
    await use(page);
  },
});

module.exports = { test, expect: base.expect };
