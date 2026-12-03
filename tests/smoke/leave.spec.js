// ------------------------------------------------------------------
// SMOKE — Leave Management (approved 27-Nov-2026, Smoke_Test_Cases_v0.1.md §4)
// Employee = the "Employee" login of the run (the Run-as employee), Admin = the "Admin" login.
// The leave request created by LV-01 is left Pending (nothing is cancelled or deleted).
// Never on Production.
// ------------------------------------------------------------------
const { test, expect } = require('../../utils/fixtures');   // includes the app-file cache
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { ApplyLeavePage, LeaveStatusPage } = require('../../pages/LeavePages');
const { accounts, hasAccount, employeeFact } = require('../../config/environments');
const { addDays, isWeekday, listFormat } = require('../../utils/datePicker');
const { expected, actual, failureType } = require('../../utils/testCase');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { startToastLog, toastsSince, expectMessage } = require('../../utils/toasts');
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)
const { dropSession } = require('../../utils/api');

let LEAVE_TYPE = '';   // a leave type the Run-as Employee holds a balance in: the organisation's own (Test Data "Leave type", else found / created) - never a fixed name (2-Dec-2026)
useTenantLeaveTypes(test, 1, ([t]) => { LEAVE_TYPE = t; });

async function signIn(page, who) {
  await dropSession(page);   // a second sign-in in one test (SMK-LV-06: Admin, then Employee) must start signed out
  const login = new LoginPage(page);
  await login.open();
  await login.login(accounts[who].username, accounts[who].password);
  await new DashboardPage(page).waitUntilLoaded();
}

test.describe('Smoke › Leave', () => {
  test.describe.configure({ mode: 'serial' });   // LV-02, 03, 05 use the request from LV-01
  let target = null;          // the leave date used by this run
  let employeeName = '';

  test.beforeAll(() => { test.skip(!hasAccount('EMPLOYEE'), 'Test-data issue: no Employee login for this server.'); });

  test('SMK-LV-01 Employee applies for a one-day leave @smoke @leave', async ({ page }) => {
    expected('Success toast containing "Leave submitted"; Number of Leaves = 1.');
    await signIn(page, 'employee');
    employeeName = (await page.locator('p.font-semibold, p.text-sm').first().innerText().catch(() => '')).trim();

    // Choose a working day at least 7 days ahead that has no leave yet (so reruns never clash)
    const status = new LeaveStatusPage(page);
    await status.open();
    const existing = (await status.listedStartDates()).join(' ');
    target = addDays(new Date(), 7);
    while (!isWeekday(target) || existing.includes(listFormat(target))) target = addDays(target, 1);

    const apply = new ApplyLeavePage(page);
    await apply.open();
    await apply.chooseType(LEAVE_TYPE);                 // Step 2
    await apply.chooseDates(target);                    // Step 3 (Full Day is the default)
    await expect(apply.numberOfLeaves).toHaveValue(/^1(\.0)?$/);
    await apply.reason.fill('QA Auto smoke');           // Step 4
    const mark = await startToastLog(page);
    await apply.submit();                               // Step 5

    // The toast log keeps the message after the toast has gone; another message is reported as what HRMNest showed
    const ok = await expectMessage(page, mark, /Leave submitted/i, { waitMs: 60_000, what: 'a success toast containing "Leave submitted"' });
    actual(`"${ok}" for ${LEAVE_TYPE} on ${listFormat(target)}; Number of Leaves 1.`);
    test.info().annotations.push({ type: 'Created data', description: `Leave request ${LEAVE_TYPE} ${listFormat(target)} (Pending) for ${employeeName}` });
  });

  test('SMK-LV-02 The request appears in the employee\'s Leave Status @smoke @leave', async ({ page }) => {
    test.skip(!target, 'Needs the request from SMK-LV-01.');
    expected('Row with the employee, Casual Leave, 1 day, the target date as start and end, status Pending.');
    await signIn(page, 'employee');
    const status = new LeaveStatusPage(page);
    await status.open();
    const row = status.row(listFormat(target), LEAVE_TYPE);
    await expect(row).toBeVisible();
    await expect(row).toContainText('Pending');
    actual(`Row: ${(await row.innerText()).replace(/\s+/g, ' ')}`);
  });

  test('SMK-LV-03 The Admin sees the request @smoke @leave', async ({ page }) => {
    test.skip(!target, 'Needs the request from SMK-LV-01.');
    expected('Admin View (pre-filtered to Pending) shows the employee\'s row with the dates, Casual Leave, 1, Pending.');
    await signIn(page, 'admin');
    const status = new LeaveStatusPage(page);
    await status.open();
    await status.switchToAdmin.click();
    await pause(page, 2000);
    if (employeeName) { await status.search.fill(employeeName); await status.search.press('Enter'); await pause(page, 2000); }
    const row = status.row(listFormat(target), LEAVE_TYPE);
    await expect(row).toBeVisible({ timeout: 20_000 });
    await expect(row).toContainText('Pending');
    actual(`Admin View row: ${(await row.innerText()).replace(/\s+/g, ' ')}`);
  });

  test('SMK-LV-05 A second leave on the same date is refused @smoke @leave @negative', async ({ page }) => {
    test.skip(!target, 'Needs the request from SMK-LV-01.');
    expected('"Error — Leave already applied on the date"; no second request.');
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page);
    await apply.open();
    await apply.chooseType(LEAVE_TYPE);
    await apply.chooseDates(target);
    const mark = await startToastLog(page);
    await apply.submit();
    const err = await expectMessage(page, mark, /already applied/i, { waitMs: 60_000, inline: true, what: 'the message "Error — Leave already applied on the date"' });
    actual(`Refused: "${err}".`);
  });
});

