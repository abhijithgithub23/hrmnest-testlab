// ------------------------------------------------------------------
// E2E — 09. Asset Management › Category and Vendors (E2E-AST-043…054), approved 29-Nov-2026.
// Source: E2E_Test_Cases_v0.1.md "# Part: Asset Management and Reports"; manual C09 (AST-P-02, AST-P-03).
// Added, not yet run. Writes only in the QA Auto organisation ('qaAdmin'). The fixed QA names of the
// document (QA Auto Laptops / Monitors, QA Auto Vendor 1 / 2) are created when missing; when they
// already exist, the add cases use a "QA Auto … <stamp>" twin so a re-run never collides.
// ------------------------------------------------------------------
const { test, expect, expected, actual, signIn, tableHeaders, redFields, needsYes, dialog, clickAndRead, stamp } = require('../../utils/sanity');
const { ViewAssetsPage, AssetForm, CategoryPage, CategoryDialog, VendorsPage, VendorDialog } = require('../../pages/AssetPages');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const LAPTOPS = { name: 'QA Auto Laptops', prefix: 'QA', format: '001', suffix: 'L' };
const MONITORS = { name: 'QA Auto Monitors', prefix: 'QM', format: '010', suffix: 'X' };
const VENDOR1 = 'QA Auto Vendor 1';
const VENDOR2 = 'QA Auto Vendor 2';
const CAT_COLUMNS = ['Category', 'Total', 'Instock', 'Assigned', 'Defect', 'Repair', 'Decomissioned', 'Stolen'];

// ---------------- helpers for this file ----------------

const mainText = async (page) => (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).replace(/\s+/g, ' ');
async function rowsAsObjects(page) {
  const headers = await tableHeaders(page);
  const cells = await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())));
  return cells.filter((c) => c.length > 1).map((c) => Object.fromEntries(headers.map((h, i) => [h, c[i] ?? ''])));
}
const col = (row, re) => { const k = Object.keys(row || {}).find((h) => re.test(h)); return k ? row[k] : undefined; };
const n = (v) => Number(String(v ?? '').replace(/[^\d.-]/g, '')) || 0;

/** Signs in (QA Auto admin unless who=null), opens the screen (a page-object class) from the sidebar; returns its page object. */
async function open(page, Screen, who = 'qaAdmin') {
  if (who) await signIn(page, who);
  const screen = new Screen(page);
  await screen.open();
  return screen;
}

/** Add Category dialog, filled (nothing saved). */
async function fillCategory(page, { name, prefix, format, suffix }) {
  await new CategoryPage(page).addButton.click();
  const d = dialog(page); await expect(d).toBeVisible({ timeout: 30_000 });
  await new CategoryDialog(page).fill({ name, prefix, format, suffix });
  return d;
}
/** Add Vendor dialog, filled (nothing saved). Pass null to leave a field empty. */
async function fillVendor(page, { name, contact = 'QA Auto Contact', phone = '312345', email = 'qa.auto.vendor@example.com', website = 'www.qa-auto-vendor.example', address = 'QA Auto Street' }) {
  await new VendorsPage(page).addButton.click();
  const d = dialog(page); await expect(d).toBeVisible({ timeout: 30_000 });
  await new VendorDialog(page).fill({ name, contact, phone, email, website, address });
  return d;
}
/** Letters-only short code for a re-run twin (codes must not clash with QA / QM). */
const twinCode = () => `Z${stamp().slice(-2)}`;

