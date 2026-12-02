// ------------------------------------------------------------------
// E2E — Employee Profile › Add Employee: Auto-Generate Employee ID popup and
// "+ Add New" inline masters (E2E-EMP-069…076), approved 29-Nov-2026.
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md, "# Part: Employee Profile"
// (EMP-P-03-M1, EMP-P-03-M2). Manual: UserManual/Manual/C03_Employee_Management.md.
// Added only — not run. Writes only in the QA Auto organisation (qaAdmin); masters named "QA Auto …".
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, needsYes, startToasts, toastTexts, stamp } = require('../../utils/sanity');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { createInbox } = require('../../utils/tempMail');
const { expectEmployeeAdded } = require('../../utils/employeeAdded');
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

// ---------------- helpers (kept in this file: shared files are not edited) ----------------

function needData(key, what) { const v = envVal(key); test.skip(!v, `Test data: ${what} (.env ${key}).`); return v; }
const mainText = async (page) => (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).replace(/[ \t]+\n/g, '\n');
async function openList(page) {
  await openMenu(page, 'Employee(?: Profile)?', 'Active Employees?', LIST);
  await expect(page.getByText('Active Employees').first()).toBeVisible({ timeout: 120_000 });
  await pause(page, 2500);
}
async function openAdd(page) { const form = new AddEmployeePage(page); await openList(page); await form.open(); return form; }
const popup = (page) => page.getByText('Auto-Generated ID:').first();
const proposed = async (page) => (await popup(page).locator('xpath=following-sibling::*[1]').innerText({ timeout: 20_000 })).trim();
/** Chooses a Job Type and returns the proposed ID, closing the popup by its backdrop. */
async function proposalFor(page, form, jobType) {
  await form.choose('Job Type', jobType);
  const id = await proposed(page);
  await page.mouse.click(5, 5); await page.waitForTimeout(800);
  return id;
}
const idBoxes = async (form) => Promise.all(['Prefix', 'Format', 'Suffix'].map(async (l) => (await (await form.controlUnder(l, 'input')).inputValue().catch(() => '')).trim()));
const autoTicked = (page) => page.getByText('Auto-Generate Employee ID').first().locator('xpath=preceding::*[@role="checkbox" or self::input[@type="checkbox"]][1]')
  .evaluate((e) => e.checked || e.getAttribute('aria-checked') === 'true' || e.getAttribute('data-state') === 'checked').catch(() => null);

async function fillRest(form, { lastName, email }) {
  await form.choose('Title', 'Ms.');
  await form.firstName.fill('QA'); await form.lastName.fill(lastName); await form.workEmail.fill(email);
  MASTERS.branch = await form.chooseMaster('Branch', MASTERS.branch); MASTERS.designation = await form.chooseMaster('Designation', MASTERS.designation); MASTERS.department = await form.chooseMaster('Department', MASTERS.department);
  await form.pickDate('Date of Join', { day: new Date().getDate() });
  await form.pickDate('Confirmation Date', { monthsAhead: 3, day: 15 });
  await form.tickSupervisorNotApplicable();
  await form.chooseFirst('Working hour').catch(() => {});
  await form.choose('Work Permit', 'Not Required');
}
/** "+ Add New" beside a field → the inline master form (dialog). */
async function addNew(page, form, label) {
  const field = await form.dropdown(label);
  const link = page.getByText(/\+?\s*Add New/).filter({ visible: true });
  // the Add New link sits on the label row of the field
  const box = await field.boundingBox();
  const n = await link.count(); let best = null; let bestD = Infinity;
  for (let i = 0; i < n; i++) { const b = await link.nth(i).boundingBox(); if (b && box && b.y <= box.y && box.y - b.y < bestD) { bestD = box.y - b.y; best = link.nth(i); } }
  if (best) await best.click(); else { await field.click(); await page.locator('[cmdk-item], [role=option], button').filter({ hasText: /^\s*\+?\s*Add New\s*$/i }).filter({ visible: true }).first().click(); }
  const dlg = page.locator('[role=dialog]').last(); await dlg.waitFor({ timeout: 20_000 });
  return dlg;
}

