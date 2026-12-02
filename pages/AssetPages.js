// ------------------------------------------------------------------
// Page objects: Asset Management (manual chapter C09) and the Asset Report (C10).
//  • View Assets      AST-P-01     /app/assetmanagement/viewassets : Add Asset, filter (funnel),
//    columns Asset ID · Category · Serial No. · Device Brand · Device Model · Assigned Employee · Status;
//    row icons: 1 = QR (AST-P-01-M4), 2 = Edit Asset (AST-P-01-M3); employee view is read-only.
//  • Add / Edit Asset AST-P-01-M1, AST-P-01-M3 (one dialog): Category*, Serial No./MAC ID*, Vendor*,
//    Branch*, Brand* (with Add New), Model*, Acquired Date*, Warranty Starts*, Warranty Ends*,
//    Asset Description*, Remarks, Attachment, Asset Images; Status; tabs EDIT ASSET / ASSET HISTORY.
//  • Auto-Generate Asset ID popup AST-P-01-M2: "Auto-Generated ID: QA-001-L" — click fills
//    Prefix / Format / Suffix and ticks the box.
//  • Asset QR popup   AST-P-01-M4: QR + label, two "Download As" menus (SVG · PNG · JPEG).
//  • Category         AST-P-02     /app/assetmanagement/category : Category button → Add Category
//    (Enter Category, Enter Code ×3 = Prefix / Format / Suffix, Result); row edit icon.
//  • Vendors          AST-P-03     /app/assetmanagement/vendors : Vendor button → Add Vendor
//    (Vendor Name, Contact Name, Contact Number, Email, Website, Address); row edit / bin icons.
//  • Asset Report     AST-P-04 / RPT-P-06  /app/reports/assetreport : Asset QR, Detailed Asset Report,
//    Customize Table, Download Report.
// Drop-downs are comboboxes found by the label text just before them (the form does not link labels).
// ------------------------------------------------------------------
const { expect } = require('@playwright/test');
const { pickDate, addDays } = require('../utils/datePicker');
const { openMenu, fill, choose, clickAndRead } = require('../utils/sanity');
const { pause } = require('../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const VIEW = '/app/assetmanagement/viewassets';
const CATEGORY = '/app/assetmanagement/category';
const VENDORS = '/app/assetmanagement/vendors';
const ASSET_REPORT = '/app/reports/assetreport';

/** "Label" or "Label*" as the whole text of an element. */
const labelRe = (label, flags = '') => new RegExp(`^\\s*${label}\\s*\\*?\\s*$`, flags);

/** Shared by the Asset Management screens: page help (ⓘ) and the table rows. */
class AssetScreen {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.helpIcon = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').locator('svg.lucide-info, [class*=info i], [aria-label*=info i]').first();
    this.tooltips = page.locator('[role=tooltip], [data-radix-popper-content-wrapper]');
    this.rows = page.locator('tbody tr');
    this.dialog = page.locator('[role=dialog]').last();
  }

  /** Hover text (ⓘ help) next to the page title, '' if none. */
  async helpText() {
    await this.helpIcon.hover().catch(() => {});
    await this.page.waitForTimeout(800);
    return (await this.tooltips.allInnerTexts().catch(() => [])).join(' ').replace(/\s+/g, ' ');
  }

  /** All table rows containing this text (or matching this pattern). */
  matching(text) { return this.rows.filter({ hasText: text }); }

  /** The first table row containing this text (or matching this pattern). */
  row(text) { return this.matching(text).first(); }
}

class ViewAssetsPage extends AssetScreen {
  constructor(page) {
    super(page);
    this.addAssetButton = page.getByRole('button', { name: /Add Asset/i }).first();
    this.addAssetButtons = page.getByRole('button', { name: /Add Asset/i });
    this.dataRows = this.rows.filter({ hasNotText: /No data/i });
    this.deleteIcons = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').locator('svg.lucide-trash, svg.lucide-trash-2, [aria-label*=delete i], [title*=delete i]');
    this.filterIcon = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').locator('svg.lucide-filter, svg.lucide-funnel, [aria-label*=filter i], button:has(svg.lucide-filter)').first();
    this.filterPanel = page.locator('[role=dialog], [data-radix-popper-content-wrapper]').last();
    this.filterFirstField = this.filterPanel.getByRole('combobox').first();
    this.filterApplyButton = this.filterPanel.getByRole('button', { name: /Apply|Filter|Search/i }).first();
    this.clearOrResetButton = page.getByRole('button', { name: /Clear|Reset/i }).first();
    this.clearButton = page.getByRole('button', { name: /^\s*Clear\s*$/i }).first();
    this.options = page.locator('[cmdk-item], [role=option]');
  }

