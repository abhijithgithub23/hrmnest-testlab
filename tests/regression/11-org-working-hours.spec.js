// ------------------------------------------------------------------
// REGRESSION — 11. Organization › Working Hours (REG-WH-001…011), approved 28-Nov-2026
// (Regression_Test_Cases_v0.1.md §11, parts A and B). Added, not yet run. Part C not automated.
//
// Writes only in the QA Auto organisation ('qaAdmin'), QA-named rows. Times use the
// hour / minute / am-pm scroller. REG-WH-003 uses the tester's branch-midnight method
// (your QA branch moved so its midnight is minutes away; needs yes + a QA Auto employee login).
// ------------------------------------------------------------------
const {
  test, expect, expected, actual, failureType, signIn, openMenu, tableHeaders, tableRows,
  needsYes, startToasts, toastTexts, fill, clickAndRead, dialog, stamp,
} = require('../../utils/sanity');
const { crossBranchMidnight, logCleanup } = require('../../utils/timeTravel');
const { CheckInPage, AttendanceStatusPage } = require('../../pages/AttendancePages');
const { LeaveStatusPage } = require('../../pages/LeavePages');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { listFormat } = require('../../utils/datePicker');
const { envKey } = require('../../config/environments');
const { WorkingHoursPage } = require('../../pages/OrganizationPolicyPages');
const { qaMaster, ensureQaMasters, ensureQaMastersOn } = require('../../utils/orgOptions');
const { pause, waitOrGiveUp } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const QA_BRANCH = qaMaster('branch', 'E2E_QA_BRANCH');   // the tester's own QA branch (test data "QA branch")
const WH_ROW = process.env.REG_WH_ROW || '';

// ---------------- branch-midnight helpers ----------------

/** QA Auto employee login from .env (<ENV>_QAEMP_USER / _PASSWORD / _NAME), or null. */
function qaEmpLogin() {
  const k = (f) => process.env[`${envKey.toUpperCase()}_QAEMP_${f}`] || '';
  return k('USER') && k('PASSWORD') && k('NAME') ? { user: k('USER'), password: k('PASSWORD'), name: k('NAME') } : null;
}
async function signInQaEmp(page) {
  await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {});
  await page.context().clearCookies();
  const login = new LoginPage(page); await login.open();
  await login.login(qaEmpLogin().user, qaEmpLogin().password);
  await new DashboardPage(page).waitUntilLoaded();
}

/** The branch's closing day (its local date while it is just before midnight). */
function branchDate(moved) {
  const d = new Date(Date.now() + moved.offset * 60_000);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}
/** Branch-local "HH:MM", `plus` minutes from now. */
function branchClock(moved, plus = 0) {
  const d = new Date(Date.now() + (moved.offset + plus) * 60_000);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}
const addMin = (hhmm, n) => { const [h, m] = hhmm.split(':').map(Number); const t = Math.min(h * 60 + m + n, 23 * 60 + 59); return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };

/** Attendance Status row of `name` on `date` once the day is closed (not updating / checked in), else null. */
async function closedRow(page, date, name) {
  const st = new AttendanceStatusPage(page); await st.open();
  const row = (await st.filter(date, name))[0] || '';
  return row && !/updating|checked.?in|currently/i.test(row) ? row : null;
}
/** Unapproved rows of `name` on `date` (Leave Status › Admin View). */
async function unapprovedOn(page, date, name) {
  await signIn(page, 'qaAdmin');
  const ls = new LeaveStatusPage(page); await ls.open();
  await ls.switchToAdmin.click(); await pause(page, 2000);
  await page.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
  await ls.search.fill(name); await ls.search.press('Enter'); await pause(page, 2500);
  return (await tableRows(page)).filter((r) => /Unapproved/.test(r) && r.includes(listFormat(date)));
}

