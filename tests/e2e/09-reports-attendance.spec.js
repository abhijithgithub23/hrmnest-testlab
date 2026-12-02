// ------------------------------------------------------------------
// E2E — 09. Reports › Attendance Report: layout, Daily Attendance, Monthly Attendance, Attendance
// Summary, expanded cards (E2E-RPT-019…037), approved 29-Nov-2026.
// Source: E2E_Test_Cases_v0.1.md "# Part: Asset Management and Reports" (Reports section);
// manual C10_Reports (RPT-P-03, -T1, -T2, -T3, -M1). Added, not yet run.
// Your organisation: Admin = 'admin', QA employee = the Run-as employee ('employee'). QA writes here are
// the Run-as employee's own check-in / check-out and QA-reason leaves (approved by Admin). The report period is the
// current month to date (RPT-BR-011). The month-rollover case uses the branch-midnight method (yes).
// .env: E2E_PERSONAL_WEEKEND_EMPLOYEE (QA employee with a personal weekend day, same branch as
// the Run-as employee — E2E-RPT-034); E2E_EMPTY_ATTENDANCE_ORG_USER / _PASSWORD (org with no attendance, RPT-021).
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, tableHeaders, tableRows, needsYes, dialog, startToasts, toastTexts } = require('../../utils/sanity');
const { employeeFact, needEmployee, orgName, envKey } = require('../../config/environments');
const { TodaysAttendancePage, CheckInPage } = require('../../pages/AttendancePages');
const { LeaveStatusPage, ApplyLeavePage } = require('../../pages/LeavePages');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { AttendanceReportPage, LeaveReportPage } = require('../../pages/ReportPages');
const { pickDate, addDays, listFormat } = require('../../utils/datePicker');
const { crossBranchMidnight } = require('../../utils/timeTravel');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)
const TENANT = useTenantLeaveTypes(test);   // TENANT.leaveType: a leave type the Run-as Employee holds a balance in (Test Data "Leave type", else found / created)

const NAME = () => needEmployee('NAME', 'report rows are read for the Run-as employee');
const BRANCH = employeeFact('BRANCH');
const STATUS = '/app/attendance/status';
const CARDS = ['Daily Attendance', 'Monthly Attendance', 'Attendance Summary'];

// ---------------- helpers for this file ----------------