  /** Sidebar Asset Management › View Assets, then a settle wait. */
  async open(wait = 3000) {
    await openMenu(this.page, 'Asset Management', 'View Assets', VIEW);
    await this.page.waitForTimeout(wait);
  }

  /** Admin row icons in the last cell: nth(0) = QR, nth(1) = Edit Asset. */
  actionIcons(row) { return row.locator('td').last().locator('button, svg'); }

  /** Every clickable icon in the last cell of a row. */
  rowIcons(row) { return row.locator('td').last().locator('button, a, svg[role=button], [role=button]'); }

  /** Buttons / button-icons in the last cell of a row (employee read-only view check). */
  buttonIcons(row) { return row.locator('td').last().locator('button, svg[role=button]'); }

  /** Column header cell by its text. */
  header(name) {
    return this.page.locator('thead th, [role=columnheader]').filter({ hasText: new RegExp(`^\\s*${name}\\s*$`, 'i') }).first();
  }

  /** View Assets › Add Asset; returns the dialog. */
  async openAddAsset(wait = 2500) {
    await this.open(wait);
    await this.addAssetButton.click();
    const d = this.dialog;
    await expect(d).toBeVisible({ timeout: 30_000 });
    return d;
  }

  /** Opens Edit Asset (second row icon) for the asset whose row contains key; returns the dialog. */
  async openEdit(key) {
    await this.open();
    await this.actionIcons(this.row(key)).nth(1).click();
    const d = this.dialog; await expect(d).toBeVisible({ timeout: 30_000 }); await pause(this.page, 1500);
    return d;
  }

  /** Opens the QR popup (first row icon) for the asset whose row contains key; returns the dialog. */
  async openQr(key) {
    await this.open();
    await this.actionIcons(this.row(key)).nth(0).click();
    await pause(this.page, 2000);
    return this.dialog;
  }
}

/** Auto-Generate Asset ID popup (AST-P-01-M2), shown after a Category is chosen in Add Asset. */
class AutoIdPopup {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.label = page.getByText(/Auto-Generated ID:/i);
    this.title = page.getByText(/^\s*Auto-Generate Asset ID\s*$/i);
    this.box = this.label.first().locator('xpath=ancestor::*[self::div][2]');
  }

  /** The proposed ID as shown, e.g. "QA-001-L" (exact text, clickable). */
  idOption(id) { return this.page.getByText(id, { exact: true }).last(); }

  /** Popup text with spaces collapsed, '' if none. */
  async boxText() {
    return (await this.box.innerText().catch(() => '')).replace(/\s+/g, ' ');
  }

  /** The ID offered in the popup ('' if none); clicks it when accept=true. */
  async proposal(accept = true) {
    const pop = this.label.first();
    if (!(await pop.isVisible({ timeout: 10_000 }).catch(() => false))) return '';
    const text = (await pop.locator('xpath=ancestor::*[self::div][2]').innerText().catch(() => pop.innerText())).replace(/\s+/g, ' ');
    const id = (text.match(/[A-Z0-9]+-\d+-[A-Z0-9]+/i) || [''])[0];
    if (accept && id) await this.idOption(id).click().catch(() => pop.click());
    await this.page.waitForTimeout(800);
    return id;
  }
}

