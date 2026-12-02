// ------------------------------------------------------------------
// E2E — Employee Profile › Edit Employee Profile › Separation tab and Notes panel
// (E2E-EMP-115…127), approved 29-Nov-2026.
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md, "# Part: Employee Profile"
// (EMP-P-04-T8, EMP-P-04-M1). Manual: UserManual/Manual/C03_Employee_Management.md.
// Added only — not run. Status changes only on dedicated "QA Auto …" employees of the QA Auto
// organisation, named in .env (each status change needs the tester's yes).
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, needsYes, startToasts, toastTexts, stamp, testFile, TINY_PNG } = require('../../utils/sanity');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { CheckInPage } = require('../../pages/AttendancePages');
const { createInbox } = require('../../utils/tempMail');
const { expectEmployeeAdded } = require('../../utils/employeeAdded');
const { crossBranchMidnight, logCleanup } = require('../../utils/timeTravel');
const { pickDate, dayLabel, addDays } = require('../../utils/datePicker');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { tenantMasters } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)

const LIST = '/app/employeeprofile/activeemployee';
const EX = '/app/employeeprofile/exemployee';
const REASONS = ['Contract Not Renewed', 'Deceased', 'Dismissed', 'Resigned – Company Requested', 'Resigned – Self', 'Retired', 'Laid Off'];
const envVal = (k) => (process.env[k] || '').trim();
const MASTERS = {
  jobType: envVal('E2E_QA_JOBTYPE'), branch: envVal('E2E_QA_BRANCH'),
  designation: envVal('E2E_QA_DESIGNATION'), department: envVal('E2E_QA_DEPARTMENT'),
};
// the organisation's own Job Type / Branch / Designation / Department where the tester's Test Data names none
// (Organization lists; created when a list is empty) - never a fixed name (tester, 2-Dec-2026)
test.beforeAll(async ({ browser }) => { const own = await tenantMasters(browser, 'qaAdmin'); for (const k of Object.keys(MASTERS)) if (!MASTERS[k]) MASTERS[k] = own[k]; });

// ---------------- helpers (kept in this file: shared files are not edited) ----------------

