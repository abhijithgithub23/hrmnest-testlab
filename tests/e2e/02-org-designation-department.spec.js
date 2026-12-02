// ------------------------------------------------------------------
// E2E — Organization › Designation (E2E-ORG-059…064) and Department (E2E-ORG-065…068),
// approved 29-Nov-2026 (E2E_Test_Cases_v0.1.md, part "Organization (part 1)"). Added, not yet run.
// Manual: B01_Organization_Setup.md, ORG-P-05 and ORG-P-06.
//
// Writes only in the QA Auto organisation ('qaAdmin'), records "QA Auto Desig/Dept … <stamp>".
// Employee changes and deletes need the tester's yes.
// ------------------------------------------------------------------
const {
  test, expect, expected, actual, failureType, signIn, openMenu, tableHeaders, tableRows, fieldLabels,
  needsYes, startToasts, toastTexts, field, fill, choose, clickAndRead, dialog, stamp,
} = require('../../utils/sanity');
const { readState, saveState } = require('../../utils/runState');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { logCleanup } = require('../../utils/timeTravel');
const { OrgTablePage, MasterListPage } = require('../../pages/OrganizationSetupPages');
const { pause, appReady } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const S = 'e2e-org-desig-dept';
const KINDS = {
  desig: { item: 'Designation', url: '/app/organization/designation', add: /Add Designation/i, label: /^Designation/i, ph: 'Enter Designation', msg: /Designation Added Successfully/i },
  dept: { item: 'Department', url: '/app/organization/departments', add: /Add Department/i, label: /^Department/i, ph: 'Enter Department', msg: /Department Added Successfully/i },
};

// ---------------- helpers (only for this file) ----------------

/** Page object of the Designation or Department list. */
const listPage = (page, k) => new MasterListPage(page, KINDS[k].item);

async function openList(page, k) {
  await signIn(page, 'qaAdmin');
  await listPage(page, k).open(KINDS[k].url);
  await pause(page, 1500);
}

async function openAdd(page, k) {
  await listPage(page, k).openAddForm();
  const d = dialog(page);
  await expect(d).toBeVisible({ timeout: 60_000 });
  await page.waitForTimeout(800);
  return d;
}

/** Adds a record; returns { name, msg, row }. */
async function addRecord(page, k, name, code = '') {
  const d = await openAdd(page, k);
  await fill(d, KINDS[k].label, name);
  await fill(d, /Description/i, 'QA Auto');
  if (code) await fill(d, /^Code/i, code);
  const msg = await clickAndRead(d, /^Add$/i);
  await pause(page, 2000);
  const row = (await tableRows(page)).find((r) => r.includes(name)) || '';
  if (row) test.info().annotations.push({ type: 'Created data', description: `${KINDS[k].item} ${name} in QA Auto` });
  return { name, msg, row };
}

/** Pencil / trash of a row (trailing column). */
async function rowAction(page, name, kind) {
  return new OrgTablePage(page).rowAction(name, kind);
}

/** Deletes a row (confirming); returns { msg, confirm, gone }. */
async function deleteRow(page, name) {
  const list = new OrgTablePage(page);
  const mark = await startToasts(page);
  await (await rowAction(page, name, 'delete')).click();
  await pause(page, 1200);
  const confirm = (await list.alertDialog.innerText().catch(() => 'none')).replace(/\s+/g, ' ');
  await list.confirmButton(/^(Yes|Delete|Confirm|OK)$/i).click().catch(() => {});
  const msg = await toastTexts(page, mark, 20_000);
  await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 4000);
  return { msg, confirm, gone: !(await tableRows(page)).some((r) => r.includes(name)) };
}

/** Edits the Description of a row; returns the toast. */
async function editDescription(page, name, text) {
  await (await rowAction(page, name, 'edit')).click();
  const d = dialog(page); await expect(d).toBeVisible({ timeout: 60_000 });
  await fill(d, /Description/i, text);
  return clickAndRead(d, /^(Update|Save|Submit)$/i);
}

