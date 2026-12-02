// ------------------------------------------------------------------
// E2E — Organization › Branch (E2E-ORG-024…039), approved 29-Nov-2026
// (E2E_Test_Cases_v0.1.md, part "Organization (part 1)"). Added, not yet run.
// Manual: B01_Organization_Setup.md, ORG-P-02 (list, M1 Add, M2 Edit, M3 View, M4 Delete).
//
// Writes only in the QA Auto organisation ('qaAdmin'), branches "QA Auto Branch … <stamp>" with
// fictional data. "QA Auto Branch A" of E2E-ORG-028 is shared with the later cases via runState.
// Deletes, employee changes and time-zone moves need the tester's yes.
// ------------------------------------------------------------------
const {
  test, expect, expected, actual, failureType, signIn, openMenu, tableHeaders, tableRows, fieldLabels, redFields,
  needsYes, startToasts, toastTexts, field, fill, choose, clickAndRead, dialog, stamp,
} = require('../../utils/sanity');
const { readState, saveState } = require('../../utils/runState');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { logCleanup } = require('../../utils/timeTravel');
const { BranchPage } = require('../../pages/OrganizationSetupPages');
const { orgName } = require('../../config/environments');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const S = 'e2e-org-branch';
const IST = '(UTC+05:30) Chennai, Kolkata, Mumbai, New Delhi';
const STATUTORY = [/PF No/i, /TAN No/i, /ESI No/i, /LIN No/i, /GST No/i, /PAN No/i, /Registration Certificate/i];

// ---------------- helpers (only for this file) ----------------

async function openBranches(page, who = 'qaAdmin') {
  await signIn(page, who);
  await new BranchPage(page).open();
  await pause(page, 1500);
}

async function reloadList(page) {
  await new BranchPage(page).reload();
  await pause(page, 2500);
}

/** Opens Add Branch and returns the dialog. */
async function openAdd(page) {
  await new BranchPage(page).openAddForm();
  const d = dialog(page);
  await expect(d).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(800);
  return d;
}

/** Fills the seven required fields (and optional extras) with fictional QA data. */
async function fillBranch(d, name, extra = {}) {
  await fill(d, /Branch Name/i, name);
  await fill(d, /Address/i, 'QA Auto Street 1');
  await choose(d, /Time Zone/i, IST).catch(() => choose(d, /Time Zone/i));
  await choose(d, /^Country/i, 'India').catch(() => choose(d, /Country/i));
  await fill(d, /Contact/i, '9000000001');
  await fill(d, /City/i, extra.city || 'QA Auto City');
  await fill(d, /State/i, 'QA Auto State');
  if (extra.pincode) await fill(d, /Pincode/i, extra.pincode);
  if (extra.statutory) for (const re of STATUTORY) await fill(d, re, extra.statutory);
  if (extra.wh) await choose(d, /Default Working Hours/i, extra.wh).catch(() => choose(d, /Default Working Hours/i));
}

/** Adds a QA branch; returns { name, msg, created }. */
async function addBranch(page, label, extra) {
  const name = extra?.exactName || `QA Auto Branch ${label} ${stamp()}`;
  const d = await openAdd(page);
  await fillBranch(d, name, extra);
  const msg = await clickAndRead(d, /^Add$/i);
  await pause(page, 2000);
  const created = (await tableRows(page)).some((r) => r.includes(name));
  if (created) test.info().annotations.push({ type: 'Created data', description: `Branch ${name} in QA Auto` });
  return { name, msg, created };
}

/** Row of a branch by name. */
const rowOf = (page, name) => new BranchPage(page).row(name);

/** Pencil / trash of a row (trailing unlabelled column; row and cell scrolled into view). */
async function rowAction(page, name, kind) {
  return new BranchPage(page).rowAction(name, kind, { scrollRow: true });
}

/** Branch options in the Branch picker of Add Employee. */
async function addEmployeeBranches(page) {
  const form = new AddEmployeePage(page);
  await form.open();
  return form.options('Branch').catch(() => []);
}

/** Did the tester give a yes for this ID in this run? (optional clean-up step inside a normal test) */
function hasYes(id) {
  const yes = [process.env.SANITY_YES, process.env.REGRESSION_YES, process.env.RUN_YES].filter(Boolean).join(',').split(',').map((s) => s.trim().toUpperCase());
  return yes.includes('ALL') || yes.includes(id);
}

/** Branch A from E2E-ORG-028 (or a new one when that case did not run). */
async function branchA(page) {
  const { a } = readState(S);
  if (a && (await tableRows(page)).some((r) => r.includes(a))) return a;
  const b = await addBranch(page, 'A', { pincode: '600001' });
  expect(b.created, 'QA Auto Branch A created').toBe(true);
  saveState(S, { a: b.name });
  return b.name;
}

