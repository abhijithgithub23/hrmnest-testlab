// ------------------------------------------------------------------
// SMOKE — Login (approved 27-Nov-2026, Smoke_Test_Cases_v0.1.md §2)
// Each test follows the manual test case steps in the same order.
// ------------------------------------------------------------------
const { test, expect } = require('../../utils/fixtures');   // includes the app-file cache
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { accounts, hasAccount } = require('../../config/environments');
const { expected, actual, build } = require('../../utils/testCase');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { startToastLog, expectMessage } = require('../../utils/toasts');

test.describe('Smoke › Login', () => {

  test('SMK-LGN-01 Admin signs in with valid credentials @smoke @login @prod-safe', async ({ page }) => {
    expected('Dashboard opens (/app/dashboard); name and e-mail top-right; Build Number bottom-left; Switch to Admin View visible; sidebar shows Organization.');
    const loginPage = new LoginPage(page);
    const dashboard = new DashboardPage(page);

    // Step 1: open the login page
    await loginPage.open();
    // Steps 2–3: enter the Admin username and password, click Login
    await loginPage.login(accounts.admin.username, accounts.admin.password);

    // Expected: Dashboard with build number, e-mail, admin switch and Organization menu
    await dashboard.waitUntilLoaded();
    await expect(page).toHaveURL(/\/app\/dashboard/);
    const buildNumber = await dashboard.readBuildNumber();
    build(buildNumber);
    await expect(dashboard.signedInEmail(accounts.admin.username)).toBeVisible();
    await expect(dashboard.switchToAdminView).toBeVisible();
    await expect(dashboard.sidebarItem('Organization')).toBeVisible();
    actual(`Dashboard opened; build ${buildNumber}; e-mail shown; Switch to Admin View and Organization visible.`);
  });

  test('SMK-LGN-02 Employee signs in and gets the employee dashboard @smoke @login @prod-safe', async ({ page }) => {
    test.skip(!hasAccount('EMPLOYEE'), 'Test-data issue: no employee account in .env for this server yet.');
    expected('Dashboard (User View) opens; NO Switch to Admin View; NO Organization in the sidebar; Leave, Attendance and Shifts shown.');
    const loginPage = new LoginPage(page);
    const dashboard = new DashboardPage(page);

    await loginPage.open();
    await loginPage.login(accounts.employee.username, accounts.employee.password);

    await dashboard.waitUntilLoaded();
    build(await dashboard.readBuildNumber().catch(() => 'not read'));
    await expect(dashboard.signedInEmail(accounts.employee.username)).toBeVisible();
    await expect(dashboard.switchToAdminView).toHaveCount(0);
    await expect(dashboard.sidebarItem('Organization')).toHaveCount(0);
    for (const menu of ['Leave', 'Attendance', 'Shifts']) {
      await expect(dashboard.sidebarItem(menu)).toBeVisible();
    }
    actual('Employee Dashboard opened without admin switch or Organization; Leave, Attendance, Shifts visible.');
  });

  test('SMK-LGN-03 Sign-in with an unregistered e-mail is refused @smoke @login @negative @prod-safe', async ({ page }) => {
    expected('Red toast "Login Failed" / "Invalid User Credentials"; page stays on Login; no Dashboard.');
    const loginPage = new LoginPage(page);

    await loginPage.open();
    // The toast lasts a few seconds: record every toast from before the click (3-Dec-2026: on US3 3.10.5 it was gone
    // before the old getByText check looked, and the run called it an automation failure)
    const mark = await startToastLog(page);
    // A made-up address: no real account's failed-login counter is touched
    await loginPage.login('qa.auto.nouser@example.com', 'NotARealPassword1');

    // A different wording (US3 3.10.x: "Error — Invalid username or password") fails as an application finding to confirm
    const toast = await expectMessage(page, mark, /Invalid User Credentials|Login Failed/i, { what: 'the refusal toast "Login Failed" / "Invalid User Credentials"' });
    await expect(page).not.toHaveURL(/\/app\/dashboard/);
    await expect(loginPage.usernameInput).toBeVisible();
    actual(`Toast shown: "${toast}"; still on Login.`);
  });

  test('SMK-LGN-04 Login with empty fields is blocked @smoke @login @negative @prod-safe', async ({ page }) => {
    expected('Both fields marked (red outline and red "!"); no message text; page stays on Login.');
    const loginPage = new LoginPage(page);

    await loginPage.open();
    await loginPage.usernameInput.fill('');
    await loginPage.passwordInput.fill('');
    await loginPage.loginButton.click();

    // The page must not move away from Login
    await pause(page, 2000);
    await expect(page).not.toHaveURL(/\/app\/dashboard/);
    await expect(loginPage.usernameInput).toBeVisible();

    // Visual marking: record the border colour of the Username box (red = rgb with high red value)
    const border = await loginPage.usernameInput.evaluate((el) => {
      const box = el.closest('div');
      return getComputedStyle(el).borderColor + ' / ' + (box ? getComputedStyle(box).borderColor : '');
    });
    actual(`Stayed on Login. Username border colour: ${border}.`);
  });

  test('SMK-LGN-05 Log out ends the session @smoke @login @prod-safe', async ({ page }) => {
    expected('After Log out the Login page shows (no confirmation); opening /app/leave/leavestatus shows Login, not Leave Status.');
    const loginPage = new LoginPage(page);
    const dashboard = new DashboardPage(page);

    await loginPage.open();
    await loginPage.login(accounts.admin.username, accounts.admin.password);
    await dashboard.waitUntilLoaded();

    // Steps 1–2: avatar menu → Log out
    await dashboard.logout(accounts.admin.username);
    await expect(loginPage.usernameInput).toBeVisible();
    // Wait until the app has removed the sign-in token, i.e. the sign-out is complete
    await page.waitForFunction(() => localStorage.getItem('api-key') === null);

    // Step 3: a module address must not open while signed out
    await page.goto('/app/leave/leavestatus', { waitUntil: 'domcontentloaded' });
    await expect(loginPage.usernameInput).toBeVisible();
    actual('Log out showed Login; /app/leave/leavestatus showed Login.');
  });

  test('SMK-LGN-06 A protected page opened while signed out shows Login @smoke @login @negative @prod-safe', async ({ page }) => {
    expected('Opening /app/employeeprofile/activeemployee while signed out shows the Login page.');
    const loginPage = new LoginPage(page);

    // A new test = a fresh browser context with no session
    await page.goto('/app/employeeprofile/activeemployee', { waitUntil: 'domcontentloaded' });
    await expect(loginPage.usernameInput).toBeVisible();
    actual(`Login page shown (address: ${page.url()}).`);
  });

  test('SMK-LGN-07 The password is hidden and the eye icon reveals it @smoke @login @prod-safe', async ({ page }) => {
    expected('Password masked by default; shown after clicking the eye; masked again after a second click.');
    const loginPage = new LoginPage(page);

    await loginPage.open();
    await loginPage.passwordInput.fill('ShowMe123');
    await expect(loginPage.passwordInput).toHaveAttribute('type', 'password');

    await loginPage.eyeIcon().click();
    await expect(loginPage.passwordInput).toHaveAttribute('type', 'text');

    await loginPage.eyeIcon().click();
    await expect(loginPage.passwordInput).toHaveAttribute('type', 'password');
    actual('Masked → shown → masked.');
  });
});
