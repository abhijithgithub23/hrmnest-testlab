// ------------------------------------------------------------------
// E2E — Leave › Leave Report and its sub-pages (E2E-LV-119…130), approved 29-Nov-2026
// (Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md § Part: Leave; manual C04_Leave LEV-P-05, -M1, -S1…S3, -M2).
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

const { pickDate } = require('../../utils/datePicker');
const { pause, waitOrGiveUp } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

/** Opens Reports › Leave Report. */
async function openReport(page) {
  await openMenu(page, 'Reports', 'Leave Report', '/app/reports/leavereport');
  await waitOrGiveUp(page.getByText('Monthly Leave Usage').first(), 120_000);
  await pause(page, 2000);
}

/** Opens one of the report's ↗ panels (Daily Leave Status / Workforce Availability / Leave Status). */
async function openPanel(page, name) {
  await openReport(page);
  const title = page.getByText(name, { exact: true }).first();
  await title.locator('xpath=following::*[self::a or self::button or name()="svg"][1]').click().catch(() => title.click());
  await pause(page, 3500);
}

/** Saves a download started by clicking `button`; returns { name, text }. Always behind needsYes (file download). */
async function downloadCsv(page, button) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), button.click()]);
  const file = test.info().outputPath(dl.suggestedFilename() || 'report.csv');
  await dl.saveAs(file);
  return { name: dl.suggestedFilename(), text: require('fs').readFileSync(file, 'utf8') };
}

/** Number of data lines in a CSV text. */
const csvRows = (t) => t.trim().split(/\r?\n/).length - 1;

