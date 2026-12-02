// ------------------------------------------------------------------
// E2E — 04. Organization › Leave Policy — four Leave Test Cases v4 cases that were "run by hand" so far:
// LP-RES-14 (Enable File Upload), LP-RES-26 (Shift Calendar › Edit Shift › Apply Leave), LP-DEF-03 (defect D-39,
// Exceed Leave Balance "Don't Allow") and LP-DEF-21 (defect D-30, Leave Calendar marks holidays / weekends).
// Source: Obsidian HRMNest/Leave Test Cases v4/_build/steplang/spec_flows.json (scenario, preconditions, steps,
// expected, manual_reason). One test per case; the title starts with the case ID so the result attaches to it.
// Added 02-Dec-2026, not run.
//
// Who does what
//   • Admin builds the QA leave type in the Advanced Leave Builder (US3 only) on the Run-as employee's branch,
//     named "QA Auto LP-<case> <stamp>", and removes it at the end (finally).
//   • Restriction checks on Apply Leave are made by the Run-as Employee: Admin and HR hold leave.assign, which
//     skips leave restrictions. The Shift Calendar route (Edit Shift › Apply Leave) exists only for Admin.
//   • Leaves a test made are cancelled at the end. What cannot be undone (a shift removed by an Edit Shift
//     Full Day leave — cancelling does not restore it, D-44 — or a type that would not delete) goes to the
//     clean-up list with logCleanup().
// Test data
//   • The Shift Calendar cases need the Run-as employee rostered on working days in the next five weeks. When no
//     such day is found they allocate the tester's QA shift E2E_QA_SHIFT (as 07-shifts-calendar / 10-flows-leave
//     do); without E2E_QA_SHIFT they skip as test data — they never guess a day.
//   • Company holidays are read from Organization › Holiday Policy and avoided as leave days.
//   • LP-DEF-21: E2E_LV_HOLIDAY_DATE (YYYY-MM-DD, a holiday on the Run-as employee's branch) when set, otherwise
//     the holiday is found in the Holiday Policy list (View Branches).
// App rules kept: no Escape inside an HRMNest form, no networkidle waits, locators scoped to the open sheet.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, needsYes, tableHeaders, startToasts, toastTexts, stamp, testFile, TINY_PDF, field, fill, dialog } = require('../../utils/sanity');
const { pickDate, addDays, isWeekday, listFormat, MONTHS } = require('../../utils/datePicker');
const { envKey, needEmployee, orgName } = require('../../config/environments');
const { waitUntil, logCleanup } = require('../../utils/timeTravel');
const { ApplyLeavePage, LeaveStatusPage } = require('../../pages/LeavePages');
const { AllocationPage, ShiftCalendarPage } = require('../../pages/ShiftPages');
const { HolidayPolicyPage } = require('../../pages/OrganizationPolicyPages');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { pause, waitOrGiveUp } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const MARITAL = ['Single', 'Married', 'Divorced', 'Widowed', 'separated', 'Domestic Partnership', 'Civil Union', 'Other'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
/** The Run-as employee's name / branch; the test skips as test data when missing. */
const NAME = () => needEmployee('NAME', 'leave is applied, read and cancelled for the Run-as employee');
const BRANCH = () => needEmployee('BRANCH', "the QA leave type applies to the Run-as employee's branch");
const QA_SHIFT = process.env.E2E_QA_SHIFT || '';            // tester's QA shift (allocation fallback only)
const YEAR = new Date().getFullYear();
const D = (y, m, d) => new Date(y, m - 1, d);
const today = () => addDays(new Date(), 0);
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const SHIFT_TIME = /\d{1,2}:\d{2}\s*(AM|PM)/i;                                   // a rostered Shift Calendar cell
const RANGE_RE = /\d{1,2} \w{3} \d{4} - \d{1,2} \w{3} \d{4}/;                    // Shift Calendar week range
const DATE_RE = /(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat) (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{2} \d{4}/g;
const MSG = /submitted|Success|Applied|attach|file|Insufficient|balance|error|already|cannot|maximum|minimum|expired/i;
const ok = (m) => /submitted|Success/i.test(m);
const qaName = (id) => `QA Auto ${id} ${stamp()}`;
const qaCode = (id) => `QALP${id.replace(/\D/g, '')}${stamp().slice(-3)}`;

// ---------------- small rules ----------------

/** Case runs only on US3 (Advanced Leave Builder; the cases' preconditions name US3). */
function us3Only(why) { test.skip(envKey !== 'us3', `US3 only: ${why}`); }

/** Marks the failure as the known defect when it is still there (the intended rule is asserted after it). */
function stillPresent(isPresent, id) { if (isPresent) failureType('Known defect', `${id} still present`); }

/** Opens an app address and waits for an element that shows the page is ready (never networkidle). */
async function go(page, path, ready) {
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  if (ready) await waitOrGiveUp(ready, 120_000);
  await pause(page, 2000);
}

/** Text of a locator, whitespace squashed. */
const textOf = async (loc) => squash(await loc.innerText().catch(() => ''));

// ---------------- Leave Policy list (copied from 04-leave-builder-advanced.spec.js) ----------------

/** Signs in as Admin and opens Organization › Leave Policy. */
async function openLP(page) {
  await signIn(page, 'admin');
  await go(page, '/app/organization/leavepolicy', page.getByRole('button', { name: /Leave Builder/i }).first());
}

const policyRow = (page, name) => page.locator('tbody tr').filter({ hasText: name }).first();

/** Types into "Search by Name and Press Enter" and presses Enter; returns the row texts. */
async function searchLP(page, text) {
  const box = page.getByPlaceholder(/Search by Name/i).first();
  await box.fill(text);
  await box.press('Enter');
  await pause(page, 2500);
  return page.locator('tbody tr').evaluateAll((rows) => rows.map((r) => r.innerText.replace(/\s+/g, ' ').trim()));
}

/** Clicks the 🗑️ (delete) icon of a row (last icon of the last cell when it has no name). */
async function deleteIcon(page, name) {
  const row = policyRow(page, name);
  const named = row.locator('[aria-label*="delete" i], [title*="delete" i]').first();
  if (await named.count()) await named.click();
  else {
    const icons = row.locator('td').last().locator('button, [role=button], svg');
    await icons.nth((await icons.count()) - 1).click();
  }
  await pause(page, 2000);
}

/** Removes a "QA Auto" leave type: search → 🗑️ → Remove → search again. Returns what happened. */
async function deleteType(page, name) {
  if (!/^QA Auto /.test(name)) return 'not a QA Auto type — left alone';
  await openLP(page);
  if (!(await searchLP(page, name)).some((r) => r.includes(name))) return 'not in the list';
  await deleteIcon(page, name);
  // The confirmation is a plain overlay ("Do you want to delete this Leave Policy?") with Cancel / Remove
  const box = page.locator('[role=dialog], [role=alertdialog], div').filter({ hasText: /delete/i }).filter({ has: page.getByRole('button', { name: /^Remove$/i }) }).last();
  const mark = await startToasts(page);
  await box.getByRole('button', { name: /^Remove$/i }).last().click();
  const msg = await toastTexts(page, mark, 15_000, /Success|delete|remove|error|cannot|fail/i);
  const still = (await searchLP(page, name)).some((r) => r.includes(name));
  return still ? `still listed after Remove ("${msg || 'no message'}")` : `removed ("${msg || 'no message'}")`;
}

// ---------------- builder controls (copied from 04-leave-builder-advanced.spec.js; no Esc: it closes the builder) ----------------

/** Control that belongs to the n-th label matching `label` inside the builder. */
function ctl(f, label, n = 0) {
  if (n === 0) return field(f, label);
  return f.locator('label').filter({ hasText: label }).nth(n)
    .locator('xpath=following::*[self::input or self::textarea or @role="combobox" or self::button][1]');
}

const optionList = (page) => page.locator('[cmdk-item], [role=option]');
const option = (page, v) => optionList(page).filter({ hasText: new RegExp(`^\\s*${esc(v)}\\s*$`, 'i') }).first();

/** Closes an open drop-down by clicking its own label (not Esc, not outside). */
async function closeList(f, label, n = 0) {
  if (await optionList(f.page()).first().isVisible().catch(() => false)) await f.locator('label').filter({ hasText: label }).nth(n).click({ force: true }).catch(() => {});
}

/** Chooses one or several options of a select (single or multi). */
async function pick(f, label, values, n = 0) {
  const page = f.page();
  const list = [].concat(values).filter((v) => v !== undefined && v !== null && v !== '');
  await ctl(f, label, n).click();
  await page.waitForTimeout(600);
  for (const v of list) await option(page, v).click();
  await closeList(f, label, n);
}

/** Ticks / unticks a check box or switch found by its label. */
async function tick(f, label, on = true) {
  const box = f.getByRole('checkbox', { name: label }).or(f.getByRole('switch', { name: label }))
    .or(f.locator('label').filter({ hasText: label }).first().locator('xpath=preceding::*[@role="checkbox" or @role="switch" or @type="checkbox"][1]')).first();
  const now = (await box.getAttribute('aria-checked').catch(() => null)) === 'true' || await box.isChecked().catch(() => false);
  if (now !== on) await box.click();
  return box;
}

/** Chooses a radio inside the block titled `group` (Restrictions step; from 04-leave-builder-restrictions.spec.js). */
async function radio(f, group, choice) {
  const block = f.getByText(group).first().locator('xpath=ancestor::div[2]');
  await block.getByRole('radio', { name: choice }).or(block.getByText(choice)).first().click();
}

/** Picks a date in the calendar that opens from the control after a label. */
async function pickIn(f, label, date, n = 0) {
  const opener = f.locator('label').filter({ hasText: label }).nth(n).locator('xpath=following::button[1]');
  await pickDate(f.page(), opener, date);
}

/** + Leave Builder › "Advanced Leave Builder" link; skips when this build has none. Returns the builder sheet. */
async function openAdvanced(page) {
  await page.getByRole('button', { name: /Leave Builder/i }).first().click();
  await pause(page, 2000);
  const adv = dialog(page).getByText(/^\s*Advanced Leave Builder\s*$/i).first();
  test.skip(!(await adv.count()), 'Advanced Leave Builder not on this server/build (E04).');
  await adv.click();
  await pause(page, 1500);
  return dialog(page);
}

/** Next in the wizard. */
async function next(f) {
  await f.getByRole('button', { name: /^Next$/i }).last().click();
  await pause(f.page(), 1200);
}

/** One Entitlement Period: Effective After, Accrual, Reset, Carry Forward, Max Balance, Prorate; Save. */
async function addPeriod(f, p) {
  const page = f.page();
  await f.getByRole('button', { name: /Add Entitlement Period/i }).first().click();
  await pause(page, 1000);
  await fill(f, /^Count/i, String(p.after ?? 0));
  await pick(f, /^Unit/i, p.afterUnit || 'Day(s)');
  await pick(f, /^(Status|From)/i, p.from || 'Date of Joining');
  await pick(f, /^Accrual/i, p.accrual);
  if (p.day) await pick(f, /^Day/i, p.day);
  if (p.month) await pick(f, /^Month/i, p.month);
  await fill(f, /No.? ?of Leaves/i, String(p.leaves));
  await pick(f, /^Day/i, p.resetDay || '1', 1).catch(() => {});               // Reset row (second Day / Month)
  await pick(f, /^Month/i, p.resetMonth || 'January', 1).catch(() => {});
  if (p.cfMode) await pick(f, /Percentage|^Unit/i, p.cfMode).catch(() => {});
  await fill(f, /^Count/i, String(p.cfCount ?? 0)).catch(() => {});
  await ctl(f, /^Count/i, 1).fill(String(p.cfCount ?? 0)).catch(() => {});
  await fill(f, /Max Balance/i, String(p.maxBalance ?? 0));
  if (p.prorate) {
    await tick(f, /Prorate Accrual/i);
    await pick(f, /Prorate|Start of Policy|No Prorate/i, p.prorate, 1).catch(() => {});
  }
  await f.getByRole('button', { name: /^Save$/i }).last().click();
  await pause(page, 1200);
}

/** The cases' entitlement: Yearly n on 1 January, Reset Yearly 31 December, Carry Forward 0 %, Prorate "No Prorate" (balance n at once). */
const yearly = (n) => ({ after: 0, afterUnit: 'Day(s)', from: 'Date of Joining', accrual: 'Yearly', day: '1', month: 'January', leaves: n, resetDay: '31', resetMonth: 'December', cfMode: 'Percentage', cfCount: 0, maxBalance: 0, prorate: 'No Prorate' });

/**
 * + Leave Builder › Advanced: Basic Information → Levels of Approval → Entitlement → Applicable to (Gender All, every
 * Marital Status, the Run-as employee's branch) → Restrictions (o.restrictions(f)) → Submit. Moves only with Next.
 * Returns the message shown after Submit.
 */
async function createAdvanced(page, o) {
  const f = await openAdvanced(page);
  await fill(f, /^Leave Name/i, o.name);
  await fill(f, /^Leave Code/i, o.code);
  await pick(f, /^Type/i, o.type || 'Paid').catch(() => {});
  await pick(f, /Employee Visibility/i, 'Yes').catch(() => {});
  await fill(f, /^Description/i, o.description || 'QA Auto');
  await pickIn(f, /Validity From/i, D(YEAR, 1, 1));                          // Validity To left blank
  await next(f);
  if (o.levels) await tick(f, /Levels of Approval/i);
  await next(f);
  await addPeriod(f, o.period);
  await next(f);
  await pick(f, /^Gender/i, 'All').catch(() => {});
  await pick(f, /Marital Status/i, MARITAL).catch(() => {});
  await pick(f, /^Branch/i, [BRANCH()]).catch(() => {});
  await next(f);
  if (o.restrictions) await o.restrictions(f);
  const mark = await startToasts(page);
  await f.getByRole('button', { name: /^Submit$/i }).last().click();
  const msg = await toastTexts(page, mark, 60_000, /Success|Successfully|Error|exists|required|invalid|fail/i);
  if (/Success/i.test(msg)) test.info().annotations.push({ type: 'Created data', description: `Advanced leave type "${o.name}" (${orgName()}, branch ${BRANCH()})` });
  return msg;
}

// ---------------- Leave Balance (copied from 06-leave-balance.spec.js) ----------------

/** Rows of the Leave Balance table shown now: { type: { total, applied, balance } }. */
async function readRowsHere(page) {
  const h = await tableHeaders(page);
  const col = (re) => h.findIndex((x) => re.test(x));
  const [ti, ai, bi] = [col(/^Total/i), col(/Applied/i), col(/^Leave Balance|^Balance/i)];
  const rows = await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())));
  const map = {};
  for (const c of rows) if (c[0] && !/No data/i.test(c[0])) map[c[0]] = { total: Number(c[ti]), applied: Number(c[ai]), balance: Number(c[bi]) };
  return map;
}

