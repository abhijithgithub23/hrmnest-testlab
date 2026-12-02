// ------------------------------------------------------------------
// E2E — Attendance › Upload Attendance (ATT-P-03-M2) and its result windows
// (Upload Status M3, View Records M4, View Error Records M5, View Skipped Records M6):
// E2E-ATT-051 … 072. Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md,
// "# Part: Attendance and Shifts" (approved 29-Nov-2026). Manual: C05_Attendance. Added, not run.
// Who: your organisation's Admin ('admin'); rows only for the QA Run-as employee (except E2E-ATT-065, needs yes).
// Uploads REPLACE a day's punches (ATT-BR-032), so each case uses its own past weekday (pastWeekday(k)).
// US13 may answer POST /v4/upload with 504 from this computer → recorded as an environment issue.
// Optional .env: E2E_OTHER_BRANCH (a second branch with another time zone, E2E-ATT-067),
//   E2E_HOLIDAY_DATE (past QA-branch holiday, E2E-ATT-063), E2E_UNAPPROVED_DATE (past day with an
//   Unapproved record for the Run-as employee, E2E-ATT-064), E2E_EMPLOYEE_DOJ (the Run-as employee's joining date, E2E-ATT-057),
//   E2E_ATT_XLSX_FILE / E2E_ATT_XLS_FILE (paths of Excel-made files, E2E-ATT-055),
//   E2E_APPROVED_LEAVE_DATE (past day with an approved leave for the Run-as employee, E2E-ATT-063).
// ------------------------------------------------------------------
const fs = require('fs');
const {
  test, expect, expected, actual, failureType, signIn, seeTexts, tableHeaders, tableRows,
  needsYes, startToasts, toastTexts, dialog,
} = require('../../utils/sanity');
const { CheckInPage, TodaysAttendancePage, AttendanceStatusPage } = require('../../pages/AttendancePages');
const { LeaveStatusPage } = require('../../pages/LeavePages');
const { pickDate, addDays, isWeekday, listFormat } = require('../../utils/datePicker');
const { crossBranchMidnight, bulkAttendanceCsv } = require('../../utils/timeTravel');
const { employeeFact, envKey, needEmployee } = require('../../config/environments');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

/** The Run-as employee's name; skips the test as a test-data issue when it is missing. */
const NAME = () => needEmployee('NAME');
const BRANCH = employeeFact('BRANCH');
const HEADER = 'Date,Employee Name,Employee ID,Check-In,Check-Out';

const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const pad = (n) => String(n).padStart(2, '0');
const ddmmyy = (d) => [d.getDate(), d.getMonth() + 1, d.getFullYear() % 100].map(pad).join('/');
const isoDay = (s) => { const d = new Date(`${s}T00:00:00`); d.setHours(0, 0, 0, 0); return d; };

/** The k-th weekday before (today − 20): own day per case so uploads don't replace each other. */
function pastWeekday(k) {
  let d = addDays(today(), -20); let found = 0;
  for (;;) { if (isWeekday(d) && ++found === k) return d; d = addDays(d, -1); }
}

function dataValue(key, what) {
  const v = process.env[key] || '';
  test.skip(!v, `Test data: ${what} not set (${key} in .env).`);
  return v;
}

/** Writes a CSV into the test output, attaches it, returns the path. */
function csv(name, lines) {
  const file = test.info().outputPath(name);
  fs.writeFileSync(file, lines.join('\r\n') + '\r\n');
  test.info().attachments.push({ name, path: file, contentType: 'text/csv' });
  return file;
}

/** the Run-as employee's Employee ID (Today's Attendance; admin signed in). */
async function employeeId(page) {
  const t = new TodaysAttendancePage(page); await t.open();
  const id = (((await t.rowOf(NAME())) || [])[0] || '').trim();
  test.skip(!id, `Test data: ${NAME()} not found on Today's Attendance.`);
  return id;
}

