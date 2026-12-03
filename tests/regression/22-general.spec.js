// ------------------------------------------------------------------
// REGRESSION — 22. General / Cross-cutting (REG-GEN-001…020), approved 28-Nov-2026.
// Source: Obsidian/Automation/TestCases/Regression/Regression_Test_Cases_v0.1.md §22 (parts A + B).
// Added 28-Nov, not yet run (tester: "add only").
// - Leave forms: the Run-as employee (employee) / your organisation's Admin (admin). Organisation forms: QA Auto (qaAdmin).
// - Security retests record only "yes / no" (password seen: yes/no) and HTTP status codes, never values.
// - Security probes (GEN-008/009) and Time Machine cases (GEN-012/013) need the tester's yes.
// - Defect retests assert the CORRECT behaviour and mark "Known defect" when it is still there.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, tableRows, needsYes, manualOnly, startToasts, toastTexts, stamp, fill, choose, clickAndRead, dialog, redFields } = require('../../utils/sanity');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { ApplyLeavePage, LeaveStatusPage } = require('../../pages/LeavePages');
const { accounts, hasAccount, env } = require('../../config/environments');
const { pickDate, addDays, isWeekday, listFormat } = require('../../utils/datePicker');
const { readState, saveState } = require('../../utils/runState');
const { qaMaster, ensureQaMasters, ensureQaMastersOn } = require('../../utils/orgOptions');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)
const { LOGIN_CALL } = require('../../utils/api');

let TYPE = '';   // a leave type the Run-as Employee holds a balance in: the organisation's own (Test Data "Leave type", else found / created) - never a fixed name (2-Dec-2026)
useTenantLeaveTypes(test, 1, ([t]) => { TYPE = t; });
const S = 'regression-general';

/** A free weekday ≥ 21 days ahead that this run has not used and that is not in the employee's Leave Status. */
async function freeDay(page) {
  const status = new LeaveStatusPage(page);
  await status.open();
  const listed = (await status.listedStartDates()).join(' ');
  const used = readState(S).used || [];
  let d = addDays(new Date(), 21);
  while (!isWeekday(d) || listed.includes(listFormat(d)) || used.includes(listFormat(d))) d = addDays(d, 1);
  saveState(S, { used: [...used, listFormat(d)] });
  return d;
}

/** Rows of the employee's own Leave Status that start on a date. */
async function rowsOn(page, date) {
  const status = new LeaveStatusPage(page);
  await status.open();
  return (await tableRows(page)).filter((r) => r.includes(listFormat(date)));
}

/** First API request (GET /v4/… or, on US3, /api/…) matching a pattern while `action` runs; returns { url, headers }. */
async function captureRequest(page, re, action) {
  const p = page.waitForRequest((r) => re.test(r.url()) && r.method() === 'GET', { timeout: 90_000 }).catch(() => null);
  await action();
  const r = await p;
  return r ? { url: r.url(), headers: r.headers() } : null;
}

/** Copy of request headers with every header that carries the session token removed. */
function withoutToken(headers, token) {
  const out = {};
  for (const [k, v] of Object.entries(headers)) if (!(token && v.includes(token)) && !/^(cookie|authorization)$/i.test(k)) out[k] = v;
  return out;
}

