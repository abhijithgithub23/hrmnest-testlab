// ------------------------------------------------------------------
// E2E — 04. Organization › Leave Policy — Leave Ledger and its criteria (E2E-LP-019…037)
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md, "# Part: Organization › Leave Policy"
// (approved by the tester 29-Nov-2026; one test per case). Manual chapter: UserManual/Manual/B09_Leave_Policy.md.
// Added, not run. Leave writes: your organisation (admin) with the Run-as employee (employee);
// new leave types are named "QA Auto LP-<case> <stamp>" and listed in Cleanup_Pending.md for removal (needs yes: delete).
// Advanced builder, Leave Ledger and Time Machine exist on US3 only (E04): those cases skip elsewhere.
// Engine cases (B9.4) read their subject employee and dates from .env (tester's decision E3) and skip as
// test data until set: E2E_LP_ENGINE_EMPLOYEE (name as typed in the ledger Employee box),
// E2E_LP_ENGINE_JOIN_DATE (YYYY-MM-DD; the manual's figures are for 2026-08-05),
// E2E_LP_ENGINE_CONFIRM_DATE, E2E_LP_ENGINE_VALIDITY_FROM (manual: 2026-01-01), E2E_LP_ENGINE_BRANCH (default:
// the Run-as employee's branch) and, for two-employee cases,
// E2E_LP_ENGINE_EMPLOYEE2 / E2E_LP_ENGINE_JOIN_DATE2.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, tableHeaders, tableRows, redFields, needsYes, startToasts, toastTexts, stamp, testFile, TINY_PDF, field, fill, dialog } = require('../../utils/sanity');
const { pickDate, addDays, isWeekday } = require('../../utils/datePicker');
const { envKey, employeeFact, needEmployee, orgName } = require('../../config/environments');
const { readState, saveState } = require('../../utils/runState');
const { withTravel, waitUntil, logCleanup, crossBranchMidnight } = require('../../utils/timeTravel');
const { ApplyLeavePage } = require('../../pages/LeavePages');
const { pause, waitOrGiveUp } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)
const TENANT = useTenantLeaveTypes(test);   // TENANT.leaveType: a leave type the Run-as Employee holds a balance in (Test Data "Leave type", else found / created)

const S = 'e2e-lp';
const MARITAL = ['Single', 'Married', 'Divorced', 'Widowed', 'separated', 'Domestic Partnership', 'Civil Union', 'Other'];
const EMP_NAME = () => needEmployee('NAME', 'leave cases sign in, search and read balances as the Run-as employee');
const FIRST = () => EMP_NAME().split(/\s+/)[0];
const BRANCH = () => employeeFact('BRANCH');
const YEAR = new Date().getFullYear();
const D = (y, m, d) => new Date(y, m - 1, d);
const today = () => addDays(new Date(), 0);
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();

// ---------------- small rules ----------------

/** Case runs only on US3 (Advanced builder / Leave Ledger / Time Machine). */
function us3Only(why) { test.skip(envKey !== 'us3', `US3 only: ${why}`); }

/** Marks the failure as the known defect when it is still there (assert the intended rule after it). */
function stillPresent(isPresent, id) { if (isPresent) failureType('Known defect', `${id} still present`); }

/** Test data named in .env, or saved by an earlier case of this run (runState); skips as test data when missing. */
function testData(envName, stateKey, what) {
  const v = process.env[envName] || (stateKey ? readState(S)[stateKey] : '') || '';
  test.skip(!v, `Test data: ${what} (set ${envName} in .env${stateKey ? ' or run the case that creates it first' : ''}).`);
  return v;
}

/** Engine subject (decision E3): employee and dates from .env; skips until set. */
function engine(...extra) {
  const e = { employee: process.env.E2E_LP_ENGINE_EMPLOYEE, join: process.env.E2E_LP_ENGINE_JOIN_DATE };
  test.skip(!e.employee || !e.join, 'Test data: engine employee not set (E2E_LP_ENGINE_EMPLOYEE, E2E_LP_ENGINE_JOIN_DATE in .env; tester decision E3).');
  const keys = { confirm: 'E2E_LP_ENGINE_CONFIRM_DATE', validity: 'E2E_LP_ENGINE_VALIDITY_FROM', employee2: 'E2E_LP_ENGINE_EMPLOYEE2', join2: 'E2E_LP_ENGINE_JOIN_DATE2' };
  for (const k of extra) {
    e[k] = process.env[keys[k]];
    test.skip(!e[k], `Test data: ${keys[k]} not set in .env (engine case, decision E3).`);
  }
  for (const k of ['join', 'confirm', 'validity', 'join2']) if (e[k]) e[k + 'Date'] = new Date(`${e[k]}T00:00:00`);
  e.branch = process.env.E2E_LP_ENGINE_BRANCH || BRANCH();      // branch the engine types apply to
  e.manualDates = e.join === '2026-08-05';
  return e;
}

/** Asserts a manual figure only when the engine employee has the manual's dates; otherwise records it for comparison. */
function manualFigure(e, ok, what) {
  if (e.manualDates) expect(ok, what).toBeTruthy();
  else test.info().annotations.push({ type: 'Note', description: `Recorded only (DOJ ${e.join} ≠ manual 2026-08-05; recompute with the same formula): ${what}` });
}

const qaName = (id) => `QA Auto ${id} ${stamp()}`;
const qaCode = (id) => `QALP${id.replace(/\D/g, '')}${stamp().slice(-3)}`;

/** Records a created leave type for the clean-up list. */
function created(name, what = 'leave type') {
  test.info().annotations.push({ type: 'Created data', description: `${what}: ${name}` });
  logCleanup(`Leave type "${name}" created in ${orgName()} (${what}) — remove after the run (needs yes: delete).`);
}

// ---------------- Leave Policy list ----------------

/** Signs in (Admin of your organisation by default) and opens Organization › Leave Policy. */
async function openLP(page, who = 'admin') {
  await signIn(page, who);
  await openMenu(page, 'Organization', 'Leave Policy', '/app/organization/leavepolicy');
  await waitOrGiveUp(page.getByRole('button', { name: /Leave Builder/i }).first(), 120_000);
}

const policyRow = (page, name) => page.locator('tbody tr').filter({ hasText: name }).first();

/** Types into "Search by Name and Press Enter" and presses Enter; returns the rows. */
async function searchLP(page, text) {
  const box = page.getByPlaceholder(/Search by Name/i).first();
  await box.fill(text);
  await box.press('Enter');
  await pause(page, 2500);
  return tableRows(page);
}