/** Uploads a file for a date on a branch; returns the page-object result + panel text. */
async function upload(page, file, date, branch = BRANCH) {
  test.skip(!branch, 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
  const s = new AttendanceStatusPage(page); await s.open();
  const r = await s.upload({ date, branch, file });
  if (r.status === 504) {
    failureType('Environment issue', 'POST /v4/upload 504 Gateway Time-out from this computer');
    expect(r.status, 'upload reached the server').not.toBe(504);
  }
  test.info().annotations.push({ type: 'Created data', description: `Attendance upload (${listFormat(date)}, ${branch})` });
  const panel = (await page.locator('[role=dialog]').last().innerText().catch(() => '')).replace(/\s+/g, ' ');
  return { ...r, panel };
}

/** Opens a result list from the Upload Status panel ("View Records" …) and returns { headers, rows, text }. */
async function viewList(page, button) {
  await page.getByRole('button', { name: new RegExp(`^\\s*${button}\\s*$`, 'i') }).last().click();
  await pause(page, 2500);
  const box = page.locator('[role=dialog]').last();
  const headers = await box.locator('thead th, [role=columnheader]').allInnerTexts().catch(() => []);
  const rows = await box.locator('tbody tr').evaluateAll((rs) => rs.map((r) => r.innerText.replace(/\s+/g, ' ').trim())).catch(() => []);
  return { headers: headers.map((h) => h.trim()), rows, text: (await box.innerText().catch(() => '')).replace(/\s+/g, ' ') };
}

/** NAME's Attendance Status rows for one day. */
async function statusOf(page, day) {
  const s = new AttendanceStatusPage(page); await s.open();
  return (await s.filter(day, NAME()).catch(() => [])).join(' || ');
}

/** Opens the Upload Attendance dialog without uploading. */
async function openUploadDialog(page) {
  const s = new AttendanceStatusPage(page); await s.open();
  await s.uploadButton.click();
  const d = page.locator('[role="dialog"]').filter({ hasText: 'Upload Attendance' }).last();
  await expect(d.getByText('Branch*')).toBeVisible({ timeout: 120_000 });
  return d;
}

test.describe('E2E › Attendance › Upload Attendance (ATT-P-03-M2)', () => {
  test.slow();

  test('E2E-ATT-051 Upload dialog layout, instructions and file types @e2e @attendance @prod-safe', async ({ page }) => {
    expected('Branch* ("Select"; all branches), Start Date*, End Date* (dates after today disabled), Download Attendance Template, Instructions (".xls/.xlsx/.csv only", case-sensitive headers Date · Employee Name · Employee ID · Check-In · Check-Out, DD/MM/YY, "The Employee Name and Employee ID should be valid", HH:MM:SS 24-hour), Upload File offering only .csv, .xlsx, .xls.');
    await signIn(page, 'admin');
    const d = await openUploadDialog(page);                               // 1. open
    const text = (await d.innerText()).replace(/\s+/g, ' ');              // 2. fields + instructions
    await d.getByRole('combobox').first().click(); await pause(page, 1000);   // 3. Branch*
    const branches = await page.locator('[cmdk-item], [role=option]').allInnerTexts();
    await page.keyboard.press('Escape');
    await d.getByRole('button', { name: /Pick a Date/ }).first().click();   // 4. date pickers
    const tomorrow = addDays(today(), 1);
    const futureDisabled = await page.locator('[role=dialog]').last().locator(`button[aria-label*="${tomorrow.getDate()}"]`).first().isDisabled().catch(() => null);
    await page.keyboard.press('Escape');
    const accept = await d.locator('input[type=file]').getAttribute('accept').catch(() => '');   // 5. file filter
    actual(`Dialog: ${text.slice(0, 500)}; branches ${branches.length}; tomorrow disabled ${futureDisabled}; accept "${accept}".`);
    for (const t of ['Branch*', 'Start Date*', 'End Date*', 'Download Attendance Template', 'Upload File', 'Date', 'Employee Name', 'Employee ID', 'Check-In', 'Check-Out', 'DD/MM/YY', 'The Employee Name and Employee ID should be valid', 'HH:MM:SS']) expect(text).toContain(t);
    expect(text).toMatch(/\.xls.*\.xlsx.*\.csv|\.csv.*\.xlsx.*\.xls/i);
    expect(branches.length, 'all branches offered').toBeGreaterThan(0);
    expect(futureDisabled, 'dates after today disabled').not.toBe(false);
    expect((accept || '').replace(/\s/g, '').split(',').sort()).toEqual(['.csv', '.xls', '.xlsx']);
  });

  test('E2E-ATT-052 Upload a valid CSV for the QA employee @e2e @attendance', async ({ page }) => {
    expected('File sent at once (no extra button); "File Uploaded Successfully"; Upload Status panel with Records Added = row count. Attendance Status shows the pairs with exact seconds (hours e.g. 09:30); today\'s pair on Today\'s Attendance; Web Check-In open session replaced.');
    await signIn(page, 'admin');
    const id = await employeeId(page);
    const d1 = pastWeekday(1); const d2 = pastWeekday(2);
    const file = csv('att052.csv', [HEADER,
      `${ddmmyy(d1)},${NAME()},${id},09:30:00,19:00:00`, `${ddmmyy(d2)},${NAME()},${id},09:30:00,19:00:00`, `${ddmmyy(today())},${NAME()},${id},09:30:00,19:00:00`]);
    const r = await upload(page, file, d2);                               // 1–2. Upload File → toast + panel
    const s1 = await statusOf(page, d1);                                  // 3. Attendance Status
    const t = new TodaysAttendancePage(page); await t.open();             // 4. Today's
    const row = ((await t.rowOf(NAME())) || []).join(' · ');
    actual(`Toast "${r.toast}"; panel ${r.panel.slice(0, 200)}; Status ${listFormat(d1)}: ${s1}; Today's: ${row}.`);
    expect(r.toast).toMatch(/File Uploaded Successfully/i);
    expect(r.panel).toMatch(/Records Added\D*3|3\D*Records Added/i);
    expect(s1).toMatch(/09:30\s*AM/i);
    expect(s1).toMatch(/09:30\b/);
    expect(row).toMatch(/09:30\s*AM/i);
  });

  test('E2E-ATT-053 Download template: enabled only after Branch + dates; field order @e2e @attendance @negative', async ({ page }) => {
    needsYes('E2E-ATT-053', 'file download (Attendance template, saved in the test output folder)');
    expected('Step 1: nothing happens, no explanation. Step 2: intended Branch kept (currently resets to "Select", OI-628). Step 4: file downloads. Step 5: byte-identical file.');
    test.skip(!BRANCH, 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await signIn(page, 'admin');
    let d = await openUploadDialog(page);
    const dl = d.getByRole('button', { name: /Download Attendance Template/i }).or(d.getByText(/Download Attendance Template/i)).first();
    const m = await startToasts(page);
    const ev = page.waitForEvent('download', { timeout: 5000 }).then(() => 'downloaded').catch(() => 'nothing');
    await dl.click().catch(() => {});                                     // 1. nothing set
    const none = await ev;
    const msg1 = await toastTexts(page, m, 3000);
    await d.getByRole('combobox').first().click();                        // 2. Branch then Start Date
    await page.locator('[cmdk-item]').filter({ hasText: new RegExp(`^\\s*${BRANCH}\\s*$`) }).first().click();
    const day = pastWeekday(3);
    await pickDate(page, d.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).nth(0), day);
    const branchKept = (await d.getByRole('combobox').first().innerText()).trim();
    await page.keyboard.press('Escape'); await page.reload({ waitUntil: 'domcontentloaded' });   // 3. reset; dates then Branch
    d = await openUploadDialog(page);
    await pickDate(page, d.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).nth(0), day);
    await pickDate(page, d.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).nth(1), day);
    await d.getByRole('combobox').first().click();
    await page.locator('[cmdk-item]').filter({ hasText: new RegExp(`^\\s*${BRANCH}\\s*$`) }).first().click();
    const get = async () => { const [x] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), d.getByText(/Download Attendance Template/i).first().click()]); const p = test.info().outputPath(`tpl-${Date.now()}-${x.suggestedFilename()}`); await x.saveAs(p); return fs.readFileSync(p); };
    const f1 = await get();                                               // 4. download
    const f2 = await get();                                               // 5. again
    actual(`Step 1: ${none}, message "${msg1}"; Branch after Start Date "${branchKept}" (OI-628); file ${f1.length} bytes, second ${f2.length} bytes, identical ${f1.equals(f2)}.`);
    expect(none, 'nothing downloads').toBe('nothing');
    expect(msg1, 'nothing happens, no explanation').toBe('');
    if (/^Select$/.test(branchKept)) failureType('Known defect', 'OI-628 still present (Branch resets to "Select")');
    expect(f1.length, 'file downloads').toBeGreaterThan(0);
    expect(f1.equals(f2), 'byte-identical').toBe(true);
    expect(branchKept, 'Branch kept').toContain(BRANCH);
  });

  test('E2E-ATT-054 Template content matches the instructions @e2e @attendance @negative', async ({ page }) => {
    needsYes('E2E-ATT-054', 'file download (Attendance template)');
    expected('Rows = every branch employee × every date, Check-In/Check-Out blank; pre-joining dates and disabled employees excluded. Intended: headers "Check-In / Check-Out", DD/MM/YY, plain IDs, single-spaced names. Currently: "Check In / Check Out", DD/MM/YYYY, "Id:020", double spaces (E2-ATT-03) — record.');
    test.skip(!BRANCH, 'Test data: <ENV>_EMPLOYEE_BRANCH missing in .env.');
    await signIn(page, 'admin');
    const d = await openUploadDialog(page);
    const a = pastWeekday(5); const b = addDays(a, 2);
    await pickDate(page, d.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).nth(0), a);
    await pickDate(page, d.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).nth(1), b);
    await d.getByRole('combobox').first().click();
    await page.locator('[cmdk-item]').filter({ hasText: new RegExp(`^\\s*${BRANCH}\\s*$`) }).first().click();
    const [x] = await Promise.all([page.waitForEvent('download', { timeout: 120_000 }), d.getByText(/Download Attendance Template/i).first().click()]);
    const p = test.info().outputPath(x.suggestedFilename()); await x.saveAs(p);
    const raw = fs.readFileSync(p);                                       // 1. open the file
    const text = /\.csv$/i.test(p) ? raw.toString('utf8') : raw.toString('latin1').replace(/[^\x20-\x7e\n]/g, ' ');
    actual(`File ${x.suggestedFilename()} (${raw.length} bytes); start: ${text.slice(0, 300).replace(/\s+/g, ' ')}.`);
    const bad = [];
    if (/Check In|Check Out/.test(text)) bad.push('"Check In / Check Out" headers');
    if (/\d{2}\/\d{2}\/\d{4}/.test(text)) bad.push('DD/MM/YYYY');
    if (/Id:\d+/.test(text)) bad.push('"Id:" IDs');
    if (/\w {2,}\w/.test(text)) bad.push('double spaces');
    if (bad.length) failureType('Known defect', `E2-ATT-03 still present (${bad.join(', ')})`);
    expect(text, 'employee rows present').toContain(NAME().split(' ')[0]);
    expect(bad, 'template follows the instructions').toEqual([]);
  });

  test('E2E-ATT-055 .xlsx and .xls files are accepted @e2e @attendance', async ({ page }) => {
    expected('Both processed: "File Uploaded Successfully", records added. Currently generated .xlsx refused with "Error — Column not contain required fields" (E2-ATT-07) — record.');
    const XLSX = dataValue('E2E_ATT_XLSX_FILE', 'path of a valid .xlsx made in Excel with a Run-as employee row (header row 1, DD/MM/YY)');
    const XLS = dataValue('E2E_ATT_XLS_FILE', 'path of a valid .xls with a Run-as employee row on another date');
    await signIn(page, 'admin');
    const a = await upload(page, XLSX, pastWeekday(6));                    // 1. .xlsx
    const b = await upload(page, XLS, pastWeekday(7));                     // 2. .xls
    actual(`.xlsx: "${a.toast} ${a.rowError}"; .xls: "${b.toast} ${b.rowError}".`);
    if (/Column not contain required fields/i.test(a.toast)) failureType('Known defect', 'E2-ATT-07 still present (.xlsx refused)');
    expect(a.toast).toMatch(/File Uploaded Successfully/i);
    expect(b.toast).toMatch(/File Uploaded Successfully/i);
  });

  test('E2E-ATT-056 Row-level errors (1): Employee ID, blank punch, time format @e2e @attendance @negative', async ({ page }) => {
    expected('Error count 3; reasons "Employee ID is wrong", "CheckIn or Checkout field required", "Check in is not defined or has a formatting error."; none stored.');
    await signIn(page, 'admin');
    const id = await employeeId(page); const d = pastWeekday(8);
    const file = csv('att056.csv', [HEADER, `${ddmmyy(d)},${NAME()},QA999,09:00:00,17:00:00`, `${ddmmyy(d)},${NAME()},${id},09:00:00,`, `${ddmmyy(d)},${NAME()},${id},9am,17:00:00`]);
    const r = await upload(page, file, d);                                // 1. upload
    const errs = await viewList(page, 'View Error Records');              // 2. View Error Records
    const st = await statusOf(page, d);
    actual(`Toast "${r.toast}"; panel ${r.panel.slice(0, 160)}; errors: ${errs.rows.join(' || ')}; Status ${listFormat(d)}: ${st || 'none'}.`);
    expect(errs.rows.length, 'error count 3').toBe(3);
    for (const t of ['Employee ID is wrong', 'CheckIn or Checkout field required', 'Check in is not defined or has a formatting error.']) expect(errs.text).toContain(t);
    expect(st, 'none stored').not.toMatch(/09:00\s*AM/i);
  });

  test('E2E-ATT-057 Row-level errors (2): joining date, order, date, shifted row @e2e @attendance @negative', async ({ page }) => {
    expected('Reasons: "Check-in and check-out times must be on or after the employee\'s joining date." (or older "Time is greater than employee Date of Joining"), "CheckOut is Less than CheckIn", "Invalid date", "Not have required Fields".');
    const doj = isoDay(dataValue('E2E_EMPLOYEE_DOJ', `${NAME()}'s date of joining (YYYY-MM-DD)`));
    await signIn(page, 'admin');
    const id = await employeeId(page); const d = pastWeekday(9);
    const file = csv('att057.csv', [HEADER,
      `${ddmmyy(addDays(doj, -3))},${NAME()},${id},09:00:00,17:00:00`,
      `${ddmmyy(d)},${NAME()},${id},09:00:00,08:00:00`,
      `31/02/26,${NAME()},${id},09:00:00,17:00:00`,
      `,${ddmmyy(d)},${NAME()},${id},09:00:00,17:00:00`]);
    await upload(page, file, d);                                          // 1. upload
    const errs = await viewList(page, 'View Error Records');              // 2. reasons
    actual(`Errors: ${errs.rows.join(' || ')}.`);
    expect(errs.text).toMatch(/must be on or after the employee's joining date|Time is greater than employee Date of Joining/);
    for (const t of ['CheckOut is Less than CheckIn', 'Invalid date', 'Not have required Fields']) expect(errs.text).toContain(t);
  });

  test('E2E-ATT-058 File-level error: headers not in row 1 @e2e @attendance @negative', async ({ page }) => {
    expected('Toast "Error — Column not contain required fields"; nothing stored; no panel counts.');
    await signIn(page, 'admin');
    const id = await employeeId(page); const d = pastWeekday(10);
    const file = csv('att058.csv', [',,,,', HEADER, `${ddmmyy(d)},${NAME()},${id},09:00:00,17:00:00`]);
    const r = await upload(page, file, d);                                // 1. upload
    const st = await statusOf(page, d);
    actual(`Toast "${r.toast}"; panel ${r.panel.slice(0, 160)}; Status ${st || 'none'}.`);
    expect(`${r.toast} ${r.rowError}`).toMatch(/Column not contain required fields/i);
    expect(r.panel).not.toMatch(/Records Added/i);
    expect(st).not.toMatch(/09:00\s*AM/i);
  });

  test('E2E-ATT-059 Lenient parsing and out-of-range hour @e2e @attendance', async ({ page }) => {
    expected('9:00:00 accepted; lower-case header accepted; 25:00:00 row dropped — record whether any message appears (currently none).');
    await signIn(page, 'admin');
    const id = await employeeId(page); const a = pastWeekday(11); const b = pastWeekday(12);
    const file = csv('att059.csv', ['Date,Employee name,Employee ID,Check-In,Check-Out', `${ddmmyy(a)},${NAME()},${id},9:00:00,17:00:00`, `${ddmmyy(b)},${NAME()},${id},25:00:00,26:00:00`]);
    const r = await upload(page, file, a);                                // 1. upload
    const sa = await statusOf(page, a); const sb = await statusOf(page, b);   // 2. panel + Status
    actual(`Toast "${r.toast}"; panel ${r.panel.slice(0, 200)}; ${listFormat(a)}: ${sa}; ${listFormat(b)}: ${sb} (message for 25:00:00 recorded above).`);
    expect(r.toast).toMatch(/File Uploaded Successfully/i);
    expect(sa, '9:00:00 accepted').toMatch(/09:00\s*AM/i);
    expect(sb, '25:00:00 dropped').not.toMatch(/01:00\s*AM/i);
  });

  test('E2E-ATT-060 Skipped rows: existing record and duplicate row @e2e @attendance', async ({ page }) => {
    expected('D skipped (record exists), E first row stored, repeat skipped; D unchanged.');
    await signIn(page, 'admin');
    const id = await employeeId(page); const D = pastWeekday(13); const E = pastWeekday(14);
    await upload(page, csv('att060-pre.csv', [HEADER, `${ddmmyy(D)},${NAME()},${id},08:00:00,16:00:00`]), D);   // precondition: D has a record
    const before = await statusOf(page, D);
    const r = await upload(page, csv('att060.csv', [HEADER, `${ddmmyy(D)},${NAME()},${id},10:00:00,12:00:00`, `${ddmmyy(E)},${NAME()},${id},09:00:00,17:00:00`, `${ddmmyy(E)},${NAME()},${id},09:00:00,17:00:00`]), E);   // 1.
    const skipped = await viewList(page, 'View Skipped Records');         // 2.
    const sd = await statusOf(page, D); const se = await statusOf(page, E);   // 3.
    actual(`Panel ${r.panel.slice(0, 200)}; skipped: ${skipped.rows.join(' || ')}; D before ${before}, after ${sd}; E ${se}.`);
    expect(skipped.rows.length, 'D + repeated E skipped').toBe(2);
    expect(sd, 'D unchanged').toBe(before);
    expect(se).toMatch(/09:00\s*AM/i);
  });

  test('E2E-ATT-061 Two different pairs for the same employee and date @e2e @attendance', async ({ page }) => {
    expected('Intended: both pairs kept, Hours 08:00. Currently only the last pair kept (E2-ATT-04) — record.');
    await signIn(page, 'admin');
    const id = await employeeId(page); const F = pastWeekday(15);
    await upload(page, csv('att061.csv', [HEADER, `${ddmmyy(F)},${NAME()},${id},09:00:00,12:00:00`, `${ddmmyy(F)},${NAME()},${id},13:00:00,18:00:00`]), F);   // 1.
    const st = await statusOf(page, F);                                   // 2.
    actual(`Status ${listFormat(F)}: ${st}.`);
    if (/05:00\s*$|05:00 /.test(st) && !/08:00/.test(st)) failureType('Known defect', 'E2-ATT-04 still present (only the last pair kept)');
    expect(st).toMatch(/09:00\s*AM/i);
    expect(st, 'Hours 08:00').toMatch(/\b08:00\b/);
  });

  test('E2E-ATT-062 Upload replaces the whole day\'s punches (self punches discarded) @e2e @attendance', async ({ page }) => {
    expected('Day = only the uploaded pair; earlier self punches discarded (OI-611).');
    await signIn(page, 'employee');
    const ci = new CheckInPage(page); await ci.open();
    test.skip(!/Completed/.test(await ci.historyText()), `Test data: ${NAME()} has no self session today.`);
    test.skip(await ci.state() === 'active', `Test data: ${NAME()} has an open session.`);
    await signIn(page, 'admin');
    const id = await employeeId(page);
    await upload(page, csv('att062.csv', [HEADER, `${ddmmyy(today())},${NAME()},${id},10:00:00,18:00:00`]), today());   // 1.
    const t = new TodaysAttendancePage(page); await t.open();             // 2. Today's + Web Check-In
    const row = ((await t.rowOf(NAME())) || []).join(' · ');
    await signIn(page, 'employee');
    const c2 = new CheckInPage(page); await c2.open();
    const hist = await c2.historyText();
    const sessions = (hist.match(/Completed/g) || []).length;
    actual(`Today's: ${row}; Web Check-In history ${hist.slice(0, 200)} (${sessions} sessions).`);
    expect(row).toMatch(/10:00\s*AM/i);
    expect(row, 'no "+N" (single pair)').not.toMatch(/\+\s*\d/);
    expect(sessions, 'only the uploaded pair').toBe(1);
  });

  test('E2E-ATT-063 Punches on holiday / weekend / approved-leave day @e2e @attendance', async ({ page }) => {
    expected('Punches stored as worked; the holiday, weekend and leave remain unchanged.');
    const hol = isoDay(dataValue('E2E_HOLIDAY_DATE', 'a past company holiday of the QA branch (YYYY-MM-DD)'));
    const leaveDay = isoDay(dataValue('E2E_APPROVED_LEAVE_DATE', `a past day with an approved leave for ${NAME()} (YYYY-MM-DD)`));
    let wk = addDays(today(), -14); while (wk.getDay() !== 0) wk = addDays(wk, 1);
    await signIn(page, 'admin');
    const id = await employeeId(page);
    const out = [];
    for (const [k, d] of [['holiday', hol], ['weekend', wk], ['leave', leaveDay]]) {   // 1. a pair per day
      await upload(page, csv(`att063-${k}.csv`, [HEADER, `${ddmmyy(d)},${NAME()},${id},09:00:00,11:00:00`]), d);
      out.push(`${k} ${listFormat(d)}: ${await statusOf(page, d)}`);      // 2. filter
    }
    const ls = new LeaveStatusPage(page); await ls.open(); await ls.switchToAdmin.click(); await pause(page, 2000);   // 3. leave data
    await ls.search.fill(NAME()); await ls.search.press('Enter'); await pause(page, 2500);
    const leaveRow = (await tableRows(page)).find((r) => r.includes(listFormat(leaveDay))) || '';
    actual(`${out.join(' || ')}; leave row: ${leaveRow || 'not found'}.`);
    expect(leaveRow, 'leave unchanged (still approved)').toMatch(/Approved/i);
    expect(out.join(' '), 'punches stored').toMatch(/09:00\s*AM/i);
  });

  test('E2E-ATT-064 Uploaded punches clear an existing Unapproved record @e2e @attendance', async ({ page }) => {
    needsYes('E2E-ATT-064', 'branch time-zone move (midnight) — the nightly run must pass after the upload');
    test.skip(envKey !== 'us13', 'US13 only: case runs on US13.');
    expected('Intended: day no longer Unapproved. Currently not cleared (E2-ATT-08, OI-632) — record.');
    test.setTimeout(60 * 60_000);
    const day = isoDay(dataValue('E2E_UNAPPROVED_DATE', `a past day with an Unapproved record for ${NAME()} (YYYY-MM-DD)`));
    const unapproved = async () => {
      const ls = new LeaveStatusPage(page); await ls.open(); await ls.switchToAdmin.click(); await pause(page, 2000);
      await page.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
      await ls.search.fill(NAME()); await ls.search.press('Enter'); await pause(page, 2500);
      return (await tableRows(page)).filter((r) => /Unapproved/.test(r) && r.includes(listFormat(day)));
    };
    const { result } = await crossBranchMidnight(page, {
      branch: BRANCH, signInAdmin: () => signIn(page, 'admin'),
      before: async () => { await signIn(page, 'admin'); const id = await employeeId(page); await upload(page, csv('att064.csv', [HEADER, `${ddmmyy(day)},${NAME()},${id},09:00:00,17:00:00`]), day); },   // 1.
      check: async () => { await signIn(page, 'admin'); return { un: await unapproved() }; },   // 2.
      minutes: 5,
    });
    actual(`Unapproved rows for ${listFormat(day)} after the nightly run: ${result ? result.un.join(' || ') || 'none' : 'not read'}.`);
    if (result && result.un.length) failureType('Known defect', 'E2-ATT-08 / OI-632 still present (Unapproved not cleared)');
    expect(result && result.un, 'day no longer Unapproved').toEqual([]);
  });

  test('E2E-ATT-065 Large files finish with a result @e2e @attendance', async ({ page }) => {
    needsYes('E2E-ATT-065', 'bulk rows touching non-QA employees (~2,400 and ~5,900 rows)');
    expected('Each returns a result (toast + panel); no hang; no "Something went wrong". Currently never returns (E2-ATT-06) — record.');
    test.setTimeout(20 * 60_000);
    await signIn(page, 'admin');
    const t = new TodaysAttendancePage(page); await t.open();
    const emps = (await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())))).filter((c) => c[0] && c[1]).map((c) => ({ id: c[0], name: c[1] }));
    test.skip(!emps.length, 'Test data: no employees listed on Today\'s Attendance.');
    const res = [];
    for (const n of [2400, 5900]) {                                       // 1. each file
      const { file } = bulkAttendanceCsv(test.info().outputPath(`att065-${n}.csv`), emps, n);
      const start = Date.now();
      const r = await upload(page, file, addDays(today(), -2)).catch((e) => ({ toast: `no result (${String(e.message).split('\n')[0]})`, panel: '' }));   // 2. wait ≤ 5 min
      res.push(`${n} rows: "${r.toast}" after ${Math.round((Date.now() - start) / 1000)} s; panel ${String(r.panel).slice(0, 80)}`);
    }
    actual(res.join(' || '));
    if (res.some((x) => /no result/.test(x))) failureType('Known defect', 'E2-ATT-06 still present (large upload never returns)');
    for (const x of res) { expect(x).toMatch(/Uploaded|Error/i); expect(x).not.toMatch(/Something went wrong/i); }
  });

  test('E2E-ATT-066 Valid Employee ID with a wrong Employee Name @e2e @attendance @negative', async ({ page }) => {
    expected('Intended: rejected (both must be valid) and listed with a reason. Currently stored against the ID, overwriting her valid row (E2-ATT-05) — record.');
    await signIn(page, 'admin');
    const id = await employeeId(page); const d = pastWeekday(16);
    await upload(page, csv('att066.csv', [HEADER, `${ddmmyy(d)},QA Auto Wrong,${id},09:00:00,17:00:00`]), d);   // 1.
    const errs = await viewList(page, 'View Error Records');              // 2.
    const st = await statusOf(page, d);
    actual(`Errors: ${errs.rows.join(' || ') || 'none'}; Status ${listFormat(d)}: ${st || 'none'}.`);
    if (/09:00\s*AM/i.test(st)) failureType('Known defect', 'E2-ATT-05 still present (row stored against the ID)');
    expect(errs.rows.join(' '), 'rejected with a reason').toMatch(/QA Auto Wrong/);
    expect(st).not.toMatch(/09:00\s*AM/i);
  });

  test('E2E-ATT-067 Time conversion uses the employee\'s branch, not the dialog branch @e2e @attendance', async ({ page }) => {
    expected('Times converted by her own branch\'s zone (OI-633).');
    const OTHER = dataValue('E2E_OTHER_BRANCH', 'a second branch whose time zone differs from the QA branch');
    await signIn(page, 'admin');
    const id = await employeeId(page); const d = pastWeekday(17);
    await upload(page, csv('att067.csv', [HEADER, `${ddmmyy(d)},${NAME()},${id},09:00:00,17:00:00`]), d, OTHER);   // 1–2. other branch in the dialog
    const st = await statusOf(page, d);                                   // 3.
    actual(`Dialog branch ${OTHER}; Status ${listFormat(d)}: ${st} (OI-633).`);
    expect(st, 'shown in her own branch clock as uploaded').toMatch(/09:00\s*AM.*05:00\s*PM/i);
  });

  test('E2E-ATT-068 Today-dated rows are accepted consistently @e2e @attendance', async ({ page }) => {
    expected('Row stored (not skipped) and applied to today (OI-629).');
    await signIn(page, 'employee');
    const ci = new CheckInPage(page); await ci.open();
    test.skip(await ci.state() === 'active', `Test data: ${NAME()} has an open session.`);
    await signIn(page, 'admin');
    const id = await employeeId(page);
    const r = await upload(page, csv('att068.csv', [HEADER, `${ddmmyy(today())},${NAME()},${id},08:15:00,08:45:00`]), today());   // 1.
    const t = new TodaysAttendancePage(page); await t.open();             // 2. panel + Today's
    const row = ((await t.rowOf(NAME())) || []).join(' · ');
    actual(`Panel ${r.panel.slice(0, 200)}; Today's ${row}.`);
    expect(r.panel).not.toMatch(/Skipped\D*1\b/i);
    expect(row).toMatch(/08:15\s*AM/i);
  });
});

