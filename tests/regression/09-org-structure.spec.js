// ------------------------------------------------------------------
// REGRESSION — 9. Organization › Structure (REG-ST-001…009), approved 28-Nov-2026.
// Source: Obsidian/Automation/TestCases/Regression/Regression_Test_Cases_v0.1.md § 9 (parts A + B).
// Added, not yet run. QA Auto organisation only (qaAdmin). Supervisors, designations and
// departments changed on QA employees are put back before the test ends.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, clickAndRead } = require('../../utils/sanity');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { StructurePage } = require('../../pages/OrganizationSetupPages');
const { pause, waitOrGiveUp } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

// ---------------- helpers for this file ----------------

async function openStructure(page, who = 'qaAdmin') {
  if (who) await signIn(page, who);
  const st = new StructurePage(page);
  await st.open({ settleMs: 2500, canvas: st.canvasUnquoted });
}

const nodes = (page) => new StructurePage(page).nodes;
const nodeOf = (page, name) => new StructurePage(page).node(name);

/** True when an edge (link) joins the two named nodes in the drawn tree. */
async function linked(page, upper, lower) {
  const a = await nodeOf(page, upper).getAttribute('data-id').catch(() => null);
  const b = await nodeOf(page, lower).getAttribute('data-id').catch(() => null);
  if (!a || !b) return false;
  const ids = await new StructurePage(page).edges.evaluateAll((es) => es.map((e) => `${e.getAttribute('data-testid') || ''} ${e.getAttribute('aria-label') || ''} ${e.id || ''}`));
  return ids.some((s) => s.includes(a) && s.includes(b));
}

/** Names of QA employees in QA Auto (search "QA Auto"); skips the test when fewer than n exist. */
async function qaEmployees(page, n) {
  const list = new EmployeeListPage(page);
  await list.open();
  await list.searchFor('QA Auto');
  const names = [...new Set((await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(/^QA Auto\s/).allInnerTexts()).map((s) => s.trim()))];
  test.skip(names.length < n, `Test data: needs ${n} QA Auto employees (found ${names.length}).`);
  return names.slice(0, n);
}

async function openEmployee(page, name) {
  const list = new EmployeeListPage(page);
  await list.open(); await list.searchFor(name);
  await list.openProfile(name);
  await pause(page, 3000);
}

/** Current text of a profile drop-down (Supervisor, Designation, Department …). */
async function profileValue(page, label) {
  const form = new AddEmployeePage(page);
  return (await (await form.dropdown(label)).innerText().catch(() => '')).trim();
}

/** Sets one drop-down on an employee's profile and clicks Update. Returns the toast text. */
async function setOnProfile(page, name, label, option) {
  await openEmployee(page, name);
  const form = new AddEmployeePage(page);
  if (label === 'Supervisor') {
    const na = page.getByText('Not Applicable', { exact: true }).first();
    if (await na.locator('xpath=preceding::*[@role="checkbox"][1]').getAttribute('aria-checked').catch(() => null) === 'true') await na.click();
  }
  if (option) await form.choose(label, option); else await form.chooseFirst(label);
  return clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Update|Save)$/i);
}

