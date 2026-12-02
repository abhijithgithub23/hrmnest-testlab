// ------------------------------------------------------------------
// E2E — Business flows › Assets (E2E-FLOW-028), approved 29-Nov-2026.
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md › "Part: End-to-end business
// flows across modules" › Assets. Added, not run.
// QA Auto organisation only (qaAdmin). Category / vendor / asset use "QA Auto …" names.
// The termination in step 6 is started and stopped before Submit (nothing is terminated).
// ------------------------------------------------------------------
const { test, expect, expected, actual, signIn, openMenu, startToasts, toastTexts, tableRows, dialog, stamp, fill, choose, clickAndRead } = require('../../utils/sanity');
const F = require('./10-flows-helpers');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const form = (page) => dialog(page).or(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))')).first();

/** Options of a drop-down under a label inside a form (closed again). */
async function optionsOf(page, d, label) {
  await d.getByText(label).first().locator('xpath=following::*[@role="combobox"][1]').click().catch(() => {});
  await page.waitForTimeout(800);
  const o = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).map((t) => t.trim());
  await page.keyboard.press('Escape');
  return o;
}

test.describe('E2E › Business flows › Assets', () => {
  test.slow();

  test('E2E-FLOW-028 Asset lifecycle: category + vendor + branch → asset → assign → employee sees it → counts → Asset report → exit warning @e2e @flows', async ({ page }) => {
    F.longFlow(45);
    expected('H1 "Asset Added Successfully" (category, same text) / "Vendor Added Successfully". H2 options from Category, Vendors, Organization branches; Asset ID from the category series; "Asset Added Successfully". H3 status In-Use; Employee Id filled automatically. H4 employee sees own asset; no bell on assignment (intended). H5 category In-Use count +1; report lists the asset under Reports. H6 warning about assigned assets (Unverified — record). H7 Asset Manager reaches asset pages; Employee only own assets.');
    const emp = F.needData('E2E_QA_EMPLOYEE_NAME', 'a QA Auto employee (with login E2E_QA_EMPLOYEE_USER)');
    F.needData('E2E_QA_EMPLOYEE_USER', 'QA Auto employee login');
    F.needData('E2E_ASSET_MANAGER_USER', 'Asset Manager role holder login (QA Auto)');
    await signIn(page, 'qaAdmin');
    const s = stamp();
    const cat = `QA Auto Laptop ${s}`; const ven = `QA Auto Vendor ${s}`; const assetName = `QA Auto Asset ${s}`;

    // 1. Category and Vendor
    await openMenu(page, 'Asset Management', 'Category', '/app/assets');
    await page.getByRole('button', { name: /Add|Create/i }).first().click();
    await fill(form(page), /Category|Name/i, cat);
    await fill(form(page), /Prefix|Code/i, 'QAL').catch(() => {});
    const c = await clickAndRead(form(page), /^(Add|Save|Create)$/i);
    await openMenu(page, 'Asset Management', 'Vendors', '/app/assets');
    await page.getByRole('button', { name: /Add|Create/i }).first().click();
    await fill(form(page), /Vendor|Name/i, ven);
    await fill(form(page), /Email/i, `qa.auto.vendor.${s.toLowerCase()}@example.com`).catch(() => {});
    await fill(form(page), /Phone|Contact/i, '9000000000').catch(() => {});
    const v = await clickAndRead(form(page), /^(Add|Save|Create)$/i);
    test.info().annotations.push({ type: 'Created data', description: `Asset category "${cat}", vendor "${ven}"` });
    F.handOver(1, `category "${c}"; vendor "${v}"`);
    expect(c).toMatch(/Asset Added Successfully/i);
    expect(v).toMatch(/Vendor Added Successfully/i);

    // 2. View Assets › Add Asset
    await openMenu(page, 'Organization', 'Branch', '/app/organization/branches');
    const branches = (await tableRows(page)).join(' | ');
    await openMenu(page, 'Asset Management', 'View Assets', '/app/assets');
    await page.getByRole('button', { name: /Add Asset/i }).first().click();
    const d = form(page);
    const cats = await optionsOf(page, d, /Category/i);
    const vens = await optionsOf(page, d, /Vendor/i);
    const brs = await optionsOf(page, d, /Branch|Location/i);
    await choose(d, /Category/i, cat).catch(() => {});
    const assetId = await d.getByText(/Asset ID/i).first().locator('xpath=following::input[1]').inputValue().catch(() => '');
    await choose(d, /Vendor/i, ven).catch(() => {});
    await choose(d, /Branch|Location/i).catch(() => {});
    await fill(d, /Asset Name|^Name/i, assetName).catch(() => {});
    await fill(d, /Serial/i, `SN${s}`).catch(() => {});
    const a = await clickAndRead(d, /^(Add|Save|Create)$/i);
    test.info().annotations.push({ type: 'Created data', description: `Asset "${assetName}" (${assetId})` });
    F.handOver(2, `categories offer ours ${cats.includes(cat)}, vendors ${vens.includes(ven)}, branches ${brs.length}; Asset ID "${assetId}"; "${a}"`);
    expect(cats).toContain(cat);
    expect(vens).toContain(ven);
    for (const b of brs) expect(branches).toContain(b);
    expect(assetId).toMatch(/QAL/i);
    expect(a).toMatch(/Asset Added Successfully/i);

    // 3. Assign to the QA employee
    const row = page.locator('tbody tr').filter({ hasText: assetName }).first();
    await row.getByRole('button', { name: /Assign/i }).first().click().catch(() => row.click());
    const ad = form(page);
    await choose(ad, /Employee|Assign To/i, emp);
    const empId = await ad.getByText(/Employee Id/i).first().locator('xpath=following::input[1]').inputValue().catch(() => '');
    await clickAndRead(ad, /^(Assign|Save|Submit)$/i);
    const rowText = await page.locator('tbody tr').filter({ hasText: assetName }).first().innerText().catch(() => '');
    F.handOver(3, `Employee Id auto "${empId}"; row "${rowText.replace(/\s+/g, ' ')}"`);
    expect(empId).not.toBe('');
    expect(rowText).toMatch(/In-?Use/i);

    // 4. Employee: My Assets; bell
    await F.signInWith(page, 'E2E_QA_EMPLOYEE', 'QA Auto employee');
    await openMenu(page, 'Asset Management', 'My Assets', '/app/assets');
    const mine = await F.mainText(page);
    const b = await F.bell(page);
    F.handOver(4, `own asset listed ${mine.includes(assetName)}; bell mentions asset ${/asset/i.test(b)}`);
    expect(mine).toContain(assetName);
    expect(b).not.toContain(assetName);

    // 5. Category counts; Reports › Asset Report
    await signIn(page, 'qaAdmin');
    await openMenu(page, 'Asset Management', 'Category', '/app/assets');
    const catRow = (await tableRows(page)).find((r) => r.includes(cat)) || '';
    const rep = await F.reportText(page, 'Asset Report', '/app/assets');
    F.handOver(5, `category row "${catRow}"; Asset Report lists asset ${rep.includes(assetName)}`);
    expect(catRow).toMatch(/\b1\b/);
    expect(rep).toContain(assetName);

    // 6. Start termination of the employee — stop before Submit
    await F.openEmployee(page, emp, 'Separation');
    await page.getByText(/Terminate/i).first().click().catch(() => {});
    await pause(page, 2000);
    const warn = await F.mainText(page);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /Cancel/i }).first().click().catch(() => {});
    F.handOver(6, `assigned-assets warning shown ${/asset/i.test(warn)} (Unverified — record; not submitted)`);
    expect(warn).toMatch(/Separation|Terminate/i);

    // 7. Asset Manager and Employee
    await F.signInWith(page, 'E2E_ASSET_MANAGER', 'Asset Manager role holder');
    const am = await F.sidebarText(page);
    await F.signInWith(page, 'E2E_QA_EMPLOYEE', 'QA Auto employee');
    const es = await F.sidebarText(page);
    F.handOver(7, `Asset Manager sidebar has View Assets ${/View Assets|Category|Vendors/.test(am)}; Employee sidebar has View Assets ${/View Assets|Vendors/.test(es)}`);
    expect(am).toMatch(/View Assets|Category|Vendors/);
    expect(es).not.toMatch(/Vendors/);
  });
});
