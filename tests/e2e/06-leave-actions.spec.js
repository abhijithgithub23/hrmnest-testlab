// ------------------------------------------------------------------
// E2E — Leave › Approve / Reject / Cancel / Loss of Pay / picker / Not a Leave / Request History (E2E-LV-038…057), approved 29-Nov-2026
// (Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md § Part: Leave; manual C04_Leave LEV-P-01-M3 … M9).
// Added, not yet run. Admin = your organisation's Admin (Owner = HR = Admin for now), Employee = the Run-as employee.
// Writes are QA-named leaves for the Run-as employee only. Extra logins / users / QA Auto leave types come
// from .env (E2E_*) and skip as "Test data" until they exist. "needs yes" cases run only when
// RUN_YES lists their ID (or "all").
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, tableHeaders, tableRows, needsYes, startToasts, toastTexts, choose, dialog } = require('../../utils/sanity');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { ApplyLeavePage, LeaveStatusPage } = require('../../pages/LeavePages');
const { addDays, isWeekday, listFormat } = require('../../utils/datePicker');
const { employeeFact, envKey, needEmployee } = require('../../config/environments');
const { readState, saveState } = require('../../utils/runState');
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)

let TYPE = '';   // a leave type the Run-as Employee holds a balance in: the organisation's own (Test Data "Leave type", else found / created) - never a fixed name (2-Dec-2026)
useTenantLeaveTypes(test, 1, ([t]) => { TYPE = t; });
/** The Run-as employee's name; skips the test as a test-data issue when it is missing. */
const NAME = () => needEmployee('NAME');
const S = 'e2e-leave';
const STATUSES = ['Pending', 'Pending from Supervisor', 'Approved', 'Rejected', 'Cancelled', 'Absconding', 'Unapproved', 'Loss of pay'];

// ---------------- shared helpers (same in every 06- file) ----------------

/** A value from .env that names test data; skips as "Test data" while it is missing. */
function testData(key, what) {
  const v = process.env[key];
  test.skip(!v, `Test data: ${what} (set ${key} in .env).`);
  return v;
}

/** Signs in with an extra QA login from .env (<PREFIX>_USER / <PREFIX>_PASSWORD). */
async function signInAs(page, prefix, what) {
  const user = testData(`${prefix}_USER`, `${what} login`);
  const pass = testData(`${prefix}_PASSWORD`, `${what} password`);
  if (page.url().startsWith('http')) {
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {});
    await page.context().clearCookies();
  }
  const login = new LoginPage(page);
  await login.open();
  await login.login(user, pass);
  await new DashboardPage(page).waitUntilLoaded();
}

/** Marks the failure as a known defect when the current (known) behaviour is still seen. */
function stillPresent(isPresent, ids) {
  if (isPresent) failureType('Known defect', `${ids} still present`);
}

/** A free weekday ≥ `from` days ahead not yet used by this run nor listed in Leave Status. */
async function freeDay(page, { from = 14 } = {}) {
  const ls = new LeaveStatusPage(page);
  await ls.open();
  const listed = (await ls.listedStartDates()).join(' ');
  const used = readState(S).used || [];
  let d = addDays(new Date(), from);
  while (!isWeekday(d) || listed.includes(listFormat(d)) || used.includes(listFormat(d))) d = addDays(d, 1);
  saveState(S, { used: [...used, listFormat(d)] });
  return d;
}

/** The signed-in person applies a leave; returns { date, end, message }. */
async function applyLeave(page, { type = TYPE, date = null, end = null, half = null, reason = 'QA Auto e2e' } = {}) {
  const explicitDate = date;
  date = date || await freeDay(page);
  end = end || date;
  const apply = new ApplyLeavePage(page);
  await apply.open();
  await apply.chooseType(type);
  await apply.chooseDates(date, end);
  if (half) await page.getByText(half, { exact: true }).first().click();
  if (reason) await apply.reason.fill(reason);
  const mark = await startToasts(page);
  await apply.submit();
  let message = await toastTexts(page, mark, 30_000, /submitted|error|already|insufficient|balance|cannot|minimum|maximum|exceed/i);
  // a day that already has leave (an approved / rejected leave of an earlier run is not in the Pending list freeDay
  // reads): take the next free day instead of failing later on a row that was never created (E2E-LV-039, 2-Dec-2026)
  for (let tries = 0; explicitDate === null && /already/i.test(message) && tries < 6; tries++) {
    date = await freeDay(page, { from: Math.round((date - new Date()) / 86400000) + 1 }); end = date;
    await apply.open(); await apply.chooseType(type); await apply.chooseDates(date, end);
    if (half) await page.getByText(half, { exact: true }).first().click();
    if (reason) await apply.reason.fill(reason);
    const again = await startToasts(page);
    await apply.submit();
    message = await toastTexts(page, again, 30_000, /submitted|error|already|insufficient|balance|cannot|minimum|maximum|exceed/i);
  }
  if (/submitted/i.test(message)) test.info().annotations.push({ type: 'Created data', description: `${type} ${listFormat(date)}${end !== date ? `–${listFormat(end)}` : ''} for ${NAME()} ("${reason}")` });
  return { date, end, message };
}

/** Leave Status in Admin View, optionally searched for the QA employee and without the Pending chip. */
async function openAdminView(page, { search = NAME(), allStatuses = false } = {}) {
  const ls = new LeaveStatusPage(page);
  await ls.open();
  await ls.switchToAdmin.click();
  await pause(page, 2000);
  if (allStatuses) await removePendingChip(page);
  if (search) { await ls.search.fill(search); await ls.search.press('Enter'); await pause(page, 2500); }
  return ls;
}

/** Opens the filter panel (Admin View). */
async function openFilter(page) {
  // US13 3.7.19: the filter is an unlabelled icon just before "Switch to User / Admin View" (no button name, no aria-label)
  const named = page.getByRole('button', { name: /filter/i }).or(page.locator('[aria-label*=filter i]')).first();
  if (await named.count()) await named.click();
  else await page.getByRole('button', { name: /^Switch to (User|Admin) View$/ }).first()
    .locator('xpath=preceding::*[local-name()="svg" or local-name()="img"][1]').click();
  await pause(page, 1500);
  return dialog(page);
}

/** Removes the preset Pending chip in the filter and applies. */
async function removePendingChip(page) {
  const panel = await openFilter(page);
  await panel.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
  await panel.getByRole('button', { name: /Apply Filters?/i }).last().click().catch(() => {});
  await pause(page, 2500);
}

/** Sets the status chips in the filter (replacing Pending) and applies. */
async function filterStatuses(page, statuses) {
  const panel = await openFilter(page);
  await panel.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
  for (const s of statuses) await choose(panel, /Leave Status/i, s).catch(() => {});
  await panel.getByRole('button', { name: /Apply Filters?/i }).last().click().catch(() => {});
  await pause(page, 2500);
}

