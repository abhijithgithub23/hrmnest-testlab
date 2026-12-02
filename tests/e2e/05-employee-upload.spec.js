// ------------------------------------------------------------------
// E2E — Employee Profile › Upload Employee Profile (+ Add Employee › Upload CSV)
// (E2E-EMP-029…040), approved 29-Nov-2026.
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md, "# Part: Employee Profile"
// (EMP-P-01-M4). Manual: UserManual/Manual/C03_Employee_Management.md.
// Added only — not run. Uploads only in the QA Auto organisation (qaAdmin).
// - Rows that should be created use temp-mail addresses (welcome mail → needs yes, inbox never opened).
// - Rows that should be refused use @example.com (no mailbox; nothing should be created).
// - Masters default to the QA Auto organisation's masters used by the regression suite
//   (override with .env E2E_QA_JOBTYPE / E2E_QA_BRANCH / E2E_QA_DESIGNATION / E2E_QA_DEPARTMENT).
// ------------------------------------------------------------------
const fs = require('fs');
const { test, expect, expected, actual, failureType, signIn, openMenu, needsYes, startToasts, toastTexts, stamp, testFile, TINY_PDF } = require('../../utils/sanity');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { createInbox } = require('../../utils/tempMail');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { tenantMasters } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)

const LIST = '/app/employeeprofile/activeemployee';
const HEADERS = ['Title', 'First Name', 'Middle Name', 'Last Name', 'Email', 'Date of Birth', 'Date of Joining', 'Department', 'Designation', 'Job Type', 'Branch', 'Employee ID'];
const envVal = (k) => (process.env[k] || '').trim();
const MASTERS = {
  jobType: envVal('E2E_QA_JOBTYPE'), branch: envVal('E2E_QA_BRANCH'),
  designation: envVal('E2E_QA_DESIGNATION'), department: envVal('E2E_QA_DEPARTMENT'),
};
// the organisation's own Job Type / Branch / Designation / Department where the tester's Test Data names none
// (Organization lists; created when a list is empty) - never a fixed name (tester, 2-Dec-2026)
test.beforeAll(async ({ browser }) => { const own = await tenantMasters(browser, 'qaAdmin'); for (const k of Object.keys(MASTERS)) if (!MASTERS[k]) MASTERS[k] = own[k]; });

// ---------------- helpers (kept in this file: shared files are not edited) ----------------

function needData(key, what) { const v = envVal(key); test.skip(!v, `Test data: ${what} (.env ${key}).`); return v; }
const mainText = async (page) => (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).replace(/[ \t]+\n/g, '\n');
const today = () => new Date().toLocaleDateString('en-GB');            // DD/MM/YYYY
const exampleMail = (tag) => `qa.auto.up.${tag.toLowerCase()}.${stamp().toLowerCase()}@example.com`;

async function openList(page) {
  await openMenu(page, 'Employee(?: Profile)?', 'Active Employees?', LIST);
  await expect(page.getByText('Active Employees').first()).toBeVisible({ timeout: 120_000 });
  await pause(page, 2500);
}
async function total(page) { const m = (await mainText(page)).match(/\d+\s*to\s*\d+\s*of\s*(\d+)/i); return m ? +m[1] : null; }

/** + Add Employee › Upload CSV → the Upload Employee Profile dialog. */
async function openUpload(page, { template = true } = {}) {
  await openList(page);
  await page.getByRole('button', { name: /Add Employee/ }).first().click();
  await page.getByRole('menuitem', { name: /Upload CSV/i }).click();
  const dlg = page.locator('[role=dialog]').last();
  await expect(dlg.getByText('Upload Employee Profile').first()).toBeVisible({ timeout: 60_000 });
  if (template && !TEMPLATE) TEMPLATE = await downloadTemplate(page, dlg);   // HRMNest's own template, once per worker
  return dlg;
}

/** Selects a file in the dialog and returns { toast, text } (result panel text). */
async function upload(page, dlg, name, content) {
  const mark = await startToasts(page);
  await dlg.locator('input[type=file]').first().setInputFiles(testFile(name, content));
  await dlg.getByRole('button', { name: /^(Upload|Submit|Import)$/i }).last().click({ timeout: 5000 }).catch(() => {});
  const toast = await toastTexts(page, mark, 120_000, /Success|Uploaded|error|invalid|fail/i);
  await pause(page, 3000);
  const text = (await page.locator('[role=dialog]').last().innerText().catch(() => '')) || (await mainText(page));
  return { toast, text };
}
const count = (text, label) => {
  const m = text.match(new RegExp(`${label}\\s*:?\\s*(\\d+)|(\\d+)\\s*${label}`, 'i'));
  if (m) return +(m[1] || m[2]);
  // US13 3.7.19 shows no numbers, only "View Error Records" / "View Added Records" buttons: no such button = none of them
  if (/Added/i.test(label) && !/Added/i.test(text)) return 0;
  if (/Error/i.test(label) && !/Error/i.test(text)) return 0;
  return null;   // there are some, but the panel does not say how many
};

