// ------------------------------------------------------------------
// E2E — Timesheets › Project detail, Members, Tasks (E2E-TS-015…030).
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md, part "Timesheets and ATS"
// (approved 29-Nov-2026). Reference: UserManual/Manual/C07_Timesheets.md (TMS-P-02 and its tabs / modals).
// Added, not yet run.
//
// Data: your organisation — Admin = 'admin', QA employee = the Run-as employee ('employee'). Fixture projects
// "QA Auto TS Project A" / "QA Auto TS Project B" are created here when missing (QA writes).
// Role changes made for a case are restored in finally. Member deletes run only with the tester's yes.
// ------------------------------------------------------------------
const {
  test, expect, expected, actual, signIn, openMenu, tableHeaders, tableRows,
  needsYes, startToasts, toastTexts, fill, choose, redFields, stamp,
} = require('../../utils/sanity');
const { pickDate, addDays } = require('../../utils/datePicker');
const { needEmployee } = require('../../config/environments');
const { logCleanup } = require('../../utils/timeTravel');
const {
  TimesheetProjectsPage, ProjectFormModal, ProjectDetailPage, TimesheetListPage, WeeklyTimesheetPage,
} = require('../../pages/TimesheetPages');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const NAME = () => needEmployee('NAME', 'Timesheets cases sign in and search for the Run-as employee');
const PROJECTS = TimesheetProjectsPage.URL;
const TIMESHEETS = TimesheetListPage.URL;
const PROJECT_A = 'QA Auto TS Project A';
const PROJECT_B = 'QA Auto TS Project B';
const NOTICE_EMPLOYEE = process.env.E2E_NOTICE_EMPLOYEE_NAME || '';

// ---------------- helpers (this file only) ----------------

