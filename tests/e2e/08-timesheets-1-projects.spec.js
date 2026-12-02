// ------------------------------------------------------------------
// E2E — Timesheets › Projects list and Add Project (E2E-TS-001…014).
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md, part "Timesheets and ATS"
// (approved 29-Nov-2026). Reference: UserManual/Manual/C07_Timesheets.md (TMS-P-01, TMS-P-01-M1).
// Added, not yet run.
//
// Data: your organisation — Admin = 'admin', QA employee = the Run-as employee ('employee').
// Shared fixtures (created by the first test that needs them, re-used afterwards):
//   QA Auto TS Project A (start = Monday four weeks ago, end = four weeks from today, Enable on)
//   QA Auto TS Project B (throwaway project for edits / deletes)
// All other records are named "QA Auto …". Deletes run only with the tester's yes.
// ------------------------------------------------------------------
const {
  test, expect, expected, actual, failureType, signIn, openMenu, tableHeaders, tableRows,
  needsYes, startToasts, toastTexts, fill, clickAndRead, dialog, redFields, stamp, testFile, TINY_PNG,
} = require('../../utils/sanity');
const { pickDate, addDays } = require('../../utils/datePicker');
const { needEmployee, orgName } = require('../../config/environments');
const { readState, saveState } = require('../../utils/runState');
const {
  TimesheetProjectsPage, ProjectFormModal, ProjectDetailPage, TimesheetListPage, WeeklyTimesheetPage,
} = require('../../pages/TimesheetPages');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const S = 'e2e-ts';
const NAME = () => needEmployee('NAME', 'Timesheets cases sign in and search for the Run-as employee');
const PROJECTS = TimesheetProjectsPage.URL;
const TIMESHEETS = TimesheetListPage.URL;
const PROJECT_A = 'QA Auto TS Project A';
const PROJECT_B = 'QA Auto TS Project B';

// ---------------- helpers (this file only) ----------------

const monday = (d) => addDays(d, -((d.getDay() + 6) % 7));
const ddmmyyyy = (d) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;

async function open(page, who, item, url) {
  await signIn(page, who);
  await openMenu(page, 'Timesheets', item, url);
  await pause(page, 2000);
}

/** Creates a project from the Projects page; returns the toast text. */
async function addProject(page, opts) {
  const modal = await new TimesheetProjectsPage(page).openAddProject();
  await modal.fillForm(opts);
  const msg = await modal.add();
  if (/Success/i.test(msg)) test.info().annotations.push({ type: 'Created data', description: `Timesheet project ${opts.name}` });
  return msg;
}

/** Makes sure a shared fixture project exists (Admin on Projects). Returns its row text. */
async function ensureProject(page, name, opts = {}) {
  const projects = new TimesheetProjectsPage(page);
  const row = await projects.projectRow(name);
  if (await row.count()) return (await row.innerText()).replace(/\s+/g, ' ');
  await projects.search('');
  await addProject(page, {
    name, description: 'qa auto timesheet project',
    start: addDays(monday(new Date()), -28), end: addDays(new Date(), 28), ...opts,
  });
  const again = await projects.projectRow(name);
  expect(await again.count(), `fixture project "${name}" exists`).toBeGreaterThan(0);
  return (await again.innerText()).replace(/\s+/g, ' ');
}

/** Highest P-number in the list. */
async function maxProjectId(page) {
  const ids = (await new TimesheetProjectsPage(page).search('')).map((r) => Number((r.match(/\bP(\d{4})\b/) || [])[1] || 0));
  return Math.max(0, ...ids);
}