test.describe('E2E › Organization › Branch', () => {

  test('E2E-ORG-024 Branch list: columns, sort, contact format, pager, row actions at laptop width @e2e @org-branch @prod-safe', async ({ page }) => {
    expected('Title Branch with ⓘ; search "Search by Name and Press Enter"; Add Branch; columns Name, City (sortable), Country, Contact No ("+91…"), No Of Employees; pencil/trash in a trailing column reached by scrolling at 731 px; pager "1 to N of N", "Show 10".');
    // 1. Open
    await openBranches(page);
    const br = new BranchPage(page);
    const heads = await tableHeaders(page);
    const search = await br.searchBoxes.count();
    // 2. Sort Name and City
    const firstBefore = (await tableRows(page))[0] || '';
    await br.header(/^\s*Name/).click(); await pause(page, 1500);
    const afterName = (await tableRows(page))[0] || '';
    await br.header(/^\s*City/).click(); await pause(page, 1500);
    // 3. Contact No and No Of Employees
    const rows = await tableRows(page);
    const contactOk = rows.filter((r) => /\+\d{1,4}\s*[\d-]{6,}/.test(r)).length;
    // 4. 731 px: actions reached by scrolling
    await page.setViewportSize({ width: 731, height: 900 });
    await pause(page, 1000);
    const lastCell = br.firstRowLastCell;
    const inViewBefore = await lastCell.evaluate((el) => el.getBoundingClientRect().right <= window.innerWidth).catch(() => null);
    await lastCell.scrollIntoViewIfNeeded().catch(() => {});
    const actions = await br.iconsIn(lastCell).count();
    // 5. Pager
    const body = (await br.main.innerText()).replace(/\s+/g, ' ');
    actual(`Headers: ${heads.join(' | ')}; search ×${search}; first row before/after Name sort "${firstBefore.slice(0, 40)}" / "${afterName.slice(0, 40)}"; rows with dial code ${contactOk}/${rows.length}; at 731 px actions in view before scroll ${inViewBefore}, icons ${actions}; pager ${(body.match(/\d+ to \d+ of \d+/) || ['none'])[0]}, Show 10 ${/Show\s*10/.test(body)}.`);
    for (const c of [/Name/, /City/, /Country/, /Contact No/, /No Of Employees/]) expect(heads.join(' | ')).toMatch(c);
    expect(search).toBeGreaterThan(0);
    expect(contactOk).toBe(rows.length);
    expect(actions).toBeGreaterThanOrEqual(2);
    expect(body).toMatch(/1 to \d+ of \d+/);
    expect(body).toMatch(/Show\s*10/);
  });

  test('E2E-ORG-025 Search branches by name @e2e @org-branch @prod-safe', async ({ page }) => {
    expected('"QA Auto" + Enter shows only matching rows; "zzz" no rows; clearing restores the full list; typing without Enter does not filter.');
    await openBranches(page);
    const all = (await tableRows(page)).length;
    const box = new BranchPage(page).searchBox;
    // Typing without Enter
    await box.fill('QA Auto'); await pause(page, 2000);
    const noEnter = (await tableRows(page)).length;
    // 1. Enter
    await box.press('Enter'); await pause(page, 3000);
    const qa = await tableRows(page);
    // 2. zzz
    await box.fill('zzz'); await box.press('Enter'); await pause(page, 3000);
    const zzz = (await tableRows(page)).filter((r) => !/No (data|record|rows)/i.test(r)).length;
    // 3. Clear
    await box.fill(''); await box.press('Enter'); await pause(page, 3000);
    const cleared = (await tableRows(page)).length;
    actual(`All ${all}; typed without Enter ${noEnter}; "QA Auto" ${qa.length} (${qa.filter((r) => !/QA Auto/i.test(r)).length} not matching); "zzz" ${zzz}; cleared ${cleared}.`);
    test.skip(!qa.length, 'Test data: no "QA Auto" branch in this organisation.');
    expect(noEnter).toBe(all);
    expect(qa.every((r) => /QA Auto/i.test(r))).toBe(true);
    expect(zzz).toBe(0);
    expect(cleared).toBe(all);
  });

  test('E2E-ORG-026 View Branch: read-only details and Close @e2e @org-branch @prod-safe', async ({ page }) => {
    expected('Clicking the name opens View Branch with all stored fields (Branch Name … Registration Certificate No., zone, country, "+91 …"); nothing editable; Close returns to the list unchanged.');
    await openBranches(page);
    const br = new BranchPage(page);
    const row = br.row(/QA Auto Branch/);
    test.skip(!(await row.count()), 'Test data: no QA Auto branch with address / pincode / India / contact.');
    const before = await tableRows(page);
    // 1. Click the branch name
    await br.nameCell(row).click();
    const d = dialog(page);
    await expect(d).toBeVisible({ timeout: 60_000 });
    const text = (await d.innerText()).replace(/\s+/g, ' ');
    // 2. Try to edit
    const editable = await br.editableInputs.count();
    // 3. Close
    await br.dialogClose.click();
    await pause(page, 1500);
    const after = await tableRows(page);
    actual(`View: ${text.slice(0, 400)}; editable inputs ${editable}; list unchanged ${JSON.stringify(before) === JSON.stringify(after)}.`);
    expect(text).toMatch(/View Branch/i);
    for (const t of [/Branch Name/i, /Address/i, /Time Zone/i, /Country/i, /Contact/i, /City/i, /State/i, /Registration Certificate/i]) expect(text).toMatch(t);
    expect(editable).toBe(0);
    expect(after).toEqual(before);
  });

  test('E2E-ORG-027 Add Branch form: fields, placeholders, option lists and defaults @e2e @org-branch @prod-safe', async ({ page }) => {
    expected('Dialog Add Branch with × Close; Branch Name*, Address*, Pincode/ZIP, Time Zone* (88 zones "(UTC+hh:mm) City…"), Country* (193), Contact Number* (dial +376, 217 codes), City*, State/Province*, PF … Registration Certificate No., Default Working Hours (lists the Working hours); Cancel, Add; seven required marks.');
    await openBranches(page);
    // 1. Add Branch
    const d = await openAdd(page);
    const br = new BranchPage(page);
    // 2. Fields and placeholders
    const labels = await fieldLabels(d);
    const ph = {};
    for (const p of ['Enter Branch Name', 'Enter Address', 'Select Time Zone', 'Select Country', 'Enter City', 'Select Default Working Hours']) ph[p] = (await br.dialogPlaceholder(p).count()) + (await br.dialogText(p, { exact: true }).count());
    const stars = (await d.innerText()).match(/\*/g)?.length || 0;
    // 3. Option counts
    const count = async (re) => { await field(d, re).click(); await pause(page, 1000); const n = await br.popupOptions.allInnerTexts(); await page.keyboard.press('Escape'); return n; };
    const zones = await count(/Time Zone/i);
    const countries = await count(/^Country/i);
    const dialBtn = br.dialCodeButton;
    const dialDefault = (await dialBtn.innerText().catch(() => '')) || (await d.innerText()).match(/\+376/)?.[0] || '';
    await dialBtn.click().catch(() => {}); await pause(page, 1000);
    const codes = await br.dialCodeOptions.count();
    await page.keyboard.press('Escape');
    const wh = await count(/Default Working Hours/i);
    // 4. Cancel
    await br.dialogCancel.click();
    actual(`Labels: ${labels.join(' | ')}; placeholders ${JSON.stringify(ph)}; * ×${stars}; zones ${zones.length} (first "${zones[0] || ''}"); countries ${countries.length}; dial default "${dialDefault}", codes ${codes}; WH options ${wh.length}.`);
    for (const l of [/Branch Name/, /Address/, /Pincode/, /Time Zone/, /Country/, /Contact Number/, /City/, /State/, /PF No/, /TAN No/, /ESI No/, /LIN No/, /GST No/, /PAN No/, /Registration Certificate/, /Default Working Hours/]) expect(labels.join(' | ')).toMatch(l);
    expect(Object.values(ph).every((n) => n > 0)).toBe(true);
    expect(stars).toBe(7);
    expect(zones.length).toBe(88);
    expect(zones[0]).toMatch(/^\(UTC[+-]\d{2}:\d{2}\)/);
    expect(countries.length).toBe(193);
    expect(dialDefault).toMatch(/\+376/);
    expect(codes).toBe(217);
  });

  test('E2E-ORG-028 Add Branch (all fields) and see it everywhere @e2e @org-branch', async ({ page }) => {
    expected('"Success — Branch Added Successfully"; modal closes; new row first, No Of Employees 0, Contact "+91…"; branch offered in Add Employee, Weekend, Holiday, Attendance Policy, Upload Attendance, Leave Policy audience and Shift pickers.');
    await openBranches(page);
    // 1–2. Add with all fields
    const b = await addBranch(page, 'A', { pincode: '600001', statutory: 'QA-123', wh: process.env.E2E_QA_WORKING_HOUR || 'QA Auto WH 9-5' });
    if (b.created) saveState(S, { a: b.name });
    // 3. List
    const rows = await tableRows(page);
    const row = rows.find((r) => r.includes(b.name)) || '';
    // 4. Pickers
    const pickers = { 'Add Employee': (await addEmployeeBranches(page)).some((o) => o.includes(b.name)) };
    for (const [item, url, btn] of [['Weekend Policy', '/weekendpolicy', /Add|Create/i], ['Holiday Policy', '/holidaypolicy', /Add|Create/i], ['Attendance Policy', '/attendancepolicy', /Add|Create/i], ['Leave Policy', '/leavepolicy', /Add|Create/i], ['Shifts', '/shiftpolicy', /Add|Create/i]]) {
      await openMenu(page, 'Organization', item, `/app/organization${url}`);
      await page.getByRole('button', { name: btn }).first().click().catch(() => {});
      await pause(page, 1500);
      await page.getByText(/Branch/i).last().locator('xpath=following::*[@role="combobox"][1]').click().catch(() => {});
      await pause(page, 1200);
      pickers[item] = await page.locator('[cmdk-item], [role=option]').filter({ hasText: b.name }).count() > 0;
      await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    }
    await openMenu(page, 'Attendance', 'Attendance Status', '/app/attendance/status');
    await page.getByRole('button', { name: /Upload/i }).first().click().catch(() => {});
    await pause(page, 1500);
    await dialog(page).getByText(/Branch/i).first().locator('xpath=following::*[@role="combobox"][1]').click().catch(() => {});
    pickers['Upload Attendance'] = await page.locator('[cmdk-item], [role=option]').filter({ hasText: b.name }).count() > 0;
    await page.keyboard.press('Escape');
    actual(`"${b.msg}"; first row "${(rows[0] || '').slice(0, 60)}"; row "${row}"; pickers ${JSON.stringify(pickers)}.`);
    expect(b.msg).toMatch(/Branch Added Successfully/i);
    expect(rows[0]).toContain(b.name);
    expect(row).toMatch(/\+91/);
    expect(row).toMatch(/\b0\s*$/);
    for (const [k, v] of Object.entries(pickers)) expect(v, `offered in ${k}`).toBe(true);
  });

  test('E2E-ORG-029 Country sets the Contact Number dial code @e2e @org-branch @prod-safe', async ({ page }) => {
    expected('Default +376 (Andorra); India → +91; United States → +1 (ORG-BR-016); whether a typed number is cleared on country change recorded (OI-114). Cancelled at the end.');
    await openBranches(page);
    const d = await openAdd(page);
    const dial = async () => ((await d.innerText()).match(/\+\d{1,4}/) || [''])[0];
    // 1. Default
    const def = await dial();
    // 2–3. India, United States
    await choose(d, /^Country/i, 'India'); const india = await dial();
    await choose(d, /^Country/i, 'United States').catch(() => choose(d, /^Country/i, 'United States of America')); const us = await dial();
    // 4. Type a number, then change Country
    await fill(d, /Contact/i, '9000000001');
    await choose(d, /^Country/i, 'India');
    const kept = await field(d, /Contact/i).inputValue().catch(() => '');
    await new BranchPage(page).dialogCancel.click();
    actual(`Default ${def}; India ${india}; US ${us}; typed number after country change "${kept}" (OI-114).`);
    expect(def).toBe('+376');
    expect(india).toBe('+91');
    expect(us).toBe('+1');
  });

  test('E2E-ORG-030 Add Branch with required fields empty @e2e @org-branch @negative', async ({ page }) => {
    expected('Nothing sent; the seven required fields show red / "This field is required"; Pincode, statutory numbers and Default Working Hours not marked; Add refused until all seven filled; never refused without a reason (OI-114).');
    await openBranches(page);
    const d = await openAdd(page);
    // 1. Add empty
    const posts = []; page.on('request', (r) => { if (r.method() === 'POST' && /branch/i.test(r.url())) posts.push(r.url()); });
    const br = new BranchPage(page);
    const msg = await clickAndRead(d, /^Add$/i, 5_000);
    const required = await br.requiredMessages.count();
    const red = await redFields(d);
    // 2. Fill one required field at a time
    const steps = [];
    const name = `QA Auto Branch Req ${stamp()}`;
    const fills = [
      () => fill(d, /Branch Name/i, name), () => fill(d, /Address/i, 'QA Auto Street 1'),
      () => choose(d, /Time Zone/i, IST).catch(() => choose(d, /Time Zone/i)), () => choose(d, /^Country/i, 'India'),
      () => fill(d, /Contact/i, '9000000001'), () => fill(d, /City/i, 'QA Auto City'), () => fill(d, /State/i, 'QA Auto State'),
    ];
    for (let i = 0; i < fills.length - 1; i++) {
      await fills[i]();
      const m = await clickAndRead(d, /^Add$/i, 5_000);
      steps.push(`${i + 1}: ${await br.requiredMessages.count()} required, "${m || 'none'}"`);
    }
    await br.dialogCancel.click().catch(() => page.keyboard.press('Escape'));
    actual(`Empty: "${msg || 'none'}", required ×${required}, red ×${red}, POSTs ${posts.length}. One by one: ${steps.join('; ')}. Cancelled before the 7th field.`);
    expect(posts.length).toBe(0);
    expect(required).toBe(7);
    for (const s of steps) expect(s).not.toMatch(/Success/i);
    expect(steps.every((s, i) => new RegExp(`^${i + 1}: ${6 - i} required`).test(s)), 'each step leaves the remaining required fields flagged').toBe(true);
  });

  test('E2E-ORG-031 Statutory numbers free text; 50-character limits @e2e @org-branch', async ({ page }) => {
    expected('"QA-abc 123 !@#" saved exactly in all seven statutory fields (ORG-BR-015); 50 characters accepted, 51st not; "Branch Added Successfully"; View shows the values.');
    await openBranches(page);
    const d = await openAdd(page);
    // 1. Statutory free text
    const name = `QA Auto Branch Limits ${stamp()}`;
    await fillBranch(d, name, { statutory: 'QA-abc 123 !@#' });
    // 2. 50 / 51 characters
    const lens = {};
    for (const re of [/Pincode/i, /City/i, /State/i, /PF No/i]) {
      const f = field(d, re);
      await f.fill(''); await f.pressSequentially('Q'.repeat(51));
      lens[re.source] = (await f.inputValue()).length;
    }
    await fill(d, /City/i, 'QA Auto City'); await fill(d, /State/i, 'QA Auto State'); await fill(d, /Pincode/i, '600001'); await fill(d, /PF No/i, 'QA-abc 123 !@#');
    const nameField = field(d, /Branch Name/i);
    await nameField.fill(''); await nameField.pressSequentially(`${name} ${'Q'.repeat(60)}`.slice(0, 51));
    lens.name = (await nameField.inputValue()).length;
    const finalName = await nameField.inputValue();
    // 3. Add
    const msg = await clickAndRead(d, /^Add$/i);
    test.info().annotations.push({ type: 'Created data', description: `Branch ${finalName} in QA Auto` });
    // 4. View
    await pause(page, 2000);
    await new BranchPage(page).nameCell(rowOf(page, finalName.slice(0, 30))).click().catch(() => {});
    const view = (await dialog(page).innerText().catch(() => '')).replace(/\s+/g, ' ');
    await page.keyboard.press('Escape');
    const shown = (view.match(/QA-abc 123 !@#/g) || []).length;
    actual(`Lengths after typing 51: ${JSON.stringify(lens)}; "${msg}"; statutory value shown ×${shown} in View.`);
    for (const [k, v] of Object.entries(lens)) expect(v, `${k} max 50`).toBeLessThanOrEqual(50);
    expect(msg).toMatch(/Branch Added Successfully/i);
    expect(shown).toBe(7);
  });

  test('E2E-ORG-032 Cancel and Close discard a filled Add Branch @e2e @org-branch @negative @prod-safe', async ({ page }) => {
    expected('Modal closes with no toast and no new row after Cancel, and again after Close (×).');
    await openBranches(page);
    const name = `QA Auto Branch Discard ${stamp()}`;
    const res = [];
    for (const how of [/^Cancel$/i, /^Close$|×/i]) {
      const d = await openAdd(page);
      await fillBranch(d, name);
      const mark = await startToasts(page);
      await new BranchPage(page).dialogButton(how).click().catch(() => page.keyboard.press('Escape'));
      const toast = await toastTexts(page, mark, 4_000);
      res.push({ open: await dialog(page).isVisible().catch(() => false), toast, row: (await tableRows(page)).some((r) => r.includes(name)) });
    }
    actual(res.map((r, i) => `${i ? 'Close' : 'Cancel'}: dialog open ${r.open}, toast "${r.toast || 'none'}", row ${r.row}`).join('; '));
    for (const r of res) expect(r).toEqual({ open: false, toast: '', row: false });
  });

  test('E2E-ORG-033 Duplicate branch name on Add (intended refusal) and picker impact @e2e @org-branch @negative', async ({ page }) => {
    expected('Intended: "QA Auto Branch A" again is refused with an error message, no second record (ORG-BR-012, E2-ORG-01); currently "Branch Added Successfully" and two rows that cannot be told apart in pickers. Case handling recorded.');
    await openBranches(page);
    const a = await branchA(page);
    // 1. Same name
    const dup = await addBranch(page, '', { exactName: a });
    // 2. Lower case
    const lower = await addBranch(page, '', { exactName: a.toLowerCase() });
    await reloadList(page);
    const rows = (await tableRows(page)).filter((r) => r.toLowerCase().includes(a.toLowerCase()));
    // 3. Picker
    const opts = (await addEmployeeBranches(page)).filter((o) => o.toLowerCase().includes(a.toLowerCase()));
    actual(`Same name: "${dup.msg}"; lower case: "${lower.msg}"; rows with that name ${rows.length}; Add Employee picker entries ${opts.length}.`);
    if (rows.length > 1) {
      saveState(S, { duplicate: true });
      if (hasYes('E2E-ORG-033')) logCleanup(`Delete duplicate branch(es) named "${a}" in QA Auto (tester's yes given; delete by hand to keep the original).`);
      else logCleanup(`Duplicate branch(es) named "${a}" left in QA Auto (deleting needs the tester's yes).`);
      failureType('Known defect', 'E2-ORG-01 (duplicate branch name accepted) still present');
    }
    expect(dup.msg).not.toMatch(/Success/i);
    expect(rows.length).toBe(1);
  });

  test('E2E-ORG-034 Edit Branch: prefilled, Update, Cancel @e2e @org-branch', async ({ page }) => {
    expected('Pencil opens Edit with the Add fields prefilled, footer Cancel / Update; City "QA Auto City 2" + Default Working Hours → "Branch Updated Successfully", row shows the new City; Cancel after changing State saves nothing.');
    await openBranches(page);
    const a = await branchA(page);
    // 1. Pencil
    await (await rowAction(page, a, 'edit')).click();
    let d = dialog(page); await expect(d).toBeVisible({ timeout: 60_000 }); await pause(page, 1500);
    // 2. Prefilled
    const pre = { name: await field(d, /Branch Name/i).inputValue(), address: await field(d, /Address/i).inputValue(), city: await field(d, /City/i).inputValue() };
    const br = new BranchPage(page);
    const footer = [await br.dialogCancel.count(), await br.dialogUpdate.count()];
    // 3–4. City + Default Working Hours, Update
    await fill(d, /City/i, 'QA Auto City 2');
    const wh = await choose(d, /Default Working Hours/i).catch(() => 'not changed');
    const msg = await clickAndRead(d, /^Update$/i);
    await pause(page, 2000);
    const row = (await tableRows(page)).find((r) => r.includes(a)) || '';
    // 5. Cancel
    await (await rowAction(page, a, 'edit')).click();
    d = dialog(page); await expect(d).toBeVisible({ timeout: 60_000 });
    const stateBefore = await field(d, /State/i).inputValue();
    await fill(d, /State/i, 'QA Auto Cancelled');
    await br.dialogCancel.click();
    await (await rowAction(page, a, 'edit')).click();
    d = dialog(page); await expect(d).toBeVisible({ timeout: 60_000 });
    const stateAfter = await field(d, /State/i).inputValue();
    await br.dialogCancel.click();
    actual(`Prefill ${JSON.stringify(pre)}; footer Cancel/Update ${footer}; WH "${wh}"; "${msg}"; row "${row}"; State before/after Cancel "${stateBefore}" / "${stateAfter}".`);
    expect(pre.name).toBe(a);
    expect(pre.address).not.toBe('');
    expect(footer).toEqual([1, 1]);
    expect(msg).toMatch(/Branch Updated Successfully/i);
    expect(row).toContain('QA Auto City 2');
    expect(stateAfter).toBe(stateBefore);
  });

  test('E2E-ORG-035 Edit a branch whose name another branch also uses @e2e @org-branch @negative', async ({ page }) => {
    expected('With two branches named "QA Auto Branch A": changing only City → "Error — Name already_exists", nothing saved, modal stays open (ORG-BR-013); renaming to "QA Auto Branch A2" → "Branch Updated Successfully".');
    await openBranches(page);
    const { a } = readState(S);
    const rows = a ? (await tableRows(page)).filter((r) => r.includes(a)) : [];
    test.skip(rows.length < 2, 'Test data: needs two branches named "QA Auto Branch A" (from E2E-ORG-033, only while the duplicate defect exists).');
    // 1–2. Change only City
    await (await rowAction(page, a, 'edit')).click();
    const d = dialog(page); await expect(d).toBeVisible({ timeout: 60_000 });
    await fill(d, /City/i, 'QA Auto City 3');
    const msg = await clickAndRead(d, /^Update$/i);
    const open = await d.isVisible();
    // 3. Rename
    const a2 = a.replace('Branch A', 'Branch A2');
    await fill(d, /Branch Name/i, a2);
    const msg2 = await clickAndRead(d, /^Update$/i);
    if (/Success/i.test(msg2)) saveState(S, { a2 });
    actual(`City only: "${msg}", modal open ${open}; rename to "${a2}": "${msg2}".`);
    expect(msg).toMatch(/Name already_exists/);
    expect(open).toBe(true);
    expect(msg2).toMatch(/Branch Updated Successfully/i);
  });

  test('E2E-ORG-036 Edit Branch with a required field cleared @e2e @org-branch @negative', async ({ page }) => {
    expected('Clearing Address and City on Edit shows "This field is required" on them; nothing saved (Unverified on Edit).');
    await openBranches(page);
    const { a2 } = readState(S);
    const name = a2 && (await tableRows(page)).some((r) => r.includes(a2)) ? a2 : await branchA(page);
    await (await rowAction(page, name, 'edit')).click();
    const d = dialog(page); await expect(d).toBeVisible({ timeout: 60_000 });
    const before = { address: await field(d, /Address/i).inputValue(), city: await field(d, /City/i).inputValue() };
    // 1. Clear; 2. Update
    await field(d, /Address/i).fill(''); await field(d, /City/i).fill('');
    const msg = await clickAndRead(d, /^Update$/i, 8_000);
    const br = new BranchPage(page);
    const req = await br.requiredMessages.count();
    await br.dialogCancel.click().catch(() => page.keyboard.press('Escape'));
    await reloadList(page);
    const row = (await tableRows(page)).find((r) => r.includes(name)) || '';
    actual(`Branch "${name}": "${msg || 'none'}", required ×${req}; row after reload "${row}" (City was "${before.city}").`);
    expect(msg).not.toMatch(/Success/i);
    expect(req).toBeGreaterThanOrEqual(2);
    expect(row).toContain(before.city);
  });

  test('E2E-ORG-037 No Of Employees counter and forward-only branch change @e2e @org-branch', async ({ page }) => {
    needsYes('E2E-ORG-037', 'employee data change (QA employee branch)');
    const emp = process.env.E2E_BRANCH_EMPLOYEE;
    test.skip(!emp, 'Test data: needs QA employee "QA Auto Branch Emp" on another branch (E2E_BRANCH_EMPLOYEE).');
    expected('Past effective date refused / not offered (ORG-BR-018); with today the change saves; new branch count +1, old branch −1 (ORG-BR-019).');
    await openBranches(page);
    const { a2 } = readState(S);
    const target = a2 && (await tableRows(page)).some((r) => r.includes(a2)) ? a2 : await branchA(page);
    const countOf = async (n) => Number(((await tableRows(page)).find((r) => r.includes(n)) || '').match(/(\d+)\s*$/)?.[1] ?? NaN);
    // 1. Counts before (old branch read from the employee profile)
    const list = new EmployeeListPage(page); await list.open(); await list.searchFor(emp); await list.openProfile(emp);
    await pause(page, 3000);
    const profile = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).replace(/\s+/g, ' ');
    const oldBranch = (profile.match(/Branch\s*:?\s*(QA[^|]+?)(?=\s{2}|Designation|Department|$)/) || [])[1]?.trim() || '';
    await openBranches(page);
    const before = { target: await countOf(target), old: oldBranch ? await countOf(oldBranch) : NaN };
    // 2–3. Change the branch: past date first, then today
    await list.open(); await list.searchFor(emp); await list.openProfile(emp); await pause(page, 3000);
    const m = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))');
    await m.getByRole('button', { name: /Edit|Change/i }).first().click().catch(() => {});
    await choose(m, /^Branch/i, target);
    const { pickDate, addDays } = require('../../utils/datePicker');
    const dateBtn = m.getByText(/Effective|With effect/i).first().locator('xpath=following::*[self::button or self::input][1]');
    let past = 'no effective date field';
    if (await dateBtn.count()) {
      past = await pickDate(page, dateBtn, addDays(new Date(), -3)).then(() => 'picked').catch((e) => `not offered (${String(e.message).split('\n')[0]})`);
      if (past === 'picked') past = await clickAndRead(m, /^(Save|Update)$/i, 15_000);
      await pickDate(page, dateBtn, new Date()).catch(() => {});
    }
    const msg = await clickAndRead(m, /^(Save|Update)$/i);
    logCleanup(`E2E-ORG-037 moved ${emp} to branch "${target}" (from "${oldBranch || 'unknown'}").`);
    // 4. Counts after
    await openBranches(page);
    const after = { target: await countOf(target), old: oldBranch ? await countOf(oldBranch) : NaN };
    actual(`Old branch "${oldBranch || 'not read'}". Past date: "${past}". Today: "${msg}". Counts before ${JSON.stringify(before)}, after ${JSON.stringify(after)}.`);
    expect(past).not.toMatch(/Success/i);
    expect(msg).toMatch(/Success/i);
    expect(after.target).toBe(before.target + 1);
    if (oldBranch) expect(after.old).toBe(before.old - 1);
  });

  test('E2E-ORG-038 Branch time zone converts uploaded attendance times @e2e @org-branch', async ({ page }) => {
    needsYes('E2E-ORG-038', `branch time-zone move; attendance upload (${orgName()})`);
    const branch = process.env.E2E_CET_BRANCH;
    test.skip(!branch, `Test data: needs a QA branch in ${orgName()} at "(UTC+01:00)" with the Run-as employee (E2E_CET_BRANCH); viewer in IST.`);
    expected('Check-in 09:30 uploaded for the UTC+01:00 branch is shown as 02:00 PM to an IST viewer (branch zone interprets uploads, display follows the viewer, ORG-BR-017).');
    const { AttendanceStatusPage } = require('../../pages/AttendancePages');
    const { needEmployee } = require('../../config/environments');
    const { testFile } = require('../../utils/sanity');
    await signIn(page, 'admin');
    const name = needEmployee('NAME', 'attendance upload row'); const id = needEmployee('ID', 'attendance upload row');
    const day = new Date(); day.setDate(day.getDate() - 2);
    const dd = [day.getDate(), day.getMonth() + 1, day.getFullYear() % 100].map((n) => String(n).padStart(2, '0')).join('/');
    const file = testFile('qa-auto-cet.csv', `Date,Employee Name,Employee ID,Check-In,Check-Out\r\n${dd},${name},${id},09:30:00,17:00:00\r\n`);
    // 1. Upload
    const st = new AttendanceStatusPage(page); await st.open();
    const up = await st.upload({ date: day, branch, file }).catch((e) => `failed: ${String(e.message).split('\n')[0]}`);
    logCleanup(`E2E-ORG-038 uploaded attendance for ${name} on ${day.toDateString()} (09:30–17:00 branch ${branch}).`);
    // 2. View as IST user
    await st.open(); await st.filter(day, name).catch(() => {});
    const text = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).replace(/\s+/g, ' ');
    actual(`Upload: ${JSON.stringify(up).slice(0, 200)}. Record: ${text.slice(0, 300)}.`);
    expect(text).toMatch(/02:00\s*PM/i);
  });

  test('E2E-ORG-039 Delete Branch: unused deleted, branch with employees blocked @e2e @org-branch @negative', async ({ page }) => {
    needsYes('E2E-ORG-039', 'delete');
    expected('"QA Auto Branch Del" (0 employees) removed from list and pickers (confirmation and message recorded, OI-110); a branch with a QA employee is blocked with a message and stays (ORG-BR-014).');
    await openBranches(page);
    // 1. Unused branch
    const del = await addBranch(page, 'Del');
    expect(del.created).toBe(true);
    const br = new BranchPage(page);
    let mark = await startToasts(page);
    await (await rowAction(page, del.name, 'delete')).click();
    await pause(page, 1200);
    const confirm = (await br.alertDialog.innerText().catch(() => 'none')).replace(/\s+/g, ' ');
    await br.confirmButton(/^(Yes|Delete|Confirm|OK)$/i).click().catch(() => {});
    const msg1 = await toastTexts(page, mark, 20_000);
    await reloadList(page);
    const gone = !(await tableRows(page)).some((r) => r.includes(del.name));
    const inPicker = (await addEmployeeBranches(page)).some((o) => o.includes(del.name));
    // 2. Branch with employees
    await openBranches(page);
    const used = br.rowWithEmployees(/QA Auto Branch/);
    test.skip(!(await used.count()), 'Test data: no QA Auto branch with an employee (e.g. "QA Auto Branch A2" after E2E-ORG-037).');
    const usedName = (await br.nameCell(used).innerText()).trim();
    mark = await startToasts(page);
    await (await rowAction(page, usedName, 'delete')).click();
    await br.confirmButton(/^(Yes|Delete|Confirm|OK)$/i).click().catch(() => {});
    const msg2 = await toastTexts(page, mark, 20_000);
    await reloadList(page);
    const stays = (await tableRows(page)).some((r) => r.includes(usedName));
    actual(`Unused: confirmation "${confirm.slice(0, 200)}", message "${msg1 || 'none'}", gone ${gone}, in picker ${inPicker}. In use "${usedName}": "${msg2 || 'none'}", still listed ${stays}.`);
    expect(gone).toBe(true);
    expect(inPicker).toBe(false);
    expect(stays).toBe(true);
    expect(msg2, 'blocked with a message').toMatch(/employee|in use|cannot|assigned/i);
  });
});