test.describe('E2E › Employee Profile › Add Employee: Auto-ID and inline masters', () => {
  test.slow();

  test('E2E-EMP-069 Popup opens on choosing Job Type @e2e @employee @prod-safe', async ({ page }) => {
    expected('Popup Auto-Generate Employee ID opens at once with "Click the generated ID to assign it as the Employee ID" and "Auto-Generated ID: <series>"; no Close / Cancel button (US3 3.10.0/3.10.3: only after ticking the checkbox)');
    await signIn(page, 'qaAdmin');
    const form = await openAdd(page);
    // 1. Choose Job Type
    MASTERS.jobType = await form.chooseMaster('Job Type', MASTERS.jobType);
    const shown = await popup(page).isVisible({ timeout: 10_000 }).catch(() => false);
    const box = page.locator('[role=dialog]').filter({ hasText: 'Auto-Generated ID:' }).last();
    const text = await box.innerText().catch(() => '');
    const id = shown ? await proposed(page) : '';
    const closeBtn = await box.getByRole('button', { name: /Close|Cancel|×|✕/i }).count();
    actual(`Popup ${shown ? 'opened' : 'NOT opened'}: ${text.replace(/\n+/g, ' | ')}; proposed "${id}"; Close/Cancel buttons ${closeBtn}.`);
    await page.mouse.click(5, 5);
    expect(shown).toBe(true);
    expect(text).toMatch(/Auto-Generate Employee ID/);
    expect(text).toMatch(/Click the generated ID to assign it as the Employee ID/);
    expect(id).toMatch(/\S+-\d+-?\S*/);
    expect(closeBtn).toBe(0);
  });

  test('E2E-EMP-070 Click proposed ID; stored without hyphens; next is +1 @e2e @employee', async ({ page, browser }) => {
    needsYes('E2E-EMP-070', 'creates a QA Auto employee → welcome e-mail (temp-mail inbox)');
    expected('Popup closes; boxes <prefix> / <code> / <suffix>; card shows the ID without hyphens; next proposal = code + 1; series start code never issued');
    await signIn(page, 'qaAdmin');
    const ctx = await browser.newContext();
    try {
      const mail = (await createInbox(ctx)).address; const last = `Auto Series ${stamp()}`;
      let form = await openAdd(page);
      // 1. Click the ID
      MASTERS.jobType = await form.chooseMaster('Job Type', MASTERS.jobType);
      const id = await form.acceptAutoGeneratedId();
      // 2. Read Prefix / Format / Suffix
      const boxes = await idBoxes(form);
      // 3. Complete and Add
      await fillRest(form, { lastName: last, email: mail });
      const mark = await startToasts(page); await form.save();
      const msg = await toastTexts(page, mark, 120_000, /Added Successfully|exists|error/i);
      test.info().annotations.push({ type: 'Created data', description: `QA ${last} (${id})` });
      await openList(page); await new EmployeeListPage(page).searchFor(`QA ${last}`);
      const card = await mainText(page);
      // 4. Another Add with the same Job Type
      form = await openAdd(page);
      const next = await proposalFor(page, form, MASTERS.jobType);
      const [p, code, s] = id.split('-');
      actual(`Assigned ${id}; boxes ${boxes.join(' / ')}; save "${msg}"; card shows ${card.includes(id.replace(/-/g, '')) ? id.replace(/-/g, '') : 'NOT the hyphen-less ID'}; next proposal ${next}.`);
      expect(boxes).toEqual([p, code, s || '']);
      await expectEmployeeAdded(page, { message: msg, name: `QA ${last}` });
      expect(card).toContain(id.replace(/-/g, ''));
      expect(next.split('-')[1]).toBe(String(+code + 1).padStart(code.length, '0'));
    } finally { await ctx.close(); }
  });

  test('E2E-EMP-071 Backdrop click; change Job Type after assignment @e2e @employee @negative @prod-safe', async ({ page }) => {
    expected('Backdrop closes without assigning (boxes empty); after assignment, changing Job Type clears Prefix/Format/Suffix and unticks Auto-Generate, new popup for the new type');
    await signIn(page, 'qaAdmin');
    const form = await openAdd(page);
    // 1. Choose Job Type, click backdrop
    await proposalFor(page, form, MASTERS.jobType);
    const afterBackdrop = await idBoxes(form);
    // 2. Choose again, click ID
    MASTERS.jobType = await form.chooseMaster('Job Type', MASTERS.jobType);
    if (await popup(page).isVisible({ timeout: 5000 }).catch(() => false)) await form.acceptAutoGeneratedId();
    const assigned = await idBoxes(form);
    // 3. Change Job Type
    const other = (await form.options('Job Type')).find((o) => o !== MASTERS.jobType && !/Add New/i.test(o));
    test.skip(!other, 'Test data: needs a second Job Type in the QA organisation.');
    await form.choose('Job Type', other);
    const newPopup = await popup(page).isVisible({ timeout: 10_000 }).catch(() => false);
    if (newPopup) await page.mouse.click(5, 5);
    const cleared = await idBoxes(form);
    const ticked = await autoTicked(page);
    actual(`After backdrop: ${afterBackdrop.join(' / ') || 'empty'}; assigned: ${assigned.join(' / ')}; after Job Type change to "${other}": popup ${newPopup}, boxes ${cleared.join(' / ') || 'empty'}, Auto-Generate ticked ${ticked}.`);
    expect(afterBackdrop.join('')).toBe('');
    expect(assigned.join('')).not.toBe('');
    expect(newPopup).toBe(true);
    expect(cleared.join('')).toBe('');
    expect(ticked).toBe(false);
  });

  test('E2E-EMP-072 Series without suffix; codes 000 and J01 @e2e @employee', async ({ page }) => {
    expected('"LR-001-" (trailing hyphen kept); 000 → 001; J01 → J02');
    await signIn(page, 'qaAdmin');
    // QA Auto Job Types (QA Auto org masters): series "LR-000-", series 000, series J01 — names from .env
    const names = needData('E2E_SERIES_JOBTYPES', 'three QA Auto Job Types "<no suffix LR-000->;<series 000>;<series J01>" separated by ";"').split(';').map((s) => s.trim());
    const form = await openAdd(page);
    // 1. Choose each Job Type; read proposals
    const got = [];
    for (const n of names) got.push(await proposalFor(page, form, n));
    actual(`Proposals: ${names.map((n, i) => `${n} → ${got[i]}`).join('; ')}.`);
    expect(got[0]).toMatch(/^LR-001-$/);
    expect(got[1]).toMatch(/(^|-)001(-|$)/);
    expect(got[2]).toMatch(/(^|-)J02(-|$)/);
  });

  test('E2E-EMP-073 Proposal follows the series, never an existing ID @e2e @employee @negative @prod-safe', async ({ page }) => {
    expected('Intended: code + 1 per employee, never an ID already held. Currently Production proposed "-EMP005-" and US13 proposed a held ID "022" (E2-E-04, OI-468) — record; gaps in numbering (OI-469) recorded');
    await signIn(page, 'qaAdmin');
    const jobType = envVal('E2E_FT_JOBTYPE') || MASTERS.jobType;
    // IDs already issued (all tabs)
    await openList(page);
    const held = new Set();
    const grab = async () => { for (const l of (await mainText(page)).split('\n')) if (/^[A-Z0-9]{3,}$/.test(l.trim())) held.add(l.trim()); };
    await grab();
    for (const tab of ['Notice Period', 'Disabled']) { await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(tab, { exact: true }).first().click().catch(() => {}); await pause(page, 2500); await grab(); }
    // 1. Choose the Job Type  2. Compare proposal with issued IDs
    const form = await openAdd(page);
    const id = await proposalFor(page, form, jobType);
    const flat = id.replace(/-/g, '');
    const prefix = id.split('-')[0]; const nums = [...held].filter((h) => h.startsWith(prefix)).map((h) => +((h.slice(prefix.length).match(/^\d+/) || [])[0])).filter((x) => !Number.isNaN(x)).sort((a, b) => a - b);
    const gaps = nums.filter((n, i) => i && n - nums[i - 1] > 1).length;
    actual(`Proposal "${id}" (${flat}); already held: ${held.has(flat) ? 'YES' : 'no'}; series numbers held ${nums.join(', ') || 'none'}; gaps ${gaps} (OI-469).`);
    if (held.has(flat) || /^-/.test(id)) failureType('Known defect', 'E2-E-04 / OI-468 still present');
    expect(held.has(flat)).toBe(false);
    expect(id).not.toMatch(/^-/);
  });

  test('E2E-EMP-074 Add a Designation inline @e2e @employee', async ({ page }) => {
    expected('Toast "Designation Added Successfully"; value selected automatically in Designation; listed in Organization › Designation');
    await signIn(page, 'qaAdmin');
    const form = await openAdd(page);
    const name = `QA Auto Desig ${stamp()}`;
    // 1. + Add New beside Designation*  2. Form = B1 Add Designation  3. Save
    const dlg = await addNew(page, form, 'Designation');
    const formText = await dlg.innerText();
    await dlg.locator('input').first().fill(name);
    const mark = await startToasts(page);
    await dlg.getByRole('button', { name: /^(Add|Save|Submit|Create)$/i }).last().click();
    const msg = await toastTexts(page, mark, 30_000);
    test.info().annotations.push({ type: 'Created data', description: `Designation "${name}" (QA Auto org)` });
    const selected = (await (await form.dropdown('Designation')).innerText()).trim();
    // 4. Open Organization › Designation
    await openMenu(page, 'Organization', 'Designation', '/app/organization/designation');
    await pause(page, 3000);
    const inB1 = (await mainText(page)).includes(name) || await page.getByPlaceholder(/Search/i).first().fill(name).then(async () => { await page.keyboard.press('Enter'); await pause(page, 2500); return (await mainText(page)).includes(name); }).catch(() => false);
    actual(`Inline form: ${formText.replace(/\n+/g, ' | ')}; toast "${msg}"; Designation shows "${selected}"; in Organization › Designation: ${inB1}.`);
    expect(msg).toMatch(/Designation Added Successfully/i);
    expect(selected).toBe(name);
    expect(inB1).toBe(true);
  });

  test('E2E-EMP-075 Add New for every other master @e2e @employee', async ({ page }) => {
    expected('Each form matches its B1 form; each value created and selected; Job Type popup then proposes from the new series; record which fields offer Add New (observed: Job Type, Branch, Designation, Department, Working hour)');
    await signIn(page, 'qaAdmin');
    const form = await openAdd(page);
    const s = stamp(); const out = {};
    // 1. + Add New for Job Type (with series), Branch, Department, Working hour, Weekend Holidays, Tags
    for (const label of ['Job Type', 'Branch', 'Department', 'Working hour', 'Weekend Holidays', 'Tags']) {
      const dlg = await addNew(page, form, label).catch(() => null);
      if (!dlg) { out[label] = 'no Add New'; continue; }
      const value = `QA Auto ${label.split(' ')[0]} ${s}`;
      const inputs = dlg.locator('input:not([type=checkbox]):not([type=file])');
      await inputs.first().fill(value);
      if (label === 'Job Type') { const n = await inputs.count(); if (n > 1) await inputs.nth(1).fill('QZ'); if (n > 2) await inputs.nth(2).fill('000'); }
      const mark = await startToasts(page);
      await dlg.getByRole('button', { name: /^(Add|Save|Submit|Create)$/i }).last().click();
      const msg = await toastTexts(page, mark, 30_000);
      if (await dlg.isVisible().catch(() => false)) await page.keyboard.press('Escape');
      if (label === 'Job Type' && await popup(page).isVisible({ timeout: 5000 }).catch(() => false)) { out.proposal = await proposed(page); await page.mouse.click(5, 5); }
      const selected = (await (await form.dropdown(label)).innerText().catch(() => '')).trim();
      out[label] = `"${msg || 'none'}", selected "${selected}"`;
      test.info().annotations.push({ type: 'Created data', description: `${label} "${value}" (QA Auto org)` });
    }
    actual(Object.entries(out).map(([k, v]) => `${k}: ${v}`).join('; '));
    for (const l of ['Job Type', 'Branch', 'Department', 'Working hour']) { expect(out[l]).toMatch(/Success/i); expect(out[l]).toContain(`QA Auto ${l.split(' ')[0]} ${s}`); }
    if (out.proposal) expect(out.proposal).toMatch(/^QZ/);
  });

  test('E2E-EMP-076 Inline master validation @e2e @employee @negative', async ({ page }) => {
    expected('Same validations and messages as the B1 form; employee form values not lost');
    await signIn(page, 'qaAdmin');
    const form = await openAdd(page);
    await form.firstName.fill('QA'); await form.lastName.fill('Auto Keep');
    // 1. Save empty
    let dlg = await addNew(page, form, 'Designation');
    let mark = await startToasts(page);
    await dlg.getByRole('button', { name: /^(Add|Save|Submit|Create)$/i }).last().click();
    const empty = (await toastTexts(page, mark, 8000)) || (/This field is required|required/i.test(await dlg.innerText()) ? 'This field is required' : 'none');
    await page.keyboard.press('Escape');
    // 2. Save a duplicate name
    dlg = await addNew(page, form, 'Designation');
    await dlg.locator('input').first().fill(MASTERS.designation);
    mark = await startToasts(page);
    await dlg.getByRole('button', { name: /^(Add|Save|Submit|Create)$/i }).last().click();
    const dup = await toastTexts(page, mark, 20_000);
    await page.keyboard.press('Escape');
    const kept = `${await form.firstName.inputValue()} ${await form.lastName.inputValue()}`;
    actual(`Empty save: "${empty}"; duplicate "${MASTERS.designation}": "${dup || 'none'}"; employee form First/Last "${kept}".`);
    expect(empty).toMatch(/required/i);
    expect(dup).toMatch(/exist|duplicate/i);
    expect(kept).toBe('QA Auto Keep');
  });
});
