// ------------------------------------------------------------------
// E2E — Organization › Structure (E2E-ORG-040…045), approved 29-Nov-2026
// (E2E_Test_Cases_v0.1.md, part "Organization (part 1)"). Added, not yet run.
// Manual: B01_Organization_Setup.md, ORG-P-03 (read-only org chart, M1 node menu).
//
// QA Auto organisation ('qaAdmin'); the leave-chain case uses your organisation ('admin' + 'employee').
// Supervisor changes touch only QA employees named in .env.
// ------------------------------------------------------------------
const {
  test, expect, expected, actual, failureType, signIn, openMenu, seeTexts, choose, clickAndRead,
} = require('../../utils/sanity');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { ApplyLeavePage, LeaveStatusPage } = require('../../pages/LeavePages');
const { logCleanup } = require('../../utils/timeTravel');
const { StructurePage } = require('../../pages/OrganizationSetupPages');
const { employeeFact, orgName } = require('../../config/environments');
const { pause, appReady } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)
const TENANT = useTenantLeaveTypes(test);   // TENANT.leaveType: a leave type the Run-as Employee holds a balance in (Test Data "Leave type", else found / created)

// ---------------- helpers (only for this file) ----------------

async function openStructure(page, who = 'qaAdmin') {
  await signIn(page, who);
  await new StructurePage(page).open({ settleMs: 2500 });
}

const canvas = (page) => new StructurePage(page).canvas;
const nodes = (page) => new StructurePage(page).nodes;

/** Current viewport transform of the chart ("translate(x,y) scale(z)"). */
async function transform(page) {
  return new StructurePage(page).transform();
}
const scaleOf = (t) => Number((String(t).match(/scale\(([\d.]+)\)/) || [])[1] || NaN);

/** Opens an employee profile by name. */
async function openEmployee(page, name) {
  const list = new EmployeeListPage(page);
  await list.open(); await list.searchFor(name); await list.openProfile(name);
  await appReady(page, { idle: 60_000, extra: 2500 });   // was networkidle (60 s) + 2.5 s (speed plan, 2-Dec-2026)
}

