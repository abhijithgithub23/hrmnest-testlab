// ------------------------------------------------------------------
// E2E — 04. Organization › Leave Policy — five Leave Test Cases v4 cases that need an employee created during the run
// (LP-DEF-15, LP-EFF-07, LP-ELG-08, LP-HAC-06, LP-HAC-21). They were "run by hand" because the step runner does not
// create employees. Source: Obsidian HRMNest/Leave Test Cases v4/_build/steplang/spec_newemp.json (scenario,
// preconditions, steps, expected, manual_reason). One test per case; the title starts with the case ID so the result
// attaches to it. Added 02-Dec-2026, not run.
//
// Who does what
//   • Everything is done by the Run-as Admin in your organisation: the leave type and the employee must be in the
//     same organisation as the Run-as employee.
//   • The new employee is made with the app's own Add Employee form: "QA LP <case> <stamp>", a temp-mail address
//     (the temp-mail window is left open for the tester), Title Ms., the first Job Type / Designation / Department
//     offered, Supervisor "Not Applicable", an 8-hour Working hour when one is offered, Shift Type Fixed, Work Permit
//     Not Required. Branch = the Run-as employee's branch as HRMNest shows it on the Active Employees card (the test
//     data "Run-as employee branch" only when the card cannot be read). Joining date = today or today − 3 days,
//     computed on the run day; Confirmation Date = the 15th, three months after joining. Nothing is a fixed tenant
//     value: other testers have other data.
//   • The leave type is built in the Advanced Leave Builder (US3 only), named "QA Auto LP-<case> <stamp>", on the same
//     branch, and removed again at the end (finally).
// Not undone
//   • A created employee cannot be deleted: every case needs the tester's yes (needsYes) and writes the employee to the
//     clean-up list (logCleanup) as soon as Add was pressed.
// Deviations from the case text (recorded in each result)
//   • Applicable to = the Run-as employee's branch, not "every branch" (LP-DEF-15 / LP-ELG-08): CLAUDE.md rule 7
//     keeps side effects to one branch in the shared organisation.
//   • Levels of Approval is left as it opens: on US3 the levels are HR + Supervisor, ticked and locked together
//     (E2E-LP-073), so "Supervisor only" cannot be set (as in 04-leave-lp-ui.spec.js).
//   • Apply Leave for the new employee is read by Admin (Apply Leave › Switch to Admin View › the new employee): the new
//     employee has no login in this run (its password is only in the welcome mail, which the run never opens).
//   • Gender and Marital Status of the new employee are on the Personal tab and are not filled (the leave types use
//     Gender All and every Marital Status).
// App rules kept: no Escape inside an HRMNest form (form lists and calendars are closed with their own button), no
// networkidle waits, locators scoped to the open sheet. Helpers are copied from 04-leave-lp-ui / 04-leave-lp-flows /
// 04-leave-builder-advanced / 05-employee-add-basic and kept local.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, needsYes, signIn, tableHeaders, tableRows, startToasts, toastTexts, stamp, field, fill, dialog } = require('../../utils/sanity');
const { pickDate, dayLabel, addDays, MONTHS } = require('../../utils/datePicker');
const { envKey, employeeFact, needEmployee, orgName } = require('../../config/environments');
const { waitUntil, logCleanup } = require('../../utils/timeTravel');
const { ApplyLeavePage } = require('../../pages/LeavePages');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { createInbox } = require('../../utils/tempMail');
const { expectEmployeeAdded } = require('../../utils/employeeAdded');

const YEAR = new Date().getFullYear();
const D = (y, m, d) => new Date(y, m - 1, d);
const today = () => addDays(new Date(), 0);
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const squash = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const clock = () => new Date().toLocaleTimeString('en-GB');
const num = (v) => { const m = String(v ?? '').match(/-?\d+(?:\.\d+)?/); return m ? Number(m[0]) : NaN; };
const qaName = (id) => `QA Auto ${id} ${stamp()}`;
const qaCode = (id) => `QALP${id.replace(/\D/g, '')}${stamp().slice(-3)}`;

// labels in the entitlement period form (Step 3), as in 04-leave-lp-ui.spec.js
const ACCRUAL = /^Accrual\s*\*?\s*$/i;            // the Accrual section's frequency list (not "Accrual Status")
const CARRY = /^Carry Forward\s*\*?\s*$/i;         // the Carry Forward kind list
const NO_OF = /No\.? ?of (Leaves|hours)/i;          // the credit amount ("No. of hours" for an hours policy)

// ---------------- small rules ----------------

/** Case runs only on US3 (Advanced Leave Builder, Leave Ledger, hourly leave). */
function us3Only(why) { test.skip(envKey !== 'us3', `US3 only: ${why}`); }

/** Marks the failure as the known defect when it is still there (the intended rule is asserted after it). */
function stillPresent(isPresent, id) { if (isPresent) failureType('Known defect', `${id} still present (add the build number)`); }

/** The Run-as employee (the "existing employee" of the cases, and the source of the branch); skips as test data when missing. */
function runAsEmployee() {
  const name = needEmployee('NAME', 'the Run-as employee is the existing employee on Leave Balance and gives the branch the new employee joins');
  return { name, key: name.split(/\s+/)[0], match: name };
}

/** Opens an app address and waits for an element that shows the page is ready (never networkidle). */
async function go(page, path, ready) {
  await page.goto(path, { waitUntil: 'domcontentloaded' });
  if (ready) await ready.waitFor({ timeout: 120_000 }).catch(() => {});
  await page.waitForTimeout(2000);
}

const optionList = (page) => page.locator('[cmdk-item], [role=option]').filter({ visible: true });
const option = (page, v) => optionList(page).filter({ hasText: new RegExp(`^\\s*${esc(v)}\\s*$`, 'i') }).first();

// ---------------- the Run-as employee's branch, read from HRMNest ----------------

/** Text of the Run-as employee's card on Employee Profile › Active Employees (ID, name, designation, department, branch). */
async function cardLines(page, name) {
  const list = new EmployeeListPage(page);
  await list.open();
  await list.searchFor(name);
  await page.waitForTimeout(1500);
  const hit = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(name, { exact: true }).first();
  if (!(await hit.count())) return [];
  const near = await hit.locator('xpath=ancestor::div[3]').innerText().catch(() => '');
  return near.split('\n').map(squash).filter(Boolean);
}

