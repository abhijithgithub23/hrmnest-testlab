// ------------------------------------------------------------------
// SMOKE — Attendance (approved 27-Nov-2026, Smoke_Test_Cases_v0.1.md §5)
// Employee = the "Employee" login of the run (the Run-as employee), Admin = the "Admin" login.
// Employee facts (name, branch) come from .env: <ENV>_EMPLOYEE_NAME / _BRANCH.
// Order: ATT-01 check in → ATT-09 (only when ATT-01 met "too early") → ATT-02 admin sees it
//        → ATT-03 check out (≥ 1 min later) → ATT-04 Attendance Status → ATT-05 upload for
//        TODAY (decision D3: replaces today's punches with 09:00–17:00) → ATT-06/07/08 bad files.
// Facts shared between cases live in utils/runState (survive a worker restart).
// Never on Production.
// ------------------------------------------------------------------
const fs = require('fs');
const { test, expect } = require('../../utils/fixtures');   // includes the app-file cache
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { CheckInPage, TodaysAttendancePage, AttendanceStatusPage } = require('../../pages/AttendancePages');
const { accounts, hasAccount, employeeFact } = require('../../config/environments');
const { expected, actual, build, failureType } = require('../../utils/testCase');
const { readState, saveState } = require('../../utils/runState');
const { fillAttendanceTemplate, splitCsv } = require('../../utils/attendanceTemplate');
const { needsYes } = require('../../utils/sanity');
const { dropSession } = require('../../utils/api');

const NAME = employeeFact('NAME');
let BRANCH = employeeFact('BRANCH');   // when not known: read from the employee's own card in the run (branchOfEmployee)
/** The employee's branch as their card on Active Employee shows it (read only; the Admin is signed in). */
async function branchOfEmployee(page) {
  if (BRANCH) return BRANCH;
  BRANCH = String((await require('../../utils/orgFacts').employeeCard(page, NAME)).branch || '').trim();
  if (!BRANCH) {
    const profile = await require('../../utils/employeeClones').readProfile(page, NAME);
    BRANCH = String(profile.Branch || '').trim();
    if (BRANCH) test.info().annotations.push({ type: 'Note', description: `Branch of ${NAME} read from the employee edit page (read-only): ${BRANCH}` });
  } else {
    test.info().annotations.push({ type: 'Note', description: `Branch of ${NAME} read from the employee card: ${BRANCH}` });
  }
  if (!BRANCH) test.skip(true, `Test-data issue: the branch for ${NAME} is not set in this run and is blank on the employee card and edit page.`);
  return BRANCH;
}
const S = 'attendance';
const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };

async function signIn(page, who) {
  await dropSession(page);   // a second sign-in in one test (SMK-LV-06: Admin, then Employee) must start signed out
  const login = new LoginPage(page);
  await login.open();
  await login.login(accounts[who].username, accounts[who].password);
  const dash = new DashboardPage(page);
  await dash.waitUntilLoaded();
  build(await dash.readBuildNumber().catch(() => 'not read'));
}

/** DD/MM/YY, as the upload instructions ask. */
const ddmmyy = (d) => [d.getDate(), d.getMonth() + 1, d.getFullYear() % 100].map((n) => String(n).padStart(2, '0')).join('/');

/** Writes a small CSV into the test's output folder and returns its path. */
function csv(name, lines) {
  const file = test.info().outputPath(name);
  fs.writeFileSync(file, lines.join('\r\n') + '\r\n');
  test.info().attachments.push({ name, path: file, contentType: 'text/csv' });
  return file;
}

/** Employee ID from Today's Attendance (it lists every employee for today). Admin must be signed in. */
async function employeeId(page) {
  const known = readState(S).employeeId;
  if (known) return known;
  const t = new TodaysAttendancePage(page);
  await t.open();
  const cells = await t.rowOf(NAME);
  const id = cells ? (cells[0] || '').trim() : '';
  if (id) saveState(S, { employeeId: id });
  return id;
}

const shown = (r) => `server ${r.status || 'no call'} "${r.serverMessage || ''}"; message on screen: "${r.toasts || 'none'}"; state ${r.state}`;

