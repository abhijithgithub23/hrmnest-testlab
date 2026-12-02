// ------------------------------------------------------------------
// E2E — Employee Profile › View Employee Profile, Complete Profile and the user menu's
// View Profile / Preferences (E2E-EMP-128…137), approved 29-Nov-2026.
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md, "# Part: Employee Profile"
// (EMP-P-05, EMP-P-06, EMP-P-07, EMP-P-07-T1). Manual: UserManual/Manual/C03_Employee_Management.md.
// Added only — not run. QA Auto organisation only; other logins (QA Auto employee, "QA Auto Mgr",
// a brand-new organisation) come from .env E2E_* keys and skip when missing.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, needsYes, startToasts, toastTexts, stamp } = require('../../utils/sanity');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { envKey } = require('../../config/environments');
const { pickDate, addDays } = require('../../utils/datePicker');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const LIST = '/app/employeeprofile/activeemployee';
const TABS = ['Basic', 'Personal', 'Professional', 'Shift Preferences', 'Employee Documents', 'Dependents', 'Emergency Contacts', 'Separation'];
const envVal = (k) => (process.env[k] || '').trim();
const ORG_MAX = +(envVal('E2E_ORG_MAX_CONTRACT_HOURS') || 72);

// ---------------- helpers (kept in this file: shared files are not edited) ----------------

function needData(key, what) { const v = envVal(key); test.skip(!v, `Test data: ${what} (.env ${key}).`); return v; }
const mainText = async (page) => (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).replace(/[ \t]+\n/g, '\n');
const sidebar = async (page) => (await page.locator('nav, aside').first().innerText().catch(() => '')).replace(/\s+\n/g, '\n');
async function signInAs(page, key, what, { waitDashboard = true } = {}) {
  const user = envVal(`${key}_USER`); const pass = envVal(`${key}_PASSWORD`);
  test.skip(!user || !pass, `Test data: ${what} login (.env ${key}_USER / ${key}_PASSWORD).`);
  if (page.url().startsWith('http')) { await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {}); await page.context().clearCookies(); }
  const login = new LoginPage(page); await login.open(); await login.login(user, pass);
  if (waitDashboard) await new DashboardPage(page).waitUntilLoaded(); else await pause(page, 8000);
}
async function openList(page) {
  await openMenu(page, 'Employee(?: Profile)?', 'Active Employees?', LIST);
  await expect(page.getByText('Active Employees').first()).toBeVisible({ timeout: 120_000 });
  await pause(page, 2500);
}
async function search(page, text) { await new EmployeeListPage(page).searchFor(text); await pause(page, 1500); }
async function qaEmployee(page, n = 0) {
  await openList(page); await search(page, 'QA Auto');
  const names = [...new Set((await mainText(page)).split('\n').map((l) => l.trim()).filter((l) => /^QA Auto \S+/.test(l)))];
  test.skip(names.length <= n, `Test data: needs ${n + 1} "QA Auto" employee(s) in the QA organisation.`);
  return names[n];
}
async function openView(page, name) {
  await openList(page); await search(page, name);
  await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(name, { exact: true }).first().click();
  await page.waitForURL(/viewemployee/, { timeout: 120_000 }).catch(() => {});
  await pause(page, 5000);
}
async function openTab(page, t) { await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(t, { exact: true }).first().click().catch(() => {}); await pause(page, 1500); }
const editableCount = (page) => page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input:not([disabled]):not([readonly]):not([type=hidden]), :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) textarea:not([disabled]):not([readonly]), :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) [role="combobox"]:not([disabled]):not([aria-disabled="true"])').count();
async function openCompleteProfile(page) { await openMenu(page, null, 'Complete Profile', null); await pause(page, 5000); }
/** Avatar (top right) → View Profile. */
async function openOwnProfile(page) {
  await page.locator('header').getByRole('button').last().click().catch(() => page.locator('header img, header [class*="avatar" i]').last().click());
  await page.waitForTimeout(800);
  const menu = (await page.locator('[role=menu]').last().innerText().catch(() => '')) || (await page.locator('body').innerText());
  await page.getByText('View Profile', { exact: true }).first().click(); await pause(page, 4000);
  return menu;
}
async function press(page, name, waitMs = 60_000) {
  const mark = await startToasts(page);
  await page.getByRole('button', { name }).last().click();
  return toastTexts(page, mark, waitMs, /Success|Successfully|Error|required|must/i);
}

