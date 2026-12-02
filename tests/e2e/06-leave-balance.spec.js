// ------------------------------------------------------------------
// E2E — Leave › Leave Balance and View Leave (E2E-LV-058…072), approved 29-Nov-2026
// (Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md § Part: Leave; manual C04_Leave LEV-P-02, -T1, -T2, -M1).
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

let TYPE = ''; let TYPE2 = '';   // two leave types the Run-as Employee holds a balance in: the organisation's own (Test Data "Leave type" / "Second leave type", else found / created) - never a fixed name (2-Dec-2026)
useTenantLeaveTypes(test, 2, ([t, t2]) => { TYPE = t; TYPE2 = t2; });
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

/** Leave Balance › Admin View with an employee chosen in the Employee Name (US13: Employee) picker. */
async function balanceFor(page, who = NAME()) {
  await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
  await page.getByRole('button', { name: 'Switch to Admin View' }).click();
  await pause(page, 2000);
  const picker = page.getByRole('combobox').first();
  await picker.click();
  await page.keyboard.type(who.split(' ')[0]);
  await pause(page, 1500);
  await page.locator('[cmdk-item], [role=option]').filter({ hasText: who }).first().click();
  await pause(page, 3000);
}

/** The "x to y of n" caption on the page, or ''. */
async function caption(page) { return ((await mainText(page)).match(/\d+ to \d+ of \d+/) || [''])[0]; }

/** Sum of the Leave Balance column on the page (balances of all listed types). */
async function balanceSum(page) {
  return Object.values(await readRowsHere(page)).reduce((s, v) => s + v.balance, 0);
}

/** Rows of the Leave Balance table currently shown, without navigating. */
async function readRowsHere(page) {
  const h = await tableHeaders(page);
  const col = (re) => h.findIndex((x) => re.test(x));
  const [ti, ai, bi] = [col(/^Total/i), col(/Applied/i), col(/^Leave Balance|^Balance/i)];
  const rows = await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())));
  const map = {};
  for (const c of rows) if (c[0] && !/No data/i.test(c[0])) map[c[0]] = { total: Number(c[ti]), applied: Number(c[ai]), balance: Number(c[bi]) };
  return map;
}

