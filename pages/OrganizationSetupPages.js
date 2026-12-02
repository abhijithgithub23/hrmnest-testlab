// ------------------------------------------------------------------
// Page objects: Organization set-up screens (B01_Organization_Setup.md).
//  • ORG-P-01 General Info        /app/organization/generalinfo   (Update button, switches, logo)
//  • ORG-P-02 Branch              /app/organization/branches      (list, Add/Edit/View dialog)
//  • ORG-P-03 Structure           /app/organization/structure     (react-flow chart)
//  • ORG-P-04 Job Type            /app/organization/jobtypes      (list, Add/Edit drawer, Remote)
//  • ORG-P-05 Designation         /app/organization/designation   (list, Add/Edit dialog)
//  • ORG-P-06 Department          /app/organization/departments   (list, Add/Edit dialog)
//  • ORG-P-13 Roles & Permissions /app/organization/rolesandpermissions (View Permissions drawer)
//  • ORG-P-14 Tags                /app/organization/module        (list, Add Tag dialog)
//  • Organization sidebar group (menu items, page title, ⓘ help tooltip)
// Pages are opened from the sidebar like a person (openMenu), with the address as fallback.
// Locators are kept exactly as the specs used them; waits that differ per suite stay in the specs.
// ------------------------------------------------------------------
const { expect } = require('@playwright/test');
const { openMenu } = require('../utils/sanity');
const { waitOrGiveUp } = require('../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

/** Shared parts of the Organization list screens: table rows, headers, open dialog, confirm buttons. */
class OrgTablePage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.main = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))');
    this.rows = page.locator('tbody tr');
    this.firstRowLastCell = page.locator('tbody tr').first().locator('td').last();
    this.firstCell = page.locator('tbody tr td').first();
    this.dialog = page.locator('[role=dialog]').last();
    this.popupOptions = page.locator('[cmdk-item], [role=option]');
    this.pagerText = page.getByText(/\d+ to \d+ of \d+/).first();
  }

  /** First table row containing a text (or matching a RegExp). */
  row(text) { return this.page.locator('tbody tr').filter({ hasText: text }).first(); }

  /** First row matching `text` whose trailing number (No Of Employees) is above 0. */
  rowWithEmployees(text) { return this.page.locator('tbody tr').filter({ hasText: text }).filter({ hasText: /\b[1-9]\d*\s*$/ }).first(); }

  /** Action icons (buttons / svgs) inside a row or cell locator. */
  iconsIn(locator) { return locator.locator('button, svg'); }

  /** Name cell (first column) of a row locator. */
  nameCell(row) { return row.locator('td').first(); }

  /** Sortable column header by its text. */
  header(re) { return this.page.locator('thead th').filter({ hasText: re }).first(); }

  /** Enable / disable switch of a row locator. */
  rowSwitch(row) { return row.getByRole('switch').first(); }

  /** Confirmation button (Yes / Confirm / Delete …) of the open confirm dialog. */
  confirmButton(name) { return this.page.getByRole('button', { name }).last(); }

  /** The open confirm / alert dialog (dialog first in the selector). */
  get confirmDialog() { return this.page.locator('[role=dialog], [role=alertdialog]').last(); }

  /** The open confirm / alert dialog (alertdialog first in the selector). */
  get alertDialog() { return this.page.locator('[role=alertdialog], [role=dialog]').last(); }

  /** Option in the open drop-down list that contains a text. */
  option(text) { return this.page.locator('[cmdk-item], [role=option]').filter({ hasText: text }).first(); }

  /** Pencil / trash of a row (trailing unlabelled column, scrolled into view). scrollRow: also scroll the row first. */
  async rowAction(name, kind, { scrollRow = false } = {}) {
    const row = this.row(name);
    if (scrollRow) await row.scrollIntoViewIfNeeded();
    const cell = row.locator('td').last();
    await cell.scrollIntoViewIfNeeded();
    const named = cell.locator(`[aria-label*="${kind === 'edit' ? 'edit' : 'delete'}" i], [class*="${kind === 'edit' ? 'pencil' : 'trash'}" i]`).first();
    if (await named.count()) return named;
    const btns = cell.locator('button, svg, [role=button]');
    return kind === 'edit' ? btns.first() : btns.last();
  }
}

