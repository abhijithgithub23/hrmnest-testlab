// ------------------------------------------------------------------
// E2E — 09. Asset Management › View Assets (E2E-AST-001…011), approved 29-Nov-2026.
// Source: Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md, "# Part: Asset Management and Reports";
// manual chapter C09_Asset_Management (AST-P-01). Added, not yet run.
// Data: all asset writes only in the QA Auto organisation ('qaAdmin'). Read-only cases skip
// ("Test data") when the QA assets they need are not there yet (E2E-AST-012 / 024 / 027 create them).
// Extra logins come from .env (never created here):
//   E2E_QA_AUTO_EMPLOYEE_USER / _PASSWORD / _NAME   – QA Auto Employee 1 (test creds)
//   E2E_NO_ASSET_EMPLOYEE_USER / _PASSWORD          – QA Auto employee with no asset
//   E2E_ASSET_MANAGER_USER / _PASSWORD              – QA user holding the Asset Manager role
// ------------------------------------------------------------------
const { test, expect, expected, actual, signIn, openMenu, seeTexts, tableHeaders, tableRows, needsYes } = require('../../utils/sanity');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { ViewAssetsPage, CategoryPage } = require('../../pages/AssetPages');
const { orgData } = require('../../utils/orgData');

const VIEW = '/app/assetmanagement/viewassets';
const CATEGORY = '/app/assetmanagement/category';
const VENDORS = '/app/assetmanagement/vendors';
const ASSET_REPORT = '/app/reports/assetreport';
const EMP1 = () => orgData('QA Auto employee', 'E2E_QA_AUTO_EMPLOYEE_NAME');   // this organisation's QA Auto employee (your test data); read inside the test
const QA_SERIAL = /QA-AUTO-SN-/;

// ---------------- helpers for this file ----------------

/** Signs in with an extra test login from .env (E2E_<KEY>_USER / _PASSWORD); skips when it is not set. */
async function signInWith(page, key) {
  const user = process.env[`E2E_${key}_USER`]; const password = process.env[`E2E_${key}_PASSWORD`];
  test.skip(!user || !password, `Test data: E2E_${key}_USER / E2E_${key}_PASSWORD not set in .env.`);
  if (page.url().startsWith('http')) {
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {});
    await page.context().clearCookies();
  }
  const login = new LoginPage(page); await login.open(); await login.login(user, password);
  await new DashboardPage(page).waitUntilLoaded();
}

/** Signs in (QA Auto admin unless who=null) and opens Asset Management › View Assets from the sidebar. */
async function openAssets(page, who = 'qaAdmin') {
  if (who) await signIn(page, who);
  await new ViewAssetsPage(page).open();
}

const mainText = async (page) => (await page.locator('main').innerText().catch(() => '')).replace(/\s+/g, ' ');

/** Table rows as objects keyed by column header. */
async function rowsAsObjects(page) {
  const headers = await tableHeaders(page);
  const cells = await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())));
  return cells.filter((c) => c.length > 1).map((c) => Object.fromEntries(headers.map((h, i) => [h, c[i] ?? ''])));
}
const col = (row, re) => { const k = Object.keys(row || {}).find((h) => re.test(h)); return k ? row[k] : undefined; };

/** Values of one column (by header) on the current page of the table. */
async function columnValues(page, name) {
  return (await rowsAsObjects(page)).map((r) => col(r, new RegExp(`^${name}$`, 'i')) ?? '');
}