test.describe('Regression › General / Cross-cutting', () => {
  test.slow();

  // ---------------- A. Functional regression ----------------

  test('REG-GEN-001 Same build number in every open tab @regression @general @prod-safe', async ({ page, browser }) => {
    expected('Identical and equal to release note');
    // Admin: two tabs
    const dash = await signIn(page, 'admin');
    const builds = [{ who: 'admin tab 1', build: await dash.readBuildNumber() }];
    const tab2 = await page.context().newPage();
    await tab2.goto('/app/dashboard', { waitUntil: 'domcontentloaded' });
    const d2 = new DashboardPage(tab2); await d2.waitUntilLoaded();
    builds.push({ who: 'admin tab 2', build: await d2.readBuildNumber() });
    // Employee: own browser
    if (hasAccount('EMPLOYEE')) {
      const ctx = await browser.newContext({ baseURL: env.baseUrl }); const emp = await ctx.newPage();
      try {
        const login = new LoginPage(emp); await login.open();
        await login.login(accounts.employee.username, accounts.employee.password);
        const de = new DashboardPage(emp); await de.waitUntilLoaded();
        builds.push({ who: 'employee', build: await de.readBuildNumber() });
      } finally { await ctx.close(); }
    }
    const release = process.env.REG_RELEASE_BUILD || '';
    actual(`${builds.map((b) => `${b.who}: ${b.build}`).join('; ')}; release note build: ${release || 'not given (REG_RELEASE_BUILD)'}.`);
    expect(new Set(builds.map((b) => b.build)).size).toBe(1);
    if (release) expect(builds[0].build).toContain(release);
  });

  test('REG-GEN-002 Server-side mandatory fields and token expiry @regression @general', async () => {
    expected('Server refuses missing mandatory fields; expired token refused');
    manualOnly('developer-level API checks, not UI evidence (US3); the token part is probed by REG-LGN-014 and REG-GEN-008/009');
  });

  test('REG-GEN-003 Asset add, assign, return, repair and history @regression @general', async ({ page }) => {
    expected('History dates and Assigned To correct; QR panel closes');
    await signIn(page, 'qaAdmin');
    await openMenu(page, 'Asset Management', 'Assets', '/app/assets');
    const name = `QA Auto Asset ${stamp()}`;
    const steps = [];
    // Add
    await page.getByRole('button', { name: /Add Asset|Add/i }).first().click();
    const d = dialog(page);
    await fill(d, /Name/i, name);
    await choose(d, /Category|Type/i).catch(() => {});
    await fill(d, /Serial|Code/i, `QA${stamp()}`).catch(() => {});
    steps.push(`add "${await clickAndRead(d, /^(Add|Save|Create)$/i) || 'none'}"`);
    test.info().annotations.push({ type: 'Created data', description: `Asset ${name} in QA Auto` });
    // Assign → return → repair, each from the asset's row actions
    for (const [action, confirm] of [[/Assign/i, /^(Assign|Save|Submit)$/i], [/Return/i, /^(Return|Yes|Confirm|Save)$/i], [/Repair/i, /^(Save|Submit|Yes|Confirm)$/i]]) {
      await page.getByText(name).first().click();
      await page.getByRole('button', { name: action }).first().click();
      const dlg = dialog(page);
      if (/Assign/.test(String(action))) await choose(dlg, /Employee|Assign To/i).catch(() => {});
      steps.push(`${String(action).replace(/[/\\i]/g, '')} "${await clickAndRead(dlg, confirm) || 'none'}"`);
    }
    // History
    await page.getByText(name).first().click();
    await page.getByRole('button', { name: /History/i }).first().click().catch(() => page.getByText(/History/i).first().click());
    const history = (await page.locator('body').innerText());
    const bad = (history.match(/undefined|Invalid date/gi) || []).length;
    await page.keyboard.press('Escape');
    // QR panel opens and closes
    await page.getByRole('button', { name: /QR/i }).first().click().catch(() => {});
    const qr = page.locator('[role=dialog]').last();
    await qr.getByRole('button', { name: /Close|×|✕/i }).first().click().catch(() => page.keyboard.press('Escape'));
    const qrClosed = await qr.isHidden().catch(() => true);
    actual(`${steps.join('; ')}; History "undefined"/"Invalid date" entries: ${bad}; QR panel closed: ${qrClosed ? 'yes' : 'NO'}.`);
    expect(bad).toBe(0);
    expect(qrClosed).toBe(true);
  });

  test('REG-GEN-004 Double-click Submit creates one record @regression @general', async ({ page }) => {
    expected('One record each');
    const results = [];
    // Apply Leave (employee)
    await signIn(page, 'employee');
    const date = await freeDay(page);
    const apply = new ApplyLeavePage(page); await apply.open();
    await apply.chooseType(TYPE); await apply.chooseDates(date);
    await apply.reason.fill('QA Auto regression double click');
    await apply.submitButton.dblclick();
    await pause(page, 8000);
    const leaves = (await rowsOn(page, date)).length;
    results.push(`Apply Leave: ${leaves} row(s)`);
    test.info().annotations.push({ type: 'Created data', description: `${TYPE} on ${listFormat(date)} for the employee` });
    // Add Holiday (QA Auto organisation)
    await signIn(page, 'qaAdmin');
    const qaBranch = qaMaster('branch', 'E2E_QA_BRANCH');
    await ensureQaMastersOn(page, { branch: qaBranch });   // created when missing
    await openMenu(page, 'Organization', 'Holiday Policy', '/app/organization/holidaypolicy');
    const name = `QA Auto Dbl ${stamp()}`;
    await page.getByRole('button', { name: /Add Holiday/i }).first().click();
    const d = dialog(page);
    await fill(d, /Name/i, name);
    await pickDate(page, d.getByRole('button', { name: /Pick a Date|Date/ }).first(), addDays(new Date(), 60));
    await choose(d, /Branch/i, qaBranch);   // never another (real) branch
    await d.getByRole('button', { name: /^(Add|Save)$/i }).last().dblclick();
    await pause(page, 8000);
    const holidays = (await tableRows(page)).filter((r) => r.includes(name)).length;
    results.push(`Add Holiday: ${holidays} row(s)`);
    test.info().annotations.push({ type: 'Created data', description: `Holiday ${name} in QA Auto` });
    actual(`${results.join('; ')}. Allocate: not automated here (shift allocation double-click is covered by the Shifts module).`);
    expect(leaves).toBe(1);
    expect(holidays).toBe(1);
  });

  test('REG-GEN-005 Browser Back after submit does not resubmit @regression @general', async ({ page }) => {
    expected('No duplicate record');
    await signIn(page, 'employee');
    const date = await freeDay(page);
    const apply = new ApplyLeavePage(page); await apply.open();
    await apply.chooseType(TYPE); await apply.chooseDates(date);
    await apply.reason.fill('QA Auto regression back/forward');
    const mark = await startToasts(page);
    await apply.submit();
    const msg = await toastTexts(page, mark, 30_000, /submitted|error|already/i);
    test.info().annotations.push({ type: 'Created data', description: `${TYPE} on ${listFormat(date)} for the employee` });
    // Back, then Forward
    await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {}); await pause(page, 3000);
    await page.goForward({ waitUntil: 'domcontentloaded' }).catch(() => {}); await pause(page, 3000);
    const rows = (await rowsOn(page, date)).length;
    actual(`Submit "${msg || 'none'}"; after Back + Forward, rows on ${listFormat(date)}: ${rows}.`);
    expect(rows).toBe(1);
  });

  test('REG-GEN-006 Date boundaries: year-end and leap day @regression @general', async ({ page }) => {
    expected('Correct day counts; no off-by-one');
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page);
    const year = new Date().getFullYear();
    const ranges = [
      { label: '31 Dec → 1 Jan', start: new Date(year, 11, 31), end: new Date(year + 1, 0, 1) },
      { label: '29 Feb 2028', start: new Date(2028, 1, 29), end: new Date(2028, 1, 29) },
    ];
    const results = [];
    for (const r of ranges) {
      await apply.open();
      await apply.chooseType(TYPE);
      await apply.chooseDates(r.start, r.end);
      await pause(page, 1500);
      const n = await apply.numberOfLeaves.inputValue().catch(() => '');
      // Working days in the range (holidays may lower it; recorded)
      let wd = 0; for (let d = new Date(r.start); d <= r.end; d = addDays(d, 1)) if (isWeekday(d)) wd++;
      results.push({ ...r, n: Number(n), wd });
      await page.getByRole('button', { name: /^Reset$/i }).first().click().catch(() => {});   // nothing submitted
    }
    actual(results.map((r) => `${r.label}: Number of Leaves ${r.n} (weekdays ${r.wd})`).join('; ') + '. Not submitted (status/report filters: checked by the Leave and Reports modules).');
    for (const r of results) {
      expect(r.n).toBeGreaterThan(0);
      expect(r.n).toBeLessThanOrEqual(r.wd);
    }
  });

  test('REG-GEN-007 Page-size consistency across lists @regression @general @prod-safe', async ({ page }) => {
    expected('No repeats or gaps; totals equal');
    await signIn(page, 'admin');
    const lists = [['Leave Status', '/app/leave/leavestatus'], ['Attendance Status', '/app/attendance/status'], ['Employees', '/app/employeeprofile/activeemployee']];
    const results = [];
    for (const [label, route] of lists) {
      await page.goto(route, { waitUntil: 'domcontentloaded' }); await pause(page, 6000);
      if (/leavestatus/.test(route)) { await page.getByRole('button', { name: 'Switch to Admin View' }).click().catch(() => {}); await pause(page, 3000); }
      const total = async () => Number((((await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).match(/of (\d+)/) || [])[1]) || 0);
      const walk = async () => {
        const seen = [];
        for (let i = 0; i < 30; i++) {
          seen.push(...(await tableRows(page)));
          const next = page.getByRole('button', { name: /next|›|»/i }).last();
          if (!(await next.isEnabled().catch(() => false))) break;
          await next.click(); await page.waitForTimeout(2000);
        }
        return seen;
      };
      const sizeA = await walk(); const totalA = await total();
      // Change the page size (the rows-per-page drop-down)
      const sizer = page.getByRole('combobox').filter({ hasText: /^\s*\d+\s*$/ }).last();
      await sizer.click().catch(() => {});
      await page.locator('[role=option], [cmdk-item]').filter({ hasText: /^\s*(20|25|50)\s*$/ }).first().click().catch(() => {});
      await pause(page, 3000);
      const sizeB = await walk(); const totalB = await total();
      const dups = sizeB.length - new Set(sizeB).size;
      results.push({ label, a: sizeA.length, b: sizeB.length, totalA, totalB, dups });
    }
    actual(results.map((r) => `${r.label}: rows walked ${r.a} vs ${r.b} after page-size change; totals ${r.totalA} / ${r.totalB}; repeated rows ${r.dups}`).join('; '));
    for (const r of results) {
      expect(r.dups, `${r.label}: no repeats`).toBe(0);
      expect(r.b, `${r.label}: no gaps`).toBe(r.a);
      expect(r.totalB).toBe(r.totalA);
    }
  });

  // ---------------- B. Defect / finding retests ----------------

  test('REG-GEN-008 v4 API refuses unauthenticated / other-employee attendance reads (MON-0069) @regression @general @negative', async ({ page, browser }) => {
    needsYes('REG-GEN-008', 'security probe: replays attendance API calls without a session and with an employee session');
    expected('401 / 403');
    // Learn the attendance-report request from an Admin session
    await signIn(page, 'admin');
    const adminToken = await page.evaluate(() => localStorage.getItem('api-key'));
    const req = await captureRequest(page, /\/(?:v4|api)\/.*attendance/i, async () => { await page.goto('/app/attendance/status', { waitUntil: 'domcontentloaded' }); });
    test.skip(!req, 'Test data: no attendance API call seen on Attendance Status.');
    // 1) Logged-out browser: same call with no session
    const ctx = await browser.newContext();
    const anon = await ctx.request.get(req.url, { headers: withoutToken(req.headers, adminToken), failOnStatusCode: false });
    await ctx.close();
    // 2) Employee session: same (all-employee) call
    await signIn(page, 'employee');
    const empToken = await page.evaluate(() => localStorage.getItem('api-key'));
    const empHeaders = {};
    for (const [k, v] of Object.entries(req.headers)) empHeaders[k] = adminToken && v.includes(adminToken) ? v.replace(adminToken, empToken) : v;
    const asEmp = await page.request.get(req.url, { headers: empHeaders, failOnStatusCode: false });
    actual(`${new URL(req.url).pathname}: logged out → HTTP ${anon.status()}; employee session → HTTP ${asEmp.status()}. No response data recorded.`);
    if (anon.status() === 200 || asEmp.status() === 200) failureType('Known defect', 'MON-0069 still present');
    expect([401, 403]).toContain(anon.status());
    expect([401, 403]).toContain(asEmp.status());
  });

  test('REG-GEN-009 Tenant session lists only its own organisation (D-08, ADO 9941) @regression @general @negative', async ({ page }) => {
    needsYes('REG-GEN-009', 'security probe: calls the organisation list with a QA tenant session');
    test.skip(!process.env.REG_ORG_LIST_PATH, 'Test data: the organisation-list API path is needed (REG_ORG_LIST_PATH, from the D-08 finding).');
    expected('Own org only');
    await signIn(page, 'qaAdmin');
    const token = await page.evaluate(() => localStorage.getItem('api-key'));
    // Reuse the headers of a normal call of this session
    const req = await captureRequest(page, /(?<!\/v2)\/(?:v4|api)\/(?!auth\/|login)/, async () => { await page.goto('/app/organization/generalinfo', { waitUntil: 'domcontentloaded' }); });
    const headers = req ? req.headers : {};
    const base = req ? new URL(req.url).origin : env.baseUrl;
    const res = await page.request.get(base + process.env.REG_ORG_LIST_PATH, { headers, failOnStatusCode: false });
    let count = 0;
    if (res.status() === 200) { const j = await res.json().catch(() => null); const arr = Array.isArray(j) ? j : (j && (j.data || j.results || j.organizations)) || []; count = Array.isArray(arr) ? arr.length : 1; }
    const stripe = res.status() === 200 && /stripe|cus_/i.test(await res.text());
    actual(`Org list with the QA session: HTTP ${res.status()}; organisations returned ${count}; Stripe ids present: ${stripe ? 'YES' : 'no'}. Token not recorded (${token ? 'present' : 'none'}).`);
    if (count > 1 || stripe) failureType('Known defect', 'D-08 (ADO 9941) still present');
    expect(count).toBeLessThanOrEqual(1);
    expect(stripe).toBe(false);
  });

  test('REG-GEN-010 Login does not send the password in the URL (MON-0025) @regression @general @prod-safe', async ({ page }) => {
    test.skip(!hasAccount('ADMIN'), 'Test data: no admin login in .env for this server.');
    expected('Credentials in POST body');
    const password = accounts.admin.password;
    let inUrl = false; let loginPosts = 0;
    page.on('request', (r) => {
      if (r.url().includes(encodeURIComponent(password)) || r.url().includes(password)) inUrl = true;
      if (LOGIN_CALL.test(r.url()) && r.method() === 'POST') loginPosts++;   // US13 /v4/login, US3 /api/auth/login
    });
    await signIn(page, 'admin');
    actual(`Password value appears in a request URL: ${inUrl ? 'YES' : 'no'}; POST login requests: ${loginPosts}. (Value never recorded.)`);
    if (inUrl) failureType('Known defect', 'MON-0025 still present');
    expect(inUrl).toBe(false);
    expect(loginPosts).toBeGreaterThan(0);
  });

  test('REG-GEN-011 Login page does not log username/password to the console (MON-0072) @regression @general @prod-safe', async ({ page }) => {
    test.skip(!hasAccount('ADMIN'), 'Test data: no admin login in .env for this server.');
    expected('Nothing logged');
    const user = accounts.admin.username; const password = accounts.admin.password;
    let userLogged = false; let passwordLogged = false;
    page.on('console', (m) => { const t = m.text(); if (t.includes(user)) userLogged = true; if (t.includes(password)) passwordLogged = true; });
    await signIn(page, 'admin');
    await pause(page, 3000);
    actual(`Username in console: ${userLogged ? 'YES' : 'no'}; password in console: ${passwordLogged ? 'YES' : 'no'}. (Values never recorded.)`);
    if (userLogged || passwordLogged) failureType('Known defect', 'MON-0072 still present');
    expect(passwordLogged).toBe(false);
    expect(userLogged).toBe(false);
  });

  test('REG-GEN-012 Time Machine shows progress, correct text and state (D-18, ADO 9965) @regression @general', async ({ page }) => {
    needsYes('REG-GEN-012', 'time travel: starts and stops a Time Machine travel (US3, all organisations)');
    expected('Progress, correct text and state');
    test.skip(String(process.env.ENV || '').toLowerCase() !== 'us3', 'Time Machine exists on US3 only.');
    const { openTimeMachine, stopTravel, logCleanup } = require('../../utils/timeTravel');
    const { startToastLog, toastsSince } = require('../../utils/toasts');
    await signIn(page, 'qaAdmin');
    await openTimeMachine(page);
    const sw = page.getByRole('switch').first();
    const target = addDays(new Date(), 1);
    let progress = 0; let onMsgs = []; let seconds = 0; let stateWhileActive = null; let offMsgs = null;
    // the travel is ALWAYS switched OFF, also when a step below fails (audit 1-Dec-2026: it had no finally)
    try {
      // 1. Switch ON, pick tomorrow, commit — watch for a progress indicator during the 25–37 s wait
      if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click();
      await pickDate(page, page.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}|Travel to/i }).first(), target);
      let mark = await startToastLog(page);
      const t0 = Date.now();
      page._tlTravelAs = 'qaAdmin';
      logCleanup(`Time Machine travel to ${target.toDateString()} started by REG-GEN-012.`);
      await page.getByText(/Click to Time Travel/i).first().click();
      await pause(page, 3000);
      progress = await page.locator('[role=progressbar], [aria-busy=true], .animate-spin, [class*=spinner i], [class*=loading i]').count()
        + await page.getByRole('button', { name: /Click to Time Travel/i }).isDisabled().then((d) => (d ? 1 : 0)).catch(() => 0);
      onMsgs = await toastsSince(page, mark, 90_000, /Suc+ess|error/i);
      seconds = Math.round((Date.now() - t0) / 1000);
      // 2. Re-open the page while the travel is active: does the switch show ON?
      await page.reload({ waitUntil: 'domcontentloaded' }); await openTimeMachine(page);
      stateWhileActive = await page.getByRole('switch').first().getAttribute('aria-checked');
      // 3. Stop the travel
      if ((await page.getByRole('switch').first().getAttribute('aria-checked')) === 'true') await page.getByRole('switch').first().click();
      mark = await startToastLog(page);
      await page.getByText(/Click to Time Travel/i).first().click();
      offMsgs = await toastsSince(page, mark, 90_000, /Suc+ess|error/i);
      logCleanup(`Time Machine switched OFF by REG-GEN-012 ("${offMsgs.join(' / ') || 'no message'}").`);
    } finally {
      if (offMsgs === null) {
        await stopTravel(page).catch((e) => logCleanup(`FAILED to switch Time Machine OFF automatically (${String(e.message).split('\n')[0]}) — switch it OFF by hand now.`));
      }
    }
    const text = onMsgs.join(' / ');
    actual(`ON: progress shown ${progress ? 'yes' : 'NO'}; message "${text || 'none'}" after ${seconds}s; re-opened during travel the switch shows ${stateWhileActive === 'true' ? 'ON' : 'OFF'}; OFF message "${offMsgs.join(' / ') || 'none'}".`);
    if (!progress || /Sucess/.test(text) || stateWhileActive !== 'true') failureType('Known defect', 'D-18 (ADO 9965) still present');
    expect(progress, 'progress shown while travelling').toBeGreaterThan(0);
    expect(text).toMatch(/Success/);
    expect(text).not.toMatch(/Sucess/);
    expect(stateWhileActive, 'switch shows the active travel').toBe('true');
  });

  test('REG-GEN-013 Travelled credit is posted once after the real date passes (VX-25) @regression @general', async ({ page }) => {
    needsYes('REG-GEN-013', 'time travel: travels to the next credit date now; the check runs in a later run after the real date has passed it');
    expected('Posted once');
    test.skip(String(process.env.ENV || '').toLowerCase() !== 'us3', 'Time Machine exists on US3 only.');
    test.setTimeout(45 * 60_000);
    // Two phases across real time, remembered in a small file next to the run reports:
    //   phase 1 (no file): QA monthly policy → travel to the 1st of next month → credit posted → OFF.
    //   phase 2 (file present and the real date has passed that day): read the Ledger — the credit must appear once.
    const fs = require('fs'); const path = require('path');
    const memo = path.resolve(__dirname, '..', '..', 'reports', 'REG-GEN-013.json');
    const { withTravel, waitUntil } = require('../../utils/timeTravel');
    await signIn(page, 'qaAdmin');
    const saved = fs.existsSync(memo) ? JSON.parse(fs.readFileSync(memo, 'utf8')) : null;
    if (!saved) {
      await openMenu(page, 'Organization', 'Leave Policy', '/app/organization/leavepolicy');
      const name = `QA Auto Twice ${stamp()}`;
      await page.getByRole('button', { name: /Leave Builder/i }).first().click();
      const f = dialog(page).or(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))')).first();
      await f.getByText(/Advanced/i).first().click().catch(() => {});
      await fill(f, /Leave Name|Policy Name|^Name/i, name); await fill(f, /Code/i, `TW${stamp().slice(-2)}`).catch(() => {});
      await f.getByText(/^Entitlement$/i).first().click().catch(() => {});
      await choose(f, /Accrual/i, 'Monthly').catch(() => {}); await fill(f, /No.? ?of Leaves|Count/i, 1).catch(() => {});
      const msg = await clickAndRead(f, /^(Save|Add|Create|Submit)$/i);
      test.skip(!/Success/i.test(msg), `Policy not created: "${msg}"`);
      const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + 1); d.setDate(2);
      await withTravel(page, d, async () => waitUntil(page, async () => {
        await openMenu(page, 'Leave', 'Leave Ledger'); await page.getByText(name, { exact: true }).first().click().catch(() => {});
        return (await tableRows(page)).some((r) => /credit|accru/i.test(r));
      }, { minutes: 20, everySec: 120, label: 'travelled credit' }));
      fs.mkdirSync(path.dirname(memo), { recursive: true });
      fs.writeFileSync(memo, JSON.stringify({ policy: name, creditDate: d.toISOString() }));
      actual(`Phase 1 done: ${name} credit posted by travel to ${d.toDateString()}. Phase 2 runs in a later run after that real date.`);
      test.skip(true, `Phase 1 done; run again after ${d.toDateString()} for the check.`);
    }
    test.skip(new Date() < new Date(saved.creditDate), `Phase 2 waits for the real date ${new Date(saved.creditDate).toDateString()}.`);
    await openMenu(page, 'Leave', 'Leave Ledger'); await page.getByText(saved.policy, { exact: true }).first().click().catch(() => {});
    await pause(page, 3000);
    const monthTag = new Date(saved.creditDate).toLocaleString('en-GB', { month: 'short' });
    const credits = (await tableRows(page)).filter((r) => /credit|accru/i.test(r) && r.includes(monthTag));
    actual(`${saved.policy}: credit rows for ${monthTag}: ${credits.length} (${credits.slice(0, 3).join(' | ')}).`);
    if (credits.length > 1) failureType('Known defect', 'VX-25 credit posted twice');
    expect(credits.length, 'credit posted once').toBe(1);
    fs.unlinkSync(memo);
  });

  test('REG-GEN-014 Validation feedback is visible and consistent across forms (D-16) @regression @general @negative @prod-safe', async ({ page }) => {
    expected('Visible, consistent messages');
    const results = [];
    // Apply Leave (employee): Submit empty
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page); await apply.open();
    let mark = await startToasts(page);
    await apply.submit();
    results.push({ form: 'Apply Leave', red: await redFields(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))')), text: await page.getByText(/required/i).count(), toast: await toastTexts(page, mark, 5000) });
    // Organisation forms (QA Auto): Add Employee, Add Holiday, Add Branch — Add with everything empty
    if (hasAccount('QAADMIN')) {
      await signIn(page, 'qaAdmin');
      const form = new AddEmployeePage(page); await form.open();
      mark = await startToasts(page); await form.save();
      results.push({ form: 'Add Employee', red: await redFields(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))')), text: await page.getByText(/required/i).count(), toast: await toastTexts(page, mark, 5000) });
      for (const [label, group, item, url, btn] of [['Add Holiday', 'Organization', 'Holiday Policy', '/app/organization/holidaypolicy', /Add Holiday/i], ['Add Branch', 'Organization', 'Branch', '/app/organization/branches', /Add Branch|Add/i]]) {
        await openMenu(page, group, item, url);
        await page.getByRole('button', { name: btn }).first().click();
        mark = await startToasts(page);
        await dialog(page).getByRole('button', { name: /^(Add|Save)$/i }).last().click().catch(() => {});
        await pause(page, 1500);
        results.push({ form: label, red: await redFields(dialog(page)), text: await dialog(page).getByText(/required/i).count(), toast: await toastTexts(page, mark, 5000) });
        await page.keyboard.press('Escape');
      }
    }
    actual(results.map((r) => `${r.form}: red fields ${r.red}, "required" texts ${r.text}, toast "${r.toast || 'none'}"`).join('; ') + '. Nothing saved.');
    const silent = results.filter((r) => !r.red && !r.text && !r.toast);
    if (silent.length) failureType('Known defect', `D-16 still present (${silent.map((r) => r.form).join(', ')})`);
    expect(silent.map((r) => r.form)).toEqual([]);
  });

  test('REG-GEN-015 Row icons keyboard-reachable and visible at 731 px (D-19, ADO 9967) @regression @general @prod-safe', async ({ page }) => {
    expected('Reachable and visible');
    await signIn(page, 'qaAdmin');
    await openMenu(page, 'Organization', 'Branch', '/app/organization/branches');
    await page.locator('tbody tr').first().waitFor({ timeout: 60_000 });
    // Keyboard: Tab until focus lands on a control inside a table row
    let reached = false;
    await page.locator('body').click({ position: { x: 5, y: 5 } }).catch(() => {});
    for (let i = 0; i < 80 && !reached; i++) {
      await page.keyboard.press('Tab');
      reached = await page.evaluate(() => !!document.activeElement && !!document.activeElement.closest('tbody tr'));
    }
    // Laptop width: icons of the last column inside the window
    await page.setViewportSize({ width: 731, height: 850 });
    await pause(page, 2000);
    const off = await page.locator('tbody tr').first().locator('button, svg').evaluateAll((els) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.right > window.innerWidth || r.width === 0; }).length);
    const icons = await page.locator('tbody tr').first().locator('button, svg').count();
    await page.setViewportSize({ width: 1440, height: 850 });
    actual(`Tab reaches a row icon: ${reached ? 'yes' : 'NO'}; at 731 px ${off} of ${icons} row icon(s) off-canvas.`);
    if (!reached || off) failureType('Known defect', 'D-19 / OUR-BR-01 / BUG-07 / BUG-08 (ADO 9967) still present');
    expect(reached).toBe(true);
    expect(off).toBe(0);
  });

  test('REG-GEN-016 Delete confirmation names the record (D-33, ADO 9956) @regression @general', async ({ page }) => {
    expected('Names the record');
    await signIn(page, 'qaAdmin');
    await openMenu(page, 'Organization', 'Departments', '/app/organization/departments');
    await page.locator('tbody tr').first().waitFor({ timeout: 60_000 });
    const row = page.locator('tbody tr').filter({ hasText: /QA/ }).first();
    test.skip(!(await row.count()), 'Test data: no QA department row.');
    const rowName = (await row.locator('td').first().innerText()).trim();
    // Click the row's delete icon, read the dialog, then Cancel (nothing deleted)
    await row.getByRole('button', { name: /Delete|Remove/i }).first().click().catch(() => row.locator('button, svg').last().click());
    const confirm = page.locator('[role=dialog], [role=alertdialog]').last();
    await confirm.waitFor({ timeout: 15_000 });
    const text = (await confirm.innerText()).replace(/\s+/g, ' ');
    await confirm.getByRole('button', { name: /^(Cancel|No|Close)$/i }).first().click();
    const stillThere = await page.locator('tbody tr').filter({ hasText: rowName }).count();
    actual(`Dialog: "${text.slice(0, 150)}"; names "${rowName}": ${text.includes(rowName) ? 'yes' : 'NO'}; cancelled, row still listed: ${stillThere ? 'yes' : 'NO'}.`);
    expect(stillThere).toBeGreaterThan(0);
    if (!text.includes(rowName)) failureType('Known defect', 'D-33 (ADO 9956) still present');
    expect(text).toContain(rowName);
  });

  test('REG-GEN-017 Asset History values and QR Close (VX-18) @regression @general @prod-safe', async ({ page }) => {
    expected('Correct values; Close works');
    await signIn(page, 'qaAdmin');
    await openMenu(page, 'Asset Management', 'Assets', '/app/assets');
    const asset = page.getByText(/^QA Auto Asset/).first();
    test.skip(!(await asset.isVisible({ timeout: 30_000 }).catch(() => false)), 'Test data: no "QA Auto Asset" in the QA organisation (REG-GEN-003 creates one).');
    await asset.click();
    await page.getByRole('button', { name: /History/i }).first().click().catch(() => page.getByText(/History/i).first().click());
    await pause(page, 2000);
    const hist = await page.locator('body').innerText();
    const undef = (hist.match(/undefined/g) || []).length; const invalid = (hist.match(/Invalid date/g) || []).length;
    // To date before From date in any history row
    const backwards = (await page.locator('tbody tr').allInnerTexts()).filter((r) => { const ds = (r.match(/\d{2}\/\d{2}\/\d{4}|\w{3} \d{1,2},? \d{4}/g) || []).map((x) => new Date(x)); return ds.length >= 2 && ds[1] < ds[0]; }).length;
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /QR/i }).first().click().catch(() => {});
    const qr = page.locator('[role=dialog]').last();
    await qr.getByRole('button', { name: /Close|×|✕/i }).first().click().catch(() => {});
    const closed = await qr.isHidden().catch(() => true);
    actual(`History: "undefined" ${undef}, "Invalid date" ${invalid}, To < From rows ${backwards}; QR Close works: ${closed ? 'yes' : 'NO'}.`);
    if (undef || invalid || backwards || !closed) failureType('Known defect', 'VX-18 still present');
    expect(undef + invalid + backwards).toBe(0);
    expect(closed).toBe(true);
  });

  test('REG-GEN-018 Clicking elements does not write to the clipboard (PRD-0011) @regression @general @prod-safe', async ({ page }) => {
    expected('Only explicit copy actions');
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']).catch(() => {});
    await signIn(page, 'admin');
    const sentinel = 'QA-AUTO-CLIPBOARD-SENTINEL';
    await page.evaluate((s) => navigator.clipboard.writeText(s), sentinel);
    // Click review rows on Leave Status (Admin View) and close them
    const ls = new LeaveStatusPage(page); await ls.open();
    await ls.switchToAdmin.click(); await pause(page, 3000);
    const rows = page.locator('tbody tr');
    for (let i = 0; i < Math.min(await rows.count(), 2); i++) { await rows.nth(i).click(); await page.waitForTimeout(1500); await page.keyboard.press('Escape'); }
    const afterRows = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '?');
    // The Auto-Generated ID popup on Add Employee (form opened, never saved)
    let afterId = 'not checked';
    const form = new AddEmployeePage(page);
    if (await form.open().then(() => true).catch(() => false)) {
      await page.evaluate((s) => navigator.clipboard.writeText(s), sentinel);
      await form.chooseFirst('Job Type').catch(() => {});
      await page.getByText('Auto-Generated ID:').locator('xpath=following-sibling::*[1]').click().catch(() => {});
      afterId = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '?');
    }
    const changed = [afterRows, afterId].filter((v) => v !== sentinel && v !== 'not checked');
    actual(`Clipboard changed by clicking review rows: ${afterRows === sentinel ? 'no' : 'YES'}; by the ID popup: ${afterId === 'not checked' ? 'not checked' : afterId === sentinel ? 'no' : 'YES'}. (Clipboard contents not recorded.)`);
    if (changed.length) failureType('Known defect', 'PRD-0011 still present');
    expect(changed).toEqual([]);
  });

  test('REG-GEN-019 Cold load reaches the login page in a few seconds (PRD-0016) @regression @general @prod-safe', async ({ browser }) => {
    expected('Loads in a few seconds');
    // A brand-new browser window without the app-file cache = a cold load
    const ctx = await browser.newContext({ baseURL: env.baseUrl });
    const page = await ctx.newPage();
    try {
      const t0 = Date.now();
      await page.goto('/app/', { waitUntil: 'domcontentloaded' });
      await new LoginPage(page).usernameInput.waitFor({ timeout: 150_000 });
      const seconds = Math.round((Date.now() - t0) / 1000);
      actual(`Cold load to the login form: ${seconds} s (this network; "another network" is a manual check).`);
      if (seconds > 10) failureType('Known defect', 'PRD-0016 still present');
      expect(seconds).toBeLessThanOrEqual(10);
    } finally { await ctx.close(); }
  });

  test('REG-GEN-020 Menus do not redirect to Complete Profile on a completed tenant (OUR-OBS-A) @regression @general @prod-safe', async ({ page }) => {
    expected('No redirect (may be design until profile saved)');
    await signIn(page, 'admin');
    const redirected = [];
    for (const [group, item, url] of [['Leave', 'Leave Status', '/app/leave/leavestatus'], ['Attendance', 'Attendance Status', '/app/attendance/status'], ['Organization', 'Branch', '/app/organization/branches'], ['Employee Profile', 'Active Employee', '/app/employeeprofile/activeemployee'], ['Shifts', 'Calendar', '/app/shifts/calendar']]) {
      await openMenu(page, group, item, url).catch(() => page.goto(url, { waitUntil: 'domcontentloaded' }));
      await pause(page, 3000);
      if (/completeprofile/.test(page.url())) redirected.push(`${item} → ${new URL(page.url()).pathname}`);
    }
    actual(redirected.length ? `Redirected: ${redirected.join('; ')}` : 'No menu redirected to /completeprofile/addemployee.');
    if (redirected.length) failureType('Known defect', 'OUR-OBS-A still present');
    expect(redirected).toEqual([]);
  });
});
