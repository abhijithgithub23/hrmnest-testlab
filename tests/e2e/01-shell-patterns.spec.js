// ------------------------------------------------------------------
// E2E — Application shell 3/3: common page patterns, Not Found, Complete Profile, View Profile,
// isolation and the daily workflow (E2E-SHL-042…059), approved 29-Nov-2026
// (E2E_Test_Cases_v0.1.md, Part "Application shell …"). Manual: C01_Application_Shell.md
// (SYS-P-05 … SYS-P-08, SYS-BR-024, WF-06). Added only — not run (tester: "add only").
// Organisation writes only in the QA Auto organisation (qaAdmin), "QA Auto …" names.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, needsYes, startToasts, toastTexts, tableHeaders, tableRows, dialog, fill, clickAndRead, stamp } = require('../../utils/sanity');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { accounts, needEmployee, orgName } = require('../../config/environments');
const { readState, saveState } = require('../../utils/runState');
const { pause, waitOrGiveUp } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

// ---------------- helpers for this file ----------------

const bodyText = async (page) => (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
const reEsc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pager = async (page) => ((await bodyText(page)).match(/\d+ to \d+ of \d+/) || [''])[0];

function e2eLogin(key, why) {
  const user = process.env[`E2E_${key}_USER`];
  const password = process.env[`E2E_${key}_PASSWORD`];
  test.skip(!user || !password, `Test data: ${why} (E2E_${key}_USER / E2E_${key}_PASSWORD in .env).`);
  return { user, password };
}

async function signInWith(page, { user, password }) {
  if (page.url().startsWith('http')) {
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {});
    await page.context().clearCookies();
  }
  const login = new LoginPage(page);
  await login.open();
  await login.login(user, password);
  await page.waitForURL(/dashboard|completeprofile/, { timeout: 120_000 }).catch(() => {});
  await pause(page, 3000);
}

async function loginShown(page, timeout = 30_000) {
  return new LoginPage(page).usernameInput.waitFor({ timeout }).then(() => true).catch(() => false);
}