/** Option texts of a list on the Add Employee form; the list is closed again with its own button (never Escape). */
async function formOptions(form, label) {
  const page = form.page;
  const dd = await form.dropdown(label);
  await dd.scrollIntoViewIfNeeded();
  await dd.click();
  await page.waitForTimeout(800);
  const texts = (await page.locator('[cmdk-item]').filter({ visible: true }).allInnerTexts()).map(squash).filter((t) => t && !/Add New/i.test(t));
  await dd.click({ force: true }).catch(() => {});
  await page.waitForTimeout(400);
  return texts;
}

/**
 * The Run-as employee's branch: the line of their Active Employees card that is one of the Branch options of the Add
 * Employee form (opened only to read the list; nothing is saved). Falls back to the test data "Run-as employee branch"
 * when it is offered there; otherwise the test skips as test data. Returns { branch, how, card }.
 */
async function runAsBranch(page, runAs) {
  const lines = await cardLines(page, runAs.name);
  const form = new AddEmployeePage(page);
  await form.open();
  const options = await formOptions(form, 'Branch');
  const bare = lines.map((l) => l.replace(/^Branch\s*:?\s*/i, '').toLowerCase());
  const matches = options.filter((o) => bare.includes(o.toLowerCase())).sort((a, b) => b.length - a.length);
  let branch = matches[0] || '';
  let how = 'Active Employees card';
  if (!branch) {
    const fact = employeeFact('BRANCH');
    if (fact && options.some((o) => o.toLowerCase() === fact.toLowerCase())) { branch = options.find((o) => o.toLowerCase() === fact.toLowerCase()); how = 'test data "Run-as employee branch" (not readable on the card)'; }
  }
  test.skip(!branch, `Test data: the branch of ${runAs.name} could not be read (Active Employees card "${lines.join(' | ') || 'not found'}"; Add Employee branches ${options.join(', ') || 'none'}) — fill "Run-as employee branch" in your test data.`);
  return { branch, how, card: lines.join(' | ') };
}

// ---------------- Add Employee form (no Escape: lists and calendars close with their own control) ----------------

/**
 * Opens a list on the Add Employee form and picks an option: `want` = exact text, or a function (texts) → index,
 * or nothing for the first real option ("Add New" is never picked). Returns the text chosen.
 */
async function formPick(form, label, want) {
  const page = form.page;
  const dd = await form.dropdown(label);
  await dd.scrollIntoViewIfNeeded();
  await dd.click();
  await page.waitForTimeout(600);
  const items = page.locator('[cmdk-item]').filter({ visible: true }).filter({ hasNotText: /Add New/i });
  await items.first().waitFor({ timeout: 15_000 }).catch(() => {});
  let item = items.first();
  if (typeof want === 'string') item = items.filter({ hasText: new RegExp(`^\\s*${esc(want)}\\s*$`, 'i') }).first();
  else if (typeof want === 'function') { const i = want((await items.allInnerTexts()).map(squash)); item = items.nth(i >= 0 ? i : 0); }
  if (!(await item.count())) {
    await dd.click({ force: true }).catch(() => {});
    throw new Error(`The "${label}" list has no option ${typeof want === 'string' ? `"${want}"` : 'to choose'} — add one in Organization first`);
  }
  const text = squash(await item.innerText());
  await item.click();
  await page.waitForTimeout(400);
  return text;
}

/**
 * Picks an exact date (past or future) in the calendar under a label on the Add Employee form: month / year lists when
 * the calendar has them, else the ‹ › arrows counted from the month the calendar shows; then the day. A calendar that
 * stays open is closed by clicking its opener again (as utils/datePicker dateDisabled does). Adapted from
 * AddEmployeePage.pickExactDate and utils/datePicker pickDate, without Escape.
 */
async function pickFormDate(form, label, date) {
  const page = form.page;
  const opener = await form.controlUnder(label, 'button, input');
  await opener.scrollIntoViewIfNeeded();
  await opener.click();
  const cal = page.locator('[role="dialog"]').last();
  await cal.waitFor({ timeout: 15_000 });
  const selects = cal.locator('select');
  if ((await selects.count()) >= 2) {
    await selects.nth(0).selectOption(String(date.getMonth()));
    await selects.nth(1).selectOption(String(date.getFullYear()));
  } else {
    const shown = (squash(await cal.innerText().catch(() => '')).match(new RegExp(`(${MONTHS.join('|')}) (\\d{4})`)) || []);
    const from = shown[1] ? Number(shown[2]) * 12 + MONTHS.indexOf(shown[1]) : new Date().getFullYear() * 12 + new Date().getMonth();
    const diff = date.getFullYear() * 12 + date.getMonth() - from;
    for (let i = 0; i < Math.abs(diff); i++) {
      const arrow = diff > 0
        ? cal.locator('button[name="next-month"], button[aria-label*="next" i], .rdp-nav_button_next').first()
        : cal.locator('button[name="previous-month"], button[aria-label*="prev" i], .rdp-nav_button_previous').first();
      if (await arrow.count()) await arrow.click(); else await cal.locator('button:has(svg)').nth(diff > 0 ? 1 : 0).click();
      await page.waitForTimeout(250);
    }
  }
  const byLabel = cal.locator(`button[aria-label*="${dayLabel(date)}"]`).first();
  if (await byLabel.count()) await byLabel.click();
  else {
    const i = await cal.evaluate((c, day) => [...c.querySelectorAll('button, [role="gridcell"]')]
      .findIndex((x) => x.textContent.trim() === String(day) && !/outside/i.test(`${x.className} ${x.parentElement?.className || ''}`) && !x.disabled), date.getDate());
    if (i < 0) throw new Error(`Day ${iso(date)} not found in the ${label} calendar`);
    await cal.locator('button, [role="gridcell"]').nth(i).click();
  }
  await page.waitForTimeout(500);
  if (await cal.isVisible().catch(() => false)) await opener.click({ force: true }).catch(() => {});
}

/** Length in hours of a Working hour option such as "General (09:00 AM to 05:00 PM)"; NaN when not readable. */
function hoursSpan(text) {
  const t = String(text).match(/(\d{1,2}):(\d{2})\s*([AP]M)\s*to\s*(\d{1,2}):(\d{2})\s*([AP]M)/i);
  if (!t) return NaN;
  const mins = (h, m, ap) => ((Number(h) % 12) + (/p/i.test(ap) ? 12 : 0)) * 60 + Number(m);
  let d = mins(t[4], t[5], t[6]) - mins(t[1], t[2], t[3]);
  if (d <= 0) d += 1440;
  return d / 60;
}

/**
 * Adds a QA employee with the app's own Add Employee form (Admin). Logs the employee to the clean-up list as soon as
 * Add was pressed (employees cannot be deleted), then checks it is on the Active Employees list.
 * Returns { name, key, match, mail, doj, branch, workingHour, shiftType, id, message, savedAt }.
 */
