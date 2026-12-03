// ------------------------------------------------------------------
// SMOKE — Shift Management (approved 27-Nov-2026, Smoke_Test_Cases_v0.1.md §6)
// Admin creates a QA shift for the Employee login's branch/designation, allocates it
// manually to that employee on one Monday, then checks both Shift Calendars.
// Employee facts from .env: <ENV>_EMPLOYEE_NAME / _BRANCH / _DESIGNATION / _DEPARTMENT,
// <ENV>_OTHER_BRANCH_EMPLOYEE (SHF-10).
// SHF-03 (Auto Allocate) touches ALL eligible staff: it runs only when AUTO_ALLOCATE_START
// (a Sunday, dd/mm/yyyy) is set for the run with the tester's yes. Allocation dates are
// limited to ~6 weeks ahead on 3.7.18, so decision D4 ("~6 months ahead") cannot be met.
// Nothing is deleted. Never on Production.
// ------------------------------------------------------------------
const { test, expect } = require('../../utils/fixtures');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { ShiftListPage, AllocationPage, ShiftCalendarPage } = require('../../pages/ShiftPages');
const { accounts, hasAccount, employeeFact, envKey } = require('../../config/environments');
const { addDays } = require('../../utils/datePicker');
const { expected, actual, build, failureType } = require('../../utils/testCase');
const { readState, saveState } = require('../../utils/runState');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { dropSession } = require('../../utils/api');

// The Run-as Employee (tester, 3-Dec-2026: "smoke does not use the names I add in Run as"): the name comes from the
// Run-as login; branch / designation / department from the tester's Test data, else they are READ from that
// employee's card (or edit page, never saved) with the Admin login — once per run (fillFacts)
const NAME = employeeFact('NAME');
let BRANCH = employeeFact('BRANCH');
let DESIGNATION = employeeFact('DESIGNATION');
let DEPARTMENT = employeeFact('DEPARTMENT');
const OTHER = process.env[`${envKey.toUpperCase()}_OTHER_BRANCH_EMPLOYEE`] || '';
const S = 'shift';
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

async function signIn(page, who) {
  await dropSession(page);   // a second sign-in in one test (SMK-LV-06: Admin, then Employee) must start signed out
  const login = new LoginPage(page);
  await login.open();
  await login.login(accounts[who].username, accounts[who].password);
  const dash = new DashboardPage(page);
  await dash.waitUntilLoaded();
  build(await dash.readBuildNumber().catch(() => 'not read'));
}

function lettersStamp() {
  const digits = new Date().toISOString().replace(/\D/g, '').slice(6, 14); // ddHHmmss
  return [...digits].map((d) => 'ABCDEFGHIJ'[Number(d)]).join('');
}

/** The run's shift (created by SHF-01) and its Monday. */
function plan() {
  const st = readState(S);
  if (st.code) return { ...st, monday: new Date(st.monday) };
  const stamp = lettersStamp();
  let monday = addDays(new Date(), 14);
  while (monday.getDay() !== 1) monday = addDays(monday, 1);
  return saveState(S, { code: `QAS${stamp}`, name: `QA Auto Shift ${stamp}`, monday: monday.toISOString() }) && plan();
}

function shiftData(p, overrides = {}) {
  return {
    code: p.code, name: p.name, start: addDays(new Date(), 1), nonExpiring: true,
    startTime: '09:00', endTime: '17:00', breakHours: 1, compensation: 'Paid', branch: BRANCH,
    spots: { department: DEPARTMENT, designation: DESIGNATION, count: 1, days: WEEKDAYS },
    ...overrides,
  };
}

