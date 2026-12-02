// ------------------------------------------------------------------
// SANITY — 20. Role-based access (SAN-RBA-001…004), approved 28-Nov-2026. Added, not yet run.
// RBA-003 is manual until a Reporting Manager login exists. RBA-004 needs the new sign-up account + yes.
// ------------------------------------------------------------------
const { test, expect, expected, actual, signIn, openMenu, tableRows, needsYes, manualOnly } = require('../../utils/sanity');
const { needEmployee } = require('../../config/environments');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

// The Run-as employee's name (no fallback to anyone's name): a test that needs it skips as a test-data issue when it is missing.
const NAME = () => needEmployee('NAME', 'its own rows are found by it');

test.describe('Sanity › Role-based access', () => {

  test('SAN-RBA-001 Employee cannot open Organization pages @sanity @access @negative @prod-safe', async ({ page }) => {
    expected('Branches and Attendance Policy denied or hidden for an Employee.');
    await signIn(page, 'employee');
    const results = [];
    for (const route of ['/app/organization/branches', '/app/organization/attendancepolicy']) {
      await page.goto(route, { waitUntil: 'domcontentloaded' }); await pause(page, 4000);
      const blocked = !page.url().includes(route) || await page.getByText(/denied|not authori|Oops|permission|doesn't exist/i).count() > 0 || !(await page.getByRole('button', { name: /Add/i }).count());
      results.push(`${route}: ${blocked ? 'blocked' : 'OPEN'}`);
    }
    actual(results.join('; '));
    for (const r of results) expect(r).toMatch(/blocked/);
  });

  test('SAN-RBA-002 Employee sees only own records @sanity @access @prod-safe', async ({ page }) => {
    expected('Leave Status shows only the employee\'s rows; no Admin View toggle.');
    await signIn(page, 'employee');
    await openMenu(page, 'Leave', 'Leave Status', '/app/leave/leavestatus');
    const rows = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    const others = rows.filter((r) => !r.includes(NAME()));
    const toggle = await page.getByRole('button', { name: /Switch to Admin View/i }).count();
    actual(`${rows.length} rows; other people's rows ${others.length}; Admin View toggle ${toggle ? 'SHOWN' : 'not shown'}.`);
    expect(others).toEqual([]);
    expect(toggle).toBe(0);
  });

  test('SAN-RBA-003 Reporting Manager sees team only @sanity @access @prod-safe', async () => {
    test.skip(true, 'Test data: no Reporting Manager login exists yet (set one up to run this case).');
  });

  test('SAN-RBA-004 Admin without employee record @sanity @access @negative', async ({ page }) => {
    needsYes('SAN-RBA-004', 'needs the brand-new sign-up account (SANITY_SIGNUP_USER / _PASSWORD) — same check as SAN-AT-004');
    test.skip(!process.env.SANITY_SIGNUP_USER, 'Test-data issue: SANITY_SIGNUP_USER not set.');
    expected('"Unable to identify employee" on Check-In (by design).');
    const { LoginPage } = require('../../pages/LoginPage');
    const login = new LoginPage(page); await login.open();
    await login.login(process.env.SANITY_SIGNUP_USER, process.env.SANITY_SIGNUP_PASSWORD);
    await pause(page, 5000);
    await page.goto('/app/attendance/checkin', { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
    const text = await page.locator('body').innerText();
    actual(`Message: ${(text.match(/Unable to identify[^\n]*/) || ['none'])[0]}; address ${new URL(page.url()).pathname}`);
    expect(text).toMatch(/Unable to identify employee|Complete your profile/i);
  });
});
