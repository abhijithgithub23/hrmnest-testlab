// ------------------------------------------------------------------
// E2E — 09. Asset Management › Edit Asset, Asset History, Asset QR (E2E-AST-025…042), approved 29-Nov-2026.
// Source: E2E_Test_Cases_v0.1.md "# Part: Asset Management and Reports"; manual C09 (AST-P-01-M3, -M4).
// Added, not yet run. All writes only in the QA Auto organisation ('qaAdmin'). Each write case adds
// its own fresh QA asset (serial "QA-AUTO-SN-<stamp>") — assets cannot be deleted. Defect / Stolen /
// Decomission have no documented way back: only on throw-away QA assets and only with the tester's yes.
// .env: E2E_QA_AUTO_BRANCH (else your Test Data "QA branch", else created); E2E_QA_AUTO_EMPLOYEE_USER / _PASSWORD / _NAME
// (QA Auto Employee 1, test creds); E2E_ASSET_HOLDER_EMPLOYEE (QA employee holding a QA asset, E2E-AST-039).
// ------------------------------------------------------------------
const fs = require('fs');
const { test, expect, expected, actual, failureType, signIn, tableHeaders, redFields, needsYes, dialog, fill, choose, clickAndRead, stamp } = require('../../utils/sanity');
const { pickDate, addDays } = require('../../utils/datePicker');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { ViewAssetsPage, AssetForm, AssetQrPopup, CategoryPage, CategoryDialog, VendorsPage, VendorDialog, AssetReportPage } = require('../../pages/AssetPages');
const { qaMaster, ensureQaMasters, ensureQaMastersOn } = require('../../utils/orgOptions');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const QA_BRANCH = qaMaster('branch', 'E2E_QA_AUTO_BRANCH');   // the tester's own QA branch (test data "QA branch")
const LAPTOPS = { name: 'QA Auto Laptops', prefix: 'QA', format: '001', suffix: 'L' };
const VENDOR1 = 'QA Auto Vendor 1';
const BRAND = 'QA Auto Brand';
const EMP1 = process.env.E2E_QA_AUTO_EMPLOYEE_NAME || 'QA Auto Employee 1';

// ---------------- helpers for this file ----------------

const mainText = async (page) => (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).replace(/\s+/g, ' ');
async function rowsAsObjects(scope) {
  const page = scope.page ? scope.page() : scope;
  const headers = await scope.locator('thead th, [role=columnheader]').evaluateAll((h) => h.map((x) => x.innerText.trim()).filter(Boolean));
  const cells = await scope.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())));
  void page;
  return cells.filter((c) => c.length > 1).map((c) => Object.fromEntries(headers.map((h, i) => [h, c[i] ?? ''])));
}
const col = (row, re) => { const k = Object.keys(row || {}).find((h) => re.test(h)); return k ? row[k] : undefined; };
const serial = () => `QA-AUTO-SN-${stamp()}`;

async function signInWith(page, key) {
  const user = process.env[`E2E_${key}_USER`]; const password = process.env[`E2E_${key}_PASSWORD`];
  test.skip(!user || !password, `Test data: E2E_${key}_USER / E2E_${key}_PASSWORD not set in .env.`);
  if (page.url().startsWith('http')) { await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {}); await page.context().clearCookies(); }
  const login = new LoginPage(page); await login.open(); await login.login(user, password);
  await new DashboardPage(page).waitUntilLoaded();
}

async function viewAssets(page) { await new ViewAssetsPage(page).open(); }
async function categoryRow(page, name) {
  await new CategoryPage(page).open();
  return (await rowsAsObjects(page)).find((r) => col(r, /^Category$/i) === name);
}

/** QA masters (QA writes, QA Auto org): QA Auto Laptops and QA Auto Vendor 1 when missing. */
async function ensureMasters(page) {
  if (!(await categoryRow(page, LAPTOPS.name))) {
    await new CategoryPage(page).addButton.click();
    const d = dialog(page);
    await new CategoryDialog(page).fill(LAPTOPS);
    await clickAndRead(d, /^Add$/i);
  }
  const vendors = new VendorsPage(page);
  await vendors.open(2500);
  if (!(await vendors.matching(VENDOR1).count())) {
    await vendors.addButton.click();
    const d = dialog(page);
    await new VendorDialog(page).fill({ name: VENDOR1, contact: 'QA Auto Contact', phone: '312345', email: 'qa.auto.vendor@example.com', website: 'www.qa-auto-vendor.example' });
    await clickAndRead(d, /^Add$/i);
  }
}

/** Adds a complete in-stock QA asset; returns { id, sn }. */
async function addAsset(page, { sn = serial() } = {}) {
  const form = new AssetForm(page);
  await viewAssets(page);
  await new ViewAssetsPage(page).addAssetButton.click();
  const d = dialog(page);
  await choose(d, 'Category', LAPTOPS.name);
  const pop = form.autoId.label.first();
  let id = '';
  if (await pop.isVisible({ timeout: 10_000 }).catch(() => false)) {
    id = ((await form.autoId.box.innerText().catch(() => '')).match(/[A-Z0-9]+-\d+-[A-Z0-9]+/i) || [''])[0];
    if (id) await form.autoId.idOption(id).click().catch(() => {});
  }
  await form.fillAfterCategory({ sn, vendor: VENDOR1, branch: QA_BRANCH, brand: BRAND, model: 'QA Auto M1', description: 'QA Auto laptop' });
  const toast = await clickAndRead(d, /^Add$/i);
  test.info().annotations.push({ type: 'Created data', description: `Asset ${id} serial ${sn} (QA Auto org)` });
  await pause(page, 2500);
  return { id: id.replace(/-/g, ''), sn, toast };
}

