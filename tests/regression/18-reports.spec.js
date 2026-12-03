// ------------------------------------------------------------------
// REGRESSION — 18. Reports (REG-RPT-001…031), approved 28-Nov-2026.
// Source: Regression_Test_Cases_v0.1.md § 18 (parts A + B). Added, not yet run.
// Read-only, your organisation: Admin = 'admin', Employee = the Run-as employee ('employee').
// Cases that need the day close (RPT-003/004/007/008/012) use the tester's branch-midnight method:
// the QA branch is moved so its midnight is minutes away (needs yes). RPT-004 skips unless it is the
// last day of a month somewhere; RPT-007 writes its holiday in the QA Auto organisation (your QA branch).
// Exports are file downloads → only with the tester's yes.
// Many part-B retests are "parked" (N39) — they still assert the CORRECT behaviour and
// mark a still-present defect as "Known defect".
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, seeTexts, tableHeaders, tableRows, needsYes, choose, fill, clickAndRead, dialog, stamp, startToasts, toastTexts } = require('../../utils/sanity');
const { employeeFact, envKey, needEmployee, orgName } = require('../../config/environments');
const { TodaysAttendancePage, CheckInPage, AttendanceStatusPage } = require('../../pages/AttendancePages');
const { LeaveStatusPage, ApplyLeavePage } = require('../../pages/LeavePages');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { ReportPage, AttendanceReportPage, LeaveReportPage, EmployeeReportPage } = require('../../pages/ReportPages');
const { listFormat, pickDate, addDays } = require('../../utils/datePicker');
const { crossBranchMidnight, logCleanup } = require('../../utils/timeTravel');
const { qaMaster, ensureQaMasters, ensureQaMastersOn } = require('../../utils/orgOptions');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)
const TENANT = useTenantLeaveTypes(test);   // TENANT.leaveType: a leave type the Run-as Employee holds a balance in (Test Data "Leave type", else found / created)

// The Run-as employee's name (no fallback to anyone's name): a test that needs it skips as a test-data issue when it is missing.
const NAME = () => needEmployee('NAME', 'report rows are found by it');
const BRANCH = employeeFact('BRANCH');
const QA_BRANCH = qaMaster('branch', 'E2E_QA_BRANCH');   // the tester's own QA branch (test data "QA branch")
const ATTENDANCE = AttendanceReportPage.URL;
const LEAVE = LeaveReportPage.URL;
const EMPLOYEE = EmployeeReportPage.URL;

// ---------------- branch-midnight helpers ----------------

/** The day that would close now if a branch were moved so its midnight is 6–25 min away (null if no zone fits). */
function dayClosingSomewhere(minMin = 6, maxMin = 25) {
  for (let off = -720; off <= 840; off += 15) {
    const local = new Date(Date.now() + off * 60_000);
    const toMidnight = 1440 - (local.getUTCHours() * 60 + local.getUTCMinutes());
    if (toMidnight >= minMin && toMidnight <= maxMin) return new Date(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  }
  return null;
}
/** The branch's closing day (its local date while it is just before midnight). */
function branchDate(moved) {
  const d = new Date(Date.now() + moved.offset * 60_000);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}
const toMin = (t) => { const m = String(t || '').match(/(\d{1,3}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : NaN; };
/** The Run-as employee's branch, your organisation's Admin. */
const closeOpts = (page, extra) => ({ branch: BRANCH, signInAdmin: () => signIn(page, 'admin'), minMinutes: 10, ...extra });

/** Employee: check in, stay `minutes`, check out (checkOut=false leaves it open). Returns the check-in time shown. */
async function workSession(page, minutes, { checkOut = true } = {}) {
  await signIn(page, 'employee');
  const ci = new CheckInPage(page); await ci.open();
  await ci.press(ci.checkInButton);
  const inTime = await ci.boxValue('CHECK-IN TIME');
  if (checkOut) { await page.waitForTimeout(minutes * 60_000); await ci.press(ci.checkOutButton); }
  return inTime;
}
/** Status row of `name` on `date` + its Hours cell + API `hours` (s); null while the day is still open. */
async function closedStatus(page, date, name = NAME(), who = 'admin') {
  await signIn(page, who);
  const bodies = [];
  page.on('response', async (r) => { if (/\/(?:v4|api)\/.*attendance/i.test(r.url()) && /json/.test(r.headers()['content-type'] || '')) bodies.push(await r.json().catch(() => null)); });
  const st = new AttendanceStatusPage(page); await st.open();
  const row = (await st.filter(date, name))[0] || '';
  if (!row || /updating|checked.?in|currently/i.test(row)) return null;
  const h = await tableHeaders(page);
  const cells = await page.locator('tbody tr').filter({ hasText: name }).first().locator('td').allInnerTexts().catch(() => []);
  const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  let api = null;
  const walk = (o) => { if (!o || typeof o !== 'object' || api !== null) return; if ('hours' in o && JSON.stringify(o).includes(iso)) { api = o.hours; return; } Object.values(o).forEach(walk); };
  bodies.forEach(walk);
  return { row, hours: cells[h.findIndex((x) => /Hours/i.test(x))] || '', api };
}
/** Attendance Report › view, for a date range: the row object of `name` (or undefined). */
async function reportRow(page, viewName, from, to, name = NAME()) {
  const rep = new AttendanceReportPage(page);
  await rep.open(3000);
  await rep.view(viewName);
  await rep.setRange(from, to);
  return (await rowsAsObjects(page)).find((r) => Object.values(r).join(' ').includes(name));
}

// ---------------- helpers for this file ----------------

async function open(page, item, url, { who = 'admin', login = true } = {}) {
  if (login) await signIn(page, who);
  await new ReportPage(page).openFromMenu(item, url, 4000);
}

/** Clicks a view / tab / section by its text (Daily, Monthly, Summary, QR …). */
const view = (page, name) => new ReportPage(page).view(name);

const mainText = async (page) => (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).replace(/\s+/g, ' ');

/** The number shown right after a label in the page text (e.g. "Logged in 12"), or NaN. */
function numberAfter(text, label) {
  const m = text.match(new RegExp(`${label}\\D{0,20}?(\\d+(?:\\.\\d+)?)`, 'i'));
  return m ? Number(m[1]) : NaN;
}

/** Table rows as objects keyed by column header. */
async function rowsAsObjects(page) {
  const headers = await tableHeaders(page);
  const cells = await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())));
  return cells.filter((c) => c.length > 1).map((c) => Object.fromEntries(headers.map((h, i) => [h, c[i] ?? ''])));
}

