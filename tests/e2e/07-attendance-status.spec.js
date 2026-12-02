// ------------------------------------------------------------------
// E2E — Attendance › Attendance Status (ATT-P-03) and Multi Check-in (ATT-P-03-M1):
// E2E-ATT-035 … 050. Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md,
// "# Part: Attendance and Shifts" (approved 29-Nov-2026). Manual: C05_Attendance. Added, not run.
// Who: your organisation's Admin ('admin') + the Run-as employee ('employee').
// Midnight cases → crossBranchMidnight on <ENV>_EMPLOYEE_BRANCH (needs yes; zone moves in Cleanup_Pending.md).
// Optional .env (test data; case skips without): E2E_ORG_FIRST_DAY (YYYY-MM-DD, first processing day),
//   E2E_PERSONAL_WEEKEND_EMPLOYEE (employee whose own weekend differs from the branch),
//   E2E_HOLIDAY_DATE (past QA-branch holiday, YYYY-MM-DD), E2E_MISSING_PUNCH_DATE (past day showing
//   "Missing punch" for the Run-as employee, YYYY-MM-DD), E2E_ATT_MULTI_DAY (day with upload + self pairs, YYYY-MM-DD).
// ------------------------------------------------------------------
const fs = require('fs');
const {
  test, expect, expected, actual, failureType, signIn, openMenu, seeTexts, tableHeaders, tableRows,
  needsYes, startToasts, toastTexts, dialog,
} = require('../../utils/sanity');
const { CheckInPage, TodaysAttendancePage, AttendanceStatusPage } = require('../../pages/AttendancePages');
const { ApplyLeavePage, LeaveStatusPage } = require('../../pages/LeavePages');
const { pickDate, addDays, isWeekday, listFormat } = require('../../utils/datePicker');
const { crossBranchMidnight, logCleanup } = require('../../utils/timeTravel');
const { employeeFact, envKey, needEmployee } = require('../../config/environments');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)

/** The Run-as employee's name; skips the test as a test-data issue when it is missing. */
const NAME = () => needEmployee('NAME');
const BRANCH = employeeFact('BRANCH');
let TYPE = '';   // a leave type the Run-as Employee holds a balance in: the organisation's own (Test Data "Leave type", else found / created) - never a fixed name (2-Dec-2026)
useTenantLeaveTypes(test, 1, ([t]) => { TYPE = t; });
const ZONE = `moves QA branch ${BRANCH || '<ENV>_EMPLOYEE_BRANCH'} time zone so its midnight is minutes away`;

const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const pad = (n) => String(n).padStart(2, '0');
const ddmmyy = (d) => [d.getDate(), d.getMonth() + 1, d.getFullYear() % 100].map(pad).join('/');
const isoDay = (s) => { const d = new Date(`${s}T00:00:00`); d.setHours(0, 0, 0, 0); return d; };

function dataValue(key, what) {
  const v = process.env[key] || '';
  test.skip(!v, `Test data: ${what} not set (${key} in .env).`);
  return v;
}

/** Attendance Status for a range (optionally one employee): headers + all rows (cells), every page. */
async function statusTable(page, from, to, name) {
  const s = new AttendanceStatusPage(page); await s.open();
  const pickers = () => page.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ });
  await pickDate(page, pickers().nth(0), from);
  await pickDate(page, pickers().nth(1), to);
  if (name) {
    await page.getByRole('combobox').first().click();
    await page.locator('[cmdk-item]').filter({ hasText: name }).first().click();
  }
  await s.filterButton.click();
  await pause(page, 4000);
  const headers = await tableHeaders(page);
  const rows = [];
  for (let p = 0; p < 40; p++) {
    rows.push(...(await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((td) => td.innerText.replace(/\s+/g, ' ').trim())))).filter((c) => c.length > 1));
    const next = page.getByRole('button', { name: /next/i }).or(page.locator('button[aria-label*="next" i]')).first();
    if (!(await next.count()) || await next.isDisabled().catch(() => true)) break;
    await next.click(); await page.waitForTimeout(1500);
  }
  return { headers, rows };
}
const hoursOf = (headers, row) => { const i = headers.findIndex((h) => /Hours/i.test(h)); return (i >= 0 ? row[i] : row[row.length - 1]) || ''; };