test.describe('Smoke › Attendance', () => {
  test.beforeAll(() => {
    test.skip(!hasAccount('EMPLOYEE'), 'Test-data issue: no Employee login for this server.');
    test.skip(!NAME, 'Test-data issue: the name of the Run-as employee is not known (My HRMNest logins, or <ENV>_EMPLOYEE_NAME in .env for .env logins).');
  });

  test('SMK-ATT-01 Employee checks in @smoke @attendance', async ({ page }) => {
    expected('Toast "Success – You have successfully checked in". State "Currently Active". CHECK-IN TIME shows the current time. History row STATUS Active.');
    await signIn(page, 'employee');
    const checkIn = new CheckInPage(page);
    await checkIn.open();

    if (await checkIn.state() === 'active') {
      failureType('Test-data issue', 'the employee was already checked in today (precondition "not checked in")');
      actual('Already "Currently Active" before the test.');
      expect(await checkIn.state(), 'precondition: not checked in').toBe('not-checked-in');
    }
    await expect(page.getByText('Not Checked In')).toBeVisible();          // Step 2

    const r = await checkIn.press(checkIn.checkInButton);                  // Step 3
    const time = await checkIn.boxValue('CHECK-IN TIME');
    const history = await checkIn.historyText();
    actual(`${shown(r)}; CHECK-IN TIME "${time}"; history: ${history.slice(0, 160)}`);

    if (/too early/i.test(r.serverMessage)) {
      saveState(S, { earlyRefusal: r.serverMessage });
      failureType('Test-data issue', `outside the employee's check-in window right now (${r.serverMessage}) — run ATT-01..04 inside the window, or use an employee whose window is open`);
    }
    expect(r.state, 'state after Check In').toBe('active');
    expect(r.toasts).toMatch(/successfully checked in/i);
    expect(history).toMatch(/Active/);
    saveState(S, { checkedInAt: Date.now() });
    test.info().annotations.push({ type: 'Created data', description: `Check-in today for ${NAME}` });
  });

  test('SMK-ATT-09 Check-in is refused before the allowed window @smoke @attendance @negative', async ({ page }) => {
    test.skip(!readState(S).earlyRefusal, 'Runs only when ATT-01 met the early-check-in block (employee\'s window starts later today).');
    expected('Refusal such as "Your shift starts at HH:MM. You can check in from HH:MM." shown to the employee. No check-in recorded.');
    await signIn(page, 'employee');
    const checkIn = new CheckInPage(page);
    await checkIn.open();
    const r = await checkIn.press(checkIn.checkInButton);
    await page.screenshot({ path: test.info().outputPath('att09-after-8s.png'), fullPage: true });
    test.info().attachments.push({ name: 'after 8 s', path: test.info().outputPath('att09-after-8s.png'), contentType: 'image/png' });
    actual(shown(r));
    expect(r.state, 'no check-in recorded').toBe('not-checked-in');
    expect(r.serverMessage).toMatch(/shift starts at .*check in from/i);
    if (!/shift starts|too early|check in from/i.test(r.toasts)) {
      failureType('Application defect (to confirm)', `the server refused the check-in ("${r.serverMessage}") but no message was shown to the employee (re-checked after 8 s, screenshot attached)`);
    }
    expect(r.toasts, 'refusal shown on screen').toMatch(/shift starts|too early|check in from/i);
  });

  test('SMK-ATT-02 Admin sees the check-in on Today\'s Attendance @smoke @attendance', async ({ page }) => {
    test.skip(!readState(S).checkedInAt, 'Needs the check-in from SMK-ATT-01.');
    expected(`Total Checked In ≥ 1; ${NAME}'s row shows the check-in time; Check out "-". (Employee ID mismatch on the same day is by design.)`);
    await signIn(page, 'admin');
    const t = new TodaysAttendancePage(page);
    await t.open();
    const total = await t.totalCheckedIn();
    const cells = await t.rowOf(NAME);
    actual(`Total Checked In : ${total}; row: ${cells ? cells.join(' · ') : 'not found'}`);
    expect(cells, `${NAME} listed`).not.toBeNull();
    saveState(S, { employeeId: (cells[0] || '').trim() });
    expect(total).toBeGreaterThanOrEqual(1);
    expect(cells.join(' ')).toMatch(/\d{1,2}:\d{2}/);
    expect((cells[3] || '').trim()).toMatch(/^-?$/);
  });

  test('SMK-ATT-03 Employee checks out @smoke @attendance', async ({ page }) => {
    const { checkedInAt } = readState(S);
    test.skip(!checkedInAt, 'Needs the check-in from SMK-ATT-01.');
    expected('Toast "Success – You have successfully checked out". CHECK-OUT TIME set. History row STATUS Completed.');
    const wait = 65_000 - (Date.now() - checkedInAt);
    if (wait > 0) await page.waitForTimeout(wait);
    await signIn(page, 'employee');
    const checkIn = new CheckInPage(page);
    await checkIn.open();
    const r = await checkIn.press(checkIn.checkOutButton);
    const time = await checkIn.boxValue('CHECK-OUT TIME');
    const history = await checkIn.historyText();
    actual(`${shown(r)}; CHECK-OUT TIME "${time}"; history: ${history.slice(0, 160)}`);
    expect(r.toasts).toMatch(/successfully checked out/i);
    expect(history).toMatch(/Completed/);
    saveState(S, { checkedOut: true });
  });

  test('SMK-ATT-04 The record is shown on Attendance Status @smoke @attendance', async ({ page }) => {
    test.skip(!readState(S).checkedOut, 'Needs the punches from SMK-ATT-01/03.');
    expected(`A row for today for ${NAME} with check-in and check-out times; Hours "Updating" for today.`);
    await signIn(page, 'admin');
    const status = new AttendanceStatusPage(page);
    await status.open();
    // "Today" is the branch's date, which can differ from this computer's (branch time zones are moved for shift tests)
    let rows = []; let used = today();
    for (const shift of [0, 1, -1]) {
      used = new Date(today().getTime() + shift * 86_400_000);
      if (shift) await status.open();
      rows = await status.filter(used, NAME);
      if (/\d{1,2}:\d{2}.*\d{1,2}:\d{2}/.test(rows.join(' '))) break;
    }
    actual(`Filter ${used.toDateString()} → rows: ${rows.join(' || ') || 'none'}`);
    expect(rows.length, 'a row for today').toBeGreaterThan(0);
    expect(rows[0]).toMatch(/\d{1,2}:\d{2}.*\d{1,2}:\d{2}/);
    if (!/Updating/i.test(rows[0])) test.info().annotations.push({ type: 'Note', description: `Hours is not "Updating": ${rows[0]}` });
  });

  test('SMK-ATT-05 Admin marks attendance by upload (today, D3) @smoke @attendance', async ({ page }) => {
    test.slow();
    expected('Toast "File Uploaded Successfully". Attendance Status for today shows the employee with 09:00 AM / 05:00 PM and Hours 08:00.');
    await signIn(page, 'admin');
    const id = await employeeId(page);
    await branchOfEmployee(page);   // the employee's own branch, read from their card when not known
    test.skip(!id, `Test-data issue: ${NAME} not found on Today's Attendance (Employee ID unknown).`);
    const file = await templateFile(page, 'att05-today.csv', { id, from: '09:00', to: '17:00' });
    const status = new AttendanceStatusPage(page);
    await status.open();
    const res = await status.upload({ date: today(), branch: BRANCH, file });
    await status.closeDialog();
    const rows = await status.filter(today(), NAME);
    actual(`Message "${res.toast || res.rowError || 'none'}" (${res.api}); Attendance Status: ${rows.join(' || ') || 'none'}`);
    test.info().annotations.push({ type: 'Created data', description: `Uploaded 09:00–17:00 today for ${NAME} (replaces today's punches)` });
    expect(res.toast).toMatch(/File Uploaded Successfully/i);
    expect(rows.join(' ')).toMatch(/09:00\s*AM/i);
    expect(rows.join(' ')).toMatch(/05:00\s*PM/i);
    if (!/08:00/.test(rows.join(' '))) test.info().annotations.push({ type: 'Note', description: 'Hours is not 08:00 (today may show Updating).' });
  });
});