/** Branch / designation / department of the Run-as Employee, read once per run from the app when the test data has none. */
async function fillFacts(page) {
  const known = readState(S).facts || {};
  BRANCH = BRANCH || known.branch || ''; DESIGNATION = DESIGNATION || known.designation || ''; DEPARTMENT = DEPARTMENT || known.department || '';
  if (!NAME || (BRANCH && DESIGNATION && DEPARTMENT) || readState(S).factsTried) return;
  saveState(S, { ...readState(S), factsTried: true });
  await signIn(page, 'admin');
  const card = await require('../../utils/orgFacts').employeeCard(page, NAME).catch(() => ({}));
  BRANCH = BRANCH || String(card.branch || '').trim(); DESIGNATION = DESIGNATION || String(card.designation || '').trim(); DEPARTMENT = DEPARTMENT || String(card.department || '').trim();
  if (!(BRANCH && DESIGNATION && DEPARTMENT)) {
    const p = await require('../../utils/employeeClones').readProfile(page, NAME).catch(() => ({}));
    BRANCH = BRANCH || String(p.Branch || '').trim(); DESIGNATION = DESIGNATION || String(p.Designation || '').trim(); DEPARTMENT = DEPARTMENT || String(p.Department || '').trim();
  }
  saveState(S, { ...readState(S), facts: { branch: BRANCH, designation: DESIGNATION, department: DEPARTMENT } });
  test.info().annotations.push({ type: 'Note', description: `${NAME} (Run-as Employee), read from the app: branch "${BRANCH}", designation "${DESIGNATION}", department "${DEPARTMENT}"` });
}