/** The signed-in person's own Leave Balance rows. */
async function ownBalances(page) {
  await go(page, '/app/leave/leavebalance', page.locator('thead th').first());
  return readRowsHere(page);
}

/** Admin: Leave Balance › Switch to Admin View › the Run-as employee in the Employee (Name) picker. */
async function balancesFor(page) {
  await go(page, '/app/leave/leavebalance', page.getByRole('button', { name: 'Switch to Admin View' }));
  await page.getByRole('button', { name: 'Switch to Admin View' }).click();
  await pause(page, 2000);
  await page.getByRole('combobox').first().click();
  await page.keyboard.type(NAME().split(' ')[0]);
  await pause(page, 1500);
  await optionList(page).filter({ hasText: NAME() }).first().click();
  await pause(page, 3000);
  return readRowsHere(page);
}

/** Waits (up to 30 min, every minute) until the new type is on the Leave Balance; new Advanced types take 10–30 min. */
async function waitForBalance(page, type, { admin = false } = {}) {
  return waitUntil(page, async () => ((admin ? await balancesFor(page) : await ownBalances(page))[type] || null),
    { minutes: 30, everySec: 60, label: `"${type}" on Leave Balance` });
}

/** Stops the test (classified) when the type never reached the Run-as employee. */
function reached(row, type) {
  if (!row) failureType('Environment issue', `"${type}" not on the Run-as employee's Leave Balance after 30 min (new Advanced types take 10–30 min)`);
  expect(row, `precondition: "${type}" reached the Run-as employee's Leave Balance`).toBeTruthy();
}

