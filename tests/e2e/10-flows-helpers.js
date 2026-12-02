// ------------------------------------------------------------------
// E2E — shared helpers for the business-flow specs (10-flows-*.spec.js), E2E-FLOW-001…042.
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md › "Part: End-to-end business
// flows across modules" (approved 29-Nov-2026). Added, not run.
// Not a spec file (no ".spec"), so Playwright does not collect it as tests.
//
// Data rules: Organisation / Employee / ATS / Asset / Billing writes → QA Auto organisation (qaAdmin).
// Leave / Attendance / Shifts / Timesheets → your organisation ('admin') with the Run-as employee ('employee').
// Extra logins and QA records that do not exist yet are read from .env (E2E_<WHAT>, optionally
// prefixed with the server, e.g. US3_E2E_SUPERVISOR_USER) and the flow skips as "Test data" without them.
// ------------------------------------------------------------------
const { test, expect, actual, failureType, signIn, openMenu, startToasts, toastTexts, tableRows, tableHeaders, dialog, clickAndRead } = require('../../utils/sanity');
const { LoginPage } = require('../../pages/LoginPage');
const { ApplyLeavePage, LeaveStatusPage } = require('../../pages/LeavePages');
const { CheckInPage, AttendanceStatusPage } = require('../../pages/AttendancePages');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { addDays, isWeekday, listFormat, MONTHS } = require('../../utils/datePicker');
const { employeeFact, needEmployee, orgName, envKey } = require('../../config/environments');
const { readState, saveState } = require('../../utils/runState');
const { crossBranchMidnight } = require('../../utils/timeTravel');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

/** The Run-as employee's name (call inside a test: skips as a test-data issue when it is not filled in). */
const NAME = (what = 'the flow signs in and searches for the Run-as employee') => needEmployee('NAME', what);
const BRANCH = employeeFact('BRANCH');
// the two leave types the flows apply for: the organisation's own (Test Data "Leave type" / "Second leave type", else
// found / created by utils/tenantData.js) - never a fixed name (tester, 2-Dec-2026). Filled by useFlowLeaveTypes(test).
const LT = { CASUAL: '', SICK: '' };
function useFlowLeaveTypes(test) { require('../../utils/tenantData').useTenantLeaveTypes(test, 2, ([a, b]) => { LT.CASUAL = a; LT.SICK = b; }); }
const S = 'e2e-flows';
const FLOW_TIMEOUT = 90 * 60_000;      // long flows (midnight waits included)

// ---------------- data and rules ----------------

/** A value from .env: <ENV>_<key> first, then <key>. '' when missing. */
function flowEnv(key) {
  return process.env[`${envKey.toUpperCase()}_${key}`] || process.env[key] || '';
}

/** A test-data value from .env; the flow skips as "Test data" when it is missing. */
function needData(key, what) {
  const v = flowEnv(key);
  test.skip(!v, `Test data: ${what} — set ${key} in .env.`);
  return v;
}

function us3Only(why) { test.skip(envKey !== 'us3', `US3 only: ${why}`); }

/** Escapes a value (a person's name) for use inside a RegExp. */
function escRe(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/** One hand-over check written to the report: "H3: …". */
function handOver(n, text) { actual(`H${n}: ${text}`); }

/** Marks the failure as the known defect when it is still there. */
function knownDefect(isPresent, ids) { if (isPresent) failureType('Known defect', `${ids} still present`); }

/** Long flow: generous timeout. */
function longFlow(minutes = 90) { test.setTimeout(minutes * 60_000); }

// ---------------- sessions ----------------

/** Drops the current session (local storage + cookies) and shows the Login page. */
async function signOut(page) {
  if (page.url().startsWith('http')) await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {});
  await page.context().clearCookies();
  await page.goto('/app/', { waitUntil: 'domcontentloaded' });
}

/** Signs in with an .env login pair <prefix>_USER / <prefix>_PASSWORD; returns the address reached. */
async function signInWith(page, prefix, what) {
  const user = needData(`${prefix}_USER`, `${what} login`);
  const pass = needData(`${prefix}_PASSWORD`, `${what} password`);
  await signOut(page);
  const login = new LoginPage(page);
  await login.open();
  await login.login(user, pass);
  await page.waitForURL(/\/app\/(?!$)/, { timeout: 120_000 }).catch(() => {});
  await pause(page, 5000);
  return page.url();
}