test.describe('Smoke › Attendance › Bad uploads', () => {
  test.beforeAll(() => { test.skip(!NAME, 'Test-data issue: the name of the Run-as employee is not known (My HRMNest logins, or <ENV>_EMPLOYEE_NAME in .env for .env logins).'); });

  /**
   * The branch's OWN template (tester, 1-Dec-2026): its row for ${NAME} with today's date and the given times.
   * change: { headers: [...] } replaces the header names; { id: 'X' } replaces only the Employee ID — negative cases
   * change exactly one thing of a real row, nothing is made up.
   */
  async function templateFile(page, name, { id, from, to, change = {} }) {
    await branchOfEmployee(page);   // before Attendance Status opens (reading it opens the employee list)
    const status = new AttendanceStatusPage(page);
    await status.open();
    const tpl = await status.downloadTemplate({ date: today(), branch: BRANCH });
    const filled = fillAttendanceTemplate(tpl.text, { date: today(), name: NAME, id, from, to });
    let [head, row] = filled.csv.replace(/\r\n$/, '').split('\r\n');
    if (change.headers) head = change.headers.join(',');
    if (change.id) { const h = splitCsv(head); const r = splitCsv(row); const i = splitCsv(filled.csv.split('\r\n')[0]).findIndex((x) => /(employee\s*)?(id|code)\b/i.test(x)); r[i] = change.id; row = r.join(','); void h; }
    test.info().annotations.push({ type: 'Note', description: `Template "${tpl.name}": ${filled.row.id} ${filled.row.name}, ${from} → ${to}${Object.keys(change).length ? ` (changed: ${Object.keys(change).join(', ')})` : ''}` });
    return csv(name, [head, row]);
  }

  async function tryUpload(page, name, rows) {
    test.slow();   // US13 answers uploads slowly
    await signIn(page, 'admin');
    const id = await employeeId(page);
    await branchOfEmployee(page);   // the employee's own branch, read from their card when not known
    const made = await rows(id);
    const file = typeof made === 'string' ? made : csv(name, made);
    const status = new AttendanceStatusPage(page);
    await status.open();
    const res = await status.upload({ date: today(), branch: BRANCH, file });
    actual(`Toast "${res.toast || 'none'}"; dialog message "${res.rowError || 'none'}"; ${res.api}`);
    return `${res.toast} ${res.rowError}`;
  }

  test('SMK-ATT-06 Upload with wrong column headers is refused @smoke @attendance @negative', async ({ page }) => {
    expected('"Error — Column not contain required fields". Nothing imported.');
    const msg = await tryUpload(page, 'att06-bad-headers.csv', (id) => templateFile(page, 'att06-bad-headers.csv', { id, from: '09:00', to: '17:00', change: { headers: ['Day', 'Name', 'Code', 'In', 'Out'] } }));
    expect(msg).not.toMatch(/File Uploaded Successfully/i);
    expect(msg).toMatch(/Column not contain required fields/i);
  });

  test('SMK-ATT-07 Upload with an unknown Employee ID is refused @smoke @attendance @negative', async ({ page }) => {
    needsYes('SMK-ATT-07', 'uploads a row with a wrong Employee ID — US13 accepted it on 1-Dec-2026, which creates invalid attendance');
    expected('"Employee ID is wrong" (row error). No record created.');
    const msg = await tryUpload(page, 'att07-unknown-id.csv', (id) => templateFile(page, 'att07-unknown-id.csv', { id, from: '09:00', to: '17:00', change: { id: 'QAX999' } }));
    if (/File Uploaded Successfully/i.test(msg) && !/Employee ID is wrong/i.test(msg)) failureType('Application defect (to confirm)', 'a row with an unknown Employee ID was accepted');
    expect(msg).toMatch(/Employee ID is wrong/i);
  });

  test('SMK-ATT-08 Upload with check-out earlier than check-in is refused @smoke @attendance @negative', async ({ page }) => {
    needsYes('SMK-ATT-08', 'uploads a real row with Check-Out before Check-In — US13 accepted it on 1-Dec-2026, which creates invalid attendance');
    expected('"CheckOut is Less than CheckIn". No record changed.');
    const msg = await tryUpload(page, 'att08-out-before-in.csv', (id) => templateFile(page, 'att08-out-before-in.csv', { id, from: '17:00', to: '09:00' }));
    if (/File Uploaded Successfully/i.test(msg) && !/CheckOut is Less/i.test(msg)) failureType('Application defect (to confirm)', 'a row with Check-Out before Check-In was accepted');
    expect(msg).toMatch(/CheckOut is Less than CheckIn/i);
  });
});