/**
 * ORG-P-01 General Info. exactUpdate: true = the Update button matched as /^\s*Update\s*$/i (E2E),
 * false = /Update/i (Sanity / Regression) — both kept as the specs had them.
 */
class GeneralInfoPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page, { exactUpdate = false } = {}) {
    this.page = page;
    this.main = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))');
    this.updateButton = page.getByRole('button', { name: exactUpdate ? /^\s*Update\s*$/i : /Update/i }).first();
    this.updateButtons = this.main.getByRole('button', { name: /^\s*Update\s*$/i });
    this.logoInput = this.main.locator('input[type=file]').first();
    this.images = this.main.locator('img');
    this.inputs = this.main.locator('input');
    this.requiredMessages = this.main.getByText('This field is required');
    this.inlineErrors = this.main.getByText(/required|cannot be empty|please enter/i);
    this.passcodeText = this.main.getByText(/Passcode/i);
    this.maxContractPlaceholder = this.main.getByPlaceholder('Enter Maximum Contract Hours');
    this.graceOrEarlyText = this.main.getByText(/Grace|Early Check-?in (Minutes|Window)/i).first();
    this.workingAgeInputs = this.main.getByText(/Working Age/i).first().locator('xpath=following::input');
    this.clearIcon = this.main.locator('[aria-label*="clear" i]').first();
    this.popupOptions = page.locator('[cmdk-item], [role=option]');
  }

  /** Option in the open drop-down list (e.g. Country) that contains a text. */
  option(text) { return this.page.locator('[cmdk-item], [role=option]').filter({ hasText: text }).first(); }

  /** Sidebar › Organization › General Info (no wait). */
  async navigate() {
    await openMenu(this.page, 'Organization', 'General Info', '/app/organization/generalinfo');
  }

  /** Opens General Info and waits for the Update button. Returns the main area. */
  async open() {
    await this.navigate();
    await expect(this.updateButton).toBeVisible({ timeout: 120_000 });
    return this.main;
  }

  /** Reloads General Info and waits for the Update button. Returns the main area. */
  async reload() {
    await this.page.reload({ waitUntil: 'domcontentloaded' });
    await expect(this.updateButton).toBeVisible({ timeout: 120_000 });
    return this.main;
  }

  /** The switch that belongs to a label text (role name, or the first switch after the text). */
  switchFor(re) {
    return this.main.getByRole('switch', { name: re })
      .or(this.main.getByText(re).first().locator('xpath=following::*[@role="switch"][1]')).first();
  }

  /** The switch or tick box that follows a label text. */
  toggleAfter(label) {
    return this.main.getByText(label).first()
      .locator('xpath=following::*[@role="switch" or @role="checkbox" or (self::input and @type="checkbox")][1]');
  }

  /** Placeholder text of a box inside the page (e.g. the grace / early minutes "240", "120"). */
  placeholder(text) { return this.main.getByPlaceholder(text); }

  /** Any text inside the page (labels such as the shift switches). */
  text(re) { return this.main.getByText(re); }
}

