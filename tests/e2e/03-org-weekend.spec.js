// ------------------------------------------------------------------
// E2E — Organization (part 2) › Weekend Policy (ORG-P-10, -M1 … -M4).
// Cases E2E-ORGP-030 … 046 of E2E_Test_Cases_v0.1.md (approved 29-Nov-2026).
// Reference: UserManual/Manual/B01_Organization_Setup.md (line 1960 onwards). Added, not run.
//
// Weekend policy writes only in the QA Auto organisation ('qaAdmin'), "QA Auto …" names on the
// QA branch (E2E_QA_BRANCH, default your QA branch). Leave / calendar effects in your organisation
// (the Run-as employee, read-only or QA-named leave). Day-close cases (033, 042) use the
// branch time-zone move behind the tester's yes.
// .env keys: E2E_QA_BRANCH, E2E_QA_EMPLOYEE_A / E2E_QA_EMPLOYEE_B (two QA Auto employees on the
// QA branch), E2E_EMPTY_ORG_USER / E2E_EMPTY_ORG_PASSWORD (organisation without weekend policies).
// ------------------------------------------------------------------
const {
  test, expect, expected, actual, failureType, signIn, openMenu, tableHeaders, tableRows,
  needsYes, startToasts, toastTexts, field, fill, choose, clickAndRead, dialog, redFields, stamp,
} = require('../../utils/sanity');
const { ApplyLeavePage, LeaveStatusPage } = require('../../pages/LeavePages');
const { AttendanceStatusPage } = require('../../pages/AttendancePages');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { LoginPage } = require('../../pages/LoginPage');
const { addDays, listFormat } = require('../../utils/datePicker');
const { hasAccount, employeeFact } = require('../../config/environments');
const { crossBranchMidnight, logCleanup } = require('../../utils/timeTravel');
const { WeekendPolicyPage, WeekendHolidaysField } = require('../../pages/OrganizationPolicyPages');
const { qaMaster, ensureQaMasters, ensureQaMastersOn } = require('../../utils/orgOptions');
const { pause, waitOrGiveUp } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)
const TENANT = useTenantLeaveTypes(test);   // TENANT.leaveType: a leave type the Run-as Employee holds a balance in (Test Data "Leave type", else found / created)

const QA_BRANCH = qaMaster('branch', 'E2E_QA_BRANCH');   // the tester's own QA branch (test data "QA branch")
const ROUTE = '/app/organization/weekendpolicy';
const TYPES = ['All', 'First', 'Second', 'Third', 'Fourth', 'Last'];
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// ---------------- helpers (only for this file) ----------------

const readWho = () => (hasAccount('QAADMIN') ? 'qaAdmin' : 'admin');

async function openWeekend(page, who = readWho()) {
  await signIn(page, who);
  const wk = new WeekendPolicyPage(page);
  await wk.open();
  await waitOrGiveUp(wk.addPolicyButton, 120_000);
  await pause(page, 1500);
}

/** Opens the Add form; returns the dialog. */
async function openAdd(page) {
  await new WeekendPolicyPage(page).addPolicyButton.click();
  const d = dialog(page);
  await expect(d).toBeVisible({ timeout: 60_000 });
  return d;
}

/** Options of the dropdown under a label (closes it again). */
async function optionsOf(page, d, label) {
  await field(d, label).click(); await page.waitForTimeout(700);
  const opts = (await new WeekendPolicyPage(page).options.allInnerTexts()).map((t) => t.trim()).filter(Boolean);
  await page.keyboard.press('Escape').catch(() => {});
  return opts;
}

/** Adds a weekend policy on the open page. Returns { name, msg, row }. */
async function addPolicy(page, { name = `QA Auto Weekend ${stamp()}`, type = 'All', day = 'Saturday', branch = QA_BRANCH } = {}) {
  const d = await openAdd(page);
  await fill(d, /Weekend Policy Name|Name/i, name);
  await choose(d, /^Type/i, type);
  await choose(d, /^Day/i, day);
  if (branch) await choose(d, /Branch/i, branch).catch(() => {});
  const msg = await clickAndRead(d, /^(Add|Save)$/i);
  await pause(page, 1500);
  if (await d.isVisible().catch(() => false)) await new WeekendPolicyPage(page).cancelButton(d).click().catch(() => page.keyboard.press('Escape'));
  const row = (await tableRows(page)).find((r) => r.includes(name)) || '';
  if (row) test.info().annotations.push({ type: 'Created data', description: `Weekend policy "${name}" (${type}-${day}, ${branch || 'no branch'}, QA Auto)` });
  return { name, msg, row };
}

