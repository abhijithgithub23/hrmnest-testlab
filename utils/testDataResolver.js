// ------------------------------------------------------------------
// On-demand test data — the in-browser part (tester, 1-Dec-2026: "create only what's missing, only when a test
// case needs it"). Before a written case's steps run, resolveCaseData():
//   1. takes the {data:…} names the case needs and their dependencies (config/testDataCatalog.js);
//   2. for each, looks in the tester's mapping for this server + organisation (TESTLAB_TEST_DATA);
//   3. a mapped item is CHECKED in the tenant (it still exists and matches) and reused;
//   4. a missing (or no-longer-matching) item is CREATED — only that one — with a QA name; existing
//      organisation data is never edited;
//   5. every value found or created is saved back to the tester's own mapping through Test Lab;
//   6. the case's steps run only when every name has a value; otherwise it stops with a test-data issue.
// QA employees are permanent: created only when the tester confirmed it before the run (TESTLAB_ALLOW_EMPLOYEES).
// Their welcome mail is NOT read (temp-mail.org blocks automated browsers; never bypassed): the tester pastes it
// in My HRMNest logins, and until then only the cases that sign in AS that employee wait.
// Every created item is also written to the clean-up list, so the tester always knows what a run added.
// ------------------------------------------------------------------
const { requirementOf, resolutionOrder } = require('../config/testDataCatalog');
const { BranchPage } = require('../pages/OrganizationSetupPages');
const { WorkingHoursPage } = require('../pages/OrganizationPolicyPages');
const { ShiftListPage, AllocationPage } = require('../pages/ShiftPages');
const { AddEmployeePage } = require('../pages/AddEmployeePage');
const { EmployeeListPage } = require('../pages/EmployeeListPage');
const { dialog, field, fill, choose } = require('./sanity');
const { createInbox } = require('./tempMail');
const { inActiveList } = require('./employeeAdded');
const { startToastLog, toastsSince } = require('./toasts');
const { pickDate } = require('./datePicker');