function needData(key, what) { const v = envVal(key); test.skip(!v, `Test data: ${what} (.env ${key}).`); return v; }
const mainText = async (page) => (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).replace(/[ \t]+\n/g, '\n');
async function signInAs(page, key, what) {
  const user = envVal(`${key}_USER`); const pass = envVal(`${key}_PASSWORD`);
  test.skip(!user || !pass, `Test data: ${what} login (.env ${key}_USER / ${key}_PASSWORD).`);
  if (page.url().startsWith('http')) { await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {}); await page.context().clearCookies(); }
  const login = new LoginPage(page); await login.open(); await login.login(user, pass);
  await new DashboardPage(page).waitUntilLoaded();
}
/** Tries to sign in with a .env login; returns the message (or "signed in") and the seconds taken. */
async function tryLogin(page, key) {
  const user = envVal(`${key}_USER`); const pass = envVal(`${key}_PASSWORD`);
  test.skip(!user || !pass, `Test data: login (.env ${key}_USER / ${key}_PASSWORD).`);
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {}); await page.context().clearCookies();
  const login = new LoginPage(page); await login.open();
  const mark = await startToasts(page); const t0 = Date.now();
  await login.login(user, pass);
  const msg = await toastTexts(page, mark, 30_000, /Login Failed|Invalid|error|disabled|inactive/i);
  const ok = await page.getByText('Dashboard').first().isVisible({ timeout: 5000 }).catch(() => false);
  return { msg: msg || (ok ? 'signed in' : ''), seconds: Math.round((Date.now() - t0) / 1000) };
}
async function openList(page, tab = null) {
  await openMenu(page, 'Employee(?: Profile)?', 'Active Employees?', LIST);
  await expect(page.getByText('Active Employees').first()).toBeVisible({ timeout: 120_000 });
  await pause(page, 2500);
  if (tab) { await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(tab, { exact: true }).first().click(); await pause(page, 3000); }
}
async function search(page, text) { await new EmployeeListPage(page).searchFor(text); await pause(page, 1500); }
async function onTab(page, name, tab = null) { await openList(page, tab); await search(page, name); return (await mainText(page)).includes(name); }
async function onEx(page, name) { await openMenu(page, 'Employee(?: Profile)?', 'Ex-Employees?', EX); await pause(page, 3000); await page.getByPlaceholder(/Search/i).first().fill(name).catch(() => {}); await page.keyboard.press('Enter'); await pause(page, 2500); return (await mainText(page)).includes(name); }
function cardOf(page, name) { return page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(name, { exact: true }).first().locator('xpath=ancestor::div[3]'); }
const pencil = (card) => card.locator('[class*="pencil" i], [aria-label*="edit" i], button:has(svg)').last();
async function qaEmployee(page, n = 0) {
  await openList(page); await search(page, 'QA Auto');
  const names = [...new Set((await mainText(page)).split('\n').map((l) => l.trim()).filter((l) => /^QA Auto \S+/.test(l)))];
  test.skip(names.length <= n, `Test data: needs ${n + 1} "QA Auto" employee(s) in the QA organisation.`);
  return names[n];
}
async function openEdit(page, name, tab = null) {
  await openList(page, tab); await search(page, name);
  await pencil(cardOf(page, name)).click();
  await page.waitForURL(/editemployee/, { timeout: 120_000 }).catch(() => {});
  await expect(page.getByPlaceholder('Enter First Name')).toBeVisible({ timeout: 120_000 });
  await pause(page, 2500);
  return new AddEmployeePage(page);
}
async function openSeparation(page, name, tab = null) {
  const form = await openEdit(page, name, tab);
  await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText('Separation', { exact: true }).first().click(); await pause(page, 1500);
  return form;
}
async function submit(page, waitMs = 60_000) {
  const mark = await startToasts(page);
  await page.getByRole('button', { name: /^Submit$/ }).last().click();
  return toastTexts(page, mark, waitMs, /Success|moved|Error|required/i);
}
/** Terminate Employee: Reason / Termination Date / Notes (any may be left blank) and Submit. */
async function fillTerminate(page, form, { reason = /Resigned.{1,3}Self/, date = addDays(new Date(), 10), notes = 'QA Auto Leaving Note' } = {}) {
  await page.getByText('Terminate Employee', { exact: true }).first().click();
  if (reason) { await (await form.dropdown('Reason')).click(); await page.locator('[cmdk-item], [role=option]').filter({ hasText: reason }).first().click(); }
  if (date) { await pickDate(page, await form.controlUnder('Termination Date', 'button, input'), date); await page.keyboard.press('Escape'); }
  if (notes) await (await form.controlUnder('Notes', 'textarea, input')).fill(notes);
}
async function setStatus(page, name, option, notes, tab = null) {
  await openSeparation(page, name, tab);
  await page.getByText(option, { exact: true }).first().click();
  const n = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) textarea').first(); if (await n.isVisible().catch(() => false)) await n.fill(notes);
  return submit(page);
}
const options = async (page) => (await mainText(page)).match(/Terminate Employee|Disable Employee|Activate Employee|\bEnable\b|\bDisable\b|\bTerminate\b/g) || [];
const ddmmyyyy = (d) => `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`;