const mainText = async (page) => (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).replace(/\s+/g, ' ');
async function rowsAsObjects(scope) {
  const headers = await scope.locator('thead th, [role=columnheader]').evaluateAll((h) => h.map((x) => x.innerText.trim()).filter(Boolean));
  const cells = await scope.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())));
  return cells.filter((c) => c.length > 1).map((c) => Object.fromEntries(headers.map((h, i) => [h, c[i] ?? ''])));
}
const col = (row, re) => { const k = Object.keys(row || {}).find((h) => re.test(h)); return k ? row[k] : undefined; };
const num = (v) => Number(String(v ?? '').replace(/[^\d.-]/g, ''));
const toMin = (t) => { const m = String(t || '').match(/(\d{1,4}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : NaN; };
function numberAfter(text, label) { const m = text.match(new RegExp(`${label}\\D{0,20}?(\\d+(?:\\.\\d+)?)`, 'i')); return m ? Number(m[1]) : NaN; }

async function open(page, who = 'admin') {
  if (who) await signIn(page, who);
  await new AttendanceReportPage(page).open();
}
/** Opens a card's expanded view and returns its rows (closes it again). */
async function expanded(page, title) {
  const rep = new AttendanceReportPage(page);
  await rep.expand(title, 3000);
  const d = dialog(page);
  const scope = (await d.isVisible().catch(() => false)) ? d : rep.card(title);
  const headers = (await scope.locator('thead th').allInnerTexts()).map((h) => h.trim()).filter(Boolean);
  const rows = await rowsAsObjects(scope);
  const text = (await scope.innerText().catch(() => '')).replace(/\s+/g, ' ');
  await page.keyboard.press('Escape'); await page.waitForTimeout(800);
  return { headers, rows, text };
}
const rowOf = (rows, name = NAME()) => rows.find((r) => Object.values(r).join(' ').includes(name));
/** Attendance Status rows of an employee between two dates (as text). */
async function statusRows(page, from, to, name = NAME()) {
  await page.goto(STATUS, { waitUntil: 'domcontentloaded' }); await pause(page, 4000);
  const pickers = page.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ });
  await pickDate(page, pickers.nth(0), from); await pickDate(page, pickers.nth(1), to);
  await page.getByRole('combobox').first().click(); await page.locator('[cmdk-item]').filter({ hasText: name }).first().click();
  await page.getByRole('button', { name: 'Filter', exact: true }).click(); await pause(page, 4000);
  const all = [];
  for (let guard = 0; guard < 10; guard++) {
    all.push(...await rowsAsObjects(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))')));
    const next = page.getByRole('button', { name: /next/i }).last();
    if (!(await next.isEnabled().catch(() => false))) break;
    await next.click(); await page.waitForTimeout(1500);
  }
  return all;
}
const monthStart = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); };
/** Approved leave days of an employee from the first of the month to today (Leave Status, Admin view). */
async function approvedLeaveDaysThisMonth(page, name = NAME()) {
  const ls = new LeaveStatusPage(page); await ls.open();
  await ls.switchToAdmin.click().catch(() => {}); await pause(page, 2500);
  await ls.search.fill(name).catch(() => {}); await ls.search.press('Enter').catch(() => {}); await pause(page, 3000);
  const rows = (await tableRows(page)).filter((r) => r.includes(name) && /Approved/.test(r));
  const days = new Set();
  for (const r of rows) {
    const ds = (r.match(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \w{3} \d{2} \d{4}\b/g) || []).map((x) => new Date(x));
    if (!ds.length) continue;
    for (let d = new Date(ds[0]); d <= (ds[1] || ds[0]); d = addDays(d, 1)) if (d >= monthStart() && d <= new Date()) days.add(d.toDateString());
  }
  return days.size;
}
/** The Run-as employee applies a full-day QA leave on `date`; Admin approves it. Returns the toasts. */
async function approvedQaLeave(page, date) {
  await signIn(page, 'employee');
  const apply = new ApplyLeavePage(page); await apply.open();
  await apply.chooseType(TENANT.leaveType); await apply.chooseDates(date); await apply.reason.fill('QA Auto E2E report leave');
  const t = await startToasts(page); await apply.submit();
  const applied = await toastTexts(page, t, 30_000, /submitted|error|already|balance|cannot/i);
  test.skip(!/submitted/i.test(applied), `Test data: could not apply a QA leave for ${date.toDateString()} ("${applied}").`);
  test.info().annotations.push({ type: 'Created data', description: `Casual Leave ${listFormat(date)} for ${NAME()} (QA Auto E2E report leave), approved` });
  await signIn(page, 'admin');
  const ls = new LeaveStatusPage(page); await ls.open(); await ls.switchToAdmin.click(); await pause(page, 2000);
  await ls.search.fill(NAME()); await ls.search.press('Enter'); await pause(page, 2500);
  await ls.row(listFormat(date)).click();
  const m = await startToasts(page);
  await dialog(page).getByRole('button', { name: /^\s*Approve\s*$/i }).first().click();
  await page.locator('[role=dialog], [role=alertdialog]').last().getByRole('button', { name: /^\s*(Approve|Yes|Confirm)\s*$/i }).last().click().catch(() => {});
  return `${applied} / ${await toastTexts(page, m, 30_000, /Success|Approved|error|fail/i)}`;
}
/** The Run-as employee: check in (if not active), wait `minutes`, check out. */
async function punchPair(page, minutes) {
  await signIn(page, 'employee');
  const ci = new CheckInPage(page); await ci.open();
  if (await ci.state() !== 'active') await ci.press(ci.checkInButton);
  await page.waitForTimeout(minutes * 60_000);
  return ci.press(ci.checkOutButton);
}
/** The day that would close now if a branch were moved so its midnight is 10–25 min away (null if none). */
function dayClosingSomewhere(minMin = 10, maxMin = 25) {
  for (let off = -720; off <= 840; off += 15) {
    const local = new Date(Date.now() + off * 60_000);
    const toMidnight = 1440 - (local.getUTCHours() * 60 + local.getUTCMinutes());
    if (toMidnight >= minMin && toMidnight <= maxMin) return new Date(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  }
  return null;
}

test.describe('E2E › Reports › Attendance Report', () => {
  test.slow();

  test('E2E-RPT-019 Attendance Report layout and help @e2e @reports @prod-safe', async ({ page }) => {
    expected('ⓘ "View comprehensive attendance reports including daily, monthly, and summary charts"; Daily Attendance (donut, left), Monthly Attendance (table, right), Attendance Summary (below — record if absent, OI-748); ↗ on each card; no period / branch / employee picker on US3 (US13 3.7.9 had Date and month filters — OI-730).');
    // 1. Reports › Attendance Report; route; 2. ⓘ; 3. cards
    await open(page);
    await expect(page).toHaveURL(/\/app\/reports\/attendancereport/);
    const rep = new AttendanceReportPage(page);
    const help = await rep.helpText();
    const text = await mainText(page);
    const present = CARDS.filter((c) => text.includes(c));
    const pickers = await rep.datePickers.count() + await rep.comboboxes.count();
    const pos = async (t) => rep.card(t).boundingBox().catch(() => null);
    const [daily, monthly] = [await pos('Daily Attendance'), await pos('Monthly Attendance')];
    actual(`Help "${help}"; cards ${present.join(', ')}; pickers / filters ${pickers} (${envKey}); Daily x ${daily?.x}, Monthly x ${monthly?.x}.`);
    if (!present.includes('Attendance Summary')) test.info().annotations.push({ type: 'Record', description: 'Attendance Summary card absent (OI-748)' });
    expect(help).toMatch(/View comprehensive attendance reports including daily, monthly, and summary charts/i);
    expect(present).toEqual(expect.arrayContaining(['Daily Attendance', 'Monthly Attendance']));
    if (daily && monthly) expect(daily.x).toBeLessThan(monthly.x);
    if (envKey === 'us3') expect(pickers).toBe(0);
  });

  test('E2E-RPT-020 5 rows, no pager; ↗ lists all @e2e @reports @prod-safe', async ({ page }) => {
    expected('Monthly Attendance and Attendance Summary show 5 employees each, no pager; the expanded view lists every active employee.');
    await open(page);
    const rep = new AttendanceReportPage(page);
    const results = [];
    for (const title of ['Monthly Attendance', 'Attendance Summary']) {
      const c = rep.card(title);
      if (!(await c.count())) continue;
      const rows = (await rowsAsObjects(c)).length;
      const pager = await rep.cardPager(title).count();
      const big = await expanded(page, title);
      results.push({ title, rows, pager, all: big.rows.length });
    }
    const today = new TodaysAttendancePage(page); await today.open();
    const staff = numberAfter(await mainText(page), '(Total Staff|Total Employees|Staff)');
    actual(`${results.map((r) => `${r.title}: ${r.rows} rows, pager ${r.pager}, expanded ${r.all}`).join('; ')}; active staff (Today's Attendance) ${staff}.`);
    test.skip(results.every((r) => r.all <= 5), `Test data: ${orgName()} has 5 or fewer employees.`);
    for (const r of results) { expect(r.rows).toBe(5); expect(r.pager).toBe(0); if (!Number.isNaN(staff)) expect(r.all).toBe(staff); }
  });

  test('E2E-RPT-021 Empty state @e2e @reports @negative @prod-safe', async ({ page }) => {
    expected('"No data found!" in the tables for an organisation / period without attendance data.');
    const user = process.env.E2E_EMPTY_ATTENDANCE_ORG_USER; const password = process.env.E2E_EMPTY_ATTENDANCE_ORG_PASSWORD;
    test.skip(!user || !password, 'Test data: E2E_EMPTY_ATTENDANCE_ORG_USER / _PASSWORD (org with no attendance, e.g. a new QA Auto org) not set in .env.');
    const login = new LoginPage(page); await login.open(); await login.login(user, password);
    await new DashboardPage(page).waitUntilLoaded();
    await open(page, null);
    const text = await mainText(page);
    actual(`"No data found!" shown ${(text.match(/No data found!/g) || []).length} time(s).`);
    expect(text).toContain('No data found!');
  });

  test('E2E-RPT-022 Period is current month to date @e2e @reports @prod-safe', async ({ page }) => {
    expected(`${NAME()}'s Total Working Days / Hours cover 01-${new Date().toLocaleString('en', { month: 'short' })} to today only; previous-month punches not included.`);
    await open(page);
    const m = rowOf((await expanded(page, 'Monthly Attendance')).rows);
    test.skip(!m, `Test data: ${NAME()} not in Monthly Attendance.`);
    // 2. Attendance records 01 – today only
    const recs = await statusRows(page, monthStart(), new Date());
    const worked = recs.filter((r) => toMin(col(r, /Hours/i)) > 0);
    const sum = worked.reduce((s, r) => s + toMin(col(r, /Hours/i)), 0);
    actual(`Monthly: ${Object.values(m).join(' · ')}; Attendance Status this month: ${recs.length} record(s), ${worked.length} with hours, ${Math.floor(sum / 60)}:${String(sum % 60).padStart(2, '0')}.`);
    expect(num(col(m, /Total Working Days/i))).toBeLessThanOrEqual(new Date().getDate());
    expect(toMin(col(m, /Hours Worked/i))).toBe(sum);
  });

  test('E2E-RPT-023 Month rollover: previous month not reachable @e2e @reports', async ({ page }) => {
    needsYes('E2E-RPT-023', `branch time-zone move of ${BRANCH || 'the Run-as employee\'s branch'} past month end (midnight) — or run on the 1st without a move`);
    expected('After the month changes the report shows only the new month; the previous month\'s figures are no longer reachable (current behaviour, OI-733 — record).');
    test.setTimeout(60 * 60_000);
    const firstOfMonth = new Date().getDate() === 1;
    const closing = dayClosingSomewhere();
    test.skip(!firstOfMonth && (!closing || addDays(closing, 1).getDate() !== 1), 'Run on the 1st of a month, or late on the last day of a month in some time zone.');
    await open(page);
    // 1. Figures before the rollover
    const before = rowOf((await expanded(page, 'Monthly Attendance')).rows);
    let moved = { chosen: 'none (run on the 1st)' };
    if (!firstOfMonth) {
      ({ moved } = await crossBranchMidnight(page, { branch: BRANCH, signInAdmin: () => signIn(page, 'admin'), minMinutes: 10, check: async () => true }));
    }
    // 2. After the rollover: any way to see the previous month?
    await open(page);
    const after = rowOf((await expanded(page, 'Monthly Attendance')).rows);
    const rep = new AttendanceReportPage(page);
    const monthControls = await rep.comboboxes.count() + await rep.monthControls.count();
    actual(`Move ${moved.chosen}; before ${before ? Object.values(before).join(' · ') : 'no row'}; after ${after ? Object.values(after).join(' · ') : 'no row'}; month controls ${monthControls} (OI-733: record).`);
    expect(num(col(after, /Total Working Days/i)) || 0).toBeLessThanOrEqual(1);
    expect(monthControls).toBe(0);
  });

  test('E2E-RPT-024 Report never changes data @e2e @reports @prod-safe', async ({ page }) => {
    expected('Nothing changes anywhere after opening every report card and ↗ view; no editable control on any report.');
    await signIn(page, 'admin');
    // 1. Attendance Status of the Run-as employee (this month)
    const before = JSON.stringify(await statusRows(page, monthStart(), new Date()));
    // 2. All cards and ↗ views
    await open(page, null);
    const rep = new AttendanceReportPage(page);
    let editable = await rep.editableInputs.count();
    for (const c of CARDS) { await rep.expand(c, 2000); editable += await rep.dialogEditableInputs.count().catch(() => 0); await page.keyboard.press('Escape'); }
    // 3. Recheck
    const after = JSON.stringify(await statusRows(page, monthStart(), new Date()));
    actual(`Attendance Status unchanged ${before === after}; editable controls on the report ${editable}.`);
    expect(after).toBe(before);
    expect(editable).toBe(0);
  });

  test('E2E-RPT-025 Daily donut and legend reconcile with Today\'s Attendance and Leave @e2e @reports', async ({ page }) => {
    expected('Legend Unavailable / On Leave / Logged in (3.10.1+: also Off / Holiday); Logged in = check-ins today; On Leave = approved leave today (= Daily Leave Status); Unavailable = the rest; total = active employees (currently can be empty — OI-731).');
    // The Run-as employee checked in today (QA write)
    await signIn(page, 'employee');
    const ci = new CheckInPage(page); await ci.open();
    if (await ci.state() === 'not-checked-in') await ci.press(ci.checkInButton);
    // 1. Daily Attendance donut and legend
    await open(page);
    const legend = (await new AttendanceReportPage(page).card('Daily Attendance').innerText().catch(() => '')).replace(/\s+/g, ' ');
    const big = await expanded(page, 'Daily Attendance');
    const t = `${legend} ${big.text}`;
    const [logged, onLeave, unavailable] = [numberAfter(t, 'Logged in'), numberAfter(t, 'On Leave'), numberAfter(t, 'Unavailable')];
    // 2. Today's Attendance and Leave Report Daily Leave Status
    const today = new TodaysAttendancePage(page); await today.open();
    const checkedIn = await today.totalCheckedIn();
    const staff = numberAfter(await mainText(page), '(Total Staff|Total Employees|Staff)');
    const leaveReport = new LeaveReportPage(page); await leaveReport.open(5000);
    const dailyLeave = (await rowsAsObjects(leaveReport.dailyLeaveStatusPanel)).length;
    actual(`Legend "${legend.slice(0, 160)}"; Logged in ${logged}, On Leave ${onLeave}, Unavailable ${unavailable}; Today's Total Checked In ${checkedIn}, staff ${staff}; Daily Leave Status rows ${dailyLeave}.`);
    if (Number.isNaN(logged) && checkedIn > 0) failureType('Known defect', 'OI-731 Daily Attendance chart empty despite a check-in — still present');
    expect(legend).toMatch(/Unavailable/); expect(legend).toMatch(/On Leave/); expect(legend).toMatch(/Logged in/);
    expect(logged).toBe(checkedIn);
    expect(onLeave).toBe(dailyLeave);
    if (!Number.isNaN(staff)) expect(logged + onLeave + unavailable).toBe(staff);
  });

  test('E2E-RPT-026 Date picker + Filter (US13) @e2e @reports @prod-safe', async ({ page }) => {
    test.skip(envKey !== 'us13', 'US13 only: the Daily Attendance Date picker and Filter exist on US13 builds.');
    expected('Date = a past day with punches (14/10/2026) + Filter: the donut shows that day\'s figures matching that day\'s records; an empty day shows an empty state (currently nothing and no message — record).');
    await open(page);
    const rep = new AttendanceReportPage(page);
    const datePicker = rep.dailyDatePicker;
    test.skip(!(await datePicker.count()), 'This US13 build shows no Date picker on Daily Attendance (OI-730).');
    const day = new Date(2026, 9, 14);
    // 1–2. Date + Filter
    await pickDate(page, datePicker, day);
    await rep.dailyFilterButton.click(); await pause(page, 3000);
    const t = (await rep.card('Daily Attendance').innerText()).replace(/\s+/g, ' ');
    const logged = numberAfter(t, 'Logged in');
    // That day's attendance records
    await page.goto(STATUS, { waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const pickers = page.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ });
    await pickDate(page, pickers.nth(0), day); await pickDate(page, pickers.nth(1), day);
    await page.getByRole('button', { name: 'Filter', exact: true }).click(); await pause(page, 4000);
    const worked = (await rowsAsObjects(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'))).filter((r) => toMin(col(r, /Hours/i)) > 0 || /\d{1,2}:\d{2}/.test(col(r, /Check.?in/i) || '')).length;
    // 3. A day without data (a future day)
    await open(page, null);
    await pickDate(page, rep.dailyDatePicker, addDays(new Date(), 20)).catch(() => {});
    await rep.dailyFilterButton.click().catch(() => {}); await pause(page, 3000);
    const empty = (await rep.card('Daily Attendance').innerText()).replace(/\s+/g, ' ');
    actual(`14/10/2026: Logged in ${logged}, records with punches ${worked}; empty day card "${empty.slice(0, 120)}" (record).`);
    expect(logged).toBe(worked);
  });

  test('E2E-RPT-027 Monthly columns and Hours Worked reconcile with Attendance records @e2e @reports @prod-safe', async ({ page }) => {
    expected('Columns Employee ID, Employee Name, Total Working Days, Hours Worked, No. of Days on Leave; ID / Name match the master; Hours Worked (HH:MM) = sum of worked time 01 – today.');
    await open(page);
    // 1. ↗ Monthly Attendance; the Run-as employee
    const big = await expanded(page, 'Monthly Attendance');
    const m = rowOf(big.rows);
    test.skip(!m, `Test data: ${NAME()} not in Monthly Attendance.`);
    // 2. Sum of her worked time this month
    const recs = await statusRows(page, monthStart(), new Date());
    const sum = recs.reduce((s, r) => s + (toMin(col(r, /Hours/i)) || 0), 0);
    actual(`Columns ${big.headers.join(' | ')}; row ${Object.values(m).join(' · ')}; Attendance Status sum ${Math.floor(sum / 60)}:${String(sum % 60).padStart(2, '0')} over ${recs.length} record(s).`);
    expect(big.headers).toEqual(expect.arrayContaining(['Employee ID', 'Employee Name', 'Total Working Days', 'Hours Worked', 'No. of Days on Leave']));
    expect(col(m, /Employee Name/i)).toContain(NAME());
    expect(col(m, /Hours Worked/i)).toMatch(/^\d{1,4}:\d{2}$/);
    expect(toMin(col(m, /Hours Worked/i))).toBe(sum);
  });

  test('E2E-RPT-028 No. of Days on Leave reconciles with Leave Status @e2e @reports', async ({ page }) => {
    expected('No. of Days on Leave = approved leave days this month; a day without punches is not counted as leave (currently equals days without punches — OI-732).');
    await signIn(page, 'admin');
    // Precondition: one approved QA leave day this month (applied today when there is none yet)
    let leaveDays = await approvedLeaveDaysThisMonth(page);
    if (!leaveDays) {
      test.skip(new Date().getDay() % 6 === 0, 'Test data: no approved leave this month and today is a weekend (apply on a weekday).');
      await approvedQaLeave(page, new Date());
      await signIn(page, 'admin'); leaveDays = await approvedLeaveDaysThisMonth(page);
    }
    // 1. No. of Days on Leave
    await open(page, null);
    const m = rowOf((await expanded(page, 'Monthly Attendance')).rows);
    const s = rowOf((await expanded(page, 'Attendance Summary')).rows);
    const shown = num(col(m, /Days on Leave/i)); const absent = num(col(s, /Absent/i));
    actual(`${NAME()}: approved leave days this month ${leaveDays}; Monthly "No. of Days on Leave" ${shown}; Summary absent ${absent}.`);
    if (shown !== leaveDays && shown === absent) failureType('Known defect', 'OI-732 Days on Leave counts days without punches — still present');
    expect(shown).toBe(leaveDays);
  });

  test('E2E-RPT-029 Month filter (US13) @e2e @reports @prod-safe', async ({ page }) => {
    test.skip(envKey !== 'us13', 'US13 only: the month selector exists on US13 builds.');
    expected('Choosing October 2026 switches the figures to October and they match October records; no employee filter.');
    await open(page);
    const rep = new AttendanceReportPage(page);
    const selector = rep.monthSelector;
    test.skip(!(await selector.count()), 'This US13 build shows no month selector (OI-730).');
    // 1. October 2026
    await selector.click(); await rep.monthOption(/October/).click();
    await pause(page, 3000);
    const m = rowOf(await rowsAsObjects(rep.card('Monthly Attendance'))) || rowOf((await expanded(page, 'Monthly Attendance')).rows);
    // 2. Employee filter?
    const employeeFilter = await rep.monthlyEmployeeFilter.count();
    const recs = await statusRows(page, new Date(2026, 9, 1), new Date(2026, 9, 31));
    const sum = recs.reduce((s, r) => s + (toMin(col(r, /Hours/i)) || 0), 0);
    actual(`October row ${m ? Object.values(m).join(' · ') : 'none'}; October records sum ${sum} min; employee filter ${employeeFilter}.`);
    test.skip(!m, `Test data: ${NAME()} not listed for October.`);
    expect(toMin(col(m, /Hours Worked/i))).toBe(sum);
    expect(employeeFilter).toBe(0);
  });

  test('E2E-RPT-030 Summary columns and Present / Absent reconcile with Attendance Status @e2e @reports @prod-safe', async ({ page }) => {
    expected('Columns Employee ID, Employee Name, Total Working Days, No. of Days Present, No. of Holidays, No. of Days Absent, % of Present Days, Total Working Hours; Present = days with punches; Absent = working days without punches; Total Working Hours = Monthly Hours Worked.');
    await open(page);
    // 1. ↗ Attendance Summary
    const big = await expanded(page, 'Attendance Summary');
    const s = rowOf(big.rows);
    const m = rowOf((await expanded(page, 'Monthly Attendance')).rows);
    test.skip(!s, `Test data: ${NAME()} not in Attendance Summary (or the card is absent — OI-748).`);
    // 2. Attendance Status: days with punches / working days without
    const recs = await statusRows(page, monthStart(), new Date());
    const punched = new Set(recs.filter((r) => toMin(col(r, /Hours/i)) > 0 || /\d{1,2}:\d{2}/.test(col(r, /Check.?in/i) || '')).map((r) => col(r, /Date/i))).size;
    const unpunchedWorking = recs.filter((r) => !(toMin(col(r, /Hours/i)) > 0) && !/weekend|holiday|leave/i.test(Object.values(r).join(' '))).length;
    actual(`Columns ${big.headers.join(' | ')}; Summary ${Object.values(s).join(' · ')}; Status: punched days ${punched}, working days without punches ${unpunchedWorking}; Monthly hours ${col(m, /Hours Worked/i)}.`);
    expect(big.headers).toEqual(expect.arrayContaining(['Employee ID', 'Employee Name', 'Total Working Days', 'No. of Days Present', 'No. of Holidays', 'No. of Days Absent', '% of Present Days', 'Total Working Hours']));
    expect(num(col(s, /Days Present/i))).toBe(punched);
    expect(num(col(s, /Days Absent/i))).toBeGreaterThanOrEqual(unpunchedWorking);
    expect(toMin(col(s, /Total Working Hours/i))).toBe(toMin(col(m, /Hours Worked/i)));
  });

  test('E2E-RPT-031 Total Working Days excludes the branch weekend (intended) @e2e @reports @prod-safe', async ({ page }) => {
    expected('Weekend days are not working days (E2-RPT-01); currently only days with records are counted and the branch weekend is included — record and compare with the intended value.');
    await open(page);
    const s = rowOf((await expanded(page, 'Attendance Summary')).rows) || rowOf((await expanded(page, 'Monthly Attendance')).rows);
    test.skip(!s, `Test data: ${NAME()} not in the report.`);
    // 2. Working days 01 – today without the branch weekend (Sat–Sun assumed; holidays recorded separately)
    let weekdays = 0;
    for (let d = monthStart(); d <= new Date(); d = addDays(d, 1)) if (d.getDay() % 6 !== 0) weekdays += 1;
    const holidays = num(col(s, /Holidays/i)) || 0;
    const shown = num(col(s, /Total Working Days/i));
    actual(`${NAME()}: Total Working Days ${shown}; weekdays 01 – today ${weekdays}; holidays shown ${holidays} (intended ≤ ${weekdays - holidays}).`);
    if (shown > weekdays) failureType('Known defect', 'E2-RPT-01 / RPT-BR-012 Total Working Days includes the branch weekend — still present');
    expect(shown).toBeLessThanOrEqual(weekdays);
  });

  test('E2E-RPT-032 Any punched day = Present, no policy thresholds, no Half Day @e2e @reports', async ({ page }) => {
    test.skip(envKey === 'production', 'Never on Production.');
    expected('A 10-minute punch day counts as Present regardless of hours; no Half Day column; the Attendance Policy verdict is ignored.');
    test.setTimeout(30 * 60_000);
    await signIn(page, 'admin');
    const before = await (async () => { await open(page, null); return rowOf((await expanded(page, 'Attendance Summary')).rows); })();
    const recsBefore = await statusRows(page, new Date(), new Date());
    const alreadyPunched = recsBefore.some((r) => toMin(col(r, /Hours/i)) > 0);
    // 1. Short QA punch pair today (10 minutes)
    const res = await punchPair(page, 10);
    test.info().annotations.push({ type: 'Created data', description: `${NAME()}: 10-minute check-in / check-out today (QA Auto E2E)` });
    // 2. Reload the report; 3. compare with the Attendance Status verdict
    await signIn(page, 'admin');
    await open(page, null);
    const big = await expanded(page, 'Attendance Summary');
    const after = rowOf(big.rows);
    const verdict = (await statusRows(page, new Date(), new Date())).map((r) => Object.values(r).join(' ')).join(' || ');
    actual(`Punch: ${res.status} "${res.toasts}"; Present ${col(before, /Days Present/i)} → ${col(after, /Days Present/i)} (already punched today: ${alreadyPunched}); columns ${big.headers.join(' | ')}; Attendance Status today "${verdict}".`);
    expect(num(col(after, /Days Present/i))).toBe(num(col(before, /Days Present/i)) + (alreadyPunched ? 0 : 1));
    expect(big.headers.join('|')).not.toMatch(/Half Day/i);
  });

  test('E2E-RPT-033 Approved leave counts as Absent @e2e @reports', async ({ page }) => {
    test.skip(envKey === 'production', 'Never on Production.');
    expected('The approved-leave day is included in No. of Days Absent (confirmed intended).');
    await signIn(page, 'admin');
    let leaveDays = await approvedLeaveDaysThisMonth(page);
    if (!leaveDays) {
      test.skip(new Date().getDay() % 6 === 0, 'Test data: no approved leave this month and today is a weekend (apply on a weekday).');
      await approvedQaLeave(page, new Date());
      await signIn(page, 'admin'); leaveDays = await approvedLeaveDaysThisMonth(page);
    }
    // 1. No. of Days Absent; 2. compare with Leave Status and attendance
    await open(page, null);
    const s = rowOf((await expanded(page, 'Attendance Summary')).rows);
    const recs = await statusRows(page, monthStart(), new Date());
    const unpunched = recs.filter((r) => !(toMin(col(r, /Hours/i)) > 0) && !/weekend|holiday/i.test(Object.values(r).join(' '))).length;
    actual(`${NAME()}: approved leave days ${leaveDays}; Summary absent ${col(s, /Absent/i)}; Attendance Status unpunched non-weekend days ${unpunched}.`);
    expect(num(col(s, /Absent/i))).toBeGreaterThanOrEqual(leaveDays);
  });

  test('E2E-RPT-034 Per-employee weekend under No. of Holidays vs same-branch rule @e2e @reports @prod-safe', async ({ page }) => {
    const other = process.env.E2E_PERSONAL_WEEKEND_EMPLOYEE;
    test.skip(!other, 'Test data: E2E_PERSONAL_WEEKEND_EMPLOYEE (QA employee in the Run-as employee\'s branch with a personal weekend day) not set; creating one needs a weekend-policy change (needs yes).');
    expected('Intended: same holidays and working days for two people in the same branch (RPT-BR-019); currently the personal weekend day counts under No. of Holidays (RPT-BR-015, OI-621) — record both.');
    await open(page);
    const rows = (await expanded(page, 'Attendance Summary')).rows;
    const a = rowOf(rows); const b = rowOf(rows, other);
    test.skip(!a || !b, 'Test data: both employees must be in Attendance Summary.');
    actual(`${NAME()}: holidays ${col(a, /Holidays/i)}, working ${col(a, /Total Working Days/i)}; ${other}: holidays ${col(b, /Holidays/i)}, working ${col(b, /Total Working Days/i)}.`);
    if (col(a, /Holidays/i) !== col(b, /Holidays/i)) failureType('Known defect', 'RPT-BR-015 / OI-621 personal weekend counted under No. of Holidays — still present');
    expect(col(b, /Holidays/i)).toBe(col(a, /Holidays/i));
    expect(col(b, /Total Working Days/i)).toBe(col(a, /Total Working Days/i));
  });

  test('E2E-RPT-035 Today counted before day end @e2e @reports @prod-safe', async ({ page }) => {
    expected('Mid-day before check-in today is already counted in Working Days and Absent; after check-in it moves to Present (record — OI-734).');
    const hour = new Date().getHours();
    test.skip(hour < 10 || hour > 15, 'Run mid-day (10:00–15:59 local) before the Run-as employee checks in.');
    test.skip(envKey === 'production', 'The check-in step is a write: not on Production (read part only by hand).');
    await signIn(page, 'employee');
    const ci = new CheckInPage(page); await ci.open();
    test.skip(await ci.state() !== 'not-checked-in', `Test data: ${NAME()} has already checked in today.`);
    // 1. Before check-in
    await open(page, 'admin');
    const before = rowOf((await expanded(page, 'Attendance Summary')).rows);
    // 2. Check in, reload
    await signIn(page, 'employee'); await ci.open(); const res = await ci.press(ci.checkInButton);
    test.info().annotations.push({ type: 'Created data', description: `${NAME()}: check-in today (QA Auto E2E), session left open` });
    await open(page, 'admin');
    const after = rowOf((await expanded(page, 'Attendance Summary')).rows);
    actual(`Before: working ${col(before, /Total Working Days/i)}, absent ${col(before, /Absent/i)}, present ${col(before, /Present/i)}; check-in ${res.status}; after: working ${col(after, /Total Working Days/i)}, absent ${col(after, /Absent/i)}, present ${col(after, /Present/i)} (OI-734: record).`);
    expect(num(col(after, /Days Present/i))).toBe(num(col(before, /Days Present/i)) + 1);
    expect(num(col(after, /Absent/i))).toBe(num(col(before, /Absent/i)) - 1);
  });

  test('E2E-RPT-036 % of Present Days formula @e2e @reports @prod-safe', async ({ page }) => {
    expected('% of Present Days = Present ÷ Total Working Days × 100, equal to two decimals (e.g. 4 ÷ 7 = 57.14 %); mismatches recorded (OI-734).');
    await open(page);
    const rows = (await expanded(page, 'Attendance Summary')).rows.filter((r) => num(col(r, /Total Working Days/i)) > 0).slice(0, 3);
    test.skip(!rows.length, 'Test data: no Summary rows with working days.');
    const wrong = [];
    for (const r of rows) {
      const calc = Math.round((num(col(r, /Days Present/i)) / num(col(r, /Total Working Days/i))) * 10000) / 100;
      if (Math.abs(calc - num(col(r, /%/))) > 0.01) wrong.push(`${col(r, /Employee Name/i)}: ${col(r, /Days Present/i)}/${col(r, /Total Working Days/i)} = ${calc} vs ${col(r, /%/)}`);
    }
    actual(`${rows.length} row(s) checked; mismatches: ${wrong.join('; ') || 'none'}.`);
    expect(wrong).toEqual([]);
  });

  test('E2E-RPT-037 Expanded view of each attendance card @e2e @reports @prod-safe', async ({ page }) => {
    expected('Each ↗ opens an enlarged card listing all employees with the same figures as the 5-row card; elements, filters, pager, close control and empty message recorded (OI-735).');
    await open(page);
    const rep = new AttendanceReportPage(page);
    const results = [];
    for (const title of CARDS) {
      if (!(await rep.card(title).count())) { results.push({ title, note: 'card absent' }); continue; }
      const small = await rowsAsObjects(rep.card(title));
      await rep.expand(title, 3000);
      const d = dialog(page);
      const rows = await rowsAsObjects(d);
      const elements = { buttons: (await d.getByRole('button').allInnerTexts()).map((b) => b.trim()).filter(Boolean), inputs: await d.locator('input, [role=combobox]').count() };
      const mismatched = small.filter((s) => { const big = rows.find((r) => col(r, /Employee ID/i) === col(s, /Employee ID/i)); return !big || JSON.stringify(big) !== JSON.stringify(s); });
      await page.keyboard.press('Escape'); await page.waitForTimeout(800);
      results.push({ title, rows: rows.length, small: small.length, mismatched: mismatched.length, elements });
    }
    const today = new TodaysAttendancePage(page); await today.open();
    const staff = numberAfter(await mainText(page), '(Total Staff|Total Employees|Staff)');
    actual(results.map((r) => (r.note ? `${r.title}: ${r.note}` : `${r.title}: ${r.rows} rows (card ${r.small}), mismatched ${r.mismatched}, buttons ${r.elements.buttons.join('/')}, inputs ${r.elements.inputs}`)).join('; ') + `; active staff ${staff} (OI-735: record).`);
    for (const r of results.filter((x) => !x.note && x.title !== 'Daily Attendance')) { expect(r.mismatched, r.title).toBe(0); if (!Number.isNaN(staff)) expect(r.rows, r.title).toBe(staff); }
  });
});
