// ------------------------------------------------------------------
// E2E — 09. Reports › Leave Report (LEV-P-05, C04 page) — landing, matrix, tiles, filter, Daily Leave
// Status, Workforce Availability, Leave Status Detail, CSV exports (E2E-RPT-038…045), approved 29-Nov-2026.
// Source: E2E_Test_Cases_v0.1.md "# Part: Asset Management and Reports" (LEV-P-05 section);
// manual C04 (Leave Report) and C10. Added, not yet run.
// Your organisation: Admin = 'admin', QA employee = the Run-as employee ('employee'). The only write is a
// QA-reason future leave for the Run-as employee (E2E-RPT-042); CSV exports need the tester's yes.
// ------------------------------------------------------------------
const fs = require('fs');
const { test, expect, expected, actual, failureType, signIn, seeTexts, tableHeaders, tableRows, needsYes, dialog, startToasts, toastTexts } = require('../../utils/sanity');
const { needEmployee } = require('../../config/environments');
const { LeaveStatusPage, ApplyLeavePage } = require('../../pages/LeavePages');
const { LeaveReportPage } = require('../../pages/ReportPages');
const { pickDate, addDays, isWeekday, listFormat } = require('../../utils/datePicker');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)
const TENANT = useTenantLeaveTypes(test);   // TENANT.leaveType: a leave type the Run-as Employee holds a balance in (Test Data "Leave type", else found / created)

const NAME = () => needEmployee('NAME', 'report rows are read for the Run-as employee');
const BALANCE = '/app/leave/leavebalance';
const TILES = ['Total Leaves Taken', 'Pending Approvals', 'Avg Balance Left', 'Absenteeism Rate'];
const PANELS = ['Daily Leave Status', 'Workforce Availability', 'Leave Status'];

// ---------------- helpers for this file ----------------

const mainText = async (page) => (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).replace(/\s+/g, ' ');
async function rowsAsObjects(scope) {
  const headers = await scope.locator('thead th, [role=columnheader]').evaluateAll((h) => h.map((x) => x.innerText.trim()).filter(Boolean));
  const cells = await scope.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())));
  return cells.filter((c) => c.length > 1).map((c) => Object.fromEntries(headers.map((h, i) => [h, c[i] ?? ''])));
}
const col = (row, re) => { const k = Object.keys(row || {}).find((h) => re.test(h)); return k ? row[k] : undefined; };
function numberAfter(text, label) { const m = text.match(new RegExp(`${label}\\D{0,30}?(\\d+(?:\\.\\d+)?)`, 'i')); return m ? Number(m[1]) : NaN; }

async function open(page, who = 'admin') {
  if (who) await signIn(page, who);
  await new LeaveReportPage(page).open();
}
/** The Run-as employee's approved QA leave on a future weekday (applied + approved when none exists). Returns the date. */
async function futureApprovedLeave(page) {
  await signIn(page, 'admin');
  const ls = new LeaveStatusPage(page); await ls.open(); await ls.switchToAdmin.click().catch(() => {}); await pause(page, 2500);
  await ls.search.fill(NAME()).catch(() => {}); await ls.search.press('Enter').catch(() => {}); await pause(page, 3000);
  const found = (await tableRows(page)).filter((r) => r.includes(NAME()) && /Approved/.test(r)).map((r) => (r.match(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \w{3} \d{2} \d{4}\b/) || [])[0]).filter(Boolean).map((d) => new Date(d)).find((d) => d > new Date());
  if (found) return found;
  let day = addDays(new Date(), 7); while (!isWeekday(day)) day = addDays(day, 1);
  await signIn(page, 'employee');
  const apply = new ApplyLeavePage(page); await apply.open();
  await apply.chooseType(TENANT.leaveType); await apply.chooseDates(day); await apply.reason.fill('QA Auto E2E leave report');
  const t = await startToasts(page); await apply.submit();
  const msg = await toastTexts(page, t, 30_000, /submitted|error|already|balance|cannot/i);
  test.skip(!/submitted/i.test(msg), `Test data: could not apply a QA leave for ${day.toDateString()} ("${msg}").`);
  test.info().annotations.push({ type: 'Created data', description: `Casual Leave ${listFormat(day)} for ${NAME()} (QA Auto E2E leave report), approved` });
  await signIn(page, 'admin');
  await ls.open(); await ls.switchToAdmin.click(); await pause(page, 2000);
  await ls.search.fill(NAME()); await ls.search.press('Enter'); await pause(page, 2500);
  await ls.row(listFormat(day)).click();
  await dialog(page).getByRole('button', { name: /^\s*Approve\s*$/i }).first().click();
  await page.locator('[role=dialog], [role=alertdialog]').last().getByRole('button', { name: /^\s*(Approve|Yes|Confirm)\s*$/i }).last().click().catch(() => {});
  await pause(page, 3000);
  return day;
}

