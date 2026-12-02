// ------------------------------------------------------------------
// E2E — 04. Leave (Leave Test Cases v4): the 8 LP- cases that Test Lab's step language could not run
// (LP-DEF-17, LP-HAP-01, LP-HDS-09, LP-HDS-12, LP-MEP-06, LP-VAL-03, LP-VAL-20, LP-DEF-20).
// Source: HRMNest/Leave Test Cases v4/_build/steplang/spec_ui.json (scenario, preconditions, steps, expected,
// manual_reason). One test per case; the title's case ID attaches it to the existing LP- case.
// Added, not run (2-Dec-2026). All cases are US3 cases (Advanced Leave Builder, hourly leave, re-tests on US3).
// Writes: Advanced builder cases sign in as Admin of your organisation; a leave type that gets saved is named
// "QA Auto LP-<case> <stamp>" and deleted again at the end of the same test (try/finally); a delete that cannot
// be done is written to the clean-up list (logCleanup). LP-HDS-09, LP-HDS-12, LP-DEF-20 and LP-MEP-06 save nothing.
// Employees: the Run-as employee (Employee login) and, for LP-HAP-01, the hourly test employee "H-FIX8" from your
// test data (Test Data sheet, block "Hourly leave employees").
// HRMNest quirks kept: never Escape inside a form (it closes the sheet), never wait for networkidle (the app polls),
// re-choosing a list's current value clears it (E2E-LP-061), so lists are only re-chosen to empty them on purpose.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, needsYes, signIn, tableHeaders, tableRows, redFields, startToasts, toastTexts, stamp, field, fill, dialog } = require('../../utils/sanity');
const { pickDate, addDays, isWeekday } = require('../../utils/datePicker');
const { envKey, employeeFact, needEmployee, orgName } = require('../../config/environments');
const { waitUntil, logCleanup } = require('../../utils/timeTravel');
const { ApplyLeavePage, LeaveStatusPage } = require('../../pages/LeavePages');
const { pause, waitOrGiveUp } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const MARITAL = ['Single', 'Married', 'Divorced', 'Widowed', 'separated', 'Domestic Partnership', 'Civil Union', 'Other'];
const EMP_NAME = () => needEmployee('NAME', 'leave cases search and read balances for the Run-as employee');
const BRANCH = () => employeeFact('BRANCH');
const YEAR = new Date().getFullYear();
const D = (y, m, d) => new Date(y, m - 1, d);
const today = () => addDays(new Date(), 0);
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();

// labels in the entitlement period form (Step 3)
const ACCRUAL = /^Accrual\s*\*?\s*$/i;            // the Accrual section's frequency list (not "Accrual Status")
const CARRY = /^Carry Forward\s*\*?\s*$/i;         // the Carry Forward kind list
const NO_OF = /No\.? ?of (Leaves|hours)/i;          // the credit amount ("No. of hours" for an hours policy)

// The period every builder case uses unless it says otherwise (the cases' Step 3 values)
const PERIOD = { after: 0, afterUnit: 'Day(s)', from: 'Date of Joining', accrual: 'Yearly', day: '1', month: 'January', leaves: 12, resetDay: '31', resetMonth: 'December', cfCount: 0, cfMax: 0 };

// ---------------- small rules ----------------

/** Case runs only on US3 (Advanced builder, hourly leave, US3 re-tests). */
function us3Only(why) { test.skip(envKey !== 'us3', `US3 only: ${why}`); }

/** A value from the tester's test data for this server + organisation, by its name ('' when not filled). */
function testDataValue(name) {
  let td = {}; try { td = JSON.parse(process.env.TESTLAB_TEST_DATA || '{}'); } catch { td = {}; }
  return String(td[name.toLowerCase()] || '').trim();
}

const qaName = (id) => `QA Auto ${id} ${stamp()}`;
const qaCode = (id) => `QALP${id.replace(/\D/g, '')}${stamp().slice(-3)}`;

/** Next weekday on or after `d` (holidays are not known here: the day is recorded). */
function weekday(d) { let x = addDays(d, 0); while (!isWeekday(x)) x = addDays(x, 1); return x; }

// ---------------- navigation (sidebar like a person; no networkidle wait) ----------------

/** Opens a page from the sidebar (group, then item); falls back to its address. */
async function goTo(page, group, item, url) {
  const nav = page.locator('nav, aside').first();
  const link = () => nav.getByRole('link', { name: new RegExp(`^\\s*${item}\\s*$`, 'i') }).first();
  if (!(await link().isVisible().catch(() => false)) && group) {
    await nav.getByRole('button', { name: new RegExp(`^\\s*${group}\\s*$`, 'i') }).first().click().catch(() => {});
    await page.waitForTimeout(600);
  }
  if (await link().isVisible().catch(() => false)) await link().click();
  else await page.goto(url, { waitUntil: 'domcontentloaded' });
  await pause(page, 2500);
}

/** Organization › Leave Policy (already signed in). */
async function goLP(page) {
  await goTo(page, 'Organization', 'Leave Policy', '/app/organization/leavepolicy');
  await waitOrGiveUp(page.getByRole('button', { name: /Leave Builder/i }).first(), 120_000);
}

/** Signs in as Admin of your organisation and opens Organization › Leave Policy. */
async function openLP(page) { await signIn(page, 'admin'); await goLP(page); }

// ---------------- Leave Policy list (copied from 04-leave-policy-list) ----------------

const policyRow = (page, name) => page.locator('tbody tr').filter({ hasText: name }).first();

/** Types into "Search by Name and Press Enter" and presses Enter; returns the rows. */
async function searchLP(page, text) {
  const box = page.getByPlaceholder(/Search by Name/i).first();
  await box.fill(text);
  await box.press('Enter');
  await pause(page, 2500);
  return tableRows(page);
}

/** Clicks the ✏️ (edit) or 🗑️ (delete) icon of a row. */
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
}

/**
 * Deletes a "QA Auto …" leave type this test saved (🗑️ → Remove, a plain overlay), and checks it is gone.
 * Anything that cannot be deleted goes to the clean-up list. `key` = the name or its start (searchable).
 */
async function deleteType(page, key) {
  if (!/^QA Auto /.test(key)) { logCleanup(`Not deleted (not a QA Auto name): "${key}" in ${orgName()}.`); return false; }
  try {
    await openLP(page);
    if (!(await searchLP(page, key)).some((r) => r.includes(key))) return true;      // never saved, or already gone
    await rowIcon(page, key, 'delete');
    await page.getByRole('button', { name: /^Remove$/i }).last().click();
    await pause(page, 2500);
    if ((await searchLP(page, key)).some((r) => r.includes(key))) throw new Error('still listed after Remove');
    test.info().annotations.push({ type: 'Note', description: `Deleted the leave type "${key.slice(0, 60)}" again.` });
    return true;
  } catch (err) {
    logCleanup(`Leave type "${key.slice(0, 60)}" created in ${orgName()} by ${test.info().title.split(' ')[0]} could not be deleted (${String(err.message).split('\n')[0]}) — delete it by hand.`);
    return false;
  }
}

// ---------------- builder controls (never Escape: it closes the whole builder) ----------------