// ---------------- Apply Leave / Leave Status (copied from 06-leave-*.spec.js) ----------------

/** The signed-in person applies a leave on Apply Leave; returns the message shown. */
async function applyAsEmployee(page, type, start, end, reason) {
  const apply = new ApplyLeavePage(page);
  await apply.open();
  await apply.chooseType(type);
  await apply.chooseDates(start, end);
  await apply.reason.fill(reason).catch(() => {});
  const mark = await startToasts(page);
  await apply.submit();
  return toastTexts(page, mark, 30_000, MSG);
}

/** Removes the preset Pending chip in the Leave Status filter and applies (Admin View). */
async function removePendingChip(page) {
  await page.getByRole('button', { name: /filter/i }).first().click().catch(() => page.locator('[aria-label*=filter i]').first().click());
  await pause(page, 1500);
  const panel = dialog(page);
  await panel.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
  await panel.getByRole('button', { name: /Apply Filters?/i }).last().click().catch(() => {});
  await pause(page, 2500);
}

/** Admin: Leave Status › Switch to Admin View (all statuses) › search the Run-as employee. */
async function leaveStatusAdmin(page) {
  const ls = new LeaveStatusPage(page);
  await ls.open();
  await ls.switchToAdmin.click();
  await pause(page, 2000);
  await removePendingChip(page);
  await ls.search.fill(NAME());
  await ls.search.press('Enter');
  await pause(page, 2500);
  return ls;
}

/** Admin: the Run-as employee's Leave Status row of `type` starting on `day` ('' when none). */
async function leaveRow(page, type, day) {
  await leaveStatusAdmin(page);
  const row = page.locator('tbody tr').filter({ hasText: type }).filter({ hasText: listFormat(day) }).first();
  return (await row.count()) ? textOf(row) : '';
}

/** Admin cancels every not-yet-cancelled leave of `type` of the Run-as employee (Review › Cancel › Cancel). */
async function cancelLeaves(page, type) {
  await signIn(page, 'admin');
  const left = [];
  for (let i = 0; i < 8; i++) {
    await leaveStatusAdmin(page);
    const row = page.locator('tbody tr').filter({ hasText: type }).filter({ hasNotText: /Cancelled|Rejected/i }).first();
    if (!(await row.count())) break;
    const what = await textOf(row);
    await row.click();
    const review = dialog(page);
    await waitOrGiveUp(review, 30_000);
    const cancel = review.getByRole('button', { name: /^\s*Cancel\s*$/i }).first();
    if (!(await cancel.count())) { left.push(`${what} (no Cancel button)`); break; }
    await cancel.click();
    await page.waitForTimeout(1000);
    const confirm = page.locator('[role=dialog], [role=alertdialog]').filter({ hasText: /Cancel Leave Request|Are you sure/i }).last();
    const mark = await startToasts(page);
    await confirm.getByRole('button', { name: /^\s*Cancel\s*$/i }).last().click();
    const msg = await toastTexts(page, mark, 30_000, /Cancelled|error|fail/i);
    if (!/Cancelled/i.test(msg)) { left.push(`${what} ("${msg || 'no message'}")`); break; }
    test.info().annotations.push({ type: 'Note', description: `Cancelled at the end: ${what}` });
  }
  if (left.length) logCleanup(`Leave of "${type}" for ${NAME()} in ${orgName()} not cancelled: ${left.join(' / ')} — cancel by hand.`);
}

/** End of every write test: cancel the leaves it made, then remove its QA leave type. Never throws. */
async function cleanUp(page, type) {
  try { await cancelLeaves(page, type); } catch (e) {
    logCleanup(`Leaves of "${type}" for ${NAME()} in ${orgName()}: cancelling stopped (${squash(e.message).slice(0, 100)}) — cancel by hand.`);
  }
  try {
    const r = await deleteType(page, type);
    if (/^removed|^not in the list/.test(r)) test.info().annotations.push({ type: 'Note', description: `Leave type "${type}": ${r}` });
    else logCleanup(`Leave type "${type}" in ${orgName()}: ${r} — remove by hand.`);
  } catch (e) {
    logCleanup(`Leave type "${type}" in ${orgName()}: removing stopped (${squash(e.message).slice(0, 100)}) — remove by hand.`);
  }
}

// ---------------- days to use: holidays, days already on leave, free working days ----------------

