// ------------------------------------------------------------------
// E2E — Employee Profile › Edit Employee Profile › Shift Preferences, Employee Documents,
// Dependents and Emergency Contacts (E2E-EMP-103…114), approved 29-Nov-2026.
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md, "# Part: Employee Profile"
// (EMP-P-04-T4…T7). Manual: UserManual/Manual/C03_Employee_Management.md.
// Added only — not run. Edits only on "QA Auto …" employees of the QA Auto organisation (qaAdmin),
// except E2E-EMP-108 (your organisation / the Run-as employee, needs yes, values restored).
// Organisation hour limits default to the case preconditions (max 72); override with .env
// E2E_ORG_MAX_CONTRACT_HOURS / E2E_ORG_CONTRACT_HOURS.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, needsYes, startToasts, toastTexts, stamp, testFile, TINY_PDF, TINY_PNG } = require('../../utils/sanity');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { AutoAllocationPanel, AllocationPage } = require('../../pages/ShiftPages');
const { envKey, needEmployee, orgName } = require('../../config/environments');
const { pickDate, addDays } = require('../../utils/datePicker');
const { logCleanup } = require('../../utils/timeTravel');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const LIST = '/app/employeeprofile/activeemployee';
const envVal = (k) => (process.env[k] || '').trim();
const ORG_MAX = +(envVal('E2E_ORG_MAX_CONTRACT_HOURS') || 72);
const RELATIONS = ['Mother', 'Father', 'Husband', 'Wife', 'Son', 'Daughter', 'Others'];

// ---------------- helpers (kept in this file: shared files are not edited) ----------------

