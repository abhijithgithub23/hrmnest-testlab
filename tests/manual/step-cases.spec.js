// ------------------------------------------------------------------
// STEP RUNNER — runs test cases written in Test Lab from their own steps (tester's decision, 30-Nov-2026).
// Test Lab writes the cases of a run to a file (STEP_CASES_FILE) and starts Playwright as for any run;
// each case becomes one test here. The step language is in utils/caseSteps.js. Each step is a
// test.step with the tester's own words, so a failure shows exactly which step failed (and the
// screenshot and video are kept, as for every automated case).
// Without STEP_CASES_FILE (a run started in VS Code) this file has no tests.
// ------------------------------------------------------------------
const fs = require('fs');
const { test, expect } = require('../../utils/fixtures');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { accounts, hasAccount, env: currentEnv } = require('../../config/environments');
const { pickDate, dateDisabled } = require('../../utils/datePicker');
const { readiness, fillPlaceholders, dateValue, dataKeys } = require('../../utils/caseSteps');
const { resolveCaseData, DataIssue, addEmployee } = require('../../utils/testDataResolver');
const { CATALOG } = require('../../config/testDataCatalog');
// names already checked in the tenant during this run (each item is checked once per run, not once per case)
const CHECKED_DATA = new Set();
const { pickZone, offsetOf, restoreGoesBack } = require('../../utils/branchTime');
const { logCleanup } = require('../../utils/timeTravel');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { AttendanceStatusPage } = require('../../pages/AttendancePages');
const { fillAttendanceTemplate, TemplateIssue } = require('../../utils/attendanceTemplate');
const { AllocationPage } = require('../../pages/ShiftPages');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { startToastLog, toastsSince } = require('../../utils/toasts');
const { expected, actual, build, failureType } = require('../../utils/testCase');
const { pause, appReady } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

// this server's values of data/test-data.json (lower-case name → value), passed by Test Lab for {data:…}
const TEST_DATA = (() => { try { return JSON.parse(process.env.TESTLAB_TEST_DATA || '{}'); } catch { return {}; } })();
const file = process.env.STEP_CASES_FILE;
const cases = file && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];

const exactText = (t) => new RegExp(`^\\s*${String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i');

/** The first of several ways to find something that is actually on the page. */
async function firstThere(candidates, what, nth = 0) {
  for (const loc of candidates) {
    if (await loc.count().catch(() => 0)) {
      // nth: "the 2nd "Pick a Date" field" — the nth visible match, in screen order
      const visible = loc.filter({ visible: true }).nth(nth);
      if (await visible.count().catch(() => 0)) return visible;
    }
  }
  failureType('Automation script failure (to confirm)', `${what} was not found on the page — the step may need the exact text shown on screen, or the page changed`);
  throw new Error(`${what} was not found on the page`);
}

/** A field by the name the tester sees: its label, placeholder, accessible name, or the input that follows that text. */
function fieldCandidates(page, name) {
  const n = String(name);
  return [
    page.getByLabel(n, { exact: true }),
    page.getByPlaceholder(n, { exact: true }),
    page.getByRole('combobox', { name: n, exact: true }),
    // a list that shows its placeholder as text (US13 Add Shift: "Select Compensation") — before the "text, then the
    // next control" fallback below, which would take the NEXT list (Branch)
    page.getByRole('combobox').filter({ hasText: exactText(n) }),
    page.getByRole('textbox', { name: n, exact: true }),
    page.getByLabel(n),
    page.getByPlaceholder(n),
    // the field right after the visible text, e.g. "Start Date" above a "Pick a Date" button
    page.locator(`xpath=//*[normalize-space(text())=${JSON.stringify(n)}]/following::*[self::input or self::textarea or self::select or @role="combobox" or self::button][1]`),
  ];
}

async function signIn(page, role) {
  if (!hasAccount(role.toUpperCase())) {
    failureType('Test-data issue', `no ${role} login is saved for this server (My HRMNest logins)`);
    throw new Error(`No ${role} login for this server`);
  }
  // a second "Sign in as …" in the same case (e.g. Employee applies, Admin checks): drop the first session,
  // or the login page would go straight to the signed-in Dashboard (as utils/sanity.js signIn does)
  if (page.url().startsWith('http') && await page.evaluate(() => !!localStorage.getItem('api-key')).catch(() => false)) {
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await page.context().clearCookies();
  }
  const login = new LoginPage(page);
  await login.open();
  await login.login(accounts[role].username, accounts[role].password);
  const dash = new DashboardPage(page);
  await dash.waitUntilLoaded();
  const b = await dash.readBuildNumber().catch(() => '');
  if (b) build(b);
}

/** Signs in with one of the tester's saved logins by its HRMNest name (Test Lab passes them as <ENV>_NAMED_n_*). */
async function signInNamed(page, name) {
  const prefix = String(process.env.ENV || 'us13').toUpperCase();
  // HRMNest may show a title ("Dr QA Variable"): it is ignored; else one saved login whose name contains the text
  const plain = (s) => String(s).trim().toLowerCase().replace(/^(dr|mr|mrs|ms|miss)\.?\s+/, '');
  const want = plain(name);
  const ids = Object.keys(process.env).map((k) => (k.match(new RegExp(`^${prefix}_NAMED_(\\d+)_NAME$`)) || [])[1]).filter(Boolean);
  const nameOf = (i) => plain(process.env[`${prefix}_NAMED_${i}_NAME`]);
  const partial = ids.filter((i) => nameOf(i).includes(want));
  const n = ids.find((i) => nameOf(i) === want) || (partial.length === 1 ? partial[0] : undefined);
  if (!n) {
    failureType('Test-data issue', `no saved login named "${name}" for this server — add it in My HRMNest logins (Check again reads its name)`);
    throw new Error(`No saved login named "${name}"`);
  }
  if (page.url().startsWith('http') && await page.evaluate(() => !!localStorage.getItem('api-key')).catch(() => false)) {
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await page.context().clearCookies();
  }
  const login = new LoginPage(page);
  await login.open();
  await login.login(process.env[`${prefix}_NAMED_${n}_USER`], process.env[`${prefix}_NAMED_${n}_PASSWORD`]);
  const dash = new DashboardPage(page);
  await dash.waitUntilLoaded();
  say('Signed in as', name);
}

// ---------- clock cases without waiting for IST (tester, 1-Dec-2026) ----------
// Attendance follows the time zone of the employee's BRANCH. "Set the "QA IST" branch time to "08:30"" gives the
// branch the time zone where it is about 08:30 now; "Move the Employee to the "QA IST" branch" puts the Run-as
// Employee there. Both are undone at the end of the case (see restoreChanges), and every change is also written
// to the clean-up list (Obsidian/Automation/Runs/Cleanup_Pending.md) with the annotation "Clean-up".
const say = (type, description) => test.info().annotations.push({ type, description });

/** Opens a branch's edit form (Organization › Branch) and returns its dialog and Time Zone list. */
async function openBranchForm(page, branch) {
  await page.goto('/app/organization/branches', { waitUntil: 'domcontentloaded' });
  const row = page.locator('tbody tr').filter({ hasText: branch }).first();
  await expect(row, `The branch "${branch}"`).toBeVisible({ timeout: 120_000 });
  await row.click();
  const dlg = page.locator('[role=dialog]').last();
  const tz = dlg.locator('label').filter({ hasText: /Time Zone/i }).first().locator('xpath=following::*[@role="combobox"][1]');
  await expect(tz, 'The branch form\'s "Time Zone" list').toBeVisible({ timeout: 60_000 });
  return { dlg, tz };
}

/** Picks a Time Zone option and saves the branch. Returns the message shown. */
async function saveBranchZone(page, dlg, tz, option) {
  await tz.click();
  await page.locator('[cmdk-item], [role=option]').filter({ hasText: option }).first().click();
  const mark = await startToastLog(page);
  await dlg.getByRole('button', { name: /^(Update|Save)$/i }).first().click();
  return (await toastsSince(page, mark, 60_000, /Success|error|fail/i)).join(' / ');
}

async function setBranchTime(page, s, changes) {
  await signIn(page, 'admin');
  const { dlg, tz } = await openBranchForm(page, s.branch);
  const original = (await tz.innerText()).trim();
  await tz.click();
  const options = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).map((t) => t.trim()).filter(Boolean);
  await page.keyboard.press('Escape');
  const pick = pickZone(options, s.time, { fromOffset: offsetOf(original) });
  if (!pick) {
    failureType('Test-data issue', `no time zone has the time ${s.time} within 20 minutes right now — run the case again later`);
    throw new Error(`No time zone is at ${s.time} now (±20 min)`);
  }
  if (pick.dayShift < 0) {
    // going back into yesterday re-opens a closed day for everyone in the branch (tester's method, 23-Nov)
    failureType('Test-data issue', `${s.time} at "${s.branch}" is only reachable now by moving the branch back into yesterday (re-opens a closed day) — run the case again later the same day`);
    throw new Error(`${s.time} is not reachable now without moving "${s.branch}" back a day`);
  }
  const msg = await saveBranchZone(page, dlg, tz, pick.option);
  changes.push({ kind: 'zone', branch: s.branch, original, chosen: pick.option, offset: pick.offset });
  say('Branch time', `"${s.branch}": time zone ${original} → ${pick.option}; its local time was ${pick.local} (asked ${s.time})${pick.dayShift ? `, its date moved ${pick.dayShift > 0 ? 'forward' : 'back'} ${Math.abs(pick.dayShift)} day` : ''}. Message: "${msg || 'none'}".`);
  logCleanup(`Branch "${s.branch}" time zone set from "${original}" to "${pick.option}" for a clock case (local ${pick.local}). Restored at the end of the case when safe.`);
}

/** The Run-as Employee's name (Test Lab passes who the run signs in as, without passwords). */
function runAsEmployeeName() {
  let logins = []; try { logins = JSON.parse(process.env.TESTLAB_LOGINS || '[]'); } catch { /* none */ }
  return (logins.find((l) => /^Employee$/i.test(l.role))?.name || process.env[`${String(process.env.ENV || '').toUpperCase()}_EMPLOYEE_NAME`] || '').trim();
}

