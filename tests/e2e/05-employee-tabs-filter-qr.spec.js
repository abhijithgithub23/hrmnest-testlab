// ------------------------------------------------------------------
// E2E — Employee Profile › list tabs (Active / Notice Period / Disabled), Filter panel,
// Table view and Employee QR (E2E-EMP-014…028), approved 29-Nov-2026.
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md, "# Part: Employee Profile"
// (EMP-P-01-T1…T3, M1…M3). Manual: UserManual/Manual/C03_Employee_Management.md.
// Added only — not run. Employee writes only in the QA Auto organisation (qaAdmin).
// Status changes / downloads need the tester's yes; missing test data comes from .env E2E_* keys.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, needsYes, startToasts, toastTexts, tableHeaders, tableRows } = require('../../utils/sanity');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { ApplyLeavePage, LeaveStatusPage } = require('../../pages/LeavePages');
const { AllocationPage } = require('../../pages/ShiftPages');
const { envKey } = require('../../config/environments');
const { addDays } = require('../../utils/datePicker');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)
const TENANT = useTenantLeaveTypes(test);   // TENANT.leaveType: a leave type the Run-as Employee holds a balance in (Test Data "Leave type", else found / created)

const LIST = '/app/employeeprofile/activeemployee';

// ---------------- helpers (kept in this file: shared files are not edited) ----------------

const envVal = (k) => (process.env[k] || '').trim();
function needData(key, what) { const v = envVal(key); test.skip(!v, `Test data: ${what} (.env ${key}).`); return v; }

async function signInAs(page, key, what) {
  const user = envVal(`${key}_USER`); const pass = envVal(`${key}_PASSWORD`);
  test.skip(!user || !pass, `Test data: ${what} login (.env ${key}_USER / ${key}_PASSWORD).`);
  if (page.url().startsWith('http')) { await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {}); await page.context().clearCookies(); }
  const login = new LoginPage(page); await login.open(); await login.login(user, pass);
  await new DashboardPage(page).waitUntilLoaded();
}

const mainText = async (page) => (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).replace(/[ \t]+\n/g, '\n');

async function openList(page, tab = null) {
  await openMenu(page, 'Employee(?: Profile)?', 'Active Employees?', LIST);
  await expect(page.getByText('Active Employees').first()).toBeVisible({ timeout: 120_000 });
  await pause(page, 2500);
  if (tab) await selectTab(page, tab);
}
async function selectTab(page, tab) { await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(tab, { exact: true }).first().click(); await pause(page, 3000); }
async function pager(page) {
  const m = (await mainText(page)).match(/(\d+)\s*to\s*(\d+)\s*of\s*(\d+)/i);
  return m ? { from: +m[1], to: +m[2], total: +m[3] } : { from: null, to: null, total: null };
}
async function search(page, text) { await new EmployeeListPage(page).searchFor(text); await pause(page, 1500); }
const listed = async (page, name) => (await mainText(page)).includes(name);
function cardOf(page, name) { return page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(name, { exact: true }).first().locator('xpath=ancestor::div[3]'); }
const pencil = (card) => card.locator('[class*="pencil" i], [aria-label*="edit" i], button:has(svg)').last();
const qrIcon = (card) => card.locator('[class*="qr" i], [aria-label*="qr" i], button:has(svg)').first();

async function qaEmployee(page, n = 0, tab = null) {
  await openList(page, tab); await search(page, 'QA Auto');
  const names = [...new Set((await mainText(page)).split('\n').map((l) => l.trim()).filter((l) => /^QA Auto \S+/.test(l)))];
  test.skip(names.length <= n, `Test data: needs ${n + 1} "QA Auto" employee(s)${tab ? ` on ${tab}` : ''} in the QA organisation.`);
  return names[n];
}

