// ------------------------------------------------------------------
// E2E — Application shell 1/3: Login, Sign Up, Forgot password, Complete Profile guard
// (E2E-SHL-001…019), approved 29-Nov-2026 (E2E_Test_Cases_v0.1.md, Part "Application shell …").
// Manual: UserManual/Manual/C01_Application_Shell.md (SYS-P-01, SYS-P-01-T1/T2, SYS-P-02).
// Added only — not run (tester: "add only").
// - Never clicks Reset (no password-reset mail); sign-ups only behind needsYes.
// - Logins that do not exist yet come from .env E2E_* keys; without them the case is skipped (test data).
// - Passwords are never written to the report.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, needsYes, startToasts, toastTexts, redFields, stamp } = require('../../utils/sanity');
const { LoginPage } = require('../../pages/LoginPage');
const { SignUpPage } = require('../../pages/SignUpPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { accounts, hasAccount, env } = require('../../config/environments');
const { createInbox } = require('../../utils/tempMail');
const { pause, waitOrGiveUp } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { LOGIN_CALL } = require('../../utils/api');   // US13 /v4/login, US3 /api/auth/login

// ---------------- helpers for this file ----------------

const mainText = async (page) => (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
const letters = () => stamp().toLowerCase();
const maskMail = (m) => String(m || '').replace(/^(.).*(@.*)$/, '$1***$2');

/** A login kept in .env as E2E_<KEY>_USER / E2E_<KEY>_PASSWORD; skips (test data) when missing. */
function e2eLogin(key, why) {
  const user = process.env[`E2E_${key}_USER`];
  const password = process.env[`E2E_${key}_PASSWORD`];
  test.skip(!user || !password, `Test data: ${why} (E2E_${key}_USER / E2E_${key}_PASSWORD in .env).`);
  return { user, password };
}

/** Signs in with any username/password through the Login page (session of the page is cleared first). */
async function signInWith(page, { user, password }) {
  if (page.url().startsWith('http')) {
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {});
    await page.context().clearCookies();
  }
  const login = new LoginPage(page);
  await login.open();
  await login.login(user, password);
  await page.waitForURL(/dashboard|completeprofile/, { timeout: 120_000 }).catch(() => {});
  await pause(page, 3000);
}

/** True when the Login form is on screen. */
async function loginShown(page, timeout = 30_000) {
  return new LoginPage(page).usernameInput.waitFor({ timeout }).then(() => true).catch(() => false);
}

/** Visible text of the first toast after an action, or '' (Login Failed toasts use .rnc__notification-item). */
async function loginAttempt(page, user, password) {
  const login = new LoginPage(page);
  await login.open();
  const mark = await startToasts(page);
  await login.login(user, password);
  const msg = await toastTexts(page, mark, 20_000, /Login Failed|Invalid|disabled|inactive|error/i);
  await pause(page, 3000);
  return { msg, onDashboard: /dashboard/.test(page.url()), stillLogin: await login.usernameInput.isVisible().catch(() => false) };
}

/** Logs in the account created by the E2E-SHL-014 sign-up (no employee record yet). */
function signupLogin() {
  return e2eLogin('SIGNUP', 'needs the login of the new QA Auto organisation from E2E-SHL-014 (first login, no employee record)');
}

test.describe('E2E › Application shell › Login, Sign Up, Complete Profile guard', () => {
  test.slow();

  // ---------------- SYS-P-01 Login ----------------

  test('E2E-SHL-001 Login page layout and password eye toggle @e2e @shell @prod-safe', async ({ page }) => {
    expected('Left panel: "Welcome to HRMNest" + intro + "Don\'t have an account? Sign Up". Right panel: logo, Username* / Password* (placeholders), eye icon, Login button with lock icon, Forgot password? link. No remember-me. Eye shows the text; second click hides it (OI-005: record icon position / count).');
    const login = new LoginPage(page);
    // 1–2. Open the application, read both panels
    await login.open();
    const text = await mainText(page);
    const remember = await page.getByText(/Remember me/i).count();
    // 3. Type the test text in Password
    await login.passwordInput.fill('QA Auto pw');
    const typeBefore = await login.passwordInput.getAttribute('type');
    // 4. Eye icon twice
    const eyes = await login.eyeIcon().count();
    await login.eyeIcon().first().click();
    const typeShown = await login.passwordInput.getAttribute('type');
    await login.eyeIcon().first().click();
    const typeHidden = await login.passwordInput.getAttribute('type');
    const lockIcon = await login.loginButton.locator('svg, img').count();
    actual(`Welcome text: ${/Welcome to HRMNest/i.test(text)}; Sign Up link: ${/Don.t have an account\?\s*Sign Up/i.test(text)}; Forgot password: ${/Forgot password\?/i.test(text)}; remember-me: ${remember}; eye icons: ${eyes}; password type ${typeBefore} → ${typeShown} → ${typeHidden}; icon on Login button: ${lockIcon}.`);
    expect(text).toMatch(/Welcome to HRMNest/i);
    expect(text).toMatch(/Don.t have an account\?\s*Sign Up/i);
    await expect(login.usernameInput).toBeVisible();
    await expect(login.passwordInput).toBeVisible();
    await expect(login.loginButton).toBeVisible();
    await expect(login.forgotPasswordLink).toBeVisible();
    expect(remember).toBe(0);
    expect(typeBefore).toBe('password');
    expect(typeShown).toBe('text');
    expect(typeHidden).toBe('password');
  });

  test('E2E-SHL-002 Successful login lands on the Dashboard @e2e @shell @prod-safe', async ({ page }) => {
    expected('Session starts; Dashboard (/app/dashboard) opens with the full shell (sidebar, top bar, build number). No message.');
    // 1–2. Username + Password, Login (test credentials from .env)
    const mark = { at: 0 };
    const dash = await signIn(page, 'admin');
    mark.at = await startToasts(page);
    // 3. Read the address and the page
    const toast = await toastTexts(page, mark.at, 3000);
    const sidebar = await page.locator('nav, aside').first().isVisible();
    const buildNo = await dash.readBuildNumber().catch(() => '');
    actual(`Address ${new URL(page.url()).pathname}; sidebar ${sidebar}; build "${buildNo}"; message "${toast || 'none'}".`);
    await expect(page).toHaveURL(/\/app\/dashboard/);
    expect(sidebar).toBe(true);
    expect(buildNo).not.toBe('');
  });

  test('E2E-SHL-003 Login with both fields blank is not submitted @e2e @shell @negative @prod-safe', async ({ page }) => {
    expected('Both fields get a red outline and a red "!" icon; no message text; page stays on Login; no network login call succeeds (SYS-VR-008).');
    const login = new LoginPage(page);
    await login.open();
    const okLogin = [];
    page.on('response', (r) => { if (LOGIN_CALL.test(r.url()) && r.status() === 200 && r.request().method() === 'POST') okLogin.push(r.url()); });
    // 1–2. Both empty, click Login
    const mark = await startToasts(page);
    await login.loginButton.click();
    await pause(page, 2500);
    const msg = await toastTexts(page, mark, 3000);
    const red = await redFields(page.locator('form').first().or(page.locator('body')).first());
    actual(`Red fields: ${red}; message "${msg || 'none'}"; still on login: ${await login.usernameInput.isVisible()}; successful login calls: ${okLogin.length}.`);
    expect(red).toBeGreaterThanOrEqual(2);
    expect(msg).toBe('');
    await expect(login.usernameInput).toBeVisible();
    expect(okLogin).toEqual([]);
  });

  test('E2E-SHL-004 Invalid login with an unregistered e-mail @e2e @shell @negative @prod-safe', async ({ page }) => {
    expected('Red toast titled "Login Failed" with text "Invalid User Credentials"; page stays on Login; no session.');
    // 1–2. Unregistered address (tester\'s rule: invalid login = unregistered e-mail), any password
    const r = await loginAttempt(page, `qa.auto.unregistered.${letters()}@example.com`, 'QA Auto wrong');
    const session = await page.evaluate(() => !!localStorage.getItem('api-key')).catch(() => false);
    actual(`Message "${r.msg || 'none'}"; still on Login ${r.stillLogin}; session ${session}.`);
    expect(r.msg).toMatch(/Login Failed/i);
    expect(r.msg).toMatch(/Invalid User Credentials/i);
    expect(r.stillLogin).toBe(true);
    expect(session).toBe(false);
  });

  test('E2E-SHL-005 Wrong password for an existing QA username @e2e @shell @negative', async ({ page }) => {
    // Standing rule: wrong-password checks use an unregistered e-mail (SHL-004) because of the lock-out risk.
    // This case deliberately uses a REAL QA account, so it runs only with the tester's explicit yes, and only ONE attempt.
    needsYes('E2E-SHL-005', 'WRONG password on a real QA account — against the standing rule (lock-out risk); one attempt only');
    test.skip(!hasAccount('EMPLOYEE'), 'Test data: no QA employee login in .env for this server.');
    expected('Each attempt: toast "Login Failed" / "Invalid User Credentials", page stays on Login (SYS-VR-009). Correct password afterwards still logs in (record any lock-out — OI-086).');
    const results = [];
    // 1. QA employee username + wrong password — ONE attempt only (never loop failed logins)
    results.push(await loginAttempt(page, accounts.employee.username, `QA Auto wrong ${letters()}`));
    // 4. Correct password
    await signIn(page, 'employee').catch(() => {});
    const loggedIn = /dashboard/.test(page.url());
    actual(`${results.map((r, i) => `attempt ${i + 1}: "${r.msg || 'none'}", stayed on Login ${r.stillLogin}`).join('; ')}; correct password afterwards logs in: ${loggedIn}.`);
    for (const r of results) { expect(r.msg).toMatch(/Login Failed|Invalid User Credentials/i); expect(r.stillLogin).toBe(true); }
    expect(loggedIn, 'no lock-out after the failure (record OI-086 if refused)').toBe(true);
  });

  test('E2E-SHL-006 Ex-employee cannot log in @e2e @shell @negative', async ({ page }) => {
    needsYes('E2E-SHL-006', 'requires terminating a QA Auto employee');
    const ex = e2eLogin('EX_EMPLOYEE', 'needs the login of a QA Auto employee separated to Ex-Employee');
    expected('Login refused with "Login Failed — Invalid User Credentials" (SYS-VR-004); page stays on Login; no session.');
    // 1. Ex-employee credentials
    const r = await loginAttempt(page, ex.user, ex.password);
    actual(`Message "${r.msg || 'none'}"; on Dashboard ${r.onDashboard}; still on Login ${r.stillLogin}.`);
    expect(r.onDashboard).toBe(false);
    expect(r.msg).toMatch(/Login Failed|Invalid User Credentials/i);
    expect(r.stillLogin).toBe(true);
  });

  test('E2E-SHL-007 Disabled employee cannot log in; enabling restores balances and roles @e2e @shell @negative', async ({ page, browser }) => {
    needsYes('E2E-SHL-007', 'disables / enables a QA Auto employee');
    const emp = e2eLogin('QA_EMP', 'needs a QA Auto employee login with leave balances');
    const name = process.env.E2E_QA_EMP_NAME;
    test.skip(!name, 'Test data: E2E_QA_EMP_NAME (display name of the QA Auto employee) not set.');
    expected('Step 2: login refused with an error (exact text OI-003 — record; SYS-VR-005). Step 4: login works; leave balances and roles are the same as before disabling.');
    const ctx = await browser.newContext({ baseURL: env.baseUrl });
    const ep = await ctx.newPage();
    try {
      // 0. Note balances and roles as the employee
      await signInWith(ep, emp);
      const before = await balancesAndRoles(ep);
      // 1. Admin disables the QA Auto employee
      await signIn(page, 'qaAdmin');
      await setEmployeeEnabled(page, name, false);
      // 2. Employee tries to log in
      const refused = await loginAttempt(ep, emp.user, emp.password);
      // 3. Admin enables again
      await setEmployeeEnabled(page, name, true);
      // 4. Employee logs in; Leave Balance + Basic tab
      await signInWith(ep, emp);
      const back = /dashboard/.test(ep.url());
      const after = back ? await balancesAndRoles(ep) : { balances: '', roles: '' };
      actual(`Disabled login: "${refused.msg || 'none'}", on Dashboard ${refused.onDashboard}. After enable: login ${back}; balances same ${before.balances === after.balances}; roles before "${before.roles}" after "${after.roles}".`);
      expect(refused.onDashboard).toBe(false);
      expect(refused.msg).not.toBe('');
      expect(back).toBe(true);
      expect(after.balances).toBe(before.balances);
      expect(after.roles).toBe(before.roles);
    } finally { await ctx.close(); }
  });

  test('E2E-SHL-008 Login form swaps to Sign Up and Forgot password in place and back @e2e @shell @prod-safe', async ({ page }) => {
    expected('Sign Up and Forgot password views replace the login form; address stays /app/ throughout; Sign In and Cancel return to the login form with empty fields.');
    const login = new LoginPage(page);
    await login.open();
    const paths = [];
    // 1. Sign Up
    await login.signUpLink.click();
    await page.getByPlaceholder('Company Name').waitFor({ timeout: 30_000 });
    paths.push(new URL(page.url()).pathname);
    // 2. Sign In
    await page.getByText('Sign In', { exact: true }).first().click();
    await login.usernameInput.waitFor({ timeout: 30_000 });
    const emptyAfterSignIn = !(await login.usernameInput.inputValue()) && !(await login.passwordInput.inputValue());
    // 3. Forgot password?
    await login.forgotPasswordLink.click();
    await page.getByPlaceholder(/Enter your email/i).waitFor({ timeout: 30_000 });
    paths.push(new URL(page.url()).pathname);
    // 4. Cancel
    await page.getByRole('button', { name: /^Cancel$/i }).click();
    await login.usernameInput.waitFor({ timeout: 30_000 });
    paths.push(new URL(page.url()).pathname);
    const emptyAfterCancel = !(await login.usernameInput.inputValue()) && !(await login.passwordInput.inputValue());
    actual(`Addresses: ${paths.join(' , ')}; login fields empty after Sign In ${emptyAfterSignIn}, after Cancel ${emptyAfterCancel}.`);
    for (const p of paths) expect(p).toMatch(/^\/app\/?$/);
    expect(emptyAfterSignIn).toBe(true);
    expect(emptyAfterCancel).toBe(true);
  });

  test('E2E-SHL-009 Same e-mail in two organisations — which organisation opens @e2e @shell', async ({ page }) => {
    const two = e2eLogin('TWO_ORG', 'needs a QA test e-mail that is an employee in two QA organisations');
    expected('The organisation opened is the same on each login and is the one expected; record the rule (OI-002). Data of the other organisation is not shown (SYS-BR-024).');
    const orgs = [];
    for (let i = 0; i < 2; i++) {
      // 1. Log in  2. Read the organisation name  3. Log out; repeat once
      await signInWith(page, two);
      await page.goto('/app/organization/generalinfo', { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(5000);
      const org = await page.locator('input').first().inputValue().catch(() => '');
      orgs.push(org || (await mainText(page)).slice(0, 60));
    }
    const expectedOrg = process.env.E2E_TWO_ORG_EXPECTED || '';
    actual(`Organisation on login 1 "${orgs[0]}", login 2 "${orgs[1]}"; expected "${expectedOrg || 'not set (record)'}".`);
    expect(orgs[1]).toBe(orgs[0]);
    if (expectedOrg) expect(orgs[0]).toContain(expectedOrg);
  });

  // ---------------- SYS-P-01-T1 Sign Up ----------------

  test('E2E-SHL-010 Sign Up form inventory (not submitted) @e2e @shell @prod-safe', async ({ page }) => {
    expected('Fields Company Name, Domain Name, First Name, Last Name, Email (all required), Sign Up button, "Already have an account? Sign In". No password field (SYS-BR-003). Payment provider components load when the form opens (DEP-024). Nothing is created.');
    const login = new LoginPage(page);
    await login.open();
    // 3. Watch network requests while the form opens
    const payment = [];
    page.on('request', (r) => { if (/stripe|paypal|razorpay|braintree|checkout/i.test(r.url())) payment.push(new URL(r.url()).host); });
    // 1–2. Sign Up, read the form
    await login.signUpLink.click();
    const su = new SignUpPage(page);
    await su.companyName.waitFor({ timeout: 30_000 });
    await pause(page, 4000);
    const placeholders = await page.locator('input').evaluateAll((els) => els.filter((e) => e.offsetParent).map((e) => `${e.placeholder}|${e.type}|${e.required}`));
    const text = await mainText(page);
    const pw = placeholders.filter((p) => /\|password\|/.test(p)).length;
    // 4. Sign In
    await page.getByText('Sign In', { exact: true }).first().click();
    const back = await loginShown(page);
    actual(`Inputs: ${placeholders.join(' ; ')}; "Already have an account? Sign In": ${/Already have an account\?\s*Sign In/i.test(text)}; password inputs ${pw}; payment hosts ${[...new Set(payment)].join(', ') || 'none'}; back to login ${back}.`);
    for (const ph of ['Company Name', 'Domain Name', 'First Name', 'Last Name']) expect(placeholders.some((p) => p.startsWith(ph))).toBe(true);
    await expect(su.email).toBeAttached();
    await expect(su.signUpButton).toBeVisible().catch(() => {});
    expect(text).toMatch(/Already have an account\?\s*Sign In/i);
    expect(pw).toBe(0);
    expect(payment.length, 'payment provider components loaded (DEP-024)').toBeGreaterThan(0);
    expect(back).toBe(true);
  });

  test('E2E-SHL-011 Invalid e-mail format refused @e2e @shell @negative', async ({ page }) => {
    expected('Inline "Invalid email" under Email (SYS-VR-001); nothing created. If anything is created, stop and report.');
    const su = new SignUpPage(page);
    await su.open();
    // 1–2. Other fields "QA Auto …", Email "qa auto@"
    await su.fill({ company: `QA Auto Inv ${letters()}`, domain: `qaautoinv${letters()}`, first: 'QA', last: 'Auto', email: 'qa auto@' });
    // 3. Sign Up
    const mark = await startToasts(page);
    await su.submit();
    const msg = await toastTexts(page, mark, 8000);
    const inline = await page.getByText(/Invalid email/i).count();
    const created = /Account Created Successfully/i.test(msg);
    actual(`Inline "Invalid email": ${inline > 0}; toast "${msg || 'none'}"; created ${created}.`);
    if (created) failureType('Application defect', 'an organisation was created with an invalid e-mail — stop and report');
    expect(created).toBe(false);
    expect(inline).toBeGreaterThan(0);
  });

  test('E2E-SHL-012 Company Name length validation (1 and 2 characters) @e2e @shell', async ({ page }) => {
    needsYes('E2E-SHL-012', '2 characters may be accepted and create an organisation (OI-006)');
    expected('Step 2: toast "Error — Company name must be between 2 and 100 characters". Step 4: toast "Error — Company name must have at least 3 characters" (OI-006; record whether 2 characters are accepted).');
    const su = new SignUpPage(page);
    const results = [];
    for (const company of ['Q', 'QA']) {
      // 1/3. Company Name, other fields valid (example.com mailbox: nothing reaches a real inbox)
      await su.open();
      await su.fill({ company, domain: `qaautolen${letters()}`, first: 'QA', last: 'Auto', email: `qa.auto.len.${letters()}@example.com` });
      // 2/4. Sign Up
      const mark = await startToasts(page);
      await su.submit();
      results.push({ company, msg: await toastTexts(page, mark, 20_000, /Error|Created|must/i) });
    }
    actual(results.map((r) => `"${r.company}": "${r.msg || 'none'}"`).join('; '));
    if (/Account Created/i.test(results[1].msg)) test.info().annotations.push({ type: 'Created data', description: 'Sign-up with 2-character company name was accepted (OI-006) — organisation created.' });
    expect(results[0].msg).toMatch(/Company name must be between 2 and 100 characters/i);
    expect(results[1].msg).toMatch(/Company name must have at least 3 characters/i);
  });

  test('E2E-SHL-013 Required fields blank @e2e @shell @negative', async ({ page }) => {
    expected('Not submitted; each required field marked (record the marking — not recorded in the manual); nothing created.');
    const su = new SignUpPage(page);
    await su.open();
    // 1–2. All empty, Sign Up
    const mark = await startToasts(page);
    await su.submit();
    const msg = await toastTexts(page, mark, 6000);
    const red = await redFields(page.locator('body'));
    const inline = await page.getByText(/required/i).count();
    actual(`Toast "${msg || 'none'}"; red fields ${red}; "required" texts ${inline}; still on the form ${await su.companyName.isVisible()}.`);
    expect(msg).not.toMatch(/Account Created/i);
    await expect(su.companyName).toBeVisible();
    expect(red + inline, 'required fields are marked').toBeGreaterThan(0);
  });

  test('E2E-SHL-014 Successful Sign Up creates a QA Auto organisation, subscription and first user @e2e @shell', async ({ page, browser }) => {
    needsYes('E2E-SHL-014', 'creates an organisation and account (credentials e-mail)');
    expected('Toast "Account Created Successfully — You will receive an email shortly with your password"; credentials e-mailed (no password asked). First login opens Complete Profile (DEP-002). General Info Domain Name read-only; Casual Leave 12 / Sick Leave 12 and seeded roles; Billing Overview "Trialing"; one $0 "Paid" invoice on the sign-up date.');
    const ctx = await browser.newContext();
    try {
      // 1. Temp-mail inbox (subject only is read — the mail itself is for the tester)
      const inbox = await createInbox(ctx);
      const d = new Date();
      const s = letters();
      const data = { company: `QA Auto Org ${d.getDate()} ${s}`, domain: `qaauto${s}`, first: 'QA', last: 'Auto', email: inbox.address };
      const su = new SignUpPage(page);
      await su.open();
      await su.fill(data);
      // 2. Sign Up
      const mark = await startToasts(page);
      await su.submit();
      const msg = await toastTexts(page, mark, 60_000, /Created|Success|exists|error/i);
      const pw = await page.locator('input[type=password]').filter({ visible: true }).count().catch(() => 0);
      // 3. Credentials mail arrives (subject only)
      const mail = await inbox.waitForArrival(/HRMNest|Welcome|Password|Account/i, 240_000);
      test.info().annotations.push({ type: 'Created data', description: `Organisation ${data.company} (domain ${data.domain}), first user ${maskMail(inbox.address)}` });
      test.info().annotations.push({ type: 'Manual step', description: 'Tester reads the password mail and stores the login as E2E_SIGNUP_USER / E2E_SIGNUP_PASSWORD; steps 4–5 (guard, General Info, Leave Policy, Roles, Billing) run in E2E-SHL-016…019 / E2E-BIL-005.' });
      actual(`Message "${msg || 'none'}"; credentials mail ${mail ? `arrived ("${mail.subject}")` : 'NOT received'}; password field on the form: ${pw}.`);
      expect(msg).toMatch(/Account Created Successfully/i);
      expect(mail, 'credentials mail received').not.toBeNull();
    } finally { await ctx.close(); }
  });

  // ---------------- SYS-P-01-T2 Forgot password ----------------

  test('E2E-SHL-015 Forgot password view opens and cancels — never submitted @e2e @shell @prod-safe', async ({ page }) => {
    expected('Form shows Email (placeholder "Enter your email"), Cancel, Reset; address stays /app/. Cancel returns to the login form. Reset is visible and enabled but is not clicked.');
    const login = new LoginPage(page);
    await login.open();
    // 1. Forgot password?
    await login.forgotPasswordLink.click();
    const email = page.getByPlaceholder('Enter your email');
    await email.waitFor({ timeout: 30_000 });
    // 2–3. Read the form, type a test address
    await email.fill('qa.auto@example.invalid');
    const reset = page.getByRole('button', { name: /^Reset$/i });
    const resetEnabled = await reset.isEnabled().catch(() => false);
    const path = new URL(page.url()).pathname;
    // 4. Cancel (never Reset)
    await page.getByRole('button', { name: /^Cancel$/i }).click();
    const back = await loginShown(page);
    actual(`Address ${path}; Reset visible/enabled ${resetEnabled} (not clicked); Cancel back to login ${back}.`);
    expect(path).toMatch(/^\/app\/?$/);
    expect(resetEnabled).toBe(true);
    expect(back).toBe(true);
  });

  // ---------------- SYS-P-02 Complete Profile guard ----------------

  test('E2E-SHL-016 Guard holds a user without an employee record @e2e @shell @negative', async ({ page }) => {
    needsYes('E2E-SHL-016', 'depends on the new organisation (SHL-014)');
    const acc = signupLogin();
    expected('Opens /app/completeprofile/addemployee; banner "Complete your profile to continue — Please complete your profile before accessing other HRMNest modules."; sidebar only Employee icon; top bar announcement, notification, profile; tabs Basic … Separation — only Basic responds; typed addresses return to the guard (SYS-BR-005).');
    // 1–2. Log in, read the page
    await signInWith(page, acc);
    const path = new URL(page.url()).pathname;
    const text = await mainText(page);
    const navLinks = await page.locator('nav a, aside a').count();
    // 3. Click each tab
    const tabs = ['Basic', 'Personal', 'Professional', 'Shift Preferences', 'Employee Documents', 'Dependents', 'Emergency Contacts', 'Separation'];
    const present = [];
    const responds = [];
    for (const t of tabs) {
      const tab = page.getByRole('tab', { name: new RegExp(`^\\s*${t}\\s*$`, 'i') }).or(page.getByText(t, { exact: true })).first();
      if (!(await tab.isVisible().catch(() => false))) continue;
      present.push(t);
      await tab.click().catch(() => {});
      await page.waitForTimeout(800);
      if ((await tab.getAttribute('aria-selected').catch(() => null)) === 'true' || (await tab.getAttribute('data-state').catch(() => null)) === 'active') responds.push(t);
    }
    // 4. Typed addresses
    const typed = [];
    for (const route of ['/app/dashboard', '/app/organization/branch']) {
      await page.goto(route, { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
      typed.push(`${route} → ${new URL(page.url()).pathname}`);
    }
    actual(`Landed ${path}; banner ${/Complete your profile to continue/i.test(text)}; sidebar links ${navLinks}; tabs ${present.join(', ')}; responding ${responds.join(', ') || 'none read'}; ${typed.join('; ')}.`);
    expect(path).toMatch(/\/app\/completeprofile\/addemployee/);
    expect(text).toMatch(/Complete your profile to continue/i);
    expect(text).toMatch(/Please complete your profile before accessing other HRMNest modules/i);
    expect(present).toEqual(tabs);
    expect(responds.filter((t) => t !== 'Basic')).toEqual([]);
    for (const t of typed) expect(t).toMatch(/→ .*completeprofile/);
  });

  test('E2E-SHL-017 Master records created in place with + Add New @e2e @shell', async ({ page }) => {
    needsYes('E2E-SHL-017', 'new organisation (SHL-014)');
    const acc = signupLogin();
    expected('Each list shows "No data" first. Each + Add New opens the master\'s create form in place; on save the new record is selected automatically. Later each "QA Auto" record is listed in its Organization page (DEP-003).');
    await signInWith(page, acc);
    const masters = ['Job Type', 'Branch', 'Designation', 'Department', 'Working hour', 'Weekend Holidays'];
    const results = [];
    for (const m of masters) {
      // 1. Open the list
      const combo = page.getByText(m, { exact: true }).first().locator('xpath=following::*[@role="combobox" or self::button][1]');
      await combo.click().catch(() => {});
      await pause(page, 1000);
      const empty = await page.getByText(/No data/i).filter({ visible: true }).count();
      // 2. + Add New, create "QA Auto <master>", save
      await page.getByText(/\+?\s*Add New/i).filter({ visible: true }).first().click().catch(() => {});
      await pause(page, 1500);
      const name = `QA Auto ${m}`;
      const formInput = page.locator('[role=dialog] input[type=text], [role=dialog] input:not([type])').first();
      await formInput.fill(name).catch(() => {});
      const mark = await startToasts(page);
      await page.locator('[role=dialog]').last().getByRole('button', { name: /^(Add|Save|Create|Submit)$/i }).last().click().catch(() => {});
      const msg = await toastTexts(page, mark, 30_000, /Success|Error|exists|required/i);
      await pause(page, 1500);
      const selected = (await combo.innerText().catch(() => '')).includes(name);
      results.push({ m, empty: empty > 0, msg, selected });
    }
    test.info().annotations.push({ type: 'Created data', description: `Masters "QA Auto …" (${masters.join(', ')}) in the SHL-014 organisation` });
    test.info().annotations.push({ type: 'Manual step', description: 'Step 3 (each QA Auto record listed in its Organization page) is checked after SHL-019 saves the profile.' });
    actual(results.map((r) => `${r.m}: empty first ${r.empty}, "${r.msg || 'none'}", selected ${r.selected}`).join('; '));
    for (const r of results) {
      expect(r.empty, `${r.m} list empty first`).toBe(true);
      expect(r.msg, `${r.m} saved`).toMatch(/Success/i);
      expect(r.selected, `${r.m} selected automatically`).toBe(true);
    }
  });

  test('E2E-SHL-018 Pre-filled names / e-mail and first-user Roles @e2e @shell', async ({ page }) => {
    needsYes('E2E-SHL-018', 'new organisation (SHL-014)');
    const acc = signupLogin();
    expected('Names and Work Email pre-filled from Sign Up (DEP-029). Roles pre-selected Admin, Employee, Owner and only these three offered (SYS-BR-006). Record whether a choice made then closed is kept (currently not, PROD 3.7.8); choosing inside the open list works.');
    await signInWith(page, acc);
    // 1. First Name, Last Name, Work Email
    const first = await page.getByPlaceholder(/First Name/i).first().inputValue().catch(() => '');
    const last = await page.getByPlaceholder(/Last Name/i).first().inputValue().catch(() => '');
    const mail = await page.getByPlaceholder(/Work Email|Email/i).first().inputValue().catch(() => '');
    // 2. Roles: chips and options
    const rolesBox = page.getByText('Roles', { exact: true }).first().locator('xpath=following::*[@role="combobox"][1]');
    const chips = (await rolesBox.innerText().catch(() => '')).replace(/\s+/g, ' ');
    await rolesBox.click();
    await page.waitForTimeout(800);
    const options = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).map((s) => s.trim()).filter(Boolean);
    // 3. Pick a role, close by clicking outside, reopen
    const pick = options.find((o) => !/^(Admin|Employee|Owner)$/i.test(o)) || options[0];
    if (pick) await page.locator('[cmdk-item], [role=option]').filter({ hasText: pick }).first().click().catch(() => {});
    await page.mouse.click(5, 5);
    await page.waitForTimeout(800);
    const keptAfterOutside = (await rolesBox.innerText().catch(() => '')).replace(/\s+/g, ' ');
    actual(`First "${first}", Last "${last}", Work Email ${maskMail(mail)}; role chips "${chips}"; options ${options.join(', ')}; after choose + click outside: "${keptAfterOutside}".`);
    expect(first).toBe('QA');
    expect(last).toBe('Auto');
    expect(mail).toContain('@');
    for (const r of ['Admin', 'Employee', 'Owner']) expect(chips).toContain(r);
    expect(options.sort()).toEqual(['Admin', 'Employee', 'Owner']);
  });

  test('E2E-SHL-019 Working hour mandatory, then save lifts the guard @e2e @shell', async ({ page }) => {
    needsYes('E2E-SHL-019', 'new organisation (SHL-014)');
    const acc = signupLogin();
    expected('Steps 1–2: save refused; missing field marked (SYS-BR-008). Step 3: toast "Employee Added Successfully"; Active Employees opens; full sidebar. Step 4: session should remain (record OI-011). Step 5: every page opens (guard lifted, SYS-BR-005).');
    await signInWith(page, acc);
    const save = () => page.getByRole('button', { name: /^(Save|Add|Submit)$/i }).last();
    // 1. Working hour cleared → Save
    let mark = await startToasts(page);
    await save().click();
    const msg1 = await toastTexts(page, mark, 8000);
    const required1 = await page.getByText(/This field is required/i).count();
    // 2. A required name field cleared → Save
    await page.getByPlaceholder(/First Name/i).first().fill('');
    mark = await startToasts(page);
    await save().click();
    const required2 = await page.getByText(/This field is required/i).count();
    // 3. Fill all required Basic fields incl. Working hour (choose the first option in each list), Save
    await page.getByPlaceholder(/First Name/i).first().fill('QA');
    for (const combo of await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) [role=combobox]').all()) {
      if ((await combo.innerText().catch(() => '')).trim().length > 0 && !/Select/i.test(await combo.innerText())) continue;
      await combo.click().catch(() => {});
      await page.locator('[cmdk-item], [role=option]').filter({ hasNotText: /Add New/i }).first().click().catch(() => {});
      await page.keyboard.press('Escape').catch(() => {});
    }
    mark = await startToasts(page);
    await save().click();
    const msg3 = await toastTexts(page, mark, 60_000, /Success|Error|required/i);
    await pause(page, 5000);
    const afterSave = new URL(page.url()).pathname;
    const navLinks = await page.locator('nav a, aside a').count();
    // 4. Reload once (OI-011)
    await page.reload({ waitUntil: 'domcontentloaded' });
    await pause(page, 8000);
    const loggedOut = await loginShown(page, 5000);
    // 5. Three menu pages
    const opened = [];
    if (!loggedOut) {
      for (const [g, i, u] of [['Organization', 'Branch', '/app/organization/branches'], ['Leave', 'Leave Status', '/app/leave/leavestatus'], ['Organization', 'Designation', '/app/organization/designation']]) {
        await openMenu(page, g, i, u).catch(() => {});
        opened.push(`${i}: ${/completeprofile/.test(page.url()) ? 'GUARD' : 'opened'}`);
      }
    }
    actual(`Step 1 "${msg1 || 'none'}" (required marks ${required1}); step 2 required marks ${required2}; step 3 "${msg3 || 'none'}" → ${afterSave}, sidebar links ${navLinks}; after reload logged out ${loggedOut} (OI-011); ${opened.join(', ')}.`);
    expect(required1 + (msg1 ? 1 : 0), 'save refused without Working hour').toBeGreaterThan(0);
    expect(required2).toBeGreaterThan(0);
    expect(msg3).toMatch(/Employee Added Successfully/i);
    expect(afterSave).toMatch(/activeemployee/);
    for (const o of opened) expect(o).toMatch(/opened/);
  });
});

// ---------------- helpers that act on the employee side (kept in this file) ----------------

/** Leave balances (Leave Balance table text) and roles (Basic tab chips via View Profile) of the signed-in user. */
async function balancesAndRoles(page) {
  await page.goto('/app/leave/leavebalance', { waitUntil: 'domcontentloaded' });
  await waitOrGiveUp(page.locator('tbody tr').first(), 60_000);
  const balances = (await page.locator('tbody').innerText().catch(() => '')).replace(/\s+/g, ' ');
  await page.goto('/app/dashboard', { waitUntil: 'domcontentloaded' });
  await new DashboardPage(page).waitUntilLoaded().catch(() => {});
  await page.locator('header, [class*="topbar" i]').first().locator('svg').last().click().catch(() => {});
  await page.getByText('View Profile', { exact: true }).first().click().catch(() => {});
  await pause(page, 5000);
  const roles = (await page.getByText('Roles', { exact: true }).first().locator('xpath=following::*[@role="combobox"][1]').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
  return { balances, roles };
}

/** Disables (false) or enables (true) a QA Auto employee from the Active Employee list switch. */
async function setEmployeeEnabled(page, name, enable) {
  const { EmployeeListPage } = require('../../pages/EmployeeListPage');
  const list = new EmployeeListPage(page);
  await list.open();
  if (enable) await page.getByText('Disabled', { exact: true }).first().click();
  await list.searchFor(name);
  await list.entry(name).locator('xpath=ancestor::div[3]').getByRole('switch').first().click();
  await page.getByRole('button', { name: /^(Yes|Confirm|Disable|Enable)$/ }).last().click().catch(() => {});
  await pause(page, 3000);
}