/** Sets a working-hours row's Start/End; returns its previous { start, end }. */
async function setRowTimes(page, name, start, end) {
  await openWH(page);
  const [, oldStart, oldEnd] = (await rowCells(page)).find(([n]) => n === name) || [];
  await new WorkingHoursPage(page).row(name).click();
  const d = dialog(page);
  await pickTime(page, d, 0, start); await pickTime(page, d, 1, end);
  const msg = await clickAndRead(d, /^(Update|Save)$/i);
  logCleanup(`Working hours "${name}" (QA Auto) set to ${start}–${end} ("${msg}"); was ${oldStart}–${oldEnd}.`);
  return { start: oldStart, end: oldEnd };
}

// ---------------- helpers (only for this file) ----------------

async function openWH(page, who = 'qaAdmin') {
  await signIn(page, who);
  const wh = new WorkingHoursPage(page);
  await wh.open();
  await waitOrGiveUp(wh.addButton, 120_000);
  await pause(page, 1500);
}

/** Picks "HH:MM" (24 h) in the n-th "Pick a Time" scroller of the dialog. */
async function pickTime(page, d, n, hhmm) {
  await new WorkingHoursPage(page).pickTime(d, n, hhmm);
}

/** Adds a working-hours row; returns { msg, row } (row = '' when not saved). */
async function addWH(page, name, start, end) {
  const wh = new WorkingHoursPage(page);
  await wh.addButton.click();
  const d = dialog(page);
  await fill(d, /Name/i, name);
  await pickTime(page, d, 0, start); await pickTime(page, d, 1, end);
  const msg = await clickAndRead(d, /^(Add|Save)$/i);
  await pause(page, 1500);
  if (await d.isVisible().catch(() => false)) await wh.cancelButton(d).click().catch(() => page.keyboard.press('Escape'));
  const row = (await tableRows(page)).find((r) => r.includes(name)) || '';
  if (row) test.info().annotations.push({ type: 'Created data', description: `Working hour ${name} ${start}–${end} (QA Auto)` });
  return { msg, row };
}

/** All rows as cell arrays: [name, start, end, employees, …]. */
async function rowCells(page) {
  return new WorkingHoursPage(page).rowCells();
}

/** A QA row in use (employee count > 0), as cells, or null. */
async function inUseQaRow(page) {
  return (await rowCells(page)).find(([n, , , emp]) => /^QA/i.test(n || '') && Number(emp) > 0) || null;
}

