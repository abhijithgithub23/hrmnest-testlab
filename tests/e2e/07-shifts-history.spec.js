// ------------------------------------------------------------------
// E2E — Shifts › Shift History (SHF-P-07, -M1), coverage requests (WF-73) and shift notifications
// (C6.3.11): E2E-SHF-056 … 061. Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md,
// "# Part: Attendance and Shifts" › Shifts (approved 29-Nov-2026). Manual: C06_Shifts. Added, not run.
// Coverage requests exist only on US13 (E04) → 057–060 skip elsewhere.
// Data: your organisation's Admin ('admin') + the Run-as employee ('employee') + second QA employee
//   (E2E_SECOND_EMPLOYEE_USER / _PASSWORD / _NAME, same designation; test-data skip without).
//   QA shift E2E_QA_SHIFT (default "QA Auto Shift Day"). Bell texts are read, mails are never opened.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, seeTexts, tableHeaders, tableRows, startToasts, toastTexts, dialog } = require('../../utils/sanity');
const { AllocationPage, ShiftCalendarPage } = require('../../pages/ShiftPages');
const { ApplyLeavePage, LeaveStatusPage } = require('../../pages/LeavePages');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { addDays, isWeekday, listFormat, pickDate } = require('../../utils/datePicker');
const { envKey, needEmployee } = require('../../config/environments');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)

const F = { get name() { return needEmployee('NAME'); } };
const QA_SHIFT = process.env.E2E_QA_SHIFT || 'QA Auto Shift Day';
const SECOND = process.env.E2E_SECOND_EMPLOYEE_NAME || '';
let TYPE = '';   // a leave type the Run-as Employee holds a balance in: the organisation's own (Test Data "Leave type", else found / created) - never a fixed name (2-Dec-2026)
useTenantLeaveTypes(test, 1, ([t]) => { TYPE = t; });

const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
function weekdayAhead(n) { let d = addDays(today(), n); while (!isWeekday(d)) d = addDays(d, 1); return d; }
const needSecond = () => test.skip(!SECOND || !process.env.E2E_SECOND_EMPLOYEE_USER, 'Test data: second QA employee (E2E_SECOND_EMPLOYEE_USER / _PASSWORD / _NAME) missing in .env.');
const us13Only = () => test.skip(envKey !== 'us13', 'US13 only: shift coverage requests exist on US13 (E04).');

async function signInSecond(page) {
  needSecond();
  if (page.url().startsWith('http')) { await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {}); await page.context().clearCookies(); }
  const login = new LoginPage(page); await login.open();
  await login.login(process.env.E2E_SECOND_EMPLOYEE_USER, process.env.E2E_SECOND_EMPLOYEE_PASSWORD);
  await new DashboardPage(page).waitUntilLoaded();
}

/** Manual allocation with optional staff (empty = open spots). */
async function allocate(page, shift, start, end, employees) {
  const alloc = new AllocationPage(page); await alloc.openManual();
  await page.getByRole('combobox').first().click();
  await page.locator('[cmdk-item]').filter({ hasText: new RegExp(`^\\s*${shift}\\s*$`) }).first().click();
  const pk = () => page.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ });
  await pickDate(page, pk().nth(0), start); await pickDate(page, pk().nth(1), end);
  await page.getByRole('button', { name: 'Filter', exact: true }).click(); await pause(page, 4000);
  await page.getByRole('button', { name: /Add Staff/i }).first().click();
  const panel = page.locator('[role="dialog"]').filter({ hasText: 'Add/Remove Staff' }).last();
  for (const e of employees) {
    await panel.getByText(/Assign Staff/i).first().locator('xpath=following-sibling::div').click().catch(() => panel.getByText(/Assign Staff/i).first().click());
    await pause(page, 1000);
    await panel.getByRole('combobox').last().click(); await pause(page, 1000);
    await page.locator('[cmdk-item]').filter({ hasText: e }).first().click();
  }
  if (employees.length) await panel.getByRole('switch').first().click().catch(() => {});
  await panel.getByRole('button', { name: 'Done' }).click();
  const m = await startToasts(page);
  await page.getByRole('button', { name: 'Allocate', exact: true }).click();
  const t = await toastTexts(page, m, 60_000, /Allocation|Success|Error|exists/i);
  if (/Successfully/i.test(t)) test.info().annotations.push({ type: 'Created data', description: `Allocation ${shift} ${listFormat(start)}–${listFormat(end)} → ${employees.join(', ') || 'open spots'}` });
  return t;
}

/** Bell texts (opens the bell panel). */
async function bell(page) {
  await page.locator('button:has(svg[class*="bell" i]), button[aria-label*="notification" i]').first().click().catch(() => {});
  await pause(page, 2000);
  const t = (await page.locator('[role=dialog], [data-radix-popper-content-wrapper]').last().innerText().catch(() => '')).replace(/\s+/g, ' ');
  await page.keyboard.press('Escape').catch(() => {});
  return t;
}

