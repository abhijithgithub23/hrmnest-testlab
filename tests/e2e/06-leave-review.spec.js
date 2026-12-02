// ------------------------------------------------------------------
// E2E — Leave › Review Leave Request (E2E-LV-025…037), approved 29-Nov-2026
// (Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md § Part: Leave; manual C04_Leave LEV-P-01-M2).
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

test.describe('E2E › Leave › Review Leave Request', () => {
  test.slow();

  // ======================= LEV-P-01-M2 Review Leave Request =======================

  test('E2E-LV-025 Review dialog of a Pending record @e2e @leave @prod-safe', async ({ page }) => {
    expected('Review Leave Request, ✕; Leave Details: type chip, Pending badge, Employee, Employee ID, Designation (US13 Role), Duration DD/MM/YYYY - DD/MM/YYYY (half "(First Half)"/"(Second Half)"), Reason Nill; Adjacent Leave Pattern 7 days, legend No Leave · Approved · Requested · Pending, View Calendar; balance "<type> · 1 Day Requested"/"0.5 Days Requested", Current Balance x / total, After Approval y / total; Cancel · Reject · Approve · Loss of Pay; no attendance status or punch times');
    await signIn(page, 'admin');
    // 1. Click a Pending row (open only)
    const dlg = await openFirst(page, null);
    test.skip(!dlg, `Test data: no Pending leave for ${NAME()}.`);
    const t = await textOf(dlg);
    const buttons = await actionButtons(dlg);
    // 3. Half-day row, where one exists
    await dlg.getByRole('button', { name: /close|✕|×/i }).first().click().catch(() => page.keyboard.press('Escape'));
    let half = 'no half-day Pending row';
    const halfRow = page.locator('tbody tr').filter({ hasText: NAME() }).filter({ hasText: /\b0\.5\b/ }).first();
    if (await halfRow.count()) { await halfRow.click(); half = await textOf(dialog(page)); }
    actual(`Pending review: ${t.slice(0, 600)}. Buttons: ${buttons.join(', ')}. Half day: ${half.slice(0, 300)}.`);
    for (const s of ['Review Leave Request', 'Leave Details', 'Pending', 'Employee', 'Employee ID', 'Duration', 'Reason', 'Adjacent Leave Pattern', 'No Leave', 'Approved', 'Requested', 'View Calendar', 'Current Balance', 'After Approval']) expect(t, s).toContain(s);
    expect(t).toMatch(envKey === 'us13' ? /Role|Designation/ : /Designation/);
    expect(t).toMatch(/\d{2}\/\d{2}\/\d{4} - \d{2}\/\d{2}\/\d{4}/);
    expect(t).toMatch(/\d+(\.5)? Days? Requested/);
    expect(buttons).toEqual(expect.arrayContaining(['Cancel', 'Reject', 'Approve', 'Loss of Pay']));
    expect(t).not.toMatch(/Check[- ]?in Time|Punch/i);
    if (!half.startsWith('no ')) { expect(half).toMatch(/\((First|Second) Half\)/); expect(half).toMatch(/0\.5 Days Requested/); }
  });

  test('E2E-LV-026 Closing the dialog @e2e @leave @prod-safe', async ({ page }) => {
    expected('Escape does not close it; ✕ and Close (US13) close it with nothing changed');
    await signIn(page, 'admin');
    const dlg = await openFirst(page, ['Approved', 'Pending']);
    test.skip(!dlg, `Test data: no leave record for ${NAME()}.`);
    // 1. Escape
    await page.keyboard.press('Escape'); await page.waitForTimeout(800);
    const afterEsc = await dlg.isVisible();
    // 2. ✕
    await dlg.locator('button').filter({ has: page.locator('svg') }).first().click();
    await page.waitForTimeout(800);
    const afterX = await page.locator('[role=dialog]').count();
    // 3. Close (where shown)
    await page.locator('tbody tr').filter({ hasText: NAME() }).first().click();
    const close = dialog(page).getByRole('button', { name: /^Close$/ });
    let afterClose = 'no Close button';
    if (await close.count()) { await close.first().click(); await page.waitForTimeout(800); afterClose = String(await page.locator('[role=dialog]').count()); }
    actual(`Open after Escape: ${afterEsc}; dialogs after ✕: ${afterX}; after Close: ${afterClose}.`);
    expect(afterEsc).toBe(true);
    expect(afterX).toBe(0);
    if (afterClose !== 'no Close button') expect(afterClose).toBe('0');
  });

  test('E2E-LV-027 View Calendar link @e2e @leave @prod-safe', async ({ page }) => {
    expected('Leave Calendar opens in Admin View, All Employees, on the leave\'s month; the leave bar is visible');
    await signIn(page, 'admin');
    await adminList(page, ['Approved', 'Pending']);
    const now = new Date();
    const rows = page.locator('tbody tr').filter({ hasText: NAME() });
    let target = null; let date = null;
    for (let i = 0; i < await rows.count(); i++) {
      const m = (await rows.nth(i).innerText()).match(/[A-Z][a-z]{2} [A-Z][a-z]{2} \d{2} \d{4}/);
      if (m && new Date(m[0]).getMonth() !== now.getMonth()) { target = rows.nth(i); date = new Date(m[0]); break; }
    }
    test.skip(!target, `Test data: no ${NAME()} record outside the current month.`);
    await target.click();
    await dialog(page).getByText('View Calendar').first().click();
    await pause(page, 4000);
    const url = page.url();
    const t = await mainText(page);
    const month = MONTH_NAMES[date.getMonth()];
    const bars = (await page.locator('.rbc-event').allInnerTexts()).join(' | ');
    actual(`URL ${url}; month heading has ${month} ${date.getFullYear()}: ${t.includes(`${month} ${date.getFullYear()}`)}; bars ${bars.slice(0, 200)}.`);
    expect(url).toMatch(/leaveCalendar/i);
    expect(t).toContain(`${month} ${date.getFullYear()}`);
    expect(t).toMatch(/Switch to User View/);
    expect(t).toMatch(/All Employees/);
    expect(bars).toMatch(new RegExp(NAME().split(' ')[0].slice(0, 6), 'i'));
  });

  test('E2E-LV-028 Adjacent Leave Pattern content @e2e @leave', async ({ page }) => {
    expected('Seven consecutive days crossing the month boundary; reviewed day carries a short type code; Approved neighbours green, Pending orange, Rejected / Cancelled shown as No Leave; half day shown as a whole-day badge');
    // Target: the last weekday of a month ≥ 14 days ahead that is free, with neighbours on both sides
    const used = readState(S).used || [];
    let d = addDays(new Date(), 14);
    for (;;) { const end = new Date(d.getFullYear(), d.getMonth() + 1, 0); let t = end; while (!isWeekday(t)) t = addDays(t, -1); if (t >= d && !used.includes(listFormat(t))) { d = t; break; } d = addDays(end, 1); }
    let prev = addDays(d, -1); while (!isWeekday(prev)) prev = addDays(prev, -1);
    let next = addDays(d, 1); while (!isWeekday(next)) next = addDays(next, 1);
    let next2 = addDays(next, 1); while (!isWeekday(next2)) next2 = addDays(next2, 1);
    saveState(S, { used: [...used, ...[d, prev, next, next2].map(listFormat)] });
    // Neighbours: approved (prev), rejected (next), half-day pending (next2); target pending
    await leaveWith(page, 'Approve', { date: prev, reason: 'QA Auto pattern approved' });
    await leaveWith(page, 'Reject', { date: next, reason: 'QA Auto pattern rejected' });
    await leaveWith(page, null, { date: next2, half: 'First Half', reason: 'QA Auto pattern half' });
    await leaveWith(page, null, { date: d, reason: 'QA Auto pattern target' });
    // 1–2. Open the target's review; read the strip
    await signIn(page, 'admin');
    const dlg = await openReview(page, d);
    const strip = dlg.getByText('Adjacent Leave Pattern').locator('xpath=following::*[1]');
    const cells = await strip.locator(':scope > *').evaluateAll((els) => els.map((e) => ({ t: e.innerText.replace(/\s+/g, ' ').trim(), bg: getComputedStyle(e.querySelector('*') || e).backgroundColor })));
    actual(`Target ${listFormat(d)}; strip: ${cells.map((c) => `${c.t} [${c.bg}]`).join(' · ')}.`);
    expect(cells.length).toBe(7);
    expect(cells.map((c) => c.t).join(' ')).toMatch(/\b(30|31)\b.*\b1\b/);
    expect(cells.find((c) => new RegExp(`\\b${next.getDate()}\\b`).test(c.t))?.t || '').not.toMatch(/\b[A-Z]{1,3}L\b/);
  });

  test('E2E-LV-029 Balance block arithmetic @e2e @leave', async ({ page }) => {
    expected('Current Balance excludes the request under review but includes the other pending one; After Approval = Current − requested; for 0.5 day e.g. 10.5 / 12 → 10 / 12');
    // Precondition: one other pending 1-day leave, a 1-day pending and a 0.5-day pending
    await leaveWith(page, null, { reason: 'QA Auto other pending' });
    const one = await leaveWith(page, null, { reason: 'QA Auto balance 1 day' });
    const half = await leaveWith(page, null, { half: 'First Half', reason: 'QA Auto balance half' });
    // 1. Leave Balance figures (all three pendings already counted)
    const lb = (await readBalances(page))[TYPE];
    // 2–3. Admin opens both reviews
    await signIn(page, 'admin');
    const read = async (date) => {
      const t = await textOf(await openReview(page, date));
      const cur = t.match(/Current Balance\s*(-?[\d.]+)\s*\/\s*([\d.]+)/);
      const aft = t.match(/After Approval\s*(-?[\d.]+)\s*\/\s*([\d.]+)/);
      return { cur: Number(cur?.[1]), total: Number(cur?.[2]), after: Number(aft?.[1]) };
    };
    const r1 = await read(one.date);
    const r2 = await read(half.date);
    actual(`Leave Balance ${JSON.stringify(lb)}; 1-day review ${JSON.stringify(r1)}; 0.5-day review ${JSON.stringify(r2)}.`);
    expect(r1.total).toBe(lb.total);
    expect(r1.cur).toBe(lb.balance + 1);
    expect(r1.after).toBe(r1.cur - 1);
    expect(r2.cur).toBe(lb.balance + 0.5);
    expect(r2.after).toBe(r2.cur - 0.5);
  });

  test('E2E-LV-030 After Approval goes negative @e2e @leave', async ({ page }) => {
    expected('e.g. Current Balance 0 / 2 → After Approval -1 / 2; no block on Approve');
    const type = testData('E2E_LV_ZERO_BALANCE_TYPE', `QA Auto leave type with Exceed Leave Balance = Allow and balance 0 for ${NAME()}`);
    // 1. Apply 1 day
    const r = await leaveWith(page, null, { type, reason: 'QA Auto negative after approval' });
    // 2. Open its review
    await signIn(page, 'admin');
    const dlg = await openReview(page, r.date);
    const t = await textOf(dlg);
    const enabled = !(await dlg.getByRole('button', { name: /^Approve$/ }).first().isDisabled());
    actual(`Apply "${r.message}"; review: ${(t.match(/Current Balance.*?After Approval\s*-?[\d.]+\s*\/\s*[\d.]+/) || [t.slice(0, 200)])[0]}; Approve enabled ${enabled}.`);
    expect(t).toMatch(/Current Balance\s*0\s*\/\s*[\d.]+/);
    expect(t).toMatch(/After Approval\s*-1\s*\/\s*[\d.]+/);
    expect(enabled).toBe(true);
    await act(page, dlg, 'Cancel');            // clean-up: the QA leave is cancelled again
  });

  test('E2E-LV-031 Action set by status and date; Rejected/Cancelled final @e2e @leave @negative @prod-safe', async ({ page }) => {
    expected('Approved / LOP future: Cancel only; Approved past: no Cancel, only close and View Calendar (intended Cancel — E2E-LV-032); Rejected: Reason for Rejection read-only; Cancelled read-only; Loss of Pay never on Approved / Rejected / Cancelled; no transition out of Rejected or Cancelled (OI-417)');
    await signIn(page, 'admin');
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const seen = {};
    const look = async (key, statuses, pick) => {
      await adminList(page, statuses);
      const rows = page.locator('tbody tr').filter({ hasText: NAME() });
      for (let i = 0; i < await rows.count(); i++) {
        const txt = await rows.nth(i).innerText();
        const m = txt.match(/[A-Z][a-z]{2} [A-Z][a-z]{2} \d{2} \d{4}/);
        if (m && pick(new Date(m[0]), txt)) {
          await rows.nth(i).click();
          const dlg = dialog(page); await dlg.waitFor().catch(() => {});
          seen[key] = { buttons: await actionButtons(dlg), text: await textOf(dlg) };
          await dlg.locator('button').filter({ has: page.locator('svg') }).first().click().catch(() => {});
          return;
        }
      }
    };
    await look('approvedFuture', ['Approved'], (d, t) => d > today && !/LOP/.test(t));
    await look('approvedPast', ['Approved'], (d, t) => d < today && !/LOP/.test(t));
    await look('lopFuture', ['Loss of pay'], (d) => d > today);
    await look('rejected', ['Rejected'], () => true);
    await look('cancelled', ['Cancelled'], () => true);
    test.skip(!Object.keys(seen).length, `Test data: no decided leave records for ${NAME()}.`);
    actual(Object.entries(seen).map(([k, v]) => `${k}: [${v.buttons.join(', ')}]`).join('; ') + `. Missing: ${['approvedFuture', 'approvedPast', 'lopFuture', 'rejected', 'cancelled'].filter((k) => !seen[k]).join(', ') || 'none'}.`);
    const acts = (k) => (seen[k]?.buttons || []).filter((b) => /^(Cancel|Reject|Approve|Loss of Pay)$/i.test(b));
    if (seen.approvedFuture) expect(acts('approvedFuture')).toEqual(['Cancel']);
    if (seen.lopFuture) expect(acts('lopFuture')).toEqual(['Cancel']);
    if (seen.approvedPast) expect(acts('approvedPast').filter((b) => b !== 'Cancel')).toEqual([]);
    if (seen.rejected) { expect(acts('rejected')).toEqual([]); expect(seen.rejected.text).toMatch(/Reason for Rejection/); }
    if (seen.cancelled) expect(acts('cancelled')).toEqual([]);
  });

  test('E2E-LV-032 Admin cancels an approved past leave @e2e @leave', async ({ page }) => {
    expected('Intended: Cancel offered on any past date → "Leave Cancelled Successfully", Cancelled, days returned. Currently: no Cancel on US3 3.10.0 / Production (E2-C4-01, OI-356); present on US13 3.7.14');
    await signIn(page, 'employee');
    const before = (await readBalances(page))[TYPE];
    // 1. Filter Approved › open a past one
    await signIn(page, 'admin');
    const today = new Date(); today.setHours(0, 0, 0, 0);
    await adminList(page, ['Approved']);
    const rows = page.locator('tbody tr').filter({ hasText: NAME() }).filter({ hasText: TYPE }).filter({ hasNotText: 'LOP' });
    let target = null;
    for (let i = 0; i < await rows.count(); i++) { const m = (await rows.nth(i).innerText()).match(/[A-Z][a-z]{2} [A-Z][a-z]{2} \d{2} \d{4}/); if (m && new Date(m[0]) < today) { target = rows.nth(i); break; } }
    test.skip(!target, `Test data: no approved past ${TYPE} leave for ${NAME()}.`);
    await target.click();
    const dlg = dialog(page);
    const hasCancel = await dlg.getByRole('button', { name: /^Cancel$/ }).count();
    // 2. Cancel › confirm
    const msg = hasCancel ? await act(page, dlg, 'Cancel') : '';
    // 3. Leave Balance
    await signIn(page, 'employee');
    const after = (await readBalances(page))[TYPE];
    actual(`Cancel offered: ${hasCancel ? 'yes' : 'NO'}; "${msg}"; balance ${JSON.stringify(before)} → ${JSON.stringify(after)}.`);
    stillPresent(!hasCancel, 'E2-C4-01 / OI-356 (no Cancel on a past approved leave)');
    expect(hasCancel).toBeGreaterThan(0);
    expect(msg).toMatch(/Leave Cancelled Successfully/i);
    expect(after.applied).toBeLessThan(before.applied);
  });

  test('E2E-LV-033 Approval removes the shift; cancel does not restore it @e2e @leave', async ({ page }) => {
    expected('After approval D shows Off Duty and filled spots fall by one; on the half day the whole shift is removed; after cancelling D the shift is not restored');
    const day = testData('E2E_LV_ROSTER_DATE', `a future date D (YYYY-MM-DD) on which ${NAME()} is allocated to a shift, and also on D+1`);
    const D = new Date(`${day}T00:00:00`); const D1 = addDays(D, 1);
    const cal = new ShiftCalendarPage(page);
    await signIn(page, 'admin');
    await cal.open();
    const before = await cal.adminWeekOf(NAME(), D);
    // 1–2. Full day D and half day D+1, both approved
    await leaveWith(page, 'Approve', { date: D, reason: 'QA Auto shift removal' });
    await leaveWith(page, 'Approve', { date: D1, half: 'First Half', reason: 'QA Auto shift removal half' });
    // 3. Shift Calendar for D and D+1
    await signIn(page, 'admin');
    await cal.open();
    const approved = await cal.adminWeekOf(NAME(), D);
    // 4. Cancel D
    await act(page, await openReview(page, D, { allStatuses: true }), 'Cancel');
    // 5. Re-check
    await cal.open();
    const cancelled = await cal.adminWeekOf(NAME(), D);
    const iD = D.getDay(); const iD1 = D1.getDay();
    actual(`Week cells before: ${JSON.stringify(before)}; after approval: ${JSON.stringify(approved)}; after cancelling D: ${JSON.stringify(cancelled)}.`);
    test.skip(!before || !before[iD] || /Off Duty/i.test(before[iD]), `Test data: ${NAME()} is not rostered on ${day}.`);
    expect(approved[iD]).toMatch(/Off Duty/i);
    if (iD1 > iD) expect(approved[iD1]).toMatch(/Off Duty/i);
    expect(cancelled[iD]).toMatch(/Off Duty/i);
  });

  test('E2E-LV-034 Approved leave in Attendance @e2e @leave', async ({ page }) => {
    expected('Attendance label = leave type name (Pending shows "Unapproved leave"); Check In disabled on the full-day leave, enabled on the half day (DEP-258, DEP-259)');
    test.skip(envKey !== 'us13', 'US13 only: Attendance Status / web Check In.');
    const today = new Date(); today.setHours(0, 0, 0, 0);
    test.skip(!isWeekday(today), 'Needs a weekday today for the full-day leave.');
    // 1. Approved full day today, approved half day on a future day
    const full = await leaveWith(page, 'Approve', { date: today, reason: 'QA Auto attendance full day' });
    test.skip(!/submitted/i.test(full.message), `Test data: could not apply for today ("${full.message}").`);
    const half = await leaveWith(page, 'Approve', { half: 'First Half', reason: 'QA Auto attendance half day' });
    // 2. Attendance Status for both days
    await signIn(page, 'admin');
    const att = new AttendanceStatusPage(page);
    await att.open(); const fullRow = (await att.filter(today, NAME())).join(' ');
    await att.open(); const halfRow = (await att.filter(half.date, NAME())).join(' ');
    // 3. the Run-as employee's web Check In today
    await signIn(page, 'employee');
    const ci = new CheckInPage(page); await ci.open();
    const disabled = await ci.checkInButton.isDisabled().catch(async () => !(await ci.checkInButton.count()));
    actual(`Attendance today: ${fullRow || 'no row'}; half day ${listFormat(half.date)}: ${halfRow || 'no row (future)'}; Check In disabled today: ${disabled}. (Half-day Check In can only be checked on that day — recorded.)`);
    expect(fullRow).toContain(TYPE);
    expect(disabled).toBe(true);
  });

  test('E2E-LV-035 Affected Shifts and Send Request (cover) @e2e @leave', async ({ page }) => {
    expected('Affected Shifts lists shift · date · time; picker lists All Employees and names; "Coverage request sent successfully", status Request Sent, View opens Request History; after acceptance "Request Accepted by <name>" (E2E-LV-057)');
    test.skip(envKey !== 'us13', 'US13 only: Affected Shifts.');
    const day = testData('E2E_LV_ROSTER_DATE', `a future date (YYYY-MM-DD) on which ${NAME()} is rostered`);
    const colleague = testData('E2E_SECOND_EMPLOYEE_NAME', 'a QA Auto colleague rostered elsewhere');
    const D = new Date(`${day}T00:00:00`);
    // 1. The Run-as employee applies for that day
    await leaveWith(page, null, { date: D, reason: 'QA Auto cover request' });
    // 2–3. Admin opens the review and reads Affected Shifts
    await signIn(page, 'admin');
    const dlg = await openReview(page, D);
    const section = await textOf(dlg.getByText('Affected Shifts').locator('xpath=ancestor::div[2]'));
    // 4. Search employees › colleague
    await dlg.getByText(/Search employees/i).first().click();
    const options = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).map((t) => t.trim());
    await page.locator('[cmdk-item], [role=option]').filter({ hasText: colleague }).first().click();
    // 5. Send Request
    const mark = await startToasts(page);
    await dlg.getByRole('button', { name: /Send Request/i }).first().click();
    const msg = await toastTexts(page, mark, 30_000, /Coverage|error/i);
    const status = await textOf(dlg);
    // 6. View
    await dlg.getByText(/^View$/).first().click().catch(() => {});
    const history = await page.getByText('Request History').first().isVisible().catch(() => false);
    actual(`Affected Shifts: ${section.slice(0, 200)}; options ${options.slice(0, 6).join(', ')}; "${msg}"; Request Sent shown ${/Request Sent/.test(status)}; Request History ${history}.`);
    expect(section).toMatch(/\d{2}\/\d{2}\/\d{4} \d{2}:\d{2} [AP]M\s*[–-]\s*\d{2}:\d{2} [AP]M/);
    expect(options).toEqual(expect.arrayContaining(['All Employees']));
    expect(msg).toMatch(/Coverage request sent successfully/i);
    expect(status).toMatch(/Request Sent/);
    expect(history).toBe(true);
  });

  test('E2E-LV-036 Approval chain line @e2e @leave', async ({ page }) => {
    needsYes('E2E-LV-036', `supervisor link on the QA employee ${NAME()}`);
    expected('"<supervisor> — Pending · HR — Pending" → "<supervisor> — Approved · HR — Pending"; PR not in the chain; no chain when the PR approved');
    test.skip(envKey !== 'us13', 'US13 only: approval chain line.');
    const sup = testData('E2E_SUPERVISOR_NAME', `name of ${NAME()}'s QA Auto supervisor`);
    testData('E2E_SUPERVISOR_USER', 'QA Auto supervisor login');
    // 1–2. Apply; admin reads the chain
    const r = await leaveWith(page, null, { reason: 'QA Auto chain line' });
    await signIn(page, 'admin');
    const before = await textOf(await openReview(page, r.date));
    // 3. Supervisor approves
    await signInAs(page, 'E2E_SUPERVISOR', 'QA Auto supervisor');
    const ls = new LeaveStatusPage(page); await ls.open();
    await ls.row(listFormat(r.date), NAME()).click();
    await act(page, dialog(page), 'Approve');
    // 4. Admin re-opens
    await signIn(page, 'admin');
    const after = await textOf(await openReview(page, r.date));
    // 5. PR-approved request: recorded only when E2E_LV_PR_TYPE exists (E2E-LV-011 makes one)
    actual(`Chain before: ${(before.match(new RegExp(`${sup}.{0,60}HR.{0,20}`)) || ['none'])[0]}; after: ${(after.match(new RegExp(`${sup}.{0,60}HR.{0,20}`)) || ['none'])[0]}.`);
    expect(before).toMatch(new RegExp(`${sup}\\s*[—-]\\s*Pending.*HR\\s*[—-]\\s*Pending`));
    expect(after).toMatch(new RegExp(`${sup}\\s*[—-]\\s*Approved.*HR\\s*[—-]\\s*Pending`));
  });

  test('E2E-LV-037 Review of an engine Unapproved record @e2e @leave', async ({ page }) => {
    needsYes('E2E-LV-037', `branch time-zone move (midnight) of ${employeeFact('BRANCH') || 'the QA branch'} to create the Unapproved record`);
    expected('Engine reason shown (e.g. "Half Day Present – Working hours did not meet the full-day threshold"); buttons Not a Leave · Approve · Absconding · Loss of Pay; typeless balance may read Current 1/0 → After Approval 0/0 (OI-364); no balance changed while unresolved');
    // 1. Filter Unapproved › open
    const dlg = await ensureUnapproved(page);
    // 2. Details, balance, buttons
    const t = await textOf(dlg);
    const buttons = await actionButtons(dlg);
    // 3. Leave Balance unchanged (no type charged)
    await signIn(page, 'employee');
    const b = await readBalances(page);
    actual(`Unapproved review: ${t.slice(0, 400)}. Buttons ${buttons.join(', ')}. Balances ${JSON.stringify(b)}.`);
    expect(buttons).toEqual(expect.arrayContaining(['Not a Leave', 'Approve', 'Absconding', 'Loss of Pay']));
    expect(t).toMatch(/Reason/);
    expect(t).toMatch(/Unapproved/);
  });
});

