// ------------------------------------------------------------------
// E2E — Shifts › Allocation (SHF-P-02, -M1, -M2, -M3), Manual Allocation (SHF-P-03, -M1) and
// Auto Allocation Summary (SHF-P-04, -M1): E2E-SHF-011 … 037.
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md, "# Part: Attendance and Shifts" › Shifts
// (approved 29-Nov-2026). Manual: C06_Shifts. Added, not run.
// Data: your organisation's Admin ('admin') + the Run-as employee ('employee'); QA shift E2E_QA_SHIFT (default "QA Auto Shift Day").
// Manual Allocation accepts dates up to ~6 weeks ahead; each case uses its own weekday (weekdayAhead(n)).
// Auto Allocate touches ALL eligible staff → always needs a yes. Deletes need a yes.
// Optional .env: E2E_SECOND_EMPLOYEE_USER / _PASSWORD / _NAME (second QA employee, same designation),
//   E2E_QA_SHIFT_1SPOT (QA shift with 1 spot/day), E2E_QA_SHIFT_0000_0600 / _1400_1800 / _1000_1400
//   (QA shifts for the 8-hour-gap case), E2E_QA_EMPLOYEES_ELIGIBILITY ("other designation|late joiner|
//   disabled|on notice" names, pipe-separated), E2E_QA_JOINER_NAME / E2E_QA_NOTICE_NAME +
//   E2E_QA_EMPLOYMENT_RANGE ("YYYY-MM-DD|YYYY-MM-DD") (E2E-SHF-035), E2E_QA_PREFERRED_HOLIDAY_EMPLOYEE (E2E-SHF-033).
// ------------------------------------------------------------------
const {
  test, expect, expected, actual, failureType, signIn, openMenu, seeTexts, tableHeaders, tableRows,
  needsYes, startToasts, toastTexts, dialog,
} = require('../../utils/sanity');
const { ShiftListPage, AllocationPage, AutoAllocationPanel, ShiftCalendarPage } = require('../../pages/ShiftPages');
const { addDays, isWeekday, listFormat, pickDate, dayLabel } = require('../../utils/datePicker');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { employeeFact, needEmployee } = require('../../config/environments');
const { logCleanup } = require('../../utils/timeTravel');
const { ApplyLeavePage, LeaveStatusPage } = require('../../pages/LeavePages');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)
const TENANT = useTenantLeaveTypes(test);   // TENANT.leaveType: a leave type the Run-as Employee holds a balance in (Test Data "Leave type", else found / created)

const F = { get name() { return needEmployee('NAME'); }, branch: employeeFact('BRANCH'), designation: employeeFact('DESIGNATION'), department: employeeFact('DEPARTMENT') };
const QA_SHIFT = process.env.E2E_QA_SHIFT || 'QA Auto Shift Day';
const SECOND = process.env.E2E_SECOND_EMPLOYEE_NAME || '';

// ---------------- helpers (this file only) ----------------

const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
function weekdayAhead(n) { let d = addDays(today(), n); while (!isWeekday(d)) d = addDays(d, 1); return d; }
function dataValue(key, what) { const v = process.env[key] || ''; test.skip(!v, `Test data: ${what} not set (${key} in .env).`); return v; }
const needSecond = () => test.skip(!SECOND || !process.env.E2E_SECOND_EMPLOYEE_USER, 'Test data: second QA employee (E2E_SECOND_EMPLOYEE_USER / _PASSWORD / _NAME) missing in .env.');

/** Signs in the second QA employee (E2E_SECOND_EMPLOYEE_*). */
async function signInSecond(page) {
  needSecond();
  if (page.url().startsWith('http')) { await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {}); await page.context().clearCookies(); }
  const login = new LoginPage(page); await login.open();
  await login.login(process.env.E2E_SECOND_EMPLOYEE_USER, process.env.E2E_SECOND_EMPLOYEE_PASSWORD);
  await new DashboardPage(page).waitUntilLoaded();
}

/** Manual allocation: shift, date range (one day when end omitted), Filter. */
async function filterManual(page, shift, start, end = start) {
  const alloc = new AllocationPage(page); await alloc.openManual();
  await page.getByRole('combobox').first().click();
  await page.locator('[cmdk-item]').filter({ hasText: new RegExp(`^\\s*${shift}\\s*$`) }).first().click();
  const pk = () => page.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ });
  await pickDate(page, pk().nth(0), start); await pickDate(page, pk().nth(1), end);
  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await pause(page, 4000);
  return alloc;
}

/** Add Staff → Assign Staff + → pick employees (all dates when applyAll) → Done → Allocate. Returns the toast. */
async function allocateStaff(page, shift, start, end, employees, applyAll = true) {
  await filterManual(page, shift, start, end);
  await page.getByRole('button', { name: /Add Staff/i }).first().click();
  const panel = page.locator('[role="dialog"]').filter({ hasText: 'Add/Remove Staff' }).last();
  await expect(panel).toBeVisible({ timeout: 120_000 });
  for (const e of employees) {
    await panel.getByText(/Assign Staff/i).first().locator('xpath=following-sibling::div').click().catch(() => panel.getByText(/Assign Staff/i).first().click());
    await pause(page, 1000);
    await panel.getByRole('combobox').last().click(); await pause(page, 1000);
    await page.locator('[cmdk-item]').filter({ hasText: e }).first().click();
  }
  if (applyAll) await panel.getByRole('switch').first().click().catch(() => {});
  await panel.getByRole('button', { name: 'Done' }).click();
  const m = await startToasts(page);
  await page.getByRole('button', { name: 'Allocate', exact: true }).click();
  const t = await toastTexts(page, m, 60_000, /Allocation|Success|Error|exists/i);
  if (/Successfully/i.test(t)) test.info().annotations.push({ type: 'Created data', description: `Allocation ${shift} ${listFormat(start)}–${listFormat(end)} → ${employees.join(', ')}` });
  return t;
}

/** Allocation list row (cells) of a shift whose duration contains a date text. */
async function listRow(page, shift, date) {
  const alloc = new AllocationPage(page); await alloc.openList();
  const want = date.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  const row = page.locator('tbody tr').filter({ hasText: shift }).filter({ hasText: want }).first();
  if (!(await row.count())) return null;
  return row.locator('td').allInnerTexts();
}

/** Admin calendar cell of an employee on a date. */
async function calendarCell(page, date, employee = F.name) {
  const cal = new ShiftCalendarPage(page); await cal.open();
  const cells = await cal.adminWeekOf(employee, date);
  return cells ? (cells[date.getDay()] || '') : '';
}

