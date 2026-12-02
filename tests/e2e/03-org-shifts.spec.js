// ------------------------------------------------------------------
// E2E — Organization (part 2) › Shifts (ORG-P-08, -M1, -M1a, -M1b, -M2, -M3) and WF-15.
// Cases E2E-ORGP-001 … 029 and 116 of E2E_Test_Cases_v0.1.md (approved 29-Nov-2026).
// Reference: UserManual/Manual/B01_Organization_Setup.md (line 1960 onwards). Added, not run.
//
// Data: shift definitions in the QA Auto organisation ('qaAdmin'); cases that allocate a shift
// (overnight, branch picker, disable, leave, delete, WF-15) use your organisation ('admin') with QA-named
// shifts and the Run-as employee (name / branch / department / designation from the run's test data).
// Read-only cases sign in as the QA Auto Admin when that login exists, else as the Admin
// (Production: read-only cases only, @prod-safe).
// .env keys used here: E2E_QA_BRANCH (else your Test Data "QA branch", else created), E2E_QA_DEPARTMENT,
// E2E_QA_DESIGNATION (QA Auto masters for spot rows), E2E_EMPTY_ORG_USER / E2E_EMPTY_ORG_PASSWORD
// (an organisation with no shifts, for the empty state).
// ------------------------------------------------------------------
const {
  test, expect, expected, actual, failureType, signIn, openMenu, tableHeaders, tableRows,
  needsYes, startToasts, toastTexts, dialog, stamp,
} = require('../../utils/sanity');
const { ShiftListPage, AllocationPage, AutoAllocationPanel, ShiftCalendarPage } = require('../../pages/ShiftPages');
const { ApplyLeavePage, LeaveStatusPage } = require('../../pages/LeavePages');
const { AttendanceStatusPage, CheckInPage } = require('../../pages/AttendancePages');
const { LoginPage } = require('../../pages/LoginPage');
const { addDays, isWeekday, pickDate, dayLabel } = require('../../utils/datePicker');
const { hasAccount, employeeFact, needEmployee, orgName } = require('../../config/environments');
const { crossBranchMidnight, logCleanup } = require('../../utils/timeTravel');
const { ShiftPolicyListPage } = require('../../pages/OrganizationPolicyPages');
const { qaMaster, ensureQaMasters, ensureQaMastersOn } = require('../../utils/orgOptions');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)
const TENANT = useTenantLeaveTypes(test);   // TENANT.leaveType: a leave type the Run-as Employee holds a balance in (Test Data "Leave type", else found / created)

const QA_BRANCH = qaMaster('branch', 'E2E_QA_BRANCH');   // the tester's own QA branch (test data "QA branch")
const QA_DEPT = qaMaster('department', 'E2E_QA_DEPARTMENT');
const QA_DESIG = process.env.E2E_QA_DESIGNATION || '';
const F = { get name() { return needEmployee('NAME', 'shift allocation cases allocate the Run-as employee'); }, branch: employeeFact('BRANCH'), department: employeeFact('DEPARTMENT'), designation: employeeFact('DESIGNATION') };
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const SHIFT_ROUTE = '/app/organization/shiftpolicy';

// ---------------- helpers (only for this file) ----------------

/** Read-only cases: QA Auto Admin when configured, else the Admin. */
const readWho = () => (hasAccount('QAADMIN') ? 'qaAdmin' : 'admin');

/** Signs in and opens Organization › Shifts from the sidebar. Returns the ShiftListPage. */
async function openShifts(page, who = readWho()) {
  await signIn(page, who);
  await openMenu(page, 'Organization', 'Shifts', SHIFT_ROUTE);
  const list = new ShiftPolicyListPage(page);
  await expect(list.createButton).toBeVisible({ timeout: 120_000 });
  await pause(page, 2000);
  return list;
}

function needQaMasters() {
  test.skip(!QA_DEPT || !QA_DESIG, 'Test data: E2E_QA_DEPARTMENT / E2E_QA_DESIGNATION (QA Auto department and designation for spot rows) not set in .env.');
}
function needEmployeeFacts() {
  needEmployee('NAME', 'shift allocation cases allocate the Run-as employee');
  test.skip(!F.branch || !F.department || !F.designation, 'Test data: the Run-as employee\'s branch / department / designation missing (test data or <ENV>_EMPLOYEE_BRANCH / _DEPARTMENT / _DESIGNATION in .env).');
}

const weekdayAhead = (n) => { let d = addDays(new Date(), n); while (!isWeekday(d)) d = addDays(d, 1); return d; };

/** Form data of a QA shift. org = 'qa' (QA Auto masters) or 'own' (the Run-as employee's branch / masters). */
function shiftData(label, org = 'qa', overrides = {}) {
  const s = stamp();
  const masters = org === 'qa' ? { branch: QA_BRANCH, department: QA_DEPT, designation: QA_DESIG } : F;
  return {
    code: `QAE${label}${s}`.slice(0, 20), name: `QA Auto ${label} ${s}`,
    start: addDays(new Date(), 1), nonExpiring: true, startTime: '09:00', endTime: '17:00', breakHours: 1,
    compensation: 'Paid', branch: masters.branch,
    spots: { department: masters.department, designation: masters.designation, count: 2, days: DAYS },
    ...overrides,
  };
}

/** Creates one QA shift on the open list page. Returns { ...data, toasts, status, created, row }. */
async function createShift(page, data) {
  const list = new ShiftListPage(page);
  await list.open();
  await list.openDrawer();
  await list.fill(data);
  const r = await list.add();
  if (r.drawerOpen) await list.close();
  await list.open();
  const row = (await list.allRows()).find((x) => x.includes(data.code)) || '';
  if (row) test.info().annotations.push({ type: 'Created data', description: `Shift ${data.code} "${data.name}" ${data.startTime}–${data.endTime} (${data.branch || 'no branch'})` });
  return { ...data, toasts: r.toasts, status: r.status, created: !!row, row, drawerOpen: r.drawerOpen };
}

/** The shift list row element of a code. */
const rowOf = (page, code) => new ShiftPolicyListPage(page).row(code);

/** Opens the pencil (edit) of a row; returns the dialog. */
async function openEdit(page, code) {
  return new ShiftPolicyListPage(page).openEdit(code);
}

/** Clicks the trash of a row. */
async function clickTrash(page, code) {
  await new ShiftPolicyListPage(page).clickTrash(code);
}

/** Text of each option of the open dropdown / select. */
async function openOptions(page, opener) {
  const tag = await opener.evaluate((e) => e.tagName).catch(() => '');
  if (tag === 'SELECT') return opener.locator('option').allInnerTexts();
  await opener.click(); await page.waitForTimeout(700);
  const opts = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).map((t) => t.trim()).filter(Boolean);
  await page.keyboard.press('Escape').catch(() => {});
  return opts;
}

/** Manual allocation of a shift to an employee on a date (Admin of your organisation). */
async function allocateOn(page, shiftName, date, employee = F.name) {
  const alloc = new AllocationPage(page);
  await alloc.openManual();
  await alloc.filter(shiftName, date);
  const r = await alloc.allocate(employee);
  if (/Success/i.test(r.toasts)) test.info().annotations.push({ type: 'Created data', description: `Allocation ${shiftName} → ${employee} on ${date.toDateString()}` });
  return r;
}

/** Shift names offered by the Shift dropdown of Manual Allocation. */
async function shiftsOfferedInAllocate(page) {
  const alloc = new AllocationPage(page); await alloc.openManual();
  await page.getByRole('combobox').first().click(); await pause(page, 1200);
  const names = (await page.locator('[cmdk-item]').allInnerTexts()).map((t) => t.trim());
  await page.keyboard.press('Escape');
  return names;
}