/** Footer "1 to 10 of N" text and N. */
async function footer(page) {
  const t = squash(await page.getByText(/\d+\s*to\s*\d+\s*of\s*\d+/i).first().innerText().catch(() => ''));
  const m = t.match(/of\s*(\d+)/i);
  return { text: t, total: m ? Number(m[1]) : null };
}

/** Clicks the ✏️ (edit) or 🗑️ (delete) icon of a row; returns the dialog. */
async function rowIcon(page, name, which) {
  const row = policyRow(page, name);
  const named = row.locator(`[aria-label*="${which}" i], [title*="${which}" i]`).first();
  if (await named.count()) await named.click();
  else {
    const icons = row.locator('td').last().locator('button, [role=button], svg');
    const n = await icons.count();
    await icons.nth(which === 'delete' ? n - 1 : Math.max(0, n - 2)).click();
  }
  await pause(page, 2000);
  return dialog(page);
}

/** Opens the read-only view by clicking the type's name. */
async function openView(page, name) {
  await policyRow(page, name).getByText(name, { exact: true }).first().click();
  await pause(page, 2000);
  return dialog(page);
}

// ---------------- builder controls (no Esc: Esc closes the whole builder, LEV-BR-193) ----------------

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

/** Types a search text into a searchable select and picks the first option containing `contains`. */
async function pickSearch(f, label, text, contains = text) {
  const page = f.page();
  await ctl(f, label).click();
  await page.keyboard.type(String(text), { delay: 40 });
  await pause(page, 2500);
  const o = optionList(page).filter({ hasText: new RegExp(esc(contains), 'i') }).first();
  if (await o.count()) { await o.click(); return true; }
  await closeList(f, label);
  return false;
}

/** Option texts of a select (opened and closed again). */
async function optionsOf(f, label, n = 0) {
  await ctl(f, label, n).click();
  await f.page().waitForTimeout(800);
  const texts = (await optionList(f.page()).allInnerTexts()).map(squash).filter(Boolean);
  await closeList(f, label, n);
  return texts;
}

/** Ticks / unticks a check box or switch found by its label. */
async function tick(f, label, on = true) {
  const box = f.getByRole('checkbox', { name: label }).or(f.getByRole('switch', { name: label }))
    .or(f.locator('label').filter({ hasText: label }).first().locator('xpath=preceding::*[@role="checkbox" or @role="switch" or @type="checkbox"][1]')).first();
  const now = (await box.getAttribute('aria-checked').catch(() => null)) === 'true' || await box.isChecked().catch(() => false);
  if (now !== on) await box.click();
  return box;
}

/** Picks a date in the calendar that opens from the control after a label. */
async function pickIn(f, label, date, n = 0) {
  const opener = f.locator('label').filter({ hasText: label }).nth(n).locator('xpath=following::button[1]');
  await pickDate(f.page(), opener, date);
}

/** Text of the builder / dialog, squashed. */
const textOf = async (loc) => squash(await loc.innerText().catch(() => ''));

/** Opens + Leave Builder (Basic form) and returns the drawer. */
async function openBuilder(page) {
  await page.getByRole('button', { name: /Leave Builder/i }).first().click();
  await pause(page, 2000);
  return dialog(page);
}

/** Opens the Advanced Leave Builder; skips when this build has none. */
async function openAdvanced(page) {
  const f = await openBuilder(page);
  const adv = f.getByText(/^\s*Advanced Leave Builder\s*$/i).first();
  test.skip(!(await adv.count()), 'Advanced Leave Builder not on this server/build (E04).');
  await adv.click();
  await pause(page, 1500);
  return dialog(page);
}

/** Opens a wizard step by its header. */
async function step(f, name) {
  await f.getByText(new RegExp(`^\\s*${name}\\s*$`, 'i')).first().click();
  await pause(f.page(), 1200);
}

/** Next in the wizard. */
async function next(f) {
  await f.getByRole('button', { name: /^Next$/i }).last().click();
  await pause(f.page(), 1200);
}

/** Clicks a button and returns the toast text seen afterwards. */
async function clickRead(f, name, waitMs = 60_000, pattern = /Success|Successfully|Error|exists|required|invalid|fail|expired|Insufficient/i) {
  const page = f.page();
  const mark = await startToasts(page);
  await f.getByRole('button', { name }).last().click();
  return toastTexts(page, mark, waitMs, pattern);
}

/** "This field is required" count inside a container. */
const requiredCount = (f) => f.getByText(/This field is required/i).count();

// ---------------- creating leave types ----------------

/** Fills the Basic Leave Builder form. */
async function fillBasic(f, o) {
  await fill(f, /^Leave Name/i, o.name);
  await fill(f, /No.? ?of Leaves/i, String(o.leaves ?? 10));
  await pickIn(f, /Leave Expiry Date/i, o.expiry || D(YEAR + 1, 12, 31)).catch(() => {});
  await fill(f, /^Leave Code/i, o.code);
  await fill(f, /^Description/i, o.description || 'QA Auto');
  await pick(f, /Visible to Employee/i, o.visible || 'Yes').catch(() => {});
  if (o.halfDay) await tick(f, /Allow Half Day/i);
  if (o.remote) await tick(f, /Remote Attendance/i);
  await pick(f, /^Gender/i, o.gender || 'All').catch(() => {});
  await pick(f, /Marital Status/i, o.marital || MARITAL).catch(() => {});
  await pick(f, /^Branch/i, o.branches || [BRANCH()]).catch(() => {});
  for (const [label, v] of Object.entries(o.criteria || {})) await pick(f, new RegExp(`^${label}`, 'i'), v).catch(() => {});
}

/** + Leave Builder (Basic) → fill → Add. Returns { name, code, msg }. */
async function createBasic(page, o) {
  const f = await openBuilder(page);
  if (o.individual) await f.getByRole('switch').first().click();
  await fillBasic(f, o);
  const msg = await clickRead(f, /^Add$/i);
  if (/Success/i.test(msg)) created(o.name, 'Basic leave type');
  return { ...o, msg };
}

