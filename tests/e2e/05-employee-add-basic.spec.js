// ------------------------------------------------------------------
// E2E — Employee Profile › Add Employee Profile, Basic tab (E2E-EMP-047…068), approved 29-Nov-2026.
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md, "# Part: Employee Profile"
// (EMP-P-03, EMP-P-03-W1). Manual: UserManual/Manual/C03_Employee_Management.md.
// Added only — not run. Employee writes only in the QA Auto organisation (qaAdmin).
// - Creating an employee sends a welcome mail → needs yes + temp-mail inbox (never opened).
// - Refusal checks use @example.com and expect nothing to be saved.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, needsYes, startToasts, toastTexts, stamp, testFile, TINY_PNG, TINY_PDF } = require('../../utils/sanity');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { AllocationPage } = require('../../pages/ShiftPages');
const { createInbox } = require('../../utils/tempMail');
const { expectEmployeeAdded } = require('../../utils/employeeAdded');
const { envKey } = require('../../config/environments');
const { pickDate, dayLabel, addDays } = require('../../utils/datePicker');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { tenantMasters } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)

const LIST = '/app/employeeprofile/activeemployee';
const envVal = (k) => (process.env[k] || '').trim();
const MASTERS = {
  jobType: envVal('E2E_QA_JOBTYPE'), branch: envVal('E2E_QA_BRANCH'),
  designation: envVal('E2E_QA_DESIGNATION'), department: envVal('E2E_QA_DEPARTMENT'),
};
// the organisation's own Job Type / Branch / Designation / Department where the tester's Test Data names none
// (Organization lists; created when a list is empty) - never a fixed name (tester, 2-Dec-2026)
test.beforeAll(async ({ browser }) => { const own = await tenantMasters(browser, 'qaAdmin'); for (const k of Object.keys(MASTERS)) if (!MASTERS[k]) MASTERS[k] = own[k]; });
const REQUIRED_14 = ['Job Type', 'Title', 'First Name', 'Last Name', 'Full Name', 'Work Email', 'Branch', 'Designation', 'Department', 'Date of Join', 'Confirmation Date', 'Supervisor', 'Working hour', 'Work Permit'];

// ---------------- helpers (kept in this file: shared files are not edited) ----------------

function needData(key, what) { const v = envVal(key); test.skip(!v, `Test data: ${what} (.env ${key}).`); return v; }
const mainText = async (page) => (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).replace(/[ \t]+\n/g, '\n');
const exampleMail = () => `qa.auto.e2e.${stamp().toLowerCase()}@example.com`;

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
async function total(page) { const m = (await mainText(page)).match(/\d+\s*to\s*\d+\s*of\s*(\d+)/i); return m ? +m[1] : null; }
async function search(page, text) { await new EmployeeListPage(page).searchFor(text); await pause(page, 1500); }
function cardOf(page, name) { return page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(name, { exact: true }).first().locator('xpath=ancestor::div[3]'); }
const pencil = (card) => card.locator('[class*="pencil" i], [aria-label*="edit" i], button:has(svg)').last();
async function qaEmployee(page, n = 0) {
  await openList(page); await search(page, 'QA Auto');
  const names = [...new Set((await mainText(page)).split('\n').map((l) => l.trim()).filter((l) => /^QA Auto \S+/.test(l)))];
  test.skip(names.length <= n, `Test data: needs ${n + 1} "QA Auto" employee(s) in the QA organisation.`);
  return names[n];
}
async function openEdit(page, name) {
  await openList(page); await search(page, name);
  await pencil(cardOf(page, name)).click();
  await page.waitForURL(/editemployee/, { timeout: 120_000 }).catch(() => {});
  await pause(page, 4000);
}

async function openAdd(page) { const form = new AddEmployeePage(page); await openList(page); await form.open(); return form; }

