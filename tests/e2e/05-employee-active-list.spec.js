// ------------------------------------------------------------------
// E2E — Employee Profile › Active Employees list (E2E-EMP-001…013), approved 29-Nov-2026.
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md, "# Part: Employee Profile"
// (EMP-P-01). Manual: UserManual/Manual/C03_Employee_Management.md.
// Added only — not run (tester: "add only").
// - Employee writes only in the QA Auto organisation (qaAdmin); names "QA Auto …".
// - Missing test data (notice-period employee, employee login …) comes from .env E2E_* keys; skip when empty.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, needsYes, startToasts, toastTexts } = require('../../utils/sanity');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { envKey } = require('../../config/environments');
const { pickDate, addDays } = require('../../utils/datePicker');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const LIST = '/app/employeeprofile/activeemployee';

// ---------------- helpers (kept in this file: shared files are not edited) ----------------

const envVal = (k) => (process.env[k] || '').trim();
/** A test-data value from .env, or a skip naming the key. */
function needData(key, what) { const v = envVal(key); test.skip(!v, `Test data: ${what} (.env ${key}).`); return v; }

/** Signs in with a test login kept in .env as <KEY>_USER / <KEY>_PASSWORD (skip when missing). */
async function signInAs(page, key, what) {
  const user = envVal(`${key}_USER`); const pass = envVal(`${key}_PASSWORD`);
  test.skip(!user || !pass, `Test data: ${what} login (.env ${key}_USER / ${key}_PASSWORD).`);
  if (page.url().startsWith('http')) { await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {}); await page.context().clearCookies(); }
  const login = new LoginPage(page); await login.open(); await login.login(user, pass);
  await new DashboardPage(page).waitUntilLoaded();
}

const mainText = async (page) => (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).replace(/[ \t]+\n/g, '\n');

/** Opens Active Employees from the sidebar (US3 "Employee Profile › Active Employee", US13 "Employee › Active Employees"). */
async function openList(page, tab = null) {
  await openMenu(page, 'Employee(?: Profile)?', 'Active Employees?', LIST);
  await expect(page.getByText('Active Employees').first()).toBeVisible({ timeout: 120_000 });
  await pause(page, 2500);
  if (tab) await selectTab(page, tab);
}

async function selectTab(page, tab) {
  await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(tab, { exact: true }).first().click();
  await pause(page, 3000);
}

/** "1 to N of T" → { from, to, total } (nulls when no pager). */
async function pager(page) {
  const m = (await mainText(page)).match(/(\d+)\s*to\s*(\d+)\s*of\s*(\d+)/i);
  return m ? { from: +m[1], to: +m[2], total: +m[3] } : { from: null, to: null, total: null };
}

async function search(page, text) { await new EmployeeListPage(page).searchFor(text); await pause(page, 1500); }

/** The card (a few levels above the name) of an employee on the list. */
function cardOf(page, name) {
  return page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(name, { exact: true }).first().locator('xpath=ancestor::div[3]');
}

/** Cards shown on the list (cards carry "Department" and "Branch" labels). */
async function cardCount(page) {
  return page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) div').filter({ has: page.getByText('Department', { exact: true }) }).filter({ has: page.getByText('Branch', { exact: true }) })
    .evaluateAll((els) => els.filter((e) => ![...e.children].some((c) => /Department/.test(c.innerText) && /Branch/.test(c.innerText))).length);
}

/** Names of "QA Auto …" employees on a tab (Active by default). */
async function qaEmployees(page, tab = null) {
  await openList(page, tab);
  await search(page, 'QA Auto');
  return [...new Set((await mainText(page)).split('\n').map((l) => l.trim()).filter((l) => /^QA Auto \S+/.test(l)))];
}
async function qaEmployee(page, n = 0, tab = null) {
  const names = await qaEmployees(page, tab);
  test.skip(names.length <= n, `Test data: needs ${n + 1} "QA Auto" employee(s)${tab ? ` on ${tab}` : ''} in the QA organisation.`);
  return names[n];
}

/** Pencil (edit) icon at the top right of a card. */
const pencil = (card) => card.locator('[class*="pencil" i], [aria-label*="edit" i], button:has(svg)').last();

/** Opens the employee's Separation tab (pencil → Separation). */
async function openSeparation(page, name, tab = null) {
  await openList(page, tab); await search(page, name);
  await pencil(cardOf(page, name)).click();
  await page.waitForURL(/editemployee/, { timeout: 120_000 }).catch(() => {});
  await pause(page, 3000);
  await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText('Separation', { exact: true }).first().click();
  await pause(page, 1500);
}