/** Opens the employee's Edit page (Active Employees › the card's pencil) and returns the form. */
async function openEmployeeEdit(page, name) {
  await page.goto('/app/employeeprofile/activeemployee', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Active Employees').first()).toBeVisible({ timeout: 120_000 });
  await new EmployeeListPage(page).searchFor(name);
  await pause(page, 1500);
  const card = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(name, { exact: true }).first().locator('xpath=ancestor::div[3]');
  await card.locator('[class*="pencil" i], [aria-label*="edit" i], button:has(svg)').last().click();
  await page.waitForURL(/editemployee/, { timeout: 120_000 });
  await expect(page.getByPlaceholder('Enter First Name')).toBeVisible({ timeout: 120_000 });
  await pause(page, 2500);
  return new AddEmployeePage(page);
}

async function saveEmployeeBranch(page, form, branch) {
  await form.choose('Branch', branch);
  const mark = await startToastLog(page);
  await page.getByRole('button', { name: /^Update$/ }).last().click();
  return (await toastsSince(page, mark, 60_000, /Success|Successfully|Error|required/i)).join(' / ');
}

async function moveEmployee(page, s, changes) {
  const name = runAsEmployeeName();
  if (!name) {
    failureType('Test-data issue', 'the Run-as Employee\'s name is not known — check the login in My HRMNest logins (Check again)');
    throw new Error('The Run-as Employee has no name');
  }
  await signIn(page, 'admin');
  const form = await openEmployeeEdit(page, name);
  const original = (await (await form.dropdown('Branch')).innerText()).trim();
  if (original === s.branch) { say('Employee branch', `${name} is already in "${s.branch}".`); return; }
  const msg = await saveEmployeeBranch(page, form, s.branch);
  if (!/Success/i.test(msg)) {
    failureType('Test-data issue', `moving ${name} to "${s.branch}" was not saved: "${msg || 'no message'}"`);
    throw new Error(`Moving ${name} to "${s.branch}" was not saved`);
  }
  changes.push({ kind: 'employee', name, original, branch: s.branch });
  say('Employee branch', `${name}: branch "${original}" → "${s.branch}". Message: "${msg}".`);
  logCleanup(`Employee ${name} moved from branch "${original}" to "${s.branch}" for a clock case. Put back at the end of the case.`);
}

/** Undoes the case's branch changes, newest first. A zone that would jump back into a closed day stays, listed for the tester. */
async function restoreChanges(page, changes) {
  if (!changes.length) return;
  await signIn(page, 'admin').catch(() => {});
  for (const c of [...changes].reverse()) {
    try {
      if (c.kind === 'employee') {
        const msg = await saveEmployeeBranch(page, await openEmployeeEdit(page, c.name), c.original);
        say('Restored', `${c.name} back to branch "${c.original}" ("${msg || 'no message'}").`);
        logCleanup(`Employee ${c.name} put back in branch "${c.original}" ("${msg || 'no message'}").`);
      } else if (restoreGoesBack(offsetOf(c.original), c.offset)) {
        say('Not restored', `"${c.branch}" stays at ${c.chosen}: going back to ${c.original} now would re-open a closed day. See the clean-up list.`);
        logCleanup(`NOT restored: branch "${c.branch}" is still at "${c.chosen}". Put it back to "${c.original}" once that zone has reached the same date.`);
      } else {
        const { dlg, tz } = await openBranchForm(page, c.branch);
        const msg = await saveBranchZone(page, dlg, tz, c.original);
        say('Restored', `"${c.branch}" back to ${c.original} ("${msg || 'no message'}").`);
        logCleanup(`Branch "${c.branch}" time zone put back to "${c.original}".`);
      }
    } catch (err) {
      say('Not restored', `${c.kind === 'employee' ? `${c.name}'s branch` : `"${c.branch}" time zone`}: ${err.message.split('\n')[0]}`);
      logCleanup(`COULD NOT put back automatically: ${c.kind === 'employee' ? `employee ${c.name} → branch "${c.original}"` : `branch "${c.branch}" → time zone "${c.original}"`}. Please do it by hand.`);
    }
  }
}

/** The table row (or list item / card) that shows this text. */
async function rowOrCard(page, text) {
  const rows = page.locator('tr, [role="row"], li').filter({ hasText: text });
  if (await rows.filter({ visible: true }).count().catch(() => 0)) return rows.filter({ visible: true }).first();
  const label = await firstThere([page.getByText(exactText(text)), page.getByText(text)], `A row or card with "${text}"`);
  // the whole card when the page marks it (US13 3.7.19 employee cards: data-testid="card", with the icons at the top)
  const card = label.locator('xpath=ancestor::*[@data-testid="card"][1]');
  if (await card.count().catch(() => 0)) return card;
  return label.locator('xpath=ancestor::div[3]');
}

/** The topmost open window (dialog / drawer), if any — searched before the page. */
async function topDialog(page) {
  const top = page.locator('[role="alertdialog"], [role="dialog"]').filter({ visible: true }).last();
  return (await top.count().catch(() => 0)) ? top : null;
}

/** A field, or the nth of several with the same name. "Pick a Date" buttons show the date once picked, so both count. */
async function findField(page, field, nth = 0) {
  if (/^pick a date$/i.test(String(field).trim())) {
    const scope = (await topDialog(page)) || page;
    return firstThere([scope.getByRole('button', { name: /^\s*(Pick a Date|\d{2}\/\d{2}\/\d{4})\s*$/i })], `The ${nth ? `${nth + 1}. ` : ''}"Pick a Date" field`, nth);
  }
  // the open window first, then the main area, then the page: a sidebar item with the same text (e.g. "Branch")
  // must not be taken for a field of the open form (US13 Add Shift, 1-Dec-2026)
  const dlg = await topDialog(page);
  const scopes = [...(dlg ? [dlg] : []), page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), page];
  return firstThere(scopes.flatMap((sc) => fieldCandidates(sc, field)), `The ${nth ? `${nth + 1}. ` : ''}"${field}" field`, nth);
}

/** A switch or tick box by its label: its accessible name, else the first switch / box after the label text (as the page objects do). */
async function toggleFor(page, label) {
  const dlg = await topDialog(page);
  const of = (sc) => [sc.getByRole('switch', { name: exactText(label) }), sc.getByRole('checkbox', { name: exactText(label) }),
    sc.getByRole('switch', { name: label }), sc.getByRole('checkbox', { name: label }),
    sc.getByText(label).first().locator('xpath=following::*[@role="switch" or @role="checkbox" or (self::input and @type="checkbox")][1]'),
    sc.getByText(label).first().locator('xpath=preceding::*[@role="switch" or @role="checkbox" or (self::input and @type="checkbox")][1]')];
  return firstThere([...(dlg ? of(dlg) : []), ...of(page)], `The "${label}" switch or box`);
}
async function isOn(el) {
  return el.evaluate((e) => e.getAttribute('aria-checked') === 'true' || e.getAttribute('data-state') === 'checked' || (e.tagName === 'INPUT' && e.checked));
}

/** A calendar day's cell (Leave Calendar / Shift Calendar month view): the cell whose day button reads e.g. "02". */
function dayCell(page, day) {
  const d = String(day).trim();
  const btn = page.locator('td, [role="gridcell"], [role="cell"]').filter({ visible: true })
    .filter({ has: page.getByRole('button', { name: new RegExp(`^\\s*0?${Number(d) || d}\\s*$`) }) });
  return btn.first();
}

/** The text in one column of the table row that shows `row` (or, in a card, next to the column's label). */
async function cellText(page, row, column) {
  const header = page.locator('th, [role="columnheader"]').filter({ hasText: exactText(column) }).filter({ visible: true }).first();
  if (await header.count().catch(() => 0)) {
    const index = await header.evaluate((h) => [...h.parentElement.children].indexOf(h));
    // the row in the SAME table as the header (a page may show several tables with the same names)
    const table = header.locator('xpath=ancestor::*[self::table or @role="table" or @role="grid"][1]');
    const tr = table.locator('tr, [role="row"]').filter({ hasText: row }).filter({ visible: true }).first();
    if (!(await tr.count().catch(() => 0))) throw new Error(`No row with "${row}" in the table with the column "${column}"`);
    return (await tr.locator('td, [role="cell"], [role="gridcell"]').nth(index).innerText()).trim();
  }
  const card = await rowOrCard(page, row);
  const label = card.getByText(exactText(column)).first();
  if (!(await label.count().catch(() => 0))) throw new Error(`No column or label "${column}" for the row with "${row}"`);
  return (await label.locator('xpath=..').innerText()).replace(column, '').replace(/^[\s:]+/, '').trim();
}

/** A time in a "Pick a Time" field: hour (12, 01–11) · minute · am/pm lists — as ShiftListPage.pickTime does. */
async function pickTimeIn(page, s) {
  const scope = (await topDialog(page)) || page;
  const input = await firstThere([scope.getByPlaceholder(s.field, { exact: true }), ...fieldCandidates(scope, s.field)], `The ${s.nth ? `${s.nth + 1}. ` : ''}"${s.field}" field`, s.nth || 0);
  const [h, m] = s.time.split(':').map(Number);
  const hour12 = String(h % 12 === 0 ? 12 : h % 12).padStart(2, '0');
  await input.click();
  await page.waitForTimeout(500);
  const lists = scope.locator('ul:visible');
  if ((await lists.count()) < 3) throw new Error(`The time lists did not open for "${s.field}"`);
  await lists.nth(0).locator('li', { hasText: new RegExp(`^${hour12}$`) }).first().click();
  await lists.nth(1).locator('li', { hasText: new RegExp(`^${String(m).padStart(2, '0')}$`) }).first().click();
  await lists.nth(2).locator('li', { hasText: h < 12 ? /^am$/i : /^pm$/i }).first().click();
  // close the lists the way the page object does: click a heading / label of the form, not Escape (that closes the drawer)
  await scope.locator('h1, h2, h3, [role="heading"], label').first().click().catch(() => page.keyboard.press('Tab'));
  await page.waitForTimeout(300);
}

/** Leave Status (Admin View) filter: remove the preset "Pending" chip, choose a status (or none = every status), Apply Filters. */
async function leaveStatusFilter(page, status) {
  const opener = await firstThere([page.getByRole('button', { name: /^\s*filters?\s*$/i }), page.locator('button:has(svg[class*="lucide-funnel" i]), button:has(svg[class*="lucide-filter" i])'),
    page.locator('[aria-label*="filter" i]')], 'The Leave Status filter button');
  await opener.click();
  await pause(page, 1500);
  const panel = (await topDialog(page)) || page;
  const chip = panel.getByText('Pending', { exact: true }).first();
  if (await chip.isVisible().catch(() => false)) {
    await chip.locator('xpath=..').locator('svg, button').first().click();
    await page.waitForTimeout(600);
    if (await panel.getByText('Pending', { exact: true }).first().isVisible().catch(() => false)) {
      failureType('Automation script failure (to confirm)', 'the preset "Pending" chip could not be removed in the Leave Status filter');
      throw new Error('The "Pending" chip could not be removed');
    }
  }
  if (!/^all$/i.test(status)) {
    const field = await firstThere(fieldCandidates(panel, 'Leave Status'), 'The filter\'s "Leave Status" field');
    await field.click();
    await page.waitForTimeout(800);
    const option = await firstThere([page.locator('[cmdk-item], [role="option"]').filter({ hasText: exactText(status) })], `The status "${status}" in the filter`);
    await option.click();
    await page.keyboard.press('Escape').catch(() => {});
  }
  const apply = await firstThere([panel.getByRole('button', { name: /^\s*Apply Filters?\s*$/i }), page.getByRole('button', { name: /^\s*Apply Filters?\s*$/i })], 'The "Apply Filters" button');
  await apply.click();
  await pause(page, 2500);
  say('Leave Status filter', /^all$/i.test(status) ? 'every status (Pending chip removed)' : `status "${status}" (Pending chip removed)`);
}

/** Runs one parsed step. ctx: { random, changes, vars, responses } — one per case. */
// steps that act on the page: the messages (toasts) shown after them are "the last message"
const ACTIONS = new Set(['click', 'clickIcon', 'clickRowIcon', 'clickIconNear', 'press', 'enter', 'choose', 'searchChoose', 'pickDate', 'pickTime',
  'setToggle', 'addSpots', 'open', 'openMenu', 'setLanguage', 'uploadAttendance', 'dialogButton', 'profileMenu', 'branchZone',
  'enterCell', 'drag', 'page', 'enterAfter', 'download', 'newEmployee']);

// "Confirm the dialog" / "Cancel the dialog" (2-Dec-2026): the open confirmation's own buttons, whatever they are
// called — the confirmation texts differ per screen (Yes / Remove / Delete / Confirm / OK; No / Cancel)
const CONFIRM_WORDS = /^\s*(yes|remove|delete|confirm|ok|okay|continue|proceed|submit|disable|enable|deactivate|activate|approve|reject|recall|yes,?\s.*)\s*$/i;
const CANCEL_WORDS = /^\s*(no|cancel|close|back|not now|keep)\s*$/i;
async function dialogButton(page, which) {
  const dlg = page.locator('[role="alertdialog"], [role="dialog"]').filter({ visible: true }).last();
  await expect(dlg, 'An open confirmation dialog').toBeVisible({ timeout: 20_000 });
  const buttons = dlg.getByRole('button').filter({ visible: true });
  const names = (await buttons.allInnerTexts()).map((t) => t.trim());
  const re = which === 'confirm' ? CONFIRM_WORDS : CANCEL_WORDS;
  // the matching button; when several, the last one (confirmations put the confirm button on the right)
  let i = -1; names.forEach((n, k) => { if (re.test(n)) i = k; });
  if (i < 0 && which === 'cancel') { await page.keyboard.press('Escape'); say('Dialog', `no Cancel/No button (${names.join(' | ') || 'no buttons'}): pressed Escape`); return; }
  if (i < 0) throw new Error(`The open dialog has no confirm button (its buttons: ${names.join(' | ') || 'none'})`);
  say('Dialog', `${which === 'confirm' ? 'confirmed' : 'cancelled'} with "${names[i]}" (buttons: ${names.join(' | ')})`);
  await buttons.nth(i).click();
}

/** The sum of a table column, over all rows or the rows that show a text. */
async function columnSum(page, column, rowsWith) {
  const header = page.locator('th, [role="columnheader"]').filter({ hasText: exactText(column) }).filter({ visible: true }).first();
  await expect(header, `The "${column}" column`).toBeVisible({ timeout: 20_000 });
  const index = await header.evaluate((h) => [...h.parentElement.children].indexOf(h));
  const table = header.locator('xpath=ancestor::*[self::table or @role="table" or @role="grid"][1]');
  let rows = table.locator('tbody tr, [role="row"]:not(:has([role="columnheader"]))').filter({ visible: true });
  if (rowsWith) rows = rows.filter({ hasText: rowsWith });
  const cells = await rows.evaluateAll((trs, ix) => trs.map((tr) => (tr.querySelectorAll('td, [role="cell"], [role="gridcell"]')[ix]?.innerText || '').trim()), index);
  // numbers, or hours written h:mm (summed as hours, 2 decimals)
  const num = (t) => { const hm = t.match(/^(-?)(\d+):(\d{2})/); if (hm) return (hm[1] ? -1 : 1) * (Number(hm[2]) + Number(hm[3]) / 60); const n = parseFloat(t.replace(/[^\d.-]/g, '')); return Number.isFinite(n) ? n : 0; };
  const sum = Math.round(cells.reduce((t, c) => t + num(c), 0) * 100) / 100;
  return { sum, count: cells.length };
}

/** Every option a list (combobox / select) offers; the list is closed again without choosing. */
async function listOptions(page, field) {
  const el = await findField(page, field);
  if (await el.evaluate((e) => e.tagName === 'SELECT')) return el.evaluate((e) => [...e.options].map((o) => o.text.trim()).filter((t) => t && !/^select/i.test(t)));
  await el.click(); await page.waitForTimeout(800);
  const opts = (await page.locator('[cmdk-item], [role="option"]').filter({ visible: true }).allInnerTexts()).map((t) => t.trim()).filter(Boolean);
  await page.keyboard.press('Escape').catch(() => {});
  return opts;
}

/** A branch on a NAMED zone ("Europe/London", "(UTC+12:00) Fiji"): the first option that contains the text. */
async function setBranchZone(page, s, changes) {
  await signIn(page, 'admin');
  const { dlg, tz } = await openBranchForm(page, s.branch);
  const original = (await tz.innerText()).trim();
  await tz.click();
  const options = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).map((t) => t.trim()).filter(Boolean);
  await page.keyboard.press('Escape');
  const want = String(s.zone).toLowerCase();
  const option = options.find((o) => o.toLowerCase() === want) || options.find((o) => o.toLowerCase().includes(want));
  if (!option) { failureType('Test-data issue', `the Time Zone list has no option with "${s.zone}"`); throw new Error(`No time zone option with "${s.zone}"`); }
  if (option === original) { say('Branch zone', `"${s.branch}" is already on ${original}`); return; }
  // never take a branch back into a day that has closed (tester's method, 23-Nov): run it later the same day instead
  if (offsetOf(option) !== null && offsetOf(original) !== null && restoreGoesBack(offsetOf(option), offsetOf(original))) {
    failureType('Test-data issue', `${option} is on an earlier date than ${original} right now (moving "${s.branch}" there re-opens a closed day) — run the case again later the same day`);
    throw new Error(`Moving "${s.branch}" to ${option} now would take it back a day`);
  }
  const msg = await saveBranchZone(page, dlg, tz, option);
  changes.push({ kind: 'zone', branch: s.branch, original, chosen: option, offset: offsetOf(option) });
  say('Branch zone', `"${s.branch}": ${original} → ${option}. Message: "${msg || 'none'}".`);
  logCleanup(`Branch "${s.branch}" time zone set from "${original}" to "${option}" by a case. Restored at the end of the case when safe.`);
}

