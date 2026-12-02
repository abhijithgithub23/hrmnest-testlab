// ------------------------------------------------------------------
// E2E — Organization › Roles and Permissions and role behaviour (E2E-RP-001…023), approved
// 29-Nov-2026 (E2E_Test_Cases_v0.1.md, Part "Application shell, Dashboard, Roles …" › B14).
// Manual: UserManual/Manual/B14_Roles_Permissions.md (ORG-P-13, -M1…M3, B14.7).
// Added only — not run (tester: "add only").
// Roles are created only in the QA Auto organisation (qaAdmin) with "QA Auto …" names.
// Owner = HR = Admin for now (tester's rule): HR-vs-Admin cases are record-only / need a yes.
// Leave approvals: your organisation (admin) + the Run-as employee (employee).
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, needsYes, tableHeaders, tableRows, startToasts, toastTexts, dialog, fill, clickAndRead, stamp } = require('../../utils/sanity');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { ApplyLeavePage, LeaveStatusPage } = require('../../pages/LeavePages');
const { envKey, employeeFact, needEmployee, orgName } = require('../../config/environments');
const { readState, saveState } = require('../../utils/runState');
const { addDays, isWeekday, listFormat } = require('../../utils/datePicker');
const { pause, waitOrGiveUp } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

// ---------------- helpers for this file ----------------

const bodyText = async (page) => (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
// Name of the Run-as employee: EMP_NAME() where the test needs it (skips as a test-data issue when missing);
// EMP_LABEL() only for notes and annotations.
const EMP_NAME = () => needEmployee('NAME');
const EMP_LABEL = () => employeeFact('NAME') || 'the Run-as employee';
const SEEDED = ['Admin', 'Employee', 'Reporting Manager', 'Project Lead', 'Candidate', 'Owner', 'Recruiter', 'HR'];

function e2eLogin(key, why) {
  const user = process.env[`E2E_${key}_USER`];
  const password = process.env[`E2E_${key}_PASSWORD`];
  test.skip(!user || !password, `Test data: ${why} (E2E_${key}_USER / E2E_${key}_PASSWORD in .env).`);
  return { user, password };
}

async function signInWith(page, { user, password }) {
  if (page.url().startsWith('http')) {
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {});
    await page.context().clearCookies();
  }
  const login = new LoginPage(page);
  await login.open();
  await login.login(user, password);
  await new DashboardPage(page).waitUntilLoaded().catch(() => {});
}

async function openRoles(page, { login = true } = {}) {
  if (login) await signIn(page, 'qaAdmin');
  await openMenu(page, 'Organization', 'Roles and Permissions', '/app/organization/rolesandpermissions');
  await waitOrGiveUp(page.getByRole('button', { name: /Add Role/i }).first(), 120_000);
}

const roleRow = (page, role) => page.locator('tbody tr').filter({ hasText: new RegExp(`^\\s*${role.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`) }).first();
const checkboxes = (c) => c.locator('[role=checkbox], input[type=checkbox]');
const checked = (c) => c.locator('[role=checkbox][data-state=checked], [role=checkbox][aria-checked=true], input[type=checkbox]:checked');

/** Opens View Permissions of a role; returns the dialog (left open). */
async function openPermissions(page, role) {
  await roleRow(page, role).getByText(/View Permissions/i).click();
  const d = dialog(page);
  await d.waitFor({ timeout: 30_000 });
  await pause(page, 1500);
  return d;
}

/** Expands every collapsed group inside a permission tree. */
async function expandAll(container) {
  for (const b of await container.locator('[aria-expanded=false]').all()) await b.click().catch(() => {});
  await container.page().waitForTimeout(800);
}

/** Reads a role's permissions: ticked / total, group names, ticked labels; closes the dialog. */
async function readPermissions(page, role) {
  const d = await openPermissions(page, role);
  await expandAll(d);
  const total = await checkboxes(d).count();
  const ticked = await checked(d).count();
  const text = (await d.innerText()).replace(/\s+/g, ' ');
  const tickedLabels = await checked(d).evaluateAll((els) => els.map((e) => (e.closest('label, li, div')?.innerText || e.getAttribute('aria-label') || '').trim()).filter(Boolean));
  await d.getByRole('button', { name: /^Close$/i }).first().click().catch(() => page.keyboard.press('Escape'));
  await page.waitForTimeout(800);
  return { total, ticked, text, tickedLabels };
}

/** Ticks the permission check box next to a label inside a container. */
async function tick(container, label) {
  const box = container.getByText(label).first().locator('xpath=preceding::*[@role="checkbox" or self::input[@type="checkbox"]][1]');
  await box.scrollIntoViewIfNeeded().catch(() => {});
  if ((await box.getAttribute('aria-checked').catch(() => null)) !== 'true' && !(await box.isChecked().catch(() => false))) await box.click();
}

/** QA Auto employee page; adds / removes a role chip on the Basic tab and saves. Returns the toast text. */
async function toggleRole(page, name, role) {
  const list = new EmployeeListPage(page);
  await list.open(); await list.searchFor(name);
  await list.openProfile(name);
  await pause(page, 4000);
  await page.getByRole('button', { name: /^Edit$/i }).first().click().catch(() => {});
  await page.getByText('Roles', { exact: true }).first().locator('xpath=following::*[@role="combobox"][1]').click();
  await page.locator('[cmdk-item], [role=option]').filter({ hasText: role }).first().click();
  await page.keyboard.press('Escape');
  return clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Update|Save)$/i);
}

