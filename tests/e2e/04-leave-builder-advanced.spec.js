// ------------------------------------------------------------------
// E2E — 04. Organization › Leave Policy — Advanced Leave Builder: wizard, Basic Information, Levels of Approval, Entitlement step (E2E-LP-055…078)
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

test.describe('E2E › Organization › Leave Policy › Advanced Leave Builder: wizard, Basic Information, Levels of Approval, Entitlement step', () => {
  test.slow();

  // ======================= ORG-P-09-T3-M2 Add Leave Policy (Advanced) =======================

  test('E2E-LP-055 Wizard layout and ✕ discards @e2e @org-leave-policy', async ({ page }) => {
    expected('Title "Add Leave Policy"; link Basic Leave Builder; step headers in order Basic Information → Levels of Approval → Entitlement → Applicable to → Restrictions; Next on steps 1–4, Submit on step 5; ✕ discards, reopened form is empty, nothing created.');
    us3Only('Advanced Leave Builder (E04).');
    await openLP(page);
    const before = await footer(page);
    // 1. + Leave Builder › Advanced
    const f = await openAdvanced(page);
    const t = await textOf(f);
    // 2. Footer of each step
    const steps = ['Basic Information', 'Levels of Approval', 'Entitlement', 'Applicable to', 'Restrictions'];
    const pos = steps.map((s) => t.indexOf(s));
    const buttons = [];
    for (const s of steps) {
      await step(f, s);
      buttons.push(`${s}: Next ${await f.getByRole('button', { name: /^Next$/i }).count()}, Submit ${await f.getByRole('button', { name: /^Submit$/i }).count()}`);
    }
    // 3. Type a name; ✕ — 4. Reopen
    await step(f, 'Basic Information');
    const name = qaName('LP-055');
    await fill(f, /^Leave Name/i, name);
    await f.getByRole('button', { name: /close|✕/i }).first().click();
    await pause(page, 1500);
    const g = await openAdvanced(page);
    const value = await field(g, /^Leave Name/i).inputValue().catch(() => '?');
    await g.getByRole('button', { name: /close|✕/i }).first().click();
    const after = await footer(page);
    actual(`"${t.slice(0, 160)}"; header positions ${pos.join(',')}; ${buttons.join('; ')}; reopened Leave Name "${value}"; footer ${before.text} → ${after.text}.`);
    expect(t).toMatch(/Add Leave Policy/i);
    expect(t).toMatch(/Basic Leave Builder/i);
    expect(pos.every((p, i) => p >= 0 && (i === 0 || p > pos[i - 1]))).toBeTruthy();
    for (const b of buttons.slice(0, 4)) expect(b).toMatch(/Next [1-9]/);
    expect(buttons[4]).toMatch(/Submit [1-9]/);
    expect(value).toBe('');
    expect(after.text).toBe(before.text);
  });

  test('E2E-LP-056 Step headers open steps without validation @e2e @org-leave-policy', async ({ page }) => {
    expected('Both steps open although Step 1 is empty (no validation on header navigation).');
    us3Only('Advanced Leave Builder (E04).');
    await openLP(page);
    const f = await openAdvanced(page);
    // 1. Restrictions header
    await step(f, 'Restrictions');
    const r = await textOf(f);
    // 2. Entitlement header
    await step(f, 'Entitlement');
    const e = await textOf(f);
    // 3. ✕
    await f.getByRole('button', { name: /close|✕/i }).first().click();
    actual(`Restrictions opened: ${/Exceed Leave Balance/i.test(r)}; Entitlement opened: ${/Add Entitlement Period/i.test(e)}; required messages ${/This field is required/i.test(r + e)}.`);
    expect(r).toMatch(/Exceed Leave Balance/i);
    expect(e).toMatch(/Add Entitlement Period/i);
  });

  test('E2E-LP-057 Create an Advanced type moving only with Next @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-057', 'new leave type in your organisation (shared branch)');
    expected('Green toast "Leave Policy Added Successfully" (about 5 s); dialog closes; row at the top of the list, Total No Of Leaves "-"; count +1. Saved without opening Exceptions.');
    us3Only('Advanced Leave Builder (E04).');
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await openLP(page);
    const before = await footer(page);
    // 1–5. Basic Information (Paid, Visibility Yes, Validity From 01-Jan) › Levels off › Monthly 1 on Day 1, Reset Yearly 1 January, CF 0, Max Balance 2 › Applicable to › Restrictions defaults › Submit
    const o = await createAdvanced(page, {
      name: qaName('LP-057'), code: qaCode('LP-057'), type: 'Paid', visibility: 'Yes', validityFrom: D(YEAR, 1, 1),
      periods: [{ after: 0, afterUnit: 'Day(s)', from: 'Date of Joining', accrual: 'Monthly', day: '1', leaves: 1, resetDay: '1', resetMonth: 'January', cfMode: 'Percentage', cfCount: 0, maxBalance: 2 }],
    });
    if (/Success/i.test(o.msg)) saveState(S, { advancedType: o.name, advancedCreatedAt: Date.now() });
    const open = await dialog(page).isVisible().catch(() => false);
    const top = (await tableRows(page))[0] || '';
    const after = await footer(page);
    actual(`Toast "${o.msg}"; dialog open ${open}; top row "${top}"; footer ${before.text} → ${after.text}.`);
    expect(o.msg).toMatch(/Leave Policy Added Successfully/i);
    expect(open).toBeFalsy();
    expect(top).toContain(o.name);
    expect(top).toMatch(/\s-(\s|$)/);
    expect(after.total).toBe(before.total + 1);
  });

  test('E2E-LP-058 New Advanced type reaches the employee at once @e2e @org-leave-policy', async ({ page }) => {
    expected('Intended: type present at once with Opening Balance 2 plus credits since 1 Jan. Currently it can take 20–30 min or show 0 (OI-275): record times and figures.');
    us3Only('Advanced Leave Builder (E04).');
    const type = testData('E2E_LP_ADVANCED_TYPE', 'advancedType', 'E2E-LP-057 just submitted');
    const credited = new Date().getMonth() + 1;            // credits on the 1st, January … this month
    // 1. Immediately as the Run-as employee: Leave Balance and Apply Leave
    await signIn(page, 'employee');
    const b1 = await balanceOf(page, type);
    const o1 = (await offeredTypes(page)).includes(type);
    // 2. Re-check after 1 min
    await page.waitForTimeout(60_000);
    const b2 = await balanceOf(page, type);
    const o2 = (await offeredTypes(page)).includes(type);
    const since = readState(S).advancedCreatedAt ? Math.round((Date.now() - readState(S).advancedCreatedAt) / 60_000) : '?';
    actual(`${since} min after creation: balance "${b1 || 'absent'}", offered ${o1}; +1 min: "${b2 || 'absent'}", offered ${o2}. Intended figure: opening 2 + ${credited} monthly credit(s) (OI-275).`);
    stillPresent(!b1 || /\b0(\.0)?\b/.test(b1), 'OI-275 (new Advanced type late or 0)');
    expect(b1).not.toBe('');
    expect(o1).toBeTruthy();
    expect(b1).not.toMatch(new RegExp(`${esc(type)}\\D*0(\\.0)?\\b`));
  });

  test('E2E-LP-059 Submit after moving by step headers @e2e @org-leave-policy @negative', async ({ page }) => {
    needsYes('E2E-LP-059', 'may create a type');
    expected('Intended: either the type is created, or a message names the uncommitted step / field. Currently Submit fails silently (about 28 s, dialog open, nothing created) (OI-225): record.');
    us3Only('Advanced Leave Builder (E04).');
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await openLP(page);
    const name = qaName('LP-059');
    // 1. Fill every step, moving only by the headers
    const f = await openAdvanced(page);
    await fill(f, /^Leave Name/i, name); await fill(f, /^Leave Code/i, qaCode('LP-059'));
    await pick(f, /Employee Visibility/i, 'Yes').catch(() => {});
    await fill(f, /^Description/i, 'QA Auto'); await pickIn(f, /Validity From/i, D(YEAR, 1, 1));
    await step(f, 'Entitlement');
    await addPeriod(f, { accrual: 'Monthly', day: '1', leaves: 1, maxBalance: 2 });
    await step(f, 'Applicable to');
    await fillApplicable(f);
    await step(f, 'Restrictions');
    // 2. Submit — 3. wait 30 s; search
    const msg = await clickRead(f, /^Submit$/i, 30_000);
    const open = await dialog(page).isVisible().catch(() => false);
    const named = open ? (await textOf(dialog(page))).match(/[^.]*(step|required|Basic Information|Entitlement|Applicable)[^.]*/i) : null;
    if (open) await dialog(page).getByRole('button', { name: /close|✕/i }).first().click().catch(() => {});
    const rows = (await searchLP(page, name)).filter((r) => r.includes(name));
    if (rows.length) created(name, 'Advanced leave type');
    actual(`Message "${msg || 'none'}"; dialog open ${open}; named step/field "${named ? named[0] : 'none'}"; created ${rows.length} (OI-225).`);
    stillPresent(!rows.length && !msg && !named, 'OI-225 (Submit fails silently)');
    expect(rows.length > 0 || !!named || /required|step/i.test(msg)).toBeTruthy();
  });

  test('E2E-LP-060 Opening Entitlement keeps Applicable to choices @e2e @org-leave-policy @negative', async ({ page }) => {
    expected('Intended: choices kept in both round trips. Currently the Entitlement round trip clears every Applicable to selection without warning; the Restrictions round trip keeps them (OI-227).');
    us3Only('Advanced Leave Builder (E04).');
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await openLP(page);
    const f = await openAdvanced(page);
    // 1. Fill Applicable to
    await step(f, 'Applicable to');
    await fillApplicable(f);
    const chosen = async () => { const t = await textOf(f); return ['All', 'Married', BRANCH()].filter((x) => t.includes(x)).length; };
    const c0 = await chosen();
    // 2. Entitlement, then Applicable to
    await step(f, 'Entitlement'); await step(f, 'Applicable to');
    const c1 = await chosen();
    // 3. Restrictions, then Applicable to
    await fillApplicable(f);
    await step(f, 'Restrictions'); await step(f, 'Applicable to');
    const c2 = await chosen();
    // 4. ✕
    await f.getByRole('button', { name: /close|✕/i }).first().click();
    actual(`Chosen values visible: after fill ${c0}, after Entitlement round trip ${c1}, after Restrictions round trip ${c2} (OI-227).`);
    stillPresent(c1 < c0, 'OI-227 (Entitlement round trip clears Applicable to)');
    expect(c1).toBe(c0);
    expect(c2).toBe(c0);
  });

  test('E2E-LP-061 Drop-down behaviour inside the wizard @e2e @org-leave-policy', async ({ page }) => {
    expected('Re-choosing the current value should keep it (currently clears to placeholder: record). Lists near the bottom open upward; the end of the Reset list must be reachable (currently only via search: record). Chips push the form down. Nothing saved.');
    us3Only('Advanced Leave Builder (E04).');
    await openLP(page);
    const f = await openAdvanced(page);
    await step(f, 'Entitlement');
    await f.getByRole('button', { name: /Add Entitlement Period/i }).first().click();
    await page.waitForTimeout(800);
    // 1. Accrual Monthly, then Monthly again
    await pick(f, /^Accrual/i, 'Monthly');
    await pick(f, /^Accrual/i, 'Monthly');
    const accrual = squash(await ctl(f, /^Accrual/i).innerText().catch(() => ''));
    // 2. Reset list near the bottom: opens upward? last item reachable?
    const reset = ctl(f, /^Reset/i);
    const rb = await reset.boundingBox();
    await reset.click(); await page.waitForTimeout(600);
    const lb = await optionList(page).first().boundingBox();
    await optionList(page).last().scrollIntoViewIfNeeded().catch(() => {});
    const lastVisible = await optionList(page).last().isVisible().catch(() => false);
    await closeList(f, /^Reset/i);
    // 3. Several Marital Status chips push the form down (Applicable to)
    await f.getByRole('button', { name: /^Cancel$/i }).last().click().catch(() => {});
    await step(f, 'Applicable to');
    const below = f.locator('label').filter({ hasText: /^Branch/i }).first();
    const y0 = (await below.boundingBox())?.y;
    await pick(f, /Marital Status/i, MARITAL);
    const y1 = (await below.boundingBox())?.y;
    // 4. ✕
    await f.getByRole('button', { name: /close|✕/i }).first().click();
    actual(`Accrual after re-choosing Monthly "${accrual}"; Reset control y ${rb?.y}, list y ${lb?.y} (upward ${lb && rb ? lb.y < rb.y : '?'}); last Reset item visible ${lastVisible}; Branch label y ${y0} → ${y1}.`);
    stillPresent(!/Monthly/.test(accrual), 'clears to placeholder when re-choosing the same value');
    expect(accrual).toMatch(/Monthly/);
    expect(lastVisible).toBeTruthy();
    expect(y1).toBeGreaterThan(y0);
  });

  // ======================= ORG-P-09-T3-W1 Basic Information =======================

  test('E2E-LP-062 Basic Information fields, defaults and options @e2e @org-leave-policy', async ({ page }) => {
    expected('Leave Name*, Leave Code*, Type* (Paid, Unpaid, Optional Holiday; default Paid), Employee Visibility* (Yes / No; default No), Remote Attendance (off), Balance Based on * (Fixed Entitlement only, selected), Unit* (Days, Hours; default Days), Description* ("Enter description"), Validity From*, Validity To (blank = never expires), Next.');
    us3Only('Advanced Leave Builder (E04).');
    await openLP(page);
    const f = await openAdvanced(page);
    // 1. Every field
    const labels = (await f.locator('label').allInnerTexts()).map(squash).join(' | ');
    const t = await textOf(f);
    // 2. Type, Employee Visibility — 3. Balance Based on and Unit radios
    const typeOpts = await optionsOf(f, /^Type/i);
    const visOpts = await optionsOf(f, /Employee Visibility/i);
    const radios = await f.getByRole('radio').evaluateAll((r) => r.map((x) => `${x.getAttribute('value') || x.id}:${x.getAttribute('aria-checked') || x.checked}`));
    const desc = await field(f, /^Description/i).getAttribute('placeholder').catch(() => '');
    const validityTo = await textOf(f.locator('label').filter({ hasText: /Validity To/i }).first().locator('xpath=following::button[1]'));
    const nextBtn = await f.getByRole('button', { name: /^Next$/i }).count();
    // 4. ✕
    await f.getByRole('button', { name: /close|✕/i }).first().click();
    expect(nextBtn).toBeGreaterThan(0);
    actual(`Labels: ${labels}; Type [${typeOpts.join(', ')}]; Visibility [${visOpts.join(', ')}]; radios [${radios.join(', ')}]; Description placeholder "${desc}"; Validity To "${validityTo}".`);
    for (const l of ['Leave Name', 'Leave Code', 'Type', 'Employee Visibility', 'Balance Based on', 'Unit', 'Description', 'Validity From']) expect(labels).toMatch(new RegExp(`${l}\\s*\\*`, 'i'));
    expect(labels).toMatch(/Remote Attendance/i);
    expect(labels).toMatch(/Validity To(?!\s*\*)/i);
    expect(typeOpts).toEqual(['Paid', 'Unpaid', 'Optional Holiday']);
    expect(visOpts).toEqual(['Yes', 'No']);
    expect(t).toMatch(/Type\s*\*?\s*Paid/i);
    expect(t).toMatch(/Employee Visibility\s*\*?\s*No/i);
    expect(t).toMatch(/Fixed Entitlement/i);
    expect(t).toMatch(/Days/); expect(t).toMatch(/Hours/);
    expect(desc).toBe('Enter description');
    expect(validityTo).not.toMatch(/\d/);
  });

  test('E2E-LP-063 Next with required fields empty @e2e @org-leave-policy @negative', async ({ page }) => {
    expected('Leave Name, Leave Code, Description, Validity From flagged (red border + icon) with "This field is required" (intended visible; currently only on hover). After correction the flags clear (currently red styling stays though Next advances): record. Pre-filled Type / Visibility / Balance Based on / Unit not flagged.');
    us3Only('Advanced Leave Builder (E04).');
    await openLP(page);
    const f = await openAdvanced(page);
    // 1. Next
    await next(f);
    const red1 = await redFields(f);
    const visibleMsgs = await f.getByText(/This field is required/i).evaluateAll((e) => e.filter((x) => x.offsetParent !== null).length);
    // 2. Hover a flagged field
    await field(f, /^Leave Name/i).hover();
    await page.waitForTimeout(600);
    const onHover = await page.getByText(/This field is required/i).count();
    // 3. Fill Description and Validity From; Next
    await fill(f, /^Description/i, 'QA Auto');
    await pickIn(f, /Validity From/i, D(YEAR, 1, 1));
    await fill(f, /^Leave Name/i, qaName('LP-063')); await fill(f, /^Leave Code/i, qaCode('LP-063'));
    await next(f);
    const red2 = await redFields(f);
    const advanced = /Levels of Approval/i.test(await textOf(f));
    await f.getByRole('button', { name: /close|✕/i }).first().click();
    actual(`After empty Next: red fields ${red1}, visible messages ${visibleMsgs}, on hover ${onHover}; after correction red ${red2}, advanced ${advanced}.`);
    expect(red1).toBe(4);
    stillPresent(visibleMsgs === 0 && onHover > 0, 'message shown only on hover');
    expect(visibleMsgs).toBeGreaterThanOrEqual(4);
    expect(red2).toBe(0);
  });

  test('E2E-LP-064 Duplicate name / code on Basic Information @e2e @org-leave-policy @negative', async ({ page }) => {
    needsYes('E2E-LP-064', 'may create types');
    expected('"A leave type with this name already exists." / "A leave type with this code already exists." shown on Basic Information; nothing created (OI-223).');
    us3Only('Advanced Leave Builder (E04).');
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await openLP(page);
    const before = await footer(page);
    // 1. "SICK LEAVE", new code
    const a = await createAdvanced(page, { name: 'SICK LEAVE', code: qaCode('LP-064') });
    const ta = await textOf(dialog(page));
    if (await dialog(page).isVisible().catch(() => false)) await dialog(page).getByRole('button', { name: /close|✕/i }).first().click();
    // 2. New name, existing code in other case (cl1)
    const name = qaName('LP-064');
    const b = await createAdvanced(page, { name, code: 'cl1' });
    const tb = await textOf(dialog(page));
    if (await dialog(page).isVisible().catch(() => false)) await dialog(page).getByRole('button', { name: /close|✕/i }).first().click();
    const after = await footer(page);
    actual(`Name: "${a.msg || 'none'}"; code: "${b.msg || 'none'}"; footer ${before.text} → ${after.text} (OI-223).`);
    expect(`${a.msg} ${ta}`).toMatch(/A leave type with this name already exists\./i);
    expect(`${b.msg} ${tb}`).toMatch(/A leave type with this code already exists\./i);
    expect(after.total).toBe(before.total);
  });

  test('E2E-LP-065 Validity To before / equal to Validity From @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-065', 'new leave type (step 2)');
    expected('Before: refused with a message (text to be completed, OI-261). Equal: accepted — a one-day leave type.');
    us3Only('Advanced Leave Builder (E04).');
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await openLP(page);
    // 1. From 10-Dec, To 09-Dec
    const bad = await createAdvanced(page, { name: qaName('LP-065x'), code: qaCode('LP-065x'), validityFrom: D(YEAR, 12, 10), validityTo: D(YEAR, 12, 9) });
    const tb = await textOf(dialog(page));
    if (await dialog(page).isVisible().catch(() => false)) await dialog(page).getByRole('button', { name: /close|✕/i }).first().click();
    // 2. To = From
    const ok = await createAdvanced(page, { name: qaName('LP-065'), code: qaCode('LP-065'), validityFrom: D(YEAR, 12, 10), validityTo: D(YEAR, 12, 10) });
    actual(`To before From: "${bad.msg || 'none'}" / "${(tb.match(/[^.]*Validity[^.]*/i) || ['no inline message'])[0]}" (OI-261); To = From: "${ok.msg}".`);
    expect(bad.msg).not.toMatch(/Success/i);
    expect(`${bad.msg} ${tb}`).toMatch(/Validity|before|after|greater|invalid/i);
    expect(ok.msg).toMatch(/Success/i);
  });

  test('E2E-LP-066 Validity From in the future @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-066', 'new leave type');
    expected('Not offered before Validity From; no credit before it; first credit / opening balance on Validity From in the ledger.');
    us3Only('Advanced Leave Builder (E04).');
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await openLP(page);
    const from = addDays(today(), 30);
    // 1. As LP-057 with Validity From = today + 30
    const o = await createAdvanced(page, { name: qaName('LP-066'), code: qaCode('LP-066'), validityFrom: from });
    expect(o.msg).toMatch(/Success/i);
    saveState(S, { futureType: o.name });
    // 3. Ledger projection to that date (and beyond)
    const lg = await ledger(page, { type: o.name, end: addDays(from, 40) });
    const credited = lg.rows.filter((r) => /Accrual|Opening/i.test(r));
    const first = credited[0] || '';
    // 2. As the Run-as employee: Apply Leave
    await signIn(page, 'employee');
    const offered = (await offeredTypes(page)).includes(o.name);
    actual(`Offered now ${offered}; first credit row "${first}" (Validity From ${ledgerDate(from)}).`);
    expect(offered).toBeFalsy();
    expect(first).toContain(ledgerDate(from));
  });

  test('E2E-LP-067 Validity To ends the type @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-067', 'Time Machine + new leave type');
    expected('At End of Day on Validity To the balance lapses (ledger row); request after it refused "This leave type expired on {date}."; type gone from Apply Leave but kept on Leave Balance and ledger; leave beyond a moved Validity To cancelled (days returned then lapsed). Not observed (OI-261).');
    us3Only('Advanced Leave Builder and Time Machine (E04).');
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    test.setTimeout(60 * 60_000);
    await openLP(page);
    const to = addDays(today(), 2);
    const o = await createAdvanced(page, { name: qaName('LP-067'), code: qaCode('LP-067'), validityTo: to });
    expect(o.msg).toMatch(/Success/i);
    // 1. Time-travel past Validity To — 2. apply for a date after it — 3. Leave Balance and ledger
    let msg = ''; let offered = []; let bal = '';
    await withTravel(page, addDays(to, 2), async () => {
      try {
        await signIn(page, 'employee');
        await page.waitForTimeout(8 * 60_000);       // credits / lapses appear ~8 min after a travel (SET-BR-007)
        offered = await offeredTypes(page);
        msg = offered.includes(o.name) ? await applyLeave(page, o.name, weekday(addDays(to, 3))) : 'not offered';
        bal = await balanceOf(page, o.name);
      } finally { await signIn(page, 'admin'); }
    });
    await openLP(page);
    const lg = await ledger(page, { type: o.name, end: addDays(to, 10) });
    const lapse = lg.rows.filter((r) => r.includes(ledgerDate(to)) && /Laps|Expir/i.test(r));
    // 4. Moving Validity To earlier than an approved future leave: not automated here (needs an approved leave) — recorded
    actual(`After Validity To: offered ${offered.includes(o.name)}, apply → "${msg}", balance "${bal}", lapse row ${lapse.join(' / ') || 'none'} (OI-261). Step 4 recorded as not run.`);
    expect(lapse.length).toBeGreaterThan(0);
    expect(offered).not.toContain(o.name);
    expect(bal).not.toBe('');
  });

  test('E2E-LP-068 Type Unpaid follows the same leave rules @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-068', 'new leave type + application');
    expected('Credits, balance and restrictions identical to a Paid type; days only marked unpaid for payroll (DEP-168; record where visible).');
    us3Only('Advanced Leave Builder (E04).');
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    const paid = testData('E2E_LP_ADVANCED_TYPE', 'advancedType', 'E2E-LP-057 (Paid) to compare with');
    await openLP(page);
    // 1. As LP-057 with Type Unpaid
    const o = await createAdvanced(page, { name: qaName('LP-068'), code: qaCode('LP-068'), type: 'Unpaid' });
    expect(o.msg).toMatch(/Success/i);
    // 2. Compare credits with LP-057
    const lu = await ledger(page, { type: o.name, end: D(YEAR, 12, 31) });
    await openLP(page);
    const lp = await ledger(page, { type: paid, end: D(YEAR, 12, 31) });
    // 3. Apply 1 day
    await signIn(page, 'employee');
    const msg = await applyLeave(page, o.name, weekday(addDays(today(), 25)));
    actual(`Unpaid credits [${credits(lu).join(', ')}] vs Paid [${credits(lp).join(', ')}]; apply 1 day → "${msg}". Payroll marking: record where visible (DEP-168).`);
    expect(credits(lu)).toEqual(credits(lp));
    expect(msg).toMatch(/submitted|Success/i);
  });

  test('E2E-LP-069 Type Optional Holiday only on optional-holiday dates @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-069', 'new leave type');
    expected('Optional-holiday date accepted; other dates refused; no extra setting needed.');
    us3Only('Advanced Leave Builder (E04).');
    const oh = new Date(`${testData('E2E_LP_OPTIONAL_HOLIDAY', null, 'an optional holiday date (YYYY-MM-DD) on the Run-as employee\'s branch Holiday Policy')}T00:00:00`);
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await openLP(page);
    // 1. Type Optional Holiday
    const o = await createAdvanced(page, { name: qaName('LP-069'), code: qaCode('LP-069'), type: 'Optional Holiday' });
    expect(o.msg).toMatch(/Success/i);
    await page.waitForTimeout(60_000);
    // 2. Apply on the optional holiday — 3. on an ordinary workday
    await signIn(page, 'employee');
    const onHoliday = await applyLeave(page, o.name, oh);
    const ordinary = await applyLeave(page, o.name, weekday(addDays(oh, 1)));
    actual(`On optional holiday → "${onHoliday}"; ordinary workday → "${ordinary}".`);
    expect(onHoliday).toMatch(/submitted|Success/i);
    expect(ordinary).not.toMatch(/submitted|Success/i);
  });

  test('E2E-LP-070 Employee Visibility No on an Advanced type @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-070', 'new leave type');
    expected('Hidden from the Run-as employee; administrator sees it and can apply for the employee (OI-228).');
    us3Only('Advanced Leave Builder (E04).');
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await openLP(page);
    // 1. Visibility No
    const o = await createAdvanced(page, { name: qaName('LP-070'), code: qaCode('LP-070'), visibility: 'No' });
    expect(o.msg).toMatch(/Success/i);
    await page.waitForTimeout(60_000);
    // 2. As the Run-as employee: Apply Leave, Leave Balance
    await signIn(page, 'employee');
    const offered = (await offeredTypes(page)).includes(o.name);
    const bal = await balanceOf(page, o.name);
    // 3. As Admin: apply on the employee's behalf
    await signIn(page, 'admin');
    const apply = new ApplyLeavePage(page);
    await apply.open();
    await pickSearch(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /Employee/i, FIRST(), EMP_NAME()).catch(() => {});
    await apply.leaveType.click();
    await pause(page, 1500);
    const adminOffered = (await optionList(page).allInnerTexts()).map(squash).includes(o.name);
    actual(`Run-as employee: offered ${offered}, balance "${bal || 'absent'}"; Admin for employee: offered ${adminOffered} (OI-228).`);
    expect(offered).toBeFalsy();
    expect(bal).toBe('');
    expect(adminOffered).toBeTruthy();
  });

  test('E2E-LP-071 Remote Attendance on an Advanced type @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-071', 'new leave type');
    expected('Check-in from mobile and web allowed for employees on this type (Confirmed intended): record.');
    us3Only('Advanced Leave Builder (E04).');
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await openLP(page);
    // 1. Remote Attendance on
    const o = await createAdvanced(page, { name: qaName('LP-071'), code: qaCode('LP-071'), remote: true });
    expect(o.msg).toMatch(/Success/i);
    await page.waitForTimeout(60_000);
    // 2. The Run-as employee on approved leave of it: web check-in
    await signIn(page, 'employee');
    const applied = await applyLeave(page, o.name, today());
    await signIn(page, 'admin');
    await openMenu(page, 'Leave', 'Leave Status', '/app/leave/leavestatus');
    await page.getByRole('button', { name: 'Switch to Admin View' }).click().catch(() => {});
    await page.locator('tbody tr').filter({ hasText: o.name }).first().getByRole('button', { name: /Approve/i }).first().click().catch(() => {});
    await page.getByRole('button', { name: /^(Approve|Confirm|Yes)$/i }).last().click().catch(() => {});
    await signIn(page, 'employee');
    await openMenu(page, 'Attendance', 'Attendance', '/app/attendance').catch(() => {});
    const enabled = await page.getByRole('button', { name: /Check ?In/i }).first().isEnabled().catch(() => false);
    actual(`Applied "${applied}"; web Check In enabled on the leave day: ${enabled}.`);
    expect(enabled).toBeTruthy();
  });

  test('E2E-LP-072 Unit Hours @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-072', 'new leave type');
    expected('Record how amounts are entered, credited and deducted in hours (to be completed, OI-281); earlier builds offered Days only.');
    us3Only('Advanced Leave Builder (E04).');
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await openLP(page);
    // 1. Unit Hours, Monthly 8
    const o = await createAdvanced(page, { name: qaName('LP-072'), code: qaCode('LP-072'), unit: 'Hours', periods: [{ accrual: 'Monthly', day: '1', leaves: 8, maxBalance: 0 }] });
    // 2. Ledger, Leave Balance, Apply Leave
    const lg = /Success/i.test(o.msg) ? await ledger(page, { type: o.name }) : { rows: [] };
    await signIn(page, 'employee');
    const bal = await balanceOf(page, o.name);
    const apply = new ApplyLeavePage(page);
    await apply.open();
    await apply.chooseType(o.name).catch(() => {});
    const applyText = squash(await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).slice(0, 300);
    actual(`Create "${o.msg}"; ledger rows ${lg.rows.slice(0, 4).join(' / ')}; balance "${bal}"; Apply Leave "${applyText}" (OI-281: record).`);
    expect(o.msg).toMatch(/Success/i);
  });

  // ======================= ORG-P-09-T3-W2 Levels of Approval =======================

  test('E2E-LP-073 Levels of Approval switch and locked levels @e2e @org-leave-policy', async ({ page }) => {
    expected('Switch off on first open, Levels* hidden. On: Levels* with HR and Supervisor ticked and greyed, cannot be cleared; no PR, Auto Approval or day-band rules. Off hides Levels*. Next opens Entitlement; no message.');
    await openLP(page);
    const f = await openAdvanced(page);
    // 1. Read the step
    await step(f, 'Levels of Approval');
    const sw = f.getByRole('switch').filter({ hasNot: f.getByText(/Bulk/) }).last();
    const s0 = await sw.getAttribute('aria-checked');
    const levels0 = await f.getByText(/^\s*Levels\s*\*?\s*$/).count();
    // 2. On
    await sw.click(); await page.waitForTimeout(600);
    const t = await textOf(f);
    // 3. Try to untick HR and Supervisor
    const hr = f.getByRole('checkbox', { name: /HR/ }).first(); const sup = f.getByRole('checkbox', { name: /Supervisor/i }).first();
    await hr.click({ force: true }).catch(() => {}); await sup.click({ force: true }).catch(() => {});
    const hrOn = await hr.isChecked().catch(() => null); const supOn = await sup.isChecked().catch(() => null);
    const hrDis = await hr.isDisabled().catch(() => null);
    // 4. Off
    await sw.click(); await page.waitForTimeout(600);
    const levels2 = await f.getByText(/^\s*Levels\s*\*?\s*$/).count();
    // 5. Next
    const mark = await startToasts(page);
    await next(f);
    const msgs = await toastTexts(page, mark, 3000);
    const ent = /Add Entitlement Period/i.test(await textOf(f));
    await f.getByRole('button', { name: /close|✕/i }).first().click();
    actual(`Switch first ${s0}, Levels shown ${levels0}; on: "${t.slice(0, 200)}"; HR ${hrOn} (disabled ${hrDis}), Supervisor ${supOn}; off → Levels shown ${levels2}; Next → Entitlement ${ent}, message "${msgs || 'none'}".`);
    expect(s0).not.toBe('true');
    expect(levels0).toBe(0);
    expect(t).toMatch(/Levels\s*\*/);
    expect(hrOn).toBe(true); expect(supOn).toBe(true); expect(hrDis).toBe(true);
    expect(t).not.toMatch(/Auto Approval|Person Responsible|\bPR\b/i);
    expect(levels2).toBe(0);
    expect(ent).toBeTruthy();
    expect(msgs).toBe('');
  });

  test('E2E-LP-074 Approval routing with levels on and off @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-074', '2 new leave types + applications');
    expected('On: request goes to Supervisor (= Reporting Manager) and HR. Off and the order of levels: to be completed (OI-279): record routing.');
    us3Only('Advanced Leave Builder (E04).');
    const rm = testData('E2E_LP_REPORTING_MANAGER', null, 'name of the Run-as employee\'s Reporting Manager');
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await openLP(page);
    // 1. LP-074A levels on, LP-074B levels off
    const A = await createAdvanced(page, { name: qaName('LP-074A'), code: qaCode('LP-074A'), levels: true });
    const B = await createAdvanced(page, { name: qaName('LP-074B'), code: qaCode('LP-074B') });
    await page.waitForTimeout(60_000);
    // 2. The Run-as employee applies 1 day of each
    await signIn(page, 'employee');
    const ma = await applyLeave(page, A.name, weekday(addDays(today(), 30)));
    const mb = await applyLeave(page, B.name, weekday(addDays(today(), 32)));
    // 3. Leave Status (Admin = HR today); approver columns
    await signIn(page, 'admin');
    await openMenu(page, 'Leave', 'Leave Status', '/app/leave/leavestatus');
    await page.getByRole('button', { name: 'Switch to Admin View' }).click().catch(() => {});
    await pause(page, 3000);
    const rows = await tableRows(page);
    const ra = rows.find((r) => r.includes(A.name)) || ''; const rb = rows.find((r) => r.includes(B.name)) || '';
    actual(`Created ${A.msg} / ${B.msg}; applied ${ma} / ${mb}; on: "${ra}"; off: "${rb}" (OI-279: record).`);
    expect(ra).toContain(rm);
    expect(ra).toMatch(/HR/i);
  });

  // ======================= ORG-P-09-T3-W3 Entitlement =======================

  test('E2E-LP-075 Empty Entitlement step and Next without a period @e2e @org-leave-policy @negative', async ({ page }) => {
    expected('Only + Add Entitlement Period shown. Next does not advance; intended: a message says a period is required; currently nothing shown (OI-235).');
    us3Only('Advanced Leave Builder (E04).');
    await openLP(page);
    const f = await openAdvanced(page);
    // 1. Read the step
    await step(f, 'Entitlement');
    const t = await textOf(f);
    const buttons = (await f.getByRole('button').allInnerTexts()).map(squash).filter(Boolean);
    // 2. Next
    const mark = await startToasts(page);
    await next(f);
    const msg = await toastTexts(page, mark, 5000);
    const stayed = /Add Entitlement Period/i.test(await textOf(f));
    const inline = ((await textOf(f)).match(/[^.]*period[^.]*required[^.]*/i) || [''])[0];
    await f.getByRole('button', { name: /close|✕/i }).first().click();
    actual(`Step "${t.slice(0, 120)}"; buttons [${buttons.join(', ')}]; after Next stayed ${stayed}, message "${msg || inline || 'none'}" (OI-235).`);
    expect(t).toMatch(/Add Entitlement Period/i);
    expect(t).not.toMatch(/Entitlement 1/i);
    expect(stayed).toBeTruthy();
    stillPresent(!msg && !inline, 'OI-235 (no message when Next without a period)');
    expect(`${msg} ${inline}`).toMatch(/period|required/i);
  });

  test('E2E-LP-076 Save a period, edit and remove the card @e2e @org-leave-policy', async ({ page }) => {
    expected('Card "Entitlement 1 · Effective After 0 Day(s) from Date of Joining" with ✏️ and 🗑️; Add Another Entitlement Period appears. ✏️ reopens with saved values; Cancel keeps them. 🗑️ removes the card (behaviour OI-201: record). Nothing in the list (type is created only at Submit).');
    us3Only('Advanced Leave Builder (E04).');
    await openLP(page);
    const before = await footer(page);
    const f = await openAdvanced(page);
    await step(f, 'Entitlement');
    // 1. + Add Entitlement Period; fill; Save — 2. the card
    await addPeriod(f, { after: 0, afterUnit: 'Day(s)', from: 'Date of Joining', accrual: 'Monthly', day: '1', leaves: 1, maxBalance: 2 });
    const card = await textOf(f);
    const another = await f.getByRole('button', { name: /Add Another Entitlement Period/i }).count();
    const cardBox = f.locator('div').filter({ hasText: /^Entitlement 1/ }).last();
    // 3. ✏️; change No.of Leaves; Cancel
    await cardBox.locator('button, svg').first().click();
    await page.waitForTimeout(800);
    const saved = await field(f, /No.? ?of Leaves/i).inputValue();
    await fill(f, /No.? ?of Leaves/i, '5');
    await f.getByRole('button', { name: /^Cancel$/i }).last().click();
    // 4. ✏️; Save
    await cardBox.locator('button, svg').first().click();
    await page.waitForTimeout(800);
    const kept = await field(f, /No.? ?of Leaves/i).inputValue();
    await f.getByRole('button', { name: /^Save$/i }).last().click();
    // 5. Add Another; Cancel
    await f.getByRole('button', { name: /Add Another Entitlement Period/i }).first().click();
    await f.getByRole('button', { name: /^Cancel$/i }).last().click();
    // 6. 🗑️ on the card
    await cardBox.locator('button, svg').last().click();
    await page.waitForTimeout(800);
    const removed = !(await f.getByText(/Entitlement 1/i).count());
    // 7. ✕ the wizard
    await f.getByRole('button', { name: /close|✕/i }).first().click();
    const after = await footer(page);
    actual(`Card "${(card.match(/Entitlement 1.{0,80}/) || ['none'])[0]}"; Add Another ${another}; saved No.of Leaves ${saved}, after Cancel ${kept}; card removed ${removed} (OI-201); footer ${before.text} → ${after.text}.`);
    expect(card).toMatch(/Entitlement 1.*Effective After 0 Day\(s\) from Date of Joining/i);
    expect(another).toBeGreaterThan(0);
    expect(saved).toBe('1');
    expect(kept).toBe('1');
    expect(removed).toBeTruthy();
    expect(after.text).toBe(before.text);
  });

  test('E2E-LP-077 At most 20 entitlement periods @e2e @org-leave-policy', async ({ page }) => {
    expected('21st refused with a message (text unknown, OI-236): record.');
    us3Only('Advanced Leave Builder (E04).');
    test.setTimeout(30 * 60_000);
    await openLP(page);
    const f = await openAdvanced(page);
    await step(f, 'Entitlement');
    // 1. 20 periods, Effective After 0…19 Year(s)
    for (let i = 0; i < 20; i++) await addPeriod(f, { after: i, afterUnit: 'Year(s)', accrual: 'Yearly', day: '1', month: 'January', leaves: 1 }, i);
    const cards = await f.getByText(/^Entitlement \d+/).count();
    // 2. 21st
    const mark = await startToasts(page);
    await f.getByRole('button', { name: /Add Another Entitlement Period/i }).first().click().catch(() => {});
    const msg = await toastTexts(page, mark, 5000);
    const t = await textOf(f);
    // 3. ✕
    await f.getByRole('button', { name: /close|✕/i }).first().click();
    actual(`Cards saved ${cards}; 21st → message "${msg || (t.match(/[^.]*(20|maximum|limit)[^.]*/i) || ['none'])[0]}" (OI-236).`);
    expect(cards).toBe(20);
    expect(`${msg} ${t}`).toMatch(/20|maximum|limit|cannot/i);
  });

  test('E2E-LP-078 Periods may not overlap in Effective After @e2e @org-leave-policy @negative', async ({ page }) => {
    expected('Same Effective After refused (message unknown, OI-237); different value (6 Month(s)) accepted.');
    us3Only('Advanced Leave Builder (E04).');
    await openLP(page);
    const f = await openAdvanced(page);
    await step(f, 'Entitlement');
    await addPeriod(f, { after: 0, afterUnit: 'Day(s)', from: 'Date of Joining' });
    // 1. Another 0 Day(s) from DOJ; Save
    const mark = await startToasts(page);
    await addPeriod(f, { after: 0, afterUnit: 'Day(s)', from: 'Date of Joining' }, 1);
    const msg = await toastTexts(page, mark, 5000);
    const cards1 = await f.getByText(/^Entitlement \d+/).count();
    const t = await textOf(f);
    // 2. Change to 6 Month(s); Save
    await fill(f, /^Count/i, '6').catch(() => {});
    await pick(f, /^Unit/i, 'Month(s)').catch(() => {});
    await f.getByRole('button', { name: /^Save$/i }).last().click().catch(() => {});
    await pause(page, 1000);
    const cards2 = await f.getByText(/^Entitlement \d+/).count();
    // 3. ✕
    await f.getByRole('button', { name: /close|✕/i }).first().click();
    actual(`Duplicate 0 Day(s): message "${msg || (t.match(/[^.]*(overlap|same|exists)[^.]*/i) || ['none'])[0]}", cards ${cards1} (OI-237); 6 Month(s): cards ${cards2}.`);
    expect(cards1).toBe(1);
    expect(cards2).toBe(2);
  });

  // ---- end of cases ----
});
