// ------------------------------------------------------------------
// REGRESSION — 1. Login / Session (REG-LGN-001…014), approved 28-Nov-2026.
// Source: Obsidian/Automation/TestCases/Regression/Regression_Test_Cases_v0.1.md §1 (parts A + B).
// Added 28-Nov, not yet run (tester: "add only").
// - Sign-up cases use example.com addresses (refused cases) or a temp-mail inbox (LGN-001, needs yes).
// - Disabled / ex-employee logins (LGN-004/005) need QA employee logins in .env (REG_* variables).
// - Passwords and tokens are never printed or recorded; only "yes / no" facts are written.
// - Defect retests (part B) assert the CORRECT behaviour and mark "Known defect" when it is still there.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, needsYes, startToasts, toastTexts, stamp } = require('../../utils/sanity');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { SignUpPage } = require('../../pages/SignUpPage');
const { accounts, hasAccount, env } = require('../../config/environments');
const { createInbox } = require('../../utils/tempMail');
const { pause, waitOrGiveUp } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { ANY_API, isDataCall } = require('../../utils/api');   // US13 /v4/…, US3 /api/… (3-Dec-2026)

/** Letters-only text (the sign-up domain field refuses digits). */
const letters = () => stamp().toLowerCase();

/** Hides an e-mail address for the report: q***@domain. */
const maskMail = (m) => String(m || '').replace(/^(.).*(@.*)$/, '$1***$2');

/** Signs in with a username/password that is not one of the three standard roles (no value recorded). */
async function signInAs(page, username, password) {
  const login = new LoginPage(page);
  await login.open();
  await login.login(username, password);
}

/** Address the Login form is on when signed out (true = login form visible). */
async function loginFormShown(page, timeout = 60_000) {
  return new LoginPage(page).usernameInput.waitFor({ timeout }).then(() => true).catch(() => false);
}