const monday = (d) => addDays(d, -((d.getDay() + 6) % 7));
const text = async (loc) => ((await loc.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();

async function open(page, who, item, url) {
  await signIn(page, who);
  await openMenu(page, 'Timesheets', item, url);
  await pause(page, 2000);
}

/** Creates the fixture project when it is missing (Admin on the Projects page). */
async function ensureProject(page, name) {
  const projects = new TimesheetProjectsPage(page);
  if (await (await projects.projectRow(name)).count()) return;
  await projects.search('');
  await projects.addProjectButton.click();
  const modal = new ProjectFormModal(page);
  await fill(modal.root, /Project Name/i, name);
  await fill(modal.root, /Description/i, 'qa auto timesheet project');
  await pickDate(page, modal.startDate, addDays(monday(new Date()), -28));
  await pickDate(page, modal.endDate, addDays(new Date(), 28));
  const msg = await modal.add();
  if (/Success/i.test(msg)) test.info().annotations.push({ type: 'Created data', description: `Timesheet project ${name}` });
  expect(await (await projects.projectRow(name)).count(), `fixture project "${name}" exists`).toBeGreaterThan(0);
}

/** Admin: Projects page → (fixture) → project detail. */
async function openProject(page, name, { who = 'admin', create = true } = {}) {
  await open(page, who, 'Projects', PROJECTS);
  if (create) await ensureProject(page, name);
  await new TimesheetProjectsPage(page).openProject(name);
}

/** Members tab › Members button › fills the modal › save. Returns the toast. */
async function addMember(page, name, role) {
  const detail = new ProjectDetailPage(page);
  await detail.tab('Members');
  const d = await detail.openAddMember();
  await detail.chooseMember(d, name, role);
  const msg = await detail.saveMember(d, 20_000);
  if (/Success/i.test(msg)) test.info().annotations.push({ type: 'Created data', description: `Project member ${name} (${role})` });
  await detail.closeIfOpen(d);
  return msg;
}

/** Tasks tab › Tasks button › name + description › save. */
async function addTask(page, name, description) {
  const detail = new ProjectDetailPage(page);
  await detail.tab('Tasks');
  const d = await detail.openAddTask();
  await detail.fillTask(d, name, description);
  const msg = await detail.saveTask(d, 20_000);
  if (/Success/i.test(msg)) test.info().annotations.push({ type: 'Created data', description: `Task ${name}` });
  await detail.closeIfOpen(d);
  return msg;
}

/** Makes sure the Run-as employee is a member of the project with the given role (Admin, on the project page). */
async function ensureMember(page, role) {
  const detail = new ProjectDetailPage(page);
  await detail.tab('Members');
  const row = detail.memberRow(NAME());
  if (!(await row.count())) return addMember(page, NAME(), role);
  if (!new RegExp(role, 'i').test(await text(row))) return detail.setRole(NAME(), role);
  return 'already set';
}

test.describe('E2E › Timesheets › Project detail', () => {
  test.slow();

  test('E2E-TS-015 Header card, tabs and the context button @e2e @timesheets @prod-safe', async ({ page }) => {
    expected('Header card with a pencil; tabs Details, Members, Tasks; the top-right button reads Project on Details, Members on Members and Tasks on Tasks.');
    await openProject(page, PROJECT_A, { create: false }).catch(() => {});
    test.skip(!/\/projects\/[^/]+\/[^/]+/.test(page.url()), `Test data: "${PROJECT_A}" does not exist yet (E2E-TS-009).`);
    const detail = new ProjectDetailPage(page);
    const pencil = await detail.headerPencils.count();
    const buttons = {};
    for (const t of ['Details', 'Members', 'Tasks']) {
      await detail.tab(t);
      const label = { Details: 'Project', Members: 'Members', Tasks: 'Tasks' }[t];
      buttons[t] = await detail.contextButton(label).isVisible().catch(() => false);
    }
    actual(`Pencil icons on header: ${pencil}; context button per tab: ${JSON.stringify(buttons)}.`);
    expect(pencil).toBeGreaterThan(0);
    expect(buttons).toEqual({ Details: true, Members: true, Tasks: true });
  });

  test('E2E-TS-016 Edit the project from the header pencil @e2e @timesheets', async ({ page }) => {
    expected('An edit form opens prefilled (fields recorded, OI-544); after saving, header card and Details show "Qa Auto Header Edit" and the Projects list row is updated.');
    await openProject(page, PROJECT_B);
    // 2. Pencil on the header card
    const detail = new ProjectDetailPage(page);
    await detail.headerPencils.first().click();
    const modal = new ProjectFormModal(page);
    await modal.root.waitFor({ timeout: 30_000 });
    const fields = await text(modal.root);
    // 3. Description, 4. Save
    await fill(modal.root, /Description/i, 'qa auto header edit');
    const msg = await modal.update();
    await pause(page, 2000);
    const header = await text(detail.main);
    await open(page, 'admin', 'Projects', PROJECTS);
    const row = await text(await new TimesheetProjectsPage(page).projectRow(PROJECT_B));
    actual(`Edit form: ${fields.slice(0, 300)} (OI-544); message "${msg || 'none'}"; page shows "Qa Auto Header Edit": ${header.includes('Qa Auto Header Edit')}; list row ${row}.`);
    expect(fields).toContain(PROJECT_B);
    expect(header).toContain('Qa Auto Header Edit');
    expect(row).toContain(PROJECT_B);
  });

  test('E2E-TS-017 Details content and Employee Count @e2e @timesheets @prod-safe', async ({ page }) => {
    expected('Details shows Project ID, Project Name, Description (Title Case), Start / End Date and Employee Count; Employee Count = members = "N Total" on Members = Employee Count on the Projects list.');
    await open(page, 'admin', 'Projects', PROJECTS);
    const projects = new TimesheetProjectsPage(page);
    const detail = new ProjectDetailPage(page);
    const row = await projects.projectRow(PROJECT_A);
    test.skip(!(await row.count()), `Test data: "${PROJECT_A}" does not exist yet (E2E-TS-009).`);
    const h = await tableHeaders(page);
    const cells = await row.locator('td').allInnerTexts();
    const listCount = Number((cells[h.findIndex((x) => /Employee Count/i.test(x))] || '').trim());
    await projects.nameLink(row, PROJECT_A).click();
    await pause(page, 3000);
    await detail.tab('Details');
    const details = await text(detail.main);
    const detailCount = Number((details.match(/Employee Count\s*:?\s*(\d+)/i) || [])[1] ?? NaN);
    await detail.tab('Members');
    const n = await detail.total();
    const rows = (await tableRows(page)).filter((r) => !/No data/i.test(r)).length;
    actual(`Details: ${details.slice(0, 300)}; Employee Count Details ${detailCount}, Members "${n} Total" (${rows} rows), list ${listCount}.`);
    for (const t of [/Project ID/i, /Project Name/i, /Description/i, /Start Date/i, /End Date/i, /Employee Count/i]) expect(details).toMatch(t);
    expect(details).toContain('Qa Auto Timesheet Project');
    expect(detailCount).toBe(n);
    expect(n).toBe(rows);
    expect(listCount).toBe(n);
  });

  test('E2E-TS-018 Members tab layout @e2e @timesheets @prod-safe', async ({ page }) => {
    expected('Columns Member Name and Member Role, a counter "N Total", edit and delete icons on each row, a Members button at the top right; an empty project shows "0 Total".');
    await openProject(page, PROJECT_A, { create: false }).catch(() => {});
    test.skip(!/\/projects\/[^/]+\/[^/]+/.test(page.url()), `Test data: "${PROJECT_A}" does not exist yet (E2E-TS-009).`);
    const detail = new ProjectDetailPage(page);
    await detail.tab('Members');
    const h = await tableHeaders(page);
    const n = await detail.total();
    const icons = await detail.rowIcons(detail.rows.first()).count().catch(() => 0);
    const btn = await detail.contextButton('Members').isVisible().catch(() => false);
    actual(`Columns ${h.join(' | ')}; counter "${n} Total"; icons in first row ${icons}; Members button ${btn}.`);
    expect(h.join(' | ')).toMatch(/Member Name/i);
    expect(h.join(' | ')).toMatch(/Member Role/i);
    expect(Number.isNaN(n)).toBe(false);
    expect(btn).toBe(true);
    if (n > 0) expect(icons).toBeGreaterThanOrEqual(2);
  });

  test('E2E-TS-019 Delete a member @e2e @timesheets', async ({ page }) => {
    needsYes('E2E-TS-019', 'delete: removes the Run-as employee from QA Auto TS Project B');
    expected('Confirmation appears (text and message recorded, OI-545); row removed, "0 Total", Employee Count drops by 1 on Details and the list; Project B is no longer offered to the Run-as employee ("No active projects assigned for this period." if no other project).');
    // Precondition: The Run-as employee is Project B's only member (QA write)
    await openProject(page, PROJECT_B);
    await ensureMember(page, 'Employee');
    const detail = new ProjectDetailPage(page);
    await detail.tab('Members');
    const before = await detail.total();
    // 1. Delete icon on the Run-as employee's row
    await detail.rowIcons(detail.memberRow(NAME())).last().click();
    // 2. Confirmation
    const confirmText = await text(detail.confirmBox);
    const mark = await startToasts(page);
    await detail.confirmYesButton.click();
    const msg = await toastTexts(page, mark, 30_000);
    await pause(page, 2000);
    const after = await detail.total();
    // 3. Details and the list
    await detail.tab('Details');
    const detailCount = await detail.employeeCount();
    await open(page, 'admin', 'Projects', PROJECTS);
    const listRow = await text(await new TimesheetProjectsPage(page).projectRow(PROJECT_B));
    // 4. As the Run-as employee, + Timesheet
    await open(page, 'employee', 'Timesheets', TIMESHEETS);
    await new TimesheetListPage(page).startNew();
    const grid = new WeeklyTimesheetPage(page);
    const offered = await grid.main.getByText(PROJECT_B).count();
    const empty = await grid.noActiveProjects.count();
    actual(`Confirmation "${confirmText}"; message "${msg || 'none'}" (OI-545); "${before} Total" → "${after} Total"; Details Employee Count ${detailCount}; list row ${listRow}; Project B offered to the Run-as employee ${offered > 0}; empty-state text ${empty > 0}.`);
    expect(confirmText).not.toBe('');
    expect(after).toBe(before - 1);
    expect(after).toBe(0);
    expect(detailCount).toBe(0);
    expect(offered).toBe(0);
  });

  test('E2E-TS-020 Add Member modal: options and locked project @e2e @timesheets @prod-safe', async ({ page }) => {
    test.skip(!NOTICE_EMPLOYEE, 'Test data: set E2E_NOTICE_EMPLOYEE_NAME to a notice-period employee in your organisation (only looked at, never added).');
    expected('Member Name lists all active employees incl. existing members and notice-period employees (DEP-404); Member Role offers exactly "Project Lead" and "Employee"; Project Name shows "QA Auto TS Project A" and is locked; a save button is present (label recorded, OI-545).');
    await openProject(page, PROJECT_A, { create: false }).catch(() => {});
    test.skip(!/\/projects\/[^/]+\/[^/]+/.test(page.url()), `Test data: "${PROJECT_A}" does not exist yet (E2E-TS-009).`);
    const detail = new ProjectDetailPage(page);
    await detail.tab('Members');
    const members = (await tableRows(page)).map((r) => r.split(/\s(Project Lead|Employee)\b/)[0].trim()).filter(Boolean);
    // 1. Members button
    const d = await detail.openAddMember();
    // 2. Member Name options
    await detail.memberPicker(d, /Member Name/i).click();
    await page.waitForTimeout(800);
    const names = await detail.options.allInnerTexts();
    await page.keyboard.press('Escape');
    // 3. Member Role options
    await detail.memberPicker(d, /Member Role/i).click();
    await page.waitForTimeout(800);
    const roles = (await detail.options.allInnerTexts()).map((x) => x.trim());
    await page.keyboard.press('Escape');
    // 4. Project Name locked
    const proj = detail.lockedProjectField(d);
    const projValue = await proj.inputValue().catch(async () => text(proj));
    const locked = await proj.evaluate((e) => e.disabled || e.readOnly || e.getAttribute('aria-disabled') === 'true').catch(() => null);
    const buttons = (await d.getByRole('button').allInnerTexts()).map((x) => x.trim()).filter(Boolean);
    // 5. Close without saving
    await page.keyboard.press('Escape');
    actual(`Member Name options ${names.length} (members ${members.join(', ') || 'none'} listed: ${members.every((m) => names.some((n) => n.includes(m)))}; notice employee listed: ${names.some((n) => n.includes(NOTICE_EMPLOYEE))}); roles ${roles.join(', ')}; Project Name "${projValue}" locked ${locked}; buttons ${buttons.join(', ')} (OI-545).`);
    expect(names.some((n) => n.includes(NOTICE_EMPLOYEE))).toBe(true);
    for (const m of members) expect(names.some((n) => n.includes(m))).toBe(true);
    expect([...roles].sort()).toEqual(['Employee', 'Project Lead']);
    expect(projValue).toContain(PROJECT_A);
    expect(locked).toBe(true);
    expect(buttons.some((b) => /Add|Save|Submit/i.test(b))).toBe(true);
  });

  test('E2E-TS-021 Add the Run-as employee as Employee @e2e @timesheets', async ({ page }) => {
    expected('Toast "Project Member Added Successfully"; row <Run-as employee> / Employee and "1 Total"; Employee Count 1 on Details and on the Projects list.');
    await openProject(page, PROJECT_A);
    const detail = new ProjectDetailPage(page);
    await detail.tab('Members');
    const before = await detail.total();
    test.skip(before !== 0, `Precondition: "${PROJECT_A}" must have 0 members (it has ${before}; already set up on an earlier run).`);
    // 1–2. Member Name = the Run-as employee, Role = Employee, save
    const msg = await addMember(page, NAME(), 'Employee');
    await detail.tab('Members');
    const row = await text(detail.memberRow(NAME()));
    const n = await detail.total();
    // 3. Details and list
    await detail.tab('Details');
    const detailCount = await detail.employeeCount();
    await open(page, 'admin', 'Projects', PROJECTS);
    const listRow = await text(await new TimesheetProjectsPage(page).projectRow(PROJECT_A));
    actual(`Toast "${msg || 'none'}"; row "${row}"; "${n} Total"; Details Employee Count ${detailCount}; list row ${listRow}.`);
    expect(msg).toMatch(/Project Member Added Successfully/i);
    expect(row).toMatch(/Employee/);
    expect(n).toBe(1);
    expect(detailCount).toBe(1);
    expect(listRow).toMatch(/\b1\b/);
  });

  test('E2E-TS-022 An existing member cannot be added twice @e2e @timesheets @negative', async ({ page }) => {
    expected('Error toast "Already Exist in Project"; member list unchanged (same Total, role Employee).');
    await openProject(page, PROJECT_A);
    await ensureMember(page, 'Employee');
    const detail = new ProjectDetailPage(page);
    await detail.tab('Members');
    const before = await detail.total();
    // 1–2. The Run-as employee again, role Project Lead
    const msg = await addMember(page, NAME(), 'Project Lead');
    await detail.tab('Members');
    const after = await detail.total();
    const row = await text(detail.memberRow(NAME()));
    actual(`Toast "${msg || 'none'}"; "${before} Total" → "${after} Total"; row "${row}".`);
    expect(msg).toMatch(/Already Exist in Project/i);
    expect(after).toBe(before);
    expect(row).toMatch(/Employee/);
    expect(row).not.toMatch(/Project Lead/);
  });

  test('E2E-TS-023 Required fields in Add Member @e2e @timesheets @negative @prod-safe', async ({ page }) => {
    expected('Blank, name-only and role-only saves are all refused; no member added (message / highlighting recorded, OI-545; TMS-VR-005).');
    await openProject(page, PROJECT_A, { create: false }).catch(() => {});
    test.skip(!/\/projects\/[^/]+\/[^/]+/.test(page.url()), `Test data: "${PROJECT_A}" does not exist yet (E2E-TS-009).`);
    const detail = new ProjectDetailPage(page);
    await detail.tab('Members');
    const before = await detail.total();
    const results = [];
    for (const [label, name, role] of [['blank', null, null], ['name only', NAME(), null], ['role only', null, 'Employee']]) {
      const d = await detail.openAddMember();
      if (name) await choose(d, /Member Name/i, name).catch(() => {});
      if (role) await choose(d, /Member Role/i, role).catch(() => {});
      const msg = await detail.saveMember(d, 8000).catch(() => 'button disabled');
      const red = await redFields(d).catch(() => 0);
      results.push(`${label}: "${msg || 'none'}", red ${red}`);
      await detail.closeIfOpen(d);
      await page.waitForTimeout(800);
    }
    const after = await detail.total();
    actual(`${results.join('; ')}; "${before} Total" → "${after} Total" (OI-545).`);
    for (const r of results) expect(r).not.toMatch(/Success/i);
    expect(after).toBe(before);
  });

  test('E2E-TS-024 Promote a member to Project Lead @e2e @timesheets', async ({ page }) => {
    expected('Update Member opens with Member Role prefilled "Employee" (other fields recorded, OI-545); toast "Project Member Updated Successfully"; row shows Project Lead; the Run-as employee now sees Switch to Lead View (DEP-403).');
    await openProject(page, PROJECT_A);
    await ensureMember(page, 'Employee');
    // 1–2. Edit icon › read the modal
    const detail = new ProjectDetailPage(page);
    await detail.tab('Members');
    const d = await detail.openEditMember(NAME());
    const modal = await text(d);
    // 3–4. Project Lead › Update
    await choose(d, /Member Role/i, 'Project Lead');
    const msg = await detail.updateMember(d);
    await detail.tab('Members');
    const row = await text(detail.memberRow(NAME()));
    // 5. As the Run-as employee
    await open(page, 'employee', 'Timesheets', TIMESHEETS);
    const lead = await new TimesheetListPage(page).switchToLeadView.count();
    logCleanup(`E2E-TS-024: ${NAME()} is Project Lead of ${PROJECT_A} — E2E-TS-025 demotes her; demote by hand if it did not run.`);
    actual(`Modal: ${modal.slice(0, 200)} (OI-545); toast "${msg || 'none'}"; row "${row}"; Switch to Lead View for the Run-as employee: ${lead > 0}.`);
    expect(modal).toMatch(/Update Member/i);
    expect(modal).toMatch(/Employee/);
    expect(msg).toMatch(/Project Member Updated Successfully/i);
    expect(row).toMatch(/Project Lead/);
    expect(lead).toBeGreaterThan(0);
  });

  test('E2E-TS-025 Demote a Project Lead back to Employee @e2e @timesheets', async ({ page }) => {
    expected('Toast "Project Member Updated Successfully"; Switch to Lead View no longer shown to the Run-as employee (unless she leads another project).');
    await openProject(page, PROJECT_A);
    await ensureMember(page, 'Project Lead');
    // 1. Edit › Employee › Update
    const msg = await new ProjectDetailPage(page).setRole(NAME(), 'Employee');
    // 2. As the Run-as employee, reload Timesheets
    await open(page, 'employee', 'Timesheets', TIMESHEETS);
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const lead = await new TimesheetListPage(page).switchToLeadView.count();
    actual(`Toast "${msg || 'none'}"; Switch to Lead View still shown: ${lead > 0} (shown only if she leads another project).`);
    expect(msg).toMatch(/Project Member Updated Successfully/i);
    expect(lead).toBe(0);
  });

  test('E2E-TS-026 Tasks tab layout and task controls @e2e @timesheets @prod-safe', async ({ page }) => {
    expected('Columns Task ID, Task Name, Task Description; a "N Total" counter; a Tasks button top right; row edit / delete controls recorded (OI-545).');
    await openProject(page, PROJECT_A, { create: false }).catch(() => {});
    test.skip(!/\/projects\/[^/]+\/[^/]+/.test(page.url()), `Test data: "${PROJECT_A}" does not exist yet (E2E-TS-009).`);
    const detail = new ProjectDetailPage(page);
    await detail.tab('Tasks');
    const h = await tableHeaders(page);
    const n = await detail.total();
    const btn = await detail.contextButton('Tasks').isVisible().catch(() => false);
    const controls = await detail.rowIcons(detail.rows.first()).count().catch(() => 0);
    actual(`Columns ${h.join(' | ')}; "${n} Total"; Tasks button ${btn}; controls in first row ${controls} (OI-545, recorded).`);
    for (const c of [/Task ID/i, /Task Name/i, /Task Description/i]) expect(h.join(' | ')).toMatch(c);
    expect(Number.isNaN(n)).toBe(false);
    expect(btn).toBe(true);
  });

  test('E2E-TS-027 Add tasks: IDs in sequence, duplicate names allowed @e2e @timesheets', async ({ page }) => {
    expected('Each save shows "Task Added Successfully"; IDs TA001, TA002, TA003 (next in sequence when the project already has tasks); counter +3; the duplicate name "QA Auto Task 1" is accepted.');
    await openProject(page, PROJECT_A);
    const detail = new ProjectDetailPage(page);
    await detail.tab('Tasks');
    const start = await detail.total();
    const ids0 = await detail.taskIds();
    const max0 = Math.max(0, ...ids0.map((x) => Number(x.slice(2))));
    // 1–3. Task 1, Task 2, Task 1 again
    const msgs = [];
    msgs.push(await addTask(page, 'QA Auto Task 1', 'QA Auto first task'));
    msgs.push(await addTask(page, 'QA Auto Task 2', 'QA Auto second task'));
    msgs.push(await addTask(page, 'QA Auto Task 1', 'QA Auto duplicate name'));
    await detail.tab('Tasks');
    const ids = await detail.taskIds();
    const n = await detail.total();
    const expectedIds = [1, 2, 3].map((i) => `TA${String(max0 + i).padStart(3, '0')}`);
    actual(`Toasts ${msgs.map((m) => `"${m || 'none'}"`).join(', ')}; IDs before ${ids0.join(',') || 'none'}, now ${ids.join(',')}; "${start} Total" → "${n} Total".`);
    for (const m of msgs) expect(m).toMatch(/Task Added Successfully/i);
    for (const id of expectedIds) expect(ids).toContain(id);
    expect(n).toBe(start + 3);
  });

  test('E2E-TS-028 Task IDs restart in every project @e2e @timesheets', async ({ page }) => {
    expected('The first task of a project with no tasks gets TA001 (not the next number of another project).');
    await openProject(page, PROJECT_B);
    const detail = new ProjectDetailPage(page);
    await detail.tab('Tasks');
    let project = PROJECT_B;
    if ((await detail.total()) > 0) {
      // Project B already has tasks from an earlier run: use a fresh QA project with no tasks.
      project = `QA Auto TS TaskID ${stamp()}`;
      await openProject(page, project);
      await detail.tab('Tasks');
    }
    // 1. Add "QA Auto Task B1"
    const msg = await addTask(page, 'QA Auto Task B1', 'QA Auto project B task');
    await detail.tab('Tasks');
    const ids = await detail.taskIds();
    actual(`Project "${project}": toast "${msg || 'none'}"; IDs ${ids.join(', ')}.`);
    expect(msg).toMatch(/Task Added Successfully/i);
    expect(ids).toEqual(['TA001']);
  });

  test('E2E-TS-029 Required fields in Add Tasks @e2e @timesheets @negative @prod-safe', async ({ page }) => {
    expected('Blank, name-only and description-only saves are refused; no task or new ID created (message recorded, OI-545; TMS-VR-007).');
    await openProject(page, PROJECT_A, { create: false }).catch(() => {});
    test.skip(!/\/projects\/[^/]+\/[^/]+/.test(page.url()), `Test data: "${PROJECT_A}" does not exist yet (E2E-TS-009).`);
    const detail = new ProjectDetailPage(page);
    await detail.tab('Tasks');
    const before = await detail.taskIds();
    const results = [];
    for (const [label, name, desc] of [['blank', '', ''], ['name only', 'QA Auto Task X', ''], ['description only', '', 'QA Auto description only']]) {
      const msg = await addTask(page, name, desc).catch(() => 'button disabled');
      results.push(`${label}: "${msg || 'none'}"`);
    }
    await detail.tab('Tasks');
    const after = await detail.taskIds();
    actual(`${results.join('; ')}; IDs ${before.length} → ${after.length} (OI-545).`);
    for (const r of results) expect(r).not.toMatch(/Success/i);
    expect(after).toEqual(before);
  });

  test('E2E-TS-030 A Project Lead manages members and tasks @e2e @timesheets', async ({ page }) => {
    expected('Intended: the Lead can view projects, add tasks ("Task Added Successfully") and open Add Member (TMS-BR-007). Any access refusal is recorded as a finding candidate (OI-540).');
    // Precondition: The Run-as employee is Project Lead of Project A (restored to Employee afterwards)
    await openProject(page, PROJECT_A);
    await ensureMember(page, 'Project Lead');
    try {
      // 1. As the Run-as employee, Timesheets › Projects (menu or URL)
      await signIn(page, 'employee');
      await openMenu(page, 'Timesheets', 'Projects', PROJECTS);
      await pause(page, 2500);
      const listed = await page.getByText(PROJECT_A, { exact: true }).count();
      // 2. Open Project A
      if (listed) { await page.getByText(PROJECT_A, { exact: true }).first().click(); await pause(page, 3000); }
      // 3. Tasks › add "QA Auto Lead Task"
      const msg = listed ? await addTask(page, 'QA Auto Lead Task', 'QA Auto task added by the lead').catch((e) => `refused (${e.message.slice(0, 40)})`) : 'project not reachable';
      // 4. Members › Members (do not save)
      let addMemberOpens = false;
      if (listed) {
        const detail = new ProjectDetailPage(page);
        await detail.tab('Members');
        await detail.contextButton('Members').click().catch(() => {});
        addMemberOpens = await detail.dialog.isVisible().catch(() => false);
        await page.keyboard.press('Escape');
      }
      actual(`Lead sees "${PROJECT_A}" in Projects: ${listed > 0}; add task "${msg || 'none'}"; Add Member opens: ${addMemberOpens}. Refusals are finding candidates (OI-540).`);
      expect(listed).toBeGreaterThan(0);
      expect(msg).toMatch(/Task Added Successfully/i);
      expect(addMemberOpens).toBe(true);
    } finally {
      await openProject(page, PROJECT_A).catch(() => {});
      await new ProjectDetailPage(page).setRole(NAME(), 'Employee').catch(() => logCleanup(`E2E-TS-030: set ${NAME()} back to Employee on ${PROJECT_A} (automatic restore failed).`));
    }
  });
});
