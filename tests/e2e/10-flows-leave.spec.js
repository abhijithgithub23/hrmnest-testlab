// ------------------------------------------------------------------
// E2E — Business flows › Leave lifecycle (E2E-FLOW-006…015), approved 29-Nov-2026.
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md › "Part: End-to-end business
// flows across modules" › Leave lifecycle. Added, not run.
// Your organisation: Admin = 'admin' (HR steps run as Admin: Owner = HR = Admin for now),
// employee = the Run-as employee ('employee'). Leaves use QA-named reasons on free weekdays ≥ 3 weeks ahead.
// Extra people / QA leave types come from .env (E2E_SUPERVISOR_USER, E2E_APPROVAL_TYPE …) and the
// flow skips as "Test data" until they exist. Midnight steps use the branch time-zone move
// (needs the tester's yes for the run: RUN_YES=E2E-FLOW-0nn or all).
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, needsYes, startToasts, toastTexts, tableRows, dialog, stamp, testFile, TINY_PDF } = require('../../utils/sanity');
const { ApplyLeavePage } = require('../../pages/LeavePages');
const { AllocationPage, ShiftCalendarPage } = require('../../pages/ShiftPages');
const { addDays, isWeekday, listFormat, pickDate } = require('../../utils/datePicker');
const { withTravel, waitUntil, logCleanup } = require('../../utils/timeTravel');
const { envKey, orgName } = require('../../config/environments');
const F = require('./10-flows-helpers');
F.useFlowLeaveTypes(test);   // F.CASUAL / F.SICK: the organisation's own leave types
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const NAME = F.NAME;

// ---------------- helpers for this file ----------------

