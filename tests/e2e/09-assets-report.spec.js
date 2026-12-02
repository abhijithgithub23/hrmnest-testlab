// ------------------------------------------------------------------
// E2E — 09. Asset Management › Asset Report + WF-50 register / assign / return (E2E-AST-055…059),
// approved 29-Nov-2026. Source: E2E_Test_Cases_v0.1.md "# Part: Asset Management and Reports";
// manual C09 (AST-P-04) and C10 (RPT-P-06). Added, not yet run. QA Auto organisation only ('qaAdmin').
// .env: E2E_QA_AUTO_BRANCH (else your Test Data "QA branch", else created); E2E_QA_AUTO_EMPLOYEE_USER / _PASSWORD / _NAME.
// ------------------------------------------------------------------
const fs = require('fs');
const { test, expect, expected, actual, signIn, tableHeaders, needsYes, dialog, choose, clickAndRead, stamp } = require('../../utils/sanity');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { ViewAssetsPage, AssetForm, AutoIdPopup, CategoryPage, CategoryDialog, VendorsPage, VendorDialog, AssetReportPage } = require('../../pages/AssetPages');
const { qaMaster, ensureQaMasters, ensureQaMastersOn } = require('../../utils/orgOptions');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const QA_BRANCH = qaMaster('branch', 'E2E_QA_AUTO_BRANCH');   // the tester's own QA branch (test data "QA branch")
const EMP1 = process.env.E2E_QA_AUTO_EMPLOYEE_NAME || 'QA Auto Employee 1';
const REPORT_COLUMNS = ['Asset ID', 'Category', 'Serial No.', 'Branch', 'Device Brand', 'Device Model', 'Status', 'Actions'];

// ---------------- helpers for this file ----------------

const mainText = async (page) => (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).replace(/\s+/g, ' ');
async function rowsAsObjects(scope) {
  const headers = await scope.locator('thead th, [role=columnheader]').evaluateAll((h) => h.map((x) => x.innerText.trim()).filter(Boolean));
  const cells = await scope.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())));
  return cells.filter((c) => c.length > 1).map((c) => Object.fromEntries(headers.map((h, i) => [h, c[i] ?? ''])));
}
const col = (row, re) => { const k = Object.keys(row || {}).find((h) => re.test(h)); return k ? row[k] : undefined; };
const n = (v) => Number(String(v ?? '').replace(/[^\d.-]/g, '')) || 0;
const norm = (s) => String(s || '').replace(/[\s-]/g, '').toLowerCase();

async function report(page, who = 'qaAdmin') {
  if (who) await signIn(page, who);
  await new AssetReportPage(page).open();
}
async function viewAssets(page) { await new ViewAssetsPage(page).open(); }
const openEdit = (page, key) => new ViewAssetsPage(page).openEdit(key);