/** Terminate Employee with Reason / date / Notes and Submit; returns the toast text. */
async function terminate(page, name, { date, reason = 'Resigned – Self', notes = 'QA Auto Leaving Note' }) {
  await openSeparation(page, name);
  await page.getByText('Terminate Employee', { exact: true }).first().click();
  const form = new AddEmployeePage(page);
  await (await form.dropdown('Reason')).click();
  await page.locator('[cmdk-item], [role=option]').filter({ hasText: /Resigned.{1,3}Self/ }).first().click();
  await pickDate(page, await form.controlUnder('Termination Date', 'button, input'), date);
  await page.keyboard.press('Escape');
  await (await form.controlUnder('Notes', 'textarea, input')).fill(notes);
  const mark = await startToasts(page);
  await page.getByRole('button', { name: /^Submit$/ }).last().click();
  return toastTexts(page, mark, 60_000);
}

/** Sidebar text (nav / aside). */
const sidebar = async (page) => (await page.locator('nav, aside').first().innerText().catch(() => '')).replace(/\s+\n/g, '\n');

test.describe('E2E › Employee Profile › Active Employees list', () => {
  test.slow();

  test('E2E-EMP-001 Open Active Employees: header, help text, default tab and view @e2e @employee @prod-safe', async ({ page }) => {
    expected('Title Active Employees with ⓘ; tooltip "Search, filter, and manage all currently active employee profiles"; breadcrumb Employee › Active Employee; route /app/employeeprofile/activeemployee; Active tab selected; card view');
    await signIn(page, 'qaAdmin');
    // 1. Sidebar Employee Profile › Active Employee
    await openList(page);
    // 2. Hover the ⓘ beside the title
    const title = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText('Active Employees', { exact: true }).first();
    await title.locator('xpath=following-sibling::*[1]').hover().catch(() => title.locator('xpath=..//*[name()="svg"]').first().hover().catch(() => {}));
    const tip = await page.getByText(/Search, filter, and manage all currently active employee profiles/i).first().isVisible({ timeout: 8000 }).catch(() => false);
    // 3. Breadcrumb, tab strip, view mode, route
    const text = await mainText(page);
    const crumb = /Employee\s*[›>\/]\s*Active Employee/i.test(text);
    const cards = await cardCount(page);
    const tableRows = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').count();
    actual(`URL ${page.url()}; tooltip ${tip ? 'shown' : 'NOT shown'}; breadcrumb ${crumb ? 'Employee › Active Employee' : 'not found'}; tabs Active/Notice Period/Disabled ${/Active[\s\S]*Notice Period[\s\S]*Disabled/.test(text) ? 'present' : 'missing'}; ${cards} card(s), ${tableRows} table row(s).`);
    expect(page.url()).toContain('/app/employeeprofile/activeemployee');
    expect(tip).toBe(true);
    expect(crumb).toBe(true);
    expect(text).toMatch(/Active[\s\S]*Notice Period[\s\S]*Disabled/);
    expect(cards).toBeGreaterThan(0);
    expect(tableRows).toBe(0);
  });

  test('E2E-EMP-002 Environment menu labels @e2e @employee @prod-safe', async ({ page }) => {
    expected('US3: group Employee Profile › Active Employee, Ex-Employee; separate top-level Complete Profile. US13 3.7.9: group Employee with Complete Profile, Active Employees, Ex-Employees. Difference = environment (not a defect)');
    await signIn(page, 'qaAdmin');
    // 1. Read the sidebar group and items (open the group first)
    await page.locator('nav, aside').first().getByRole('button', { name: /^\s*Employee(?: Profile)?\s*$/i }).first().click().catch(() => {});
    await page.waitForTimeout(800);
    const nav = await sidebar(page);
    const labels = ['Employee Profile', 'Employee', 'Active Employee', 'Active Employees', 'Ex-Employee', 'Ex-Employees', 'Complete Profile'].filter((l) => new RegExp(`(^|\\n)\\s*${l}\\s*(\\n|$)`).test(nav));
    // 2. Compare with E04 (environment differences)
    actual(`Server ${envKey}: sidebar shows ${labels.join(' · ') || 'none of the expected labels'}.`);
    expect(nav).toMatch(/Complete Profile/);
    expect(nav).toMatch(/Active Employees?/);
    expect(nav).toMatch(/Ex-Employees?/);
    if (envKey === 'us3') expect(nav).toMatch(/Employee Profile/);
  });

  test('E2E-EMP-003 Employee card content matches the record @e2e @employee @prod-safe', async ({ page }) => {
    expected('Card shows Employee ID without hyphens top left, QR icon and pencil top right, initials avatar, name, designation, Department + value, Branch + value — all equal to the record; no "undefined", blank or "NaN"; double space when no middle name = observation only');
    await signIn(page, 'qaAdmin');
    const name = await qaEmployee(page);
    // 1. Find the card on Active  2. Read each element
    const card = cardOf(page, name);
    const cardText = (await card.innerText()).trim();
    const lines = cardText.split('\n').map((l) => l.trim()).filter(Boolean);
    const icons = await card.locator('svg, img, button').count();
    // 3. Open the pencil and compare with the Basic tab
    await pencil(card).click();
    await page.waitForURL(/editemployee/, { timeout: 120_000 }).catch(() => {});
    await pause(page, 4000);
    const form = new AddEmployeePage(page);
    const rec = {};
    for (const f of ['Branch', 'Designation', 'Department']) rec[f] = (await (await form.dropdown(f)).innerText().catch(() => '')).trim();
    const boxes = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input').evaluateAll((els) => els.slice(0, 6).map((e) => e.value).filter(Boolean));
    const idOnCard = lines[0] || '';
    const doubleSpace = /[A-Za-z] {2}[A-Za-z]/.test(cardText);
    actual(`Card: ${lines.join(' | ')} (${icons} icon/button(s)). Record: Branch "${rec.Branch}", Designation "${rec.Designation}", Department "${rec.Department}", first inputs ${boxes.join(', ')}. Double space in name: ${doubleSpace ? 'yes (observation)' : 'no'}.`);
    expect(cardText).not.toMatch(/undefined|NaN/);
    expect(idOnCard).not.toContain('-');
    expect(cardText).toContain('Department');
    expect(cardText).toContain('Branch');
    for (const f of ['Branch', 'Designation', 'Department']) if (rec[f] && !/^Select/i.test(rec[f])) expect(cardText).toContain(rec[f]);
    expect(icons).toBeGreaterThanOrEqual(2);
  });

  test('E2E-EMP-004 + Add Employee menu and both items @e2e @employee @prod-safe', async ({ page }) => {
    expected('Menu shows exactly Add Employee · Upload CSV; Add Employee opens Add Employee Profile (route …/activeemployee/addemployee); Upload CSV opens dialog Upload Employee Profile; closing it leaves the list unchanged');
    await signIn(page, 'qaAdmin');
    await openList(page);
    const before = await pager(page);
    // 1. Click + Add Employee  2. Read items
    await page.getByRole('button', { name: /Add Employee/ }).first().click();
    const items = (await page.getByRole('menuitem').allInnerTexts()).map((t) => t.trim()).filter(Boolean);
    // 3. Add Employee → back
    await page.getByRole('menuitem', { name: 'Add Employee' }).click();
    await page.waitForURL(/activeemployee\/addemployee/, { timeout: 120_000 }).catch(() => {});
    const addUrl = page.url();
    const addTitle = await page.getByText('Add Employee Profile').first().isVisible({ timeout: 60_000 }).catch(() => false);
    await page.goBack(); await pause(page, 3000);
    // 4. + Add Employee › Upload CSV → close without uploading
    await page.getByRole('button', { name: /Add Employee/ }).first().click();
    await page.getByRole('menuitem', { name: /Upload CSV/i }).click();
    const dlg = page.locator('[role=dialog]').last();
    const dlgTitle = await dlg.getByText('Upload Employee Profile').first().isVisible({ timeout: 30_000 }).catch(() => false);
    await page.keyboard.press('Escape'); await pause(page, 1500);
    const after = await pager(page);
    actual(`Menu items: ${items.join(' · ')}; Add Employee → ${addUrl} (title ${addTitle ? 'shown' : 'missing'}); Upload CSV dialog title ${dlgTitle ? 'shown' : 'missing'}; list total ${before.total} → ${after.total}.`);
    expect(items).toEqual(['Add Employee', 'Upload CSV']);
    expect(addUrl).toMatch(/\/activeemployee\/addemployee/);
    expect(addTitle).toBe(true);
    expect(dlgTitle).toBe(true);
    expect(after.total).toBe(before.total);
  });

  test('E2E-EMP-005 Tab switching and empty state @e2e @employee @prod-safe', async ({ page }) => {
    expected('Each tab shows only its employees; an empty tab shows "No data found!"; pager reflects the tab total');
    await signIn(page, 'qaAdmin');
    await openList(page);
    // 1. Click Active, Notice Period, Disabled in turn
    const seen = {};
    for (const tab of ['Active', 'Notice Period', 'Disabled']) {
      await selectTab(page, tab);
      const p = await pager(page);
      const empty = await page.getByText('No data found!').first().isVisible().catch(() => false);
      seen[tab] = { total: p.total, empty, cards: await cardCount(page) };
    }
    actual(Object.entries(seen).map(([t, s]) => `${t}: pager total ${s.total}, ${s.cards} card(s), "No data found!" ${s.empty ? 'shown' : 'not shown'}`).join('; '));
    const emptyTabs = Object.entries(seen).filter(([, s]) => s.empty || s.total === 0 || s.cards === 0);
    // 2. Open the empty tab (precondition: one tab with no employees)
    test.skip(!emptyTabs.length, 'Test data: needs one tab with no employees (e.g. Disabled empty).');
    for (const [, s] of emptyTabs) { expect(s.empty).toBe(true); expect(s.cards).toBe(0); }
    for (const [, s] of Object.entries(seen)) if (!s.empty && s.total !== null && s.total <= 10) expect(s.cards).toBe(s.total);
  });

  test('E2E-EMP-006 Search by name (Enter) @e2e @employee @prod-safe', async ({ page }) => {
    expected('No filtering until Enter; then only matching employees; partial/case behaviour recorded; no match → "No data found!"; clearing restores the full list and pager total');
    await signIn(page, 'qaAdmin');
    const name = envVal('E2E_SEARCH_EMPLOYEE') || await qaEmployee(page);
    await openList(page);
    const full = await pager(page);
    test.skip((full.total || 0) < 3, 'Test data: needs at least 3 employees.');
    const box = page.getByPlaceholder(/Search by Name/i);
    // 1. Type the full name, no Enter
    await box.fill(name); await pause(page, 2500);
    const noEnter = await pager(page);
    // 2. Press Enter
    await box.press('Enter'); await pause(page, 3000);
    const hit = await pager(page);
    const hitText = await mainText(page);
    // 3. Partial name, upper / lower case
    const part = name.split(' ').slice(-1)[0];
    await search(page, part.toUpperCase()); const upper = await pager(page);
    await search(page, part.toLowerCase()); const lower = await pager(page);
    // 4. "zzzz"
    await search(page, 'zzzz');
    const none = await page.getByText('No data found!').first().isVisible({ timeout: 15_000 }).catch(() => false);
    // 5. Clear + Enter
    await search(page, ''); const back = await pager(page);
    actual(`Total ${full.total}; typed without Enter → ${noEnter.total}; Enter → ${hit.total}; partial "${part}" upper → ${upper.total}, lower → ${lower.total}; "zzzz" → "No data found!" ${none ? 'shown' : 'NOT shown'}; cleared → ${back.total}.`);
    expect(noEnter.total).toBe(full.total);
    expect(hit.total).toBeLessThan(full.total);
    expect(hitText).toContain(name);
    expect(none).toBe(true);
    expect(back.total).toBe(full.total);
  });

  test('E2E-EMP-007 Search inside Notice Period / Disabled tabs @e2e @employee @negative @prod-safe', async ({ page }) => {
    expected('Search applies to the selected tab only; an Active-only name gives "No data found!" on the other tabs');
    await signIn(page, 'qaAdmin');
    const notice = needData('E2E_NOTICE_EMPLOYEE', 'a QA Auto employee on notice period (name)');
    const activeOnly = await qaEmployee(page);
    // 1. Select Notice Period  2. Search a notice-period name  3. Search an Active-only name
    await openList(page, 'Notice Period');
    await search(page, notice);
    const noticeFound = (await mainText(page)).includes(notice);
    await search(page, activeOnly);
    const noticeNone = await page.getByText('No data found!').first().isVisible({ timeout: 15_000 }).catch(() => false);
    // 4. Repeat on Disabled
    await selectTab(page, 'Disabled');
    await search(page, activeOnly);
    const disabledNone = await page.getByText('No data found!').first().isVisible({ timeout: 15_000 }).catch(() => false);
    actual(`Notice Period: "${notice}" ${noticeFound ? 'found' : 'NOT found'}; Active-only "${activeOnly}" → No data ${noticeNone ? 'shown' : 'NOT shown'}. Disabled: Active-only → No data ${disabledNone ? 'shown' : 'NOT shown'}.`);
    expect(noticeFound).toBe(true);
    expect(noticeNone).toBe(true);
    expect(disabledNone).toBe(true);
  });

  test('E2E-EMP-008 Pager range and total @e2e @employee @prod-safe', async ({ page }) => {
    expected('Pager "1 to N of N" equals the card count; increases by 1 after an add (E2E-EMP-064); next/previous pages if N exceeds page size');
    await signIn(page, 'qaAdmin');
    // 1. Read the pager on Active  2. Count cards
    await openList(page);
    const p = await pager(page);
    const cards = await cardCount(page);
    let next = null;
    if (p.total > p.to) {
      await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByRole('button', { name: /next|›|>/i }).last().click().catch(() => {});
      await pause(page, 3000);
      next = await pager(page);
    }
    // 3. The +1 after an add is checked in E2E-EMP-064 (creates an employee; needs yes)
    actual(`Pager ${p.from} to ${p.to} of ${p.total}; ${cards} card(s) on page 1${next ? `; next page ${next.from} to ${next.to} of ${next.total}` : ''}.`);
    expect(p.from).toBe(p.total ? 1 : 0);
    expect(cards).toBe(p.to - p.from + 1);
    if (p.total === p.to) expect(cards).toBe(p.total);
    if (next) expect(next.from).toBe(p.to + 1);
  });

  test('E2E-EMP-009 Card click opens View, pencil opens Edit @e2e @employee @prod-safe', async ({ page }) => {
    expected('Card → View Employee Profile, route …/activeemployee/viewemployee/{id}; Back returns to list. Pencil → Edit Employee Profile, route …/activeemployee/editemployee/{id}');
    await signIn(page, 'qaAdmin');
    const name = await qaEmployee(page);
    // 1. Click the card body
    await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(name, { exact: true }).first().click();
    await page.waitForURL(/viewemployee/, { timeout: 120_000 }).catch(() => {});
    const viewUrl = page.url();
    const viewTitle = await page.getByText('View Employee Profile').first().isVisible({ timeout: 60_000 }).catch(() => false);
    // 2. Back
    await page.goBack(); await pause(page, 3000);
    const backUrl = page.url();
    // 3. Click the pencil
    await search(page, name);
    await pencil(cardOf(page, name)).click();
    await page.waitForURL(/editemployee/, { timeout: 120_000 }).catch(() => {});
    const editUrl = page.url();
    const editTitle = await page.getByText('Edit Employee Profile').first().isVisible({ timeout: 60_000 }).catch(() => false);
    actual(`Card → ${viewUrl} (title ${viewTitle ? 'shown' : 'missing'}); Back → ${backUrl}; pencil → ${editUrl} (title ${editTitle ? 'shown' : 'missing'}).`);
    expect(viewUrl).toMatch(/\/activeemployee\/viewemployee\/[^/]+/);
    expect(viewTitle).toBe(true);
    expect(backUrl).toMatch(/\/employeeprofile\/activeemployee\/?$/);
    expect(editUrl).toMatch(/\/activeemployee\/editemployee\/[^/]+/);
    expect(editTitle).toBe(true);
  });

  test('E2E-EMP-010 Card / table view toggle @e2e @employee @prod-safe', async ({ page }) => {
    expected('First click shows the table (EMP-P-01-M2); second click returns to cards; record whether the mode persists across tabs');
    await signIn(page, 'qaAdmin');
    await openList(page);
    const toggle = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').locator('[aria-label*="view" i], [aria-label*="list" i], [aria-label*="grid" i], [title*="view" i]').first()
      .or(page.getByRole('button', { name: /Add Employee/ }).first().locator('xpath=preceding-sibling::*[1]')).first();
    // 1. Click the list/grid icon
    await toggle.click(); await pause(page, 2500);
    const rows1 = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').count();
    // 3. Switch tab while in table view (record)
    await selectTab(page, 'Disabled');
    const rowsOtherTab = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) thead').count();
    await selectTab(page, 'Active');
    // 2. Click it again
    await toggle.click(); await pause(page, 2500);
    const rows2 = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr').count();
    const cards2 = await cardCount(page);
    actual(`After 1st click: ${rows1} table row(s); on Disabled tab the table ${rowsOtherTab ? 'persists' : 'is not shown'} (recorded); after 2nd click: ${rows2} row(s), ${cards2} card(s).`);
    expect(rows1).toBeGreaterThan(0);
    expect(cards2).toBeGreaterThan(0);
  });

  test('E2E-EMP-011 Filter icon presence per environment @e2e @employee @prod-safe', async ({ page }) => {
    expected('Reference US3: icon present, opens panel EMP-P-01-M1. US13 3.7.10 / Production 3.7.9: icon may be absent (only Add Employee) — environment difference (OI-452), not a defect');
    await signIn(page, 'qaAdmin');
    await openList(page);
    // 1. Look for the funnel icon on the toolbar
    const icon = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').locator('[aria-label*="filter" i], [title*="filter" i], svg[class*="filter" i]').first();
    const present = await icon.isVisible({ timeout: 5000 }).catch(() => false);
    // 2. Click it
    let panel = false;
    if (present) {
      await icon.click(); await pause(page, 1500);
      panel = await page.getByText(/Apply Filters/i).first().isVisible({ timeout: 10_000 }).catch(() => false);
      await page.keyboard.press('Escape');
    }
    actual(`Server ${envKey}: filter icon ${present ? 'present' : 'absent'}${present ? `; panel ${panel ? 'opened' : 'did not open'}` : ' (environment difference OI-452)'}.`);
    if (envKey === 'us3') expect(present).toBe(true);
    if (present) expect(panel).toBe(true);
  });

  test('E2E-EMP-012 Active count excludes notice-period employees @e2e @employee', async ({ page }) => {
    needsYes('E2E-EMP-012', 'terminates a QA Auto employee (future date → notice period)');
    expected('Active shows N−1 and no longer lists the employee; Notice Period lists them; pager totals agree');
    await signIn(page, 'qaAdmin');
    const name = needData('E2E_TERMINATE_FUTURE_EMPLOYEE', 'an enabled QA Auto employee to terminate with a future date (e.g. "QA Auto Notice")');
    // 1. Note Active total N
    await openList(page); const n = (await pager(page)).total;
    await selectTab(page, 'Notice Period'); const np = (await pager(page)).total || 0;
    // 2. Terminate with a future date (as E2E-EMP-117)
    const msg = await terminate(page, name, { date: addDays(new Date(), 10) });
    test.info().annotations.push({ type: 'Created data', description: `${name} terminated with date +10 days (notice period)` });
    // 3. Re-open Active and Notice Period
    await openList(page); const n2 = (await pager(page)).total;
    await search(page, name); const stillActive = (await mainText(page)).includes(name);
    await openList(page, 'Notice Period'); const np2 = (await pager(page)).total || 0;
    await search(page, name); const onNotice = (await mainText(page)).includes(name);
    actual(`Toast "${msg || 'none'}"; Active ${n} → ${n2} (listed: ${stillActive}); Notice Period ${np} → ${np2} (listed: ${onNotice}).`);
    expect(n2).toBe(n - 1);
    expect(stillActive).toBe(false);
    expect(onNotice).toBe(true);
    expect(np2).toBe(np + 1);
  });

  test('E2E-EMP-013 Employee role has no Employee Profile menu @e2e @employee', async ({ page }) => {
    expected('No Employee Profile group and no Complete Profile item; direct route is refused or shows no data (record result)');
    // 1. Sign in as the employee (QA Auto employee test login)
    await signInAs(page, 'E2E_QA_EMPLOYEE', 'a QA Auto employee (Employee role)');
    // 2. Read the sidebar
    const nav = await sidebar(page);
    // 3. Type the route in the address bar
    await page.goto(LIST, { waitUntil: 'domcontentloaded' });
    await pause(page, 8000);
    const text = await mainText(page);
    const cards = await cardCount(page);
    actual(`Sidebar: Employee Profile ${/Employee Profile|Active Employees?/.test(nav) ? 'SHOWN' : 'absent'}, Complete Profile ${/Complete Profile/.test(nav) ? 'SHOWN' : 'absent'}; direct route → URL ${page.url()}, ${cards} card(s)${/No data found|not authori|denied|Oops/i.test(text) ? ', refusal / no-data text shown' : ''}.`);
    expect(nav).not.toMatch(/Employee Profile|Active Employees?/);
    expect(nav).not.toMatch(/Complete Profile/);
    expect(cards).toBe(0);
  });
});