/** Employee applies a full-day leave on D. */
async function applyLeave(page, D) {
  await signIn(page, 'employee');
  const ap = new ApplyLeavePage(page); await ap.open(); await ap.chooseType(TYPE); await ap.chooseDates(D);
  await ap.reason.fill('QA Auto E2E coverage');
  const m = await startToasts(page); await ap.submit();
  const sub = await toastTexts(page, m, 30_000, /submitted|error|balance/i);
  test.skip(!/submitted/i.test(sub), `Test data: leave not applied ("${sub}").`);
  test.info().annotations.push({ type: 'Created data', description: `${TYPE} ${listFormat(D)} for ${F.name}` });
}

/** Admin opens the Review Leave Request of NAME's leave on D. Returns the dialog. */
async function openReview(page, D) {
  await signIn(page, 'admin');
  const ls = new LeaveStatusPage(page); await ls.open(); await ls.switchToAdmin.click(); await pause(page, 2000);
  await ls.search.fill(F.name); await ls.search.press('Enter'); await pause(page, 2500);
  await ls.row(listFormat(D), TYPE).click(); await pause(page, 2000);
  return dialog(page);
}

/** WF-73 set-up: the Run-as employee rostered on D, leave on D, Admin sends a coverage request to SECOND. Returns the send toast. */
async function sendCoverage(page, n) {
  needSecond();
  await signIn(page, 'admin');
  const D = weekdayAhead(n);
  await allocate(page, QA_SHIFT, D, D, [F.name]);
  await applyLeave(page, D);
  const rv = await openReview(page, D);
  const affected = (await rv.innerText()).replace(/\s+/g, ' ');
  await rv.getByPlaceholder(/Search employees/i).fill(SECOND).catch(() => {});
  await pause(page, 1500);
  await page.getByText(SECOND).last().click().catch(() => {});
  const m = await startToasts(page);
  await rv.getByRole('button', { name: /Send Request/ }).first().click();
  const sent = await toastTexts(page, m, 30_000, /request|error/i);
  test.info().annotations.push({ type: 'Created data', description: `Coverage request ${QA_SHIFT} ${listFormat(D)} → ${SECOND}` });
  return { D, sent, affected, review: (await rv.innerText().catch(() => '')).replace(/\s+/g, ' ') };
}

/** SECOND opens Shift History at the week of D and returns the row text. */
async function secondHistoryRow(page, D) {
  await signInSecond(page);
  await page.goto('/app/shifts/history?type=shift_coverage_request', { waitUntil: 'domcontentloaded' });
  await pause(page, 5000);
  for (let i = 0; i < 8 && !(await page.locator('tbody tr').filter({ hasText: QA_SHIFT }).count()); i++) {
    await page.getByRole('button', { name: '>' }).or(page.locator('button:has(svg[class*="right" i])')).first().click().catch(() => {});
    await page.waitForTimeout(2000);
  }
  return page.locator('tbody tr').filter({ hasText: QA_SHIFT }).first();
}