/** Hours label of NAME for one day ('' when no row). */
async function labelFor(page, day) {
  const { headers, rows } = await statusTable(page, day, day, NAME()).catch(() => ({ headers: [], rows: [] }));
  const r = rows.find((x) => x.join(' ').includes(NAME()));
  return r ? hoursOf(headers, r) : '';
}

function closeDay(page, opts) {
  return crossBranchMidnight(page, { branch: BRANCH, signInAdmin: () => signIn(page, 'admin'), ...opts });
}
const branchDay = (moved) => { const l = new Date(Date.now() + moved.offset * 60_000); return new Date(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate()); };

/** Employee applies TYPE for a day; returns the toast (skips as test data when refused). */
async function applyLeave(page, day) {
  await signIn(page, 'employee');
  const apply = new ApplyLeavePage(page); await apply.open();
  await apply.chooseType(TYPE); await apply.chooseDates(day);
  await apply.reason.fill('QA Auto E2E attendance status');
  const m = await startToasts(page); await apply.submit();
  const sub = await toastTexts(page, m, 30_000, /submitted|error|already|insufficient|balance|cannot/i);
  test.skip(!/submitted/i.test(sub), `Test data: could not apply ${TYPE} for ${listFormat(day)} ("${sub}").`);
  test.info().annotations.push({ type: 'Created data', description: `${TYPE} ${listFormat(day)} for ${NAME()}` });
  return sub;
}

/** Admin runs a review action (Approve / Reject / Cancel) on NAME's leave of a day. */
async function reviewLeave(page, day, action = 'Approve') {
  await signIn(page, 'admin');
  const ls = new LeaveStatusPage(page); await ls.open(); await ls.switchToAdmin.click(); await pause(page, 2000);
  await ls.search.fill(NAME()); await ls.search.press('Enter'); await pause(page, 2500);
  await ls.row(listFormat(day), TYPE).click();
  const m = await startToasts(page);
  await dialog(page).getByRole('button', { name: new RegExp(`^\\s*${action}\\s*$`, 'i') }).first().click();
  await pause(page, 1000);
  await page.locator('[role=dialog], [role=alertdialog]').last().getByRole('button', { name: new RegExp(`^\\s*(${action}|Yes|Confirm)\\s*$`, 'i') }).last().click().catch(() => {});
  return toastTexts(page, m, 30_000, /Success|Approved|Rejected|Cancel|error|fail/i);
}

/** Unapproved rows of NAME for one day (Leave Status › Admin View, all statuses). */
async function unapprovedRows(page, day) {
  await signIn(page, 'admin');
  const ls = new LeaveStatusPage(page); await ls.open(); await ls.switchToAdmin.click(); await pause(page, 2000);
  await page.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
  await ls.search.fill(NAME()); await ls.search.press('Enter'); await pause(page, 2500);
  return (await tableRows(page)).filter((r) => /Unapproved/.test(r) && r.includes(listFormat(day)));
}