/** The Add Leave Policy sheet (found by its own text, so an open calendar or list never stands in for it). */
const builder = (page) => page.locator('[role=dialog]').filter({ hasText: /Add Leave Policy|Basic Information/i }).last();

const optionList = (page) => page.locator('[cmdk-item], [role=option]').filter({ visible: true });
const option = (page, v) => optionList(page).filter({ hasText: new RegExp(`^\\s*${esc(v)}\\s*$`, 'i') }).first();

/** The n-th visible label matching `label` inside a container. */
const labelOf = (f, label, n = 0) => f.locator('label').filter({ hasText: label }).filter({ visible: true }).nth(n);

/** The list (combobox) after a label; when the label is not found, the combobox currently showing `showing`. */
async function sel(f, label, n = 0, showing = null) {
  const byLabel = labelOf(f, label, n).locator('xpath=following::*[@role="combobox"][1]');
  if ((await byLabel.count()) || !showing) return byLabel;
  return f.getByRole('combobox').filter({ hasText: new RegExp(`^\\s*${esc(showing)}\\s*$`, 'i') }).first();
}

/** The number / text box after a label (or with that placeholder). */
function box(f, label, n = 0) {
  return labelOf(f, label, n)
    .locator('xpath=following::input[not(@type="checkbox") and not(@type="radio") and not(@type="hidden") and not(@aria-hidden="true")][1]')
    .or(f.getByPlaceholder(label).filter({ visible: true }).nth(n)).first();
}

/** Closes a list that stayed open (multi-select) by clicking the sheet's title, inside the sheet (not Escape). */
async function closeList(page) {
  if (!(await optionList(page).first().isVisible().catch(() => false))) return;
  await builder(page).getByText(/^\s*Add Leave Policy\s*$/i).first().click({ force: true }).catch(() => {});
  await page.waitForTimeout(300);
}

/** Text a list shows now (chip ✕ removed). */
const shows = async (c) => squash((await c.innerText().catch(() => '')).replace(/[×✕]/g, ''));

/** Chooses `value` in a list unless it already shows it (re-choosing the shown value would clear it, E2E-LP-061). */
async function pickIfNot(f, label, value, n = 0, showing = null) {
  const page = f.page();
  const c = await sel(f, label, n, showing);
  if ((await shows(c)).toLowerCase() === String(value).toLowerCase()) return;
  await c.click();
  await page.waitForTimeout(600);
  await option(page, value).click();
  await closeList(page);
}

/** Ticks several options of a multi-select (a fresh form: nothing ticked yet). */
async function pickMany(f, label, values) {
  const page = f.page();
  await (await sel(f, label)).click();
  await page.waitForTimeout(600);
  for (const v of values) { const o = option(page, v); if (await o.count()) await o.click(); }
  await closeList(page);
}

/** Empties a list on purpose by re-choosing its current value; returns what it shows afterwards. */
async function unpick(f, label, value, n = 0, showing = null) {
  const page = f.page();
  const c = await sel(f, label, n, showing);
  await c.click();
  await page.waitForTimeout(600);
  await option(page, value).click().catch(() => {});
  await closeList(page);
  const now = await shows(c);
  return { emptied: !now.toLowerCase().includes(String(value).toLowerCase()), shows: now, control: c };
}

/** Ticks / unticks a check box or switch found by its label (copied from 04-leave-builder-advanced). */
async function tick(f, label, on = true) {
  const b = f.getByRole('checkbox', { name: label }).or(f.getByRole('switch', { name: label }))
    .or(f.locator('label').filter({ hasText: label }).first().locator('xpath=preceding::*[@role="checkbox" or @role="switch" or @type="checkbox"][1]')).first();
  const now = (await b.getAttribute('aria-checked').catch(() => null)) === 'true' || await b.isChecked().catch(() => false);
  if (now !== on) await b.click();
  return b;
}

/** Clicks a radio by its label (Unit: Days / Hours; Entitlement in hours: Fixed hours). */
async function radio(f, name) {
  const re = name instanceof RegExp ? name : new RegExp(`^\\s*${esc(name)}\\s*$`, 'i');
  await f.getByRole('radio', { name: re }).or(f.locator('label').filter({ hasText: re }).filter({ visible: true })).first().click();
}

/** Picks a date in the calendar that opens from the button after a label. */
async function pickIn(f, label, date, n = 0) {
  await pickDate(f.page(), labelOf(f, label, n).locator('xpath=following::button[1]'), date);
}

const textOf = async (loc) => squash(await loc.innerText().catch(() => ''));

/** + Leave Builder, then the "Advanced Leave Builder" link; skips when this build has none. */
async function openAdvanced(page) {
  await page.getByRole('button', { name: /Leave Builder/i }).first().click();
  await pause(page, 2000);
  const adv = dialog(page).getByText(/^\s*Advanced Leave Builder\s*$/i).first();
  test.skip(!(await adv.count()), 'Advanced Leave Builder not on this server/build (E04).');
  await adv.click();
  await pause(page, 1500);
  return builder(page);
}

/** Next in the wizard. */
async function next(f) {
  await f.getByRole('button', { name: /^Next$/i }).last().click();
  await pause(f.page(), 1200);
}

/** ✕ on the builder: closes without saving. */
async function closeBuilder(page) {
  const f = builder(page);
  if (await f.isVisible().catch(() => false)) await f.getByRole('button', { name: /close|✕/i }).first().click().catch(() => {});
  await pause(page, 1200);
}

/** Clicks a button and returns the toast text seen afterwards (copied from 04-leave-builder-advanced). */
async function clickRead(f, name, waitMs = 60_000, pattern = /Success|Successfully|Error|exists|required|invalid|fail|expired|Insufficient|limit|maximum|character/i) {
  const page = f.page();
  const mark = await startToasts(page);
  await f.getByRole('button', { name }).last().click();
  return toastTexts(page, mark, waitMs, pattern);
}

/** Validation texts visible in a container (inline messages). */
async function messagesIn(f) {
  const t = await f.getByText(/This field is required|required|invalid|must be|cannot|can not|at most|limit|maximum|characters/i).filter({ visible: true }).allInnerTexts().catch(() => []);
  return [...new Set(t.map(squash).filter((x) => x && x.length < 200))].join(' / ');
}

/** Tooltip text shown while pointing at an element ('' when none); moves the mouse away afterwards. */
async function tipOn(page, loc) {
  await loc.hover().catch(() => {});
  await page.waitForTimeout(800);
  const t = squash(await page.locator('[role=tooltip], [data-radix-popper-content-wrapper]').filter({ visible: true }).first().innerText().catch(() => ''));
  await page.mouse.move(0, 0);
  return t;
}

/** Is this control marked as invalid (red border, its wrapper's red border, or aria-invalid)? */
async function isRed(loc) {
  return loc.evaluate((e) => {
    const red = (x) => x && /239, 68, 68|220, 38, 38|255, 0, 0/.test(getComputedStyle(x).borderColor);
    return e.getAttribute('aria-invalid') === 'true' || red(e) || red(e.parentElement);
  }).catch(() => false);
}

/** Message text in the field's own block (next to the field), label left out ('' when none). */
async function messageNear(loc) {
  const t = await loc.locator('xpath=ancestor::div[2]').first().innerText().catch(() => '');
  return (squash(t).match(/[^.]*(required|invalid|number|numeric|valid|digit|letter)[^.]*/i) || [''])[0].trim();
}

