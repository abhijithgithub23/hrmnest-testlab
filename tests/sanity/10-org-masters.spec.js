// ------------------------------------------------------------------
// SANITY — 10. Organization › Departments / Designations / Job Types (SAN-MST-001…011),
// approved 28-Nov-2026. Added, not yet run. QA Auto organisation only.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, tableHeaders, tableRows, redFields, fill, clickAndRead, dialog, stamp } = require('../../utils/sanity');
const { readState, saveState } = require('../../utils/runState');
const { MasterListPage } = require('../../pages/OrganizationSetupPages');
const { qaMaster, ensureQaMasters, ensureQaMastersOn } = require('../../utils/orgOptions');

const S = 'sanity-masters';

async function openMaster(page, item, url) {
  await signIn(page, 'qaAdmin');
  const ml = new MasterListPage(page, item);
  await ml.open(url, { lenient: true });
  return ml;
}

/** Opens "Add <master>", fills Name/Description (+ extra), clicks Add, returns the message. */
async function addMaster(page, item, values) {
  await new MasterListPage(page, item).openAddForm();
  const d = dialog(page);
  for (const [label, value] of Object.entries(values)) await fill(d, new RegExp(label, 'i'), value).catch(() => {});
  return clickAndRead(d, /^(Add|Save)$/i);
}