/** ORG-P-02 Branch: list, search, Add / Edit / View Branch dialog. */
class BranchPage extends OrgTablePage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    super(page);
    this.addButton = page.getByRole('button', { name: /Add Branch/i }).first();
    this.searchBox = page.getByPlaceholder('Search by Name and Press Enter').first();
    this.searchBoxes = page.getByPlaceholder('Search by Name and Press Enter');
    this.anySearch = page.getByPlaceholder(/Search/i).first();
    // inside the open Add / Edit / View dialog
    this.dialogCancel = this.dialog.getByRole('button', { name: /^Cancel$/i });
    this.dialogUpdate = this.dialog.getByRole('button', { name: /^Update$/i });
    this.dialogClose = this.dialog.getByRole('button', { name: /^Close$/i }).first();
    this.requiredMessages = this.dialog.getByText('This field is required');
    this.requiredWords = this.dialog.getByText(/required/i);
    this.editableInputs = this.dialog.locator('input:not([disabled]):not([readonly]), textarea:not([disabled]):not([readonly])');
    this.dialCodeButton = this.dialog.getByRole('button', { name: /\+\d+|Andorra/i }).or(this.dialog.locator('[class*="flag" i]')).first();
    this.dialCodeOptions = page.locator('[cmdk-item], [role=option], li').filter({ hasText: /\+\d+/ });
    this.timeZoneCombo = this.dialog.locator('label').filter({ hasText: /Time Zone/i }).first().locator('xpath=following::*[@role="combobox"][1]');
    this.defaultWorkingHoursCombo = this.dialog.getByText(/Default Working Hours/i).first().locator('xpath=following::*[@role="combobox"][1]');
    this.defaultWorkingHoursClear = this.defaultWorkingHoursCombo.locator('xpath=..').locator('[aria-label*="clear" i], button:has-text("×")');
  }

  /** Sidebar › Organization › Branch (no wait). */
  async navigate() {
    await openMenu(this.page, 'Organization', 'Branch', '/app/organization/branches');
  }

  /** Opens the Branch list and waits for Add Branch. */
  async open() {
    await this.navigate();
    await expect(this.addButton).toBeVisible({ timeout: 120_000 });
  }

  /** Reloads the list and waits for Add Branch. */
  async reload() {
    await this.page.reload({ waitUntil: 'domcontentloaded' });
    await expect(this.addButton).toBeVisible({ timeout: 120_000 });
  }

  /** Clicks Add Branch; returns the dialog. */
  async openAddForm() {
    await this.addButton.click();
    return this.dialog;
  }

  /** Delete button (or trash icon) inside a row locator. */
  deleteButtonOf(row) {
    return row.getByRole('button', { name: /Delete/i }).or(row.locator('[aria-label*="delete" i], svg[class*="trash" i]')).first();
  }

  /** First button of the open dialog whose name matches (Cancel / Close / ×). */
  dialogButton(name) { return this.dialog.getByRole('button', { name }).first(); }

  /** Placeholder or plain text of the dialog (used for the field inventory). */
  dialogPlaceholder(text) { return this.dialog.getByPlaceholder(text); }
  dialogText(text, options) { return this.dialog.getByText(text, options); }
}

/** ORG-P-03 Structure: read-only react-flow chart (nodes, edges, controls + − fit lock, mini-map). */
class StructurePage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.main = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))');
    this.canvas = page.locator('.react-flow, [class*="react-flow"]').first();
    // same element; the selector is kept as the Sanity / Regression specs wrote it (unquoted attribute value)
    this.canvasUnquoted = page.locator('.react-flow, [class*=react-flow]').first();
    this.nodes = page.locator('.react-flow__node');
    this.nodeImages = page.locator('.react-flow__node img');
    this.edges = page.locator('.react-flow__edge');
    this.controlButtons = page.locator('.react-flow__controls button');
    this.controls = page.locator('.react-flow__controls').first();
    this.minimaps = page.locator('.react-flow__minimap');
    this.minimapMask = page.locator('.react-flow__minimap-mask, .react-flow__minimap path');
    this.viewport = page.locator('.react-flow__viewport').first();
    this.heading = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(/^Structure$/).first();
    this.nodeMenuItems = page.locator('[role=menu] [role=menuitem], [role=menuitem]');
  }

  /** Sidebar › Organization › Structure (no wait). */
  async navigate() {
    await openMenu(this.page, 'Organization', 'Structure', '/app/organization/structure');
  }

  /** Opens Structure, waits (softly) for the chart, then settles. */
  async open({ settleMs = 2500, canvas = this.canvas } = {}) {
    await this.navigate();
    await waitOrGiveUp(canvas, 120_000);
    await this.page.waitForTimeout(settleMs);
  }

  /** First node card containing a text (or matching a RegExp). */
  node(text) { return this.nodes.filter({ hasText: text }).first(); }

  /** Collapse / expand toggle on a node card. */
  nodeToggle(text) { return this.node(text).locator('button, [class*=collapse i], [class*=expand i]').first(); }

  /** "⋯" menu button on a node card locator. */
  nodeMenuButton(card) {
    return card.getByRole('button').filter({ hasText: /⋯|\.\.\.|…/ }).or(card.locator('[aria-label*="more" i], [class*="dots" i], [class*="ellipsis" i]')).first();
  }

  /** Zoom control by index: 0 = zoom in, 1 = zoom out, 2 = fit view, 3 = lock. */
  control(i) { return this.page.locator('.react-flow__controls button').nth(i); }

  /** Current viewport transform ("translate(x,y) scale(z)"), '' when not read. */
  async transform() {
    return this.viewport.evaluate((e) => e.style.transform || getComputedStyle(e).transform).catch(() => '');
  }
}

