// ------------------------------------------------------------------
// REGRESSION — 15. Organization › Roles & Permissions / Tags (REG-RP-001…012), approved 28-Nov-2026.
// Source: Regression_Test_Cases_v0.1.md § 15 (parts A + B). Added, not yet run.
// QA Auto organisation only (qaAdmin). Roles and tags created here use "QA Auto …" names.
// Cases that log in as a QA employee need QA_ROLE_USER / QA_ROLE_PASSWORD (pasted by the tester
// for a QA Auto test employee); without them they are skipped as a test-data issue.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, tableHeaders, tableRows, needsYes, startToasts, toastTexts, fill, clickAndRead, dialog, stamp } = require('../../utils/sanity');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { LoginPage } = require('../../pages/LoginPage');
const { RolesPage, TagsPage, OrganizationMenu } = require('../../pages/OrganizationSetupPages');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

// ---------------- helpers for this file ----------------

async function openRoles(page, { login = true } = {}) {
  if (login) await signIn(page, 'qaAdmin');
  await new RolesPage(page).open();
}

async function openTags(page, { login = true } = {}) {
  if (login) await signIn(page, 'qaAdmin');
  await new TagsPage(page).navigate();
  await pause(page, 2000);
}

const roleRow = (page, role) => new RolesPage(page).roleRow(role);

/** Opens View Permissions for a role; returns { ticked, text } and closes the drawer. */
async function readDrawer(page, role) {
  const rp = new RolesPage(page);
  await rp.viewPermissionsOf(roleRow(page, role)).click();
  const d = dialog(page); await pause(page, 2000);
  const ticked = await rp.tickedBoxes.count();
  const text = (await d.innerText().catch(() => '')).replace(/\s+/g, ' ');
  await rp.drawerClose.click().catch(() => page.keyboard.press('Escape'));
  await page.waitForTimeout(800);
  return { ticked, text };
}

/** Adds a role with the given name; returns the toast text. */
async function addRole(page, name) {
  await new RolesPage(page).addButton.click();
  const d = dialog(page);
  await fill(d, /Role Name|^Name/i, name);
  await fill(d, /Description/i, 'QA auto regression').catch(() => {});
  const msg = await clickAndRead(d, /^(Add|Save|Create)$/i, 30_000);
  await page.keyboard.press('Escape').catch(() => {});
  return msg;
}

/** Adds a tag; returns the toast text. */
async function addTag(page, name) {
  await new TagsPage(page).addButtonLoose.click();
  const d = dialog(page);
  await fill(d, /^Name|Tag Name/i, name);
  await fill(d, /Description/i, 'QA auto regression').catch(() => {});
  await fill(d, /Code/i, name.slice(-4)).catch(() => {});
  const msg = await clickAndRead(d, /^(Add|Save|Create)$/i, 30_000);
  await page.keyboard.press('Escape').catch(() => {});
  return msg;
}

/** Name of a QA employee in QA Auto; skips the test when none exists. */
async function qaEmployeeName(page) {
  const list = new EmployeeListPage(page);
  await list.open(); await list.searchFor('QA Auto');
  const names = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(/^QA Auto\s/).allInnerTexts()).map((s) => s.trim());
  test.skip(!names.length, 'Test data: no QA Auto employee exists yet (run Sanity › Employee first).');
  return names[0];
}

async function openEmployee(page, name) {
  const list = new EmployeeListPage(page);
  await list.open(); await list.searchFor(name);
  await list.openProfile(name);
  await pause(page, 3000);
}

/** Adds (or removes, when already chosen) an option in a multi-select under a label on the profile, then Update. */
async function toggleProfileOption(page, label, option) {
  await page.getByText(label, { exact: true }).first().locator('xpath=following::*[@role="combobox"][1]').click();
  await page.locator('[cmdk-item], [role=option]').filter({ hasText: option }).first().click();
  await page.keyboard.press('Escape');
  return clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Update|Save)$/i);
}

