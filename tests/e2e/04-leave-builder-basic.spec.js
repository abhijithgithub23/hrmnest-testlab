// ------------------------------------------------------------------
// E2E — 04. Organization › Leave Policy — Leave Builder switch and Basic Leave Builder (E2E-LP-038…054)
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
const { ensureLeaveTypeWithoutHalfDay } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)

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

test.describe('E2E › Organization › Leave Policy › Leave Builder switch and Basic Leave Builder', () => {
  test.slow();

  // ======================= ORG-P-09-T3 Leave Builder =======================

  test('E2E-LP-038 Switch between Basic and Advanced builders @e2e @org-leave-policy @prod-safe', async ({ page }) => {
    expected('Basic form by default; link switches to the five-step wizard and then reads "Basic Leave Builder"; it switches back to the Basic form. A click beside the small link leaves the form unchanged. Nothing saved. US13: Advanced builder differs (Opening Balance optional, Reset no default) — record.');
    await openLP(page);
    const before = await footer(page);
    // 1. + Leave Builder
    const f = await openBuilder(page);
    const basic = await textOf(f);
    // A click beside the small link
    const link = f.getByText(/^\s*Advanced Leave Builder\s*$/i).first();
    const box = await link.boundingBox();
    if (box) await page.mouse.click(box.x - 25, box.y + box.height / 2);
    await page.waitForTimeout(800);
    const besides = await textOf(dialog(page));
    // 2. Advanced Leave Builder link
    await link.click();
    await pause(page, 1500);
    const adv = await textOf(dialog(page));
    // 3. Basic Leave Builder
    await dialog(page).getByText(/^\s*Basic Leave Builder\s*$/i).first().click();
    await pause(page, 1500);
    const back = await textOf(dialog(page));
    // 4. Cancel
    await dialog(page).getByRole('button', { name: /^Cancel$/i }).last().click().catch(() => {});
    await pause(page, 1500);
    const after = await footer(page);
    actual(`Basic "${basic.slice(0, 100)}"; after click beside link same form: ${besides === basic}; Advanced "${adv.slice(0, 160)}"; back "${back.slice(0, 80)}"; footer ${before.text} → ${after.text}.${envKey === 'us13' ? ' US13 Advanced builder: record differences (Opening Balance optional, Reset no default).' : ''}`);
    expect(basic).toMatch(/Leave Expiry Date/i);
    expect(besides).toBe(basic);
    for (const s of ['Basic Information', 'Levels of Approval', 'Entitlement', 'Applicable to', 'Restrictions']) expect(adv).toContain(s);
    expect(adv).toMatch(/Basic Leave Builder/i);
    expect(back).toMatch(/Leave Expiry Date/i);
    expect(after.text).toBe(before.text);
  });

  test('E2E-LP-039 Esc discards the builder without saving @e2e @org-leave-policy @negative', async ({ page }) => {
    expected('Each Esc closes the open form and the whole Add Leave Policy drawer; nothing is saved; list unchanged, no match.');
    await openLP(page);
    const before = await footer(page);
    const name = qaName('LP-039');
    // 1. + Leave Builder; Leave Name; Esc
    const f = await openBuilder(page);
    await fill(f, /^Leave Name/i, name);
    await page.keyboard.press('Escape');
    await pause(page, 1500);
    const open1 = await dialog(page).isVisible().catch(() => false);
    // 2. Advanced › Entitlement › + Add Entitlement Period › Accrual list › Esc
    const a = await openAdvanced(page);
    await step(a, 'Entitlement');
    await a.getByRole('button', { name: /Add Entitlement Period/i }).first().click();
    await page.waitForTimeout(800);
    await ctl(a, /^Accrual/i).click();
    await page.keyboard.press('Escape');
    await pause(page, 1500);
    const open2 = await dialog(page).isVisible().catch(() => false);
    // 3. Search the name
    const rows = (await searchLP(page, name)).filter((r) => r.includes(name));
    await searchLP(page, '');
    const after = await footer(page);
    actual(`Drawer open after Esc (Basic) ${open1}; after Esc in Accrual list ${open2}; search rows ${rows.length}; footer ${before.text} → ${after.text}.`);
    expect(open1).toBeFalsy();
    expect(open2).toBeFalsy();
    expect(rows.length).toBe(0);
    expect(after.text).toBe(before.text);
  });

  // ======================= ORG-P-09-T3-M1 Add Leave Policy (Basic) =======================

  test('E2E-LP-040 Basic drawer layout and default mode @e2e @org-leave-policy @prod-safe', async ({ page }) => {
    expected('Title "Add Leave Policy"; switch Bulk ◯ Individual, default Bulk; only the switch toggles (the words do not); link Advanced Leave Builder; form fields; footer Cancel and Add; ✕ in the header.');
    await openLP(page);
    // 1. + Leave Builder — 2. header, body, footer
    const f = await openBuilder(page);
    const t = await textOf(f);
    const sw = f.getByRole('switch').first();
    const state = async () => sw.getAttribute('aria-checked');
    const s0 = await state();
    // 3. Click the words, then the switch
    await f.getByText(/^\s*Bulk\s*$/).first().click(); const s1 = await state();
    await f.getByText(/^\s*Individual\s*$/).first().click(); const s2 = await state();
    await sw.click(); const s3 = await state();
    const close = await f.getByRole('button', { name: /close|✕/i }).count();
    // 4. Cancel
    await f.getByRole('button', { name: /^Cancel$/i }).last().click();
    actual(`Drawer "${t.slice(0, 160)}"; switch ${s0} → word Bulk ${s1} → word Individual ${s2} → switch ${s3}; ✕ ${close}.`);
    expect(t).toMatch(/Add Leave Policy/i);
    expect(t).toMatch(/Bulk/); expect(t).toMatch(/Individual/);
    expect(t).toMatch(/Advanced Leave Builder/i);
    expect(s0).not.toBe('true');
    expect(s1).toBe(s0); expect(s2).toBe(s0);
    expect(s3).not.toBe(s0);
    expect(t).toMatch(/Cancel/); expect(t).toMatch(/\bAdd\b/);
    expect(close).toBeGreaterThan(0);
  });

  test('E2E-LP-041 Add with the Bulk form empty @e2e @org-leave-policy @negative @prod-safe', async ({ page }) => {
    expected('"This field is required" in red under Leave Name, No of Leaves, Leave Expiry Date, Leave Code, Description, Gender, Marital Status and Branch; Visible to Employee pre-filled No (not flagged); drawer stays; nothing saved, count unchanged.');
    await openLP(page);
    const before = await footer(page);
    const f = await openBuilder(page);
    // 1. Add with nothing filled
    await f.getByRole('button', { name: /^Add$/i }).last().click();
    await pause(page, 1500);
    const req = await requiredCount(f);
    const t = await textOf(f);
    const visible = (t.match(/Visible to Employee\s*\*?\s*(Yes|No)/i) || [])[1];
    const open = await f.isVisible();
    await f.getByRole('button', { name: /^Cancel$/i }).last().click();
    await pause(page, 1000);
    const after = await footer(page);
    actual(`"This field is required" ×${req}; Visible to Employee "${visible}"; drawer open ${open}; footer ${before.text} → ${after.text}.`);
    expect(req).toBe(8);
    expect(visible).toBe('No');
    expect(open).toBeTruthy();
    expect(after.text).toBe(before.text);
  });

  test('E2E-LP-042 Add a valid Basic type (Bulk) and see it reach employees @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-042', 'new leave type in your organisation (shared branch)');
    expected('Toast "Success" / "Leave Policy added successfully" (top right, ✕); drawer closes; row at the top with Total No Of Leaves 10; count +1. Run-as employee: Leave Balance 10 / 0 / 10 at once; Apply Leave offers the type. Other-branch employee does not receive it.');
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH (the Run-as employee\'s branch) missing in .env.');
    await openLP(page);
    const before = await footer(page);
    // 1–3. + Leave Builder (Bulk), fill, Add
    const o = await createBasic(page, { name: qaName('LP-042'), code: qaCode('LP-042'), leaves: 10, expiry: D(YEAR + 1, 12, 31), visible: 'Yes', halfDay: true });
    if (/Success/i.test(o.msg)) saveState(S, { basicType: o.name });
    // 4. List
    const open = await dialog(page).isVisible().catch(() => false);
    const top = (await tableRows(page))[0] || '';
    const after = await footer(page);
    // 5. As the Run-as employee: Leave Balance, Apply Leave
    await signIn(page, 'employee');
    const bal = await balanceOf(page, o.name);
    const offered = await offeredTypes(page);
    // 6. Other-branch employee (Admin view of Leave Balance)
    const other = process.env.E2E_LP_OTHER_BRANCH_EMPLOYEE;
    let otherRow = 'not checked (E2E_LP_OTHER_BRANCH_EMPLOYEE not set)';
    if (other) {
      await signIn(page, 'admin');
      await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
      await page.getByRole('button', { name: 'Switch to Admin View' }).click().catch(() => {});
      await pause(page, 3000);
      otherRow = String((await tableRows(page)).filter((r) => r.includes(other) && r.includes(o.name)).length);
    }
    actual(`Toast "${o.msg}"; drawer open ${open}; top row "${top}"; footer ${before.text} → ${after.text}; Run-as employee balance "${bal}", offered ${offered.includes(o.name)}; other-branch rows with the type: ${otherRow}.`);
    expect(o.msg).toMatch(/Leave Policy added successfully/i);
    expect(open).toBeFalsy();
    expect(top).toContain(o.name);
    expect(top).toMatch(/\b10\b/);
    expect(after.total).toBe(before.total + 1);
    expect(bal).toMatch(/10\D+0\D+10/);
    expect(offered).toContain(o.name);
    if (other) expect(otherRow).toBe('0');
  });

  test('E2E-LP-043 Cancel, ✕ and click outside close without saving @e2e @org-leave-policy @negative @prod-safe', async ({ page }) => {
    expected('Steps 1–3 close the drawer; entries lost; nothing created. Step 4: record whether only the list closes (expected) or the whole window closes and entries are lost (observed, OI-222). No match in step 5.');
    await openLP(page);
    const name = qaName('LP-043');
    const closed = [];
    // 1. Cancel — 2. ✕ — 3. click outside
    for (const how of ['Cancel', '✕', 'outside']) {
      const f = await openBuilder(page);
      await fill(f, /^Leave Name/i, name);
      if (how === 'Cancel') await f.getByRole('button', { name: /^Cancel$/i }).last().click();
      else if (how === '✕') await f.getByRole('button', { name: /close|✕/i }).first().click();
      else await page.mouse.click(10, 300);
      await pause(page, 1200);
      closed.push(`${how}: ${!(await dialog(page).isVisible().catch(() => false))}`);
      if (await dialog(page).isVisible().catch(() => false)) await dialog(page).getByRole('button', { name: /^Cancel$/i }).last().click();
    }
    // 4. Gender list open, click outside the list
    const f = await openBuilder(page);
    await fill(f, /^Leave Name/i, name);
    await ctl(f, /^Gender/i).click();
    await page.waitForTimeout(600);
    await f.getByText(/^\s*Add Leave Policy\s*$/i).first().click();
    await pause(page, 1000);
    const stillOpen = await dialog(page).isVisible().catch(() => false);
    const kept = stillOpen ? await field(dialog(page), /^Leave Name/i).inputValue().catch(() => '') : '';
    if (stillOpen) await dialog(page).getByRole('button', { name: /^Cancel$/i }).last().click();
    // 5. Search
    const rows = (await searchLP(page, name)).filter((r) => r.includes(name));
    actual(`Closed: ${closed.join(', ')}; step 4 drawer open ${stillOpen}, Leave Name kept "${kept}" (OI-222); search rows ${rows.length}.`);
    expect(closed.every((c) => c.endsWith('true'))).toBeTruthy();
    stillPresent(!stillOpen, 'OI-222 (click outside a list closes the whole window)');
    expect(stillOpen).toBeTruthy();
    expect(rows.length).toBe(0);
  });

  test('E2E-LP-044 Basic engine: fixed grant until the Leave Expiry Date @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-044', 'Time Machine (step 2; steps 1, 3 read-only)');
    expected('Intended: 10 once (no proration, no re-credit on joining anniversaries, no accrual / reset / carry forward / rounding); after the expiry date the type expires. Currently the ledger shows the full grant on DOJ and again each anniversary with no expiry row (OI-218, OI-219): record.');
    us3Only('Leave Ledger and Time Machine exist on US3 only.');
    test.setTimeout(60 * 60_000);
    const type = testData('E2E_LP_BASIC_TYPE', 'basicType', 'QA Auto LP-042 held by the Run-as employee');
    // 1. Ledger 2 years ahead
    await openLP(page);
    const lg = await ledger(page, { type, end: D(YEAR + 2, 12, 31) });
    const grants = lg.rows.filter((r) => /\+\s?10(\.0)?/.test(r));
    const expiryRow = lg.rows.filter((r) => /Expir|Lapsed/i.test(r));
    // 2. Time Machine past the Leave Expiry Date (31 Dec next year) — 3. Leave Balance and Apply Leave
    let bal = ''; let offered = [];
    await withTravel(page, D(YEAR + 2, 1, 2), async () => {
      try {
        await signIn(page, 'employee');
        bal = await balanceOf(page, type);
        offered = await offeredTypes(page);
      } finally { await signIn(page, 'admin'); }
    });
    actual(`Ledger grants ${grants.join(' / ')}; expiry rows ${expiryRow.join(' / ') || 'none'}; after expiry: balance "${bal}", offered ${offered.includes(type)} (OI-218, OI-219).`);
    stillPresent(grants.length > 1 || !expiryRow.length, 'OI-218 / OI-219 (grant repeated each anniversary, no expiry row)');
    expect(grants.length).toBe(1);
    expect(expiryRow.length).toBeGreaterThan(0);
    expect(offered).not.toContain(type);
  });

  // ======================= ORG-P-09-T3-M1-T1 Bulk mode =======================

  test('E2E-LP-045 Bulk form: field order, defaults and option lists @e2e @org-leave-policy @prod-safe', async ({ page }) => {
    expected('Order: Leave Name*, No of Leaves*, Leave Expiry Date* ("Select Expiry Date"), Leave Code*, Description*, Visible to Employee* (Yes / No, default No), Allow Half Day (off), Remote Attendance (off), Gender* (Male, Female, Other, All), Marital Status* (8, no All, chips), Branch* (multi), Job Type, Designation, Department, Role (multi, optional). Options equal the source pages.');
    await openLP(page);
    // 3. Source pages (Organization › Branch, Job Type, Designation, Department, Roles and Permissions)
    const sources = {};
    for (const [label, item] of [['Branch', 'Branch'], ['Job Type', 'Job Type'], ['Designation', 'Designation'], ['Department', 'Department'], ['Role', 'Roles and Permissions']]) {
      await openMenu(page, 'Organization', item).catch(() => {});
      sources[label] = await page.locator('tbody tr td:first-child').allInnerTexts().then((a) => a.map(squash).filter(Boolean)).catch(() => []);
    }
    await openMenu(page, 'Organization', 'Leave Policy', '/app/organization/leavepolicy');
    const f = await openBuilder(page);
    // 1. Fields top to bottom
    const labels = (await f.locator('label').allInnerTexts()).map(squash).filter(Boolean);
    const t = await textOf(f);
    const order = ['Leave Name', 'No of Leaves', 'Leave Expiry Date', 'Leave Code', 'Description', 'Visible to Employee', 'Allow Half Day', 'Remote Attendance', 'Gender', 'Marital Status', 'Branch', 'Job Type', 'Designation', 'Department', 'Role'];
    const idx = order.map((l) => labels.findIndex((x) => x.replace(/\*/g, '').trim().toLowerCase().startsWith(l.toLowerCase())));
    // 2. Each select
    const opts = {};
    for (const l of ['Visible to Employee', 'Gender', 'Marital Status', 'Branch', 'Job Type', 'Designation', 'Department', 'Role']) opts[l] = await optionsOf(f, new RegExp(`^${l}`, 'i')).catch(() => []);
    const half = await f.getByRole('checkbox', { name: /Allow Half Day/i }).or(f.getByRole('switch', { name: /Allow Half Day/i })).first().getAttribute('aria-checked').catch(() => null);
    const remote = await f.getByRole('checkbox', { name: /Remote Attendance/i }).or(f.getByRole('switch', { name: /Remote Attendance/i })).first().getAttribute('aria-checked').catch(() => null);
    // 4. Cancel
    await f.getByRole('button', { name: /^Cancel$/i }).last().click();
    actual(`Labels [${labels.join(' | ')}]; indexes ${idx.join(',')}; options ${JSON.stringify(opts)}; Allow Half Day ${half}, Remote ${remote}; sources ${JSON.stringify(sources)}.`);
    expect(idx.every((v, i) => v >= 0 && (i === 0 || v > idx[i - 1]))).toBeTruthy();
    for (const l of ['Leave Name', 'No of Leaves', 'Leave Expiry Date', 'Leave Code', 'Description', 'Visible to Employee', 'Gender', 'Marital Status', 'Branch']) expect(labels.join('|')).toMatch(new RegExp(`${l}\\s*\\*`, 'i'));
    expect(t).toMatch(/Select Expiry Date/i);
    expect(t).toMatch(/Visible to Employee\s*\*?\s*No/i);
    expect(opts['Visible to Employee']).toEqual(['Yes', 'No']);
    expect(opts.Gender).toEqual(['Male', 'Female', 'Other', 'All']);
    expect(opts['Marital Status']).toEqual(MARITAL);
    expect(half).not.toBe('true');
    expect(remote).not.toBe('true');
    for (const l of ['Branch', 'Job Type', 'Designation', 'Department', 'Role']) if (sources[l].length) expect([...opts[l]].sort(), l).toEqual([...sources[l]].sort());
  });

  test('E2E-LP-046 Leave Expiry Date picker and a past date @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-046', 'new leave type (step 3)');
    expected('Month and year drop-downs, years from 1925, no dates disabled. A past expiry date is accepted and saved (observed; intended rule open, OI-224): record; the type should then give no usable leave.');
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await openLP(page);
    const f = await openBuilder(page);
    // 1–2. Open Leave Expiry Date: drop-downs, earliest year, disabled days
    await f.locator('label').filter({ hasText: /Leave Expiry Date/i }).first().locator('xpath=following::button[1]').click();
    const cal = dialog(page);
    const selects = await cal.locator('select').count();
    const years = await cal.locator('select').nth(1).locator('option').allInnerTexts().catch(() => []);
    const disabled = await cal.locator('button[disabled][aria-label], [aria-disabled=true]').count();
    await page.mouse.click(5, 5).catch(() => {});
    await f.getByRole('button', { name: /^Cancel$/i }).last().click().catch(() => {});
    // 3. Yesterday as expiry; rest as "QA Auto LP-046"; Add
    const o = await createBasic(page, { name: qaName('LP-046'), code: qaCode('LP-046'), expiry: addDays(today(), -1) });
    if (/Success/i.test(o.msg)) saveState(S, { deletableType: o.name });
    actual(`Calendar selects ${selects}; first year ${years[0]}; disabled days ${disabled}; past expiry → "${o.msg || 'none'}" (OI-224: record).`);
    expect(selects).toBeGreaterThanOrEqual(2);
    expect(years[0]).toBe('1925');
    expect(disabled).toBe(0);
    expect(o.msg).toMatch(/Success/i);
  });

  test('E2E-LP-047 Duplicate Leave Name ignoring case @e2e @org-leave-policy @negative', async ({ page }) => {
    needsYes('E2E-LP-047', 'may create a type (delete afterwards)');
    expected('Refused with "A leave type with this name already exists."; nothing saved. Not yet observed (OI-223): if it saves, record and delete.');
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await openLP(page);
    const before = await footer(page);
    // 1–2. "casual leave", unique code, Add
    const f = await openBuilder(page);
    await fillBasic(f, { name: 'casual leave', code: qaCode('LP-047') });
    const msg = await clickRead(f, /^Add$/i, 20_000);
    const inline = await textOf(f);
    if (/Success/i.test(msg)) created('casual leave (duplicate, code QALP047…)', 'duplicate created — delete');
    const after = await footer(page);
    actual(`Message "${msg || 'none'}"; inline "${(inline.match(/A leave type with this name already exists\.?/i) || [''])[0]}"; footer ${before.text} → ${after.text} (OI-223).`);
    expect(`${msg} ${inline}`).toMatch(/A leave type with this name already exists\./i);
    expect(after.total).toBe(before.total);
  });

  test('E2E-LP-048 Duplicate Leave Code ignoring case @e2e @org-leave-policy @negative', async ({ page }) => {
    needsYes('E2E-LP-048', 'may create a type');
    expected('Refused with "A leave type with this code already exists."; nothing saved (OI-223).');
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await openLP(page);
    const before = await footer(page);
    const name = qaName('LP-048');
    // 1–2. Leave Code "cl1", Add
    const f = await openBuilder(page);
    await fillBasic(f, { name, code: 'cl1' });
    const msg = await clickRead(f, /^Add$/i, 20_000);
    const inline = await textOf(f);
    if (/Success/i.test(msg)) created(name, 'duplicate code cl1 — delete');
    const after = await footer(page);
    actual(`Message "${msg || 'none'}"; inline "${(inline.match(/A leave type with this code already exists\.?/i) || [''])[0]}"; footer ${before.text} → ${after.text} (OI-223).`);
    expect(`${msg} ${inline}`).toMatch(/A leave type with this code already exists\./i);
    expect(after.total).toBe(before.total);
  });

  test('E2E-LP-049 Visible to Employee = No hides the type from employees @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-049', 'new leave type');
    expected('Run-as employee does not see or apply the type; the administrator can still see it and apply it for the employee. Not yet observed (OI-228).');
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await openLP(page);
    // 1. Add the type (Visible No)
    const o = await createBasic(page, { name: qaName('LP-049'), code: qaCode('LP-049'), visible: 'No' });
    expect(o.msg).toMatch(/Success/i);
    saveState(S, { hiddenBasicType: o.name });
    await page.waitForTimeout(60_000);
    // 2. As the Run-as employee: Apply Leave and Leave Balance
    await signIn(page, 'employee');
    const offered = await offeredTypes(page);
    const bal = await balanceOf(page, o.name);
    // 3. As Admin: apply on the employee's behalf (type offered for them)
    await signIn(page, 'admin');
    const apply = new ApplyLeavePage(page);
    await apply.open();
    await pickSearch(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /Employee/i, FIRST(), EMP_NAME()).catch(() => {});
    await apply.leaveType.click();
    await pause(page, 1500);
    const adminOffered = (await optionList(page).allInnerTexts()).map(squash);
    actual(`Run-as employee: offered ${offered.includes(o.name)}, balance "${bal || 'absent'}"; Admin for employee: offered ${adminOffered.includes(o.name)} (OI-228).`);
    expect(offered).not.toContain(o.name);
    expect(bal).toBe('');
    expect(adminOffered).toContain(o.name);
  });

  test('E2E-LP-050 Allow Half Day offers half-day durations @e2e @org-leave-policy', async ({ page }) => {
    expected('LP-042 offers half-day durations; a type without Allow Half Day offers full days only (effect in chapter C4, Unverified).');
    const type = testData('E2E_LP_BASIC_TYPE', 'basicType', 'QA Auto LP-042 (Allow Half Day on)');
    // a type without Allow Half Day: Test Data "Leave type without half day", else a QA Basic type is created (2-Dec-2026: never a fixed name)
    const fullDays = await ensureLeaveTypeWithoutHalfDay(page.context().browser());
    await signIn(page, 'employee');
    const day = weekday(addDays(today(), 21));
    const durations = async (t) => {
      const apply = new ApplyLeavePage(page);
      await apply.open();
      await apply.chooseType(t);
      await apply.chooseDates(day, day);
      await pause(page, 1500);
      return { first: await page.getByText(/^\s*First Half\s*$/i).count(), second: await page.getByText(/^\s*Second Half\s*$/i).count() };
    };
    // 1. LP-042 duration — 2. a type without Allow Half Day; nothing submitted
    const withHalf = await durations(type);
    const without = await durations(fullDays);
    actual(`${type}: First Half ${withHalf.first}, Second Half ${withHalf.second}; ${fullDays}: ${without.first}/${without.second}. Nothing submitted.`);
    expect(withHalf.first + withHalf.second).toBeGreaterThan(0);
    expect(without.first + without.second).toBe(0);
  });

  test('E2E-LP-051 Remote Attendance on a Basic type @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-051', 'new leave type (+ the Run-as employee on approved leave of it today)');
    expected('Employees on this type may check in from mobile and web (Confirmed intended; not observed); off = normal attendance rules. Record actual.');
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await openLP(page);
    const o = await createBasic(page, { name: qaName('LP-051'), code: qaCode('LP-051'), remote: true });
    expect(o.msg).toMatch(/Success/i);
    await page.waitForTimeout(60_000);
    // The Run-as employee on approved leave of it today
    await signIn(page, 'employee');
    const applied = await applyLeave(page, o.name, today());
    await signIn(page, 'admin');
    await openMenu(page, 'Leave', 'Leave Status', '/app/leave/leavestatus');
    await page.getByRole('button', { name: 'Switch to Admin View' }).click().catch(() => {});
    const row = page.locator('tbody tr').filter({ hasText: o.name }).first();
    await row.getByRole('button', { name: /Approve/i }).first().click().catch(() => {});
    await page.getByRole('button', { name: /^(Approve|Confirm|Yes)$/i }).last().click().catch(() => {});
    // 1. As the Run-as employee: web check-in on that day
    await signIn(page, 'employee');
    await openMenu(page, 'Attendance', 'Attendance', '/app/attendance').catch(() => {});
    const checkIn = page.getByRole('button', { name: /Check ?In/i }).first();
    const enabled = await checkIn.isEnabled().catch(() => false);
    actual(`Applied "${applied}"; web Check In enabled on the leave day: ${enabled}. Remote off = normal rules (record).`);
    expect(enabled).toBeTruthy();
  });

  test('E2E-LP-052 Eligibility: all filled criteria must match @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-052', '3 new leave types');
    expected('A received (any chosen value within a criterion matches); B and C not received (every filled criterion must match).');
    const job = employeeFact('JOB_TYPE'); const gender = employeeFact('GENDER');
    test.skip(!BRANCH() || !job || !gender, 'Test data: <ENV>_EMPLOYEE_BRANCH, _JOB_TYPE and _GENDER (the Run-as employee) needed in .env.');
    await openLP(page);
    const f0 = await openBuilder(page);
    const jobs = await optionsOf(f0, /^Job Type/i);
    await f0.getByRole('button', { name: /^Cancel$/i }).last().click();
    const otherJob = jobs.find((j) => j !== job);
    const otherGender = ['Male', 'Female', 'Other'].find((g) => g.toLowerCase() !== gender.toLowerCase());
    test.skip(!otherJob, 'Test data: needs a second Job Type.');
    // 1–3. Types A, B, C
    const A = await createBasic(page, { name: qaName('LP-052A'), code: qaCode('LP-052A'), criteria: { 'Job Type': [job, otherJob] } });
    const B = await createBasic(page, { name: qaName('LP-052B'), code: qaCode('LP-052B'), criteria: { 'Job Type': [otherJob] } });
    const C = await createBasic(page, { name: qaName('LP-052C'), code: qaCode('LP-052C'), gender: otherGender });
    await page.waitForTimeout(60_000);
    // 4. The Run-as employee's Leave Balance
    await signIn(page, 'employee');
    const got = { A: await balanceOf(page, A.name), B: await balanceOf(page, B.name), C: await balanceOf(page, C.name) };
    actual(`Created: ${A.msg} / ${B.msg} / ${C.msg}; Run-as employee receives A "${got.A || '—'}", B "${got.B || '—'}", C "${got.C || '—'}".`);
    expect(got.A).not.toBe('');
    expect(got.B).toBe('');
    expect(got.C).toBe('');
  });

  // ======================= ORG-P-09-T3-M1-T2 Individual mode =======================

  test('E2E-LP-053 Individual mode: same fields, empty Add refused @e2e @org-leave-policy @negative @prod-safe', async ({ page }) => {
    expected('Same 15 fields as Bulk; no employee picker ("Assign to*" was an earlier build). "This field is required" on Leave Name, No of Leaves, Leave Expiry Date, Leave Code, Description, Gender, Marital Status, Branch; Visible to Employee pre-filled No; nothing saved.');
    await openLP(page);
    const before = await footer(page);
    const f = await openBuilder(page);
    const bulk = (await f.locator('label').allInnerTexts()).map(squash).filter(Boolean);
    // 1. Toggle to Individual — 2. fields
    await f.getByRole('switch').first().click();
    await page.waitForTimeout(800);
    const ind = (await f.locator('label').allInnerTexts()).map(squash).filter(Boolean);
    const t = await textOf(f);
    // 3. Add empty
    await f.getByRole('button', { name: /^Add$/i }).last().click();
    await pause(page, 1500);
    const req = await requiredCount(f);
    await f.getByRole('button', { name: /^Cancel$/i }).last().click();
    const after = await footer(page);
    actual(`Bulk labels [${bulk.join(' | ')}]; Individual labels [${ind.join(' | ')}]; required ×${req}; footer ${before.text} → ${after.text}.`);
    expect(ind).toEqual(bulk);
    expect(t).not.toMatch(/Assign to/i);
    expect(req).toBe(8);
    expect(t).toMatch(/Visible to Employee\s*\*?\s*No/i);
    expect(after.text).toBe(before.text);
  });

  test('E2E-LP-054 Add a valid type in Individual mode @e2e @org-leave-policy', async ({ page }) => {
    needsYes('E2E-LP-054', 'new leave type');
    expected('"Leave Policy added successfully"; listed with its count; View shows Individual; Run-as employee receives it per criteria.');
    test.skip(!BRANCH(), 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await openLP(page);
    // 1–2. Individual, fill as LP-042, Add
    const o = await createBasic(page, { name: qaName('LP-054'), code: qaCode('LP-054'), leaves: 10, halfDay: true, individual: true });
    const row = (await searchLP(page, o.name))[0] || '';
    // 3. Open its View
    const v = await openView(page, o.name);
    const sw = await v.getByRole('switch').first().getAttribute('aria-checked').catch(() => null);
    await v.getByRole('button', { name: /close|✕/i }).first().click().catch(() => {});
    await page.waitForTimeout(60_000);
    await signIn(page, 'employee');
    const bal = await balanceOf(page, o.name);
    actual(`"${o.msg}"; row "${row}"; View switch checked ${sw} (checked = Individual); Run-as employee "${bal}".`);
    expect(o.msg).toMatch(/Leave Policy added successfully/i);
    expect(row).toMatch(/\b10\b/);
    expect(sw).toBe('true');
    expect(bal).not.toBe('');
  });

  // ---- end of cases ----
});