test.describe('E2E › Attendance › Attendance Status (ATT-P-03)', () => {
  test.slow();

  test('E2E-ATT-035 Page layout, empty state and date-picker rules before Filter @e2e @attendance @prod-safe', async ({ page }) => {
    expected('ⓘ "Review and upload attendance records for employees over a selected date range". "No data found!" before Filter. From*/To* "Pick a Date"; To* disabled until From is set; future dates disabled; To days before From disabled. Employee "Select". Filter disabled until both dates set — no red mark, no warning, no request. Upload Attendance visible.');
    await signIn(page, 'admin');
    await openMenu(page, 'Attendance', 'Attendance Status', '/app/attendance/status');   // 1. open
    const s = new AttendanceStatusPage(page); await s.open();
    const icon = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').first().locator('svg[class*="info" i], [class*="info" i] svg').first();
    await icon.hover().catch(() => {}); await page.waitForTimeout(800);   // 2. ⓘ
    const tip = (await page.locator('[role=tooltip], [data-radix-popper-content-wrapper]').allInnerTexts().catch(() => [])).join(' ');
    await seeTexts(page, [/No data found!/i, 'Upload Attendance', 'Pick a Date']);   // 3. table empty
    const pickers = page.getByRole('button', { name: /Pick a Date/ });
    const toDisabled = await pickers.nth(1).isDisabled().catch(() => false);   // 4. To without From
    const filterBefore = await s.filterButton.isDisabled().catch(() => false);
    await pickers.nth(0).click();                                         // 5. From: future days
    const cal = page.locator('[role=dialog]').last();
    const futureDisabled = await cal.locator(`button[aria-label*="${addDays(today(), 1).getDate()}"]`).first().isDisabled().catch(() => null);
    await page.keyboard.press('Escape');
    const from = addDays(today(), -5);
    await pickDate(page, pickers.nth(0), from);                           // 6. From, then To
    const reqs = []; page.on('request', (r) => { if (/attendance/i.test(r.url()) && r.method() !== 'GET') reqs.push(r.url()); });
    const filterFromOnly = await s.filterButton.isDisabled().catch(() => false);   // 7. Filter with only From
    await s.filterButton.click({ force: true, timeout: 3000 }).catch(() => {});
    const toOpener = page.getByRole('button', { name: /Pick a Date/ }).first();
    await toOpener.click();
    const earlier = await page.locator('[role=dialog]').last().locator('button[aria-label]').filter({ hasText: new RegExp(`^${addDays(from, -1).getDate()}$`) }).first().isDisabled().catch(() => null);
    await page.keyboard.press('Escape');
    const employee = (await page.getByRole('combobox').first().innerText().catch(() => '')).trim();
    actual(`Tooltip "${tip}"; To disabled ${toDisabled}; Filter disabled before ${filterBefore}, From only ${filterFromOnly}; tomorrow disabled ${futureDisabled}; day before From disabled ${earlier}; Employee "${employee}"; requests ${reqs.length}.`);
    expect(tip).toMatch(/Review and upload attendance records for employees over a selected date range/i);
    expect(toDisabled, 'To* disabled until From').toBe(true);
    expect(filterBefore && filterFromOnly, 'Filter disabled until both dates').toBe(true);
    expect(futureDisabled, 'future dates disabled').not.toBe(false);
    expect(earlier, 'To days before From disabled').not.toBe(false);
    expect(employee).toMatch(/Select/);
  });

  test('E2E-ATT-036 Filter a range for all employees; columns, Show, pager, Search, sorting @e2e @attendance @prod-safe', async ({ page }) => {
    expected('Rows with Date ("Tue Oct 20 2026" style), Employee ID, Employee Name, Check in, Check out, Hours; Show default 10 (record options, OI-616); footer "1 to 10 of N"; Search narrows rows; sort works.');
    await signIn(page, 'admin');
    const from = new Date(today().getFullYear(), today().getMonth() - 1, 1);
    const s = new AttendanceStatusPage(page); await s.open();
    const pk = () => page.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ });
    await pickDate(page, pk().nth(0), from); await pickDate(page, pk().nth(1), addDays(today(), -1));   // 1. range
    await s.filterButton.click(); await pause(page, 4000);         // 2. Filter
    const headers = await tableHeaders(page);                             // 3. columns
    const first = await tableRows(page);
    const show = page.locator('select').first();
    const showDefault = await show.inputValue().catch(() => '');           // 4. Show
    const showOptions = await show.locator('option').allInnerTexts().catch(() => []);
    const footer = (await page.getByText(/\d+ to \d+ of \d+/).first().innerText().catch(() => '')).trim();
    await page.getByRole('button', { name: /next/i }).first().click().catch(() => {}); await pause(page, 1500);   // 5. page
    const footer2 = (await page.getByText(/\d+ to \d+ of \d+/).first().innerText().catch(() => '')).trim();
    await page.getByPlaceholder(/Search/i).first().fill(NAME()); await pause(page, 2500);   // 6. Search
    const searched = await tableRows(page);
    await page.getByPlaceholder(/Search/i).first().fill(''); await pause(page, 2000);
    const head = page.locator('thead th').filter({ hasText: 'Employee Name' }).first();   // 7. sort
    await head.click(); await pause(page, 1500); const a = await page.locator('tbody tr td:nth-child(3)').allInnerTexts();
    await head.click(); await pause(page, 1500); const b = await page.locator('tbody tr td:nth-child(3)').allInnerTexts();
    actual(`Columns ${headers.join(' | ')}; first row ${first[0]}; Show ${showDefault} (${showOptions.join('/')}); footer ${footer} → ${footer2}; search rows ${searched.length}; sort ${a.slice(0, 2)} / ${b.slice(0, 2)}.`);
    for (const h of ['Date', 'Employee ID', 'Employee Name', 'Check in', 'Check out', 'Hours']) expect(headers.join('|').toLowerCase()).toContain(h.toLowerCase());
    expect(first[0]).toMatch(/[A-Z][a-z]{2} [A-Z][a-z]{2} \d{2} \d{4}/);
    expect(footer).toMatch(/^1 to 10 of \d+/);
    expect(searched.every((r) => r.includes(NAME())), 'Search narrows rows').toBe(true);
    expect(b, 'sort works').not.toEqual(a);
  });

  test('E2E-ATT-037 Filter one employee via the Employee dropdown @e2e @attendance @prod-safe', async ({ page }) => {
    expected('Dropdown lists all active employees including on-notice (record; US13 3.7.14 missed an on-notice employee, OI-625). Only her rows shown.');
    await signIn(page, 'admin');
    const t = new TodaysAttendancePage(page); await t.open();
    const active = await page.locator('tbody tr td:nth-child(2)').allInnerTexts();
    const s = new AttendanceStatusPage(page); await s.open();
    await page.getByRole('combobox').first().click(); await pause(page, 1000);   // 1. dropdown
    const options = (await page.locator('[cmdk-item]').allInnerTexts()).map((x) => x.trim());
    await page.keyboard.press('Escape');
    const { rows } = await statusTable(page, addDays(today(), -14), addDays(today(), -1), NAME());   // 2–3. select + Filter
    const others = rows.filter((r) => !r.join(' ').includes(NAME()));
    const missing = active.filter((a) => a && !options.some((o) => o.includes(a.trim())));
    actual(`Options ${options.length}; active on Today's page 1 missing from dropdown: ${missing.join(', ') || 'none'} (OI-625 record); rows ${rows.length}, other employees ${others.length}.`);
    expect(options.some((o) => o.includes(NAME()))).toBe(true);
    expect(others, 'only her rows').toEqual([]);
  });

  test('E2E-ATT-038 Filter returns no rows; no rows before the first processing day @e2e @attendance @negative @prod-safe', async ({ page }) => {
    expected('"No data found!". Rows exist only from the first processing day; absent days are not listed before generation.');
    const first = isoDay(dataValue('E2E_ORG_FIRST_DAY', 'the organisation\'s first processing day (YYYY-MM-DD)'));
    await signIn(page, 'admin');
    const { rows } = await statusTable(page, addDays(first, -10), addDays(first, -1));   // 1–2. range before
    const text = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').first().innerText();
    const after = await statusTable(page, first, addDays(first, 2));
    actual(`Before ${listFormat(first)}: ${rows.length} rows ("No data found!" ${/No data found!/i.test(text)}); from that day: ${after.rows.length} rows.`);
    expect(rows).toEqual([]);
    expect(text).toMatch(/No data found!/i);
    expect(after.rows.length, 'rows from the first processing day').toBeGreaterThan(0);
  });

  test('E2E-ATT-039 Hours texts: Updating, HH:MM, Missing punch, "-" @e2e @attendance', async ({ page }) => {
    needsYes('E2E-ATT-039', `branch time-zone move (midnight): ${ZONE}; ${NAME()} leaves a check-in open over the close`);
    expected('Today Updating; full pair HH:MM (sum of pairs); no-punch working day Missing punch; check-in only → Check out "-", Hours "-" (OI-601). Rows for a day appear only after that day ends.');
    test.setTimeout(60 * 60_000);
    let day; let beforeClose = '';
    const { result } = await closeDay(page, {
      before: async (moved) => {
        day = branchDay(moved);
        await signIn(page, 'employee');                                   // check-in only on the closing day
        const ci = new CheckInPage(page); await ci.open();
        if (await ci.state() !== 'active') await ci.press(ci.checkInButton);
        test.info().annotations.push({ type: 'Created data', description: `Open check-in for ${NAME()} over midnight` });
        await signIn(page, 'admin'); beforeClose = await labelFor(page, day);
      },
      check: async () => {                                                // 1. range covering the days
        await signIn(page, 'admin');
        const t = await statusTable(page, addDays(day, -10), addDays(day, 1), NAME());
        const labels = t.rows.map((r) => `${r[0]}=${hoursOf(t.headers, r)}`);
        const closed = t.rows.find((r) => r[0].includes(listFormat(day).slice(4, 10)));
        return closed && !/Updating/i.test(hoursOf(t.headers, closed)) ? { labels, closed: hoursOf(t.headers, closed), row: closed.join(' · ') } : null;
      },
    });
    actual(`Before close: "${beforeClose}"; after: ${result ? `${result.row}; labels ${result.labels.join(', ')}` : 'not closed'}.`);
    expect(result, 'day closed').toBeTruthy();
    expect(beforeClose).toMatch(/Updating/i);
    expect(result.closed, 'check-in only → "-"').toBe('-');
    expect(result.labels.join(' '), 'HH:MM and Missing punch labels seen in the range').toMatch(/\d{2}:\d{2}|Missing punch/);
  });

  test('E2E-ATT-040 Weekend text — working days fixed per branch @e2e @attendance', async ({ page }) => {
    // Read-only with existing assignments (the weekend-policy change path is not automated).
    expected('Intended (ATT-BR-023): weekend follows the branch for both employees. Currently (ATT-BR-022, E2-ATT-10): Weekend follows each employee\'s own assignment — record. No Unapproved for Weekend days.');
    const OTHER = dataValue('E2E_PERSONAL_WEEKEND_EMPLOYEE', 'employee of the QA branch with a personal weekend assignment different from the branch');
    await signIn(page, 'admin');
    const from = addDays(today(), -8); const to = addDays(today(), -1);   // 1. a week
    const a = await statusTable(page, from, to, NAME());
    const b = await statusTable(page, from, to, OTHER);
    const wk = (t) => t.rows.filter((r) => /Weekend/i.test(hoursOf(t.headers, r))).map((r) => r[0]);
    actual(`${NAME()} weekend days: ${wk(a).join(', ') || 'none'}; ${OTHER}: ${wk(b).join(', ') || 'none'}.`);
    if (JSON.stringify(wk(a)) !== JSON.stringify(wk(b))) failureType('Known defect', 'E2-ATT-10 still present (Weekend follows each employee\'s own assignment)');
    expect(wk(b), 'weekend follows the branch for both').toEqual(wk(a));
  });

  test('E2E-ATT-041 Holiday text on a company holiday @e2e @attendance @prod-safe', async ({ page }) => {
    expected('Hours Holiday (Unverified OI-617); no Unapproved record for that day.');
    const day = isoDay(dataValue('E2E_HOLIDAY_DATE', 'a past company holiday of the QA branch (YYYY-MM-DD)'));
    await signIn(page, 'admin');
    const label = await labelFor(page, day);                              // 1. range incl. holiday
    const un = await unapprovedRows(page, day);
    actual(`${listFormat(day)}: "${label}"; Unapproved ${un.length}.`);
    expect(label).toMatch(/Holiday/i);
    expect(un).toEqual([]);
  });

  test('E2E-ATT-042 Pending leave → Unapproved leave; approved → leave-type name @e2e @attendance', async ({ page }) => {
    needsYes('E2E-ATT-042', `QA writes + branch time-zone move (midnight): ${ZONE}; two Casual Leaves on the closing day's eve`);
    expected('Day A Unapproved leave; day B "Casual Leave" (leave-type name).');
    test.setTimeout(90 * 60_000);
    // A = pending, B = approved; both must be days that end at the next branch midnight → run twice is impractical,
    // so A is the closing day and B is the day before (approved backdated, read after the close).
    let A; let B;
    const { result } = await closeDay(page, {
      minMinutes: 12, maxMinutes: 30,
      before: async (moved) => {
        A = branchDay(moved); B = addDays(A, -1);
        test.skip(!isWeekday(A) || !isWeekday(B), 'Test data: the branch days are not both working days.');
        await applyLeave(page, A);                                        // 1. A pending
        await applyLeave(page, B); await reviewLeave(page, B, 'Approve'); // 2. B approved
      },
      check: async () => { await signIn(page, 'admin'); const la = await labelFor(page, A); return la && !/Updating/i.test(la) ? { la, lb: await labelFor(page, B) } : null; },   // 3. filter
    });
    actual(`Day A ${A && listFormat(A)} "${result && result.la}"; day B ${B && listFormat(B)} "${result && result.lb}".`);
    expect(result).toBeTruthy();
    expect(result.la).toMatch(/Unapproved leave/i);
    expect(result.lb).toContain(TYPE);
  });

  test('E2E-ATT-043 Approved backdated leave replaces the text at the branch\'s midnight @e2e @attendance', async ({ page }) => {
    needsYes('E2E-ATT-043', `branch time-zone move (midnight): ${ZONE}; backdated ${TYPE} on E2E_MISSING_PUNCH_DATE`);
    test.skip(envKey !== 'us13', 'US13 only: case runs on US13.');
    expected('Steps 2/4: still Missing punch. Step 5: leave-type name; the day\'s Unapproved record removed from Leave Status (WF-62).');
    test.setTimeout(60 * 60_000);
    const day = isoDay(dataValue('E2E_MISSING_PUNCH_DATE', `a past day showing "Missing punch" for ${NAME()} (YYYY-MM-DD)`));
    await signIn(page, 'admin');
    test.skip(!/Missing punch/i.test(await labelFor(page, day)), `Test data: ${listFormat(day)} does not show "Missing punch".`);
    await applyLeave(page, day);                                          // 1. apply (pending)
    await signIn(page, 'admin'); const s2 = await labelFor(page, day);    // 2. unchanged
    await reviewLeave(page, day, 'Approve');                              // 3. approve
    await signIn(page, 'admin'); const s4 = await labelFor(page, day);    // 4. before midnight
    const { result } = await closeDay(page, {                             // 5. after midnight
      check: async () => { await signIn(page, 'admin'); const l = await labelFor(page, day); return /Missing punch/i.test(l) ? null : l; },
    });
    const un = await unapprovedRows(page, day);                           // 6. Leave Status
    actual(`Step 2 "${s2}"; step 4 "${s4}"; after midnight "${result}"; Unapproved rows ${un.length}.`);
    expect(s2).toMatch(/Missing punch/i);
    expect(s4).toMatch(/Missing punch/i);
    expect(result).toContain(TYPE);
    expect(un).toEqual([]);
  });

  test('E2E-ATT-044 Cancelled / rejected leave — status re-derived @e2e @attendance @negative', async ({ page }) => {
    needsYes('E2E-ATT-044', `QA writes + branch time-zone move (midnight): ${ZONE}; ${TYPE} applied then rejected`);
    expected('Intended: text re-derived (Missing punch or punches); not stuck on Unapproved leave (OI-618) — record.');
    test.setTimeout(60 * 60_000);
    let day; let rejected = '';
    const { result } = await closeDay(page, {
      minMinutes: 10,
      before: async (moved) => {
        day = branchDay(moved);
        test.skip(!isWeekday(day), 'Test data: the branch day is a weekend.');
        await applyLeave(page, day);                                      // precondition: pending leave
        rejected = await reviewLeave(page, day, 'Reject');                // 1. reject
      },
      check: async () => { await signIn(page, 'admin'); const l = await labelFor(page, day); return l && !/Updating/i.test(l) ? l : null; },   // 2. filter
    });
    actual(`Reject "${rejected}"; label after the close "${result}" (OI-618 record).`);
    expect(result).toBeTruthy();
    expect(result, 'not stuck on Unapproved leave').not.toMatch(/Unapproved leave/i);
  });

  test('E2E-ATT-045 Status-text precedence @e2e @attendance', async ({ page }) => {
    needsYes('E2E-ATT-045', 'QA writes + branch time-zone move (midnight): leave over a weekend day and punches uploaded on a holiday');
    expected('Precedence Holiday/Weekend > leave name > punches > Missing punch, but a leave can override Weekend (Unverified OI-620) — record actual.');
    const hol = isoDay(dataValue('E2E_HOLIDAY_DATE', 'a past company holiday of the QA branch (YYYY-MM-DD)'));
    test.skip(!BRANCH, 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    let sat = addDays(today(), -7); while (sat.getDay() !== 6) sat = addDays(sat, 1);
    await applyLeave(page, sat);                                          // 1. leave covering a weekend day
    await reviewLeave(page, sat, 'Approve');
    await signIn(page, 'admin');                                          // 2. punches on a holiday
    const t = new TodaysAttendancePage(page); await t.open();
    const id = (((await t.rowOf(NAME())) || [])[0] || '').trim();
    const file = test.info().outputPath('att045.csv');
    fs.writeFileSync(file, `Date,Employee Name,Employee ID,Check-In,Check-Out\r\n${ddmmyy(hol)},${NAME()},${id},09:00:00,17:00:00\r\n`);
    await new AttendanceStatusPage(page).open();
    const up = await new AttendanceStatusPage(page).upload({ date: hol, branch: BRANCH, file });
    test.info().annotations.push({ type: 'Created data', description: `Upload on holiday ${listFormat(hol)} for ${NAME()}` });
    const ls = await labelFor(page, sat); const lh = await labelFor(page, hol);   // 3. filter (both past days)
    actual(`Weekend ${listFormat(sat)} with leave: "${ls}"; holiday ${listFormat(hol)} with punches: "${lh}" (upload "${up.toast}"); OI-620 recorded.`);
    expect(lh, 'Holiday wins over punches').toMatch(/Holiday/i);
    expect(ls, 'Weekend or leave name').toMatch(/Weekend|Leave/i);
  });

  test('E2E-ATT-046 Branch time zone conversion of displayed punch times @e2e @attendance', async ({ page }) => {
    needsYes('E2E-ATT-046', `branch time-zone move: ${ZONE}`);
    expected('Displayed times shift with the conversion; Hours (duration) unchanged. A zone code that disagrees with its offset (e.g. "BST" +06:00) must use the offset (OI-623).');
    test.setTimeout(60 * 60_000);
    const day = addDays(today(), -1);
    await signIn(page, 'admin');
    const t0 = await statusTable(page, day, day, NAME());                   // 1. note a pair
    const r0 = (t0.rows[0] || []).join(' · ');
    test.skip(!/\d{1,2}:\d{2}\s*(AM|PM)/i.test(r0), `Test data: ${NAME()} has no pair on ${listFormat(day)}.`);
    let r1 = '';
    await closeDay(page, {                                                // 2. zone moved (helper restores, 4.)
      minutes: 1,
      before: async () => { await signIn(page, 'admin'); const t1 = await statusTable(page, day, day, NAME()); r1 = (t1.rows[0] || []).join(' · '); },   // 3. re-filter
      check: async () => true,
    });
    const h0 = hoursOf(t0.headers, t0.rows[0] || []);
    actual(`Before: ${r0}; after zone move: ${r1}.`);
    expect(r1, 'times shift').not.toBe(r0);
    expect(r1, 'Hours unchanged').toContain(h0);
  });

  test('E2E-ATT-047 No punch entry/edit on the grid; missed rostered shift @e2e @attendance @prod-safe', async ({ page }) => {
    expected('No add/edit (punches only via Upload or Leave › Not a Leave → Add Attendance Record). Rostered missed day shows Missing punch (no "no-show", OI-639). No Full/Half/Absent label on the grid.');
    await signIn(page, 'admin');
    const t = await statusTable(page, addDays(today(), -14), addDays(today(), -1), NAME());   // 1–2.
    const controls = await page.locator('tbody').getByRole('button', { name: /add|edit/i }).count()
      + await page.locator('tbody input, tbody [contenteditable=true]').count();
    const labels = [...new Set(t.rows.map((r) => hoursOf(t.headers, r)))];
    actual(`Add/edit controls in rows ${controls}; labels ${labels.join(', ')}.`);
    expect(controls).toBe(0);
    expect(labels.join(' ')).not.toMatch(/no-?show|Full Day|Half Day|Absent/i);
  });

  test('E2E-ATT-048 Attendance Status not available to Employee @e2e @attendance @prod-safe', async ({ page }) => {
    expected('Not in menu; direct URL refused or no data (OI-638).');
    await signIn(page, 'employee');
    const nav = page.locator('nav, aside').first();
    await nav.getByRole('button', { name: /^\s*Attendance\s*$/i }).first().click().catch(() => {});   // 1. menu
    await page.waitForTimeout(800);
    const item = await nav.getByRole('link', { name: /Attendance Status/i }).count();
    await page.goto('/app/attendance/status', { waitUntil: 'domcontentloaded' });   // 2. URL
    await pause(page, 8000);
    const others = (await tableRows(page)).filter((r) => r.length > 3 && !r.includes(NAME()) && !/No data/i.test(r));
    actual(`Menu item ${item}; URL ${page.url()}; other employees' rows ${others.length}.`);
    expect(item).toBe(0);
    expect(others).toEqual([]);
  });
});