async function blocked(page, route) {
  await page.goto(route, { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
  return !page.url().toLowerCase().includes(route.toLowerCase()) || await page.getByText(/denied|not authori|Oops|permission|doesn't exist|404/i).count() > 0;
}

async function sidebarTree(page) {
  const nav = page.locator('nav, aside').first();
  for (const b of await nav.getByRole('button').all()) if ((await b.getAttribute('aria-expanded').catch(() => null)) === 'false') await b.click().catch(() => {});
  await page.waitForTimeout(800);
  return (await nav.innerText()).split('\n').map((s) => s.trim()).filter(Boolean);
}

function nextWorkday(ahead = 7) {
  let d = addDays(new Date(), ahead);
  while (!isWeekday(d)) d = addDays(d, 1);
  return d;
}

/**
 * The Run-as employee applies one day. Leave Status has no Reason column, so the leave is found later by its DATE and
 * the employee's name: a date that already has leave (an earlier run's) is skipped for the next workday (2-Dec-2026,
 * E2E-RP-019 found no row "QA Auto chain …"). Returns { message, date }.
 */
async function applyQaLeave(page, date, reason) {
  let message = '';
  for (let tries = 0; tries < 8; tries++) {
    const apply = new ApplyLeavePage(page);
    await apply.open();
    await apply.leaveType.click();
    await page.locator('[cmdk-item]').first().click();
    await apply.chooseDates(date);
    await apply.reason.fill(reason);
    const mark = await startToasts(page);
    await apply.submit();
    message = await toastTexts(page, mark, 30_000, /Success|submitted|Error|exceed|balance|already/i);
    if (!/already/i.test(message)) break;
    date = addDays(date, 1); while (!isWeekday(date)) date = addDays(date, 1);
  }
  return { message, date };
}

/** The Leave Status row of this employee's leave on this date (Leave Status lists dates as "Mon Dec 21 2026"). */
function leaveRow(page, who, date) {
  return page.locator('tr').filter({ hasText: listFormat(date) }).filter({ hasText: who }).first();
}

/**
 * Leave Status (Admin View): adds a status to the filter's "Leave Status" field (the preset "Pending" stays — the
 * field takes several values, so nothing has to be removed), applies it and searches the employee's name, so the
 * leave shows with its real status. The filter is an unlabelled funnel icon on US13 3.7.19 (2-Dec-2026: removing the
 * "Pending" tag did not work, so an approved leave stayed hidden). Never presses Escape inside the form.
 * Returns true when the filter was applied.
 */
async function showStatus(page, status, who) {
  const before = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).match(/\d+ to \d+ of \d+/)?.[0] || '';
  const named = page.getByRole('button', { name: /^\s*filters?\s*$/i }).or(page.locator('[aria-label*="filter" i], button:has(svg[class*="funnel" i]), button:has(svg[class*="filter" i])')).first();
  const funnel = (await named.count()) ? named
    : page.getByRole('button', { name: /^\s*Approve\s*$/i }).first().locator('xpath=following::*[local-name()="svg" or local-name()="img"][1]');
  await funnel.click().catch(() => {});
  const applyBtn = page.getByRole('button', { name: /^\s*Apply Filters?\s*$/i }).first();
  if (!(await applyBtn.waitFor({ timeout: 10_000 }).then(() => true).catch(() => false))) return false;
  // the panel: the smallest block holding "Apply Filters" and a "Leave Status" label
  const panel = page.locator('div').filter({ has: applyBtn }).filter({ has: page.getByText('Leave Status', { exact: true }) }).last();
  const field = panel.getByText('Leave Status', { exact: true }).last().locator('xpath=following::*[@role="combobox" or self::button][1]');
  await field.click().catch(() => {});
  await pause(page, 800);
  const option = page.locator('[cmdk-item], [role="option"]').filter({ hasText: new RegExp(`^\\s*${status}\\s*$`, 'i') }).first();
  if (!(await option.click().then(() => true).catch(() => false))) return false;
  await panel.getByText('Leave Status', { exact: true }).last().click().catch(() => {});   // closes the list (no Escape)
  await applyBtn.click().catch(() => {});
  await pause(page, 2500);
  if (who) {
    const box = page.getByPlaceholder(/Search by Name/i).first();
    if (await box.count()) { await box.fill(who); await box.press('Enter'); await pause(page, 2500); }
  }
  const after = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).match(/\d+ to \d+ of \d+/)?.[0] || '';
  return !!after || after !== before;
}

/** Leave Status: approve this employee's leave on this date (admin = switch to Admin View first). */
async function approveLeave(page, { who, date }, { admin = false } = {}) {
  const ls = new LeaveStatusPage(page);
  await ls.open();
  if (admin) { await ls.switchToAdmin.click().catch(() => {}); await pause(page, 2500); }
  const row = leaveRow(page, who, date);
  const mark = await startToasts(page);
  // a Supervisor's "Sub" row may carry Approve; in Admin / HR View the rows have none (US13 3.7.19, E2E-RP-019):
  // then the leave is opened (Review Leave Request) and approved there, and the confirmation's own Approve is pressed
  const inRow = row.getByRole('button', { name: /Approve/i }).first();
  if (await inRow.count()) await inRow.click();
  else {
    await row.click();
    const review = page.locator('[role=dialog]').last();
    await review.waitFor({ timeout: 30_000 });
    await review.getByRole('button', { name: /^\s*Approve\s*$/i }).first().click();
    await pause(page, 1000);
  }
  await page.getByRole('button', { name: /^(Yes|Confirm|Approve)$/ }).last().click().catch(() => {});
  return toastTexts(page, mark, 30_000, /Success|Error/i);
}

/**
 * The notification bell. US13 3.7.19 draws it as a clickable icon in the top bar with no label and no lucide class,
 * just before the unread badge and the signed-in user's name (E2E-RP-020), so the named selectors find nothing.
 * Fallback: the first clickable icon at the top of the page, right of centre, outside the sidebar and the profile block.
 */
async function bell(page) {
  const named = page.locator('[aria-label*="otification" i], button:has(svg.lucide-bell), svg.lucide-bell').first();
  if (await named.count()) return named;
  await page.evaluate(() => {
    document.querySelectorAll('[data-tl-bell]').forEach((e) => e.removeAttribute('data-tl-bell'));
    const items = [...document.querySelectorAll('svg, img')].map((el) => el.closest('button, a, [role=button], div, span') || el)
      .filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width && r.top < 90 && r.left > window.innerWidth / 2 && !el.closest('nav, aside, [role=dialog]')
          && !/@/.test(el.innerText || '') && getComputedStyle(el).cursor === 'pointer';
      })
      .sort((a, b) => a.getBoundingClientRect().left - b.getBoundingClientRect().left);
    if (items[0]) items[0].setAttribute('data-tl-bell', '1');
  });
  return page.locator('[data-tl-bell]').first();
}