test.describe('E2E › Organization › Shifts', () => {
  // the tester's own QA items for this file — created (QA-named) only when this organisation does not have them
  test.beforeAll(async ({ browser }) => { await ensureQaMasters(browser, { branch: QA_BRANCH, department: QA_DEPT }, 'qaAdmin'); });
  test.slow();

  // ======================= ORG-P-08 Shift Policy =======================

  test('E2E-ORGP-001 Shift list page: header, columns, sort, row actions @e2e @org-shifts @prod-safe', async ({ page }) => {
    expected('Route /app/organization/shiftpolicy; sidebar "Shifts", title "Shift"; help "Define and manage work shifts and their timings for your organization"; Create Shift top right; columns Shift Code, Shift Name, Department, Designation, Spots, Start Time, End Time; Code / Name sort; pencil + trash per row; no Status column.');
    const list = await openShifts(page);
    // 1. route and title
    const url = page.url();
    const title = await list.title.isVisible().catch(() => false);
    // 2. hover the help icon
    await list.helpIcon.hover().catch(() => {});
    const help = await list.helpText('Define and manage work shifts and their timings for your organization').isVisible({ timeout: 5000 }).catch(() => false);
    // 3. columns
    const headers = await tableHeaders(page);
    // 4. sort Shift Code then Shift Name
    const firstCodes = async () => list.firstColumnCells.allInnerTexts();
    const before = await firstCodes();
    await list.header('Shift Code').click(); await pause(page, 1500);
    const asc = await firstCodes();
    await list.header('Shift Code').click(); await pause(page, 1500);
    const desc = await firstCodes();
    await list.header('Shift Name').click(); await pause(page, 1500);
    // 5. row actions (trailing column)
    const row = list.rows.first();
    await row.locator('td').last().scrollIntoViewIfNeeded().catch(() => {});
    const actions = await row.locator('td').last().locator('button, svg').count();
    actual(`URL ${url}; title "Shift" ${title}; help ${help}; columns ${headers.join(' | ')}; codes before ${before.slice(0, 3)} asc ${asc.slice(0, 3)} desc ${desc.slice(0, 3)}; trailing-column icons ${actions}.`);
    expect(url).toContain(SHIFT_ROUTE);
    expect(await list.sidebarLink.count()).toBeGreaterThan(0);
    expect(title).toBe(true);
    expect(help).toBe(true);
    for (const h of ['Shift Code', 'Shift Name', 'Department', 'Designation', 'Spots', 'Start Time', 'End Time']) expect(headers.join('|')).toContain(h);
    expect(headers.join('|'), 'no Status column').not.toMatch(/Status/i);
    if (asc.length > 1) expect(asc, 'sort changes the order both ways').not.toEqual(desc);
    expect(actions, 'pencil and trash').toBeGreaterThanOrEqual(2);
  });

  test('E2E-ORGP-002 Column chooser hides / shows columns @e2e @org-shifts @prod-safe', async ({ page }) => {
    expected('Unticked columns disappear and reappear on re-tick; table never breaks; whether the choice persists after reload is recorded.');
    const list = await openShifts(page);
    const chooser = list.columnChooser;
    const toggle = async (name) => {
      await chooser.click(); await page.waitForTimeout(600);
      await list.columnToggle(name).click();
      await page.keyboard.press('Escape'); await page.waitForTimeout(600);
    };
    const all = await tableHeaders(page);
    await toggle('Designation'); await toggle('Spots');
    const hidden = await tableHeaders(page);
    await toggle('Designation'); await toggle('Spots');
    const back = await tableHeaders(page);
    await toggle('Spots');
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 5000);
    const afterReload = await tableHeaders(page);
    await toggle('Spots').catch(() => {});
    const rows = (await tableRows(page)).length;
    actual(`All: ${all.join(' | ')}. Hidden: ${hidden.join(' | ')}. Re-ticked: ${back.join(' | ')}. After reload (Spots hidden before): ${afterReload.join(' | ')} — persists: ${!afterReload.includes('Spots')}. Rows ${rows}.`);
    expect(hidden).not.toContain('Designation');
    expect(hidden).not.toContain('Spots');
    expect(back).toEqual(all);
    expect(rows, 'table still shows rows').toBeGreaterThan(0);
  });

  test('E2E-ORGP-003 Empty state when no shifts @e2e @org-shifts', async ({ page }) => {
    expected('Table area shows "No shifts added yet. How about we create a new one?"; Create Shift still enabled.');
    const user = process.env.E2E_EMPTY_ORG_USER; const pass = process.env.E2E_EMPTY_ORG_PASSWORD;
    if (user && pass) {
      const login = new LoginPage(page); await login.open(); await login.login(user, pass);
      await pause(page, 6000);
      await openMenu(page, 'Organization', 'Shifts', SHIFT_ROUTE);
    } else {
      await openShifts(page, 'qaAdmin');
    }
    const list = new ShiftPolicyListPage(page);
    const rows = await list.rows.filter({ hasNotText: /No shifts/i }).count();
    test.skip(rows > 0, 'Test data: the organisation has shifts; set E2E_EMPTY_ORG_USER / E2E_EMPTY_ORG_PASSWORD (a QA organisation without shifts).');
    const msg = await list.emptyMessage.isVisible({ timeout: 30_000 }).catch(() => false);
    const enabled = await list.createButton.isEnabled();
    actual(`Empty message shown ${msg}; Create Shift enabled ${enabled}.`);
    expect(msg).toBe(true);
    expect(enabled).toBe(true);
  });

  test('E2E-ORGP-004 Department / Designation "+1" display and weekly Spots total @e2e @org-shifts @prod-safe', async ({ page }) => {
    expected('Department and Designation show the first value + "+1"; Spots = 2+2+2+2+1+1+1 = 11; a shift with 2 on every day shows 14.');
    test.skip(!process.env.E2E_SHIFT_TWO_DEPTS, 'Test data: E2E_SHIFT_TWO_DEPTS (code of a QA shift with spot rows for 2 departments / 2 designations, Mon–Thu 2, Fri–Sun 1) not set in .env.');
    await openShifts(page);
    const list = new ShiftListPage(page);
    const rows = await list.allRows();
    const row = rows.find((r) => r.includes(process.env.E2E_SHIFT_TWO_DEPTS)) || '';
    const full = process.env.E2E_SHIFT_FOURTEEN ? rows.find((r) => r.includes(process.env.E2E_SHIFT_FOURTEEN)) || '' : '';
    const cells = row.split(' | ');
    actual(`Row: ${row || 'not found'}. 2-every-day shift row: ${full || 'not set (E2E_SHIFT_FOURTEEN)'}.`);
    expect(row, 'QA shift listed').not.toBe('');
    expect(cells[2] || '', 'Department first value +1').toMatch(/\+1/);
    expect(cells[3] || '', 'Designation first value +1').toMatch(/\+1/);
    expect((cells[4] || '').trim()).toBe('11');
    if (full) expect((full.split(' | ')[4] || '').trim()).toBe('14');
  });

  test('E2E-ORGP-005 Add Shift drawer opens with all fields and defaults; Close / Cancel save nothing @e2e @org-shifts @prod-safe', async ({ page }) => {
    expected('Drawer "Add Shift": Shift Code*, Shift Name*, Start Date*, Non-Expiring unticked, End Date*, Start/End Time* "Pick a Time", Break Hours 1 hr / Minutes 0 min, Compensation* "Select Compensation", Branch "Select", Enable/Disable On, Add Spots, Cancel, Add; no shift-type field; X and Cancel close and nothing is added.');
    const list = await openShifts(page);
    const before = await list.allRows();
    await list.openDrawer();
    const d = list.drawer;
    const text = (await d.innerText()).replace(/\s+/g, ' ');
    const selects = await d.locator('select').evaluateAll((s) => s.map((x) => x.options[x.selectedIndex] ? x.options[x.selectedIndex].text : ''));
    const nonExp = await list.nonExpiring().getAttribute('aria-checked').catch(() => null) ?? String(await list.nonExpiring().isChecked().catch(() => ''));
    const sw = await list.enableSwitch().getAttribute('aria-checked').catch(() => '');
    const timePh = await list.timeInputs().count();
    // 3. Close (X)
    await list.closeButton().click().catch(() => page.keyboard.press('Escape'));
    await pause(page, 1000);
    const closedByX = !(await d.isVisible().catch(() => false));
    // 4. reopen, type a code, Cancel
    await list.openDrawer();
    await list.codeInput().fill(`QAX${stamp()}`);
    await list.cancelButton().click();
    await pause(page, 1000);
    const closedByCancel = !(await d.isVisible().catch(() => false));
    await list.open();
    const after = await list.allRows();
    actual(`Drawer text: ${text.slice(0, 400)}. Break selects ${selects.join(' / ')}; Non-Expiring ${nonExp}; switch ${sw}; "Pick a Time" ×${timePh}. X closed ${closedByX}, Cancel closed ${closedByCancel}; rows ${before.length} → ${after.length}.`);
    for (const t of ['Add Shift', 'Shift Code', 'Shift Name', 'Start Date', 'Non-Expiring', 'End Date', 'Start Time', 'End Time', 'Break Duration', 'Compensation', 'Branch', 'Add Spots', 'Cancel', 'Add']) expect(text).toContain(t);
    expect(text).toContain('Select Compensation');
    expect(text, 'no shift-type field').not.toMatch(/Shift Type/i);
    expect(selects.join('|')).toMatch(/1 hr/);
    expect(selects.join('|')).toMatch(/0 min/);
    expect(String(nonExp)).not.toBe('true');
    expect(sw).toBe('true');
    expect(timePh).toBe(2);
    expect(closedByX && closedByCancel).toBe(true);
    expect(after.length).toBe(before.length);
  });

  test('E2E-ORGP-006 Dropdown option lists of Add Shift @e2e @org-shifts @prod-safe', async ({ page }) => {
    expected('Hours 0 hr … 12 hr (13); Minutes 0 min … 59 min (60); Compensation exactly Paid · Unpaid; Branch = every branch, no "All", default empty.');
    const list = await openShifts(page);
    await openMenu(page, 'Organization', 'Branch', '/app/organization/branches');
    const branches = (await page.locator('tbody tr td:first-child').allInnerTexts()).map((x) => x.trim()).filter(Boolean);
    await list.open(); await list.openDrawer();
    const d = list.drawer;
    const hours = await openOptions(page, d.locator('select').nth(0));
    const minutes = await openOptions(page, d.locator('select').nth(1));
    const comp = await openOptions(page, d.getByRole('combobox').filter({ hasText: /Compensation/ }).first());
    const branchBox = d.getByRole('combobox').filter({ hasText: /^Select$/ }).last();
    const branchDefault = (await branchBox.innerText().catch(() => '')).trim();
    const branchOpts = await openOptions(page, branchBox);
    await list.close();
    actual(`Hours (${hours.length}) ${hours[0]}…${hours[hours.length - 1]}; Minutes (${minutes.length}) ${minutes[0]}…${minutes[minutes.length - 1]}; Compensation ${comp.join(', ')}; Branch default "${branchDefault}", options ${branchOpts.join(', ')}; branches page ${branches.join(', ')}.`);
    expect(hours.length).toBe(13);
    expect(hours[0]).toMatch(/^0 hr/); expect(hours[12]).toMatch(/^12 hr/);
    expect(minutes.length).toBe(60);
    expect(minutes[0]).toMatch(/^0 min/); expect(minutes[59]).toMatch(/^59 min/);
    expect(comp).toEqual(['Paid', 'Unpaid']);
    expect(branchOpts).not.toContain('All');
    expect(branchDefault).toMatch(/^Select$/);
    for (const b of branches) expect(branchOpts.join('|')).toContain(b);
  });

  test('E2E-ORGP-007 Date pickers: past Start Date and End Date ≤ Start Date disabled @e2e @org-shifts @prod-safe', async ({ page }) => {
    expected('Past days disabled in Start Date; year list 1925–2300; End Date every day up to and including D disabled; D+1 selectable.');
    const list = await openShifts(page);
    await list.openDrawer();
    const d = list.drawer;
    const day = (x) => list.calendarDay(dayLabel(x));
    const yesterday = addDays(new Date(), -1);
    const D = addDays(new Date(), 3);
    await list.startDateButton().click();
    const cal = page.locator('[role=dialog]').last();
    const years = await cal.locator('select').nth(1).locator('option').allInnerTexts().catch(() => []);
    if (yesterday.getMonth() !== new Date().getMonth()) await cal.locator('select').nth(0).selectOption(String(yesterday.getMonth())).catch(() => {});
    const ydis = await day(yesterday).isDisabled().catch(() => null);
    await page.keyboard.press('Escape').catch(() => {});
    if (!(await d.isVisible().catch(() => false))) await list.openDrawer();
    await pickDate(page, list.startDateButton(), D);
    await list.endDateButton().click();
    const ec = page.locator('[role=dialog]').last();
    const sel = ec.locator('select');
    if (await sel.count() >= 2) { await sel.nth(0).selectOption(String(D.getMonth())); await sel.nth(1).selectOption(String(D.getFullYear())); }
    const dDis = await day(D).isDisabled().catch(() => null);
    const dm1Dis = await day(addDays(D, -1)).isDisabled().catch(() => null);
    const dp1Dis = await day(addDays(D, 1)).isDisabled().catch(() => null);
    await page.keyboard.press('Escape').catch(() => {});
    await list.close().catch(() => {});
    actual(`Start Date: yesterday disabled ${ydis}; years ${years[0]}–${years[years.length - 1]}. End Date with Start ${D.toDateString()}: D disabled ${dDis}, D-1 ${dm1Dis}, D+1 ${dp1Dis}.`);
    expect(ydis).toBe(true);
    expect(years[0]).toBe('1925'); expect(years[years.length - 1]).toBe('2300');
    expect(dDis).toBe(true); expect(dm1Dis).toBe(true);
    expect(dp1Dis).toBe(false);
  });

  test('E2E-ORGP-008 Non-Expiring disables End Date and persists @e2e @org-shifts', async ({ page }) => {
    expected('End Date disabled and its asterisk removed; shift created; on reopen Non-Expiring still ticked and End Date empty/disabled.');
    await signIn(page, 'qaAdmin');
    const list = new ShiftPolicyListPage(page); await list.open(); await list.openDrawer();
    const d = list.drawer;
    await list.nonExpiring().click();
    const endDisabled = await list.endDateButton().isDisabled().catch(() => null);
    const endLabel = (await d.getByText(/^End Date\*?$/).first().innerText().catch(() => '')).trim();
    await list.close();
    const sh = await createShift(page, shiftData('NonExp', 'qa', { spots: undefined, branch: QA_BRANCH }));
    let reopened = { ticked: '', end: '' };
    if (sh.created) {
      const e = await openEdit(page, sh.code);
      const box = list.nonExpiring(e);
      reopened = { ticked: (await box.getAttribute('aria-checked').catch(() => null)) ?? String(await box.isChecked().catch(() => '')), end: (await e.getByRole('button', { name: /End Date|\d{2}\/\d{2}\/\d{4}/ }).nth(1).innerText().catch(() => '')).trim() };
      await list.cancelButton(e).click().catch(() => page.keyboard.press('Escape'));
    }
    actual(`End Date disabled ${endDisabled}; End Date label "${endLabel}". Create "${sh.toasts}" (status ${sh.status}); row "${sh.row}". Reopen: Non-Expiring ${reopened.ticked}, End Date "${reopened.end}".`);
    expect(endDisabled).toBe(true);
    expect(endLabel).not.toContain('*');
    expect(sh.created).toBe(true);
    expect(reopened.ticked).toBe('true');
  });

  test('E2E-ORGP-009 Shift Code / Shift Name max 50 characters @e2e @org-shifts @prod-safe', async ({ page }) => {
    expected('50 characters accepted in Shift Code and Shift Name; the 51st is not accepted (or refused on Add with a message — record).');
    const list = await openShifts(page);
    await list.openDrawer();
    const d = list.drawer;
    const fifty = 'Q'.repeat(50);
    const out = {};
    for (const ph of ['Shift Code', 'Shift Name']) {
      const f = ph === 'Shift Code' ? list.codeInput(d) : list.nameInput(d);
      await f.fill(fifty); const v50 = (await f.inputValue()).length;
      await f.press('End'); await f.type('Z'); const v51 = (await f.inputValue()).length;
      out[ph] = { v50, v51, max: await f.getAttribute('maxlength') };
    }
    await list.close();
    actual(`Shift Code: 50 → ${out['Shift Code'].v50}, 51st → ${out['Shift Code'].v51} (maxlength ${out['Shift Code'].max}); Shift Name: 50 → ${out['Shift Name'].v50}, 51st → ${out['Shift Name'].v51} (maxlength ${out['Shift Name'].max}). Not submitted.`);
    expect(out['Shift Code'].v50).toBe(50);
    expect(out['Shift Name'].v50).toBe(50);
    expect(out['Shift Code'].v51, 'Shift Code 51st refused').toBe(50);
    expect(out['Shift Name'].v51, 'Shift Name 51st refused').toBe(50);
  });

  test('E2E-ORGP-010 Create a day shift end to end @e2e @org-shifts', async ({ page }) => {
    needQaMasters();
    expected('Toast "Success" / "Shift Added Successfully"; drawer closes; row with code, name, department, designation, Spots 14, 09:00 AM / 05:00 PM; shift offered in Shifts › allocation.');
    await signIn(page, 'qaAdmin');
    const data = shiftData('Day', 'qa', { nonExpiring: false, start: addDays(new Date(), 1), end: addDays(new Date(), 31) });
    const sh = await createShift(page, data);
    const cells = sh.row.split(' | ');
    const offered = await shiftsOfferedInAllocate(page);
    actual(`Toast "${sh.toasts}" (status ${sh.status}); drawer still open ${sh.drawerOpen}; row "${sh.row}"; offered in Manual Allocation: ${offered.includes(data.name)}.`);
    expect(sh.toasts).toMatch(/Success/);
    expect(sh.toasts).toMatch(/Shift Added Successfully/);
    expect(sh.drawerOpen).toBe(false);
    expect(sh.created).toBe(true);
    expect(sh.row).toContain(data.name);
    expect(sh.row).toContain(QA_DEPT);
    expect(sh.row).toContain(QA_DESIG);
    expect((cells[4] || '').trim()).toBe('14');
    expect(sh.row).toMatch(/09:00 AM/i);
    expect(sh.row).toMatch(/05:00 PM/i);
    expect(offered).toContain(data.name);
  });

  test('E2E-ORGP-011 Overnight shift accepted and shown on Shift Calendar @e2e @org-shifts', async ({ page }) => {
    needEmployeeFacts();
    expected('Shift created with End Time earlier than Start Time; calendar shows "QA Auto Night 10:00 PM – 06:00 AM" on the start day; a non-expiring shift can be allocated from its start date onward.');
    await signIn(page, 'admin');
    const data = shiftData('Night', 'own', { startTime: '22:00', endTime: '06:00' });
    const sh = await createShift(page, data);
    expect(sh.created, `overnight shift created ("${sh.toasts}")`).toBe(true);
    const day = weekdayAhead(2);
    const alloc = await allocateOn(page, data.name, day);
    const cal = new ShiftCalendarPage(page); await cal.open();
    const week = await cal.adminWeekOf(F.name, day) || [];
    const cell = week[day.getDay()] || '';
    actual(`Create "${sh.toasts}" row "${sh.row}". Allocation ${day.toDateString()}: "${alloc.toasts}" (status ${alloc.status}). Calendar cell: "${cell}".`);
    expect(sh.toasts).toMatch(/Shift Added Successfully/);
    expect(alloc.toasts).toMatch(/Success/i);
    expect(cell).toContain(data.name);
    expect(cell).toMatch(/10:00 PM\s*[–-]\s*06:00 AM/i);
  });

  test('E2E-ORGP-012 Break longer than the shift is accepted @e2e @org-shifts', async ({ page }) => {
    expected('Shift 09:00 AM–11:00 AM with Break 3 hr 0 min is created with "Shift Added Successfully".');
    await signIn(page, 'qaAdmin');
    const sh = await createShift(page, shiftData('LongBrk', 'qa', { startTime: '09:00', endTime: '11:00', breakHours: 3, spots: undefined }));
    actual(`Toast "${sh.toasts}" (status ${sh.status}); row "${sh.row}".`);
    expect(sh.toasts).toMatch(/Shift Added Successfully/);
    expect(sh.created).toBe(true);
  });

  test('E2E-ORGP-013 Duplicate Shift Code refused @e2e @org-shifts @negative', async ({ page }) => {
    expected('Intended: error "code already exists", not created (not yet observed — OI-142); actual recorded for the exact and the lower-case code.');
    await signIn(page, 'qaAdmin');
    const first = await createShift(page, shiftData('Dup', 'qa', { spots: undefined }));
    expect(first.created, 'first shift created').toBe(true);
    const list = new ShiftListPage(page);
    const count = async (code) => (await list.allRows()).filter((r) => r.toLowerCase().includes(code.toLowerCase())).length;
    const same = await createShift(page, shiftData('Dup', 'qa', { code: first.code, spots: undefined }));
    const n1 = await count(first.code);
    const lower = await createShift(page, shiftData('Dup', 'qa', { code: first.code.toLowerCase(), spots: undefined }));
    const n2 = await count(first.code);
    actual(`Same code "${first.code}": "${same.toasts}" (status ${same.status}), rows with the code ${n1}. Lower-case "${first.code.toLowerCase()}": "${lower.toasts}" (status ${lower.status}), rows ${n2}.`);
    expect(same.toasts, 'exact duplicate refused').not.toMatch(/Successfully/);
    expect(same.toasts).toMatch(/already exists/i);
    expect(n1).toBe(1);
    expect(lower.toasts, 'case-variant duplicate refused').not.toMatch(/Successfully/);
    expect(n2).toBe(1);
  });

  test('E2E-ORGP-014 Add with empty required fields @e2e @org-shifts @negative @prod-safe', async ({ page }) => {
    expected('No shift created; each empty required field flagged (message text recorded — OI-139), with all fields empty and with only Code and Name.');
    const list = await openShifts(page);
    const before = (await list.allRows()).length;
    await list.openDrawer();
    const d = list.drawer;
    const mark = await startToasts(page);
    await list.addButton().click(); await pause(page, 2000);
    const red1 = await list.redFields(); const msgs1 = (await d.innerText()).match(/[^\n]*required[^\n]*/gi) || [];
    await list.codeInput().fill(`QAE${stamp()}`); await list.nameInput().fill(`QA Auto Empty ${stamp()}`);
    await list.addButton().click(); await pause(page, 2000);
    const red2 = await list.redFields(); const msgs2 = (await d.innerText()).match(/[^\n]*required[^\n]*/gi) || [];
    const toasts = await toastTexts(page, mark, 3000);
    const open = await d.isVisible();
    await list.close();
    await list.open();
    const after = (await list.allRows()).length;
    actual(`All empty: ${red1} red fields, messages "${msgs1.join(' / ')}". Code+Name only: ${red2} red, "${msgs2.join(' / ')}". Toasts "${toasts}". Drawer stayed open ${open}; rows ${before} → ${after}.`);
    expect(red1).toBeGreaterThan(0);
    expect(red2).toBeGreaterThan(0);
    expect(red2).toBeLessThan(red1);
    expect(toasts).not.toMatch(/Successfully/);
    expect(after).toBe(before);
  });

  test('E2E-ORGP-015 Esc anywhere closes the whole dialog and discards input @e2e @org-shifts @prod-safe', async ({ page }) => {
    expected('Each Esc (time picker, day copy popover) closes the whole Add Shift dialog; nothing saved; reopening shows an empty form.');
    const list = await openShifts(page);
    const before = (await list.allRows()).length;
    const d = list.drawer;
    // 1–2. time picker open, Esc
    await list.openDrawer();
    await list.codeInput().fill('QAESC1'); await list.nameInput().fill('QA Auto Esc');
    await list.timeInputs().first().click(); await page.waitForTimeout(500);
    await page.keyboard.press('Escape'); await page.waitForTimeout(800);
    const closed1 = !(await d.isVisible().catch(() => false));
    // 3. copy popover open, Esc
    if (closed1) await list.openDrawer();
    const emptyOnReopen = (await list.codeInput().inputValue()) === '';
    await list.codeInput().fill('QAESC2');
    await list.addSpotsButton().click(); await page.waitForTimeout(600);
    await list.dayIcons('Monday').nth(0).click(); await page.waitForTimeout(600);
    await page.keyboard.press('Escape'); await page.waitForTimeout(800);
    const closed2 = !(await d.isVisible().catch(() => false));
    if (!closed2) await list.close();
    await list.open();
    const after = (await list.allRows()).length;
    actual(`Esc in time picker closed the dialog ${closed1}; reopened form empty ${emptyOnReopen}; Esc in copy popover closed the dialog ${closed2}; rows ${before} → ${after}.`);
    expect(closed1).toBe(true);
    expect(emptyOnReopen).toBe(true);
    expect(closed2).toBe(true);
    expect(after).toBe(before);
  });

  test('E2E-ORGP-016 Shift branch restricts staff pickers @e2e @org-shifts', async ({ page }) => {
    needEmployeeFacts();
    const other = process.env.E2E_OTHER_BRANCH_EMPLOYEE || '';
    test.skip(!other, 'Test data: E2E_OTHER_BRANCH_EMPLOYEE (an employee of your organisation on a branch other than the Run-as employee\'s) not set in .env.');
    expected('Only employees of the shift\'s branch are offered in the staff picker; a shift with no branch offers all (recorded).');
    await signIn(page, 'admin');
    const data = shiftData('Branch', 'own');
    const sh = await createShift(page, data);
    expect(sh.created, `QA shift created ("${sh.toasts}")`).toBe(true);
    const alloc = new AllocationPage(page);
    await alloc.openManual(); await alloc.filter(data.name, weekdayAhead(3));
    const offered = (await alloc.offeredEmployees()).map((t) => t.trim());
    await page.keyboard.press('Escape');
    const noBranch = await createShift(page, shiftData('NoBr', 'own', { branch: undefined }));
    let offeredAll = [];
    if (noBranch.created) { await alloc.openManual(); await alloc.filter(noBranch.name, weekdayAhead(3)); offeredAll = (await alloc.offeredEmployees()).map((t) => t.trim()); await page.keyboard.press('Escape'); }
    actual(`Branch shift (${F.branch}) offers ${offered.length}: ${offered.slice(0, 10).join(', ')}. Other-branch employee "${other}" offered: ${offered.some((o) => o.includes(other))}. No-branch shift offers ${offeredAll.length} (other-branch included: ${offeredAll.some((o) => o.includes(other))}).`);
    expect(offered.some((o) => o.includes(F.name)), 'own-branch employee offered').toBe(true);
    expect(offered.some((o) => o.includes(other)), 'other-branch employee not offered').toBe(false);
  });

  test('E2E-ORGP-017 Overnight attendance belongs to the start day (night-shift setting) @e2e @org-shifts', async ({ page }) => {
    needsYes('E2E-ORGP-017', `moves "${F.branch || 'the Run-as employee\'s branch'}" (${orgName()}) so its midnight is minutes away; the Run-as employee checks in before and out after that midnight`);
    needEmployeeFacts();
    test.skip(!process.env.E2E_NIGHT_SHIFT, 'Test data: E2E_NIGHT_SHIFT (name of the QA Auto Night shift allocated to the Run-as employee for today, with General Info "Enable night shifts" ticked) not set in .env.');
    expected('Worked hours of an overnight session are recorded on the shift\'s start date, not split over two days.');
    test.setTimeout(60 * 60_000);
    let startDay;
    const { moved, result } = await crossBranchMidnight(page, {
      branch: F.branch, signInAdmin: () => signIn(page, 'admin'), minMinutes: 10,
      before: async (m) => {
        const local = new Date(Date.now() + m.offset * 60_000);
        startDay = new Date(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
        await signIn(page, 'employee');
        const ci = new CheckInPage(page); await ci.open(); await ci.press(ci.checkInButton);
      },
      check: async () => {
        await signIn(page, 'employee');
        const ci = new CheckInPage(page); await ci.open();
        if ((await ci.state().catch(() => '')) === 'active') await ci.press(ci.checkOutButton).catch(() => {});   // check out after midnight
        await signIn(page, 'admin');
        const st = new AttendanceStatusPage(page); await st.open();
        const row = (await st.filter(startDay, F.name))[0] || '';
        return /\d+\s*h|\d{1,2}:\d{2}/.test(row) ? row : null;
      },
    });
    const st = new AttendanceStatusPage(page); await st.open();
    const nextRow = (await st.filter(addDays(startDay, 1), F.name))[0] || '';
    actual(`Branch moved to ${moved.chosen}. Start day ${startDay.toDateString()}: "${result || 'none'}". Next day: "${nextRow || 'none'}".`);
    expect(result || '', 'hours on the start date').toMatch(/\d/);
    expect(nextRow, 'no split onto the next day').not.toMatch(/\b0?[1-9]\s*h|\d{1,2}:\d{2}:\d{2}/);
  });

  test('E2E-ORGP-018 Week runs Sunday to Saturday in shift views @e2e @org-shifts @prod-safe', async ({ page }) => {
    expected('Shift Calendar week starts Sunday and ends Saturday; weekly contract-hour totals use Sun–Sat.');
    await signIn(page, 'admin');
    const cal = new ShiftCalendarPage(page); await cal.open();
    const range = (await page.getByText(/\d{1,2} \w{3} \d{4} - \d{1,2} \w{3} \d{4}/).first().innerText()).trim();
    const [a, b] = range.split(' - ').map((s) => new Date(s));
    const heads = await page.getByText(/^(Sun|Mon|Tue|Wed|Thu|Fri|Sat)/).allInnerTexts();
    actual(`Week range "${range}" (${a.toDateString()} – ${b.toDateString()}); day headers ${heads.slice(0, 7).join(', ')}.`);
    expect(a.getDay(), 'week starts Sunday').toBe(0);
    expect(b.getDay(), 'week ends Saturday').toBe(6);
  });

  // ======================= ORG-P-08-M1a Add Spots rows =======================

  test('E2E-ORGP-019 Add Spots blocks and spot rows @e2e @org-shifts @prod-safe', async ({ page }) => {
    expected('Monday … Sunday blocks, each with copy and + icons (no labels / tooltips); + adds a row Department* · Role* · Spots*; Department lists departments, Role lists designations; several rows per day; ✕ removes a row.');
    const list = await openShifts(page);
    await list.openDrawer();
    const d = list.drawer;
    await list.addSpotsButton().click(); await page.waitForTimeout(800);
    const blocks = [];
    for (const day of DAYS) blocks.push(await d.getByText(day, { exact: true }).first().isVisible().catch(() => false));
    const icons = list.dayIcons('Monday');
    const iconCount = await icons.count();
    const iconLabels = (await icons.evaluateAll((e) => e.map((x) => `${x.innerText.trim()}${x.getAttribute('title') || ''}${x.getAttribute('aria-label') || ''}`))).join('');
    await icons.nth(1).click(); await page.waitForTimeout(600);
    const block = list.dayBlock('Monday');
    const rowText = (await block.innerText()).replace(/\s+/g, ' ');
    const depts = await openOptions(page, block.getByRole('combobox').nth(0));
    const roles = await openOptions(page, block.getByRole('combobox').nth(1));
    await icons.nth(1).click(); await icons.nth(1).click(); await page.waitForTimeout(600);
    const rows3 = await list.spotsInputs(block).count();
    await block.locator('button, svg').filter({ hasText: /✕|×/ }).first().or(block.getByRole('button', { name: /remove|delete|close/i }).first()).first().click().catch(() => {});
    await page.waitForTimeout(600);
    const rows2 = await list.spotsInputs(block).count();
    await list.close();
    actual(`Day blocks visible ${blocks.join(',')}; Monday icons ${iconCount} (labels "${iconLabels}"); row "${rowText.slice(0, 120)}"; Department options ${depts.length}, Role options ${roles.length}; rows after 3× + ${rows3}, after ✕ ${rows2}.`);
    expect(blocks.every(Boolean)).toBe(true);
    expect(iconCount).toBe(2);
    expect(iconLabels).toBe('');
    expect(rowText).toMatch(/Department/); expect(rowText).toMatch(/Role/); expect(rowText).toMatch(/Spots/);
    expect(depts.length).toBeGreaterThan(0); expect(roles.length).toBeGreaterThan(0);
    expect(rows3).toBe(3);
    expect(rows2).toBe(2);
  });

  test('E2E-ORGP-020 Spots field default 0, minimum 0 @e2e @org-shifts @prod-safe', async ({ page }) => {
    expected('Spots default 0; negative not accepted (minimum 0, no message); 3 accepted.');
    const list = await openShifts(page);
    await list.openDrawer();
    const d = list.drawer;
    await list.addSpotsButton().click(); await page.waitForTimeout(800);
    await list.dayIcons('Monday').nth(1).click(); await page.waitForTimeout(600);
    const spots = list.spotsInputs().first();
    const def = await spots.inputValue();
    await spots.fill('-1'); await page.waitForTimeout(300); const neg = await spots.inputValue();
    await spots.fill('0'); await spots.press('ArrowDown'); const down = await spots.inputValue();
    const msg = ((await d.innerText()).match(/[^\n]*(minimum|negative|greater)[^\n]*/i) || [''])[0];
    await spots.fill('3'); const three = await spots.inputValue();
    const min = await spots.getAttribute('min');
    await list.close();
    actual(`Default "${def}"; typed -1 → "${neg}"; ArrowDown at 0 → "${down}"; min attr ${min}; message "${msg}"; typed 3 → "${three}".`);
    expect(def).toBe('0');
    expect(Number(neg || 0)).toBeGreaterThanOrEqual(0);
    expect(Number(down || 0)).toBeGreaterThanOrEqual(0);
    expect(msg).toBe('');
    expect(three).toBe('3');
  });

  test('E2E-ORGP-021 Spots is a guide only: over-allocation allowed @e2e @org-shifts', async ({ page }) => {
    needsYes('E2E-ORGP-021', `allocates 3 employees to a QA shift with 2 spots and runs Auto Allocate (touches all staff of ${orgName()})`);
    needEmployeeFacts();
    const extra = (process.env.E2E_EXTRA_EMPLOYEES || '').split(',').map((s) => s.trim()).filter(Boolean);
    test.skip(extra.length < 2, 'Test data: E2E_EXTRA_EMPLOYEES (two more employees of your organisation on the Run-as employee\'s branch, comma-separated) not set in .env.');
    expected('All 3 employees allocated to Monday with no warning; Spots does not limit allocation (also after Auto Allocate).');
    await signIn(page, 'admin');
    const data = shiftData('Spots', 'own', { spots: { department: F.department, designation: F.designation, count: 2, days: ['Monday'] } });
    const sh = await createShift(page, data);
    expect(sh.created, `QA shift created ("${sh.toasts}")`).toBe(true);
    let monday = addDays(new Date(), 2); while (monday.getDay() !== 1) monday = addDays(monday, 1);
    const results = [];
    for (const who of [F.name, ...extra.slice(0, 2)]) results.push(await allocateOn(page, data.name, monday, who));
    const alloc = new AllocationPage(page); await alloc.openList();
    const auto = new AutoAllocationPanel(page); await auto.open();
    const preview = await auto.preview(monday, monday);
    const confirm = preview.shown ? await auto.confirm() : { toasts: '', status: 0 };
    logCleanup(`Auto Allocate ran in ${orgName()} for ${monday.toDateString()} (E2E-ORGP-021) — check allocations of that day.`);
    await alloc.openList();
    const listRows = await alloc.listRows(data.name);
    actual(`Manual allocations on ${monday.toDateString()}: ${results.map((r) => `"${r.toasts}"`).join(' · ')}. Auto Allocate: "${preview.text.slice(0, 200)}" → "${confirm.toasts}". List: ${listRows.join(' || ')}.`);
    for (const r of results) { expect(r.toasts).toMatch(/Success/i); expect(r.toasts).not.toMatch(/exceed|limit|full|warning/i); }
  });

  // ======================= ORG-P-08-M1b Copy to days =======================

  test('E2E-ORGP-022 Copy one day\'s spot rows to other days @e2e @org-shifts', async ({ page }) => {
    needQaMasters();
    expected('Popover lists the other six weekdays, all unticked; Apply copies both Monday rows to Tuesday, Wednesday and Sunday only; list Spots total includes the copies (2 rows × 1 spot × 4 days = 8).');
    await signIn(page, 'qaAdmin');
    const list = new ShiftPolicyListPage(page); await list.open(); await list.openDrawer();
    const data = shiftData('Copy', 'qa', { spots: undefined });
    await list.fill(data);
    const d = list.drawer;
    await list.addSpotsButton().click(); await page.waitForTimeout(600);
    const icons = list.dayIcons('Monday');
    const block = list.dayBlock('Monday');
    for (let i = 0; i < 2; i++) {
      await icons.nth(1).click(); await page.waitForTimeout(600);
      await block.getByRole('combobox').nth(i * 2).click(); await list.chooseInPopup(QA_DEPT);
      await block.getByRole('combobox').nth(i * 2 + 1).click(); await list.chooseInPopup(QA_DESIG);
      await list.spotsInputs(block).nth(i).fill('1');
    }
    await icons.nth(0).click(); await page.waitForTimeout(600);
    const offered = []; const ticked = [];
    for (const day of DAYS.slice(1)) {
      const box = list.copyDayBox(block, day);
      offered.push(await box.count() ? day : '');
      ticked.push(await box.getAttribute('aria-checked').catch(() => ''));
    }
    for (const day of ['Tuesday', 'Wednesday', 'Sunday']) await list.copyDayBox(block, day).click();
    await block.getByRole('button', { name: 'Apply' }).click(); await page.waitForTimeout(800);
    const perDay = {};
    for (const day of DAYS) perDay[day] = await list.spotsInputs(list.dayBlock(day, d)).count();
    const r = await list.add();
    await list.open();
    const row = (await list.allRows()).find((x) => x.includes(data.code)) || '';
    if (row) test.info().annotations.push({ type: 'Created data', description: `Shift ${data.code} "${data.name}" (copy to days)` });
    actual(`Popover days ${offered.filter(Boolean).join(', ')}; ticked states ${ticked.join(',')}. Rows per day after Apply ${JSON.stringify(perDay)}. Add "${r.toasts}"; row "${row}".`);
    expect(offered.filter(Boolean)).toEqual(DAYS.slice(1));
    expect(ticked.every((t) => t !== 'true')).toBe(true);
    expect([perDay.Tuesday, perDay.Wednesday, perDay.Sunday]).toEqual([2, 2, 2]);
    expect([perDay.Thursday, perDay.Friday, perDay.Saturday]).toEqual([0, 0, 0]);
    expect((row.split(' | ')[4] || '').trim()).toBe('8');
  });

  test('E2E-ORGP-023 Esc in copy popover closes whole dialog @e2e @org-shifts @prod-safe', async ({ page }) => {
    expected('With the copy popover open, Esc closes the whole Add Shift dialog; all input discarded.');
    const list = await openShifts(page);
    const before = (await list.allRows()).length;
    await list.openDrawer();
    const d = list.drawer;
    await list.codeInput().fill('QAESCP'); await list.nameInput().fill('QA Auto Esc Popover');
    await list.addSpotsButton().click(); await page.waitForTimeout(600);
    const icons = list.dayIcons('Monday');
    await icons.nth(1).click(); await page.waitForTimeout(500);
    await icons.nth(0).click(); await page.waitForTimeout(600);
    await page.keyboard.press('Escape'); await page.waitForTimeout(800);
    const closed = !(await d.isVisible().catch(() => false));
    if (!closed) await list.close();
    await list.openDrawer();
    const code = await list.codeInput().inputValue();
    await list.close();
    await list.open();
    const after = (await list.allRows()).length;
    actual(`Dialog closed by Esc ${closed}; Shift Code on reopen "${code}"; rows ${before} → ${after}.`);
    expect(closed).toBe(true);
    expect(code).toBe('');
    expect(after).toBe(before);
  });

  // ======================= ORG-P-08-M2 Edit Shift =======================

  test('E2E-ORGP-024 Edit dialog prefilled; Cancel; Update @e2e @org-shifts', async ({ page }) => {
    needQaMasters();
    expected('All fields prefilled as saved, spot rows shown; Cancel saves nothing; Update shows "Shift Updated Successfully"; list shows the new name.');
    await signIn(page, 'qaAdmin');
    const sh = await createShift(page, shiftData('Day', 'qa'));
    expect(sh.created, `QA shift created ("${sh.toasts}")`).toBe(true);
    const list = new ShiftPolicyListPage(page);
    let e = await openEdit(page, sh.code);
    const code = await list.codeInput(e).inputValue();
    const name = await list.nameInput(e).inputValue();
    const times = await list.timeInputs(e).evaluateAll((i) => i.map((x) => x.value));
    const spotRows = await list.spotsInputs(e).count();
    const buttons = (await e.getByRole('button').allInnerTexts()).map((t) => t.trim()).filter(Boolean);
    await list.nameInput(e).fill(`${sh.name} Cancelled`);
    await list.cancelButton(e).click(); await pause(page, 1000);
    const afterCancel = rowOf(page, sh.code);
    const cancelText = await afterCancel.innerText();
    e = await openEdit(page, sh.code);
    const newName = `${sh.name} Ed`;
    await list.nameInput(e).fill(newName);
    const mark = await startToasts(page);
    await list.updateButton(e).click();
    const msg = await toastTexts(page, mark, 30_000, /Success|Error|exists/i);
    await list.open();
    const row = (await list.allRows()).find((x) => x.includes(sh.code)) || '';
    actual(`Prefilled: code "${code}", name "${name}", times ${times.join(' / ')}, spot rows ${spotRows}, buttons ${buttons.join(', ')}. After Cancel row "${cancelText.replace(/\s+/g, ' ')}". Update "${msg}"; row "${row}".`);
    expect(code).toBe(sh.code); expect(name).toBe(sh.name);
    expect(times.join(' ')).toMatch(/09:00/); expect(times.join(' ')).toMatch(/05:00|17:00/);
    expect(spotRows).toBeGreaterThan(0);
    expect(cancelText).not.toContain('Cancelled');
    expect(msg).toMatch(/Shift Updated Successfully/);
    expect(row).toContain(newName);
  });

  test('E2E-ORGP-025 Disable a shift: hidden from Allocate, Auto Allocate, Preferred Shifts @e2e @org-shifts', async ({ page }) => {
    needEmployeeFacts();
    expected('"Shift Updated Successfully"; row unchanged (no status); not offered in Allocate, Auto Allocate, Preferred Shifts; still offered in Assign Shift; existing allocation still on Shift Calendar; switch Off on reopen (OI-143).');
    await signIn(page, 'admin');
    const data = shiftData('Dis', 'own');
    const sh = await createShift(page, data);
    expect(sh.created, `QA shift created ("${sh.toasts}")`).toBe(true);
    const day = weekdayAhead(4);
    const alloc = await allocateOn(page, data.name, day);
    expect(alloc.toasts, 'allocated once to the Run-as employee').toMatch(/Success/i);
    // 1. disable
    const list = new ShiftPolicyListPage(page); await list.open();
    const rowBefore = (await list.allRows()).find((x) => x.includes(data.code)) || '';
    let e = await openEdit(page, data.code);
    await list.enableSwitch(e).click();
    const mark = await startToasts(page);
    await list.updateButton(e).click();
    const msg = await toastTexts(page, mark, 30_000, /Success|Error/i);
    // 2. list row
    await list.open();
    const rowAfter = (await list.allRows()).find((x) => x.includes(data.code)) || '';
    // 3. Allocate / Auto Allocate / Preferred Shifts / Assign Shift
    const inAllocate = (await shiftsOfferedInAllocate(page)).includes(data.name);
    const a = new AllocationPage(page); await a.openList();
    const auto = new AutoAllocationPanel(page); await auto.open();
    const autoText = (await auto.panel.innerText().catch(() => '')).includes(data.name);
    const pref = process.env.E2E_PREFERRED_SHIFTS_URL;
    let inPreferred = null; let inAssign = null;
    if (pref) { await page.goto(pref, { waitUntil: 'domcontentloaded' }); await pause(page, 4000); await page.getByText(/Preferred Shift/i).first().locator('xpath=following::*[@role="combobox"][1]').click().catch(() => {}); inPreferred = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).some((t) => t.includes(data.name)); await page.keyboard.press('Escape'); }
    const assign = process.env.E2E_ASSIGN_SHIFT_URL;
    if (assign) { await page.goto(assign, { waitUntil: 'domcontentloaded' }); await pause(page, 4000); await page.getByRole('combobox').first().click().catch(() => {}); inAssign = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).some((t) => t.includes(data.name)); await page.keyboard.press('Escape'); }
    // 4. Shift Calendar
    const cal = new ShiftCalendarPage(page); await cal.open();
    const cell = ((await cal.adminWeekOf(F.name, day)) || [])[day.getDay()] || '';
    // 5. reopen
    await list.open();
    e = await openEdit(page, data.code);
    const sw = await list.enableSwitch(e).getAttribute('aria-checked');
    await list.cancelButton(e).click().catch(() => page.keyboard.press('Escape'));
    actual(`Update "${msg}". Row before "${rowBefore}" after "${rowAfter}". Offered: Allocate ${inAllocate}, Auto Allocate panel ${autoText}, Preferred Shifts ${inPreferred ?? 'not checked (E2E_PREFERRED_SHIFTS_URL)'}, Assign Shift ${inAssign ?? 'not checked (E2E_ASSIGN_SHIFT_URL)'}. Calendar ${day.toDateString()} "${cell}". Switch on reopen ${sw}.`);
    expect(msg).toMatch(/Shift Updated Successfully/);
    expect(rowAfter).toBe(rowBefore);
    expect(inAllocate).toBe(false);
    expect(autoText).toBe(false);
    if (inPreferred !== null) expect(inPreferred).toBe(false);
    if (inAssign !== null) expect(inAssign).toBe(true);
    expect(cell).toContain(data.name);
    expect(sw).toBe('false');
  });

  test('E2E-ORGP-026 Edit validations as Add @e2e @org-shifts @negative', async ({ page }) => {
    expected('Edit: duplicate Shift Code refused ("code already exists"); End Date ≤ Start Date disabled; empty Name not saved (unverified on Edit — recorded).');
    await signIn(page, 'qaAdmin');
    const day = await createShift(page, shiftData('Day', 'qa', { spots: undefined, nonExpiring: false, end: addDays(new Date(), 20) }));
    const night = await createShift(page, shiftData('Night', 'qa', { spots: undefined, startTime: '22:00', endTime: '06:00' }));
    expect(day.created && night.created, 'both QA shifts created').toBe(true);
    // 1. duplicate code
    const list = new ShiftPolicyListPage(page);
    let e = await openEdit(page, day.code);
    await list.codeInput(e).fill(night.code);
    let mark = await startToasts(page);
    await list.updateButton(e).click();
    const dup = await toastTexts(page, mark, 20_000, /Success|Error|exists/i);
    if (await e.isVisible().catch(() => false)) await list.cancelButton(e).click().catch(() => page.keyboard.press('Escape'));
    // 2. End Date ≤ Start Date
    await list.open();
    e = await openEdit(page, day.code);
    const startTxt = (await e.getByRole('button', { name: /\d{2}\/\d{2}\/\d{4}/ }).first().innerText().catch(() => '')).trim();
    const [dd, mm, yy] = startTxt.split('/').map(Number);
    const S = new Date(yy, mm - 1, dd);
    await e.getByRole('button', { name: /\d{2}\/\d{2}\/\d{4}|End Date/ }).nth(1).click();
    const cal = list.calendar;
    if (await cal.locator('select').count() >= 2) { await cal.locator('select').nth(0).selectOption(String(S.getMonth())); await cal.locator('select').nth(1).selectOption(String(S.getFullYear())); }
    const sDis = await list.calendarDay(dayLabel(S)).isDisabled().catch(() => null);
    await page.keyboard.press('Escape').catch(() => {});
    if (!(await e.isVisible().catch(() => false))) { await list.open(); e = await openEdit(page, day.code); }
    // 3. empty Name
    await list.nameInput(e).fill('');
    mark = await startToasts(page);
    await list.updateButton(e).click();
    const empty = await toastTexts(page, mark, 15_000, /Success|Error|required/i);
    const red = await list.redFields();
    if (await e.isVisible().catch(() => false)) await list.cancelButton(e).click().catch(() => page.keyboard.press('Escape'));
    await list.open();
    const row = (await list.allRows()).find((x) => x.includes(day.code)) || '';
    actual(`Duplicate code on Edit: "${dup}". Start ${startTxt}: End Date on Start disabled ${sDis}. Empty Name Update: "${empty}", red fields ${red}; row now "${row}".`);
    expect(dup).not.toMatch(/Successfully/); expect(dup).toMatch(/already exists/i);
    expect(sDis).toBe(true);
    expect(empty).not.toMatch(/Successfully/);
    expect(row).toContain(day.name);
  });

  test('E2E-ORGP-027 Leave approval removes the day\'s shift allocation; cancel does not restore @e2e @org-shifts', async ({ page }) => {
    needEmployeeFacts();
    const LEAVE = process.env.E2E_LEAVE_TYPE || TENANT.leaveType;
    expected('After the leave on D is approved, the Run-as employee\'s allocation on D is removed from the Shift Calendar; after the leave is cancelled it is not restored.');
    await signIn(page, 'admin');
    const data = shiftData('Leave', 'own');
    const sh = await createShift(page, data);
    expect(sh.created, `QA shift created ("${sh.toasts}")`).toBe(true);
    const D = weekdayAhead(9);
    const alloc = await allocateOn(page, data.name, D);
    expect(alloc.toasts).toMatch(/Success/i);
    // 1. The Run-as employee applies leave for D
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page); await apply.open();
    await apply.chooseType(LEAVE); await apply.chooseDates(D);
    await page.locator('textarea[name="reason_for_leave"]').fill('QA Auto E2E shift-leave check').catch(() => {});
    const mark = await startToasts(page); await apply.submit();
    const applied = await toastTexts(page, mark, 20_000);
    test.info().annotations.push({ type: 'Created data', description: `${LEAVE} for ${F.name} on ${D.toDateString()} (E2E-ORGP-027)` });
    // 2. Admin approves
    await signIn(page, 'admin');
    const ls = new LeaveStatusPage(page); await ls.open();
    await ls.switchToAdmin.click(); await pause(page, 2000);
    await ls.search.fill(F.name); await ls.search.press('Enter'); await pause(page, 2500);
    const row = ls.row(F.name, D.toDateString());
    await row.getByRole('button', { name: /Approve/i }).first().click().catch(async () => { await row.click(); await page.getByRole('button', { name: /^Approve$/i }).last().click(); });
    await page.getByRole('button', { name: /^(Yes|Confirm|Approve)$/i }).last().click().catch(() => {});
    await pause(page, 3000);
    // 3. calendar after approval
    const cal = new ShiftCalendarPage(page); await cal.open();
    const afterApprove = ((await cal.adminWeekOf(F.name, D)) || [])[D.getDay()] || '';
    // 4. cancel the leave
    await ls.open(); await ls.switchToAdmin.click(); await pause(page, 2000);
    await ls.search.fill(F.name); await ls.search.press('Enter'); await pause(page, 2500);
    const row2 = ls.row(F.name, D.toDateString());
    await row2.getByRole('button', { name: /Cancel/i }).first().click().catch(async () => { await row2.click(); await page.getByRole('button', { name: /^Cancel Leave$|^Cancel$/i }).last().click(); });
    await page.getByRole('button', { name: /^(Yes|Confirm)$/i }).last().click().catch(() => {});
    await pause(page, 3000);
    await cal.open();
    const afterCancel = ((await cal.adminWeekOf(F.name, D)) || [])[D.getDay()] || '';
    actual(`Allocation "${alloc.toasts}". Leave apply "${applied}". Calendar ${D.toDateString()} after approval "${afterApprove}", after cancel "${afterCancel}".`);
    expect(afterApprove, 'allocation removed after approval').not.toContain(data.name);
    expect(afterCancel, 'not restored after cancel').not.toContain(data.name);
  });

  // ======================= ORG-P-08-M3 Delete Shift =======================

  test('E2E-ORGP-028 Delete an unallocated QA shift @e2e @org-shifts', async ({ page }) => {
    needsYes('E2E-ORGP-028', 'deletes a QA Auto shift created by this test');
    expected('Confirmation shown (text recorded — OI-141); row removed; message recorded; shift no longer offered in Shifts.');
    await signIn(page, 'qaAdmin');
    const sh = await createShift(page, shiftData('Del', 'qa', { spots: undefined }));
    expect(sh.created, `QA shift created ("${sh.toasts}")`).toBe(true);
    await clickTrash(page, sh.code);
    const confirm = (await dialog(page).innerText().catch(() => '')).replace(/\s+/g, ' ');
    const mark = await startToasts(page);
    await page.getByRole('button', { name: /^(Yes|Delete|Confirm|Remove)$/i }).last().click().catch(() => {});
    const msg = await toastTexts(page, mark, 20_000);
    const list = new ShiftListPage(page); await list.open();
    const still = (await list.allRows()).some((x) => x.includes(sh.code));
    const offered = (await shiftsOfferedInAllocate(page)).includes(sh.name);
    actual(`Confirmation "${confirm}". Message "${msg}". Still listed ${still}; offered in Allocate ${offered}.`);
    expect(confirm, 'a confirmation is shown').not.toBe('');
    expect(still).toBe(false);
    expect(offered).toBe(false);
  });

  test('E2E-ORGP-029 Delete an allocated QA shift — effect on allocations @e2e @org-shifts', async ({ page }) => {
    needsYes('E2E-ORGP-029', `deletes a QA shift allocated to the Run-as employee in ${orgName()} (future date)`);
    needEmployeeFacts();
    expected('Either refused with a message or deleted with allocations handled consistently (recorded; OI-141); no orphan calendar entries.');
    await signIn(page, 'admin');
    const data = shiftData('DelAl', 'own');
    const sh = await createShift(page, data);
    expect(sh.created).toBe(true);
    const D = weekdayAhead(5);
    const alloc = await allocateOn(page, data.name, D);
    expect(alloc.toasts).toMatch(/Success/i);
    const list = new ShiftListPage(page); await list.open();
    await clickTrash(page, data.code);
    const confirm = (await dialog(page).innerText().catch(() => '')).replace(/\s+/g, ' ');
    const mark = await startToasts(page);
    await page.getByRole('button', { name: /^(Yes|Delete|Confirm|Remove)$/i }).last().click().catch(() => {});
    const msg = await toastTexts(page, mark, 20_000);
    await list.open();
    const still = (await list.allRows()).some((x) => x.includes(data.code));
    const cal = new ShiftCalendarPage(page); await cal.open();
    const cell = ((await cal.adminWeekOf(F.name, D)) || [])[D.getDay()] || '';
    actual(`Confirmation "${confirm}". Message "${msg}". Shift still listed ${still}. Calendar ${D.toDateString()} "${cell}".`);
    if (still) expect(msg, 'refused with a message').not.toBe('');
    else expect(cell, 'no orphan calendar entry for a deleted shift').not.toContain(data.name);
  });

  // ======================= B1.5 WF-15 =======================

  test('E2E-ORGP-116 WF-15 define a shift with spots and allocate @e2e @org-shifts', async ({ page }) => {
    needEmployeeFacts();
    expected('Shift (dates, times, break, compensation, branch, spots copied to days) is available for allocation; staff pickers limited to the shift\'s branch; Spots total shown.');
    await signIn(page, 'admin');
    const data = shiftData('WF', 'own', { nonExpiring: false, end: addDays(new Date(), 40), spots: { department: F.department, designation: F.designation, count: 1, days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'] } });
    const sh = await createShift(page, data);
    const D = weekdayAhead(3);
    const alloc = new AllocationPage(page);
    await alloc.openManual(); await alloc.filter(data.name, D);
    const offered = (await alloc.offeredEmployees()).map((t) => t.trim());
    await page.keyboard.press('Escape');
    const other = process.env.E2E_OTHER_BRANCH_EMPLOYEE || '';
    const r = await allocateOn(page, data.name, D);
    actual(`Create "${sh.toasts}" row "${sh.row}". Offered ${offered.length} (Run-as employee ${offered.some((o) => o.includes(F.name))}${other ? `, other-branch ${offered.some((o) => o.includes(other))}` : ''}). Allocation "${r.toasts}".`);
    expect(sh.created).toBe(true);
    expect((sh.row.split(' | ')[4] || '').trim()).toBe('5');
    expect(offered.some((o) => o.includes(F.name))).toBe(true);
    if (other) expect(offered.some((o) => o.includes(other))).toBe(false);
    expect(r.toasts).toMatch(/Success/i);
  });
});
