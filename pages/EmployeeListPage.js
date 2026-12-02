// ------------------------------------------------------------------
// Page object: Active Employees list (manual page EMP-P-01)
// Cards show ID, name, designation, department, branch; a table view
// is available with the icon next to the filter.
// ------------------------------------------------------------------
const { expect } = require('@playwright/test');
const { pause } = require('../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

class EmployeeListPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.search = page.getByPlaceholder(/Search by Name/i);
  }

  async open() {
    await this.page.goto('/app/employeeprofile/activeemployee', { waitUntil: 'domcontentloaded' });
    await expect(this.page.getByText('Active Employees').first()).toBeVisible();
  }

  /** Types the name in the top search box and presses Enter. */
  async searchFor(name) {
    await this.search.fill(name);
    await this.search.press('Enter');
    await pause(this.page, 2000);
  }

  /** The card (or row) that contains this text. */
  entry(text) {
    return this.page.getByText(text, { exact: true }).first();
  }

  /** The employee's card (US13 3.7.19: data-testid="card"), else the row. */
  card(text) {
    return this.page.locator('[data-testid="card"], tbody tr').filter({ hasText: text }).first();
  }

  /**
   * Opens the employee's profile. Until 3.7.18 a click on the name opened it; on 3.7.19 the card itself opens nothing
   * (screen map, 2-Dec-2026) and the profile opens with the card's pencil — the last icon at the top of the card (the
   * first is the QR code). Tries the name first, so both kinds of build work.
   */
  async openProfile(text) {
    const before = this.page.url();
    await this.entry(text).click();
    await this.page.waitForURL((u) => u.toString() !== before, { timeout: 4000 }).catch(() => {});
    if (this.page.url() !== before) return;
    await this.card(text).locator('div.cursor-pointer:has(svg), button:has(svg)').last().click();
    await this.page.waitForURL((u) => u.toString() !== before, { timeout: 20_000 });
  }
}

module.exports = { EmployeeListPage };
