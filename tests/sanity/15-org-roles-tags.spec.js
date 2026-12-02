// ------------------------------------------------------------------
// SANITY — 15. Organization › Roles & Permissions / Tags (SAN-RP-001…006), approved 28-Nov-2026.
// Added, not yet run. QA Auto organisation only. RP-004 needs a QA employee login and the tester's yes.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, seeTexts, tableHeaders, tableRows, needsYes, fill, clickAndRead, dialog, stamp } = require('../../utils/sanity');
const { readState, saveState } = require('../../utils/runState');
const { RolesPage, TagsPage } = require('../../pages/OrganizationSetupPages');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const S = 'sanity-roles';

async function openRoles(page) {
  await signIn(page, 'qaAdmin');
  const rp = new RolesPage(page);
  await rp.open();
  return rp;
}

/** Opens View Permissions for a role and returns the number of ticked boxes. */
async function tickedFor(page, role) {
  const rp = new RolesPage(page);
  await rp.viewPermissionsOf(rp.roleRow(role)).click();
  await pause(page, 2000);
  const n = await rp.tickedBoxes.count();
  await rp.drawerClose.click().catch(() => page.keyboard.press('Escape'));
  await page.waitForTimeout(800);
  return n;
}

test.describe('Sanity › Organization › Roles & Tags', () => {

  test('SAN-RP-001 Roles list @sanity @org-roles-tags @prod-safe', async ({ page }) => {
    expected('Seeded roles (N84: Admin, Employee, Reporting Manager, Project Lead, Candidate, Owner, Recruiter, HR) with Status and View Permissions; Add Role. Count recorded.');
    await openRoles(page);
    const rows = await tableRows(page);
    const names = rows.map((r) => r.split(' ')[0]);
    const seeded = ['Admin', 'Employee', 'Reporting Manager', 'Project Lead', 'Candidate', 'Owner', 'Recruiter', 'HR'];
    const missing = seeded.filter((s) => !rows.some((r) => r.startsWith(s)));
    actual(`${rows.length} roles; missing seeded roles: ${missing.join(', ') || 'none'}.`);
    expect(missing).toEqual([]);
  });

  test('SAN-RP-002 Permission drawer is consistent between opens @sanity @org-roles-tags @prod-safe', async ({ page }) => {
    expected('Ticked counts identical for Admin on 1st and 3rd open (known defect N1: they differ) — counts recorded.');
    await openRoles(page);
    const a1 = await tickedFor(page, 'Admin');
    const c = await tickedFor(page, 'Candidate');
    const a2 = await tickedFor(page, 'Admin');
    actual(`Admin ${a1} → Candidate ${c} → Admin ${a2} ticked.`);
    if (a1 !== a2) failureType('Known defect', 'N1 permission drawer ticks inconsistent between opens — still present');
    expect(a2).toBe(a1);
  });

  test('SAN-RP-003 Add a custom role @sanity @org-roles-tags', async ({ page }) => {
    expected('Role listed Enabled; offered on Add Employee › Roles.');
    const rp = await openRoles(page);
    const name = `QA Auto Role ${stamp()}`;
    await rp.addButton.click();
    const d = dialog(page);
    await fill(d, /Role Name|^Name/i, name); await fill(d, /Description/i, 'QA auto sanity').catch(() => {});
    const msg = await clickAndRead(d, /^(Add|Save|Create)$/i);
    const listed = (await tableRows(page)).some((r) => r.includes(name));
    const { AddEmployeePage } = require('../../pages/AddEmployeePage');
    const form = new AddEmployeePage(page); await form.open();
    const offered = (await form.options('Roles').catch(() => [])).includes(name);
    actual(`"${msg || 'none'}"; listed ${listed}; offered on Add Employee ${offered}.`);
    if (listed) { saveState(S, { role: name }); test.info().annotations.push({ type: 'Created data', description: `Role ${name}` }); }
    expect(listed).toBe(true);
    expect(offered).toBe(true);
  });

  test('SAN-RP-004 Permission change takes effect @sanity @org-roles-tags', async ({ page }) => {
    needsYes('SAN-RP-004', 'needs a QA employee login in QA Auto (password pasted by the tester: QA_ROLE_USER / QA_ROLE_PASSWORD)');
    test.skip(!process.env.QA_ROLE_USER || !process.env.QA_ROLE_PASSWORD, 'Test-data issue: QA_ROLE_USER / QA_ROLE_PASSWORD not set.');
    const { role } = readState(S); test.skip(!role, 'Needs the role from SAN-RP-003 assigned to that employee.');
    expected('After unticking "View Leave Report" for the role, its member cannot open the Leave Report.');
    const rp = await openRoles(page);
    await rp.viewPermissionsOf(rp.row(role)).click();
    const d = dialog(page);
    await rp.permissionTick(/View Leave Report/i).click();
    await clickAndRead(d, /^(Save|Update)$/i);
    const { LoginPage } = require('../../pages/LoginPage');
    await page.evaluate(() => localStorage.clear()); await page.context().clearCookies();
    const login = new LoginPage(page); await login.open(); await login.login(process.env.QA_ROLE_USER, process.env.QA_ROLE_PASSWORD);
    await pause(page, 5000);
    await page.goto('/app/reports/leavereport', { waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const denied = await page.getByText(/denied|not authori|Oops|permission/i).count() || !/leavereport/.test(page.url());
    actual(`Leave Report for the role member: ${denied ? 'denied/hidden' : 'OPEN'}.`);
    expect(!!denied).toBe(true);
  });

  test('SAN-RP-005 Tags page @sanity @org-roles-tags @prod-safe', async ({ page }) => {
    expected('/app/organization/module; columns Name, Description, Code; Add Tag. Direct /app/organization/tags = 404 (DEF-05).');
    await signIn(page, 'qaAdmin');
    await new TagsPage(page).navigate();
    const url = page.url(); const h = await tableHeaders(page);
    await page.goto('/app/organization/tags', { waitUntil: 'domcontentloaded' }); await pause(page, 3000);
    const direct404 = await page.getByText(/Oops|404|doesn't exist/i).count();
    actual(`Tags at ${new URL(url).pathname}; columns ${h.join(' | ')}; direct /tags shows 404: ${direct404 ? 'yes (DEF-05 still present)' : 'no (fixed?)'}.`);
    expect(url).toMatch(/organization\/module/);
    for (const c of [/Name/i, /Description/i, /Code/i]) expect(h.join(' | ')).toMatch(c);
  });

  test('SAN-RP-006 Add a tag and attach it to an employee @sanity @org-roles-tags', async ({ page }) => {
    expected('Tag listed; chip on the QA employee kept after saving.');
    await signIn(page, 'qaAdmin');
    const tags = new TagsPage(page);
    await tags.navigate();
    const name = `QA Auto Tag ${stamp()}`;
    await tags.addButtonLoose.click();
    const d = dialog(page);
    await fill(d, /^Name|Tag Name/i, name); await fill(d, /Description/i, 'QA auto').catch(() => {}); await fill(d, /Code/i, name.slice(-4)).catch(() => {});
    const msg = await clickAndRead(d, /^(Add|Save|Create)$/i);
    test.info().annotations.push({ type: 'Created data', description: `Tag ${name}` });
    const { EmployeeListPage } = require('../../pages/EmployeeListPage');
    const list = new EmployeeListPage(page); await list.open(); await list.searchFor('QA Auto');
    await page.getByText(/^QA Auto /).first().click(); await pause(page, 3000);
    await page.getByText('Tags').first().locator('xpath=following::*[@role="combobox"][1]').click();
    await page.locator('[cmdk-item], [role=option]').filter({ hasText: name }).first().click();
    await page.keyboard.press('Escape');
    await clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Update|Save)$/i);
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const chip = await page.getByText(name).count();
    actual(`"${msg || 'none'}"; chip on employee after reload: ${chip ? 'yes' : 'NO'}.`);
    expect(chip).toBeGreaterThan(0);
  });
});