test.describe('E2E › Employee Profile › Separation and Notes', () => {
  test.slow();

  test('E2E-EMP-115 Separation tab for an enabled employee (no submit) @e2e @employee @prod-safe', async ({ page }) => {
    expected('Radios Terminate Employee, Disable Employee; Terminate shows Reason*, Termination Date*, Notes*, Submit; Reason Contract Not Renewed · Deceased · Dismissed · Resigned – Company Requested · Resigned – Self · Retired · Laid Off (US13 hyphen "-"); picker allows past and pre-DOJ dates (current); Disable shows only Notes* and Submit');
    await signIn(page, 'qaAdmin');
    const name = await qaEmployee(page);
    // 1. Open Separation
    const form = await openSeparation(page, name);
    const radios = await options(page);
    // 2. Terminate Employee; Reason list; Termination Date
    await page.getByText('Terminate Employee', { exact: true }).first().click(); await page.waitForTimeout(800);
    const tText = await mainText(page);
    const reasons = (await form.options('Reason')).map((r) => r.replace(/\s*[-–]\s*/, ' – '));
    await (await form.controlUnder('Termination Date', 'button, input')).click();
    const cal = page.locator('[role="dialog"]').last();
    const y = addDays(new Date(), -1);
    const past = cal.locator(`button[aria-label*="${dayLabel(y)}"]`).first();
    const pastOk = (await past.count()) > 0 && !(await past.isDisabled());
    await page.keyboard.press('Escape');
    // 3. Disable Employee
    await page.getByText('Disable Employee', { exact: true }).first().click(); await page.waitForTimeout(800);
    const dText = await mainText(page);
    actual(`Options ${radios.join(', ')}; Terminate shows Reason ${/Reason/.test(tText)}, Termination Date ${/Termination Date/.test(tText)}, Notes ${/Notes/.test(tText)}; reasons ${reasons.join(' · ')}; yesterday selectable ${pastOk}; Disable shows Reason ${/Reason/.test(dText)}, Termination Date ${/Termination Date/.test(dText)}, Notes ${/Notes/.test(dText)}. Not submitted.`);
    expect(radios).toEqual(expect.arrayContaining(['Terminate Employee', 'Disable Employee']));
    expect(tText).toMatch(/Reason\s*\*/); expect(tText).toMatch(/Termination Date\s*\*/); expect(tText).toMatch(/Notes\s*\*/); expect(tText).toMatch(/Submit/);
    expect(reasons).toEqual(REASONS);
    expect(pastOk).toBe(true);
    expect(dText).not.toMatch(/Termination Date/); expect(dText).toMatch(/Notes\s*\*/); expect(dText).toMatch(/Submit/);
  });

  test('E2E-EMP-116 Separation required fields @e2e @employee @negative @prod-safe', async ({ page }) => {
    expected('Refused each time, fields flagged (message OI-491); status unchanged');
    await signIn(page, 'qaAdmin');
    const name = await qaEmployee(page);
    const res = {};
    // Safety (read-only case, also on Production): a separation write that slips through validation is counted and blocked
    const sent = [];
    await page.route(/\/v4\/.*(employee|separation|terminat|status)/i, (route) => {
      if (['POST', 'PUT', 'PATCH'].includes(route.request().method())) { sent.push(route.request().url()); return route.abort(); }
      return route.continue();
    });
    // 1. Terminate: Submit with Reason / Date / Notes blank in turn
    for (const blank of ['reason', 'date', 'notes']) {
      const form = await openSeparation(page, name);
      await fillTerminate(page, form, { reason: blank === 'reason' ? null : /Resigned.{1,3}Self/, date: blank === 'date' ? null : addDays(new Date(), 10), notes: blank === 'notes' ? null : 'QA no submit' });
      const n = sent.length; const msg = await submit(page, 8000);
      res[`Terminate, ${blank} blank`] = { msg: msg || 'none', sent: sent.length - n, flagged: /required/i.test(await mainText(page)) };
    }
    // 2. Disable: Submit with Notes blank
    await openSeparation(page, name);
    await page.getByText('Disable Employee', { exact: true }).first().click();
    const n = sent.length; const msg = await submit(page, 8000);
    res['Disable, notes blank'] = { msg: msg || 'none', sent: sent.length - n, flagged: /required/i.test(await mainText(page)) };
    const still = await onTab(page, name);
    actual(Object.entries(res).map(([k, v]) => `${k}: "${v.msg}", requests ${v.sent}, flagged ${v.flagged}`).join('; ') + `; still on Active ${still} (OI-491).`);
    for (const v of Object.values(res)) { expect(v.sent).toBe(0); expect(v.msg).not.toMatch(/moved|Success/i); }
    expect(still).toBe(true);
  });

  test('E2E-EMP-117 Terminate with a future date (WF-32) @e2e @employee', async ({ page }) => {
    needsYes('E2E-EMP-117', 'terminates a QA Auto employee with a future date (notice period)');
    expected('"Success – Employee moved to On Notice Period"; status on_notice_period; tab shows saved values and third option Activate Employee; Notes saved as "qa auto leaving note" (lower case); Notice Period card with Separation Date; removed from Active; record any assigned-asset warning (DEP-386)');
    await signIn(page, 'qaAdmin');
    const name = needData('E2E_TERMINATE_NOTICE_EMPLOYEE', 'an enabled QA Auto employee to terminate with a future date ("QA Auto Notice")');
    const date = addDays(new Date(), 10);
    // 1. Terminate, Resigned – Self, +10 days, Notes  2. Submit
    const form = await openSeparation(page, name);
    await fillTerminate(page, form, { date, notes: 'QA Auto Leaving Note' });
    const msg = await submit(page);
    test.info().annotations.push({ type: 'Changed data', description: `${name} terminated, Termination Date ${date.toDateString()}` });
    const asset = /asset/i.test(msg) ? msg : 'none';
    // 3. Reopen Separation
    await openSeparation(page, name, 'Notice Period');
    const sep = await mainText(page);
    const notes = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) textarea').first().inputValue().catch(() => '');
    // 4. Check lists
    const active = await onTab(page, name);
    await openList(page, 'Notice Period'); await search(page, name);
    const card = (await cardOf(page, name).innerText().catch(() => '')).replace(/\s+/g, ' ');
    actual(`Submit "${msg}"; Separation now: options ${(await options(page)).join(', ') || 'see text'}, Activate Employee ${/Activate Employee/.test(sep)}, Notes "${notes}"; on Active ${active}; Notice Period card ${card || 'NOT found'}; asset warning: ${asset} (DEP-386, record).`);
    expect(msg).toMatch(/Success[\s\S]*Employee moved to On Notice Period/i);
    expect(sep).toMatch(/Activate Employee/);
    expect(notes).toBe('qa auto leaving note');
    expect(active).toBe(false);
    expect(card).toMatch(new RegExp(`Separation Date\\s*:?\\s*${ddmmyyyy(date)}`));
  });

  test('E2E-EMP-118 Terminate with today\'s date; moves at end of day @e2e @employee', async ({ page }) => {
    needsYes('E2E-EMP-118', 'terminates a QA Auto employee with today\'s date + moves the QA branch time zone past midnight');
    expected('Toast as above; listed on Notice Period today; after the day ends: on Ex-Employees, off Notice Period; sign-in "Login Failed — Invalid User Credentials"');
    const name = needData('E2E_TERMINATE_TODAY_EMPLOYEE', 'an enabled QA Auto employee ("QA Auto Today") with test login E2E_TERMINATE_TODAY_EMPLOYEE_USER / _PASSWORD');
    const r = {};
    const { result } = await crossBranchMidnight(page, {
      branch: MASTERS.branch,
      signInAdmin: () => signIn(page, 'qaAdmin'),
      before: async () => {
        // 1. Terminate with today's date  2. Check Notice Period
        const form = await openSeparation(page, name);
        await fillTerminate(page, form, { date: new Date() });
        r.msg = await submit(page);
        r.notice = await onTab(page, name, 'Notice Period');
      },
      // 3. Past the branch's midnight  4. Lists
      check: async () => onEx(page, name),
    });
    r.offNotice = !(await onTab(page, name, 'Notice Period'));
    // 4. Sign-in
    r.login = await tryLogin(page, 'E2E_TERMINATE_TODAY_EMPLOYEE');
    actual(`Submit "${r.msg}"; on Notice Period today ${r.notice}; after midnight on Ex-Employees ${result}, off Notice Period ${r.offNotice}; sign-in "${r.login.msg}" (${r.login.seconds} s).`);
    expect(r.msg).toMatch(/Employee moved to On Notice Period/i);
    expect(r.notice).toBe(true);
    expect(result).toBeTruthy();
    expect(r.offNotice).toBe(true);
    expect(r.login.msg).toMatch(/Login Failed[\s\S]*Invalid User Credentials/i);
  });

  test('E2E-EMP-119 Back-dated Termination Date @e2e @employee @negative', async ({ page }) => {
    needsYes('E2E-EMP-119', 'terminates a QA Auto employee with yesterday\'s date');
    expected('Intended: past date refused (Date of Exit cannot be back-dated). Currently: accepted, toast still "Employee moved to On Notice Period", employee on Ex-Employees at once (E2-E-02, OI-464) — log as known');
    await signIn(page, 'qaAdmin');
    const name = needData('E2E_TERMINATE_PAST_EMPLOYEE', 'an enabled QA Auto employee ("QA Auto Past")');
    // 1. Terminate with yesterday's date  2. Submit
    const form = await openSeparation(page, name);
    await fillTerminate(page, form, { date: addDays(new Date(), -1) });
    const msg = await submit(page);
    const ex = await onEx(page, name);
    actual(`Submit "${msg}"; on Ex-Employees at once ${ex}.`);
    if (/moved/i.test(msg) || ex) { test.info().annotations.push({ type: 'Changed data', description: `${name} terminated with yesterday's date` }); failureType('Known defect', 'E2-E-02 / OI-464 still present (back-dated termination accepted)'); }
    expect(msg).not.toMatch(/Employee moved to On Notice Period/i);
    expect(ex).toBe(false);
  });

  test('E2E-EMP-120 Activate Employee for a notice-period employee @e2e @employee', async ({ page }) => {
    needsYes('E2E-EMP-120', 'changes a notice-period QA Auto employee back to enabled');
    expected('Record effect and message (OI-492): expected back on Active with status enabled');
    await signIn(page, 'qaAdmin');
    const name = needData('E2E_ACTIVATE_NOTICE_EMPLOYEE', 'a QA Auto employee on notice period to activate');
    // 1. Separation › Activate Employee › Submit
    const msg = await setStatus(page, name, 'Activate Employee', 'QA activate', 'Notice Period');
    const active = await onTab(page, name);
    const notice = await onTab(page, name, 'Notice Period');
    actual(`Submit "${msg || 'none'}" (OI-492); on Active ${active}; on Notice Period ${notice}.`);
    expect(active).toBe(true);
    expect(notice).toBe(false);
  });

  test('E2E-EMP-121 Disable an employee and its effects (WF-33) @e2e @employee', async ({ page, browser }) => {
    needsYes('E2E-EMP-121', 'disables a QA Auto employee and creates a new QA Auto employee (welcome e-mail, temp-mail inbox)');
    expected('"Employee moved to Disabled"; Disabled tab; options now Terminate, Enable, Disable; sign-in refused with an error, no hang (text OI-465); cannot check in; not offered for leave or shifts; pending leave stays pending and can be approved / rejected; adding employees still works');
    await signIn(page, 'qaAdmin');
    const name = needData('E2E_TOGGLE_EMPLOYEE', 'an enabled QA Auto employee ("QA Auto Toggle") with test login E2E_TOGGLE_EMPLOYEE_USER / _PASSWORD');
    const r = {};
    // 1. Disable Employee, Notes "QA disable", Submit
    r.msg = await setStatus(page, name, 'Disable Employee', 'QA disable');
    test.info().annotations.push({ type: 'Changed data', description: `${name} disabled (E2E-EMP-122 enables it again)` });
    r.disabledTab = await onTab(page, name, 'Disabled');
    // 2. Reopen Separation
    await openSeparation(page, name, 'Disabled'); r.options = await options(page);
    // 4. Admin: check-in / leave / shift lists
    await openMenu(page, 'Leave', 'Apply Leave', '/app/leave/applyleave');
    await page.getByRole('combobox').filter({ hasText: /Employee|Select/i }).first().click().catch(() => {}); await pause(page, 1200);
    r.leaveList = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).some((t) => t.includes(name)); await page.keyboard.press('Escape');
    // 5. Pending leave (US3) — checked in the Leave part; recorded
    // 6. Add a new QA Auto employee
    const ctx = await browser.newContext();
    try {
      const mail = (await createInbox(ctx)).address; const last = `Auto AfterDisable ${stamp()}`;
      const form = new AddEmployeePage(page); await form.open();
      MASTERS.jobType = await form.chooseMaster('Job Type', MASTERS.jobType); await form.acceptAutoGeneratedId();
      await form.choose('Title', 'Ms.'); await form.firstName.fill('QA'); await form.lastName.fill(last); await form.workEmail.fill(mail);
      MASTERS.branch = await form.chooseMaster('Branch', MASTERS.branch); MASTERS.designation = await form.chooseMaster('Designation', MASTERS.designation); MASTERS.department = await form.chooseMaster('Department', MASTERS.department);
      await form.pickDate('Date of Join', { day: new Date().getDate() }); await form.pickDate('Confirmation Date', { monthsAhead: 3, day: 15 });
      await form.tickSupervisorNotApplicable(); await form.chooseFirst('Working hour').catch(() => {}); await form.choose('Work Permit', 'Not Required');
      const mark = await startToasts(page); await form.save(); r.add = await toastTexts(page, mark, 120_000, /Added Successfully|exists|error/i);
      test.info().annotations.push({ type: 'Created data', description: `QA ${last}` });
      r.addName = `QA ${last}`;
    } finally { await ctx.close(); }
    // 3. Sign in as the employee (and check-in)
    r.login = await tryLogin(page, 'E2E_TOGGLE_EMPLOYEE');
    if (/signed in/.test(r.login.msg)) { const ci = new CheckInPage(page); await ci.open().catch(() => {}); r.checkIn = await ci.state().catch(() => 'not read'); }
    actual(`Disable "${r.msg}"; Disabled tab ${r.disabledTab}; options ${r.options.join(', ')}; Apply Leave list offers ${r.leaveList}; new employee "${r.add}"; sign-in "${r.login.msg}" (${r.login.seconds} s, OI-465)${r.checkIn ? `; check-in state ${r.checkIn}` : ''}.`);
    expect(r.msg).toMatch(/Employee moved to Disabled/i);
    expect(r.disabledTab).toBe(true);
    expect(r.options).toEqual(expect.arrayContaining(['Terminate', 'Enable', 'Disable']));
    expect(r.leaveList).toBe(false);
    await expectEmployeeAdded(page, { message: r.add, name: r.addName });
    expect(r.login.msg).not.toBe('signed in');
    expect(r.login.msg).not.toBe('');
    expect(r.login.seconds).toBeLessThan(60);
  });

  test('E2E-EMP-122 Enable a disabled employee @e2e @employee', async ({ page }) => {
    needsYes('E2E-EMP-122', 'enables a disabled QA Auto employee');
    expected('Back on Active (enabled); leave balance and roles exactly as before; sign-in and check-in work; message recorded (OI-492)');
    await signIn(page, 'qaAdmin');
    const name = needData('E2E_TOGGLE_EMPLOYEE', 'the disabled QA Auto employee ("QA Auto Toggle", after E2E-EMP-121)');
    const rolesBefore = envVal('E2E_TOGGLE_EMPLOYEE_ROLES');           // noted before disable, e.g. "Employee"
    const leaveBal = async () => { await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance'); await page.getByPlaceholder(/Search/i).first().fill(name).catch(() => {}); await page.keyboard.press('Enter'); await pause(page, 3000); return (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').filter({ hasText: name }).first().innerText().catch(() => '')).replace(/\s+/g, ' '); };
    const balBefore = await leaveBal();
    // 1. Open from Disabled  2. Separation › Enable › Submit
    const msg = await setStatus(page, name, 'Enable', 'QA enable', 'Disabled');
    // 3. Lists, Leave Balance, Roles
    const active = await onTab(page, name);
    const balAfter = await leaveBal();
    const form = await openEdit(page, name);
    const roles = (await (await form.controlUnder('Roles', 'div, button, [role="combobox"]')).innerText().catch(() => '')).trim();
    // 4. Employee signs in and checks in
    const login = await tryLogin(page, 'E2E_TOGGLE_EMPLOYEE');
    let checkIn = 'not tried';
    if (/signed in/.test(login.msg)) { const ci = new CheckInPage(page); await ci.open(); checkIn = await ci.state().catch(() => 'not read'); }
    actual(`Enable "${msg || 'none'}" (OI-492); on Active ${active}; Leave Balance before "${balBefore}" / after "${balAfter}"; Roles "${roles}"${rolesBefore ? ` (before: ${rolesBefore})` : ''}; sign-in "${login.msg}"; check-in page state ${checkIn}.`);
    expect(active).toBe(true);
    expect(balAfter).toBe(balBefore);
    if (rolesBefore) expect(roles.replace(/\s+/g, ' ')).toContain(rolesBefore);
    expect(login.msg).toBe('signed in');
  });

  test('E2E-EMP-123 Terminate a disabled employee @e2e @employee', async ({ page }) => {
    needsYes('E2E-EMP-123', 'terminates a disabled QA Auto employee with a future date');
    expected('Moves from Disabled to Notice Period with Separation Date');
    await signIn(page, 'qaAdmin');
    const name = needData('E2E_DISABLED2_EMPLOYEE', 'a disabled QA Auto employee ("QA Auto Disabled2")');
    const date = addDays(new Date(), 10);
    // 1. Separation › Terminate with a future date › Submit
    const form = await openSeparation(page, name, 'Disabled');
    await page.getByText(/^Terminate( Employee)?$/).first().click();
    await (await form.dropdown('Reason')).click(); await page.locator('[cmdk-item], [role=option]').filter({ hasText: /Resigned.{1,3}Self/ }).first().click();
    await pickDate(page, await form.controlUnder('Termination Date', 'button, input'), date); await page.keyboard.press('Escape');
    await (await form.controlUnder('Notes', 'textarea, input')).fill('QA Auto Leaving Note');
    const msg = await submit(page);
    const disabled = await onTab(page, name, 'Disabled');
    await openList(page, 'Notice Period'); await search(page, name);
    const card = (await cardOf(page, name).innerText().catch(() => '')).replace(/\s+/g, ' ');
    actual(`Submit "${msg}"; on Disabled ${disabled}; Notice Period card ${card || 'NOT found'}.`);
    expect(disabled).toBe(false);
    expect(card).toMatch(new RegExp(`Separation Date\\s*:?\\s*${ddmmyyyy(date)}`));
  });

  test('E2E-EMP-124 Owner can terminate / disable own record @e2e @employee', async ({ page }) => {
    needsYes('E2E-EMP-124', 'disables the Owner account of a throwaway QA Auto organisation (second Admin re-enables)');
    expected('Allowed for now ("Employee moved to Disabled"); second Admin re-enables');
    const owner = needData('E2E_OWNER_ORG_OWNER_NAME', 'name of the Owner (temp test account) of a throwaway QA Auto organisation');
    // 1. Owner opens own record › Separation  2. Disable (Notes) › Submit
    await signInAs(page, 'E2E_OWNER_ORG_OWNER', 'Owner of the throwaway QA Auto organisation');
    const msg = await setStatus(page, owner, 'Disable Employee', 'QA owner disable');
    // second Admin re-enables
    await signInAs(page, 'E2E_OWNER_ORG_ADMIN', 'second Admin of the throwaway QA Auto organisation');
    const back = await setStatus(page, owner, 'Enable', 'QA owner enable', 'Disabled').catch((e) => { logCleanup(`E2E-EMP-124: re-enable the Owner "${owner}" of the throwaway QA Auto organisation by hand.`); return `failed: ${e.message.split('\n')[0]}`; });
    actual(`Owner disables own record: "${msg}"; second Admin re-enables: "${back}".`);
    expect(msg).toMatch(/Employee moved to Disabled/i);
  });

  test('E2E-EMP-125 Terminate permission @e2e @employee', async ({ page }) => {
    needsYes('E2E-EMP-125', 'role permission change: a QA Auto user whose role lacks Terminate Employee (restore the role afterwards)');
    expected('Separation submit not available / refused; restore role afterwards');
    // 1. Sign in as that user  2. Open an employee › Separation
    await signInAs(page, 'E2E_NO_TERMINATE_ROLE', 'QA Auto user whose role has no "Terminate Employee" permission');
    const name = await qaEmployee(page).catch(() => null);
    let state = 'no Employee list for this role';
    if (name) {
      const form = await openSeparation(page, name).catch(() => null);
      const tab = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText('Separation', { exact: true }).count();
      const terminate = await page.getByText('Terminate Employee', { exact: true }).count();
      let msg = '';
      if (form && terminate) { await fillTerminate(page, form, { notes: 'QA permission check' }); const sent = []; page.on('request', (r) => { if (['POST', 'PUT'].includes(r.method())) sent.push(r.url()); }); const sub = page.getByRole('button', { name: /^Submit$/ }).last(); msg = (await sub.isEnabled().catch(() => false)) ? 'Submit enabled — NOT clicked' : 'Submit disabled'; }
      state = `Separation tab ${tab ? 'shown' : 'hidden'}, Terminate option ${terminate ? 'shown' : 'hidden'}${msg ? `, ${msg}` : ''}`;
    }
    logCleanup('E2E-EMP-125: restore the "Terminate Employee" permission of the QA Auto test role (Roles and Permissions) if it was removed for this case.');
    actual(`${state}.`);
    expect(state).not.toMatch(/Submit enabled/);
  });

  test('E2E-EMP-126 Notes panel empty state and form @e2e @employee @prod-safe', async ({ page }) => {
    expected('"No notes found"; form Add Note* + Attachments (drag & drop) with "Accepted formats: PNG, JPEG, SVG (Max 5MB)" and "Recommended Size: 1200x300px", Cancel, Save; Cancel closes, nothing added');
    await signIn(page, 'qaAdmin');
    const name = envVal('E2E_NEW_EMPLOYEE') || await qaEmployee(page);
    await openEdit(page, name);
    // 1. Click Notes
    await page.getByRole('button', { name: /^Notes$/ }).first().click().catch(() => page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText('Notes', { exact: true }).first().click());
    await pause(page, 2000);
    const panel = page.locator('[role=dialog]').last().or(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))')).first();
    const empty = /No notes found/i.test(await panel.innerText());
    // 2. + Add Note  3. Read form
    await panel.getByRole('button', { name: /Add Note/i }).first().click();
    const text = await panel.innerText();
    // 4. Cancel
    await panel.getByRole('button', { name: /^Cancel$/ }).last().click(); await pause(page, 1000);
    const after = await panel.innerText();
    actual(`Empty state ${empty}; form: ${text.replace(/\n+/g, ' | ').slice(0, 400)}; after Cancel "No notes found" ${/No notes found/i.test(after)}.`);
    if (envVal('E2E_NEW_EMPLOYEE')) expect(empty).toBe(true);
    expect(text).toMatch(/Add Note\s*\*/);
    expect(text).toMatch(/Attachments/);
    expect(text).toMatch(/Accepted formats: PNG, JPEG, SVG \(Max 5MB\)/i);
    expect(text).toMatch(/Recommended Size: 1200x300px/i);
    expect(text).toMatch(/Save/);
    if (empty) expect(after).toMatch(/No notes found/i);
  });

  test('E2E-EMP-127 Save a note with attachment; blank note refused @e2e @employee', async ({ page }) => {
    expected('Blank refused (message OI-487); note listed with attachment; persists');
    await signIn(page, 'qaAdmin');
    const name = envVal('E2E_EDIT_EMPLOYEE') || await qaEmployee(page);
    const note = `QA Auto note ${stamp()}`;
    const openNotes = async () => { await page.getByRole('button', { name: /^Notes$/ }).first().click().catch(() => page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText('Notes', { exact: true }).first().click()); await pause(page, 2000); return page.locator('[role=dialog]').last().or(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))')).first(); };
    await openEdit(page, name);
    let panel = await openNotes();
    // 1. Save blank
    await panel.getByRole('button', { name: /Add Note/i }).first().click();
    let mark = await startToasts(page);
    await panel.getByRole('button', { name: /^Save$/ }).last().click();
    const blank = await toastTexts(page, mark, 8000) || (/required/i.test(await panel.innerText()) ? 'required shown' : 'no message');
    // 2. Type, attach PNG, Save
    await panel.locator('textarea, input[type=text]').first().fill(note);
    await panel.locator('input[type=file]').first().setInputFiles(testFile('qa-auto-note.png', TINY_PNG)); await pause(page, 2000);
    mark = await startToasts(page);
    await panel.getByRole('button', { name: /^Save$/ }).last().click();
    const saved = await toastTexts(page, mark, 30_000);
    test.info().annotations.push({ type: 'Created data', description: `Note "${note}" on ${name}` });
    // 3. Reopen panel
    await openEdit(page, name); panel = await openNotes();
    const text = await panel.innerText();
    actual(`Blank: "${blank}" (OI-487); save "${saved || 'none'}"; after reopen note ${text.includes(note) ? 'listed' : 'NOT listed'}, attachment ${/qa-auto-note|\.png|attachment/i.test(text) ? 'shown' : 'not shown'}.`);
    expect(blank).not.toMatch(/Success/i);
    expect(text).toContain(note);
  });
});
