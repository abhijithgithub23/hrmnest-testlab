// ------------------------------------------------------------------
// Signs ONE test account in to HRMNest and prints its session as one line of
// JSON. It is a helper process started by utils/accountSessions.js; testers
// never run it themselves.
//
// Why a separate process: Playwright records a trace of everything a test does,
// including what is typed into fields. Signing in here, outside the test, keeps
// passwords out of every trace, screenshot and report.
//
// One sign-in attempt only, never retried, so a wrong password can never lock
// an account. It runs without a window: it prepares the run, it is not a test.
//
// Input:  SIGN_IN_ROLE=<account key from config/accountRoles.js>, plus ENV and the
//         <ENV>_<ACCOUNT>_USER / _PASSWORD values the dashboard sets for the run.
// Output: {"ok":true,"state":{…},"tenant":"firescue","user":"…","build":"3.7.18(…)"}
//         or {"ok":false,"problem":"<why, in plain words>"}
// ------------------------------------------------------------------
const { chromium } = require('@playwright/test');
const { env, accounts } = require('../config/environments');
const { roleByKey } = require('../config/accountRoles');
const { installWriteGuard } = require('./writeGuard');
const { readBuildNumber, signedInUser } = require('./app');
const { LoginPage } = require('../pages/LoginPage');

async function signIn(roleKey) {
  const role = roleByKey(roleKey);
  if (!role) return { ok: false, problem: `Unknown test account "${roleKey}".` };
  let username;
  let password;
  try {
    username = accounts[roleKey].username;
    password = accounts[roleKey].password;
  } catch {
    return { ok: false, problem: `No login chosen for the ${role.label} account on ${env.name}: add it in My HRMNest logins and pick it under "Run as".` };
  }
  // Never let the password appear in a message, even inside an error text
  const hide = (text) => String(text || '').split(password).join('***');

  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ baseURL: env.appUrl, serviceWorkers: 'block', timezoneId: 'Asia/Kolkata', locale: 'en-IN' });
    const page = await context.newPage();
    await installWriteGuard(page, 'read-only', () => {});   // signing in only reads

    const loginPage = new LoginPage(page);
    await loginPage.open();
    await loginPage.usernameInput.fill(username);
    await loginPage.passwordInput.fill(password);
    // The app first asks which organisation the account belongs to ("tenant")
    const userCheck = page.waitForResponse((r) => r.url().includes('/v4/login') && r.url().includes('user='), { timeout: 30_000 }).catch(() => null);
    await loginPage.loginButton.click();
    const answer = await userCheck;
    const body = answer ? await answer.json().catch(() => ({})) : {};
    if (body.tenant === 'not_found') {
      return { ok: false, problem: `HRMNest does not know the ${role.label} login on ${env.name} (no organisation found). Check it in My HRMNest logins.` };
    }

    // Signed in (the app shows its build number) or refused (red message)?
    const outcome = await Promise.race([
      page.getByText(/Build Number/).first().waitFor({ state: 'attached', timeout: 90_000 }).then(() => 'in'),
      page.getByText(/Invalid User Credentials|Login Failed/i).first().waitFor({ timeout: 90_000 }).then(() => 'refused'),
    ]).catch(() => 'timeout');
    if (outcome === 'refused') return { ok: false, problem: `HRMNest refused the ${role.label} login on ${env.name}. Check it in My HRMNest logins (it is never tried twice, to avoid a lock-out).` };
    if (outcome === 'timeout') return { ok: false, problem: `HRMNest did not finish signing in the ${role.label} account on ${env.name} (server slow or down).` };

    // Wait until the app has stored its sign-in, then keep the session
    await page.waitForFunction(() => !!localStorage.getItem('ncs_rlm'), null, { timeout: 15_000 }).catch(() => {});
    const build = await readBuildNumber(page).catch(() => '');
    const user = (await signedInUser(page).catch(() => ({ name: '' }))).name;
    return { ok: true, state: await context.storageState(), tenant: body.tenant || '', user, build };
  } catch (err) {
    return { ok: false, problem: `Signing in the ${role.label} account failed: ${hide(String(err.message).split('\n')[0])}` };
  } finally {
    await browser.close();
  }
}

signIn(process.env.SIGN_IN_ROLE)
  .catch((err) => ({ ok: false, problem: `Signing in failed: ${String(err.message).split('\n')[0]}` }))
  .then((result) => process.stdout.write(JSON.stringify(result) + '\n'));
