// ------------------------------------------------------------------
// REGRESSION — 17. Timesheets (REG-TS-001…018), approved 28-Nov-2026
// (Regression_Test_Cases_v0.1.md §17, parts A and B). Added, not yet run. Part C not automated.
//
// Your organisation: Admin = 'admin', the Run-as employee = 'employee'. Work happens on a QA-named project
// ("QA Reg Project …") with the Run-as employee as member, created once per run (qaProject).
// Cases that read hours written by the midnight engine (TS-003…007) use the tester's
// branch-midnight method: the Run-as employee's QA branch is moved so its midnight is minutes away (needs yes).
// Their working hour is expected to start 23:00 branch-local (check-in from 22:45), so they can punch right after the move.
// Weekend cases skip unless it is the right weekday late evening in some time zone.
// Project Lead cases need a second employee login → skipped as test data.
// ------------------------------------------------------------------
const {
  test, expect, expected, actual, failureType, signIn, openMenu, tableRows, tableHeaders,
  needsYes, startToasts, toastTexts, fill, choose, clickAndRead, dialog, stamp,
} = require('../../utils/sanity');
const { pickDate, addDays, listFormat } = require('../../utils/datePicker');
const { employeeFact, needEmployee, orgName } = require('../../config/environments');
const { readState, saveState } = require('../../utils/runState');
const { crossBranchMidnight, logCleanup } = require('../../utils/timeTravel');
const { CheckInPage, AttendanceStatusPage } = require('../../pages/AttendancePages');
const { ApplyLeavePage, LeaveStatusPage } = require('../../pages/LeavePages');
const {
  TimesheetProjectsPage, ProjectFormModal, ProjectDetailPage, TimesheetListPage, TimesheetEntryForm, dialogOrMain,
} = require('../../pages/TimesheetPages');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)
const TENANT = useTenantLeaveTypes(test);   // TENANT.leaveType: a leave type the Run-as Employee holds a balance in (Test Data "Leave type", else found / created)

const S = 'regression-ts';
// The Run-as employee's name (no fallback to anyone's name): a test that needs it skips as a test-data issue when it is missing.
const NAME = () => needEmployee('NAME', 'timesheet and leave rows are found by it');
const BRANCH = employeeFact('BRANCH');
const PROJECTS = TimesheetProjectsPage.URL;
const TIMESHEETS = TimesheetListPage.URL;

// ---------------- branch-midnight helpers ----------------