test.describe('E2E › Organization › Roles and Permissions', () => {
  test.slow();

  // ---------------- ORG-P-13 Roles list ----------------

  test('E2E-RP-001 Roles list layout and seeded roles @e2e @org-roles @prod-safe', async ({ page }) => {
    expected('/app/organization/rolesandpermissions; ⓘ "Define user roles and manage access permissions across the application"; + Add Role; columns Role, Status, Permission (View Permissions) and a copy icon on every row; pager "1 to N of N". Intended eight roles (Admin, Employee, Reporting Manager, Project Lead, Candidate, Owner, Recruiter, HR); currently nine incl. Asset Manager on US3 / PROD (E2-A05). All "Enabled".');
    // 1. Organization › Roles and Permissions
    await openRoles(page);
    // 2. Address, header, ⓘ, columns, rows, pager
    const path = new URL(page.url()).pathname;
    await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) svg.lucide-info, :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) [aria-label*="info" i]').first().hover().catch(() => {});
    await page.waitForTimeout(800);
    const help = (await page.locator('[role=tooltip]').first().innerText().catch(() => '')).trim();
    const headers = await tableHeaders(page);
    const rows = await tableRows(page);
    const builtIn = rows.filter((r) => !/^QA Auto/i.test(r));
    const names = builtIn.map((r) => SEEDED.concat(['Asset Manager']).find((s) => r.startsWith(s)) || r.split(' ')[0]);
    const copyIcons = await page.locator('tbody tr').evaluateAll((rs) => rs.filter((r) => r.querySelector('svg')).length);
    const pager = ((await bodyText(page)).match(/1 to \d+ of \d+/) || [''])[0];
    actual(`Address ${path}; help "${help}"; columns ${headers.join(' | ')}; built-in roles ${names.join(', ')}; rows with an icon ${copyIcons}/${rows.length}; pager "${pager}".`);
    expect(path).toBe('/app/organization/rolesandpermissions');
    expect(help).toMatch(/Define user roles and manage access permissions across the application/i);
    for (const h of ['Role', 'Status', 'Permission']) expect(headers.join(' ')).toContain(h);
    expect(copyIcons).toBe(rows.length);
    expect(pager).toMatch(/^1 to \d+ of \d+$/);
    for (const r of builtIn) expect(r).toMatch(/Enabled/);
    for (const s of SEEDED) expect(names).toContain(s);
    const extra = names.filter((n) => !SEEDED.includes(n));
    if (extra.length) failureType('Known defect', `E2-A05 extra seeded role(s): ${extra.join(', ')}`);
    expect(extra).toEqual([]);
  });

  test('E2E-RP-002 Built-in roles can only be copied @e2e @org-roles @negative @prod-safe', async ({ page }) => {
    expected('Only View Permissions and copy; no edit, delete or status toggle (ORG-BR-913).');
    await openRoles(page);
    const results = [];
    for (const role of SEEDED) {
      const row = roleRow(page, role);
      if (!(await row.count())) continue;
      // 1. Edit / delete / enable / disable controls
      const edit = await row.locator('[aria-label*="edit" i], svg.lucide-pencil, svg.lucide-edit, svg.lucide-square-pen').count();
      const del = await row.locator('[aria-label*="delete" i], svg.lucide-trash, svg.lucide-trash-2').count();
      const sw = await row.getByRole('switch').count();
      // 2. Click the Status value
      await row.getByText('Enabled', { exact: true }).first().click().catch(() => {});
      await page.waitForTimeout(600);
      const popup = await page.locator('[role=dialog], [role=menu], [role=alertdialog]').filter({ visible: true }).count();
      await page.keyboard.press('Escape').catch(() => {});
      results.push({ role, edit, del, sw, popup });
    }
    actual(results.map((r) => `${r.role}: edit ${r.edit}, delete ${r.del}, switch ${r.sw}, status popup ${r.popup}`).join('; '));
    for (const r of results) { expect(r.edit + r.del + r.sw + r.popup, r.role).toBe(0); }
  });

  test('E2E-RP-003 Role membership only on the Basic tab @e2e @org-roles @prod-safe', async ({ page }) => {
    expected('No member list / count, no role column; roles shown only as chips on the Basic tab (ORG-BR-912).');
    const name = process.env.E2E_QA_EMP_NAME;
    test.skip(!name, 'Test data: E2E_QA_EMP_NAME (QA Auto employee with Employee + a custom role) not set.');
    // 1. Roles and Permissions: member list / count
    await openRoles(page);
    const headers = await tableHeaders(page);
    const members = /Members|No\.? of (Employees|Users)|Assigned/i.test(headers.join(' '));
    // 2. Active Employee: role column
    const list = new EmployeeListPage(page);
    await list.open(); await pause(page, 3000);
    const listHeaders = await tableHeaders(page);
    const roleColumn = listHeaders.some((h) => /^Roles?$/i.test(h));
    // 3. Employee Basic tab
    await list.searchFor(name);
    await list.openProfile(name); await pause(page, 4000);
    const chips = (await page.getByText('Roles', { exact: true }).first().locator('xpath=following::*[@role="combobox" or self::div][1]').innerText().catch(() => '')).replace(/\s+/g, ' ');
    actual(`Roles list columns ${headers.join(' | ')} (members ${members}); Active Employee columns ${listHeaders.join(' | ') || '(card view)'} (role column ${roleColumn}); ${name} Basic tab roles "${chips}".`);
    expect(members).toBe(false);
    expect(roleColumn).toBe(false);
    expect(chips).toMatch(/Employee/);
  });

  test('E2E-RP-004 Only Admin reaches Roles and Permissions @e2e @org-roles', async ({ page }) => {
    needsYes('E2E-RP-004', 'role change on a QA Auto employee; tester\'s Owner = HR = Admin rule (run when the roles are split)');
    const hr = e2eLogin('HR', 'needs a QA Auto employee login holding HR (+ Employee)');
    expected('Intended: HR does not reach the page, typed address refused (ORG-BR-906). Currently HR / HR+RM reached it and could add roles (E2-A06) — record. No finding on Owner = HR = Admin sameness.');
    // 1. HR user: menu item
    await signInWith(page, hr);
    const tree = await sidebarTree(page);
    const inMenu = tree.includes('Roles and Permissions');
    // 2. Typed address
    const isBlocked = await blocked(page, '/app/organization/rolesandpermissions');
    // 3. + Add Role (HR + Reporting Manager variant is the same login after the tester adds RM)
    const addRole = !isBlocked && await page.getByRole('button', { name: /Add Role/i }).count() > 0;
    actual(`HR user: menu item ${inMenu}; typed address blocked ${isBlocked}; + Add Role available ${addRole}. HR + Reporting Manager: repeat after adding Reporting Manager to the same QA employee (record).`);
    if (inMenu || !isBlocked) failureType('Known defect', 'E2-A06 HR reaches Roles and Permissions — still present (record; Owner = HR = Admin for now)');
    expect(inMenu).toBe(false);
    expect(isBlocked).toBe(true);
  });

  // ---------------- ORG-P-13-M1 View Permissions ----------------

  test('E2E-RP-005 View Permissions popup and catalogue @e2e @org-roles @prod-safe', async ({ page }) => {
    expected('Title "Permissions"; collapsible groups with group check box; permission boxes ticked for held permissions; groups compared with the US3 3.9.4 catalogue (27 groups) — record the catalogue and count (OI-045); Close closes.');
    await openRoles(page);
    // 1. View Permissions on Owner  2. Presentation
    const d = await openPermissions(page, 'Owner');
    const role = await d.getAttribute('role');
    const title = (await d.innerText()).split('\n')[0].trim();
    // 3. Expand / collapse each group; list groups
    const groups = (await d.locator('[aria-expanded]').allInnerTexts()).map((s) => s.trim()).filter(Boolean);
    await expandAll(d);
    const total = await checkboxes(d).count();
    const ticked = await checked(d).count();
    // 4. Close
    await d.getByRole('button', { name: /^Close$/i }).first().click();
    await page.waitForTimeout(800);
    const closed = !(await d.isVisible().catch(() => false));
    actual(`Presentation ${role}; title "${title}"; ${groups.length} groups (${groups.join(', ')}); ticked ${ticked}/${total} (OI-045); closed ${closed}.`);
    expect(title).toMatch(/Permissions/);
    expect(groups.length).toBeGreaterThan(0);
    expect(ticked).toBeGreaterThan(0);
    expect(closed).toBe(true);
    if (envKey === 'us3') expect(groups.length).toBe(27);
  });

  test('E2E-RP-006 Permission counts per role, stable on reopen @e2e @org-roles @prod-safe', async ({ page }) => {
    expected('Counts recorded and compared with B14 §7 (e.g. Admin 142/143 on US3 3.9.4 / PROD, 101/102 on US13 3.7.14; Candidate 3/33; Reporting Manager 1/36 View All Leave Balance; Recruiter 1/31; Employee 11/67); reopening shows the same counts.');
    await openRoles(page);
    // 1. Each role
    const counts = {};
    const rows = await tableRows(page);
    for (const role of SEEDED.concat(['Asset Manager'])) {
      if (!rows.some((r) => r.startsWith(role))) continue;
      const p = await readPermissions(page, role);
      counts[role] = `${p.ticked}/${p.total}`;
    }
    // 2. Reopen Admin and Candidate
    const admin2 = await readPermissions(page, 'Admin');
    const cand2 = await readPermissions(page, 'Candidate');
    actual(`${Object.entries(counts).map(([r, c]) => `${r} ${c}`).join('; ')}; reopen Admin ${admin2.ticked}/${admin2.total}, Candidate ${cand2.ticked}/${cand2.total}.`);
    expect(`${admin2.ticked}/${admin2.total}`).toBe(counts.Admin);
    expect(`${cand2.ticked}/${cand2.total}`).toBe(counts.Candidate);
    expect(counts.Candidate).toBe('3/33');
    expect(counts.Recruiter).toBe('1/31');
    expect(counts['Reporting Manager']).toBe('1/36');
    expect(counts.Employee).toBe('11/67');
  });

  test('E2E-RP-007 Check boxes are read-only in View Permissions @e2e @org-roles @negative @prod-safe', async ({ page }) => {
    expected('Boxes disabled (read-only view); if a box changes, nothing is saved — reopen shows the original set (OI-047).');
    await openRoles(page);
    const before = await readPermissions(page, 'Employee');
    // 1. Try to tick / untick a permission and a group box
    const d = await openPermissions(page, 'Employee');
    await expandAll(d);
    const boxes = checkboxes(d);
    const disabled = await boxes.evaluateAll((els) => els.filter((e) => e.disabled || e.getAttribute('aria-disabled') === 'true' || e.hasAttribute('data-disabled')).length);
    const total = await boxes.count();
    await boxes.nth(0).click({ force: true }).catch(() => {});
    await boxes.nth(Math.min(3, total - 1)).click({ force: true }).catch(() => {});
    // 2. Close  3. Reopen
    await d.getByRole('button', { name: /^Close$/i }).first().click().catch(() => page.keyboard.press('Escape'));
    await pause(page, 1000);
    const after = await readPermissions(page, 'Employee');
    actual(`Disabled boxes ${disabled}/${total}; ticked before ${before.ticked}, after clicks + reopen ${after.ticked}.`);
    expect(after.ticked).toBe(before.ticked);
    expect(disabled, 'boxes are read-only').toBe(total);
  });

  test('E2E-RP-008 Operations without their own permission @e2e @org-roles @prod-safe', async ({ page }) => {
    expected('No permission exists for shift allocation / calendar / history, check-in, Today\'s Attendance, Attendance Status, Upload Attendance, Working hours, Tags, Attendance Policy, disable / re-activate employee (ORG-BR-915); only Terminate Employee for separation.');
    await openRoles(page);
    // 1. Search the catalogue (Owner holds the full set)
    const { text } = await readPermissions(page, 'Owner');
    const lookFor = [/Shift Allocation/i, /Shift Calendar/i, /Shift History/i, /Check.?In/i, /Today.?s Attendance/i, /Attendance Status/i, /Upload Attendance/i, /Working hours?/i, /\bTags?\b/i, /Attendance Policy/i, /Disable Employee|Re-?activate Employee|Enable Employee/i];
    const found = lookFor.filter((re) => re.test(text)).map(String);
    const terminate = /Terminate Employee/i.test(text);
    actual(`Permissions found for: ${found.join(', ') || 'none'}; Terminate Employee present ${terminate}.`);
    expect(found).toEqual([]);
    expect(terminate).toBe(true);
  });

  test('E2E-RP-009 Admin does not hold the Owner permission @e2e @org-roles @prod-safe', async ({ page }) => {
    expected('Intended: Admin lacks the Owner permission (ORG-BR-916). Currently identical (142/143) — record only; tester\'s rule Owner = HR = Admin for now (no finding on sameness, OI-053).');
    await openRoles(page);
    // 1. Compare Owner and Admin ticked sets
    const owner = await readPermissions(page, 'Owner');
    const admin = await readPermissions(page, 'Admin');
    const onlyOwner = owner.tickedLabels.filter((l) => !admin.tickedLabels.includes(l));
    actual(`Owner ${owner.ticked}/${owner.total}; Admin ${admin.ticked}/${admin.total}; held by Owner only: ${onlyOwner.join(', ') || 'none (identical)'} — record only (Owner = HR = Admin for now).`);
    test.info().annotations.push({ type: 'Note', description: 'Record only (tester\'s rule Owner = HR = Admin, E4): no finding on sameness.' });
    expect(owner.total).toBeGreaterThan(0);
    expect(admin.total).toBeGreaterThan(0);
  });

  // ---------------- ORG-P-13-M2 Add Role ----------------

  test('E2E-RP-010 Add Role form and Cancel @e2e @org-roles @prod-safe', async ({ page }) => {
    expected('Role Name*, full permission tree collapsed, none ticked, all editable; Cancel, Add. Cancel closes; no new row.');
    await openRoles(page);
    const rowsBefore = (await tableRows(page)).length;
    // 1. + Add Role
    await page.getByRole('button', { name: /Add Role/i }).first().click();
    const d = dialog(page);
    await d.waitFor({ timeout: 30_000 });
    // 2. Fields; expand; tick two boxes
    const text = (await d.innerText()).replace(/\s+/g, ' ');
    const collapsed = await d.locator('[aria-expanded=false]').count();
    await expandAll(d);
    const total = await checkboxes(d).count();
    const tickedStart = await checked(d).count();
    const disabled = await checkboxes(d).evaluateAll((els) => els.filter((e) => e.disabled || e.getAttribute('aria-disabled') === 'true').length);
    await checkboxes(d).nth(1).click().catch(() => {});
    await checkboxes(d).nth(2).click().catch(() => {});
    const buttons = (await d.getByRole('button').allInnerTexts()).map((s) => s.trim()).filter(Boolean);
    // 3. Cancel
    await d.getByRole('button', { name: /^Cancel$/i }).click();
    await pause(page, 1500);
    const rowsAfter = (await tableRows(page)).length;
    actual(`Form "${text.slice(0, 80)}"; collapsed groups ${collapsed}; boxes ${total}, ticked ${tickedStart}, disabled ${disabled}; buttons ${buttons.join(', ')}; rows ${rowsBefore} → ${rowsAfter}.`);
    expect(text).toMatch(/Role Name\s*\*/);
    expect(collapsed).toBeGreaterThan(0);
    expect(tickedStart).toBe(0);
    expect(disabled).toBe(0);
    expect(buttons).toEqual(expect.arrayContaining(['Cancel', 'Add']));
    expect(rowsAfter).toBe(rowsBefore);
  });

  test('E2E-RP-011 Add Role validations @e2e @org-roles @negative', async ({ page }) => {
    expected('1–2: refused with a message (record, OI-048). 3: record whether a role without permissions is allowed.');
    await openRoles(page);
    const attempt = async (name, tickOne) => {
      await page.getByRole('button', { name: /Add Role/i }).first().click();
      const d = dialog(page);
      await d.waitFor({ timeout: 30_000 });
      if (name) await fill(d, /Role Name/i, name);
      if (tickOne) { await expandAll(d); await checkboxes(d).nth(1).click().catch(() => {}); }
      const mark = await startToasts(page);
      await d.getByRole('button', { name: /^Add$/i }).click();
      const msg = await toastTexts(page, mark, 10_000);
      const inline = ((await d.innerText().catch(() => '')).match(/[^\n]*(required|exists|must)[^\n]*/i) || [''])[0].trim();
      const open = await d.isVisible().catch(() => false);
      if (open) await d.getByRole('button', { name: /^Cancel$/i }).click().catch(() => page.keyboard.press('Escape'));
      await pause(page, 1000);
      return { msg, inline, open };
    };
    // 1. Empty name, one permission
    const r1 = await attempt('', true);
    // 2. "Admin"
    const r2 = await attempt('Admin', true);
    // 3. "QA Auto Empty …", no permission
    const empty = `QA Auto Empty ${stamp()}`;
    const r3 = await attempt(empty, false);
    const created = (await tableRows(page)).some((r) => r.startsWith(empty));
    if (created) test.info().annotations.push({ type: 'Created data', description: `Role ${empty} (no permissions) in the QA Auto organisation` });
    const adminRows = (await tableRows(page)).filter((r) => /^Admin\b/.test(r)).length;
    actual(`Empty name: "${r1.msg || r1.inline || 'none'}" (still open ${r1.open}); "Admin": "${r2.msg || r2.inline || 'none'}", Admin rows ${adminRows}; no permissions: "${r3.msg || r3.inline || 'none'}", created ${created} (record).`);
    expect(r1.msg || r1.inline).not.toBe('');
    expect(r1.msg).not.toMatch(/Success/i);
    expect(r2.msg || r2.inline).not.toBe('');
    expect(adminRows).toBe(1);
  });

  test('E2E-RP-012 Create a custom role and use it @e2e @org-roles', async ({ page }) => {
    expected('Message recorded (OI-048); new row "QA Auto Role Viewer" "Enabled"; View Permissions shows exactly the four ticked; role offered in the employee Roles picker (DEP-017). Record edit / delete controls on the custom row (OI-050).');
    await openRoles(page);
    const role = `QA Auto Role Viewer ${stamp()}`;
    // 1. + Add Role: four permissions
    await page.getByRole('button', { name: /Add Role/i }).first().click();
    const d = dialog(page);
    await fill(d, /Role Name/i, role);
    await expandAll(d);
    for (const p of [/^\s*Holiday\s*$/i, /^\s*Quick Links\s*$/i, /^\s*Apply Leave\s*$/i, /^\s*View My Leaves\s*$/i]) await tick(d, p);
    // 2. Add
    const msg = await clickAndRead(d, /^Add$/i, 30_000);
    await pause(page, 2000);
    saveState('e2e-roles', { viewerRole: role });
    test.info().annotations.push({ type: 'Created data', description: `Role ${role} (QA Auto organisation)` });
    const row = (await tableRows(page)).find((r) => r.startsWith(role)) || '';
    const controls = await roleRow(page, role).locator('[aria-label*="edit" i], [aria-label*="delete" i], svg.lucide-pencil, svg.lucide-trash-2').count();
    // 3. View Permissions on the new row
    const p = await readPermissions(page, role);
    // 4. Add Employee › Roles picker
    const form = new AddEmployeePage(page);
    await form.open();
    await page.getByText('Roles', { exact: true }).first().locator('xpath=following::*[@role="combobox"][1]').click().catch(() => {});
    const offered = await page.locator('[cmdk-item], [role=option]').filter({ hasText: role }).count();
    await page.keyboard.press('Escape');
    actual(`Add "${msg || 'none'}" (OI-048); row "${row}"; edit/delete controls ${controls} (OI-050); ticked ${p.ticked} (${p.tickedLabels.join(', ')}); offered in Roles picker ${offered > 0}.`);
    expect(row).toMatch(/Enabled/);
    expect(p.ticked).toBe(4);
    expect(offered).toBeGreaterThan(0);
  });

  // ---------------- ORG-P-13-M3 Copy Role ----------------

  test('E2E-RP-013 Copy Role pre-fill @e2e @org-roles @prod-safe', async ({ page }) => {
    expected('Role Name "Copy of Employee"; tree pre-ticked exactly as Employee; all groups editable (ORG-BR-914); footer buttons recorded (OI-049); closing creates nothing.');
    await openRoles(page);
    const original = await readPermissions(page, 'Employee');
    const rowsBefore = (await tableRows(page)).length;
    // 1. Copy icon on Employee
    await roleRow(page, 'Employee').locator('svg, button').last().click();
    const d = dialog(page);
    await d.waitFor({ timeout: 30_000 });
    // 2. Name and tree
    const name = await d.locator('input').first().inputValue();
    await expandAll(d);
    const ticked = await checked(d).count();
    const disabled = await checkboxes(d).evaluateAll((els) => els.filter((e) => e.disabled || e.getAttribute('aria-disabled') === 'true').length);
    // 3. Footer buttons
    const buttons = (await d.getByRole('button').allInnerTexts()).map((s) => s.trim()).filter((s) => s && s.length < 20);
    // 4. Close
    await d.getByRole('button', { name: /^(Cancel|Close)$/i }).first().click().catch(() => page.keyboard.press('Escape'));
    await pause(page, 1500);
    const rowsAfter = (await tableRows(page)).length;
    actual(`Name "${name}"; ticked ${ticked} (Employee ${original.ticked}); disabled boxes ${disabled}; footer ${buttons.join(', ')} (OI-049); rows ${rowsBefore} → ${rowsAfter}.`);
    expect(name).toBe('Copy of Employee');
    expect(ticked).toBe(original.ticked);
    expect(disabled).toBe(0);
    expect(rowsAfter).toBe(rowsBefore);
  });

  test('E2E-RP-014 Save a copied role with a change @e2e @org-roles', async ({ page }) => {
    expected('New row; its permissions = Employee\'s + View Leave Report; Employee role unchanged.');
    await openRoles(page);
    const employee = await readPermissions(page, 'Employee');
    // 1. Copy, rename, tick Reports › View Leave Report
    await roleRow(page, 'Employee').locator('svg, button').last().click();
    const d = dialog(page);
    const role = `QA Auto Copy of Employee ${stamp()}`;
    await d.locator('input').first().fill(role);
    await expandAll(d);
    await tick(d, /View Leave Report/i);
    // 2. Save
    const msg = await clickAndRead(d, /^(Add|Save|Copy|Create)$/i, 30_000);
    await pause(page, 2000);
    saveState('e2e-roles', { copyRole: role });
    test.info().annotations.push({ type: 'Created data', description: `Role ${role} (QA Auto organisation)` });
    // 3. View Permissions of the new role and of Employee
    const copy = await readPermissions(page, role);
    const employeeAfter = await readPermissions(page, 'Employee');
    actual(`Save "${msg || 'none'}"; new role ticked ${copy.ticked} (Employee ${employee.ticked}); has View Leave Report ${copy.tickedLabels.some((l) => /View Leave Report/i.test(l))}; Employee after ${employeeAfter.ticked}.`);
    expect(copy.ticked).toBe(employee.ticked + 1);
    expect(copy.tickedLabels.some((l) => /View Leave Report/i.test(l))).toBe(true);
    expect(employeeAfter.ticked).toBe(employee.ticked);
  });

  // ---------------- B14.7 Role behaviour ----------------

  test('E2E-RP-015 Roles field on Add Employee @e2e @employee @prod-safe', async ({ page }) => {
    expected('Roles* multi-select chips; Employee pre-selected; options = the roles list incl. QA Auto roles (ORG-BR-901).');
    await openRoles(page);
    const roles = (await tableRows(page)).map((r) => r.replace(/\s+(Enabled|Disabled).*$/, '').trim());
    // 1. + Add Employee; open Roles
    const form = new AddEmployeePage(page);
    await form.open();
    const label = await page.getByText(/^Roles\s*\*$/).count();
    const box = page.getByText(/^Roles\s*\*?$/).first().locator('xpath=following::*[@role="combobox"][1]');
    const chips = (await box.innerText().catch(() => '')).replace(/\s+/g, ' ');
    await box.click();
    await page.waitForTimeout(800);
    const options = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).map((s) => s.trim()).filter(Boolean);
    // 2. Cancel
    await page.keyboard.press('Escape');
    await page.goto('/app/employeeprofile/activeemployee', { waitUntil: 'domcontentloaded' });
    const missing = roles.filter((r) => !options.includes(r));
    actual(`Roles label starred ${label > 0}; pre-selected "${chips}"; options ${options.join(', ')}; roles list entries not offered: ${missing.join(', ') || 'none'}.`);
    expect(label).toBeGreaterThan(0);
    expect(chips).toMatch(/Employee/);
    expect(missing).toEqual([]);
  });

  test('E2E-RP-016 Role changes the user\'s menu @e2e @org-roles', async ({ page }) => {
    const emp = e2eLogin('QA_EMP', 'needs a QA Auto employee login holding only Employee');
    const name = process.env.E2E_QA_EMP_NAME;
    test.skip(!name, 'Test data: E2E_QA_EMP_NAME (display name of the QA Auto employee) not set.');
    const role = readState('e2e-roles').copyRole || process.env.E2E_COPY_ROLE;
    test.skip(!role, 'Test data: the "QA Auto Copy of Employee" role from E2E-RP-014 (or E2E_COPY_ROLE) not found.');
    expected('Step 3: Reports › Leave Report appears (DEP-001, DEP-026); step 4 removes it (SYS-BR-009). No Billing menu without View Billing Info (DEP-023).');
    // 1. Employee: menu
    await signInWith(page, emp);
    const before = await sidebarTree(page);
    // 2. Admin adds the copied role
    await signIn(page, 'qaAdmin');
    const add = await toggleRole(page, name, role);
    let removed = '';
    try {
      // 3. Employee logs in again
      await signInWith(page, emp);
      const during = await sidebarTree(page);
      // 4. Admin removes the role
      await signIn(page, 'qaAdmin');
      removed = await toggleRole(page, name, role);
      await signInWith(page, emp);
      const after = await sidebarTree(page);
      actual(`Before: Leave Report ${before.includes('Leave Report')}; with role ("${add || 'none'}"): Leave Report ${during.includes('Leave Report')}, Billing ${during.includes('Billing')}; after removal ("${removed || 'none'}"): Leave Report ${after.includes('Leave Report')}.`);
      expect(before).not.toContain('Leave Report');
      expect(during).toContain('Leave Report');
      expect(during).not.toContain('Billing');
      expect(after).not.toContain('Leave Report');
    } finally {
      if (!removed) test.info().annotations.push({ type: 'Clean-up', description: `Remove role ${role} from ${name} if still assigned` });
    }
  });

  test('E2E-RP-017 Reporting Manager role added automatically @e2e @org-roles', async ({ page }) => {
    const a = process.env.E2E_QA_EMP_A_NAME; const b = process.env.E2E_QA_EMP_B_NAME;
    test.skip(!a || !b, 'Test data: E2E_QA_EMP_A_NAME / E2E_QA_EMP_B_NAME (two QA Auto employees) not set.');
    expected('A now holds Reporting Manager (ORG-BR-902, DEP-018).');
    await signIn(page, 'qaAdmin');
    const list = new EmployeeListPage(page);
    const rolesOf = async (name) => {
      await list.open(); await list.searchFor(name);
      await list.openProfile(name); await pause(page, 4000);
      return (await page.getByText('Roles', { exact: true }).first().locator('xpath=following::*[@role="combobox"][1]').innerText().catch(() => '')).replace(/\s+/g, ' ');
    };
    // 1. A's roles
    const before = await rolesOf(a);
    // 2. A as B's reporting manager
    await list.open(); await list.searchFor(b);
    await list.openProfile(b); await pause(page, 4000);
    await page.getByRole('button', { name: /^Edit$/i }).first().click().catch(() => {});
    await page.getByRole('tab', { name: /Professional|Basic/i }).first().click().catch(() => {});
    await page.getByText(/Reporting Manager|Supervisor/i).first().locator('xpath=following::*[@role="combobox"][1]').click();
    await page.locator('[cmdk-item], [role=option]').filter({ hasText: a }).first().click();
    await page.keyboard.press('Escape');
    const msg = await clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Update|Save)$/i);
    test.info().annotations.push({ type: 'Created data', description: `${a} set as reporting manager of ${b} (QA Auto organisation)` });
    // 3. A's Basic tab
    const after = await rolesOf(a);
    actual(`${a} roles before "${before}"; save "${msg || 'none'}"; after "${after}".`);
    expect(msg).toMatch(/Success/i);
    expect(after).toMatch(/Reporting Manager/);
  });

  test('E2E-RP-018 Supervisor sees and approves subordinates\' leave by relationship @e2e @leave', async ({ page }) => {
    const sup = e2eLogin('SUPERVISOR', `needs the login of the Run-as employee's QA reporting manager in ${orgName()} (supervisor step in their policy)`);
    const empName = EMP_NAME();
    expected('Supervisor sees own leaves and those of the Run-as employee (marked "Sub", Approve / Reject) and no others (ORG-BR-903); approval works although the role holds only View All Leave Balance (ORG-BR-904, DEP-019).');
    // 1. The Run-as employee applies a QA Auto leave
    await signIn(page, 'employee');
    const reason = `QA Auto sup ${stamp()}`;
    const { message: applied, date: appliedOn } = await applyQaLeave(page, nextWorkday(16), reason);
    test.info().annotations.push({ type: 'Created data', description: `Leave "${reason}" by ${empName} (${orgName()}), approved by the supervisor` });
    // 2. Supervisor opens Leave Status
    await signInWith(page, sup);
    const ls = new LeaveStatusPage(page);
    await ls.open();
    await pause(page, 3000);
    const rows = await tableRows(page);
    const sub = rows.find((r) => r.includes(listFormat(appliedOn)) && r.includes(empName)) || '';   // no Reason column: by date + name
    const otherPeople = rows.filter((r) => !/Sub/.test(r) && !r.includes(empName)).length;
    // 3. Approve
    const msg = await approveLeave(page, { who: empName, date: appliedOn });
    actual(`Apply "${applied || 'none'}"; supervisor row "${sub.slice(0, 100)}"; rows not own / not subordinate ${otherPeople} (record); approve "${msg || 'none'}".`);
    expect(sub).toMatch(/Sub/);
    expect(sub).toMatch(/Approve/);
    expect(msg).toMatch(/Success|Approved/i);
  });

  test('E2E-RP-019 Admin / HR approve outside the chain; HR approval final @e2e @leave', async ({ page }) => {
    expected('"Leaves Approved Successfully"; status Approved overriding the chain; HR approval final (ORG-BR-905). HR run as Admin for now (tester\'s rule).');
    const results = [];
    for (const label of ['Admin (not in chain)', 'HR (run as Admin)']) {
      // 1 / 2. Run-as employee leave pending at the supervisor step; admin approves
      await signIn(page, 'employee');
      const reason = `QA Auto chain ${stamp()}`;
      const { message: applied, date } = await applyQaLeave(page, nextWorkday(label.startsWith('Admin') ? 18 : 20), reason);
      test.info().annotations.push({ type: 'Created data', description: `Leave "${reason}" by ${EMP_LABEL()} (${orgName()}), approved by ${label}` });
      await signIn(page, 'admin');
      const msg = await approveLeave(page, { who: EMP_NAME(), date }, { admin: true });
      // the status of that leave, with every status listed (the list shows only Pending at first)
      await pause(page, 2000);
      const filtered = await showStatus(page, 'Approved', EMP_NAME());
      const status = (await tableRows(page)).find((r) => r.includes(listFormat(date)) && r.includes(EMP_NAME())) || '';
      results.push({ label, applied, date: listFormat(date), msg, status: status.slice(0, 160), filtered, approved: /Approved/.test(status) && !/Unapproved/.test(status) });
    }
    actual(results.map((r) => `${r.label}: applied ${r.date} "${r.applied || 'none'}"; approve "${r.msg || 'none'}"; row "${r.status || (r.filtered ? 'not listed' : 'not listed (the status filter could not be opened)')}"`).join('; '));
    // HRMNest 3.7.19 says "Leave Approved Successfully" for one leave (the case text has "Leaves …", the bulk wording):
    // both are accepted and the exact words are in the result
    for (const r of results) { expect(r.msg).toMatch(/Leaves? Approved Successfully/i); expect(r.approved, `${r.label}: the leave of ${r.date} with status Approved`).toBe(true); }
  });

  test('E2E-RP-020 Assign Leave = apply on behalf @e2e @leave', async ({ page }) => {
    expected('On-behalf application created (ORG-BR-911, DEP-020); notifications SYS-MSG-013 / SYS-MSG-014; role without Assign Leave has no on-behalf option (record, OI-052).');
    // 1. Admin Apply Leave › on behalf of the Run-as employee
    await signIn(page, 'admin');
    const apply = new ApplyLeavePage(page);
    await apply.open();
    await page.getByRole('button', { name: /Switch to Admin View/i }).click().catch(() => {});
    await pause(page, 2000);
    await page.getByText(/Employee/i).first().locator('xpath=following::*[@role="combobox"][1]').click().catch(() => {});
    await page.locator('[cmdk-item], [role=option]').filter({ hasText: EMP_NAME() }).first().click();
    await page.getByRole('combobox').filter({ hasText: /Leave Type|Select/i }).first().click().catch(() => apply.leaveType.click());
    await page.locator('[cmdk-item]').first().click();
    await apply.chooseDates(nextWorkday(22));
    const reason = `QA Auto assign ${stamp()}`;
    await apply.reason.fill(reason);
    const mark = await startToasts(page);
    await apply.submit();
    const msg = await toastTexts(page, mark, 30_000, /Success|Error/i);
    test.info().annotations.push({ type: 'Created data', description: `Leave "${reason}" applied on behalf of ${EMP_NAME()} (${orgName()})` });
    // 2. Bells (SYS-MSG-013 / 014)
    await (await bell(page)).click();
    await pause(page, 2000);
    const adminBell = /applied leave on behalf of/i.test(await bodyText(page));
    await page.keyboard.press('Escape');
    // 3. A role without Assign Leave (the Run-as employee) opens Apply Leave
    await signIn(page, 'employee');
    await new ApplyLeavePage(page).open();
    const empBell = /has applied leave on your behalf/i.test(await (await bell(page)).click().then(() => page.waitForTimeout(2000)).then(() => bodyText(page)));
    await page.keyboard.press('Escape');
    const onBehalf = await page.getByRole('button', { name: /Switch to Admin View/i }).count() + await page.getByText(/on behalf/i).count();
    actual(`On-behalf apply "${msg || 'none'}"; admin bell SYS-MSG-013 ${adminBell}; employee bell SYS-MSG-014 ${empBell}; on-behalf option for a role without Assign Leave: ${onBehalf} (OI-052).`);
    expect(msg).toMatch(/Success/i);
    expect(adminBell).toBe(true);
    expect(empBell).toBe(true);
    expect(onBehalf).toBe(0);
  });

  test('E2E-RP-021 Employee sees only own attendance @e2e @attendance', async ({ page }) => {
    expected('Only own attendance shown (ORG-BR-907).');
    await signIn(page, 'employee');
    // 1. Attendance (CheckIn)
    await openMenu(page, 'Attendance', 'CheckIn', '/app/attendance/checkin');
    const checkIn = await bodyText(page);
    // Typed Today's Attendance address
    const todayBlocked = await blocked(page, '/app/attendance/today');
    const rows = todayBlocked ? [] : await tableRows(page);
    const others = rows.filter((r) => !r.includes(EMP_NAME()));
    actual(`CheckIn page shows own attendance (${/Check.?In|Check.?Out/i.test(checkIn)}); Today's Attendance by address ${todayBlocked ? 'not opened' : `OPENED with ${rows.length} rows, ${others.length} of other employees`}.`);
    expect(others).toEqual([]);
  });

  test('E2E-RP-022 Web Check-In depends on Job Type Remote, not role @e2e @attendance', async ({ page }) => {
    needsYes('E2E-RP-022', 'attendance-related employee change (QA Auto organisation)');
    const emp = e2eLogin('QA_EMP', 'needs a QA Auto employee login');
    const name = process.env.E2E_QA_EMP_NAME;
    const remote = process.env.E2E_REMOTE_JOBTYPE; const onsite = process.env.E2E_ONSITE_JOBTYPE;
    test.skip(!name || !remote || !onsite, 'Test data: E2E_QA_EMP_NAME, E2E_REMOTE_JOBTYPE and E2E_ONSITE_JOBTYPE (QA Auto job types with Remote on / off) not set.');
    expected('Web Check-In available only with Remote job type, irrespective of roles (ORG-BR-908, DEP-021).');
    const setJobType = async (jt) => {
      await signIn(page, 'qaAdmin');
      const list = new EmployeeListPage(page);
      await list.open(); await list.searchFor(name);
      await list.openProfile(name); await pause(page, 4000);
      await page.getByRole('button', { name: /^Edit$/i }).first().click().catch(() => {});
      await page.getByText(/^Job Type\s*\*?$/).first().locator('xpath=following::*[@role="combobox" or self::button][1]').click();
      await page.locator('[cmdk-item], [role=option]').filter({ hasText: jt }).first().click();
      await page.keyboard.press('Escape');
      return clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Update|Save)$/i);
    };
    const checkInButton = async () => {
      await signInWith(page, emp);
      await page.goto('/app/attendance/checkin', { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
      return page.getByRole('button', { name: /Check.?In|Check.?Out/i }).count();
    };
    // 1. Remote job type → CheckIn
    const m1 = await setJobType(remote);
    const onRemote = await checkInButton();
    // 2. Non-Remote job type  3. Reopen CheckIn
    const m2 = await setJobType(onsite);
    const onSite = await checkInButton();
    test.info().annotations.push({ type: 'Created data', description: `${name} job type now ${onsite} (was set to ${remote} first)` });
    actual(`Remote ("${m1 || 'none'}"): web check-in buttons ${onRemote}; non-Remote ("${m2 || 'none'}"): ${onSite}.`);
    expect(onRemote).toBeGreaterThan(0);
    expect(onSite).toBe(0);
  });

  test('E2E-RP-023 Project Lead Lead View @e2e @timesheets', async ({ page }) => {
    const lead = e2eLogin('PROJECT_LEAD', `needs a QA Project Lead login in ${orgName()} for "QA Auto Project" (the Run-as employee as member)`);
    const empName = EMP_NAME();
    const project = process.env.E2E_QA_PROJECT || 'QA Auto Project';
    expected('Lead views project, adds members / tasks, approves members\' timesheets (ORG-BR-909, DEP-027).');
    // 1. Lead: Timesheets › Switch to Lead View
    await signInWith(page, lead);
    await openMenu(page, 'Timesheets', 'Timesheets', '/app/timesheets/timesheets');
    await page.getByRole('button', { name: /Switch to Lead View/i }).click();
    await pause(page, 3000);
    const sees = await page.getByText(project).count();
    // 2. Add a QA task and member
    await page.getByText(project).first().click().catch(() => {});
    await pause(page, 3000);
    const taskName = `QA Auto Task ${stamp()}`;
    await page.getByRole('button', { name: /Add Task/i }).first().click().catch(() => {});
    await dialog(page).locator('input').first().fill(taskName).catch(() => {});
    const taskMsg = await clickAndRead(dialog(page), /^(Add|Save|Create)$/i, 20_000).catch(() => '');
    const addMember = await page.getByRole('button', { name: /Add Member/i }).count();
    test.info().annotations.push({ type: 'Created data', description: `Task ${taskName} in ${project} (${orgName()})` });
    // 3. The Run-as employee submits a QA timesheet; Lead approves (submission is covered in the Timesheets part)
    await openMenu(page, 'Timesheets', 'Timesheets', '/app/timesheets/timesheets');
    await page.getByRole('button', { name: /Switch to Lead View/i }).click().catch(() => {});
    await pause(page, 3000);
    const submitted = page.locator('tbody tr').filter({ hasText: empName }).filter({ hasText: /Submitted|Pending/i }).first();
    let approve = 'no submitted timesheet of the member';
    if (await submitted.count()) {
      const mark = await startToasts(page);
      await submitted.getByRole('button', { name: /Approve/i }).first().click().catch(() => submitted.click());
      await page.getByRole('button', { name: /^(Approve|Yes|Confirm)$/ }).last().click().catch(() => {});
      approve = await toastTexts(page, mark, 30_000, /Success|Error/i) || 'none';
    }
    actual(`Lead sees "${project}": ${sees > 0}; add task "${taskMsg || 'none'}"; Add Member available ${addMember > 0}; approve member timesheet: "${approve}".`);
    expect(sees).toBeGreaterThan(0);
    expect(taskMsg).toMatch(/Success/i);
    expect(addMember).toBeGreaterThan(0);
  });
});