let mastersResolved = false;   // this organisation's own masters, read once per worker
/** Next free IDs of the Job Type series (read from the Add form's Auto-Generate popup; nothing saved). */
async function nextIds(page, n, jobType = MASTERS.jobType) {
  const form = new AddEmployeePage(page); await form.open();
  // this organisation's own options when the QA ones are missing (the CSV rows use the same names)
  if (jobType === MASTERS.jobType) { jobType = MASTERS.jobType = await form.chooseMaster('Job Type', jobType); } else await form.choose('Job Type', jobType);
  const shown = (await page.getByText('Auto-Generated ID:').locator('xpath=following-sibling::*[1]').innerText({ timeout: 20_000 })).trim();
  await page.mouse.click(5, 5);                                       // backdrop: close without assigning
  if (!mastersResolved) {                                             // Branch / Designation / Department for the CSV rows (nothing saved)
    for (const [label, key] of [['Branch', 'branch'], ['Designation', 'designation'], ['Department', 'department']]) MASTERS[key] = await form.chooseMaster(label, MASTERS[key]).catch(() => MASTERS[key]);
    mastersResolved = true;
  }
  const m = shown.match(/^(.*?)(\d+)(\D*)$/);
  return Array.from({ length: n }, (_, i) => `${m[1]}${String(+m[2] + i).padStart(m[2].length, '0')}${m[3]}`);
}

// ---------------- HRMNest's own template (tester, 1-Dec-2026: "first download the template, then fill the details") ----------------
let TEMPLATE = null;   // { headers, file } — downloaded once per worker from the Upload dialog; every file is built on it
const norm = (h) => String(h).toLowerCase().replace(/[^a-z]/g, '');
// template header (any spelling / case) → the value's name in row()
const FIELD_OF = { ...Object.fromEntries(HEADERS.map((h) => [norm(h), h])), dob: 'Date of Birth', doj: 'Date of Joining', dateofjoin: 'Date of Joining',
  emailid: 'Email', workemail: 'Email', officialemail: 'Email', employeecode: 'Employee ID', empid: 'Employee ID' };
const headers = () => (TEMPLATE ? TEMPLATE.headers : HEADERS);

