// ------------------------------------------------------------------
// REGRESSION — 21. Notifications / Announcements (REG-NTF-001…007), approved 28-Nov-2026.
// Source: Regression_Test_Cases_v0.1.md § 21 (part A; part B has no defects). Added, not yet run.
// Your organisation: Admin = 'admin', Employee = the Run-as employee ('employee'). Leaves use Casual Leave
// on free weekdays ≥ 40 days ahead. Auto-allocation (NTF-002) only with the tester's yes.
// ------------------------------------------------------------------
const { test, expect, expected, actual, signIn, openMenu, needsYes, startToasts, toastTexts, fill, clickAndRead, dialog, stamp } = require('../../utils/sanity');
const { ApplyLeavePage, LeaveStatusPage } = require('../../pages/LeavePages');
const { addDays, isWeekday, listFormat } = require('../../utils/datePicker');
const { needEmployee } = require('../../config/environments');
const { readState, saveState } = require('../../utils/runState');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)

// The Run-as employee's name (no fallback to anyone's name): a test that needs it skips as a test-data issue when it is missing.
const NAME = () => needEmployee('NAME', 'leave rows are found by it');
let TYPE = '';   // a leave type the Run-as Employee holds a balance in: the organisation's own (Test Data "Leave type", else found / created) - never a fixed name (2-Dec-2026)
useTenantLeaveTypes(test, 1, ([t]) => { TYPE = t; });
const S = 'regression-notifications';

// ---------------- helpers for this file ----------------

/** Opens the bell; returns { badge, items } and closes it again (nothing is marked read). */
async function bell(page) {
  const icon = page.locator('header, body').locator('[aria-label*=notification i], [class*=bell i], svg[class*=bell i]').first()
    .or(page.getByText(/^\d+$/).first().locator('xpath=..'));
  const badge = (await page.locator('header').getByText(/^\d+$/).first().innerText().catch(() => '')).trim();
  await icon.click();
  await pause(page, 2000);
  const panel = page.locator('[role=dialog], [data-radix-popper-content-wrapper], [role=menu]').last();
  const items = (await panel.innerText().catch(() => '')).split('\n').map((s) => s.trim()).filter(Boolean);
  await page.keyboard.press('Escape');
  return { badge, items };
}

const fresh = (before, after) => after.items.filter((i) => !before.items.includes(i));

/** A free weekday ≥ 40 days ahead, not in Leave Status and not used by this run. */
async function freeDay(page) {
  const ls = new LeaveStatusPage(page); await ls.open();
  const listed = (await ls.listedStartDates()).join(' ');
  const used = readState(S).used || [];
  let d = addDays(new Date(), 40);
  while (!isWeekday(d) || listed.includes(listFormat(d)) || used.includes(listFormat(d))) d = addDays(d, 1);
  saveState(S, { used: [...used, listFormat(d)] });
  return d;
}

/** The signed-in user applies a Casual Leave (for themself, or for `onBehalfOf` when the Admin form offers an employee picker). */
async function applyLeave(page, { onBehalfOf } = {}) {
  const date = await freeDay(page);
  const apply = new ApplyLeavePage(page); await apply.open();
  if (onBehalfOf) {
    const who = page.getByText(/^Employee/).first().locator('xpath=following::*[@role="combobox"][1]');
    test.skip(!(await who.count()), 'No "apply on behalf" employee picker on Apply Leave for the Admin in this build.');
    await who.click();
    await page.locator('[cmdk-item], [role=option]').filter({ hasText: onBehalfOf }).first().click();
  }
  await apply.chooseType(TYPE); await apply.chooseDates(date);
  await apply.reason.fill('QA Auto regression notification check');
  const mark = await startToasts(page); await apply.submit();
  const message = await toastTexts(page, mark, 30_000, /submitted|error|already/i);
  test.info().annotations.push({ type: 'Created data', description: `${TYPE} ${listFormat(date)} for ${NAME()} (notification check)` });
  return { date, message };
}

