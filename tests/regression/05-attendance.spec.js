// ------------------------------------------------------------------
// REGRESSION — 5. Attendance (REG-ATT-001…063), approved 28-Nov-2026,
// Obsidian/Automation/TestCases/Regression/Regression_Test_Cases_v0.1.md § 5 (parts A and B).
// Part C (master workbook TC-CHK / TC-RAT / TC-LUN) is NOT automated here.
// Added, not yet run.
//
// Who:  your organisation's Admin ('admin') + the Run-as employee ('employee').
//       Cases written for a "QA employee" (Remote job type, Variable two-shift, …) use an extra
//       login from .env (<ENV>_QAREMOTE_USER / _PASSWORD etc.); without it they skip as test data.
// Today: "today" = the branch's date (branch time zones are moved for shift tests), so reads try
//       today, +1 and −1 like SMK-ATT-04.
// Check-in outside the employee's window ("Too early to check in…") = test-data skip (press()).
// Uploads: US13 answers POST /v4/upload with 504 from the automation computer (environment issue);
//       every upload case records that with failureType('Environment issue', …).
// Uploads REPLACE the day's punches (MON-0061), so each upload case uses its own past weekday.
// Midnight / auto check-out cases (003-005, 008, 012, 013, 015-021, 027, 036, 037, 039, 040, 058) are
//       AUTOMATED with the tester's +T method (23-Nov): the Admin moves QA branch <ENV>_EMPLOYEE_BRANCH to a
//       time zone whose midnight is minutes away, the day's actions run (the Run-as employee may check in from 22:45
//       branch time), the result is read after the close (utils/timeTravel.js crossBranchMidnight; every
//       zone move is logged in Cleanup_Pending.md). They ALWAYS need a yes. The 12 AM engine is being
//       changed (tester 19-Nov): their verdicts may change. 027 / 058 may close twice; the 2nd zone move
//       can land on a date that already closed once (helper limitation).
//       Org settings they expect (Auto check-out ON/OFF, Night shifts OFF) are set by the tester first.
//       Optional .env: REG_ATT_HOLIDAY_DATE (015, YYYY-MM-DD; skips without), REG_ATT_EMP_SHIFT_END
//       (default 00:30), REG_ATT_AUTO_GRACE_MIN (default 2), REG_ATT_017_MINUTES (default 90).
// REG-ATT-029 (tablet) stays manual.
// "needs yes" cases run only with REGRESSION_YES=<ID> (or "all") for that run.
// ------------------------------------------------------------------
const fs = require('fs');
const zlib = require('zlib');
const { test, expect, expected, actual, failureType, signIn, openMenu, seeTexts, tableHeaders, tableRows, needsYes, manualOnly, startToasts, toastTexts, dialog } = require('../../utils/sanity');
const { CheckInPage, TodaysAttendancePage, AttendanceStatusPage } = require('../../pages/AttendancePages');
const { LeaveStatusPage, ApplyLeavePage } = require('../../pages/LeavePages');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { pickDate, addDays, isWeekday, listFormat } = require('../../utils/datePicker');
const { readState, saveState } = require('../../utils/runState');
const { employeeFact, hasAccount, envKey, needEmployee } = require('../../config/environments');

// The Run-as employee's name (no fallback to anyone's name): a test that needs it skips as a test-data issue when it is missing.
const NAME = () => needEmployee('NAME', 'attendance rows are found by it');
const BRANCH = employeeFact('BRANCH');
const S = 'regression-attendance';
let TYPE = '';   // a leave type the Run-as Employee holds a balance in: the organisation's own (Test Data "Leave type", else found / created) - never a fixed name (2-Dec-2026)
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)
useTenantLeaveTypes(test, 1, ([t]) => { TYPE = t; });
const ZONE = `moves QA branch ${BRANCH || '<ENV>_EMPLOYEE_BRANCH'} time zone so its midnight is minutes away`;
const SHIFT_END = process.env.REG_ATT_EMP_SHIFT_END || '00:30';     // the Run-as employee's working hours end (e.g. 23:00–00:30)
const GRACE = Number(process.env.REG_ATT_AUTO_GRACE_MIN || 2);
const { crossBranchMidnight } = require('../../utils/timeTravel');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

// ---------------- small helpers (dates, times, files) ----------------

const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const pad = (n) => String(n).padStart(2, '0');
/** DD/MM/YY, as the upload instructions ask. */
const ddmmyy = (d) => [d.getDate(), d.getMonth() + 1, d.getFullYear() % 100].map(pad).join('/');
/** "HH:MM:SS" from minutes after midnight. */
const hhmmss = (min) => `${pad(Math.floor(min / 60) % 24)}:${pad(Math.floor(min % 60))}:00`;
const HEADER = 'Date,Employee Name,Employee ID,Check-In,Check-Out';

/** The k-th weekday before (today − 2). Each upload case uses its own k so uploads don't replace each other. */
function pastWeekday(k) {
  let d = addDays(today(), -2); let found = 0;
  for (;;) { if (isWeekday(d) && ++found === k) return d; d = addDays(d, -1); }
}

/** Minutes after midnight of the first time in a text ("07:20 PM", "19:20", "19:20:05"); null if none. */
function firstMinutes(text) {
  const m = String(text).match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?/i);
  if (!m) return null;
  let h = Number(m[1]);
  if (m[3]) { h %= 12; if (/PM/i.test(m[3])) h += 12; }
  return h * 60 + Number(m[2]);
}

/** Offset in minutes from a zone label such as "GMT+1", "GMT+05:30", "UTC-4"; null if none. */
function zoneOffset(text) {
  const m = String(text).match(/(?:GMT|UTC)\s*([+-])\s*(\d{1,2})(?::?(\d{2}))?/i);
  return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] || 0)) : null;
}

/** The branch clock right now (minutes after midnight) for a zone offset. */
function branchMinutes(offset) {
  const d = new Date(Date.now() + offset * 60_000);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
}
const minuteGap = (a, b) => { const d = Math.abs(a - b) % 1440; return Math.min(d, 1440 - d); };

/** "00:30" / "00:30:00" / "1:05" → minutes (duration). */
function durationMinutes(text) {
  const m = String(text).match(/(\d{1,3}):(\d{2})(?::(\d{2}))?/);
  return m ? Number(m[1]) * 60 + Number(m[2]) + Number(m[3] || 0) / 60 : null;
}

/** Writes a small CSV into the test's output folder, attaches it and returns its path. */
function csv(name, lines) {
  const file = test.info().outputPath(name);
  fs.writeFileSync(file, lines.join('\r\n') + '\r\n');
  test.info().attachments.push({ name, path: file, contentType: 'text/csv' });
  return file;
}

/** Text of one file inside a .xlsx (zip), e.g. 'xl/sharedStrings.xml'. '' when not found. */
function zipEntryText(buf, entryName) {
  const sig = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
  let i = 0;
  while ((i = buf.indexOf(sig, i)) >= 0) {
    const method = buf.readUInt16LE(i + 8); const size = buf.readUInt32LE(i + 18);
    const nameLen = buf.readUInt16LE(i + 26); const extraLen = buf.readUInt16LE(i + 28);
    const name = buf.slice(i + 30, i + 30 + nameLen).toString();
    const start = i + 30 + nameLen + extraLen;
    if (name === entryName) {
      const data = buf.slice(start, size ? start + size : buf.length);
      try { return (method === 8 ? zlib.inflateRawSync(data) : data).toString('utf8'); } catch { return ''; }
    }
    i = start;
  }
  return '';
}

/** Records every API answer ≥ 400 while the test runs. */
function watchApiErrors(page) {
  const bad = [];
  page.on('response', (r) => {
    if (r.status() >= 400 && /\/v\d+\//.test(r.url())) bad.push(`${r.request().method()} ${new URL(r.url()).pathname.replace(/[0-9a-f-]{36}/g, '<id>')} → ${r.status()}`);
  });
  return bad;
}

// ---------------- helpers that use the app ----------------

/** Presses Check In / Check Out; a "too early" refusal becomes a test-data skip (as in sanity). */
async function press(page, button) {
  const ci = new CheckInPage(page);
  const r = await ci.press(button);
  if (/too early/i.test(r.serverMessage)) test.skip(true, `Test data: outside the employee's check-in window (${r.serverMessage}).`);
  return r;
}

/** Signs in with an extra login kept in .env (<ENV>_<ROLE>_USER / _PASSWORD), e.g. QAREMOTE. Skips (test data) when missing. */
async function signInAs(page, role, what) {
  test.skip(!hasAccount(role), `Test-data issue: no ${what} login (${envKey.toUpperCase()}_${role}_USER / _PASSWORD) in .env.`);
  if (page.url().startsWith('http') && await page.evaluate(() => !!localStorage.getItem('api-key')).catch(() => false)) {
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await page.context().clearCookies();
  }
  const prefix = `${envKey.toUpperCase()}_${role}_`;
  const login = new LoginPage(page); await login.open();
  await login.login(process.env[prefix + 'USER'], process.env[prefix + 'PASSWORD']);
  await new DashboardPage(page).waitUntilLoaded();
}

/** Reads an optional test-data value from .env (REG_…); skips the test (test data) when it is missing. */
function dataValue(key, what) {
  const v = process.env[key] || '';
  test.skip(!v, `Test-data issue: ${what} not set (${key} in .env).`);
  return v;
}

/** Employee ID of NAME() from Today's Attendance (it lists every employee). Admin must be signed in. */
async function employeeId(page) {
  const known = readState(S).employeeId;
  if (known) return known;
  const t = new TodaysAttendancePage(page); await t.open();
  const cells = await t.rowOf(NAME());
  const id = cells ? (cells[0] || '').trim() : '';
  test.skip(!id, `Test-data issue: ${NAME()} not found on Today's Attendance (Employee ID unknown).`);
  saveState(S, { employeeId: id });
  return id;
}

/** Attendance Status for a date range (optionally one employee): column headers + every row's cells (all pages). */
async function statusTable(page, from, to, name) {
  const s = new AttendanceStatusPage(page); await s.open();
  const pickers = () => page.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ });
  await pickDate(page, pickers().nth(0), from);
  await pickDate(page, pickers().nth(1), to);
  if (name) {
    await page.getByRole('combobox').first().click();
    await page.locator('[cmdk-item]').filter({ hasText: name }).first().click();
  }
  await s.filterButton.click();
  await pause(page, 4000);
  const headers = await tableHeaders(page);
  const rows = [];
  for (let p = 0; p < 30; p++) {
    const cells = await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((td) => td.innerText.replace(/\s+/g, ' ').trim())));
    rows.push(...cells.filter((c) => c.length > 1));
    const next = page.getByRole('button', { name: /next/i }).or(page.locator('button[aria-label*="next" i]')).first();
    if (!(await next.count()) || await next.isDisabled().catch(() => true)) break;
    await next.click(); await page.waitForTimeout(1500);
  }
  return { headers, rows };
}

/** Attendance Status for the branch's "today": tries today, +1, −1 (like SMK-ATT-04). */
async function statusBranchToday(page, name) {
  let found = { date: today(), headers: [], rows: [] };
  for (const shift of [0, 1, -1]) {
    const date = addDays(today(), shift);
    const t = await statusTable(page, date, date, name).catch(() => ({ headers: [], rows: [] }));
    found = { date, ...t };
    if (/\d{1,2}:\d{2}/.test(t.rows.map((r) => r.join(' ')).join(' '))) break;
  }
  return found;
}

/** Index of the first header matching a pattern (−1 when absent). */
const col = (headers, re) => headers.findIndex((h) => re.test(h));
/** The Hours cell of a row (column "Hours", else the last cell). */
const hoursOf = (headers, row) => { const i = col(headers, /Hours/i); return (i >= 0 ? row[i] : row[row.length - 1]) || ''; };

/** Uploads a file through Attendance Status › Upload Attendance for one date. A 504 is marked as an environment issue. */
async function uploadFile(page, file, date, branch = BRANCH) {
  test.skip(!branch, 'Test-data issue: <ENV>_EMPLOYEE_BRANCH missing in .env.');
  const s = new AttendanceStatusPage(page); await s.open();
  const r = await s.upload({ date, branch, file });
  if (r.status === 504) {
    failureType('Environment issue', 'POST /v4/upload 504 Gateway Time-out from this computer (same as SMK-ATT-05..08)');
    expect(r.status, 'upload reached the server').not.toBe(504);
  }
  test.info().annotations.push({ type: 'Created data', description: `Attendance upload for ${listFormat(date)} (${branch})` });
  return { ...r, msg: `${r.toast} ${r.rowError}`.trim(), statusPage: s };
}

/** Upload CSV rows for one date. */
async function uploadRows(page, name, rows, date, branch) {
  return uploadFile(page, csv(name, [HEADER, ...rows]), date, branch);
}

/** One self punch pair (check in, wait, check out) for the employee. Returns the UTC time of the check-in. */
async function selfPair(page, waitMs = 65_000) {
  await signIn(page, 'employee');
  const ci = new CheckInPage(page); await ci.open();
  if (await ci.state() === 'active') { await press(page, ci.checkOutButton); await ci.open(); }
  const at = Date.now();
  const a = await press(page, ci.checkInButton);
  if (waitMs) await page.waitForTimeout(waitMs);
  await ci.open();
  const b = await press(page, ci.checkOutButton);
  test.info().annotations.push({ type: 'Created data', description: `Check-in/out pair for ${NAME()}` });
  return { at, a, b };
}

/** Zone offset shown on Today's Attendance (admin signed in); null when no label. */
async function todaysZoneOffset(page) {
  const t = new TodaysAttendancePage(page); await t.open();
  return zoneOffset(await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))), body').first().innerText());
}

// ---------------- +T helpers (branch midnight minutes away; always behind needsYes) ----------------