test.describe('E2E › Attendance › Multi Check-in (ATT-P-03-M1)', () => {
  test.slow();

  test('E2E-ATT-049 Click a Check in / Check out cell opens the read-only Multi Check-in window @e2e @attendance', async ({ page }) => {
    expected('Window shows Employee name, Employee ID and one row per pair (e.g. 09:30 AM–07:00 PM, 04:42 PM–04:43 PM) incl. uploaded and self pairs; nothing editable; close control recorded (OI-616).');
    const day = isoDay(dataValue('E2E_ATT_MULTI_DAY', `a day with an uploaded pair + a self pair for ${NAME()} (YYYY-MM-DD; e.g. the E2E-ATT-021 day)`));
    await signIn(page, 'admin');
    await statusTable(page, day, day, NAME());                              // 1. filter the day
    const row = page.locator('tbody tr').filter({ hasText: NAME() }).first();
    await row.locator('td').nth(3).click();                               // 2. Check in cell
    const win = dialog(page); await expect(win).toBeVisible({ timeout: 60_000 });
    const text = (await win.innerText()).replace(/\s+/g, ' ');
    const editable = await win.locator('input, textarea, [contenteditable=true]').count();
    const close = await win.getByRole('button').allInnerTexts();
    await page.keyboard.press('Escape'); await win.getByRole('button', { name: /close/i }).first().click().catch(() => {});   // 3. close
    await row.locator('td').nth(4).click();                               // 4. Check out cell
    const win2 = await dialog(page).isVisible().catch(() => false);
    actual(`Window: ${text.slice(0, 300)}; editable fields ${editable}; buttons ${close.join(', ') || 'icon only'} (OI-616); Check out cell opens it ${win2}.`);
    expect(text).toContain(NAME());
    expect((text.match(/\d{1,2}:\d{2}\s*(AM|PM)/gi) || []).length, 'one row per pair (≥ 2 pairs)').toBeGreaterThanOrEqual(4);
    expect(editable, 'nothing editable').toBe(0);
    expect(win2, 'Check out cell opens the window too').toBe(true);
  });

  test('E2E-ATT-050 Row without punches is not clickable @e2e @attendance @negative @prod-safe', async ({ page }) => {
    expected('Nothing opens.');
    const day = isoDay(dataValue('E2E_MISSING_PUNCH_DATE', `a past day showing "Missing punch" for ${NAME()} (YYYY-MM-DD)`));
    await signIn(page, 'admin');
    await statusTable(page, day, day, NAME());
    const row = page.locator('tbody tr').filter({ hasText: /Missing punch/i }).first();
    test.skip(!(await row.count()), `Test data: no "Missing punch" row on ${listFormat(day)}.`);
    await row.locator('td').nth(3).click().catch(() => {});               // 1. click cells
    await row.locator('td').nth(4).click().catch(() => {});
    await pause(page, 1500);
    const opened = await page.locator('[role=dialog]').count();
    actual(`Dialogs open after clicking: ${opened}.`);
    expect(opened).toBe(0);
  });
});