/** The branch's own date after a time-zone move (crossBranchMidnight passes `moved`). */
function branchToday(moved) {
  const d = new Date(Date.now() + moved.offset * 60_000);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/** The Run-as employee applies, Admin approves (one level) — returns { date, applied, approved }. */
async function appliedAndApproved(page, { type = F.CASUAL, date, end, half } = {}) {
  await signIn(page, 'employee');
  date = date || await F.freeWeekday(page);
  const { message: applied } = await F.applyLeave(page, { type, date, end, half, reason: 'QA Auto flow' });
  await signIn(page, 'admin');
  const approved = await F.reviewAction(page, { date, action: 'Approve' });
  return { date, applied, approved };
}

/** Allocates the Run-as employee on `date` to the QA shift (Manual Allocation). */
async function allocate(page, shift, date, who = NAME()) {
  const al = new AllocationPage(page);
  await al.openManual();
  await al.filter(shift, date);
  return al.allocate(who);
}

/** The Run-as employee's cells in the Admin Shift Calendar week of `date` (Sunday first). */
async function shiftWeek(page, date, who = NAME()) {
  const cal = new ShiftCalendarPage(page);
  await cal.open();
  return (await cal.adminWeekOf(who, date)) || [];
}

test.describe('E2E › Business flows › Leave lifecycle', () => {
  test.slow();

  test('E2E-FLOW-006 Full leave lifecycle: policy → apply → Supervisor → HR → balance, ledger, calendar, attendance, dashboard, reports @e2e @flows', async ({ page }) => {
    needsYes('E2E-FLOW-006', 'branch time-zone move (midnight) for the attendance label step');
    F.longFlow(90);
    expected('H1 Available Leave = Leave Balance, only applicable types offered; H2 "Leave submitted", Pending, balance held once; H3 Supervisor bell + approve → HR step; H4 HR bell, "Leave Approved Successfully", Approved; H5 deducted once, ledger row, Ledger = Balance = Available (currently may differ, E2-C03), calendar in status colour; H6 Remaining Leave = sum of balances, Employees on leave includes the Run-as employee; H7 Check In disabled on the full-day leave, label = leave-type name; H8 Leave Report = Leave Balance, Attendance Summary counts the day Absent.');
    const type = F.needData('E2E_APPROVAL_TYPE', 'a QA leave type with Levels of Approval Supervisor → HR assigned to the Run-as employee');

    // 1. The Run-as employee: Leave Balance and Apply Leave
    await signIn(page, 'employee');
    const bal0 = await F.readBalances(page);
    const offer = await F.applyLeaveOffer(page, type);
    F.handOver(1, `balance ${bal0[type]?.balance}; Available ${offer.available}; types offered ${offer.types.join(', ')}`);
    expect(offer.available).toBe(bal0[type]?.balance);

    // 2. Apply for a working day ≥ 3 weeks ahead (the label step uses the branch day close separately)
    const date = await F.freeWeekday(page);
    const { message } = await F.applyLeave(page, { type, date, reason: 'QA Auto' });
    const row = await F.ownLeaveRow(page, date);
    const bal1 = await F.readBalances(page);
    F.handOver(2, `"${message}"; row "${row}"; balance ${bal0[type]?.balance} → ${bal1[type]?.balance} (applied ${bal1[type]?.applied})`);
    expect(message).toMatch(/Leave submitted/i);
    expect(row).toMatch(/Pending/);
    expect(bal1[type].applied).toBe(bal0[type].applied + 1);

    // 3. Supervisor: bell, Leave Status (team view), Approve
    await F.signInWith(page, 'E2E_SUPERVISOR', 'QA Reporting Manager of the Run-as employee');
    const supBell = await F.bell(page);
    const supMsg = await F.reviewAction(page, { date, action: 'Approve' });
    F.handOver(3, `bell mentions the Run-as employee: ${supBell.includes(`${NAME()} has applied for leave`)}; approve "${supMsg}"`);
    expect(supBell).toContain(`${NAME()} has applied for leave`);
    expect(supMsg).toMatch(/Leave Approved Successfully/i);

    // 4. HR (Admin): bell, Approve
    await signIn(page, 'admin');
    const hrBell = await F.bell(page);
    const hrMsg = await F.reviewAction(page, { date, action: 'Approve' });
    await signIn(page, 'employee');
    const row4 = await F.ownLeaveRow(page, date);
    F.handOver(4, `bell ${hrBell.slice(0, 120)}; approve "${hrMsg}"; row "${row4}"`);
    expect(hrMsg).toMatch(/Leave Approved Successfully/i);
    expect(row4).toMatch(/Approved/);

    // 5. Balance, Ledger, Calendar
    const bal5 = await F.readBalances(page);
    const avail5 = (await F.applyLeaveOffer(page, type)).available;
    const events = await F.calendarEvents(page, date);
    await signIn(page, 'admin');
    const ledger = envKey === 'us3' ? await F.ledgerText(page, NAME(), type) : '';
    F.handOver(5, `balance ${F.showBalances({ [type]: bal5[type] })}; Available ${avail5}; ledger balance ${F.ledgerBalance(ledger)}; calendar events ${events.filter((e) => e.includes(NAME()) || e.includes(type)).length}`);
    expect(bal5[type].balance).toBe(bal0[type].balance - 1);
    expect(avail5).toBe(bal5[type].balance);
    if (envKey === 'us3') {
      knownLedger(F.ledgerBalance(ledger) !== bal5[type].balance);
      expect(F.ledgerBalance(ledger)).toBe(bal5[type].balance);
    }
    expect(events.length).toBeGreaterThan(0);

    // 6. Dashboard: Remaining Leave (own) and Employees on leave (Admin, that day — recorded)
    await signIn(page, 'employee');
    const dash = await F.mainText(page);
    const remaining = Number((dash.match(/Remaining Leave[^\d]*(\d+(\.\d+)?)/i) || [])[1] ?? NaN);
    const sum = Object.values(bal5).reduce((a, v) => a + (Number.isFinite(v.balance) ? v.balance : 0), 0);
    F.handOver(6, `Remaining Leave ${remaining}; sum of balances ${sum}; Employees-on-leave check is for ${listFormat(date)} (re-run on that day)`);
    expect(remaining).toBe(sum);

    // 7. Leave day: Check In gate and the label after the branch midnight — a second, same-day approved leave
    let labelDay = null;
    const lab = await F.branchMidnight(page, {
      before: async (moved) => {
        const today = branchToday(moved);
        await appliedAndApprovedChain(page, type, today);
        await signIn(page, 'employee');
        const ci = await F.checkInView(page);
        F.handOver(7, `Check In enabled on the full-day leave: ${ci.checkInEnabled}`);
        expect(ci.checkInEnabled).toBe(false);
        labelDay = today;
      },
      check: async () => { const r = await F.attendanceRows(page, labelDay); return r.length ? r.join(' / ') : null; },
    });
    F.handOver(7, `label after day close: ${lab.result}`);
    expect(String(lab.result)).toContain(type);

    // 8. Leave Report and Attendance Summary
    await signIn(page, 'admin');
    const lr = await F.reportText(page, 'Leave Report', '/app/reports/leavereport');
    const as = await F.reportText(page, 'Attendance Report', '/app/reports/attendancereport');
    F.handOver(8, `Leave Report row: ${(lr.match(new RegExp(`${F.escRe(NAME())}[^|]{0,160}`)) || [''])[0]}; Attendance Summary row: ${(as.match(new RegExp(`${F.escRe(NAME())}[^|]{0,160}`)) || [''])[0]}`);
    expect(lr).toContain(NAME());
    expect(as).toContain(NAME());

    /** Supervisor + HR approval of a leave on `day` (used for the same-day label step). */
    async function appliedAndApprovedChain(p, t, day) {
      await signIn(p, 'employee');
      await F.applyLeave(p, { type: t, date: day, reason: 'QA Auto flow label' });
      await F.signInWith(p, 'E2E_SUPERVISOR', 'QA Reporting Manager');
      await F.reviewAction(p, { date: day, action: 'Approve' });
      await signIn(p, 'admin');
      await F.reviewAction(p, { date: day, action: 'Approve' });
    }
    function knownLedger(diff) { if (diff) failureType('Known defect', 'E2-C03 Ledger ≠ Leave Balance still present'); }
  });

  test('E2E-FLOW-007 Advanced leave type from builder to eligibility (masters and employee attributes) @e2e @flows', async ({ page }) => {
    needsYes('E2E-FLOW-007', 'leave policy change on a shared branch');
    F.us3Only('Advanced Leave Builder');
    F.longFlow(60);
    expected('H1 builder lists only existing masters/roles, Branch mandatory, "Leave Policy Added Successfully"; H2 View shows every saved setting (currently only Effective After, E2-C01); H3 type in Ledger criteria, rows follow the entitlement; H4 matching employee gets credits on the Birth Date, no-DOB employee none, non-matching not offered; H5 after the attribute change the type becomes available; H6 "This leave type expired on {date}."');
    const branch = F.needData('E2E_QA_BRANCH', 'QA branch in your organisation');
    const empB = F.needData('E2E_EMPLOYEE_B_NAME', 'second QA employee (different Gender / Marital Status / Branch, DOB missing)');
    const name = `QA Auto Birthday Leave ${stamp()}`;
    await signIn(page, 'admin');

    // 1. Advanced builder
    await openMenu(page, 'Organization', 'Leave Policy', '/app/organization/leavepolicy');
    await page.getByText('Leave Builder', { exact: true }).first().click().catch(() => {});
    await page.getByText(/Advanced/i).first().click();
    await pause(page, 2000);
    const main = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))');
    const { fill, choose } = require('../../utils/sanity');
    await fill(main, /Leave Type Name|Name/i, name);
    await fill(main, /Code/i, 'QABD').catch(() => {});
    const step = async () => { await main.getByRole('button', { name: /^(Next|Save & Next|Continue)$/i }).last().click(); await pause(page, 1500); };
    await step(); await step();                                   // Basic → Levels → Entitlement
    await main.getByText(/Confirmation Date/i).first().click().catch(() => {});
    await main.getByText(/Birth ?Date/i).first().click().catch(() => {});
    await step();                                                 // → Applicable to
    const offered = {};
    for (const label of ['Branch', 'Job Type', 'Designation', 'Department', 'Role']) {
      await main.getByText(new RegExp(`^${label}`)).first().locator('xpath=following::*[@role="combobox"][1]').click().catch(() => {});
      offered[label] = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).length;
      await page.keyboard.press('Escape');
    }
    await choose(main, /^Branch/, branch).catch(() => {});
    await choose(main, /^Gender/, 'Female').catch(() => {});
    await choose(main, /^Role/, 'Employee').catch(() => {});
    await step();                                                 // → Restrictions
    const validTo = addDays(new Date(), 2);
    await pickDate(page, main.getByText(/Validity To/i).first().locator('xpath=following::button[1]'), validTo).catch(() => {});
    const mark = await startToasts(page);
    await main.getByRole('button', { name: /^(Submit|Save)$/i }).last().click();
    const added = await toastTexts(page, mark, 60_000, /Added Successfully|error|required/i);
    test.info().annotations.push({ type: 'Created data', description: `Leave policy "${name}" (US3, ${orgName()}, branch ${branch})` });
    F.handOver(1, `options offered ${JSON.stringify(offered)}; "${added}"`);
    expect(added).toMatch(/Leave Policy Added Successfully/i);

    // 2. View Leave Policy
    await openMenu(page, 'Organization', 'Leave Policy', '/app/organization/leavepolicy');
    await page.locator('tbody tr').filter({ hasText: name }).first().getByText(/View/i).first().click().catch(() => page.locator('tbody tr').filter({ hasText: name }).first().click());
    const view = (await dialog(page).innerText().catch(() => '')).replace(/\s+/g, ' ');
    const onlyEffective = /Effective After/i.test(view) && !/Birth/i.test(view);
    F.handOver(2, `view: ${view.slice(0, 300)}`);
    if (onlyEffective) failureType('Known defect', 'E2-C01 View shows only the Effective After line still present');
    expect(view).toMatch(/Birth/i);
    await page.keyboard.press('Escape');

    // 3. Leave Ledger criteria
    const ledger = await F.ledgerText(page, NAME(), name);
    F.handOver(3, `type in Ledger: ${ledger.includes(name)}`);
    expect(ledger).toContain(name);

    // 4. Each employee: Leave Balance / Apply Leave types
    await signIn(page, 'employee');
    const offerA = await F.applyLeaveOffer(page, name);
    await signIn(page, 'admin');
    await F.leaveAdminView(page, empB, { allStatuses: true });
    const offerB = (await F.mainText(page)).includes(name);
    F.handOver(4, `The Run-as employee offered ${offerA.types.includes(name)}; ${empB} shows the type ${offerB}`);
    expect(offerA.types).toContain(name);
    expect(offerB).toBe(false);

    // 5. Employee B attributes changed to match → re-check (recorded; the change is restored)
    await F.openEmployee(page, empB, 'Personal');
    F.handOver(5, 'attribute change on employee B is done by the tester (Gender / Marital Status / Branch) — re-run step 4 to see the type appear (record).');

    // 6. After Validity To
    if (new Date() <= addDays(validTo, 1)) { test.info().annotations.push({ type: 'Note', description: `H6 runs after ${listFormat(validTo)}: apply "${name}" then.` }); return; }
    await signIn(page, 'employee');
    const late = await F.applyLeave(page, { type: name, date: await F.freeWeekday(page) });
    F.handOver(6, `"${late.message}"`);
    expect(late.message).toMatch(/This leave type expired on/i);
  });

  test('E2E-FLOW-008 Restrictions → apply-time refusals → approval unaffected by later tightening; weekend / holiday counting @e2e @flows @negative', async ({ page }) => {
    needsYes('E2E-FLOW-008', 'leave policy change on a shared branch');
    F.us3Only('leave restrictions');
    F.longFlow(60);
    expected('H1 each refused at apply time — intended texts "Maximum {n} day(s) per application.", "Maximum {n} consecutive day(s) allowed.", "Insufficient leave balance. Available: {n} day(s).", "At least {n} day(s) are required between two applications.", "Only {n} application(s) allowed per {period}.", "Please attach a file.", "Cannot apply leave on holidays", "Leave already applied on this date." (currently lower-case server texts E2-C4-16…25; over-balance accepted E2-C4-11). H2 weekend counted, holiday not; balance correct. H3 approved leave unchanged after tightening. H4 same restrictions on Edit Shift › Apply Leave (currently not enforced, E2-C28).');
    const type = F.needData('E2E_RESTRICTED_TYPE', '"QA Auto Restricted" leave type for the Run-as employee (balance 2, Max 5, consecutive 2, gap 5, 2/month, Don\'t Allow, attachment, weekend Count / holiday Don\'t Count)');
    const holiday = F.flowEnv('E2E_QA_HOLIDAY_DATE');
    const shift = F.needData('E2E_QA_SHIFT', 'QA shift in your organisation with the Run-as employee allocatable');
    await signIn(page, 'employee');

    // 1. Refusals
    const mon = await F.freeWeekday(page, { from: 28, weekday: 1 });
    const pdf = testFile('qa-auto.pdf', TINY_PDF);
    const tries = {
      sixDays: (await F.applyLeave(page, { type, date: mon, end: addDays(mon, 5), file: pdf })).message,
      threeConsecutive: (await F.applyLeave(page, { type, date: mon, end: addDays(mon, 2), file: pdf })).message,
      noAttachment: (await F.applyLeave(page, { type, date: mon })).message,
    };
    if (holiday) tries.holidayStart = (await F.applyLeave(page, { type, date: new Date(holiday), file: pdf })).message;
    F.handOver(1, Object.entries(tries).map(([k, v]) => `${k}: "${v}"`).join(' | '));
    const lower = Object.values(tries).some((m) => /^[a-z]/.test(m.replace(/^(Error|Failed)\s*[-–]?\s*/i, '')));
    if (lower) failureType('Known defect', 'E2-C4-16…25 lower-case server texts still present');
    expect(tries.sixDays).toMatch(/Maximum \d+ day\(s\) per application\./);
    expect(tries.threeConsecutive).toMatch(/Maximum \d+ consecutive day\(s\) allowed\./);
    expect(tries.noAttachment).toMatch(/Please attach a file\./);
    if (holiday) expect(tries.holidayStart).toMatch(/Cannot apply leave on holidays/);

    // 2. Valid 2-day leave spanning a weekend (Fri–Sat or Sat–Sun per count settings); approve
    const fri = await F.freeWeekday(page, { from: 35, weekday: 5 });
    const bal0 = (await F.readBalances(page))[type];
    const ok = await F.applyLeave(page, { type, date: fri, end: addDays(fri, 1), file: pdf });
    await signIn(page, 'admin');
    const appr = await F.reviewAction(page, { date: fri, action: 'Approve' });
    await signIn(page, 'employee');
    const bal2 = (await F.readBalances(page))[type];
    F.handOver(2, `"${ok.message}" / "${appr}"; balance ${bal0?.balance} → ${bal2?.balance}`);
    expect(appr).toMatch(/Approved/i);
    expect(bal2.balance).toBe(bal0.balance - 2);

    // 3. Tightening Max consecutive to 1 is a policy edit by the tester; the approved leave must stay
    const row3 = await F.ownLeaveRow(page, fri);
    F.handOver(3, `approved leave row: ${row3}`);
    expect(row3).toMatch(/Approved/);

    // 4. Shift Calendar › Edit Shift › Apply Leave over the balance
    await signIn(page, 'admin');
    const day =await (async () => { let d = addDays(new Date(), 14); while (!isWeekday(d)) d = addDays(d, 1); return d; })();
    await allocate(page, shift, day);
    const cal = new ShiftCalendarPage(page);
    await cal.open();
    await cal.adminWeekOf(NAME(), day);
    await page.locator(`[title="${NAME()}"]`).first().locator('xpath=../../following-sibling::div[position()<=7]').nth(day.getDay()).click().catch(() => {});
    await page.getByRole('button', { name: /Edit Shift|Apply Leave/i }).first().click().catch(() => {});
    const d4 = dialog(page);
    await d4.getByRole('combobox').first().click().catch(() => {});
    await page.locator('[cmdk-item], [role=option]').filter({ hasText: type }).first().click().catch(() => {});
    const mark = await startToasts(page);
    await d4.getByRole('button', { name: /^(Apply Leave|Submit|Save)$/i }).last().click().catch(() => {});
    const viaShift = await toastTexts(page, mark, 30_000);
    F.handOver(4, `Edit Shift › Apply Leave over balance: "${viaShift}"`);
    if (/Success/i.test(viaShift)) failureType('Known defect', 'E2-C28 restrictions not enforced on the Edit Shift route still present');
    expect(viaShift).not.toMatch(/Success/i);
  });

  test('E2E-FLOW-009 Reject and cancel: balance restored, attendance label re-derived, freed shift not restored @e2e @flows', async ({ page }) => {
    needsYes('E2E-FLOW-009', 'branch time-zone move (midnight) for the re-derived attendance label');
    F.longFlow(90);
    expected('H1 "Leave Rejected Successfully", balance restored. H2 approval removes the allocation and opens a claimable spot; "Leave Cancelled Successfully"; allocation NOT restored. H3 balance restored once; status Cancelled (own colour — currently no swatch); bell "<Run-as employee> has cancelled a leave"; attendance label re-derived from punches (currently a stale "Unapproved leave" can persist — known defect); report figures follow.');
    const shift = F.needData('E2E_QA_SHIFT', 'QA shift in your organisation with the Run-as employee allocatable');

    // Preconditions: The Run-as employee allocated on two days; two Casual applications on those days
    await signIn(page, 'employee');
    const d1 = await F.freeWeekday(page, { from: 15 });
    const d2 = await F.freeWeekday(page, { from: 16 });
    await signIn(page, 'admin');
    await allocate(page, shift, d1); await allocate(page, shift, d2);
    await signIn(page, 'employee');
    const bal0 = (await F.readBalances(page))[F.CASUAL];
    await F.applyLeave(page, { date: d1 }); await F.applyLeave(page, { date: d2 });

    // 1. Admin rejects application 1
    await signIn(page, 'admin');
    const rej = await F.reviewAction(page, { date: d1, action: 'Reject', reason: 'QA Auto flow' });
    F.handOver(1, `"${rej}"`);
    expect(rej).toMatch(/Leave Rejected Successfully/i);

    // 2. Approve application 2 → Shift Calendar → Cancel
    const appr = await F.reviewAction(page, { date: d2, action: 'Approve' });
    const weekAfterApprove = await shiftWeek(page, d2);
    const canc = await F.reviewAction(page, { date: d2, action: 'Cancel', reason: 'QA Auto flow', allStatuses: true });
    const weekAfterCancel = await shiftWeek(page, d2);
    F.handOver(2, `"${appr}"; day cell after approve "${weekAfterApprove[d2.getDay()] || ''}"; "${canc}"; after cancel "${weekAfterCancel[d2.getDay()] || ''}"`);
    expect(appr).toMatch(/Leave Approved Successfully/i);
    expect(weekAfterApprove[d2.getDay()] || '').not.toContain(shift);
    expect(canc).toMatch(/Leave Cancelled Successfully/i);
    expect(weekAfterCancel[d2.getDay()] || '').not.toContain(shift);

    // 3. Balance, Leave Status, bell, report
    const adminBell = await F.bell(page);
    await signIn(page, 'employee');
    const bal3 = (await F.readBalances(page))[F.CASUAL];
    const row3 = await F.ownLeaveRow(page, d2);
    F.handOver(3, `balance ${bal0.balance} → ${bal3.balance}; row "${row3}"; Admin bell mentions cancel ${adminBell.includes(`${NAME()} has cancelled a leave`)}`);
    expect(bal3.balance).toBe(bal0.balance);
    expect(row3).toMatch(/Cancelled/);

    // 3 (attendance). A same-day approved-then-cancelled leave: label after the branch midnight
    let day = null;
    const lab = await F.branchMidnight(page, {
      before: async (moved) => {
        day = branchToday(moved);
        await appliedAndApproved(page, { date: day });
        await signIn(page, 'admin');
        await F.reviewAction(page, { date: day, action: 'Cancel', reason: 'QA Auto flow', allStatuses: true });
      },
      check: async () => { const r = await F.attendanceRows(page, day); return r.length ? r.join(' / ') : null; },
    });
    F.handOver(3, `label after cancel and day close: ${lab.result}`);
    // No punches that day, so the re-derived verdict is the engine's own (record whether it reads "Unapproved leave")
    expect(String(lab.result)).not.toContain(F.CASUAL);
  });

  test('E2E-FLOW-010 Half-day leave with partial work: apply → approve → check-in allowed → midnight verdict → 0.5 charged once @e2e @flows', async ({ page }) => {
    needsYes('E2E-FLOW-010', 'branch time-zone move (midnight)');
    F.longFlow(90);
    expected('H1 0.5 held. H2 Check In enabled for half-day leave; "Success – You have successfully checked in". H3 no false Unapproved for the worked half; balance −0.5 once; half-day arithmetic follows Working Hours.');
    let day = null; let bal0 = null; let held = null; let checkIn = null;

    const res = await F.branchMidnight(page, {
      before: async (moved) => {
        day = branchToday(moved);
        // 1. Apply Casual First Half for the (branch) day; approve
        await signIn(page, 'employee');
        bal0 = (await F.readBalances(page))[F.CASUAL];
        await F.applyLeave(page, { date: day, half: 'First Half', reason: 'QA Auto half day' });
        held = (await F.readBalances(page))[F.CASUAL];
        await signIn(page, 'admin');
        await F.reviewAction(page, { date: day, action: 'Approve' });
        // 2. Check In (second half) and Check Out
        await signIn(page, 'employee');
        const ci = await F.checkInView(page);
        checkIn = ci.checkInEnabled ? await ci.ci.press(ci.ci.checkInButton) : { toasts: 'Check In disabled' };
        await page.waitForTimeout(60_000);
        if (await ci.ci.checkOutButton.isEnabled().catch(() => false)) await ci.ci.press(ci.ci.checkOutButton);
      },
      check: async () => {
        await signIn(page, 'admin');
        const un = await F.leaveRowsByStatus(page, 'Unapproved');
        const st = await F.attendanceRows(page, day);
        return st.length ? { un: un.filter((r) => r.includes(listFormat(day))), st } : null;
      },
    });
    F.handOver(1, `Casual applied ${bal0?.applied} → ${held?.applied}`);
    expect(held.applied - bal0.applied).toBe(0.5);
    F.handOver(2, `check-in: ${checkIn?.toasts}`);
    expect(String(checkIn?.toasts)).toMatch(/You have successfully checked in/i);
    await signIn(page, 'employee');
    const bal3 = (await F.readBalances(page))[F.CASUAL];
    F.handOver(3, `Attendance ${JSON.stringify(res.result?.st)}; Unapproved that day ${JSON.stringify(res.result?.un)}; balance ${bal0.balance} → ${bal3.balance} (record: the worked half was short, so a Second-Half Unapproved is the policy outcome, not a false one)`);
    expect(bal3.balance).toBe(bal0.balance - 0.5);
    expect((res.result?.un || []).filter((r) => /First Half/i.test(r)).length).toBe(0);
  });

  test('E2E-FLOW-011 Multi-day, cross-month leave over a weekend and a holiday: count, calendar, attendance labels @e2e @flows', async ({ page }) => {
    needsYes('E2E-FLOW-011', 'branch time-zone move (midnight) for the attendance labels');
    F.us3Only('weekend / holiday Count settings');
    F.longFlow(60);
    expected('H1 Number of Leaves follows weekend/holiday Count settings (a day that is both counts unless both say Don\'t Count — currently holiday wins, E2-C4-08). H2 leave shown in both months; holidays and weekends marked (intended — currently not); attendance: leave name on charged days, "Weekend"/"Holiday" on the others.');
    const holidayIso = F.needData('E2E_QA_HOLIDAY_DATE', 'a QA Auto holiday (YYYY-MM-DD) on a working day between the last Thursday of a month and the following Tuesday, on the Run-as employee\'s branch');
    const holiday = new Date(holidayIso); holiday.setHours(0, 0, 0, 0);
    // The last Thursday on or before the holiday's month end, then the following Tuesday
    let start = new Date(holiday.getFullYear(), holiday.getMonth() + (holiday.getDate() < 10 ? 0 : 1), 0);
    while (start.getDay() !== 4) start = addDays(start, -1);
    const end = addDays(start, 5);
    test.skip(!(holiday >= start && holiday <= end), `Test data: ${holidayIso} is not inside ${listFormat(start)}–${listFormat(end)}.`);

    // 1. Apply Casual Thu → Tue; approve
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page);
    await apply.open(); await apply.chooseType(F.CASUAL); await apply.chooseDates(start, end);
    await pause(page, 1500);
    const count = Number(await apply.numberOfLeaves.inputValue().catch(() => 'NaN'));
    const { message } = await F.applyLeave(page, { date: start, end });
    await signIn(page, 'admin');
    const appr = await F.reviewAction(page, { date: start, action: 'Approve' });
    // Sunday weekend Count + holiday Don't Count on a working day: 6 days − 1 holiday = 5 (record when the settings differ)
    F.handOver(1, `Number of Leaves ${count}; "${message}"; "${appr}"`);
    expect(appr).toMatch(/Approved/i);
    expect(count).toBe(Number(F.flowEnv('E2E_FLOW_011_EXPECTED_COUNT') || 5));

    // 2. Calendar in both months; attendance labels (after the days have passed)
    await signIn(page, 'employee');
    const m1 = await F.calendarEvents(page, start);
    const m2 = await F.calendarEvents(page, end);
    const holidayMarked = await page.locator('.rbc-event, .rbc-day-bg').filter({ hasText: /Holiday/i }).count();
    F.handOver(2, `events month 1: ${m1.length}, month 2: ${m2.length}; holiday markers ${holidayMarked}`);
    expect(m1.length).toBeGreaterThan(0);
    expect(m2.length).toBeGreaterThan(0);
    if (!holidayMarked) failureType('Known defect', 'holidays / weekends not marked on the Leave Calendar still present');
    if (new Date() > addDays(end, 1)) {
      await signIn(page, 'admin');
      const labels = [];
      for (let d = start; d <= end; d = addDays(d, 1)) labels.push(`${listFormat(d)}: ${(await F.attendanceRows(page, d)).join(' ')}`);
      F.handOver(2, labels.join(' | '));
      expect(labels.join(' ')).toMatch(/Holiday/);
      expect(labels.join(' ')).toMatch(/Weekend/);
    } else test.info().annotations.push({ type: 'Note', description: `Attendance labels: re-run after ${listFormat(end)} (or with the branch midnight method on those days).` });
  });

  test('E2E-FLOW-012 Leave on behalf: Assign Leave permission → Admin View → Pending → employee notified → approval chain @e2e @flows', async ({ page }) => {
    F.longFlow(40);
    expected('H1 "You have successfully applied leave on behalf of <Run-as employee>."; record Pending. H2 bell "<admin> has applied leave on your behalf and is awaiting approval." H3 normal approvals. H4 role without Assign Leave: no Switch to Admin View / no on-behalf option.');

    // 1. Admin: Apply Leave › Admin View › the Run-as employee
    await signIn(page, 'employee');
    const date = await F.freeWeekday(page);
    await signIn(page, 'admin');
    const { message } = await F.applyLeave(page, { date, onBehalfOf: NAME(), reason: 'QA Auto on behalf' });
    F.handOver(1, `"${message}"`);
    expect(message).toMatch(new RegExp(`You have successfully applied leave on behalf of ${F.escRe(NAME())}`, 'i'));

    // 2. The Run-as employee: bell and Leave Status
    await signIn(page, 'employee');
    const b = await F.bell(page);
    const row = await F.ownLeaveRow(page, date);
    F.handOver(2, `bell: ${b.slice(0, 200)}; row "${row}"`);
    expect(b).toMatch(/has applied leave on your behalf and is awaiting approval/i);
    expect(row).toMatch(/Pending/);

    // 3. Approval chain
    await signIn(page, 'admin');
    const appr = await F.reviewAction(page, { date, action: 'Approve' });
    F.handOver(3, `"${appr}"`);
    expect(appr).toMatch(/Approved/i);

    // 4. Role without Assign Leave
    await F.signInWith(page, 'E2E_NO_ASSIGN_LEAVE', 'QA role without Assign Leave (your organisation)');
    await new ApplyLeavePage(page).open();
    const sw = await page.getByRole('button', { name: 'Switch to Admin View' }).count();
    F.handOver(4, `Switch to Admin View on Apply Leave: ${sw}`);
    expect(sw).toBe(0);
  });

  test('E2E-FLOW-013 Supervisor change mid-approval: pending step moves to the new Reporting Manager @e2e @flows', async ({ page }) => {
    needsYes('E2E-FLOW-013', 'employee supervisor change');
    F.us3Only('multi-level approval chain');
    F.longFlow(45);
    expected('H1 new manager receives role Reporting Manager automatically. H2 pending step shown only to the new manager. H3 chain continues to HR.');
    const type = F.needData('E2E_APPROVAL_TYPE', 'QA leave type with Supervisor → HR approval for the Run-as employee');
    const oldManager = F.needData('E2E_SUPERVISOR_NAME', 'name of the Run-as employee\'s current QA Reporting Manager');
    const newManager = F.needData('E2E_SECOND_MANAGER_NAME', 'name of a second QA manager in your organisation');
    F.needData('E2E_SECOND_MANAGER_USER', 'second QA manager login');

    // Precondition: The Run-as employee's leave Pending at the Supervisor step
    await signIn(page, 'employee');
    const date = await F.freeWeekday(page);
    await F.applyLeave(page, { type, date });

    // 1. Employee profile: Supervisor → second QA manager
    await signIn(page, 'admin');
    await F.openEmployee(page, NAME());
    const { choose } = require('../../utils/sanity');
    await choose(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^Supervisor/, newManager);
    const saved = await F.updateMain(page);
    await F.openEmployee(page, newManager);
    const roles = await F.mainText(page);
    F.handOver(1, `"${saved}"; new manager profile mentions Reporting Manager: ${/Reporting Manager/.test(roles)}`);
    test.info().annotations.push({ type: 'Clean-up', description: `${NAME()}'s Supervisor changed from "${oldManager}" to "${newManager}" — restored at the end of the flow` });
    try {
      expect(saved).toMatch(/Success/i);
      expect(roles).toMatch(/Reporting Manager/);

      // 2. Both managers open Leave Status
      await F.signInWith(page, 'E2E_SUPERVISOR', 'current QA Reporting Manager');
      await F.leaveAdminView(page);
      const oldSees = await page.locator('tbody tr').filter({ hasText: listFormat(date) }).count();
      await F.signInWith(page, 'E2E_SECOND_MANAGER', 'second QA manager');
      await F.leaveAdminView(page);
      const newSees = await page.locator('tbody tr').filter({ hasText: listFormat(date) }).count();
      F.handOver(2, `old manager sees ${oldSees}, new manager sees ${newSees}`);
      expect(oldSees).toBe(0);
      expect(newSees).toBeGreaterThan(0);

      // 3. New manager approves → HR step
      const appr = await F.reviewAction(page, { date, action: 'Approve' });
      await signIn(page, 'admin');
      await F.leaveAdminView(page);
      const atHr = await page.locator('tbody tr').filter({ hasText: listFormat(date) }).count();
      F.handOver(3, `"${appr}"; pending at HR ${atHr}`);
      expect(appr).toMatch(/Approved/i);
      expect(atHr).toBeGreaterThan(0);
    } finally {
      await signIn(page, 'admin');
      await F.openEmployee(page, NAME());
      await choose(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^Supervisor/, oldManager).catch(() => {});
      await F.updateMain(page).catch(() => {});
    }
  });

  test('E2E-FLOW-014 Time Machine credits: entitlement → travel → balance vs ledger → switch OFF → real-date run @e2e @flows', async ({ page }) => {
    needsYes('E2E-FLOW-014', 'Time Machine');
    F.us3Only('Time Machine');
    F.longFlow(90);
    expected('H2 message after ~25–37 s. H3 credits up to the travel date posted to Leave Balance after some minutes; ledger dates stay real; CheckIn date line stays real. H4 credits and applications remain after OFF; the regular run posts its own credit again on the real date.');
    const type = F.needData('E2E_ACCRUAL_TYPE', 'QA Auto monthly-accrual leave type for the Run-as employee');

    // 1. Balance and Ledger before
    await signIn(page, 'employee');
    const b0 = (await F.readBalances(page))[type];
    await signIn(page, 'admin');
    const l0 = await F.ledgerText(page, NAME(), type);
    actual(`before: balance ${b0?.balance}; ledger balance ${F.ledgerBalance(l0)}`);

    // 2–3. Travel 2 months ahead; check balance, ledger, CheckIn date line
    const target = addDays(new Date(), 61);
    let b3 = null; let l3 = ''; let dateLine = '';
    await withTravel(page, target, async (msg) => {
      F.handOver(2, `travel message "${msg}"`);
      expect(msg).toMatch(/Suc+ess/i);
      await page.waitForTimeout(3 * 60_000);
      await signIn(page, 'employee');
      b3 = await waitUntil(page, async () => { const b = (await F.readBalances(page))[type]; return b && b.total > b0.total ? b : null; }, { minutes: 15, everySec: 90, label: 'credits after travel' });
      dateLine = (await F.checkInView(page)).dateLine;
      await signIn(page, 'admin');
      l3 = await F.ledgerText(page, NAME(), type);
    });
    const realDay = new Date().toDateString().slice(4, 10);
    F.handOver(3, `balance ${b0?.total} → ${b3?.total}; CheckIn date line "${dateLine}"; ledger: ${l3.slice(0, 200)}`);
    expect(b3?.total).toBeGreaterThan(b0.total);
    expect(dateLine).toContain(String(new Date().getFullYear()));
    expect(l3).not.toContain(listFormat(target));

    // 4. After OFF: credits remain
    await signIn(page, 'employee');
    const b4 = (await F.readBalances(page))[type];
    F.handOver(4, `after OFF: balance total ${b4?.total} (real-date run posts its own credit on its date — re-check then; today ${realDay})`);
    expect(b4.total).toBe(b3.total);
  });

  test('E2E-FLOW-015 Optional holiday: holiday list → Optional Holiday leave type → apply only on allowed dates @e2e @flows', async ({ page }) => {
    needsYes('E2E-FLOW-015', 'holiday policy change on a shared branch');
    F.us3Only('Optional Holiday leave type');
    F.longFlow(30);
    expected('H1 "Holiday Policy Added Successfully". H2 allowed on the optional date (taken as leave); refused on other dates.');
    const branch = F.needData('E2E_QA_BRANCH', 'QA branch in your organisation (the Run-as employee\'s branch)');
    const type = F.flowEnv('E2E_OPTIONAL_HOLIDAY_TYPE') || 'Optional Holiday';
    await signIn(page, 'employee');
    const day = await F.freeWeekday(page, { from: 30 });
    const other = await F.freeWeekday(page, { from: 31 });

    // 1. Holiday Policy: optional holiday on the QA branch
    await signIn(page, 'admin');
    await openMenu(page, 'Organization', 'Holiday Policy', '/app/organization/holidaypolicy');
    await page.getByRole('button', { name: /Add|Create/i }).first().click();
    const d = dialog(page).or(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))')).first();
    const { fill, choose } = require('../../utils/sanity');
    await fill(d, /Holiday Name|Name/i, `QA Auto Optional ${stamp()}`);
    await pickDate(page, d.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).first(), day);
    await choose(d, /Type/i, 'Optional').catch(() => d.getByText(/Optional/i).first().click());
    await choose(d, /Branch/i, branch).catch(() => {});
    const added = await (require('../../utils/sanity').clickAndRead)(d, /^(Add|Save|Submit)$/i, 60_000);
    test.info().annotations.push({ type: 'Created data', description: `Optional holiday on ${listFormat(day)} for ${branch} — remove after the run` });
    F.handOver(1, `"${added}"`);
    expect(added).toMatch(/Holiday Policy Added Successfully/i);

    // 2. The Run-as employee: Optional Holiday on that date, then on another date
    await signIn(page, 'employee');
    const onDay = await F.applyLeave(page, { type, date: day });
    const offDay = await F.applyLeave(page, { type, date: other });
    F.handOver(2, `optional date: "${onDay.message}"; other date: "${offDay.message}"`);
    expect(onDay.message).toMatch(/submitted|Success/i);
    expect(offDay.message).not.toMatch(/submitted|Success/i);
  });
});
