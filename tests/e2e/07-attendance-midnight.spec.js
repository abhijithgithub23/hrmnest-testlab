// ------------------------------------------------------------------
// E2E — Attendance › Midnight processing, automatic check-out (C5.3.10) and workflows WF-60 / WF-61:
// E2E-ATT-073 … 078. Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md,
// "# Part: Attendance and Shifts" (approved 29-Nov-2026). Manual: C05_Attendance. Added, not run.
// Every case needs the tester's yes (RUN_YES=<ID> or "all"): branch time-zone moves via
// crossBranchMidnight on <ENV>_EMPLOYEE_BRANCH (logged in Cleanup_Pending.md), file download.
// Organisation-wide settings (Enable night shifts CFG-093, Auto check-out CFG-095/096) are NOT changed
// here: the test reads General Info and skips as test data when the setting is not as the case needs.
// Optional .env: E2E_NIGHT_SHIFT (name of the overnight QA shift 22:00→06:00 allocated to the Run-as employee),
//   E2E_ATT_SHIFT_END ("HH:MM" end of the Run-as employee's allocated shift, E2E-ATT-076), E2E_ATT_AUTO_GRACE_MIN.
// ------------------------------------------------------------------
const fs = require('fs');
const { test, expect, expected, actual, failureType, signIn, openMenu, tableHeaders, tableRows, needsYes } = require('../../utils/sanity');
const { CheckInPage, TodaysAttendancePage, AttendanceStatusPage } = require('../../pages/AttendancePages');
const { LeaveStatusPage } = require('../../pages/LeavePages');
const { pickDate, addDays, listFormat } = require('../../utils/datePicker');
const { crossBranchMidnight } = require('../../utils/timeTravel');
const { employeeFact, envKey, needEmployee } = require('../../config/environments');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

/** The Run-as employee's name; skips the test as a test-data issue when it is missing. */
const NAME = () => needEmployee('NAME');
const BRANCH = employeeFact('BRANCH');
const ZONE = `moves QA branch ${BRANCH || '<ENV>_EMPLOYEE_BRANCH'} time zone so its midnight is minutes away`;
const pad = (n) => String(n).padStart(2, '0');
const ddmmyy = (d) => [d.getDate(), d.getMonth() + 1, d.getFullYear() % 100].map(pad).join('/');

function dataValue(key, what) {
  const v = process.env[key] || '';
  test.skip(!v, `Test data: ${what} not set (${key} in .env).`);
  return v;
}
function closeDay(page, opts) {
  return crossBranchMidnight(page, { branch: BRANCH, signInAdmin: () => signIn(page, 'admin'), ...opts });
}
const branchDay = (moved) => { const l = new Date(Date.now() + moved.offset * 60_000); return new Date(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate()); };

/** Hours label + row text of NAME for one day on Attendance Status. */
async function statusFor(page, day) {
  const s = new AttendanceStatusPage(page); await s.open();
  const rows = await s.filter(day, NAME()).catch(() => []);
  const text = rows.join(' || ');
  const label = (text.match(/(Updating|Missing punch|Weekend|Holiday|Unapproved leave|\d{2}:\d{2}|-)\s*$/i) || ['', ''])[1];
  return { text, label };
}

/** NAME's Unapproved rows for a day (Leave Status › Admin View). */
async function unapproved(page, day) {
  const ls = new LeaveStatusPage(page); await ls.open(); await ls.switchToAdmin.click(); await pause(page, 2000);
  await page.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
  await ls.search.fill(NAME()); await ls.search.press('Enter'); await pause(page, 2500);
  return (await tableRows(page)).filter((r) => /Unapproved/.test(r) && r.includes(listFormat(day)));
}

/** Self session (check in, wait, check out) for the employee. */
async function selfPair(page, waitMs = 62_000) {
  await signIn(page, 'employee');
  const ci = new CheckInPage(page); await ci.open();
  if (await ci.state() === 'active') { await ci.press(ci.checkOutButton); await ci.open(); }
  const a = await ci.press(ci.checkInButton);
  if (/too early/i.test(a.serverMessage)) test.skip(true, `Test data: outside the check-in window (${a.serverMessage}).`);
  await page.waitForTimeout(waitMs); await ci.open();
  const b = await ci.press(ci.checkOutButton);
  test.info().annotations.push({ type: 'Created data', description: `Check-in/out pair for ${NAME()}` });
  return { a, b };
}