/** The message(s) shown since the last action step (or the one a page-object step kept). */
async function lastMessageOf(page, ctx) {
  if (ctx.lastMessage) return ctx.lastMessage;
  if (!ctx.actionMark) return '';
  return (await toastsSince(page, ctx.actionMark, 8000)).join(' / ');
}

/** The items of the loaded data (e.g. attendance_report) that belong to one employee (a title such as "Dr" is ignored). */
function loadedItems(responses, source, who) {
  const plain = (x) => String(x || '').toLowerCase().replace(/^(dr|mr|mrs|ms|miss)\.?\s+/, '').trim();
  const key = String(source).toLowerCase(); const name = plain(who);
  return responses.filter((r) => r.url.toLowerCase().includes(key)).flatMap((r) => {
    let j; try { j = JSON.parse(r.body); } catch { return []; }
    const list = Array.isArray(j) ? j : Array.isArray(j?.data) ? j.data : [j?.data || j];
    return list.filter((x) => x && typeof x === 'object');
  }).filter((x) => plain(x.employee_name || x.name || x.employee?.name).includes(name));
}
const fieldOf = (x, field) => { const val = field.split('.').reduce((o, k) => (o == null ? o : o[k]), x); return val === undefined ? '(no such field)' : JSON.stringify(val).replace(/^"|"$/g, ''); };