/** crossBranchMidnight for the employee's branch: before() = the closing day's actions, check() polled after the close. */
function closeDay(page, opts) {
  return crossBranchMidnight(page, { branch: BRANCH, signInAdmin: () => signIn(page, 'admin'), ...opts });
}

/** Branch date at the zone move and the moment of its midnight (call first in before()). */
function branchClock(moved) {
  const l = new Date(Date.now() + moved.offset * 60_000);
  const day = new Date(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate());
  return { day, next: addDays(day, 1), offset: moved.offset, midnightAt: Date.now() + moved.midnightInMin * 60_000 };
}
const pastMidnight = (clock) => (Date.now() - clock.midnightAt) / 60_000;   // minutes after the branch's midnight
const isoDate = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const SHIFT_END_MIN = firstMinutes(SHIFT_END);

/** Every time in a text, in minutes after midnight. */
const allMinutes = (text) => [...String(text).matchAll(/\d{1,2}:\d{2}(?::\d{2})?\s*(?:AM|PM)?/gi)].map((m) => firstMinutes(m[0]));
const timeNear = (text, min, tol = 1) => allMinutes(text).some((x) => minuteGap(x, min) <= tol);

/** The employee's widget, with any open session closed first. */
async function freshWidget(page) {
  await signIn(page, 'employee');
  const ci = new CheckInPage(page); await ci.open();
  if (await ci.state() === 'active') { await press(page, ci.checkOutButton); await ci.open(); }
  return ci;
}

/** Employee checks in (session left open). */
async function checkInOnly(page) {
  const ci = await freshWidget(page);
  const r = await press(page, ci.checkInButton);
  test.info().annotations.push({ type: 'Created data', description: `Open check-in for ${NAME()}` });
  return { ci, r };
}

/** Tidy-up: checks the employee out if a session is still open (never fails the test). */
async function tidyCheckOut(page) {
  try {
    await signIn(page, 'employee'); const ci = new CheckInPage(page); await ci.open();
    if (await ci.state() === 'active') await ci.press(ci.checkOutButton);
  } catch { /* recorded by the Created-data note */ }
}

/** What the widget shows now (optionally after a reload): state, timer, date text, Check In enabled. */
async function widgetNow(page, reload) {
  const ci = new CheckInPage(page);
  if (reload) await ci.open();
  const text = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
  const date = (text.match(/\b\d{1,2}(?:st|nd|rd|th)?\s+[A-Z][a-z]+,?\s+\d{4}|[A-Z][a-z]{2,8},?\s+[A-Z][a-z]{2,8}\s+\d{1,2},?\s+\d{4}|\d{2}[/-]\d{2}[/-]\d{4}/) || [''])[0];
  return { state: await ci.state(), timer: (text.match(/\b\d{2}:\d{2}:\d{2}\b/) || [''])[0], date, inEnabled: await ci.checkInButton.isEnabled().catch(() => false), text };
}

/** Attendance Status of NAME() for one day: rows, joined text and the Hours label. */
async function statusFor(page, day) {
  const { headers, rows } = await statusTable(page, day, day, NAME()).catch(() => ({ headers: [], rows: [] }));
  const mine = rows.filter((r) => r.join(' ').includes(NAME()));
  return { rows: mine, text: mine.map((r) => r.join(' · ')).join(' || '), label: mine.length ? hoursOf(headers, mine[0]) : '' };
}

/** Leave Status › Admin View for NAME() (Pending chip removed so every status shows). */
async function openAdminView(page) {
  const ls = new LeaveStatusPage(page); await ls.open(); await ls.switchToAdmin.click(); await pause(page, 2000);
  await page.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
  await ls.search.fill(NAME()); await ls.search.press('Enter'); await pause(page, 2500);
  return ls;
}

/** Unapproved rows of NAME() (for one day when given). Admin signed in. */
async function unapprovedRows(page, day) {
  await openAdminView(page);
  return (await tableRows(page)).filter((r) => /Unapproved/.test(r) && r.includes(NAME()) && (!day || r.includes(listFormat(day))));
}

/** First Unapproved day of NAME(): { day, text } or null. */
async function pastUnapproved(page) {
  for (const text of await unapprovedRows(page)) {
    const m = text.match(/[A-Z][a-z]{2} [A-Z][a-z]{2} \d{2} \d{4}/); const n = text.match(/(\d{2})\/(\d{2})\/(\d{4})/);
    const day = m ? new Date(m[0]) : n ? new Date(+n[3], +n[2] - 1, +n[1]) : null;
    if (day) { day.setHours(0, 0, 0, 0); return { day, text }; }
  }
  return null;
}

/** Clicks a review action, answers its confirmation (leave type when asked), returns the toast. */
async function act(page, action, pickType) {
  const dlg = dialog(page);
  const mark = await startToasts(page);
  await dlg.getByRole('button', { name: new RegExp(`^\\s*${action}\\s*$`, 'i') }).first().click();
  await pause(page, 1000);
  const confirm = page.locator('[role=dialog], [role=alertdialog]').last();
  if (pickType) {
    await confirm.getByRole('combobox').first().click().catch(() => {});
    await page.locator('[cmdk-item], [role=option]').filter({ hasText: pickType }).first().click().catch(() => {});
  }
  await confirm.getByRole('button', { name: new RegExp(`^\\s*(${action}|Yes|Confirm)\\s*$`, 'i') }).last().click().catch(() => {});
  return toastTexts(page, mark, 30_000, /Success|Approved|error|fail/i);
}

