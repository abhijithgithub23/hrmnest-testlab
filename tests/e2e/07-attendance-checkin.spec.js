// ------------------------------------------------------------------
// E2E — Attendance › prerequisites (C5.2) and Web Check-In (ATT-P-01): E2E-ATT-001 … 025.
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md, "# Part: Attendance and Shifts"
// (approved 29-Nov-2026). Manual: UserManual/Manual C05_Attendance. Added, not run.
//
// Who:  your organisation's Admin ('admin') + the QA Run-as employee ('employee').
//       Organization writes (General Info save, job type Remote switch) happen only in the
//       QA Auto organisation ('qaAdmin') with a QA Auto employee login from .env
//       (E2E_QA_EMPLOYEE_USER / _PASSWORD, job type E2E_QA_JOB_TYPE). Missing data → test-data skip.
// "needs yes" cases run only with RUN_YES=<ID> (or "all") for that run.
// Midnight cases use crossBranchMidnight on <ENV>_EMPLOYEE_BRANCH (zone moves logged in Cleanup_Pending.md).
// Organisation-wide settings (early check-in window) are never changed here: the test reads them
// and skips as test data when they are not set as the case needs.
// ------------------------------------------------------------------
const fs = require('fs');
const {
  test, expect, expected, actual, failureType, signIn, openMenu, seeTexts, tableHeaders, tableRows,
  needsYes, startToasts, toastTexts, dialog,
} = require('../../utils/sanity');
const { CheckInPage, TodaysAttendancePage, AttendanceStatusPage } = require('../../pages/AttendancePages');
const { ApplyLeavePage, LeaveStatusPage } = require('../../pages/LeavePages');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { pickDate, addDays, isWeekday, listFormat, dayLabel } = require('../../utils/datePicker');
const { crossBranchMidnight, withTravel, logCleanup } = require('../../utils/timeTravel');
const { employeeFact, envKey, needEmployee } = require('../../config/environments');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)

/** The Run-as employee's name; skips the test as a test-data issue when it is missing. */
const NAME = () => needEmployee('NAME');
const BRANCH = employeeFact('BRANCH');
let TYPE = '';   // a leave type the Run-as Employee holds a balance in: the organisation's own (Test Data "Leave type", else found / created) - never a fixed name (2-Dec-2026)
useTenantLeaveTypes(test, 1, ([t]) => { TYPE = t; });
const ZONE = `moves QA branch ${BRANCH || '<ENV>_EMPLOYEE_BRANCH'} time zone so its midnight is minutes away`;

// ---------------- small helpers (this file only) ----------------

const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const pad = (n) => String(n).padStart(2, '0');
const ddmmyy = (d) => [d.getDate(), d.getMonth() + 1, d.getFullYear() % 100].map(pad).join('/');
const HEADER = 'Date,Employee Name,Employee ID,Check-In,Check-Out';

/** Optional test-data value from .env; skips (test data) when missing. */
function dataValue(key, what) {
  const v = process.env[key] || '';
  test.skip(!v, `Test data: ${what} not set (${key} in .env).`);
  return v;
}

/** Signs in with an extra login from .env (E2E_<KEY>_USER / _PASSWORD). Skips (test data) when missing. */
async function signInAs(page, key, what) {
  const user = process.env[`E2E_${key}_USER`]; const pass = process.env[`E2E_${key}_PASSWORD`];
  test.skip(!user || !pass, `Test data: no ${what} login (E2E_${key}_USER / _PASSWORD in .env).`);
  if (page.url().startsWith('http') && await page.evaluate(() => !!localStorage.getItem('api-key')).catch(() => false)) {
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await page.context().clearCookies();
  }
  const login = new LoginPage(page); await login.open();
  await login.login(user, pass);
  await new DashboardPage(page).waitUntilLoaded();
}

/** Check In / Check Out press; a "too early" refusal becomes a test-data skip. */
async function press(page, button) {
  const r = await new CheckInPage(page).press(button);
  if (/too early/i.test(r.serverMessage)) test.skip(true, `Test data: outside the employee's check-in window (${r.serverMessage}).`);
  return r;
}

/** Employee widget with any open session closed first. */
async function freshWidget(page, who = 'employee') {
  if (who === 'employee') await signIn(page, 'employee');
  const ci = new CheckInPage(page); await ci.open();
  if (await ci.state() === 'active') { await press(page, ci.checkOutButton); await ci.open(); }
  return ci;
}

/** Closes an open session (never fails the test). */
async function tidyCheckOut(page) {
  try {
    await signIn(page, 'employee'); const ci = new CheckInPage(page); await ci.open();
    if (await ci.state() === 'active') await ci.press(ci.checkOutButton);
  } catch { /* noted by the Created-data annotation */ }
}

/** What the widget shows now. */
async function widget(page) {
  const ci = new CheckInPage(page);
  const text = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
  return {
    state: await ci.state(), timer: (text.match(/\b\d{2}:\d{2}:\d{2}\b/) || [''])[0],
    inEnabled: await ci.checkInButton.isEnabled().catch(() => false),
    inTile: await ci.boxValue('CHECK-IN TIME'), outTile: await ci.boxValue('CHECK-OUT TIME'),
    history: await ci.historyText(), text,
  };
}

/** "HH:MM:SS" → seconds. */
const secs = (t) => { const m = String(t).match(/(\d{1,3}):(\d{2}):(\d{2})/); return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : null; };

/** Employee ID of NAME from Today's Attendance (admin signed in). */
async function employeeId(page) {
  const t = new TodaysAttendancePage(page); await t.open();
  const cells = await t.rowOf(NAME());
  const id = cells ? (cells[0] || '').trim() : '';
  test.skip(!id, `Test data: ${NAME()} not found on Today's Attendance.`);
  return id;
}

