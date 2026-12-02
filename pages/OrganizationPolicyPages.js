// ------------------------------------------------------------------
// Page objects: Organization "policy" screens (B01_Organization_Setup.md).
//  • Working hours      ORG-P-07 (list, M1 Add, M2 Edit, M3 Delete)  /app/organization/workinghours
//    Add / Edit dialog: Name*, Start Time*, End Time* ("Pick a Time" hour / minute / am-pm scroller),
//    Cancel, Submit. Row icons: pencil (edit), trash (delete).
//  • Shifts             ORG-P-08 (-M1, -M1a Add Spots, -M1b Copy to days, -M2, -M3)  /app/organization/shiftpolicy
//    (extends ShiftListPage from ShiftPages.js with the list / edit / spot-block locators)
//  • Weekend Policy     ORG-P-10 (-M1 Add, -M2 Edit, -M3 View Branches, -M4 Delete)  /app/organization/weekendpolicy
//    + the "Weekend Holidays" multi-select on the employee profile, where a policy is ticked.
//  • Attendance Policy  ORG-P-11 (-W1 step 1, -W2 Preview, -M1 Edit, -M2 View Branches)  /app/organization/attendancepolicy
//  • Holiday Policy     ORG-P-12 (-T1 Company / -T2 Optional tabs, -M1 … -M4)  /app/organization/holidaypolicy
//  • Leave Policy       Leave Builder (Basic / Advanced: Basic Information, Levels of Approval,
//    Entitlement, Applicable to, Restrictions)  /app/organization/leavepolicy
// The open form is always the last [role=dialog] (utils/sanity dialog()); fields are found by label
// with utils/sanity field / fill / choose, which stay where they are.
// ------------------------------------------------------------------
const { expect } = require('@playwright/test');
const { openMenu, dialog, field } = require('../utils/sanity');
const { ShiftListPage } = require('./ShiftPages');
const { pause } = require('../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

/** Shared parts of the Organization list screens (table, pager, View Branches, popups). */
class OrgListScreen {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.rows = page.locator('tbody tr');
    this.firstColumnCells = page.locator('tbody tr td:first-child');
    this.pager = page.getByText(/\d+ to \d+ of \d+/).first();
    this.noDataMessage = page.getByText('No data found!').first();
    /** Items of the open dropdown / multi-select. */
    this.options = page.locator('[cmdk-item], [role=option]');
    /** Filter panel (popover or dialog) after the funnel is clicked. */
    this.filterPanel = page.locator('[role=dialog], [data-radix-popper-content-wrapper]').last();
    this.clearButton = page.getByRole('button', { name: /Clear/i }).first();
  }

  /** The open dialog / drawer (last one). */
  form() { return dialog(this.page); }

  /** First list row that contains the text. */
  row(text) { return this.rows.filter({ hasText: text }).first(); }

  /** Trailing (actions) cell of a row. */
  lastCell(row) { return row.locator('td').last(); }

  /** "View Branches" link inside a row. */
  viewBranches(row) { return row.getByText(/View Branches/i); }

  /** Column header text (click = sort). */
  header(name) { return this.page.getByText(name, { exact: true }).first(); }

  /** The ⓘ icon after the page title. */
  helpIcon(title) { return this.page.getByText(title).first().locator('xpath=following::*[name()="svg"][1]'); }

  helpText(text) { return this.page.getByText(text).first(); }

  /** Confirmation / dialog button (last match on the page). */
  confirmButton(name) { return this.page.getByRole('button', { name }).last(); }

  /** "Done" / "Close" button of the View Branches window. */
  doneOrCloseButton(d) { return d.getByRole('button', { name: /Done|Close/i }).first(); }

  /** Cancel button of a form. */
  cancelButton(d) { return d.getByRole('button', { name: /^Cancel$/i }); }

  requiredMessages(d) { return d.getByText('This field is required'); }
}

// ======================= ORG-P-07 Working hours =======================

class WorkingHoursPage extends OrgListScreen {
  constructor(page) {
    super(page);
    this.addButton = page.getByRole('button', { name: /Add Working/i }).first();
    this.searchBox = page.getByPlaceholder(/Search/i).first();
    this.nightShiftSwitch = page.getByText(/Enable night shift/i).first().locator('xpath=following::*[@role="switch"][1]');
  }

  /** Organization › Working hours from the sidebar (address as fallback). */
  async open() {
    await openMenu(this.page, 'Organization', 'Working hours', '/app/organization/workinghours');
  }

  /** The two "Pick a Time" inputs of the dialog (0 = start, 1 = end). */
  timeInputs(d) { return d.getByPlaceholder('Pick a Time'); }

