// ------------------------------------------------------------------
// E2E — 09. Reports › ATS Report, Asset Report (C10 view) and the cross-report workflows WF-80 / WF-81
// (E2E-RPT-046…052), approved 29-Nov-2026.
// Source: E2E_Test_Cases_v0.1.md "# Part: Asset Management and Reports" (Reports section);
// manual C10_Reports (RPT-P-05, RPT-P-06, WF-80, WF-81). Added, not yet run.
// ATS / Asset / Employee: QA Auto organisation ('qaAdmin'). WF-80: your organisation ('admin' + the Run-as employee).
// ------------------------------------------------------------------
const fs = require('fs');
const { test, expect, expected, actual, failureType, signIn, openMenu, tableHeaders, tableRows, needsYes, dialog, choose, clickAndRead } = require('../../utils/sanity');
const { needEmployee, envKey, env } = require('../../config/environments');
const { LeaveStatusPage } = require('../../pages/LeavePages');
const { pickDate, addDays } = require('../../utils/datePicker');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const NAME = () => needEmployee('NAME', 'report rows are read for the Run-as employee');
const ATS = '/app/reports/atsreport';
const ASSET_REPORT = '/app/reports/assetreport';
const VIEW = '/app/assetmanagement/viewassets';
const CATEGORY = '/app/assetmanagement/category';
const EMPLOYEE = '/app/reports/employeereport';
const DETAILED = '/app/reports/employeereport/detailedReport';
const ATTENDANCE = '/app/reports/attendancereport';
const LEAVE = '/app/reports/leavereport';
const STATUS = '/app/attendance/status';
const EMP1 = process.env.E2E_QA_AUTO_EMPLOYEE_NAME || 'QA Auto Employee 1';

// ---------------- helpers for this file ----------------

const mainText = async (page) => (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).replace(/\s+/g, ' ');
async function rowsAsObjects(scope) {
  const headers = await scope.locator('thead th, [role=columnheader]').evaluateAll((h) => h.map((x) => x.innerText.trim()).filter(Boolean));
  const cells = await scope.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())));
  return cells.filter((c) => c.length > 1).map((c) => Object.fromEntries(headers.map((h, i) => [h, c[i] ?? ''])));
}
const col = (row, re) => { const k = Object.keys(row || {}).find((h) => re.test(h)); return k ? row[k] : undefined; };
const num = (v) => Number(String(v ?? '').replace(/[^\d.-]/g, '')) || 0;
const norm = (s) => String(s || '').replace(/[\s-]/g, '').toLowerCase();
const toMin = (t) => { const m = String(t || '').match(/(\d{1,4}):(\d{2})/); return m ? Number(m[1]) * 60 + Number(m[2]) : NaN; };
async function helpText(page) {
  await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').locator('svg.lucide-info, [class*=info i], [aria-label*=info i]').first().hover().catch(() => {});
  await page.waitForTimeout(800);
  return (await page.locator('[role=tooltip], [data-radix-popper-content-wrapper]').allInnerTexts().catch(() => [])).join(' ').replace(/\s+/g, ' ');
}
const reportMenu = async (page) => {
  const nav = page.locator('nav, aside').first();
  await nav.getByRole('button', { name: /^\s*Reports\s*$/i }).first().click().catch(() => {}); await page.waitForTimeout(800);
  return (await nav.getByRole('link').allInnerTexts()).map((t) => t.trim()).filter((t) => /Report$/.test(t));
};
const card = (page, title) => page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(title, { exact: true }).first().locator('xpath=ancestor::div[.//*[name()="svg"]][2]');
async function expanded(page, title) {
  await card(page, title).locator('button, svg').last().click().catch(() => {}); await pause(page, 3000);
  const d = dialog(page);
  const rows = await rowsAsObjects((await d.isVisible().catch(() => false)) ? d : card(page, title));
  await page.keyboard.press('Escape'); await page.waitForTimeout(800);
  return rows;
}
const monthStart = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); };

