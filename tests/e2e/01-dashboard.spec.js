// ------------------------------------------------------------------
// E2E — Dashboard (E2E-DSH-001…021), approved 29-Nov-2026
// (E2E_Test_Cases_v0.1.md, Part "Application shell, Dashboard, …" › Dashboard (C2)).
// Manual: UserManual/Manual/C02_Dashboard.md (DSH-P-01, -T1, -T2, -M1…M3).
// Added only — not run (tester: "add only").
// Leave-driven widgets: your organisation (admin) + the Run-as employee (employee), "QA Auto" reasons.
// Holiday / employee / role writes: QA Auto organisation (qaAdmin) only, restored where stated.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, seeTexts, tableHeaders, tableRows, startToasts, toastTexts, dialog, clickAndRead, stamp } = require('../../utils/sanity');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { ApplyLeavePage, LeaveStatusPage } = require('../../pages/LeavePages');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { env, employeeFact, needEmployee, orgName } = require('../../config/environments');
const { addDays, isWeekday } = require('../../utils/datePicker');
const { pause, waitOrGiveUp } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

// ---------------- helpers for this file ----------------

const bodyText = async (page) => (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
// Name of the Run-as employee: EMP_NAME() where the test needs it (skips as a test-data issue when missing);
// EMP_LABEL() only for notes and annotations.
const EMP_NAME = () => needEmployee('NAME');
const EMP_LABEL = () => employeeFact('NAME') || 'the Run-as employee';

function e2eLogin(key, why) {
  const user = process.env[`E2E_${key}_USER`];
  const password = process.env[`E2E_${key}_PASSWORD`];
  test.skip(!user || !password, `Test data: ${why} (E2E_${key}_USER / E2E_${key}_PASSWORD in .env).`);
  return { user, password };
}

async function signInWith(page, { user, password }) {
  if (page.url().startsWith('http')) {
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {});
    await page.context().clearCookies();
  }
  const login = new LoginPage(page);
  await login.open();
  await login.login(user, password);
  await new DashboardPage(page).waitUntilLoaded();
}

/** A widget card by title: its box, text, first number after the title, and caption. */
async function widget(page, title) {
  const box = page.getByText(title).first().locator('xpath=ancestor::div[2]');
  const text = (await box.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  const after = text.replace(title, '');
  return { box, text, number: Number((after.match(/\d+(\.\d+)?/) || [NaN])[0]) };
}

/** Opens a widget's ↗ (first button / link of the card); returns the dialog. */
async function openWidget(page, title) {
  const w = await widget(page, title);
  await w.box.getByRole('button').last().click().catch(() => w.box.locator('svg').last().click());
  const d = dialog(page);
  await waitOrGiveUp(d, 30_000);
  await pause(page, 2000);
  return d;
}

const toUserView = (page) => page.getByRole('button', { name: /Switch to User View/i }).first();

/** Help text of the page ⓘ (tooltip on hover). */
async function helpText(page) {
  await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) svg.lucide-info, :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) [aria-label*="info" i]').first().hover().catch(() => {});
  await page.waitForTimeout(800);
  return (await page.locator('[role=tooltip]').first().innerText().catch(() => '')).trim();
}

/** Sum of the Balance column on Leave › Leave Balance. */
async function balanceSum(page) {
  await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
  await waitOrGiveUp(page.locator('tbody tr').first(), 60_000);
  const headers = (await page.locator('thead th').allInnerTexts()).map((h) => h.trim());
  const i = headers.findIndex((h) => /^Balance$/i.test(h));
  const values = await page.locator('tbody tr').evaluateAll((rs, i) => rs.map((r) => Number(((r.querySelectorAll('td')[i] || {}).innerText || '').replace(/[^\d.]/g, '')) || 0), i);
  return { sum: values.reduce((a, b) => a + b, 0), rows: values.length, column: i };
}

function nextWorkday(ahead = 7) {
  let d = addDays(new Date(), ahead);
  while (!isWeekday(d)) d = addDays(d, 1);
  return d;
}

/** Employee applies a "QA Auto" leave (first leave type) for `date`; duration "First Half" when half. */
async function applyQaLeave(page, date, reason, { half = false } = {}) {
  const apply = new ApplyLeavePage(page);
  await apply.open();
  await apply.leaveType.click();
  await page.locator('[cmdk-item]').first().click();
  await apply.chooseDates(date);
  if (half) await page.getByText(/First Half/i).first().click().catch(() => {});
  await apply.reason.fill(reason);
  const mark = await startToasts(page);
  await apply.submit();
  return toastTexts(page, mark, 30_000, /Success|Error|exceed|balance|already/i);
}

/** Clicks a row action (Approve / Cancel / Unapproved …) on the Leave Status row with this reason. */
async function leaveRowAction(page, reason, action, { admin = false } = {}) {
  const ls = new LeaveStatusPage(page);
  await ls.open();
  if (admin) { await ls.switchToAdmin.click().catch(() => {}); await pause(page, 2500); }
  const row = page.locator('tr').filter({ hasText: reason }).first();
  await row.getByRole('button', { name: action }).first().click().catch(async () => {
    await row.locator('button').last().click();
    await page.getByRole('menuitem', { name: action }).first().click();
  });
  const mark = await startToasts(page);
  await page.getByRole('button', { name: /^(Yes|Confirm|Submit|Approve|Cancel Leave)$/ }).last().click().catch(() => {});
  return toastTexts(page, mark, 30_000, /Success|Error/i);
}