test.describe('Regression › Login / Session', () => {
  test.slow();

  // ---------------- A. Functional regression ----------------

  test('REG-LGN-001 New tenant sign-up completes end to end @regression @login', async ({ page, browser }) => {
    needsYes('REG-LGN-001', 'creates a new QA tenant and a credentials e-mail (temp-mail inbox)');
    expected('Tenant created; credentials mail received; first login reaches Complete Profile');
    // Step 1: a fresh temp-mail inbox in a separate browser window (never opened, only the subject is read)
    const ctx = await browser.newContext();
    try {
      const inbox = await createInbox(ctx);
      const s = letters();
      const data = { company: `QA Auto Reg ${s}`, domain: `qaautoreg${s}`, first: 'QA', last: 'Auto', email: inbox.address };
      // Step 2: sign up the QA company
      const signUp = new SignUpPage(page);
      await signUp.open();
      await signUp.fill(data);
      const mark = await startToasts(page);
      await signUp.submit();
      const msg = await toastTexts(page, mark, 60_000, /Created|Success|exists|error/i);
      // Step 3: wait for the credentials mail (subject only)
      const mail = await inbox.waitForArrival(/HRMNest|Welcome|Password|Account/i, 240_000);
      test.info().annotations.push({ type: 'Created data', description: `Tenant ${data.company} (domain ${data.domain}), admin mail ${maskMail(inbox.address)}` });
      actual(`Sign-up message "${msg || 'none'}"; credentials mail ${mail ? `arrived ("${mail.subject}")` : 'NOT received'}. First login is checked by hand: the password is in the mail, which automation must not open.`);
      expect(msg).toMatch(/Account Created Successfully/i);
      expect(mail, 'credentials mail received').not.toBeNull();
      test.info().annotations.push({ type: 'Manual step', description: 'Log in with the mailed credentials and confirm Complete Profile opens (SAN-AUTH-008).' });
    } finally { await ctx.close(); }
  });

  test('REG-LGN-002 Company-name validation on sign-up @regression @login @negative', async ({ page }) => {
    expected('Each refused with a specific message; nothing created');
    const signUp = new SignUpPage(page);
    const cases = { blank: '', '1-char': 'Q', 'over-length (101)': 'Q'.repeat(101), 'special characters': '@@##$$%%' };
    const results = [];
    for (const [label, company] of Object.entries(cases)) {
      await signUp.open();
      // example.com e-mail: even if a check were missing, no real mailbox gets anything
      await signUp.fill({ company, domain: `qaautoneg${letters()}`, first: 'QA', last: 'Auto', email: `qa.auto.neg.${letters()}@example.com` });
      const mark = await startToasts(page);
      await signUp.submit();
      const msg = await toastTexts(page, mark, 8000);
      const inline = (await page.locator('form, :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))), body').first().innerText()).match(/[^\n]*(company|name)[^\n]*(required|must|invalid|between|allowed)[^\n]*/i);
      const created = /Account Created Successfully/i.test(msg);
      results.push({ label, created, message: msg || (inline ? inline[0].trim() : '') });
    }
    actual(results.map((r) => `${r.label}: ${r.created ? 'CREATED' : 'refused'} ("${r.message || 'no message'}")`).join('; '));
    for (const r of results) {
      expect(r.created, `${r.label} company name must be refused`).toBe(false);
      expect(r.message, `${r.label}: a specific message is shown`).not.toBe('');
    }
  });

  test('REG-LGN-003 Existing e-mail or domain is refused on sign-up @regression @login @negative', async ({ page }) => {
    test.skip(!hasAccount('QAADMIN'), 'Test data: no QA Auto admin login (its e-mail is the "existing" address).');
    expected('"already exists" message; no second tenant; no takeover of the existing login');
    const signUp = new SignUpPage(page);
    await signUp.open();
    // The QA Auto admin's e-mail is already used by the QA tenant
    await signUp.fill({ company: `QA Auto Dup ${letters()}`, domain: process.env.REG_QA_TENANT_DOMAIN || `qaautodup${letters()}`, first: 'QA', last: 'Auto', email: accounts.qaAdmin.username });
    const mark = await startToasts(page);
    await signUp.submit();
    const msg = await toastTexts(page, mark, 30_000, /exists|Created|error/i);
    actual(`Sign-up with the existing e-mail ${maskMail(accounts.qaAdmin.username)}: "${msg || 'no message'}".`);
    expect(msg, 'no second tenant created').not.toMatch(/Account Created Successfully/i);
    expect(msg).toMatch(/already exists/i);
  });

  test('REG-LGN-004 Disabled employee cannot log in, without a hang @regression @login @negative', async ({ page, browser }) => {
    test.skip(!process.env.REG_QA_EMP_USER || !process.env.REG_QA_EMP_PASSWORD || !process.env.REG_QA_EMP_NAME,
      'Test data: needs a QA Auto employee login in .env (REG_QA_EMP_USER / REG_QA_EMP_PASSWORD / REG_QA_EMP_NAME).');
    expected('Refused with a message within a few seconds; no spinner hang; re-enable restores login');
    const name = process.env.REG_QA_EMP_NAME;
    // Step 1: QA admin disables the QA employee
    await signIn(page, 'qaAdmin');
    await setEmployeeEnabled(page, name, false);
    // Step 2: the employee tries to sign in in a second browser; time the answer
    const ctx = await browser.newContext({ baseURL: env.baseUrl });
    const emp = await ctx.newPage();
    let seconds = 0; let message = '';
    try {
      const login = new LoginPage(emp);
      await login.open();
      const t0 = Date.now();
      await login.login(process.env.REG_QA_EMP_USER, process.env.REG_QA_EMP_PASSWORD);
      const msg = emp.getByText(/disabled|inactive|not active|Invalid|Login Failed|contact/i).first();
      await waitOrGiveUp(msg, 30_000);
      seconds = Math.round((Date.now() - t0) / 1000);
      message = (await msg.innerText().catch(() => '')).trim();
      const onDashboard = /dashboard/.test(emp.url());
      // Step 3: re-enable and check the login works again
      await setEmployeeEnabled(page, name, true);
      await emp.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {});
      await login.open();
      await login.login(process.env.REG_QA_EMP_USER, process.env.REG_QA_EMP_PASSWORD);
      const back = await emp.waitForURL(/dashboard|completeprofile/, { timeout: 60_000 }).then(() => true).catch(() => false);
      actual(`Disabled login: message "${message || 'none'}" after ${seconds}s; reached dashboard: ${onDashboard ? 'YES' : 'no'}. After re-enable: login works ${back ? 'yes' : 'NO'}.`);
      expect(onDashboard, 'disabled employee must not get in').toBe(false);
      expect(message, 'a refusal message is shown').not.toBe('');
      expect(seconds, 'answer within a few seconds (no hang)').toBeLessThanOrEqual(10);
      expect(back, 're-enable restores login').toBe(true);
    } finally { await ctx.close(); }
  });

  test('REG-LGN-005 Ex-employee (terminated) cannot log in @regression @login @negative', async ({ page }) => {
    test.skip(!process.env.REG_EX_EMP_USER || !process.env.REG_EX_EMP_PASSWORD,
      'Test data: needs the login of a terminated QA Auto employee (REG_EX_EMP_USER / REG_EX_EMP_PASSWORD); terminating is not undone by automation.');
    expected('Refused with a message, no hang; no data pages reachable');
    const login = new LoginPage(page);
    await login.open();
    const t0 = Date.now();
    await login.login(process.env.REG_EX_EMP_USER, process.env.REG_EX_EMP_PASSWORD);
    const msg = page.getByText(/terminated|disabled|inactive|Invalid|Login Failed|contact/i).first();
    await waitOrGiveUp(msg, 30_000);
    const seconds = Math.round((Date.now() - t0) / 1000);
    const message = (await msg.innerText().catch(() => '')).trim();
    // Try data pages directly
    const reached = [];
    for (const route of ['/app/dashboard', '/app/leave/leavestatus', '/app/attendance/status']) {
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      if (!(await loginFormShown(page, 20_000))) reached.push(route);
    }
    actual(`Message "${message || 'none'}" after ${seconds}s; data pages reachable: ${reached.join(', ') || 'none'}.`);
    expect(message).not.toBe('');
    expect(seconds).toBeLessThanOrEqual(10);
    expect(reached).toEqual([]);
  });

  test('REG-LGN-006 Refresh on deep routes keeps session and route @regression @login @prod-safe', async ({ page }) => {
    expected('Still logged in; same route, same record/week; no blank page');
    await signIn(page, 'admin');
    const results = [];
    // Leave Status (with a status filter), Shift Calendar (next week), an employee's Edit page
    const steps = [
      { name: 'Leave Status filter', go: async () => { await page.goto('/app/leave/leavestatus', { waitUntil: 'domcontentloaded' }); await page.getByRole('button', { name: 'Switch to Admin View' }).click().catch(() => {}); } },
      { name: 'Shift Calendar week', go: async () => { await page.goto('/app/shifts/calendar', { waitUntil: 'domcontentloaded' }); await pause(page, 4000); await page.getByRole('button', { name: /next|›|>/i }).first().click().catch(() => {}); } },
      { name: 'Edit Employee', go: async () => {
        await page.goto('/app/employeeprofile/activeemployee', { waitUntil: 'domcontentloaded' });
        await waitOrGiveUp(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(/\S+ \S+/).nth(5), 60_000);
        await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) [class*="card" i], :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').first().click().catch(() => {});
        await pause(page, 3000);
        await page.getByRole('button', { name: /^Edit$/i }).first().click().catch(() => {});
      } },
    ];
    for (const s of steps) {
      await s.go();
      await pause(page, 4000);
      const before = page.url();
      const heading = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 60);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await pause(page, 8000);
      const loggedOut = await new LoginPage(page).usernameInput.isVisible().catch(() => false);
      const text = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).trim();
      results.push({ name: s.name, sameRoute: page.url() === before, loggedOut, blank: text.length < 20, before, after: page.url(), heading });
    }
    actual(results.map((r) => `${r.name}: ${r.loggedOut ? 'LOGGED OUT' : 'signed in'}, route ${r.sameRoute ? 'same' : `CHANGED (${r.before} → ${r.after})`}, page ${r.blank ? 'BLANK' : 'shown'}`).join('; '));
    for (const r of results) {
      expect(r.loggedOut, `${r.name}: still logged in`).toBe(false);
      expect(r.sameRoute, `${r.name}: same route`).toBe(true);
      expect(r.blank, `${r.name}: no blank page`).toBe(false);
    }
  });

  test('REG-LGN-007 Logout in one tab ends the session in the other tab @regression @login @prod-safe', async ({ page }) => {
    expected('Tab B redirects to login; no data request succeeds');
    const dash = await signIn(page, 'admin');
    // Tab B in the same browser (shares the session)
    const tabB = await page.context().newPage();
    await tabB.goto('/app/dashboard', { waitUntil: 'domcontentloaded' });
    await new DashboardPage(tabB).waitUntilLoaded();
    // Tab A: log out
    await dash.logout(accounts.admin.username);
    await page.waitForFunction(() => localStorage.getItem('api-key') === null, null, { timeout: 60_000 });
    // Tab B: click a menu and watch data requests
    const okData = [];
    tabB.on('response', (r) => { if (isDataCall(r.url()) && r.status() === 200) okData.push(new URL(r.url()).pathname); });
    await tabB.bringToFront();
    await tabB.getByText('Leave', { exact: true }).first().click().catch(() => {});
    await tabB.getByText('Leave Status', { exact: true }).first().click().catch(() => {});
    const toLogin = await loginFormShown(tabB, 60_000);
    actual(`Tab B after logout in tab A: login page ${toLogin ? 'shown' : 'NOT shown'} (${tabB.url()}); successful data calls: ${okData.length ? okData.join(', ') : 'none'}.`);
    expect(toLogin).toBe(true);
    expect(okData).toEqual([]);
  });

  test('REG-LGN-008 Back button after logout shows no protected data @regression @login @prod-safe', async ({ page }) => {
    expected('Login page only; no cached employee/leave data visible');
    const dash = await signIn(page, 'admin');
    await page.goto('/app/leave/leavestatus', { waitUntil: 'domcontentloaded' });
    await pause(page, 4000);
    await page.goto('/app/dashboard', { waitUntil: 'domcontentloaded' });
    await dash.waitUntilLoaded();
    await dash.logout(accounts.admin.username);
    await page.waitForFunction(() => localStorage.getItem('api-key') === null, null, { timeout: 60_000 });
    // Back three times, then reload
    for (let i = 0; i < 3; i++) { await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {}); await page.waitForTimeout(2000); }
    await page.reload({ waitUntil: 'domcontentloaded' });
    const login = await loginFormShown(page, 60_000);
    const dataShown = await page.locator('tbody tr').count() + await page.getByText(/Build Number|Remaining Leave/i).count();
    actual(`After Back ×3 + reload: login page ${login ? 'shown' : 'NOT shown'}; protected data elements visible: ${dataShown}.`);
    expect(login).toBe(true);
    expect(dataShown).toBe(0);
  });

  test('REG-LGN-009 Deep link while logged out @regression @login @prod-safe', async ({ page }) => {
    test.skip(!hasAccount('ADMIN'), 'Test data: no admin login in .env for this server.');
    expected('Login first; afterwards lands on dashboard or the deep link (record which); no error');
    await page.goto('/app/leave/leavestatus', { waitUntil: 'domcontentloaded' });
    const loginFirst = await loginFormShown(page, 150_000);
    expect(loginFirst, 'login is shown first').toBe(true);
    await new LoginPage(page).login(accounts.admin.username, accounts.admin.password);
    await page.waitForURL(/dashboard|leavestatus|404|oops/i, { timeout: 120_000 }).catch(() => {});
    await pause(page, 5000);
    const errors = await page.getByText(/Oops|went wrong|404/i).count();
    const landed = new URL(page.url()).pathname;
    actual(`Login shown first; after sign-in landed on ${landed} (${/leavestatus/.test(landed) ? 'the deep link' : /dashboard/.test(landed) ? 'the dashboard' : 'OTHER'}); error page: ${errors ? 'YES' : 'no'}.`);
    expect(landed).toMatch(/dashboard|leavestatus/);
    expect(errors).toBe(0);
  });

  test('REG-LGN-010 First-login guard cannot be bypassed by URL @regression @login @negative @prod-safe', async ({ page }) => {
    test.skip(!process.env.SANITY_SIGNUP_USER || !process.env.SANITY_SIGNUP_PASSWORD, 'Test data: needs the sign-up account without an employee record from SAN-AUTH-008 (SANITY_SIGNUP_USER / _PASSWORD).');
    expected('Each returns to Complete Profile (goes beyond SAN-AUTH-008 menu check)');
    await signInAs(page, process.env.SANITY_SIGNUP_USER, process.env.SANITY_SIGNUP_PASSWORD);
    await expect(page.getByText(/Complete your profile to continue/i).first()).toBeVisible({ timeout: 120_000 });
    const landed = [];
    for (const route of ['/app/dashboard', '/app/leave/leavestatus', '/app/leave/applyleave', '/app/attendance/status', '/app/attendance/checkin']) {
      await page.goto(route, { waitUntil: 'domcontentloaded' });
      await pause(page, 4000);
      landed.push(`${route} → ${new URL(page.url()).pathname}`);
    }
    actual(landed.join('; '));
    for (const l of landed) expect(l).toMatch(/→ .*completeprofile/);
  });

  // ---------------- B. Defect / finding retests ----------------

  test('REG-LGN-011 Page reload keeps the user logged in (VX-17) @regression @login @prod-safe', async ({ page }) => {
    expected('Still logged in, same page (N73)');
    await signIn(page, 'qaAdmin');
    const before = page.url();
    // Reload twice, then wait 8 s
    await page.reload({ waitUntil: 'domcontentloaded' });
    await page.reload({ waitUntil: 'domcontentloaded' });
    await pause(page, 8000);
    const loggedOut = await new LoginPage(page).usernameInput.isVisible().catch(() => false);
    actual(`After 2 reloads + 8 s: ${loggedOut ? 'LOGGED OUT' : 'signed in'} on ${page.url()}.`);
    if (loggedOut) failureType('Known defect', 'VX-17 still present');
    expect(loggedOut).toBe(false);
    await expect(page).toHaveURL(before);
  });

  test('REG-LGN-012 Signing in from /app/login lands on the dashboard (MON-0073) @regression @login @prod-safe', async ({ page }) => {
    test.skip(!hasAccount('QAADMIN'), 'Test data: no QA Auto admin login in .env for this server.');
    expected('Lands on /app/dashboard');
    // Open /app/login directly (not /app/) and sign in
    await page.goto('/app/login', { waitUntil: 'domcontentloaded' });
    const login = new LoginPage(page);
    await expect(login.usernameInput).toBeVisible({ timeout: 150_000 });
    await login.login(accounts.qaAdmin.username, accounts.qaAdmin.password);
    await page.waitForURL(/dashboard|404|oops/i, { timeout: 90_000 }).catch(() => {});
    await pause(page, 5000);
    const oops = await page.getByText(/Oops|404|doesn't exist/i).count();
    const path = new URL(page.url()).pathname;
    actual(`Landed on ${path}; 404/Oops page: ${oops ? 'YES' : 'no'}.`);
    if (!/\/app\/dashboard/.test(path) || oops) failureType('Known defect', 'MON-0073 still present');
    expect(path).toMatch(/\/app\/dashboard/);
    expect(oops).toBe(0);
  });

  test('REG-LGN-013 After switching tenant every call uses the new tenant (MON-0047) @regression @login @prod-safe', async ({ page }) => {
    test.skip(!hasAccount('QAADMIN') || !hasAccount('ADMIN'), 'Test data: needs two QA tenant logins (qaAdmin and admin) on this server.');
    expected('Every call uses tenant B from the first request');
    // Collect organisation-like values (org id / tenant) seen in API calls
    const orgValues = (req) => {
      const vals = [];
      const url = new URL(req.url());
      for (const [k, v] of url.searchParams) if (/org|tenant/i.test(k) && v) vals.push(v);
      for (const [k, v] of Object.entries(req.headers())) if (/org|tenant/i.test(k) && v) vals.push(v);
      const m = url.pathname.match(/\/org(?:anization)?s?\/([\w-]{6,})/i); if (m) vals.push(m[1]);
      return vals;
    };
    // Tenant A (QA Auto)
    const seenA = new Set();
    const listenA = (r) => { if (ANY_API.test(r.url())) orgValues(r).forEach((v) => seenA.add(v)); };
    page.on('request', listenA);
    await signIn(page, 'qaAdmin');
    await pause(page, 5000);
    page.off('request', listenA);
    // Tenant B (your organisation, the Admin login) in the same browser
    const callsB = [];
    page.on('request', (r) => { if (isDataCall(r.url())) callsB.push({ path: new URL(r.url()).pathname, vals: orgValues(r) }); });
    await signIn(page, 'admin');
    await pause(page, 8000);
    const leaked = callsB.filter((c) => c.vals.some((v) => seenA.has(v)));
    actual(`Tenant A org values seen: ${seenA.size}; tenant B calls: ${callsB.length}; calls still carrying tenant A's org: ${leaked.length}${leaked.length ? ` (first: ${leaked.slice(0, 3).map((c) => c.path).join(', ')})` : ''}. Values themselves not recorded.`);
    if (!seenA.size) test.info().annotations.push({ type: 'Note', description: 'No org id found in tenant A requests — the check could not compare; review the network log by hand.' });
    if (leaked.length) failureType('Known defect', 'MON-0047 still present');
    expect(leaked).toEqual([]);
  });

  test('REG-LGN-014 Expired session token is refused (D-07, ADO 9940) @regression @login @negative', async ({ page }) => {
    needsYes('REG-LGN-014', 'security probe: replays a read call with an expired token');
    test.skip(!process.env.REG_EXPIRED_TOKEN, 'Test data: needs a session token captured earlier and now past its expiry (REG_EXPIRED_TOKEN in .env).');
    expected('401 and back to login');
    await signIn(page, 'admin');
    // Capture one read call and find which header carries the session token
    const current = await page.evaluate(() => localStorage.getItem('api-key'));
    // US3 3.10.x keeps the session in a cookie, not a token the page can read: there is no token header to replay
    test.skip(!current, 'This build keeps the session in a cookie (no token in the page), so a token header cannot be replayed.');
    const reqP = page.waitForRequest((r) => ANY_API.test(r.url()) && r.method() === 'GET' && Object.values(r.headers()).some((v) => current && v.includes(current)), { timeout: 60_000 });
    await page.goto('/app/leave/leavestatus', { waitUntil: 'domcontentloaded' });
    const req = await reqP;
    const headers = {};
    for (const [k, v] of Object.entries(req.headers())) headers[k] = v.includes(current) ? v.replace(current, process.env.REG_EXPIRED_TOKEN) : v;
    // Replay with the expired token (the token value is never written to the report)
    const res = await page.request.get(req.url(), { headers, failOnStatusCode: false });
    actual(`Replay of ${new URL(req.url()).pathname} with the expired token: HTTP ${res.status()}.`);
    if (res.status() === 200) failureType('Known defect', 'D-07 (ADO 9940) still present');
    expect([401, 403]).toContain(res.status());
  });
});

// ---------------- helpers that use the Employee list (kept here: no shared files edited) ----------------

/** Disables (false) or enables (true) a QA Auto employee from the list switch, like SAN-EMP-014. */
async function setEmployeeEnabled(page, name, enable) {
  const { EmployeeListPage } = require('../../pages/EmployeeListPage');
  const list = new EmployeeListPage(page);
  await list.open();
  if (enable) await page.getByText('Disabled', { exact: true }).first().click();
  await list.searchFor(name);
  const card = list.entry(name);
  await card.locator('xpath=ancestor::div[3]').getByRole('switch').first().click();
  await page.getByRole('button', { name: /^(Yes|Confirm|Disable|Enable)$/ }).last().click().catch(() => {});
  await pause(page, 3000);
}