test.describe('E2E › Shifts › Shift History (SHF-P-07)', () => {
  test.slow();

  test('E2E-SHF-056 Shift History layout, empty state, week navigation (both roles) @e2e @shift @prod-safe', async ({ page }) => {
    expected('ⓘ "Track and view your shift coverage request history"; toolbar <, Week, date range, >; columns Shift Name, Shift Date, Start Time, End Time, Request Type, Status; empty "No data found!". Arrows move one week (must not open a month picker, OI-680). No Request Type filter.');
    for (const who of ['admin', 'employee']) {
      await signIn(page, who);
      await page.goto('/app/shifts/history', { waitUntil: 'domcontentloaded' });   // 1.
      await expect(page.getByText(/Shift History/).first()).toBeVisible({ timeout: 120_000 });
      await pause(page, 3000);
      await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').first().locator('svg[class*="info" i], [class*="info" i] svg').first().hover().catch(() => {});   // 2.
      await page.waitForTimeout(800);
      const tip = (await page.locator('[role=tooltip], [data-radix-popper-content-wrapper]').allInnerTexts().catch(() => [])).join(' ');
      const headers = await tableHeaders(page);
      const range0 = (await page.getByText(/\d{1,2} \w{3} \d{4}\s*-\s*\d{1,2} \w{3} \d{4}/).first().innerText().catch(() => '')).trim();
      await page.getByRole('button', { name: '>' }).or(page.locator('button:has(svg[class*="right" i])')).first().click().catch(() => {});   // 3.
      await pause(page, 1500);
      const monthPicker = await page.locator('[role=dialog]').count();
      const range1 = (await page.getByText(/\d{1,2} \w{3} \d{4}\s*-\s*\d{1,2} \w{3} \d{4}/).first().innerText().catch(() => '')).trim();
      const typeFilter = await page.getByRole('combobox').filter({ hasText: /Request Type/ }).count();
      actual(`${who}: tooltip "${tip}"; columns ${headers.join(' | ')}; range ${range0} → ${range1}; picker opened ${monthPicker} (OI-680); Request Type filter ${typeFilter}.`);
      expect(tip).toMatch(/Track and view your shift coverage request history/i);
      for (const h of ['Shift Name', 'Shift Date', 'Start Time', 'End Time', 'Request Type', 'Status']) expect(headers.join('|')).toContain(h);
      expect((new Date(range1.split(/\s*-\s*/)[0]) - new Date(range0.split(/\s*-\s*/)[0])) / 86_400_000, 'one week').toBe(7);
      expect(monthPicker, 'no month picker').toBe(0);
      expect(typeFilter).toBe(0);
    }
  });

  test('E2E-SHF-057 WF-73 send coverage request from a leave review @e2e @shift', async ({ page }) => {
    us13Only();
    expected('"Coverage request sent successfully" → "Request Sent · View (Request History) · Send Request Again". Bell "You have received a request to cover <shift> shift on <date>. Review and respond."; opens Shift History (?type=shift_coverage_request) on that week; row Request Type "Admin", Status Pending.');
    const { D, sent, affected, review } = await sendCoverage(page, 22);   // 1–2.
    await signInSecond(page);                                             // 3. bell
    await page.waitForTimeout(20_000);
    const b = await bell(page);
    const row = await secondHistoryRow(page, D);                          // 4.
    const rowText = (await row.innerText().catch(() => '')).replace(/\s+/g, ' ');
    actual(`Affected shifts: ${affected.slice(0, 160)}; send "${sent}"; review ${review.slice(0, 160)}; bell ${b.slice(0, 200)}; history row ${rowText}.`);
    expect(sent).toMatch(/Coverage request sent successfully/i);
    expect(review).toMatch(/Request Sent/);
    expect(b).toMatch(new RegExp(`You have received a request to cover ${QA_SHIFT} shift on .*Review and respond`));
    expect(rowText).toMatch(/Admin/);
    expect(rowText).toMatch(/Pending/);
  });

  test('E2E-SHF-058 Accept a coverage request @e2e @shift', async ({ page }) => {
    us13Only();
    expected('"Accept Request?" / "Are you sure you want to accept this shift coverage request?" with confirm/cancel; cancel keeps Pending. Confirm: "Shift request accepted successfully"; Status Accepted; allocation moves to the accepter immediately (leave still pending); review shows "Request Accepted by <name>"; requester bell "<employee> has accepted your request to cover <shift> shift on <date>."');
    const { D } = await sendCoverage(page, 23);
    const row = await secondHistoryRow(page, D);
    const status = row.getByRole('combobox').or(row.getByRole('button')).last();
    await status.click(); await page.locator('[cmdk-item], [role=option], [role=menuitem]').filter({ hasText: /^Accept$/ }).first().click();   // 1.
    const conf = page.locator('[role=dialog], [role=alertdialog]').last();
    const confText = (await conf.innerText()).replace(/\s+/g, ' ');       // 2. cancel
    await conf.getByRole('button', { name: /Cancel|No/ }).first().click();
    const stillPending = (await row.innerText()).includes('Pending');
    await status.click(); await page.locator('[cmdk-item], [role=option], [role=menuitem]').filter({ hasText: /^Accept$/ }).first().click();   // 3. confirm
    const m = await startToasts(page);
    await page.locator('[role=dialog], [role=alertdialog]').last().getByRole('button', { name: /Accept|Confirm|Yes/ }).last().click();
    const ok = await toastTexts(page, m, 30_000);
    const accepted = (await row.innerText().catch(() => '')).replace(/\s+/g, ' ');
    await signIn(page, 'admin');                                          // 4. calendar + review + bell
    const cal = new ShiftCalendarPage(page); await cal.open();
    const cells = (await cal.adminWeekOf(SECOND, D)) || [];
    const rv = await openReview(page, D);
    const review = (await rv.innerText()).replace(/\s+/g, ' ');
    actual(`Confirm "${confText}"; after cancel Pending ${stillPending}; accept "${ok}"; row ${accepted}; ${SECOND}'s cell "${cells[D.getDay()]}"; review ${review.slice(0, 200)}.`);
    expect(confText).toMatch(/Accept Request\?/);
    expect(confText).toMatch(/Are you sure you want to accept this shift coverage request\?/);
    expect(stillPending).toBe(true);
    expect(ok).toMatch(/Shift request accepted successfully/i);
    expect(accepted).toMatch(/Accepted/);
    expect(cells[D.getDay()] || '').toContain(QA_SHIFT);
    expect(review).toMatch(new RegExp(`Request Accepted by ${SECOND}`));
  });

  test('E2E-SHF-059 Reject a coverage request @e2e @shift @negative', async ({ page }) => {
    us13Only();
    expected('Status rejected; allocation unchanged; requester bell "<employee> has rejected your request to cover <shift> shift on <date>."');
    const { D } = await sendCoverage(page, 24);
    const row = await secondHistoryRow(page, D);
    await row.getByRole('combobox').or(row.getByRole('button')).last().click();   // 1.
    await page.locator('[cmdk-item], [role=option], [role=menuitem]').filter({ hasText: /^Reject$/ }).first().click();
    await page.locator('[role=dialog], [role=alertdialog]').last().getByRole('button', { name: /Reject|Confirm|Yes/ }).last().click().catch(() => {});
    await pause(page, 3000);
    const rowText = (await row.innerText().catch(() => '')).replace(/\s+/g, ' ');
    await signIn(page, 'admin');                                          // 2.
    const cal = new ShiftCalendarPage(page); await cal.open();
    const cells = (await cal.adminWeekOf(F.name, D)) || [];
    const b = await bell(page);
    actual(`Row ${rowText}; ${F.name}'s cell "${cells[D.getDay()]}"; Admin bell ${b.slice(0, 200)}.`);
    expect(rowText).toMatch(/Reject/i);
    expect(cells[D.getDay()] || '', 'allocation unchanged').toContain(QA_SHIFT);
    expect(b).toMatch(new RegExp(`has rejected your request to cover ${QA_SHIFT} shift on`));
  });

  test('E2E-SHF-060 Approve with uncovered shift @e2e @shift', async ({ page }) => {
    us13Only();
    expected('Confirmation adds "1 affected shift(s) are still not covered. Proceeding may leave those shifts unattended."; after approval the whole shift that day is removed.');
    await signIn(page, 'admin');
    const D = weekdayAhead(25);
    await allocate(page, QA_SHIFT, D, D, [F.name]);
    await applyLeave(page, D);
    const rv = await openReview(page, D);
    await rv.getByRole('button', { name: /^\s*Approve\s*$/i }).first().click();   // 1.
    await pause(page, 1000);
    const conf = page.locator('[role=dialog], [role=alertdialog]').last();
    const text = (await conf.innerText()).replace(/\s+/g, ' ');
    const m = await startToasts(page);
    await conf.getByRole('button', { name: /^(Approve|Yes|Confirm|Proceed)$/i }).last().click().catch(() => {});
    const ok = await toastTexts(page, m, 30_000);
    const cal = new ShiftCalendarPage(page); await cal.open();            // 2.
    const cells = (await cal.adminWeekOf(F.name, D)) || [];
    actual(`Confirmation "${text}"; approve "${ok}"; cell "${cells[D.getDay()]}".`);
    expect(text).toContain('1 affected shift(s) are still not covered. Proceeding may leave those shifts unattended.');
    expect(cells[D.getDay()] || '').not.toContain(QA_SHIFT);
  });
});