test.describe('E2E › Dashboard', () => {
  test.slow();

  // ---------------- DSH-P-01 Dashboard ----------------

  test('E2E-DSH-001 Landing page structure for an administrator @e2e @dashboard @prod-safe', async ({ page }) => {
    expected('Title "Dashboard"; ⓘ help; Switch to Admin View / Switch to User View top-right; widget cards each with icon, number, period caption and ↗; Employees Directory below. Default view recorded (OI-041).');
    // 1. Log in
    const dash = await signIn(page, 'admin');
    // 2. Header, widget row, table
    const title = await page.getByText(/^\s*Dashboard\s*$/).filter({ visible: true }).count();
    const sw = await dash.switchToAdminView.isVisible().catch(() => false) || await toUserView(page).isVisible().catch(() => false);
    const defaultView = await dash.switchToAdminView.isVisible().catch(() => false) ? 'User View' : 'Admin View';
    const cards = [];
    for (const t of [/Holidays This Month|Employees on leave/i, /Birthdays/i, /Remaining Leave|Unapproved Leaves/i, /Quick Links/i]) {
      const w = await widget(page, t);
      cards.push({ t: String(t), number: !Number.isNaN(w.number), caption: /holidays|Today|This Year|Links Added/i.test(w.text), icons: await w.box.locator('svg').count() });
    }
    const directory = await page.getByText(/Employees Directory/i).count();
    // 3. Hover ⓘ
    const help = await helpText(page);
    actual(`Title ${title > 0}; view switch ${sw}; default view ${defaultView} (OI-041); cards ${cards.map((c) => `${c.t}: number ${c.number}, caption ${c.caption}, icons ${c.icons}`).join('; ')}; directory ${directory > 0}; help "${help}".`);
    expect(title).toBeGreaterThan(0);
    expect(sw).toBe(true);
    for (const c of cards) { expect(c.number, c.t).toBe(true); expect(c.caption, c.t).toBe(true); expect(c.icons, c.t).toBeGreaterThanOrEqual(2); }
    expect(directory).toBeGreaterThan(0);
    expect(help).not.toBe('');
  });

  test('E2E-DSH-002 View switch and persistence @e2e @dashboard @prod-safe', async ({ page }) => {
    expected('Widget set changes to Employees on leave, Birthdays, Unapproved Leaves, Quick Links; view kept across the three navigations (DSH-BR-008); record view after reload; Switch to User View restores Holidays This Month, Birthdays, Remaining Leave, Quick Links.');
    const dash = await signIn(page, 'admin');
    // 1. Switch to Admin View
    await dash.switchToAdminView.click();
    await seeTexts(page, [/Employees on leave/i, /Birthdays/i, /Unapproved Leaves/i, /Quick Links/i]);
    // 2. Leave Status, Active Employee, Branch — back to Dashboard each time
    const kept = [];
    for (const [g, i, u] of [['Leave', 'Leave Status', '/app/leave/leavestatus'], ['Employee Profile', 'Active Employee', '/app/employeeprofile/activeemployee'], ['Organization', 'Branch', '/app/organization/branches']]) {
      await openMenu(page, g, i, u);
      await openMenu(page, null, 'Dashboard', '/app/dashboard');
      kept.push(await page.getByText(/Unapproved Leaves/i).first().isVisible({ timeout: 20_000 }).catch(() => false));
    }
    // 3. Reload
    await page.reload({ waitUntil: 'domcontentloaded' });
    await new DashboardPage(page).waitUntilLoaded();
    const afterReload = await page.getByText(/Unapproved Leaves/i).first().isVisible().catch(() => false) ? 'Admin View' : 'User View';
    // 4. Switch to User View
    if (afterReload === 'User View') await dash.switchToAdminView.click();
    await toUserView(page).click();
    const user = await seeTexts(page, [/Holidays This Month/i, /Birthdays/i, /Remaining Leave/i, /Quick Links/i], { soft: true });
    actual(`Admin View kept after navigations: ${kept.join(', ')}; after reload: ${afterReload}; User View widgets missing: ${user.join(', ') || 'none'}.`);
    expect(kept).toEqual([true, true, true]);
    expect(user).toEqual([]);
  });

  test('E2E-DSH-003 Employee role: no view switch @e2e @dashboard', async ({ page }) => {
    expected('No view switch; the four User View widgets and the full Employees Directory.');
    // 1–2. The Run-as employee: header and widgets
    await signIn(page, 'employee');
    const sw = await page.getByRole('button', { name: /Switch to (Admin|User) View/i }).count();
    const missing = await seeTexts(page, [/Holidays This Month/i, /Birthdays/i, /Remaining Leave/i, /Quick Links/i, /Employees Directory/i], { soft: true });
    actual(`View switch buttons ${sw}; missing widgets ${missing.join(', ') || 'none'}.`);
    expect(sw).toBe(0);
    expect(missing).toEqual([]);
  });

  test('E2E-DSH-004 No attendance / Notification / Document widget @e2e @dashboard @prod-safe', async ({ page }) => {
    expected('No attendance widget (checked in, absent, late) in either view (DSH-BR-009); Notification and Document widgets not shown (record, OI-036).');
    const read = async () => {
      const cards = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(/Checked In|Absent|Late|Attendance|Notification|Document/i);
      return (await cards.allInnerTexts()).map((s) => s.trim()).filter((s) => s.length < 40);
    };
    // 1. Admin: both views
    const dash = await signIn(page, 'admin');
    const adminUser = await read();
    await dash.switchToAdminView.click(); await pause(page, 2000);
    const adminAdmin = await read();
    await toUserView(page).click().catch(() => {});
    // The Run-as employee
    await signIn(page, 'employee');
    const emp = await read();
    actual(`Attendance / Notification / Document widget titles — admin User View: ${adminUser.join(', ') || 'none'}; Admin View: ${adminAdmin.join(', ') || 'none'}; employee: ${emp.join(', ') || 'none'}.`);
    expect([...adminUser, ...adminAdmin, ...emp].filter((t) => /Checked In|Absent|Late|Attendance/i.test(t))).toEqual([]);
    expect([...adminUser, ...adminAdmin, ...emp].filter((t) => /Notification|Document/i.test(t))).toEqual([]);
  });

  test('E2E-DSH-005 Widget permissions control the widgets shown @e2e @dashboard', async ({ page }) => {
    const viewer = e2eLogin('ROLE_VIEWER', 'needs a QA Auto employee holding only the "QA Auto Role Viewer" role (E2E-RP-012)');
    const role = process.env.E2E_ROLE_VIEWER_ROLE || 'QA Auto Role Viewer';
    expected('Only permitted widgets shown; Birthday appears after it is granted; no Admin View without Dashboard › Superadmin View Dashboard (DEP-015, Unverified — record).');
    // 1–2. Employee: widgets
    await signInWith(page, viewer);
    const before = { holiday: await page.getByText(/Holidays This Month/i).count(), quick: await page.getByText(/Quick Links/i).count(), birthday: await page.getByText(/Birthdays/i).count(), remaining: await page.getByText(/Remaining Leave/i).count(), admin: await page.getByRole('button', { name: /Switch to Admin View/i }).count() };
    // 3. Admin adds Widget › Birthday to the role
    await signIn(page, 'qaAdmin');
    await openMenu(page, 'Organization', 'Roles and Permissions', '/app/organization/rolesandpermissions');
    const row = page.locator('tbody tr').filter({ hasText: role }).first();
    test.skip(!(await row.count()), `Test data: role "${role}" not found in the QA Auto organisation.`);
    await row.locator('button, svg').filter({ hasNot: page.getByText(/View Permissions/i) }).last().click().catch(() => row.getByText(/View Permissions/i).click());
    const d = dialog(page);
    const box = d.getByText(/^Birthday/i).first().locator('xpath=preceding::*[@role="checkbox" or self::input][1]');
    let granted = false;
    if (await box.isEnabled().catch(() => false)) {
      await box.click();
      granted = /Success/i.test(await clickAndRead(d, /^(Save|Update|Add)$/i, 30_000));
    }
    test.info().annotations.push({ type: 'Created data', description: `Widget › Birthday granted to role ${role}: ${granted}` });
    await signInWith(page, viewer);
    const birthdayAfter = await page.getByText(/Birthdays/i).count();
    actual(`Before: Holiday ${before.holiday}, Quick Links ${before.quick}, Birthdays ${before.birthday}, Remaining Leave ${before.remaining}, Admin View ${before.admin}; Birthday granted ${granted}; Birthdays after ${birthdayAfter} (DEP-015 record).`);
    expect(before.holiday).toBeGreaterThan(0);
    expect(before.quick).toBeGreaterThan(0);
    expect(before.birthday).toBe(0);
    expect(before.remaining).toBe(0);
    expect(before.admin).toBe(0);
    expect(granted).toBe(true);
    expect(birthdayAfter).toBeGreaterThan(0);
  });

  // ---------------- DSH-P-01-T1 User View ----------------

  test('E2E-DSH-006 User View widgets and help text @e2e @dashboard @prod-safe', async ({ page }) => {
    expected('Holidays This Month n "holidays"; Birthdays n "Today"; Remaining Leave n "This Year"; Quick Links n "Links Added" with "Enter Name", "Enter Quick Links", save icon; ↗ on each; help "Overview of holidays, birthdays, remaining leaves, quick links, and the employee directory".');
    await signIn(page, 'admin');
    // 1. The four cards
    const h = await widget(page, /Holidays This Month/i);
    const b = await widget(page, /Birthdays/i);
    const r = await widget(page, /Remaining Leave/i);
    const q = await widget(page, /Quick Links/i);
    const name = await page.getByPlaceholder('Enter Name').count();
    const link = await page.getByPlaceholder('Enter Quick Links').count();
    // 2. ⓘ
    const help = await helpText(page);
    actual(`Holidays "${h.text.slice(0, 50)}"; Birthdays "${b.text.slice(0, 50)}"; Remaining "${r.text.slice(0, 50)}"; Quick Links "${q.text.slice(0, 60)}"; inputs ${name}/${link}; help "${help}".`);
    expect(h.text).toMatch(/\d+\s*holidays/i);
    expect(b.text).toMatch(/\d+\s*Today/i);
    expect(r.text).toMatch(/\d+(\.\d+)?\s*This Year/i);
    expect(q.text).toMatch(/\d+\s*Links Added/i);
    expect(name).toBeGreaterThan(0);
    expect(link).toBeGreaterThan(0);
    expect(help).toMatch(/Overview of holidays, birthdays, remaining leaves, quick links, and the employee directory/i);
  });

  test('E2E-DSH-007 Holidays This Month counts only own-branch company holidays @e2e @dashboard', async ({ page }) => {
    const emp = e2eLogin('QA_EMP', 'needs a QA Auto employee login in branch A of the QA Auto organisation');
    const branchA = process.env.E2E_QA_BRANCH_A; const branchB = process.env.E2E_QA_BRANCH_B;
    test.skip(!branchA || !branchB, 'Test data: E2E_QA_BRANCH_A (the employee\'s branch) and E2E_QA_BRANCH_B (another QA Auto branch) not set.');
    expected('Count +1 only (optional and other-branch holidays excluded, DSH-BR-002, DEP-009); Holidays modal shows "QA Auto Company Hol" on its date.');
    // 0. Employee count
    await signInWith(page, emp);
    const before = (await widget(page, /Holidays This Month/i)).number;
    // 1. Holiday Policy: three QA holidays this month (last day of the month, to stay clear of real ones)
    await signIn(page, 'qaAdmin');
    const s = stamp();
    const now = new Date();
    const day = new Date(now.getFullYear(), now.getMonth() + 1, 0);
    const added = [];
    for (const [name, type, branch] of [[`QA Auto Company Hol ${s}`, /Company|Mandatory/i, branchA], [`QA Auto Optional Hol ${s}`, /Optional/i, branchA], [`QA Auto Other Branch Hol ${s}`, /Company|Mandatory/i, branchB]]) {
      await openMenu(page, 'Organization', 'Holiday Policy', '/app/organization/holidaypolicy');
      added.push(`${name}: ${await addHoliday(page, { name, type, branch, date: day })}`);
    }
    test.info().annotations.push({ type: 'Created data', description: `Holidays "QA Auto … Hol ${s}" on ${day.toDateString()} (QA Auto organisation)` });
    // 2. Employee opens Dashboard
    await signInWith(page, emp);
    const after = (await widget(page, /Holidays This Month/i)).number;
    // 3. ↗ Holidays This Month
    const d = await openWidget(page, /Holidays This Month/i);
    const modal = (await d.innerText().catch(() => '')).replace(/\s+/g, ' ');
    actual(`${added.join('; ')}; employee count ${before} → ${after}; modal shows company holiday ${modal.includes(`QA Auto Company Hol ${s}`)}, optional ${modal.includes('QA Auto Optional Hol')}, other branch ${modal.includes('QA Auto Other Branch Hol')}.`);
    expect(after).toBe(before + 1);
    expect(modal).toContain(`QA Auto Company Hol ${s}`);
    expect(modal).not.toContain(`QA Auto Optional Hol ${s}`);
    expect(modal).not.toContain(`QA Auto Other Branch Hol ${s}`);
  });

  test('E2E-DSH-008 Birthdays counts today\'s dates of birth @e2e @dashboard', async ({ page }) => {
    const name = process.env.E2E_QA_EMP_NAME;
    test.skip(!name, 'Test data: E2E_QA_EMP_NAME (a QA Auto employee in the QA Auto organisation) not set.');
    expected('Birthdays +1 "Today" in both views (DSH-BR-007, DEP-010); back to previous after restore.');
    const dash = await signIn(page, 'qaAdmin');
    // 1. Note Birthdays (both views)
    const userBefore = (await widget(page, /Birthdays/i)).number;
    await dash.switchToAdminView.click(); await pause(page, 2000);
    const adminBefore = (await widget(page, /Birthdays/i)).number;
    await toUserView(page).click();
    // 2. Set the QA Auto employee's date of birth to today's day/month
    const original = await setDateOfBirth(page, name, 'today');
    let restored = false;
    try {
      // 3. Reload Dashboard (User and Admin View)
      await page.goto('/app/dashboard', { waitUntil: 'domcontentloaded' }); await new DashboardPage(page).waitUntilLoaded();
      const userAfter = (await widget(page, /Birthdays/i)).number;
      await dash.switchToAdminView.click(); await pause(page, 2000);
      const adminAfter = (await widget(page, /Birthdays/i)).number;
      await toUserView(page).click();
      // 4. Restore the date
      restored = /Success/i.test(await setDateOfBirth(page, name, original).then(() => 'Success').catch(() => ''));
      await page.goto('/app/dashboard', { waitUntil: 'domcontentloaded' }); await new DashboardPage(page).waitUntilLoaded();
      const userRestored = (await widget(page, /Birthdays/i)).number;
      actual(`User View ${userBefore} → ${userAfter} → ${userRestored} after restore; Admin View ${adminBefore} → ${adminAfter}; original DOB "${original}".`);
      expect(userAfter).toBe(userBefore + 1);
      expect(adminAfter).toBe(adminBefore + 1);
      expect(userRestored).toBe(userBefore);
    } finally {
      if (!restored) await setDateOfBirth(page, name, original).catch(() => test.info().annotations.push({ type: 'Clean-up', description: `Restore date of birth of ${name} to "${original}" by hand` }));
    }
  });

  test('E2E-DSH-009 Remaining Leave equals the sum of all balances @e2e @dashboard @prod-safe', async ({ page }) => {
    expected('Remaining Leave = sum of all types (DSH-BR-001, DEP-011), decimals for half days; record the detail view.');
    // 1. The Run-as employee: Remaining Leave
    await signIn(page, 'employee');
    const w = await widget(page, /Remaining Leave/i);
    // 3. ↗ Remaining Leave (OI-034)
    const d = await openWidget(page, /Remaining Leave/i);
    const detail = (await d.innerText().catch(() => 'no detail view')).replace(/\s+/g, ' ').slice(0, 120);
    await page.keyboard.press('Escape');
    // 2. Leave Balance: add every type's balance
    const lb = await balanceSum(page);
    actual(`Widget "${w.text.slice(0, 60)}" (${w.number}); Leave Balance ${lb.rows} types, sum ${lb.sum}; detail view "${detail}" (OI-034).`);
    expect(lb.column, 'Balance column found').toBeGreaterThanOrEqual(0);
    expect(w.number).toBeCloseTo(lb.sum, 2);
  });

  test('E2E-DSH-010 Half-day request shows as a decimal in Remaining Leave @e2e @dashboard', async ({ page }) => {
    expected('Remaining Leave R − 0.5 (decimal) while pending; back to R after cancel (record if pending is not deducted).');
    await signIn(page, 'employee');
    const r = (await widget(page, /Remaining Leave/i)).number;
    // 1. Half-day QA leave
    const reason = `QA Auto half ${stamp()}`;
    const msg = await applyQaLeave(page, nextWorkday(15), reason, { half: true });
    test.info().annotations.push({ type: 'Created data', description: `Half-day leave "${reason}" by ${EMP_LABEL()} (${orgName()}) — cancelled by the test` });
    // 2. Reload Dashboard
    await page.goto('/app/dashboard', { waitUntil: 'domcontentloaded' }); await new DashboardPage(page).waitUntilLoaded();
    const pending = await widget(page, /Remaining Leave/i);
    // 3. Cancel the request
    const cancel = await leaveRowAction(page, reason, /Cancel/i);
    await page.goto('/app/dashboard', { waitUntil: 'domcontentloaded' }); await new DashboardPage(page).waitUntilLoaded();
    const back = (await widget(page, /Remaining Leave/i)).number;
    actual(`Apply "${msg || 'none'}"; Remaining Leave ${r} → pending "${pending.text.slice(0, 50)}" → after cancel ("${cancel || 'none'}") ${back}.`);
    expect(msg).toMatch(/Success/i);
    expect(pending.number).toBeCloseTo(r - 0.5, 2);
    expect(pending.text).toMatch(/\d+\.5/);
    expect(back).toBeCloseTo(r, 2);
  });

  test('E2E-DSH-011 Add a quick link (any text accepted) @e2e @dashboard', async ({ page }) => {
    expected('Saved without address check (DSH-BR-006); count Q+1 "Links Added"; modal lists "QA Auto Link"; record message (OI-035) and whether other users see it (OI-035).');
    await signIn(page, 'admin');
    const q = (await widget(page, /Quick Links/i)).number;
    const name = `QA Auto Link ${stamp()}`;
    // 1–2. Name and link text
    await page.getByPlaceholder('Enter Name').fill(name);
    await page.getByPlaceholder('Enter Quick Links').fill('not a url qa auto');
    // 3. Save icon
    const mark = await startToasts(page);
    await page.getByPlaceholder('Enter Quick Links').locator('xpath=following::*[self::button or (self::div and contains(@class, "cursor-pointer"))][1]').click();
    const msg = await toastTexts(page, mark, 10_000);
    await pause(page, 2000);
    const after = await widget(page, /Quick Links/i);
    test.info().annotations.push({ type: 'Created data', description: `Quick link ${name} on the ${orgName()} admin dashboard` });
    // 4. ↗ Quick Links
    const d = await openWidget(page, /Quick Links/i);
    const listed = (await d.innerText().catch(() => '')).includes(name);
    await page.keyboard.press('Escape');
    // 5. The Run-as employee reads Quick Links
    await signIn(page, 'employee');
    const others = await page.getByText(name).count();
    actual(`Message "${msg || 'none'}" (OI-035); count ${q} → "${after.text.slice(0, 40)}"; modal lists it ${listed}; seen by the employee ${others > 0} (scope OI-035).`);
    expect(after.number).toBe(q + 1);
    expect(after.text).toMatch(/Links Added/i);
    expect(listed).toBe(true);
  });

  test('E2E-DSH-012 Quick link with blank name or link @e2e @dashboard @negative', async ({ page }) => {
    expected('Record behaviour (OI-035); intended: blank entries not saved; count unchanged.');
    await signIn(page, 'admin');
    const q = (await widget(page, /Quick Links/i)).number;
    const save = () => page.getByPlaceholder('Enter Quick Links').locator('xpath=following::*[self::button or (self::div and contains(@class, "cursor-pointer"))][1]').click();
    const results = [];
    for (const [label, n, l] of [['both empty', '', ''], ['name only', `QA Auto NoLink ${stamp()}`, ''], ['link only', '', 'https://example.com/qa-auto']]) {
      // 1–3. Fill as listed, save
      await page.getByPlaceholder('Enter Name').fill(n);
      await page.getByPlaceholder('Enter Quick Links').fill(l);
      const mark = await startToasts(page);
      await save();
      results.push({ label, msg: await toastTexts(page, mark, 5000), count: (await widget(page, /Quick Links/i)).number });
    }
    actual(`${results.map((r) => `${r.label}: "${r.msg || 'none'}", count ${r.count}`).join('; ')} (start ${q}).`);
    if (results.some((r) => r.count !== q)) test.info().annotations.push({ type: 'Clean-up', description: `A blank quick link was saved on the ${orgName()} admin dashboard — delete it if possible.` });
    for (const r of results) expect(r.count, r.label).toBe(q);
  });

  test('E2E-DSH-013 Employees Directory content and visibility @e2e @dashboard @prod-safe', async ({ page }) => {
    expected('Columns Employee ID, Name, Email, Phone; every employee listed incl. notice-period and disabled (DSH-BR-005; disabled OI-037 — record); empty phone "-"; no "undefined undefined undefined"; Employee sees every colleague\'s e-mail and phone (DSH-BR-004, DEP-014).');
    // 1. Admin: columns; compare rows with Active Employee
    await signIn(page, 'qaAdmin');
    const dir = page.getByText(/Employees Directory/i).first().locator('xpath=ancestor::div[3]');
    await dir.scrollIntoViewIfNeeded();
    const headers = (await dir.locator('thead th, [role=columnheader]').allInnerTexts()).map((h) => h.trim());
    const text = (await dir.innerText()).replace(/\s+/g, ' ');
    const dirCount = Number((text.match(/of (\d+)/) || [])[1]) || await dir.locator('tbody tr').count();
    // 2. Employee without phone → "-"
    const dash = await dir.locator('tbody tr td').evaluateAll((tds) => tds.filter((t) => t.innerText.trim() === '-').length);
    // 4. Paging / search / sorting (OI-040)
    const tools = { search: await dir.getByPlaceholder(/Search/i).count(), pager: /\d+ to \d+ of \d+/.test(text), sort: await dir.locator('thead [aria-sort], thead svg').count() };
    const list = new EmployeeListPage(page);
    await list.open(); await pause(page, 3000);
    const active = Number(((await bodyText(page)).match(/\d+ to \d+ of (\d+)/) || [])[1]);
    // 3. Employee view (your organisation, the Run-as employee)
    await signIn(page, 'employee');
    const empDir = (await page.getByText(/Employees Directory/i).first().locator('xpath=ancestor::div[3]').innerText()).replace(/\s+/g, ' ');
    const mails = (empDir.match(/[\w.+-]+@[\w.-]+/g) || []).length;
    actual(`Columns ${headers.join(' | ')}; directory ${dirCount} vs Active Employee ${active}; "-" cells ${dash}; "undefined" names ${/undefined undefined/.test(text)}; paging/search/sort ${JSON.stringify(tools)} (OI-040); employee sees ${mails} e-mails.`);
    expect(headers).toEqual(['Employee ID', 'Name', 'Email', 'Phone']);
    expect(text).not.toMatch(/undefined undefined undefined/);
    expect(dirCount).toBeGreaterThanOrEqual(active || 0);
    expect(mails).toBeGreaterThan(1);
  });

  // ---------------- DSH-P-01-T2 Admin View ----------------

  test('E2E-DSH-014 Admin View widgets, help and switch back @e2e @dashboard @prod-safe', async ({ page }) => {
    expected('Employees on leave n "Today", Birthdays n "Today", Unapproved Leaves n "This Year", Quick Links, Employees Directory; help "Admin view — manage employees on leave, unapproved leaves, birthdays, and employee directory"; Switch to User View restores the User View.');
    const dash = await signIn(page, 'admin');
    // 1. Switch to Admin View
    await dash.switchToAdminView.click(); await pause(page, 2000);
    // 2. Cards, table, ⓘ
    const e = await widget(page, /Employees on leave/i);
    const b = await widget(page, /Birthdays/i);
    const u = await widget(page, /Unapproved Leaves/i);
    const q = await widget(page, /Quick Links/i);
    const dir = await page.getByText(/Employees Directory/i).count();
    const help = await helpText(page);
    // 3. Switch to User View
    await toUserView(page).click();
    const back = await page.getByText(/Remaining Leave/i).first().isVisible({ timeout: 20_000 }).catch(() => false);
    actual(`On leave "${e.text.slice(0, 40)}"; Birthdays "${b.text.slice(0, 40)}"; Unapproved "${u.text.slice(0, 40)}"; Quick Links "${q.text.slice(0, 40)}"; directory ${dir > 0}; help "${help}"; User View restored ${back}.`);
    expect(e.text).toMatch(/\d+\s*Today/i);
    expect(b.text).toMatch(/\d+\s*Today/i);
    expect(u.text).toMatch(/\d+\s*This Year/i);
    expect(q.text).toMatch(/Links Added/i);
    expect(dir).toBeGreaterThan(0);
    expect(help).toMatch(/Admin view.*manage employees on leave, unapproved leaves, birthdays, and employee directory/i);
    expect(back).toBe(true);
  });

  test('E2E-DSH-015 Unapproved Leaves equals Leave Status › Unapproved this year @e2e @dashboard @prod-safe', async ({ page }) => {
    expected('Intended: widget = Unapproved count this year (DSH-BR-003, DEP-012). Currently counts Pending or shows 0 (E2-A04) — record both counts.');
    const dash = await signIn(page, 'admin');
    // 1. Unapproved Leaves widget
    await dash.switchToAdminView.click(); await pause(page, 2000);
    const w = await widget(page, /Unapproved Leaves/i);
    // 2–3. Leave Status (Admin view): Unapproved and Pending this year
    const rows = await adminLeaveRowsAllStatuses(page);
    const year = String(new Date().getFullYear());
    const unapproved = rows.filter((r) => /Unapproved/i.test(r) && r.includes(year)).length;
    const pending = rows.filter((r) => /Pending/i.test(r) && r.includes(year)).length;
    actual(`Widget ${w.number}; Leave Status this year — Unapproved ${unapproved}, Pending ${pending}.`);
    if ((w.number || 0) !== unapproved) failureType('Known defect', 'E2-A04 Unapproved Leaves widget counts Pending or shows 0 — still present');
    expect(w.number || 0).toBe(unapproved);
  });

  test('E2E-DSH-016 Marking a QA leave Unapproved changes the widget @e2e @dashboard', async ({ page }) => {
    expected('Intended: U+1 (DSH-BR-003). Record actual.');
    const dash = await signIn(page, 'admin');
    // 1. Widget U
    await dash.switchToAdminView.click(); await pause(page, 2000);
    const u = (await widget(page, /Unapproved Leaves/i)).number || 0;
    // The Run-as employee's pending past QA leave
    const rows = await adminLeaveRowsAllStatuses(page, EMP_NAME());
    const target = rows.find((r) => /QA Auto/i.test(r) && /Pending/i.test(r) && pastDateIn(r));
    test.skip(!target, `Test data: ${EMP_NAME()} has no pending past "QA Auto" leave in ${orgName()}.`);
    const reason = (target.match(/QA Auto[^|]*?(?=\s{2}|\s(Pending|Approved)|$)/) || [target.slice(0, 40)])[0].trim();
    // 2. Mark Unapproved
    const msg = await leaveRowAction(page, reason, /Unapproved/i, { admin: true });
    test.info().annotations.push({ type: 'Created data', description: `Leave "${reason}" of ${EMP_NAME()} marked Unapproved (${orgName()})` });
    // 3. Reload Admin View
    await page.goto('/app/dashboard', { waitUntil: 'domcontentloaded' }); await new DashboardPage(page).waitUntilLoaded();
    if (await dash.switchToAdminView.isVisible().catch(() => false)) await dash.switchToAdminView.click();
    await pause(page, 2000);
    const after = (await widget(page, /Unapproved Leaves/i)).number || 0;
    actual(`Mark Unapproved "${msg || 'none'}"; widget ${u} → ${after}.`);
    expect(msg).toMatch(/Success/i);
    expect(after).toBe(u + 1);
  });

  test('E2E-DSH-017 Employees on leave today @e2e @dashboard', async ({ page }) => {
    expected('Count E+1 after approval (DSH-BR-010, DEP-013, Unverified); detail view recorded; half-day / LOP counting recorded (OI-033).');
    const dash = await signIn(page, 'admin');
    await dash.switchToAdminView.click(); await pause(page, 2000);
    const e = (await widget(page, /Employees on leave/i)).number || 0;
    test.skip(!isWeekday(new Date()), 'Today is a weekend: a leave for today is not possible.');
    // 1. The Run-as employee applies a QA Auto leave for today
    await signIn(page, 'employee');
    const reason = `QA Auto today ${stamp()}`;
    const msg = await applyQaLeave(page, new Date(), reason);
    test.info().annotations.push({ type: 'Created data', description: `Leave "${reason}" for today by ${EMP_LABEL()} (${orgName()}), approved by the test` });
    // 2. Admin approves
    await signIn(page, 'admin');
    const approve = await leaveRowAction(page, reason, /Approve/i, { admin: true });
    // 3. Reload Admin View
    await page.goto('/app/dashboard', { waitUntil: 'domcontentloaded' }); await new DashboardPage(page).waitUntilLoaded();
    if (await dash.switchToAdminView.isVisible().catch(() => false)) await dash.switchToAdminView.click();
    await pause(page, 2000);
    const after = (await widget(page, /Employees on leave/i)).number || 0;
    // 4. ↗ Employees on leave (OI-034)
    const d = await openWidget(page, /Employees on leave/i);
    const detail = (await d.innerText().catch(() => 'no detail view')).replace(/\s+/g, ' ').slice(0, 120);
    await page.keyboard.press('Escape');
    test.info().annotations.push({ type: 'Manual step', description: 'Step 5 (half-day / LOP counting, OI-033) — record by hand with a second QA leave.' });
    actual(`Apply "${msg || 'none'}"; approve "${approve || 'none'}"; widget ${e} → ${after}; detail "${detail}" (OI-034).`);
    expect(msg).toMatch(/Success/i);
    expect(after).toBe(e + 1);
  });

  // ---------------- DSH-P-01-M1 / M2 / M3 ----------------

  test('E2E-DSH-018 Holidays modal calendar @e2e @dashboard @prod-safe', async ({ page }) => {
    expected('Title "Holidays"; Sun–Sat month grid of the current month; each holiday name on its own date (a holiday on the 1st must sit on the 1st — OI-038).');
    await signIn(page, 'admin');
    // 1. ↗ Holidays This Month
    const d = await openWidget(page, /Holidays This Month/i);
    // 2. Title and grid
    const text = (await d.innerText().catch(() => '')).replace(/\s+/g, ' ');
    const month = new Date().toLocaleString('en-GB', { month: 'long' });
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((x) => text.indexOf(x));
    // 3. Close
    await page.keyboard.press('Escape');
    actual(`Modal: "${text.slice(0, 160)}".`);
    expect(text).toMatch(/Holidays/);
    expect(text).toContain(month);
    expect(days.every((i) => i >= 0)).toBe(true);
    expect([...days].sort((a, b) => a - b)).toEqual(days);
  });

  test('E2E-DSH-019 Unapproved Leaves modal content @e2e @dashboard @prod-safe', async ({ page }) => {
    expected('Intended: only the unapproved leave records / dates of this year, matching Leave Status (OI-039). Currently one row per calendar date from 01-01-<year> (~365 rows) — record.');
    const dash = await signIn(page, 'admin');
    await dash.switchToAdminView.click(); await pause(page, 2000);
    // 1. ↗ Unapproved Leaves  2. Scroll the list
    const d = await openWidget(page, /Unapproved Leaves/i);
    const rows = await d.locator('tbody tr, li').count();
    await page.keyboard.press('Escape');
    const status = (await adminLeaveRowsAllStatuses(page)).filter((r) => /Unapproved/i.test(r) && r.includes(String(new Date().getFullYear()))).length;
    actual(`Modal rows ${rows}; Leave Status Unapproved rows this year ${status}.`);
    if (rows >= 300) failureType('Known defect', 'OI-039 / OUR-DB-03 one row per calendar date — still present');
    expect(rows).toBe(status);
  });

  test('E2E-DSH-020 Quick Links modal empty and filled; open / remove @e2e @dashboard @prod-safe', async ({ page }) => {
    expected('Empty: "There are no quick links."; after adding: "QA Auto Link" listed; record open / remove controls (OI-035).');
    const fresh = e2eLogin('NO_LINKS', 'needs a QA Auto user with no quick links');
    // 1. ↗ Quick Links (no links)
    await signInWith(page, fresh);
    let d = await openWidget(page, /Quick Links/i);
    const empty = await d.getByText('There are no quick links.').count();
    await page.keyboard.press('Escape');
    test.skip(env.isProduction, 'Production: read-only — the empty state was checked; adding a link is not done here.');
    // 2. Add "QA Auto Link" (as DSH-011) and open again
    const name = `QA Auto Link ${stamp()}`;
    await page.getByPlaceholder('Enter Name').fill(name);
    await page.getByPlaceholder('Enter Quick Links').fill('https://example.com/qa-auto');
    await page.getByPlaceholder('Enter Quick Links').locator('xpath=following::*[self::button or (self::div and contains(@class, "cursor-pointer"))][1]').click();
    await pause(page, 3000);
    test.info().annotations.push({ type: 'Created data', description: `Quick link ${name} for the E2E_NO_LINKS user` });
    d = await openWidget(page, /Quick Links/i);
    const listed = (await d.innerText()).includes(name);
    // 3. Open / remove controls
    const controls = await d.locator('a[href], button, svg.lucide-trash, svg.lucide-trash-2').count();
    await page.keyboard.press('Escape');
    actual(`Empty state ${empty > 0}; "${name}" listed ${listed}; controls in the modal ${controls} (OI-035).`);
    expect(empty).toBeGreaterThan(0);
    expect(listed).toBe(true);
  });

  test('E2E-DSH-021 WF-07 daily overview for an administrator @e2e @dashboard @prod-safe', async ({ page }) => {
    expected('All steps work; counts consistent with Leave Status (DSH-BR-003).');
    // 1. Log in → Dashboard
    const dash = await signIn(page, 'admin');
    // 2. Switch to Admin View
    await dash.switchToAdminView.click(); await pause(page, 2000);
    const u = (await widget(page, /Unapproved Leaves/i)).number || 0;
    // 3. ↗ Unapproved Leaves; go to Leave Status
    const d = await openWidget(page, /Unapproved Leaves/i);
    const opened = await d.isVisible().catch(() => false);
    await page.keyboard.press('Escape');
    const status = (await adminLeaveRowsAllStatuses(page)).filter((r) => /Unapproved/i.test(r) && r.includes(String(new Date().getFullYear()))).length;
    // 4. Back; Switch to User View
    await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {});
    await openMenu(page, null, 'Dashboard', '/app/dashboard');
    if (await dash.switchToAdminView.isVisible().catch(() => false)) await dash.switchToAdminView.click();
    await toUserView(page).click();
    const userView = await page.getByText(/Remaining Leave/i).first().isVisible({ timeout: 20_000 }).catch(() => false);
    actual(`Unapproved widget ${u}, modal opened ${opened}, Leave Status Unapproved this year ${status}; back to User View ${userView}.`);
    expect(opened).toBe(true);
    expect(userView).toBe(true);
    if (u !== status) failureType('Known defect', 'E2-A04 widget count differs from Leave Status');
    expect(u).toBe(status);
  });
});

