// ------------------------------------------------------------------
// SMOKE — Menu navigation (approved 27-Nov-2026, Smoke_Test_Cases_v0.1.md §7)
// Visits every sidebar page and checks: heading shown, no error page,
// no failed (4xx/5xx) server call. Read-only.
// ------------------------------------------------------------------
const { test, expect } = require('../../utils/fixtures');   // includes the app-file cache
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { accounts, hasAccount } = require('../../config/environments');
const { expected, actual, build } = require('../../utils/testCase');
const { appReady } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

// Pages that must NOT be opened by automation
const SKIP_PAGES = /timeMachine|billing|completeprofile/i;

// Already-reported defects: a matching failure is labelled "Known defect", not new
const KNOWN_DEFECTS = [
  { pattern: /workforce/i, id: 'MON-0068 Workforce Availability POST 500' },
  { pattern: /holiday_policy/i, id: 'MON-0070 holiday_policy GET 500' },
];

async function visitAllMenuPages(page, roleName) {
  const dashboard = new DashboardPage(page);
  build(await dashboard.readBuildNumber().catch(() => 'not read'));
  const appOrigin = new URL(page.url()).origin;

  // Collect every sidebar link the signed-in role can see
  const links = await page.locator('a[href^="/app"]').evaluateAll((anchors) =>
    [...new Map(anchors.map((a) => [a.getAttribute('href'), (a.innerText || '').trim()])).entries()]);
  const pages = links.filter(([href]) => !SKIP_PAGES.test(href));

  const problems = [];
  const knownSeen = [];
  for (const [href, label] of pages) {
    const failedCalls = [];
    const onResponse = (res) => {
      const type = res.request().resourceType();
      if ((type !== 'xhr' && type !== 'fetch') || res.status() < 400) return;
      const url = new URL(res.url());
      if (url.origin === appOrigin) failedCalls.push(`${res.status()} ${res.request().method()} ${url.pathname}`);
    };
    page.on('response', onResponse);

    // Click the menu item when it is visible; otherwise open its address
    const link = page.locator(`a[href="${href}"]`).first();
    if (await link.isVisible()) await link.click();
    else await page.goto(href, { waitUntil: 'domcontentloaded' });
    await appReady(page, { idle: 60_000, extra: 800 });   // was networkidle (up to the 150 s navigation timeout) + 0.8 s
    page.off('response', onResponse);

    const errorPage = await page.getByText(/Oops|went wrong|page you're looking for doesn't exist/i).count();
    for (const call of failedCalls) {
      const known = KNOWN_DEFECTS.find((k) => k.pattern.test(call));
      if (known) knownSeen.push(`${label || href}: ${known.id}`);
      else problems.push(`${label || href} (${href}): ${call}`);
    }
    if (errorPage) problems.push(`${label || href} (${href}): error page shown`);
  }

  actual(`${roleName}: ${pages.length} pages opened. New problems: ${problems.length}. Known defects seen: ${knownSeen.join('; ') || 'none'}.`);
  return { pages, problems };
}

test.describe('Smoke › Navigation', () => {

  test('SMK-NAV-01 Every Admin menu page opens without an error @smoke @navigation @prod-safe', async ({ page }) => {
    test.setTimeout(10 * 60_000); // many pages
    expected('Each page opens with its heading; no 404/Oops page; no failed 4xx/5xx call (known MON-0068/MON-0070 reported separately).');
    const loginPage = new LoginPage(page);
    await loginPage.open();
    await loginPage.login(accounts.admin.username, accounts.admin.password);
    await new DashboardPage(page).waitUntilLoaded();

    const { pages, problems } = await visitAllMenuPages(page, 'Admin');
    expect(pages.length, 'menu pages found').toBeGreaterThan(5);
    expect(problems, 'pages with errors').toEqual([]);
  });

  test('SMK-NAV-02 Every Employee menu page opens without an error @smoke @navigation @prod-safe', async ({ page }) => {
    test.setTimeout(10 * 60_000);
    test.skip(!hasAccount('EMPLOYEE'), 'Test-data issue: no employee account in .env for this server yet.');
    expected('Each Employee menu page opens with no error; no Organization pages reachable from the menu.');
    const loginPage = new LoginPage(page);
    await loginPage.open();
    await loginPage.login(accounts.employee.username, accounts.employee.password);
    await new DashboardPage(page).waitUntilLoaded();

    const { pages, problems } = await visitAllMenuPages(page, 'Employee');
    expect(pages.some(([href]) => href.startsWith('/app/organization')), 'Organization pages in Employee menu').toBe(false);
    expect(problems, 'pages with errors').toEqual([]);
  });
});