/** Text of the sidebar (menu groups and items as shown). */
async function sidebarText(page) {
  return (await page.locator('nav, aside').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
}

/** Types an address; returns { url, blocked, text }. blocked = redirected away, Not Found or refused. */
async function visit(page, route) {
  await page.goto(route, { waitUntil: 'domcontentloaded' });
  await pause(page, 5000);
  const text = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
  const blocked = !page.url().includes(route) || /Oops|Not Found|404|denied|not authori|permission|doesn't exist/i.test(text);
  return { url: page.url(), blocked, text };
}

/** Text of the main area. */
async function mainText(page) {
  return (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').first().innerText().catch(() => page.locator('body').innerText())).replace(/\s+/g, ' ');
}

/** Opens the bell; returns the item texts and closes it again (nothing marked read). */
async function bell(page) {
  const icon = page.locator('[aria-label*=notification i], [class*=bell i], svg[class*=bell i]').first();
  await icon.click().catch(() => {});
  await pause(page, 2000);
  const panel = page.locator('[role=dialog], [data-radix-popper-content-wrapper], [role=menu]').last();
  const text = (await panel.innerText().catch(() => '')).replace(/\s+/g, ' ');
  await page.keyboard.press('Escape');
  return text;
}

// ---------------- leave ----------------

/** A free weekday ≥ `from` days ahead, not in the signed-in person's Leave Status and not used in this run. */
async function freeWeekday(page, { from = 21, weekday = null } = {}) {
  const ls = new LeaveStatusPage(page);
  await ls.open();
  const listed = (await ls.listedStartDates()).join(' ');
  const used = readState(S).used || [];
  let d = addDays(new Date(), from);
  while (!isWeekday(d) || (weekday !== null && d.getDay() !== weekday) || listed.includes(listFormat(d)) || used.includes(listFormat(d))) d = addDays(d, 1);
  saveState(S, { used: [...used, listFormat(d)] });
  return d;
}

/** The signed-in person applies a leave (own, or on behalf in Admin View); returns { date, end, message }. */
async function applyLeave(page, { type = LT.CASUAL, date, end, half = null, reason = 'QA Auto', onBehalfOf = null, file = null } = {}) {
  end = end || date;
  const apply = new ApplyLeavePage(page);
  await apply.open();
  if (onBehalfOf) {
    await page.getByRole('button', { name: 'Switch to Admin View' }).click().catch(() => {});
    await pause(page, 2000);
    await page.getByText(/^Employee/).first().locator('xpath=following::*[@role="combobox"][1]').click();
    await page.locator('[cmdk-item], [role=option]').filter({ hasText: onBehalfOf }).first().click();
  }
  await apply.chooseType(type);
  await apply.chooseDates(date, end);
  if (half) await page.getByText(half, { exact: true }).first().click();
  if (file) await page.locator('input[type=file]').first().setInputFiles(file).catch(() => {});
  await apply.reason.fill(reason);
  const mark = await startToasts(page);
  await apply.submit();
  const message = await toastTexts(page, mark, 30_000, /submitted|success|error|already|insufficient|balance|cannot|maximum|minimum|least|only|attach|holiday|expired/i);
  if (/submitted|success/i.test(message)) test.info().annotations.push({ type: 'Created data', description: `${type}${half ? ` (${half})` : ''} ${listFormat(date)}${end !== date ? `–${listFormat(end)}` : ''}${onBehalfOf ? ` for ${onBehalfOf}` : ''}` });
  return { date, end, message };
}

/** Leave Status › Admin View, searched for `who`; allStatuses removes the default Pending chip. */
async function leaveAdminView(page, who = NAME(), { allStatuses = false } = {}) {
  const ls = new LeaveStatusPage(page);
  await ls.open();
  await ls.switchToAdmin.click().catch(() => {});
  await pause(page, 2000);
  if (allStatuses) await page.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
  await ls.search.fill(who); await ls.search.press('Enter'); await pause(page, 2500);
  return ls;
}

/** Admin/reviewer opens the request of `who` on `date` and clicks an action; returns the toast text. */
async function reviewAction(page, { who = NAME(), date, action, reason, pickType, allStatuses = false, times = null }) {
  const ls = await leaveAdminView(page, who, { allStatuses });
  await ls.row(listFormat(date)).click();
  const dlg = dialog(page);
  await expect(dlg).toBeVisible();
  const mark = await startToasts(page);
  await dlg.getByRole('button', { name: new RegExp(`^\\s*${action}\\s*$`, 'i') }).first().click();
  await pause(page, 1000);
  const confirm = page.locator('[role=dialog], [role=alertdialog]').last();
  if (pickType) {
    await confirm.getByRole('combobox').first().click().catch(() => {});
    await page.locator('[cmdk-item], [role=option]').filter({ hasText: pickType }).first().click().catch(() => {});
  }
  if (times) {                                     // Not a Leave: check-in / check-out times
    const boxes = confirm.locator('input');
    await boxes.nth(0).fill(times[0]).catch(() => {});
    await boxes.nth(1).fill(times[1]).catch(() => {});
  }
  if (reason) await confirm.locator('textarea, input').last().fill(reason).catch(() => {});
  await confirm.getByRole('button', { name: new RegExp(`^\\s*(${action}|Yes|Confirm|Submit|Save)\\s*$`, 'i') }).last().click().catch(() => {});
  return toastTexts(page, mark, 30_000, /Success|Approved|Rejected|Cancelled|Loss of Pay|not covered|error|fail/i);
}

/** Text of the signed-in person's own Leave Status row for `date`. */
async function ownLeaveRow(page, date) {
  const ls = new LeaveStatusPage(page);
  await ls.open();
  return (await ls.row(listFormat(date)).innerText().catch(() => '')).replace(/\s+/g, ' ');
}

/** Own Leave Balance as { type: { total, applied, balance } }. */
async function readBalances(page) {
  await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
  const h = await tableHeaders(page);
  const col = (re) => h.findIndex((x) => re.test(x));
  const [ti, ai, bi] = [col(/^Total/i), col(/^Applied/i), col(/^Balance/i)];
  const rows = await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())));
  const map = {};
  for (const c of rows) if (c[0]) map[c[0]] = { total: Number(c[ti]), applied: Number(c[ai]), balance: Number(c[bi]) };
  return map;
}
const showBalances = (m) => Object.entries(m).map(([t, v]) => `${t} ${v.total}/${v.applied}/${v.balance}`).join('; ');