test.describe('E2E › Reports › ATS, Asset Report and cross-report flows', () => {
  test.slow();

  test('E2E-RPT-046 ATS Report menu presence and route @e2e @reports @prod-safe', async ({ page }) => {
    expected('ATS Report not in the Reports menu on the reference org (E4); whether /app/reports/atsreport opens is recorded (OI-742).');
    await signIn(page, 'qaAdmin');
    // 1. Reports menu
    const menu = await reportMenu(page);
    // 2. Direct route
    await page.goto(ATS, { waitUntil: 'domcontentloaded' }); await pause(page, 6000);
    const text = await mainText(page);
    actual(`Reports menu ${menu.join(' · ')}; ${ATS} → ${page.url()}; page shows ATS figures ${/Total Jobs|Total Applicants/i.test(text)} (OI-742: record).`);
    expect(menu).not.toContain('ATS Report');
  });

  test('E2E-RPT-047 ATS Report layout, tiles reconcile with ATS data, tabs @e2e @reports @prod-safe', async ({ page }) => {
    test.skip(envKey === 'us13', 'US3 only (and Production read-only): the ATS Report is not on US13.');
    expected('ⓘ "View applicant tracking analytics including recruitment pipeline and job performance"; tiles Total Jobs, Total Applicants, Hire, Success Rate; with no jobs / applicants / hires every figure is 0 (currently 3.2 %, +0.4 %, 2.1k — OI-736); each tab opens its view (recorded).');
    await signIn(page, 'qaAdmin');
    // Recruitment data (jobs) for the comparison
    await page.goto('/app/ats/jobs', { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
    const jobs = (await tableRows(page)).filter((r) => r && !/No data/i.test(r)).length;
    await page.goto(ATS, { waitUntil: 'domcontentloaded' }); await pause(page, 6000);
    test.skip(!/Total Jobs/i.test(await mainText(page)), 'The ATS Report route does not open on this org (E2E-RPT-046).');
    // 1. ⓘ; 2. tiles and text
    const help = await helpText(page);
    const text = await mainText(page);
    // 3. Tabs
    const tabs = {};
    for (const t of ['Overview', 'Job Analytics', 'Candidate Analytics', 'Pipeline Report', 'Application Trends']) {
      await page.getByRole('tab', { name: t }).or(page.getByRole('button', { name: t })).first().click().catch(() => {}); await pause(page, 2000);
      tabs[t] = (await mainText(page)).length;
    }
    const nonZero = (text.match(/\b\d+(\.\d+)?\s*(%|k)?/g) || []).filter((x) => num(x) !== 0 && !/20\d\d/.test(x));
    actual(`Help "${help}"; jobs in Recruitment ${jobs}; tiles text "${text.slice(0, 300)}"; non-zero figures ${nonZero.slice(0, 8).join(', ') || 'none'}; tabs opened ${Object.keys(tabs).join(', ')}.`);
    expect(help).toMatch(/View applicant tracking analytics including recruitment pipeline and job performance/i);
    for (const t of ['Total Jobs', 'Total Applicants', 'Hire', 'Success Rate']) expect(text).toContain(t);
    if (!jobs) {
      if (nonZero.length) failureType('Known defect', 'OI-736 ATS Report shows figures with no ATS data — still present');
      expect(nonZero).toEqual([]);
    }
  });

  test('E2E-RPT-048 Asset Report layout and menu position @e2e @reports @prod-safe', async ({ page }) => {
    expected('Asset Report is the 2nd Reports item; Asset Management lists only View Assets, Category, Vendors; ⓘ "View asset inventory reports and manage QR code downloads"; Asset QR section (US13); Detailed Asset Report columns Asset ID, Category, Serial No., Branch, Device Brand, Device Model, Status, Actions; Customize Table, Download Report.');
    await signIn(page, 'qaAdmin');
    // 1. Menus
    const menu = await reportMenu(page);
    const nav = page.locator('nav, aside').first();
    await nav.getByRole('button', { name: /^\s*Asset Management\s*$/i }).first().click().catch(() => {}); await page.waitForTimeout(800);
    const assetMenu = (await nav.getByRole('link').allInnerTexts()).map((t) => t.trim()).filter((t) => /^(View Assets|Category|Vendors|Asset Report|Assets)$/.test(t));
    // 2–3. Asset Report
    await openMenu(page, 'Reports', 'Asset Report', ASSET_REPORT); await pause(page, 5000);
    const help = await helpText(page);
    const text = await mainText(page);
    const headers = await tableHeaders(page);
    actual(`Reports menu ${menu.join(' · ')}; Asset Management ${assetMenu.join(' · ')}; help "${help}"; Asset QR ${/Asset QR/.test(text)}; columns ${headers.join(' | ')}; statuses ${[...new Set((await rowsAsObjects(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'))).map((r) => col(r, /^Status$/i)))].join(', ')}.`);
    expect(menu[1]).toBe('Asset Report');
    expect(assetMenu).toEqual(['View Assets', 'Category', 'Vendors']);
    expect(help).toMatch(/View asset inventory reports and manage QR code downloads/i);
    if (envKey === 'us13') expect(text).toMatch(/Asset QR/);
    for (const c of ['Asset ID', 'Category', 'Serial No.', 'Branch', 'Device Brand', 'Device Model', 'Status', 'Actions']) expect(headers).toContain(c);
    expect(text).toMatch(/Customize Table/); expect(text).toMatch(/Download Report/);
  });

  test('E2E-RPT-049 Asset Report reconciles with View Assets and Category counts @e2e @reports @prod-safe', async ({ page }) => {
    expected('Same assets and count as View Assets; per-status counts equal the Category columns; after assigning a QA asset its report row Status changes to In Use.');
    await signIn(page, 'qaAdmin');
    // 1. Report rows per status
    await openMenu(page, 'Reports', 'Asset Report', ASSET_REPORT); await pause(page, 5000);
    const report = await rowsAsObjects(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'));
    // 2. View Assets and Category page
    await openMenu(page, 'Asset Management', 'View Assets', VIEW); await pause(page, 3000);
    const assets = await rowsAsObjects(page);
    await openMenu(page, 'Asset Management', 'Category', CATEGORY); await pause(page, 3000);
    const cats = await rowsAsObjects(page);
    test.skip(!assets.length, 'Test data: no asset in the QA Auto organisation (E2E-AST-012).');
    const map = { Instock: /In[ -]?Stock/i, Assigned: /In[ -]?Use/i, Defect: /Defect/i, Repair: /Repair/i, Decomissioned: /Decomission/i, Stolen: /Stolen/i };
    const diffs = Object.entries(map).map(([c, re]) => [c, report.filter((r) => re.test(col(r, /^Status$/i) || '')).length, cats.reduce((s, r) => s + num(col(r, new RegExp(`^${c}$`, 'i'))), 0)]).filter(([, a, b]) => a !== b);
    // 3. Assign one in-stock QA asset, reload the report (QA write — never on Production)
    let after = 'not run (Production read-only)';
    if (!env.isProduction) {
      const free = assets.find((a) => /QA-AUTO-SN-/.test(col(a, /Serial/i) || '') && /In[ -]?Stock/i.test(col(a, /^Status$/i) || ''));
      test.skip(!free, 'Test data: no in-stock QA asset to assign (E2E-AST-012).');
      await openMenu(page, 'Asset Management', 'View Assets', VIEW); await pause(page, 3000);
      await page.locator('tbody tr').filter({ hasText: col(free, /Serial/i) }).first().locator('td').last().locator('button, svg').nth(1).click();
      const d = dialog(page); await pause(page, 1500);
      await choose(d, 'Status', 'Assign');
      await choose(d, 'Employee Assigned To', EMP1);
      await pickDate(page, d.getByText(/^\s*Assigned Date\s*\*?\s*$/i).first().locator('xpath=following::button[1]'), new Date());
      await clickAndRead(d, /^Update$/i);
      test.info().annotations.push({ type: 'Changed data', description: `Asset ${col(free, /Asset ID/i)} assigned to ${EMP1} (QA Auto org)` });
      await openMenu(page, 'Reports', 'Asset Report', ASSET_REPORT); await pause(page, 5000);
      after = col((await rowsAsObjects(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'))).find((r) => col(r, /Asset ID/i) === col(free, /Asset ID/i)), /^Status$/i);
    }
    actual(`Report ${report.length}, View Assets ${assets.length}; status count differences (report vs Category): ${diffs.map((x) => x.join(' ')).join('; ') || 'none'}; after assign: "${after}".`);
    expect(report.length).toBe(assets.length);
    expect(report.map((r) => col(r, /Asset ID/i)).sort()).toEqual(assets.map((a) => col(a, /Asset ID/i)).sort());
    expect(diffs).toEqual([]);
    if (!env.isProduction) expect(norm(after)).toBe('inuse');
  });

  test('E2E-RPT-050 Customize Table, Actions, Asset QR download, Download Report @e2e @reports', async ({ page }) => {
    needsYes('E2E-RPT-050', 'file downloads (asset QR image and asset report)');
    expected('Columns follow the Customize Table choice; actions recorded; QR image and report file match the table (format recorded — OI-738).');
    await signIn(page, 'qaAdmin');
    await openMenu(page, 'Reports', 'Asset Report', ASSET_REPORT); await pause(page, 5000);
    // 1. Customize Table: untick / tick each column
    const before = await tableHeaders(page);
    await page.getByRole('button', { name: /Customize Table/i }).first().click(); await pause(page, 1000);
    const boxes = page.locator('[role=dialog], [role=menu], [data-radix-popper-content-wrapper]').last().getByRole('checkbox');
    const wrong = [];
    for (let i = 0; i < await boxes.count(); i++) {
      await boxes.nth(i).click(); await page.waitForTimeout(500);
      if ((await tableHeaders(page)).length !== before.length - 1) wrong.push(i);
      await boxes.nth(i).click(); await page.waitForTimeout(500);
    }
    await page.keyboard.press('Escape');
    // 2. Actions icons: hover only (recorded)
    const icons = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').first().locator('td').last().locator('button, svg').count();
    // 3. Asset QR download
    const rows = await rowsAsObjects(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'));
    const qrSection = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText('Asset QR').first().locator('xpath=ancestor::div[2]');
    const [qr] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }).catch(() => null), qrSection.getByRole('button', { name: /Download/i }).first().click().catch(() => {})]);
    // 4. Download Report
    const [rep] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }).catch(() => null), page.getByRole('button', { name: /Download Report/i }).first().click()]);
    const content = rep ? fs.readFileSync(await rep.path(), 'latin1') : '';
    const idsFound = rows.filter((r) => content.includes(col(r, /Asset ID/i))).length;
    actual(`Columns ${before.length}; toggles not hiding exactly one column: ${wrong.join(', ') || 'none'}; action icons per row ${icons}; QR file ${qr ? qr.suggestedFilename() : 'none'}; report file ${rep ? rep.suggestedFilename() : 'none'} (${content.length} B), IDs found ${idsFound}/${rows.length} (OI-738: record format).`);
    expect(wrong).toEqual([]);
    expect(rep).toBeTruthy();
    if (/\.csv$/i.test(rep.suggestedFilename())) expect(idsFound).toBe(rows.length);
  });

  test('E2E-RPT-051 WF-80: punches + leave → Attendance Report → Leave Report, one employee end to end @e2e @reports', async ({ page }) => {
    test.skip(envKey === 'production', 'Never on Production.');
    expected('Present = punched days (short day included); Absent = no-punch working days + leave days (+ today if unpunched); Hours = sum of punches; Days on Leave = approved leave days; % = Present ÷ Working Days; the leave day appears in all leave views and Leave Balance; Attendance Status keeps its policy verdicts.');
    await signIn(page, 'admin');
    // 1. The QA events this month (the Run-as employee): attendance records and approved leave
    await page.goto(STATUS, { waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const pick = page.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ });
    await pickDate(page, pick.nth(0), monthStart()); await pickDate(page, pick.nth(1), new Date());
    await page.getByRole('combobox').first().click(); await page.locator('[cmdk-item]').filter({ hasText: NAME() }).first().click();
    await page.getByRole('button', { name: 'Filter', exact: true }).click(); await pause(page, 4000);
    const recs = await rowsAsObjects(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'));
    const punched = recs.filter((r) => toMin(col(r, /Hours/i)) > 0);
    const hours = punched.reduce((s, r) => s + toMin(col(r, /Hours/i)), 0);
    const ls = new LeaveStatusPage(page); await ls.open(); await ls.switchToAdmin.click().catch(() => {}); await pause(page, 2500);
    await ls.search.fill(NAME()).catch(() => {}); await ls.search.press('Enter').catch(() => {}); await pause(page, 3000);
    const leaveRows = (await tableRows(page)).filter((r) => r.includes(NAME()) && /Approved/.test(r));
    const leaveDates = leaveRows.map((r) => (r.match(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \w{3} \d{2} \d{4}\b/) || [])[0]).filter(Boolean).map((d) => new Date(d)).filter((d) => d >= monthStart() && d <= new Date());
    test.skip(punched.length < 3 || !leaveDates.length, `Test data: ${NAME()} needs ≥3 punched days and 1 approved QA leave day this month (made by E2E-RPT-028 / 032 and Attendance cases).`);
    // 2. Attendance Report Monthly + Summary
    await openMenu(page, 'Reports', 'Attendance Report', ATTENDANCE); await pause(page, 5000);
    const m = (await expanded(page, 'Monthly Attendance')).find((r) => Object.values(r).join(' ').includes(NAME()));
    const s = (await expanded(page, 'Attendance Summary')).find((r) => Object.values(r).join(' ').includes(NAME()));
    // 3. Leave Report: matrix and Daily Leave Status on the leave day
    await openMenu(page, 'Reports', 'Leave Report', LEAVE); await pause(page, 5000);
    const matrixHasName = (await mainText(page)).includes(NAME());
    actual(`Status: punched ${punched.length}, hours ${Math.floor(hours / 60)}:${String(hours % 60).padStart(2, '0')}; leave days ${leaveDates.map((d) => d.toDateString()).join(', ')}; Monthly ${m ? Object.values(m).join(' · ') : 'none'}; Summary ${s ? Object.values(s).join(' · ') : 'none'}; Leave Report matrix lists ${NAME()} ${matrixHasName}.`);
    expect(num(col(s, /Days Present/i))).toBe(punched.length);
    expect(toMin(col(m, /Hours Worked/i))).toBe(hours);
    expect(num(col(m, /Days on Leave/i))).toBe(leaveDates.length);
    expect(num(col(s, /Absent/i))).toBeGreaterThanOrEqual(leaveDates.length);
    const pct = Math.round((num(col(s, /Days Present/i)) / num(col(s, /Total Working Days/i))) * 10000) / 100;
    expect(Math.abs(pct - num(col(s, /%/)))).toBeLessThanOrEqual(0.01);
    expect(matrixHasName).toBe(true);
  });

  test('E2E-RPT-052 WF-81: Employee Report → Detailed report → Customize Table → reconcile @e2e @reports @prod-safe', async ({ page }) => {
    expected('All employees, 10 per page, chosen columns (Date of Joining, Job Type) shown; 10 sampled rows equal the profiles.');
    await signIn(page, 'qaAdmin');
    // 1. Employee Report; 2. header icon
    await openMenu(page, 'Reports', 'Employee Report', EMPLOYEE); await pause(page, 5000);
    await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText('Employee Report Preview').first().locator('xpath=following::*[self::button or name()="svg"][1]').click().catch(() => page.goto(DETAILED));
    await pause(page, 5000);
    // 3. Customize Table: add Date of Joining, Job Type
    await page.getByRole('button', { name: /Customize Table/i }).first().click(); await pause(page, 1000);
    const panel = page.locator('[role=dialog], [role=menu], [data-radix-popper-content-wrapper]').last();
    const added = [];
    for (const o of ['Date of Joining', 'Job Type']) {
      if ((await tableHeaders(page)).includes(o)) continue;
      await panel.getByText(new RegExp(`^\\s*${o}\\s*$`)).first().click().catch(() => {}); added.push(o); await page.waitForTimeout(600);
    }
    await page.keyboard.press('Escape');
    const headers = await tableHeaders(page);
    // 4. Page through; compare up to 10 rows with the Employee lists
    const rows = [];
    let pages = 0;
    for (let guard = 0; guard < 100; guard++) {
      const pageRows = await rowsAsObjects(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))')); rows.push(...pageRows); pages += 1;
      if (pageRows.length > 10) break;
      const next = page.getByRole('button', { name: /next|›|>/i }).last();
      if (!(await next.isEnabled().catch(() => false))) break;
      await next.click(); await page.waitForTimeout(2000);
    }
    const lists = [];
    for (const url of ['/app/employeeprofile/activeemployee', '/app/employeeprofile/exemployee']) { await page.goto(url, { waitUntil: 'domcontentloaded' }); await pause(page, 5000); lists.push(...(await rowsAsObjects(page)).map((r) => Object.values(r).join(' '))); }
    const sample = rows.slice(0, 10);
    const mismatched = sample.filter((r) => !lists.some((l) => l.includes(col(r, /^ID$|Employee ID/i)) && l.includes(col(r, /Name/i))));
    actual(`Added columns ${added.join(', ') || 'already shown'}; headers ${headers.join(' | ')}; ${rows.length} rows over ${pages} page(s); sampled rows not matching the Employee lists: ${mismatched.length}.`);
    for (const c of ['Date of Joining', 'Job Type']) expect(headers).toContain(c);
    expect(rows.length).toBeGreaterThan(0);
    expect(Math.ceil(rows.length / 10)).toBe(pages);
    expect(mismatched).toEqual([]);
    if (added.length) test.info().annotations.push({ type: 'Note', description: `Customize Table choice changed (${added.join(', ')}) — persistence is OI-727; untick to restore if it persisted.` });
  });
});