/** The day that would close now if a branch were moved so its midnight is 6–25 min away (null if no zone fits). */
function dayClosingSomewhere(minMin = 6, maxMin = 25) {
  for (let off = -720; off <= 840; off += 15) {
    const local = new Date(Date.now() + off * 60_000);
    const toMidnight = 1440 - (local.getUTCHours() * 60 + local.getUTCMinutes());
    if (toMidnight >= minMin && toMidnight <= maxMin) return new Date(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  }
  return null;
}
/** The branch's closing day (its local date while it is just before midnight). */
function branchDate(moved) {
  const d = new Date(Date.now() + moved.offset * 60_000);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}
const toMin = (t) => { const m = String(t || '').match(/(\d{1,3}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : (/^\s*0\s*$/.test(String(t)) ? 0 : NaN); };
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

/** Common options: the Run-as employee's branch, your organisation's Admin. */
const closeOpts = (page, extra) => ({ branch: BRANCH, signInAdmin: () => signIn(page, 'admin'), minMinutes: 10, ...extra });

/** Employee: check in, stay `minutes`, check out (checkOut=false leaves the session open). */
async function workSession(page, minutes, { checkOut = true } = {}) {
  await signIn(page, 'employee');
  const ci = new CheckInPage(page); await ci.open();
  const inn = await ci.press(ci.checkInButton);
  if (!checkOut) return `in: ${inn.toasts || inn.serverMessage} (${inn.state}); no check-out`;
  await page.waitForTimeout(minutes * 60_000);
  const out = await ci.press(ci.checkOutButton);
  return `in: ${inn.toasts || inn.serverMessage}; out after ${minutes} min: ${out.toasts || out.serverMessage} (${out.state})`;
}

/** Admin: Attendance Status row of the employee on `date` + its Hours cell + the API `hours` (seconds) for that date. */
async function statusInfo(page, date) {
  await signIn(page, 'admin');
  const bodies = [];
  page.on('response', async (r) => { if (/\/(?:v4|api)\/.*attendance/i.test(r.url()) && /json/.test(r.headers()['content-type'] || '')) bodies.push(await r.json().catch(() => null)); });
  const st = new AttendanceStatusPage(page); await st.open();
  const row = (await st.filter(date, NAME()))[0] || '';
  const h = await tableHeaders(page);
  const cells = await page.locator('tbody tr').filter({ hasText: NAME() }).first().locator('td').allInnerTexts().catch(() => []);
  const hours = cells[h.findIndex((x) => /Hours/i.test(x))] || '';
  // API: an object dated `date` that has `hours`
  const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  let api = null;
  const walk = (o) => { if (!o || typeof o !== 'object' || api !== null) return; if ('hours' in o && JSON.stringify(o).includes(iso)) { api = o.hours; return; } Object.values(o).forEach(walk); };
  bodies.forEach(walk);
  return { row, hours, api };
}
/** Closed-day check for crossBranchMidnight: the Status row once it is no longer open, else null. */
async function closedStatus(page, date) {
  const s = await statusInfo(page, date);
  return s.row && !/updating|checked.?in|currently/i.test(s.row) ? s : null;
}

/** Employee: opens the new-timesheet form on the week of `date` and reads the cell of `label` ("In Office", "Overtime") for that day. */
async function weekCell(page, date, label = /In Office/i) {
  const weekStart = (d) => addDays(d, -d.getDay()).getTime();
  const diff = Math.round((weekStart(new Date()) - weekStart(date)) / (7 * 864e5));
  const form = await newTimesheet(page, Math.max(diff, 0));
  for (let i = 0; i < -diff; i++) { await form.nextWeekButton.click().catch(() => {}); await page.waitForTimeout(1500); }
  const heads = (await form.headers.allInnerTexts()).map((x) => x.trim());
  let i = heads.findIndex((x) => new RegExp(`\\b${date.getDate()}\\b`).test(x) && new RegExp(DAY[date.getDay()], 'i').test(x));
  if (i < 0) i = 1 + date.getDay();
  const cell = form.labelCells(label).nth(i);
  const info = await cell.evaluate((c) => ({ text: c.innerText.trim(), cls: `${c.className} ${c.firstElementChild?.className || ''}`, title: c.title || '', bg: getComputedStyle(c).backgroundColor })).catch(() => ({ text: '', cls: '', title: '', bg: '' }));
  const row = await form.labelCells(label).allInnerTexts().catch(() => []);
  await page.keyboard.press('Escape');
  return { ...info, header: heads[i] || '', row: row.map((x) => x.trim()) };
}

/** Employee applies a full-day Casual Leave on `date`; Admin then approves / cancels it with the review dialog. */
async function applyLeaveOn(page, date) {
  await signIn(page, 'employee');
  const apply = new ApplyLeavePage(page); await apply.open();
  await apply.chooseType(TENANT.leaveType); await apply.chooseDates(date); await apply.reason.fill('QA Auto timesheet leave day');
  const m = await startToasts(page); await apply.submit();
  const msg = await toastTexts(page, m, 30_000, /submitted|error|already|balance|cannot/i);
  if (/submitted/i.test(msg)) test.info().annotations.push({ type: 'Created data', description: `Casual Leave ${listFormat(date)} for ${NAME()}` });
  return msg;
}
async function reviewLeave(page, date, action) {
  await signIn(page, 'admin');
  const ls = new LeaveStatusPage(page); await ls.open();
  await ls.switchToAdmin.click(); await pause(page, 2000);
  await page.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
  await ls.search.fill(NAME()); await ls.search.press('Enter'); await pause(page, 2500);
  await ls.row(listFormat(date)).click();
  const m = await startToasts(page);
  await dialog(page).getByRole('button', { name: new RegExp(`^\\s*${action}\\s*$`, 'i') }).first().click();
  await page.locator('[role=dialog], [role=alertdialog]').last().getByRole('button', { name: new RegExp(`^\\s*(${action}|Yes|Confirm)\\s*$`, 'i') }).last().click().catch(() => {});
  return toastTexts(page, m, 30_000, /Success|Approved|Cancelled|error|fail/i);
}

// ---------------- helpers (only for this file) ----------------

async function open(page, who, item, url) {
  await signIn(page, who);
  await openMenu(page, 'Timesheets', item, url);
  await pause(page, 2000);
}

/** The run's QA project with the employee as member. Created once per run (Admin), then re-used. */
async function qaProject(page) {
  const st = readState(S);
  if (st.project) return st.project;
  await open(page, 'admin', 'Projects', PROJECTS);
  const name = `QA Reg Project ${stamp()}`;
  await new TimesheetProjectsPage(page).addOrProjectButton.click();
  const modal = new ProjectFormModal(page, dialogOrMain(page));
  await fill(modal.root, /Project Name|^Name/i, name);
  await pickDate(page, modal.startDate, addDays(new Date(), -30)).catch(() => {});
  await pickDate(page, modal.endDate, addDays(new Date(), 120)).catch(() => {});
  await fill(modal.root, /Description/i, 'QA auto regression').catch(() => {});
  await clickAndRead(modal.root, /^(Add|Save|Create)$/i);
  await addMember(page, name);
  await open(page, 'admin', 'Projects', PROJECTS);
  const row = (await tableRows(page)).find((r) => r.includes(name)) || '';
  expect(row, 'QA project created').not.toBe('');
  test.info().annotations.push({ type: 'Created data', description: `Project ${name} with ${NAME()}` });
  saveState(S, { project: name });
  return name;
}

/** Admin: adds the employee as a member of a project (opens the project from the list). */
async function addMember(page, project) {
  return new TimesheetProjectsPage(page).addMemberFromList(project, NAME());
}

/** Employee: opens a new weekly timesheet form (optionally moves `weeksBack` weeks back first). Returns the form. */
async function newTimesheet(page, weeksBack = 0) {
  await open(page, 'employee', 'Timesheets', TIMESHEETS);
  await new TimesheetListPage(page).addTimesheetButtonLoose.click();
  const form = new TimesheetEntryForm(page);
  for (let i = 0; i < weeksBack; i++) { await form.previousWeekButton.click().catch(() => {}); await page.waitForTimeout(1500); }
  return form;
}

/** Employee: submits a week with `hours` on Monday for the project. `weeksBack` lets each test use its own week. */
async function submitWeek(page, project, hours = '08:00', weeksBack = 0) {
  const form = await newTimesheet(page, weeksBack);
  await choose(form.root, /Project/i, project);
  await form.hourInputs.nth(1).fill(hours).catch(async () => form.hourInputs.first().fill(hours));
  const msg = await clickAndRead(form.root, /^Submit$/i);
  if (/Success/i.test(msg)) test.info().annotations.push({ type: 'Created data', description: `Timesheet ${hours} on ${project} by ${NAME()} (${weeksBack} week(s) back)` });
  return msg;
}

/** Admin: opens the employee's newest timesheet with `status` in Admin View; returns the form. */
async function adminOpen(page, status = /Pending/) {
  await open(page, 'admin', 'Timesheets', TIMESHEETS);
  const list = new TimesheetListPage(page);
  await list.switchToAdminView.click().catch(() => {});
  await pause(page, 2500);
  return list.openRow(list.row(NAME(), status));
}

/** Employee: opens their newest timesheet row with `status`; returns the form (null when there is no such row). */
async function employeeOpen(page, status) {
  await open(page, 'employee', 'Timesheets', TIMESHEETS);
  const list = new TimesheetListPage(page);
  const row = list.row(status);
  if (!(await row.count())) return null;
  return list.openRow(row);
}

/** Admin: rejects the open timesheet with a comment. `saveFirst` presses Save before Reject (VX-16 work-around). */
async function rejectWithComment(page, form, comment, { saveFirst = false } = {}) {
  await form.commentBox.fill(comment);
  if (saveFirst) await clickAndRead(form.root, /^Save$/i, 15_000).catch(() => '');
  const msg = await clickAndRead(form.root, /^Reject$/i);
  await form.confirmButton(/^(Reject|Yes|Confirm)$/i).click().catch(() => {});
  return msg;
}

/** Admin: enable (true) / disable (false) a project with its row switch. */
async function setProjectEnabled(page, project, on) {
  await open(page, 'admin', 'Projects', PROJECTS);
  const projects = new TimesheetProjectsPage(page);
  const sw = projects.rowSwitch(project);
  if (((await sw.getAttribute('aria-checked').catch(() => '')) === 'true') === on) return 'already';
  await sw.click();
  await projects.switchConfirmButton.click().catch(() => {});
  await pause(page, 2000);
  return 'switched';
}

/** Employee: the project names offered in a new timesheet. */
async function offeredProjects(page) {
  const form = await newTimesheet(page);
  await form.projectPicker.click().catch(() => {});
  await pause(page, 1200);
  const items = (await form.options.allInnerTexts()).map((x) => x.trim());
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  return items;
}

test.describe('Regression › Timesheets', () => {
  test.slow();

  // ======================= A. Functional regression =======================

  test('REG-TS-001 Reject with comment, edit, resubmit @regression @timesheets', async ({ page }) => {
    expected('The Admin\'s reject comment is visible to the employee and kept; after editing Monday and resubmitting the week is Pending again with the new hours.');
    const project = await qaProject(page);
    const sub = await submitWeek(page, project, '08:00', 1);
    expect(sub).toMatch(/Success|Submitted/i);
    const comment = `QA reject ${stamp()}`;
    const d = await adminOpen(page);
    const rej = await rejectWithComment(page, d, comment);
    const e = await employeeOpen(page, /Rejected/);
    expect(e, 'rejected week listed for the employee').not.toBeNull();
    const seen = (await e.root.innerText()).includes(comment);
    await e.hourInputs.nth(1).fill('07:30');
    const resub = await clickAndRead(e.root, /^(Submit|Resubmit)$/i);
    await open(page, 'employee', 'Timesheets', TIMESHEETS);
    const row = (await tableRows(page))[0] || '';
    actual(`Submit "${sub}". Reject "${rej}" with "${comment}". Comment visible to employee: ${seen}. Resubmit "${resub}". Newest row: ${row}.`);
    expect(seen).toBe(true);
    expect(row).toMatch(/Pending/i);
    expect(row).toMatch(/07:30/);
  });

  test('REG-TS-002 Editing an approved timesheet @regression @timesheets', async ({ page }) => {
    expected('An approved week is locked for the employee (record: editable while Approved = open question).');
    const e = await employeeOpen(page, /Approved/);
    test.skip(!e, 'Test data: the employee has no Approved timesheet yet (SAN-TS-005 approves one).');
    const inputs = e.hourInputs;
    const n = await inputs.count();
    const editable = n ? await inputs.first().isEditable().catch(() => false) : false;
    const submit = await e.buttons(/^(Submit|Save|Resubmit)$/i).count();
    await page.keyboard.press('Escape');
    actual(`Approved week: ${n} hour fields, editable ${editable}; Submit/Save buttons ×${submit}. Nothing changed.`);
    expect(editable, 'approved week locked').toBe(false);
  });

  test('REG-TS-003 In Office hours = attendance hours @regression @timesheets', async ({ page }) => {
    needsYes('REG-TS-003', `moves ${BRANCH || 'the QA branch'} so its midnight is minutes away; ${NAME()} checks in and out (~3 min) on the closing day`);
    expected('After the close, the closing day\'s In Office on the open week equals the Attendance Status hours (REG-TS-12: 00:20 = 00:20).');
    test.setTimeout(60 * 60_000);
    let day; let session = '';
    const { moved, result } = await crossBranchMidnight(page, closeOpts(page, {
      before: async (m) => { day = branchDate(m); session = await workSession(page, 3); },   // a normal worked day
      check: () => closedStatus(page, day),
    }));
    const cell = await weekCell(page, day);
    actual(`${day.toDateString()} (${moved.chosen}) ${session}. Status "${result?.row || 'none'}" hours ${result?.hours}; timesheet In Office "${cell.text}" (${cell.header}).`);
    expect(toMin(result?.hours), 'a worked day has hours').toBeGreaterThan(0);
    expect(toMin(cell.text)).toBe(toMin(result?.hours));
  });

  test('REG-TS-004 Full-day leave day shows 0 with leave styling @regression @timesheets', async ({ page }) => {
    needsYes('REG-TS-004', `moves ${BRANCH || 'the QA branch'} so its midnight is minutes away; ${NAME()} gets an approved Casual Leave on the closing day, cancelled afterwards`);
    expected('The leave day shows 0 with leave styling in the week view; result after cancelling the leave recorded.');
    test.setTimeout(60 * 60_000);
    let day; let applied = ''; let approved = '';
    const { moved, result } = await crossBranchMidnight(page, closeOpts(page, {
      // A full-day leave on the closing day, approved before the close (no punch)
      before: async (m) => {
        day = branchDate(m); applied = await applyLeaveOn(page, day);
        test.skip(!/submitted/i.test(applied), `Test data: could not apply a leave for ${day.toDateString()} ("${applied}").`);
        approved = await reviewLeave(page, day, 'Approve');
      },
      check: () => closedStatus(page, day),
    }));
    const onLeave = await weekCell(page, day);
    // Cancel the leave, then read the day again (recorded only)
    const cancel = await reviewLeave(page, day, 'Cancel').catch((e) => `cancel failed: ${e.message.split('\n')[0]}`);
    const afterCancel = await weekCell(page, day);
    const styled = /leave/i.test(`${onLeave.cls} ${onLeave.title} ${onLeave.text}`) || !/rgba\(0, 0, 0, 0\)|transparent|^$/.test(onLeave.bg);
    actual(`${day.toDateString()} (${moved.chosen}): apply "${applied}", approve "${approved}". Status "${result?.row || 'none'}". In Office "${onLeave.text}" class "${onLeave.cls.trim()}" bg ${onLeave.bg}. After cancel ("${cancel}"): "${afterCancel.text}" class "${afterCancel.cls.trim()}" bg ${afterCancel.bg}.`);
    expect(toMin(onLeave.text), 'leave day shows 0').toBe(0);
    expect(styled, 'leave styling on the day').toBe(true);
  });

  test('REG-TS-005 Unworked weekend/holiday for Fixed staff: no "Off Day" @regression @timesheets', async ({ page }) => {
    needsYes('REG-TS-005', `moves ${BRANCH || 'the QA branch'} so its midnight is minutes away on one of ${NAME()}'s weekend days; no punch`);
    // Holidays cannot be written in your organisation (QA Auto only), so the weekend side is run; days from .env
    const weekend = (process.env.REG_TS_WEEKEND_DAYS || '').split(',').map((x) => x.trim().slice(0, 3)).filter(Boolean);
    test.skip(!weekend.length, `Test data: set REG_TS_WEEKEND_DAYS=<${NAME()}'s weekend days, e.g. Sat,Sun> (the employee needs a weekend policy).`);
    const closing = dayClosingSomewhere(10, 25);
    test.skip(!closing || !weekend.includes(DAY[closing.getDay()]), `Run when it is late evening of ${weekend.join('/')} in some time zone.`);
    expected('Weekend and holiday columns show 0 hours with the weekday header, not "Off Day".');
    test.setTimeout(60 * 60_000);
    let day;
    const { moved, result } = await crossBranchMidnight(page, closeOpts(page, {
      before: async (m) => { day = branchDate(m); },   // nothing: an unworked weekend day
      check: () => closedStatus(page, day),
    }));
    const cell = await weekCell(page, day);
    actual(`${day.toDateString()} (${moved.chosen}): Status "${result?.row || 'none'}"; header "${cell.header}"; In Office "${cell.text}".`);
    expect(toMin(cell.text)).toBe(0);
    expect(cell.header).not.toMatch(/Off Day/i);
    expect(cell.header).toMatch(new RegExp(DAY[day.getDay()], 'i'));
  });

  test('REG-TS-006 Forgotten check-out day @regression @timesheets', async ({ page }) => {
    needsYes('REG-TS-006', `moves ${BRANCH || 'the QA branch'} so its midnight is minutes away; ${NAME()} checks in and leaves the session open over the close (full-day Unapproved expected)`);
    expected('The open-session day after the close: timesheet = API row; hours kept = "Changed by design: confirm".');
    test.setTimeout(60 * 60_000);
    let day; let session = '';
    const { moved, result } = await crossBranchMidnight(page, closeOpts(page, {
      before: async (m) => { day = branchDate(m); session = await workSession(page, 0, { checkOut: false }); },   // forgotten check-out
      check: () => closedStatus(page, day),
    }));
    logCleanup(`${NAME()}: session of ${day.toDateString()} left open over the close (REG-TS-006); check their Check-In page / Unapproved record.`);
    const cell = await weekCell(page, day);
    const apiMin = result?.api == null ? NaN : Math.floor(Number(result.api) / 60);
    actual(`${day.toDateString()} (${moved.chosen}) ${session}. Status "${result?.row || 'none'}" hours ${result?.hours}; API hours ${result?.api} s; timesheet In Office "${cell.text}".`);
    if (toMin(cell.text) > 0) test.info().annotations.push({ type: 'Note', description: 'Hours kept on a forgotten check-out day: Changed by design (3.7.16 checklist 9.4) — confirm for day-based customers.' });
    expect(toMin(cell.text), 'timesheet = API row').toBe(apiMin);
  });

  test('REG-TS-007 Worked weekend and Overtime column @regression @timesheets', async ({ page }) => {
    needsYes('REG-TS-007', `moves ${BRANCH || 'the QA branch'} so its Sunday midnight is minutes away; ${NAME()} checks in and out (~5 min) on that Sunday`);
    const closing = dayClosingSomewhere(12, 25);
    test.skip(!closing || closing.getDay() !== 0, 'Run when it is late Sunday evening in some time zone (about Sun 09:30 UTC – Mon 12:00 UTC).');
    expected('Worked Sunday minutes recorded; Overtime 0 every day.');
    test.setTimeout(60 * 60_000);
    let day; let session = '';
    const { moved, result } = await crossBranchMidnight(page, closeOpts(page, {
      minMinutes: 12,
      before: async (m) => { day = branchDate(m); session = await workSession(page, 5); },   // worked Sunday
      check: () => closedStatus(page, day),
    }));
    const inOffice = await weekCell(page, day);
    const overtime = await weekCell(page, day, /Overtime/i);
    const otDays = overtime.row.slice(1).filter((x) => /\d/.test(x) && toMin(x) !== 0);
    actual(`${day.toDateString()} (${moved.chosen}) ${session}. Status "${result?.row || 'none'}" hours ${result?.hours}. Sunday In Office "${inOffice.text}". Overtime row: ${overtime.row.join(' | ') || 'no Overtime row'}.`);
    expect(toMin(inOffice.text), 'Sunday minutes recorded').toBeGreaterThan(0);
    expect(otDays, 'Overtime 0 every day').toEqual([]);
  });

  test('REG-TS-008 User vs Admin view scope @regression @timesheets @prod-safe', async ({ page }) => {
    expected('The employee list shows only their own timesheets; Admin View lists all submitted ones.');
    await open(page, 'employee', 'Timesheets', TIMESHEETS);
    const list = new TimesheetListPage(page);
    const mine = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    const adminButton = await list.switchToAdminView.count();
    await open(page, 'admin', 'Timesheets', TIMESHEETS);
    await list.switchToAdminView.click().catch(() => {});
    await pause(page, 2500);
    const all = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    const people = [...new Set(all.map((r) => r.split(' ').slice(0, 2).join(' ')))];
    actual(`Employee: ${mine.length} rows, Admin View button ×${adminButton}. Admin View: ${all.length} rows, people: ${people.join(', ')}.`);
    expect(adminButton, 'no Admin View for the employee').toBe(0);
    expect(all.length).toBeGreaterThanOrEqual(mine.length);
  });

  test('REG-TS-009 Recall a submitted timesheet @regression @timesheets', async ({ page }) => {
    expected('Recall returns a submitted week to Draft; it is editable; resubmitted and approved it ends Approved.');
    const project = await qaProject(page);
    const sub = await submitWeek(page, project, '06:00', 2);
    const e = await employeeOpen(page, /Pending/);
    expect(e).not.toBeNull();
    const recall = await clickAndRead(e.root, /^Recall$/i);
    await e.confirmButton(/^(Recall|Yes|Confirm)$/i).click().catch(() => {});
    const d = await employeeOpen(page, /Draft/);
    const editable = d ? await d.hourInputs.first().isEditable().catch(() => false) : false;
    let resub = 'no draft';
    if (d) { await d.hourInputs.nth(1).fill('06:30'); resub = await clickAndRead(d.root, /^Submit$/i); }
    const a = await adminOpen(page);
    const appr = await clickAndRead(a.root, /^Approve$/i);
    actual(`Submit "${sub}". Recall "${recall}". Draft editable ${editable}. Resubmit "${resub}". Approve "${appr}".`);
    expect(d, 'back to Draft after recall').not.toBeNull();
    expect(editable).toBe(true);
    expect(appr).toMatch(/Approved|Success/i);
  });

  test('REG-TS-010 Daily total 24:00 limit across tasks @regression @timesheets @negative', async ({ page }) => {
    expected('Two tasks summing 24:00 on one day are accepted; 24:01 is refused. (Not submitted.)');
    const project = await qaProject(page);
    const form = await newTimesheet(page, 3);
    await choose(form.root, /Project/i, project);
    await form.addTaskButton.click().catch(() => {});
    const rows = form.hourInputs;
    const perRow = Math.max(1, Math.floor((await rows.count()) / 2));
    await rows.nth(1).fill('12:00'); await rows.nth(perRow + 1).fill('12:00');
    const ok = await clickAndRead(form.root, /^Save$/i, 15_000).catch(() => 'no Save');
    await rows.nth(perRow + 1).fill('12:01');
    const over = await clickAndRead(form.root, /^Save$/i, 15_000).catch(() => 'no Save');
    const inline = (await form.root.innerText()).replace(/\s+/g, ' ');
    await page.keyboard.press('Escape');
    actual(`24:00 total: "${ok}". 24:01 total: "${over}"; inline ${(inline.match(/[^.]*(24|exceed|limit)[^.]*/i) || ['none'])[0]}.`);
    if (/Success/i.test(ok)) test.info().annotations.push({ type: 'Created data', description: `Draft timesheet 24:00 on ${project} (3 weeks back)` });
    expect(ok).not.toMatch(/exceed|limit|error/i);
    expect(over).not.toMatch(/Success/i);
  });

  test('REG-TS-011 Project Lead View shows pending of own project only @regression @timesheets', async () => {
    expected('The QA project lead\'s Project Lead View lists pending timesheets of that project only.');
    test.skip(true, `Test data: needs a second employee login in ${orgName()} to act as project lead (members submit, lead reviews).`);
  });

  test('REG-TS-012 Disabled project not offered for new entries @regression @timesheets', async ({ page }) => {
    expected('A disabled QA project is not offered in a new timesheet; older weeks keep it. Re-enabled afterwards.');
    const project = await qaProject(page);
    await setProjectEnabled(page, project, false);
    const offered = await offeredProjects(page);
    await open(page, 'employee', 'Timesheets', TIMESHEETS);
    const older = (await tableRows(page)).length;
    await setProjectEnabled(page, project, true);
    actual(`While disabled, ${project} offered: ${offered.includes(project) ? 'YES' : 'no'} (options: ${offered.join(', ')}). Employee rows still listed: ${older}. Re-enabled.`);
    expect(offered).not.toContain(project);
  });

  test('REG-TS-013 Member removed from project @regression @timesheets', async ({ page }) => {
    expected('After the member is removed from the QA project they cannot log new hours to it; approved weeks are unchanged. Member re-added afterwards.');
    const project = await qaProject(page);
    await open(page, 'employee', 'Timesheets', TIMESHEETS);
    const before = (await tableRows(page)).filter((r) => /Approved/i.test(r));
    await open(page, 'admin', 'Projects', PROJECTS);
    const detail = new ProjectDetailPage(page);
    await new TimesheetProjectsPage(page).row(project).click();
    await detail.membersTabLoose.click().catch(() => {});
    await detail.removeMemberButton(NAME()).click();
    await detail.removeConfirmButton.click().catch(() => {});
    await pause(page, 2000);
    const offered = await offeredProjects(page);
    await open(page, 'employee', 'Timesheets', TIMESHEETS);
    const after = (await tableRows(page)).filter((r) => /Approved/i.test(r));
    await open(page, 'admin', 'Projects', PROJECTS);
    const readd = await addMember(page, project);
    actual(`Removed ${NAME()}; ${project} offered afterwards: ${offered.includes(project) ? 'YES' : 'no'}. Approved rows ${before.length} → ${after.length}. Re-added: "${readd}".`);
    expect(offered).not.toContain(project);
    expect(after).toEqual(before);
  });

  // ======================= B. Defect / finding retests =======================

  test('REG-TS-014 Submitted member timesheet is listed for approval (VX-14) @regression @timesheets', async ({ page }) => {
    expected('A week submitted by the QA member appears in the Admin View for approval (no "submitted but nowhere").');
    const project = await qaProject(page);
    const sub = await submitWeek(page, project, '05:00', 4);
    await open(page, 'admin', 'Timesheets', TIMESHEETS);
    await new TimesheetListPage(page).switchToAdminView.click().catch(() => {});
    await pause(page, 2500);
    const rows = (await tableRows(page)).filter((r) => r.includes(NAME()) && /Pending/i.test(r));
    actual(`Submit "${sub}". Pending rows for ${NAME()} in Admin View: ${rows.join(' || ') || 'none'}.`);
    if (/Success|Submitted/i.test(sub) && !rows.length) failureType('Known defect', 'VX-14 still present (submitted but not listed)');
    expect(sub).toMatch(/Success|Submitted/i);
    expect(rows.length).toBeGreaterThan(0);
  });

  test('REG-TS-015 Project Lead View lists pending approvals (VX-15) @regression @timesheets', async () => {
    expected('After a member submits, the QA lead\'s Project Lead View lists the pending timesheet (N71).');
    test.skip(true, `Test data: needs a second employee login in ${orgName()} to act as project lead.`);
  });

  test('REG-TS-016 Reject comment kept without pressing Save first (VX-16) @regression @timesheets', async ({ page }) => {
    expected('The Admin\'s reject comment (typed, then Reject — no Save first) is saved and visible to the employee (N70).');
    const project = await qaProject(page);
    const sub = await submitWeek(page, project, '04:00', 5);
    expect(sub).toMatch(/Success|Submitted/i);
    const comment = `QA reject nosave ${stamp()}`;
    const d = await adminOpen(page);
    const rej = await rejectWithComment(page, d, comment, { saveFirst: false });
    const e = await employeeOpen(page, /Rejected/);
    const seen = e ? (await e.innerText()).includes(comment) : false;
    actual(`Reject "${rej}" with "${comment}" (no Save first). Visible to employee: ${seen}.`);
    if (!seen) failureType('Known defect', 'VX-16 still present (comment discarded unless Save pressed)');
    expect(seen).toBe(true);
  });

  test('REG-TS-017 Week "‹" chevron shows the previous week (VX-22, ADO 10639) @regression @timesheets @prod-safe', async ({ page }) => {
    expected('Clicking "‹" on the timesheet week shows the previous week. Nothing saved.');
    const form = await newTimesheet(page);
    const range = form.weekRange;
    const before = await range.innerText().catch(() => '');
    await form.previousWeekButton.click().catch(async () => form.previousWeekChevron.click());
    await pause(page, 2000);
    const after = await range.innerText().catch(() => '');
    await page.keyboard.press('Escape');
    actual(`Week before "${before}", after "‹" "${after}". Cancelled.`);
    if (before && before === after) failureType('Known defect', 'VX-22 (ADO 10639) still present');
    expect(before).not.toBe('');
    expect(after).not.toBe(before);
  });

  test('REG-TS-018 Project attachment shows a document hint (OUR-TS-01) @regression @timesheets @prod-safe', async ({ page }) => {
    expected('Add Project › attachment shows a document hint / document types, not the company-logo hint (1200×300, images). Nothing saved.');
    await open(page, 'admin', 'Projects', PROJECTS);
    await new TimesheetProjectsPage(page).addOrProjectButton.click();
    const modal = new ProjectFormModal(page, dialogOrMain(page));
    const text = (await modal.root.innerText()).replace(/\s+/g, ' ');
    const accept = await modal.fileInput.getAttribute('accept').catch(() => '');
    await page.keyboard.press('Escape');
    const hint = (text.match(/[^.]*(1200|300|logo|PNG|JPG|PDF|DOC|attach)[^.]*/i) || ['none'])[0];
    actual(`Attachment hint: ${hint}; accept="${accept || 'not set'}". Cancelled.`);
    if (/1200\s*[x×]\s*300|logo/i.test(text)) failureType('Known defect', 'OUR-TS-01 (D-66 family) still present');
    expect(text).not.toMatch(/1200\s*[x×]\s*300|logo/i);
  });
});
