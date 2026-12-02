// ------------------------------------------------------------------
// E2E — 09. Asset Management › Add Asset + Auto-Generate Asset ID (E2E-AST-012…024), approved 29-Nov-2026.
// Source: E2E_Test_Cases_v0.1.md "# Part: Asset Management and Reports"; manual C09 (AST-P-01-M1, -M2).
// Added, not yet run. All writes only in the QA Auto organisation ('qaAdmin'); assets cannot be
// deleted, so every saved test asset carries a unique "QA-AUTO-SN-<stamp>" serial.
// Test data used: Category QA Auto Laptops (QA/001/L), QA Auto Monitors (QM/010/X), Vendor
// QA Auto Vendor 1, Brand QA Auto Brand. Write cases create a missing master first (QA writes);
// read-only cases skip ("Test data") until it exists.
// .env: E2E_QA_AUTO_BRANCH (else your Test Data "QA branch", else created); E2E_EMPTY_ASSET_ORG_USER / _PASSWORD =
// admin of a QA org with no asset categories / vendors (E2E-AST-022).
// ------------------------------------------------------------------
const { test, expect, expected, actual, signIn, openMenu, tableHeaders, tableRows, redFields, dialog, fill, choose, clickAndRead, stamp, testFile, TINY_PNG, TINY_PDF } = require('../../utils/sanity');
const { pickDate, addDays } = require('../../utils/datePicker');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { ViewAssetsPage, AssetForm, CategoryPage, CategoryDialog, VendorsPage, VendorDialog, AssetReportPage } = require('../../pages/AssetPages');
const { qaMaster, ensureQaMasters, ensureQaMastersOn } = require('../../utils/orgOptions');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const QA_BRANCH = qaMaster('branch', 'E2E_QA_AUTO_BRANCH');   // the tester's own QA branch (test data "QA branch")
const LAPTOPS = { name: 'QA Auto Laptops', prefix: 'QA', format: '001', suffix: 'L' };
const MONITORS = { name: 'QA Auto Monitors', prefix: 'QM', format: '010', suffix: 'X' };
const VENDOR1 = 'QA Auto Vendor 1';
const BRAND = 'QA Auto Brand';
const REQUIRED = ['Category', 'Serial No./MAC ID', 'Vendor', 'Branch', 'Brand', 'Model', 'Acquired Date', 'Warranty Starts', 'Warranty Ends', 'Asset Description'];

// ---------------- helpers for this file ----------------

const mainText = async (page) => (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).replace(/\s+/g, ' ');
async function rowsAsObjects(page) {
  const headers = await tableHeaders(page);
  const cells = await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())));
  return cells.filter((c) => c.length > 1).map((c) => Object.fromEntries(headers.map((h, i) => [h, c[i] ?? ''])));
}
const col = (row, re) => { const k = Object.keys(row || {}).find((h) => re.test(h)); return k ? row[k] : undefined; };
const serial = () => `QA-AUTO-SN-${stamp()}`;

/** Category row (by name) on the Category page as an object, or undefined. */
async function categoryRow(page, name) {
  await new CategoryPage(page).open();
  return (await rowsAsObjects(page)).find((r) => col(r, /^Category$/i) === name);
}

/** Adds a category (Category page › Category button). Returns the toast. */
async function addCategory(page, { name, prefix, format, suffix }) {
  const categories = new CategoryPage(page);
  await categories.open(2500);
  await categories.addButton.click();
  const d = dialog(page);
  await new CategoryDialog(page).fill({ name, prefix, format, suffix });
  return clickAndRead(d, /^Add$/i);
}

/** Adds a vendor (Vendors page › Vendor button). Returns the toast. */
async function addVendor(page, name, { address = 'QA Auto Street' } = {}) {
  const vendors = new VendorsPage(page);
  await vendors.open(2500);
  await vendors.addButton.click();
  const d = dialog(page);
  await new VendorDialog(page).fill({ name, contact: 'QA Auto Contact', phone: '312345', email: 'qa.auto.vendor@example.com', website: 'www.qa-auto-vendor.example', address: address || null });
  return clickAndRead(d, /^Add$/i);
}