/** Company holidays (Organization › Holiday Policy, every page): [{ key: "Wed Dec 09 2026", date, name, text }]. */
async function holidayRows(page) {
  const hol = new HolidayPolicyPage(page);
  await go(page, '/app/organization/holidaypolicy', hol.addButton);
  const out = [];
  for (let p = 1; p <= 20; p++) {
    for (const text of await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => r.innerText.replace(/\s+/g, ' ').trim()))) {
      const key = (text.match(DATE_RE) || [])[0];
      if (key) out.push({ key, date: new Date(key), name: squash(text.split('(')[0]), text });
    }
    const m = (await hol.pager.innerText().catch(() => '')).match(/(\d+) to (\d+) of (\d+)/);
    if (!m || Number(m[2]) >= Number(m[3])) break;
    await hol.nextPageButton.click().catch(() => {});
    await page.waitForTimeout(1500);
  }
  return out;
}

/** Admin: dates not to use — company holidays and the Run-as employee's days already on (not cancelled) leave. */
async function avoidDates(page) {
  const avoid = new Set((await holidayRows(page)).map((h) => h.key));
  await leaveStatusAdmin(page);
  for (const r of await page.locator('tbody tr').evaluateAll((rs) => rs.map((x) => x.innerText.replace(/\s+/g, ' ')))) {
    if (!/Cancelled|Rejected/i.test(r)) for (const d of r.match(DATE_RE) || []) avoid.add(d);
  }
  return avoid;
}

/** Employee: first weekday ≥ `from` days ahead that is not avoided and not in their own Leave Status list. */
async function freeWorkday(page, avoid, from = 14) {
  const ls = new LeaveStatusPage(page);
  await ls.open();
  const listed = (await ls.listedStartDates()).join(' ');
  let d = addDays(today(), from);
  while (!isWeekday(d) || avoid.has(listFormat(d)) || listed.includes(listFormat(d))) d = addDays(d, 1);
  return d;
}

// ---------------- Shift Calendar (from 07-shifts-calendar.spec.js and pages/ShiftPages.js) ----------------

/**
 * Admin Shift Calendar on the week of `date`: the Run-as employee's 7 cells, the week's first day and col(d) — the
 * column of a day counted from the range text (the week may start on Saturday on some builds, OI-743).
 */
async function weekCells(page, date) {
  const cal = new ShiftCalendarPage(page);
  await cal.open();
  const cells = await cal.adminWeekOf(NAME(), date);
  const range = squash(await page.getByText(RANGE_RE).first().innerText().catch(() => ''));
  const start = addDays(new Date(range.split(' - ')[0]), 0);
  return { cells, start, col: (d) => Math.round((addDays(d, 0) - start) / 86_400_000) };
}

/** Locator of the Run-as employee's cell in column `i` of the week shown. */
const cellAt = (page, i) => page.locator(`[title="${NAME()}"]`).first().locator('xpath=../../following-sibling::div').nth(i);

/** A cell shows a shift (time range) and is not Off Duty. */
const rostered = (cell) => SHIFT_TIME.test(cell || '') && !/Off Duty/i.test(cell || '');

/** Manual Allocation of the QA shift for the Run-as employee, start…end (copied from 07-shifts-calendar.spec.js). */
async function allocate(page, start, end) {
  const alloc = new AllocationPage(page);
  await alloc.openManual();
  await page.getByRole('combobox').first().click();
  await page.locator('[cmdk-item]').filter({ hasText: new RegExp(`^\\s*${esc(QA_SHIFT)}\\s*$`) }).first().click();
  const pk = () => page.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ });
  await pickDate(page, pk().nth(0), start);
  await pickDate(page, pk().nth(1), end);
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await pause(page, 4000);
  await page.getByRole('button', { name: /Add Staff/i }).first().click();
  const panel = page.locator('[role="dialog"]').filter({ hasText: 'Add/Remove Staff' }).last();
  await panel.getByText(/Assign Staff/i).first().locator('xpath=following-sibling::div').click().catch(() => panel.getByText(/Assign Staff/i).first().click());
  await pause(page, 1000);
  await panel.getByRole('combobox').last().click();
  await pause(page, 1000);
  await page.locator('[cmdk-item]').filter({ hasText: NAME() }).first().click();
  await panel.getByRole('switch').first().click().catch(() => {});
  await panel.getByRole('button', { name: 'Done' }).click();
  const m = await startToasts(page);
  await page.getByRole('button', { name: 'Allocate', exact: true }).click();
  const t = await toastTexts(page, m, 60_000, /Allocation|Success|Error|exists/i);
  if (/Success/i.test(t)) logCleanup(`Allocation "${QA_SHIFT}" ${listFormat(start)}–${listFormat(end)} for ${NAME()} in ${orgName()} (made by the test for a rostered day) — remove if not wanted.`);
  return t;
}

/** Working days (future, not avoided) on which the Run-as employee is rostered, scanning the next five weeks. */
async function scanRostered(page, avoid, from) {
  const found = [];
  for (let w = 1; w <= 5; w++) {
    const { cells, start } = await weekCells(page, addDays(today(), 7 * w));
    test.skip(cells === null, `Test data: ${NAME()} is not listed on Shifts › Shift Calendar (Admin View).`);
    for (let i = 0; i < 7; i++) {
      const d = addDays(start, i);
      if (d >= from && isWeekday(d) && !avoid.has(listFormat(d)) && rostered(cells[i]) && !found.some((x) => +x === +d)) found.push(d);
    }
  }
  return found;
}

/** `n` rostered working days (allocates E2E_QA_SHIFT when too few); skips as test data rather than guess. */
async function rosteredDays(page, n, avoid) {
  const from = addDays(today(), 7);
  let found = await scanRostered(page, avoid, from);
  if (found.length < n && QA_SHIFT) {
    for (let d = addDays(today(), 21), made = 0; made < n - found.length && d < addDays(today(), 35); d = addDays(d, 1)) {
      if (!isWeekday(d) || avoid.has(listFormat(d)) || found.some((x) => +x === +d)) continue;
      await allocate(page, d, d);
      made += 1;
    }
    found = await scanRostered(page, avoid, from);
  }
  test.skip(found.length < n, `Test data: ${NAME()} needs a shift on ${n} working day(s) in the next 5 weeks (Shifts › Shift Calendar)${QA_SHIFT ? `; allocating "${QA_SHIFT}" did not give them` : ' — allocate the Run-as employee, or set E2E_QA_SHIFT to a QA shift they can be allocated to'}.`);
  return found.slice(0, n);
}

/** Monday–Friday of one week (next five weeks) with the Run-as employee rostered every day, none avoided. */
async function rosteredWeek(page, avoid) {
  const tryWeeks = async () => {
    for (let w = 1; w <= 5; w++) {
      const { cells, start } = await weekCells(page, addDays(today(), 7 * w));
      test.skip(cells === null, `Test data: ${NAME()} is not listed on Shifts › Shift Calendar (Admin View).`);
      const i0 = [...Array(7).keys()].find((i) => addDays(start, i).getDay() === 1);
      if (i0 === undefined || i0 + 4 > 6) continue;
      const week = [0, 1, 2, 3, 4].map((k) => addDays(start, i0 + k));
      if (week.every((d, k) => d > today() && !avoid.has(listFormat(d)) && rostered(cells[i0 + k]))) return week;
    }
    return null;
  };
  let week = await tryWeeks();
  if (!week && QA_SHIFT) {
    let mon = addDays(today(), 21);
    while (mon.getDay() !== 1 || [0, 1, 2, 3, 4].some((k) => avoid.has(listFormat(addDays(mon, k))))) mon = addDays(mon, 1);
    await allocate(page, mon, addDays(mon, 4));
    week = await tryWeeks();
  }
  test.skip(!week, `Test data: ${NAME()} needs a shift on Monday–Friday of one week in the next 5 weeks (no holiday, no leave)${QA_SHIFT ? `; allocating "${QA_SHIFT}" did not give one` : ' — allocate the Run-as employee, or set E2E_QA_SHIFT'}.`);
  return week;
}

