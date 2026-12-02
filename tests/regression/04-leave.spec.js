// ------------------------------------------------------------------
// REGRESSION — 4. Leave (REG-LV-001…055), approved 28-Nov-2026
// (Obsidian/Automation/TestCases/Regression/Regression_Test_Cases_v0.1.md § 4). Added, not yet run.
//   A. Functional regression  REG-LV-001…022
//   B. Defect / finding retests REG-LV-023…055 (they assert the CORRECT behaviour; when the
//      known defect is still there the failure is marked "Known defect").
//   C. Master workbook — not automated.
// Employee = the Run-as employee (applies), Admin = your organisation's Admin (reviews). Leaves use Casual Leave on
// free weekdays ≥ 14 days ahead. The Leave module is fully built on US3; on US13 only the
// existing leave screens apply, so US3-only cases skip elsewhere.
// Cases that need a specially configured QA leave type (Don't Allow, PR, hours, …) read its
// name from .env (e.g. REG_LV_PR_TYPE=QA PR Leave) and skip as "Test data" until it is set.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, tableHeaders, tableRows, needsYes, manualOnly, startToasts, toastTexts, field, choose, dialog } = require('../../utils/sanity');
const { ApplyLeavePage, LeaveStatusPage } = require('../../pages/LeavePages');
const { addDays, isWeekday, listFormat, pickDate, dayLabel, MONTHS } = require('../../utils/datePicker');
const { employeeFact, envKey, needEmployee } = require('../../config/environments');
const { readState, saveState } = require('../../utils/runState');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)

let TYPE = '';   // a leave type the Run-as Employee holds a balance in: the organisation's own (Test Data "Leave type", else found / created) - never a fixed name (2-Dec-2026)
useTenantLeaveTypes(test, 1, ([t]) => { TYPE = t; });
// The Run-as employee's name (no fallback to anyone's name): a test that needs it skips as a test-data issue when it is missing.
const NAME = () => needEmployee('NAME', 'leave rows are found by it');
/** A name as a case-insensitive RegExp (its special characters escaped). */
const nameRe = (name) => new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
const S = 'regression-leave';

// ---------------- small rules ----------------

/** Case runs only on US3 (where the Leave module is fully built). */
function us3Only(why) {
  test.skip(envKey !== 'us3', `US3 only: ${why}`);
}

/** A specially configured leave type named in .env; skips as test data when it is not set. */
function dataType(varName, what) {
  const value = process.env[varName];
  test.skip(!value, `Test data: needs ${what} assigned to ${NAME()} (set ${varName}=<leave type name> in .env).`);
  return value;
}

/**
 * "+T" without waiting for real midnight (tester's method, 23-Nov): the Admin moves the employee's QA branch
 * to a time zone whose midnight is a few minutes away, waits for the day close, then polls check() until it
 * returns something (up to `minutes`). The zone is restored when that is safe; otherwise it goes to the
 * clean-up list. Callers are always behind needsYes.
 */
async function crossBranchMidnight(page, check, minutes = 20) {
  const { branchToJustBeforeMidnight, restoreBranchZone, waitUntil } = require('../../utils/timeTravel');
  const branch = employeeFact('BRANCH');
  test.skip(!branch, 'Test-data issue: <ENV>_EMPLOYEE_BRANCH missing in .env.');
  await signIn(page, 'admin');
  const moved = await branchToJustBeforeMidnight(page, branch, { minMinutes: 4, maxMinutes: 20 });
  try {
    await page.waitForTimeout((moved.midnightInMin + 2) * 60_000);     // past the branch's midnight
    return await waitUntil(page, check, { minutes, everySec: 120, label: `day close of ${branch}` });
  } finally {
    await signIn(page, 'admin');
    await restoreBranchZone(page, branch, moved).catch(() => {});
  }
}

/** Marks the failure as the known defect when it is still there. */
function stillPresent(isPresent, ids) {
  if (isPresent) failureType('Known defect', `${ids} still present`);
}

// ---------------- applying and reviewing (same approach as the Sanity suite) ----------------

/** A free weekday ≥ 14 days ahead that this run has not used and that is not already in Leave Status. */
async function freeDay(page, { from = 14, weekday = null } = {}) {
  const status = new LeaveStatusPage(page);
  await status.open();
  const listed = (await status.listedStartDates()).join(' ');
  const used = readState(S).used || [];
  let d = addDays(new Date(), from);
  while (!isWeekday(d) || (weekday !== null && d.getDay() !== weekday) || listed.includes(listFormat(d)) || used.includes(listFormat(d))) d = addDays(d, 1);
  saveState(S, { used: [...used, listFormat(d)] });
  return d;
}

/** The signed-in person applies a leave; returns { date, end, message }. */
async function applyLeave(page, { type = TYPE, date = null, end = null, half = null } = {}) {
  date = date || await freeDay(page);
  end = end || date;
  const apply = new ApplyLeavePage(page);
  await apply.open();
  await apply.chooseType(type);
  await apply.chooseDates(date, end);
  if (half) await page.getByText(half, { exact: true }).first().click();   // 'First Half' / 'Second Half'
  await apply.reason.fill('QA Auto regression');
  const mark = await startToasts(page);
  await apply.submit();
  const message = await toastTexts(page, mark, 30_000, /submitted|error|already|insufficient|balance|cannot/i);
  if (/submitted/i.test(message)) {
    test.info().annotations.push({ type: 'Created data', description: `${type}${half ? ` (${half})` : ''} ${listFormat(date)}${end !== date ? `–${listFormat(end)}` : ''} for ${NAME()}` });
  }
  return { date, end, message };
}

/** Admin View of Leave Status, searched for the QA employee. Removes the default Pending chip when asked. */
async function openAdminView(page, { allStatuses = false } = {}) {
  const ls = new LeaveStatusPage(page);
  await ls.open();
  await ls.switchToAdmin.click();
  await pause(page, 2000);
  if (allStatuses) await page.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
  await ls.search.fill(NAME()); await ls.search.press('Enter'); await pause(page, 2500);
  return ls;
}

/** Admin opens the review dialog of the employee's leave on `date`. */
async function openReview(page, date, { allStatuses = false } = {}) {
  const ls = await openAdminView(page, { allStatuses });
  await ls.row(listFormat(date)).click();
  const dlg = dialog(page);
  await expect(dlg).toBeVisible();
  return dlg;
}

/** Clicks an action in the review dialog, answers its confirmation, returns the toast text. */
async function act(page, dlg, action, { reason, pickType } = {}) {
  const mark = await startToasts(page);
  await dlg.getByRole('button', { name: new RegExp(`^\\s*${action}\\s*$`, 'i') }).first().click();
  await pause(page, 1000);
  const confirm = page.locator('[role=dialog], [role=alertdialog]').last();
  if (pickType) {                                    // Loss of Pay asks for the leave type
    await confirm.getByRole('combobox').first().click().catch(() => {});
    await page.locator('[cmdk-item], [role=option]').filter({ hasText: pickType }).first().click().catch(() => {});
  }
  if (reason) await confirm.locator('textarea, input').first().fill(reason);
  await confirm.getByRole('button', { name: new RegExp(`^\\s*(${action}|Yes|Confirm)\\s*$`, 'i') }).last().click().catch(() => {});
  return toastTexts(page, mark, 30_000, /Success|Approved|Rejected|Cancelled|Loss of Pay|error|fail/i);
}

/** Text of the employee's own Leave Status row for `date`. */
async function rowText(page, date) {
  const ls = new LeaveStatusPage(page);
  await ls.open();
  return (await ls.row(listFormat(date)).innerText().catch(() => '')).replace(/\s+/g, ' ');
}

/** Employee's Leave Balance page as { 'Casual Leave': { total, applied, balance }, … }. */
async function readBalances(page) {
  await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
  const h = await tableHeaders(page);
  const col = (re) => h.findIndex((x) => re.test(x));
  const [ti, ai, bi] = [col(/^Total/i), col(/^Applied/i), col(/^Balance/i)];
  const rows = await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())));
  const map = {};
  for (const c of rows) if (c[0]) map[c[0]] = { total: Number(c[ti]), applied: Number(c[ai]), balance: Number(c[bi]) };
  return map;
}
const show = (m) => Object.entries(m).map(([t, v]) => `${t} ${v.total}/${v.applied}/${v.balance}`).join('; ');

/** The "Available" figure shown on Apply Leave for a type. */
async function availableOnApply(page, type) {
  const apply = new ApplyLeavePage(page);
  await apply.open(); await apply.chooseType(type);
  await pause(page, 1500);
  return Number(((await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).match(/Available[^\d-]*(-?\d+(\.\d+)?)/i) || [])[1] ?? NaN);
}