/** Admin opens the review dialog of the QA employee's leave on `date`. */
async function openReview(page, date, opts = {}) {
  const ls = await openAdminView(page, opts);
  await ls.row(listFormat(date)).click();
  const dlg = dialog(page);
  await expect(dlg).toBeVisible();
  return dlg;
}

/** Clicks an action in the review dialog, answers its confirmation, returns the toast text. */
async function act(page, dlg, action, { reason } = {}) {
  const mark = await startToasts(page);
  await dlg.getByRole('button', { name: new RegExp(`^\\s*${action}\\s*$`, 'i') }).first().click();
  await pause(page, 1000);
  const confirm = await confirmBox(page, action);
  if (reason) await reasonBox(page, confirm).fill(reason);
  await confirm.getByRole('button', { name: new RegExp(`^\\s*(${action}|Yes|Confirm)\\s*$`, 'i') }).last().click().catch(() => {});
  return toastTexts(page, mark, 30_000, /Success|Approved|Rejected|Cancelled|Loss of Pay|error|fail/i);
}

/** Leave Balance of the signed-in user: { type: { total, applied, balance } }. */
async function readBalances(page) {
  await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
  const h = await tableHeaders(page);
  const col = (re) => h.findIndex((x) => re.test(x));
  const [ti, ai, bi] = [col(/^Total/i), col(/Applied/i), col(/^Leave Balance|^Balance/i)];
  const rows = await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())));
  const map = {};
  for (const c of rows) if (c[0] && !/No data/i.test(c[0])) map[c[0]] = { total: Number(c[ti]), applied: Number(c[ai]), balance: Number(c[bi]) };
  return map;
}

