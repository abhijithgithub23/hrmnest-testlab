// ------------------------------------------------------------------
// E2E — Employee Profile › Edit Employee Profile › Personal and Professional tabs
// (E2E-EMP-089…102), approved 29-Nov-2026.
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md, "# Part: Employee Profile"
// (EMP-P-04-T2, EMP-P-04-T3). Manual: UserManual/Manual/C03_Employee_Management.md.
// Added only — not run. Edits only on "QA Auto …" employees of the QA Auto organisation (qaAdmin);
// test data only (QA names, @example.com personal e-mail, dummy addresses / numbers).
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, needsYes, startToasts, toastTexts, stamp, testFile, TINY_PDF } = require('../../utils/sanity');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { envKey } = require('../../config/environments');
const { pickDate, dayLabel, addDays } = require('../../utils/datePicker');
const { logCleanup } = require('../../utils/timeTravel');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const LIST = '/app/employeeprofile/activeemployee';
const PERSONAL_REQUIRED = ['Nationality', 'Personal Email', 'Contact Number', 'Date of Birth', 'Age', 'Gender', 'Languages Spoken', 'Permanent Address', 'Present Address'];
const envVal = (k) => (process.env[k] || '').trim();

// ---------------- helpers (kept in this file: shared files are not edited) ----------------

function needData(key, what) { const v = envVal(key); test.skip(!v, `Test data: ${what} (.env ${key}).`); return v; }
const mainText = async (page) => (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).replace(/[ \t]+\n/g, '\n');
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
/** Pencil → Edit → tab. Returns the page object (its controlUnder finds fields by their label). */
async function openTabOf(page, name, tab) {
  await openList(page); await search(page, name);
  await pencil(cardOf(page, name)).click();
  await page.waitForURL(/editemployee/, { timeout: 120_000 }).catch(() => {});
  await expect(page.getByPlaceholder('Enter First Name')).toBeVisible({ timeout: 120_000 });
  await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(tab, { exact: true }).first().click();
  await pause(page, 2500);
  return new AddEmployeePage(page);
}
async function press(page, name = /^Update$/, waitMs = 60_000) {
  const mark = await startToasts(page);
  await page.getByRole('button', { name }).last().click();
  return toastTexts(page, mark, waitMs, /Success|Successfully|Error|exists|required|below|above/i);
}
/** Counts and blocks writes from here on (cases that expect nothing to be sent; safe on Production). */
async function sentWatch(page) {
  const sent = [];
  await page.route(/\/v4\//, (route) => {
    if (['POST', 'PUT', 'PATCH'].includes(route.request().method())) { sent.push(route.request().url()); return route.abort(); }
    return route.continue();
  });
  return sent;
}
async function requiredLabels(page) {
  return page.evaluate(() => [...document.querySelectorAll(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) *')].filter((e) => e.childElementCount === 0 && /This field is required/.test(e.textContent)).map((m) => {
    let box = m.parentElement; let label = '';
    for (let i = 0; i < 4 && box && !label; i++, box = box.parentElement) { const l = [...box.querySelectorAll('label, p, span, div')].find((x) => x.childElementCount === 0 && /\S/.test(x.textContent) && !/This field is required/.test(x.textContent)); if (l) label = l.textContent.replace('*', '').trim(); }
    return label;
  }));
}
const ageOn = (dob) => { const t = new Date(); let a = t.getFullYear() - dob.getFullYear(); if (t < new Date(t.getFullYear(), dob.getMonth(), dob.getDate())) a--; return a; };
const yearsAgo = (n, extraDays = 0) => { const d = new Date(); d.setFullYear(d.getFullYear() - n); return addDays(d, extraDays); };
async function setDob(page, form, date) { await pickDate(page, await form.controlUnder('Date of Birth', 'button, input'), date); await page.keyboard.press('Escape'); await page.waitForTimeout(800); }
const ageValue = async (form) => (await (await form.controlUnder('Age', 'input')).inputValue().catch(() => '')).trim();

