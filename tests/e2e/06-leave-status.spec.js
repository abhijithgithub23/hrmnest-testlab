// ------------------------------------------------------------------
// E2E — Leave › Leave Status (E2E-LV-001…024), approved 29-Nov-2026
// (Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md § Part: Leave; manual C04_Leave
// LEV-P-01, -T1, -T2, -M1). Added, not yet run.
// Admin = your organisation's Admin (Owner = HR = Admin for now), Employee = the Run-as employee. Writes are QA-named
// leaves for the Run-as employee only. Extra logins / users come from .env (E2E_*) and skip as "Test data"
// until they exist. Cases with "needs yes" run only when RUN_YES lists their ID (or "all").
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, tableHeaders, tableRows, needsYes, startToasts, toastTexts, choose, dialog } = require('../../utils/sanity');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { ApplyLeavePage, LeaveStatusPage } = require('../../pages/LeavePages');
const { addDays, isWeekday, listFormat } = require('../../utils/datePicker');
const { employeeFact, envKey, needEmployee } = require('../../config/environments');
const { readState, saveState } = require('../../utils/runState');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)

let TYPE = '';   // a leave type the Run-as Employee holds a balance in: the organisation's own (Test Data "Leave type", else found / created) - never a fixed name (2-Dec-2026)
useTenantLeaveTypes(test, 1, ([t]) => { TYPE = t; });
/** The Run-as employee's name; skips the test as a test-data issue when it is missing. */
const NAME = () => needEmployee('NAME');
/** The Run-as employee's first name (searches use one word) and a case-insensitive RegExp for it. */
const FIRST = () => NAME().split(/\s+/)[0];
const NAME_RE = () => new RegExp(FIRST().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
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

// ======================= LEV-P-01 Leave Status =======================

test.describe('E2E › Leave › Leave Status', () => {
  test.slow();

  test('E2E-LV-001 Leave menu, route and Leave Status header @e2e @leave @prod-safe', async ({ page }) => {
    expected('Items Leave Status, Leave Balance, Apply Leave, Leave Calendar (same for Employee); route /app/leave/leavestatus; breadcrumb Leave › Leave Status; heading ⓘ tooltip "Track the status of your leave requests" (not keyboard-reachable — note only); table shown; opens in User View');
    const order = {};
    for (const who of ['admin', 'employee']) {
      await signIn(page, who);
      // 1–2. Expand Leave and read the item order
      const nav = page.locator('nav, aside').first();
      await nav.getByRole('button', { name: /^\s*Leave\s*$/i }).first().click().catch(() => {});
      await page.waitForTimeout(800);
      const items = (await nav.getByRole('link').allInnerTexts()).map((t) => t.trim()).filter((t) => /^Leave (Status|Balance|Calendar)$|^Apply Leave$/.test(t));
      order[who] = items;
    }
    // 3–4. Admin: open Leave Status; URL, breadcrumb, heading
    await signIn(page, 'admin');
    await openMenu(page, 'Leave', 'Leave Status', '/app/leave/leavestatus');
    const url = page.url();
    const text = await mainText(page);
    // 5. Hover the ⓘ icon
    const icon = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) svg').first();
    await page.getByRole('heading', { name: /Leave Status/ }).first().locator('xpath=following::*[name()="svg"][1]').hover().catch(() => icon.hover().catch(() => {}));
    const tip = await page.getByText('Track the status of your leave requests').first().isVisible().catch(() => false);
    // 6. Tab to the icon (recorded only)
    await page.keyboard.press('Tab');
    const focused = await page.evaluate(() => document.activeElement?.outerHTML?.slice(0, 80) || '');
    const userView = await page.getByRole('button', { name: 'Switch to Admin View' }).isVisible().catch(() => false);
    actual(`Order admin: ${order.admin.join(', ')}; employee: ${order.employee.join(', ')}. URL ${url}. Tooltip ${tip ? 'shown' : 'NOT shown'}. Tab focus: ${focused}. User View: ${userView}.`);
    const want = ['Leave Status', 'Leave Balance', 'Apply Leave', 'Leave Calendar'];
    expect(order.admin).toEqual(want);
    expect(order.employee).toEqual(want);
    expect(url).toContain('/app/leave/leavestatus');
    expect(text).toMatch(/Leave\s*›?\s*Leave Status/);
    expect(tip).toBe(true);
    expect(await page.locator('table').count()).toBeGreaterThan(0);
    expect(userView).toBe(true);
  });

  test('E2E-LV-002 User View ⇄ Admin View toggle @e2e @leave @prod-safe', async ({ page }) => {
    expected('Label switches; Admin View adds filter icon, name search, bulk bar, checkboxes, Employee ID column; User View removes them; after reload opens in User View');
    await signIn(page, 'admin');
    const ls = new LeaveStatusPage(page);
    await ls.open();
    const userHeaders = await tableHeaders(page);
    // 2. Switch to Admin View and compare
    await ls.switchToAdmin.click(); await pause(page, 2500);
    const adminHeaders = await tableHeaders(page);
    const adminBits = {
      search: await ls.search.isVisible().catch(() => false),
      bulk: await page.getByRole('button', { name: /^Approve$/ }).first().isVisible().catch(() => false),
      checkboxes: await page.locator('tbody [role=checkbox], tbody input[type=checkbox]').count(),
      toUser: await page.getByRole('button', { name: 'Switch to User View' }).isVisible().catch(() => false),
    };
    // 4. Back to User View
    await page.getByRole('button', { name: 'Switch to User View' }).click(); await pause(page, 2000);
    const backHeaders = await tableHeaders(page);
    const searchBack = await ls.search.isVisible().catch(() => false);
    // 5. Admin View again, reload
    await ls.switchToAdmin.click(); await pause(page, 1500);
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const afterReload = await ls.switchToAdmin.isVisible().catch(() => false);
    actual(`User headers: ${userHeaders.join(' | ')}. Admin headers: ${adminHeaders.join(' | ')}. Admin bits ${JSON.stringify(adminBits)}. Back: ${backHeaders.join(' | ')}, search ${searchBack}. After reload User View: ${afterReload}.`);
    expect(adminBits.toUser).toBe(true);
    expect(adminHeaders.join(' ')).toMatch(/Employee ID/);
    expect(userHeaders.join(' ')).not.toMatch(/Employee ID/);
    expect(adminBits.search).toBe(true);
    expect(adminBits.bulk).toBe(true);
    expect(backHeaders.join(' ')).not.toMatch(/Employee ID/);
    expect(searchBack).toBe(false);
    expect(afterReload).toBe(true);
  });

  test('E2E-LV-003 Empty state @e2e @leave @prod-safe', async ({ page }) => {
    expected('Table shows "No data found!"; no range caption, pager or Show');
    // 2. Admin View, filter that matches nothing (QA type name that has no records + Absconding)
    await signIn(page, 'admin');
    await openAdminView(page, { search: 'QA Auto zzz' });
    const adminText = await mainText(page);
    const adminPager = /\d+ to \d+ of \d+/.test(adminText);
    // 1. QA employee with no leave (optional login)
    let empText = 'not checked (E2E_EMPTY_EMPLOYEE_USER not set)';
    if (process.env.E2E_EMPTY_EMPLOYEE_USER) {
      await signInAs(page, 'E2E_EMPTY_EMPLOYEE', 'QA employee with no leave applications');
      await new LeaveStatusPage(page).open();
      empText = await mainText(page);
    }
    actual(`Admin no-match: "${adminText.match(/No data found!?/)?.[0] || 'no empty text'}", pager ${adminPager}. Employee: ${empText.slice(0, 200)}.`);
    expect(adminText).toMatch(/No data found!/);
    expect(adminPager).toBe(false);
    if (process.env.E2E_EMPTY_EMPLOYEE_USER) expect(empText).toMatch(/No data found!/);
  });

  test('E2E-LV-004 Paging and page size @e2e @leave @prod-safe', async ({ page }) => {
    expected('Default 10; caption 1 to 10 of N then 11 to 20 of N; options 10 / 30 (US13 3.9.0; others OI-352); with 30 the pager hidden when N ≤ 30');
    await signIn(page, 'admin');
    await openAdminView(page, { search: null });
    await filterStatuses(page, ['Approved', 'Rejected', 'Cancelled']);
    // 1. Default Show and caption
    const cap1 = ((await mainText(page)).match(/\d+ to \d+ of \d+/) || [''])[0];
    const n = Number(cap1.split(' of ')[1] || 0);
    test.skip(n <= 10, `Test data: only ${n} rows for Approved + Rejected + Cancelled (needs > 10).`);
    const rows1 = (await tableRows(page)).join('|');
    // 2. Page 2
    await page.getByRole('button', { name: /^2$/ }).first().click().catch(() => page.getByText('2', { exact: true }).last().click());
    await pause(page, 2500);
    const cap2 = ((await mainText(page)).match(/\d+ to \d+ of \d+/) || [''])[0];
    const rows2 = (await tableRows(page)).join('|');
    // 3–4. Show options, choose 30
    await page.getByRole('combobox').last().click();
    const options = (await page.locator('[role=option], [cmdk-item]').allInnerTexts()).map((t) => t.trim());
    await page.locator('[role=option], [cmdk-item]').filter({ hasText: /^30$/ }).first().click().catch(() => {});
    await pause(page, 2500);
    const count30 = (await tableRows(page)).length;
    const pagerVisible = await page.getByRole('button', { name: /^2$/ }).isVisible().catch(() => false);
    actual(`Caption ${cap1} → ${cap2}; page rows changed ${rows1 !== rows2}; options ${options.join(', ')}; rows with 30: ${count30}; pager visible ${pagerVisible} (N=${n}).`);
    expect(cap1).toMatch(/^1 to 10 of \d+$/);
    expect(cap2).toMatch(/^11 to \d+ of \d+$/);
    expect(rows1).not.toBe(rows2);
    expect(options).toEqual(expect.arrayContaining(['10', '30']));
    expect(count30).toBeLessThanOrEqual(30);
    if (n <= 30) expect(pagerVisible).toBe(false);
  });

  test('E2E-LV-005 A pending leave never expires, escalates or auto-decides @e2e @leave @negative', async ({ page }) => {
    expected('Still Pending; no expiry, escalation, reminder or automatic decision; no extra approval level');
    test.setTimeout(20 * 60_000);
    // 1. Admin View › Apply Leave: a past-dated 1-day leave for the Run-as employee (made once, then re-checked on later runs)
    await signIn(page, 'admin');
    const state = readState('e2e-leave-stale');
    let date = state.date ? new Date(state.date) : null;
    if (!date) {
      date = addDays(new Date(), -3);
      while (!isWeekday(date)) date = addDays(date, -1);
      const apply = new ApplyLeavePage(page);
      await apply.open();
      await page.getByRole('button', { name: 'Switch to Admin View' }).click(); await pause(page, 1500);
      await choose(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^Employee/i, NAME());
      await apply.chooseType(TYPE); await apply.chooseDates(date);
      await apply.reason.fill('QA Auto stale pending');
      const m = await startToasts(page); await apply.submit();
      const msg = await toastTexts(page, m, 30_000, /submitted|error|already/i);
      test.skip(!/submitted/i.test(msg), `Test data: could not create the stale pending leave ("${msg}").`);
      saveState('e2e-leave-stale', { date: date.toISOString(), madeOn: new Date().toISOString() });
      test.info().annotations.push({ type: 'Created data', description: `${TYPE} ${listFormat(date)} for ${NAME()} ("QA Auto stale pending") — leave undecided, re-check on later runs` });
    }
    const ageDays = Math.floor((Date.now() - new Date(readState('e2e-leave-stale').madeOn || Date.now()).getTime()) / 86_400_000);
    // 2–3. Re-open Admin View (all statuses) and the bell
    await openAdminView(page, { allStatuses: true });
    const row = (await new LeaveStatusPage(page).row(listFormat(date)).innerText().catch(() => '')).replace(/\s+/g, ' ');
    await page.locator('header').getByRole('button').filter({ has: page.locator('svg') }).last().click().catch(() => {});
    const bell = (await page.locator('[role=dialog], [data-radix-popper-content-wrapper]').last().innerText().catch(() => '')).replace(/\s+/g, ' ');
    actual(`Row (${ageDays} day(s) old): ${row || 'not found'}. Bell: ${bell.slice(0, 200)}.`);
    test.skip(ageDays < 1, 'Re-check on a later run: the leave must stay undecided for at least 1 day.');
    expect(row).toMatch(/Pending/);
    expect(row).not.toMatch(/Approved|Rejected|Cancelled|Expired|Escalat/);
    expect(bell).not.toMatch(/escalat|expired|reminder/i);
  });

  test('E2E-LV-006 A pending application cannot be edited @e2e @leave @negative', async ({ page }) => {
    expected('No edit control anywhere; change only as "Leave Cancelled Successfully" then a new application "Leave submitted"');
    // Precondition: a QA pending leave for the Run-as employee
    await signIn(page, 'employee');
    const r = await applyLeave(page, { reason: 'QA Auto no-edit' });
    // 1–2. Admin opens the review; look for edit controls
    await signIn(page, 'admin');
    const dlg = await openReview(page, r.date);
    const editable = await dlg.locator('input:not([type=checkbox]):not([disabled]), [role=combobox], button:has-text("Edit")').count();
    // 3. Cancel › confirm
    const cancel = await act(page, dlg, 'Cancel');
    // 4. Apply again with the corrected dates
    await signIn(page, 'employee');
    const again = await applyLeave(page, { reason: 'QA Auto corrected' });
    actual(`Editable controls in review: ${editable}. Cancel: "${cancel}". New application: "${again.message}".`);
    expect(editable).toBe(0);
    expect(cancel).toMatch(/Leave Cancelled Successfully/i);
    expect(again.message).toMatch(/Leave submitted/i);
  });

  // ======================= LEV-P-01-T1 User View =======================

  test('E2E-LV-007 User View columns, rows and formats @e2e @leave @prod-safe', async ({ page }) => {
    expected('Columns Employee Name, Leave Type, No of Leaves, Leave Start Date, Leave End Date, Leave Status; own rows only incl. Cancelled/Rejected; dates like "Wed Nov 18 2026"; half day 0.5; no filter/search/bulk; Admin View puts Leave Type and No of Leaves after the dates');
    await signIn(page, 'admin');
    const ls = new LeaveStatusPage(page);
    await ls.open();
    // 2. Column order
    const h = await tableHeaders(page);
    // 3. Rows and dates
    const rows = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    test.skip(!rows.length, 'Test data: the Admin has no own leave applications.');
    const names = new Set(rows.map((r) => r.split(/ (Casual|Sick|Earned|Annual|QA|LOP)/)[0]));
    const datesOk = rows.every((r) => /[A-Z][a-z]{2} [A-Z][a-z]{2} \d{2} \d{4}/.test(r));
    const noAdminBits = !(await ls.search.isVisible().catch(() => false)) && !(await page.locator('tbody [role=checkbox]').count());
    // 4. Admin View column order
    await ls.switchToAdmin.click(); await pause(page, 2500);
    const ah = await tableHeaders(page);
    const pos = (arr, re) => arr.findIndex((x) => re.test(x));
    actual(`User headers: ${h.join(' | ')}. Names: ${[...names].join(', ')}. JS-date format on every row: ${datesOk}. No admin controls: ${noAdminBits}. Admin headers: ${ah.join(' | ')}.`);
    expect(h).toEqual(['Employee Name', 'Leave Type', 'No of Leaves', 'Leave Start Date', 'Leave End Date', 'Leave Status']);
    expect(names.size).toBe(1);
    expect(datesOk).toBe(true);
    expect(noAdminBits).toBe(true);
    expect(pos(ah, /Leave Type/)).toBeGreaterThan(pos(ah, /Leave End Date/));
    expect(pos(ah, /No of Leaves/)).toBeGreaterThan(pos(ah, /Leave End Date/));
  });

  test('E2E-LV-008 Employee role sees User View only @e2e @leave @prod-safe', async ({ page }) => {
    expected('No Switch to Admin View on Leave Status, Leave Balance, Apply Leave; no Employee picker; own-row detail opens read-only with close only (intended cancel — E2E-LV-009)');
    await signIn(page, 'employee');
    const seen = {};
    for (const [item, url] of [['Leave Status', '/app/leave/leavestatus'], ['Leave Balance', '/app/leave/leavebalance'], ['Apply Leave', '/app/leave/applyleave']]) {
      await openMenu(page, 'Leave', item, url);
      seen[item] = await page.getByRole('button', { name: 'Switch to Admin View' }).isVisible().catch(() => false);
    }
    const picker = await page.locator('label').filter({ hasText: /^\s*Employee\s*\*?\s*$/ }).count();
    // 4. Click an own row
    await new LeaveStatusPage(page).open();
    const row = page.locator('tbody tr').filter({ hasNotText: /No data/i }).first();
    test.skip(!(await row.count()), `Test data: ${NAME()} has no own leave.`);
    await row.click();
    const dlg = dialog(page);
    await dlg.waitFor({ timeout: 15_000 }).catch(() => {});
    const buttons = (await dlg.getByRole('button').allInnerTexts()).map((t) => t.trim()).filter(Boolean);
    actual(`Switch to Admin View shown: ${JSON.stringify(seen)}; Employee picker labels: ${picker}; own-row buttons: ${buttons.join(', ') || 'none'}.`);
    expect(Object.values(seen)).toEqual([false, false, false]);
    expect(picker).toBe(0);
    expect(buttons.filter((b) => /Approve|Reject|Loss of Pay/i.test(b))).toEqual([]);
  });

  test('E2E-LV-009 Employee cancels their own leave @e2e @leave', async ({ page }) => {
    expected('Intended: Cancel offered on an approved leave before it starts, whole leave only → Cancelled, days returned; no Cancel on the started leave; pending own leave cancellable (OI-361). Currently: read-only, no Cancel (E2-C4-05)');
    // Precondition: approved future leave for the Run-as employee
    await signIn(page, 'employee');
    const r = await applyLeave(page, { reason: 'QA Auto own cancel' });
    await signIn(page, 'admin');
    await act(page, await openReview(page, r.date), 'Approve');
    // 1–2. Employee opens it and looks for Cancel
    await signIn(page, 'employee');
    const before = (await readBalances(page))[TYPE];
    const ls = new LeaveStatusPage(page); await ls.open();
    await ls.row(listFormat(r.date)).click();
    const dlg = dialog(page); await dlg.waitFor().catch(() => {});
    const hasCancel = await dlg.getByRole('button', { name: /^Cancel$/ }).count();
    let msg = ''; let after = before;
    if (hasCancel) { msg = await act(page, dlg, 'Cancel'); after = (await readBalances(page))[TYPE]; }
    // 4. Pending own leave
    const p = await applyLeave(page, { reason: 'QA Auto own pending' });
    await ls.open(); await ls.row(listFormat(p.date)).click();
    const pendingCancel = await dialog(page).getByRole('button', { name: /^Cancel$/ }).count();
    actual(`Approved future leave: Cancel ${hasCancel ? 'offered' : 'NOT offered'} "${msg}"; balance ${JSON.stringify(before)} → ${JSON.stringify(after)}. Pending own leave Cancel: ${pendingCancel ? 'yes' : 'no'} (OI-361, record).`);
    stillPresent(!hasCancel, 'E2-C4-05 (employee cannot cancel own leave)');
    expect(hasCancel).toBeGreaterThan(0);
    expect(msg).toMatch(/Cancelled Successfully/i);
    expect(after.balance).toBe(before.balance + 1);
  });

  test('E2E-LV-010 Supervisor sees Sub rows and approves @e2e @leave', async ({ page }) => {
    needsYes('E2E-LV-010', `set a QA Auto supervisor as ${NAME()}'s Supervisor on the QA employee record`);
    expected('Supervisor sees own rows plus the employee row tagged Sub; Review offers Reject / Approve only; "Leave Approved Successfully"; Approved for the supervisor but still Pending for the admin until HR acts');
    testData('E2E_SUPERVISOR_USER', `QA Auto supervisor login linked as ${NAME()}'s Supervisor`);
    // 1. The Run-as employee applies
    await signIn(page, 'employee');
    const r = await applyLeave(page, { reason: 'QA Auto supervisor step' });
    // 2–4. Supervisor: row tagged Sub, open, approve
    await signInAs(page, 'E2E_SUPERVISOR', 'QA Auto supervisor');
    const ls = new LeaveStatusPage(page); await ls.open();
    const row = ls.row(listFormat(r.date), NAME());
    const rowText = (await row.innerText().catch(() => '')).replace(/\s+/g, ' ');
    await row.click();
    const dlg = dialog(page);
    const buttons = (await dlg.getByRole('button').allInnerTexts()).map((t) => t.trim()).filter((t) => /^(Reject|Approve|Cancel|Loss of Pay)$/i.test(t));
    const msg = await act(page, dlg, 'Approve');
    await ls.open();
    const supRow = (await ls.row(listFormat(r.date), NAME()).innerText().catch(() => '')).replace(/\s+/g, ' ');
    // 5. Admin View (Pending)
    await signIn(page, 'admin');
    await openAdminView(page);
    const adminRow = (await new LeaveStatusPage(page).row(listFormat(r.date)).innerText().catch(() => '')).replace(/\s+/g, ' ');
    actual(`Supervisor row: ${rowText}; buttons ${buttons.join(', ')}; "${msg}"; supervisor after: ${supRow}; admin: ${adminRow || 'not in Pending list'}.`);
    expect(rowText).toMatch(/\bSub\b/);
    expect(buttons.sort()).toEqual(['Approve', 'Reject']);
    expect(msg).toMatch(/Leave Approved Successfully/i);
    expect(supRow).toMatch(/Approved/);
    expect(adminRow).toMatch(/Pending/);
  });

  test('E2E-LV-011 Person Responsible sees a PR row and approves @e2e @leave', async ({ page }) => {
    needsYes('E2E-LV-011', 'approval-level change on a QA Auto leave type (PR band) plus a second QA employee as PR');
    expected('Row tagged PR; dialog offers Reject / Approve only, no Affected Shifts; after approval moves to HR and stays Pending for the admin');
    const type = testData('E2E_LV_PR_TYPE', `QA Auto leave type whose approval band uses Person Responsible, applicable to ${NAME()}`);
    const colleague = testData('E2E_SECOND_EMPLOYEE_NAME', 'name of the second QA employee (the PR)');
    testData('E2E_SECOND_EMPLOYEE_USER', 'second QA employee login');
    // 1. The Run-as employee applies naming the colleague as PR
    await signIn(page, 'employee');
    const date = await freeDay(page);
    const apply = new ApplyLeavePage(page); await apply.open();
    await apply.chooseType(type); await apply.chooseDates(date);
    await choose(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /Person responsible/i, colleague).catch(() => {});
    await apply.reason.fill('QA Auto PR step');
    const m = await startToasts(page); await apply.submit();
    const sub = await toastTexts(page, m, 30_000, /submitted|error|required/i);
    // 2–4. Colleague opens the PR row and approves
    await signInAs(page, 'E2E_SECOND_EMPLOYEE', 'second QA employee');
    const ls = new LeaveStatusPage(page); await ls.open();
    const row = ls.row(listFormat(date), NAME());
    const rowText = (await row.innerText().catch(() => '')).replace(/\s+/g, ' ');
    await row.click();
    const dlg = dialog(page);
    const buttons = (await dlg.getByRole('button').allInnerTexts()).map((t) => t.trim()).filter((t) => /^(Reject|Approve|Cancel|Loss of Pay)$/i.test(t));
    const affected = await dlg.getByText(/Affected Shifts/i).count();
    const msg = await act(page, dlg, 'Approve');
    // 5. Admin check
    await signIn(page, 'admin');
    await openAdminView(page);
    const adminRow = (await new LeaveStatusPage(page).row(listFormat(date)).innerText().catch(() => '')).replace(/\s+/g, ' ');
    actual(`Apply "${sub}"; PR row ${rowText}; buttons ${buttons.join(', ')}; Affected Shifts ${affected}; "${msg}"; admin ${adminRow || 'not in Pending'}.`);
    expect(rowText).toMatch(/\bPR\b/);
    expect(buttons.sort()).toEqual(['Approve', 'Reject']);
    expect(affected).toBe(0);
    expect(adminRow).toMatch(/Pending/);
  });

  // ======================= LEV-P-01-T2 Admin View =======================

  test('E2E-LV-012 Admin View layout and default Pending list @e2e @leave @prod-safe', async ({ page }) => {
    expected('Search by Name and Press Enter in header bar; Cancel/Reject/Approve disabled until a row is ticked; filter dot for Pending; only Pending rows; columns select-all, Employee ID, Employee Name, Leave Start Date, Leave End Date, Leave Type, No of Leaves, Leave Status; horizontal scroll at 1440 px; Switch to User View shown');
    await page.setViewportSize({ width: 1440, height: 900 });
    await signIn(page, 'admin');
    const ls = await openAdminView(page, { search: null });
    const search = await page.getByPlaceholder('Search by Name and Press Enter').isVisible().catch(() => false);
    const disabled = [];
    for (const b of ['Cancel', 'Reject', 'Approve']) disabled.push(await page.getByRole('button', { name: new RegExp(`^${b}$`) }).first().isDisabled().catch(() => false));
    const h = await tableHeaders(page);
    const rows = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    const nonPending = rows.filter((r) => !/Pending/.test(r));
    const scrolls = await page.locator('table').first().evaluate((t) => { const p = t.parentElement; return p.scrollWidth > p.clientWidth; }).catch(() => false);
    const toUser = await page.getByRole('button', { name: 'Switch to User View' }).isVisible().catch(() => false);
    actual(`Search ${search}; disabled ${disabled}; headers ${h.join(' | ')}; rows ${rows.length}, non-Pending ${nonPending.length}; horizontal scroll ${scrolls}; Switch to User View ${toUser}.`);
    expect(search).toBe(true);
    expect(disabled).toEqual([true, true, true]);
    expect(h.filter((x) => x)).toEqual(expect.arrayContaining(['Employee ID', 'Employee Name', 'Leave Start Date', 'Leave End Date', 'Leave Type', 'No of Leaves', 'Leave Status']));
    expect(h.findIndex((x) => /Employee ID/.test(x))).toBeLessThan(h.findIndex((x) => /Leave Start Date/.test(x)));
    expect(nonPending).toEqual([]);
    expect(scrolls).toBe(true);
    expect(toUser).toBe(true);
    void ls;
  });

  test('E2E-LV-013 Search by name @e2e @leave @prod-safe', async ({ page }) => {
    expected('Only the Run-as employee\'s rows; "No data found!" for no match; clearing restores the list');
    await signIn(page, 'admin');
    const ls = await openAdminView(page, { search: null, allStatuses: true });
    const all = (await tableRows(page)).length;
    // 1. The Run-as employee (first name)
    await ls.search.fill(FIRST()); await ls.search.press('Enter'); await pause(page, 2500);
    const rows = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    // 2. No match
    await ls.search.fill('QA Auto zzz'); await ls.search.press('Enter'); await pause(page, 2500);
    const none = await mainText(page);
    // 3. Clear
    await ls.search.fill(''); await ls.search.press('Enter'); await pause(page, 2500);
    const restored = (await tableRows(page)).length;
    actual(`All ${all}; ${FIRST()} rows ${rows.length} (others: ${rows.filter((r) => !NAME_RE().test(r)).length}); no match "${none.match(/No data found!?/)?.[0] || 'missing'}"; restored ${restored}.`);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.filter((r) => !NAME_RE().test(r))).toEqual([]);
    expect(none).toMatch(/No data found!/);
    expect(restored).toBe(all);
  });

  test('E2E-LV-014 Sort by Employee ID / Employee Name @e2e @leave @prod-safe', async ({ page }) => {
    expected('Rows sort ascending, then descending, on each column; other columns unchanged');
    await signIn(page, 'admin');
    await openAdminView(page, { search: null, allStatuses: true });
    const results = {};
    for (const col of ['Employee ID', 'Employee Name']) {
      const h = await tableHeaders(page);
      const i = h.findIndex((x) => x.startsWith(col));
      const read = async () => page.locator('tbody tr').evaluateAll((rs, idx) => rs.map((r) => (r.querySelectorAll('td')[idx]?.innerText || '').trim()), i);
      const header = page.locator('thead th').filter({ hasText: col }).first();
      await header.click(); await pause(page, 2000); const asc = await read();
      await header.click(); await pause(page, 2000); const desc = await read();
      results[col] = { asc, desc };
    }
    test.skip(results['Employee Name'].asc.length < 3, 'Test data: fewer than 3 rows in Admin View.');
    const sorted = (a, dir) => a.every((v, k) => k === 0 || (dir * a[k - 1].localeCompare(v, undefined, { numeric: true, sensitivity: 'base' })) <= 0);
    actual(Object.entries(results).map(([c, v]) => `${c}: asc ${v.asc.slice(0, 4).join(', ')}… desc ${v.desc.slice(0, 4).join(', ')}…`).join(' / '));
    for (const c of Object.keys(results)) {
      expect(sorted(results[c].asc, 1), `${c} ascending`).toBe(true);
      expect(sorted(results[c].desc, -1), `${c} descending`).toBe(true);
    }
  });

  test('E2E-LV-015 Row selection and the Approved-row rule @e2e @leave @prod-safe', async ({ page }) => {
    expected('Ticking enables the three bulk buttons, unticking disables them; select-all ticks every tickable row; Approved rows have no checkbox (OI-412)');
    await signIn(page, 'admin');
    await openAdminView(page, { search: null });
    await filterStatuses(page, ['Pending', 'Approved']);
    const box = page.locator('tbody tr').filter({ hasText: /Pending/ }).first().locator('[role=checkbox], input[type=checkbox]').first();
    test.skip(!(await box.count()), 'Test data: no Pending row to tick.');
    const approveBtn = page.getByRole('button', { name: /^Approve$/ }).first();
    // 1–2. Tick / untick
    await box.click(); const onTick = !(await approveBtn.isDisabled());
    await box.click(); const onUntick = await approveBtn.isDisabled();
    // 3. Select-all
    await page.locator('thead [role=checkbox], thead input[type=checkbox]').first().click();
    const ticked = await page.locator('tbody [role=checkbox][data-state=checked], tbody input[type=checkbox]:checked').count();
    const tickable = await page.locator('tbody [role=checkbox], tbody input[type=checkbox]').count();
    // 4. Approved rows
    const approvedBoxes = await page.locator('tbody tr').filter({ hasText: /Approved/ }).locator('[role=checkbox], input[type=checkbox]').count();
    actual(`Enabled on tick ${onTick}; disabled on untick ${onUntick}; select-all ${ticked}/${tickable}; checkboxes on Approved rows ${approvedBoxes}.`);
    expect(onTick).toBe(true);
    expect(onUntick).toBe(true);
    expect(ticked).toBe(tickable);
    expect(approvedBoxes).toBe(0);
  });

  test('E2E-LV-016 LOP and engine-record display in the list @e2e @leave @prod-safe', async ({ page }) => {
    expected('LOP row: type name plus an LOP tag, status Approved. Unapproved row: Leave Type "-"');
    await signIn(page, 'admin');
    await openAdminView(page, { search: null });
    // 1–2. Loss of pay
    await filterStatuses(page, ['Loss of pay']);
    const lop = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    test.skip(!lop.length, 'Test data: no LOP record (made by E2E-LV-047).');
    // 3. Unapproved
    await filterStatuses(page, ['Unapproved']);
    const un = await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())));
    const h = await tableHeaders(page);
    const ti = h.findIndex((x) => /Leave Type/.test(x));
    const unTypes = un.filter((c) => c.length > 2).map((c) => c[ti]);
    actual(`LOP rows: ${lop.slice(0, 3).join(' / ')}. Unapproved Leave Type cells: ${unTypes.slice(0, 5).join(', ') || 'none'}.`);
    expect(lop[0]).toMatch(/LOP/);
    expect(lop[0]).toMatch(/Approved/);
    if (unTypes.length) expect(unTypes.every((t) => t === '-')).toBe(true);
  });

  test('E2E-LV-017 Admin / HR approves outside the configured chain @e2e @leave', async ({ page }) => {
    needsYes('E2E-LV-017', `supervisor link on the QA employee ${NAME()}`);
    expected('Approved without a warning; chain overridden and final; the supervisor can no longer act');
    testData('E2E_SUPERVISOR_USER', `QA Auto supervisor login linked as ${NAME()}'s Supervisor`);
    await signIn(page, 'employee');
    const r = await applyLeave(page, { reason: 'QA Auto admin override' });
    // 1–2. Admin approves while the supervisor step is open
    await signIn(page, 'admin');
    const dlg = await openReview(page, r.date);
    await dlg.getByRole('button', { name: /^Approve$/ }).first().click();
    const confirmText = (await page.locator('[role=dialog], [role=alertdialog]').last().innerText()).replace(/\s+/g, ' ');
    const mark = await startToasts(page);
    await page.locator('[role=dialog], [role=alertdialog]').last().getByRole('button', { name: /^Approve$/ }).last().click();
    const msg = await toastTexts(page, mark, 30_000, /Approved|error/i);
    // 3. Supervisor opens their list
    await signInAs(page, 'E2E_SUPERVISOR', 'QA Auto supervisor');
    const ls = new LeaveStatusPage(page); await ls.open();
    await ls.row(listFormat(r.date), NAME()).click().catch(() => {});
    const supButtons = (await dialog(page).getByRole('button').allInnerTexts().catch(() => [])).map((t) => t.trim()).filter((t) => /^(Approve|Reject)$/.test(t));
    actual(`Confirm: ${confirmText}; "${msg}"; supervisor buttons afterwards: ${supButtons.join(', ') || 'none'}.`);
    expect(confirmText).not.toMatch(/warning|supervisor/i);
    expect(msg).toMatch(/Approved Successfully/i);
    expect(supButtons).toEqual([]);
  });

  // ======================= LEV-P-01-M1 Filter panel =======================

  test('E2E-LV-018 Filter panel fields and option lists @e2e @leave @prod-safe', async ({ page }) => {
    expected('Fields Leave Type, Leave Status (Pending preset), Branch, Employee, (+ Leave Start/End Date where present), Apply Filters; statuses exactly the 8; Leave Type / Branch / Employee list the organisation\'s values');
    await signIn(page, 'admin');
    await openAdminView(page, { search: null });
    // 1–2. Open the panel, list the fields
    const panel = await openFilter(page);
    const text = (await panel.innerText()).replace(/\s+/g, ' ');
    const lists = {};
    // 3. Open each list
    for (const f of ['Leave Status', 'Leave Type', 'Branch', 'Employee']) {
      await panel.locator('label').filter({ hasText: new RegExp(`^\\s*${f}`) }).first().locator('xpath=following::*[@role="combobox"][1]').click().catch(() => {});
      await page.waitForTimeout(800);
      lists[f] = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).map((t) => t.trim()).filter(Boolean);
      await page.keyboard.press('Escape');
    }
    const dates = /Leave Start Date/.test(text) && /Leave End Date/.test(text);
    actual(`Panel: ${text.slice(0, 300)}. Date fields ${dates ? 'present' : 'not present on this build'}. Lists: ${Object.entries(lists).map(([k, v]) => `${k}=${v.length} [${v.slice(0, 8).join(', ')}]`).join('; ')}.`);
    for (const f of ['Leave Type', 'Leave Status', 'Branch', 'Employee', 'Apply Filters']) expect(text).toContain(f);
    expect(text).toMatch(/Pending/);
    expect([...lists['Leave Status']].sort()).toEqual([...STATUSES].sort());
    expect(lists['Leave Type'].join(' ')).toMatch(/Casual Leave/);
    expect(lists['Branch'].length).toBeGreaterThan(0);
    expect(lists['Employee'].join(' ')).toMatch(NAME_RE());
  });

  test('E2E-LV-019 Leave Type / Branch / Employee filters @e2e @leave @prod-safe', async ({ page }) => {
    expected('Each filter returns only matching rows; the combination returns their intersection; indicator stays active; removing the chips restores the list');
    const branch = employeeFact('BRANCH');
    await signIn(page, 'admin');
    await openAdminView(page, { search: null, allStatuses: true });
    const all = (await tableRows(page)).length;
    const run = async (pairs) => {
      const panel = await openFilter(page);
      for (const [label, value] of pairs) await choose(panel, new RegExp(`^\\s*${label}`), value).catch(() => {});
      await panel.getByRole('button', { name: /Apply Filters?/i }).last().click();
      await pause(page, 2500);
      return (await tableRows(page)).filter((r) => !/No data/i.test(r));
    };
    const clear = async () => { await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 3000); await page.getByRole('button', { name: 'Switch to Admin View' }).click().catch(() => {}); await pause(page, 2000); await removePendingChip(page); };
    // 1. Leave Type
    const byType = await run([['Leave Type', TYPE]]);
    await clear();
    // 2. Branch
    const byBranch = branch ? await run([['Branch', branch]]) : null;
    await clear();
    // 3. Employee
    const byEmp = await run([['Employee', NAME()]]);
    // 4. Type + employee
    const both = await run([['Leave Type', TYPE]]);
    await clear();
    const restored = (await tableRows(page)).length;
    actual(`All ${all}; type ${byType.length}; branch ${byBranch ? byBranch.length : 'not checked (no <ENV>_EMPLOYEE_BRANCH)'}; employee ${byEmp.length}; type+employee ${both.length}; after clearing ${restored}.`);
    expect(byType.length).toBeGreaterThan(0);
    expect(byType.every((r) => r.includes(TYPE))).toBe(true);
    expect(byEmp.every((r) => r.includes(NAME()))).toBe(true);
    expect(both.every((r) => r.includes(TYPE) && r.includes(NAME()))).toBe(true);
    expect(both.length).toBeLessThanOrEqual(Math.min(byType.length, byEmp.length));
    expect(restored).toBe(all);
  });

  test('E2E-LV-020 Several statuses return their union; each status on its own @e2e @leave @prod-safe', async ({ page }) => {
    expected('Union of Approved and Rejected; each status returns only its records; on US3 Absconding / Unapproved / Loss of pay / Pending from Supervisor return none');
    await signIn(page, 'admin');
    await openAdminView(page, { search: null });
    // 1. Approved + Rejected
    await filterStatuses(page, ['Approved', 'Rejected']);
    const union = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    // 2. Each status alone
    const each = {};
    for (const s of STATUSES) {
      await filterStatuses(page, [s]);
      each[s] = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    }
    actual(`Approved+Rejected ${union.length}; ${Object.entries(each).map(([k, v]) => `${k} ${v.length}`).join(', ')}.`);
    expect(union.every((r) => /Approved|Rejected/.test(r))).toBe(true);
    for (const s of ['Approved', 'Rejected', 'Cancelled', 'Pending']) expect(each[s].every((r) => r.includes(s)), s).toBe(true);
    if (envKey === 'us3') for (const s of ['Absconding', 'Unapproved', 'Loss of pay', 'Pending from Supervisor']) expect(each[s].length, s).toBe(0);
  });

  test('E2E-LV-021 Leave Start / End Date range @e2e @leave @prod-safe', async ({ page }) => {
    expected('Only leaves inside the range; empty range → "No data found!" (record "not present on this build" when the fields are missing)');
    await signIn(page, 'admin');
    await openAdminView(page, { allStatuses: true });
    const first = page.locator('tbody tr').filter({ hasText: NAME() }).first();
    test.skip(!(await first.count()), `Test data: no leave for ${NAME()}.`);
    const d = new Date(((await first.innerText()).match(/[A-Z][a-z]{2} [A-Z][a-z]{2} \d{2} \d{4}/) || [])[0]);
    let panel = await openFilter(page);
    const has = await panel.getByText('Leave Start Date').count();
    if (!has) { actual('Leave Start / End Date: not present on this build.'); test.skip(true, 'Date range fields not present on this build (recorded).'); }
    const { pickDate } = require('../../utils/datePicker');
    const setRange = async (a, b) => {
      await pickDate(page, panel.locator('label').filter({ hasText: /Leave Start Date/ }).first().locator('xpath=following::button[1]'), a);
      await pickDate(page, panel.locator('label').filter({ hasText: /Leave End Date/ }).first().locator('xpath=following::button[1]'), b);
      await panel.getByRole('button', { name: /Apply Filters?/i }).last().click(); await pause(page, 2500);
    };
    // 1. Around a QA leave
    await setRange(addDays(d, -1), addDays(d, 1));
    const inRange = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    // 2. A range with no leave (far future)
    panel = await openFilter(page);
    await setRange(addDays(new Date(), 900), addDays(new Date(), 901));
    const empty = await mainText(page);
    actual(`Range around ${listFormat(d)}: ${inRange.length} row(s). Empty range: "${empty.match(/No data found!?/)?.[0] || 'no empty text'}".`);
    expect(inRange.length).toBeGreaterThan(0);
    expect(inRange.every((r) => { const m = r.match(/[A-Z][a-z]{2} [A-Z][a-z]{2} \d{2} \d{4}/); return m && Math.abs(new Date(m[0]) - d) <= 86_400_000 * 1.5; })).toBe(true);
    expect(empty).toMatch(/No data found!/);
  });

  test('E2E-LV-022 Approved row leaves the default view @e2e @leave', async ({ page }) => {
    expected('Row disappears from the default (Pending) list; after the filter change it is shown as Approved');
    await signIn(page, 'employee');
    const r = await applyLeave(page, { reason: 'QA Auto leaves default view' });
    // 1. Approve it
    await signIn(page, 'admin');
    const msg = await act(page, await openReview(page, r.date), 'Approve');
    // 2. Default list
    await openAdminView(page);
    const inDefault = await new LeaveStatusPage(page).row(listFormat(r.date)).count();
    // 3. Approved filter
    await filterStatuses(page, ['Approved']);
    const ls = new LeaveStatusPage(page);
    await ls.search.fill(NAME()); await ls.search.press('Enter'); await pause(page, 2500);
    const approvedRow = (await ls.row(listFormat(r.date)).innerText().catch(() => '')).replace(/\s+/g, ' ');
    actual(`"${msg}"; in default list ${inDefault}; under Approved: ${approvedRow || 'missing'}.`);
    expect(inDefault).toBe(0);
    expect(approvedRow).toMatch(/Approved/);
  });

  test('E2E-LV-023 Engine Unapproved records are hidden by default @e2e @leave @prod-safe', async ({ page }) => {
    expected('Default view shows none of them and gives no hint; the filter lists them with type "-"; count equals Dashboard Unapproved Leaves (This Year) (DEP-262; Production 3.7.10 0 vs 23, E2-C4-15)');
    test.skip(envKey === 'us3', 'US13 only: engine Unapproved records need an attendance policy (US13).');
    await signIn(page, 'admin');
    // 3a. Dashboard widget
    const dash = await mainText(page);
    const widget = Number((dash.match(/Unapproved Leaves[^\d]*(\d+)/i) || [])[1] ?? NaN);
    // 1. Default view
    await openAdminView(page, { search: null });
    const defaultUn = (await tableRows(page)).filter((r) => /Unapproved/.test(r)).length;
    // 2. Unapproved filter
    await filterStatuses(page, ['Unapproved']);
    const cap = (await mainText(page)).match(/\d+ to \d+ of (\d+)/);
    const rows = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    const count = cap ? Number(cap[1]) : rows.length;
    test.skip(!count, 'Test data: no engine Unapproved records on this server.');
    actual(`Default view Unapproved rows ${defaultUn}; filter count ${count}; dashboard widget ${widget}.`);
    expect(defaultUn).toBe(0);
    stillPresent(count !== widget, 'E2-C4-15 (dashboard Unapproved count differs)');
    expect(count).toBe(widget);
  });

  test('E2E-LV-024 Loss of pay vs Approved filter @e2e @leave @prod-safe', async ({ page }) => {
    expected('LOP record listed under Loss of pay but not under Approved alone (US3). US13: Loss of pay also returned other Approved records (E4; OI-355)');
    await signIn(page, 'admin');
    await openAdminView(page, { search: null });
    // 1. Loss of pay
    await filterStatuses(page, ['Loss of pay']);
    const lop = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    test.skip(!lop.some((r) => /LOP/.test(r)), 'Test data: no LOP record (E2E-LV-047).');
    // 2. Approved only
    await filterStatuses(page, ['Approved']);
    const appr = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    const lopInApproved = appr.filter((r) => /LOP/.test(r)).length;
    const nonLopInLop = lop.filter((r) => !/LOP/.test(r)).length;
    actual(`Loss of pay rows ${lop.length} (non-LOP ${nonLopInLop}); Approved rows ${appr.length} (LOP among them ${lopInApproved}).`);
    if (envKey === 'us3') {
      expect(lopInApproved).toBe(0);
      expect(nonLopInLop).toBe(0);
    } else {
      expect(lop.some((r) => /LOP/.test(r))).toBe(true);   // US13: union with other Approved is recorded (OI-355)
    }
  });
});