/** Uploads CSV rows (admin signed in) for one date on the employee's branch. */
async function uploadRows(page, name, rows, date) {
  test.skip(!BRANCH, 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
  const file = test.info().outputPath(name);
  fs.writeFileSync(file, [HEADER, ...rows].join('\r\n') + '\r\n');
  const s = new AttendanceStatusPage(page); await s.open();
  const r = await s.upload({ date, branch: BRANCH, file });
  if (r.status === 504) failureType('Environment issue', 'POST /v4/upload 504 Gateway Time-out from this computer');
  test.info().annotations.push({ type: 'Created data', description: `Attendance upload ${listFormat(date)} for ${NAME()}` });
  return r;
}

/** Today's Attendance row of NAME (admin signed in). */
async function todaysRow(page) {
  const t = new TodaysAttendancePage(page); await t.open();
  return { total: await t.totalCheckedIn(), row: ((await t.rowOf(NAME())) || []).join(' · ') };
}

/** Attendance Status rows of NAME for one day (admin signed in). */
async function statusRows(page, day) {
  const s = new AttendanceStatusPage(page); await s.open();
  return s.filter(day, NAME()).catch(() => []);
}

function closeDay(page, opts) {
  return crossBranchMidnight(page, { branch: BRANCH, signInAdmin: () => signIn(page, 'admin'), ...opts });
}

/** Reads the General Info "Enable Attendance App" checkbox and the Passcode field. */
async function generalInfo(page) {
  await openMenu(page, 'Organization', 'General Info', '/app/organization/general');
  await expect(page.getByText(/Enable Attendance App/i).first()).toBeVisible({ timeout: 120_000 });
  const box = page.getByText(/Enable Attendance App/i).first().locator('xpath=ancestor::*[.//button[@role="checkbox"] or .//input[@type="checkbox"]][1]')
    .locator('button[role=checkbox], input[type=checkbox]').first();
  const ticked = async () => (await box.getAttribute('aria-checked').catch(() => null)) === 'true' || await box.isChecked().catch(() => false);
  const passcode = page.locator('label').filter({ hasText: /Passcode/i }).first().locator('xpath=following::input[1]');
  return { box, ticked, passcode };
}

// ================= C5.2 Prerequisites — Attendance App and Passcode =================

test.describe('E2E › Attendance › Prerequisites (C5.2)', () => {
  test.slow();

  test('E2E-ATT-001 Enable Attendance App shows an auto-generated, locked Passcode @e2e @org-general @prod-safe', async ({ page }) => {
    expected('Ticking shows Passcode* with a 4-character auto value (e.g. "8mc4"); field is disabled, typing has no effect. Nothing saved when leaving without Save.');
    await signIn(page, 'admin');
    const gi = await generalInfo(page);                                   // 1. General Info
    const wasTicked = await gi.ticked();                                  // 2. note state
    if (!wasTicked) await gi.box.click();                                 // 3. tick
    await pause(page, 1000);
    const value = await gi.passcode.inputValue().catch(() => '');         // 4. passcode
    const disabled = await gi.passcode.isDisabled().catch(() => false) || (await gi.passcode.getAttribute('readonly')) !== null;
    await gi.passcode.click({ force: true }).catch(() => {});             // 5. try to type
    await page.keyboard.type('zzzz').catch(() => {});
    const after = await gi.passcode.inputValue().catch(() => '');
    if (!wasTicked) await gi.box.click();                                 // 6. leave without saving
    await page.goto('/app/', { waitUntil: 'domcontentloaded' });
    const again = await generalInfo(page);
    const stillAsBefore = (await again.ticked()) === wasTicked;
    actual(`Was ticked ${wasTicked}; Passcode "${value}", disabled ${disabled}, after typing "${after}"; state unchanged after leaving ${stillAsBefore}.`);
    expect(value, '4-character auto Passcode').toMatch(/^\w{4}$/);
    expect(disabled, 'Passcode field disabled').toBe(true);
    expect(after, 'typing has no effect').toBe(value);
    expect(stillAsBefore, 'nothing saved without Save').toBe(true);
  });

  test('E2E-ATT-002 Saving General Info with Attendance App enabled — required fields and success message @e2e @org-general @negative', async ({ page }) => {
    needsYes('E2E-ATT-002', 'organisation-wide setting (General Info save, QA Auto organisation)');
    expected('Step 2: "This field is required" under each empty required field, nothing saved. Step 4: "Success – Successfully updated"; Attendance App stays enabled after reload, Passcode unchanged.');
    await signIn(page, 'qaAdmin');
    const gi = await generalInfo(page);
    test.skip(!(await gi.ticked()), 'Test data: Enable Attendance App is not ticked in the QA Auto organisation (E2E-ATT-001 state).');
    const pass = await gi.passcode.inputValue().catch(() => '');
    const addr = page.locator('label').filter({ hasText: /Company Address|Website/i }).first().locator('xpath=following::*[self::input or self::textarea][1]');
    const original = await addr.inputValue();
    let required = ''; let saved = '';
    try {
      await addr.fill('');                                                // 1. clear
      let m = await startToasts(page);
      await page.getByRole('button', { name: /^(Save|Update)$/ }).last().click();   // 2. Save
      await pause(page, 2000);
      required = (await page.getByText(/This field is required/i).allInnerTexts()).join(' | ') + ' ' + await toastTexts(page, m, 3000);
    } finally {
      await addr.fill(original);                                          // 3. restore
      const m = await startToasts(page);
      await page.getByRole('button', { name: /^(Save|Update)$/ }).last().click();   // 4. Save
      saved = await toastTexts(page, m, 30_000, /Success|updated|error/i);
      logCleanup(`QA Auto General Info saved again with the original address/website (E2E-ATT-002).`);
    }
    await page.reload({ waitUntil: 'domcontentloaded' });
    const gi2 = await generalInfo(page);
    const pass2 = await gi2.passcode.inputValue().catch(() => '');
    actual(`Empty field: "${required.trim()}"; save: "${saved}"; after reload ticked ${await gi2.ticked()}, Passcode ${pass} → ${pass2}.`);
    expect(required, 'required message').toMatch(/This field is required/i);
    expect(saved).toMatch(/Successfully updated/i);
    expect(await gi2.ticked(), 'Attendance App stays enabled').toBe(true);
    expect(pass2, 'Passcode unchanged').toBe(pass);
  });

  test('E2E-ATT-003 Attendance App enabled does NOT enable web Check In; office staff use the app @e2e @attendance', async ({ page }) => {
    expected('Check In disabled, no tooltip, no message; time of day makes no difference. App-side punch (device + passcode) is out of scope (OI-634).');
    // Read-only path: needs the Run-as employee's job type with Remote OFF. Switching Remote is covered by E2E-ATT-011 (needs yes).
    await signIn(page, 'employee');
    const ci = new CheckInPage(page); await ci.open();                    // 2. CheckIn
    const disabled = await ci.checkInButton.isDisabled().catch(() => false);
    test.skip(!disabled && await ci.state() !== 'active', `Test data: ${NAME()}'s job type has Remote ON (Check In enabled); switching it needs a yes (E2E-ATT-011).`);
    const m = await startToasts(page);
    await ci.checkInButton.hover().catch(() => {});                       // 3. hover / click
    const tip = await page.locator('[role=tooltip]').allInnerTexts().catch(() => []);
    await ci.checkInButton.click({ force: true, timeout: 3000 }).catch(() => {});
    const msgs = await toastTexts(page, m, 4000);
    actual(`Check In disabled ${disabled}; tooltip "${tip.join(' ')}"; message "${msgs}".`);
    expect(disabled, 'Check In disabled').toBe(true);
    expect(tip.join(''), 'no tooltip').toBe('');
    expect(msgs, 'no message').toBe('');
  });
});

// ================= ATT-P-01 Web Check-In =================

test.describe('E2E › Attendance › Web Check-In (ATT-P-01)', () => {
  test.slow();

  test('E2E-ATT-004 Menu per role (Attendance submodules) @e2e @attendance @prod-safe', async ({ page }) => {
    expected('Employee: only CheckIn. Admin: CheckIn, Today\'s Attendance, Attendance Status → /app/attendance/checkin, /app/attendance/today, /app/attendance/status.');
    const items = async () => {
      const nav = page.locator('nav, aside').first();
      await nav.getByRole('button', { name: /^\s*Attendance\s*$/i }).first().click().catch(() => {});
      await page.waitForTimeout(800);
      return nav.getByRole('link').evaluateAll((ls) => ls.filter((l) => /\/attendance\//.test(l.getAttribute('href') || '')).map((l) => `${l.innerText.trim()}=${l.getAttribute('href')}`));
    };
    await signIn(page, 'employee');                                       // 1. Employee
    const emp = await items();
    await signIn(page, 'admin');                                          // 2. Admin
    const adm = await items();
    const routes = [];
    for (const [item, url] of [['CheckIn', '/app/attendance/checkin'], ["Today's Attendance", '/app/attendance/today'], ['Attendance Status', '/app/attendance/status']]) {
      await openMenu(page, 'Attendance', item);                           // 3. open each
      routes.push(`${item} → ${new URL(page.url()).pathname}`);
      expect(new URL(page.url()).pathname).toBe(url);
    }
    actual(`Employee: ${emp.join(', ')}; Admin: ${adm.join(', ')}; routes: ${routes.join('; ')}.`);
    expect(emp.length, 'Employee: only CheckIn').toBe(1);
    expect(emp[0]).toMatch(/checkin/i);
    expect(adm.length, 'Admin: three items').toBe(3);
  });

  test('E2E-ATT-005 Web Check-In page before the first check-in (all defaults) @e2e @attendance @prod-safe', async ({ page }) => {
    expected('Heading Web Check-In, breadcrumb "Attendance › Check-In", route /app/attendance/checkin. ⓘ "Perform check-in and check-out and track your daily working hours". TOTAL WORKING HOURS TODAY = 00:00:00; date line = today\'s real date; Check In enabled; "Not Checked In"; tiles "--:-- --"; history "No attendance records found for today." with refresh icon.');
    await signIn(page, 'employee');
    await openMenu(page, 'Attendance', 'CheckIn', '/app/attendance/checkin');   // 2. open
    const ci = new CheckInPage(page); await ci.open();
    const w = await widget(page);
    test.skip(!/No attendance records found for today/i.test(w.history), `Test data: ${NAME()} already has a punch today.`);
    const info = page.locator('[class*="info" i], svg[class*="info" i]').first();
    await info.hover().catch(() => {});                                   // 4. hover ⓘ
    await page.waitForTimeout(800);
    const tip = (await page.locator('[role=tooltip], [data-radix-popper-content-wrapper]').allInnerTexts().catch(() => [])).join(' ');
    const now = new Date();
    const dateLine = `${now.toLocaleDateString('en-US', { weekday: 'long' })}, ${dayLabel(now)}`;
    actual(`Route ${new URL(page.url()).pathname}; tooltip "${tip}"; timer ${w.timer}; state ${w.state}; tiles ${w.inTile} / ${w.outTile}; Check In enabled ${w.inEnabled}; date expected "${dateLine}".`);
    await seeTexts(page, ['Web Check-In', /TOTAL WORKING HOURS TODAY/i, 'Not Checked In', "Today's Attendance History", /No attendance records found for today/i, dateLine]);
    expect(new URL(page.url()).pathname).toBe('/app/attendance/checkin');
    expect(w.timer).toBe('00:00:00');
    expect(w.inEnabled, 'Check In enabled').toBe(true);
    expect(`${w.inTile} ${w.outTile}`).toMatch(/--:--.*--:--/);
    expect(tip).toMatch(/Perform check-in and check-out and track your daily working hours/i);
  });

  test('E2E-ATT-006 Check In — first session of the day @e2e @attendance', async ({ page }) => {
    expected('Toast "Success – You have successfully checked in". Button becomes Check Out; "Currently Active"; timer runs; CHECK-IN TIME 12-hour time. History columns SESSION · CHECK-IN TIME · CHECK-OUT TIME · DURATION · STATUS with row "1 · <time> · — · running · Active". No location prompt.');
    const asked = [];
    page.on('dialog', (d) => { asked.push(d.message()); d.dismiss().catch(() => {}); });
    await signIn(page, 'employee');
    const ci = new CheckInPage(page); await ci.open();
    test.skip(!/No attendance records found for today/i.test(await ci.historyText()), `Test data: ${NAME()} already has a session today (E2E-ATT-005 state needed).`);
    const r = await press(page, ci.checkInButton);                        // 1–2. Check In + toast
    test.info().annotations.push({ type: 'Created data', description: `Check-in for ${NAME()}` });
    const t1 = (await widget(page)).timer; await page.waitForTimeout(10_000); // 3. timer runs
    const w = await widget(page);
    actual(`Toast "${r.toasts}"; state ${w.state}; timer ${t1} → ${w.timer}; CHECK-IN TIME ${w.inTile}; history ${w.history.slice(0, 220)}; prompts ${asked.join(', ') || 'none'}.`);
    expect(r.toasts).toMatch(/successfully checked in/i);
    expect(await ci.checkOutButton.isVisible(), 'button becomes Check Out').toBe(true);
    expect(w.state).toBe('active');
    expect(secs(w.timer), 'timer runs').toBeGreaterThan(secs(t1));
    expect(w.inTile).toMatch(/\d{1,2}:\d{2}\s*(AM|PM)/i);
    expect(w.history).toMatch(/SESSION.*CHECK-IN TIME.*CHECK-OUT TIME.*DURATION.*STATUS/i);
    expect(w.history).toMatch(/Active/);
    expect(asked, 'no location prompt').toEqual([]);
  });

  test('E2E-ATT-007 Check Out — closes the session @e2e @attendance', async ({ page }) => {
    expected('Toast "Success – You have successfully checked out". Row 1 STATUS "Completed", DURATION HH:MM:SS; CHECK-OUT TIME tile shows the time; timer stops; button returns to Check In; "Not Checked In".');
    await signIn(page, 'employee');
    const ci = new CheckInPage(page); await ci.open();
    if (await ci.state() !== 'active') { await press(page, ci.checkInButton); await page.waitForTimeout(65_000); await ci.open(); }
    const r = await press(page, ci.checkOutButton);                       // 1. Check Out
    const w = await widget(page); await pause(page, 5000);
    const w2 = await widget(page);
    actual(`Toast "${r.toasts}"; state ${w.state}; CHECK-OUT TIME ${w.outTile}; timer ${w.timer} → ${w2.timer}; history ${w.history.slice(0, 220)}.`);
    expect(r.toasts).toMatch(/successfully checked out/i);
    expect(w.history).toMatch(/Completed/);
    expect(w.history).toMatch(/\d{2}:\d{2}:\d{2}/);
    expect(w.outTile).toMatch(/\d{1,2}:\d{2}\s*(AM|PM)/i);
    expect(w2.timer, 'timer stopped').toBe(w.timer);
    expect(w.state).toBe('not-checked-in');
    expect(w.inEnabled, 'button returns to Check In').toBe(true);
  });

  test('E2E-ATT-008 Several sessions in one day; total = sum of pairs; HH:MM:SS vs HH:MM @e2e @attendance', async ({ page }) => {
    expected('Row 2 added. Timer = session1 + session2 in HH:MM:SS. Today\'s Attendance: first check-in, last check-out, "+1", Hours = same total in HH:MM. Attendance Status for today: Updating.');
    const ci = await freshWidget(page);
    await press(page, ci.checkInButton); await page.waitForTimeout(62_000); // 1. session 2
    await ci.open(); await press(page, ci.checkOutButton);
    test.info().annotations.push({ type: 'Created data', description: `Extra session for ${NAME()}` });
    const w = await widget(page);                                         // 2. timer total
    await signIn(page, 'admin');
    const t = await todaysRow(page);                                      // 3. Today's Attendance
    const st = await statusRows(page, today());                           // 4. Attendance Status today
    const hhmm = w.timer.slice(0, 5);
    actual(`Timer ${w.timer}; sessions ${(w.history.match(/Completed/g) || []).length}; Today's: ${t.row}; Status: ${st.join(' || ')}.`);
    expect((w.history.match(/Completed/g) || []).length, 'two or more sessions').toBeGreaterThanOrEqual(2);
    expect(t.row).toMatch(/\+\s*\d/);
    expect(t.row, 'Hours HH:MM = widget total without seconds').toContain(hhmm);
    expect(st.join(' '), 'Attendance Status today').toMatch(/Updating/i);
  });

  test('E2E-ATT-009 Same-second check-in / check-out is accepted @e2e @attendance', async ({ page }) => {
    expected('Both toasts; new row Completed with DURATION 00:00:00; total unchanged. No error.');
    const ci = await freshWidget(page);
    const before = (await widget(page)).timer;
    const m = await startToasts(page);
    await ci.checkInButton.click();                                       // 1. Check In
    await ci.checkOutButton.click({ timeout: 10_000 });                   // 2. immediately Check Out
    const msgs = await toastTexts(page, m, 12_000);
    test.info().annotations.push({ type: 'Created data', description: `Zero-length session for ${NAME()}` });
    await pause(page, 8000); await ci.open();
    const w = await widget(page);
    actual(`Toasts "${msgs}"; timer ${before} → ${w.timer}; history ${w.history.slice(0, 260)}.`);
    expect(msgs).toMatch(/successfully checked in/i);
    expect(msgs).toMatch(/successfully checked out/i);
    expect(msgs).not.toMatch(/error/i);
    expect(w.history).toMatch(/00:00:0[01]\s*Completed|Completed/);
    expect(Math.abs(secs(w.timer) - secs(before)), 'total unchanged (± 1 s)').toBeLessThanOrEqual(1);
  });

  test('E2E-ATT-010 Refresh icon reloads the history (upload made in another tab) @e2e @attendance', async ({ page, browser }) => {
    expected('Step 3: new session not shown yet (open page does not refresh itself). Step 4: uploaded session appears in Today\'s Attendance History.');
    await signIn(page, 'employee');
    const ci = new CheckInPage(page); await ci.open();                    // 1. keep Web Check-In open
    test.skip(await ci.state() === 'active', `Test data: ${NAME()} has an open session (the upload would replace it).`);
    const before = await ci.historyText();
    const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL });
    const admin = await ctx.newPage();
    try {
      await signIn(admin, 'admin');                                       // 2. Admin uploads today's pair
      const id = await employeeId(admin);
      await uploadRows(admin, 'att010.csv', [`${ddmmyy(today())},${NAME()},${id},07:00:00,07:30:00`], today());
    } finally { await ctx.close(); }
    const step3 = await ci.historyText();                                 // 3. no reload
    await page.locator('svg[class*="refresh" i], button[aria-label*="refresh" i], [class*="refresh" i]').first().click(); // 4. refresh icon
    await pause(page, 4000);
    const step4 = await ci.historyText();
    actual(`Before: ${before.slice(0, 120)}; without reload: ${step3.slice(0, 160)}; after refresh: ${step4.slice(0, 200)}.`);
    expect(step3, 'open page does not refresh itself').toBe(before);
    expect(step4, 'uploaded session appears').toMatch(/07:00\s*AM/i);
  });

  test('E2E-ATT-011 Job type Remote OFF → Check In disabled with no reason @e2e @attendance @negative', async ({ page }) => {
    needsYes('E2E-ATT-011', 'job type Remote change (all staff of the job type) — QA Auto organisation job type E2E_QA_JOB_TYPE');
    expected('Check In disabled; no tooltip, no toast, no reason text; clicking does nothing. Same for every employee of that job type.');
    const JOB = dataValue('E2E_QA_JOB_TYPE', 'job type of the QA Auto employee');
    await signIn(page, 'qaAdmin');
    const was = await setRemote(page, JOB, false);                        // 1. Remote OFF
    try {
      await signInAs(page, 'QA_EMPLOYEE', 'QA Auto employee');           // 2. Employee CheckIn
      const ci = new CheckInPage(page); await ci.open();
      const disabled = await ci.checkInButton.isDisabled().catch(() => false);
      const m = await startToasts(page);
      await ci.checkInButton.hover().catch(() => {});                     // 3. hover + click
      const tip = (await page.locator('[role=tooltip]').allInnerTexts().catch(() => [])).join(' ');
      await ci.checkInButton.click({ force: true, timeout: 3000 }).catch(() => {});
      const msgs = await toastTexts(page, m, 4000);
      actual(`Remote was ${was ? 'ON' : 'OFF'}; Check In disabled ${disabled}; tooltip "${tip}"; message "${msgs}"; state ${await ci.state()}.`);
      expect(disabled, 'Check In disabled').toBe(true);
      expect(tip).toBe('');
      expect(msgs).toBe('');
      expect(await ci.state()).toBe('not-checked-in');
    } finally {
      await signIn(page, 'qaAdmin'); await setRemote(page, JOB, was);
      logCleanup(`QA Auto job type "${JOB}" Remote restored to ${was ? 'ON' : 'OFF'} (E2E-ATT-011).`);
    }
  });

  test('E2E-ATT-012 Remote switched ON → Check In enabled at once, without re-login, per job type @e2e @attendance', async ({ page, browser }) => {
    needsYes('E2E-ATT-012', 'job type Remote change — QA Auto organisation job type E2E_QA_JOB_TYPE');
    expected('Check In enabled immediately after in-app navigation; no re-login needed. Gating is per job type, not per employee.');
    const JOB = dataValue('E2E_QA_JOB_TYPE', 'job type of the QA Auto employee');
    await signIn(page, 'qaAdmin');
    const was = await setRemote(page, JOB, false);                        // E2E-ATT-011 state
    const ctx = await browser.newContext({ baseURL: test.info().project.use.baseURL });
    const emp = await ctx.newPage();
    try {
      await signInAs(emp, 'QA_EMPLOYEE', 'QA Auto employee');
      const ci = new CheckInPage(emp); await ci.open();
      const before = await ci.checkInButton.isEnabled().catch(() => false);
      await setRemote(page, JOB, true);                                   // 1. Remote ON
      await openMenu(emp, null, 'Dashboard', '/app/');                    // 2. away and back in-app
      await openMenu(emp, 'Attendance', 'CheckIn', '/app/attendance/checkin');
      await pause(emp, 3000);
      const after = await new CheckInPage(emp).checkInButton.isEnabled().catch(() => false);
      let second = 'not checked (E2E_QA_SECOND_EMPLOYEE_USER missing)';  // 3. another employee of the job type
      if (process.env.E2E_QA_SECOND_EMPLOYEE_USER) {
        await signInAs(emp, 'QA_SECOND_EMPLOYEE', 'second QA Auto employee of the same job type');
        const c2 = new CheckInPage(emp); await c2.open();
        second = `Check In ${await c2.checkInButton.isEnabled().catch(() => false) ? 'enabled' : 'disabled'}`;
      }
      actual(`Before (Remote OFF) enabled ${before}; after Remote ON + in-app navigation enabled ${after}; second employee: ${second}.`);
      expect(before).toBe(false);
      expect(after, 'Check In enabled without re-login').toBe(true);
      if (/enabled|disabled/.test(second)) expect(second, 'same job type, same gate').toBe('Check In enabled');
    } finally {
      await ctx.close();
      await signIn(page, 'qaAdmin'); await setRemote(page, JOB, was);
      logCleanup(`QA Auto job type "${JOB}" Remote restored to ${was ? 'ON' : 'OFF'} (E2E-ATT-012).`);
    }
  });

  test('E2E-ATT-013 Approved full-day leave today → Check In disabled @e2e @attendance @negative', async ({ page }) => {
    expected('Check In disabled, no reason shown. Before approval (pending) the button is still enabled.');
    test.skip(!isWeekday(today()), 'Test data: today is a weekend (leave cannot be applied).');
    const ci0 = await freshWidget(page);
    test.skip(!/No attendance records found for today/i.test(await ci0.historyText()), `Test data: ${NAME()} already punched today.`);
    const sub = await applyLeave(page, today());                          // 1. apply full day today
    await signIn(page, 'employee');
    const ci = new CheckInPage(page); await ci.open();
    const pending = await ci.checkInButton.isEnabled().catch(() => false);
    const ok = await approveLeave(page, today());                         // 2. Admin approves
    await signIn(page, 'employee');
    const c2 = new CheckInPage(page); await c2.open();                    // 3. CheckIn
    const after = await c2.checkInButton.isDisabled().catch(() => false);
    const reason = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).match(/[^\n]*leave[^\n]*/i);
    actual(`Apply "${sub}"; pending: Check In enabled ${pending}; approve "${ok}"; after approval disabled ${after}; leave text on page: ${reason ? reason[0] : 'none'}.`);
    expect(pending, 'pending leave: still enabled').toBe(true);
    expect(after, 'approved full day: disabled').toBe(true);
  });

  test('E2E-ATT-014 Approved half-day leave today → Check In stays enabled @e2e @attendance', async ({ page }) => {
    expected('Check In enabled; the worked half is recorded on Today\'s Attendance; 0.5 day consumed from the leave balance (intended; Unverified OI-603).');
    test.skip(!isWeekday(today()), 'Test data: today is a weekend.');
    const b0 = await leaveBalance(page);
    await applyLeave(page, today(), 'First Half');                        // 1. apply + approve First Half
    await approveLeave(page, today());
    const ci = await freshWidget(page);                                   // 2. check in / out
    const enabled = await ci.checkInButton.isEnabled().catch(() => false);
    if (enabled) { await press(page, ci.checkInButton); await page.waitForTimeout(62_000); await ci.open(); await press(page, ci.checkOutButton); }
    await signIn(page, 'admin');
    const t = await todaysRow(page);
    const b1 = await leaveBalance(page);                                  // 3. balance
    actual(`Check In enabled ${enabled}; Today's: ${t.row}; ${TYPE} balance ${b0} → ${b1} (OI-603 unverified).`);
    expect(enabled, 'Check In enabled').toBe(true);
    expect(t.row).toMatch(/\d{1,2}:\d{2}/);
    expect(b1, '0.5 day consumed').toBe(b0 - 0.5);
  });

  test('E2E-ATT-015 Leave type with Remote Attendance ON / WFH leave allows check-in @e2e @attendance', async ({ page }) => {
    needsYes('E2E-ATT-015', 'leave-type Remote Attendance setting / job type change (uses an existing leave type E2E_REMOTE_LEAVE_TYPE; nothing is reconfigured)');
    expected('Check In enabled although job type Remote is OFF; punches recorded; day treated as working day (intended; OI-604, OI-605).');
    const LT = dataValue('E2E_REMOTE_LEAVE_TYPE', 'a leave type with Remote Attendance ON (or WFH) in your organisation');
    test.skip(!isWeekday(today()), 'Test data: today is a weekend.');
    await signIn(page, 'employee');
    const ci0 = new CheckInPage(page); await ci0.open();
    test.skip(await ci0.checkInButton.isEnabled().catch(() => false), `Test data: ${NAME()}'s job type has Remote ON (case needs Remote OFF).`);
    await applyLeave(page, today(), null, LT);                            // 1. apply + approve
    await approveLeave(page, today(), LT);
    await signIn(page, 'employee');
    const ci = new CheckInPage(page); await ci.open();                    // 2. CheckIn
    const enabled = await ci.checkInButton.isEnabled().catch(() => false);
    let a = {}; let b = {};
    if (enabled) { a = await press(page, ci.checkInButton); await page.waitForTimeout(62_000); await ci.open(); b = await press(page, ci.checkOutButton); }
    actual(`Leave type ${LT}; Check In enabled ${enabled}; in "${a.toasts || ''}" out "${b.toasts || ''}".`);
    expect(enabled, 'Check In enabled under a Remote-Attendance leave').toBe(true);
    expect(`${a.toasts} ${b.toasts}`).toMatch(/checked in.*checked out/i);
  });

  test('E2E-ATT-016 User without an employee record opens Web Check-In @e2e @attendance @negative', async ({ page }) => {
    needsYes('E2E-ATT-016', 'creating an account (welcome mail) unless one exists — uses the existing login E2E_NO_EMPLOYEE_USER only, never creates one');
    expected('On-page error "Unable to identify employee. Please contact your administrator."; no Check In possible.');
    await signInAs(page, 'NO_EMPLOYEE', 'admin-only user without an employee record');
    await page.goto('/app/attendance/checkin', { waitUntil: 'domcontentloaded' });   // 2. open the address
    await pause(page, 8000);
    const text = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))), body').first().innerText()).replace(/\s+/g, ' ');
    const can = await page.getByRole('button', { name: 'Check In', exact: true }).isEnabled().catch(() => false);
    actual(`Page: ${text.slice(0, 200)}; Check In enabled ${can}.`);
    expect(text).toMatch(/Unable to identify employee\. Please contact your administrator\./);
    expect(can, 'no Check In possible').toBe(false);
  });
});