/** The label's combobox inside the Edit Shift sheet. */
const comboAfter = (scope, label) => scope.locator('label').filter({ hasText: label }).first().locator('xpath=following::*[@role="combobox"][1]');

/** Admin: Shift Calendar › the Run-as employee's shift cell on `day` › Edit Shift › tick Apply Leave. Returns { panel, form, cell }. */
async function openApplyPanel(page, day) {
  const { cells, col } = await weekCells(page, day);
  const cell = cellAt(page, col(day));
  const shift = cell.getByText(SHIFT_TIME).first();
  if (await shift.count()) await shift.click(); else await cell.click();
  await pause(page, 1500);
  let panel = page.locator('[role=dialog]').last();
  if (!(await panel.getByText('Apply Leave').count())) {                       // some builds show an "Edit Shift" choice first
    await page.getByRole('button', { name: /^\s*Edit Shift\s*$/i }).or(page.getByText(/^\s*Edit Shift\s*$/)).first().click().catch(() => {});
    await pause(page, 1500);
    panel = page.locator('[role=dialog]').last();
  }
  await panel.getByText('Apply Leave').first().click();                        // ticks Apply Leave
  await page.waitForTimeout(800);
  return { panel, form: await textOf(panel), cell: (cells || [])[col(day)] || '' };
}

/** In the open Edit Shift sheet: Leave Type, Leave Duration Full Day, Reason (when shown) › Apply. Returns the message. */
async function applyInPanel(page, panel, type, reason) {
  await comboAfter(panel, /Leave Type/).click();
  await page.waitForTimeout(800);
  await option(page, type).click();
  await comboAfter(panel, /Leave Duration/).click();
  await page.waitForTimeout(600);
  await option(page, 'Full Day').click();
  const reasonBox = panel.locator('textarea').first();
  if (reason && await reasonBox.count()) await reasonBox.fill(reason);
  const mark = await startToasts(page);
  await panel.getByRole('button', { name: /^\s*Apply\s*$/ }).last().click();
  return toastTexts(page, mark, 30_000, MSG);
}

/** An accepted Edit Shift Full Day leave removes that day's shift; cancelling the leave does not restore it (D-44). */
function shiftLost(day) {
  logCleanup(`Roster: ${NAME()}'s shift on ${listFormat(day)} in ${orgName()} was removed by an Edit Shift Full Day leave (cancelling does not restore it, D-44) — re-allocate if needed.`);
}

// ---------------- Leave Calendar and weekends (LP-DEF-21) ----------------

/** A company holiday on `branch`: E2E_LV_HOLIDAY_DATE, else the Holiday Policy row nearest today whose View Branches lists the branch (or All). */
async function holidayForBranch(page, branch) {
  if (process.env.E2E_LV_HOLIDAY_DATE) return { date: new Date(`${process.env.E2E_LV_HOLIDAY_DATE}T00:00:00`), name: '', how: 'E2E_LV_HOLIDAY_DATE' };
  const hol = new HolidayPolicyPage(page);
  await go(page, '/app/organization/holidaypolicy', hol.addButton);
  const isBranch = (t) => new RegExp(`(^|[^\\w])${esc(branch)}([^\\w]|$)`, 'i').test(t) || /\bAll Branches\b/i.test(t);
  const matched = [];
  let stop = false;                                                            // set when the list had to be reloaded (paging lost)
  for (let p = 1; p <= 3 && !stop; p++) {                                      // the first three pages of the list
    const rows = page.locator('tbody tr');
    for (let i = 0; i < await rows.count() && !stop; i++) {
      const text = await textOf(rows.nth(i));
      const key = (text.match(DATE_RE) || [])[0];
      if (!key) continue;
      let branches = text;
      const link = rows.nth(i).getByText(/View Branches/i).first();
      if (await link.count()) {                                                // read-only "View Branches" window, closed by its own button
        await link.click();
        await page.waitForTimeout(1200);
        const box = dialog(page);
        branches = await textOf(box);
        const close = box.getByRole('button', { name: /close|✕|×|^OK$/i }).first();
        if (await close.count()) { await close.click(); await page.waitForTimeout(800); } else { await go(page, '/app/organization/holidaypolicy', hol.addButton); stop = true; }
      }
      if (isBranch(branches)) matched.push({ date: new Date(key), name: squash(text.split('(')[0]), how: `Holiday Policy row "${text.slice(0, 80)}"` });
    }
    const m = (await hol.pager.innerText().catch(() => '')).match(/(\d+) to (\d+) of (\d+)/);
    if (stop || !m || Number(m[2]) >= Number(m[3])) break;
    await hol.nextPageButton.click().catch(() => {});
    await page.waitForTimeout(1500);
  }
  // nearest upcoming holiday first, else the latest past one
  const t0 = +today();
  matched.sort((a, b) => ((+a.date >= t0 ? 0 : 1) - (+b.date >= t0 ? 0 : 1)) || (+a.date >= t0 ? +a.date - +b.date : +b.date - +a.date));
  return matched[0] || null;
}

/**
 * Weekend days of an employee: their Weekend Holidays (profile, read only) → Organization › Weekend Policy types
 * ("All-Sunday" → Sunday). Adapted from utils/orgFacts.js weekendDayOf, returning every day. Nothing is saved.
 */
async function weekendDaysOf(page, name) {
  const list = new EmployeeListPage(page);
  await list.open();
  await list.searchFor(name);
  await pause(page, 1500);
  const card = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').locator('div').filter({ hasText: new RegExp(esc(name), 'i') }).filter({ hasText: /Branch/ }).last();
  const pencil = card.locator('svg.lucide-pencil, svg[class*="pen" i]').first();
  if (!(await pencil.count())) return { days: [], policies: [], types: [] };
  await (await pencil.evaluateHandle((s) => s.closest('button, a, [class*="cursor"]') || s)).asElement().click();
  await pause(page, 4000);
  const combo = page.locator('label').filter({ hasText: /Weekend Holidays/i }).first().locator('xpath=following::*[@role="combobox"][1]');
  // chips of the multi-select, one per line (or comma / × separated)
  const policies = String(await combo.innerText().catch(() => '')).split(/\s*[,×\n]+\s*/).map(squash).filter((p) => p && !/^select/i.test(p));
  await go(page, '/app/organization/weekendpolicy', page.locator('tbody tr').first());
  const rows = await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())));
  const types = []; const days = [];
  for (const p of policies) {
    const row = rows.find((r) => squash(r[0]).toLowerCase() === p.toLowerCase());
    const type = row ? squash(row[1]) : '';
    types.push(`${p}: ${type || '?'}`);
    const day = DAYS.find((d) => new RegExp(`^All[-\\s]+${d}$`, 'i').test(type));
    if (day && !days.includes(day)) days.push(day);
  }
  return { days, policies, types };
}