async function createQaEmployee(page, browser, { caseId, doj, branch }) {
  // letters only (every existing spec uses letters-only last names; digits / hyphens may be refused by the form):
  // digits become A–J, anything else is dropped — e.g. "LP DEFAE CDEFG…"
  const toLetters = (s) => String(s).replace(/[^A-Za-z0-9]/g, '').replace(/\d/g, (d) => 'ABCDEFGHIJ'[Number(d)]);
  const key = toLetters(stamp());
  const last = `LP ${toLetters(caseId.replace(/^LP-/, ''))} ${key}`;
  const emp = { name: `QA ${last}`, key, match: key, doj, branch, mail: '', workingHour: '', shiftType: '', id: '', message: '', savedAt: '' };
  // the temp-mail window is left open on purpose (utils/tempMail.js: the tester opens the welcome mail there)
  const inbox = await createInbox(await browser.newContext());
  emp.mail = inbox.address;
  const form = new AddEmployeePage(page);
  await form.open();
  await formPick(form, 'Job Type');
  emp.id = await form.acceptAutoGeneratedId().catch(() => '');        // pop-up after choosing the Job Type
  await formPick(form, 'Title', 'Ms.');
  await form.firstName.fill('QA');
  await form.lastName.fill(last);
  await form.workEmail.fill(inbox.address);
  await formPick(form, 'Branch', branch);
  await formPick(form, 'Designation');
  await formPick(form, 'Department');
  await pickFormDate(form, 'Date of Join', doj);
  await pickFormDate(form, 'Confirmation Date', D(doj.getFullYear(), doj.getMonth() + 4, 15));   // the 15th, three months after joining
  await form.tickSupervisorNotApplicable();
  // an 8-hour Working hour when one is offered (the hourly cases ask for it), else the first one (recorded)
  emp.workingHour = await formPick(form, 'Working hour', (texts) => texts.findIndex((t) => hoursSpan(t) === 8));
  emp.shiftType = squash(await (await form.dropdown('Shift Type')).innerText().catch(() => ''));
  if (!/Fixed/i.test(emp.shiftType)) emp.shiftType = await formPick(form, 'Shift Type', 'Fixed').catch(() => emp.shiftType);
  await formPick(form, 'Work Permit', 'Not Required');
  // Add; temp-mail.org recycles addresses: when HRMNest says the e-mail exists, take a new address and add again (max 3)
  for (let attempt = 1; attempt <= 3; attempt++) {
    const mark = await startToasts(page);
    await form.save();
    emp.message = await toastTexts(page, mark, 120_000, /Success|exists|error|select|limit|required/i);
    if (!/already exists/i.test(emp.message) || attempt === 3) break;
    test.info().annotations.push({ type: 'Note', description: `Attempt ${attempt}: the temp-mail address was already used in HRMNest — added again with a new address.` });
    emp.mail = await inbox.renew();
    await form.workEmail.fill(emp.mail);
  }
  emp.savedAt = clock();
  logCleanup(`QA employee "${emp.name}" (${emp.mail}), joining ${iso(doj)}, branch ${branch}, added in ${orgName()} by ${caseId} (message "${emp.message || 'none'}") — employees cannot be deleted: terminate it by hand when it is no longer needed.`);
  await expectEmployeeAdded(page, { message: emp.message, name: emp.name });
  test.info().annotations.push({ type: 'Created data', description: `Employee ${emp.name} (${emp.mail}), joining ${iso(doj)}, branch ${branch} — permanent` });
  return emp;
}

// ---------------- Leave Policy list (copied from 04-leave-lp-ui.spec.js) ----------------

/** Signs in as Admin and opens Organization › Leave Policy. */
async function openLP(page) {
  await signIn(page, 'admin');
  await go(page, '/app/organization/leavepolicy', page.getByRole('button', { name: /Leave Builder/i }).first());
}

const policyRow = (page, name) => page.locator('tbody tr').filter({ hasText: name }).first();

/** Types into "Search by Name and Press Enter" and presses Enter; returns the rows. */
async function searchLP(page, text) {
  const box = page.getByPlaceholder(/Search by Name/i).first();
  await box.fill(text);
  await box.press('Enter');
  await page.waitForTimeout(2500);
  return tableRows(page);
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
  await page.waitForTimeout(2000);
}

/** Deletes a "QA Auto …" leave type this test saved (🗑️ → Remove, a plain overlay); a failure goes to the clean-up list. */
async function deleteType(page, name) {
  if (!/^QA Auto /.test(name)) { logCleanup(`Not deleted (not a QA Auto name): "${name}" in ${orgName()}.`); return false; }
  try {
    await openLP(page);
    if (!(await searchLP(page, name)).some((r) => r.includes(name))) return true;      // never saved, or already gone
    await deleteIcon(page, name);
    await page.getByRole('button', { name: /^Remove$/i }).last().click();
    await page.waitForTimeout(2500);
    if ((await searchLP(page, name)).some((r) => r.includes(name))) throw new Error('still listed after Remove');
    test.info().annotations.push({ type: 'Note', description: `Deleted the leave type "${name}" again.` });
    return true;
  } catch (err) {
    logCleanup(`Leave type "${name}" created in ${orgName()} by ${test.info().title.split(' ')[0]} could not be deleted (${String(err.message).split('\n')[0]}) — delete it by hand.`);
    return false;
  }
}

// ---------------- Advanced builder controls (copied from 04-leave-lp-ui.spec.js; never Escape: it closes the builder) ----------------

/** The Add Leave Policy sheet (found by its own text, so an open calendar or list never stands in for it). */
const builder = (page) => page.locator('[role=dialog]').filter({ hasText: /Add Leave Policy|Basic Information/i }).last();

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

/** Chooses the first of `values` the list offers (e.g. Reset Day "Last Day", else "31"); returns the one chosen. */
async function pickOneOf(f, label, values, n = 0) {
  const page = f.page();
  const c = await sel(f, label, n);
  const now = (await shows(c)).toLowerCase();
  const already = values.find((v) => now === v.toLowerCase());
  if (already) return already;
  await c.click();
  await page.waitForTimeout(600);
  for (const v of values) {
    const o = option(page, v);
    if (await o.count()) { await o.click(); await closeList(page); return v; }
  }
  await closeList(page);
  throw new Error(`the list offers none of ${values.join(' / ')}`);
}

/** Ticks several options of a multi-select (a fresh form: nothing ticked yet). */
async function pickMany(f, label, values) {
  const page = f.page();
  await (await sel(f, label)).click();
  await page.waitForTimeout(600);
  for (const v of values) { const o = option(page, v); if (await o.count()) await o.click(); }
  await closeList(page);
}