/**
 * ORG-P-04/05/06 master lists — item = 'Department' | 'Designation' | 'Job Type'.
 * The route is passed in by the spec (the specs use their own fallback addresses).
 */
class MasterListPage extends OrgTablePage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page, item) {
    super(page);
    this.item = item;
    this.addButton = page.getByRole('button', { name: new RegExp(`Add ${item}`, 'i') }).first();
    this.searchBox = page.getByPlaceholder(/Search/i).first();
    // inside the open Add / Edit dialog or drawer
    this.dialogCancel = this.dialog.getByRole('button', { name: /^Cancel$/i });
    this.dialogUpdate = this.dialog.getByRole('button', { name: /^Update$/i });
    this.dialogCancelOrClose = this.dialog.getByRole('button', { name: /^(Cancel|Close)$/ }).first();
    this.formatInput = this.dialog.getByLabel(/Format/i).or(this.dialog.getByPlaceholder(/Format/i)).first();
    this.resultInput = this.dialog.getByLabel(/Result/i).or(this.dialog.getByPlaceholder(/Result/i)).first();
    this.inUseWarning = this.dialog.getByText(/in use|assigned|cannot be (changed|edited)|existing employees/i);
  }

  /** Sidebar › Organization › <item> (no wait). */
  async navigate(url) {
    await openMenu(this.page, 'Organization', this.item, url);
  }

  /** Opens the list and waits for "Add <item>" (visible = expect; lenient = soft wait, as Sanity / Regression do). */
  async open(url, { lenient = false } = {}) {
    await this.navigate(url);
    if (lenient) await waitOrGiveUp(this.addButton, 120_000);
    else await expect(this.addButton).toBeVisible({ timeout: 120_000 });
  }

  /** Clicks "Add <item>"; returns the dialog. */
  async openAddForm() {
    await this.addButton.click();
    return this.dialog;
  }

  /** Placeholder inside the open dialog. */
  dialogPlaceholder(text) { return this.dialog.getByPlaceholder(text); }
}

/** ORG-P-04 Job Type: drawer with Job Type*, Description*, Prefix, Format*, Suffix, Result (read-only), Remote. */
class JobTypePage extends MasterListPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    super(page, 'Job Type');
    this.remoteSwitch = this.dialog.getByRole('switch').first();
    this.descriptionArea = this.dialog.locator('textarea[placeholder="Enter Description"]');
    this.drawerClose = this.dialog.getByRole('button', { name: /^Close$|^X$/i }).first();
    this.resultLabelNext = this.dialog.getByText(/Result/i).first().locator('xpath=following::*[1]');
  }

  /** Pencil icon / button inside a row locator (by pencil / edit class). */
  editIconOf(row) {
    return row.locator('button, svg').filter({ has: this.page.locator('[class*="pencil" i], [class*="edit" i]') }).first();
  }

  /** First button of a row locator (fallback for the pencil). */
  firstButtonOf(row) { return row.getByRole('button').first(); }
}

/** ORG-P-13 Roles and Permissions: role list, Add Role dialog, View Permissions drawer. */
class RolesPage extends OrgTablePage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    super(page);
    this.addButton = page.getByRole('button', { name: /Add Role/i }).first();
    // inside the open View Permissions drawer
    this.tickedBoxes = this.dialog.locator('[role=checkbox][data-state=checked], input[type=checkbox]:checked');
    this.drawerClose = this.dialog.getByRole('button', { name: /Close/i }).first();
  }

  /** Sidebar › Organization › Roles and Permissions (no wait). */
  async navigate() {
    await openMenu(this.page, 'Organization', 'Roles and Permissions', '/app/organization/rolesandpermissions');
  }

  /** Opens the role list and waits (softly) for Add Role. */
  async open() {
    await this.navigate();
    await waitOrGiveUp(this.addButton, 120_000);
  }

  /** Row whose text starts with the role name. */
  roleRow(role) { return this.page.locator('tbody tr').filter({ hasText: new RegExp(`^\\s*${role}\\b`) }).first(); }

  /** Row (table row or ARIA row) matching a RegExp. */
  anyRow(re) { return this.page.locator('tbody tr, [role=row]').filter({ hasText: re }).first(); }

  /** "View Permissions" link of a row locator. */
  viewPermissionsOf(row) { return row.getByText(/View Permissions/i); }

  /** Tick box in the open drawer that precedes a permission text. */
  permissionTick(text) { return this.tickBefore(this.dialog.getByText(text).first()); }

  /** Tick box that precedes a permission text locator. */
  tickBefore(textLocator) { return textLocator.locator('xpath=preceding::*[@role="checkbox" or self::input][1]'); }

  /** Every permission text in the open drawer that matches (for looping over boxes). */
  permissionTexts(re) { return this.dialog.getByText(re); }

  /** Delete button (or trash icon) inside a role row locator. */
  deleteButtonOf(row) {
    return row.getByRole('button', { name: /Delete/i }).or(row.locator('[aria-label*=delete i], [class*=trash i]')).first();
  }
}

