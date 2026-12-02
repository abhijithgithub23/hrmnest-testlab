// ------------------------------------------------------------------
// E2E — Leave › Workflows WF-01 / WF-02 and notifications (E2E-LV-131…145), approved 29-Nov-2026
// (Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md § Part: Leave; manual C04_Leave C4.5.1 – C4.5.3).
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

/** Opens the bell; returns { text, unread }. */
async function openBell(page) {
  await page.locator('header button').filter({ has: page.locator('svg') }).last().click().catch(() => {});
  await pause(page, 1500);
  const text = await textOf(page.locator('[role=dialog], [data-radix-popper-content-wrapper]').last());
  return { text, unread: Number((text.match(/You have (\d+) unread notifications?/) || [])[1] ?? NaN) };
}
async function closeBell(page) { await page.keyboard.press('Escape').catch(() => {}); await page.waitForTimeout(500); }

/** Supervisor (or other extra login) opens their User View row of NAME's leave on `date`; returns the dialog or null. */
async function openAsOther(page, prefix, what, date) {
  await signInAs(page, prefix, what);
  const ls = new LeaveStatusPage(page); await ls.open();
  const row = ls.row(listFormat(date), NAME());
  if (!(await row.count())) return null;
  await row.click();
  const dlg = dialog(page); await waitOrGiveUp(dlg, 30_000);
  return dlg;
}

/** Admin View row text of NAME's leave on `date` under the given statuses. */
async function adminRow(page, date, statuses) {
  await adminList(page, statuses);
  return (await new LeaveStatusPage(page).row(listFormat(date)).innerText().catch(() => '')).replace(/\s+/g, ' ');
}

/** The branch's closing date while crossBranchMidnight runs (the branch is minutes before midnight). */
function branchToday(moved) {
  return new Date(new Date(Date.now() + (moved.offset || 0) * 60_000).toISOString().slice(0, 10) + 'T00:00:00');
}

/** One midnight run (US13) on NAME's branch; before(moved) acts on the closing day; check(day) polls after. */
async function engineRun(page, { before = async () => {}, check }) {
  test.skip(envKey !== 'us13', 'US13 only: the 12 AM engine (attendance policy).');
  test.setTimeout(75 * 60_000);
  let day = null;
  const { result } = await crossBranchMidnight(page, {
    branch: employeeFact('BRANCH'),
    signInAdmin: () => signIn(page, 'admin'),
    before: async (moved) => { day = branchToday(moved); await before(day); },
    check: async () => check(day),
  });
  return { day, result };
}

