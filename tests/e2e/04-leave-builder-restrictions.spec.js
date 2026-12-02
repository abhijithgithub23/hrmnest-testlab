// ------------------------------------------------------------------
// E2E — 04. Organization › Leave Policy — Advanced Leave Builder: Applicable to, Exceptions, Restrictions, Edit mode (E2E-LP-100…128)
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
  const v = process.env[envName] || process.env[{ E2E_LP_EMPLOYEE_DOB: 'E2E_LP_NEERAJA_DOB', E2E_LP_EMPLOYEE_DOJ_ANNIVERSARY: 'E2E_LP_NEERAJA_DOJ_ANNIVERSARY' }[envName]] || (stateKey ? readState(S)[stateKey] : '') || '';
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

test.describe('E2E › Organization › Leave Policy › Advanced Leave Builder: Applicable to, Exceptions, Restrictions, Edit mode', () => {
  test.slow();

  const { dayLabel } = require('../../utils/datePicker');

  /** Ticks a Restrictions check box and types its number (when given). */
  async function restrict(f, label, value) {
    await tick(f, label);
    if (value !== undefined) await f.locator('label').filter({ hasText: label }).first().locator('xpath=following::input[not(@type="checkbox") and not(@type="radio")][1]').fill(String(value));
  }

  /** Chooses a radio inside the block titled `group`. */
  async function radio(f, group, choice) {
    const block = f.getByText(group).first().locator('xpath=ancestor::div[2]');
    await block.getByRole('radio', { name: choice }).or(block.getByText(choice)).first().click();
  }

  /** Creates a QA Advanced type whose Restrictions are set by `fn`; waits a minute for it to reach employees. */
  async function typeWith(page, id, fn, extra = {}) {
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await openLP(page);
    const o = await createAdvanced(page, { name: qaName(id), code: qaCode(id), periods: [{ accrual: 'Yearly', day: '1', month: 'January', leaves: 0, maxBalance: 20 }], restrictions: fn, ...extra });
    expect(o.msg, `${id} created`).toMatch(/Success/i);
    await page.waitForTimeout(60_000);
    return o;
  }

  /** Is the day selectable in the Apply Leave start-date calendar for `type`? */
  async function selectable(page, type, date) {
    const apply = new ApplyLeavePage(page);
    await apply.open();
    await apply.chooseType(type);
    await apply.startDate.click();
    const cal = dialog(page);
    const selects = cal.locator('select');
    if (await selects.count() >= 2) { await selects.nth(0).selectOption(String(date.getMonth())); await selects.nth(1).selectOption(String(date.getFullYear())); }
    const btn = cal.locator(`button[aria-label*="${dayLabel(date)}"]`).first();
    const ok = (await btn.count()) > 0 && !(await btn.isDisabled()) && (await btn.getAttribute('aria-disabled')) !== 'true';
    await page.keyboard.press('Escape');
    return ok;
  }

  const ok = (m) => /submitted|Success/i.test(m);

  // ======================= ORG-P-09-T3-W4 Applicable to =======================

  test('E2E-LP-100 Applicable to step layout and Exceptions tooltip @e2e @org-leave-policy', async ({ page }) => {
    expected('Sub-tabs Applicable to and Exceptions ⓘ; tooltip "The same field cannot be selected in both \'Applicable to\' and \'Exceptions\'."; Next with a required field empty is blocked and the field flagged (message to be completed, OI-201).');
    us3Only('Advanced Leave Builder (E04).');
    await openLP(page);
    const f = await openAdvanced(page);
    await step(f, 'Entitlement');
    await addPeriod(f, { accrual: 'Monthly', day: '1', leaves: 1 });
    await step(f, 'Applicable to');
    // 1. Sub-tabs — 2. ⓘ on Exceptions
    const t = await textOf(f);
    await f.getByText(/^\s*Exceptions\s*$/i).first().locator('xpath=following::*[name()="svg"][1]').hover().catch(() => {});
    await page.waitForTimeout(700);
    const tip = squash(await page.locator('[role=tooltip], [data-radix-popper-content-wrapper]').first().innerText().catch(() => ''));
    // 3. Next with Gender empty (Marital Status and Branch filled)
    await pick(f, /Marital Status/i, MARITAL).catch(() => {});
    await pick(f, /^Branch/i, [BRANCH()]).catch(() => {});
    await next(f);
    const stayed = !/Exceed Leave Balance/i.test(await textOf(f));
    const red = await redFields(f);
    await f.getByRole('button', { name: /close|✕/i }).first().click();
    actual(`Step "${t.slice(0, 120)}"; tooltip "${tip}"; Next with Gender empty: stayed ${stayed}, red ${red} (message OI-201).`);
    expect(t).toMatch(/Applicable to/); expect(t).toMatch(/Exceptions/);
    expect(tip).toBe('The same field cannot be selected in both \'Applicable to\' and \'Exceptions\'.');
    expect(stayed).toBeTruthy();
    expect(red).toBeGreaterThan(0);
  });

  test('E2E-LP-101 Missing employee date → type does not apply @e2e @org-leave-policy @negative', async ({ page }) => {
    needsYes('E2E-LP-101', 'new leave type');
    expected('Intended: not offered, nothing credited until DOB is filled; no fallback. Currently the joining month is used (OI-256): record.');
    us3Only('Advanced Leave Builder (E04).');
    const emp = testData('E2E_LP_NO_DOB_EMPLOYEE', null, 'QA employee with empty Date of Birth (ledger Employee name)');
    await openLP(page);
    // 1. Yearly 5, Day Birth Date, Month Birth Month
    const o = await createAdvanced(page, { name: qaName('LP-101'), code: qaCode('LP-101'), applicable: { branches: [process.env.E2E_LP_NO_DOB_BRANCH || BRANCH()] }, periods: [{ accrual: 'Yearly', day: 'Birth Date', month: 'Birth Month', leaves: 5 }] });
    expect(o.msg).toMatch(/Success/i);
    // 2. Ledger for that employee
    const lg = await ledger(page, { type: o.name, employee: emp, end: D(YEAR + 1, 12, 31) });
    const cr = credits(lg);
    actual(`Credits for the no-DOB employee: [${cr.join(', ')}]; rows ${lg.rows.slice(0, 4).join(' / ')} (OI-256).`);
    stillPresent(cr.length > 0, 'OI-256 (joining month used when DOB is missing)');
    expect(cr.length).toBe(0);
  });

  test('E2E-LP-102 Employee moves between leave types on a criterion change @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-102', 'employee record change + 2 new leave types');
    expected('A stops on the change date and its 9 unused lapse; B treats 1 Aug as effective date → 5 (by months). Not observed (OI-263).');
    us3Only('Advanced Leave Builder (E04).');
    const emp = testData('E2E_LP_MOVE_EMPLOYEE', null, 'QA Auto employee in branch X with 3 days taken');
    const x = testData('E2E_LP_BRANCH_X', null, 'branch X (employee\'s current branch)');
    const y = testData('E2E_LP_BRANCH_Y', null, 'branch Y');
    await openLP(page);
    const A = await createAdvanced(page, { name: qaName('LP-102A'), code: qaCode('LP-102A'), applicable: { branches: [x] }, periods: [{ accrual: 'Yearly', day: '1', month: 'January', leaves: 12, prorate: 'Start of Policy', prorateBy: 'No. of Effective Months' }] });
    const B = await createAdvanced(page, { name: qaName('LP-102B'), code: qaCode('LP-102B'), applicable: { branches: [y] }, periods: [{ accrual: 'Yearly', day: '1', month: 'January', leaves: 12, prorate: 'Start of Policy', prorateBy: 'No. of Effective Months' }] });
    // 1. Change the employee's Branch to Y effective 1 Aug (Employee profile)
    await openMenu(page, 'Employee', 'Employee', '/app/employee');
    await page.getByPlaceholder(/Search/i).first().fill(emp); await page.keyboard.press('Enter'); await pause(page, 3000);
    await page.locator('tbody tr').filter({ hasText: emp }).first().click();
    await pause(page, 3000);
    await page.getByRole('button', { name: /Edit/i }).first().click().catch(() => {});
    await pick(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^Branch/i, y).catch(() => {});
    await pickIn(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /Effective/i, D(YEAR, 8, 1)).catch(() => {});
    const saved = await clickRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Save|Update)$/i, 30_000);
    logCleanup(`Employee "${emp}" branch changed ${x} → ${y} (E2E-LP-102) — restore if needed.`);
    // 2. Ledger / Leave Balance for A and B
    await openLP(page);
    const la = await ledger(page, { type: A.name, employee: emp, end: D(YEAR, 12, 31) });
    await openLP(page);
    const lb = await ledger(page, { type: B.name, employee: emp, end: D(YEAR, 12, 31) });
    actual(`Branch change "${saved}"; A rows ${la.rows.slice(-4).join(' / ')}; B credits [${credits(lb).join(', ')}] (OI-263).`);
    expect(la.rows.some((r) => r.includes(ledgerDate(D(YEAR, 8, 1))) && /Laps/i.test(r))).toBeTruthy();
    expect(credits(lb)[0]).toBe(5);
  });

  test('E2E-LP-103 Applicable to fields and options @e2e @org-leave-policy', async ({ page }) => {
    expected('Gender* (Male, Female, Other, All), Marital Status* (8 values, no All), Branch* (branches; a duplicate branch name is a data issue: record), Job Type, Designation, Department, Role (e.g. Asset Manager, Candidate, Owner, Employee, Admin, Recruiter, HR, Project Lead, Reporting Manager); chips push the form down.');
    us3Only('Advanced Leave Builder (E04).');
    await openLP(page);
    // 2. Source pages
    const src = {};
    for (const [l, item] of [['Branch', 'Branch'], ['Job Type', 'Job Type'], ['Designation', 'Designation'], ['Department', 'Department'], ['Role', 'Roles and Permissions']]) {
      await openMenu(page, 'Organization', item).catch(() => {});
      src[l] = await page.locator('tbody tr td:first-child').allInnerTexts().then((a) => a.map(squash).filter(Boolean)).catch(() => []);
    }
    await openMenu(page, 'Organization', 'Leave Policy', '/app/organization/leavepolicy');
    const f = await openAdvanced(page);
    await step(f, 'Applicable to');
    // 1. Every select
    const opts = {};
    for (const l of ['Gender', 'Marital Status', 'Branch', 'Job Type', 'Designation', 'Department', 'Role']) opts[l] = await optionsOf(f, new RegExp(`^${l}`, 'i')).catch(() => []);
    const labels = (await f.locator('label').allInnerTexts()).map(squash).join('|');
    const y0 = (await f.locator('label').filter({ hasText: /^Branch/i }).first().boundingBox())?.y;
    await pick(f, /Marital Status/i, MARITAL);
    const y1 = (await f.locator('label').filter({ hasText: /^Branch/i }).first().boundingBox())?.y;
    await f.getByRole('button', { name: /close|✕/i }).first().click();
    const dupBranches = opts.Branch.filter((b, i) => opts.Branch.indexOf(b) !== i);
    actual(`Options ${JSON.stringify(opts)}; sources ${JSON.stringify(src)}; duplicate branch names [${dupBranches.join(', ')}] (data issue: record); Branch label y ${y0} → ${y1}.`);
    for (const l of ['Gender', 'Marital Status', 'Branch']) expect(labels).toMatch(new RegExp(`${l}\\s*\\*`, 'i'));
    expect(opts.Gender).toEqual(['Male', 'Female', 'Other', 'All']);
    expect(opts['Marital Status']).toEqual(MARITAL);
    for (const l of ['Branch', 'Job Type', 'Designation', 'Department', 'Role']) if (src[l].length) expect([...new Set(opts[l])].sort(), l).toEqual([...new Set(src[l])].sort());
    expect(y1).toBeGreaterThan(y0);
  });

  test('E2E-LP-104 Eligibility logic on an Advanced type @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-104', '2 new leave types');
    expected('A received (within a field any value matches); B not received (every filled field must match).');
    us3Only('Advanced Leave Builder (E04).');
    const job = employeeFact('JOB_TYPE'); const dept = employeeFact('DEPARTMENT');
    test.skip(!BRANCH() || !job || !dept, 'Test data: <ENV>_EMPLOYEE_BRANCH, _JOB_TYPE and _DEPARTMENT (the Run-as employee) needed in .env.');
    await openLP(page);
    const f0 = await openAdvanced(page); await step(f0, 'Applicable to');
    const jobs = await optionsOf(f0, /^Job Type/i); const depts = await optionsOf(f0, /^Department/i);
    await f0.getByRole('button', { name: /close|✕/i }).first().click();
    const otherJob = jobs.find((j) => j !== job); const otherDept = depts.find((d) => d !== dept);
    test.skip(!otherJob || !otherDept, 'Test data: needs a second Job Type and Department.');
    // 1. A: Branch theirs, Job Type theirs + another — 2. B: Branch theirs, Department not theirs
    const A = await createAdvanced(page, { name: qaName('LP-104A'), code: qaCode('LP-104A'), applicable: { 'Job Type': [job, otherJob] } });
    const B = await createAdvanced(page, { name: qaName('LP-104B'), code: qaCode('LP-104B'), applicable: { Department: [otherDept] } });
    await page.waitForTimeout(60_000);
    // 3. The Run-as employee's Leave Balance
    await signIn(page, 'employee');
    const a = await balanceOf(page, A.name); const b = await balanceOf(page, B.name);
    actual(`Created ${A.msg} / ${B.msg}; Run-as employee A "${a || '—'}", B "${b || '—'}".`);
    expect(a).not.toBe('');
    expect(b).toBe('');
  });

  // ======================= ORG-P-09-T3-W4-T2 Exceptions =======================

  test('E2E-LP-105 Exceptions fields disabled when used in Applicable to @e2e @org-leave-policy @negative', async ({ page }) => {
    expected('Step 1: Exceptions Branch* required and enabled. Step 2: Exceptions Branch without asterisk and disabled; Job Type disabled; no Gender / Marital Status in Exceptions; no message. Step 3: Exceptions does not make Branch required; Next proceeds.');
    us3Only('Advanced Leave Builder (E04).');
    await openLP(page);
    const f = await openAdvanced(page);
    await step(f, 'Entitlement');
    await addPeriod(f, { accrual: 'Monthly', day: '1', leaves: 1 });
    await step(f, 'Applicable to');
    const ex = async () => { await f.getByText(/^\s*Exceptions\s*$/i).first().click(); await page.waitForTimeout(600); };
    const back = async () => { await f.getByText(/^\s*Applicable to\s*$/i).last().click(); await page.waitForTimeout(600); };
    // 1. Applicable to › Branch empty; Exceptions
    await ex();
    const l1 = (await f.locator('label').allInnerTexts()).map(squash).join('|');
    const br1 = await ctl(f, /^Branch/i).isDisabled().catch(() => null);
    // 2. Fill Applicable to › Branch and Job Type; Exceptions
    await back();
    await pick(f, /^Gender/i, 'All'); await pick(f, /Marital Status/i, MARITAL); await pick(f, /^Branch/i, [BRANCH()]);
    const jobs = await optionsOf(f, /^Job Type/i); await pick(f, /^Job Type/i, jobs[0]);
    const mark = await startToasts(page);
    await ex();
    const l2 = (await f.locator('label').allInnerTexts()).map(squash).join('|');
    const br2 = await ctl(f, /^Branch/i).isDisabled().catch(() => null);
    const jt2 = await ctl(f, /^Job Type/i).isDisabled().catch(() => null);
    const msg = await toastTexts(page, mark, 2000);
    // 3. Exceptions › Department only; Next
    await back();
    await pick(f, /^Branch/i, [BRANCH()]);                    // untick Branch in Applicable to
    await ex();
    const depts = await optionsOf(f, /^Department/i); await pick(f, /^Department/i, depts[0]);
    await next(f);
    const proceeded = /Exceed Leave Balance/i.test(await textOf(f));
    await f.getByRole('button', { name: /close|✕/i }).first().click();
    actual(`Step 1 labels ${l1}, Branch disabled ${br1}; step 2 labels ${l2}, Branch disabled ${br2}, Job Type disabled ${jt2}, message "${msg || 'none'}"; step 3 Next proceeded ${proceeded}.`);
    expect(l1).toMatch(/Branch\s*\*/); expect(br1).toBe(false);
    expect(l2).not.toMatch(/Branch\s*\*/); expect(br2).toBe(true); expect(jt2).toBe(true);
    expect(l2).not.toMatch(/Gender|Marital Status/);
    expect(msg).toBe('');
    expect(proceeded).toBeTruthy();
  });

  test('E2E-LP-106 Exceptions exclude included employees @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-106', 'new leave type');
    expected('Run-as employee excluded; colleague receives the type.');
    us3Only('Advanced Leave Builder (E04).');
    const dept = employeeFact('DEPARTMENT');
    const colleague = testData('E2E_LP_COLLEAGUE', null, 'a colleague in the Run-as employee\'s branch, other department (name as in Leave Balance admin view)');
    test.skip(!BRANCH() || !dept, 'Test data: <ENV>_EMPLOYEE_BRANCH and _DEPARTMENT needed in .env.');
    await openLP(page);
    // 1. Applicable to Branch = theirs; Exceptions Department = theirs
    const o = await createAdvanced(page, { name: qaName('LP-106'), code: qaCode('LP-106'), applicable: { exceptions: { Department: [dept] } } });
    expect(o.msg).toMatch(/Success/i);
    await page.waitForTimeout(60_000);
    // 2. Leave Balance of the Run-as employee and the colleague
    await signIn(page, 'employee');
    const mine = await balanceOf(page, o.name);
    await signIn(page, 'admin');
    await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
    await page.getByRole('button', { name: 'Switch to Admin View' }).click().catch(() => {});
    await pause(page, 3000);
    const theirs = (await tableRows(page)).filter((r) => r.includes(colleague) && r.includes(o.name));
    actual(`Run-as employee "${mine || '—'}"; colleague rows ${theirs.length}.`);
    expect(mine).toBe('');
    expect(theirs.length).toBeGreaterThan(0);
  });

  // ======================= ORG-P-09-T3-W5 Restrictions =======================

  test('E2E-LP-107 Restrictions layout, defaults and options @e2e @org-leave-policy', async ({ page }) => {
    expected('Weekends / Holidays Between Leave Period: "Count as leave : Count after __ Days" (blank, default) / "Don\'t Count as leave"; Exceed Leave Balance Allow (default) / Don\'t Allow; Duration Allowed (Half Day only); Past Days ("Past [1] Days") / Future Days ("Next [1] Days", "To be applied [N] Days in Advance"); Enable File Upload; Allow PR…; Max / Min per application, Max consecutive, Min gap, Max applications per period (number active when ticked; period labels OI-274); Date Type: Restricted Holiday, Date of Joining, Date of Birth, Date of Exit; Leave Type: other types; Submit.');
    us3Only('Advanced Leave Builder (E04).');
    await openLP(page);
    const f = await openAdvanced(page);
    await step(f, 'Restrictions');
    // 1. All controls
    const t = await textOf(f);
    const checkedRadios = await f.getByRole('radio').evaluateAll((r) => r.filter((x) => x.getAttribute('aria-checked') === 'true' || x.checked).map((x) => x.closest('label, div')?.innerText.trim()));
    // 2. Tick each check box: number becomes active
    const boxes = f.getByRole('checkbox');
    const n = await boxes.count();
    let activated = 0;
    for (let i = 0; i < n; i++) { await boxes.nth(i).click().catch(() => {}); }
    activated = await f.locator('input[type=number]:not([disabled]), input[inputmode=numeric]:not([disabled])').count();
    // 3. Date Type and Leave Type
    const dateTypes = await optionsOf(f, /Date Type/i).catch(() => []);
    const leaveTypes = await optionsOf(f, /^Leave Type/i).catch(() => []);
    const submit = await f.getByRole('button', { name: /^Submit$/i }).count();
    await f.getByRole('button', { name: /close|✕/i }).first().click();
    actual(`Text "${t.slice(0, 400)}"; checked radios [${checkedRadios.join(' | ')}]; ${n} check boxes, active number fields after ticking ${activated}; Date Type [${dateTypes.join(', ')}]; Leave Type ${leaveTypes.length} options; Submit ${submit}. Period labels: record (OI-274).`);
    for (const s of ['Count as leave', 'Count after', 'Don\'t Count as leave', 'Exceed Leave Balance', 'Allow', 'Don\'t Allow', 'Half Day', 'Past', 'Next', 'Days in Advance', 'Enable File Upload']) expect(t, s).toContain(s);
    expect(checkedRadios.join(' ')).toMatch(/Allow/);
    expect(dateTypes).toEqual(['Restricted Holiday', 'Date of Joining', 'Date of Birth', 'Date of Exit']);
    expect(leaveTypes.length).toBeGreaterThan(0);
    expect(activated).toBeGreaterThanOrEqual(5);
    expect(submit).toBeGreaterThan(0);
  });

  test('E2E-LP-108 Past Days window @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-108', 'new leave type (applications on the Run-as employee are QA writes)');
    expected('Ticked: today − 2 selectable and accepted ("Success" / "Leave submitted"); today − 3 not selectable. Unticked: no past limit.');
    us3Only('Advanced Leave Builder (E04).');
    const A = await typeWith(page, 'LP-108', async (f) => restrict(f, /Past/i, 2));
    const B = await typeWith(page, 'LP-108U', async () => {});
    // 1–3. As the Run-as employee
    await signIn(page, 'employee');
    const d2 = addDays(today(), -2); const d3 = addDays(today(), -3);
    const s3 = await selectable(page, A.name, d3);
    const m2 = await applyLeave(page, A.name, d2);
    // 4. Unticked: no past limit
    const u = await selectable(page, B.name, addDays(today(), -30));
    actual(`Past 2: today−3 selectable ${s3}; today−2 → "${m2}"; unticked type: today−30 selectable ${u}.`);
    expect(ok(m2)).toBeTruthy();
    expect(s3).toBeFalsy();
    expect(u).toBeTruthy();
  });

  test('E2E-LP-109 Future Days horizon and advance notice @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-109', 'new leave type');
    expected('Day 10 selectable, day 11 not; today + 1 refused on submission (advance notice); today + 5 accepted; administrator not blocked by advance notice.');
    us3Only('Advanced Leave Builder (E04).');
    const o = await typeWith(page, 'LP-109', async (f) => { await restrict(f, /Future/i, 10); await f.getByText(/Days in Advance/i).first().locator('xpath=preceding::input[1]').fill('3').catch(() => {}); });
    await signIn(page, 'employee');
    // 1. Picker beyond today + 10
    const s10 = await selectable(page, o.name, addDays(today(), 10));
    const s11 = await selectable(page, o.name, addDays(today(), 11));
    // 2. today + 1 — 3. today + 5
    const m1 = await applyLeave(page, o.name, addDays(today(), 1));
    const m5 = await applyLeave(page, o.name, addDays(today(), 5));
    // 4. Admin for the employee, today + 1
    await signIn(page, 'admin');
    const ma = await applyLeave(page, o.name, addDays(today(), 2), addDays(today(), 2), { forEmployee: EMP_NAME() });
    actual(`Day 10 selectable ${s10}, day 11 ${s11}; +1 "${m1}"; +5 "${m5}"; Admin +2 "${ma}".`);
    expect(s10).toBeTruthy(); expect(s11).toBeFalsy();
    expect(ok(m1)).toBeFalsy();
    expect(ok(m5)).toBeTruthy();
    expect(ok(ma)).toBeTruthy();
  });

  test('E2E-LP-110 Advance notice larger than the horizon @e2e @org-leave-policy @negative', async ({ page }) => {
    needsYes('E2E-LP-110', 'new leave type');
    expected('Intended: save refused (contradictory values). Currently saves with success and every future request is blocked (OI-271): record.');
    us3Only('Advanced Leave Builder (E04).');
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await openLP(page);
    // 1. Next 2 Days, advance 5 — 2. Submit
    const o = await createAdvanced(page, { name: qaName('LP-110'), code: qaCode('LP-110'), restrictions: async (f) => { await restrict(f, /Future/i, 2); await f.getByText(/Days in Advance/i).first().locator('xpath=preceding::input[1]').fill('5').catch(() => {}); } });
    // 3. As the Run-as employee: any future date
    let m = 'type not created';
    if (/Success/i.test(o.msg)) { await page.waitForTimeout(60_000); await signIn(page, 'employee'); m = await applyLeave(page, o.name, addDays(today(), 2)); }
    actual(`Save → "${o.msg}"; future request → "${m}" (OI-271).`);
    stillPresent(/Success/i.test(o.msg), 'OI-271 (contradictory restriction values saved)');
    expect(o.msg).not.toMatch(/Success/i);
  });

  test('E2E-LP-111 Weekends counted only when leave is longer than N @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-111', 'new leave types');
    expected('4-day leave charges 4 (weekend counted, > 3); 3-day leave charges 1 (not counted). Don\'t Count → weekends never charged. N blank: record (observed not counted, OI-267).');
    us3Only('Advanced Leave Builder (E04).');
    const fri = (n) => { let d = addDays(today(), n); while (d.getDay() !== 5) d = addDays(d, 1); return d; };
    const charged = async (type, start, end) => { const before = await balanceOf(page, type); const m = await applyLeave(page, type, start, end); const after = await balanceOf(page, type); return { m, before, after }; };
    const A = await typeWith(page, 'LP-111', async (f) => { await radio(f, /Weekends/i, /Count as leave/i); await f.getByText(/Count after/i).first().locator('xpath=following::input[1]').fill('3'); });
    const B = await typeWith(page, 'LP-111D', async (f) => radio(f, /Weekends/i, /Don.t Count/i));
    const C = await typeWith(page, 'LP-111N', async (f) => radio(f, /Weekends/i, /Count as leave/i));
    await signIn(page, 'employee');
    // 2. Fri–Mon (4 days) — 3. Fri–Sun (3 days) on the next weeks
    const f1 = fri(14); const f2 = fri(28); const f3 = fri(42); const f4 = fri(56);
    const a4 = await charged(A.name, f1, addDays(f1, 3));
    const a3 = await charged(A.name, f2, addDays(f2, 2));
    // 4. Don't Count / N blank
    const b4 = await charged(B.name, f3, addDays(f3, 3));
    const c4 = await charged(C.name, f4, addDays(f4, 3));
    const used = (x) => { const n = (s) => Number((s.match(/-?\d+(?:\.\d+)?/g) || []).slice(-1)[0]); return n(x.before) - n(x.after); };
    actual(`Count after 3: Fri–Mon charged ${used(a4)} ("${a4.m}"), Fri–Sun charged ${used(a3)}; Don't Count Fri–Mon ${used(b4)}; N blank Fri–Mon ${used(c4)} (OI-267: record).`);
    expect(used(a4)).toBe(4);
    expect(used(a3)).toBe(1);
    expect(used(b4)).toBe(2);
  });

  test('E2E-LP-112 Holidays counting and a day that is weekend and holiday @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-112', 'new leave type');
    expected('Weekday holiday charged (leave > 1). Saturday that is also a holiday counts because one setting says Count (intended); currently not counted (OI-268): record.');
    us3Only('Advanced Leave Builder (E04).');
    const wh = new Date(`${testData('E2E_LP_WEEKDAY_HOLIDAY', null, 'a future weekday holiday (YYYY-MM-DD) on the Run-as employee\'s branch')}T00:00:00`);
    const sh = new Date(`${testData('E2E_LP_SATURDAY_HOLIDAY', null, 'a future Saturday holiday (YYYY-MM-DD) on the Run-as employee\'s branch')}T00:00:00`);
    const o = await typeWith(page, 'LP-112', async (f) => {
      await radio(f, /Holidays/i, /Count as leave/i); await f.getByText(/Count after/i).nth(1).locator('xpath=following::input[1]').fill('1').catch(() => {});
      await radio(f, /Weekends/i, /Don.t Count/i);
    });
    await signIn(page, 'employee');
    const num = (s) => Number((s.match(/-?\d+(?:\.\d+)?/g) || []).slice(-1)[0]);
    // 2. 3-day leave over the weekday holiday
    const b0 = num(await balanceOf(page, o.name));
    const m1 = await applyLeave(page, o.name, addDays(wh, -1), addDays(wh, 1));
    const b1 = num(await balanceOf(page, o.name));
    // 3. Over the Saturday holiday (Fri–Mon)
    const m2 = await applyLeave(page, o.name, addDays(sh, -1), addDays(sh, 2));
    const b2 = num(await balanceOf(page, o.name));
    actual(`Weekday holiday 3-day leave "${m1}" charged ${b0 - b1}; Saturday-holiday Fri–Mon "${m2}" charged ${b1 - b2} (OI-268).`);
    expect(b0 - b1).toBe(3);
    stillPresent(b1 - b2 === 2, 'OI-268 (Saturday that is a holiday not counted)');
    expect(b1 - b2).toBe(3);
  });

  test('E2E-LP-113 Exceed Leave Balance: Don\'t Allow and Allow @e2e @org-leave-policy @negative', async ({ page }) => {
    needsYes('E2E-LP-113', 'new leave type + Shift Calendar leave');
    expected('Don\'t Allow: refused "Insufficient leave balance. Available: 2 day(s)." in all three paths (currently not enforced, OI-269). Allow: accepted silently, balance −1, no warning.');
    us3Only('Advanced Leave Builder (E04).');
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    const twoDays = (id, rule) => ({ name: qaName(id), code: qaCode(id), periods: [{ accrual: 'Yearly', day: '1', month: 'January', leaves: 0, maxBalance: 2 }], restrictions: async (f) => radio(f, /Exceed Leave Balance/i, rule) });
    await openLP(page);
    const A = await createAdvanced(page, twoDays('LP-113', /Don.t Allow/i));
    const B = await createAdvanced(page, twoDays('LP-113A', /^Allow$/i));
    await page.waitForTimeout(60_000);
    const start = weekday(addDays(today(), 35));
    // 1. The Run-as employee applies 3 days
    await signIn(page, 'employee');
    const m1 = await applyLeave(page, A.name, start, addDays(start, 2));
    // 2. Admin applies 3 days for self
    await signIn(page, 'admin');
    const m2 = await applyLeave(page, A.name, start, addDays(start, 2));
    // 3. Shift Calendar › Edit Shift › Apply Leave 3 days (the Run-as employee)
    await openMenu(page, 'Shifts', 'Shift Calendar').catch(() => {});
    const row = page.locator('tr, [role=row]').filter({ hasText: FIRST() }).first();
    await row.locator('td, [role=gridcell]').nth(1).click().catch(() => {});
    await page.getByRole('button', { name: /Edit Shift/i }).first().click().catch(() => {});
    await page.getByRole('button', { name: /Apply Leave/i }).first().click().catch(() => {});
    const d = dialog(page);
    await pickSearch(d, /Leave Type/i, A.name).catch(() => {});
    const m3 = await clickRead(d, /^(Apply|Submit|Save)$/i, 20_000).catch(() => 'path not reached');
    // 4. Allow: 3 days
    await signIn(page, 'employee');
    const m4 = await applyLeave(page, B.name, addDays(start, 7), addDays(start, 9));
    const bal = await balanceOf(page, B.name);
    actual(`Don't Allow: employee "${m1}", admin self "${m2}", Shift Calendar "${m3}" (OI-269); Allow: "${m4}", balance "${bal}".`);
    const refused = /Insufficient leave balance\. Available: 2 day\(s\)\./i;
    stillPresent([m1, m2, m3].some((m) => ok(m)), 'OI-269 (Don\'t Allow not enforced)');
    expect(m1).toMatch(refused);
    expect(m2).toMatch(refused);
    expect(m3).toMatch(refused);
    expect(ok(m4)).toBeTruthy();
    expect(bal).toMatch(/-1(\.0)?\b/);
  });

  test('E2E-LP-114 Duration Allowed Half Day @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-114', 'new leave type');
    expected('Half Day offered only for LP-114.');
    us3Only('Advanced Leave Builder (E04).');
    const plain = testData('E2E_LP_ADVANCED_TYPE', 'advancedType', 'E2E-LP-057 (Half Day unticked)');
    const o = await typeWith(page, 'LP-114', async (f) => tick(f, /Half Day/i));
    await signIn(page, 'employee');
    const day = weekday(addDays(today(), 21));
    const halves = async (t) => { const a = new ApplyLeavePage(page); await a.open(); await a.chooseType(t); await a.chooseDates(day, day); await pause(page, 1500); return page.getByText(/First Half|Second Half|Half Day/i).count(); };
    // 1. Each type: duration
    const h1 = await halves(o.name); const h2 = await halves(plain);
    actual(`Half-day options: ${o.name} ${h1}; ${plain} ${h2}.`);
    expect(h1).toBeGreaterThan(0);
    expect(h2).toBe(0);
  });

  test('E2E-LP-115 Enable File Upload requires an attachment @e2e @org-leave-policy @negative', async ({ page }) => {
    needsYes('E2E-LP-115', 'new leave type');
    expected('Without file always refused (any length; currently only above a threshold, OI-270); with file accepted.');
    us3Only('Advanced Leave Builder (E04).');
    const o = await typeWith(page, 'LP-115', async (f) => tick(f, /Enable File Upload/i));
    const pdf = testFile('qa-auto-lp115.pdf', TINY_PDF);
    await signIn(page, 'employee');
    const d1 = weekday(addDays(today(), 22)); const d2 = weekday(addDays(today(), 26)); const d3 = weekday(addDays(today(), 40));
    // 1. 1 day without a file — 2. with the file — 3. 4 days without
    const m1 = await applyLeave(page, o.name, d1);
    const m2 = await applyLeave(page, o.name, d2, d2, { file: pdf });
    const m3 = await applyLeave(page, o.name, d3, addDays(d3, 3));
    actual(`1 day no file "${m1}"; with file "${m2}"; 4 days no file "${m3}" (OI-270).`);
    stillPresent(ok(m1) && !ok(m3), 'OI-270 (file required only above a threshold)');
    expect(ok(m1)).toBeFalsy();
    expect(ok(m2)).toBeTruthy();
    expect(ok(m3)).toBeFalsy();
  });

  test('E2E-LP-116 PR rule @e2e @org-leave-policy @negative', async ({ page }) => {
    needsYes('E2E-LP-116', 'new leave types + colleague\'s application');
    expected('Unticked: refused (the employee is a colleague\'s PR on those dates). Ticked: accepted.');
    us3Only('Advanced Leave Builder (E04).');
    const dates = testData('E2E_LP_PR_DATES', null, 'dates D (YYYY-MM-DD..YYYY-MM-DD) on which a colleague named the Run-as employee as PR').split('..').map((x) => new Date(`${x.trim()}T00:00:00`));
    const A = await typeWith(page, 'LP-116', async () => {});
    const B = await typeWith(page, 'LP-116B', async (f) => tick(f, /Allow PR/i));
    await signIn(page, 'employee');
    // 1. Unticked — 2. ticked
    const m1 = await applyLeave(page, A.name, dates[0], dates[1] || dates[0]);
    const m2 = await applyLeave(page, B.name, dates[0], dates[1] || dates[0]);
    actual(`PR box unticked "${m1}"; ticked "${m2}".`);
    expect(ok(m1)).toBeFalsy();
    expect(ok(m2)).toBeTruthy();
  });

  test('E2E-LP-117 Maximum and minimum per application @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-117', 'new leave type');
    expected('6 refused (maximum limit 5); 1 refused (minimum 2); 3 accepted.');
    us3Only('Advanced Leave Builder (E04).');
    const o = await typeWith(page, 'LP-117', async (f) => { await restrict(f, /Max.* per application/i, 5); await restrict(f, /Min.* per application/i, 2); });
    await signIn(page, 'employee');
    const d = weekday(addDays(today(), 30));
    // 1. 6 days — 2. 1 day — 3. 3 days
    const m6 = await applyLeave(page, o.name, d, addDays(d, 7));
    const m1 = await applyLeave(page, o.name, addDays(d, 14));
    const m3 = await applyLeave(page, o.name, weekday(addDays(d, 21)), addDays(weekday(addDays(d, 21)), 2));
    actual(`6 days "${m6}"; 1 day "${m1}"; 3 days "${m3}".`);
    expect(ok(m6)).toBeFalsy(); expect(m6).toMatch(/maximum|5/i);
    expect(ok(m1)).toBeFalsy(); expect(m1).toMatch(/minimum|2/i);
    expect(ok(m3)).toBeTruthy();
  });

  test('E2E-LP-118 Maximum consecutive days @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-118', 'new leave type');
    expected('3 days refused "Error" / "Maximum consecutive leaves is 2"; 2 days accepted.');
    us3Only('Advanced Leave Builder (E04).');
    const o = await typeWith(page, 'LP-118', async (f) => restrict(f, /consecutive/i, 2));
    await signIn(page, 'employee');
    const d = weekday(addDays(today(), 30)); const e = weekday(addDays(today(), 45));
    // 1. 3 consecutive days — 2. 2 days
    const m3 = await applyLeave(page, o.name, d, addDays(d, 2));
    const m2 = await applyLeave(page, o.name, e, addDays(e, 1));
    actual(`3 days "${m3}"; 2 days "${m2}".`);
    expect(m3).toMatch(/Maximum consecutive leaves is 2/i);
    expect(ok(m2)).toBeTruthy();
  });

  test('E2E-LP-119 Minimum gap between two applications @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-119', 'new leave type');
    expected('D + 3 refused (within 5 days of another application); D + 7 accepted.');
    us3Only('Advanced Leave Builder (E04).');
    const o = await typeWith(page, 'LP-119', async (f) => restrict(f, /gap/i, 5));
    await signIn(page, 'employee');
    const D0 = weekday(addDays(today(), 30));
    // 1. D — 2. D + 3 — 3. D + 7
    const m0 = await applyLeave(page, o.name, D0);
    const m3 = await applyLeave(page, o.name, addDays(D0, 3));
    const m7 = await applyLeave(page, o.name, addDays(D0, 7));
    actual(`D "${m0}"; D+3 "${m3}"; D+7 "${m7}".`);
    expect(ok(m0)).toBeTruthy();
    expect(ok(m3)).toBeFalsy();
    expect(ok(m7)).toBeTruthy();
  });

  test('E2E-LP-120 Maximum applications per period @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-120', 'new leave type');
    expected('Third refused (exceeded 2 applications per month); next month accepted. Record period labels (OI-274).');
    us3Only('Advanced Leave Builder (E04).');
    let labels = '';
    const o = await typeWith(page, 'LP-120', async (f) => {
      await restrict(f, /applications per/i, 2);
      labels = (await optionsOf(f, /applications per|Period/i, 0).catch(() => [])).join(', ');
      await pick(f, /applications per|Period/i, labels.split(', ').find((l) => /Month/i.test(l)) || 'Month').catch(() => {});
    });
    await signIn(page, 'employee');
    const m0 = new Date(YEAR, new Date().getMonth() + 2, 1);
    const days = [weekday(addDays(m0, 2)), weekday(addDays(m0, 9)), weekday(addDays(m0, 16))];
    // 1. Three 1-day leaves in one month — 2. one next month
    const msgs = [];
    for (const d of days) msgs.push(await applyLeave(page, o.name, d));
    const next = await applyLeave(page, o.name, weekday(new Date(m0.getFullYear(), m0.getMonth() + 1, 5)));
    actual(`Period labels [${labels}] (OI-274); three in a month: ${msgs.join(' / ')}; next month "${next}".`);
    expect(ok(msgs[0]) && ok(msgs[1])).toBeTruthy();
    expect(ok(msgs[2])).toBeFalsy();
    expect(ok(next)).toBeTruthy();
  });

  test('E2E-LP-121 Contradictory and zero / blank / negative values @e2e @org-leave-policy @negative', async ({ page }) => {
    needsYes('E2E-LP-121', 'new leave type');
    expected('Intended: contradictory values refused with a message. Currently saved with success (OI-271); 0 / blank / negative silently set to 1: record.');
    us3Only('Advanced Leave Builder (E04).');
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await openLP(page);
    // 1. Min 5, Max 2 per application
    const a = await createAdvanced(page, { name: qaName('LP-121'), code: qaCode('LP-121'), restrictions: async (f) => { await restrict(f, /Max.* per application/i, 2); await restrict(f, /Min.* per application/i, 5); } });
    if (await dialog(page).isVisible().catch(() => false)) await dialog(page).getByRole('button', { name: /close|✕/i }).first().click();
    // 2. Min 3 with Max consecutive 2
    const b = await createAdvanced(page, { name: qaName('LP-121B'), code: qaCode('LP-121B'), restrictions: async (f) => { await restrict(f, /Min.* per application/i, 3); await restrict(f, /consecutive/i, 2); } });
    if (await dialog(page).isVisible().catch(() => false)) await dialog(page).getByRole('button', { name: /close|✕/i }).first().click();
    // 3. Max per application 0, blank, −1; reopen
    const zero = [];
    for (const v of ['0', '', '-1']) {
      const c = await createAdvanced(page, { name: qaName(`LP-121Z${zero.length}`), code: qaCode(`LP-121Z${zero.length}`), restrictions: async (f) => restrict(f, /Max.* per application/i, v) });
      let saved = 'not saved';
      if (/Success/i.test(c.msg)) {
        await searchLP(page, c.name);
        const e = await rowIcon(page, c.name, 'edit');
        await step(e, 'Restrictions');
        saved = await e.locator('label').filter({ hasText: /Max.* per application/i }).first().locator('xpath=following::input[not(@type="checkbox")][1]').inputValue().catch(() => '?');
        await e.getByRole('button', { name: /close|✕/i }).first().click();
      } else if (await dialog(page).isVisible().catch(() => false)) await dialog(page).getByRole('button', { name: /close|✕/i }).first().click();
      zero.push(`"${v}" → ${c.msg || 'none'} / reopened ${saved}`);
    }
    actual(`Min 5 / Max 2: "${a.msg}"; Min 3 / consecutive 2: "${b.msg}"; ${zero.join('; ')} (OI-271).`);
    stillPresent(/Success/i.test(a.msg) || /Success/i.test(b.msg), 'OI-271 (contradictory values saved)');
    expect(a.msg).not.toMatch(/Success/i);
    expect(b.msg).not.toMatch(/Success/i);
  });

  test('E2E-LP-122 Date Type restricts requests to those dates @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-122', 'new leave types');
    expected('Only the chosen date accepted ("applicable on date of birth" for others); Date of Joining recurs yearly; Restricted Holiday dates only; Date of Exit Unverified: record.');
    us3Only('Advanced Leave Builder (E04).');
    const dob = testData('E2E_LP_EMPLOYEE_DOB', null, 'the Run-as employee\'s next birthday date (YYYY-MM-DD, a future workday)');
    const doj = testData('E2E_LP_EMPLOYEE_DOJ_ANNIVERSARY', null, 'the Run-as employee\'s next joining anniversary (YYYY-MM-DD)');
    const rh = testData('E2E_LP_RESTRICTED_HOLIDAY', null, 'a Restricted Holiday date on the branch (YYYY-MM-DD)');
    const dt = (s) => new Date(`${s}T00:00:00`);
    const A = await typeWith(page, 'LP-122A', async (f) => { await restrict(f, /Date Type/i); await pick(f, /Date Type/i, 'Date of Birth'); });
    const B = await typeWith(page, 'LP-122B', async (f) => { await restrict(f, /Date Type/i); await pick(f, /Date Type/i, 'Date of Joining'); });
    const C = await typeWith(page, 'LP-122C', async (f) => { await restrict(f, /Date Type/i); await pick(f, /Date Type/i, 'Restricted Holiday'); });
    await signIn(page, 'employee');
    // 1. DOB, then another day — 2. joining anniversary — 3. Restricted Holiday
    const a1 = await applyLeave(page, A.name, dt(dob));
    const a2 = await applyLeave(page, A.name, weekday(addDays(dt(dob), 3)));
    const b1 = await applyLeave(page, B.name, dt(doj));
    const c1 = await applyLeave(page, C.name, dt(rh));
    const c2 = await applyLeave(page, C.name, weekday(addDays(dt(rh), 3)));
    // 4. Date of Exit: needs an employee with an exit date — recorded only
    actual(`DOB "${a1}", other day "${a2}"; DOJ anniversary "${b1}"; Restricted Holiday "${c1}", other day "${c2}"; Date of Exit: not run (Unverified, record).`);
    expect(ok(a1)).toBeTruthy();
    expect(a2).toMatch(/applicable on date of birth/i);
    expect(ok(b1)).toBeTruthy();
    expect(ok(c1)).toBeTruthy();
    expect(ok(c2)).toBeFalsy();
  });

  test('E2E-LP-123 Cannot be taken together with (one direction) @e2e @org-leave-policy @negative', async ({ page }) => {
    needsYes('E2E-LP-123', 'new leave types');
    expected('List offers every other type (currently only the first 10, no search, OI-272). A alongside B refused "Error" / "Cannot apply alongside some leaves"; B alongside A accepted (one-directional).');
    us3Only('Advanced Leave Builder (E04).');
    const B = await typeWith(page, 'LP-123B', async () => {});
    let offered = [];
    const A = await typeWith(page, 'LP-123A', async (f) => {
      await restrict(f, /^Leave Type|together/i);
      // 1. Leave Type list in A's Restrictions
      offered = await optionsOf(f, /^Leave Type/i);
      await pickSearch(f, /^Leave Type/i, B.name).catch(() => {});
    });
    await openLP(page);
    const total = (await footer(page)).total;
    await signIn(page, 'employee');
    const D0 = weekday(addDays(today(), 50)); const E0 = weekday(addDays(today(), 64));
    // 2. B on D, then A on D + 1
    const mb = await applyLeave(page, B.name, D0);
    const ma = await applyLeave(page, A.name, weekday(addDays(D0, 1)));
    // 3. A on E, then B on E + 1
    const ma2 = await applyLeave(page, A.name, E0);
    const mb2 = await applyLeave(page, B.name, weekday(addDays(E0, 1)));
    actual(`Leave Type options ${offered.length} of ${total - 1} other types (OI-272); B then A: "${mb}" / "${ma}"; A then B: "${ma2}" / "${mb2}".`);
    stillPresent(offered.length === 10 && total - 1 > 10, 'OI-272 (only the first 10 types offered)');
    expect(ma).toMatch(/Cannot apply alongside some leaves/i);
    expect(ok(mb2)).toBeTruthy();
    expect(offered.length).toBe(total - 1);
  });

  test('E2E-LP-124 Restrictions apply at request time @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-124', 'leave type edit');
    expected('Pending request approved (checked when requested); new 3-day request refused.');
    us3Only('Advanced Leave Builder (E04).');
    const type = testData('E2E_LP_PENDING_TYPE', null, 'QA Auto LP-124 type (no limit) with a pending 3-day request of the Run-as employee');
    test.skip(!/^QA Auto/i.test(type), 'Only QA Auto leave types may be edited.');
    await openLP(page);
    await searchLP(page, type);
    // 1. Edit: Max consecutive 2; Submit
    const e = await rowIcon(page, type, 'edit');
    await step(e, 'Restrictions');
    await restrict(e, /consecutive/i, 2);
    const msg = await clickRead(e, /^(Submit|Update|Save)$/i, 60_000);
    // 2. Approve the pending request
    await openMenu(page, 'Leave', 'Leave Status', '/app/leave/leavestatus');
    await page.getByRole('button', { name: 'Switch to Admin View' }).click().catch(() => {});
    await pause(page, 3000);
    const row = page.locator('tbody tr').filter({ hasText: type }).filter({ hasText: /Pending/i }).first();
    const mark = await startToasts(page);
    await row.getByRole('button', { name: /Approve/i }).first().click();
    await page.getByRole('button', { name: /^(Approve|Confirm|Yes)$/i }).last().click().catch(() => {});
    const approved = await toastTexts(page, mark, 30_000);
    // 3. New 3-day request
    await signIn(page, 'employee');
    const d = weekday(addDays(today(), 60));
    const m3 = await applyLeave(page, type, d, addDays(d, 2));
    actual(`Edit "${msg}"; approve pending "${approved}"; new 3-day "${m3}".`);
    expect(approved).toMatch(/Success|Approved/i);
    expect(ok(m3)).toBeFalsy();
  });

  // ======================= ORG-P-09-T3-M3 Edit mode =======================

  test('E2E-LP-125 Read the full configuration without saving @e2e @org-leave-policy', async ({ page }) => {
    expected('All steps pre-filled with saved values; period form shows every saved value incl. prorate / rounding. Leaving with Cancel and ✕ changes nothing.');
    us3Only('Advanced Leave Builder (E04).');
    const type = testData('E2E_LP_ADVANCED_TYPE', 'advancedType', 'E2E-LP-057');
    await signIn(page, 'employee');
    const b1 = await balanceOf(page, type);
    await openLP(page);
    const before = (await searchLP(page, type))[0];
    // 1. ✏️ — 2. five steps
    const e = await rowIcon(page, type, 'edit');
    const name = await field(e, /^Leave Name/i).inputValue().catch(() => '');
    const seen = {};
    for (const s of ['Levels of Approval', 'Entitlement', 'Applicable to', 'Restrictions']) { await step(e, s); seen[s] = (await textOf(e)).slice(0, 80); }
    // 3. Entitlement › ✏️ Edit Entitlement 1; Advanced
    await step(e, 'Entitlement');
    await e.locator('div').filter({ hasText: /^Entitlement 1/ }).last().locator('button, svg').first().click();
    await page.waitForTimeout(800);
    const leaves = await field(e, /No.? ?of Leaves/i).inputValue().catch(() => '');
    const maxBal = await field(e, /Max Balance/i).inputValue().catch(() => '');
    const period = await textOf(e);
    // 4. Cancel, then ✕
    await e.getByRole('button', { name: /^Cancel$/i }).last().click();
    await e.getByRole('button', { name: /close|✕/i }).first().click();
    // 5. List and the Run-as employee's balance
    const after = (await searchLP(page, type))[0];
    await signIn(page, 'employee');
    const b2 = await balanceOf(page, type);
    actual(`Leave Name "${name}"; steps ${JSON.stringify(seen)}; period No.of Leaves ${leaves}, Max Balance ${maxBal}, "${period.slice(0, 200)}"; row ${before === after ? 'unchanged' : 'CHANGED'}; balance "${b1}" → "${b2}".`);
    expect(name).toBe(type);
    expect(leaves).toBe('1');
    expect(maxBal).toBe('2');
    expect(period).toMatch(/Monthly/);
    expect(after).toBe(before);
    expect(b2).toBe(b1);
  });

  test('E2E-LP-126 Save an edit of a live Advanced type @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-126', 'leave policy edit (live type)');
    expected('Effect Unclear (OI-262): record whether values are retained, balances recalculated back to the start, or only future credits change, and the message shown.');
    us3Only('Advanced Leave Builder (E04).');
    const type = testData('E2E_LP_ADVANCED_TYPE', 'advancedType', 'E2E-LP-057 held by the Run-as employee');
    await signIn(page, 'employee');
    const b1 = await balanceOf(page, type);
    await openLP(page);
    const l1 = await ledger(page, { type });
    await openLP(page);
    await searchLP(page, type);
    // 1. Entitlement › Edit Entitlement 1: No.of Leaves 1 → 2; Save
    const e = await rowIcon(page, type, 'edit');
    await step(e, 'Entitlement');
    await e.locator('div').filter({ hasText: /^Entitlement 1/ }).last().locator('button, svg').first().click();
    await fill(e, /No.? ?of Leaves/i, '2');
    await e.getByRole('button', { name: /^Save$/i }).last().click();
    // 2. Next to Restrictions; Submit
    await next(e); await next(e);
    const msg = await clickRead(e, /^(Submit|Update)$/i, 60_000);
    // 3. Message, list, Leave Balance, ledger
    await openLP(page);
    const row = (await searchLP(page, type))[0] || '';
    const l2 = await ledger(page, { type });
    await signIn(page, 'employee');
    const b2 = await balanceOf(page, type);
    actual(`Message "${msg}"; row "${row}"; balance "${b1}" → "${b2}"; ledger credits [${credits(l1).join(', ')}] → [${credits(l2).join(', ')}] (OI-262: record).`);
    expect(msg).toMatch(/Success|Updated/i);
  });

  test('E2E-LP-127 Edit a Basic type @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-127', 'leave policy edit');
    expected('Edit form with saved values; record save button, message and balance effect (to be completed, OI-220).');
    const type = testData('E2E_LP_BASIC_TYPE', 'basicType', 'E2E-LP-042');
    await openLP(page);
    await searchLP(page, type);
    // 1. ✏️ — 2. No of Leaves 10 → 12; save
    const e = await rowIcon(page, type, 'edit');
    const was = await field(e, /No.? ?of Leaves/i).inputValue();
    const buttons = (await e.getByRole('button').allInnerTexts()).map(squash).filter(Boolean);
    await fill(e, /No.? ?of Leaves/i, '12');
    const msg = await clickRead(e, /^(Update|Save|Add|Submit)$/i, 30_000);
    // 3. List and the Run-as employee's Leave Balance
    const row = (await searchLP(page, type))[0] || '';
    await signIn(page, 'employee');
    const bal = await balanceOf(page, type);
    actual(`Saved value ${was}; buttons [${buttons.join(', ')}]; message "${msg}"; row "${row}"; Run-as employee "${bal}" (OI-220: record).`);
    expect(was).toBe('10');
    expect(row).toMatch(/\b12\b/);
  });

  test('E2E-LP-128 Date of Joining corrected after credits @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-128', 'employee record change');
    expected('Past credits kept; only future credits follow the new date.');
    us3Only('Leave Ledger exists on US3 only (E04).');
    const emp = testData('E2E_LP_DOJ_EMPLOYEE', null, 'QA Auto employee with credits on a monthly type');
    const type = testData('E2E_LP_DOJ_TYPE', null, 'the monthly QA type that employee holds');
    const newDoj = new Date(`${testData('E2E_LP_DOJ_NEW_DATE', null, 'the corrected Date of Joining (YYYY-MM-DD, one month from the current)')}T00:00:00`);
    await openLP(page);
    const l1 = await ledger(page, { type, employee: emp });
    const past1 = l1.rows.slice(0, Math.max(0, l1.rows.findIndex((r) => /Current Date/i.test(r))));
    // 1. Change the employee's DOJ by one month
    await openMenu(page, 'Employee', 'Employee', '/app/employee');
    await page.getByPlaceholder(/Search/i).first().fill(emp); await page.keyboard.press('Enter'); await pause(page, 3000);
    await page.locator('tbody tr').filter({ hasText: emp }).first().click();
    await pause(page, 3000);
    await page.getByRole('button', { name: /Edit/i }).first().click().catch(() => {});
    await pickIn(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /Date of Joining/i, newDoj);
    const saved = await clickRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Save|Update)$/i, 30_000);
    logCleanup(`Employee "${emp}" Date of Joining changed to ${newDoj.toDateString()} (E2E-LP-128).`);
    // 2. Ledger and Leave Balance
    await openLP(page);
    const l2 = await ledger(page, { type, employee: emp });
    const past2 = l2.rows.slice(0, Math.max(0, l2.rows.findIndex((r) => /Current Date/i.test(r))));
    const future2 = l2.rows.slice(l2.rows.findIndex((r) => /Current Date/i.test(r)) + 1).filter((r) => /Accrual/i.test(r));
    actual(`DOJ change "${saved}"; past rows before ${past1.length}, after ${past2.length}; future accrual rows ${future2.slice(0, 3).join(' / ')}.`);
    expect(past2).toEqual(past1);
    expect(future2.length).toBeGreaterThan(0);
  });

  // ---- end of cases ----
});
