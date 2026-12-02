// ------------------------------------------------------------------
// E2E — 04. Organization › Leave Policy — Leave Policy page, list, view, delete, filter (E2E-LP-001…018)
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

test.describe('E2E › Organization › Leave Policy › Leave Policy page, list, view, delete, filter', () => {
  test.slow();

  // ======================= ORG-P-09 Leave Policy =======================

  test('E2E-LP-001 Leave Policy page frame: breadcrumb, title, header buttons @e2e @org-leave-policy @prod-safe', async ({ page }) => {
    expected('Breadcrumb "Organization › Leave Policy"; title "Leave Policy" with ⓘ (record its text, OI-203); header buttons Leave Ledger and + Leave Builder (buttons, not tabs); list area below with 10 rows per page. US13 / Production: no Leave Ledger button (environment scope).');
    // 1–2. Organization › Leave Policy from the side menu
    await openLP(page);
    // 3. Breadcrumb, title, header buttons
    const main = squash(await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText());
    const builder = page.getByRole('button', { name: /\+?\s*Leave Builder/i }).first();
    const ledgerBtn = page.getByRole('button', { name: /^\s*Leave Ledger\s*$/i });
    const tabs = await page.getByRole('tab', { name: /Leave Ledger|Leave Builder/i }).count();
    // 4. Hover the ⓘ next to the title
    await page.getByText(/^\s*Leave Policy\s*$/).first().locator('xpath=following::*[name()="svg" or @role="img"][1]').hover().catch(() => {});
    await page.waitForTimeout(800);
    const tip = squash(await page.locator('[role=tooltip], [data-radix-popper-content-wrapper]').first().innerText().catch(() => ''));
    const rows = (await tableRows(page)).length;
    actual(`Breadcrumb/title text: "${main.slice(0, 120)}"; ⓘ "${tip || 'none'}"; Leave Builder ${await builder.count()}, Leave Ledger ${await ledgerBtn.count()}, tabs ${tabs}; rows ${rows}.`);
    expect(main).toMatch(/Organization\s*›?\s*Leave Policy/i);
    await expect(builder).toBeVisible();
    expect(tabs).toBe(0);
    expect(rows).toBeLessThanOrEqual(10);
    if (envKey === 'us3') await expect(ledgerBtn.first()).toBeVisible();
    else expect(await ledgerBtn.count(), 'Leave Ledger is US3-only (environment scope)').toBe(0);
  });

  test('E2E-LP-002 Leave Ledger button opens the ledger criteria @e2e @org-leave-policy', async ({ page }) => {
    expected('Leave Ledger criteria dialog (Leave Type*, Employee*, Start Date, End Date, Generate Ledger) opens; closing returns to the list unchanged. On US13 the button is absent (environment difference, not a defect).');
    us3Only('Leave Ledger exists on US3 only (E04).');
    await openLP(page);
    const before = await footer(page);
    // 1. Leave Ledger
    await page.getByRole('button', { name: /^\s*Leave Ledger\s*$/i }).first().click();
    const d = dialog(page);
    await d.waitFor({ timeout: 60_000 });
    // 2. Check the dialog
    const t = await textOf(d);
    // 3. Close it
    await d.getByRole('button', { name: /close|✕/i }).first().click().catch(() => page.mouse.click(5, 5));
    await pause(page, 1500);
    const after = await footer(page);
    actual(`Dialog: "${t.slice(0, 200)}"; footer before "${before.text}", after "${after.text}".`);
    for (const label of [/Leave Type\s*\*/i, /Employee\s*\*/i, /Start Date/i, /End Date/i, /Generate Ledger/i]) expect(t).toMatch(label);
    expect(after.text).toBe(before.text);
  });

  test('E2E-LP-003 + Leave Builder opens Add Leave Policy in Basic mode @e2e @org-leave-policy @prod-safe', async ({ page }) => {
    expected('Drawer "Add Leave Policy" opens from the right in Basic mode (Bulk selected, link Advanced Leave Builder top right). Cancel closes it; list and record count unchanged.');
    await openLP(page);
    const before = await footer(page);
    // 1. + Leave Builder
    const f = await openBuilder(page);
    // 2. Drawer and mode
    const t = await textOf(f);
    const box = await f.boundingBox();
    const vw = page.viewportSize().width;
    const sw = await f.getByRole('switch').first().getAttribute('aria-checked').catch(() => null);
    // 3. Cancel
    await f.getByRole('button', { name: /^Cancel$/i }).last().click();
    await pause(page, 1500);
    const after = await footer(page);
    actual(`Drawer: "${t.slice(0, 160)}"; right edge ${box ? Math.round(box.x + box.width) : '?'} / ${vw}; switch checked=${sw} (unchecked = Bulk); footer ${before.text} → ${after.text}; drawer open after Cancel: ${await dialog(page).isVisible().catch(() => false)}.`);
    expect(t).toMatch(/Add Leave Policy/i);
    expect(t).toMatch(/Bulk/i);
    expect(t).toMatch(/Advanced Leave Builder/i);
    expect(sw).not.toBe('true');
    expect(box && box.x + box.width).toBeGreaterThan(vw - 30);
    expect(after.text).toBe(before.text);
  });

  test('E2E-LP-004 System-generated Casual Leave and Sick Leave @e2e @org-leave-policy @prod-safe', async ({ page }) => {
    expected('Both rows listed; Total No Of Leaves 12 each; descriptions "Casual Leave(System Generated)" and "Sick Leave(System Generated)". Both types appear on the Run-as employee\'s Leave Balance (seeded Casual Leave has no Branch yet reaches employees, OI-277).');
    await openLP(page);
    // 1–2. Search each seeded type
    const casual = (await searchLP(page, 'Casual Leave')).find((r) => /Casual Leave/.test(r)) || '';
    const sick = (await searchLP(page, 'Sick Leave')).find((r) => /Sick Leave/.test(r)) || '';
    // 3. As the Run-as employee: Leave Balance
    await signIn(page, 'employee');
    const bc = await balanceOf(page, 'Casual Leave');
    const bs = await balanceOf(page, 'Sick Leave');
    actual(`Casual row "${casual}"; Sick row "${sick}"; Run-as employee balance: "${bc}" / "${bs}".`);
    expect(casual).toMatch(/Casual Leave\s*\(System Generated\)/i);
    expect(casual).toMatch(/\b12\b/);
    expect(sick).toMatch(/Sick Leave\s*\(System Generated\)/i);
    expect(sick).toMatch(/\b12\b/);
    expect(bc).not.toBe('');
    expect(bs).not.toBe('');
  });

  test('E2E-LP-005 Leave Policy is not open to the Employee role @e2e @org-leave-policy', async ({ page }) => {
    expected('Menu item absent; direct URL refused or redirected (intended: Employee and Reporting Manager cannot create / edit / delete leave types). HR access not decided (OI-200): record only.');
    // 1. Log in as the Run-as employee
    await signIn(page, 'employee');
    // 2. Organization › Leave Policy in the menu
    const nav = page.locator('nav, aside').first();
    await nav.getByRole('button', { name: /^\s*Organization\s*$/i }).first().click().catch(() => {});
    await page.waitForTimeout(800);
    const inMenu = await nav.getByRole('link', { name: /^\s*Leave Policy\s*$/i }).count();
    // 3. Direct URL
    await page.goto('/app/organization/leavepolicy', { waitUntil: 'domcontentloaded' });
    await pause(page, 5000);
    const builder = await page.getByRole('button', { name: /Leave Builder/i }).count();
    actual(`Menu item count ${inMenu}; direct URL → ${page.url()}; + Leave Builder visible ${builder}. HR access: record only (OI-200).`);
    expect(inMenu).toBe(0);
    expect(builder).toBe(0);
  });

  // ======================= ORG-P-09-T1 Leave Policy (list) =======================

  test('E2E-LP-006 Search by part of the name with Enter @e2e @org-leave-policy @prod-safe', async ({ page }) => {
    expected('Only names containing the text are listed; count footer updates. Record whether the search is case-insensitive (OI-203). Clearing restores the full list.');
    await openLP(page);
    const full = await footer(page);
    // 1–2. "Casu" + Enter
    const part = await searchLP(page, 'Casu');
    const fPart = await footer(page);
    // 3. "casual"
    const lower = await searchLP(page, 'casual');
    // 4. Clear + Enter
    await searchLP(page, '');
    const cleared = await footer(page);
    actual(`Full ${full.text}; "Casu" → ${part.length} row(s), footer ${fPart.text}; "casual" → ${lower.length} row(s) (case-insensitive: ${lower.some((r) => /Casual/i.test(r))}); cleared ${cleared.text}.`);
    expect(part.length).toBeGreaterThan(0);
    expect(part.every((r) => /casu/i.test(r))).toBeTruthy();
    expect(fPart.total).toBe(part.length <= 10 ? part.length : fPart.total);
    expect(cleared.total).toBe(full.total);
  });

  test('E2E-LP-007 Search with no match @e2e @org-leave-policy @negative @prod-safe', async ({ page }) => {
    expected('Empty list / no-records state, footer shows 0; no error.');
    await openLP(page);
    const mark = await startToasts(page);
    // 1–2. "QA Auto NoSuchType" + Enter
    const rows = await searchLP(page, 'QA Auto NoSuchType');
    const f = await footer(page);
    const errors = await toastTexts(page, mark, 3000, /error|fail/i);
    const real = rows.filter((r) => /QA Auto NoSuchType/i.test(r));
    actual(`Rows: ${JSON.stringify(rows).slice(0, 150)}; footer "${f.text || 'none'}"; error toasts "${errors || 'none'}".`);
    expect(real.length).toBe(0);
    expect(f.total === null || f.total === 0).toBeTruthy();
    expect(errors).toBe('');
  });

  test('E2E-LP-008 Sort by Name @e2e @org-leave-policy @prod-safe', async ({ page }) => {
    expected('First click sorts names ascending, second descending (or reverse); rows keep their Description and Total No Of Leaves.');
    await openLP(page);
    const names = async () => page.locator('tbody tr td:first-child').allInnerTexts().then((a) => a.map(squash));
    const rowsBefore = await tableRows(page);
    const before = await names();
    test.skip(rowsBefore.length < 2, 'Test data: needs ≥ 2 leave types.');
    // 1. Name header
    await page.getByRole('columnheader', { name: /Name/i }).first().click();
    await pause(page, 2000);
    const first = await names();
    const rowsFirst = await tableRows(page);
    // 2. Again
    await page.getByRole('columnheader', { name: /Name/i }).first().click();
    await pause(page, 2000);
    const second = await names();
    const asc = (a) => a.every((x, i) => i === 0 || a[i - 1].localeCompare(x, undefined, { sensitivity: 'base' }) <= 0);
    const desc = (a) => asc([...a].reverse());
    actual(`After 1st click: ${first.join(' | ')}; after 2nd: ${second.join(' | ')}.`);
    expect((asc(first) && desc(second)) || (desc(first) && asc(second))).toBeTruthy();
    // rows keep their own Description / Total: a name seen before and after sorting has the same row text
    const b = Object.fromEntries(rowsBefore.map((r, i) => [before[i], r]));
    const a = Object.fromEntries(rowsFirst.map((r, i) => [first[i], r]));
    for (const n of Object.keys(a).filter((k) => b[k])) expect(a[n]).toBe(b[n]);
  });

  test('E2E-LP-009 Name opens the read-only view; pencil opens edit mode @e2e @org-leave-policy @prod-safe', async ({ page }) => {
    expected('Name → "View Leave Policy – <name>" read-only; ✏️ → builder in edit mode with saved values. ✏️ and 🗑️ are about 20 px apart with no label / tooltip (record, usability). Nothing saved.');
    await openLP(page);
    const type = TENANT.leaveType;
    const before = await footer(page);
    // 1. Select the type's name
    const v = await openView(page, type);
    const vt = await textOf(v);
    const editable = await v.locator('input:not([disabled]):not([readonly]), textarea:not([disabled]):not([readonly])').count();
    // 2. Close with ✕
    await v.getByRole('button', { name: /close|✕/i }).first().click().catch(() => {});
    await pause(page, 1000);
    // 3. ✏️ on the same row
    const e = await rowIcon(page, type, 'edit');
    const nameValue = await field(e, /^Leave Name/i).inputValue().catch(() => '');
    await e.getByRole('button', { name: /^Cancel$/i }).last().click().catch(() => e.getByRole('button', { name: /close|✕/i }).first().click());
    await pause(page, 1000);
    // 4. Hover ✏️ and 🗑️: distance and tooltip
    const icons = policyRow(page, type).locator('td').last().locator('button, [role=button], svg');
    const n = await icons.count();
    const b1 = n >= 2 ? await icons.nth(n - 2).boundingBox() : null;
    const b2 = n >= 2 ? await icons.nth(n - 1).boundingBox() : null;
    if (n >= 2) await icons.nth(n - 2).hover();
    const tip = await page.locator('[role=tooltip]').count();
    const after = await footer(page);
    actual(`View: "${vt.slice(0, 120)}", editable inputs ${editable}; edit form Leave Name "${nameValue}"; icon gap ${b1 && b2 ? Math.round(b2.x - (b1.x + b1.width)) : '?'} px, tooltip ${tip}; footer ${before.text} → ${after.text}.`);
    expect(vt).toMatch(new RegExp(`View Leave Policy\\s*[–-]\\s*${type}`, 'i'));
    expect(editable).toBe(0);
    expect(nameValue).toBe(type);
    expect(after.text).toBe(before.text);
  });

  test('E2E-LP-010 Description and Total No Of Leaves columns by kind of type @e2e @org-leave-policy @prod-safe', async ({ page }) => {
    expected('Description truncated with "…". Basic: Total No Of Leaves = its No of Leaves (e.g. 10); Advanced: "-" (intended figure open, OI-205). US13: populated for all types (environment note).');
    const basic = testData('E2E_LP_BASIC_TYPE', 'basicType', 'a Basic QA Auto type with 10 leaves (E2E-LP-042)');
    const advanced = envKey === 'us3' ? testData('E2E_LP_ADVANCED_TYPE', 'advancedType', 'an Advanced QA Auto type (E2E-LP-057)') : '';
    await openLP(page);
    // 1. Read both rows
    const rb = (await searchLP(page, basic))[0] || '';
    const ra = advanced ? (await searchLP(page, advanced))[0] || '' : '';
    // 2. Hover a long Description
    await searchLP(page, '');
    const truncated = await page.locator('tbody td').evaluateAll((tds) => tds.filter((td) => td.scrollWidth > td.clientWidth || /…|\.\.\.$/.test(td.innerText)).length);
    actual(`Basic row "${rb}"; Advanced row "${ra || 'n/a (US13)'}"; truncated cells ${truncated}.`);
    expect(rb).toMatch(/\b10\b/);
    if (advanced) expect(ra).toMatch(/\s-\s|\s-$/);
  });

  test('E2E-LP-011 Record count, pager and rows per page @e2e @org-leave-policy @prod-safe', async ({ page }) => {
    expected('Footer "1 to 10 of N" (then "11 to 20 of N"); pager shows further pages only when more than 10 rows; Show 10 default; other values change rows per page (record the list, OI-203).');
    await openLP(page);
    // 1. Footer
    const f1 = await footer(page);
    test.skip(!f1.total || f1.total <= 10, `Test data: needs more than 10 leave types (found ${f1.total}).`);
    // 2. Page 2 and >
    await page.getByRole('button', { name: /^2$/ }).first().click();
    await pause(page, 2000);
    const f2 = await footer(page);
    await page.getByRole('button', { name: /^>$|next/i }).first().click().catch(() => {});
    await pause(page, 1500);
    // 3. Show 10 values
    const show = page.getByRole('combobox').filter({ hasText: /10/ }).last();
    const showText = squash(await show.innerText().catch(() => ''));
    await show.click();
    const values = (await optionList(page).allInnerTexts()).map(squash);
    // 4. Another value
    const other = values.find((v) => /^\d+$/.test(v) && v !== '10');
    if (other) await option(page, other).click();
    await pause(page, 2000);
    const rows = (await tableRows(page)).length;
    actual(`Footer ${f1.text} → page 2 ${f2.text}; Show "${showText}", values [${values.join(', ')}]; with ${other}: ${rows} rows.`);
    expect(f1.text).toMatch(/1\s*to\s*10\s*of/i);
    expect(f2.text).toMatch(/11\s*to\s*\d+\s*of/i);
    expect(showText).toMatch(/10/);
    if (other) expect(rows).toBe(Math.min(Number(other), f1.total));
  });

  // ======================= ORG-P-09-T1-M1 View Leave Policy =======================

  test('E2E-LP-012 View an Advanced type: five read-only tabs @e2e @org-leave-policy', async ({ page }) => {
    expected('Title "View Leave Policy – <name>"; five tabs show the saved values read-only. Entitlement: intended all saved settings (accrual, reset, carry forward, prorate, round off); currently one non-expandable line per period (OI-209). Restrictions: saved radios / check boxes, not editable. ✕ closes; nothing changes.');
    us3Only('Advanced types exist on US3 only (E04).');
    const type = testData('E2E_LP_ADVANCED_TYPE', 'advancedType', 'an Advanced QA Auto type (E2E-LP-057)');
    await openLP(page);
    await searchLP(page, type);
    // 1. Select its name
    const v = await openView(page, type);
    const title = await textOf(v);
    // 2. Each tab in turn
    const seen = {};
    for (const tab of ['Basic Information', 'Levels of Approval', 'Entitlement', 'Applicable to', 'Restrictions']) {
      await step(v, tab);
      seen[tab] = (await textOf(v)).length;
    }
    await step(v, 'Entitlement');
    const ent = await textOf(v);
    // 3. Try to change a radio in Restrictions
    await step(v, 'Restrictions');
    const radio = v.getByRole('radio').first();
    const was = await radio.isChecked().catch(() => null);
    await radio.click({ force: true }).catch(() => {});
    const now = await radio.isChecked().catch(() => null);
    // 4. Close with ✕
    await v.getByRole('button', { name: /close|✕/i }).first().click().catch(() => {});
    const open = await dialog(page).isVisible().catch(() => false);
    const oneLine = /Entitlement 1\s*[—-]?\s*Effective After/i.test(ent) && !/Accrual|Carry Forward|Prorate/i.test(ent);
    actual(`Title "${title.slice(0, 80)}"; tabs ${JSON.stringify(seen)}; Entitlement "${ent.slice(0, 160)}"; radio ${was} → ${now}; open after ✕: ${open}.`);
    expect(title).toMatch(new RegExp(`View Leave Policy\\s*[–-]\\s*${esc(type)}`, 'i'));
    expect(now).toBe(was);
    expect(open).toBeFalsy();
    stillPresent(oneLine, 'OI-209 (Entitlement shown as one line per period)');
    expect(ent).toMatch(/Accrual/i);
    expect(ent).toMatch(/Reset/i);
    expect(ent).toMatch(/Carry Forward/i);
  });

  test('E2E-LP-013 View a Basic type and the seeded Casual Leave @e2e @org-leave-policy @prod-safe', async ({ page }) => {
    expected('Basic form read-only with Bulk / Individual switch and 15 fields. Casual Leave: 12, code CL1, Bulk, Gender All, all marital statuses, Branch empty, expiry one year after organisation creation. QA type shows exactly what was saved.');
    const qa = testData('E2E_LP_BASIC_TYPE', 'basicType', 'a Basic QA Auto type (E2E-LP-042)');
    await openLP(page);
    // 1–2. Casual Leave
    const v = await openView(page, 'Casual Leave');
    const t = await textOf(v);
    const values = await v.locator('input, textarea').evaluateAll((els) => els.map((e) => e.value).filter(Boolean));
    const editable = await v.locator('input:not([disabled]):not([readonly])').count();
    // 3. Close
    await v.getByRole('button', { name: /close|✕/i }).first().click().catch(() => {});
    await pause(page, 1000);
    // 4. QA Auto Basic type
    await searchLP(page, qa);
    const q = await openView(page, qa);
    const qt = await textOf(q);
    const qValues = await q.locator('input, textarea').evaluateAll((els) => els.map((e) => e.value).filter(Boolean));
    await q.getByRole('button', { name: /close|✕/i }).first().click().catch(() => {});
    actual(`Casual: "${t.slice(0, 200)}" values [${values.join(', ')}], editable ${editable}; QA "${qt.slice(0, 120)}" values [${qValues.join(', ')}].`);
    for (const label of ['Bulk', 'Individual', 'Leave Name', 'No of Leaves', 'Leave Expiry Date', 'Leave Code', 'Description', 'Visible to Employee', 'Allow Half Day', 'Remote Attendance', 'Gender', 'Marital Status', 'Branch', 'Job Type', 'Designation', 'Department', 'Role']) expect(t, label).toContain(label);
    expect(values).toContain('12');
    expect(values.join(' ')).toMatch(/\bCL1\b/);
    expect(t).toMatch(/\bAll\b/);
    expect(editable).toBe(0);
    expect(qValues).toContain(qa);
  });

  // ======================= ORG-P-09-T1-M2 Delete confirmation =======================

  test('E2E-LP-014 Delete dialog names the type; Cancel keeps it @e2e @org-leave-policy @prod-safe', async ({ page }) => {
    expected('Dialog "Do you want to delete this Leave Policy?" with boxed "Policy Name: <name>" and "Policy Code: <code>" matching the row; buttons Cancel and red Remove. Cancel closes; row and count unchanged.');
    const qa = testData('E2E_LP_BASIC_TYPE', 'basicType', 'a QA Auto Basic type (E2E-LP-042)');
    await openLP(page);
    const before = await footer(page);
    await searchLP(page, qa);
    // 1. 🗑️ on its row
    const d = await rowIcon(page, qa, 'delete');
    // 2. Read the dialog
    const t = await textOf(d);
    const remove = d.getByRole('button', { name: /^Remove$/i });
    const colour = await remove.evaluate((b) => getComputedStyle(b).backgroundColor).catch(() => '');
    // 3. Cancel
    await d.getByRole('button', { name: /^Cancel$/i }).click();
    await pause(page, 1500);
    const still = await policyRow(page, qa).count();
    await searchLP(page, '');
    const after = await footer(page);
    actual(`Dialog "${t}"; Remove colour ${colour}; row present after Cancel ${still}; footer ${before.text} → ${after.text}.`);
    expect(t).toMatch(/Do you want to delete this Leave Policy\?/i);
    expect(t).toMatch(new RegExp(`Policy Name\\s*:?\\s*${esc(qa)}`, 'i'));
    expect(t).toMatch(/Policy Code\s*:?\s*\S+/i);
    expect(colour).toMatch(/rgb\(\s*(2[0-5]\d|1[5-9]\d)\s*,\s*\d{1,2}\s*,/);
    expect(still).toBe(1);
    expect(after.text).toBe(before.text);
  });

  test('E2E-LP-015 Delete dialog for an Advanced type @e2e @org-leave-policy', async ({ page }) => {
    expected('Intended: dialog names the type (Policy Name / Policy Code) as for Basic. Advanced dialog not yet observed (OI-206): record content. Cancel changes nothing.');
    us3Only('Advanced types exist on US3 only (E04).');
    const qa = testData('E2E_LP_ADVANCED_TYPE', 'advancedType', 'a QA Auto Advanced type (E2E-LP-057)');
    await openLP(page);
    await searchLP(page, qa);
    // 1. 🗑️ — 2. read — 3. Cancel
    const d = await rowIcon(page, qa, 'delete');
    const t = await textOf(d);
    await d.getByRole('button', { name: /^Cancel$/i }).click();
    await pause(page, 1500);
    const still = await policyRow(page, qa).count();
    actual(`Advanced delete dialog (OI-206): "${t}"; row present after Cancel ${still}.`);
    expect(t).toMatch(new RegExp(`Policy Name\\s*:?\\s*${esc(qa)}`, 'i'));
    expect(t).toMatch(/Policy Code/i);
    expect(still).toBe(1);
  });

  test('E2E-LP-016 Remove a QA Auto Basic type @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-016', 'delete a QA Auto leave type (no undo)');
    expected('Dialog closes; row gone; count −1; name search returns no match. No success message has been observed (OI-208): record any message. No undo.');
    const qa = testData('E2E_LP_DELETABLE_TYPE', 'deletableType', 'a QA Auto Basic type no employee has used (e.g. from E2E-LP-046)');
    test.skip(!/^QA Auto/i.test(qa), 'Only QA Auto leave types may be deleted.');
    await openLP(page);
    const before = await footer(page);
    await searchLP(page, qa);
    // 1. 🗑️ — 2. name / code
    const d = await rowIcon(page, qa, 'delete');
    const t = await textOf(d);
    expect(t).toMatch(new RegExp(esc(qa)));
    // 3. Remove
    const msg = await clickRead(d, /^Remove$/i, 15_000);
    const open = await d.isVisible().catch(() => false);
    // 4. Search its name
    const rows = (await searchLP(page, qa)).filter((r) => r.includes(qa));
    await searchLP(page, '');
    const after = await footer(page);
    if (!rows.length) saveState(S, { deletableType: '' });
    actual(`Removed "${qa}"; message "${msg || 'none'}" (OI-208); dialog open ${open}; search rows ${rows.length}; footer ${before.text} → ${after.text}.`);
    expect(open).toBeFalsy();
    expect(rows.length).toBe(0);
    expect(after.total).toBe(before.total - 1);
  });

  test('E2E-LP-017 Deleted type kept as history, no longer offered @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-017', 'delete a QA Auto leave type that holds an approved leave of the Run-as employee');
    expected('Leave Balance keeps the type as history (like an expired type); Apply Leave no longer offers it; the approved application stays on Leave Status. Not yet observed (OI-207).');
    us3Only('Leave module built on US3.');
    const qa = testData('E2E_LP_USED_BASIC_TYPE', null, 'a QA Auto Basic type with one approved leave of the Run-as employee');
    test.skip(!/^QA Auto/i.test(qa), 'Only QA Auto leave types may be deleted.');
    await openLP(page);
    await searchLP(page, qa);
    // 1. Delete (Remove)
    const d = await rowIcon(page, qa, 'delete');
    const msg = await clickRead(d, /^Remove$/i, 15_000);
    // 2. As the Run-as employee: Leave Balance, Apply Leave, Leave Status
    await signIn(page, 'employee');
    const bal = await balanceOf(page, qa);
    const offered = await offeredTypes(page);
    await openMenu(page, 'Leave', 'Leave Status', '/app/leave/leavestatus');
    const status = (await tableRows(page)).filter((r) => r.includes(qa));
    actual(`Remove message "${msg || 'none'}"; Leave Balance "${bal || 'absent'}"; offered on Apply Leave ${offered.includes(qa)}; Leave Status rows ${status.length}.`);
    expect(bal).not.toBe('');
    expect(offered).not.toContain(qa);
    expect(status.length).toBeGreaterThan(0);
  });

  // ======================= ORG-P-09-T1-M3 Filter panel =======================

  test('E2E-LP-018 Filter the list by Branch @e2e @org-leave-policy @prod-safe', async ({ page }) => {
    expected('Panel with Branch select and Apply Filters. Options = organisation branches. After Apply Filters only types applicable to that branch are listed (matching rule OI-204: record). Removing the filter restores the full list.');
    await openLP(page);
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH (the Run-as employee\'s branch) missing in .env.');
    // Organisation branches (ORG-P-02)
    await openMenu(page, 'Organization', 'Branch', '/app/organization/branch');
    const branches = await page.locator('tbody tr td:first-child').allInnerTexts().then((a) => a.map(squash).filter(Boolean));
    test.skip(branches.length < 2, 'Test data: needs ≥ 2 branches.');
    await openMenu(page, 'Organization', 'Leave Policy', '/app/organization/leavepolicy');
    const full = await footer(page);
    // 1. Funnel icon
    await page.locator('button:has(svg[class*="filter" i]), [aria-label*="filter" i]').first().click();
    await pause(page, 1000);
    const panel = dialog(page).or(page.locator('[data-radix-popper-content-wrapper]').last()).first();
    // 2. Branch options vs Branches page
    const opts = await optionsOf(panel, /^Branch/i);
    // 3–4. The Run-as employee's branch, Apply Filters
    await pick(panel, /^Branch/i, BRANCH());
    await panel.getByRole('button', { name: /Apply Filters/i }).click();
    await pause(page, 2500);
    const filtered = await footer(page);
    const rows = await tableRows(page);
    // 5. Remove the filter
    await page.getByRole('button', { name: /clear|reset|remove|✕/i }).first().click().catch(() => {});
    await pause(page, 2500);
    const restored = await footer(page);
    actual(`Branches page [${branches.join(', ')}]; filter options [${opts.join(', ')}]; filtered ${filtered.text} (${rows.length} rows, rule OI-204: record); restored ${restored.text} (full ${full.text}).`);
    expect([...opts].sort()).toEqual([...branches].sort());
    expect(filtered.total).toBeLessThanOrEqual(full.total);
    expect(restored.total).toBe(full.total);
  });

  // ---- end of cases ----
});