/** Makes sure the QA masters exist (QA writes, QA Auto org only). */
async function ensureMasters(page, categories = [LAPTOPS]) {
  for (const c of categories) if (!(await categoryRow(page, c.name))) await addCategory(page, c);
  const vendors = new VendorsPage(page);
  await vendors.open(2500);
  if (!(await vendors.matching(VENDOR1).count())) await addVendor(page, VENDOR1);
}

/** Opens Add Asset from View Assets; returns the dialog. */
const openAddAsset = (page) => new ViewAssetsPage(page).openAddAsset();

/** Fills Add Asset completely (except what `skip` names) and returns { id, serial }. */
async function fillAsset(page, { category = LAPTOPS.name, sn = serial(), vendor = VENDOR1, brand = BRAND, model = 'QA Auto M1', description = 'QA Auto laptop', skip = [] } = {}) {
  const id = await new AssetForm(page).fillAll({ category, sn, vendor, branch: QA_BRANCH, brand, model, description, skip });
  return { id, sn };
}

/** Adds a complete QA asset and returns { id, sn, toast }. */
async function addAsset(page, opts = {}) {
  const d = await openAddAsset(page);
  const a = await fillAsset(page, opts);
  const toast = await clickAndRead(d, /^Add$/i);
  test.info().annotations.push({ type: 'Created data', description: `Asset ${a.id} serial ${a.sn} (QA Auto org)` });
  await pause(page, 2500);
  return { ...a, toast };
}