/** Organization › General Info: sets the minimum / maximum employee age box (label like "Minimum Age"); returns the old value. */
async function setOrgAge(page, which, value) {
  await openMenu(page, 'Organization', 'General Info', '/app/organization/generalinfo');
  await page.getByRole('button', { name: /^Edit$/i }).first().click().catch(() => {});
  const form = new AddEmployeePage(page);
  const box = await form.controlUnder(which === 'min' ? 'Minimum Age' : 'Maximum Age', 'input');
  const old = await box.inputValue();
  await box.fill(value === '' ? '' : String(value));
  const msg = await press(page, /^(Update|Save)$/);
  return { old, msg };
}

test.describe('E2E › Employee Profile › Personal and Professional', () => {
  test.slow();

  test('E2E-EMP-089 Personal tab inventory, defaults and options @e2e @employee @prod-safe', async ({ page }) => {
    expected('Nationality* (193), Personal Email*, Contact Number* (dial +376 Andorra), Date of Birth*, Age*, Gender* (empty; Male · Female · Other), Marital Status* ("Single" default; 8 values), Languages Spoken* (80), Permanent Address*, Present Address*, Same as Permanent Address, Insurance Provider, Policy No., Update; identity table + "+ Add Identity info"');
    await signIn(page, 'qaAdmin');
    const name = envVal('E2E_NEW_EMPLOYEE') || await qaEmployee(page);
    // 1. Open Personal  2. Open each list
    const form = await openTabOf(page, name, 'Personal');
    const text = await mainText(page);
    const labels = [...PERSONAL_REQUIRED, 'Marital Status', 'Same as Permanent Address', 'Insurance Provider', 'Policy No', 'Add Identity info'];
    const missing = labels.filter((l) => !text.includes(l));
    const nat = (await form.options('Nationality').catch(() => [])).length;
    const gender = await form.options('Gender').catch(() => []);
    const marital = await form.options('Marital Status').catch(() => []);
    const maritalNow = (await (await form.dropdown('Marital Status')).innerText().catch(() => '')).trim();
    const langs = (await form.options('Languages Spoken').catch(() => [])).length;
    const dial = (await (await form.controlUnder('Contact Number', 'button, [role="combobox"], select')).innerText().catch(() => '')).trim();
    actual(`Missing: ${missing.join(', ') || 'none'}; Nationality ${nat}; Gender ${gender.join(' · ')}; Marital ${marital.join(' · ')} (now "${maritalNow}"); Languages ${langs}; dial "${dial}".`);
    expect(missing).toEqual([]);
    expect(nat).toBe(193);
    expect(gender).toEqual(['Male', 'Female', 'Other']);
    expect(marital).toEqual(['Single', 'Married', 'Divorced', 'Widowed', 'Separated', 'Domestic Partnership', 'Civil Union', 'Other']);
    expect(langs).toBe(80);
    if (envVal('E2E_NEW_EMPLOYEE')) { expect(maritalNow).toBe('Single'); expect(dial).toMatch(/\+376/); }
    expect(text).toMatch(/Update/);
  });

  test('E2E-EMP-090 Empty Update refused @e2e @employee @negative @prod-safe', async ({ page }) => {
    expected('"This field is required" on Nationality, Personal Email, Contact Number, Date of Birth, Age, Gender, Languages Spoken, Permanent Address, Present Address; update refused');
    await signIn(page, 'qaAdmin');
    const name = needData('E2E_NEW_EMPLOYEE', 'a new QA Auto employee whose Personal tab is still blank');
    await openTabOf(page, name, 'Personal');
    const sent = await sentWatch(page);
    // 1. Update
    await page.getByRole('button', { name: /^Update$/ }).last().click(); await pause(page, 2500);
    const flagged = await requiredLabels(page);
    actual(`Flagged: ${flagged.join(', ')}; requests sent ${sent.length}.`);
    for (const l of PERSONAL_REQUIRED) expect(flagged.some((f) => f.toLowerCase().startsWith(l.toLowerCase()))).toBe(true);
    expect(sent.filter((u) => /employee/i.test(u))).toEqual([]);
  });

  test('E2E-EMP-091 Date of Birth picker and Age @e2e @employee @prod-safe', async ({ page }) => {
    expected('Years 1925–2026; future days disabled; today selectable; Age = 30 (calculated); Age overtypable on US3 3.9.4 admin edit / read-only on US13 (OI-480) — record');
    await signIn(page, 'qaAdmin');
    const name = await qaEmployee(page);
    const form = await openTabOf(page, name, 'Personal');
    // 1. Open DOB picker: year range, future days, today
    await (await form.controlUnder('Date of Birth', 'button, input')).click();
    const cal = page.locator('[role="dialog"]').last();
    const years = await cal.locator('select').nth(1).locator('option').allInnerTexts().catch(() => []);
    const now = new Date();
    await cal.locator('select').nth(0).selectOption(String(now.getMonth())).catch(() => {}); await cal.locator('select').nth(1).selectOption(String(now.getFullYear())).catch(() => {});
    const dis = async (d) => { const b = cal.locator(`button[aria-label*="${dayLabel(d)}"]`).first(); return !(await b.count()) || await b.isDisabled() || /disabled/i.test(await b.getAttribute('class') || ''); };
    const tomorrowOff = now.getDate() === new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() ? null : await dis(addDays(now, 1));
    const todayOff = await dis(now);
    await page.keyboard.press('Escape');
    // 2. DOB 30 years ago (nothing saved)
    const dob = yearsAgo(30, -1); await setDob(page, form, dob);
    const age = await ageValue(form);
    // 3. Try typing in Age
    const ageBox = await form.controlUnder('Age', 'input'); await ageBox.fill('55').catch(() => {});
    const typed = await ageValue(form);
    actual(`Years ${years[0]}…${years[years.length - 1]}; tomorrow disabled ${tomorrowOff}; today disabled ${todayOff}; Age for ${dob.toDateString()} = "${age}"; after typing 55: "${typed}" (OI-480, ${envKey}). Not saved.`);
    expect(years.map(Number)).toContain(1925);
    expect(years.map(Number)).toContain(2026);
    if (tomorrowOff !== null) expect(tomorrowOff).toBe(true);
    expect(todayOff).toBe(false);
    expect(Number(age)).toBe(ageOn(dob));
  });

  test('E2E-EMP-092 Save valid personal details; DOB cannot be emptied @e2e @employee', async ({ page }) => {
    expected('"Success — Employee Updated Successfully"; Present Address copied then editable after untick; all values kept incl. optional; contact stored with its dial code; clearing DOB → "This field is required" on DOB and Age, nothing sent');
    await signIn(page, 'qaAdmin');
    const name = envVal('E2E_EDIT_EMPLOYEE') || await qaEmployee(page);
    let form = await openTabOf(page, name, 'Personal');
    // 1. Required fields (test data), Contact Number with country India
    await form.choose('Nationality', 'India').catch(() => form.chooseFirst('Nationality'));
    await (await form.controlUnder('Personal Email', 'input')).fill(`qa.auto.personal.${stamp().toLowerCase()}@example.com`);
    const dial = await form.controlUnder('Contact Number', 'button, [role="combobox"]');
    await dial.click(); await page.locator('[cmdk-item], [role=option]').filter({ hasText: /India/ }).first().click().catch(() => {}); await page.keyboard.press('Escape');
    await (await form.controlUnder('Contact Number', 'input')).fill('9000000001');
    await setDob(page, form, yearsAgo(30, -3));
    await form.choose('Gender', 'Female');
    await form.chooseFirst('Languages Spoken'); await page.keyboard.press('Escape');
    await (await form.controlUnder('Permanent Address', 'textarea, input')).fill('QA Auto Street 1, Test City');
    // 2. Tick Same as Permanent Address; untick
    await page.getByText('Same as Permanent Address').first().click();
    const copied = await (await form.controlUnder('Present Address', 'textarea, input')).inputValue();
    await page.getByText('Same as Permanent Address').first().click();
    const present = await form.controlUnder('Present Address', 'textarea, input');
    await present.fill('QA Auto Street 2, Test City'); const editable = await present.inputValue();
    // 3. Insurance Provider / Policy No.
    await (await form.controlUnder('Insurance Provider', 'input')).fill('QA Auto Insurance');
    await (await form.controlUnder('Policy No.', 'input')).fill('QA-POL-1');
    // 4. Update
    const msg = await press(page, /^Update$/, 90_000);
    // 5. Reopen; clear DOB; Update
    form = await openTabOf(page, name, 'Personal');
    const text = await mainText(page);
    const values = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input, :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) textarea').evaluateAll((els) => els.map((e) => e.value).join(' | '));
    await (await form.controlUnder('Date of Birth', 'button, input')).hover();
    await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByRole('button', { name: /clear/i }).first().click().catch(async () => { const d = await form.controlUnder('Date of Birth', 'input'); await d.fill('').catch(() => {}); });
    const sent = await sentWatch(page);
    await page.getByRole('button', { name: /^Update$/ }).last().click(); await pause(page, 2500);
    const flagged = await requiredLabels(page);
    actual(`Update "${msg}"; copied "${copied}", editable after untick "${editable}"; reopened values: ${values.slice(0, 400)}; clear DOB → flagged ${flagged.join(', ') || 'none'}, requests ${sent.length}.`);
    expect(msg).toMatch(/Success[\s\S]*Employee Updated Successfully/i);
    expect(copied).toBe('QA Auto Street 1, Test City');
    expect(editable).toBe('QA Auto Street 2, Test City');
    expect(values).toContain('QA Auto Insurance');
    expect(values).toContain('QA-POL-1');
    expect(values + text).toMatch(/\+91/);
    expect(flagged.some((f) => /^Date of Birth/i.test(f))).toBe(true);
    expect(flagged.some((f) => /^Age/i.test(f))).toBe(true);
    expect(sent.filter((u) => /employee/i.test(u))).toEqual([]);
  });

  test('E2E-EMP-093 Age below organisation minimum @e2e @employee @negative', async ({ page }) => {
    needsYes('E2E-EMP-093', 'changes the QA Auto organisation-wide minimum age (restored afterwards)');
    expected('"Error — Employee age is below the minimum allowed age 18" then "…age 20"; DOB field resets to "DD/MM/YY"; nothing stored');
    await signIn(page, 'qaAdmin');
    const name = envVal('E2E_EDIT_EMPLOYEE') || await qaEmployee(page);
    let orig = null; const res = {};
    try {
      orig = (await setOrgAge(page, 'min', '')).old;
      // 1. DOB giving age 17; Update
      let form = await openTabOf(page, name, 'Personal');
      await setDob(page, form, yearsAgo(17, -5)); res.m18 = await press(page);
      res.dob18 = (await (await form.controlUnder('Date of Birth', 'button, input')).innerText().catch(() => '')).trim();
      // 2. Minimum 20 in General Info; DOB age 19; Update
      await setOrgAge(page, 'min', 20);
      form = await openTabOf(page, name, 'Personal');
      await setDob(page, form, yearsAgo(19, -5)); res.m20 = await press(page);
    } finally {
      if (orig !== null) await setOrgAge(page, 'min', orig).catch(() => logCleanup(`E2E-EMP-093: restore the QA Auto organisation minimum age to "${orig}" by hand (General Info).`));
    }
    actual(`Empty minimum, age 17: "${res.m18}" (DOB box "${res.dob18}"); minimum 20, age 19: "${res.m20}". Minimum restored to "${orig}".`);
    expect(res.m18).toMatch(/Employee age is below the minimum allowed age 18/i);
    expect(res.dob18).toMatch(/DD\/MM\/YY/i);
    expect(res.m20).toMatch(/Employee age is below the minimum allowed age 20/i);
  });

  test('E2E-EMP-094 Age above organisation maximum @e2e @employee', async ({ page }) => {
    needsYes('E2E-EMP-094', 'changes the QA Auto organisation-wide maximum age (restored afterwards)');
    expected('"Error — Employee age is above the maximum allowed age 40", not stored; age 30 saved with "Employee Updated Successfully"');
    await signIn(page, 'qaAdmin');
    const name = envVal('E2E_EDIT_EMPLOYEE') || await qaEmployee(page);
    let orig = null; const res = {};
    try {
      orig = (await setOrgAge(page, 'max', 40)).old;
      // 1. DOB age 46; Update  2. DOB age 30; Update
      let form = await openTabOf(page, name, 'Personal');
      await setDob(page, form, yearsAgo(46, -5)); res.m46 = await press(page);
      form = await openTabOf(page, name, 'Personal');
      await setDob(page, form, yearsAgo(30, -5)); res.m30 = await press(page, /^Update$/, 90_000);
    } finally {
      if (orig !== null) await setOrgAge(page, 'max', orig).catch(() => logCleanup(`E2E-EMP-094: restore the QA Auto organisation maximum age to "${orig}" by hand (General Info).`));
    }
    actual(`Maximum 40: age 46 → "${res.m46}"; age 30 → "${res.m30}". Maximum restored to "${orig}".`);
    expect(res.m46).toMatch(/Employee age is above the maximum allowed age 40/i);
    expect(res.m30).toMatch(/Employee Updated Successfully/i);
  });

  test('E2E-EMP-095 Identity info add / cancel / required @e2e @employee', async ({ page }) => {
    expected('Inline form ID Type* (free text), ID Number*, Expiry Date, Upload*, + Add, Cancel; blanks refused (message OI-491); Cancel closes without a row; valid row with Identity Type, Identity ID, Expiry Date, View Document');
    await signIn(page, 'qaAdmin');
    const name = envVal('E2E_EDIT_EMPLOYEE') || await qaEmployee(page);
    const form = await openTabOf(page, name, 'Personal');
    const rows = async () => page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').filter({ hasText: 'QA Passport' }).count();
    const before = await rows();
    // 1. + Add Identity info
    await page.getByRole('button', { name: /Add Identity info/i }).first().click();
    const formText = await mainText(page);
    // 2. + Add with blanks
    const blank = await press(page, /^\+?\s*Add$/, 8000);
    const blankFlags = (await requiredLabels(page)).join(', ');
    // 3. Cancel
    await page.getByRole('button', { name: /^Cancel$/ }).last().click(); await page.waitForTimeout(800);
    const afterCancel = await rows();
    // 4. Re-open, valid row
    await page.getByRole('button', { name: /Add Identity info/i }).first().click();
    await (await form.controlUnder('ID Type', 'input')).fill('QA Passport');
    await (await form.controlUnder('ID Number', 'input')).fill('QA123');
    await pickDate(page, await form.controlUnder('Expiry Date', 'button, input'), addDays(new Date(), 400)).catch(() => {}); await page.keyboard.press('Escape');
    await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input[type=file]').last().setInputFiles(testFile('qa-auto-id.pdf', TINY_PDF));
    await pause(page, 2500);
    const msg = await press(page, /^\+?\s*Add$/, 30_000);
    const row = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').filter({ hasText: 'QA Passport' }).last().innerText().catch(() => '')).replace(/\s+/g, ' ');
    test.info().annotations.push({ type: 'Created data', description: `Identity "QA Passport / QA123" on ${name}` });
    actual(`Form: ${['ID Type', 'ID Number', 'Expiry Date', 'Upload', 'Cancel'].filter((l) => formText.includes(l)).join(', ')}; blank + Add: "${blank || 'no toast'}", flagged ${blankFlags || 'none'} (OI-491); rows ${before} → ${afterCancel} after Cancel; valid add "${msg}", row: ${row}.`);
    expect(formText).toMatch(/ID Type[\s\S]*ID Number[\s\S]*Expiry Date[\s\S]*Upload/);
    expect(blank).not.toMatch(/Success/i);
    expect(afterCancel).toBe(before);
    expect(row).toMatch(/QA Passport/); expect(row).toMatch(/QA123/); expect(row).toMatch(/View Document/i);
  });

  test('E2E-EMP-096 Gender / Marital Status drive leave eligibility @e2e @employee', async ({ page }) => {
    test.skip(envKey !== 'us3', 'US3 only: leave eligibility (QA Auto organisation Leave) is built on US3.');
    needsYes('E2E-EMP-096', 'leave policy change: QA Auto leave types with eligibility Female / Married / All; changes the employee\'s Gender / Marital Status');
    expected('Empty gender = "None": only "All" types apply; Female/Married types apply after update (policy value "separated" lower-case vs "Separated" — observation)');
    await signIn(page, 'qaAdmin');
    const name = needData('E2E_ELIGIBILITY_EMPLOYEE', 'QA Auto employee with Gender empty');
    const femaleType = needData('E2E_FEMALE_LEAVE_TYPE', 'QA Auto leave type eligible for Female / Married only');
    const allType = needData('E2E_ALL_LEAVE_TYPE', 'QA Auto leave type eligible for All');
    const balance = async () => { await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance'); await page.getByPlaceholder(/Search/i).first().fill(name).catch(() => {}); await page.keyboard.press('Enter'); await pause(page, 3000); return (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).replace(/\s+/g, ' '); };
    // 1. Gender empty → Leave Balance
    const b1 = await balance();
    // 2. Gender Female, Marital Married → Leave Balance
    const form = await openTabOf(page, name, 'Personal');
    await form.choose('Gender', 'Female'); await form.choose('Marital Status', 'Married');
    const msg = await press(page, /^Update$/, 90_000);
    const b2 = await balance();
    actual(`Before: All type ${b1.includes(allType)}, Female/Married type ${b1.includes(femaleType)}; update "${msg}"; after: All ${b2.includes(allType)}, Female/Married ${b2.includes(femaleType)}.`);
    expect(b1).toContain(allType); expect(b1).not.toContain(femaleType);
    expect(b2).toContain(femaleType);
  });

  test('E2E-EMP-097 Missing DOB / Confirmation Date blocks date-anchored leave @e2e @employee', async ({ page }) => {
    test.skip(envKey !== 'us3', 'US3 only: date-anchored leave (QA Auto organisation Leave) is built on US3.');
    needsYes('E2E-EMP-097', 'leave policy change: QA Auto leave type anchored on Date of Birth; saves the employee\'s DOB');
    expected('Without the date: no credit for that leave type; after DOB saved: credited per policy');
    await signIn(page, 'qaAdmin');
    const name = needData('E2E_NO_DOB_EMPLOYEE', 'QA Auto employee without Date of Birth');
    const type = needData('E2E_BIRTHDAY_LEAVE_TYPE', 'QA Auto leave type anchored on Date of Birth');
    const credit = async () => { await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance'); await page.getByPlaceholder(/Search/i).first().fill(name).catch(() => {}); await page.keyboard.press('Enter'); await pause(page, 3000); return ((await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).replace(/\s+/g, ' ').match(new RegExp(`${type}[^0-9]*(\\d+(?:\\.\\d+)?)`)) || [])[1] || '0'; };
    // 1. Without DOB → Leave Balance
    const c1 = await credit();
    // 2. Add DOB → Leave Balance
    const form = await openTabOf(page, name, 'Personal');
    await setDob(page, form, yearsAgo(28, -10));
    const msg = await press(page, /^Update$/, 90_000);
    const c2 = await credit();
    actual(`${type}: without DOB ${c1}; DOB saved "${msg}"; after ${c2}.`);
    expect(Number(c1)).toBe(0);
    expect(Number(c2)).toBeGreaterThan(0);
  });

  // ---------------- Professional ----------------

  test('E2E-EMP-098 Add education with document @e2e @employee', async ({ page }) => {
    expected('Upload Document becomes View; "Success — Added successfully"; row in Education table (Degree/Diploma · University · Specialization · Completion · View Document)');
    await signIn(page, 'qaAdmin');
    const name = envVal('E2E_EDIT_EMPLOYEE') || await qaEmployee(page);
    const form = await openTabOf(page, name, 'Professional');
    const degree = `QA Auto Degree ${stamp()}`;
    // 1. + Add Education  2. Fields; Completion "Pick a Date"
    await page.getByRole('button', { name: /Add Education/i }).first().click();
    await (await form.controlUnder('Degree/Diploma', 'input')).fill(degree);
    await (await form.controlUnder('University', 'input')).fill('QA Auto University');
    await (await form.controlUnder('Specialization', 'input')).fill('Testing');
    await pickDate(page, await form.controlUnder('Completion', 'button, input'), new Date(2020, 4, 15)); await page.keyboard.press('Escape');
    // 3. Upload a PDF
    await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input[type=file]').last().setInputFiles(testFile('qa-auto-degree.pdf', TINY_PDF));
    await pause(page, 3000);
    const view = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(/^View$/).first().isVisible().catch(() => false);
    // 4. + Add
    const msg = await press(page, /^\+?\s*Add$/, 30_000);
    const heads = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) thead').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
    const row = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').filter({ hasText: degree }).first().innerText().catch(() => '')).replace(/\s+/g, ' ');
    test.info().annotations.push({ type: 'Created data', description: `Education "${degree}" on ${name}` });
    actual(`Upload → View ${view}; toast "${msg}"; headers ${heads}; row ${row}.`);
    expect(view).toBe(true);
    expect(msg).toMatch(/Success[\s\S]*Added successfully/i);
    expect(heads).toMatch(/Degree\/Diploma[\s\S]*University[\s\S]*Specialization[\s\S]*Completion/i);
    expect(row).toContain('QA Auto University');
    expect(row).toMatch(/View Document/i);
  });

  test('E2E-EMP-099 Education without document / blanks @e2e @employee @negative @prod-safe', async ({ page }) => {
    expected('"Error — This field is required"; no row added');
    await signIn(page, 'qaAdmin');
    const name = await qaEmployee(page);
    const form = await openTabOf(page, name, 'Professional');
    const rows = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').count();
    const writes = await sentWatch(page);                                 // read-only case: nothing may be saved
    // 1. Text fields, no file, + Add
    await page.getByRole('button', { name: /Add Education/i }).first().click();
    await (await form.controlUnder('Degree/Diploma', 'input')).fill('QA Auto NoDoc');
    await (await form.controlUnder('University', 'input')).fill('QA Auto University');
    await (await form.controlUnder('Specialization', 'input')).fill('Testing');
    const noDoc = await press(page, /^\+?\s*Add$/, 10_000);
    // 2. Blank all, + Add
    for (const l of ['Degree/Diploma', 'University', 'Specialization']) await (await form.controlUnder(l, 'input')).fill('');
    const blank = await press(page, /^\+?\s*Add$/, 10_000);
    const after = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').count();
    await page.getByRole('button', { name: /^Cancel$/ }).last().click().catch(() => {});
    actual(`No document: "${noDoc || 'none'}"; all blank: "${blank || 'none'}"; rows ${rows} → ${after}.`);
    expect(noDoc).toMatch(/Error[\s\S]*This field is required/i);
    expect(blank).toMatch(/Error[\s\S]*This field is required/i);
    expect(after).toBe(rows);
    expect(writes).toEqual([]);
  });

  test('E2E-EMP-100 Cancel and tab switch discard @e2e @employee @negative @prod-safe', async ({ page }) => {
    expected('Cancel discards; tab switch discards without prompt (intended handling unclear OI-482)');
    await signIn(page, 'qaAdmin');
    const name = await qaEmployee(page);
    const form = await openTabOf(page, name, 'Professional');
    const rows = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').count();
    // 1. Fill, Cancel
    await page.getByRole('button', { name: /Add Education/i }).first().click();
    await (await form.controlUnder('Degree/Diploma', 'input')).fill('QA Auto Discard');
    await page.getByRole('button', { name: /^Cancel$/ }).last().click(); await page.waitForTimeout(800);
    const afterCancel = (await mainText(page)).includes('QA Auto Discard');
    // 2. Fill again, switch to Personal and back
    await page.getByRole('button', { name: /Add Education/i }).first().click();
    await (await form.controlUnder('Degree/Diploma', 'input')).fill('QA Auto Discard2');
    let prompt = false; page.once('dialog', async (d) => { prompt = true; await d.dismiss(); });
    await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText('Personal', { exact: true }).first().click(); await pause(page, 1500);
    await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText('Professional', { exact: true }).first().click(); await pause(page, 1500);
    const afterSwitch = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input').evaluateAll((els) => els.some((e) => e.value === 'QA Auto Discard2'));
    const after = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').count();
    actual(`After Cancel the text is ${afterCancel ? 'still shown' : 'gone'}; tab switch: prompt ${prompt}, form value ${afterSwitch ? 'kept' : 'discarded'} (OI-482); rows ${rows} → ${after}.`);
    expect(afterCancel).toBe(false);
    expect(after).toBe(rows);
  });

  test('E2E-EMP-101 Several uploads keep last file @e2e @employee', async ({ page }) => {
    expected('All uploads succeed; row keeps the last file');
    await signIn(page, 'qaAdmin');
    const name = envVal('E2E_EDIT_EMPLOYEE') || await qaEmployee(page);
    const form = await openTabOf(page, name, 'Professional');
    const degree = `QA Auto Multi ${stamp()}`;
    await page.getByRole('button', { name: /Add Education/i }).first().click();
    await (await form.controlUnder('Degree/Diploma', 'input')).fill(degree);
    await (await form.controlUnder('University', 'input')).fill('QA Auto University');
    await (await form.controlUnder('Specialization', 'input')).fill('Testing');
    await pickDate(page, await form.controlUnder('Completion', 'button, input'), new Date(2021, 2, 10)); await page.keyboard.press('Escape');
    // 1. Upload 4 PDFs one after another
    const ups = [];
    for (let i = 1; i <= 4; i++) {
      const mark = await startToasts(page);
      await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input[type=file]').last().setInputFiles(testFile(`qa-auto-edu-${i}.pdf`, TINY_PDF.replace('200 200', `20${i} 200`)));
      ups.push(await toastTexts(page, mark, 8000) || 'no message'); await page.waitForTimeout(1500);
    }
    // 2. + Add  3. View Document
    const msg = await press(page, /^\+?\s*Add$/, 30_000);
    test.info().annotations.push({ type: 'Created data', description: `Education "${degree}" on ${name}` });
    const row = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').filter({ hasText: degree }).first();
    const [popup] = await Promise.all([page.waitForEvent('popup', { timeout: 20_000 }).catch(() => null), row.getByText(/View Document/i).first().click().catch(() => {})]);
    const url = popup ? popup.url() : '';
    if (popup) await popup.close();
    actual(`Uploads: ${ups.join(' / ')}; add "${msg}"; View Document opens ${url || 'nothing'}.`);
    expect(ups.every((u) => !/error|fail/i.test(u))).toBe(true);
    expect(msg).toMatch(/Success/i);
    expect(url).toMatch(/qa-auto-edu-4/);
  });

  test('E2E-EMP-102 Add employment @e2e @employee', async ({ page }) => {
    expected('Row in Employment table (Company · Designation · From Date · To Date · View Document); record required fields and message (OI-491)');
    await signIn(page, 'qaAdmin');
    const name = envVal('E2E_EDIT_EMPLOYEE') || await qaEmployee(page);
    const form = await openTabOf(page, name, 'Professional');
    const company = `QA Auto Co ${stamp()}`;
    // 1. + Add Employment  2. Read fields; save with Company, Designation, From / To Date, document
    await page.getByRole('button', { name: /Add Employment/i }).first().click();
    const fields = (await mainText(page)).match(/[A-Za-z /]+\*/g) || [];
    const blank = await press(page, /^\+?\s*Add$/, 8000);
    await (await form.controlUnder('Company', 'input')).fill(company);
    await (await form.controlUnder('Designation', 'input')).fill('QA Analyst');
    await pickDate(page, await form.controlUnder('From Date', 'button, input'), new Date(2018, 0, 8)); await page.keyboard.press('Escape');
    await pickDate(page, await form.controlUnder('To Date', 'button, input'), new Date(2020, 11, 31)); await page.keyboard.press('Escape');
    await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input[type=file]').last().setInputFiles(testFile('qa-auto-employment.pdf', TINY_PDF)); await pause(page, 2500);
    const msg = await press(page, /^\+?\s*Add$/, 30_000);
    const row = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').filter({ hasText: company }).first().innerText().catch(() => '')).replace(/\s+/g, ' ');
    test.info().annotations.push({ type: 'Created data', description: `Employment "${company}" on ${name}` });
    actual(`Required marks: ${[...new Set(fields.map((f) => f.trim()))].join(', ')}; blank add "${blank || 'none'}" (OI-491); save "${msg}"; row ${row}.`);
    expect(row).toContain(company);
    expect(row).toContain('QA Analyst');
    expect(row).toMatch(/View Document/i);
  });
});