/** Clicks "Download Employee Template" in the open Upload dialog and reads its header row. */
async function downloadTemplate(page, dlg) {
  const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), dlg.getByText(/Download Employee Template/i).first().click()]);
  const text = fs.readFileSync(await dl.path()).toString('utf8').replace(/^\uFEFF/, '');
  const hs = (text.split(/\r?\n/)[0] || '').split(',').map((c) => c.replace(/"/g, '').trim()).filter(Boolean);
  if (!hs.length) throw new Error(`The downloaded template "${dl.suggestedFilename()}" has no header row`);
  const unknown = hs.filter((h) => !FIELD_OF[norm(h)]);
  test.info().annotations.push({ type: 'Note', description: `Template "${dl.suggestedFilename()}": ${hs.join(' | ')}${unknown.length ? ` — left empty (not known to this test): ${unknown.join(', ')}` : ''}` });
  return { headers: hs, file: dl.suggestedFilename() };
}
/** Downloads the template once (opens and closes the Upload dialog) when no case has done it yet. */
async function ensureTemplate(page) {
  if (TEMPLATE) return TEMPLATE;
  await openUpload(page); await page.keyboard.press('Escape').catch(() => {});
  return TEMPLATE;
}

/** One employee's values, by header name. */
function row({ last, email, id, dob = '15/01/1995', doj = today(), dept = MASTERS.department, desig = MASTERS.designation, job = MASTERS.jobType, branch = MASTERS.branch }) {
  return { Title: 'Ms.', 'First Name': 'QA', 'Middle Name': '', 'Last Name': last, Email: email, 'Date of Birth': dob, 'Date of Joining': doj,
    Department: dept, Designation: desig, 'Job Type': job, Branch: branch, 'Employee ID': id };
}
const cellText = (v) => (/[",\r\n]/.test(String(v ?? '')) ? `"${String(v).replace(/"/g, '""')}"` : String(v ?? ''));
/** The row's values in the template's column order (a column the test does not know stays empty). */
const cells = (r, hs = headers()) => hs.map((h) => r[FIELD_OF[norm(h)]] ?? '');
const line = (r, hs = headers()) => cells(r, hs).map(cellText).join(',');
/** The filled template: its own header row (same spelling and order) + one line per row. */
const csv = (...rows) => '\uFEFF' + [headers().join(','), ...rows.map((r) => line(r))].join('\r\n') + '\r\n';

// ---------------- the employee's real data after the upload (tester, 1-Dec-2026: "compare the real employee data") ----------------
/** Every employee record of the organisation, as the app's own API returns it (read only). */
async function employeeRecords(page) {
  let orgId = null;
  const onReq = (r) => { const m = r.url().match(/\/v4\/organization\/([0-9a-f-]{36})\//i); if (m) orgId = m[1]; };
  page.on('request', onReq);
  await openList(page);
  page.off('request', onReq);
  const token = await page.evaluate(() => localStorage.getItem('api-key'));
  const res = await page.request.get(`/v4/organization/${orgId}/employee`, { headers: { Authorization: `Bearer ${token}` } });
  const body = await res.json().catch(() => null);
  return Array.isArray(body) ? body : Array.isArray(body?.data) ? body.data : [];
}
/** Does any value of the record mean this calendar day (dd/mm/yyyy)? Epoch (s or ms; UTC or IST), ISO or dd/mm/yyyy text. */
function hasDate(rec, ddmmyyyy) {
  const [d, m, y] = ddmmyyyy.split('/').map(Number);
  const want = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const days = (ms) => [new Date(ms).toISOString().slice(0, 10), new Date(ms + 5.5 * 3600_000).toISOString().slice(0, 10)];
  const seen = []; const walk = (v) => { if (v && typeof v === 'object') Object.values(v).forEach(walk); else seen.push(v); }; walk(rec);
  return seen.some((v) => {
    if (typeof v === 'number' && v > 1e8) return days(v > 1e11 ? v : v * 1000).includes(want);
    if (typeof v === 'string') return v.startsWith(want) || v.trim() === ddmmyyyy || (/^\d{4}-\d{2}-\d{2}T/.test(v) && days(Date.parse(v)).includes(want));
    return false;
  });
}
/** Each uploaded row against the employee HRMNest stored: name, ID, masters and dates. */
async function compareWithEmployees(page, rows) {
  const list = await employeeRecords(page);
  const alnum = (x) => String(x).toLowerCase().replace(/[^a-z0-9]/g, '');
  return rows.map((r) => {
    const rec = list.find((e) => JSON.stringify(e).toLowerCase().includes(String(r.Email).toLowerCase()));
    if (!rec) return { email: r.Email, mismatches: ['no employee with this e-mail'] };
    const strings = []; const walk = (v) => { if (v && typeof v === 'object') Object.values(v).forEach(walk); else if (typeof v === 'string') strings.push(v); }; walk(rec);
    const mismatches = [];
    for (const k of ['First Name', 'Last Name', 'Department', 'Designation', 'Job Type', 'Branch']) {
      const want = String(r[k] ?? '').trim(); if (want && !strings.some((v) => v.trim() === want)) mismatches.push(`${k} "${want}"`);
    }
    if (r['Employee ID'] && !strings.some((v) => alnum(v) === alnum(r['Employee ID']))) mismatches.push(`Employee ID "${r['Employee ID']}"`);
    for (const k of ['Date of Birth', 'Date of Joining']) if (r[k] && !hasDate(rec, r[k])) mismatches.push(`${k} ${r[k]}`);
    return { email: r.Email, mismatches };
  });
}
const compared = (results) => results.map((c) => `${c.email}: ${c.mismatches.length ? `differs — ${c.mismatches.join(', ')}` : 'matches the file'}`).join('; ');

test.describe('E2E › Employee Profile › Upload Employee Profile', () => {
  test.slow();

  test('E2E-EMP-029 Upload dialog content @e2e @employee @prod-safe', async ({ page }) => {
    expected('Title Upload Employee Profile; file selector accepting xls, xlsx, csv; instructions list the 12 case-sensitive headers, dates DD/MM/YYYY, masters must already exist (case-sensitive), Employee ID "should be Unique and match the respective Job Type"; note: dialog does not say Employee ID is mandatory');
    await signIn(page, 'qaAdmin');
    // 1. + Add Employee › Upload CSV  2. Read title, file selector and instructions
    const dlg = await openUpload(page, { template: false });
    const text = await dlg.innerText();
    const accept = (await dlg.locator('input[type=file]').first().getAttribute('accept').catch(() => '')) || '';
    const missing = HEADERS.filter((h) => !text.includes(h));
    actual(`accept="${accept}"; instructions: ${text.replace(/\n+/g, ' | ').slice(0, 900)}; headers missing: ${missing.join(', ') || 'none'}; "mandatory" for Employee ID ${/Employee ID[^\n]*mandatory/i.test(text) ? 'stated' : 'not stated (note)'}.`);
    await page.keyboard.press('Escape');
    expect(text).toMatch(/Upload Employee Profile/);
    for (const ext of ['xls', 'xlsx', 'csv']) expect(accept.toLowerCase() + text.toLowerCase()).toContain(ext);
    expect(missing).toEqual([]);
    expect(text).toMatch(/DD\/MM\/YYYY/);
    expect(text).toMatch(/should be Unique and match the respective Job Type/i);
  });

  test('E2E-EMP-030 Download Employee Template @e2e @employee', async ({ page }) => {
    needsYes('E2E-EMP-030', 'downloads the employee template');
    expected('File has the header row only (12 headers, exact spelling), UTF-8 with BOM, no example row');
    await signIn(page, 'qaAdmin');
    const dlg = await openUpload(page, { template: false });
    // 1. Click Download Employee Template  2. Open the file as text
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }), dlg.getByText(/Download Employee Template/i).first().click()]);
    const buf = fs.readFileSync(await dl.path());
    const bom = buf[0] === 0xEF && buf[1] === 0xBB && buf[2] === 0xBF;
    const lines = buf.toString('utf8').replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
    const cols = (lines[0] || '').split(',').map((c) => c.replace(/"/g, '').trim());
    actual(`"${dl.suggestedFilename()}": BOM ${bom}; ${lines.length} non-empty line(s); headers ${cols.join(' | ')}.`);
    expect(bom).toBe(true);
    expect(lines.length).toBe(1);
    expect(cols).toEqual(HEADERS);
  });

  test('E2E-EMP-031 Upload a valid file (2 rows) — happy path and defaults @e2e @employee', async ({ page, browser }) => {
    needsYes('E2E-EMP-031', 'creates two QA Auto employees by upload → welcome e-mails (temp-mail inboxes, never opened)');
    expected('Toast "File Uploaded Successfully"; Records Added 2 · Error Records 0; View Added Records lists both; both on Active; defaults Confirmation Date = DOJ, Roles = Employee, Weekend Holidays = Saturday, Sunday, Supervisor = Not Applicable, Work Permit = Not Required, Marital Status = Single, DOB/Age from file, Working hour empty, Probation blank (OI-456); Contract Hours = org default, Max empty; Casual 12, Sick 12; file stored as <organisation>_Employee_File_…');
    await signIn(page, 'qaAdmin');
    const ctx = await browser.newContext();
    try {
      const mails = [(await createInbox(ctx)).address, (await createInbox(ctx)).address];
      const ids = await nextIds(page, 2);
      const s = stamp(); const names = [`Upload1 ${s}`, `Upload2 ${s}`];
      // 1. Select the csv  2. Read toast and result
      const dlg = await openUpload(page);
      const rows = [row({ last: `Auto ${names[0]}`, email: mails[0], id: ids[0] }), row({ last: `Auto ${names[1]}`, email: mails[1], id: ids[1] })];
      const r = await upload(page, dlg, 'qa-auto-upload.csv', csv(...rows));
      test.info().annotations.push({ type: 'Created data', description: `Uploaded QA Auto ${names.join(', QA Auto ')} (${ids.join(', ')})` });
      // 3. View Records
      await page.getByRole('button', { name: /View (Added )?Records/i }).first().click().catch(() => {});
      await pause(page, 2000);
      const viewed = await page.locator('[role=dialog]').last().innerText().catch(() => '');
      await page.keyboard.press('Escape');
      // 4. Open Active  5. Open the first new employee (pencil) Basic / Personal / Shift Preferences
      await openList(page); await new EmployeeListPage(page).searchFor(`QA Auto ${names[0]}`);
      const onActive = (await mainText(page)).includes(`QA Auto ${names[0]}`);
      await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(`QA Auto ${names[0]}`, { exact: true }).first().locator('xpath=ancestor::div[3]').locator('button:has(svg)').last().click().catch(() => {});
      await pause(page, 5000);
      const basic = await mainText(page);
      await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText('Personal', { exact: true }).first().click().catch(() => {}); await pause(page, 2000);
      const personal = await mainText(page);
      await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText('Shift Preferences', { exact: true }).first().click().catch(() => {}); await pause(page, 2000);
      const shiftPref = await mainText(page);
      // 6. Leave Balance for them  7. Documents area (recorded)
      await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
      await page.getByPlaceholder(/Search/i).first().fill(`QA Auto ${names[0]}`).catch(() => {});
      await page.keyboard.press('Enter'); await pause(page, 3000);
      const balance = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').filter({ hasText: names[0] }).first().innerText().catch(() => '')).replace(/\s+/g, ' ');
      // 8. Each row of the file against the employee HRMNest stored (names, ID, masters, dates)
      const cmp = await compareWithEmployees(page, rows);
      actual(`Stored data: ${compared(cmp)}.`);
      actual(`Toast "${r.toast}"; Added ${count(r.text, 'Records Added')}, Errors ${count(r.text, 'Error Records')}; View Records lists both: ${names.every((n) => viewed.includes(n))}; on Active: ${onActive}; Basic has Employee role ${/Employee/.test(basic)}, Not Applicable ${/Not Applicable/.test(basic)}, Not Required ${/Not Required/.test(basic)}; Personal Single ${/Single/.test(personal)}; Shift Preferences: ${shiftPref.replace(/\n+/g, ' | ').slice(0, 200)}; Leave Balance: ${balance || 'not read'}. Stored file name: checked by hand (Documents).`);
      expect(r.toast).toMatch(/File Uploaded Successfully/i);
      expect(count(r.text, 'Records Added')).toBe(2);
      expect(count(r.text, 'Error Records')).toBe(0);
      expect(names.every((n) => viewed.includes(n))).toBe(true);
      expect(onActive).toBe(true);
      expect(basic).toMatch(/Not Applicable/);
      expect(basic).toMatch(/Not Required/);
      expect(personal).toMatch(/Single/);
      expect(balance).toMatch(/Casual[^0-9]*12/i);
      expect(balance).toMatch(/Sick[^0-9]*12/i);
      expect(cmp.flatMap((c) => c.mismatches.map((m) => `${c.email}: ${m}`)), 'the uploaded file and the stored employees differ').toEqual([]);
    } finally { await ctx.close(); }
  });

  test('E2E-EMP-032 Row with blank Employee ID refused, others imported @e2e @employee @negative', async ({ page, browser }) => {
    needsYes('E2E-EMP-032', 'creates one QA Auto employee by upload → welcome e-mail (temp-mail inbox)');
    expected('Records Added 1, Error Records 1; error row reason "Employee id is required"; valid row created; no ID generated for the refused row');
    await signIn(page, 'qaAdmin');
    const ctx = await browser.newContext();
    try {
      const mail = (await createInbox(ctx)).address; const [id] = await nextIds(page, 1); const s = stamp();
      // 1. Upload  2. Read result and error list
      const dlg = await openUpload(page);
      const ok = row({ last: `Auto UpOk ${s}`, email: mail, id });
      const r = await upload(page, dlg, 'qa-auto-blank-id.csv', csv(ok, row({ last: `Auto UpNoId ${s}`, email: exampleMail('noid'), id: '' })));
      test.info().annotations.push({ type: 'Created data', description: `Uploaded QA Auto UpOk ${s} (${id})` });
      await openList(page); await new EmployeeListPage(page).searchFor(`QA Auto UpNoId ${s}`);
      const refusedCreated = (await mainText(page)).includes(`UpNoId ${s}`);
      const cmp = await compareWithEmployees(page, [ok]);   // the imported row against the stored employee
      actual(`Toast "${r.toast}"; Added ${count(r.text, 'Records Added')}, Errors ${count(r.text, 'Error Records')}; reason ${/Employee id is required/i.test(r.text) ? '"Employee id is required"' : 'not shown'}; refused row created: ${refusedCreated}. Stored data: ${compared(cmp)}.`);
      expect(count(r.text, 'Records Added')).toBe(1);
      expect(count(r.text, 'Error Records')).toBe(1);
      expect(r.text).toMatch(/Employee id is required/i);
      expect(refusedCreated).toBe(false);
      expect(cmp.flatMap((c) => c.mismatches.map((m) => `${c.email}: ${m}`)), 'the uploaded row and the stored employee differ').toEqual([]);
    } finally { await ctx.close(); }
  });

  test('E2E-EMP-033 Re-upload of existing rows refused @e2e @employee @negative', async ({ page }) => {
    expected('Records Added 0; each row reason "Employee id already exists, email already exists" (comma-separated reasons); no duplicates on Active');
    await signIn(page, 'qaAdmin');
    // The rows of E2E-EMP-031: an existing QA Auto employee's ID + work email (from .env)
    const id = needData('E2E_UPLOADED_EMPLOYEE_ID', 'Employee ID of a QA Auto employee created by upload (E2E-EMP-031)');
    const mail = needData('E2E_UPLOADED_EMPLOYEE_EMAIL', 'its work e-mail');
    await openList(page); const before = await total(page);
    // 1. Upload the same row again
    const dlg = await openUpload(page);
    const r = await upload(page, dlg, 'qa-auto-reupload.csv', csv(row({ last: `Auto Reup ${stamp()}`, email: mail, id })));
    await openList(page); const after = await total(page);
    actual(`Toast "${r.toast}"; Added ${count(r.text, 'Records Added')}; reasons: ${(r.text.match(/[^\n]*already exists[^\n]*/gi) || []).join(' | ') || 'none'}; Active total ${before} → ${after}.`);
    expect(count(r.text, 'Records Added')).toBe(0);
    expect(r.text).toMatch(/Employee id already exists\s*,\s*email already exists/i);
    expect(after).toBe(before);
  });

  test('E2E-EMP-034 Invalid date format @e2e @employee @negative', async ({ page }) => {
    expected('Row refused "Date of birth is invalid, use DD/MM/YYYY"; record whether the invalid Date of Joining is also reported (observed: not reported)');
    await signIn(page, 'qaAdmin');
    const [id] = await nextIds(page, 1);
    // 1. Upload a row with DOB DD/MM/YY and an invalid Date of Joining
    const dlg = await openUpload(page);
    const r = await upload(page, dlg, 'qa-auto-bad-date.csv', csv(row({ last: `Auto BadDate ${stamp()}`, email: exampleMail('date'), id, dob: '15/01/95', doj: '31/02/2026' })));
    actual(`Added ${count(r.text, 'Records Added')}; reasons: ${(r.text.match(/[^\n]*(invalid|date)[^\n]*/gi) || []).join(' | ') || 'none'}; Date of Joining ${/joining[^\n]*invalid/i.test(r.text) ? 'also reported' : 'not reported'} (record).`);
    expect(count(r.text, 'Records Added')).toBe(0);
    expect(r.text).toMatch(/Date of birth is invalid, use DD\/MM\/YYYY/i);
  });

  test('E2E-EMP-035 Unknown / wrong-case masters @e2e @employee @negative', async ({ page }) => {
    expected('"Designation does not exist"; "Branch does not exist"; wrong-case Department / Job Type refused with their "does not exist" reason (record exact text)');
    await signIn(page, 'qaAdmin');
    const ids = await nextIds(page, 4); const s = stamp();
    // 1. Upload  2. Read reasons
    const dlg = await openUpload(page);
    const r = await upload(page, dlg, 'qa-auto-masters.csv', csv(
      row({ last: `Auto NoDesig ${s}`, email: exampleMail('desig'), id: ids[0], desig: `QA Auto Nodesig ${s}` }),
      row({ last: `Auto NoBranch ${s}`, email: exampleMail('branch'), id: ids[1], branch: `QA Auto Nobranch ${s}` }),
      row({ last: `Auto CaseDept ${s}`, email: exampleMail('dept'), id: ids[2], dept: MASTERS.department.toLowerCase() }),
      row({ last: `Auto CaseJob ${s}`, email: exampleMail('job'), id: ids[3], job: MASTERS.jobType.toUpperCase() }),
    ));
    actual(`Added ${count(r.text, 'Records Added')}; reasons: ${(r.text.match(/[^\n]*does not exist[^\n]*/gi) || []).join(' | ') || 'none'}.`);
    expect(count(r.text, 'Records Added')).toBe(0);
    expect(r.text).toMatch(/Designation does not exist/i);
    expect(r.text).toMatch(/Branch does not exist/i);
    expect(r.text).toMatch(/Department does not exist/i);
    expect(r.text).toMatch(/Job ?Type does not exist/i);
  });

  test('E2E-EMP-036 Two masters with the same name make the row ambiguous @e2e @employee @negative', async ({ page, browser }) => {
    needsYes('E2E-EMP-036', 'needs a duplicate-named QA Auto branch master; the valid row creates an employee');
    expected('Row refused "Branch does not exist" (FAQ: ambiguous name); other rows imported');
    await signIn(page, 'qaAdmin');
    const dup = needData('E2E_DUPLICATE_BRANCH', 'name shared by two QA Auto branches in the QA Auto organisation');
    const ctx = await browser.newContext();
    try {
      const mail = (await createInbox(ctx)).address; const ids = await nextIds(page, 2); const s = stamp();
      // 1. Upload a row using that branch name (+ one valid row)
      const dlg = await openUpload(page);
      const r = await upload(page, dlg, 'qa-auto-dup-branch.csv', csv(row({ last: `Auto DupBr ${s}`, email: exampleMail('dup'), id: ids[0], branch: dup }), row({ last: `Auto DupOk ${s}`, email: mail, id: ids[1] })));
      test.info().annotations.push({ type: 'Created data', description: `Uploaded QA Auto DupOk ${s} (${ids[1]})` });
      actual(`Added ${count(r.text, 'Records Added')}, Errors ${count(r.text, 'Error Records')}; reasons: ${(r.text.match(/[^\n]*does not exist[^\n]*/gi) || []).join(' | ') || 'none'}.`);
      expect(r.text).toMatch(/Branch does not exist/i);
      expect(count(r.text, 'Records Added')).toBe(1);
    } finally { await ctx.close(); }
  });

  test('E2E-EMP-037 Employee ID from another Job Type\'s series @e2e @employee @negative', async ({ page }) => {
    needsYes('E2E-EMP-037', 'may create an employee if the row is accepted (OI-457)');
    expected('Intended: row refused, other rows imported (OI-457, unverified — record actual)');
    await signIn(page, 'qaAdmin');
    const other = needData('E2E_SECOND_JOBTYPE', 'a second QA Auto Job Type with a different ID series');
    const [idB] = await nextIds(page, 1, other);
    // 1. Upload a row whose ID belongs to Job Type B but Job Type column = A
    const dlg = await openUpload(page);
    const r = await upload(page, dlg, 'qa-auto-wrong-series.csv', csv(row({ last: `Auto Series ${stamp()}`, email: exampleMail('series'), id: idB, job: MASTERS.jobType })));
    actual(`ID ${idB} (series of "${other}") with Job Type "${MASTERS.jobType}": Added ${count(r.text, 'Records Added')}, Errors ${count(r.text, 'Error Records')}; reasons: ${(r.text.match(/[^\n]*(Job Type|Employee id)[^\n]*/gi) || []).join(' | ') || 'none'} (OI-457).`);
    if (count(r.text, 'Records Added') > 0) test.info().annotations.push({ type: 'Created data', description: `Uploaded employee with ID ${idB} (accepted)` });
    expect(count(r.text, 'Records Added')).toBe(0);
  });

  test('E2E-EMP-038 Wrong file type and wrong headers @e2e @employee @negative', async ({ page }) => {
    expected('Non xls/xlsx/csv not accepted; missing or misspelt (case-sensitive) header refused; record message (OI-455); nothing created');
    await signIn(page, 'qaAdmin');
    const [id] = await nextIds(page, 1); const s = stamp();
    await openList(page); const before = await total(page);
    const good = row({ last: `Auto Hdr ${s}`, email: exampleMail('hdr'), id });
    const results = {};
    // 1. .txt and .pdf files
    for (const [name, content] of [['qa-auto.txt', 'not a sheet'], ['qa-auto.pdf', TINY_PDF]]) {
      const dlg = await openUpload(page); results[name] = await upload(page, dlg, name, content); await page.keyboard.press('Escape');
    }
    // csv with a lower-case header, a misspelt header, a missing header
    const variants = {
      'lower-case header': headers().map((h, i) => (i === 1 ? h.toLowerCase() : h)),
      'misspelt header': headers().map((h) => (h === 'Branch' ? 'Brnach' : h)),
      'missing header': headers().filter((h) => h !== 'Department'),
    };
    for (const [k, hs] of Object.entries(variants)) {
      const dlg = await openUpload(page);
      const ln = line(good, hs);   // the same row under these (wrong) headers
      results[k] = await upload(page, dlg, `qa-auto-${k.replace(/\s/g, '-')}.csv`, '﻿' + hs.join(',') + '\r\n' + ln + '\r\n');
      await page.keyboard.press('Escape');
    }
    await openList(page); const after = await total(page);
    actual(Object.entries(results).map(([k, r]) => `${k}: toast "${r.toast || 'none'}", Added ${count(r.text, 'Records Added')}`).join('; ') + `; Active total ${before} → ${after} (OI-455 messages recorded).`);
    for (const r of Object.values(results)) { expect(r.toast).not.toMatch(/File Uploaded Successfully/i); expect(count(r.text, 'Records Added') || 0).toBe(0); }
    expect(after).toBe(before);
  });

  test('E2E-EMP-039 xls and xlsx uploads @e2e @employee', async ({ page, browser }) => {
    needsYes('E2E-EMP-039', 'creates two QA Auto employees by upload → welcome e-mails (temp-mail inboxes)');
    expected('Each behaves as csv: toast, donut, employee created (OI-455 record)');
    await signIn(page, 'qaAdmin');
    let XLSX; try { XLSX = require('xlsx'); } catch { XLSX = null; }
    test.skip(!XLSX, 'Test tooling: the "xlsx" package is not installed, so .xls/.xlsx files cannot be written (add it to devDependencies).');
    const ctx = await browser.newContext();
    try {
      const ids = await nextIds(page, 2); const s = stamp(); const out = {}; const rows = [];
      await ensureTemplate(page);
      for (const [i, ext] of [[0, 'xlsx'], [1, 'xls']]) {
        const mail = (await createInbox(ctx)).address;
        const r1 = row({ last: `Auto ${ext.toUpperCase()} ${s}`, email: mail, id: ids[i] }); rows.push(r1);
        const sheet = XLSX.utils.aoa_to_sheet([headers(), cells(r1)]);
        const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, sheet, 'Sheet1');
        const file = test.info().outputPath(`qa-auto-upload.${ext}`); XLSX.writeFile(wb, file, { bookType: ext === 'xls' ? 'biff8' : 'xlsx' });
        // 1. Upload .xlsx  2. Upload .xls
        const dlg = await openUpload(page);
        const mark = await startToasts(page);
        await dlg.locator('input[type=file]').first().setInputFiles(file);
        await dlg.getByRole('button', { name: /^(Upload|Submit|Import)$/i }).last().click({ timeout: 5000 }).catch(() => {});
        const toast = await toastTexts(page, mark, 120_000, /Success|Uploaded|error|invalid|fail/i);
        const text = await page.locator('[role=dialog]').last().innerText().catch(() => '');
        out[ext] = { toast, added: count(text, 'Records Added') };
        test.info().annotations.push({ type: 'Created data', description: `Uploaded QA Auto ${ext.toUpperCase()} ${s} (${ids[i]})` });
        await page.keyboard.press('Escape');
      }
      const cmp = await compareWithEmployees(page, rows);
      actual(Object.entries(out).map(([k, v]) => `.${k}: toast "${v.toast || 'none'}", Added ${v.added}`).join('; ') + ` (OI-455). Stored data: ${compared(cmp)}.`);
      for (const v of Object.values(out)) { expect(v.toast).toMatch(/File Uploaded Successfully/i); expect(v.added).toBe(1); }
      expect(cmp.flatMap((c) => c.mismatches.map((m) => `${c.email}: ${m}`)), 'the uploaded files and the stored employees differ').toEqual([]);
    } finally { await ctx.close(); }
  });

  test('E2E-EMP-040 Download Records after a mixed upload @e2e @employee', async ({ page, browser }) => {
    needsYes('E2E-EMP-040', 'mixed upload creates one QA Auto employee (temp-mail) and downloads the records file');
    expected('File downloads; record whether it holds added rows, error rows or both (OI-454)');
    await signIn(page, 'qaAdmin');
    const ctx = await browser.newContext();
    try {
      // Result panel as in E2E-EMP-032 (1 valid row + 1 row without ID)
      const mail = (await createInbox(ctx)).address; const [id] = await nextIds(page, 1); const s = stamp();
      const dlg = await openUpload(page);
      await upload(page, dlg, 'qa-auto-mixed.csv', csv(row({ last: `Auto MixOk ${s}`, email: mail, id }), row({ last: `Auto MixErr ${s}`, email: exampleMail('mix'), id: '' })));
      test.info().annotations.push({ type: 'Created data', description: `Uploaded QA Auto MixOk ${s} (${id})` });
      // 1. Click Download Records  2. Open the file
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }).catch(() => null), page.getByRole('button', { name: /Download Records/i }).first().click()]);
      const content = dl ? fs.readFileSync(await dl.path(), 'latin1') : '';
      const holds = [content.includes(`MixOk ${s}`) ? 'added row' : '', content.includes(`MixErr ${s}`) ? 'error row' : ''].filter(Boolean).join(' + ') || 'neither';
      actual(`Download ${dl ? `"${dl.suggestedFilename()}"` : 'NOT started'}; file holds: ${holds} (OI-454).`);
      expect(dl).not.toBeNull();
    } finally { await ctx.close(); }
  });
});