test.describe('E2E › Asset Management › View Assets', () => {
  test.slow();

  test('E2E-AST-001 View Assets: title, help, header controls, seven columns @e2e @assets @prod-safe', async ({ page }) => {
    expected('Title View Assets; ⓘ "Browse, search, and manage all company assets and their assignments"; Add Asset and filter icon; columns Asset ID, Category, Serial No., Device Brand, Device Model, Assigned Employee, Status; empty table "No data found!".');
    // 1–2. Sidebar Asset Management › View Assets; route
    const view = new ViewAssetsPage(page);
    await openAssets(page);
    await expect(page).toHaveURL(/\/app\/assetmanagement\/viewassets/);
    // 3. Hover ⓘ
    const help = await view.helpText();
    // 4. Header and table header
    const headers = await tableHeaders(page);
    const rows = (await tableRows(page)).filter(Boolean);
    actual(`URL ${page.url()}; help "${help}"; columns: ${headers.join(' | ')}; ${rows.length} row(s)${rows.length === 1 ? ` "${rows[0]}"` : ''}.`);
    await seeTexts(page, ['View Assets']);
    await expect(view.addAssetButton).toBeVisible();
    expect(help).toMatch(/Browse, search, and manage all company assets and their assignments/i);
    for (const c of ['Asset ID', 'Category', 'Serial No.', 'Device Brand', 'Device Model', 'Assigned Employee', 'Status']) expect(headers.join('|')).toContain(c);
    if (rows.length === 1 && /No data/i.test(rows[0])) expect(rows[0]).toMatch(/No data found!/);
  });

  test('E2E-AST-002 Row actions: exactly QR + edit, no delete @e2e @assets @prod-safe', async ({ page }) => {
    expected('Each row has exactly two icons (QR and edit); no delete / bin icon; QR opens Asset QR, edit opens Edit Asset.');
    const view = new ViewAssetsPage(page);
    await openAssets(page);
    const rows = view.dataRows;
    test.skip(!(await rows.count()), 'Test data: no asset in the QA Auto organisation (E2E-AST-012 adds one).');
    // 2. Inspect every row's action icons
    const counts = [];
    for (let i = 0; i < await rows.count(); i++) counts.push(await view.rowIcons(rows.nth(i)).count());
    const bins = await view.deleteIcons.count();
    // 3. Each icon opens its dialog
    await view.rowIcons(rows.first()).nth(0).click(); await page.waitForTimeout(1500);
    const qrText = (await view.dialog.innerText().catch(() => '')).replace(/\s+/g, ' ');
    await page.mouse.click(5, 5); await page.waitForTimeout(1000);
    await view.rowIcons(rows.first()).nth(1).click(); await page.waitForTimeout(1500);
    const editText = (await view.dialog.innerText().catch(() => '')).replace(/\s+/g, ' ');
    actual(`Icons per row: ${counts.join(', ')}; delete icons ${bins}; first icon opened "${qrText.slice(0, 60)}"; second opened "${editText.slice(0, 60)}".`);
    for (const c of counts) expect(c).toBe(2);
    expect(bins).toBe(0);
    expect(qrText).toMatch(/QR Code/i);
    expect(editText).toMatch(/EDIT ASSET/i);
  });

  test('E2E-AST-003 Sort by each sortable column, ascending and descending @e2e @assets @prod-safe', async ({ page }) => {
    expected('First click sorts ascending, second descending, by that column; Assigned Employee and Status are not sortable.');
    const view = new ViewAssetsPage(page);
    await openAssets(page);
    const base = await columnValues(page, 'Asset ID');
    test.skip(base.filter((v) => v && !/No data/i.test(v)).length < 3, 'Test data: needs ≥3 QA Auto assets (E2E-AST-012 / 024).');
    const cmp = (a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' });
    const results = [];
    for (const name of ['Asset ID', 'Category', 'Serial No.', 'Device Brand', 'Device Model']) {
      await view.header(name).click(); await page.waitForTimeout(1500);
      const asc = await columnValues(page, name.replace('.', '\\.'));
      await view.header(name).click(); await page.waitForTimeout(1500);
      const desc = await columnValues(page, name.replace('.', '\\.'));
      results.push({ name, asc: JSON.stringify(asc) === JSON.stringify([...asc].sort(cmp)), desc: JSON.stringify(desc) === JSON.stringify([...desc].sort(cmp).reverse()) });
    }
    // 4. Not sortable
    const unsortable = [];
    for (const name of ['Assigned Employee', 'Status']) {
      const before = await columnValues(page, 'Asset ID');
      await view.header(name).click(); await page.waitForTimeout(1500);
      unsortable.push({ name, same: JSON.stringify(before) === JSON.stringify(await columnValues(page, 'Asset ID')) });
    }
    actual(results.map((r) => `${r.name}: asc ${r.asc}, desc ${r.desc}`).concat(unsortable.map((u) => `${u.name} click changed order: ${!u.same}`)).join('; '));
    for (const r of results) { expect(r.asc, `${r.name} ascending`).toBe(true); expect(r.desc, `${r.name} descending`).toBe(true); }
    for (const u of unsortable) expect(u.same, `${u.name} not sortable`).toBe(true);
  });

  test('E2E-AST-004 Default list order = newest first, not sorted by Asset ID @e2e @assets @prod-safe', async ({ page }) => {
    expected('With no sort clicked, the newest asset is listed first; the list is not sorted by Asset ID.');
    await openAssets(page);
    await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(5000);
    const ids = (await columnValues(page, 'Asset ID')).filter((v) => v && !/No data/i.test(v));
    test.skip(ids.length < 3, 'Test data: needs QA assets added in mixed category order (E2E-AST-012 / 024).');
    // Newest = the highest number in the newest-created series; compare with the API order when shown
    const sorted = [...ids].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const sortedDesc = [...sorted].reverse();
    actual(`Asset IDs top-down: ${ids.slice(0, 8).join(', ')}.`);
    expect(JSON.stringify(ids) === JSON.stringify(sorted) && ids.length > 1 && new Set(ids.map((i) => i.replace(/\d+/g, ''))).size > 1, 'not sorted ascending by Asset ID').toBe(false);
    expect(JSON.stringify(ids) === JSON.stringify(sortedDesc) && new Set(ids.map((i) => i.replace(/\d+/g, ''))).size > 1, 'not sorted descending by Asset ID').toBe(false);
  });

  test('E2E-AST-005 Row display of an unassigned vs an assigned asset @e2e @assets @prod-safe', async ({ page }) => {
    expected('Asset ID without hyphens; unassigned row: Assigned Employee "-", Status In Stock; assigned row: employee name and "In Use".');
    await openAssets(page);
    const rows = await rowsAsObjects(page);
    const free = rows.find((r) => /In[ -]?Stock/i.test(col(r, /^Status$/i) || ''));
    const used = rows.find((r) => /In[ -]?Use/i.test(col(r, /^Status$/i) || ''));
    test.skip(!free || !used, 'Test data: needs one in-stock and one assigned QA asset (E2E-AST-012 / 027).');
    actual(`Unassigned: ${Object.values(free).join(' · ')}; assigned: ${Object.values(used).join(' · ')}.`);
    for (const r of [free, used]) expect(col(r, /Asset ID/i)).not.toContain('-');
    expect(col(free, /Assigned Employee/i)).toBe('-');
    expect(col(free, /^Status$/i)).toMatch(/In Stock/i);
    expect(col(used, /Assigned Employee/i)).not.toBe('-');
    expect(col(used, /^Status$/i)).toMatch(/In Use/i);
  });

  test('E2E-AST-006 Filter (funnel): open, use every field, clear @e2e @assets @prod-safe', async ({ page }) => {
    expected('Filter opens; results contain only matching assets; clear restores the full list. Field list recorded (OI-557).');
    const view = new ViewAssetsPage(page);
    await openAssets(page);
    const all = await rowsAsObjects(page);
    test.skip(new Set(all.map((r) => col(r, /^Category$/i))).size < 2, 'Test data: needs ≥2 QA assets in different categories / statuses.');
    // 1. Click the filter (funnel) icon
    await view.filterIcon.click();
    await page.waitForTimeout(1500);
    const panel = view.filterPanel;
    // 2. Record every field and option
    const fields = (await panel.innerText().catch(() => '')).replace(/\s+/g, ' ');
    // 3. Filter by one value (first category in the list), apply
    const cat = col(all[0], /^Category$/i);
    await view.filterFirstField.click().catch(() => {});
    await view.options.filter({ hasText: cat }).first().click().catch(() => {});
    await view.filterApplyButton.click().catch(() => {});
    await page.waitForTimeout(2500);
    const filtered = await rowsAsObjects(page);
    // 4. Combine two fields: recorded only (field list unknown, OI-557)
    // 5. Clear
    await view.clearOrResetButton.click().catch(() => {});
    await page.waitForTimeout(2500);
    const cleared = await rowsAsObjects(page);
    actual(`Filter fields: "${fields.slice(0, 300)}"; filter Category="${cat}": ${filtered.length} row(s) (categories ${[...new Set(filtered.map((r) => col(r, /^Category$/i)))].join(', ')}); after clear ${cleared.length} of ${all.length}.`);
    expect(fields.length, 'filter panel opened').toBeGreaterThan(0);
    for (const r of filtered) expect(col(r, /^Category$/i)).toBe(cat);
    expect(cleared.length).toBe(all.length);
  });

  test('E2E-AST-007 Status column shows every status value @e2e @assets', async ({ page }) => {
    expected('Status values In Stock, In Use, Repair, Defect, Stolen, Decomission (spelled so) — one per asset, matching Edit Asset.');
    await openAssets(page);
    const statuses = [...new Set((await columnValues(page, 'Status')).filter(Boolean))];
    const wanted = [/In[ -]?Stock/i, /In[ -]?Use/i, /Repair/i, /Defect/i, /Stolen/i, /Decomission/i];
    const missing = wanted.filter((w) => !statuses.some((s) => w.test(s)));
    actual(`Status values listed: ${statuses.join(', ') || 'none'}; missing: ${missing.map(String).join(', ') || 'none'}.`);
    test.skip(missing.length > 0, 'Test data: throw-away QA assets in every status are made by E2E-AST-032…036 (two need a yes).');
    expect(statuses.some((s) => /^Decomission$/i.test(s)), 'spelled "Decomission"').toBe(true);
    for (const s of statuses) expect(s).toMatch(/^(In[ -]?Stock|In[ -]?Use|Repair|Defect|Stolen|Decomission)$/i);
  });

  test('E2E-AST-008 Employee sees a read-only own-assets view @e2e @assets', async ({ page }) => {
    expected('No Add Asset, no filter, no QR / edit icons; columns Asset ID, Category, Serial No., Brand, Model only; only the employee\'s own asset listed.');
    // 1. Sign in as QA Auto Employee 1; 2. Asset Management › View Assets
    const view = new ViewAssetsPage(page);
    await signInWith(page, 'QA_AUTO_EMPLOYEE');
    await openAssets(page, null);
    const headers = await tableHeaders(page);
    const rows = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    const addAsset = await view.addAssetButtons.count();
    const icons = await view.buttonIcons(view.rows.first()).count().catch(() => 0);
    actual(`Columns: ${headers.join(' | ')}; Add Asset buttons ${addAsset}; action icons on first row ${icons}; ${rows.length} row(s): ${rows.slice(0, 3).join(' || ')}.`);
    test.skip(!rows.length, `Test data: no QA asset assigned to ${EMP1()} (E2E-AST-027 assigns one).`);
    expect(addAsset).toBe(0);
    expect(icons).toBe(0);
    expect(headers.length).toBe(5);
    expect(headers.join('|')).toMatch(/Asset ID/); expect(headers.join('|')).toMatch(/Category/); expect(headers.join('|')).toMatch(/Serial No/);
    expect(headers.join('|')).toMatch(/Brand/); expect(headers.join('|')).toMatch(/Model/);
    expect(headers.join('|')).not.toMatch(/Assigned Employee|Status/);
  });

  test('E2E-AST-009 Employee with nothing assigned @e2e @assets', async ({ page }) => {
    expected('Read-only view with the five columns and "No data found!".');
    const view = new ViewAssetsPage(page);
    await signInWith(page, 'NO_ASSET_EMPLOYEE');
    await openAssets(page, null);
    const headers = await tableHeaders(page);
    const text = await mainText(page);
    actual(`Columns: ${headers.join(' | ')}; "No data found!" shown: ${/No data found!/.test(text)}.`);
    expect(headers.length).toBe(5);
    expect(text).toContain('No data found!');
    expect(await view.addAssetButtons.count()).toBe(0);
  });

  test('E2E-AST-010 Asset Manager role access @e2e @assets', async ({ page }) => {
    needsYes('E2E-AST-010', 'role assignment to a QA user (Asset Manager role)');
    expected('View Assets, Category, Vendors and Asset Report open with Add / edit / QR; other reports not offered unless the role allows.');
    await signInWith(page, 'ASSET_MANAGER');
    const seen = [];
    for (const [group, item, url, button] of [['Asset Management', 'View Assets', VIEW, /Add Asset/i], ['Asset Management', 'Category', CATEGORY, /^\s*\+?\s*Category\s*$/i], ['Asset Management', 'Vendors', VENDORS, /^\s*\+?\s*Vendor\s*$/i], ['Reports', 'Asset Report', ASSET_REPORT, /Download Report/i]]) {
      await openMenu(page, group, item, url); await page.waitForTimeout(3000);
      seen.push({ item, url: page.url(), button: await page.getByRole('button', { name: button }).count() });
    }
    // 3. Try Reports › Employee Report
    const nav = page.locator('nav, aside').first();
    const employeeReport = await nav.getByRole('link', { name: /Employee Report/i }).count();
    actual(`${seen.map((s) => `${s.item}: ${s.url} (button ${s.button})`).join('; ')}; Employee Report in menu: ${employeeReport > 0}.`);
    for (const s of seen) expect(s.button, `${s.item} offers its main action`).toBeGreaterThan(0);
    expect(employeeReport, 'other reports not offered (unless the role allows — record)').toBe(0);
  });

  test('E2E-AST-011 Opening View Assets from a Category count and Clear @e2e @assets @prod-safe', async ({ page }) => {
    expected('View Assets lists only QA Auto Laptops in-stock assets and shows Clear; Clear lists all assets.');
    const view = new ViewAssetsPage(page);
    const categories = new CategoryPage(page);
    await openAssets(page);
    const allCount = (await rowsAsObjects(page)).length;
    // 1. Category page, Instock count of QA Auto Laptops
    await categories.open();
    const row = categories.row(/^\s*QA Auto Laptops\b/);
    test.skip(!(await row.count()), 'Test data: category QA Auto Laptops not found (E2E-AST-046 adds it).');
    const headers = await tableHeaders(page);
    const instockCell = categories.cell(row, headers.findIndex((h) => /Instock/i.test(h)));
    const instock = Number((await instockCell.innerText()).trim());
    test.skip(!instock, 'Test data: QA Auto Laptops has no in-stock asset.');
    await categories.openCount(instockCell);
    // 2. View Assets filtered
    const filtered = await rowsAsObjects(page);
    const clear = view.clearButton;
    const clearShown = await clear.isVisible().catch(() => false);
    // 3. Clear
    if (clearShown) { await clear.click(); await page.waitForTimeout(3000); }
    const after = (await rowsAsObjects(page)).length;
    actual(`URL ${page.url()}; Instock ${instock}; filtered rows ${filtered.length} (${filtered.map((r) => `${col(r, /^Category$/i)}/${col(r, /^Status$/i)}`).join(', ')}); Clear shown ${clearShown}; after Clear ${after} of ${allCount}.`);
    expect(page.url()).toContain('viewassets');
    expect(filtered.length).toBe(instock);
    for (const r of filtered) { expect(col(r, /^Category$/i)).toBe('QA Auto Laptops'); expect(col(r, /^Status$/i)).toMatch(/In[ -]?Stock/i); }
    expect(clearShown).toBe(true);
    expect(after).toBe(allCount);
  });
});