/** List layout check shared by Designation and Department. */
async function listLayout(page, k) {
  const list = listPage(page, k);
  const heads = await tableHeaders(page);
  const firstBefore = (await tableRows(page))[0] || '';
  await list.header(/^\s*Name/).click(); await pause(page, 1500);
  const afterName = (await tableRows(page))[0] || '';
  await list.header(/^\s*Code/).click(); await pause(page, 1500);
  const lastCell = list.firstRowLastCell;
  await lastCell.scrollIntoViewIfNeeded().catch(() => {});
  const icons = await list.iconsIn(lastCell).count();
  const body = (await list.main.innerText()).replace(/\s+/g, ' ');
  return { heads, firstBefore, afterName, icons, body };
}

async function openEmployee(page, name) {
  const list = new EmployeeListPage(page);
  await list.open(); await list.searchFor(name); await list.openProfile(name);
  await appReady(page, { idle: 60_000, extra: 2500 });   // was networkidle (60 s) + 2.5 s (speed plan, 2-Dec-2026)
}

/** Assigns a designation / department to a QA employee on the profile; returns the toast. */
async function assign(page, emp, k, value) {
  await openEmployee(page, emp);
  const m = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))');
  await m.getByRole('button', { name: /Edit/i }).first().click().catch(() => {});
  await choose(m, KINDS[k].label, value);
  const msg = await clickAndRead(m, /^(Save|Update)$/i);
  logCleanup(`${emp}: ${KINDS[k].item} set to "${value}" by an E2E case (QA Auto).`);
  return msg;
}

const countOf = (row) => Number((row.match(/(\d+)\s*$/) || [])[1] ?? NaN);

function hasYes(id) {
  const yes = [process.env.SANITY_YES, process.env.REGRESSION_YES, process.env.RUN_YES].filter(Boolean).join(',').split(',').map((s) => s.trim().toUpperCase());
  return yes.includes('ALL') || yes.includes(id);
}

