// ------------------------------------------------------------------
// REGRESSION — 2. Dashboard (REG-DSH-001…009), approved 28-Nov-2026.
// Source: Obsidian/Automation/TestCases/Regression/Regression_Test_Cases_v0.1.md §2 (parts A + B).
// Added 28-Nov, not yet run (tester: "add only").
// Leave-side widgets use your organisation (Admin login) and the Run-as employee (Employee login); employee-list widgets use QA Auto.
// Defect retests assert the CORRECT behaviour and mark "Known defect" when it is still there.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, tableRows, stamp } = require('../../utils/sanity');
const { LeaveStatusPage } = require('../../pages/LeavePages');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { accounts } = require('../../config/environments');
const { listFormat } = require('../../utils/datePicker');
const { pause, waitOrGiveUp } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

/** Text and first number inside a widget whose title matches (same idea as the sanity Dashboard spec). */
async function widget(page, title) {
  const box = page.getByText(title).first().locator('xpath=ancestor::div[2]');
  const text = (await box.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  const after = text.replace(title, '');
  return { box, text, number: Number((after.match(/\d+(\.\d+)?/) || [NaN])[0]) };
}

/** Sum of the "Balance" column (days) on Leave › Leave Balance, plus the hours column when there is one. */
async function leaveBalanceTotals(page) {
  await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
  await waitOrGiveUp(page.locator('tbody tr').first(), 60_000);
  const headers = (await page.locator('thead th').allInnerTexts()).map((h) => h.trim());
  const col = (re) => headers.findIndex((h) => re.test(h));
  const sumOf = async (i) => (i < 0 ? 0 : (await page.locator('tbody tr').evaluateAll((rs, i) => rs.map((r) => Number(((r.querySelectorAll('td')[i] || {}).innerText || '').replace(/[^\d.]/g, '')) || 0), i)).reduce((a, b) => a + b, 0));
  const days = await sumOf(col(/^Balance$/i) >= 0 ? col(/^Balance$/i) : col(/Balance.*day/i));
  const hoursCol = col(/hour/i);
  return { headers, days, hours: await sumOf(hoursCol), hasHours: hoursCol >= 0 };
}

/** Admin › Leave Status › Admin View with every status (the Pending chip removed), searched for a text. */
async function adminLeaveRows(page, search = '') {
  const ls = new LeaveStatusPage(page);
  await ls.open();
  await ls.switchToAdmin.click();
  await pause(page, 2500);
  await page.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
  if (search) { await ls.search.fill(search); await ls.search.press('Enter'); }
  await pause(page, 3000);
  return (await tableRows(page)).filter((r) => !/No data/i.test(r));
}

test.describe('Regression › Dashboard', () => {
  test.slow();

  // ---------------- A. Functional regression ----------------

  test('REG-DSH-001 Remaining Leave for a days-only employee is one plain number @regression @dashboard @prod-safe', async ({ page }) => {
    expected('One number = Σ days balances; no "· h", no separator');
    await signIn(page, 'employee');
    const w = await widget(page, /Remaining Leave/i);
    const lb = await leaveBalanceTotals(page);
    test.skip(lb.hasHours && lb.hours > 0, 'Test data: this employee has hours balances (days + hours) — covered by REG-DSH-002.');
    actual(`Widget "${w.text.slice(0, 80)}"; Σ days balances on Leave Balance = ${lb.days}.`);
    expect(w.text, 'no hours part or separator').not.toMatch(/·|\d\s*h\b/);
    expect(w.number).toBe(lb.days);
  });

  test('REG-DSH-002 Remaining Leave for a days + hours employee keeps them apart @regression @dashboard @prod-safe', async ({ page }) => {
    test.skip(!process.env.REG_RIGB_USER || !process.env.REG_RIGB_PASSWORD, 'Test data: needs the Rig B subject login (days + hours balances) in .env (REG_RIGB_USER / REG_RIGB_PASSWORD).');
    expected('"days · hours h" e.g. 16 · 56 h; both parts equal Leave Balance');
    const login = new LoginPage(page);
    await login.open();
    await login.login(process.env.REG_RIGB_USER, process.env.REG_RIGB_PASSWORD);
    await new DashboardPage(page).waitUntilLoaded();
    const w = await widget(page, /Remaining Leave/i);
    const m = w.text.match(/(\d+(?:\.\d+)?)\s*·\s*(\d+(?:\.\d+)?)\s*h/);
    const lb = await leaveBalanceTotals(page);
    actual(`Widget "${w.text.slice(0, 80)}"; Leave Balance days ${lb.days}, hours ${lb.hours}.`);
    expect(m, 'format "days · hours h"').not.toBeNull();
    expect(Number(m[1])).toBe(lb.days);
    expect(Number(m[2])).toBe(lb.hours);
    test.info().annotations.push({ type: 'Manual step', description: 'Re-check after the leave cases of the run (same comparison).' });
  });

  test('REG-DSH-003 Employees on Leave Today counts only approved leave for today @regression @dashboard', async ({ page }) => {
    expected('Count = approved leaves today; pending and cancelled excluded');
    // Creating three QA leaves for today needs three employee logins (only the Run-as employee exists), so the
    // rule is checked on today's real records: widget count vs Approved rows dated today.
    test.info().annotations.push({ type: 'Note', description: 'Approved/pending/cancelled leaves for today are not created (one employee login only); the count rule is checked on today\'s records.' });
    const dash = await signIn(page, 'admin');
    await dash.switchToAdminView.click();
    const w = await widget(page, /on Leave/i);
    const today = listFormat(new Date());
    const rows = (await adminLeaveRows(page)).filter((r) => r.includes(today));
    const approved = rows.filter((r) => /Approved/i.test(r) && !/Unapproved/i.test(r));
    const others = rows.length - approved.length;
    actual(`Widget "${w.text.slice(0, 60)}"; Leave Status rows for today: ${rows.length} (Approved ${approved.length}, other statuses ${others}).`);
    expect(w.number || 0).toBe(approved.length);
  });

  test('REG-DSH-004 Holidays This Month is branch-scoped @regression @dashboard', async () => {
    expected('Shown only to the QA UK employee; count matches each branch\'s policy');
    test.skip(true, 'Test data: needs employee logins on QA UK and on a second (non-QA) branch (REG_QA_UK_EMP_* / REG_OTHER_BRANCH_EMP_*), which do not exist yet.');
  });

  test('REG-DSH-005 Quick links are per user and persist @regression @dashboard', async ({ page }) => {
    expected('Changes persist for admin; the employee does not see admin\'s links');
    const dash = await signIn(page, 'admin');
    const name = `QA Auto RegLink ${stamp()}`;
    const quick = () => page.getByText(/Quick Links/i).first().locator('xpath=ancestor::div[3]');
    // Step 1: admin adds a quick link
    await quick().locator('input').nth(0).fill(name);
    await quick().locator('input').nth(1).fill('https://example.com');
    await quick().locator('button').last().click();
    await pause(page, 3000);
    test.info().annotations.push({ type: 'Created data', description: `Quick Link ${name} on the admin dashboard (deleted at the end)` });
    // Step 2: log out / in — still there
    await dash.logout(accounts.admin.username);
    await page.waitForFunction(() => localStorage.getItem('api-key') === null, null, { timeout: 60_000 }).catch(() => {});
    await signIn(page, 'admin');
    const afterRelogin = await page.getByText(name).first().isVisible({ timeout: 30_000 }).catch(() => false);
    // Step 3: the employee does not see it
    await signIn(page, 'employee');
    await pause(page, 4000);
    const employeeSees = await page.getByText(name).count();
    // Step 4: admin deletes it
    await signIn(page, 'admin');
    const row = page.getByText(name).first().locator('xpath=ancestor::*[self::li or self::div][1]');
    await row.hover().catch(() => {});
    await row.locator('button, svg').last().click().catch(() => {});
    await page.getByRole('button', { name: /^(Yes|Confirm|Delete)$/ }).last().click().catch(() => {});
    await pause(page, 3000);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await pause(page, 5000);
    const stillThere = await page.getByText(name).count();
    actual(`After re-login admin sees the link: ${afterRelogin ? 'yes' : 'NO'}; employee sees it: ${employeeSees ? 'YES' : 'no'}; after delete still listed: ${stillThere ? 'YES' : 'no'}. (Edit step: not automated — the edit control is not documented.)`);
    expect(afterRelogin).toBe(true);
    expect(employeeSees).toBe(0);
    expect(stillThere).toBe(0);
  });

  // ---------------- B. Defect / finding retests ----------------

  test('REG-DSH-006 Unapproved Leaves widget equals Leave Status Unapproved count (PRD-0013) @regression @dashboard @prod-safe', async ({ page }) => {
    expected('Counts equal (N124)');
    const dash = await signIn(page, 'admin');
    await dash.switchToAdminView.click();
    const w = await widget(page, /Unapproved/i);
    const year = String(new Date().getFullYear());
    const rows = (await adminLeaveRows(page)).filter((r) => /Unapproved/i.test(r) && r.includes(year));
    actual(`Widget "${w.text.slice(0, 60)}" (number ${w.number}); Leave Status Unapproved rows this year: ${rows.length}.`);
    if ((w.number || 0) !== rows.length) failureType('Known defect', 'PRD-0013 / ADO 4787 still present');
    expect(w.number || 0).toBe(rows.length);
  });

  test('REG-DSH-007 Unapproved Leaves modal lists only real Unapproved days (OUR-DB-03) @regression @dashboard @prod-safe', async ({ page }) => {
    expected('Only real Unapproved days');
    const dash = await signIn(page, 'admin');
    await dash.switchToAdminView.click();
    const w = await widget(page, /Unapproved/i);
    // Open the widget's modal
    await w.box.getByRole('button').first().click().catch(() => w.box.click());
    const modal = page.locator('[role=dialog]').last();
    await modal.waitFor({ timeout: 30_000 });
    await pause(page, 3000);
    const rows = await modal.locator('tbody tr, li').count();
    await page.keyboard.press('Escape');
    actual(`Modal rows: ${rows}; widget number: ${w.number}.`);
    if (rows >= 365) failureType('Known defect', 'OUR-DB-03 still present');
    expect(rows).toBeLessThan(365);
    expect(rows).toBe(w.number || 0);
  });

  test('REG-DSH-008 Employees Directory hides a disabled employee (MON-0014) @regression @dashboard @prod-safe', async ({ page }) => {
    expected('Disabled employee hidden (rule to confirm)');
    await signIn(page, 'qaAdmin');
    // A disabled QA employee's name from Employee Profile › Disabled
    const { EmployeeListPage } = require('../../pages/EmployeeListPage');
    const list = new EmployeeListPage(page);
    await list.open();
    await page.getByText('Disabled', { exact: true }).first().click();
    await pause(page, 3000);
    const disabled = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).match(/QA Auto[^\n]*/);
    test.skip(!disabled, 'Test data: no disabled QA Auto employee in the QA organisation.');
    const name = disabled[0].trim();
    // Dashboard › Employees Directory
    await page.goto('/app/dashboard', { waitUntil: 'domcontentloaded' });
    await new DashboardPage(page).waitUntilLoaded();
    const dir = page.getByText(/Employees Directory/i).first().locator('xpath=ancestor::div[3]');
    await dir.scrollIntoViewIfNeeded();
    const search = dir.getByPlaceholder(/Search/i).first();
    if (await search.isVisible().catch(() => false)) { await search.fill(name); await pause(page, 2500); }
    const listed = (await dir.innerText()).includes(name);
    actual(`Disabled employee "${name}" listed in Employees Directory: ${listed ? 'YES' : 'no'}.`);
    if (listed) failureType('Known defect', 'MON-0014 still present');
    expect(listed).toBe(false);
  });

  test('REG-DSH-009 Holiday date in Dashboard modal equals Holiday Policy list (OUR-HP-01) @regression @dashboard @prod-safe', async ({ page }) => {
    expected('Same date');
    await signIn(page, 'admin');
    // Dashboard › Holidays modal: first holiday name + date
    const w = await widget(page, /Holidays/i);
    await w.box.getByRole('button').first().click().catch(() => w.box.click());
    const modal = page.locator('[role=dialog]').last();
    const opened = await modal.waitFor({ timeout: 20_000 }).then(() => true).catch(() => false);
    const first = ((opened ? await modal.innerText() : w.text).split('\n').map((s) => s.trim()).filter(Boolean));
    await page.keyboard.press('Escape');
    const dateRe = /\b(\d{1,2}[ /-]\w{2,9}[ /-]\d{2,4}|\w{3} \w{3} \d{2} \d{4}|\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4})\b/;
    const idx = first.findIndex((l) => dateRe.test(l));
    test.skip(idx < 0, 'Test data: no holiday listed on the dashboard this month.');
    const dashDate = first[idx].match(dateRe)[0];
    const holidayName = first.slice(Math.max(0, idx - 2), idx + 2).find((l) => !dateRe.test(l) && !/Holiday/i.test(l)) || '';
    // Organization › Holiday Policy: same holiday's date
    await openMenu(page, 'Organization', 'Holiday Policy', '/app/organization/holidaypolicy');
    const row = (await tableRows(page)).find((r) => holidayName && r.includes(holidayName)) || '';
    const policyDate = new Date((row.match(dateRe) || [''])[0]);
    actual(`Dashboard: "${holidayName}" on ${dashDate}; Holiday Policy row: ${row || 'not found'}.`);
    expect(row, 'holiday found in Holiday Policy').not.toBe('');
    const same = new Date(dashDate).toDateString() === policyDate.toDateString();
    if (!same) failureType('Known defect', 'OUR-HP-01 still present');
    expect(same).toBe(true);
  });
});
