// ------------------------------------------------------------------
// E2E — Business flows › Attendance & shifts (E2E-FLOW-016…026), approved 29-Nov-2026.
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md › "Part: End-to-end business
// flows across modules" › Attendance & shifts. Added, not run.
// Your organisation ('admin' + the Run-as employee 'employee'); E2E-FLOW-021 uses the QA Auto organisation.
// Punch patterns other than a live check-in are created with Upload Attendance pairs (as in the
// regression suite). Midnight verdicts use the branch time-zone move (tester's method) and need the
// tester's yes for the run. Every organisation-level change is restored in `finally`.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, needsYes, startToasts, toastTexts, tableRows, dialog, stamp, testFile, fill, choose, clickAndRead } = require('../../utils/sanity');
const { CheckInPage, TodaysAttendancePage, AttendanceStatusPage } = require('../../pages/AttendancePages');
const { ShiftListPage, AllocationPage, AutoAllocationPanel, ShiftCalendarPage } = require('../../pages/ShiftPages');
const { addDays, isWeekday, listFormat, pickDate } = require('../../utils/datePicker');
const { logCleanup } = require('../../utils/timeTravel');
const { employeeFact, orgName, envKey } = require('../../config/environments');
const F = require('./10-flows-helpers');
F.useFlowLeaveTypes(test);   // F.CASUAL / F.SICK: the organisation's own leave types
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const NAME = F.NAME;
const FACT = { branch: employeeFact('BRANCH'), designation: employeeFact('DESIGNATION'), department: employeeFact('DEPARTMENT') };
const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];

// ---------------- helpers for this file ----------------

const pad = (n) => String(n).padStart(2, '0');
const ddmmyy = (d) => [d.getDate(), d.getMonth() + 1, d.getFullYear() % 100].map(pad).join('/');
const hms = (min) => `${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}:00`;