  /** The open scroller's columns: 0 = hour, 1 = minute, 2 = am/pm. */
  scroller(d) { return d.locator('ul:visible'); }

  /** Clicks off the scroller (first label of the dialog) to close it. */
  async closeScroller(d) { await d.locator('label').first().click(); }

  /** Picks "HH:MM" (24 h) in the n-th "Pick a Time" scroller of the dialog. */
  async pickTime(d, n, hhmm) {
    const [h, m] = hhmm.split(':').map(Number);
    await this.timeInputs(d).nth(n).click();
    const lists = this.scroller(d);
    await lists.nth(0).locator('li', { hasText: new RegExp(`^${String(h % 12 || 12).padStart(2, '0')}$`) }).first().click();
    await lists.nth(1).locator('li', { hasText: new RegExp(`^${String(m).padStart(2, '0')}$`) }).first().click();
    await lists.nth(2).locator('li', { hasText: h < 12 ? /^am$/i : /^pm$/i }).first().click();
    await this.closeScroller(d);
  }

  /** Time buttons of the edit form when the times show as buttons (popup picker). */
  timeButtons(d) { return d.getByRole('button', { name: /Pick a Time|\d{1,2}:\d{2}/i }); }

  /** Picks "HH:MM" (24 h) in the popup picker: hour first (it resets minutes, ORG-BR-086), then minute, then am/pm. */
  async pickTimeInPopup(opener, hhmm) {
    const pad = (n) => String(n).padStart(2, '0');
    const [h, m] = hhmm.split(':').map(Number);
    await opener.click(); await this.page.waitForTimeout(500);
    const pop = this.page.locator('[data-radix-popper-content-wrapper], [role=dialog]').last();
    await pop.getByText(pad(h % 12 || 12), { exact: true }).first().click();
    await pop.getByText(pad(m), { exact: true }).nth(m >= 1 && m <= 12 ? 1 : 0).click();   // same text in the hour column
    await pop.getByText(h < 12 ? /^\s*am\s*$/i : /^\s*pm\s*$/i).first().click();
    await this.page.keyboard.press('Escape');
  }

  submitButton(d) { return d.getByRole('button', { name: /^Submit$/i }); }
  closeButton(d) { return d.getByRole('button', { name: /^Close$|^X$/i }).first(); }
  /** The Name input by its exact placeholder. */
  namePlaceholder(d) { return d.getByPlaceholder('Name', { exact: true }); }

  /** All rows as cell arrays: [name, start, end, employees, …]. */
  async rowCells() {
    return this.rows.evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())));
  }

  /** Delete icon (trash, aria-label or class) of a row, when one is offered. */
  deleteControl(row) { return row.getByRole('button', { name: /Delete/i }).or(row.locator('[aria-label*="delete" i], svg[class*="trash" i]')).first(); }

  /** Pencil ('edit') or trash ('delete') of a row after scrolling right. */
  async rowAction(name, kind) {
    const cell = this.lastCell(this.row(name));
    await cell.scrollIntoViewIfNeeded();
    const named = cell.locator(`[aria-label*="${kind}" i], [class*="${kind === 'edit' ? 'pencil' : 'trash'}" i]`).first();
    if (await named.count()) return named;
    const btns = cell.locator('button, svg, [role=button]');
    return kind === 'edit' ? btns.first() : btns.last();
  }
}

// ======================= ORG-P-10 Weekend Policy =======================

class WeekendPolicyPage extends OrgListScreen {
  constructor(page) {
    super(page);
    this.addButton = page.getByRole('button', { name: /Add Weekend/i }).first();
    this.addPolicyButton = page.getByRole('button', { name: /Add Weekend Policy/i }).first();
    this.filterButton = page.locator('button').filter({ has: page.locator('svg[class*="filter" i], svg[class*="funnel" i]') }).first()
      .or(page.getByRole('button', { name: /filter/i }).first()).first();
  }

  /** Organization › Weekend Policy from the sidebar (address as fallback). */
  async open() {
    await openMenu(this.page, 'Organization', 'Weekend Policy', '/app/organization/weekendpolicy');
  }

  /** Apply button of the filter panel. */
  applyFiltersButton(panel) { return panel.getByRole('button', { name: /Apply Filters?/i }); }

  /** Pencil (first) / trash (last) icon of a row's trailing cell. */
  rowIcons(row) { return this.lastCell(row).locator('button, svg'); }

  /** Add / Save button of the form (last). */
  saveButton(d) { return d.getByRole('button', { name: /^(Add|Save)$/i }).last(); }
  updateButton(d) { return d.getByRole('button', { name: /^(Update|Save)$/i }).last(); }
}