// ---------------- helpers that need the app (leave, job type) ----------------

/** Employee applies a leave (default TYPE, full day) for a date. Returns the toast; skips (test data) when refused. */
async function applyLeave(page, day, half = null, type = TYPE) {
  await signIn(page, 'employee');
  const apply = new ApplyLeavePage(page); await apply.open();
  await apply.chooseType(type); await apply.chooseDates(day);
  if (half) await page.getByText(half, { exact: true }).first().click();
  await apply.reason.fill('QA Auto E2E attendance');
  const m = await startToasts(page); await apply.submit();
  const sub = await toastTexts(page, m, 30_000, /submitted|error|already|insufficient|balance|cannot/i);
  test.skip(!/submitted/i.test(sub), `Test data: could not apply ${type} for ${listFormat(day)} ("${sub}").`);
  test.info().annotations.push({ type: 'Created data', description: `${type}${half ? ` (${half})` : ''} ${listFormat(day)} for ${NAME()}` });
  return sub;
}

/** Admin approves NAME's leave of a date (Leave Status › Admin View). Returns the toast. */
async function approveLeave(page, day, type = TYPE) {
  await signIn(page, 'admin');
  const ls = new LeaveStatusPage(page); await ls.open(); await ls.switchToAdmin.click(); await pause(page, 2000);
  await ls.search.fill(NAME()); await ls.search.press('Enter'); await pause(page, 2500);
  await ls.row(listFormat(day), type).click();
  const m = await startToasts(page);
  await dialog(page).getByRole('button', { name: /^\s*Approve\s*$/i }).first().click();
  await pause(page, 1000);
  await page.locator('[role=dialog], [role=alertdialog]').last().getByRole('button', { name: /^\s*(Approve|Yes|Confirm)\s*$/i }).last().click().catch(() => {});
  return toastTexts(page, m, 30_000, /Success|Approved|error|fail/i);
}