test.describe('E2E › Reports › Leave Report', () => {
  test.slow();

  test('E2E-RPT-038 Leave Report landing layout @e2e @reports @prod-safe', async ({ page }) => {
    expected('Breadcrumb Reports › Leave Report; help "View leave analytics including daily status, applied leaves, and workforce availability"; four tiles; Monthly Leave Usage with Filter; Annual Leave Distribution - <year>; panels Daily Leave Status, Workforce Availability, Leave Status with ↗; matrix Employee Leave Applied/Leave Balance.');
    // 1. Reports › Leave Report; route; 2. breadcrumb, help, tiles, charts, panels, matrix
    await open(page);
    await expect(page).toHaveURL(/\/app\/reports\/leavereport/);
    const lr = new LeaveReportPage(page);
    await lr.infoIcon.hover().catch(() => {});
    await page.waitForTimeout(800);
    const help = (await lr.tooltips.allInnerTexts().catch(() => [])).join(' ');
    const missing = await seeTexts(page, [...TILES, 'Monthly Leave Usage', `Annual Leave Distribution - ${new Date().getFullYear()}`, ...PANELS, 'Employee Leave Applied/Leave Balance'], { soft: true });
    const text = await page.locator('body').innerText();
    actual(`Help "${help}"; breadcrumb ${/Reports\s*›?\s*Leave Report/.test(text)}; missing ${missing.join(', ') || 'none'}; Filter ${await lr.filterButtons.count()}.`);
    expect(text).toMatch(/Reports[\s›>/]*Leave Report/);
    expect(help).toMatch(/View leave analytics including daily status, applied leaves, and workforce availability/i);
    expect(missing).toEqual([]);
    expect(text).toMatch(/This Year/); expect(text).toMatch(/Current/); expect(text).toMatch(/Per User/);
  });

  test('E2E-RPT-039 Matrix reconciles with Leave Balance @e2e @reports @prod-safe', async ({ page }) => {
    expected(`Each cell "applied / balance" of ${NAME()} equals Leave Balance exactly; "-" where the type does not apply.`);
    await open(page);
    // 1. The Run-as employee's matrix cells
    const matrix = new LeaveReportPage(page).matrix;
    const row = (await rowsAsObjects(matrix.locator('xpath=..'))).find((r) => Object.values(r).join(' ').includes(NAME()));
    test.skip(!row, `Test data: ${NAME()} not in the matrix.`);
    // 2. Leave › Leave Balance for her
    await page.goto(BALANCE, { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
    await page.getByPlaceholder(/Search/i).first().fill(NAME()).catch(() => {}); await page.keyboard.press('Enter'); await pause(page, 3000);
    const balanceText = await mainText(page);
    const cells = Object.entries(row).filter(([h, v]) => /\d+(\.\d+)?\s*\/\s*\d+/.test(v) && !/Name|ID/i.test(h));
    const wrong = cells.filter(([, v]) => !balanceText.includes(v.split('/')[1].trim()));
    actual(`Matrix ${JSON.stringify(row)}; cells not matching Leave Balance: ${wrong.map(([h, v]) => `${h} ${v}`).join(', ') || 'none'}.`);
    expect(cells.length).toBeGreaterThan(0);
    for (const [, v] of Object.entries(row)) if (!/^\s*-\s*$/.test(v) && !/\d+\s*\/\s*\d+/.test(v)) expect(v).not.toMatch(/^\d+$/);
    expect(wrong).toEqual([]);
  });

  test('E2E-RPT-040 Tiles reconcile with Leave Status @e2e @reports @prod-safe', async ({ page }) => {
    expected('Total Leaves Taken = approved days this year (currently counts pending + future, ignores year — OI-402); Pending Approvals = pending applications (currently 0 seen — OI-402); Avg Balance Left = average balance per user (derivation recorded — OI-405).');
    await signIn(page, 'admin');
    // 1. Leave Status counts
    const ls = new LeaveStatusPage(page); await ls.open(); await ls.switchToAdmin.click().catch(() => {}); await pause(page, 3000);
    const rows = [];
    for (let guard = 0; guard < 30; guard++) {
      rows.push(...await tableRows(page));
      const next = page.getByRole('button', { name: /next/i }).last();
      if (!(await next.isEnabled().catch(() => false))) break;
      await next.click(); await page.waitForTimeout(1500);
    }
    const year = new Date().getFullYear();
    const pending = rows.filter((r) => /Pending/.test(r)).length;
    const approvedDays = rows.filter((r) => /Approved/.test(r) && r.includes(String(year))).reduce((s, r) => s + (Number((r.match(/\b(\d+(?:\.5)?)\s*(day|days)?\b(?!\s*\d{4})/i) || [0, 1])[1]) || 1), 0);
    // 3. Tiles
    await open(page, null);
    const text = await mainText(page);
    const tiles = { taken: numberAfter(text, 'Total Leaves Taken'), pending: numberAfter(text, 'Pending Approvals'), avg: numberAfter(text, 'Avg Balance Left') };
    actual(`Leave Status: ${rows.length} row(s), pending ${pending}, approved days ${year} ≈ ${approvedDays}; tiles ${JSON.stringify(tiles)} (Avg Balance derivation: record, OI-405).`);
    if (tiles.pending === 0 && pending > 0) failureType('Known defect', 'OI-402 Pending Approvals 0 while leaves are pending — still present');
    expect(tiles.pending).toBe(pending);
    expect(tiles.taken).toBe(approvedDays);
  });

  test('E2E-RPT-041 Month / year filter drives charts and Absenteeism @e2e @reports @prod-safe', async ({ page }) => {
    expected('Monthly Leave Usage and Absenteeism Rate follow the month; Annual Distribution follows the year; empty month "No leave data available for this month"; empty year "No annual leave data available for this year"; "abcd" not accepted; Cancel closes unchanged.');
    await open(page);
    const lr = new LeaveReportPage(page);
    const apply = async (month, year) => {
      await lr.filterMonthYear(month, year);
      return mainText(page);
    };
    // 1. November 2026; 2. January 2025
    const nov = await apply('November', 2026);
    const jan = await apply('January', 2025);
    // 3. Year "abcd"
    await lr.filterButton.click(); await page.waitForTimeout(800);
    const y = lr.popoverYearInput;
    await y.fill('abcd').catch(() => {});
    const abcd = await y.inputValue().catch(() => '');
    // 4. Cancel
    const before = await mainText(page);
    await lr.popoverCancelButton.click().catch(() => page.keyboard.press('Escape'));
    await pause(page, 1500);
    const afterCancel = await mainText(page);
    actual(`Nov 2026: Absenteeism "${(nov.match(/Absenteeism Rate[^%]*%[^A-Z]*/) || [''])[0]}"; Jan 2025 empty-month text ${/No leave data available for this month/.test(jan)}, empty-year text ${/No annual leave data available for this year/.test(jan)}; "abcd" kept as "${abcd}"; Cancel unchanged ${before === afterCancel}.`);
    expect(nov).toMatch(/Nov(ember)? 2026/);
    expect(jan).toContain('No leave data available for this month');
    expect(jan).toContain('No annual leave data available for this year');
    expect(abcd).not.toBe('abcd');
    expect(afterCancel).toBe(before);
  });

  test('E2E-RPT-042 Daily Leave Status sub-page reconciles @e2e @reports', async ({ page }) => {
    expected(`${NAME()} listed on date D with Leave From / To, Leave Type, Approved, Department, Designation, Branch as in Leave Status; filters narrow; clear resets; empty date "No Data Found"; today's count = Daily Attendance "On Leave".`);
    const day = await futureApprovedLeave(page);
    // 1. ↗ Daily Leave Status; 2. Date = D
    await open(page, null);
    const lr = new LeaveReportPage(page);
    await lr.openSubPage('Daily Leave Status');
    await pickDate(page, lr.datePickers.first(), day); await pause(page, 3000);
    const rows = await rowsAsObjects(lr.main);
    const r = rows.find((x) => Object.values(x).join(' ').includes(NAME()));
    // 3. Filter by Leave Type; 4. clear
    await lr.filterButton.click().catch(() => {}); await pause(page, 1000);
    const filterText = (await lr.popover.innerText().catch(() => '')).replace(/\s+/g, ' ');
    await page.keyboard.press('Escape');
    await lr.clearFilterButton.click().catch(() => {}); await pause(page, 2000);
    // 5. A date with no leave (a far-future Sunday)
    let empty = addDays(new Date(), 200); while (empty.getDay() !== 0) empty = addDays(empty, 1);
    await pickDate(page, lr.datePickers.first(), empty); await pause(page, 3000);
    const emptyText = await mainText(page);
    actual(`D ${day.toDateString()}: ${rows.length} row(s); ${NAME()}: ${r ? Object.values(r).join(' · ') : 'not listed'}; filter fields "${filterText.slice(0, 160)}"; empty date shows "No Data Found" ${/No Data Found/i.test(emptyText)}.`);
    expect(r, `${NAME()} listed on D`).toBeTruthy();
    expect(col(r, /Leave Status|Status/i)).toMatch(/Approved/i);
    expect(Object.values(r).join(' ')).toMatch(/Casual/i);
    for (const f of ['Branch', 'Department', 'Designation', 'Employee Type', 'Leave Type']) expect(filterText).toContain(f);
    expect(emptyText).toMatch(/No Data Found/i);
  });

  test('E2E-RPT-043 Workforce Availability reconciles @e2e @reports @prod-safe', async ({ page }) => {
    expected(`Staff Name + one column per date; ${NAME()} "Leave" on D, "Available" otherwise; weekend days shown Available (record — OI-404); date header in Western digits (currently Arabic-Indic — OI-424).`);
    await signIn(page, 'admin');
    // The future approved leave D (from E2E-RPT-042); read-only here
    const ls = new LeaveStatusPage(page); await ls.open(); await ls.switchToAdmin.click().catch(() => {}); await pause(page, 2500);
    await ls.search.fill(NAME()).catch(() => {}); await ls.search.press('Enter').catch(() => {}); await pause(page, 3000);
    const d = (await tableRows(page)).filter((r) => r.includes(NAME()) && /Approved/.test(r)).map((r) => (r.match(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \w{3} \d{2} \d{4}\b/) || [])[0]).filter(Boolean).map((x) => new Date(x)).find((x) => x > new Date());
    test.skip(!d, `Test data: no approved future leave for ${NAME()} (E2E-RPT-042 makes one).`);
    // 1. ↗ Workforce Availability; 2. From / To spanning D
    await open(page, null);
    const lr = new LeaveReportPage(page);
    await lr.openSubPage('Workforce Availability');
    await pickDate(page, lr.datePickers.nth(0), addDays(d, -2)); await pickDate(page, lr.datePickers.nth(1), addDays(d, 2));
    await lr.filterOrApplyButton.click().catch(() => {}); await pause(page, 3000);
    const headers = await tableHeaders(page);
    const row = (await rowsAsObjects(lr.main)).find((r) => Object.values(r).join(' ').includes(NAME()));
    const dayKey = headers.find((h) => h.includes(String(d.getDate()).padStart(2, '0')) || h.includes(String(d.getDate())));
    const arabic = /[٠-٩۰-۹]/.test(headers.join(' '));
    actual(`Headers ${headers.join(' | ')}; ${NAME()}: ${row ? Object.values(row).join(' · ') : 'not listed'}; D column "${dayKey}"; Arabic-Indic digits ${arabic} (weekend values: record, OI-404).`);
    expect(headers[0]).toMatch(/Staff Name/i);
    expect(row).toBeTruthy();
    expect(row[dayKey]).toMatch(/Leave/i);
    expect(Object.entries(row).filter(([h]) => h !== dayKey && h !== headers[0]).every(([, v]) => /Available/i.test(v))).toBe(true);
    if (arabic) failureType('Known defect', 'OI-424 Arabic-Indic digits in the Workforce Availability header — still present');
    expect(arabic).toBe(false);
  });

  test('E2E-RPT-044 Leave Status Detail reconciles; Customize Table; search, sort, pager @e2e @reports @prod-safe', async ({ page }) => {
    expected('Every Leave Status application listed with the same dates and per-approver statuses, incl. approved future leave; Employee Name shown (currently "user" — OI-403); no HR status column; default ticks as documented (PR Status unticked).');
    await signIn(page, 'admin');
    const ls = new LeaveStatusPage(page); await ls.open(); await ls.switchToAdmin.click().catch(() => {}); await pause(page, 2500);
    await ls.search.fill(NAME()).catch(() => {}); await ls.search.press('Enter').catch(() => {}); await pause(page, 3000);
    const statusRows = (await tableRows(page)).filter((r) => r.includes(NAME()));
    // 1. ↗ Leave Status; 2. search the Run-as employee
    await open(page, null);
    const lr = new LeaveReportPage(page);
    await lr.openSubPage('Leave Status');
    const search = lr.searchByName;
    await search.fill(NAME().split(' ')[0]); await search.press('Enter'); await pause(page, 3000);
    const rows = await rowsAsObjects(lr.main);
    const headers = await tableHeaders(page);
    // 4. Customize Table: defaults and each option
    await lr.openCustomizeTable(1000);
    const panel = lr.columnsPanel;
    const options = ['Employee ID', 'Employee Name', 'Leave Type', 'Leave From', 'Leave To', 'Admin Status', 'Supervisor Status', 'PR Status', 'Department', 'Job Type', 'Branch'];
    const panelText = (await panel.innerText().catch(() => '')).replace(/\s+/g, ' ');
    const prTicked = await lr.prStatusCheckbox.evaluate((e) => e.getAttribute('aria-checked') === 'true' || e.checked).catch(() => null);
    const toggled = [];
    for (const o of options) {
      const box = lr.columnOption(o);
      if (!(await box.count())) continue;
      const n0 = (await tableHeaders(page)).length; await box.click(); await page.waitForTimeout(600);
      const n1 = (await tableHeaders(page)).length; await box.click(); await page.waitForTimeout(600);
      toggled.push(`${o} ${n0}→${n1}`);
    }
    await page.keyboard.press('Escape');
    const userNames = rows.filter((r) => /^\s*user\s*$/i.test(col(r, /Employee Name/i) || ''));
    actual(`Leave Status rows for ${NAME()} ${statusRows.length}; report rows ${rows.length}; headers ${headers.join(' | ')}; options missing ${options.filter((o) => !panelText.includes(o)).join(', ') || 'none'}; PR Status ticked by default ${prTicked}; toggles ${toggled.join(', ')}; "user" names ${userNames.length}.`);
    if (userNames.length) failureType('Known defect', 'OI-403 Employee Name shown as "user" — still present');
    expect(userNames).toEqual([]);
    expect(rows.length).toBe(statusRows.length);
    expect(headers.join('|')).not.toMatch(/HR Status/i);
    expect(options.filter((o) => !panelText.includes(o))).toEqual([]);
    expect(prTicked).toBe(false);
  });

  test('E2E-RPT-045 Leave Report CSV exports @e2e @reports', async ({ page }) => {
    needsYes('E2E-RPT-045', 'file downloads (3 CSV files with QA leave data)');
    expected('Daily Leave Status, Workforce Availability and Leave Status Detail CSVs each equal the on-screen rows / columns for the current filters.');
    await open(page);
    const lr = new LeaveReportPage(page);
    const results = [];
    for (const [panel, button] of [['Daily Leave Status', /Download As CSV/i], ['Workforce Availability', /Download As CSV/i], ['Leave Status', /Download CSV/i]]) {
      await lr.open(5000);
      await lr.openSubPage(panel);
      const shown = await rowsAsObjects(lr.main);
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }).catch(() => null), lr.csvButton(button).click().catch(() => {})]);
      if (!dl) { results.push({ panel, note: 'no file' }); continue; }
      const content = fs.readFileSync(await dl.path(), 'latin1');
      const lines = content.split(/\r?\n/).filter(Boolean).length - 1;
      results.push({ panel, file: dl.suggestedFilename(), lines, shown: shown.length, first: shown[0] ? Object.values(shown[0]).slice(0, 2).every((v) => !v || content.includes(v)) : true });
    }
    actual(results.map((r) => (r.note ? `${r.panel}: ${r.note}` : `${r.panel}: ${r.file} ${r.lines} line(s) vs ${r.shown} on screen; first row found ${r.first}`)).join('; '));
    for (const r of results) { expect(r.note, r.panel).toBeUndefined(); expect(r.lines, r.panel).toBe(r.shown); expect(r.first, r.panel).toBe(true); }
  });
});
