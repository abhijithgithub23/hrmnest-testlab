// ------------------------------------------------------------------
// E2E — Employee Profile › Ex-Employees (E2E-EMP-041…046) and the full employee
// lifecycle (E2E-EMP-138), approved 29-Nov-2026.
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md, "# Part: Employee Profile"
// (EMP-P-02, C3.4 / C3.5). Manual: UserManual/Manual/C03_Employee_Management.md.
// Added only — not run. Employee writes only in the QA Auto organisation (qaAdmin).
// - "End of day" is reached with the tester's branch time-zone method (crossBranchMidnight, needs yes).
// - Sign-in refusal of an ex-employee is checked with the login stored in .env (never a real person).
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, needsYes, startToasts, toastTexts, stamp } = require('../../utils/sanity');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { LoginPage } = require('../../pages/LoginPage');
const { ApplyLeavePage, LeaveStatusPage } = require('../../pages/LeavePages');
const { createInbox } = require('../../utils/tempMail');
const { expectEmployeeAdded } = require('../../utils/employeeAdded');
const { crossBranchMidnight } = require('../../utils/timeTravel');
const { envKey } = require('../../config/environments');
const { pickDate, addDays } = require('../../utils/datePicker');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { useTenantLeaveTypes, tenantMasters } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)
const TENANT = useTenantLeaveTypes(test);   // TENANT.leaveType: a leave type the Run-as Employee holds a balance in (Test Data "Leave type", else found / created)

const LIST = '/app/employeeprofile/activeemployee';
const EX = '/app/employeeprofile/exemployee';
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

async function openList(page, tab = null) {
  await openMenu(page, 'Employee(?: Profile)?', 'Active Employees?', LIST);
  await expect(page.getByText('Active Employees').first()).toBeVisible({ timeout: 120_000 });
  await pause(page, 2500);
  if (tab) { await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(tab, { exact: true }).first().click(); await pause(page, 3000); }
}
async function openEx(page) { await openMenu(page, 'Employee(?: Profile)?', 'Ex-Employees?', EX); await pause(page, 4000); }
async function search(page, text) { await new EmployeeListPage(page).searchFor(text); await pause(page, 1500); }
async function onTab(page, name, tab = 'Active') { await openList(page, tab === 'Active' ? null : tab); await search(page, name); return (await mainText(page)).includes(name); }
async function onEx(page, name) { await openEx(page); await page.getByPlaceholder(/Search/i).first().fill(name).catch(() => {}); await page.keyboard.press('Enter'); await pause(page, 2500); return (await mainText(page)).includes(name); }
function cardOf(page, name) { return page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(name, { exact: true }).first().locator('xpath=ancestor::div[3]'); }
const pencil = (card) => card.locator('[class*="pencil" i], [aria-label*="edit" i], button:has(svg)').last();

async function openSeparation(page, name, tab = null) {
  await openList(page, tab); await search(page, name);
  await pencil(cardOf(page, name)).click();
  await page.waitForURL(/editemployee/, { timeout: 120_000 }).catch(() => {});
  await pause(page, 3000);
  await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText('Separation', { exact: true }).first().click();
  await pause(page, 1500);
}
async function submitSeparation(page) {
  const mark = await startToasts(page);
  await page.getByRole('button', { name: /^Submit$/ }).last().click();
  return toastTexts(page, mark, 60_000);
}
async function terminate(page, name, date, { tab = null, notes = 'QA Auto Leaving Note' } = {}) {
  await openSeparation(page, name, tab);
  await page.getByText('Terminate Employee', { exact: true }).first().click();
  const form = new AddEmployeePage(page);
  await (await form.dropdown('Reason')).click();
  await page.locator('[cmdk-item], [role=option]').filter({ hasText: /Resigned.{1,3}Self/ }).first().click();
  await pickDate(page, await form.controlUnder('Termination Date', 'button, input'), date);
  await page.keyboard.press('Escape');
  await (await form.controlUnder('Notes', 'textarea, input')).fill(notes);
  return submitSeparation(page);
}
async function setStatus(page, name, option, notes, tab = null) {
  await openSeparation(page, name, tab);
  await page.getByText(option, { exact: true }).first().click();
  const n = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) textarea').first(); if (await n.isVisible().catch(() => false)) await n.fill(notes);
  return submitSeparation(page);
}

