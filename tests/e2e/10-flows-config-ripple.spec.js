// ------------------------------------------------------------------
// E2E — Business flows › Configuration changes ripple (E2E-FLOW-033…036), approved 29-Nov-2026.
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md › "Part: End-to-end business
// flows across modules" › Configuration changes ripple. Added, not run.
// 033–035 use your organisation ('admin' + the Run-as employee) on a QA branch; 036 uses the QA Auto organisation.
// Every policy / setting change needs the tester's yes and is restored or logged for clean-up.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, needsYes, startToasts, toastTexts, tableRows, dialog, stamp, fill, choose, clickAndRead } = require('../../utils/sanity');
const { ApplyLeavePage } = require('../../pages/LeavePages');
const { ShiftCalendarPage, AllocationPage } = require('../../pages/ShiftPages');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { addDays, isWeekday, listFormat, pickDate } = require('../../utils/datePicker');
const { logCleanup } = require('../../utils/timeTravel');
const { employeeFact } = require('../../config/environments');
const F = require('./10-flows-helpers');
F.useFlowLeaveTypes(test);   // F.CASUAL / F.SICK: the organisation's own leave types
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const NAME = F.NAME;
const form = (page) => dialog(page).or(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))')).first();

function branchToday(moved) {
  const d = new Date(Date.now() + moved.offset * 60_000);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/** Adds a holiday on `date` for `branch`; returns the toast. */
async function addHoliday(page, name, date, branch) {
  await openMenu(page, 'Organization', 'Holiday Policy', '/app/organization/holidaypolicy');
  await page.getByRole('button', { name: /Add|Create/i }).first().click();
  const d = form(page);
  await fill(d, /Holiday Name|Name/i, name);
  await pickDate(page, d.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).first(), date);
  await choose(d, /Branch/i, branch).catch(() => {});
  const msg = await clickAndRead(d, /^(Add|Save|Submit)$/i, 60_000);
  if (/Success/i.test(msg)) logCleanup(`Holiday "${name}" on ${date.toDateString()} for ${branch} added by an E2E flow — remove after the run`);
  return msg;
}

/** Unapproved rows of `who` on `date`. */
async function unapprovedOn(page, date, who = NAME()) {
  return (await F.leaveRowsByStatus(page, 'Unapproved', who)).filter((r) => r.includes(listFormat(date)));
}