/** The card / table view toggle on the list toolbar. */
function viewToggle(page) {
  return page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').locator('[aria-label*="view" i], [aria-label*="list" i], [aria-label*="grid" i], [title*="view" i]').first()
    .or(page.getByRole('button', { name: /Add Employee/ }).first().locator('xpath=preceding-sibling::*[1]')).first();
}
async function tableView(page) { if (!(await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) thead').count())) { await viewToggle(page).click(); await pause(page, 2500); } }
/** Value of a column in the table row of an employee. */
async function cellOf(page, name, column) {
  const heads = await tableHeaders(page); const i = heads.findIndex((h) => new RegExp(`^${column}`, 'i').test(h));
  const row = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').filter({ hasText: name }).first();
  return i < 0 ? '' : (await row.locator('td').nth(i).innerText().catch(() => '')).trim();
}

/** Opens the employee's Separation tab (pencil → Separation). */
async function openSeparation(page, name, tab = null) {
  await openList(page, tab); await search(page, name);
  await pencil(cardOf(page, name)).click();
  await page.waitForURL(/editemployee/, { timeout: 120_000 }).catch(() => {});
  await pause(page, 3000);
  await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText('Separation', { exact: true }).first().click();
  await pause(page, 1500);
}
/** Separation › option (Disable Employee / Enable / Activate Employee …) › Notes › Submit; returns the toast. */
async function separationAction(page, name, option, { notes = 'QA disable', tab = null } = {}) {
  await openSeparation(page, name, tab);
  await page.getByText(option, { exact: true }).first().click();
  const n = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) textarea').first();
  if (await n.isVisible().catch(() => false)) await n.fill(notes);
  const mark = await startToasts(page);
  await page.getByRole('button', { name: /^Submit$/ }).last().click();
  return toastTexts(page, mark, 60_000);
}

test.describe('E2E › Employee Profile › Tabs, Filter, Table view, QR', () => {
  test.slow();

  test('E2E-EMP-014 Active tab lists enabled employees only; status moves in and out @e2e @employee', async ({ page }) => {
    needsYes('E2E-EMP-014', 'disables and re-enables a QA Auto employee');
    expected('Step 2: every row "Enabled". After disable: employee leaves Active. After enable: employee is back on Active');
    await signIn(page, 'qaAdmin');
    const name = needData('E2E_TOGGLE_EMPLOYEE', 'an enabled QA Auto employee to disable / enable (e.g. "QA Auto Toggle")');
    // 1. Open Active  2. Table view, read Status
    await openList(page); await tableView(page);
    const heads = await tableHeaders(page); const si = heads.findIndex((h) => /^Status/i.test(h));
    const statuses = si < 0 ? [] : await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').evaluateAll((rows, i) => rows.map((r) => (r.children[i] || {}).innerText || ''), si);
    let off = ''; let on = ''; let afterOff = true; let afterOn = false;
    try {
      // 3. Disable  4. Re-open Active
      off = await separationAction(page, name, 'Disable Employee', { notes: 'QA disable' });
      await openList(page); await search(page, name); afterOff = await listed(page, name);
    } finally {
      // 5. Enable  6. Re-open Active
      on = await separationAction(page, name, 'Enable', { notes: 'QA enable', tab: 'Disabled' }).catch((e) => `enable failed: ${e.message.split('\n')[0]}`);
      await openList(page); await search(page, name); afterOn = await listed(page, name);
    }
    actual(`Status column values: ${[...new Set(statuses.map((s) => s.trim()))].join(', ') || 'not read'}; disable "${off || 'none'}" → on Active: ${afterOff}; enable "${on || 'none'}" → on Active: ${afterOn}.`);
    expect(statuses.length).toBeGreaterThan(0);
    for (const s of statuses) expect(s.trim()).toMatch(/^Enabled$/i);
    expect(afterOff).toBe(false);
    expect(afterOn).toBe(true);
  });

  test('E2E-EMP-015 Notice Period card shows the Separation Date @e2e @employee @prod-safe', async ({ page }) => {
    expected('Card as on Active plus "Separation Date dd-mm-yyyy" equal to the Termination Date entered; card opens View; pencil opens Edit');
    await signIn(page, 'qaAdmin');
    const name = needData('E2E_NOTICE_EMPLOYEE', 'a QA Auto employee on notice period (after E2E-EMP-117)');
    const entered = envVal('E2E_NOTICE_SEPARATION_DATE');   // dd-mm-yyyy, optional
    // 1. Open Notice Period  2. Read the card
    await openList(page, 'Notice Period'); await search(page, name);
    const card = (await cardOf(page, name).innerText().catch(() => '')).trim();
    const date = (card.match(/Separation Date\s*:?\s*(\S+)/i) || [])[1] || '';
    // 3. Click the card, then the pencil
    await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(name, { exact: true }).first().click();
    await page.waitForURL(/viewemployee/, { timeout: 120_000 }).catch(() => {});
    const view = page.url();
    await openList(page, 'Notice Period'); await search(page, name);
    await pencil(cardOf(page, name)).click();
    await page.waitForURL(/editemployee/, { timeout: 120_000 }).catch(() => {});
    actual(`Card: ${card.replace(/\n+/g, ' | ')}; Separation Date "${date}"${entered ? ` (entered ${entered})` : ''}; card → ${view}; pencil → ${page.url()}.`);
    expect(card).toMatch(/Department/); expect(card).toMatch(/Branch/);
    expect(date).toMatch(/^\d{2}-\d{2}-\d{4}$/);
    if (entered) expect(date).toBe(entered);
    expect(view).toMatch(/viewemployee/);
    expect(page.url()).toMatch(/editemployee/);
  });

  test('E2E-EMP-016 Old-format Separation Date display @e2e @employee @prod-safe', async ({ page }) => {
    expected('All dates show a valid dd-mm-yyyy; any "09-11-58433"-style year is logged as an observation for OI-460 (old data), not a new defect');
    await signIn(page, 'qaAdmin');
    // 1. Open Notice Period  2. Read Separation Dates of older records
    await openList(page, 'Notice Period');
    const dates = [...(await mainText(page)).matchAll(/Separation Date\s*:?\s*(\S+)/gi)].map((m) => m[1]);
    test.skip(!dates.length, 'Test data: no notice-period records on this server.');
    const old = dates.filter((d) => /^\d{2}-\d{2}-\d{5,}$/.test(d));
    const bad = dates.filter((d) => !/^\d{2}-\d{2}-\d{4}$/.test(d) && !old.includes(d));
    if (old.length) test.info().annotations.push({ type: 'Observation', description: `OI-460 old data: ${old.join(', ')}` });
    actual(`${dates.length} Separation Date(s): ${dates.join(', ')}; old-format (OI-460 observation): ${old.join(', ') || 'none'}; other invalid: ${bad.join(', ') || 'none'}.`);
    expect(bad).toEqual([]);
  });

  test('E2E-EMP-017 Notice-period employee applies leave as normal; accrual continues to Date of Exit @e2e @employee', async ({ page }) => {
    test.skip(envKey !== 'us3', 'US3 only: Leave in the QA Auto organisation is built on US3.');
    needsYes('E2E-EMP-017', 'termination + leave in the QA Auto organisation');
    expected('Leave applies and is approved as for an enabled employee; accrual continues until the Date of Exit');
    const name = needData('E2E_NOTICE_EMPLOYEE', 'a QA Auto employee on notice period with a leave balance');
    const type = envVal('E2E_NOTICE_LEAVE_TYPE') || TENANT.leaveType;
    let day = addDays(new Date(), 2); while ([0, 6].includes(day.getDay())) day = addDays(day, 1);
    // 1. Sign in as the notice-period employee  2. Apply 1 day leave before the exit date
    await signInAs(page, 'E2E_NOTICE_EMPLOYEE', 'the notice-period QA Auto employee');
    const apply = new ApplyLeavePage(page); await apply.open();
    await apply.chooseType(type); await apply.chooseDates(day);
    const mark = await startToasts(page); await apply.submit();
    const applied = await toastTexts(page, mark, 30_000);
    test.info().annotations.push({ type: 'Created data', description: `${type} on ${day.toDateString()} for ${name}` });
    // 3. Admin approves
    await signIn(page, 'qaAdmin');
    const status = new LeaveStatusPage(page); await status.open();
    await status.switchToAdmin.click().catch(() => {});
    await status.search.fill(name).catch(() => {}); await status.search.press('Enter').catch(() => {});
    await pause(page, 3000);
    await status.row(name).click();
    const mark2 = await startToasts(page);
    await page.getByRole('button', { name: /^Approve$/ }).last().click();
    const approved = await toastTexts(page, mark2, 30_000);
    // 4. Leave Balance (the next accrual is checked on its date — recorded)
    await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
    await page.getByPlaceholder(/Search/i).first().fill(name).catch(() => {});
    await page.keyboard.press('Enter'); await pause(page, 3000);
    const balance = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').filter({ hasText: name }).first().innerText().catch(() => '')).replace(/\s+/g, ' ');
    actual(`Apply "${applied || 'none'}"; approve "${approved || 'none'}"; Leave Balance row: ${balance || 'not read'} (accrual to Date of Exit re-checked after the next accrual date).`);
    expect(applied).toMatch(/Success|applied/i);
    expect(approved).toMatch(/Success|approved/i);
  });

  test('E2E-EMP-018 Notice-period employee in other lists @e2e @employee', async ({ page }) => {
    expected('Excluded from automatic allocation after the termination date; excluded from Apply Leave (Admin) list (US3 3.9.4 offered it — OI-485, record per server); still offered as project member');
    await signIn(page, 'qaAdmin');
    const name = needData('E2E_NOTICE_EMPLOYEE', 'a QA Auto employee on notice period');
    const sepDate = needData('E2E_NOTICE_SEPARATION_DATE', 'that employee\'s Separation Date (dd-mm-yyyy)');
    const shift = needData('E2E_QA_SHIFT', 'a shift of the QA Auto organisation with open demand');
    const [d, m, y] = sepDate.split('-').map(Number); const after = addDays(new Date(y, m - 1, d), 1);
    // 1. Shifts › allocation employee list for a date after the termination date (view only)
    const alloc = new AllocationPage(page); await alloc.openManual(); await alloc.filter(shift, after);
    const offered = await alloc.offeredEmployees().catch(() => []);
    await page.keyboard.press('Escape');
    // 2. Leave › Apply Leave (Admin) employee list
    const apply = new ApplyLeavePage(page); await apply.open();
    const empBox = page.getByRole('combobox').filter({ hasText: /Employee|Select/i }).first();
    await empBox.click().catch(() => {}); await pause(page, 1500);
    const leaveList = await page.locator('[cmdk-item], [role=option]').allInnerTexts();
    await page.keyboard.press('Escape');
    // 3. Timesheets › project member picker (opened, nothing saved)
    await openMenu(page, 'Timesheets', 'Projects?', '/app/timesheets/projects');
    await page.getByRole('button', { name: /Add|Create|New/i }).first().click().catch(() => {});
    await pause(page, 1500);
    const dlg = page.locator('[role=dialog]').last();
    await dlg.getByRole('combobox').filter({ hasText: /Member|Select/i }).last().click().catch(() => {});
    await pause(page, 1500);
    const members = await page.locator('[cmdk-item], [role=option]').allInnerTexts();
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    const inShift = offered.some((t) => t.includes(name)); const inLeave = leaveList.some((t) => t.includes(name)); const inMembers = members.some((t) => t.includes(name));
    actual(`After ${after.toDateString()}: shift allocation list ${inShift ? 'OFFERS' : 'excludes'} ${name}; Apply Leave (Admin) list ${inLeave ? 'offers' : 'excludes'} (OI-485, server ${envKey}); project member picker ${inMembers ? 'offers' : 'EXCLUDES'}.`);
    expect(inShift).toBe(false);
    expect(inMembers).toBe(true);
  });

  test('E2E-EMP-019 Billing licence count includes notice-period employees @e2e @billing @prod-safe', async ({ page }) => {
    expected('Licences counted = enabled + notice period (E + P); disabled not counted (record)');
    await signIn(page, 'qaAdmin');
    // Known counts E, P, D from the list tabs
    const count = {};
    await openList(page);
    for (const t of ['Active', 'Notice Period', 'Disabled']) { await selectTab(page, t); count[t] = (await pager(page)).total || 0; }
    // 1. Open Billing seats / licences  2. Compare
    await openMenu(page, null, 'Billing', '/app/billing');
    await pause(page, 4000);
    const text = await mainText(page);
    const seat = (text.match(/(?:Seats?|Licen[cs]es?|Users?|Employees?)[^\d\n]{0,30}(\d+)/i) || [])[1];
    actual(`E ${count.Active}, P ${count['Notice Period']}, D ${count.Disabled}; Billing shows ${seat ?? 'no seat count found'} (record).`);
    test.skip(seat === undefined, 'Billing page shows no seat / licence count to compare (recorded).');
    expect(Number(seat)).toBe(count.Active + count['Notice Period']);
  });

  test('E2E-EMP-020 Disabled tab lists disabled employees @e2e @employee @prod-safe', async ({ page }) => {
    expected('Employee listed on Disabled only; Status shows disabled; not on Active');
    await signIn(page, 'qaAdmin');
    const name = needData('E2E_DISABLED_EMPLOYEE', 'a disabled QA Auto employee (after E2E-EMP-121)');
    // 1. Open Disabled  2. Read card; table view, read Status
    await openList(page, 'Disabled'); await search(page, name);
    const onDisabled = await listed(page, name);
    await tableView(page);
    const status = await cellOf(page, name, 'Status');
    await openList(page); await search(page, name);
    const onActive = await listed(page, name);
    actual(`Disabled tab: ${onDisabled ? 'listed' : 'NOT listed'}; Status "${status}"; on Active: ${onActive}.`);
    expect(onDisabled).toBe(true);
    expect(status).toMatch(/disabled/i);
    expect(onActive).toBe(false);
  });

  test('E2E-EMP-021 Locked employees are shown with Disabled @e2e @employee @negative', async ({ page }) => {
    expected('Intended: listed on Disabled. Currently: appears in no list (E2-E-01) — log as known difference, not new');
    await signIn(page, 'qaAdmin');
    const name = needData('E2E_LOCKED_EMPLOYEE', 'a QA Auto employee whose stored status is "locked" (Blocked if none exists)');
    // 1. Open Active, Notice Period, Disabled and Ex-Employee  2. Search the locked employee
    const found = {};
    await openList(page);
    for (const t of ['Active', 'Notice Period', 'Disabled']) { await selectTab(page, t); await search(page, name); found[t] = await listed(page, name); }
    await openMenu(page, 'Employee(?: Profile)?', 'Ex-Employees?', '/app/employeeprofile/exemployee');
    await pause(page, 3000);
    found['Ex-Employee'] = await listed(page, name);
    actual(Object.entries(found).map(([t, v]) => `${t}: ${v ? 'listed' : 'not listed'}`).join('; '));
    if (!Object.values(found).some(Boolean)) failureType('Known defect', 'E2-E-01 still present (locked employee appears in no list)');
    expect(found.Disabled).toBe(true);
  });

  test('E2E-EMP-022 Disabled employee in other modules\' lists @e2e @employee', async ({ page }) => {
    needsYes('E2E-EMP-022', 'downloads the attendance upload template');
    expected('Excluded from shift Select Employee and attendance template; still listed in Dashboard Employees Directory and Leave Balance picker (current, OI-479 open)');
    await signIn(page, 'qaAdmin');
    const name = needData('E2E_DISABLED_EMPLOYEE', 'a disabled QA Auto employee');
    // 1. Shifts › Create/Assign › Select Employee list
    await openMenu(page, 'Shifts?', 'Shifts?', '/app/shifts/shift');
    await page.getByRole('button', { name: /Create|Assign|Add/i }).first().click().catch(() => {});
    await pause(page, 2000);
    await page.locator('[role=dialog]').last().getByRole('combobox').filter({ hasText: /Employee|Select/i }).last().click().catch(() => {});
    await pause(page, 1500);
    const shiftList = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).join('\n');
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    // 2. Attendance upload template (download)
    await openMenu(page, 'Attendance', 'Attendance Status', '/app/attendance/attendancestatus');
    await page.getByRole('button', { name: /Upload/i }).first().click().catch(() => {});
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }).catch(() => null), page.getByText(/template/i).first().click().catch(() => {})]);
    const tpl = dl ? require('fs').readFileSync(await dl.path(), 'latin1') : '';
    await page.keyboard.press('Escape');
    // 3. Dashboard › Employees Directory
    await openMenu(page, null, 'Dashboard', '/app/dashboard');
    const dash = await mainText(page);
    // 4. Leave Balance employee picker
    await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
    await page.getByPlaceholder(/Search/i).first().fill(name).catch(() => {});
    await page.keyboard.press('Enter'); await pause(page, 3000);
    const balance = await listed(page, name);
    actual(`Shift Select Employee: ${shiftList.includes(name) ? 'OFFERED' : 'excluded'}; attendance template ${dl ? (tpl.includes(name) ? 'CONTAINS the employee' : 'excludes the employee') : 'not downloaded'}; Dashboard Employees Directory: ${dash.includes(name) ? 'listed' : 'not listed'}; Leave Balance picker: ${balance ? 'listed' : 'not listed'} (OI-479).`);
    expect(shiftList.includes(name)).toBe(false);
    if (dl) expect(tpl.includes(name)).toBe(false);
  });

  test('E2E-EMP-023 Filter panel fields, options and Apply @e2e @employee @prod-safe', async ({ page }) => {
    expected('Fields Branch, Department, Designation (US3 3.9.4: Role "By Designation"), all empty by default; options = organisation masters; list limited to matching employees for each combination; no filter for Job Type / Status / actual Role');
    await signIn(page, 'qaAdmin');
    await openList(page);
    // 1. Click the filter icon
    const icon = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').locator('[aria-label*="filter" i], [title*="filter" i], svg[class*="filter" i]').first();
    test.skip(!(await icon.isVisible({ timeout: 5000 }).catch(() => false)), 'Filter icon absent on this server (environment difference OI-452, see E2E-EMP-011).');
    const total = (await pager(page)).total;
    await icon.click(); await pause(page, 1500);
    const panel = page.getByText(/Apply Filters/i).first().locator('xpath=ancestor::*[.//*[@role="combobox"]][1]');
    const text = await panel.innerText();
    // 2. Open Branch, Department, Designation lists
    const opts = {};
    const boxes = panel.getByRole('combobox');
    for (let i = 0; i < Math.min(await boxes.count(), 3); i++) {
      await boxes.nth(i).click(); await page.waitForTimeout(800);
      opts[i] = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).map((t) => t.trim());
      await page.keyboard.press('Escape');
    }
    // 3. One Branch → Apply Filters
    await boxes.nth(0).click(); await page.locator('[cmdk-item], [role=option]').first().click(); await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /Apply Filters/i }).click(); await pause(page, 3000);
    const oneFilter = (await pager(page)).total;
    actual(`Panel: ${text.replace(/\n+/g, ' | ')}; options: ${Object.values(opts).map((o) => o.length).join(' / ')}; total ${total} → ${oneFilter} with one Branch.`);
    expect(text).toMatch(/Branch/);
    expect(text).toMatch(/Department/);
    expect(text).toMatch(/Designation/);
    expect(text).not.toMatch(/Job Type|Status/);
    expect(oneFilter ?? 0).toBeLessThanOrEqual(total);
  });

  test('E2E-EMP-024 Filter with no match and clearing filters @e2e @employee @negative @prod-safe', async ({ page }) => {
    expected('"No data found!"; clearing restores the full list; filter works together with Search');
    await signIn(page, 'qaAdmin');
    await openList(page);
    const icon = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').locator('[aria-label*="filter" i], [title*="filter" i], svg[class*="filter" i]').first();
    test.skip(!(await icon.isVisible({ timeout: 5000 }).catch(() => false)), 'Filter icon absent on this server (environment difference OI-452).');
    const total = (await pager(page)).total;
    // 1. Branch + Department with no employees (last options of each list)
    await icon.click(); await pause(page, 1500);
    const boxes = page.getByText(/Apply Filters/i).first().locator('xpath=ancestor::*[.//*[@role="combobox"]][1]').getByRole('combobox');
    let none = false;
    for (let b = 0; b < 4 && !none; b++) {
      await boxes.nth(0).click(); await page.locator('[cmdk-item], [role=option]').nth(b).click().catch(() => {}); await page.keyboard.press('Escape');
      await boxes.nth(1).click(); await page.locator('[cmdk-item], [role=option]').last().click().catch(() => {}); await page.keyboard.press('Escape');
      await page.getByRole('button', { name: /Apply Filters/i }).click(); await page.waitForTimeout(3000);
      none = await page.getByText('No data found!').first().isVisible().catch(() => false);
      if (!none) { await icon.click(); await page.waitForTimeout(1000); }
    }
    test.skip(!none, 'Test data: no Branch + Department combination without employees found.');
    // 2. Clear the filters and apply
    await icon.click().catch(() => {}); await pause(page, 1000);
    await page.getByRole('button', { name: /Clear|Reset/i }).first().click().catch(() => {});
    await page.getByRole('button', { name: /Apply Filters/i }).click().catch(() => {}); await pause(page, 3000);
    const back = (await pager(page)).total;
    actual(`No-match combination → "No data found!" shown; after clearing: total ${back} (was ${total}).`);
    expect(none).toBe(true);
    expect(back).toBe(total);
  });

  test('E2E-EMP-025 Table columns and values @e2e @employee @prod-safe', async ({ page }) => {
    expected('Columns Name, Employee ID, Branch, Job Type, Designation, Department, Status (e.g. "Enabled"); values equal the record');
    await signIn(page, 'qaAdmin');
    const name = await qaEmployee(page);
    // card text of the employee, for comparison
    const card = (await cardOf(page, name).innerText()).trim();
    // 1. Click the table-view icon  2. Read headers and one row
    await tableView(page);
    const heads = await tableHeaders(page);
    const row = (await tableRows(page)).find((r) => r.includes(name)) || '';
    const branch = await cellOf(page, name, 'Branch'); const desig = await cellOf(page, name, 'Designation'); const dept = await cellOf(page, name, 'Department');
    actual(`Headers: ${heads.join(' · ')}; row: ${row}; card: ${card.replace(/\n+/g, ' | ')}.`);
    expect(heads.map((h) => h.replace(/\s+/g, ' '))).toEqual(['Name', 'Employee ID', 'Branch', 'Job Type', 'Designation', 'Department', 'Status']);
    expect(row).toMatch(/Enabled/);
    for (const v of [branch, desig, dept]) if (v) expect(card).toContain(v);
  });

  test('E2E-EMP-026 Sorting by each sortable column @e2e @employee @prod-safe', async ({ page }) => {
    expected('Name, Employee ID, Branch, Job Type sort ascending then descending (server sort, whole list); sorted header\'s chevron turns orange; Designation / Department / Status are not sortable');
    await signIn(page, 'qaAdmin');
    await openList(page); await tableView(page);
    const col = async (i) => page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').evaluateAll((rows, i) => rows.map((r) => ((r.children[i] || {}).innerText || '').trim().toLowerCase()), i);
    const heads = await tableHeaders(page);
    const result = {};
    for (const h of ['Name', 'Employee ID', 'Branch', 'Job Type', 'Designation', 'Department', 'Status']) {
      const i = heads.findIndex((x) => x.startsWith(h)); if (i < 0) { result[h] = 'missing'; continue; }
      const header = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) thead th').nth(i);
      const before = await col(i);
      await header.click(); await pause(page, 2500); const asc = await col(i);
      const orange = await header.locator('svg').evaluateAll((s) => s.some((e) => /249, 115, 22|234, 88, 12|251, 146, 60|orange/i.test(getComputedStyle(e).color + getComputedStyle(e).stroke))).catch(() => false);
      await header.click(); await pause(page, 2500); const desc = await col(i);
      const sortedAsc = asc.join('|') === [...asc].sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).join('|');
      const sortedDesc = desc.join('|') === [...desc].sort((a, b) => b.localeCompare(a, undefined, { numeric: true })).join('|');
      result[h] = { changed: before.join('|') !== asc.join('|') || asc.join('|') !== desc.join('|'), sortedAsc, sortedDesc, orange };
    }
    actual(Object.entries(result).map(([h, r]) => `${h}: ${typeof r === 'string' ? r : `asc ${r.sortedAsc}, desc ${r.sortedDesc}, order changed ${r.changed}, orange chevron ${r.orange}`}`).join('; '));
    for (const h of ['Name', 'Employee ID', 'Branch', 'Job Type']) { expect(result[h].sortedAsc).toBe(true); expect(result[h].sortedDesc).toBe(true); expect(result[h].orange).toBe(true); }
    for (const h of ['Designation', 'Department', 'Status']) expect(result[h].changed).toBe(false);
  });

  test('E2E-EMP-027 QR panel content and closing @e2e @employee @prod-safe', async ({ page }) => {
    expected('Panel Employee QR with a 120×120 QR code, "Employee Name- <name>", "Employee ID- <id>", Download As button; no Close/✕; clicking the backdrop closes it');
    await signIn(page, 'qaAdmin');
    const name = await qaEmployee(page);
    // 1. Click the QR icon  2. Read panel
    await qrIcon(cardOf(page, name)).click();
    const panel = page.locator('[role=dialog]').last();
    await panel.waitFor({ timeout: 20_000 });
    const text = await panel.innerText();
    const size = await panel.locator('svg, canvas, img').evaluateAll((els) => els.map((e) => `${Math.round(e.getBoundingClientRect().width)}x${Math.round(e.getBoundingClientRect().height)}`));
    // 3. Look for Close/✕
    const close = await panel.getByRole('button', { name: /Close|×|✕/i }).count();
    // 4. Click the dimmed background
    await page.mouse.click(5, 5); await pause(page, 1500);
    const closed = !(await panel.isVisible().catch(() => false));
    actual(`Panel: ${text.replace(/\n+/g, ' | ')}; graphic sizes ${size.join(', ')}; Close button ${close ? 'present' : 'absent'}; backdrop click ${closed ? 'closed it' : 'did NOT close it'}.`);
    expect(text).toMatch(/Employee QR/);
    expect(text).toMatch(/Employee Name-\s*\S/);
    expect(text).toMatch(/Employee ID-\s*\S/);
    expect(text).toMatch(/Download As/);
    expect(size).toContain('120x120');
    expect(close).toBe(0);
    expect(closed).toBe(true);
  });

  test('E2E-EMP-028 Download QR as SVG, PNG, JPEG @e2e @employee', async ({ page }) => {
    needsYes('E2E-EMP-028', 'downloads three QR files');
    expected('Download As expands in place to SVG · PNG · JPEG; each downloads; panel stays open; PNG is 120×120 px, QR only, named "<First>  <Last>.png" (two spaces when no middle name); decoded QR content recorded for OI-459');
    await signIn(page, 'qaAdmin');
    const name = await qaEmployee(page);
    // 1. Open the panel and click Download As
    await qrIcon(cardOf(page, name)).click();
    const panel = page.locator('[role=dialog]').last(); await panel.waitFor({ timeout: 20_000 });
    await panel.getByRole('button', { name: /Download As/i }).click();
    const opts = (await panel.getByRole('button').allInnerTexts()).map((t) => t.trim()).filter((t) => /^(SVG|PNG|JPEG)$/.test(t));
    // 2. PNG, then SVG, then JPEG  3. Inspect files
    const files = {};
    for (const f of ['PNG', 'SVG', 'JPEG']) {
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }).catch(() => null), panel.getByRole('button', { name: new RegExp(`^${f}$`) }).click()]);
      files[f] = dl ? { name: dl.suggestedFilename(), path: await dl.path() } : null;
    }
    const open = await panel.isVisible().catch(() => false);
    let png = '';
    if (files.PNG) { const b = require('fs').readFileSync(files.PNG.path); png = `${b.readUInt32BE(16)}x${b.readUInt32BE(20)}`; }
    actual(`Options ${opts.join(' · ')}; files: ${Object.entries(files).map(([k, v]) => `${k} ${v ? `"${v.name}"` : 'NOT downloaded'}`).join(', ')}; PNG size ${png || 'n/a'}; panel ${open ? 'still open' : 'closed'}. QR decode for OI-459: recorded by hand from the saved file.`);
    expect(opts).toEqual(['SVG', 'PNG', 'JPEG']);
    for (const f of ['PNG', 'SVG', 'JPEG']) expect(files[f]).not.toBeNull();
    expect(open).toBe(true);
    expect(png).toBe('120x120');
    expect(files.PNG.name).toMatch(/\.png$/i);
  });
});