const rowLoc = (page, name) => new WeekendPolicyPage(page).row(name);

/** Options offered in the "Weekend Holidays" multi-select of an employee profile (QA Auto). */
async function weekendHolidayOptions(page, employee) {
  const list = new EmployeeListPage(page); await list.open(); await list.searchFor(employee);
  await page.getByText(employee).first().click(); await pause(page, 3000);
  const wh = new WeekendHolidaysField(page);
  const box = wh.box;
  const chosen = (await box.innerText().catch(() => '')).replace(/\s+/g, ' ');
  await box.click(); await page.waitForTimeout(800);
  const options = (await wh.options.allInnerTexts()).map((t) => t.trim());
  await page.keyboard.press('Escape');
  return { chosen, options };
}

/** Attendance Status row of `name` on `date` (Admin signed in). */
async function statusRow(page, date, name) {
  const st = new AttendanceStatusPage(page); await st.open();
  return (await st.filter(date, name))[0] || '';
}
/** Unapproved rows of `name` on `date` (Leave Status › Admin View). */
async function unapprovedOn(page, date, name) {
  const ls = new LeaveStatusPage(page); await ls.open();
  await ls.switchToAdmin.click(); await pause(page, 2000);
  await ls.search.fill(name); await ls.search.press('Enter'); await pause(page, 2500);
  return (await tableRows(page)).filter((r) => /Unapproved/.test(r) && r.includes(listFormat(date)));
}
const branchDate = (m) => { const d = new Date(Date.now() + m.offset * 60_000); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); };