test.describe('E2E › Leave › Workflows', () => {
  test.slow();

  // ======================= C4.5.1 WF-01 Leave approval workflow =======================

  test('E2E-LV-131 Supervisor → HR chain @e2e @leave', async ({ page }) => {
    needsYes('E2E-LV-131', `supervisor link on the QA employee ${NAME()}`);
    expected('Before supervisor: intended "Pending from Supervisor" (not yet observed, OI-365); after supervisor: stays Pending (no part-approved status) until HR approves → Approved; PR not asked; approver notified at each step');
    testData('E2E_SUPERVISOR_USER', `QA Auto supervisor login linked as ${NAME()}'s Supervisor`);
    // 1. The Run-as employee applies
    const r = await leaveWith(page, null, { reason: 'QA Auto chain' });
    // 3a. Admin: Pending / Pending from Supervisor before
    await signIn(page, 'admin');
    const pfsBefore = await adminRow(page, r.date, ['Pending from Supervisor']);
    const pBefore = await adminRow(page, r.date, ['Pending']);
    // 2. Supervisor approves
    const sdlg = await openAsOther(page, 'E2E_SUPERVISOR', 'QA Auto supervisor', r.date);
    test.skip(!sdlg, 'Test data: the request did not reach the supervisor (Sub row missing).');
    const supBell = (await openBell(page)).text; await closeBell(page);
    const smsg = await act(page, dialog(page), 'Approve');
    // 3b. Admin after supervisor
    await signIn(page, 'admin');
    const pAfter = await adminRow(page, r.date, ['Pending']);
    const adminBell = (await openBell(page)).text; await closeBell(page);
    // 4. Admin approves
    const amsg = await act(page, await openReview(page, r.date), 'Approve');
    const final = await adminRow(page, r.date, ['Approved']);
    actual(`Before: Pending-from-Supervisor row "${pfsBefore || 'none'}", Pending row "${pBefore || 'none'}"; supervisor bell ${supBell.slice(0, 120)}; supervisor "${smsg}"; after supervisor "${pAfter}"; admin bell ${adminBell.slice(0, 120)}; HR "${amsg}"; final "${final}".`);
    expect(pAfter).toMatch(/Pending/);
    expect(pAfter).not.toMatch(/Approved/);
    expect(final).toMatch(/Approved/);
    expect(supBell).toMatch(/has applied for leave/);
    expect(pfsBefore, 'intended status before the supervisor acts (OI-365)').toMatch(/Pending from Supervisor/);
  });

  test('E2E-LV-132 No supervisor: PR → HR; PR rejection final @e2e @leave', async ({ page }) => {
    needsYes('E2E-LV-132', 'approval-level change on a QA Auto type (PR band) + a second QA employee as PR');
    expected('PR approves then HR approves → Approved; PR rejects with reason → Rejected, final, read-only, days returned; HR cannot approve it');
    const type = testData('E2E_LV_PR_TYPE', `QA Auto type whose approval band uses PR, applicable to ${NAME()} (no supervisor)`);
    const colleague = testData('E2E_SECOND_EMPLOYEE_NAME', 'second QA employee (PR)');
    testData('E2E_SECOND_EMPLOYEE_USER', 'second QA employee login');
    const applyWithPr = async (reason) => {
      await signIn(page, 'employee');
      const d = await freeDay(page);
      const apply = new ApplyLeavePage(page); await apply.open(); await apply.chooseType(type); await apply.chooseDates(d);
      await choose(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /Person responsible/i, colleague).catch(() => {});
      await apply.reason.fill(reason);
      const m = await startToasts(page); await apply.submit();
      await toastTexts(page, m, 30_000, /submitted|error/i);
      return d;
    };
    // 1. PR approves, HR approves
    const d1 = await applyWithPr('QA Auto PR then HR');
    await act(page, await openAsOther(page, 'E2E_SECOND_EMPLOYEE', 'second QA employee', d1), 'Approve');
    await signIn(page, 'admin');
    await act(page, await openReview(page, d1), 'Approve');
    const r1 = await adminRow(page, d1, ['Approved']);
    // 2. PR rejects
    await signIn(page, 'employee');
    const before = (await readBalances(page))[type];
    const d2 = await applyWithPr('QA Auto PR reject');
    const pdlg = await openAsOther(page, 'E2E_SECOND_EMPLOYEE', 'second QA employee', d2);
    const rmsg = await act(page, pdlg, 'Reject', { reason: 'QA Auto PR reject' });
    // 3. Admin opens the rejected record
    await signIn(page, 'admin');
    await adminList(page, ['Rejected']);
    await new LeaveStatusPage(page).row(listFormat(d2)).click().catch(() => {});
    const acts = await actionButtons(dialog(page));
    await signIn(page, 'employee');
    const after = (await readBalances(page))[type];
    actual(`PR→HR row "${r1}"; PR reject "${rmsg}"; admin actions on rejected ${acts.join(', ') || 'none'}; balance ${JSON.stringify(before)} → ${JSON.stringify(after)}.`);
    expect(r1).toMatch(/Approved/);
    expect(rmsg).toMatch(/Rejected/i);
    expect(acts.filter((a) => /^(Approve|Reject|Cancel|Loss of Pay)$/.test(a))).toEqual([]);
    expect(after.balance).toBe(before.balance);
  });

  test('E2E-LV-133 HR approves while Supervisor step pending @e2e @leave', async ({ page }) => {
    needsYes('E2E-LV-133', `supervisor link on the QA employee ${NAME()}`);
    expected('Approved with no warning; final; supervisor\'s step closed');
    testData('E2E_SUPERVISOR_USER', `QA Auto supervisor login linked as ${NAME()}'s Supervisor`);
    const r = await leaveWith(page, null, { reason: 'QA Auto HR first' });
    await signIn(page, 'admin');
    const msg = await act(page, await openReview(page, r.date), 'Approve');
    const row = await adminRow(page, r.date, ['Approved']);
    const sdlg = await openAsOther(page, 'E2E_SUPERVISOR', 'QA Auto supervisor', r.date);
    const sacts = sdlg ? (await actionButtons(sdlg)).filter((a) => /^(Approve|Reject)$/.test(a)) : [];
    actual(`HR "${msg}"; row "${row}"; supervisor actions afterwards ${sacts.join(', ') || 'none'}.`);
    expect(msg).toMatch(/Approved Successfully/i);
    expect(row).toMatch(/Approved/);
    expect(sacts).toEqual([]);
  });

  test('E2E-LV-134 Only approver Supervisor, employee has none @e2e @leave', async ({ page }) => {
    needsYes('E2E-LV-134', 'approval-level change on a QA Auto type (approver: Supervisor only)');
    expected('Request goes to HR / Admin and can be approved there');
    test.skip(envKey !== 'us3', 'US3 only: approval bands.');
    const type = testData('E2E_LV_SUPERVISOR_ONLY_TYPE', `QA Auto type whose only approver is Supervisor, applicable to ${NAME()} (no supervisor set)`);
    const r = await leaveWith(page, null, { type, reason: 'QA Auto supervisor-only' });
    await signIn(page, 'admin');
    const row = await adminRow(page, r.date, null);
    const msg = row ? await act(page, await openReview(page, r.date), 'Approve') : '';
    actual(`"${r.message}"; admin Pending row "${row || 'missing'}"; approve "${msg}".`);
    expect(row).toMatch(/Pending/);
    expect(msg).toMatch(/Approved Successfully/i);
  });

  test('E2E-LV-135 Reporting Manager changes mid-approval @e2e @leave', async ({ page }) => {
    needsYes('E2E-LV-135', `employee record change (${NAME()}'s Reporting Manager A → B)`);
    expected('Step moves to B (notified); A can no longer act; an already-approved step stays approved (DEP-277)');
    const date = new Date(`${testData('E2E_LV_RM_PENDING_DATE', `date (YYYY-MM-DD) of ${NAME()}'s leave that was pending with supervisor A when her Reporting Manager was changed to B`)}T00:00:00`);
    testData('E2E_SUPERVISOR_USER', 'supervisor A login'); testData('E2E_SUPERVISOR_B_USER', 'supervisor B login');
    // 2. A opens the request
    const a = await openAsOther(page, 'E2E_SUPERVISOR', 'supervisor A', date);
    const aActs = a ? (await actionButtons(a)).filter((x) => /^(Approve|Reject)$/.test(x)) : [];
    // 3. B opens bell and Leave Status
    await signInAs(page, 'E2E_SUPERVISOR_B', 'supervisor B');
    const bell = (await openBell(page)).text; await closeBell(page);
    const b = await openAsOther(page, 'E2E_SUPERVISOR_B', 'supervisor B', date);
    const bActs = b ? (await actionButtons(b)).filter((x) => /^(Approve|Reject)$/.test(x)) : [];
    // 4. Already-approved step (recorded when E2E_LV_RM_APPROVED_DATE is set)
    let kept = 'not checked (E2E_LV_RM_APPROVED_DATE not set)';
    if (process.env.E2E_LV_RM_APPROVED_DATE) { await signIn(page, 'admin'); kept = await textOf(await openReview(page, new Date(`${process.env.E2E_LV_RM_APPROVED_DATE}T00:00:00`), { allStatuses: true })); }
    actual(`A actions ${aActs.join(', ') || 'none'}; B bell ${bell.slice(0, 150)}; B actions ${bActs.join(', ') || 'none'}; earlier approved step: ${kept.slice(0, 150)}.`);
    expect(aActs).toEqual([]);
    expect(bActs.sort()).toEqual(['Approve', 'Reject']);
    expect(bell).toMatch(/has applied for leave|leave/i);
  });

  test('E2E-LV-136 Reporting Manager approves without an approve permission @e2e @leave', async ({ page }) => {
    needsYes('E2E-LV-136', 'role / supervisor change (supervisor without approve-leave permission)');
    expected('Approval accepted through the reporting relationship');
    testData('E2E_SUPERVISOR_NOPERM_USER', `QA Auto supervisor of ${NAME()} whose role has no approve-leave permission`);
    const r = await leaveWith(page, null, { reason: 'QA Auto RM no permission' });
    const dlg = await openAsOther(page, 'E2E_SUPERVISOR_NOPERM', 'supervisor without approve permission', r.date);
    test.skip(!dlg, 'Test data: the Sub row did not reach this supervisor.');
    const msg = await act(page, dlg, 'Approve');
    actual(`Supervisor approve "${msg}".`);
    expect(msg).toMatch(/Approved Successfully/i);
  });

  test('E2E-LV-137 Approval band by day count @e2e @leave', async ({ page }) => {
    needsYes('E2E-LV-137', 'approval-level change on a QA Auto type (0–2 days → Supervisor, 3+ → HR)');
    expected('1 day goes to Supervisor, 4 days to HR; builder hints "0 days and above", "Leave empty for and above", "(used in 1 rule)", at least one approver (where bands exist; 3.10.3 shows on/off only — E4)');
    test.skip(envKey !== 'us3', 'US3 only: approval bands.');
    const type = testData('E2E_LV_BAND_TYPE', `QA Auto type with bands 0–2 days → Supervisor, 3+ → HR, applicable to ${NAME()}`);
    testData('E2E_SUPERVISOR_USER', `QA Auto supervisor of ${NAME()}`);
    const one = await leaveWith(page, null, { type, reason: 'QA Auto band 1 day' });
    await signIn(page, 'employee');
    const d = await freeDay(page, { from: 40 });
    let e = d; for (let i = 1; i < 4; ) { e = addDays(e, 1); if (isWeekday(e)) i++; }
    await applyLeave(page, { type, date: d, end: e, reason: 'QA Auto band 4 days' });
    await signInAs(page, 'E2E_SUPERVISOR', 'QA Auto supervisor');
    const ls = new LeaveStatusPage(page); await ls.open();
    const supOne = await ls.row(listFormat(one.date), NAME()).count();
    const supFour = await ls.row(listFormat(d), NAME()).count();
    actual(`Supervisor sees 1-day ${supOne}, 4-day ${supFour}. Builder hints are recorded by hand (Leave Policy builder).`);
    expect(supOne).toBe(1);
    expect(supFour).toBe(0);
  });

  test('E2E-LV-138 Auto Approval @e2e @leave', async ({ page }) => {
    needsYes('E2E-LV-138', 'approval-level change on a QA Auto type (Auto Approval row)');
    expected('Status Approved at submit (OI-367); days counted');
    test.skip(envKey !== 'us3', 'US3 only: Auto Approval.');
    const type = testData('E2E_LV_AUTO_APPROVE_TYPE', `QA Auto type with an Auto Approval row, applicable to ${NAME()}`);
    await signIn(page, 'employee');
    const before = (await readBalances(page))[type];
    const r = await applyLeave(page, { type, reason: 'QA Auto auto approval' });
    const ls = new LeaveStatusPage(page); await ls.open();
    const row = (await ls.row(listFormat(r.date)).innerText().catch(() => '')).replace(/\s+/g, ' ');
    const after = (await readBalances(page))[type];
    actual(`"${r.message}"; row ${row}; ${JSON.stringify(before)} → ${JSON.stringify(after)}.`);
    expect(row).toMatch(/Approved/);
    expect(after.applied).toBe(before.applied + 1);
  });

  // ======================= C4.5.2 WF-02 Unapproved leave generation (US13, midnight) =======================

  test('E2E-LV-139 Missing punches become an Unapproved record at branch midnight @e2e @leave', async ({ page }) => {
    needsYes('E2E-LV-139', `branch time-zone move (midnight) of ${employeeFact('BRANCH') || 'the QA branch'}`);
    expected('Attendance "Missing punch"; Leave Status Unapproved, type "-", 1 day; no balance change');
    await signIn(page, 'employee');
    const before = await readBalances(page);
    // 1. Midnight with no punches on the closing working day
    const { day, result } = await engineRun(page, {
      before: async (d) => { test.skip(!isWeekday(d), 'The branch\'s closing day is not a working day; run again on a weekday.'); },
      check: async (d) => { const t = await adminRow(page, d, ['Unapproved']); return t || null; },
    });
    // 2. Attendance Status and Leave Status
    const att = new AttendanceStatusPage(page); await att.open();
    const arow = (await att.filter(day, NAME())).join(' ');
    await signIn(page, 'employee');
    const after = await readBalances(page);
    actual(`Closing day ${listFormat(day)}: Unapproved row "${result || 'none'}"; attendance "${arow}"; balances ${JSON.stringify(before)} → ${JSON.stringify(after)}.`);
    expect(result).toMatch(/Unapproved/);
    expect(result).toMatch(/\s-\s/);
    expect(result).toMatch(/\b1\b/);
    expect(arow).toMatch(/Missing punch/i);
    expect(after).toEqual(before);
  });

  test('E2E-LV-140 Half-day threshold and missing check-out @e2e @leave', async ({ page }) => {
    needsYes('E2E-LV-140', `branch time-zone move (midnight) of ${employeeFact('BRANCH') || 'the QA branch'} (one closing day per run)`);
    expected('D1 (hours between half and full) 0.5 "Half Day Present" stored Second Half; D2 (below half) 1 day; D3 (check-in only) Unapproved; D4 (First Half leave + short hours) 0.5 on the other half');
    // One closing day per run: E2E_LV_ENGINE_DAY = D3 (default, web check-in only) | D4 (First Half leave + check-in only)
    const mode = (process.env.E2E_LV_ENGINE_DAY || 'D3').toUpperCase();
    test.skip(!['D3', 'D4'].includes(mode), 'D1 / D2 need punches with chosen hours (attendance upload) — run them with E2E-LV-139-style manual punches; only D3 / D4 are automated.');
    const { day, result } = await engineRun(page, {
      before: async (d) => {
        test.skip(!isWeekday(d), 'The branch\'s closing day is not a working day.');
        await signIn(page, 'employee');
        if (mode === 'D4') await applyLeave(page, { date: d, half: 'First Half', reason: 'QA Auto engine D4' });
        const ci = new CheckInPage(page); await ci.open();
        if (await ci.checkInButton.isEnabled().catch(() => false)) await ci.press(ci.checkInButton);
        await signIn(page, 'admin');
      },
      check: async (d) => { const t = await adminRow(page, d, ['Unapproved']); return t || null; },
    });
    actual(`${mode} on ${listFormat(day)}: "${result || 'no Unapproved record'}".`);
    expect(result).toMatch(/Unapproved/);
    if (mode === 'D3') expect(result).toMatch(/\b1\b/);
    if (mode === 'D4') { expect(result).toMatch(/0\.5/); await signIn(page, 'admin'); expect(await textOf(await openFirst(page, ['Unapproved'], listFormat(day)))).toMatch(/Second Half/); }
  });

  test('E2E-LV-141 Engine skips days with any leave record; weekends @e2e @leave', async ({ page }) => {
    needsYes('E2E-LV-141', `branch time-zone move (midnight) of ${employeeFact('BRANCH') || 'the QA branch'}`);
    expected('No Unapproved for a day with a cancelled leave and no punches; none on weekends for weekend-policy holders; Sundays flagged for an employee without a weekend policy (record)');
    const { day, result } = await engineRun(page, {
      before: async (d) => {
        await signIn(page, 'employee');
        const r = await applyLeave(page, { date: d, reason: 'QA Auto engine cancelled' });
        await signIn(page, 'admin');
        if (/submitted/i.test(r.message)) await act(page, await openReview(page, d), 'Cancel');
      },
      check: async () => { await page.waitForTimeout(4 * 60_000); return 'checked'; },
    });
    await signIn(page, 'admin');
    const row = await adminRow(page, day, ['Unapproved']);
    actual(`Closing day ${listFormat(day)} (${isWeekday(day) ? 'weekday' : 'weekend'}) with a cancelled leave: Unapproved "${row || 'none'}" (${result}). Weekend / no-weekend-policy behaviour recorded only.`);
    expect(row).toBe('');
  });

  test('E2E-LV-142 Two meanings of "Unapproved" @e2e @leave', async ({ page }) => {
    needsYes('E2E-LV-142', `branch time-zone move (midnight) of ${employeeFact('BRANCH') || 'the QA branch'} when no engine record exists`);
    expected('Pending applied leave day: "Unapproved leave" in Attendance; engine day: "Missing punch"; Leave Status filter Unapproved returns only the engine record');
    // D7: engine record
    const dlg = await ensureUnapproved(page);
    const [dd, mm, yyyy] = (((await textOf(dlg)).match(/\d{2}\/\d{2}\/\d{4}/) || [''])[0]).split('/');
    const D7 = new Date(`${yyyy}-${mm}-${dd}T00:00:00`);
    // D6: pending applied leave today
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const p = await leaveWith(page, null, { date: today, reason: 'QA Auto pending today' });
    await signIn(page, 'admin');
    const att = new AttendanceStatusPage(page);
    await att.open(); const a6 = (await att.filter(today, NAME())).join(' ');
    await att.open(); const a7 = (await att.filter(D7, NAME())).join(' ');
    await adminList(page, ['Unapproved']);
    const un = (await tableRows(page)).filter((r) => r.includes(NAME()));
    const pendingListed = un.some((r) => r.includes(listFormat(today)));
    actual(`Pending today "${p.message}": attendance "${a6}"; engine ${listFormat(D7)}: "${a7}"; Unapproved filter rows ${un.length}, includes today's pending ${pendingListed}.`);
    expect(a6).toMatch(/Unapproved leave/i);
    expect(a7).toMatch(/Missing punch/i);
    expect(pendingListed).toBe(false);
  });

  test('E2E-LV-143 Later punches clear the record; backdated leave approved @e2e @leave', async ({ page }) => {
    needsYes('E2E-LV-143', `branch time-zone move (midnight) of ${employeeFact('BRANCH') || 'the QA branch'}`);
    expected('D9 (leave applied + approved after the record): label = leave type and the Unapproved record removed after the next run. D8 (punches uploaded later): record cleared (intended; uploads did not clear it, E2-C4-14, OI-410)');
    const dlg = await ensureUnapproved(page);
    const [dd, mm, yyyy] = (((await textOf(dlg)).match(/\d{2}\/\d{2}\/\d{4}/) || [''])[0]).split('/');
    const D9 = new Date(`${yyyy}-${mm}-${dd}T00:00:00`);
    // 2. Apply + approve a leave for D9
    const r = await leaveWith(page, 'Approve', { date: D9, reason: 'QA Auto backdated over Unapproved' });
    // 3. Next midnight
    const { result } = await engineRun(page, {
      check: async () => { const t = await adminRow(page, D9, ['Unapproved']); return t ? null : 'cleared'; },
    });
    const att = new AttendanceStatusPage(page); await att.open();
    const a9 = (await att.filter(D9, NAME())).join(' ');
    actual(`D9 ${listFormat(D9)}: leave "${r.message}"; after the run Unapproved ${result === 'cleared' ? 'removed' : 'still there'}; attendance "${a9}". D8 (upload) not automated here — retest by hand (E2-C4-14).`);
    expect(result).toBe('cleared');
    expect(a9).toContain(TYPE);
  });

  // ======================= C4.5.3 Leave notifications =======================

  test('E2E-LV-144 Bell notifications per event @e2e @notifications', async ({ page }) => {
    needsYes('E2E-LV-144', 'supervisor link + second QA employee (PR) for the notification chain');
    expected('Approver at each step notified ("<employee> has applied for leave", Leave Application; HR after supervisor); employee notified on approve / reject; approvers notified on cancel ("<employee> has cancelled a leave"); PR notified (US13: no bell, E2-C4-13)');
    testData('E2E_SUPERVISOR_USER', `QA Auto supervisor of ${NAME()}`);
    // 1. The Run-as employee applies (twice: one to approve, one to reject)
    const a = await leaveWith(page, null, { reason: 'QA Auto bell approve' });
    const b = await leaveWith(page, null, { reason: 'QA Auto bell reject' });
    // 2. Supervisor: bell, approve
    await signInAs(page, 'E2E_SUPERVISOR', 'QA Auto supervisor');
    const supBell = (await openBell(page)).text; await closeBell(page);
    const sd = await openAsOther(page, 'E2E_SUPERVISOR', 'QA Auto supervisor', a.date);
    if (sd) await act(page, sd, 'Approve');
    // 3. HR approves one, rejects the other
    await signIn(page, 'admin');
    const hrBell = (await openBell(page)).text; await closeBell(page);
    await act(page, await openReview(page, a.date), 'Approve');
    await act(page, await openReview(page, b.date), 'Reject', { reason: 'QA Auto bell reject' });
    // 4. Cancel the approved one
    await act(page, await openReview(page, a.date, { allStatuses: true }), 'Cancel');
    // 5. Bells
    await signIn(page, 'employee');
    const empBell = (await openBell(page)).text; await closeBell(page);
    await signInAs(page, 'E2E_SUPERVISOR', 'QA Auto supervisor');
    const supBell2 = (await openBell(page)).text; await closeBell(page);
    let prBell = 'not checked (E2E_SECOND_EMPLOYEE_USER not set)';
    if (process.env.E2E_SECOND_EMPLOYEE_USER) { await signInAs(page, 'E2E_SECOND_EMPLOYEE', 'second QA employee'); prBell = (await openBell(page)).text; }
    actual(`Supervisor bell ${supBell.slice(0, 150)}; HR bell ${hrBell.slice(0, 150)}; employee bell ${empBell.slice(0, 200)}; supervisor after cancel ${supBell2.slice(0, 150)}; PR bell ${prBell.slice(0, 120)}.`);
    expect(supBell).toMatch(/has applied for leave/);
    expect(hrBell).toMatch(/has applied for leave/);
    expect(empBell).toMatch(/approv/i);
    expect(empBell).toMatch(/reject/i);
    expect(supBell2).toMatch(/has cancelled a leave/);
  });

  test('E2E-LV-145 Opening a notification marks it read @e2e @notifications @prod-safe', async ({ page }) => {
    expected('Unread count −1; item read');
    await signIn(page, 'admin');
    // 1. Unread count
    const b1 = await openBell(page);
    test.skip(!(b1.unread > 0), 'Test data: no unread notification for the Admin.');
    // 2. Open an unread leave notification
    const pop = page.locator('[role=dialog], [data-radix-popper-content-wrapper]').last();
    const item = pop.getByText(/leave/i).first();
    const label = (await item.innerText().catch(() => '')).trim();
    await item.click(); await pause(page, 3000);
    await page.goto('/app/dashboard', { waitUntil: 'domcontentloaded' }).catch(() => {});
    await pause(page, 3000);
    const b2 = await openBell(page);
    actual(`Unread ${b1.unread} → ${b2.unread} after opening "${label.slice(0, 80)}".`);
    expect(b2.unread).toBe(b1.unread - 1);
  });
});

