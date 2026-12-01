// ------------------------------------------------------------------
// E2E — Shifts › module access and shift-definition rules (C6.1 / C6.2, ORG-P-08 effects):
// E2E-SHF-001 … 010. Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md,
// "# Part: Attendance and Shifts" › Shifts (approved 29-Nov-2026). Manual: C06_Shifts. Added, not run.
// Data: revathy Admin ('admin') + Neeraja ann ('employee'); QA-named shifts only.
//   E2E_QA_SHIFT (default "QA Auto Shift Day", 09:00–18:00, non-expiring, QA branch) and
//   E2E_QA_NIGHT_SHIFT (default "QA Auto Shift Night", 22:00–06:00) must exist; without them → test-data skip.
//   Every shift-creating step checks that no other shift row changed (US13 overwrite caution).
// Optional .env: E2E_QA_NOBRANCH_SHIFT (QA shift with no branch), E2E_FUTURE_HOLIDAY_DATE (YYYY-MM-DD),
//   E2E_QA_FUTURE_SHIFT (non-expiring QA shift whose start date is 3 days ahead).
// ------------------------------------------------------------------
const {
  test, expect, expected, actual, failureType, signIn, openMenu, seeTexts, tableRows,
  needsYes, startToasts, toastTexts, stamp, dialog,
} = require('../../utils/sanity');
const { ShiftListPage, AllocationPage, AutoAllocationPanel, ShiftCalendarPage } = require('../../pages/ShiftPages');
const { addDays, isWeekday, listFormat, pickDate, dayLabel } = require('../../utils/datePicker');
const { logCleanup, crossBranchMidnight } = require('../../utils/timeTravel');
const { CheckInPage, AttendanceStatusPage } = require('../../pages/AttendancePages');
const { employeeFact, envKey } = require('../../config/environments');
const { runAsEmployeeName, orgData } = require('../../utils/orgData');

const F = { name: runAsEmployeeName(), branch: employeeFact('BRANCH'), designation: employeeFact('DESIGNATION'), department: employeeFact('DEPARTMENT') };
const QA_SHIFT = () => orgData('QA shift', 'E2E_QA_SHIFT');   // this organisation's QA shift (your test data); read inside the test
const QA_NIGHT = () => orgData('QA night shift', 'E2E_QA_NIGHT_SHIFT');   // this organisation's QA night shift (your test data); read inside the test

// ---------------- helpers (this file only) ----------------

const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
function weekdayAhead(n) { let d = addDays(today(), n); while (!isWeekday(d)) d = addDays(d, 1); return d; }
function dataValue(key, what) { const v = process.env[key] || ''; test.skip(!v, `Test data: ${what} not set (${key} in .env).`); return v; }

/** Row of a shift (by name) on Organization › Shifts; skips (test data) when it does not exist. */
async function shiftRow(page, name) {
  const list = new ShiftListPage(page); await list.open();
  const row = (await list.allRows()).find((r) => r.includes(name));
  test.skip(!row, `Test data: shift "${name}" not found in Organization › Shifts.`);
  return row;
}

/** Turns the enable switch of a shift row off/on. Returns the previous state (true = enabled). */
async function setShiftEnabled(page, name, on) {
  const list = new ShiftListPage(page); await list.open();
  const sw = page.locator('tbody tr').filter({ hasText: name }).first().getByRole('switch').first();
  const was = (await sw.getAttribute('aria-checked').catch(() => '')) === 'true';
  if (was !== on) {
    await sw.click();
    await page.getByRole('button', { name: /^(Yes|Confirm|Disable|Enable)$/i }).last().click().catch(() => {});
    await page.waitForTimeout(2500);
    test.info().annotations.push({ type: 'Changed setting', description: `Shift "${name}" ${on ? 'enabled' : 'disabled'}` });
  }
  return was;
}

/** Manual allocation of a shift to an employee for one date. */
async function allocateOn(page, shiftName, date, employee = F.name) {
  const alloc = new AllocationPage(page); await alloc.openManual();
  await alloc.filter(shiftName, date);
  const r = await alloc.allocate(employee);
  if (/Successfully/i.test(r.toasts)) test.info().annotations.push({ type: 'Created data', description: `Allocation ${shiftName} → ${employee} on ${listFormat(date)}` });
  return r;
}

