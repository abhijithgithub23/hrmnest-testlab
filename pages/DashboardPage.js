// ------------------------------------------------------------------
// Page object: the application shell after sign-in
// (Dashboard, top bar with the user's name/e-mail, sidebar, Build Number).
// Manual pages DSH-P-01, SYS-P-03, SYS-P-04.
// ------------------------------------------------------------------
const { expect } = require('@playwright/test');

class DashboardPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.buildNumber = page.getByText(/Build Number/i);
    this.switchToAdminView = page.getByRole('button', { name: 'Switch to Admin View' });
    this.sidebar = page.locator('aside, nav').first();
    this.signedInIdentity = page.locator('p.text-xs.truncate').first();
  }

  /** Waits for the Dashboard route and the signed-in identity in the app shell. */
  async waitUntilLoaded() {
    // US3 can keep the dashboard at /app/ after sign-in; the signed-in identity proves the app shell loaded.
    await expect(this.page).toHaveURL(/\/app\/(?:dashboard)?\/?(?:[?#].*)?$/, { timeout: 45_000 });
    await expect(this.signedInIdentity).toBeVisible({ timeout: 45_000 });
  }

  /** Returns the build text, e.g. "3.7.17(20261124)". */
  async readBuildNumber() {
    const text = await this.buildNumber.innerText();
    return text.replace(/Build Number:\s*/i, '').trim();
  }

  /** A sidebar item by its visible name, e.g. "Organization". */
  sidebarItem(name) {
    return this.page.getByText(name, { exact: true }).first();
  }

  /** The signed-in user's e-mail shown in the top bar (small truncated text, top-right). */
  signedInEmail(email) {
    return this.page.locator('p.text-xs.truncate', { hasText: email }).first();
  }

  /** Opens the profile menu with the chevron (⌄) next to the name/e-mail and clicks "Log out". */
  async logout(email) {
    const profileBlock = this.signedInEmail(email).locator('xpath=ancestor::div[2]');
    await profileBlock.locator('svg').last().click();          // the ⌄ chevron
    await this.page.getByText('Log out', { exact: true }).click();
  }
}

module.exports = { DashboardPage };