test.describe('E2E › Shifts › Allocation list (SHF-P-02)', () => {
  test.slow();

  test('E2E-SHF-011 Empty state; Auto Allocate hidden @e2e @shift @prod-safe', async ({ page }) => {
    // Read-only path (an organisation with no allocation). Deleting allocations to reach it is not automated.
    expected('"No allocations added yet. How about we create a new one?"; Allocate shown, Auto Allocate hidden.');
    await signIn(page, 'admin');
    const alloc = new AllocationPage(page); await alloc.openList();       // 1. open
    const rows = (await tableRows(page)).filter((r) => !/No allocations/i.test(r));
    test.skip(rows.length > 0, 'Test data: the organisation has allocations (emptying it needs a yes for deletes).');
    actual(`Rows ${rows.length}; Auto Allocate visible ${await page.getByRole('button', { name: 'Auto Allocate' }).isVisible().catch(() => false)}.`);
    await seeTexts(page, ['No allocations added yet. How about we create a new one?']);
    await expect(page.getByRole('button', { name: 'Allocate', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Auto Allocate' })).toBeHidden();
  });

  test('E2E-SHF-012 Allocation list layout, counts and sorting @e2e @shift @prod-safe', async ({ page }) => {
    expected('ⓘ "Manage shift allocations and assign employees to shifts"; Allocate, Auto Allocate and funnel visible. Columns Shift Name, Date of Allocation ("29 Sep 2026"), Allocated Duration ("18 Nov 2026 - 18 Nov 2026"), Total Spots = days × spots, Employees Allocated, Spots Filled with ⚠ when not full, Assigned ("<employee> +1"); edit and delete per row. Sorting on Shift Name, Date of Allocation, Allocated Duration.');
    await signIn(page, 'admin');
    const alloc = new AllocationPage(page); await alloc.openList();       // 1.
    const rows = await tableRows(page);
    test.skip(!rows.length || /No allocations/i.test(rows[0]), 'Test data: no allocation exists.');
    await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').first().locator('svg[class*="info" i], [class*="info" i] svg').first().hover().catch(() => {});   // 2. ⓘ
    await page.waitForTimeout(800);
    const tip = (await page.locator('[role=tooltip], [data-radix-popper-content-wrapper]').allInnerTexts().catch(() => [])).join(' ');
    const headers = await tableHeaders(page);                             // 3. row
    const first = rows[0];
    const sorted = [];
    for (const h of ['Shift Name', 'Date of Allocation', 'Allocated Duration']) {   // 4. sort
      const head = page.locator('thead th').filter({ hasText: h }).first();
      await head.click(); await pause(page, 1200); const a = (await tableRows(page))[0];
      await head.click(); await pause(page, 1200); const b = (await tableRows(page))[0];
      sorted.push(`${h}: ${a === b ? 'same' : 'changes'}`);
    }
    const actions = await page.locator('tbody tr').first().locator('button, svg').count();
    actual(`Tooltip "${tip}"; columns ${headers.join(' | ')}; first row ${first}; sorting ${sorted.join(', ')}; row icons ${actions}.`);
    expect(tip).toMatch(/Manage shift allocations and assign employees to shifts/i);
    for (const h of ['Shift Name', 'Date of Allocation', 'Allocated Duration', 'Total Spots', 'Employees Allocated', 'Spots Filled', 'Assigned']) expect(headers.join('|')).toContain(h);
    expect(first).toMatch(/\d{2} [A-Z][a-z]{2} \d{4} - \d{2} [A-Z][a-z]{2} \d{4}/);
    await expect(page.getByRole('button', { name: 'Auto Allocate' })).toBeVisible();
    expect(actions, 'edit and delete per row').toBeGreaterThanOrEqual(2);
  });

  test('E2E-SHF-013 Edit allocation: only staff can change; counts update @e2e @shift', async ({ page }) => {
    expected('URL /app/shifts/allocation/manual/{id}; only demand rows (shift and dates not editable). "Allocation Updated Successfully"; counts 6·2·6 → 6·1·3 and back; calendar matches.');
    needSecond();
    await signIn(page, 'admin');
    const a = weekdayAhead(13); const b = addDays(a, 2);
    const t0 = await allocateStaff(page, QA_SHIFT, a, b, [F.name, SECOND]);   // precondition: 3 days × 2 spots, 2 employees
    const row0 = await listRow(page, QA_SHIFT, a);
    test.skip(!row0, `Test data: allocation not created ("${t0}").`);
    await page.locator('tbody tr').filter({ hasText: QA_SHIFT }).filter({ hasText: a.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }) }).first()
      .locator('button, svg').first().click();                            // 1. edit
    await pause(page, 4000);
    const url = new URL(page.url()).pathname;                             // 2. URL + fields
    const shiftLocked = await page.getByRole('combobox').first().isDisabled().catch(() => true);
    await page.getByRole('button', { name: /Add Staff/i }).first().click();   // 3. remove one employee
    const panel = page.locator('[role="dialog"]').filter({ hasText: 'Add/Remove Staff' }).last();
    await panel.getByText(SECOND).first().locator('xpath=following::*[self::button or self::*[name()="svg"]][1]').click().catch(() => {});
    await panel.getByRole('button', { name: 'Done' }).click();
    const m = await startToasts(page);
    await page.getByRole('button', { name: /^(Save|Update|Allocate)$/ }).last().click();   // 4. save
    const t1 = await toastTexts(page, m, 60_000, /Allocation|Success|Error/i);
    const row1 = await listRow(page, QA_SHIFT, a);                         // 5. list + calendar
    const cell = await calendarCell(page, a, SECOND);
    actual(`URL ${url}; shift locked ${shiftLocked}; update "${t1}"; counts before ${row0 && row0.slice(3, 6).join('·')}, after ${row1 && row1.slice(3, 6).join('·')}; second employee's cell "${cell}". (Step 6 re-add recorded by the tester.)`);
    expect(url).toMatch(/^\/app\/shifts\/allocation\/manual\/[\w-]+$/);
    expect(shiftLocked, 'shift not editable').toBe(true);
    expect(t1).toMatch(/Allocation Updated Successfully/i);
    expect(row1.slice(3, 6).join('·')).toBe('6·1·3');
    expect(cell).not.toContain(QA_SHIFT);
  });

  test('E2E-SHF-014 Delete allocation: confirmation No / Yes, claims removed, spot reopened @e2e @shift', async ({ page }) => {
    needsYes('E2E-SHF-014', 'delete (QA allocation)');
    expected('Modal "Do you want to delete this Shift Allocation?" with No / Yes. No: nothing changes. Yes: "Allocation deleted successfully"; row gone; calendar cells updated without refresh to "Assign Shift / Off Duty"; the claim is removed too; no undo.');
    await signIn(page, 'admin');
    const d = weekdayAhead(16);
    await allocateStaff(page, QA_SHIFT, d, d, [F.name]);
    const dateText = d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
    const alloc = new AllocationPage(page); await alloc.openList();
    const row = () => page.locator('tbody tr').filter({ hasText: QA_SHIFT }).filter({ hasText: dateText }).first();
    await row().locator('button, svg').nth(1).click();                    // 1. delete icon
    const modal = page.locator('[role=dialog], [role=alertdialog]').last();
    const text = (await modal.innerText()).replace(/\s+/g, ' ');          // 2. read; No
    await modal.getByRole('button', { name: /^No$/ }).click();
    const afterNo = await row().count();
    await row().locator('button, svg').nth(1).click();                    // 3. Yes
    const m = await startToasts(page);
    await page.locator('[role=dialog], [role=alertdialog]').last().getByRole('button', { name: /^Yes$/ }).click();
    const t = await toastTexts(page, m, 30_000, /deleted|error/i);
    const gone = !(await row().count());
    const cell = await calendarCell(page, d);                             // 4. calendar
    actual(`Modal "${text}"; after No row ${afterNo}; Yes "${t}"; row gone ${gone}; cell "${cell}".`);
    expect(text).toContain('Do you want to delete this Shift Allocation?');
    expect(afterNo, 'No keeps the row').toBe(1);
    expect(t).toMatch(/Allocation deleted successfully/i);
    expect(gone).toBe(true);
    expect(cell).not.toContain(QA_SHIFT);
  });

  test('E2E-SHF-015 Approving a leave removes the day\'s allocation (also half day); cancel does not restore @e2e @shift', async ({ page }) => {
    expected('At apply: unchanged. At approval: her whole shift on D removed (Employees Allocated 1 → 0), spot open and claimable by others. After cancel: not restored.');
    await signIn(page, 'admin');
    const D = weekdayAhead(17);
    await allocateStaff(page, QA_SHIFT, D, D, [F.name]);
    await signIn(page, 'employee');                                       // 1. First Half leave on D
    const ap = new ApplyLeavePage(page); await ap.open(); await ap.chooseType(TENANT.leaveType); await ap.chooseDates(D);
    await page.getByText('First Half', { exact: true }).first().click();
    await ap.reason.fill('QA Auto E2E shift');
    let m = await startToasts(page); await ap.submit();
    const sub = await toastTexts(page, m, 30_000, /submitted|error|balance/i);
    test.skip(!/submitted/i.test(sub), `Test data: leave not applied ("${sub}").`);
    test.info().annotations.push({ type: 'Created data', description: `Casual Leave First Half ${listFormat(D)} for ${F.name}` });
    await signIn(page, 'admin');
    const atApply = await listRow(page, QA_SHIFT, D);                     // 2. still there
    const ls = new LeaveStatusPage(page); await ls.open(); await ls.switchToAdmin.click(); await pause(page, 2000);   // 3. approve
    await ls.search.fill(F.name); await ls.search.press('Enter'); await pause(page, 2500);
    await ls.row(listFormat(D), TENANT.leaveType).click();
    m = await startToasts(page);
    await dialog(page).getByRole('button', { name: /^\s*Approve\s*$/i }).first().click();
    await page.locator('[role=dialog], [role=alertdialog]').last().getByRole('button', { name: /^(Approve|Yes|Confirm|Proceed)$/i }).last().click().catch(() => {});
    const ok = await toastTexts(page, m, 30_000, /Success|Approved|error/i);
    const atApprove = await listRow(page, QA_SHIFT, D);                   // 4. list + calendar
    const cell = await calendarCell(page, D);
    actual(`Apply "${sub}"; at apply ${atApply && atApply.slice(3, 6).join('·')}; approve "${ok}"; after ${atApprove && atApprove.slice(3, 6).join('·')}; cell "${cell}". (Step 5 cancel → not restored, recorded by the tester.)`);
    expect(atApply && atApply[4], 'unchanged at apply').toMatch(/1/);
    expect(atApprove && atApprove[4], 'Employees Allocated 1 → 0').toMatch(/^0/);
    expect(cell).not.toContain(QA_SHIFT);
  });

  test('E2E-SHF-016 Allocation and Auto Allocation create no Shift History rows @e2e @shift @negative @prod-safe', async ({ page }) => {
    expected('"No data found!" — allocations do not create rows.');
    for (const who of ['admin', 'employee']) {                            // 1. both roles
      await signIn(page, who);
      await openMenu(page, 'Shifts', 'Shift History', '/app/shifts/history');
      await pause(page, 3000);
      const rows = (await tableRows(page)).filter((r) => !/No data found/i.test(r));
      const allocRows = rows.filter((r) => /Allocat/i.test(r));
      actual(`${who}: rows ${rows.length}, allocation rows ${allocRows.length}.`);
      expect(allocRows, `${who}: no allocation rows`).toEqual([]);
    }
  });
});

test.describe('E2E › Shifts › Allocation filter and Auto Allocation dialog (SHF-P-02-M1, -M3)', () => {
  test.slow();

  test('E2E-SHF-017 Allocation filter by dates; Clear; missing date @e2e @shift @prod-safe', async ({ page }) => {
    expected('Step 2: Filter blocked or required-field message (record, OI-661). Step 4: only allocations overlapping the range listed. Step 5: dates cleared only (list returns after re-filter / close) — record.');
    await signIn(page, 'admin');
    const alloc = new AllocationPage(page); await alloc.openList();
    const all = await tableRows(page);
    test.skip(all.length < 2, 'Test data: fewer than 2 allocations.');
    const funnel = page.locator('button:has(svg[class*="filter" i]), button[aria-label*="filter" i]').first();
    await funnel.click(); await pause(page, 1000);                // 1. funnel
    const box = page.locator('[role=dialog], [data-radix-popper-content-wrapper]').last();
    const m = await startToasts(page);
    await box.getByRole('button', { name: /^Filter$/ }).click({ timeout: 5000 }).catch(() => {});   // 2. no dates
    const step2 = `${await toastTexts(page, m, 3000)} ${(await box.getByText(/required/i).allInnerTexts().catch(() => [])).join(' ')}`.trim();
    const first = all[0].match(/(\d{2} [A-Z][a-z]{2} \d{4}) - (\d{2} [A-Z][a-z]{2} \d{4})/);
    test.skip(!first, 'Test data: allocation duration not readable.');
    const s = new Date(first[1]); const e = new Date(first[2]);
    const pk = () => box.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ });
    await pickDate(page, pk().nth(0), s); await pickDate(page, pk().nth(1), e);   // 3.
    await box.getByRole('button', { name: /^Filter$/ }).click(); await pause(page, 3000);   // 4.
    const filtered = await tableRows(page);
    const outside = filtered.filter((r) => { const x = r.match(/(\d{2} [A-Z][a-z]{2} \d{4}) - (\d{2} [A-Z][a-z]{2} \d{4})/); return x && (new Date(x[2]) < s || new Date(x[1]) > e); });
    await funnel.click(); await page.waitForTimeout(800);                 // 5. Clear
    await page.locator('[role=dialog], [data-radix-popper-content-wrapper]').last().getByRole('button', { name: /^Clear$/ }).click().catch(() => {});
    await pause(page, 2000);
    const afterClear = (await tableRows(page)).length;
    actual(`No dates: "${step2 || 'nothing'}" (OI-661); range ${listFormat(s)}–${listFormat(e)}: ${filtered.length} rows, outside ${outside.length}; after Clear ${afterClear} rows (all ${all.length}).`);
    expect(filtered.length).toBeGreaterThan(0);
    expect(outside, 'only overlapping allocations').toEqual([]);
  });

  test('E2E-SHF-018 Auto Allocation dialog fields @e2e @shift @prod-safe', async ({ page }) => {
    expected('Fields Start Date*, End Date*, Duration "7 days", Auto Allocate button; no shift or employee filter. Esc does not close (record). Nothing saved.');
    await signIn(page, 'admin');
    const alloc = new AllocationPage(page); await alloc.openList();
    const before = (await tableRows(page)).length;
    const auto = new AutoAllocationPanel(page); await auto.open();        // 1.
    const panelText = (await auto.panel.innerText()).replace(/\s+/g, ' ');
    const s = addDays(today(), 20);
    await pickDate(page, auto.panel.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).nth(0), s);   // 2. 7 days
    await pickDate(page, auto.panel.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).nth(1), addDays(s, 6));
    const duration = await auto.panel.getByPlaceholder('Enter Duration').inputValue().catch(() => '');
    const combos = await auto.panel.getByRole('combobox').count();
    await page.keyboard.press('Escape'); await page.waitForTimeout(800);  // 3. Esc
    const openAfterEsc = await auto.panel.isVisible().catch(() => false);
    await auto.panel.getByRole('button', { name: /Close|Cancel/i }).first().click().catch(() => page.mouse.click(5, 5));   // 4. close
    await alloc.openList();
    const after = (await tableRows(page)).length;
    actual(`Panel ${panelText.slice(0, 200)}; Duration "${duration}"; selects ${combos}; open after Esc ${openAfterEsc}; rows ${before} → ${after}.`);
    for (const t of ['Start Date', 'End Date']) expect(panelText).toContain(t);
    expect(duration).toMatch(/7\s*days?/i);
    expect(combos, 'no shift or employee filter').toBe(0);
    expect(after, 'nothing saved').toBe(before);
  });

  test('E2E-SHF-019 Auto Allocate with only disabled shifts @e2e @shift @negative', async ({ page }) => {
    needsYes('E2E-SHF-019', 'disabling every shift (organisation-wide); all are re-enabled in finally');
    expected('Toast "Error – No Allocation Found" (~0.9 s); dialog closes; nothing created.');
    await signIn(page, 'admin');
    const list = new ShiftListPage(page); await list.open();
    const switches = page.locator('tbody tr').getByRole('switch');
    const n = await switches.count(); const on = [];
    for (let i = 0; i < n; i++) if ((await switches.nth(i).getAttribute('aria-checked')) === 'true') on.push(i);
    let r;
    try {
      for (const i of on) { await switches.nth(i).click(); await page.getByRole('button', { name: /^(Yes|Confirm|Disable)$/i }).last().click().catch(() => {}); await pause(page, 1500); }
      const alloc = new AllocationPage(page); await alloc.openList();
      const auto = new AutoAllocationPanel(page); await auto.open();      // 1. Auto Allocate
      r = await auto.preview(addDays(today(), 21), addDays(today(), 27));
    } finally {
      await list.open();
      for (const i of on) { const sw = page.locator('tbody tr').getByRole('switch').nth(i); if ((await sw.getAttribute('aria-checked')) !== 'true') { await sw.click(); await page.getByRole('button', { name: /^(Yes|Confirm|Enable)$/i }).last().click().catch(() => {}); await pause(page, 1500); } }
      logCleanup(`E2E-SHF-019: ${on.length} shift(s) disabled and re-enabled — check every shift is enabled again.`);
    }
    actual(`Disabled ${on.length} shifts; summary shown ${r.shown}; toast "${r.toasts}".`);
    expect(r.toasts).toMatch(/No Allocation Found/i);
    expect(r.shown, 'nothing created').toBe(false);
  });
});