/** ORG-P-14 Tags (route /app/organization/module): list, Add Tag dialog (Name*, Description* 0/20, Code*). */
class TagsPage extends OrgTablePage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    super(page);
    this.route = '/app/organization/module';
    this.addButton = page.getByRole('button', { name: /Add Tag/i }).first();
    this.addButtons = page.getByRole('button', { name: /Add Tag/i });
    this.addButtonLoose = page.getByRole('button', { name: /Add Tag|Add/i }).first();
    this.title = page.getByText(/^Tags$/).first();
    this.helpText = page.getByText('Create and manage tags for organizing and categorizing employee records').first();
    this.emptyText = page.getByText('No data found!').first();
    // inside the open Add Tag dialog
    this.dialogAdd = this.dialog.getByRole('button', { name: /^(Add|Save)$/i }).last();
    this.dialogCancel = this.dialog.getByRole('button', { name: /^Cancel$/i });
  }

  /** Sidebar › Organization › Tags (no wait). */
  async navigate() {
    await openMenu(this.page, 'Organization', 'Tags', this.route);
  }

  /** Icon n (1 = ⓘ help, 2 = pencil) after the Tags title. */
  titleIcon(n) { return this.title.locator(`xpath=following::*[name()="svg"][${n}]`); }

  /** Clicks Add Tag; returns the dialog. */
  async openAddForm() {
    await this.addButton.click();
    return this.dialog;
  }
}

/** Organization sidebar group, page titles and the ⓘ help tooltip beside a title. */
class OrganizationMenu {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.nav = page.locator('nav, aside').first();
    this.groupButton = this.nav.getByRole('button', { name: /^\s*Organization\s*$/i }).first();
    this.generalInfoLink = this.nav.getByRole('link', { name: /^\s*General Info\s*$/i }).first();
    this.itemLinks = this.nav.locator('a[href*="/organization/"]');
    this.pageTitle = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) h1, :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) h2, :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) h3').first();
    this.helpIcon = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').locator('h1, h2, h3').first().locator('xpath=following::*[name()="svg" or self::button][1]');
    this.tooltip = page.locator('[role=tooltip], [data-radix-popper-content-wrapper]').first();
    this.oops = page.getByText(/Oops/i).first();
  }

  /** Expands the Organization group and returns [label, href] of each item in sidebar order. */
  async items() {
    if (!(await this.generalInfoLink.isVisible().catch(() => false))) await this.groupButton.click();
    await this.page.waitForTimeout(800);
    return this.itemLinks.evaluateAll((as) => as.map((a) => [a.innerText.trim(), a.getAttribute('href')]));
  }

  /** Text of the ⓘ tooltip beside the page title (hover first, click as fallback). */
  async helpText() {
    await this.helpIcon.hover().catch(() => {});
    await this.page.waitForTimeout(800);
    let tip = await this.tooltip.innerText().catch(() => '');
    if (!tip) { await this.helpIcon.click().catch(() => {}); await this.page.waitForTimeout(800); tip = await this.tooltip.innerText().catch(() => ''); }
    await this.page.mouse.move(0, 0);
    return tip.trim();
  }
}

module.exports = {
  OrgTablePage, GeneralInfoPage, BranchPage, StructurePage, MasterListPage, JobTypePage, RolesPage, TagsPage, OrganizationMenu,
};