/** Opens Edit Asset (second row icon) for an asset (by serial or ID); returns the dialog. */
const openEdit = (page, key) => new ViewAssetsPage(page).openEdit(key);
/** Opens the QR popup (first row icon). */
const openQr = (page, key) => new ViewAssetsPage(page).openQr(key);
/** Edit › Assign to an employee on a date; returns the toast. */
async function assign(page, key, emp = EMP1, date = new Date()) {
  await openEdit(page, key);
  return new AssetForm(page).assignTo(emp, date);
}
/** Edit › Return with a date; returns the toast. */
async function giveBack(page, key, date = new Date()) {
  await openEdit(page, key);
  return new AssetForm(page).returnOn(date);
}
/** Edit › Repair with Vendor; returns the toast. */
async function repair(page, key) {
  await openEdit(page, key);
  return new AssetForm(page).sendToRepair(VENDOR1);
}
/** Asset History rows of an asset. */
async function history(page, key) {
  const form = new AssetForm(page);
  const d = await openEdit(page, key);
  await form.openHistory();
  const headers = await form.historyHeaders.allInnerTexts();
  const rows = await rowsAsObjects(d);
  await page.keyboard.press('Escape');
  return { headers: headers.map((h) => h.trim()), rows };
}
/** Cases that end with the employee's own view need QA Auto Employee 1's test login up front. */
const needEmployeeLogin = () => test.skip(!process.env.E2E_QA_AUTO_EMPLOYEE_USER || !process.env.E2E_QA_AUTO_EMPLOYEE_PASSWORD,
  'Test data: E2E_QA_AUTO_EMPLOYEE_USER / _PASSWORD (QA Auto Employee 1) not set in .env.');
/** Category counts of QA Auto Laptops. */
const counts = async (page) => categoryRow(page, LAPTOPS.name);
const n = (v) => Number(String(v ?? '').replace(/[^\d.-]/g, '')) || 0;