/** The "Available" figure on Apply Leave for a type, and the types offered. */
async function applyLeaveOffer(page, type) {
  const apply = new ApplyLeavePage(page);
  await apply.open();
  await apply.leaveType.click();
  const types = (await page.locator('[cmdk-item]').allInnerTexts()).map((t) => t.trim());
  await page.keyboard.press('Escape');
  let available = NaN;
  if (type && types.includes(type)) {
    await apply.chooseType(type); await pause(page, 1500);
    available = Number(((await mainText(page)).match(/Available[^\d-]*(-?\d+(\.\d+)?)/i) || [])[1] ?? NaN);
  }
  return { types, available };
}

/** Leave Calendar event texts in the month of `date`. */
async function calendarEvents(page, date) {
  await openMenu(page, 'Leave', 'Leave Calendar', '/app/leave/leavecalendar');
  const title = async () => (await page.locator('.rbc-toolbar-label, h2, h3').first().innerText().catch(() => '')).trim();
  for (let i = 0; i < 24 && !(await title()).includes(MONTHS[date.getMonth()]); i++) {
    await page.getByRole('button', { name: /^(Next|›|>)$/ }).first().click(); await page.waitForTimeout(1200);
  }
  return page.locator('.rbc-event').allInnerTexts();
}

/** Leave Status (Admin View) filtered by a status, e.g. 'Unapproved', 'Loss of pay'. Returns the rows. */
async function leaveRowsByStatus(page, status, who = NAME()) {
  await leaveAdminView(page, who, { allStatuses: true });
  await page.getByRole('button', { name: /filter/i }).first().click().catch(() => {});
  await pause(page, 1500);
  const panel = dialog(page);
  await panel.getByRole('combobox').first().click().catch(() => {});
  await page.locator('[cmdk-item], [role=option]').filter({ hasText: new RegExp(`^\\s*${status}\\s*$`, 'i') }).first().click().catch(() => {});
  await page.keyboard.press('Escape');
  await panel.getByRole('button', { name: /^(Apply|Filter|Search|Submit)$/i }).last().click().catch(() => {});
  await pause(page, 2500);
  return (await tableRows(page)).filter((r) => !/No data/i.test(r));
}

/** Leave Ledger text for an employee and type (US3). */
async function ledgerText(page, who = NAME(), type = null) {
  await openMenu(page, 'Leave', 'Leave Ledger', '/app/organization/leavepolicy');
  await page.getByText('Leave Ledger', { exact: true }).first().click().catch(() => {});
  const box = page.getByPlaceholder(/Search|Employee/i).first();
  if (await box.isVisible().catch(() => false)) {
    await box.fill(who); await pause(page, 2000);
    await page.locator('[cmdk-item], [role=option], li').filter({ hasText: who }).first().click().catch(() => {});
    await pause(page, 3000);
  }
  if (type) { await page.getByText(type, { exact: true }).first().click().catch(() => {}); await pause(page, 2000); }
  return mainText(page);
}
const ledgerBalance = (text) => Number((text.match(/Balance[^\d-]*(-?\d+(\.\d+)?)/i) || [])[1] ?? NaN);

// ---------------- attendance ----------------

/** Employee CheckIn page state: { checkInEnabled, state, dateLine }. */
async function checkInView(page) {
  const ci = new CheckInPage(page);
  await ci.open();
  return {
    checkInEnabled: await ci.checkInButton.isEnabled().catch(() => false),
    state: await ci.state(),
    dateLine: ((await mainText(page)).match(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\w*,? [^|]{6,30}\d{4}/) || [''])[0],
    ci,
  };
}