/** Admin opens the employee's leave on `date` in Admin View and clicks an action (Approve / Reject / Cancel). */
async function review(page, date, action, reason) {
  const ls = new LeaveStatusPage(page); await ls.open();
  await ls.switchToAdmin.click(); await pause(page, 2000);
  await ls.search.fill(NAME()); await ls.search.press('Enter'); await pause(page, 2500);
  await ls.row(listFormat(date)).click();
  const dlg = page.locator('[role=dialog]').last();
  const mark = await startToasts(page);
  await dlg.getByRole('button', { name: new RegExp(`^\\s*${action}\\s*$`, 'i') }).first().click();
  await pause(page, 1000);
  const confirm = page.locator('[role=dialog], [role=alertdialog]').last();
  if (reason) await confirm.locator('textarea, input').first().fill(reason).catch(() => {});
  await confirm.getByRole('button', { name: new RegExp(`^\\s*(${action}|Yes|Confirm)\\s*$`, 'i') }).last().click().catch(() => {});
  return toastTexts(page, mark, 30_000, /Success|Approved|Rejected|Cancelled|error/i);
}

test.describe('Regression › Notifications', () => {
  test.slow();

  // ---------------- A. Functional regression ----------------

  test('REG-NTF-001 Admin-on-behalf leave notifications @regression @notifications', async ({ page }) => {
    expected(`Admin applies and approves a leave on behalf of ${NAME()}; ${NAME()}'s bell shows two notifications with correct texts and names.`);
    await signIn(page, 'employee');
    const before = await bell(page);
    await signIn(page, 'admin');
    const { date, message } = await applyLeave(page, { onBehalfOf: NAME() });
    const approved = await review(page, date, 'Approve');
    await signIn(page, 'employee');
    const after = await bell(page);
    const lines = fresh(before, after);
    actual(`Applied "${message}", approved "${approved}"; ${NAME()}'s new bell lines: ${lines.slice(0, 4).join(' | ') || 'none'}.`);
    expect(lines.length).toBeGreaterThanOrEqual(2);
    expect(lines.join(' ')).toMatch(/appl/i);
    expect(lines.join(' ')).toMatch(/approv/i);
  });

  test('REG-NTF-002 Notification after auto-allocation Confirm @regression @notifications', async () => {
    needsYes('REG-NTF-002', 'Auto Allocate changes the shift roster (see the Shifts module auto-allocation case)');
    test.skip(true, 'Runs inside the Shifts auto-allocation case (module 6, CL §1 Shifts) — allocated QA staff bells are read there.');
  });

  test('REG-NTF-003 Reject and cancel notify the employee @regression @notifications', async ({ page }) => {
    expected(`${NAME()} is notified of both a rejection (reason included) and a cancellation.`);
    await signIn(page, 'employee');
    const one = await applyLeave(page);
    const two = await applyLeave(page);
    const before = await bell(page);
    await signIn(page, 'admin');
    const reason = `QA Auto reject reason ${stamp()}`;
    const rejected = await review(page, one.date, 'Reject', reason);
    const cancelled = await review(page, two.date, 'Cancel', 'QA Auto cancel');
    await signIn(page, 'employee');
    const after = await bell(page);
    const lines = fresh(before, after).join(' | ');
    actual(`Reject "${rejected}", cancel "${cancelled}"; new bell lines: ${lines || 'none'}.`);
    expect(lines).toMatch(/reject/i);
    expect(lines).toMatch(/cancel/i);
    expect(lines).toContain(reason);
  });

  test('REG-NTF-004 Read state persists @regression @notifications', async ({ page }) => {
    expected(`After ${NAME()} marks notifications read and logs in again, the count stays down and read items stay read.`);
    await signIn(page, 'employee');
    const before = await bell(page);
    await page.locator('[aria-label*=notification i], [class*=bell i]').first().click();
    const mark = page.getByRole('button', { name: /Mark all( as)? read|Read all/i }).or(page.getByText(/Mark all( as)? read/i)).first();
    test.skip(!(await mark.count()), 'No "Mark all as read" in the bell on this build.');
    await mark.click(); await pause(page, 2000);
    await page.keyboard.press('Escape');
    const marked = await bell(page);
    await signIn(page, 'employee');
    const again = await bell(page);
    actual(`Badge ${before.badge || '0'} → after mark-read ${marked.badge || '0'} → after new login ${again.badge || '0'}.`);
    expect(Number(again.badge || 0)).toBeLessThanOrEqual(Number(marked.badge || 0));
    expect(Number(marked.badge || 0)).toBeLessThanOrEqual(Number(before.badge || 0));
  });

  test('REG-NTF-005 Notifications are per user @regression @notifications @prod-safe', async () => {
    test.skip(true, 'Test data: needs a second QA employee login to compare two employees\' bells.');
  });

  test('REG-NTF-006 Announcement reaches its audience @regression @notifications', async ({ page }) => {
    expected(`A QA announcement created by the Admin is shown to ${NAME()} (the audience) and is still there after reload.`);
    await signIn(page, 'admin');
    await openMenu(page, 'Announcements', 'Announcements', '/app/announcements').catch(() => {});
    const add = page.getByRole('button', { name: /Add Announcement|New Announcement|Create|Add/i }).first();
    test.skip(!(await add.count()), 'No announcement creation page on this build.');
    const title = `QA Auto Announcement ${stamp()}`;
    await add.click();
    const d = dialog(page).or(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))')).first();
    await fill(d, /Title|Subject/i, title);
    await fill(d, /Description|Message|Content/i, 'QA auto regression announcement — please ignore.').catch(() => {});
    const msg = await clickAndRead(d, /^(Add|Save|Create|Publish|Submit)$/i);
    test.info().annotations.push({ type: 'Created data', description: `Announcement ${title}` });
    await signIn(page, 'employee');
    const icon = page.locator('[aria-label*=announcement i], [class*=megaphone i], [title*=announcement i]').first();
    let seen = false;
    if (await icon.count()) { await icon.click(); await pause(page, 2000); seen = await page.getByText(title).count() > 0; await page.keyboard.press('Escape'); }
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    let afterReload = false;
    if (await icon.count()) { await icon.click(); await pause(page, 2000); afterReload = await page.getByText(title).count() > 0; await page.keyboard.press('Escape'); }
    test.info().annotations.push({ type: 'Note', description: 'Audience-only (branch-targeted) check needs a second employee login outside the audience — not available yet.' });
    actual(`Created "${msg || 'none'}"; ${NAME()} sees it: ${seen}; after reload: ${afterReload}.`);
    expect(seen).toBe(true);
    expect(afterReload).toBe(true);
  });

  test('REG-NTF-007 Timesheet submit/approve notifications @regression @notifications', async ({ page }) => {
    expected('Approver (Admin) notified on submit; employee notified on approve.');
    const { project } = readState('sanity-ts');
    test.skip(!project, 'Test data: needs the QA project with the Run-as employee from SAN-TS-002.');
    await signIn(page, 'admin');
    const adminBefore = await bell(page);
    await signIn(page, 'employee');
    const empBefore = await bell(page);
    await openMenu(page, 'Timesheets', 'Timesheets', '/app/timesheets/timesheets');
    await page.getByRole('button', { name: /\+ ?Timesheet|Add Timesheet/i }).first().click();
    const d = dialog(page).or(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))')).first();
    await page.getByText(/Project/i).first().locator('xpath=following::*[@role="combobox"][1]').click().catch(() => {});
    await page.locator('[cmdk-item], [role=option]').filter({ hasText: project }).first().click().catch(() => {});
    await d.locator('input[placeholder*="00" i], input[type=number], input[placeholder*=Hour i]').first().fill('01:00');
    const submitted = await clickAndRead(d, /^(Submit|Save)$/i);
    test.info().annotations.push({ type: 'Created data', description: `Timesheet 1 h on ${project} by ${NAME()}` });
    await signIn(page, 'admin');
    const adminAfter = await bell(page);
    await openMenu(page, 'Timesheets', 'Timesheets', '/app/timesheets/timesheets');
    await page.getByRole('button', { name: /Switch to Admin View/i }).click().catch(() => {});
    await pause(page, 2500);
    await page.locator('tbody tr').filter({ hasText: NAME() }).filter({ hasText: /Pending/ }).first().click();
    const approved = await clickAndRead(dialog(page).or(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))')).first(), /^Approve$/i);
    await signIn(page, 'employee');
    const empAfter = await bell(page);
    const toAdmin = fresh(adminBefore, adminAfter).join(' | ');
    const toEmp = fresh(empBefore, empAfter).join(' | ');
    actual(`Submit "${submitted}", approve "${approved}"; Admin new lines: ${toAdmin || 'none'}; ${NAME()} new lines: ${toEmp || 'none'}.`);
    expect(toAdmin).toMatch(/timesheet|submit/i);
    expect(toEmp).toMatch(/approv/i);
  });
});
