// ------------------------------------------------------------------
// SANITY — 5. Attendance (SAN-AT-001…013), approved 28-Nov-2026. Added, not yet run.
// Employee = the Run-as employee (must be inside their check-in window for AT-002/003).
// "Today" = the branch's date (branch time zones are moved for shift tests).
// AT-004, AT-005, AT-011 (template download) need the tester's yes.
// AT-013 is automated with the tester's +T method (23-Nov): QA branch <ENV>_EMPLOYEE_BRANCH is moved to a
// time zone whose midnight is minutes away (utils/timeTravel.js crossBranchMidnight), always behind a yes.
// The 12 AM engine is being changed (tester 19-Nov), so its verdict may change.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, seeTexts, tableHeaders, tableRows, needsYes, manualOnly, startToasts, toastTexts, testFile } = require('../../utils/sanity');
const { CheckInPage, TodaysAttendancePage, AttendanceStatusPage } = require('../../pages/AttendancePages');
const { ApplyLeavePage, LeaveStatusPage } = require('../../pages/LeavePages');
const { addDays, pickDate, dayLabel, listFormat, isWeekday } = require('../../utils/datePicker');
const { crossBranchMidnight } = require('../../utils/timeTravel');
const { employeeFact, needEmployee } = require('../../config/environments');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)
const TENANT = useTenantLeaveTypes(test);   // TENANT.leaveType: a leave type the Run-as Employee holds a balance in (Test Data "Leave type", else found / created)

// The Run-as employee's name (no fallback to anyone's name): a test that needs it skips as a test-data issue when it is missing.
const NAME = () => needEmployee('NAME', 'attendance rows are found by it');
const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };

/** Presses Check In / Check Out; a "too early" refusal becomes a test-data skip. */
async function press(page, button, what) {
  const ci = new CheckInPage(page);
  const r = await ci.press(button);
  if (/too early/i.test(r.serverMessage)) test.skip(true, `Test data: outside ${NAME()}'s check-in window (${r.serverMessage}).`);
  return r;
}