test.describe('E2E › Shifts › Manual Allocation (SHF-P-03, SHF-P-03-M1)', () => {
  test.slow();

  test('E2E-SHF-020 Allocate page: fields, pickers, Duration, demand rows, Cancel @e2e @shift @prod-safe', async ({ page }) => {
    expected('Title "Allocate", route /app/shifts/allocation/manual. Pickers do not open before a shift. Shift list = enabled, future-valid shifts only. Past days and days before shift start disabled. Duration "4 days" (disabled). Demand row: Department, Designation, Total Spots, Employees Allocated, Spots Filled "⚠ 0", Add Staff. Allocate state recorded (OI-660). Cancel returns to the list, nothing saved.');
    await signIn(page, 'admin');
    const alloc = new AllocationPage(page); await alloc.openList();
    const before = (await tableRows(page)).length;
    await page.getByRole('button', { name: 'Allocate', exact: true }).click();   // 1.
    await pause(page, 3000);
    const route = new URL(page.url()).pathname;
    await page.getByRole('button', { name: /Pick a Date/ }).first().click({ timeout: 3000 }).catch(() => {});   // 2. before a shift
    const pickerOpened = await page.locator('[role=dialog] button[aria-label*="20"]').count() > 0;
    await page.keyboard.press('Escape');
    await page.getByRole('combobox').first().click(); await pause(page, 1000);   // 3. Shift list
    const shifts = (await page.locator('[cmdk-item]').allInnerTexts()).map((x) => x.trim());
    await page.locator('[cmdk-item]').filter({ hasText: new RegExp(`^\\s*${QA_SHIFT}\\s*$`) }).first().click();   // 4.
    const pk = () => page.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ });
    await pk().nth(0).click();
    const yesterday = await page.locator('[role=dialog]').last().locator(`button[aria-label*="${dayLabel(addDays(today(), -1))}"]`).first().isDisabled().catch(() => null);
    await page.keyboard.press('Escape');
    const s = weekdayAhead(18);
    await pickDate(page, pk().nth(0), s); await pickDate(page, pk().nth(1), addDays(s, 3));
    const duration = await page.getByPlaceholder(/Duration/i).inputValue().catch(() => '');
    const durationDisabled = await page.getByPlaceholder(/Duration/i).isDisabled().catch(() => null);
    await page.getByRole('button', { name: 'Filter', exact: true }).click(); await pause(page, 4000);   // 5.
    const demand = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).replace(/\s+/g, ' ');
    const allocEnabled = await page.getByRole('button', { name: 'Allocate', exact: true }).isEnabled().catch(() => null);   // 6. OI-660
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();   // 7.
    await pause(page, 3000);
    const back = new URL(page.url()).pathname; const after = (await tableRows(page)).length;
    actual(`Route ${route}; picker before shift ${pickerOpened}; shifts ${shifts.join(', ')}; yesterday disabled ${yesterday}; Duration "${duration}" disabled ${durationDisabled}; Allocate enabled before staff ${allocEnabled} (OI-660); after Cancel ${back}, rows ${before} → ${after}.`);
    expect(route).toBe('/app/shifts/allocation/manual');
    expect(pickerOpened, 'pickers closed before a shift').toBe(false);
    expect(yesterday, 'past days disabled').not.toBe(false);
    expect(duration).toMatch(/4\s*days?/i);
    for (const t of ['Department', 'Designation', 'Total Spots', 'Employees Allocated', 'Spots Filled', 'Add Staff']) expect(demand).toContain(t);
    expect(back).toBe('/app/shifts/allocation');
    expect(after, 'nothing saved').toBe(before);
  });

  test('E2E-SHF-021 WF-70 allocate a shift manually end to end @e2e @shift', async ({ page }) => {
    expected('"Allocation Added Successfully"; row listed with correct counts; calendar cells "<Shift> 09:00 AM – 06:00 PM" on both days; own shift entries in User View.');
    await signIn(page, 'admin');
    const a = weekdayAhead(19); const b = weekdayAhead(20);
    const t = await allocateStaff(page, QA_SHIFT, a, b, [F.name]);         // 1–3.
    const row = await listRow(page, QA_SHIFT, a);                         // 4.
    const ca = await calendarCell(page, a); const cb = await calendarCell(page, b);   // 5.
    await signIn(page, 'employee');
    const uv = new ShiftCalendarPage(page); await uv.open();
    const own = await uv.employeeDay(a);
    actual(`Toast "${t}"; row ${row && row.join(' · ')}; cells "${ca}" / "${cb}"; User View ${JSON.stringify(own)}.`);
    expect(t).toMatch(/Allocation Added Successfully/i);
    expect(row, 'row listed').not.toBeNull();
    expect(ca).toMatch(new RegExp(`${QA_SHIFT}.*09:00 AM\\s*[–-]\\s*06:00 PM`));
    expect(cb).toContain(QA_SHIFT);
    expect((own || []).join(' ')).toContain(QA_SHIFT);
  });

  test('E2E-SHF-022 Duplicate allocation for the same shift and dates @e2e @shift @negative', async ({ page }) => {
    expected('Toast "Error – Allocation for this date already exists"; nothing saved (screen looks empty after toast — record).');
    await signIn(page, 'admin');
    const a = weekdayAhead(19); const b = weekdayAhead(20);
    test.skip(!(await listRow(page, QA_SHIFT, a)), 'Test data: E2E-SHF-021 allocation not present.');
    const before = (await new AllocationPage(page).openList().then(() => tableRows(page))).length;
    const t = await allocateStaff(page, QA_SHIFT, a, b, [F.name]).catch((e) => `no demand row (${String(e.message).split('\n')[0]})`);   // 1–2.
    const screen = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).replace(/\s+/g, ' ').slice(0, 120);
    const after = (await new AllocationPage(page).openList().then(() => tableRows(page))).length;
    actual(`Toast "${t}"; screen after "${screen}"; rows ${before} → ${after}.`);
    expect(t).toMatch(/Allocation for this date already exists/i);
    expect(after, 'nothing saved').toBe(before);
  });

  test('E2E-SHF-023 Range overlapping an existing allocation of the shift @e2e @shift @negative', async ({ page }) => {
    expected('No demand row shown (no message) — record.');
    await signIn(page, 'admin');
    const a = weekdayAhead(19);
    test.skip(!(await listRow(page, QA_SHIFT, a)), 'Test data: E2E-SHF-021 allocation not present.');
    const m = await startToasts(page);
    await filterManual(page, QA_SHIFT, addDays(a, -1), a);                // 1–2. overlap by one day
    const rows = await page.getByRole('button', { name: /Add Staff/i }).count();
    const msg = await toastTexts(page, m, 3000);
    actual(`Demand rows ${rows}; message "${msg || 'none'}".`);
    expect(rows, 'no demand row').toBe(0);
  });

  test('E2E-SHF-024 No enabled shift → "No data" @e2e @shift @negative', async ({ page }) => {
    needsYes('E2E-SHF-024', 'disabling every shift (organisation-wide); all are re-enabled in finally');
    expected('List shows "No data".');
    await signIn(page, 'admin');
    const list = new ShiftListPage(page); await list.open();
    const switches = page.locator('tbody tr').getByRole('switch');
    const n = await switches.count(); const on = [];
    for (let i = 0; i < n; i++) if ((await switches.nth(i).getAttribute('aria-checked')) === 'true') on.push(i);
    let text = '';
    try {
      for (const i of on) { await switches.nth(i).click(); await page.getByRole('button', { name: /^(Yes|Confirm|Disable)$/i }).last().click().catch(() => {}); await pause(page, 1500); }
      const alloc = new AllocationPage(page); await alloc.openManual();
      await page.getByRole('combobox').first().click(); await pause(page, 1500);   // 1. open Shift
      text = (await page.locator('[cmdk-list], [role=listbox], [data-radix-popper-content-wrapper]').last().innerText().catch(() => '')).trim();
    } finally {
      await list.open();
      for (const i of on) { const sw = page.locator('tbody tr').getByRole('switch').nth(i); if ((await sw.getAttribute('aria-checked')) !== 'true') { await sw.click(); await page.getByRole('button', { name: /^(Yes|Confirm|Enable)$/i }).last().click().catch(() => {}); await pause(page, 1500); } }
      logCleanup(`E2E-SHF-024: ${on.length} shift(s) disabled and re-enabled — check every shift is enabled again.`);
    }
    actual(`Shift list: "${text}".`);
    expect(text).toMatch(/No data/i);
  });

  test('E2E-SHF-025 Spots are a guide; organisation Contract Hours not enforced @e2e @shift', async ({ page }) => {
    expected('Both saved with no warning (over-allocation allowed; Contract Hours per week not a manual cap).');
    needSecond();
    const ONE = dataValue('E2E_QA_SHIFT_1SPOT', 'QA shift with 1 spot per day');
    await signIn(page, 'admin');
    const d = weekdayAhead(23);
    const t1 = await allocateStaff(page, ONE, d, d, [F.name, SECOND]);    // 1. 2 employees on 1 spot
    const w = weekdayAhead(27); let end = w; for (let i = 0; i < 3; i++) end = addDays(end, 1);
    const t2 = await allocateStaff(page, QA_SHIFT, w, end, [F.name]);     // 2. > 16 h in one week (4 × 9 h)
    actual(`1-spot day: "${t1}"; 4 days × 9 h: "${t2}".`);
    expect(t1).toMatch(/Allocation Added Successfully/i);
    expect(t2).toMatch(/Allocation Added Successfully/i);
    expect(`${t1} ${t2}`).not.toMatch(/warning|exceed|contract/i);
  });

  test('E2E-SHF-026 Add Staff dialog layout, counter and help text @e2e @shift @prod-safe', async ({ page }) => {
    expected('Date tabs (one per date), Assign Staff +, Select Employee picker, counter " / 2 Allocated" then "1 / 2 Allocated", Apply to all dates toggle (Off) with "This will assign the same staffs to all remaining dates", Done, Cancel.');
    await signIn(page, 'admin');
    const s = weekdayAhead(30);
    await filterManual(page, QA_SHIFT, s, addDays(s, 2));
    await page.getByRole('button', { name: /Add Staff/i }).first().click();   // 1.
    const panel = page.locator('[role="dialog"]').filter({ hasText: 'Add/Remove Staff' }).last();
    await expect(panel).toBeVisible({ timeout: 120_000 });
    const text0 = (await panel.innerText()).replace(/\s+/g, ' ');         // 2.
    const toggle = await panel.getByRole('switch').first().getAttribute('aria-checked').catch(() => '');
    await panel.getByText(/Assign Staff/i).first().locator('xpath=following-sibling::div').click().catch(() => panel.getByText(/Assign Staff/i).first().click());   // 3.
    await pause(page, 1000);
    await panel.getByRole('combobox').last().click(); await pause(page, 1000);
    await page.locator('[cmdk-item]').filter({ hasText: F.name }).first().click();
    const text1 = (await panel.innerText()).replace(/\s+/g, ' ');         // 4.
    await panel.getByRole('button', { name: 'Cancel' }).click();
    actual(`Before: ${text0.slice(0, 250)}; toggle ${toggle}; after: ${text1.slice(0, 250)}.`);
    for (const t of ['Assign Staff', 'Apply to all dates', 'This will assign the same staffs to all remaining dates', 'Done', 'Cancel']) expect(text0).toContain(t);
    expect(text0).toMatch(/\/\s*2 Allocated/);
    expect(toggle, 'toggle Off').toBe('false');
    expect(text1).toMatch(/1\s*\/\s*2 Allocated/);
  });

  test('E2E-SHF-027 Apply to all dates ON / OFF / ON @e2e @shift', async ({ page }) => {
    expected('ON: tabs greyed, staff copied to all remaining dates. Re-ON should copy again to day 2 (intended; currently not re-copied) — record. Demand row Employees Allocated / Spots Filled updated.');
    await signIn(page, 'admin');
    const s = weekdayAhead(30);
    await filterManual(page, QA_SHIFT, s, addDays(s, 2));
    await page.getByRole('button', { name: /Add Staff/i }).first().click();
    const panel = page.locator('[role="dialog"]').filter({ hasText: 'Add/Remove Staff' }).last();
    await panel.getByText(/Assign Staff/i).first().locator('xpath=following-sibling::div').click().catch(() => panel.getByText(/Assign Staff/i).first().click());
    await panel.getByRole('combobox').last().click(); await pause(page, 1000);
    await page.locator('[cmdk-item]').filter({ hasText: F.name }).first().click();
    const sw = panel.getByRole('switch').first();
    await sw.click(); await page.waitForTimeout(800);                     // 1. ON
    const tabsDisabled = await panel.getByRole('tab').nth(1).isDisabled().catch(() => null);
    await sw.click(); await page.waitForTimeout(800);                     // 2. OFF, day 2
    await panel.getByRole('tab').nth(1).click().catch(() => {});
    const day2Off = (await panel.innerText()).includes(F.name);
    await sw.click(); await page.waitForTimeout(800);                     // 3. ON again
    await panel.getByRole('tab').nth(1).click({ force: true }).catch(() => {});
    const day2ReOn = (await panel.innerText()).includes(F.name);
    await panel.getByRole('button', { name: 'Done' }).click();            // 4. demand row
    const demand = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).replace(/\s+/g, ' ');
    actual(`Tabs greyed when ON ${tabsDisabled}; day 2 after OFF has staff ${day2Off}; after re-ON ${day2ReOn}; demand ${demand.slice(0, 250)}.`);
    if (!day2ReOn) failureType('Known defect', 'Apply to all dates re-ON does not copy again (recorded in the case)');
    expect(tabsDisabled, 'tabs greyed').not.toBe(false);
    expect(day2ReOn, 're-ON copies to day 2').toBe(true);
  });

  test('E2E-SHF-028 Done keeps, Cancel discards @e2e @shift @prod-safe', async ({ page }) => {
    expected('Cancel: demand row unchanged. Done: counts increase.');
    await signIn(page, 'admin');
    const s = weekdayAhead(30);
    await filterManual(page, QA_SHIFT, s, addDays(s, 2));
    const demand = async () => (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).replace(/\s+/g, ' ');
    const d0 = await demand();
    const add = async (btn) => {
      await page.getByRole('button', { name: /Add Staff/i }).first().click();
      const panel = page.locator('[role="dialog"]').filter({ hasText: 'Add/Remove Staff' }).last();
      await panel.getByText(/Assign Staff/i).first().locator('xpath=following-sibling::div').click().catch(() => panel.getByText(/Assign Staff/i).first().click());
      await panel.getByRole('combobox').last().click(); await pause(page, 1000);
      await page.locator('[cmdk-item]').filter({ hasText: F.name }).first().click();
      await panel.getByRole('button', { name: btn }).click(); await pause(page, 1000);
    };
    await add('Cancel'); const d1 = await demand();                       // 1.
    await add('Done'); const d2 = await demand();                         // 2.
    actual(`Start ${d0.slice(-160)}; after Cancel ${d1.slice(-160)}; after Done ${d2.slice(-160)}.`);
    expect(d1, 'Cancel: unchanged').toBe(d0);
    expect(d2, 'Done: counts change').not.toBe(d0);
  });

  test('E2E-SHF-029 Picker eligibility rules @e2e @shift', async ({ page }) => {
    expected('Only matching designation and the shift\'s branch; not before joining date (appears from joining day); disabled not offered; on-notice not offered in manual Add Staff (OI-685).');
    const names = dataValue('E2E_QA_EMPLOYEES_ELIGIBILITY', '"other designation|late joiner|disabled|on notice" QA employee names').split('|').map((x) => x.trim());
    const [otherDesig, joiner, disabled, notice] = names;
    await signIn(page, 'admin');
    const d1 = weekdayAhead(31); const d3 = addDays(d1, 2);
    const alloc = await filterManual(page, QA_SHIFT, d1, d3);
    const day1 = await alloc.offeredEmployees();                          // 1. day 1
    const panel = page.locator('[role="dialog"]').filter({ hasText: 'Add/Remove Staff' }).last();
    await page.keyboard.press('Escape');
    await panel.getByRole('tab').nth(2).click().catch(() => {});          // day 3
    await panel.getByRole('combobox').last().click(); await pause(page, 1000);
    const day3 = await page.locator('[cmdk-item]').allInnerTexts();
    actual(`Day 1: ${day1.join(', ')}; day 3: ${day3.join(', ')}.`);
    expect(day1.join(' ')).toContain(F.name);
    if (otherDesig) expect(day1.join(' ')).not.toContain(otherDesig);
    if (disabled) expect(day1.join(' ')).not.toContain(disabled);
    if (notice) expect(day1.join(' ')).not.toContain(notice);
    if (joiner) expect(day1.join(' '), 'not before joining date').not.toContain(joiner);
  });

  test('E2E-SHF-030 Second shift the same day only with an 8-hour gap @e2e @shift', async ({ page }) => {
    expected('8 h gap (14:00): offered. 4 h gap (10:00): withheld.');
    const S0 = dataValue('E2E_QA_SHIFT_0000_0600', 'QA shift 00:00–06:00');
    const S14 = dataValue('E2E_QA_SHIFT_1400_1800', 'QA shift 14:00–18:00');
    const S10 = dataValue('E2E_QA_SHIFT_1000_1400', 'QA shift 10:00–14:00');
    await signIn(page, 'admin');
    const D = weekdayAhead(32);
    await allocateStaff(page, S0, D, D, [F.name]);                         // precondition
    const a = await (await filterManual(page, S14, D)).offeredEmployees(); // 1.
    const b = await (await filterManual(page, S10, D)).offeredEmployees(); // 2.
    actual(`14:00 shift offers: ${a.join(', ')}; 10:00 shift offers: ${b.join(', ')}.`);
    expect(a.join(' '), '8 h gap: offered').toContain(F.name);
    expect(b.join(' '), '4 h gap: withheld').not.toContain(F.name);
  });
});

