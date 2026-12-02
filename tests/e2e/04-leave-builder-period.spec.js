// ------------------------------------------------------------------
// E2E — 04. Organization › Leave Policy — Advanced Leave Builder: Entitlement Period form and Prorate Advanced panel (E2E-LP-079…099)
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

test.describe('E2E › Organization › Leave Policy › Advanced Leave Builder: Entitlement Period form and Prorate Advanced panel', () => {
  test.slow();

  /** Admin › Leave Policy › Advanced builder › Entitlement › + Add Entitlement Period; returns the builder. */
  async function periodForm(page) {
    us3Only('Advanced Leave Builder (E04).');
    await openLP(page);
    const f = await openAdvanced(page);
    await step(f, 'Entitlement');
    await f.getByRole('button', { name: /Add Entitlement Period/i }).first().click();
    await pause(page, 1000);
    return f;
  }

  /** Hover an ⓘ next to a section title; returns the tooltip text. */
  async function sectionTip(f, title) {
    const page = f.page();
    await f.getByText(new RegExp(`^\\s*${title}\\s*\\*?\\s*$`, 'i')).first().locator('xpath=following::*[name()="svg" or @role="img"][1]').hover().catch(() => {});
    await page.waitForTimeout(700);
    const t = squash(await page.locator('[role=tooltip], [data-radix-popper-content-wrapper]').first().innerText().catch(() => ''));
    await page.mouse.move(0, 0);
    return t;
  }

  // ======================= ORG-P-09-T3-W3-M1 Add / Edit Entitlement Period =======================

  test('E2E-LP-079 Period form sections and defaults @e2e @org-leave-policy', async ({ page }) => {
    expected('Order Effective After · Accrual · Reset · Carry Forward · Opening Balance · Prorate Accrual · Deductible Holidays. Defaults: Count 0, Unit "Select", Status "Select"; Accrual ticked + disabled, Yearly, Day / Month placeholders, No.of Leaves 0, "in" Accrual Status Current Accrual; Reset ticked + disabled, Yearly ticked; Carry Forward* shows "Carry Forward", Count 0, Percentage, Max Limit 0; Opening Balance ticked + disabled, Max Balance 0; Prorate Accrual and Deductible Holidays unticked; ⓘ on each section.');
    const f = await periodForm(page);
    // 1. Sections top to bottom
    const t = await textOf(f);
    const sections = ['Effective After', 'Accrual', 'Reset', 'Carry Forward', 'Opening Balance', 'Prorate Accrual', 'Deductible Holidays'];
    const pos = sections.map((s) => t.indexOf(s));
    // 2. Try to untick Accrual, Reset, Opening Balance
    const locked = {};
    for (const s of ['Accrual', 'Reset', 'Opening Balance', 'Prorate Accrual', 'Deductible Holidays']) {
      const box = f.getByRole('checkbox', { name: new RegExp(`^${s}`, 'i') }).first();
      locked[s] = { checked: await box.isChecked().catch(() => null), disabled: await box.isDisabled().catch(() => null) };
    }
    const values = await f.locator('input').evaluateAll((els) => els.map((e) => e.value));
    const tips = await f.locator('svg').count();
    // 3. Cancel
    await f.getByRole('button', { name: /^Cancel$/i }).last().click();
    actual(`Positions ${pos.join(',')}; boxes ${JSON.stringify(locked)}; input values [${values.join(', ')}]; text "${t.slice(0, 300)}".`);
    expect(pos.every((p, i) => p >= 0 && (i === 0 || p > pos[i - 1]))).toBeTruthy();
    for (const s of ['Accrual', 'Reset', 'Opening Balance']) expect(locked[s], s).toEqual({ checked: true, disabled: true });
    for (const s of ['Prorate Accrual', 'Deductible Holidays']) expect(locked[s].checked, s).toBe(false);
    expect(t).toMatch(/Select/);
    expect(t).toMatch(/Yearly/);
    expect(t).toMatch(/Current Accrual/i);
    expect(t).toMatch(/Carry Forward/);
    expect(t).toMatch(/Percentage/);
    expect(values.filter((v) => v === '0').length).toBeGreaterThanOrEqual(4);
    expect(tips).toBeGreaterThanOrEqual(6);
  });

  test('E2E-LP-080 Section ⓘ tooltips @e2e @org-leave-policy', async ({ page }) => {
    expected('Exact texts: Accrual "The set interval (monthly, yearly, etc.) at which leave is credited…"; Reset "A feature that defines whether the leave balance should be reset…"; Carry Forward "A feature that allows unused leave to be carried forward…"; Opening Balance "A one-time leave entitlement given during specific circumstances…"; Prorate "Allows leave to be credited proportionally within the same year…"; Deductible "An option to deduct bank or public holidays…".');
    const f = await periodForm(page);
    // 1. Hover each ⓘ
    const tips = {};
    for (const s of ['Accrual', 'Reset', 'Carry Forward', 'Opening Balance', 'Prorate Accrual', 'Deductible Holidays']) tips[s] = await sectionTip(f, s);
    await f.getByRole('button', { name: /^Cancel$/i }).last().click();
    actual(`Tooltips ${JSON.stringify(tips)}.`);
    expect(tips.Accrual).toMatch(/^The set interval \(monthly, yearly, etc\.\) at which leave is credited/);
    expect(tips.Reset).toMatch(/^A feature that defines whether the leave balance should be reset/);
    expect(tips['Carry Forward']).toMatch(/^A feature that allows unused leave to be carried forward/);
    expect(tips['Opening Balance']).toMatch(/^A one-time leave entitlement given during specific circumstances/);
    expect(tips['Prorate Accrual']).toMatch(/^Allows leave to be credited proportionally within the same year/);
    expect(tips['Deductible Holidays']).toMatch(/^An option to deduct bank or public holidays/);
  });

  test('E2E-LP-081 Effective After options @e2e @org-leave-policy', async ({ page }) => {
    expected('Unit: Year(s), Month(s), Day(s). Status ("From"): Date of Joining, Confirmation Date. Count accepts ≥ 0 only.');
    const f = await periodForm(page);
    // 1. Unit* — 2. Status*
    const unit = await optionsOf(f, /^Unit/i);
    const status = await optionsOf(f, /^(Status|From)/i);
    // 3. −1 in Count
    const count = field(f, /^Count/i);
    await count.fill('');
    await count.pressSequentially('-1');
    const v = await count.inputValue();
    await f.getByRole('button', { name: /^Cancel$/i }).last().click();
    actual(`Unit [${unit.join(', ')}]; Status [${status.join(', ')}]; Count after typing −1: "${v}".`);
    expect(unit).toEqual(['Year(s)', 'Month(s)', 'Day(s)']);
    expect(status).toEqual(['Date of Joining', 'Confirmation Date']);
    expect(Number(v || 0)).toBeGreaterThanOrEqual(0);
  });

  test('E2E-LP-082 Accrual frequencies reshape Day and Month @e2e @org-leave-policy', async ({ page }) => {
    expected('10 values: Yearly, One Time, Monthly, Half Yearly, Triannually, Quarterly, Bi-Monthly, Semi-Monthly, Bi-Weekly, Weekly. Day: 35 values for Yearly, One Time, Half Yearly, Triannually, Quarterly, Bi-Monthly, Monthly; 15 pairs for Semi-Monthly; 7 weekdays for Bi-Weekly / Weekly. Month: Yearly / One Time 15; Half Yearly 9; Triannually 7; Quarterly 6; Bi-Monthly 5; hidden for Monthly, Semi-Monthly, Bi-Weekly, Weekly.');
    const f = await periodForm(page);
    // 1. Accrual values
    const freqs = await optionsOf(f, /^Accrual/i);
    const seen = {};
    // 2. Day and Month for each
    for (const fr of freqs) {
      await pick(f, /^Accrual/i, fr);
      const day = await optionsOf(f, /^Day/i).catch(() => []);
      const monthShown = await f.locator('label').filter({ hasText: /^Month/i }).first().isVisible().catch(() => false);
      const month = monthShown ? await optionsOf(f, /^Month/i).catch(() => []) : null;
      seen[fr] = { day: day.length, month: month ? month.length : 'hidden', firstDays: day.slice(0, 2).join('/') };
    }
    await f.getByRole('button', { name: /^Cancel$/i }).last().click();
    actual(`Frequencies [${freqs.join(', ')}]; per frequency ${JSON.stringify(seen)}.`);
    expect(freqs).toEqual(['Yearly', 'One Time', 'Monthly', 'Half Yearly', 'Triannually', 'Quarterly', 'Bi-Monthly', 'Semi-Monthly', 'Bi-Weekly', 'Weekly']);
    for (const fr of ['Yearly', 'One Time', 'Half Yearly', 'Triannually', 'Quarterly', 'Bi-Monthly', 'Monthly']) expect(seen[fr].day, fr).toBe(35);
    expect(seen['Semi-Monthly'].day).toBe(15);
    expect(seen['Bi-Weekly'].day).toBe(7); expect(seen.Weekly.day).toBe(7);
    const months = { Yearly: 15, 'One Time': 15, 'Half Yearly': 9, Triannually: 7, Quarterly: 6, 'Bi-Monthly': 5, Monthly: 'hidden', 'Semi-Monthly': 'hidden', 'Bi-Weekly': 'hidden', Weekly: 'hidden' };
    for (const [fr, n] of Object.entries(months)) expect(seen[fr].month, fr).toBe(n);
  });

  test('E2E-LP-083 Reset is a single choice with its own Day / Month @e2e @org-leave-policy @negative', async ({ page }) => {
    expected('Yearly ticked by default; same 10 frequencies incl. One Time. Intended: a single choice; currently several can be ticked (OI-238): record. Day / Month lists as for Accrual; Month hidden for a Monthly reset; changing Accrual does not reshape the Reset row.');
    const f = await periodForm(page);
    // 1. Reset list
    const opts = await optionsOf(f, /^Reset/i);
    const before = await textOf(f);
    // 2. Tick Monthly as well as Yearly
    await ctl(f, /^Reset/i).click();
    await option(page, 'Monthly').click();
    const ticked = await optionList(page).evaluateAll((o) => o.filter((x) => x.getAttribute('aria-selected') === 'true' || x.getAttribute('data-checked') === 'true' || x.querySelector('[data-state=checked], svg')).map((x) => x.innerText.trim()));
    await closeList(f, /^Reset/i);
    const resetMonthHidden = !(await f.locator('label').filter({ hasText: /^Month/i }).nth(1).isVisible().catch(() => false));
    // 3. Accrual Weekly; re-read the Reset row
    const resetRow0 = await optionsOf(f, /^Day/i, 1).catch(() => []);
    await pick(f, /^Accrual/i, 'Weekly');
    const resetRow1 = await optionsOf(f, /^Day/i, 1).catch(() => []);
    await f.getByRole('button', { name: /^Cancel$/i }).last().click();
    actual(`Reset options [${opts.join(', ')}]; default shows Yearly ${/Reset[^]*Yearly/.test(before)}; ticked after Monthly [${ticked.join(', ')}] (OI-238); Month hidden for Monthly reset ${resetMonthHidden}; Reset Day options ${resetRow0.length} → ${resetRow1.length} after Accrual Weekly.`);
    expect(opts).toEqual(['Yearly', 'One Time', 'Monthly', 'Half Yearly', 'Triannually', 'Quarterly', 'Bi-Monthly', 'Semi-Monthly', 'Bi-Weekly', 'Weekly']);
    expect(resetRow1.length).toBe(resetRow0.length);
    stillPresent(ticked.length > 1, 'OI-238 (several Reset frequencies can be ticked)');
    expect(ticked.length).toBeLessThanOrEqual(1);
  });

  test('E2E-LP-084 Save with required selects empty @e2e @org-leave-policy @negative', async ({ page }) => {
    expected('"This field is required" under Effective After Unit, Status, Accrual Day and Month, Reset Day and Month; no card added.');
    const f = await periodForm(page);
    // 1. Save
    await f.getByRole('button', { name: /^Save$/i }).last().click();
    await pause(page, 1200);
    const req = await requiredCount(f);
    const formOpen = await f.getByRole('button', { name: /^Save$/i }).count();
    await f.getByRole('button', { name: /^Cancel$/i }).last().click();
    const cards = await f.getByText(/^Entitlement 1/).count();
    actual(`"This field is required" ×${req}; form still open ${formOpen > 0}; cards ${cards}.`);
    expect(req).toBe(6);
    expect(cards).toBe(0);
  });

  test('E2E-LP-085 No.of Leaves boundaries @e2e @org-leave-policy', async ({ page }) => {
    expected('0 accepted, not flagged; 0.5 accepted; a negative value cannot be entered.');
    us3Only('Advanced Leave Builder (E04).');
    await openLP(page);
    const f = await openAdvanced(page);
    await step(f, 'Entitlement');
    // 1. 0; complete; Save
    await addPeriod(f, { accrual: 'Monthly', day: '1', leaves: 0 });
    const c0 = await f.getByText(/^Entitlement 1/).count();
    // 2. Edit to 0.5; Save
    const card = f.locator('div').filter({ hasText: /^Entitlement 1/ }).last();
    await card.locator('button, svg').first().click();
    await fill(f, /No.? ?of Leaves/i, '0.5');
    await f.getByRole('button', { name: /^Save$/i }).last().click();
    await pause(page, 1000);
    const formClosed = !(await f.getByRole('button', { name: /^Save$/i }).count());
    // 3. Type −1
    await card.locator('button, svg').first().click();
    const n = field(f, /No.? ?of Leaves/i);
    await n.fill(''); await n.pressSequentially('-1');
    const v = await n.inputValue();
    await f.getByRole('button', { name: /^Cancel$/i }).last().click();
    await f.getByRole('button', { name: /close|✕/i }).first().click();
    actual(`0 saved (card ${c0}); 0.5 saved (form closed ${formClosed}); typing −1 gives "${v}".`);
    expect(c0).toBe(1);
    expect(formClosed).toBeTruthy();
    expect(Number(v || 0)).toBeGreaterThanOrEqual(0);
  });

  test('E2E-LP-086 Carry Forward kinds and dependent fields @e2e @org-leave-policy', async ({ page }) => {
    expected('3 kinds, no "none": Carry Forward (Count, Percentage/Unit, Max Limit); with expiry (+ Expires In* + Unit: Month(s), Week(s), Day(s)); with overall limit (+ Overall Limited To*). In expiry / overall-limit kinds Max Limit shows only with Percentage. Percentage/Unit: Percentage, Unit.');
    const f = await periodForm(page);
    // 1. Carry Forward* kinds
    const kinds = await optionsOf(f, /^Carry Forward/i);
    const seen = {};
    // 2. Each kind with Percentage, then with Unit
    for (const k of kinds) {
      await pick(f, /^Carry Forward/i, k);
      for (const mode of ['Percentage', 'Unit']) {
        await pick(f, /Percentage|^Unit/i, mode, 0).catch(() => {});
        const labels = (await f.locator('label').allInnerTexts()).map(squash).join('|');
        seen[`${k}/${mode}`] = ['Max Limit', 'Expires In', 'Overall Limited To'].filter((l) => labels.includes(l));
      }
    }
    // 3. Expires In Unit options
    const expiryKind = kinds.find((k) => /expiry/i.test(k));
    if (expiryKind) await pick(f, /^Carry Forward/i, expiryKind);
    const expUnits = expiryKind ? await optionsOf(f, /^Unit/i, 2).catch(() => []) : [];
    const modes = await optionsOf(f, /Percentage/i).catch(() => []);
    await f.getByRole('button', { name: /^Cancel$/i }).last().click();
    actual(`Kinds [${kinds.join(', ')}]; fields ${JSON.stringify(seen)}; Expires In units [${expUnits.join(', ')}]; Percentage/Unit [${modes.join(', ')}].`);
    expect(kinds.length).toBe(3);
    expect(kinds.join(' ')).not.toMatch(/none/i);
    const plain = kinds.find((k) => !/expiry|limit/i.test(k)); const overall = kinds.find((k) => /overall|limit/i.test(k));
    expect(seen[`${plain}/Percentage`]).toContain('Max Limit');
    expect(seen[`${expiryKind}/Percentage`]).toEqual(expect.arrayContaining(['Expires In', 'Max Limit']));
    expect(seen[`${expiryKind}/Unit`]).not.toContain('Max Limit');
    expect(seen[`${overall}/Percentage`]).toEqual(expect.arrayContaining(['Overall Limited To', 'Max Limit']));
    expect(seen[`${overall}/Unit`]).not.toContain('Max Limit');
    expect(expUnits).toEqual(['Month(s)', 'Week(s)', 'Day(s)']);
    expect(modes).toEqual(['Percentage', 'Unit']);
  });

  test('E2E-LP-087 Switching Percentage/Unit or kind keeps the numbers @e2e @org-leave-policy @negative', async ({ page }) => {
    expected('Intended: numbers kept. Currently Percentage/Unit resets Count and Max Limit to 0 and a kind change zeroes Count, Max Limit and Overall Limited To silently (OI-239): record.');
    const f = await periodForm(page);
    // 1. With overall limit, Percentage, Count 50, Max Limit 5, Overall 8
    const kinds = await optionsOf(f, /^Carry Forward/i);
    const overall = kinds.find((k) => /overall|limit/i.test(k)); const expiry = kinds.find((k) => /expiry/i.test(k));
    await pick(f, /^Carry Forward/i, overall);
    await pick(f, /Percentage|^Unit/i, 'Percentage').catch(() => {});
    await ctl(f, /^Count/i, 1).fill('50'); await fill(f, /Max Limit/i, '5'); await fill(f, /Overall Limited To/i, '8');
    const read = async () => [await ctl(f, /^Count/i, 1).inputValue().catch(() => '?'), await field(f, /Max Limit/i).inputValue().catch(() => '—'), await field(f, /Overall Limited To/i).inputValue().catch(() => '—')];
    // 2. Unit, then back
    await pick(f, /Percentage|^Unit/i, 'Unit').catch(() => {});
    await pick(f, /Percentage|^Unit/i, 'Percentage').catch(() => {});
    const afterMode = await read();
    // 3. Kind with expiry
    await pick(f, /^Carry Forward/i, expiry);
    const afterKind = await read();
    await f.getByRole('button', { name: /^Cancel$/i }).last().click();
    actual(`After Percentage→Unit→Percentage [${afterMode.join(', ')}]; after kind change [${afterKind.join(', ')}] (OI-239).`);
    stillPresent(afterMode[0] === '0' || afterKind[0] === '0', 'OI-239 (numbers zeroed on switch)');
    expect(afterMode.slice(0, 2)).toEqual(['50', '5']);
    expect(afterKind.slice(0, 2)).toEqual(['50', '5']);
  });

  test('E2E-LP-088 Carry-forward values accepted at the limits @e2e @org-leave-policy', async ({ page }) => {
    expected('All accepted without a message: 0 not flagged; 150 % accepted (carried amount later capped at unused leave and Max Limit); Overall lower than Max allowed (lower limit applies).');
    us3Only('Advanced Leave Builder (E04).');
    await openLP(page);
    const f = await openAdvanced(page);
    await step(f, 'Entitlement');
    const kinds = await (async () => { await f.getByRole('button', { name: /Add Entitlement Period/i }).first().click(); const k = await optionsOf(f, /^Carry Forward/i); await f.getByRole('button', { name: /^Cancel$/i }).last().click(); return k; })();
    const overall = kinds.find((k) => /overall|limit/i.test(k));
    // 1. Count 0 — 2. Count 150 % — 3. Overall 3 with Max 5
    const mark = await startToasts(page);
    await addPeriod(f, { after: 0, cfMode: 'Percentage', cfCount: 0 }, 0);
    await addPeriod(f, { after: 1, afterUnit: 'Year(s)', cfMode: 'Percentage', cfCount: 150, cfMax: 5 }, 1);
    await addPeriod(f, { after: 2, afterUnit: 'Year(s)', cfKind: overall, cfMode: 'Percentage', cfCount: 50, cfMax: 5, cfOverall: 3 }, 2);
    const msgs = await toastTexts(page, mark, 3000);
    const cards = await f.getByText(/^Entitlement \d+/).count();
    const red = await redFields(f);
    await f.getByRole('button', { name: /close|✕/i }).first().click();
    actual(`Cards saved ${cards}; messages "${msgs || 'none'}"; red fields ${red}.`);
    expect(cards).toBe(3);
    expect(msgs).toBe('');
  });

  test('E2E-LP-089 Submit with plain Carry Forward in Unit @e2e @org-leave-policy @negative', async ({ page }) => {
    needsYes('E2E-LP-089', 'new leave types');
    expected('Intended: both save with "Leave Policy Added Successfully". Currently Unit: nothing created, no message (reason "carry_forward_expiry_count - type_failed"); Percentage saves (OI-240): record.');
    us3Only('Advanced Leave Builder (E04).');
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await openLP(page);
    // 1–2. Plain Carry Forward, Unit, Count 5, Max Limit 5; Submit
    const u = await createAdvanced(page, { name: qaName('LP-089'), code: qaCode('LP-089'), periods: [{ accrual: 'Monthly', day: '1', leaves: 1, maxBalance: 2, cfMode: 'Unit', cfCount: 5, cfMax: 5 }] });
    if (await dialog(page).isVisible().catch(() => false)) await dialog(page).getByRole('button', { name: /close|✕/i }).first().click();
    // 3. Percentage 50, Max 5
    const p = await createAdvanced(page, { name: qaName('LP-089P'), code: qaCode('LP-089P'), periods: [{ accrual: 'Monthly', day: '1', leaves: 1, maxBalance: 2, cfMode: 'Percentage', cfCount: 50, cfMax: 5 }] });
    actual(`Unit: "${u.msg || 'none'}"; Percentage: "${p.msg || 'none'}" (OI-240).`);
    stillPresent(!/Success/i.test(u.msg) && /Success/i.test(p.msg), 'OI-240 (Unit carry forward not saved)');
    expect(u.msg).toMatch(/Leave Policy Added Successfully/i);
    expect(p.msg).toMatch(/Leave Policy Added Successfully/i);
  });

  test('E2E-LP-090 Submit with Carry Forward with overall limit @e2e @org-leave-policy @negative', async ({ page }) => {
    needsYes('E2E-LP-090', 'new leave types');
    expected('Intended: saves. Currently may show error toast "Carry_forward_expiry_count - type_failed", list unchanged (observed 3.9.4; saved normally on 29-Oct): record.');
    us3Only('Advanced Leave Builder (E04).');
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await openLP(page);
    const kind = 'Carry Forward with overall limit';
    // 1–2. Overall 10, Percentage 50, Max 5; Submit
    const p = await createAdvanced(page, { name: qaName('LP-090'), code: qaCode('LP-090'), periods: [{ accrual: 'Monthly', day: '1', leaves: 1, maxBalance: 2, cfKind: kind, cfMode: 'Percentage', cfCount: 50, cfMax: 5, cfOverall: 10 }] });
    if (await dialog(page).isVisible().catch(() => false)) await dialog(page).getByRole('button', { name: /close|✕/i }).first().click();
    // 3. Repeat with Unit
    const u = await createAdvanced(page, { name: qaName('LP-090U'), code: qaCode('LP-090U'), periods: [{ accrual: 'Monthly', day: '1', leaves: 1, maxBalance: 2, cfKind: kind, cfMode: 'Unit', cfCount: 5, cfOverall: 10 }] });
    actual(`Percentage: "${p.msg || 'none'}"; Unit: "${u.msg || 'none'}".`);
    stillPresent(/type_failed/i.test(`${p.msg} ${u.msg}`), 'LEV-MSG-009 error toast "Carry_forward_expiry_count - type_failed"');
    expect(p.msg).toMatch(/Success/i);
    expect(u.msg).toMatch(/Success/i);
  });

  test('E2E-LP-091 Yearly accrual with a Monthly reset @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-091', 'new leave type');
    expected('Saved without a warning. Ledger: +12 on 1 Jan; "Reset (Lapsed: 12.0)" on 01 Feb; then plain "Reset" rows monthly (usable for one month only).');
    us3Only('Advanced Leave Builder (E04).');
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await openLP(page);
    // 1–2. Yearly 12 on 1 January, Reset Monthly Day 1, CF 0; Submit
    const o = await createAdvanced(page, { name: qaName('LP-091'), code: qaCode('LP-091'), periods: [{ accrual: 'Yearly', day: '1', month: 'January', leaves: 12, reset: 'Monthly', resetDay: '1', resetMonth: null, cfCount: 0, maxBalance: 0 }] });
    expect(o.msg).toMatch(/Leave Policy Added Successfully/i);
    // 3. Ledger to 31 Dec
    const lg = await ledger(page, { type: o.name, end: D(YEAR, 12, 31) });
    const jan = rowsOn(lg, D(YEAR, 1, 1)).join(' '); const feb = rowsOn(lg, D(YEAR, 2, 1)).join(' ');
    const laterResets = lg.rows.filter((r) => /Reset/i.test(r) && !r.includes(ledgerDate(D(YEAR, 2, 1))));
    actual(`Message "${o.msg}"; 01 Jan "${jan}"; 01 Feb "${feb}"; later resets ${laterResets.length}.`);
    expect(o.msg).not.toMatch(/warn/i);
    expect(jan).toMatch(/\+12(\.0)?/);
    expect(feb).toMatch(/Reset \(Lapsed: 12(\.0)?\)/i);
    expect(laterResets.length).toBeGreaterThanOrEqual(9);
  });

  test('E2E-LP-092 Max Balance is the opening balance, not a cap @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-092', 'new leave type');
    expected('"Opening Balance +15.0" on the effective date, before any credit that day, then +2 monthly with no cap (e.g. 39 by 1 Dec for a 1 Jan joiner), all lapsing at the reset; Leave Balance shows the same as the ledger today.');
    us3Only('Advanced Leave Builder (E04).');
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await openLP(page);
    // 1. Monthly 2 on the 1st, Max Balance 15, Reset Yearly 1 Dec, CF 0
    const o = await createAdvanced(page, { name: qaName('LP-092'), code: qaCode('LP-092'), periods: [{ accrual: 'Monthly', day: '1', leaves: 2, resetDay: '1', resetMonth: 'December', cfCount: 0, maxBalance: 15 }] });
    expect(o.msg).toMatch(/Success/i);
    saveState(S, { maxBalanceType: o.name });
    // 2. Ledger to 1 Dec
    const lg = await ledger(page, { type: o.name, end: D(YEAR, 12, 1) });
    const oi = lg.rows.findIndex((r) => /Opening Balance\s*\+15(\.0)?/i.test(r));
    const firstCredit = lg.rows.findIndex((r) => /Accrual/i.test(r));
    const monthly = credits(lg, /Monthly Accrual/i);
    const todayRow = lg.rows.find((r) => /Current Date/i.test(r)) || '';
    // 3. Leave Balance (the Run-as employee)
    await signIn(page, 'employee');
    const bal = await balanceOf(page, o.name);
    const todayBal = (todayRow.match(/-?\d+(?:\.\d+)?/g) || []).slice(-1)[0];
    actual(`Opening row index ${oi}, first accrual index ${firstCredit}; monthly credits [${monthly.join(', ')}]; Current Date row "${todayRow}"; Run-as employee balance "${bal}".`);
    expect(oi).toBeGreaterThanOrEqual(0);
    expect(oi).toBeLessThan(firstCredit);
    expect(monthly.every((c) => c === 2)).toBeTruthy();
    expect(bal).toContain(String(Number(todayBal)));
  });

  test('E2E-LP-093 Prorate Accrual and Deductible Holidays reveal their fields @e2e @org-leave-policy', async ({ page }) => {
    expected('Prorate: mode select (Start of Policy, No Prorate; default Start of Policy) and link Advanced. Deductible: scope (All Holidays, Holidays on workdays; default All Holidays). Unticking hides them.');
    const f = await periodForm(page);
    // 1. Tick Prorate Accrual; mode select
    await tick(f, /Prorate Accrual/i);
    const t1 = await textOf(f);
    const modes = await optionsOf(f, /Start of Policy|No Prorate/i).catch(() => []);
    const adv = await f.getByText(/^\s*Advanced\s*$/i).count();
    // 2. Tick Deductible Holidays; scope
    await tick(f, /Deductible Holidays/i);
    const t2 = await textOf(f);
    const scopes = await optionsOf(f, /All Holidays|Holidays on workdays/i).catch(() => []);
    // 3. Untick both
    await tick(f, /Prorate Accrual/i, false); await tick(f, /Deductible Holidays/i, false);
    const t3 = await textOf(f);
    await f.getByRole('button', { name: /^Cancel$/i }).last().click();
    actual(`Prorate modes [${modes.join(', ')}], Advanced link ${adv}; scopes [${scopes.join(', ')}]; after untick: Start of Policy shown ${/Start of Policy/.test(t3)}, All Holidays shown ${/All Holidays/.test(t3)}.`);
    expect(t1).toMatch(/Start of Policy/);
    expect(modes).toEqual(['Start of Policy', 'No Prorate']);
    expect(adv).toBeGreaterThan(0);
    expect(t2).toMatch(/All Holidays/);
    expect(scopes).toEqual(['All Holidays', 'Holidays on workdays']);
    expect(t3).not.toMatch(/Start of Policy|All Holidays/);
  });

  // ======================= ORG-P-09-T3-W3-M2 Prorate Advanced panel =======================

  test('E2E-LP-094 Prorate panel defaults, options and Submit @e2e @org-leave-policy', async ({ page }) => {
    expected('Prorate By: No. of Effective Months (default), No. of Effective Days. Round to ticked, Maximum, Day by default; modes Nearest, Minimum, Maximum; units Day, Half-Day, Quarter-Day. Untick hides and clears both selects; re-tick restores Maximum / Day. Submit only closes the panel; reopening shows Nearest / Half-Day.');
    const f = await periodForm(page);
    await tick(f, /Prorate Accrual/i);
    // 1. Advanced — 2. Prorate By and Round to
    await f.getByText(/^\s*Advanced\s*$/i).last().click();
    await page.waitForTimeout(800);
    const p = dialog(page);
    const t = await textOf(p);
    // 3. Mode and unit lists
    const by = await optionsOf(p, /Prorate By/i);
    const modes = await optionsOf(p, /Round to|Maximum/i, 1).catch(() => []);
    const units = await optionsOf(p, /^Day$|Half-Day|Quarter-Day/i, 2).catch(() => []);
    // 4. Untick Round to; re-tick
    await tick(p, /Round to/i, false);
    const hidden = !/Maximum/.test(await textOf(p));
    await tick(p, /Round to/i, true);
    const restored = await textOf(p);
    // 5. Nearest / Half-Day; Submit — 6. Reopen
    await pick(p, /Round to|Maximum/i, 'Nearest', 1).catch(() => {});
    await pick(p, /^Day$|Half-Day|Quarter-Day/i, 'Half-Day', 2).catch(() => {});
    await p.getByRole('button', { name: /^Submit$/i }).last().click();
    await page.waitForTimeout(800);
    const builderOpen = await f.getByRole('button', { name: /^Save$/i }).count();
    await f.getByText(/^\s*Advanced\s*$/i).last().click();
    const reopened = await textOf(dialog(page));
    actual(`Panel "${t.slice(0, 200)}"; by [${by.join(', ')}]; modes [${modes.join(', ')}]; units [${units.join(', ')}]; untick hides ${hidden}; re-tick "${restored.slice(0, 120)}"; period form still open ${builderOpen > 0}; reopened "${reopened.slice(0, 160)}".`);
    expect(by).toEqual(['No. of Effective Months', 'No. of Effective Days']);
    expect(t).toMatch(/No\. of Effective Months/);
    expect(t).toMatch(/Maximum/); expect(t).toMatch(/\bDay\b/);
    expect(modes).toEqual(['Nearest', 'Minimum', 'Maximum']);
    expect(units).toEqual(['Day', 'Half-Day', 'Quarter-Day']);
    expect(hidden).toBeTruthy();
    expect(restored).toMatch(/Maximum/);
    expect(builderOpen).toBeGreaterThan(0);
    expect(reopened).toMatch(/Nearest/); expect(reopened).toMatch(/Half-Day/);
  });

  test('E2E-LP-095 Rounding switched off stays off @e2e @org-leave-policy @negative', async ({ page }) => {
    needsYes('E2E-LP-095', 'new leave type');
    expected('Intended: Round to still unticked; first credit 8 × 5/12 = 3.33. Currently re-ticked Maximum / Day and +4.0 (OI-254): record.');
    us3Only('Advanced Leave Builder (E04).');
    const e = engine('validity');
    await openLP(page);
    // 1. Yearly 8 on 1 Jan, Start of Policy, Effective Months, Round to unticked
    const o = await createAdvanced(page, { name: qaName('LP-095'), code: qaCode('LP-095'), validityFrom: e.validityDate, applicable: { branches: [e.branch] }, periods: [{ accrual: 'Yearly', day: '1', month: 'January', leaves: 8, prorate: 'Start of Policy', prorateBy: 'No. of Effective Months', round: false }] });
    expect(o.msg).toMatch(/Success/i);
    // 2. ✏️ › Edit Entitlement 1 › Advanced
    await searchLP(page, o.name);
    const ed = await rowIcon(page, o.name, 'edit');
    await step(ed, 'Entitlement');
    await ed.locator('div').filter({ hasText: /^Entitlement 1/ }).last().locator('button, svg').first().click();
    await ed.getByText(/^\s*Advanced\s*$/i).last().click();
    const panel = dialog(page);
    const roundOn = await panel.getByRole('checkbox', { name: /Round to/i }).first().isChecked().catch(() => null);
    await page.mouse.click(5, 5).catch(() => {});
    await openLP(page);
    // 3. Ledger
    const lg = await ledger(page, { type: o.name, employee: e.employee, end: D(e.joinDate.getFullYear(), 12, 31) });
    const first = rowsOn(lg, e.joinDate).join(' ');
    actual(`Round to after reopening: ${roundOn}; first credit on ${ledgerDate(e.joinDate)} "${first}" (OI-254).`);
    stillPresent(roundOn === true || /\+4(\.0)?\b/.test(first), 'OI-254 (rounding re-ticked)');
    expect(roundOn).toBe(false);
    manualFigure(e, /\+3\.33/.test(first), 'first credit +3.33');
  });

  test('E2E-LP-096 Rounding modes × units matrix @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-096', 'new leave types (12)');
    expected('Raw 3.3333 → Maximum: Day 4.0, Half 3.5, Quarter 3.5; Minimum: 3.0, 3.0, 3.25; Nearest: 3.0, 3.5, 3.25. Ties round up: Yearly 6 → 2.5 → 3.0; Yearly 5 → 2.0833 → 2.25; Yearly 11 → 4.5833 → 4.5. An employee present the whole year gets the full amount unrounded.');
    us3Only('Advanced Leave Builder (E04).');
    test.setTimeout(90 * 60_000);
    const e = engine('validity');
    const cases = [];
    for (const m of ['Maximum', 'Minimum', 'Nearest']) for (const u of ['Day', 'Half-Day', 'Quarter-Day']) cases.push({ m, u, n: 8 });
    const want = { 'Maximum/Day': 4, 'Maximum/Half-Day': 3.5, 'Maximum/Quarter-Day': 3.5, 'Minimum/Day': 3, 'Minimum/Half-Day': 3, 'Minimum/Quarter-Day': 3.25, 'Nearest/Day': 3, 'Nearest/Half-Day': 3.5, 'Nearest/Quarter-Day': 3.25 };
    cases.push({ m: 'Nearest', u: 'Day', n: 6, w: 3 }, { m: 'Maximum', u: 'Quarter-Day', n: 5, w: 2.25 }, { m: 'Minimum', u: 'Half-Day', n: 11, w: 4.5 });
    const got = [];
    for (const c of cases) {
      // 1. Create — 2. ledger first credit
      await openLP(page);
      const id = `LP-096-${c.m.slice(0, 3)}${c.u.slice(0, 1)}${c.n}`;
      const o = await createAdvanced(page, { name: qaName(id), code: qaCode(id), validityFrom: e.validityDate, applicable: { branches: [e.branch] }, periods: [{ accrual: 'Yearly', day: '1', month: 'January', leaves: c.n, prorate: 'Start of Policy', prorateBy: 'No. of Effective Months', round: [c.m, c.u] }] });
      if (c.n === 8 && c.m === 'Maximum' && c.u === 'Day') saveState(S, { lp096MaxDay: o.name });
      if (c.n === 8 && c.m === 'Minimum' && c.u === 'Quarter-Day') saveState(S, { lp096MinQuarter: o.name });
      const lg = await ledger(page, { type: o.name, employee: e.employee, end: D(e.joinDate.getFullYear(), 12, 31) });
      const first = credits(lg)[0];
      got.push({ id, want: c.w ?? want[`${c.m}/${c.u}`], first });
    }
    actual(`First credits: ${got.map((g) => `${g.id} ${g.first} (want ${g.want})`).join('; ')}.`);
    for (const g of got) manualFigure(e, g.first === g.want, `${g.id}: ${g.first} = ${g.want}`);
  });

  test('E2E-LP-097 Same rounded figure everywhere; Quarter-Day remainder @e2e @org-leave-policy', async ({ page }) => {
    expected('Same rounded figure (4.0 / 3.25) on all three. 0.25 remainder cannot be applied (whole / half days only) — accepted for now.');
    us3Only('Leave Ledger exists on US3 only (E04).');
    const e = engine();
    const maxDay = testData('E2E_LP_096_MAX_DAY_TYPE', 'lp096MaxDay', 'LP-096 Maximum/Day type');
    const minQ = testData('E2E_LP_096_MIN_QUARTER_TYPE', 'lp096MinQuarter', 'LP-096 Minimum/Quarter-Day type');
    const empFirst = (employeeFact('NAME') || '').split(/\s+/)[0];
    test.skip(!process.env.E2E_LP_ENGINE_USER && !(empFirst && new RegExp(`^${esc(empFirst)}`, 'i').test(e.employee)), 'Test data: Leave Balance / Apply Leave are read through the Employee login (the Run-as employee); the engine employee is someone else.');
    const out = [];
    for (const [type, figure] of [[maxDay, '4'], [minQ, '3.25']]) {
      // 1. Ledger, Leave Balance, Apply Leave Available
      await openLP(page);
      const lg = await ledger(page, { type, employee: e.employee });
      const led = ((lg.rows.find((r) => /Current Date/i.test(r)) || '').match(/-?\d+(?:\.\d+)?/g) || []).slice(-1)[0];
      await signIn(page, 'employee');
      const bal = await balanceOf(page, type);
      const apply = new ApplyLeavePage(page);
      await apply.open(); await apply.chooseType(type); await pause(page, 2000);
      const avail = squash(await page.getByText(/Available Leave/i).first().locator('xpath=..').innerText().catch(() => ''));
      out.push({ type, figure, led, bal, avail });
    }
    // 2. Try to apply 3.25 days: the duration offers whole / half days only
    const quarter = await page.getByText(/Quarter/i).count();
    actual(`${JSON.stringify(out)}; quarter-day option on Apply Leave: ${quarter}.`);
    for (const o of out) manualFigure(e, Number(o.led) === Number(o.figure) && o.bal.includes(String(Number(o.figure))) && o.avail.includes(String(Number(o.figure))), `${o.type}: ${o.figure} on ledger, balance, Apply Leave`);
    expect(quarter).toBe(0);
  });

  test('E2E-LP-098 Normal credits are not rounded @e2e @org-leave-policy @negative', async ({ page }) => {
    needsYes('E2E-LP-098', 'new leave type');
    expected('Intended: +0.5 each credit (first credit not cut, not rounded) → 2.5 by Dec. Currently +1.0 each (5.0) and Leave Balance 1.5 / 2 (OI-253): record.');
    us3Only('Advanced Leave Builder (E04).');
    const e = engine('validity');
    await openLP(page);
    // 1. Monthly 0.5 on the 1st, Start of Policy, Maximum / Day
    const o = await createAdvanced(page, { name: qaName('LP-098'), code: qaCode('LP-098'), validityFrom: e.validityDate, applicable: { branches: [e.branch] }, periods: [{ accrual: 'Monthly', day: '1', leaves: 0.5, prorate: 'Start of Policy', round: ['Maximum', 'Day'] }] });
    expect(o.msg).toMatch(/Success/i);
    // 2. Ledger Aug–Dec
    const lg = await ledger(page, { type: o.name, employee: e.employee, start: e.joinDate, end: D(e.joinDate.getFullYear(), 12, 31) });
    const cr = credits(lg);
    actual(`Credits [${cr.join(', ')}] (sum ${cr.reduce((a, b) => a + b, 0)}) (OI-253).`);
    stillPresent(cr.some((c) => c === 1), 'OI-253 (monthly 0.5 credits rounded to 1.0)');
    expect(cr.every((c) => c === 0.5)).toBeTruthy();
    manualFigure(e, cr.reduce((a, b) => a + b, 0) === 2.5, 'total 2.5 by December');
  });

  test('E2E-LP-099 Effective Months on monthly and shorter cycles @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-099', 'new leave type');
    expected('First credit 1.00 (factor 1/1 on cycles ≤ 1 month). Intended: option hidden or warned on such cycles; currently offered without warning (OI-255).');
    us3Only('Advanced Leave Builder (E04).');
    const e = engine('validity');
    e.manualDates = e.join.slice(5) === '10-15';            // this case's worked example: DOJ 15-Oct
    await openLP(page);
    // 1. Monthly 1, Start of Policy, No. of Effective Months
    const f = await openAdvanced(page);
    await step(f, 'Entitlement');
    await f.getByRole('button', { name: /Add Entitlement Period/i }).first().click();
    await pick(f, /^Accrual/i, 'Monthly');
    await tick(f, /Prorate Accrual/i);
    await f.getByText(/^\s*Advanced\s*$/i).last().click();
    const offered = (await optionsOf(dialog(page), /Prorate By/i)).includes('No. of Effective Months');
    const warn = ((await textOf(dialog(page))).match(/[^.]*(warn|not apply|monthly)[^.]*/i) || [''])[0];
    await f.getByRole('button', { name: /close|✕/i }).first().click().catch(() => page.mouse.click(5, 5));
    await openLP(page);
    const o = await createAdvanced(page, { name: qaName('LP-099'), code: qaCode('LP-099'), validityFrom: e.validityDate, applicable: { branches: [e.branch] }, periods: [{ accrual: 'Monthly', day: '1', leaves: 1, prorate: 'Start of Policy', prorateBy: 'No. of Effective Months' }] });
    // 2. Ledger
    const lg = await ledger(page, { type: o.name, employee: e.employee, end: D(e.joinDate.getFullYear(), 12, 31) });
    const first = credits(lg)[0];
    actual(`Effective Months offered on Monthly ${offered}, warning "${warn || 'none'}" (OI-255); "${o.msg}"; first credit ${first}.`);
    stillPresent(offered && !warn, 'OI-255 (Effective Months offered on monthly cycles without warning)');
    manualFigure(e, first === 1, 'first credit 1.00');
    expect(!offered || !!warn).toBeTruthy();
  });

  // ---- end of cases ----
});
