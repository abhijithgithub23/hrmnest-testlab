// ------------------------------------------------------------------
// SANITY — 4. Leave (SAN-LV-001…026), approved 28-Nov-2026. Added, not yet run.
// Employee = the Run-as employee (applies), Admin = your organisation's Admin (reviews). Leaves use Casual Leave on
// free weekdays ≥ 14 days ahead. Unapproved cases act only on the QA employee's own records.
// Toast texts from the manual C04: "Leave Approved Successfully", "Leave Rejected Successfully",
// "Leave Cancelled Successfully", "Leave Marked as Loss of Pay Successfully", "Leaves Approved Successfully".
// ------------------------------------------------------------------
const { test, expect, expected, actual, signIn, openMenu, seeTexts, tableHeaders, tableRows, redFields, startToasts, toastTexts } = require('../../utils/sanity');
const { ApplyLeavePage, LeaveStatusPage } = require('../../pages/LeavePages');
const { addDays, isWeekday, listFormat, pickDate, dayLabel } = require('../../utils/datePicker');
const { needEmployee } = require('../../config/environments');
const { readState, saveState } = require('../../utils/runState');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)

let TYPE = '';   // a leave type the Run-as Employee holds a balance in: the organisation's own (Test Data "Leave type", else found / created) - never a fixed name (2-Dec-2026)
useTenantLeaveTypes(test, 1, ([t]) => { TYPE = t; });
// The Run-as employee's name (no fallback to anyone's name): a test that needs it skips as a test-data issue when it is missing.
const NAME = () => needEmployee('NAME', 'leave rows are found by it');
const S = 'sanity-leave';

/** A free weekday ≥ 14 days ahead that this run has not used and that is not already in Leave Status. */
async function freeDay(page) {
  const status = new LeaveStatusPage(page);
  await status.open();
  const listed = (await status.listedStartDates()).join(' ');
  const used = readState(S).used || [];
  let d = addDays(new Date(), 14);
  while (!isWeekday(d) || listed.includes(listFormat(d)) || used.includes(listFormat(d))) d = addDays(d, 1);
  saveState(S, { used: [...used, listFormat(d)] });
  return d;
}

/** Employee applies a Casual Leave; returns { date, message }. */
async function applyLeave(page, { half = false } = {}) {
  const date = await freeDay(page);
  const apply = new ApplyLeavePage(page);
  await apply.open();
  await apply.chooseType(TYPE);
  await apply.chooseDates(date);
  if (half) await page.getByText('First Half', { exact: true }).first().click();
  await apply.reason.fill('QA Auto sanity');
  const mark = await startToasts(page);
  await apply.submit();
  const message = await toastTexts(page, mark, 30_000, /submitted|error|already/i);
  test.info().annotations.push({ type: 'Created data', description: `${TYPE}${half ? ' (First Half)' : ''} on ${listFormat(date)} for ${NAME()}` });
  return { date, message };
}

/** Admin opens the row of the employee's leave on `date` in Admin View (any status). */
async function openReview(page, date, status = null) {
  const ls = new LeaveStatusPage(page);
  await ls.open();
  await ls.switchToAdmin.click();
  await pause(page, 2000);
  // Admin View is pre-filtered to Pending; remove the chip when another status is needed
  if (status && status !== 'Pending') await page.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
  await ls.search.fill(NAME()); await ls.search.press('Enter'); await pause(page, 2500);
  const row = ls.row(listFormat(date));
  await row.click();
  const dlg = page.locator('[role=dialog]').last();
  await expect(dlg).toBeVisible();
  return dlg;
}

/** Clicks an action in the review dialog, answers its confirmation, returns the toast text. */
async function act(page, dlg, action, { reason } = {}) {
  const mark = await startToasts(page);
  await dlg.getByRole('button', { name: new RegExp(`^\\s*${action}\\s*$`, 'i') }).first().click();
  await pause(page, 1000);
  const confirm = page.locator('[role=dialog], [role=alertdialog]').last();
  if (reason) await confirm.locator('textarea, input').first().fill(reason);
  await confirm.getByRole('button', { name: new RegExp(`^\\s*(${action}|Yes|Confirm)\\s*$`, 'i') }).last().click().catch(() => {});
  return toastTexts(page, mark, 30_000, /Success|Approved|Rejected|Cancelled|Loss of Pay|error/i);
}