/** Employee profile › "Weekend Holidays" multi-select, where weekend policies are ticked (ORG-P-10 effect). */
class WeekendHolidaysField {
  constructor(page) {
    this.page = page;
    this.box = page.getByText('Weekend Holidays').first().locator('xpath=following::*[@role="combobox"][1]');
    this.options = page.locator('[cmdk-item], [role=option]');
  }

  /** Ticks a policy in the open profile's Weekend Holidays and closes the list (not saved yet). */
  async tick(policy) {
    await this.box.click();
    await this.options.filter({ hasText: policy }).first().click();
    await this.page.keyboard.press('Escape');
  }
}

// ======================= ORG-P-12 Holiday Policy =======================

class HolidayPolicyPage extends OrgListScreen {
  constructor(page) {
    super(page);
    this.addButton = page.getByRole('button', { name: /Add Holiday/i }).first();
    this.tabTitles = page.getByText(/^(Company Holidays|Optional Holidays)$/);
    this.optionalTabText = page.getByText(/Optional Holidays/i).first();
    this.filterButton = page.getByRole('button', { name: /filter/i }).or(page.locator('button').filter({ has: page.locator('svg[class*="filter" i], svg[class*="funnel" i]') })).first();
    this.nextPageButton = page.getByRole('button', { name: /next/i }).or(page.locator('button[aria-label*="next" i]')).first();
  }

  /** Organization › Holiday Policy from the sidebar (address as fallback). */
  async open() {
    await openMenu(this.page, 'Organization', 'Holiday Policy', '/app/organization/holidaypolicy');
  }

  /** Company Holidays / Optional Holidays tab. */
  tab(name) { return this.page.getByRole('tab', { name }).or(this.page.getByText(name, { exact: true })).first(); }

  async openTab(name) {
    await this.tab(name).click();
    await pause(this.page, 2000);
  }

  /** Date button of the Add form ("Pick a Date" / label). */
  dateButton(d) { return d.getByRole('button', { name: /Pick a Date|Date/ }).first(); }
  /** Date button showing "Pick a Date" or the picked DD/MM/YYYY. */
  datePicker(d) { return d.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).first(); }
  /** Date button of the Edit form (any of the three texts). */
  editDateButton(d) { return d.getByRole('button', { name: /Pick a Date|Date|\d{2}\/\d{2}\/\d{4}/ }).first(); }
  /** Name input of the Edit form. */
  nameInput(d) { return d.getByLabel(/Name/i).or(d.getByPlaceholder(/Name/i)).first(); }

  applyButton(panel) { return panel.getByRole('button', { name: /Apply/i }); }
  saveButton(d) { return d.getByRole('button', { name: /^(Add|Save)$/i }).last(); }

  /** Delete icon (trash, aria-label or class) of a row. */
  deleteControl(row) { return row.getByRole('button', { name: /Delete/i }).or(row.locator('[aria-label*="delete" i], svg[class*="trash" i]')).first(); }

  /** Clicks the pencil (first) or trash (last) icon of a row after scrolling right. */
  async rowIcon(name, which = 'first') {
    const cell = this.lastCell(this.row(name));
    await cell.scrollIntoViewIfNeeded().catch(() => {});
    const icons = cell.locator('button, svg');
    await (which === 'first' ? icons.first() : icons.last()).click();
    await pause(this.page, 1200);
  }
}

// ======================= ORG-P-11 Attendance Policy =======================

class AttendancePolicyPage extends OrgListScreen {
  constructor(page) {
    super(page);
    /** "Add Attendance Policy" (every match). */
    this.addPolicyButtons = page.getByRole('button', { name: /Add Attendance Policy/i });
    this.addButton = this.addPolicyButtons.first();
    /** Add button by any of its texts (Add / Add Attendance Policy / +). */
    this.addAnyButton = page.getByRole('button', { name: /^(Add|Add Attendance Policy|\+)/i }).first();
    /** Branch options shown disabled (already covered by a policy). */
    this.disabledOptions = page.locator('[cmdk-item][data-disabled="true"], [cmdk-item][aria-disabled="true"], [role=option][aria-disabled="true"]');
    /** The date-picker popup (last dialog). */
    this.calendar = page.locator('[role=dialog]').last();
  }

  /** Organization › Attendance Policy from the sidebar (address as fallback). */
  async open() {
    await openMenu(this.page, 'Organization', 'Attendance Policy', '/app/organization/attendancepolicy');
  }

  /** Edit button (first button) of the policy row containing the text. */
  editButton(name) { return this.row(name).getByRole('button').first(); }

