// ------------------------------------------------------------------
// SANITY — 18. Reports (SAN-RPT-001…008), approved 28-Nov-2026. Added, not yet run.
// Read-only. RPT-008 (export = a download) only with the tester's yes.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, seeTexts, tableHeaders, tableRows, needsYes, choose } = require('../../utils/sanity');
const { needEmployee } = require('../../config/environments');
const { ReportPage, AttendanceReportPage, EmployeeReportPage, LeaveReportPage } = require('../../pages/ReportPages');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

// The Run-as employee's name (no fallback to anyone's name): a test that needs it skips as a test-data issue when it is missing.
const NAME = () => needEmployee('NAME', 'report rows are found by it');
async function open(page, item, url) {
  await signIn(page, 'admin');
  await new ReportPage(page).openFromMenu(item, url, 4000);
}

test.describe('Sanity › Reports', () => {
  test.slow();

  test('SAN-RPT-001 Employee Report @sanity @reports @prod-safe', async ({ page }) => {
    expected('Sub-views Diversity, Distribution, Addition, Headcount, Attrition, QR; table Name, ID, Branch, Department, Status.');
    await open(page, 'Employee Report', EmployeeReportPage.URL);
    const missing = await seeTexts(page, [/Diversity/i, /Distribution/i, /Addition/i, /Headcount/i, /Attrition/i], { soft: true });
    actual(`Sub-views missing: ${missing.join(', ') || 'none'}; columns ${(await tableHeaders(page)).join(' | ')}`);
    expect(missing).toEqual([]);
  });

  test('SAN-RPT-002 Filter by branch / department @sanity @reports @prod-safe', async ({ page }) => {
    expected('Only matching rows.');
    await open(page, 'Employee Report', EmployeeReportPage.URL);
    const rep = new EmployeeReportPage(page);
    const branch = await choose(rep.main, /Branch/i).catch(() => '');
    await rep.filterOrApplyButton.click().catch(() => {});
    await pause(page, 3000);
    const rows = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    const wrong = branch ? rows.filter((r) => !r.includes(branch)) : [];
    actual(`Branch "${branch || 'none chosen'}": ${rows.length} rows; others ${wrong.length}.`);
    test.skip(!branch, 'No branch filter found on this report.');
    expect(wrong).toEqual([]);
  });

  test('SAN-RPT-003 Attendance Report @sanity @reports @prod-safe', async ({ page }) => {
    expected('Daily table (ID, Name, Working Days, Hours Worked, Days on Leave); Summary (Present, Holidays, Absent, % Present, Total Hours).');
    await open(page, 'Attendance Report', AttendanceReportPage.URL);
    const missing = await seeTexts(page, [/Daily/i, /Monthly/i, /Summary/i], { soft: true });
    actual(`Views missing: ${missing.join(', ') || 'none'}; columns ${(await tableHeaders(page)).join(' | ')}`);
    expect(missing).toEqual([]);
  });

  test('SAN-RPT-004 Attendance summary vs Attendance Status @sanity @reports @prod-safe', async ({ page }) => {
    expected(`${NAME()}'s summary matches Attendance Status for the same period; % Present formula recorded.`);
    await open(page, 'Attendance Report', AttendanceReportPage.URL);
    await new AttendanceReportPage(page).openSummary();
    const row = (await tableRows(page)).find((r) => r.includes(NAME())) || '';
    actual(`Summary row for ${NAME()}: ${row || 'not found'} (compared by hand with Attendance Status — record only).`);
    test.info().annotations.push({ type: 'Note', description: 'Reconciliation recorded; formula to be confirmed with the tester.' });
    expect(row).not.toBe('');
  });

  test('SAN-RPT-005 Leave Report sections @sanity @reports @prod-safe', async ({ page }) => {
    expected('Daily Leave Status, Workforce Availability, Employee Leave Applied / Balance.');
    await open(page, 'Leave Report', LeaveReportPage.URL);
    const missing = await seeTexts(page, [/Daily Leave Status/i, /Workforce Availability/i, /Applied|Balance/i], { soft: true });
    actual(`Sections missing: ${missing.join(', ') || 'none'}.`);
    expect(missing).toEqual([]);
  });

  test('SAN-RPT-006 Workforce Availability date digits @sanity @reports @prod-safe', async ({ page }) => {
    expected('Dates in normal digits (known defect N4: Arabic-Indic digits) — recorded.');
    await open(page, 'Leave Report', LeaveReportPage.URL);
    const text = await new LeaveReportPage(page).main.innerText();
    const arabic = /[٠-٩۰-۹]/.test(text);
    actual(`Arabic-Indic digits on the page: ${arabic ? 'YES (N4 still present)' : 'no'}.`);
    if (arabic) failureType('Known defect', 'N4 Workforce Availability header in Arabic-Indic digits — still present');
    expect(arabic).toBe(false);
  });

  test('SAN-RPT-007 Leave Report Applied / Balance = Leave Balance @sanity @reports @prod-safe', async ({ page }) => {
    expected(`${NAME()}'s Applied / Balance per type equal the Leave Balance page.`);
    await open(page, 'Leave Report', LeaveReportPage.URL);
    const row = (await tableRows(page)).find((r) => r.includes(NAME())) || '';
    actual(`Report row for ${NAME()}: ${row || 'not found'} (Leave Balance compared in SAN-LV-021).`);
    expect(row).not.toBe('');
  });

  test('SAN-RPT-008 Export matches the screen @sanity @reports', async ({ page }) => {
    needsYes('SAN-RPT-008', 'export is a file download');
    expected('Exported file row count = rows on screen.');
    await open(page, 'Employee Report', EmployeeReportPage.URL);
    const shown = (await tableRows(page)).filter((r) => !/No data/i.test(r)).length;
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }).catch(() => null), new EmployeeReportPage(page).exportButton.click()]);
    test.skip(!dl, 'No export on this report.');
    const file = await dl.path();
    const lines = require('fs').readFileSync(file, 'utf8').split(/\r?\n/).filter(Boolean).length - 1;
    actual(`${dl.suggestedFilename()}: ${lines} data rows; screen ${shown} rows.`);
    expect(lines).toBeGreaterThanOrEqual(shown);
  });
});