async function runStep(page, s, ctx = {}) {
  // "Switch to the second window": every later step works in that window until switched back (2-Dec-2026)
  if (ctx.windows && ctx.window && ctx.windows[ctx.window] && s.action !== 'window') page = ctx.windows[ctx.window];
  const { random, changes = [], vars = {}, responses = [] } = ctx;
  if (ACTIONS.has(s.action)) { ctx.lastMessage = ''; ctx.actionMark = await startToastLog(page).catch(() => Date.now()); }
  // one {random} per case; remembered values as {name}; {data:…} = this server's value in data/test-data.json
  const v = (x) => {
    const out = fillPlaceholders(x, new Date(), random, vars, TEST_DATA);
    const missing = (String(out).match(/\{data:\s*([^}]+?)\s*\}/i) || [])[1];
    if (missing) {
      // e.g. "US3 in your test data file (data/test-data/haripriya-1.json)"
      const column = process.env.TESTLAB_TEST_DATA_COLUMN || String(process.env.ENV || '').toUpperCase();
      failureType('Test-data issue', `no value for "${missing}" for ${column}`);
      throw new Error(`No value for {data:${missing}} for ${column}`);
    }
    // a value an earlier step should have remembered but did not (e.g. the run stopped before it): never type the
    // placeholder itself into HRMNest — above all in a put-back step after "Finally:" (2-Dec-2026)
    const unset = (String(out).match(/\{([^{}]+)\}/) || [])[1];
    if (unset) throw new Error(`No value for {${unset}}: the step that remembers it did not run, so this step was not done`);
    return out;
  };
  switch (s.action) {
    case 'signIn': return signIn(page, s.role);
    case 'open': return page.goto(v(s.url), { waitUntil: 'domcontentloaded' });
    case 'openMenu':
      for (const item of s.menu.map(v)) {
        const el = await firstThere([page.getByRole('link', { name: exactText(item) }), page.getByRole('button', { name: exactText(item) }), page.getByText(exactText(item))], `The menu item "${item}"`);
        await el.click();
      }
      return page.waitForLoadState('domcontentloaded');
    case 'click': {
      const t = v(s.text);
      // a confirmation on top often repeats the action's text ("Approve" → "Approve"): look in the topmost open
      // window first, then the page (as the working scripts do with .last())
      const scopes = [];
      const top = page.locator('[role="alertdialog"], [role="dialog"]').filter({ visible: true }).last();
      if (await top.count().catch(() => 0)) scopes.push(top);
      scopes.push(page);
      // inside an open window, a partial match ("Buffer" → "Buffer – Allow a tolerance period", US3 3.10) comes before
      // anything on the page behind it, which the window's overlay covers anyway (US3 trial, 1-Dec-2026)
      const candidates = scopes.flatMap((sc) => [
        ...(s.role && s.role !== 'text' ? [sc.getByRole(s.role, { name: exactText(t) }), sc.getByRole(s.role, { name: t })] : []),
        sc.getByRole('button', { name: exactText(t) }), sc.getByRole('link', { name: exactText(t) }),
        sc.locator('[cmdk-item], [role="option"], [role="tab"], [role="menuitem"]').filter({ hasText: exactText(t) }), sc.getByText(exactText(t)),
        sc.getByText(t)]);
      if (/^pick a date$/i.test(t)) return (await findField(page, t, s.nth || 0)).click();
      const el = await firstThere(candidates, `"${t}"${s.role && s.role !== 'text' ? ` (${s.role})` : ''}`, s.nth || 0);
      return el.click();
    }
    case 'enter': {
      const el = await findField(page, s.field, s.nth || 0);
      await el.fill('');
      return el.fill(v(s.value));
    }
    case 'choose': {
      const el = await findField(page, s.field, s.nth || 0);
      const value = v(s.value);
      if (await el.evaluate((e) => e.tagName === 'SELECT').catch(() => false)) return el.selectOption({ label: value });
      await el.click();
      const option = await firstThere([page.locator('[cmdk-item], [role="option"], li[role="menuitem"]').filter({ hasText: exactText(value) }), page.getByText(exactText(value))], `The option "${value}" in "${s.field}"`);
      return option.click();
    }
    case 'chooseAny': {
      // the first real option of this organisation's list (never "Add New"); kept as {field} for later steps
      const el = await findField(page, v(s.field), s.nth || 0);
      let text;
      if (await el.evaluate((e) => e.tagName === 'SELECT').catch(() => false)) {
        text = await el.evaluate((e) => { const o = [...e.options].find((x) => x.value && !/^(select|add new)/i.test(x.text.trim())); if (o) e.value = o.value; return o ? o.text.trim() : ''; });
        if (!text) throw new Error(`The "${s.field}" list has no option to choose`);
        await el.selectOption({ label: text });
      } else {
        await el.click();
        const items = page.locator('[cmdk-item], [role="option"], li[role="menuitem"]').filter({ hasNotText: /^\s*(\+\s*)?Add New/i }).filter({ visible: true });
        await items.first().waitFor({ timeout: 15_000 }).catch(() => {});
        if (!(await items.count())) {
          failureType('Test-data issue', `the "${s.field}" list has no option in this organisation (only "Add New") — add one in Organization first`);
          throw new Error(`The "${s.field}" list has no option to choose`);
        }
        text = (await items.first().innerText()).replace(/\s+/g, ' ').trim();
        await items.first().click();
      }
      vars[String(s.field).toLowerCase()] = text;
      say('Chose', `"${text}" in "${s.field}" (the first option this organisation has)`);
      return;
    }
    case 'searchChoose': {
      // a list with its own search box (e.g. the Employee picker): open it, type, choose the option.
      // The open window and the main area are searched first, so a sidebar item with the same name is not taken.
      const value = v(s.value);
      const dlg = await topDialog(page);
      const scopes = [...(dlg ? [dlg] : []), page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), page];
      let el = null;
      for (const sc of scopes) { el = await firstThere(fieldCandidates(sc, s.field), `The "${s.field}" field`, s.nth || 0).catch(() => null); if (el) break; }
      if (!el) el = await findField(page, s.field, s.nth || 0);
      await el.click();
      await page.waitForTimeout(500);
      const box = page.locator('[cmdk-input], [role="listbox"] input, [role="dialog"] input[placeholder*="earch" i], [data-radix-popper-content-wrapper] input, input[placeholder*="earch" i]').filter({ visible: true }).last();
      if (await box.count().catch(() => 0)) await box.fill(value); else await page.keyboard.type(value, { delay: 40 });
      await pause(page, 1500);
      const option = await firstThere([page.locator('[cmdk-item], [role="option"], li[role="menuitem"]').filter({ hasText: exactText(value) }),
        page.locator('[cmdk-item], [role="option"], li[role="menuitem"]').filter({ hasText: value })], `The option "${value}" in "${s.field}"`);
      return option.click();
    }
    case 'pickDate': {
      const date = dateValue(v(s.value)) || dateValue(s.value);
      if (!date) throw new Error(`"${s.value}" is not a date (use {workday+7} or dd/mm/yyyy)`);
      const opener = await findField(page, s.field, s.nth || 0);
      return pickDate(page, opener, date);
    }
    case 'branchDate': {
      // the branch's own date right now (its clock may have been moved past midnight): the zone this case set, else the
      // branch's current zone read as the Admin; kept as dd/mm/yyyy so {D}, {D+1}, {D:text} work (2-Dec-2026)
      const branch = v(s.branch);
      let offset = [...changes].reverse().find((c) => c.kind === 'zone' && c.branch === branch)?.offset;
      if (offset === undefined || offset === null) {
        await signIn(page, 'admin');
        const { tz } = await openBranchForm(page, branch);
        offset = offsetOf((await tz.innerText()).trim());
        await page.keyboard.press('Escape').catch(() => {});
        if (offset === null) throw new Error(`The time zone of "${branch}" could not be read`);
      }
      const local = new Date(Date.now() + offset * 60_000);
      const value = `${String(local.getUTCDate()).padStart(2, '0')}/${String(local.getUTCMonth() + 1).padStart(2, '0')}/${local.getUTCFullYear()}`;
      vars[s.name.toLowerCase()] = value;
      say('Remembered', `{${s.name}} = ${value} (the date at "${branch}" now)`);
      return;
    }
    case 'waitBranchTime': {
      // exactly to the minute on the branch's own clock: the zone this case set ("Set the … branch time"), else the
      // branch's current zone read as the Admin (2-Dec-2026, clock cases that need minutes, not ±20)
      const branch = v(s.branch);
      let offset = [...changes].reverse().find((c) => c.kind === 'zone' && c.branch === branch)?.offset;
      if (offset === undefined) {
        await signIn(page, 'admin');
        const { tz } = await openBranchForm(page, branch);
        offset = offsetOf((await tz.innerText()).trim());
        await page.keyboard.press('Escape').catch(() => {});
        if (offset === null) throw new Error(`The time zone of "${branch}" could not be read`);
      }
      const now = new Date();
      const localSec = (((now.getUTCHours() * 60 + now.getUTCMinutes() + offset) % 1440 + 1440) % 1440) * 60 + now.getUTCSeconds();
      const [h, m] = s.time.split(':').map(Number);
      const waitSec = ((h * 3600 + m * 60 - localSec) % 86400 + 86400) % 86400;
      if (waitSec > 4 * 3600) {
        failureType('Test-data issue', `"${branch}" reaches ${s.time} only in ${Math.round(waitSec / 60)} minutes (more than 4 hours) — set the branch time closer first`);
        throw new Error(`${s.time} at "${branch}" is ${Math.round(waitSec / 60)} minutes away`);
      }
      test.setTimeout(test.info().timeout + waitSec * 1000 + 120_000);
      say('Branch clock', `waiting ${Math.round(waitSec / 60)} min until ${s.time} at "${branch}"`);
      return page.waitForTimeout(waitSec * 1000 + 2000);
    }
    case 'countRows':
    case 'rememberRows': {
      const want = v(s.text);
      const rows = page.locator('tbody tr, [role="row"]').filter({ hasText: want }).filter({ visible: true });
      await page.waitForTimeout(800);
      const n = await rows.count();
      if (s.action === 'rememberRows') { vars[s.name.toLowerCase()] = String(n); say('Remembered', `{${s.name}} = ${n} row(s) with "${want}"`); return; }
      say('Rows', `${n} row(s) with "${want}"`);
      return expect(n, `rows with "${want}"`).toBe(Number(v(s.count)));
    }
    case 'rememberCardNumber': {
      // a dashboard / report card: its title, and the first number in the card (e.g. "Remaining Leave 30.5 Days")
      const title = page.getByText(exactText(v(s.card))).filter({ visible: true }).first();
      await expect(title, `The "${s.card}" card`).toBeVisible({ timeout: 20_000 });
      const text = await title.evaluate((el) => {
        for (let p = el.parentElement, i = 0; p && i < 5; p = p.parentElement, i++) {
          const t = p.innerText.replace(el.innerText, ' ');
          if (/\d/.test(t)) return t;
        }
        return '';
      });
      const num = (text.match(/-?\d+(?:\.\d+)?/) || [''])[0];
      if (!num) throw new Error(`No number in the "${s.card}" card`);
      vars[s.name.toLowerCase()] = num;
      say('Remembered', `{${s.name}} = ${num} (the "${s.card}" card)`);
      return;
    }
    case 'calculate': {
      if (s.time) {
        // times hh:mm or hh:mm:ss (and plain seconds) with + and -: the result as hh:mm:ss (2-Dec-2026)
        const expr = v(s.expr);
        const secs = expr.replace(/(-?)(\d{1,3}):(\d{2})(?::(\d{2}))?/g, (all, sg, h, m, sec) => `${sg}${Number(h) * 3600 + Number(m) * 60 + Number(sec || 0)}`);
        if (!/^[\d\s+\-()]+$/.test(secs)) throw new Error(`"${expr}" is not a sum of times`);
        const total = Function(`"use strict"; return (${secs});`)();
        const a = Math.abs(total); const hms = `${total < 0 ? '-' : ''}${String(Math.floor(a / 3600)).padStart(2, '0')}:${String(Math.floor(a % 3600 / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
        vars[s.name.toLowerCase()] = hms;
        say('Calculated', `{${s.name}} = ${expr} = ${hms} (${total} s)`);
        return;
      }
      // numbers with + - * / and brackets only (e.g. "{left} - 0.33"); rounded to 2 decimals
      const expr = v(s.expr);
      if (!/^[\d\s.+\-*/()]+$/.test(expr)) throw new Error(`"${expr}" is not a sum of numbers`);
      const value = Math.round(Function(`"use strict"; return (${expr});`)() * 100) / 100;
      vars[s.name.toLowerCase()] = String(value);
      say('Calculated', `{${s.name}} = ${expr} = ${value}`);
      return;
    }
    case 'compare': {
      const a = v(s.left).trim(); const b = v(s.right).trim();
      const num = (x) => { const m = String(x).replace(/,/g, '').match(/-?\d+(?:\.\d+)?/); return m ? Number(m[0]) : NaN; };
      const na = num(a); const nb = num(b); const numeric = !Number.isNaN(na) && !Number.isNaN(nb);
      const ok = {
        equals: numeric ? na === nb : a === b, 'is equal to': numeric ? na === nb : a === b, 'does not equal': numeric ? na !== nb : a !== b,
        'is greater than': na > nb, 'is less than': na < nb, 'is at least': na >= nb, 'is at most': na <= nb,
      }[s.op];
      say('Compared', `"${a}" ${s.op} "${b}": ${ok ? 'yes' : 'no'}`);
      return expect(ok, `"${a}" ${s.op} "${b}"`).toBe(true);
    }
    case 'checkDatePickable': {
      const date = dateValue(v(s.value)) || dateValue(s.value);
      if (!date) throw new Error(`"${s.value}" is not a date (use {today+7} or dd/mm/yyyy)`);
      const opener = await findField(page, s.field, s.nth || 0);
      const disabled = await dateDisabled(page, opener, date);
      say('Calendar', `${date.toDateString()} in "${s.field}": ${disabled ? 'greyed out (cannot be picked)' : 'can be picked'}`);
      return expect(!disabled, `${date.toDateString()} should ${s.pickable ? '' : 'not '}be pickable in "${s.field}"`).toBe(s.pickable);
    }
    case 'setToggle': {
      const el = await toggleFor(page, v(s.label));
      if ((await isOn(el)) !== s.on) await el.click();
      return expect.poll(() => isOn(el), { timeout: 10_000, message: `"${s.label}" should be ${s.on ? 'on' : 'off'}` }).toBe(s.on);
    }
    case 'checkToggle': {
      const el = await toggleFor(page, v(s.label));
      return expect.poll(() => isOn(el), { timeout: 20_000, message: `"${s.label}" should be ${s.on ? 'on' : 'off'}` }).toBe(s.on);
    }
    case 'remember': {
      if (s.what === 'options') {
        const opts = await listOptions(page, v(s.field));
        vars[s.name.toLowerCase()] = opts.join(', ');
        say('Remembered', `{${s.name}} = ${opts.length} option(s): ${opts.join(', ')}`);
        return;
      }
      const value = s.column ? await cellText(page, v(s.row), v(s.column))
        : await (await findField(page, v(s.field))).evaluate((e) => ('value' in e && e.value !== undefined && e.tagName !== 'BUTTON' ? e.value : e.innerText) || '');
      vars[s.name.toLowerCase()] = String(value).trim();
      say('Remembered', `{${s.name}} = "${String(value).trim()}"`);
      return;
    }
    case 'checkCell': {
      const want = v(s.text);
      await expect.poll(async () => (await cellText(page, v(s.row), v(s.column)).catch(() => '')).includes(want), { timeout: 20_000,
        message: `"${s.column}" of the row with "${s.row}" should ${s.present ? '' : 'not '}show "${want}"` }).toBe(s.present);
      return;
    }
    case 'checkData': {
      // the data the page loaded from HRMNest (its own read calls, captured during the case) — no extra call is made
      const key = v(s.source).toLowerCase(); const want = v(s.text);
      const matching = () => responses.filter((r) => r.url.toLowerCase().includes(key));
      await expect.poll(() => matching().length, { timeout: 20_000, message: `No "${s.source}" data was loaded by the page — open the page that shows it first` }).toBeGreaterThan(0);
      const found = matching().some((r) => r.body.includes(want));
      say('Loaded data', `${matching().length} "${s.source}" response(s); "${want}" ${found ? 'found' : 'not found'}.`);
      return expect(found, `the loaded "${s.source}" data should ${s.present ? '' : 'not '}contain "${want}"`).toBe(s.present);
    }
    case 'uploadAttendance': {
      // the branch's OWN template (tester, 1-Dec-2026): it lists the branch's real employees; only the row with the
      // case's ID AND name is kept and only its date and check-in / check-out are filled — never a made-up row
      const date = dateValue(v(s.date)) || dateValue(s.date);
      if (!date) throw new Error(`"${s.date}" is not a date`);
      const status = new AttendanceStatusPage(page);
      await status.open();
      const tpl = await status.downloadTemplate({ date, branch: v(s.branch) });
      let filled;
      try { filled = fillAttendanceTemplate(tpl.text, { date, name: v(s.employee), id: v(s.id), from: s.from, to: s.to }); } catch (err) {
        if (err instanceof TemplateIssue) failureType('Test-data issue', `attendance upload: ${err.message}`);
        throw err;
      }
      const file = test.info().outputPath(`attendance-${Date.now()}.csv`);
      require('fs').writeFileSync(file, filled.csv);
      say('Template', `"${tpl.name}" (${filled.columns.join(' | ')}); filled ${filled.row.id} ${filled.row.name}: ${s.from} → ${s.to}`);
      await status.open();
      const r = await status.upload({ date, branch: v(s.branch), file });
      say('Upload', `${r.api}; message "${r.toast || 'none'}"${r.rowError ? `; row error "${r.rowError}"` : ''}.`);
      if (!r.status) throw new Error('The upload request was not seen');
      return;
    }
    case 'signInNamed': return signInNamed(page, v(s.name));
    case 'pickTime': return pickTimeIn(page, s);
    case 'allocate': {
      // pages/ShiftPages.js AllocationPage — the flow the shift smoke tests ran on US13 (28-Nov-2026)
      const date = dateValue(v(s.date)) || dateValue(s.date);
      if (!date) throw new Error(`"${s.date}" is not a date`);
      // General guard (tester, 2-Dec-2026 — every tester has their own organisation and dates): never add a shift on
      // a day that THIS tester's test data keeps as a prepared roster day for the same employee (the "… day" names of
      // kind rosterDay); other cases rely on those days exactly as they are
      const who = v(s.employee).trim().toLowerCase();
      for (const [name, entry] of Object.entries(CATALOG)) {
        if (entry.kind !== 'rosterDay') continue;
        const emp = String(TEST_DATA[String(entry.employee || '').toLowerCase()] || '').trim().toLowerCase();
        const day = dateValue(String(TEST_DATA[name.toLowerCase()] || ''));
        if (emp && emp === who && day && day.toDateString() === date.toDateString()) {
          failureType('Test-data issue', `${date.toDateString()} is "${name}" in your test data — a prepared roster day other cases rely on; this case must allocate on another day (run it another day)`);
          throw new Error(`Not allocated: ${date.toDateString()} is your prepared roster day "${name}" for ${v(s.employee)}`);
        }
      }
      const alloc = new AllocationPage(page);
      await alloc.openManual();
      await alloc.filter(v(s.shift), date);
      const r = await alloc.allocate(v(s.employee));
      ctx.lastMessage = r.toasts || '';
      say('Allocation', `${s.shift} on ${date.toDateString()} → ${s.employee}: "${r.toasts || 'no message'}" (server ${r.status || 'no call'})`);
      if (/Success/i.test(r.toasts)) {
        // no tested way to take an allocation out again: listed for the tester
        logCleanup(`Allocation made by a case: shift "${s.shift}" on ${date.toDateString()} → ${s.employee}. Remove it by hand if it should not stay.`);
      }
      if (s.mustSucceed && !/Success/i.test(r.toasts)) {
        failureType('Application defect (to confirm)', `the allocation was not saved: "${r.toasts || 'no message'}"`);
        throw new Error(`Allocating ${s.employee} to ${s.shift} was not saved: "${r.toasts || 'no message'}"`);
      }
      return;
    }
    case 'checkOffered': {
      const date = dateValue(v(s.date)) || dateValue(s.date);
      if (!date) throw new Error(`"${s.date}" is not a date`);
      const alloc = new AllocationPage(page);
      await alloc.openManual();
      await alloc.filter(v(s.shift), date);
      const offered = (await alloc.offeredEmployees()).map((t) => t.trim());
      await page.keyboard.press('Escape').catch(() => {});
      const panel = page.locator('[role="dialog"]').filter({ hasText: 'Add/Remove Staff' }).last();
      await panel.getByRole('button', { name: 'Cancel' }).click().catch(() => {});   // nothing is allocated
      const want = v(s.employee).toLowerCase();
      const there = offered.some((o) => o.toLowerCase().includes(want));
      say('Offered', `${s.shift} on ${date.toDateString()}: ${offered.length} offered${offered.length ? ` (${offered.slice(0, 12).join(', ')}${offered.length > 12 ? ' …' : ''})` : ''}.`);
      return expect(there, `"${s.employee}" should ${s.offered ? '' : 'not '}be offered for ${s.shift} on ${date.toDateString()}`).toBe(s.offered);
    }
    case 'record': {
      // written down, never judged (results to be ruled on); a missing element is recorded as such, not a failure
      let value;
      try {
        if (s.what === 'message') value = (await lastMessageOf(page, ctx)) || '(no message)';
        else if (s.what === 'cell') value = await cellText(page, v(s.row), v(s.column));
        else if (s.what === 'row') value = (await (await rowOrCard(page, v(s.row))).innerText()).replace(/\s+/g, ' ');
        else if (s.what === 'field') value = await (await findField(page, v(s.field))).evaluate((e) => ('value' in e && e.value !== undefined && e.tagName !== 'BUTTON' ? e.value : e.innerText) || '');
        else if (s.what === 'data') {
          await expect.poll(() => loadedItems(responses, v(s.source), v(s.who)).length, { timeout: 15_000 }).toBeGreaterThan(0).catch(() => {});
          const vals = [...new Set(loadedItems(responses, v(s.source), v(s.who)).map((x) => fieldOf(x, s.field)))];
          value = vals.length ? vals.join(' / ') : `(no "${s.source}" data for "${s.who}" was loaded)`;
        } else if (s.what === 'options') value = (await listOptions(page, v(s.field))).join(', ') || '(no options)';
        else if (s.what === 'day') value = ((await dayCell(page, v(s.day)).innerText()) || '').replace(/\s+/g, ' ').trim();
        else if (s.what === 'visible') value = (await (s.exact ? page.getByText(v(s.text), { exact: true }) : page.getByText(v(s.text))).first().isVisible({ timeout: 5000 }).catch(() => false)) ? 'visible' : 'not visible';
        else if (s.what === 'state') {
          const t = v(s.text);
          const el = await firstThere([page.getByRole('button', { name: exactText(t) }), page.getByRole('switch', { name: t }), page.getByRole('checkbox', { name: t }), ...fieldCandidates(page, t)], `"${t}"`);
          const disabled = await el.isDisabled().catch(() => false);
          const checked = await el.evaluate((e) => e.getAttribute('aria-checked') ?? (('checked' in e) ? String(e.checked) : null)).catch(() => null);
          value = `${disabled ? 'disabled' : 'enabled'}${checked != null ? `, ${checked === 'true' ? 'on' : 'off'}` : ''}`;
        }
      } catch (err) { value = `(not found: ${String(err.message).split('\n')[0]})`; }
      value = String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, 300);
      vars[s.name.toLowerCase()] = value;
      (ctx.recorded = ctx.recorded || []).push({ name: s.name, value });
      test.info().annotations.push({ type: 'Recorded', description: `${s.name} = ${value}` });
      say('Recorded', `${s.name} = "${value}"`);
      return;
    }
    case 'checkMessage': {
      const got = String(await lastMessageOf(page, ctx));
      return expect(got.includes(v(s.text)), `the last message ("${got || 'none'}") should ${s.present ? '' : 'not '}contain "${v(s.text)}"`).toBe(s.present);
    }
    case 'leaveStatusFilter': return leaveStatusFilter(page, v(s.status));
    case 'checkText': {
      // "the name \"X\"": the whole text of an element (QA Night ≠ QA Night3)
      const loc = (s.exact ? page.getByText(v(s.text), { exact: true }) : page.getByText(v(s.text))).first();
      return s.visible ? expect(loc).toBeVisible({ timeout: 20_000 }) : expect(loc).toBeHidden({ timeout: 20_000 });
    }
    case 'checkValue': {
      const el = await findField(page, s.field, s.nth || 0);
      return expect(el).toHaveValue(new RegExp(String(v(s.value)).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    }
    case 'checkUrl': return expect(page).toHaveURL(new RegExp(String(v(s.text)).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
    case 'wait': return page.waitForTimeout(s.seconds * 1000);
    case 'needsYes': return say('Tester\'s yes', `given for this run (${s.why})`);
    case 'press': return page.keyboard.press(s.key);
    case 'clickIcon': {
      // an icon with no text: the lucide icon class (e.g. lucide-pencil), else its tooltip / accessible name
      const scope = s.within ? await rowOrCard(page, v(s.within)) : page;
      const icon = String(s.icon).toLowerCase().replace(/\s+/g, '-');
      // US13 3.7.19 (2-Dec-2026): an employee card's icons are plain pictures with no name — the QR code first, the
      // pencil (Edit / open the profile) last; they are only found by their place in the card
      const cardIcons = s.within ? scope.locator('div.cursor-pointer:has(svg), button:has(svg)') : null;
      const byPlace = cardIcons && /^(pencil|edit|square-pen|pen)$/.test(icon) ? [cardIcons.last()] : cardIcons && /^qr/.test(icon) ? [cardIcons.first()] : [];
      const el = await firstThere([scope.locator(`svg[class*="lucide-${icon}" i]`), scope.locator(`[aria-label*="${s.icon}" i], [title*="${s.icon}" i]`),
        scope.getByRole('button', { name: exactText(s.icon) }), scope.locator(`[class*="${icon}" i]`), ...byPlace], `The "${s.icon}" icon${s.within ? ` in the row with "${s.within}"` : ''}`);
      return el.click();
    }
    case 'addSpots': {
      // the open Add Shift / Edit Shift form: Add Spots (once), the 2nd icon next to the day adds a row, the 1st copies
      const d = page.locator('[role="dialog"]').filter({ visible: true }).last();
      const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
      const day = DAYS.find((x) => x.toLowerCase() === s.day.toLowerCase());
      if (!day) throw new Error(`"${s.day}" is not a weekday`);
      const heading = () => d.getByText(day, { exact: true }).first();
      if (!(await heading().isVisible().catch(() => false))) await d.getByRole('button', { name: /^\s*Add Spots\s*$/i }).click();
      await expect(heading()).toBeVisible({ timeout: 10_000 });
      const icons = heading().locator('xpath=following-sibling::div/span');
      await icons.nth(1).click(); await page.waitForTimeout(800);
      const block = heading().locator('xpath=ancestor::div[2]');
      const pick = async (i, text) => {
        await block.getByRole('combobox').nth(i).click(); await page.waitForTimeout(600);
        const opts = page.locator('[cmdk-item], [role="option"]').filter({ hasNotText: /Add New/i });
        await (text ? opts.filter({ hasText: exactText(v(text)) }).first() : opts.first()).click();
      };
      // the newest row of the day (a day may already have rows)
      const rows = await block.getByPlaceholder('Spots').count();
      await pick((rows - 1) * 2, s.department); await pick((rows - 1) * 2 + 1, s.designation);
      await block.getByPlaceholder('Spots').nth(rows - 1).fill(String(s.count));
      if (s.copyTo) {
        await icons.nth(0).click(); await page.waitForTimeout(600);
        const targets = s.copyTo === 'all' ? DAYS.filter((x) => x !== day) : v(s.copyTo).split(/\s*,\s*|\s+and\s+/).map((x) => DAYS.find((y) => y.toLowerCase() === x.toLowerCase())).filter(Boolean);
        for (const t of targets) {
          // as ShiftListPage.addSpots: the tick box right after the day's name in the copy panel
          const box = block.getByText(t, { exact: true }).locator('xpath=following-sibling::button[@role="checkbox"]').first();
          if (!(await box.count())) throw new Error(`No "${t}" tick box in the copy-to-days panel of ${day}`);
          await box.click();
        }
        await block.getByRole('button', { name: 'Apply' }).click(); await page.waitForTimeout(600);
      }
      say('Spots', `${s.count} on ${day}${s.copyTo ? `, copied to ${s.copyTo === 'all' ? 'every day' : s.copyTo}` : ''}`);
      return;
    }
    case 'setLanguage': {
      // profile menu (the last header button) › the item with a sub-menu (its name is translated: Language, Idioma, اللغة …)
      // › the language as the list writes it ("English" may also be written "English (en-GB)")
      const want = v(s.language).replace(/\s*\(.*\)\s*$/, '').trim();
      // the arrow next to the signed-in user's name and e-mail (top right; US13 3.7.19 has no <header> element)
      const email = page.locator('p').filter({ hasText: /^\S+@\S+\.\S+$/ }).first();
      const arrow = email.locator('xpath=../following-sibling::*[1]');
      await ((await arrow.count()) ? arrow : email.locator('xpath=../..')).click();
      const sub = page.locator('[role="menuitem"][aria-haspopup="menu"], [role="menuitem"][data-state]').first();
      await sub.hover(); await page.waitForTimeout(600);
      if (!(await page.getByRole('menuitem', { name: exactText(want) }).isVisible().catch(() => false))) await sub.click();
      await page.getByRole('menuitem', { name: new RegExp(`^\\s*${want.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'i') }).first().click();
      await appReady(page, { idle: 30_000, extra: 1500 });   // was networkidle (30 s) + 1.5 s (speed plan, 2-Dec-2026)
      say('Language', want);
      return;
    }
    case 'clickRowIcon': {
      // the clickable icons of the row's action cell (custom icons without a name — screen map, US13 1-Dec-2026)
      const row = await rowOrCard(page, v(s.row));
      const cell = row.locator('td:last-child, [role="cell"]:last-child').first();
      // the icons may render a moment after the row (a fresh search), and are not always <svg> (US13 Working hours)
      let icons = cell.locator('button:has(svg), [role="button"]:has(svg), [class*="cursor-pointer"]:has(svg)');
      await icons.first().waitFor({ timeout: 8000 }).catch(() => {});
      if (!(await icons.count())) icons = cell.locator('button, [role="button"], [class*="cursor-pointer"], img');
      const n = await icons.count();
      if (!n) { failureType('Automation script failure (to confirm)', `the row with "${s.row}" has no action icons`); throw new Error(`No action icons in the row with "${s.row}"`); }
      const i = s.nth < 0 ? n - 1 : s.nth;
      if (i >= n) throw new Error(`The row with "${s.row}" has ${n} action icon(s), not ${i + 1}`);
      return icons.nth(i).click();
    }
    case 'clickIconNear': {
      // the icons next to a heading / label, e.g. the weekday blocks of Create Shift › Add Spots
      const t = v(s.text);
      const label = await firstThere([page.locator('[role="dialog"]').getByRole('heading', { name: exactText(t) }), page.getByRole('heading', { name: exactText(t) }),
        page.locator('[role="dialog"]').getByText(exactText(t)), page.getByText(exactText(t))], `"${t}"`);
      const icons = label.locator('xpath=..').locator('button:has(svg), [role="button"]:has(svg), [class*="cursor-pointer"]:has(svg)');
      const n = await icons.count();
      if (!n) throw new Error(`No icons next to "${t}"`);
      return icons.nth(s.nth < 0 ? n - 1 : Math.min(s.nth, n - 1)).click();
    }
    case 'checkDataField': {
      // one field of the loaded data, in the item of one employee (employee_name / name; a title such as "Dr" is ignored)
      const key = v(s.source).toLowerCase(); const who = v(s.who).toLowerCase().replace(/^(dr|mr|mrs|ms|miss)\.?\s+/, '').trim(); const want = String(v(s.value));
      const items = () => responses.filter((r) => r.url.toLowerCase().includes(key)).flatMap((r) => {
        let j; try { j = JSON.parse(r.body); } catch { return []; }
        const list = Array.isArray(j) ? j : Array.isArray(j?.data) ? j.data : [j?.data || j];
        return list.filter((x) => x && typeof x === 'object');
      }).filter((x) => String(x.employee_name || x.name || x.employee?.name || '').toLowerCase().replace(/^(dr|mr|mrs|ms|miss)\.?\s+/, '').trim().includes(who));
      await expect.poll(() => items().length, { timeout: 20_000, message: `No "${s.source}" data for "${s.who}" was loaded — open and filter the page that shows it first (e.g. Attendance Status: dates, Employee, Filter)` }).toBeGreaterThan(0);
      const valueOf = (x) => s.field.split('.').reduce((o, k) => (o == null ? o : o[k]), x);
      const values = items().map((x) => (valueOf(x) === undefined ? '(no such field)' : JSON.stringify(valueOf(x)).replace(/^"|"$/g, '')));
      const found = values.includes(want);
      say('Loaded data', `${s.source} for "${s.who}": ${s.field} = ${[...new Set(values)].join(' / ')}`);
      actual(`${s.source} for "${s.who}": ${s.field} = ${[...new Set(values)].join(' / ')}`);
      return expect(found, `"${s.field}" of the loaded "${s.source}" data for "${s.who}" should ${s.present ? '' : 'not '}be "${want}" (it is ${[...new Set(values)].join(' / ')})`).toBe(s.present);
    }
    case 'checkEnabled': {
      const t = v(s.text);
      const el = await firstThere([...(s.kind && s.kind !== 'field' ? [page.getByRole(s.kind, { name: exactText(t) })] : []), page.getByRole('button', { name: exactText(t) }),
        ...fieldCandidates(page, t), page.getByRole('button', { name: t })], `"${t}"`);
      return s.enabled ? expect(el).toBeEnabled({ timeout: 20_000 }) : expect(el).toBeDisabled({ timeout: 20_000 });
    }
    case 'checkRow': {
      const row = await rowOrCard(page, v(s.row));
      return s.present ? expect(row).toContainText(v(s.text), { timeout: 20_000 }) : expect(row).not.toContainText(v(s.text), { timeout: 20_000 });
    }
    case 'branchTime': return setBranchTime(page, { ...s, branch: v(s.branch) }, changes);
    case 'moveEmployee': return moveEmployee(page, { ...s, branch: v(s.branch) }, changes);
    case 'newEmployee': {
      // Employee › Add Employee (utils/testDataResolver addEmployee): permanent — the case's needsYes step ran before this
      const iso = (x) => { const m = String(v(x)).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); if (!m) throw new Error(`"${v(x)}" is not a date (dd/mm/yyyy)`); return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; };
      const r = await addEmployee(page, {
        first: s.first ? v(s.first) : `QA${s.name}`, title: s.title ? v(s.title) : 'Ms.', branch: s.branch ? v(s.branch) : '',
        joinIso: s.join ? iso(s.join) : '', confirmIso: s.confirm ? iso(s.confirm) : '', supervisor: s.supervisor ? v(s.supervisor) : '',
        shiftType: s.shiftType ? v(s.shiftType) : 'Fixed', workingHour: s.workingHour ? v(s.workingHour) : '', workEmail: s.workEmail ? v(s.workEmail) : '',
      }, say);
      vars[s.name.toLowerCase()] = r.name; vars[`${s.name.toLowerCase()} email`] = r.email;
      ctx.lastMessage = r.message;
      say('New employee', `{${s.name}} = ${r.name} (${r.email}) — "${r.message || 'no message'}"${r.added ? ', on the Active Employees list' : ', NOT added'}`);
      if (r.added) logCleanup(`QA employee created by a case (permanent): ${r.name}, ${r.email}${s.workEmail ? '' : ' — its temp-mail window stays open for the welcome mail'}.`);
      // a refusal is the point of a duplicate e-mail case (given work e-mail); otherwise the employee must be there
      if (!r.added && !s.workEmail) { failureType('Application defect (to confirm)', `Add Employee did not add "${r.name}": "${r.message || 'no message'}"`); throw new Error(`"${r.name}" was not added: "${r.message || 'no message'}"`); }
      return;
    }
    // ---- general forms (2-Dec-2026) ----
    case 'dialogButton': return dialogButton(page, s.which);
    // ---- round 5 (2-Dec-2026) ----
    case 'enterCell': {
      // the row with a text, the column whose header contains a text (e.g. "DEC 02 WED"), the box in that cell
      const want = v(s.column).toLowerCase();
      const header = page.locator('th, [role="columnheader"]').filter({ visible: true }).filter({ hasText: new RegExp(v(s.column).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') }).first();
      await expect(header, `The column "${v(s.column)}"`).toBeVisible({ timeout: 20_000 });
      const index = await header.evaluate((h) => [...h.parentElement.children].indexOf(h));
      const table = header.locator('xpath=ancestor::*[self::table or @role="table" or @role="grid"][1]');
      const tr = table.locator('tr, [role="row"]').filter({ hasText: v(s.row) }).filter({ visible: true }).first();
      await expect(tr, `The row with "${v(s.row)}"`).toBeVisible({ timeout: 20_000 });
      const box = tr.locator('td, [role="cell"], [role="gridcell"]').nth(index).locator('input, textarea, [contenteditable="true"]').first();
      await expect(box, `A box in "${v(s.row)}" under "${v(s.column)}"`).toBeVisible({ timeout: 10_000 });
      await box.fill(v(s.value));
      say('Entered', `"${v(s.value)}" in the row with "${v(s.row)}" under "${want}"`);
      return;
    }
    case 'checkDay': {
      const cell = dayCell(page, v(s.day));
      return s.present ? expect(cell).toContainText(v(s.text), { timeout: 20_000 }) : expect(cell).not.toContainText(v(s.text), { timeout: 20_000 });
    }
    case 'window': {
      ctx.windows = ctx.windows || { 1: page };
      if (s.open && !ctx.windows[2]) {
        const context2 = await page.context().browser().newContext({ baseURL: currentEnv && currentEnv.baseUrl });
        ctx.extraContexts = [...(ctx.extraContexts || []), context2];
        const p2 = await context2.newPage();
        await p2.goto('/app', { waitUntil: 'domcontentloaded' }).catch(() => {});
        ctx.windows[2] = p2;
      }
      ctx.window = s.which;
      say('Window', s.which === 2 ? 'second window (its own sign-in)' : 'first window');
      return;
    }
    case 'width': await page.setViewportSize({ width: s.width, height: 900 }); return say('Window width', `${s.width} px`);
    // ---- round 6 (2-Dec-2026) ----
    case 'rememberUrl': vars[s.name.toLowerCase()] = page.url(); return say('Remembered', `{${s.name}} = ${page.url()}`);
    case 'enterAfter': {
      // the first box after a text or a labelled control (e.g. the unnamed phone box after "Country selector")
      const scope = (await topDialog(page)) || page;
      const want = v(s.label);
      const anchor = scope.locator(`[aria-label="${want.replace(/"/g, '\\"')}"]`).or(scope.getByText(want, { exact: false })).filter({ visible: true }).first();
      await expect(anchor, `"${want}"`).toBeVisible({ timeout: 20_000 });
      const box = anchor.locator('xpath=following::input[not(@type="hidden") and not(@disabled)][1]');
      await box.fill(v(s.value));
      return say('Entered', `"${v(s.value)}" in the box after "${want}"`);
    }
    case 'rowsAllPages': {
      // counts the rows with a text on this page and every next page (the list's own pager), then goes back to page 1
      const want = v(s.text); let total = 0; let pages = 0;
      const nextBtn = () => page.locator('button:has(svg.lucide-chevron-right), [role="button"]:has(svg.lucide-chevron-right)').or(page.getByRole('button', { name: /^\s*(next|›|>)\s*$/i })).filter({ visible: true }).last();
      for (; pages < 50; pages++) {
        await page.waitForTimeout(1200);
        total += await page.locator('tbody tr, [role="row"]').filter({ hasText: want }).filter({ visible: true }).count();
        const n = nextBtn();
        if (!(await n.count()) || await n.isDisabled().catch(() => true) || (await n.getAttribute('aria-disabled')) === 'true') break;
        const before = await page.locator('tbody').first().innerText().catch(() => '');
        await n.click().catch(() => {});
        await page.waitForTimeout(1500);
        if ((await page.locator('tbody').first().innerText().catch(() => '')) === before) break;   // the pager did not move
      }
      vars[s.name.toLowerCase()] = String(total);
      return say('Remembered', `{${s.name}} = ${total} row(s) with "${want}" on ${pages + 1} page(s)`);
    }
    case 'download': {
      const button = page.getByRole('button', { name: v(s.button) }).or(page.getByText(v(s.button), { exact: true })).filter({ visible: true }).first();
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), button.click()]);
      const file = test.info().outputPath(dl.suggestedFilename() || `download-${Date.now()}`);
      await dl.saveAs(file);
      let text = ''; try { text = require('fs').readFileSync(file).toString('utf8'); } catch { /* binary */ }
      ctx.download = { name: dl.suggestedFilename() || '', text };
      return say('Downloaded', `${ctx.download.name} (${text.length} characters read)`);
    }
    case 'checkDownload': {
      if (!ctx.download) throw new Error('No file was downloaded in this case yet');
      const hay = s.name ? ctx.download.name : ctx.download.text;
      const has = hay.toLowerCase().includes(v(s.text).toLowerCase());
      say('Downloaded file', `${s.name ? 'name' : 'content'} ${has ? 'contains' : 'does not contain'} "${v(s.text)}"`);
      return expect(has, `the downloaded file ${s.name ? 'name' : ''} should ${s.present ? '' : 'not '}contain "${v(s.text)}"`).toBe(s.present);
    }
    case 'drag': {
      const from = page.getByText(v(s.from), { exact: false }).filter({ visible: true }).first();
      const to = page.getByText(v(s.to), { exact: false }).filter({ visible: true }).first();
      await from.dragTo(to);
      return say('Dragged', `"${v(s.from)}" to "${v(s.to)}"`);
    }
    case 'page': {
      // the list's own pager: a "Next" / "Previous" button, else the chevron icon of the pager
      const named = page.getByRole('button', { name: s.dir === 'next' ? /^\s*(next|›|>)\s*$/i : /^\s*(previous|prev|back|‹|<)\s*$/i }).filter({ visible: true }).last();
      if (await named.count()) { await named.click(); return say('Page', s.dir); }
      const icon = page.locator(`button:has(svg.lucide-chevron-${s.dir === 'next' ? 'right' : 'left'}), [role="button"]:has(svg.lucide-chevron-${s.dir === 'next' ? 'right' : 'left'})`).filter({ visible: true }).last();
      await expect(icon, `The ${s.dir} page control`).toBeVisible({ timeout: 10_000 });
      await icon.click(); await pause(page, 1500);
      return say('Page', s.dir);
    }
    case 'branchZone': return setBranchZone(page, { ...s, branch: v(s.branch), zone: v(s.zone) }, changes);
    case 'profileMenu': {
      // the arrow next to the signed-in user's name and e-mail (top right), as "Switch the language" opens it
      const email = page.locator('p').filter({ hasText: /^\S+@\S+\.\S+$/ }).first();
      const arrow = email.locator('xpath=../following-sibling::*[1]');
      await ((await arrow.count()) ? arrow : email.locator('xpath=../..')).click();
      const items = (await page.getByRole('menuitem').filter({ visible: true }).allInnerTexts()).map((t) => t.trim()).filter(Boolean);
      say('Profile menu', items.join(' | ') || '(no items seen)');
      return;
    }
    case 'rememberSum': {
      const { sum, count } = await columnSum(page, v(s.column), s.rows ? v(s.rows) : '');
      vars[s.name.toLowerCase()] = String(sum);
      say('Remembered', `{${s.name}} = ${sum} (sum of "${s.column}" over ${count} row(s)${s.rows ? ` with "${v(s.rows)}"` : ''})`);
      return;
    }
    case 'conditional': {
      // the condition is a check that is allowed to be false: only then is the step left out
      let holds = true;
      try { await runStep(page, s.cond, ctx); } catch { holds = false; }
      say('If', `${s.cond.line} → ${holds ? 'yes' : 'no'}${holds ? `; doing: ${s.step.line}` : '; step left out'}`);
      if (holds) return runStep(page, s.step, ctx);
      return;
    }
    default: throw new Error(`Unknown step: ${s.line}`);
  }
}