/** Ticks every option of a multi-select ("All" alone when the list has one). Returns what was ticked. */
async function pickEvery(f, label) {
  const page = f.page();
  await (await sel(f, label)).click();
  await page.waitForTimeout(800);
  const texts = (await optionList(page).allInnerTexts()).map(squash).filter(Boolean);
  const all = texts.find((t) => /^All$/i.test(t));
  const chosen = all ? [all] : texts;
  for (const v of chosen) { const o = option(page, v); if (await o.count()) await o.click(); }
  await closeList(page);
  return chosen;
}

/** Ticks / unticks a check box or switch found by its label. */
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

/** + Leave Builder, then the "Advanced Leave Builder" link; skips when this build has none. */
async function openAdvanced(page) {
  await page.getByRole('button', { name: /Leave Builder/i }).first().click();
  await page.waitForTimeout(2000);
  const adv = dialog(page).getByText(/^\s*Advanced Leave Builder\s*$/i).first();
  test.skip(!(await adv.count()), 'Advanced Leave Builder not on this server/build (E04).');
  await adv.click();
  await page.waitForTimeout(1500);
  return builder(page);
}

/** Next in the wizard. */
async function next(f) {
  await f.getByRole('button', { name: /^Next$/i }).last().click();
  await f.page().waitForTimeout(1200);
}

/** ✕ on the builder: closes without saving. */
async function closeBuilder(page) {
  const f = builder(page);
  if (await f.isVisible().catch(() => false)) await f.getByRole('button', { name: /close|✕/i }).first().click().catch(() => {});
  await page.waitForTimeout(1200);
}

/** Clicks a button and returns the toast text seen afterwards. */
async function clickRead(f, name, waitMs = 60_000, pattern = /Success|Successfully|Error|exists|required|invalid|fail|expired|limit/i) {
  const page = f.page();
  const mark = await startToasts(page);
  await f.getByRole('button', { name }).last().click();
  return toastTexts(page, mark, waitMs, pattern);
}

// ---------------- builder steps ----------------

/** Step 1 – Basic Information (Type Paid, Employee Visibility Yes, Unit Days or Hours, Validity From 1 January, Validity To blank). */
async function fillBasicInfo(f, o) {
  await fill(f, /^Leave Name/i, o.name);
  await fill(f, /^Leave Code/i, o.code);
  await pickIfNot(f, /^Type/i, 'Paid').catch(() => {});
  await pickIfNot(f, /Employee Visibility/i, 'Yes').catch(() => {});
  await radio(f, o.unit || 'Days').catch(() => {});
  if (o.unit === 'Hours') {
    await radio(f, /^\s*Fixed hours\s*$/i).catch(() => {});                 // Entitlement in hours = Fixed hours
    await box(f, /Working days per week/i).fill('5').catch(() => {});
  }
  await fill(f, /^Description/i, o.description || 'QA Auto');
  await pickIn(f, /Validity From/i, D(YEAR, 1, 1));
}

/**
 * Step 3 – one Entitlement Period: Effective After p.after p.afterUnit from Date of Joining; Accrual Yearly on 1 January,
 * p.amount, Current Accrual; Reset Yearly on p.resetDay ("31" or "Last Day") December; Carry Forward 0 %, Max Limit 0;
 * Prorate Accrual ticked with p.prorate, or unticked when p.prorate is empty. Saved with Save.
 */
async function addPeriod(f, p) {
  const page = f.page();
  await f.getByRole('button', { name: /Add Entitlement Period/i }).first().click();
  await page.waitForTimeout(1000);
  await box(f, /^Count/i, 0).fill(String(p.after ?? 0));
  await pickIfNot(f, /^Unit/i, p.afterUnit || 'Day(s)');
  await pickIfNot(f, /^(Status|From)/i, 'Date of Joining');
  await pickIfNot(f, ACCRUAL, 'Yearly');
  await pickIfNot(f, /^Day/i, '1', 0);
  await pickIfNot(f, /^Month/i, 'January', 0).catch(() => {});
  await box(f, NO_OF).fill(String(p.amount));
  await pickIfNot(f, /Accrual Status/i, 'Current Accrual', 0, 'Current Accrual').catch(() => {});
  await pickIfNot(f, /^Reset/i, 'Yearly');
  p.resetDayChosen = await pickOneOf(f, /^Day/i, p.resetDay === 'Last Day' ? ['Last Day', '31'] : ['31'], 1);
  await pickIfNot(f, /^Month/i, 'December', 1);
  await pickIfNot(f, CARRY, 'Carry Forward', 0, 'Carry Forward').catch(() => {});
  await pickIfNot(f, /Percentage/i, 'Percentage', 0, 'Percentage').catch(() => {});
  await box(f, /^Count/i, 1).fill('0').catch(() => {});
  await box(f, /Max Limit/i).fill('0').catch(() => {});
  if (p.prorate) {
    await tick(f, /Prorate Accrual/i);
    await pickIfNot(f, /Prorate Accrual/i, p.prorate).catch(() => {});
  } else await tick(f, /Prorate Accrual/i, false).catch(() => {});
  await f.getByRole('button', { name: /^Save$/i }).filter({ visible: true }).last().click();
  await page.waitForTimeout(1200);
}

/** Step 4 – Applicable to: Gender All, every Marital Status, one branch. Returns the Marital Status values ticked. */
async function fillApplicable(f, branch) {
  await pickIfNot(f, /^Gender/i, 'All').catch(() => {});
  const marital = await pickEvery(f, /Marital Status/i).catch(() => []);
  await pickMany(f, /^Branch/i, [branch]);
  return marital;
}

/** Step 5 – Restrictions: Exceed Leave Balance = Don't Allow (a radio group or a list, depending on the build). */
async function dontAllowExceed(f) {
  const block = f.getByText(/Exceed Leave Balance/i).first().locator('xpath=ancestor::div[2]');
  const r = block.getByRole('radio', { name: /Don.t Allow/i });
  if (await r.count()) { await r.first().click(); return; }
  await pickIfNot(f, /Exceed Leave Balance/i, "Don't Allow").catch(() => block.getByText(/Don.t Allow/i).first().click().catch(() => {}));
}

/**
 * Organization › Leave Policy › + Leave Builder › Advanced: Basic Information → Levels of Approval (left as it opens,
 * see the file header) → Entitlement → Applicable to → Restrictions (o.restrictions) → Submit. Moves only with Next.
 * Returns { msg, at, marital }.
 */
