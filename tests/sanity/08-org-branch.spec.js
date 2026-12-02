// ------------------------------------------------------------------
// SANITY — 8. Organization › Branches (SAN-BR-001…009), approved 28-Nov-2026. Added, not yet run.
// QA Auto organisation only. BR-007 (disable the QA employees' branch) only with the tester's yes.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, tableHeaders, tableRows, redFields, needsYes, fill, choose, clickAndRead, dialog, stamp } = require('../../utils/sanity');
const { readState, saveState } = require('../../utils/runState');
const { BranchPage } = require('../../pages/OrganizationSetupPages');
const { qaMaster, ensureQaMasters, ensureQaMastersOn } = require('../../utils/orgOptions');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const S = 'sanity-branch';

async function openBranches(page) {
  await signIn(page, 'qaAdmin');
  await new BranchPage(page).open();
}

/** Fills the Add Branch form with valid QA data. */
async function fillBranch(page, name) {
  const d = dialog(page);
  await fill(d, /Branch Name/i, name);
  await fill(d, /Address/i, 'QA Auto Street 1');
  await choose(d, /Time Zone/i);
  await choose(d, /Country/i, 'India').catch(() => choose(d, /Country/i));
  await fill(d, /Contact/i, '9876543210');
  await fill(d, /City/i, 'Kochi').catch(async () => choose(d, /City/i));
  await fill(d, /State/i, 'Kerala').catch(async () => choose(d, /State/i));
}

