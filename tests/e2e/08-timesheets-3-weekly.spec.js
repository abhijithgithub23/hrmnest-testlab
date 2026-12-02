// ------------------------------------------------------------------
// E2E — Timesheets › Add / Edit Timesheet weekly grid, approval chain and Recall
// (E2E-TS-042…057, plus E2E-TS-037 / 038 from Admin View, which need the submitted week).
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md, part "Timesheets and ATS"
// (approved 29-Nov-2026). Reference: UserManual/Manual/C07_Timesheets.md (TMS-P-04, M1–M3, TMS-P-03-T2).
// Added, not yet run.
//
// Data: your organisation — Admin = 'admin', QA employee = the Run-as employee ('employee'), project "QA Auto TS Project A"
// with tasks "QA Auto Task 1 / 2" (08-timesheets-1/2). Only QA hours are written.
// The chain (save → submit → Admin edit → reject → resubmit → approve) uses LAST week (every day of it
// is in the past, so the day boxes are open whatever weekday the run is on). It is opened by URL
// (the grid's ‹ did nothing on the reference build, OI-546). Facts for later cases are kept in run
// state "e2e-ts-week". The chain skips when last week was already submitted on an earlier run.
// E2E-TS-052 needs E2E_TS_LABEL_WEEK (Monday, YYYY-MM-DD, of a week with a past weekend day, a
// missing-punch day and an approved Casual Leave for the Run-as employee).
// ------------------------------------------------------------------
const fs = require('fs');
const {
  test, expect, expected, actual, failureType, signIn, openMenu, tableHeaders, tableRows,
  needsYes, startToasts, toastTexts, fill, clickAndRead, dialog,
} = require('../../utils/sanity');
const { addDays } = require('../../utils/datePicker');
const { needEmployee } = require('../../config/environments');
const { readState, saveState } = require('../../utils/runState');
const { logCleanup } = require('../../utils/timeTravel');
const { TimesheetProjectsPage, TimesheetListPage, WeeklyTimesheetPage } = require('../../pages/TimesheetPages');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)
const TENANT = useTenantLeaveTypes(test);   // TENANT.leaveType: a leave type the Run-as Employee holds a balance in (Test Data "Leave type", else found / created)

const S = 'e2e-ts-week';
const NAME = () => needEmployee('NAME', 'Timesheets cases sign in and search for the Run-as employee');
const ADMIN_MEMBER = process.env.E2E_TS_ADMIN_MEMBER_NAME || '';
const LABEL_WEEK = process.env.E2E_TS_LABEL_WEEK || '';
const PROJECTS = TimesheetProjectsPage.URL;
const TIMESHEETS = TimesheetListPage.URL;
const PROJECT_A = 'QA Auto TS Project A';
const TASK_1 = 'QA Auto Task 1';
const STATUS_RE = /Pending Submission|Pending Lead Approval|Pending Admin Approval|Approved|Rejected|Cancelled/;

// ---------------- helpers (this file only) ----------------