test.describe('E2E › Leave › Leave Report', () => {
  test.slow();

  // ======================= LEV-P-05 Leave Report =======================

  test('E2E-LV-119 Leave Report landing page @e2e @reports @prod-safe', async ({ page }) => {
    expected('Route /app/reports/leavereport; breadcrumb Reports › Leave Report; help "View leave analytics including daily status, applied leaves, and workforce availability"; tiles Total Leaves Taken, Pending Approvals, Avg Balance Left, Absenteeism Rate; Monthly Leave Usage (Filter); Annual Leave Distribution - <year>; panels Daily Leave Status, Workforce Availability, Leave Status; matrix Employee Leave Applied/Leave Balance');
    await signIn(page, 'admin');
    await openReport(page);
    const url = page.url();
    const t = await mainText(page);
    actual(`URL ${url}; page: ${t.slice(0, 500)}.`);
    expect(url).toContain('/app/reports/leavereport');
    expect(t).toMatch(/Reports\s*›?\s*Leave Report/);
    for (const s of ['View leave analytics including daily status, applied leaves, and workforce availability', 'Total Leaves Taken', 'Pending Approvals', 'Avg Balance Left', 'Absenteeism Rate', 'Monthly Leave Usage', 'Daily Leave Status', 'Workforce Availability', 'Leave Status', 'Employee Leave Applied/Leave Balance']) expect(t, s).toContain(s);
    expect(t).toMatch(/Annual Leave Distribution - \d{4}/);
    expect(t).toMatch(/Filter/);
  });

  test('E2E-LV-120 Matrix = Leave Balance @e2e @reports @prod-safe', async ({ page }) => {
    expected('Each cell "applied / balance" equals Leave Balance (e.g. 1 / 10); "-" where the type does not apply');
    await signIn(page, 'employee');
    const bal = await readBalances(page);
    await signIn(page, 'admin');
    await openReport(page);
    const matrix = page.getByText('Employee Leave Applied/Leave Balance').first().locator('xpath=following::table[1]');
    const h = (await matrix.locator('thead th').allInnerTexts()).map((x) => x.trim());
    const row = await matrix.locator('tbody tr').filter({ hasText: NAME() }).first().locator('td').allInnerTexts();
    test.skip(!row.length, `Test data: ${NAME()} not in the matrix.`);
    const diffs = [];
    h.forEach((type, i) => {
      if (!bal[type]) { if (row[i] && row[i].trim() !== '-' && i > 0 && /Leave/.test(type)) diffs.push(`${type}: ${row[i]} (expected -)`); return; }
      const want = `${bal[type].applied} / ${bal[type].balance}`;
      if (row[i].replace(/\s+/g, ' ').trim() !== want) diffs.push(`${type}: ${row[i]} vs ${want}`);
    });
    actual(`Matrix ${h.join(' | ')} = ${row.join(' | ')}; Leave Balance ${JSON.stringify(bal)}; differences ${diffs.join('; ') || 'none'}.`);
    expect(diffs).toEqual([]);
  });

  test('E2E-LV-121 Tile counts vs Leave Status @e2e @reports @prod-safe', async ({ page }) => {
    expected('Pending Approvals = Pending applications (3.9.4 showed 0 vs 5). Total Leaves Taken: record and compare (3.9.4 counted pending and future days and ignored the year; OI-402)');
    await signIn(page, 'admin');
    await openReport(page);
    const t = await mainText(page);
    const pendingTile = Number((t.match(/Pending Approvals[^\d]*(\d+)/) || [])[1] ?? NaN);
    const taken = Number((t.match(/Total Leaves Taken[^\d]*(\d+(\.\d+)?)/) || [])[1] ?? NaN);
    // 2. Leave Status Pending count
    await openAdminView(page, { search: null });
    const cap = (await mainText(page)).match(/\d+ to \d+ of (\d+)/);
    const pending = cap ? Number(cap[1]) : (await tableRows(page)).filter((r) => !/No data/i.test(r)).length;
    actual(`Pending Approvals tile ${pendingTile}; Leave Status Pending ${pending}; Total Leaves Taken ${taken} (recorded, OI-402).`);
    expect(pendingTile).toBe(pending);
  });

  test('E2E-LV-122 Leave Status panel columns @e2e @reports @prod-safe', async ({ page }) => {
    expected('Employee ID, Employee Name, Department, Branch, Leave Type, From, To, Days, Person Responsible, PR Status, Supervisor Status, Admin Status; no HR status column');
    await signIn(page, 'admin');
    await openReport(page);
    const panel = page.getByText('Leave Status', { exact: true }).last().locator('xpath=following::table[1]');
    const h = (await panel.locator('thead th').allInnerTexts()).map((x) => x.trim()).filter(Boolean);
    actual(`Leave Status panel columns: ${h.join(' | ')}.`);
    expect(h).toEqual(['Employee ID', 'Employee Name', 'Department', 'Branch', 'Leave Type', 'From', 'To', 'Days', 'Person Responsible', 'PR Status', 'Supervisor Status', 'Admin Status']);
    expect(h.join(' ')).not.toMatch(/HR Status/);
  });

  // ======================= LEV-P-05-M1 Select Month and Year =======================

  test('E2E-LV-123 Report period filter @e2e @reports @prod-safe', async ({ page }) => {
    expected('Defaults current month / year; 12 months; charts and Absenteeism Rate refresh; Annual chart follows the year; empty → "No leave data available for this month" and "No annual leave data available for this year"; "abcd" not accepted; 9999 accepted; Cancel closes without change');
    await signIn(page, 'admin');
    await openReport(page);
    const now = new Date();
    // 1–2. Filter; defaults
    await page.getByRole('button', { name: /^Filter$/ }).first().click(); await pause(page, 1000);
    let dlg = dialog(page);
    const dtext = await textOf(dlg);
    const monthBox = dlg.getByRole('combobox').first();
    await monthBox.click();
    const months = (await page.locator('[role=option], [cmdk-item]').allInnerTexts()).map((x) => x.trim());
    await page.keyboard.press('Escape');
    // 5. Select Year: abcd, 9999
    const year = dlg.locator('input').first();
    await year.fill(''); await year.type('abcd');
    const abcd = await year.inputValue();
    await year.fill('9999');
    const y9999 = await year.inputValue();
    // 4. Empty year › Apply
    await dlg.getByRole('button', { name: /^Apply$/ }).click(); await pause(page, 3000);
    const empty = await mainText(page);
    // 6. Cancel closes without change
    await page.getByRole('button', { name: /^Filter$/ }).first().click(); await pause(page, 1000);
    dlg = dialog(page);
    await dlg.locator('input').first().fill(String(now.getFullYear()));
    await dlg.getByRole('button', { name: /^Cancel$/ }).click(); await pause(page, 1500);
    const afterCancel = await mainText(page);
    actual(`Dialog ${dtext.slice(0, 150)}; months ${months.length}; "abcd" → "${abcd}"; 9999 → "${y9999}"; empty texts present ${/No leave data available for this month/.test(empty)} / ${/No annual leave data available for this year/.test(empty)}; after Cancel still 9999 ${/9999/.test(afterCancel)}.`);
    expect(dtext).toContain(MONTH_NAMES[now.getMonth()]);
    expect(dtext).toContain(String(now.getFullYear()));
    expect(months.length).toBe(12);
    expect(abcd).not.toMatch(/abcd/);
    expect(y9999).toBe('9999');
    expect(empty).toContain('No leave data available for this month');
    expect(empty).toContain('No annual leave data available for this year');
    expect(afterCancel).toMatch(/9999/);
  });

  // ======================= LEV-P-05-S1 Daily Leave Status =======================

  test('E2E-LV-124 Who is on leave on a date @e2e @reports @prod-safe', async ({ page }) => {
    expected('Breadcrumb Reports › Leave Report › Daily Leave Status; Date default today (Pick a date); columns Employee ID, Employee Name, Leave From, Leave To, Leave Type, Leave Status, Department, Designation, Branch; future approved leave listed; LOP only "Approved"; empty → "No Data Found"; Filter offers Branch, Department, Designation, Employee Type, Leave Type; clear removes filters');
    await signIn(page, 'admin');
    // A future approved leave of NAME (read-only: found in Leave Status)
    await openAdminView(page, { search: null });
    await filterStatuses(page, ['Approved']);
    const ls = new LeaveStatusPage(page); await ls.search.fill(NAME()); await ls.search.press('Enter'); await pause(page, 2500);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const future = (await tableRows(page)).map((r) => ({ r, d: new Date((r.match(/[A-Z][a-z]{2} [A-Z][a-z]{2} \d{2} \d{4}/) || [''])[0]) })).filter((x) => x.d > today);
    const approved = future.find((x) => !/LOP/.test(x.r)); const lop = future.find((x) => /LOP/.test(x.r));
    // 1–2. Open the panel; defaults
    await openPanel(page, 'Daily Leave Status');
    const t = await mainText(page);
    const dateBtn = page.getByRole('button', { name: /Pick a date|\d{2}\/\d{2}\/\d{4}/i }).first();
    const def = (await dateBtn.innerText()).trim();
    const h = await tableHeaders(page);
    // 3–5. Leave date, LOP date, empty date
    const rowsOn = async (d) => { await pickDate(page, dateBtn, d); await pause(page, 2500); return (await tableRows(page)).filter((r) => r.includes(NAME().split(' ')[0])).join(' / '); };
    const onLeave = approved ? await rowsOn(approved.d) : 'no future approved leave';
    const onLop = lop ? await rowsOn(lop.d) : 'no future LOP leave';
    await pickDate(page, dateBtn, addDays(today, 800)); await pause(page, 2500);
    const empty = await mainText(page);
    // 6. Filter options; clear
    await page.getByRole('button', { name: /^Filter$/ }).first().click(); await pause(page, 1000);
    const ftext = await textOf(dialog(page));
    await page.keyboard.press('Escape');
    const dd = String(today.getDate()).padStart(2, '0'); const mm = String(today.getMonth() + 1).padStart(2, '0');
    actual(`Default date "${def}"; headers ${h.join(' | ')}; on leave: ${onLeave}; on LOP: ${onLop}; empty "${empty.match(/No Data Found/i)?.[0] || 'missing'}"; filter ${ftext.slice(0, 200)}.`);
    expect(t).toMatch(/Leave Report\s*›?\s*Daily Leave Status/);
    expect(def).toBe(`${dd}/${mm}/${today.getFullYear()}`);
    expect(h).toEqual(['Employee ID', 'Employee Name', 'Leave From', 'Leave To', 'Leave Type', 'Leave Status', 'Department', 'Designation', 'Branch']);
    if (approved) expect(onLeave).toMatch(/Approved/);
    if (lop) { expect(onLop).toMatch(/Approved/); expect(onLop).not.toMatch(/LOP/); }
    expect(empty).toMatch(/No Data Found/);
    for (const f of ['Branch', 'Department', 'Designation', 'Employee Type', 'Leave Type']) expect(ftext, f).toContain(f);
  });

  test('E2E-LV-125 Daily Leave Status CSV @e2e @reports', async ({ page }) => {
    needsYes('E2E-LV-125', 'file download (Daily Leave Status CSV)');
    expected('CSV rows = table rows and columns (OI-401)');
    await signIn(page, 'admin');
    await openPanel(page, 'Daily Leave Status');
    const h = await tableHeaders(page);
    const rows = (await tableRows(page)).filter((r) => !/No Data Found/i.test(r));
    const csv = await downloadCsv(page, page.getByRole('button', { name: /Download As CSV/i }).first());
    const header = csv.text.split(/\r?\n/)[0];
    actual(`File ${csv.name}; header ${header}; CSV rows ${csvRows(csv.text)} vs table ${rows.length}.`);
    expect(csvRows(csv.text)).toBe(rows.length);
    for (const c of h) expect(header).toContain(c);
  });

  // ======================= LEV-P-05-S2 Workforce Availability =======================

  test('E2E-LV-126 Availability grid @e2e @reports @prod-safe', async ({ page }) => {
    expected('From / To default today; Staff Name and one column per date; the Run-as employee "Leave" on D, "Available" elsewhere; weekend shows "Available" (OI-404); filter / clear work; header digits recorded (OI-424)');
    await signIn(page, 'admin');
    // D: a future approved leave of NAME (read-only)
    await openAdminView(page, { search: null });
    await filterStatuses(page, ['Approved']);
    const ls = new LeaveStatusPage(page); await ls.search.fill(NAME()); await ls.search.press('Enter'); await pause(page, 2500);
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const D = (await tableRows(page)).map((r) => new Date((r.match(/[A-Z][a-z]{2} [A-Z][a-z]{2} \d{2} \d{4}/) || [''])[0])).find((d) => d > today && isWeekday(d));
    // 1–2. Open; defaults
    await openPanel(page, 'Workforce Availability');
    const pickers = page.getByRole('button', { name: /Pick a date|\d{2}\/\d{2}\/\d{4}/i });
    const defs = [(await pickers.nth(0).innerText()).trim(), (await pickers.nth(1).innerText()).trim()];
    const h0 = await tableHeaders(page);
    test.skip(!D, `Test data: no future approved leave for ${NAME()}.`);
    // 3. From/To around D and the weekend
    let from = addDays(D, -1); let to = addDays(D, 1); while (to.getDay() !== 0) to = addDays(to, 1);
    await pickDate(page, pickers.nth(0), from); await pickDate(page, pickers.nth(1), to); await pause(page, 3000);
    const h = await tableHeaders(page);
    const row = await page.locator('tbody tr').filter({ hasText: NAME() }).first().locator('td').allInnerTexts();
    const di = Math.round((D - from) / 86_400_000) + 1;
    const sun = row[row.length - 1];
    actual(`Defaults ${defs.join(' – ')}; headers before ${h0.join(' | ')}; range headers ${h.join(' | ')}; ${NAME()} cells ${row.join(' | ')}; D column ${di}; Sunday ${sun} (OI-404).`);
    const dd = String(today.getDate()).padStart(2, '0'); const mm = String(today.getMonth() + 1).padStart(2, '0');
    expect(defs).toEqual([`${dd}/${mm}/${today.getFullYear()}`, `${dd}/${mm}/${today.getFullYear()}`]);
    expect(h[0]).toMatch(/Staff Name/);
    expect(h.length).toBe(Math.round((to - from) / 86_400_000) + 2);
    expect(row[di]).toMatch(/Leave/);
    expect(row[di - 1]).toMatch(/Available/);
  });

  test('E2E-LV-127 Workforce Availability CSV @e2e @reports', async ({ page }) => {
    needsYes('E2E-LV-127', 'file download (Workforce Availability CSV)');
    expected('CSV matches the grid');
    await signIn(page, 'admin');
    await openPanel(page, 'Workforce Availability');
    const rows = (await tableRows(page)).filter((r) => !/No Data/i.test(r));
    const csv = await downloadCsv(page, page.getByRole('button', { name: /Download As CSV/i }).first());
    actual(`File ${csv.name}; CSV rows ${csvRows(csv.text)} vs grid ${rows.length}; header ${csv.text.split(/\r?\n/)[0]}.`);
    expect(csvRows(csv.text)).toBe(rows.length);
  });

  // ======================= LEV-P-05-S3 Leave Status Detail =======================

  test('E2E-LV-128 Detailed report: content, search, sort, paging @e2e @reports @prod-safe', async ({ page }) => {
    expected('Breadcrumb ends Leave Status Detail; no date / period / status filter; names shown (3.9.4 "user", OI-403); approved future leave included (E2-C4-06); PR name shown, not N/A; search, sort, funnel and pager work');
    await signIn(page, 'admin');
    await openPanel(page, 'Leave Status');
    const t = await mainText(page);
    const all = (await tableRows(page)).length;
    // 3. Search the Run-as employee
    const box = page.getByPlaceholder(/Search/i).first();
    await box.fill(FIRST()); await box.press('Enter'); await pause(page, 2500);
    const mine = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const futureApproved = mine.filter((r) => /Approved/.test(r) && (r.match(/\d{2}\/\d{2}\/\d{4}|[A-Z][a-z]{2} [A-Z][a-z]{2} \d{2} \d{4}/g) || []).some((s) => { const p = s.includes('/') ? s.split('/').reverse().join('-') : s; return new Date(p) > today; }));
    // 4. Sort a column
    await page.locator('thead th').filter({ hasText: 'Employee Name' }).first().click(); await pause(page, 1500);
    const sorted = (await tableRows(page)).length;
    // 5. Clear search; pager / Show
    await box.fill(''); await box.press('Enter'); await pause(page, 2500);
    const back = (await tableRows(page)).length;
    const userRows = mine.filter((r) => /\buser\b/.test(r)).length;
    const naPr = mine.filter((r) => /N\/A/.test(r)).length;
    actual(`Rows ${all}; ${FIRST()} rows ${mine.length} (future approved ${futureApproved.length}, "user" names ${userRows}, N/A ${naPr}); after sort ${sorted}; after clearing ${back}.`);
    expect(t).toMatch(/Leave Status Detail/);
    expect(t).not.toMatch(/Pick a date/i);
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.every((r) => NAME_RE().test(r))).toBe(true);
    expect(userRows).toBe(0);
    stillPresent(!futureApproved.length, 'E2-C4-06 (approved future leave missing)');
    expect(futureApproved.length).toBeGreaterThan(0);
    expect(back).toBe(all);
  });

  test('E2E-LV-129 Detailed report CSV @e2e @reports', async ({ page }) => {
    needsYes('E2E-LV-129', 'file download (Leave Status Detail CSV)');
    expected('CSV matches the visible columns / rows (OI-401)');
    await signIn(page, 'admin');
    await openPanel(page, 'Leave Status');
    const h = await tableHeaders(page);
    const cap = (await mainText(page)).match(/\d+ to \d+ of (\d+)/);
    const n = cap ? Number(cap[1]) : (await tableRows(page)).length;
    const csv = await downloadCsv(page, page.getByRole('button', { name: /Download CSV/i }).first());
    const header = csv.text.split(/\r?\n/)[0];
    actual(`File ${csv.name}; header ${header}; CSV rows ${csvRows(csv.text)} vs ${n}.`);
    expect(csvRows(csv.text)).toBe(n);
    for (const c of h.filter((x) => x && !/^\s*$/.test(x))) expect(header).toContain(c);
  });

  // ======================= LEV-P-05-M2 Customize Table =======================

  test('E2E-LV-130 Choose report columns @e2e @reports @prod-safe', async ({ page }) => {
    expected('Options Employee ID, Employee Name, Leave Type, Leave From, Leave To, Admin Status, Supervisor Status, PR Status, Department, Job Type, Branch; first seven ticked, PR Status unticked (others record); columns show / hide at once; no HR Status');
    await signIn(page, 'admin');
    await openPanel(page, 'Leave Status');
    // 1–2. Customize Table
    await page.getByRole('button', { name: /Customize Table/i }).first().click(); await pause(page, 1000);
    const pop = page.locator('[role=dialog], [role=menu], [data-radix-popper-content-wrapper]').last();
    const opts = await pop.locator('[role=checkbox], [role=menuitemcheckbox], label').evaluateAll((els) => els.map((e) => ({ t: (e.innerText || e.getAttribute('aria-label') || '').trim(), on: e.getAttribute('aria-checked') === 'true' || e.getAttribute('data-state') === 'checked' })).filter((x) => x.t));
    // 3. Tick PR Status, untick Leave To
    await pop.getByText('PR Status', { exact: true }).click(); await page.waitForTimeout(800);
    await pop.getByText('Leave To', { exact: true }).click(); await page.waitForTimeout(800);
    const h1 = await tableHeaders(page);
    // 4. Tick again (restore)
    await pop.getByText('PR Status', { exact: true }).click().catch(() => {});
    await pop.getByText('Leave To', { exact: true }).click().catch(() => {});
    const h2 = await tableHeaders(page);
    const names = opts.map((o) => o.t);
    actual(`Options ${opts.map((o) => `${o.t}${o.on ? '✓' : ''}`).join(', ')}; after change ${h1.join(' | ')}; restored ${h2.join(' | ')}.`);
    expect(names).toEqual(expect.arrayContaining(['Employee ID', 'Employee Name', 'Leave Type', 'Leave From', 'Leave To', 'Admin Status', 'Supervisor Status', 'PR Status', 'Department', 'Job Type', 'Branch']));
    expect(names.join(' ')).not.toMatch(/HR Status/);
    expect(opts.find((o) => o.t === 'PR Status')?.on).toBe(false);
    expect(opts.filter((o) => ['Employee ID', 'Employee Name', 'Leave Type', 'Leave From', 'Leave To', 'Admin Status', 'Supervisor Status'].includes(o.t)).every((o) => o.on)).toBe(true);
    expect(h1).toContain('PR Status');
    expect(h1).not.toContain('Leave To');
    expect(h2).toContain('Leave To');
  });
});

