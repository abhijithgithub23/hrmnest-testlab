// ------------------------------------------------------------------
// E2E — Employee Profile › Edit Employee Profile and its Basic tab (E2E-EMP-077…088), approved 29-Nov-2026.
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md, "# Part: Employee Profile"
// (EMP-P-04, EMP-P-04-T1). Manual: UserManual/Manual/C03_Employee_Management.md.
// Added only — not run. Edits only on "QA Auto …" employees of the QA Auto organisation (qaAdmin).
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, needsYes, startToasts, toastTexts, stamp } = require('../../utils/sanity');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { envKey } = require('../../config/environments');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { tenantMasters } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)

const LIST = '/app/employeeprofile/activeemployee';
const TABS = ['Basic', 'Personal', 'Professional', 'Shift Preferences', 'Employee Documents', 'Dependents', 'Emergency Contacts', 'Separation'];
const envVal = (k) => (process.env[k] || '').trim();
const MASTERS = { jobType: envVal('E2E_QA_JOBTYPE') };
// the organisation's own Job Type / Branch / Designation / Department where the tester's Test Data names none
// (Organization lists; created when a list is empty) - never a fixed name (tester, 2-Dec-2026)
test.beforeAll(async ({ browser }) => { const own = await tenantMasters(browser, 'qaAdmin'); for (const k of Object.keys(MASTERS)) if (!MASTERS[k]) MASTERS[k] = own[k]; });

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
async function openList(page, tab = null) {
  await openMenu(page, 'Employee(?: Profile)?', 'Active Employees?', LIST);
  await expect(page.getByText('Active Employees').first()).toBeVisible({ timeout: 120_000 });
  await pause(page, 2500);
  if (tab) { await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(tab, { exact: true }).first().click(); await pause(page, 3000); }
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
/** Pencil → Edit Employee Profile (Basic). */
async function openEdit(page, name, tab = null) {
  await openList(page, tab); await search(page, name);
  await pencil(cardOf(page, name)).click();
  await page.waitForURL(/editemployee/, { timeout: 120_000 }).catch(() => {});
  await expect(page.getByPlaceholder('Enter First Name')).toBeVisible({ timeout: 120_000 });
  await pause(page, 2500);
  return new AddEmployeePage(page);
}
async function openTab(page, name) { await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(name, { exact: true }).first().click(); await pause(page, 2000); }
async function press(page, name = /^Update$/, waitMs = 60_000) {
  const mark = await startToasts(page);
  await page.getByRole('button', { name }).last().click();
  return toastTexts(page, mark, waitMs, /Success|Successfully|Error|exists|required/i);
}
const value = async (form, label) => (await (await form.dropdown(label)).innerText().catch(() => '')).trim();
async function listOptions(page, form, label) { const o = await form.options(label).catch(() => []); return o.filter((x) => !/Add New|No data/i.test(x)); }
async function requiredLabels(page) {
  return page.evaluate(() => [...document.querySelectorAll(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) *')].filter((e) => e.childElementCount === 0 && /This field is required/.test(e.textContent)).map((m) => {
    let box = m.parentElement; let label = '';
    for (let i = 0; i < 4 && box && !label; i++, box = box.parentElement) { const l = [...box.querySelectorAll('label, p, span, div')].find((x) => x.childElementCount === 0 && /\S/.test(x.textContent) && !/This field is required/.test(x.textContent)); if (l) label = l.textContent.replace('*', '').trim(); }
    return label;
  }));
}

