// ------------------------------------------------------------------
// E2E — Organization (part 1) › B1.1 / B1.2 module: menu, help texts, set-up chain
// (E2E-ORG-001…005), approved 29-Nov-2026 (E2E_Test_Cases_v0.1.md). Added, not yet run.
// Manual: UserManual/Manual/B01_Organization_Setup.md lines 1–1959.
//
// Writes only in the QA Auto organisation ('qaAdmin'), names "QA Auto … <stamp>".
// Read-only cases use the QA Auto Admin too (Owner = HR = Admin for now).
// ------------------------------------------------------------------
const {
  test, expect, expected, actual, signIn, openMenu, tableRows, needsYes,
  startToasts, toastTexts, fill, choose, clickAndRead, dialog, stamp,
} = require('../../utils/sanity');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { createInbox } = require('../../utils/tempMail');
const { OrganizationMenu, BranchPage, StructurePage, MasterListPage, JobTypePage, RolesPage } = require('../../pages/OrganizationSetupPages');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const ORG_ITEMS = [
  ['General Info', '/generalinfo'], ['Branch', '/branches'], ['Structure', '/structure'], ['Job Type', '/jobtypes'],
  ['Designation', '/designation'], ['Department', '/departments'], ['Working hours', '/workinghours'], ['Shifts', '/shiftpolicy'],
  ['Leave Policy', '/leavepolicy'], ['Weekend Policy', '/weekendpolicy'], ['Attendance Policy', '/attendancepolicy'],
  ['Holiday Policy', '/holidaypolicy'], ['Roles and Permissions', '/rolesandpermissions'], ['Tags', '/module'],
];

const HELP = {
  'General Info': "View and update your organization's basic details and settings",
  Branch: 'Manage branch offices and locations of your organization',
  Structure: "View and manage your organization's hierarchical structure and reporting relationships",
  'Job Type': 'Define and manage job types with ID format configurations',
  Designation: 'Manage employee designations and job titles',
  Department: 'Create and manage departments within your organization',
  'Working hours': 'Define and manage organization working hours and shift schedules',
};

/** Expands the Organization group and returns the item labels in sidebar order. */
async function orgMenuItems(page) {
  return new OrganizationMenu(page).items();
}

/** Text of the ⓘ tooltip beside the page title (hover first, click as fallback). */
async function helpText(page) {
  return new OrganizationMenu(page).helpText();
}

