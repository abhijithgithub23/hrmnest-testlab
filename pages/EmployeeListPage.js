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
}

module.exports = { EmployeeListPage };