  /** Opens the edit form of a policy; returns the dialog once visible (then waits settleMs). */
  async openEdit(name, settleMs = 1500) {
    await this.editButton(name).click();
    const d = this.form();
    await expect(d).toBeVisible({ timeout: 60_000 });
    await this.page.waitForTimeout(settleMs);
    return d;
  }

  nextButton(d) { return d.getByRole('button', { name: /^Next$/i }); }
  backButton(d) { return d.getByRole('button', { name: /Back/i }).first(); }
  closeButton(d) { return d.getByRole('button', { name: /Close/i }).first(); }
  cancelFirstButton(d) { return d.getByRole('button', { name: /^Cancel$/i }).first(); }
  cancelOrCloseButton(d) { return d.getByRole('button', { name: /^(Cancel|Close)$/i }).first(); }
  dismissButton(d) { return d.getByRole('button', { name: /^(Cancel|Close|Discard)$/i }).first(); }
  enableSwitch(d) { return d.getByRole('switch').first(); }

  /** Calculation-method card (Strict / Round Off / Buffer) by the start of its text. */
  methodCard(d, name) { return d.getByText(new RegExp(`^\\s*${name}`)).first(); }
  /** Method label by its exact text. */
  methodLabel(d, text) { return d.getByText(text, { exact: true }).first(); }

  async selectMethod(d, name) { await this.methodCard(d, name).click(); await d.page().waitForTimeout(400); }

  /** Effective-from button showing the stored DD/MM/YYYY. */
  effectiveDate(d) { return d.getByRole('button', { name: /\d{2}\/\d{2}\/\d{4}/ }).first(); }
  /** Effective-from opener (date or "Pick a date"). */
  effectiveDateOpener(d) { return d.getByRole('button', { name: /\d{2}\/\d{2}\/\d{4}|Pick a date/i }).first(); }
  /** Effective-from opener on create ("Pick a Date" or a date). */
  effectiveDatePicker(d) { return d.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/i }).first(); }
  /** Every date button of the form. */
  dateButtons(d) { return d.getByRole('button', { name: /\d{2}\/\d{2}\/\d{4}|Pick a Date/ }); }

  /** A day button of the open calendar. */
  calendarDay(label) { return this.calendar.locator(`button[aria-label*="${label}"]`).first(); }
}

// ======================= Leave Policy (Leave Builder) =======================

class LeavePolicyPage extends OrgListScreen {
  constructor(page) {
    super(page);
    this.builderButton = page.getByRole('button', { name: /Leave Builder/i }).first();
    /** Delete confirmation (dialog or alert dialog). */
    this.confirmDialog = page.locator('[role=dialog], [role=alertdialog]').last();
  }

  /** Organization › Leave Policy from the sidebar (address as fallback). */
  async open() {
    await openMenu(this.page, 'Organization', 'Leave Policy', '/app/organization/leavepolicy');
  }

  /** Opens the Leave Builder; returns the dialog, or main when it opens as a page. */
  async openBuilder() {
    await this.builderButton.click();
    await pause(this.page, 2000);
    const d = dialog(this.page);
    return (await d.isVisible().catch(() => false)) ? d : this.page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))');
  }

  /** "Advanced" choice inside the builder. */
  advancedOption(f) { return f.getByText(/Advanced/i).first(); }

  /** Builder step / tab by its name. */
  tab(f, name) { return f.getByText(new RegExp(`^\\s*${name}\\s*$`, 'i')).first(); }

  async goTab(f, name) {
    await this.tab(f, name).click();
    await pause(f.page(), 1200);
  }

  nextButton(f) { return f.getByRole('button', { name: /^Next$/i }).last(); }

  async next(f) {
    await this.nextButton(f).click();
    await pause(f.page(), 1200);
  }

  backButton(f) { return f.getByRole('button', { name: /^(Back|Previous)$/i }).last(); }
  nextOrSaveButton(f) { return f.getByRole('button', { name: /^(Next|Save)$/i }).last(); }
  addEntitlementPeriodButton(f) { return f.getByRole('button', { name: /Add Entitlement Period/i }).first(); }

  /** Prorate tick box (checkbox by name, or the field under the label). */
  prorateBox(f) { return f.getByRole('checkbox', { name: /Prorate/i }).or(field(f, /Prorate/i)).first(); }
  /** Round Off tick box (checkbox by name, or the field under the label). */
  roundOffBox(f) { return f.getByRole('checkbox', { name: /Round ?Off/i }).or(field(f, /Round ?Off/i)).first(); }

  /** Opens a row action (Edit / View / Delete) by button name or aria-label; returns the dialog. */
  async rowAction(name, action) {
    const row = this.row(name);
    const re = new RegExp(action, 'i');
    await row.getByRole('button', { name: re }).first().click()
      .catch(() => row.locator(`[aria-label*="${action}" i], [title*="${action}" i]`).first().click());
    await pause(this.page, 2000);
    return dialog(this.page);
  }
}