/** Opens Leave Calendar on the month of `date`; returns the event texts of that month. */
async function calendarEvents(page, date) {
  await openMenu(page, 'Leave', 'Leave Calendar', '/app/leave/leavecalendar');
  const title = async () => (await page.locator('.rbc-toolbar-label, h2, h3').first().innerText().catch(() => '')).trim();
  for (let i = 0; i < 24 && !(await title()).includes(MONTHS[date.getMonth()]); i++) {
    await page.getByRole('button', { name: /^(Next|›|>)$/ }).first().click(); await page.waitForTimeout(1200);
  }
  return page.locator('.rbc-event').allInnerTexts();
}

/** Applies a filter on Leave Status (Admin View) by status, e.g. 'Unapproved', 'Approved', 'Loss of pay'. */
async function filterByStatus(page, status) {
  await page.getByRole('button', { name: /filter/i }).first().click().catch(() => page.locator('[aria-label*=filter i]').first().click());
  await pause(page, 1500);
  const panel = dialog(page);
  await choose(panel, /Leave Status/i, status);
  await panel.getByRole('button', { name: /^(Apply|Filter|Search|Submit)$/i }).last().click().catch(() => {});
  await pause(page, 2500);
}

/** Reads every row of a paged table by clicking Next until it stops. */
async function walkPages(page, max = 40) {
  const all = [];
  for (let i = 0; i < max; i++) {
    all.push(...(await tableRows(page)).filter((r) => !/No data/i.test(r)));
    const next = page.getByRole('button', { name: /^(Next|›|>|»)$|next page/i }).first();
    if (!(await next.isVisible().catch(() => false)) || await next.isDisabled().catch(() => true)) break;
    await next.click(); await page.waitForTimeout(2000);
  }
  return all;
}

/** Opens the QA employee's first Unapproved record (Admin View), or returns null. */
async function openUnapproved(page) {
  await openAdminView(page, { allStatuses: true });
  const row = page.locator('tbody tr').filter({ hasText: /Unapproved/ }).filter({ hasText: NAME() }).first();
  if (!(await row.count())) return null;
  await row.click();
  return dialog(page);
}

/** Opens the first review dialog of the QA employee in Admin View (any status), or null. */
async function openAnyReview(page, { allStatuses = true, hasText = null } = {}) {
  await openAdminView(page, { allStatuses });
  let row = page.locator('tbody tr').filter({ hasText: NAME() });
  if (hasText) row = row.filter({ hasText });
  if (!(await row.count())) return null;
  await row.first().click();
  const dlg = dialog(page);
  await dlg.waitFor().catch(() => {});
  return dlg;
}

/** Admin View row of a past-dated Approved leave of the QA employee, or null. */
async function pastApprovedRow(page) {
  await openAdminView(page, { allStatuses: true });
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const rows = page.locator('tbody tr').filter({ hasText: NAME() }).filter({ hasText: /Approved/ });
  for (let i = 0; i < await rows.count(); i++) {
    const m = (await rows.nth(i).innerText()).match(/[A-Z][a-z]{2} [A-Z][a-z]{2} \d{2} \d{4}|\d{2}\/\d{2}\/\d{4}/);
    if (m && new Date(m[0]) < today) return rows.nth(i);
  }
  return null;
}

/** Leave Ledger for an employee (US3). Returns the page text. */
async function openLedger(page, who = NAME(), type = null) {
  await openMenu(page, 'Leave', 'Leave Ledger');
  const box = page.getByPlaceholder(/Search|Employee/i).first();
  if (await box.isVisible().catch(() => false)) {
    await box.fill(who); await pause(page, 2000);
    await page.locator('[cmdk-item], [role=option], li').filter({ hasText: who }).first().click().catch(() => {});
    await pause(page, 3000);
  }
  if (type) { await page.getByText(type, { exact: true }).first().click().catch(() => {}); await pause(page, 2000); }
  return (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).replace(/\s+/g, ' ');
}
const ledgerBalance = (text) => Number((text.match(/Balance[^\d-]*(-?\d+(\.\d+)?)/i) || [])[1] ?? NaN);

/** Leave Balance › Admin View rows (all employees). */
async function openBalanceAdmin(page) {
  await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
  await page.getByRole('button', { name: 'Switch to Admin View' }).click().catch(() => {});
  await pause(page, 3000);
}

/** Two non-QA employees' balance rows (names stay in the run folder only). */
async function otherBalances(page) {
  await openBalanceAdmin(page);
  const rows = (await tableRows(page)).filter((r) => !r.includes(NAME()) && !/QA|No data/i.test(r)).slice(0, 2);
  return rows.map((r) => ({ key: r.split(' ').slice(0, 2).join(' '), row: r }));
}

/** The date formats used in a text: DD/MM/YYYY, JS ("Wed Dec 09 2026"), "9 Dec 2026", ISO. */
function dateFormats(text) {
  const f = new Set();
  if (/\b\d{2}\/\d{2}\/\d{4}\b/.test(text)) f.add('DD/MM/YYYY');
  if (/\b[A-Z][a-z]{2} [A-Z][a-z]{2} \d{2} \d{4}\b/.test(text)) f.add('JS date');
  if (/\b\d{1,2}(st|nd|rd|th)? [A-Z][a-z]{2,8},? \d{4}\b/.test(text)) f.add('D Month YYYY');
  if (/\b\d{4}-\d{2}-\d{2}\b/.test(text)) f.add('ISO');
  return [...f];
}

/** Yesterday, or the last weekday before today. */
function lastWeekday() {
  let d = addDays(new Date(), -1);
  while (!isWeekday(d)) d = addDays(d, -1);
  return d;
}

/** True when a day can be clicked in the Start Date calendar of Apply Leave. */
async function dayPickable(page, apply, date) {
  await apply.startDate.click();
  const cal = dialog(page);
  const selects = cal.locator('select');
  if (await selects.count() >= 2) { await selects.nth(0).selectOption(String(date.getMonth())); await selects.nth(1).selectOption(String(date.getFullYear())); }
  const btn = cal.locator(`button[aria-label*="${dayLabel(date)}"]`).first();
  const ok = (await btn.count()) > 0 && !(await btn.isDisabled().catch(() => true));
  await page.keyboard.press('Escape');
  return ok;
}