test.describe('E2E › Business flows › Configuration changes ripple', () => {
  test.slow();

  test('E2E-FLOW-033 Holiday Policy for a branch → dashboard, attendance label, engine skip, leave counting and refusal, calendars @e2e @flows', async ({ page }) => {
    needsYes('E2E-FLOW-033', 'holiday policy on a shared branch; branch time-zone move (midnight)');
    F.longFlow(90);
    expected('H1 "Holiday Policy Added Successfully"; duplicate refused "A holiday already exists on this date for this branch." (currently accepted). H2 shown for the QA branch only. H3 start on holiday refused ("Cannot apply leave on holidays"); range counts per holiday Count setting. H4 holiday marked on Leave Calendar (intended — currently not); Shift Calendar: no effect, no marker, allocation kept. H5 "Holiday" label; no Unapproved; skipped by the policy.');
    const branch = F.needData('E2E_QA_BRANCH', 'QA branch in your organisation (the Run-as employee\'s branch)');
    const otherEmp = F.needData('E2E_OTHER_BRANCH_EMPLOYEE', 'QA employee of another branch (login E2E_OTHER_BRANCH_EMPLOYEE_USER)');
    const shift = F.needData('E2E_QA_SHIFT', 'QA shift in your organisation');
    await signIn(page, 'employee');
    const hDay = await F.freeWeekday(page, { from: 7 });
    await signIn(page, 'admin');
    await allocateDay(page, shift, hDay);

    // 1. Holiday next week for the QA branch; a second holiday on the same date
    const name = `QA Auto Holiday ${stamp()}`;
    const h1 = await addHoliday(page, name, hDay, branch);
    const h2 = await addHoliday(page, `${name} Dup`, hDay, branch);
    F.handOver(1, `"${h1}"; duplicate "${h2}"`);
    expect(h1).toMatch(/Holiday Policy Added Successfully/i);
    if (/Success/i.test(h2)) failureType('Known defect', 'duplicate holiday on the same date/branch accepted still present');
    expect(h2).toMatch(/A holiday already exists on this date for this branch\./);

    // 2. Dashboard Holidays for QA-branch and other-branch employees
    await signIn(page, 'employee');
    const mine = await F.mainText(page);
    await F.signInWith(page, 'E2E_OTHER_BRANCH_EMPLOYEE', `${otherEmp} (other branch)`);
    const theirs = await F.mainText(page);
    F.handOver(2, `QA-branch dashboard shows ${mine.includes(name)}; other-branch shows ${theirs.includes(name)} (This Month only when in this month)`);
    expect(theirs).not.toContain(name);

    // 3. Apply starting on the holiday; a range across it
    await signIn(page, 'employee');
    const start = await F.applyLeave(page, { date: hDay });
    const apply = new ApplyLeavePage(page);
    await apply.open(); await apply.chooseType(F.CASUAL); await apply.chooseDates(addDays(hDay, -1), addDays(hDay, 1));
    await pause(page, 1500);
    const count = await apply.numberOfLeaves.inputValue().catch(() => '');
    F.handOver(3, `start on holiday "${start.message}"; range of 3 days counts "${count}" (deductible holidays Unverified)`);
    expect(start.message).toMatch(/Cannot apply leave on holidays/i);

    // 4. Leave Calendar and Shift Calendar
    const events = await F.calendarEvents(page, hDay);
    await signIn(page, 'admin');
    const week = (await new ShiftCalendarPage(page).open().then(() => new ShiftCalendarPage(page).adminWeekOf(NAME(), hDay))) || [];
    F.handOver(4, `leave calendar holiday marked ${events.some((e) => e.includes(name))}; shift cell "${week[hDay.getDay()] || ''}"`);
    if (!events.some((e) => e.includes(name))) failureType('Known defect', 'holiday not marked on the Leave Calendar still present');
    expect(week[hDay.getDay()] || '').toMatch(/\d{1,2}:\d{2}/);
    expect(events.some((e) => e.includes(name))).toBe(true);

    // 5. On a holiday (branch midnight): label, no Unapproved
    let day = null;
    await F.branchMidnight(page, {
      before: async (moved) => { day = branchToday(moved); await addHoliday(page, `${name} Today`, day, branch); },
      check: async () => { const r = await F.attendanceRows(page, day); return r.length ? r : null; },
    });
    const lab = await F.attendanceRows(page, day);
    const un = await unapprovedOn(page, day);
    F.handOver(5, `label ${lab.join(' / ')}; Unapproved ${un.length} (mobile-app holidays: not testable)`);
    expect(lab.join(' ')).toMatch(/Holiday/);
    expect(un.length).toBe(0);

    async function allocateDay(p, s, d) { const al = new AllocationPage(p); await al.openManual(); await al.filter(s, d); return al.allocate(NAME()); }
  });

  test('E2E-FLOW-034 Weekend Policy per employee → attendance "Weekend", engine skip, leave counting, report Working Days @e2e @flows', async ({ page }) => {
    needsYes('E2E-FLOW-034', 'weekend policy on a shared branch; branch time-zone move (midnight)');
    F.longFlow(90);
    expected('H1 "Weekend Policy Added Successfully". H2 branch policies default for a new employee. H4 the Run-as employee "Weekend", no Unapproved; colleague Unapproved (per-employee effect — intended per branch, E2-ATT-10); leave counting follows the weekend Count setting; Working Days excludes weekend (currently included, E2-RPT-01); per-employee weekend under No. of Holidays; Employee Report weekend column recorded.');
    const branch = F.needData('E2E_QA_BRANCH', 'QA branch in your organisation');
    const colleague = F.needData('E2E_SECOND_EMPLOYEE_NAME', 'QA colleague on the same branch without the Saturday weekend');
    await signIn(page, 'admin');

    // 2. New employee default Weekend Holidays (Add Employee form, not saved)
    const ae = new AddEmployeePage(page); await ae.open();
    await ae.choose('Branch', branch).catch(() => {});
    const def = await (await ae.dropdown('Weekend Holidays')).innerText().catch(() => '');
    F.handOver(2, `default Weekend Holidays for ${branch}: "${def.trim()}"`);
    expect(def.trim()).not.toBe('');

    // 1 + 3. On the closing (branch) day: Weekend Policy "QA Auto <weekday>" for the branch, assigned to the Run-as employee only;
    //        no punches for either employee; then the branch midnight
    const pname = `QA Auto Weekend ${stamp()}`;
    let day = null; let added = '';
    await F.branchMidnight(page, {
      before: async (moved) => {
        day = branchToday(moved);
        const weekday = day.toLocaleDateString('en-US', { weekday: 'long' });
        await openMenu(page, 'Organization', 'Weekend Policy', '/app/organization/weekendpolicy');
        await page.getByRole('button', { name: /Add|Create/i }).first().click();
        const d = form(page);
        await fill(d, /Policy Name|Name/i, `${pname} ${weekday}`);
        await choose(d, /Type/i, 'All').catch(() => {});
        await choose(d, /Day/i, weekday).catch(() => {});
        await choose(d, /Branch/i, branch).catch(() => {});
        added = await clickAndRead(d, /^(Add|Save|Submit)$/i);
        logCleanup(`Weekend policy "${pname} ${weekday}" added by E2E-FLOW-034 and assigned to ${NAME()} — remove both after the run`);
        await F.openEmployee(page, NAME());
        await choose(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /Weekend Holidays/i, `${pname} ${weekday}`).catch(() => {});
        await F.updateMain(page);
      },
      check: async () => { const r = await F.attendanceRows(page, day); return r.length ? r : null; },
    });
    F.handOver(1, `"${added}"`);
    expect(added).toMatch(/Weekend Policy Added Successfully/i);
    const mineLab = await F.attendanceRows(page, day);
    const mineUn = await unapprovedOn(page, day);
    const theirUn = await unapprovedOn(page, day, colleague);
    const rep = await F.reportText(page, 'Attendance Report', '/app/reports/attendancereport');
    F.handOver(4, `The Run-as employee ${mineLab.join(' / ')} / Unapproved ${mineUn.length}; colleague Unapproved ${theirUn.length}; Working Days row ${(rep.match(new RegExp(`${F.escRe(NAME())}[^|]{0,120}`)) || [''])[0]} (record)`);
    expect(mineUn.length).toBe(0);
    expect(mineLab.join(' ')).toMatch(/Weekend/);
    if (theirUn.length > 0) test.info().annotations.push({ type: 'Note', description: 'Per-employee weekend effect seen (intended per branch, E2-ATT-10) — record.' });
  });

  test('E2E-FLOW-035 Branch / working-hour reassignment switches policy, thresholds and weekend from the next run @e2e @flows', async ({ page }) => {
    needsYes('E2E-FLOW-035', 'branch reassignment; branch time-zone move (midnight)');
    F.longFlow(90);
    expected('H3 branch 2 policy, its thresholds on the new window and its weekend apply; branch-filtered leave types follow.');
    const branch2 = F.needData('E2E_QA_BRANCH_2', 'second QA branch in your organisation with its own attendance policy and weekend');
    const wh2 = F.needData('E2E_QA_WORKING_HOUR_2', 'working hour "QA Auto 10-7" in your organisation');
    const branch1 = employeeFact('BRANCH'); const wh1 = F.needData('E2E_EMPLOYEE_WORKING_HOUR', 'The Run-as employee\'s current working hour in your organisation');
    await signIn(page, 'admin');

    // 1. Move the Run-as employee to branch 2 and working hour QA Auto 10-7
    await F.openEmployee(page, NAME());
    await choose(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^Branch/i, branch2);
    await choose(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /Working hour/i, wh2).catch(() => {});
    const moved = await F.updateMain(page);
    logCleanup(`${NAME()} moved to "${branch2}" / "${wh2}" by E2E-FLOW-035 — restored to "${branch1}" / "${wh1}" in finally`);
    try {
      expect(moved).toMatch(/Success/i);
      // 2. Punch inside the 10-7 window; midnight on branch 2
      let day = null;
      await F.branchMidnight(page, {
        branch: branch2,
        before: async (m) => { day = branchToday(m); await signIn(page, 'employee'); const ci = await F.checkInView(page); if (ci.checkInEnabled) await ci.ci.press(ci.ci.checkInButton); },
        check: async () => { await signIn(page, 'admin'); const r = await F.attendanceRows(page, day); return r.length ? r : null; },
      });
      // 3. Attendance Status; Unapproved; leave types
      const lab = await F.attendanceRows(page, day);
      const un = await unapprovedOn(page, day);
      await signIn(page, 'employee');
      const types = (await F.applyLeaveOffer(page)).types;
      F.handOver(3, `label ${lab.join(' / ')}; Unapproved ${un.join(' / ') || 'none'} (judged on branch 2 policy and the 10-7 window); leave types ${types.join(', ')}`);
      expect(lab.length).toBeGreaterThan(0);
      expect(types.length).toBeGreaterThan(0);
    } finally {
      await signIn(page, 'admin').catch(() => {});
      await F.openEmployee(page, NAME()).catch(() => {});
      await choose(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^Branch/i, branch1).catch(() => {});
      await choose(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /Working hour/i, wh1).catch(() => {});
      await F.updateMain(page).catch(() => {});
    }
  });

  test('E2E-FLOW-036 Organisation limits ripple: working age, Maximum Contract Hours, Contract Hours @e2e @flows @negative', async ({ page }) => {
    needsYes('E2E-FLOW-036', 'organisation-wide setting');
    F.longFlow(30);
    expected('H2 "Error — Employee age is above the maximum allowed age 40"; "Error — Maximum contract hours cannot exceed organization maximum contract hours"; default Contract Hours 20; field limit "Value must be at most …".');
    const emp = F.needData('E2E_QA_EMPLOYEE_NAME', 'a QA Auto employee to edit');
    await signIn(page, 'qaAdmin');

    // 1. General Info: working age 18–40, Maximum Contract Hours 30, Contract Hours 20 (old values kept for restore)
    await openMenu(page, 'Organization', 'General Info', '/app/organization/generalinfo');
    const main = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))');
    const box = (re) => main.getByText(re).first().locator('xpath=following::input[1]');
    const old = { min: await box(/Minimum.*Age|Working Age/i).inputValue().catch(() => ''), max: await box(/Maximum.*Age/i).inputValue().catch(() => ''), maxCh: await box(/Maximum Contract Hours/i).inputValue().catch(() => ''), ch: await box(/^Contract Hours/i).inputValue().catch(() => '') };
    await box(/Maximum.*Age/i).fill('40').catch(() => {});
    await box(/Maximum Contract Hours/i).fill('30').catch(() => {});
    await box(/^Contract Hours/i).fill('20').catch(() => {});
    const saved = await F.updateMain(page);
    logCleanup(`QA Auto General Info limits changed by E2E-FLOW-036 (was ${JSON.stringify(old)}) — restored in finally`);
    try {
      expect(saved).toMatch(/Success/i);
      // 2. Employee: DOB outside the range; Shift Preferences maximum 35; new employee default
      await F.openEmployee(page, emp, 'Personal');
      const dob = new Date(); dob.setFullYear(dob.getFullYear() - 45);
      await pickDate(page, page.getByText(/Date of Birth/i).first().locator('xpath=following::button[1]'), dob).catch(() => {});
      const ageMsg = await F.updateMain(page);
      await F.openEmployee(page, emp, 'Shift Preferences');
      await page.getByText(/Maximum Contract Hours/i).first().locator('xpath=following::input[1]').fill('35').catch(() => {});
      const chMsg = await F.updateMain(page);
      const limit = await page.locator('input:invalid').first().evaluate((e) => e.validationMessage).catch(() => '');
      const def = await page.getByText(/^Contract Hours/i).first().locator('xpath=following::input[1]').inputValue().catch(() => '');
      F.handOver(2, `age "${ageMsg}"; max hours "${chMsg}"; field limit "${limit}"; Contract Hours shown "${def}"`);
      expect(ageMsg).toMatch(/Employee age is above the maximum allowed age 40/i);
      expect(chMsg).toMatch(/Maximum contract hours cannot exceed organization maximum contract hours/i);
    } finally {
      await openMenu(page, 'Organization', 'General Info', '/app/organization/generalinfo').catch(() => {});
      if (old.max) await box(/Maximum.*Age/i).fill(old.max).catch(() => {});
      if (old.maxCh) await box(/Maximum Contract Hours/i).fill(old.maxCh).catch(() => {});
      if (old.ch) await box(/^Contract Hours/i).fill(old.ch).catch(() => {});
      await F.updateMain(page).catch(() => {});
    }
  });
});
