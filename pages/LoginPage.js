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
    const userCheck = this.page
      .waitForResponse((r) => r.url().includes('/v4/login') && r.url().includes('user='), { timeout: 15_000 })
      .catch(() => null);
    await this.loginButton.click();
    const response = await userCheck;
    const body = response ? await response.json().catch(() => ({})) : {};
    if (body.tenant === 'not_found') {
      failureType('Test-data issue', 'the server found no organisation for this account (tenant: not_found); the account may have been removed or the server reset');
    }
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