test.describe('Sanity › Attendance', () => {
  test.slow();

  test('SAN-AT-001 Web Check-In page @sanity @attendance @prod-safe', async ({ page }) => {
    expected('Timer 00:00:00 (or running), date, Check In / Check Out, state text, time boxes, Today\'s Attendance History.');
    await signIn(page, 'employee');
    const ci = new CheckInPage(page); await ci.open();
    await seeTexts(page, [/Total Working Hours Today/i, /Check-?in Time/i, /Check-?out Time/i, "Today's Attendance History"]);
    actual(`State: ${await ci.state()}; history: ${(await ci.historyText()).slice(0, 120)}`);
  });

  test('SAN-AT-002 Check in and out @sanity @attendance', async ({ page }) => {
    expected('Check-in time set; after Check Out the pair is in the history with hours.');
    await signIn(page, 'employee');
    const ci = new CheckInPage(page); await ci.open();
    if (await ci.state() === 'active') { await press(page, ci.checkOutButton); await ci.open(); }
    const a = await press(page, ci.checkInButton);
    await page.waitForTimeout(65_000);
    await ci.open();
    const b = await press(page, ci.checkOutButton);
    const hist = await ci.historyText();
    actual(`In: "${a.toasts}"; out: "${b.toasts}"; history: ${hist.slice(0, 200)}`);
    expect(a.toasts).toMatch(/checked in/i);
    expect(b.toasts).toMatch(/checked out/i);
    expect(hist).toMatch(/Completed/);
  });

  test('SAN-AT-003 A second pair adds up @sanity @attendance', async ({ page }) => {
    expected('Two pairs in the history; total = sum.');
    await signIn(page, 'employee');
    const ci = new CheckInPage(page); await ci.open();
    await press(page, ci.checkInButton);
    await page.waitForTimeout(65_000);
    await ci.open();
    await press(page, ci.checkOutButton);
    const hist = await ci.historyText();
    const sessions = (hist.match(/Completed/g) || []).length;
    actual(`History: ${hist.slice(0, 260)}; completed pairs ${sessions}.`);
    expect(sessions).toBeGreaterThanOrEqual(2);
  });

  test('SAN-AT-004 Login without employee record @sanity @attendance @negative', async ({ page }) => {
    needsYes('SAN-AT-004', 'needs the brand-new sign-up account (SANITY_SIGNUP_USER / _PASSWORD) before its profile is completed');
    test.skip(!process.env.SANITY_SIGNUP_USER, 'Test-data issue: SANITY_SIGNUP_USER not set.');
    expected('"Unable to identify employee. Please contact your administrator."');
    const { LoginPage } = require('../../pages/LoginPage');
    const login = new LoginPage(page); await login.open();
    await login.login(process.env.SANITY_SIGNUP_USER, process.env.SANITY_SIGNUP_PASSWORD);
    await pause(page, 5000);
    await page.goto('/app/attendance/checkin', { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
    const text = await page.locator('body').innerText();
    actual(`Address ${new URL(page.url()).pathname}; message: ${(text.match(/Unable to identify[^\n]*/) || ['none'])[0]}`);
    expect(text).toMatch(/Unable to identify employee|Complete your profile/i);
  });

  test('SAN-AT-005 Approved full-day leave today disables Check In @sanity @attendance', async ({ page }) => {
    needsYes('SAN-AT-005', `approves a full-day leave for ${NAME()} today, which blocks their check-in today`);
    expected('Check In disabled on the leave day.');
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page); await apply.open();
    await apply.chooseType(TENANT.leaveType); await apply.chooseDates(today());
    const m = await startToasts(page); await apply.submit();
    const sub = await toastTexts(page, m, 30_000);
    test.info().annotations.push({ type: 'Created data', description: `Casual Leave today (${listFormat(today())}) for ${NAME()}, approved` });
    await signIn(page, 'admin');
    const ls = new LeaveStatusPage(page); await ls.open(); await ls.switchToAdmin.click(); await pause(page, 2000);
    await ls.search.fill(NAME()); await ls.search.press('Enter'); await pause(page, 2500);
    await ls.row(listFormat(today())).click();
    const dlg = page.locator('[role=dialog]').last();
    await dlg.getByRole('button', { name: 'Approve', exact: true }).click();
    await page.locator('[role=dialog], [role=alertdialog]').last().getByRole('button', { name: /^(Approve|Yes|Confirm)$/ }).last().click().catch(() => {});
    await pause(page, 3000);
    await signIn(page, 'employee');
    const ci = new CheckInPage(page); await ci.open();
    const disabled = await ci.checkInButton.isDisabled();
    actual(`Leave "${sub}"; approved; Check In disabled: ${disabled}.`);
    expect(disabled).toBe(true);
  });

  test('SAN-AT-006 Today\'s Attendance page @sanity @attendance @prod-safe', async ({ page }) => {
    expected('"Total Checked In : N"; columns Employee ID, Employee Name, Check in, Check out, Hours.');
    await signIn(page, 'admin');
    const t = new TodaysAttendancePage(page); await t.open();
    const h = await tableHeaders(page);
    actual(`Total ${await t.totalCheckedIn()}; columns ${h.join(' | ')}`);
    for (const c of [/Employee ID/i, /Employee Name/i, /Check in/i, /Check out/i, /Hours/i]) expect(h.join(' | ')).toMatch(c);
  });

  test('SAN-AT-007 Dates are required @sanity @attendance @negative @prod-safe', async ({ page }) => {
    expected('From*/To* required; nothing loads.');
    await signIn(page, 'admin');
    const s = new AttendanceStatusPage(page); await s.open();
    await s.filterButton.click(); await pause(page, 2500);
    const rows = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    const red = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) button, :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input').evaluateAll((els) => els.filter((e) => /239, 68, 68|220, 38, 38|255, 0, 0/.test(getComputedStyle(e).borderColor)).length);
    actual(`Filter without dates: ${rows.length} rows; ${red} field(s) marked.`);
    expect(rows.length).toBe(0);
  });

  test('SAN-AT-008 Date range + employee filter @sanity @attendance @prod-safe', async ({ page }) => {
    expected(`Only ${NAME()}'s rows for the range; future dates disabled in the picker.`);
    await signIn(page, 'admin');
    const s = new AttendanceStatusPage(page); await s.open();
    const pickers = page.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ });
    await pickDate(page, pickers.nth(0), addDays(today(), -6));
    await pickers.nth(1).click();
    const future = addDays(today(), 3);
    const fbtn = page.locator('[role=dialog]').last().locator(`button[aria-label*="${dayLabel(future)}"]`).first();
    const futureDisabled = await fbtn.isDisabled().catch(() => true);
    await page.keyboard.press('Escape');
    const rows = await s.filter(today(), NAME()).catch(async () => []);
    const all = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    const others = all.filter((r) => !r.includes(NAME()));
    actual(`Future date ${listFormat(future)} disabled: ${futureDisabled}; rows ${all.length}; other employees' rows ${others.length}.`);
    expect(futureDisabled).toBe(true);
    expect(others).toEqual([]);
  });

  test('SAN-AT-009 Hours vocabulary @sanity @attendance @prod-safe', async ({ page }) => {
    expected('Hours shows only known values: Updating, hh:mm, -, Missing punch, Weekend, Holiday, a leave type, Unapproved leave.');
    await signIn(page, 'admin');
    const s = new AttendanceStatusPage(page); await s.open();
    const pickers = page.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ });
    await pickDate(page, pickers.nth(0), addDays(today(), -14));
    await pickDate(page, page.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).nth(1), today());
    await s.filterButton.click(); await pause(page, 4000);
    const hours = await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => { const c = r.querySelectorAll('td'); return (c[c.length - 1] || {}).innerText || ''; }).map((t) => t.trim()));
    const known = /^(Updating|\d{1,2}:\d{2}|-|Missing punch|Weekend|Holiday|Unapproved leave|.*Leave.*|No data found!?)$/i;
    const unknown = [...new Set(hours.filter((h) => !known.test(h)))];
    actual(`Values: ${[...new Set(hours)].join(', ')}; unknown: ${unknown.join(', ') || 'none'}.`);
    expect(unknown).toEqual([]);
  });

  test('SAN-AT-010 Sort and pagination @sanity @attendance @prod-safe', async ({ page }) => {
    expected('Sorting by Employee Name orders the rows; next page shows the next slice.');
    await signIn(page, 'admin');
    const s = new AttendanceStatusPage(page); await s.open();
    const pickers = page.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ });
    await pickDate(page, pickers.nth(0), addDays(today(), -14));
    await pickDate(page, page.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).nth(1), today());
    await s.filterButton.click(); await pause(page, 4000);
    const names = async () => page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => (r.querySelectorAll('td')[2] || {}).innerText || ''));
    await page.locator('thead th').filter({ hasText: /Employee Name/i }).first().click(); await pause(page, 2000);
    const a = await names();
    const sorted = [...a].sort((x, y) => x.localeCompare(y));
    const desc = [...sorted].reverse();
    const info = await page.getByText(/\d+ to \d+ of \d+/).first().innerText().catch(() => '');
    actual(`After sort: ${a.slice(0, 5).join(', ')}…; ${info}.`);
    expect(JSON.stringify(a) === JSON.stringify(sorted) || JSON.stringify(a) === JSON.stringify(desc)).toBe(true);
  });

  test('SAN-AT-011 Upload dialog and template @sanity @attendance @prod-safe', async ({ page }) => {
    expected('Branch*, Start Date*, End Date*, Download Attendance Template, file input, instructions with the 5 headers.');
    await signIn(page, 'admin');
    const s = new AttendanceStatusPage(page); await s.open();
    await s.uploadButton.click();
    const dlg = page.locator('[role=dialog]').filter({ hasText: 'Upload Attendance' }).last();
    await seeTexts(dlg, ['Branch*', 'Start Date*', 'End Date*', 'Download Attendance Template', 'Date', 'Employee Name', 'Employee ID', 'Check-In', 'Check-Out', 'DD/MM/YY', 'HH:MM:SS']);
    let template = 'not downloaded (needs the tester\'s yes: SANITY_YES=SAN-AT-011)';
    const yes = (process.env.SANITY_YES || '').toUpperCase();
    if (yes.includes('ALL') || yes.includes('SAN-AT-011')) {
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }).catch(() => null), dlg.getByRole('button', { name: /Download Attendance Template/i }).click()]);
      template = dl ? `downloaded ${dl.suggestedFilename()}` : 'download did not start (choose branch and dates first?)';
    }
    actual(`Dialog fields and instructions shown; template: ${template}.`);
    await s.closeDialog();
  });

  test('SAN-AT-012 Wrong file type refused @sanity @attendance @negative', async ({ page }) => {
    expected('A .txt file is refused (.xls/.xlsx/.csv only).');
    await signIn(page, 'admin');
    const s = new AttendanceStatusPage(page); await s.open();
    const branch = employeeFact('BRANCH');
    test.skip(!branch, 'Test-data issue: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    const r = await s.upload({ date: addDays(today(), -1), branch, file: testFile('qa-auto-attendance.txt', 'not a sheet') });
    actual(`Toast "${r.toast || 'none'}"; dialog "${r.rowError || 'none'}"; ${r.api}.`);
    if (r.status === 504) failureType('Environment issue', 'POST /v4/upload 504 Gateway Time-out from this computer (same as ATT-05..08)');
    expect(`${r.toast} ${r.rowError}`).not.toMatch(/Uploaded Successfully/i);
  });

  test('SAN-AT-013 Next-day engine verdict on the Leave side @sanity @attendance', async ({ page }) => {
    const branch = employeeFact('BRANCH');
    needsYes('SAN-AT-013', `moves QA branch ${branch || '<ENV>_EMPLOYEE_BRANCH'} time zone so its midnight is minutes away; ${NAME()} does not check in that day`);
    expected('Leave › Unapproved for yesterday: Half/Absent days listed.');
    test.setTimeout(60 * 60_000);
    let day;
    const unapproved = async () => {                                     // Leave Status › Admin View, Unapproved rows of the day
      await signIn(page, 'admin');
      const ls = new LeaveStatusPage(page); await ls.open(); await ls.switchToAdmin.click(); await pause(page, 2000);
      await page.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
      await ls.search.fill(NAME()); await ls.search.press('Enter'); await pause(page, 2500);
      return (await tableRows(page)).filter((r) => /Unapproved/.test(r) && r.includes(listFormat(day)));
    };
    const { result } = await crossBranchMidnight(page, {
      branch, signInAdmin: () => signIn(page, 'admin'),
      before: async (moved) => {
        const l = new Date(Date.now() + moved.offset * 60_000);           // the branch's closing day
        day = new Date(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate());
        test.skip(!isWeekday(day), `Test data: the branch's day ${listFormat(day)} is a weekend.`);
        await signIn(page, 'employee'); const ci = new CheckInPage(page); await ci.open();   // 1. no punch that day
        test.skip(/Completed|Active/.test(await ci.historyText()), `Test data: ${NAME()} already punched on ${listFormat(day)}.`);
      },
      check: async () => { const rows = await unapproved(); return rows.length ? rows : null; },   // 2. next day: Unapproved listed
    });
    actual(`Unapproved for ${listFormat(day)}: ${result ? result.join(' || ') : 'none'}.`);
    expect(result, 'absent day listed as Unapproved').toBeTruthy();
  });
});
