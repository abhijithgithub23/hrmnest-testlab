// ------------------------------------------------------------------
// E2E — Timesheets › Timesheets list: User View, Admin View, Lead View (E2E-TS-031…036, 039…041).
// E2E-TS-037 / 038 (Admin 👁 on a pending timesheet) are in 08-timesheets-3-weekly.spec.js, right
// after the submit they need. Files run one at a time in name order (1 projects → 2 detail → 3 weekly → 4 list).
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md, part "Timesheets and ATS"
// (approved 29-Nov-2026). Reference: UserManual/Manual/C07_Timesheets.md (TMS-P-03 and tabs T1–T3).
// Added, not yet run.
//
// Data: your organisation — Admin = 'admin', QA employee = the Run-as employee ('employee'), project "QA Auto TS Project A".
// The weekly chain (save / submit / reject / approve) lives in 08-timesheets-weekly.spec.js and
// stores the timesheet it works on in run state "e2e-ts-week"; the cases here read it.
// Cases where the Admin is also a member of Project A need E2E_TS_ADMIN_MEMBER_NAME (the Admin's
// employee name in your organisation). Lead cases promote the Run-as employee on Project A and restore her to Employee.
// ------------------------------------------------------------------
const {
  test, expect, expected, actual, failureType, signIn, openMenu, tableHeaders, tableRows,
  startToasts, toastTexts, fill, choose, clickAndRead,
} = require('../../utils/sanity');
const { pickDate, addDays } = require('../../utils/datePicker');
const { needEmployee } = require('../../config/environments');
const { readState } = require('../../utils/runState');
const { logCleanup } = require('../../utils/timeTravel');
const {
  TimesheetProjectsPage, ProjectDetailPage, TimesheetListPage, WeeklyTimesheetPage,
} = require('../../pages/TimesheetPages');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const NAME = () => needEmployee('NAME', 'Timesheets cases sign in and search for the Run-as employee');
const ADMIN_MEMBER = process.env.E2E_TS_ADMIN_MEMBER_NAME || '';
const PROJECTS = TimesheetProjectsPage.URL;
const TIMESHEETS = TimesheetListPage.URL;
const PROJECT_A = 'QA Auto TS Project A';
const STATUSES = ['Pending Submission', 'Pending Lead Approval', 'Pending Admin Approval', 'Approved', 'Rejected', 'Cancelled'];

// ---------------- helpers (this file only) ----------------