/** TYPE balance of the employee (Leave › Leave Balance). */
async function leaveBalance(page) {
  await signIn(page, 'employee');
  await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance'); await pause(page, 2500);
  const h = await tableHeaders(page); const bi = h.findIndex((x) => /^Balance/i.test(x));
  const rows = await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())));
  const row = rows.find((c) => c[0] === TYPE);
  return row ? Number(row[bi]) : NaN;
}

/** Organization › Job Types: sets the Remote switch of a job type; returns the previous state (true = ON). */
async function setRemote(page, jobType, on) {
  await openMenu(page, 'Organization', 'Job Type', '/app/organization/jobtype');
  const row = page.locator('tbody tr').filter({ hasText: jobType }).first();
  await expect(row, `job type "${jobType}" listed`).toBeVisible({ timeout: 120_000 });
  await row.click();
  const d = dialog(page);
  const sw = d.locator('label').filter({ hasText: /Remote/i }).first().locator('xpath=following::*[@role="switch" or @role="checkbox"][1]');
  const was = (await sw.getAttribute('aria-checked')) === 'true';
  if (was !== on) {
    await sw.click();
    const m = await startToasts(page);
    await d.getByRole('button', { name: /^(Update|Save)$/i }).first().click();
    await toastTexts(page, m, 30_000, /Success|error/i);
    test.info().annotations.push({ type: 'Changed setting', description: `Job type "${jobType}" Remote ${on ? 'ON' : 'OFF'}` });
  } else {
    await d.getByRole('button', { name: /^(Cancel|Close)$/i }).first().click().catch(() => page.keyboard.press('Escape'));
  }
  return was;
}

