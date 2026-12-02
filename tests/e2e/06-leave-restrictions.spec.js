// ------------------------------------------------------------------
// E2E — Leave › Apply Leave restrictions, special routes, Upload Document (E2E-LV-088…106, 109), approved 29-Nov-2026
// (Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md § Part: Leave; manual C04_Leave LEV-P-03 rules, LEV-P-03-M1).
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
  const message = await toastTexts(page, mark, 30_000, /submitted|error|already|insufficient|balance|cannot|minimum|maximum|exceed/i);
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
  await page.getByRole('button', { name: /filter/i }).first().click().catch(() => page.locator('[aria-label*=filter i]').first().click());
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
  const confirm = page.locator('[role=dialog], [role=alertdialog]').last();
  if (reason) await confirm.locator('textarea, input').first().fill(reason);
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

const { dayLabel } = require('../../utils/datePicker');
const { TINY_PDF, testFile } = require('../../utils/sanity');
const { pause, waitOrGiveUp } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

/** Restriction cases: US3 only, behind a yes (leave policy change), on a QA Auto type named in .env. */
function restriction(id, key, what) {
  needsYes(id, `leave policy change on a QA Auto type (${what})`);
  test.skip(envKey !== 'us3', 'US3 only: Advanced Leave Builder restrictions.');
  return testData(key, `QA Auto leave type assigned to ${NAME()} with ${what}`);
}

/** n consecutive weekdays from `start` (inclusive); returns the last one. */
function weekdaysFrom(start, n) {
  let e = start; for (let i = 1; i < n; ) { e = addDays(e, 1); if (isWeekday(e)) i++; }
  return e;
}

/** The next free Monday ≥ `from` days ahead (reserved for this run). */
async function freeMonday(page, from = 21) {
  const used = readState(S).used || [];
  let d = addDays(new Date(), from);
  while (d.getDay() !== 1 || [0, 1, 2, 3, 4].some((k) => used.includes(listFormat(addDays(d, k))))) d = addDays(d, 1);
  saveState(S, { used: [...used, ...[0, 1, 2, 3, 4, 7].map((k) => listFormat(addDays(d, k)))] });
  return d;
}

/** True when the day can be clicked in the Start Date calendar after choosing `type`. */
async function pickable(page, type, date) {
  const apply = new ApplyLeavePage(page); await apply.open(); await apply.chooseType(type);
  await apply.startDate.click();
  const cal = dialog(page);
  const selects = cal.locator('select');
  if (await selects.count() >= 2) { await selects.nth(0).selectOption(String(date.getMonth())); await selects.nth(1).selectOption(String(date.getFullYear())); }
  const btn = cal.locator(`button[aria-label*="${dayLabel(date)}"]`).first();
  const ok = (await btn.count()) > 0 && !(await btn.isDisabled().catch(() => true));
  await page.keyboard.press('Escape');
  return ok;
}

/** Leave types offered on Apply Leave for the signed-in person. */
async function offeredTypes(page) {
  const apply = new ApplyLeavePage(page); await apply.open();
  await apply.leaveType.click(); await page.waitForTimeout(800);
  const t = (await page.locator('[cmdk-item]').allInnerTexts()).map((x) => x.trim());
  await page.keyboard.press('Escape');
  return t;
}