/** Employee applies TYPE for one day (half = 'First Half' …); Admin approves it. Returns the approve toast. */
async function applyAndApprove(page, day, half = null) {
  await signIn(page, 'employee');
  const apply = new ApplyLeavePage(page); await apply.open();
  await apply.chooseType(TYPE); await apply.chooseDates(day);
  if (half) await page.getByText(half, { exact: true }).first().click();
  await apply.reason.fill('QA Auto +T attendance');
  const m = await startToasts(page); await apply.submit();
  const sub = await toastTexts(page, m, 30_000, /submitted|error|already|insufficient|balance|cannot/i);
  test.skip(!/submitted/i.test(sub), `Test data: could not apply ${TYPE} for ${listFormat(day)} ("${sub}").`);
  test.info().annotations.push({ type: 'Created data', description: `${TYPE}${half ? ` (${half})` : ''} ${listFormat(day)} for ${NAME()}, approved` });
  await signIn(page, 'admin');
  const ls = await openAdminView(page);
  await ls.row(listFormat(day), TYPE).click();
  return act(page, 'Approve');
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

/** Collects attendance API answers (GET …attendance…) so a day's record can be read (status, auto_checkout, overtime). */
function watchAttendanceApi(page) {
  const bodies = [];
  page.on('response', async (r) => {
    if (r.request().method() !== 'GET' || !/attendance/i.test(r.url())) return;
    const t = await r.text().catch(() => ''); if (/^[[{]/.test(t)) bodies.push(t);
  });
  return bodies;
}
/** Records with a "status" that mention NAME() and the day. */
function apiRecords(bodies, day) {
  const out = []; const iso = isoDate(day);
  const walk = (o) => {
    if (Array.isArray(o)) { o.forEach(walk); return; }
    if (!o || typeof o !== 'object') return;
    const s = JSON.stringify(o);
    if ('status' in o && s.includes(NAME()) && s.includes(iso) && s.length < 20_000) out.push(o);
    Object.values(o).forEach(walk);
  };
  for (const b of bodies) { try { walk(JSON.parse(b)); } catch { /* not JSON */ } }
  return out;
}
const overtimeOf = (recs) => recs.map((r) => (JSON.stringify(r).match(/"overtime[a-z_]*"\s*:\s*"?([1-9][^,}"]*)/i) || [])[1]).filter(Boolean);

test.describe('Regression › Attendance › A. Functional', () => {
  test.slow();

  test('REG-ATT-001 Check-In page unchanged for Fixed staff, switches OFF @regression @attendance @prod-safe', async ({ page }) => {
    expected('Same widget as 3.7.14 (timer, Check In / Check Out, CHECK-IN / CHECK-OUT TIME, Today\'s Attendance History); no shift wording; no API call ≥ 400.');
    const bad = watchApiErrors(page);
    await signIn(page, 'employee');
    const ci = new CheckInPage(page); await ci.open();
    await pause(page, 8000);   // re-check rule: look again after ≥ 8 s
    await seeTexts(page, [/Total Working Hours Today/i, /Check-?in Time/i, /Check-?out Time/i, "Today's Attendance History"]);
    const main = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').first().innerText().catch(() => '');
    const shiftWords = main.match(/[^\n]*\bshift\b[^\n]*/gi) || [];
    actual(`State ${await ci.state()}; shift wording: ${shiftWords.join(' | ') || 'none'}; API errors: ${bad.join(', ') || 'none'}.`);
    expect(shiftWords, 'no shift wording on the widget').toEqual([]);
    expect(bad, 'no API call answered ≥ 400').toEqual([]);
  });

  test('REG-ATT-002 Early check-in allowed when block-early is OFF @regression @attendance', async ({ page }) => {
    expected('Check In accepted with the normal toast; no refusal or shift-time message; Check Out after 1 min accepted.');
    const { at, a, b } = await selfPair(page);
    actual(`Checked in at ${new Date(at).toISOString()} (lead before working hours not forced; recorded): in "${a.toasts}" / server "${a.serverMessage}"; out "${b.toasts}".`);
    expect(a.toasts).toMatch(/successfully checked in/i);
    expect(`${a.toasts} ${a.serverMessage}`).not.toMatch(/shift starts|check in from/i);
    expect(b.toasts).toMatch(/successfully checked out/i);
  });

  test('REG-ATT-003 Several pairs add up, kept through the close @regression @attendance', async ({ page }) => {
    needsYes('REG-ATT-003', `${ZONE}; ${NAME()} makes 3 short check-in/out pairs on that day`);
    expected('Totals = Σ pairs; "+N" badge; all pairs kept after close.');
    test.setTimeout(60 * 60_000);
    let clock; let w = {}; let todays = '';
    const { result } = await closeDay(page, {
      minMinutes: 10,
      before: async (moved) => {
        clock = branchClock(moved);
        for (let i = 0; i < 3; i++) await selfPair(page);           // 1. three pairs of about 1 min
        w = await widgetNow(page, true);                              // 2. widget total + history
        w.history = await new CheckInPage(page).historyText();
        await signIn(page, 'admin');                                  // 3. Today's Attendance row ("+N")
        const t = new TodaysAttendancePage(page); await t.open();
        todays = ((await t.rowOf(NAME())) || []).join(' · ');
      },
      check: async () => {                                            // 4. after the close: Status row of the day
        await signIn(page, 'admin');
        const s = await statusFor(page, clock.day);
        return /^\d{1,2}:\d{2}/.test(s.label) ? s : null;
      },
    });
    const badge = Number((todays.match(/\+\s*(\d+)/) || [0, 0])[1]);
    const total = durationMinutes(w.timer || '');
    actual(`Widget total ${w.timer}; completed pairs ${(w.history.match(/Completed/g) || []).length}; Today's row: ${todays || 'not found'} (badge +${badge}); after close ${listFormat(clock.day)}: ${result ? `${result.text} (Hours ${result.label})` : 'no closed row'}.`);
    expect((w.history.match(/Completed/g) || []).length, 'pairs in the history').toBeGreaterThanOrEqual(3);
    expect(badge, '"+N" badge on Today\'s Attendance').toBeGreaterThanOrEqual(2);
    expect(result, 'Status row closed with hours').not.toBeNull();
    expect(Math.abs(durationMinutes(result.label) - total), 'Status hours = widget total (Σ pairs, ± 1 min)').toBeLessThanOrEqual(1);
  });

  test('REG-ATT-004 Open session not auto-closed when auto check-out is OFF @regression @attendance', async ({ page }) => {
    needsYes('REG-ATT-004', `${ZONE}; org setting Auto check-out must be OFF (set by the tester); ${NAME()}'s session stays open past their shift end ${SHIFT_END} + grace`);
    expected('Session still Active; no "· Auto"; no auto message.');
    test.setTimeout(90 * 60_000);
    let clock;
    const { result } = await closeDay(page, {
      minutes: SHIFT_END_MIN + GRACE + 20,
      before: async (moved) => { clock = branchClock(moved); await checkInOnly(page); },   // 1. check in, no check-out
      check: async () => {
        if (pastMidnight(clock) < SHIFT_END_MIN + GRACE + 2) return null;                  // 2. wait: shift end + grace
        await signIn(page, 'employee');
        const w = await widgetNow(page, true);                                              // 3. reload the widget
        w.history = await new CheckInPage(page).historyText();
        return w;
      },
    });
    await tidyCheckOut(page);
    actual(result ? `State ${result.state}; history: ${result.history.slice(0, 200)}` : 'not read');
    expect(result, 'widget read after shift end + grace').toBeTruthy();
    expect(result.state === 'active' || /\bActive\b/.test(result.history), 'session still Active').toBe(true);
    expect(result.text, 'no "· Auto" and no auto message').not.toMatch(/·\s*Auto|automatically/i);
  });

  test('REG-ATT-005 After branch midnight the widget starts a new day @regression @attendance', async ({ page }) => {
    needsYes('REG-ATT-005', `${ZONE}; ${NAME()}'s check-in is kept open across the branch's midnight`);
    expected('New date, 00:00:00, Check In enabled, same before and after reload.');
    test.setTimeout(60 * 60_000);
    let beforeDate = '';
    const { result } = await closeDay(page, {
      before: async () => { await checkInOnly(page); beforeDate = (await widgetNow(page, true)).date; },  // 1. open session, page left on the widget
      check: async () => ({ noReload: await widgetNow(page, false), reload: await widgetNow(page, true) }),  // 2. read without, then with reload
    });
    await tidyCheckOut(page);
    expect(result, 'widget read after the close').toBeTruthy();
    const show = (w) => `date "${w.date}", timer ${w.timer}, Check In ${w.inEnabled ? 'enabled' : 'disabled'}`;
    actual(`Before midnight date "${beforeDate}". After: without reload ${show(result.noReload)}; with reload ${show(result.reload)}.`);
    for (const w of [result.noReload, result.reload]) {
      expect(w.date, 'new date').not.toBe(beforeDate);
      expect(w.timer).toBe('00:00:00');
      expect(w.inEnabled, 'Check In enabled').toBe(true);
    }
    expect(result.noReload.date, 'same before and after reload').toBe(result.reload.date);
  });

  test('REG-ATT-006 Today\'s Attendance in branch clock with zone label @regression @attendance', async ({ page }) => {
    expected('Today\'s Attendance shows the check-in in the branch clock (IST − 5:30 + branch offset) with a zone label such as "GMT+1".');
    await signIn(page, 'employee');
    const ci = new CheckInPage(page); await ci.open();
    if (await ci.state() === 'active') { await press(page, ci.checkOutButton); await ci.open(); }
    const at = Date.now();
    await press(page, ci.checkInButton);
    test.info().annotations.push({ type: 'Created data', description: `Check-in for ${NAME()}` });
    await signIn(page, 'admin');
    const t = new TodaysAttendancePage(page); await t.open();
    const cells = await t.rowOf(NAME());
    const row = cells ? cells.join(' · ') : '';
    const offset = zoneOffset(row) ?? zoneOffset(await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))), body').first().innerText());
    const shownMin = firstMinutes(cells ? cells.slice(2).join(' ') : '');
    const expectMin = offset === null ? null : branchMinutes(offset) - Math.round((Date.now() - at) / 60_000);
    actual(`Row: ${row || 'not found'}; zone offset ${offset} min; shown ${shownMin === null ? 'none' : hhmmss(shownMin)}; branch clock at check-in ${expectMin === null ? '?' : hhmmss((expectMin + 1440) % 1440)}.`);
    // tidy up: check out again (≥ 1 min after the check-in)
    await page.waitForTimeout(Math.max(0, 65_000 - (Date.now() - at)));
    await signIn(page, 'employee');
    const ci2 = new CheckInPage(page); await ci2.open();
    await ci2.press(ci2.checkOutButton);
    expect(cells, `${NAME()} listed on Today's Attendance`).not.toBeNull();
    expect(offset, 'zone label such as GMT+1').not.toBeNull();
    expect(minuteGap(shownMin, (expectMin + 1440) % 1440), 'check-in shown in the branch clock (± 2 min)').toBeLessThanOrEqual(2);
  });

  test('REG-ATT-007 "+N" badge and check-out column with several sessions @regression @attendance @prod-safe', async ({ page }) => {
    expected('"+N" = sessions − 1; total = Σ; record which check-out shows.');
    await signIn(page, 'admin');
    const t = new TodaysAttendancePage(page); await t.open();
    const rows = await tableRows(page);
    const multi = rows.find((r) => /\+\s*\d+/.test(r));
    test.skip(!multi, 'Test data: no employee with ≥ 2 sessions on Today\'s Attendance right now.');
    const n = Number(multi.match(/\+\s*(\d+)/)[1]);
    actual(`Row: ${multi}; badge +${n}; check-out shown: ${(multi.match(/\d{1,2}:\d{2}\s*(AM|PM)?/gi) || []).slice(1).join(', ') || 'none'}.`);
    expect(n).toBeGreaterThanOrEqual(1);
    expect(multi).toMatch(/\d{1,2}:\d{2}/);
  });

  test('REG-ATT-008 Employee ID on Today\'s equals the record after the close @regression @attendance', async ({ page }) => {
    needsYes('REG-ATT-008', `${ZONE}; ${NAME()} checks in just after the branch's midnight`);
    expected('Same ID as the employee record (midnight sync rule, by design).');
    test.setTimeout(60 * 60_000);
    const { result } = await closeDay(page, {
      check: async () => {
        await signIn(page, 'employee');                                   // 1. next day: check in
        const ci = new CheckInPage(page); await ci.open();
        const r = await ci.press(ci.checkInButton);
        await signIn(page, 'admin');                                      // 2. ID on Today's Attendance
        const t = new TodaysAttendancePage(page); await t.open();
        const id = (((await t.rowOf(NAME())) || [])[0] || '').trim();
        const list = new EmployeeListPage(page); await list.open(); await list.searchFor(NAME());   // 3. ID on the employee record
        const record = (await page.locator('tbody tr').filter({ hasText: NAME() }).first().innerText().catch(() => '')).replace(/\s+/g, ' ');
        return { r, id, record };
      },
    });
    await page.waitForTimeout(65_000); await tidyCheckOut(page);
    expect(result, 'read after the close').toBeTruthy();
    actual(`Check-in "${result.r.toasts || result.r.serverMessage}"; Today's ID "${result.id}"; employee record: ${result.record || 'not found'}.`);
    expect(result.id, `${NAME()} on Today's Attendance`).not.toBe('');
    expect(result.record, 'same ID on the employee record').toContain(result.id);
  });

  test('REG-ATT-009 Attendance Status in branch clock, filtered by employee @regression @attendance @prod-safe', async ({ page }) => {
    expected(`Only ${NAME()}'s rows; times in the branch clock with a zone label; check-in equals Today's Attendance.`);
    await signIn(page, 'admin');
    const t = new TodaysAttendancePage(page); await t.open();
    const today_ = await t.rowOf(NAME());
    const st = await statusBranchToday(page, NAME());
    const texts = st.rows.map((r) => r.join(' · '));
    test.skip(!/\d{1,2}:\d{2}/.test(texts.join(' ')), `Test data: ${NAME()} has no punch today.`);
    const others = texts.filter((r) => !r.includes(NAME()));
    const a = firstMinutes(today_ ? today_.slice(2).join(' ') : ''); const b = firstMinutes(texts.join(' '));
    actual(`Status ${listFormat(st.date)}: ${texts.join(' || ')}; Today's: ${today_ ? today_.join(' · ') : 'none'}; other employees ${others.length}.`);
    expect(others).toEqual([]);
    expect(texts.join(' '), 'zone label on Status').toMatch(/GMT|UTC/i);
    expect(a, 'same check-in time on Status and Today\'s').toBe(b);
  });

  test('REG-ATT-010 Multi-day Status: one row per employee-day @regression @attendance @prod-safe', async ({ page }) => {
    expected('Each employee-day once for 16–23 Nov; Hours = Σ pairs; 3.7.14 labels kept on old days.');
    await signIn(page, 'admin');
    const { headers, rows } = await statusTable(page, new Date(2026, 10, 16), new Date(2026, 10, 23));
    const di = col(headers, /Date/i); const ii = col(headers, /Employee ID|Emp.*ID/i); const ni = col(headers, /Name/i);
    const keys = rows.map((r) => `${r[di]}|${r[ii >= 0 ? ii : ni]}`);
    const dupes = [...new Set(keys.filter((k, i) => keys.indexOf(k) !== i))];
    actual(`Columns ${headers.join(' | ')}; rows ${rows.length}; repeated employee-days: ${dupes.join(', ') || 'none'}.`);
    expect(rows.length, 'rows for the range').toBeGreaterThan(0);
    expect(dupes).toEqual([]);
  });

  test('REG-ATT-011 Status vocabulary for past days unchanged @regression @attendance @prod-safe', async ({ page }) => {
    expected('Only 3.7.14 labels on 1–22 Nov; no off_day / auto_checkout on Fixed staff in the API.');
    const api = [];
    page.on('response', async (r) => {
      if (r.request().method() === 'GET' && /attendance/i.test(r.url())) { const t = await r.text().catch(() => ''); if (/off_day|"auto_checkout"\s*:\s*true/i.test(t)) api.push(new URL(r.url()).pathname); }
    });
    await signIn(page, 'admin');
    const { headers, rows } = await statusTable(page, new Date(2026, 10, 1), new Date(2026, 10, 22));
    const known = /^(\d{1,2}:\d{2}(:\d{2})?|-|Missing punch|Weekend|Holiday|Unapproved leave|.*Leave.*)$/i;
    const labels = [...new Set(rows.map((r) => hoursOf(headers, r)))];
    const unknown = labels.filter((l) => !known.test(l));
    actual(`Labels: ${labels.join(', ')}; unknown: ${unknown.join(', ') || 'none'}; API answers with off_day / auto_checkout: ${api.join(', ') || 'none'}.`);
    expect(unknown).toEqual([]);
    expect(api).toEqual([]);
  });

  test('REG-ATT-012 Full-day approved leave disables Check In (through the close) @regression @attendance', async ({ page }) => {
    needsYes('REG-ATT-012', `${ZONE}; applies and approves a full-day ${TYPE} for ${NAME()} on the branch's closing day (balance −1)`);
    expected('Check In disabled; balance B−1; label = leave type next day.');
    test.setTimeout(60 * 60_000);
    let clock; const seen = {};
    const { result } = await closeDay(page, {
      minMinutes: 12, maxMinutes: 30,
      before: async (moved) => {
        clock = branchClock(moved);
        test.skip(!isWeekday(clock.day), `Test data: the branch's day ${listFormat(clock.day)} is a weekend.`);
        seen.b = await leaveBalance(page);                                // 1. balance B
        seen.approve = await applyAndApprove(page, clock.day);            // 2. full day applied + approved
        await signIn(page, 'employee');                                   // 3. Check-In that day
        const ci = new CheckInPage(page); await ci.open();
        seen.disabled = await ci.checkInButton.isDisabled().catch(() => false);
        seen.b1 = await leaveBalance(page);
      },
      check: async () => {                                                // 4. next day: Status label of the leave day
        await signIn(page, 'admin');
        const s = await statusFor(page, clock.day);
        return s.label && !/^(Updating|-)$/i.test(s.label) ? s : null;
      },
    });
    actual(`Approve "${seen.approve}"; Check In disabled ${seen.disabled}; balance ${seen.b} → ${seen.b1}; label after close "${result ? result.label : 'none'}".`);
    expect(seen.disabled, 'Check In disabled').toBe(true);
    expect(seen.b1, 'balance B−1').toBe(seen.b - 1);
    expect(result ? result.label : '', 'label = leave type').toContain(TYPE);
  });

  test('REG-ATT-013 Half-day leave still allows check-in @regression @attendance', async ({ page }) => {
    needsYes('REG-ATT-013', `${ZONE}; applies and approves a First Half ${TYPE} for ${NAME()} on the branch's closing day (balance −0.5) and the employee works 5 min`);
    expected('Check In enabled; session 00:05:00; balance B−0.5.');
    test.setTimeout(60 * 60_000);
    let clock; const seen = {};
    const { result } = await closeDay(page, {
      minMinutes: 16, maxMinutes: 32,
      before: async (moved) => {
        clock = branchClock(moved);
        test.skip(!isWeekday(clock.day), `Test data: the branch's day ${listFormat(clock.day)} is a weekend.`);
        seen.b = await leaveBalance(page);                                // 1. balance B
        seen.approve = await applyAndApprove(page, clock.day, 'First Half');
        const ci = await freshWidget(page);                               // 2. check in / out 5 min
        seen.enabled = await ci.checkInButton.isEnabled().catch(() => false);
        await press(page, ci.checkInButton); await page.waitForTimeout(5 * 60_000);
        await ci.open(); await press(page, ci.checkOutButton);
        seen.history = await ci.historyText();
        seen.b1 = await leaveBalance(page);
      },
      check: async () => { await signIn(page, 'admin'); const s = await statusFor(page, clock.day); return /^\d{1,2}:\d{2}/.test(s.label) || /Leave/i.test(s.label) ? s : null; },
    });
    actual(`Approve "${seen.approve}"; Check In enabled ${seen.enabled}; history ${String(seen.history).slice(0, 160)}; balance ${seen.b} → ${seen.b1}; label after close "${result ? result.label : 'none'}".`);
    expect(seen.enabled, 'Check In enabled').toBe(true);
    expect(seen.history, 'session about 00:05:00').toMatch(/00:0[45]:\d{2}/);
    expect(seen.b1, 'balance B−0.5').toBe(seen.b - 0.5);
  });

  test('REG-ATT-014 No check-out without a check-in @regression @attendance @negative @prod-safe', async ({ page }) => {
    expected('Only Check In offered (Check Out disabled or hidden); no orphan row, also after two reloads.');
    await signIn(page, 'employee');
    const ci = new CheckInPage(page); await ci.open();
    test.skip(await ci.state() === 'active', `Test data: ${NAME()} is checked in right now.`);
    const seen = [];
    for (let i = 0; i < 3; i++) {
      if (i) { await page.reload({ waitUntil: 'domcontentloaded' }); await ci.open(); }
      const outOffered = await ci.checkOutButton.isVisible().catch(() => false) && await ci.checkOutButton.isEnabled().catch(() => false);
      seen.push({ inEnabled: await ci.checkInButton.isEnabled().catch(() => false), outOffered, orphan: /\bActive\b/.test(await ci.historyText()) });
    }
    actual(seen.map((s, i) => `load ${i + 1}: Check In ${s.inEnabled ? 'enabled' : 'disabled'}, Check Out ${s.outOffered ? 'offered' : 'not offered'}, orphan row ${s.orphan}`).join('; '));
    for (const s of seen) { expect(s.outOffered).toBe(false); expect(s.orphan).toBe(false); }
  });

  test('REG-ATT-015 Fixed staff cannot check in on a company holiday @regression @attendance @negative', async ({ page }) => {
    needsYes('REG-ATT-015', `${ZONE}, so the branch's next date is the QA holiday; ${NAME()} opens Check-In on it`);
    expected('Check In disabled on the QA holiday.');
    test.setTimeout(60 * 60_000);
    const holiday = dataValue('REG_ATT_HOLIDAY_DATE', 'a QA company holiday on the employee\'s branch (YYYY-MM-DD)');
    const h = new Date(`${holiday}T00:00:00`);
    test.skip(!(h >= today() && h <= addDays(today(), 2)), `Test data: run on the evening before the QA holiday ${holiday}.`);
    const { result } = await closeDay(page, {
      before: async (moved) => {
        const c = branchClock(moved);
        test.skip(isoDate(c.next) !== holiday, `Test data: the branch's next date is ${isoDate(c.next)}, not the QA holiday ${holiday}.`);
      },
      check: async () => {                                               // the holiday has started: open Check-In
        await signIn(page, 'employee'); const ci = new CheckInPage(page); await ci.open();
        return { disabled: await ci.checkInButton.isDisabled().catch(() => false), text: await ci.historyText() };
      },
    });
    expect(result, 'Check-In read on the holiday').toBeTruthy();
    actual(`Holiday ${holiday}: Check In disabled ${result.disabled}; ${result.text.slice(0, 120)}`);
    expect(result.disabled, 'Check In disabled on the holiday').toBe(true);
  });

  test('REG-ATT-016 Fixed staff cannot check in on their weekend @regression @attendance @negative', async ({ page }) => {
    needsYes('REG-ATT-016', `${ZONE}, so the branch's next date is a Sunday; ${NAME()} opens Check-In on it`);
    expected('Check In disabled on Sunday.');
    test.setTimeout(60 * 60_000);
    test.skip(![5, 6, 0].includes(today().getDay()), 'Test data: run on a Friday–Sunday so the branch can be moved to Saturday evening.');
    const { result } = await closeDay(page, {
      before: async (moved) => {
        const c = branchClock(moved);
        test.skip(c.next.getDay() !== 0, `Test data: the branch's next date ${listFormat(c.next)} is not a Sunday.`);
      },
      check: async () => {                                               // Sunday has started: open Check-In
        await signIn(page, 'employee'); const ci = new CheckInPage(page); await ci.open();
        return { disabled: await ci.checkInButton.isDisabled().catch(() => false), text: await ci.historyText() };
      },
    });
    expect(result, 'Check-In read on Sunday').toBeTruthy();
    actual(`Sunday: Check In disabled ${result.disabled}; ${result.text.slice(0, 120)}`);
    expect(result.disabled, 'Check In disabled on the weekend').toBe(true);
  });

  test('REG-ATT-017 Normal day close: checked_in, hours kept, no overtime @regression @attendance', async ({ page }) => {
    const SESSION = Number(process.env.REG_ATT_017_MINUTES || 90);   // the Run-as employee's window (e.g. from 22:45) allows ≤ 75 min
    needsYes('REG-ATT-017', `${ZONE} (about ${SESSION + 10} min ahead); ${NAME()} works a ${SESSION}-min session that day`);
    expected(`status checked_in, hours 5400, no overtime value, no Unapproved.${SESSION !== 90 ? ` (Session ${SESSION} min via REG_ATT_017_MINUTES → hours ${SESSION * 60}.)` : ''}`);
    test.setTimeout((SESSION + 75) * 60_000);
    const api = watchAttendanceApi(page);
    let clock;
    const { result } = await closeDay(page, {
      minMinutes: SESSION + 6, maxMinutes: SESSION + 25,
      before: async (moved) => {
        clock = branchClock(moved);
        const ci = await freshWidget(page);                               // 1. one self session of SESSION min
        await press(page, ci.checkInButton);
        await page.waitForTimeout(SESSION * 60_000);
        await ci.open(); await press(page, ci.checkOutButton);
        test.info().annotations.push({ type: 'Created data', description: `${SESSION}-min session for ${NAME()} on ${listFormat(clock.day)}` });
      },
      check: async () => {                                                // 2. after the close: Status (+ API row) and Unapproved
        await signIn(page, 'admin');
        const s = await statusFor(page, clock.day);
        if (!/^\d{1,2}:\d{2}/.test(s.label)) return null;
        return { s, un: await unapprovedRows(page, clock.day) };
      },
    });
    expect(result, 'day closed with hours').toBeTruthy();
    const recs = apiRecords(api, clock.day);
    const statuses = [...new Set(recs.map((r) => r.status))];
    actual(`Status ${listFormat(clock.day)}: ${result.s.text} (Hours ${result.s.label}); API status ${statuses.join(', ') || 'row not identified'}; overtime ${overtimeOf(recs).join(', ') || 'none'}; Unapproved ${result.un.length}.`);
    if (!recs.length) test.info().annotations.push({ type: 'Note', description: 'API row of the day not identified; checked on screen only.' });
    expect(Math.abs(durationMinutes(result.s.label) - SESSION), `hours ${SESSION * 60} s (± 1 min)`).toBeLessThanOrEqual(1);
    if (recs.length) expect(statuses).toContain('checked_in');
    expect(overtimeOf(recs), 'no overtime value').toEqual([]);
    expect(result.un, 'no Unapproved').toEqual([]);
  });

  test('REG-ATT-018 Working day with no check-in gives Unapproved @regression @attendance', async ({ page }) => {
    needsYes('REG-ATT-018', `${ZONE}; ${NAME()} does not check in that day (the engine raises an Unapproved)`);
    expected('One full-day Unapproved; label "Unapproved leave".');
    test.setTimeout(60 * 60_000);
    let clock;
    const { result } = await closeDay(page, {
      before: async (moved) => {
        clock = branchClock(moved);
        test.skip(!isWeekday(clock.day), `Test data: the branch's day ${listFormat(clock.day)} is a weekend.`);
        await signIn(page, 'employee'); const ci = new CheckInPage(page); await ci.open();   // 1. no punch on the day
        test.skip(/Completed|Active/.test(await ci.historyText()), `Test data: ${NAME()} already punched on ${listFormat(clock.day)}.`);
      },
      check: async () => {                                                // 2. after the close: Unapproved + Status label
        await signIn(page, 'admin');
        const un = await unapprovedRows(page, clock.day);
        return un.length ? { un, s: await statusFor(page, clock.day) } : null;
      },
    });
    actual(result ? `Unapproved: ${result.un.join(' || ')}; Status label "${result.s.label}".` : 'No Unapproved after the close.');
    expect(result, 'Unapproved raised at the close').toBeTruthy();
    expect(result.un.length, 'one Unapproved').toBe(1);
    expect(result.s.label).toMatch(/Unapproved leave/i);
  });

  test('REG-ATT-019 Forgotten check-out with auto OFF @regression @attendance', async ({ page }) => {
    needsYes('REG-ATT-019', `${ZONE}; org setting Auto check-out must be OFF (set by the tester); ${NAME()}'s session is left open over the close`);
    expected('Full-day Unapproved; auto_checkout not true; no overtime; hours kept = "Changed by design: confirm".');
    test.setTimeout(60 * 60_000);
    const api = watchAttendanceApi(page);
    let clock;
    const { result } = await closeDay(page, {
      before: async (moved) => { clock = branchClock(moved); await checkInOnly(page); },   // 1. check in, forget check-out
      check: async () => {                                                                   // 2. after the close
        await signIn(page, 'admin');
        const un = await unapprovedRows(page, clock.day);
        return un.length ? { un, s: await statusFor(page, clock.day) } : null;
      },
    });
    await tidyCheckOut(page);
    const recs = apiRecords(api, clock.day);
    const auto = recs.some((r) => r.auto_checkout === true);
    actual(result ? `Unapproved: ${result.un.join(' || ')}; Status "${result.s.text}" (Hours ${result.s.label}); API auto_checkout true: ${auto}; overtime ${overtimeOf(recs).join(', ') || 'none'}.` : 'No Unapproved after the close.');
    test.info().annotations.push({ type: 'Note', description: 'Hours kept on the open day = "Changed by design: confirm" (recorded, not judged).' });
    expect(result, 'Unapproved raised at the close').toBeTruthy();
    expect(result.un.length, 'one full-day Unapproved').toBe(1);
    expect(auto, 'auto_checkout not true').toBe(false);
    expect(overtimeOf(recs), 'no overtime').toEqual([]);
  });

  test('REG-ATT-020 Times agree when IST date differs from branch date @regression @attendance', async ({ page }) => {
    needsYes('REG-ATT-020', `${ZONE}; ${NAME()} makes one 1-min pair late on the branch's day while this computer's (IST) date differs`);
    expected('19:20 / 19:40 GMT+1 on D only; nothing on D+1. (+T form: the pair is shown in the branch clock with a zone label on branch day D only; nothing on D+1.)');
    test.setTimeout(60 * 60_000);
    let clock; const seen = {};
    const { result } = await closeDay(page, {
      before: async (moved) => {
        clock = branchClock(moved);
        test.skip(isoDate(today()) === isoDate(clock.day), 'Test data: IST date equals the branch date right now; try at another hour.');
        const ci = await freshWidget(page);                               // 1. pair in the branch's late evening
        seen.inMin = branchMinutes(clock.offset); await press(page, ci.checkInButton);
        await page.waitForTimeout(65_000); await ci.open();
        seen.outMin = branchMinutes(clock.offset); await press(page, ci.checkOutButton);
        await signIn(page, 'admin');                                      // 2. Today's Attendance
        const t = new TodaysAttendancePage(page); await t.open();
        seen.todays = ((await t.rowOf(NAME())) || []).join(' · ');
      },
      check: async () => {                                                // 3. after the close: Status D and D+1
        await signIn(page, 'admin');
        const d = await statusFor(page, clock.day);
        return /^\d{1,2}:\d{2}/.test(d.label) ? { d, n: await statusFor(page, clock.next) } : null;
      },
    });
    expect(result, 'day D closed').toBeTruthy();
    actual(`Pair ${hhmmss(seen.inMin)}–${hhmmss(seen.outMin)} branch clock; Today's: ${seen.todays}; Status D ${listFormat(clock.day)}: ${result.d.text}; D+1: ${result.n.text || 'nothing'}.`);
    expect(timeNear(seen.todays, seen.inMin), 'Today\'s in the branch clock').toBe(true);
    expect(seen.todays + result.d.text, 'zone label').toMatch(/GMT|UTC/i);
    expect(timeNear(result.d.text, seen.inMin) && timeNear(result.d.text, seen.outMin), 'pair on D in the branch clock').toBe(true);
    expect(timeNear(result.n.text, seen.inMin), 'nothing on D+1').toBe(false);
  });

  test('REG-ATT-021 Uploaded weekend punches count as worked; no Unapproved @regression @attendance', async ({ page }) => {
    needsYes('REG-ATT-021', `${ZONE} on its Sunday; uploads a 5-min punch for ${NAME()} on that Sunday (replaces that day's punches)`);
    expected('Hours 300 kept; no Unapproved, no shortfall.');
    test.setTimeout(60 * 60_000);
    test.skip(![6, 0, 1].includes(today().getDay()), 'Test data: run Saturday–Monday so the branch can be on a Sunday evening.');
    let clock; let up;
    const { result } = await closeDay(page, {
      minMinutes: 10, maxMinutes: 30,
      before: async (moved) => {
        clock = branchClock(moved);
        test.skip(clock.day.getDay() !== 0, `Test data: the branch's day ${listFormat(clock.day)} is not a Sunday.`);
        const id = await employeeId(page);                                // 1. upload 10:00–10:05 for the Sunday
        up = await uploadRows(page, 'reg-att-021.csv', [`${ddmmyy(clock.day)},${NAME()},${id},10:00:00,10:05:00`], clock.day);
      },
      check: async () => {                                                // 2. after the close: hours + Unapproved
        await signIn(page, 'admin');
        const s = await statusFor(page, clock.day);
        return /^\d{1,2}:\d{2}/.test(s.label) ? { s, un: await unapprovedRows(page, clock.day) } : null;
      },
    });
    expect(result, 'Sunday closed with hours').toBeTruthy();
    actual(`Upload "${up.msg || 'none'}"; Status ${listFormat(clock.day)}: ${result.s.text} (Hours ${result.s.label}); Unapproved ${result.un.length}.`);
    expect(up.toast).toMatch(/Uploaded Successfully/i);
    expect(durationMinutes(result.s.label), 'hours 300 s').toBeCloseTo(5, 0);
    expect(result.s.text, 'no shortfall label').not.toMatch(/Missing punch|shortfall/i);
    expect(result.un, 'no Unapproved').toEqual([]);
  });

  test('REG-ATT-022 Upload for a closed past day is stored with hours @regression @attendance', async ({ page }) => {
    const day = pastWeekday(3);
    expected(`Upload 09:00–09:30 for ${listFormat(day)}: one row 00:30 counted once; record whether an old Unapproved clears.`);
    await signIn(page, 'admin');
    const id = await employeeId(page);
    const r = await uploadRows(page, 'reg-att-022.csv', [`${ddmmyy(day)},${NAME()},${id},09:00:00,09:30:00`], day);
    const { headers, rows } = await statusTable(page, day, day, NAME());
    const mine = rows.filter((x) => x.join(' ').includes(NAME()));
    actual(`Upload "${r.msg || 'none'}" (${r.api}); Status: ${mine.map((x) => x.join(' · ')).join(' || ') || 'none'}.`);
    expect(r.toast).toMatch(/Uploaded Successfully/i);
    expect(mine.length, 'counted once').toBe(1);
    expect(mine[0].join(' ')).toMatch(/09:00/);
    expect(durationMinutes(hoursOf(headers, mine[0]))).toBeCloseTo(30, 0);
  });

  test('REG-ATT-023 Web Check-In only for Remote job types @regression @attendance', async ({ page }) => {
    expected('Check In disabled when Remote is off on the job type; enabled and records in/out when on.');
    const jobType = dataValue('REG_QA_JOBTYPE', 'QA job type of the QA employee');
    test.skip(!hasAccount('QAEMPLOYEE'), `Test-data issue: no QA-org employee login (${envKey.toUpperCase()}_QAEMPLOYEE_USER / _PASSWORD) in .env.`);
    const setRemote = async (on) => {
      await signIn(page, 'qaAdmin');
      await openMenu(page, 'Organization', 'Job Types', '/app/organization/jobtype');
      const row = page.locator('tbody tr').filter({ hasText: jobType }).first();
      await row.getByRole('button').first().click();
      const d = dialog(page);
      const sw = d.getByRole('switch').or(d.getByRole('checkbox')).filter({ hasText: /Remote/i }).or(d.getByLabel(/Remote/i)).first();
      if ((await sw.isChecked().catch(() => !on)) !== on) await sw.click();
      const m = await startToasts(page);
      await d.getByRole('button', { name: /^(Update|Save|Submit)$/i }).last().click();
      return toastTexts(page, m, 30_000);
    };
    const checkInEnabled = async () => { await signInAs(page, 'QAEMPLOYEE', 'QA-org employee'); const ci = new CheckInPage(page); await ci.open(); return ci.checkInButton.isEnabled().catch(() => false); };
    const off = await setRemote(false); const enabledOff = await checkInEnabled();
    const on = await setRemote(true); const enabledOn = await checkInEnabled();
    let pair = 'not tried';
    if (enabledOn) {
      const ci = new CheckInPage(page);
      const a = await ci.press(ci.checkInButton); await page.waitForTimeout(65_000); await ci.open();
      const b = await ci.press(ci.checkOutButton); pair = `in "${a.toasts}", out "${b.toasts}"`;
    }
    test.info().annotations.push({ type: 'Created data', description: `Job type ${jobType}: Remote off then on; QA employee punch pair` });
    actual(`Remote off ("${off}") → Check In ${enabledOff ? 'enabled' : 'disabled'}; Remote on ("${on}") → ${enabledOn ? 'enabled' : 'disabled'}; ${pair}.`);
    expect(enabledOff).toBe(false);
    expect(enabledOn).toBe(true);
    expect(pair).toMatch(/checked in.*checked out/i);
  });

  test('REG-ATT-024 Upload row validation @regression @attendance @negative', async ({ page }) => {
    const day = pastWeekday(4);
    expected('25:00 time, bad date format and missing column refused with reasons; the valid row stored; counts add up.');
    await signIn(page, 'admin');
    const id = await employeeId(page);
    const r = await uploadRows(page, 'reg-att-024.csv', [
      `${ddmmyy(day)},${NAME()},${id},10:00:00,10:30:00`,          // valid
      `${ddmmyy(day)},${NAME()},${id},25:00:00,25:30:00`,          // invalid time
      `${day.toISOString().slice(0, 10)},${NAME()},${id},11:00:00,11:30:00`,   // wrong date format
      `${ddmmyy(day)},${NAME()},${id},12:00:00`,                   // missing column
    ], day);
    const inDialog = (await page.locator('[role=dialog]').last().innerText().catch(() => '')).replace(/\s+/g, ' ');
    const { rows } = await statusTable(page, day, day, NAME());
    const stored = rows.map((x) => x.join(' · ')).join(' || ');
    actual(`Upload "${r.msg || 'none'}" (${r.api}); dialog: ${inDialog.slice(0, 300)}; Status ${listFormat(day)}: ${stored || 'none'}.`);
    expect(`${r.msg} ${inDialog}`, 'bad rows refused with reasons').toMatch(/error|invalid|wrong|format|column/i);
    expect(stored, 'valid row stored').toMatch(/10:00/);
    expect(stored).not.toMatch(/11:00|12:00/);
  });

  test('REG-ATT-025 Upload volume: rows vs duplication @regression @attendance', async ({ page }) => {
    needsYes('REG-ATT-025', 'bulk upload of ~1,188 / ~2,420 rows for throwaway QA employees (bulk state change)');
    expected('Each of {unique, duplicated} × {~1,188, ~2,420}: result dialog or clear limit message within 5 min; never a silent hang; counts reconcile.');
    test.setTimeout(40 * 60_000);
    const ids = dataValue('REG_ATT_BULK_IDS', 'throwaway QA employees "ID:Name;ID:Name"').split(';').map((x) => x.split(':'));
    const branch = dataValue('REG_ATT_BULK_BRANCH', 'branch of the throwaway QA employees');
    await signIn(page, 'admin');
    const day = pastWeekday(12);
    const results = [];
    for (const size of [1188, 2420]) {
      for (const dup of [false, true]) {
        const lines = [];
        for (let i = 0; i < size; i++) {
          const [id, nm] = ids[i % ids.length];
          const start = dup ? 9 * 60 : (i * 2) % (23 * 60);
          lines.push(`${ddmmyy(day)},${nm},${id},${hhmmss(start)},${hhmmss(start + 1)}`);
        }
        const t0 = Date.now();
        const r = await uploadRows(page, `reg-att-025-${size}-${dup ? 'dup' : 'unique'}.csv`, lines, day, branch);
        const secs = Math.round((Date.now() - t0) / 1000);
        results.push({ size, dup, secs, answered: r.status > 0 && !!r.msg, text: `${size} ${dup ? 'duplicated' : 'unique'}: ${secs}s, ${r.api}, "${r.msg.slice(0, 120)}"` });
      }
    }
    actual(results.map((x) => x.text).join(' || '));
    for (const x of results) { expect(x.answered, `${x.size} ${x.dup ? 'duplicated' : 'unique'} answered`).toBe(true); expect(x.secs).toBeLessThanOrEqual(300); }
  });

  test('REG-ATT-026 Upload format support (CSV, Excel-saved and script-made .xlsx) @regression @attendance', async ({ page }) => {
    const day = pastWeekday(5);
    expected('Same result for CSV, Excel-saved .xlsx and script-made .xlsx, or a clear format message.');
    await signIn(page, 'admin');
    const id = await employeeId(page);
    const results = [];
    const c = await uploadRows(page, 'reg-att-026.csv', [`${ddmmyy(day)},${NAME()},${id},09:00:00,09:30:00`], day);
    results.push(['CSV', c.msg]);
    // The .xlsx files hold the same row; prepared by the tester (no spreadsheet library in this project).
    for (const [label, key] of [['Excel-saved .xlsx', 'REG_ATT_XLSX_EXCEL'], ['script-made .xlsx', 'REG_ATT_XLSX_SCRIPT']]) {
      const file = process.env[key];
      if (file && fs.existsSync(file)) results.push([label, (await uploadFile(page, file, day)).msg]);
      else results.push([label, `not run (${key} not set)`]);
    }
    actual(results.map(([l, m]) => `${l}: "${m || 'none'}"`).join('; '));
    expect(c.msg).toMatch(/Uploaded Successfully/i);
    for (const [label, m] of results.filter(([, m]) => !/^not run/.test(m))) expect(m, label).toMatch(/Uploaded Successfully|format|xlsx|csv/i);
    if (results.some(([, m]) => /^not run/.test(m))) test.info().annotations.push({ type: 'Note', description: 'Test data: .xlsx files not provided (REG_ATT_XLSX_EXCEL / REG_ATT_XLSX_SCRIPT); only the CSV part was checked.' });
  });

  test('REG-ATT-027 Retro-approved leave relabels the day after the nightly run @regression @attendance', async ({ page }) => {
    needsYes('REG-ATT-027', `${ZONE} (twice when ${NAME()} has no Unapproved day yet: once to create one with no check-in); approves that Unapproved day as ${TYPE} (balance −1)`);
    expected('Label = leave type name; Unapproved gone.');
    test.setTimeout(120 * 60_000);
    await signIn(page, 'admin');
    let un = await pastUnapproved(page);
    if (!un) {                                                            // close 1: a working day with no check-in → Unapproved
      await closeDay(page, {
        before: async (moved) => { const c = branchClock(moved); test.skip(!isWeekday(c.day), `Test data: the branch's day ${listFormat(c.day)} is a weekend.`); },
        check: async () => { await signIn(page, 'admin'); return pastUnapproved(page); },
      });
      await signIn(page, 'admin'); un = await pastUnapproved(page);
    }
    test.skip(!un, `Test data: no Unapproved day for ${NAME()} even after a close.`);
    await openAdminView(page);                                            // approve it as TYPE (retro)
    await page.locator('tbody tr').filter({ hasText: /Unapproved/ }).filter({ hasText: listFormat(un.day) }).first().click();
    const msg = await act(page, 'Approve', TYPE);
    test.info().annotations.push({ type: 'Created data', description: `Unapproved ${listFormat(un.day)} of ${NAME()} approved as ${TYPE}` });
    const { result } = await closeDay(page, {                             // close 2: the nightly run relabels the day
      check: async () => { await signIn(page, 'admin'); const s = await statusFor(page, un.day); return s.label.includes(TYPE) ? s : null; },
    });
    await signIn(page, 'admin');
    const s = result || await statusFor(page, un.day);
    const left = await unapprovedRows(page, un.day);
    actual(`Approve "${msg || 'none'}"; Status ${listFormat(un.day)} label "${s.label}"; Unapproved left: ${left.join(' || ') || 'none'}.`);
    expect(s.label, 'label = leave type name').toContain(TYPE);
    expect(left, 'Unapproved gone').toEqual([]);
  });

  test('REG-ATT-028 Disabled employee: no check-in, history kept @regression @attendance', async ({ page }) => {
    const who = dataValue('REG_QA_THROWAWAY_EMPLOYEE', 'name of a throwaway QA-org employee that may be disabled');
    expected(`${who} not offered in the Status employee filter for new days; past rows still shown.`);
    await signIn(page, 'qaAdmin');
    const list = new EmployeeListPage(page); await list.open(); await list.searchFor(who);
    const row = page.locator('tbody tr').filter({ hasText: who }).first();
    await row.getByRole('switch').or(row.getByRole('button', { name: /disable|deactivate/i })).first().click();
    await page.getByRole('button', { name: /^(Yes|Confirm|Disable)$/i }).last().click().catch(() => {});
    await pause(page, 3000);
    test.info().annotations.push({ type: 'Created data', description: `Disabled QA employee ${who}` });
    const s = new AttendanceStatusPage(page); await s.open();
    await page.getByRole('combobox').first().click();
    const offered = await page.locator('[cmdk-item]').filter({ hasText: who }).count();
    await page.keyboard.press('Escape');
    const { rows } = await statusTable(page, addDays(today(), -30), addDays(today(), -1));
    const past = rows.filter((r) => r.join(' ').includes(who)).length;
    actual(`Offered in the employee filter: ${offered > 0}; past rows shown: ${past}.`);
    expect(offered).toBe(0);
    expect(past).toBeGreaterThan(0);
  });

  test('REG-ATT-029 Attendance App on a tablet records punches @regression @attendance', async () => {
    expected('Session recorded with correct branch time.');
    manualOnly('needs a tablet device with the Attendance App (and the tester\'s yes if the org passcode changes)');
  });

  test('REG-ATT-030 Remote-attendance leave type enables check-in @regression @attendance', async ({ page }) => {
    const leaveType = dataValue('REG_QA_REMOTE_LEAVE_TYPE', 'Remote-attendance QA leave type');
    expected('Check In enabled on the approved Remote-attendance leave day (only that day) for a non-Remote QA employee.');
    await signInAs(page, 'QAEMPLOYEE', 'QA-org (non-Remote) employee');
    const ci0 = new CheckInPage(page); await ci0.open();
    const before = await ci0.checkInButton.isEnabled().catch(() => false);
    const apply = new ApplyLeavePage(page); await apply.open();
    await apply.chooseType(leaveType); await apply.chooseDates(today());
    const m = await startToasts(page); await apply.submit();
    const sub = await toastTexts(page, m, 30_000);
    await signIn(page, 'qaAdmin');
    const ls = new LeaveStatusPage(page); await ls.open(); await ls.switchToAdmin.click(); await pause(page, 2000);
    await ls.row(listFormat(today()), leaveType).click();
    await dialog(page).getByRole('button', { name: 'Approve', exact: true }).click();
    await page.locator('[role=dialog], [role=alertdialog]').last().getByRole('button', { name: /^(Approve|Yes|Confirm)$/ }).last().click().catch(() => {});
    await pause(page, 3000);
    test.info().annotations.push({ type: 'Created data', description: `${leaveType} today for the QA employee, approved` });
    await signInAs(page, 'QAEMPLOYEE', 'QA-org (non-Remote) employee');
    const ci = new CheckInPage(page); await ci.open();
    const after = await ci.checkInButton.isEnabled().catch(() => false);
    actual(`Before leave Check In ${before ? 'enabled' : 'disabled'}; leave "${sub}"; after approval ${after ? 'enabled' : 'disabled'}. ("That day only" is re-checked next day by hand.)`);
    expect(before, 'non-Remote employee: disabled without the leave').toBe(false);
    expect(after).toBe(true);
  });
});