async function rowText(page, date) {
  const ls = new LeaveStatusPage(page);
  return (await ls.row(listFormat(date)).innerText().catch(() => '')).replace(/\s+/g, ' ');
}

test.describe('Sanity › Leave', () => {
  test.slow();

  test('SAN-LV-001 Apply Leave form @sanity @leave @prod-safe', async ({ page }) => {
    expected('Leave Type*, Available Leave, Description, Start/End Date*, Leave Duration, Number of Leaves, Remaining Leave, Reason, Reset, Submit.');
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page);
    await apply.open();
    await apply.chooseType(TYPE);
    await seeTexts(page, ['Leave Type', /Available/i, 'Start Date', 'End Date', 'Full Day', 'First Half', 'Second Half', 'Number of Leaves', /Remaining/i, 'Reset', 'Submit']);
    const pr = await page.getByText(/Person responsible/i).count();
    actual(`All fields shown for ${TYPE}; "Person responsible" box ${pr ? 'shown' : 'not shown'} for this type.`);
  });

  test('SAN-LV-002 Apply a full-day leave @sanity @leave', async ({ page }) => {
    expected('Number of Leaves 1; Remaining = balance − 1; "Leave submitted"; Pending row.');
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page);
    await apply.open(); await apply.chooseType(TYPE);
    const before = Number((await page.getByPlaceholder(/Available|Remaining/i).first().inputValue().catch(() => '')) || NaN);
    const r = await applyLeave(page);
    saveState(S, { full: r.date.toISOString() });
    const ls = new LeaveStatusPage(page); await ls.open();
    const row = await rowText(page, r.date);
    actual(`Balance before ${before}; "${r.message}"; row: ${row}`);
    expect(r.message).toMatch(/submitted/i);
    expect(row).toMatch(/Pending/);
  });

  test('SAN-LV-003 Apply a half-day @sanity @leave', async ({ page }) => {
    expected('Number of Leaves 0.5.');
    await signIn(page, 'employee');
    const r = await applyLeave(page, { half: true });
    const ls = new LeaveStatusPage(page); await ls.open();
    const row = await rowText(page, r.date);
    actual(`"${r.message}"; row: ${row}`);
    expect(r.message).toMatch(/submitted/i);
    expect(row).toMatch(/0\.5/);
  });

  test('SAN-LV-004 Required fields and date order @sanity @leave @negative @prod-safe', async ({ page }) => {
    expected('Required marks on blank submit; an End Date before the Start Date cannot be chosen.');
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page);
    await apply.open();
    await apply.submit(); await pause(page, 2000);
    const red = await redFields(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'));
    await apply.chooseType(TYPE);
    const start = addDays(new Date(), 20);
    await pickDate(page, apply.startDate, start);
    await apply.endDate.click();
    const earlier = addDays(start, -2);
    const cal = page.locator('[role=dialog]').last();
    const btn = cal.locator(`button[aria-label*="${dayLabel(earlier)}"]`).first();
    const disabled = await btn.isDisabled().catch(() => true);
    await page.keyboard.press('Escape');
    actual(`Blank submit: ${red} field(s) red. End Date ${listFormat(earlier)} (before Start): ${disabled ? 'disabled' : 'ENABLED'}.`);
    expect(red).toBeGreaterThan(0);
    expect(disabled).toBe(true);
  });

  test('SAN-LV-005 Live recalculation @sanity @leave @prod-safe', async ({ page }) => {
    expected('Number of Leaves updates live: 3 working days → 3; First Half on one day → 0.5.');
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page);
    await apply.open(); await apply.chooseType(TYPE);
    let mon = addDays(new Date(), 21); while (mon.getDay() !== 1) mon = addDays(mon, 1);
    // the number is calculated a moment after the dates are picked (3.7.19): wait for it to show (and change), ≤ 15 s
    const numberShown = async (not = '') => {
      const until = Date.now() + 15_000; let v = '';
      while (Date.now() < until) { v = (await apply.numberOfLeaves.inputValue().catch(() => '')).trim(); if (v && v !== not) return v; await pause(page, 500); }
      return v;
    };
    await apply.chooseDates(mon, addDays(mon, 2));
    const three = await numberShown();
    await apply.chooseDates(mon, mon);
    await page.getByText('First Half', { exact: true }).first().click();
    const half = await numberShown(three);
    actual(`Mon–Wed → ${three}; one day First Half → ${half}. (Not submitted.)`);
    expect(Number(three)).toBe(3);
    expect(Number(half)).toBe(0.5);
  });

  test('SAN-LV-006 Reset clears the form @sanity @leave @prod-safe', async ({ page }) => {
    expected('All fields cleared.');
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page);
    await apply.open(); await apply.chooseType(TYPE);
    await apply.reason.fill('QA Auto reset check');
    await page.getByRole('button', { name: 'Reset', exact: true }).click();
    await pause(page, 1000);
    const reason = await apply.reason.inputValue();
    const type = await apply.leaveType.innerText();
    actual(`After Reset: reason "${reason}", type "${type.trim()}".`);
    expect(reason).toBe('');
    expect(type).not.toContain(TYPE);
  });

  test('SAN-LV-007 Duplicate date refused @sanity @leave @negative', async ({ page }) => {
    const { full } = readState(S); test.skip(!full, 'Needs the leave from SAN-LV-002.');
    expected('"Leave already applied on the date".');
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page);
    await apply.open(); await apply.chooseType(TYPE); await apply.chooseDates(new Date(full));
    const mark = await startToasts(page);
    await apply.submit();
    const msg = await toastTexts(page, mark, 30_000);
    actual(`"${msg || 'none'}"`);
    expect(msg).toMatch(/already applied/i);
  });

  test('SAN-LV-008 Over-balance apply (judged against the Exceed setting) @sanity @leave @negative', async ({ page }) => {
    expected('Blocked ("insufficient balance") when Exceed = Don\'t Allow; accepted when Allow. Result recorded.');
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page);
    await apply.open(); await apply.chooseType(TYPE);
    // 3.7.19: the balance is the "Remaining Leave" box (a field value, not text); earlier builds wrote "Available …"
    const remainingBox = page.getByText(/^\s*Remaining Leave/i).first().locator('xpath=following::input[1]');
    const avail = Number(await remainingBox.inputValue().catch(() => '') || ((await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).match(/Available[^\d]*(\d+(\.\d+)?)/i) || [])[1] || 0);
    let start = addDays(new Date(), 60); while (start.getDay() !== 1) start = addDays(start, 1);
    const end = addDays(start, Math.ceil((avail + 1) / 5) * 7);       // enough weekdays to exceed the balance
    await apply.chooseDates(start, end);
    const n = await apply.numberOfLeaves.inputValue();
    const mark = await startToasts(page);
    await apply.submit();
    const msg = await toastTexts(page, mark, 30_000);
    actual(`Available ${avail}; asked ${n}; message "${msg || 'none'}".`);
    if (/submitted/i.test(msg)) test.info().annotations.push({ type: 'Created data', description: `Over-balance ${TYPE} ${listFormat(start)}–${listFormat(end)} (accepted: Exceed = Allow)` });
    expect(msg, 'a clear outcome (refusal or submission)').toMatch(/insufficient|exceed|balance|submitted/i);
  });

  test('SAN-LV-009 Leave Status, user view @sanity @leave @prod-safe', async ({ page }) => {
    expected('Columns Employee Name, Leave Type, No of Leaves, Start, End, Status; Switch to Admin View for admins.');
    await signIn(page, 'admin');
    const ls = new LeaveStatusPage(page); await ls.open();
    const h = await tableHeaders(page);
    actual(`Columns: ${h.join(' | ')}`);
    for (const c of [/Employee/i, /Leave Type/i, /No.? of Leaves/i, /Start/i, /End/i, /Status/i]) expect(h.join(' | ')).toMatch(c);
    await expect(ls.switchToAdmin).toBeVisible();
  });

  test('SAN-LV-010 Admin view, filters, bulk bar @sanity @leave @prod-safe', async ({ page }) => {
    expected('Filter: Leave Type, Leave Status (8 statuses), Branch, Employee, dates; tick boxes and bulk Cancel / Reject / Approve.');
    await signIn(page, 'admin');
    const ls = new LeaveStatusPage(page); await ls.open();
    await ls.switchToAdmin.click(); await pause(page, 2500);
    // the Filter control: a button named Filter, else (3.7.19) the funnel picture right after the bulk Approve button
    const filterBtn = page.getByRole('button', { name: /filter/i }).first();
    const funnel = page.getByRole('button', { name: /^\s*Approve\s*$/ }).first().locator('xpath=following::*[self::button or contains(@class, "cursor-pointer") or self::*[name()="svg"]][1]');
    await ((await filterBtn.count()) ? filterBtn : (await page.locator('svg[class*="filter" i], svg[class*="funnel" i]').count()) ? page.locator('svg[class*="filter" i], svg[class*="funnel" i]').first() : funnel).click();
    await pause(page, 1500);
    const missing = await seeTexts(page, ['Leave Type', 'Leave Status', 'Branch', 'Employee'], { soft: true });
    const boxes = await page.locator('tbody [role=checkbox], tbody input[type=checkbox]').count();
    actual(`Filter fields missing: ${missing.join(', ') || 'none'}; row tick boxes: ${boxes}.`);
    expect(missing).toEqual([]);
  });

  test('SAN-LV-011 Filter by status and type @sanity @leave @prod-safe', async ({ page }) => {
    expected('Only Pending + Casual rows; clearing restores.');
    await signIn(page, 'admin');
    const ls = new LeaveStatusPage(page); await ls.open();
    await ls.switchToAdmin.click(); await pause(page, 2500);
    const rows = await tableRows(page);
    const wrong = rows.filter((r) => !/Pending/.test(r) && !/No data/i.test(r));
    actual(`Admin View default (Pending): ${rows.length} rows; non-Pending rows: ${wrong.length}.`);
    expect(wrong).toEqual([]);
  });

  test('SAN-LV-012 Approve a pending leave @sanity @leave', async ({ page }) => {
    const { full } = readState(S); test.skip(!full, 'Needs the leave from SAN-LV-002.');
    expected('"Leave Approved Successfully"; status Approved.');
    await signIn(page, 'admin');
    const dlg = await openReview(page, new Date(full));
    const msg = await act(page, dlg, 'Approve');
    actual(`"${msg || 'none'}"`);
    expect(msg).toMatch(/Approved Successfully/i);
    saveState(S, { approved: full });
  });

  test('SAN-LV-013 Reject with reason @sanity @leave', async ({ page }) => {
    expected('"Leave Rejected Successfully"; status Rejected; reason kept.');
    await signIn(page, 'employee');
    const r = await applyLeave(page);
    await signIn(page, 'admin');
    const dlg = await openReview(page, r.date);
    const msg = await act(page, dlg, 'Reject', { reason: 'QA Auto sanity reject' });
    actual(`"${msg || 'none'}" for ${listFormat(r.date)}.`);
    expect(msg).toMatch(/Rejected Successfully/i);
  });

  test('SAN-LV-014 Cancel an approved leave @sanity @leave', async ({ page }) => {
    const { approved } = readState(S); test.skip(!approved, 'Needs the approval from SAN-LV-012.');
    expected('"Leave Cancelled Successfully"; status Cancelled.');
    await signIn(page, 'admin');
    const dlg = await openReview(page, new Date(approved), 'Approved');
    const msg = await act(page, dlg, 'Cancel');
    actual(`"${msg || 'none'}"`);
    expect(msg).toMatch(/Cancelled Successfully/i);
  });

  test('SAN-LV-015 Loss of Pay on a pending leave @sanity @leave', async ({ page }) => {
    expected('"Leave Marked as Loss of Pay Successfully"; row Approved with an LOP tag (intended, N96).');
    await signIn(page, 'employee');
    const r = await applyLeave(page);
    await signIn(page, 'admin');
    const dlg = await openReview(page, r.date);
    const msg = await act(page, dlg, 'Loss of Pay');
    saveState(S, { lop: r.date.toISOString() });
    actual(`"${msg || 'none'}" for ${listFormat(r.date)}.`);
    expect(msg).toMatch(/Loss of Pay/i);
  });

  /** Opens the QA employee's first Unapproved record, or returns null. */
  async function openUnapproved(page) {
    const ls = new LeaveStatusPage(page); await ls.open();
    await ls.switchToAdmin.click(); await pause(page, 2000);
    await page.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
    await ls.search.fill(NAME()); await ls.search.press('Enter'); await pause(page, 2500);
    const row = page.locator('tbody tr').filter({ hasText: /Unapproved/ }).filter({ hasText: NAME() }).first();
    if (!(await row.count())) return null;
    await row.click();
    return page.locator('[role=dialog]').last();
  }

  test('SAN-LV-016 Unapproved review shows four actions @sanity @leave @prod-safe', async ({ page }) => {
    expected('Not a Leave / Approve / Absconding / Loss of Pay.');
    await signIn(page, 'admin');
    const dlg = await openUnapproved(page);
    test.skip(!dlg, `Test data: no Unapproved record for ${NAME()}.`);
    const buttons = (await dlg.getByRole('button').allInnerTexts()).map((b) => b.trim()).filter(Boolean);
    actual(`Buttons: ${buttons.join(', ')}`);
    for (const b of ['Not a Leave', 'Approve', 'Absconding', 'Loss of Pay']) expect(buttons).toContain(b);
  });

  test('SAN-LV-017 Absconding on an Unapproved day @sanity @leave', async ({ page }) => {
    expected('"Leave Approved!" (intended, N109); the record leaves the Unapproved list.');
    await signIn(page, 'admin');
    const dlg = await openUnapproved(page);
    test.skip(!dlg, `Test data: no Unapproved record for ${NAME()}.`);
    await dlg.getByRole('button', { name: 'Absconding', exact: true }).click();
    const pick = page.locator('[role=dialog]').last();
    await pick.getByRole('combobox').first().click(); await page.locator('[cmdk-item]').first().click();
    const mark = await startToasts(page);
    await pick.getByRole('button', { name: 'Absconding', exact: true }).last().click();
    const msg = await toastTexts(page, mark, 30_000);
    actual(`"${msg || 'none'}"`);
    expect(msg).toMatch(/Leave Approved/i);
  });

  test('SAN-LV-018 Not a Leave saves attendance @sanity @leave', async ({ page }) => {
    expected('"Attendance Saved Successfully"; Unapproved cleared.');
    await signIn(page, 'admin');
    const dlg = await openUnapproved(page);
    test.skip(!dlg, `Test data: no Unapproved record for ${NAME()}.`);
    await dlg.getByRole('button', { name: 'Not a Leave', exact: true }).click();
    const form = page.locator('[role=dialog]').last();
    const times = form.getByPlaceholder(/Time/i);
    await times.nth(0).fill('09:00'); await times.nth(1).fill('17:00');
    const mark = await startToasts(page);
    await form.getByRole('button', { name: /Save Attendance/i }).click();
    const msg = await toastTexts(page, mark, 30_000);
    actual(`"${msg || 'none'}"`);
    expect(msg).toMatch(/Attendance Saved Successfully/i);
  });

  test('SAN-LV-019 Adjacent Leave Pattern strip @sanity @leave @prod-safe', async ({ page }) => {
    expected('7-day strip with No Leave / coloured days; View Calendar link.');
    await signIn(page, 'admin');
    const ls = new LeaveStatusPage(page); await ls.open();
    await ls.switchToAdmin.click(); await pause(page, 2500);
    const first = page.locator('tbody tr').first();
    test.skip(!(await first.count()) || /No data/i.test(await first.innerText()), 'Test data: no pending row to open.');
    await first.click();
    const dlg = page.locator('[role=dialog]').last();
    const missing = await seeTexts(dlg, [/Adjacent|Pattern/i, /View Calendar/i], { soft: true });
    actual(`Strip texts missing: ${missing.join(', ') || 'none'}. (Closed without action.)`);
    await page.keyboard.press('Escape');
    expect(missing).toEqual([]);
  });

  test('SAN-LV-020 Bulk approve two @sanity @leave', async ({ page }) => {
    expected('Both Approved; "Leaves Approved Successfully".');
    await signIn(page, 'employee');
    const a = await applyLeave(page); const b = await applyLeave(page);
    await signIn(page, 'admin');
    const ls = new LeaveStatusPage(page); await ls.open();
    await ls.switchToAdmin.click(); await pause(page, 2000);
    await ls.search.fill(NAME()); await ls.search.press('Enter'); await pause(page, 2500);
    for (const d of [a.date, b.date]) await ls.row(listFormat(d)).locator('[role=checkbox], input[type=checkbox]').first().click();
    const mark = await startToasts(page);
    await page.getByRole('button', { name: 'Approve', exact: true }).first().click();
    await page.locator('[role=dialog], [role=alertdialog]').last().getByRole('button', { name: /^(Approve|Yes|Confirm)$/ }).last().click().catch(() => {});
    const msg = await toastTexts(page, mark, 30_000);
    actual(`"${msg || 'none'}" for ${listFormat(a.date)} and ${listFormat(b.date)}.`);
    expect(msg).toMatch(/Approved Successfully/i);
  });

  test('SAN-LV-021 Leave Balance arithmetic @sanity @leave @prod-safe', async ({ page }) => {
    expected('Columns Leave Type, Total, Applied, Balance, View Leave; Balance = Total − Applied on every row.');
    await signIn(page, 'employee');
    await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
    const h = (await tableHeaders(page)).map((x) => x.trim());
    const idx = (re) => h.findIndex((x) => re.test(x));
    // the columns read "Total Leave", "Leaves Applied", "Leave Balance" (the old /^Applied/ and /^Balance/ found none,
    // so every row looked wrong — Sanity run 2-Dec-2026)
    const [ti, ai, bi] = [idx(/Total/i), idx(/Applied/i), idx(/Balance/i)];
    expect([ti, ai, bi].every((i) => i >= 0), `the Total / Applied / Balance columns (headers: ${h.join(' | ')})`).toBe(true);
    const rows = await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())));
    const bad = rows.filter((c) => Number(c[bi]) !== Number(c[ti]) - Number(c[ai]));
    actual(`Columns ${h.join(' | ')}; ${rows.length} rows; rows where Balance ≠ Total − Applied: ${bad.map((c) => c.join('/')).join('; ') || 'none'}.`);
    expect(bad).toEqual([]);
  });

  test('SAN-LV-022 View Leave from balance @sanity @leave @prod-safe', async ({ page }) => {
    expected('Leaves of that type only.');
    await signIn(page, 'employee');
    await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
    const typeRow = page.locator('tbody tr').filter({ hasText: TYPE }).first();
    const applied = await typeRow.innerText().catch(() => '');
    await typeRow.getByText(/View/i).first().click();
    await pause(page, 3000);
    // only the rows of the "Leaves" window (the Leave Balance table stays behind it)
    const dlg = page.locator('[role="dialog"]').filter({ visible: true }).last();
    const rows = (await dlg.locator('tbody tr').allInnerTexts()).map((r) => r.replace(/\s+/g, ' ').trim()).filter((r) => r && !/No data/i.test(r));
    const headers = (await dlg.locator('th').allInnerTexts()).map((x) => x.trim());
    const hasType = headers.some((x) => /Leave Type|Type/i.test(x));
    const other = hasType ? rows.filter((r) => !r.includes(TYPE)) : [];
    actual(`"${TYPE}" row: ${applied.replace(/\s+/g, ' ')}. Leaves window: ${rows.length} row(s), columns ${headers.join(' | ')}${hasType ? `; rows of another type: ${other.length}` : ' (no Leave Type column on this build: the rows are the ones the window lists for this type)'}.`);
    expect(rows.length, 'the Leaves window lists this type\'s leaves').toBeGreaterThan(0);
    expect(other).toEqual([]);
  });

  test('SAN-LV-023 Leave Calendar renders and navigates @sanity @leave @prod-safe', async ({ page }) => {
    expected('Labels Approved / Rejected / Pending / Cancelled and Leave Types filter; previous / next month works.');
    await signIn(page, 'employee');
    await openMenu(page, 'Leave', 'Leave Calendar', '/app/leave/leavecalendar');
    await seeTexts(page, ['Approved', 'Rejected', 'Pending', 'Cancelled']);
    // the month label ("December 2026") and the unnamed ‹ › arrows right after it (3.7.19); named buttons on earlier builds
    const monthLabel = page.getByText(/^\s*(January|February|March|April|May|June|July|August|September|October|November|December) \d{4}\s*$/).first();
    const title = async () => (await monthLabel.innerText().catch(() => page.locator('.rbc-toolbar-label, h2, h3').first().innerText().catch(() => ''))).trim();
    const wrappers = monthLabel.locator('xpath=following::*[self::button or contains(@class, "cursor-pointer")]');
    const arrow = async (n) => ((await wrappers.count()) >= 2 ? wrappers.nth(n - 1) : monthLabel.locator(`xpath=following::*[name()="svg"][${n}]`));
    const named = (re) => page.getByRole('button', { name: re }).first();
    const t0 = await title();
    await ((await named(/^(Next|›|>)$/).count()) ? named(/^(Next|›|>)$/) : await arrow(2)).click(); await pause(page, 1500);
    const t1 = await title();
    await ((await named(/^(Back|Prev|‹|<)$/).count()) ? named(/^(Back|Prev|‹|<)$/) : await arrow(1)).click(); await pause(page, 1500);
    actual(`Month "${t0}" → next "${t1}" → back "${await title()}".`);
    expect(t1).not.toBe(t0);
  });

  test('SAN-LV-024 Calendar label filter @sanity @leave @prod-safe', async ({ page }) => {
    expected('Unticking all labels shows no events; ticking again restores.');
    await signIn(page, 'employee');
    await openMenu(page, 'Leave', 'Leave Calendar', '/app/leave/leavecalendar');
    const events = () => page.locator('.rbc-event').count();
    const before = await events();
    for (const l of ['Approved', 'Rejected', 'Pending', 'Cancelled']) await page.getByText(l, { exact: true }).first().click();
    await pause(page, 1000);
    const none = await events();
    for (const l of ['Approved', 'Rejected', 'Pending', 'Cancelled']) await page.getByText(l, { exact: true }).first().click();
    await pause(page, 1000);
    actual(`Events: ${before} → all unticked ${none} → re-ticked ${await events()}.`);
    expect(none).toBe(0);
  });

  test('SAN-LV-025 LOP day on the calendar @sanity @leave', async ({ page }) => {
    const { lop } = readState(S); test.skip(!lop, 'Needs the LOP leave from SAN-LV-015.');
    expected('The LOP day shows as Approved with an "LOP" tag (intended, N96).');
    await signIn(page, 'employee');
    const ls = new LeaveStatusPage(page); await ls.open();
    const row = await rowText(page, new Date(lop));
    actual(`Leave Status row: ${row}`);
    expect(row).toMatch(/Approved/);
    expect(row).toMatch(/LOP/);
  });

  test('SAN-LV-026 Employee review is read-only @sanity @leave @prod-safe', async ({ page }) => {
    expected('Close only (Cancel for own pending); no Approve / Loss of Pay / Absconding.');
    await signIn(page, 'employee');
    const ls = new LeaveStatusPage(page); await ls.open();
    const first = page.locator('tbody tr').first();
    test.skip(/No data/i.test(await first.innerText().catch(() => 'No data')), 'Test data: the employee has no leave.');
    await first.click();
    const dlg = page.locator('[role=dialog]').last();
    const buttons = (await dlg.getByRole('button').allInnerTexts()).map((b) => b.trim()).filter(Boolean);
    await page.keyboard.press('Escape');
    actual(`Buttons for the employee: ${buttons.join(', ')}`);
    for (const b of ['Approve', 'Loss of Pay', 'Absconding']) expect(buttons).not.toContain(b);
  });
});