// ---------------- builder steps ----------------

/** Step 1 – Basic Information (Type Paid, Employee Visibility Yes, Unit Days unless o.unit, Validity From). */
async function fillBasicInfo(f, o) {
  await fill(f, /^Leave Name/i, o.name);
  await fill(f, /^Leave Code/i, o.code);
  await pickIfNot(f, /^Type/i, o.type || 'Paid').catch(() => {});
  await pickIfNot(f, /Employee Visibility/i, o.visibility || 'Yes').catch(() => {});
  await radio(f, o.unit || 'Days').catch(() => {});
  if (o.unit === 'Hours') {
    await radio(f, /^\s*Fixed hours\s*$/i).catch(() => {});                 // Entitlement in hours = Fixed hours
    await box(f, /Working days per week/i).fill('5').catch(() => {});
  }
  await fill(f, /^Description/i, o.description || 'QA Auto');
  await pickIn(f, /Validity From/i, o.validityFrom || D(YEAR, 1, 1));
}

/**
 * Opens the Advanced builder, fills Basic Information and moves with Next to Step 3 – Entitlement.
 * Step 2 – Levels of Approval is left as it opens: the cases say "tick Supervisor only", but on US3 the levels
 * are HR + Supervisor, both ticked and locked once the switch is on (E2E-LP-073), so Supervisor alone cannot be set.
 */
async function toEntitlement(page, id, o = {}) {
  const f = await openAdvanced(page);
  const name = o.name || qaName(id);
  await fillBasicInfo(f, { ...o, name, code: o.code || qaCode(id) });
  await next(f);
  await next(f);
  return { f, name };
}

/** Fills one entitlement period form (does not save). p.leaves === null leaves the amount alone. */
async function fillPeriod(f, p) {
  await box(f, /^Count/i, 0).fill(String(p.after ?? 0));
  await pickIfNot(f, /^Unit/i, p.afterUnit || 'Day(s)');
  await pickIfNot(f, /^(Status|From)/i, p.from || 'Date of Joining');
  await pickIfNot(f, ACCRUAL, p.accrual || 'Yearly');
  await pickIfNot(f, /^Day/i, p.day || '1', 0);
  await pickIfNot(f, /^Month/i, p.month || 'January', 0).catch(() => {});
  if (p.leaves !== null) await box(f, NO_OF).fill(String(p.leaves ?? 12));
  await pickIfNot(f, /Accrual Status/i, 'Current Accrual', 0, 'Current Accrual').catch(() => {});
  await pickIfNot(f, /^Reset/i, 'Yearly');
  await pickIfNot(f, /^Day/i, p.resetDay || '31', 1);
  await pickIfNot(f, /^Month/i, p.resetMonth || 'December', 1);
  await pickIfNot(f, CARRY, 'Carry Forward', 0, 'Carry Forward').catch(() => {});
  await pickIfNot(f, /Percentage/i, 'Percentage', 0, 'Percentage').catch(() => {});
  await box(f, /^Count/i, 1).fill(String(p.cfCount ?? 0)).catch(() => {});
  await box(f, /Max Limit/i).fill(String(p.cfMax ?? 0)).catch(() => {});
  if (p.prorate) {
    await tick(f, /Prorate Accrual/i);
    await pickIfNot(f, /Prorate Accrual/i, p.prorate).catch(() => {});
  }
}

const periodFormOpen = async (f) => (await f.getByRole('button', { name: /^Save$/i }).filter({ visible: true }).count()) > 0;
const cancelPeriod = (f) => f.getByRole('button', { name: /^Cancel$/i }).filter({ visible: true }).last().click().catch(() => {});
const cardCount = (f) => f.getByText(/^\s*Entitlement \d+/).filter({ visible: true }).count();
const addButtonVisible = async (f) => (await f.getByRole('button', { name: /Add (Another )?Entitlement Period/i }).filter({ visible: true }).count()) > 0;
const onApplicable = async (f) => (await labelOf(f, /^Gender/i).count()) > 0;

/** + Add Entitlement Period (or Add Another … for i > 0), fill, Save. */
async function addPeriod(f, p, i = 0) {
  await f.getByRole('button', { name: i ? /Add Another Entitlement Period/i : /Add Entitlement Period/i }).first().click();
  await pause(f.page(), 1000);
  await fillPeriod(f, p);
  await f.getByRole('button', { name: /^Save$/i }).filter({ visible: true }).last().click();
  await pause(f.page(), 1200);
}

/** Saves the open period form and reads the outcome: still open (blocked), the control marked, the message. */
async function saveAndRead(page, f, control) {
  const mark = await startToasts(page);
  await f.getByRole('button', { name: /^Save$/i }).filter({ visible: true }).last().click();
  await pause(page, 1200);
  const toast = await toastTexts(page, mark, 4000);
  if (!(await periodFormOpen(f))) return { blocked: false, message: toast };
  const markedSelf = await isRed(control);
  const red = await redFields(f);
  let message = toast || await messagesIn(f);
  let onHover = false;
  if (!message) { message = await tipOn(page, control); onHover = !!message; }   // known: shown only on hover (E2E-LP-063)
  return { blocked: true, at: 'Save', markedSelf, red, message, onHover };
}

/** Step 4 – Applicable to: Gender All, every Marital Status, the Run-as employee's branch. */
async function fillApplicable(f) {
  await pickIfNot(f, /^Gender/i, 'All').catch(() => {});
  await pickMany(f, /Marital Status/i, MARITAL).catch(() => {});
  await pickMany(f, /^Branch/i, [BRANCH()]).catch(() => {});
}

/** From a saved period on Step 3: Next → Applicable to → Next → Submit (defaults on Restrictions). */
async function submitFromEntitlement(page, f) {
  const mark = await startToasts(page);
  await next(f);
  if (!(await onApplicable(f))) {
    return { created: false, blocked: true, at: 'Next (Step 3)', message: (await toastTexts(page, mark, 5000)) || await messagesIn(f), red: await redFields(f) };
  }
  await fillApplicable(f);
  await next(f);
  const msg = await clickRead(f, /^Submit$/i, 60_000);
  const open = await f.isVisible().catch(() => false);
  return { created: /Success/i.test(msg), blocked: !/Success/i.test(msg), at: 'Submit', message: msg || (open ? await messagesIn(f) : ''), red: open ? await redFields(f) : 0 };
}

// ---------------- Apply Leave / Leave Balance / Leave Status ----------------

/** Apply Leave; with `who`: Switch to Admin View and pick that employee in the Employee field. */
async function applyFormFor(page, who) {
  const apply = new ApplyLeavePage(page);
  await apply.open();
  if (who) {
    await page.getByRole('button', { name: 'Switch to Admin View' }).click();
    await pause(page, 2000);
    await page.getByRole('combobox').first().click();
    await page.keyboard.type(who.split(/\s+/)[0], { delay: 40 });
    await pause(page, 1500);
    await optionList(page).filter({ hasText: who }).first().click();
    await pause(page, 1500);
  }
  return apply;
}

/** The Leave Type list of Apply Leave (second combobox in Admin View, after Employee). */
const typeBox = (page, admin) => page.getByRole('combobox').nth(admin ? 1 : 0);