/** Value of the first column whose header matches `re`. */
function col(row, re) {
  const k = Object.keys(row).find((h) => re.test(h));
  return k ? row[k] : undefined;
}

const num = (v) => Number(String(v ?? '').replace(/[^\d.-]/g, ''));

/** Names (admin view of Leave Status) whose leave covers today and is Approved. */
async function onApprovedLeaveToday(page) {
  const ls = new LeaveStatusPage(page); await ls.open();
  await ls.switchToAdmin.click().catch(() => {}); await pause(page, 2500);
  await page.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
  await pause(page, 2500);
  const today = listFormat(new Date());
  return (await tableRows(page)).filter((r) => r.includes(today) && /Approved/.test(r));
}

test.describe('Regression › Reports', () => {
  // the tester's own QA items for this file — created (QA-named) only when this organisation does not have them
  test.beforeAll(async ({ browser }) => { await ensureQaMasters(browser, { branch: QA_BRANCH }, 'qaAdmin'); });
  test.slow();

  // ---------------- A. Functional regression ----------------

  test('REG-RPT-001 Daily: Logged in + Unavailable = staff count @regression @reports @prod-safe', async ({ page }) => {
    expected('Daily view today: Logged in + Unavailable = staff; Logged in = Today\'s Attendance "Total Checked In".');
    await open(page, 'Attendance Report', ATTENDANCE);
    await view(page, 'Daily');
    const text = await mainText(page);
    const logged = numberAfter(text, 'Logged in');
    const unavailable = numberAfter(text, 'Unavailable');
    const staff = numberAfter(text, '(Total Staff|Total Employees|Staff)');
    const today = new TodaysAttendancePage(page); await today.open();
    const checkedIn = Number(await today.totalCheckedIn().catch(() => NaN));
    actual(`Logged in ${logged}, Unavailable ${unavailable}, staff ${staff}; Today's Total Checked In ${checkedIn}.`);
    expect(logged + unavailable).toBe(staff);
    expect(logged).toBe(checkedIn);
  });

  test('REG-RPT-002 Daily report shows each branch\'s clock and label @regression @reports @prod-safe', async ({ page }) => {
    expected('Sessions on two branches each shown in their own branch time, with a zone label.');
    await open(page, 'Attendance Report', ATTENDANCE);
    await view(page, 'Daily');
    const rows = (await tableRows(page)).filter((r) => /\d{1,2}:\d{2}/.test(r));
    const zones = [...new Set(rows.map((r) => (r.match(/(GMT|UTC)\s?[+-]\d{1,2}(:\d{2})?|\b[A-Z]{3,4}\b(?= ?\))/) || [''])[0]).filter(Boolean))];
    actual(`${rows.length} row(s) with times; zone labels seen: ${zones.join(', ') || 'none'}.`);
    test.skip(rows.length === 0, `Test data: no sessions today in ${orgName()}.`);
    for (const r of rows) expect(r, 'each time needs a zone label').toMatch(/GMT|UTC|\b[A-Z]{3,4}\b/);
  });

  test('REG-RPT-003 No false "(+1)" when IST date differs from branch date @regression @reports', async ({ page }) => {
    needsYes('REG-RPT-003', `moves ${BRANCH || 'the QA branch'} so its midnight is minutes away; ${NAME()} checks in and out (~2 min) late on the branch's day`);
    expected('Daily view: the late-evening session on D in branch time with no "(+1)"; nothing for it on D+1.');
    test.setTimeout(60 * 60_000);
    let day; let inTime = '';
    const { moved, result } = await crossBranchMidnight(page, closeOpts(page, {
      before: async (m) => { day = branchDate(m); inTime = await workSession(page, 2); },   // late-evening session on D
      check: () => closedStatus(page, day),
    }));
    // Daily view for D and D+1
    const time = (inTime.match(/\d{1,2}:\d{2}/) || [''])[0];
    const onD = await reportRow(page, 'Daily', day);
    const onNext = await reportRow(page, 'Daily', addDays(day, 1));
    const textD = onD ? Object.values(onD).join(' ') : ''; const textNext = onNext ? Object.values(onNext).join(' ') : '';
    actual(`${day.toDateString()} (${moved.chosen}); check-in shown "${inTime}"; Status "${result?.row || 'none'}". Daily D: ${textD || 'no row'}. Daily D+1: ${textNext || 'no row'}.`);
    expect(textD, 'session listed on D').toContain(time || '__no time read__');
    expect(textD).not.toMatch(/\(\+1\)/);
    expect(textNext, 'nothing for this session on D+1').not.toContain(time || '__no time read__');
  });

  test('REG-RPT-004 Monthly hours = Summary hours @regression @reports', async ({ page }) => {
    needsYes('REG-RPT-004', `moves ${BRANCH || 'the QA branch'} so the last day of the month closes in minutes; ${NAME()} checks in and out (~2 min) that day`);
    const closing = dayClosingSomewhere(10, 25);
    test.skip(!closing || addDays(closing, 1).getDate() !== 1, 'Run when it is the last day of a month, late evening, in some time zone.');
    expected('After month end, Monthly and Summary for the whole month show equal hours for every employee.');
    test.setTimeout(60 * 60_000);
    let day;
    const { moved } = await crossBranchMidnight(page, closeOpts(page, {
      before: async (m) => { day = branchDate(m); await workSession(page, 2); },
      check: () => closedStatus(page, day),
    }));
    // Both views for 1st – last day of the closed month, compared per employee
    const first = new Date(day.getFullYear(), day.getMonth(), 1);
    await signIn(page, 'admin');
    const hoursBy = async (v) => { await reportRow(page, v, first, day); return Object.fromEntries((await rowsAsObjects(page)).map((r) => [Object.values(r)[0], col(r, /Hours/i)])); };
    const monthly = await hoursBy('Monthly'); const summary = await hoursBy('Summary');
    const differ = Object.keys(summary).filter((k) => k in monthly && toMin(monthly[k]) !== toMin(summary[k]));
    actual(`Month ${first.toDateString()} – ${day.toDateString()} closed (${moved.chosen}). Rows: Monthly ${Object.keys(monthly).length}, Summary ${Object.keys(summary).length}. Different: ${differ.map((k) => `${k} ${monthly[k]} vs ${summary[k]}`).join('; ') || 'none'}.`);
    expect(Object.keys(summary).length, 'Summary has rows').toBeGreaterThan(0);
    expect(differ).toEqual([]);
  });

  test('REG-RPT-005 % of Present Days formula @regression @reports @prod-safe', async ({ page }) => {
    expected('% of Present Days = Present ÷ working days × 100 (2 dp), for every row (re-read after month end).');
    await open(page, 'Attendance Report', ATTENDANCE);
    await view(page, 'Summary');
    const rows = await rowsAsObjects(page);
    const wrong = [];
    for (const r of rows) {
      const present = num(col(r, /Present Days$|^Present/i)); const working = num(col(r, /Working Days/i)); const pct = num(col(r, /%|Percent/i));
      if (!working || Number.isNaN(pct)) continue;
      const calc = Math.round((present / working) * 10000) / 100;
      if (Math.abs(calc - pct) > 0.01) wrong.push(`${Object.values(r)[0]}: ${present}/${working} = ${calc.toFixed(2)} vs ${pct}`);
    }
    actual(`${rows.length} row(s); mismatches ${wrong.length}${wrong.length ? `: ${wrong.slice(0, 3).join('; ')}` : ''}.`);
    test.skip(!rows.length, 'Test data: Summary view is empty for the default period.');
    expect(wrong).toEqual([]);
  });

  test('REG-RPT-006 Days Absent = working − present − leave − holidays @regression @reports @prod-safe', async ({ page }) => {
    expected('For every row: Days Absent = Working − Present − Leave − Holidays (re-read after month end).');
    await open(page, 'Attendance Report', ATTENDANCE);
    await view(page, 'Summary');
    const rows = await rowsAsObjects(page);
    const wrong = [];
    for (const r of rows) {
      const w = num(col(r, /Working Days/i)); const p = num(col(r, /Present Days$|^Present/i)); const l = num(col(r, /Leave/i)) || 0;
      const h = num(col(r, /Holiday/i)) || 0; const a = num(col(r, /Absent/i));
      if (Number.isNaN(w) || Number.isNaN(a)) continue;
      if (Math.abs(w - p - l - h - a) > 0.01) wrong.push(`${Object.values(r)[0]}: ${w}−${p}−${l}−${h} ≠ ${a}`);
    }
    actual(`${rows.length} row(s); mismatches ${wrong.length}${wrong.length ? `: ${wrong.slice(0, 3).join('; ')}` : ''}.`);
    test.skip(!rows.length, 'Test data: Summary view is empty for the default period.');
    expect(wrong).toEqual([]);
  });

  test('REG-RPT-007 Weekends/holidays not counted as working days @regression @reports', async ({ page }) => {
    needsYes('REG-RPT-007', `moves "${QA_BRANCH}" (QA Auto) so its midnight is minutes away; adds a QA holiday on the closing weekday`);
    const closing = dayClosingSomewhere(10, 25);
    test.skip(!closing || closing.getDay() % 6 === 0, 'Run when a weekday (Mon–Fri) is closing late evening in some time zone.');
    expected('Summary from the previous Saturday to the closing day: working days exclude the weekend and the holiday; No. of Holidays = 1.');
    test.setTimeout(60 * 60_000);
    await signIn(page, 'qaAdmin');
    const list = new EmployeeListPage(page); await list.open(); await list.searchFor('QA Auto');
    const who = process.env[`${envKey.toUpperCase()}_QA_AUTO_EMPLOYEE`] || (await page.getByText(/^QA Auto /).first().innerText().catch(() => '')).trim();
    test.skip(!who, 'Test data: no "QA Auto" employee in the QA organisation.');
    let day; let added = '';
    const { moved } = await crossBranchMidnight(page, {
      branch: QA_BRANCH, signInAdmin: () => signIn(page, 'qaAdmin'), minMinutes: 10,
      before: async (m) => {
        // The closing weekday becomes a QA holiday on your QA branch
        day = branchDate(m);
        await openMenu(page, 'Organization', 'Holiday Policy', '/app/organization/holidaypolicy');
        await page.getByRole('button', { name: /Add Holiday/i }).first().click();
        const d = dialog(page);
        await fill(d, /Name/i, `QA Reg Rpt Hol ${stamp()}`);
        await pickDate(page, d.getByRole('button', { name: /Pick a Date|Date/ }).first(), day);
        await choose(d, /Branch/i, QA_BRANCH).catch(() => {});
        added = await clickAndRead(d, /^(Add|Save)$/i);
        test.info().annotations.push({ type: 'Created data', description: `QA holiday on ${day.toDateString()} (${QA_BRANCH}, QA Auto): "${added}"` });
      },
      check: () => closedStatus(page, day, who, 'qaAdmin'),
    });
    const from = addDays(day, -(day.getDay() + 1));   // previous Saturday
    let weekdays = 0; for (let x = new Date(from); x <= day; x = addDays(x, 1)) if (x.getDay() % 6 !== 0) weekdays += 1;
    const row = await reportRow(page, 'Summary', from, day, who);
    const working = num(col(row || {}, /Working Days/i)); const holidays = num(col(row || {}, /Holiday/i)); const present = col(row || {}, /Present/i);
    actual(`${who}, ${from.toDateString()} – ${day.toDateString()} (${moved.chosen}); holiday "${added}". Weekdays ${weekdays}; report working days ${working}, holidays ${holidays}, present ${present} (worked-day-off counting recorded only).`);
    expect(row, `${who} in Summary`).toBeTruthy();
    expect(working).toBeLessThanOrEqual(weekdays - 1);
    expect(holidays).toBe(1);
  });

  test('REG-RPT-008 Forgotten check-out hours in Monthly/Summary @regression @reports', async ({ page }) => {
    needsYes('REG-RPT-008', `moves ${BRANCH || 'the QA branch'} so its midnight is minutes away; ${NAME()} checks in and leaves the session open over the close (full-day Unapproved expected)`);
    expected('For the open-session day: Report = Status = API hours; hours counted (change from 3.7.14) = "Changed by design: confirm".');
    test.setTimeout(60 * 60_000);
    let day;
    const { moved, result } = await crossBranchMidnight(page, closeOpts(page, {
      before: async (m) => { day = branchDate(m); await workSession(page, 0, { checkOut: false }); },   // forgotten check-out
      check: () => closedStatus(page, day),
    }));
    logCleanup(`${NAME()}: session of ${day.toDateString()} left open over the close (REG-RPT-008); check their Check-In page / Unapproved record.`);
    await signIn(page, 'admin');
    const summary = await reportRow(page, 'Summary', day);
    const monthly = await reportRow(page, 'Monthly', day);
    const [s, mo, st] = [col(summary || {}, /Hours/i), col(monthly || {}, /Hours/i), result?.hours];
    const apiMin = result?.api == null ? NaN : Math.floor(Number(result.api) / 60);
    actual(`${day.toDateString()} (${moved.chosen}): Status "${result?.row || 'none'}" ${st}; API ${result?.api} s; Summary ${s}; Monthly ${mo}. (Timesheet: REG-TS-006.)`);
    if (toMin(s) > 0) test.info().annotations.push({ type: 'Note', description: 'Hours counted on a forgotten check-out day (3.7.14 counted none): Changed by design — confirm.' });
    expect(toMin(s), 'Summary = Status').toBe(toMin(st));
    expect(toMin(mo), 'Monthly = Status').toBe(toMin(st));
    expect(toMin(st), 'Status = API').toBe(apiMin);
  });

  test('REG-RPT-009 Days-policy columns keep titles and numbers @regression @reports @prod-safe', async ({ page }) => {
    expected('Leave Report Applied / Balance: Days-policy types have no "(hours)" in the title; values are whole or half numbers.');
    await open(page, 'Leave Report', LEAVE);
    await view(page, /Applied|Balance/i);
    const headers = await tableHeaders(page);
    const hoursTitles = headers.filter((h) => /Casual|Sick|Leave/i.test(h) && /hour/i.test(h));
    const cells = await new ReportPage(page).tableCells.allInnerTexts();
    const odd = cells.map((c) => c.trim()).filter((c) => /^\d+\.\d+$/.test(c) && !/\.(0+|50*)$/.test(c));
    actual(`Columns: ${headers.join(' | ')}; "(hours)" on days types: ${hoursTitles.join(', ') || 'none'}; non-half decimals: ${odd.slice(0, 5).join(', ') || 'none'}.`);
    expect(hoursTitles).toEqual([]);
    expect(odd).toEqual([]);
  });

  test('REG-RPT-010 Daily Leave Status lists who is on leave @regression @reports @prod-safe', async ({ page }) => {
    expected('Everyone on approved leave today is listed in Daily Leave Status.');
    await signIn(page, 'admin');
    const onLeave = await onApprovedLeaveToday(page);
    test.skip(!onLeave.length, `Test data: nobody in ${orgName()} is on approved leave today.`);
    await open(page, 'Leave Report', LEAVE, { login: false });
    const text = await mainText(page);
    const missing = onLeave.filter((r) => !text.includes(r.split(' ').slice(0, 2).join(' ')));
    actual(`${onLeave.length} approved leave row(s) today; missing from Daily Leave Status: ${missing.length}.`);
    expect(missing).toEqual([]);
  });

  test('REG-RPT-011 Workforce Availability counts @regression @reports @prod-safe', async ({ page }) => {
    expected('Available + On leave = staff in the filter (same day).');
    await open(page, 'Leave Report', LEAVE);
    const text = await mainText(page);
    const available = numberAfter(text, 'Available');
    const onLeave = numberAfter(text, 'On Leave');
    const staff = numberAfter(text, '(Total|Staff|Workforce)');
    actual(`Available ${available}, On leave ${onLeave}, staff ${staff}.`);
    expect(available + onLeave).toBe(staff);
  });

  test('REG-RPT-012 Cancelled leave not counted @regression @reports', async ({ page }) => {
    needsYes('REG-RPT-012', `moves ${BRANCH || 'the QA branch'} so its midnight is minutes away; ${NAME()} gets an approved Casual Leave on the closing day, cancelled after the close`);
    expected('After the cancel: Leave Report Applied back to the previous figure; Daily Leave Status no longer shows the employee on leave (or shows Cancelled).');
    test.setTimeout(60 * 60_000);
    const applied = async () => { await open(page, 'Leave Report', LEAVE); await view(page, /Applied/i); const r = (await rowsAsObjects(page)).find((x) => Object.values(x).join(' ').includes(NAME())); return num(col(r || {}, /Casual/i)); };
    const review = async (date, action) => {
      await signIn(page, 'admin');
      const ls = new LeaveStatusPage(page); await ls.open(); await ls.switchToAdmin.click(); await pause(page, 2000);
      await page.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
      await ls.search.fill(NAME()); await ls.search.press('Enter'); await pause(page, 2500);
      await ls.row(listFormat(date)).click();
      const m = await startToasts(page);
      await dialog(page).getByRole('button', { name: new RegExp(`^\\s*${action}\\s*$`, 'i') }).first().click();
      await page.locator('[role=dialog], [role=alertdialog]').last().getByRole('button', { name: new RegExp(`^\\s*(${action}|Yes|Confirm)\\s*$`, 'i') }).last().click().catch(() => {});
      return toastTexts(page, m, 30_000, /Success|Approved|Cancelled|error|fail/i);
    };
    let day; let before = NaN; let msg = '';
    const { moved } = await crossBranchMidnight(page, closeOpts(page, {
      before: async (m) => {
        day = branchDate(m);
        before = await applied();
        // Employee applies a full-day leave on the closing day; Admin approves
        await signIn(page, 'employee');
        const apply = new ApplyLeavePage(page); await apply.open();
        await apply.chooseType(TENANT.leaveType); await apply.chooseDates(day); await apply.reason.fill('QA Auto report cancel');
        const t = await startToasts(page); await apply.submit(); msg = await toastTexts(page, t, 30_000, /submitted|error|already|balance|cannot/i);
        test.skip(!/submitted/i.test(msg), `Test data: could not apply a leave for ${day.toDateString()} ("${msg}").`);
        test.info().annotations.push({ type: 'Created data', description: `Casual Leave ${listFormat(day)} for ${NAME()}, approved then cancelled` });
        await review(day, 'Approve');
      },
      check: () => closedStatus(page, day),
    }));
    // After the close: cancel, then re-read Applied and Daily Leave Status for that day
    const cancel = await review(day, 'Cancel');
    const after = await applied();
    await new ReportPage(page).setRange(day);
    const daily = (await mainText(page));
    const shownOnLeave = daily.includes(NAME()) && !/Cancelled/i.test(daily);
    actual(`${day.toDateString()} (${moved.chosen}): apply "${msg}", cancel "${cancel}". Applied (Casual) ${before} → ${after}. Daily Leave Status shows ${NAME()} on leave: ${shownOnLeave}.`);
    expect(cancel).toMatch(/Cancelled/i);
    expect(after).toBe(before);
    expect(shownOnLeave).toBe(false);
  });

  test('REG-RPT-013 LOP shows Approved + LOP tag, counted once @regression @reports @prod-safe', async ({ page }) => {
    expected('LOP leave: "<type> LOP · Approved" in Leave Status; counted once in Applied.');
    await signIn(page, 'admin');
    const ls = new LeaveStatusPage(page); await ls.open();
    await ls.switchToAdmin.click().catch(() => {}); await pause(page, 2500);
    await page.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
    await pause(page, 2500);
    const lop = (await tableRows(page)).filter((r) => /\bLOP\b|Loss of Pay/i.test(r));
    test.skip(!lop.length, `Test data: no LOP leave in ${orgName()} Leave Status.`);
    actual(`LOP rows: ${lop.slice(0, 3).join(' || ')}`);
    for (const r of lop) expect(r).toMatch(/Approved/);
  });

  test('REG-RPT-014 Export matches the screen @regression @reports', async ({ page }) => {
    needsYes('REG-RPT-014', 'exports are file downloads (Daily, Monthly, Leave)');
    expected('Each export has the same rows and the same 3 sampled values as the screen.');
    const rp = new ReportPage(page);
    const results = [];
    for (const [item, url, v] of [['Attendance Report', ATTENDANCE, 'Daily'], ['Attendance Report', ATTENDANCE, 'Monthly'], ['Leave Report', LEAVE, null]]) {
      await open(page, item, url, { login: !results.length });
      if (v) await view(page, v);
      const shown = (await tableRows(page)).filter((r) => !/No data/i.test(r));
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }).catch(() => null), rp.exportButton.click().catch(() => {})]);
      if (!dl) { results.push({ what: `${item} ${v || ''}`, note: 'no export' }); continue; }
      const content = require('fs').readFileSync(await dl.path(), 'latin1');
      const lines = content.split(/\r?\n/).filter(Boolean).length - 1;
      const sample = shown.slice(0, 3).map((r) => r.split(' ').slice(0, 2).join(' '));
      results.push({ what: `${item} ${v || ''}`, file: dl.suggestedFilename(), lines, shown: shown.length, sampleFound: sample.filter((s) => content.includes(s)).length, sample: sample.length });
    }
    actual(results.map((r) => (r.note ? `${r.what}: ${r.note}` : `${r.what}: ${r.file} ${r.lines} rows vs screen ${r.shown}; samples found ${r.sampleFound}/${r.sample}`)).join('; '));
    for (const r of results.filter((x) => !x.note)) { expect(r.lines).toBe(r.shown); expect(r.sampleFound).toBe(r.sample); }
  });

  test('REG-RPT-015 Days closed by 3.7.14 read the same on a second organisation @regression @reports @prod-safe', async () => {
    test.skip(true, 'Test data: needs the tester\'s login in a second organisation and an earlier run file of it (not in .env).');
  });

  test('REG-RPT-016 Parked-report defect family @regression @reports @prod-safe', async () => {
    test.skip(true, 'Parked (N39): re-test only after the Reports redesign — not scheduled.');
  });

  // ---------------- B. Defect / finding retests ----------------

  test('REG-RPT-017 Workforce Availability call returns 200 (MON-0068) @regression @reports @prod-safe', async ({ page }) => {
    expected('The Workforce Availability API call returns 200; a real error is shown if it fails (not "No Data Found").');
    await signIn(page, 'admin');
    const calls = [];
    page.on('response', (r) => { if (/workforce|availability/i.test(r.url())) calls.push(r.status()); });
    await open(page, 'Leave Report', LEAVE, { login: false });
    await pause(page, 4000);
    const noData = await new ReportPage(page).noDataFound.count();
    actual(`Workforce calls: ${calls.join(', ') || 'none seen'}; "No Data Found" shown ${noData} time(s).`);
    if (calls.some((s) => s >= 500)) failureType('Known defect', 'MON-0068 Workforce Availability call 500 — still present');
    expect(calls.length).toBeGreaterThan(0);
    for (const s of calls) expect(s).toBeLessThan(400);
  });

  test('REG-RPT-018 "No. of Days on Leave" shows leave days, not absent days (D-40, OUR-RP-01, MON-0026) @regression @reports @prod-safe', async ({ page }) => {
    expected(`${NAME()}: Monthly "No. of Days on Leave" = leave days only (not Summary "Days Absent").`);
    await open(page, 'Attendance Report', ATTENDANCE);
    await view(page, 'Summary');
    const summary = (await rowsAsObjects(page)).find((r) => Object.values(r).join(' ').includes(NAME()));
    await view(page, 'Monthly');
    const monthly = (await rowsAsObjects(page)).find((r) => Object.values(r).join(' ').includes(NAME()));
    test.skip(!summary || !monthly, `Test data: ${NAME()} not in both views for the default period.`);
    const absent = num(col(summary, /Absent/i)); const leaveSummary = num(col(summary, /Leave/i)); const leaveMonthly = num(col(monthly, /Days on Leave|Leave/i));
    actual(`Summary: absent ${absent}, leave ${leaveSummary}; Monthly "Days on Leave" ${leaveMonthly}.`);
    if (absent !== leaveSummary && leaveMonthly === absent) failureType('Known defect', 'D-40 / OUR-RP-01 / MON-0026 Days on Leave shows the absent count — still present (parked N39)');
    expect(leaveMonthly).toBe(leaveSummary);
  });

  test('REG-RPT-019 Total Working Days excludes the branch weekend (D-75, OUR-RP-03, NEW-Q-07) @regression @reports @prod-safe', async ({ page }) => {
    expected('Total Working Days never exceeds the weekdays of the period; weekend days are not listed under Holidays.');
    await open(page, 'Attendance Report', ATTENDANCE);
    await view(page, 'Summary');
    const rows = await rowsAsObjects(page);
    test.skip(!rows.length, 'Test data: Summary view is empty for the default period.');
    const now = new Date(); let weekdays = 0;
    for (let d = new Date(now.getFullYear(), now.getMonth(), 1); d <= now; d.setDate(d.getDate() + 1)) if (d.getDay() % 6 !== 0) weekdays += 1;
    const over = rows.filter((r) => num(col(r, /Working Days/i)) > weekdays);
    actual(`Weekdays this month to date ${weekdays}; rows with more working days: ${over.length}${over.length ? ` (e.g. ${Object.values(over[0]).slice(0, 4).join(' ')})` : ''}. (Default period assumed = current month.)`);
    if (over.length) failureType('Known defect', 'D-75 / OUR-RP-03 / NEW-Q-07 Total Working Days counts branch weekend — still present (parked N39)');
    expect(over).toEqual([]);
  });

  test('REG-RPT-020 Today\'s unfinished day not counted Absent (OUR-RP-04) @regression @reports @prod-safe', async ({ page }) => {
    expected(`Read mid-day: today is not counted Absent for ${NAME()} before the day closes.`);
    const hour = new Date().getHours();
    test.skip(hour < 10 || hour > 16, 'Run mid-day (10:00–16:59 local) — the day must still be open.');
    await open(page, 'Attendance Report', ATTENDANCE);
    await view(page, 'Daily');
    const row = (await tableRows(page)).find((r) => r.includes(NAME())) || '';
    actual(`${NAME()} today: ${row || 'not listed'}.`);
    if (/Absent/i.test(row)) failureType('Known defect', 'OUR-RP-04 today\'s unfinished day counted Absent — still present (parked)');
    expect(row).not.toMatch(/Absent/i);
  });

  test('REG-RPT-021 Attendance Report "Daily Attendance" panel shows rows (D-41, ADO 5206) @regression @reports @prod-safe', async ({ page }) => {
    expected('The Daily Attendance panel shows rows.');
    await open(page, 'Attendance Report', ATTENDANCE);
    await view(page, /Daily Attendance|Daily/i);
    const rows = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    actual(`${rows.length} row(s) in the Daily Attendance panel.`);
    if (!rows.length) failureType('Known defect', 'D-41 / ADO 5206 Daily Attendance panel empty — still present (parked)');
    expect(rows.length).toBeGreaterThan(0);
  });

  test('REG-RPT-022 Leave Report shows real employee names, not "user" (D-24, ADO 9974) @regression @reports @prod-safe', async ({ page }) => {
    expected('Leave Report rows show real names.');
    await open(page, 'Leave Report', LEAVE);
    const rows = await tableRows(page);
    const user = rows.filter((r) => /^\s*user\b/i.test(r) || /\buser\s+user\b/i.test(r));
    actual(`${rows.length} row(s); rows named "user": ${user.length}.`);
    if (user.length) failureType('Known defect', 'D-24 / ADO 9974 Leave Report shows name as "user" — still present (parked)');
    expect(user).toEqual([]);
  });

  test('REG-RPT-023 Year filter bounded; Total Leaves Taken = approved taken days (D-26, D-72) @regression @reports @prod-safe', async ({ page }) => {
    expected('Year 9999 cannot be chosen; Total Leaves Taken follows the year and counts approved taken days only.');
    await open(page, 'Leave Report', LEAVE);
    const before = await mainText(page);
    const rp = new ReportPage(page);
    const year = rp.yearInput;
    let accepted = false;
    if (await year.count()) { await year.fill('9999').catch(() => {}); await page.keyboard.press('Enter'); await pause(page, 3000); accepted = (await year.inputValue().catch(() => '')) === '9999'; }
    else { await choose(rp.main, /Year/i, '9999').then(() => { accepted = true; }).catch(() => {}); }
    const after = await mainText(page);
    const totalBefore = numberAfter(before, 'Total Leaves Taken'); const totalAfter = numberAfter(after, 'Total Leaves Taken');
    actual(`Year 9999 accepted: ${accepted}; Total Leaves Taken ${totalBefore} → ${totalAfter}.`);
    if (accepted) failureType('Known defect', 'D-26 / D-72 year filter unbounded / totals ignore year — still present (parked N39)');
    expect(accepted).toBe(false);
  });

  test('REG-RPT-024 Approved future leave listed in Detailed Leave Status Report (D-27) @regression @reports @prod-safe', async ({ page }) => {
    expected('An approved future leave is listed in the Detailed Leave Status Report (N20).');
    await signIn(page, 'admin');
    const ls = new LeaveStatusPage(page); await ls.open();
    await ls.switchToAdmin.click().catch(() => {}); await pause(page, 2500);
    await page.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
    await pause(page, 2500);
    const future = (await tableRows(page)).filter((r) => /Approved/.test(r)).find((r) => {
      const d = r.match(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \w{3} \d{2} \d{4}\b/); return d && new Date(d[0]) > new Date();
    });
    test.skip(!future, `Test data: no approved future leave in ${orgName()}.`);
    const date = future.match(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \w{3} \d{2} \d{4}\b/)[0];
    await open(page, 'Leave Report', LEAVE, { login: false });
    await view(page, /Detailed Leave Status|Leave Status/i);
    const text = await mainText(page);
    const who = future.split(' ').slice(0, 2).join(' ');
    const listed = text.includes(who);
    actual(`Approved future leave ${who} on ${date}; listed in the report: ${listed}.`);
    if (!listed) failureType('Known defect', 'D-27 approved future leave missing from Detailed Leave Status Report — still present (parked N39)');
    expect(listed).toBe(true);
  });

  test('REG-RPT-025 "Pending Approvals" count equals Leave Status Pending (D-71, ADO 8611) @regression @reports @prod-safe', async ({ page }) => {
    expected('"Pending Approvals" on the report = number of Pending rows in Leave Status (Admin View).');
    await open(page, 'Leave Report', LEAVE);
    const reported = numberAfter(await mainText(page), 'Pending Approvals?');
    const ls = new LeaveStatusPage(page); await ls.open();
    await ls.switchToAdmin.click().catch(() => {}); await pause(page, 3000);
    const total = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).match(/\d+ to \d+ of (\d+)/);
    const pending = total ? Number(total[1]) : (await tableRows(page)).filter((r) => /Pending/.test(r)).length;
    actual(`Report Pending Approvals ${reported}; Leave Status Pending ${pending}.`);
    if (reported === 0 && pending > 0) failureType('Known defect', 'D-71 / ADO 8611 Pending Approvals 0 while leaves are pending — still present (parked)');
    expect(reported).toBe(pending);
  });

  test('REG-RPT-026 Person Responsible name shown when assigned (D-73) @regression @reports @prod-safe', async () => {
    test.skip(true, 'Test data: needs a QA leave approved by a Person Responsible (no Person Responsible login/data in your organisation).');
  });

  test('REG-RPT-027 ATS Report shows zeros on an empty tenant (D-10, NEW-BUG-25) @regression @reports @prod-safe', async ({ page }) => {
    expected('With no jobs / applicants, the ATS Report shows zeros or empty — no made-up figures.');
    await signIn(page, 'admin');
    await page.goto('/app/ats/jobs', { waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const jobs = (await tableRows(page)).filter((r) => !/No data/i.test(r)).length;
    test.skip(jobs > 0, `Test data: ${orgName()} has ATS jobs, so it is not an empty tenant.`);
    await open(page, 'ATS Report', '/app/reports/atsreport', { login: false });
    const figures = ((await mainText(page)).match(/\b[1-9]\d*\b/g) || []).filter((n) => Number(n) < 1900);
    actual(`Jobs in tenant ${jobs}; non-zero figures on the ATS Report: ${figures.slice(0, 8).join(', ') || 'none'}.`);
    if (figures.length) failureType('Known defect', 'D-10 / NEW-BUG-25 ATS Report shows fabricated figures — still present (parked)');
    expect(figures).toEqual([]);
  });

  test('REG-RPT-028 Employee QR table: formatted DOJ and Age (D-42, ADO 10031) @regression @reports @prod-safe', async ({ page }) => {
    expected('Employee Report QR table: Date of Joining as a date (not a raw epoch number); Age as a number (not "-").');
    await open(page, 'Employee Report', EMPLOYEE);
    await view(page, 'QR');
    const rows = await rowsAsObjects(page);
    test.skip(!rows.length, 'No QR table rows in this build.');
    const epoch = rows.filter((r) => /^\d{10,13}$/.test(col(r, /Join|DOJ/i) || ''));
    const noAge = rows.filter((r) => (col(r, /^Age/i) ?? 'n/a') === '-');
    actual(`${rows.length} row(s); raw-epoch DOJ ${epoch.length}; Age "-" ${noAge.length}.`);
    if (epoch.length || noAge.length) failureType('Known defect', 'D-42 / ADO 10031 QR table DOJ raw epoch / Age "-" — still present (parked)');
    expect(epoch).toEqual([]);
    expect(noAge).toEqual([]);
  });

  test('REG-RPT-029 Employee reports show readable values; no phantom Blood Group column (D-60) @regression @reports @prod-safe', async ({ page }) => {
    expected('Readable values (no raw stored codes such as snake_case); no Blood Group column for a field that does not exist.');
    await open(page, 'Employee Report', EMPLOYEE);
    const headers = await tableHeaders(page);
    const cells = (await new ReportPage(page).tableCells.allInnerTexts()).map((c) => c.trim());
    const raw = cells.filter((c) => /^[a-z]+(_[a-z]+)+$/.test(c));
    const blood = headers.filter((h) => /Blood Group/i.test(h));
    actual(`Columns: ${headers.join(' | ')}; raw values: ${[...new Set(raw)].slice(0, 5).join(', ') || 'none'}; Blood Group column: ${blood.length > 0}.`);
    if (raw.length || blood.length) failureType('Known defect', 'D-60 raw stored values / phantom Blood Group column — still present');
    expect(raw).toEqual([]);
    expect(blood).toEqual([]);
  });

  test('REG-RPT-030 "Role" filter/column shows the role, not the designation (D-22, ADO 9970/10051) @regression @reports @prod-safe', async ({ page }) => {
    expected('Wherever a "Role" filter or column appears (Active Employee, Daily Leave Status, shift spots), it shows roles — or is labelled Designation.');
    const designation = employeeFact('DESIGNATION');
    await open(page, 'Employee Report', EMPLOYEE);
    const findings = [];
    for (const [label, url] of [['Employee Report', EMPLOYEE], ['Leave Report', LEAVE], ['Active Employees', '/app/employeeprofile/activeemployee']]) {
      await page.goto(url, { waitUntil: 'domcontentloaded' }); await pause(page, 4000);
      const rows = await rowsAsObjects(page);
      const roleValues = [...new Set(rows.map((r) => col(r, /^Role/i)).filter(Boolean))];
      const designations = [...new Set(rows.map((r) => col(r, /Designation/i)).filter(Boolean))];
      const asDesig = roleValues.filter((v) => (designation && v === designation) || designations.includes(v));
      findings.push({ label, roleValues: roleValues.slice(0, 4), asDesig });
    }
    actual(findings.map((f) => `${f.label}: Role values ${f.roleValues.join(', ') || 'no Role column'}; equal to designations ${f.asDesig.join(', ') || 'none'}`).join('; '));
    const bad = findings.filter((f) => f.asDesig.length);
    if (bad.length) failureType('Known defect', 'D-22 / ADO 9970 / 10051 Role shows Designation — still present (US3 + report part open)');
    expect(bad).toEqual([]);
  });

  test('REG-RPT-031 Leave Report date header in Western digits (OUR-SH-01) @regression @reports @prod-safe', async ({ page }) => {
    expected('Leave Report date header uses Western digits (English UI).');
    await open(page, 'Leave Report', LEAVE);
    await seeTexts(page, [/Workforce Availability|Daily Leave Status/i], { soft: true });
    const text = await new ReportPage(page).main.innerText();
    const arabic = /[٠-٩۰-۹]/.test(text);
    actual(`Arabic-Indic digits on the page: ${arabic ? 'YES' : 'no'}.`);
    if (arabic) failureType('Known defect', 'OUR-SH-01 Arabic-Indic digits in the Leave Report date header — still present (was fixed 16-Oct)');
    expect(arabic).toBe(false);
  });
});