test.describe('E2E › Leave › Leave Balance', () => {
  test.slow();

  // ======================= LEV-P-02 Leave Balance =======================

  test('E2E-LV-058 Leave Balance page and User View @e2e @leave @prod-safe', async ({ page }) => {
    expected('Route /app/leave/leavebalance; breadcrumb Leave › Leave Balance; tooltip "View your remaining leave balances across all leave types"; User View with own types; columns Leave Type, Total Leave, Leaves Applied, Leave Balance, View Leave; no sorting; Switch to Admin View for Admin; View Leave opens Leaves');
    await signIn(page, 'admin');
    // 1–2. Open; route, breadcrumb, heading, tooltip
    await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
    const url = page.url();
    const t = await mainText(page);
    await page.getByRole('heading', { name: /Leave Balance/ }).first().locator('xpath=following::*[name()="svg"][1]').hover().catch(() => {});
    const tip = await page.getByText('View your remaining leave balances across all leave types').first().isVisible().catch(() => false);
    // 3. Columns
    const h = await tableHeaders(page);
    const sortable = await page.locator('thead th svg, thead [aria-sort]').count();
    const toAdmin = await page.getByRole('button', { name: 'Switch to Admin View' }).isVisible().catch(() => false);
    // 4. View Leave
    await page.getByRole('button', { name: /View Leave/i }).first().click().catch(() => page.getByText('View Leave').nth(1).click());
    const leaves = await page.locator('[role=dialog]').filter({ hasText: 'Leaves' }).count();
    actual(`URL ${url}; tooltip ${tip}; headers ${h.join(' | ')}; sort icons ${sortable}; Switch to Admin View ${toAdmin}; Leaves dialog ${leaves}.`);
    expect(url).toContain('/app/leave/leavebalance');
    expect(t).toMatch(/Leave\s*›?\s*Leave Balance/);
    expect(tip).toBe(true);
    expect(h).toEqual(['Leave Type', 'Total Leave', 'Leaves Applied', 'Leave Balance', 'View Leave']);
    expect(sortable).toBe(0);
    expect(toAdmin).toBe(true);
    expect(leaves).toBeGreaterThan(0);
  });

  test('E2E-LV-059 Paging and page size not remembered @e2e @leave @prod-safe', async ({ page }) => {
    expected('Caption e.g. 1 to 10 of 20; previous link absent on page 1; options 10, 20, 30 default 10; after reload or view switch back to 10');
    await signIn(page, 'admin');
    await balanceFor(page);
    // 1. Caption and Show
    const c1 = await caption(page);
    const n = Number(c1.split(' of ')[1] || 0);
    const prev = await page.getByRole('button', { name: /previous page/i }).isVisible().catch(() => false);
    // 2. Next page (where there are >10 types)
    let c2 = 'only one page';
    if (n > 10) { await page.getByRole('button', { name: /Go to next page|next page/i }).first().click(); await pause(page, 2000); c2 = await caption(page); }
    // 3. Show options; 20 then 30
    await page.getByRole('combobox').last().click();
    const options = (await page.locator('[role=option], [cmdk-item]').allInnerTexts()).map((x) => x.trim());
    await page.locator('[role=option], [cmdk-item]').filter({ hasText: /^30$/ }).first().click().catch(() => {});
    await pause(page, 1500);
    // 4. Reload; Show back to 10
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 3000);
    await balanceFor(page);
    const showAfter = (await page.getByRole('combobox').last().innerText().catch(() => '')).trim();
    actual(`Caption ${c1}; previous on page 1 ${prev}; page 2 ${c2}; options ${options.join(', ')}; Show after reload ${showAfter}.`);
    expect(c1).toMatch(/^1 to \d+ of \d+$/);
    expect(prev).toBe(false);
    expect(options).toEqual(expect.arrayContaining(['10', '20', '30']));
    expect(showAfter).toBe('10');
    if (n > 10) expect(c2).toMatch(/^11 to \d+ of \d+$/);
  });

  test('E2E-LV-060 Employee role: own types, no Admin View @e2e @leave @prod-safe', async ({ page }) => {
    expected('Own types only incl. system Casual Leave and Sick Leave (12 each); no Switch to Admin View, employee selector, date filter, search or sort; caption e.g. 1 to 3 of 3');
    await signIn(page, 'employee');
    const rows = await readBalances(page);
    const toAdmin = await page.getByRole('button', { name: 'Switch to Admin View' }).count();
    const controls = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input[placeholder*="Search" i], :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) [role=combobox]:not(:has-text("10"))').count();
    const c = await caption(page);
    actual(`Types ${JSON.stringify(rows)}; Switch to Admin View ${toAdmin}; search/selectors ${controls}; caption ${c}.`);
    expect(Object.keys(rows)).toEqual(expect.arrayContaining(['Casual Leave', 'Sick Leave']));
    expect(rows['Casual Leave'].total).toBe(12);
    expect(rows['Sick Leave'].total).toBe(12);
    expect(toAdmin).toBe(0);
    expect(c).toMatch(new RegExp(`of ${Object.keys(rows).length}$`));
  });

  test('E2E-LV-061 Admin View: choose an employee @e2e @leave @prod-safe', async ({ page }) => {
    expected('Only the Employee Name picker, no table, until chosen; case-insensitive substring search; no match → "No data"; then her types with balances and View Leave; selection not kept after switching views (US13: picker "Employee"; disabled employees listed — E4)');
    await signIn(page, 'admin');
    await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
    // 1–2. Switch; before choosing
    await page.getByRole('button', { name: 'Switch to Admin View' }).click(); await pause(page, 2000);
    const label = await mainText(page);
    const tableBefore = await page.locator('tbody tr').count();
    // 3. "neer"
    const picker = page.getByRole('combobox').first();
    await picker.click(); await page.keyboard.type('neer'); await pause(page, 1500);
    const hits = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).map((x) => x.trim());
    // 4. No match
    await page.keyboard.press('Control+A'); await page.keyboard.type('QA Auto zzz'); await pause(page, 1500);
    const none = await textOf(page.locator('[cmdk-list], [role=listbox]').first());
    await page.keyboard.press('Escape');
    // 5. Choose the Run-as employee
    await balanceFor(page);
    const rows = await readRowsHere(page);
    const viewLeave = await page.getByText('View Leave').count();
    // 6. Switch and back
    await page.getByRole('button', { name: 'Switch to User View' }).click(); await pause(page, 1500);
    await page.getByRole('button', { name: 'Switch to Admin View' }).click(); await pause(page, 2000);
    const kept = await page.locator('tbody tr').filter({ hasText: /Leave/ }).count();
    actual(`Picker label: ${envKey === 'us13' ? 'Employee' : 'Employee Name'} present ${/Employee/.test(label)}; table rows before ${tableBefore}; "neer" → ${hits.join(', ')}; no match "${none}"; rows ${JSON.stringify(rows)}; View Leave ${viewLeave}; rows after switching back ${kept}.`);
    expect(label).toMatch(envKey === 'us13' ? /Employee/ : /Employee Name/);
    expect(tableBefore).toBe(0);
    expect(hits.some((x) => NAME_RE().test(x))).toBe(true);
    expect(none).toMatch(/No data/i);
    expect(Object.keys(rows).length).toBeGreaterThan(0);
    expect(viewLeave).toBeGreaterThan(0);
    expect(kept).toBe(0);
  });

  test('E2E-LV-062 Sort Leave Type and paging under sort @e2e @leave @prod-safe', async ({ page }) => {
    expected('Sorted alphabetically ascending (lower-case after upper-case). Known: with sort active the caption changes but rows do not; re-selecting page size restores paging (OI-374)');
    await signIn(page, 'admin');
    await balanceFor(page);
    // 1. Sort Leave Type
    await page.locator('thead th').filter({ hasText: 'Leave Type' }).first().click(); await pause(page, 1500);
    const names = Object.keys(await readRowsHere(page));
    const sorted = [...names].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    // 2. Page 2 under sort (where > 10 types)
    const n = Number((await caption(page)).split(' of ')[1] || 0);
    let p2 = 'one page only';
    if (n > 10) {
      const before = (await tableRows(page)).join('|');
      await page.getByRole('button', { name: /next page/i }).first().click(); await pause(page, 2000);
      p2 = `${await caption(page)}; rows changed ${(await tableRows(page)).join('|') !== before}`;
    }
    actual(`Sorted names ${names.join(', ')}; page 2 under sort: ${p2} (OI-374 recorded).`);
    expect(names).toEqual(sorted);
  });

  test('E2E-LV-063 Leaves Applied and Leave Balance arithmetic @e2e @leave', async ({ page }) => {
    expected('Applied = Pending + Approved + LOP; Rejected / Cancelled add 0; Balance = Total − Applied (e.g. 12 / 1.5 / 10.5 after step 2; LOP adds 1)');
    test.setTimeout(30 * 60_000);
    const type = TYPE2;
    await signIn(page, 'employee');
    const b0 = (await readBalances(page))[type];
    const steps = [];
    const snap = async (label) => { await signIn(page, 'employee'); steps.push([label, (await readBalances(page))[type]]); };
    // 1. 1 day approved
    await leaveWith(page, 'Approve', { type, reason: 'QA Auto arithmetic approved' }); await snap('approved 1');
    // 2. 0.5 day pending
    await leaveWith(page, null, { type, half: 'First Half', reason: 'QA Auto arithmetic half' }); await snap('pending 0.5');
    // 3. 3 cancelled, 1 rejected
    for (let i = 0; i < 3; i++) await leaveWith(page, 'Cancel', { type, reason: `QA Auto arithmetic cancel ${i + 1}` });
    await leaveWith(page, 'Reject', { type, reason: 'QA Auto arithmetic reject' }); await snap('cancel ×3 + reject');
    // 4. 1 day LOP
    await leaveWith(page, 'Loss of Pay', { type, reason: 'QA Auto arithmetic LOP' }); await snap('LOP 1');
    actual(`Start ${JSON.stringify(b0)}; ${steps.map(([l, v]) => `${l}: ${v.total}/${v.applied}/${v.balance}`).join('; ')}.`);
    const want = [1, 1.5, 1.5, 2.5];
    steps.forEach(([l, v], i) => {
      expect(v.applied, l).toBe(b0.applied + want[i]);
      expect(v.balance, l).toBe(v.total - v.applied);
    });
  });

  test('E2E-LV-064 Applied leave counts at once, future credits excluded @e2e @leave', async ({ page }) => {
    expected('e.g. 10 / 1 / 9 without waiting for approval; no future credit added');
    await signIn(page, 'employee');
    const before = (await readBalances(page))[TYPE];
    const r = await applyLeave(page, { reason: 'QA Auto counts at once' });
    const after = (await readBalances(page))[TYPE];
    actual(`"${r.message}"; ${JSON.stringify(before)} → ${JSON.stringify(after)}.`);
    expect(after.total).toBe(before.total);
    expect(after.applied).toBe(before.applied + 1);
    expect(after.balance).toBe(before.balance - 1);
  });

  test('E2E-LV-065 Balance = Ledger today = Available Leave @e2e @leave', async ({ page }) => {
    expected('Leave Balance, Leave Ledger as of today and Available Leave on Apply Leave are equal (3.9.4 differed — E2-C4-29)');
    test.skip(envKey !== 'us3', 'US3 only: Leave Ledger.');
    await signIn(page, 'employee');
    const bal = (await readBalances(page))[TYPE].balance;
    const apply = new ApplyLeavePage(page); await apply.open(); await apply.chooseType(TYPE); await pause(page, 1500);
    const avail = Number(((await mainText(page)).match(/Available Leave[^\d-]*(-?\d+(\.\d+)?)/i) || [])[1] ?? NaN);
    await signIn(page, 'admin');
    await openMenu(page, 'Organization', 'Leave Policy');
    await page.getByText('Leave Ledger').first().click().catch(() => {}); await pause(page, 3000);
    const box = page.getByRole('combobox').first();
    await box.click().catch(() => {}); await page.keyboard.type(NAME().split(' ')[0]); await pause(page, 1500);
    await page.locator('[cmdk-item], [role=option]').filter({ hasText: NAME() }).first().click().catch(() => {});
    await pause(page, 3000);
    const ledgerText = await mainText(page);
    const ledger = Number((ledgerText.match(new RegExp(`${TYPE}[^]*?Balance[^\\d-]*(-?\\d+(\\.\\d+)?)`, 'i')) || [])[1] ?? NaN);
    actual(`Leave Balance ${bal}; Available Leave ${avail}; Ledger ${ledger}.`);
    stillPresent(bal !== ledger || bal !== avail, 'E2-C4-29 (balance figures differ)');
    expect(avail).toBe(bal);
    expect(ledger).toBe(bal);
  });

  test('E2E-LV-066 New type and new employee appear at once @e2e @leave', async ({ page }) => {
    needsYes('E2E-LV-066', 'leave policy change (new QA Auto Basic type) + creating a QA Auto employee (welcome mail to temp-mail)');
    expected('Type shows 10 / 0 / 10 in the same session; new employee has Casual 12 and Sick 12 at once (3.9.4 needed 11–30 min, E2-C4-07)');
    const type = testData('E2E_LV_NEW_TYPE', `name of a QA Auto Basic type (10 days) just created and applicable to ${NAME()}`);
    const newEmp = testData('E2E_NEW_EMPLOYEE_NAME', 'name of a QA Auto employee just created in your organisation (temp-mail)');
    await signIn(page, 'admin');
    // 2. Leave Balance for the Run-as employee
    await balanceFor(page);
    const rows = await readRowsHere(page);
    // 4. New employee's balance
    await balanceFor(page, newEmp);
    const emp = await readRowsHere(page);
    actual(`${NAME()} ${type}: ${JSON.stringify(rows[type])}; ${newEmp}: ${JSON.stringify(emp)}.`);
    stillPresent(!rows[type] || !emp['Casual Leave'], 'E2-C4-07 (balances appear late)');
    expect(rows[type]).toEqual({ total: 10, applied: 0, balance: 10 });
    expect(emp['Casual Leave']?.total).toBe(12);
    expect(emp['Sick Leave']?.total).toBe(12);
  });

  test('E2E-LV-067 Negative balance and ineligible types @e2e @leave', async ({ page }) => {
    expected('Leave Balance negative (e.g. -1); the non-applicable type is not listed');
    const type = testData('E2E_LV_ZERO_BALANCE_TYPE', `QA Auto type with Exceed Leave Balance = Allow and a small balance for ${NAME()}`);
    const other = testData('E2E_LV_NOT_APPLICABLE_TYPE', `a leave type not applicable to ${NAME()}`);
    await signIn(page, 'employee');
    const before = (await readBalances(page))[type];
    // 1. Apply more days than the balance
    let d = await freeDay(page); let e = d; for (let i = 0; i < Math.max(0, Math.ceil(before.balance)); ) { e = addDays(e, 1); if (isWeekday(e)) i++; }
    const r = await applyLeave(page, { type, date: d, end: e, reason: 'QA Auto negative balance' });
    // 2–3. Leave Balance; non-applicable type
    const after = await readBalances(page);
    actual(`"${r.message}"; ${type} ${JSON.stringify(before)} → ${JSON.stringify(after[type])}; types listed ${Object.keys(after).join(', ')}.`);
    expect(after[type].balance).toBeLessThan(0);
    expect(Object.keys(after)).not.toContain(other);
  });

  test('E2E-LV-068 No manual balance correction @e2e @leave @negative @prod-safe', async ({ page }) => {
    expected('No way to edit Total / Applied / Balance (not provided)');
    await signIn(page, 'admin');
    await balanceFor(page);
    const inputs = await page.locator('tbody input, tbody [contenteditable=true], tbody button:has-text("Edit")').count();
    await page.getByRole('button', { name: /View Leave/i }).first().click().catch(() => page.getByText('View Leave').nth(1).click());
    const dlgInputs = await dialog(page).locator('input, [contenteditable=true], button:has-text("Edit")').count();
    actual(`Editable controls in rows ${inputs}; in View Leave ${dlgInputs}.`);
    expect(inputs).toBe(0);
    expect(dlgInputs).toBe(0);
  });

  test('E2E-LV-069 Balance flows to Dashboard and Leave Report @e2e @leave @prod-safe', async ({ page }) => {
    expected('Dashboard Remaining Leave = sum of balances; Leave Report matrix cell "applied / balance" matches (DEP-263, DEP-264)');
    // 1. the Run-as employee's balances
    await signIn(page, 'employee');
    const rows = await readBalances(page);
    const sum = Object.values(rows).reduce((s, v) => s + v.balance, 0);
    // 2. Dashboard Remaining Leave
    await openMenu(page, null, 'Dashboard', '/app/dashboard');
    const remaining = Number(((await mainText(page)).match(/Remaining Leave[^\d-]*(-?\d+(\.\d+)?)/i) || [])[1] ?? NaN);
    // 3. Leave Report matrix
    await signIn(page, 'admin');
    await openMenu(page, 'Reports', 'Leave Report', '/app/reports/leavereport');
    const row = (await tableRows(page)).find((r) => r.includes(NAME())) || '';
    const cell = (row.match(new RegExp(`(-?[\\d.]+)\\s*/\\s*${String(rows[TYPE]?.balance).replace('.', '\\.')}`)) || [''])[0];
    actual(`Balances ${JSON.stringify(rows)} (sum ${sum}); Dashboard Remaining Leave ${remaining}; matrix row ${row.slice(0, 200)}.`);
    expect(remaining).toBe(sum);
    expect(cell).toMatch(new RegExp(`^${rows[TYPE].applied}\\s*/`));
  });

  test('E2E-LV-070 Time Machine: leave applied while travelled stays @e2e @leave', async ({ page }) => {
    needsYes('E2E-LV-070', 'Time Machine travel (applies to every organisation on US3; credits stay after OFF)');
    expected('Leave stays on the travelled-to date; credits and application remain (DEP-266)');
    test.skip(envKey !== 'us3', 'US3 only: Time Machine.');
    test.setTimeout(45 * 60_000);
    const { withTravel } = require('../../utils/timeTravel');
    let travelled = addDays(new Date(), 30); while (!isWeekday(travelled)) travelled = addDays(travelled, 1);
    let r = null;
    await signIn(page, 'admin');
    // 1–3. Travel forward, apply for the Run-as employee on the travelled date, switch travel off
    await withTravel(page, travelled, async () => {
      await signIn(page, 'employee');
      r = await applyLeave(page, { date: travelled, reason: 'QA Auto time machine' });
      await signIn(page, 'admin');
    });
    // 4. Leave Balance (allow ~8 min) and Leave Status
    await page.waitForTimeout(8 * 60_000);
    await signIn(page, 'employee');
    const bal = (await readBalances(page))[TYPE];
    const ls = new LeaveStatusPage(page); await ls.open();
    const row = (await ls.row(listFormat(travelled)).innerText().catch(() => '')).replace(/\s+/g, ' ');
    actual(`Apply during travel "${r?.message}"; after OFF: row ${row || 'missing'}; balance ${JSON.stringify(bal)}.`);
    expect(r?.message).toMatch(/submitted/i);
    expect(row).toContain(listFormat(travelled));
  });

  test('E2E-LV-071 Holiday added on an approved leave day @e2e @leave', async ({ page }) => {
    needsYes('E2E-LV-071', 'holiday policy change on a shared branch (QA Auto holiday added, then removed)');
    expected('Leave not refunded; still deducted');
    const day = testData('E2E_LV_QA_HOLIDAY_DATE', `the date (YYYY-MM-DD) on which a QA Auto holiday was added to ${NAME()}'s branch holiday policy, after an approved leave on it`);
    const D = new Date(`${day}T00:00:00`);
    await signIn(page, 'employee');
    const bal = (await readBalances(page))[TYPE];
    const ls = new LeaveStatusPage(page); await ls.open();
    const row = (await ls.row(listFormat(D)).innerText().catch(() => '')).replace(/\s+/g, ' ');
    test.skip(!/Approved/.test(row), `Test data: no approved leave on ${day}.`);
    actual(`Row ${row}; balance ${JSON.stringify(bal)}. Remove the QA Auto holiday afterwards (clean-up).`);
    require('../../utils/timeTravel').logCleanup(`Remove the QA Auto holiday on ${day} from ${employeeFact('BRANCH') || "the QA branch"}'s holiday policy (E2E-LV-071).`);
    expect(row).toMatch(/Approved/);
    expect(row).toMatch(/\b1\b/);
  });

  // ======================= LEV-P-02-M1 Leaves (View Leave) =======================

  test('E2E-LV-072 View Leave list of one type @e2e @leave @prod-safe', async ({ page }) => {
    expected('Title Leaves (no type name); columns Start Date, End Date (long dates), Status (LOP shows Approved, OI-376); ~10 rows visible, more scroll; empty type → "No data found!"; Done and Cancel both close');
    await signIn(page, 'admin');
    await balanceFor(page);
    const rows = await readRowsHere(page);
    const withLeave = Object.keys(rows).find((k) => rows[k].applied > 0);
    const empty = Object.keys(rows).find((k) => rows[k].applied === 0);
    test.skip(!withLeave, `Test data: ${NAME()} has no leave in any type.`);
    // 1–3. View Leave on the type with leave; Done
    await page.locator('tbody tr').filter({ hasText: withLeave }).first().getByText('View Leave').click();
    const dlg = dialog(page);
    const title = await textOf(dlg.locator('h2, [role=heading]').first());
    const h = await dlg.locator('thead th').allInnerTexts();
    const statuses = [...new Set((await dlg.locator('tbody tr').allInnerTexts()).map((r) => (r.match(/Pending|Approved|Rejected|Cancelled|LOP/) || ['?'])[0]))];
    await dlg.getByRole('button', { name: /^Done$/ }).click();
    const closedDone = !(await dlg.isVisible().catch(() => false));
    // 4. Empty type; Cancel
    let emptyText = 'no empty type'; let closedCancel = true;
    if (empty) {
      await page.locator('tbody tr').filter({ hasText: empty }).first().getByText('View Leave').click();
      emptyText = await textOf(dialog(page));
      await dialog(page).getByRole('button', { name: /^Cancel$/ }).click();
      closedCancel = !(await page.locator('[role=dialog]').count());
    }
    actual(`Title "${title}"; headers ${h.join(' | ')}; statuses ${statuses.join(', ')}; Done closed ${closedDone}; empty: ${emptyText.slice(0, 100)}; Cancel closed ${closedCancel}.`);
    expect(title).toBe('Leaves');
    expect(h.map((x) => x.trim())).toEqual(['Start Date', 'End Date', 'Status']);
    expect(statuses).not.toContain('LOP');
    expect(closedDone).toBe(true);
    if (empty) { expect(emptyText).toMatch(/No data found!/); expect(closedCancel).toBe(true); }
  });
});

