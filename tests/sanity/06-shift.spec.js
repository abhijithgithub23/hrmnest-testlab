// ------------------------------------------------------------------
// SANITY — 6. Shifts (SAN-SH-001…006), approved 28-Nov-2026. Added, not yet run.
// Admin = your organisation's Admin. New shifts are QA-named; other shifts must stay unchanged.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, seeTexts, tableHeaders, stamp } = require('../../utils/sanity');
const { ShiftListPage, AllocationPage, ShiftCalendarPage } = require('../../pages/ShiftPages');
const { addDays } = require('../../utils/datePicker');
const { employeeFact } = require('../../config/environments');
const { readState, saveState } = require('../../utils/runState');

const S = 'sanity-shift';
const F = { name: employeeFact('NAME'), branch: employeeFact('BRANCH'), designation: employeeFact('DESIGNATION'), department: employeeFact('DEPARTMENT') };

test.describe('Sanity › Shifts', () => {
  test.slow();

  test('SAN-SH-001 Shifts page @sanity @shift @prod-safe', async ({ page }) => {
    expected('List (or "No shifts added yet") and Create Shift.');
    await signIn(page, 'admin');
    const list = new ShiftListPage(page); await list.open();
    const h = await tableHeaders(page);
    actual(`Columns: ${h.join(' | ') || '(empty state)'}`);
    await expect(list.createButton).toBeVisible();
  });

  test('SAN-SH-002 Create an overnight shift @sanity @shift', async ({ page }) => {
    test.skip(!F.branch || !F.designation || !F.department, 'Test-data issue: <ENV>_EMPLOYEE_BRANCH / _DESIGNATION / _DEPARTMENT missing in .env.');
    expected('"QA Auto Night" 22:00–06:00 saved and listed; other shifts unchanged.');
    await signIn(page, 'admin');
    const list = new ShiftListPage(page); await list.open();
    const before = await list.allRows();
    const s = stamp();
    const data = { code: `QAN${s}`, name: `QA Auto Night ${s}`, start: addDays(new Date(), 1), nonExpiring: true, startTime: '22:00', endTime: '06:00', breakHours: 1, compensation: 'Paid', branch: F.branch, spots: { department: F.department, designation: F.designation, count: 1, days: ['Monday'] } };
    await list.openDrawer(); await list.fill(data);
    const r = await list.add();
    await list.open();
    const after = await list.allRows();
    const mine = after.filter((x) => x.includes(data.code));
    const changed = before.filter((x) => !after.includes(x));
    actual(`"${r.toasts || 'none'}" (server ${r.status}); new row ${mine.join(' ') || 'none'}; existing rows changed: ${changed.length}.`);
    if (mine.length) { saveState(S, { name: data.name }); test.info().annotations.push({ type: 'Created data', description: `Shift ${data.code} ${data.name} 22:00–06:00` }); }
    if (changed.length) failureType('Application defect (to confirm)', `existing shift rows changed: ${changed.join(' || ')}`);
    expect(mine.length).toBe(1);
    expect(changed).toEqual([]);
  });

  test('SAN-SH-003 Break longer than the shift; duplicate code @sanity @shift @negative', async ({ page }) => {
    test.skip(!F.branch, 'Test-data issue: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    expected('12-hour break on a 2-hour shift refused; a duplicate code refused (messages recorded).');
    await signIn(page, 'admin');
    const list = new ShiftListPage(page); await list.open();
    const s = stamp();
    await list.openDrawer();
    await list.fill({ code: `QAB${s}`, name: `QA Auto Break ${s}`, start: addDays(new Date(), 1), nonExpiring: true, startTime: '09:00', endTime: '11:00', breakHours: 12, compensation: 'Paid', branch: F.branch, spots: { department: F.department, designation: F.designation, count: 1, days: ['Monday'] } });
    const longBreak = await list.add();
    await list.close();
    const existing = (await list.allRows())[0] || '';
    const code = existing.split(' | ')[0];
    await list.openDrawer();
    await list.fill({ code, name: `QA Auto Dup ${s}`, start: addDays(new Date(), 1), nonExpiring: true, startTime: '09:00', endTime: '11:00', breakHours: 0, compensation: 'Paid', branch: F.branch, spots: { department: F.department, designation: F.designation, count: 1, days: ['Monday'] } });
    const dup = await list.add();
    await list.close();
    actual(`Long break: "${longBreak.toasts || 'none'}" (${longBreak.status}). Duplicate code "${code}": "${dup.toasts || 'none'}" (${dup.status}).`);
    if (/Added Successfully/i.test(longBreak.toasts)) failureType('Application defect (to confirm)', 'a break longer than the shift was accepted');
    expect(longBreak.toasts).not.toMatch(/Added Successfully/i);
    expect(dup.toasts).not.toMatch(/Added Successfully/i);
  });

  test('SAN-SH-004 Allocate the shift @sanity @shift', async ({ page }) => {
    const { name } = readState(S); test.skip(!name, 'Needs the shift from SAN-SH-002.');
    expected(`"Allocation Added Successfully"; listed for ${F.name}.`);
    await signIn(page, 'admin');
    const alloc = new AllocationPage(page);
    await alloc.openManual();
    let mon = addDays(new Date(), 15); while (mon.getDay() !== 1) mon = addDays(mon, 1);
    await alloc.filter(name, mon);
    const r = await alloc.allocate(F.name);
    await alloc.openList();
    const rows = await alloc.listRows(name);
    actual(`"${r.toasts || 'none'}"; list: ${rows.join(' || ') || 'none'}`);
    if (/Successfully/i.test(r.toasts)) { saveState(S, { monday: mon.toISOString() }); test.info().annotations.push({ type: 'Created data', description: `Allocation ${name} → ${F.name} on ${mon.toDateString()}` }); }
    expect(r.toasts).toMatch(/Allocation Added Successfully/i);
  });

  test('SAN-SH-005 Shift Calendar week view @sanity @shift @prod-safe', async ({ page }) => {
    expected('Week Sunday–Saturday; employee rows with shifts or Off Duty; Switch to User View.');
    await signIn(page, 'admin');
    const cal = new ShiftCalendarPage(page); await cal.open();
    await seeTexts(page, ['Sunday', 'Monday', 'Saturday', 'Switch to User View', /\d{1,2} \w{3} \d{4} - \d{1,2} \w{3} \d{4}/]);
    const { monday, name } = readState(S);
    if (monday && F.name) {
      const cells = await cal.adminWeekOf(F.name, new Date(monday));
      actual(`Week of ${new Date(monday).toDateString()} for ${F.name}: ${cells ? cells.join(' | ') : 'not in grid'}`);
      expect((cells || [])[1] || '').toContain(name);
    } else actual('Week grid shown (no allocation from SH-004 to look for).');
  });

  test('SAN-SH-006 Shift History @sanity @shift @prod-safe', async ({ page }) => {
    expected('Columns Shift Name, Shift Date, Start, End, Request Type, Status; week selector.');
    await signIn(page, 'admin');
    await openMenu(page, 'Shifts', 'Shift History', '/app/shifts/history');
    const h = await tableHeaders(page);
    actual(`Columns: ${h.join(' | ')}`);
    for (const c of [/Shift Name/i, /Shift Date/i, /Start/i, /End/i, /Request Type/i, /Status/i]) expect(h.join(' | ')).toMatch(c);
  });
});