function needData(key, what) { const v = envVal(key); test.skip(!v, `Test data: ${what} (.env ${key}).`); return v; }
const mainText = async (page) => (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).replace(/[ \t]+\n/g, '\n');
async function signInAs(page, key, what) {
  const user = envVal(`${key}_USER`); const pass = envVal(`${key}_PASSWORD`);
  test.skip(!user || !pass, `Test data: ${what} login (.env ${key}_USER / ${key}_PASSWORD).`);
  if (page.url().startsWith('http')) { await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {}); await page.context().clearCookies(); }
  const login = new LoginPage(page); await login.open(); await login.login(user, pass);
  await new DashboardPage(page).waitUntilLoaded();
}
async function openList(page) {
  await openMenu(page, 'Employee(?: Profile)?', 'Active Employees?', LIST);
  await expect(page.getByText('Active Employees').first()).toBeVisible({ timeout: 120_000 });
  await pause(page, 2500);
}
async function search(page, text) { await new EmployeeListPage(page).searchFor(text); await pause(page, 1500); }
function cardOf(page, name) { return page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(name, { exact: true }).first().locator('xpath=ancestor::div[3]'); }
const pencil = (card) => card.locator('[class*="pencil" i], [aria-label*="edit" i], button:has(svg)').last();
async function qaEmployee(page, n = 0) {
  await openList(page); await search(page, 'QA Auto');
  const names = [...new Set((await mainText(page)).split('\n').map((l) => l.trim()).filter((l) => /^QA Auto \S+/.test(l)))];
  test.skip(names.length <= n, `Test data: needs ${n + 1} "QA Auto" employee(s) in the QA organisation.`);
  return names[n];
}
async function openTabOf(page, name, tab) {
  await openList(page); await search(page, name);
  await pencil(cardOf(page, name)).click();
  await page.waitForURL(/editemployee/, { timeout: 120_000 }).catch(() => {});
  await expect(page.getByPlaceholder('Enter First Name')).toBeVisible({ timeout: 120_000 });
  await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(tab, { exact: true }).first().click();
  await pause(page, 2500);
  return new AddEmployeePage(page);
}
async function press(page, name = /^Submit$/, waitMs = 60_000) {
  const mark = await startToasts(page);
  await page.getByRole('button', { name }).last().click();
  return toastTexts(page, mark, waitMs, /Success|Successfully|Error|exceed|required|must/i);
}
const hours = async (form) => ({ contract: await (await form.controlUnder('Contract Hours', 'input')).inputValue(), max: await (await form.controlUnder('Maximum Contract Hours', 'input')).inputValue() });
async function setHours(form, contract, max) {
  await (await form.controlUnder('Contract Hours', 'input')).fill(String(contract));
  await (await form.controlUnder('Maximum Contract Hours', 'input')).fill(String(max));
}
/** The browser's own validation text of the first invalid number box ("Value must be at most 72" etc.). */
const tooltip = (page) => page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input:invalid').first().evaluate((e) => e.validationMessage).catch(() => '');
const sentWatch = (page) => { const sent = []; page.on('request', (r) => { if (['POST', 'PUT'].includes(r.method()) && /\/v4\//.test(r.url())) sent.push(r.url()); }); return sent; };
/** Counts and blocks writes from here on (read-only cases that may run on Production). */
async function blockWrites(page) {
  const sent = [];
  await page.route(/\/v4\//, (route) => {
    if (['POST', 'PUT', 'PATCH'].includes(route.request().method())) { sent.push(route.request().url()); return route.abort(); }
    return route.continue();
  });
  return sent;
}
/** "+ Add …" button of a profile tab, then the inline form's save (+ Add / Save). */
async function rowCount(page, text) { return page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').filter({ hasText: text }).count(); }

test.describe('E2E › Employee Profile › Shift Preferences, Documents, Dependents, Emergency Contacts', () => {
  test.slow();

  test('E2E-EMP-103 Shift Preferences fields, defaults and options @e2e @employee @prod-safe', async ({ page }) => {
    expected('Preferred Holidays (Select up to 2) Monday…Sunday, none selected; Preferred Shifts = enabled shifts only (disabled absent; "No data" if none); Contract Hours = org default; Maximum Contract Hours empty; Submit');
    await signIn(page, 'qaAdmin');
    const name = envVal('E2E_NEW_EMPLOYEE') || await qaEmployee(page);
    // 1. Open Shift Preferences  2. Open lists
    const form = await openTabOf(page, name, 'Shift Preferences');
    const text = await mainText(page);
    const days = await form.options('Preferred Holidays').catch(() => []);
    const chosen = (await (await form.dropdown('Preferred Holidays')).innerText().catch(() => '')).trim();
    const shifts = await form.options('Preferred Shifts').catch(() => []);
    const h = await hours(form);
    const disabledShift = envVal('E2E_DISABLED_SHIFT'); const orgDefault = envVal('E2E_ORG_CONTRACT_HOURS');
    actual(`Labels: ${/Select up to 2/i.test(text) ? '"Select up to 2" shown' : 'hint missing'}; days ${days.join(' · ')} (chosen "${chosen}"); shifts ${shifts.join(' · ') || 'none'}; Contract "${h.contract}", Max "${h.max}".`);
    expect(text).toMatch(/Preferred Holidays[\s\S]*Select up to 2/i);
    expect(days).toEqual(['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']);
    expect(text).toMatch(/Submit/);
    if (disabledShift) expect(shifts).not.toContain(disabledShift);
    if (envVal('E2E_NEW_EMPLOYEE')) { expect(chosen).not.toMatch(/day/); expect(h.max).toBe(''); if (orgDefault) expect(h.contract).toBe(orgDefault); }
  });

  test('E2E-EMP-104 Submit valid preferences; max two holidays @e2e @employee', async ({ page }) => {
    expected('Third day not selectable; "Success — Preference Updated Successfully"; values kept; same values on the employee\'s View Profile › Preferences');
    await signIn(page, 'qaAdmin');
    const name = envVal('E2E_QA_EMPLOYEE_NAME') || await qaEmployee(page);
    let form = await openTabOf(page, name, 'Shift Preferences');
    const old = await hours(form);
    // 1. Monday, Sunday; try a third
    const dd = await form.dropdown('Preferred Holidays'); await dd.click();
    for (const d of ['Monday', 'Sunday']) await page.locator('[cmdk-item], [role=option]').filter({ hasText: new RegExp(`^\\s*${d}\\s*$`) }).first().click();
    await page.locator('[cmdk-item], [role=option]').filter({ hasText: /^\s*Wednesday\s*$/ }).first().click({ timeout: 3000 }).catch(() => {});
    await page.keyboard.press('Escape');
    const picked = (await (await form.dropdown('Preferred Holidays')).innerText()).trim();
    // 2. A shift  3. Contract 40, Max 48  4. Submit
    const shift = await form.chooseFirst('Preferred Shifts').catch(() => ''); await page.keyboard.press('Escape');
    await setHours(form, 40, 48);
    const msg = await press(page);
    // 5. Reopen; employee's View Profile › Preferences
    form = await openTabOf(page, name, 'Shift Preferences');
    const kept = await hours(form);
    let prefs = 'not checked (no E2E_QA_EMPLOYEE login / name)';
    if (envVal('E2E_QA_EMPLOYEE_NAME') && envVal('E2E_QA_EMPLOYEE_USER')) {
      await signInAs(page, 'E2E_QA_EMPLOYEE', 'that QA Auto employee');
      await page.locator('header').getByRole('button').last().click().catch(() => {});
      await page.getByText('View Profile', { exact: true }).first().click().catch(() => {});
      await page.getByText('Preferences', { exact: true }).first().click().catch(() => {}); await pause(page, 3000);
      prefs = (await mainText(page)).replace(/\n+/g, ' | ').slice(0, 300);
    }
    actual(`Holidays "${picked}"; shift "${shift}"; submit "${msg}"; reopened Contract ${kept.contract} / Max ${kept.max} (before ${old.contract} / ${old.max}); Preferences: ${prefs}.`);
    expect(picked).not.toMatch(/Wednesday/);
    expect(picked).toMatch(/Monday/); expect(picked).toMatch(/Sunday/);
    expect(msg).toMatch(/Success[\s\S]*Preference Updated Successfully/i);
    expect(kept).toEqual({ contract: '40', max: '48' });
    if (!/not checked/.test(prefs)) { expect(prefs).toContain('40'); expect(prefs).toContain('48'); expect(prefs).toMatch(/Monday/); }
  });

  test('E2E-EMP-105 Employee maximum above organisation maximum @e2e @employee @negative @prod-safe', async ({ page }) => {
    expected('Field tooltip "Value must be at most 72" (Production: "Value must be less than or equal to 72.") and nothing sent; if sent: toast "Error — Maximum contract hours cannot exceed organization maximum contract hours", not stored');
    await signIn(page, 'qaAdmin');
    const name = await qaEmployee(page);
    let form = await openTabOf(page, name, 'Shift Preferences');
    const old = await hours(form);
    // 1. Max ORG_MAX + 8  2. Submit
    await (await form.controlUnder('Maximum Contract Hours', 'input')).fill(String(ORG_MAX + 8));
    // On Production a write that slips through is blocked; elsewhere the server's own answer is observed
    const sent = envKey === 'production' ? await blockWrites(page) : sentWatch(page);
    const msg = await press(page, /^Submit$/, 10_000);
    const tip = await tooltip(page);
    form = await openTabOf(page, name, 'Shift Preferences');
    const after = await hours(form);
    actual(`Max ${ORG_MAX + 8}: tooltip "${tip}"; toast "${msg || 'none'}"; requests ${sent.length}; stored Max "${after.max}" (before "${old.max}").`);
    if (sent.length) expect(msg).toMatch(/Maximum contract hours cannot exceed organization maximum contract hours/i);
    else expect(tip).toMatch(new RegExp(`Value must be (at most|less than or equal to) ${ORG_MAX}`));
    expect(after.max).toBe(old.max);
  });

  test('E2E-EMP-106 Contract vs maximum @e2e @employee @prod-safe', async ({ page }) => {
    expected('Red field + tooltip "Value must be at most 40" (or "…less than or equal to 40."); nothing sent; boundary 0/0 saved');
    await signIn(page, 'qaAdmin');
    const name = await qaEmployee(page);
    const form = await openTabOf(page, name, 'Shift Preferences');
    const old = await hours(form);
    // 1. Contract 50, Max 40, Submit
    await setHours(form, 50, 40);
    const sent = sentWatch(page);
    await page.getByRole('button', { name: /^Submit$/ }).last().click(); await pause(page, 2000);
    const tip = await tooltip(page); const sentBad = sent.length;
    // 2. Contract 0, Max 0 (a save: not on Production, restored at once)
    let msg = 'not saved on Production'; let restore = '';
    if (envKey !== 'production') {
      await setHours(form, 0, 0);
      msg = await press(page);
      await setHours(form, old.contract, old.max); restore = await press(page).catch(() => { logCleanup(`E2E-EMP-106: restore ${name} Contract ${old.contract} / Max ${old.max} by hand.`); return 'failed'; });
    }
    actual(`50/40: tooltip "${tip}", requests ${sentBad}; 0/0: "${msg}"; restored ${old.contract}/${old.max}: "${restore}".`);
    expect(tip).toMatch(/Value must be (at most|less than or equal to) 40/);
    expect(sentBad).toBe(0);
    if (envKey !== 'production') expect(msg).toMatch(/Preference Updated Successfully/i);
  });

  test('E2E-EMP-107 Minus sign, clearing, above org default @e2e @employee', async ({ page }) => {
    expected('"-5" saved as 5 (no message — intended: refused); cleared both saved empty with success toast; 75 accepted (org Contract Hours is a default, not a cap)');
    await signIn(page, 'qaAdmin');
    const name = await qaEmployee(page);
    let form = await openTabOf(page, name, 'Shift Preferences');
    const old = await hours(form);
    // 1. Contract "-5", Submit
    await (await form.controlUnder('Contract Hours', 'input')).fill('-5');
    const m1 = await press(page);
    form = await openTabOf(page, name, 'Shift Preferences'); const h1 = await hours(form);
    // 2. Clear both, Submit
    await setHours(form, '', ''); const m2 = await press(page);
    form = await openTabOf(page, name, 'Shift Preferences'); const h2 = await hours(form);
    // 3. Contract 75, Max 80, Submit (needs an org maximum ≥ 80)
    await setHours(form, 75, Math.min(80, ORG_MAX)); const m3 = await press(page);
    form = await openTabOf(page, name, 'Shift Preferences'); const h3 = await hours(form);
    await setHours(form, old.contract, old.max); await press(page).catch(() => logCleanup(`E2E-EMP-107: restore ${name} Contract ${old.contract} / Max ${old.max} by hand.`));
    actual(`"-5": "${m1 || 'none'}" → stored "${h1.contract}"; cleared: "${m2}" → "${h2.contract}" / "${h2.max}"; 75: "${m3}" → "${h3.contract}" / "${h3.max}". Restored ${old.contract}/${old.max}.`);
    if (h1.contract === '5') failureType('Known defect', 'minus sign silently dropped ("-5" saved as 5; intended: refused)');
    expect(h1.contract).not.toBe('5');
    expect(m2).toMatch(/Success/i); expect(h2).toEqual({ contract: '', max: '' });
    expect(h3.contract).toBe('75');
  });

  test('E2E-EMP-108 Auto allocation respects employee maximum per Sunday–Saturday week @e2e @shift', async ({ page }) => {
    const emp = needEmployee('NAME', 'E2E-EMP-108 sets its Maximum Contract Hours');
    needsYes('E2E-EMP-108', `Auto Allocate + changes ${emp}'s Maximum Contract Hours in ${orgName()} (restored)`);
    expected(`≤16 h allocated in the Sunday–Saturday week (not the org Contract Hours); restore ${emp}'s values`);
    await signIn(page, 'admin');
    let form = await openTabOf(page, emp, 'Shift Preferences');
    const old = await hours(form);
    let summary = null; let allocated = null;
    try {
      // 1. the Run-as employee's Maximum 16
      await (await form.controlUnder('Maximum Contract Hours', 'input')).fill('16');
      const m = await press(page);
      // 2. Shifts › Auto Allocate for a Sun–Sat week
      let sun = addDays(new Date(), 7); while (sun.getDay() !== 0) sun = addDays(sun, 1);
      const alloc = new AllocationPage(page); await alloc.openList();
      const panel = new AutoAllocationPanel(page); await panel.open();
      summary = await panel.preview(sun, addDays(sun, 6));
      if (summary.shown) await panel.confirm();
      // 3. Allocated hours for the Run-as employee in that week (from the summary / allocation list)
      const rows = await alloc.listRows(emp).catch(() => []);
      const hrs = rows.map((r) => (r.match(/(\d{1,2}):(\d{2})\s*([AP]M)?\s*[-–to]+\s*(\d{1,2}):(\d{2})\s*([AP]M)?/i))).filter(Boolean).length * 8;
      allocated = { message: m, rows: rows.length, hours: hrs };
    } finally {
      form = await openTabOf(page, emp, 'Shift Preferences');
      await setHours(form, old.contract, old.max); await press(page).catch(() => logCleanup(`E2E-EMP-108: restore ${emp} Contract ${old.contract} / Max ${old.max} by hand (${orgName()}).`));
    }
    actual(`Max 16 "${allocated && allocated.message}"; Auto Allocate summary ${summary && summary.shown ? summary.text.slice(0, 300) : 'not shown'}; ${emp} rows in that week ${allocated && allocated.rows} (≈${allocated && allocated.hours} h with 8-hour shifts). Restored ${old.contract}/${old.max}.`);
    expect(summary && summary.shown).toBe(true);
    expect(allocated.hours).toBeLessThanOrEqual(16);
  });

  test('E2E-EMP-109 Add a PDF document @e2e @employee', async ({ page }) => {
    expected('Row with Document Type and View Document; file stored under its original name; record message (OI-491)');
    await signIn(page, 'qaAdmin');
    const name = envVal('E2E_EDIT_EMPLOYEE') || await qaEmployee(page);
    const form = await openTabOf(page, name, 'Employee Documents');
    const type = `QA Offer Letter ${stamp()}`;
    // 1. + Add Document  2. Document Type  3. upload a PDF  4. + Add
    await page.getByRole('button', { name: /Add Document/i }).first().click();
    await (await form.controlUnder('Document Type', 'input')).fill(type);
    await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input[type=file]').last().setInputFiles(testFile('qa-auto-offer.pdf', TINY_PDF)); await pause(page, 2500);
    const msg = await press(page, /^\+?\s*Add$/, 30_000);
    const row = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').filter({ hasText: type }).first();
    const rowText = (await row.innerText().catch(() => '')).replace(/\s+/g, ' ');
    // 5. View Document
    const [popup] = await Promise.all([page.waitForEvent('popup', { timeout: 20_000 }).catch(() => null), row.getByText(/View Document/i).first().click().catch(() => {})]);
    const url = popup ? popup.url() : ''; if (popup) await popup.close();
    test.info().annotations.push({ type: 'Created data', description: `Document "${type}" on ${name}` });
    actual(`Add "${msg || 'none'}" (OI-491); row ${rowText}; View Document → ${url || 'nothing opened'}.`);
    expect(rowText).toContain(type);
    expect(rowText).toMatch(/View Document/i);
    expect(url).toMatch(/qa-auto-offer/);
  });

  test('E2E-EMP-110 Non-PDF, blanks, Cancel, same file name @e2e @employee @negative', async ({ page }) => {
    expected('Non-PDF refused (intended, unverified OI-484); blanks refused; Cancel closes without a row; same-name behaviour recorded (OI-484)');
    await signIn(page, 'qaAdmin');
    const name = envVal('E2E_EDIT_EMPLOYEE') || await qaEmployee(page);
    const form = await openTabOf(page, name, 'Employee Documents');
    const s = stamp(); const res = {};
    // 1. Upload a .png; + Add
    await page.getByRole('button', { name: /Add Document/i }).first().click();
    await (await form.controlUnder('Document Type', 'input')).fill(`QA Png ${s}`);
    let mark = await startToasts(page);
    await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input[type=file]').last().setInputFiles(testFile('qa-auto-image.png', TINY_PNG));
    res.pngUpload = await toastTexts(page, mark, 8000) || 'no message';
    res.png = await press(page, /^\+?\s*Add$/, 15_000) || 'no message';
    res.pngRow = await rowCount(page, `QA Png ${s}`);
    // 2. Blank type; + Add
    await page.getByRole('button', { name: /Add Document/i }).first().click().catch(() => {});
    res.blank = await press(page, /^\+?\s*Add$/, 8000) || ((await mainText(page)).match(/This field is required/) ? 'This field is required' : 'no message');
    // 3. Cancel
    await page.getByRole('button', { name: /^Cancel$/ }).last().click().catch(() => {}); await page.waitForTimeout(800);
    const rowsAfterCancel = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').count();
    // 4. Second PDF with the same name
    for (const t of [`QA Same ${s}`, `QA Same2 ${s}`]) {
      await page.getByRole('button', { name: /Add Document/i }).first().click();
      await (await form.controlUnder('Document Type', 'input')).fill(t);
      await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input[type=file]').last().setInputFiles(testFile('qa-auto-same.pdf', TINY_PDF)); await pause(page, 2000);
      res[t] = await press(page, /^\+?\s*Add$/, 20_000) || 'no message';
    }
    test.info().annotations.push({ type: 'Created data', description: `Documents "QA Same ${s}", "QA Same2 ${s}" (and "QA Png ${s}" if accepted) on ${name}` });
    actual(`PNG upload "${res.pngUpload}", add "${res.png}", row ${res.pngRow ? 'ADDED' : 'not added'} (OI-484); blank "${res.blank}"; rows after Cancel ${rowsAfterCancel}; same name: ${res[`QA Same ${s}`]} / ${res[`QA Same2 ${s}`]} (OI-484 record).`);
    expect(res.pngRow).toBe(0);
    expect(res.blank).not.toMatch(/Success/i);
  });

  test('E2E-EMP-111 Add a dependent @e2e @employee', async ({ page }) => {
    expected('Relationship Mother · Father · Husband · Wife · Son · Daughter · Others; row in table (Name · Relationship · Date of Birth); kept after reopen');
    await signIn(page, 'qaAdmin');
    const name = envVal('E2E_EDIT_EMPLOYEE') || await qaEmployee(page);
    let form = await openTabOf(page, name, 'Dependents');
    const dep = `QA Auto Dep ${stamp()}`;
    // 1. + Add Dependent  2. Relationship list
    await page.getByRole('button', { name: /Add Dependent/i }).first().click();
    const rel = (await form.options('Relationship')).filter((o) => !/Select/i.test(o));
    // 3. Name, Relationship Son, Date of Birth  4. Save
    await (await form.controlUnder('Dependent Name', 'input')).fill(dep);
    await form.choose('Relationship', 'Son');
    await pickDate(page, await form.controlUnder('Date of Birth', 'button, input'), new Date(2015, 5, 10)); await page.keyboard.press('Escape');
    const msg = await press(page, /^(\+?\s*Add|Save)$/, 30_000);
    form = await openTabOf(page, name, 'Dependents');
    const row = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').filter({ hasText: dep }).first().innerText().catch(() => '')).replace(/\s+/g, ' ');
    test.info().annotations.push({ type: 'Created data', description: `Dependent "${dep}" on ${name}` });
    actual(`Relationship options ${rel.join(' · ')}; save "${msg || 'none'}"; after reopen: ${row || 'NO row'}.`);
    expect(rel).toEqual(RELATIONS);
    expect(row).toContain(dep); expect(row).toMatch(/Son/);
  });

  test('E2E-EMP-112 Dependent required fields @e2e @employee @negative @prod-safe', async ({ page }) => {
    expected('Refused, field flagged (message OI-491); no row');
    await signIn(page, 'qaAdmin');
    const name = await qaEmployee(page);
    const form = await openTabOf(page, name, 'Dependents');
    const rows = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').count();
    const res = {};
    const writes = await blockWrites(page);                               // read-only case: nothing may be saved
    // 1. Save with each required field blank in turn
    for (const blank of ['Dependent Name', 'Relationship', 'Date of Birth']) {
      await page.getByRole('button', { name: /Add Dependent/i }).first().click().catch(() => {});
      if (blank !== 'Dependent Name') await (await form.controlUnder('Dependent Name', 'input')).fill('QA Auto NoSave');
      if (blank !== 'Relationship') await form.choose('Relationship', 'Son').catch(() => {});
      if (blank !== 'Date of Birth') { await pickDate(page, await form.controlUnder('Date of Birth', 'button, input'), new Date(2015, 5, 10)).catch(() => {}); await page.keyboard.press('Escape'); }
      const n = writes.length;
      const msg = await press(page, /^(\+?\s*Add|Save)$/, 6000);
      res[blank] = { msg: msg || 'none', sent: writes.length - n, flagged: /required/i.test(await mainText(page)) };
      await page.getByRole('button', { name: /^Cancel$/ }).last().click().catch(() => {});
    }
    const after = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').count();
    actual(Object.entries(res).map(([k, v]) => `${k} blank: "${v.msg}", flagged ${v.flagged}, requests ${v.sent}`).join('; ') + `; rows ${rows} → ${after} (OI-491).`);
    for (const v of Object.values(res)) { expect(v.msg).not.toMatch(/Success/i); expect(v.sent).toBe(0); }
    expect(after).toBe(rows);
  });

  test('E2E-EMP-113 Add an emergency contact @e2e @employee', async ({ page }) => {
    expected('Row (Emergency Contact Name · Contact Number with dial code · Relation · Address); kept after reopen');
    await signIn(page, 'qaAdmin');
    const name = envVal('E2E_EDIT_EMPLOYEE') || await qaEmployee(page);
    let form = await openTabOf(page, name, 'Emergency Contacts');
    const contact = `QA Auto Contact ${stamp()}`;
    // 1. + Add Emergency Contact  2. Name, Contact Number (+376 → India), Relationship (7 values), Address  3. Save
    await page.getByRole('button', { name: /Add Emergency Contact/i }).first().click();
    await (await form.controlUnder('Name of Contact', 'input')).fill(contact);
    const dial = await form.controlUnder('Contact Number', 'button, [role="combobox"]');
    const dialBefore = (await dial.innerText().catch(() => '')).trim();
    await dial.click(); await page.locator('[cmdk-item], [role=option]').filter({ hasText: /India/ }).first().click().catch(() => {}); await page.keyboard.press('Escape');
    await (await form.controlUnder('Contact Number', 'input')).fill('9000000002');
    const rel = (await form.options('Relationship')).filter((o) => !/Select/i.test(o));
    await form.choose('Relationship', 'Father');
    await (await form.controlUnder('Address', 'textarea, input')).fill('QA Auto Street 3, Test City');
    const msg = await press(page, /^(\+?\s*Add|Save)$/, 30_000);
    form = await openTabOf(page, name, 'Emergency Contacts');
    const row = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').filter({ hasText: contact }).first().innerText().catch(() => '')).replace(/\s+/g, ' ');
    test.info().annotations.push({ type: 'Created data', description: `Emergency contact "${contact}" on ${name}` });
    actual(`Default dial "${dialBefore}"; Relationship ${rel.length} values; save "${msg || 'none'}"; after reopen: ${row || 'NO row'}.`);
    expect(rel.length).toBe(7);
    expect(row).toContain(contact); expect(row).toMatch(/\+91/); expect(row).toMatch(/Father/); expect(row).toContain('QA Auto Street 3');
  });

  test('E2E-EMP-114 Emergency contact required fields @e2e @employee @negative @prod-safe', async ({ page }) => {
    expected('Refused (message OI-491); no row');
    await signIn(page, 'qaAdmin');
    const name = await qaEmployee(page);
    const form = await openTabOf(page, name, 'Emergency Contacts');
    const rows = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').count();
    const res = {};
    const writes = await blockWrites(page);                               // read-only case: nothing may be saved
    // 1. Save with each of the four fields blank in turn
    for (const blank of ['Name of Contact', 'Contact Number', 'Relationship', 'Address']) {
      await page.getByRole('button', { name: /Add Emergency Contact/i }).first().click().catch(() => {});
      if (blank !== 'Name of Contact') await (await form.controlUnder('Name of Contact', 'input')).fill('QA Auto NoSave');
      if (blank !== 'Contact Number') await (await form.controlUnder('Contact Number', 'input')).fill('9000000003');
      if (blank !== 'Relationship') await form.choose('Relationship', 'Father').catch(() => {});
      if (blank !== 'Address') await (await form.controlUnder('Address', 'textarea, input')).fill('QA Auto Street 4');
      const msg = await press(page, /^(\+?\s*Add|Save)$/, 6000);
      res[blank] = { msg: msg || 'none', flagged: /required/i.test(await mainText(page)) };
      await page.getByRole('button', { name: /^Cancel$/ }).last().click().catch(() => {});
    }
    const after = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').count();
    actual(Object.entries(res).map(([k, v]) => `${k} blank: "${v.msg}", flagged ${v.flagged}`).join('; ') + `; rows ${rows} → ${after}; writes blocked ${writes.length} (OI-491).`);
    expect(writes).toEqual([]);
    for (const v of Object.values(res)) expect(v.msg).not.toMatch(/Success/i);
    expect(after).toBe(rows);
  });
});