/** True when a typed address does not show its page (redirected, Not Found or denied). */
async function blocked(page, route) {
  await page.goto(route, { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
  return !page.url().toLowerCase().includes(route.toLowerCase()) || await page.getByText(/denied|not authori|Oops|permission|doesn't exist|404/i).count() > 0;
}

async function openProfileMenu(page, who = 'admin') {
  const block = new DashboardPage(page).signedInEmail(accounts[who].username).locator('xpath=ancestor::div[2]');
  await block.click().catch(() => block.locator('svg').last().click());
  await page.getByText('My Profile', { exact: true }).first().waitFor({ timeout: 15_000 }).catch(() => {});
}

async function openDesignations(page) {
  await openMenu(page, 'Organization', 'Designation', '/app/organization/designation');
  await waitOrGiveUp(page.getByRole('button', { name: /Add Designation/i }).first(), 120_000);
}

/** + Add Designation with a name; returns the toast text. */
async function addDesignation(page, name) {
  await page.getByRole('button', { name: /Add Designation/i }).first().click();
  const d = dialog(page);
  await fill(d, /Designation Name|^Name|Designation/i, name);
  const msg = await clickAndRead(d, /^(Add|Save|Create)$/i, 30_000);
  await page.keyboard.press('Escape').catch(() => {});
  return msg;
}

test.describe('E2E › Application shell › Page patterns, Not Found, profiles, isolation', () => {
  test.slow();

  // ---------------- SYS-P-05 Common page patterns ----------------

  test('E2E-SHL-042 Master list pattern, pager and page size @e2e @org-masters @prod-safe', async ({ page }) => {
    expected('+ Add <Thing> top-right; trailing row-action icons; "No Of Employees" column; pager "1 to 10 of N" then "11 to N of N"; page size 25 shows more rows; after navigation back to 10 (SYS-BR-021).');
    await signIn(page, 'qaAdmin');
    // 1. Organization › Designation
    await openDesignations(page);
    // 2. Header, row icons, footer
    const headers = await tableHeaders(page);
    const addBtn = await page.getByRole('button', { name: /\+?\s*Add Designation/i }).isVisible();
    const icons = await page.locator('tbody tr').first().locator('svg, button').count();
    const p1 = await pager(page);
    const total = Number((p1.match(/of (\d+)/) || [])[1]);
    test.skip(!(total > 10), `Test data: needs more than 10 designations (found ${total || 0}).`);
    // 3. Show 10 → 25
    await page.getByRole('combobox').filter({ hasText: /^10$/ }).first().click().catch(() => page.getByText(/Show\s*10/i).first().click());
    await page.locator('[role=option], [cmdk-item], option').filter({ hasText: /^25$/ }).first().click();
    await pause(page, 2500);
    const rows25 = (await tableRows(page)).length;
    // 4. Another page and back
    await page.goto('/app/dashboard', { waitUntil: 'domcontentloaded' }); await pause(page, 3000);
    await openDesignations(page);
    const rowsBack = (await tableRows(page)).length;
    // 5. Next page
    await page.getByRole('button', { name: /next|›|»/i }).last().click();
    await pause(page, 2500);
    const p2 = await pager(page);
    actual(`Add button ${addBtn}; columns ${headers.join(' | ')}; row icons ${icons}; pager "${p1}" → page 25 rows ${rows25}; after navigation ${rowsBack} rows; next page "${p2}".`);
    expect(addBtn).toBe(true);
    expect(headers.join(' ')).toMatch(/No Of Employees/i);
    expect(icons).toBeGreaterThan(0);
    expect(p1).toMatch(new RegExp(`^1 to 10 of ${total}$`));
    expect(rows25).toBeGreaterThan(10);
    expect(rowsBack).toBe(10);
    expect(p2).toMatch(new RegExp(`^11 to \\d+ of ${total}$`));
  });

  test('E2E-SHL-043 Success and error toast patterns @e2e @org-masters', async ({ page }) => {
    expected('1: toast "Success — Designation Added Successfully" (3–10 s). 2: toast "Error — <message>" (currently "Error — Name already_exists", a raw key — intended readable text).');
    await signIn(page, 'qaAdmin');
    await openDesignations(page);
    const name = `QA Auto Designation ${stamp()}`;
    // 1. Add, save
    const t0 = Date.now();
    const ok = await addDesignation(page, name);
    const seconds = Math.round((Date.now() - t0) / 1000);
    saveState('e2e-shell', { designation: name });
    test.info().annotations.push({ type: 'Created data', description: `Designation ${name} (QA Auto organisation) — deleted by E2E-SHL-045` });
    // 2. Same name again
    const dup = await addDesignation(page, name);
    actual(`First save "${ok || 'none'}" (~${seconds}s); duplicate "${dup || 'none'}".`);
    expect(ok).toMatch(/Success.*Designation Added Successfully/i);
    expect(dup).toMatch(/Error/i);
    if (/already_exists/.test(dup)) failureType('Known defect', 'raw key "already_exists" in the duplicate message — intended readable text');
    expect(dup).not.toMatch(/already_exists/);
  });

  test('E2E-SHL-044 Required-field feedback and phone default @e2e @employee @negative @prod-safe', async ({ page }) => {
    expected('"This field is required" under each required field (14 on Add Employee); phone country code +376 until a country is chosen (SYS-BR-022). Nothing saved.');
    await signIn(page, 'qaAdmin');
    // 1. + Add Employee; save with all fields empty
    const form = new AddEmployeePage(page);
    await form.open();
    const mark = await startToasts(page);
    await form.addButton.click();
    await pause(page, 2000);
    const required = await page.getByText('This field is required', { exact: true }).count();
    const msg = await toastTexts(page, mark, 4000);
    // 2. Phone field before a country is chosen
    const phone = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).match(/\+\d{1,4}/);
    // 3. Cancel (leave the page)
    await page.goto('/app/employeeprofile/activeemployee', { waitUntil: 'domcontentloaded' });
    actual(`"This field is required" ×${required}; phone code "${phone ? phone[0] : 'not read'}"; toast "${msg || 'none'}".`);
    expect(required).toBe(14);
    expect(phone && phone[0]).toBe('+376');
    expect(msg).not.toMatch(/Success/i);
  });

  test('E2E-SHL-045 Delete confirmation names the record @e2e @org-masters', async ({ page }) => {
    needsYes('E2E-SHL-045', 'delete (QA Auto record)');
    const name = readState('e2e-shell').designation || process.env.E2E_QA_DESIGNATION;
    test.skip(!name, 'Test data: "QA Auto Designation" from E2E-SHL-043 not found in this run (or E2E_QA_DESIGNATION).');
    expected('Dialog names the record (SYS-BR-019); Cancel keeps the row; confirm removes it with a success toast.');
    await signIn(page, 'qaAdmin');
    await openDesignations(page);
    const search = page.getByPlaceholder(/Search by Name/i).first();
    if (await search.isVisible().catch(() => false)) { await search.fill(name); await search.press('Enter'); await pause(page, 2500); }
    const row = () => page.locator('tbody tr').filter({ hasText: name }).first();
    const del = () => row().locator('[aria-label*="delete" i], svg.lucide-trash, svg.lucide-trash-2, button:has(svg.lucide-trash-2)').first();
    // 1–2. Delete icon, read the dialog
    await del().click();
    const d = page.locator('[role=dialog], [role=alertdialog]').last();
    const text = (await d.innerText()).replace(/\s+/g, ' ');
    // 3. Cancel
    await d.getByRole('button', { name: /^(Cancel|No)$/i }).click();
    await pause(page, 1500);
    const kept = await row().count();
    // 4. Delete and confirm
    await del().click();
    const msg = await clickAndRead(page.locator('[role=dialog], [role=alertdialog]').last(), /^(Delete|Yes|Confirm)$/i, 30_000);
    await pause(page, 2000);
    const gone = !(await row().count());
    actual(`Dialog "${text.slice(0, 140)}"; names the record ${text.includes(name)}; after Cancel row kept ${kept > 0}; confirm "${msg || 'none'}", row removed ${gone}.`);
    expect(text).toContain(name);
    expect(kept).toBeGreaterThan(0);
    expect(msg).toMatch(/Success/i);
    expect(gone).toBe(true);
  });

  test('E2E-SHL-046 Filter panel @e2e @org-weekend-holiday @prod-safe', async ({ page }) => {
    expected('Panel offers Branch only; list shows only that branch\'s policies; clearing restores all.');
    await signIn(page, 'qaAdmin');
    // 1. Holiday Policy › funnel
    await openMenu(page, 'Organization', 'Holiday Policy', '/app/organization/holidaypolicy');
    const all = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) svg.lucide-filter, :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) svg.lucide-funnel, [aria-label*="filter" i]').first().click();
    const panel = dialog(page).or(page.locator('[data-state=open]').last()).first();
    const labels = (await panel.locator('label').allInnerTexts()).map((s) => s.trim()).filter(Boolean);
    // 2. A QA Auto branch
    await panel.getByRole('combobox').first().click();
    const opt = page.locator('[cmdk-item], [role=option]').filter({ hasText: /QA Auto/ }).first();
    test.skip(!(await opt.count()), 'Test data: no QA Auto branch in the QA Auto organisation.');
    const branch = (await opt.innerText()).trim();
    await opt.click();
    await page.keyboard.press('Escape').catch(() => {});
    // 3. Apply Filters
    await page.getByRole('button', { name: /Apply Filters?/i }).click();
    await pause(page, 3000);
    const filtered = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    // 4. Clear the filter
    await page.getByRole('button', { name: /Clear|Reset/i }).first().click().catch(async () => {
      await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) svg.lucide-filter, :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) svg.lucide-funnel, [aria-label*="filter" i]').first().click();
      await page.getByRole('button', { name: /Clear|Reset/i }).first().click();
    });
    await pause(page, 3000);
    const restored = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    actual(`Filter fields: ${labels.join(', ')}; all ${all.length} rows; branch "${branch}" → ${filtered.length} rows; cleared → ${restored.length}.`);
    expect(labels.filter((l) => !/Branch/i.test(l))).toEqual([]);
    expect(filtered.length).toBeLessThanOrEqual(all.length);
    for (const r of filtered) expect(r).toContain(branch);
    expect(restored.length).toBe(all.length);
  });

  test('E2E-SHL-047 Customize Table and download / export entry points @e2e @shell', async ({ page }) => {
    needsYes('E2E-SHL-047', 'file downloads');
    expected('Customize Table panel opens and closes without change; Download Report saves a file of the report; Export saves the timesheet file. No general export on other lists (OI-029).');
    await signIn(page, 'qaAdmin');
    // 1. Customize Table on three pages, cancel
    const custom = [];
    for (const [g, i, u] of [['ATS', 'Applicants', '/app/ATS/applicants'], ['Reports', 'Employee Report', '/app/reports/employeereport'], ['Reports', 'Asset Report', '/app/reports/assetreport']]) {
      await openMenu(page, g, i, u);
      const before = await tableHeaders(page);
      await page.getByRole('button', { name: /Customize Table/i }).first().click();
      const opened = await dialog(page).isVisible().catch(() => false);
      await dialog(page).getByRole('button', { name: /^Cancel$/i }).click().catch(() => page.keyboard.press('Escape'));
      await pause(page, 1000);
      custom.push({ i, opened, same: JSON.stringify(before) === JSON.stringify(await tableHeaders(page)) });
    }
    // 2. Asset Report › Download Report
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }).catch(() => null), page.getByRole('button', { name: /Download Report/i }).first().click()]);
    // 3. Approved QA timesheet (your organisation) › Export
    await signIn(page, 'admin');
    await openMenu(page, 'Timesheets', 'Timesheets', '/app/timesheets/timesheets');
    const approved = page.locator('tbody tr').filter({ hasText: /Approved/i }).first();
    let exportFile = null;
    if (await approved.count()) {
      await approved.click(); await pause(page, 3000);
      [exportFile] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }).catch(() => null), page.getByRole('button', { name: /^Export$/i }).first().click().catch(() => {})]);
    }
    actual(`${custom.map((c) => `${c.i}: Customize opened ${c.opened}, columns unchanged ${c.same}`).join('; ')}; Asset Report download ${dl ? dl.suggestedFilename() : 'NONE'}; timesheet export ${exportFile ? exportFile.suggestedFilename() : 'none (no approved timesheet or no file)'}.`);
    for (const c of custom) { expect(c.opened).toBe(true); expect(c.same).toBe(true); }
    expect(dl).not.toBeNull();
    expect(exportFile).not.toBeNull();
  });

  test('E2E-SHL-048 View switch pattern and persistence @e2e @shell @prod-safe', async ({ page }) => {
    expected('1: Admin View kept across navigation. 2: record whether kept after reload (OI-024). 3: no Switch to Admin View for the Employee (SYS-BR-020). 4: Switch to Lead View shown. Switch pages: Dashboard, Apply Leave, Leave Status, Leave Balance, Leave Calendar, Shift Calendar, Timesheets.');
    const toUser = () => page.getByRole('button', { name: /Switch to User View/i }).first();
    // 1. Admin: Dashboard › Switch to Admin View; two pages and back
    const dash = await signIn(page, 'admin');
    await dash.switchToAdminView.click();
    await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
    await openMenu(page, 'Organization', 'Branch', '/app/organization/branches');
    await openMenu(page, null, 'Dashboard', '/app/dashboard');
    const kept = await toUser().isVisible({ timeout: 15_000 }).catch(() => false);
    // 2. Leave Status › Admin view; reload
    await page.goto('/app/leave/leavestatus', { waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    await page.getByRole('button', { name: /Switch to Admin View/i }).click().catch(() => {});
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 6000);
    const keptReload = await toUser().isVisible().catch(() => false);
    // 3. The Run-as employee: Leave Balance and Leave Calendar
    await signIn(page, 'employee');
    const empSwitch = [];
    for (const u of ['/app/leave/leavebalance', '/app/leave/leaveCalendar', '/app/dashboard']) {
      await page.goto(u, { waitUntil: 'domcontentloaded' }); await pause(page, 4000);
      empSwitch.push(await page.getByRole('button', { name: /Switch to Admin View/i }).count());
    }
    // 4. Project Lead: Timesheets
    let lead = null;
    const leadUser = process.env.E2E_PROJECT_LEAD_USER; const leadPw = process.env.E2E_PROJECT_LEAD_PASSWORD;
    if (leadUser && leadPw) {
      await signInWith(page, { user: leadUser, password: leadPw });
      await page.goto('/app/timesheets/timesheets', { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
      lead = await page.getByRole('button', { name: /Switch to Lead View/i }).count();
    } else test.info().annotations.push({ type: 'Note', description: 'Step 4 not run: no Project Lead login (E2E_PROJECT_LEAD_USER / _PASSWORD).' });
    actual(`Admin View kept across navigation ${kept}; kept after reload ${keptReload} (OI-024); employee Switch to Admin View counts ${empSwitch.join('/')}; Switch to Lead View for Project Lead: ${lead === null ? 'not run' : lead > 0}.`);
    expect(kept).toBe(true);
    expect(empSwitch.every((n) => n === 0)).toBe(true);
    if (lead !== null) expect(lead).toBeGreaterThan(0);
  });

  test('E2E-SHL-049 Empty-state texts @e2e @shell @prod-safe', async ({ page }) => {
    expected('"No data found!"; "No shifts added yet…"; "No allocations added yet…"; "No Allocation This Week".');
    await signIn(page, 'qaAdmin');
    const seen = {};
    // 1. An empty list (filter with no match on Asset Vendors)
    await openMenu(page, 'Asset Management', 'Vendors', '/app/assetmanagement/vendors');
    const search = page.getByPlaceholder(/Search by Name/i).first();
    if (await search.isVisible().catch(() => false)) { await search.fill(`zz qa auto none ${stamp()}`); await search.press('Enter'); await pause(page, 3000); }
    seen.list = await page.getByText('No data found!').count();
    // 2. Organization › Shifts
    await openMenu(page, 'Organization', 'Shifts', '/app/organization/shiftpolicy');
    seen.shifts = await page.getByText(/No shifts added yet/i).count();
    // 3. Shifts › Allocation
    await openMenu(page, 'Shifts', 'Allocation', '/app/shifts/allocation');
    seen.alloc = await page.getByText(/No allocations added yet/i).count();
    // 4. Shift Calendar, a week without allocation (a week far ahead)
    await openMenu(page, 'Shifts', 'Shift Calendar', '/app/shifts/calendar');
    for (let i = 0; i < 8 && !(await page.getByText(/No Allocation This Week/i).count()); i++) {
      await page.getByRole('button', { name: /next|›|>/i }).first().click().catch(() => {});
      await page.waitForTimeout(1500);
    }
    seen.week = await page.getByText(/No Allocation This Week/i).count();
    actual(`"No data found!" ${seen.list > 0}; "No shifts added yet" ${seen.shifts > 0}; "No allocations added yet" ${seen.alloc > 0}; "No Allocation This Week" ${seen.week > 0}.`);
    if (!seen.shifts || !seen.alloc) test.info().annotations.push({ type: 'Note', description: 'If the QA Auto organisation has shifts / allocations these empty states cannot appear (test data).' });
    expect(seen.list).toBeGreaterThan(0);
    expect(seen.shifts).toBeGreaterThan(0);
    expect(seen.alloc).toBeGreaterThan(0);
    expect(seen.week).toBeGreaterThan(0);
  });

  test('E2E-SHL-050 Typed addresses, dialogs and dates robustness @e2e @shell @negative', async ({ page }) => {
    expected('1: page loads (currently can keep loading — record). 2: page opens (Not Found on older builds). 3–4: record whether the whole dialog closes and input is lost. 5: dates formatted, not raw strings like "Tue Sep 22 2026" (record). 6: record keyboard reachability.');
    await signIn(page, 'qaAdmin');
    // 1. Typed address of a QA Auto employee View / Edit; reload
    const list = new EmployeeListPage(page);
    await list.open(); await list.searchFor('QA Auto');
    await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(/^QA Auto\s/).first().click().catch(() => {});
    await pause(page, 4000);
    const recordUrl = page.url();
    await page.goto(recordUrl, { waitUntil: 'domcontentloaded' });
    await page.reload({ waitUntil: 'domcontentloaded' }); await page.waitForTimeout(10_000);
    const recordLoaded = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).length > 50;
    // 2. /app/billing/paymentmethod
    const pmOpen = !(await blocked(page, '/app/billing/paymentmethod'));
    // 3. Add Shift dialog: Esc inside a picker
    await openMenu(page, 'Organization', 'Shifts', '/app/organization/shiftpolicy');
    await page.getByRole('button', { name: /Add Shift/i }).first().click().catch(() => {});
    const shiftDlg = dialog(page);
    await shiftDlg.locator('input').first().fill('QA Auto esc').catch(() => {});
    await shiftDlg.getByRole('button', { name: /Pick|Select|:/i }).first().click().catch(() => {});
    await page.keyboard.press('Escape'); await page.waitForTimeout(800);
    const shiftDialogOpen = await shiftDlg.isVisible().catch(() => false);
    await page.keyboard.press('Escape');
    // 4. Leave Builder dialog: click outside
    await page.goto('/app/organization/leavepolicy', { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
    await page.getByRole('button', { name: /Leave Builder|Add Leave|Basic|Advanced/i }).first().click().catch(() => {});
    await pause(page, 1500);
    const lbOpen = await dialog(page).isVisible().catch(() => false);
    await page.mouse.click(5, 400); await page.waitForTimeout(800);
    const lbAfter = await dialog(page).isVisible().catch(() => false);
    // 5. Leave Status date cells (your organisation's data)
    await signIn(page, 'admin');
    await page.goto('/app/leave/leavestatus', { waitUntil: 'domcontentloaded' }); await pause(page, 6000);
    const raw = ((await tableRows(page)).join(' ').match(/\b(Mon|Tue|Wed|Thu|Fri|Sat|Sun) (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{2} \d{4}\b/g) || []);
    // 6. Tab through a list's row icons
    await page.locator('tbody tr').first().click({ position: { x: 5, y: 5 } }).catch(() => {});
    let reached = 0;
    for (let i = 0; i < 15; i++) {
      await page.keyboard.press('Tab');
      if (await page.evaluate(() => !!document.activeElement?.closest('tbody'))) reached++;
    }
    actual(`Record address after reload loaded ${recordLoaded}; /app/billing/paymentmethod opens ${pmOpen}; Add Shift dialog still open after Esc in picker ${shiftDialogOpen}; Leave Builder open ${lbOpen} → after outside click ${lbAfter}; raw date strings ${raw.length}${raw.length ? ` (e.g. "${raw[0]}")` : ''}; row controls reached by Tab ${reached}.`);
    expect(recordLoaded).toBe(true);
    expect(pmOpen).toBe(true);
    expect(raw).toEqual([]);
  });

  // ---------------- SYS-P-06 Not Found ----------------

  test('E2E-SHL-051 Unknown address shows Not Found; Go back returns @e2e @shell @negative @prod-safe', async ({ page }) => {
    expected('Text "Oops, it looks like the page you\'re looking for doesn\'t exist." with Go back; Go back returns to Dashboard; same for the second address.');
    await signIn(page, 'admin');
    const results = [];
    for (const route of ['/app/organization/tags', '/app/qa-auto-no-such-page']) {
      await page.goto('/app/dashboard', { waitUntil: 'domcontentloaded' });
      await new DashboardPage(page).waitUntilLoaded();
      // 1. Type the address  2. Read the page
      await page.goto(route, { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
      const oops = await page.getByText(/Oops, it looks like the page you.re looking for doesn.t exist\./i).count();
      // 3. Go back
      await page.getByRole('button', { name: /Go back/i }).or(page.getByText('Go back', { exact: true })).first().click().catch(() => {});
      await pause(page, 4000);
      results.push({ route, oops: oops > 0, back: new URL(page.url()).pathname });
    }
    actual(results.map((r) => `${r.route}: Not Found ${r.oops}, Go back → ${r.back}`).join('; '));
    for (const r of results) { expect(r.oops).toBe(true); expect(r.back).toMatch(/\/app\/dashboard/); }
  });

  test('E2E-SHL-052 Typed address of a page the role cannot use @e2e @shell', async ({ page }) => {
    expected('The pages do not open (Not Found or Dashboard — record, OI-025 / DEP-028); no data of those pages shown.');
    await signIn(page, 'employee');
    const results = [];
    // 1. Typed addresses
    for (const route of ['/app/organization/rolesandpermissions', '/app/organization/branch', '/app/timeMachine']) {
      const isBlocked = await blocked(page, route);
      const data = await page.getByText(/Add Role|View Permissions|Add Branch|Click to Time Travel/i).count();
      results.push({ route, isBlocked, landed: new URL(page.url()).pathname, data });
    }
    actual(results.map((r) => `${r.route}: ${r.isBlocked ? 'not opened' : 'OPENED'} (→ ${r.landed}), page data ${r.data}`).join('; '));
    for (const r of results) { expect(r.isBlocked).toBe(true); expect(r.data).toBe(0); }
  });

  // ---------------- SYS-P-07 Complete Profile ----------------

  test('E2E-SHL-053 Complete Profile page layout @e2e @shell @prod-safe', async ({ page }) => {
    expected('Address /app/completeprofile/editemployee/<own id>; title "Complete Profile"; breadcrumb "Complete Profile > Edit Employee"; eight tabs (admin edit tabs without Notes); Basic fields disabled except Employee ID (record, OI-026).');
    await signIn(page, 'qaAdmin');
    // 1. Sidebar › Complete Profile
    await openMenu(page, null, 'Complete Profile', '/app/completeprofile/editemployee');
    await pause(page, 4000);
    // 2. Address, title, breadcrumb, tabs
    const path = new URL(page.url()).pathname;
    const text = await bodyText(page);
    const tabs = (await page.getByRole('tab').allInnerTexts()).map((s) => s.trim()).filter(Boolean);
    // 3. Basic fields (do not save)
    const inputs = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input').evaluateAll((els) => els.filter((e) => e.offsetParent).map((e) => ({ ph: e.placeholder, disabled: e.disabled })));
    const enabled = inputs.filter((i) => !i.disabled).map((i) => i.ph);
    actual(`Address ${path}; title ${/Complete Profile/.test(text)}; breadcrumb ${/Complete Profile\s*>\s*Edit Employee/i.test(text)}; tabs ${tabs.join(', ')}; enabled Basic inputs: ${enabled.join(', ') || 'none'} (OI-026).`);
    expect(path).toMatch(/\/app\/completeprofile\/editemployee\/.+/);
    expect(text).toMatch(/Complete Profile\s*>\s*Edit Employee/i);
    expect(tabs.length).toBe(8);
    expect(tabs).not.toContain('Notes');
    expect(enabled.length, 'only Employee ID editable (record)').toBeLessThanOrEqual(1);
  });

  test('E2E-SHL-054 Save the Personal tab of one\'s own record @e2e @shell', async ({ page }) => {
    expected('Personal tab saved (message per C3); the same value shows on the Active Employee record (DEP-004).');
    await signIn(page, 'qaAdmin');
    await openMenu(page, null, 'Complete Profile', '/app/completeprofile/editemployee');
    // 1. Personal tab: marital status → a test value
    await page.getByRole('tab', { name: /Personal/i }).click();
    await pause(page, 2000);
    const box = page.getByText(/Marital Status/i).first().locator('xpath=following::*[@role="combobox" or self::button][1]');
    const original = (await box.innerText().catch(() => '')).trim();
    await box.click();
    const opt = page.locator('[cmdk-item], [role=option]').filter({ hasNotText: new RegExp(`^\\s*${original || '§'}\\s*$`) }).first();
    const value = (await opt.innerText()).trim();
    await opt.click();
    await page.keyboard.press('Escape').catch(() => {});
    let restored = false;
    try {
      // 2. Add
      const msg = await clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Add|Save|Update)$/i);
      // 3. Active Employee › own record (same id as the Complete Profile address)
      const id = new URL(page.url()).pathname.split('/').pop();
      const ownUrl = `/app/employeeprofile/activeemployee/editemployee/${id}`;
      await page.goto(ownUrl, { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
      await page.getByRole('tab', { name: /Personal/i }).click().catch(() => {});
      await pause(page, 2000);
      const shown = (await page.getByText(/Marital Status/i).first().locator('xpath=following::*[@role="combobox" or self::button][1]').innerText().catch(() => '')).trim();
      actual(`Marital Status "${original}" → "${value}": "${msg || 'none'}"; Active Employee record shows "${shown}" (list ${ownUrl}).`);
      expect(msg).toMatch(/Success/i);
      expect(shown).toBe(value);
    } finally {
      // 4. Restore the value
      if (original && !/Select/i.test(original)) {
        await openMenu(page, null, 'Complete Profile', '/app/completeprofile/editemployee').catch(() => {});
        await page.getByRole('tab', { name: /Personal/i }).click().catch(() => {});
        await page.getByText(/Marital Status/i).first().locator('xpath=following::*[@role="combobox" or self::button][1]').click().catch(() => {});
        await page.locator('[cmdk-item], [role=option]').filter({ hasText: new RegExp(`^\\s*${original}\\s*$`) }).first().click().catch(() => {});
        restored = /Success/i.test(await clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Add|Save|Update)$/i).catch(() => ''));
      }
      test.info().annotations.push({ type: 'Clean-up', description: `Own Marital Status restored to "${original}": ${restored}` });
    }
  });

  test('E2E-SHL-055 Owner can separate own record @e2e @shell', async ({ page }) => {
    needsYes('E2E-SHL-055', 'terminates the Owner\'s own record (throw-away QA organisation only)');
    const owner = e2eLogin('SIGNUP', 'needs the Owner login of the throw-away QA Auto organisation from E2E-SHL-014');
    expected('Fields shown without *; Owner can separate own record (SYS-BR-023 / ORG-BR-910, current release); record ensuing login result and C3 message.');
    await signInWith(page, owner);
    // 1. Complete Profile › Separation
    await openMenu(page, null, 'Complete Profile', '/app/completeprofile/editemployee');
    await page.getByRole('tab', { name: /Separation/i }).click();
    await pause(page, 2000);
    const text = await bodyText(page);
    const starred = /Reason\s*\*|Termination Date\s*\*/.test(text);
    // 2. Reason "QA Auto", a date; save
    await page.getByPlaceholder(/Reason/i).first().fill('QA Auto').catch(() => page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) textarea').first().fill('QA Auto'));
    await page.getByRole('button', { name: /Pick a Date|Termination Date|\d{2}\/\d{2}\/\d{4}/ }).first().click().catch(() => {});
    await page.locator('[role=gridcell] button:not([disabled])').first().click().catch(() => {});
    const msg = await clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Add|Save|Update|Submit)$/i);
    test.info().annotations.push({ type: 'Created data', description: 'Owner of the throw-away QA Auto organisation separated (own record)' });
    // 3. Ex-Employee and log in again
    await page.goto('/app/employeeprofile/exemployee', { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
    const listed = await page.getByText('QA Auto', { exact: false }).count();
    await signInWith(page, owner);
    const loginResult = /dashboard|completeprofile/.test(page.url()) ? new URL(page.url()).pathname : 'refused';
    actual(`Fields starred ${starred}; separation "${msg || 'none'}"; Ex-Employee shows QA Auto ${listed > 0}; login afterwards: ${loginResult}.`);
    expect(starred).toBe(false);
    expect(msg).toMatch(/Success/i);
  });

  // ---------------- SYS-P-08 View Profile ----------------

  test('E2E-SHL-056 View Profile and Preferences tab @e2e @shell @prod-safe', async ({ page }) => {
    expected('Own record opens; Preferences tab shows Contract hours and Maximum contract hours.');
    await signIn(page, 'admin');
    // 1. Avatar › View Profile
    await openProfileMenu(page, 'admin');
    await page.getByText('View Profile', { exact: true }).first().click();
    await pause(page, 5000);
    // 2. Address and tabs (OI-027)
    const path = new URL(page.url()).pathname;
    const tabs = (await page.getByRole('tab').allInnerTexts()).map((s) => s.trim()).filter(Boolean);
    // 3. Preferences
    await page.getByRole('tab', { name: /Preferences/i }).click();
    await pause(page, 2000);
    const text = await bodyText(page);
    actual(`Address ${path}; tabs ${tabs.join(', ')} (OI-027); Contract hours ${/Contract hours/i.test(text)}; Maximum contract hours ${/Maximum contract hours/i.test(text)}.`);
    expect(tabs).toContain('Preferences');
    expect(text).toMatch(/Contract hours/i);
    expect(text).toMatch(/Maximum contract hours/i);
  });

  test('E2E-SHL-057 Contract hours above the maximum @e2e @shell', async ({ page }) => {
    expected('Inline "Value must be at most <n>" for each (SYS-VR-007); record whether <n> equals General Info contract hours (CFG-011, Unverified).');
    await signIn(page, 'admin');
    // General Info contract hours (for the record)
    await page.goto('/app/organization/generalinfo', { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
    const gi = ((await bodyText(page)).match(/Contract hours\D{0,20}(\d+)/i) || [])[1] || 'not read';
    await page.goto('/app/dashboard', { waitUntil: 'domcontentloaded' });
    await openProfileMenu(page, 'admin');
    await page.getByText('View Profile', { exact: true }).first().click();
    await page.getByRole('tab', { name: /Preferences/i }).click();
    await pause(page, 2000);
    // 1. Values above the maximum (not saved)
    const msgs = [];
    for (const label of [/^Contract hours/i, /Maximum contract hours/i]) {
      const input = page.getByText(label).first().locator('xpath=following::input[1]');
      await input.fill('9999');
      await input.press('Tab');
      await page.waitForTimeout(800);
      msgs.push(((await bodyText(page)).match(/Value must be at most (\d+)/gi) || []).join(', '));
    }
    // 2. Discard
    await page.reload({ waitUntil: 'domcontentloaded' });
    actual(`Messages: ${msgs.map((m) => `"${m || 'none'}"`).join(' / ')}; General Info contract hours ${gi} (CFG-011).`);
    for (const m of msgs) expect(m).toMatch(/Value must be at most \d+/i);
  });

  // ---------------- C1 rules and workflows ----------------

  test('E2E-SHL-058 Organisation data isolation @e2e @shell @prod-safe', async ({ page }) => {
    expected(`No ${orgName()} employee appears; typed address shows no other organisation's data (SYS-BR-024).`);
    // The Run-as employee belongs to your organisation, not to the QA Auto organisation
    const name = needEmployee('NAME', 'searched for from the QA Auto organisation');
    const nameRe = new RegExp(reEsc(name), 'i');
    await signIn(page, 'qaAdmin');
    // 1. Search Active Employee for the Run-as employee
    const list = new EmployeeListPage(page);
    await list.open(); await list.searchFor(name);
    const inList = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(nameRe).count();
    // 2. Dashboard directory
    await page.goto('/app/dashboard', { waitUntil: 'domcontentloaded' });
    await new DashboardPage(page).waitUntilLoaded();
    const inDir = await page.getByText(nameRe).count();
    // 3. Typed address of a record id from your organisation (if known)
    const id = process.env.E2E_OTHER_ORG_RECORD_ID || process.env.E2E_REVATHY_RECORD_ID;   // old key name still read (renamed 2-Dec-2026)
    let typed = 'not run (E2E_OTHER_ORG_RECORD_ID not set)';
    if (id) {
      await page.goto(`/app/employeeprofile/activeemployee/editemployee/${id}`, { waitUntil: 'domcontentloaded' }); await pause(page, 8000);
      typed = (await page.getByText(nameRe).count()) ? 'SHOWN' : 'not shown';
    }
    actual(`"${name}" in Active Employee ${inList}; in Dashboard directory ${inDir}; typed ${orgName()} record: ${typed}.`);
    expect(inList).toBe(0);
    expect(inDir).toBe(0);
    expect(typed).not.toBe('SHOWN');
  });

  test('E2E-SHL-059 WF-06 daily sign-in, work and sign-out @e2e @shell @prod-safe', async ({ page }) => {
    expected('Dashboard first; each page opens; bell panel opens; after Log out the Login page is shown for the module address.');
    // 1. Log in → Dashboard
    const dash = await signIn(page, 'admin');
    const first = new URL(page.url()).pathname;
    // 2. Three modules via the sidebar
    const opened = [];
    for (const [g, i, u] of [['Leave', 'Leave Status', '/app/leave/leavestatus'], ['Employee Profile', 'Active Employee', '/app/employeeprofile/activeemployee'], ['Organization', 'Branch', '/app/organization/branches']]) {
      await openMenu(page, g, i, u);
      opened.push(`${i} → ${new URL(page.url()).pathname}`);
    }
    // 3. Bell
    await page.locator('[aria-label*="otification" i], button:has(svg.lucide-bell), svg.lucide-bell').first().click();
    const bellOpen = await page.getByText(/unread notification|Notifications/i).filter({ visible: true }).count();
    await page.keyboard.press('Escape');
    // 4. Log out; type a module address
    await dash.logout(accounts.admin.username);
    await page.waitForFunction(() => localStorage.getItem('api-key') === null, null, { timeout: 60_000 }).catch(() => {});
    await page.goto('/app/leave/leavestatus', { waitUntil: 'domcontentloaded' });
    const login = await loginShown(page, 60_000);
    actual(`First page ${first}; ${opened.join('; ')}; bell panel ${bellOpen > 0}; after Log out module address → login ${login}.`);
    expect(first).toMatch(/\/app\/dashboard/);
    expect(opened[0]).toMatch(/leavestatus/);
    expect(opened[1]).toMatch(/activeemployee/);
    expect(opened[2]).toMatch(/branch/);
    expect(bellOpen).toBeGreaterThan(0);
    expect(login).toBe(true);
  });
});