test.describe('E2E › Asset Management › Category and Vendors', () => {
  test.slow();

  test('E2E-AST-043 Category page layout, help, empty state @e2e @assets @prod-safe', async ({ page }) => {
    expected('ⓘ "Manage asset categories for classification and tracking"; Category button; columns Category · Total · Instock · Assigned · Defect · Repair · Decomissioned · Stolen; none: "No data found!".');
    // 1. Asset Management › Category; route
    const categories = await open(page, CategoryPage);
    await expect(page).toHaveURL(/\/app\/assetmanagement\/category/);
    // 2. ⓘ; 3. header and columns
    const help = await categories.helpText();
    const headers = await tableHeaders(page);
    const rows = await rowsAsObjects(page);
    actual(`Help "${help}"; Category button ${await categories.addButton.count()}; columns ${headers.join(' · ')}; ${rows.length} row(s).`);
    expect(help).toMatch(/Manage asset categories for classification and tracking/i);
    await expect(categories.addButton).toBeVisible();
    expect(headers.slice(0, CAT_COLUMNS.length)).toEqual(CAT_COLUMNS);
    if (!rows.length) expect(await mainText(page)).toContain('No data found!');
  });

  test('E2E-AST-044 Category counts reconcile with View Assets @e2e @assets @prod-safe', async ({ page }) => {
    expected('Total = assets in the category; each status count = its assets in that status; sum of status counts = Total; each count link opens View Assets with exactly those assets.');
    await open(page, ViewAssetsPage);
    const assets = (await rowsAsObjects(page)).filter((r) => col(r, /^Category$/i) === LAPTOPS.name);
    const categories = new CategoryPage(page);
    await categories.open();
    const row = (await rowsAsObjects(page)).find((r) => col(r, /^Category$/i) === LAPTOPS.name);
    test.skip(!row, 'Test data: category QA Auto Laptops not found (E2E-AST-046).');
    const map = { Instock: /In[ -]?Stock/i, Assigned: /In[ -]?Use/i, Defect: /Defect/i, Repair: /Repair/i, Decomissioned: /Decomission/i, Stolen: /Stolen/i };
    const mismatch = []; let sum = 0;
    for (const [c, re] of Object.entries(map)) {
      const shown = n(col(row, new RegExp(`^${c}$`, 'i'))); sum += shown;
      const real = assets.filter((a) => re.test(col(a, /^Status$/i) || '')).length;
      if (shown !== real) mismatch.push(`${c} ${shown} vs ${real}`);
    }
    // 2–3. Each non-zero count opens View Assets with exactly those assets
    const links = [];
    for (const c of Object.keys(map).filter((k) => n(col(row, new RegExp(`^${k}$`, 'i'))) > 0)) {
      await categories.open(2500);
      const headers = await tableHeaders(page);
      const cell = categories.cell(categories.row(LAPTOPS.name), headers.findIndex((h) => new RegExp(`^${c}$`, 'i').test(h)));
      await categories.openCount(cell);
      const listed = await rowsAsObjects(page);
      links.push({ c, want: n(col(row, new RegExp(`^${c}$`, 'i'))), got: listed.length, ok: listed.every((a) => col(a, /^Category$/i) === LAPTOPS.name && map[c].test(col(a, /^Status$/i) || '')) });
    }
    actual(`QA Auto Laptops row ${JSON.stringify(row)}; ${assets.length} asset(s) on View Assets; status sum ${sum}; mismatches ${mismatch.join(', ') || 'none'}; links ${links.map((l) => `${l.c} ${l.got}/${l.want} ${l.ok ? 'ok' : 'WRONG'}`).join(', ')}.`);
    expect(n(col(row, /^Total$/i))).toBe(assets.length);
    expect(sum).toBe(n(col(row, /^Total$/i)));
    expect(mismatch).toEqual([]);
    for (const l of links) { expect(l.got, `${l.c} link`).toBe(l.want); expect(l.ok).toBe(true); }
  });

  test('E2E-AST-045 Edit Category @e2e @assets', async ({ page }) => {
    expected('Edit Category prefilled (Category, Prefix, Format, Suffix, Result; Cancel / Update); update message recorded (OI-508); Result and the next proposed ID use the new Suffix; existing asset IDs unchanged.');
    const categories = await open(page, CategoryPage);
    const categoryDialog = new CategoryDialog(page);
    const view = new ViewAssetsPage(page);
    const form = new AssetForm(page);
    // A QA Auto Monitors twin is edited so the document's QA Auto Monitors (QM/010/X) stays as used by other cases
    const twin = { name: `QA Auto Monitors ${stamp()}`, prefix: twinCode(), format: '010', suffix: 'X' };
    const d0 = await fillCategory(page, twin);
    await clickAndRead(d0, /^Add$/i);
    test.info().annotations.push({ type: 'Created data', description: `Category ${twin.name} (${twin.prefix}/010/X → suffix Y), QA Auto org` });
    await pause(page, 2000);
    // 1–2. Row edit icon; prefilled
    await categories.editIcon(categories.row(twin.name)).click();
    const d = dialog(page); await expect(d).toBeVisible();
    const values = await categoryDialog.inputs.evaluateAll((els) => els.map((e) => e.value));
    const buttons = await categoryDialog.cancelUpdateButtons.allInnerTexts();
    // 3. Suffix → Y, Update
    await categoryDialog.codes.nth(2).fill('Y');
    const result = (await d.innerText()).replace(/\s+/g, ' ');
    const toast = await clickAndRead(d, /^Update$/i);
    // 4. Add Asset › the edited category: proposal uses Y (nothing saved)
    await view.open(2500);
    await view.addAssetButton.click();
    await form.comboUnder('Category').click();
    await form.options.filter({ hasText: twin.name }).first().click();
    const proposalText = await form.autoId.boxText();
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    actual(`Prefilled ${values.join(' / ')}; buttons ${buttons.join(', ')}; Result text "${result.slice(0, 160)}"; update toast "${toast}" (OI-508); next proposal "${proposalText}".`);
    expect(values).toEqual(expect.arrayContaining([twin.name, twin.prefix, '010', 'X']));
    expect(buttons.map((b) => b.trim())).toEqual(expect.arrayContaining(['Cancel', 'Update']));
    expect(result).toMatch(new RegExp(`${twin.prefix}-?\\d+-?Y`));
    expect(proposalText).toMatch(new RegExp(`${twin.prefix}-\\d+-Y`));
  });

  test('E2E-AST-046 Add a category with its series @e2e @assets', async ({ page }) => {
    expected('Placeholders "Enter Category" / "Enter Code" ×3; Result previews the series, read-only; toast "Asset Added Successfully"; row listed with all counts 0; offered in Add Asset Category.');
    await open(page, CategoryPage);
    const categoryDialog = new CategoryDialog(page);
    const view = new ViewAssetsPage(page);
    const form = new AssetForm(page);
    const exists = (await rowsAsObjects(page)).some((r) => col(r, /^Category$/i) === LAPTOPS.name);
    const cat = exists ? { name: `QA Auto Laptops ${stamp()}`, prefix: twinCode(), format: '001', suffix: 'L' } : LAPTOPS;
    // 1–2. Category button; heading, X, Cancel, Add, placeholders
    const d = await fillCategory(page, {});
    const heading = await categoryDialog.heading.count();
    const placeholders = await categoryDialog.inputs.evaluateAll((els) => els.map((e) => e.placeholder).filter(Boolean));
    const buttons = (await categoryDialog.buttons.allInnerTexts()).map((b) => b.trim());
    // 3. Fill; 4. Result
    await categoryDialog.fill(cat);
    const resultText = (await d.innerText()).replace(/\s+/g, ' ');
    const resultEditable = await categoryDialog.resultInputs.evaluateAll((els) => els.filter((e) => !e.readOnly && !e.disabled).length);
    // 5. Add
    const toast = await clickAndRead(d, /^Add$/i);
    test.info().annotations.push({ type: 'Created data', description: `Category ${cat.name} (${cat.prefix}/${cat.format}/${cat.suffix}), QA Auto org` });
    await pause(page, 2500);
    const row = (await rowsAsObjects(page)).find((r) => col(r, /^Category$/i) === cat.name);
    // 6. Add Asset › Category list
    await view.open(2500);
    await view.addAssetButton.click();
    await form.comboUnder('Category').click();
    const offered = await form.options.filter({ hasText: cat.name }).count();
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    actual(`Heading ${heading > 0}; placeholders ${placeholders.join(', ')}; buttons ${buttons.join(', ')}; result "${resultText.slice(0, 160)}", editable result boxes ${resultEditable}; toast "${toast}"; row ${JSON.stringify(row)}; offered in Add Asset ${offered > 0}.`);
    expect(heading).toBeGreaterThan(0);
    expect(placeholders).toEqual(['Enter Category', 'Enter Code', 'Enter Code', 'Enter Code']);
    expect(buttons).toEqual(expect.arrayContaining(['Cancel', 'Add']));
    expect(resultText).toMatch(new RegExp(`${cat.prefix}.{0,2}${cat.format}.{0,2}${cat.suffix}`));
    expect(resultEditable).toBe(0);
    expect(toast).toMatch(/Asset Added Successfully/i);
    for (const c of CAT_COLUMNS.slice(1)) expect(n(col(row, new RegExp(`^${c}$`, 'i'))), c).toBe(0);
    expect(offered).toBeGreaterThan(0);
  });

  test('E2E-AST-047 All four category fields mandatory @e2e @assets @negative @prod-safe', async ({ page }) => {
    expected('No message text; each blank field red outline + "!"; form stays open; nothing saved.');
    await open(page, CategoryPage);
    const before = (await rowsAsObjects(page)).length;
    const name = `QA Auto Never Saved ${stamp()}`;
    const results = [];
    // 1. Blank; 2. each of the four left out in turn
    for (const leaveOut of ['all', 'prefix', 'format', 'suffix', 'name']) {
      const v = { name, prefix: 'QN', format: '001', suffix: 'N' };
      if (leaveOut === 'all') Object.keys(v).forEach((k) => { v[k] = null; }); else v[leaveOut] = null;
      const d = await fillCategory(page, v);
      const toast = await clickAndRead(d, /^Add$/i, 5000);
      results.push({ leaveOut, red: await redFields(d), open: await d.isVisible(), toast });
      await page.keyboard.press('Escape'); await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 3000);
    }
    const after = (await rowsAsObjects(page)).length;
    actual(results.map((r) => `${r.leaveOut}: red ${r.red}, open ${r.open}, toast "${r.toast}"`).join('; ') + `; rows ${before}→${after}.`);
    expect(results[0].red).toBeGreaterThanOrEqual(4);
    for (const r of results) { expect(r.red).toBeGreaterThanOrEqual(1); expect(r.open).toBe(true); expect(r.toast).toBe(''); }
    expect(after).toBe(before);
  });

  test('E2E-AST-048 Category 50-character limits and Cancel / X @e2e @assets @prod-safe', async ({ page }) => {
    expected('Each field stops at 50; Cancel and X close without saving.');
    await open(page, CategoryPage);
    const categoryDialog = new CategoryDialog(page);
    const before = (await rowsAsObjects(page)).length;
    const long = 'QA Auto '.padEnd(51, 'Q');
    // 1. 51 characters in each field
    const d = await fillCategory(page, { name: long, prefix: long, format: long, suffix: long });
    const lengths = await categoryDialog.placeholderInputs.evaluateAll((els) => els.map((e) => e.value.length));
    // 2. Cancel
    await categoryDialog.cancelButton.click(); await page.waitForTimeout(800);
    const closedCancel = !(await d.isVisible().catch(() => false));
    // 3. Reopen, fill, X
    const d2 = await fillCategory(page, { name: `QA Auto Never Saved ${stamp()}`, prefix: 'QN', format: '001', suffix: 'N' });
    await categoryDialog.closeButton.click(); await page.waitForTimeout(800);
    const closedX = !(await d2.isVisible().catch(() => false));
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 3000);
    const after = (await rowsAsObjects(page)).length;
    actual(`Lengths kept ${lengths.join(', ')}; Cancel closed ${closedCancel}; X closed ${closedX}; rows ${before}→${after}.`);
    for (const l of lengths) expect(l).toBeLessThanOrEqual(50);
    expect(closedCancel).toBe(true);
    expect(closedX).toBe(true);
    expect(after).toBe(before);
  });

  test('E2E-AST-049 Vendors page layout, help, empty state @e2e @assets @prod-safe', async ({ page }) => {
    expected('ⓘ "Manage vendors and suppliers for asset procurement"; Vendor button; columns Vendor · Point of Contact · Contact Number · E-mail ID · Vendor Address; none: "No data found!".');
    // 1. Asset Management › Vendors; route; 2. ⓘ
    const vendors = await open(page, VendorsPage);
    await expect(page).toHaveURL(/\/app\/assetmanagement\/vendors/);
    const help = await vendors.helpText();
    const headers = await tableHeaders(page);
    const rows = await rowsAsObjects(page);
    actual(`Help "${help}"; Vendor button ${await vendors.addButton.count()}; columns ${headers.join(' · ')}; ${rows.length} row(s).`);
    expect(help).toMatch(/Manage vendors and suppliers for asset procurement/i);
    await expect(vendors.addButton).toBeVisible();
    expect(headers.slice(0, 5)).toEqual(['Vendor', 'Point of Contact', 'Contact Number', 'E-mail ID', 'Vendor Address']);
    if (!rows.length) expect(await mainText(page)).toContain('No data found!');
  });

  test('E2E-AST-050 Edit Vendor @e2e @assets', async ({ page }) => {
    expected('All fields editable with Cancel / Update; values saved and listed; message recorded (OI-509); vendor name on existing assets unchanged or updated consistently (recorded).');
    const vendors = await open(page, VendorsPage);
    const vendorDialog = new VendorDialog(page);
    const view = new ViewAssetsPage(page);
    const form = new AssetForm(page);
    test.skip(!(await vendors.row(VENDOR1).count()), 'Test data: QA Auto Vendor 1 not found (E2E-AST-052 adds it).');
    // 1–2. Row edit icon; editable fields
    await vendors.editIcon(vendors.row(VENDOR1)).click();
    const d = dialog(page); await expect(d).toBeVisible();
    const locked = await vendorDialog.inputsAndTextareas.evaluateAll((els) => els.filter((e) => e.disabled || e.readOnly).length);
    const buttons = (await vendorDialog.buttons.allInnerTexts()).map((b) => b.trim());
    // 3. Contact Name → QA Auto Contact 2, Update
    await vendorDialog.contact.fill('QA Auto Contact 2');
    const toast = await clickAndRead(d, /^Update$/i);
    await pause(page, 2000);
    const row = (await rowsAsObjects(page)).find((r) => col(r, /^Vendor$/i) === VENDOR1);
    // 4. Add Asset Vendor list and an existing asset of this vendor
    await view.open(2500);
    await view.addAssetButton.click();
    await form.comboUnder('Vendor').click();
    const offered = await form.options.filter({ hasText: VENDOR1 }).count();
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    actual(`Locked fields ${locked}; buttons ${buttons.join(', ')}; toast "${toast}" (OI-509); row ${JSON.stringify(row)}; still offered in Add Asset ${offered > 0}. (Existing asset vendor name: record by hand in Edit Asset.)`);
    test.info().annotations.push({ type: 'Changed data', description: `${VENDOR1}: Contact Name → QA Auto Contact 2` });
    expect(locked).toBe(0);
    expect(buttons).toEqual(expect.arrayContaining(['Cancel', 'Update']));
    expect(col(row, /Point of Contact/i)).toBe('QA Auto Contact 2');
    expect(offered).toBeGreaterThan(0);
  });

  test('E2E-AST-051 Vendor bin icon — unused vendor and vendor in use @e2e @assets @negative', async ({ page }) => {
    needsYes('E2E-AST-051', 'delete of QA Auto Vendor 2 (unused) and a delete attempt on QA Auto Vendor 1 (in use)');
    expected('Unused vendor removed from the list and Add Asset; vendor in use refused or warned (behaviour recorded, OI-509).');
    const vendors = await open(page, VendorsPage);
    test.skip(!(await vendors.row(VENDOR2).count()) || !(await vendors.row(VENDOR1).count()), 'Test data: QA Auto Vendor 2 (unused) and QA Auto Vendor 1 (used) needed (E2E-AST-052 / 053).');
    // 1. Bin on Vendor 2; read; confirm
    await vendors.binIcon(vendors.row(VENDOR2)).click(); await pause(page, 1000);
    const confirm2 = vendors.confirmDialog;
    const text2 = (await confirm2.innerText().catch(() => '')).replace(/\s+/g, ' ');
    const toast2 = await clickAndRead(confirm2, /^(Delete|Yes|Confirm|Remove)$/i);
    await pause(page, 2000);
    const gone = !(await vendors.row(VENDOR2).count());
    // 2. Bin on Vendor 1; read dialog (confirm only to observe the refusal)
    await vendors.binIcon(vendors.row(VENDOR1)).click(); await pause(page, 1000);
    const confirm1 = vendors.confirmDialog;
    const text1 = (await confirm1.innerText().catch(() => '')).replace(/\s+/g, ' ');
    await page.keyboard.press('Escape');
    const stillThere = (await vendors.row(VENDOR1).count()) > 0;
    actual(`Vendor 2: dialog "${text2}", toast "${toast2}", removed ${gone}. Vendor 1 (in use): dialog "${text1}" (not confirmed), still listed ${stillThere}.`);
    test.info().annotations.push({ type: 'Changed data', description: `${VENDOR2} deleted (QA Auto org)` });
    expect(gone).toBe(true);
    expect(stillThere).toBe(true);
  });

  test('E2E-AST-052 Add a vendor, every field @e2e @assets', async ({ page }) => {
    expected('Placeholders "Enter Vendor Name", "Enter Contact Name", "Enter Email", "Enter Website", "Enter Address"; default +376, list starts "Afghanistan +93"; toast "Vendor Added Successfully"; row: vendor, contact, "+376312345", e-mail, address (no Website); offered in Add Asset Vendor.');
    const vendors = await open(page, VendorsPage);
    const vendorDialog = new VendorDialog(page);
    const view = new ViewAssetsPage(page);
    const form = new AssetForm(page);
    const name = (await vendors.row(VENDOR1).count()) ? `QA Auto Vendor ${stamp()}` : VENDOR1;
    // 1. Vendor button; heading, X, Cancel, Add
    await vendors.addButton.click();
    const d = dialog(page); await expect(d).toBeVisible();
    const heading = await vendorDialog.heading.count();
    const placeholders = await vendorDialog.inputsAndTextareas.evaluateAll((els) => els.map((e) => e.placeholder).filter(Boolean));
    // 4. Contact Number: default country, list
    const country = vendorDialog.country;
    const defaultCountry = (await country.innerText().catch(() => '')) || (await country.inputValue().catch(() => ''));
    const phoneValue = await vendorDialog.phone.inputValue().catch(() => '');
    await country.click().catch(() => {}); await page.waitForTimeout(800);
    const firstCountry = (await vendorDialog.firstCountry.innerText().catch(() => '')).replace(/\s+/g, ' ');
    await page.keyboard.press('Escape');
    // 2–7. Fill
    await vendorDialog.fill({ name, contact: 'QA Auto Contact', phone: `${phoneValue.startsWith('+') ? phoneValue : ''}312345`, email: 'qa.auto.vendor@example.com', website: 'www.qa-auto-vendor.example', address: 'QA Auto Street' });
    // 8. Add
    const toast = await clickAndRead(d, /^Add$/i);
    test.info().annotations.push({ type: 'Created data', description: `Vendor ${name} (QA Auto org)` });
    await pause(page, 2500);
    const row = (await rowsAsObjects(page)).find((r) => col(r, /^Vendor$/i) === name) || {};
    await view.open(2500);
    await view.addAssetButton.click();
    await form.comboUnder('Vendor').click();
    const offered = await form.options.filter({ hasText: name }).count();
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    actual(`Heading ${heading > 0}; placeholders ${placeholders.join(', ')}; country default "${defaultCountry}" / phone "${phoneValue}"; first in list "${firstCountry}"; toast "${toast}"; row ${JSON.stringify(row)}; offered ${offered > 0}.`);
    expect(heading).toBeGreaterThan(0);
    for (const p of ['Enter Vendor Name', 'Enter Contact Name', 'Enter Email', 'Enter Website', 'Enter Address']) expect(placeholders).toContain(p);
    expect(`${defaultCountry} ${phoneValue}`).toMatch(/\+?376|Andorra|AD/);
    expect(firstCountry).toMatch(/Afghanistan|\+93/);
    expect(toast).toMatch(/Vendor Added Successfully/i);
    expect(col(row, /Point of Contact/i)).toBe('QA Auto Contact');
    expect(col(row, /Contact Number/i).replace(/\s/g, '')).toBe('+376312345');
    expect(col(row, /E-?mail/i)).toBe('qa.auto.vendor@example.com');
    expect(col(row, /Address/i)).toBe('QA Auto Street');
    expect(Object.values(row).join(' ')).not.toContain('www.qa-auto-vendor.example');
    expect(offered).toBeGreaterThan(0);
  });

  test('E2E-AST-053 Vendor required fields and Address optional @e2e @assets @negative', async ({ page }) => {
    expected('Blank: Vendor, Contact Name, Contact Number, Email, Website red + "!", Address not marked, no message, form open; without Address the vendor saves.');
    const vendors = await open(page, VendorsPage);
    const vendorDialog = new VendorDialog(page);
    // 1. Add blank
    const d = await fillVendor(page, { name: null, contact: null, phone: null, email: null, website: null, address: null });
    const blankToast = await clickAndRead(d, /^Add$/i, 5000);
    const red = await redFields(d);
    const addressRed = /239, 68, 68|220, 38, 38|255, 0, 0/.test(await vendorDialog.address.evaluate((e) => getComputedStyle(e).borderColor).catch(() => ''));
    const open1 = await d.isVisible();
    await page.keyboard.press('Escape'); await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 3000);
    // 2. All except Address (as QA Auto Vendor 2)
    const name = (await vendors.row(VENDOR2).count()) ? `QA Auto Vendor ${stamp()}` : VENDOR2;
    const d2 = await fillVendor(page, { name, address: null });
    const toast = await clickAndRead(d2, /^Add$/i);
    test.info().annotations.push({ type: 'Created data', description: `Vendor ${name} without address (QA Auto org)` });
    await pause(page, 2500);
    const listed = (await vendors.row(name).count()) > 0;
    actual(`Blank: red ${red}, Address red ${addressRed}, toast "${blankToast}", open ${open1}; without Address: toast "${toast}", listed ${listed}.`);
    expect(red).toBeGreaterThanOrEqual(5);
    expect(addressRed).toBe(false);
    expect(blankToast).toBe('');
    expect(open1).toBe(true);
    expect(toast).toMatch(/Vendor Added Successfully/i);
    expect(listed).toBe(true);
  });

  test('E2E-AST-054 Vendor limits and format checks @e2e @assets @prod-safe', async ({ page }) => {
    expected('Inputs stop at 50; invalid e-mail and non-numeric phone rejected (message recorded); Cancel / X close without saving.');
    await open(page, VendorsPage);
    const vendorDialog = new VendorDialog(page);
    const before = (await rowsAsObjects(page)).length;
    const long = 'QA Auto '.padEnd(51, 'V');
    // 1. 51 characters; 2. bad e-mail; 3. letters in phone
    const d = await fillVendor(page, { name: long, contact: long, phone: 'abcdef', email: 'qa-auto-not-an-email', website: long, address: null });
    const lengths = await Promise.all([vendorDialog.name, vendorDialog.contact, vendorDialog.website].map(async (f) => (await f.inputValue()).length));
    const phone = await vendorDialog.phone.inputValue();
    const toast = await clickAndRead(d, /^Add$/i, 6000);
    const messages = (await d.innerText()).replace(/\s+/g, ' ');
    const emailRed = /239, 68, 68|220, 38, 38|255, 0, 0/.test(await vendorDialog.email.evaluate((e) => getComputedStyle(e).borderColor).catch(() => ''));
    // Long e-mail separately
    await vendorDialog.email.fill(`${'q'.repeat(45)}@example.com`);
    const emailLen = (await vendorDialog.email.inputValue()).length;
    // 4. Cancel, then X
    await vendorDialog.cancelButton.click(); await page.waitForTimeout(800);
    const d2 = await fillVendor(page, { name: `QA Auto Never Saved ${stamp()}` });
    await vendorDialog.closeButton.click(); await page.waitForTimeout(800);
    const closedX = !(await d2.isVisible().catch(() => false));
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 3000);
    const after = (await rowsAsObjects(page)).length;
    actual(`Lengths ${lengths.join(', ')}, e-mail ${emailLen}; phone after letters "${phone}"; Add toast "${toast}", e-mail red ${emailRed}; form text "${messages.slice(0, 200)}"; X closed ${closedX}; rows ${before}→${after}.`);
    for (const l of [...lengths, emailLen]) expect(l).toBeLessThanOrEqual(50);
    expect(phone).not.toMatch(/[a-z]/i);
    expect(toast).not.toMatch(/Success/i);
    expect(emailRed).toBe(true);
    expect(closedX).toBe(true);
    expect(after).toBe(before);
  });
});