/** Closes an open Apply Leave list by clicking the page heading. */
const closeApplyList = (page) => page.getByText(/^\s*Apply Leave\s*$/i).first().click({ force: true }).catch(() => {});

/** Every input of the Apply Leave form with its label text and placeholder. */
async function formBoxes(page) {
  return page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input, :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) textarea').evaluateAll((els) => els.map((e) => {
    let lab = e.id ? document.querySelector(`label[for="${CSS.escape(e.id)}"]`) : null;
    for (let p = e.parentElement, i = 0; !lab && p && i < 3; p = p.parentElement, i++) lab = p.querySelector('label');
    return { label: lab ? lab.innerText.replace(/\s+/g, ' ').replace(/\s*\*\s*$/, '').trim() : '', placeholder: (e.getAttribute('placeholder') || '').trim(), value: e.value };
  }));
}

/** Leave Balance › Admin View with an employee chosen in the Employee Name picker (copied from 06-leave-balance). */
async function chooseBalanceEmployee(page, who) {
  const picker = page.getByRole('combobox').first();
  await picker.click();
  await page.keyboard.type(who.split(' ')[0]);
  await pause(page, 1500);
  await optionList(page).filter({ hasText: who }).first().click();
  await pause(page, 3000);
}

/** Opens the Admin View filter panel (copied from 06-leave-*). */
async function openFilter(page) {
  await page.getByRole('button', { name: /filter/i }).first().click().catch(() => page.locator('[aria-label*=filter i]').first().click());
  await pause(page, 1500);
  return dialog(page);
}

/** Removes the preset Pending chip in the filter and applies (every status listed). */
async function removePendingChip(page) {
  const panel = await openFilter(page);
  await panel.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
  await panel.getByRole('button', { name: /Apply Filters?/i }).last().click().catch(() => {});
  await pause(page, 2500);
}

