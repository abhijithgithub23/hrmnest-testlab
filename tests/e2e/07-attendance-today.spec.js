// ------------------------------------------------------------------
// E2E — Attendance › Today's Attendance (ATT-P-02): E2E-ATT-026 … 034.
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md, "# Part: Attendance and Shifts"
// (approved 29-Nov-2026). Manual: C05_Attendance. Added, not run.
// Who: your organisation's Admin ('admin') + the Run-as employee ('employee'). Writes = the Run-as employee's own punches / uploads.
// ------------------------------------------------------------------
const fs = require('fs');
const { test, expect, expected, actual, failureType, signIn, openMenu, seeTexts, tableHeaders, tableRows } = require('../../utils/sanity');
const { CheckInPage, TodaysAttendancePage, AttendanceStatusPage } = require('../../pages/AttendancePages');
const { listFormat } = require('../../utils/datePicker');
const { employeeFact, needEmployee } = require('../../config/environments');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

/** The Run-as employee's name; skips the test as a test-data issue when it is missing. */
const NAME = () => needEmployee('NAME');
const BRANCH = employeeFact('BRANCH');

const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const pad = (n) => String(n).padStart(2, '0');
const ddmmyy = (d) => [d.getDate(), d.getMonth() + 1, d.getFullYear() % 100].map(pad).join('/');

/** Hovers the ⓘ next to the title and returns the tooltip text. */
async function infoTip(page) {
  const icon = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').first().locator('svg[class*="info" i], [class*="info" i] svg, [aria-label*="info" i]').first();
  await icon.hover().catch(() => {});
  await page.waitForTimeout(800);
  return (await page.locator('[role=tooltip], [data-radix-popper-content-wrapper]').allInnerTexts().catch(() => [])).join(' ').replace(/\s+/g, ' ');
}

/** Pager text such as "1 to 8 of 8". */
const pager = async (page) => (await page.getByText(/\d+ to \d+ of \d+/).first().innerText().catch(() => '')).trim();

/** One self pair (≈ 1 min) for the employee. */
async function selfPair(page) {
  await signIn(page, 'employee');
  const ci = new CheckInPage(page); await ci.open();
  if (await ci.state() === 'active') { await ci.press(ci.checkOutButton); await ci.open(); }
  const a = await ci.press(ci.checkInButton);
  if (/too early/i.test(a.serverMessage)) test.skip(true, `Test data: outside the check-in window (${a.serverMessage}).`);
  await page.waitForTimeout(62_000); await ci.open();
  await ci.press(ci.checkOutButton);
  test.info().annotations.push({ type: 'Created data', description: `Check-in/out pair for ${NAME()}` });
}

