// ------------------------------------------------------------------
// REGRESSION — 6. Shifts (REG-SHF-001…039), approved 28-Nov-2026
// (Obsidian/Automation/TestCases/Regression/Regression_Test_Cases_v0.1.md §6, parts A and B).
// Added, not yet run. Part C (master workbook TC-SHA / TC-SHR) is NOT automated here.
//
// Data: your organisation — Admin = 'admin', the Run-as employee = 'employee'. Every new shift is QA-named
// ("QA Reg …"). Create Shift once overwrote another shift on US13, so EVERY shift-creating step
// reads all shift rows before and after and fails if any other row changed (createQaShift).
// Manual Allocation only accepts dates up to ~6 weeks ahead; each test uses its own weekday.
// Auto Allocate touches ALL eligible staff (non-QA too) → only with the tester's yes
// (REGRESSION_YES=REG-SHF-010 … or "all").
// Pages load slowly: waits are generous on purpose.
// ------------------------------------------------------------------
const {
  test, expect, expected, actual, failureType, signIn, openMenu, seeTexts, tableHeaders, tableRows,
  needsYes, manualOnly, startToasts, toastTexts, stamp, clickAndRead, dialog,
} = require('../../utils/sanity');
const { qaMaster, pickQaOption } = require('../../utils/orgOptions');
const { ShiftListPage, AllocationPage, AutoAllocationPanel, ShiftCalendarPage } = require('../../pages/ShiftPages');
const { ApplyLeavePage, LeaveStatusPage } = require('../../pages/LeavePages');
const { addDays, isWeekday, listFormat, pickDate, dayLabel } = require('../../utils/datePicker');
const { employeeFact, envKey, orgName } = require('../../config/environments');
const { readState, saveState } = require('../../utils/runState');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)

const S = 'regression-shift';
const F = { name: employeeFact('NAME'), branch: employeeFact('BRANCH'), designation: employeeFact('DESIGNATION'), department: employeeFact('DEPARTMENT') };
const OTHER = process.env[`${envKey.toUpperCase()}_OTHER_BRANCH_EMPLOYEE`] || '';
const VARIABLE = process.env[`${envKey.toUpperCase()}_VARIABLE_EMPLOYEE`] || '';
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
let LEAVE_TYPE = '';   // a leave type the Run-as Employee holds a balance in: the organisation's own (Test Data "Leave type", else found / created) - never a fixed name (2-Dec-2026)
useTenantLeaveTypes(test, 1, ([t]) => { LEAVE_TYPE = t; });

// ---------------- helpers (only for this file) ----------------

/** Skips the test (test data) when the employee facts are missing in .env. */
function needEmployeeFacts() {
  test.skip(!F.name || !F.branch || !F.designation || !F.department, 'Test data: <ENV>_EMPLOYEE_NAME / _BRANCH / _DESIGNATION / _DEPARTMENT missing in .env.');
}

/** The first weekday at least `n` days from today (allocation dates must stay within ~6 weeks). */
function weekdayAhead(n) {
  let d = addDays(new Date(), n);
  while (!isWeekday(d)) d = addDays(d, 1);
  return d;
}

/** Shift form data for the employee's branch / department / designation (Mon–Fri, 1 spot, from tomorrow, non-expiring). */
function shiftData(overrides = {}) {
  return {
    start: addDays(new Date(), 1), nonExpiring: true, startTime: '09:00', endTime: '17:00', breakHours: 1,
    compensation: 'Paid', branch: F.branch,
    spots: { department: F.department, designation: F.designation, count: 1, days: WEEKDAYS },
    ...overrides,
  };
}

/**
 * Creates one QA shift and checks that NO other shift row changed (US13 overwrite caution).
 * Returns { code, name, toasts, status, created, changed }.
 */
async function createQaShift(page, label, overrides = {}) {
  const list = new ShiftListPage(page);
  await list.open();
  const before = await list.allRows();
  const s = stamp();
  const data = shiftData({ code: `QAR${label}${s}`, name: `QA Reg ${label} ${s}`, ...overrides });
  await list.openDrawer();
  await list.fill(data);
  const r = await list.add();
  if (r.drawerOpen) await list.close();
  await list.open();
  const after = await list.allRows();
  const mine = after.filter((x) => x.includes(data.code));
  const others = after.filter((x) => !x.includes(data.code));
  const changed = before.filter((x) => !others.includes(x));
  if (mine.length) test.info().annotations.push({ type: 'Created data', description: `Shift ${data.code} "${data.name}" ${data.startTime}–${data.endTime}` });
  if (changed.length) failureType('Application defect (to confirm)', `Create Shift changed other shift rows: ${changed.join(' || ')}`);
  expect(changed, 'other shift rows unchanged (US13 overwrite caution)').toEqual([]);
  return { ...data, toasts: r.toasts, status: r.status, created: mine.length > 0, row: mine[0] || '', changed };
}

/** The run's main QA shift (09:00–17:00, Mon–Fri, 1 spot). Created once per run, then re-used. */
async function mainQaShift(page) {
  const st = readState(S);
  if (st.main) return st.main;
  const sh = await createQaShift(page, 'Main');
  expect(sh.created, 'main QA shift created').toBe(true);
  saveState(S, { main: { code: sh.code, name: sh.name } });
  return { code: sh.code, name: sh.name };
}

/** An existing QA shift (name starts with "QA") from the list, without creating anything. */
async function existingQaShift(page, re = /^QA/i) {
  const st = readState(S);
  if (st.main) return st.main;
  const list = new ShiftListPage(page); await list.open();
  const row = (await list.allRows()).find((r) => re.test((r.split(' | ')[1] || '').trim()));
  if (!row) return null;
  const [code, name] = row.split(' | ').map((x) => x.trim());
  return { code, name };
}

/** Manual allocation of `shiftName` to `employee` on `date`. Returns { offered, toasts, status, body }. */
async function allocateOn(page, shiftName, date, employee = F.name) {
  const alloc = new AllocationPage(page);
  await alloc.openManual();
  await alloc.filter(shiftName, date);
  const r = await alloc.allocate(employee);
  if (/Successfully/i.test(r.toasts)) test.info().annotations.push({ type: 'Created data', description: `Allocation ${shiftName} → ${employee} on ${date.toDateString()}` });
  return r;
}

/** Opens a shift row (by code) in its view/edit drawer and returns the drawer. */
async function openShift(page, code) {
  const list = new ShiftListPage(page); await list.open();
  await page.locator('tbody tr').filter({ hasText: code }).first().click();
  const d = dialog(page);
  await expect(d).toBeVisible({ timeout: 120_000 });
  await pause(page, 1500);
  return d;
}

/** Picks "HH:MM" (24 h) in the n-th "Pick a Time" input of a container (hour / minute / am-pm scroller). */
async function pickTimeIn(page, box, n, hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  await box.getByPlaceholder('Pick a Time').nth(n).click();
  await page.waitForTimeout(500);
  const lists = box.locator('ul:visible');
  await lists.nth(0).locator('li', { hasText: new RegExp(`^${String(h % 12 || 12).padStart(2, '0')}$`) }).first().click();
  await lists.nth(1).locator('li', { hasText: new RegExp(`^${String(m).padStart(2, '0')}$`) }).first().click();
  await lists.nth(2).locator('li', { hasText: h < 12 ? /^am$/i : /^pm$/i }).first().click();
  await box.locator('label').first().click();
}

/** The admin Shift Calendar cell of `employee` on `date` (text), or '' when the employee is not in the grid. */
async function calendarCell(page, date, employee = F.name) {
  const cal = new ShiftCalendarPage(page); await cal.open();
  const cells = await cal.adminWeekOf(employee, date);
  return cells ? (cells[date.getDay()] || '') : '';
}

/** Turns the enable switch of a shift row off (false) or on (true). Returns the toast text. */
async function setShiftEnabled(page, code, on) {
  const list = new ShiftListPage(page); await list.open();
  const sw = page.locator('tbody tr').filter({ hasText: code }).first().getByRole('switch').first();
  const now = (await sw.getAttribute('aria-checked').catch(() => '')) === 'true';
  if (now === on) return 'already';
  const mark = await startToasts(page);
  await sw.click();
  await page.getByRole('button', { name: /^(Yes|Confirm|Disable|Enable)$/i }).last().click().catch(() => {});
  return toastTexts(page, mark, 20_000);
}

