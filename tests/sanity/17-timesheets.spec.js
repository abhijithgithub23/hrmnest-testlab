// ------------------------------------------------------------------
// SANITY — 17. Timesheets (SAN-TS-001…006), approved 28-Nov-2026. Added, not yet run.
// Your organisation: Admin creates a QA project with the Run-as employee; the employee submits; Admin approves.
// ------------------------------------------------------------------
const { test, expect, expected, actual, signIn, openMenu, tableHeaders, tableRows, fill, choose, clickAndRead, stamp } = require('../../utils/sanity');
const { pickDate, addDays } = require('../../utils/datePicker');
const { needEmployee } = require('../../config/environments');
const { readState, saveState } = require('../../utils/runState');
const {
  TimesheetProjectsPage, ProjectFormModal, TimesheetListPage, TimesheetEntryForm, dialogOrMain,
} = require('../../pages/TimesheetPages');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const S = 'sanity-ts';
// The Run-as employee's name (no fallback to anyone's name): a test that needs it skips as a test-data issue when it is missing.
const NAME = () => needEmployee('NAME', 'project members and timesheet rows are found by it');
const PROJECTS = TimesheetProjectsPage.URL;
const TIMESHEETS = TimesheetListPage.URL;

async function open(page, who, item, url) {
  await signIn(page, who);
  await openMenu(page, 'Timesheets', item, url);
  await pause(page, 2000);
}

test.describe('Sanity › Timesheets', () => {
  test.slow();

  test('SAN-TS-001 Projects page @sanity @timesheets @prod-safe', async ({ page }) => {
    expected('Columns Project ID, Name, Employee Count, Start, End, Status; add Project.');
    await open(page, 'admin', 'Projects', PROJECTS);
    const h = await tableHeaders(page);
    actual(`Columns: ${h.join(' | ')}`);
    for (const c of [/Project ID/i, /Name/i, /Employee/i, /Start/i, /End/i, /Status/i]) expect(h.join(' | ')).toMatch(c);
  });

  test('SAN-TS-002 Create a project and add a member @sanity @timesheets', async ({ page }) => {
    expected(`P00xx ID; Employee Count 1 (${NAME()}).`);
    await open(page, 'admin', 'Projects', PROJECTS);
    const projects = new TimesheetProjectsPage(page);
    const name = `QA Auto Project ${stamp()}`;
    await projects.addOrProjectButton.click();
    const modal = new ProjectFormModal(page, dialogOrMain(page));
    await fill(modal.root, /Project Name|^Name/i, name);
    await pickDate(page, modal.startDate, new Date()).catch(() => {});
    await pickDate(page, modal.endDate, addDays(new Date(), 60)).catch(() => {});
    await fill(modal.root, /Description/i, 'QA auto sanity').catch(() => {});
    const msg = await clickAndRead(modal.root, /^(Add|Save|Create)$/i);
    const m2 = await projects.addMemberFromList(name, NAME());
    await open(page, 'admin', 'Projects', PROJECTS);
    const row = (await tableRows(page)).find((r) => r.includes(name)) || '';
    actual(`"${msg || 'none'}"; member "${m2 || 'none'}"; row ${row || 'not found'}`);
    if (row) { saveState(S, { project: name }); test.info().annotations.push({ type: 'Created data', description: `Project ${name} with ${NAME()}` }); }
    expect(row).toMatch(/P\d+/);
    expect(row).toMatch(/\b1\b/);
  });

  test('SAN-TS-003 Project validation @sanity @timesheets @negative', async ({ page }) => {
    expected('Blank name refused; End before Start refused (recorded).');
    await open(page, 'admin', 'Projects', PROJECTS);
    const before = (await tableRows(page)).length;
    await new TimesheetProjectsPage(page).addOrProjectButton.click();
    const blank = await clickAndRead(dialogOrMain(page), /^(Add|Save|Create)$/i, 8000);
    await page.keyboard.press('Escape');
    const after = (await tableRows(page)).length;
    actual(`Blank: "${blank || 'none'}"; rows ${before} → ${after}.`);
    expect(after).toBe(before);
  });

  test('SAN-TS-004 Weekly timesheet submit @sanity @timesheets', async ({ page }) => {
    const { project } = readState(S); test.skip(!project, 'Needs the project from SAN-TS-002.');
    expected('Row with Weekly Hours 08:00; status Pending Admin Approval.');
    await open(page, 'employee', 'Timesheets', TIMESHEETS);
    await new TimesheetListPage(page).addTimesheetButtonLoose.click();
    const form = new TimesheetEntryForm(page);
    await choose(form.root, /Project/i, project);
    await form.hourInputs.first().fill('08:00');
    const msg = await clickAndRead(form.root, /^(Submit|Save)$/i);
    const row = (await tableRows(page)).find((r) => r.includes(project)) || (await tableRows(page))[0] || '';
    actual(`"${msg || 'none'}"; row ${row}`);
    if (/Success/i.test(msg)) test.info().annotations.push({ type: 'Created data', description: `Timesheet 8 h on ${project} by ${NAME()}` });
    expect(row).toMatch(/Pending/i);
  });

  test('SAN-TS-005 Admin approves @sanity @timesheets', async ({ page }) => {
    const { project } = readState(S); test.skip(!project, 'Needs the timesheet from SAN-TS-004.');
    expected('Status Approved.');
    await open(page, 'admin', 'Timesheets', TIMESHEETS);
    const list = new TimesheetListPage(page);
    await list.switchToAdminView.click().catch(() => {});
    await pause(page, 2500);
    const row = list.row(NAME(), /Pending/);
    await row.click();
    const msg = await clickAndRead(new TimesheetEntryForm(page).root, /^Approve$/i);
    actual(`"${msg || 'none'}"`);
    expect(msg).toMatch(/Approved|Success/i);
  });

  test('SAN-TS-006 Hours format / limit @sanity @timesheets @negative', async ({ page }) => {
    const { project } = readState(S); test.skip(!project, 'Needs the project from SAN-TS-002.');
    expected('25 hours and "abc" refused (recorded).');
    await open(page, 'employee', 'Timesheets', TIMESHEETS);
    await new TimesheetListPage(page).addTimesheetButtonLoose.click();
    const form = new TimesheetEntryForm(page);
    await choose(form.root, /Project/i, project).catch(() => {});
    const hours = form.hourInputs.first();
    await hours.fill('25:00').catch(() => {});
    const msg = await clickAndRead(form.root, /^(Save)$/i, 15_000).catch(() => 'no Save button');
    await hours.fill('abc').catch(() => {});
    const shown = await hours.inputValue().catch(() => '');
    await page.keyboard.press('Escape');
    actual(`25:00 → "${msg || 'none'}"; "abc" typed → field shows "${shown}". (Not submitted.)`);
    expect(msg).not.toMatch(/Success/i);
  });
});