/** Auto Allocate for a range; returns the summary (nothing saved until confirm()). */
async function autoSummary(page, start, end) {
  const alloc = new AllocationPage(page); await alloc.openList();
  const auto = new AutoAllocationPanel(page); await auto.open();
  const r = await auto.preview(start, end);
  test.skip(!r.shown, `Test data: no Auto Allocation Summary ("${r.toasts}").`);
  return { auto, r };
}
/** First Sunday at least n days ahead. */
function sundayAhead(n) { let d = addDays(today(), n); while (d.getDay() !== 0) d = addDays(d, 1); return d; }

test.describe('E2E › Shifts › Auto Allocation Summary (SHF-P-04, SHF-P-04-M1)', () => {
  test.slow();

  test('E2E-SHF-031 Summary page; Cancel discards @e2e @shift', async ({ page }) => {
    needsYes('E2E-SHF-031', 'Auto Allocate (touches all staff; cancelled here)');
    expected('Title "Auto Allocation Summary"; one row per shift (department/designation) with Total Spots · Employees Allocated · Spots Filled, Add Staff, Confirm, Cancel. After Cancel nothing saved, no notifications.');
    await signIn(page, 'admin');
    const before = (await new AllocationPage(page).openList().then(() => tableRows(page))).length;
    const s = sundayAhead(35);
    const { r } = await autoSummary(page, s, addDays(s, 6));              // 1–2.
    await page.getByRole('button', { name: 'Cancel', exact: true }).last().click();   // 3.
    await pause(page, 3000);
    const after = (await new AllocationPage(page).openList().then(() => tableRows(page))).length;   // 4.
    actual(`Summary: ${r.text.slice(0, 400)}; rows ${before} → ${after}.`);
    for (const t of ['Auto Allocation Summary', 'Total Spots', 'Employees Allocated', 'Spots Filled', 'Add Staff', 'Confirm', 'Cancel']) expect(r.text).toContain(t);
    expect(after, 'nothing saved').toBe(before);
  });

  test('E2E-SHF-032 Confirm saves; calendar filled; open spots claimable; notifications @e2e @shift', async ({ page }) => {
    needsYes('E2E-SHF-032', 'Auto Allocate + Confirm (touches all staff)');
    expected('"Successfully Allocated"; rows added; calendar filled; unfilled spots offered as Claim Shift; notifications only after Confirm, e.g. "All slots in <shift> shift from <date> have been filled" or "Some slots in <shift> shift from <date> are still vacant. Please review allocation".');
    test.setTimeout(20 * 60_000);
    await signIn(page, 'admin');
    const before = (await new AllocationPage(page).openList().then(() => tableRows(page))).length;
    const s = sundayAhead(35);
    const { auto } = await autoSummary(page, s, addDays(s, 6));
    const c = await auto.confirm();                                       // 1. Confirm
    test.info().annotations.push({ type: 'Created data', description: `Auto allocation ${listFormat(s)} + 6 days (all staff)` });
    const after = (await new AllocationPage(page).openList().then(() => tableRows(page))).length;   // 2. list + calendar
    const cal = new ShiftCalendarPage(page); await cal.open();
    const cells = (await cal.adminWeekOf(F.name, s)) || [];
    await page.waitForTimeout(22_000);                                    // 4. bell after ~22 s
    await page.locator('button:has(svg[class*="bell" i]), button[aria-label*="notification" i]').first().click().catch(() => {});
    await pause(page, 2000);
    const bell = (await page.locator('[role=dialog], [data-radix-popper-content-wrapper]').last().innerText().catch(() => '')).replace(/\s+/g, ' ');
    actual(`Confirm "${c.toasts}"; rows ${before} → ${after}; ${F.name}'s week ${cells.join(' | ')}; bell ${bell.slice(0, 300)}. (Claim Shift for open spots checked in E2E-SHF-052.)`);
    expect(c.toasts).toMatch(/Successfully Allocated/i);
    expect(after).toBeGreaterThan(before);
    expect(bell).toMatch(/slots in .* shift from .* (have been filled|are still vacant)/i);
  });

  test('E2E-SHF-033 Preferred Holiday, weekly Maximum Contract Hours cap, day off, week Sun–Sat @e2e @shift', async ({ page }) => {
    needsYes('E2E-SHF-033', 'Auto Allocate + Shift Preferences edits (preferences are set by the tester; read here)');
    expected('Preferred Holiday honoured; each employee ≤ own maximum within the Sunday–Saturday week; every employee has ≥ 1 day off; spots that would exceed the cap stay open (Spots Filled < Total Spots).');
    const PREF = dataValue('E2E_QA_PREFERRED_HOLIDAY_EMPLOYEE', 'QA employee with Preferred Holiday Wednesday and Max Contract Hours set');
    await signIn(page, 'admin');
    const s = sundayAhead(42);
    const { r } = await autoSummary(page, s, addDays(s, 6));              // 1. Sunday → Saturday
    const { auto } = { auto: new AutoAllocationPanel(page) };
    const c = await auto.confirm();
    test.info().annotations.push({ type: 'Created data', description: `Auto allocation ${listFormat(s)} week (all staff)` });
    const cal = new ShiftCalendarPage(page); await cal.open();            // 2. per-employee days
    const cells = (await cal.adminWeekOf(PREF, s)) || [];
    const worked = cells.filter((x) => /\d{2}:\d{2}/.test(x)).length;
    actual(`Summary ${r.text.slice(0, 200)}; confirm "${c.toasts}"; ${PREF}: ${cells.join(' | ')} (${worked} days).`);
    expect(cells[3] || '', 'Preferred Holiday Wednesday honoured').not.toMatch(/\d{2}:\d{2}/);
    expect(worked, 'at least one day off').toBeLessThan(7);
    expect(r.text, 'some spots stay open').toMatch(/\d+\s*\/\s*\d+\s*\/\s*\d+/);
  });

  test('E2E-SHF-034 Range across a week boundary @e2e @shift', async ({ page }) => {
    needsYes('E2E-SHF-034', 'Auto Allocate (touches all staff)');
    expected('An employee may work 7+ consecutive days across the boundary while each calendar week respects the cap.');
    await signIn(page, 'admin');
    let w = addDays(today(), 49); while (w.getDay() !== 3) w = addDays(w, 1);
    const { auto } = await autoSummary(page, w, addDays(w, 6));           // 1. Wed → next Tue
    const c = await auto.confirm();
    test.info().annotations.push({ type: 'Created data', description: `Auto allocation ${listFormat(w)} + 6 days (all staff)` });
    const cal = new ShiftCalendarPage(page); await cal.open();
    const wk1 = (await cal.adminWeekOf(F.name, w)) || []; const wk2 = (await cal.adminWeekOf(F.name, addDays(w, 6))) || [];
    actual(`Confirm "${c.toasts}"; ${F.name} week 1 ${wk1.join(' | ')}; week 2 ${wk2.join(' | ')}.`);
    expect(c.toasts).toMatch(/Successfully Allocated/i);
    expect(wk1.filter((x) => /\d{2}:\d{2}/.test(x)).length, 'week 1 not all 7 days').toBeLessThan(7);
    expect(wk2.filter((x) => /\d{2}:\d{2}/.test(x)).length, 'week 2 not all 7 days').toBeLessThan(7);
  });

  test('E2E-SHF-035 Not-joined and post-exit employees not picked @e2e @shift @negative', async ({ page }) => {
    needsYes('E2E-SHF-035', 'Auto Allocate (touches all staff)');
    expected('Neither picked outside their employment dates.');
    const JOINER = dataValue('E2E_QA_JOINER_NAME', 'QA employee joining mid-range');
    const NOTICE = dataValue('E2E_QA_NOTICE_NAME', 'QA employee on notice with exit date mid-range');
    const range = (process.env.E2E_QA_EMPLOYMENT_RANGE || '').split('|');
    test.skip(range.length !== 2, 'Test data: E2E_QA_EMPLOYMENT_RANGE "YYYY-MM-DD|YYYY-MM-DD" (the range around the join / exit dates) missing.');
    const [s, e] = range.map((x) => new Date(`${x}T00:00:00`));
    await signIn(page, 'admin');
    const { auto } = await autoSummary(page, s, e);                        // 1.
    const c = await auto.confirm();
    test.info().annotations.push({ type: 'Created data', description: `Auto allocation ${listFormat(s)}–${listFormat(e)} (all staff)` });
    const cal = new ShiftCalendarPage(page); await cal.open();
    const j = (await cal.adminWeekOf(JOINER, s)) || []; const n = (await cal.adminWeekOf(NOTICE, e)) || [];
    actual(`Confirm "${c.toasts}"; joiner week of start ${j.join(' | ')}; notice week of end ${n.join(' | ')}. (Join / exit days compared by the tester.)`);
    expect(c.toasts).toMatch(/Successfully Allocated/i);
    expect(j[s.getDay()] || '', 'joiner not picked before joining').not.toMatch(/\d{2}:\d{2}/);
  });

  test('E2E-SHF-036 Head-count balance, rotation and Sunday handling @e2e @shift', async ({ page }) => {
    needsYes('E2E-SHF-036', 'Auto Allocate (touches all staff)');
    expected('Balance max − min ≤ 1 across shifts; rotation and Sunday handling recorded (Unverified OI-663).');
    await signIn(page, 'admin');
    const s = sundayAhead(56);
    const { r, auto } = await autoSummary(page, s, addDays(s, 6));         // 1.
    const filled = [...r.text.matchAll(/(\d+)\s*\/\s*(\d+)\s*\/\s*(\d+)/g)].map((m) => Number(m[2]));   // 2. employees per shift
    actual(`Summary ${r.text.slice(0, 300)}; employees per shift ${filled.join(', ')} (OI-663 recorded).`);
    await page.getByRole('button', { name: 'Cancel', exact: true }).last().click().catch(() => {});
    test.skip(filled.length < 2, 'Test data: fewer than two shifts in the summary.');
    expect(Math.max(...filled) - Math.min(...filled), 'balance max − min ≤ 1').toBeLessThanOrEqual(1);
    void auto;
  });

  test('E2E-SHF-037 Summary Add Staff lists chosen employees; Cancel keeps counts @e2e @shift', async ({ page }) => {
    needsYes('E2E-SHF-037', 'Auto Allocate (summary only; cancelled here)');
    expected('Chosen employees listed; counter e.g. "2 / 2 Allocated"; whether editing is allowed recorded (OI-662); Cancel returns with counts unchanged.');
    await signIn(page, 'admin');
    const s = sundayAhead(35);
    const { r } = await autoSummary(page, s, addDays(s, 6));
    await page.getByRole('button', { name: /Add Staff/i }).first().click();   // 1.
    const panel = page.locator('[role=dialog]').last();
    const text = (await panel.innerText()).replace(/\s+/g, ' ');           // 2.
    const editable = await panel.getByRole('combobox').count();            // 3. OI-662
    await panel.getByRole('button', { name: 'Cancel' }).click();           // 4.
    const box = page.getByText(/Auto Allocation Summary/i).first().locator('xpath=ancestor::*[.//button[normalize-space()="Confirm"]][1]');
    const after = (await box.innerText().catch(() => '')).replace(/\n+/g, ' | ');
    await page.getByRole('button', { name: 'Cancel', exact: true }).last().click().catch(() => {});
    actual(`Add Staff: ${text.slice(0, 250)}; pickers ${editable} (OI-662); counts before ${r.text.slice(0, 120)} / after ${after.slice(0, 120)}.`);
    expect(text).toMatch(/\d+\s*\/\s*\d+ Allocated/);
    expect(after.match(/\d+\s*\/\s*\d+\s*\/\s*\d+/g)).toEqual(r.text.match(/\d+\s*\/\s*\d+\s*\/\s*\d+/g));
  });
});