/** Employee applies a leave on `date` (full day or First Half). Returns the toast text. */
async function applyLeaveOn(page, date, { half = false } = {}) {
  await signIn(page, 'employee');
  const apply = new ApplyLeavePage(page); await apply.open();
  await apply.chooseType(LEAVE_TYPE);
  await apply.chooseDates(date);
  if (half) await page.getByText('First Half', { exact: true }).first().click();
  await apply.reason.fill('QA Auto regression');
  const mark = await startToasts(page);
  await apply.submit();
  const msg = await toastTexts(page, mark, 30_000, /submitted|error|already/i);
  test.info().annotations.push({ type: 'Created data', description: `${LEAVE_TYPE}${half ? ' (First Half)' : ''} on ${listFormat(date)} for ${F.name}` });
  return msg;
}

/** Admin opens the employee's leave on `date` in Leave Status (Admin View) and clicks `action` (Approve / Cancel). */
async function adminLeaveAction(page, date, action, status = 'Pending') {
  await signIn(page, 'admin');
  const ls = new LeaveStatusPage(page); await ls.open();
  await ls.switchToAdmin.click(); await pause(page, 2000);
  if (status !== 'Pending') await page.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
  await ls.search.fill(F.name); await ls.search.press('Enter'); await pause(page, 2500);
  await ls.row(listFormat(date)).click();
  const dlg = page.locator('[role=dialog]').last();
  await expect(dlg).toBeVisible();
  const mark = await startToasts(page);
  await dlg.getByRole('button', { name: new RegExp(`^\\s*${action}\\s*$`, 'i') }).first().click();
  await pause(page, 1500);
  // the confirmation may name the shift(s) that will be removed — keep its text
  const confirm = page.locator('[role=dialog], [role=alertdialog]').last();
  const confirmText = (await confirm.innerText().catch(() => '')).replace(/\s+/g, ' ');
  await confirm.getByRole('button', { name: new RegExp(`^\\s*(${action}|Yes|Confirm)\\s*$`, 'i') }).last().click().catch(() => {});
  const msg = await toastTexts(page, mark, 30_000, /Success|Approved|Cancelled|error/i);
  return { msg, confirmText };
}