/** General Info checkbox (by label) ticked? */
async function settingTicked(page, label) {
  await openMenu(page, 'Organization', 'General Info', '/app/organization/general');
  const row = page.getByText(label).first().locator('xpath=ancestor::*[.//button[@role="checkbox"] or .//input[@type="checkbox"]][1]');
  const box = row.locator('button[role=checkbox], input[type=checkbox]').first();
  return (await box.getAttribute('aria-checked').catch(() => null)) === 'true' || await box.isChecked().catch(() => false);
}

test.describe('E2E › Attendance › Midnight processing (C5.3.10)', () => {
  test.slow();

  test('E2E-ATT-073 Classification runs at 12:00 AM; today not final; no manual recalculation @e2e @attendance', async ({ page }) => {
    needsYes('E2E-ATT-073', `branch time-zone move (midnight): ${ZONE}; ${NAME()} makes one session that day`);
    expected('No manual recalculation control. Before midnight Updating; after 12:00 AM branch time the day is final (HH:MM).');
    test.setTimeout(60 * 60_000);
    let day; let before = {}; let controls = 0;
    const { result } = await closeDay(page, {
      before: async (moved) => {
        day = branchDay(moved);
        await selfPair(page);
        await signIn(page, 'admin');
        for (const url of ['/app/attendance/today', '/app/attendance/status']) {   // 1. any recalculate control?
          await page.goto(url, { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
          controls += await page.getByRole('button', { name: /recalculat|re-?process|regenerate/i }).count();
        }
        before = await statusFor(page, day);                              // 3. before midnight
      },
      check: async () => { await signIn(page, 'admin'); const s = await statusFor(page, day); return /^\d{2}:\d{2}$/.test(s.label) ? s : null; },   // 3. after
    });
    actual(`Recalculate controls ${controls}; before: ${before.text} ("${before.label}"); after: ${result ? result.text : 'not final'}.`);
    expect(controls).toBe(0);
    expect(before.label).toMatch(/Updating/i);
    expect(result, 'day final with HH:MM').toBeTruthy();
  });

  test('E2E-ATT-074 Working day with no punch → Unapproved for every employee @e2e @attendance', async ({ page }) => {
    needsYes('E2E-ATT-074', `branch time-zone move (midnight): ${ZONE}; ${NAME()} must not punch that day`);
    expected('Unapproved leave record created for the Run-as employee, incl. branch without a policy and before the policy\'s Effective From. Attendance Status Missing punch. Currently US3 creates none (E04) — record.');
    test.setTimeout(60 * 60_000);
    let day;
    const { result } = await closeDay(page, {
      before: async (moved) => {
        day = branchDay(moved);
        await signIn(page, 'employee'); const ci = new CheckInPage(page); await ci.open();
        test.skip(!/No attendance records found for today/i.test(await ci.historyText()), `Test data: ${NAME()} already punched on the branch day.`);
        test.skip([0, 6].includes(day.getDay()), 'Test data: the branch day is a weekend.');
      },
      check: async () => {                                                // 2. Leave Status for the day
        await signIn(page, 'admin');
        const s = await statusFor(page, day);
        if (!s.label || /Updating/i.test(s.label)) return null;
        return { s, un: await unapproved(page, day) };
      },
    });
    actual(`Day ${day && listFormat(day)}: Status "${result && result.s.text}"; Unapproved ${result ? result.un.join(' || ') || 'none' : '-'}.`);
    expect(result).toBeTruthy();
    expect(result.s.label).toMatch(/Missing punch/i);
    if (envKey === 'us3' && !result.un.length) failureType('Known defect', 'E04: US3 creates no Unapproved records');
    expect(result.un.length, 'Unapproved leave record').toBeGreaterThan(0);
  });

  test('E2E-ATT-075 Overnight shift attendance counted on its start date @e2e @attendance', async ({ page }) => {
    needsYes('E2E-ATT-075', `organisation-wide setting (read only, set by the tester) + branch time-zone move (midnight): ${ZONE}; session across midnight`);
    expected('Whole session counted on the start date; next day not flagged (intended; Unverified OI-740).');
    test.setTimeout(90 * 60_000);
    dataValue('E2E_NIGHT_SHIFT', 'overnight QA shift (22:00→06:00) allocated to the employee for the closing day');
    await signIn(page, 'admin');
    test.skip(!(await settingTicked(page, /Enable night shifts/i)), 'Test data: General Info "Enable night shifts" is OFF (the tester sets it first).');
    let day;
    const { result } = await closeDay(page, {
      minMinutes: 8,
      before: async (moved) => {                                          // 1. check in before midnight
        day = branchDay(moved);
        await signIn(page, 'employee'); const ci = new CheckInPage(page); await ci.open();
        if (await ci.state() !== 'active') await ci.press(ci.checkInButton);
        test.info().annotations.push({ type: 'Created data', description: `Overnight session for ${NAME()} from ${listFormat(day)}` });
      },
      check: async () => {                                                // check out after midnight, then filter both dates
        await signIn(page, 'employee'); const ci = new CheckInPage(page); await ci.open();
        if (await ci.state() === 'active') await ci.press(ci.checkOutButton);
        await signIn(page, 'admin');
        const a = await statusFor(page, day); const b = await statusFor(page, addDays(day, 1));
        return /\d{2}:\d{2}/.test(a.label) ? { a, b } : null;
      },
    });
    actual(`Start day ${day && listFormat(day)}: ${result && result.a.text}; next day: ${result && result.b.text} (OI-740 unverified).`);
    expect(result, 'session counted on the start date').toBeTruthy();
    expect(result.b.label, 'next day not flagged').not.toMatch(/Missing punch|Unapproved/i);
  });

  test('E2E-ATT-076 Automatic check-out at shift end + grace, marked for HR @e2e @attendance', async ({ page }) => {
    needsYes('E2E-ATT-076', `organisation-wide setting (read only, set by the tester) + branch time-zone move: ${ZONE}; open session past shift end + grace`);
    expected('Session closed automatically at shift end + grace and marked for HR (intended; Unverified OI-636/OI-740). No Unapproved for missing check-out.');
    test.setTimeout(120 * 60_000);
    const END = dataValue('E2E_ATT_SHIFT_END', '"HH:MM" end of the shift allocated to the employee (just after the branch midnight, e.g. 00:30)');
    const GRACE = Number(process.env.E2E_ATT_AUTO_GRACE_MIN || 2);
    const [h, m] = END.split(':').map(Number); const endMin = h * 60 + m;
    await signIn(page, 'admin');
    test.skip(!(await settingTicked(page, /Auto(matic)? check-?out/i)), 'Test data: General Info automatic check-out (CFG-095) is OFF (the tester sets it first).');
    let day; let midnightAt;
    const { result } = await closeDay(page, {
      minutes: endMin + GRACE + 20,
      before: async (moved) => {                                          // 1. check in, do not check out
        day = branchDay(moved); midnightAt = Date.now() + moved.midnightInMin * 60_000;
        await signIn(page, 'employee'); const ci = new CheckInPage(page); await ci.open();
        if (await ci.state() !== 'active') await ci.press(ci.checkInButton);
        test.info().annotations.push({ type: 'Created data', description: `Open session for ${NAME()} (auto check-out case)` });
      },
      check: async () => {                                                // 2–3. past end + grace: widget, Today's, Status
        if ((Date.now() - midnightAt) / 60_000 < endMin + GRACE + 2) return null;
        await signIn(page, 'employee'); const ci = new CheckInPage(page); await ci.open();
        const state = await ci.state(); const hist = await ci.historyText();
        await signIn(page, 'admin');
        const t = new TodaysAttendancePage(page); await t.open();
        const row = ((await t.rowOf(NAME())) || []).join(' · ');
        return { state, hist, row, status: await statusFor(page, day), un: await unapproved(page, day) };
      },
    });
    actual(result ? `Widget ${result.state}; history ${result.hist.slice(0, 160)}; Today's ${result.row}; Status ${result.status.text}; Unapproved ${result.un.length} (OI-636/OI-740).` : 'not read');
    expect(result).toBeTruthy();
    expect(result.state, 'session closed automatically').not.toBe('active');
    expect(result.un, 'no Unapproved for the missing check-out').toEqual([]);
  });
});

test.describe('E2E › Attendance › Workflows (WF-60, WF-61)', () => {
  test.slow();

  test('E2E-ATT-077 WF-60 full self check-in day end to end @e2e @attendance', async ({ page }) => {
    needsYes('E2E-ATT-077', `branch time-zone move (midnight): ${ZONE}; ${NAME()} checks in and out twice`);
    expected('Toasts ATT-MSG-001/002; Today\'s Attendance counter + HH:MM; status Updating then HH:MM = sum of sessions; report and timesheet consistent.');
    test.setTimeout(75 * 60_000);
    let day; const seen = {};
    const { result } = await closeDay(page, {
      minMinutes: 10,
      before: async (moved) => {
        day = branchDay(moved);
        seen.p1 = await selfPair(page); seen.p2 = await selfPair(page);   // 1. twice
        await signIn(page, 'admin');
        const t = new TodaysAttendancePage(page); await t.open();         // 2. Today's
        seen.total = await t.totalCheckedIn(); seen.row = ((await t.rowOf(NAME())) || []).join(' · ');
        seen.before = await statusFor(page, day);                         // 3. Status today
      },
      check: async () => {                                                // 4. after midnight
        await signIn(page, 'admin');
        const s = await statusFor(page, day);
        if (!/^\d{2}:\d{2}$/.test(s.label)) return null;
        await openMenu(page, 'Reports', 'Attendance Report', '/app/reports/attendance');
        const report = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
        await openMenu(page, null, 'Timesheets', '/app/timesheets');
        const ts = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
        return { s, report, ts };
      },
    });
    actual(`Toasts "${seen.p1.a.toasts}" / "${seen.p1.b.toasts}"; Today's total ${seen.total}, row ${seen.row}; before ${seen.before.label}; after ${result ? result.s.text : 'not final'}.`);
    expect(seen.p1.a.toasts).toMatch(/successfully checked in/i);
    expect(seen.p1.b.toasts).toMatch(/successfully checked out/i);
    expect(seen.total).toBeGreaterThanOrEqual(1);
    expect(seen.row).toMatch(/\d{2}:\d{2}\s*$/);
    expect(seen.before.label).toMatch(/Updating/i);
    expect(result, 'HH:MM after the close').toBeTruthy();
    expect(seen.row, 'Status hours = Today\'s hours').toContain(result.s.label);
  });

  test('E2E-ATT-078 WF-61 upload end to end @e2e @attendance', async ({ page }) => {
    needsYes('E2E-ATT-078', 'file download (Attendance template) + upload for the QA employee');
    expected('As E2E-ATT-052/060/069: stored pairs replace the day; lists correct.');
    test.skip(!BRANCH, 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await signIn(page, 'admin');
    const t = new TodaysAttendancePage(page); await t.open();
    const id = (((await t.rowOf(NAME())) || [])[0] || '').trim();
    test.skip(!id, `Test data: ${NAME()} not found on Today's Attendance.`);
    let day = addDays(new Date(), -45); while ([0, 6].includes(day.getDay())) day = addDays(day, -1);
    const s = new AttendanceStatusPage(page); await s.open();
    await s.uploadButton.click();                                         // 1. dialog: dates, Branch, Download
    const d = page.locator('[role="dialog"]').filter({ hasText: 'Upload Attendance' }).last();
    await pickDate(page, d.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).nth(0), day);
    await pickDate(page, d.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).nth(1), day);
    await d.getByRole('combobox').first().click();
    await page.locator('[cmdk-item]').filter({ hasText: new RegExp(`^\\s*${BRANCH}\\s*$`) }).first().click();
    const [x] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), d.getByText(/Download Attendance Template/i).first().click()]);
    const tpl = test.info().outputPath(x.suggestedFilename()); await x.saveAs(tpl);
    await page.keyboard.press('Escape');
    const file = test.info().outputPath('att078.csv');                     // 2. rows for the Run-as employee
    fs.writeFileSync(file, `Date,Employee Name,Employee ID,Check-In,Check-Out\r\n${ddmmyy(day)},${NAME()},${id},09:00:00,17:30:00\r\n${ddmmyy(day)},${NAME()},${id},09:00:00,17:30:00\r\n${ddmmyy(day)},${NAME()},QA999,09:00:00,17:30:00\r\n`);
    const r = await s.upload({ date: day, branch: BRANCH, file });         // 3. Upload File
    test.info().annotations.push({ type: 'Created data', description: `Upload ${listFormat(day)} 09:00–17:30 for ${NAME()}` });
    const lists = [];
    for (const b of ['View Records', 'View Error Records', 'View Skipped Records']) {   // 4. three lists
      await page.getByRole('button', { name: new RegExp(`^\\s*${b}\\s*$`, 'i') }).last().click().catch(() => {});
      await pause(page, 2000);
      lists.push(`${b}: ${await page.locator('[role=dialog]').last().locator('tbody tr').count()}`);
      await page.keyboard.press('Escape'); await page.waitForTimeout(800);
    }
    const st = (await new AttendanceStatusPage(page).open().then(() => new AttendanceStatusPage(page).filter(day, NAME()))).join(' || ');   // 5.
    actual(`Template ${x.suggestedFilename()}; toast "${r.toast}"; lists ${lists.join(', ')}; Status ${listFormat(day)}: ${st}.`);
    expect(r.toast).toMatch(/File Uploaded Successfully/i);
    expect(lists.join(' ')).toMatch(/View Records: 1.*View Error Records: 1.*View Skipped Records: 1/);
    expect(st).toMatch(/09:00\s*AM.*05:30\s*PM/i);
    expect(st, 'single pair (day replaced)').not.toMatch(/\+\s*\d/);
  });
});