test.describe('E2E › Asset Management › Add Asset', () => {
  // the tester's own QA items for this file — created (QA-named) only when this organisation does not have them
  test.beforeAll(async ({ browser }) => { await ensureQaMasters(browser, { branch: QA_BRANCH }, 'qaAdmin'); });
  test.slow();

  test('E2E-AST-012 Add an asset with every field, from beginning to end @e2e @assets', async ({ page }) => {
    expected('Toast "Asset Added Successfully"; new row first: ID (no hyphens), QA Auto Laptops, serial, QA Auto Brand, QA Auto M1, "-", In Stock; Category Total and Instock +1; history one "Unassigned" row; listed in Asset Report.');
    const view = new ViewAssetsPage(page);
    const form = new AssetForm(page);
    await signIn(page, 'qaAdmin');
    await ensureMasters(page);
    const before = await categoryRow(page, LAPTOPS.name);
    // 1. View Assets › Add Asset
    const d = await openAddAsset(page);
    // 2. Asset Images: a QA image
    await form.fileInputs.first().setInputFiles(testFile('qa-auto-asset.png', TINY_PNG)).catch(() => {});
    // 3–10. Category (accept the proposed ID), serial, vendor, branch, brand, model, dates, description
    const a = await fillAsset(page);
    // 11. Remarks, Attachment
    await fill(d, /^Remarks/i, 'QA Auto remark').catch(() => {});
    await form.fileInputs.last().setInputFiles(testFile('qa-auto-attachment.pdf', TINY_PDF)).catch(() => {});
    // 12. Add
    const toast = await clickAndRead(d, /^Add$/i);
    test.info().annotations.push({ type: 'Created data', description: `Asset ${a.id} serial ${a.sn} (QA Auto org)` });
    await pause(page, 3000);
    const first = (await rowsAsObjects(page))[0] || {};
    const after = await categoryRow(page, LAPTOPS.name);
    // Asset History of the new asset
    await view.open(2500);
    await view.actionIcons(view.row(a.sn)).nth(1).click();
    await form.openHistory(/ASSET HISTORY/i);
    const history = (await form.historyRows.allInnerTexts()).map((r) => r.replace(/\s+/g, ' '));
    await page.keyboard.press('Escape');
    // Asset Report
    await new AssetReportPage(page).open();
    const inReport = (await mainText(page)).includes(a.sn);
    actual(`Proposed ${a.id}; toast "${toast}"; first row ${Object.values(first).join(' · ')}; Category Total ${col(before, /Total/i)}→${col(after, /Total/i)}, Instock ${col(before, /Instock/i)}→${col(after, /Instock/i)}; history ${JSON.stringify(history)}; in Asset Report ${inReport}.`);
    expect(toast).toMatch(/Asset Added Successfully/i);
    expect(col(first, /Asset ID/i)).toBe(a.id.replace(/-/g, ''));
    expect(col(first, /Serial/i)).toBe(a.sn);
    expect(col(first, /^Category$/i)).toBe(LAPTOPS.name);
    expect(col(first, /Brand/i)).toBe(BRAND);
    expect(col(first, /Model/i)).toBe('QA Auto M1');
    expect(col(first, /Assigned Employee/i)).toBe('-');
    expect(col(first, /^Status$/i)).toMatch(/In Stock/i);
    expect(Number(col(after, /Total/i))).toBe(Number(col(before, /Total/i) || 0) + 1);
    expect(Number(col(after, /Instock/i))).toBe(Number(col(before, /Instock/i) || 0) + 1);
    expect(history.length).toBe(1);
    expect(history[0]).toMatch(/Unassigned/i);
    expect(inReport).toBe(true);
  });

  test('E2E-AST-013 Form layout, required marks, locked Status @e2e @assets @prod-safe', async ({ page }) => {
    expected('Ten required fields marked *; Asset Images, Remarks, Attachment optional; Status locked "in-stock"; Prefix / Format / Suffix locked; Auto-Generate Asset ID unticked.');
    const form = new AssetForm(page);
    await signIn(page, 'qaAdmin');
    await openAddAsset(page);
    // 1. Read every label
    const labels = await form.labelTexts.evaluateAll((els) => [...new Set(els.filter((e) => e.childElementCount <= 1).map((e) => e.innerText.replace(/\s+/g, ' ').trim()).filter((t) => t && t.length < 40))]);
    const starred = REQUIRED.filter((r) => labels.some((l) => l.replace(/\s/g, '').startsWith(r.replace(/\s/g, '')) && /\*/.test(l)));
    const optional = ['Asset Images', 'Remarks', 'Attachment'].filter((o) => labels.some((l) => l.startsWith(o) && !/\*/.test(l)));
    // 2. Status; 3. Prefix / Format / Suffix
    const statusText = (await form.inStockText.innerText().catch(() => '')).trim();
    const statusEditable = await form.inStockStatus.isEnabled().catch(() => false);
    const codeInputs = form.codeInputs;
    const codesEditable = await codeInputs.evaluateAll((els) => els.filter((e) => !e.disabled && !e.readOnly).length);
    const autoBox = form.autoGenerateBox;
    const ticked = await autoBox.isChecked().catch(() => null);
    actual(`Required marked: ${starred.join(', ')}; optional unmarked: ${optional.join(', ')}; Status "${statusText}" editable ${statusEditable}; editable code boxes ${codesEditable}/${await codeInputs.count()}; Auto-Generate ticked ${ticked}.`);
    expect(starred).toEqual(REQUIRED);
    expect(optional).toEqual(['Asset Images', 'Remarks', 'Attachment']);
    expect(statusText).toMatch(/in-stock/i);
    expect(statusEditable).toBe(false);
    expect(codesEditable).toBe(0);
    expect(ticked).toBe(false);
  });

  test('E2E-AST-014 Add with all required fields blank @e2e @assets @negative @prod-safe', async ({ page }) => {
    expected('No message text; every required field red outline + "!"; form stays open; nothing saved.');
    await signIn(page, 'qaAdmin');
    await new ViewAssetsPage(page).open(2500);
    const before = (await rowsAsObjects(page)).length;
    const d = await openAddAsset(page);
    // 1. Add with nothing filled
    const toast = await clickAndRead(d, /^Add$/i, 6000);
    const red = await redFields(d);
    const open = await d.isVisible();
    await page.keyboard.press('Escape'); await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const after = (await rowsAsObjects(page)).length;
    actual(`Toast "${toast}"; red fields ${red}; form open ${open}; rows ${before}→${after}.`);
    expect(toast).toBe('');
    expect(red).toBeGreaterThanOrEqual(REQUIRED.length);
    expect(open).toBe(true);
    expect(after).toBe(before);
  });

  test('E2E-AST-015 Each required field blank, one at a time @e2e @assets @negative @prod-safe', async ({ page }) => {
    expected('Each time only the cleared field is outlined red with "!"; nothing saved.');
    await signIn(page, 'qaAdmin');
    test.skip(!(await categoryRow(page, LAPTOPS.name)), 'Test data: category QA Auto Laptops not found (E2E-AST-046).');
    const results = [];
    // Never saved: each round leaves exactly one required field empty
    for (const f of REQUIRED) {
      const d = await openAddAsset(page);
      await fillAsset(page, { skip: [f] });
      const toast = await clickAndRead(d, /^Add$/i, 6000);
      results.push({ f, red: await redFields(d), open: await d.isVisible(), toast });
      await page.keyboard.press('Escape'); await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 3000);
    }
    actual(results.map((r) => `${r.f}: red ${r.red}, open ${r.open}${r.toast ? `, toast "${r.toast}"` : ''}`).join('; '));
    for (const r of results) { expect(r.red, `${r.f} only`).toBeGreaterThanOrEqual(1); expect(r.open).toBe(true); expect(r.toast).not.toMatch(/Success/i); }
  });

  test('E2E-AST-016 Serial No./MAC ID and Model length 50 / 51 @e2e @assets', async ({ page }) => {
    expected('Input stops at 50 (or an error for 51 — record, OI-504); 50-char values save and show in full in the list.');
    await signIn(page, 'qaAdmin');
    await ensureMasters(page);
    const sn50 = `QA-AUTO-SN-${stamp()}`.padEnd(50, 'X');
    const model50 = 'QA Auto Model '.padEnd(50, 'M');
    const d = await openAddAsset(page);
    // 1–3. Type 51 characters, read back
    await fill(d, /Serial No\.?\s*\/\s*MAC ID/i, `${sn50}Y`);
    await fill(d, /^Model/i, `${model50}Y`);
    const form = new AssetForm(page);
    const snLen = (await form.serialInput.inputValue().catch(() => '')).length;
    const modelLen = (await form.modelInput.inputValue().catch(() => '')).length;
    // 4. Add with 50-char values
    await page.keyboard.press('Escape');
    const a = await addAsset(page, { sn: sn50, model: model50 });
    const row = (await rowsAsObjects(page)).find((r) => col(r, /Serial/i) === sn50);
    actual(`Typed 51: Serial kept ${snLen}, Model kept ${modelLen}; save toast "${a.toast}"; row ${row ? Object.values(row).join(' · ') : 'not found'}.`);
    expect(snLen).toBeLessThanOrEqual(50);
    expect(modelLen).toBeLessThanOrEqual(50);
    expect(a.toast).toMatch(/Success/i);
    expect(col(row, /Serial/i)).toBe(sn50);
    expect(col(row, /Model/i)).toBe(model50);
  });

  test('E2E-AST-017 Date rules: Acquired any date, Warranty Ends not before Warranty Starts @e2e @assets @prod-safe', async ({ page }) => {
    expected('Acquired Date accepts past and future; in Warranty Ends every date before 10/12/2026 is disabled.');
    await signIn(page, 'qaAdmin');
    const form = new AssetForm(page);
    await openAddAsset(page);
    const shown = async (i) => (await form.datePickers.nth(i).innerText().catch(() => '')).trim();
    // 1. Future, then past Acquired Date
    await pickDate(page, form.datePickers.nth(0), addDays(new Date(), 40)); const future = await shown(0);
    await pickDate(page, form.datePickers.nth(0), addDays(new Date(), -40)); const past = await shown(0);
    // 2. Warranty Starts = 10/12/2026; 3. open Warranty Ends
    await pickDate(page, form.datePickers.nth(1), new Date(2026, 11, 10));
    await form.datePickers.nth(2).click(); await pause(page, 1000);
    const cal = form.calendar;
    // Show December 2026 (calendar opens on the current month: Nov 2026)
    const header = async () => (await cal.innerText().catch(() => '')).replace(/\s+/g, ' ');
    if (!/December 2026/i.test(await header())) await form.calendarNext.click().catch(() => {});
    const disabledDays = await cal.locator('button[disabled], [aria-disabled=true]').evaluateAll((b) => b.map((x) => Number(x.innerText.trim())).filter((n) => n));
    await page.keyboard.press('Escape');
    actual(`Acquired future "${future}", past "${past}"; Warranty Ends in Dec 2026 disabled days: ${disabledDays.join(', ')}.`);
    expect(future).toMatch(/\d{2}\/\d{2}\/\d{4}/);
    expect(past).toMatch(/\d{2}\/\d{2}\/\d{4}/);
    for (let day = 1; day < 10; day++) expect(disabledDays, `${day}/12 disabled`).toContain(day);
    expect(disabledDays).not.toContain(10);
  });

  test('E2E-AST-018 Dropdown sources: Category, Vendor, Branch @e2e @assets @prod-safe', async ({ page }) => {
    expected('Category = exactly the Category page list; Vendor = exactly the Vendors page list; Branch = every branch of the organisation.');
    const form = new AssetForm(page);
    await signIn(page, 'qaAdmin');
    const listOf = async (label) => {
      await form.comboUnder(label).click();
      await page.waitForTimeout(800);
      const items = (await form.options.allInnerTexts()).map((t) => t.trim()).filter((t) => t && !/^Add New$|^No data/i.test(t));
      await page.keyboard.press('Escape'); return items.sort();
    };
    await openAddAsset(page);
    const lists = { Category: await listOf('Category'), Vendor: await listOf('Vendor'), Branch: await listOf('Branch') };
    await page.keyboard.press('Escape');
    // 2. Compare with Category page, Vendors page and Organization › Branch
    await new CategoryPage(page).open(2500);
    const categories = (await rowsAsObjects(page)).map((r) => col(r, /^Category$/i)).sort();
    await new VendorsPage(page).open(2500);
    const vendors = (await rowsAsObjects(page)).map((r) => col(r, /^Vendor$/i)).sort();
    await openMenu(page, 'Organization', 'Branch', '/app/organization/branch'); await pause(page, 3000);
    const branchText = await mainText(page);
    const missingBranches = lists.Branch.filter((b) => !branchText.includes(b));
    actual(`Add Asset — Category: ${lists.Category.join(', ')}; Vendor: ${lists.Vendor.join(', ')}; Branch: ${lists.Branch.join(', ')}. Category page: ${categories.join(', ')}; Vendors page: ${vendors.join(', ')}; branches not on Branch page: ${missingBranches.join(', ') || 'none'}.`);
    expect(lists.Category).toEqual(categories);
    expect(lists.Vendor).toEqual(vendors);
    expect(lists.Branch.length).toBeGreaterThan(0);
    expect(missingBranches).toEqual([]);
  });

  test('E2E-AST-019 Brand › Add New @e2e @assets', async ({ page }) => {
    expected('Blank → Brand* flagged, not saved; Cancel closes; save → toast "Make Added Successfully"; new brand in the list but NOT selected automatically.');
    await signIn(page, 'qaAdmin');
    const brand = `QA Auto Brand ${stamp()}`;
    const form = new AssetForm(page);   // root = the last open dialog: Add Asset, or Add Brand while that is open
    const d = await openAddAsset(page);
    // 1–2. Brand list › Add New
    await choose(d, 'Brand', 'Add New');
    let b = dialog(page);
    // 3. Add blank
    const blank = await clickAndRead(b, /^Add$/i, 5000);
    const red = await redFields(b);
    // 4. Cancel
    await form.cancelButtons.first().click(); await page.waitForTimeout(800);
    const closed = !(await form.brandDialogTitle.isVisible().catch(() => false));
    // 5. Add New again, Brand = new name, Add
    await choose(d, 'Brand', 'Add New'); b = dialog(page);
    await form.firstTextbox.fill(brand);
    const saved = await clickAndRead(b, /^Add$/i);
    test.info().annotations.push({ type: 'Created data', description: `Brand ${brand} (QA Auto org)` });
    // 6. Brand still empty; new brand in the list
    const brandField = (await form.comboUnder('Brand').innerText().catch(() => '')).trim();
    await form.comboUnder('Brand').click();
    const listed = await form.options.filter({ hasText: brand }).count();
    await page.keyboard.press('Escape');
    actual(`Blank: toast "${blank}", red ${red}; Cancel closed ${closed}; save toast "${saved}"; Brand field shows "${brandField}"; listed ${listed > 0}.`);
    expect(red).toBeGreaterThanOrEqual(1);
    expect(blank).not.toMatch(/Success/i);
    expect(closed).toBe(true);
    expect(saved).toMatch(/Make Added Successfully/i);
    expect(listed).toBeGreaterThan(0);
    expect(brandField).not.toContain(brand);
  });

  test('E2E-AST-020 Cancel discards @e2e @assets @negative @prod-safe', async ({ page }) => {
    expected('Modal closes; no row added; reopened form is empty; category counts unchanged.');
    await signIn(page, 'qaAdmin');
    test.skip(!(await categoryRow(page, LAPTOPS.name)), 'Test data: category QA Auto Laptops not found (E2E-AST-046).');
    const catBefore = await categoryRow(page, LAPTOPS.name);
    const form = new AssetForm(page);
    await new ViewAssetsPage(page).open(2500);
    const before = (await rowsAsObjects(page)).length;
    const d = await openAddAsset(page);
    const sn = serial();
    await fillAsset(page, { sn });
    // 1. Cancel
    await form.cancelButtons.last().click(); await pause(page, 1500);
    const closed = !(await d.isVisible().catch(() => false));
    const after = (await rowsAsObjects(page)).length;
    // 2. Reopen
    await openAddAsset(page);
    const values = await form.textInputs.evaluateAll((els) => els.map((e) => e.value).filter(Boolean));
    await page.keyboard.press('Escape');
    const catAfter = await categoryRow(page, LAPTOPS.name);
    actual(`Closed ${closed}; rows ${before}→${after}; values left in reopened form: ${values.join(', ') || 'none'}; category ${JSON.stringify(catBefore)} → ${JSON.stringify(catAfter)}.`);
    expect(closed).toBe(true);
    expect(after).toBe(before);
    expect(values.filter((v) => v.includes(sn) || /QA Auto/.test(v))).toEqual([]);
    expect(catAfter).toEqual(catBefore);
  });

  test('E2E-AST-021 Ticking Auto-Generate before a Category @e2e @assets @negative @prod-safe', async ({ page }) => {
    expected('No popup, no message; box stays ticked; Prefix / Format / Suffix stay empty.');
    await signIn(page, 'qaAdmin');
    const form = new AssetForm(page);
    await openAddAsset(page);
    const box = form.autoGenerateBox;
    // 1. Tick Auto-Generate Asset ID
    await box.click();
    await pause(page, 1500);
    const popup = await form.autoId.label.isVisible().catch(() => false);
    const toast = await page.locator('.rnc__notification-item').count();
    const codes = await form.codeInputs.evaluateAll((els) => els.map((e) => e.value).filter(Boolean));
    actual(`Popup ${popup}; toasts ${toast}; ticked ${await box.isChecked().catch(() => null)}; code values ${codes.join(', ') || 'none'}.`);
    expect(popup).toBe(false);
    expect(toast).toBe(0);
    expect(await box.isChecked()).toBe(true);
    expect(codes).toEqual([]);
  });

  test('E2E-AST-022 No categories / no vendors → cannot add @e2e @assets @negative', async ({ page }) => {
    expected('Category and Vendor lists show only "No data" (no Add New); Brand "No data" + Add New; Add fails (Category / Vendor flagged).');
    // Needs an organisation without asset masters: a separate QA org admin from .env
    const user = process.env.E2E_EMPTY_ASSET_ORG_USER; const password = process.env.E2E_EMPTY_ASSET_ORG_PASSWORD;
    test.skip(!user || !password, 'Test data: E2E_EMPTY_ASSET_ORG_USER / _PASSWORD (QA org with no asset categories / vendors) not set in .env.');
    const login = new LoginPage(page); await login.open(); await login.login(user, password);
    await new DashboardPage(page).waitUntilLoaded();
    const form = new AssetForm(page);
    const d = await openAddAsset(page);
    const optionsOf = async (label) => {
      await form.comboUnder(label).click();
      await page.waitForTimeout(800);
      const t = (await form.optionList.innerText().catch(() => '')).replace(/\s+/g, ' ');
      await page.keyboard.press('Escape'); return t;
    };
    const cat = await optionsOf('Category'); const ven = await optionsOf('Vendor'); const brand = await optionsOf('Brand');
    // 3. Fill everything else, Add
    await fillAsset(page, { skip: ['Category', 'Vendor', 'Brand'] });
    const toast = await clickAndRead(d, /^Add$/i, 6000);
    const red = await redFields(d);
    actual(`Category list "${cat}"; Vendor list "${ven}"; Brand list "${brand}"; Add toast "${toast}", red ${red}.`);
    expect(cat).toMatch(/No data/i); expect(cat).not.toMatch(/Add New/i);
    expect(ven).toMatch(/No data/i); expect(ven).not.toMatch(/Add New/i);
    expect(brand).toMatch(/Add New/i);
    expect(toast).not.toMatch(/Success/i);
    expect(red).toBeGreaterThanOrEqual(2);
  });

  test('E2E-AST-023 Auto-Generate popup content and click-to-fill @e2e @assets @prod-safe', async ({ page }) => {
    expected('Popup title Auto-Generate Asset ID, "Auto-Generated ID: QA-nnn-L"; click fills Prefix QA / Format nnn / Suffix L, ticks the box, closes the popup.');
    await signIn(page, 'qaAdmin');
    test.skip(!(await categoryRow(page, LAPTOPS.name)), 'Test data: category QA Auto Laptops not found (E2E-AST-046).');
    const form = new AssetForm(page);
    const d = await openAddAsset(page);
    // 1. Category = QA Auto Laptops; 2. read popup
    await choose(d, 'Category', LAPTOPS.name);
    const title = await form.autoId.title.count();
    const id = await form.autoId.proposal(false);
    // 3. Click the ID
    await form.autoId.idOption(id).click().catch(() => {});
    await pause(page, 1000);
    const popupGone = !(await form.autoId.label.isVisible().catch(() => false));
    const codes = await form.codeInputs.evaluateAll((els) => els.map((e) => e.value));
    const ticked = await form.autoGenerateBox.isChecked().catch(() => null);
    await page.keyboard.press('Escape');
    actual(`Popup title shown ${title > 0}; ID "${id}"; after click codes ${codes.join(' / ')}, ticked ${ticked}, popup closed ${popupGone}.`);
    expect(title).toBeGreaterThan(0);
    expect(id).toMatch(/^QA-\d{3,}-L$/);
    expect(codes).toEqual(id.split('-'));
    expect(ticked).toBe(true);
    expect(popupGone).toBe(true);
  });

  test('E2E-AST-024 Series increments and keeps digits; stored without hyphens @e2e @assets', async ({ page }) => {
    expected('Next laptop proposed QA-(n+1)-L, listed without hyphens; first monitor keeps the digits (QM-011-X style); list, Edit Asset, QR label and Asset Report show the hyphen-less ID.');
    await signIn(page, 'qaAdmin');
    await ensureMasters(page, [LAPTOPS, MONITORS]);
    // 1–2. Two laptops in a row: the second proposal is the first + 1
    const a1 = await addAsset(page);
    const a2 = await addAsset(page);
    // 3. Add Asset › QA Auto Monitors
    const m = await addAsset(page, { category: MONITORS.name, model: 'QA Auto Monitor M1', description: 'QA Auto monitor' });
    const n = (id) => Number((id.split('-')[1] || 'NaN'));
    const listed = (await rowsAsObjects(page)).map((r) => col(r, /Asset ID/i));
    // Edit Asset, QR label and Asset Report show the hyphen-less ID
    const view = new ViewAssetsPage(page);
    const row = view.row(a2.sn);
    await view.actionIcons(row).nth(1).click(); await pause(page, 1500);
    const editText = await dialog(page).innerText().catch(() => '');
    const editValues = await new AssetForm(page).inputs.evaluateAll((els) => els.map((e) => e.value).join(' '));
    await page.keyboard.press('Escape'); await page.waitForTimeout(800);
    await view.actionIcons(row).nth(0).click(); await pause(page, 1500);
    const qrText = await dialog(page).innerText().catch(() => '');
    await page.mouse.click(5, 5);
    await new AssetReportPage(page).open();
    const report = await mainText(page);
    const plain = a2.id.replace(/-/g, '');
    actual(`Laptops ${a1.id} → ${a2.id}; monitor ${m.id} (category format ${MONITORS.format}); listed IDs ${listed.slice(0, 4).join(', ')}; Edit shows ${plain}: ${(editText + editValues).includes(plain)}; QR label: ${qrText.includes(plain)}; Asset Report: ${report.includes(plain)}.`);
    expect(n(a2.id)).toBe(n(a1.id) + 1);
    expect(a2.id.split('-')[1].length).toBe(a1.id.split('-')[1].length);
    expect(m.id).toMatch(/^QM-\d{3,}-X$/);
    expect(n(m.id)).toBeGreaterThan(Number(MONITORS.format));
    expect(listed).toContain(plain);
    expect(listed.join(' ')).not.toContain(a2.id);
    expect((editText + editValues).includes(plain) || (editValues.includes('QA') && editValues.includes(a2.id.split('-')[1]))).toBe(true);
    expect(qrText).toContain(plain);
    expect(report).toContain(plain);
  });
});