/** The month shown on the Leave Calendar, e.g. "December 2026". */
async function monthHeading(page) {
  const label = page.locator('.rbc-toolbar-label').first();
  const t = (await label.count()) ? await textOf(label) : await textOf(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').first());
  return (t.match(new RegExp(`(${MONTHS.join('|')}) \\d{4}`)) || [''])[0];
}

/** The month arrow (named Next/Back when it has a name, else a chevron icon, else the button beside the heading). */
async function monthArrow(page, dir) {
  const named = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByRole('button', { name: dir === 'next' ? /^(Next|›|>|Next month)$/i : /^(Back|Previous|‹|<|Previous month)$/i }).first();
  if (await named.count()) return named;
  const icon = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').locator(dir === 'next' ? 'button:has(svg[class*="chevron-right" i]), button:has(svg[class*="arrow-right" i])' : 'button:has(svg[class*="chevron-left" i]), button:has(svg[class*="arrow-left" i])').first();
  if (await icon.count()) return icon;
  return page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(new RegExp(`^\\s*(${MONTHS.join('|')}) \\d{4}\\s*$`)).first().locator(dir === 'next' ? 'xpath=following::button[1]' : 'xpath=preceding::button[1]');
}

/** Moves the Leave Calendar to the month of `date`; true when that month is shown. */
async function toMonth(page, date) {
  const want = date.getFullYear() * 12 + date.getMonth();
  for (let i = 0; i < 30; i++) {
    const m = (await monthHeading(page)).match(/^(\w+) (\d{4})$/);
    if (!m) return false;
    const now = Number(m[2]) * 12 + MONTHS.indexOf(m[1]);
    if (now === want) return true;
    await (await monthArrow(page, now < want ? 'next' : 'back')).click();
    await page.waitForTimeout(1500);
  }
  return false;
}

/** Day cells of the month grid (react-big-calendar): { day, off, today, bg, cls, text } — cls without rbc-today/now. */
async function monthCells(page) {
  return page.evaluate(() => {
    const out = [];
    for (const row of document.querySelectorAll('.rbc-month-row')) {
      const bgs = [...row.querySelectorAll('.rbc-day-bg')];
      const dates = [...row.querySelectorAll('.rbc-date-cell')];
      dates.forEach((c, i) => {
        const bg = bgs[i];
        const strip = (s) => String(s || '').split(/\s+/).filter((x) => x && !/^rbc-(today|now|selected-cell|current)$/.test(x)).sort().join(' ');
        out.push({
          day: parseInt(c.innerText, 10), off: c.classList.contains('rbc-off-range'),
          today: !!bg && bg.classList.contains('rbc-today'),
          bg: bg ? getComputedStyle(bg).backgroundColor : '', cls: `${strip(bg && bg.className)} | ${strip(c.className)}`,
          text: c.innerText.replace(/\s+/g, ' ').trim(),
        });
      });
    }
    return out;
  });
}

test.describe('E2E › Organization › Leave Policy › Leave Test Cases v4 flows (LP-RES-14, LP-RES-26, LP-DEF-03, LP-DEF-21)', () => {

  // ======================= LP-RES-14 Enable File Upload, days blank =======================

  test('LP-RES-14 Enable File Upload requires an attachment @e2e @org-leave-policy @negative', async ({ page }) => {
    expected('Step 2 refused: "Please attach a file." Step 3 accepted; the file is shown on the leave.');
    us3Only('Advanced Leave Builder (case precondition: US3).');
    needsYes('LP-RES-14', "creates a QA Auto leave type on the Run-as employee's branch and one leave of the Run-as employee; both removed at the end");
    BRANCH(); NAME();
    test.setTimeout(60 * 60_000);
    const type = qaName('LP-RES-14');
    const pdf = testFile('qa-auto-lp-res-14.pdf', TINY_PDF);
    let attempted = false;
    try {
      // Preconditions (Admin): company holidays to avoid; type Yearly 12, No Prorate, Enable File Upload ticked, days blank
      await signIn(page, 'admin');
      const avoid = new Set((await holidayRows(page)).map((h) => h.key));
      await openLP(page);
      attempted = true;
      const created = await createAdvanced(page, { name: type, code: qaCode('LP-RES-14'), period: yearly(12), restrictions: (f) => tick(f, /Enable File Upload/i) });
      expect(created, 'precondition: LP-RES-14 leave type created').toMatch(/Success/i);
      // The type reaches the Employee (restrictions are checked as the Employee: Admin skips them)
      await signIn(page, 'employee');
      const bal = await waitForBalance(page, type);
      reached(bal, type);
      const day = await freeWorkday(page, avoid, 14);
      // 1.–2. Apply Leave: the type, next free working day, Full Day, Reason, no file › Submit
      const apply = new ApplyLeavePage(page);
      await apply.open();
      await apply.chooseType(type);
      await apply.chooseDates(day, day);
      await apply.reason.fill('File upload test');
      let mark = await startToasts(page);
      await apply.submit();
      const t1 = await toastTexts(page, mark, 20_000, MSG);
      await pause(page, 1500);
      const modal = page.locator('[role=dialog]').filter({ has: page.locator('input[type=file]') }).last();
      const modalOpen = await modal.isVisible().catch(() => false);
      const m1 = modalOpen ? await textOf(modal) : '';
      // 3. Same form: attach the PDF in the file control (the Upload Document window when it opened) › Submit
      let route = 'Apply Leave form';
      mark = await startToasts(page);
      if (modalOpen) {
        route = 'Upload Document window';
        await modal.locator('input[type=file]').first().setInputFiles(pdf);
        await modal.getByRole('button', { name: /^\s*(Submit|Upload|Save|Done)\s*$/i }).last().click();
      } else if (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input[type=file]').count()) {
        await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input[type=file]').first().setInputFiles(pdf);
        await apply.submit();
      } else route = 'no file control found';
      const t2 = route === 'no file control found' ? '' : await toastTexts(page, mark, 30_000, MSG);
      // 4. Admin: Leave Status › Admin View › the LP-RES-14 leave › Review Leave Request: is the file shown?
      await signIn(page, 'admin');
      await leaveStatusAdmin(page);
      const row = page.locator('tbody tr').filter({ hasText: type }).filter({ hasText: listFormat(day) }).first();
      let review = ''; let fileShown = false;
      if (await row.count()) {
        await row.click();
        const dlg = dialog(page);
        await waitOrGiveUp(dlg, 30_000);
        review = await textOf(dlg);
        fileShown = /qa-auto-lp-res-14|\.pdf\b/i.test(review)
          || (await dlg.locator('a[href], iframe, embed, object').count()) > 0
          || (await dlg.getByRole('button', { name: /View (File|Document|Attachment)|Download/i }).count()) > 0;
      }
      actual(`Applied by the Run-as Employee (steps say Admin View; Admin skips restrictions). Day ${listFormat(day)}; balance before ${JSON.stringify(bal)}. Step 2 (no file): toast "${t1 || 'none'}"${modalOpen ? `, window "${m1.slice(0, 200)}"` : ', no window'}. Step 3 (file via ${route}): "${t2 || 'none'}". Step 4: leave row ${(await row.count()) ? 'found' : 'not found'}; Review "${review.slice(0, 300)}"; file shown ${fileShown}.`);
      expect(ok(t1), 'step 2 not submitted').toBe(false);
      expect(`${t1} ${m1}`).toContain('Please attach a file.');
      expect(t2).toMatch(/submitted|Success/i);
      expect(fileShown, 'file shown on the leave').toBe(true);
    } finally {
      if (attempted) await cleanUp(page, type);
    }
  });

  // ======================= LP-RES-26 Shift Calendar › Edit Shift › Apply Leave =======================

  test('LP-RES-26 Shift Calendar leave approved at once, Restrictions still apply @e2e @org-leave-policy @negative', async ({ page }) => {
    expected('(a) created with status Approved at once. (b) refused with the insufficient-balance message.');
    us3Only('Advanced Leave Builder (case precondition: US3).');
    needsYes('LP-RES-26', "creates a QA Auto leave type and Shift Calendar leave for the Run-as employee (a Full Day leave removes that day's shift; may allocate E2E_QA_SHIFT); leave cancelled and type removed at the end");
    BRANCH(); NAME();
    test.setTimeout(75 * 60_000);
    const type = qaName('LP-RES-26');
    let attempted = false;
    try {
      // Preconditions (Admin): two rostered working days; type with Exceed Leave Balance = Don't Allow and balance 1
      await signIn(page, 'admin');
      const avoid = await avoidDates(page);
      const [dayA, dayB] = await rosteredDays(page, 2, avoid);
      await openLP(page);
      attempted = true;
      const created = await createAdvanced(page, { name: type, code: qaCode('LP-RES-26'), period: yearly(1), restrictions: (f) => radio(f, /Exceed Leave Balance/i, /Don.t Allow/i) });
      expect(created, 'precondition: LP-RES-26 leave type created').toMatch(/Success/i);
      const bal = await waitForBalance(page, type, { admin: true });
      reached(bal, type);
      // 1.–2. (a) Shift Calendar › the employee's shift on day A › Edit Shift › Apply Leave › type, Full Day › Apply
      const pa = await openApplyPanel(page, dayA);
      const ma = await applyInPanel(page, pa.panel, type, 'Shift Calendar leave (a)');
      if (/Applied Successfully|Success/i.test(ma)) shiftLost(dayA);
      // 3. Leave Status (Admin View): status of the (a) leave
      const rowA = await leaveRow(page, type, dayA);
      // 4. (b) Shift Calendar › a later shift › Edit Shift › Apply Leave: a 2-day range is asked for
      const pb = await openApplyPanel(page, dayB);
      const pickers = pb.panel.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ });
      const hasDates = (await pickers.count()) >= 2;
      actual(`Balance before ${JSON.stringify(bal)}. (a) ${listFormat(dayA)} (cell "${pa.cell}"): "${ma || 'none'}"; Leave Status row "${rowA || 'not found'}". (b) ${listFormat(dayB)}: Edit Shift sheet "${pb.form.slice(0, 200)}" — date range fields ${hasDates ? 'shown' : 'not shown'}.`);
      expect(ma, '(a) accepted').toMatch(/Applied Successfully|Success/i);
      expect(rowA, '(a) Approved at once').toMatch(/Approved/);
      test.fixme(!hasDates, "Step 4 asks for a start and end date covering 2 working days, but Edit Shift › Apply Leave has no Start / End Date (one day at a time, as noted in LP-DEF-03 on 02-Dec-2026): the case wording needs the tester's revision. (a) was checked above.");
      let endB = addDays(dayB, 1);
      while (!isWeekday(endB) || avoid.has(listFormat(endB))) endB = addDays(endB, 1);
      await pickDate(page, pickers.nth(0), dayB);
      await pickDate(page, pickers.nth(1), endB);
      const mb = await applyInPanel(page, pb.panel, type, 'Shift Calendar leave (b)');
      if (/Applied Successfully|Success/i.test(mb)) { shiftLost(dayB); shiftLost(endB); }
      actual(`(b) ${listFormat(dayB)}–${listFormat(endB)}: "${mb || 'none'}".`);
      expect(mb, '(b) not accepted').not.toMatch(/Applied Successfully|Success/i);
      expect(mb).toMatch(/Insufficient leave balance/i);
    } finally {
      if (attempted) await cleanUp(page, type);
    }
  });

  // ======================= LP-DEF-03 defect D-39 re-test =======================

  test('LP-DEF-03 D-39 re-test: Exceed Leave Balance Don\'t Allow on Apply Leave and Shift Calendar @e2e @org-leave-policy @negative', async ({ page }) => {
    expected('Apply Leave (Employee, 5 days): refused with "Insufficient leave balance. Available: 3 day(s)."; balance stays 3. Shift Calendar (Admin, one day at a time): Monday, Tuesday and Wednesday are accepted and approved automatically (balance 0); Thursday and Friday are refused with "Insufficient leave balance. Available: 0 day(s)." The balance ends at 0 and never goes negative.');
    us3Only('Advanced Leave Builder; defect re-test on the current US3 build.');
    needsYes('LP-DEF-03', 'creates a QA Auto leave type, a refused 5-day application and up to 5 Shift Calendar leaves for the Run-as employee (each removes that day\'s shift; may allocate E2E_QA_SHIFT); leaves cancelled and type removed at the end');
    BRANCH(); NAME();
    test.setTimeout(90 * 60_000);
    const type = qaName('LP-DEF-03');
    let attempted = false;
    try {
      // Week to use (Admin): Monday–Friday all rostered, no holiday, no leave yet
      await signIn(page, 'admin');
      const avoid = await avoidDates(page);
      const week = await rosteredWeek(page, avoid);
      // 1.–7. Advanced Leave Builder: Paid, Visibility Yes, Validity From 01-Jan; Levels of Approval on; Yearly 3 on 1 January,
      //        Reset Yearly 31 December, Carry Forward 0 %, Prorate "No Prorate"; Gender All, every Marital Status, the branch;
      //        Restrictions: Exceed Leave Balance = Don't Allow › Submit
      await openLP(page);
      attempted = true;
      const created = await createAdvanced(page, { name: type, code: qaCode('LP-DEF-03'), type: 'Paid', description: "Don't Allow re-test", levels: true, period: yearly(3), restrictions: (f) => radio(f, /Exceed Leave Balance/i, /Don.t Allow/i) });
      expect(created, 'step 7: LP-DEF-03 leave type created').toMatch(/Success/i);
      // 8. Admin Leave Balance (Admin View, the Employee): waits until the type has reached her
      const b8 = await waitForBalance(page, type, { admin: true });
      reached(b8, type);
      // 9. Employee: Apply Leave Monday–Friday (5 working days), Full Day, "Exceed test" › Submit
      await signIn(page, 'employee');
      const m9 = await applyAsEmployee(page, type, week[0], week[4], 'Exceed test');
      // 10. Employee Leave Balance
      const b10 = (await ownBalances(page))[type];
      // 11. Admin: Shift Calendar › the Employee's cell, Monday … Friday, one day at a time › Edit Shift › Apply Leave › Full Day › Apply
      await signIn(page, 'admin');
      const perDay = [];
      for (const d of week) {
        const p = await openApplyPanel(page, d);
        const msg = await applyInPanel(page, p.panel, type);
        if (/Applied Successfully|Success/i.test(msg)) shiftLost(d);
        const b = (await balancesFor(page))[type];
        perDay.push({ d, msg, balance: b ? b.balance : NaN });
      }
      // Statuses of the Shift Calendar leaves (Leave Status, Admin View)
      await leaveStatusAdmin(page);
      const rows = await page.locator('tbody tr').filter({ hasText: type }).evaluateAll((rs) => rs.map((r) => r.innerText.replace(/\s+/g, ' ').trim()));
      const statusOf = (d) => rows.find((r) => r.includes(listFormat(d)) && !/Cancelled|Rejected/i.test(r)) || '';
      // 12. Admin Leave Balance at the end
      const b12 = (await balancesFor(page))[type];
      actual(`Week ${listFormat(week[0])}–${listFormat(week[4])}. Step 8 (Admin): ${JSON.stringify(b8)}. Step 9 (Employee, 5 days): "${m9 || 'none'}". Step 10: ${JSON.stringify(b10)}. Step 11: ${perDay.map((x) => `${DAYS[x.d.getDay()]} "${x.msg || 'none'}" → balance ${x.balance}; status "${statusOf(x.d) || '—'}"`).join(' | ')}. Step 12: ${JSON.stringify(b12)}.`);
      stillPresent(ok(m9) || perDay.slice(3).some((x) => /Applied Successfully|Success/i.test(x.msg)) || perDay.some((x) => x.balance < 0), 'D-39 (Exceed Leave Balance "Don\'t Allow" ignored)');
      expect(m9).toContain('Insufficient leave balance. Available: 3 day(s).');
      expect(b10 && b10.balance, 'balance stays 3').toBe(3);
      for (const x of perDay.slice(0, 3)) {
        expect(x.msg, `${DAYS[x.d.getDay()]} accepted`).toMatch(/Applied Successfully|Success/i);
        expect(statusOf(x.d), `${DAYS[x.d.getDay()]} approved automatically`).toMatch(/Approved/);
      }
      for (const x of perDay.slice(3)) expect(x.msg, `${DAYS[x.d.getDay()]} refused`).toContain('Insufficient leave balance. Available: 0 day(s).');
      for (const x of perDay) expect(x.balance, `balance after ${DAYS[x.d.getDay()]} never negative`).toBeGreaterThanOrEqual(0);
      expect(b12 && b12.balance, 'balance ends at 0').toBe(0);
    } finally {
      if (attempted) await cleanUp(page, type);
    }
  });

  // ======================= LP-DEF-21 defect D-30 re-test (read only) =======================

  test('LP-DEF-21 D-30 re-test: Leave Calendar marks holidays and weekends @e2e @org-leave-policy', async ({ page }) => {
    expected('Holidays and weekends are marked.');
    us3Only('defect re-test on the current US3 build (case precondition).');
    const branch = BRANCH(); const name = NAME();
    test.setTimeout(20 * 60_000);
    // 1. A month with a company holiday on the Run-as employee's branch; her weekend days
    await signIn(page, 'admin');
    const hol = await holidayForBranch(page, branch);
    test.skip(!hol, `Test data: no company holiday for branch "${branch}" found in Organization › Holiday Policy (first 3 pages) — add one or set E2E_LV_HOLIDAY_DATE=YYYY-MM-DD.`);
    const wk = await weekendDaysOf(page, name);
    test.skip(!wk.days.length, `Test data: weekend days of ${name} not readable (Weekend Holidays "${wk.policies.join(', ') || 'none'}"; Weekend Policy types ${wk.types.join(', ') || 'none'}).`);
    // 2. Leave › Leave Calendar › Switch to Admin View
    await go(page, '/app/leave/leaveCalendar', page.getByRole('button', { name: 'Switch to Admin View' }));
    await page.getByRole('button', { name: 'Switch to Admin View' }).click();
    await pause(page, 2500);
    // 3. Move to the holiday's month
    const atMonth = await toMonth(page, hol.date);
    await pause(page, 1500);
    // 4. Read the holiday cell and every weekend cell of the month
    const cells = (await monthCells(page)).filter((c) => !c.off && c.day > 0);
    const y = hol.date.getFullYear(); const mo = hol.date.getMonth();
    const isWeekend = (n) => wk.days.includes(DAYS[new Date(y, mo, n).getDay()]);
    const key = (c) => `${c.bg} | ${c.cls}`;
    // baseline = the look most plain working days of the month share (not weekend, not the holiday, not today)
    const counts = {};
    for (const c of cells.filter((x) => !isWeekend(x.day) && x.day !== hol.date.getDate() && !x.today)) counts[key(c)] = (counts[key(c)] || 0) + 1;
    const baseline = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0] || '';
    const marked = (c) => key(c) !== baseline || /[A-Za-z]/.test(c.text);   // other colour / class than a plain working day, or a label
    const holCell = cells.find((c) => c.day === hol.date.getDate());
    const bars = (await page.locator('.rbc-event').allInnerTexts().catch(() => [])).map(squash);
    const holEvent = !!hol.name && bars.some((b) => b.includes(hol.name));
    const holMarked = !!holCell && (marked(holCell) || holEvent);
    const weekendCells = cells.filter((c) => isWeekend(c.day));
    const unmarked = weekendCells.filter((c) => !marked(c)).map((c) => c.day);
    actual(`Holiday ${listFormat(hol.date)} "${hol.name}" (${hol.how}); weekend days ${wk.days.join(', ')} (${wk.types.join('; ')}). Calendar at month ${atMonth ? 'reached' : 'NOT reached'} ("${await monthHeading(page)}"); ${cells.length} day cells; plain working day "${baseline}". Holiday cell ${holCell ? `"${key(holCell)}" text "${holCell.text}"` : 'not found'}, holiday bar ${holEvent} → marked ${holMarked}. Weekend cells ${weekendCells.length}, not marked: ${unmarked.join(', ') || 'none'}.`);
    stillPresent(!holMarked || unmarked.length > 0, 'D-30 / ADO 9953 (holidays / weekends not marked)');
    expect(atMonth, "calendar moved to the holiday's month").toBe(true);
    expect(cells.length, 'day cells read').toBeGreaterThan(0);
    expect(holMarked, 'holiday marked').toBe(true);
    expect(weekendCells.length).toBeGreaterThan(0);
    expect(unmarked, 'every weekend cell marked').toEqual([]);
  });

  // ---- end of cases ----
});