test.describe('E2E › Organization › Weekend Policy', () => {
  // the tester's own QA items for this file — created (QA-named) only when this organisation does not have them
  test.beforeAll(async ({ browser }) => { await ensureQaMasters(browser, { branch: QA_BRANCH }, 'qaAdmin'); });
  test.slow();

  // ======================= ORG-P-10 Weekend Policy =======================

  test('E2E-ORGP-030 Weekend Policy list page @e2e @org-weekend-holiday @prod-safe', async ({ page }) => {
    expected('Route /app/organization/weekendpolicy; help "Define weekend day configurations and assign them to branches"; Add Weekend Policy; columns Weekend Policy Name (sortable), Weekend Policy Type as "Type-Day", Branches with View Branches; pencil and trash per row.');
    await openWeekend(page);
    const wk = new WeekendPolicyPage(page);
    const url = page.url();
    await wk.helpIcon(/^Weekend Policy$/).hover().catch(() => {});
    const help = await wk.helpText('Define weekend day configurations and assign them to branches').isVisible({ timeout: 5000 }).catch(() => false);
    const headers = await tableHeaders(page);
    const names = async () => wk.firstColumnCells.allInnerTexts();
    await wk.header('Weekend Policy Name').click(); await pause(page, 1500);
    const asc = await names();
    await wk.header('Weekend Policy Name').click(); await pause(page, 1500);
    const desc = await names();
    const rows = await tableRows(page);
    const first = wk.rows.first();
    await wk.lastCell(first).scrollIntoViewIfNeeded().catch(() => {});
    const icons = await wk.rowIcons(first).count();
    const view = await wk.viewBranches(first).count();
    actual(`URL ${url}; help ${help}; columns ${headers.join(' | ')}; first rows ${rows.slice(0, 3).join(' || ')}; asc ${asc.slice(0, 3)} desc ${desc.slice(0, 3)}; icons ${icons}; View Branches ${view}.`);
    expect(url).toContain(ROUTE);
    expect(help).toBe(true);
    await expect(wk.addPolicyButton).toBeVisible();
    for (const h of ['Weekend Policy Name', 'Weekend Policy Type', 'Branches']) expect(headers.join('|')).toContain(h);
    expect(rows.join(' ')).toMatch(new RegExp(`(${TYPES.join('|')})-(${WEEKDAYS.join('|')})`));
    if (asc.length > 1) expect(asc).not.toEqual(desc);
    expect(icons).toBeGreaterThanOrEqual(2);
    expect(view).toBeGreaterThan(0);
  });

  test('E2E-ORGP-031 Branch filter @e2e @org-weekend-holiday @prod-safe', async ({ page }) => {
    expected('Filter offers Branch only; only that branch\'s policies are listed; clearing restores all.');
    await openWeekend(page);
    const wk = new WeekendPolicyPage(page);
    const all = await tableRows(page);
    await wk.filterButton.click();
    await page.waitForTimeout(800);
    const panel = wk.filterPanel;
    const labels = (await panel.locator('label').allInnerTexts()).map((t) => t.trim()).filter(Boolean);
    await choose(panel, /Branch/i, QA_BRANCH).catch(() => {});
    await wk.applyFiltersButton(panel).click().catch(() => {});
    await pause(page, 2500);
    const filtered = await tableRows(page);
    // a row matches when its View Branches lists the QA branch — read the first row's window
    let firstBranches = '';
    if (filtered.length && !/No data/i.test(filtered[0])) {
      await wk.viewBranches(wk.rows.first()).click();
      firstBranches = (await dialog(page).innerText().catch(() => '')).replace(/\s+/g, ' ');
      await wk.doneOrCloseButton(dialog(page)).click().catch(() => page.keyboard.press('Escape'));
    }
    await wk.clearButton.click().catch(async () => { await page.reload(); await pause(page, 4000); });
    await pause(page, 2500);
    const cleared = await tableRows(page);
    actual(`Filter labels ${labels.join(', ')}. Rows all ${all.length}, filtered ${filtered.length} (first row branches "${firstBranches}"), cleared ${cleared.length}.`);
    expect(labels.filter((l) => !/Branch/i.test(l))).toEqual([]);
    expect(filtered.length).toBeLessThanOrEqual(all.length);
    if (firstBranches) expect(firstBranches).toContain(QA_BRANCH);
    expect(cleared.length).toBe(all.length);
  });

  test('E2E-ORGP-032 Empty state @e2e @org-weekend-holiday', async ({ page }) => {
    expected('"No data found!" when the organisation has no weekend policies.');
    const user = process.env.E2E_EMPTY_ORG_USER; const pass = process.env.E2E_EMPTY_ORG_PASSWORD;
    const wk = new WeekendPolicyPage(page);
    if (user && pass) { const l = new LoginPage(page); await l.open(); await l.login(user, pass); await pause(page, 6000); await wk.open(); } else await openWeekend(page, 'qaAdmin');
    const rows = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    test.skip(rows.length > 0, 'Test data: the organisation has weekend policies; set E2E_EMPTY_ORG_USER / E2E_EMPTY_ORG_PASSWORD (a QA organisation without them).');
    const shown = await wk.noDataMessage.isVisible({ timeout: 30_000 }).catch(() => false);
    actual(`"No data found!" shown ${shown}.`);
    expect(shown).toBe(true);
  });

  test('E2E-ORGP-033 Weekend day effect per employee (observed) vs per branch (intended) @e2e @org-weekend-holiday', async ({ page }) => {
    needsYes('E2E-ORGP-033', `moves "${QA_BRANCH}" (QA Auto) so its Sunday midnight is minutes away; adds a QA All-Sunday policy ticked for employee A only`);
    const A = process.env.E2E_QA_EMPLOYEE_A; const B = process.env.E2E_QA_EMPLOYEE_B;
    test.skip(!A || !B, 'Test data: E2E_QA_EMPLOYEE_A / E2E_QA_EMPLOYEE_B (two QA Auto employees on the QA branch) not set in .env.');
    expected('Intended: both A and B show "Weekend" on the Sunday, no Unapproved (holidays fixed per branch); currently only A shows "Weekend", B may get Unapproved (OI-150/OI-154). A\'s Sunday punches would be recorded as hours.');
    test.setTimeout(60 * 60_000);
    let day;
    const { moved, result } = await crossBranchMidnight(page, {
      branch: QA_BRANCH, signInAdmin: () => signIn(page, 'qaAdmin'), minMinutes: 10,
      before: async (m) => {
        day = branchDate(m);
        test.skip(day.getDay() !== 0, 'Timing: run when it is late Sunday evening in some time zone.');
        await openWeekend(page, 'qaAdmin');
        const p = await addPolicy(page, { type: 'All', day: 'Sunday' });
        const list = new EmployeeListPage(page); await list.open(); await list.searchFor(A);
        await page.getByText(A).first().click(); await pause(page, 3000);
        await new WeekendHolidaysField(page).tick(p.name);
        await clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Update|Save)$/i);
        logCleanup(`Weekend policy "${p.name}" ticked on ${A} (QA Auto) — remove when done.`);
      },
      check: async () => { await signIn(page, 'qaAdmin'); const r = await statusRow(page, day, A); return r && !/updating|checked.?in/i.test(r) ? r : null; },
    });
    const rowB = await statusRow(page, day, B);
    const unB = await unapprovedOn(page, day, B);
    actual(`${day.toDateString()} closed in ${moved.chosen}. A: "${result || 'none'}". B: "${rowB || 'none'}", Unapproved ${unB.length}.`);
    expect(result || '').toMatch(/Weekend/i);
    if (!/Weekend/i.test(rowB) || unB.length) failureType('Known defect', 'OI-150/OI-154 still present (weekend applied per employee, not per branch)');
    expect(rowB).toMatch(/Weekend/i);
    expect(unB).toEqual([]);
  });

  test('E2E-ORGP-034 New employee Weekend Holidays pre-filled from branch @e2e @org-weekend-holiday', async ({ page }) => {
    needsYes('E2E-ORGP-034', 'opens Add Employee in QA Auto (an employee is only created with a temp-mail inbox; this case reads the form and does not save)');
    expected('Weekend Holidays pre-filled with the branch\'s weekend policies (ORG-P-10-M1 §12 says not pre-filled — record which; C3).');
    await signIn(page, 'qaAdmin');
    const add = new AddEmployeePage(page); await add.open();
    await add.choose('Branch', QA_BRANCH).catch(() => {});
    await pause(page, 2000);
    const box = new WeekendHolidaysField(page).box;
    const prefilled = (await box.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
    actual(`Branch ${QA_BRANCH}: Weekend Holidays shows "${prefilled}". Not saved.`);
    expect(prefilled, 'pre-filled from the branch').not.toMatch(/^(Select.*)?$/i);
  });

  test('E2E-ORGP-035 Leave on a weekend date refused @e2e @org-weekend-holiday @negative', async ({ page }) => {
    const LEAVE = process.env.E2E_LEAVE_TYPE || TENANT.leaveType;
    expected('Leave for a Sunday only is refused "Cannot apply leave on holidays" (3.10.1 wording "Cannot apply on holidays/weekends" — recorded).');
    await signIn(page, 'employee');
    let sunday = addDays(new Date(), 7); while (sunday.getDay() !== 0) sunday = addDays(sunday, 1);
    const apply = new ApplyLeavePage(page); await apply.open();
    await apply.chooseType(LEAVE);
    let picked = true;
    await apply.chooseDates(sunday).catch(() => { picked = false; });
    await page.locator('textarea[name="reason_for_leave"]').fill('QA Auto E2E weekend check').catch(() => {});
    const mark = await startToasts(page);
    if (picked) await apply.submit().catch(() => {});
    const msg = await toastTexts(page, mark, 20_000);
    if (/Success/i.test(msg)) test.info().annotations.push({ type: 'Created data', description: `Unexpected leave on ${sunday.toDateString()} for ${employeeFact('NAME') || 'the Run-as employee'} — cancel it` });
    actual(`${LEAVE} on ${sunday.toDateString()}: date pickable ${picked}; message "${msg}".`);
    expect(msg).not.toMatch(/Success/i);
    if (picked) expect(msg).toMatch(/Cannot apply (leave )?on holidays/i);
  });

  test('E2E-ORGP-036 Leave Calendar marks weekend days @e2e @org-weekend-holiday @prod-safe', async ({ page }) => {
    expected('Intended: weekend days marked on the Leave Calendar; currently not marked (differs from intended).');
    await signIn(page, 'admin');
    await openMenu(page, 'Leave', 'Leave Calendar', '/app/leave/leavecalendar');
    await pause(page, 4000);
    const marks = await page.getByText(/Weekend/i).count();
    actual(`"Weekend" markers on the Leave Calendar: ${marks}.`);
    if (!marks) failureType('Known defect', 'Leave Calendar does not mark weekend days (ORG-BR-076, differs from intended)');
    expect(marks).toBeGreaterThan(0);
  });

  // ======================= ORG-P-10-M1 Add Weekend Policy =======================

  test('E2E-ORGP-037 Add form fields and options; Cancel @e2e @org-weekend-holiday @prod-safe', async ({ page }) => {
    expected('Fields Weekend Policy Name*, Type*, Day*, Branch* (searchable multi-select with chips); Type exactly All · First · Second · Third · Fourth · Last; Day Sunday … Saturday (Sunday first), one only; Branch "All" + each branch; Cancel closes, nothing saved.');
    await openWeekend(page);
    const before = (await tableRows(page)).length;
    const d = await openAdd(page);
    const text = (await d.innerText()).replace(/\s+/g, ' ');
    const types = await optionsOf(page, d, /^Type/i);
    const days = await optionsOf(page, d, /^Day/i);
    const wk = new WeekendPolicyPage(page);
    await field(d, /Branch/i).click(); await page.waitForTimeout(600);
    const branches = (await wk.options.allInnerTexts()).map((t) => t.trim());
    await page.keyboard.type(QA_BRANCH.slice(0, 4)); await page.waitForTimeout(600);
    const searched = (await wk.options.allInnerTexts()).map((t) => t.trim());
    await page.keyboard.press('Escape');
    if (!(await d.isVisible().catch(() => false))) await openAdd(page);
    await wk.cancelButton(dialog(page)).click();
    await pause(page, 1000);
    const closed = !(await dialog(page).isVisible().catch(() => false));
    const after = (await tableRows(page)).length;
    actual(`Form: ${text.slice(0, 250)}. Type ${types.join(', ')}; Day ${days.join(', ')}; Branch ${branches.join(', ')}; search "${QA_BRANCH.slice(0, 4)}" → ${searched.join(', ')}. Cancel closed ${closed}; rows ${before} → ${after}.`);
    for (const t of ['Weekend Policy Name', 'Type', 'Day', 'Branch']) expect(text).toContain(t);
    expect(types).toEqual(TYPES);
    expect(days).toEqual(WEEKDAYS);
    expect(branches[0]).toBe('All');
    expect(searched.every((s) => s.toLowerCase().includes(QA_BRANCH.slice(0, 4).toLowerCase()))).toBe(true);
    expect(closed).toBe(true);
    expect(after).toBe(before);
  });

  test('E2E-ORGP-038 Add with empty fields @e2e @org-weekend-holiday @negative @prod-safe', async ({ page }) => {
    expected('Weekend Policy Name, Type, Day and Branch outlined red with "This field is required"; nothing sent.');
    await openWeekend(page);
    const sent = [];
    page.on('request', (r) => { if (['POST', 'PUT'].includes(r.method()) && /weekend/i.test(r.url())) sent.push(r.url()); });
    const wk = new WeekendPolicyPage(page);
    const d = await openAdd(page);
    await wk.saveButton(d).click();
    await pause(page, 2000);
    const red = await redFields(d);
    const required = await wk.requiredMessages(d).count();
    await wk.cancelButton(d).click().catch(() => page.keyboard.press('Escape'));
    actual(`Red fields ${red}; "This field is required" ×${required}; write requests ${sent.length}.`);
    expect(required).toBe(4);
    expect(red).toBeGreaterThanOrEqual(4);
    expect(sent).toEqual([]);
  });

  test('E2E-ORGP-039 Create All-Saturday policy @e2e @org-weekend-holiday', async ({ page }) => {
    expected('Toast "Success" / "Weekend Policy Added Successfully"; row Type "All-Saturday"; not ticked for any existing employee, only offered as an option in Weekend Holidays.');
    await openWeekend(page, 'qaAdmin');
    const p = await addPolicy(page, { name: `QA Auto Sat ${stamp()}`, type: 'All', day: 'Saturday' });
    const emp = process.env.E2E_QA_EMPLOYEE_A;
    let wh = null;
    if (emp) wh = await weekendHolidayOptions(page, emp);
    actual(`Message "${p.msg}"; row "${p.row}". ${emp ? `${emp}: chosen "${wh.chosen}", offered ${wh.options.includes(p.name)}` : 'Employee check skipped (E2E_QA_EMPLOYEE_A not set).'}`);
    expect(p.msg).toMatch(/Success/);
    expect(p.msg).toMatch(/Weekend Policy Added Successfully/);
    expect(p.row).toContain('All-Saturday');
    if (wh) { expect(wh.chosen).not.toContain(p.name); expect(wh.options.some((o) => o.includes(p.name))).toBe(true); }
  });

  test('E2E-ORGP-040 "All" selects every listed branch @e2e @org-weekend-holiday', async ({ page }) => {
    expected('Branch = All selects every listed branch as chips; View Branches lists every branch.');
    await openWeekend(page, 'qaAdmin');
    const wk = new WeekendPolicyPage(page);
    const d = await openAdd(page);
    await field(d, /Branch/i).click(); await page.waitForTimeout(600);
    const branches = (await wk.options.allInnerTexts()).map((t) => t.trim()).filter((t) => t && t !== 'All');
    await page.keyboard.press('Escape');
    await wk.cancelButton(d).click().catch(() => page.keyboard.press('Escape'));
    test.skip(branches.length < 2, 'Test data: QA Auto needs at least 2 branches.');
    const name = `QA Auto AllBr ${stamp()}`;
    const d2 = await openAdd(page);
    await fill(d2, /Weekend Policy Name|Name/i, name);
    await choose(d2, /^Type/i, 'Fourth'); await choose(d2, /^Day/i, 'Friday');
    await choose(d2, /Branch/i, 'All');
    const chips = (await field(d2, /Branch/i).locator('xpath=ancestor::div[1]').innerText().catch(() => '')).replace(/\s+/g, ' ');
    const msg = await clickAndRead(d2, /^(Add|Save)$/i);
    if (/Success/i.test(msg)) test.info().annotations.push({ type: 'Created data', description: `Weekend policy "${name}" (Fourth-Friday, All branches, QA Auto)` });
    await pause(page, 1500);
    await wk.viewBranches(rowLoc(page, name)).click();
    const listed = (await dialog(page).innerText().catch(() => '')).replace(/\s+/g, ' ');
    await wk.doneOrCloseButton(dialog(page)).click().catch(() => page.keyboard.press('Escape'));
    actual(`Branches ${branches.join(', ')}; chips "${chips}"; message "${msg}"; View Branches "${listed}".`);
    expect(msg).toMatch(/Success/i);
    for (const b of branches) { expect(chips).toContain(b); expect(listed).toContain(b); }
  });

  test('E2E-ORGP-041 One day per policy: Sat+Sun and 2nd+4th Saturday @e2e @org-weekend-holiday', async ({ page }) => {
    expected('Day allows one value; two policies are needed for Sat+Sun and for 2nd+4th Saturday; list shows All-Sunday, Second-Saturday, Fourth-Saturday.');
    await openWeekend(page, 'qaAdmin');
    const d = await openAdd(page);
    await choose(d, /^Day/i, 'Saturday'); await choose(d, /^Day/i, 'Sunday');
    const dayShown = (await field(d, /^Day/i).innerText().catch(() => '')).trim();
    await new WeekendPolicyPage(page).cancelButton(d).click().catch(() => page.keyboard.press('Escape'));
    const s = stamp();
    const made = [];
    for (const [type, day] of [['All', 'Sunday'], ['Second', 'Saturday'], ['Fourth', 'Saturday']]) made.push(await addPolicy(page, { name: `QA Auto ${type}${day.slice(0, 3)} ${s}`, type, day }));
    actual(`Day after picking Saturday then Sunday: "${dayShown}". Created: ${made.map((m) => `"${m.row || m.msg}"`).join(' · ')}.`);
    expect(dayShown).toMatch(/^(Sunday)$/);
    expect(made[0].row).toContain('All-Sunday');
    expect(made[1].row).toContain('Second-Saturday');
    expect(made[2].row).toContain('Fourth-Saturday');
  });

  test('E2E-ORGP-042 "Second" + "Saturday" = 2nd Saturday of each month @e2e @org-weekend-holiday', async ({ page }) => {
    needsYes('E2E-ORGP-042', `moves "${QA_BRANCH}" (QA Auto) so its Saturday midnight is minutes away; adds a QA Second-Saturday policy ticked on a QA Auto employee`);
    const emp = process.env.E2E_SECOND_SAT_EMPLOYEE;
    test.skip(!emp, 'Test data: E2E_SECOND_SAT_EMPLOYEE (QA Auto employee on the QA branch with no other Saturday policy) not set in .env.');
    expected('2nd Saturday shows "Weekend"; the 1st Saturday is a working day (effect not yet observed — OI-152).');
    test.setTimeout(60 * 60_000);
    let day;
    const { moved, result } = await crossBranchMidnight(page, {
      branch: QA_BRANCH, signInAdmin: () => signIn(page, 'qaAdmin'), minMinutes: 10,
      before: async (m) => {
        day = branchDate(m);
        test.skip(day.getDay() !== 6 || ![1, 2].includes(Math.ceil(day.getDate() / 7)), 'Timing: run late on the 1st or 2nd Saturday of a month in some time zone.');
        await openWeekend(page, 'qaAdmin');
        const p = await addPolicy(page, { type: 'Second', day: 'Saturday' });
        const list = new EmployeeListPage(page); await list.open(); await list.searchFor(emp);
        await page.getByText(emp).first().click(); await pause(page, 3000);
        await new WeekendHolidaysField(page).tick(p.name);
        await clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Update|Save)$/i);
        logCleanup(`Weekend policy "${p.name}" ticked on ${emp} (QA Auto) — remove when done.`);
      },
      check: async () => { await signIn(page, 'qaAdmin'); const r = await statusRow(page, day, emp); return r && !/updating|checked.?in/i.test(r) ? r : null; },
    });
    const nth = Math.ceil(day.getDate() / 7);
    actual(`${emp}: ${day.toDateString()} is Saturday #${nth} (${moved.chosen}); status "${result || 'none'}".`);
    if (nth === 2) expect(result || '').toMatch(/Weekend/i);
    else expect(result || '').not.toMatch(/Weekend/i);
  });

  test('E2E-ORGP-043 Duplicate / overlapping weekend policy @e2e @org-weekend-holiday @negative', async ({ page }) => {
    expected('A second All-Saturday for the same branch (same and different name): behaviour recorded (refused or accepted; OI-153); no double "Weekend" effect.');
    await openWeekend(page, 'qaAdmin');
    const first = await addPolicy(page, { name: `QA Auto Sat ${stamp()}`, type: 'All', day: 'Saturday' });
    expect(first.msg).toMatch(/Success/i);
    const same = await addPolicy(page, { name: first.name, type: 'All', day: 'Saturday' });
    const other = await addPolicy(page, { name: `QA Auto Sat2 ${stamp()}`, type: 'All', day: 'Saturday' });
    const sameRows = (await tableRows(page)).filter((r) => r.includes(first.name)).length;
    actual(`Same name: "${same.msg}" (rows with the name ${sameRows}). Different name: "${other.msg}". (Double-effect check needs a day close — see E2E-ORGP-033/042.)`);
    expect(sameRows, 'the same name is not listed twice').toBeLessThanOrEqual(1);
  });

  // ======================= ORG-P-10-M2 Edit Weekend Policy =======================

  test('E2E-ORGP-044 Edit all fields; Cancel; Update @e2e @org-weekend-holiday', async ({ page }) => {
    expected('Fields prefilled and editable; Cancel saves nothing; Update saves, row Type "Last-Friday" (message recorded — OI-153); empty Name refused "This field is required" (unverified on Edit).');
    await openWeekend(page, 'qaAdmin');
    const p = await addPolicy(page, { name: `QA Auto Sat ${stamp()}`, type: 'All', day: 'Saturday' });
    expect(p.row, 'QA policy created').not.toBe('');
    const wk = new WeekendPolicyPage(page);
    const openEditOf = async () => { const r = rowLoc(page, p.name); await wk.lastCell(r).scrollIntoViewIfNeeded().catch(() => {}); await wk.rowIcons(r).first().click(); const d = dialog(page); await expect(d).toBeVisible({ timeout: 60_000 }); await pause(page, 1000); return d; };
    let d = await openEditOf();
    const pre = { name: await field(d, /Weekend Policy Name|Name/i).inputValue().catch(() => ''), type: (await field(d, /^Type/i).innerText().catch(() => '')).trim(), day: (await field(d, /^Day/i).innerText().catch(() => '')).trim() };
    await fill(d, /Weekend Policy Name|Name/i, `${p.name} X`);
    await wk.cancelButton(d).click(); await pause(page, 1000);
    const afterCancel = (await tableRows(page)).some((r) => r.includes(`${p.name} X`));
    d = await openEditOf();
    await choose(d, /^Type/i, 'Last'); await choose(d, /^Day/i, 'Friday');
    const upd = await clickAndRead(d, /^(Update|Save)$/i);
    await pause(page, 1500);
    const row = (await tableRows(page)).find((r) => r.includes(p.name)) || '';
    d = await openEditOf();
    await fill(d, /Weekend Policy Name|Name/i, '');
    await wk.updateButton(d).click(); await pause(page, 1500);
    const req = await wk.requiredMessages(d).count();
    await wk.cancelButton(d).click().catch(() => page.keyboard.press('Escape'));
    actual(`Prefilled ${JSON.stringify(pre)}. Name changed + Cancel saved: ${afterCancel}. Update "${upd}"; row "${row}". Empty Name: "This field is required" ×${req}.`);
    expect(pre.name).toBe(p.name); expect(pre.type).toMatch(/All/); expect(pre.day).toMatch(/Saturday/);
    expect(afterCancel).toBe(false);
    expect(row).toContain('Last-Friday');
    expect(req).toBeGreaterThan(0);
  });

  // ======================= ORG-P-10-M3 View Branches =======================

  test('E2E-ORGP-045 View Branches window @e2e @org-weekend-holiday @prod-safe', async ({ page }) => {
    expected('Window titled Branches lists the policy\'s branch names (e.g. "Branches: Goa Test"); same-name branches indistinguishable (note); Done closes.');
    await openWeekend(page);
    const wk = new WeekendPolicyPage(page);
    const rows = wk.rows.filter({ hasNotText: /No data/i });
    test.skip(!(await rows.count()), 'Test data: no weekend policy in this organisation.');
    await wk.viewBranches(rows.first()).click();
    const d = dialog(page);
    await expect(d).toBeVisible({ timeout: 30_000 });
    const text = (await d.innerText()).replace(/\s+/g, ' ');
    await d.getByRole('button', { name: /^Done$/i }).click();
    await page.waitForTimeout(800);
    const closed = !(await d.isVisible().catch(() => false));
    actual(`Window "${text}"; Done closed ${closed}.`);
    expect(text).toMatch(/Branches/);
    expect(text.replace(/Branches:?|Done/g, '').trim().length).toBeGreaterThan(0);
    expect(closed).toBe(true);
  });

  // ======================= ORG-P-10-M4 Delete Weekend Policy =======================

  test('E2E-ORGP-046 Delete a QA weekend policy @e2e @org-weekend-holiday', async ({ page }) => {
    needsYes('E2E-ORGP-046', 'deletes a QA Auto weekend policy created by this test (ticked on a QA Auto employee)');
    expected('Confirmation and message recorded (OI-153); row removed; policy no longer offered / ticked on the employee (or refused with a message while in use — recorded).');
    await openWeekend(page, 'qaAdmin');
    const p = await addPolicy(page, { name: `QA Auto Del ${stamp()}`, type: 'Third', day: 'Thursday' });
    expect(p.row, 'QA policy created').not.toBe('');
    const emp = process.env.E2E_QA_EMPLOYEE_A;
    const wk = new WeekendPolicyPage(page);
    if (emp) {
      const list = new EmployeeListPage(page); await list.open(); await list.searchFor(emp);
      await page.getByText(emp).first().click(); await pause(page, 3000);
      await new WeekendHolidaysField(page).tick(p.name);
      await clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Update|Save)$/i);
      await wk.open();
    }
    const r = rowLoc(page, p.name);
    await wk.lastCell(r).scrollIntoViewIfNeeded().catch(() => {});
    await wk.rowIcons(r).last().click();
    await pause(page, 1000);
    const confirm = (await dialog(page).innerText().catch(() => '')).replace(/\s+/g, ' ');
    const mark = await startToasts(page);
    await wk.confirmButton(/^(Yes|Delete|Confirm|Remove)$/i).click().catch(() => {});
    const msg = await toastTexts(page, mark, 20_000);
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const still = (await tableRows(page)).some((x) => x.includes(p.name));
    const wh = emp ? await weekendHolidayOptions(page, emp) : null;
    actual(`Confirmation "${confirm}". Message "${msg}". Still listed ${still}. ${wh ? `${emp}: chosen "${wh.chosen}", offered ${wh.options.some((o) => o.includes(p.name))}` : 'Employee check skipped (E2E_QA_EMPLOYEE_A not set).'}`);
    if (still) expect(msg, 'refused with a message').not.toBe('');
    else if (wh) { expect(wh.chosen).not.toContain(p.name); expect(wh.options.some((o) => o.includes(p.name))).toBe(false); }
  });
});