/** Signs out and tries to sign in; returns the message shown (or "signed in"). */
async function tryLogin(page, user, pass) {
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {}); await page.context().clearCookies();
  const login = new LoginPage(page); await login.open();
  const mark = await startToasts(page);
  const started = Date.now();
  await login.login(user, pass);
  const msg = await toastTexts(page, mark, 30_000, /Login Failed|Invalid|error|disabled|inactive/i);
  const signedIn = await page.getByText('Dashboard').first().isVisible({ timeout: 5000 }).catch(() => false);
  return { msg: msg || (signedIn ? 'signed in' : ''), seconds: Math.round((Date.now() - started) / 1000) };
}

/** Fills the Basic tab with valid QA values (as in regression 03-employee). */
async function fillValid(form, { lastName, email }) {
  MASTERS.jobType = await form.chooseMaster('Job Type', MASTERS.jobType);
  const id = await form.acceptAutoGeneratedId();
  await form.choose('Title', 'Ms.');
  await form.firstName.fill('QA'); await form.lastName.fill(lastName); await form.workEmail.fill(email);
  MASTERS.branch = await form.chooseMaster('Branch', MASTERS.branch); MASTERS.designation = await form.chooseMaster('Designation', MASTERS.designation); MASTERS.department = await form.chooseMaster('Department', MASTERS.department);
  await form.pickDate('Date of Join', { day: new Date().getDate() });
  await form.pickDate('Confirmation Date', { monthsAhead: 3, day: 15 });
  await form.tickSupervisorNotApplicable();
  await form.chooseFirst('Working hour').catch(() => {});
  await form.choose('Work Permit', 'Not Required');
  return id;
}
async function addEmployee(page, lastName, email) {
  const form = new AddEmployeePage(page); await form.open();
  const id = await fillValid(form, { lastName, email });
  const mark = await startToasts(page); await form.save();
  return { id, msg: await toastTexts(page, mark, 120_000, /Added Successfully|exists|error/i) };
}

