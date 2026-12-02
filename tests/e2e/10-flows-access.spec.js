// ------------------------------------------------------------------
// E2E — Business flows › Roles & access (E2E-FLOW-037…039), approved 29-Nov-2026.
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md › "Part: End-to-end business
// flows across modules" › Roles & access. Added, not run.
// 037 and 039 use the QA Auto organisation (qaAdmin); 038 uses your organisation (Admin + a QA manager).
// Owner = HR = Admin for now: HR-only expectations are recorded against an HR-only test role when
// its login exists in .env (E2E_HR_USER), otherwise that part is noted as not run.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, needsYes, startToasts, toastTexts, tableRows, dialog, stamp, fill, choose, clickAndRead } = require('../../utils/sanity');
const { listFormat } = require('../../utils/datePicker');
const { logCleanup } = require('../../utils/timeTravel');
const F = require('./10-flows-helpers');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const NAME = F.NAME;
const GRANTS = [/Reports/i, /View Billing Info/i, /Asset/i, /ATS/i, /Admin View/i, /Dashboard/i];
const PAGES = { Reports: '/app/reports/employeereport', Billing: '/app/billing/overview', Asset: '/app/assets', ATS: '/app/ats/jobs' };

/** Ticks (on=true) or clears the permission checkboxes whose row text matches any pattern; returns how many changed. */
async function setPermissions(page, d, patterns, on) {
  let changed = 0;
  const boxes = d.locator('[role=checkbox], input[type=checkbox]');
  for (let i = 0; i < await boxes.count(); i++) {
    const b = boxes.nth(i);
    const label = await b.locator('xpath=ancestor::*[self::tr or self::label or self::div][1]').innerText().catch(() => '');
    if (!patterns.some((p) => p.test(label))) continue;
    const checked = (await b.getAttribute('data-state').catch(() => '')) === 'checked' || await b.isChecked().catch(() => false);
    if (checked !== on) { await b.click().catch(() => {}); changed += 1; }
  }
  return changed;
}

/** Opens a role's edit drawer from Roles and Permissions. */
async function openRole(page, role) {
  await openMenu(page, 'Organization', 'Roles and Permissions', '/app/organization/rolesandpermissions');
  const row = page.locator('tbody tr').filter({ hasText: role }).first();
  await row.getByText(/Edit|View Permissions/i).first().click().catch(() => row.click());
  await pause(page, 2000);
  return dialog(page);
}

/** Adds (on) or removes a role from the employee's Roles field and saves. */
async function setEmployeeRole(page, emp, role, on) {
  await F.openEmployee(page, emp);
  const combo = page.getByText(/^Roles/).first().locator('xpath=following::*[@role="combobox"][1]');
  const has = (await combo.innerText().catch(() => '')).includes(role);
  if (has !== on) {
    await combo.click();
    await page.locator('[cmdk-item], [role=option]').filter({ hasText: role }).first().click();
    await page.keyboard.press('Escape');
  }
  return F.updateMain(page);
}

