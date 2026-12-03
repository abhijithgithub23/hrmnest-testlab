// ------------------------------------------------------------------
// Page object: Add Employee — Basic tab (manual pages EMP-P-03, EMP-P-03-W1)
// Opened from Employee Profile › Active Employee › + Add Employee › Add Employee.
// Drop-downs are "Select" buttons that open a searchable list.
// ------------------------------------------------------------------
const { expect } = require('@playwright/test');

class AddEmployeePage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.firstName = page.getByPlaceholder('Enter First Name');
    this.lastName = page.getByPlaceholder('Enter Last Name');
    this.workEmail = page.getByPlaceholder('Enter Official Email');
    this.addButton = page.getByRole('button', { name: 'Add', exact: true });
  }

  /** Active Employees › + Add Employee › Add Employee */
  async open() {
    // an organisation with an empty Job Type / Branch / Designation / Department list gets one QA item first (once
    // per run), so the form can always be filled with the organisation's own data (2-Dec-2026: nothing fixed)
    await require('../utils/orgOptions').ensureListsNotEmpty(this.page).catch(() => {});
    await this.page.goto('/app/employeeprofile/activeemployee', { waitUntil: 'domcontentloaded' });
    await this.page.getByRole('button', { name: /Add Employee/ }).first().click();
    await this.page.getByRole('menuitem', { name: 'Add Employee' }).click();
    await expect(this.page).toHaveURL(/addemployee/);
    await expect(this.firstName).toBeVisible();
  }

  /**
   * Finds the control that sits directly under a label on screen, e.g. the "Select"
   * button under "Branch*". (The form's code does not link labels to their fields,
   * so we use their position: the nearest control below the label.)
   */
  async controlUnder(label, selector) {
    const index = await this.page.evaluate(({ label, selector }) => {
      const pattern = new RegExp(`^${label}\\s*\\*?$`, 'i');   // "Working hour" = "Working Hour" (2-Dec-2026)
      const labelEl = [...document.querySelectorAll('div, span, label, p')]
        .find((e) => e.childElementCount === 0 && pattern.test(e.textContent.trim()) && e.offsetParent !== null
          && !e.closest('nav, aside, [role="dialog"]'));          // ignore the sidebar menu and open pop-ups
      if (!labelEl) return -1;
      const l = labelEl.getBoundingClientRect();
      const controls = [...document.querySelectorAll(selector)];
      let best = -1; let bestScore = Infinity;
      controls.forEach((c, i) => {
        const r = c.getBoundingClientRect();
        if (!r.width || r.top < l.top) return;                 // must be visible and below the label
        const score = (r.top - l.bottom) + Math.abs(r.left - l.left) * 0.5;
        if (score < bestScore) { bestScore = score; best = i; }
      });
      return best;
    }, { label, selector });
    if (index < 0) throw new Error(`No control found under the label "${label}"`);
    return this.page.locator(selector).nth(index);
  }

  /** The "Select" button of a drop-down, found by its label text, e.g. "Branch". */
  async dropdown(label) {
    const escapedLabel = String(label).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const select = this.page.locator('[role="combobox"]').filter({
      hasText: new RegExp(`^\\s*Select\\s+${escapedLabel}\\s*\\*?$`, 'i'),
    }).filter({ visible: true });
    if (await select.count()) return select.first();
    return this.controlUnder(label, '[role="combobox"]');
  }

  /** Opens a drop-down and picks the option with this exact text. */
  async choose(label, option) {
    await this.page.keyboard.press('Escape');                     // close any list that is still open
    await (await this.dropdown(label)).scrollIntoViewIfNeeded();
    await (await this.dropdown(label)).click();
    await this.page.locator('[cmdk-item]').filter({ hasText: new RegExp(`^\\s*${option.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`) }).first().click();
  }

  /**
   * A master list (Job Type, Branch, Designation, Department): the preferred QA option when this organisation has it,
   * else the first real option (never "Add New"). Returns the text actually chosen. Every tester's organisation has
   * its own masters, so no name is fixed in the code (2-Dec-2026): the tester's Test Data or the organisation's own list.
   */
  async chooseMaster(label, preferred) {
    await this.page.keyboard.press('Escape');
    await (await this.dropdown(label)).scrollIntoViewIfNeeded();
    await (await this.dropdown(label)).click();
    const items = this.page.locator('[cmdk-item]').filter({ hasNotText: /Add New/i });
    await items.first().waitFor({ timeout: 15_000 }).catch(() => {});
    const exact = preferred ? items.filter({ hasText: new RegExp(`^\\s*${String(preferred).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`) }) : null;
    const pick = exact && (await exact.count()) ? exact.first() : items.first();
    if (!(await pick.count())) throw new Error(`Test-data issue: the "${label}" list has no option to choose (only "Add New"), and Test Lab could not create one`);
    const text = (await pick.innerText()).trim();
    await pick.click();
    return text;
  }

  /** Opens a drop-down and picks its first real option (skips "Add New"). Returns the option text. */
  async chooseFirst(label) {
    await this.page.keyboard.press('Escape');
    await (await this.dropdown(label)).scrollIntoViewIfNeeded();
    await (await this.dropdown(label)).click();
    const item = this.page.locator('[cmdk-item]').filter({ hasNotText: /Add New/i }).first();
    const text = (await item.innerText()).trim();
    await item.click();
    return text;
  }

  /** All option texts of a drop-down (the list is closed again afterwards). */
  async options(label) {
    await this.page.keyboard.press('Escape');
    await (await this.dropdown(label)).click();
    // only the OPEN list (a closed list's items can stay in the page: 2-Dec-2026, Work Permit read Title's options too)
    const texts = (await this.page.locator('[cmdk-item]').filter({ visible: true }).allInnerTexts()).map((t) => t.trim());
    await this.page.keyboard.press('Escape');
    return texts;
  }

  /**
   * Picks a date in the calendar under the label, like a person would:
   * open the calendar, press "next month" monthsAhead times, click the day.
   */
  async pickDate(label, { monthsAhead = 0, day }) {
    await this.page.keyboard.press('Escape');
    const opener = await this.controlUnder(label, 'button, input');
    await opener.scrollIntoViewIfNeeded();
    await opener.click();
    const calendar = this.page.locator('[role="dialog"]').last();
    await expect(calendar).toBeVisible();
    for (let i = 0; i < monthsAhead; i++) {
      // the "›" arrow is the last button in the calendar header
      await calendar.locator('button[name="next-month"], button[aria-label*="next" i], .rdp-nav_button_next').first().click()
        .catch(async () => { const navs = calendar.locator('button:has(svg)'); await navs.nth(1).click(); });
    }
    // Click the day of the shown month (skip greyed days of the neighbouring months)
    const dayIndex = await calendar.evaluate((cal, day) => {
      const cells = [...cal.querySelectorAll('button, [role="gridcell"]')];
      return cells.findIndex((c) => c.textContent.trim() === String(day) && !/outside/i.test(c.className + ' ' + (c.parentElement?.className || '')) && !c.disabled);
    }, day);
    if (dayIndex < 0) throw new Error(`Day ${day} not found in the ${label} calendar`);
    await calendar.locator('button, [role="gridcell"]').nth(dayIndex).click();
    await this.page.keyboard.press('Escape');
  }

  /**
   * Picks an exact date (YYYY-MM-DD), in the past or the future, like a person would: open the calendar, press
   * "previous month" / "next month" until the month is shown, click the day. The calendar opens on the current month.
   * Used by test data that needs a fixed joining or confirmation date (leave cases, 2-Dec-2026).
   */
  async pickExactDate(label, iso) {
    const m = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) throw new Error(`pickExactDate: "${iso}" is not YYYY-MM-DD`);
    const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
    const now = new Date();
    const diff = (y * 12 + (mo - 1)) - (now.getFullYear() * 12 + now.getMonth());
    if (diff >= 0) return this.pickDate(label, { monthsAhead: diff, day: d });
    await this.page.keyboard.press('Escape');
    const opener = await this.controlUnder(label, 'button, input');
    await opener.scrollIntoViewIfNeeded();
    await opener.click();
    const calendar = this.page.locator('[role="dialog"]').last();
    await expect(calendar).toBeVisible();
    for (let i = 0; i < -diff; i++) {
      // the "‹" arrow is the first button in the calendar header
      await calendar.locator('button[name="previous-month"], button[aria-label*="prev" i], .rdp-nav_button_previous').first().click()
        .catch(async () => { const navs = calendar.locator('button:has(svg)'); await navs.nth(0).click(); });
    }
    const dayIndex = await calendar.evaluate((cal, day) => {
      const cells = [...cal.querySelectorAll('button, [role="gridcell"]')];
      return cells.findIndex((c) => c.textContent.trim() === String(day) && !/outside/i.test(c.className + ' ' + (c.parentElement?.className || '')) && !c.disabled);
    }, d);
    if (dayIndex < 0) throw new Error(`Day ${d} not found in the ${label} calendar (${iso})`);
    await calendar.locator('button, [role="gridcell"]').nth(dayIndex).click();
    await this.page.keyboard.press('Escape');
  }

  /** Clicks the ID shown after "Auto-Generated ID:" in the pop-up that opens after choosing a Job Type. */
  async acceptAutoGeneratedId() {
    const popup = this.page.getByText('Auto-Generated ID:');
    await expect(popup).toBeVisible();
    const idText = popup.locator('xpath=following-sibling::*[1]');
    const id = (await idText.innerText()).trim();
    await idText.click();
    await expect(popup).toBeHidden();
    return id;
  }

  async tickSupervisorNotApplicable() {
    await this.page.getByText('Not Applicable', { exact: true }).click();
  }

  async save() {
    await this.addButton.click();
  }
}

module.exports = { AddEmployeePage };