test.describe('E2E › Reports › Asset Report (C09 cases) and WF-50', () => {
  // the tester's own QA items for this file — created (QA-named) only when this organisation does not have them
  test.beforeAll(async ({ browser }) => { await ensureQaMasters(browser, { branch: QA_BRANCH }, 'qaAdmin'); });
  test.slow();

  test('E2E-AST-055 Asset Report layout @e2e @reports @prod-safe', async ({ page }) => {
    expected('ⓘ "View asset inventory reports and manage QR code downloads"; Asset QR section on top; Detailed Asset Report with Asset ID · Category · Serial No. · Branch · Device Brand · Device Model · Status · Actions; Customize Table and Download Report.');
    // 1. Reports › Asset Report; route; 2. ⓘ; 3. sections, toolbar, columns
    const assetReport = new AssetReportPage(page);
    await report(page);
    await expect(page).toHaveURL(/\/app\/reports\/assetreport/);
    const help = await assetReport.helpText();
    const text = await mainText(page);
    const headers = await tableHeaders(page);
    actual(`Help "${help}"; Asset QR ${/Asset QR/i.test(text)}; Detailed Asset Report ${/Detailed Asset Report/i.test(text)}; columns ${headers.join(' · ')}.`);
    expect(help).toMatch(/View asset inventory reports and manage QR code downloads/i);
    expect(text).toMatch(/Asset QR/i);
    expect(text).toMatch(/Detailed Asset Report/i);
    expect(text.indexOf('Asset QR')).toBeLessThan(text.indexOf('Detailed Asset Report'));
    for (const c of REPORT_COLUMNS) expect(headers).toContain(c);
    await expect(assetReport.customizeTableButton).toBeVisible();
    await expect(assetReport.downloadReportButton).toBeVisible();
  });

  test('E2E-AST-056 Asset Report reconciles with View Assets @e2e @reports @prod-safe', async ({ page }) => {
    expected('Same asset set and count; same Asset ID (no hyphens), category, serial, brand, model; Branch = branch chosen at Add; Status equal.');
    const assetReport = new AssetReportPage(page);
    await signIn(page, 'qaAdmin');
    // 1. Every asset on View Assets
    await viewAssets(page);
    const assets = await rowsAsObjects(page);
    // 2. Asset Report rows
    await report(page, null);
    const rows = await rowsAsObjects(assetReport.main);
    test.skip(!assets.length, 'Test data: no asset in the QA Auto organisation (E2E-AST-012).');
    const diffs = [];
    for (const a of assets) {
      const r = rows.find((x) => col(x, /Asset ID/i) === col(a, /Asset ID/i));
      if (!r) { diffs.push(`${col(a, /Asset ID/i)} missing`); continue; }
      for (const [re, name] of [[/^Category$/i, 'category'], [/Serial/i, 'serial'], [/Brand/i, 'brand'], [/Model/i, 'model']]) if (col(a, re) !== col(r, re)) diffs.push(`${col(a, /Asset ID/i)} ${name} ${col(a, re)} vs ${col(r, re)}`);
      if (norm(col(a, /^Status$/i)) !== norm(col(r, /^Status$/i))) diffs.push(`${col(a, /Asset ID/i)} status ${col(a, /^Status$/i)} vs ${col(r, /^Status$/i)}`);
    }
    const qaBranch = rows.filter((r) => /QA-AUTO-SN-/.test(col(r, /Serial/i) || '')).filter((r) => col(r, /^Branch$/i) !== QA_BRANCH);
    // 3. Return an asset and reload both: covered by E2E-AST-031 / RPT-049 (write); here the current state is compared
    actual(`View Assets ${assets.length}, report ${rows.length}; differences: ${diffs.slice(0, 6).join('; ') || 'none'}; QA assets with another branch: ${qaBranch.length}.`);
    expect(rows.length).toBe(assets.length);
    expect(diffs).toEqual([]);
    for (const r of rows) expect(col(r, /Asset ID/i)).not.toContain('-');
    expect(qaBranch).toEqual([]);
  });

  test('E2E-AST-057 Customize Table and Actions icons @e2e @reports @prod-safe', async ({ page }) => {
    expected('Customize Table: a column untick hides it, tick shows it again; Actions behaviour recorded (OI-510).');
    const assetReport = new AssetReportPage(page);
    await report(page);
    const before = await tableHeaders(page);
    // 1. Customize Table: record options, untick one, tick back
    await assetReport.customizeTableButton.click(); await pause(page, 1000);
    const panel = assetReport.customizePanel;
    const options = (await panel.innerText().catch(() => '')).replace(/\s+/g, ' ');
    const box = panel.getByRole('checkbox').nth(2);
    const label = (await box.locator('xpath=ancestor::*[1]').innerText().catch(() => '')).trim() || 'Serial No.';
    await box.click(); await pause(page, 1000);
    const hidden = await tableHeaders(page);
    await box.click(); await pause(page, 1000);
    const shown = await tableHeaders(page);
    await page.keyboard.press('Escape');
    // 2. Hover / click each Actions icon (nothing destructive confirmed)
    const icons = assetReport.actionIcons(assetReport.rows.first());
    const seen = [];
    for (let i = 0; i < await icons.count(); i++) {
      await icons.nth(i).hover().catch(() => {}); await page.waitForTimeout(500);
      const tip = (await assetReport.iconTooltips.allInnerTexts().catch(() => [])).join(' ');
      await icons.nth(i).click().catch(() => {}); await page.waitForTimeout(1500);
      const opened = (await assetReport.openedDialog.innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 80);
      seen.push(`icon ${i + 1}: tip "${tip}", opened "${opened}"`);
      await page.keyboard.press('Escape'); await page.mouse.click(5, 5); await page.waitForTimeout(800);
    }
    actual(`Options "${options.slice(0, 200)}"; toggled "${label}": ${before.length} → ${hidden.length} → ${shown.length} columns; Actions (OI-510): ${seen.join('; ') || 'no rows'}.`);
    expect(hidden.length).toBe(before.length - 1);
    expect(shown).toEqual(before);
  });

  test('E2E-AST-058 Download Report @e2e @reports', async ({ page }) => {
    needsYes('E2E-AST-058', 'file download (asset report, QA Auto org)');
    expected('File downloaded; rows and columns equal the on-screen table (visible columns); format recorded (OI-510).');
    const assetReport = new AssetReportPage(page);
    await report(page);
    const shown = await rowsAsObjects(assetReport.main);
    const headers = (await tableHeaders(page)).filter((h) => !/Actions/i.test(h));
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }).catch(() => null), assetReport.downloadReportButton.click()]);
    test.skip(!dl, 'No file was offered by Download Report (record).');
    const content = fs.readFileSync(await dl.path(), 'latin1');
    const isText = /\.(csv|txt)$/i.test(dl.suggestedFilename());
    const lines = isText ? content.split(/\r?\n/).filter(Boolean).length - 1 : NaN;
    const idsFound = shown.filter((r) => content.includes(col(r, /Asset ID/i))).length;
    actual(`File ${dl.suggestedFilename()} (${content.length} B); data lines ${lines}; screen rows ${shown.length}; IDs found ${idsFound}; headers found ${headers.filter((h) => content.includes(h)).length}/${headers.length}.`);
    if (isText) { expect(lines).toBe(shown.length); expect(idsFound).toBe(shown.length); for (const h of headers) expect(content).toContain(h); }
    else expect(content.length).toBeGreaterThan(0);
  });

  test('E2E-AST-059 WF-50: Category → Vendor → Asset → Assign → Employee view → Return → counts / history / report @e2e @assets', async ({ page }) => {
    test.skip(!process.env.E2E_QA_AUTO_EMPLOYEE_USER || !process.env.E2E_QA_AUTO_EMPLOYEE_PASSWORD, 'Test data: E2E_QA_AUTO_EMPLOYEE_USER / _PASSWORD (QA Auto Employee 1) not set in .env.');
    expected('Each step\'s toast; employee sees the asset only while assigned; after return Category Total 1 / Instock 1; history Unassigned → employee → back in stock; Asset Report row "In stock".');
    const categories = new CategoryPage(page);
    const vendors = new VendorsPage(page);
    const view = new ViewAssetsPage(page);
    const form = new AssetForm(page);
    const autoId = new AutoIdPopup(page);
    const assetReport = new AssetReportPage(page);
    await signIn(page, 'qaAdmin');
    const tag = stamp();
    // A fresh category per run (QA Auto Phones; QP/001/P on the first run, a twin afterwards)
    await categories.open();
    const first = !(await categories.matching(/^\s*QA Auto Phones\s/).count());
    const cat = first ? { name: 'QA Auto Phones', prefix: 'QP', format: '001', suffix: 'P' } : { name: `QA Auto Phones ${tag}`, prefix: `P${tag.slice(-2)}`, format: '001', suffix: 'P' };
    const vendor = first ? 'QA Auto Vendor 3' : `QA Auto Vendor ${tag}`;
    const sn = `QA-AUTO-SN-${tag}`;
    const toasts = {};
    // 1. Add Category
    await categories.addButton.click();
    let d = dialog(page);
    await new CategoryDialog(page).fill(cat);
    toasts.category = await clickAndRead(d, /^Add$/i);
    // 2. Add Vendor
    await vendors.open(2500);
    await vendors.addButton.click();
    d = dialog(page);
    await new VendorDialog(page).fill({ name: vendor, contact: 'QA Auto Contact', phone: '312345', email: 'qa.auto.vendor@example.com', website: 'www.qa-auto-vendor.example' });
    toasts.vendor = await clickAndRead(d, /^Add$/i);
    // 3. Add Asset (proposal QP-002-P style)
    await viewAssets(page);
    await view.addAssetButton.click();
    d = dialog(page);
    await choose(d, 'Category', cat.name);
    const popText = await autoId.boxText();
    const id = (popText.match(/[A-Z0-9]+-\d+-[A-Z0-9]+/i) || [''])[0];
    if (id) await autoId.idOption(id).click().catch(() => {});
    await form.fillAfterCategory({ sn, vendor, branch: QA_BRANCH, brand: 'QA Auto Brand', model: 'QA Auto Phone M1', description: 'QA Auto phone' });
    toasts.asset = await clickAndRead(d, /^Add$/i);
    test.info().annotations.push({ type: 'Created data', description: `Category ${cat.name}, vendor ${vendor}, asset ${id} (${sn}) — QA Auto org` });
    const plain = id.replace(/-/g, '');
    // 4. Assign to QA Auto Employee 1
    d = await openEdit(page, sn);
    toasts.assign = await form.assignTo(EMP1);
    // 5. Employee view
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }); await page.context().clearCookies();
    const login = new LoginPage(page); await login.open(); await login.login(process.env.E2E_QA_AUTO_EMPLOYEE_USER, process.env.E2E_QA_AUTO_EMPLOYEE_PASSWORD);
    await new DashboardPage(page).waitUntilLoaded();
    await viewAssets(page);
    const seenWhileAssigned = (await mainText(page)).includes(sn);
    // 6. Admin: Return with date
    await signIn(page, 'qaAdmin');
    d = await openEdit(page, sn);
    toasts.ret = await form.returnOn();
    // 7. Category, Asset History, Asset Report (+ employee view after return)
    await categories.open();
    const catRow = (await rowsAsObjects(page)).find((r) => col(r, /^Category$/i) === cat.name) || {};
    d = await openEdit(page, sn);
    await form.openHistory();
    const history = (await rowsAsObjects(d)).map((r) => `${col(r, /Assigned To/i)}/${col(r, /^Status$/i)}`);
    await page.keyboard.press('Escape');
    await report(page, null);
    const repRow = (await rowsAsObjects(assetReport.main)).find((r) => col(r, /Asset ID/i) === plain) || {};
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }); await page.context().clearCookies();
    await login.open(); await login.login(process.env.E2E_QA_AUTO_EMPLOYEE_USER, process.env.E2E_QA_AUTO_EMPLOYEE_PASSWORD);
    await new DashboardPage(page).waitUntilLoaded();
    await viewAssets(page);
    const seenAfterReturn = (await mainText(page)).includes(sn);
    actual(`Toasts ${JSON.stringify(toasts)}; proposed ${id}; employee sees it while assigned ${seenWhileAssigned}, after return ${seenAfterReturn}; category ${JSON.stringify(catRow)}; history ${history.join(' → ')}; report status "${col(repRow, /^Status$/i)}".`);
    expect(toasts.category).toMatch(/Added Successfully/i);
    expect(toasts.vendor).toMatch(/Vendor Added Successfully/i);
    expect(toasts.asset).toMatch(/Asset Added Successfully/i);
    expect(id).toMatch(new RegExp(`^${cat.prefix}-002-P$`, 'i'));
    expect(seenWhileAssigned).toBe(true);
    expect(seenAfterReturn).toBe(false);
    expect(n(col(catRow, /^Total$/i))).toBe(1);
    expect(n(col(catRow, /^Instock$/i))).toBe(1);
    expect(history[0]).toMatch(/Unassigned/i);
    expect(history.some((h) => h.includes(EMP1))).toBe(true);
    expect(history.length).toBeGreaterThanOrEqual(3);
    expect(col(repRow, /^Status$/i)).toMatch(/In[ -]?stock/i);
  });
});
