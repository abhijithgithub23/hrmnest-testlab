// ------------------------------------------------------------------
// E2E — 04. Organization › Leave Policy — Entitlement engine B9.4: reset, carry forward, opening balance, deductible holidays, periods (E2E-LP-148…165)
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

test.describe('E2E › Organization › Leave Policy › Entitlement engine B9.4: reset, carry forward, opening balance, deductible holidays, periods', () => {
  test.slow();

  // Every engine case: US3 (Advanced builder + Leave Ledger), engine employee and dates from .env (decision E3).
  // Rules that hold for any date of joining are asserted; the manual's worked figures only when the engine
  // employee has the manual's dates (manualFigure), otherwise recorded.
  const CF_EXPIRY = 'Carry Forward with expiry';
  const CF_OVERALL = 'Carry Forward with overall limit';

  async function eType(page, e, id, periods, extra = {}) {
    await openLP(page);
    const o = await createAdvanced(page, { name: qaName(id), code: qaCode(id), validityFrom: e.validityDate, applicable: { branches: [e.branch] }, periods: [].concat(periods), ...extra });
    expect(o.msg, `${id} created`).toMatch(/Success/i);
    return o;
  }
  async function eLedger(page, type, employee, end, start, plans = []) {
    await openLP(page);
    return ledger(page, { type, employee, end, start, plans });
  }
  const dateOf = (row) => (String(row).match(/\b\d{2} [A-Z][a-z]{2} \d{4}\b/) || [''])[0];
  const plus = (row) => Number((String(row).match(/\+\s?(\d+(?:\.\d+)?)/) || [])[1]);
  const carried = (rows) => rows.map((r) => Number((r.match(/Carry Forward:\s*(\d+(?:\.\d+)?)/i) || [])[1])).filter((n) => !Number.isNaN(n));
  const lapsed = (rows) => rows.map((r) => Number((r.match(/Lapsed:\s*(\d+(?:\.\d+)?)/i) || [])[1])).filter((n) => !Number.isNaN(n));
  const resetsOn = (lg, d) => lg.rows.filter((r) => dateOf(r) === ledgerDate(d) && /Reset|Laps|Carry/i.test(r));
  const lastNum = (s) => Number((String(s).match(/-?\d+(?:\.\d+)?/g) || [NaN]).slice(-1)[0]);
  /** A type holding `n` unused days at the next 1 Jan reset (opening balance n, no accrual). */
  const unused = (n, cf) => ({ accrual: 'Yearly', day: '1', month: 'January', leaves: 0, maxBalance: n, resetDay: '1', resetMonth: 'January', ...cf });
  const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  /** Approves the newest pending request of a type (Admin, Leave Status admin view). */
  async function approve(page, type) {
    await signIn(page, 'admin');
    await openMenu(page, 'Leave', 'Leave Status', '/app/leave/leavestatus');
    await page.getByRole('button', { name: 'Switch to Admin View' }).click().catch(() => {});
    await pause(page, 3000);
    await page.locator('tbody tr').filter({ hasText: type }).first().getByRole('button', { name: /Approve/i }).first().click();
    await page.getByRole('button', { name: /^(Approve|Confirm|Yes)$/i }).last().click().catch(() => {});
    await pause(page, 2000);
  }

  test('E2E-LP-148 Reset at End of Day; credit on reset date survives (EX-05) @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-148', 'new leave type + branch time-zone move (midnight)');
    expected('0.5 (5 Aug), 1.0, 1.5, 2.0, 2.5 during 1 Dec; at End of Day 1 Dec the 2.0 earned before lapses → 0.5. Ledger: "Reset (Lapsed: 2.0)" before "Monthly Accrual +0.5".');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    test.setTimeout(75 * 60_000);
    const e = engine('validity');
    const y = e.joinDate.getFullYear();
    // 1. Monthly 0.5 on 1st, Start of Policy, Maximum / Day, Reset Yearly 1 Dec, CF 0
    const o = await eType(page, e, 'LP-148', { accrual: 'Monthly', day: '1', leaves: 0.5, prorate: 'Start of Policy', round: ['Maximum', 'Day'], resetDay: '1', resetMonth: 'December', cfCount: 0 });
    saveState(S, { resetType: o.name });
    // 2. Ledger to 31 Dec
    const lg = await eLedger(page, o.name, e.employee, D(y, 12, 31));
    const dec = lg.rows.filter((r) => dateOf(r) === ledgerDate(D(y, 12, 1)));
    const ri = dec.findIndex((r) => /Reset/i.test(r)); const ai = dec.findIndex((r) => /Accrual/i.test(r));
    // 3. Live reset at midnight: a twin type whose reset is today, held by the Run-as employee; their branch crosses midnight
    const t = today();
    const live = await eType(page, { ...e, branch: BRANCH() }, 'LP-148L', { accrual: 'Monthly', day: '1', leaves: 0.5, maxBalance: 2, resetDay: String(t.getDate()), resetMonth: MONTHS_LONG[t.getMonth()], cfCount: 0 }, { validityFrom: D(YEAR, 1, 1) });
    const want = t.getDate() === 1 ? 0.5 : 0;
    const { result } = await crossBranchMidnight(page, {
      branch: BRANCH(),
      signInAdmin: () => signIn(page, 'admin'),
      check: async () => { await signIn(page, 'employee'); const b = await balanceOf(page, live.name); return lastNum(b) === want ? b : null; },
    });
    actual(`01 Dec rows: ${dec.join(' / ')}; live reset on ${ledgerDate(t)}: balance after day close "${result || 'not reached'}" (want ${want}).`);
    expect(ri).toBeGreaterThanOrEqual(0);
    expect(ai).toBeGreaterThan(ri);
    manualFigure(e, /Lapsed:\s*2(\.0)?\b/.test(dec[ri] || ''), 'Reset (Lapsed: 2.0) on 01 Dec');
    expect(plus(dec[ai])).toBe(0.5);
    expect(result).toBeTruthy();
  });

  test('E2E-LP-149 Leave on the reset day (EX-11) @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-149', 'Time Machine / branch time-zone move (midnight); new leave type; leave on the Run-as employee');
    expected('The day is taken from the 6; at End of Day the remaining 5 lapse → 0.');
    us3Only('Advanced Leave Builder (E04).');
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    test.setTimeout(75 * 60_000);
    const t = today();
    test.skip(!isWeekday(t), 'Runs on a workday (the leave is taken today, the reset day).');
    // Balance 6, reset today (the manual's 1 May)
    await openLP(page);
    const o = await createAdvanced(page, { name: qaName('LP-149'), code: qaCode('LP-149'), periods: [{ accrual: 'Yearly', day: '1', month: 'January', leaves: 0, maxBalance: 6, resetDay: String(t.getDate()), resetMonth: MONTHS_LONG[t.getMonth()], cfCount: 0 }] });
    expect(o.msg).toMatch(/Success/i);
    await page.waitForTimeout(60_000);
    // 1. The Run-as employee takes 1 day on the reset day
    await signIn(page, 'employee');
    const m = await applyLeave(page, o.name, t);
    await approve(page, o.name);
    await signIn(page, 'employee');
    const before = await balanceOf(page, o.name);
    // 2. After End of Day: balance
    const { result } = await crossBranchMidnight(page, {
      branch: BRANCH(),
      signInAdmin: () => signIn(page, 'admin'),
      check: async () => { await signIn(page, 'employee'); const b = await balanceOf(page, o.name); return lastNum(b) === 0 ? b : null; },
    });
    actual(`Applied "${m}"; balance on the reset day "${before}"; after day close "${result || 'not 0 within the wait'}".`);
    expect(lastNum(before)).toBe(5);
    expect(result).toBeTruthy();
  });

  test('E2E-LP-150 One Time reset @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-150', 'new leave type');
    expected('Single reset at End of Day 1 June (next occurrence), never again. Not observed.');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    const e = engine('validity');
    // 1. Monthly 1 with Reset One Time Day 1 June — 2. Ledger 2 years
    const o = await eType(page, e, 'LP-150', { accrual: 'Monthly', day: '1', leaves: 1, reset: 'One Time', resetDay: '1', resetMonth: 'June', cfCount: 0 });
    const from = later(e.joinDate, e.validityDate);
    const lg = await eLedger(page, o.name, e.employee, D(from.getFullYear() + 2, 12, 31));
    const resets = lg.rows.filter((r) => /Reset/i.test(r));
    const next = D(from.getMonth() > 5 || (from.getMonth() === 5 && from.getDate() > 1) ? from.getFullYear() + 1 : from.getFullYear(), 6, 1);
    actual(`Reset rows: ${resets.join(' / ') || 'none'} (next 1 June ${ledgerDate(next)}).`);
    expect(resets.length).toBe(1);
    expect(dateOf(resets[0])).toBe(ledgerDate(next));
  });

  function later(a, b) { return a > b ? a : b; }

  test('E2E-LP-151 Order at reset; carried leave used first @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-151', 'new leave type');
    expected('Carry first, then the rest lapses (encashment not available); leave after the reset uses carried (expiring) leave first. Other kinds: order open (OI-243).');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    const e = engine('validity');
    const y = later(e.joinDate, e.validityDate).getFullYear() + 1;
    // With-expiry type, carry 5 (8 unused, Unit 5)
    const o = await eType(page, e, 'LP-151', unused(8, { cfKind: CF_EXPIRY, cfMode: 'Unit', cfCount: 5, cfExpires: 3, cfExpiresUnit: 'Month(s)' }));
    // 1. Ledger at reset — 2. Plan 2 days after reset
    const p = weekday(D(y, 1, 12));
    const lg = await eLedger(page, o.name, e.employee, D(y, 6, 30), undefined, [[p, addDays(p, 1)]]);
    const at = resetsOn(lg, D(y, 1, 1));
    const ci = at.findIndex((r) => /Carry/i.test(r)); const li = at.findIndex((r) => /Laps/i.test(r));
    const planned = lg.rows.filter((r) => /Planned/i.test(r));
    actual(`Reset rows ${at.join(' / ')}; planned ${planned.join(' / ')} (carried used first: record; OI-243 for other kinds).`);
    expect(carried(at)).toEqual([5]);
    expect(lapsed(at)).toEqual([3]);
    if (ci >= 0 && li >= 0) expect(ci).toBeLessThanOrEqual(li);
    expect(planned.length).toBeGreaterThan(0);
  });

  test('E2E-LP-152 Negative balance is not wiped by a reset @e2e @org-leave-policy @negative', async ({ page }) => {
    needsYes('E2E-LP-152', 'Time Machine + new leave type');
    expected('Balance stays −2 (intended). Currently set to 0 (OI-260): record.');
    us3Only('Advanced Leave Builder and Time Machine (E04).');
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    test.setTimeout(75 * 60_000);
    // Exceed balance Allow; balance −2 (opening 0, two approved days)
    await openLP(page);
    const o = await createAdvanced(page, { name: qaName('LP-152'), code: qaCode('LP-152'), periods: [{ accrual: 'Yearly', day: '1', month: 'January', leaves: 0, maxBalance: 0, resetDay: '1', resetMonth: 'January', cfCount: 0 }], restrictions: async (f) => f.getByText(/Exceed Leave Balance/i).first().locator('xpath=ancestor::div[2]').getByText(/^Allow$/).first().click() });
    expect(o.msg).toMatch(/Success/i);
    await page.waitForTimeout(60_000);
    await signIn(page, 'employee');
    const d = weekday(addDays(today(), 7));
    await applyLeave(page, o.name, d, addDays(d, 1));
    await approve(page, o.name);
    await signIn(page, 'employee');
    const before = await balanceOf(page, o.name);
    // 1. Time-travel past the reset — 2. Leave Balance, ledger
    let after = '';
    await signIn(page, 'admin');
    await withTravel(page, D(YEAR + 1, 1, 2), async () => {
      try {
        await signIn(page, 'employee');
        after = await waitUntil(page, async () => { const b = await balanceOf(page, o.name); return b && b !== before ? b : null; }, { minutes: 15, everySec: 120, label: 'reset after travel' }) || await balanceOf(page, o.name);
      } finally { await signIn(page, 'admin'); }
    });
    actual(`Balance before reset "${before}", after "${after}" (OI-260).`);
    expect(lastNum(before)).toBe(-2);
    stillPresent(lastNum(after) === 0, 'OI-260 (negative balance wiped at reset)');
    expect(lastNum(after)).toBe(-2);
  });

  test('E2E-LP-153 Carry amount and Max Limit (EX-09) @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-153', 'new leave types');
    expected('4 carried / 6 lapse; 5 / 4; 3 / 0 (never more than unused).');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    const e = engine('validity');
    const y = later(e.joinDate, e.validityDate).getFullYear() + 1;
    const cases = [
      ['LP-153a', unused(10, { cfKind: CF_EXPIRY, cfMode: 'Percentage', cfCount: 50, cfMax: 4, cfExpires: 3, cfExpiresUnit: 'Month(s)' }), 4, 6],
      ['LP-153b', unused(9, { cfKind: CF_EXPIRY, cfMode: 'Unit', cfCount: 5, cfMax: 12, cfExpires: 3, cfExpiresUnit: 'Month(s)' }), 5, 4],
      ['LP-153c', unused(3, { cfKind: CF_EXPIRY, cfMode: 'Unit', cfCount: 5, cfExpires: 3, cfExpiresUnit: 'Month(s)' }), 3, 0],
    ];
    const out = [];
    // 1–3. Types — 4. Ledger at reset
    for (const [id, p, c, l] of cases) {
      const o = await eType(page, e, id, p);
      const at = resetsOn(await eLedger(page, o.name, e.employee, D(y, 1, 31)), D(y, 1, 1));
      out.push({ id, carried: carried(at)[0] ?? 0, lapsed: lapsed(at)[0] ?? 0, want: [c, l] });
    }
    actual(`At reset ${ledgerDate(D(y, 1, 1))}: ${JSON.stringify(out)}.`);
    for (const x of out) expect([x.carried, x.lapsed], x.id).toEqual(x.want);
  });

  test('E2E-LP-154 Max Limit 0 and fractions @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-154', 'new leave types');
    expected('All 12 carried (0 = no limit); 4.5 carried, not rounded.');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    const e = engine('validity');
    const y = later(e.joinDate, e.validityDate).getFullYear() + 1;
    // 1. 100 % Max 0 with 12 unused — 2. 50 % with 9 unused — 3. Ledger
    const A = await eType(page, e, 'LP-154a', unused(12, { cfMode: 'Percentage', cfCount: 100, cfMax: 0 }));
    const B = await eType(page, e, 'LP-154b', unused(9, { cfMode: 'Percentage', cfCount: 50, cfMax: 0 }));
    const ca = carried(resetsOn(await eLedger(page, A.name, e.employee, D(y, 1, 31)), D(y, 1, 1)));
    const cb = carried(resetsOn(await eLedger(page, B.name, e.employee, D(y, 1, 31)), D(y, 1, 1)));
    actual(`Carried: 100 % Max 0 → ${ca.join(',') || 'none'}; 50 % of 9 → ${cb.join(',') || 'none'}.`);
    expect(ca).toEqual([12]);
    expect(cb).toEqual([4.5]);
  });

  test('E2E-LP-155 Plain carry forward (EX-08) and 0 % @e2e @org-leave-policy @negative', async ({ page }) => {
    needsYes('E2E-LP-155', 'new leave types');
    expected('50 %: 12 (1 Jan 2027) → 6 → 18 → 9 → 21 → 10.5 (carried leave stays, next credit adds, never expires). Currently "Reset (Carry Forward: 24.0)" — percentage acts as on / off (OI-241). 0 %: everything lapses.');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    const e = engine('validity');
    const base = { accrual: 'Yearly', day: '1', month: 'January', leaves: 12, resetDay: '1', resetMonth: 'May', cfMode: 'Percentage', cfMax: 12 };
    // 1. 50 % Max 12 — 2. 0 % — 3. Ledger to 2029
    const A = await eType(page, e, 'LP-155', { ...base, cfCount: 50 });
    const B = await eType(page, e, 'LP-155Z', { ...base, cfCount: 0 });
    const la = await eLedger(page, A.name, e.employee, D(2029, 12, 31));
    const lb = await eLedger(page, B.name, e.employee, D(2029, 12, 31));
    const balances = la.rows.filter((r) => /Accrual|Reset|Carry/i.test(r)).map(lastNum);
    const ca = carried(la.rows.filter((r) => /Reset/i.test(r)));
    actual(`50 %: balances ${balances.join(' → ')}; carried at resets [${ca.join(', ')}]; 0 %: carried [${carried(lb.rows).join(', ') || 'none'}], lapsed [${lapsed(lb.rows).join(', ')}] (OI-241).`);
    stillPresent(ca.includes(24), 'OI-241 (percentage acts as on / off)');
    expect(carried(lb.rows).filter((c) => c > 0).length).toBe(0);
    manualFigure(e, JSON.stringify(ca.slice(0, 3)) === JSON.stringify([6, 9, 10.5]), 'carried 6 → 9 → 10.5 at the 1 May resets 2027–2029');
    expect(ca.every((c) => c <= 12)).toBeTruthy();
  });

  test('E2E-LP-156 Carry forward with expiry (EX-10) @e2e @org-leave-policy @negative', async ({ page }) => {
    needsYes('E2E-LP-156', 'new leave types');
    expected('6 carried expire at End of Day 1 Aug if unused; 1 Jan + 2 weeks → End of Day 15 Jan; 0 = never expires. Currently no expiry row (OI-242).');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    const e = engine('validity');
    const y = later(e.joinDate, e.validityDate).getFullYear() + 1;
    // 1. With expiry 3 Month(s), carry 6 at reset 1 May
    const A = await eType(page, e, 'LP-156a', { accrual: 'Yearly', day: '1', month: 'January', leaves: 0, maxBalance: 6, resetDay: '1', resetMonth: 'May', cfKind: CF_EXPIRY, cfMode: 'Unit', cfCount: 6, cfExpires: 3, cfExpiresUnit: 'Month(s)' });
    // 2. 2 Week(s) with reset 1 Jan — 3. Expires In 0
    const B = await eType(page, e, 'LP-156b', unused(6, { cfKind: CF_EXPIRY, cfMode: 'Unit', cfCount: 6, cfExpires: 2, cfExpiresUnit: 'Week(s)' }));
    const C = await eType(page, e, 'LP-156c', unused(6, { cfKind: CF_EXPIRY, cfMode: 'Unit', cfCount: 6, cfExpires: 0, cfExpiresUnit: 'Month(s)' }));
    // 4. Ledgers
    const firstMay = later(e.joinDate, e.validityDate) > D(y - 1, 5, 1) ? D(y, 5, 1) : D(y - 1, 5, 1);
    const la = await eLedger(page, A.name, e.employee, D(y + 1, 12, 31));
    const lb = await eLedger(page, B.name, e.employee, D(y + 1, 12, 31));
    const lc = await eLedger(page, C.name, e.employee, D(y + 1, 12, 31));
    const expiry = (lg) => lg.rows.filter((r) => /Expir/i.test(r));
    actual(`3-month expiry rows ${expiry(la).join(' / ') || 'none'} (want ${ledgerDate(addDays(firstMay, 0)).replace(/^\d+ \w+/, '01 Aug')}); 2-week rows ${expiry(lb).join(' / ') || 'none'} (want 15 Jan ${y}); Expires In 0 rows ${expiry(lc).join(' / ') || 'none'} (OI-242).`);
    stillPresent(!expiry(la).length && !expiry(lb).length, 'OI-242 (no expiry row)');
    expect(expiry(la).some((r) => dateOf(r).startsWith('01 Aug'))).toBeTruthy();
    expect(expiry(lb).some((r) => dateOf(r) === ledgerDate(D(y, 1, 15)))).toBeTruthy();
    expect(expiry(lc).length).toBe(0);
  });

  test('E2E-LP-157 Carry forward with overall limit @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-157', 'new leave types');
    expected('Carried held never above 10 (5 → 10 → 10); used carried leave does not count; with Overall 3 < Max 5 the lower limit applies.');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    const e = engine('validity');
    const y = later(e.joinDate, e.validityDate).getFullYear();
    const p = { accrual: 'Yearly', day: '1', month: 'January', leaves: 12, resetDay: '31', resetMonth: 'December', cfKind: CF_OVERALL, cfMode: 'Unit', cfCount: 5, cfMax: 5 };
    // 1. Overall 10, Max 5, yearly reset — 2. Ledger 3 years; plan leave using carried days
    const A = await eType(page, e, 'LP-157', { ...p, cfOverall: 10 });
    const la = await eLedger(page, A.name, e.employee, D(y + 3, 12, 31), undefined, [[weekday(D(y + 2, 1, 10)), weekday(D(y + 2, 1, 10))]]);
    // 3. Overall 3 with Max 5
    const B = await eType(page, e, 'LP-157b', { ...p, cfOverall: 3 });
    const lb = await eLedger(page, B.name, e.employee, D(y + 1, 12, 31));
    const ca = carried(la.rows.filter((r) => /Reset/i.test(r)));
    const held = la.rows.filter((r) => /Carr/i.test(r)).map(lastNum);
    actual(`Overall 10: carried at resets [${ca.join(', ')}], carried-held figures [${held.join(', ')}]; Overall 3: carried [${carried(lb.rows).join(', ')}].`);
    expect(ca.every((c) => c <= 5)).toBeTruthy();
    expect(Math.max(...ca, 0)).toBeGreaterThan(0);
    expect(carried(lb.rows).every((c) => c <= 3)).toBeTruthy();
  });

  test('E2E-LP-158 No encashment control @e2e @org-leave-policy', async ({ page }) => {
    expected('No encashment control (not available); order carry → encash → lapse applies when it exists.');
    us3Only('Advanced Leave Builder (E04).');
    await openLP(page);
    const f = await openAdvanced(page);
    await step(f, 'Entitlement');
    await f.getByRole('button', { name: /Add Entitlement Period/i }).first().click();
    await pause(page, 1000);
    // 1. Inspect Carry Forward and Reset sections (incl. Carry Forward kinds)
    const t = await textOf(f);
    const kinds = await optionsOf(f, /^Carry Forward/i).catch(() => []);
    await f.getByRole('button', { name: /^Cancel$/i }).last().click();
    await f.getByRole('button', { name: /close|✕/i }).first().click();
    actual(`Period form mentions encash: ${/encash/i.test(t)}; Carry Forward kinds [${kinds.join(', ')}].`);
    expect(t).not.toMatch(/encash/i);
    expect(kinds.join(' ')).not.toMatch(/encash/i);
  });

  test('E2E-LP-159 Opening balance lapses at a reset @e2e @org-leave-policy', async ({ page }) => {
    expected('Opening balance lapses at End of Day of the reset like other unused leave.');
    us3Only('Leave Ledger exists on US3 only (E04).');
    const type = testData('E2E_LP_MAXBALANCE_TYPE', 'maxBalanceType', 'LP-092 (Max Balance 15, CF 0, reset 1 Dec)');
    await openLP(page);
    // 1. Ledger across the reset (1 Dec)
    const lg = await ledger(page, { type, end: D(YEAR, 12, 31) });
    const at = resetsOn(lg, D(YEAR, 12, 1));
    const before = lastNum(lg.rows.filter((r) => dateOf(r) && new Date(dateOf(r)) < D(YEAR, 12, 1)).slice(-1)[0]);
    actual(`Balance before 01 Dec ${before}; reset rows ${at.join(' / ') || 'none'}.`);
    expect(lapsed(at)[0]).toBeGreaterThanOrEqual(15);
    expect(lapsed(at)[0]).toBe(before);
  });

  test('E2E-LP-160 Re-hire in the same year @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-160', 'termination + re-hire');
    expected('Opening balance (or One Time credit) granted again. Not observed.');
    us3Only('Leave Ledger exists on US3 only (E04).');
    const emp = testData('E2E_LP_REHIRE_EMPLOYEE', null, 'QA Auto employee on a type with opening balance (to terminate and re-hire)');
    const type = testData('E2E_LP_REHIRE_TYPE', null, 'the type with opening balance that employee holds');
    test.skip(!/^QA Auto/i.test(emp), 'Only a QA Auto employee may be terminated.');
    const openProfile = async () => {
      await openMenu(page, 'Employee', 'Employee', '/app/employee');
      await page.getByPlaceholder(/Search/i).first().fill(emp); await page.keyboard.press('Enter'); await pause(page, 3000);
      await page.locator('tbody tr').filter({ hasText: emp }).first().click();
      await pause(page, 3000);
    };
    // 1. Terminate; re-hire in the same year
    await signIn(page, 'admin');
    await openProfile();
    await page.getByRole('button', { name: /Terminate|Exit|Offboard/i }).first().click();
    const t = await clickRead(dialog(page), /^(Terminate|Confirm|Submit|Save)$/i, 30_000);
    logCleanup(`Employee "${emp}" terminated (E2E-LP-160).`);
    await openProfile();
    await page.getByRole('button', { name: /Re-?hire|Rejoin|Reactivate/i }).first().click();
    const r = await clickRead(dialog(page), /^(Re-?hire|Confirm|Submit|Save)$/i, 30_000);
    logCleanup(`Employee "${emp}" re-hired (E2E-LP-160).`);
    // 2. Ledger, Leave Balance
    await openLP(page);
    const lg = await ledger(page, { type, employee: emp, start: D(YEAR, 1, 1), end: D(YEAR, 12, 31) });
    const openings = lg.rows.filter((r2) => /Opening Balance|One Time/i.test(r2));
    actual(`Terminate "${t}"; re-hire "${r}"; opening / One Time rows this year: ${openings.join(' / ') || 'none'}.`);
    expect(openings.length).toBeGreaterThanOrEqual(2);
  });

  test('E2E-LP-161 Deductible Holidays: All Holidays @e2e @org-leave-policy @negative', async ({ page }) => {
    needsYes('E2E-LP-161', 'new leave type');
    expected('Separate row "Deducted Holidays from Accrual" on the credit date; Total Leave keeps the full figure, balance goes down. Currently no deduction row (OI-258).');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    const e = engine('validity');
    // 1. Monthly 2 with Deductible Holidays All Holidays — 2. Ledger
    const o = await eType(page, e, 'LP-161', { accrual: 'Monthly', day: '1', leaves: 2, deductible: 'All Holidays' });
    const lg = await eLedger(page, o.name, e.employee, D(YEAR, 12, 31));
    const ded = lg.rows.filter((r) => /Deducted Holidays from Accrual/i.test(r));
    actual(`Deduction rows ${ded.join(' / ') || 'none'}; tiles ${JSON.stringify(lg.tiles)} (OI-258).`);
    stillPresent(!ded.length, 'OI-258 (no deduction row)');
    expect(ded.length).toBeGreaterThan(0);
    expect(ded.every((r) => lg.rows.some((x) => /Accrual \+/i.test(x) && dateOf(x) === dateOf(r)))).toBeTruthy();
  });

  test('E2E-LP-162 Holidays on workdays and deduction limits (EX-17) @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-162', 'holiday policy change on branch + new leave type');
    expected('+10 then −8 → 2; weekend / optional / other-branch holidays not deducted; never below 0; joiner only holidays in the effective part; added holiday → new ledger line.');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    const e = engine('validity');
    const n = Number(testData('E2E_LP_WORKDAY_HOLIDAYS', null, 'number of workday holidays this year on the engine branch (manual: 8; weekend / optional holidays also present)'));
    const y = later(e.joinDate, e.validityDate).getFullYear() + 1;
    // 1. Yearly 10 on 1 Jan, Holidays on workdays — 2. Ledger (a full year after joining)
    const o = await eType(page, e, 'LP-162', { accrual: 'Yearly', day: '1', month: 'January', leaves: 10, deductible: 'Holidays on workdays' });
    const lg = await eLedger(page, o.name, e.employee, D(y, 12, 31), D(y, 1, 1));
    const jan = lg.rows.filter((r) => dateOf(r) === ledgerDate(D(y, 1, 1)));
    const ded = jan.find((r) => /Deduct/i.test(r)) || '';
    // 3. Adding a mid-year holiday and 4. a mid-year joiner: recorded, not automated (holiday policy change)
    actual(`01 Jan rows ${jan.join(' / ')}; deduction "${ded}" (workday holidays ${n}); steps 3–4 recorded only.`);
    expect(jan.some((r) => plus(r) === 10)).toBeTruthy();
    expect(Number((ded.match(/-\s?(\d+(?:\.\d+)?)/) || [])[1])).toBe(Math.min(n, 10));
    expect(lastNum(jan[jan.length - 1])).toBeGreaterThanOrEqual(0);
  });

  test('E2E-LP-163 Round first, then deduct @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-163', 'new leave type');
    expected('2.08 → 3, minus 2 → 1.');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    const e = engine('validity');
    // 1. Yearly 5, Start of Policy, Maximum / Day, Deductible Holidays — 2. Ledger
    const o = await eType(page, e, 'LP-163', { accrual: 'Yearly', day: '1', month: 'January', leaves: 5, prorate: 'Start of Policy', prorateBy: 'No. of Effective Months', round: ['Maximum', 'Day'], deductible: 'All Holidays' });
    const lg = await eLedger(page, o.name, e.employee, D(e.joinDate.getFullYear(), 12, 31));
    const first = lg.rows.filter((r) => dateOf(r) === ledgerDate(later(e.joinDate, e.validityDate)));
    actual(`Rows on the effective date: ${first.join(' / ')}.`);
    expect(first.some((r) => Number.isInteger(plus(r)) && plus(r) > 0)).toBeTruthy();
    manualFigure(e, first.some((r) => plus(r) === 3) && lastNum(first[first.length - 1]) === 1, '+3 then −2 → 1');
  });

  test('E2E-LP-164 Two entitlement periods (EX-12) @e2e @org-leave-policy @negative', async ({ page }) => {
    needsYes('E2E-LP-164', 'new leave type');
    expected('05-Aug joiner: 1 Jan 2027 +12; End of Day 4 Aug 2027 lapse → 0; "Entitlement Transition" 5 Aug 2027, no credit; 1 Jan 2028 +18. 01-Jan joiner: +12 2026, lapse 31 Dec, +18 on 1 Jan 2027 surviving the reset. Currently +12 and +18 in 2027 (OI-259).');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    const e = engine('validity');
    const y = e.joinDate.getFullYear();
    const p = { accrual: 'Yearly', day: '1', month: 'January', resetDay: '1', resetMonth: 'January', cfCount: 0 };
    // 1. P1 Yearly 12 from DOJ; P2 Yearly 18 from 1 Year(s) DOJ; Prorate off — 2. Ledgers to 2028
    const o = await eType(page, e, 'LP-164', [{ ...p, after: 0, afterUnit: 'Day(s)', leaves: 12 }, { ...p, after: 1, afterUnit: 'Year(s)', leaves: 18 }]);
    const lg = await eLedger(page, o.name, e.employee, D(y + 2, 12, 31));
    const anniv = addDays(D(y + 1, e.joinDate.getMonth() + 1, e.joinDate.getDate()), 0);
    const inYear = (yy) => lg.rows.filter((r) => /\+/.test(r) && /Accrual/i.test(r) && dateOf(r).endsWith(String(yy))).map(plus);
    const transition = lg.rows.find((r) => /Entitlement Transition/i.test(r)) || '';
    const lapseBefore = lg.rows.find((r) => dateOf(r) === ledgerDate(addDays(anniv, -1)) && /Laps/i.test(r)) || '';
    actual(`Credits ${y + 1}: [${inYear(y + 1).join(', ')}], ${y + 2}: [${inYear(y + 2).join(', ')}]; transition "${transition}"; lapse before anniversary "${lapseBefore}" (OI-259). Second (01-Jan) joiner: record by hand.`);
    stillPresent(inYear(y + 1).includes(12) && inYear(y + 1).includes(18), 'OI-259 (+12 and +18 in the same year)');
    expect(dateOf(transition)).toBe(ledgerDate(anniv));
    expect(plus(transition) || 0).toBe(0);
    expect(inYear(y + 2)).toContain(18);
    expect(inYear(y + 1)).not.toContain(18);
  });

  test('E2E-LP-165 Mixed anchors and falling allowance @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-165', 'new leave type');
    expected('Saved without warning; each period counts from its own anchor; lower later allowance accepted.');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    const e = engine('validity', 'confirm');
    // 1. P1 0 Day(s) from DOJ Yearly 12; P2 1 Year(s) from Confirmation Date Yearly 6 — 2. Submit; ledger
    const o = await eType(page, e, 'LP-165', [{ after: 0, afterUnit: 'Day(s)', from: 'Date of Joining', accrual: 'Yearly', day: '1', month: 'January', leaves: 12 }, { after: 1, afterUnit: 'Year(s)', from: 'Confirmation Date', accrual: 'Yearly', day: '1', month: 'January', leaves: 6 }]);
    const lg = await eLedger(page, o.name, e.employee, D(e.confirmDate.getFullYear() + 2, 12, 31));
    const transition = lg.rows.find((r) => /Entitlement Transition/i.test(r)) || '';
    const sixes = lg.rows.filter((r) => /Accrual/i.test(r) && plus(r) === 6);
    actual(`"${o.msg}"; transition "${transition}" (want ${ledgerDate(addMonths12(e.confirmDate))}); credits of 6: ${sixes.map(dateOf).join(', ')}.`);
    expect(o.msg).not.toMatch(/warn/i);
    expect(dateOf(transition)).toBe(ledgerDate(addMonths12(e.confirmDate)));
    expect(sixes.length).toBeGreaterThan(0);
  });

  /** One year after a date (same day; 29 Feb → 28 Feb). */
  function addMonths12(d) { const x = new Date(d.getFullYear() + 1, d.getMonth(), 1); x.setDate(Math.min(d.getDate(), new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate())); return x; }

  // ---- end of cases ----
});