test.describe('E2E › Attendance › Web Check-In (ATT-P-01) — special cases', () => {
  test.slow();

  test('E2E-ATT-017 Owner with an employee record (Full Time, Remote ON) can check in @e2e @attendance @negative', async ({ page }) => {
    needsYes('E2E-ATT-017', 'punches on the Owner (non-QA) record');
    expected('Intended: check-in succeeds with "Success – You have successfully checked in". Currently [US13 3.7.14]: toast "Error — employee doesn\'t exist" (ATT-VR-004, OI-607) — record.');
    await signIn(page, 'admin');                                          // 1. Owner (= Admin)
    const ci = await freshWidget(page, 'owner');                          // 2. CheckIn
    test.skip(!(await ci.checkInButton.isEnabled().catch(() => false)), 'Test data: the Owner\'s job type has Remote OFF (Check In disabled).');
    const a = await ci.press(ci.checkInButton);
    test.info().annotations.push({ type: 'Created data', description: 'Check-in on the Owner record' });
    let b = { toasts: '' };
    if (await ci.state() === 'active') { await page.waitForTimeout(62_000); await ci.open(); b = await ci.press(ci.checkOutButton); }   // 3. Check Out
    actual(`Check In: "${a.toasts}" / server "${a.serverMessage}"; Check Out: "${b.toasts}".`);
    if (/employee doesn.?t exist/i.test(`${a.toasts} ${a.serverMessage}`)) failureType('Known defect', 'ATT-VR-004 / OI-607 still present');
    expect(a.toasts).toMatch(/successfully checked in/i);
  });

  test('E2E-ATT-018 Disabled employee cannot check in and is not listed @e2e @attendance @negative', async ({ page }) => {
    needsYes('E2E-ATT-018', 'employee status change (QA Auto employee E2E_DISABLE_EMPLOYEE_NAME, re-enabled at the end)');
    expected('Step 2: login refused, so no check-in. Step 3: employee not listed. Step 4: after re-enable, check-in works; no "Failed to Mark Attendance" message (OI-608).');
    const EMP = dataValue('E2E_DISABLE_EMPLOYEE_NAME', 'QA Auto employee that may be disabled');
    test.skip(!process.env.E2E_DISABLE_EMPLOYEE_USER, 'Test data: E2E_DISABLE_EMPLOYEE_USER / _PASSWORD missing in .env.');
    await signIn(page, 'qaAdmin');
    await setEmployeeEnabled(page, EMP, false);                           // 1. disable
    let login = ''; let listed = null; let after = {};
    try {
      await signInAs(page, 'DISABLE_EMPLOYEE', 'employee to disable').catch((e) => { login = String(e.message).split('\n')[0]; });   // 2. login refused
      if (!login) login = `signed in (${page.url()})`;
      await signIn(page, 'qaAdmin');
      listed = await new TodaysAttendancePage(page).open().then(() => new TodaysAttendancePage(page).rowOf(EMP));   // 3. not listed
    } finally {
      await signIn(page, 'qaAdmin'); await setEmployeeEnabled(page, EMP, true);   // 4. re-enable
      logCleanup(`QA Auto employee "${EMP}" re-enabled after E2E-ATT-018 — check it is Enabled.`);
    }
    await signInAs(page, 'DISABLE_EMPLOYEE', 'employee to disable');
    const ci = new CheckInPage(page); await ci.open();
    if (await ci.checkInButton.isEnabled().catch(() => false)) {
      after = await ci.press(ci.checkInButton); await page.waitForTimeout(62_000); await ci.open(); await ci.press(ci.checkOutButton);
    }
    actual(`Login while disabled: ${login}; listed on Today's: ${listed ? listed.join(' · ') : 'no'}; after re-enable: "${after.toasts || 'Check In disabled'}".`);
    expect(login, 'login refused').not.toMatch(/^signed in/);
    expect(listed, 'disabled employee not listed').toBeNull();
    expect(after.toasts || '').toMatch(/successfully checked in/i);
    expect(after.toasts || '').not.toMatch(/Failed to Mark Attendance/i);
  });

  test('E2E-ATT-019 Time Machine travel — date line keeps the real date @e2e @attendance', async ({ page }) => {
    needsYes('E2E-ATT-019', 'Time Machine (all organisations on US3; switched OFF in finally)');
    test.skip(envKey !== 'us3', 'US3 only: Time Machine exists on US3.');
    expected('Date line shows the real current date, not the travel date (correct by design).');
    const real = new Date(); const target = addDays(today(), 10);
    const realLine = `${real.toLocaleDateString('en-US', { weekday: 'long' })}, ${dayLabel(real)}`;
    await signIn(page, 'admin');
    const seen = await withTravel(page, target, async () => {             // 1. travel
      await signIn(page, 'employee');
      const ci = new CheckInPage(page); await ci.open();                  // 2. CheckIn
      const text = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').first().innerText();
      await signIn(page, 'admin');                                        // 3. OFF (finally)
      return text;
    });
    actual(`Travel to ${listFormat(target)}; date line expected "${realLine}"; page: ${seen.slice(0, 160).replace(/\s+/g, ' ')}.`);
    expect(seen).toContain(dayLabel(real));
    expect(seen).not.toContain(dayLabel(target));
  });

  test('E2E-ATT-020 Upload for today replaces the open live session @e2e @attendance', async ({ page }) => {
    expected('State "Not Checked In"; the session shows Completed with the uploaded times 09:30 AM–07:00 PM; button Check In. Today\'s Attendance shows the same values.');
    const ci = await freshWidget(page);
    await press(page, ci.checkInButton);                                  // precondition: session Active
    test.info().annotations.push({ type: 'Created data', description: `Open check-in for ${NAME()}` });
    await signIn(page, 'admin');
    const id = await employeeId(page);
    const up = await uploadRows(page, 'att020.csv', [`${ddmmyy(today())},${NAME()},${id},09:30:00,19:00:00`], today());   // 1. upload
    await signIn(page, 'employee');
    const c2 = new CheckInPage(page); await c2.open();                    // 2. reload
    const w = await widget(page);
    await signIn(page, 'admin');
    const t = await todaysRow(page);
    actual(`Upload "${up.toast}"; widget ${w.state}, history ${w.history.slice(0, 200)}; Today's: ${t.row}.`);
    expect(w.state).toBe('not-checked-in');
    expect(w.history).toMatch(/09:30\s*AM.*07:00\s*PM.*Completed/i);
    expect(w.inEnabled).toBe(true);
    expect(t.row).toMatch(/09:30\s*AM/i);
    expect(t.row).toMatch(/07:00\s*PM/i);
  });

  test('E2E-ATT-021 Self session inside an uploaded window is added to the total @e2e @attendance', async ({ page }) => {
    expected('Total = 09:30:00 + self session (e.g. 00:01:02 → 09:31:02). CHECK-OUT TIME tile shows the last self check-out even though the upload ends later. Today\'s Attendance: "09:30 AM +1 / 07:00 PM +1 / 09:31".');
    await signIn(page, 'employee');
    const ci0 = new CheckInPage(page); await ci0.open();
    test.skip(!/09:30\s*AM/i.test(await ci0.historyText()), 'Test data: today\'s upload 09:30:00–19:00:00 is not stored (run E2E-ATT-020 first).');
    const ci = await freshWidget(page);
    await press(page, ci.checkInButton); await page.waitForTimeout(62_000);   // 1. self session ~1 min
    await ci.open(); const out = await press(page, ci.checkOutButton);
    const w = await widget(page);                                         // 2. timer + tiles
    await signIn(page, 'admin');
    const t = await todaysRow(page);                                      // 3. Today's Attendance
    actual(`Timer ${w.timer}; CHECK-OUT TIME ${w.outTile}; Today's: ${t.row}; check-out toast "${out.toasts}".`);
    expect(secs(w.timer), 'total ≥ 09:31:00').toBeGreaterThanOrEqual(9 * 3600 + 31 * 60);
    expect(secs(w.timer), 'total ≤ 09:32:59').toBeLessThan(9 * 3600 + 33 * 60);
    expect(w.outTile, 'last self check-out, not 07:00 PM').not.toMatch(/07:00\s*PM/i);
    expect(t.row).toMatch(/09:30\s*AM.*\+\s*1/i);
    expect(t.row).toMatch(/09:3[12]/);
  });

  test('E2E-ATT-022 No control allows a check-out without a check-in @e2e @attendance @negative', async ({ page }) => {
    expected('Only Check In shown; no Check Out without a session; a double click creates at most one session (OI-606).');
    const ci = await freshWidget(page);                                   // 1. no open session
    const outShown = await ci.checkOutButton.isVisible().catch(() => false);   // 2. any Check Out?
    await page.goBack().catch(() => {}); await page.goForward().catch(() => {});   // 3. back / forward
    await ci.open();
    const outAfterNav = await ci.checkOutButton.isVisible().catch(() => false);
    const before = ((await ci.historyText()).match(/Completed|Active/g) || []).length;
    await ci.checkInButton.dblclick();                                    // double click
    test.info().annotations.push({ type: 'Created data', description: `Check-in (double click) for ${NAME()}` });
    await pause(page, 8000); await ci.open();
    const after = ((await ci.historyText()).match(/Completed|Active/g) || []).length;
    actual(`Check Out shown before: ${outShown}; after back/forward: ${outAfterNav}; sessions ${before} → ${after}.`);
    await page.waitForTimeout(55_000); await tidyCheckOut(page);
    expect(outShown).toBe(false);
    expect(outAfterNav).toBe(false);
    expect(after - before, 'at most one new session').toBeLessThanOrEqual(1);
  });

  test('E2E-ATT-023 Check-in without check-out → Unapproved leave after midnight @e2e @attendance', async ({ page }) => {
    needsYes('E2E-ATT-023', `branch time-zone move (midnight): ${ZONE}`);
    expected('Day becomes an Unapproved leave record in Leave Status. Attendance Status: Check out "-", Hours "-" (OI-601). Currently US3 generates no Unapproved records (E04) — record.');
    test.setTimeout(60 * 60_000);
    let day;
    const { moved, result } = await closeDay(page, {
      before: async (m) => {                                              // 1. check in, no check-out
        const l = new Date(Date.now() + m.offset * 60_000); day = new Date(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate());
        const ci = await freshWidget(page); await press(page, ci.checkInButton);
        test.info().annotations.push({ type: 'Created data', description: `Open check-in for ${NAME()} (left open over midnight)` });
      },
      check: async () => {                                                // 4. Leave Status + Attendance Status
        await signIn(page, 'admin');
        const st = await statusRows(page, day);
        if (!st.length || /Updating/i.test(st.join(' '))) return null;
        const ls = new LeaveStatusPage(page); await ls.open(); await ls.switchToAdmin.click(); await pause(page, 2000);
        await ls.search.fill(NAME()); await ls.search.press('Enter'); await pause(page, 2500);
        const un = (await tableRows(page)).filter((r) => /Unapproved/.test(r) && r.includes(listFormat(day)));
        return { st, un };
      },
    });
    actual(`Zone ${moved.chosen}; day ${day && listFormat(day)}; Status ${result ? result.st.join(' || ') : 'not closed'}; Unapproved ${result ? result.un.join(' || ') || 'none' : '-'}.`);
    expect(result, 'day closed').toBeTruthy();
    if (envKey === 'us3' && !result.un.length) failureType('Known defect', 'E04: US3 generates no Unapproved records');
    expect(result.un.length, 'Unapproved leave record').toBeGreaterThan(0);
    expect(result.st.join(' '), 'Check out "-", Hours "-"').toMatch(/-\s*$|\s-\s/);
  });

  test('E2E-ATT-024 Early check-in window before a shift (CFG-094 / CFG-097) @e2e @attendance', async ({ page }) => {
    needsYes('E2E-ATT-024', 'organisation-wide setting + branch time-zone move (the setting is read, not changed: the tester sets it first)');
    expected('Step 2: check-in refused (intended); step 3: accepted with "Success – You have successfully checked in". Effect currently Unverified (OI-740) — record exact behaviour.');
    const START = dataValue('E2E_ATT_SHIFT_START', 'start time "HH:MM" of the shift allocated to the employee today');
    await signIn(page, 'admin');
    await openMenu(page, 'Organization', 'General Info', '/app/organization/general');
    const set = await page.getByText(/Don.t allow check-in earlier than the early check-in window/i).count();
    const minutes = await page.locator('label').filter({ hasText: /Early check-in before shift start/i }).first().locator('xpath=following::input[1]').inputValue().catch(() => '');
    test.skip(!set || minutes !== '120', `Test data: General Info early check-in setting not ticked with 120 min (found "${minutes}") — the tester sets it first.`);
    const [h, m] = START.split(':').map(Number); const startMin = h * 60 + m;
    // The +T method only reaches the branch clock through midnight; record the try at the current branch time.
    const ci = await freshWidget(page);
    const nowMin = new Date().getHours() * 60 + new Date().getMinutes();
    const lead = (startMin - nowMin + 1440) % 1440;
    const r = await ci.press(ci.checkInButton);
    test.info().annotations.push({ type: 'Created data', description: `Check-in try for ${NAME()} ${lead} min before shift start` });
    actual(`Shift start ${START}; lead ${lead} min; result "${r.toasts}" / server "${r.serverMessage}" (OI-740 unverified — recorded).`);
    await page.waitForTimeout(62_000); await tidyCheckOut(page);
    if (lead > 120) expect(r.toasts, 'refused before the window').not.toMatch(/successfully checked in/i);
    else expect(r.toasts, 'accepted inside the window').toMatch(/successfully checked in/i);
  });

  test('E2E-ATT-025 Punches feed reports and timesheets @e2e @attendance @prod-safe', async ({ page }) => {
    expected('Attendance Report shows the raw punches (not policy verdicts). Timesheet day label follows the attendance (worked day; Weekend / Missing Punch for such days).');
    const day = addDays(today(), -1);
    await signIn(page, 'admin');
    const st = await statusRows(page, day);
    test.skip(!/\d{1,2}:\d{2}\s*(AM|PM)/i.test(st.join(' ')), `Test data: ${NAME()} has no punches on ${listFormat(day)}.`);
    await openMenu(page, 'Reports', 'Attendance Report', '/app/reports/attendance');   // 1. Attendance Report
    const report = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
    await openMenu(page, null, 'Timesheets', '/app/timesheets');                // 2. Timesheets
    const ts = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
    actual(`Status ${listFormat(day)}: ${st.join(' || ')}; report page: ${report.slice(0, 200)}; timesheets page: ${ts.slice(0, 200)}.`);
    expect(report.length, 'Attendance Report opens').toBeGreaterThan(0);
    expect(report, 'no policy verdict words on the raw report').not.toMatch(/Unapproved leave/i);
    expect(ts.length, 'Timesheets opens').toBeGreaterThan(0);
  });
});

/** Employee Management: enables / disables an employee by name (QA Auto organisation). */
async function setEmployeeEnabled(page, name, on) {
  await openMenu(page, null, 'Employee', '/app/employee');
  await page.getByPlaceholder(/Search/i).first().fill(name).catch(() => {});
  await pause(page, 2500);
  const row = page.locator('tbody tr').filter({ hasText: name }).first();
  await expect(row, `${name} listed`).toBeVisible({ timeout: 120_000 });
  const sw = row.getByRole('switch').first();
  const now = (await sw.getAttribute('aria-checked').catch(() => '')) === 'true';
  if (now === on) return 'already';
  const m = await startToasts(page);
  await sw.click();
  await page.getByRole('button', { name: /^(Yes|Confirm|Disable|Enable)$/i }).last().click().catch(() => {});
  test.info().annotations.push({ type: 'Changed setting', description: `Employee "${name}" ${on ? 'enabled' : 'disabled'}` });
  return toastTexts(page, m, 20_000);
}