/** Attendance Status rows for one day and employee. */
async function attendanceRows(page, date, who = NAME()) {
  const st = new AttendanceStatusPage(page);
  await st.open();
  return st.filter(date, who);
}

/**
 * Branch midnight for flows in your organisation (always behind needsYes): moves `branch` so its midnight is
 * minutes away, runs before(), waits past midnight and polls check().
 */
async function branchMidnight(page, { branch = BRANCH, who = 'admin', before, check, minutes = 20 }) {
  return crossBranchMidnight(page, { branch, signInAdmin: () => signIn(page, who), before, check, minutes });
}

// ---------------- employees, masters, reports ----------------

/** Names of employees matching `search` in an Employee Profile tab (Active by default). */
async function employeeNames(page, search, tab = null) {
  const list = new EmployeeListPage(page);
  await list.open();
  if (tab) { await page.getByText(tab, { exact: true }).first().click(); await pause(page, 2500); }
  await list.searchFor(search);
  const text = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText();
  return [...new Set(text.split('\n').map((l) => l.trim()).filter((l) => l.toLowerCase().includes(search.toLowerCase())))];
}

/** Opens an employee profile (Edit when it opens read-only), optionally on a tab. */
async function openEmployee(page, name, tab = null) {
  const list = new EmployeeListPage(page);
  await list.open();
  await list.searchFor(name);
  await list.openProfile(name);
  await pause(page, 3000);
  await page.getByRole('button', { name: /^Edit$/i }).first().click({ timeout: 5000 }).catch(() => {});
  if (tab) { await page.getByText(tab, { exact: true }).first().click(); await pause(page, 1500); }
}

/** Update / Save on the current page; returns the toast text. */
async function updateMain(page) { return clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Update|Save)$/i); }

/** Opens a list page and returns the "No Of Employees" (or similar count) of the row with `name`. */
async function rowCount(page, name, header = /No\.? ?Of Employees|Employees|Count/i) {
  const h = await tableHeaders(page);
  const i = h.findIndex((x) => header.test(x));
  const row = page.locator('tbody tr').filter({ hasText: name }).first();
  if (!(await row.count())) return NaN;
  const cells = await row.locator('td').allInnerTexts();
  return Number((cells[i] || '').trim());
}

/** Billing › Overview figures: { text, licences, inContract, nextInvoice }. */
async function billingOverview(page) {
  await openMenu(page, 'Billing', 'Overview', '/app/billing/overview');
  const text = await mainText(page);
  const num = (re) => Number(((text.match(re) || [])[1] || '').replace(/[^\d.]/g, '')) || NaN;
  return {
    text,
    licences: num(/Licen[cs]es?[^\d]*(\d+)/i),
    inContract: num(/Staff currently in contract[^\d]*(\d+)/i),
    nextInvoice: num(/Next Invoice Amount[^\d$]*\$?\s*([\d,.]+)/i),
  };
}

/** Opens a report from Reports and returns its main text. */
async function reportText(page, item, url) {
  await openMenu(page, 'Reports', item, url);
  await pause(page, 3000);
  return mainText(page);
}

/** Opens a list page (group › item), presses its add button, fills the drawer by labels; returns the toast. */
async function addOnList(page, { group, item, url, button = /^\s*(\+\s*)?(Add|Create)\b/i, fill = {}, pick = {}, save = /^(Add|Save|Create|Submit)$/i }) {
  await openMenu(page, group, item, url);
  await page.getByRole('button', { name: button }).first().click();
  await pause(page, 1500);
  const d = dialog(page).or(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))')).first();
  const { fill: fillField, choose } = require('../../utils/sanity');
  for (const [label, value] of Object.entries(fill)) await fillField(d, label, value).catch(() => {});
  for (const [label, value] of Object.entries(pick)) await choose(d, label, value).catch(() => {});
  const msg = await clickAndRead(d, save, 60_000);
  await page.keyboard.press('Escape').catch(() => {});
  return msg;
}

module.exports = {
  NAME, BRANCH, get CASUAL() { return LT.CASUAL; }, get SICK() { return LT.SICK; }, useFlowLeaveTypes, FLOW_TIMEOUT,
  flowEnv, needData, us3Only, escRe, orgName, handOver, knownDefect, longFlow,
  signOut, signInWith, sidebarText, visit, mainText, bell,
  freeWeekday, applyLeave, leaveAdminView, reviewAction, ownLeaveRow, readBalances, showBalances, applyLeaveOffer,
  calendarEvents, leaveRowsByStatus, ledgerText, ledgerBalance,
  checkInView, attendanceRows, branchMidnight,
  employeeNames, openEmployee, updateMain, rowCount, billingOverview, reportText, addOnList,
};