test.describe('E2E › Organization › Designation', () => {

  test('E2E-ORG-059 Designation list layout, search, sort @e2e @org-masters @prod-safe', async ({ page }) => {
    expected('Title Designation with ⓘ; search; Add Designation; columns Name (sortable), Description, Code (sortable), No Of Employees; pencil / trash trailing; pager "1 to N of N"; search "QA Auto" + Enter filters.');
    // 1–2. Open, sort
    await openList(page, 'desig');
    const l = await listLayout(page, 'desig');
    // 3. Search
    const box = listPage(page, 'desig').searchBox;
    await box.fill('QA Auto'); await box.press('Enter'); await pause(page, 3000);
    const rows = await tableRows(page);
    actual(`Headers ${l.heads.join(' | ')}; first row before/after Name sort "${l.firstBefore.slice(0, 30)}" / "${l.afterName.slice(0, 30)}"; action icons ${l.icons}; pager ${(l.body.match(/\d+ to \d+ of \d+/) || ['none'])[0]}; search "QA Auto" → ${rows.length} rows (${rows.filter((r) => !/QA Auto/i.test(r)).length} not matching).`);
    for (const c of [/Name/, /Description/, /Code/, /No Of Employees/]) expect(l.heads.join(' | ')).toMatch(c);
    expect(l.icons).toBeGreaterThanOrEqual(2);
    expect(l.body).toMatch(/1 to \d+ of \d+/);
    expect(rows.every((r) => /QA Auto/i.test(r) || /No (data|record|rows)/i.test(r))).toBe(true);
  });

  test('E2E-ORG-060 Add Designation and see it everywhere @e2e @org-masters', async ({ page }) => {
    expected('Form Designation* ("Enter Designation"), Description*, Code, Cancel, Add; "Success — Designation Added Successfully"; row with 0 employees; offered on the Employee form, shift spot, Leave Policy applicability and Active Employee filter; any picker still labelled "Role" recorded (OI-132).');
    await openList(page, 'desig');
    // 1–2. Form
    const d = await openAdd(page, 'desig');
    const labels = await fieldLabels(d);
    const desigList = listPage(page, 'desig');
    const ph = await desigList.dialogPlaceholder('Enter Designation').count();
    await desigList.dialogCancel.click();
    // 3. Add
    const r = await addRecord(page, 'desig', `QA Auto Desig A ${stamp()}`, `QAD${stamp().slice(0, 3)}`);
    if (r.row) saveState(S, { desigA: r.name, desigACode: (r.row.match(/QAD\w+/) || [''])[0] });
    // 4. Pickers
    const form = new AddEmployeePage(page); await form.open();
    const onEmp = (await form.options('Designation').catch(() => [])).some((o) => o.includes(r.name));
    const roleLabel = await page.getByText(/^Role\s*\*?$/).count();
    await page.goto('/app/employeeprofile/activeemployee', { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: /Filter/i }).first().click().catch(() => {});
    await pause(page, 1500);
    await page.getByText(/Designation/i).last().locator('xpath=following::*[@role="combobox"][1]').click().catch(() => {});
    const onFilter = await page.locator('[cmdk-item], [role=option], label').filter({ hasText: r.name }).count() > 0;
    await page.keyboard.press('Escape');
    const offeredOn = async (item, url) => {
      await openMenu(page, 'Organization', item, url);
      await page.getByRole('button', { name: /Add|Create/i }).first().click().catch(() => {});
      await pause(page, 2000);
      await page.getByText(/Designation|Role/i).last().locator('xpath=following::*[@role="combobox"][1]').click().catch(() => {});
      await pause(page, 1200);
      const ok = await page.locator('[cmdk-item], [role=option], label').filter({ hasText: r.name }).count() > 0;
      await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
      return ok;
    };
    const onShift = await offeredOn('Shifts', '/app/organization/shiftpolicy');
    const onLeave = await offeredOn('Leave Policy', '/app/organization/leavepolicy');
    actual(`Labels ${labels.join(' | ')}; placeholder ×${ph}; "${r.msg}"; row "${r.row}"; Add Employee ${onEmp}; Active Employee filter ${onFilter}; shift spot ${onShift}; Leave Policy ${onLeave}; "Role" labels on Add Employee ×${roleLabel} (OI-132). Structure card after assigning: E2E-ORG-063 / 041.`);
    expect(onShift).toBe(true);
    expect(onLeave).toBe(true);
    for (const x of [/Designation/, /Description/, /Code/]) expect(labels.join(' | ')).toMatch(x);
    expect(ph).toBe(1);
    expect(r.msg).toMatch(KINDS.desig.msg);
    expect(countOf(r.row)).toBe(0);
    expect(onEmp).toBe(true);
    expect(onFilter).toBe(true);
  });

  test('E2E-ORG-061 Add Designation blank, limits and Cancel @e2e @org-masters @negative', async ({ page }) => {
    expected('Add empty: Designation and Description flagged, Code not, nothing created (ORG-BR-029); 50 characters accepted, 51st not, in Designation and Code; Cancel creates nothing.');
    await openList(page, 'desig');
    const rowsBefore = (await tableRows(page)).length;
    const d = await openAdd(page, 'desig');
    // 1. Add empty
    const msg = await clickAndRead(d, /^Add$/i, 5_000);
    const isRed = async (re) => field(d, re).evaluate((e) => /239, 68, 68|220, 38, 38|255, 0, 0/.test(getComputedStyle(e).borderColor) || e.getAttribute('aria-invalid') === 'true').catch(() => false);
    const red = { name: await isRed(KINDS.desig.label), desc: await isRed(/Description/i), code: await isRed(/^Code/i) };
    // 2. Limits
    const lens = {};
    for (const re of [KINDS.desig.label, /^Code/i]) { const f = field(d, re); await f.fill(''); await f.pressSequentially('Q'.repeat(51)); lens[re.source] = (await f.inputValue()).length; }
    // 3. Fill and Cancel
    await fill(d, /Description/i, 'QA Auto');
    await listPage(page, 'desig').dialogCancel.click();
    await pause(page, 1500);
    const rowsAfter = (await tableRows(page)).length;
    actual(`Empty: "${msg || 'none'}", red ${JSON.stringify(red)}; lengths after 51 typed ${JSON.stringify(lens)}; rows ${rowsBefore} → ${rowsAfter}.`);
    expect(msg).not.toMatch(/Success/i);
    expect(red).toEqual({ name: true, desc: true, code: false });
    for (const v of Object.values(lens)) expect(v).toBe(50);
    expect(rowsAfter).toBe(rowsBefore);
  });

  test('E2E-ORG-062 Duplicate designation name / code @e2e @org-masters @negative', async ({ page }) => {
    expected('Same name with a new code: intended error, no record (ORG-BR-028, E2-ORG-02) — currently "Designation Added Successfully" and a second record; same code QAD1 on "QA Auto Desig B": proposed "Code already exists" (Unverified, OI-131) — recorded.');
    await openList(page, 'desig');
    let { desigA, desigACode } = readState(S);
    if (!desigA || !(await tableRows(page)).some((r) => r.includes(desigA))) {
      const r = await addRecord(page, 'desig', `QA Auto Desig A ${stamp()}`, `QAD${stamp().slice(0, 3)}`);
      desigA = r.name; desigACode = (r.row.match(/QAD\w+/) || [''])[0];
      saveState(S, { desigA, desigACode });
    }
    // 1. Same name, new code
    const dup = await addRecord(page, 'desig', desigA, `QAN${stamp().slice(0, 3)}`);
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const count = (await tableRows(page)).filter((r) => r.includes(desigA)).length;
    // 2. New name, same code
    const b = await addRecord(page, 'desig', `QA Auto Desig B ${stamp()}`, desigACode);
    if (b.row) saveState(S, { desigB: b.name });
    actual(`Same name: "${dup.msg}", rows ${count}. Same code ${desigACode}: "${b.msg}", created ${!!b.row} (OI-131).`);
    if (count > 1) {
      failureType('Known defect', 'E2-ORG-02 (duplicate designation name accepted) still present');
      logCleanup(`Duplicate designation "${desigA}" in QA Auto${hasYes('E2E-ORG-062') ? ' (yes given: delete by hand)' : ' (deleting needs the tester\'s yes)'}.`);
    }
    expect(dup.msg).not.toMatch(/Success/i);
    expect(count).toBe(1);
  });

  test('E2E-ORG-063 Assign designation to an employee; counter; inline Add New @e2e @org-masters', async ({ page }) => {
    needsYes('E2E-ORG-063', 'employee data change (QA employee designation); inline designation from Add Employee');
    const emp = process.env.E2E_ID_EMPLOYEE || readState('e2e-org-jobtype').idOne;
    test.skip(!emp, 'Test data: needs QA employee "QA Auto IdOne" (E2E_ID_EMPLOYEE, or from E2E-ORG-053).');
    expected('"Success — Employee Updated Successfully"; Designation No Of Employees +1; inline "QA Auto Desig Inline" created from Add Employee › Designation › Add New and listed on the Designation page.');
    await openList(page, 'desig');
    const { desigA } = readState(S);
    const name = desigA && (await tableRows(page)).some((r) => r.includes(desigA)) ? desigA : (await addRecord(page, 'desig', `QA Auto Desig A ${stamp()}`)).name;
    const before = countOf((await tableRows(page)).find((r) => r.includes(name)) || '');
    // 1. Assign
    const msg = await assign(page, emp, 'desig', name);
    // 2. Counter
    await openList(page, 'desig');
    const after = countOf((await tableRows(page)).find((r) => r.includes(name)) || '');
    // 3. Inline Add New
    const inline = `QA Auto Desig Inline ${stamp()}`;
    const form = new AddEmployeePage(page); await form.open();
    await (await form.dropdown('Designation')).click();
    await page.locator('[cmdk-item], [role=option], button').filter({ hasText: /^\s*\+?\s*Add New\s*$/i }).filter({ visible: true }).first().click();
    const d = dialog(page);
    await fill(d, KINDS.desig.label, inline); await fill(d, /Description/i, 'QA Auto').catch(() => {});
    const inlineMsg = await clickAndRead(d, /^(Add|Save|Submit)$/i);
    test.info().annotations.push({ type: 'Created data', description: `Designation ${inline} (inline) in QA Auto` });
    await openList(page, 'desig');
    const listed = (await tableRows(page)).some((r) => r.includes(inline));
    actual(`Assign "${name}" to ${emp}: "${msg}"; count ${before} → ${after}; inline: "${inlineMsg}", listed ${listed}.`);
    expect(msg).toMatch(/Employee Updated Successfully/i);
    expect(after).toBe(before + 1);
    expect(listed).toBe(true);
  });

  test('E2E-ORG-064 Edit and delete designations @e2e @org-masters @negative', async ({ page }) => {
    needsYes('E2E-ORG-064', 'delete');
    expected('Edit of unused "QA Auto Desig B" saves (message OI-132 recorded); B deleted; "QA Auto Desig A" (with employees) blocked with a message (ORG-BR-014).');
    await openList(page, 'desig');
    const { desigB } = readState(S);
    const b = desigB && (await tableRows(page)).some((r) => r.includes(desigB)) ? desigB : (await addRecord(page, 'desig', `QA Auto Desig B ${stamp()}`)).name;
    // 1. Edit B
    const edit = await editDescription(page, b, 'QA Auto edited');
    // 2. Delete B
    const del = await deleteRow(page, b);
    // 3. Delete a designation in use
    const list = listPage(page, 'desig');
    const used = list.rowWithEmployees(/QA Auto Desig/);
    test.skip(!(await used.count()), 'Test data: no QA Auto designation with employees (run E2E-ORG-063 first).');
    const usedName = (await list.nameCell(used).innerText()).trim();
    const blocked = await deleteRow(page, usedName);
    actual(`Edit B: "${edit || 'none'}" (OI-132). Delete B: confirmation "${del.confirm.slice(0, 150)}", "${del.msg || 'none'}", gone ${del.gone}. Delete "${usedName}": "${blocked.msg || 'none'}", gone ${blocked.gone}.`);
    expect(edit).not.toMatch(/error|fail/i);
    expect(del.gone).toBe(true);
    expect(blocked.gone).toBe(false);
    expect(blocked.msg).toMatch(/employee|in use|cannot|assigned/i);
  });
});