/** Fills one Entitlement Period form (Effective After, Accrual, Reset, Carry Forward, Opening Balance, Prorate, Deductible) and saves it. */
async function addPeriod(f, p = {}, i = 0) {
  const page = f.page();
  await f.getByRole('button', { name: i ? /Add Another Entitlement Period/i : /Add Entitlement Period/i }).first().click();
  await pause(page, 1000);
  await fill(f, /^Count/i, String(p.after ?? 0));
  await pick(f, /^Unit/i, p.afterUnit || 'Day(s)');
  await pick(f, /^(Status|From)/i, p.from || 'Date of Joining');
  await pick(f, /^Accrual/i, p.accrual || 'Monthly');
  if (p.day) await pick(f, /^Day/i, p.day);
  if (p.month) await pick(f, /^Month/i, p.month);
  await fill(f, /No.? ?of Leaves/i, String(p.leaves ?? 1));
  if (p.reset && p.reset !== 'Yearly') { await pick(f, /^Reset/i, ['Yearly', p.reset]); }        // untick Yearly, tick the other
  await pick(f, /^Day/i, p.resetDay || '1', 1).catch(() => {});
  if (p.resetMonth !== null) await pick(f, /^Month/i, p.resetMonth || 'January', 1).catch(() => {});
  if (p.cfKind) await pick(f, /^Carry Forward/i, p.cfKind);
  if (p.cfMode) await pick(f, /Percentage|^Unit/i, p.cfMode, p.cfMode === 'Unit' ? 1 : 0).catch(() => {});
  await fill(f, /^Count/i, String(p.cfCount ?? 0)).catch(() => {});
  await ctl(f, /^Count/i, 1).fill(String(p.cfCount ?? 0)).catch(() => {});
  if (p.cfMax !== undefined) await fill(f, /Max Limit/i, String(p.cfMax)).catch(() => {});
  if (p.cfOverall !== undefined) await fill(f, /Overall Limited To/i, String(p.cfOverall)).catch(() => {});
  if (p.cfExpires !== undefined) { await fill(f, /Expires In/i, String(p.cfExpires)).catch(() => {}); if (p.cfExpiresUnit) await pick(f, /^Unit/i, p.cfExpiresUnit, 2).catch(() => {}); }
  await fill(f, /Max Balance/i, String(p.maxBalance ?? 0));
  if (p.prorate) {
    await tick(f, /Prorate Accrual/i);
    await pick(f, /Prorate|Start of Policy|No Prorate/i, p.prorate, 1).catch(() => {});
    if (p.prorateBy || p.round !== undefined) await prorateAdvanced(f, p);
  }
  if (p.deductible) { await tick(f, /Deductible Holidays/i); await pick(f, /All Holidays|Holidays on workdays/i, p.deductible).catch(() => {}); }
  await f.getByRole('button', { name: /^Save$/i }).last().click();
  await pause(page, 1200);
}

/** Prorate Accrual › Advanced panel: Prorate By and Round to (round: false = unticked, or [mode, unit]). */
async function prorateAdvanced(f, p) {
  const page = f.page();
  await f.getByText(/^\s*Advanced\s*$/i).last().click();
  await pause(page, 1000);
  const panel = dialog(page);
  if (p.prorateBy) await pick(panel, /Prorate By/i, p.prorateBy).catch(() => {});
  if (p.round === false) await tick(panel, /Round to/i, false);
  else if (p.round) { await tick(panel, /Round to/i, true); await pick(panel, /Round to|Maximum|Minimum|Nearest/i, p.round[0], 1).catch(() => {}); await pick(panel, /Day|Half-Day|Quarter-Day/i, p.round[1], 2).catch(() => {}); }
  await panel.getByRole('button', { name: /^Submit$/i }).last().click();
  await page.waitForTimeout(800);
}

/** Applicable to (and Exceptions) sub-tabs. */
async function fillApplicable(f, a = {}) {
  await pick(f, /^Gender/i, a.gender || 'All').catch(() => {});
  await pick(f, /Marital Status/i, a.marital || MARITAL).catch(() => {});
  await pick(f, /^Branch/i, a.branches || [BRANCH()]).catch(() => {});
  for (const k of ['Job Type', 'Designation', 'Department', 'Role']) if (a[k]) await pick(f, new RegExp(`^${k}`, 'i'), a[k]).catch(() => {});
  if (a.exceptions) {
    await f.getByText(/^\s*Exceptions\s*$/i).first().click();
    await f.page().waitForTimeout(800);
    for (const [k, v] of Object.entries(a.exceptions)) await pick(f, new RegExp(`^${k}`, 'i'), v).catch(() => {});
  }
}

/**
 * + Leave Builder › Advanced: Basic Information → Levels of Approval → Entitlement periods → Applicable to →
 * Restrictions (o.restrictions(f)) → Submit. Moves only with Next (LEV-BR-190). Returns { name, code, msg }.
 */
async function createAdvanced(page, o) {
  const f = await openAdvanced(page);
  await fill(f, /^Leave Name/i, o.name);
  await fill(f, /^Leave Code/i, o.code);
  if (o.type) await pick(f, /^Type/i, o.type);
  await pick(f, /Employee Visibility/i, o.visibility || 'Yes').catch(() => {});
  if (o.remote) await tick(f, /Remote Attendance/i);
  if (o.unit) await pick(f, /^Unit/i, o.unit).catch(() => {});
  await fill(f, /^Description/i, o.description || 'QA Auto');
  await pickIn(f, /Validity From/i, o.validityFrom || D(YEAR, 1, 1));
  if (o.validityTo) await pickIn(f, /Validity To/i, o.validityTo);
  await next(f);
  if (o.levels) await tick(f, /Levels of Approval/i);
  await next(f);
  const periods = o.periods || [{ accrual: 'Monthly', day: '1', leaves: 1, maxBalance: 2 }];
  for (let i = 0; i < periods.length; i++) await addPeriod(f, periods[i], i);
  await next(f);
  await fillApplicable(f, o.applicable || {});
  await next(f);
  if (o.restrictions) await o.restrictions(f);
  const msg = await clickRead(f, /^Submit$/i, 60_000);
  if (/Success/i.test(msg)) created(o.name, 'Advanced leave type');
  return { ...o, msg };
}

// ---------------- Leave Ledger ----------------

/** Leave Ledger criteria → Generate Ledger. Returns { text, rows, tiles }. */
async function ledger(page, { type, employee = FIRST(), start, end, plans = [] }) {
  await page.getByRole('button', { name: /^\s*Leave Ledger\s*$/i }).first().click();
  await pause(page, 1500);
  const d = dialog(page);
  await pickSearch(d, /Leave Type/i, type);
  await pickSearch(d, /^Employee/i, employee.split(/\s+/)[0], employee);
  if (start) await pickIn(d, /Start Date/i, start);
  if (end) await pickIn(d, /End Date/i, end);
  if (plans.length) {
    await tick(d, /Plan future leaves/i);
    for (let i = 0; i < plans.length; i++) {
      await d.getByRole('button', { name: /Add Period/i }).first().click();
      await pickIn(d, /Start Date/i, plans[i][0], i + 1);
      await pickIn(d, /End Date/i, plans[i][1], i + 1);
    }
  }
  await d.getByRole('button', { name: /Generate Ledger/i }).click();
  await waitOrGiveUp(page.getByText(/TOTAL EARNED|Ineligibility|Probation Transition/i).first(), 120_000);
  await pause(page, 1500);
  const text = squash(await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText());
  const num = (label) => { const m = text.match(new RegExp(`${label}\\s*([-+]?\\d+(?:\\.\\d+)?)`, 'i')); return m ? Number(m[1]) : null; };
  return { text, rows: await tableRows(page), tiles: { earned: num('TOTAL EARNED'), used: num('TOTAL USED'), available: num('AVAILABLE BALANCE') } };
}