class DataIssue extends Error {}
const pad = (n) => String(n).padStart(2, '0');
const ddmmyyyy = (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
const parseDdmmyyyy = (s) => { const m = String(s).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/); return m ? new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])) : null; };
const daysFromToday = (n) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + n); return d; };
const letters = () => [...Date.now().toString().slice(-6)].map((x) => 'abcdefghij'[Number(x)]).join('');
const minutes = (hhmm) => { const [h, m] = String(hhmm).split(':').map(Number); return h * 60 + m; };
const spanHours = (start, end) => { let d = minutes(end) - minutes(start); if (d <= 0) d += 1440; return d / 60; };
const exact = (t) => new RegExp(`^\\s*${String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i');

/** Saves a value through Test Lab (tester's own mapping, run's server + organisation). Silent when Test Lab is not reachable. */
// what this run already found or created (name → value), shared by all its workers: a failed case restarts the
// Playwright worker, which would otherwise start again from the test data as it was when the run began and
// check — or create — the same item again (1-Dec-2026: one new QA IST branch per case)
const runFile = () => (process.env.RUN_DIR ? require('path').join(process.env.RUN_DIR, 'test-data-this-run.json') : '');
function readRunFile() { try { return JSON.parse(require('fs').readFileSync(runFile(), 'utf8')); } catch { return {}; } }
function writeRunFile(name, value) {
  if (!runFile()) return;
  try { const m = readRunFile(); m[name.toLowerCase()] = value; require('fs').writeFileSync(runFile(), JSON.stringify(m, null, 2)); } catch { /* only a speed-up and a guard */ }
}
async function saveMapping(name, value, note, created) {
  writeRunFile(name, value);
  if (!process.env.TESTLAB_API || !process.env.TESTLAB_RUN_TOKEN) return;
  try {
    await fetch(`${process.env.TESTLAB_API}/api/run-data/mapping`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: process.env.TESTLAB_RUN_TOKEN, name, value, note, created: !!created }) });
  } catch { /* the value is still used in this run */ }
}

// ---------------- list helpers ----------------
async function rowTexts(page) {
  await pause(page, 1500);
  return page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())));
}
async function search(page, text) {
  const box = page.getByPlaceholder(/Search/i).first();
  if (await box.isVisible().catch(() => false)) { await box.fill(text); await box.press('Enter'); await pause(page, 2500); }
}
/** A QA name not yet used in the list: the plain name, else the name + a short letters suffix. */
async function freeName(page, base) {
  await search(page, base);
  const taken = (await rowTexts(page)).some((cells) => (cells[0] || '').toLowerCase() === base.toLowerCase());
  return taken ? `${base} ${letters()}` : base;
}

/** Opens a list and picks the option whose text is (or starts with) `text`; types into the list's search box when it has one. */
async function pickInList(page, opener, text) {
  await opener.click(); await page.waitForTimeout(600);
  const search = page.locator('[cmdk-input], [role=dialog] input[placeholder*="earch" i], [data-radix-popper-content-wrapper] input').filter({ visible: true }).last();
  if (await search.count().catch(() => 0)) { await search.fill(text); await page.waitForTimeout(600); }
  const items = page.locator('[cmdk-item], [role=option]').filter({ visible: true });
  const exactItem = items.filter({ hasText: exact(text) }).first();
  const item = (await exactItem.count()) ? exactItem : items.filter({ hasText: new RegExp(`^\\s*${String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i') }).first();
  if (!(await item.count())) { await page.keyboard.press('Escape'); throw new DataIssue(`"${text}" is not offered in the list`); }
  await item.click();
}

// ---------------- branches ----------------
async function branchZoneText(page, name) {
  const br = new BranchPage(page);
  await br.open(); await search(page, name);
  const row = page.locator('tbody tr').filter({ has: page.locator('td').first().filter({ hasText: exact(name) }) }).first();
  if (!(await row.count())) return null;
  // the row opens with its 1st action icon (screen map, US13 1-Dec-2026: rows do not open on a click)
  const edit = row.locator('td:last-child').locator('button:has(svg), [role="button"]:has(svg), [class*="cursor-pointer"]:has(svg)').first();
  await ((await edit.count()) ? edit : row).click(); await pause(page, 1500);
  const text = (await br.timeZoneCombo.innerText({ timeout: 15_000 }).catch(() => '')).trim();
  await br.dialogCancel.click().catch(() => page.keyboard.press('Escape'));
  if (!text) throw new Error(`the branch "${name}" is in the list, but its time zone could not be read`);
  return text;
}
/**
 * Facts of the tester's OWN branch (the Run-as Employee's), read from its edit form: time zone, country, city,
 * state. A QA branch Test Lab creates copies them, so nothing about a place is fixed in the code (tester,
 * 2-Dec-2026: "do not hard code anything"). Read once per run.
 */
let OWN_BRANCH = null;
async function ownBranchFacts(page) {
  if (OWN_BRANCH) return OWN_BRANCH;
  const data = (() => { try { return JSON.parse(process.env.TESTLAB_TEST_DATA || '{}'); } catch { return {}; } })();
  let name = String(data['run-as employee branch'] || readRunFile()['run-as employee branch'] || '').trim();
  if (!name && data['run-as employee name']) name = String(await READERS.runAsEmployeeBranch(page, data).catch(() => '') || '').trim();
  const facts = { zone: '', country: '', city: '', state: '', branch: name };
  const br = new BranchPage(page);
  await br.open();
  if (name) await search(page, name);
  const row = name ? page.locator('tbody tr').filter({ has: page.locator('td').first().filter({ hasText: exact(name) }) }).first() : page.locator('tbody tr').first();
  if (await row.count()) {
    const edit = row.locator('td:last-child').locator('button:has(svg), [role="button"]:has(svg), [class*="cursor-pointer"]:has(svg)').first();
    await ((await edit.count()) ? edit : row).click(); await pause(page, 1500);
    const d = dialog(page);
    facts.zone = (await br.timeZoneCombo.innerText({ timeout: 15_000 }).catch(() => '')).trim();
    facts.country = (await d.getByRole('combobox').filter({ hasNotText: /Time Zone|Working Hours|^\s*\+\d/i }).filter({ hasText: /\S/ }).allInnerTexts().catch(() => []))
      .map((t) => t.trim()).find((t) => t && !/^Select|UTC|GMT|\(|:\d/.test(t)) || '';
    facts.city = await d.getByRole('textbox', { name: /^City$/i }).first().inputValue().catch(() => '');
    facts.state = await d.getByRole('textbox', { name: /^State\/Province$/i }).first().inputValue().catch(() => '');
    await br.dialogCancel.click().catch(() => page.keyboard.press('Escape'));
  }
  OWN_BRANCH = facts;
  return facts;
}
/** A catalog zone of 'own' = the tester's own branch's time zone (no fixed zone). */
async function realZone(page, req) {
  if (req.zone && req.zone !== 'own' && req.zone.label) return req.zone;
  const z = (await ownBranchFacts(page)).zone;
  if (!z) throw new DataIssue(`the time zone of your own branch could not be read, so the QA branch "${req.qaName}" cannot copy it`);
  return { label: exact(z), text: z };
}
async function verifyBranch(page, req, name) { const zone = await realZone(page, req); const z = await branchZoneText(page, name); return !!z && zone.label.test(z); }
async function createBranch(page, req, data = {}) {
  const br = new BranchPage(page);
  await br.open();
  const zone = await realZone(page, req);
  const own = await ownBranchFacts(page);
  await br.open();
  const name = await freeName(page, req.qaName);
  await br.openAddForm();
  const d = dialog(page);
  await fill(d, /Branch Name/i, name);
  await fill(d, /Address/i, `${name} address`);
  await field(d, /Time Zone/i).click(); await page.waitForTimeout(600);
  const zones = page.locator('[cmdk-item], [role=option]');
  const all = (await zones.allInnerTexts()).map((t) => t.trim());
  const pick = all.find((t) => zone.label.test(t));
  if (!pick) throw new DataIssue(`no time zone option matches ${zone.label} for the branch "${name}"`);
  await zones.filter({ hasText: exact(pick) }).first().click();
  // US3 trial 1-Dec: "Country*" is not linked to its list, and the phone number has its own "Country selector"
  // (+376 by default) — so both are found by what the form shows (Add Branch snapshot), never by the label alone
  // country, city and state copied from the tester's own branch (2-Dec-2026: nothing fixed); without them the
  // list's first country is taken
  const countryBox = d.getByRole('combobox').filter({ hasText: /^\s*Select Country\s*$/ }).first();
  if (own.country) await pickInList(page, countryBox, own.country);
  else { await countryBox.click(); await page.locator('[cmdk-item], [role=option]').first().click(); }
  const dial = d.getByRole('combobox', { name: /Country selector/i }).first();
  if (own.country && await dial.count()) await pickInList(page, dial, own.country).catch(() => {});
  const phone = dial.locator('xpath=following::input[1]');
  await phone.fill(''); await phone.fill(`9${String(Date.now()).slice(-9)}`);
  await d.getByRole('textbox', { name: /^City$/i }).first().fill(own.city || `${name} city`);
  await d.getByRole('textbox', { name: /^State\/Province$/i }).first().fill(own.state || `${name} state`);
  // Default Working Hours (Add Branch form, combobox "Select Default Working Hours") when the catalog names one —
  // the hourly day-cost cases' branch fallback (LP-HDC-05: employee without a Working hour, 2-Dec-2026)
  if (req.defaultWorkingHours) {
    const wh = data[req.defaultWorkingHours.toLowerCase()];
    if (!wh) throw new DataIssue(`the default working hours "${req.defaultWorkingHours}" of "${req.name}" have no value yet`);
    await pickInList(page, d.getByRole('combobox', { name: /Default Working Hours/i }).or(d.getByRole('combobox').filter({ hasText: /Select Default Working Hours/i })).first(), wh);
  }
  const mark = await startToastLog(page);
  await d.getByRole('button', { name: /^Add$/i }).click();
  const msg = (await toastsSince(page, mark, 30_000, /Success|error|exists/i)).join(' / ');
  if (!/Success/i.test(msg)) throw new DataIssue(`the branch "${name}" was not added: "${msg || 'no message'}"`);
  return name;
}

// ---------------- working hours ----------------
async function verifyWorkingHours(page, req, name) {
  const wh = new WorkingHoursPage(page); await wh.open(); await search(page, name);
  const row = (await rowTexts(page)).find((c) => (c[0] || '').toLowerCase() === name.toLowerCase());
  return !!row && row.join(' ').includes(req.start) && row.join(' ').includes(req.end);
}
async function createWorkingHours(page, req) {
  const wh = new WorkingHoursPage(page); await wh.open();
  const name = await freeName(page, req.qaName);
  await wh.addButton.click();
  const d = dialog(page);
  await wh.namePlaceholder(d).fill(name);
  await wh.pickTime(d, 0, req.start);
  await wh.pickTime(d, 1, req.end);
  const mark = await startToastLog(page);
  await wh.submitButton(d).click();
  const msg = (await toastsSince(page, mark, 30_000, /Success|error|exists/i)).join(' / ');
  if (!/Success/i.test(msg)) throw new DataIssue(`the working hours "${name}" were not added: "${msg || 'no message'}"`);
  return name;
}

// ---------------- shifts ----------------
async function verifyShift(page, req, name) {
  const sh = new ShiftListPage(page); await sh.open();
  const rows = await sh.allRows();
  const row = rows.find((r) => r.toLowerCase().includes(name.toLowerCase()));
  return !!row && row.includes(req.start) && row.includes(req.end);
}
async function createShift(page, req, data) {
  const sh = new ShiftListPage(page); await sh.open();
  const existing = (await sh.allRows()).join('\n').toLowerCase();
  const name = existing.includes(req.qaName.toLowerCase()) ? `${req.qaName} ${letters()}` : req.qaName;
  await sh.openDrawer();
  await sh.fill({ code: `QA${letters().toUpperCase()}`.slice(0, 8), name, start: new Date(), nonExpiring: true, startTime: req.start, endTime: req.end,
    branch: req.branch ? data[req.branch.toLowerCase()] : undefined });
  // one spot on every weekday, with the organisation's first department and designation (read, never changed)
  const d = sh.drawer;
  await d.getByRole('button', { name: /Add Spots/i }).click();
  const icons = d.getByText('Monday', { exact: true }).first().locator('xpath=following-sibling::div/span');
  await icons.nth(1).click(); await page.waitForTimeout(800);
  const block = d.getByText('Monday', { exact: true }).first().locator('xpath=ancestor::div[2]');
  for (const i of [0, 1]) { await block.getByRole('combobox').nth(i).click(); await page.waitForTimeout(600); await page.locator('[cmdk-item], [role=option]').filter({ hasNotText: /Add New/i }).first().click(); }
  await block.getByPlaceholder('Spots').fill('5');
  const r = await sh.add();
  if (!/Success/i.test(r.toasts) && !(r.status >= 200 && r.status < 300)) throw new DataIssue(`the shift "${name}" was not added: "${r.toasts || r.status || 'no message'}"`);
  return name;
}

// ---------------- leave types ----------------
async function leavePolicyRow(page, name) {
  await page.goto('/app/organization/leavepolicy', { waitUntil: 'domcontentloaded' });
  await waitOrGiveUp(page.getByText(/Leave Builder/i).first(), 120_000);
  await search(page, name);
  return (await rowTexts(page)).find((c) => (c[0] || '').toLowerCase() === name.toLowerCase()) || null;
}
async function verifyLeaveType(page, req, name) {
  const row = await leavePolicyRow(page, name);
  // the Total No Of Leaves cell reads "40 hours" / "5 days" on US13 (screen map, 1-Dec-2026), "40" elsewhere
  if (!row) return false;
  // amount AND unit: "40 hours" is not "40 days" (a plain number counts as days)
  const cell = row.map((c) => String(c).trim()).find((c) => /^\d+(\.\d+)?\s*(hours?|days?|h|d)?$/i.test(c)) || '';
  const m = cell.match(/^(\d+(?:\.\d+)?)\s*(hours?|days?|h|d)?$/i);
  const unit = m && m[2] && /^h/i.test(m[2]) ? 'hours' : 'days';
  if (req.unit && m && unit !== req.unit) return false;
  return req.amount === undefined || (!!m && m[1] === String(req.amount));
}
// The Leave Builder window (a list's pop-up is also a dialog — always act in the builder itself).
const leaveBuilder = (page) => page.locator('[role="dialog"]').filter({ hasText: /Add Leave Policy|Edit Leave Policy/ }).first();
/** The list right after a label in the builder (e.g. "Gender*"), the nth one when a label repeats ("Day*"). */
const listAfter = (dlg, label, nth = 0) => dlg.getByText(new RegExp(`^\\s*${label}\\s*\\*?\\s*$`)).nth(nth).locator('xpath=following::*[@role="combobox"][1]');
/** Picks one option in a builder list and closes the list by clicking its label (Escape would close the builder). */
async function builderPick(page, dlg, label, option, nth = 0) {
  const list = listAfter(dlg, label, nth);
  await list.click(); await page.waitForTimeout(700);
  const items = page.locator('[role="option"], [cmdk-item]').filter({ visible: true });
  const item = items.filter({ hasText: new RegExp(`^\\s*${String(option).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`, 'i') }).first();
  if (!(await item.count())) {
    const offered = (await items.allInnerTexts().catch(() => [])).map((t) => t.trim()).slice(0, 12).join(', ');
    await dlg.getByText(new RegExp(`^\\s*${label}`)).nth(nth).click({ force: true }).catch(() => {});
    throw new DataIssue(`the Leave Builder list "${label}" has no "${option}" (offered: ${offered || 'nothing'})`);
  }
  await item.click(); await page.waitForTimeout(400);
  if (await items.count()) await dlg.getByText(new RegExp(`^\\s*${label}`)).nth(nth).click({ force: true }).catch(() => {});   // multi-select: close it
}
/** Ticks a builder tick box by its label when it is not ticked yet (it may be greyed out until its row is filled). */
async function tick(dlg, label) {
  const box = dlg.getByLabel(new RegExp(`^\\s*${label}\\s*$`)).first();
  if (!(await box.count())) return;
  for (let i = 0; i < 6 && await box.isDisabled().catch(() => false); i++) await dlg.page().waitForTimeout(500);
  const on = await box.evaluate((e) => e.getAttribute('aria-checked') === 'true' || e.getAttribute('data-state') === 'checked' || e.checked).catch(() => false);
  if (!on && !(await box.isDisabled().catch(() => true))) await box.click({ force: true }).catch(() => {});
}

/** The builder's message after Add / Submit. */
async function builderSave(page, dlg, button) {
  const mark = await startToastLog(page);
  await dlg.getByRole('button', { name: new RegExp(`^\\s*${button}\\s*$`, 'i') }).last().click();
  const msg = (await toastsSince(page, mark, 30_000, /Success|error|exists|required|invalid/i)).join(' / ');
  if (!/Success/i.test(msg)) throw new DataIssue(`the leave type was not saved: "${msg || 'no message'}"`);
}

/**
 * Creates a QA leave type that meets the requirement (tester, 2-Dec-2026: "automate leave type creation too").
 * Days types without special rules: the Basic builder. Hours types, Past Days or "advanced": the Advanced builder.
 * Applicable to: all genders / marital statuses, the requirement's QA branch (else All). Visible to employees.
 */
async function createLeaveType(page, req, data) {
  // Levels of Approval is only in the Advanced builder (2-Dec-2026)
  const advanced = req.unit === 'hours' || !!req.advanced || !!req.pastDays || !!req.weeksOfContract || !!req.levels;
  await page.goto('/app/organization/leavepolicy', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: /^\s*Leave Builder\s*$/i }).first().waitFor({ timeout: 120_000 });
  const name = await freeName(page, req.qaName);
  const code = `Q${letters().toUpperCase()}`.slice(0, 6);
  const branch = req.branch ? data[req.branch.toLowerCase()] : '';
  const amount = String(req.weeksOfContract ? (req.weeks || 5.6) : (req.amount ?? 1));
  await page.getByRole('button', { name: /^\s*Leave Builder\s*$/i }).first().click();
  const dlg = leaveBuilder(page);
  await dlg.getByText(/Leave Name/).first().waitFor({ timeout: 30_000 });
  const applicable = async () => {
    await builderPick(page, dlg, 'Gender', 'All');
    await builderPick(page, dlg, 'Marital Status', 'All');
    await builderPick(page, dlg, 'Branch', branch || 'All');
  };

  if (!advanced) {
    // Basic builder (screen map, US13 3.7.19)
    await dlg.getByLabel('Leave Name').first().fill(name);
    await dlg.getByLabel('No of Leaves').first().fill(amount);
    await dlg.getByLabel('Leave Code').first().fill(code);
    await dlg.locator('textarea').first().fill('QA automation test data').catch(() => {});
    const expiry = dlg.getByRole('button', { name: /Select Expiry Date|\d{2}\/\d{2}\/\d{4}/ }).first();
    if (await expiry.count()) { const d = new Date(); d.setFullYear(d.getFullYear() + 1); await pickDate(page, expiry, d); }
    await dlg.getByLabel(/^Yes$/).first().check({ force: true }).catch(() => dlg.getByText(/^\s*Yes\s*$/).first().click());   // Visible to Employee
    if (!req.noHalfDay) await tick(dlg, 'Allow Half Day');   // as the existing QA days types; off for a full-days-only type
    await applicable();
    await builderSave(page, dlg, 'Add');
    return name;
  }

  // Advanced builder: Basic Information › Levels of Approval › Entitlement › Applicable to › Restrictions › Submit
  await dlg.getByText(/Advanced Leave Builder/i).first().click(); await pause(page, 1500);
  await dlg.getByLabel('Leave Name').first().fill(name);
  await dlg.getByLabel('Leave Code').first().fill(code);
  await builderPick(page, dlg, 'Employee Visibility', 'Yes');
  await dlg.getByText(/^\s*Fixed Entitlement\s*$/).first().click().catch(() => {});
  await dlg.getByText(new RegExp(`^\\s*${req.unit === 'hours' ? 'Hours' : 'Days'}\\s*$`)).first().click();
  if (req.unit === 'hours') {
    await dlg.getByText(req.weeksOfContract ? /^\s*Weeks x weekly contract hours\s*$/ : /^\s*Fixed hours\s*$/).first().click();
    const wd = dlg.getByLabel('Working days per week').first(); if (await wd.count()) await wd.fill('5');
  }
  await dlg.getByPlaceholder('Enter description').first().fill('QA automation test data').catch(() => {});
  await pickDate(page, dlg.getByRole('button', { name: /Validity From|\d{2}\/\d{2}\/\d{4}/ }).first(), new Date());
  if (req.levels) {
    // Levels of Approval: one switch, OFF by default; ON = HR + Supervisor, both ticked and locked (KB, E2E-LP-073).
    // The screen map shows it as the tab's one unnamed control; ON is confirmed by "Supervisor" appearing.
    await dlg.getByText('Levels of Approval', { exact: true }).first().click(); await pause(page, 1200);
    const sw = dlg.getByRole('switch').first();
    if (await sw.count()) { if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click(); }
    else await dlg.locator('button:not([aria-label]):not(:has-text("Close")):not(:has-text("Next"))').filter({ hasNotText: /\S/ }).first().click();
    await pause(page, 1000);
    if (!(await dlg.getByText(/Supervisor/).first().isVisible().catch(() => false))) {
      throw new DataIssue('the Levels of Approval switch could not be turned on (no Supervisor level appeared) — the builder\'s switch needs mapping');
    }
  }
  await dlg.getByText('Entitlement', { exact: true }).first().click(); await pause(page, 1000);
  // as the existing QA Advanced types (screen map of QA Reg Adv Days / QA IST Hours / QA Hours Weeks, 2-Dec-2026):
  // eligible from day 0 of joining; ONE credit of the whole amount today; reset yearly on 31 December
  const today = new Date();
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  await dlg.getByLabel('Count').first().fill('0');
  await builderPick(page, dlg, 'Unit', 'Day(s)');
  await builderPick(page, dlg, 'Status', 'Date of Joining');
  await tick(dlg, 'Accrual');
  await builderPick(page, dlg, 'Accrual', 'One Time');
  await builderPick(page, dlg, 'Day', String(today.getDate()));
  await builderPick(page, dlg, 'Month', MONTHS[today.getMonth()]);
  await dlg.getByLabel(/^No\.?\s*of\s*(Leaves|hours|weeks)/i).first().fill(amount);
  await tick(dlg, 'Reset');
  await builderPick(page, dlg, 'Reset', 'Yearly');
  await builderPick(page, dlg, 'Day', '31', 1);
  await builderPick(page, dlg, 'Month', 'December', 1);
  await dlg.getByText('Applicable to', { exact: true }).first().click(); await pause(page, 1000);
  await applicable();
  await dlg.getByText('Restrictions', { exact: true }).first().click(); await pause(page, 1000);
  if (req.pastDays) { const past = dlg.getByLabel('Past Days').first(); if (!(await past.isChecked().catch(() => false))) await past.check({ force: true }).catch(() => dlg.getByText(/^\s*Past Days\s*$/).first().click()); }
  await builderSave(page, dlg, 'Submit');
  return name;
}

// ---------------- QA employees (permanent) ----------------
async function verifyEmployee(page, req, name) {
  const list = new EmployeeListPage(page); await list.open(); await list.searchFor(name); await pause(page, 2000);
  return (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(exact(name)).count()) > 0;
}
async function createEmployee(page, req, data, say, logCleanup) {
  if (process.env.TESTLAB_ALLOW_EMPLOYEES !== '1') {
    throw new DataIssue(`it needs a QA employee ("${req.name}") that does not exist yet — start the run again and confirm "Create if needed"`);
  }
  let sup = '';
  if (req.supervisor) {
    sup = data[req.supervisor.toLowerCase()];
    if (!sup) throw new DataIssue(`the supervisor "${req.supervisor}" of "${req.name}" has no value yet`);
  }
  const r = await addEmployee(page, {
    first: req.qaName.replace(/s+/g, ''), title: req.gender === 'Male' ? 'Mr.' : 'Ms.', branch: data[req.branch.toLowerCase()],
    joinIso: req.joinDate, confirmIso: req.confirmDate, supervisor: sup, roles: req.roles, shiftType: req.shiftType,
    workingHour: req.workingHours ? data[req.workingHours.toLowerCase()] : '',
  }, say);
  if (!r.added) throw new DataIssue(`the QA employee "${r.name}" was not added: "${r.message || 'no message'}" and not on the Active Employees list`);
  say('Created QA employee', `${r.name} (${r.email}) — its temp-mail window stays open: open the welcome mail there, note the password and save the login in My HRMNest logins, so cases can sign in as it`);
  logCleanup(`QA employee created (permanent): ${r.name}, ${r.email} — save its login (password from the welcome mail in its temp-mail window) in My HRMNest logins.`);
  return r.name;
}

/**
 * Fills and saves Employee › Add Employee (shared by the test data above and the case step "Add a new employee as …",
 * 2-Dec-2026). o: first (first name, letters), title, branch (as the list writes it), joinIso / confirmIso (YYYY-MM-DD;
 * default today / the 15th three months on), supervisor (name; default Not Applicable), roles, shiftType ('Variable' or
 * Fixed), workingHour (as the list writes it), workEmail (default: a fresh temp-mail inbox, its window left open).
 * Returns { name, email, message, added } — added = on the Active Employees list (the proof, 2-Dec-2026).
 * The last name is "Auto" + letters (names take no digits), so every run makes a new person.
 */
async function addEmployee(page, o, say = () => {}) {
  let address = o.workEmail;
  if (!address) {
    const mailContext = await page.context().browser().newContext();
    try { address = (await createInbox(mailContext)).address; } finally { await mailContext.close().catch(() => {}); }
  }
  const first = String(o.first).replace(/[^A-Za-z]/g, '') || 'QA'; const last = `Auto ${letters()}`;
  const name = `${first} ${last}`;
  const form = new AddEmployeePage(page); await form.open();
  await form.chooseFirst('Job Type');
  await form.acceptAutoGeneratedId().catch(() => {});
  await form.choose('Title', o.title || 'Ms.').catch(() => {});
  await form.firstName.fill(first); await form.lastName.fill(last); await form.workEmail.fill(address);
  if (o.branch) await form.choose('Branch', o.branch); else await form.chooseFirst('Branch');
  await form.chooseFirst('Designation'); await form.chooseFirst('Department');
  // a fixed joining / confirmation date when given (leave cases: credits depend on it), else today / +3 months
  if (o.joinIso) await form.pickExactDate('Date of Join', o.joinIso);
  else await form.pickDate('Date of Join', { day: new Date().getDate() });
  if (o.confirmIso) await form.pickExactDate('Confirmation Date', o.confirmIso);
  else await form.pickDate('Confirmation Date', { monthsAhead: 3, day: 15 });
  // approval chains (2-Dec-2026): the QA Supervisor (= Reporting Manager, N1) when one is named, else none
  if (o.supervisor) {
    await form.choose('Supervisor', o.supervisor).catch(async () => {
      // a long list may need the name typed first
      await (await form.dropdown('Supervisor')).click(); await page.keyboard.type(o.supervisor); await pause(page, 1500);
      await page.locator('[cmdk-item]').filter({ hasText: o.supervisor }).first().click();
    });
  } else await form.tickSupervisorNotApplicable().catch(() => {});
  // roles such as "Reporting Manager" for the QA Supervisor (only those this organisation offers)
  for (const role of o.roles || []) {
    const offered = await form.options('Roles').catch(() => []);
    if (offered.some((x) => x.trim().toLowerCase() === role.toLowerCase())) await form.choose('Roles', role).catch(() => {});
    else say('Role not offered', `"${role}" is not in this organisation's Roles list — ${name} is created without it`);
    await page.keyboard.press('Escape').catch(() => {});
  }
  await form.choose('Work Permit', 'Not Required').catch(() => {});
  await form.choose('Shift Type', /variable/i.test(o.shiftType || '') ? 'Variable (roster)' : 'Fixed').catch(() => {});
  // the form writes "Working hour" (screen map; label matching ignores case since 2-Dec-2026)
  if (o.workingHour) await form.choose('Working hour', o.workingHour).catch(() => form.choose('Working Hours', o.workingHour));
  const mark = await startToastLog(page);
  await form.save();
  const message = (await toastsSince(page, mark, 60_000, /Success|error|exists|limit|already|use/i)).join(' / ');
  // the proof is the Active Employees list (2-Dec-2026): a missed message must not count as "not added"
  const refused = /exists|limit|error|already|in use/i.test(message);
  const added = !refused && (/Success/i.test(message) || await inActiveList(page, name));
  return { name, email: address, message, added };
}

// ---------------- roster days (allocations, counted from the run day) ----------------
async function createRosterDay(page, req, data, say, logCleanup) {
  const date = daysFromToday(req.daysAhead);
  for (const shift of req.shifts || []) {
    const alloc = new AllocationPage(page);
    await alloc.openManual();
    await alloc.filter(data[shift.toLowerCase()], date);
    const r = await alloc.allocate(data[req.employee.toLowerCase()]);
    if (!/Success/i.test(r.toasts)) throw new DataIssue(`allocating ${data[shift.toLowerCase()]} to ${data[req.employee.toLowerCase()]} on ${ddmmyyyy(date)} failed: "${r.toasts || 'no message'}"`);
    logCleanup(`Allocation made for test data: ${data[shift.toLowerCase()]} on ${date.toDateString()} → ${data[req.employee.toLowerCase()]}.`);
  }
  return ddmmyyyy(date);
}

// ---------------- values read from other items ----------------
function zoneLabel(req) {
  if (req.zone?.named) {
    const z = new Intl.DateTimeFormat('en-GB', { timeZone: req.zone.named, timeZoneName: 'shortOffset' }).formatToParts(new Date()).find((p) => p.type === 'timeZoneName');
    return z ? z.value.replace(/^GMT\+0$/, 'GMT') : 'GMT';   // HRMNest shows plain "GMT" for London in winter
  }
  const m = String(req.zone?.offset || '').match(/^([+-])(\d{2}):(\d{2})$/);
  if (!m) return '';
  return `GMT${m[1]}${Number(m[2])}${m[3] !== '00' ? `:${m[3]}` : ''}`;
}
async function readField(page, req, data) {
  const of = requirementOf(req.of); const ofValue = data[of.name.toLowerCase()];
  switch (req.read) {
    case 'name': return ofValue;
    case 'namePrefix': return String(ofValue || '').split(/\s+/).slice(0, req.words || 2).join(' ');
    case 'start': return of.start;
    case 'startMinus15': { const t = (minutes(of.start) - 15 + 1440) % 1440; return `${pad(Math.floor(t / 60))}:${pad(t % 60)}`; }
    case 'hoursDecimal': return String(Math.round(spanHours(of.start, of.end) * 100) / 100);
    case 'hoursTimes': return String(Math.round(spanHours(of.start, of.end) * (req.times || 1) * 100) / 100);
    // the code HRMNest shows next to times (e.g. "CET" on 3.7.19), read from the branch's own data; the formula only as a fall-back
    case 'zoneLabel': return (ofValue && (await zoneCodeOf(page, ofValue).catch(() => ''))) || zoneLabel(of);
    case 'firstName': return String(ofValue || '').split(/\s+/)[0];
    case 'dateText': { const d = parseDdmmyyyy(ofValue); return d ? d.toDateString() : ''; }
    case 'plusOne': return String(Number(ofValue) + 1);
    default: throw new DataIssue(`reading "${req.name}" (${req.read}) is not automated yet`);
  }
}

const { READERS, zoneCodeOf } = require('./orgFacts');
const { pause, waitOrGiveUp } = require('./settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

// where each kind is listed (its own search box finds candidates by the QA name)
const LIST_OF = {
  branch: '/app/organization/branches', workingHours: '/app/organization/workinghours', shift: '/app/organization/shiftpolicy',
  leaveType: '/app/organization/leavepolicy',
};
/**
 * An existing QA-named item that meets the requirement: candidates are the list rows whose name starts with the
 * requirement's QA name (e.g. "QA IST", "QA IST abcd"); each is checked with the same check as a mapped item
 * (time zone, times, amount and unit …). '' when none matches.
 */
async function findExisting(page, req, skip) {
  if (!req.qaName) return '';
  let names = [];
  if (req.kind === 'employee') {
    const list = new EmployeeListPage(page); await list.open(); await list.searchFor(req.qaName); await pause(page, 2000);
    names = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).split('\n').map((l) => l.trim())
      .filter((l) => l.toLowerCase().startsWith(req.qaName.toLowerCase()));
  } else if (LIST_OF[req.kind]) {
    await page.goto(LIST_OF[req.kind], { waitUntil: 'domcontentloaded' });
    await pause(page, 2500);
    await search(page, req.qaName);
    names = (await rowTexts(page)).map((c) => (c[0] || '').trim()).filter((n) => n.toLowerCase().startsWith(req.qaName.toLowerCase()));
  } else return '';
  for (const name of [...new Set(names)].filter((n) => n && n !== skip).slice(0, 6)) {
    let ok = false; try { ok = await VERIFY[req.kind](page, req, name); } catch { ok = false; }
    if (ok) return name;
  }
  return '';
}
const VERIFY = { branch: verifyBranch, workingHours: verifyWorkingHours, shift: verifyShift, leaveType: verifyLeaveType, employee: verifyEmployee };
const CREATE = { branch: createBranch, workingHours: createWorkingHours, shift: createShift, leaveType: createLeaveType, employee: createEmployee };

/**
 * Makes sure every {data:…} name of a case has a value in `data` (lower-case name → value), finding, checking,
 * creating and saving as needed. Throws DataIssue (with a plain reason) when a name cannot be provided.
 * opts: { signInAdmin, say, logCleanup, checked: Set (names already checked in this run) }
 */
async function resolveCaseData(page, names, data, opts) {
  const { signInAdmin, say = () => {}, logCleanup = () => {}, checked = new Set() } = opts;
  const order = resolutionOrder(names);
  // found or created earlier in this run (by any worker): use it as checked
  for (const [k, val] of Object.entries(readRunFile())) { data[k] = val; checked.add(k); }
  let signedIn = false;
  const admin = async () => { if (!signedIn) { await signInAdmin(); signedIn = true; } };
  for (const name of order) {
    const req = requirementOf(name); const key = req.name.toLowerCase();
    if (req.kind === 'login') {
      if (!data[key]) {
        throw new DataIssue(req.role && !/^(Admin|Employee)$/.test(req.role)
          ? (req.pickOnly ? `"${req.name}": pick that login (${req.role}) under Runs › Run as › Additional logins — Test Lab never creates it` : `"${req.name}": add the login of your ${req.role.toLowerCase()} (HRMNest role ${req.role}, same organisation) in My HRMNest logins — Test Lab never creates it`)
          : `"${req.name}" comes from your Run-as logins — check them in My HRMNest logins`);
      }
      continue;
    }
    if (checked.has(key) && data[key]) continue;
    const have = data[key];
    if (req.kind === 'read' && READERS[req.read]) {
      // read from the tester's own organisation in every run — nobody types it in (2-Dec-2026, general for every tester)
      await admin();
      let v = ''; try { v = String(await READERS[req.read](page, data) || '').trim(); } catch (err) { say('Test data', `${req.name}: could not be read (${String(err.message).split(/\r?\n/)[0]})`); }
      if (!v && !have) throw new DataIssue(`"${req.name}" was not found in this organisation (read from HRMNest; nothing to create)`);
      if (v) { if (v !== have) await saveMapping(req.name, v, have ? `was "${have}"` : 'read from HRMNest', false); data[key] = v; say('Test data', `${req.name}: "${v}" (read from HRMNest)`); }
      checked.add(key); continue;
    }
    if (req.kind === 'history' || req.kind === 'read') {
      if (!have) throw new DataIssue(`"${req.name}" is existing data that is not created automatically — no value for this organisation yet`);
      checked.add(key); continue;
    }
    if (req.kind === 'field') {
      if (!have) { if (req.read === 'zoneLabel') await admin(); const v = await readField(page, req, data); if (!v) throw new DataIssue(`"${req.name}" could not be worked out`); data[key] = v; await saveMapping(req.name, v, '', false); }
      checked.add(key); continue;
    }
    if (req.kind === 'rosterDay') {
      const d = parseDdmmyyyy(have);
      const today = daysFromToday(0);
      if (!d || d < today) {                       // missing or in the past: a new day counted from today
        await admin();
        data[key] = await createRosterDay(page, req, data, say, logCleanup);
        await saveMapping(req.name, data[key], `day ${req.daysAhead} after the run day`, true);
        say('Test data', `${req.name}: ${data[key]} (allocated now)`);
      }
      checked.add(key); continue;
    }
    // branch / working hours / shift / leave type / employee: check the mapped one, else create
    await admin();
    if (have) {
      // a check that could not be done is NOT "missing": nothing is created then (1-Dec-2026 — a branch check that
      // could not open the branch created a new QA IST branch on every run)
      let ok;
      try { ok = await VERIFY[req.kind](page, req, have); } catch (err) {
        throw new DataIssue(`could not check "${have}" (${req.name}), so nothing was created: ${String(err.message).split('\n')[0]}`);
      }
      if (ok) { checked.add(key); writeRunFile(req.name, have); say('Test data', `${req.name}: reused "${have}"`); continue; }
    }
    // tester, 2-Dec-2026: "if the tenant has existing data that the case needs, select it; otherwise create new data".
    // Before creating: a QA-named item of this organisation that matches the case's requirement (only QA items — the
    // cases change what they use, so a real branch / leave type is never taken).
    const existing = await findExisting(page, req, have).catch((err) => { say('Test data', `${req.name}: looking for an existing match failed (${String(err.message).split(/\r?\n/)[0]})`); return ''; });
    if (existing) {
      data[key] = existing; await saveMapping(req.name, existing, 'found in this organisation (matches the requirement)', false);
      writeRunFile(req.name, existing); checked.add(key);
      say('Test data', `${req.name}: selected the existing "${existing}"`);
      continue;
    }
    const value = await CREATE[req.kind](page, req, data, say, logCleanup);
    data[key] = value;
    await saveMapping(req.name, value, '', true);
    if (req.kind !== 'employee') logCleanup(`Created for test data (${req.kind}): ${value}.`);
    say('Test data', `${req.name}: created "${value}"${have ? ` (the mapped "${have}" was missing or did not match)` : ''}`);
    checked.add(key);
  }
}

/**
 * A Day-based QA leave type for the spec files (utils/tenantData.js), Basic builder, `amount` days, every branch.
 * Reused when this organisation already has one with that name (an earlier run made it). Returns its name.
 */
async function createLeaveTypeForTests(page, { qaName, amount = 24, noHalfDay = false }) {
  if (await leavePolicyRow(page, qaName).then((r) => !!r).catch(() => false)) return qaName;
  return createLeaveType(page, { qaName, amount, noHalfDay }, {});
}

module.exports = { resolveCaseData, DataIssue, zoneLabel, createBranch, createLeaveTypeForTests, ownBranchFacts, addEmployee };