test.describe('E2E › Employee Profile › Edit Employee Profile (Basic)', () => {
  test.slow();

  test('E2E-EMP-077 Edit page: title, Notes button, all tabs @e2e @employee @prod-safe', async ({ page }) => {
    expected('Title Edit Employee Profile; Notes button top right (US13: Notes among tabs); tabs Basic, Personal, Professional, Shift Preferences, Employee Documents, Dependents, Emergency Contacts, Separation all clickable');
    await signIn(page, 'qaAdmin');
    const name = await qaEmployee(page);
    // 1. Pencil on the card
    await openEdit(page, name);
    const text = await mainText(page);
    const notes = await page.getByRole('button', { name: /^Notes$/ }).count() + await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText('Notes', { exact: true }).count();
    // 2. Click each tab; use ›
    const failed = [];
    for (const t of TABS) {
      const tab = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(t, { exact: true }).first();
      if (!(await tab.isVisible().catch(() => false))) await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByRole('button', { name: /›|next|scroll/i }).first().click().catch(() => {});
      const before = await mainText(page);
      await tab.click({ timeout: 5000 }).catch(() => failed.push(t));
      await pause(page, 1200);
      if (t !== 'Basic' && (await mainText(page)) === before) failed.push(`${t} (no change)`);
    }
    actual(`Title ${/Edit Employee Profile/.test(text) ? 'shown' : 'missing'}; Notes ${notes ? 'present' : 'absent'} (server ${envKey}); tabs not usable: ${failed.join(', ') || 'none'}.`);
    expect(text).toMatch(/Edit Employee Profile/);
    expect(notes).toBeGreaterThan(0);
    expect(failed).toEqual([]);
  });

  test('E2E-EMP-078 Each tab saves independently @e2e @employee', async ({ page }) => {
    expected('Only the submitted tab is saved; unsaved Basic change lost; Basic / Personal saves show "Employee Updated Successfully" (may take ~18 s)');
    await signIn(page, 'qaAdmin');
    const name = await qaEmployee(page);
    const form = await openEdit(page, name);
    const ext = await form.controlUnder('Extension', 'input');
    const oldExt = await ext.inputValue();
    // 1. Change a Basic field, no Update
    await ext.fill('987');
    // 2. Shift Preferences: Submit a change
    await openTab(page, 'Shift Preferences');
    const contract = await form.controlUnder('Contract Hours', 'input');
    const oldContract = await contract.inputValue();
    await contract.fill(String((+oldContract || 40) === 39 ? 38 : 39));
    const sub = await press(page, /^Submit$/);
    // 3. Return to Basic  4. Reopen from the list
    await openTab(page, 'Basic');
    await openEdit(page, name);
    const extAfter = await (await form.controlUnder('Extension', 'input')).inputValue();
    await openTab(page, 'Shift Preferences');
    const contractAfter = await (await form.controlUnder('Contract Hours', 'input')).inputValue();
    // restore Contract Hours
    await (await form.controlUnder('Contract Hours', 'input')).fill(oldContract); const restore = await press(page, /^Submit$/);
    actual(`Shift Preferences submit "${sub}"; reopened: Extension "${extAfter}" (was "${oldExt}", typed 987 unsaved); Contract Hours "${contractAfter}" (was "${oldContract}"); restored "${restore}".`);
    expect(sub).toMatch(/Success/i);
    expect(extAfter).toBe(oldExt);
    expect(contractAfter).not.toBe(oldContract);
  });

  test('E2E-EMP-079 Direct URL / refresh @e2e @employee @negative @prod-safe', async ({ page, context }) => {
    expected('Intended: page loads. Observed: loading bar never finishes (OI-476) — record per build');
    await signIn(page, 'qaAdmin');
    const name = await qaEmployee(page);
    await openEdit(page, name);
    const url = page.url();
    // 1. Refresh
    await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(10_000);
    const afterRefresh = await page.getByPlaceholder('Enter First Name').isVisible().catch(() => false);
    // 2. Paste the URL in a new tab; wait ≥ 10 s
    const tab = await context.newPage();
    await tab.goto(url, { waitUntil: 'domcontentloaded' }); await tab.waitForTimeout(12_000);
    const direct = await tab.getByPlaceholder('Enter First Name').isVisible().catch(() => false);
    await tab.close();
    actual(`${url}: after refresh form ${afterRefresh ? 'loaded' : 'NOT loaded'}; direct URL in a new tab ${direct ? 'loaded' : 'NOT loaded'} (OI-476).`);
    if (!afterRefresh || !direct) failureType('Known defect', 'OI-476 still present (edit page does not load on refresh / direct URL)');
    expect(afterRefresh).toBe(true);
    expect(direct).toBe(true);
  });

  test('E2E-EMP-080 Basic edit loads saved values @e2e @employee @prod-safe', async ({ page }) => {
    expected('All saved values loaded; Roles as chips; Supervisor value; Work Email* read-only; Employee ID Format box editable; Update instead of Add / Self Onboarding; existing Subordinates not pre-selected (observed, OI-478)');
    await signIn(page, 'qaAdmin');
    const name = envVal('E2E_MGR_EMPLOYEE') || await qaEmployee(page);
    // 1. Open Basic  2. Read fields
    const form = await openEdit(page, name);
    const first = await form.firstName.inputValue(); const last = await form.lastName.inputValue();
    const emailRO = await form.workEmail.evaluate((e) => e.readOnly || e.disabled);
    const formatEditable = await (await form.controlUnder('Format', 'input')).evaluate((e) => !e.readOnly && !e.disabled).catch(() => null);
    const roles = (await (await form.controlUnder('Roles', 'div, button, [role="combobox"]')).innerText().catch(() => '')).trim();
    const supervisor = await value(form, 'Supervisor');
    const subs = await value(form, 'Subordinates');
    const buttons = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByRole('button').allInnerTexts()).map((t) => t.trim());
    actual(`First "${first}", Last "${last}"; Work Email read-only ${emailRO}; Format editable ${formatEditable}; Roles "${roles}"; Supervisor "${supervisor}"; Subordinates "${subs}" (OI-478); buttons: ${buttons.filter((b) => /Update|Add|Self Onboarding/.test(b)).join(', ')}.`);
    expect(name).toContain(first);
    expect(emailRO).toBe(true);
    expect(formatEditable).toBe(true);
    expect(roles).toMatch(/Employee/);
    expect(supervisor).not.toBe('');
    expect(buttons).toContain('Update');
    expect(buttons).not.toContain('Self Onboarding');
    expect(buttons.filter((b) => b === 'Add').length).toBe(0);
  });

  test('E2E-EMP-081 Update Basic (Designation via + Add New) @e2e @employee', async ({ page }) => {
    expected('"Success — Employee Updated Successfully"; values kept; card shows new designation; sign-in identity and record both updated');
    await signIn(page, 'qaAdmin');
    const name = envVal('E2E_EDIT_EMPLOYEE') || await qaEmployee(page);
    const form = await openEdit(page, name);
    const desig = `QA Auto Desig2 ${stamp()}`;
    // 1. + Add New Designation
    await (await form.dropdown('Designation')).click(); await page.locator('[cmdk-item], [role=option], button').filter({ hasText: /^\s*\+?\s*Add New\s*$/i }).filter({ visible: true }).first().click()
      .catch(async () => { await page.keyboard.press('Escape'); await page.getByText(/Add New/).nth(2).click(); });
    const dlg = page.locator('[role=dialog]').last(); await dlg.locator('input').first().fill(desig);
    const mark = await startToasts(page); await dlg.getByRole('button', { name: /^(Add|Save|Submit|Create)$/i }).last().click();
    const desigMsg = await toastTexts(page, mark, 30_000);
    test.info().annotations.push({ type: 'Created data', description: `Designation "${desig}" on ${name}` });
    // 2. Weekend Holidays "Second-Saturday"
    await form.choose('Weekend Holidays', 'Second-Saturday').catch(() => {});
    await page.keyboard.press('Escape');
    // 3. Update  4. Reopen; check card
    const msg = await press(page, /^Update$/, 90_000);
    await openList(page); await search(page, name);
    const card = (await cardOf(page, name).innerText().catch(() => '')).trim();
    const f2 = await openEdit(page, name);
    const weekend = await value(f2, 'Weekend Holidays');
    actual(`Inline designation "${desigMsg}"; update "${msg}"; card: ${card.replace(/\n+/g, ' | ')}; Weekend Holidays "${weekend}".`);
    expect(msg).toMatch(/Success[\s\S]*Employee Updated Successfully/i);
    expect(card).toContain(desig);
    expect(weekend).toMatch(/Second-Saturday/i);
  });

  test('E2E-EMP-082 Required-field validation on edit @e2e @employee @negative @prod-safe', async ({ page }) => {
    expected('"This field is required" on First Name, Working hour, Supervisor; nothing saved');
    await signIn(page, 'qaAdmin');
    const name = await qaEmployee(page);
    const form = await openEdit(page, name);
    // 1. Clear First Name, Working hour, Supervisor (Not Applicable unticked)
    await form.firstName.fill('');
    for (const l of ['Working hour', 'Supervisor']) {
      const box = await form.dropdown(l);
      await box.hover(); await box.locator('xpath=..').locator('[aria-label*="clear" i], [class*="clear" i], svg').last().click().catch(() => {});
    }
    const na = page.getByText('Not Applicable', { exact: true }).first();
    const naOn = await na.locator('xpath=preceding::*[@role="checkbox" or self::input[@type="checkbox"]][1]').evaluate((e) => e.checked || e.getAttribute('data-state') === 'checked').catch(() => false);
    if (naOn) await na.click();
    // Read-only case (also on Production): an employee write that slips through validation is counted and blocked
    const sent = [];
    await page.route(/\/v4\/.*employee/i, (route) => {
      if (['POST', 'PUT', 'PATCH'].includes(route.request().method())) { sent.push(route.request().url()); return route.abort(); }
      return route.continue();
    });
    // 2. Update
    await page.getByRole('button', { name: /^Update$/ }).last().click(); await pause(page, 2500);
    const flagged = await requiredLabels(page);
    actual(`Flagged: ${flagged.join(', ') || 'none'}; requests sent ${sent.length} (left without saving).`);
    expect(flagged.some((f) => /^First Name/i.test(f))).toBe(true);
    expect(flagged.some((f) => /^Working hour/i.test(f))).toBe(true);
    expect(flagged.some((f) => /^Supervisor/i.test(f))).toBe(true);
    expect(sent).toEqual([]);
  });

  test('E2E-EMP-083 Reporting lists exclude self / subordinates / supervisor @e2e @employee @negative @prod-safe', async ({ page }) => {
    expected('Supervisor list excludes A and B; Subordinates list excludes S ("No data" when only S remains)');
    await signIn(page, 'qaAdmin');
    // A supervises B; A has supervisor S
    const [a, b, s] = needData('E2E_REPORTING_CHAIN', 'QA Auto reporting chain "A;B;S" (A supervises B, S supervises A)').split(';').map((x) => x.trim());
    // 1. Open A › Basic  2. Supervisor list  3. Subordinates list
    const form = await openEdit(page, a);
    const sup = await listOptions(page, form, 'Supervisor');
    const subs = await listOptions(page, form, 'Subordinates');
    actual(`Supervisor list (${sup.length}): A ${sup.some((o) => o.includes(a)) ? 'OFFERED' : 'excluded'}, B ${sup.some((o) => o.includes(b)) ? 'OFFERED' : 'excluded'}; Subordinates list (${subs.length}): S ${subs.some((o) => o.includes(s)) ? 'OFFERED' : 'excluded'}.`);
    expect(sup.some((o) => o.includes(a))).toBe(false);
    expect(sup.some((o) => o.includes(b))).toBe(false);
    expect(subs.some((o) => o.includes(s))).toBe(false);
  });

  test('E2E-EMP-084 Adding a subordinate grants Reporting Manager @e2e @employee', async ({ page }) => {
    expected('Roles gain "Reporting Manager"; My Profile "Subordinates: QA Auto Emp1"; leave request routed to Mgr for approval; Structure shows the line');
    await signIn(page, 'qaAdmin');
    const mgr = needData('E2E_MGR_EMPLOYEE', 'QA Auto employee "QA Auto Mgr" with no subordinates');
    const emp1 = needData('E2E_EMP1_EMPLOYEE', 'QA Auto employee "QA Auto Emp1"');
    // 1. Select subordinate Emp1  2. Update  3. Roles chips
    const form = await openEdit(page, mgr);
    await form.choose('Subordinates', emp1); await page.keyboard.press('Escape');
    const msg = await press(page, /^Update$/, 90_000);
    const f2 = await openEdit(page, mgr);
    const roles = (await (await f2.controlUnder('Roles', 'div, button, [role="combobox"]')).innerText().catch(() => '')).trim();
    // Structure shows the line
    await openMenu(page, 'Organization', 'Structure', '/app/organization/structure'); await pause(page, 3000);
    const structure = await mainText(page);
    // 4. Sign in as Mgr → View Profile
    let profile = 'not checked (no E2E_MGR login)';
    if (envVal('E2E_MGR_USER')) {
      await signInAs(page, 'E2E_MGR', '"QA Auto Mgr"');
      await page.locator('header').getByRole('button').last().click().catch(() => {});
      await page.getByText('View Profile', { exact: true }).first().click().catch(() => {}); await pause(page, 4000);
      profile = (await mainText(page)).match(/Subordinates\s*:?[^\n]*/i)?.[0] || 'no Subordinates line';
    }
    // 5. Emp1 applies leave (US3) — routing checked in the Leave part; recorded here
    actual(`Update "${msg}"; Roles "${roles}"; Structure shows both ${structure.includes(mgr) && structure.includes(emp1)}; Mgr profile: ${profile}. Leave routing (US3): see Leave part.`);
    expect(msg).toMatch(/Employee Updated Successfully/i);
    expect(roles).toMatch(/Reporting Manager/);
    expect(structure).toContain(emp1);
    if (envVal('E2E_MGR_USER')) expect(profile).toContain(emp1);
  });

  test('E2E-EMP-085 Disabled employees in reporting lists @e2e @employee @negative @prod-safe', async ({ page }) => {
    expected('Observed: disabled employee still offered (OI-479 open) — record');
    await signIn(page, 'qaAdmin');
    const disabled = needData('E2E_DISABLED_EMPLOYEE', 'a disabled QA Auto employee ("QA Auto Toggle")');
    const name = await qaEmployee(page);
    // 1. Another employee's Supervisor and Subordinates lists
    const form = await openEdit(page, name);
    const sup = await listOptions(page, form, 'Supervisor');
    const subs = await listOptions(page, form, 'Subordinates');
    const inSup = sup.some((o) => o.includes(disabled)); const inSubs = subs.some((o) => o.includes(disabled));
    actual(`Disabled "${disabled}": Supervisor list ${inSup ? 'offers' : 'excludes'}; Subordinates list ${inSubs ? 'offers' : 'excludes'} (OI-479 record).`);
    test.info().annotations.push({ type: 'Record', description: `OI-479: disabled employee offered in Supervisor ${inSup}, Subordinates ${inSubs}` });
    expect(sup.length).toBeGreaterThan(0);
  });

  test('E2E-EMP-086 Change Job Type on edit @e2e @employee', async ({ page }) => {
    expected('Backdrop keeps old ID; clicking assigns new series ID; card shows the new ID');
    await signIn(page, 'qaAdmin');
    const name = envVal('E2E_EDIT_EMPLOYEE') || await qaEmployee(page);
    const other = needData('E2E_SECOND_JOBTYPE', 'a second QA Auto Job Type with a different ID series');
    await openList(page); await search(page, name);
    const oldId = ((await cardOf(page, name).innerText()).trim().split('\n')[0] || '').trim();
    // 1. Change Job Type → backdrop → Update
    let form = await openEdit(page, name);
    await form.choose('Job Type', other); await pause(page, 1000); await page.mouse.click(5, 5);
    const m1 = await press(page, /^Update$/, 90_000);
    await openList(page); await search(page, name);
    const id1 = ((await cardOf(page, name).innerText()).trim().split('\n')[0] || '').trim();
    // 2. Change again → click proposed ID → Update
    form = await openEdit(page, name);
    await form.choose('Job Type', other).catch(() => {});
    const newId = await form.acceptAutoGeneratedId();
    const m2 = await press(page, /^Update$/, 90_000);
    await openList(page); await search(page, name);
    const id2 = ((await cardOf(page, name).innerText()).trim().split('\n')[0] || '').trim();
    test.info().annotations.push({ type: 'Changed data', description: `${name}: Job Type → ${other}, ID ${oldId} → ${id2}` });
    actual(`Old ID ${oldId}; backdrop + Update "${m1}" → card ${id1}; assigned ${newId} + Update "${m2}" → card ${id2}.`);
    expect(id1).toBe(oldId);
    expect(id2).toBe(newId.replace(/-/g, ''));
  });

  test('E2E-EMP-087 Edit Employee ID Format box @e2e @employee @negative', async ({ page }) => {
    expected('Record whether the change is saved (OI-477)');
    await signIn(page, 'qaAdmin');
    const name = envVal('E2E_EDIT_EMPLOYEE') || await qaEmployee(page);
    // 1. Change the Format box  2. Update  3. Reopen and check card
    let form = await openEdit(page, name);
    const box = await form.controlUnder('Format', 'input'); const old = await box.inputValue();
    const changed = /^\d+$/.test(old) ? String(+old + 900).padStart(old.length, '0') : `${old}9`;
    await box.fill(changed);
    const msg = await press(page, /^Update$/, 90_000);
    form = await openEdit(page, name);
    const after = await (await form.controlUnder('Format', 'input')).inputValue();
    await openList(page); await search(page, name);
    const card = ((await cardOf(page, name).innerText()).trim().split('\n')[0] || '').trim();
    actual(`Format "${old}" → typed "${changed}", update "${msg}"; reopened "${after}"; card ID ${card} — ${after === changed ? 'saved' : 'NOT saved'} (OI-477 record).`);
    test.info().annotations.push({ type: 'Record', description: `OI-477: Format box change ${after === changed ? 'saved' : 'not saved'}` });
    if (after === changed) { const f = await openEdit(page, name); await (await f.controlUnder('Format', 'input')).fill(old); await press(page, /^Update$/, 90_000); }
    expect(msg).not.toBe('');
  });

  test('E2E-EMP-088 Re-saving Basic without re-selecting subordinates @e2e @employee @negative', async ({ page }) => {
    expected('Record whether the existing subordinate link is kept or dropped (OI-478)');
    await signIn(page, 'qaAdmin');
    const mgr = needData('E2E_MGR_EMPLOYEE', '"QA Auto Mgr" with a subordinate (after E2E-EMP-084)');
    const emp1 = needData('E2E_EMP1_EMPLOYEE', 'its subordinate "QA Auto Emp1"');
    // 1. Open Basic (Subordinates empty)  2. Update without changes
    const form = await openEdit(page, mgr);
    const subsShown = await value(form, 'Subordinates');
    const msg = await press(page, /^Update$/, 90_000);
    // 3. Subordinate's Supervisor (and Structure)
    const f2 = await openEdit(page, emp1);
    const sup = await value(f2, 'Supervisor');
    const kept = sup.includes(mgr.replace(/^QA /, '')) || sup.includes(mgr);
    actual(`Subordinates shown "${subsShown}"; update "${msg}"; ${emp1}'s Supervisor "${sup}" → link ${kept ? 'kept' : 'DROPPED'} (OI-478 record).`);
    test.info().annotations.push({ type: 'Record', description: `OI-478: subordinate link ${kept ? 'kept' : 'dropped'} after re-saving Basic` });
    expect(msg).toMatch(/Employee Updated Successfully/i);
  });
});