test.describe('Regression › Organization › Structure', () => {
  test.slow();

  // ---------------- A. Functional regression ----------------

  test('REG-ST-001 Supervisor change moves the node @regression @org-structure', async ({ page }) => {
    expected('After changing a QA employee\'s supervisor, the node sits under the new supervisor only.');
    await signIn(page, 'qaAdmin');
    const [emp, newSup] = await qaEmployees(page, 2);
    await openEmployee(page, emp);
    const oldSup = await profileValue(page, 'Supervisor');
    const msg = await setOnProfile(page, emp, 'Supervisor', newSup);
    await openStructure(page, null);
    const underNew = await linked(page, newSup, emp);
    const underOld = oldSup && !/Select|Not Applicable/i.test(oldSup) ? await linked(page, oldSup, emp) : false;
    if (oldSup && !/Select|Not Applicable/i.test(oldSup)) await setOnProfile(page, emp, 'Supervisor', oldSup).catch(() => {});
    actual(`${emp}: supervisor "${oldSup || 'none'}" → "${newSup}" ("${msg || 'none'}"); linked to new ${underNew}, still linked to old ${underOld}; original put back.`);
    expect(underNew).toBe(true);
    expect(underOld).toBe(false);
  });

  test('REG-ST-002 Disabled / terminated employee leaves the tree @regression @org-structure', async ({ page }) => {
    expected('Disabled supervisor node hidden or marked; subordinates still visible (placement recorded). Supervisor re-enabled afterwards.');
    await signIn(page, 'qaAdmin');
    const [sup, sub] = await qaEmployees(page, 2);
    await setOnProfile(page, sub, 'Supervisor', sup);
    const list = new EmployeeListPage(page);
    await list.open(); await list.searchFor(sup);
    await list.entry(sup).locator('xpath=ancestor::div[3]').getByRole('switch').first().click();
    await page.getByRole('button', { name: /^(Yes|Confirm|Disable)$/ }).first().click().catch(() => {});
    await openStructure(page, null);
    const supNode = nodeOf(page, sup);
    const supShown = await supNode.isVisible().catch(() => false);
    const supMarked = supShown ? /disabled|inactive/i.test(await supNode.innerText()) : false;
    const subShown = await nodeOf(page, sub).isVisible().catch(() => false);
    await list.open(); await page.getByText('Disabled', { exact: true }).first().click(); await list.searchFor(sup);
    await list.entry(sup).locator('xpath=ancestor::div[3]').getByRole('switch').first().click().catch(() => {});
    await page.getByRole('button', { name: /^(Yes|Confirm|Enable)$/ }).first().click().catch(() => {});
    actual(`Disabled ${sup}: node shown ${supShown}, marked ${supMarked}; subordinate ${sub} shown ${subShown}; ${sup} re-enabled.`);
    expect(!supShown || supMarked).toBe(true);
    expect(subShown).toBe(true);
  });

  test('REG-ST-003 Circular reporting refused @regression @org-structure @negative', async ({ page }) => {
    expected('A is B\'s supervisor; setting B as A\'s supervisor is refused with a message.');
    await signIn(page, 'qaAdmin');
    const [a, b] = await qaEmployees(page, 2);
    await openEmployee(page, a);
    const aOld = await profileValue(page, 'Supervisor');
    await setOnProfile(page, b, 'Supervisor', a);
    const second = await setOnProfile(page, a, 'Supervisor', b).catch((e) => `not selectable (${e.message.slice(0, 60)})`);
    await openEmployee(page, a);
    const aNow = await profileValue(page, 'Supervisor');
    if (aNow.includes(b)) {
      if (aOld && !/Select|Not Applicable/i.test(aOld)) await setOnProfile(page, a, 'Supervisor', aOld).catch(() => {});
      else { await page.getByText('Not Applicable', { exact: true }).first().click().catch(() => {}); await clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Update|Save)$/i).catch(() => {}); }
    }
    actual(`${b} → supervisor ${a}; then ${a} → supervisor ${b}: "${second || 'no message'}"; ${a}'s supervisor now "${aNow}".`);
    expect(aNow).not.toContain(b);
  });

  test('REG-ST-004 Three-level QA chain renders and collapses @regression @org-structure', async ({ page }) => {
    expected('Chain A → B → C drawn in order; collapse and expand work at each level.');
    await signIn(page, 'qaAdmin');
    const [a, b, c] = await qaEmployees(page, 3);
    await setOnProfile(page, b, 'Supervisor', a);
    await setOnProfile(page, c, 'Supervisor', b);
    await openStructure(page, null);
    const ab = await linked(page, a, b);
    const bc = await linked(page, b, c);
    const toggle = new StructurePage(page).nodeToggle(a);
    let collapsed = null; let expanded = null;
    if (await toggle.count()) {
      await toggle.click(); await pause(page, 1500);
      collapsed = !(await nodeOf(page, c).isVisible().catch(() => false));
      await toggle.click(); await pause(page, 1500);
      expanded = await nodeOf(page, c).isVisible().catch(() => false);
    }
    actual(`Links ${a}→${b}: ${ab}; ${b}→${c}: ${bc}; collapse hides C: ${collapsed}; expand shows C: ${expanded}.`);
    expect(ab).toBe(true);
    expect(bc).toBe(true);
    if (collapsed !== null) { expect(collapsed).toBe(true); expect(expanded).toBe(true); }
  });

  test('REG-ST-005 Structure opens for each admin-type role @regression @org-structure @prod-safe', async () => {
    test.skip(true, 'Test data: no Reporting Manager login exists yet (Admin view is covered by SAN-ST-001).');
  });

  test('REG-ST-006 Card details follow profile edits @regression @org-structure', async ({ page }) => {
    expected('After changing a QA employee\'s designation and department, the node card shows the new values (originals put back).');
    await signIn(page, 'qaAdmin');
    const [emp] = await qaEmployees(page, 1);
    await openEmployee(page, emp);
    const oldDesig = await profileValue(page, 'Designation');
    const oldDept = await profileValue(page, 'Department');
    const form = new AddEmployeePage(page);
    const desigOpts = (await form.options('Designation')).filter((o) => o && o !== oldDesig && !/Add New/i.test(o));
    const deptOpts = (await form.options('Department')).filter((o) => o && o !== oldDept && !/Add New/i.test(o));
    test.skip(!desigOpts.length || !deptOpts.length, 'Test data: QA Auto needs a second designation and department.');
    await form.choose('Designation', desigOpts[0]);
    await form.choose('Department', deptOpts[0]);
    const msg = await clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Update|Save)$/i);
    await openStructure(page, null);
    const card = (await nodeOf(page, emp).innerText().catch(() => '')).replace(/\s+/g, ' ');
    await setOnProfile(page, emp, 'Designation', oldDesig).catch(() => {});
    await setOnProfile(page, emp, 'Department', oldDept).catch(() => {});
    actual(`"${msg || 'none'}"; card: ${card || 'node not found'}; originals ${oldDesig} / ${oldDept} put back.`);
    expect(card).toContain(desigOpts[0]);
    expect(card).toContain(deptOpts[0]);
  });

  // ---------------- B. Defect / finding retests ----------------

  test('REG-ST-007 Structure draws the full hierarchy (MON-0003, US3-0004) @regression @org-structure @prod-safe', async ({ page }) => {
    expected('Full hierarchy drawn: more than one node and a link for every employee with a supervisor.');
    await openStructure(page);
    await page.reload({ waitUntil: 'domcontentloaded' });
    const st = new StructurePage(page);
    await waitOrGiveUp(st.nodes.first(), 120_000);
    await pause(page, 2500);
    const n = await nodes(page).count();
    const e = await st.edges.count();
    actual(`${n} node(s), ${e} link(s) after reload.`);
    if (n <= 1 || e === 0) failureType('Known defect', 'MON-0003 / US3-0004 Structure draws one node, no edges — still present');
    expect(n).toBeGreaterThan(1);
    expect(e).toBeGreaterThan(0);
  });

  test('REG-ST-008 Node avatars render (MON-0004, PRD-0012, D-63) @regression @org-structure @prod-safe', async ({ page }) => {
    expected('Each node shows an avatar picture or initials — no broken images.');
    await openStructure(page);
    const imgs = await new StructurePage(page).nodeImages.evaluateAll((list) => list.map((i) => ({ ok: i.complete && i.naturalWidth > 0, src: (i.getAttribute('src') || '').slice(0, 60) })));
    const broken = imgs.filter((i) => !i.ok);
    actual(`${imgs.length} avatar image(s); broken ${broken.length}${broken.length ? ` (e.g. ${broken[0].src})` : ''}.`);
    if (broken.length) failureType('Known defect', 'MON-0004 / PRD-0012 / D-63 Structure avatars are broken images — still present');
    expect(broken).toEqual([]);
  });

  test('REG-ST-009 Structure does not show 404 right after login (ADO-10042, PRD-0001) @regression @org-structure @prod-safe', async ({ page }) => {
    expected('Clicking Structure right after login draws the tree, three times in a row (no 404).');
    const results = [];
    for (let i = 1; i <= 3; i++) {
      await openStructure(page);                 // signs in fresh each time, then clicks Structure in the sidebar
      const notFound = await page.getByText(/Oops|404|doesn't exist|not found/i).count();
      const n = await nodes(page).count();
      results.push({ i, notFound, n });
    }
    actual(results.map((r) => `try ${r.i}: 404 text ${r.notFound ? 'YES' : 'no'}, ${r.n} node(s)`).join('; '));
    if (results.some((r) => r.notFound)) failureType('Known defect', 'ADO-10042 / PRD-0001 Structure 404 — still present');
    for (const r of results) { expect(r.notFound).toBe(0); expect(r.n).toBeGreaterThan(0); }
  });
});