async function createType(page, o) {
  await openLP(page);
  const f = await openAdvanced(page);
  await fillBasicInfo(f, o);
  await next(f);
  await next(f);
  await addPeriod(f, o.period);
  await next(f);
  const marital = await fillApplicable(f, o.branch);
  await next(f);
  if (o.restrictions) await o.restrictions(f);
  const msg = await clickRead(f, /^Submit$/i, 60_000);
  const at = clock();
  await closeBuilder(page);
  if (/Success/i.test(msg)) test.info().annotations.push({ type: 'Created data', description: `Advanced leave type "${o.name}" (${orgName()}, branch ${o.branch}) — deleted at the end` });
  return { msg, at, marital };
}

// ---------------- Leave Balance / Apply Leave (adapted from 04-leave-lp-flows and 04-leave-lp-ui) ----------------

/** Picks an employee in a searchable list: types emp.key (the stamp for a new employee), picks the option holding emp.match. */
async function chooseEmployee(page, combo, emp) {
  await combo.click();
  await page.waitForTimeout(600);
  await page.keyboard.type(emp.key, { delay: 40 });
  await page.waitForTimeout(1500);
  const o = optionList(page).filter({ hasText: emp.match }).first();
  if (!(await o.count())) { await combo.click({ force: true }).catch(() => {}); return false; }
  await o.click();
  return true;
}

/** Rows of the Leave Balance table shown now: { type: { total, applied, balance } }. */
async function readRowsHere(page) {
  const h = await tableHeaders(page);
  const col = (re) => h.findIndex((x) => re.test(x));
  const [ti, ai, bi] = [col(/^Total/i), col(/Applied/i), col(/^Leave Balance|^Balance/i)];
  const rows = await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())));
  const map = {};
  for (const c of rows) if (c[0] && !/No data/i.test(c[0])) map[squash(c[0])] = { total: num(c[ti]), applied: num(c[ai]), balance: num(c[bi]), text: c.join(' | ') };
  return map;
}

/** Admin: Leave Balance › Switch to Admin View › the employee. Returns the rows, or null when the employee is not offered. */
async function balancesFor(page, emp) {
  await go(page, '/app/leave/leavebalance', page.getByRole('button', { name: /Switch to (Admin|User) View/i }).first());
  const sw = page.getByRole('button', { name: 'Switch to Admin View' });
  if (await sw.isVisible().catch(() => false)) { await sw.click(); await page.waitForTimeout(2000); }
  if (!(await chooseEmployee(page, page.getByRole('combobox').first(), emp))) return null;
  await page.waitForTimeout(3000);
  return readRowsHere(page);
}

/** The row of a leave type (an hours type is listed as "<name> (hours)"), or null. */
const rowOf = (rows, type) => { const k = Object.keys(rows || {}).find((x) => x.includes(type)); return k ? { name: k, ...rows[k] } : null; };

/** Polls Leave Balance every minute (up to 30 min) until the type is listed for the employee. Returns { row, minutes }. */
async function waitForRow(page, emp, type) {
  const start = Date.now();
  const row = await waitUntil(page, async () => rowOf(await balancesFor(page, emp), type), { minutes: 30, everySec: 60, label: `"${type}" on ${emp.name}'s Leave Balance` });
  return { row: row || null, minutes: Math.round((Date.now() - start) / 60_000) };
}

/** Polls Leave Balance every minute (up to 30 min) until the employee has any leave type at all (their leave types were given). */
async function waitForAnyRows(page, emp) {
  const start = Date.now();
  const rows = await waitUntil(page, async () => { const r = await balancesFor(page, emp); return r && Object.keys(r).length ? r : null; },
    { minutes: 30, everySec: 60, label: `any leave type on ${emp.name}'s Leave Balance` });
  return { rows: rows || null, minutes: Math.round((Date.now() - start) / 60_000) };
}

/** Admin: Apply Leave › Switch to Admin View › the employee › the Leave Type list. Returns { picked, offered, list }. */
async function offeredOnApply(page, emp, type) {
  const apply = new ApplyLeavePage(page);
  await apply.open();
  await page.getByRole('button', { name: 'Switch to Admin View' }).click();
  await page.waitForTimeout(2000);
  if (!(await chooseEmployee(page, page.getByRole('combobox').first(), emp))) return { picked: false, offered: null, list: [] };
  await page.waitForTimeout(1500);
  await page.getByRole('combobox').nth(1).click();                              // Leave Type (after Employee in Admin View)
  await page.waitForTimeout(1500);
  const list = (await optionList(page).allInnerTexts()).map(squash).filter(Boolean);
  await page.getByText(/^\s*Apply Leave\s*$/i).first().click({ force: true }).catch(() => {});   // closes the list (not Escape)
  return { picked: true, offered: list.some((t) => t.includes(type)), list };
}

// ---------------- Leave Ledger (adapted from 04-leave-builder-advanced.spec.js) ----------------

/** Types a search text into a searchable select of the ledger and picks the first option containing `contains`. */
async function pickSearch(f, label, text, contains = text) {
  const page = f.page();
  await field(f, label).click();
  await page.keyboard.type(String(text), { delay: 40 });
  await page.waitForTimeout(2500);
  const o = optionList(page).filter({ hasText: new RegExp(esc(contains), 'i') }).first();
  if (await o.count()) { await o.click(); return true; }
  await f.locator('label').filter({ hasText: label }).first().click({ force: true }).catch(() => {});   // closes the list (not Escape)
  return false;
}