const monday = (d) => addDays(d, -((d.getDay() + 6) % 7));
const ddmmyyyy = (d) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const text = async (loc) => ((await loc.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
const todayIdx = () => (new Date().getDay() + 6) % 7; // Monday = 0 … Sunday = 6
const CHAIN_MONDAY = addDays(monday(new Date()), -7);

async function open(page, who) {
  await signIn(page, who);
  await openMenu(page, 'Timesheets', 'Timesheets', TIMESHEETS);
  await pause(page, 2500);
}

/** Same grid address for another week: shifts the {week} part of /addtimesheet/{week}/{employee} by `weeks`. */
function shiftWeek(url, weeks) {
  const m = url.match(/\/addtimesheet\/([^/]+)\/([^/?#]+)/);
  if (!m) return null;
  const w = decodeURIComponent(m[1]);
  let next = null;
  if (/^\d{4}-\d{2}-\d{2}/.test(w)) { const d = new Date(`${w.slice(0, 10)}T00:00:00`); d.setDate(d.getDate() + 7 * weeks); next = iso(d) + w.slice(10); }
  else if (/^\d{2}-\d{2}-\d{4}$/.test(w)) { const [dd, mm, yy] = w.split('-').map(Number); const d = addDays(new Date(yy, mm - 1, dd), 7 * weeks); next = `${String(d.getDate()).padStart(2, '0')}-${String(d.getMonth() + 1).padStart(2, '0')}-${d.getFullYear()}`; }
  else if (/^\d{13}$/.test(w)) next = String(Number(w) + weeks * 7 * 864e5);
  else if (/^\d{10}$/.test(w)) next = String(Number(w) + weeks * 7 * 86400);
  else if (/^\d{1,2}$/.test(w)) next = String(Number(w) + weeks);
  return next === null ? null : url.replace(`/addtimesheet/${m[1]}/`, `/addtimesheet/${encodeURIComponent(next)}/`);
}

/** Signs in as `who`, opens + Timesheet (current week) and then, if asked, another week by URL. Returns the grid URL. */
async function openGrid(page, who = 'employee', weeks = 0) {
  await open(page, who);
  await new TimesheetListPage(page).startNew({ waitForGrid: true });
  if (weeks) {
    const url = shiftWeek(page.url(), weeks);
    test.skip(!url, `Week address format not recognised (${page.url()}); the week cannot be opened by URL.`);
    await page.goto(url, { waitUntil: 'domcontentloaded' });
    await pause(page, 5000);
  }
  return page.url();
}

/** Employee: the list row of the chain week (Week Start = last Monday). */
const chainRow = (page) => new TimesheetListPage(page).row(ddmmyyyy(CHAIN_MONDAY));

/** Is the chain week's row on top of the employee list? */
async function chainOnTop(page) {
  await open(page, 'employee');
  return ((await tableRows(page))[0] || '').includes(ddmmyyyy(CHAIN_MONDAY));
}
function noteTop(action, onTop) {
  const st = readState(S);
  saveState(S, { topAfterAction: { ...(st.topAfterAction || {}), [action]: onTop } });
}

/** Admin: Admin View › tab › 👁 on the Run-as employee's chain-week row (status filter). */
async function adminEye(page, { tab = /Pending Approval/i, status = /Pending Admin Approval/ } = {}) {
  await open(page, 'admin');
  const list = new TimesheetListPage(page);
  await list.switchToAdmin();
  await list.tab(tab).click(); await pause(page, 3000);
  const row = list.row(NAME(), ddmmyyyy(CHAIN_MONDAY), status);
  test.skip(!(await row.count()), `Precondition: ${NAME()}'s timesheet for the week of ${ddmmyyyy(CHAIN_MONDAY)} is not listed with the needed status.`);
  await list.openWithEye(row);
  return page.url();
}

/** Admin pending count from "Pending Approval (n)". */
async function pendingCount(page) {
  await open(page, 'admin');
  const list = new TimesheetListPage(page);
  await list.switchToAdmin();
  return list.pendingCount();
}

test.describe('E2E › Timesheets › Weekly grid', () => {
  test.slow();

  test('E2E-TS-042 Weekly grid layout for the employee @e2e @timesheets', async ({ page }) => {
    test.skip(todayIdx() === 0, 'Precondition: today must not be a Monday.');
    expected('Route /addtimesheet/{week}/{employee}; header with the Run-as employee\'s name, status badge, "Week nn · Mon dd – Sun dd, yyyy" (Mon–Sun) and ‹ / › (› greyed for the current week); TASK, MON…SUN, TOTAL; project row "QA Auto TS Project A" with Add Task; read-only rows In Office Hours, Break, Overtime, Total Work Hours; User Comments editable, Project Lead / Admin Comments disabled; Save Timesheet and Submit.');
    // 1. + Timesheet
    const url = await openGrid(page, 'employee');
    const grid = new WeeklyTimesheetPage(page);
    // 2. Header, grid, footer
    const main = await text(grid.main);
    const label = await grid.weekLabel();
    const heads = (await grid.columnHeaders.allInnerTexts()).map((x) => x.trim().toUpperCase()).join(' | ');
    const nextGrey = await grid.nextWeekGreyed();
    const readOnly = {};
    for (const r of ['In Office Hours', 'Break', 'Overtime', 'Total Work Hours']) {
      readOnly[r] = await grid.rowInputs(grid.labelRow(r)).evaluateAll((els) => els.every((e) => e.disabled || e.readOnly)).catch(() => null);
    }
    // 3. Comment boxes
    const user = await grid.commentEditable(/User Comments/i);
    const lead = await grid.commentEditable(/Project Lead Comments/i);
    const admin = await grid.commentEditable(/Admin Comments/i);
    const save = await grid.saveTimesheetButtons.count();
    const submit = await grid.submitButtons.count();
    const addTask = await grid.addTaskButtons(PROJECT_A).count();
    actual(`URL ${url}; label "${label}"; badge "${await grid.badge()}"; name shown ${main.includes(NAME())}; headers ${heads}; › greyed ${nextGrey}; read-only rows ${JSON.stringify(readOnly)}; comments editable user/lead/admin ${user}/${lead}/${admin}; Save Timesheet ${save}, Submit ${submit}; Add Task on project row ${addTask}.`);
    expect(url).toMatch(/\/app\/timesheets\/timesheets\/addtimesheet\/[^/]+\/[^/]+/);
    expect(main).toContain(NAME());
    const wk = label.match(/Week \d+\s*·\s*([A-Z][a-z]{2}) (\d{1,2})\s*[–-]\s*([A-Z][a-z]{2}) (\d{1,2}), (\d{4})/);
    expect(wk, 'week label like "Week 48 · Nov 23 – Nov 29, 2026"').not.toBeNull();
    expect(new Date(`${wk[1]} ${wk[2]}, ${wk[5]}`).getDay()).toBe(1);
    expect(new Date(`${wk[3]} ${wk[4]}, ${wk[5]}`).getDay()).toBe(0);
    for (const c of ['TASK', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN', 'TOTAL']) expect(heads).toContain(c);
    expect(main).toContain(PROJECT_A);
    expect(addTask).toBeGreaterThan(0);
    for (const r of ['In Office Hours', 'Break', 'Overtime', 'Total Work Hours']) { expect(main).toContain(r); expect(readOnly[r]).not.toBe(false); }
    expect(user).toBe(true);
    expect(lead).toBe(false);
    expect(admin).toBe(false);
    expect(save).toBeGreaterThan(0);
    expect(submit).toBeGreaterThan(0);
    expect(nextGrey).toBe(true);
  });

  test('E2E-TS-043 Add Task, Select Task options, and only past days are open @e2e @timesheets', async ({ page }) => {
    test.skip(todayIdx() === 0, 'Precondition: today must not be a Monday.');
    expected('Add Task adds a row with Select Task listing the Project A tasks (TA001 QA Auto Task 1, TA002, TA003 …); after choosing, 7 day boxes; past days (incl. a past Saturday / Sunday) enabled, today and future disabled (TMS-BR-009, TMS-VR-008).');
    await openGrid(page, 'employee');
    const grid = new WeeklyTimesheetPage(page);
    // 1–3. Add Task › Select Task › QA Auto Task 1
    const { row, options } = await grid.addTaskRow(PROJECT_A, TASK_1);
    // 4. Every day box
    const enabled = await grid.boxEnabled(row);
    const want = [0, 1, 2, 3, 4, 5, 6].map((i) => i < todayIdx());
    actual(`Select Task options: ${options.join(' | ')}; day boxes ${enabled.length}; enabled ${JSON.stringify(enabled)}; expected (past days only) ${JSON.stringify(want)}. Not saved.`);
    expect(options.some((o) => /TA001/.test(o) && o.includes(TASK_1))).toBe(true);
    expect(options.some((o) => /TA002/.test(o))).toBe(true);
    expect(enabled.length).toBe(7);
    expect(enabled).toEqual(want);
  });

  test('E2E-TS-044 Day box value limits @e2e @timesheets', async ({ page }) => {
    test.skip(todayIdx() === 0, 'Precondition: a past day in the current week (today must not be a Monday).');
    expected('"24:00" accepted; "25:00" cleared silently with no message (TMS-VR-009, TMS-BR-010); "abc" cleared silently (TMS-VR-010); "00:30" accepted and TOTAL updates.');
    await openGrid(page, 'employee');
    const grid = new WeeklyTimesheetPage(page);
    const { row } = await grid.addTaskRow(PROJECT_A, TASK_1);
    const day = todayIdx() - 1;
    const mark = await startToasts(page);
    // 1–4. Values in turn
    const v24 = await grid.setDay(row, day, '24:00');
    const v25 = await grid.setDay(row, day, '25:00');
    const vabc = await grid.setDay(row, day, 'abc');
    const v030 = await grid.setDay(row, day, '00:30');
    const total = await grid.rowTotal(row);
    const msgs = await toastTexts(page, mark, 3000);
    actual(`24:00 → "${v24}"; 25:00 → "${v25}"; abc → "${vabc}"; 00:30 → "${v030}", row TOTAL "${total}"; messages "${msgs || 'none'}". Not saved.`);
    expect(v24).toMatch(/24:00/);
    expect(v25).toBe('');
    expect(vabc).toBe('');
    expect(v030).toMatch(/00:30/);
    expect(total).toMatch(/00:30/);
    expect(msgs).toBe('');
  });

  // ---------------- chain on last week: save → submit → Admin edit → reject → resubmit → approve ----------------

  test('E2E-TS-045 Save Timesheet (draft) and reopen it @e2e @timesheets', async ({ page }) => {
    expected('Toast "Timesheet Saved Successfully!"; badge "Pending Submission"; list row on top with Weekly Hours "03:30", Status "Pending Submission" and a pencil; the pencil reopens /edittimesheet/… with both hours and the comment.');
    const url = await openGrid(page, 'employee', -1);
    const grid = new WeeklyTimesheetPage(page);
    const list = new TimesheetListPage(page);
    const status0 = await grid.badge();
    test.skip(/Pending (Lead|Admin) Approval|Approved/.test(status0), `Precondition: the week of ${ddmmyyyy(CHAIN_MONDAY)} is already "${status0}" (earlier run).`);
    // 1. 02:00 on Monday and 01:30 on Tuesday
    const { row } = await grid.addTaskRow(PROJECT_A, TASK_1);
    await grid.setDay(row, 0, '02:00');
    await grid.setDay(row, 1, '01:30');
    // 2. User Comments
    await fill(grid.main, /User Comments/i, 'QA Auto save test');
    // 3. Save Timesheet
    const msg = await clickAndRead(grid.main, /^Save Timesheet$/i, 30_000);
    const status = await grid.badge();
    const label = await grid.weekLabel();
    test.info().annotations.push({ type: 'Created data', description: `Timesheet draft 03:30 on ${PROJECT_A} for ${NAME()}, week of ${ddmmyyyy(CHAIN_MONDAY)}` });
    // 4. The list
    const onTop = await chainOnTop(page);
    noteTop('save', onTop);
    const listRow = await text(chainRow(page));
    const pencils = await list.rowActions(chainRow(page)).count();
    // 5. Pencil
    await list.openWithPencil(chainRow(page));
    const editUrl = page.url();
    const values = await grid.inputs.evaluateAll((els) => els.map((e) => e.value).filter((v) => /\d{1,2}:\d{2}/.test(v)));
    const comment = await text(grid.main);
    saveState(S, { addUrl: url, employeeEditUrl: editUrl, weekLabel: label });
    actual(`Toast "${msg || 'none'}"; badge "${status}"; list row "${listRow}" (on top ${onTop}, actions ${pencils}); pencil → ${editUrl}; hours ${values.join(', ')}; comment kept ${comment.includes('QA Auto save test')}.`);
    expect(msg).toMatch(/Timesheet Saved Successfully!/i);
    expect(status).toBe('Pending Submission');
    expect(listRow).toMatch(/03:30/);
    expect(listRow).toMatch(/Pending Submission/);
    expect(onTop).toBe(true);
    expect(pencils).toBe(1);
    expect(editUrl).toMatch(/\/edittimesheet\/[^/]+\/[^/]+\/[^/]+/);
    expect(values).toEqual(expect.arrayContaining([expect.stringMatching(/02:00/), expect.stringMatching(/01:30/)]));
    expect(comment).toContain('QA Auto save test');
  });

  test('E2E-TS-046 Submit the timesheet @e2e @timesheets', async ({ page }) => {
    expected('Toast "Timesheet Submitted Successfully!"; status "Pending Admin Approval"; listed for the Admin with the count +1; the timesheet does appear in the lists (OI-548); whether the Run-as employee\'s row shows Recall is recorded (TMS-BR-031).');
    const before = await pendingCount(page);
    // 1. Pencil › Submit
    await open(page, 'employee');
    const list = new TimesheetListPage(page);
    const row = chainRow(page);
    test.skip(!(await row.count()) || !/Pending Submission/.test(await text(row)), `Precondition: the saved draft of ${ddmmyyyy(CHAIN_MONDAY)} from E2E-TS-045.`);
    await list.openWithPencil(row);
    const msg = await clickAndRead(new WeeklyTimesheetPage(page).main, /^Submit$/i, 30_000);
    // 2. The list
    const onTop = await chainOnTop(page);
    noteTop('submit', onTop);
    const listRow = await text(chainRow(page));
    const recall = await list.recallButton(chainRow(page)).count();
    // 3. Admin View › Pending Approval
    const after = await pendingCount(page);
    await list.openPendingApproval();
    const listed = (await tableRows(page)).some((r) => r.includes(NAME()) && r.includes(ddmmyyyy(CHAIN_MONDAY)));
    saveState(S, { submitted: true, pendingBefore: before, pendingAfter: after });
    actual(`Toast "${msg || 'none'}"; the Run-as employee row "${listRow}" (on top ${onTop}); Recall on her row: ${recall > 0} (recorded, TMS-BR-031); Admin pending ${before} → ${after}; listed for Admin ${listed} (OI-548).`);
    expect(msg).toMatch(/Timesheet Submitted Successfully!/i);
    expect(listRow).toMatch(/Pending Admin Approval/);
    expect(listed).toBe(true);
    expect(after).toBe(before + 1);
  });

  test('E2E-TS-037 Admin can change hours before approval (👁) @e2e @timesheets', async ({ page }) => {
    expected('👁 opens /edittimesheet/{id}/{week}/{employee} with Select, Admin Comments and Save, hours editable; after Save, Tuesday shows 02:00 and TOTAL / Weekly Hours are recalculated (TMS-BR-020).');
    // 1. Admin View › Pending Approval › 👁
    const url = await adminEye(page);
    const grid = new WeeklyTimesheetPage(page);
    saveState(S, { adminEditUrl: url });
    const hasSelect = await grid.statusSelects.count() + await grid.selectLabels.count();
    const hasAdminComments = await grid.adminCommentsLabels.count();
    const hasSave = await grid.saveButtons.count();
    // 2. Tuesday 01:30 → 02:00
    const row = grid.taskRow(TASK_1);
    const enabled = await grid.boxEnabled(row);
    const tue = await grid.setDay(row, 1, '02:00');
    // 3. Save
    const msg = await clickAndRead(grid.main, /^Save$/i, 20_000);
    // 4. Reopen with 👁
    await adminEye(page);
    const values = await grid.boxValues(grid.taskRow(TASK_1));
    const total = await grid.rowTotal(grid.taskRow(TASK_1));
    test.info().annotations.push({ type: 'Created data', description: `Admin changed Tuesday to 02:00 on ${NAME()}'s week of ${ddmmyyyy(CHAIN_MONDAY)}` });
    actual(`URL ${url}; Select ${hasSelect}, Admin Comments ${hasAdminComments}, Save ${hasSave}; boxes editable ${JSON.stringify(enabled)}; Tuesday typed "${tue}", save "${msg || 'none'}"; after reopen ${values.join(',')}, row TOTAL "${total}".`);
    expect(url).toMatch(/\/edittimesheet\/[^/]+\/[^/]+\/[^/]+/);
    expect(hasSelect).toBeGreaterThan(0);
    expect(hasAdminComments).toBeGreaterThan(0);
    expect(hasSave).toBeGreaterThan(0);
    expect(enabled.some(Boolean)).toBe(true);
    expect(values[1]).toMatch(/02:00/);
    expect(total).toMatch(/04:00/);
  });

  test('E2E-TS-038 A timesheet opened by URL is read-only for the Admin @e2e @timesheets @negative @prod-safe', async ({ page }) => {
    const { adminEditUrl } = readState(S);
    test.skip(!adminEditUrl, 'Needs the /edittimesheet/… address noted by E2E-TS-037 in this run.');
    expected('Pasted into a new tab (not via 👁) the grid is read-only: no Select dropdown and the hours cannot be edited (TMS-BR-021).');
    await signIn(page, 'admin');
    // 1. Paste the URL into a new tab
    const tab = await page.context().newPage();
    await tab.goto(adminEditUrl, { waitUntil: 'domcontentloaded' });
    await pause(tab, 6000);
    const grid = new WeeklyTimesheetPage(tab);
    const select = await grid.statusSelects.count() + await grid.selectLabels.count();
    const editable = await grid.rowInputs(grid.taskRow(TASK_1)).evaluateAll((els) => els.filter((e) => !e.disabled && !e.readOnly).length).catch(() => 0);
    actual(`Opened ${adminEditUrl} in a new tab: Select controls ${select}; editable hour boxes ${editable}.`);
    await tab.close();
    expect(select).toBe(0);
    expect(editable).toBe(0);
  });

  test('E2E-TS-047 Rejection without a saved comment, then with a saved comment, then resubmit @e2e @timesheets', async ({ page }) => {
    expected('Dialog "Reject Timesheet" — "Are you sure you want to reject this Timesheet?"; No changes nothing; Yes → "Timesheet status updated successfully", status Rejected (no reason needed, TMS-BR-022); the second rejection keeps the saved comment; the Run-as employee\'s row "Rejected" with a pencil; grid editable with the three comment boxes showing "QA Auto reject reason"; Save Timesheet and Submit available (TMS-BR-015).');
    // 1–2. Select › Reject › No
    await adminEye(page);
    const sheet = new WeeklyTimesheetPage(page);
    const list = new TimesheetListPage(page);
    const no = await sheet.decide('Reject', 'No');
    const afterNo = await sheet.badge();
    // 3. Reject › Yes
    const yes1 = await sheet.decide('Reject', 'Yes');
    // 4. The Run-as employee resubmits
    await open(page, 'employee');
    const r1 = await text(chainRow(page));
    await list.openWithPencil(chainRow(page));
    const resub = await clickAndRead(sheet.main, /^Submit$/i, 30_000);
    noteTop('resubmit', await chainOnTop(page));
    // 5. Admin: comment, Save, Reject › Yes
    await adminEye(page);
    await fill(sheet.main, /Admin Comments/i, 'QA Auto reject reason');
    await sheet.saveButtons.first().click();
    await pause(page, 2500);
    const yes2 = await sheet.decide('Reject', 'Yes');
    // 6. The Run-as employee opens the row
    await open(page, 'employee');
    const r2 = await text(chainRow(page));
    const pencil = await list.rowActions(chainRow(page)).count();
    await list.openWithPencil(chainRow(page));
    const grid = await text(sheet.main);
    const commentsBoxes = await sheet.textareas.count();
    const editableBoxes = await sheet.boxEnabled(sheet.taskRow(TASK_1));
    const buttons = { save: await sheet.saveTimesheetButtons.count(), submit: await sheet.submitButtons.count() };
    actual(`Dialog "${no.dialogText}"; after No: "${afterNo}"; reject 1 "${yes1.toast || 'none'}"; the Run-as employee row after reject "${r1}"; resubmit "${resub || 'none'}"; reject 2 "${yes2.toast || 'none'}"; row "${r2}" (actions ${pencil}); grid shows reason ${grid.includes('QA Auto reject reason')}, comment boxes ${commentsBoxes}, editable days ${JSON.stringify(editableBoxes)}; buttons ${JSON.stringify(buttons)}.`);
    expect(no.dialogText).toMatch(/Reject Timesheet/);
    expect(no.dialogText).toMatch(/Are you sure you want to reject this Timesheet\?/);
    expect(afterNo).toBe('Pending Admin Approval');
    expect(yes1.toast).toMatch(/Timesheet status updated successfully/i);
    expect(r1).toMatch(/Rejected/);
    expect(resub).toMatch(/Submitted Successfully/i);
    expect(yes2.toast).toMatch(/Timesheet status updated successfully/i);
    expect(r2).toMatch(/Rejected/);
    expect(pencil).toBeGreaterThan(0);
    expect(grid).toContain('QA Auto reject reason');
    expect(commentsBoxes).toBeGreaterThanOrEqual(3);
    expect(editableBoxes.some(Boolean)).toBe(true);
    expect(buttons).toEqual({ save: 1, submit: 1 });
  });

  test('E2E-TS-048 Resubmit a rejected timesheet @e2e @timesheets', async ({ page }) => {
    expected('"Timesheet Submitted Successfully!"; status back to "Pending Admin Approval" with the new hours; listed again in Admin View › Pending Approval.');
    // 1. Pencil › one day to 01:00 › Submit
    await open(page, 'employee');
    test.skip(!/Rejected/.test(await text(chainRow(page))), `Precondition: the week of ${ddmmyyyy(CHAIN_MONDAY)} is Rejected (E2E-TS-047).`);
    await new TimesheetListPage(page).openWithPencil(chainRow(page));
    const grid = new WeeklyTimesheetPage(page);
    const v = await grid.setDay(grid.taskRow(TASK_1), 2, '01:00');
    const msg = await clickAndRead(grid.main, /^Submit$/i, 30_000);
    noteTop('resubmit after edit', await chainOnTop(page));
    const row = await text(chainRow(page));
    await adminEye(page).catch(() => {});
    const listedForAdmin = /edittimesheet/.test(page.url());
    actual(`Wednesday set "${v}"; toast "${msg || 'none'}"; row "${row}"; listed in Admin Pending Approval ${listedForAdmin}.`);
    expect(msg).toMatch(/Timesheet Submitted Successfully!/i);
    expect(row).toMatch(/Pending Admin Approval/);
    expect(row).toMatch(/05:00/);
    expect(listedForAdmin).toBe(true);
  });

  test('E2E-TS-049 Approve, and an unsaved Admin comment is discarded @e2e @timesheets', async ({ page }) => {
    expected('Dialog "Approve Timesheet" — "Are you sure you want to approve this Timesheet?"; No changes nothing; Yes → "Timesheet status updated successfully"; status Approved, comments locked, Export appears (TMS-BR-019); the unsaved "QA Auto unsaved" is not kept (TMS-BR-014, observed; OI-549 — recorded).');
    // 1–2. 👁, Admin comment without Save
    await adminEye(page);
    const sheet = new WeeklyTimesheetPage(page);
    await fill(sheet.main, /Admin Comments/i, 'QA Auto unsaved');
    // 3. Approve › No
    const no = await sheet.decide('Approve', 'No');
    const afterNo = await sheet.badge();
    // 4. Approve › Yes
    const yes = await sheet.decide('Approve', 'Yes');
    // 5. Reopen with 👁
    await adminEye(page, { tab: /^Timesheets$/, status: /Approved/ });
    const grid = await text(sheet.main);
    const locked = await sheet.textareas.evaluateAll((els) => els.every((e) => e.disabled || e.readOnly));
    const exportBtn = await sheet.exportButtons.count();
    noteTop('approve', await chainOnTop(page));
    actual(`Dialog "${no.dialogText}"; after No "${afterNo}"; approve "${yes.toast || 'none'}"; reopened badge "${(grid.match(STATUS_RE) || [''])[0]}"; comments locked ${locked}; Export ${exportBtn}; unsaved comment kept: ${grid.includes('QA Auto unsaved')} (OI-549, recorded).`);
    expect(no.dialogText).toMatch(/Approve Timesheet/);
    expect(no.dialogText).toMatch(/Are you sure you want to approve this Timesheet\?/);
    expect(afterNo).toBe('Pending Admin Approval');
    expect(yes.toast).toMatch(/Timesheet status updated successfully/i);
    expect(grid).toMatch(/Approved/);
    expect(locked).toBe(true);
    expect(exportBtn).toBeGreaterThan(0);
  });

  test('E2E-TS-050 An approved timesheet is read-only for the employee @e2e @timesheets @negative @prod-safe', async ({ page }) => {
    const { employeeEditUrl } = readState(S);
    expected('Row "Approved" with no pencil and no Recall; by URL the grid is read-only, comments locked, any saved Admin comment shown; no Save Timesheet or Submit (TMS-BR-019).');
    // 1. The list
    await open(page, 'employee');
    const list = new TimesheetListPage(page);
    const sheet = new WeeklyTimesheetPage(page);
    const approved = list.row('Approved');
    test.skip(!(await approved.count()), 'Test data: The Run-as employee has no Approved timesheet (E2E-TS-049).');
    const row = await text(approved);
    const actions = await list.rowActions(approved).count();
    // 2. By URL
    const url = employeeEditUrl && (await text(chainRow(page))).includes('Approved') ? employeeEditUrl : null;
    test.skip(!url, 'Needs the /edittimesheet/… address of the approved chain week (E2E-TS-045 / 049 in this run).');
    await page.goto(url, { waitUntil: 'domcontentloaded' }); await pause(page, 6000);
    // 3. Try to edit
    const editable = await sheet.editableFields.evaluateAll((els) => els.filter((e) => !e.disabled && !e.readOnly).length);
    const grid = await text(sheet.main);
    const buttons = await sheet.saveOrSubmitButtons.count();
    actual(`Row "${row}" (actions ${actions}); by URL: editable fields ${editable}; Save/Submit buttons ${buttons}; saved Admin comment shown ${grid.includes('QA Auto reject reason')}.`);
    expect(actions).toBe(0);
    expect(editable).toBe(0);
    expect(buttons).toBe(0);
  });

  test('E2E-TS-051 Export an approved timesheet (report) @e2e @timesheets', async ({ page }) => {
    needsYes('E2E-TS-051', 'file download: Export of the approved QA timesheet');
    expected('A file downloads (name and format recorded, OI-542) with the employee, the week, hours per task per day and totals matching the grid (Weekly Hours as on the list).');
    // 1. Admin View › 👁 on the approved row
    await adminEye(page, { tab: /^Timesheets$/, status: /Approved/ });
    // 2. Export
    const [download] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), new WeeklyTimesheetPage(page).exportButtons.first().click()]);
    const file = test.info().outputPath(download.suggestedFilename());
    await download.saveAs(file);
    // 3. Open the file (text formats are read; spreadsheets / PDFs are recorded by name only)
    const name = download.suggestedFilename();
    const body = /\.(csv|txt|json|html?)$/i.test(name) ? fs.readFileSync(file, 'utf8') : '';
    actual(`Downloaded "${name}" (${fs.statSync(file).size} bytes; OI-542); text checks: name ${body ? body.includes(NAME()) : 'n/a'}, 05:00 ${body ? /05:00|\b5(\.0+)?\b/.test(body) : 'n/a'}.`);
    expect(fs.statSync(file).size).toBeGreaterThan(0);
    if (body) { expect(body).toContain(NAME()); expect(body).toMatch(/05:00|\b5(\.0+)?\b/); }
  });

  // ---------------- other grid cases ----------------

  test('E2E-TS-052 Attendance-derived day labels @e2e @timesheets', async ({ page }) => {
    test.skip(!LABEL_WEEK, 'Test data: set E2E_TS_LABEL_WEEK (Monday, YYYY-MM-DD) to a week of the Run-as employee with a past weekend day, a missing-punch day and an approved Casual Leave.');
    expected('Day columns show "Weekend", "Missing Punch" and "Casual Leave" on the matching days; In Office Hours matches Attendance for each day (TMS-BR-012, DEP-402); a week with no labels at all is recorded (OI-551).');
    // the leave type of that week's approved leave: E2E_TS_LABEL_LEAVE_TYPE, else the organisation's own leave type (never a fixed name)
    const LABEL_LEAVE = process.env.E2E_TS_LABEL_LEAVE_TYPE || TENANT.leaveType;
    const target = new Date(`${LABEL_WEEK}T00:00:00`);
    const weeks = Math.round((monday(target) - monday(new Date())) / (7 * 864e5));
    // 1. That week's timesheet (by URL)
    await openGrid(page, 'employee', weeks);
    const sheet = new WeeklyTimesheetPage(page);
    // 2. Day headers and In Office Hours
    const heads = (await sheet.head.innerText().catch(() => '')).replace(/\s+/g, ' ');
    const grid = await text(sheet.main);
    const inOffice = await sheet.labelRowCells('In Office Hours');
    actual(`Week ${await sheet.weekLabel()}; headers "${heads}"; labels: Weekend ${grid.includes('Weekend')}, Missing Punch ${grid.includes('Missing Punch')}, ${LABEL_LEAVE} ${grid.includes(LABEL_LEAVE)}; In Office Hours ${inOffice.join(' | ')} (compare with Attendance; OI-551 if no labels).`);
    for (const l of ['Weekend', 'Missing Punch', LABEL_LEAVE]) expect(grid).toContain(l);
  });

  test('E2E-TS-053 Overtime and Total Work Hours @e2e @timesheets', async ({ page }) => {
    expected('Weekend day: Overtime 02:00 and Total Work Hours 02:00; working day: no Overtime added, Total Work Hours 01:30; Break read-only (value recorded); rule unclear (OI-550) — recorded. Nothing saved.');
    // Two weeks back: every day is in the past and the chain week is not touched.
    await openGrid(page, 'employee', -2);
    const grid = new WeeklyTimesheetPage(page);
    const status = await grid.badge();
    test.skip(/Pending (Lead|Admin) Approval|Approved/.test(status), `Precondition: the week two weeks back is "${status}" and cannot be edited.`);
    const inOffice = await grid.labelRowCells('In Office Hours');
    const { row } = await grid.addTaskRow(PROJECT_A, TASK_1);
    // 1. 02:00 on Saturday (In Office Hours expected 0)
    await grid.setDay(row, 5, '02:00');
    // 2. 01:30 on Wednesday
    await grid.setDay(row, 2, '01:30');
    // 3. Overtime, Break, Total Work Hours (columns: label, MON…SUN, TOTAL)
    const ot = await grid.labelRowCells('Overtime');
    const br = await grid.labelRowCells('Break');
    const tw = await grid.labelRowCells('Total Work Hours');
    const breakEditable = await grid.rowInputs(grid.labelRow('Break')).evaluateAll((els) => els.some((e) => !e.disabled && !e.readOnly)).catch(() => false);
    // 4. Not saved
    actual(`In Office ${inOffice.join(' | ')}; Overtime ${ot.join(' | ')}; Break ${br.join(' | ')} (editable ${breakEditable}); Total Work Hours ${tw.join(' | ')} (OI-550). Not saved.`);
    test.skip(!/^(0|00:00|-|)$/.test(inOffice[6] || ''), `Precondition: Saturday's In Office Hours must be 0 (it is "${inOffice[6]}").`);
    expect(ot[6]).toMatch(/02:00/);
    expect(tw[6]).toMatch(/02:00/);
    expect(ot[3] || '').not.toMatch(/01:30/);
    expect(tw[3]).toMatch(/01:30/);
    expect(breakEditable).toBe(false);
  });

  test('E2E-TS-054 Week navigation @e2e @timesheets @prod-safe', async ({ page }) => {
    expected('Intended: ‹ opens the previous week and › the next; › greyed on the current week. Currently ‹ did nothing (OI-546) — the week is then opened by URL. The new week\'s badge is its own (must not carry the previous week\'s "Approved").');
    await openGrid(page, 'employee');
    const grid = new WeeklyTimesheetPage(page);
    const current = await grid.weekLabel();
    // 1. ‹
    await grid.previousWeekButton.click().catch(() => {});
    await pause(page, 3000);
    const prev = await grid.weekLabel();
    // 2. ›
    await grid.nextWeekButton.click().catch(() => {});
    await pause(page, 3000);
    const back = await grid.weekLabel();
    // 3. Current week, ›
    const nextGrey = await grid.nextWeekGreyed();
    // 4. From the Approved chain week to the current (draft) week, by URL
    const { addUrl } = readState(S);
    let approvedBadge = '';
    let draftBadge = '';
    if (addUrl) {
      await page.goto(addUrl, { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
      approvedBadge = await grid.badge();
      const cur = shiftWeek(addUrl, 1);
      if (cur) { await page.goto(cur, { waitUntil: 'domcontentloaded' }); await pause(page, 5000); draftBadge = await grid.badge(); }
    }
    actual(`Current "${current}"; after ‹ "${prev}"; after › "${back}"; › greyed on current ${nextGrey}; chain week badge "${approvedBadge || 'not opened'}" → current week badge "${draftBadge || 'not opened'}".`);
    expect(nextGrey).toBe(true);
    if (approvedBadge === 'Approved' && draftBadge) expect(draftBadge).not.toBe('Approved');
    if (prev === current) failureType('Known defect', 'OI-546 ‹ on the weekly grid does nothing — still present');
    expect(prev, '‹ opens the previous week').not.toBe(current);
    expect(back).toBe(current);
  });

  test('E2E-TS-055 Refresh keeps the user signed in @e2e @timesheets @negative @prod-safe', async ({ page }) => {
    expected('Intended: F5 on /addtimesheet/… and /edittimesheet/… reloads the same week and data and the user stays signed in. Currently the reload signed the user out (E2-E-05, OI-547).');
    const results = [];
    // 1. F5 on /addtimesheet/…
    await openGrid(page, 'employee');
    const list = new TimesheetListPage(page);
    const grid = new WeeklyTimesheetPage(page);
    for (const kind of ['addtimesheet', 'edittimesheet']) {
      if (kind === 'edittimesheet') {
        await open(page, 'employee');
        const pencil = list.row(/Pending Submission|Rejected/);
        if (!(await pencil.count())) { results.push({ kind, skipped: true }); continue; }
        await list.openWithPencil(pencil);
      }
      const label = await grid.weekLabel();
      const url = page.url();
      await page.keyboard.press('F5');
      await pause(page, 8000);
      const signedOut = /login|signin/i.test(page.url()) || (await page.getByRole('button', { name: /^(Login|Sign in)$/i }).count()) > 0;
      results.push({ kind, url, sameUrl: page.url() === url, sameWeek: (await grid.weekLabel()) === label, signedOut });
    }
    actual(results.map((r) => (r.skipped ? `${r.kind}: no editable row to open` : `${r.kind}: same URL ${r.sameUrl}, same week ${r.sameWeek}, signed out ${r.signedOut}`)).join('; '));
    const out = results.filter((r) => r.signedOut);
    if (out.length) failureType('Known defect', 'E2-E-05 / OI-547 reload of the timesheet grid signs the user out — still present');
    for (const r of results.filter((x) => !x.skipped)) { expect(r.signedOut).toBe(false); expect(r.sameWeek).toBe(true); }
  });

  test('E2E-TS-056 No active project in the week @e2e @timesheets @negative @prod-safe', async ({ page }) => {
    expected('A week before the Project A start date shows "No active projects assigned for this period." and no project row; a week inside the dates shows the Project A row with Add Task (TMS-BR-011, DEP-401).');
    // Project A's Start Date (Admin, Projects list)
    await signIn(page, 'admin');
    await openMenu(page, 'Timesheets', 'Projects', PROJECTS);
    await new TimesheetProjectsPage(page).filter(PROJECT_A);
    const row = (await tableRows(page)).find((r) => r.includes(PROJECT_A)) || '';
    test.skip(!row, `Test data: "${PROJECT_A}" does not exist (E2E-TS-009).`);
    const [dd, mm, yy] = (row.match(/\d{2}\/\d{2}\/\d{4}/) || ['01/01/2000'])[0].split('/').map(Number);
    const start = new Date(yy, mm - 1, dd);
    const weeksBefore = Math.round((monday(start) - monday(new Date())) / (7 * 864e5)) - 1;
    // 1. Week before the start (by URL)
    await openGrid(page, 'employee', weeksBefore);
    const grid = new WeeklyTimesheetPage(page);
    const before = await text(grid.main);
    // 2. A week inside the dates (current week)
    await openGrid(page, 'employee');
    const inside = await text(grid.main);
    const addTask = await grid.addTaskButtons(PROJECT_A).count();
    actual(`Start ${start.toDateString()}; ${weeksBefore} weeks: empty text ${before.includes('No active projects assigned for this period.')}, project row ${before.includes(PROJECT_A)}; current week: project row ${inside.includes(PROJECT_A)}, Add Task ${addTask}.`);
    expect(before).toContain('No active projects assigned for this period.');
    expect(before).not.toContain(PROJECT_A);
    expect(inside).toContain(PROJECT_A);
    expect(addTask).toBeGreaterThan(0);
  });

  // ---------------- TMS-P-04-M1 Recall ----------------

  test('E2E-TS-057 Recall a submitted timesheet (Cancel, then Confirm) @e2e @timesheets', async ({ page }) => {
    expected('Dialog "Recall Timesheet" — "Are you sure you want to recall this timesheet?" with Cancel / Confirm; Cancel leaves the status; Confirm → "Timesheet Recalled Successfully!", status "Pending Submission", pencil back, grid editable and submittable; removed from Admin View Pending Approval (count −1). Differences recorded (OI-556).');
    // Find a row with Recall: the Run-as employee's (submit a QA week three weeks back if needed), else the Admin's own row.
    let who = 'employee';
    const list = new TimesheetListPage(page);
    const grid = new WeeklyTimesheetPage(page);
    await open(page, who);
    let row = list.rowWithRecall();
    if (!(await row.count())) {
      await openGrid(page, 'employee', -3);
      if (!/Pending (Lead|Admin) Approval|Approved/.test(await grid.badge())) {
        const { row: task } = await grid.addTaskRow(PROJECT_A, TASK_1);
        await grid.setDay(task, 0, '01:00');
        const sub = await clickAndRead(grid.main, /^Submit$/i, 30_000);
        if (/Success/i.test(sub)) test.info().annotations.push({ type: 'Created data', description: `Timesheet 01:00 on ${PROJECT_A} for ${NAME()}, three weeks back (for Recall)` });
      }
      await open(page, who);
      row = list.rowWithRecall();
    }
    if (!(await row.count()) && ADMIN_MEMBER) {
      who = 'admin';
      await open(page, who);
      row = list.rowWithRecall(/OWN/);
    }
    test.skip(!(await row.count()), 'Test data: no timesheet row shows Recall (the Run-as employee\'s rows have no Recall at Pending Admin Approval; the Admin\'s own row needs E2E_TS_ADMIN_MEMBER_NAME and a submitted week).');
    const week = ((await text(row)).match(/\d{2}\/\d{2}\/\d{4}/) || [''])[0];
    const statusBefore = ((await text(row)).match(STATUS_RE) || [''])[0];
    const countBefore = statusBefore === 'Pending Admin Approval' ? await pendingCount(page) : NaN;
    await open(page, who);
    const target = () => list.row(week);
    // 1–2. Recall › Cancel
    await list.recallButton(target()).click();
    const dialogText = await text(list.confirmBox);
    await list.recallCancelButton.click();
    await pause(page, 1500);
    const afterCancel = ((await text(target())).match(STATUS_RE) || [''])[0];
    // 3. Recall › Confirm
    await list.recallButton(target()).click();
    const mark = await startToasts(page);
    await list.recallConfirmButton.click();
    const msg = await toastTexts(page, mark, 30_000);
    await pause(page, 2500);
    const after = await text(target());
    const onTop = ((await tableRows(page))[0] || '').includes(week);
    if (who === 'employee') noteTop('recall', onTop);
    // 4. Pencil
    await list.openWithPencil(target());
    const editable = await grid.boxEnabled(grid.taskRow(/QA Auto Task|Task/)).catch(() => []);
    const submit = await grid.submitButtons.count();
    const countAfter = Number.isNaN(countBefore) ? NaN : await pendingCount(page);
    logCleanup(`E2E-TS-057: ${who === 'admin' ? 'Admin\'s own' : NAME() + '\'s'} QA timesheet of ${week} was recalled to Pending Submission.`);
    actual(`${who} row ${week} (${statusBefore}); dialog "${dialogText}"; after Cancel "${afterCancel}"; confirm "${msg || 'none'}"; row now "${after}" (on top ${onTop}); editable days ${JSON.stringify(editable)}; Submit ${submit}; Admin pending ${countBefore} → ${countAfter} (OI-556).`);
    expect(dialogText).toMatch(/Recall Timesheet/);
    expect(dialogText).toMatch(/Are you sure you want to recall this timesheet\?/);
    expect(afterCancel).toBe(statusBefore);
    expect(msg).toMatch(/Timesheet Recalled Successfully!/i);
    expect(after).toMatch(/Pending Submission/);
    expect(editable.some(Boolean)).toBe(true);
    expect(submit).toBeGreaterThan(0);
    if (!Number.isNaN(countBefore)) expect(countAfter).toBe(countBefore - 1);
  });
});