/** Ledger rows on a date like "05 Aug 2026". */
const rowsOn = (lg, date) => lg.rows.filter((r) => r.includes(ledgerDate(date)));
const ledgerDate = (d) => `${String(d.getDate()).padStart(2, '0')} ${d.toLocaleString('en-GB', { month: 'short' })} ${d.getFullYear()}`;
/** EARNED figures (+n.n) of rows whose TYPE matches. */
const credits = (lg, re = /Accrual|Opening/i) => lg.rows.filter((r) => re.test(r)).map((r) => Number((r.match(/\+\s?(\d+(?:\.\d+)?)/) || [])[1])).filter((n) => !Number.isNaN(n));

// ---------------- employee side ----------------

/** The signed-in person's Leave Balance text around a type ('' when absent). */
async function balanceOf(page, type) {
  await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
  await pause(page, 3000);
  const t = squash(await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText());
  const i = t.indexOf(type);
  return i < 0 ? '' : t.slice(i, i + type.length + 80);
}

/** Leave types offered on Apply Leave for the signed-in person. */
async function offeredTypes(page) {
  const apply = new ApplyLeavePage(page);
  await apply.open();
  await apply.leaveType.click();
  await pause(page, 1500);
  const types = (await optionList(page).allInnerTexts()).map(squash);
  await page.getByText(/^\s*Apply Leave\s*$/i).first().click({ force: true }).catch(() => {});
  return types;
}

/** Signed-in person applies a leave; returns the message. Admin on behalf: { forEmployee: name }. */
async function applyLeave(page, type, start, end = start, { half = null, file = null, forEmployee = null } = {}) {
  const apply = new ApplyLeavePage(page);
  await apply.open();
  if (forEmployee) await pickSearch(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /Employee/i, forEmployee.split(/\s+/)[0], forEmployee).catch(() => {});
  await apply.chooseType(type);
  await apply.chooseDates(start, end);
  if (half) await page.getByText(half, { exact: true }).first().click();
  if (file) await page.locator('input[type=file]').first().setInputFiles(file);
  await apply.reason.fill('QA Auto E2E').catch(() => {});
  const mark = await startToasts(page);
  await apply.submit();
  return toastTexts(page, mark, 30_000, /submitted|Success|error|already|insufficient|balance|cannot|maximum|minimum|applicable|expired/i);
}

/** Next weekday on or after `d`. */
function weekday(d) { let x = addDays(d, 0); while (!isWeekday(x)) x = addDays(x, 1); return x; }