/** Text of the whole main area, whitespace collapsed. */
async function mainText(page) {
  return (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').first().innerText().catch(() => page.locator('body').innerText())).replace(/\s+/g, ' ');
}


// ---------------- helpers for the review dialog ----------------
const { crossBranchMidnight } = require('../../utils/timeTravel');
const { ShiftCalendarPage } = require('../../pages/ShiftPages');
const { AttendanceStatusPage, CheckInPage } = require('../../pages/AttendancePages');
const MONTH_NAMES = require('../../utils/datePicker').MONTHS;
const { pause, waitOrGiveUp } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

/** Admin View with the given statuses (replacing Pending), then searched for `search`. */
async function adminList(page, statuses, search = NAME()) {
  const ls = await openAdminView(page, { search: null });
  if (statuses) await filterStatuses(page, statuses);
  if (search) { await ls.search.fill(search); await ls.search.press('Enter'); await pause(page, 2500); }
  return ls;
}

/** Opens the first row (of NAME, matching `hasText`) under the statuses; returns the dialog or null. */
async function openFirst(page, statuses, hasText = null) {
  await adminList(page, statuses);
  let row = page.locator('tbody tr').filter({ hasText: NAME() });
  if (hasText) row = row.filter({ hasText });
  if (!(await row.count())) return null;
  await row.first().click();
  const dlg = dialog(page);
  await waitOrGiveUp(dlg, 30_000);
  return dlg;
}

/** Action buttons (names) shown in a dialog. */
async function actionButtons(dlg) {
  return (await dlg.getByRole('button').allInnerTexts()).map((t) => t.trim()).filter((t) => /^(Cancel|Reject|Approve|Loss of Pay|Not a Leave|Absconding|Close|View Calendar)$/i.test(t));
}

/** A dialog's text, whitespace collapsed. */
async function textOf(loc) { return (await loc.innerText().catch(() => '')).replace(/\s+/g, ' '); }

/** US13: an engine Unapproved record for NAME — creates one by a branch-midnight move when none exists (always behind needsYes). */
async function ensureUnapproved(page) {
  test.skip(envKey !== 'us13', 'US13 only: engine Unapproved records (attendance policy).');
  test.setTimeout(60 * 60_000);
  await signIn(page, 'admin');
  let dlg = await openFirst(page, ['Unapproved']);
  if (dlg) return dlg;
  await crossBranchMidnight(page, {
    branch: employeeFact('BRANCH'),
    signInAdmin: () => signIn(page, 'admin'),
    check: async () => ((await openFirst(page, ['Unapproved'])) ? true : null),
  });
  dlg = await openFirst(page, ['Unapproved']);
  test.skip(!dlg, `Test data: no Unapproved record for ${NAME()} after the day close.`);
  return dlg;
}

/** Applies a leave for NAME and (optionally) decides it: 'Approve' | 'Reject' | 'Cancel' | 'Loss of Pay'. */
async function leaveWith(page, decision, opts = {}) {
  await signIn(page, 'employee');
  const r = await applyLeave(page, opts);
  if (decision) {
    await signIn(page, 'admin');
    await act(page, await openReview(page, r.date), decision, decision === 'Reject' ? { reason: 'QA Auto reject' } : {});
  }
  return r;
}

/**
 * The confirmation of an action. On US13 3.7.19 it is not a dialog of its own: it sits inside the review window (or the
 * page, for bulk actions), so "the last dialog" was the review window and its close button / first text box were used
 * by mistake (E2E-LV-041, -043). Found by its own title: the deepest block holding the title and a Cancel / Close button.
 */
const CONFIRM_TITLE = { Approve: /Approve Leave Request|Approve Leaves/i, Reject: /Reject Leave Request|Reject Leaves|Enter Reason For Rejection/i,
  Cancel: /Cancel Leave Request|cancel this leave request/i };
async function confirmBox(page, action) {
  const title = CONFIRM_TITLE[action];
  if (title) {
    const box = page.locator('div').filter({ has: page.getByText(title) }).filter({ has: page.getByRole('button', { name: /^\s*(Cancel|Close)\s*$/i }) }).last();
    if (await box.waitFor({ timeout: 10_000 }).then(() => true).catch(() => false)) return box;
  }
  return page.locator('[role=dialog], [role=alertdialog]').last();
}

/** Clicks an action in the review and returns the confirmation (not confirmed). */
async function openConfirm(page, dlg, action) {
  await dlg.getByRole('button', { name: new RegExp(`^\\s*${action}\\s*$`, 'i') }).first().click();
  await pause(page, 1000);
  return confirmBox(page, action);
}

/** The reason box of a rejection (labelled "Enter Reason For Rejection"), else the first text area of the confirmation. */
function reasonBox(page, confirm) {
  return page.getByRole('textbox', { name: /Enter Reason For Rejection/i }).last().or(confirm.locator('textarea').first()).first();
}

/** Leave Calendar (Admin View, All Employees) bars of the month of `date`, with their colours. */
async function calendarBars(page, date) {
  await openMenu(page, 'Leave', 'Leave Calendar', '/app/leave/leaveCalendar');
  await page.getByRole('button', { name: 'Switch to Admin View' }).click().catch(() => {});
  await pause(page, 2500);
  for (let i = 0; i < 24 && !(await mainText(page)).includes(`${MONTH_NAMES[date.getMonth()]} ${date.getFullYear()}`); i++) {
    await page.getByRole('button', { name: /^(Next|›|>)$/ }).first().click().catch(() => {}); await page.waitForTimeout(1500);
  }
  return page.locator('.rbc-event').evaluateAll((els) => els.map((e) => ({ t: e.innerText.trim(), bg: getComputedStyle(e).backgroundColor })));
}

/** Leave Report › Daily Leave Status rows for `date` that name NAME. */
async function dailyStatus(page, date) {
  await openMenu(page, 'Reports', 'Leave Report', '/app/reports/leavereport');
  await page.getByText('Daily Leave Status').first().click();
  await pause(page, 3000);
  const { pickDate } = require('../../utils/datePicker');
  // the pick is no longer swallowed silently: the failure says whether the report date could be set (E2E-LV-038)
  const picked = await pickDate(page, page.getByRole('button', { name: /Pick a date|\d{2}\/\d{2}\/\d{4}/i }).first(), date).then(() => true).catch(() => false);
  await pause(page, 3000);
  const rows = (await tableRows(page)).filter((r) => r.includes(NAME().split(' ')[0]));
  rows.picked = picked;
  return rows;
}

test.describe('E2E › Leave › Review actions', () => {
  test.slow();

  // ======================= LEV-P-01-M3 Approve confirmation =======================

  test('E2E-LV-038 Single approve, end to end @e2e @leave', async ({ page }) => {
    expected('Dialog Approve Leave Request "Are you sure you want to approve this leave request? The employee will be marked as on leave for the specified duration."; toast "Leave Approved Successfully"; row leaves Pending; balance unchanged (no second deduction); calendar bar orange → teal; report Approved');
    const r = await leaveWith(page, null, { reason: 'QA Auto approve e2e' });
    const before = (await readBalances(page))[TYPE];
    await signIn(page, 'admin');
    const barsBefore = (await calendarBars(page, r.date)).filter((b) => b.t.includes(NAME().split(' ')[0]));
    // 1–2. Review › Approve; read the dialog
    const dlg = await openReview(page, r.date);
    const confirm = await openConfirm(page, dlg, 'Approve');
    const ctext = await textOf(confirm);
    // 3. Approve
    const mark = await startToasts(page);
    await confirm.getByRole('button', { name: /^Approve$/ }).last().click();
    const msg = await toastTexts(page, mark, 30_000, /Approved|error/i);
    // 4. List, balance, calendar, report
    await openAdminView(page);
    const stillPending = await new LeaveStatusPage(page).row(listFormat(r.date)).count();
    const barsAfter = (await calendarBars(page, r.date)).filter((b) => b.t.includes(NAME().split(' ')[0]));
    const reportRows = await dailyStatus(page, r.date);
    const report = reportRows.join(' ');
    await signIn(page, 'employee');
    const after = (await readBalances(page))[TYPE];
    actual(`Confirm: ${ctext}; "${msg}"; still in Pending ${stillPending}; balance ${JSON.stringify(before)} → ${JSON.stringify(after)}; bar colours ${barsBefore.map((b) => b.bg).join(',')} → ${barsAfter.map((b) => b.bg).join(',')}; report ${report || 'no row'}.`);
    expect(ctext).toContain('Approve Leave Request');
    expect(ctext).toContain('Are you sure you want to approve this leave request? The employee will be marked as on leave for the specified duration.');
    expect(msg).toMatch(/Leave Approved Successfully/i);
    expect(stillPending).toBe(0);
    expect(after).toEqual(before);
    expect(report, report ? '' : `Reports > Leave Report > Daily Leave Status listed no row for ${listFormat(r.date)} (${reportRows.picked ? 'date picked; the report may not list future-dated leave - confirm' : 'the report date could not be picked'})`).toMatch(/Approved/);
  });

  test('E2E-LV-039 Bulk approve @e2e @leave', async ({ page }) => {
    expected('Dialog "Approve Leaves?" (no employee, dates or type); toast "Success — Leaves Approved Successfully"; both rows leave the Pending list; balances unchanged');
    const a = await leaveWith(page, null, { reason: 'QA Auto bulk approve 1' });
    const b = await leaveWith(page, null, { reason: 'QA Auto bulk approve 2' });
    const before = (await readBalances(page))[TYPE];
    // 1. Tick both
    await signIn(page, 'admin');
    const ls = await openAdminView(page);
    for (const d of [a.date, b.date]) await ls.row(listFormat(d)).locator('[role=checkbox], input[type=checkbox]').first().click();
    // 2–3. Approve; read the dialog
    await page.getByRole('button', { name: /^Approve$/ }).first().click(); await pause(page, 1000);
    const confirm = await confirmBox(page, 'Approve');
    const ctext = await textOf(confirm);
    // 4. Confirm
    const mark = await startToasts(page);
    await confirm.getByRole('button', { name: /^Approve$/ }).last().click();
    const msg = await toastTexts(page, mark, 60_000, /Approved|error/i);
    await openAdminView(page);
    const left = (await ls.row(listFormat(a.date)).count()) + (await ls.row(listFormat(b.date)).count());
    await signIn(page, 'employee');
    const after = (await readBalances(page))[TYPE];
    actual(`Confirm: ${ctext}; "${msg}"; rows still Pending ${left}; balance ${JSON.stringify(before)} → ${JSON.stringify(after)}.`);
    expect(ctext).toMatch(/Approve Leaves\?/);
    expect(ctext).not.toContain(NAME());
    expect(msg).toMatch(/Leaves Approved Successfully/i);
    expect(left).toBe(0);
    expect(after).toEqual(before);
  });

  test('E2E-LV-040 Approve with an uncovered affected shift @e2e @leave', async ({ page }) => {
    expected('Extra line "1 affected shift(s) are still not covered. Proceeding may leave those shifts unattended."; approval proceeds');
    test.skip(envKey !== 'us13', 'US13 only: Affected Shifts.');
    const day = testData('E2E_LV_ROSTER_DATE', `a future date (YYYY-MM-DD) on which ${NAME()} is rostered`);
    const D = new Date(`${day}T00:00:00`);
    await leaveWith(page, null, { date: D, reason: 'QA Auto uncovered approve' });
    await signIn(page, 'admin');
    const confirm = await openConfirm(page, await openReview(page, D), 'Approve');
    const ctext = await textOf(confirm);
    const mark = await startToasts(page);
    await confirm.getByRole('button', { name: /^Approve$/ }).last().click();
    const msg = await toastTexts(page, mark, 30_000, /Approved|error/i);
    actual(`Confirm: ${ctext}; "${msg}".`);
    expect(ctext).toContain('1 affected shift(s) are still not covered. Proceeding may leave those shifts unattended.');
    expect(msg).toMatch(/Approved Successfully/i);
  });

  test('E2E-LV-041 Dismiss the approve confirmation @e2e @leave @negative @prod-safe', async ({ page }) => {
    expected('Dialog closes; record still Pending; no toast');
    await signIn(page, 'admin');
    const dlg = await openFirst(page, null);
    test.skip(!dlg, `Test data: no Pending leave for ${NAME()}.`);
    const rowDate = ((await textOf(dlg)).match(/\d{2}\/\d{2}\/\d{4}/) || [''])[0];
    const confirm = await openConfirm(page, dlg, 'Approve');
    // 2. Dismiss (close / outside click)
    const mark = await startToasts(page);
    const close = confirm.getByRole('button', { name: /^(Close|Cancel|No)$|close/i }).first();
    if (await close.count()) await close.click(); else await page.mouse.click(5, 5);
    await pause(page, 1500);
    const toasts = await toastTexts(page, mark, 3000);
    const confirmOpen = await page.getByText(/Are you sure you want to approve/).isVisible().catch(() => false);
    await page.keyboard.press('Escape').catch(() => {});
    await openAdminView(page);
    const stillPending = (await tableRows(page)).filter((r) => r.includes(NAME())).length;
    actual(`Dismissed ${rowDate}; confirmation open ${confirmOpen}; toasts "${toasts}"; ${NAME()} Pending rows ${stillPending}.`);
    expect(confirmOpen).toBe(false);
    expect(toasts).not.toMatch(/Approved/i);
    expect(stillPending).toBeGreaterThan(0);
  });

  // ======================= LEV-P-01-M4 Reject Leave Request =======================

  test('E2E-LV-042 Single reject with mandatory reason @e2e @leave', async ({ page }) => {
    expected('Reject Leave Request "You are about to reject this leave request. Please provide a reason." with Enter Reason For Rejection*; empty → "This field is required", nothing sent; Cancel closes; with reason "Leave Rejected Successfully", Rejected, Reason for Rejection read-only; Leaves Applied −1; bar hidden under default labels');
    const r = await leaveWith(page, null, { reason: 'QA Auto reject e2e' });
    const before = (await readBalances(page))[TYPE];
    await signIn(page, 'admin');
    // 1–2. Review › Reject; read
    let dlg = await openReview(page, r.date);
    let confirm = await openConfirm(page, dlg, 'Reject');
    const ctext = await textOf(confirm);
    // 3. Reject with the reason empty
    let mark = await startToasts(page);
    await confirm.getByRole('button', { name: /^Reject$/ }).last().click(); await pause(page, 1500);
    const emptyMsg = await textOf(confirm);
    const emptyToast = await toastTexts(page, mark, 3000);
    // 4. Cancel
    await confirm.getByRole('button', { name: /^Cancel$/ }).last().click(); await pause(page, 1000);
    const closed = !(await page.getByText('You are about to reject this leave request').isVisible().catch(() => false));
    // 5. Reject with a reason
    await page.keyboard.press('Escape').catch(() => {});
    dlg = await openReview(page, r.date);
    confirm = await openConfirm(page, dlg, 'Reject');
    await reasonBox(page, confirm).fill('QA Auto reject');
    mark = await startToasts(page);
    await confirm.getByRole('button', { name: /^Reject$/ }).last().click();
    const msg = await toastTexts(page, mark, 30_000, /Rejected|error/i);
    // 6. Re-open under Rejected
    const rej = await openFirst(page, ['Rejected'], listFormat(r.date));
    const rtext = rej ? await textOf(rej) : '';
    const editable = rej ? await rej.locator('textarea:not([readonly]):not([disabled])').count() : -1;
    // 7. Balance and calendar
    await signIn(page, 'employee');
    const after = (await readBalances(page))[TYPE];
    actual(`Confirm: ${ctext}; empty → "${emptyMsg.match(/This field is required/)?.[0] || 'no message'}" toast "${emptyToast}"; Cancel closed ${closed}; "${msg}"; rejected view ${rtext.slice(0, 200)}; editable reason ${editable}; balance ${JSON.stringify(before)} → ${JSON.stringify(after)}.`);
    expect(ctext).toContain('Reject Leave Request');
    expect(ctext).toContain('You are about to reject this leave request. Please provide a reason.');
    expect(ctext).toMatch(/Enter Reason For Rejection/);
    expect(emptyMsg).toContain('This field is required');
    expect(emptyToast).not.toMatch(/Rejected Successfully/i);
    expect(closed).toBe(true);
    expect(msg).toMatch(/Leave Rejected Successfully/i);
    expect(rtext).toMatch(/Reason for Rejection.*QA Auto reject/);
    expect(editable).toBe(0);
    expect(after.applied).toBe(before.applied - 1);
  });

  test('E2E-LV-043 Bulk reject @e2e @leave', async ({ page }) => {
    expected('"Leaves Rejected Successfully"; rows leave the Pending list; both days returned');
    const a = await leaveWith(page, null, { reason: 'QA Auto bulk reject 1' });
    const b = await leaveWith(page, null, { reason: 'QA Auto bulk reject 2' });
    const before = (await readBalances(page))[TYPE];
    await signIn(page, 'admin');
    const ls = await openAdminView(page);
    for (const d of [a.date, b.date]) await ls.row(listFormat(d)).locator('[role=checkbox], input[type=checkbox]').first().click();
    await page.getByRole('button', { name: /^Reject$/ }).first().click(); await pause(page, 1000);
    const confirm = await confirmBox(page, 'Reject');
    await reasonBox(page, confirm).fill('QA Auto bulk reject');
    const mark = await startToasts(page);
    await confirm.getByRole('button', { name: /^Reject$/ }).last().click();
    const msg = await toastTexts(page, mark, 60_000, /Rejected|error/i);
    await openAdminView(page);
    const left = (await ls.row(listFormat(a.date)).count()) + (await ls.row(listFormat(b.date)).count());
    await signIn(page, 'employee');
    const after = (await readBalances(page))[TYPE];
    actual(`"${msg}"; rows still Pending ${left}; balance ${JSON.stringify(before)} → ${JSON.stringify(after)}.`);
    expect(msg).toMatch(/Leaves Rejected Successfully/i);
    expect(left).toBe(0);
    expect(after.balance).toBe(before.balance + 2);
  });

  // ======================= LEV-P-01-M5 Cancel Leave Request =======================

  test('E2E-LV-044 Cancel a pending leave @e2e @leave', async ({ page }) => {
    expected('Cancel Leave Request "Are you sure you want to cancel this leave request? This action cannot be undone."; Close leaves it unchanged; Cancel → "Leave Cancelled Successfully", Cancelled (read-only), days returned');
    const r = await leaveWith(page, null, { reason: 'QA Auto cancel pending' });
    const before = (await readBalances(page))[TYPE];
    await signIn(page, 'admin');
    // 1–3. Cancel › read › Close
    let confirm = await openConfirm(page, await openReview(page, r.date), 'Cancel');
    const ctext = await textOf(confirm);
    await confirm.getByRole('button', { name: /^Close$/ }).last().click(); await pause(page, 1000);
    await page.keyboard.press('Escape').catch(() => {});
    await openAdminView(page);
    const unchanged = await new LeaveStatusPage(page).row(listFormat(r.date)).count();
    // 4. Cancel › Cancel
    confirm = await openConfirm(page, await openReview(page, r.date), 'Cancel');
    const mark = await startToasts(page);
    await confirm.getByRole('button', { name: /^Cancel$/ }).last().click();
    const msg = await toastTexts(page, mark, 30_000, /Cancelled|error/i);
    // 5. Re-open; balance
    const c = await openFirst(page, ['Cancelled'], listFormat(r.date));
    const cbuttons = c ? (await actionButtons(c)).filter((x) => /^(Cancel|Reject|Approve|Loss of Pay)$/.test(x)) : ['not found'];
    await signIn(page, 'employee');
    const after = (await readBalances(page))[TYPE];
    actual(`Confirm: ${ctext}; after Close still Pending ${unchanged}; "${msg}"; cancelled record actions ${cbuttons.join(', ') || 'none'}; balance ${JSON.stringify(before)} → ${JSON.stringify(after)}.`);
    expect(ctext).toContain('Cancel Leave Request');
    expect(ctext).toContain('Are you sure you want to cancel this leave request? This action cannot be undone.');
    expect(unchanged).toBe(1);
    expect(msg).toMatch(/Leave Cancelled Successfully/i);
    expect(cbuttons).toEqual([]);
    expect(after.balance).toBe(before.balance + 1);
  });

  test('E2E-LV-045 Bulk cancel @e2e @leave', async ({ page }) => {
    expected('"Leave Cancelled Successfully"; rows drop out (brief re-render as Approved seen on 3.9.4); days returned');
    const a = await leaveWith(page, null, { reason: 'QA Auto bulk cancel 1' });
    const b = await leaveWith(page, null, { reason: 'QA Auto bulk cancel 2' });
    const before = (await readBalances(page))[TYPE];
    await signIn(page, 'admin');
    const ls = await openAdminView(page);
    for (const d of [a.date, b.date]) await ls.row(listFormat(d)).locator('[role=checkbox], input[type=checkbox]').first().click();
    await page.getByRole('button', { name: /^Cancel$/ }).first().click(); await pause(page, 1000);
    const confirm = page.locator('[role=dialog], [role=alertdialog]').last();
    const mark = await startToasts(page);
    await confirm.getByRole('button', { name: /^(Cancel|Yes|Confirm)$/ }).last().click();
    const msg = await toastTexts(page, mark, 60_000, /Cancelled|error/i);
    const glimpse = (await tableRows(page)).filter((r) => r.includes(listFormat(a.date)) || r.includes(listFormat(b.date))).join(' / ');
    await openAdminView(page);
    const left = (await ls.row(listFormat(a.date)).count()) + (await ls.row(listFormat(b.date)).count());
    await signIn(page, 'employee');
    const after = (await readBalances(page))[TYPE];
    actual(`"${msg}"; right after: ${glimpse || 'rows gone'}; rows still Pending ${left}; balance ${JSON.stringify(before)} → ${JSON.stringify(after)}.`);
    expect(msg).toMatch(/Cancelled Successfully/i);
    expect(left).toBe(0);
    expect(after.balance).toBe(before.balance + 2);
  });

  test('E2E-LV-046 Cancel an approved future leave restores the balance @e2e @leave', async ({ page }) => {
    expected('Cancel is the only action; Cancelled; balance back to the opening value; approvers notified "<employee> has cancelled a leave" where shown');
    await signIn(page, 'employee');
    const open = (await readBalances(page))[TYPE];
    // 1. Apply 2 days
    let d = await freeDay(page); let e = addDays(d, 1); while (!isWeekday(e)) e = addDays(e, 1);
    const r = await applyLeave(page, { date: d, end: e, reason: 'QA Auto cancel approved' });
    const applied = (await readBalances(page))[TYPE];
    // 2. Approve
    await signIn(page, 'admin');
    await act(page, await openReview(page, r.date), 'Approve');
    // 3. Filter Approved › open › Cancel
    const dlg = await openFirst(page, ['Approved'], listFormat(r.date));
    const acts = (await actionButtons(dlg)).filter((x) => /^(Cancel|Reject|Approve|Loss of Pay)$/.test(x));
    const msg = await act(page, dlg, 'Cancel');
    // 4. Balance and bell
    await page.locator('header button').filter({ has: page.locator('svg') }).last().click().catch(() => {});
    const bell = await textOf(page.locator('[role=dialog], [data-radix-popper-content-wrapper]').last());
    await signIn(page, 'employee');
    const after = (await readBalances(page))[TYPE];
    actual(`Opening ${JSON.stringify(open)}; after applying ${JSON.stringify(applied)}; actions ${acts.join(', ')}; "${msg}"; after cancel ${JSON.stringify(after)}; bell ${bell.slice(0, 200)}.`);
    expect(applied.applied).toBe(open.applied + 2);
    expect(acts).toEqual(['Cancel']);
    expect(msg).toMatch(/Cancelled Successfully/i);
    expect(after).toEqual(open);
  });

  // ======================= LEV-P-01-M6 Mark Leave as Loss of Pay =======================

  test('E2E-LV-047 Loss of Pay on a pending leave, end to end @e2e @leave', async ({ page }) => {
    expected('Mark Leave as Loss of Pay "Are you sure you want to mark this leave request as Loss of Pay? The employee will not be paid for this leave."; Cancel changes nothing; confirm → "Leave Marked as Loss of Pay Successfully"; row type + LOP tag, Approved; Applied keeps the day; calendar green Approved bar; report Approved without LOP marker');
    const r = await leaveWith(page, null, { reason: 'QA Auto LOP e2e' });
    const before = (await readBalances(page))[TYPE];
    await signIn(page, 'admin');
    // 1–3. Loss of Pay › read › Cancel
    let confirm = await openConfirm(page, await openReview(page, r.date), 'Loss of Pay');
    const ctext = await textOf(confirm);
    await confirm.getByRole('button', { name: /^Cancel$/ }).last().click(); await pause(page, 1000);
    await page.keyboard.press('Escape').catch(() => {});
    // 4. Loss of Pay › Loss of Pay
    confirm = await openConfirm(page, await openReview(page, r.date), 'Loss of Pay');
    const mark = await startToasts(page);
    await confirm.getByRole('button', { name: /^Loss of Pay$/i }).last().click();
    const msg = await toastTexts(page, mark, 30_000, /Loss of Pay|error/i);
    // 5. List, balance, calendar, report
    await adminList(page, ['Loss of pay']);
    const row = (await new LeaveStatusPage(page).row(listFormat(r.date)).innerText().catch(() => '')).replace(/\s+/g, ' ');
    const bars = (await calendarBars(page, r.date)).filter((b) => b.t.includes(NAME().split(' ')[0]));
    const reportRows = await dailyStatus(page, r.date);
    const report = reportRows.join(' ');
    await signIn(page, 'employee');
    const after = (await readBalances(page))[TYPE];
    saveState(S, { lopDate: r.date.toISOString() });
    actual(`Confirm: ${ctext}; "${msg}"; row ${row}; balance ${JSON.stringify(before)} → ${JSON.stringify(after)}; bars ${bars.map((b) => b.bg).join(',')}; report ${report || 'no row'}.`);
    expect(ctext).toContain('Mark Leave as Loss of Pay');
    expect(ctext).toContain('Are you sure you want to mark this leave request as Loss of Pay? The employee will not be paid for this leave.');
    expect(msg).toMatch(/Leave Marked as Loss of Pay Successfully/i);
    expect(row).toMatch(/LOP/);
    expect(row).toMatch(/Approved/);
    expect(after).toEqual(before);
    expect(report).toMatch(/Approved/);
    expect(report).not.toMatch(/LOP/);
  });

  test('E2E-LV-048 Cancelling a future LOP leave is its only reversal @e2e @leave', async ({ page }) => {
    expected('Only Cancel offered (no "undo LOP"); Cancelled; balance restored');
    // Precondition: the LOP leave from E2E-LV-047 (made here when this run has none)
    let date = readState(S).lopDate ? new Date(readState(S).lopDate) : null;
    if (!date) {
      const r = await leaveWith(page, 'Loss of Pay', { reason: 'QA Auto LOP reversal' });
      date = r.date;
    }
    await signIn(page, 'employee');
    const before = (await readBalances(page))[TYPE];
    // 1–2. Filter Loss of pay › open › buttons
    await signIn(page, 'admin');
    const dlg = await openFirst(page, ['Loss of pay'], listFormat(date));
    test.skip(!dlg, `Test data: no future LOP leave for ${NAME()}.`);
    const acts = (await actionButtons(dlg)).filter((x) => /^(Cancel|Reject|Approve|Loss of Pay)$/.test(x));
    const undo = await dlg.getByText(/undo/i).count();
    // 3. Cancel › confirm
    const msg = await act(page, dlg, 'Cancel');
    // 4. Balance
    await signIn(page, 'employee');
    const after = (await readBalances(page))[TYPE];
    saveState(S, { lopDate: null });
    actual(`Actions ${acts.join(', ')}; undo control ${undo}; "${msg}"; balance ${JSON.stringify(before)} → ${JSON.stringify(after)}.`);
    expect(acts).toEqual(['Cancel']);
    expect(undo).toBe(0);
    expect(msg).toMatch(/Cancelled Successfully/i);
    expect(after.applied).toBe(before.applied - 1);
  });

  test('E2E-LV-049 LOP with an uncovered affected shift @e2e @leave', async ({ page }) => {
    expected('Extra line "1 affected shift(s) are still not covered. Proceeding may leave those shifts unattended."');
    test.skip(envKey !== 'us13', 'US13 only: Affected Shifts.');
    const day = testData('E2E_LV_ROSTER_DATE', `a future date (YYYY-MM-DD) on which ${NAME()} is rostered`);
    const D = new Date(`${day}T00:00:00`);
    await leaveWith(page, null, { date: D, reason: 'QA Auto uncovered LOP' });
    await signIn(page, 'admin');
    // 1–2. Review › Loss of Pay; read (not confirmed)
    const confirm = await openConfirm(page, await openReview(page, D), 'Loss of Pay');
    const ctext = await textOf(confirm);
    await confirm.getByRole('button', { name: /^Cancel$/ }).last().click().catch(() => {});
    await page.keyboard.press('Escape').catch(() => {});
    await act(page, await openReview(page, D), 'Cancel');        // clean-up: the QA leave is cancelled
    actual(`Confirm: ${ctext}.`);
    expect(ctext).toContain('1 affected shift(s) are still not covered. Proceeding may leave those shifts unattended.');
  });

  // ======================= LEV-P-01-M7 Leave-type picker (Unapproved records) =======================

  test('E2E-LV-050 Approve an Unapproved record charging a chosen type @e2e @leave', async ({ page }) => {
    needsYes('E2E-LV-050', `branch time-zone move (midnight) of ${employeeFact('BRANCH') || 'the QA branch'} to create an Unapproved record`);
    expected('Popup Leave Status listing the employee\'s policies with balances, Close and Approve; "Success - Leave Approved!"; record resolved as Approved; Casual balance −1 (DEP-276)');
    const dlg = await ensureUnapproved(page);
    const date = ((await textOf(dlg)).match(/\d{2}\/\d{2}\/\d{4}/) || [''])[0];
    await signIn(page, 'employee');
    const before = (await readBalances(page))[TYPE];
    await signIn(page, 'admin');
    const d2 = await openFirst(page, ['Unapproved'], null);
    // 1–2. Approve › read the popup
    const popup = await openConfirm(page, d2, 'Approve');
    const ptext = await textOf(popup);
    // 3–4. Tick Casual Leave › Approve
    await popup.getByText(TYPE).first().click();
    const mark = await startToasts(page);
    await popup.getByRole('button', { name: /^Approve$/ }).last().click();
    const msg = await toastTexts(page, mark, 30_000, /Approved|error/i);
    // 5. Leave Status and Leave Balance
    await signIn(page, 'employee');
    const after = (await readBalances(page))[TYPE];
    actual(`Record ${date}; popup: ${ptext.slice(0, 300)}; "${msg}"; ${TYPE} ${JSON.stringify(before)} → ${JSON.stringify(after)}.`);
    expect(ptext).toMatch(/Leave Status/);
    expect(ptext).toContain(TYPE);
    expect(ptext).toMatch(/Close/);
    expect(msg).toMatch(/Success - Leave Approved!/i);
    expect(after.balance).toBe(before.balance - 1);
  });

  test('E2E-LV-051 Loss of Pay on an Unapproved record @e2e @leave', async ({ page }) => {
    needsYes('E2E-LV-051', `branch time-zone move (midnight) of ${employeeFact('BRANCH') || 'the QA branch'}`);
    expected('Button named "Loss Of Pay"; toast "Success - Leave Approved!" (approval wording accepted, OI-360); chosen type charged; record shows LOP');
    const dlg = await ensureUnapproved(page);
    const date = ((await textOf(dlg)).match(/\d{2}\/\d{2}\/\d{4}/) || [''])[0];
    // 1–2. Loss of Pay › tick a type › Loss Of Pay
    const popup = await openConfirm(page, dlg, 'Loss of Pay');
    const btn = (await popup.getByRole('button').allInnerTexts()).map((t) => t.trim());
    await popup.getByText(TYPE).first().click();
    const mark = await startToasts(page);
    await popup.getByRole('button', { name: /^Loss Of Pay$/ }).last().click();
    const msg = await toastTexts(page, mark, 30_000, /Approved|Loss|error/i);
    await adminList(page, ['Loss of pay']);
    const rows = (await tableRows(page)).filter((r) => r.includes(NAME())).join(' / ');
    actual(`Record ${date}; popup buttons ${btn.join(', ')}; "${msg}"; LOP rows ${rows.slice(0, 300)}.`);
    expect(btn).toContain('Loss Of Pay');
    expect(msg).toMatch(/Leave Approved!/i);
    expect(rows).toMatch(/LOP/);
  });

  test('E2E-LV-052 Absconding on an Unapproved record @e2e @leave', async ({ page }) => {
    needsYes('E2E-LV-052', `branch time-zone move (midnight) of ${employeeFact('BRANCH') || 'the QA branch'}`);
    expected('"Leave Approved!" (accepted for now); selected paid type −1 for a 1-day record; listed under Absconding');
    await ensureUnapproved(page);
    await signIn(page, 'employee');
    const before = (await readBalances(page))[TYPE];
    await signIn(page, 'admin');
    const dlg = await openFirst(page, ['Unapproved']);
    // 1–2. Absconding › tick a paid type › Absconding
    const popup = await openConfirm(page, dlg, 'Absconding');
    await popup.getByText(TYPE).first().click();
    const mark = await startToasts(page);
    await popup.getByRole('button', { name: /^Absconding$/ }).last().click();
    const msg = await toastTexts(page, mark, 30_000, /Approved|error/i);
    // 3. Balance; filter Absconding
    await adminList(page, ['Absconding']);
    const listed = (await tableRows(page)).filter((r) => r.includes(NAME())).length;
    await signIn(page, 'employee');
    const after = (await readBalances(page))[TYPE];
    actual(`"${msg}"; ${TYPE} ${JSON.stringify(before)} → ${JSON.stringify(after)}; Absconding rows ${listed}.`);
    expect(msg).toMatch(/Leave Approved!/i);
    expect(after.balance).toBe(before.balance - 1);
    expect(listed).toBeGreaterThan(0);
  });

  test('E2E-LV-053 Picker Close and no type chosen @e2e @leave @negative', async ({ page }) => {
    needsYes('E2E-LV-053', `branch time-zone move (midnight) of ${employeeFact('BRANCH') || 'the QA branch'}`);
    expected('Close returns to the review unchanged; without a type nothing is saved (exact validation OI-359 — record)');
    const dlg = await ensureUnapproved(page);
    // 1–2. Approve › Close
    let popup = await openConfirm(page, dlg, 'Approve');
    await popup.getByRole('button', { name: /^Close$/ }).last().click(); await pause(page, 1000);
    const backInReview = await page.getByText('Review Leave Request').isVisible().catch(() => false);
    // 3. Approve without ticking a type
    popup = await openConfirm(page, dialog(page), 'Approve');
    const mark = await startToasts(page);
    await popup.getByRole('button', { name: /^Approve$/ }).last().click(); await pause(page, 2000);
    const msg = await toastTexts(page, mark, 5000);
    const ptext = await textOf(popup);
    await page.keyboard.press('Escape').catch(() => {});
    const still = await openFirst(page, ['Unapproved']);
    actual(`Back in review after Close ${backInReview}; no-type Approve: toast "${msg}", popup ${ptext.slice(0, 200)}; record still Unapproved ${!!still}.`);
    expect(backInReview).toBe(true);
    expect(msg).not.toMatch(/Leave Approved!/i);
    expect(!!still).toBe(true);
  });

  // ======================= LEV-P-01-M8 Not a Leave =======================

  test('E2E-LV-054 Not a Leave: record the day as worked @e2e @leave', async ({ page }) => {
    needsYes('E2E-LV-054', `branch time-zone move (midnight) of ${employeeFact('BRANCH') || 'the QA branch'}`);
    expected('Header employee · ID · date; pickers "Pick a Time", 12-hour, no typing, shown 24-hour (08:00); Total Hours "---" then "10h 0m"; "Attendance Saved Successfully"; Unapproved record removed; worked record in Attendance Status (DEP-272)');
    const dlg = await ensureUnapproved(page);
    const date = ((await textOf(dlg)).match(/\d{2}\/\d{2}\/\d{4}/) || [''])[0];
    // 1–2. Not a Leave › header
    const form = await openConfirm(page, dlg, 'Not a Leave');
    const header = await textOf(form);
    const placeholders = await form.getByText('Pick a Time').count();
    const totalBefore = (header.match(/Total Hours\s*(\S+)/) || [])[1];
    // 3. Check-in 08:00 am, check-out 06:00 pm
    const { ShiftListPage } = require('../../pages/ShiftPages');
    const picker = new ShiftListPage(page);
    await picker.pickTime(0, '08:00'); await picker.pickTime(1, '18:00');
    // 4. Total Hours
    const total = ((await textOf(form)).match(/Total Hours\s*(\d+h \d+m)/) || [])[1];
    // 5. Save Attendance
    const mark = await startToasts(page);
    await form.getByRole('button', { name: /Save Attendance/i }).click();
    const msg = await toastTexts(page, mark, 30_000, /Saved|error/i);
    // 6. Leave Status (Unapproved) and Attendance Status
    const left = await openFirst(page, ['Unapproved'], null);
    const [dd, mm, yyyy] = date.split('/');
    const att = new AttendanceStatusPage(page); await att.open();
    const rows = date ? (await att.filter(new Date(`${yyyy}-${mm}-${dd}T00:00:00`), NAME())).join(' ') : '';
    actual(`Header ${header.slice(0, 200)}; "Pick a Time" ×${placeholders}; Total before ${totalBefore}, after ${total}; "${msg}"; Unapproved left ${!!left}; attendance ${rows.slice(0, 200)}.`);
    expect(header).toContain(NAME());
    expect(placeholders).toBe(2);
    expect(total).toBe('10h 0m');
    expect(msg).toMatch(/Attendance Saved Successfully/i);
    expect(rows).toMatch(/08:00/);
  });

  test('E2E-LV-055 Not a Leave validations and Cancel @e2e @leave @negative', async ({ page }) => {
    needsYes('E2E-LV-055', `branch time-zone move (midnight) of ${employeeFact('BRANCH') || 'the QA branch'}`);
    expected('Empty → both fields red, not saved; check-out ≤ check-in → both red, Total Hours "--", not saved (no overnight); 00:01–23:59 → "23h 58m"; Cancel returns to the review unchanged');
    const { redFields } = require('../../utils/sanity');
    const { ShiftListPage } = require('../../pages/ShiftPages');
    const dlg = await ensureUnapproved(page);
    const form = await openConfirm(page, dlg, 'Not a Leave');
    const picker = new ShiftListPage(page);
    // 1. Empty save
    let mark = await startToasts(page);
    await form.getByRole('button', { name: /Save Attendance/i }).click(); await pause(page, 1500);
    const redEmpty = await redFields(form); const t1 = await toastTexts(page, mark, 3000);
    // 2. 18:00 → 08:00
    await picker.pickTime(0, '18:00'); await picker.pickTime(1, '08:00');
    const totalBack = ((await textOf(form)).match(/Total Hours\s*(\S+)/) || [])[1];
    mark = await startToasts(page);
    await form.getByRole('button', { name: /Save Attendance/i }).click(); await pause(page, 1500);
    const redBack = await redFields(form); const t2 = await toastTexts(page, mark, 3000);
    // 3. Equal times
    await picker.pickTime(0, '09:00'); await picker.pickTime(1, '09:00');
    await form.getByRole('button', { name: /Save Attendance/i }).click(); await pause(page, 1500);
    const redEqual = await redFields(form);
    // 4. 00:01 → 23:59
    await picker.pickTime(0, '00:01'); await picker.pickTime(1, '23:59');
    const total = ((await textOf(form)).match(/Total Hours\s*(\d+h \d+m)/) || [])[1];
    // 5. Cancel
    await form.getByRole('button', { name: /^Cancel$/ }).last().click(); await pause(page, 1000);
    const review = await page.getByText('Review Leave Request').isVisible().catch(() => false);
    actual(`Empty: red ${redEmpty}, toast "${t1}"; 18:00→08:00: Total ${totalBack}, red ${redBack}, toast "${t2}"; equal: red ${redEqual}; 00:01→23:59: ${total}; back in review ${review}.`);
    expect(redEmpty).toBeGreaterThanOrEqual(2);
    expect(t1).not.toMatch(/Saved/i);
    expect(totalBack).toBe('--');
    expect(redBack).toBeGreaterThanOrEqual(2);
    expect(t2).not.toMatch(/Saved/i);
    expect(redEqual).toBeGreaterThanOrEqual(2);
    expect(total).toBe('23h 58m');
    expect(review).toBe(true);
  });

  // ======================= LEV-P-01-M9 Request History =======================

  test('E2E-LV-056 Request History and Send Request Again @e2e @leave', async ({ page }) => {
    expected('Title Request History; entry colleague · Pending; Send Request Again → "Coverage request sent successfully"; colleague receives Shift Coverage Request');
    test.skip(envKey !== 'us13', 'US13 only: Affected Shifts / cover requests.');
    const colleague = testData('E2E_SECOND_EMPLOYEE_NAME', 'the QA Auto colleague who got the cover request (E2E-LV-035)');
    await signIn(page, 'admin');
    await adminList(page, null);
    const rows = page.locator('tbody tr').filter({ hasText: NAME() });
    let dlg = null;
    for (let i = 0; i < await rows.count(); i++) {
      await rows.nth(i).click(); const d = dialog(page); await d.waitFor().catch(() => {});
      if (/Request Sent/.test(await textOf(d))) { dlg = d; break; }
      await page.keyboard.press('Escape').catch(() => {}); await d.locator('button').filter({ has: page.locator('svg') }).first().click().catch(() => {});
    }
    test.skip(!dlg, 'Test data: no pending leave with a cover request sent (E2E-LV-035).');
    // 1–2. View › pop-over
    await dlg.getByText(/^View$/).first().click();
    const pop = await textOf(page.getByText('Request History').first().locator('xpath=ancestor::div[2]'));
    // 3. Send Request Again
    const mark = await startToasts(page);
    await page.getByRole('button', { name: /Send Request Again/i }).first().click();
    const msg = await toastTexts(page, mark, 30_000, /Coverage|error/i);
    // 4. Colleague's bell
    let bell = 'not checked (E2E_SECOND_EMPLOYEE_USER not set)';
    if (process.env.E2E_SECOND_EMPLOYEE_USER) {
      await signInAs(page, 'E2E_SECOND_EMPLOYEE', 'second QA employee');
      await page.locator('header button').filter({ has: page.locator('svg') }).last().click().catch(() => {});
      bell = await textOf(page.locator('[role=dialog], [data-radix-popper-content-wrapper]').last());
    }
    actual(`Pop-over: ${pop.slice(0, 200)}; "${msg}"; colleague bell: ${bell.slice(0, 200)}.`);
    expect(pop).toMatch(/Request History/);
    expect(pop).toMatch(new RegExp(`${colleague}.*Pending`));
    expect(msg).toMatch(/Coverage request sent successfully/i);
    if (process.env.E2E_SECOND_EMPLOYEE_USER) expect(bell).toMatch(/Shift Coverage Request/);
  });

  test('E2E-LV-057 Colleague accepts / rejects the cover request @e2e @leave', async ({ page }) => {
    expected('Notification "You have received a request to cover <shift> on <Month day>. Review and respond." (Shift Coverage Request, opens Shift History); "Accept Request? Are you sure you want to accept this shift coverage request?" → "Shift request accepted successfully"; requester told "<name> has accepted your request to cover …" (or rejected); review shows Request Accepted by <name>; allocation moves while the leave is Pending');
    test.skip(envKey !== 'us13', 'US13 only: cover requests.');
    const colleague = testData('E2E_SECOND_EMPLOYEE_NAME', 'the QA Auto colleague with a pending cover request');
    testData('E2E_SECOND_EMPLOYEE_USER', 'second QA employee login');
    const respond = async (choice) => {
      // 1. Colleague opens the bell notification
      await signInAs(page, 'E2E_SECOND_EMPLOYEE', 'second QA employee');
      await page.locator('header button').filter({ has: page.locator('svg') }).last().click().catch(() => {});
      const note = page.getByText(/You have received a request to cover/).first();
      const noteText = await textOf(note);
      if (!noteText) return null;
      await note.click(); await pause(page, 3000);
      // 2. Shift History › Status › Accept / Reject › confirm
      const row = page.locator('tbody tr').filter({ hasText: /Pending/ }).first();
      await row.getByRole('combobox').first().click();
      await page.locator('[role=option], [cmdk-item]').filter({ hasText: new RegExp(`^${choice}$`) }).first().click();
      const confirm = page.locator('[role=dialog], [role=alertdialog]').last();
      const ctext = await textOf(confirm);
      const mark = await startToasts(page);
      await confirm.getByRole('button', { name: /^(Accept|Reject|Yes|Confirm)$/ }).last().click();
      const msg = await toastTexts(page, mark, 30_000, /request|error/i);
      return { noteText, url: page.url(), ctext, msg };
    };
    const acc = await respond('Accept');
    test.skip(!acc, `Test data: ${colleague} has no pending cover request notification (E2E-LV-035).`);
    // 3. Requester's bell
    await signIn(page, 'employee');
    await page.locator('header button').filter({ has: page.locator('svg') }).last().click().catch(() => {});
    const reqBell = await textOf(page.locator('[role=dialog], [data-radix-popper-content-wrapper]').last());
    // 4. Second request rejected (recorded when one exists)
    const rej = await respond('Reject');
    actual(`Accept: ${JSON.stringify(acc)}; requester bell ${reqBell.slice(0, 200)}; reject: ${rej ? JSON.stringify(rej) : 'no second request'}.`);
    expect(acc.noteText).toMatch(/You have received a request to cover .* on .*\. Review and respond\./);
    expect(acc.ctext).toContain('Are you sure you want to accept this shift coverage request?');
    expect(acc.msg).toMatch(/Shift request accepted successfully/i);
    expect(reqBell).toMatch(new RegExp(`${colleague} has accepted your request to cover`));
  });
});

