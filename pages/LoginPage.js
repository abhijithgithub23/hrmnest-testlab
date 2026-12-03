// ------------------------------------------------------------------
// Page object: Login page (manual page SYS-P-01)
// Fields: Username*, Password* (with eye icon), button "Login",
// link "Forgot password?", link "Sign Up".
// ------------------------------------------------------------------
const { expect } = require('@playwright/test');
const { failureType } = require('../utils/testCase');

class LoginPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.usernameInput = page.getByPlaceholder('Username');
    this.passwordInput = page.getByPlaceholder('Password');
    this.loginButton = page.getByRole('button', { name: 'Login' });
    this.forgotPasswordLink = page.getByText('Forgot password?');
    this.signUpLink = page.getByText('Sign Up', { exact: true });
  }

  /**
   * Opens the application at /app/ (shows the Login form when signed out) and waits for the form.
   * Note: signing in from the address /app/login shows the 404 "Oops" page on US13 3.7.17
   * (27-Nov-2026), while /app/ goes to the Dashboard — users enter through /app/.
   */
  async open() {
    await this.page.goto('/app/', { waitUntil: 'domcontentloaded' });
    await expect(this.usernameInput).toBeVisible({ timeout: 150_000 });   // slow first load on some days
  }

  /**
   * Types the username and password (clearing anything the browser filled in) and clicks Login.
   * The app first asks the server which organisation the user belongs to. If the server answers
   * "tenant: not_found", the account does not exist on this server: the report then says so
   * (Test-data issue) instead of a vague timeout.
   */
  async login(username, password) {
    await this.usernameInput.fill('');
    await this.usernameInput.fill(username);
    await this.passwordInput.fill('');
    await this.passwordInput.fill(password);
    // US13 first asks GET /v4/login?user=… (which organisation); US3 3.10.x has no such call and posts straight to
    // /api/auth/login (utils/api.js). Waiting only for the US13 call stalled every US3 sign-in for 15 s, long enough
    // for a refusal toast to come and go before the test looked for it (SMK-LGN-03, 3-Dec-2026).
    const userCheck = this.page
      .waitForResponse((r) => (r.url().includes('/v4/login') && r.url().includes('user=')) || /\/api\/auth\/login/.test(r.url()), { timeout: 15_000 })
      .catch(() => null);
    // HRMNest's own answers to the sign-in (status and message), to explain a sign-in that goes nowhere
    const answers = [];
    const onAnswer = async (r) => {
      const u = r.url(); if (!/\/(v4|api)\/(login|public_key|auth|token)/i.test(u)) return;
      let msg = ''; try { const j = await r.json(); msg = j.message || j.error || j.msg || (typeof j.data === 'string' ? j.data : ''); } catch { /* not JSON */ }
      answers.push({ status: r.status(), path: new URL(u).pathname, msg: String(msg || '').slice(0, 160) });
    };
    this.page.on('response', onAnswer);
    await this.loginButton.click();
    const response = await userCheck;
    const body = response ? await response.json().catch(() => ({})) : {};
    if (body.tenant === 'not_found') {
      failureType('Test-data issue', 'the server found no organisation for this account (tenant: not_found); the account may have been removed or the server reset');
    }
    // In the background (the test goes on at once): a sign-in that has not left the login page after 30 s is named
    // in the result with HRMNest's own words — US3 3.10.5 (3-Dec-2026) left an Employee on the login page with no
    // message the test knew, and the result only said "the page address was …". A test that expects a refusal
    // (wrong password) passes as before; the note matters only when a test fails.
    const who = String(username).replace(/^(.{2}).*?(@.*)?$/, (m, a, d) => `${a}•••${d || ''}`);
    (async () => {
      const inside = await this.page.waitForURL((u) => /\/app\/(dashboard|completeprofile)/i.test(u.pathname), { timeout: 30_000 }).then(() => true).catch(() => false);
      this.page.off('response', onAnswer);
      if (inside || this.page.isClosed()) return;
      if (!(await this.usernameInput.isVisible().catch(() => false))) return;     // went somewhere else (not the login form)
      const shown = (await this.page.locator('.rnc__notification-item, [role="alert"], [class*="toast" i], li[data-sonner-toast]').allInnerTexts().catch(() => []))
        .map((t) => t.replace(/\s+/g, ' ').trim()).filter(Boolean).join(' / ');
      const told = answers.filter((a) => a.status >= 400 || a.msg).map((a) => `${a.path} answered ${a.status}${a.msg ? ` "${a.msg}"` : ''}`).join('; ');
      try {
        failureType('Test-data issue', `HRMNest did not sign in ${who}: still on the login page 30 s after Login — ${shown ? `message "${shown}"` : 'no message on screen'}${told ? `; ${told}` : ''}. Check this login in My HRMNest logins (password changed, account disabled, or not in this organisation).`);
      } catch { /* the test has already ended */ }
    })().catch(() => {});
    return body;
  }

  /** True when the login form is on screen. */
  async isShown() {
    return this.usernameInput.isVisible();
  }

  /** The eye icon: a clickable box (with the eye picture) next to the password input. */
  eyeIcon() {
    return this.passwordInput.locator('xpath=..').locator('div.cursor-pointer');
  }
}

module.exports = { LoginPage };