test.describe('E2E › Asset Management › Edit Asset, History, QR', () => {
  // the tester's own QA items for this file — created (QA-named) only when this organisation does not have them
  test.beforeAll(async ({ browser }) => { await ensureQaMasters(browser, { branch: QA_BRANCH }, 'qaAdmin'); });
  test.slow();

  test('E2E-AST-025 Edit Asset tabs and read-only fields @e2e @assets', async ({ page }) => {
    expected('Tabs EDIT ASSET / ASSET HISTORY; the eight identity fields read-only; Warranty dates, Asset Description, Remarks, Attachment save and show on reopen; Asset Report reflects them.');
    const form = new AssetForm(page);
    await signIn(page, 'qaAdmin');
    await ensureMasters(page);
    const a = await addAsset(page);
    // 1–2. Edit icon; tabs
    const d = await openEdit(page, a.sn);
    const tabs = (await d.innerText()).toUpperCase();
    // 3. Identity fields: none editable
    const identity = ['Category', 'Serial No./MAC ID', 'Vendor', 'Branch', 'Brand', 'Model', 'Acquired Date'];
    const editable = [];
    for (const l of identity) {
      const c = form.identityControl(l);
      if (await c.isEditable().catch(() => false) || await c.isEnabled().catch(() => false) && !(await c.getAttribute('disabled').catch(() => null)) && !(await c.getAttribute('readonly').catch(() => null)) && !(await c.getAttribute('aria-disabled').catch(() => null))) editable.push(l);
    }
    const idParts = await form.idPartInputs.evaluateAll((els) => els.filter((e) => !e.disabled && !e.readOnly).length);
    // 4. Change editable fields; Update
    const desc = `QA Auto laptop edited ${stamp()}`;
    await pickDate(page, form.dateUnder('Warranty Ends'), addDays(new Date(), 400));
    await fill(d, /Asset Description/i, desc);
    await fill(d, /^Remarks/i, 'QA Auto remark edited').catch(() => {});
    const toast = await clickAndRead(d, /^Update$/i);
    await openEdit(page, a.sn);
    const reopened = await form.inputsAndTextareas.evaluateAll((els) => els.map((e) => e.value).join(' | '));
    await page.keyboard.press('Escape');
    await new AssetReportPage(page).open();
    const report = await mainText(page);
    actual(`Tabs: EDIT ASSET ${tabs.includes('EDIT ASSET')}, ASSET HISTORY ${tabs.includes('ASSET HISTORY')}; editable identity fields: ${editable.join(', ') || 'none'}; editable ID parts ${idParts}; update toast "${toast}"; description kept ${reopened.includes(desc)}; asset in Asset Report ${report.includes(a.id || a.sn)}.`);
    expect(tabs).toContain('EDIT ASSET');
    expect(tabs).toContain('ASSET HISTORY');
    expect(editable).toEqual([]);
    expect(idParts).toBe(0);
    expect(reopened).toContain(desc);
    expect(report).toContain(a.id || a.sn);
  });

  test('E2E-AST-026 Status options when In-Stock @e2e @assets @prod-safe', async ({ page }) => {
    expected('Exactly In-Stock · Assign · Defect · Stolen · Repair · Decomission; default In-Stock.');
    await signIn(page, 'qaAdmin');
    await viewAssets(page);
    const row = (await rowsAsObjects(page)).find((r) => /In[ -]?Stock/i.test(col(r, /^Status$/i) || ''));
    test.skip(!row, 'Test data: no in-stock asset in the QA Auto organisation (E2E-AST-012).');
    const form = new AssetForm(page);
    await openEdit(page, col(row, /Serial/i));
    const value = await form.statusValue();
    const options = await form.statusOptions();
    await page.keyboard.press('Escape');
    actual(`Default "${value}"; options: ${options.join(' · ')}.`);
    expect(value).toMatch(/In-Stock/i);
    expect(options).toEqual(['In-Stock', 'Assign', 'Defect', 'Stolen', 'Repair', 'Decomission']);
  });

  test('E2E-AST-027 Assign an asset to an employee (full flow) @e2e @assets', async ({ page }) => {
    needEmployeeLogin();
    expected('Employee Assigned To*, Employee Id*, Assigned Date* appear; Employee Id auto-fills; after Update: "In-Use", list shows the employee and "In Use"; Category Assigned +1 / Instock −1; employee sees the asset; history row added; toast recorded (OI-504).');
    const form = new AssetForm(page);
    await signIn(page, 'qaAdmin');
    await ensureMasters(page);
    const a = await addAsset(page);
    const before = await counts(page);
    // 1–2. Edit › Status › Assign; new fields
    const d = await openEdit(page, a.sn);
    await choose(d, 'Status', 'Assign');
    const text = await d.innerText();
    const fields = ['Employee Assigned To', 'Employee Id', 'Assigned Date'].filter((f) => text.includes(f));
    // 3–4. Employee; Employee Id auto-fills
    await choose(d, 'Employee Assigned To', EMP1);
    await pause(page, 1000);
    const empId = (await form.employeeIdInput.inputValue().catch(() => '')).trim();
    // 5–6. Assigned Date = today; Update
    await pickDate(page, form.dateUnder('Assigned Date'), new Date());
    const toast = await clickAndRead(d, /^Update$/i);
    // 7. List, form, Category, history, employee view, Asset Report
    await viewAssets(page);
    const row = (await rowsAsObjects(page)).find((r) => col(r, /Serial/i) === a.sn) || {};
    await openEdit(page, a.sn); const formStatus = await form.statusValue(); await page.keyboard.press('Escape');
    const after = await counts(page);
    const h = await history(page, a.sn);
    await new AssetReportPage(page).open();
    const reportRow = (await rowsAsObjects(page)).find((r) => Object.values(r).join(' ').includes(a.id || a.sn)) || {};
    await signInWith(page, 'QA_AUTO_EMPLOYEE');
    await viewAssets(page);
    const employeeSees = (await mainText(page)).includes(a.sn);
    actual(`Fields shown: ${fields.join(', ')}; Employee Id "${empId}"; toast "${toast}" (OI-504); form "${formStatus}"; row ${Object.values(row).join(' · ')}; Assigned ${col(before, /Assigned/i)}→${col(after, /Assigned/i)}, Instock ${col(before, /Instock/i)}→${col(after, /Instock/i)}; history rows ${h.rows.length}; report status "${col(reportRow, /^Status$/i)}"; employee sees it ${employeeSees}.`);
    expect(fields).toEqual(['Employee Assigned To', 'Employee Id', 'Assigned Date']);
    expect(empId).not.toBe('');
    expect(formStatus).toMatch(/In-Use/i);
    expect(col(row, /Assigned Employee/i)).toContain(EMP1);
    expect(col(row, /^Status$/i)).toMatch(/In Use/i);
    expect(n(col(after, /Assigned/i))).toBe(n(col(before, /Assigned/i)) + 1);
    expect(n(col(after, /Instock/i))).toBe(n(col(before, /Instock/i)) - 1);
    expect(h.rows.length).toBeGreaterThanOrEqual(2);
    expect(employeeSees).toBe(true);
  });

  test('E2E-AST-028 Assign with blank required fields @e2e @assets @negative @prod-safe', async ({ page }) => {
    expected('Employee Assigned To / Assigned Date flagged; status unchanged; message recorded (OI-504).');
    await signIn(page, 'qaAdmin');
    await viewAssets(page);
    const row = (await rowsAsObjects(page)).find((r) => /In[ -]?Stock/i.test(col(r, /^Status$/i) || ''));
    test.skip(!row, 'Test data: no in-stock asset in the QA Auto organisation (E2E-AST-012).');
    const key = col(row, /Serial/i);
    const d = await openEdit(page, key);
    await choose(d, 'Status', 'Assign');
    // 1. Nothing chosen
    const t1 = await clickAndRead(d, /^Update$/i, 6000); const r1 = await redFields(d);
    // 2. Employee only
    await choose(d, 'Employee Assigned To', EMP1).catch(() => choose(d, 'Employee Assigned To'));
    const t2 = await clickAndRead(d, /^Update$/i, 6000); const r2 = await redFields(d);
    await page.keyboard.press('Escape');
    // 3. Date only
    const d3 = await openEdit(page, key);
    await choose(d3, 'Status', 'Assign');
    await pickDate(page, new AssetForm(page).dateUnder('Assigned Date'), new Date());
    const t3 = await clickAndRead(d3, /^Update$/i, 6000); const r3 = await redFields(d3);
    await page.keyboard.press('Escape');
    await viewAssets(page);
    const after = (await rowsAsObjects(page)).find((r) => col(r, /Serial/i) === key);
    actual(`Blank: red ${r1} "${t1}"; employee only: red ${r2} "${t2}"; date only: red ${r3} "${t3}"; status after "${col(after, /^Status$/i)}".`);
    expect(r1).toBeGreaterThanOrEqual(2);
    expect(r2).toBeGreaterThanOrEqual(1);
    expect(r3).toBeGreaterThanOrEqual(1);
    for (const t of [t1, t2, t3]) expect(t).not.toMatch(/Success/i);
    expect(col(after, /^Status$/i)).toMatch(/In[ -]?Stock/i);
  });

  test('E2E-AST-029 Assign dropdown lists all active employees only; any date accepted @e2e @assets @prod-safe', async ({ page }) => {
    expected('Employee Assigned To = all active employees (no terminated / disabled); any past or future Assigned Date can be picked.');
    await signIn(page, 'qaAdmin');
    // Active employees from the Employee list
    const list = new EmployeeListPage(page); await list.open(); await pause(page, 3000);
    const activeText = await mainText(page);
    await viewAssets(page);
    const row = (await rowsAsObjects(page)).find((r) => /In[ -]?Stock/i.test(col(r, /^Status$/i) || ''));
    test.skip(!row, 'Test data: no in-stock asset in the QA Auto organisation (E2E-AST-012).');
    const form = new AssetForm(page);
    const d = await openEdit(page, col(row, /Serial/i));
    await choose(d, 'Status', 'Assign');
    // 1. Employee list
    await form.comboUnder('Employee Assigned To', 'i').click(); await pause(page, 1000);
    const options = (await form.options.allInnerTexts()).map((t) => t.trim()).filter(Boolean);
    await page.keyboard.press('Escape');
    const notActive = options.filter((o) => !activeText.includes(o.split(/\s+\(|\s+-\s+/)[0]));
    // 2. Past and future Assigned Date
    await pickDate(page, form.dateUnder('Assigned Date'), addDays(new Date(), -60)); const past = (await form.dateUnder('Assigned Date').innerText()).trim();
    await pickDate(page, form.dateUnder('Assigned Date'), addDays(new Date(), 60)); const future = (await form.dateUnder('Assigned Date').innerText()).trim();
    await page.keyboard.press('Escape');
    actual(`${options.length} employee option(s); not on the active list: ${notActive.join(', ') || 'none'}; past date "${past}", future date "${future}". (Nothing saved.)`);
    expect(options.length).toBeGreaterThan(0);
    expect(notActive).toEqual([]);
    expect(past).toMatch(/\d{2}\/\d{2}\/\d{4}/);
    expect(future).toMatch(/\d{2}\/\d{2}\/\d{4}/);
  });

  test('E2E-AST-030 Status options when In-Use @e2e @assets @prod-safe', async ({ page }) => {
    expected('Exactly In-Use · Return · Stolen; default In-Use.');
    await signIn(page, 'qaAdmin');
    await viewAssets(page);
    const row = (await rowsAsObjects(page)).find((r) => /In[ -]?Use/i.test(col(r, /^Status$/i) || ''));
    test.skip(!row, 'Test data: no In-Use QA asset (E2E-AST-027 assigns one).');
    const form = new AssetForm(page);
    await openEdit(page, col(row, /Serial/i));
    const value = await form.statusValue();
    const options = await form.statusOptions();
    await page.keyboard.press('Escape');
    actual(`Default "${value}"; options: ${options.join(' · ')}.`);
    expect(value).toMatch(/In-Use/i);
    expect(options).toEqual(['In-Use', 'Return', 'Stolen']);
  });

  test('E2E-AST-031 Return an assigned asset @e2e @assets', async ({ page }) => {
    needEmployeeLogin();
    expected('Unlabelled "Pick a Date" appears, no dates disabled; blank → red border and "This field is required"; with date → In Stock, list "-" / In Stock, Instock +1 / Assigned −1, gone from employee\'s view, history row closed.');
    await signIn(page, 'qaAdmin');
    await ensureMasters(page);
    const a = await addAsset(page);
    await assign(page, a.sn);
    const before = await counts(page);
    // 1–2. Status › Return; "Pick a Date"
    const form = new AssetForm(page);
    const d = await openEdit(page, a.sn);
    await choose(d, 'Status', 'Return');
    const picker = form.pickADateButtons.last();
    const pickerShown = await picker.isVisible().catch(() => false);
    await picker.click(); await page.waitForTimeout(800);
    const disabled = await form.calendar.locator('button[disabled]').count();
    await page.keyboard.press('Escape');
    // 3. Update without date
    const blankToast = await clickAndRead(d, /^Update$/i, 6000);
    const red = await redFields(d);
    const required = form.requiredMessage;
    const requiredShown = await required.count();
    const requiredColor = requiredShown ? await required.evaluate((e) => getComputedStyle(e).color) : '';
    // 4. Pick today; Update
    await pickDate(page, picker, new Date());
    const toast = await clickAndRead(d, /^Update$/i);
    await viewAssets(page);
    const row = (await rowsAsObjects(page)).find((r) => col(r, /Serial/i) === a.sn) || {};
    const after = await counts(page);
    const h = await history(page, a.sn);
    const assignRow = h.rows.find((r) => Object.values(r).join(' ').includes(EMP1)) || {};
    await signInWith(page, 'QA_AUTO_EMPLOYEE');
    await viewAssets(page);
    const employeeSees = (await mainText(page)).includes(a.sn);
    actual(`Picker shown ${pickerShown}, disabled days ${disabled}; blank: red ${red}, "This field is required" ${requiredShown > 0} (colour ${requiredColor}), toast "${blankToast}"; return toast "${toast}"; row ${Object.values(row).join(' · ')}; Instock ${col(before, /Instock/i)}→${col(after, /Instock/i)}, Assigned ${col(before, /Assigned/i)}→${col(after, /Assigned/i)}; assign history row ${JSON.stringify(assignRow)}; employee still sees it ${employeeSees}.`);
    if (/255, 255, 255/.test(requiredColor)) test.info().annotations.push({ type: 'Note', description: '"This field is required" in white text (AST-MSG-003, currently hard to see).' });
    expect(pickerShown).toBe(true);
    expect(disabled).toBe(0);
    expect(red).toBeGreaterThanOrEqual(1);
    expect(requiredShown).toBeGreaterThan(0);
    expect(col(row, /Assigned Employee/i)).toBe('-');
    expect(col(row, /^Status$/i)).toMatch(/In Stock/i);
    expect(n(col(after, /Instock/i))).toBe(n(col(before, /Instock/i)) + 1);
    expect(n(col(after, /Assigned/i))).toBe(n(col(before, /Assigned/i)) - 1);
    expect(col(assignRow, /^To$/i) || '-').not.toBe('-');
    expect(employeeSees).toBe(false);
  });

  test('E2E-AST-032 Send to repair (each "Repair with" option) @e2e @assets', async ({ page }) => {
    expected('Radio none selected by default; Repair Assigned To list follows the radio (employees / branches / vendors); after Update status Repair, list Repair, Category Repair +1; expected-return date kept (history: OI-505).');
    await signIn(page, 'qaAdmin');
    await ensureMasters(page);
    const a = await addAsset(page);
    const before = await counts(page);
    // 1–2. Status › Repair; radios
    const form = new AssetForm(page);
    const d = await openEdit(page, a.sn);
    await choose(d, 'Status', 'Repair');
    const radios = form.radios;
    const checked = await radios.evaluateAll((r) => r.filter((x) => x.getAttribute('aria-checked') === 'true' || x.checked).length);
    // 3. Each radio → list of Repair Assigned To
    const lists = {};
    for (const opt of ['Employee', 'Branch', 'Vendor']) {
      await form.repairWith(opt).click(); await page.waitForTimeout(800);
      await form.comboUnder('Repair Assigned To', 'i').click(); await page.waitForTimeout(800);
      lists[opt] = (await form.options.allInnerTexts()).map((t) => t.trim()).filter(Boolean);
      await page.keyboard.press('Escape');
    }
    await choose(d, 'Repair Assigned To', VENDOR1);
    // 4. Dates; 5. Update
    await pickDate(page, form.dateUnder('Repair Date'), new Date());
    await pickDate(page, form.dateUnder('Repair Expected Return Date'), addDays(new Date(), 7));
    const toast = await clickAndRead(d, /^Update$/i);
    await viewAssets(page);
    const row = (await rowsAsObjects(page)).find((r) => col(r, /Serial/i) === a.sn) || {};
    const after = await counts(page);
    const d2 = await openEdit(page, a.sn);
    const kept = (await d2.innerText() + await form.inputs.evaluateAll((e) => e.map((x) => x.value).join(' '))).replace(/\s+/g, ' ');
    await page.keyboard.press('Escape');
    const expectedReturn = addDays(new Date(), 7);
    const ddmmyyyy = `${String(expectedReturn.getDate()).padStart(2, '0')}/${String(expectedReturn.getMonth() + 1).padStart(2, '0')}/${expectedReturn.getFullYear()}`;
    actual(`Radios checked by default ${checked}; lists — Employee ${lists.Employee.length}, Branch ${lists.Branch.join(', ')}, Vendor ${lists.Vendor.join(', ')}; toast "${toast}"; row status "${col(row, /^Status$/i)}"; Repair ${col(before, /Repair/i)}→${col(after, /Repair/i)}; expected return ${ddmmyyyy} kept in Edit ${kept.includes(ddmmyyyy)}.`);
    expect(checked).toBe(0);
    expect(lists.Vendor).toContain(VENDOR1);
    expect(lists.Branch).toContain(QA_BRANCH);
    expect(lists.Employee).not.toEqual(lists.Vendor);
    expect(col(row, /^Status$/i)).toMatch(/Repair/i);
    expect(n(col(after, /Repair/i))).toBe(n(col(before, /Repair/i)) + 1);
    expect(kept).toContain(ddmmyyyy);
  });

  test('E2E-AST-033 Repair with blank fields @e2e @assets @negative @prod-safe', async ({ page }) => {
    expected('Repair Assigned To, Repair Date and Repair Expected Return Date all flagged (currently only the first two — AST-VR-004); nothing saved.');
    await signIn(page, 'qaAdmin');
    await viewAssets(page);
    const row = (await rowsAsObjects(page)).find((r) => /In[ -]?Stock/i.test(col(r, /^Status$/i) || ''));
    test.skip(!row, 'Test data: no in-stock asset in the QA Auto organisation (E2E-AST-012).');
    const key = col(row, /Serial/i);
    const d = await openEdit(page, key);
    await choose(d, 'Status', 'Repair');
    // 1. Update with all repair fields blank
    const toast = await clickAndRead(d, /^Update$/i, 6000);
    const flagged = [];
    for (const l of ['Repair Assigned To', 'Repair Date', 'Repair Expected Return Date']) {
      const c = new AssetForm(page).pickerUnder(l);
      if (/239, 68, 68|220, 38, 38|255, 0, 0/.test(await c.evaluate((e) => getComputedStyle(e).borderColor).catch(() => ''))) flagged.push(l);
    }
    await page.keyboard.press('Escape');
    await viewAssets(page);
    const after = (await rowsAsObjects(page)).find((r) => col(r, /Serial/i) === key);
    actual(`Flagged: ${flagged.join(', ') || 'none'}; toast "${toast}"; status after "${col(after, /^Status$/i)}".`);
    expect(toast).not.toMatch(/Success/i);
    expect(col(after, /^Status$/i)).toMatch(/In[ -]?Stock/i);
    if (flagged.length === 2 && !flagged.includes('Repair Expected Return Date')) failureType('Known defect', 'AST-VR-004 Repair Expected Return Date not flagged — still present');
    expect(flagged).toEqual(['Repair Assigned To', 'Repair Date', 'Repair Expected Return Date']);
  });

  test('E2E-AST-034 Options and read-only repair fields while in Repair; return from repair @e2e @assets', async ({ page }) => {
    expected('Options Repair · Return only; repair fields read-only; after Return status In Stock, Category Repair −1 / Instock +1.');
    await signIn(page, 'qaAdmin');
    await ensureMasters(page);
    const a = await addAsset(page);
    await repair(page, a.sn);
    const before = await counts(page);
    // 1. Status options
    const form = new AssetForm(page);
    await openEdit(page, a.sn);
    const options = await form.statusOptions();
    // 2. Repair fields read-only
    const editable = await form.radios.evaluateAll((r) => r.filter((x) => !x.disabled && x.getAttribute('aria-disabled') !== 'true' && !x.hasAttribute('data-disabled')).length);
    const comboEnabled = await form.comboUnder('Repair Assigned To', 'i').isEnabled().catch(() => false);
    await page.keyboard.press('Escape');
    // 3. Return + date, Update
    const toast = await giveBack(page, a.sn);
    await viewAssets(page);
    const row = (await rowsAsObjects(page)).find((r) => col(r, /Serial/i) === a.sn) || {};
    const after = await counts(page);
    actual(`Options ${options.join(' · ')}; editable radios ${editable}, Repair Assigned To enabled ${comboEnabled}; return toast "${toast}"; status "${col(row, /^Status$/i)}"; Repair ${col(before, /Repair/i)}→${col(after, /Repair/i)}, Instock ${col(before, /Instock/i)}→${col(after, /Instock/i)}.`);
    expect(options).toEqual(['Repair', 'Return']);
    expect(editable).toBe(0);
    expect(comboEnabled).toBe(false);
    expect(col(row, /^Status$/i)).toMatch(/In Stock/i);
    expect(n(col(after, /Repair/i))).toBe(n(col(before, /Repair/i)) - 1);
    expect(n(col(after, /Instock/i))).toBe(n(col(before, /Instock/i)) + 1);
  });

  test('E2E-AST-035 Mark Defect / Decomission (in-stock throw-away assets) @e2e @assets', async ({ page }) => {
    needsYes('E2E-AST-035', 'irreversible asset status (no way back documented) on two throw-away QA assets');
    expected('Statuses Defect and Decomission saved; list Status matches; Category Defect / Decomissioned +1 each, Instock −2 (net of the two new assets); remaining options and message recorded (OI-504).');
    await signIn(page, 'qaAdmin');
    await ensureMasters(page);
    const a1 = await addAsset(page); const a2 = await addAsset(page);
    const before = await counts(page);
    const results = [];
    // 1–2. Defect, Decomission
    for (const [a, status] of [[a1, 'Defect'], [a2, 'Decomission']]) {
      const d = await openEdit(page, a.sn);
      await choose(d, 'Status', status);
      const toast = await clickAndRead(d, /^Update$/i);
      // 3. Reopen, open Status
      const form = new AssetForm(page);
      await openEdit(page, a.sn);
      results.push({ status, toast, value: await form.statusValue(), options: await form.statusOptions() });
      await page.keyboard.press('Escape');
    }
    test.info().annotations.push({ type: 'Created data', description: `Throw-away assets ${a1.sn} (Defect), ${a2.sn} (Decomission) — no way back` });
    // 4. List, Category, Asset Report
    await viewAssets(page);
    const rows = await rowsAsObjects(page);
    const after = await counts(page);
    await new AssetReportPage(page).open();
    const report = await rowsAsObjects(page);
    const rep = (a) => col(report.find((r) => Object.values(r).join(' ').includes(a.id || a.sn)), /^Status$/i);
    actual(`${results.map((r) => `${r.status}: toast "${r.toast}", shown "${r.value}", options ${r.options.join(' · ')}`).join('; ')}; list ${col(rows.find((r) => col(r, /Serial/i) === a1.sn), /^Status$/i)} / ${col(rows.find((r) => col(r, /Serial/i) === a2.sn), /^Status$/i)}; Defect ${col(before, /Defect/i)}→${col(after, /Defect/i)}, Decomissioned ${col(before, /Decomission/i)}→${col(after, /Decomission/i)}, Instock ${col(before, /Instock/i)}→${col(after, /Instock/i)}; report ${rep(a1)} / ${rep(a2)}.`);
    expect(col(rows.find((r) => col(r, /Serial/i) === a1.sn), /^Status$/i)).toMatch(/Defect/i);
    expect(col(rows.find((r) => col(r, /Serial/i) === a2.sn), /^Status$/i)).toMatch(/Decomission/i);
    expect(n(col(after, /Defect/i))).toBe(n(col(before, /Defect/i)) + 1);
    expect(n(col(after, /Decomission/i))).toBe(n(col(before, /Decomission/i)) + 1);
    expect(n(col(after, /Instock/i))).toBe(n(col(before, /Instock/i)) - 2);
    expect(rep(a1)).toMatch(/Defect/i);
    expect(rep(a2)).toMatch(/Decomission/i);
  });

  test('E2E-AST-036 Mark Stolen from In-Stock and from In-Use @e2e @assets', async ({ page }) => {
    needsYes('E2E-AST-036', 'irreversible asset status (no way back documented) on two throw-away QA assets, one assigned to QA Auto Employee 1');
    needEmployeeLogin();
    expected('Both Stolen; Category Stolen +2; the assigned one no longer counted in Assigned; record whether it leaves the employee\'s list and what history shows (OI-504).');
    await signIn(page, 'qaAdmin');
    await ensureMasters(page);
    const a1 = await addAsset(page); const a2 = await addAsset(page);
    await assign(page, a2.sn);
    const before = await counts(page);
    const toasts = [];
    // 1–2. Stolen from In-Stock, then from In-Use
    for (const a of [a1, a2]) {
      const d = await openEdit(page, a.sn);
      await choose(d, 'Status', 'Stolen');
      toasts.push(await clickAndRead(d, /^Update$/i));
    }
    test.info().annotations.push({ type: 'Created data', description: `Throw-away assets ${a1.sn}, ${a2.sn} marked Stolen — no way back` });
    // 3. Employee view, Category, history
    await viewAssets(page);
    const rows = await rowsAsObjects(page);
    const after = await counts(page);
    const h = await history(page, a2.sn);
    await signInWith(page, 'QA_AUTO_EMPLOYEE');
    await viewAssets(page);
    const employeeSees = (await mainText(page)).includes(a2.sn);
    actual(`Toasts ${toasts.join(' / ')}; statuses ${[a1, a2].map((a) => col(rows.find((r) => col(r, /Serial/i) === a.sn), /^Status$/i)).join(', ')}; Stolen ${col(before, /Stolen/i)}→${col(after, /Stolen/i)}, Assigned ${col(before, /Assigned/i)}→${col(after, /Assigned/i)}; employee still sees the stolen asset ${employeeSees}; history ${JSON.stringify(h.rows)}.`);
    for (const a of [a1, a2]) expect(col(rows.find((r) => col(r, /Serial/i) === a.sn), /^Status$/i)).toMatch(/Stolen/i);
    expect(n(col(after, /Stolen/i))).toBe(n(col(before, /Stolen/i)) + 2);
    expect(n(col(after, /Assigned/i))).toBe(n(col(before, /Assigned/i)) - 1);
  });

  test('E2E-AST-037 Asset History of a new asset @e2e @assets @prod-safe', async ({ page }) => {
    expected('Columns Assigned To · From · To · Assigned By · Status · Description; one row: Unassigned · Acquired Date · - · the admin who added it · In stock.');
    await signIn(page, 'qaAdmin');
    await viewAssets(page);
    // The newest asset (first row) when it is still in stock and never assigned
    const first = (await rowsAsObjects(page))[0];
    test.skip(!first || !/In[ -]?Stock/i.test(col(first, /^Status$/i) || ''), 'Test data: newest QA asset is not a fresh in-stock asset (E2E-AST-012 adds one).');
    const h = await history(page, col(first, /Serial/i));
    const r = h.rows[0] || {};
    actual(`Headers ${h.headers.join(' · ')}; rows ${h.rows.length}: ${h.rows.map((x) => Object.values(x).join(' · ')).join(' || ')}.`);
    test.skip(h.rows.length > 1, 'Test data: the newest asset already has later history (not a new asset).');
    expect(h.headers).toEqual(['Assigned To', 'From', 'To', 'Assigned By', 'Status', 'Description']);
    expect(h.rows.length).toBe(1);
    expect(col(r, /Assigned To/i)).toMatch(/Unassigned/i);
    expect(col(r, /^From$/i)).toMatch(/\d/);
    expect(col(r, /^To$/i)).toBe('-');
    expect(col(r, /Assigned By/i)).not.toBe('');
    expect(col(r, /^Status$/i)).toMatch(/In[ -]?stock/i);
  });

  test('E2E-AST-038 Asset History after assign → return → repair → return @e2e @assets @prod-safe', async ({ page }) => {
    expected('One row per period in order; assign row: employee, From = Assigned Date, To = return date, Assigned By = admin, In-Use; in-stock periods "Unassigned" (currently "undefined" — OI-505); no "Invalid date"; no To earlier than From; repair row names the repairer.');
    await signIn(page, 'qaAdmin');
    await viewAssets(page);
    // A QA asset with a full cycle (made by E2E-AST-027/031/032/034): history with ≥3 rows
    const candidates = (await rowsAsObjects(page)).filter((r) => /QA-AUTO-SN-/.test(col(r, /Serial/i) || '')).slice(0, 8);
    let h = null; let key = '';
    for (const c of candidates) { const x = await history(page, col(c, /Serial/i)); if (x.rows.length >= 3) { h = x; key = col(c, /Serial/i); break; } }
    test.skip(!h, 'Test data: no QA asset with an assign / return / repair cycle (E2E-AST-031 / 034 make them).');
    const text = h.rows.map((r) => Object.values(r).join(' · '));
    const parse = (s) => { const m = String(s || '').match(/(\d{2})\/(\d{2})\/(\d{4})/); return m ? new Date(+m[3], +m[2] - 1, +m[1]) : null; };
    const backwards = h.rows.filter((r) => parse(col(r, /^To$/i)) && parse(col(r, /^From$/i)) && parse(col(r, /^To$/i)) < parse(col(r, /^From$/i)));
    const assignRow = h.rows.find((r) => /In-?Use/i.test(col(r, /^Status$/i) || ''));
    actual(`${key}: ${text.join(' || ')}.`);
    expect(text.join(' ')).not.toMatch(/Invalid date/i);
    expect(backwards).toEqual([]);
    if (assignRow) { expect(col(assignRow, /Assigned To/i)).not.toMatch(/Unassigned|undefined/i); expect(col(assignRow, /Assigned By/i)).not.toBe(''); }
    if (/undefined/i.test(text.join(' '))) failureType('Known defect', 'OI-505 in-stock history rows show "undefined" — still present');
    expect(text.join(' ')).not.toMatch(/undefined/i);
  });

  test('E2E-AST-039 Terminating an employee who holds an asset @e2e @employee', async ({ page }) => {
    needsYes('E2E-AST-039', 'termination of a QA employee (the dialog is read; the run stops before the final confirm)');
    const holder = process.env.E2E_ASSET_HOLDER_EMPLOYEE;
    test.skip(!holder, 'Test data: E2E_ASSET_HOLDER_EMPLOYEE (QA Auto employee holding a QA asset) not set in .env.');
    expected('Starting termination shows a warning about assigned assets (DEP-386, unverified); confirmation recorded only.');
    await signIn(page, 'qaAdmin');
    // 1. Start termination from Employee Management
    const list = new EmployeeListPage(page); await list.open(); await list.searchFor(holder);
    await list.openProfile(holder); await pause(page, 3000);
    await page.getByRole('button', { name: /Terminat/i }).first().click().catch(async () => {
      await page.getByRole('button', { name: /More|Actions|⋮/i }).first().click().catch(() => {});
      await page.getByRole('menuitem', { name: /Terminat/i }).first().click();
    });
    await pause(page, 2000);
    // 2. Read the dialog before confirming (not confirmed by the automation)
    const text = (await page.locator('[role=dialog], [role=alertdialog]').last().innerText().catch(() => '')).replace(/\s+/g, ' ');
    await page.keyboard.press('Escape');
    actual(`Termination dialog for ${holder}: "${text.slice(0, 400)}". Not confirmed.`);
    expect(text).toMatch(/asset/i);
  });

  test('E2E-AST-040 QR popup content, close behaviour @e2e @assets @prod-safe', async ({ page }) => {
    expected('Title QR Code; large QR left; label with small QR, "Property of", company logo (or "Company Logo") and the Asset ID; two Download As buttons; Esc leaves it open; click outside closes it (no X).');
    await signIn(page, 'qaAdmin');
    await viewAssets(page);
    const first = (await rowsAsObjects(page))[0];
    test.skip(!first || !col(first, /Asset ID/i), 'Test data: no QA asset in the QA Auto organisation (E2E-AST-012).');
    const id = col(first, /Asset ID/i);
    // 1–2. QR icon, read popup
    const qr = new AssetQrPopup(page);
    const d = await openQr(page, id);
    const text = (await d.innerText().catch(() => '')).replace(/\s+/g, ' ');
    const images = await qr.images.count();
    const downloads = await qr.downloadAsButtons.count();
    const closeX = await qr.closeButtons.count();
    // 3. Esc
    await page.keyboard.press('Escape'); await pause(page, 1000);
    const afterEsc = await d.isVisible().catch(() => false);
    // 4. Click outside
    await page.mouse.click(5, 5); await pause(page, 1000);
    const afterOutside = await d.isVisible().catch(() => false);
    const pageWorks = await new ViewAssetsPage(page).addAssetButton.isEnabled().catch(() => false);
    actual(`Text "${text.slice(0, 200)}"; images ${images}; Download As ${downloads}; X buttons ${closeX}; open after Esc ${afterEsc}; open after outside click ${afterOutside}; page usable ${pageWorks}.`);
    expect(text).toMatch(/QR Code/i);
    expect(text).toMatch(/Property of/i);
    expect(text).toContain(id);
    expect(images).toBeGreaterThanOrEqual(2);
    expect(downloads).toBe(2);
    expect(closeX).toBe(0);
    expect(afterEsc).toBe(true);
    expect(afterOutside).toBe(false);
    expect(pageWorks).toBe(true);
  });

  test('E2E-AST-041 Download As options (menu only) @e2e @assets @prod-safe', async ({ page }) => {
    expected('Each Download As menu lists SVG · PNG · JPEG.');
    await signIn(page, 'qaAdmin');
    await viewAssets(page);
    const first = (await rowsAsObjects(page))[0];
    test.skip(!first || !col(first, /Asset ID/i), 'Test data: no QA asset in the QA Auto organisation (E2E-AST-012).');
    const qr = new AssetQrPopup(page);
    await openQr(page, col(first, /Asset ID/i));
    const menus = [];
    for (const i of [0, 1]) {
      await qr.downloadAsButtons.nth(i).click(); await page.waitForTimeout(800);
      menus.push((await qr.menuItems.allInnerTexts()).map((t) => t.trim()).filter(Boolean));
      await page.keyboard.press('Escape'); await page.waitForTimeout(500);   // close the menu only (nothing downloaded)
    }
    await page.mouse.click(5, 5);
    actual(`Plain menu: ${menus[0].join(' · ')}; label menu: ${menus[1].join(' · ')}.`);
    for (const m of menus) expect(m).toEqual(['SVG', 'PNG', 'JPEG']);
  });

  test('E2E-AST-042 Download plain QR and label in each format @e2e @assets', async ({ page }) => {
    needsYes('E2E-AST-042', 'file downloads (6 small images)');
    expected('Six files in the chosen formats; label shows the Asset ID; scanned QR resolves to the asset (content recorded).');
    await signIn(page, 'qaAdmin');
    await viewAssets(page);
    const first = (await rowsAsObjects(page))[0];
    test.skip(!first || !col(first, /Asset ID/i), 'Test data: no QA asset in the QA Auto organisation (E2E-AST-012).');
    const qr = new AssetQrPopup(page);
    const files = [];
    for (const i of [0, 1]) {
      for (const fmt of ['SVG', 'PNG', 'JPEG']) {
        await openQr(page, col(first, /Asset ID/i));
        await qr.downloadAsButtons.nth(i).click(); await page.waitForTimeout(800);
        const [dl] = await Promise.all([
          page.waitForEvent('download', { timeout: 60_000 }).catch(() => null),
          qr.format(fmt).click(),
        ]);
        const path = dl ? await dl.path() : null;
        files.push({ which: i ? 'label' : 'plain', fmt, name: dl ? dl.suggestedFilename() : 'none', size: path ? fs.statSync(path).size : 0, svgText: path && fmt === 'SVG' ? fs.readFileSync(path, 'utf8').slice(0, 20000) : '' });
        await page.mouse.click(5, 5);
      }
    }
    actual(files.map((f) => `${f.which} ${f.fmt}: ${f.name} (${f.size} B)`).join('; ') + '. QR scan content: record by hand (no decoder in the framework).');
    expect(files.length).toBe(6);
    for (const f of files) { expect(f.size, `${f.which} ${f.fmt}`).toBeGreaterThan(0); expect(f.name.toLowerCase()).toMatch(new RegExp(`\\.${f.fmt === 'JPEG' ? 'jpe?g' : f.fmt.toLowerCase()}$`)); }
    const labelSvg = files.find((f) => f.which === 'label' && f.fmt === 'SVG');
    if (labelSvg && labelSvg.svgText && /<text/i.test(labelSvg.svgText)) expect(labelSvg.svgText).toContain(col(first, /Asset ID/i));
  });
});