test.describe('E2E › Business flows › Roles & access', () => {
  test.slow();

  test('E2E-FLOW-037 Role / permission change → menus, pages, widgets, typed addresses @e2e @flows', async ({ page }) => {
    needsYes('E2E-FLOW-037', 'role change');
    F.longFlow(45);
    expected('H1 role offered in Employee › Roles. H2 each granted item appears. H3 each item disappears. H4 Not Found / refused. H5 HR has no Structure, view-only General Info and Branches (effect Unverified); Roles and Permissions and Time Machine not available (intended — currently HR could open them, E2-A06/A08).');
    const emp = F.needData('E2E_ROLE_EMPLOYEE_NAME', 'QA Auto employee to hold "QA Auto Role" (login E2E_ROLE_EMPLOYEE_USER)');
    F.needData('E2E_ROLE_EMPLOYEE_USER', 'QA Auto role employee login');
    await signIn(page, 'qaAdmin');
    const role = `QA Auto Role ${stamp()}`;

    // 1. Copy Employee → QA Auto Role with grants; assign
    await openMenu(page, 'Organization', 'Roles and Permissions', '/app/organization/rolesandpermissions');
    await page.locator('tbody tr').filter({ hasText: /^\s*Employee\b/ }).first().getByText(/Copy/i).first().click();
    let d = dialog(page);
    await fill(d, /Role Name|^Name/i, role);
    const ticked = await setPermissions(page, d, GRANTS, true);
    const copied = await clickAndRead(d, /^(Add|Save|Create|Copy)$/i);
    logCleanup(`Role "${role}" created by E2E-FLOW-037 and given to ${emp} — removed from the employee in finally; delete the role by hand`);
    try {
      const assigned = await setEmployeeRole(page, emp, role, true);
      F.handOver(1, `copy "${copied}" (${ticked} grants); assign "${assigned}"`);
      expect(copied).toMatch(/Success/i);
      expect(assigned).toMatch(/Success/i);

      // 2. QA employee: sidebar, pages
      await F.signInWith(page, 'E2E_ROLE_EMPLOYEE', 'QA Auto role employee');
      const side2 = await F.sidebarText(page);
      const open2 = {};
      for (const [k, url] of Object.entries(PAGES)) open2[k] = !(await F.visit(page, url)).blocked;
      F.handOver(2, `sidebar ${side2.slice(0, 200)}; reachable ${JSON.stringify(open2)}`);
      for (const v of Object.values(open2)) expect(v).toBe(true);

      // 3. Remove the permissions; reload
      await signIn(page, 'qaAdmin');
      d = await openRole(page, role);
      await setPermissions(page, d, GRANTS, false);
      await clickAndRead(d, /^(Update|Save)$/i);
      await F.signInWith(page, 'E2E_ROLE_EMPLOYEE', 'QA Auto role employee');
      await page.reload(); await pause(page, 4000);
      const side3 = await F.sidebarText(page);
      F.handOver(3, `sidebar after removal ${side3.slice(0, 200)}`);
      expect(side3).not.toMatch(/Billing|ATS Report|Vendors/);

      // 4. Typed addresses of removed pages
      const blocked = {};
      for (const [k, url] of Object.entries(PAGES)) blocked[k] = (await F.visit(page, url)).blocked;
      F.handOver(4, JSON.stringify(blocked));
      for (const v of Object.values(blocked)) expect(v).toBe(true);
    } finally {
      await signIn(page, 'qaAdmin').catch(() => {});
      await setEmployeeRole(page, emp, role, false).catch(() => {});
    }

    // 5. HR-only role
    if (!F.flowEnv('E2E_HR_USER')) { test.info().annotations.push({ type: 'Note', description: 'H5 needs an HR-only test login (E2E_HR_USER / _PASSWORD); Owner = HR = Admin for now — record only.' }); return; }
    await F.signInWith(page, 'E2E_HR', 'HR-only role holder (QA Auto)');
    const hr = {};
    for (const [k, url] of Object.entries({ Structure: '/app/organization/structure', Roles: '/app/organization/rolesandpermissions', TimeMachine: '/app/timemachine' })) hr[k] = (await F.visit(page, url)).blocked;
    F.handOver(5, `HR blocked: ${JSON.stringify(hr)} (General Info / Branches view-only: Unverified — record)`);
    if (!hr.Roles || !hr.TimeMachine) failureType('Known defect', 'E2-A06/A08 HR can open Roles and Permissions / Time Machine still present');
    expect(hr.Structure).toBe(true);
    expect(hr.Roles).toBe(true);
    expect(hr.TimeMachine).toBe(true);
  });

  test('E2E-FLOW-038 Reporting Manager scope: subordinate assignment → role added → team-only data and approvals @e2e @flows', async ({ page }) => {
    needsYes('E2E-FLOW-038', 'supervisor change');
    F.longFlow(45);
    expected('H1 role Reporting Manager added automatically. H2 only team requests; tree shows the line. H3 team data no longer visible.');
    const manager = F.needData('E2E_SUPERVISOR_NAME', 'QA manager in your organisation (login E2E_SUPERVISOR_USER)');
    F.needData('E2E_SUPERVISOR_USER', 'QA manager login');
    const original = F.flowEnv('E2E_EMPLOYEE_ORIGINAL_SUPERVISOR');

    // The Run-as employee has a pending leave so the manager has something to see
    await signIn(page, 'employee');
    const date = await F.freeWeekday(page);
    await F.applyLeave(page, { date, reason: 'QA Auto manager scope' });

    // 1. Assign subordinate (the Run-as employee's Supervisor = QA manager); manager's roles
    await signIn(page, 'admin');
    await F.openEmployee(page, NAME());
    await choose(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^Supervisor/, manager);
    await F.updateMain(page);
    logCleanup(`${NAME()}'s Supervisor set to "${manager}" by E2E-FLOW-038 — restored to "${original || 'previous value'}" in finally`);
    try {
      await F.openEmployee(page, manager);
      const roles = await F.mainText(page);
      F.handOver(1, `manager profile has Reporting Manager ${/Reporting Manager/.test(roles)}`);
      expect(roles).toMatch(/Reporting Manager/);

      // 2. Manager: Leave Status team view, Structure, Dashboard
      await F.signInWith(page, 'E2E_SUPERVISOR', 'QA manager');
      await F.leaveAdminView(page, '', { allStatuses: true });
      const rows = await tableRows(page);
      await openMenu(page, 'Organization', 'Structure', '/app/organization/structure').catch(() => {});
      const tree = await page.locator('.react-flow__node').filter({ hasText: NAME() }).count();
      F.handOver(2, `team rows ${rows.length} (all the Run-as employee/team: ${rows.every((r) => r.includes(NAME()) || /No data/i.test(r))}); tree node ${tree}`);
      expect(rows.some((r) => r.includes(NAME()))).toBe(true);
      expect(rows.filter((r) => !/No data/i.test(r)).every((r) => r.includes(NAME()))).toBe(true);

      // 3. Remove subordinate → no team data
      await signIn(page, 'admin');
      await F.openEmployee(page, NAME());
      await page.getByText('Not Applicable', { exact: true }).first().click().catch(() => {});
      if (original) await choose(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^Supervisor/, original).catch(() => {});
      await F.updateMain(page);
      await F.signInWith(page, 'E2E_SUPERVISOR', 'QA manager');
      await F.leaveAdminView(page, NAME(), { allStatuses: true });
      const after = (await tableRows(page)).filter((r) => r.includes(listFormat(date)));
      F.handOver(3, `after removal rows for the Run-as employee ${after.length}`);
      expect(after.length).toBe(0);
    } finally {
      if (original) {
        await signIn(page, 'admin').catch(() => {});
        await F.openEmployee(page, NAME()).catch(() => {});
        await choose(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^Supervisor/, original).catch(() => {});
        await F.updateMain(page).catch(() => {});
      }
    }
  });

  test('E2E-FLOW-039 Session and guard across modules; announcement notification @e2e @flows', async ({ page }) => {
    F.longFlow(30);
    expected('H1 redirect to Login. H2 still signed in after reload (intended — currently some builds end the session, E2-A02). H3 recipients notified (Unverified, OI-019 — record).');
    const emp = F.needData('E2E_QA_EMPLOYEE_NAME', 'QA Auto employee (login E2E_QA_EMPLOYEE_USER)');
    F.needData('E2E_QA_EMPLOYEE_USER', 'QA Auto employee login');

    // 1. Log out; protected addresses
    await signIn(page, 'qaAdmin');
    await F.signOut(page);
    const out = [];
    for (const r of ['/app/dashboard', '/app/leave/leavestatus', '/app/attendance/status', '/app/employeeprofile/activeemployee']) {
      await page.goto(r, { waitUntil: 'domcontentloaded' }); await pause(page, 4000);
      out.push(await page.getByPlaceholder('Username').isVisible().catch(() => false));
    }
    F.handOver(1, `login form shown for each protected address: ${out.join(', ')}`);
    for (const o of out) expect(o).toBe(true);

    // 2. Reload while signed in
    await signIn(page, 'qaAdmin');
    await page.reload(); await pause(page, 6000);
    const still = !(await page.getByPlaceholder('Username').isVisible().catch(() => false));
    F.handOver(2, `still signed in after reload ${still} (${page.url()})`);
    if (!still) failureType('Known defect', 'E2-A02 reload ends the session still present');
    expect(still).toBe(true);

    // 3. Compose Announcement to the QA employee; employee bell
    const text = `QA Auto announcement ${stamp()}`;
    await openMenu(page, 'Announcements', 'Announcements', '/app/announcements');
    await page.getByRole('button', { name: /Compose|Add|New/i }).first().click().catch(() => {});
    const d = dialog(page).or(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))')).first();
    await fill(d, /Title|Subject/i, text).catch(() => {});
    await fill(d, /Message|Description|Content/i, 'QA Auto flow check').catch(() => {});
    await choose(d, /To|Recipients|Employees/i, emp).catch(() => {});
    const sent = await clickAndRead(d, /^(Send|Post|Publish|Submit|Add)$/i);
    test.info().annotations.push({ type: 'Created data', description: `Announcement "${text}" to ${emp}` });
    await F.signInWith(page, 'E2E_QA_EMPLOYEE', 'QA Auto employee');
    const b = await F.bell(page);
    F.handOver(3, `send "${sent}"; employee bell has it ${b.includes(text)} (Unverified, OI-019 — record)`);
    expect(sent).toMatch(/Success|sent|posted/i);
  });
});