test.describe('E2E › Organization › Module, help texts and set-up chain', () => {

  test('E2E-ORG-001 Organization menu: 14 items, order, labels and routes @e2e @org-general @prod-safe', async ({ page }) => {
    expected('14 items in order General Info … Tags with their routes; Shifts opens a page titled "Shift"; Attendance Policy between Weekend and Holiday Policy; no "Modules" screen; no 404 "Oops" page.');
    await signIn(page, 'qaAdmin');
    // 1–2. Expand Organization and note the items
    const items = await orgMenuItems(page);
    const labels = items.map(([l]) => l);
    // 3. Open each item: route and title
    const visits = [];
    for (const [label, route] of ORG_ITEMS) {
      await openMenu(page, 'Organization', label, `/app/organization${route}`);
      const url = page.url();
      const menu = new OrganizationMenu(page);
      const oops = await menu.oops.isVisible().catch(() => false);
      const title = (await menu.pageTitle.innerText().catch(() => '')).trim();
      visits.push({ label, route, url, oops, title });
    }
    actual(`Menu: ${labels.join(' | ')}. Visits: ${visits.map((v) => `${v.label} → ${v.url.replace(/^https?:\/\/[^/]+/, '')} "${v.title}"${v.oops ? ' OOPS' : ''}`).join('; ')}.`);
    expect(labels).toEqual(ORG_ITEMS.map(([l]) => l));
    expect(labels.some((l) => /^Modules$/i.test(l)), 'no separate Modules screen').toBe(false);
    for (const v of visits) {
      expect(v.url, `${v.label} route`).toContain(`/app/organization${v.route}`);
      expect(v.oops, `${v.label} opens without 404`).toBe(false);
    }
    expect(visits.find((v) => v.label === 'Shifts').title).toMatch(/^Shift$/i);
  });

  test('E2E-ORG-002 Help text on each part-A page title @e2e @org-general @prod-safe', async ({ page }) => {
    expected('Exact ⓘ texts on General Info, Branch, Structure (plus expand icon), Job Type, Designation, Department, Working hours.');
    await signIn(page, 'qaAdmin');
    const seen = {};
    for (const [label, route] of ORG_ITEMS.slice(0, 7)) {
      // 1. Open the page; 2. hover / click the ⓘ
      await openMenu(page, 'Organization', label, `/app/organization${route}`);
      seen[label] = await helpText(page);
    }
    actual(Object.entries(seen).map(([k, v]) => `${k}: "${v || 'none'}"`).join('; '));
    for (const [label, text] of Object.entries(HELP)) expect(seen[label], `${label} help text`).toContain(text);
  });

  test('E2E-ORG-003 Permission groups for the Organization pages (catalogue only) @e2e @org-roles @prod-safe', async ({ page }) => {
    expected('Groups General Info (View, Edit, Add, Delete), Branches (Edit, Add, View, Delete), Structure (View Structure), Job Types (Edit, Delete, Add, View), Designation and Department (View, Add, Edit, Delete); no group for Working hours, Tags or Attendance Policy. Nothing changed.');
    await signIn(page, 'qaAdmin');
    // 1. Roles and Permissions; 2. open the Admin role's permission list (read only)
    const roles = new RolesPage(page);
    await roles.navigate();
    await roles.anyRow(/^\s*Admin\b/i).click().catch(() => {});
    await page.getByText(/Admin/i).first().click().catch(() => {});
    await pause(page, 3000);
    const text = (await roles.main.innerText()).replace(/\s+/g, ' ');
    // 3. Look for the groups
    const groups = ['General Info', 'Branches', 'Structure', 'Job Types', 'Designation', 'Department'];
    const missing = groups.filter((g) => !text.includes(g));
    const unexpected = ['Working hours', 'Tags', 'Attendance Policy'].filter((g) => new RegExp(`\\b${g}\\b`, 'i').test(text));
    await page.keyboard.press('Escape').catch(() => {});
    actual(`Groups missing: ${missing.join(', ') || 'none'}; groups that should not exist but do: ${unexpected.join(', ') || 'none'}; View Structure shown: ${/View Structure/i.test(text)}. Nothing saved.`);
    expect(missing).toEqual([]);
    expect(text).toMatch(/View Structure/i);
    expect(unexpected).toEqual([]);
  });

  test('E2E-ORG-004 Configuration is per organisation @e2e @org-branch', async ({ page }) => {
    const user = process.env.E2E_SECOND_ORG_USER; const pass = process.env.E2E_SECOND_ORG_PASSWORD;
    test.skip(!user || !pass, 'Test data: needs a second test organisation login (E2E_SECOND_ORG_USER / E2E_SECOND_ORG_PASSWORD).');
    expected('"QA Auto Branch PerOrg" is not listed or offered in the other organisation; each organisation keeps its own masters (ORG-BR-085).');
    // 1. Create the branch in QA Auto
    await signIn(page, 'qaAdmin');
    const br = new BranchPage(page);
    await br.navigate();
    const name = `QA Auto Branch PerOrg ${stamp()}`;
    await br.openAddForm();
    const d = dialog(page);
    await fill(d, /Branch Name/i, name); await fill(d, /Address/i, 'QA Auto Street 1');
    await choose(d, /Time Zone/i); await choose(d, /Country/i, 'India').catch(() => choose(d, /Country/i));
    await fill(d, /Contact/i, '9000000001'); await fill(d, /City/i, 'QA Auto City'); await fill(d, /State/i, 'QA Auto State');
    const add = await clickAndRead(d, /^Add$/i);
    test.info().annotations.push({ type: 'Created data', description: `Branch ${name} in QA Auto` });
    // 2. Switch to the other test organisation
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }); await page.context().clearCookies();
    const login = new LoginPage(page); await login.open(); await login.login(user, pass);
    await new DashboardPage(page).waitUntilLoaded();
    // 3. Branch list and pickers
    await br.navigate();
    await pause(page, 3000);
    const listed = (await tableRows(page)).some((r) => r.includes(name));
    const form = new AddEmployeePage(page); await form.open();
    const offered = (await form.options('Branch').catch(() => [])).some((o) => o.includes(name));
    // 4. Structure opens
    const st = new StructurePage(page);
    await st.navigate();
    const structure = (await st.main.innerText()).includes(name);
    actual(`Add in QA Auto: "${add}". Other org: listed ${listed}, offered on Add Employee ${offered}, on Structure ${structure}.`);
    expect(add).toMatch(/Branch Added Successfully/i);
    expect(listed).toBe(false);
    expect(offered).toBe(false);
  });

  test('E2E-ORG-005 Recommended set-up chain from Branch to first employee @e2e @org-workinghours', async ({ page, browser }) => {
    needsYes('E2E-ORG-005', 'creating an employee (welcome mail)');
    expected('Without a Working hour the employee cannot be saved (Working hour mandatory, ORG-BR-033); after adding "QA Auto WH Chain" the employee saves with ID QC-002-X style and each master shows No Of Employees 1.');
    await signIn(page, 'qaAdmin');
    const s = stamp();
    const names = { branch: `QA Auto Branch Chain ${s}`, jt: `QA Auto JT Chain ${s}`, desig: `QA Auto Chain ${s}`, dept: `QA Auto Chain ${s}`, wh: `QA Auto WH Chain ${s}` };
    const msgs = [];
    // 1. Branch
    const br = new BranchPage(page);
    await br.navigate();
    await br.openAddForm();
    let d = dialog(page);
    await fill(d, /Branch Name/i, names.branch); await fill(d, /Address/i, 'QA Auto Street 1');
    await choose(d, /Time Zone/i); await choose(d, /Country/i, 'India').catch(() => choose(d, /Country/i));
    await fill(d, /Contact/i, '9000000002'); await fill(d, /City/i, 'QA Auto City'); await fill(d, /State/i, 'QA Auto State');
    msgs.push(await clickAndRead(d, /^Add$/i));
    // 2. Job type QC / 001
    const jt = new JobTypePage(page);
    await jt.navigate('/app/organization/jobtypes');
    await jt.openAddForm();
    d = dialog(page);
    await fill(d, /Job Type/i, names.jt); await fill(d, /Description/i, 'QA Auto');
    await fill(d, /Prefix/i, 'QC'); await fill(d, /Format/i, '001');
    msgs.push(await clickAndRead(d, /^Add$/i));
    // 3. Designation and department
    for (const [item, url, n] of [['Designation', '/designation', names.desig], ['Department', '/departments', names.dept]]) {
      const ml = new MasterListPage(page, item);
      await ml.navigate(`/app/organization${url}`);
      await ml.openAddForm();
      d = dialog(page);
      await fill(d, new RegExp(`^${item}`, 'i'), n); await fill(d, /Description/i, 'QA Auto');
      msgs.push(await clickAndRead(d, /^Add$/i));
    }
    test.info().annotations.push({ type: 'Created data', description: `Branch, job type, designation, department "${s}" chain in QA Auto` });
    const ctx = await browser.newContext();
    try {
      const inbox = await createInbox(ctx);
      // 4. Add Employee without a working hour of its own (the WH list may hold other WHs: record)
      const form = new AddEmployeePage(page);
      await form.open();
      const whOptions = await form.options('Working hour').catch(() => []);
      await form.choose('Job Type', names.jt);
      const id = await form.acceptAutoGeneratedId().catch(() => '');
      await form.choose('Title', 'Ms.').catch(() => {});
      await form.firstName.fill('QA Auto'); await form.lastName.fill(`Chain One ${s}`); await form.workEmail.fill(inbox.address);
      await form.choose('Branch', names.branch); await form.choose('Designation', names.desig); await form.choose('Department', names.dept);
      await form.pickDate('Date of Join', { day: new Date().getDate() });
      await form.pickDate('Confirmation Date', { monthsAhead: 3, day: 15 });
      await form.tickSupervisorNotApplicable(); await form.choose('Work Permit', 'Not Required').catch(() => {});
      let mark = await startToasts(page);
      await form.save();
      const without = await toastTexts(page, mark, 15_000);
      const stillOnForm = /addemployee/.test(page.url());
      // 5. Working hour 09:00–17:00
      const tab = await page.context().newPage();
      await tab.goto('/app/organization/workinghours', { waitUntil: 'domcontentloaded' });
      await tab.getByRole('button', { name: /Add Working/i }).first().click({ timeout: 120_000 });
      const w = dialog(tab);
      await fill(w, /Name/i, names.wh);
      for (const [n, [h, ap]] of [[0, ['09', /^am$/i]], [1, ['05', /^pm$/i]]]) {
        await w.getByPlaceholder('Pick a Time').nth(n).click();
        const lists = w.locator('ul:visible');
        await lists.nth(0).locator('li', { hasText: new RegExp(`^${h}$`) }).first().click();
        await lists.nth(1).locator('li', { hasText: /^00$/ }).first().click();
        await lists.nth(2).locator('li', { hasText: ap }).first().click();
        await w.locator('label').first().click();
      }
      msgs.push(await clickAndRead(w, /^(Submit|Add|Save)$/i));
      await tab.close();
      // 6. Save the employee with all four records
      await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
      await form.open();
      await form.choose('Job Type', names.jt);
      const id2 = await form.acceptAutoGeneratedId();
      await form.choose('Title', 'Ms.').catch(() => {});
      await form.firstName.fill('QA Auto'); await form.lastName.fill(`Chain One ${s}`); await form.workEmail.fill(inbox.address);
      await form.choose('Branch', names.branch); await form.choose('Designation', names.desig); await form.choose('Department', names.dept);
      await form.choose('Working hour', `${names.wh} (09:00 AM to 05:00 PM)`).catch(() => form.chooseFirst('Working hour'));
      await form.pickDate('Date of Join', { day: new Date().getDate() });
      await form.pickDate('Confirmation Date', { monthsAhead: 3, day: 15 });
      await form.tickSupervisorNotApplicable(); await form.choose('Work Permit', 'Not Required').catch(() => {});
      mark = await startToasts(page);
      await form.save();
      const saved = await toastTexts(page, mark, 120_000, /Added Successfully|exists|error|required/i);
      test.info().annotations.push({ type: 'Created data', description: `Employee QA Auto Chain One ${s} (${id2}) and WH ${names.wh} in QA Auto` });
      // Counts on each master list
      const counts = {};
      for (const [item, url, n] of [['Branch', '/branches', names.branch], ['Job Type', '/jobtypes', names.jt], ['Designation', '/designation', names.desig], ['Department', '/departments', names.dept], ['Working hours', '/workinghours', names.wh]]) {
        await openMenu(page, 'Organization', item, `/app/organization${url}`);
        await pause(page, 2500);
        counts[item] = ((await tableRows(page)).find((r) => r.includes(n)) || '').match(/(\d+)\s*$/)?.[1] || '?';
      }
      actual(`Masters: ${msgs.join(' / ')}. WH options before: ${whOptions.length}. Save without own WH: "${without || 'none'}", still on form ${stillOnForm} (ID popup ${id || 'none'}). Save with all: "${saved}", ID ${id2}. Counts: ${JSON.stringify(counts)}.`);
      expect(stillOnForm, 'employee not saved without a working hour').toBe(true);
      expect(saved).toMatch(/Added Successfully/i);
      expect(id2).toMatch(/^QC-002/);
      for (const [k, v] of Object.entries(counts)) expect(v, `${k} No Of Employees`).toBe('1');
    } finally { await ctx.close(); }
  });
});
