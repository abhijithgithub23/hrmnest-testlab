// ------------------------------------------------------------------
// SANITY — 1. Login / Session (SAN-AUTH-001…009), approved 28-Nov-2026.
// Added 28-Nov, not yet run (tester: "no need to run, just add").
// Invalid-login check uses an unregistered e-mail; Forgot password is opened, never submitted.
// AUTH-008/009 need a brand-new sign-up account (SANITY_SIGNUP_USER/_PASSWORD) and the tester's yes.
// ------------------------------------------------------------------
const { test, expect, expected, actual, signIn, seeTexts, needsYes } = require('../../utils/sanity');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { accounts } = require('../../config/environments');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { LOGIN_CALL } = require('../../utils/api');
const { startToastLog, expectMessage } = require('../../utils/toasts');

test.describe('Sanity › Login / Session', () => {

  test('SAN-AUTH-001 Valid Admin login lands on Dashboard @sanity @login @prod-safe', async ({ page }) => {
    expected('Dashboard; user name and e-mail top-right; build number bottom-left (recorded).');
    const dash = await signIn(page, 'admin');
    await expect(page).toHaveURL(/\/app\/dashboard/);
    await expect(dash.signedInEmail(accounts.admin.username)).toBeVisible();
    actual(`Dashboard opened; build ${await dash.readBuildNumber()}.`);
  });

  test('SAN-AUTH-002 Wrong credentials refused (unregistered e-mail) @sanity @login @negative @prod-safe', async ({ page }) => {
    expected('Error shown; stays on Login; no session.');
    const login = new LoginPage(page);
    await login.open();
    const mark = await startToastLog(page);   // the toast lasts seconds: keep every toast from the click on (3-Dec-2026)
    await login.login('qa.auto.sanity.nouser@example.com', 'NotARealPassword1');
    const err = await expectMessage(page, mark, /Invalid User Credentials|Login Failed|not found|invalid/i, { waitMs: 30_000, inline: true, what: 'an error message' });
    await expect(page).not.toHaveURL(/dashboard/);
    expect(await page.evaluate(() => localStorage.getItem('api-key'))).toBeNull();
    actual(`Message "${err}"; still on Login; no session key.`);
  });

  test('SAN-AUTH-003 Blank username/password blocked @sanity @login @negative @prod-safe', async ({ page }) => {
    expected('Required marks; no /v4/login request sent.');
    const login = new LoginPage(page);
    await login.open();
    let sent = false;
    page.on('request', (r) => { if (LOGIN_CALL.test(r.url())) sent = true; });   // US13 /v4/login, US3 /api/auth/login
    await login.usernameInput.fill(''); await login.passwordInput.fill('');
    await login.loginButton.click();
    await pause(page, 3000);
    await expect(login.usernameInput).toBeVisible();
    actual(`Stayed on Login; login request sent: ${sent ? 'YES' : 'no'}.`);
    expect(sent, 'no login request with empty fields').toBe(false);
  });

  test('SAN-AUTH-004 Password visibility toggle @sanity @login @prod-safe', async ({ page }) => {
    expected('Password shown after the eye; hidden after a second click.');
    const login = new LoginPage(page);
    await login.open();
    await login.passwordInput.fill('ShowMe123');
    await expect(login.passwordInput).toHaveAttribute('type', 'password');
    await login.eyeIcon().click();
    await expect(login.passwordInput).toHaveAttribute('type', 'text');
    await login.eyeIcon().click();
    await expect(login.passwordInput).toHaveAttribute('type', 'password');
    actual('Masked → shown → masked.');
  });

  test('SAN-AUTH-005 Forgot password opens recovery (never submitted) @sanity @login @prod-safe', async ({ page }) => {
    expected('Recovery page opens; fields recorded; nothing submitted (no security mail).');
    const login = new LoginPage(page);
    await login.open();
    await login.forgotPasswordLink.click();
    await pause(page, 3000);
    const fields = await page.locator('input').evaluateAll((i) => i.map((x) => x.placeholder || x.name || x.type));
    const buttons = await page.getByRole('button').allInnerTexts();
    actual(`Address ${page.url()}; inputs: ${fields.join(', ') || 'none'}; buttons: ${buttons.map((b) => b.trim()).filter(Boolean).join(', ')}. Not submitted.`);
    expect(fields.length, 'recovery form shown').toBeGreaterThan(0);
  });

  test('SAN-AUTH-006 Logout ends the session @sanity @login @prod-safe', async ({ page }) => {
    expected('After Log out, /app/leave/leavestatus shows Login, not the module.');
    const dash = await signIn(page, 'admin');
    await dash.logout(accounts.admin.username);
    await page.waitForFunction(() => localStorage.getItem('api-key') === null, null, { timeout: 60_000 });
    await page.goto('/app/leave/leavestatus', { waitUntil: 'domcontentloaded' });
    await expect(new LoginPage(page).usernameInput).toBeVisible({ timeout: 60_000 });
    actual('Signed out; the module address showed Login.');
  });

  test('SAN-AUTH-007 Refresh keeps the session @sanity @login @prod-safe', async ({ page }) => {
    expected('After F5 still signed in on the same page.');
    await signIn(page, 'admin');
    const before = page.url();
    await page.reload({ waitUntil: 'domcontentloaded' });
    await new DashboardPage(page).waitUntilLoaded();
    await expect(page).toHaveURL(before);
    actual(`Still signed in on ${page.url()}.`);
  });

  test('SAN-AUTH-008 User without employee record is locked to Complete Profile @sanity @login @negative', async ({ page }) => {
    needsYes('SAN-AUTH-008', 'needs a brand-new sign-up account (SANITY_SIGNUP_USER / _PASSWORD)');
    test.skip(!process.env.SANITY_SIGNUP_USER || !process.env.SANITY_SIGNUP_PASSWORD, 'Test-data issue: SANITY_SIGNUP_USER / _PASSWORD not set.');
    expected('Banner "Complete your profile to continue"; /app/dashboard and /app/attendance/status both go to /app/completeprofile/addemployee.');
    const login = new LoginPage(page);
    await login.open();
    await login.login(process.env.SANITY_SIGNUP_USER, process.env.SANITY_SIGNUP_PASSWORD);
    await expect(page.getByText(/Complete your profile to continue/i).first()).toBeVisible({ timeout: 120_000 });
    const landed = [];
    for (const route of ['/app/dashboard', '/app/attendance/status']) {
      await page.goto(route, { waitUntil: 'domcontentloaded' }); await pause(page, 3000);
      landed.push(`${route} → ${new URL(page.url()).pathname}`);
    }
    actual(landed.join('; '));
    for (const l of landed) expect(l).toMatch(/completeprofile/);
  });

  test('SAN-AUTH-009 Guard lifts after Basic profile saved @sanity @login', async ({ page }) => {
    needsYes('SAN-AUTH-009', 'saves the profile of the brand-new sign-up account from AUTH-008');
    test.skip(!process.env.SANITY_SIGNUP_USER || !process.env.SANITY_SIGNUP_PASSWORD, 'Test-data issue: SANITY_SIGNUP_USER / _PASSWORD not set.');
    expected('"Employee Added Successfully"; Active Employees; full sidebar.');
    const login = new LoginPage(page);
    await login.open();
    await login.login(process.env.SANITY_SIGNUP_USER, process.env.SANITY_SIGNUP_PASSWORD);
    await expect(page.getByText(/Complete your profile to continue/i).first()).toBeVisible({ timeout: 120_000 });
    // The Basic tab is filled with the organisation's own masters (first option of each list)
    const { AddEmployeePage } = require('../../pages/AddEmployeePage');
    const form = new AddEmployeePage(page);
    for (const label of ['Job Type', 'Title', 'Branch', 'Designation', 'Department', 'Work Permit']) await form.chooseFirst(label).catch(() => {});
    await form.acceptAutoGeneratedId().catch(() => {});
    if (!(await form.firstName.inputValue())) await form.firstName.fill('QA');
    if (!(await form.lastName.inputValue())) await form.lastName.fill('Auto Owner');
    await form.pickDate('Date of Join', { day: new Date().getDate() }).catch(() => {});
    await form.pickDate('Confirmation Date', { monthsAhead: 3, day: 15 }).catch(() => {});
    await form.tickSupervisorNotApplicable().catch(() => {});
    const mark = await startToastLog(page);   // the save can take a minute; the toast lasts seconds (3-Dec-2026)
    await form.save();
    await expectMessage(page, mark, /Employee Added Successfully/i, { waitMs: 120_000, what: 'the toast "Employee Added Successfully"' });
    await seeTexts(page, ['Organization', 'Leave', 'Attendance']);
    actual(`Profile saved; now on ${page.url()}; full sidebar shown.`);
  });
});