test.describe('E2E › Employee Profile › View, Complete Profile, View Profile', () => {
  test.slow();

  test('E2E-EMP-128 View page read-only across all tabs @e2e @employee @prod-safe', async ({ page }) => {
    expected('Title View Employee Profile; route …/viewemployee/{id}; tabs as Edit; every field disabled; values equal the record; Notes / QR presence recorded (OI-487)');
    await signIn(page, 'qaAdmin');
    const name = await qaEmployee(page);
    // 1. Click the card
    await openView(page, name);
    const text = await mainText(page);
    // 2. Each tab; try typing / selecting
    const editable = {};
    for (const t of TABS) { await openTab(page, t); editable[t] = await editableCount(page); }
    // 3. Notes / QR
    const notes = await page.getByRole('button', { name: /^Notes$/ }).count(); const qr = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) [class*="qr" i], :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) [aria-label*="qr" i]').count();
    actual(`URL ${page.url()}; title ${/View Employee Profile/.test(text) ? 'shown' : 'missing'}; tabs ${TABS.filter((t) => text.includes(t)).length}/8; editable controls per tab ${Object.entries(editable).map(([k, v]) => `${k} ${v}`).join(', ')}; Notes ${notes ? 'present' : 'absent'}, QR ${qr ? 'present' : 'absent'} (OI-487).`);
    expect(page.url()).toMatch(/\/viewemployee\/[^/]+/);
    expect(text).toMatch(/View Employee Profile/);
    expect(text).toContain(name.split(' ')[0]);
    for (const t of TABS) expect(text).toContain(t);
    for (const v of Object.values(editable)) expect(v).toBe(0);
  });

  test('E2E-EMP-129 View page refresh / direct URL @e2e @employee @negative @prod-safe', async ({ page, context }) => {
    expected('Intended: form shown. Observed: only breadcrumb and title (OI-476) — record');
    await signIn(page, 'qaAdmin');
    const name = await qaEmployee(page);
    await openView(page, name);
    const url = page.url();
    // 1. Refresh
    await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(12_000);
    const refreshed = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input').count()) > 3;
    // 2. Open the URL directly
    const tab = await context.newPage(); await tab.goto(url, { waitUntil: 'domcontentloaded' }); await tab.waitForTimeout(12_000);
    const direct = (await tab.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input').count()) > 3; await tab.close();
    actual(`${url}: after refresh form ${refreshed ? 'shown' : 'NOT shown'}; direct URL form ${direct ? 'shown' : 'NOT shown'} (OI-476).`);
    if (!refreshed || !direct) failureType('Known defect', 'OI-476 still present (view page shows only breadcrumb and title)');
    expect(refreshed).toBe(true);
    expect(direct).toBe(true);
  });

  test('E2E-EMP-130 Complete Profile for a user with a record @e2e @employee @prod-safe', async ({ page }) => {
    expected('Route /app/completeprofile/editemployee/{own id}; breadcrumb Complete Profile › Edit Employee; 8 tabs; Basic read-only except Employee ID Format box (save effect OI-477); no Notes panel');
    await signIn(page, 'qaAdmin');
    // 1. Click Complete Profile  2. Route / breadcrumb / tabs
    await openCompleteProfile(page);
    const text = await mainText(page);
    // 3. Try editing Basic fields
    const form = new AddEmployeePage(page);
    const firstRO = await form.firstName.evaluate((e) => e.readOnly || e.disabled).catch(() => null);
    const formatEditable = await (await form.controlUnder('Format', 'input')).evaluate((e) => !e.readOnly && !e.disabled).catch(() => null);
    const editable = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input:not([disabled]):not([readonly]):not([type=hidden])').count();
    // 4. Look for Notes
    const notes = await page.getByRole('button', { name: /^Notes$/ }).count() + await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText('Notes', { exact: true }).count();
    actual(`URL ${page.url()}; breadcrumb ${/Complete Profile\s*[›>\/]\s*Edit Employee/i.test(text) ? 'ok' : 'not found'}; tabs ${TABS.filter((t) => text.includes(t)).length}/8; First Name read-only ${firstRO}; Format editable ${formatEditable}; editable inputs ${editable}; Notes ${notes ? 'present' : 'absent'}.`);
    expect(page.url()).toMatch(/\/app\/completeprofile\/editemployee\/[^/]+/);
    expect(text).toMatch(/Complete Profile\s*[›>\/]\s*Edit Employee/i);
    for (const t of TABS) expect(text).toContain(t);
    expect(firstRO).toBe(true);
    expect(formatEditable).toBe(true);
    expect(editable).toBe(1);
    expect(notes).toBe(0);
  });

  test('E2E-EMP-131 Own Personal tab saved with Add @e2e @employee', async ({ page }) => {
    expected('Button labelled Add; Age locked; "Employee Updated Successfully"; values visible to Admin on the record');
    // QA Auto user on own Complete Profile (the QA Auto organisation Admin's own record)
    await signIn(page, 'qaAdmin');
    await openCompleteProfile(page);
    const ownUrl = page.url();
    // 1. Open Personal  2. Try typing in Age  3. Fill fields; Add
    await openTab(page, 'Personal');
    const form = new AddEmployeePage(page);
    const buttons = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByRole('button').allInnerTexts()).map((t) => t.trim());
    const age = await form.controlUnder('Age', 'input');
    const ageLocked = await age.evaluate((e) => e.readOnly || e.disabled).catch(() => null);
    const insurer = `QA Auto Insurer ${stamp()}`;
    await (await form.controlUnder('Insurance Provider', 'input')).fill(insurer);
    const msg = await press(page, /^Add$/, 90_000);
    // Admin view of the record
    await page.goto(ownUrl.replace('/completeprofile/editemployee/', '/employeeprofile/activeemployee/viewemployee/'), { waitUntil: 'domcontentloaded' });
    await pause(page, 6000); await openTab(page, 'Personal');
    const seen = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input').evaluateAll((els, v) => els.some((e) => e.value === v), insurer);
    test.info().annotations.push({ type: 'Changed data', description: `QA Auto Admin own Insurance Provider = ${insurer}` });
    actual(`Buttons ${buttons.filter((b) => /Add|Update/.test(b)).join(', ')}; Age locked ${ageLocked}; save "${msg}"; Admin view shows the value ${seen}.`);
    expect(buttons).toContain('Add');
    expect(ageLocked).toBe(true);
    expect(msg).toMatch(/Employee Updated Successfully/i);
    expect(seen).toBe(true);
  });

  test('E2E-EMP-132 Own Separation tab @e2e @employee @prod-safe', async ({ page }) => {
    expected('Separation offered on own record; Reason and Termination Date without asterisk, Notes* required (OI-486); submitting would terminate/disable self (see E2E-EMP-124)');
    await signIn(page, 'qaAdmin');
    // 1. Open Separation  2. Read marks (do not submit)
    await openCompleteProfile(page);
    await openTab(page, 'Separation');
    await page.getByText('Terminate Employee', { exact: true }).first().click().catch(() => {}); await page.waitForTimeout(800);
    const text = await mainText(page);
    const marks = { reason: /Reason\s*\*/.test(text), date: /Termination Date\s*\*/.test(text), notes: /Notes\s*\*/.test(text) };
    actual(`Separation offered ${/Terminate Employee/.test(text)}; asterisks: Reason ${marks.reason}, Termination Date ${marks.date}, Notes ${marks.notes} (OI-486). Not submitted.`);
    expect(text).toMatch(/Terminate Employee/);
    expect(marks.notes).toBe(true);
    expect(marks.reason).toBe(false);
    expect(marks.date).toBe(false);
  });

  test('E2E-EMP-133 First sign-in to a new organisation @e2e @employee', async ({ page }) => {
    needsYes('E2E-EMP-133', 'uses a brand-new QA Auto organisation / account (temp-mail); creates its masters and the owner\'s employee record');
    expected('Held on Complete Profile (/app/completeprofile/addemployee), no menu until saved; "Click the generated ID to assign it as the Employee ID" shown; Roles offered Admin · Employee · Owner; save → "Employee Added Successfully"; menu appears');
    // 1. First sign-in
    await signInAs(page, 'E2E_FRESH_ORG', 'a brand-new QA Auto organisation account that has never signed in', { waitDashboard: false });
    const url = page.url();
    // 2. Try to reach any menu
    await page.goto('/app/employeeprofile/activeemployee', { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
    const held = page.url();
    const navBefore = await sidebar(page);
    const form = new AddEmployeePage(page);
    // 3. Masters with + Add New (Job Type with series, Branch, Designation, Department, Working hour, Weekend policy)
    const s = stamp(); const made = {};
    for (const label of ['Job Type', 'Branch', 'Designation', 'Department', 'Working hour', 'Weekend Holidays']) {
      await (await form.dropdown(label)).click().catch(() => {});
      await page.locator('[cmdk-item], [role=option], button').filter({ hasText: /^\s*\+?\s*Add New\s*$/i }).filter({ visible: true }).first().click().catch(() => {});
      const dlg = page.locator('[role=dialog]').last();
      if (!(await dlg.isVisible().catch(() => false))) { made[label] = 'no Add New'; await page.keyboard.press('Escape'); continue; }
      const inputs = dlg.locator('input:not([type=checkbox]):not([type=file])');
      await inputs.first().fill(`QA Auto ${label.split(' ')[0]} ${s}`);
      if (label === 'Job Type') { const n = await inputs.count(); if (n > 1) await inputs.nth(1).fill('QN'); if (n > 2) await inputs.nth(2).fill('000'); }
      const mark = await startToasts(page); await dlg.getByRole('button', { name: /^(Add|Save|Submit|Create)$/i }).last().click();
      made[label] = await toastTexts(page, mark, 30_000) || 'no message';
      if (label === 'Job Type') { made.popup = await page.getByText('Click the generated ID to assign it as the Employee ID').first().isVisible({ timeout: 10_000 }).catch(() => false); }
    }
    // 4. Choose Job Type, click ID
    if (await page.getByText('Auto-Generated ID:').first().isVisible().catch(() => false)) await form.acceptAutoGeneratedId();
    const roles = await form.options('Roles').catch(() => []);
    // 5. Save Basic
    await form.choose('Title', 'Ms.').catch(() => {});
    await form.pickDate('Date of Join', { day: new Date().getDate() }).catch(() => {}); await form.pickDate('Confirmation Date', { monthsAhead: 3, day: 15 }).catch(() => {});
    await form.tickSupervisorNotApplicable().catch(() => {}); await form.choose('Work Permit', 'Not Required').catch(() => {});
    const msg = await press(page, /^(Add|Save)$/, 120_000);
    await pause(page, 4000);
    const navAfter = await sidebar(page);
    test.info().annotations.push({ type: 'Created data', description: `New organisation masters "QA Auto … ${s}" and the owner's employee record` });
    actual(`First sign-in URL ${url}; reaching the list → ${held}; menu before save "${navBefore.replace(/\n+/g, ' | ').slice(0, 120)}"; masters ${Object.entries(made).map(([k, v]) => `${k}: ${v}`).join('; ')}; Roles ${roles.join(' · ')}; save "${msg}"; menu after save ${/Dashboard|Leave|Employee/.test(navAfter) ? 'shown' : 'NOT shown'}.`);
    expect(held).toMatch(/\/app\/completeprofile\/addemployee/);
    expect(navBefore).not.toMatch(/Leave|Attendance|Organization/);
    expect(made.popup).toBe(true);
    expect(roles).toEqual(expect.arrayContaining(['Admin', 'Employee', 'Owner']));
    expect(msg).toMatch(/Employee Added Successfully/i);
    expect(navAfter).toMatch(/Dashboard|Leave|Employee/);
  });

  test('E2E-EMP-134 Employee role has no Complete Profile item @e2e @employee', async ({ page }) => {
    expected('No Complete Profile item (US13 3.7.8: once missing for a user — environment)');
    // 1. Read sidebar
    await signInAs(page, 'E2E_QA_EMPLOYEE', 'a QA Auto employee (Employee role)');
    const nav = await sidebar(page);
    actual(`Sidebar: ${nav.replace(/\n+/g, ' | ')}.`);
    expect(nav).not.toMatch(/Complete Profile/);
  });

  test('E2E-EMP-135 Avatar menu and View Profile @e2e @employee @prod-safe', async ({ page }) => {
    expected('Menu: View Profile, Language ▸ (English, Português, Español, Bahasa Melayu, العربية), Log out; own profile shown; "Subordinates: QA Auto Emp1"; Preferences tab; other tabs recorded (OI-489)');
    // "QA Auto Mgr" with a subordinate
    await signInAs(page, 'E2E_MGR', '"QA Auto Mgr" (has a subordinate)');
    const sub = envVal('E2E_EMP1_EMPLOYEE');
    // 1. Click the avatar  2. Read items; hover Language
    await page.locator('header').getByRole('button').last().click().catch(() => {});
    await page.waitForTimeout(800);
    const menu = (await page.locator('[role=menu]').last().innerText().catch(() => '')) || '';
    await page.getByText(/^Language/).first().hover().catch(() => {}); await page.waitForTimeout(800);
    const langs = (await page.locator('[role=menu]').last().innerText().catch(() => '')) || '';
    // 3. My Profile › View Profile  4. Tabs and subordinates
    await page.getByText('View Profile', { exact: true }).first().click(); await pause(page, 4000);
    const profile = await mainText(page);
    const tabs = (profile.match(/\b(Basic|Personal|Professional|Preferences|Employee Documents|Dependents|Emergency Contacts)\b/g) || []);
    actual(`Menu: ${menu.replace(/\n+/g, ' · ')}; languages: ${langs.replace(/\n+/g, ' · ')}; profile Subordinates line: ${(profile.match(/Subordinates\s*:?[^\n]*/i) || ['none'])[0]}; tabs ${[...new Set(tabs)].join(', ')} (OI-489).`);
    expect(menu).toMatch(/View Profile/); expect(menu).toMatch(/Language/); expect(menu).toMatch(/Log ?out/i);
    for (const l of ['English', 'Português', 'Español', 'Bahasa Melayu', 'العربية']) expect(langs).toContain(l);
    expect(profile).toMatch(/Preferences/);
    if (sub) expect(profile).toMatch(new RegExp(`Subordinates\\s*:?[^\\n]*${sub.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
  });

  test('E2E-EMP-136 Employee role own menu @e2e @employee', async ({ page }) => {
    expected('Dashboard, Leave, Attendance (CheckIn), Shifts, Timesheets; Asset Management › View Assets where E04 says so (US13, US3 3.10.3)');
    // 1. Read the sidebar
    await signInAs(page, 'E2E_QA_EMPLOYEE', 'a QA Auto employee (Employee role)');
    for (const g of ['Attendance', 'Asset Management']) await page.locator('nav, aside').first().getByRole('button', { name: new RegExp(`^\\s*${g}\\s*$`, 'i') }).first().click().catch(() => {});
    await page.waitForTimeout(800);
    const nav = await sidebar(page);
    actual(`Server ${envKey}: sidebar ${nav.replace(/\n+/g, ' | ')}.`);
    for (const m of ['Dashboard', 'Leave', 'Attendance', 'Shifts?', 'Timesheets?']) expect(nav).toMatch(new RegExp(m));
    expect(nav).toMatch(/Check ?In/i);
    expect(nav).toMatch(/View Assets/);
  });

  test('E2E-EMP-137 Preferences fields, valid save, invalid value @e2e @employee', async ({ page }) => {
    expected('Values equal Shift Preferences; Max 80 → "Value must be at most 72", nothing sent; valid save "Preference Updated Successfully" (save label recorded, OI-489); Admin sees 30 / 40 / Monday');
    const me = needData('E2E_QA_EMPLOYEE_NAME', 'name of the QA Auto employee whose login is E2E_QA_EMPLOYEE_USER');
    // 1. View Profile › Preferences  2. Read the fields
    await signInAs(page, 'E2E_QA_EMPLOYEE', 'that QA Auto employee');
    await openOwnProfile(page);
    await openTab(page, 'Preferences');
    const form = new AddEmployeePage(page);
    const contract = await form.controlUnder('Contract Hours', 'input'); const max = await form.controlUnder('Max Contract Hours', 'input');
    const before = { contract: await contract.inputValue(), max: await max.inputValue() };
    const saveBtn = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByRole('button').allInnerTexts()).map((t) => t.trim()).find((t) => /Save|Update|Submit/i.test(t)) || 'Save';
    // 3. Max ORG_MAX + 8 → save
    await max.fill(String(ORG_MAX + 8));
    const sent = []; page.on('request', (r) => { if (['POST', 'PUT'].includes(r.method()) && /\/v4\//.test(r.url())) sent.push(r.url()); });
    await page.getByRole('button', { name: saveBtn, exact: true }).last().click(); await pause(page, 2000);
    const tip = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input:invalid').first().evaluate((e) => e.validationMessage).catch(() => '');
    const sentBad = sent.length;
    // 4. Contract 30, Max 40, Preferred Holiday Monday → save
    await contract.fill('30'); await max.fill('40');
    await form.choose('Preferred Holiday', 'Monday').catch(() => form.choose('Preferred Holidays', 'Monday')); await page.keyboard.press('Escape');
    const msg = await press(page, new RegExp(`^${saveBtn}$`));
    // 5. Admin opens the record's Shift Preferences
    await signIn(page, 'qaAdmin');
    await openList(page); await search(page, me);
    await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(me, { exact: true }).first().locator('xpath=ancestor::div[3]').locator('button:has(svg)').last().click();
    await page.waitForURL(/editemployee/, { timeout: 120_000 }).catch(() => {}); await pause(page, 4000);
    await openTab(page, 'Shift Preferences');
    const adminText = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input').evaluateAll((els) => els.map((e) => e.value).join(' | '));
    const adminDays = await mainText(page);
    actual(`Before ${before.contract}/${before.max}; Max ${ORG_MAX + 8}: tooltip "${tip}", requests ${sentBad}; save label "${saveBtn}" (OI-489), valid save "${msg}"; Admin sees ${adminText}${/Monday/.test(adminDays) ? ' + Monday' : ''}.`);
    expect(tip).toMatch(new RegExp(`Value must be (at most|less than or equal to) ${ORG_MAX}`));
    expect(sentBad).toBe(0);
    expect(msg).toMatch(/Preference Updated Successfully/i);
    expect(adminText).toContain('30'); expect(adminText).toContain('40');
    expect(adminDays).toMatch(/Monday/);
  });
});