test.describe('E2E › Organization › Structure', () => {

  test('E2E-ORG-040 Structure page layout and controls @e2e @org-structure @prod-safe', async ({ page }) => {
    expected('Title Structure with ⓘ and expand icon (page is read-only); node cards on the canvas; Zoom in, Zoom out, Fit view, Lock bottom left; mini-map bottom right; no 404 "Oops".');
    // 1. Open
    await openStructure(page);
    const st = new StructurePage(page);
    // 2. Header, canvas, controls, mini-map
    await seeTexts(st.main, [/^Structure$/]);
    const n = await nodes(page).count();
    const ctrls = await st.controlButtons.count();
    const mini = await st.minimaps.count();
    const box = await canvas(page).boundingBox();
    const cbox = await st.controls.boundingBox().catch(() => null);
    const mbox = await st.minimaps.first().boundingBox().catch(() => null);
    const oops = await page.getByText(/Oops/i).count();
    // 3. Expand icon
    const heading = st.heading;
    const icons = await heading.locator('xpath=following::*[name()="svg"][position()<=2]').count();
    await heading.locator('xpath=following::*[name()="svg"][2]').click().catch(() => {});
    await pause(page, 1000);
    actual(`Nodes ${n}; controls ${ctrls}; mini-map ${mini}; controls at ${cbox ? `${Math.round(cbox.x)},${Math.round(cbox.y)}` : 'n/a'}, mini-map at ${mbox ? `${Math.round(mbox.x)},${Math.round(mbox.y)}` : 'n/a'} in canvas ${box ? `${Math.round(box.width)}×${Math.round(box.height)}` : 'n/a'}; header icons ${icons}; Oops ×${oops}.`);
    expect(n).toBeGreaterThan(0);
    expect(ctrls).toBe(4);
    expect(mini).toBe(1);
    expect(oops).toBe(0);
    if (box && cbox) expect(cbox.x - box.x, 'controls bottom left').toBeLessThan(box.width / 2);
    if (box && mbox) expect(mbox.x - box.x, 'mini-map bottom right').toBeGreaterThan(box.width / 2);
    expect(icons).toBeGreaterThanOrEqual(2);
  });

  test('E2E-ORG-041 Node card content matches the employee record @e2e @org-structure @prod-safe', async ({ page }) => {
    const emp = process.env.E2E_CARD_EMPLOYEE;
    test.skip(!emp, 'Test data: needs QA employee "qa auto card one" (lower case) with Designation, Department, Branch and Job Type (E2E_CARD_EMPLOYEE).');
    expected('Card: header = Designation; photo placeholder; name capitalised ("Qa Auto Card One"); Employee ID with badge icon; Department; Branch with pin icon; Job Type; no "Undefined Undefined"; clicking does nothing.');
    await openStructure(page);
    const cap = emp.replace(/\b\w/g, (c) => c.toUpperCase()).replace(/\B\w+/g, (w) => w.toLowerCase());
    // 1. Find the card
    const st = new StructurePage(page);
    const card = st.node(new RegExp(emp, 'i'));
    await st.control(2).click().catch(() => {});      // fit view
    test.skip(!(await card.count()), `Test data: "${emp}" not drawn on Structure.`);
    const text = (await card.innerText()).replace(/\s+/g, ' ');
    const icons = await card.locator('svg, img').count();
    const undef = await page.getByText(/Undefined Undefined/).count();
    // 3. Click the card
    const before = await nodes(page).count();
    await card.click();
    await pause(page, 1500);
    const after = await nodes(page).count();
    // 2. Employee record
    await openEmployee(page, emp);
    const prof = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).replace(/\s+/g, ' ');
    const pick = (re) => (prof.match(re) || [])[1]?.trim() || '';
    const rec = { designation: pick(/Designation\s*:?\s*([A-Za-z][\w .-]{1,40}?)(?=\s+(Department|Branch|Job|Email|$))/), department: pick(/Department\s*:?\s*([A-Za-z][\w .-]{1,40}?)(?=\s+(Designation|Branch|Job|Email|$))/) };
    actual(`Card "${text}"; icons ${icons}; "Undefined Undefined" ×${undef}; nodes before/after click ${before}/${after}; record ${JSON.stringify(rec)}.`);
    expect(text).toContain(cap);
    if (rec.designation) expect(text.startsWith(rec.designation) || text.includes(rec.designation)).toBe(true);
    if (rec.department) expect(text).toContain(rec.department);
    expect(icons).toBeGreaterThanOrEqual(2);
    expect(undef).toBe(0);
    expect(after).toBe(before);
  });

  test('E2E-ORG-042 Zoom, fit, lock and mini-map behave @e2e @org-structure @prod-safe', async ({ page }) => {
    expected('Zoom in / out scale the chart; Fit view fits it to the canvas; Lock stops panning, a second click unlocks; mini-map shows the current viewport.');
    await openStructure(page);
    const btn = (i) => new StructurePage(page).control(i);      // + − fit lock
    const s0 = scaleOf(await transform(page));
    // 1. Zoom in twice, out twice
    await btn(0).click(); await btn(0).click(); await page.waitForTimeout(600);
    const sIn = scaleOf(await transform(page));
    await btn(1).click(); await btn(1).click(); await page.waitForTimeout(600);
    const sOut = scaleOf(await transform(page));
    // 2. Pan, then Fit view
    const box = await canvas(page).boundingBox();
    const drag = async () => { await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 150, box.y + box.height / 2 + 80, { steps: 8 }); await page.mouse.up(); await page.waitForTimeout(500); };
    await drag(); const panned = await transform(page);
    await btn(2).click(); await page.waitForTimeout(800); const fitted = await transform(page);
    // 3. Lock, drag, unlock
    await btn(3).click(); const lockedBefore = await transform(page); await drag(); const lockedAfter = await transform(page);
    await btn(3).click(); await drag(); const unlocked = await transform(page);
    // 4. Mini-map
    const mask = await new StructurePage(page).minimapMask.count();
    actual(`Scale start ${s0}, after 2× in ${sIn}, after 2× out ${sOut}; panned "${panned}", fit "${fitted}"; locked drag moved ${lockedBefore !== lockedAfter}; unlocked drag moved ${unlocked !== lockedAfter}; mini-map viewport mask ×${mask}.`);
    expect(sIn).toBeGreaterThan(s0);
    expect(sOut).toBeLessThan(sIn);
    expect(fitted).not.toBe(panned);
    expect(lockedAfter).toBe(lockedBefore);
    expect(unlocked).not.toBe(lockedAfter);
    expect(mask).toBeGreaterThan(0);
  });

  test('E2E-ORG-043 Tree from Supervisor relationships @e2e @org-structure', async ({ page }) => {
    const boss = process.env.E2E_BOSS_EMPLOYEE; const sub = process.env.E2E_SUB_EMPLOYEE;
    test.skip(!boss || !sub, 'Test data: needs QA employees "QA Auto Boss" and "QA Auto Sub" without supervisors (E2E_BOSS_EMPLOYEE / E2E_SUB_EMPLOYEE).');
    expected('No supervisors → top-level cards side by side in one flat row. After Sub\'s Supervisor = Boss: intended Sub drawn below Boss with a connector (ORG-BR-020); currently only top-level cards drawn (OI-182, E2-ORG-05).');
    // 1. Layout before
    await openStructure(page);
    const pos = async (n) => new StructurePage(page).node(new RegExp(n, 'i')).boundingBox().catch(() => null);
    const b1 = await pos(boss); const s1 = await pos(sub);
    // 2. Sub's supervisor = Boss
    await openEmployee(page, sub);
    const m = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))');
    await m.getByRole('button', { name: /Edit/i }).first().click().catch(() => {});
    await choose(m, /Supervisor/i, boss).catch(() => choose(m, /Reporting/i, boss));
    const msg = await clickAndRead(m, /^(Save|Update)$/i);
    logCleanup(`E2E-ORG-043 set the supervisor of ${sub} to ${boss} (QA Auto).`);
    // 3. Reopen Structure
    await openStructure(page);
    const st = new StructurePage(page);
    await st.control(2).click().catch(() => {});
    const b2 = await pos(boss); const s2 = await pos(sub);
    const edges = await st.edges.count();
    actual(`Before: Boss ${b1 ? Math.round(b1.y) : 'n/a'}, Sub ${s1 ? Math.round(s1.y) : 'n/a'} (y). Supervisor save "${msg}". After: Boss y ${b2 ? Math.round(b2.y) : 'n/a'}, Sub y ${s2 ? Math.round(s2.y) : 'not drawn'}; edges ${edges}.`);
    if (b1 && s1) expect(Math.abs(b1.y - s1.y), 'flat row before').toBeLessThan(5);
    expect(msg).toMatch(/Success/i);
    if (!s2 || !edges) failureType('Known defect', 'OI-182 / E2-ORG-05: subordinates and connectors not drawn');
    expect(s2, 'Sub drawn').not.toBeNull();
    expect(s2.y).toBeGreaterThan(b2.y);
    expect(edges).toBeGreaterThan(0);
  });

  test('E2E-ORG-044 Supervisor drives the leave approval chain @e2e @org-structure', async ({ page }) => {
    const supervisor = process.env.E2E_SUPERVISOR_NAME;
    test.skip(!supervisor, `Test data: needs a supervisor (or Person Responsible) set for the Run-as employee in ${orgName()} (E2E_SUPERVISOR_NAME).`);
    expected('With a supervisor the leave goes Supervisor → HR; without, Person Responsible → HR (ORG-BR-021); Structure is not used for approvals (OI-122). QA leave cancelled afterwards.');
    // 1. The Run-as employee applies one day QA leave
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page); await apply.open();
    await apply.chooseType(process.env.E2E_QA_LEAVE_TYPE || TENANT.leaveType).catch(() => {});
    const day = new Date(); day.setDate(day.getDate() + 14);
    if (day.getDay() === 0) day.setDate(day.getDate() + 1); if (day.getDay() === 6) day.setDate(day.getDate() + 2);
    await apply.chooseDates(day);
    await apply.submit();
    const msg = await apply.toastText().catch(() => '');
    logCleanup(`E2E-ORG-044: QA leave for ${employeeFact('NAME') || 'the Run-as employee'} on ${day.toDateString()} (${orgName()}) — cancel it if the test did not.`);
    // 2. Who sees it first
    const status = new LeaveStatusPage(page); await status.open();
    const row = (await page.locator('tbody tr').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
    await page.locator('tbody tr').first().click().catch(() => {});
    await pause(page, 2000);
    const detail = (await page.locator('[role=dialog], :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').last().innerText().catch(() => '')).replace(/\s+/g, ' ');
    // Cancel the QA leave
    await page.getByRole('button', { name: /^Cancel( Leave)?$/i }).first().click().catch(() => {});
    await page.getByRole('button', { name: /^(Yes|Confirm)$/i }).last().click().catch(() => {});
    actual(`Apply: "${msg}". Row: ${row.slice(0, 200)}. Approval detail: ${detail.slice(0, 400)}. (Step 3 — employee without supervisor — needs a second QA employee login; not run.)`);
    expect(msg).toMatch(/Success|applied/i);
    const first = detail.indexOf(supervisor); const hr = detail.search(/\bHR\b/);
    expect(first, 'supervisor listed as approver').toBeGreaterThanOrEqual(0);
    if (hr >= 0) expect(first).toBeLessThan(hr);
  });

  test('E2E-ORG-045 Node "⋯" menu (exploratory) @e2e @org-structure @prod-safe', async ({ page }) => {
    expected('"⋯" on a QA card opens a menu; every item recorded with a screenshot (OI-121); nothing on the chart changes.');
    await openStructure(page);
    const st = new StructurePage(page);
    const card = st.node(/QA/i);
    test.skip(!(await card.count()), 'Test data: no QA card on Structure.');
    const before = await nodes(page).count();
    // 1. Click "⋯"
    const dots = st.nodeMenuButton(card);
    await dots.click().catch(() => card.locator('button, svg').last().click());
    await pause(page, 1000);
    // 2. Record items
    const items = await st.nodeMenuItems.allInnerTexts();
    await test.info().attach('structure-node-menu', { body: await page.screenshot(), contentType: 'image/png' });
    // 3. Close
    await page.keyboard.press('Escape');
    const after = await nodes(page).count();
    actual(`Menu items: ${items.map((t) => t.trim()).join(' | ') || 'none'}; nodes before/after ${before}/${after}.`);
    expect(items.length, 'a menu opens').toBeGreaterThan(0);
    expect(after).toBe(before);
  });
});