test.describe('E2E › Attendance › Today\'s Attendance (ATT-P-02)', () => {
  test.slow();

  test('E2E-ATT-026 Page before anyone checks in today @e2e @attendance @prod-safe', async ({ page }) => {
    expected('Title Today\'s Attendance; ⓘ "View real-time check-in and check-out status of all employees for today". "Total Checked In: 0"; every active employee listed with "-" in Check in, Check out, Hours; columns Employee ID, Employee Name, Check in, Check out, Hours; footer e.g. "1 to 8 of 8"; Refresh icon present.');
    await signIn(page, 'admin');
    await openMenu(page, 'Attendance', "Today's Attendance", '/app/attendance/today');   // 1. open
    const t = new TodaysAttendancePage(page); await t.open();
    const total = await t.totalCheckedIn();
    test.skip(total !== 0, `Test data: ${total} employee(s) already checked in today (case needs early in the day).`);
    const tip = await infoTip(page);                                      // 2. ⓘ
    const headers = await tableHeaders(page);                             // 3. counter, columns, pager
    const rows = await tableRows(page);
    const withPunch = rows.filter((r) => /\d{1,2}:\d{2}/.test(r));
    const refresh = await page.locator('svg[class*="refresh" i], button[aria-label*="refresh" i], [class*="refresh" i]').count();
    actual(`Tooltip "${tip}"; total ${total}; columns ${headers.join(' | ')}; rows ${rows.length} (${withPunch.length} with a time); pager "${await pager(page)}"; refresh icons ${refresh}.`);
    await seeTexts(page, ["Today's Attendance", /Total Checked In/i]);
    expect(tip).toMatch(/View real-time check-in and check-out status of all employees for today/i);
    for (const h of ['Employee ID', 'Employee Name', 'Check in', 'Check out', 'Hours']) expect(headers.join('|').toLowerCase()).toContain(h.toLowerCase());
    expect(rows.length, 'employees listed').toBeGreaterThan(0);
    expect(withPunch, 'every row shows "-"').toEqual([]);
    expect(await pager(page)).toMatch(/\d+ to \d+ of \d+/);
    expect(refresh, 'Refresh icon').toBeGreaterThan(0);
  });

  test('E2E-ATT-027 Total Checked In counts employees who already checked out @e2e @attendance', async ({ page }) => {
    expected('Counter = 1 (includes the checked-out employee); her row shows first check-in, last check-out and Hours HH:MM.');
    await signIn(page, 'employee');
    const ci = new CheckInPage(page); await ci.open();
    if (!/Completed/.test(await ci.historyText())) await selfPair(page);  // precondition E2E-ATT-007
    await signIn(page, 'admin');
    const t = new TodaysAttendancePage(page); await t.open();             // 1. open
    await page.locator('svg[class*="refresh" i], button[aria-label*="refresh" i], [class*="refresh" i]').first().click().catch(() => {});   // 2. Refresh
    await pause(page, 3000);
    const total = await t.totalCheckedIn();
    const row = ((await t.rowOf(NAME())) || []).join(' · ');
    actual(`Total Checked In ${total}; ${NAME()}: ${row || 'not found'}.`);
    expect(total, 'checked-out employee counted').toBeGreaterThanOrEqual(1);
    expect(row).toMatch(/\d{1,2}:\d{2}\s*(AM|PM).*\d{1,2}:\d{2}\s*(AM|PM)/i);
    expect(row, 'Hours HH:MM').toMatch(/\b\d{2}:\d{2}\s*$/);
  });

  test('E2E-ATT-028 Listed population = enabled + on-notice; locked/disabled excluded @e2e @attendance @prod-safe', async ({ page }) => {
    expected('Enabled and on-notice employees listed; locked and disabled not listed. A nameless record is labelled "user".');
    await signIn(page, 'admin');
    await openMenu(page, null, 'Employee', '/app/employee');              // 1. Employee Management statuses
    await pause(page, 3000);
    const emps = [];
    for (let p = 0; p < 20; p++) {
      emps.push(...await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => r.innerText.replace(/\s+/g, ' ').trim())));
      const next = page.getByRole('button', { name: /next/i }).first();
      if (!(await next.count()) || await next.isDisabled().catch(() => true)) break;
      await next.click(); await page.waitForTimeout(1500);
    }
    const t = new TodaysAttendancePage(page); await t.open();             // 2. Today's rows
    const listed = [];
    for (let p = 0; p < 20; p++) {
      listed.push(...await tableRows(page));
      const next = page.getByRole('button', { name: /next/i }).first();
      if (!(await next.count()) || await next.isDisabled().catch(() => true)) break;
      await next.click(); await page.waitForTimeout(1500);
    }
    const excluded = emps.filter((e) => /Disabled|Locked/i.test(e));
    const shownExcluded = excluded.filter((e) => listed.some((l) => l.includes(e.split(' ').slice(0, 2).join(' '))));
    actual(`Employees ${emps.length} (disabled/locked ${excluded.length}); Today's rows ${listed.length}; disabled/locked shown: ${shownExcluded.join(' || ') || 'none'}; "user" rows ${listed.filter((l) => /\buser\b/.test(l)).length}.`);
    expect(listed.length, 'enabled employees listed').toBeGreaterThan(0);
    expect(shownExcluded, 'locked / disabled not listed').toEqual([]);
  });

  test('E2E-ATT-029 Rows sorted by Employee ID; sortable headers @e2e @attendance @prod-safe', async ({ page }) => {
    expected('Default order by Employee ID (intended; currently a checked-in employee can appear on the last page, E2-ATT-01). Header clicks sort asc/desc.');
    await signIn(page, 'admin');
    const t = new TodaysAttendancePage(page); await t.open();             // 1. open
    const ids = async () => page.locator('tbody tr td:first-child').allInnerTexts();
    const first = await ids();                                            // 2. default order
    const sorted = [...first].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const head = (n) => page.locator('thead th, [role=columnheader]').filter({ hasText: n }).first();
    await head('Employee ID').click(); await pause(page, 1500); const idAsc = await ids();   // 3. Employee ID twice
    await head('Employee ID').click(); await pause(page, 1500); const idDesc = await ids();
    await head('Employee Name').click(); await pause(page, 1500);                           // 4. Name twice
    const names1 = await page.locator('tbody tr td:nth-child(2)').allInnerTexts();
    await head('Employee Name').click(); await pause(page, 1500);
    const names2 = await page.locator('tbody tr td:nth-child(2)').allInnerTexts();
    actual(`Default IDs ${first.join(', ')}; ID clicks ${idAsc.join(', ')} / ${idDesc.join(', ')}; Name clicks ${names1.join(', ')} / ${names2.join(', ')}.`);
    if (JSON.stringify(first) !== JSON.stringify(sorted)) failureType('Known defect', 'E2-ATT-01 still present (default order not by Employee ID)');
    expect(first, 'default order by Employee ID').toEqual(sorted);
    expect(idDesc, 'header click reverses').not.toEqual(idAsc);
    expect(names2, 'name header sorts both ways').not.toEqual(names1);
  });

  test('E2E-ATT-030 Pagination of 10 rows and Refresh @e2e @attendance @prod-safe', async ({ page }) => {
    expected('10 rows per page; footer "1 to 10 of N"; paging works; Refresh reloads with no message; no page-size selector (OI-615 — record if one exists).');
    await signIn(page, 'admin');
    const t = new TodaysAttendancePage(page); await t.open();
    const p1 = await pager(page);                                         // 1. footer
    const n = Number((p1.match(/of (\d+)/) || [0, 0])[1]);
    test.skip(n <= 10, `Test data: only ${n} active employees (needs > 10).`);
    const rows1 = (await tableRows(page)).length;
    await page.getByRole('button', { name: /next/i }).first().click(); await pause(page, 1500);   // 2. next page
    const p2 = await pager(page);
    const sizeSelect = await page.locator('select, [role=combobox]').filter({ hasText: /^\s*(10|20|50)\s*$/ }).count();
    const mark = Date.now();
    await page.locator('svg[class*="refresh" i], button[aria-label*="refresh" i], [class*="refresh" i]').first().click();   // 3. Refresh
    await pause(page, 3000);
    const msg = await page.locator('.rnc__notification-item').count();
    actual(`Page 1 "${p1}" (${rows1} rows); next "${p2}"; page-size selectors ${sizeSelect} (OI-615); messages after Refresh ${msg} (${Date.now() - mark} ms).`);
    expect(rows1).toBe(10);
    expect(p1).toMatch(/^1 to 10 of \d+/);
    expect(p2).toMatch(/^11 to \d+ of \d+/);
    expect(msg, 'Refresh shows no message').toBe(0);
  });

  test('E2E-ATT-031 "+1" for further pairs and expansion shows every pair @e2e @attendance', async ({ page }) => {
    expected('"+1" under Check in and Check out; expansion lists every pair; Hours = sum HH:MM.');
    await signIn(page, 'admin');
    const t = new TodaysAttendancePage(page); await t.open();
    let cells = await t.rowOf(NAME());
    if (!cells || !/\+\s*\d/.test(cells.join(' '))) { await selfPair(page); await selfPair(page); await signIn(page, 'admin'); await t.open(); cells = await t.rowOf(NAME()); }
    const row = page.locator('tbody tr').filter({ hasText: NAME() }).first();   // 1. her row
    await row.getByText(/\+\s*\d/).first().click();                        // 2. expand "+1"
    await pause(page, 1500);
    const shown = (await page.locator('[role=dialog], [role=tooltip], [data-radix-popper-content-wrapper]').last().innerText().catch(() => '')).replace(/\s+/g, ' ')
      || (await row.innerText()).replace(/\s+/g, ' ');
    const pairs = (shown.match(/\d{1,2}:\d{2}\s*(AM|PM)/gi) || []).length;
    actual(`Row ${(cells || []).join(' · ')}; expansion: ${shown.slice(0, 300)} (${pairs} times).`);
    expect((cells || []).join(' ')).toMatch(/\+\s*\d/);
    expect(pairs, 'every pair listed (≥ 2 pairs = ≥ 4 times)').toBeGreaterThanOrEqual(4);
  });

  test('E2E-ATT-032 Uploaded pairs for today appear on next load, same as Attendance Status @e2e @attendance', async ({ page }) => {
    expected('Uploaded pair listed and counted in Total Checked In; values identical on both pages (intended; currently US13 3.7.14: row stored but 0 checked in, E2-ATT-02).');
    test.skip(!BRANCH, 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await signIn(page, 'employee');
    const ci = new CheckInPage(page); await ci.open();
    test.skip(await ci.state() === 'active', `Test data: ${NAME()} has an open session.`);
    await signIn(page, 'admin');
    const t = new TodaysAttendancePage(page); await t.open();
    const id = (((await t.rowOf(NAME())) || [])[0] || '').trim();
    test.skip(!id, `Test data: ${NAME()} not found on Today's Attendance.`);
    const file = test.info().outputPath('att032.csv');                     // precondition: today-dated upload
    fs.writeFileSync(file, `Date,Employee Name,Employee ID,Check-In,Check-Out\r\n${ddmmyy(today())},${NAME()},${id},06:00:00,06:30:00\r\n`);
    const s = new AttendanceStatusPage(page); await s.open();
    const up = await s.upload({ date: today(), branch: BRANCH, file });
    test.info().annotations.push({ type: 'Created data', description: `Upload ${listFormat(today())} 06:00–06:30 for ${NAME()}` });
    await t.open();                                                       // 1. reload Today's
    const total = await t.totalCheckedIn();
    const row = ((await t.rowOf(NAME())) || []).join(' · ');
    const st = await new AttendanceStatusPage(page).open().then(() => new AttendanceStatusPage(page).filter(today(), NAME()));   // 2. Status today
    actual(`Upload "${up.toast}"; Today's total ${total}, row ${row}; Status ${st.join(' || ')}.`);
    if (total === 0 && /06:00/.test(st.join(' '))) failureType('Known defect', 'E2-ATT-02 still present (row stored but 0 checked in)');
    expect(row).toMatch(/06:00\s*AM/i);
    expect(total, 'counted in Total Checked In').toBeGreaterThanOrEqual(1);
    expect(st.join(' ')).toMatch(/06:00\s*AM/i);
  });

  test('E2E-ATT-033 Non-admin role sees only own attendance; Employee has no menu item @e2e @attendance @prod-safe', async ({ page }) => {
    expected('No menu item. Direct URL: only own row (intended, OI-612) or access refused — must never show other employees.');
    await signIn(page, 'employee');
    const nav = page.locator('nav, aside').first();
    await nav.getByRole('button', { name: /^\s*Attendance\s*$/i }).first().click().catch(() => {});   // 1. menu
    await page.waitForTimeout(800);
    const item = await nav.getByRole('link', { name: /Today.s Attendance/i }).count();
    await page.goto('/app/attendance/today', { waitUntil: 'domcontentloaded' });   // 2. direct URL
    await pause(page, 8000);
    const rows = await tableRows(page);
    const others = rows.filter((r) => r.length > 3 && !r.includes(NAME()) && /\w/.test(r) && !/No data/i.test(r));
    actual(`Menu item ${item}; URL ${page.url()}; rows ${rows.length}; other employees ${others.length}.`);
    expect(item, 'no menu item').toBe(0);
    expect(others, 'never other employees').toEqual([]);
  });

  test('E2E-ATT-034 Page shows today\'s data, not the previous day\'s @e2e @attendance @negative @prod-safe', async ({ page }) => {
    expected('Yesterday\'s punches not shown; counter reset to 0 (OI-614).');
    const h = new Date().getHours();
    test.skip(h >= 2, 'Test data: run just after the branch\'s midnight (00:00–02:00 local).');
    await signIn(page, 'admin');
    const t = new TodaysAttendancePage(page); await t.open();             // 1. after midnight
    const total = await t.totalCheckedIn();
    const rows = (await tableRows(page)).filter((r) => /\d{1,2}:\d{2}\s*(AM|PM)/i.test(r));
    actual(`Total ${total}; rows with a time ${rows.length}: ${rows.slice(0, 3).join(' || ')}.`);
    expect(total, 'counter reset').toBe(0);
    expect(rows, 'yesterday\'s punches not shown').toEqual([]);
  });
});