test.describe('E2E › Shifts › Shift notifications (C6.3.11)', () => {
  test.slow();

  test('E2E-SHF-061 Slot notifications after manual allocation with open spots @e2e @notifications', async ({ page }) => {
    expected('"New shift slots for <shift> shift are available from <date>. Allocate yourself now"; "Some slots in <shift> shift from <date> are still vacant. Please review allocation"; after filling "All slots in <shift> shift from <date> have been filled". Record which roles receive each.');
    needSecond();
    await signIn(page, 'admin');
    let s = addDays(today(), 28); while (s.getDay() !== 1) s = addDays(s, 1);
    const t = await allocate(page, QA_SHIFT, s, addDays(s, 4), [F.name]); // 1. 2 spots, 1 employee, a week
    await page.waitForTimeout(60_000);                                    // 2. bells within 1 min
    const adminBell = await bell(page);
    await signIn(page, 'employee'); const empBell = await bell(page);
    await signInSecond(page); const secondBell = await bell(page);
    actual(`Allocate "${t}"; Admin bell ${adminBell.slice(0, 200)}; ${F.name} bell ${empBell.slice(0, 200)}; ${SECOND} bell ${secondBell.slice(0, 200)}. (Step 3 fill → "All slots … have been filled" recorded by the tester.)`);
    const all = `${adminBell} ${empBell} ${secondBell}`;
    expect(all).toMatch(new RegExp(`New shift slots for ${QA_SHIFT} shift are available from .*Allocate yourself now`));
    expect(all).toMatch(new RegExp(`Some slots in ${QA_SHIFT} shift from .* are still vacant\\. Please review allocation`));
  });
});
