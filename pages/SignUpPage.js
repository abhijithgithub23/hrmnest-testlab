// ------------------------------------------------------------------
// Page object: Sign Up form (manual page SYS-P-01-T1)
// Opened from the Login page link "Don't have an account? Sign Up".
// Fields (all required): Company Name, Company Domain, First Name,
// Last Name, Email. Button: "Sign Up". There is no password field:
// the password is e-mailed after sign-up.
// ------------------------------------------------------------------
const { expect } = require('@playwright/test');
const { LoginPage } = require('./LoginPage');

class SignUpPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.companyName = page.getByPlaceholder('Company Name');
    this.companyDomain = page.getByPlaceholder('Domain Name');
    this.firstName = page.getByPlaceholder('First Name');
    this.lastName = page.getByPlaceholder('Last Name');
    this.email = page.locator('input[type="email"], input[placeholder="Email"], input[aria-label="Email"]').first();
    this.visibleEmail = page.locator('input[type="email"]:visible, input[placeholder="Email"]:visible, input[aria-label="Email"]:visible').first();
    this.signUpButton = page.getByRole('button', { name: 'Sign Up' });
  }

  /** Opens the Login page and clicks the "Sign Up" link. */
  async open() {
    const login = new LoginPage(this.page);
    await login.open();
    await login.signUpLink.click();
    await expect(this.companyName).toBeVisible();
  }

  /** Fills the five fields. Pass only the values you want; others stay empty. */
  async fill({ company = '', domain = '', first = '', last = '', email = '' }) {
    await this.companyName.fill(company);
    await this.companyDomain.fill(domain);
    await this.firstName.fill(first);
    await this.lastName.fill(last);
    await this.visibleEmail.fill(email);
  }

  async submit() {
    await this.signUpButton.click();
  }

  /** The newest toast / message text on screen, or '' if none. */
  async messageText() {
    const toast = this.page.locator('[role="alert"], [class*="toast" i], li[data-sonner-toast]').last();
    return (await toast.count()) ? (await toast.innerText()).replace(/\s+/g, ' ').trim() : '';
  }
}

module.exports = { SignUpPage };