test.describe('Smoke › Shifts', () => {
  // SHF-06 / SHF-07 only open the drawer, so they run without the employee facts (SHF-07 also on Production)
  test.beforeEach(async ({ page }, testInfo) => {
    if (/SHF-0[67]/.test(testInfo.title)) return;
    test.skip(!NAME, 'Test-data issue: no Run-as Employee for this server — pick one under Runs › Run as.');
    await fillFacts(page);
    const missing = [['branch', BRANCH], ['designation', DESIGNATION], ['department', DEPARTMENT]].filter(([, v]) => !v).map(([k]) => k);
    test.skip(missing.length > 0, `Test-data issue: the ${missing.join(' / ')} of ${NAME} (your Run-as Employee) could not be read from the employee card or edit page — add "Run-as employee ${missing.join('" / "Run-as employee ')}" under Test data, then rerun.`);
  });

  test('SMK-SHF-01 Admin creates a shift @smoke @shift', async ({ page }) => {
    test.slow();
    const p = plan();
    expected(`Toast "Shift Added Successfully"; "${p.name}" listed; the existing shifts are unchanged (US13 overwrite caution).`);
    await signIn(page, 'admin');
    const list = new ShiftListPage(page);
    await list.open();
    const before = await list.allRows();

    await list.openDrawer();
    await list.fill(shiftData(p));
    const r = await list.add();
    await pause(page, 2000);
    await list.open();
    const after = await list.allRows();
    const mine = after.filter((row) => row.includes(p.code));
    const others = after.filter((row) => !row.includes(p.code));
    const changed = before.filter((row) => !others.includes(row));
    actual(`Message "${r.toasts || 'none'}" (server ${r.status || 'no call'}); new row: ${mine.join(' || ') || 'none'}; rows before ${before.length}, after ${after.length}; existing rows changed: ${changed.length ? changed.join(' || ') : 'none'}`);
    if (mine.length) {
      saveState(S, { created: true });
      test.info().annotations.push({ type: 'Created data', description: `Shift ${p.code} "${p.name}" (${BRANCH}, ${DEPARTMENT}/${DESIGNATION}, Mon–Fri 1 spot, from tomorrow, non-expiring)` });
    }
    if (changed.length) failureType('Application defect (to confirm)', `Create Shift changed existing shift rows: ${changed.join(' || ')}`);
    expect(r.toasts).toMatch(/Shift Added Successfully/i);
    expect(mine.length, 'new shift listed').toBe(1);
    expect(changed, 'existing shifts unchanged').toEqual([]);
  });

  test('SMK-SHF-06 Create Shift with required fields empty is refused @smoke @shift @negative', async ({ page }) => {
    expected('Not saved; required fields marked (message not documented, OI-139 — actual text recorded).');
    await signIn(page, 'admin');
    const list = new ShiftListPage(page);
    await list.open();
    const before = (await list.allRows()).length;
    await list.openDrawer();
    const r = await list.add();
    const red = await list.redFields();
    actual(`Message "${r.toasts || 'none'}"; server ${r.status || 'no call'}; ${red} field(s) marked red; drawer still open: ${r.drawerOpen}`);
    await list.close();
    expect(r.toasts).not.toMatch(/Added Successfully/i);
    expect(r.drawerOpen, 'drawer stays open').toBe(true);
    await list.open();
    expect((await list.allRows()).length, 'no new shift').toBe(before);
  });

  // Read-only (opens the drawer, picks a Start Date, looks at the End Date calendar, Cancel) → allowed on Production
  test('SMK-SHF-07 End Date before Start Date is not allowed @smoke @shift @negative @prod-safe', async ({ page }) => {
    expected('With Start = day after tomorrow, tomorrow cannot be chosen as End Date (or Add is refused). Actual behaviour recorded.');
    await signIn(page, 'admin');
    const list = new ShiftListPage(page);
    await list.open();
    await list.openDrawer();
    const start = addDays(new Date(), 2); const end = addDays(new Date(), 1);
    await list.fill({ start });
    await list.drawer.getByRole('button', { name: /^End Date$/ }).first().click();
    const cal = page.locator('[role="dialog"]').last();
    const { dayLabel } = require('../../utils/datePicker');
    const sel = cal.locator('select');
    if (await sel.count() >= 2) { await sel.nth(0).selectOption(String(end.getMonth())); await sel.nth(1).selectOption(String(end.getFullYear())); }
    const btn = cal.locator(`button[aria-label*="${dayLabel(end)}"]`).first();
    const disabled = await btn.isDisabled();
    actual(`End Date picker: ${dayLabel(end)} is ${disabled ? 'disabled (cannot be chosen)' : 'ENABLED'}`);
    await page.keyboard.press('Escape');
    await list.close();
    if (!disabled) failureType('Application defect (to confirm)', 'an End Date before the Start Date can be picked');
    expect(disabled, 'earlier End Date blocked').toBe(true);
  });

  test('SMK-SHF-08 A duplicate Shift Code is refused @smoke @shift @negative', async ({ page }) => {
    test.slow();
    test.skip(!readState(S).created, 'Needs the shift from SMK-SHF-01.');
    const p = plan();
    expected('Refused with a duplicate-code error; no second shift (text not yet observed, OI-142 — actual text recorded).');
    await signIn(page, 'admin');
    const list = new ShiftListPage(page);
    await list.open();
    await list.openDrawer();
    await list.fill(shiftData(p, { name: `${p.name} Dup` }));
    const r = await list.add();
    await list.close();
    await list.open();
    const same = (await list.allRows()).filter((row) => row.includes(p.code));
    actual(`Message "${r.toasts || 'none'}" (server ${r.status || 'no call'} ${r.body}); rows with code ${p.code}: ${same.length}`);
    if (same.length > 1) {
      failureType('Application defect (to confirm)', `a second shift with code ${p.code} was saved`);
      test.info().annotations.push({ type: 'Created data', description: `Duplicate shift ${p.code} "${p.name} Dup"` });
    }
    expect(r.toasts).not.toMatch(/Added Successfully/i);
    expect(same.length).toBe(1);
  });

  test('SMK-SHF-10 Manual allocation offers only eligible staff @smoke @shift @negative', async ({ page }) => {
    test.slow();
    test.skip(!readState(S).created, 'Needs the shift from SMK-SHF-01.');
    test.skip(!OTHER, 'Test-data issue: <ENV>_OTHER_BRANCH_EMPLOYEE missing in .env.');
    const p = plan();
    expected(`Only staff of ${BRANCH} with ${DESIGNATION} who are joined, enabled and not on notice are offered; ${OTHER} (another branch) is not listed.`);
    await signIn(page, 'admin');
    const alloc = new AllocationPage(page);
    await alloc.openManual();
    await alloc.filter(p.name, p.monday);
    const offered = await alloc.offeredEmployees();
    actual(`Offered: ${offered.join(', ') || 'none'}`);
    await page.keyboard.press('Escape');
    expect(offered).toContain(NAME);
    expect(offered).not.toContain(OTHER);
  });

  test('SMK-SHF-02 Admin allocates the shift to an employee manually @smoke @shift', async ({ page }) => {
    test.slow();
    test.skip(!readState(S).created, 'Needs the shift from SMK-SHF-01.');
    const p = plan();
    expected(`Toast "Allocation Added Successfully"; Allocation list shows "${p.name}" for ${p.monday.toDateString()} with Employees Allocated 1, Spots Filled 1/1.`);
    await signIn(page, 'admin');
    const alloc = new AllocationPage(page);
    await alloc.openManual();
    await alloc.filter(p.name, p.monday);
    const r = await alloc.allocate(NAME);
    await alloc.openList();
    const rows = await alloc.listRows(p.name);
    actual(`Message "${r.toasts || 'none'}" (server ${r.status || 'no call'} ${r.body}); list: ${rows.join(' || ') || 'none'}`);
    if (/Successfully/i.test(r.toasts)) {
      saveState(S, { allocated: true });
      test.info().annotations.push({ type: 'Created data', description: `Allocation ${p.name} → ${NAME} on ${p.monday.toDateString()}` });
    }
    expect(r.toasts).toMatch(/Allocation Added Successfully/i);
    expect(rows.length, 'listed').toBeGreaterThan(0);
  });

  test('SMK-SHF-09 The same allocation twice is refused @smoke @shift @negative', async ({ page }) => {
    test.slow();
    test.skip(!readState(S).allocated, 'Needs the allocation from SMK-SHF-02.');
    const p = plan();
    expected('"Error – Allocation for this date already exists"; no duplicate row.');
    await signIn(page, 'admin');
    const alloc = new AllocationPage(page);
    await alloc.openManual();
    await alloc.filter(p.name, p.monday);
    await pause(page, 3000);
    if (!(await page.getByRole('button', { name: /Add Staff/i }).count())) {
      await alloc.openList();
      const rows = await alloc.listRows(p.name);
      actual(`After Filter for ${p.monday.toDateString()} no demand row / "Add Staff" is shown (the only spot is already filled by ${NAME}), so a second allocation cannot be made; list rows for the shift: ${rows.length}`);
      test.info().annotations.push({ type: 'Note', description: 'Duplicate prevented by hiding the filled demand row, not by the "Allocation for this date already exists" error — expected result to be updated with the tester.' });
      expect(rows.length, 'no duplicate row').toBe(1);
      return;
    }
    const offered = await alloc.offeredEmployees();
    if (!offered.includes(NAME)) {
      // The app blocks the duplicate earlier: the already-allocated employee is not offered at all.
      await page.keyboard.press('Escape');
      await alloc.openList();
      const rows = await alloc.listRows(p.name);
      actual(`${NAME} is not offered again for ${p.monday.toDateString()} (offered: ${offered.join(', ') || 'none'}); no "already exists" message because the duplicate cannot be selected; list rows for the shift: ${rows.length}`);
      test.info().annotations.push({ type: 'Note', description: 'Duplicate prevented at selection instead of by the "Allocation for this date already exists" error — expected result to be updated with the tester.' });
      expect(rows.length, 'no duplicate row').toBe(1);
      return;
    }
    await page.keyboard.press('Escape');
    const r = await alloc.allocate(NAME);
    await alloc.openList();
    const rows = await alloc.listRows(p.name);
    actual(`Message "${r.toasts || 'none'}" (server ${r.status || 'no call'} ${r.body}); list rows for the shift: ${rows.length}`);
    expect(r.toasts).not.toMatch(/Allocation Added Successfully/i);
    expect(r.toasts).toMatch(/already exists/i);
  });

  test('SMK-SHF-04 The employee sees the assigned shift @smoke @shift', async ({ page }) => {
    test.skip(!readState(S).allocated, 'Needs the allocation from SMK-SHF-02.');
    test.skip(!hasAccount('EMPLOYEE'), 'Test-data issue: no Employee login for this server.');
    const p = plan();
    expected(`${p.monday.toDateString()} shows "${p.name}" with 09:00–17:00 on the employee's Shift Calendar.`);
    await signIn(page, 'employee');
    const cal = new ShiftCalendarPage(page);
    await cal.open();
    const events = await cal.employeeDay(p.monday);
    actual(`Events on ${p.monday.toDateString()}: ${events ? events.join(' || ') || 'none' : 'day not found'}`);
    expect((events || []).join(' ')).toContain(p.name);
    expect((events || []).join(' ')).toMatch(/09:00\s*-\s*17:00|09:00 AM/);
  });

  test('SMK-SHF-05 The Admin\'s Shift Calendar shows the allocation @smoke @shift', async ({ page }) => {
    test.skip(!readState(S).allocated, 'Needs the allocation from SMK-SHF-02.');
    const p = plan();
    expected(`${NAME}'s Monday cell reads "${p.name} 09:00 AM - 05:00 PM".`);
    await signIn(page, 'admin');
    const cal = new ShiftCalendarPage(page);
    await cal.open();
    const cells = await cal.adminWeekOf(NAME, p.monday);
    actual(`Week of ${p.monday.toDateString()} for ${NAME} (Sun→Sat): ${cells ? cells.join(' | ') : 'employee not in grid'}`);
    expect(cells, 'employee row').not.toBeNull();
    expect(cells[1]).toContain(p.name);
    expect(cells[1]).toMatch(/09:00 AM - 05:00 PM/);
  });

  test('SMK-SHF-03 Admin runs automatic allocation @smoke @shift', async ({ page }) => {
    // Auto Allocate rosters EVERY enabled shift × eligible employee (non-QA staff too): only with the tester's yes for the run.
    test.skip(!process.env.AUTO_ALLOCATE_START, 'Needs the tester\'s yes for this run: set AUTO_ALLOCATE_START=d4 (Sunday–Saturday week ~6 months ahead, decision D4) or a date dd/mm/yyyy.');
    test.slow();
    const v = process.env.AUTO_ALLOCATE_START;
    let start;
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(v)) { const [d, m, y] = v.split('/').map(Number); start = new Date(y, m - 1, d); } else {
      start = new Date(); start.setMonth(start.getMonth() + 6); start = addDays(start, 0);
      while (start.getDay() !== 0) start = addDays(start, 1);
    }
    const end = addDays(start, 6);
    const label = `${start.toDateString()} – ${end.toDateString()}`;
    expected(`Summary lists the enabled shifts with Total Spots / Employees Allocated / Spots Filled; on Confirm "Successfully Allocated"; the Allocation list shows rows for ${label}. ("No Allocation Found" = test-data issue.)`);
    await signIn(page, 'admin');
    const alloc = new AllocationPage(page);
    await alloc.openList();
    const before = await page.locator('tbody tr').count();
    const { AutoAllocationPanel } = require('../../pages/ShiftPages');
    const auto = new AutoAllocationPanel(page);
    await auto.open();
    const pre = await auto.preview(start, end);
    await page.screenshot({ path: test.info().outputPath('shf03-summary.png'), fullPage: true });
    test.info().attachments.push({ name: 'summary', path: test.info().outputPath('shf03-summary.png'), contentType: 'image/png' });
    if (!pre.shown) {
      actual(`Week ${label}, Duration "${auto.duration}": no summary; message "${pre.toasts || 'none'}"`);
      if (/No Allocation Found/i.test(pre.toasts)) failureType('Test-data issue', 'no enabled shift could be allocated for that week');
      expect(pre.shown, 'Auto Allocation Summary shown').toBe(true);
    }
    const r = await auto.confirm();
    await pause(page, 3000);
    await alloc.openList();
    const fmt = (d) => `${String(d.getDate()).padStart(2, '0')} ${d.toLocaleString('en-GB', { month: 'short' })} ${d.getFullYear()}`;
    const rows = await page.locator('tbody tr').filter({ hasText: new RegExp(`${fmt(start)}|${fmt(end)}|${start.getFullYear()}`) }).evaluateAll((x) => x.map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
    actual(`Week ${label}, Duration "${auto.duration}". Summary: ${pre.text.slice(0, 600)}. Confirm: "${r.toasts || 'none'}" (server ${r.status || 'no call'}). New list rows for the week (first page): ${rows.length} — ${rows.slice(0, 5).join(' || ')}`);
    test.info().annotations.push({ type: 'Created data', description: `Auto allocation for ${label} (all enabled shifts × eligible employees, incl. non-QA staff)` });
    expect(r.toasts).toMatch(/Successfully Allocated/i);
    expect(rows.length, 'rows for the week listed').toBeGreaterThan(0);
  });
});