test.describe('Regression › Attendance › B. Defect retests', () => {
  test.slow();

  test('REG-ATT-031 Block-early measured in the branch clock, not UTC (MON-0037, MON-0071) @regression @attendance', async ({ page }) => {
    needsYes('REG-ATT-031', 'org-wide Block-early check-in setting (15 min) and branch zones +05:30 / +13:00 / null name, set by the tester');
    expected('Allowed inside the window, refused before (window in the branch clock).');
    await signIn(page, 'admin');
    const offset = await todaysZoneOffset(page);
    await signIn(page, 'employee');
    const ci = new CheckInPage(page); await ci.open();
    const r = await ci.press(ci.checkInButton);
    const now = offset === null ? null : branchMinutes(offset);
    const from = firstMinutes((r.serverMessage.match(/check in from[^.]*/i) || [''])[0]);
    actual(`Branch offset ${offset} min, branch now ${now === null ? '?' : hhmmss(now)}; server ${r.status} "${r.serverMessage}"; toast "${r.toasts}".`);
    if (r.state === 'active') { test.info().annotations.push({ type: 'Created data', description: `Check-in for ${NAME()}` }); return; }   // allowed: inside the window
    expect(from, 'refusal names the window start').not.toBeNull();
    const refusedInside = now !== null && ((from - now + 1440) % 1440) > 720;   // "from" already passed in the branch clock
    if (refusedInside) failureType('Known defect', 'MON-0037, MON-0071 (ADO 11559) still present');
    expect(refusedInside, 'refused only before the window (branch clock)').toBe(false);
  });

  test('REG-ATT-032 Block early applied to the 2nd shift of a Variable two-shift day (MON-0057) @regression @attendance @negative', async ({ page }) => {
    needsYes('REG-ATT-032', 'org Block-early setting + timed two-shift roster for a Variable QA employee (shift 1 worked)');
    expected('Check-in hours before the shift-2 window is refused until the shift-2 window (MS-09).');
    await signInAs(page, 'QAVARIABLE', 'Variable two-shift QA employee');
    const ci = new CheckInPage(page); await ci.open();
    const r = await ci.press(ci.checkInButton);
    actual(`Server ${r.status} "${r.serverMessage}"; toast "${r.toasts}"; state ${r.state}.`);
    if (r.state === 'active') failureType('Known defect', 'MON-0057 still present');
    expect(r.state, 'refused before the shift-2 window').toBe('not-checked-in');
    expect(r.serverMessage).toMatch(/too early|check in from|shift starts/i);
  });

  test('REG-ATT-033 Fixed employee refused before window right after branch zone moved forward (MON-0058) @regression @attendance @negative', async ({ page }) => {
    needsYes('REG-ATT-033', 'the tester moves the QA branch zone forward; run within 30 min, 7 min before the window');
    expected('Check-in 7 min early is refused.');
    await signIn(page, 'employee');
    const ci = new CheckInPage(page); await ci.open();
    const r = await ci.press(ci.checkInButton);
    actual(`Server ${r.status} "${r.serverMessage}"; toast "${r.toasts}"; state ${r.state}.`);
    if (r.state === 'active') { failureType('Known defect', 'MON-0058 still present'); test.info().annotations.push({ type: 'Created data', description: `Check-in for ${NAME()}` }); }
    expect(r.state).toBe('not-checked-in');
  });

  test('REG-ATT-034 Holiday check-in rule uses the branch date, not UTC (MON-0039) @regression @attendance @negative', async ({ page }) => {
    needsYes('REG-ATT-034', 'holiday on the branch date + a +09:00 branch zone, just after local midnight (set by the tester)');
    expected('Check In blocked on the branch\'s holiday date only.');
    await signIn(page, 'employee');
    const ci = new CheckInPage(page); await ci.open();
    const disabled = await ci.checkInButton.isDisabled().catch(() => false);
    actual(`Check In disabled: ${disabled}; page: ${(await ci.historyText()).slice(0, 120)}`);
    if (!disabled) failureType('Known defect', 'MON-0039 still present (fixed 3.7.17, guard)');
    expect(disabled).toBe(true);
  });

  test('REG-ATT-035 Remote QA employee can check in (MON-0006) @regression @attendance', async ({ page }) => {
    expected('Checked in (no 400 "employee doesn\'t exist").');
    await signInAs(page, 'QAREMOTE', 'Remote job type QA employee');
    const ci = new CheckInPage(page); await ci.open();
    if (await ci.state() === 'active') { await press(page, ci.checkOutButton); await ci.open(); }
    const r = await press(page, ci.checkInButton);
    actual(`Server ${r.status} "${r.serverMessage}"; toast "${r.toasts}"; state ${r.state}.`);
    if (r.state === 'active') { test.info().annotations.push({ type: 'Created data', description: 'Check-in for the Remote QA employee' }); await page.waitForTimeout(65_000); await ci.open(); await ci.press(ci.checkOutButton); }
    if (/doesn.?t exist|does not exist/i.test(r.serverMessage)) failureType('Known defect', 'MON-0006 still present');
    expect(r.status).toBeLessThan(400);
    expect(r.toasts).toMatch(/successfully checked in/i);
  });

  test('REG-ATT-036 After auto check-out the widget shows Completed + auto message (MON-0040) @regression @attendance', async ({ page }) => {
    needsYes('REG-ATT-036', `${ZONE}; org setting Auto check-out must be ON (grace ${GRACE}, set by the tester); ${NAME()}'s session runs past their shift end ${SHIFT_END}`);
    expected('"Completed" + "checked out automatically" message.');
    test.setTimeout(90 * 60_000);
    let clock;
    const { result } = await closeDay(page, {
      minutes: SHIFT_END_MIN + GRACE + 20,
      before: async (moved) => { clock = branchClock(moved); await checkInOnly(page); },   // 1. check in; the widget stays open
      check: async () => {
        if (pastMidnight(clock) < SHIFT_END_MIN + GRACE + 2) return null;                  // 2. wait: shift end + grace
        return widgetNow(page, false);                                                       // 3. read WITHOUT reload
      },
    });
    await tidyCheckOut(page);
    expect(result, 'widget read after shift end + grace').toBeTruthy();
    actual(`State ${result.state}; widget: ${result.text.slice(0, 240)}`);
    const ok = /Completed/.test(result.text) && /checked out automatically/i.test(result.text);
    if (!ok) failureType('Known defect', 'MON-0040 still present');
    expect(result.text).toMatch(/Completed/);
    expect(result.text).toMatch(/checked out automatically/i);
  });

  test('REG-ATT-037 Auto check-out closes overnight sessions (MON-0049, MON-0066) @regression @attendance', async ({ page }) => {
    needsYes('REG-ATT-037', `${ZONE}; org settings Auto check-out ON grace ${GRACE} and Night shifts as the tester sets them; ${NAME()}'s overnight session (shift end ${SHIFT_END}) is left open`);
    expected('Closed at shift end.');
    test.setTimeout(90 * 60_000);
    let clock;
    const { result } = await closeDay(page, {
      minutes: SHIFT_END_MIN + GRACE + 20,
      before: async (moved) => { clock = branchClock(moved); await checkInOnly(page); },   // 1. overnight session
      check: async () => {
        if (pastMidnight(clock) < SHIFT_END_MIN + GRACE + 2) return null;                  // 2. wait: shift end + grace
        await signIn(page, 'employee'); const state = (await widgetNow(page, true)).state;
        await signIn(page, 'admin');                                                         // 3. Status D and D+1: check-out time
        const d = await statusFor(page, clock.day); const n = await statusFor(page, clock.next);
        return { state, text: `${d.text} || ${n.text}` };
      },
    });
    await tidyCheckOut(page);
    expect(result, 'read after shift end + grace').toBeTruthy();
    const closed = result.state !== 'active' && timeNear(result.text, SHIFT_END_MIN);
    actual(`Widget state ${result.state}; Status: ${result.text}; check-out at ${SHIFT_END}: ${timeNear(result.text, SHIFT_END_MIN)}.`);
    if (!closed) failureType('Known defect', 'MON-0049, MON-0066 still present');
    expect(result.state, 'session no longer open').not.toBe('active');
    expect(timeNear(result.text, SHIFT_END_MIN), `closed at shift end ${SHIFT_END}`).toBe(true);
  });

  test('REG-ATT-038 Enabling auto check-out with open sessions (MON-0038) @regression @attendance', async ({ page }) => {
    needsYes('REG-ATT-038', 'org-wide Auto check-out setting is switched on by the tester while a QA session is open');
    expected('Ruling needed: records whether open sessions were retro-closed and which session carries the "Auto" tag.');
    await signIn(page, 'admin');
    const t = new TodaysAttendancePage(page); await t.open();
    const rows = await tableRows(page);
    const auto = rows.filter((r) => /Auto/i.test(r));
    actual(`Rows ${rows.length}; rows with "Auto": ${auto.join(' || ') || 'none'}. (Awaiting rule — recorded only.)`);
    test.info().annotations.push({ type: 'Note', description: 'Awaiting rule (MON-0038): no pass/fail on the behaviour itself.' });
    expect(rows.length, 'Today\'s Attendance loaded').toBeGreaterThan(0);
  });

  test('REG-ATT-039 Night shifts OFF: overnight session can be ended after midnight (MON-0065) @regression @attendance', async ({ page }) => {
    needsYes('REG-ATT-039', `${ZONE}; org setting Enable night shifts must be OFF (set by the tester); ${NAME()} checks in before and tries Check Out after the branch's midnight`);
    expected('Can end the session, or the overnight working hours are refused.');
    test.setTimeout(60 * 60_000);
    const { result } = await closeDay(page, {
      before: async () => { await checkInOnly(page); },                   // 1. check in before midnight
      check: async () => {                                                // 2. just after midnight: try Check Out
        await signIn(page, 'employee'); const ci = new CheckInPage(page); await ci.open();
        const offered = await ci.checkOutButton.isVisible().catch(() => false) && await ci.checkOutButton.isEnabled().catch(() => false);
        const r = offered ? await ci.press(ci.checkOutButton) : null;
        return { offered, r, history: await ci.historyText() };
      },
    });
    await tidyCheckOut(page);
    expect(result, 'widget read after midnight').toBeTruthy();
    actual(`Check Out offered after midnight: ${result.offered}; ${result.r ? `toast "${result.r.toasts}" / server "${result.r.serverMessage}"` : 'not pressed'}; history ${result.history.slice(0, 160)}. (The "overnight hours refused" branch is a setup check, not judged here.)`);
    if (!result.offered || !/checked out/i.test(result.r ? result.r.toasts : '')) failureType('Known defect', 'MON-0065 still present (awaiting rule)');
    expect(result.offered, 'Check Out offered after midnight').toBe(true);
    expect(result.r.toasts).toMatch(/checked out/i);
  });

  test('REG-ATT-040 Day roll-over at branch midnight, one clock (MON-0067, MON-0059) @regression @attendance', async ({ page }) => {
    needsYes('REG-ATT-040', `${ZONE}, choosing a half-hour zone (e.g. +05:30) so an early roll-over at :30 would show`);
    expected('Row at branch midnight; one clock.');
    test.setTimeout(90 * 60_000);
    // Minutes to midnight of the :30 zones right now; the window keeps whole-hour and :45 zones out (≥ 15 min apart)
    let v = ((30 - new Date().getUTCMinutes()) % 60 + 60) % 60; while (v < 16) v += 60;
    let clock; const seen = { early: null };
    const { moved, result } = await closeDay(page, {
      minMinutes: v - 8, maxMinutes: v + 5,
      before: async (m) => {
        clock = branchClock(m);
        seen.zone = await todaysZoneOffset(page);                         // 1. one clock: Today's label = the branch zone
        while (Date.now() < clock.midnightAt - 60_000 && seen.early === null) {   // 2. watch for a D+1 row before midnight
          const n = await statusFor(page, clock.next);
          if (n.rows.length) seen.early = Math.round((clock.midnightAt - Date.now()) / 60_000);
          else await page.waitForTimeout(60_000);
        }
      },
      check: async () => { await signIn(page, 'admin'); const n = await statusFor(page, clock.next); return n.rows.length ? n : null; },   // 3. row after midnight
    });
    if (Math.abs(moved.offset) % 60 === 0) test.info().annotations.push({ type: 'Note', description: `Chosen zone "${moved.chosen}" is not a half-hour zone.` });
    actual(`Zone "${moved.chosen}" (${moved.offset} min); Today's label offset ${seen.zone}; D+1 row before midnight: ${seen.early === null ? 'none' : `${seen.early} min early`}; after midnight: ${result ? result.text : 'none'}.`);
    if (seen.early !== null) failureType('Known defect', 'MON-0067 still present');
    else if (seen.zone !== moved.offset) failureType('Known defect', 'MON-0059 still present');
    expect(seen.early, 'no next-day row before branch midnight').toBeNull();
    expect(seen.zone, 'one clock (Today\'s label = branch zone)').toBe(moved.offset);
    expect(result, 'next-day row after branch midnight').toBeTruthy();
  });

  test('REG-ATT-041 Branch zone change: warning; past punches keep original zone (MON-0050, MON-0053) @regression @attendance', async ({ page }) => {
    needsYes('REG-ATT-041', 'the tester moves the QA branch zone before this read');
    expected('A warning on the zone change; yesterday\'s punches keep their original zone.');
    await signIn(page, 'admin');
    const y = addDays(today(), -1);
    const { rows } = await statusTable(page, y, y, NAME());
    const texts = rows.map((r) => r.join(' · '));
    const withTime = texts.filter((r) => /\d{1,2}:\d{2}/.test(r));
    actual(`Yesterday (${listFormat(y)}): ${texts.join(' || ') || 'none'}. (Awaiting rule — zone shown is recorded.)`);
    test.skip(!withTime.length, `Test data: ${NAME()} has no punches yesterday.`);
    for (const r of withTime) expect(r, 'zone label on past punches').toMatch(/GMT|UTC/i);
  });

  test('REG-ATT-042 No-show working day shows Absent, not "Missing punch" (MON-0054) @regression @attendance @prod-safe', async ({ page }) => {
    expected('A working day without check-in is labelled Absent (note: conflicts with ruling X2-HELD-07 / N53 / N90).');
    await signIn(page, 'admin');
    const { headers, rows } = await statusTable(page, addDays(today(), -14), addDays(today(), -1));
    const noShow = rows.filter((r) => /Missing punch|Absent/i.test(hoursOf(headers, r)));
    test.skip(!noShow.length, 'Test data: no no-show working day in the last 14 days.');
    const missing = noShow.filter((r) => /Missing punch/i.test(hoursOf(headers, r)));
    actual(`No-show rows ${noShow.length}; labelled "Missing punch": ${missing.length} (e.g. ${missing.slice(0, 3).map((r) => r.join(' · ')).join(' || ') || 'none'}).`);
    if (missing.length) failureType('Known defect', 'MON-0054 still present (conflicts with ruling X2-HELD-07 / N53 / N90)');
    expect(missing).toEqual([]);
  });

  test('REG-ATT-043 Weekend days not marked "Missing punch" (D-70) @regression @attendance @prod-safe', async ({ page }) => {
    let sat = addDays(today(), -2); while (sat.getDay() !== 6) sat = addDays(sat, -1);
    const sun = addDays(sat, 1);
    expected(`Weekend ${listFormat(sat)}–${listFormat(sun)} labelled Weekend, never "Missing punch" (weekend = Sat/Sun assumed).`);
    await signIn(page, 'admin');
    const { headers, rows } = await statusTable(page, sat, sun);
    const labels = rows.map((r) => hoursOf(headers, r));
    const missing = rows.filter((r) => /Missing punch/i.test(hoursOf(headers, r)));
    actual(`Rows ${rows.length}; labels ${[...new Set(labels)].join(', ')}; "Missing punch": ${missing.length}.`);
    if (missing.length) failureType('Known defect', 'D-70 still present (fixed US13 3.7.9, guard)');
    expect(missing).toEqual([]);
    expect(labels.join(' ')).toMatch(/Weekend/i);
  });

  test('REG-ATT-044 Open day has one label, not both "Updating" and "-" (MON-0055) @regression @attendance @prod-safe', async ({ page }) => {
    expected('Today\'s rows with and without an open session use one label for the open day.');
    await signIn(page, 'admin');
    const st = await statusBranchToday(page);
    const labels = [...new Set(st.rows.map((r) => hoursOf(st.headers, r)).filter((l) => /^(Updating|-)$/i.test(l)))];
    actual(`${listFormat(st.date)}: open-day labels ${labels.join(', ') || 'none'} over ${st.rows.length} rows.`);
    if (labels.length > 1) failureType('Known defect', 'MON-0055 still present (improvement)');
    expect(labels.length).toBeLessThanOrEqual(1);
  });

  test('REG-ATT-045 Check-In widget shows the branch clock with a zone label (MON-0028) @regression @attendance @prod-safe', async ({ page }) => {
    expected('Widget times in the branch clock with a zone label (as on Today\'s Attendance).');
    await signIn(page, 'employee');
    const ci = new CheckInPage(page); await ci.open();
    const box = `${await ci.boxValue('CHECK-IN TIME')} ${await ci.boxValue('CHECK-OUT TIME')} ${await ci.historyText()}`;
    actual(`Widget: ${box.slice(0, 240)}`);
    const labelled = /GMT|UTC/i.test(box);
    if (!labelled) failureType('Known defect', 'MON-0028 still present (awaiting rule)');
    expect(labelled, 'zone label on the widget').toBe(true);
  });

  test('REG-ATT-046 Today-dated uploaded row counted on Today\'s Attendance (MON-0005) @regression @attendance', async ({ page }) => {
    expected(`Upload 08:00–08:30 today for ${NAME()} (replaces today's punches): ${NAME()} shown checked in on Today's Attendance; total ≥ 1 (G-03).`);
    await signIn(page, 'admin');
    const id = await employeeId(page);
    const r = await uploadRows(page, 'reg-att-046.csv', [`${ddmmyy(today())},${NAME()},${id},08:00:00,08:30:00`], today());
    const t = new TodaysAttendancePage(page); await t.open();
    const total = await t.totalCheckedIn(); const cells = await t.rowOf(NAME());
    actual(`Upload "${r.msg || 'none'}" (${r.api}); Total Checked In ${total}; row ${cells ? cells.join(' · ') : 'not found'}.`);
    expect(r.toast).toMatch(/Uploaded Successfully/i);
    if (total < 1 || !/08:00/.test(cells ? cells.join(' ') : '')) failureType('Known defect', 'MON-0005 still present');
    expect(cells ? cells.join(' ') : '').toMatch(/08:00/);
    expect(total).toBeGreaterThanOrEqual(1);
  });

  test('REG-ATT-047 Upload overlapping a self punch counts hours once (MON-0022, VX-06) @regression @attendance', async ({ page }) => {
    expected('Self punch + overlapping upload on the same day: hours counted once (= the upload span).');
    const { at } = await selfPair(page);
    await signIn(page, 'admin');
    const offset = await todaysZoneOffset(page);
    test.skip(offset === null, 'Test data: no zone label on Today\'s Attendance (branch clock unknown).');
    const id = await employeeId(page);
    const st0 = await statusBranchToday(page, NAME());
    const startMin = (branchMinutes(offset) - Math.round((Date.now() - at) / 60_000) - 10 + 1440) % 1440;
    test.skip(startMin > 23 * 60, 'Test data: too close to branch midnight for a 15-minute window.');
    const r = await uploadRows(page, 'reg-att-047.csv', [`${ddmmyy(st0.date)},${NAME()},${id},${hhmmss(startMin)},${hhmmss(startMin + 15)}`], st0.date);
    const { headers, rows } = await statusTable(page, st0.date, st0.date, NAME());
    const hours = rows.length ? durationMinutes(hoursOf(headers, rows[0])) : null;
    actual(`Upload ${hhmmss(startMin)}–${hhmmss(startMin + 15)} "${r.msg || 'none'}"; Status: ${rows.map((x) => x.join(' · ')).join(' || ')}; hours ${hours} min.`);
    if (hours !== null && hours > 16) failureType('Known defect', 'MON-0022, VX-06 (ADO 8251) still present');
    test.skip(hours === null, 'Hours not yet calculated for today ("Updating"): re-read after the close.');
    expect(hours).toBeLessThanOrEqual(16);
  });

  test('REG-ATT-048 Row with a mismatched name is refused, nothing stored (MON-0018) @regression @attendance @negative', async ({ page }) => {
    const day = pastWeekday(6);
    expected('Row with a wrong name for a valid ID: error, nothing stored, the valid row stays.');
    await signIn(page, 'admin');
    const id = await employeeId(page);
    await uploadRows(page, 'reg-att-048-valid.csv', [`${ddmmyy(day)},${NAME()},${id},11:00:00,11:30:00`], day);
    const r = await uploadRows(page, 'reg-att-048-wrong-name.csv', [`${ddmmyy(day)},QA Wrong Name,${id},12:00:00,12:30:00`], day);
    const { rows } = await statusTable(page, day, day, NAME());
    const stored = rows.map((x) => x.join(' · ')).join(' || ');
    actual(`Wrong-name upload "${r.msg || 'none'}" (${r.api}); Status ${listFormat(day)}: ${stored || 'none'}.`);
    const accepted = /Uploaded Successfully/i.test(r.msg) || /12:00/.test(stored);
    if (accepted) failureType('Known defect', 'MON-0018 (ADO 10373) still present');
    expect(r.msg).toMatch(/name|error|wrong/i);
    expect(stored).toMatch(/11:00/);
    expect(stored).not.toMatch(/12:00/);
  });

  test('REG-ATT-049 View Records lists the right rows in a mixed upload (MON-0017) @regression @attendance', async ({ page }) => {
    const day = pastWeekday(7);
    expected('2 valid + 2 bad rows: View Records shows 2 added and 2 errors with reasons.');
    await signIn(page, 'admin');
    const id = await employeeId(page);
    await uploadRows(page, 'reg-att-049.csv', [
      `${ddmmyy(day)},${NAME()},${id},13:00:00,13:15:00`,
      `${ddmmyy(day)},${NAME()},${id},14:00:00,14:15:00`,
      `${ddmmyy(day)},${NAME()},QAX999,15:00:00,15:15:00`,
      `${ddmmyy(day)},${NAME()},${id},17:00:00,16:00:00`,
    ], day);
    await page.getByRole('button', { name: /View Records/i }).or(page.getByText(/View Records/i)).first().click({ timeout: 30_000 }).catch(() => {});
    await pause(page, 2000);
    const view = (await page.locator('[role=dialog]').last().innerText().catch(() => '')).replace(/\s+/g, ' ');
    actual(`Records view: ${view.slice(0, 400) || 'not opened'}`);
    const ok = /Employee ID is wrong/i.test(view) && /CheckOut is Less than CheckIn/i.test(view) && /13:00/.test(view) && /14:00/.test(view);
    if (!ok) failureType('Known defect', 'MON-0017 still present');
    expect(view).toMatch(/Employee ID is wrong/i);
    expect(view).toMatch(/CheckOut is Less than CheckIn/i);
    expect(view).toMatch(/13:00/);
    expect(view).toMatch(/14:00/);
  });

  test('REG-ATT-050 Upload rejects invalid times and another branch\'s employee (MON-0060, VX-11) @regression @attendance @negative', async ({ page }) => {
    const day = pastWeekday(9);
    expected('25:00 / 26:00 row and an other-branch employee row are both rejected with an error.');
    await signIn(page, 'admin');
    const id = await employeeId(page);
    const lines = [`${ddmmyy(day)},${NAME()},${id},25:00:00,26:00:00`];
    const otherId = process.env.REG_OTHER_BRANCH_EMPLOYEE_ID; const otherName = process.env.REG_OTHER_BRANCH_EMPLOYEE_NAME;
    if (otherId && otherName) lines.push(`${ddmmyy(day)},${otherName},${otherId},09:00:00,09:30:00`);
    const r = await uploadRows(page, 'reg-att-050.csv', lines, day);
    actual(`Rows: 25:00/26:00${otherId ? ' + other-branch employee' : ' (other-branch row not sent: REG_OTHER_BRANCH_EMPLOYEE_ID/_NAME not set)'}; message "${r.msg || 'none'}" (${r.api}).`);
    if (/Uploaded Successfully/i.test(r.msg)) failureType('Known defect', 'MON-0060, VX-11 still present');
    expect(r.msg).not.toMatch(/Uploaded Successfully/i);
    expect(r.msg).toMatch(/error|invalid|time|employee|branch/i);
  });

  test('REG-ATT-051 Upload over a day with a real punch merges or warns (MON-0061) @regression @attendance', async ({ page }) => {
    expected('Uploading over a day that has a real punch either warns before replacing or keeps both (ruling pending).');
    const { at } = await selfPair(page);
    await signIn(page, 'admin');
    const id = await employeeId(page);
    const st0 = await statusBranchToday(page, NAME());
    const r = await uploadRows(page, 'reg-att-051.csv', [`${ddmmyy(st0.date)},${NAME()},${id},06:00:00,06:30:00`], st0.date);
    const { rows } = await statusTable(page, st0.date, st0.date, NAME());
    const text = rows.map((x) => x.join(' · ')).join(' || ');
    const warned = /replace|overwrite|existing|already/i.test(r.msg);
    const selfShown = firstMinutes(text) !== null && /\+\s*\d|06:00.*\d{1,2}:\d{2}.*\d{1,2}:\d{2}/.test(text);
    actual(`Self punch at ${new Date(at).toISOString()}; upload "${r.msg || 'none'}"; Status: ${text || 'none'}. (Awaiting rule.)`);
    if (!warned && !selfShown) failureType('Known defect', 'MON-0061 still present (awaiting rule)');
    expect(warned || selfShown, 'warned, or both the self punch and the upload kept').toBe(true);
  });

  test('REG-ATT-052 Upload keeps both punch pairs of the same day (VX-12) @regression @attendance', async ({ page }) => {
    const day = pastWeekday(10);
    expected('Two pairs uploaded for one day are both kept (N79): 09:00–09:30 and 10:00–10:30, hours 01:00.');
    await signIn(page, 'admin');
    const id = await employeeId(page);
    const r = await uploadRows(page, 'reg-att-052.csv', [`${ddmmyy(day)},${NAME()},${id},09:00:00,09:30:00`, `${ddmmyy(day)},${NAME()},${id},10:00:00,10:30:00`], day);
    const { headers, rows } = await statusTable(page, day, day, NAME());
    const hours = rows.length ? durationMinutes(hoursOf(headers, rows[0])) : null;
    actual(`Upload "${r.msg || 'none'}"; Status: ${rows.map((x) => x.join(' · ')).join(' || ') || 'none'}; hours ${hours} min.`);
    if (hours !== null && hours < 59) failureType('Known defect', 'VX-12 still present');
    expect(hours).toBeGreaterThanOrEqual(59);
  });

  test('REG-ATT-053 Upload time conversion uses the branch offset, not the zone code (MON-0019) @regression @attendance', async ({ page }) => {
    needsYes('REG-ATT-053', 'the employee\'s branch is set to +06:00 (zone code "BST") by the tester before the upload');
    const day = pastWeekday(11);
    expected('Uploaded 09:00–09:30 is shown as 09:00 (branch offset applied, not read as UTC).');
    await signIn(page, 'admin');
    const id = await employeeId(page);
    const r = await uploadRows(page, 'reg-att-053.csv', [`${ddmmyy(day)},${NAME()},${id},09:00:00,09:30:00`], day);
    const { rows } = await statusTable(page, day, day, NAME());
    const text = rows.map((x) => x.join(' · ')).join(' || ');
    actual(`Upload "${r.msg || 'none'}"; Status: ${text || 'none'}.`);
    if (!/09:00/.test(text)) failureType('Known defect', 'MON-0019 (ADO 10726) still present');
    expect(text).toMatch(/09:00/);
  });

  test('REG-ATT-054 Uploaded times for a branch-changed employee shown as entered (MON-0063) @regression @attendance', async ({ page }) => {
    const who = dataValue('REG_BRANCH_CHANGED_EMPLOYEE_NAME', 'QA employee who changed branch');
    const whoId = dataValue('REG_BRANCH_CHANGED_EMPLOYEE_ID', 'their Employee ID');
    const branch = dataValue('REG_BRANCH_CHANGED_EMPLOYEE_BRANCH', 'their new branch');
    const day = pastWeekday(13);
    expected('Uploaded 09:00–09:30 shown as 09:00 (as entered), not in the old branch zone.');
    await signIn(page, 'admin');
    const r = await uploadRows(page, 'reg-att-054.csv', [`${ddmmyy(day)},${who},${whoId},09:00:00,09:30:00`], day, branch);
    const { rows } = await statusTable(page, day, day, who);
    const text = rows.map((x) => x.join(' · ')).join(' || ');
    actual(`Upload "${r.msg || 'none'}"; Status: ${text || 'none'}.`);
    if (!/09:00/.test(text)) failureType('Known defect', 'MON-0063 still present');
    expect(text).toMatch(/09:00/);
  });

  test('REG-ATT-055 Template matches the dialog instructions (MON-0062, D-74) @regression @attendance @prod-safe', async ({ page }) => {
    needsYes('REG-ATT-055', 'downloads the attendance template file (same rule as SAN-AT-011)');
    expected('Template headers = Date, Employee Name, Employee ID, Check-In, Check-Out (as the instructions); no "Id:570"; no double spaces.');
    test.skip(!BRANCH, 'Test-data issue: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await signIn(page, 'admin');
    const s = new AttendanceStatusPage(page); await s.open();
    await s.uploadButton.click();
    const dlg = page.locator('[role=dialog]').filter({ hasText: 'Upload Attendance' }).last();
    await expect(dlg.getByText('Branch*')).toBeVisible({ timeout: 120_000 });
    const instructions = (await dlg.innerText()).replace(/\s+/g, ' ');
    const pickers = () => dlg.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ });
    await pickDate(page, pickers().nth(0), addDays(today(), -1));
    await pickDate(page, pickers().nth(1), addDays(today(), -1));
    await dlg.getByRole('combobox').first().click();
    await page.locator('[cmdk-item]').filter({ hasText: new RegExp(`^\\s*${BRANCH}\\s*$`) }).first().click();
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }).catch(() => null), dlg.getByRole('button', { name: /Download Attendance Template/i }).click()]);
    test.skip(!dl, 'The template download did not start.');
    const file = test.info().outputPath(dl.suggestedFilename()); await dl.saveAs(file);
    const buf = fs.readFileSync(file);
    const strings = /\.xlsx$/i.test(file)
      ? [...(zipEntryText(buf, 'xl/sharedStrings.xml') + zipEntryText(buf, 'xl/worksheets/sheet1.xml')).matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map((m) => m[1])
      : buf.toString('utf8').split(/\r?\n/)[0].split(',');
    await s.closeDialog();
    const wanted = ['Date', 'Employee Name', 'Employee ID', 'Check-In', 'Check-Out'];
    const missingHeaders = wanted.filter((h) => !strings.some((x) => x.trim() === h));
    const odd = strings.filter((x) => /Id:\s*\d+|\s{2,}/.test(x));
    actual(`Template ${dl.suggestedFilename()}: ${strings.slice(0, 12).join(' | ')}; missing headers ${missingHeaders.join(', ') || 'none'}; odd values ${odd.join(' | ') || 'none'}; instructions mention DD/MM/YY: ${/DD\/MM\/YY/.test(instructions)}.`);
    if (missingHeaders.length || odd.length) failureType('Known defect', 'MON-0062, D-74 still present');
    expect(missingHeaders).toEqual([]);
    expect(odd).toEqual([]);
  });

  test('REG-ATT-056 Upload Status records view can be closed (D-76) @regression @attendance @prod-safe', async ({ page }) => {
    expected('The Upload Status records view closes.');
    await signIn(page, 'admin');
    const s = new AttendanceStatusPage(page); await s.open();
    const tab = page.getByRole('button', { name: /Upload Status/i }).or(page.getByRole('tab', { name: /Upload Status/i })).or(page.getByText(/Upload Status/i)).first();
    test.skip(!(await tab.isVisible().catch(() => false)), 'Test data: no "Upload Status" entry point on this build.');
    await tab.click(); await pause(page, 3000);
    const view = page.getByRole('button', { name: /View/i }).or(page.getByText(/View Records/i)).first();
    test.skip(!(await view.isVisible().catch(() => false)), 'Test data: no earlier upload to view.');
    await view.click(); await pause(page, 2000);
    const d = dialog(page);
    const opened = await d.isVisible().catch(() => false);
    await d.getByRole('button', { name: /^(Close|Cancel|×|X)$/i }).first().click().catch(() => page.keyboard.press('Escape'));
    await pause(page, 1500);
    const still = await d.isVisible().catch(() => false);
    actual(`Records view opened: ${opened}; still open after Close: ${still}.`);
    if (still) failureType('Known defect', 'D-76 still present');
    expect(opened).toBe(true);
    expect(still).toBe(false);
  });

  test('REG-ATT-057 Upload of ≥ ~2,400 rows completes or shows a limit message (VX-01) @regression @attendance', async ({ page }) => {
    needsYes('REG-ATT-057', 'bulk upload of a 2,400-row QA file');
    expected('Completes, or a clear limit message; never a silent hang (within 5 min).');
    test.setTimeout(20 * 60_000);
    const ids = dataValue('REG_ATT_BULK_IDS', 'throwaway QA employees "ID:Name;ID:Name"').split(';').map((x) => x.split(':'));
    const branch = dataValue('REG_ATT_BULK_BRANCH', 'branch of the throwaway QA employees');
    const day = pastWeekday(14);
    await signIn(page, 'admin');
    const lines = []; for (let i = 0; i < 2400; i++) { const [id, nm] = ids[i % ids.length]; const st = (i * 2) % (23 * 60); lines.push(`${ddmmyy(day)},${nm},${id},${hhmmss(st)},${hhmmss(st + 1)}`); }
    const t0 = Date.now();
    const r = await uploadRows(page, 'reg-att-057.csv', lines, day, branch);
    const secs = Math.round((Date.now() - t0) / 1000);
    actual(`${secs}s; ${r.api}; "${r.msg.slice(0, 200) || 'no message'}".`);
    if (!r.msg || secs > 300) failureType('Known defect', 'VX-01 still present');
    expect(r.msg, 'a result or limit message').not.toBe('');
    expect(secs).toBeLessThanOrEqual(300);
  });

  test('REG-ATT-058 Late uploaded punches clear an Unapproved leave (VX-13) @regression @attendance', async ({ page }) => {
    needsYes('REG-ATT-058', `${ZONE} (once to create an Unapproved day if none exists, again if the upload does not clear it at once); uploads 09:00–17:00 for that day of ${NAME()} (replaces its punches)`);
    expected('Unapproved cleared (N64).');
    test.setTimeout(120 * 60_000);
    await signIn(page, 'admin');
    let un = await pastUnapproved(page);
    if (!un) {                                                            // close 1: a working day with no check-in → Unapproved
      await closeDay(page, {
        before: async (moved) => { const c = branchClock(moved); test.skip(!isWeekday(c.day), `Test data: the branch's day ${listFormat(c.day)} is a weekend.`); },
        check: async () => { await signIn(page, 'admin'); return pastUnapproved(page); },
      });
      await signIn(page, 'admin'); un = await pastUnapproved(page);
    }
    test.skip(!un, `Test data: no Unapproved day for ${NAME()} even after a close.`);
    const id = await employeeId(page);                                    // late punches for the Unapproved day
    const up = await uploadRows(page, 'reg-att-058.csv', [`${ddmmyy(un.day)},${NAME()},${id},09:00:00,17:00:00`], un.day);
    await signIn(page, 'admin');
    const atOnce = await unapprovedRows(page, un.day);
    let left = atOnce;
    if (atOnce.length) {                                                  // close 2: maybe cleared by the next nightly run
      await closeDay(page, { check: async () => { await signIn(page, 'admin'); return (await unapprovedRows(page, un.day)).length ? null : 'cleared'; } });
      await signIn(page, 'admin'); left = await unapprovedRows(page, un.day);
    }
    actual(`Upload "${up.msg || 'none'}" for ${listFormat(un.day)}; Unapproved right after: ${atOnce.length}; after the next close: ${atOnce.length ? left.length : 'not needed'}.`);
    if (left.length) failureType('Known defect', 'VX-13 still present');
    expect(left, 'Unapproved cleared').toEqual([]);
  });

  test('REG-ATT-059 Attendance label re-derived after leave cancel (OUR-OBS-12) @regression @attendance', async ({ page }) => {
    expected(`After cancelling an approved past leave of ${NAME()}, the Attendance Status label for that day is no longer the leave type.`);
    await signIn(page, 'admin');
    const ls = new LeaveStatusPage(page); await ls.open(); await ls.switchToAdmin.click(); await pause(page, 2000);
    await ls.search.fill(NAME()); await ls.search.press('Enter'); await pause(page, 2500);
    const rows = await tableRows(page);
    const pick = rows.map((r) => ({ r, d: (r.match(/\w{3} \w{3} \d{2} \d{4}/) || [])[0] }))
      .find((x) => /Approved/i.test(x.r) && x.d && new Date(x.d) < addDays(today(), -1));
    test.skip(!pick, `Test data: no approved past leave of ${NAME()} to cancel.`);
    const type = (pick.r.match(/[A-Z][A-Za-z ]*Leave/) || [''])[0];
    await ls.row(pick.d, 'Approved').click();
    await dialog(page).getByRole('button', { name: /^Cancel( Leave)?$/i }).last().click();
    await page.locator('[role=dialog], [role=alertdialog]').last().getByRole('button', { name: /^(Yes|Confirm|Cancel Leave)$/i }).last().click().catch(() => {});
    await pause(page, 3000);
    test.info().annotations.push({ type: 'Created data', description: `Cancelled ${type} of ${NAME()} on ${pick.d}` });
    const day = new Date(pick.d);
    const { headers, rows: st } = await statusTable(page, day, day, NAME());
    const label = st.length ? hoursOf(headers, st[0]) : '';
    actual(`Cancelled "${pick.r}"; Status ${pick.d} label "${label || 'none'}".`);
    if (type && label.includes(type)) failureType('Known defect', 'OUR-OBS-12 (ADO 9752) still present');
    expect(label).not.toBe('');
    if (type) expect(label).not.toContain(type);
  });

  test('REG-ATT-060 Same-second check-in/out not counted Present (OUR-AT-02, OUR-RP-02) @regression @attendance @negative', async ({ page }) => {
    expected('Check in and out immediately: the 00:00 pair is not counted Present.');
    const { a, b } = await selfPair(page, 0);
    await signIn(page, 'admin');
    const st = await statusBranchToday(page, NAME());
    const text = st.rows.map((x) => x.join(' · ')).join(' || ');
    actual(`In "${a.toasts}"; out "${b.toasts}" (server "${b.serverMessage}"); Status ${listFormat(st.date)}: ${text || 'none'}.`);
    expect(text).not.toMatch(/\bPresent\b/i);
  });

  test('REG-ATT-061 Days before a switch to Variable (MON-0033) @regression @attendance @prod-safe', async ({ page }) => {
    const who = dataValue('REG_VARIABLE_SWITCHED_EMPLOYEE', 'QA employee switched to Variable');
    expected('Ruling (charter X-02): labels of the month for the switched employee are recorded.');
    await signIn(page, 'admin');
    const first = new Date(today().getFullYear(), today().getMonth(), 1);
    const { headers, rows } = await statusTable(page, first, addDays(today(), -1), who);
    const labels = [...new Set(rows.map((r) => hoursOf(headers, r)))];
    actual(`${who}: ${rows.length} rows; labels ${labels.join(', ')}. (Ruling pending — recorded only.)`);
    test.info().annotations.push({ type: 'Note', description: 'Awaiting ruling X-02 (MON-0033): no pass/fail on the labels themselves.' });
    expect(rows.length).toBeGreaterThan(0);
  });

  test('REG-ATT-062 Attendance lists sorted by Employee ID (D-61 part 3) @regression @attendance @prod-safe', async ({ page }) => {
    expected('Today\'s Attendance and Attendance Status rows sorted by Employee ID (N82).');
    await signIn(page, 'admin');
    const t = new TodaysAttendancePage(page); await t.open();
    const idsToday = await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => ((r.querySelectorAll('td')[0] || {}).innerText || '').trim()).filter(Boolean));
    const st = await statusBranchToday(page);
    const ii = col(st.headers, /Employee ID/i);
    const idsStatus = st.rows.map((r) => r[ii >= 0 ? ii : 0]);
    const sorted = (a) => JSON.stringify(a) === JSON.stringify([...a].sort((x, y) => x.localeCompare(y, undefined, { numeric: true })));
    actual(`Today's first IDs ${idsToday.slice(0, 6).join(', ')} (sorted ${sorted(idsToday)}); Status first IDs ${idsStatus.slice(0, 6).join(', ')} (sorted ${sorted(idsStatus)}).`);
    if (!sorted(idsToday) || !sorted(idsStatus)) failureType('Known defect', 'D-61 (part 3) still present');
    expect(sorted(idsToday)).toBe(true);
    expect(sorted(idsStatus)).toBe(true);
  });

  test('REG-ATT-063 A daily attendance row every day (D-69) @regression @attendance @prod-safe', async ({ page }) => {
    const from = addDays(today(), -14); const to = addDays(today(), -1);
    expected(`${NAME()} has one Attendance Status row for each of the 14 days ${listFormat(from)}–${listFormat(to)}.`);
    await signIn(page, 'admin');
    const { headers, rows } = await statusTable(page, from, to, NAME());
    const di = col(headers, /Date/i);
    const days = new Set(rows.filter((r) => r.join(' ').includes(NAME())).map((r) => r[di >= 0 ? di : 0]));
    actual(`Distinct days with a row: ${days.size} of 14 (${[...days].join(', ')}).`);
    if (days.size < 14) failureType('Known defect', 'D-69 still present (US3)');
    expect(days.size).toBe(14);
  });
});