/** Organization › Leave Policy › Leave Ledger: type, employee, start, end › Generate Ledger. Returns { picked, text, rows }. */
async function ledger(page, { type, emp, start, end }) {
  await openLP(page);
  await page.getByRole('button', { name: /^\s*Leave Ledger\s*$/i }).first().click();
  await page.waitForTimeout(1500);
  const d = dialog(page);
  const pickedType = await pickSearch(d, /Leave Type/i, type);
  const pickedEmp = await pickSearch(d, /^Employee/i, emp.key, emp.match);
  if (start) await pickIn(d, /Start Date/i, start);
  if (end) await pickIn(d, /End Date/i, end);
  await d.getByRole('button', { name: /Generate Ledger/i }).click();
  await page.getByText(/TOTAL EARNED|Ineligibility|Probation Transition/i).first().waitFor({ timeout: 120_000 }).catch(() => {});
  await page.waitForTimeout(1500);
  return { picked: pickedType && pickedEmp, text: squash(await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')), rows: await tableRows(page) };
}

/** How the ledger writes a date, e.g. "01 Jan 2027". */
const ledgerDate = (d) => `${pad(d.getDate())} ${d.toLocaleString('en-GB', { month: 'short' })} ${d.getFullYear()}`;

// ---------------- clean-up ----------------

/** End of every test: close a builder left open, remove the QA leave type. (The employee was logged when it was added.) */
async function cleanUp(page, type) {
  await closeBuilder(page).catch(() => {});
  if (type) await deleteType(page, type);
}

const NOTES = "Applicable to = the Run-as employee's branch only (CLAUDE.md rule 7: one branch); Levels of Approval left as it opens (HR + Supervisor locked together on US3, E2E-LP-073).";

test.describe('E2E › Organization › Leave Policy › Leave Test Cases v4 cases with a new employee (LP-DEF-15, LP-EFF-07, LP-ELG-08, LP-HAC-06, LP-HAC-21)', () => {

  // ======================= LP-DEF-15 re-test of LV-POL-02 =======================

  test('LP-DEF-15 Re-test LV-POL-02: a new leave type and a new employee reach Leave Balance at once @e2e @org-leave-policy', async ({ page, browser }) => {
    expected('Both appear immediately.');
    us3Only('Advanced Leave Builder (case precondition: US3; re-test on the current US3 build).');
    needsYes('LP-DEF-15', "creates a permanent QA employee joining today (a created employee cannot be deleted) and a QA Auto leave type on the Run-as employee's branch; the leave type is removed at the end");
    const runAs = runAsEmployee();
    test.setTimeout(100 * 60_000);
    const type = qaName('LP-DEF-15');
    let tried = false;
    try {
      await signIn(page, 'admin');
      const br = await runAsBranch(page, runAs);
      // 1.–3. Advanced builder: Days, Yearly 12 on 1 January, Reset 31 December, Carry Forward 0 %, No Prorate; Gender All,
      //        every Marital Status, the branch › Submit (time noted)
      tried = true;
      const made = await createType(page, { name: type, code: qaCode('LP-DEF-15'), description: 'Immediate reach re-test', branch: br.branch,
        period: { after: 0, afterUnit: 'Day(s)', amount: 12, resetDay: '31', prorate: 'No Prorate' } });
      expect(made.msg, 'step 3: leave type saved').toMatch(/Success/i);
      // 4. At once: Leave Balance › Admin View › an existing employee (the Run-as employee); else every minute until it shows
      const t4 = clock();
      const old = rowOf(await balancesFor(page, runAs), type);
      const oldLater = old ? null : await waitForRow(page, runAs, type);
      // 5. A new employee joining today
      const emp = await createQaEmployee(page, browser, { caseId: 'LP-DEF-15', doj: today(), branch: br.branch });
      // 6. At once: Leave Balance › Admin View › the new employee; else every minute until it shows
      const t6 = clock();
      const firstRows = await balancesFor(page, emp);
      const fresh = rowOf(firstRows, type);
      const freshLater = fresh ? null : await waitForRow(page, emp, type);
      actual(`Branch ${br.branch} (${br.how}). Type saved ${made.at} ("${made.msg}"). Existing employee ${runAs.name} at ${t4}: ${old ? `listed (${old.text})` : `not listed; ${oldLater.row ? `first listed after about ${oldLater.minutes} min` : 'still not listed after 30 min'}`}. New employee ${emp.name} (joining ${iso(emp.doj)}, Working hour "${emp.workingHour}") saved ${emp.savedAt} ("${emp.message || 'no message'}"); at ${t6}: ${firstRows === null ? 'not offered in the Leave Balance employee list' : `leave types [${Object.keys(firstRows).join(', ') || 'none'}]`}; LP-DEF-15 ${fresh ? 'listed' : `not listed; ${freshLater.row ? `first listed after about ${freshLater.minutes} min` : 'still not listed after 30 min'}`}. ${NOTES}`);
      stillPresent(!old || !fresh, 'LV-POL-02 (Findings Register: new leave type / new employee waits for leave types)');
      expect(old, 'existing employee: the leave type is listed at once').toBeTruthy();
      expect(firstRows, 'the new employee is offered on Leave Balance').not.toBeNull();
      expect(fresh, 'new employee: the leave type is listed at once').toBeTruthy();
    } finally {
      await cleanUp(page, tried && type);
    }
  });

  // ======================= LP-EFF-07 Effective After 1 month: not yet effective =======================

  test('LP-EFF-07 Effective After 1 month: not offered on Apply Leave and no credit before the effective date @e2e @org-leave-policy', async ({ page, browser }) => {
    expected('The leave type is not in the Apply Leave list. Leave Balance shows 0 for it (or does not list it). No credit yet.');
    us3Only('Advanced Leave Builder (case precondition: US3).');
    needsYes('LP-EFF-07', "creates a permanent QA employee who joined 3 days ago (a created employee cannot be deleted) and a QA Auto leave type on the Run-as employee's branch; the leave type is removed at the end");
    const runAs = runAsEmployee();
    test.setTimeout(100 * 60_000);
    const type = qaName('LP-EFF-07');
    let tried = false;
    try {
      await signIn(page, 'admin');
      const br = await runAsBranch(page, runAs);
      // 1.–7. Advanced builder: Effective After 1 Month(s) from Date of Joining; Yearly 12 on 1 January, Current Accrual;
      //        Reset Yearly Last Day December; Carry Forward 0 %; No Prorate; Gender All, every Marital Status, the branch › Submit
      tried = true;
      const period = { after: 1, afterUnit: 'Month(s)', amount: 12, resetDay: 'Last Day', prorate: 'No Prorate' };
      const made = await createType(page, { name: type, code: qaCode('LP-EFF-07'), description: 'Not yet effective test', branch: br.branch, period });
      expect(made.msg, 'step 7: leave type saved').toMatch(/Success/i);
      // Check that the type has gone out at all: it reaches the Run-as employee (same branch, joined long ago) — new
      // Advanced types take 10–30 min; without this a "not listed" below would prove nothing
      const control = await waitForRow(page, runAs, type);
      if (!control.row) failureType('Environment issue', `"${type}" did not reach ${runAs.name}'s Leave Balance within 30 min (new Advanced types take 10–30 min; ${runAs.name} must have joined more than a month ago)`);
      expect(control.row, `precondition: the type reached the Run-as employee ${runAs.name}`).toBeTruthy();
      // The employee who joined 3 days ago; their leave types have been given once anything is on their Leave Balance
      const emp = await createQaEmployee(page, browser, { caseId: 'LP-EFF-07', doj: addDays(today(), -3), branch: br.branch });
      const given = await waitForAnyRows(page, emp);
      // 8. Apply Leave › Leave Type list (Admin View for the new employee: it has no login in this run)
      const apply = await offeredOnApply(page, emp, type);
      // 9. Leave Balance: the LP-EFF-07 row, if listed
      const rows = await balancesFor(page, emp);
      const row = rowOf(rows, type);
      actual(`Branch ${br.branch} (${br.how}); Reset Day "${period.resetDayChosen}". Type saved ${made.at} ("${made.msg}"); reached ${runAs.name} after about ${control.minutes} min (${control.row.text}). New employee ${emp.name}, joining ${iso(emp.doj)}, saved ${emp.savedAt}; leave types given ${given.rows ? `after about ${given.minutes} min [${Object.keys(given.rows).join(', ')}]` : 'NOT within 30 min'}. Apply Leave (Admin View, ${emp.name}): ${apply.picked ? `Leave Type list [${apply.list.join(', ')}] → LP-EFF-07 offered ${apply.offered}` : 'employee not offered'}. Leave Balance: ${rows === null ? 'employee not offered' : (row ? row.text : 'LP-EFF-07 not listed')}. Apply Leave was read by Admin, not the Employee login the case names. ${NOTES}`);
      expect(given.rows, 'precondition: the new employee has been given their leave types').toBeTruthy();
      expect(apply.picked, 'the new employee can be chosen on Apply Leave').toBe(true);
      expect(apply.offered, 'LP-EFF-07 is not in the Apply Leave list').toBe(false);
      expect(rows, 'the new employee is offered on Leave Balance').not.toBeNull();
      if (row) {
        expect(row.total, 'Total Leave 0 (no credit yet)').toBe(0);
        expect(row.balance, 'Leave Balance 0').toBe(0);
      }
    } finally {
      await cleanUp(page, tried && type);
    }
  });

  // ======================= LP-ELG-08 immediate reach =======================

  test('LP-ELG-08 A saved leave type reaches an existing and a new employee straight away @e2e @org-leave-policy', async ({ page, browser }) => {
    expected('Both show the leave type straight away, without waiting for an overnight job.');
    us3Only('Advanced Leave Builder (case precondition: US3).');
    needsYes('LP-ELG-08', "creates a permanent QA employee joining today (a created employee cannot be deleted) and a QA Auto leave type on the Run-as employee's branch; the leave type is removed at the end");
    const runAs = runAsEmployee();
    test.setTimeout(100 * 60_000);
    const type = qaName('LP-ELG-08');
    let tried = false;
    try {
      await signIn(page, 'admin');
      const br = await runAsBranch(page, runAs);
      // 1.–6. Advanced builder: Effective After 0 Day(s); Yearly 12 on 1 January, Current Accrual; Reset 31 December;
      //        Carry Forward 0 %, Max Limit 0; No Prorate; Gender All, every Marital Status, the branch › Submit (time noted)
      tried = true;
      const made = await createType(page, { name: type, code: qaCode('LP-ELG-08'), description: 'Immediate reach test', branch: br.branch,
        period: { after: 0, afterUnit: 'Day(s)', amount: 12, resetDay: '31', prorate: 'No Prorate' } });
      expect(made.msg, 'step 6: leave type saved').toMatch(/Success/i);
      // 7. At once: Leave Balance › Admin View › an existing employee (the Run-as employee): row and Total Leave
      const t7 = clock();
      const old = rowOf(await balancesFor(page, runAs), type);
      const oldLater = old ? null : await waitForRow(page, runAs, type);
      // 8. A new employee, Date of Joining today
      const emp = await createQaEmployee(page, browser, { caseId: 'LP-ELG-08', doj: today(), branch: br.branch });
      // 9. At once: Leave Balance › Admin View › the new employee: row and Total Leave
      const t9 = clock();
      const firstRows = await balancesFor(page, emp);
      const fresh = rowOf(firstRows, type);
      const freshLater = fresh ? null : await waitForRow(page, emp, type);
      const later = (l) => (l.row ? `first listed after about ${l.minutes} min (Total Leave ${l.row.total})` : 'still not listed after 30 min');
      actual(`Branch ${br.branch} (${br.how}). Type saved ${made.at} ("${made.msg}"). Existing employee ${runAs.name} at ${t7}: ${old ? `listed, Total Leave ${old.total}` : `not listed; ${later(oldLater)}`}. New employee ${emp.name} (joining ${iso(emp.doj)}) saved ${emp.savedAt}; at ${t9}: ${firstRows === null ? 'not offered in the Leave Balance employee list' : (fresh ? `listed, Total Leave ${fresh.total}` : `not listed; ${later(freshLater)}`)}. ${NOTES}`);
      stillPresent(!old || !fresh, 'LV-POL-02 (Findings Register: new leave type / new employee waits for leave types; also LP-DEF-15)');
      expect(old, 'existing employee: the leave type is listed straight away').toBeTruthy();
      expect(firstRows, 'the new employee is offered on Leave Balance').not.toBeNull();
      expect(fresh, 'new employee: the leave type is listed straight away').toBeTruthy();
    } finally {
      await cleanUp(page, tried && type);
    }
  });

  // ======================= LP-HAC-06 hours, Current Accrual without prorate =======================

  test('LP-HAC-06 Hours policy with Current Accrual and no prorate credits 36 hours on the joining day @e2e @org-leave-policy', async ({ page, browser }) => {
    expected('36.00 now (not 0). Next credit on the next 1 January.');
    us3Only('hourly leave, Advanced Leave Builder and Leave Ledger (case precondition: US3).');
    needsYes('LP-HAC-06', "creates a permanent QA employee joining today (a created employee cannot be deleted) and a QA Auto hours leave type on the Run-as employee's branch; the leave type is removed at the end");
    const runAs = runAsEmployee();
    test.setTimeout(90 * 60_000);
    const type = qaName('LP-HAC-06');
    let tried = false;
    try {
      await signIn(page, 'admin');
      const br = await runAsBranch(page, runAs);
      // Precondition: a new hours policy — Unit Hours, Fixed hours, 5 working days; Yearly 36 on 1 January, Current Accrual,
      // Prorate Accrual NOT ticked; Reset Yearly 31 December; no carry forward; Exceed Leave Balance Don't Allow; the branch
      tried = true;
      const made = await createType(page, { name: type, code: qaCode('LP-HAC-06'), unit: 'Hours', description: 'QA Auto hours policy', branch: br.branch,
        period: { after: 0, afterUnit: 'Day(s)', amount: 36, resetDay: '31', prorate: '' }, restrictions: dontAllowExceed });
      expect(made.msg, 'precondition: hours policy saved').toMatch(/Success/i);
      // 1. Add Employee: joining today, the branch, Shift Type Fixed, an 8-hour Working hour
      const emp = await createQaEmployee(page, browser, { caseId: 'LP-HAC-06', doj: today(), branch: br.branch });
      // 2. Leave Balance › Admin View › the new employee: the LP-HAC-06 (hours) row (new Advanced types take 10–30 min)
      const seen = await waitForRow(page, emp, type);
      // 3. Leave Ledger: the type, the new employee, today … 31 January next year › Generate Ledger
      const nextJan = D(YEAR + 1, 1, 1);
      const lg = await ledger(page, { type, emp, start: today(), end: D(YEAR + 1, 1, 31) });
      const janRows = lg.rows.filter((r) => r.includes(ledgerDate(nextJan)));
      const janCredit = janRows.some((r) => /\+\s?\d/.test(r) || /Accrual|Credit|Forecast|Earned/i.test(r));
      actual(`Branch ${br.branch} (${br.how}). Type saved ${made.at} ("${made.msg}"). New employee ${emp.name} (joining ${iso(emp.doj)}, Working hour "${emp.workingHour}"${hoursSpan(emp.workingHour) === 8 ? '' : ' — NOT an 8-hour one'}, Shift Type "${emp.shiftType}") saved ${emp.savedAt}. Leave Balance: ${seen.row ? `${seen.row.text} (listed after about ${seen.minutes} min)` : 'LP-HAC-06 not listed within 30 min'}. Ledger (${lg.picked ? 'type and employee chosen' : 'type or employee NOT found in its lists'}): ${lg.rows.slice(0, 12).join(' / ') || 'no rows'}; rows on ${ledgerDate(nextJan)}: ${janRows.join(' / ') || 'none'}. ${NOTES}`);
      if (!seen.row) failureType('Environment issue', `"${type}" not on the new employee's Leave Balance within 30 min (new Advanced types take 10–30 min)`);
      expect(seen.row, 'the LP-HAC-06 (hours) row is on the new employee\'s Leave Balance').toBeTruthy();
      expect(seen.row.total, 'Total Leave 36.00 now (not 0)').toBe(36);
      expect(lg.picked, 'ledger: the type and the new employee could be chosen').toBe(true);
      expect(janCredit, `ledger: next credit on ${ledgerDate(nextJan)}`).toBe(true);
    } finally {
      await cleanUp(page, tried && type);
    }
  });

  // ======================= LP-HAC-21 hours, Effective After 30 days =======================

  test('LP-HAC-21 Hours policy with Effective After 30 days gives a new joiner no balance and no Apply Leave entry @e2e @org-leave-policy', async ({ page, browser }) => {
    expected('No balance and no policy on Apply Leave until 30 days pass.');
    us3Only('hourly leave, Advanced Leave Builder (case precondition: US3).');
    needsYes('LP-HAC-21', "creates a permanent QA employee joining today (a created employee cannot be deleted) and a QA Auto hours leave type on the Run-as employee's branch; the leave type is removed at the end");
    const runAs = runAsEmployee();
    test.setTimeout(100 * 60_000);
    const type = qaName('LP-HAC-21');
    let tried = false;
    try {
      await signIn(page, 'admin');
      const br = await runAsBranch(page, runAs);
      // Precondition: a new hours policy — Unit Hours, Fixed hours, 5 working days; Effective After 30 Day(s) from Date of
      // Joining; Yearly 40 hours on 1 January (the case gives no amount; 40 as in LP-HAP-01), Prorate No Prorate; Reset Yearly
      // 31 December; no carry forward; Exceed Leave Balance Don't Allow; the branch
      tried = true;
      const made = await createType(page, { name: type, code: qaCode('LP-HAC-21'), unit: 'Hours', description: 'QA Auto hours policy', branch: br.branch,
        period: { after: 30, afterUnit: 'Day(s)', amount: 40, resetDay: '31', prorate: 'No Prorate' }, restrictions: dontAllowExceed });
      expect(made.msg, 'precondition: hours policy saved').toMatch(/Success/i);
      // The type has gone out at all: it reaches the Run-as employee (same branch, joined long ago; 10–30 min)
      const control = await waitForRow(page, runAs, type);
      if (!control.row) failureType('Environment issue', `"${type}" did not reach ${runAs.name}'s Leave Balance within 30 min (new Advanced types take 10–30 min; ${runAs.name} must have joined more than 30 days ago)`);
      expect(control.row, `precondition: the type reached the Run-as employee ${runAs.name}`).toBeTruthy();
      // 1. Add Employee: joining today, the branch, Shift Type Fixed, an 8-hour Working hour; their leave types given
      const emp = await createQaEmployee(page, browser, { caseId: 'LP-HAC-21', doj: today(), branch: br.branch });
      const given = await waitForAnyRows(page, emp);
      // 2. Leave Balance › Admin View › the new employee: the LP-HAC-21 (hours) row, if listed
      const rows = await balancesFor(page, emp);
      const row = rowOf(rows, type);
      // 3. Apply Leave › Admin View › the same employee › Leave Type list
      const apply = await offeredOnApply(page, emp, type);
      actual(`Branch ${br.branch} (${br.how}). Type saved ${made.at} ("${made.msg}"); reached ${runAs.name} after about ${control.minutes} min (${control.row.text}). New employee ${emp.name} (joining ${iso(emp.doj)}, Working hour "${emp.workingHour}", Shift Type "${emp.shiftType}") saved ${emp.savedAt}; leave types given ${given.rows ? `after about ${given.minutes} min [${Object.keys(given.rows).join(', ')}]` : 'NOT within 30 min'}. Leave Balance: ${rows === null ? 'employee not offered' : (row ? row.text : 'LP-HAC-21 not listed')}. Apply Leave (Admin View): ${apply.picked ? `Leave Type list [${apply.list.join(', ')}] → LP-HAC-21 offered ${apply.offered}` : 'employee not offered'}. ${NOTES}`);
      expect(given.rows, 'precondition: the new employee has been given their leave types').toBeTruthy();
      expect(rows, 'the new employee is offered on Leave Balance').not.toBeNull();
      if (row) {
        expect(row.total, 'no balance: Total Leave 0').toBe(0);
        expect(row.balance, 'no balance: Leave Balance 0').toBe(0);
      }
      expect(apply.picked, 'the new employee can be chosen on Apply Leave').toBe(true);
      expect(apply.offered, 'LP-HAC-21 is not offered on Apply Leave').toBe(false);
    } finally {
      await cleanUp(page, tried && type);
    }
  });

  // ---- end of cases ----
});