// ======================= ORG-P-08 Shifts (list / edit / spot blocks) =======================

class ShiftPolicyListPage extends ShiftListPage {
  constructor(page) {
    super(page);
    this.rows = page.locator('tbody tr');
    this.firstColumnCells = page.locator('tbody tr td:first-child');
    this.title = page.getByText(/^Shift$/).first();
    this.helpIcon = this.title.locator('xpath=following::*[name()="svg"][1]');
    this.sidebarLink = page.locator('nav, aside').first().getByRole('link', { name: /^\s*Shifts\s*$/i });
    this.columnChooser = page.locator('table').first().locator('xpath=preceding::button[1]');
    this.emptyMessage = page.getByText('No shifts added yet. How about we create a new one?').first();
    this.calendar = page.locator('[role=dialog]').last();
  }

  helpText(text) { return this.page.getByText(text).first(); }
  header(name) { return this.page.getByText(name, { exact: true }).first(); }

  /** Column-chooser entry by its exact name. */
  columnToggle(name) { return this.page.locator('[role=menuitemcheckbox], [role=checkbox], label').filter({ hasText: new RegExp(`^\\s*${name}\\s*$`) }).first(); }

  /** The shift list row of a code. */
  row(code) { return this.rows.filter({ hasText: code }).first(); }

  /** Opens the pencil (edit) of a row; returns the dialog once visible. */
  async openEdit(code) {
    const row = this.row(code);
    await row.scrollIntoViewIfNeeded();
    await row.locator('button, svg').filter({ has: this.page.locator('[class*="pencil" i], [class*="edit" i]') }).first()
      .or(row.getByRole('button').first()).first().click();
    const d = dialog(this.page);
    await expect(d).toBeVisible({ timeout: 120_000 });
    await pause(this.page, 1500);
    return d;
  }

  /** Clicks the trash of a row. */
  async clickTrash(code) {
    const row = this.row(code);
    await row.getByRole('button').last().or(row.locator('[class*="trash" i]').last()).first().click();
    await pause(this.page, 1500);
  }

  // ---- form parts (Add drawer by default, or the Edit dialog passed in) ----
  codeInput(c = this.drawer) { return c.getByPlaceholder('Shift Code'); }
  nameInput(c = this.drawer) { return c.getByPlaceholder('Shift Name'); }
  timeInputs(c = this.drawer) { return c.getByPlaceholder('Pick a Time'); }
  spotsInputs(c = this.drawer) { return c.getByPlaceholder('Spots'); }
  addSpotsButton(c = this.drawer) { return c.getByRole('button', { name: /Add Spots/i }); }
  cancelButton(c = this.drawer) { return c.getByRole('button', { name: 'Cancel' }); }
  addButton(c = this.drawer) { return c.getByRole('button', { name: 'Add', exact: true }); }
  updateButton(c = this.drawer) { return c.getByRole('button', { name: /^Update$/ }); }
  closeButton(c = this.drawer) { return c.getByRole('button', { name: /Close/i }).first(); }
  nonExpiring(c = this.drawer) { return c.locator('#nonexpiring'); }
  enableSwitch(c = this.drawer) { return c.getByRole('switch').first(); }
  startDateButton(c = this.drawer) { return c.getByRole('button', { name: /^Start Date$/ }).first(); }
  endDateButton(c = this.drawer) { return c.getByRole('button', { name: /^End Date$/ }).first(); }

  /** Copy (0) and + (1) icons next to a weekday of Add Spots. */
  dayIcons(day, c = this.drawer) { return c.getByText(day, { exact: true }).first().locator('xpath=following-sibling::div/span'); }
  /** The weekday's block (its spot rows and copy popover). */
  dayBlock(day, c = this.drawer) { return c.getByText(day, { exact: true }).first().locator('xpath=ancestor::div[2]'); }
  /** Tick box of a weekday in the copy popover of a block. */
  copyDayBox(block, day) { return block.getByText(day, { exact: true }).locator('xpath=following-sibling::button[@role="checkbox"]'); }

  /** A day button of the open calendar. */
  calendarDay(label) { return this.calendar.locator(`button[aria-label*="${label}"]`).first(); }
}

module.exports = {
  WorkingHoursPage, WeekendPolicyPage, WeekendHolidaysField, HolidayPolicyPage,
  AttendancePolicyPage, LeavePolicyPage, ShiftPolicyListPage,
};