const text = async (loc) => ((await loc.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
const statusOf = (row) => STATUSES.find((s) => row.includes(s)) || '';

async function open(page, who) {
  await signIn(page, who);
  await openMenu(page, 'Timesheets', 'Timesheets', TIMESHEETS);
  await pause(page, 2500);
}

/** Admin: sets the Run-as employee's role on Project A (Members tab › edit icon). Returns the toast. */
async function setRunAsRole(page, role) {
  await signIn(page, 'admin');
  await openMenu(page, 'Timesheets', 'Projects', PROJECTS);
  const projects = new TimesheetProjectsPage(page);
  const detail = new ProjectDetailPage(page);
  await projects.filter(PROJECT_A);
  await projects.nameLink(projects.rowMatching(PROJECT_A), PROJECT_A).click();
  await pause(page, 3000);
  await detail.tab('Members');
  const row = detail.memberRow(NAME());
  if (!(await row.count())) return 'not a member';
  if (new RegExp(role, 'i').test(await text(row))) return 'already set';
  await detail.rowIcons(row).first().click();
  await choose(detail.dialog, /Member Role/i, role);
  return detail.updateMember(detail.dialog);
}

test.describe('E2E › Timesheets › Timesheets list', () => {
  test.slow();

  test('E2E-TS-031 Employee-role page and menu @e2e @timesheets', async ({ page }) => {
    expected('Menu shows Timesheets › Timesheets only (no Projects); help "Track your work hours and submit time entries"; + Timesheet and own table; no Switch to Admin View / Lead View; the Projects URL is refused or empty (recorded).');
    // 1. Sign in as the Run-as employee
    await signIn(page, 'employee');
    // 2. Timesheets menu
    const nav = page.locator('nav, aside').first();
    await nav.getByRole('button', { name: /^\s*Timesheets\s*$/i }).first().click().catch(() => {});
    await page.waitForTimeout(800);
    const projectsLink = await nav.getByRole('link', { name: /^\s*Projects\s*$/i }).count();
    // 3. Timesheets › Timesheets, ⓘ
    await openMenu(page, 'Timesheets', 'Timesheets', TIMESHEETS);
    await pause(page, 2500);
    const list = new TimesheetListPage(page);
    await list.infoIcon.hover().catch(() => {});
    const help = await list.helpText.count();
    const add = await list.addTimesheetButtons.count();
    const admin = await list.switchToAdminView.count();
    const lead = await list.switchToLeadView.count();
    // 4. Projects by URL
    await page.goto(PROJECTS, { waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const projRows = (await tableRows(page)).filter((r) => /\bP\d{4}\b/.test(r)).length;
    const addProject = await new TimesheetProjectsPage(page).addProjectButtons.count();
    actual(`Projects in menu ${projectsLink}; help ${help}; + Timesheet ${add}; Admin View ${admin}; Lead View ${lead}; Projects URL → ${page.url()}, project rows ${projRows}, + Project ${addProject} (recorded).`);
    expect(projectsLink).toBe(0);
    expect(help).toBeGreaterThan(0);
    expect(add).toBeGreaterThan(0);
    expect(admin).toBe(0);
    expect(lead).toBe(0);
    expect(projRows + addProject).toBe(0);
  });

  test('E2E-TS-032 Admin header buttons and view switch @e2e @timesheets @prod-safe', async ({ page }) => {
    expected('User View shows + Timesheet and Switch to Admin View, columns Tasks, Week Start Date, Week End Date, Weekly Hours, Status; the switch shows Admin View; switching back restores the User View.');
    // 1. Timesheets › Timesheets
    await open(page, 'admin');
    const list = new TimesheetListPage(page);
    const add = await list.addTimesheetButtons.count();
    const user = (await tableHeaders(page)).join(' | ');
    // 2. Switch to Admin View
    await list.switchToAdmin();
    const adminTabs = await list.pendingApprovalTabs.count();
    // 3. Switch back
    await list.switchBackButton.click().catch(() => {});
    await pause(page, 3000);
    const back = (await tableHeaders(page)).join(' | ');
    const addBack = await list.addTimesheetButtons.count();
    actual(`User View: + Timesheet ${add}, columns ${user}; Admin View Pending Approval tab ${adminTabs}; after switching back: columns ${back}, + Timesheet ${addBack}.`);
    expect(add).toBeGreaterThan(0);
    for (const c of [/Tasks/i, /Week Start Date/i, /Week End Date/i, /Weekly Hours/i, /Status/i]) expect(user).toMatch(c);
    expect(adminTabs).toBeGreaterThan(0);
    expect(back).toBe(user);
    expect(addBack).toBeGreaterThan(0);
  });

  test('E2E-TS-033 Status values and list order @e2e @timesheets', async ({ page }) => {
    expected('Only "Pending Submission", "Pending Lead Approval", "Pending Admin Approval", "Approved", "Rejected" (and "Cancelled", OI-543) appear; after every save, submit or recall the updated timesheet moves to the top (TMS-BR-018).');
    const st = readState('e2e-ts-week');
    test.skip(!st.weekLabel, 'Needs the weekly chain (E2E-TS-045…049, 057) of 08-timesheets-weekly.spec.js in this run.');
    // 1. As the Run-as employee, read the list
    await open(page, 'employee');
    const rows = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    const statuses = rows.map((r) => statusOf(r) || `UNKNOWN: ${r.slice(-40)}`);
    const tops = st.topAfterAction || {};
    actual(`Statuses: ${[...new Set(statuses)].join(', ')}; top row after each chain action (recorded by the chain): ${JSON.stringify(tops)}.`);
    for (const s of statuses) expect(STATUSES).toContain(s);
    for (const [action, top] of Object.entries(tops)) expect(top, `updated timesheet on top after ${action}`).toBe(true);
  });

  test('E2E-TS-034 User View columns and row actions per status @e2e @timesheets @prod-safe', async ({ page }) => {
    expected('Tasks = project name; Week Start a Monday, Week End a Sunday; Weekly Hours hh:mm; Pending Submission: only the pencil, row body does nothing, pencil opens /edittimesheet/<id>/<week>/<employee> with saved hours and comment; Approved: no action.');
    await open(page, 'employee');
    const list = new TimesheetListPage(page);
    const grid = new WeeklyTimesheetPage(page);
    const pending = list.row('Pending Submission');
    const approved = list.row('Approved');
    test.skip(!(await pending.count()) || !(await approved.count()), 'Test data: The Run-as employee needs a Pending Submission row and an Approved row (weekly chain).');
    const rowText = await text(pending);
    const dates = (rowText.match(/\d{2}\/\d{2}\/\d{4}/g) || []).map((x) => { const [d, m, y] = x.split('/').map(Number); return new Date(y, m - 1, d); });
    const hours = (rowText.match(/\b\d{2}:\d{2}\b/) || [''])[0];
    const pendingActions = await list.rowActions(pending).count();
    const approvedActions = await list.rowActions(approved).count();
    // 2. Click the row body
    const before = page.url();
    await list.rowBody(pending).click(); await pause(page, 2000);
    const bodyNavigates = page.url() !== before;
    if (bodyNavigates) { await page.goBack(); await pause(page, 3000); }
    // 3. Pencil
    await list.rowActions(list.row('Pending Submission')).first().click();
    await pause(page, 4000);
    const url = page.url();
    const values = await grid.inputs.evaluateAll((els) => els.map((e) => e.value).filter((v) => /\d{1,2}:\d{2}/.test(v)));
    const comment = await grid.userCommentsInput.inputValue().catch(() => '');
    actual(`Row "${rowText}"; dates ${dates.map((d) => d.toDateString()).join(' – ')}; hours "${hours}"; actions pending ${pendingActions}, approved ${approvedActions}; row body navigates ${bodyNavigates}; pencil → ${url}; hours ${values.join(',')}; comment "${comment}".`);
    expect(rowText).toMatch(/QA Auto|Project/i);
    expect(dates[0]?.getDay()).toBe(1);
    expect(dates[1]?.getDay()).toBe(0);
    expect(hours).toMatch(/^\d{2}:\d{2}$/);
    expect(pendingActions).toBe(1);
    expect(bodyNavigates).toBe(false);
    expect(url).toMatch(/\/edittimesheet\/[^/]+\/[^/]+\/[^/]+/);
    expect(values.length).toBeGreaterThan(0);
    expect(approvedActions).toBe(0);
  });

  test('E2E-TS-035 "OWN" chip and Recall on the Admin\'s own timesheet @e2e @timesheets', async ({ page }) => {
    test.skip(!ADMIN_MEMBER, 'Test data: set E2E_TS_ADMIN_MEMBER_NAME (the Admin as an Employee member of QA Auto TS Project A with a submitted week).');
    expected('Admin\'s own row shows the project name with an "OWN" chip, Weekly Hours (e.g. "06:00"), Status "Pending Admin Approval" and a Recall button.');
    // 1. As Admin, User View
    await open(page, 'admin');
    const list = new TimesheetListPage(page);
    const own = list.row(/OWN/, 'Pending Admin Approval');
    test.skip(!(await own.count()), 'Precondition: the Admin\'s own timesheet must be submitted (Pending Admin Approval) — run E2E-TS-040 first.');
    const row = await text(own);
    const recall = await list.recallButton(own).count();
    actual(`Own row "${row}"; Recall ${recall}.`);
    expect(row).toContain(PROJECT_A);
    expect(row).toMatch(/OWN/);
    expect(row).toMatch(/\b\d{2}:\d{2}\b/);
    expect(recall).toBe(1);
  });

  test('E2E-TS-036 Admin View layout and Pending Approval count @e2e @timesheets @prod-safe', async ({ page }) => {
    expected('Tabs Timesheets and Pending Approval (n), n = timesheets awaiting approval (+1 after the Run-as employee\'s submit); columns Employee ID, Name, Tasks, Week Start, Week End, Weekly Hours, Status, 👁; Status is a button; the Run-as employee\'s row is listed.');
    const st = readState('e2e-ts-week');
    // 1. Switch to Admin View
    await open(page, 'admin');
    const list = new TimesheetListPage(page);
    await list.switchToAdmin();
    // 2. Timesheets tab
    const tabs = await text(list.main);
    const h = (await tableHeaders(page)).join(' | ');
    // 3. Pending Approval (n)
    const n = await list.pendingCount();
    await list.openPendingApproval();
    const rows = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    const runAsListed = rows.some((r) => r.includes(NAME()));
    const statusButtons = await list.statusButtons(list.rows.first()).count().catch(() => 0);
    const eyes = await list.rowSvgs(list.rows.first()).count().catch(() => 0);
    actual(`Tabs text has Timesheets/Pending Approval: ${/Timesheets/.test(tabs)}/${/Pending Approval/.test(tabs)}; columns ${h}; n = ${n}, rows ${rows.length}; count before the Run-as employee's submit (chain) ${st.pendingBefore ?? 'not recorded'}; the Run-as employee listed ${runAsListed}; status buttons ${statusButtons}, icons ${eyes}.`);
    for (const c of [/Employee ID/i, /Name/i, /Tasks/i, /Week Start/i, /Week End/i, /Weekly Hours/i, /Status/i]) expect(h).toMatch(c);
    expect(n).toBe(rows.length);
    if (st.pendingBefore !== undefined && st.pendingAfter !== undefined) expect(st.pendingAfter).toBe(st.pendingBefore + 1);
    if (rows.length) { expect(statusButtons).toBeGreaterThan(0); expect(eyes).toBeGreaterThan(0); }
    test.skip(!st.submitted, 'The Run-as employee\'s row is checked only after E2E-TS-046 submitted their week in this run.');
    expect(runAsListed).toBe(true);
  });

  // ---------------- TMS-P-03-T3 Lead View ----------------

  test('E2E-TS-039 Lead View layout, filters and empty state @e2e @timesheets', async ({ page }) => {
    expected('Tabs Timesheets and Pending Approval; the only filters are a Start date and an End date; a week with no timesheets shows "No data found!"; clearing the filters restores the full list.');
    // Precondition: The Run-as employee is Project Lead of Project A (restored afterwards)
    const role = await setRunAsRole(page, 'Project Lead');
    test.skip(role === 'not a member', `Test data: ${NAME()} is not a member of ${PROJECT_A} (E2E-TS-021).`);
    try {
      // 1. Switch to Lead View
      await open(page, 'employee');
      const list = new TimesheetListPage(page);
      await list.switchToLeadView.click();
      await pause(page, 3000);
      // 2. Timesheets, then Pending Approval
      const main = await text(list.main);
      await list.timesheetsTab.click().catch(() => {});
      const all = (await tableRows(page)).length;
      await list.openPendingApproval(2500);
      const filters = await list.dateFilters.count();
      const otherFilters = await list.otherFilters.count();
      // 3. A week with no timesheets (far in the future)
      const far = addDays(new Date(), 400);
      await pickDate(page, list.dateFilters.nth(0), far).catch(() => {});
      await pickDate(page, list.dateFilters.nth(1), addDays(far, 6)).catch(() => {});
      await pause(page, 2500);
      const empty = await list.noDataFound.count();
      // 4. Clear the filters
      await list.clearFiltersButton.click().catch(() => page.reload());
      await pause(page, 3000);
      const back = (await tableRows(page)).length;
      actual(`Tabs: Timesheets ${/Timesheets/.test(main)}, Pending Approval ${/Pending Approval/.test(main)}; date filters ${filters}, other filters ${otherFilters}; Timesheets rows ${all}; empty week shows "No data found!": ${empty > 0}; rows after clearing ${back}.`);
      expect(main).toMatch(/Pending Approval/);
      expect(filters).toBe(2);
      expect(otherFilters).toBe(0);
      expect(empty).toBeGreaterThan(0);
    } finally {
      if (role !== 'already set') await setRunAsRole(page, 'Employee').catch(() => logCleanup(`E2E-TS-039: set ${NAME()} back to Employee on ${PROJECT_A}.`));
    }
  });

  test('E2E-TS-040 Lead approval stage (intended) @e2e @timesheets', async ({ page }) => {
    test.skip(!ADMIN_MEMBER, 'Test data: set E2E_TS_ADMIN_MEMBER_NAME (the Admin\'s employee name, an Employee member of QA Auto TS Project A).');
    expected('Intended: the member\'s timesheet is listed for the Lead; status Pending Lead Approval → (Lead approves) Pending Admin Approval → (Admin approves) Approved (TMS-BR-007, TMS-BR-030); the Lead comment is kept. Currently: Lead View Pending Approval shows "No data found!" (E2-E-06, OI-541).');
    const role = await setRunAsRole(page, 'Project Lead');
    test.skip(role === 'not a member', `Test data: ${NAME()} is not a member of ${PROJECT_A} (E2E-TS-021).`);
    try {
      // 1. Admin submits own timesheet on Project A (QA hours only, latest open past day)
      await open(page, 'admin');
      const list = new TimesheetListPage(page);
      const grid = new WeeklyTimesheetPage(page);
      await list.startNew();
      const weekLabel = await grid.weekLabel();
      await page.locator('tr').filter({ hasText: PROJECT_A }).first().getByRole('button', { name: /Add Task|⊕|\+/ }).first().click();
      await choose(grid.main, /Select Task/i).catch(() => {});
      const row = page.locator('tbody tr').filter({ has: page.locator('[role=combobox], select') }).last();
      const boxes = row.locator('input:not([type=hidden]):not([role=combobox])');
      const enabled = await boxes.evaluateAll((els) => els.map((e, i) => (e.disabled ? -1 : i)).filter((i) => i >= 0));
      if (enabled.length) await boxes.nth(enabled[enabled.length - 1]).fill('01:00');
      await page.keyboard.press('Tab');
      const sub = await clickAndRead(grid.main, /^Submit$/i, 30_000);
      await open(page, 'admin');
      const ownStatus = statusOf(await text(list.row(/OWN/)));
      // 2–3. The Run-as employee › Lead View › Pending Approval
      await open(page, 'employee');
      await list.switchToLeadView.click(); await pause(page, 3000);
      await list.openPendingApproval();
      const leadRows = (await tableRows(page)).filter((r) => !/No data/i.test(r));
      const listed = leadRows.some((r) => r.includes(ADMIN_MEMBER));
      // 4. Open the row, Lead comment, approve
      let leadMsg = '';
      if (listed) {
        await list.eyeIcon(list.row(ADMIN_MEMBER)).click();
        await pause(page, 3000);
        await fill(grid.main, /Project Lead Comments/i, 'QA Auto lead ok').catch(() => {});
        await grid.saveButtons.first().click().catch(() => {});
        const m = await startToasts(page);
        await page.locator('select').first().selectOption({ label: 'Approve' }).catch(async () => { await grid.selectLabels.first().click(); await page.getByText('Approve', { exact: true }).last().click(); });
        await grid.confirmBox.getByRole('button', { name: /^Yes$/i }).click().catch(() => {});
        leadMsg = await toastTexts(page, m, 20_000);
      }
      // 5. Admin › Admin View › Pending Approval
      await open(page, 'admin');
      await list.switchToAdmin();
      await list.openPendingApproval();
      const adminRow = await text(list.row(ADMIN_MEMBER));
      actual(`Week ${weekLabel}; own submit "${sub || 'none'}", own status ${ownStatus}; Lead View Pending Approval rows ${leadRows.length} (Admin listed ${listed}); lead approve "${leadMsg || 'none'}"; Admin View row "${adminRow}".`);
      expect(sub).toMatch(/Submitted Successfully/i);
      expect(ownStatus).toBe('Pending Lead Approval');
      if (!listed) failureType('Known defect', 'E2-E-06 / OI-541 Lead View Pending Approval shows "No data found!" — still present');
      expect(listed, 'member timesheet listed for the Lead').toBe(true);
      expect(adminRow).toMatch(/Pending Admin Approval/);
    } finally {
      if (role !== 'already set') await setRunAsRole(page, 'Employee').catch(() => logCleanup(`E2E-TS-040: set ${NAME()} back to Employee on ${PROJECT_A}.`));
      logCleanup(`E2E-TS-040: the Admin's own QA timesheet on ${PROJECT_A} (1 h) was submitted — approve or recall it if it is still pending.`);
    }
  });

  test('E2E-TS-041 Recall availability at each pending stage @e2e @timesheets', async ({ page }) => {
    expected('Observed reference: Employee — Recall on Pending Lead Approval only; Pending Admin Approval and Approved have no action. Admin\'s own row — Recall on Pending Admin Approval (TMS-BR-031). Differences recorded (OI-558).');
    // 1. As the Run-as employee, her rows per status
    await open(page, 'employee');
    const list = new TimesheetListPage(page);
    const recallBy = async (status) => {
      const row = list.row(status);
      if (!(await row.count())) return 'no row';
      return (await list.recallButton(row).count()) ? 'Recall' : 'no Recall';
    };
    const emp = {};
    for (const s of ['Pending Lead Approval', 'Pending Admin Approval', 'Approved']) emp[s] = await recallBy(s);
    // 2. As Admin, own row in Pending Admin Approval
    await open(page, 'admin');
    const own = list.row(/OWN/, 'Pending Admin Approval');
    const adminOwn = (await own.count()) ? ((await list.recallButton(own).count()) ? 'Recall' : 'no Recall') : 'no row';
    actual(`The Run-as employee: ${JSON.stringify(emp)}; Admin own Pending Admin Approval: ${adminOwn}. Differences from the observed reference recorded (OI-558).`);
    test.skip(Object.values(emp).every((v) => v === 'no row') && adminOwn === 'no row', 'Test data: no rows in the stages to compare (weekly chain / E2E-TS-040 not run).');
    if (emp.Approved !== 'no row') expect(emp.Approved).toBe('no Recall');
  });
});