test.describe('Regression › Leave', () => {
  test.slow();

  // Before anything is written: snapshot two non-QA employees' balances for REG-LV-005.
  test.beforeAll(async ({ browser }) => {
    if (readState(S).others) return;
    const page = await browser.newPage();
    try { await signIn(page, 'admin'); saveState(S, { others: await otherBalances(page) }); } catch { /* REG-LV-005 reports it */ } finally { await page.close(); }
  });

  // ======================= A. Functional regression =======================

  test('REG-LV-001 Approve updates balance and calendar, other balances untouched @regression @leave', async ({ page }) => {
    expected('Toast; that type B−1; other types unchanged; date on calendar');
    // 1. Employee notes all balances, then applies one Casual Leave day
    await signIn(page, 'employee');
    const before = await readBalances(page);
    const r = await applyLeave(page);
    // 2. Admin approves it from the review dialog
    await signIn(page, 'admin');
    const msg = await act(page, await openReview(page, r.date), 'Approve');
    // 3. Employee reads balances again and the calendar month of the leave
    await signIn(page, 'employee');
    const after = await readBalances(page);
    const events = await calendarEvents(page, r.date);
    const others = Object.keys(before).filter((t) => t !== TYPE && before[t].balance !== after[t]?.balance);
    actual(`"${msg || 'none'}" for ${listFormat(r.date)}. Before: ${show(before)}. After: ${show(after)}. Other types changed: ${others.join(', ') || 'none'}. Calendar events that month: ${events.length}.`);
    expect(msg).toMatch(/Approved Successfully/i);
    expect(after[TYPE].balance).toBe(before[TYPE].balance - 1);
    expect(others).toEqual([]);
    expect(events.join(' ')).toMatch(new RegExp(`Casual|${nameRe(NAME()).source}`, 'i'));
  });

  test('REG-LV-002 A pending leave already counts @regression @leave', async ({ page }) => {
    expected('Applied +1, Balance B−1 while Pending');
    await signIn(page, 'employee');
    const before = await readBalances(page);
    const r = await applyLeave(page);                        // left Pending
    const after = await readBalances(page);
    actual(`${TYPE} before ${JSON.stringify(before[TYPE])}, after (Pending) ${JSON.stringify(after[TYPE])}; "${r.message}".`);
    expect(r.message).toMatch(/submitted/i);
    expect(after[TYPE].applied).toBe(before[TYPE].applied + 1);
    expect(after[TYPE].balance).toBe(before[TYPE].balance - 1);
  });

  test('REG-LV-003 LOP on a pending leave, then cancel @regression @leave', async ({ page }) => {
    expected('"…Loss of Pay Successfully"; shows "<type> LOP · Approved" (N96); counted once; cancel restores B');
    // 1. Employee: balance B, then apply one day
    await signIn(page, 'employee');
    const b = (await readBalances(page))[TYPE].balance;
    const r = await applyLeave(page);
    // 2. Admin marks it Loss of Pay with the type
    await signIn(page, 'admin');
    const lop = await act(page, await openReview(page, r.date), 'Loss of Pay', { pickType: TYPE });
    // 3. Employee reads the row and the balance (counted once)
    await signIn(page, 'employee');
    const row = await rowText(page, r.date);
    const afterLop = (await readBalances(page))[TYPE].balance;
    // 4. Admin cancels it; employee balance back to B
    await signIn(page, 'admin');
    const cancel = await act(page, await openReview(page, r.date, { allStatuses: true }), 'Cancel');
    await signIn(page, 'employee');
    const afterCancel = (await readBalances(page))[TYPE].balance;
    actual(`LOP "${lop || 'none'}"; row ${row}; balance B=${b} → after LOP ${afterLop} → after cancel ${afterCancel} ("${cancel || 'none'}").`);
    expect(lop).toMatch(/Loss of Pay Successfully/i);
    expect(row).toMatch(/LOP/); expect(row).toMatch(/Approved/);
    expect(b - afterLop).toBeLessThanOrEqual(1);               // never counted twice
    expect(afterCancel).toBe(b);
  });

  test('REG-LV-004 Leave across a holiday: Deductible Holidays OFF vs ON @regression @leave', async ({ page }) => {
    expected('OFF = 2 days (bal 4); ON = 3 days (bal 3); never a fraction');
    us3Only('Deductible Holidays is an Advanced Leave Builder setting.');
    const off = dataType('REG_LV_HOLIDAY_OFF_TYPE', 'a 6-day QA policy with Deductible Holidays OFF');
    const on = dataType('REG_LV_HOLIDAY_ON_TYPE', 'a 6-day QA policy with Deductible Holidays ON');
    const hol = process.env.REG_LV_QA_HOLIDAY;               // a QA holiday on a Wednesday, e.g. 2026-12-16
    test.skip(!hol, 'Test data: needs a QA holiday on a future Wednesday (set REG_LV_QA_HOLIDAY=YYYY-MM-DD).');
    const wed = new Date(`${hol}T00:00:00`);
    const results = [];
    for (const type of [off, on]) {
      // Apply Tue–Thu over the holiday; read Number of Leaves; approve; read balance; cancel
      await signIn(page, 'employee');
      const apply = new ApplyLeavePage(page);
      await apply.open(); await apply.chooseType(type); await apply.chooseDates(addDays(wed, -1), addDays(wed, 1));
      const n = Number(await apply.numberOfLeaves.inputValue());
      const r = await applyLeave(page, { type, date: addDays(wed, -1), end: addDays(wed, 1) });
      await signIn(page, 'admin');
      await act(page, await openReview(page, r.date), 'Approve');
      await signIn(page, 'employee');
      const bal = (await readBalances(page))[type]?.balance;
      await signIn(page, 'admin');
      await act(page, await openReview(page, r.date, { allStatuses: true }), 'Cancel');
      results.push({ type, n, bal });
    }
    actual(results.map((x) => `${x.type}: ${x.n} day(s), balance ${x.bal}`).join('; ') + ' (both cancelled).');
    expect([results[0].n, results[0].bal]).toEqual([2, 4]);
    expect([results[1].n, results[1].bal]).toEqual([3, 3]);
  });

  test('REG-LV-006 Days amounts show without "h" @regression @leave @prod-safe', async ({ page }) => {
    expected('Days leaves "1" / "0.5", no "h"; only hours leaves show "h"');
    const bad = [];
    for (const who of ['employee', 'admin']) {
      await signIn(page, who);
      const ls = new LeaveStatusPage(page); await ls.open();
      if (who === 'admin') { await ls.switchToAdmin.click(); await pause(page, 2500); }
      const h = await tableHeaders(page);
      const ni = h.findIndex((x) => /No.? of Leaves/i.test(x));
      const cells = await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())));
      // Casual Leave is a days type: its amount must be a plain number
      for (const c of cells) if (c.join(' ').includes(TYPE) && /h/i.test(c[ni] || '')) bad.push(`${who}: ${c[ni]}`);
    }
    actual(`Days amounts with "h": ${bad.join(', ') || 'none'}.`);
    expect(bad).toEqual([]);
  });

  test('REG-LV-007 Past date apply follows Past Days (unticked = no limit) @regression @leave', async ({ page }) => {
    expected('Yesterday pickable (LV-RES-06 / N36); record hours-policy difference for retest');
    const type = dataType('REG_LV_PASTDAYS_OFF_TYPE', 'a QA days policy with Past Days unticked');
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page);
    await apply.open(); await apply.chooseType(type);
    const day = lastWeekday();
    const ok = await dayPickable(page, apply, day);
    const hours = process.env.REG_LV_HOURS_TYPE;
    let hoursOk = 'not checked (no REG_LV_HOURS_TYPE)';
    if (hours) { await apply.open(); await apply.chooseType(hours); hoursOk = (await dayPickable(page, apply, day)) ? 'pickable' : 'NOT pickable'; }
    actual(`${type}: ${listFormat(day)} ${ok ? 'pickable' : 'NOT pickable'}. Hours policy: ${hoursOk}. (Not submitted.)`);
    expect(ok).toBe(true);
  });

  test('REG-LV-008 Admin cancels an approved leave on a past date @regression @leave', async ({ page }) => {
    needsYes('REG-LV-008', `midnight engine run (+T): moves ${employeeFact('BRANCH') || 'the QA branch'} so its midnight is minutes away, when no past approved leave exists yet`);
    expected('Cancel offered and works (CAN-PAST); balance B+1');
    test.setTimeout(60 * 60_000);
    await signIn(page, 'admin');
    let target = await pastApprovedRow(page);
    if (!target) {
      // Prepare (+T): approve a leave for the branch's today, then let the branch's day close
      await signIn(page, 'employee');
      const apply = new ApplyLeavePage(page); await apply.open();
      const today = new Date(); today.setHours(0, 0, 0, 0);
      await apply.chooseType(TYPE); await apply.chooseDates(today); await apply.reason.fill('QA Auto +T past-date cancel');
      const m = await startToasts(page); await apply.submit(); const sub = await toastTexts(page, m, 30_000);
      test.skip(!/submitted/i.test(sub), `Test data: could not apply a leave for today ("${sub}").`);
      test.info().annotations.push({ type: 'Created data', description: `${TYPE} today (${listFormat(today)}) for ${NAME()}, approved, then cancelled after the day closed` });
      await signIn(page, 'admin');
      const ls = new LeaveStatusPage(page); await ls.open(); await ls.switchToAdmin.click(); await pause(page, 2000);
      await ls.search.fill(NAME()); await ls.search.press('Enter'); await pause(page, 2500);
      await ls.row(listFormat(today)).click();
      await act(page, dialog(page), 'Approve');
      await crossBranchMidnight(page, async () => (await pastApprovedRow(page)) ? true : null);
      target = await pastApprovedRow(page);
    }
    await signIn(page, 'employee');
    const b = (await readBalances(page))[TYPE].balance;
    await signIn(page, 'admin');
    target = await pastApprovedRow(page);
    test.skip(!target, `Test data: no approved past-dated leave for ${NAME()}.`);
    await target.click();
    const dlg = dialog(page);
    const hasCancel = await dlg.getByRole('button', { name: /^Cancel( leave)?$/i }).count();
    const msg = hasCancel ? await act(page, dlg, 'Cancel') : '';
    await signIn(page, 'employee');
    const after = (await readBalances(page))[TYPE].balance;
    actual(`Cancel offered: ${hasCancel ? 'yes' : 'NO'}; "${msg || 'none'}"; balance ${b} → ${after}.`);
    expect(hasCancel).toBeGreaterThan(0);
    expect(msg).toMatch(/Cancelled Successfully/i);
    expect(after).toBe(b + 1);
  });

  test('REG-LV-009 Unapproved review actions; Not a Leave keeps attendance @regression @leave', async ({ page }) => {
    needsYes('REG-LV-009', `midnight engine run (+T): when ${NAME()} has no Unapproved record, the QA branch is moved so its midnight is minutes away and the day closes with no check-in`);
    expected('Four actions; record removed; attendance hours stay; Absconding toast "Leave Approved!" intended');
    test.setTimeout(60 * 60_000);
    await signIn(page, 'admin');
    let dlg = await openUnapproved(page);
    if (!dlg) {
      // Prepare (+T): the employee does not check in; the branch's day closes; the engine marks Unapproved
      await crossBranchMidnight(page, async () => { const d = await openUnapproved(page); if (d) { await page.keyboard.press('Escape'); return true; } return null; });
      dlg = await openUnapproved(page);
    }
    test.skip(!dlg, `Test data: no Unapproved record for ${NAME()} even after the branch's day closed (attendance policy on the branch?).`);
    // 1. The four actions
    const buttons = (await dlg.getByRole('button').allInnerTexts()).map((b) => b.trim()).filter(Boolean);
    const dayText = (await dlg.innerText()).replace(/\s+/g, ' ');
    // 2. Not a Leave → Save Attendance
    await dlg.getByRole('button', { name: 'Not a Leave', exact: true }).click();
    const form = dialog(page);
    const times = form.getByPlaceholder(/Time/i);
    await times.nth(0).fill('09:00'); await times.nth(1).fill('17:00');
    const mark = await startToasts(page);
    await form.getByRole('button', { name: /Save Attendance/i }).click();
    const msg = await toastTexts(page, mark, 30_000);
    // 3. The record has left the Unapproved list
    const still = await openUnapproved(page);
    actual(`Buttons: ${buttons.join(', ')}; "${msg || 'none'}"; Unapproved record ${still ? 'STILL listed' : 'removed'}. Record: ${dayText.slice(0, 120)}. (Absconding not taken on this record; covered by SAN-LV-017.)`);
    for (const b of ['Not a Leave', 'Approve', 'Absconding', 'Loss of Pay']) expect(buttons).toContain(b);
    expect(msg).toMatch(/Attendance Saved Successfully/i);
  });

  test('REG-LV-010 Don\'t Allow type refuses over-balance with exact text @regression @leave @negative', async ({ page }) => {
    expected('"Insufficient leave balance. Available: {n} day(s)."; not saved (US3; US13 untested)');
    const type = dataType('REG_LV_DONTALLOW_TYPE', 'a QA leave type with Exceed Leave Balance = Don\'t Allow');
    await signIn(page, 'employee');
    const avail = await availableOnApply(page, type);
    let start = addDays(new Date(), 60); while (start.getDay() !== 1) start = addDays(start, 1);
    const end = addDays(start, Math.ceil((avail + 1) / 5) * 7);      // more weekdays than the balance
    const r = await applyLeave(page, { type, date: start, end });
    actual(`Available ${avail}; message "${r.message || 'none'}".`);
    expect(r.message).toMatch(/Insufficient leave balance\. Available: -?\d+(\.\d+)? day\(s\)\./);
    expect(r.message).not.toMatch(/submitted/i);
  });

  test('REG-LV-011 PR field only for PR-configured types, then mandatory @regression @leave', async ({ page }) => {
    expected('PR list populated and required only for the PR type; absent for the other');
    const prType = dataType('REG_LV_PR_TYPE', 'a QA leave type configured with Person Responsible');
    const seen = [];
    for (const who of ['admin', 'employee']) {
      await signIn(page, who);
      const apply = new ApplyLeavePage(page);
      // PR type: the field is shown and its list has names
      await apply.open(); await apply.chooseType(prType); await pause(page, 1500);
      const pr = page.getByText(/Person responsible/i).first();
      const prShown = await pr.isVisible().catch(() => false);
      let options = 0;
      if (prShown) { await field(page, /Person responsible/i).click().catch(() => {}); await pause(page, 1000); options = await page.locator('[cmdk-item], [role=option]').count(); await page.keyboard.press('Escape'); }
      const star = prShown ? /\*/.test(await pr.innerText()) : false;
      // Non-PR type: no field
      await apply.open(); await apply.chooseType(TYPE); await pause(page, 1500);
      const prOther = await page.getByText(/Person responsible/i).count();
      seen.push({ who, prShown, options, star, prOther });
    }
    actual(seen.map((s) => `${s.who}: PR type field ${s.prShown ? 'shown' : 'MISSING'} (${s.options} names, required ${s.star ? 'yes' : 'no'}); ${TYPE} field ${s.prOther ? 'SHOWN' : 'absent'}`).join('. ') + '. (Not submitted.)');
    for (const s of seen) { expect(s.prShown).toBe(true); expect(s.options).toBeGreaterThan(0); expect(s.prOther).toBe(0); }
  });

  test('REG-LV-012 Submit without a PR is not silent @regression @leave @negative', async ({ page }) => {
    expected('Clear validation message; no silent failure, no record');
    const prType = dataType('REG_LV_PR_TYPE', 'a QA leave type configured with Person Responsible');
    await signIn(page, 'employee');
    const r = await applyLeave(page, { type: prType });          // PR left empty
    const red = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').locator('input, button, textarea').evaluateAll((els) => els.filter((e) => /239, 68, 68|220, 38, 38|255, 0, 0/.test(getComputedStyle(e).borderColor)).length);
    const inline = await page.getByText(/person responsible.*required|required/i).count();
    actual(`Message "${r.message || 'none'}"; red fields ${red}; inline "required" ×${inline}.`);
    expect(r.message).not.toMatch(/submitted/i);
    expect(Boolean(r.message) || inline > 0, 'a visible message').toBe(true);
  });

  test('REG-LV-013 Same half twice refused, other half allowed @regression @leave @negative', async ({ page }) => {
    expected('Second First-Half refused; Second Half accepted (US3 rule; US13 needs a ruling)');
    us3Only('the half-day rule N222 is ruled on US3; US13 is REG-LV-037.');
    await signIn(page, 'employee');
    const a = await applyLeave(page, { half: 'First Half' });
    const b = await applyLeave(page, { date: a.date, half: 'First Half' });
    const c = await applyLeave(page, { date: a.date, half: 'Second Half' });
    actual(`${listFormat(a.date)}: First Half "${a.message}"; First Half again "${b.message}"; Second Half "${c.message}".`);
    expect(a.message).toMatch(/submitted/i);
    expect(b.message).not.toMatch(/submitted/i);
    expect(c.message).toMatch(/submitted/i);
  });

  test('REG-LV-014 Approval chain: PR to HR, PR rejection final, Supervisor to HR, HR override @regression @leave', async () => {
    expected('Each moves to the next approver as ruled; PR rejection cannot be re-approved; HR override works');
    test.skip(true, 'Test data: needs Person Responsible and Supervisor logins for QA employees (not in .env). Added for later.');
  });

  test('REG-LV-015 Date format consistent in Review window and list @regression @leave @prod-safe', async ({ page }) => {
    expected('Same date format everywhere (org format)');
    await signIn(page, 'admin');
    await openAdminView(page, { allStatuses: true });
    const first = page.locator('tbody tr').filter({ hasText: NAME() }).first();
    test.skip(!(await first.count()), `Test data: no leave row for ${NAME()}.`);
    const listF = dateFormats(await first.innerText());
    await first.click();
    const dlgF = dateFormats(await dialog(page).innerText());
    await page.keyboard.press('Escape');
    actual(`List row formats: ${listF.join(', ') || 'none'}; Review formats: ${dlgF.join(', ') || 'none'}. (Closed without action.)`);
    expect(new Set([...listF, ...dlgF]).size).toBe(1);
  });

  test('REG-LV-016 Unapproved filter paginates without repeats @regression @leave @prod-safe', async ({ page }) => {
    expected('Each record once; totals equal across page sizes');
    await signIn(page, 'admin');
    const ls = new LeaveStatusPage(page); await ls.open();
    await ls.switchToAdmin.click(); await pause(page, 2500);
    await page.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
    await filterByStatus(page, 'Unapproved');
    // 1. All pages at the default page size
    const first = await walkPages(page);
    // 2. All pages at another page size
    const size = page.locator('select').last();
    const sizes = await size.locator('option').allInnerTexts().catch(() => []);
    if (sizes.length > 1) { await size.selectOption({ index: 1 }); await pause(page, 2500); }
    await page.getByRole('button', { name: /^(1|First|«)$/ }).first().click().catch(() => {});
    const second = await walkPages(page);
    const repeats = first.filter((r, i) => first.indexOf(r) !== i);
    actual(`Default size: ${first.length} rows (${repeats.length} repeated); size "${sizes[1] || 'n/a'}": ${second.length} rows.`);
    expect(repeats).toEqual([]);
    expect(second.length).toBe(first.length);
  });

  test('REG-LV-017 Cancel a future-dated LOP leave @regression @leave', async ({ page }) => {
    expected('Cancel allowed; Applied back to previous; status Cancelled');
    await signIn(page, 'employee');
    const applied = (await readBalances(page))[TYPE].applied;
    const r = await applyLeave(page);
    await signIn(page, 'admin');
    const lop = await act(page, await openReview(page, r.date), 'Loss of Pay', { pickType: TYPE });
    const cancel = await act(page, await openReview(page, r.date, { allStatuses: true }), 'Cancel');
    await signIn(page, 'employee');
    const row = await rowText(page, r.date);
    const after = (await readBalances(page))[TYPE].applied;
    actual(`LOP "${lop || 'none'}"; cancel "${cancel || 'none'}"; row ${row}; Applied ${applied} → ${after}.`);
    expect(cancel).toMatch(/Cancelled Successfully/i);
    expect(row).toMatch(/Cancelled/);
    expect(after).toBe(applied);
  });

  test('REG-LV-018 Half-day keeps the shift; full-day cancel does not restore it @regression @leave', async () => {
    expected('Half-day shift kept; full-day shift removed and not restored (by design, not a defect)');
    test.skip(true, `Test data: needs shift allocations for ${NAME()} on two free future days (Shifts module); run with the Shifts set-up.`);
  });

  test('REG-LV-019 Leave from Shift Calendar is auto-approved but restrictions apply @regression @leave', async () => {
    expected('Valid one auto-approved; breaching one refused with the restriction message');
    test.skip(true, `Test data: needs a QA leave type with a restriction (e.g. notice period) and shift allocations for ${NAME()}.`);
  });

  test('REG-LV-020 Calendar marks holidays/weekends and draws each status @regression @leave', async ({ page }) => {
    expected('Holiday/weekend marked; pending bar spans weekend; Rejected/Cancelled have own swatch (US3)');
    us3Only('Leave Calendar legend and holiday marking are US3 features.');
    await signIn(page, 'employee');
    await openMenu(page, 'Leave', 'Leave Calendar', '/app/leave/leavecalendar');
    const legend = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText();
    const holiday = await page.locator('[class*=holiday i], [title*=holiday i]').count() + (/Holiday/i.test(legend) ? 1 : 0);
    const weekend = await page.locator('[class*=weekend i], [class*=off-day i]').count() + (/Weekend/i.test(legend) ? 1 : 0);
    const events = await page.locator('.rbc-event').allInnerTexts();
    const drawn = ['Rejected', 'Cancelled'].filter((s) => legend.includes(s));
    actual(`Holiday marks ${holiday}; weekend marks ${weekend}; events this month ${events.length}; legend has: ${drawn.join(', ') || 'neither Rejected nor Cancelled'}.`);
    expect(holiday).toBeGreaterThan(0);
    expect(weekend).toBeGreaterThan(0);
    expect(drawn).toEqual(['Rejected', 'Cancelled']);
  });

  test('REG-LV-021 Leave Balance = Ledger = Available Leave on Apply @regression @leave @prod-safe', async ({ page }) => {
    expected('Equal for every type (US3; not verified on US13)');
    us3Only('Leave Ledger exists on US3.');
    // 1. Employee: Leave Balance and Apply Leave "Available" per type
    await signIn(page, 'employee');
    const bal = await readBalances(page);
    const rows = [];
    for (const t of Object.keys(bal)) rows.push({ t, balance: bal[t].balance, available: await availableOnApply(page, t) });
    // 2. Admin: Ledger figure per type
    await signIn(page, 'admin');
    for (const r of rows) r.ledger = ledgerBalance(await openLedger(page, NAME(), r.t));
    const differ = rows.filter((r) => !(r.balance === r.ledger && r.ledger === r.available));
    actual(rows.map((r) => `${r.t}: balance ${r.balance} / ledger ${r.ledger} / available ${r.available}`).join('; '));
    expect(differ.map((r) => r.t)).toEqual([]);
  });

  test('REG-LV-022 Ledger totals only for chosen dates; lapse not "used" @regression @leave @prod-safe', async ({ page }) => {
    expected('Totals = rows in range; lapse shown as lapse, not used (US3)');
    us3Only('Leave Ledger exists on US3.');
    const who = process.env.REG_LV_LAPSE_EMPLOYEE;
    test.skip(!who, 'Test data: needs a QA employee whose ledger has a lapse row (set REG_LV_LAPSE_EMPLOYEE=<name>).');
    await signIn(page, 'admin');
    const text = await openLedger(page, who);
    const rows = await tableRows(page);
    const lapse = rows.filter((r) => /laps/i.test(r));
    const used = Number((text.match(/Used[^\d-]*(-?\d+(\.\d+)?)/i) || [])[1] ?? NaN);
    const usedRows = rows.filter((r) => /used|leave taken|applied/i.test(r) && !/laps/i.test(r))
      .reduce((s, r) => s + Number((r.match(/-?\d+(\.\d+)?(?!.*\d)/) || [0])[0]), 0);
    actual(`Rows ${rows.length}; lapse rows ${lapse.length} (${lapse.join(' | ').slice(0, 160)}); Used tile ${used}; sum of used rows ${usedRows}.`);
    expect(lapse.length).toBeGreaterThan(0);
    expect(Math.abs(used)).toBe(Math.abs(usedRows));
  });

  // ======================= B. Defect / finding retests =======================

  test('REG-LV-023 Retest D-01: Leave Balance 0 while Ledger shows the accrual @regression @leave @prod-safe', async ({ page }) => {
    expected('Same figure');
    us3Only('D-01 is a US3 finding.');
    const type = dataType('REG_LV_ACCRUAL_TYPE', 'an accruing (Advanced) QA leave type');
    await signIn(page, 'employee');
    const balance = (await readBalances(page))[type]?.balance;
    await signIn(page, 'admin');
    const ledger = ledgerBalance(await openLedger(page, NAME(), type));
    actual(`${type}: Leave Balance ${balance}; Ledger ${ledger}.`);
    stillPresent(balance !== ledger, 'D-01, OUR-BR-027 (ADO 7468/7903/8874/8912)');
    expect(balance).toBe(ledger);
  });

  test('REG-LV-024 Retest D-05: Ledger tiles vs rows vs Balance; future lapse not used @regression @leave @prod-safe', async ({ page }) => {
    expected('Consistent; future lapse not \'used\'');
    us3Only('D-05 is a US3 finding.');
    const type = process.env.REG_LV_ACCRUAL_TYPE || TYPE;
    await signIn(page, 'employee');
    const balance = (await readBalances(page))[type]?.balance;
    await signIn(page, 'admin');
    const text = await openLedger(page, NAME(), type);
    const tile = ledgerBalance(text);
    const rows = await tableRows(page);
    const lastRunning = Number(((rows[rows.length - 1] || '').match(/-?\d+(\.\d+)?(?!.*\d)/) || [])[0] ?? NaN);
    const today = new Date();
    const futureLapseUsed = rows.some((r) => /laps/i.test(r) && /used/i.test(r) && new Date(r.match(/\d{2}\/\d{2}\/\d{4}|[A-Z][a-z]{2} [A-Z][a-z]{2} \d{2} \d{4}/)?.[0] || 0) > today);
    actual(`${type}: tile ${tile}; last running row ${lastRunning}; Leave Balance ${balance}; future lapse counted as used: ${futureLapseUsed ? 'YES' : 'no'}.`);
    stillPresent(!(tile === lastRunning && lastRunning === balance) || futureLapseUsed, 'D-05, OUR-LEDGER-TILE, O-04f (ADO 9921)');
    expect([tile, lastRunning]).toEqual([balance, balance]);
    expect(futureLapseUsed).toBe(false);
  });

  test('REG-LV-025 Retest R41-RANGE: Ledger range shows rows after the End Date @regression @leave @prod-safe', async ({ page }) => {
    expected('No 2028 rows');
    us3Only('R41-RANGE is a US3 finding.');
    await signIn(page, 'admin');
    await openLedger(page, NAME());
    // Set the range End Date to 31-Dec-2027
    const end = page.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).nth(1);
    await pickDate(page, end, new Date(2027, 11, 31));
    await pause(page, 3000);
    const late = (await walkPages(page)).filter((r) => /2028/.test(r));
    actual(`Rows dated 2028: ${late.length}${late.length ? ` (${late[0]})` : ''}.`);
    stillPresent(late.length > 0, 'R41-RANGE, OUR-O-04F-RANGE (ADO 9278)');
    expect(late).toEqual([]);
  });

  test('REG-LV-026 Retest LV-LED-06: false Ineligibility & Mismatch Report inside probation @regression @leave @prod-safe', async ({ page }) => {
    expected('No false report');
    us3Only('LV-LED-06 is a US3 finding.');
    const who = process.env.REG_LV_PROBATION_EMPLOYEE;
    test.skip(!who, 'Test data: needs a QA employee in probation (set REG_LV_PROBATION_EMPLOYEE=<name>).');
    await signIn(page, 'admin');
    const text = await openLedger(page, who);
    const report = /Ineligibility|Mismatch Report/i.test(text);
    actual(`Ledger of ${who}: Ineligibility & Mismatch Report ${report ? 'SHOWN' : 'not shown'}.`);
    stillPresent(report, 'LV-LED-06');
    expect(report).toBe(false);
  });

  test('REG-LV-027 Retest LV-LED-08: Ledger hides a policy until its Validity From @regression @leave @prod-safe', async ({ page }) => {
    expected('Policy listed');
    us3Only('LV-LED-08 is a US3 finding.');
    const policy = process.env.REG_LV_FUTURE_POLICY;
    test.skip(!policy, `Test data: needs a QA policy with a future Validity From assigned to ${NAME()} (set REG_LV_FUTURE_POLICY=<name>).`);
    await signIn(page, 'admin');
    const text = await openLedger(page, NAME());
    const listed = text.includes(policy);
    actual(`${policy} ${listed ? 'listed' : 'NOT listed'} in the Ledger.`);
    stillPresent(!listed, 'LV-LED-08');
    expect(listed).toBe(true);
  });

  test('REG-LV-028 Retest VX-24: Ledger employee search fails on a two-word name @regression @leave @prod-safe', async ({ page }) => {
    expected('Both find it');
    await signIn(page, 'admin');
    await openMenu(page, 'Leave', 'Leave Ledger');
    const box = page.getByPlaceholder(/Search|Employee/i).first();
    const found = {};
    for (const q of [NAME(), NAME().split(' ')[0]]) {
      await box.fill(q); await pause(page, 2500);
      found[q] = await page.locator('[cmdk-item], [role=option], li, tbody tr').filter({ hasText: nameRe(NAME()) }).count();
    }
    actual(Object.entries(found).map(([q, n]) => `"${q}" → ${n} match(es)`).join('; '));
    stillPresent(Object.values(found).some((n) => n === 0), 'VX-24');
    for (const n of Object.values(found)) expect(n).toBeGreaterThan(0);
  });

  test('REG-LV-029 Retest BUG-Q5: no holiday-deduction row in Ledger @regression @leave', async ({ page }) => {
    expected('Holiday row shown (LV-DH)');
    us3Only('BUG-Q5 is a US3 finding.');
    const type = dataType('REG_LV_HOLIDAY_ON_TYPE', 'a QA policy with Deductible Holidays ON');
    const hol = process.env.REG_LV_QA_HOLIDAY;
    test.skip(!hol, 'Test data: needs a QA holiday on a future Wednesday (set REG_LV_QA_HOLIDAY=YYYY-MM-DD).');
    const wed = new Date(`${hol}T00:00:00`);
    await signIn(page, 'employee');
    const r = await applyLeave(page, { type, date: addDays(wed, -1), end: addDays(wed, 1) });
    await signIn(page, 'admin');
    await act(page, await openReview(page, r.date), 'Approve');
    await openLedger(page, NAME(), type);
    const rows = await tableRows(page);
    const holidayRow = rows.some((r2) => /holiday/i.test(r2));
    actual(`Leave ${listFormat(r.date)}–${listFormat(r.end)} "${r.message}"; Ledger holiday row: ${holidayRow ? 'shown' : 'NOT shown'}. (Leave left Approved; cancel by hand if needed.)`);
    stillPresent(!holidayRow, 'BUG-Q5');
    expect(holidayRow).toBe(true);
  });

  test('REG-LV-030 Retest D-39: Exceed Leave Balance = Don\'t Allow not enforced @regression @leave @negative', async ({ page }) => {
    expected('Refused');
    us3Only('D-39 is a US3 finding.');
    const type = dataType('REG_LV_DONTALLOW_TYPE', 'a QA leave type with Exceed Leave Balance = Don\'t Allow');
    await signIn(page, 'employee');
    const avail = await availableOnApply(page, type);
    let start = addDays(new Date(), 90); while (start.getDay() !== 1) start = addDays(start, 1);
    const r = await applyLeave(page, { type, date: start, end: addDays(start, Math.ceil((avail + 1) / 5) * 7) });
    actual(`Available ${avail}; message "${r.message || 'none'}".`);
    stillPresent(/submitted/i.test(r.message), 'D-39');
    expect(r.message).not.toMatch(/submitted/i);
  });

  test('REG-LV-031 Retest US3-0007: approved leave dated in the past has no Cancel @regression @leave', async ({ page }) => {
    expected('Cancel offered; balance restored (tester ruling 16-Nov)');
    await signIn(page, 'employee');
    const b = (await readBalances(page))[TYPE].balance;
    await signIn(page, 'admin');
    const target = await pastApprovedRow(page);         // a past-dated Approved leave of the QA employee
    test.skip(!target, `Test data: no past-dated Approved leave for ${NAME()}.`);
    await target.click();
    const dlg = dialog(page);
    const hasCancel = await dlg.getByRole('button', { name: /^Cancel( leave)?$/i }).count();
    const msg = hasCancel ? await act(page, dlg, 'Cancel') : '';
    await signIn(page, 'employee');
    const after = (await readBalances(page))[TYPE].balance;
    actual(`Cancel offered: ${hasCancel ? 'yes' : 'NO'}; "${msg || 'none'}"; balance ${b} → ${after}.`);
    stillPresent(!hasCancel, 'US3-0007, PRD-0015');
    expect(hasCancel).toBeGreaterThan(0);
    expect(msg).toMatch(/Cancelled Successfully/i);
  });

  test('REG-LV-032 Retest X2-HELD-15: employee cannot cancel own approved leave @regression @leave', async ({ page }) => {
    expected('Allowed (N164)');
    us3Only('X2-HELD-15 is a US3 finding.');
    await signIn(page, 'employee');
    const r = await applyLeave(page);
    await signIn(page, 'admin');
    await act(page, await openReview(page, r.date), 'Approve');
    // Employee opens own approved leave and cancels it
    await signIn(page, 'employee');
    const ls = new LeaveStatusPage(page); await ls.open();
    await ls.row(listFormat(r.date)).click();
    const dlg = dialog(page);
    const hasCancel = await dlg.getByRole('button', { name: /^Cancel( leave)?$/i }).count();
    const msg = hasCancel ? await act(page, dlg, 'Cancel') : '';
    actual(`Employee Cancel offered: ${hasCancel ? 'yes' : 'NO'}; "${msg || 'none'}".`);
    stillPresent(!hasCancel, 'X2-HELD-15');
    expect(msg).toMatch(/Cancelled Successfully/i);
  });

  test('REG-LV-033 Retest OUR-LR-091: single-row Review Approve returns 500 @regression @leave', async ({ page }) => {
    expected('Approved');
    us3Only('OUR-LR-091 is a US3 finding.');
    await signIn(page, 'employee');
    const r = await applyLeave(page);
    await signIn(page, 'admin');
    const dlg = await openReview(page, r.date);
    const errors = [];
    page.on('response', (res) => { if (res.status() >= 500) errors.push(`${res.status()} ${res.url().split('?')[0]}`); });
    const msg = await act(page, dlg, 'Approve');
    actual(`"${msg || 'none'}"; server errors: ${errors.join(', ') || 'none'}.`);
    stillPresent(errors.length > 0 || !/Approved Successfully/i.test(msg), 'OUR-LR-091');
    expect(msg).toMatch(/Approved Successfully/i);
  });

  test('REG-LV-034 Retest VX-02/VX-19: PR list empty; Submit fails silently without PR @regression @leave', async ({ page }) => {
    expected('List populated; clear message');
    const prType = dataType('REG_LV_PR_TYPE', 'a QA leave type configured with Person Responsible');
    await signIn(page, 'admin');
    const apply = new ApplyLeavePage(page);
    await apply.open();
    // Admin Apply Leave: choose the employee when the form has an Employee field
    await choose(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^Employee/i, NAME()).catch(() => {});
    await apply.chooseType(prType); await pause(page, 1500);
    await field(page, /Person responsible/i).click().catch(() => {});
    await pause(page, 1000);
    const names = await page.locator('[cmdk-item], [role=option]').count();
    await page.keyboard.press('Escape');
    // Submit without a PR
    const date = await freeDay(page);
    await apply.open();
    await choose(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^Employee/i, NAME()).catch(() => {});
    await apply.chooseType(prType); await apply.chooseDates(date);
    const mark = await startToasts(page);
    await apply.submit();
    const msg = await toastTexts(page, mark, 20_000);
    const inline = await page.getByText(/required/i).count();
    actual(`PR list: ${names} name(s); submit without PR: "${msg || 'none'}", inline "required" ×${inline}.`);
    stillPresent(names === 0 || (!msg && !inline), 'VX-02, VX-19');
    expect(names).toBeGreaterThan(0);
    expect(Boolean(msg) || inline > 0).toBe(true);
  });

  test('REG-LV-035 Retest LV-APV-06: PR box demanded when no approval band uses PR @regression @leave', async ({ page }) => {
    expected('No PR field');
    us3Only('LV-APV-06 is a US3 finding.');
    const type = dataType('REG_LV_PR_NOBAND_TYPE', 'a QA policy with PR ticked but in no approval band');
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page);
    await apply.open(); await apply.chooseType(type); await pause(page, 1500);
    const pr = await page.getByText(/Person responsible/i).count();
    actual(`${type}: PR field ${pr ? 'SHOWN' : 'absent'}. (Not submitted.)`);
    stillPresent(pr > 0, 'LV-APV-06, X2-HELD-06');
    expect(pr).toBe(0);
  });

  test('REG-LV-036 Retest D-13: one approval role named RM / Supervisor / PR / Admin Status @regression @leave @prod-safe', async ({ page }) => {
    expected('One consistent term');
    us3Only('D-13 is a US3 finding.');
    await signIn(page, 'admin');
    const terms = new Set();
    const collect = async () => { for (const m of (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).matchAll(/Reporting Manager|Supervisor|Admin Status/gi)) terms.add(m[0].toLowerCase()); };
    // Leave (Admin View + a review), Employee list, Roles & Permissions
    await openAdminView(page, { allStatuses: true }); await collect();
    await openMenu(page, null, 'Employee', '/app/employee'); await collect();
    await openMenu(page, 'Organization', 'Roles & Permissions').catch(() => {}); await collect();
    actual(`Terms used for the approving role: ${[...terms].join(', ') || 'none found'}.`);
    stillPresent(terms.size > 1, 'D-13, NEW-BUG-23, BUG-10 (ADO 9947)');
    expect(terms.size).toBeLessThanOrEqual(1);
  });

  test('REG-LV-037 Retest VX-07: same half-day accepted twice on one date @regression @leave @negative', async ({ page }) => {
    expected('Second refused (N222 / LV-APP-11)');
    await signIn(page, 'employee');
    const a = await applyLeave(page, { half: 'First Half' });
    const b = await applyLeave(page, { date: a.date, half: 'First Half' });
    actual(`${listFormat(a.date)}: first "${a.message}"; second "${b.message}".`);
    stillPresent(/submitted/i.test(b.message), 'VX-07');
    expect(b.message).not.toMatch(/submitted/i);
  });

  test('REG-LV-038 Retest MON-0043: whole-day hours leave on a two-shift day costs the span @regression @leave', async () => {
    expected('Cost = scheduled hours (4 h / 3.75 h)');
    test.skip(true, 'Test data: needs a Variable-roster QA employee with two shifts on one day, an hours leave type and that employee\'s login.');
  });

  test('REG-LV-039 Retest MON-0036: over-cap hours silently clamped with no message @regression @leave @prod-safe', async ({ page }) => {
    expected('Inline message (cap itself is by design)');
    const type = dataType('REG_LV_HOURS_TYPE', 'an hours-based QA leave type');
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page);
    const day = await freeDay(page);
    await apply.open(); await apply.chooseType(type); await apply.chooseDates(day);
    // Type more hours than the day has
    const hours = page.getByPlaceholder(/Hour/i).first();
    await hours.fill('99'); await hours.blur().catch(() => {});
    await pause(page, 1500);
    const value = await hours.inputValue().catch(() => '');
    const message = await page.getByText(/max|exceed|cannot be more|only \d+/i).count();
    actual(`Typed 99 h → field shows "${value}"; inline message ×${message}. (Not submitted.)`);
    stillPresent(message === 0, 'MON-0036, MON-0045');
    expect(message).toBeGreaterThan(0);
  });

  test('REG-LV-040 Retest MON-0027: employee picker disables past dates though Past Days unticked @regression @leave @prod-safe', async ({ page }) => {
    expected('Past dates selectable (LV-RES-06)');
    const type = dataType('REG_LV_PASTDAYS_OFF_TYPE', 'a QA policy with Past Days unticked');
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page);
    await apply.open(); await apply.chooseType(type);
    const day = lastWeekday();
    const ok = await dayPickable(page, apply, day);
    actual(`${listFormat(day)}: ${ok ? 'selectable' : 'DISABLED'}. (Not submitted.)`);
    stillPresent(!ok, 'MON-0027 (awaiting rule on US13)');
    expect(ok).toBe(true);
  });

  test('REG-LV-041 Retest US3-0011: off-day-only leave refused with holidays/weekends text @regression @leave @negative', async () => {
    expected('Message mentions off days');
    us3Only('US3-0011 is a US3 finding.');
    test.skip(true, 'Test data: needs a Variable-roster QA employee with roster off days and that employee\'s login.');
  });

  test('REG-LV-042 Retest D-56/MON-0029: Review dialog names leave and amount; button reads Cancel leave @regression @leave @prod-safe', async ({ page }) => {
    expected('Amount shown; button reads \'Cancel leave\'');
    const hoursType = process.env.REG_LV_HOURS_TYPE;
    await signIn(page, 'admin');
    const dlg = await openAnyReview(page, { hasText: hoursType || TYPE });
    test.skip(!dlg, `Test data: no ${hoursType || TYPE} leave for ${NAME()}.`);
    const text = (await dlg.innerText()).replace(/\s+/g, ' ');
    const buttons = (await dlg.getByRole('button').allInnerTexts()).map((b) => b.trim()).filter(Boolean);
    await page.keyboard.press('Escape');
    const amount = /\b\d+(\.\d+)?\s*(h|hours?|days?)\b/i.test(text);
    const loneCancel = buttons.includes('Cancel');
    actual(`Dialog names amount: ${amount ? 'yes' : 'NO'}; buttons: ${buttons.join(', ')}. (Closed without action.)`);
    stillPresent(!amount || loneCancel, 'D-56, MON-0029');
    expect(amount).toBe(true);
    expect(loneCancel).toBe(false);
  });

  test('REG-LV-043 Retest OUR-LV-01: Review dialog balance block changes on re-render @regression @leave @prod-safe', async ({ page }) => {
    expected('Stable');
    await signIn(page, 'admin');
    const block = async () => {
      const dlg = await openAnyReview(page);
      if (!dlg) return null;
      const t = ((await dlg.innerText()).match(/(Balance|Available)[\s\S]{0,200}/i) || [''])[0].replace(/\s+/g, ' ');
      await page.keyboard.press('Escape'); await pause(page, 1000);
      return t;
    };
    const first = await block();
    test.skip(first === null, `Test data: no leave row for ${NAME()}.`);
    const second = await block();
    actual(`First: "${first}" | Second: "${second}". (Closed without action.)`);
    stillPresent(first !== second, 'OUR-LV-01');
    expect(second).toBe(first);
  });

  test('REG-LV-044 Retest OUR-LV-02: Review dialog ignores Escape @regression @leave @prod-safe', async ({ page }) => {
    expected('Closes');
    await signIn(page, 'admin');
    const dlg = await openAnyReview(page);
    test.skip(!dlg, `Test data: no leave row for ${NAME()}.`);
    await page.keyboard.press('Escape'); await pause(page, 1500);
    const open = await dlg.isVisible().catch(() => false);
    actual(`After Esc the dialog is ${open ? 'STILL OPEN' : 'closed'}.`);
    stillPresent(open, 'OUR-LV-02');
    expect(open).toBe(false);
  });

  test('REG-LV-045 Retest OUR-F1: Review page hides the day\'s attendance @regression @leave @prod-safe', async ({ page }) => {
    expected('Check-in/out of the day shown');
    await signIn(page, 'admin');
    const dlg = await openUnapproved(page);
    test.skip(!dlg, `Test data: no Unapproved record for ${NAME()}.`);
    const shown = /Check.?in|Check.?out|Punch/i.test(await dlg.innerText());
    await page.keyboard.press('Escape');
    actual(`Day's check-in/out ${shown ? 'shown' : 'NOT shown'} in the review. (Closed without action.)`);
    stillPresent(!shown, 'OUR-F1');
    expect(shown).toBe(true);
  });

  test('REG-LV-046 Retest OUR-LV-05: Unapproved days hidden behind default Pending filter @regression @leave @prod-safe', async ({ page }) => {
    expected('Visible (may be design)');
    await signIn(page, 'admin');
    const ls = new LeaveStatusPage(page); await ls.open();
    await ls.switchToAdmin.click(); await pause(page, 2500);
    const rows = await walkPages(page, 5);
    const unapproved = rows.filter((r) => /Unapproved/.test(r)).length;
    actual(`Default Admin View: ${rows.length} rows, Unapproved among them: ${unapproved}.`);
    stillPresent(unapproved === 0, 'OUR-LV-05 (may be by design)');
    expect(unapproved).toBeGreaterThan(0);
  });

  test('REG-LV-047 Retest US3-0006: LOP leave not listed under Approved filter @regression @leave @prod-safe', async ({ page }) => {
    expected('Rule to confirm (N96: LOP = Approved + tag)');
    us3Only('US3-0006 is a US3 finding.');
    await signIn(page, 'admin');
    const ls = new LeaveStatusPage(page); await ls.open();
    await ls.switchToAdmin.click(); await pause(page, 2500);
    await page.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
    await filterByStatus(page, 'Approved');
    const approvedLop = (await walkPages(page, 10)).filter((r) => /LOP|Loss of pay/i.test(r)).length;
    actual(`Rows tagged LOP under the Approved filter: ${approvedLop}. Rule N96: LOP = Approved + tag (to confirm).`);
    stillPresent(approvedLop === 0, 'US3-0006');
    expect(approvedLop).toBeGreaterThan(0);
  });

  test('REG-LV-048 Retest OUR-LOP-09: LOP deducts the paid-leave balance @regression @leave', async ({ page }) => {
    expected('Unpaid, no paid deduction');
    await signIn(page, 'employee');
    const before = await readBalances(page);
    await signIn(page, 'admin');
    const dlg = await openUnapproved(page);
    test.skip(!dlg, `Test data: no Unapproved record for ${NAME()}.`);
    const msg = await act(page, dlg, 'Loss of Pay', { pickType: TYPE });
    await signIn(page, 'employee');
    const after = await readBalances(page);
    const paidDrop = Object.keys(before).filter((t) => after[t] && after[t].balance < before[t].balance);
    actual(`"${msg || 'none'}"; paid balances that dropped: ${paidDrop.map((t) => `${t} ${before[t].balance}→${after[t].balance}`).join(', ') || 'none'}.`);
    stillPresent(paidDrop.length > 0, 'OUR-LOP-09 (awaiting rule N69/N96)');
    expect(paidDrop).toEqual([]);
  });

  test('REG-LV-049 Retest VX-10: Leave Status list shows raw JS dates @regression @leave @prod-safe', async ({ page }) => {
    expected('DD/MM/YYYY');
    await signIn(page, 'employee');
    const ls = new LeaveStatusPage(page); await ls.open();
    const text = (await tableRows(page)).join(' ');
    const formats = dateFormats(text);
    actual(`Date formats in the list: ${formats.join(', ') || 'none'}.`);
    stillPresent(formats.includes('JS date'), 'VX-10 (ADO 8158)');
    expect(formats).toEqual(['DD/MM/YYYY']);
  });

  test('REG-LV-050 Retest D-30: Leave Calendar does not mark holidays or weekends @regression @leave @prod-safe', async ({ page }) => {
    expected('Both marked');
    us3Only('D-30 is a US3 finding.');
    await signIn(page, 'employee');
    await openMenu(page, 'Leave', 'Leave Calendar', '/app/leave/leavecalendar');
    const holiday = await page.locator('[class*=holiday i], [title*=holiday i]').count();
    const weekend = await page.locator('[class*=weekend i], [class*=off-day i]').count();
    actual(`Holiday marks ${holiday}; weekend marks ${weekend} (current month).`);
    stillPresent(holiday === 0 || weekend === 0, 'D-30, US3-0002 (ADO 9953)');
    expect(holiday).toBeGreaterThan(0);
    expect(weekend).toBeGreaterThan(0);
  });

  test('REG-LV-051 Retest D-55: half days and excluded weekends not shown in Status/Calendar @regression @leave @prod-safe', async ({ page }) => {
    expected('Shown');
    us3Only('D-55 is a US3 finding.');
    await signIn(page, 'employee');
    const ls = new LeaveStatusPage(page); await ls.open();
    const rows = await tableRows(page);
    const half = rows.find((r) => /\b0\.5\b/.test(r));
    test.skip(!half, `Test data: no half-day leave for ${NAME()}.`);
    const d = new Date((half.match(/[A-Z][a-z]{2} [A-Z][a-z]{2} \d{2} \d{4}|\d{2}\/\d{2}\/\d{4}/) || [])[0]);
    const events = await calendarEvents(page, d);
    const shownHalf = events.some((e) => /half|0\.5/i.test(e));
    actual(`Status row: ${half}; calendar shows the half day: ${shownHalf ? 'yes' : 'NO'}.`);
    stillPresent(!shownHalf, 'D-55');
    expect(shownHalf).toBe(true);
  });

  test('REG-LV-052 Retest LV-CAL-04: Cancelled swatch, Rejected/Cancelled drawn, chips work @regression @leave @prod-safe', async ({ page }) => {
    expected('Drawn with legend');
    us3Only('LV-CAL-04 is a US3 finding.');
    await signIn(page, 'employee');
    await openMenu(page, 'Leave', 'Leave Calendar', '/app/leave/leavecalendar');
    // Legend swatch colour of each label
    const swatch = async (l) => page.getByText(l, { exact: true }).first().evaluate((el) => {
      const s = el.parentElement.querySelector('span, div, i'); return s ? getComputedStyle(s).backgroundColor : '';
    }).catch(() => '');
    const cancelled = await swatch('Cancelled');
    // Chips: unticking Cancelled changes what is drawn
    const before = await page.locator('.rbc-event').count();
    await page.getByText('Cancelled', { exact: true }).first().click(); await pause(page, 1000);
    const after = await page.locator('.rbc-event').count();
    await page.getByText('Cancelled', { exact: true }).first().click();
    actual(`Cancelled swatch colour "${cancelled || 'none'}"; events ${before} → ${after} after unticking Cancelled.`);
    stillPresent(!cancelled || /rgba\(0, 0, 0, 0\)|transparent/.test(cancelled), 'LV-CAL-04');
    expect(cancelled).not.toMatch(/^$|rgba\(0, 0, 0, 0\)|transparent/);
  });

  test('REG-LV-053 Retest LV-APP-03: Admin Apply Leave Employee field lacks * @regression @leave @prod-safe', async ({ page }) => {
    expected('* shown');
    us3Only('LV-APP-03 is a US3 finding.');
    await signIn(page, 'admin');
    const apply = new ApplyLeavePage(page); await apply.open();
    const label = page.locator('label').filter({ hasText: /^\s*Employee/i }).first();
    test.skip(!(await label.count()), 'No Employee field on Apply Leave for this admin.');
    const text = (await label.innerText()).trim();
    actual(`Employee label: "${text}".`);
    stillPresent(!text.includes('*'), 'LV-APP-03');
    expect(text).toContain('*');
  });

  test('REG-LV-054 Retest R41-PAGING: Balance Admin View page 2 repeats page 1 while sorted @regression @leave @prod-safe', async ({ page }) => {
    expected('Different rows');
    us3Only('R41-PAGING is a US3 finding.');
    await signIn(page, 'admin');
    await openBalanceAdmin(page);
    await page.locator('thead th, [role=columnheader]').first().click(); await pause(page, 2000);   // sort
    const p1 = await tableRows(page);
    const next = page.getByRole('button', { name: /^(Next|›|>|»|2)$|next page/i }).first();
    test.skip(!(await next.isVisible().catch(() => false)), 'Test data: only one page of balances.');
    await next.click(); await pause(page, 2500);
    const p2 = await tableRows(page);
    const same = p2.filter((r) => p1.includes(r)).length;
    actual(`Page 1: ${p1.length} rows; page 2: ${p2.length} rows; repeated: ${same}.`);
    stillPresent(same > 0, 'R41-PAGING');
    expect(same).toBe(0);
  });

  test('REG-LV-055 Retest OUR-LV-06: Sunday flagged Unapproved with no weekend policy @regression @leave', async ({ page }) => {
    needsYes('REG-LV-055', 'reads the midnight engine\'s results; if no Sunday has closed yet for the QA branch, its zone is moved so a Sunday closes now');
    expected('No Unapproved (config guard)');
    test.setTimeout(60 * 60_000);
    // The Run-as employee is the subject: the case is meant for an employee with no Weekend Holidays set.
    await signIn(page, 'admin');
    const sundayUnapproved = async () => {
      const ls = new LeaveStatusPage(page); await ls.open(); await ls.switchToAdmin.click(); await pause(page, 2000);
      await page.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
      await ls.search.fill(NAME()); await ls.search.press('Enter'); await pause(page, 2500);
      return (await tableRows(page)).filter((r) => /Unapproved/.test(r) && /\bSun\b/.test(r));
    };
    let rows = await sundayUnapproved();
    const now = new Date();
    if (!rows.length && now.getUTCDay() === 0) {
      // It is Sunday somewhere close: let the QA branch's Sunday close now (+T)
      await crossBranchMidnight(page, async () => ((await sundayUnapproved()).length ? true : null), 15);
      rows = await sundayUnapproved();
    }
    actual(`Unapproved records on a Sunday for ${NAME()} (no weekend policy): ${rows.length} ${rows.slice(0, 3).join(' | ')}`);
    stillPresent(rows.length > 0, 'OUR-LV-06');
    expect(rows, 'no Unapproved on Sundays for an employee without a weekend policy').toEqual([]);
  });
});

// Run-wide check, kept last so it compares after every other leave case.
test.describe('Regression › Leave › after the run', () => {
  test('REG-LV-005 Non-QA employees\' balances unchanged by the run @regression @leave @prod-safe', async ({ page }) => {
    expected('Identical figures');
    const before = readState(S).others;
    test.skip(!before || !before.length, 'The "before" snapshot was not taken (admin login missing or Balance Admin View empty).');
    await signIn(page, 'admin');
    await openBalanceAdmin(page);
    const now = await tableRows(page);
    // Names are not written to the report: employees are shown as A / B
    const result = before.map((b, i) => ({ who: 'AB'[i], same: now.includes(b.row) }));
    actual(result.map((r) => `Employee ${r.who}: ${r.same ? 'identical' : 'CHANGED'}`).join('; '));
    for (const r of result) expect(r.same, `Employee ${r.who}`).toBe(true);
  });
});