test.describe('E2E › Attendance › Upload result windows (ATT-P-03-M3 … M6)', () => {
  test.slow();

  /** One mixed upload (2 good, 1 bad, 1 skipped) shared by 069–072 within a test. */
  async function mixedUpload(page, k) {
    await signIn(page, 'admin');
    const id = await employeeId(page); const g1 = pastWeekday(k); const g2 = pastWeekday(k + 1);
    await upload(page, csv(`mix-pre-${k}.csv`, [HEADER, `${ddmmyy(g2)},${NAME()},${id},08:00:00,16:00:00`]), g2);   // existing record → skipped
    const file = [HEADER, `${ddmmyy(g1)},${NAME()},${id},09:00:00,17:00:00`, `${ddmmyy(g2)},${NAME()},${id},10:00:00,12:00:00`, `${ddmmyy(g1)},${NAME()},QA999,09:00:00,17:00:00`, `${ddmmyy(pastWeekday(k + 2))},${NAME()},${id},09:00:00,17:00:00`];
    const r = await upload(page, csv(`mix-${k}.csv`, file), g1);
    return { r, rows: file.slice(1), id };
  }

  test('E2E-ATT-069 Upload Status panel: counts, buttons, Close @e2e @attendance', async ({ page }) => {
    expected('Title "Upload Status" with toast "File Uploaded Successfully"; donut with Records Added / errors / skipped counts matching the file; View Records, View Error Records, View Skipped Records open their lists; Close closes the panel (intended; currently overlay blocks it, E2-ATT-09).');
    const { r } = await mixedUpload(page, 20);                            // 1. upload
    const panelBox = page.locator('[role=dialog]').filter({ hasText: 'Upload Status' }).last();   // 2. panel
    const panel = (await panelBox.innerText().catch(() => '')).replace(/\s+/g, ' ');
    const opened = [];
    for (const b of ['View Records', 'View Error Records', 'View Skipped Records']) {   // 3. each View button
      const l = await viewList(page, b); opened.push(`${b}: ${l.rows.length}`);
      await page.keyboard.press('Escape'); await page.waitForTimeout(800);
    }
    await page.getByRole('button', { name: /^\s*Close\s*$/ }).last().click({ timeout: 10_000 }).catch(() => {});   // 4. Close
    await pause(page, 1500);
    const closed = !(await page.locator('[role=dialog]').filter({ hasText: 'Upload Status' }).isVisible().catch(() => false));
    actual(`Toast "${r.toast}"; panel ${panel.slice(0, 250)}; lists ${opened.join(', ')}; closed ${closed}.`);
    expect(r.toast).toMatch(/File Uploaded Successfully/i);
    expect(panel).toContain('Upload Status');
    expect(opened.join(' '), 'Records 2 · Errors 1 · Skipped 1').toMatch(/View Records: 2.*View Error Records: 1.*View Skipped Records: 1/);
    if (!closed) failureType('Known defect', 'E2-ATT-09 still present (overlay blocks Close)');
    expect(closed, 'Close closes the panel').toBe(true);
  });

  test('E2E-ATT-070 View Records lists exactly the stored rows @e2e @attendance', async ({ page }) => {
    expected('Columns Date, Employee Name, Employee ID, Check In, Check Out; only stored rows, each once; bad rows absent (3.7.12 showed bad rows twice).');
    await mixedUpload(page, 24);
    const l = await viewList(page, 'View Records');                       // 1–2.
    actual(`Columns ${l.headers.join(' | ')}; rows ${l.rows.join(' || ')}.`);
    for (const h of ['Date', 'Employee Name', 'Employee ID', 'Check In', 'Check Out']) expect(l.headers.join('|')).toContain(h);
    expect(l.rows.length, 'only stored rows, once').toBe(2);
    expect(l.rows.join(' '), 'bad rows absent').not.toContain('QA999');
  });

  test('E2E-ATT-071 View Error Records lists every rejected row with its reason; fix and re-upload @e2e @attendance', async ({ page }) => {
    expected('Columns Date, Employee Name, Employee ID, Check In, Check Out, Reason; one row per rejected row with ATT-MSG-011…018 text. After fixing, rows are added (not errors).');
    const { id } = await mixedUpload(page, 28);
    const l = await viewList(page, 'View Error Records');                 // 1.
    await page.keyboard.press('Escape');
    const fixedDay = pastWeekday(31);
    const r = await upload(page, csv('att071-fixed.csv', [HEADER, `${ddmmyy(fixedDay)},${NAME()},${id},09:00:00,17:00:00`]), fixedDay);   // 2–3. fixed row re-uploaded
    const added = await viewList(page, 'View Records');
    actual(`Error columns ${l.headers.join(' | ')}; errors ${l.rows.join(' || ')}; after fix: ${added.rows.join(' || ')} (panel ${r.panel.slice(0, 120)}).`);
    for (const h of ['Date', 'Employee Name', 'Employee ID', 'Check In', 'Check Out', 'Reason']) expect(l.headers.join('|')).toContain(h);
    expect(l.text).toContain('Employee ID is wrong');
    expect(added.rows.length, 'fixed row added').toBe(1);
  });

  test('E2E-ATT-072 View Skipped Records lists existing-record and duplicate rows @e2e @attendance', async ({ page }) => {
    expected('Heading shown; both skipped rows listed; existing records unchanged. Record columns and close control (OI-626).');
    await signIn(page, 'admin');
    const id = await employeeId(page); const D = pastWeekday(33); const E = pastWeekday(34);
    await upload(page, csv('att072-pre.csv', [HEADER, `${ddmmyy(D)},${NAME()},${id},08:00:00,16:00:00`]), D);
    const before = await statusOf(page, D);
    await upload(page, csv('att072.csv', [HEADER, `${ddmmyy(D)},${NAME()},${id},10:00:00,12:00:00`, `${ddmmyy(E)},${NAME()},${id},09:00:00,17:00:00`, `${ddmmyy(E)},${NAME()},${id},09:00:00,17:00:00`]), E);
    const l = await viewList(page, 'View Skipped Records');               // 1.
    const closeCtl = await page.locator('[role=dialog]').last().getByRole('button').allInnerTexts();   // 2. columns + close
    const after = await statusOf(page, D);
    actual(`Text ${l.text.slice(0, 200)}; columns ${l.headers.join(' | ')}; rows ${l.rows.join(' || ')}; close controls ${closeCtl.join(', ') || 'icon only'} (OI-626); D ${before} → ${after}.`);
    expect(l.text).toMatch(/Skipped/i);
    expect(l.rows.length).toBe(2);
    expect(after, 'existing record unchanged').toBe(before);
  });
});