/** Add Asset / Edit Asset dialog (AST-P-01-M1, AST-P-01-M3), incl. the ASSET HISTORY tab. */
class AssetForm {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.root = page.locator('[role=dialog]').last();
    this.autoId = new AutoIdPopup(page);
    this.datePickers = this.root.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ });
    this.pickADateButtons = this.root.getByRole('button', { name: /Pick a Date/ });
    this.fileInputs = this.root.locator('input[type=file]');
    this.serialInput = this.root.getByLabel(/Serial No/i).or(this.root.getByPlaceholder(/Serial/i)).first();
    this.modelInput = this.root.getByLabel(/^Model/i).or(this.root.getByPlaceholder(/Model/i)).first();
    this.codeInputs = this.root.locator('input[name*=prefix i], input[name*=format i], input[name*=suffix i], input[placeholder*=Prefix i], input[placeholder*=Format i], input[placeholder*=Suffix i]');
    this.idPartInputs = this.root.locator('input[name*=prefix i], input[name*=format i], input[name*=suffix i]');
    this.autoGenerateBox = this.root.getByRole('checkbox').first();
    this.labelTexts = this.root.locator('label, p, span');
    this.inStockText = this.root.getByText(/in-stock/i).first();
    this.inStockStatus = this.root.getByRole('combobox').filter({ hasText: /in-stock/i }).first();
    this.textInputs = this.root.locator('input[type=text], input:not([type]), textarea');
    this.inputs = this.root.locator('input');
    this.inputsAndTextareas = this.root.locator('input, textarea');
    this.firstTextbox = this.root.getByRole('textbox').first();
    this.cancelButtons = this.root.getByRole('button', { name: /^Cancel$/i });
    this.radios = this.root.getByRole('radio');
    this.requiredMessage = this.root.getByText(/This field is required/i).first();
    this.employeeIdInput = this.root.getByText(/^\s*Employee Id\s*\*?\s*$/i).first().locator('xpath=following::input[1]');
    this.historyHeaders = this.root.locator('thead th');
    this.historyRows = this.root.locator('tbody tr');
    this.brandDialogTitle = page.getByText(/Add Brand/i).first();
    this.options = page.locator('[cmdk-item], [role=option]');
    this.optionList = page.locator('[cmdk-list], [role=listbox], [cmdk-empty]').last();
    this.calendar = page.locator('[role=dialog], [role=grid]').last();
    this.calendarNext = this.calendar.locator('button[name="next-month"], button[aria-label*="next" i], .rdp-nav_button_next').first();
  }

  /** The combobox right after a label (flags 'i' = any case). */
  comboUnder(label, flags = '') { return this.root.getByText(labelRe(label, flags)).first().locator('xpath=following::*[@role="combobox"][1]'); }

  /** The date button right after a label (e.g. "Assigned Date"). */
  dateUnder(label) { return this.root.getByText(labelRe(label, 'i')).first().locator('xpath=following::button[1]'); }

  /** The button or combobox right after a label (used to read its red outline). */
  pickerUnder(label) { return this.root.getByText(labelRe(label, 'i')).first().locator('xpath=following::*[self::button or @role="combobox"][1]'); }

  /** The first control after an identity-field label ("." and "/" in the label match any character). */
  identityControl(label) {
    return this.root.getByText(new RegExp(`^\\s*${label.replace(/[./]/g, '.')}\\s*\\*?\\s*$`, 'i')).first()
      .locator('xpath=following::*[self::input or self::textarea or self::button or @role="combobox"][1]');
  }

  /** "Repair with" radio option by its text: Employee / Branch / Vendor. */
  repairWith(option) { return this.root.getByText(new RegExp(`^\\s*${option}\\s*$`)).last(); }

  /** Brand: picks it, or adds it through "Add New" when missing, then picks it. */
  async chooseBrand(brand) {
    const d = this.root;
    try { return await choose(d, 'Brand', brand); } catch {
      await this.page.keyboard.press('Escape').catch(() => {});
      await choose(d, 'Brand', 'Add New');
      const b = this.page.locator('[role=dialog]').last();
      await b.getByRole('textbox').first().fill(brand);
      await clickAndRead(b, /^Add$/i);
      return choose(d, 'Brand', brand);
    }
  }

  /**
   * Fills Add Asset in screen order, leaving out the fields `skip` names
   * (Category accepts the proposed ID). Returns the proposed ID ('' if none).
   */
  async fillAll({ category, sn, vendor, branch, brand, model, description, skip = [] }) {
    const d = this.root;
    let id = '';
    if (!skip.includes('Category')) { await choose(d, 'Category', category); id = await this.autoId.proposal(); }
    if (!skip.includes('Serial No./MAC ID')) await fill(d, /Serial No\.?\s*\/\s*MAC ID/i, sn);
    if (!skip.includes('Vendor')) await choose(d, 'Vendor', vendor);
    if (!skip.includes('Branch')) await choose(d, 'Branch', branch).catch(() => choose(d, 'Branch'));
    if (!skip.includes('Brand')) await this.chooseBrand(brand);
    if (!skip.includes('Model')) await fill(d, /^Model/i, model);
    const today = new Date();
    if (!skip.includes('Acquired Date')) await pickDate(this.page, this.datePickers.nth(0), today);
    if (!skip.includes('Warranty Starts')) await pickDate(this.page, this.datePickers.nth(1), today);
    if (!skip.includes('Warranty Ends')) await pickDate(this.page, this.datePickers.nth(2), addDays(today, 365));
    if (!skip.includes('Asset Description')) await fill(d, /Asset Description/i, description);
    return id;
  }

  /**
   * After the Category: Serial, Vendor, Branch (or the first branch), Brand (or the first brand), Model,
   * Acquired = Warranty Starts = today, Warranty Ends = today + 365, Asset Description.
   */
  async fillAfterCategory({ sn, vendor, branch, brand, model, description }) {
    const d = this.root;
    await fill(d, /Serial No\.?\s*\/\s*MAC ID/i, sn);
    await choose(d, 'Vendor', vendor);
    await choose(d, 'Branch', branch).catch(() => choose(d, 'Branch'));
    await choose(d, 'Brand', brand).catch(() => choose(d, 'Brand'));
    await fill(d, /^Model/i, model);
    await pickDate(this.page, this.datePickers.nth(0), new Date());
    await pickDate(this.page, this.datePickers.nth(1), new Date());
    await pickDate(this.page, this.datePickers.nth(2), addDays(new Date(), 365));
    await fill(d, /Asset Description/i, description);
  }

  /** The Status options offered in Edit Asset (the list is closed again). */
  async statusOptions() {
    await this.comboUnder('Status', 'i').click(); await this.page.waitForTimeout(800);
    const items = (await this.options.allInnerTexts()).map((t) => t.trim()).filter(Boolean);
    await this.page.keyboard.press('Escape');
    return items;
  }

  /** Status value shown in Edit Asset. */
  async statusValue() { return (await this.comboUnder('Status', 'i').innerText().catch(() => '')).trim(); }

  /** Status › Assign to an employee on a date (default: today), Update; returns the toast. */
  async assignTo(employee, date) {
    await choose(this.root, 'Status', 'Assign');
    await choose(this.root, 'Employee Assigned To', employee);
    await pickDate(this.page, this.dateUnder('Assigned Date'), date || new Date());
    return clickAndRead(this.root, /^Update$/i);
  }

  /** Status › Return with a date ("Pick a Date", default: today), Update; returns the toast. */
  async returnOn(date) {
    await choose(this.root, 'Status', 'Return');
    await pickDate(this.page, this.pickADateButtons.last(), date || new Date());
    return clickAndRead(this.root, /^Update$/i);
  }

  /** Status › Repair with Vendor, Repair Date today, expected return in 7 days, Update; returns the toast. */
  async sendToRepair(vendor) {
    await choose(this.root, 'Status', 'Repair');
    await this.repairWith('Vendor').click();
    await choose(this.root, 'Repair Assigned To', vendor);
    await pickDate(this.page, this.dateUnder('Repair Date'), new Date());
    await pickDate(this.page, this.dateUnder('Repair Expected Return Date'), addDays(new Date(), 7));
    return clickAndRead(this.root, /^Update$/i);
  }

  /** Opens the ASSET HISTORY tab. */
  async openHistory(tab = /^\s*ASSET HISTORY\s*$/i) {
    await this.root.getByText(tab).first().click(); await pause(this.page, 2000);
  }
}