/** Fills the Basic tab with valid QA values. autoId=false leaves the ID popup alone (closed by backdrop). */
async function fillValid(form, { lastName, email, autoId = true, doj = null, supervisorNA = true }) {
  const page = form.page;
  MASTERS.jobType = await form.chooseMaster('Job Type', MASTERS.jobType);
  let id = '';
  if (autoId) id = await form.acceptAutoGeneratedId(); else { await page.mouse.click(5, 5); await page.waitForTimeout(800); }
  await form.choose('Title', 'Ms.');
  await form.firstName.fill('QA'); await form.lastName.fill(lastName); await form.workEmail.fill(email);
  MASTERS.branch = await form.chooseMaster('Branch', MASTERS.branch); MASTERS.designation = await form.chooseMaster('Designation', MASTERS.designation); MASTERS.department = await form.chooseMaster('Department', MASTERS.department);
  if (doj) await pickDate(page, await form.controlUnder('Date of Join', 'button, input'), doj);
  else await form.pickDate('Date of Join', { day: new Date().getDate() });
  await page.keyboard.press('Escape');
  await form.pickDate('Confirmation Date', { monthsAhead: doj ? 4 : 3, day: 15 });
  if (supervisorNA) await form.tickSupervisorNotApplicable();
  await form.chooseFirst('Working hour').catch(() => {});
  await form.choose('Work Permit', 'Not Required');
  return id;
}
async function save(page, button = 'Add') {
  const mark = await startToasts(page);
  await page.getByRole('button', { name: button, exact: true }).last().click();
  return toastTexts(page, mark, 120_000, /Success|exists|error|select/i);
}
/** Read-only safety (these cases may run on Production): employee writes that slip through validation are counted and blocked. */
async function blockWrites(page) {
  const sent = [];
  await page.route(/\/v4\/.*employee/i, (route) => {
    if (['POST', 'PUT', 'PATCH'].includes(route.request().method())) { sent.push(route.request().url()); return route.abort(); }
    return route.continue();
  });
  return sent;
}
/** Labels that show "This field is required" under them. */
async function requiredLabels(page) {
  return page.evaluate(() => {
    const out = [];
    for (const m of [...document.querySelectorAll(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) *')].filter((e) => e.childElementCount === 0 && /This field is required/.test(e.textContent))) {
      let box = m.parentElement; let label = '';
      for (let i = 0; i < 4 && box && !label; i++, box = box.parentElement) {
        const l = [...box.querySelectorAll('label, p, span, div')].find((x) => x.childElementCount === 0 && /\S/.test(x.textContent) && !/This field is required/.test(x.textContent));
        if (l) label = l.textContent.replace('*', '').trim();
      }
      out.push(label);
    }
    return out;
  });
}

test.describe('E2E › Employee Profile › Add Employee (Basic)', () => {
  test.slow();

  test('E2E-EMP-047 Add Employee page: title, tab strip, only Basic usable @e2e @employee @prod-safe', async ({ page }) => {
    expected('Title Add Employee Profile (ⓘ); breadcrumb Employee › Active Employee › Add Employee; Basic active; Personal, Professional, Shift Preferences, Employee Documents, Dependents, Emergency Contacts, Separation, Notes greyed and not clickable; arrow reveals hidden tabs; Basic form shown');
    await signIn(page, 'qaAdmin');
    // 1. + Add Employee › Add Employee  2. Read title / breadcrumb
    const form = await openAdd(page);
    const text = await mainText(page);
    // 3. Click each other tab
    const moved = [];
    for (const tab of ['Personal', 'Professional', 'Shift Preferences', 'Employee Documents', 'Dependents', 'Emergency Contacts', 'Separation', 'Notes']) {
      const t = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(tab, { exact: true }).first();
      if (!(await t.isVisible().catch(() => false))) {
        // 4. Use the › scroll arrow
        await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByRole('button', { name: /›|next|scroll/i }).first().click().catch(() => {});
        await page.waitForTimeout(500);
      }
      await t.click({ timeout: 3000, force: true }).catch(() => {});
      await page.waitForTimeout(500);
      if (!(await form.firstName.isVisible().catch(() => false))) moved.push(tab);
    }
    actual(`Title ${/Add Employee Profile/.test(text) ? 'shown' : 'missing'}; breadcrumb ${/Employee\s*[›>\/]\s*Active Employee\s*[›>\/]\s*Add Employee/i.test(text) ? 'ok' : 'not found'}; tabs that opened something other than Basic: ${moved.join(', ') || 'none'}; Basic form ${await form.firstName.isVisible() ? 'shown' : 'NOT shown'}.`);
    expect(text).toMatch(/Add Employee Profile/);
    expect(text).toMatch(/Employee\s*[›>\/]\s*Active Employee\s*[›>\/]\s*Add Employee/i);
    expect(moved).toEqual([]);
    await expect(form.firstName).toBeVisible();
  });

  test('E2E-EMP-048 Date of Birth captured before onboarding is complete @e2e @employee @negative @prod-safe', async ({ page }) => {
    expected('Intended: Date of Birth captured before onboarding completes. Currently: not on Basic; record created without DOB; entered later on Personal (E2-E-03) — log as known difference');
    await signIn(page, 'qaAdmin');
    // 1. Look for Date of Birth on Basic (steps 2–3 use the E2E-EMP-064 record: Personal DOB empty)
    await openAdd(page);
    const onBasic = /Date of Birth/i.test(await mainText(page));
    actual(`Date of Birth on the Add Basic form: ${onBasic ? 'present' : 'absent'}.`);
    if (!onBasic) failureType('Known defect', 'E2-E-03 still present (Date of Birth not captured on Basic)');
    expect(onBasic).toBe(true);
  });

  test('E2E-EMP-049 Basic form inventory and defaults @e2e @employee @prod-safe', async ({ page }) => {
    expected('Upload Photo, Job Type* (+ Add New), Auto-Generate Employee ID (ticked), Prefix · Format · Suffix (empty), Title*, First Name*, Middle Name, Last Name*, Full Name*, Work Email*, Extension, Branch* / Designation* / Department* (+ Add New), Date of Join*, Confirmation Date*, Probation Period (read-only), Roles* (chip Employee), Weekend Holidays (empty), Tags, Supervisor* + Not Applicable (unticked), Subordinates, Working hour* (+ Add New), Shift Type (Fixed), Work Permit*; footer Self Onboarding, Add');
    await signIn(page, 'qaAdmin');
    // 1. Read every field, mark and default without typing
    const form = await openAdd(page);
    const text = await mainText(page);
    const labels = ['Upload Photo', 'Job Type', 'Auto-Generate Employee ID', 'Title', 'First Name', 'Middle Name', 'Last Name', 'Full Name', 'Work Email', 'Extension', 'Branch', 'Designation', 'Department', 'Date of Join', 'Confirmation Date', 'Probation Period', 'Roles', 'Weekend Holidays', 'Tags', 'Supervisor', 'Not Applicable', 'Subordinates', 'Working hour', 'Shift Type', 'Work Permit'];
    const missing = labels.filter((l) => !new RegExp(l, 'i').test(text));
    const autoTicked = await page.getByText('Auto-Generate Employee ID').first().locator('xpath=preceding::*[@role="checkbox" or self::input[@type="checkbox"]][1]').evaluate((e) => e.checked || e.getAttribute('aria-checked') === 'true' || e.getAttribute('data-state') === 'checked').catch(() => null);
    const naTicked = await page.getByText('Not Applicable', { exact: true }).first().locator('xpath=preceding::*[@role="checkbox" or self::input[@type="checkbox"]][1]').evaluate((e) => e.checked || e.getAttribute('aria-checked') === 'true' || e.getAttribute('data-state') === 'checked').catch(() => null);
    const roles = (await (await form.controlUnder('Roles', 'div, button, [role="combobox"]')).innerText().catch(() => '')).trim();
    const weekend = (await (await form.dropdown('Weekend Holidays')).innerText().catch(() => '')).trim();
    const shiftType = (await (await form.dropdown('Shift Type')).innerText().catch(() => '')).trim();
    const probationRO = await (await form.controlUnder('Probation Period', 'input')).evaluate((e) => e.readOnly || e.disabled).catch(() => null);
    const addNew = await page.getByText(/Add New/).count();
    const footer = ['Self Onboarding', 'Add'].filter((b) => !text.includes(b));
    actual(`Missing labels: ${missing.join(', ') || 'none'}; Auto-Generate ticked ${autoTicked}; Not Applicable ticked ${naTicked}; Roles "${roles}"; Weekend Holidays "${weekend}"; Shift Type "${shiftType}"; Probation read-only ${probationRO}; "+ Add New" links ${addNew}; footer missing ${footer.join(', ') || 'none'}.`);
    expect(missing).toEqual([]);
    expect(autoTicked).toBe(true);
    expect(naTicked).toBe(false);
    expect(roles).toMatch(/Employee/);
    expect(weekend).not.toMatch(/Saturday|Sunday/);
    expect(shiftType).toMatch(/Fixed/);
    expect(probationRO).toBe(true);
    expect(addNew).toBeGreaterThanOrEqual(5);
    expect(footer).toEqual([]);
  });

  test('E2E-EMP-050 Every dropdown\'s options @e2e @employee @prod-safe', async ({ page }) => {
    expected('Title Mr. · Ms. · Mrs. · Dr. · Prof.; masters = enabled values (disabled branch absent); Roles = organisation roles; Weekend Holidays = weekend policies; Tags or "No data"; Supervisor = employees of any role; Working hour as name + range; Shift Type Fixed; Work Permit Required · Not Required');
    await signIn(page, 'qaAdmin');
    const form = await openAdd(page);
    // 1. Open each list
    const opts = {};
    for (const l of ['Title', 'Branch', 'Designation', 'Department', 'Roles', 'Weekend Holidays', 'Tags', 'Supervisor', 'Subordinates', 'Working hour', 'Shift Type', 'Work Permit']) {
      opts[l] = (await form.options(l).catch(() => [])).filter((o) => !/Add New/i.test(o));
    }
    opts['Job Type'] = (await form.options('Job Type').catch(() => [])).filter((o) => !/Add New/i.test(o));
    await page.mouse.click(5, 5);
    const disabledBranch = envVal('E2E_DISABLED_BRANCH');
    actual(Object.entries(opts).map(([k, v]) => `${k}: ${v.length} (${v.slice(0, 6).join(' · ')}${v.length > 6 ? ' …' : ''})`).join('; '));
    expect(opts.Title).toEqual(['Mr.', 'Ms.', 'Mrs.', 'Dr.', 'Prof.']);
    expect(opts['Work Permit']).toEqual(['Required', 'Not Required']);
    expect(opts['Shift Type']).toContain('Fixed');
    for (const l of ['Job Type', 'Branch', 'Designation', 'Department', 'Roles', 'Supervisor']) expect(opts[l].length).toBeGreaterThan(0);
    expect(opts.Branch).toContain(MASTERS.branch);
    for (const w of opts['Working hour']) expect(w).toMatch(/\(\s*\d{1,2}:\d{2}\s*[AP]M\s*to\s*\d{1,2}:\d{2}\s*[AP]M\s*\)/i);
    if (disabledBranch) expect(opts.Branch).not.toContain(disabledBranch);
  });

  test('E2E-EMP-051 Weekend Holidays not pre-filled from branch @e2e @employee @prod-safe', async ({ page }) => {
    expected('Reference US3: stays empty. US13 3.7.8: pre-filled with the branch policy — environment difference');
    await signIn(page, 'qaAdmin');
    const form = await openAdd(page);
    // 1. Select a Branch with a weekend policy  2. Read Weekend Holidays
    MASTERS.branch = await form.chooseMaster('Branch', MASTERS.branch);
    await pause(page, 1500);
    const weekend = (await (await form.dropdown('Weekend Holidays')).innerText()).trim();
    const empty = !weekend || /^Select/i.test(weekend);
    actual(`Server ${envKey}: Weekend Holidays after choosing "${MASTERS.branch}" = "${weekend || 'empty'}".`);
    if (envKey === 'us3') expect(empty).toBe(true);
    else test.info().annotations.push({ type: 'Environment', description: `US13 / Production: Weekend Holidays ${empty ? 'empty' : 'pre-filled'} (environment difference)` });
  });

  test('E2E-EMP-052 Full Name composed and editable @e2e @employee @prod-safe', async ({ page }) => {
    expected('Full Name = "Mr. QA Auto Name"; editable; record whether a later First Name change recomposes it; red required mark remains after auto-fill (observation)');
    await signIn(page, 'qaAdmin');
    const form = await openAdd(page);
    // 1. Title "Mr.", First "QA", Last "Auto Name"
    await form.choose('Title', 'Mr.');
    await form.firstName.fill('QA'); await form.lastName.fill('Auto Name');
    await page.waitForTimeout(800);
    // 2. Read Full Name
    const full = await form.controlUnder('Full Name', 'input');
    const composed = await full.inputValue();
    // 3. Edit Full Name
    await full.fill('Mr. QA Auto Edited'); const edited = await full.inputValue();
    // 4. Change First Name
    await form.firstName.fill('QB'); await page.waitForTimeout(800);
    const afterFirst = await full.inputValue();
    actual(`Composed "${composed}"; after edit "${edited}"; after First Name change "${afterFirst}" (recomposes: ${afterFirst !== edited}).`);
    expect(composed).toBe('Mr. QA Auto Name');
    expect(edited).toBe('Mr. QA Auto Edited');
  });

  test('E2E-EMP-053 Probation Period calculation and Confirmation Date limit @e2e @employee @prod-safe', async ({ page }) => {
    expected('Days before Date of Join disabled; Probation "0 days", "7 days", "6 months"; Probation not editable');
    await signIn(page, 'qaAdmin');
    const form = await openAdd(page);
    const doj = new Date(2026, 8, 28);                                   // 28/09/2026
    // 1. Date of Join 28/09/2026
    await pickDate(page, await form.controlUnder('Date of Join', 'button, input'), doj); await page.keyboard.press('Escape');
    // 2. Confirmation Date — days before disabled?
    await (await form.controlUnder('Confirmation Date', 'button, input')).click();
    const cal = page.locator('[role="dialog"]').last();
    const selects = cal.locator('select'); if (await selects.count() >= 2) { await selects.nth(0).selectOption('8'); await selects.nth(1).selectOption('2026'); }
    const before = cal.locator(`button[aria-label*="${dayLabel(new Date(2026, 8, 27))}"]`).first();
    const beforeDisabled = (await before.count()) === 0 || await before.isDisabled() || /disabled/i.test(await before.getAttribute('class') || '');
    await page.keyboard.press('Escape');
    // 3. Same day; 05/10/2026; 28/03/2027
    const prob = await form.controlUnder('Probation Period', 'input');
    const seen = [];
    for (const d of [doj, new Date(2026, 9, 5), new Date(2027, 2, 28)]) {
      await pickDate(page, await form.controlUnder('Confirmation Date', 'button, input'), d); await page.keyboard.press('Escape');
      await page.waitForTimeout(600); seen.push(await prob.inputValue());
    }
    // 4. Try typing into Probation Period
    await prob.type('99', { timeout: 2000 }).catch(() => {});
    const typed = await prob.inputValue();
    actual(`27/09/2026 disabled: ${beforeDisabled}; Probation: ${seen.map((s) => `"${s}"`).join(', ')}; after typing "${typed}".`);
    expect(beforeDisabled).toBe(true);
    expect(seen[0]).toMatch(/^0 days?$/i);
    expect(seen[1]).toMatch(/^7 days?$/i);
    expect(seen[2]).toMatch(/^6 months?$/i);
    expect(typed).toBe(seen[2]);
  });

  test('E2E-EMP-054 Empty save: 14 required fields @e2e @employee @negative @prod-safe', async ({ page }) => {
    expected('Nothing sent; "This field is required" under Job Type, Title, First Name, Last Name, Full Name, Work Email, Branch, Designation, Department, Date of Join, Confirmation Date, Supervisor, Working hour, Work Permit (14); Roles not flagged; Working hour mandatory today');
    await signIn(page, 'qaAdmin');
    await openAdd(page);
    // 1. Click Add with nothing filled
    const sent = await blockWrites(page);
    await page.getByRole('button', { name: 'Add', exact: true }).last().click();
    await pause(page, 2500);
    const flagged = await requiredLabels(page);
    actual(`${flagged.length} "This field is required" message(s): ${flagged.join(', ')}; requests sent: ${sent.length}.`);
    expect(sent).toEqual([]);
    expect(flagged.length).toBe(14);
    for (const l of REQUIRED_14) expect(flagged.some((f) => f.toLowerCase().startsWith(l.toLowerCase()))).toBe(true);
    expect(flagged.some((f) => /^Roles/i.test(f))).toBe(false);
  });

  test('E2E-EMP-055 Invalid Work Email @e2e @employee @negative @prod-safe', async ({ page }) => {
    expected('Field red; tooltip "Invalid email format"; nothing sent');
    await signIn(page, 'qaAdmin');
    const form = await openAdd(page);
    await fillValid(form, { lastName: `Auto Mail ${stamp()}`, email: 'notanemail', autoId: false });
    const sent = await blockWrites(page);
    // 1. Work Email "notanemail"  2. Add  3. Hover the red field
    await page.getByRole('button', { name: 'Add', exact: true }).last().click(); await pause(page, 2000);
    await form.workEmail.hover();
    const tip = await page.getByText('Invalid email format').first().isVisible({ timeout: 8000 }).catch(() => false);
    const red = await form.workEmail.evaluate((e) => /239, 68, 68|220, 38, 38|255, 0, 0/.test(getComputedStyle(e).borderColor));
    actual(`Tooltip "Invalid email format" ${tip ? 'shown' : 'NOT shown'}; field red ${red}; requests sent ${sent.length}.`);
    expect(tip).toBe(true);
    expect(red).toBe(true);
    expect(sent).toEqual([]);
  });

  test('E2E-EMP-056 Duplicate Work Email @e2e @employee @negative', async ({ page }) => {
    expected('Toast "Error — Email already exists"; form stays open with values; no new card');
    await signIn(page, 'qaAdmin');
    // E-mail of an existing QA Auto employee (read from its record)
    const name = await qaEmployee(page);
    await openEdit(page, name);
    const used = await page.getByPlaceholder('Enter Official Email').inputValue();
    test.skip(!used, 'Test data: could not read the existing employee\'s Work Email.');
    await openList(page); const before = await total(page);
    // 1. Fill a valid form with that email  2. Add
    const form = await openAdd(page);
    await fillValid(form, { lastName: `Auto Dup ${stamp()}`, email: used });
    const msg = await save(page);
    const stays = await form.firstName.isVisible().catch(() => false) && (await form.workEmail.inputValue()) === used;
    await openList(page); const after = await total(page);
    actual(`Toast "${msg || 'none'}"; form kept with values ${stays}; total ${before} → ${after}.`);
    expect(msg).toMatch(/Email already exists/i);
    expect(stays).toBe(true);
    expect(after).toBe(before);
  });

  test('E2E-EMP-057 Supervisor required unless Not Applicable @e2e @employee @negative', async ({ page, browser }) => {
    needsYes('E2E-EMP-057', 'step 2 creates a QA Auto employee → welcome e-mail (temp-mail inbox)');
    expected('Step 1: Supervisor "This field is required". Step 2: requirement satisfied (reference build once not — OI-495; record)');
    await signIn(page, 'qaAdmin');
    const ctx = await browser.newContext();
    try {
      const mail = (await createInbox(ctx)).address;
      const form = await openAdd(page);
      const supLast = `Auto Sup ${stamp()}`; await fillValid(form, { lastName: supLast, email: mail, supervisorNA: false });
      // 1. Add with Not Applicable unticked
      await page.getByRole('button', { name: 'Add', exact: true }).last().click(); await pause(page, 2000);
      const flagged = await requiredLabels(page);
      // 2. Tick Not Applicable; Add
      await form.tickSupervisorNotApplicable();
      const msg = await save(page);
      test.info().annotations.push({ type: 'Created data', description: `QA Auto Sup employee (${mail})` });
      actual(`Step 1 flagged: ${flagged.join(', ') || 'none'}; step 2 "${msg || 'none'}" (OI-495).`);
      expect(flagged.some((f) => /^Supervisor/i.test(f))).toBe(true);
      await expectEmployeeAdded(page, { message: msg, name: `QA ${supLast}` });
    } finally { await ctx.close(); }
  });

  test('E2E-EMP-058 Work Permit Required needs a document @e2e @employee @negative @prod-safe', async ({ page }) => {
    expected('Upload Document* appears only for Required; Add without document does nothing, nothing highlighted (OI-472; intended a required message); Not Required hides the upload');
    await signIn(page, 'qaAdmin');
    const form = await openAdd(page);
    await fillValid(form, { lastName: `Auto Permit ${stamp()}`, email: exampleMail(), autoId: false });
    const before = /Upload Document/i.test(await mainText(page));
    // 1. Work Permit Required
    await form.choose('Work Permit', 'Required'); await page.waitForTimeout(800);
    const shown = /Upload Document/i.test(await mainText(page));
    // 2. Add without a file
    const sent = await blockWrites(page);
    await page.getByRole('button', { name: 'Add', exact: true }).last().click(); await pause(page, 2500);
    const msg = (await requiredLabels(page)).join(', ');
    // 3. Attach a PDF; switch to Not Required
    await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input[type=file]').last().setInputFiles(testFile('qa-auto-permit.pdf', TINY_PDF)).catch(() => {});
    await form.choose('Work Permit', 'Not Required'); await page.waitForTimeout(800);
    const hidden = !/Upload Document/i.test(await mainText(page));
    actual(`Upload Document before ${before}, with Required ${shown}; Add without file: requests ${sent.length}, required messages "${msg || 'none'}" (OI-472); Not Required hides upload ${hidden}.`);
    expect(before).toBe(false);
    expect(shown).toBe(true);
    expect(sent).toEqual([]);
    expect(hidden).toBe(true);
    if (!msg) failureType('Known defect', 'OI-472 still present (no required message for the missing work permit document)');
    expect(msg).toMatch(/Upload Document/i);
  });

  test('E2E-EMP-059 Upload Photo hint and file checks @e2e @employee @prod-safe', async ({ page }) => {
    expected('Hint "PNG, JPEG, SVG (Max 5MB)" (size hint 1200×300); valid PNG previewed; intended: gif / >5 MB / non-image refused — currently accepted (OI-471), record');
    await signIn(page, 'qaAdmin');
    await openAdd(page);
    // 1. Read the hint
    const text = await mainText(page);
    const input = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input[type=file]').first();
    // 2. Valid PNG < 5 MB
    const mark = await startToasts(page);
    await input.setInputFiles(testFile('qa-auto-photo.png', TINY_PNG)); await pause(page, 1500);
    const preview = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) img[src^="blob:"], :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) img[src^="data:"]').count();
    // 3. .gif, 6 MB JPEG, renamed .txt → .png
    const res = {};
    for (const [n, c] of [['qa-auto.gif', Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;', 'latin1')], ['qa-auto-big.jpg', Buffer.alloc(6 * 1024 * 1024, 0xff)], ['qa-auto-text.png', 'not an image']]) {
      const m = await startToasts(page);
      await input.setInputFiles(testFile(n, c)); res[n] = await toastTexts(page, m, 5000) || 'no message';
    }
    await toastTexts(page, mark, 500);
    actual(`Hint ${/PNG, JPEG, SVG\s*\(Max 5MB\)/i.test(text) ? 'shown' : 'NOT shown'}, size hint ${/1200\s*[x×]\s*300/i.test(text) ? 'shown' : 'not shown'}; PNG preview ${preview > 0}; ${Object.entries(res).map(([k, v]) => `${k}: ${v}`).join('; ')} (OI-471, nothing saved).`);
    expect(text).toMatch(/PNG, JPEG, SVG\s*\(Max 5MB\)/i);
    expect(preview).toBeGreaterThan(0);
    const refused = Object.values(res).every((v) => /invalid|not allowed|only|size|large|format/i.test(v));
    if (!refused) failureType('Known defect', 'OI-471 still present (gif / >5 MB / non-image accepted)');
    expect(refused).toBe(true);
  });

  test('E2E-EMP-060 Optional fields saved @e2e @employee', async ({ page, browser }) => {
    needsYes('E2E-EMP-060', 'creates a QA Auto employee → welcome e-mail (temp-mail inbox); sets a QA Auto subordinate');
    expected('Optional values saved and shown on edit (Subordinates: see E2E-EMP-080 — not pre-selected); subordinate gets this employee as supervisor');
    await signIn(page, 'qaAdmin');
    const sub = await qaEmployee(page);
    const ctx = await browser.newContext();
    try {
      const mail = (await createInbox(ctx)).address; const last = `Auto Opt ${stamp()}`;
      const form = await openAdd(page);
      await fillValid(form, { lastName: last, email: mail });
      // 1. Middle Name, Extension, Tags, Subordinates, Weekend Holidays
      await (await form.controlUnder('Middle Name', 'input')).fill('Middle');
      await (await form.controlUnder('Extension', 'input')).fill('321');
      const tag = await form.chooseFirst('Tags').catch(() => '');
      await form.choose('Subordinates', sub).catch(() => {});
      const weekend = await form.chooseFirst('Weekend Holidays').catch(() => '');
      await page.keyboard.press('Escape');
      // 2. Add
      const msg = await save(page);
      test.info().annotations.push({ type: 'Created data', description: `QA ${last} with subordinate ${sub}` });
      // 3. Open pencil
      await openEdit(page, `QA Middle ${last}`).catch(() => openEdit(page, `QA ${last}`));
      const text = await mainText(page);
      const middle = await (await form.controlUnder('Middle Name', 'input')).inputValue().catch(() => '');
      const ext = await (await form.controlUnder('Extension', 'input')).inputValue().catch(() => '');
      // subordinate's supervisor
      await openEdit(page, sub);
      const supervisor = (await (await form.dropdown('Supervisor')).innerText().catch(() => '')).trim();
      actual(`Save "${msg}"; edit: Middle "${middle}", Extension "${ext}", Tag "${tag}" ${text.includes(tag) ? 'shown' : 'not shown'}, Weekend "${weekend}" ${text.includes(weekend) ? 'shown' : 'not shown'}; ${sub}'s Supervisor "${supervisor}".`);
      await expectEmployeeAdded(page, { message: msg, name: last });
      expect(middle).toBe('Middle');
      expect(ext).toBe('321');
      if (tag) expect(text).toContain(tag);
      if (weekend) expect(text).toContain(weekend);
      expect(supervisor).toContain(last);
    } finally { await ctx.close(); }
  });

  test('E2E-EMP-061 Manual Employee ID and missing ID @e2e @employee @negative', async ({ page, browser }) => {
    needsYes('E2E-EMP-061', 'step 3 creates a QA Auto employee with manual ID → welcome e-mail (temp-mail inbox)');
    expected('Step 2: nothing sent, no message on reference build (US13 3.7.14: toast "Please select employee ID format") — OI-467. Step 3: saved with ID QAA901, marked not auto-generated');
    await signIn(page, 'qaAdmin');
    const manualId = envVal('E2E_MANUAL_ID') || 'QAA901';
    const ctx = await browser.newContext();
    try {
      const mail = (await createInbox(ctx)).address; const last = `Auto Manual ${stamp()}`;
      const form = await openAdd(page);
      // 1. Job Type, dismiss popup by backdrop  2. Untick Auto-Generate, Format empty, fill all else, Add
      await fillValid(form, { lastName: last, email: mail, autoId: false });
      await page.getByText('Auto-Generate Employee ID').first().click();
      const sent = [];
      page.on('request', (r) => { if (['POST'].includes(r.method()) && /\/v4\/.*employee/i.test(r.url())) sent.push(r.url()); });
      const msg1 = await save(page);
      const sentStep2 = sent.length;
      // 3. Type the ID in Format, Add
      await (await form.controlUnder('Format', 'input')).fill(manualId);
      const msg2 = await save(page);
      test.info().annotations.push({ type: 'Created data', description: `QA ${last} with manual ID ${manualId}` });
      await openList(page); await search(page, `QA ${last}`);
      const card = (await cardOf(page, `QA ${last}`).innerText().catch(() => '')).trim();
      actual(`Step 2: requests ${sentStep2}, message "${msg1 || 'none'}" (OI-467); step 3: "${msg2 || 'none'}"; card: ${card.replace(/\n+/g, ' | ')}.`);
      expect(sentStep2).toBe(0);
      await expectEmployeeAdded(page, { message: msg2, name: `QA ${last}` });
      expect(card).toContain(manualId);
    } finally { await ctx.close(); }
  });

  test('E2E-EMP-062 Duplicate Employee ID refused @e2e @employee @negative', async ({ page }) => {
    expected('Toast "Error — Employee id already exists"; form stays; no new card');
    await signIn(page, 'qaAdmin');
    const usedId = envVal('E2E_MANUAL_ID') || 'QAA901';
    await openList(page); await search(page, usedId);
    test.skip(!(await mainText(page)).includes(usedId), `Test data: no employee with ID ${usedId} yet (E2E-EMP-061 first).`);
    await openList(page); const before = await total(page);
    // 1. New form with manual ID  2. Add
    const form = await openAdd(page);
    await fillValid(form, { lastName: `Auto DupId ${stamp()}`, email: exampleMail(), autoId: false });
    await page.getByText('Auto-Generate Employee ID').first().click();
    await (await form.controlUnder('Format', 'input')).fill(usedId);
    const msg = await save(page);
    const stays = await form.firstName.isVisible().catch(() => false);
    await openList(page); const after = await total(page);
    actual(`Toast "${msg || 'none'}"; form stays ${stays}; total ${before} → ${after}.`);
    expect(msg).toMatch(/Employee id already exists/i);
    expect(stays).toBe(true);
    expect(after).toBe(before);
  });

  test('E2E-EMP-063 Work Email kept through later interactions @e2e @employee @negative @prod-safe', async ({ page }) => {
    expected('Work Email unchanged (OI-473 regression check)');
    await signIn(page, 'qaAdmin');
    const form = await openAdd(page);
    const mail = exampleMail();
    // 1. Enter Work Email
    await form.workEmail.fill(mail);
    // 2. Job Type + click ID, change Branch, open other dropdowns
    MASTERS.jobType = await form.chooseMaster('Job Type', MASTERS.jobType); await form.acceptAutoGeneratedId().catch(() => page.mouse.click(5, 5));
    await form.chooseFirst('Branch'); MASTERS.branch = await form.chooseMaster('Branch', MASTERS.branch);
    for (const l of ['Designation', 'Department', 'Roles', 'Working hour']) await form.options(l).catch(() => {});
    // 3. Re-read Work Email
    const after = await form.workEmail.inputValue();
    actual(`Work Email "${mail}" → "${after}".`);
    expect(after).toBe(mail);
  });

  test('E2E-EMP-064 Add a valid employee end to end (WF-30) @e2e @employee', async ({ page, browser }) => {
    needsYes('E2E-EMP-064', 'creates "QA Auto Emp1"-style employee → welcome e-mail (temp-mail inbox)');
    expected('Toast "Success — Employee Added Successfully"; redirect to Active; new card with ID without hyphens; pager +1; Leave Balance shows system leave types (Casual 12, Sick 12)');
    await signIn(page, 'qaAdmin');
    const ctx = await browser.newContext();
    try {
      const mail = (await createInbox(ctx)).address; const last = `Auto Emp ${stamp()}`;
      await openList(page); const before = await total(page);
      // 1. Fill all fields (auto ID)  2. Add
      const form = await openAdd(page);
      const id = await fillValid(form, { lastName: last, email: mail });
      const msg = await save(page);
      test.info().annotations.push({ type: 'Created data', description: `QA ${last} (${id})` });
      await page.waitForURL(/activeemployee\/?$/, { timeout: 60_000 }).catch(() => {});
      const url = page.url();
      await openList(page); const after = await total(page);
      await search(page, `QA ${last}`);
      const card = (await cardOf(page, `QA ${last}`).innerText().catch(() => '')).trim();
      await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
      await page.getByPlaceholder(/Search/i).first().fill(`QA ${last}`).catch(() => {}); await page.keyboard.press('Enter'); await pause(page, 3000);
      const balance = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').filter({ hasText: last }).first().innerText().catch(() => '')).replace(/\s+/g, ' ');
      actual(`Toast "${msg}"; URL after save ${url}; ID ${id}; card: ${card.replace(/\n+/g, ' | ')}; total ${before} → ${after}; Leave Balance: ${balance || 'not read'}.`);
      await expectEmployeeAdded(page, { message: msg, name: `QA ${last}` });
      expect(url).toMatch(/\/activeemployee\/?$/);
      expect(card).toContain(id.replace(/-/g, ''));
      expect(after).toBe(before + 1);
      expect(balance).toMatch(/Casual[^0-9]*12/i);
      expect(balance).toMatch(/Sick[^0-9]*12/i);
    } finally { await ctx.close(); }
  });

  test('E2E-EMP-065 New employee appears in dependent modules @e2e @employee', async ({ page }) => {
    expected('Employee listed everywhere (Supervisor list, project member picker, Recruiter / Hiring Manager / Interviewer pickers, Dashboard Employees Directory, Structure, Employee Report); seat count +1; Structure shows the reporting line');
    await signIn(page, 'qaAdmin');
    const name = needData('E2E_EMP1_EMPLOYEE', 'name of the employee created in E2E-EMP-064 ("QA Auto Emp1")');
    const seen = {};
    const pickerHas = async (label) => { const t = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).join('\n'); await page.keyboard.press('Escape'); seen[label] = t.includes(name); };
    // 1. Another employee's Supervisor list (Add form, nothing saved)
    const form = await openAdd(page);
    await (await form.dropdown('Supervisor')).click(); await pause(page, 1000); await pickerHas('Supervisor list');
    // 2. Timesheets project member picker
    await openMenu(page, 'Timesheets', 'Projects?', '/app/timesheets/projects');
    await page.getByRole('button', { name: /Add|Create|New/i }).first().click().catch(() => {}); await pause(page, 1500);
    await page.locator('[role=dialog]').last().getByRole('combobox').last().click().catch(() => {}); await pause(page, 1000); await pickerHas('Project members');
    await page.keyboard.press('Escape');
    // 3. Recruitment Recruiter / Hiring Manager / Interviewer pickers
    await openMenu(page, 'ATS|Recruitment', 'Jobs?|Job Openings?', '/app/ats/jobs');
    await page.getByRole('button', { name: /Add|Create|New/i }).first().click().catch(() => {}); await pause(page, 2000);
    const boxes = page.getByRole('combobox');
    for (let i = 0; i < Math.min(await boxes.count(), 8); i++) {
      await boxes.nth(i).click().catch(() => {}); await page.waitForTimeout(500);
      const t = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).join('\n'); await page.keyboard.press('Escape');
      if (t.includes(name)) { seen['Recruitment pickers'] = true; break; }
    }
    seen['Recruitment pickers'] = !!seen['Recruitment pickers'];
    // 4. Dashboard Employees Directory
    await openMenu(page, null, 'Dashboard', '/app/dashboard'); seen['Employees Directory'] = (await mainText(page)).includes(name);
    // 5. Structure
    await openMenu(page, 'Organization', 'Structure', '/app/organization/structure'); await pause(page, 3000);
    seen.Structure = (await mainText(page)).includes(name);
    // 6. Billing seats (recorded)  7. Employee Report
    await openMenu(page, null, 'Billing', '/app/billing'); const seats = ((await mainText(page)).match(/(?:Seats?|Licen[cs]es?)[^\d\n]{0,30}(\d+)/i) || [])[1];
    await openMenu(page, 'Reports?', 'Employee Report', '/app/reports/employee'); await pause(page, 3000);
    seen['Employee Report'] = (await mainText(page)).includes(name);
    actual(`${Object.entries(seen).map(([k, v]) => `${k}: ${v ? 'listed' : 'NOT listed'}`).join('; ')}; Billing seats ${seats ?? 'not read'} (+1 compared by hand with the count before E2E-EMP-064).`);
    for (const [, v] of Object.entries(seen)) expect(v).toBe(true);
  });

  test('E2E-EMP-066 Future joiner not offered for shift allocation @e2e @employee', async ({ page, browser }) => {
    needsYes('E2E-EMP-066', 'creates "QA Auto Future" (Date of Join +7 days) → welcome e-mail (temp-mail inbox)');
    expected('Not offered before DOJ; offered from DOJ');
    await signIn(page, 'qaAdmin');
    const shift = needData('E2E_QA_SHIFT', 'a shift of the QA Auto organisation with open demand');
    const ctx = await browser.newContext();
    try {
      const mail = (await createInbox(ctx)).address; const last = `Auto Future ${stamp()}`; const doj = addDays(new Date(), 7);
      const form = await openAdd(page);
      await fillValid(form, { lastName: last, email: mail, doj });
      const msg = await save(page);
      test.info().annotations.push({ type: 'Created data', description: `QA ${last} (DOJ ${doj.toDateString()})` });
      // 1. Allocation list for a date before DOJ  2. On/after DOJ
      const alloc = new AllocationPage(page);
      await alloc.openManual(); await alloc.filter(shift, addDays(doj, -2));
      const before = (await alloc.offeredEmployees().catch(() => [])).some((t) => t.includes(last));
      await page.keyboard.press('Escape');
      await alloc.openManual(); await alloc.filter(shift, doj);
      const onDoj = (await alloc.offeredEmployees().catch(() => [])).some((t) => t.includes(last));
      await page.keyboard.press('Escape');
      actual(`Add "${msg}"; offered on ${addDays(doj, -2).toDateString()}: ${before}; on DOJ ${doj.toDateString()}: ${onDoj}.`);
      expect(before).toBe(false);
      expect(onDoj).toBe(true);
    } finally { await ctx.close(); }
  });

  test('E2E-EMP-067 No working hours: first employee blocked; Add New unblocks @e2e @employee @negative', async ({ page, browser }) => {
    needsYes('E2E-EMP-067', 'uses a new QA Auto organisation / account without Working hours; creates a working hour and an employee');
    expected('List empty; employee cannot be added without it; after inline creation it is selected and Add works');
    // Admin of a new QA Auto organisation with no Working hours
    await signInAs(page, 'E2E_NEW_ORG', 'Admin of a new QA Auto organisation without Working hours');
    const ctx = await browser.newContext();
    try {
      const form = new AddEmployeePage(page); await form.open();
      // 1. Open Add form  2. Open Working hour list
      const options = (await form.options('Working hour')).filter((o) => !/Add New/i.test(o));
      const mail = (await createInbox(ctx)).address; const last = `Auto Wh ${stamp()}`;
      await form.choose('Job Type', (await form.options('Job Type')).find((o) => !/Add New/i.test(o)) || '');
      await form.acceptAutoGeneratedId().catch(() => page.mouse.click(5, 5));
      await form.choose('Title', 'Ms.'); await form.firstName.fill('QA'); await form.lastName.fill(last); await form.workEmail.fill(mail);
      for (const l of ['Branch', 'Designation', 'Department']) await form.chooseFirst(l);
      await form.pickDate('Date of Join', { day: new Date().getDate() }); await form.pickDate('Confirmation Date', { monthsAhead: 3, day: 15 });
      await form.tickSupervisorNotApplicable(); await form.choose('Work Permit', 'Not Required');
      const blocked = await save(page);
      const flagged = (await requiredLabels(page)).join(', ');
      // 3. + Add New → "QA Auto WH" and save the employee
      await (await form.dropdown('Working hour')).click(); await page.locator('[cmdk-item], [role=option], button').filter({ hasText: /^\s*\+?\s*Add New\s*$/i }).filter({ visible: true }).first().click();
      const dlg = page.locator('[role=dialog]').last();
      await dlg.locator('input').first().fill(`QA Auto WH ${stamp()}`);
      const mark = await startToasts(page); await dlg.getByRole('button', { name: /^(Add|Save|Submit)$/i }).last().click();
      const whMsg = await toastTexts(page, mark, 30_000);
      const selected = (await (await form.dropdown('Working hour')).innerText()).trim();
      const added = await save(page);
      test.info().annotations.push({ type: 'Created data', description: `New organisation: working hour "QA Auto WH", employee QA ${last}` });
      actual(`Working hour options ${options.length}; Add without it: "${blocked || 'no toast'}", flagged ${flagged}; inline create "${whMsg}", selected "${selected}"; Add "${added}".`);
      expect(options).toEqual([]);
      expect(flagged).toMatch(/Working hour/i);
      expect(selected).toMatch(/QA Auto WH/);
      await expectEmployeeAdded(page, { message: added, name: `QA ${last}` });
    } finally { await ctx.close(); }
  });

  test('E2E-EMP-068 Self Onboarding @e2e @employee', async ({ page, browser }) => {
    needsYes('E2E-EMP-068', 'Self Onboarding creates "QA Auto Self" and sends an e-mail (temp-mail inbox, never opened)');
    expected('Record what is saved and sent (OI-466; inbox not opened by automation); with a used ID: "Error — Employee id already exists"');
    await signIn(page, 'qaAdmin');
    const ctx = await browser.newContext();
    try {
      const mail = (await createInbox(ctx)).address; const last = `Auto Self ${stamp()}`;
      // 1. Click Self Onboarding
      let form = await openAdd(page);
      const id = await fillValid(form, { lastName: last, email: mail });
      const msg = await save(page, 'Self Onboarding');
      test.info().annotations.push({ type: 'Created data', description: `QA ${last} (${id}) via Self Onboarding` });
      await openList(page); await search(page, `QA ${last}`); const listed = (await mainText(page)).includes(last);
      // 2. Repeat with a used Employee ID
      form = await openAdd(page);
      await fillValid(form, { lastName: `Auto SelfDup ${stamp()}`, email: exampleMail(), autoId: false });
      await page.getByText('Auto-Generate Employee ID').first().click();
      await (await form.controlUnder('Format', 'input')).fill(id.replace(/-/g, ''));
      const dup = await save(page, 'Self Onboarding');
      actual(`Self Onboarding "${msg || 'none'}"; listed on Active ${listed} (OI-466 record); used ID: "${dup || 'none'}".`);
      expect(dup).toMatch(/Employee id already exists/i);
    } finally { await ctx.close(); }
  });
});