/** "x to y of n" caption on the page, or ''. */
async function caption(page) {
  return (squash(await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').first().innerText().catch(() => '')).match(/\d+\s*to\s*\d+\s*of\s*\d+/i) || [''])[0];
}

/** Table rows as text, without the "No data" row. */
const dataRows = async (page) => (await tableRows(page)).filter((r) => r && !/^No data/i.test(r));

// ---------------- reading what is shown (truncation, tooltips, layout) ----------------

/**
 * Is the text of this element shown whole? Cut = an element inside it hides overflow (scrollWidth > clientWidth),
 * uses text-overflow: ellipsis or a line clamp, or the visible text itself ends in "…". A name cut by CSS still holds
 * its full text, so innerText alone cannot tell (the reason the step runner could not do these cases).
 */
async function cutInfo(loc) {
  if (!(await loc.count())) return { found: false, text: '', cut: null, title: '' };
  return loc.first().evaluate((root) => {
    const els = [root, ...root.querySelectorAll('*')];
    const cut = els.some((e) => {
      const cs = getComputedStyle(e);
      if (cs.display === 'inline') return false;
      const hides = /hidden|clip|auto|scroll/.test(`${cs.overflow} ${cs.overflowX} ${cs.overflowY}`);
      const wide = e.scrollWidth > e.clientWidth + 1;
      const clamp = cs.webkitLineClamp && cs.webkitLineClamp !== 'none' && e.scrollHeight > e.clientHeight + 1;
      return (hides && wide) || (cs.textOverflow === 'ellipsis' && wide) || clamp;
    });
    const text = (root.innerText || '').replace(/\s+/g, ' ').trim();
    const t = root.closest('[title]') || root.querySelector('[title]');
    return { found: true, text, cut: cut || /(…|\.\.\.)$/.test(text), title: t ? t.getAttribute('title') : '' };
  });
}

/** Full name shown whole by this element? { found, whole, text, cut }. */
async function shownWhole(loc, full) {
  const c = await cutInfo(loc);
  return { ...c, whole: c.found && !c.cut && squash(c.text).includes(full) };
}

/** A tooltip / title that gives a longer, uncut name starting like the cell's text. */
function fullFrom(tip, shown) {
  const start = shown.replace(/(…|\.\.\.)$/, '').trim();
  return !!tip && !/(…|\.\.\.)$/.test(tip) && tip.length >= start.length && tip.toLowerCase().includes(start.toLowerCase());
}

/**
 * Two Leave Status rows whose Leave Type names are long and similar: rows whose name is cut to "…" first, otherwise
 * two different names with the longest common start (8+ characters). Rows showing hours ("2 h") are preferred.
 */
function similarPair(rows) {
  const hours = (r) => /\d\s*h\b/i.test(r.row);
  const byHours = (list) => [...list.filter(hours), ...list.filter((r) => !hours(r))];
  const cut = byHours(rows.filter((r) => /(…|\.\.\.)$/.test(r.type)));
  if (cut.length >= 2) return cut.slice(0, 2);
  const uniq = [...new Map(rows.filter((r) => r.type.length >= 12).map((r) => [r.type, r])).values()];
  let best = null;
  for (const a of uniq) for (const b of uniq) {
    if (a.type >= b.type) continue;
    let p = 0; while (p < a.type.length && a.type[p].toLowerCase() === b.type[p].toLowerCase()) p++;
    const score = p + (hours(a) && hours(b) ? 1000 : 0);
    if (p >= 8 && (!best || score > best.score)) best = { score, pair: [a, b] };
  }
  return best ? best.pair : null;
}

/**
 * The Dashboard "Remaining Leave" card: finds the framed box around the title and measures every text in it.
 * outside = texts whose box leaves the card's box; cut = texts (or the card) clipped by overflow.
 */
async function remainingCard(page) {
  return page.evaluate(() => {
    const title = [...document.querySelectorAll(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) *')].find((e) => e.children.length === 0 && /^\s*Remaining Leave\s*$/i.test(e.textContent || ''));
    if (!title) return null;
    let card = title.parentElement;
    for (let i = 0; i < 6 && card && card.parentElement; i++) {
      const cs = getComputedStyle(card);
      const framed = parseFloat(cs.borderTopWidth) > 0 || cs.boxShadow !== 'none' || parseFloat(cs.borderTopLeftRadius) > 0;
      if (framed && /\d/.test(card.innerText)) break;
      card = card.parentElement;
    }
    const b = card.getBoundingClientRect();
    const leaves = [...card.querySelectorAll('*')].filter((e) => e.children.length === 0 && (e.textContent || '').trim());
    const outside = []; const cut = [];
    for (const e of leaves) {
      const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); const t = e.textContent.trim();
      if (r.width && (r.left < b.left - 1 || r.right > b.right + 1 || r.top < b.top - 1 || r.bottom > b.bottom + 1)) outside.push(t);
      if (cs.display !== 'inline' && e.scrollWidth > e.clientWidth + 1 && (/hidden|clip/.test(`${cs.overflow} ${cs.overflowX}`) || cs.textOverflow === 'ellipsis')) cut.push(t);
    }
    const cc = getComputedStyle(card);
    if (card.scrollWidth > card.clientWidth + 1 && /hidden|clip/.test(`${cc.overflow} ${cc.overflowX}`)) cut.push('(the card itself clips its content)');
    const text = card.innerText.replace(/\s+/g, ' ').trim();
    const value = ((text.match(/Remaining Leave\s*(-?[\d,]+(?:\.\d+)?\s*(?:h|hrs?|hours)?)/i) || [])[1] || '').trim();
    return { text, value, card: { left: Math.round(b.left), right: Math.round(b.right), width: Math.round(b.width) }, viewport: window.innerWidth, outside, cut };
  });
}

// ---------------- the cases ----------------

test.describe('E2E › Leave › LP cases the step language could not run (UI checks)', () => {
  test.slow();

  test('LP-DEF-17 Entitlement step marks each empty required field with a message @e2e @org-leave-policy @negative', async ({ page }) => {
    expected('Each time the blocking field is marked and a message explains it.');
    us3Only('Advanced Leave Builder (E04).');
    needsYes('LP-DEF-17', "may save a QA Auto leave type if an empty field is not refused; it is removed straight away");
    test.skip(!BRANCH(), 'Test data: the Run-as employee branch is missing (Step 4 Applicable to, when a Submit is reached).');
    test.setTimeout(90 * 60_000);
    // Required Entitlement fields in the case's order. Lists are emptied by re-choosing their value (E2E-LP-061);
    // a list that keeps its value cannot be left empty, so it is recorded and not counted.
    const FIELDS = [
      { name: "Effective After 'Unit'", list: [/^Unit/i, 'Day(s)', 0] },
      { name: "Effective After 'Count'", num: [/^Count/i, 0] },
      { name: "Effective After 'Status'", list: [/^(Status|From)/i, 'Date of Joining', 0] },
      { name: "'Accrual'", list: [ACCRUAL, 'Yearly', 0] },
      { name: "Accrual 'Day'", list: [/^Day/i, '1', 0] },
      { name: "Accrual 'Month'", list: [/^Month/i, 'January', 0] },
      { name: "'No.of Leaves'", num: [NO_OF, 0] },
      { name: "'Accrual Status'", list: [/Accrual Status/i, 'Current Accrual', 0, 'Current Accrual'] },
      { name: "'Reset'", list: [/^Reset/i, 'Yearly', 0] },
      { name: "Reset 'Day'", list: [/^Day/i, '31', 1] },
      { name: "Reset 'Month'", list: [/^Month/i, 'December', 1] },
      { name: "'Carry Forward'", list: [CARRY, 'Carry Forward', 0, 'Carry Forward'] },
      { name: "Carry Forward 'Count'", num: [/^Count/i, 1] },
      { name: "'Percentage/Unit'", list: [/Percentage/i, 'Percentage', 0, 'Percentage'] },
      { name: "'Max Limit'", num: [/Max Limit/i, 0] },
    ];
    const emptyIt = async (f, fd) => {
      if (fd.list) return unpick(f, ...fd.list);
      const b = box(f, ...fd.num);
      await b.fill('');
      const v = await b.inputValue().catch(() => '?');
      return { emptied: v === '', shows: v, control: b };
    };
    const results = [];          // { field, at, blocked, markedSelf, red, message, onHover } or { field, note }
    const saved = new Set();     // leave types a Submit created (deleted again)
    const fresh = () => toEntitlement(page, 'LP-DEF-17', { description: 'Entitlement validation re-test', validityFrom: D(2026, 1, 1) });
    try {
      await openLP(page);
      // 1. Basic Information, Levels of Approval → Step 3
      let cur = await fresh();
      // 4 (last part). Next on Step 3 with no entitlement period at all
      {
        const mark = await startToasts(page);
        await next(cur.f);
        const msg = (await toastTexts(page, mark, 5000)) || await messagesIn(cur.f);
        const stayed = await addButtonVisible(cur.f);
        results.push({ field: 'no entitlement period (Next)', at: 'Next', blocked: stayed, markedSelf: null, red: await redFields(cur.f), message: msg });
        if (!stayed) { await closeBuilder(page); cur = null; }
      }
      // 2–4. For each required field: fill every field, empty that one, Save (and go on to Submit if it saves)
      for (const fd of FIELDS) {
        if (!cur) { await goLP(page); cur = await fresh(); }
        const { f } = cur;
        await f.getByRole('button', { name: /Add (Another )?Entitlement Period/i }).first().click();
        await pause(page, 1000);
        await fillPeriod(f, PERIOD);
        const c = await emptyIt(f, fd);
        if (!c.emptied) { results.push({ field: fd.name, note: `could not be emptied (still shows "${c.shows}")` }); await cancelPeriod(f); continue; }
        const r = await saveAndRead(page, f, c.control);
        if (r.blocked) { results.push({ field: fd.name, ...r }); await cancelPeriod(f); continue; }
        // the period saved with the field empty: continue to Step 5 and Submit, as the case says
        const s = await submitFromEntitlement(page, f);
        results.push({ field: fd.name, savedPeriod: true, ...s, markedSelf: null });
        if (s.created) { saved.add(cur.name); if (await deleteType(page, cur.name)) saved.delete(cur.name); }
        else await closeBuilder(page);
        cur = null;
      }
      await closeBuilder(page);
      // Every tested field: blocked, marked (the field itself at Save; some field after a saved period) and explained
      const tested = results.filter((r) => !r.note);
      const ok = (r) => r.blocked && !!r.message && (r.markedSelf === null ? (r.field.startsWith('no entitlement') || r.red > 0) : r.markedSelf);
      const bad = tested.filter((r) => !ok(r)).map((r) => r.field);
      actual(results.map((r) => (r.note ? `${r.field}: ${r.note}`
        : `${r.field}: ${r.blocked ? `blocked at ${r.at}` : `NOT blocked (${r.at || 'Save'})`}${r.savedPeriod ? ' after the period saved' : ''}, field marked ${r.markedSelf ?? 'n/a'}, red fields ${r.red ?? 0}, message "${r.message || 'none'}"${r.onHover ? ' (only on hover)' : ''}`)).join('; '));
      if (bad.length) failureType('Known defect', `D-16 still present for: ${bad.join(', ')} (add the build number)`);
      expect(bad, 'fields left empty that were not blocked, marked and explained').toEqual([]);
    } finally {
      await closeBuilder(page);
      for (const n of saved) await deleteType(page, n);
    }
  });

  test('LP-HAP-01 Apply Leave hours labels and placeholders @e2e @org-leave-policy', async ({ page }) => {
    expected("'Available Leave (hours)', 'Hours charged', 'Remaining Leave (hours)'. Placeholders match the labels.");
    us3Only('hourly leave (Unit = Hours).');
    needsYes('LP-HAP-01', "creates a QA Auto hours leave type for the Run-as employee's branch; removed at the end");
    const hfix8 = testDataValue('H-FIX8');
    test.skip(!hfix8, 'Test data: "H-FIX8" has no value in your test data for this server (Test Data sheet, block "Hourly leave employees").');
    test.skip(squash(employeeFact('NAME')).toLowerCase() !== hfix8.toLowerCase(), `Test data: step 4 signs in as H-FIX8 — choose H-FIX8's login ("${hfix8}") as the Run-as employee.`);
    test.skip(!BRANCH(), 'Test data: H-FIX8\'s branch (Run-as employee branch) is missing (Applicable To).');
    test.setTimeout(90 * 60_000);
    const name = qaName('LP-HAP-01');
    try {
      // Precondition: the case's own hours policy (Unit Hours, Fixed hours, 5 working days, Yearly on 1 January,
      // Prorate No Prorate, Reset Yearly 31 December, no carry forward, Exceed Leave Balance Don't Allow,
      // Applicable To = H-FIX8's branch). Weekend / holiday counting and approver: left at the builder's defaults.
      await openLP(page);
      const { f } = await toEntitlement(page, 'LP-HAP-01', { name, unit: 'Hours', description: 'QA Auto hours policy', validityFrom: D(YEAR, 1, 1) });
      await addPeriod(f, { ...PERIOD, leaves: 40, prorate: 'No Prorate' }, 0);
      await next(f);
      await fillApplicable(f);
      await next(f);
      await pickIfNot(f, /Exceed Leave Balance/i, "Don't Allow").catch(() => {});
      const made = await clickRead(f, /^Submit$/i, 60_000);
      await closeBuilder(page);
      test.info().annotations.push({ type: 'Created data', description: `Hours leave type: ${name} (deleted at the end)` });
      expect(made, 'hours policy created').toMatch(/Success/i);
      // New Advanced types reach Apply Leave after 10–30 minutes: look every 2 minutes for up to 35
      const offered = await waitUntil(page, async () => {
        await applyFormFor(page, hfix8);
        await typeBox(page, true).click();
        await page.waitForTimeout(1500);
        const there = await option(page, name).count();
        await closeApplyList(page);
        return there > 0;
      }, { minutes: 35, everySec: 120, label: `${name} offered on Apply Leave for H-FIX8` });
      if (!offered) failureType('Environment issue', 'the new Advanced type was not offered on Apply Leave within 35 min (known 10–30 min delay)');
      expect(offered, 'the hours policy is offered on Apply Leave (Admin View, H-FIX8)').toBeTruthy();
      const day = weekday(addDays(today(), 1));
      /** Steps 1–3 on one form: choose the type and the day, read the three figure boxes. */
      const read = async (who) => {
        const apply = await applyFormFor(page, who);
        await typeBox(page, !!who).click();
        await page.waitForTimeout(800);
        await option(page, name).click();
        await pause(page, 1500);
        await apply.chooseDates(day);
        await pause(page, 1500);
        const boxes = await formBoxes(page);
        return [/^Available Leave/i, /^(Hours charged|Number of Leaves)/i, /^Remaining Leave/i]
          .map((re) => boxes.find((b) => re.test(b.label)) || { label: '(not found)', placeholder: '' });
      };
      // 1–3. Admin form (Apply Leave › Admin View, Employee Name = H-FIX8)
      const admin = await read(hfix8);
      // 4. The Employee's own form (signed in as H-FIX8)
      await signIn(page, 'employee');
      const own = await read(null);
      const show = (bs) => bs.map((b) => `"${b.label}" (placeholder "${b.placeholder}")`).join(', ');
      actual(`Day ${day.toDateString()}. Admin form: ${show(admin)}. Employee form: ${show(own)}.`);
      if ([...admin, ...own].some((b) => /Number of Leaves/i.test(b.placeholder))) failureType('Known defect', '26-Nov Bug 6 still present (hint "Number of Leaves")');
      for (const [form, boxes] of [['Admin', admin], ['Employee', own]]) {
        expect(boxes.map((b) => b.label), `${form} form labels`).toEqual(['Available Leave (hours)', 'Hours charged', 'Remaining Leave (hours)']);
        for (const b of boxes) expect(b.placeholder.toLowerCase(), `${form} form: placeholder of "${b.label}"`).toBe(b.label.toLowerCase());
      }
    } finally {
      await closeBuilder(page);
      await deleteType(page, name);
    }
  });

  test('LP-HDS-09 Dashboard Remaining Leave stays inside its card at phone width @e2e @org-leave-policy', async ({ page }) => {
    expected('The value stays inside the card.');
    us3Only('hourly leave display.');
    await signIn(page, 'admin');
    await goTo(page, null, 'Dashboard', '/app/dashboard');
    // The Remaining Leave card is on the User View of the Dashboard
    if (!(await page.getByText(/^\s*Remaining Leave\s*$/i).first().isVisible().catch(() => false))) {
      await page.getByRole('button', { name: /Switch to User View/i }).first().click().catch(() => {});
      await pause(page, 2500);
    }
    // 1. The card at the normal window width
    const wide = await remainingCard(page);
    expect(wide, 'Remaining Leave card found on the Dashboard').toBeTruthy();
    // Test data: a long value such as 123.75 hours (a short value cannot show the layout problem)
    test.skip(wide.value.replace(/[^\d.,-]/g, '').length < '123.75'.length,
      `Test data: the Remaining Leave card shows "${wide.value || 'no value'}"; the case needs a long hours value such as 123.75.`);
    const original = page.viewportSize();
    let narrow = null;
    try {
      // 2. Phone width (375 px)
      await page.setViewportSize({ width: 375, height: 812 });
      await pause(page, 2000);
      await page.getByText(/^\s*Remaining Leave\s*$/i).first().scrollIntoViewIfNeeded().catch(() => {});
      // 3. The whole value and its unit inside the card?
      narrow = await remainingCard(page);
    } finally {
      if (original) await page.setViewportSize(original);
    }
    actual(`Normal width: "${wide.text}" (value "${wide.value}", card ${wide.card.width}px). At 375 px: ${narrow ? `"${narrow.text}" (value "${narrow.value}"), card ${narrow.card.left}–${narrow.card.right}px of ${narrow.viewport}px; outside the card [${narrow.outside.join(' | ')}]; cut [${narrow.cut.join(' | ')}]` : 'card not found'}.`);
    expect(narrow, 'Remaining Leave card found at phone width').toBeTruthy();
    expect(narrow.outside, 'texts spilling over the card edge').toEqual([]);
    expect(narrow.cut, 'texts cut off inside the card').toEqual([]);
  });

  test('LP-HDS-12 Leave Status names of similar hours policies are readable @e2e @org-leave-policy', async ({ page }) => {
    expected('Names readable (full name or a tooltip).');
    us3Only('hourly leave display.');
    await signIn(page, 'admin');
    // 1. Leave Status › Admin View, every status (Pending chip removed) › Apply Filters
    const ls = new LeaveStatusPage(page);
    await ls.open();
    await ls.switchToAdmin.click();
    await pause(page, 2500);
    await removePendingChip(page);
    const col = (await tableHeaders(page)).findIndex((h) => /Leave Type/i.test(h));
    expect(col, 'Leave Type column').toBeGreaterThanOrEqual(0);
    const rows = await page.locator('tbody tr').evaluateAll((rs, c) => rs.map((r, i) => ({
      i, row: r.innerText.replace(/\s+/g, ' ').trim(), type: ((r.querySelectorAll('td')[c] || {}).innerText || '').replace(/\s+/g, ' ').trim(),
    })), col);
    const pair = similarPair(rows.filter((r) => r.type));
    test.skip(!pair, 'Test data: the list has no two leave types with similar long names (two hours policies with leaves, e.g. "LRN-SMK…") — add them first.');
    // 2. Read each name as shown, and point at it for a tooltip
    const seen = [];
    for (const r of pair) {
      const cell = page.locator('tbody tr').nth(r.i).locator('td').nth(col);
      const shown = await cutInfo(cell);
      let tip = await tipOn(page, cell.locator('*').last());
      if (!tip) tip = await tipOn(page, cell);
      const wholeOnScreen = !shown.cut && !/(…|\.\.\.)$/.test(r.type);
      seen.push({ type: r.type, cut: shown.cut, tip, title: shown.title, readable: wholeOnScreen || fullFrom(tip, r.type) || fullFrom(shown.title, r.type) });
    }
    actual(seen.map((s) => `"${s.type}": cut on screen ${s.cut}, tooltip "${s.tip || 'none'}", title "${s.title || 'none'}" → readable ${s.readable}`).join('; '));
    if (seen.some((s) => !s.readable)) failureType('Known defect', '26-Nov Bug 10 still present (names cut, no tooltip)');
    for (const s of seen) expect(s.readable, `"${s.type}" readable in full or through a tooltip`).toBe(true);
  });

  test('LP-MEP-06 At most 20 entitlement periods @e2e @org-leave-policy @negative', async ({ page }) => {
    expected('The 21st is not added. Message: "A leave type can have at most 20 entitlement periods."');
    us3Only('Advanced Leave Builder (E04).');
    test.setTimeout(60 * 60_000);
    await openLP(page);
    try {
      // 1–3. Basic Information (Validity To blank), Levels of Approval → Step 3
      const { f } = await toEntitlement(page, 'LP-MEP-06', { description: 'Twenty periods limit test', validityFrom: D(2026, 1, 1) });
      // 4–5. Periods 1–20: Effective After 0 … 19 Year(s) from Date of Joining, same Accrual and Reset
      for (let i = 0; i < 20; i++) await addPeriod(f, { ...PERIOD, after: i, afterUnit: 'Year(s)' }, i);
      // 6. Count the periods
      const cards20 = await cardCount(f);
      // 7. Add Another Entitlement Period once more
      const mark = await startToasts(page);
      await f.getByRole('button', { name: /Add Another Entitlement Period/i }).first().click().catch(() => {});
      await pause(page, 1500);
      const toast = await toastTexts(page, mark, 5000);
      const shown = `${toast} ${await messagesIn(f)} ${await textOf(f)}`;
      const formOpened = await periodFormOpen(f);
      if (formOpened) await cancelPeriod(f);
      const cards21 = await cardCount(f);
      actual(`Periods after 20 saves: ${cards20}; after the 21st click: ${cards21}; period form opened ${formOpened}; message "${toast || (shown.match(/[^.]*(at most|20|limit|maximum)[^.]*\.?/i) || ['none'])[0].trim()}". Nothing saved (builder closed with ✕).`);
      expect(cards20).toBe(20);
      expect(cards21, 'the 21st period is not added').toBe(20);
      expect(shown).toContain('A leave type can have at most 20 entitlement periods.');
    } finally {
      await closeBuilder(page);
    }
  });

  test('LP-VAL-03 Letters in No.of Leaves are refused @e2e @org-leave-policy @negative', async ({ page }) => {
    expected('Refused with a clear message next to the field (LV-POL-06). Nothing is saved. Letters cannot be typed, or are refused on Next.');
    us3Only('Advanced Leave Builder (E04).');
    needsYes('LP-VAL-03', "may save a QA Auto leave type if the letters are taken; removed at the end");
    test.skip(!BRANCH(), 'Test data: the Run-as employee branch is missing (Step 4 Applicable to, if the builder moves on).');
    let name = '';
    try {
      // 1–2. Basic Information (Validity From today), Levels of Approval → Step 3
      await openLP(page);
      const cur = await toEntitlement(page, 'LP-VAL-03', { description: 'Validation test', validityFrom: today() });
      const { f } = cur; name = cur.name;
      // 3. The period with "abc" typed (not filled: the browser driver refuses fill() of letters in a number box)
      await f.getByRole('button', { name: /Add Entitlement Period/i }).first().click();
      await pause(page, 1000);
      await fillPeriod(f, { ...PERIOD, leaves: null });
      const amount = box(f, NO_OF);
      await amount.fill('');
      await amount.pressSequentially('abc', { delay: 80 });
      // 4. What the box holds; Save; marked? message next to it?
      const typed = await amount.inputValue().catch(() => '?');
      const taken = /[a-z]/i.test(typed);
      const r = await saveAndRead(page, f, amount);
      const near = r.blocked ? await messageNear(amount) : '';
      let nextMsg = ''; let moved = false; let submitMsg = '';
      if (!r.blocked) {
        const mark = await startToasts(page);
        await next(f);
        nextMsg = (await toastTexts(page, mark, 5000)) || await messagesIn(f);
        moved = await onApplicable(f);
        // 5. The builder moved on: Applicable to, Restrictions defaults, Submit
        if (moved) { await fillApplicable(f); await next(f); submitMsg = await clickRead(f, /^Submit$/i, 60_000); }
      }
      // 6. Close the builder; was LP-VAL-03 saved?
      await closeBuilder(page);
      const listed = (await searchLP(page, name)).filter((x) => x.includes(name)).length;
      actual(`Typed "abc" → box holds "${typed}" (letters taken ${taken}); Save ${r.blocked ? `refused, field marked ${r.markedSelf}, message "${r.message || 'none'}"${r.onHover ? ' (only on hover)' : ''}, next to the field "${near || 'none'}"` : `accepted; Next → "${nextMsg || 'none'}", moved on ${moved}${moved ? `, Submit → "${submitMsg || 'none'}"` : ''}`}; leave type saved: ${listed > 0}.`);
      expect(listed, 'nothing is saved').toBe(0);
      if (taken) {
        // letters were taken: they must be refused (on Save or on Next) with a clear message
        expect(r.blocked || !moved, 'letters refused on Save or Next').toBe(true);
        if (r.blocked) { expect(r.markedSelf, 'No.of Leaves marked').toBe(true); expect(near, 'message next to No.of Leaves').not.toBe(''); }
        else expect(nextMsg, 'message when Next is refused').not.toBe('');
      }
    } finally {
      await closeBuilder(page);
      if (name) await deleteType(page, name);
    }
  });

  test('LP-VAL-20 300-character Leave Name is refused or shown in full @e2e @org-leave-policy @negative', async ({ page }) => {
    expected('Either refused with a message giving the limit, or saved in full and shown in full (wrapping) on every screen. It must never be cut off silently.');
    us3Only('Advanced Leave Builder (E04).');
    needsYes('LP-VAL-20', "may save a QA Auto leave type with a 300-character name; removed at the end");
    test.skip(!BRANCH(), 'Test data: the Run-as employee branch is missing (Step 4 Applicable to).');
    const who = EMP_NAME();
    test.setTimeout(90 * 60_000);
    // "QA Auto LP-VAL-20 <stamp> " followed by A's: 300 characters in total
    const key = `QA Auto LP-VAL-20 ${stamp()}`;
    const name = `${key} `.padEnd(300, 'A');
    let saved = false;
    try {
      await openLP(page);
      const f = await openAdvanced(page);
      // 2. Basic Information with the 300-character name; how many characters does Leave Name hold?
      await fillBasicInfo(f, { name, code: qaCode('LP-VAL-20'), description: 'Long name test', validityFrom: today() });
      const held = (await field(f, /^Leave Name/i).inputValue().catch(() => '')).length;
      // 3. Next: a message (with a limit)?
      const mark = await startToasts(page);
      await next(f);
      const nextMsg = [await toastTexts(page, mark, 5000), await messagesIn(f), await tipOn(page, field(f, /^Leave Name/i))].filter(Boolean).join(' / ');
      const refusedAtNext = await field(f, /^Leave Name/i).isVisible().catch(() => false);
      // 4. The builder moved on: Levels of Approval as it opens, one period, Applicable to, Restrictions defaults, Submit
      let submitMsg = '';
      if (!refusedAtNext) {
        await next(f);
        await addPeriod(f, PERIOD, 0);
        await next(f);
        await fillApplicable(f);
        await next(f);
        submitMsg = await clickRead(f, /^Submit$/i, 60_000);
      }
      await closeBuilder(page);
      saved = (await searchLP(page, key)).some((r) => r.includes(key));
      const screens = [];
      if (saved) {
        test.info().annotations.push({ type: 'Created data', description: `Leave type "${key}…" (300 characters; deleted at the end)` });
        // 5. Leave Policy list, then View Leave Policy
        screens.push(['Leave Policy list', await shownWhole(policyRow(page, key).locator('td').first(), name)]);
        await policyRow(page, key).getByText(key).first().click();
        await pause(page, 2000);
        const v = dialog(page);
        screens.push(['View Leave Policy', await shownWhole(v.getByText(key).first(), name)]);
        await v.getByRole('button', { name: /close|✕/i }).first().click().catch(() => {});
        await pause(page, 1000);
        // 6a. Leave Ledger: the name in the Leave Type choice (list option and the chosen value)
        await page.getByRole('button', { name: /^\s*Leave Ledger\s*$/i }).first().click();
        await pause(page, 1500);
        const lg = dialog(page);
        const choice = await sel(lg, /Leave Type/i);
        await choice.click();
        await page.keyboard.type(key, { delay: 30 });
        await pause(page, 2500);
        const opt = optionList(page).filter({ hasText: key }).first();
        screens.push(['Leave Ledger list', await shownWhole(opt, name)]);
        if (await opt.count()) { await opt.click(); await page.waitForTimeout(800); screens.push(['Leave Ledger choice', await shownWhole(choice, name)]); }
        await lg.getByRole('button', { name: /close|✕/i }).first().click().catch(() => {});
        // 6b. Apply Leave › Admin View for the Run-as employee (new Advanced types arrive after 10–30 min)
        const onApply = await waitUntil(page, async () => {
          await applyFormFor(page, who);
          await typeBox(page, true).click();
          await page.waitForTimeout(1500);
          const s = await shownWhole(optionList(page).filter({ hasText: key }).first(), name);
          await closeApplyList(page);
          return s.found ? s : null;
        }, { minutes: 35, everySec: 120, label: 'long-named type offered on Apply Leave' });
        if (!onApply) failureType('Environment issue', 'the new Advanced type did not reach Apply Leave within 35 min (known 10–30 min delay)');
        screens.push(['Apply Leave (Leave Type list)', onApply || { found: false, whole: false, text: '' }]);
        // 6c. Leave Balance › Admin View, same employee: the Leave Type cell
        await goTo(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
        await page.getByRole('button', { name: 'Switch to Admin View' }).click();
        await pause(page, 2000);
        await chooseBalanceEmployee(page, who);
        screens.push(['Leave Balance (Leave Type cell)', await shownWhole(page.locator('tbody tr').filter({ hasText: key }).first().locator('td').first(), name)]);
      }
      const refusal = [nextMsg, submitMsg].filter(Boolean).join(' / ');
      actual(`Leave Name held ${held} of 300 characters; Next ${refusedAtNext ? 'refused' : 'moved on'} ("${nextMsg || 'no message'}")${refusedAtNext ? '' : `; Submit → "${submitMsg || 'none'}"`}; saved ${saved}. ${screens.map(([w, s]) => `${w}: ${s.found ? `${s.whole ? 'whole name' : 'CUT'} (${(s.text || '').length} chars shown)` : 'not found'}`).join('; ')}`);
      if (!saved) {
        expect(refusal, 'the refusal message gives the length limit').toMatch(/\d+/);
        expect(refusal).toMatch(/character|length|limit|long|max/i);
      } else {
        expect(held, 'Leave Name kept all 300 characters (not cut silently)').toBe(300);
        for (const [where, s] of screens) {
          expect(s.found, `${where}: name found`).toBe(true);
          expect(s.whole, `${where}: whole name shown (wrapping, not cut)`).toBe(true);
        }
      }
    } finally {
      await closeBuilder(page);
      if (saved) await deleteType(page, key);
    }
  });

  test('LP-DEF-20 Leave Balance Admin View page 2 under sort shows the next rows @e2e @org-leave-policy', async ({ page }) => {
    expected('Page 2 shows the next rows, not page 1 again.');
    us3Only('re-test on the current US3 build.');
    await signIn(page, 'admin');
    // 1. Leave Balance › Switch to Admin View (when it lists nothing until an employee is chosen: the Run-as employee)
    await goTo(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
    await page.getByRole('button', { name: 'Switch to Admin View' }).click();
    await pause(page, 2500);
    let scope = 'Admin View list';
    if (!(await dataRows(page)).length) { await chooseBalanceEmployee(page, EMP_NAME()); scope = `Admin View for ${EMP_NAME()}`; }
    // 2. Sort by a column heading (Leave Type, else the employee column); first and last rows of page 1
    const head = page.locator('thead th').filter({ hasText: /Leave Type/i }).first()
      .or(page.locator('thead th').filter({ hasText: /Employee/i }).first()).first();
    const headName = squash(await head.innerText().catch(() => '?'));
    await head.click();
    await pause(page, 2000);
    const c1 = await caption(page);
    const p1 = await dataRows(page);
    const total = Number((c1.match(/of\s*(\d+)/i) || [])[1] || 0);
    test.skip(total <= p1.length, `Test data: the sorted list has one page only (${c1 || `${p1.length} rows`}); the case needs more rows than one page.`);
    // 3. Page 2 with the paging control
    await page.getByRole('button', { name: /next page/i }).or(page.getByRole('button', { name: /^2$/ })).first().click();
    await pause(page, 2500);
    const c2 = await caption(page);
    const p2 = await dataRows(page);
    // 4. Any row of page 2 already on page 1?
    const repeats = p2.filter((r) => p1.includes(r));
    actual(`${scope}, sorted by "${headName}". Page 1 (${c1}): first "${p1[0]}", last "${p1[p1.length - 1]}". Page 2 (${c2 || 'no caption'}): first "${p2[0] || 'none'}", last "${p2[p2.length - 1] || 'none'}". Rows repeated from page 1: ${repeats.length}.`);
    if (repeats.length) failureType('Known defect', 'Findings Register item still present: page 2 repeats page 1 under sort (add the build number)');
    expect(p2.length, 'page 2 shows rows').toBeGreaterThan(0);
    expect(repeats, 'rows of page 1 repeated on page 2').toEqual([]);
  });

  // ---- end of cases ----
});