test.describe('E2E › Organization › Leave Policy › Leave Ledger and its criteria', () => {
  test.slow();

  // ======================= ORG-P-09-T2 Leave Ledger =======================

  test('E2E-LP-019 Generate a ledger and read tiles, columns and Current Date row @e2e @org-leave-policy', async ({ page }) => {
    expected('Tiles TOTAL EARNED, TOTAL USED, AVAILABLE BALANCE; columns DATE (e.g. "05 Aug 2026"), TYPE, EARNED (e.g. +1.0), LEAVE TAKEN, BALANCE; "Opening Balance +2.0" on the effective date, "Monthly Accrual +1.0" rows; highlighted Current Date row for today. Figures 1 decimal, 2 when needed (8.25). Buttons Download PDF and Change Criteria.');
    us3Only('Leave Ledger exists on US3 only (E04).');
    const type = testData('E2E_LP_ADVANCED_TYPE', 'advancedType', 'QA Auto Advanced type (Monthly 1 on the 1st, Max Balance 2) held by the Run-as employee (E2E-LP-057)');
    await openLP(page);
    // 1–4. Leave Ledger › type + the Run-as employee (first name) › default dates › Generate Ledger
    const lg = await ledger(page, { type });
    const headers = (await tableHeaders(page)).map((h) => h.toUpperCase());
    const current = page.locator('tbody tr').filter({ hasText: /Current Date/i }).first();
    const bg = await current.evaluate((r) => getComputedStyle(r).backgroundColor).catch(() => '');
    const figures = lg.rows.join(' ').match(/[+-]\d+(?:\.\d+)?/g) || [];
    actual(`Tiles ${JSON.stringify(lg.tiles)}; headers [${headers.join(', ')}]; Current Date row bg ${bg}; rows: ${lg.rows.slice(0, 6).join(' / ')}.`);
    for (const t of ['TOTAL EARNED', 'TOTAL USED', 'AVAILABLE BALANCE']) expect(lg.text).toContain(t);
    expect(headers).toEqual(expect.arrayContaining(['DATE', 'TYPE', 'EARNED', 'LEAVE TAKEN', 'BALANCE']));
    expect(lg.rows.join(' ')).toMatch(/\b\d{2} [A-Z][a-z]{2} \d{4}\b/);
    expect(lg.rows.join(' ')).toMatch(/Opening Balance\s*\+2\.0/);
    expect(lg.rows.join(' ')).toMatch(/Monthly Accrual\s*\+1\.0/);
    await expect(current).toBeVisible();
    expect(bg).not.toMatch(/rgba\(0, 0, 0, 0\)|^$/);
    expect(figures.every((x) => /^[+-]\d+\.\d{1,2}$/.test(x))).toBeTruthy();
    await expect(page.getByRole('button', { name: /Download PDF/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Change Criteria/i })).toBeVisible();
  });

  test('E2E-LP-020 Projection beyond today changes nothing @e2e @org-leave-policy', async ({ page }) => {
    expected('Rows after Current Date are forecasts (future accruals and resets); system date and data unchanged; Leave Balance identical to step 1.');
    us3Only('Leave Ledger exists on US3 only (E04).');
    const type = testData('E2E_LP_ADVANCED_TYPE', 'advancedType', 'QA Auto Advanced type held by the Run-as employee (E2E-LP-057)');
    // 1. The Run-as employee's Leave Balance
    await signIn(page, 'employee');
    const b1 = await balanceOf(page, type);
    // 2–3. Ledger to 31 Dec next year
    await openLP(page);
    const lg = await ledger(page, { type, end: D(YEAR + 1, 12, 31) });
    const ci = lg.rows.findIndex((r) => /Current Date/i.test(r));
    const future = ci >= 0 ? lg.rows.slice(ci + 1) : [];
    // 4. Re-open Leave Balance
    await signIn(page, 'employee');
    const b2 = await balanceOf(page, type);
    actual(`Balance before "${b1}", after "${b2}"; ${future.length} forecast rows after Current Date (e.g. ${future.slice(0, 3).join(' / ')}).`);
    expect(future.length).toBeGreaterThan(0);
    expect(future.join(' ')).toMatch(/Accrual|Reset/i);
    expect(b2).toBe(b1);
  });

  test('E2E-LP-021 Reset row precedes the accrual on the same date @e2e @org-leave-policy', async ({ page }) => {
    expected('01 Dec: "Reset (Lapsed: n)" first, then "Monthly Accrual +0.5" (e.g. 2.0 → 0 → 0.5); the credit of the reset date survives.');
    us3Only('Leave Ledger exists on US3 only (E04).');
    const type = testData('E2E_LP_RESET_TYPE', 'resetType', 'QA type Monthly 0.5 on the 1st, reset Yearly 1 Dec, no carry forward (E2E-LP-148)');
    await openLP(page);
    // 1. Ledger to 31 Dec
    const lg = await ledger(page, { type, end: D(YEAR, 12, 31) });
    // 2. 01 Dec rows
    const dec = rowsOn(lg, D(YEAR, 12, 1));
    const ri = dec.findIndex((r) => /Reset/i.test(r));
    const ai = dec.findIndex((r) => /Monthly Accrual/i.test(r));
    actual(`01 Dec rows: ${dec.join(' / ') || 'none'}.`);
    expect(ri).toBeGreaterThanOrEqual(0);
    expect(dec[ri]).toMatch(/Lapsed/i);
    expect(ai).toBeGreaterThan(ri);
    expect(dec[ai]).toMatch(/\+0\.5/);
  });

  test('E2E-LP-022 No row after End Date @e2e @org-leave-policy', async ({ page }) => {
    expected('Intended: last row ≤ 31 Dec 2027. Currently a "Reset" row dated 01 Jan 2028 is appended (OI-212).');
    us3Only('Leave Ledger exists on US3 only (E04).');
    const type = testData('E2E_LP_ADVANCED_TYPE', 'advancedType', 'yearly-reset QA type (E2E-LP-057, reset Yearly 1 January)');
    await openLP(page);
    // 1. End Date 31 Dec 2027 — 2. last rows
    const lg = await ledger(page, { type, end: D(2027, 12, 31) });
    const last = lg.rows.slice(-3);
    const after = lg.rows.filter((r) => /\b\d{2} [A-Z][a-z]{2} (2028|2029)\b/.test(r));
    actual(`Last rows: ${last.join(' / ')}; rows after End Date: ${after.join(' / ') || 'none'}.`);
    stillPresent(after.some((r) => /01 Jan 2028.*Reset|Reset.*01 Jan 2028/i.test(r)), 'OI-212 (Reset row 01 Jan 2028 after End Date)');
    expect(after.length).toBe(0);
  });

  test('E2E-LP-023 Tile figures cover the chosen dates; lapses are not "used" @e2e @org-leave-policy', async ({ page }) => {
    expected('Intended: TOTAL EARNED / TOTAL USED only for the chosen dates; lapsed days not counted in TOTAL USED; AVAILABLE BALANCE = balance at End Date. Currently TOTAL USED includes lapses, lapses show in LEAVE TAKEN with a minus sign (OI-212).');
    us3Only('Leave Ledger exists on US3 only (E04).');
    const type = testData('E2E_LP_LAPSE_TYPE', 'advancedType', 'QA type with a lapse inside the range and one approved leave of the Run-as employee');
    await openLP(page);
    // 1. Range containing a reset with lapse (through next year's reset)
    const lg = await ledger(page, { type, start: D(YEAR, 1, 1), end: D(YEAR + 1, 3, 31) });
    // 2. Tiles vs rows
    const lapses = lg.rows.filter((r) => /Lapsed/i.test(r));
    const taken = lg.rows.filter((r) => /Leave Taken|Approved|Leave Applied/i.test(r) && !/Lapsed|Planned/i.test(r));
    const usedRows = taken.reduce((s, r) => s + Math.abs(Number((r.match(/-\s?(\d+(?:\.\d+)?)/) || [0, 0])[1])), 0);
    const lastBal = Number(((lg.rows[lg.rows.length - 1] || '').match(/(-?\d+(?:\.\d+)?)\s*$/) || [0, NaN])[1]);
    actual(`Tiles ${JSON.stringify(lg.tiles)}; lapse rows ${lapses.join(' / ') || 'none'}; leave-taken rows sum ${usedRows}; last balance ${lastBal}.`);
    test.skip(!lapses.length, 'Test data: no lapse inside the chosen range for this type.');
    stillPresent(lg.tiles.used > usedRows, 'OI-212 (TOTAL USED includes lapses)');
    expect(lg.tiles.used).toBe(usedRows);
    expect(lg.tiles.available).toBe(lastBal);
  });

  test('E2E-LP-024 Probation Transition Alert @e2e @org-leave-policy', async ({ page }) => {
    expected('Banner "Probation Transition Alert": "This employee\'s confirmation date falls within the selected period (on <date>). Leave accruals and restrictions before this date may differ." Table still shown.');
    us3Only('Leave Ledger exists on US3 only (E04).');
    const emp = testData('E2E_LP_PROBATION_EMPLOYEE', null, 'QA employee whose Confirmation Date is in the current year');
    const type = testData('E2E_LP_ADVANCED_TYPE', 'advancedType', 'a QA Advanced type held by that employee');
    await openLP(page);
    // 1–2. Ledger for that employee, current year
    const lg = await ledger(page, { type, employee: emp });
    actual(`Banner text: "${(lg.text.match(/Probation Transition Alert.{0,220}/i) || ['none'])[0]}"; rows ${lg.rows.length}.`);
    expect(lg.text).toMatch(/Probation Transition Alert/i);
    expect(lg.text).toMatch(/confirmation date falls within the selected period \(on .+?\)\.\s*Leave accruals and restrictions before this date may differ\./i);
    expect(lg.rows.length).toBeGreaterThan(0);
  });

  test('E2E-LP-025 Ineligibility & Mismatch Report @e2e @org-leave-policy @negative', async ({ page }) => {
    expected('Banner "Ineligibility & Mismatch Report" ("…Policy is restricted to Confirmed employees only"), table hidden; record tiles. Rule behind it Unclear (OI-215): record, do not log without a ruling.');
    us3Only('Leave Ledger exists on US3 only (E04).');
    const type = testData('E2E_LP_CONFIRMATION_TYPE', null, 'a confirmation-anchored QA type');
    const emp = testData('E2E_LP_PROBATION_EMPLOYEE', null, 'a QA employee in probation for the whole range');
    const range = testData('E2E_LP_PROBATION_RANGE', null, 'Start..End inside the probation, e.g. 2026-08-05..2026-12-31').split('..').map((x) => new Date(`${x.trim()}T00:00:00`));
    await openLP(page);
    // 1. Start / End inside the probation — 2. Generate
    const lg = await ledger(page, { type, employee: emp, start: range[0], end: range[1] });
    const tableShown = await page.locator('tbody tr').count();
    actual(`Banner "${(lg.text.match(/Ineligibility.{0,200}/i) || ['none'])[0]}"; tiles ${JSON.stringify(lg.tiles)}; table rows ${tableShown}. Rule unclear (OI-215): record only.`);
    expect(lg.text).toMatch(/Ineligibility & Mismatch Report/i);
    expect(lg.text).toMatch(/restricted to Confirmed employees only/i);
    expect(tableShown).toBe(0);
  });

  test('E2E-LP-026 Time Machine moves balances, not the ledger date @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-026', 'Time Machine travel (server-wide; credits posted stay after OFF)');
    expected('Leave Balance gains the credit; ledger Current Date row stays on the real date. After switching off, the time-travel credit remains and the real-date run later posts its own credit.');
    us3Only('Time Machine exists on US3 only.');
    test.setTimeout(60 * 60_000);
    const type = testData('E2E_LP_ADVANCED_TYPE', 'advancedType', 'QA monthly type held by the Run-as employee (E2E-LP-057)');
    const num = (s) => Number((s.match(/(-?\d+(?:\.\d+)?)\s*$/) || s.match(/(-?\d+(?:\.\d+)?)/g) || [NaN]).slice(-1)[0]);
    // 1. Note Leave Balance (Admin view of the Run-as employee through their own login)
    await signIn(page, 'employee');
    const b1 = await balanceOf(page, type);
    // 2. Time-travel past the next 1st (Admin)
    await signIn(page, 'admin');
    const target = D(new Date().getMonth() === 11 ? YEAR + 1 : YEAR, ((new Date().getMonth() + 1) % 12) + 1, 2);
    let during = '';
    let currentRow = '';
    await withTravel(page, target, async () => {
      // 3. Leave Balance and ledger during the travel (Admin signed in again so the travel can be switched OFF)
      try {
        await signIn(page, 'employee');
        during = await waitUntil(page, async () => { const b = await balanceOf(page, type); return b && b !== b1 ? b : null; }, { minutes: 20, everySec: 120, label: 'time-travel credit' }) || '';
        await openLP(page);
        const lg = await ledger(page, { type });
        currentRow = lg.rows.find((r) => /Current Date/i.test(r)) || '';
      } finally { await signIn(page, 'admin'); }
    });
    // 4–5. Switched off (withTravel) — re-check
    await signIn(page, 'employee');
    const b3 = await balanceOf(page, type);
    actual(`Balance before "${b1}", during "${during}", after OFF "${b3}"; ledger Current Date row "${currentRow}" (real date ${ledgerDate(today())}).`);
    expect(during).not.toBe('');
    expect(currentRow).toContain(ledgerDate(today()));
    expect(num(b3)).toBeGreaterThanOrEqual(num(during));
  });

  test('E2E-LP-027 Ledger, Leave Balance and Apply Leave show the same figure @e2e @org-leave-policy', async ({ page }) => {
    expected('Intended: the three figures are equal; Leave Balance is the figure of record. Currently the ledger shows credits where Leave Balance shows 0 or another figure (OI-213): record each pair.');
    us3Only('Leave Ledger exists on US3 only (E04).');
    const types = testData('E2E_LP_ADVANCED_TYPES', null, '3 QA Advanced types held by the Run-as employee, comma-separated').split(',').map((s) => s.trim()).filter(Boolean);
    test.skip(types.length < 3, 'Test data: E2E_LP_ADVANCED_TYPES needs 3 type names.');
    const lastNum = (s) => Number(((s || '').match(/-?\d+(?:\.\d+)?/g) || [NaN]).slice(-1)[0]);
    const pairs = [];
    for (const type of types) {
      // 1. Ledger as of today (Current Date row balance)
      await openLP(page);
      const lg = await ledger(page, { type });
      const led = lastNum(lg.rows.find((r) => /Current Date/i.test(r)));
      // 2. Leave Balance — 3. Apply Leave "Available Leave" (not submitted)
      await signIn(page, 'employee');
      const bal = await balanceOf(page, type);
      const apply = new ApplyLeavePage(page);
      await apply.open();
      await apply.chooseType(type);
      await pause(page, 2000);
      const avail = squash((await page.getByText(/Available Leave/i).first().locator('xpath=..').innerText().catch(() => '')));
      pairs.push({ type, ledger: led, balance: bal, available: avail });
    }
    actual(`Per type (ledger today / Leave Balance / Apply Leave): ${JSON.stringify(pairs)} (OI-213).`);
    const mismatch = pairs.some((p) => !(p.balance.includes(String(p.ledger)) && p.available.includes(String(p.ledger))));
    stillPresent(mismatch, 'OI-213 (ledger differs from Leave Balance)');
    for (const p of pairs) {
      expect(p.balance, p.type).toContain(String(p.ledger));
      expect(p.available, p.type).toContain(String(p.ledger));
    }
  });

  test('E2E-LP-028 Planned leave across a yearly reset is split by date @e2e @org-leave-policy', async ({ page }) => {
    expected('Intended: 30–31 Dec taken from the old year; 1–2 Jan from the new year (reset day paid from the new year). Currently "Planned Leave −4.0" on 30 Dec, wholly before the reset (OI-214).');
    us3Only('Leave Ledger exists on US3 only (E04).');
    const type = testData('E2E_LP_ADVANCED_TYPE', 'advancedType', 'QA type Yearly reset 1 Jan (E2E-LP-057)');
    await openLP(page);
    // 1–3. Plan 30 Dec – 2 Jan, Generate (End Date into next year)
    const lg = await ledger(page, { type, end: D(YEAR + 1, 1, 31), plans: [[D(YEAR, 12, 30), D(YEAR + 1, 1, 2)]] });
    const planned = lg.rows.filter((r) => /Planned Leave/i.test(r));
    actual(`Planned rows: ${planned.join(' / ') || 'none'}.`);
    stillPresent(planned.length === 1 && /-\s?4(\.0)?/.test(planned[0]), 'OI-214 (planned leave −4.0 wholly before the reset)');
    expect(planned.some((r) => r.includes(ledgerDate(D(YEAR, 12, 30))) && /-\s?2(\.0)?/.test(r))).toBeTruthy();
    expect(planned.some((r) => r.includes(ledgerDate(D(YEAR + 1, 1, 1))) && /-\s?2(\.0)?/.test(r))).toBeTruthy();
  });

  test('E2E-LP-029 No ledger lines for rejected / cancelled leave @e2e @org-leave-policy @negative', async ({ page }) => {
    expected('Approved leave = leave-taken row (e.g. −1); rejected, cancelled, attached, loss-of-pay and manual corrections have no row (not provided).');
    us3Only('Leave Ledger exists on US3 only (E04).');
    const type = testData('E2E_LP_STATUS_MIX_TYPE', null, 'QA type on which the Run-as employee has 1 approved, 1 rejected and 1 cancelled leave');
    await openLP(page);
    // 1. Generate the ledger
    const lg = await ledger(page, { type });
    const leaveRows = lg.rows.filter((r) => /Leave|Taken|Approved|Rejected|Cancel/i.test(r) && !/Accrual|Opening|Reset|Planned|Current Date/i.test(r));
    actual(`Leave rows: ${leaveRows.join(' / ') || 'none'}.`);
    expect(leaveRows.length).toBe(1);
    expect(leaveRows[0]).toMatch(/-\s?1(\.0)?/);
    expect(lg.rows.join(' ')).not.toMatch(/Rejected|Cancel/i);
  });

  test('E2E-LP-030 Download PDF @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-030', 'file download (ledger PDF)');
    expected('A PDF of the statement downloads; content matches tiles and rows (content to be completed, OI-217).');
    us3Only('Leave Ledger exists on US3 only (E04).');
    const type = testData('E2E_LP_ADVANCED_TYPE', 'advancedType', 'QA Advanced type held by the Run-as employee (E2E-LP-057)');
    await openLP(page);
    const lg = await ledger(page, { type });
    // 1. Download PDF — 2. open the file
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), page.getByRole('button', { name: /Download PDF/i }).click()]);
    const file = test.info().outputPath(dl.suggestedFilename() || 'ledger.pdf');
    await dl.saveAs(file);
    const head = require('fs').readFileSync(file).subarray(0, 5).toString();
    actual(`Downloaded "${dl.suggestedFilename()}" (${require('fs').statSync(file).size} bytes, starts "${head}"); screen tiles ${JSON.stringify(lg.tiles)}. Content comparison: OI-217 (record).`);
    expect(dl.suggestedFilename()).toMatch(/\.pdf$/i);
    expect(head).toBe('%PDF-');
  });

  test('E2E-LP-031 Change Criteria keeps the selections @e2e @org-leave-policy', async ({ page }) => {
    expected('Criteria dialog reopens with the previous Leave Type, Employee and dates; regenerated statement reflects the new range.');
    us3Only('Leave Ledger exists on US3 only (E04).');
    const type = testData('E2E_LP_ADVANCED_TYPE', 'advancedType', 'QA Advanced type held by the Run-as employee (E2E-LP-057)');
    await openLP(page);
    await ledger(page, { type });
    // 1. Change Criteria — 2. fields
    await page.getByRole('button', { name: /Change Criteria/i }).click();
    await pause(page, 1500);
    const d = dialog(page);
    const t = await textOf(d);
    // 3. Change End Date — 4. Generate
    const newEnd = D(YEAR, 6, 30);
    await pickIn(d, /End Date/i, newEnd);
    await d.getByRole('button', { name: /Generate Ledger/i }).click();
    await page.getByText(/TOTAL EARNED/i).first().waitFor({ timeout: 120_000 });
    const rows = await tableRows(page);
    const late = rows.filter((r) => /\b\d{2} (Jul|Aug|Sep|Oct|Nov|Dec) \d{4}\b/.test(r) && r.includes(String(YEAR)));
    actual(`Reopened criteria: "${t.slice(0, 200)}"; after End Date 30 Jun: ${rows.length} rows, rows after 30 Jun ${late.length}.`);
    expect(t).toContain(type);
    expect(t).toContain(FIRST());
    expect(late.length).toBe(0);
  });

  // ======================= ORG-P-09-T2-M1 Leave Ledger criteria =======================

  test('E2E-LP-032 Criteria fields and defaults @e2e @org-leave-policy', async ({ page }) => {
    expected('Leave Type* ("Search & Select Leave Policy") lists organisation types; Employee* ("Search & Select Employee"); Start Date 1 Jan and End Date 31 Dec of the current year; "Plan future leaves…" unticked; Generate Ledger.');
    us3Only('Leave Ledger exists on US3 only (E04).');
    await openLP(page);
    // 1. Open Leave Ledger
    await page.getByRole('button', { name: /^\s*Leave Ledger\s*$/i }).first().click();
    const d = dialog(page);
    await d.waitFor({ timeout: 60_000 });
    // 2. Every field
    const t = await textOf(d);
    const plan = d.getByRole('checkbox', { name: /Plan future leaves/i }).or(d.locator('[role=checkbox]')).first();
    const planned = (await plan.getAttribute('aria-checked').catch(() => null)) === 'true' || await plan.isChecked().catch(() => false);
    // 3. Leave Type and Employee lists
    const types = await optionsOf(d, /Leave Type/i);
    const emps = await optionsOf(d, /^Employee/i);
    actual(`Dialog "${t.slice(0, 260)}"; plan ticked ${planned}; Leave Type options [${types.slice(0, 10).join(', ')}…]; Employee options ${emps.length}.`);
    expect(t).toMatch(/Search & Select Leave Policy/i);
    expect(t).toMatch(/Search & Select Employee/i);
    expect(t).toMatch(new RegExp(`(01[/ -](01|Jan)[/ -]${YEAR}|Jan(uary)? 1(st)?,? ${YEAR})`, 'i'));
    expect(t).toMatch(new RegExp(`(31[/ -](12|Dec)[/ -]${YEAR}|Dec(ember)? 31(st)?,? ${YEAR})`, 'i'));
    expect(t).toMatch(/Plan future leaves to check impact on accruals/i);
    expect(planned).toBeFalsy();
    expect(types).toEqual(expect.arrayContaining(['Casual Leave', 'Sick Leave']));
    await expect(d.getByRole('button', { name: /Generate Ledger/i })).toBeVisible();
  });

  test('E2E-LP-033 Generate with required fields empty @e2e @org-leave-policy @negative', async ({ page }) => {
    expected('No statement; Leave Type* / Employee* flagged as required (exact text to be completed, OI-202: record).');
    us3Only('Leave Ledger exists on US3 only (E04).');
    await openLP(page);
    await page.getByRole('button', { name: /^\s*Leave Ledger\s*$/i }).first().click();
    const d = dialog(page);
    await d.waitFor({ timeout: 60_000 });
    // 1. Generate with both empty
    await d.getByRole('button', { name: /Generate Ledger/i }).click();
    await pause(page, 2000);
    const t1 = await textOf(d);
    const red1 = await redFields(d);
    const tiles1 = await page.getByText(/TOTAL EARNED/i).count();
    // 2. Only Leave Type; Generate
    await pickSearch(d, /Leave Type/i, TENANT.leaveType.split(' ')[0], TENANT.leaveType);
    await d.getByRole('button', { name: /Generate Ledger/i }).click();
    await pause(page, 2000);
    const t2 = await textOf(d);
    const tiles2 = await page.getByText(/TOTAL EARNED/i).count();
    actual(`Empty: "${(t1.match(/[^.]*required[^.]*/i) || ['no text'])[0]}", red ${red1}, statement ${tiles1}; Leave Type only: "${(t2.match(/[^.]*required[^.]*/i) || ['no text'])[0]}", statement ${tiles2} (text OI-202).`);
    expect(tiles1 + tiles2).toBe(0);
    expect(red1 + (/required/i.test(t1) ? 1 : 0)).toBeGreaterThan(0);
    expect(t2).toMatch(/required/i);
  });

  test('E2E-LP-034 Plan future leaves adds rows only @e2e @org-leave-policy', async ({ page }) => {
    expected('PLANNED PERIODS section with + Add Period and Start / End Date rows appears on tick; statement shows "Planned Leave −n" rows; no application created, Leave Balance and system date unchanged.');
    us3Only('Leave Ledger exists on US3 only (E04).');
    const type = testData('E2E_LP_ADVANCED_TYPE', 'advancedType', 'QA type held by the Run-as employee (E2E-LP-057)');
    await signIn(page, 'employee');
    const b1 = await balanceOf(page, type);
    await openMenu(page, 'Leave', 'Leave Status', '/app/leave/leavestatus');
    const s1 = (await tableRows(page)).length;
    await openLP(page);
    // 1–3. Tick, two periods, Generate
    const p1 = weekday(addDays(today(), 40)); const p2 = weekday(addDays(today(), 70));
    const lg = await ledger(page, { type, end: D(YEAR + 1, 12, 31), plans: [[p1, p1], [p2, addDays(p2, 1)]] });
    const planned = lg.rows.filter((r) => /Planned Leave\s*-/i.test(r));
    // 4. Leave Balance and Leave Status
    await signIn(page, 'employee');
    const b2 = await balanceOf(page, type);
    await openMenu(page, 'Leave', 'Leave Status', '/app/leave/leavestatus');
    const s2 = (await tableRows(page)).length;
    actual(`Planned rows ${planned.join(' / ') || 'none'}; balance "${b1}" → "${b2}"; Leave Status rows ${s1} → ${s2}.`);
    expect(planned.length).toBeGreaterThanOrEqual(2);
    expect(b2).toBe(b1);
    expect(s2).toBe(s1);
  });

  test('E2E-LP-035 New leave type is offered in the ledger at once @e2e @org-leave-policy', async ({ page }) => {
    expected('Intended: listed immediately. Currently may be missing until a page reload or until it reaches Leave Balance (> 20 min, OI-210): record which.');
    us3Only('Leave Ledger exists on US3 only (E04).');
    const type = testData('E2E_LP_NEW_ADVANCED_TYPE', 'advancedType', 'a QA Advanced type just submitted (E2E-LP-057)');
    await openLP(page);
    // 1–2. Open Leave Ledger, search the new type
    await page.getByRole('button', { name: /^\s*Leave Ledger\s*$/i }).first().click();
    const found1 = await pickSearch(dialog(page), /Leave Type/i, type);
    // 3. If absent, reload and retry
    let found2 = found1;
    const t0 = Date.now();
    if (!found1) {
      await page.reload(); await pause(page, 5000);
      await page.getByRole('button', { name: /^\s*Leave Ledger\s*$/i }).first().click();
      found2 = await pickSearch(dialog(page), /Leave Type/i, type);
    }
    actual(`Listed at once: ${found1}; after reload: ${found2} (${Math.round((Date.now() - t0) / 1000)} s) (OI-210).`);
    stillPresent(!found1 && found2, 'OI-210 (new type offered only after reload)');
    expect(found1).toBeTruthy();
  });

  test('E2E-LP-036 Type with a future Validity From is offered @e2e @org-leave-policy', async ({ page }) => {
    expected('Intended: the type is listed even before its Validity From. Currently not offered until that date (OI-211).');
    us3Only('Leave Ledger exists on US3 only (E04).');
    const type = testData('E2E_LP_FUTURE_TYPE', 'futureType', 'QA type with Validity From = today + 30 (E2E-LP-066)');
    await openLP(page);
    // 1. Leave Type list
    await page.getByRole('button', { name: /^\s*Leave Ledger\s*$/i }).first().click();
    const found = await pickSearch(dialog(page), /Leave Type/i, type);
    actual(`Future-dated type "${type}" offered: ${found} (OI-211).`);
    stillPresent(!found, 'OI-211 (future Validity From not offered)');
    expect(found).toBeTruthy();
  });

  test('E2E-LP-037 Employee search by full name @e2e @org-leave-policy @negative', async ({ page }) => {
    expected('First name lists the employee. Full name with a space: intended lists the employee; currently no options (OI-216): record.');
    us3Only('Leave Ledger exists on US3 only (E04).');
    await openLP(page);
    await page.getByRole('button', { name: /^\s*Leave Ledger\s*$/i }).first().click();
    const d = dialog(page);
    // 1. First name
    await ctl(d, /^Employee/i).click();
    await page.keyboard.type(FIRST(), { delay: 40 });
    await pause(page, 2500);
    const byFirst = (await optionList(page).allInnerTexts()).filter((o) => new RegExp(esc(FIRST()), 'i').test(o));
    // 2. Clear; full name
    await page.keyboard.press('Control+A'); await page.keyboard.press('Backspace');
    await page.keyboard.type(EMP_NAME(), { delay: 40 });
    await pause(page, 2500);
    const byFull = (await optionList(page).allInnerTexts()).filter((o) => new RegExp(esc(FIRST()), 'i').test(o));
    actual(`"${FIRST()}" → ${byFirst.length} option(s); "${EMP_NAME()}" → ${byFull.length} option(s) (OI-216).`);
    expect(byFirst.length).toBeGreaterThan(0);
    stillPresent(byFull.length === 0, 'OI-216 (full-name search gives no options)');
    expect(byFull.length).toBeGreaterThan(0);
  });

  // ---- end of cases ----
});