/** Asset QR popup (AST-P-01-M4). Closes by a click outside (no X). */
class AssetQrPopup {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.root = page.locator('[role=dialog]').last();
    this.downloadAsButtons = this.root.getByRole('button', { name: /Download As/i });
    this.closeButtons = this.root.getByRole('button', { name: /Close|×|✕/i });
    this.images = this.root.locator('svg, canvas, img');
    this.menuItems = page.locator('[role=menuitem], [role=option], [cmdk-item]');
  }

  /** A format in the open Download As menu: SVG / PNG / JPEG. */
  format(fmt) { return this.menuItems.filter({ hasText: new RegExp(`^\\s*${fmt}\\s*$`) }).first(); }
}

/** Category page (AST-P-02). */
class CategoryPage extends AssetScreen {
  constructor(page) {
    super(page);
    this.addButton = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByRole('button', { name: /^\s*\+?\s*Category\s*$/i }).first();
  }

  /** Sidebar Asset Management › Category, then a settle wait. */
  async open(wait = 3000) {
    await openMenu(this.page, 'Asset Management', 'Category', CATEGORY);
    await this.page.waitForTimeout(wait);
  }

  /** Row edit icon (first icon in the last cell). */
  editIcon(row) { return row.locator('td').last().locator('button, svg').first(); }

  /** A count cell of a row by column index. */
  cell(row, index) { return row.locator('td').nth(index); }

  /** Clicks a count (link inside the cell, else the cell) — opens View Assets filtered. */
  async openCount(cell) {
    await cell.locator('a, button, span').first().click().catch(() => cell.click()); await pause(this.page, 3000);
  }
}