test.describe('E2E › Organization › Department', () => {

  test('E2E-ORG-065 Department list layout @e2e @org-masters @prod-safe', async ({ page }) => {
    expected('Title Department with ⓘ; Add Department; columns Name (sortable), Description, Code (sortable), No Of Employees; pencil / trash trailing; pager "1 to N of N"; no parent department or department head anywhere.');
    await openList(page, 'dept');
    const l = await listLayout(page, 'dept');
    const d = await openAdd(page, 'dept');
    const form = (await d.innerText()).replace(/\s+/g, ' ');
    await listPage(page, 'dept').dialogCancel.click();
    const extra = /Parent Department|Department Head|Head of Department/i.test(`${l.body} ${form}`);
    actual(`Headers ${l.heads.join(' | ')}; sort first row "${l.firstBefore.slice(0, 30)}" / "${l.afterName.slice(0, 30)}"; action icons ${l.icons}; pager ${(l.body.match(/\d+ to \d+ of \d+/) || ['none'])[0]}; parent / head shown ${extra}.`);
    for (const c of [/Name/, /Description/, /Code/, /No Of Employees/]) expect(l.heads.join(' | ')).toMatch(c);
    expect(l.icons).toBeGreaterThanOrEqual(2);
    expect(l.body).toMatch(/1 to \d+ of \d+/);
    expect(extra).toBe(false);
  });

  test('E2E-ORG-066 Add Department and see it everywhere; Cancel @e2e @org-masters', async ({ page }) => {
    expected('Form Department* ("Enter Department"), Description*, Code, Cancel, Add; Cancel creates nothing; "Success — Department Added Successfully"; row with 0 employees; offered on the Employee form (and other pickers).');
    await openList(page, 'dept');
    const rowsBefore = (await tableRows(page)).length;
    // 1–3. Form, fill, Cancel
    let d = await openAdd(page, 'dept');
    const labels = await fieldLabels(d);
    const deptList = listPage(page, 'dept');
    const ph = await deptList.dialogPlaceholder('Enter Department').count();
    await fill(d, KINDS.dept.label, `QA Auto Dept Cancel ${stamp()}`); await fill(d, /Description/i, 'QA Auto');
    await deptList.dialogCancel.click();
    await pause(page, 1500);
    const rowsAfterCancel = (await tableRows(page)).length;
    // 4. Add
    const r = await addRecord(page, 'dept', `QA Auto Dept A ${stamp()}`, `QADP${stamp().slice(0, 2)}`);
    if (r.row) saveState(S, { deptA: r.name });
    // 5. Pickers
    const form = new AddEmployeePage(page); await form.open();
    const onEmp = (await form.options('Department').catch(() => [])).some((o) => o.includes(r.name));
    actual(`Labels ${labels.join(' | ')}; placeholder ×${ph}; rows ${rowsBefore} → ${rowsAfterCancel} after Cancel; "${r.msg}"; row "${r.row}"; Add Employee ${onEmp}.`);
    for (const x of [/Department/, /Description/, /Code/]) expect(labels.join(' | ')).toMatch(x);
    expect(ph).toBe(1);
    expect(rowsAfterCancel).toBe(rowsBefore);
    expect(r.msg).toMatch(KINDS.dept.msg);
    expect(countOf(r.row)).toBe(0);
    expect(onEmp).toBe(true);
  });

  test('E2E-ORG-067 Add Department empty and duplicate name @e2e @org-masters @negative', async ({ page }) => {
    expected('Add empty: Department and Description outlined red, Code not, nothing sent (ORG-BR-029). Same name again: intended error, no duplicate (ORG-BR-028; current behaviour OI-133 recorded).');
    await openList(page, 'dept');
    const d = await openAdd(page, 'dept');
    const posts = []; page.on('request', (q) => { if (q.method() === 'POST' && /department/i.test(q.url())) posts.push(q.url()); });
    // 1. Empty
    const msg = await clickAndRead(d, /^Add$/i, 5_000);
    const isRed = async (re) => field(d, re).evaluate((e) => /239, 68, 68|220, 38, 38|255, 0, 0/.test(getComputedStyle(e).borderColor) || e.getAttribute('aria-invalid') === 'true').catch(() => false);
    const red = { name: await isRed(KINDS.dept.label), desc: await isRed(/Description/i), code: await isRed(/^Code/i) };
    await listPage(page, 'dept').dialogCancel.click();
    // 2. Duplicate
    let { deptA } = readState(S);
    if (!deptA || !(await tableRows(page)).some((r) => r.includes(deptA))) { deptA = (await addRecord(page, 'dept', `QA Auto Dept A ${stamp()}`)).name; saveState(S, { deptA }); }
    const dup = await addRecord(page, 'dept', deptA);
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const count = (await tableRows(page)).filter((r) => r.includes(deptA)).length;
    actual(`Empty: "${msg || 'none'}", red ${JSON.stringify(red)}, POSTs ${posts.length}. Duplicate "${deptA}": "${dup.msg}", rows ${count} (OI-133).`);
    if (count > 1) { failureType('Application defect (to confirm)', 'OI-133: duplicate department name accepted'); logCleanup(`Duplicate department "${deptA}" in QA Auto (deleting needs the tester's yes).`); }
    expect(red).toEqual({ name: true, desc: true, code: false });
    expect(dup.msg).not.toMatch(/Success/i);
    expect(count).toBe(1);
  });

  test('E2E-ORG-068 Department counter, edit and delete guard @e2e @org-masters @negative', async ({ page }) => {
    needsYes('E2E-ORG-068', 'delete; employee change (QA employee department)');
    const emp = process.env.E2E_DEPT_EMPLOYEE || process.env.E2E_ID_EMPLOYEE || readState('e2e-org-jobtype').idOne;
    test.skip(!emp, 'Test data: needs a QA employee in QA Auto (E2E_DEPT_EMPLOYEE).');
    expected('Assigning the employee to "QA Auto Dept A" raises its count by 1; editing unused "QA Auto Dept B" saves (message OI-133 recorded); B deleted; A blocked with a message (ORG-BR-014).');
    await openList(page, 'dept');
    let { deptA } = readState(S);
    if (!deptA || !(await tableRows(page)).some((r) => r.includes(deptA))) { deptA = (await addRecord(page, 'dept', `QA Auto Dept A ${stamp()}`)).name; saveState(S, { deptA }); }
    const deptB = (await addRecord(page, 'dept', `QA Auto Dept B ${stamp()}`)).name;
    const before = countOf((await tableRows(page)).find((r) => r.includes(deptA)) || '');
    // 1. Assign
    const msg = await assign(page, emp, 'dept', deptA);
    await openList(page, 'dept');
    const after = countOf((await tableRows(page)).find((r) => r.includes(deptA)) || '');
    // 2. Edit B
    const edit = await editDescription(page, deptB, 'QA Auto edited');
    // 3. Delete B
    const delB = await deleteRow(page, deptB);
    // 4. Delete A
    const delA = await deleteRow(page, deptA);
    actual(`Assign: "${msg}", count ${before} → ${after}; edit B "${edit || 'none'}" (OI-133); delete B "${delB.msg || 'none'}", gone ${delB.gone}; delete A "${delA.msg || 'none'}", gone ${delA.gone}.`);
    expect(after).toBe(before + 1);
    expect(edit).not.toMatch(/error|fail/i);
    expect(delB.gone).toBe(true);
    expect(delA.gone).toBe(false);
    expect(delA.msg).toMatch(/employee|in use|cannot|assigned/i);
  });
});