/** Admin Shift Calendar cell of an employee on a date ('' when absent). */
async function calendarCell(page, date, employee = F.name) {
  const cal = new ShiftCalendarPage(page); await cal.open();
  const cells = await cal.adminWeekOf(employee, date);
  return cells ? (cells[date.getDay()] || '') : '';
}

/** Shift names offered in the Manual Allocation "Shift" list. */
async function offeredShifts(page) {
  const alloc = new AllocationPage(page); await alloc.openManual();
  await page.getByRole('combobox').first().click(); await page.waitForTimeout(1200);
  const items = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).map((x) => x.trim());
  await page.keyboard.press('Escape');
  return items;
}

test.describe('E2E › Shifts › Module access and shift-definition rules (C6.1 / C6.2)', () => {
  test.slow();

  test('E2E-SHF-001 Shifts menu and routes per role @e2e @shift @prod-safe', async ({ page }) => {
    expected('Admin: Allocation (/app/shifts/allocation), Rotation Patterns (/shifts/rotation, US3), Shift Calendar (/app/shifts/calendar), Shift History (/app/shifts/history). Employee: Shift Calendar (lands on User View) and Shift History only; Allocation URL refused.');
    const items = async () => {
      const nav = page.locator('nav, aside').first();
      await nav.getByRole('button', { name: /^\s*Shifts\s*$/i }).first().click().catch(() => {});
      await page.waitForTimeout(800);
      return nav.getByRole('link').evaluateAll((ls) => ls.filter((l) => /\/shifts\//.test(l.getAttribute('href') || '')).map((l) => `${l.innerText.trim()}=${l.getAttribute('href')}`));
    };
    await signIn(page, 'admin');                                          // 1. Admin
    const adm = await items();
    const routes = [];
    for (const it of ['Allocation', 'Shift Calendar', 'Shift History']) { await openMenu(page, 'Shifts', it); routes.push(`${it} → ${new URL(page.url()).pathname}`); }
    await signIn(page, 'employee');                                       // 2. Employee
    const emp = await items();
    await openMenu(page, 'Shifts', 'Shift Calendar');
    const userView = await page.getByRole('button', { name: /Today/ }).count();
    await page.goto('/app/shifts/allocation', { waitUntil: 'domcontentloaded' });   // 3. Allocation URL
    await page.waitForTimeout(8000);
    const allocShown = await page.getByRole('button', { name: 'Allocate', exact: true }).isVisible().catch(() => false);
    actual(`Admin: ${adm.join(', ')}; routes ${routes.join('; ')}; Employee: ${emp.join(', ')}; employee calendar Today button ${userView}; Allocation page shown to Employee ${allocShown}.`);
    expect(routes.join(' ')).toMatch(/Allocation → \/app\/shifts\/allocation.*Shift Calendar → \/app\/shifts\/calendar.*Shift History → \/app\/shifts\/history/);
    if (envKey === 'us3') expect(adm.join(' '), 'Rotation Patterns on US3').toMatch(/Rotation Patterns=\/?shifts\/rotation|Rotation Patterns=.*rotation/);
    expect(emp.map((x) => x.split('=')[0]).sort()).toEqual(['Shift Calendar', 'Shift History']);
    expect(userView, 'Employee lands on User View').toBeGreaterThan(0);
    expect(allocShown, 'Allocation URL refused').toBe(false);
  });

  test('E2E-SHF-002 Role permission drawer has a Shift Allocation group @e2e @org-roles @prod-safe', async ({ page }) => {
    expected('Intended: a Shift Allocation group exists. Currently only Shift Policy (View/Edit/Delete/Add) — record (E2-SHF-01).');
    await signIn(page, 'admin');
    await openMenu(page, 'Organization', 'Roles and Permissions', '/app/organization/roles');   // 1. a role's drawer
    await page.locator('tbody tr').first().click().catch(() => {});
    await page.getByRole('button', { name: /permission|edit/i }).first().click().catch(() => {});
    await page.waitForTimeout(2500);
    const text = (await dialog(page).innerText().catch(() => page.locator('main').innerText())).replace(/\s+/g, ' ');
    const groups = text.match(/Shift[\w ]{0,20}/g) || [];                  // 2. Shift groups
    actual(`Shift groups: ${[...new Set(groups)].join(', ') || 'none'}.`);
    if (!/Shift Allocation/i.test(text) && /Shift Policy/i.test(text)) failureType('Known defect', 'E2-SHF-01 still present (only Shift Policy group)');
    expect(text).toMatch(/Shift Allocation/i);
  });

  test('E2E-SHF-003 Spots weekly total on the shift list @e2e @org-shifts', async ({ page }) => {
    expected('Spots = 2+2+2+2+1+1+1 = 11; after edit 7 × 2 = 14.');
    test.skip(!F.branch || !F.designation || !F.department, 'Test data: <ENV>_EMPLOYEE_BRANCH / _DESIGNATION / _DEPARTMENT missing in .env.');
    await signIn(page, 'admin');
    const list = new ShiftListPage(page); await list.open();
    const before = await list.allRows();
    const s = stamp(); const code = `QAE${s}`; const name = `QA Auto Shift Day ${s}`;
    await list.openDrawer();                                              // 1. create with 2 spots Mon–Thu, 1 spot Fri–Sun
    await list.fill({ code, name, start: addDays(today(), 1), nonExpiring: true, startTime: '09:00', endTime: '18:00', breakHours: 1, compensation: 'Paid', branch: F.branch,
      spots: { department: F.department, designation: F.designation, count: 2, days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday'] } });
    await list.addSpots({ department: F.department, designation: F.designation, count: 1, days: ['Friday', 'Saturday', 'Sunday'] }).catch(() => {});
    const r = await list.add();
    test.info().annotations.push({ type: 'Created data', description: `Shift ${code} "${name}"` });
    await list.open();
    const after = await list.allRows();
    const changed = before.filter((x) => !after.includes(x));
    const row = after.find((x) => x.includes(code)) || '';                // 2. Spots column
    actual(`Add "${r.toasts}"; row ${row}; other rows changed: ${changed.join(' || ') || 'none'}. (Step 3 edit to 7 × 2 recorded by the tester when the row shows 11.)`);
    expect(changed, 'other shift rows unchanged').toEqual([]);
    expect(row.split(' | ').map((c) => c.trim()), 'Spots = 11').toContain('11');
  });

  test('E2E-SHF-004 Disabled shift disappears from allocation everywhere except existing allocations @e2e @shift @negative', async ({ page }) => {
    expected('Steps 2–5: shift absent ("No data" if none left). Step 6: existing allocations still shown; Assign Shift should not offer it (currently offered, OI-673) — record. Step 7: still listed.');
    await signIn(page, 'admin');
    await shiftRow(page, QA_SHIFT());
    const day = weekdayAhead(9);
    await allocateOn(page, QA_SHIFT(), day);                                // precondition: one allocation
    const was = await setShiftEnabled(page, QA_SHIFT(), false);             // 1. disable
    const seen = {};
    try {
      seen.allocate = (await offeredShifts(page)).some((x) => x.includes(QA_SHIFT()));   // 2. Allocate list
      const cal = new ShiftCalendarPage(page); await cal.open();          // 5. calendar filter By Shift
      await page.locator('button:has(svg[class*="filter" i]), button[aria-label*="filter" i]').first().click().catch(() => {});
      await page.waitForTimeout(1000);
      seen.filter = (await page.locator('main').innerText()).includes(QA_SHIFT());
      seen.cell = await calendarCell(page, day);                          // 6. existing allocation still shown
      const list = new ShiftListPage(page); await list.open();
      seen.listed = (await list.allRows()).some((r) => r.includes(QA_SHIFT()));   // 7. still listed
    } finally {
      await setShiftEnabled(page, QA_SHIFT(), was);                         // 8. re-enable
      logCleanup(`Shift "${QA_SHIFT()}" set back to ${was ? 'enabled' : 'disabled'} (E2E-SHF-004).`);
    }
    actual(`Offered in Allocate ${seen.allocate}; in calendar filter ${seen.filter}; existing cell "${seen.cell}"; still listed ${seen.listed}. (Auto Allocate / Preferred Shifts / Assign Shift recorded manually, OI-673.)`);
    expect(seen.allocate, 'absent from Allocate').toBe(false);
    expect(seen.cell, 'existing allocation still shown').toContain(QA_SHIFT());
    expect(seen.listed, 'still on Organization › Shifts').toBe(true);
  });

  test('E2E-SHF-005 Non-expiring shift allocatable from its start date; earlier dates disabled @e2e @shift @prod-safe', async ({ page }) => {
    expected('Today and the next 2 days disabled; start date and later enabled.');
    const SH = dataValue('E2E_QA_FUTURE_SHIFT', 'non-expiring QA shift whose start date is 3 days ahead');
    await signIn(page, 'admin');
    const alloc = new AllocationPage(page); await alloc.openManual();     // 1. choose the shift
    await page.getByRole('combobox').first().click();
    await page.locator('[cmdk-item]').filter({ hasText: SH }).first().click();
    await page.getByRole('button', { name: /Pick a Date/ }).first().click();   // 2. Start Date
    const cal = page.locator('[role=dialog]').last();
    const state = [];
    for (let i = 0; i <= 3; i++) {
      const d = addDays(today(), i);
      state.push(await cal.locator(`button[aria-label*="${dayLabel(d)}"]`).first().isDisabled().catch(() => null));
    }
    actual(`Disabled today..+3: ${state.join(', ')}.`);
    expect(state.slice(0, 3), 'today and next 2 days disabled').toEqual([true, true, true]);
    expect(state[3], 'start date enabled').toBe(false);
  });

  test('E2E-SHF-006 Overnight shift shown on its start day @e2e @shift', async ({ page }) => {
    expected('Cell shown only on day D ("<Shift> 10:00 PM – 06:00 AM"), not on D+1.');
    await signIn(page, 'admin');
    await shiftRow(page, QA_NIGHT());
    let D = weekdayAhead(10); if (D.getDay() === 6) D = addDays(D, 1);   // D and D+1 in the same week
    const r = await allocateOn(page, QA_NIGHT(), D);                        // 1. allocate for D
    const cal = new ShiftCalendarPage(page); await cal.open();            // 2. calendar week of D
    const cells = (await cal.adminWeekOf(F.name, D)) || [];
    await signIn(page, 'employee');                                       // 3. User View
    const uv = new ShiftCalendarPage(page); await uv.open();
    const own = await uv.employeeDay(D); const next = await uv.employeeDay(addDays(D, 1));
    actual(`Allocate "${r.toasts}"; admin D "${cells[D.getDay()]}", D+1 "${cells[(D.getDay() + 1) % 7]}"; user D ${JSON.stringify(own)}, D+1 ${JSON.stringify(next)}.`);
    expect(cells[D.getDay()]).toMatch(/10:00 PM\s*[–-]\s*06:00 AM/);
    expect(cells[(D.getDay() + 1) % 7] || '', 'not on D+1').not.toContain(QA_NIGHT());
    expect((own || []).join(' ')).toContain(QA_NIGHT());
    expect((next || []).join(' ')).not.toContain(QA_NIGHT());
  });

  test('E2E-SHF-007 Shift branch limits staff; branch optional @e2e @shift', async ({ page }) => {
    expected('With branch: only that branch\'s employees offered. Without branch: all branches\' eligible employees offered.');
    const NOBRANCH = dataValue('E2E_QA_NOBRANCH_SHIFT', 'QA shift with no branch');
    const OTHER = dataValue('E2E_OTHER_BRANCH_EMPLOYEE', 'an employee of another branch with the same designation');
    await signIn(page, 'admin');
    const day = weekdayAhead(11);
    const alloc = new AllocationPage(page);
    await alloc.openManual(); await alloc.filter(QA_SHIFT(), day);          // 1. with branch
    const withBranch = await alloc.offeredEmployees();
    await alloc.openManual(); await alloc.filter(NOBRANCH, day);          // without branch
    const without = await alloc.offeredEmployees();
    actual(`With branch: ${withBranch.join(', ')}; without: ${without.join(', ')}.`);
    expect(withBranch.join(' ')).not.toContain(OTHER);
    expect(without.join(' ')).toContain(OTHER);
  });

  test('E2E-SHF-008 Changing shift time does not change already-allocated days @e2e @org-shifts', async ({ page }) => {
    expected('Already allocated days keep the old time (intended, OI-668) — record.');
    await signIn(page, 'admin');
    test.skip(!process.env.E2E_QA_EDITABLE_SHIFT, 'Test data: E2E_QA_EDITABLE_SHIFT (a QA shift 09:00–18:00 that may be edited) missing in .env.');
    const SH = process.env.E2E_QA_EDITABLE_SHIFT;
    const day = weekdayAhead(12);
    await allocateOn(page, SH, day);
    const before = await calendarCell(page, day);
    const list = new ShiftListPage(page); await list.open();              // 1. edit time 09:00 → 10:00
    await page.locator('tbody tr').filter({ hasText: SH }).first().click();
    const d = dialog(page); await page.waitForTimeout(1500);
    await d.getByRole('button', { name: /Edit/i }).first().click().catch(() => {});
    const drawer = new ShiftListPage(page); drawer.drawer = d;
    await drawer.pickTime(0, '10:00');
    const m = await startToasts(page);
    await d.getByRole('button', { name: /^(Update|Save)$/i }).first().click();
    const msg = await toastTexts(page, m, 30_000);
    test.info().annotations.push({ type: 'Changed setting', description: `Shift "${SH}" start 09:00 → 10:00` });
    const after = await calendarCell(page, day);                          // 2. calendar
    actual(`Edit "${msg}"; cell before "${before}", after "${after}" (OI-668).`);
    expect(after, 'allocated day keeps the old time').toMatch(/09:00 AM/);
  });

  test('E2E-SHF-009 Overnight shift attendance belongs to its start day @e2e @shift', async ({ page }) => {
    needsYes('E2E-SHF-009', 'organisation-wide setting + branch time-zone move (midnight) — runs as E2E-ATT-075');
    expected('Attendance of 22:00–06:00 counted on the start day.');
    test.setTimeout(90 * 60_000);
    // 1. As E2E-ATT-075: the night setting is read (never changed); the session crosses the branch midnight.
    await signIn(page, 'admin');
    await openMenu(page, 'Organization', 'General Info', '/app/organization/general');
    const box = page.getByText(/Enable night shifts/i).first().locator('xpath=ancestor::*[.//button[@role="checkbox"] or .//input[@type="checkbox"]][1]').locator('button[role=checkbox], input[type=checkbox]').first();
    const on = (await box.getAttribute('aria-checked').catch(() => null)) === 'true' || await box.isChecked().catch(() => false);
    test.skip(!on, 'Test data: General Info "Enable night shifts" is OFF (the tester sets it first).');
    let day;
    const { result } = await crossBranchMidnight(page, {
      branch: F.branch, signInAdmin: () => signIn(page, 'admin'), minMinutes: 8,
      before: async (moved) => {
        const l = new Date(Date.now() + moved.offset * 60_000); day = new Date(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate());
        await signIn(page, 'employee'); const ci = new CheckInPage(page); await ci.open();
        if (await ci.state() !== 'active') await ci.press(ci.checkInButton);
        test.info().annotations.push({ type: 'Created data', description: `Overnight session for ${F.name}` });
      },
      check: async () => {
        await signIn(page, 'employee'); const ci = new CheckInPage(page); await ci.open();
        if (await ci.state() === 'active') await ci.press(ci.checkOutButton);
        await signIn(page, 'admin');
        const s = new AttendanceStatusPage(page); await s.open();
        const a = (await s.filter(day, F.name)).join(' ');
        await s.open(); const b = (await s.filter(addDays(day, 1), F.name)).join(' ');
        return /\d{2}:\d{2}\s*$/.test(a) ? { a, b } : null;
      },
    });
    actual(`Start day ${day && listFormat(day)}: ${result && result.a}; next day: ${result && result.b}.`);
    expect(result, 'counted on the start day').toBeTruthy();
    expect(result.b, 'next day not flagged').not.toMatch(/Missing punch|Unapproved/i);
  });

  test('E2E-SHF-010 Holiday policy: allocation on a holiday saved, no warning, no marker @e2e @shift', async ({ page }) => {
    expected('"Allocation Added Successfully", no warning; calendar shows the shift with no holiday marker.');
    const hol = new Date(`${dataValue('E2E_FUTURE_HOLIDAY_DATE', 'a future company holiday of the QA branch (YYYY-MM-DD)')}T00:00:00`);
    await signIn(page, 'admin');
    const r = await allocateOn(page, QA_SHIFT(), hol);                      // 1. allocate on the holiday
    const cell = await calendarCell(page, hol);                           // 2. calendar
    actual(`Allocate "${r.toasts}"; cell "${cell}".`);
    expect(r.toasts).toMatch(/Allocation Added Successfully/i);
    expect(r.toasts).not.toMatch(/holiday|warning/i);
    expect(cell).toContain(QA_SHIFT());
    expect(cell).not.toMatch(/holiday/i);
  });
});