test.describe('Test cases written in Test Lab (step runner)', () => {
  for (const c of cases) {
    // the tags tell the report which testing type the result belongs to; the case ID comes from the "Case ID" note
    test(`${c.id} ${c.scenario} @${c.phase} @steps`, async ({ page }) => {
      test.info().annotations.push({ type: 'Case ID', description: c.id });
      expected(c.expected || '');
      const r = readiness(c);
      if (!r.ready) {
        failureType('Test-data issue', `the case's steps cannot run automatically: ${r.problems.map((p) => (p.step ? `step ${p.step}: ` : '') + p.message).join(' ')}`);
        throw new Error('The steps need details before they can run automatically (see the case in Test Lab).');
      }
      // "This case needs the tester's yes: …" — runs only when the run carries the tester's yes for this case
      const gate = r.steps.find((x) => x.action === 'needsYes');
      if (gate) {
        const yes = [process.env.RUN_YES, process.env.SANITY_YES].filter(Boolean).join(',').split(',').map((x) => x.trim().toUpperCase());
        test.skip(!(yes.includes('ALL') || yes.includes(c.id.toUpperCase())), `Not run: needs your yes for this run — ${gate.why}. Test Lab asks before each run: answer Yes to run it.`);
      }
      // On-demand test data (1-Dec-2026): find, check and — only if missing — create what this case needs, before
      // its steps; it runs only when every {data:…} name has a value for this tester, server and organisation
      const needed = dataKeys(c.steps);
      if (needed.length) {
        test.setTimeout(Math.max(test.info().timeout, 20 * 60_000));   // a first run may create items before the steps
        await test.step(`Test data: ${needed.join(', ')}`, async () => {
          try {
            await resolveCaseData(page, needed, TEST_DATA, { signInAdmin: () => signIn(page, 'admin'), say, logCleanup, checked: CHECKED_DATA });
          } catch (err) {
            const reason = err instanceof DataIssue ? err.message : `could not prepare it: ${String(err.message).split('\n')[0]}`;
            failureType('Test-data issue', reason);
            throw new Error(`Test data not ready: ${reason}`);
          }
        });
      }
      const random = String(Math.floor(1000 + Math.random() * 9000));
      const changes = [];          // branch time zones and employee moves made by this case — undone at the end
      // values remembered by "Remember … as "x"", and the HRMNest data the page loads (for "Check that the loaded … data")
      const ctx = { random, changes, vars: {}, responses: [] };
      page.on('response', async (res) => {
        try {
          if (!/\/v4\//.test(res.url()) || !['xhr', 'fetch'].includes(res.request().resourceType()) || ctx.responses.length > 400) return;
          ctx.responses.push({ url: res.url(), status: res.status(), body: (await res.text()).slice(0, 2_000_000) });
        } catch { /* a response without a body */ }
      });
      // a clock case signs in several times and saves twice more to put things back: more time than the usual 5 min
      // and long waits ("Wait 10 minutes") are added on top
      const waited = r.steps.filter((s) => s.action === 'wait').reduce((t, s) => t + s.seconds * 1000, 0);
      const clock = r.steps.some((s) => ['branchTime', 'moveEmployee'].includes(s.action));
      if (clock || waited > 60_000) test.setTimeout((clock ? 15 : 5) * 60_000 + waited);
      // "Finally:" — the steps after it put back what the case changed; they ALWAYS run (1-Dec-2026)
      const cut = r.steps.findIndex((s) => s.action === 'finally');
      const main = cut < 0 ? r.steps : r.steps.slice(0, cut);
      const putBack = cut < 0 ? [] : r.steps.slice(cut + 1);
      let mainError = null;
      try {
        for (const s of main) {
          await test.step(s.line, async () => {
            try { await runStep(page, s, ctx); } catch (err) {
              // a check that did not pass = what the tester expected did not happen
              if (/^check/.test(s.action) && !test.info().annotations.some((a) => a.type === 'Failure type')) {
                failureType('Application defect (to confirm)', `the check "${s.line}" did not pass`);
              }
              throw err;
            }
          });
        }
      } catch (err) { mainError = err; } finally {
        // every put-back step is tried, even when one of them fails; a failed one goes on the clean-up list
        let putBackError = null;
        for (const s of putBack) {
          await test.step(`Finally: ${s.line}`, async () => {
            try { await runStep(page, s, ctx); } catch (err) {
              putBackError = putBackError || err;
              say('Not put back', `${s.line}: ${String(err.message).split('\n')[0]}`);
              logCleanup(`${c.id}: the put-back step "${s.line}" failed — please check and do it by hand.`);
            }
          });
        }
        if (changes.length) await test.step('Put back the branch time zones and the employee\'s branch', () => restoreChanges(page, changes));
        for (const c of ctx.extraContexts || []) await c.close().catch(() => {});   // the second window, if opened
        if (mainError) throw mainError;
        if (putBackError) {
          failureType('Test-data issue', 'the case passed, but putting back what it changed did not fully work — see the clean-up list');
          throw putBackError;
        }
      }
      const rec = ctx.recorded || [];
      actual(`All ${main.length} steps done; every check passed${putBack.length ? `; ${putBack.length} put-back step(s) done` : ''}.`
        + (rec.length ? ` Recorded – awaiting ruling: ${rec.map((x) => `${x.name} = "${x.value}"`).join('; ')}.` : ''));
    });
  }
});