test.describe('E2E › Timesheets › Projects', () => {
  test.slow();

  test('E2E-TS-001 Projects list: layout, help text, columns, row icons @e2e @timesheets @prod-safe', async ({ page }) => {
    expected('Title ⓘ "Manage projects for timesheet tracking and task assignment"; Search and + Project; columns Project ID (sequential, e.g. P0001; sortable), Project Name (link), Employee Count, Start Date, End Date (DD/MM/YYYY), Status ("Enabled"); every row has Edit and Delete icons.');
    // 1. Open Timesheets › Projects
    await open(page, 'admin', 'Projects', PROJECTS);
    const projects = new TimesheetProjectsPage(page);
    // 2. Point at ⓘ next to the title
    await projects.infoIcon.hover().catch(() => {});
    await page.waitForTimeout(800);
    const help = await projects.helpText.count();
    // 3. Toolbar, header and table
    const searchBox = await projects.searchBoxes.count();
    const addBtn = await projects.addProjectButtons.count();
    const h = await tableHeaders(page);
    const rows = await tableRows(page);
    const iconsPerRow = await projects.rowIcons(projects.rows.first()).count().catch(() => 0);
    actual(`Help text shown: ${help > 0}; search ${searchBox}; + Project ${addBtn}; columns ${h.join(' | ')}; first row "${rows[0] || 'none'}"; icons in first row ${iconsPerRow}.`);
    expect(help).toBeGreaterThan(0);
    expect(searchBox).toBeGreaterThan(0);
    expect(addBtn).toBeGreaterThan(0);
    for (const c of [/Project ID/i, /Project Name/i, /Employee Count/i, /Start Date/i, /End Date/i, /Status/i]) expect(h.join(' | ')).toMatch(c);
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0]).toMatch(/\bP\d{4}\b/);
    expect(rows[0]).toMatch(/\d{2}\/\d{2}\/\d{4}/);
    expect(iconsPerRow).toBeGreaterThanOrEqual(2);
  });

  test('E2E-TS-002 Search the project list @e2e @timesheets @prod-safe', async ({ page }) => {
    expected('"QA Auto" lists only matching projects; lower case gives the same result; "zzzz-no-match" gives an empty table with no error; clearing restores the full list.');
    await open(page, 'admin', 'Projects', PROJECTS);
    const projects = new TimesheetProjectsPage(page);
    const all = await tableRows(page);
    // 1. "QA Auto"
    const qa = await projects.search('QA Auto');
    // 2. lower case
    const lower = await projects.search('qa auto ts project a');
    const upper = await projects.search('QA Auto TS Project A');
    // 3. no match
    const none = (await projects.search('zzzz-no-match')).filter((r) => !/No data|No record|not found/i.test(r));
    const error = await page.getByText(/error|went wrong/i).count();
    // 4. clear
    const back = await projects.search('');
    actual(`All ${all.length}; "QA Auto" ${qa.length}; lower ${lower.length} vs exact ${upper.length}; no-match ${none.length} (errors on page ${error}); after clear ${back.length}.`);
    for (const r of qa) expect(r).toMatch(/QA Auto/i);
    expect(lower.length).toBe(upper.length);
    expect(none.length).toBe(0);
    expect(error).toBe(0);
    expect(back.length).toBe(all.length);
  });

  test('E2E-TS-003 Sort by Project ID and Project Name @e2e @timesheets @prod-safe', async ({ page }) => {
    expected('Project ID sorts ascending then descending; Project Name sorts A→Z then Z→A; the sort indicator follows the clicked column.');
    await open(page, 'admin', 'Projects', PROJECTS);
    const projects = new TimesheetProjectsPage(page);
    const col = async (re) => {
      const h = await tableHeaders(page);
      const i = h.findIndex((x) => re.test(x));
      return projects.rows.evaluateAll((rows, idx) => rows.map((r) => (r.querySelectorAll('td')[idx]?.innerText || '').trim()), i);
    };
    const sorted = (a, dir) => JSON.stringify(a) === JSON.stringify([...a].sort((x, y) => dir * x.localeCompare(y, undefined, { numeric: true, sensitivity: 'base' })));
    const results = {};
    for (const [label, re] of [['Project ID', /Project ID/i], ['Project Name', /Project Name/i]]) {
      const header = projects.columnHeader(re);
      await header.click(); await pause(page, 1500);
      const first = await col(re);
      await header.click(); await pause(page, 1500);
      const second = await col(re);
      const aria = await header.getAttribute('aria-sort').catch(() => null);
      results[label] = { asc: sorted(first, 1) || sorted(first, -1), toggled: JSON.stringify(first) !== JSON.stringify(second) || first.length < 2, both: (sorted(first, 1) && sorted(second, -1)) || (sorted(first, -1) && sorted(second, 1)), aria };
    }
    actual(Object.entries(results).map(([k, r]) => `${k}: sorted ${r.asc}, toggles ${r.toggled}, asc/desc pair ${r.both}, aria-sort ${r.aria}`).join('; '));
    for (const r of Object.values(results)) { expect(r.asc).toBe(true); expect(r.toggled).toBe(true); expect(r.both).toBe(true); }
  });

  test('E2E-TS-004 Open a project from the list @e2e @timesheets @prod-safe', async ({ page }) => {
    expected('Project detail opens at /app/timesheets/projects/<name>/<id> with the header card and tabs Details / Members / Tasks; Back returns to the list.');
    await open(page, 'admin', 'Projects', PROJECTS);
    const projects = new TimesheetProjectsPage(page);
    const row = await projects.projectRow(PROJECT_A);
    test.skip(!(await row.count()), `Test data: "${PROJECT_A}" does not exist yet (created by E2E-TS-009).`);
    // 1. Click the name
    await projects.openProject(PROJECT_A);
    const url = page.url();
    const tabs = [];
    for (const t of ['Details', 'Members', 'Tasks']) if (await page.getByText(t, { exact: true }).count()) tabs.push(t);
    // 2. Browser Back
    await page.goBack(); await pause(page, 3000);
    actual(`Detail URL ${url}; tabs ${tabs.join(', ')}; after Back ${page.url()}.`);
    expect(url).toMatch(/\/app\/timesheets\/projects\/[^/]+\/[^/]+/);
    expect(tabs).toEqual(['Details', 'Members', 'Tasks']);
    expect(page.url()).toMatch(/\/app\/timesheets\/projects\/?$/);
  });

  test('E2E-TS-005 Project IDs are sequential; names need not be unique; an ended project stays Enabled @e2e @timesheets', async ({ page }) => {
    expected('Both "QA Auto TS Dup" projects are created with the next IDs in sequence (P + 4 digits, no gap); both show Status "Enabled" although the End Date has passed (record, OI-552).');
    await open(page, 'admin', 'Projects', PROJECTS);
    const before = await maxProjectId(page);
    const name = `QA Auto TS Dup ${stamp()}`;
    const start = addDays(new Date(), -60);
    const end = addDays(new Date(), -30);
    // 1–2. Two projects with the same name and past dates
    const m1 = await addProject(page, { name, start, end });
    const m2 = await addProject(page, { name, start, end });
    // 3. Read both rows
    await new TimesheetProjectsPage(page).search(name);
    const rows = (await tableRows(page)).filter((r) => r.includes(name));
    const ids = rows.map((r) => Number((r.match(/\bP(\d{4})\b/) || [])[1] || 0)).sort((a, b) => a - b);
    if (rows.length) saveState(S, { dupProject: name });
    actual(`Highest ID before P${String(before).padStart(4, '0')}; toasts "${m1}" / "${m2}"; rows: ${rows.join(' || ')}. Status of ended projects recorded (OI-552).`);
    expect(rows.length).toBe(2);
    expect(ids).toEqual([before + 1, before + 2]);
    for (const r of rows) expect(r).toMatch(/\bP\d{4}\b/);
  });

  test('E2E-TS-006 Edit a project from the row edit icon @e2e @timesheets', async ({ page }) => {
    expected('Edit form opens prefilled; saved with a success message (recorded, OI-544); list shows the new End Date; Details shows "Qa Auto Edited Description" (Title Case).');
    await open(page, 'admin', 'Projects', PROJECTS);
    const projects = new TimesheetProjectsPage(page);
    await ensureProject(page, PROJECT_B);
    const row = await projects.projectRow(PROJECT_B);
    const oldEnd = ((await row.innerText()).match(/\d{2}\/\d{2}\/\d{4}/g) || [])[1] || '';
    // 1. Pencil on the row
    await projects.rowIcons(row).nth(0).click();
    const modal = new ProjectFormModal(page);
    await modal.root.waitFor({ timeout: 30_000 });
    const prefilled = await modal.firstTextbox.inputValue().catch(() => '');
    // 2. New description, End Date one week later
    const [dd, mm, yy] = oldEnd.split('/').map(Number);
    const newEnd = addDays(oldEnd ? new Date(yy, mm - 1, dd) : addDays(new Date(), 28), 7);
    await fill(modal.root, /Description/i, 'qa auto edited description');
    await pickDate(page, modal.endDate, newEnd);
    // 3. Save
    const msg = await modal.update();
    // 4. List and Details
    const listRow = (await (await projects.projectRow(PROJECT_B)).innerText()).replace(/\s+/g, ' ');
    await projects.openProject(PROJECT_B);
    const details = (await new ProjectDetailPage(page).main.innerText()).replace(/\s+/g, ' ');
    actual(`Prefilled name "${prefilled}"; message "${msg || 'none'}" (OI-544); list row ${listRow}; Details contains Title Case description: ${details.includes('Qa Auto Edited Description')}.`);
    expect(prefilled).toContain(PROJECT_B);
    expect(listRow).toContain(ddmmyyyy(newEnd));
    expect(details).toContain('Qa Auto Edited Description');
  });

  test('E2E-TS-007 Delete a project from the row delete icon @e2e @timesheets', async ({ page }) => {
    needsYes('E2E-TS-007', 'delete: removes one "QA Auto TS Dup" project');
    expected('A confirmation appears (text recorded, OI-544); after confirming the row is removed and the other Dup project and the other IDs are unchanged.');
    const { dupProject } = readState(S);
    test.skip(!dupProject, 'Needs the two "QA Auto TS Dup" projects from E2E-TS-005.');
    await open(page, 'admin', 'Projects', PROJECTS);
    const projects = new TimesheetProjectsPage(page);
    await projects.search(dupProject);
    const before = (await tableRows(page)).filter((r) => r.includes(dupProject));
    const allBefore = (await projects.search('')).map((r) => (r.match(/\bP\d{4}\b/) || [''])[0]).filter(Boolean);
    await projects.search(dupProject);
    // 1. Delete icon on one row
    const row = projects.lastRow(dupProject);
    const deletedId = ((await row.innerText()).match(/\bP\d{4}\b/) || [''])[0];
    await projects.rowIcons(row).last().click();
    // 2. Confirmation text
    const confirmText = (await projects.confirmBox.innerText().catch(() => 'no confirmation')).replace(/\s+/g, ' ');
    // 3. Confirm
    const mark = await startToasts(page);
    await projects.confirmYesButton.click();
    const msg = await toastTexts(page, mark, 30_000);
    // 4. Search again
    const after = (await projects.search(dupProject)).filter((r) => r.includes(dupProject));
    const allAfter = (await projects.search('')).map((r) => (r.match(/\bP\d{4}\b/) || [''])[0]).filter(Boolean);
    actual(`Confirmation "${confirmText}"; message "${msg || 'none'}"; Dup rows ${before.length} → ${after.length}; deleted ${deletedId}; other IDs unchanged: ${JSON.stringify(allBefore.filter((x) => x !== deletedId).sort()) === JSON.stringify([...allAfter].sort())}. Whether a project with timesheets can be deleted is not tried here (OI-544).`);
    expect(confirmText).not.toBe('no confirmation');
    expect(after.length).toBe(before.length - 1);
    expect([...allAfter].sort()).toEqual(allBefore.filter((x) => x !== deletedId).sort());
  });

  // ---------------- TMS-P-01-M1 Add Project ----------------

  test('E2E-TS-008 Add Project modal: fields, defaults, hint, Cancel @e2e @timesheets @prod-safe', async ({ page }) => {
    expected('Modal shows Project Name*, Description*, Start Date*, End Date*, Enable (switch, default On), Attachment (PNG / JPEG / SVG up to 5 MB, "Recommended Size 1200x300px"), Cancel and Add; Cancel closes it and creates nothing.');
    await open(page, 'admin', 'Projects', PROJECTS);
    const projects = new TimesheetProjectsPage(page);
    // 1. + Project
    const modal = await projects.openAddProject();
    // 2. Read every field
    const text = (await modal.root.innerText()).replace(/\s+/g, ' ');
    const enableOn = await modal.isEnabledOn();
    // 3. Type a name, 4. Cancel
    await fill(modal.root, /Project Name/i, 'QA Auto cancel test');
    await modal.cancelButton.click();
    await pause(page, 1500);
    const open = await dialog(page).isVisible().catch(() => false);
    const created = (await projects.search('QA Auto cancel test')).filter((r) => r.includes('QA Auto cancel test'));
    actual(`Modal text: ${text.slice(0, 400)}; Enable default on: ${enableOn}; modal open after Cancel: ${open}; rows "QA Auto cancel test": ${created.length}.`);
    for (const t of [/Project Name\s*\*/i, /Description\s*\*/i, /Start Date\s*\*/i, /End Date\s*\*/i, /Enable/i, /Attachment/i, /PNG/i, /JPE?G/i, /SVG/i, /5\s*MB/i, /Recommended Size 1200x300px/i, /Cancel/i, /Add/i]) expect(text).toMatch(t);
    expect(enableOn).toBe(true);
    expect(open).toBe(false);
    expect(created.length).toBe(0);
  });

  test('E2E-TS-009 Create the QA project (happy path) and see it everywhere @e2e @timesheets', async ({ page }) => {
    expected('Toast "Project Added Successfully"; modal closes; new row with the next Project ID (P + 4 digits), Employee Count 0, dates DD/MM/YYYY, Status "Enabled"; Details shows "Qa Auto Timesheet Project" (Title Case).');
    await open(page, 'admin', 'Projects', PROJECTS);
    const projects = new TimesheetProjectsPage(page);
    const existing = await projects.projectRow(PROJECT_A);
    test.skip(await existing.count() > 0, `"${PROJECT_A}" already exists in ${orgName()} (created on an earlier run); the happy path is not repeated with the same fixture name.`);
    const before = await maxProjectId(page);
    const start = addDays(monday(new Date()), -28);
    const end = addDays(new Date(), 28);
    // 1–7. Fill and Add, with a small QA PNG
    const png = testFile('qa-auto-project.png', TINY_PNG);
    const msg = await addProject(page, { name: PROJECT_A, description: 'qa auto timesheet project', start, end, enable: true, file: png });
    const modalOpen = await dialog(page).isVisible().catch(() => false);
    const row = ((await (await projects.projectRow(PROJECT_A)).innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
    // 8. Open the project
    await projects.openProject(PROJECT_A);
    const details = (await new ProjectDetailPage(page).main.innerText()).replace(/\s+/g, ' ');
    actual(`Toast "${msg || 'none'}"; modal open ${modalOpen}; row ${row}; Details Title Case: ${details.includes('Qa Auto Timesheet Project')}.`);
    expect(msg).toMatch(/Project Added Successfully/i);
    expect(modalOpen).toBe(false);
    expect(row).toContain(`P${String(before + 1).padStart(4, '0')}`);
    expect(row).toContain(ddmmyyyy(start));
    expect(row).toContain(ddmmyyyy(end));
    expect(row).toMatch(/\b0\b/);
    expect(row).toMatch(/Enabled/i);
    expect(details).toContain('Qa Auto Timesheet Project');
  });

  test('E2E-TS-010 Empty form is refused @e2e @timesheets @negative @prod-safe', async ({ page }) => {
    expected('No project, no toast; Project Name, Start Date and End Date outlined red. Intended: Description also outlined (TMS-VR-001); currently it is not — recorded.');
    await open(page, 'admin', 'Projects', PROJECTS);
    const before = (await tableRows(page)).length;
    // 1–2. + Project › Add with nothing filled
    const modal = await new TimesheetProjectsPage(page).openAddProject();
    const msg = await modal.add(8000);
    const red = await redFields(modal.root);
    const outlined = await modal.controls.evaluateAll((els) => els
      .filter((e) => /239, 68, 68|220, 38, 38|255, 0, 0/.test(getComputedStyle(e).borderColor))
      .map((e) => e.getAttribute('name') || e.getAttribute('placeholder') || e.innerText || e.tagName));
    const descRed = await modal.descriptionInput.evaluate((e) => /239, 68, 68|220, 38, 38|255, 0, 0/.test(getComputedStyle(e).borderColor)).catch(() => null);
    await modal.cancelOrEscape();
    const after = (await tableRows(page)).length;
    actual(`Toast "${msg || 'none'}"; red fields ${red} (${outlined.join(', ')}); Description outlined: ${descRed}; rows ${before} → ${after}.`);
    expect(msg).toBe('');
    expect(after).toBe(before);
    expect(red).toBeGreaterThanOrEqual(3);
    if (descRed === false) failureType('Known defect', 'TMS-VR-001 Description (marked *) not outlined on an empty Add Project — still present');
    expect(descRed, 'Description outlined red (intended TMS-VR-001; currently not outlined)').toBe(true);
  });

  test('E2E-TS-011 Project Name length boundary (50 characters) @e2e @timesheets', async ({ page }) => {
    expected('50 characters: created ("Project Added Successfully"). 51 characters: typing stops at 50 or Add is refused (message recorded, OI-553); no project with a 51-character name exists (TMS-VR-002).');
    await open(page, 'admin', 'Projects', PROJECTS);
    const base = `QA Auto ${stamp()}`;
    const n50 = (base + 'X'.repeat(50)).slice(0, 50);
    const n51 = (base + 'Y'.repeat(51)).slice(0, 51);
    const start = new Date();
    const end = addDays(new Date(), 14);
    // 1. 50 characters
    const m50 = await addProject(page, { name: n50, start, end });
    // 2. 51 characters
    const projects = new TimesheetProjectsPage(page);
    const modal = await projects.openAddProject();
    await modal.fillForm({ name: n51, start, end });
    const typed = await modal.projectNameInput.inputValue().catch(() => '');
    const m51 = await modal.add(15_000);
    if (await dialog(page).isVisible().catch(() => false)) await page.keyboard.press('Escape');
    if (/Success/i.test(m51)) test.info().annotations.push({ type: 'Created data', description: `Timesheet project ${typed}` });
    const r50 = (await projects.search(n50)).filter((r) => r.includes(n50));
    const r51 = (await projects.search(n51)).filter((r) => r.includes(n51));
    actual(`50 chars: "${m50 || 'none'}", listed ${r50.length}; 51 chars: field kept ${typed.length} characters, message "${m51 || 'none'}" (OI-553), listed with 51 characters ${r51.length}.`);
    expect(m50).toMatch(/Project Added Successfully/i);
    expect(r50.length).toBeGreaterThan(0);
    expect(r51.length).toBe(0);
  });

  test('E2E-TS-012 Blank name and End Date before Start Date are refused @e2e @timesheets @negative @prod-safe', async ({ page }) => {
    expected('Blank name refused with Project Name outlined red; an End Date earlier than the Start Date cannot be chosen or is refused (message recorded, OI-553); no project created (TMS-VR-003).');
    await open(page, 'admin', 'Projects', PROJECTS);
    const before = (await tableRows(page)).length;
    // 1. Blank name, rest filled
    const projects = new TimesheetProjectsPage(page);
    let modal = await projects.openAddProject();
    await modal.fillForm({ name: '', description: 'qa auto blank name', start: new Date(2026, 11, 10), end: new Date(2026, 11, 20) });
    const m1 = await modal.add(8000);
    const nameRed = await modal.projectNameInput.evaluate((e) => /239, 68, 68|220, 38, 38|255, 0, 0/.test(getComputedStyle(e).borderColor)).catch(() => null);
    await modal.cancelOrEscape();
    // 2. Start 10/12/2026, End 05/12/2026
    modal = await projects.openAddProject();
    await modal.fillForm({ name: 'QA Auto date test', start: new Date(2026, 11, 10) });
    let endPicked = true;
    await pickDate(page, modal.endDate, new Date(2026, 11, 5)).catch(() => { endPicked = false; });
    await page.keyboard.press('Escape').catch(() => {});
    const m2 = await modal.add(10_000);
    if (await dialog(page).isVisible().catch(() => false)) await modal.cancelOrEscape();
    const created = (await projects.search('QA Auto date test')).filter((r) => r.includes('QA Auto date test') && r.includes('05/12/2026'));
    const after = (await projects.search('')).length;
    actual(`Blank name: "${m1 || 'none'}", name outlined ${nameRed}; End 05/12 before Start 10/12: choosable ${endPicked}, message "${m2 || 'none'}" (OI-553); created ${created.length}; rows ${before} → ${after}.`);
    expect(m1).not.toMatch(/Success/i);
    expect(nameRed).toBe(true);
    expect(m2).not.toMatch(/Success/i);
    expect(created.length).toBe(0);
  });

  test('E2E-TS-013 Attachment type and size limits @e2e @timesheets @negative @prod-safe', async ({ page }) => {
    expected('PNG, JPEG and SVG under 5 MB accepted; PDF, GIF and a 6 MB PNG refused (message recorded, OI-553; TMS-VR-004).');
    await open(page, 'admin', 'Projects', PROJECTS);
    const files = {
      png: testFile('qa-auto.png', TINY_PNG),
      jpeg: testFile('qa-auto.jpg', Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==', 'base64')),
      svg: testFile('qa-auto.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="12" height="3"><rect width="12" height="3"/></svg>'),
      pdf: testFile('qa-auto.pdf', '%PDF-1.4\n%%EOF\n'),
      gif: testFile('qa-auto.gif', Buffer.from('R0lGODlhAQABAAAAACw=', 'base64')),
      big: testFile('qa-auto-6mb.png', Buffer.concat([TINY_PNG, Buffer.alloc(6 * 1024 * 1024, 0)])),
    };
    const results = {};
    const modal = await new TimesheetProjectsPage(page).openAddProject();
    for (const [kind, file] of Object.entries(files)) {
      // 1. Drop each file in turn
      const mark = await startToasts(page);
      await modal.fileInput.setInputFiles(file).catch(() => {});
      const msg = await toastTexts(page, mark, 8000);
      const text = (await modal.root.innerText()).replace(/\s+/g, ' ');
      const name = require('path').basename(file);
      const preview = await modal.images.count();
      results[kind] = { kept: (text.includes(name) || preview > 0) && !/invalid|not allowed|exceed|size|format|only/i.test(msg + text.slice(-200)), msg };
      await modal.fileInput.setInputFiles([]).catch(() => {});
    }
    // 2. Cancel
    await modal.cancelOrEscape();
    actual(Object.entries(results).map(([k, r]) => `${k}: accepted ${r.kept}, "${r.msg || 'no message'}"`).join('; ') + ' (OI-553). Nothing saved.');
    for (const k of ['png', 'jpeg', 'svg']) expect(results[k].kept, `${k} accepted`).toBe(true);
    for (const k of ['pdf', 'gif', 'big']) expect(results[k].kept, `${k} refused`).toBe(false);
  });

  test('E2E-TS-014 Project created with Enable off @e2e @timesheets', async ({ page }) => {
    expected('List shows a not-enabled status (label recorded). Intended: a disabled project offers no row in the weekly grid (actual behaviour recorded, OI-544).');
    await open(page, 'admin', 'Projects', PROJECTS);
    const name = `QA Auto TS Disabled ${stamp()}`;
    // 1. Project with Enable off
    const msg = await addProject(page, { name, start: monday(new Date()), end: addDays(new Date(), 28), enable: false });
    const projects = new TimesheetProjectsPage(page);
    const row = ((await (await projects.projectRow(name)).innerText().catch(() => '')) || '').replace(/\s+/g, ' ');
    // 2. The Run-as employee as Employee + task "QA Auto Task D"
    await projects.openProject(name);
    const detail = new ProjectDetailPage(page);
    await detail.tabLink('Members').click();
    await detail.contextButton('Members?').click();
    await detail.chooseMember(detail.dialog, NAME(), 'Employee');
    const mMember = await clickAndRead(detail.dialog, /^(Add|Save|Submit)$/i);
    await detail.tabLink('Tasks').click();
    await detail.contextButton('Tasks?').click();
    await detail.fillTask(detail.dialog, 'QA Auto Task D', 'QA Auto disabled project task');
    const mTask = await detail.saveTask(detail.dialog);
    // 3. As the Run-as employee: + Timesheet for the current week
    await open(page, 'employee', 'Timesheets', TIMESHEETS);
    await new TimesheetListPage(page).startNew();
    const offered = await new WeeklyTimesheetPage(page).main.getByText(name).count();
    actual(`Created "${msg || 'none'}"; list row ${row} (status label recorded); member "${mMember || 'none'}"; task "${mTask || 'none'}"; disabled project row offered in the Run-as employee's weekly grid: ${offered > 0} (OI-544).`);
    expect(msg).toMatch(/Success/i);
    expect(row).not.toMatch(/\bEnabled\b/);
    // Grid behaviour of a disabled project is recorded only (OI-544), not asserted.
  });
});