/** Add / Edit dialogs of Category and Vendors: Cancel, X, Update. */
class MasterDialog {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.root = page.locator('[role=dialog]').last();
    this.buttons = this.root.getByRole('button');
    this.cancelButton = this.root.getByRole('button', { name: /^Cancel$/i });
    this.cancelUpdateButtons = this.root.getByRole('button', { name: /^(Cancel|Update)$/i });
    this.closeButton = this.root.locator('button:has(svg.lucide-x), button[aria-label*=close i]').first();
    this.inputs = this.root.locator('input');
    this.inputsAndTextareas = this.root.locator('input, textarea');
  }
}

/** Add Category / Edit Category dialog (AST-P-02): Category, Prefix / Format / Suffix ("Enter Code" ×3), Result. */
class CategoryDialog extends MasterDialog {
  constructor(page) {
    super(page);
    this.heading = this.root.getByText(/^\s*Add Category\s*$/i);
    this.name = this.root.getByPlaceholder('Enter Category');
    this.codes = this.root.getByPlaceholder('Enter Code');
    this.placeholderInputs = this.root.locator('input[placeholder]');
    this.resultInputs = this.root.locator('input:not([placeholder])');
  }

  /** Fills the given fields in screen order (null / undefined = left as it is). */
  async fill({ name, prefix, format, suffix }) {
    if (name != null) await this.name.fill(name);
    if (prefix != null) await this.codes.nth(0).fill(prefix);
    if (format != null) await this.codes.nth(1).fill(format);
    if (suffix != null) await this.codes.nth(2).fill(suffix);
  }
}

/** Vendors page (AST-P-03). */
class VendorsPage extends AssetScreen {
  constructor(page) {
    super(page);
    this.addButton = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByRole('button', { name: /^\s*\+?\s*Vendor\s*$/i }).first();
    this.confirmDialog = page.locator('[role=dialog], [role=alertdialog]').last();
  }

  /** Sidebar Asset Management › Vendors, then a settle wait. */
  async open(wait = 3000) {
    await openMenu(this.page, 'Asset Management', 'Vendors', VENDORS);
    await this.page.waitForTimeout(wait);
  }

  /** Row edit icon (first icon in the last cell). */
  editIcon(row) { return row.locator('td').last().locator('button, svg').first(); }

  /** Row bin icon (last icon in the last cell). */
  binIcon(row) { return row.locator('td').last().locator('button, svg').last(); }
}

/** Add Vendor / Edit Vendor dialog (AST-P-03). */
class VendorDialog extends MasterDialog {
  constructor(page) {
    super(page);
    this.heading = this.root.getByText(/^\s*Add Vendor\s*$/i);
    this.name = this.root.getByPlaceholder('Enter Vendor Name');
    this.contact = this.root.getByPlaceholder('Enter Contact Name');
    this.phone = this.root.locator('input[type=tel]').first();
    this.email = this.root.getByPlaceholder('Enter Email');
    this.website = this.root.getByPlaceholder('Enter Website');
    this.address = this.root.getByPlaceholder('Enter Address');
    this.country = this.root.locator('select, button[aria-haspopup], [role=combobox]').first();
    this.firstCountry = page.locator('[role=option], option, [cmdk-item], li').first();
  }

  /** Fills the given fields in screen order (null / undefined = left empty). */
  async fill({ name, contact, phone, email, website, address }) {
    if (name != null) await this.name.fill(name);
    if (contact != null) await this.contact.fill(contact);
    if (phone != null) await this.phone.fill(phone);
    if (email != null) await this.email.fill(email);
    if (website != null) await this.website.fill(website);
    if (address != null) await this.address.fill(address);
  }
}

/** Reports › Asset Report (AST-P-04, RPT-P-06). */
class AssetReportPage extends AssetScreen {
  constructor(page) {
    super(page);
    this.main = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))');
    this.customizeTableButton = page.getByRole('button', { name: /Customize Table/i }).first();
    this.downloadReportButton = page.getByRole('button', { name: /Download Report/i }).first();
    this.customizePanel = page.locator('[role=dialog], [role=menu], [data-radix-popper-content-wrapper]').last();
    this.iconTooltips = page.locator('[role=tooltip]');
    this.openedDialog = page.locator('[role=dialog], [role=alertdialog]').last();
  }

  /** Sidebar Reports › Asset Report, then a settle wait. */
  async open(wait = 4000) {
    await openMenu(this.page, 'Reports', 'Asset Report', ASSET_REPORT);
    await this.page.waitForTimeout(wait);
  }

  /** Icons in the Actions cell of a row. */
  actionIcons(row) { return row.locator('td').last().locator('button, svg'); }
}

module.exports = {
  ViewAssetsPage, AssetForm, AutoIdPopup, AssetQrPopup,
  CategoryPage, CategoryDialog, VendorsPage, VendorDialog, AssetReportPage,
};