test.describe('Regression › Shifts', () => {
  test.slow();

  // ======================= A. Functional regression =======================

  test('REG-SHF-001 Legacy shifts unchanged in list and view form @regression @shift @prod-safe', async ({ page }) => {
    expected('Times, spots, break, validity as recorded; nothing saved.');
    await signIn(page, 'admin');
    const list = new ShiftListPage(page); await list.open();
    const before = await list.allRows();
    const legacy = before.filter((r) => !/\|\s*QA/i.test(r));
    test.skip(!legacy.length, 'Test data: no legacy (non-QA) shift rows on this server.');
    const code = legacy[0].split(' | ')[0].trim();
    const d = await openShift(page, code);
    const form = (await d.innerText()).replace(/\s+/g, ' ');
    await d.getByRole('button', { name: /^Cancel$/i }).click().catch(() => page.keyboard.press('Escape'));
    await list.open();
    const after = await list.allRows();
    const changed = before.filter((r) => !after.includes(r));
    actual(`${legacy.length} legacy rows: ${legacy.join(' || ')}. Opened "${code}": ${form.slice(0, 400)}. Rows changed after Cancel: ${changed.length}.`);
    expect(form, 'view form shows the shift code').toContain(code);
    expect(changed, 'nothing saved by opening / cancelling').toEqual([]);
  });

  test('REG-SHF-002 Add Shift validation and 50-char limit @regression @shift @negative', async ({ page }) => {
    expected('7 required errors; Code and Name stop at 50 characters.');
    await signIn(page, 'admin');
    const list = new ShiftListPage(page); await list.open();
    await list.openDrawer();
    const r = await list.add();
    const red = await list.redFields();
    const required = await list.drawer.getByText(/required/i).count();
    const long = 'Q'.repeat(51);
    await list.drawer.getByPlaceholder('Shift Code').fill(long);
    await list.drawer.getByPlaceholder('Shift Name').fill(long);
    const codeLen = (await list.drawer.getByPlaceholder('Shift Code').inputValue()).length;
    const nameLen = (await list.drawer.getByPlaceholder('Shift Name').inputValue()).length;
    await list.close();
    actual(`Blank Add: "${r.toasts || 'none'}"; ${red} red field(s), "required" ×${required}. 51 chars typed → Code ${codeLen}, Name ${nameLen}. Cancelled.`);
    expect(r.toasts).not.toMatch(/Added Successfully/i);
    expect(Math.max(red, required), 'required errors').toBeGreaterThanOrEqual(7);
    expect(codeLen).toBeLessThanOrEqual(50);
    expect(nameLen).toBeLessThanOrEqual(50);
  });

  test('REG-SHF-003 Shift Start = End refused @regression @shift @negative', async ({ page }) => {
    needEmployeeFacts();
    expected('A QA shift 09:00–09:00 is refused; nothing saved; other shifts unchanged.');
    await signIn(page, 'admin');
    const sh = await createQaShift(page, 'Same', { startTime: '09:00', endTime: '09:00' });
    actual(`"${sh.toasts || 'none'}" (server ${sh.status}); saved: ${sh.created ? `YES ${sh.row}` : 'no'}.`);
    if (sh.created) failureType('Application defect (to confirm)', 'a shift with Start = End was saved');
    expect(sh.created).toBe(false);
  });

  test('REG-SHF-004 Non-Expiring disables End Date; earlier End not pickable @regression @shift @prod-safe', async ({ page }) => {
    expected('End Date disabled while Non-Expiring is ticked; days on or before the Start Date are disabled in the End Date calendar.');
    await signIn(page, 'admin');
    const list = new ShiftListPage(page); await list.open();
    await list.openDrawer();
    const endBtn = list.drawer.getByRole('button', { name: /^End Date$/ }).first();
    await list.drawer.locator('#nonexpiring').click();
    const disabledTicked = await endBtn.isDisabled().catch(() => false);
    await list.drawer.locator('#nonexpiring').click();
    const start = addDays(new Date(), 3); const before = addDays(new Date(), 2);
    await list.fill({ start });
    await endBtn.click();
    const cal = page.locator('[role="dialog"]').last();
    const sel = cal.locator('select');
    if (await sel.count() >= 2) { await sel.nth(0).selectOption(String(before.getMonth())); await sel.nth(1).selectOption(String(before.getFullYear())); }
    const earlierDisabled = await cal.locator(`button[aria-label*="${dayLabel(before)}"]`).first().isDisabled().catch(() => false);
    await page.keyboard.press('Escape');
    await list.close();
    actual(`End Date with Non-Expiring ticked: ${disabledTicked ? 'disabled' : 'ENABLED'}; ${dayLabel(before)} (before Start ${dayLabel(start)}): ${earlierDisabled ? 'disabled' : 'ENABLED'}. Cancelled.`);
    expect(disabledTicked).toBe(true);
    expect(earlierDisabled).toBe(true);
  });

  test('REG-SHF-005 Editing shift times does not rewrite past allocated days @regression @shift', async ({ page }) => {
    expected('After editing a QA shift 17:00 → 16:00, past allocated days keep the old end time (or the rule is recorded); future days show the new time. Shift restored.');
    await signIn(page, 'admin');
    // Needs a QA shift ending 17:00 that already has a PAST allocation (from an earlier run).
    const alloc = new AllocationPage(page); await alloc.openList();
    const rows = await alloc.listRows('QA');
    const today = addDays(new Date(), 0);
    const past = rows.map((r) => ({ r, d: new Date((r.match(/\d{1,2} \w{3} \d{4}/) || [''])[0]) })).find((x) => !isNaN(x.d) && x.d < today);
    test.skip(!past, 'Test data: no QA shift with a past allocation yet (re-run once an earlier QA allocation date has passed).');
    const shiftName = past.r.split(' ').slice(0, 4).join(' ');
    const list = new ShiftListPage(page); await list.open();
    const row = (await list.allRows()).find((r) => r.includes(shiftName.split(' ').slice(0, 3).join(' ')) && /05:00 PM|17:00/.test(r));
    test.skip(!row, `Test data: the shift of the past allocation (${shiftName}) does not end at 17:00.`);
    const code = row.split(' | ')[0].trim();
    const pastBefore = await calendarCell(page, past.d, F.name);
    const d = await openShift(page, code);
    await pickTimeIn(page, d, 1, '16:00');
    const msg = await clickAndRead(d, /^(Update|Save)$/i);
    const future = weekdayAhead(21);
    const pastAfter = await calendarCell(page, past.d, F.name);
    const futureAfter = await calendarCell(page, future, F.name);
    // restore
    const d2 = await openShift(page, code);
    await pickTimeIn(page, d2, 1, '17:00');
    const restore = await clickAndRead(d2, /^(Update|Save)$/i);
    actual(`Edit: "${msg || 'none'}". Past ${past.d.toDateString()}: before "${pastBefore}", after "${pastAfter}". Future ${future.toDateString()}: "${futureAfter}". Restore: "${restore || 'none'}".`);
    expect(pastAfter, 'past day keeps the old end time').toBe(pastBefore);
  });

  test('REG-SHF-006 Legacy allocations unchanged @regression @shift @prod-safe', async ({ page }) => {
    expected('The same 10 legacy (non-QA) allocation rows: dates, shifts, employees as recorded.');
    await signIn(page, 'admin');
    const alloc = new AllocationPage(page); await alloc.openList();
    const all = [];
    for (let p = 1; p <= 30; p++) {
      all.push(...await tableRows(page));
      const info = await page.getByText(/\d+ to \d+ of \d+/).first().innerText().catch(() => '');
      const m = info.match(/(\d+) to (\d+) of (\d+)/);
      const next = page.getByText(String(p + 1), { exact: true }).last();
      if (!m || Number(m[2]) >= Number(m[3]) || !(await next.count())) break;
      await next.click(); await page.waitForTimeout(1500);
    }
    const legacy = all.filter((r) => !/^QA/i.test(r) && !/No data/i.test(r));
    const baseline = readState('regression-baseline').legacyAllocations;
    actual(`${legacy.length} legacy rows: ${legacy.join(' || ')}${baseline ? ` | baseline of this run folder: ${baseline.length}` : ''}`);
    if (!baseline) saveState('regression-baseline', { legacyAllocations: legacy });
    expect(legacy.length, 'legacy allocation rows (recorded list = 10)').toBe(10);
    if (baseline) expect(legacy).toEqual(baseline);
  });

  test('REG-SHF-007 Manual allocation for Fixed staff saves, then warns @regression @shift', async ({ page }) => {
    needEmployeeFacts();
    expected(`"Allocation Added Successfully" then the Fixed-staff warning; row saved for ${F.name}.`);
    await signIn(page, 'admin');
    const sh = await mainQaShift(page);
    const date = weekdayAhead(15);
    const r = await allocateOn(page, sh.name, date);
    const alloc = new AllocationPage(page); await alloc.openList();
    const rows = await alloc.listRows(sh.name);
    actual(`Toasts: "${r.toasts || 'none'}" (server ${r.status}); list rows for ${sh.name}: ${rows.join(' || ') || 'none'}`);
    if (/Successfully/i.test(r.toasts)) saveState(S, { allocDate: date.toISOString() });
    expect(r.toasts).toMatch(/Allocation Added Successfully/i);
    expect(r.toasts, 'Fixed-staff warning after the success toast').toMatch(/Fixed/i);
    expect(rows.length).toBeGreaterThan(0);
  });

  test('REG-SHF-008 Over-allocating spots allowed without warning @regression @shift', async ({ page }) => {
    needEmployeeFacts();
    expected('On a 1-spot QA shift, two employees on the same day are both saved; no spots warning (Q-37).');
    await signIn(page, 'admin');
    const sh = await mainQaShift(page);
    const date = weekdayAhead(16);
    const alloc = new AllocationPage(page);
    await alloc.openManual(); await alloc.filter(sh.name, date);
    const offered = await alloc.offeredEmployees();
    await page.keyboard.press('Escape');
    const second = offered.map((x) => x.trim()).find((x) => x && !x.includes(F.name));
    test.skip(!second, `Test data: only ${F.name} is eligible for ${sh.name}; a second eligible QA employee is needed.`);
    const r1 = await allocateOn(page, sh.name, date, F.name);
    await alloc.openManual(); await alloc.filter(sh.name, date);
    const addStaff = await page.getByRole('button', { name: /Add Staff/i }).count();
    const r2 = addStaff ? await alloc.allocate(second) : { toasts: 'no "Add Staff" shown — spot already filled', status: 0 };
    if (/Successfully/i.test(r2.toasts)) test.info().annotations.push({ type: 'Created data', description: `Allocation ${sh.name} → ${second} on ${date.toDateString()}` });
    actual(`First (${F.name}): "${r1.toasts || 'none'}". Second (${second}): "${r2.toasts || 'none'}".`);
    expect(r1.toasts).toMatch(/Allocation Added Successfully/i);
    expect(r2.toasts).toMatch(/Allocation Added Successfully/i);
    expect(r2.toasts).not.toMatch(/spot/i);
  });

  test('REG-SHF-009 Two shifts same day for one employee @regression @shift', async ({ page }) => {
    needEmployeeFacts();
    expected('Second QA shift on an already-allocated day: refused or saved with a message (≥ 8 h gap allowed per 24-Nov). Result recorded.');
    await signIn(page, 'admin');
    const sh = await mainQaShift(page);
    const date = weekdayAhead(17);
    const r1 = await allocateOn(page, sh.name, date);
    // second shift 01:00–05:00 the same day: 4 h before the 09:00 start (< 8 h gap)
    const late = await createQaShift(page, 'Late', { startTime: '01:00', endTime: '05:00', breakHours: 0 });
    expect(late.created, 'second QA shift created').toBe(true);
    const r2 = await allocateOn(page, late.name, date);
    actual(`First (${sh.name}): "${r1.toasts || 'none'}". Second (${late.name} 01:00–05:00, gap 4 h): "${r2.toasts || 'none'}" (server ${r2.status}).`);
    expect(r1.toasts).toMatch(/Allocation Added Successfully/i);
    expect(r2.toasts, 'a visible message for the second shift').not.toBe('');
  });

  test('REG-SHF-010 Auto-allocation preview is a draft; Cancel leaves nothing @regression @shift', async ({ page }) => {
    needsYes('REG-SHF-010', 'Auto Allocate previews ALL enabled shifts × eligible staff (non-QA too)');
    expected('"Successfully Cancelled"; nothing remains in the Allocation list; non-QA staff untouched.');
    await signIn(page, 'admin');
    const alloc = new AllocationPage(page); await alloc.openList();
    const before = await tableRows(page);
    let start = addDays(new Date(), 200); while (start.getDay() !== 0) start = addDays(start, 1);
    const auto = new AutoAllocationPanel(page); await auto.open();
    const pre = await auto.preview(start, start);
    const mark = await startToasts(page);
    await page.getByRole('button', { name: /^Cancel$/i }).last().click();
    const msg = await toastTexts(page, mark, 20_000, /Cancel/i);
    await alloc.openList();
    const after = await tableRows(page);
    actual(`Preview ${start.toDateString()}: ${pre.shown ? pre.text.slice(0, 300) : `no summary ("${pre.toasts}")`}. Cancel: "${msg || 'none'}". Rows ${before.length} → ${after.length}.`);
    expect(msg).toMatch(/Successfully Cancelled/i);
    expect(after).toEqual(before);
  });

  test('REG-SHF-011 Claim Shift after an auto allocation @regression @shift', async ({ page }) => {
    needsYes('REG-SHF-011', 'needs an Auto Allocate run (touches all eligible staff) to create open slots; employee login');
    expected('The employee can claim an open slot on the Shift Calendar (ADO 10732 behaviour).');
    await signIn(page, 'employee');
    const cal = new ShiftCalendarPage(page); await cal.open();
    const claim = page.getByRole('button', { name: /Claim/i }).first();
    for (let i = 0; i < 3 && !(await claim.isVisible().catch(() => false)); i++) { await page.getByRole('button', { name: 'Next', exact: true }).click(); await page.waitForTimeout(2500); }
    test.skip(!(await claim.isVisible().catch(() => false)), 'Test data: no open slot to claim in the next 3 months (run Auto Allocate first, with yes).');
    const mark = await startToasts(page);
    await claim.click();
    await page.getByRole('button', { name: /^(Claim|Yes|Confirm)$/i }).last().click().catch(() => {});
    const msg = await toastTexts(page, mark, 30_000);
    actual(`Claim: "${msg || 'none'}".`);
    if (/Success/i.test(msg)) test.info().annotations.push({ type: 'Created data', description: `Claimed open shift for ${F.name}` });
    expect(msg).toMatch(/Success|Claimed/i);
  });

  test('REG-SHF-012 Overnight-ending shift never shows negative/zero duration @regression @shift @prod-safe', async ({ page }) => {
    expected('A 12:00–00:00 shift shows 12 h gross / 11 h net in the list, Allocation and Shift Calendar; never −12, 0 or 24.');
    await signIn(page, 'admin');
    const list = new ShiftListPage(page); await list.open();
    const row = (await list.allRows()).find((r) => /12:00 PM\s*\|\s*12:00 AM|12:00\s*\|\s*00:00/.test(r));
    test.skip(!row, 'Test data: no 12:00–00:00 shift on this server.');
    const name = row.split(' | ')[1].trim();
    const alloc = new AllocationPage(page); await alloc.openList();
    const allocRows = await alloc.listRows(name);
    await new ShiftCalendarPage(page).open();
    const calText = (await page.getByText(name).allInnerTexts().catch(() => [])).join(' || ');
    const all = [row, ...allocRows, calText].join(' || ');
    actual(`List: ${row}. Allocation: ${allocRows.join(' || ') || 'none'}. Calendar: ${calText || 'not in this week'}.`);
    expect(all).not.toMatch(/-\s*12|\b0+:00 ?h|\b24 ?h|\b-\d/);
  });

  test('REG-SHF-013 Full-day leave on allocated day removes the allocation @regression @shift', async ({ page }) => {
    needEmployeeFacts();
    expected('Approval confirmation names 1 shift; allocation removed from the calendar; not restored after the leave is cancelled; balance B−1 then B.');
    await signIn(page, 'admin');
    const sh = await mainQaShift(page);
    const date = weekdayAhead(18);
    const a = await allocateOn(page, sh.name, date);
    expect(a.toasts).toMatch(/Allocation Added Successfully/i);
    const applied = await applyLeaveOn(page, date);
    const approve = await adminLeaveAction(page, date, 'Approve');
    const afterApprove = await calendarCell(page, date);
    const cancel = await adminLeaveAction(page, date, 'Cancel', 'Approved');
    const afterCancel = await calendarCell(page, date);
    actual(`Leave: "${applied}". Approve: "${approve.msg}" (confirmation: ${approve.confirmText.slice(0, 200)}). Cell after approve: "${afterApprove}". Cancel: "${cancel.msg}". Cell after cancel: "${afterCancel}". (Balance B−1 / B is read in the Leave suite.)`);
    expect(approve.msg).toMatch(/Approved/i);
    expect(approve.confirmText, 'confirmation names the shift').toMatch(/1 shift|shift/i);
    expect(afterApprove).not.toContain(sh.name);
    expect(afterCancel, 'not restored after cancel').not.toContain(sh.name);
  });

  test('REG-SHF-014 Rest-gap rule between allocations @regression @shift', async ({ page }) => {
    needEmployeeFacts();
    expected('Next-day shifts 7 h after the 17:00 end are refused with a visible reason (not silently hidden); 8 h and 12 h gaps are allowed.');
    await signIn(page, 'admin');
    const sh = await mainQaShift(page);
    // Each gap uses its own pair of days (2, 6 and 11 days ahead) so the three checks do not disturb each other
    // or the other tests (which use 15+ days ahead).
    const results = [];
    for (const [i, [gap, start, end]] of [[7, '00:00', '04:00'], [8, '01:00', '05:00'], [12, '05:00', '08:00']].entries()) {
      const day = weekdayAhead([2, 6, 11][i]);
      let after = addDays(day, 1); while (!isWeekday(after)) after = addDays(after, 1);
      const g = await createQaShift(page, `Gap${gap}`, { startTime: start, endTime: end, breakHours: 0 });
      await allocateOn(page, sh.name, day);
      const r = await allocateOn(page, g.name, after);
      results.push({ gap, toasts: r.toasts, offered: r.offered.join(', ') });
    }
    actual(results.map((r) => `${r.gap} h: "${r.toasts || 'none'}" (offered: ${r.offered})`).join(' | '));
    expect(results[0].toasts, '7 h refused').not.toMatch(/Allocation Added Successfully/i);
    expect(results[0].toasts, '7 h refusal has a visible reason').toMatch(/gap|rest|hour|8/i);
    expect(results[1].toasts, '8 h allowed').toMatch(/Allocation Added Successfully/i);
    expect(results[2].toasts, '12 h allowed').toMatch(/Allocation Added Successfully/i);
  });

  test('REG-SHF-015 Staff picker offers only the shift\'s branch @regression @shift @prod-safe', async ({ page }) => {
    needEmployeeFacts();
    test.skip(!OTHER, 'Test data: <ENV>_OTHER_BRANCH_EMPLOYEE missing in .env.');
    expected(`Allocate for a QA shift on ${F.branch}: only ${F.branch} employees listed; ${OTHER} (other branch) not offered.`);
    await signIn(page, 'admin');
    const sh = await existingQaShift(page);
    test.skip(!sh, 'Test data: no QA shift exists yet (created by Smoke / REG-SHF-007).');
    const alloc = new AllocationPage(page); await alloc.openManual();
    await alloc.filter(sh.name, weekdayAhead(19));
    const offered = await alloc.offeredEmployees();
    await page.keyboard.press('Escape');
    actual(`Offered for ${sh.name}: ${offered.join(', ') || 'none'}. Cancelled.`);
    expect(offered.join(' ')).not.toContain(OTHER);
  });

  test('REG-SHF-016 Disabled shift not offered in Assign Shift @regression @shift', async ({ page }) => {
    needEmployeeFacts();
    expected('A disabled QA shift is not offered in Manual Allocation; offered again after re-enabling.');
    await signIn(page, 'admin');
    const sh = await mainQaShift(page);
    const offeredNames = async () => {
      const alloc = new AllocationPage(page); await alloc.openManual();
      await page.getByRole('combobox').first().click(); await pause(page, 1200);
      const items = await page.locator('[cmdk-item]').allInnerTexts();
      await page.keyboard.press('Escape');
      return items.map((x) => x.trim());
    };
    const off = await setShiftEnabled(page, sh.code, false);
    const whileDisabled = await offeredNames();
    const on = await setShiftEnabled(page, sh.code, true);
    const afterEnable = await offeredNames();
    actual(`Disable: "${off}". Offered while disabled: ${whileDisabled.includes(sh.name) ? 'YES' : 'no'}. Enable: "${on}". Offered after: ${afterEnable.includes(sh.name) ? 'yes' : 'NO'}.`);
    expect(whileDisabled).not.toContain(sh.name);
    expect(afterEnable).toContain(sh.name);
  });

  test('REG-SHF-017 Employee claim and overlap refusal @regression @shift', async ({ page }) => {
    expected('First claim of an open slot succeeds; claiming an overlapping slot is refused with an error.');
    await signIn(page, 'employee');
    const cal = new ShiftCalendarPage(page); await cal.open();
    const claims = page.getByRole('button', { name: /Claim/i });
    test.skip((await claims.count()) < 2, 'Test data: needs two overlapping open slots on the employee\'s Shift Calendar this month.');
    const claimOne = async (n) => {
      const mark = await startToasts(page);
      await claims.nth(n).click();
      await page.getByRole('button', { name: /^(Claim|Yes|Confirm)$/i }).last().click().catch(() => {});
      return toastTexts(page, mark, 30_000);
    };
    const first = await claimOne(0);
    await pause(page, 3000);
    const second = await claimOne(0);
    actual(`First claim: "${first || 'none'}". Overlapping claim: "${second || 'none'}".`);
    if (/Success/i.test(first)) test.info().annotations.push({ type: 'Created data', description: `Claimed open shift for ${F.name}` });
    expect(first).toMatch(/Success|Claimed/i);
    expect(second).not.toMatch(/Success/i);
    expect(second).toMatch(/overlap|already|error/i);
  });

  test('REG-SHF-018 Auto allocation respects weekly hours cap; summary and notification @regression @shift', async ({ page }) => {
    needsYes('REG-SHF-018', 'Auto Allocate rosters ALL enabled shifts × eligible staff (non-QA too)');
    expected('No one over the weekly cap in the Sun–Sat week; summary counts match the rows; employees get a notification.');
    await signIn(page, 'admin');
    const alloc = new AllocationPage(page); await alloc.openList();
    let start = addDays(new Date(), 180); while (start.getDay() !== 0) start = addDays(start, 1);
    const end = addDays(start, 6);
    const auto = new AutoAllocationPanel(page); await auto.open();
    const pre = await auto.preview(start, end);
    expect(pre.shown, 'Auto Allocation Summary shown').toBe(true);
    const r = await auto.confirm();
    test.info().annotations.push({ type: 'Created data', description: `Auto allocation ${start.toDateString()} – ${end.toDateString()} (all eligible staff)` });
    await alloc.openList();
    const fmt = (d) => `${String(d.getDate()).padStart(2, '0')} ${d.toLocaleString('en-GB', { month: 'short' })} ${d.getFullYear()}`;
    const rows = await page.locator('tbody tr').filter({ hasText: new RegExp(`${fmt(start)}|${fmt(end)}`) }).evaluateAll((x) => x.map((e) => e.innerText.replace(/\s+/g, ' ').trim()));
    await signIn(page, 'employee');
    await page.locator('[aria-label*="otification" i], button:has(svg[class*="bell" i])').first().click().catch(() => {});
    await pause(page, 2500);
    const notes = (await page.locator('[role=dialog], [role=menu], [data-radix-popper-content-wrapper]').last().innerText().catch(() => '')).replace(/\s+/g, ' ');
    actual(`Summary: ${pre.text.slice(0, 500)}. Confirm: "${r.toasts}". Rows for the week: ${rows.length}. Employee notifications: ${notes.slice(0, 300) || 'none'}. (Weekly-cap per employee: compare the summary hours with each contract.)`);
    expect(r.toasts).toMatch(/Successfully Allocated/i);
    expect(rows.length).toBeGreaterThan(0);
    expect(notes).toMatch(/shift|allocat/i);
  });

  test('REG-SHF-019 Esc does not close a form with unsaved data @regression @shift @prod-safe', async ({ page }) => {
    expected('With text typed, Esc keeps the Add Shift drawer and the Add Staff panel open (or asks to discard); the data is kept.');
    await signIn(page, 'admin');
    const list = new ShiftListPage(page); await list.open();
    await list.openDrawer();
    await list.drawer.getByPlaceholder('Shift Name').fill('QA Reg Esc');
    await page.keyboard.press('Escape'); await pause(page, 1000);
    const drawerOpen = await list.drawer.isVisible().catch(() => false);
    const kept = drawerOpen ? await list.drawer.getByPlaceholder('Shift Name').inputValue() : '';
    const asked = await page.getByText(/discard|unsaved/i).count();
    if (drawerOpen) await list.close();
    actual(`Add Shift after Esc: ${drawerOpen ? `open, Name "${kept}"` : 'CLOSED'}; discard prompt: ${asked ? 'yes' : 'no'}.`);
    if (!drawerOpen && !asked) failureType('Known defect', 'D-45 / OUR-SHF-D5 still present (Esc closes the form with unsaved data)');
    expect(drawerOpen || asked > 0).toBe(true);
  });

  test('REG-SHF-020 Holiday marker on the roster @regression @shift', async ({ page }) => {
    expected('A QA holiday on a QA branch is marked on that day of the Shift Calendar week for the branch\'s staff.');
    // Holiday writes are allowed only in the QA Auto organisation → the whole case runs there.
    await signIn(page, 'qaAdmin');
    await ensureQaMastersOn(page, { branch: qaMaster('branch', 'E2E_QA_BRANCH') });   // created when missing
    await openMenu(page, 'Organization', 'Holiday Policy', '/app/organization/holidaypolicy');
    const name = `QA Reg Holiday ${stamp()}`;
    const date = weekdayAhead(24);
    await page.getByRole('button', { name: /Add Holiday/i }).first().click();
    const d = dialog(page);
    await d.getByLabel(/Name/i).or(d.getByPlaceholder(/Name/i)).first().fill(name);
    await pickDate(page, d.getByRole('button', { name: /Pick a Date|Date/ }).first(), date);
    await d.getByText(/Branch/i).first().locator('xpath=following::*[@role="combobox"][1]').click().catch(() => {});
    // the tester's own QA branch (test data "QA branch"); never another branch — the holiday changes its employees' days
    await pickQaOption(page, qaMaster('branch', 'E2E_QA_BRANCH'));
    await page.keyboard.press('Escape').catch(() => {});
    const msg = await clickAndRead(d, /^(Add|Save)$/i);
    if (/Success/i.test(msg)) test.info().annotations.push({ type: 'Created data', description: `Holiday ${name} on ${date.toDateString()} (QA Auto)` });
    const cal = new ShiftCalendarPage(page); await cal.open();
    const range = page.getByText(/\d{1,2} \w{3} \d{4} - \d{1,2} \w{3} \d{4}/).first();
    test.skip(!(await range.isVisible().catch(() => false)), 'Test data: the QA Auto organisation has no Shift Calendar week grid.');
    await cal.adminWeekOf('__none__', date);
    const marker = await page.getByText(new RegExp(`Holiday|${name}`, 'i')).count();
    actual(`Holiday "${msg || 'none'}". Week of ${date.toDateString()}: holiday marker ×${marker}.`);
    expect(marker).toBeGreaterThan(0);
  });

  test('REG-SHF-021 Shift validity span rule @regression @shift', async ({ page }) => {
    needEmployeeFacts();
    expected('A QA shift valid < 2 days is refused (N103); a 2-day span saves.');
    await signIn(page, 'admin');
    const day = addDays(new Date(), 2);
    const short = await createQaShift(page, 'Span', { nonExpiring: false, start: day, end: day });
    const ok = await createQaShift(page, 'SpanTwo', { nonExpiring: false, start: day, end: addDays(day, 1) });
    actual(`1-day span: "${short.toasts || 'none'}" saved ${short.created}. 2-day span: "${ok.toasts || 'none'}" saved ${ok.created}.`);
    expect(short.created, 'short span refused').toBe(false);
    expect(ok.created, '2-day span saved').toBe(true);
  });

  test('REG-SHF-022 Accept / reject a cover request @regression @shift', async () => {
    expected('Cover request: colleague accepts one, rejects another; statuses update for both employees and the admin.');
    test.skip(true, `Test data: needs a second employee login (the colleague) in ${orgName()}; only one employee login (the Run-as employee) is configured.`);
  });

  test('REG-SHF-023 Single-day allocation; edit end date and spots @regression @shift', async ({ page }) => {
    needEmployeeFacts();
    expected('A one-day allocation is shown alone; edits to an allocation\'s end date and spots persist on the list and calendar after reload.');
    await signIn(page, 'admin');
    const sh = await mainQaShift(page);
    const date = weekdayAhead(25);
    const r = await allocateOn(page, sh.name, date);
    const alloc = new AllocationPage(page); await alloc.openList();
    const fmt = `${String(date.getDate()).padStart(2, '0')} ${date.toLocaleString('en-GB', { month: 'short' })} ${date.getFullYear()}`;
    const row = page.locator('tbody tr').filter({ hasText: sh.name }).filter({ hasText: fmt }).first();
    const single = await row.innerText().catch(() => '');
    await row.click();
    const d = dialog(page);
    const editable = await d.isVisible().catch(() => false);
    let edit = 'no edit form opened';
    let newEnd = addDays(date, 1); while (!isWeekday(newEnd)) newEnd = addDays(newEnd, 1);
    if (editable) {
      await pickDate(page, d.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).nth(1), newEnd).catch(() => {});
      await d.getByPlaceholder(/Spots/i).first().fill('2').catch(() => {});
      edit = await clickAndRead(d, /^(Update|Save)$/i);
    }
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const rowsAfter = await alloc.listRows(sh.name);
    const cell = await calendarCell(page, newEnd);
    actual(`Allocate: "${r.toasts}". Row: ${single.replace(/\s+/g, ' ')}. Edit (end ${newEnd.toDateString()}, spots 2): "${edit}". After reload: ${rowsAfter.join(' || ')}. Calendar ${newEnd.toDateString()}: "${cell}".`);
    expect(r.toasts).toMatch(/Allocation Added Successfully/i);
    expect(editable, 'allocation opens for editing').toBe(true);
    expect(edit).toMatch(/Success/i);
    expect(cell).toContain(sh.name);
  });

  test('REG-SHF-024 Allocation beyond contract hours @regression @shift', async ({ page }) => {
    needEmployeeFacts();
    expected('Allocating a QA employee past their contract hours for the week is refused or warned (N72); text recorded.');
    await signIn(page, 'admin');
    // 12-hour QA shift, Mon–Fri of one week = 55 h net → beyond a normal contract
    const long = await createQaShift(page, 'Long', { startTime: '08:00', endTime: '20:00', breakHours: 1 });
    expect(long.created, '12-hour QA shift created').toBe(true);
    let mon = addDays(new Date(), 29); while (mon.getDay() !== 1) mon = addDays(mon, 1);
    const toasts = [];
    for (let i = 0; i < 5; i++) toasts.push((await allocateOn(page, long.name, addDays(mon, i))).toasts || 'none');
    actual(toasts.map((t, i) => `${addDays(mon, i).toDateString()}: "${t}"`).join(' | '));
    expect(toasts.join(' '), 'refused or warned once over contract hours').toMatch(/contract|hours|exceed|limit|warning/i);
  });

  test('REG-SHF-025 Allocation edit and delete reflect on the calendar @regression @shift', async ({ page }) => {
    needEmployeeFacts();
    expected('The Shift Calendar changes after the allocation is edited and again after it is deleted; no ghost entry.');
    await signIn(page, 'admin');
    const sh = await mainQaShift(page);
    const date = weekdayAhead(26);
    const r = await allocateOn(page, sh.name, date);
    expect(r.toasts).toMatch(/Allocation Added Successfully/i);
    const created = await calendarCell(page, date);
    const alloc = new AllocationPage(page); await alloc.openList();
    const fmt = `${String(date.getDate()).padStart(2, '0')} ${date.toLocaleString('en-GB', { month: 'short' })} ${date.getFullYear()}`;
    const row = () => page.locator('tbody tr').filter({ hasText: sh.name }).filter({ hasText: fmt }).first();
    // edit: move the end one weekday later
    await row().click();
    let newEnd = addDays(date, 1); while (!isWeekday(newEnd)) newEnd = addDays(newEnd, 1);
    await pickDate(page, dialog(page).getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).nth(1), newEnd).catch(() => {});
    const edit = await clickAndRead(dialog(page), /^(Update|Save)$/i);
    const edited = await calendarCell(page, newEnd);
    // delete
    await alloc.openList();
    const mark = await startToasts(page);
    await row().getByRole('button', { name: /Delete/i }).or(row().locator('[aria-label*="delete" i], svg[class*="trash" i]')).first().click();
    await page.getByRole('button', { name: /^(Yes|Delete|Confirm)$/i }).last().click().catch(() => {});
    const del = await toastTexts(page, mark, 30_000);
    const gone1 = await calendarCell(page, date);
    const gone2 = await calendarCell(page, newEnd);
    actual(`Calendar after create: "${created}". Edit: "${edit}"; ${newEnd.toDateString()}: "${edited}". Delete: "${del}"; after delete: "${gone1}" / "${gone2}".`);
    expect(created).toContain(sh.name);
    expect(edited, 'edit shown on the calendar').toContain(sh.name);
    expect(gone1, 'no ghost entry').not.toContain(sh.name);
    expect(gone2, 'no ghost entry').not.toContain(sh.name);
  });

  // ======================= B. Defect / finding retests =======================

  test('REG-SHF-026 Staff pickers ignore the shift\'s branch (D-43) @regression @shift @negative @prod-safe', async ({ page }) => {
    needEmployeeFacts();
    test.skip(!OTHER, 'Test data: <ENV>_OTHER_BRANCH_EMPLOYEE missing in .env.');
    expected(`Add Staff on a ${F.branch} QA shift lists only ${F.branch} staff (confirmed N86).`);
    await signIn(page, 'admin');
    const sh = await existingQaShift(page);
    test.skip(!sh, 'Test data: no QA shift exists yet.');
    const alloc = new AllocationPage(page); await alloc.openManual();
    await alloc.filter(sh.name, weekdayAhead(20));
    const offered = await alloc.offeredEmployees();
    await page.keyboard.press('Escape');
    actual(`Offered: ${offered.join(', ') || 'none'}.`);
    if (offered.join(' ').includes(OTHER)) failureType('Known defect', 'D-43 (ADO 9027/9775) still present');
    expect(offered.join(' ')).not.toContain(OTHER);
  });

  test('REG-SHF-027 Half-day leave approval keeps the shift for the other half (D-44, MON-0044) @regression @shift', async ({ page }) => {
    needEmployeeFacts();
    expected('Approving a First-Half leave on a rostered QA day keeps the shift for the other half (cancel-restore: N164 intended on US3; CL-21 open on US13).');
    await signIn(page, 'admin');
    const sh = await mainQaShift(page);
    const date = weekdayAhead(27);
    const a = await allocateOn(page, sh.name, date);
    expect(a.toasts).toMatch(/Allocation Added Successfully/i);
    const applied = await applyLeaveOn(page, date, { half: true });
    const approve = await adminLeaveAction(page, date, 'Approve');
    const cell = await calendarCell(page, date);
    actual(`Leave: "${applied}". Approve: "${approve.msg}". Calendar cell after approval: "${cell}".`);
    if (!cell.includes(sh.name)) failureType('Known defect', 'D-44 / MON-0044 still present (half-day approval removed the whole shift)');
    expect(cell).toContain(sh.name);
  });

  test('REG-SHF-028 Leave approval on a Variable roster day keeps off-day logic (US3-0008) @regression @shift', async ({ page }) => {
    test.skip(!VARIABLE, 'Test data: <ENV>_VARIABLE_EMPLOYEE (a QA employee on a Variable roster with a login) missing in .env.');
    expected('Approving leave on the Variable QA employee\'s only roster day does not fall back to Fixed off-day logic (leave days re-counted with the roster).');
    await signIn(page, 'admin');
    const ls = new LeaveStatusPage(page); await ls.open();
    await ls.switchToAdmin.click(); await pause(page, 2000);
    await ls.search.fill(VARIABLE); await ls.search.press('Enter'); await pause(page, 2500);
    const rows = (await tableRows(page)).filter((r) => /Pending/i.test(r));
    test.skip(!rows.length, `Test data: ${VARIABLE} has no pending leave on a roster day to approve.`);
    await page.locator('tbody tr').filter({ hasText: /Pending/ }).first().click();
    const dlg = page.locator('[role=dialog]').last();
    const before = (await dlg.innerText()).replace(/\s+/g, ' ');
    const mark = await startToasts(page);
    await dlg.getByRole('button', { name: /^Approve$/i }).first().click();
    await page.locator('[role=dialog], [role=alertdialog]').last().getByRole('button', { name: /^(Approve|Yes|Confirm)$/i }).last().click().catch(() => {});
    const msg = await toastTexts(page, mark, 30_000);
    await ls.open(); await ls.switchToAdmin.click(); await pause(page, 2000);
    await ls.search.fill(VARIABLE); await ls.search.press('Enter'); await pause(page, 2500);
    const after = (await tableRows(page)).join(' || ');
    const days = (s) => Number((s.match(/(\d+(?:\.\d+)?)\s*day/i) || [0, NaN])[1]);
    actual(`Before: ${before.slice(0, 300)}. Approve: "${msg}". Rows after: ${after.slice(0, 400)}.`);
    test.info().annotations.push({ type: 'Created data', description: `Approved a pending leave of ${VARIABLE}` });
    if (!isNaN(days(before)) && !after.includes(String(days(before)))) failureType('Known defect', 'US3-0008 still present (leave days re-counted with Fixed fallback)');
    expect(msg).toMatch(/Approved/i);
    if (!isNaN(days(before))) expect(after).toContain(String(days(before)));
  });

  test('REG-SHF-029 Overnight shift end stored 12 h off on +12 branch (MON-0051) @regression @shift', async ({ page }) => {
    needsYes('REG-SHF-029', 'moves a QA branch to a +12 time zone (branch time-zone move)');
    expected('An overnight QA shift on a +12 branch keeps End after Start (22:00–06:00 next day).');
    test.skip(!process.env.REG_PLUS12_BRANCH, 'Test data: REG_PLUS12_BRANCH (a QA branch already moved to +12, with the yes) not set.');
    await signIn(page, 'admin');
    const sh = await createQaShift(page, 'Plus', { startTime: '22:00', endTime: '06:00', branch: process.env.REG_PLUS12_BRANCH, spots: undefined });
    const resp = page.waitForResponse((r) => r.request().method() === 'GET' && /\/(?:v4|api)\/.*shift/i.test(r.url()), { timeout: 120_000 }).catch(() => null);
    await new ShiftListPage(page).open();
    const res = await resp;
    const body = res ? JSON.stringify(await res.json().catch(() => ({}))) : '';
    const stored = (body.match(new RegExp(`${sh.code}[^}]*`)) || [''])[0].slice(0, 300);
    actual(`Created "${sh.toasts}". List row: ${sh.row}. Stored: ${stored || 'not found in GET'}.`);
    if (/\|\s*10:00 AM\s*\|/.test(sh.row) || /06:00 PM/.test(sh.row)) failureType('Known defect', 'MON-0051 still present (end stored 12 h off)');
    expect(sh.row).toMatch(/10:00 PM|22:00/);
    expect(sh.row).toMatch(/06:00 AM|06:00/);
  });

  test('REG-SHF-030 Editing a shift\'s start updates today\'s allocation or warns (MON-0064) @regression @shift', async ({ page }) => {
    expected('Ruling pending: after editing the start of a QA shift allocated today, either today\'s check-in uses the new start or the edit shows a notice. Behaviour recorded.');
    await signIn(page, 'admin');
    const today = addDays(new Date(), 0);
    const st = readState(S);
    const sh = st.main;
    test.skip(!sh, 'Test data: needs the run\'s QA shift (REG-SHF-007).');
    const cell = await calendarCell(page, today);
    test.skip(!cell.includes(sh.name), `Test data: ${F.name} has no ${sh.name} allocation today (Manual Allocation of today is needed first).`);
    const d = await openShift(page, sh.code);
    await pickTimeIn(page, d, 0, '10:00');
    const edit = await clickAndRead(d, /^(Update|Save)$/i);
    const { CheckInPage } = require('../../pages/AttendancePages');
    await signIn(page, 'employee');
    const ci = new CheckInPage(page); await ci.open();
    const text = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).replace(/\s+/g, ' ');
    // restore
    await signIn(page, 'admin');
    const d2 = await openShift(page, sh.code);
    await pickTimeIn(page, d2, 0, '09:00');
    const restore = await clickAndRead(d2, /^(Update|Save)$/i);
    actual(`Edit start 09:00 → 10:00: "${edit}". Check-In page: ${text.slice(0, 300)}. Restore: "${restore}".`);
    expect(/10:00/.test(text) || /notice|warning|allocat/i.test(edit), 'new start flows to today, or the edit warns').toBe(true);
  });

  test('REG-SHF-031 Rotation Cycle Length accepts decimal; raw out_of_range (MON-0023) @regression @shift @negative', async ({ page }) => {
    expected('Cycle Length 2.5 is refused: integer only, with a readable error (no raw "out_of_range"); nothing saved.');
    await signIn(page, 'admin');
    await openMenu(page, 'Shifts', 'Shift Rotation', '/app/shifts/rotation');
    await page.getByRole('button', { name: /Add|Create|Rotation/i }).first().click().catch(() => {});
    const box = dialog(page).or(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))')).first();
    const len = box.getByLabel(/Cycle Length/i).or(box.getByPlaceholder(/Cycle Length/i)).first();
    test.skip(!(await len.isVisible().catch(() => false)), 'Test data: no Rotation Cycle Length field on this build.');
    await box.getByLabel(/Name/i).or(box.getByPlaceholder(/Name/i)).first().fill(`QA Reg Rota ${stamp()}`).catch(() => {});
    await len.fill('2.5');
    const shown = await len.inputValue();
    const msg = await clickAndRead(box, /^(Add|Save|Create|Generate)$/i, 20_000);
    const inline = (await box.innerText()).replace(/\s+/g, ' ');
    await page.keyboard.press('Escape');
    actual(`Field shows "${shown}"; message "${msg || 'none'}"; inline text ${(inline.match(/[^.]*(integer|whole|out_of_range|invalid)[^.]*/i) || ['none'])[0]}.`);
    if (/out_of_range/i.test(msg + inline)) failureType('Known defect', 'MON-0023 still present (raw out_of_range)');
    expect(msg).not.toMatch(/Success/i);
    expect(msg + inline).not.toMatch(/out_of_range/i);
  });

  test('REG-SHF-032 Rota-generated allocation counts spots on rostered days only (MON-0030) @regression @shift @prod-safe', async ({ page }) => {
    expected('Ruling pending: a rota-generated allocation row counts spots on rostered days only. Counts recorded.');
    await signIn(page, 'admin');
    const alloc = new AllocationPage(page); await alloc.openList();
    const rows = (await tableRows(page)).filter((r) => /rota|rotation/i.test(r));
    test.skip(!rows.length, 'Test data: no rota-generated allocation row on the first page.');
    const h = await tableHeaders(page);
    actual(`Columns: ${h.join(' | ')}. Rota rows: ${rows.join(' || ')}.`);
    const m = rows[0].match(/(\d+)\s*\/\s*(\d+)/);
    expect(m, 'Spots Filled shown as n / total').not.toBeNull();
  });

  test('REG-SHF-033 Disabled shift still offered as Open Shift (D-46) @regression @shift', async ({ page }) => {
    needEmployeeFacts();
    expected('A disabled QA shift is not offered as an Open Shift on the Shift Calendar (allocations rule awaited, X2-HELD-11). Re-enabled afterwards.');
    await signIn(page, 'admin');
    const sh = await mainQaShift(page);
    const off = await setShiftEnabled(page, sh.code, false);
    await signIn(page, 'employee');
    const cal = new ShiftCalendarPage(page); await cal.open();
    const open = await page.getByText(sh.name).count();
    await signIn(page, 'admin');
    const on = await setShiftEnabled(page, sh.code, true);
    actual(`Disable: "${off}". "${sh.name}" on the employee calendar while disabled: ×${open}. Enable: "${on}".`);
    if (open) failureType('Known defect', 'D-46 still present (disabled shift offered)');
    expect(open).toBe(0);
  });

  test('REG-SHF-034 Esc inside a picker closes only the picker (D-45) @regression @shift @prod-safe', async ({ page }) => {
    expected('Esc inside the Start Date / time picker closes only the picker; the Add Shift drawer stays open.');
    await signIn(page, 'admin');
    const list = new ShiftListPage(page); await list.open();
    await list.openDrawer();
    await list.drawer.getByRole('button', { name: /^Start Date$|\d{2}\/\d{2}\/\d{4}/ }).first().click();
    await page.waitForTimeout(800);
    await page.keyboard.press('Escape'); await page.waitForTimeout(800);
    const afterDate = await list.drawer.isVisible().catch(() => false);
    let afterTime = false;
    if (afterDate) {
      await list.drawer.getByPlaceholder('Pick a Time').first().click(); await page.waitForTimeout(800);
      await page.keyboard.press('Escape'); await page.waitForTimeout(800);
      afterTime = await list.drawer.isVisible().catch(() => false);
    }
    await list.close();
    actual(`Drawer after Esc in date picker: ${afterDate ? 'open' : 'CLOSED'}; after Esc in time picker: ${afterTime ? 'open' : 'CLOSED'}.`);
    if (!afterDate || !afterTime) failureType('Known defect', 'D-45 / OUR-SHF-D5 still present');
    expect(afterDate).toBe(true);
    expect(afterTime).toBe(true);
  });

  test('REG-SHF-035 Refused shift save gives a persistent message with reason (D-58) @regression @shift @negative', async ({ page }) => {
    needEmployeeFacts();
    expected('A refused shift save (Start = End) shows a persistent message with the reason, not a vanishing toast or no reason.');
    await signIn(page, 'admin');
    const list = new ShiftListPage(page); await list.open();
    const before = await list.allRows();
    await list.openDrawer();
    await list.fill(shiftData({ code: `QARMsg${stamp()}`, name: `QA Reg Msg ${stamp()}`, startTime: '09:00', endTime: '09:00' }));
    const r = await list.add();
    await page.waitForTimeout(10_000);
    const inline = r.drawerOpen ? (await list.drawer.innerText()).replace(/\s+/g, ' ') : '';
    const stillToast = await page.locator('.rnc__notification-item').count();
    await list.close();
    await list.open();
    const after = await list.allRows();
    const added = after.filter((x) => !before.includes(x));
    actual(`Toast "${r.toasts || 'none'}"; after 10 s: toasts visible ×${stillToast}; inline text: ${(inline.match(/[^.]*(time|start|end|same|must)[^.]*/i) || ['none'])[0]}. New rows: ${added.length}.`);
    if (added.length) test.info().annotations.push({ type: 'Created data', description: `Shift saved with Start = End: ${added.join(' || ')}` });
    const persistent = stillToast > 0 || /start|end|time/i.test(inline);
    if (!persistent) failureType('Known defect', 'D-58 still present (no persistent message / no reason)');
    expect(added.length).toBe(0);
    expect(persistent).toBe(true);
  });

  test('REG-SHF-036 Shift Calendar / Leave Calendar / Timesheet weeks start Sunday (D-62) @regression @shift @prod-safe', async ({ page }) => {
    expected('Shift Calendar, Leave Calendar and Timesheet weeks run Sunday–Saturday (N85); toolbar fits; Shift list columns consistent.');
    await signIn(page, 'admin');
    const firstDay = async () => page.evaluate(() => {
      const t = [...document.querySelectorAll('th, [role=columnheader], .rbc-header')].map((e) => e.innerText.trim()).find((x) => /^(Sun|Mon|Tue|Wed|Thu|Fri|Sat)/i.test(x));
      return t || '';
    });
    await new ShiftCalendarPage(page).open(); const shift = await firstDay();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
    await openMenu(page, 'Leave', 'Leave Calendar', '/app/leave/leavecalendar'); const leave = await firstDay();
    await openMenu(page, 'Timesheets', 'Timesheets', '/app/timesheets/timesheets'); const ts = await firstDay();
    const list = new ShiftListPage(page); await list.open(); const cols = await tableHeaders(page);
    actual(`First day — Shift Calendar "${shift}", Leave Calendar "${leave}", Timesheet "${ts}". Page wider than window: ${overflow}. Shift list columns: ${cols.join(' | ')}.`);
    const notSunday = [['Shift Calendar', shift], ['Leave Calendar', leave], ['Timesheet', ts]].filter(([, d]) => d && !/^Sun/i.test(d));
    if (notSunday.length) failureType('Known defect', `D-62 still present (${notSunday.map((x) => x[0]).join(', ')} not Sunday-first)`);
    expect(notSunday).toEqual([]);
    expect(overflow, 'toolbar fits the window').toBe(false);
  });

  test('REG-SHF-037 Manual Allocation dates enabled for a Non-Expiring shift (10663 guard) @regression @shift @prod-safe', async ({ page }) => {
    expected('For a Non-Expiring QA shift, Manual Allocation start/end dates are enabled (guard: ADO 10663 PASS 3.7.10).');
    await signIn(page, 'admin');
    const sh = await existingQaShift(page);
    test.skip(!sh, 'Test data: no QA shift (Non-Expiring) exists yet.');
    const alloc = new AllocationPage(page); await alloc.openManual();
    await page.getByRole('combobox').first().click();
    await page.locator('[cmdk-item]').filter({ hasText: sh.name }).first().click();
    const target = weekdayAhead(10);
    await page.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).first().click();
    const cal = page.locator('[role="dialog"]').last();
    const sel = cal.locator('select');
    if (await sel.count() >= 2) { await sel.nth(0).selectOption(String(target.getMonth())); await sel.nth(1).selectOption(String(target.getFullYear())); }
    const disabled = await cal.locator(`button[aria-label*="${dayLabel(target)}"]`).first().isDisabled().catch(() => true);
    await page.keyboard.press('Escape');
    actual(`${sh.name}: ${dayLabel(target)} in Manual Allocation is ${disabled ? 'DISABLED' : 'enabled'}.`);
    if (disabled) failureType('Known defect', 'OUR-SHF-D1 (ADO 10663) back');
    expect(disabled).toBe(false);
  });

  test('REG-SHF-038 Shift rostered on a holiday shows a marker / warning (X2-HELD-10) @regression @shift', async ({ page }) => {
    needEmployeeFacts();
    expected('Ruling pending: allocating a QA shift on a holiday shows a holiday marker or warning. Behaviour recorded.');
    await signIn(page, 'admin');
    await openMenu(page, 'Organization', 'Holiday Policy', '/app/organization/holidaypolicy');
    const rows = await tableRows(page);
    const limit = addDays(new Date(), 40);
    const hol = rows.map((r) => ({ r, d: new Date((r.match(/\d{1,2} \w{3} \d{4}|\w{3} \w{3} \d{2} \d{4}|\d{2}\/\d{2}\/\d{4}/) || [''])[0]) }))
      .find((x) => !isNaN(x.d) && x.d > new Date() && x.d <= limit && isWeekday(x.d));
    test.skip(!hol, `Test data: no weekday holiday within the next ~6 weeks in ${orgName()} (Manual Allocation limit).`);
    const sh = await mainQaShift(page);
    const r = await allocateOn(page, sh.name, hol.d);
    const cell = await calendarCell(page, hol.d);
    actual(`Holiday ${hol.r}. Allocate on ${hol.d.toDateString()}: "${r.toasts}". Calendar cell: "${cell}".`);
    expect(`${r.toasts} ${cell}`).toMatch(/holiday/i);
  });

  test('REG-SHF-039 Unallocated working day label (X2-HELD-12) @regression @shift @prod-safe', async ({ page }) => {
    expected('Ruling pending: an unallocated working day shows the agreed label ("Off Duty" today). Label recorded.');
    await signIn(page, 'admin');
    const cal = new ShiftCalendarPage(page); await cal.open();
    await seeTexts(page, ['Sunday', 'Saturday']);
    const cells = F.name ? await cal.adminWeekOf(F.name, weekdayAhead(35)) : null;
    const labels = await page.getByText(/Off Duty/i).count();
    actual(`Week cells for ${F.name || '(no employee fact)'}: ${cells ? cells.join(' | ') : 'not in grid'}; "Off Duty" labels on the page: ${labels}.`);
    expect(cells || [], 'employee row in the grid').not.toHaveLength(0);
    expect((cells || []).every((c) => c !== ''), 'no blank working day').toBe(true);
  });
});