/** The branch's own date after a time-zone move. */
function branchToday(moved) {
  const d = new Date(Date.now() + moved.offset * 60_000);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

/** The Run-as employee's Employee ID (needed for upload pairs). */
function employeeId() { return employeeFact('ID') || F.needData('E2E_EMPLOYEE_ID', 'The Run-as employee\'s Employee ID'); }

/** QA employees for multi-pattern days: E2E_QA_EMPLOYEES="Name|ID;Name|ID" (the Run-as employee first by default). */
function qaEmployees() {
  const list = (F.flowEnv('E2E_QA_EMPLOYEES') || '').split(';').map((x) => x.split('|').map((s) => s.trim())).filter((x) => x[0] && x[1]);
  return list.length ? list.map(([name, id]) => ({ name, id })) : [{ name: NAME(), id: employeeId() }];
}

/** Uploads attendance pairs for one day and branch: rows = [{ name, id, inMin, outMin|null }]. Returns the upload result. */
async function uploadPairs(page, date, rows, branch = FACT.branch) {
  const lines = ['Date,Employee Name,Employee ID,Check-In,Check-Out', ...rows.map((r) => `${ddmmyy(date)},${r.name},${r.id},${hms(r.inMin)},${r.outMin == null ? '' : hms(r.outMin)}`)];
  const file = testFile(`qa-auto-pairs-${stamp()}.csv`, lines.join('\r\n') + '\r\n');
  const st = new AttendanceStatusPage(page);
  await st.open();
  const r = await st.upload({ date, branch, file });
  await st.closeDialog();
  test.info().annotations.push({ type: 'Created data', description: `Attendance pairs ${listFormat(date)}: ${rows.map((x) => `${x.name} ${hms(x.inMin)}–${x.outMin == null ? 'open' : hms(x.outMin)}`).join('; ')}` });
  return r;
}

/** Unapproved rows (Leave Status Admin View) of `who` on `date`. */
async function unapprovedOn(page, date, who = NAME()) {
  return (await F.leaveRowsByStatus(page, 'Unapproved', who)).filter((r) => r.includes(listFormat(date)));
}

/** Picks "HH:MM" (24 h) in the n-th "Pick a Time" input of a container. */
async function pickTimeIn(page, box, n, hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  await box.getByPlaceholder('Pick a Time').nth(n).click();
  await page.waitForTimeout(500);
  const lists = box.locator('ul:visible');
  await lists.nth(0).locator('li', { hasText: new RegExp(`^${pad(h % 12 || 12)}$`) }).first().click();
  await lists.nth(1).locator('li', { hasText: new RegExp(`^${pad(m)}$`) }).first().click();
  await lists.nth(2).locator('li', { hasText: h < 12 ? /^am$/i : /^pm$/i }).first().click();
  await box.locator('label').first().click();
}

/** Turns a labelled switch on a page/drawer to `on`; returns the previous state. */
async function setSwitch(container, label, on) {
  const sw = container.getByText(label, { exact: false }).first().locator('xpath=following::*[@role="switch"][1]');
  const was = (await sw.getAttribute('aria-checked').catch(() => '')) === 'true';
  if (was !== on) await sw.click();
  return was;
}

/** Opens a list row (by text) of an Organization page in its edit drawer. */
async function openRow(page, item, url, text) {
  await openMenu(page, 'Organization', item, url);
  await page.locator('tbody tr').filter({ hasText: text }).first().click();
  await pause(page, 1500);
  return dialog(page);
}

/** Allocates `who` on `date` to `shift` (Manual Allocation). */
async function allocate(page, shift, date, who = NAME()) {
  const al = new AllocationPage(page);
  await al.openManual();
  await al.filter(shift, date);
  const r = await al.allocate(who);
  if (/Success/i.test(r.toasts)) test.info().annotations.push({ type: 'Created data', description: `Allocation ${shift} → ${who} on ${listFormat(date)}` });
  return r;
}

function weekdayAhead(n) { let d = addDays(new Date(), n); while (!isWeekday(d)) d = addDays(d, 1); return d; }

test.describe('E2E › Business flows › Attendance & shifts', () => {
  test.slow();

  test('E2E-FLOW-016 Remote check-in chain: Job Type Remote → Web Check-In → Today\'s Attendance → Status → Summary → Timesheet labels @e2e @flows', async ({ page }) => {
    needsYes('E2E-FLOW-016', 'job type Remote change affects all staff of the type');
    F.longFlow(45);
    expected('H1 Remote OFF → Check In disabled for every employee of the job type (not by role). H2 early check-in not allowed (effect Unverified, OI-180); then "Success – You have successfully checked in" / "…checked out"; "Total working hours today" vs Contract Hours recorded. H3 the Run-as employee in Today\'s Attendance (population = enabled + notice); raw punches in the report. H4 Timesheet day label / In Office Hours from attendance.');
    const jobType = F.needData('E2E_EMPLOYEE_JOB_TYPE', 'The Run-as employee\'s job type in your organisation');
    await signIn(page, 'admin');
    let d = await openRow(page, 'Job Types', '/app/organization/jobtype', jobType);
    const wasRemote = await setSwitch(d, 'Remote', false);
    await clickAndRead(d, /^(Update|Save)$/i);
    logCleanup(`Job type "${jobType}" Remote switched during E2E-FLOW-016 (was ${wasRemote ? 'ON' : 'OFF'}) — restored in finally`);
    try {
      // 1. Remote OFF: The Run-as employee opens CheckIn
      await signIn(page, 'employee');
      const off = await F.checkInView(page);
      F.handOver(1, `Remote OFF → Check In enabled ${off.checkInEnabled}`);
      expect(off.checkInEnabled).toBe(false);

      // 2. Remote ON: Check In (early window recorded), Check Out
      await signIn(page, 'admin');
      d = await openRow(page, 'Job Types', '/app/organization/jobtype', jobType);
      await setSwitch(d, 'Remote', true);
      await clickAndRead(d, /^(Update|Save)$/i);
      await signIn(page, 'employee');
      const on = await F.checkInView(page);
      const inRes = await on.ci.press(on.ci.checkInButton);
      await page.waitForTimeout(60_000);
      const outRes = await on.ci.press(on.ci.checkOutButton);
      const total = await on.ci.boxValue('TOTAL WORKING HOURS TODAY');
      F.handOver(2, `check in "${inRes.toasts}" (${inRes.serverMessage}); check out "${outRes.toasts}"; total today "${total}" (early-window block: Unverified, OI-180 — record)`);
      expect(inRes.toasts).toMatch(/You have successfully checked in/i);
      expect(outRes.toasts).toMatch(/You have successfully checked out/i);

      // 3. Admin: Today's Attendance, Attendance Status, Attendance Summary
      await signIn(page, 'admin');
      const today = new TodaysAttendancePage(page); await today.open();
      const row = await today.rowOf(NAME());
      const st = await F.attendanceRows(page, new Date());
      const rep = await F.reportText(page, 'Attendance Report', '/app/reports/attendancereport');
      F.handOver(3, `Today's row ${JSON.stringify(row)}; status ${st.join(' / ')}; report lists the Run-as employee ${rep.includes(NAME())}`);
      expect(row).not.toBeNull();
      expect(st.length).toBeGreaterThan(0);
      expect(rep).toContain(NAME());

      // 4. The Run-as employee: Timesheets week grid for today
      await signIn(page, 'employee');
      await openMenu(page, 'Timesheets', 'Timesheets', '/app/timesheets/timesheets');
      const grid = await F.mainText(page);
      F.handOver(4, `timesheet grid: ${grid.slice(0, 250)}`);
      expect(grid).toMatch(/In Office Hours|Office/i);
    } finally {
      await signIn(page, 'admin').catch(() => {});
      d = await openRow(page, 'Job Types', '/app/organization/jobtype', jobType).catch(() => null);
      if (d) { await setSwitch(d, 'Remote', wasRemote).catch(() => {}); await clickAndRead(d, /^(Update|Save)$/i).catch(() => {}); }
    }
  });

  test('E2E-FLOW-017 Working hours + attendance policy → midnight verdicts → Unapproved → dashboard @e2e @flows', async ({ page }) => {
    needsYes('E2E-FLOW-017', 'attendance policy change and branch time-zone move (midnight)');
    F.longFlow(90);
    expected('H1 second policy for the same branch refused; "All" covers remaining branches only. H3 run at branch local midnight. H4 Full → no record; Half → Unapproved 0.5 (Second Half); below half / no check-out / no punch → Unapproved 1 (also on the no-policy branch); expected hours from each employee\'s working hour; dashboard = Leave Status Unapproved this year (currently counts Pending / shows 0, E2-A04). H5 lifecycle rule recorded (no retroactive change unless documented).');
    const policy = F.needData('E2E_QA_ATTENDANCE_POLICY', 'attendance policy covering the QA branch (Full 90% / Half 50%)');
    const workMin = Number(F.flowEnv('E2E_QA_WORK_MINUTES') || 540);      // QA Auto 9-6 = 540 min
    const emps = qaEmployees();
    test.skip(emps.length < 5, 'Test data: E2E_QA_EMPLOYEES needs 5 QA employees on the QA branch ("Name|ID;…") for full / half / below half / no check-out / no punch.');
    await signIn(page, 'admin');

    // 1. A second policy for the same branch
    await openMenu(page, 'Organization', 'Attendance Policy', '/app/organization/attendancepolicy');
    await page.getByRole('button', { name: /Add|Create/i }).first().click();
    const d = dialog(page).or(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))')).first();
    await fill(d, /Policy Name|Name/i, `QA Auto Dup ${stamp()}`).catch(() => {});
    await choose(d, /Branch/i, FACT.branch).catch(() => {});
    const dup = await clickAndRead(d, /^(Next|Add|Save|Submit)$/i, 30_000);
    await page.keyboard.press('Escape');
    F.handOver(1, `second policy for ${FACT.branch}: "${dup}"`);
    expect(dup).not.toMatch(/Attendance Policy Added Successfully/i);

    // 2–3. Punch patterns, then the branch midnight
    let day = null;
    const res = await F.branchMidnight(page, {
      before: async (moved) => {
        day = branchToday(moved);
        const start = 9 * 60;
        const [full, half, low, open] = emps;
        await uploadPairs(page, day, [
          { ...full, inMin: start, outMin: start + Math.ceil(workMin * 0.9) + 5 },
          { ...half, inMin: start, outMin: start + Math.ceil(workMin * 0.5) + 5 },
          { ...low, inMin: start, outMin: start + Math.floor(workMin * 0.3) },
          { ...open, inMin: start, outMin: null },
        ]);
      },
      check: async () => { const u = await F.leaveRowsByStatus(page, 'Unapproved', ''); return u.some((r) => r.includes(listFormat(day))) ? u : null; },
      minutes: 30,
    });
    F.handOver(3, `day ${listFormat(day)} closed after the zone move (midnight in ${res.moved.midnightInMin} min)`);

    // 4. Verdicts per employee; dashboard Unapproved
    const verdict = {};
    for (const e of emps) verdict[e.name] = (await unapprovedOn(page, day, e.name)).join(' / ');
    await openMenu(page, 'Dashboard', 'Dashboard', '/app/dashboard');
    await page.getByRole('button', { name: 'Switch to Admin View' }).click().catch(() => {});
    const dash = await F.mainText(page);
    const dashUn = Number((dash.match(/Unapproved Leaves?[^\d]*(\d+)/i) || [])[1] ?? NaN);
    const listUn = (await F.leaveRowsByStatus(page, 'Unapproved', '')).length;
    F.handOver(4, `${Object.entries(verdict).map(([n, v]) => `${n}: ${v || 'no record'}`).join(' | ')}; dashboard ${dashUn} vs list ${listUn}`);
    const [full, half, low, open, none] = emps;
    expect(verdict[full.name]).toBe('');
    expect(verdict[half.name]).toMatch(/0\.5|Second Half/i);
    for (const e of [low, open, none]) expect(verdict[e.name]).toMatch(/Unapproved/);
    if (dashUn !== listUn) failureType('Known defect', 'E2-A04 dashboard Unapproved count ≠ Leave Status Unapproved still present');
    expect(dashUn).toBe(listUn);

    // 5. Effective From / disable–enable: recorded, policy left as it was
    const p = await openRow(page, 'Attendance Policy', '/app/organization/attendancepolicy', policy);
    const text = (await p.innerText().catch(() => '')).replace(/\s+/g, ' ');
    await page.keyboard.press('Escape');
    F.handOver(5, `policy "${policy}": ${text.slice(0, 200)} (lifecycle rule: record, no retroactive change expected)`);
    expect(text).toContain(policy);
  });

  test('E2E-FLOW-018 Working Hours edit re-bases thresholds from the next run @e2e @flows', async ({ page }) => {
    needsYes('E2E-FLOW-018', 'working-hour change, branch time-zone move (midnight)');
    F.longFlow(90);
    expected('H3 verdict uses the window in effect at the run; no stale cutoff.');
    const wh = F.needData('E2E_EMPLOYEE_WORKING_HOUR', 'QA working hour "QA Auto 9-6" in your organisation assigned to the Run-as employee');
    await signIn(page, 'admin');

    // 1. Edit QA Auto 9-6 → 9-5
    let d = await openRow(page, 'Working hours', '/app/organization/workinghours', wh);
    await pickTimeIn(page, d, 1, '17:00');
    const edited = await clickAndRead(d, /^(Update|Save)$/i);
    logCleanup(`Working hour "${wh}" end moved to 05:00 pm by E2E-FLOW-018 — restored to 06:00 pm in finally`);
    try {
      expect(edited).toMatch(/Success/i);
      // 2–3. Punch exactly the new Full threshold (90% of 8 h = 432 min), then the branch midnight
      let day = null;
      await F.branchMidnight(page, {
        before: async (moved) => { day = branchToday(moved); await uploadPairs(page, day, [{ name: NAME(), id: employeeId(), inMin: 9 * 60, outMin: 9 * 60 + 432 }]); },
        check: async () => { const r = await F.attendanceRows(page, day); return r.length ? r : null; },
      });
      const un = await unapprovedOn(page, day);
      F.handOver(3, `Unapproved after a full-threshold day on the new window: ${un.join(' / ') || 'none'}`);
      expect(un).toEqual([]);
    } finally {
      await signIn(page, 'admin').catch(() => {});
      d = await openRow(page, 'Working hours', '/app/organization/workinghours', wh).catch(() => null);
      if (d) { await pickTimeIn(page, d, 1, '18:00').catch(() => {}); await clickAndRead(d, /^(Update|Save)$/i).catch(() => {}); }
    }
  });

  test('E2E-FLOW-019 Unapproved review actions → balance and display: Approve with type, Not a Leave, LOP, Absconding @e2e @flows', async ({ page }) => {
    F.longFlow(45);
    expected('H1 "Success - Leave Approved!", chosen type charged. H2 worked record; day leaves the Unapproved list; outcome re-judged (timing recorded). H3 "Success - Leave Approved!" (intended for now); Approved + LOP tag, under Loss of pay; Casual −1. H4 "Leave Approved!" (intended for now); Sick charged. H5 application replaces the engine Unapproved half. H6 Unapproved records change no balance until resolved; deductions on action only; every view agrees.');
    await signIn(page, 'admin');
    const rows = await F.leaveRowsByStatus(page, 'Unapproved');
    const dates = [...new Set(rows.map((r) => (r.match(/[A-Z][a-z]{2} [A-Z][a-z]{2} \d{2} \d{4}/) || [])[0]).filter(Boolean))];
    test.skip(dates.length < 4, `Test data: needs 4 Unapproved days for ${NAME()} (from E2E-FLOW-017); found ${dates.length}.`);
    const [d1, d2, d3, d4] = dates.map((s) => new Date(s));
    await signIn(page, 'employee');
    const b0 = await F.readBalances(page);
    await signIn(page, 'admin');

    // 1. Approve as Casual
    const a1 = await F.reviewAction(page, { date: d1, action: 'Approve', pickType: F.CASUAL, allStatuses: true });
    F.handOver(1, `"${a1}"`);
    expect(a1).toMatch(/Leave Approved/i);
    // 2. Not a Leave (times)
    const a2 = await F.reviewAction(page, { date: d2, action: 'Not a Leave', times: ['09:00', '18:00'], allStatuses: true });
    const left2 = await unapprovedOn(page, d2);
    F.handOver(2, `"${a2}"; still Unapproved ${left2.length}`);
    expect(left2.length).toBe(0);
    // 3. Loss of Pay (Casual)
    const a3 = await F.reviewAction(page, { date: d3, action: 'Loss of Pay', pickType: F.CASUAL, allStatuses: true });
    const lop = await F.leaveRowsByStatus(page, 'Loss of pay');
    F.handOver(3, `"${a3}"; listed under Loss of pay ${lop.some((r) => r.includes(listFormat(d3)))}`);
    expect(a3).toMatch(/Leave Approved/i);
    expect(lop.some((r) => r.includes(listFormat(d3)))).toBe(true);
    // 4. Absconding (Sick)
    const a4 = await F.reviewAction(page, { date: d4, action: 'Absconding', pickType: F.SICK, allStatuses: true });
    F.handOver(4, `"${a4}"`);
    expect(a4).toMatch(/Leave Approved/i);

    // 5. First Half over an Unapproved half (when one exists)
    const halfRow = rows.find((r) => /Half|0\.5/.test(r));
    await signIn(page, 'employee');
    if (halfRow) {
      const hd = new Date((halfRow.match(/[A-Z][a-z]{2} [A-Z][a-z]{2} \d{2} \d{4}/) || [])[0]);
      const r5 = await F.applyLeave(page, { date: hd, half: 'First Half', reason: 'QA Auto over Unapproved half' });
      F.handOver(5, `"${r5.message}"`);
      expect(r5.message).toMatch(/submitted|Success/i);
    } else test.info().annotations.push({ type: 'Note', description: 'H5: no Unapproved half-day record available — step recorded as not run.' });

    // 6. Balances and views
    const b6 = await F.readBalances(page);
    F.handOver(6, `before ${F.showBalances(b0)} → after ${F.showBalances(b6)}`);
    expect(b6[F.CASUAL].balance).toBe(b0[F.CASUAL].balance - 2);
    expect(b6[F.SICK].balance).toBe(b0[F.SICK].balance - 1);
  });

  test('E2E-FLOW-020 Upload Attendance: branch + template → time-zone conversion → pairs → lists → Unapproved cleared @e2e @flows', async ({ page }) => {
    F.longFlow(40);
    expected('H1 template rows per branch, joining-date validation. H2 unknown ID → "Employee ID is wrong". H3 times converted by branch zone; pairs listed; open session replaced; the Unapproved record cleared (intended — currently not cleared, E2-ATT-08).');
    const branch = F.needData('E2E_QA_BRANCH_NON_IST', 'QA branch in a non-IST time zone with the Run-as employee on it');
    await signIn(page, 'admin');
    const un = await F.leaveRowsByStatus(page, 'Unapproved');
    const past = (un.map((r) => (r.match(/[A-Z][a-z]{2} [A-Z][a-z]{2} \d{2} \d{4}/) || [])[0]).filter(Boolean))[0];
    test.skip(!past, `Test data: needs one Unapproved past day for ${NAME()}.`);
    const day = new Date(past);

    // 1. Upload Attendance: branch + template download
    const st = new AttendanceStatusPage(page);
    await st.open();
    await st.uploadButton.click();
    const ud = page.locator('[role=dialog]').filter({ hasText: 'Upload Attendance' }).last();
    await ud.getByRole('combobox').first().click();
    await page.locator('[cmdk-item]').filter({ hasText: branch }).first().click();
    const dl = page.waitForEvent('download', { timeout: 60_000 }).catch(() => null);
    await ud.getByText(/Download|Template/i).first().click().catch(() => {});
    const download = await dl;
    await st.closeDialog();
    F.handOver(1, `template downloaded ${!!download} (${download ? download.suggestedFilename() : '-'})`);
    expect(download).not.toBeNull();

    // 2. Upload the Run-as employee's pair for the Unapproved day plus an unknown-ID row; Upload Status
    const r = await uploadPairs(page, day, [{ name: NAME(), id: employeeId(), inMin: 9 * 60, outMin: 18 * 60 }, { name: 'QA Auto Unknown', id: `QAX${stamp()}`, inMin: 9 * 60, outMin: 18 * 60 }], branch);
    F.handOver(2, `upload: ${r.toast} | ${r.rowError} | ${r.api}`);
    expect(`${r.toast} ${r.rowError}`).toMatch(/Employee ID is wrong/i);

    // 2b. Open session for today, then a full pair for today (open session replaced)
    const today = new Date(); today.setHours(0, 0, 0, 0);
    await uploadPairs(page, today, [{ name: NAME(), id: employeeId(), inMin: 8 * 60, outMin: null }], branch);
    await uploadPairs(page, today, [{ name: NAME(), id: employeeId(), inMin: 8 * 60, outMin: 8 * 60 + 30 }], branch);

    // 3. Attendance Status, Today's Attendance, Leave Status
    const pairs = await F.attendanceRows(page, day);
    const t = new TodaysAttendancePage(page); await t.open();
    const todayRow = await t.rowOf(NAME());
    const stillUn = await unapprovedOn(page, day);
    F.handOver(3, `pairs ${pairs.join(' / ')}; today ${JSON.stringify(todayRow)}; still Unapproved ${stillUn.length}`);
    expect(pairs.length).toBeGreaterThan(0);
    if (stillUn.length) failureType('Known defect', 'E2-ATT-08 uploaded pair does not clear the Unapproved record still present');
    expect(stillUn.length).toBe(0);
  });

  test('E2E-FLOW-021 Attendance App enable / passcode toggle → attendance availability → data kept @e2e @flows', async ({ page }) => {
    needsYes('E2E-FLOW-021', 'organisation-wide setting');
    F.longFlow(30);
    expected('H1 Attendance hidden / disabled for all users. H2 passcode saved (device punches need the app — not testable here). H3 earlier records intact.');
    await signIn(page, 'qaAdmin');
    const historyBefore = (await F.attendanceRows(page, addDays(new Date(), -1), '')).length;
    await openMenu(page, 'Organization', 'General Info', '/app/organization/generalinfo');
    const main = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))');
    const was = await setSwitch(main, 'Enable Attendance App', false);
    await F.updateMain(page);
    logCleanup(`QA Auto organisation "Enable Attendance App" switched by E2E-FLOW-021 (was ${was ? 'ON' : 'OFF'}) — restored in finally`);
    try {
      // 1. OFF: sidebar / Attendance / Reports
      await page.reload(); await pause(page, 4000);
      const side = await F.sidebarText(page);
      const v = await F.visit(page, '/app/attendance/status');
      F.handOver(1, `sidebar shows Attendance ${/Attendance/.test(side)}; typed address blocked ${v.blocked}`);
      expect(/Attendance Status|Today's Attendance/.test(side)).toBe(false);

      // 2. ON + passcode
      await openMenu(page, 'Organization', 'General Info', '/app/organization/generalinfo');
      await setSwitch(main, 'Enable Attendance App', true);
      await fill(main, /Passcode/i, 'qaau').catch(() => {});
      const saved = await F.updateMain(page);
      F.handOver(2, `"${saved}"`);
      expect(saved).toMatch(/Success/i);

      // 3. History intact
      const historyAfter = (await F.attendanceRows(page, addDays(new Date(), -1), '')).length;
      F.handOver(3, `yesterday's rows ${historyBefore} → ${historyAfter}`);
      expect(historyAfter).toBe(historyBefore);
    } finally {
      await openMenu(page, 'Organization', 'General Info', '/app/organization/generalinfo').catch(() => {});
      await setSwitch(main, 'Enable Attendance App', was).catch(() => {});
      await F.updateMain(page).catch(() => {});
    }
  });

  test('E2E-FLOW-022 Night shift / automatic check-out settings → overnight attendance date and auto check-out @e2e @flows', async ({ page }) => {
    needsYes('E2E-FLOW-022', 'organisation-wide setting; branch time-zone move (midnight)');
    F.longFlow(90);
    expected('H3 overnight attendance on its start date; automatic check-out after grace, marked for HR (effect Unverified, OI-180).');
    const shift = F.needData('E2E_OVERNIGHT_SHIFT', 'QA overnight shift 22:00–06:00 in your organisation');
    await signIn(page, 'admin');

    // 1. General Info: night shifts ON, automatic check-out ON with grace minutes
    await openMenu(page, 'Organization', 'General Info', '/app/organization/generalinfo');
    const main = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))');
    const wasNight = await setSwitch(main, 'Enable night shifts', true);
    const wasAuto = await setSwitch(main, 'automatic check', true);
    await fill(main, /Grace/i, '5').catch(() => {});
    await F.updateMain(page);
    logCleanup(`${orgName()} General Info night shift / automatic check-out switched ON by E2E-FLOW-022 (were ${wasNight}/${wasAuto}) — restored in finally`);
    try {
      // 2. Check In late evening (branch time) on an overnight allocation, no Check Out
      let day = null;
      const res = await F.branchMidnight(page, {
        before: async (moved) => {
          day = branchToday(moved);
          await allocate(page, shift, day);
          await signIn(page, 'employee');
          const ci = await F.checkInView(page);
          await ci.ci.press(ci.ci.checkInButton);
        },
        check: async () => { await signIn(page, 'admin'); const r = await F.attendanceRows(page, day); return r.some((x) => /\d{1,2}:\d{2}.*\d{1,2}:\d{2}/.test(x)) ? r : null; },
        minutes: 30,
      });
      // 3. Attendance Status (start date), Leave Status
      F.handOver(3, `attendance on ${listFormat(day)}: ${JSON.stringify(res.result)} (auto check-out marking: Unverified, OI-180 — record)`);
      expect(res.result && res.result.length).toBeTruthy();
    } finally {
      await signIn(page, 'admin').catch(() => {});
      await openMenu(page, 'Organization', 'General Info', '/app/organization/generalinfo').catch(() => {});
      await setSwitch(main, 'Enable night shifts', wasNight).catch(() => {});
      await setSwitch(main, 'automatic check', wasAuto).catch(() => {});
      await F.updateMain(page).catch(() => {});
    }
  });

  test('E2E-FLOW-023 Shift chain: masters → shift → manual allocation → Shift Calendar → check-in under the shift → midnight → Unapproved → review → reports @e2e @flows', async ({ page }) => {
    needsYes('E2E-FLOW-023', 'branch time-zone move (midnight)');
    F.longFlow(90);
    expected('H1 shift saved; Rotation day options include it. H2 staff limited to the shift\'s branch, filtered by designation/department. H3 allocation saved; slot notifications ("New shift slots for … are available from …"). H4 shift on the calendar and in history. H5–H6 verdict recorded; Unapproved created as for working hours (shift-as-threshold basis Unverified — record); report raw punches.');
    test.skip(!FACT.branch || !FACT.designation || !FACT.department, 'Test data: <ENV>_EMPLOYEE_BRANCH / _DESIGNATION / _DEPARTMENT missing in .env.');
    const otherBranchEmp = F.needData('E2E_OTHER_BRANCH_EMPLOYEE', 'a QA employee of another branch in your organisation');
    await signIn(page, 'admin');

    // 1. Add Shift "QA Auto Morning"
    const s = stamp();
    const data = { code: `QAM${s}`, name: `QA Auto Morning ${s}`, start: new Date(), nonExpiring: true, startTime: '09:00', endTime: '17:00', breakHours: 1, compensation: 'Paid', branch: FACT.branch, spots: { department: FACT.department, designation: FACT.designation, count: 1, days: [...WEEKDAYS, 'Saturday', 'Sunday'] } };
    const list = new ShiftListPage(page);
    await list.open(); await list.openDrawer(); await list.fill(data);
    const added = await list.add();
    test.info().annotations.push({ type: 'Created data', description: `Shift ${data.code} "${data.name}"` });
    await openMenu(page, 'Shifts', 'Shift Rotation', '/app/shifts/rotation');
    await page.getByRole('button', { name: /Add|Create|New/i }).first().click().catch(() => {});
    await page.getByRole('combobox').first().click().catch(() => {});
    const dayOptions = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).join(' | ');
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    F.handOver(1, `add: ${added.toasts}; rotation day options include it ${dayOptions.includes(data.code) || dayOptions.includes(data.name)}`);
    expect(added.toasts).toMatch(/Shift Added Successfully/i);
    expect(dayOptions.includes(data.code) || dayOptions.includes(data.name)).toBe(true);

    // 2. Allocation › Allocate: staff picker
    const al = new AllocationPage(page);
    const day0 = weekdayAhead(7);
    await al.openManual(); await al.filter(data.name, day0);
    const offered = await al.offeredEmployees();
    await page.keyboard.press('Escape');
    F.handOver(2, `offered ${offered.length}: includes the Run-as employee ${offered.some((o) => o.includes(NAME()))}, other-branch employee ${offered.some((o) => o.includes(otherBranchEmp))}`);
    expect(offered.some((o) => o.includes(NAME()))).toBe(true);
    expect(offered.some((o) => o.includes(otherBranchEmp))).toBe(false);

    // 3. Allocate the Run-as employee; bell
    const r3 = await allocate(page, data.name, day0);
    await signIn(page, 'employee');
    const b3 = await F.bell(page);
    F.handOver(3, `allocate: ${r3.toasts} (${r3.status}); bell: ${b3.slice(0, 160)}`);
    expect(r3.status === 200 || /Success/i.test(r3.toasts)).toBe(true);
    expect(b3).toMatch(/New shift slots for .* are available from/i);

    // 4. The Run-as employee: Shift Calendar and Shift History
    const cal = new ShiftCalendarPage(page); await cal.open();
    const ev = await cal.employeeDay(day0);
    await openMenu(page, 'Shifts', 'Shift History', '/app/shifts/history');
    const hist = await F.mainText(page);
    F.handOver(4, `calendar ${JSON.stringify(ev)}; history mentions the shift ${hist.includes(data.name) || hist.includes(data.code)}`);
    expect((ev || []).join(' ')).toMatch(new RegExp(`${data.code}|${data.name}|09:00`));

    // 5. Shift day: late, short check-in; midnight
    let day = null;
    await F.branchMidnight(page, {
      before: async (moved) => {
        day = branchToday(moved);
        await allocate(page, data.name, day);
        await uploadPairs(page, day, [{ name: NAME(), id: employeeId(), inMin: 11 * 60, outMin: 12 * 60 }]);
      },
      check: async () => { const u = await unapprovedOn(page, day); return u.length ? u : null; },
    });
    // 6. Unapproved → Not a Leave; Attendance Summary
    const un = await unapprovedOn(page, day);
    const nal = un.length ? await F.reviewAction(page, { date: day, action: 'Not a Leave', times: ['09:00', '17:00'], allStatuses: true }) : '';
    const rep = await F.reportText(page, 'Attendance Report', '/app/reports/attendancereport');
    F.handOver(5, `Unapproved after the shift day: ${un.join(' / ')} (shift-as-threshold basis: Unverified — record)`);
    F.handOver(6, `Not a Leave "${nal}"; summary lists the Run-as employee ${rep.includes(NAME())}`);
    expect(un.length).toBeGreaterThan(0);
    expect(rep).toContain(NAME());
  });

  test('E2E-FLOW-024 Auto allocation with preferences, caps, joining / exit dates, disabled shift and Confirm notifications @e2e @flows', async ({ page }) => {
    needsYes('E2E-FLOW-024', 'Auto Allocate touches all staff');
    F.longFlow(60);
    expected('H1 disabled shift hidden from Allocate, Auto Allocate, Preferred Shifts, filter; Assign Shift still offers it. H2 the Run-as employee not on her Preferred Holiday; weekly hours ≤ her maximum (16); org Contract Hours not a cap; future-DOJ employee not before DOJ; notice employee excluded after termination date. H3 notifications only after Confirm ("All slots in … have been filled" / vacant).');
    const shift2 = F.needData('E2E_QA_SHIFT_2', 'a second QA shift (code) to disable for this flow');
    const futureDoj = F.needData('E2E_FUTURE_DOJ_EMPLOYEE', 'QA employee with a future Date of Join (name|YYYY-MM-DD)');
    const notice = F.needData('E2E_NOTICE_EMPLOYEE', 'QA employee on notice with termination date in the week (name|YYYY-MM-DD)');
    const prefHoliday = F.needData('E2E_PREFERRED_HOLIDAY', 'The Run-as employee\'s Preferred Holiday weekday (e.g. Saturday)');
    await signIn(page, 'admin');

    // 1. Disable the second QA shift; check pickers
    const list = new ShiftListPage(page); await list.open();
    const sw = page.locator('tbody tr').filter({ hasText: shift2 }).first().getByRole('switch').first();
    const wasOn = (await sw.getAttribute('aria-checked').catch(() => '')) === 'true';
    if (wasOn) { await sw.click(); await page.getByRole('button', { name: /^(Yes|Confirm|Disable)$/i }).last().click().catch(() => {}); }
    logCleanup(`Shift ${shift2} disabled by E2E-FLOW-024 — re-enabled in finally`);
    try {
      const al = new AllocationPage(page); await al.openManual();
      await page.getByRole('combobox').first().click();
      const manualOpts = (await page.locator('[cmdk-item]').allInnerTexts()).join(' | ');
      await page.keyboard.press('Escape');
      F.handOver(1, `disabled ${shift2} in Allocate list: ${manualOpts.includes(shift2)}`);
      expect(manualOpts).not.toContain(shift2);

      // 2. Auto Allocate next week; review; Confirm
      await al.openList();
      const panel = new AutoAllocationPanel(page); await panel.open();
      let mon = addDays(new Date(), 7); while (mon.getDay() !== 1) mon = addDays(mon, 1);
      const sun = addDays(mon, 6);
      const prev = await panel.preview(mon, sun);
      await signIn(page, 'employee');
      const bellBefore = await F.bell(page);
      await signIn(page, 'admin');
      await al.openList(); await panel.open(); await panel.preview(mon, sun);
      const conf = await panel.confirm();
      test.info().annotations.push({ type: 'Created data', description: `Auto allocation ${listFormat(mon)}–${listFormat(sun)} (all staff)` });
      const week = await new ShiftCalendarPage(page).open().then(() => new ShiftCalendarPage(page).adminWeekOf(NAME(), mon));
      const [fName, fDoj] = futureDoj.split('|'); const [nName, nExit] = notice.split('|');
      const futureWeek = await new ShiftCalendarPage(page).adminWeekOf(fName, mon);
      const noticeWeek = await new ShiftCalendarPage(page).adminWeekOf(nName, mon);
      const prefIdx = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'].indexOf(prefHoliday);
      const hours = (week || []).map((c) => (c.match(/(\d{1,2}):(\d{2})\s*(am|pm)?\s*-\s*(\d{1,2}):(\d{2})/i) ? 8 : 0)).reduce((a, b) => a + b, 0);
      F.handOver(2, `summary shown ${prev.shown}; confirm ${conf.toasts}; the Run-as employee week ${JSON.stringify(week)} (≈${hours} h); future-DOJ ${fName} (${fDoj}) ${JSON.stringify(futureWeek)}; notice ${nName} (exit ${nExit}) ${JSON.stringify(noticeWeek)}`);
      expect(prev.shown).toBe(true);
      expect((week || [])[prefIdx] || '').toMatch(/^\s*$|Off|Leave/i);
      expect(hours).toBeLessThanOrEqual(16);
      const dojD = new Date(fDoj); const exitD = new Date(nExit);
      (futureWeek || []).forEach((c, i) => { if (addDays(mon, i - 1) < dojD) expect(c).not.toMatch(/\d{1,2}:\d{2}/); });
      (noticeWeek || []).forEach((c, i) => { if (addDays(mon, i - 1) > exitD) expect(c).not.toMatch(/\d{1,2}:\d{2}/); });

      // 3. Notifications only after Confirm
      await signIn(page, 'employee');
      const bellAfter = await F.bell(page);
      F.handOver(3, `bell before confirm has fill notice ${/All slots in .* have been filled|vacant/i.test(bellBefore)}; after ${/All slots in .* have been filled|vacant/i.test(bellAfter)}`);
      expect(/All slots in .* have been filled|vacant/i.test(bellAfter) || /New shift slots/i.test(bellAfter)).toBe(true);
    } finally {
      await signIn(page, 'admin').catch(() => {});
      await list.open().catch(() => {});
      const s2 = page.locator('tbody tr').filter({ hasText: shift2 }).first().getByRole('switch').first();
      if (wasOn && (await s2.getAttribute('aria-checked').catch(() => '')) !== 'true') { await s2.click().catch(() => {}); await page.getByRole('button', { name: /^(Yes|Confirm|Enable)$/i }).last().click().catch(() => {}); }
    }
  });

  test('E2E-FLOW-025 Leave ↔ shift: cover request → acceptance → approval removes allocation → claim; Edit Shift → Apply Leave; delete allocation @e2e @flows', async ({ page }) => {
    F.longFlow(60);
    expected('H1 colleague bell "You have received a request to cover … Review and respond." H2 "Accept Request? Are you sure you want to accept this shift coverage request?" → "Shift request accepted successfully"; allocation moves before approval; requester bell "… has accepted your request …". H3 "1 affected shift(s) are still not covered…" when uncovered; "Leave Approved Successfully"; allocation removed. H4 freed spot offered; "Shift claimed successfully!". H5 "Success – Leave Applied Successfully"; auto-approved, shift removed, restrictions applied; in Leave Status. H6 "Do you want to delete this Shift Allocation?" → calendar updated, claims removed.');
    const shift = F.needData('E2E_QA_SHIFT', 'QA shift in your organisation');
    const colleague = F.needData('E2E_SECOND_EMPLOYEE_NAME', 'QA colleague of the Run-as employee (same branch) with a login');
    F.needData('E2E_SECOND_EMPLOYEE_USER', 'QA colleague login');
    await signIn(page, 'employee');
    const day1 = await F.freeWeekday(page, { from: 10 });
    const day2 = await F.freeWeekday(page, { from: 11 });
    await signIn(page, 'admin');
    await allocate(page, shift, day1);
    await allocate(page, shift, day2);

    // 1. The Run-as employee applies leave on day 1; Affected Shifts → request cover from the colleague
    await signIn(page, 'employee');
    const apply = await F.applyLeave(page, { date: day1, reason: 'QA Auto cover request' }).catch(() => ({ message: '' }));
    await page.getByText(/Affected Shifts/i).first().click().catch(() => {});
    await page.getByRole('combobox').last().click().catch(() => {});
    await page.locator('[cmdk-item], [role=option]').filter({ hasText: colleague }).first().click().catch(() => {});
    const req = await clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Request|Send Request|Submit)$/i, 20_000).catch(() => '');
    await F.signInWith(page, 'E2E_SECOND_EMPLOYEE', 'QA colleague');
    const cb = await F.bell(page);
    F.handOver(1, `apply "${apply.message}"; request "${req}"; colleague bell: ${cb.slice(0, 160)}`);
    expect(cb).toMatch(/You have received a request to cover/i);

    // 2. Colleague: Shift History › Accept
    await openMenu(page, 'Shifts', 'Shift History', '/app/shifts/history');
    await page.getByRole('button', { name: /^Accept$/i }).first().click();
    const confirmText = (await page.locator('[role=dialog], [role=alertdialog]').last().innerText().catch(() => '')).replace(/\s+/g, ' ');
    const mark = await startToasts(page);
    await page.locator('[role=dialog], [role=alertdialog]').last().getByRole('button', { name: /^(Yes|Accept|Confirm)$/i }).last().click();
    const acc = await toastTexts(page, mark, 20_000);
    await signIn(page, 'employee');
    const rb = await F.bell(page);
    F.handOver(2, `confirm "${confirmText}"; "${acc}"; requester bell has accepted ${/has accepted your request/i.test(rb)}`);
    expect(confirmText).toMatch(/Are you sure you want to accept this shift coverage request\?/i);
    expect(acc).toMatch(/Shift request accepted successfully/i);
    expect(rb).toMatch(/has accepted your request/i);

    // 3. Admin approves (uncovered-shift dialog when any)
    await signIn(page, 'admin');
    const appr = await F.reviewAction(page, { date: day1, action: 'Approve' });
    const cell = (await new ShiftCalendarPage(page).open().then(() => new ShiftCalendarPage(page).adminWeekOf(NAME(), day1))) || [];
    F.handOver(3, `"${appr}"; the Run-as employee cell day 1 "${cell[day1.getDay()] || ''}"`);
    expect(appr).toMatch(/Leave Approved Successfully|not covered/i);
    expect(cell[day1.getDay()] || '').not.toMatch(/\d{1,2}:\d{2}/);

    // 4. A second QA employee claims a freed / unfilled spot
    await F.signInWith(page, 'E2E_SECOND_EMPLOYEE', 'QA colleague');
    const ecal = new ShiftCalendarPage(page); await ecal.open(); await ecal.employeeDay(day2);
    await page.getByRole('button', { name: /Claim/i }).first().click().catch(() => {});
    const m4 = await startToasts(page);
    await page.locator('[role=dialog], [role=alertdialog]').last().getByRole('button', { name: /^(Yes|Claim|Confirm)$/i }).last().click().catch(() => {});
    const claim = await toastTexts(page, m4, 20_000);
    F.handOver(4, `claim "${claim}"`);
    expect(claim).toMatch(/Shift claimed successfully!/i);

    // 5. Admin: Shift Calendar › Edit Shift › Apply Leave for the Run-as employee on day 2
    await signIn(page, 'admin');
    const cal = new ShiftCalendarPage(page); await cal.open(); await cal.adminWeekOf(NAME(), day2);
    await page.locator(`[title="${NAME()}"]`).first().locator('xpath=../../following-sibling::div[position()<=7]').nth(day2.getDay()).click();
    await page.getByRole('button', { name: /Apply Leave/i }).first().click().catch(() => {});
    const d5 = dialog(page);
    await d5.getByRole('combobox').first().click().catch(() => {});
    await page.locator('[cmdk-item], [role=option]').filter({ hasText: F.CASUAL }).first().click().catch(() => {});
    const m5 = await startToasts(page);
    await d5.getByRole('button', { name: /^(Apply Leave|Apply|Submit)$/i }).last().click().catch(() => {});
    const viaShift = await toastTexts(page, m5, 30_000);
    await F.leaveAdminView(page, NAME(), { allStatuses: true });
    const listed = await page.locator('tbody tr').filter({ hasText: listFormat(day2) }).innerText().catch(() => '');
    F.handOver(5, `"${viaShift}"; Leave Status row "${listed.replace(/\s+/g, ' ')}"`);
    expect(viaShift).toMatch(/Leave Applied Successfully/i);
    expect(listed).toMatch(/Approved/);

    // 6. Admin deletes an allocation (the colleague's claim / another allocation of the week)
    await cal.open(); await cal.adminWeekOf(colleague, day2);
    await page.locator(`[title="${colleague}"]`).first().locator('xpath=../../following-sibling::div[position()<=7]').nth(day2.getDay()).click().catch(() => {});
    await page.getByRole('button', { name: /^Delete$/i }).first().click().catch(() => {});
    const delText = (await page.locator('[role=dialog], [role=alertdialog]').last().innerText().catch(() => '')).replace(/\s+/g, ' ');
    await page.locator('[role=dialog], [role=alertdialog]').last().getByRole('button', { name: /^(Yes|Delete|Confirm)$/i }).last().click().catch(() => {});
    await pause(page, 3000);
    const after = (await cal.adminWeekOf(colleague, day2)) || [];
    F.handOver(6, `confirm "${delText}"; colleague cell now "${after[day2.getDay()] || ''}"`);
    expect(delText).toMatch(/Do you want to delete this Shift Allocation\?/i);
    expect(after[day2.getDay()] || '').not.toMatch(/\d{1,2}:\d{2}/);
  });

  test('E2E-FLOW-026 Rotation pattern → Generate Rota → Shift Calendar, skipping days with a shift or leave @e2e @flows', async ({ page }) => {
    F.us3Only('Rotation Patterns');
    F.longFlow(45);
    expected('H1 day options = Off + each defined shift (code and time range). H2 note "Days that already have a shift or leave are skipped, never overwritten. Generated shifts appear in the Shift Calendar." H3 generated shifts appear; existing shift and leave days untouched (result Unverified, OI-747).');
    const shift = F.needData('E2E_QA_SHIFT', 'QA shift in your organisation');
    await signIn(page, 'employee');
    const leaveDay = await F.freeWeekday(page, { from: 9 });
    const shiftDay = await F.freeWeekday(page, { from: 10 });
    await F.applyLeave(page, { date: leaveDay, reason: 'QA Auto rota' });
    await signIn(page, 'admin');
    await F.reviewAction(page, { date: leaveDay, action: 'Approve' });
    await allocate(page, shift, shiftDay);

    // 1. Rotation Patterns: new pattern; day options
    await openMenu(page, 'Shifts', 'Shift Rotation', '/app/shifts/rotation');
    await page.getByRole('button', { name: /Add|Create|New/i }).first().click();
    const d = dialog(page).or(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))')).first();
    await fill(d, /Pattern Name|Name/i, `QA Auto Rota ${stamp()}`).catch(() => {});
    await d.getByRole('combobox').first().click();
    const opts = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).map((t) => t.trim());
    await page.locator('[cmdk-item], [role=option]').filter({ hasText: shift }).first().click().catch(() => {});
    const savedPattern = await clickAndRead(d, /^(Add|Save|Create)$/i, 30_000);
    F.handOver(1, `day options: ${opts.join(', ')}; save "${savedPattern}"`);
    expect(opts[0]).toMatch(/Off/i);
    expect(opts.join(' ')).toMatch(/\d{1,2}:\d{2}/);

    // 2. Generate Rota for the Run-as employee over two weeks
    await page.getByText('Generate Rota', { exact: true }).first().click();
    await pause(page, 2000);
    const note = await F.mainText(page);
    await page.getByRole('combobox').first().click().catch(() => {});
    await page.locator('[cmdk-item], [role=option]').filter({ hasText: NAME() }).first().click().catch(() => {});
    await page.keyboard.press('Escape');
    const pickers = page.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ });
    await pickDate(page, pickers.nth(0), addDays(leaveDay, -3)).catch(() => {});
    await pickDate(page, pickers.nth(1), addDays(leaveDay, 10)).catch(() => {});
    const gen = await clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Generate|Generate Rota)$/i, 60_000);
    test.info().annotations.push({ type: 'Created data', description: `Rota generated for ${NAME()} ${listFormat(addDays(leaveDay, -3))}–${listFormat(addDays(leaveDay, 10))}` });
    F.handOver(2, `note shown ${/Days that already have a shift or leave are skipped, never overwritten\. Generated shifts appear in the Shift Calendar\./.test(note)}; generate "${gen}"`);
    expect(note).toMatch(/Days that already have a shift or leave are skipped, never overwritten\. Generated shifts appear in the Shift Calendar\./);

    // 3. Shift Calendar
    const cal = new ShiftCalendarPage(page); await cal.open();
    const wkLeave = (await cal.adminWeekOf(NAME(), leaveDay)) || [];
    const wkShift = (await cal.adminWeekOf(NAME(), shiftDay)) || [];
    F.handOver(3, `leave day cell "${wkLeave[leaveDay.getDay()] || ''}"; existing shift day "${wkShift[shiftDay.getDay()] || ''}"; week ${JSON.stringify(wkLeave)} (result Unverified, OI-747 — record)`);
    expect(wkLeave[leaveDay.getDay()] || '').not.toMatch(/\d{1,2}:\d{2}/);
    expect(wkLeave.filter((c) => /\d{1,2}:\d{2}/.test(c)).length).toBeGreaterThan(0);
  });
});