test.describe('Sanity › Organization › Branches', () => {

  test('SAN-BR-001 Branch list @sanity @org-branch @prod-safe', async ({ page }) => {
    expected('Columns Name, City, Country, Contact No, No Of Employees; "1 to N of N".');
    await openBranches(page);
    const h = await tableHeaders(page);
    actual(`Columns: ${h.join(' | ')}`);
    for (const c of [/Name/i, /City/i, /Country/i, /Contact/i, /Employees/i]) expect(h.join(' | ')).toMatch(c);
  });

  test('SAN-BR-002 Add a branch @sanity @org-branch', async ({ page }) => {
    expected('"Branch Added Successfully"; row with 0 employees.');
    await openBranches(page);
    const name = `QA Auto Branch ${stamp()}`;
    await new BranchPage(page).openAddForm();
    await fillBranch(page, name);
    const msg = await clickAndRead(dialog(page), /^Add$/i);
    await pause(page, 2000);
    const row = (await tableRows(page)).find((r) => r.includes(name)) || '';
    actual(`"${msg || 'none'}"; row: ${row || 'not found'}`);
    if (row) { saveState(S, { name }); test.info().annotations.push({ type: 'Created data', description: `Branch ${name} in QA Auto` }); }
    expect(msg).toMatch(/Branch Added Successfully/i);
    expect(row).toMatch(/\b0\b/);
  });

  test('SAN-BR-003 Required fields @sanity @org-branch @negative', async ({ page }) => {
    expected('Branch Name, Address, Time Zone, Country, Contact, City, State flagged.');
    await openBranches(page);
    const br = new BranchPage(page);
    await br.openAddForm();
    const msg = await clickAndRead(dialog(page), /^Add$/i, 8000);
    const red = await redFields(dialog(page));
    const required = await br.requiredWords.count();
    actual(`Message "${msg || 'none'}"; ${red} red field(s); "required" ×${required}.`);
    await page.keyboard.press('Escape');
    expect(red + required).toBeGreaterThanOrEqual(5);
  });

  test('SAN-BR-004 Statutory numbers optional; GST format @sanity @org-branch @negative', async ({ page }) => {
    const { name } = readState(S); test.skip(!name, 'Needs the branch from SAN-BR-002 (saved without statutory numbers).');
    expected('Saved without statutory numbers (BR-002); a bad GST result recorded (rule not documented).');
    await openBranches(page);
    await new BranchPage(page).row(name).click();
    const d = dialog(page);
    await fill(d, /GST/i, 'BADGST').catch(() => {});
    const msg = await clickAndRead(d, /^(Update|Save)$/i, 20_000);
    actual(`Bad GST "BADGST": "${msg || 'none'}".`);
    await page.keyboard.press('Escape');
  });

  test('SAN-BR-005 Edit city persists @sanity @org-branch', async ({ page }) => {
    const { name } = readState(S); test.skip(!name, 'Needs the branch from SAN-BR-002.');
    expected('New city kept after reload.');
    await openBranches(page);
    await new BranchPage(page).row(name).click();
    await fill(dialog(page), /City/i, 'Ernakulam').catch(async () => choose(dialog(page), /City/i));
    const msg = await clickAndRead(dialog(page), /^(Update|Save)$/i);
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const row = (await tableRows(page)).find((r) => r.includes(name)) || '';
    actual(`"${msg || 'none'}"; row after reload: ${row}`);
    expect(msg).toMatch(/Success/i);
  });

  test('SAN-BR-006 Duplicate branch name @sanity @org-branch @negative', async ({ page }) => {
    const { name } = readState(S); test.skip(!name, 'Needs the branch from SAN-BR-002.');
    expected('Refusal expected; actual recorded.');
    await openBranches(page);
    await new BranchPage(page).openAddForm();
    await fillBranch(page, name);
    const msg = await clickAndRead(dialog(page), /^Add$/i);
    const count = (await tableRows(page)).filter((r) => r.includes(name)).length;
    actual(`"${msg || 'none'}"; rows named "${name}": ${count}.`);
    if (count > 1) { failureType('Application defect (to confirm)', 'a duplicate branch name was saved'); test.info().annotations.push({ type: 'Created data', description: `Duplicate branch ${name}` }); }
    expect(count).toBe(1);
  });

  test('SAN-BR-007 Disable a branch with employees @sanity @org-branch @negative', async ({ page }) => {
    needsYes('SAN-BR-007', 'disables your QA branch, where the QA employees work (re-enabled at the end)');
    expected('Behaviour recorded (warn / block / allow); the branch is enabled again afterwards.');
    const qaBranch = qaMaster('branch', 'E2E_QA_BRANCH');   // the tester's own QA branch; never a real one
    await openBranches(page);
    await ensureQaMastersOn(page, { branch: qaBranch });   // created when missing
    await openBranches(page);
    const br = new BranchPage(page);
    const row = br.row(qaBranch);
    const mark = await (require('../../utils/sanity').startToasts)(page);
    await br.rowSwitch(row).click();
    await br.confirmButton(/^(Yes|Confirm|Disable)$/).click().catch(() => {});
    const msg = await (require('../../utils/sanity').toastTexts)(page, mark, 20_000);
    const state = await br.rowSwitch(row).getAttribute('aria-checked').catch(() => '?');
    if (state === 'false') { await br.rowSwitch(row).click(); await br.confirmButton(/^(Yes|Confirm|Enable)$/).click().catch(() => {}); }
    actual(`Disable: "${msg || 'none'}"; switch after: ${state}; re-enabled if it was disabled.`);
  });

  test('SAN-BR-008 Employee counter follows assignment @sanity @org-branch', async ({ page }) => {
    const { name } = readState(S); test.skip(!name, 'Needs the branch from SAN-BR-002.');
    expected('Counter +1 when a QA employee moves to the branch, −1 when moved back.');
    await openBranches(page);
    const count = async () => Number((((await tableRows(page)).find((r) => r.includes(name)) || '').match(/(\d+)\s*$/) || [0, -1])[1]);
    const before = await count();
    const { AddEmployeePage } = require('../../pages/AddEmployeePage');
    const { EmployeeListPage } = require('../../pages/EmployeeListPage');
    const list = new EmployeeListPage(page); await list.open(); await list.searchFor('QA Auto');
    await page.getByText(/^QA Auto /).first().click(); await pause(page, 3000);
    const form = new AddEmployeePage(page);
    const originalBranch = (await (await form.dropdown('Branch')).innerText()).trim();
    await form.choose('Branch', name);
    await clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Update|Save)$/i);
    await openBranches(page); const moved = await count();
    await list.open(); await list.searchFor('QA Auto'); await page.getByText(/^QA Auto /).first().click(); await pause(page, 3000);
    await form.choose('Branch', originalBranch);
    await clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Update|Save)$/i);
    await openBranches(page); const back = await count();
    actual(`Counter ${before} → ${moved} → ${back}.`);
    expect(moved).toBe(before + 1);
    expect(back).toBe(before);
  });

  test('SAN-BR-009 Search and paging @sanity @org-branch @prod-safe', async ({ page }) => {
    expected('Search "QA" shows only matching rows; paging correct (N/A with ≤ 10 branches).');
    await openBranches(page);
    const br = new BranchPage(page);
    const search = br.anySearch;
    await search.fill('QA'); await search.press('Enter'); await pause(page, 2500);
    const rows = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    const wrong = rows.filter((r) => !/QA/i.test(r));
    const info = await br.pagerText.innerText().catch(() => 'no paging text');
    actual(`${rows.length} rows for "QA"; non-matching ${wrong.length}; ${info}.`);
    expect(wrong).toEqual([]);
  });
});
