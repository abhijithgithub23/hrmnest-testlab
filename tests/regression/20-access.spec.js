// ------------------------------------------------------------------
// REGRESSION — 20. Role-based access (REG-RBA-001…009), approved 28-Nov-2026.
// Source: Regression_Test_Cases_v0.1.md § 20 (parts A + B). Added, not yet run.
// Read-only probes. No Reporting Manager, supervisor or candidate login exists yet, so those
// cases are skipped as test data. Owner = HR = Admin today (one role): HR / Owner cases record
// only — no finding on their sameness.
// ------------------------------------------------------------------
const { test, expect, expected, actual, signIn, startToasts, toastTexts } = require('../../utils/sanity');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { LoginPage } = require('../../pages/LoginPage');
const { orgName } = require('../../config/environments');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

// ---------------- helpers for this file ----------------

const ROLES = '/app/organization/rolesandpermissions';

/** Visits a route; true when it is blocked (redirected, denied or 404). */
async function blocked(page, route) {
  await page.goto(route, { waitUntil: 'domcontentloaded' }); await pause(page, 4000);
  return !page.url().includes(route) || await page.getByText(/denied|not authori|Oops|permission|doesn't exist|404/i).count() > 0;
}

/** Sidebar entries of the signed-in user (groups expanded). */
async function sidebar(page) {
  const nav = page.locator('nav, aside').first();
  for (const b of await nav.getByRole('button').all()) await b.click().catch(() => {});
  await page.waitForTimeout(800);
  return [...new Set((await nav.getByRole('link').allInnerTexts()).map((s) => s.trim()).filter(Boolean))];
}

test.describe('Regression › Role-based access', () => {
  test.slow();

  // ---------------- A. Functional regression ----------------

  test('REG-RBA-001 Reporting Manager cannot reach R&P or Add Role @regression @access @negative @prod-safe', async () => {
    test.skip(true, 'Test data: no Reporting Manager login exists yet.');
  });

  test('REG-RBA-002 Employee cannot reach R&P or Add Role @regression @access @negative @prod-safe', async ({ page }) => {
    expected('As an employee, Roles & Permissions is denied or redirected and no Add Role is offered.');
    await signIn(page, 'employee');
    const isBlocked = await blocked(page, ROLES);
    const addRole = await page.getByRole('button', { name: /Add Role/i }).count();
    actual(`Roles & Permissions for the employee: ${isBlocked ? 'blocked' : 'OPEN'}; Add Role button ${addRole ? 'SHOWN' : 'not shown'}.`);
    expect(isBlocked).toBe(true);
    expect(addRole).toBe(0);
  });

  test('REG-RBA-003 HR cannot reach R&P @regression @access @negative @prod-safe', async () => {
    test.skip(true, 'Not applicable today: Owner = HR = Admin (one role, by design). Re-run when the roles are split.');
  });

  test('REG-RBA-004 Admin and Owner menus @regression @access @prod-safe', async ({ page }) => {
    expected('Admin and Owner menus are the same today by design (recorded; no finding on the sameness).');
    await signIn(page, 'admin');
    const admin = await sidebar(page);
    await signIn(page, 'qaAdmin');
    const owner = await sidebar(page);
    const onlyAdmin = admin.filter((x) => !owner.includes(x));
    const onlyOwner = owner.filter((x) => !admin.includes(x));
    actual(`Admin (${orgName()}) ${admin.length} entries; Owner (QA Auto sign-up) ${owner.length}; only Admin: ${onlyAdmin.join(', ') || 'none'}; only Owner: ${onlyOwner.join(', ') || 'none'}. (Different organisations: module differences are recorded only.)`);
    test.info().annotations.push({ type: 'Note', description: 'Owner = HR = Admin today — differences are for the tester, not a finding.' });
    expect(admin.length).toBeGreaterThan(0);
    expect(owner.length).toBeGreaterThan(0);
  });

  test('REG-RBA-005 Re-enabled employee keeps role scope @regression @access', async ({ page }) => {
    expected('A QA employee with a custom role, disabled then re-enabled, logs in with the same permissions as before — nothing broader.');
    test.skip(!process.env.QA_ROLE_USER || !process.env.QA_ROLE_PASSWORD || !process.env.QA_ROLE_NAME, 'Test data: QA_ROLE_USER / QA_ROLE_PASSWORD / QA_ROLE_NAME (QA Auto test employee with a custom role) not set.');
    const loginAsRoleUser = async () => {
      await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {});
      await page.context().clearCookies();
      const login = new LoginPage(page); await login.open();
      await login.login(process.env.QA_ROLE_USER, process.env.QA_ROLE_PASSWORD);
      await pause(page, 6000);
      return sidebar(page);
    };
    const before = await loginAsRoleUser();
    await signIn(page, 'qaAdmin');
    const list = new EmployeeListPage(page);
    const name = process.env.QA_ROLE_NAME;
    await list.open(); await list.searchFor(name);
    let mark = await startToasts(page);
    await list.entry(name).locator('xpath=ancestor::div[3]').getByRole('switch').first().click();
    await page.getByRole('button', { name: /^(Yes|Confirm|Disable)$/ }).first().click().catch(() => {});
    const off = await toastTexts(page, mark, 15_000);
    await list.open(); await page.getByText('Disabled', { exact: true }).first().click(); await list.searchFor(name);
    mark = await startToasts(page);
    await list.entry(name).locator('xpath=ancestor::div[3]').getByRole('switch').first().click();
    await page.getByRole('button', { name: /^(Yes|Confirm|Enable)$/ }).first().click().catch(() => {});
    const on = await toastTexts(page, mark, 15_000);
    const after = await loginAsRoleUser();
    const broader = after.filter((x) => !before.includes(x));
    actual(`Disable "${off || 'none'}", enable "${on || 'none'}"; menu before ${before.length} entries, after ${after.length}; new entries: ${broader.join(', ') || 'none'}.`);
    expect(broader).toEqual([]);
    expect(after.length).toBe(before.length);
  });

  test('REG-RBA-006 Supervisor sees subordinate data only, by URL too @regression @access @negative @prod-safe', async () => {
    test.skip(true, 'Test data: no supervisor login exists yet.');
  });

  // ---------------- B. Defect / finding retests ----------------

  test('REG-RBA-007 Reporting Manager denied Roles & Permissions and Time Machine (VX-03, D-31, ADO 9954) @regression @access @negative @prod-safe', async () => {
    test.skip(true, 'Test data: no Reporting Manager login exists yet (HR variant = Admin today).');
  });

  test('REG-RBA-008 Candidate role cannot add/edit Employee profiles (X2-HELD-14) @regression @access @negative @prod-safe', async () => {
    test.skip(true, 'Test data: no QA candidate login exists yet.');
  });

  test('REG-RBA-009 Reporting Manager can approve a subordinate\'s leave (X2-HELD-09) @regression @access @prod-safe', async () => {
    test.skip(true, 'Test data: no Reporting Manager login exists yet.');
  });
});