test.describe('Sanity › Organization › Masters', () => {

  test('SAN-MST-001 Department list @sanity @org-masters @prod-safe', async ({ page }) => {
    expected('Columns Name, Description, Code, No Of Employees; Add Department.');
    await openMaster(page, 'Department', '/app/organization/departments');
    const h = await tableHeaders(page);
    actual(`Columns: ${h.join(' | ')}`);
    for (const c of [/Name/i, /Description/i, /Code/i, /Employees/i]) expect(h.join(' | ')).toMatch(c);
  });

  test('SAN-MST-002 Add a department @sanity @org-masters', async ({ page }) => {
    expected('"Department Added Successfully"; row with count 0.');
    await openMaster(page, 'Department', '/app/organization/departments');
    const name = `QA Auto Dept ${stamp()}`;
    const msg = await addMaster(page, 'Department', { '^Department Name|^Name': name, Description: 'QA auto sanity' });
    const row = (await tableRows(page)).find((r) => r.includes(name)) || '';
    actual(`"${msg || 'none'}"; row ${row || 'not found'}`);
    if (row) { saveState(S, { dept: name }); test.info().annotations.push({ type: 'Created data', description: `Department ${name}` }); }
    expect(msg).toMatch(/Department Added Successfully/i);
  });

  test('SAN-MST-003 Department required fields @sanity @org-masters @negative', async ({ page }) => {
    expected('Name and Description flagged; Code optional.');
    const ml = await openMaster(page, 'Department', '/app/organization/departments');
    await ml.openAddForm();
    const msg = await clickAndRead(dialog(page), /^(Add|Save)$/i, 8000);
    const red = await redFields(dialog(page));
    actual(`"${msg || 'none'}"; ${red} red field(s).`);
    await page.keyboard.press('Escape');
    expect(red).toBeGreaterThanOrEqual(2);
  });

  test('SAN-MST-004 Edit and disable a department @sanity @org-masters', async ({ page }) => {
    const { dept } = readState(S); test.skip(!dept, 'Needs the department from SAN-MST-002.');
    expected('Edit persists; disabled department not offered on Add Employee; enabled again.');
    const ml = await openMaster(page, 'Department', '/app/organization/departments');
    const row = ml.row(dept);
    await row.click();
    await fill(dialog(page), /Description/i, 'QA auto edited');
    const edit = await clickAndRead(dialog(page), /^(Update|Save)$/i);
    await ml.rowSwitch(row).click();
    await ml.confirmButton(/^(Yes|Confirm|Disable)$/).click().catch(() => {});
    const { AddEmployeePage } = require('../../pages/AddEmployeePage');
    const form = new AddEmployeePage(page); await form.open();
    const offered = (await form.options('Department')).includes(dept);
    await openMaster(page, 'Department', '/app/organization/departments');
    await ml.rowSwitch(ml.row(dept)).click();
    await ml.confirmButton(/^(Yes|Confirm|Enable)$/).click().catch(() => {});
    actual(`Edit "${edit || 'none'}"; disabled department offered on Add Employee: ${offered ? 'YES' : 'no'}; re-enabled.`);
    expect(offered).toBe(false);
  });

  test('SAN-MST-005 Add a designation @sanity @org-masters', async ({ page }) => {
    expected('"Designation Added Successfully".');
    await openMaster(page, 'Designation', '/app/organization/designation');
    const name = `QA Auto Desig ${stamp()}`;
    const msg = await addMaster(page, 'Designation', { '^Designation Name|^Name|^Designation': name, Description: 'QA auto sanity' });
    actual(`"${msg || 'none'}"`);
    if (/Success/i.test(msg)) { saveState(S, { desig: name }); test.info().annotations.push({ type: 'Created data', description: `Designation ${name}` }); }
    expect(msg).toMatch(/Designation Added Successfully/i);
  });

  test('SAN-MST-006 Duplicate designation @sanity @org-masters @negative', async ({ page }) => {
    const { desig } = readState(S); test.skip(!desig, 'Needs the designation from SAN-MST-005.');
    expected('Refusal expected; known DEF-ORG-02: duplicates allowed — actual recorded.');
    await openMaster(page, 'Designation', '/app/organization/designation');
    const msg = await addMaster(page, 'Designation', { '^Designation Name|^Name|^Designation': desig, Description: 'QA auto dup' });
    const count = (await tableRows(page)).filter((r) => r.includes(desig)).length;
    actual(`"${msg || 'none'}"; rows named "${desig}": ${count}.`);
    if (count > 1) failureType('Known defect', 'DEF-ORG-02 duplicate designation names allowed — still present');
    expect(count).toBe(1);
  });

  test('SAN-MST-007 Job Type list @sanity @org-masters @prod-safe', async ({ page }) => {
    expected('Columns Job Type, Description, Code, No Of Employees.');
    await openMaster(page, 'Job Type', '/app/organization/jobtype');
    const h = await tableHeaders(page);
    actual(`Columns: ${h.join(' | ')}`);
    for (const c of [/Job Type/i, /Description/i, /Code/i, /Employees/i]) expect(h.join(' | ')).toMatch(c);
  });

  test('SAN-MST-008 Add a job type with an ID series @sanity @org-masters', async ({ page }) => {
    expected('Preview "QJ-001-X"; saved; Code shown in the list.');
    const ml = await openMaster(page, 'Job Type', '/app/organization/jobtype');
    const name = `QA Auto JT ${stamp()}`;
    await ml.openAddForm();
    const d = dialog(page);
    await fill(d, /^Job Type/i, name); await fill(d, /Description/i, 'QA auto sanity');
    await fill(d, /Prefix/i, 'QJ'); await fill(d, /Format/i, '001'); await fill(d, /Suffix/i, 'X');
    const preview = (await d.innerText()).match(/QJ\W?001\W?X/);
    const msg = await clickAndRead(d, /^(Add|Save)$/i);
    actual(`Preview ${preview ? preview[0] : 'not shown'}; "${msg || 'none'}".`);
    if (/Success/i.test(msg)) { saveState(S, { jobType: name }); test.info().annotations.push({ type: 'Created data', description: `Job Type ${name} (QJ-001-X)` }); }
    expect(preview).not.toBeNull();
    expect(msg).toMatch(/Success/i);
  });

  test('SAN-MST-009 Job Type required fields @sanity @org-masters @negative', async ({ page }) => {
    expected('Job Type, Description, Format flagged; Prefix / Suffix optional.');
    const ml = await openMaster(page, 'Job Type', '/app/organization/jobtype');
    await ml.openAddForm();
    await clickAndRead(dialog(page), /^(Add|Save)$/i, 8000);
    const red = await redFields(dialog(page));
    actual(`${red} red field(s).`);
    await page.keyboard.press('Escape');
    expect(red).toBeGreaterThanOrEqual(3);
  });

  test('SAN-MST-010 Job Type series feeds the Employee ID @sanity @org-masters', async ({ page }) => {
    const { jobType } = readState(S); test.skip(!jobType, 'Needs the job type from SAN-MST-008.');
    expected('Add Employee with that job type + Auto-Generate → ID QJ…X.');
    await signIn(page, 'qaAdmin');
    const { AddEmployeePage } = require('../../pages/AddEmployeePage');
    const form = new AddEmployeePage(page); await form.open();
    await form.choose('Job Type', jobType);
    const id = await form.acceptAutoGeneratedId().catch(() => '');
    actual(`Generated ID "${id}" (not saved).`);
    expect(id).toMatch(/^QJ.*X$/);
  });

  test('SAN-MST-011 Master in use is guarded @sanity @org-masters @negative', async ({ page }) => {
    expected('Disabling "QA Department" (in use) is blocked or warned (recorded); it stays / is put back enabled.');
    const qaDept = qaMaster('department', 'E2E_QA_DEPARTMENT', 'QA Department');   // the tester's own QA department; never a real one
    let ml = await openMaster(page, 'Department', '/app/organization/departments');
    if ((await ensureQaMastersOn(page, { department: qaDept })).length) ml = await openMaster(page, 'Department', '/app/organization/departments');
    const row = ml.row(qaDept);
    const mark = await (require('../../utils/sanity').startToasts)(page);
    await ml.rowSwitch(row).click();
    const confirmText = await ml.confirmDialog.innerText().catch(() => '');
    await page.keyboard.press('Escape');                        // never confirm: just record the guard
    const msg = await (require('../../utils/sanity').toastTexts)(page, mark, 8000);
    const state = await ml.rowSwitch(row).getAttribute('aria-checked').catch(() => '?');
    if (state === 'false') await ml.rowSwitch(row).click();
    actual(`Guard: dialog "${confirmText.replace(/\s+/g, ' ').slice(0, 120) || 'none'}"; message "${msg || 'none'}"; switch now ${state}.`);
  });
});