test.describe('E2E › Leave › Apply Leave restrictions', () => {
  test.slow();

  test('E2E-LV-088 Exceed Leave Balance = Don\'t Allow @e2e @leave @negative', async ({ page }) => {
    const type = restriction('E2E-LV-088', 'E2E_LV_DONT_ALLOW_TYPE', 'Exceed Leave Balance = Don\'t Allow and balance 1');
    expected('2 days refused "insufficient balance" (intended "Insufficient leave balance. Available: 1 day(s).", E2-C4-17; OI-378); 1 day accepted');
    await signIn(page, 'employee');
    const d = await freeMonday(page);
    const r2 = await applyLeave(page, { type, date: d, end: addDays(d, 1), reason: 'QA Auto dont allow 2' });
    const r1 = await applyLeave(page, { type, date: addDays(d, 3), reason: 'QA Auto dont allow 1' });
    actual(`2 days: "${r2.message}"; 1 day: "${r1.message}".`);
    stillPresent(/insufficient balance/i.test(r2.message) && !/Available: 1 day/.test(r2.message), 'E2-C4-17 (message wording)');
    expect(r2.message).not.toMatch(/submitted/i);
    expect(r2.message).toMatch(/Insufficient leave balance\. Available: 1 day\(s\)\./);
    expect(r1.message).toMatch(/submitted/i);
  });

  test('E2E-LV-089 Minimum per application (and half day) @e2e @leave', async ({ page }) => {
    const type = restriction('E2E-LV-089', 'E2E_LV_MIN1_TYPE', 'minimum 1 per application and Half Day allowed');
    expected('0.5 refused "minimum leave count is 1" (intended "Minimum 1 day(s) per application."; half day not exempt, OI-420); 1 accepted');
    await signIn(page, 'employee');
    const d = await freeMonday(page);
    const half = await applyLeave(page, { type, date: d, half: 'First Half', reason: 'QA Auto min half' });
    const one = await applyLeave(page, { type, date: addDays(d, 2), reason: 'QA Auto min one' });
    actual(`0.5: "${half.message}"; 1: "${one.message}".`);
    stillPresent(/minimum leave count is 1/i.test(half.message), 'intended wording "Minimum 1 day(s) per application." not yet shown');
    expect(half.message).not.toMatch(/submitted/i);
    expect(half.message).toMatch(/Minimum 1 day\(s\) per application\./);
    expect(one.message).toMatch(/submitted/i);
  });

  test('E2E-LV-090 Maximum per application @e2e @leave', async ({ page }) => {
    const type = restriction('E2E-LV-090', 'E2E_LV_MAX5_TYPE', 'maximum 5 per application');
    expected('6 refused "leave count exceeded maximum limit of 5" (intended "Maximum 5 day(s) per application."); 5 accepted');
    await signIn(page, 'employee');
    const d = await freeMonday(page);
    const six = await applyLeave(page, { type, date: d, end: weekdaysFrom(d, 6), reason: 'QA Auto max 6' });
    const d2 = await freeMonday(page, 35);
    const five = await applyLeave(page, { type, date: d2, end: weekdaysFrom(d2, 5), reason: 'QA Auto max 5' });
    actual(`6 days: "${six.message}"; 5 days: "${five.message}".`);
    stillPresent(/exceeded maximum limit/i.test(six.message), 'intended wording "Maximum 5 day(s) per application." not yet shown');
    expect(six.message).not.toMatch(/submitted/i);
    expect(six.message).toMatch(/Maximum 5 day\(s\) per application\./);
    expect(five.message).toMatch(/submitted/i);
  });

  test('E2E-LV-091 Maximum consecutive, touching and weekend-gap runs @e2e @leave', async ({ page }) => {
    const type = restriction('E2E-LV-091', 'E2E_LV_MAX_CONSEC_TYPE', 'maximum consecutive 2 (step 1) — E2E_LV_MAX_CONSEC4_TYPE with 4 for steps 2–3');
    expected('3 refused "Maximum consecutive leaves is 2" (intended "Maximum 2 consecutive day(s) allowed."); with 4: Mon–Wed then Thu–Fri refused (run 5); Thu–Fri then next Mon refused (weekend gap joins the run; 3.9.3 differed, E2-C4-09)');
    await signIn(page, 'employee');
    const d = await freeMonday(page);
    const three = await applyLeave(page, { type, date: d, end: addDays(d, 2), reason: 'QA Auto consec 3' });
    const four = process.env.E2E_LV_MAX_CONSEC4_TYPE;
    let touch = 'not checked (E2E_LV_MAX_CONSEC4_TYPE not set)'; let gap = touch;
    if (four) {
      const w = await freeMonday(page, 35);
      await applyLeave(page, { type: four, date: w, end: addDays(w, 2), reason: 'QA Auto consec Mon-Wed' });
      touch = (await applyLeave(page, { type: four, date: addDays(w, 3), end: addDays(w, 4), reason: 'QA Auto consec Thu-Fri' })).message;
      const w2 = await freeMonday(page, 49);
      await applyLeave(page, { type: four, date: addDays(w2, 3), end: addDays(w2, 4), reason: 'QA Auto consec Thu-Fri 2' });
      gap = (await applyLeave(page, { type: four, date: addDays(w2, 7), end: addDays(w2, 9), reason: 'QA Auto consec next Mon-Wed' })).message;
    }
    actual(`3 days: "${three.message}"; touching Thu–Fri: "${touch}"; weekend gap: "${gap}".`);
    stillPresent(/Maximum consecutive leaves is 2/i.test(three.message), 'intended wording not yet shown');
    expect(three.message).not.toMatch(/submitted/i);
    expect(three.message).toMatch(/Maximum 2 consecutive day\(s\) allowed\./);
    if (four) { expect(touch).not.toMatch(/submitted/i); expect(gap).not.toMatch(/submitted/i); }
  });

  test('E2E-LV-092 Minimum gap between applications @e2e @leave', async ({ page }) => {
    const type = restriction('E2E-LV-092', 'E2E_LV_MIN_GAP5_TYPE', 'minimum gap 5 days between applications');
    expected('Mon after Fri (gap 0 working days) refused "cannot apply leave within 5 days of another application" (intended "At least 5 day(s) are required between two applications."); 6 working days later accepted; boundary OI-419 recorded');
    await signIn(page, 'employee');
    const mon = await freeMonday(page);
    const fri = addDays(mon, -3);
    const a = await applyLeave(page, { type, date: fri, reason: 'QA Auto gap Fri' });
    const b = await applyLeave(page, { type, date: mon, reason: 'QA Auto gap Mon' });
    const later = weekdaysFrom(fri, 8);
    const c = await applyLeave(page, { type, date: later, reason: 'QA Auto gap later' });
    actual(`Fri ${listFormat(fri)} "${a.message}"; Mon "${b.message}"; ${listFormat(later)} "${c.message}".`);
    stillPresent(/within 5 days/i.test(b.message), 'intended wording not yet shown');
    expect(b.message).not.toMatch(/submitted/i);
    expect(b.message).toMatch(/At least 5 day\(s\) are required between two applications\./);
    expect(c.message).toMatch(/submitted/i);
  });

  test('E2E-LV-093 Maximum applications per period @e2e @leave', async ({ page }) => {
    const type = restriction('E2E-LV-093', 'E2E_LV_TWO_PER_MONTH_TYPE', '2 applications per month');
    expected('Third in one month refused "exceeded 2 applications per month" (intended "Only 2 application(s) allowed per month."); next month accepted');
    await signIn(page, 'employee');
    const now = new Date();
    let m = new Date(now.getFullYear(), now.getMonth() + 2, 1);
    const days = []; for (let d = m; days.length < 3; d = addDays(d, 2)) if (isWeekday(d)) days.push(d);
    const res = [];
    for (const d of days) res.push((await applyLeave(page, { type, date: d, reason: 'QA Auto per month' })).message);
    let next = new Date(m.getFullYear(), m.getMonth() + 1, 5); while (!isWeekday(next)) next = addDays(next, 1);
    const n = await applyLeave(page, { type, date: next, reason: 'QA Auto next month' });
    actual(`Same month: ${res.map((x) => `"${x}"`).join(', ')}; next month "${n.message}".`);
    stillPresent(/exceeded 2 applications/i.test(res[2]), 'intended wording not yet shown');
    expect(res[2]).not.toMatch(/submitted/i);
    expect(res[2]).toMatch(/Only 2 application\(s\) allowed per month\./);
    expect(n.message).toMatch(/submitted/i);
  });

  test('E2E-LV-094 Allow PR to apply = off @e2e @leave @negative', async ({ page }) => {
    const type = restriction('E2E-LV-094', 'E2E_LV_PR_OFF_TYPE', 'Allow PR to apply = off');
    expected('Refused "already assigned you as person responsible on the date" (intended "You cannot apply for this leave while assigned as Person Responsible."); accepted when on');
    const day = testData('E2E_LV_PR_DATE', `the date (YYYY-MM-DD) on which a QA colleague named ${NAME()} as Person Responsible`);
    await signIn(page, 'employee');
    const r = await applyLeave(page, { type, date: new Date(`${day}T00:00:00`), reason: 'QA Auto PR off' });
    const on = process.env.E2E_LV_PR_ON_TYPE ? (await applyLeave(page, { type: process.env.E2E_LV_PR_ON_TYPE, date: new Date(`${day}T00:00:00`), reason: 'QA Auto PR on' })).message : 'not checked (E2E_LV_PR_ON_TYPE not set)';
    actual(`Off: "${r.message}"; on: "${on}".`);
    stillPresent(/already assigned you as person responsible/i.test(r.message), 'intended wording not yet shown');
    expect(r.message).not.toMatch(/submitted/i);
    expect(r.message).toMatch(/You cannot apply for this leave while assigned as Person Responsible\./);
    if (process.env.E2E_LV_PR_ON_TYPE) expect(on).toMatch(/submitted/i);
  });

  test('E2E-LV-095 Apply only on a date type @e2e @leave @negative', async ({ page }) => {
    const type = restriction('E2E-LV-095', 'E2E_LV_DOB_TYPE', '"apply only on date of birth"');
    expected('Other date refused "applicable on date of birth" (intended "This leave can be applied only on your date of birth."); birthday accepted');
    const dob = testData('E2E_EMPLOYEE_DOB', `${NAME()}'s date of birth (YYYY-MM-DD)`);
    await signIn(page, 'employee');
    const b = new Date(`${dob}T00:00:00`);
    let bd = new Date(new Date().getFullYear(), b.getMonth(), b.getDate());
    if (bd < new Date()) bd = new Date(bd.getFullYear() + 1, b.getMonth(), b.getDate());
    let other = addDays(bd, -7); while (!isWeekday(other)) other = addDays(other, -1);
    const r1 = await applyLeave(page, { type, date: other, reason: 'QA Auto DOB other' });
    const r2 = await applyLeave(page, { type, date: bd, reason: 'QA Auto DOB' });
    actual(`Other date ${listFormat(other)}: "${r1.message}"; birthday ${listFormat(bd)}: "${r2.message}".`);
    stillPresent(/applicable on date of birth/i.test(r1.message), 'intended wording not yet shown');
    expect(r1.message).not.toMatch(/submitted/i);
    expect(r1.message).toMatch(/This leave can be applied only on your date of birth\./);
    expect(r2.message).toMatch(/submitted/i);
  });

  test('E2E-LV-096 Cannot be taken together with @e2e @leave @negative', async ({ page }) => {
    const typeA = restriction('E2E-LV-096', 'E2E_LV_NOT_WITH_TYPE', '"cannot be taken together with" type B');
    const typeB = testData('E2E_LV_NOT_WITH_B_TYPE', 'the type B that type A cannot be taken together with');
    expected('A touching B refused "Cannot apply alongside some leaves" (intended "This leave cannot be taken together with B."), also across a weekend gap; A then B adjacent accepted (one-way; 3.9.3 differed, E2-C4-10)');
    await signIn(page, 'employee');
    const mon = await freeMonday(page);
    await applyLeave(page, { type: typeB, date: mon, reason: 'QA Auto B Mon' });
    const touch = await applyLeave(page, { type: typeA, date: addDays(mon, 1), reason: 'QA Auto A Tue' });
    await applyLeave(page, { type: typeB, date: addDays(mon, 4), reason: 'QA Auto B Fri' });
    const gap = await applyLeave(page, { type: typeA, date: addDays(mon, 7), reason: 'QA Auto A next Mon' });
    const m2 = await freeMonday(page, 35);
    await applyLeave(page, { type: typeA, date: m2, reason: 'QA Auto A first' });
    const oneWay = await applyLeave(page, { type: typeB, date: addDays(m2, 1), reason: 'QA Auto B after A' });
    actual(`Touching: "${touch.message}"; weekend gap: "${gap.message}"; A then B: "${oneWay.message}".`);
    stillPresent(/Cannot apply alongside some leaves/i.test(touch.message), 'intended wording not yet shown');
    expect(touch.message).not.toMatch(/submitted/i);
    expect(gap.message).not.toMatch(/submitted/i);
    expect(oneWay.message).toMatch(/submitted/i);
    expect(touch.message).toContain(`This leave cannot be taken together with ${typeB}.`);
  });

  test('E2E-LV-097 Future Days: horizon and advance notice @e2e @leave', async ({ page }) => {
    const type = restriction('E2E-LV-097', 'E2E_LV_FUTURE30_TYPE', 'Future Days ticked, Next 30 Days, 3 days in advance');
    expected('Dates beyond 30 days disabled (intended message OI-387); tomorrow refused (text OI-383 — record); 5 days ahead accepted; unticked → any future date');
    await signIn(page, 'employee');
    const far = addDays(new Date(), 40);
    const farOk = await pickable(page, type, far);
    let tom = addDays(new Date(), 1); while (!isWeekday(tom)) tom = addDays(tom, 1);
    const r1 = await applyLeave(page, { type, date: tom, reason: 'QA Auto future tomorrow' });
    let five = addDays(new Date(), 5); while (!isWeekday(five)) five = addDays(five, 1);
    const r2 = await applyLeave(page, { type, date: five, reason: 'QA Auto future 5 days' });
    const off = process.env.E2E_LV_FUTURE_OFF_TYPE ? await pickable(page, process.env.E2E_LV_FUTURE_OFF_TYPE, addDays(new Date(), 90)) : 'not checked (E2E_LV_FUTURE_OFF_TYPE not set)';
    actual(`+40 days pickable ${farOk}; tomorrow "${r1.message}"; +5 days "${r2.message}"; unticked +90 pickable ${off}.`);
    expect(farOk).toBe(false);
    expect(r1.message).not.toMatch(/submitted/i);
    expect(r2.message).toMatch(/submitted/i);
    if (process.env.E2E_LV_FUTURE_OFF_TYPE) expect(off).toBe(true);
  });

  test('E2E-LV-098 Past Days window and admin on behalf @e2e @leave', async ({ page }) => {
    const type = restriction('E2E-LV-098', 'E2E_LV_PAST3_TYPE', 'Past Days ticked n = 3');
    expected('Older dates disabled for the employee (intended message OI-386); 2 days back accepted; admin on behalf beyond the window accepted; unticked → no limit (OI-377)');
    const back = (n) => { let d = addDays(new Date(), -n); while (!isWeekday(d)) d = addDays(d, -1); return d; };
    await signIn(page, 'employee');
    const fiveOk = await pickable(page, type, back(5));
    const r2 = await applyLeave(page, { type, date: back(2), reason: 'QA Auto past 2' });
    // 3. Admin on behalf, 5 days back
    await signIn(page, 'admin');
    const apply = new ApplyLeavePage(page); await apply.open();
    await page.getByRole('button', { name: 'Switch to Admin View' }).click(); await pause(page, 1500);
    await choose(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^Employee/i, NAME());
    await page.getByRole('combobox').nth(1).click();
    await page.locator('[cmdk-item]').filter({ hasText: new RegExp(`^\\s*${type}\\s*$`) }).first().click();
    await apply.chooseDates(back(5)); await apply.reason.fill('QA Auto past on behalf');
    const m = await startToasts(page); await apply.submit();
    const onBehalf = await toastTexts(page, m, 30_000, /submitted|error|cannot/i);
    // 4. Unticked → 30 days back
    await signIn(page, 'employee');
    const off = process.env.E2E_LV_PAST_OFF_TYPE ? await pickable(page, process.env.E2E_LV_PAST_OFF_TYPE, back(30)) : 'not checked (E2E_LV_PAST_OFF_TYPE not set)';
    actual(`Employee 5 days back pickable ${fiveOk}; 2 days back "${r2.message}"; admin 5 days back "${onBehalf}"; unticked 30 back ${off}.`);
    expect(fiveOk).toBe(false);
    expect(r2.message).toMatch(/submitted/i);
    expect(onBehalf).toMatch(/submitted|behalf/i);
    if (process.env.E2E_LV_PAST_OFF_TYPE) expect(off).toBe(true);
  });

  test('E2E-LV-099 Effective date and Validity To @e2e @leave @negative', async ({ page }) => {
    needsYes('E2E-LV-099', 'leave policy change on a QA Auto type (effective date E, Validity To V)');
    expected('Before E and after V the type is not offered / not usable (intended "This leave type is not applicable for you." / "This leave type expired on V.", OI-388 / OI-390)');
    const type = testData('E2E_LV_EFFECTIVE_TYPE', `QA Auto type effective for ${NAME()} from E with Validity To V`);
    const E = new Date(`${testData('E2E_LV_EFFECTIVE_FROM', 'effective date E (YYYY-MM-DD)')}T00:00:00`);
    const V = new Date(`${testData('E2E_LV_VALID_TO', 'Validity To V (YYYY-MM-DD)')}T00:00:00`);
    await signIn(page, 'employee');
    const offered = (await offeredTypes(page)).includes(type);
    let before = 'type not offered'; let after = 'type not offered';
    if (offered) {
      let b = addDays(E, -1); while (!isWeekday(b)) b = addDays(b, -1);
      let a = addDays(V, 1); while (!isWeekday(a)) a = addDays(a, 1);
      before = (await pickable(page, type, b)) ? (await applyLeave(page, { type, date: b, reason: 'QA Auto before E' })).message : 'date disabled';
      after = (await pickable(page, type, a)) ? (await applyLeave(page, { type, date: a, reason: 'QA Auto after V' })).message : 'date disabled';
    }
    actual(`Offered ${offered}; before E: "${before}"; after V: "${after}".`);
    expect(before).not.toMatch(/submitted/i);
    expect(after).not.toMatch(/submitted/i);
  });

  test('E2E-LV-100 Notice, exit date and disabled employee @e2e @leave @negative', async ({ page }) => {
    needsYes('E2E-LV-100', 'employee status change / termination of a QA Auto employee');
    expected('Before exit date X accepted; after X refused "Leave cannot be applied after your date of exit." (intended, OI-389); disabled employee not offered (US13 3.7.10 excluded notice employees — E4)');
    const emp = testData('E2E_NOTICE_EMPLOYEE_NAME', 'a QA Auto employee in your organisation serving notice');
    const X = new Date(`${testData('E2E_NOTICE_EXIT_DATE', 'that employee\'s exit date (YYYY-MM-DD)')}T00:00:00`);
    const disabled = process.env.E2E_DISABLED_EMPLOYEE_NAME;
    await signIn(page, 'admin');
    const onBehalf = async (date) => {
      const apply = new ApplyLeavePage(page); await apply.open();
      await page.getByRole('button', { name: 'Switch to Admin View' }).click(); await pause(page, 1500);
      const ok = await choose(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^Employee/i, emp).then(() => true).catch(() => false);
      if (!ok) return 'employee not offered';
      await page.getByRole('combobox').nth(1).click();
      await page.locator('[cmdk-item]').filter({ hasText: new RegExp(`^\\s*${TYPE}\\s*$`) }).first().click();
      await apply.chooseDates(date); await apply.reason.fill('QA Auto notice');
      const m = await startToasts(page); await apply.submit();
      return toastTexts(page, m, 30_000, /submitted|error|exit|cannot/i);
    };
    let b = addDays(X, -2); while (!isWeekday(b)) b = addDays(b, -1);
    let a = addDays(X, 2); while (!isWeekday(a)) a = addDays(a, 1);
    const r1 = await onBehalf(b);
    const r2 = await onBehalf(a);
    let disOffered = 'not checked (E2E_DISABLED_EMPLOYEE_NAME not set)';
    if (disabled) {
      const apply = new ApplyLeavePage(page); await apply.open();
      await page.getByRole('button', { name: 'Switch to Admin View' }).click(); await pause(page, 1500);
      await page.getByRole('combobox').first().click(); await page.keyboard.type(disabled.split(' ').slice(-1)[0]); await pause(page, 1500);
      disOffered = String((await page.locator('[cmdk-item], [role=option]').filter({ hasText: disabled }).count()) > 0);
    }
    actual(`${emp}: before X "${r1}"; after X "${r2}"; disabled employee offered ${disOffered}.`);
    expect(r1).toMatch(/submitted|behalf/i);
    expect(r2).not.toMatch(/submitted/i);
    if (disabled) expect(disOffered).toBe('false');
    expect(r2).toMatch(/Leave cannot be applied after your date of exit\./);
  });

  test('E2E-LV-101 Restrictions act at application time @e2e @leave', async ({ page }) => {
    const type = restriction('E2E-LV-101', 'E2E_LV_MAX2_TYPE', 'max per application changed from 5 to 2 after a 3-day pending leave was applied');
    expected('Old pending 3-day leave approved normally; new 3-day leave refused');
    const pend = new Date(`${testData('E2E_LV_MAX2_PENDING_DATE', 'start date (YYYY-MM-DD) of the 3-day pending leave applied before the max changed')}T00:00:00`);
    // 2. Approve the pending 3-day leave
    await signIn(page, 'admin');
    const msg = await act(page, await openReview(page, pend), 'Approve');
    // 3. New 3-day leave
    await signIn(page, 'employee');
    const d = await freeMonday(page, 35);
    const r = await applyLeave(page, { type, date: d, end: addDays(d, 2), reason: 'QA Auto max 2 new' });
    actual(`Old pending approve "${msg}"; new 3-day "${r.message}".`);
    expect(msg).toMatch(/Approved Successfully/i);
    expect(r.message).not.toMatch(/submitted/i);
  });

  test('E2E-LV-102 Contradictory restriction values @e2e @leave @negative', async ({ page }) => {
    const type = restriction('E2E-LV-102', 'E2E_LV_CONTRADICT_TYPE', 'min 3 per application with max consecutive 2');
    expected('Saved without a warning; every application refused (record message)');
    await signIn(page, 'employee');
    const d = await freeMonday(page);
    const res = [];
    for (const n of [1, 2, 3]) res.push((await applyLeave(page, { type, date: d, end: addDays(d, n - 1), reason: `QA Auto contradict ${n}` })).message);
    actual(`1 day "${res[0]}"; 2 days "${res[1]}"; 3 days "${res[2]}".`);
    expect(res.filter((m) => /submitted/i.test(m))).toEqual([]);
  });

  test('E2E-LV-103 Type without Half Day @e2e @leave @negative', async ({ page }) => {
    const type = restriction('E2E-LV-103', 'E2E_LV_NO_HALF_TYPE', 'Duration Allowed: Half Day off');
    expected('Only Full Day selectable');
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page); await apply.open(); await apply.chooseType(type);
    let d = addDays(new Date(), 21); while (!isWeekday(d)) d = addDays(d, 1);
    await apply.chooseDates(d);
    const state = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) [role=radio], :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input[type=radio]').evaluateAll((els) => els.map((e) => ({ v: e.getAttribute('value') || e.id, off: e.disabled || e.getAttribute('aria-disabled') === 'true' || e.hasAttribute('data-disabled') })));
    const halves = await page.getByText(/^(First|Second) Half$/).count();
    const usable = state.filter((s) => !s.off).map((s) => s.v);
    actual(`Duration options ${JSON.stringify(state)}; half labels ${halves}.`);
    expect(usable.filter((v) => /half/i.test(v))).toEqual([]);
  });

  test('E2E-LV-104 Person Responsible field @e2e @leave @negative', async ({ page }) => {
    needsYes('E2E-LV-104', 'approval-level change on a QA Auto type (PR used in a band) + a second QA employee');
    expected('"Assign Person responsible in office in your absence*" shown; empty → "This field is required" (US13 red border only; intended "Select a Person Responsible."); colleagues listed; accepted. Not shown when PR is unused in bands (3.9.4 differed, E2-C4-04, OI-394)');
    test.skip(envKey !== 'us3', 'US3 only: Person Responsible in approval bands.');
    const type = testData('E2E_LV_PR_TYPE', `QA Auto type with PR ticked and used in a band, applicable to ${NAME()}`);
    const colleague = testData('E2E_SECOND_EMPLOYEE_NAME', 'second QA employee (PR)');
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page); await apply.open(); await apply.chooseType(type);
    const label = await page.getByText(/Assign Person responsible in office in your absence/i).count();
    const d = await freeDay(page);
    await apply.open(); await apply.chooseType(type); await apply.chooseDates(d); await apply.reason.fill('QA Auto PR field');
    let m = await startToasts(page); await apply.submit(); await pause(page, 1500);
    const req = await page.getByText(/This field is required|Select a Person Responsible/).count();
    const t1 = await toastTexts(page, m, 3000);
    // 3–4. PR list › colleague › Submit
    await page.getByText(/Assign Person responsible/i).first().locator('xpath=following::*[@role="combobox"][1]').click();
    const list = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).map((x) => x.trim());
    await page.locator('[cmdk-item], [role=option]').filter({ hasText: colleague }).first().click();
    m = await startToasts(page); await apply.submit();
    const t2 = await toastTexts(page, m, 30_000, /submitted|error/i);
    // 5. PR ticked but unused in bands
    let unused = 'not checked (E2E_LV_PR_UNUSED_TYPE not set)';
    if (process.env.E2E_LV_PR_UNUSED_TYPE) { await apply.open(); await apply.chooseType(process.env.E2E_LV_PR_UNUSED_TYPE); unused = String(await page.getByText(/Assign Person responsible/i).count()); }
    actual(`PR label ${label}; empty submit: required text ${req}, toast "${t1}"; PR list ${list.join(', ')}; with PR "${t2}"; PR field on unused-band type: ${unused}.`);
    expect(label).toBeGreaterThan(0);
    expect(req).toBeGreaterThan(0);
    expect(t1).not.toMatch(/submitted/i);
    expect(list).toContain(colleague);
    expect(t2).toMatch(/submitted/i);
    if (process.env.E2E_LV_PR_UNUSED_TYPE) expect(unused).toBe('0');
  });

  test('E2E-LV-105 Apply on a date with an engine Unapproved half @e2e @leave', async ({ page }) => {
    needsYes('E2E-LV-105', `branch time-zone move (midnight) of ${employeeFact('BRANCH') || 'the QA branch'} to create the Unapproved half`);
    expected('Accepted; the Unapproved record is replaced');
    const dlg = await ensureUnapproved(page);
    const t = await textOf(dlg);
    const [dd, mm, yyyy] = ((t.match(/\d{2}\/\d{2}\/\d{4}/) || [''])[0]).split('/');
    test.skip(!yyyy, 'Could not read the Unapproved record date.');
    const D = new Date(`${yyyy}-${mm}-${dd}T00:00:00`);
    const half = /Second Half/.test(t) ? 'First Half' : null;
    // 1. Apply First Half / full day on D
    await signIn(page, 'employee');
    const r = await applyLeave(page, { date: D, half, reason: 'QA Auto over Unapproved' });
    // 2. Leave Status (Unapproved)
    await signIn(page, 'admin');
    const still = await openFirst(page, ['Unapproved'], `${dd}/${mm}/${yyyy}`);
    await adminList(page, ['Unapproved']);
    const rowsOnD = (await tableRows(page)).filter((x) => x.includes(listFormat(D))).length;
    actual(`Unapproved on ${listFormat(D)} (${half ? 'Second Half' : 'full'}); apply ${half || 'full day'}: "${r.message}"; Unapproved rows on D afterwards ${rowsOnD}.`);
    void still;
    expect(r.message).toMatch(/submitted/i);
    expect(rowsOnD).toBe(0);
  });

  test('E2E-LV-106 Second route: Shift Calendar › Edit Shift › Apply Leave @e2e @leave', async ({ page }) => {
    expected('"Success – Leave Applied Successfully"; one day only, no Reason / figures; status Approved immediately; shift removed; restrictions still refuse');
    const day = testData('E2E_LV_ROSTER_DATE', `a future date (YYYY-MM-DD) on which ${NAME()} is rostered`);
    const D = new Date(`${day}T00:00:00`);
    const { ShiftCalendarPage } = require('../../pages/ShiftPages');
    await signIn(page, 'admin');
    const cal = new ShiftCalendarPage(page); await cal.open();
    const cells = await cal.adminWeekOf(NAME(), D);
    test.skip(!cells || /Off Duty/i.test(cells[D.getDay()] || ''), `Test data: ${NAME()} not rostered on ${day}.`);
    // 1. Cell › Edit Shift › Apply Leave › type › duration › Apply
    await page.locator(`[title="${NAME()}"]`).first().locator('xpath=../../following-sibling::div').nth(D.getDay()).click();
    await page.getByText('Edit Shift').first().click(); await pause(page, 1500);
    const dlg = dialog(page);
    await dlg.getByText('Apply Leave').first().click();
    const form = await textOf(dlg);
    await choose(dlg, /Leave Type/i, TYPE).catch(() => {});
    await dlg.getByText('Full Day', { exact: true }).first().click().catch(() => {});
    const mark = await startToasts(page);
    await dlg.getByRole('button', { name: /^Apply$/ }).last().click();
    const msg = await toastTexts(page, mark, 30_000, /Applied|error|cannot|already/i);
    test.info().annotations.push({ type: 'Created data', description: `${TYPE} ${listFormat(D)} for ${NAME()} via Shift Calendar` });
    // 2. Leave Status and Shift Calendar
    await adminList(page, ['Approved']);
    const row = (await new LeaveStatusPage(page).row(listFormat(D)).innerText().catch(() => '')).replace(/\s+/g, ' ');
    await cal.open();
    const after = await cal.adminWeekOf(NAME(), D);
    // 3. Refused date (restriction) — recorded when E2E_LV_ROSTER_REFUSED_DATE is set
    actual(`Form: ${form.slice(0, 200)}; "${msg}"; Leave Status ${row || 'missing'}; cell after ${after?.[D.getDay()]}.`);
    expect(msg).toMatch(/Leave Applied Successfully/i);
    expect(form).not.toMatch(/Reason|Number of Leaves/);
    expect(row).toMatch(/Approved/);
    expect(after?.[D.getDay()] || '').toMatch(/Off Duty/i);
  });

  test('E2E-LV-109 File required on submit @e2e @leave @negative', async ({ page }) => {
    const type = restriction('E2E-LV-109', 'E2E_LV_FILE_TYPE', 'Enable File Upload');
    expected('Upload Document modal (reason "file_missing"; intended "Please attach a file.", E2-C4-25); not submitted without a file; with the PDF "Leave submitted". Record modal buttons, accepted types and size limit (OI-382)');
    await signIn(page, 'employee');
    const d = await freeDay(page);
    const apply = new ApplyLeavePage(page); await apply.open(); await apply.chooseType(type); await apply.chooseDates(d);
    await apply.reason.fill('QA Auto file upload');
    // 1. Submit without a file
    let mark = await startToasts(page); await apply.submit(); await pause(page, 2000);
    const modal = dialog(page);
    const mtext = await textOf(modal);
    const mButtons = (await modal.getByRole('button').allInnerTexts()).map((x) => x.trim()).filter(Boolean);
    const accept = await modal.locator('input[type=file]').getAttribute('accept').catch(() => null);
    const t1 = await toastTexts(page, mark, 3000);
    // 2. Try closing
    await page.keyboard.press('Escape'); await page.waitForTimeout(800);
    const stillOpen = await modal.isVisible().catch(() => false);
    // 3. Attach a QA PDF › submit
    const pdf = testFile('qa-auto-leave.pdf', TINY_PDF);
    if (!stillOpen) { await apply.submit(); await pause(page, 1500); }
    await page.locator('[role=dialog] input[type=file], input[type=file]').first().setInputFiles(pdf);
    mark = await startToasts(page);
    await dialog(page).getByRole('button', { name: /Submit|Upload|Save|Done/i }).last().click().catch(() => apply.submit());
    const t2 = await toastTexts(page, mark, 30_000, /submitted|error/i);
    actual(`Modal: ${mtext.slice(0, 200)}; buttons ${mButtons.join(', ')}; accept "${accept}"; toast without file "${t1}"; open after Escape ${stillOpen}; with PDF "${t2}".`);
    stillPresent(/file_missing/.test(mtext + t1), 'E2-C4-25 (reason "file_missing")');
    expect(mtext).toMatch(/Upload Document/);
    expect(t1).not.toMatch(/submitted/i);
    expect(t2).toMatch(/Leave submitted/i);
  });
});

