// ------------------------------------------------------------------
// E2E — 04. Organization › Leave Policy — Entitlement engine B9.4: effective date, frequencies, special days, proration (E2E-LP-129…147)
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

test.describe('E2E › Organization › Leave Policy › Entitlement engine B9.4: effective date, frequencies, special days, proration', () => {
  test.slow();

  // Every engine case: US3 (Advanced builder + Leave Ledger), engine employee and dates from .env (decision E3).
  // Credit DATES follow from the rule for any date of joining and are asserted; AMOUNTS from the manual's worked
  // example are asserted only when the engine employee has the manual's dates (manualFigure), otherwise recorded.

  /** Creates an engine QA type for the engine employee's branch. */
  async function eType(page, e, id, periods, extra = {}) {
    await openLP(page);
    const o = await createAdvanced(page, { name: qaName(id), code: qaCode(id), validityFrom: e.validityDate, applicable: { branches: [e.branch] }, periods: [].concat(periods), ...extra });
    expect(o.msg, `${id} created`).toMatch(/Success/i);
    return o;
  }

  /** Ledger of a type for an employee (dates optional). */
  async function eLedger(page, type, employee, end, start) {
    await openLP(page);
    return ledger(page, { type, employee, end, start });
  }

  /** d + n months, keeping the day number but clamped to the month's last day (31 Jan + 1 → 28/29 Feb). */
  const addMonths = (d, n) => { const x = new Date(d.getFullYear(), d.getMonth() + n, 1); x.setDate(Math.min(d.getDate(), new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate())); return x; };
  const creditRows = (lg) => lg.rows.filter((r) => /Accrual|Opening/i.test(r) && /\+\s?\d/.test(r));
  const dateOf = (row) => (String(row).match(/\b\d{2} [A-Z][a-z]{2} \d{4}\b/) || [''])[0];
  const plus = (row) => Number((String(row).match(/\+\s?(\d+(?:\.\d+)?)/) || [])[1]);
  const later = (a, b) => (a > b ? a : b);

  test('E2E-LP-129 Effective After from joining and confirmation (EX-06) @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-129', 'new leave types');
    expected('First credit on the effective date: 15 Aug 2026 +5.0; 05 Nov 2026 +2.0; 05 Aug 2027 +5.0 (nothing in 2026 or 1 Jan 2027); 28 Apr 2027 +9.0. Later credits full on 1 Jan; first credit dated at the effective date whatever the anchor.');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    test.setTimeout(60 * 60_000);
    const e = engine('validity', 'confirm');
    const base = { accrual: 'Yearly', day: '1', month: 'January', leaves: 12, prorate: 'Start of Policy', prorateBy: 'No. of Effective Months', round: ['Maximum', 'Day'] };
    const variants = [
      { id: 'LP-129a', p: { after: 10, afterUnit: 'Day(s)', from: 'Date of Joining' }, eff: addDays(e.joinDate, 10), amount: 5 },
      { id: 'LP-129b', p: { after: 3, afterUnit: 'Month(s)', from: 'Date of Joining' }, eff: addMonths(e.joinDate, 3), amount: 2 },
      { id: 'LP-129c', p: { after: 1, afterUnit: 'Year(s)', from: 'Date of Joining' }, eff: addMonths(e.joinDate, 12), amount: 5 },
      { id: 'LP-129d', p: { after: 1, afterUnit: 'Month(s)', from: 'Confirmation Date' }, eff: addMonths(e.confirmDate, 1), amount: 9 },
    ];
    const got = [];
    // 1. Create the four types — 2. Ledger to 31 Dec 2027
    for (const v of variants) {
      const o = await eType(page, e, v.id, { ...base, ...v.p });
      if (v.id === 'LP-129c') saveState(S, { lp129c: o.name });
      const lg = await eLedger(page, o.name, e.employee, D(e.joinDate.getFullYear() + 1, 12, 31));
      const first = creditRows(lg)[0] || '';
      const jan1 = creditRows(lg).filter((r) => dateOf(r) === ledgerDate(D(v.eff.getFullYear() + 1, 1, 1)));
      got.push({ ...v, first, jan1: jan1.map(plus) });
    }
    actual(got.map((g) => `${g.id}: first "${g.first}" (effective ${ledgerDate(g.eff)}), next 1 Jan ${g.jan1.join(',') || '—'}`).join('; '));
    for (const g of got) {
      expect(dateOf(g.first), `${g.id} first credit date`).toBe(ledgerDate(g.eff));
      manualFigure(e, plus(g.first) === g.amount, `${g.id} first credit +${g.amount}`);
      if (g.jan1.length) expect(g.jan1[0], `${g.id} later credit full`).toBe(12);
    }
  });

  test('E2E-LP-130 Effective After month-end and day-count rules @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-130', 'new leave types (+ creating employee)');
    expected('31 Jan + 1 month = 28 Feb (29 Feb in a leap year); DOJ + 90 days with DOJ counted as day 0; months keep the day number (5 Aug + 3 months = 5 Nov).');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    const e = engine('validity', 'employee2', 'join2');
    test.skip(e.join2.slice(5) !== '01-31', 'Test data: E2E_LP_ENGINE_JOIN_DATE2 must be a 31 January joiner for this case.');
    const p = { accrual: 'Monthly', day: 'Joining Date', leaves: 1 };
    // 1. 1 Month(s) from DOJ; employee DOJ 31 Jan — 2. 90 Day(s) from DOJ — 3. Ledgers
    const A = await eType(page, e, 'LP-130A', { ...p, after: 1, afterUnit: 'Month(s)' });
    const B = await eType(page, e, 'LP-130B', { ...p, after: 90, afterUnit: 'Day(s)' });
    const la = await eLedger(page, A.name, e.employee2, D(e.join2Date.getFullYear(), 12, 31));
    const lb = await eLedger(page, B.name, e.employee, D(e.joinDate.getFullYear() + 1, 12, 31));
    const lm = await eLedger(page, A.name, e.employee, D(e.joinDate.getFullYear() + 1, 12, 31));
    const y = e.join2Date.getFullYear(); const feb = new Date(y, 1, (y % 4 === 0 && (y % 100 !== 0 || y % 400 === 0)) ? 29 : 28);
    actual(`31-Jan joiner +1 month first credit "${creditRows(la)[0] || 'none'}" (want ${ledgerDate(feb)}); +90 days "${creditRows(lb)[0] || 'none'}" (want ${ledgerDate(addDays(e.joinDate, 90))}); +1 month keeps day "${creditRows(lm)[0] || 'none'}".`);
    expect(dateOf(creditRows(la)[0])).toBe(ledgerDate(feb));
    expect(dateOf(creditRows(lb)[0])).toBe(ledgerDate(addDays(e.joinDate, 90)));
    expect(dateOf(creditRows(lm)[0])).toBe(ledgerDate(addMonths(e.joinDate, 1)));
  });

  test('E2E-LP-131 Effective date is the later of Effective After and Validity From @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-131', 'new leave types');
    expected('Effective 1 Oct; credit Oct–Dec = 3 on 01 Oct (currently ledger +4.0, Leave Balance 3, OI-213). Back-dated type: Validity From, not the creation date, governs the first credit.');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    const e = engine('validity');
    const y = e.joinDate.getFullYear();
    const vf = D(y, 10, 1);
    const p = { after: 1, afterUnit: 'Month(s)', accrual: 'Yearly', day: '1', month: 'January', leaves: 12, prorate: 'Start of Policy', prorateBy: 'No. of Effective Months' };
    // 1. 1 Month(s) from DOJ, Validity From 01-Oct — 2. Ledger
    const A = await eType(page, e, 'LP-131', p, { validityFrom: vf });
    const la = await eLedger(page, A.name, e.employee, D(y, 12, 31));
    const eff = later(addMonths(e.joinDate, 1), vf);
    // 3. Back-dated type: Validity From = configured (manual 01-Jan-2026), created today
    const B = await eType(page, e, 'LP-131B', { ...p, after: 0, afterUnit: 'Day(s)' });
    const lb = await eLedger(page, B.name, e.employee, D(y, 12, 31));
    const effB = later(e.joinDate, e.validityDate);
    const firstA = creditRows(la)[0] || ''; const firstB = creditRows(lb)[0] || '';
    actual(`LP-131 first "${firstA}" (effective ${ledgerDate(eff)}); back-dated first "${firstB}" (effective ${ledgerDate(effB)}, created ${ledgerDate(today())}) (OI-213).`);
    expect(dateOf(firstA)).toBe(ledgerDate(eff));
    expect(dateOf(firstB)).toBe(ledgerDate(effB));
    stillPresent(e.manualDates && plus(firstA) === 4, 'OI-213 (ledger +4.0 instead of 3)');
    manualFigure(e, plus(firstA) === 3, 'credit Oct–Dec = 3 on 01 Oct');
  });

  test('E2E-LP-132 Nothing before the effective date @e2e @org-leave-policy @negative', async ({ page }) => {
    expected('No credit, no reset row before the effective date; type not offered on Apply Leave.');
    us3Only('Leave Ledger exists on US3 only (E04).');
    const e = engine();
    const type = testData('E2E_LP_129C_TYPE', 'lp129c', 'LP-129c (1 Year from DOJ)');
    const eff = addMonths(e.joinDate, 12);
    // 1. Ledger for the join year
    const lg = await eLedger(page, type, e.employee, D(e.joinDate.getFullYear(), 12, 31), D(e.joinDate.getFullYear(), 1, 1));
    const early = lg.rows.filter((r) => /Accrual|Opening|Reset/i.test(r));
    // 2. Apply Leave before the effective date (only when the engine employee is the Employee login)
    let offered = 'not checked (engine employee is not the Employee login)';
    const empFirst = (employeeFact('NAME') || '').split(/\s+/)[0];
    if (empFirst && new RegExp(esc(empFirst), 'i').test(e.employee) && today() < eff) { await signIn(page, 'employee'); offered = String((await offeredTypes(page)).includes(type)); }
    actual(`Rows before ${ledgerDate(eff)}: ${early.join(' / ') || 'none'}; offered on Apply Leave: ${offered}.`);
    expect(early.length).toBe(0);
    if (offered === 'true' || offered === 'false') expect(offered).toBe('false');
  });

  test('E2E-LP-133 Probation: accrual during probation vs. Confirmation anchor @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-133', 'new leave types');
    expected('A credits during probation; B starts only at confirmation; C: opening 6 on DOJ + 6 months (waiting period + opening balance pattern).');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    const e = engine('validity', 'confirm');
    const end = D(e.confirmDate.getFullYear() + 1, 12, 31);
    // 1–3. Types A, B, C — 4. Ledgers
    const A = await eType(page, e, 'LP-133A', { after: 0, afterUnit: 'Day(s)', from: 'Date of Joining', accrual: 'Monthly', day: '1', leaves: 1 });
    const B = await eType(page, e, 'LP-133B', { after: 0, afterUnit: 'Day(s)', from: 'Confirmation Date', accrual: 'Monthly', day: '1', leaves: 1 });
    const C = await eType(page, e, 'LP-133C', { after: 6, afterUnit: 'Month(s)', from: 'Date of Joining', accrual: 'Monthly', day: '1', leaves: 0, maxBalance: 6 });
    const la = await eLedger(page, A.name, e.employee, end);
    const lb = await eLedger(page, B.name, e.employee, end);
    const lc = await eLedger(page, C.name, e.employee, end);
    const inProbation = (lg) => creditRows(lg).filter((r) => new Date(dateOf(r)) < e.confirmDate);
    const opening = lc.rows.find((r) => /Opening Balance/i.test(r)) || '';
    actual(`A credits in probation ${inProbation(la).length}; B first "${creditRows(lb)[0] || 'none'}" (confirmation ${ledgerDate(e.confirmDate)}); C opening "${opening}" (want ${ledgerDate(addMonths(e.joinDate, 6))} +6).`);
    expect(inProbation(la).length).toBeGreaterThan(0);
    expect(inProbation(lb).length).toBe(0);
    expect(dateOf(opening)).toBe(ledgerDate(addMonths(e.joinDate, 6)));
    expect(plus(opening)).toBe(6);
  });

  test('E2E-LP-134 Credits per year by frequency @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-134', '10 new leave types');
    expected('Credits: Yearly 1, Half Yearly 2, Triannually 3, Quarterly 4 (Quarterly 3 → 12), Bi-Monthly 6, Monthly 12, Semi-Monthly 24, Bi-Weekly 26/27 (Monday 2026: 27), Weekly 52/53 (every Thursday), One Time once ever. Each credit = No.of Leaves; all credits equal. For a 1 Apr joiner: Quarterly 9, Semi-Monthly 18, Bi-Weekly 21, Weekly 41.');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    test.setTimeout(90 * 60_000);
    const e = engine('validity', 'employee2', 'join2');
    test.skip(e.join2Date > e.validityDate, 'Test data: E2E_LP_ENGINE_EMPLOYEE2 must have joined on or before Validity From (E2E_LP_ENGINE_VALIDITY_FROM).');
    const y = e.validityDate.getFullYear();
    const mondays = (() => { let n = 0; const d = new Date(y, 0, 1); while (d.getDay() !== 1) d.setDate(d.getDate() + 1); for (; d.getFullYear() === y; d.setDate(d.getDate() + 14)) n++; return n; })();
    const thursdays = (() => { let n = 0; for (let d = new Date(y, 0, 1); d.getFullYear() === y; d.setDate(d.getDate() + 1)) if (d.getDay() === 4) n++; return n; })();
    const freqs = [
      ['Yearly', { day: '1', month: 'January' }, 1], ['Half Yearly', { day: '1', month: 'January' }, 2], ['Triannually', { day: '1', month: 'January' }, 3],
      ['Quarterly', { day: '1', month: 'January' }, 4], ['Bi-Monthly', { day: '1', month: 'January' }, 6], ['Monthly', { day: '1' }, 12],
      ['Semi-Monthly', { day: '1 & 16' }, 24], ['Bi-Weekly', { day: 'Monday' }, mondays], ['Weekly', { day: 'Thursday' }, thursdays], ['One Time', { day: '1', month: 'January' }, 1],
    ];
    const got = [];
    // 1. Amount-1 types for all 10 frequencies — 2. Ledger for the validity year
    for (const [fr, extra, want] of freqs) {
      const o = await eType(page, e, `LP-134-${fr.replace(/\W/g, '')}`, { accrual: fr, leaves: 1, ...extra, resetMonth: 'January' });
      const lg = await eLedger(page, o.name, e.employee2, D(y, 12, 31), D(y, 1, 1));
      const cr = creditRows(lg).map(plus);
      got.push({ fr, want, n: cr.length, equal: cr.every((c) => c === 1) });
    }
    actual(`Credits in ${y}: ${got.map((g) => `${g.fr} ${g.n} (want ${g.want}, all = 1: ${g.equal})`).join('; ')}. 1 Apr joiner figures: record by hand.`);
    for (const g of got) { expect(g.n, g.fr).toBe(g.want); expect(g.equal, `${g.fr} credits equal`).toBeTruthy(); }
  });

  test('E2E-LP-135 Day 29–31 in a short month @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-135', 'new leave type');
    expected('Feb credit on 28 Feb (29 in leap year), Apr / Jun on 30th; resets the same way.');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    const e = engine('validity');
    const y = e.joinDate.getFullYear() + 1;
    // 1. Monthly Day 31 accrual and reset Monthly Day 30 — 2. Ledger Jan–Jun
    const o = await eType(page, e, 'LP-135', { accrual: 'Monthly', day: '31', leaves: 1, reset: 'Monthly', resetDay: '30', resetMonth: null });
    const lg = await eLedger(page, o.name, e.employee, D(y, 6, 30), D(y, 1, 1));
    const feb = new Date(y, 2, 0); const dates = creditRows(lg).map(dateOf);
    const resets = lg.rows.filter((r) => /Reset/i.test(r)).map(dateOf);
    actual(`Credit dates ${dates.join(', ')}; reset dates ${resets.join(', ')}.`);
    expect(dates).toEqual(expect.arrayContaining([ledgerDate(feb), ledgerDate(D(y, 4, 30)), ledgerDate(D(y, 6, 30))]));
    expect(resets).toEqual(expect.arrayContaining([ledgerDate(feb), ledgerDate(D(y, 4, 30)), ledgerDate(D(y, 6, 30))]));
  });

  test('E2E-LP-136 Special days: Last Day, Joining Date, Policy Date, Birth Date @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-136', 'new leave types');
    expected('Last Day = month end; Joining Date = the 5th every credit; Policy Date = the 15th (Validity From day); Birth Date with no DOB: decision pending (OI-256), record.');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    const e = engine();
    const y = e.joinDate.getFullYear();
    const vf = D(y, 1, 15);
    const out = {};
    // 1. Monthly types with each special day — 2. Ledgers
    for (const day of ['Last Day', 'Joining Date', 'Policy Date', 'Birth Date']) {
      const o = await eType(page, e, `LP-136-${day.replace(/\W/g, '')}`, { accrual: 'Monthly', day, leaves: 1 }, { validityFrom: vf });
      const lg = await eLedger(page, o.name, e.employee, D(y + 1, 3, 31));
      out[day] = creditRows(lg).map(dateOf).filter(Boolean).slice(0, 6);
    }
    actual(`Credit dates ${JSON.stringify(out)} (Birth Date with no DOB: OI-256, record).`);
    const dayNo = (s) => Number(s.slice(0, 2));
    const isMonthEnd = (s) => { const d = new Date(s); return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() === d.getDate(); };
    expect(out['Last Day'].length).toBeGreaterThan(0);
    expect(out['Last Day'].every(isMonthEnd)).toBeTruthy();
    expect(out['Joining Date'].slice(1).every((s) => dayNo(s) === e.joinDate.getDate())).toBeTruthy();
    expect(out['Policy Date'].slice(1).every((s) => dayNo(s) === 15)).toBeTruthy();
  });

  test('E2E-LP-137 Joining Month and Policy Month; anniversary year @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-137', 'new leave types');
    expected('Joining Month: each employee in own joining month (own anniversary year with matching reset). Policy Month: March for all.');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    const e = engine('validity', 'employee2', 'join2');
    test.skip(e.joinDate.getMonth() === e.join2Date.getMonth(), 'Test data: the two engine employees need different joining months.');
    const y = Math.max(e.joinDate.getFullYear(), e.join2Date.getFullYear()) + 1;
    // 1. Yearly Day 1 Month Joining Month, reset same — 2. Yearly Month Policy Month (Validity From March)
    const A = await eType(page, e, 'LP-137J', { accrual: 'Yearly', day: '1', month: 'Joining Month', leaves: 12, resetMonth: 'Joining Month' }, { applicable: { branches: [...new Set([e.branch, process.env.E2E_LP_ENGINE_BRANCH2 || e.branch])] } });
    const B = await eType(page, e, 'LP-137P', { accrual: 'Yearly', day: '1', month: 'Policy Month', leaves: 12 }, { validityFrom: D(e.validityDate.getFullYear(), 3, 1), applicable: { branches: [...new Set([e.branch, process.env.E2E_LP_ENGINE_BRANCH2 || e.branch])] } });
    // 3. Ledgers
    const months = async (type, emp) => creditRows(await eLedger(page, type, emp, D(y, 12, 31), D(y, 1, 1))).map((r) => dateOf(r).slice(3, 6));
    const j1 = await months(A.name, e.employee); const j2 = await months(A.name, e.employee2);
    const p1 = await months(B.name, e.employee); const p2 = await months(B.name, e.employee2);
    const mon = (d) => d.toLocaleString('en-GB', { month: 'short' });
    actual(`${y}: Joining Month credits ${j1.join(',')} / ${j2.join(',')} (joins ${mon(e.joinDate)} / ${mon(e.join2Date)}); Policy Month ${p1.join(',')} / ${p2.join(',')}.`);
    expect(j1).toContain(mon(e.joinDate)); expect(j2).toContain(mon(e.join2Date));
    expect(p1).toEqual(['Mar']); expect(p2).toEqual(['Mar']);
  });

  test('E2E-LP-138 Birth Month credits @e2e @org-leave-policy @negative', async ({ page }) => {
    needsYes('E2E-LP-138', 'new leave type');
    expected('Credit in October; proration counts to the next birth month; no DOB → nothing, no fallback. Currently joining month used (OI-256): record.');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    const e = engine('validity');
    const dob = new Date(`${testData('E2E_LP_ENGINE_DOB', null, 'the engine employee\'s Date of Birth (YYYY-MM-DD; manual: October)')}T00:00:00`);
    const noDob = testData('E2E_LP_NO_DOB_EMPLOYEE', null, 'QA employee with empty Date of Birth');
    // 1. Yearly Day 1 Month Birth Month, prorated by months — 2. Ledgers
    const o = await eType(page, e, 'LP-138', { accrual: 'Yearly', day: '1', month: 'Birth Month', leaves: 12, prorate: 'Start of Policy', prorateBy: 'No. of Effective Months' }, { applicable: { branches: [...new Set([e.branch, process.env.E2E_LP_NO_DOB_BRANCH || e.branch])] } });
    const end = D(e.joinDate.getFullYear() + 1, 12, 31);
    const lb = await eLedger(page, o.name, e.employee, end);
    const ln = await eLedger(page, o.name, noDob, end);
    const mon = dob.toLocaleString('en-GB', { month: 'short' });
    const months = creditRows(lb).map((r) => dateOf(r).slice(3, 6));
    actual(`Credit months ${months.join(', ')} (birth month ${mon}); no-DOB employee credits ${creditRows(ln).length} (OI-256).`);
    expect(months.filter((m) => m !== mon).length).toBe(0);
    stillPresent(creditRows(ln).length > 0, 'OI-256 (joining month used when DOB is missing)');
    expect(creditRows(ln).length).toBe(0);
  });

  test('E2E-LP-139 Bi-Weekly cycle start @e2e @org-leave-policy @negative', async ({ page }) => {
    needsYes('E2E-LP-139', 'new leave type');
    expected('Intended: same fortnights for all, from the first Monday on or after Validity From. Currently each employee has an own cycle from the first Monday after eligibility (OI-257).');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    const e = engine('validity', 'employee2', 'join2');
    let vf = addDays(e.validityDate, 0); while (vf.getDay() !== 3) vf = addDays(vf, 1);   // a Wednesday
    let monday = addDays(vf, 0); while (monday.getDay() !== 1) monday = addDays(monday, 1);
    // 1. Bi-Weekly Monday, Validity From a Wednesday — 2. Ledgers
    const o = await eType(page, e, 'LP-139', { accrual: 'Bi-Weekly', day: 'Monday', leaves: 1 }, { validityFrom: vf, applicable: { branches: [...new Set([e.branch, process.env.E2E_LP_ENGINE_BRANCH2 || e.branch])] } });
    const end = D(Math.max(e.joinDate.getFullYear(), e.join2Date.getFullYear()) + 1, 6, 30);
    const d1 = creditRows(await eLedger(page, o.name, e.employee, end)).map((r) => new Date(dateOf(r)));
    const d2 = creditRows(await eLedger(page, o.name, e.employee2, end)).map((r) => new Date(dateOf(r)));
    const onCycle = (d) => Math.round((d - monday) / 86_400_000) % 14 === 0;
    actual(`Cycle anchor ${ledgerDate(monday)}; employee 1 on cycle ${d1.filter(onCycle).length}/${d1.length}; employee 2 on cycle ${d2.filter(onCycle).length}/${d2.length} (OI-257).`);
    stillPresent(!d1.concat(d2).every(onCycle), 'OI-257 (own bi-weekly cycle per employee)');
    expect(d1.length + d2.length).toBeGreaterThan(0);
    expect(d1.concat(d2).every(onCycle)).toBeTruthy();
  });

  test('E2E-LP-140 Prorate Accrual not ticked @e2e @org-leave-policy @negative', async ({ page }) => {
    needsYes('E2E-LP-140', 'new leave type');
    expected('Intended: nothing in 2026; +5 on 1 Jan 2027. Currently +5 (full) on 5 Aug (OI-246).');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    const e = engine('validity');
    const y = e.joinDate.getFullYear();
    // 1. Yearly 5 on 1 Jan, Prorate unticked — 2. Ledger
    const o = await eType(page, e, 'LP-140', { accrual: 'Yearly', day: '1', month: 'January', leaves: 5 });
    const cr = creditRows(await eLedger(page, o.name, e.employee, D(y + 1, 12, 31)));
    const inJoinYear = cr.filter((r) => dateOf(r).endsWith(String(y)));
    actual(`Credits ${cr.join(' / ')} (OI-246).`);
    stillPresent(inJoinYear.some((r) => dateOf(r) === ledgerDate(e.joinDate)), 'OI-246 (full credit on the joining date)');
    expect(inJoinYear.length).toBe(0);
    expect(cr.some((r) => dateOf(r) === ledgerDate(D(y + 1, 1, 1)) && plus(r) === 5)).toBeTruthy();
  });

  test('E2E-LP-141 Prorate ticked, No Prorate @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-141', 'new leave type');
    expected('+5 on 5 Aug (full period amount on the effective date). Not yet observed (OI-247).');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    const e = engine('validity');
    // 1. Yearly 5, Prorate No Prorate — 2. Ledger
    const o = await eType(page, e, 'LP-141', { accrual: 'Yearly', day: '1', month: 'January', leaves: 5, prorate: 'No Prorate' });
    const first = creditRows(await eLedger(page, o.name, e.employee, D(e.joinDate.getFullYear(), 12, 31)))[0] || '';
    actual(`First credit "${first}" (effective ${ledgerDate(later(e.joinDate, e.validityDate))}) (OI-247).`);
    expect(dateOf(first)).toBe(ledgerDate(later(e.joinDate, e.validityDate)));
    expect(plus(first)).toBe(5);
  });

  test('E2E-LP-142 Start of Policy, yearly, by months; only the first credit cut @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-142', 'new leave type');
    expected('First credit 3.0 / 2.0 / 2.0 (joining month counts whole); 1 Jan next year full +6 (later cycles not cut).');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    const e = engine('validity');
    // 1. Yearly 6, Start of Policy, Effective Months, Maximum / Day — 2. Ledger to next year (each engine employee set)
    const o = await eType(page, e, 'LP-142', { accrual: 'Yearly', day: '1', month: 'January', leaves: 6, prorate: 'Start of Policy', prorateBy: 'No. of Effective Months', round: ['Maximum', 'Day'] });
    const emps = [[e.employee, e.joinDate]];
    if (process.env.E2E_LP_ENGINE_EMPLOYEE2 && process.env.E2E_LP_ENGINE_JOIN_DATE2) emps.push([process.env.E2E_LP_ENGINE_EMPLOYEE2, new Date(`${process.env.E2E_LP_ENGINE_JOIN_DATE2}T00:00:00`)]);
    const out = [];
    for (const [emp, doj] of emps) {
      const cr = creditRows(await eLedger(page, o.name, emp, D(doj.getFullYear() + 1, 12, 31)));
      const want = Math.ceil((6 * (12 - doj.getMonth())) / 12);           // months from the joining month (whole) to December, Maximum / Day
      out.push({ emp, first: plus(cr[0]), want, next: plus(cr.find((r) => dateOf(r) === ledgerDate(D(doj.getFullYear() + 1, 1, 1)))) });
    }
    actual(`First / next 1 Jan credits: ${JSON.stringify(out)}.`);
    for (const x of out) { expect(x.first, `${x.emp} first`).toBe(x.want); expect(x.next, `${x.emp} next 1 Jan`).toBe(6); }
  });

  test('E2E-LP-143 Start of Policy, sub-yearly, by months @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-143', 'new leave types');
    expected('Quarterly 2.00; Half Yearly 4.00; Monthly whole 0.5 for August; Weekly / Semi-Monthly / Bi-Weekly stay full by months.');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    const e = engine('validity');
    const pr = { prorate: 'Start of Policy', prorateBy: 'No. of Effective Months', round: ['Nearest', 'Quarter-Day'] };
    // 1. Quarterly 3 (Jan/Apr/Jul/Oct), Half Yearly 6 (Jan/Jul), Monthly 0.5 — 2. Ledgers
    const out = {};
    for (const [id, p, want] of [['LP-143Q', { accrual: 'Quarterly', day: '1', month: 'January', leaves: 3 }, 2], ['LP-143H', { accrual: 'Half Yearly', day: '1', month: 'January', leaves: 6 }, 4], ['LP-143M', { accrual: 'Monthly', day: '1', leaves: 0.5 }, 0.5]]) {
      const o = await eType(page, e, id, { ...p, ...pr });
      out[id] = { first: plus(creditRows(await eLedger(page, o.name, e.employee, D(e.joinDate.getFullYear(), 12, 31)))[0]), want };
    }
    actual(`First credits ${JSON.stringify(out)} (manual employees: 20-Aug Quarterly, 15-Sep Half Yearly, 05-Aug Monthly; one engine employee used for all).`);
    expect(out['LP-143M'].first).toBe(0.5);
    for (const [id, x] of Object.entries(out)) manualFigure(e, x.first === x.want, `${id} first credit ${x.want}`);
  });

  test('E2E-LP-144 Proration by days @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-144', 'new leave types');
    expected('Yearly: 15 Jan → 11.5; 22 Apr → 8.25. Quarterly 20 Aug → 3 × 42/92 = 1.37 (rounded per setting); Monthly 15 Oct → 17/31 = 0.55. Record whether the joining day is counted (OI-248).');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    const e = engine('validity', 'confirm');
    const days = { prorate: 'Start of Policy', prorateBy: 'No. of Effective Days' };
    // 1. Yearly 12 from Confirmation Date, Effective Days, Nearest / Quarter-Day — 2. Quarterly 3 and Monthly 1 by days — 3. Ledgers
    const Y = await eType(page, e, 'LP-144Y', { from: 'Confirmation Date', accrual: 'Yearly', day: '1', month: 'January', leaves: 12, ...days, round: ['Nearest', 'Quarter-Day'] });
    const Q = await eType(page, e, 'LP-144Q', { accrual: 'Quarterly', day: '1', month: 'January', leaves: 3, ...days, round: false });
    const M = await eType(page, e, 'LP-144M', { accrual: 'Monthly', day: '1', leaves: 1, ...days, round: false });
    const end = D(e.confirmDate.getFullYear(), 12, 31);
    const fy = plus(creditRows(await eLedger(page, Y.name, e.employee, end))[0]);
    const fq = plus(creditRows(await eLedger(page, Q.name, e.employee, end))[0]);
    const fm = plus(creditRows(await eLedger(page, M.name, e.employee, end))[0]);
    // the same rule computed for the engine dates (joining day counted)
    const yearDays = (d) => ((d.getFullYear() % 4 === 0) ? 366 : 365);
    const yWant = Math.round(12 * ((new Date(e.confirmDate.getFullYear(), 11, 31) - e.confirmDate) / 86_400_000 + 1) / yearDays(e.confirmDate) * 4) / 4;
    const monthEnd = new Date(e.joinDate.getFullYear(), e.joinDate.getMonth() + 1, 0);
    const mWant = Math.round(((monthEnd.getDate() - e.joinDate.getDate() + 1) / monthEnd.getDate()) * 100) / 100;
    actual(`Yearly (confirmation ${ledgerDate(e.confirmDate)}) ${fy} (rule ${yWant}); Quarterly ${fq}; Monthly ${fm} (rule with joining day counted ${mWant}) (OI-248: joining day counted?).`);
    expect(fy).toBe(yWant);
    expect(Math.abs(fm - mWant)).toBeLessThanOrEqual(0.04);
  });

  test('E2E-LP-145 Very small prorated credit @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-145', 'new leave type');
    expected('Credit rounds to 0: ledger shows a 0.00 line and the type stays visible.');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    const e = engine('validity', 'employee2', 'join2');
    test.skip(!/-12-(2\d|3[01])$/.test(e.join2), 'Test data: E2E_LP_ENGINE_JOIN_DATE2 must be a late-December joiner for this case.');
    // 1. Yearly 0.1, Effective Days, Minimum / Quarter-Day — 2. Ledger; Leave Balance
    const o = await eType(page, e, 'LP-145', { accrual: 'Yearly', day: '1', month: 'January', leaves: 0.1, prorate: 'Start of Policy', prorateBy: 'No. of Effective Days', round: ['Minimum', 'Quarter-Day'] }, { applicable: { branches: [process.env.E2E_LP_ENGINE_BRANCH2 || e.branch] } });
    const lg = await eLedger(page, o.name, e.employee2, D(e.join2Date.getFullYear(), 12, 31));
    const zero = lg.rows.filter((r) => /Accrual/i.test(r) && /\+?\s?0\.00?\b/.test(r));
    await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
    await page.getByRole('button', { name: 'Switch to Admin View' }).click().catch(() => {});
    await pause(page, 3000);
    const visible = (await tableRows(page)).some((r) => r.includes(o.name));
    actual(`Zero accrual rows ${zero.join(' / ') || 'none'}; type visible on Leave Balance ${visible}.`);
    expect(zero.length).toBeGreaterThan(0);
    expect(visible).toBeTruthy();
  });

  test('E2E-LP-146 One Time is never prorated @e2e @org-leave-policy @negative', async ({ page }) => {
    needsYes('E2E-LP-146', 'new leave type');
    expected('+5 full. Earlier build prorated (2.0) (OI-251): record.');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    const e = engine('validity');
    // 1. One Time 5, Prorate Start of Policy, Reset Yearly — 2. Ledger
    const o = await eType(page, e, 'LP-146', { accrual: 'One Time', day: '1', month: 'January', leaves: 5, prorate: 'Start of Policy', prorateBy: 'No. of Effective Months' });
    const first = creditRows(await eLedger(page, o.name, e.employee, D(e.joinDate.getFullYear() + 1, 12, 31)))[0] || '';
    actual(`One Time credit "${first}" (OI-251).`);
    stillPresent(plus(first) < 5, 'OI-251 (One Time prorated)');
    expect(plus(first)).toBe(5);
  });

  test('E2E-LP-147 One Time accrual and its credit date @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-147', 'new leave types');
    expected('Type 1: +10 once on the joining date; nothing next year; lapses at the 1 Jan reset. Type 2: credit date pending (a) effective date or (b) 1 Mar (OI-252): record.');
    us3Only('Advanced Leave Builder and Leave Ledger (E04).');
    const e = engine('validity');
    const y = e.joinDate.getFullYear();
    // 1. One Time 10, Joining Date / Joining Month, reset Yearly 1 Jan — 2. One Time 6, Day 1, March — 3. Ledgers to next year
    const A = await eType(page, e, 'LP-147A', { accrual: 'One Time', day: 'Joining Date', month: 'Joining Month', leaves: 10, resetDay: '1', resetMonth: 'January' });
    const B = await eType(page, e, 'LP-147B', { accrual: 'One Time', day: '1', month: 'March', leaves: 6 });
    const la = await eLedger(page, A.name, e.employee, D(y + 1, 12, 31));
    const lb = await eLedger(page, B.name, e.employee, D(y + 1, 12, 31));
    const ca = creditRows(la);
    const lapse = la.rows.find((r) => dateOf(r) === ledgerDate(D(y + 1, 1, 1)) && /Laps/i.test(r)) || '';
    actual(`Type 1 credits ${ca.join(' / ')}; 1 Jan lapse "${lapse}"; Type 2 credits ${creditRows(lb).join(' / ') || 'none'} (OI-252: record).`);
    expect(ca.length).toBe(1);
    expect(dateOf(ca[0])).toBe(ledgerDate(later(e.joinDate, e.validityDate)));
    expect(plus(ca[0])).toBe(10);
    expect(lapse).toMatch(/10(\.0)?/);
  });

  // ---- end of cases ----
});