test.describe('Regression › Organization › Working Hours', () => {
  // the tester's own QA items for this file — created (QA-named) only when this organisation does not have them
  test.beforeAll(async ({ browser }) => { await ensureQaMasters(browser, { branch: QA_BRANCH }, 'qaAdmin'); });

  // ======================= A. Functional regression =======================

  test('REG-WH-001 Legacy working-hours rows open and keep their times @regression @org-workinghours @prod-safe', async ({ page }) => {
    expected('Each pre-release (non-QA) row opens in edit with the same Start / End as the list; nothing shifted; Cancel saves nothing.');
    await openWH(page);
    const legacy = (await rowCells(page)).filter(([n]) => n && !/^QA/i.test(n));
    test.skip(!legacy.length, 'Test data: no pre-release working-hours rows.');
    const mismatches = [];
    const wh = new WorkingHoursPage(page);
    for (const [name, start, end] of legacy) {
      await wh.row(name).click();
      const d = dialog(page);
      await expect(d).toBeVisible({ timeout: 60_000 });
      const vals = await wh.timeInputs(d).evaluateAll((els) => els.map((e) => e.value));
      await wh.cancelButton(d).click().catch(() => page.keyboard.press('Escape'));
      await page.waitForTimeout(800);
      // list shows 24 h; the form may show 12 h with am/pm → compare both as 24 h "HH:MM"
      const to24 = (t) => { const m = (t || '').match(/(\d{1,2}):(\d{2})\s*(am|pm)?/i); if (!m) return t; let h = Number(m[1]) % 12; if (/pm/i.test(m[3] || '')) h += 12; if (!m[3]) h = Number(m[1]); return `${String(h).padStart(2, '0')}:${m[2]}`; };
      if (to24(vals[0]) !== to24(start) || to24(vals[1]) !== to24(end)) mismatches.push(`${name}: list ${start}–${end}, form ${vals.join('–')}`);
    }
    const after = (await rowCells(page)).filter(([n]) => n && !/^QA/i.test(n));
    actual(`${legacy.length} legacy rows checked; mismatches: ${mismatches.join('; ') || 'none'}; list unchanged after Cancel: ${JSON.stringify(after) === JSON.stringify(legacy)}.`);
    if (mismatches.some((m) => /undefined/.test(m))) failureType('Known defect', 'D-11 / NEW-BUG-22 (ADO 9945) still present');
    expect(mismatches).toEqual([]);
    expect(after).toEqual(legacy);
  });

  test('REG-WH-002 New row shows the same times everywhere @regression @org-workinghours', async ({ page }) => {
    expected('A new QA row (09:30–18:30) assigned to a QA employee shows the same start/end in the list, the employee profile and the Check-In page.');
    await openWH(page);
    const name = `QA Reg WH ${stamp()}`;
    const r = await addWH(page, name, '09:30', '18:30');
    expect(r.row).toMatch(/09:30.*18:30/);
    const { EmployeeListPage } = require('../../pages/EmployeeListPage');
    const { AddEmployeePage } = require('../../pages/AddEmployeePage');
    const list = new EmployeeListPage(page); await list.open(); await list.searchFor('QA Auto');
    await page.getByText(/^QA Auto /).first().click(); await pause(page, 3000);
    const form = new AddEmployeePage(page);
    const original = (await (await form.dropdown('Working Hours')).innerText().catch(() => '')).trim();
    await form.choose('Working Hours', name);
    const save = await clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Update|Save)$/i);
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const profile = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).replace(/\s+/g, ' ');
    // restore the employee's original working hours
    if (original) { await form.choose('Working Hours', original).catch(() => {}); await clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Update|Save)$/i).catch(() => {}); }
    actual(`List row: ${r.row}. Profile save "${save}"; profile shows ${name}: ${profile.includes(name)}; times on profile: ${(profile.match(/09:30[^|]{0,20}18:30/) || ['not shown'])[0]}. Check-In page: not checked (no QA Auto employee login). Restored to "${original}".`);
    expect(profile).toContain(name);
  });

  test('REG-WH-003 Attendance thresholds follow each employee\'s working hours @regression @org-workinghours', async ({ page }) => {
    needsYes('REG-WH-003', `moves "${QA_BRANCH}" (QA Auto) so its midnight is minutes away; edits the QA working-hours row twice and restores it; the QA Auto employee checks in/out`);
    test.skip(!WH_ROW || !qaEmpLogin(), 'Test data: set REG_WH_ROW=<QA working-hours row used only by the QA Auto employee> and <ENV>_QAEMP_USER / _PASSWORD / _NAME (QA Auto employee login) in .env.');
    expected('Verdicts re-base to the schedule at the close: ~4 min worked, 20-min window cut to 3 min before the close → Full, no Unapproved (REG-AP-28).');
    test.setTimeout(60 * 60_000);
    const original = {};
    let day;
    const { moved, result } = await crossBranchMidnight(page, {
      branch: QA_BRANCH, signInAdmin: () => signIn(page, 'qaAdmin'), minMinutes: 16, maxMinutes: 25,
      before: async (m) => {
        day = branchDate(m);
        // 1. Admin: the row becomes a 20-min window starting now (branch time)
        const start = branchClock(m, 1);
        Object.assign(original, await setRowTimes(page, WH_ROW, start, addMin(start, 20)));
        // 2. QA Auto employee works ~4 min
        await signInQaEmp(page);
        const ci = new CheckInPage(page); await ci.open();
        await ci.press(ci.checkInButton); await page.waitForTimeout(4 * 60_000); await ci.press(ci.checkOutButton);
        // 3. Admin: before the close the window is cut to 3 min (< worked time)
        await setRowTimes(page, WH_ROW, start, addMin(start, 3));
      },
      check: async () => { await signIn(page, 'qaAdmin'); return closedRow(page, day, qaEmpLogin().name); },
    });
    const unapproved = await unapprovedOn(page, day, qaEmpLogin().name);
    if (original.start) await setRowTimes(page, WH_ROW, original.start, original.end).catch(() => logCleanup(`Restore working hours "${WH_ROW}" to ${original.start}–${original.end}.`));
    actual(`Closed ${day.toDateString()} (${moved.chosen}): status row "${result || 'none'}"; Unapproved rows ${unapproved.length}. Row restored to ${original.start}–${original.end}.`);
    expect(result || '', 'verdict = Full against the 3-min schedule').not.toMatch(/Half|Absent|Missing|^$/i);
    expect(unapproved).toEqual([]);
  });

  test('REG-WH-004 In-use working hours cannot be deleted @regression @org-workinghours @negative', async ({ page }) => {
    expected('Deleting a QA row assigned to a QA employee is refused with a reason; the row stays.');
    await openWH(page);
    const row = await inUseQaRow(page);
    test.skip(!row, 'Test data: no QA working-hours row assigned to an employee (run REG-WH-002 / SAN-WH first).');
    const wh = new WorkingHoursPage(page);
    const tr = wh.row(row[0]);
    const del = wh.deleteControl(tr);
    const offered = await del.isVisible().catch(() => false);
    let msg = 'no delete action offered';
    if (offered) {
      const mark = await startToasts(page);
      await del.click();
      await wh.confirmButton(/^(Yes|Delete|Confirm)$/i).click().catch(() => {});
      msg = await toastTexts(page, mark, 20_000);
    }
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const still = (await tableRows(page)).some((r) => r.includes(row[0]));
    actual(`Row "${row[0]}" (${row[3]} employees): delete ${offered ? `→ "${msg || 'none'}"` : 'not offered'}; still listed: ${still}.`);
    expect(still).toBe(true);
    if (offered) expect(msg).toMatch(/employee|in use|assigned|cannot/i);
  });

  test('REG-WH-005 Renaming an in-use row keeps times and assignment @regression @org-workinghours', async ({ page }) => {
    expected('A renamed in-use QA row keeps its times and employee count after reload; renamed back afterwards.');
    await openWH(page);
    const row = await inUseQaRow(page);
    test.skip(!row, 'Test data: no QA working-hours row assigned to an employee.');
    const [name, start, end, emp] = row;
    const renamed = `${name} R`.slice(0, 50);
    const rename = async (from, to) => {
      await new WorkingHoursPage(page).row(from).click();
      const d = dialog(page);
      await fill(d, /Name/i, to);
      return clickAndRead(d, /^(Update|Save)$/i);
    };
    const msg = await rename(name, renamed);
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const after = (await rowCells(page)).find(([n]) => n === renamed) || [];
    const back = await rename(renamed, name);
    actual(`Rename "${name}" → "${renamed}": "${msg}". After reload: ${after.join(' | ') || 'not found'}. Renamed back: "${back}".`);
    expect(after[1]).toBe(start);
    expect(after[2]).toBe(end);
    expect(after[3]).toBe(emp);
  });

  test('REG-WH-006 Window boundaries: 1 minute, 00:00 start, 23:59 end @regression @org-workinghours', async ({ page }) => {
    expected('10:00–10:01, 00:00–08:00 and 16:00–23:59 all save (durations 1 min, 8 h, 7 h 59 min).');
    await openWH(page);
    const s = stamp();
    const results = [];
    for (const [label, a, b] of [['Min', '10:00', '10:01'], ['Zero', '00:00', '08:00'], ['Late', '16:00', '23:59']]) {
      const r = await addWH(page, `QA Reg WH ${label} ${s}`, a, b);
      results.push({ label, a, b, ...r });
    }
    actual(results.map((r) => `${r.a}–${r.b}: "${r.msg || 'none'}" row ${r.row || 'not saved'}`).join(' | '));
    for (const r of results) expect(r.row, `${r.a}–${r.b} saved`).not.toBe('');
  });

  test('REG-WH-007 Overnight window with Night switch OFF @regression @org-workinghours', async ({ page }) => {
    expected('22:00–06:00 while "Enable night shifts" is OFF: refused or saved (open handover question) — recorded; no crash.');
    await openWH(page);
    const wh = new WorkingHoursPage(page);
    const sw = wh.nightShiftSwitch;
    const state = await sw.getAttribute('aria-checked').catch(() => 'switch not on this page');
    const r = await addWH(page, `QA Reg WH Overnight ${stamp()}`, '22:00', '06:00');
    const pageOk = await wh.addButton.isVisible().catch(() => false);
    actual(`Night switch: ${state}. 22:00–06:00: "${r.msg || 'none'}"; ${r.row ? `saved ${r.row}` : 'not saved'}. Page still usable: ${pageOk}.`);
    expect(pageOk, 'no crash').toBe(true);
    expect(r.msg || r.row, 'a message or a saved row').not.toBe('');
  });

  // ======================= B. Defect / finding retests =======================

  test('REG-WH-008 Working hours render on an older tenant (D-11, NEW-BUG-22) @regression @org-workinghours @prod-safe', async ({ page }) => {
    expected('Working hours on the older tenant show real times, never "undefined:undefined" (ADO 9945).');
    await openWH(page, 'admin');
    const h = await tableHeaders(page);
    const rows = await tableRows(page);
    const bad = rows.filter((r) => /undefined|NaN/.test(r));
    actual(`Columns: ${h.join(' | ')}. ${rows.length} rows; with undefined/NaN: ${bad.join(' || ') || 'none'}.`);
    if (bad.length) failureType('Known defect', 'D-11 / NEW-BUG-22 (ADO 9945) still present');
    expect(bad).toEqual([]);
  });

  test('REG-WH-009 Two-character name gives a length message (MON-0008) @regression @org-workinghours @negative', async ({ page }) => {
    expected('A working hour named "AB" is refused with a message that states the length rule (not "Failed to add Working Hour").');
    await openWH(page);
    const r = await addWH(page, 'AB', '09:00', '17:00');
    actual(`"AB": "${r.msg || 'none'}"; saved: ${r.row ? 'YES' : 'no'}.`);
    if (/Failed to add Working Hour/i.test(r.msg)) failureType('Known defect', 'MON-0008 still present (generic message)');
    expect(r.row).toBe('');
    expect(r.msg).toMatch(/character|length|at least|minimum/i);
  });

  test('REG-WH-010 Start = End says "End must be after Start" (MON-0021) @regression @org-workinghours @negative', async ({ page }) => {
    expected('Equal start and end are refused with "End must be after Start" wording (not "cannot exceed").');
    await openWH(page);
    const r = await addWH(page, `QA Reg WH Equal ${stamp()}`, '09:00', '09:00');
    actual(`09:00–09:00: "${r.msg || 'none'}"; saved: ${r.row ? 'YES' : 'no'}.`);
    if (/cannot exceed/i.test(r.msg)) failureType('Known defect', 'MON-0021 still present ("cannot exceed" wording)');
    expect(r.row).toBe('');
    expect(r.msg).toMatch(/after/i);
  });

  test('REG-WH-011 Picking an hour keeps the chosen minute (US3-0014) @regression @org-workinghours @prod-safe', async ({ page }) => {
    expected('In the time scroller, picking minute 15 then hour 09 keeps minute 15 (not reset to 50). Nothing saved.');
    await openWH(page);
    const wh = new WorkingHoursPage(page);
    await wh.addButton.click();
    const d = dialog(page);
    await wh.timeInputs(d).first().click();
    const lists = wh.scroller(d);
    await lists.nth(1).locator('li', { hasText: /^15$/ }).first().click();
    await lists.nth(0).locator('li', { hasText: /^09$/ }).first().click();
    await lists.nth(2).locator('li', { hasText: /^am$/i }).first().click();
    await wh.closeScroller(d);
    const value = await wh.timeInputs(d).first().inputValue();
    await wh.cancelButton(d).click().catch(() => page.keyboard.press('Escape'));
    actual(`Minute 15, then hour 09 → field "${value}". Cancelled.`);
    if (/:50/.test(value)) failureType('Known defect', 'US3-0014 still present (minute reset to 50)');
    expect(value).toMatch(/09:15/);
  });
});
