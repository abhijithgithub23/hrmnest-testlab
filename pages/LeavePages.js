// ------------------------------------------------------------------
// Page objects: Apply Leave (LEV-P-03) and Leave Status (LEV-P-01).
// Apply Leave: Leave Type* (list) must be chosen first — the dates stay
// disabled until then. Start Date*, End Date* (calendars), Leave Duration
// (Full Day / First Half / Second Half), Reason, Reset, Submit.
// ------------------------------------------------------------------
const { expect } = require('@playwright/test');
const { pickDate } = require('../utils/datePicker');
const { pause } = require('../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

class ApplyLeavePage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.leaveType = page.getByRole('combobox').first();
    this.startDate = page.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).nth(0);
    this.endDate = page.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).nth(1);
    this.reason = page.locator('textarea[name="reason_for_leave"]');
    this.numberOfLeaves = page.getByPlaceholder('Number of Leaves');
    this.submitButton = page.getByRole('button', { name: 'Submit', exact: true });
  }

  async open() {
    await this.page.goto('/app/leave/applyleave', { waitUntil: 'domcontentloaded' });
    await expect(this.submitButton).toBeVisible();
  }

  async chooseType(name) {
    await this.leaveType.click();
    await this.page.locator('[cmdk-item]').filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).first().click();
  }

  /** Start and end date (same day = one-day leave). End is picked after start, as a person would. */
  async chooseDates(start, end = start) {
    await pickDate(this.page, this.startDate, start);
    await pickDate(this.page, this.endDate, end);
  }

  async submit() { await this.submitButton.click(); }

  /** Newest toast text, '' if none. */
  async toastText() {
    const t = this.page.locator('.rnc__notification-item, [role="alert"], [class*="toast" i], li[data-sonner-toast]').last();
    return (await t.count()) ? (await t.innerText()).replace(/\s+/g, ' ').trim() : '';
  }
}

class LeaveStatusPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.switchToAdmin = page.getByRole('button', { name: 'Switch to Admin View' });
    this.search = page.getByPlaceholder(/Search by Name/i);
  }

  async open() {
    await this.page.goto('/app/leave/leavestatus', { waitUntil: 'domcontentloaded' });
    await expect(this.page.getByText('Leave Status').first()).toBeVisible();
    await pause(this.page, 1500);
  }

  /** The table row that contains all these texts. */
  row(...texts) {
    let r = this.page.locator('tr');
    for (const t of texts) r = r.filter({ hasText: t });
    return r.first();
  }

  /** All start dates (as listed) in the current table. */
  async listedStartDates() {
    return this.page.locator('tbody tr').evaluateAll((rows) => rows.map((r) => r.innerText));
  }
}

module.exports = { ApplyLeavePage, LeaveStatusPage };