/** Leave Status › Admin View with every status (Pending chip removed), optionally searched; returns row texts. */
async function adminLeaveRowsAllStatuses(page, search = '') {
  const ls = new LeaveStatusPage(page);
  await ls.open();
  await ls.switchToAdmin.click().catch(() => {});
  await pause(page, 2500);
  await page.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
  if (search) { await ls.search.fill(search); await ls.search.press('Enter'); }
  await pause(page, 3000);
  return (await tableRows(page)).filter((r) => !/No data/i.test(r));
}

/** True when the row's first dd/mm/yyyy (or dd-mm-yyyy) date is before today. */
function pastDateIn(row) {
  const m = row.match(/(\d{2})[/-](\d{2})[/-](\d{4})/);
  if (!m) return false;
  return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1])) < new Date(new Date().toDateString());
}

// ---------------- helpers that write in the QA Auto organisation (kept in this file) ----------------

/**
 * Sets a QA Auto employee's Date of Birth (Edit Employee). `value` = 'today' (today's day/month,
 * year kept) or a "dd/mm/yyyy" text to restore. Returns the original text shown before the change.
 */
async function setDateOfBirth(page, name, value) {
  const { pickDate } = require('../../utils/datePicker');
  const list = new EmployeeListPage(page);
  await list.open(); await list.searchFor(name);
  await list.openProfile(name);
  await pause(page, 4000);
  await page.getByRole('button', { name: /^Edit$/i }).first().click().catch(() => {});
  for (const tab of ['Basic', 'Personal']) {
    if (await page.getByText(/Date of Birth/i).first().isVisible().catch(() => false)) break;
    await page.getByRole('tab', { name: new RegExp(tab, 'i') }).click().catch(() => {});
    await pause(page, 1500);
  }
  const opener = page.getByText(/Date of Birth/i).first().locator('xpath=following::button[1]');
  const original = (await opener.innerText().catch(() => '')).trim();
  const [od, om, oy] = (original.match(/(\d{2})\/(\d{2})\/(\d{4})/) || [null, '01', '01', '1995']).slice(1).map(Number);
  const today = new Date();
  const target = value === 'today'
    ? new Date(oy || 1995, today.getMonth(), today.getDate())
    : (() => { const [d, m, y] = value.match(/(\d{2})\/(\d{2})\/(\d{4})/).slice(1).map(Number); return new Date(y, m - 1, d); })();
  await pickDate(page, opener, target);
  const msg = await clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Update|Save)$/i);
  test.info().annotations.push({ type: 'Created data', description: `Date of birth of ${name}: ${original || `${od}/${om}/${oy}`} → ${target.toDateString()} ("${msg || 'none'}")` });
  return original;
}

/** Organization › Holiday Policy › + Add: name, type, branch, date; returns the toast text. */
async function addHoliday(page, { name, type, branch, date }) {
  const { pickDate } = require('../../utils/datePicker');
  await page.getByRole('button', { name: /Add Holiday/i }).first().click();
  const d = dialog(page);
  await d.locator('input').first().fill(name);
  const combos = d.getByRole('combobox');
  for (let i = 0; i < await combos.count(); i++) {
    const c = combos.nth(i);
    await c.click().catch(() => {});
    const opts = page.locator('[cmdk-item], [role=option]');
    const want = (await opts.filter({ hasText: type }).count()) ? opts.filter({ hasText: type }) : opts.filter({ hasText: branch });
    await want.first().click().catch(() => {});
    await page.keyboard.press('Escape').catch(() => {});
  }
  await pickDate(page, d.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).first(), date).catch(() => {});
  return clickAndRead(d, /^(Add|Save|Create)$/i, 30_000);
}