test.describe('Smoke › Leave › Validation', () => {
  test.beforeAll(() => { test.skip(!hasAccount('EMPLOYEE'), 'Test-data issue: no Employee login for this server.'); });

  test('SMK-LV-04 Submit with required fields empty is blocked @smoke @leave @negative', async ({ page }) => {
    expected('Leave Type, Start Date and End Date are marked; no message text; nothing submitted.');
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page);
    await apply.open();
    await apply.submit();
    await pause(page, 2000);
    await expect(page.getByText(/Leave submitted/i)).toHaveCount(0);
    await expect(page).toHaveURL(/applyleave/);
    const red = await page.locator('button, input, textarea').evaluateAll((els) => els.filter((e) => /239, 68, 68|220, 38, 38|255, 0, 0/.test(getComputedStyle(e).borderColor)).length);
    actual(`Nothing submitted; ${red} field(s) marked red; message: "${await apply.toastText() || 'none'}".`);
    expect(red, 'required fields marked').toBeGreaterThan(0);
  });

  test('SMK-LV-06 Leave starting on a holiday or weekend is refused @smoke @leave @negative', async ({ page }) => {
    expected('"Cannot apply leave on holidays"; not submitted.');
    // a day that IS a weekend for this employee (2-Dec-2026: the Run-as employee may have no Sunday weekend, so a "weekend"
    // leave was saved as a normal leave). Read in the run as the Admin sees it — the employee's Weekend Holidays and that
    // policy's Type ("All-Sunday") — so it works for every tester; test data "Run-as employee weekend day" only overrides.
    let td = {}; try { td = JSON.parse(process.env.TESTLAB_TEST_DATA || '{}'); } catch { td = {}; }
    let weekendDay = String(td['run-as employee weekend day'] || '').trim();
    if (!weekendDay) {
      await signIn(page, 'admin');
      const who = (() => { try { return JSON.parse(process.env.TESTLAB_LOGINS || '[]').find((l) => /^employee$/i.test(l.role || ''))?.name || ''; } catch { return ''; } })() || employeeFact('NAME');
      weekendDay = who ? await require('../../utils/orgFacts').weekendDayOf(page, who).catch(() => '') : '';
      if (weekendDay) test.info().annotations.push({ type: 'Note', description: `Weekend day of ${who} read from Weekend Holidays: ${weekendDay}` });
    }
    const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const dow = DAYS.indexOf(weekendDay.toLowerCase());
    if (dow < 0) {
      failureType('Test-data issue', 'the Run-as employee has no weekly weekend day (no "All-<day>" policy in Weekend Holidays) — nothing was applied');
      test.skip(true, 'Test-data issue: the Run-as employee has no weekly weekend day in Weekend Holidays. Nothing was applied.');
    }
    await signIn(page, 'employee');
    let sunday = addDays(new Date(), 7);
    while (sunday.getDay() !== dow) sunday = addDays(sunday, 1);
    const apply = new ApplyLeavePage(page);
    await apply.open();
    await apply.chooseType(LEAVE_TYPE);
    await apply.chooseDates(sunday);
    const mark = await startToastLog(page);
    await apply.submit();
    // every message from the click on (a fixed 3-s pause then "the toast on screen now" missed slower answers)
    const msg = (await toastsSince(page, mark, 30_000, /holiday|weekend|submitted|error|cannot|not allowed/i)).join(' / ');
    const submitted = /Leave submitted/i.test(msg) ? 1 : await page.getByText(/Leave submitted/i).count();
    actual(`Sunday ${listFormat(sunday)}: message "${msg || 'none'}"; submitted: ${submitted ? 'YES' : 'no'}.`);
    if (submitted) {
      failureType('Application defect (to confirm)', `a leave on Sunday ${listFormat(sunday)} was accepted — check the employee's weekend policy (Variable roster employees may not have Sunday as weekend)`);
      test.info().annotations.push({ type: 'Created data', description: `Leave request ${LEAVE_TYPE} ${listFormat(sunday)} (accepted)` });
    }
    expect(submitted, 'weekend leave must not be submitted').toBe(0);
    if (!/holiday|weekend/i.test(msg)) failureType('Application defect (to confirm)', `not submitted, but the message was "${msg || 'none'}" instead of "Cannot apply leave on holidays"`);
    expect(msg).toMatch(/holiday|weekend/i);
  });
});