/** Logs in as the QA role employee (QA_ROLE_USER / QA_ROLE_PASSWORD). */
async function signInRoleUser(page) {
  test.skip(!process.env.QA_ROLE_USER || !process.env.QA_ROLE_PASSWORD, 'Test data: QA_ROLE_USER / QA_ROLE_PASSWORD (QA Auto test employee) not set.');
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {});
  await page.context().clearCookies();
  const login = new LoginPage(page);
  await login.open();
  await login.login(process.env.QA_ROLE_USER, process.env.QA_ROLE_PASSWORD);
  await pause(page, 6000);
}

/** Visits a route; true when it is blocked (redirected, denied or 404). */
async function blocked(page, route) {
  await page.goto(route, { waitUntil: 'domcontentloaded' }); await pause(page, 4000);
  return !page.url().includes(route) || await page.getByText(/denied|not authori|Oops|permission|doesn't exist|404/i).count() > 0;
}

test.describe('Regression › Organization › Roles & Tags', () => {
  test.slow();

  // ---------------- A. Functional regression ----------------

  test('REG-RP-001 Role membership visible @regression @org-roles-tags @prod-safe', async ({ page }) => {
    expected('The role drawer lists members, and they match the employees holding that role.');
    await openRoles(page);
    const { text } = await readDrawer(page, 'Admin');
    const hasMembers = /Members|Employees|Assigned/i.test(text);
    actual(`Admin drawer mentions members: ${hasMembers}. Drawer start: ${text.slice(0, 160)}`);
    expect(hasMembers).toBe(true);
  });

  test('REG-RP-002 Supervisor = Reporting Manager vocabulary consistent @regression @org-roles-tags @prod-safe', async ({ page }) => {
    expected('Employee form, Leave approval and Roles & Permissions use the same meaning for Supervisor / Reporting Manager (wording recorded).');
    await signIn(page, 'qaAdmin');
    const form = new AddEmployeePage(page); await form.open();
    const formText = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText();
    const onForm = (formText.match(/Supervisor|Reporting Manager/gi) || []).map((s) => s.toLowerCase());
    await page.goto('/app/leave/leavestatus', { waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const leaveText = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText();
    const onLeave = (leaveText.match(/Supervisor|Reporting Manager|Approver/gi) || []).map((s) => s.toLowerCase());
    await openRoles(page, { login: false });
    const onRoles = (await tableRows(page)).filter((r) => /Supervisor|Reporting Manager/i.test(r)).map((r) => r.split(' ').slice(0, 2).join(' '));
    actual(`Employee form: ${[...new Set(onForm)].join(', ') || 'none'}; Leave Status: ${[...new Set(onLeave)].join(', ') || 'none'}; Roles: ${onRoles.join(', ') || 'none'}.`);
    test.info().annotations.push({ type: 'Note', description: 'Wording mismatches are recorded for the tester (N1), not failed.' });
    expect(onForm.length + onRoles.length).toBeGreaterThan(0);
  });

  test('REG-RP-003 Removed permission blocks menu and URL @regression @org-roles-tags', async ({ page }) => {
    needsYes('REG-RP-003', 'custom QA role without Shifts is assigned to a QA employee and that employee logs in (TC-PRM-024, tester yes)');
    expected('Shifts menu hidden; Shifts route blocked; Check-In still works for that employee.');
    test.skip(!process.env.QA_ROLE_USER || !process.env.QA_ROLE_NAME, 'Test data: QA_ROLE_USER / QA_ROLE_PASSWORD / QA_ROLE_NAME (QA Auto test employee login and display name) not set.');
    await openRoles(page);
    const role = `QA Auto NoShift ${stamp()}`;
    await addRole(page, role);
    const rp = new RolesPage(page);
    await rp.viewPermissionsOf(roleRow(page, role)).click();
    const d = dialog(page);
    for (const box of await rp.permissionTexts(/Shift/i).all()) {
      const tick = rp.tickBefore(box);
      if (await tick.getAttribute('aria-checked').catch(() => null) === 'true' || await tick.isChecked().catch(() => false)) await tick.click();
    }
    await clickAndRead(d, /^(Save|Update)$/i);
    await openEmployee(page, process.env.QA_ROLE_NAME);
    const assigned = await toggleProfileOption(page, 'Roles', role);
    test.info().annotations.push({ type: 'Created data', description: `Role ${role} (no Shifts) assigned to ${process.env.QA_ROLE_NAME}: "${assigned || 'none'}"` });
    await signInRoleUser(page);
    const menu = await page.locator('nav, aside').first().getByText(/^Shifts?$/i).count();
    const route = await blocked(page, '/app/shift/shiftlist');
    await page.goto('/app/attendance/checkin', { waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const checkIn = await page.getByRole('button', { name: /Check.?In|Check.?Out/i }).count();
    actual(`Shifts in menu: ${menu > 0}; Shifts route blocked: ${route}; Check-In button present: ${checkIn > 0}.`);
    expect(menu).toBe(0);
    expect(route).toBe(true);
    expect(checkIn).toBeGreaterThan(0);
  });

  test('REG-RP-004 Permission edit takes effect on next login @regression @org-roles-tags', async ({ page }) => {
    expected('After a permission is removed from the QA role, the member never has broader access than granted; when the change applies (refresh / re-login) is recorded.');
    test.skip(!process.env.QA_ROLE_USER || !process.env.QA_ROLE_ROLE, 'Test data: QA_ROLE_USER / QA_ROLE_PASSWORD / QA_ROLE_ROLE (QA Auto test employee and its custom role) not set.');
    const role = process.env.QA_ROLE_ROLE;
    await signInRoleUser(page);
    const before = !(await blocked(page, '/app/reports/leavereport'));
    await openRoles(page);
    const rp = new RolesPage(page);
    await rp.viewPermissionsOf(roleRow(page, role)).click();
    const d = dialog(page);
    const tick = rp.permissionTick(/View Leave Report/i);
    const wasOn = await tick.getAttribute('aria-checked').catch(() => null) === 'true';
    if (wasOn) await tick.click();
    await clickAndRead(d, /^(Save|Update)$/i);
    await signInRoleUser(page);
    const afterRelogin = !(await blocked(page, '/app/reports/leavereport'));
    if (wasOn) {                                                        // put the permission back
      await openRoles(page);
      await rp.viewPermissionsOf(roleRow(page, role)).click();
      await rp.permissionTick(/View Leave Report/i).click();
      await clickAndRead(dialog(page), /^(Save|Update)$/i);
    }
    actual(`Leave Report for the member before: ${before ? 'open' : 'blocked'}; after removal + re-login: ${afterRelogin ? 'OPEN' : 'blocked'}; permission restored: ${wasOn}.`);
    expect(afterRelogin).toBe(false);
  });

  test('REG-RP-005 Deleting an assigned role @regression @org-roles-tags', async ({ page }) => {
    expected('Deleting a QA role assigned to a QA employee is refused, or the employee falls back to a default role (recorded).');
    await openRoles(page);
    const role = `QA Auto DelRole ${stamp()}`;
    await addRole(page, role);
    const emp = await qaEmployeeName(page);
    await openEmployee(page, emp);
    await toggleProfileOption(page, 'Roles', role).catch(() => {});
    await openRoles(page, { login: false });
    const rp = new RolesPage(page);
    const row = roleRow(page, role);
    const del = rp.deleteButtonOf(row);
    test.skip(!(await del.count()), 'No delete action for roles in this build.');
    const mark = await startToasts(page);
    await del.click();
    await rp.confirmButton(/^(Yes|Confirm|Delete)$/).click().catch(() => {});
    const msg = await toastTexts(page, mark, 15_000);
    const stillListed = (await tableRows(page)).some((r) => r.includes(role));
    await openEmployee(page, emp);
    const rolesText = (await page.getByText('Roles', { exact: true }).first().locator('xpath=following::*[@role="combobox"][1]').innerText().catch(() => '')).trim();
    actual(`Delete "${msg || 'none'}"; role still listed: ${stillListed}; ${emp}'s roles now "${rolesText || 'empty'}".`);
    test.info().annotations.push({ type: 'Created data', description: `Role ${role}${stillListed ? ' (assigned to ' + emp + ')' : ' (deleted)'}` });
    expect(stillListed || rolesText.length > 0).toBe(true);
  });

  test('REG-RP-006 Duplicate role name refused @regression @org-roles-tags @negative', async ({ page }) => {
    expected('A QA role with an existing role\'s name is refused with a message.');
    await openRoles(page);
    const role = `QA Auto Role ${stamp()}`;
    await addRole(page, role);
    const dup = await addRole(page, role);
    await openRoles(page, { login: false });
    const count = (await tableRows(page)).filter((r) => r.startsWith(role)).length;
    actual(`Duplicate "${dup || 'none'}"; rows named "${role}": ${count}.`);
    test.info().annotations.push({ type: 'Created data', description: `Role ${role}` });
    expect(count).toBe(1);
  });

  test('REG-RP-007 Duplicate tag refused; rename propagates @regression @org-roles-tags @negative', async ({ page }) => {
    expected('Duplicate QA tag refused; after renaming a used QA tag the employee shows the new name.');
    await openTags(page);
    const tag = `QA Auto Tag ${stamp()}`;
    await addTag(page, tag);
    const dup = await addTag(page, tag);
    await openTags(page, { login: false });
    const count = (await tableRows(page)).filter((r) => r.startsWith(tag)).length;
    const emp = await qaEmployeeName(page);
    await openEmployee(page, emp);
    await toggleProfileOption(page, 'Tags', tag);
    const renamed = `${tag} R`;
    await openTags(page, { login: false });
    await new TagsPage(page).row(tag).click();
    await fill(dialog(page), /^Name|Tag Name/i, renamed);
    const ren = await clickAndRead(dialog(page), /^(Update|Save)$/i);
    await openEmployee(page, emp);
    const shown = await page.getByText(renamed).count();
    actual(`Duplicate "${dup || 'none'}" (rows ${count}); rename "${ren || 'none'}"; ${emp} shows "${renamed}": ${shown > 0}.`);
    test.info().annotations.push({ type: 'Created data', description: `Tag ${renamed} on ${emp}` });
    expect(count).toBe(1);
    expect(shown).toBeGreaterThan(0);
  });

  test('REG-RP-008 Remove tag and filter by tag @regression @org-roles-tags', async ({ page }) => {
    expected('After removing a tag from one QA employee, filtering employees by that tag returns only the remaining holders.');
    await openTags(page);
    const tag = `QA Auto Tag ${stamp()}`;
    await addTag(page, tag);
    const emp = await qaEmployeeName(page);
    await openEmployee(page, emp);
    await toggleProfileOption(page, 'Tags', tag);        // add
    await toggleProfileOption(page, 'Tags', tag);        // remove again
    const list = new EmployeeListPage(page); await list.open();
    await page.getByRole('button', { name: /Filter/i }).first().click().catch(() => {});
    await page.getByText(/^Tags?$/).last().locator('xpath=following::*[@role="combobox"][1]').click().catch(() => {});
    await page.locator('[cmdk-item], [role=option]').filter({ hasText: tag }).first().click().catch(() => {});
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: /Apply|Filter/i }).last().click().catch(() => {});
    await pause(page, 3000);
    const stillShown = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(emp, { exact: true }).count();
    actual(`Tag "${tag}" removed from ${emp}; ${emp} returned by the tag filter: ${stillShown > 0}.`);
    test.info().annotations.push({ type: 'Created data', description: `Tag ${tag}` });
    expect(stillShown).toBe(0);
  });

  // ---------------- B. Defect / finding retests ----------------

  test('REG-RP-009 /organization/tags loads; menu labels match titles (OUR-SP-01, MON-0009, PRD-0005) @regression @org-roles-tags @prod-safe', async ({ page }) => {
    expected('/app/organization/tags loads the Tags page; menu labels match page titles (Shift Policy page not titled "Shifts").');
    await signIn(page, 'qaAdmin');
    await page.goto('/app/organization/tags', { waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const is404 = await page.getByText(/Oops|404|doesn't exist/i).count() > 0;
    await openMenu(page, 'Organization', 'Shift Policy', '/app/organization/shiftpolicy').catch(() => {});
    const title = (await new OrganizationMenu(page).pageTitle.innerText().catch(() => '')).trim();
    actual(`Direct /tags 404: ${is404}; Shift Policy page title "${title || 'not read'}".`);
    if (is404 || /^Shifts$/i.test(title)) failureType('Known defect', 'OUR-SP-01 / MON-0009 / PRD-0005 /organization/tags 404 or Shift Policy titled "Shifts" — still present');
    expect(is404).toBe(false);
    expect(title).not.toMatch(/^Shifts$/i);
  });

  test('REG-RP-010 Permissions drawer ticked state same between opens (OUR-RP-13-01) @regression @org-roles-tags @prod-safe', async ({ page }) => {
    expected('The same role\'s drawer shows the same ticks every time it is opened.');
    await openRoles(page);
    const first = await readDrawer(page, 'Admin');
    const second = await readDrawer(page, 'Admin');
    actual(`Admin ticked: ${first.ticked} then ${second.ticked}.`);
    if (first.ticked !== second.ticked) failureType('Known defect', 'OUR-RP-13-01 permission drawer ticks differ between opens — still present');
    expect(second.ticked).toBe(first.ticked);
  });

  test('REG-RP-011 Seeded role count per N84 (VX-26, PRD-0008) @regression @org-roles-tags @prod-safe', async ({ page }) => {
    expected('8 seeded roles per N84 (may be tenant-level): Admin, Employee, Reporting Manager, Project Lead, Candidate, Owner, Recruiter, HR.');
    await openRoles(page);
    const rows = await tableRows(page);
    const seeded = ['Admin', 'Employee', 'Reporting Manager', 'Project Lead', 'Candidate', 'Owner', 'Recruiter', 'HR'];
    const present = seeded.filter((s) => rows.some((r) => r.startsWith(s)));
    const extra = rows.filter((r) => !/^QA /.test(r) && !seeded.some((s) => r.startsWith(s))).map((r) => r.split(' ').slice(0, 2).join(' '));
    actual(`Seeded present ${present.length}/8; other non-QA roles: ${extra.join(', ') || 'none'}; columns ${(await tableHeaders(page)).join(' | ')}.`);
    if (present.length !== 8 || extra.length) failureType('Known defect', 'VX-26 / PRD-0008 seeded role count differs from N84 — still present (on hold)');
    expect(present.length).toBe(8);
    expect(extra).toEqual([]);
  });

  test('REG-RP-012 Role members can be seen (D-23, ADO 9973) @regression @org-roles-tags @prod-safe', async ({ page }) => {
    expected('Opening a role shows which employees hold it.');
    await openRoles(page);
    const { text } = await readDrawer(page, 'Employee');
    const rowText = (await roleRow(page, 'Employee').innerText()).replace(/\s+/g, ' ');
    const members = /Members|Employees|Assigned|\b\d+ (users|employees)\b/i.test(`${text} ${rowText}`);
    actual(`Member information on the role: ${members ? 'shown' : 'NOT shown'}. Row: ${rowText}`);
    if (!members) failureType('Known defect', 'D-23 / ADO 9973 no way to see which employees hold a role — still present');
    expect(members).toBe(true);
  });
});