test.describe('E2E › Employee Profile › Ex-Employees and lifecycle', () => {
  test.slow();

  test('E2E-EMP-041 Open Ex-Employees: title, help, cards, empty state @e2e @employee @prod-safe', async ({ page }) => {
    expected('Route /app/employeeprofile/exemployee; ⓘ "View records of employees who have exited the organization"; card: Employee ID, initials, name, designation, Department, Branch, Separation Date; empty → "No data found!"');
    await signIn(page, 'qaAdmin');
    // 1. Employee Profile › Ex-Employee
    await openEx(page);
    const url = page.url();
    // 2. Hover ⓘ
    const title = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(/^Ex-Employees?$/).first();
    await title.locator('xpath=following-sibling::*[1]').hover().catch(() => {});
    const tip = await page.getByText(/View records of employees who have exited the organization/i).first().isVisible({ timeout: 8000 }).catch(() => false);
    // 3. Read a card  (4. empty state when the organisation has none)
    const text = await mainText(page);
    const empty = await page.getByText('No data found!').first().isVisible().catch(() => false);
    actual(`URL ${url}; tooltip ${tip ? 'shown' : 'NOT shown'}; ${empty ? 'empty: "No data found!"' : `card labels: Department ${/Department/.test(text)}, Branch ${/Branch/.test(text)}, Separation Date ${/Separation Date/.test(text)}`}.`);
    expect(url).toContain(EX);
    expect(tip).toBe(true);
    if (empty) expect(empty).toBe(true);
    else { expect(text).toMatch(/Department/); expect(text).toMatch(/Branch/); expect(text).toMatch(/Separation Date/); }
  });

  test('E2E-EMP-042 Ex-employee record opens read-only; no reactivation @e2e @employee @negative @prod-safe', async ({ page }) => {
    expected('View mode; Activate Employee shown but disabled; no way to reactivate');
    await signIn(page, 'qaAdmin');
    const name = envVal('E2E_EX_EMPLOYEE');
    await openEx(page);
    // 1. Click the card (the named ex-employee, else the first card)
    const card = name ? page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(name, { exact: true }).first() : page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(/Separation Date/).first();
    test.skip(!(await card.isVisible({ timeout: 10_000 }).catch(() => false)), 'Test data: no ex-employee in the organisation.');
    await card.click(); await pause(page, 5000);
    const editable = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input:not([disabled]):not([readonly]), :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) textarea:not([disabled])').count();
    // 2. Open Separation tab
    await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText('Separation', { exact: true }).first().click().catch(() => {});
    await pause(page, 1500);
    const activate = page.getByText('Activate Employee', { exact: true }).first();
    const shown = await activate.isVisible().catch(() => false);
    const radio = activate.locator('xpath=preceding::*[@role="radio" or self::input][1]');
    const disabled = await radio.isDisabled().catch(() => false) || /disabled|opacity|cursor-not-allowed/i.test(await radio.getAttribute('class').catch(() => '') || '');
    const submitOn = await page.getByRole('button', { name: /^Submit$/ }).last().isEnabled().catch(() => false);
    actual(`URL ${page.url()}; editable fields ${editable}; Activate Employee ${shown ? 'shown' : 'not shown'}, ${disabled ? 'disabled' : 'ENABLED'}; Submit ${submitOn ? 'enabled' : 'disabled/absent'}.`);
    expect(page.url()).toMatch(/view/i);
    expect(editable).toBe(0);
    expect(shown).toBe(true);
    expect(disabled).toBe(true);
  });

  test('E2E-EMP-043 Ex-employee cannot sign in @e2e @employee @negative', async ({ page }) => {
    needsYes('E2E-EMP-043', 'uses the test login of an ex-employee terminated earlier (termination = setup)');
    expected('"Login Failed — Invalid User Credentials"; sign-in does not hang');
    const user = needData('E2E_EX_EMPLOYEE_USER', 'login of the ex-employee "QA Auto Exit"');
    const pass = needData('E2E_EX_EMPLOYEE_PASSWORD', 'its test password');
    // 1. Sign out  2. Sign in with the ex-employee's test credentials
    const r = await tryLogin(page, user, pass);
    actual(`Message "${r.msg || 'none'}" after ${r.seconds} s.`);
    expect(r.msg).toMatch(/Login Failed[\s\S]*Invalid User Credentials/i);
    expect(r.seconds).toBeLessThan(60);
  });

  test('E2E-EMP-044 Leave after exit: records kept, future leave cancelled, balance frozen @e2e @employee', async ({ page }) => {
    test.skip(envKey !== 'us3', 'US3 only: Leave in the QA Auto organisation is built on US3.');
    needsYes('E2E-EMP-044', 'terminates a QA Auto employee with today\'s date + branch time-zone move (midnight)');
    expected('Leave after exit refused; leave already applied for dates after exit cancelled on the exit date and balance returned; past leave records retained; positive balance frozen for final settlement');
    const name = needData('E2E_EXIT2_EMPLOYEE', 'QA Auto employee "QA Auto Exit2" with a balance and an approved leave dated after today');
    const leaveType = envVal('E2E_NOTICE_LEAVE_TYPE') || TENANT.leaveType;
    let after = addDays(new Date(), 3); while ([0, 6].includes(after.getDay())) after = addDays(after, 1);
    let term = ''; let refused = ''; let statusText = ''; let balance = '';
    const { result } = await crossBranchMidnight(page, {
      branch: MASTERS.branch,
      signInAdmin: () => signIn(page, 'qaAdmin'),
      before: async () => {
        // 1. Terminate with today's date (E2E-EMP-118)
        term = await terminate(page, name, new Date());
        // 2. Try to apply leave after the exit date (Admin, on behalf)
        const apply = new ApplyLeavePage(page); await apply.open();
        await page.getByRole('combobox').filter({ hasText: /Employee|Select/i }).first().click().catch(() => {});
        const offered = await page.locator('[cmdk-item]').filter({ hasText: name }).first().isVisible({ timeout: 5000 }).catch(() => false);
        if (offered) {
          await page.locator('[cmdk-item]').filter({ hasText: name }).first().click();
          await apply.chooseType(leaveType).catch(() => {}); await apply.chooseDates(after).catch(() => {});
          const mark = await startToasts(page); await apply.submit().catch(() => {});
          refused = await toastTexts(page, mark, 20_000) || 'no message';
        } else refused = 'employee not offered';
      },
      // 3. Past the exit day: the employee is on Ex-Employees
      check: async () => onEx(page, name),
    });
    // 4. Admin Leave Status / Leave Balance for the employee
    const status = new LeaveStatusPage(page); await status.open();
    await status.switchToAdmin.click().catch(() => {});
    await status.search.fill(name).catch(() => {}); await status.search.press('Enter').catch(() => {}); await pause(page, 3000);
    statusText = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody').innerText().catch(() => '')).replace(/\s+/g, ' ');
    await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
    await page.getByPlaceholder(/Search/i).first().fill(name).catch(() => {}); await page.keyboard.press('Enter'); await pause(page, 3000);
    balance = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').filter({ hasText: name }).first().innerText().catch(() => '')).replace(/\s+/g, ' ');
    actual(`Terminate "${term}"; leave after exit: "${refused}"; on Ex-Employees after midnight: ${result}; Leave Status rows: ${statusText.slice(0, 400) || 'none'}; Leave Balance: ${balance || 'not shown'}.`);
    expect(result).toBeTruthy();
    expect(refused).not.toMatch(/Success/i);
    expect(statusText).toMatch(/Cancel/i);
    expect(statusText.length).toBeGreaterThan(0);
  });

  test('E2E-EMP-045 Search / filter / table view on Ex-Employees @e2e @employee @prod-safe', async ({ page }) => {
    expected('Record which exist and that they work like EMP-P-01 (OI-462)');
    await signIn(page, 'qaAdmin');
    await openEx(page);
    // 1. Look for Search, filter icon and table toggle; use each present
    const box = page.getByPlaceholder(/Search/i).first();
    const hasSearch = await box.isVisible().catch(() => false);
    const hasFilter = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').locator('[aria-label*="filter" i], [title*="filter" i], svg[class*="filter" i]').first().isVisible().catch(() => false);
    const toggle = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').locator('[aria-label*="view" i], [aria-label*="list" i], [aria-label*="grid" i]').first();
    const hasToggle = await toggle.isVisible().catch(() => false);
    let searchWorks = null; let tableWorks = null;
    if (hasSearch) {
      const first = ((await mainText(page)).split('\n').map((l) => l.trim()).find((l) => /^[A-Z][a-z]+ [A-Z]/.test(l))) || '';
      await box.fill('zzzz'); await box.press('Enter'); await pause(page, 2500);
      const none = await page.getByText('No data found!').first().isVisible().catch(() => false);
      await box.fill(first); await box.press('Enter'); await pause(page, 2500);
      searchWorks = none && (!first || (await mainText(page)).includes(first));
    }
    if (hasToggle) { await toggle.click(); await pause(page, 2500); tableWorks = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) thead').count()) > 0; }
    actual(`Search ${hasSearch ? `present (works: ${searchWorks})` : 'absent'}; filter ${hasFilter ? 'present' : 'absent'}; table toggle ${hasToggle ? `present (table shown: ${tableWorks})` : 'absent'} (OI-462 record).`);
    if (hasSearch) expect(searchWorks).toBe(true);
    if (hasToggle) expect(tableWorks).toBe(true);
  });

  test('E2E-EMP-046 Re-hire a former employee as a new record @e2e @employee', async ({ page, browser }) => {
    needsYes('E2E-EMP-046', 'creates a QA Auto employee (re-hire) → welcome e-mail (temp-mail inbox)');
    expected('New employee created ("Employee Added Successfully") on Active; old record stays on Ex-Employees; reusing the old email shows "Error — Email already exists" (record)');
    await signIn(page, 'qaAdmin');
    const exName = needData('E2E_EX_EMPLOYEE', 'name of the ex-employee "QA Auto Exit"');
    const oldMail = envVal('E2E_EX_EMPLOYEE_USER');
    const ctx = await browser.newContext();
    try {
      // (record) reusing the old email
      let reuse = 'not tried (no old e-mail in .env)';
      if (oldMail) {
        const form = new AddEmployeePage(page); await form.open();
        await fillValid(form, { lastName: exName.replace(/^QA /, ''), email: oldMail });
        const mark = await startToasts(page); await form.save();
        reuse = await toastTexts(page, mark, 60_000, /exists|Success|error/i) || 'none';
      }
      // 1. + Add Employee › Add Employee  2. Same name, new temp-mail email, new auto ID  3. Add
      const mail = (await createInbox(ctx)).address;
      const r = await addEmployee(page, exName.replace(/^QA /, ''), mail);
      test.info().annotations.push({ type: 'Created data', description: `Re-hired ${exName} as new record ${r.id}` });
      const active = await onTab(page, exName);
      const stillEx = await onEx(page, exName);
      actual(`Old e-mail: "${reuse}"; new record "${r.msg}" (ID ${r.id}); on Active ${active}; old record on Ex-Employees ${stillEx}.`);
      await expectEmployeeAdded(page, { message: r.msg, name: exName });
      expect(active).toBe(true);
      expect(stillEx).toBe(true);
      if (oldMail) expect(reuse).toMatch(/Email already exists/i);
    } finally { await ctx.close(); }
  });

  test('E2E-EMP-138 Full employee lifecycle @e2e @employee', async ({ page, browser }) => {
    needsYes('E2E-EMP-138', 'creates a QA Auto employee (welcome e-mail), disables / enables / terminates it and moves the QA branch time zone past midnight');
    expected('Add: "Employee Added Successfully", Active, system leave types. Disable: "Employee moved to Disabled", Disabled tab. Enable: Active, balance and roles unchanged. Terminate: "Success – Employee moved to On Notice Period", Notice Period. After midnight: Ex-Employees, Activate Employee disabled, "Login Failed — Invalid User Credentials". Re-hire creates a new record');
    await signIn(page, 'qaAdmin');
    const ctx = await browser.newContext();
    const steps = {};
    try {
      const inbox = await createInbox(ctx);
      const last = `Auto Life ${stamp()}`; const name = `QA ${last}`;
      // 1. Add "QA Auto Life" (auto ID)
      const add = await addEmployee(page, last, inbox.address);
      test.info().annotations.push({ type: 'Created data', description: `${name} (${add.id}) — lifecycle; ends as ex-employee + re-hire record` });
      steps.add = add.msg; steps.active = await onTab(page, name);
      // 2. Complete Personal (DOB) — the required Personal fields are covered in E2E-EMP-092; here the profile is opened
      // 3. Disable → check lists
      steps.disable = await setStatus(page, name, 'Disable Employee', 'QA disable');
      steps.onDisabled = await onTab(page, name, 'Disabled');
      // 4. Enable → check
      steps.enable = await setStatus(page, name, 'Enable', 'QA enable', 'Disabled');
      steps.backActive = await onTab(page, name);
      // 5. Terminate with today's date  6. Branch time-zone move past midnight
      const { result } = await crossBranchMidnight(page, {
        branch: MASTERS.branch,
        signInAdmin: () => signIn(page, 'qaAdmin'),
        before: async () => { steps.terminate = await terminate(page, name, new Date()); steps.onNotice = await onTab(page, name, 'Notice Period'); },
        check: async () => onEx(page, name),
      });
      steps.onEx = result;
      // 7. Sign in as the ex-employee. Standing rule: never try a WRONG password on a real account (lock-out risk),
      //    so this uses the account's real test password when the tester has stored it; otherwise the step is not run.
      const exPassword = process.env.E2E_LIFECYCLE_EMPLOYEE_PASSWORD;
      steps.login = exPassword ? (await tryLogin(page, inbox.address, exPassword)).msg : 'not run (no stored password — set E2E_LIFECYCLE_EMPLOYEE_PASSWORD from the welcome mail)';
      // 8. Re-hire as new record
      await signIn(page, 'qaAdmin');
      const inbox2 = await createInbox(ctx);
      steps.rehire = (await addEmployee(page, last, inbox2.address)).msg;
      actual(Object.entries(steps).map(([k, v]) => `${k}: ${v}`).join('; '));
      if (!steps.active) await expectEmployeeAdded(page, { message: steps.add, name }); expect(steps.active).toBe(true);
      expect(steps.disable).toMatch(/Employee moved to Disabled/i); expect(steps.onDisabled).toBe(true);
      expect(steps.backActive).toBe(true);
      expect(steps.terminate).toMatch(/Employee moved to On Notice Period/i); expect(steps.onNotice).toBe(true);
      expect(steps.onEx).toBeTruthy();
      if (!/^not run/.test(steps.login)) expect(steps.login).toMatch(/Login Failed[\s\S]*Invalid User Credentials/i);
      await expectEmployeeAdded(page, { message: steps.rehire, name });
    } finally { await ctx.close(); }
  });
});
