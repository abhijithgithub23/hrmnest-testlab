// ------------------------------------------------------------------
// E2E — Application shell 2/3: sidebar, top bar, notifications, announcement, profile menu, session
// (E2E-SHL-020…041), approved 29-Nov-2026 (E2E_Test_Cases_v0.1.md, Part "Application shell …").
// Manual: UserManual/Manual/C01_Application_Shell.md (SYS-P-03, SYS-P-03-M1/M2/M3, SYS-P-04).
// Added only — not run (tester: "add only").
// Leave-driven notifications use your organisation (admin) + the Run-as employee (employee) with "QA Auto" reasons.
// Announcements, auto-allocation and long idle waits run only with the tester's yes.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, seeTexts, needsYes, startToasts, toastTexts, dialog, stamp } = require('../../utils/sanity');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { ApplyLeavePage, LeaveStatusPage } = require('../../pages/LeavePages');
const { accounts, env, needEmployee, orgName } = require('../../config/environments');
const { addDays, isWeekday } = require('../../utils/datePicker');
const { pause, waitOrGiveUp } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

// ---------------- helpers for this file ----------------

const bodyText = async (page) => (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
const nav = (page) => page.locator('nav, aside').first();

/** A login kept in .env as E2E_<KEY>_USER / E2E_<KEY>_PASSWORD; skips (test data) when missing. */
function e2eLogin(key, why) {
  const user = process.env[`E2E_${key}_USER`];
  const password = process.env[`E2E_${key}_PASSWORD`];
  test.skip(!user || !password, `Test data: ${why} (E2E_${key}_USER / E2E_${key}_PASSWORD in .env).`);
  return { user, password };
}

/** Signs in with any username/password (session cleared first). */
async function signInWith(page, { user, password }) {
  if (page.url().startsWith('http')) {
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {});
    await page.context().clearCookies();
  }
  const login = new LoginPage(page);
  await login.open();
  await login.login(user, password);
  await new DashboardPage(page).waitUntilLoaded().catch(() => {});
}

async function loginShown(page, timeout = 30_000) {
  return new LoginPage(page).usernameInput.waitFor({ timeout }).then(() => true).catch(() => false);
}

/** Expands every sidebar group and returns the visible sidebar lines in order. */
async function sidebarTree(page) {
  for (const b of await nav(page).getByRole('button').all()) {
    if ((await b.getAttribute('aria-expanded').catch(() => null)) === 'false') await b.click().catch(() => {});
  }
  await page.waitForTimeout(800);
  return (await nav(page).innerText()).split('\n').map((s) => s.trim()).filter(Boolean);
}

/** The bell, megaphone and avatar controls of the top bar. */
function bell(page) { return page.locator('[aria-label*="otification" i], button:has(svg.lucide-bell), svg.lucide-bell').first(); }
function megaphone(page) { return page.locator('[aria-label*="nnouncement" i], button:has(svg.lucide-megaphone), svg.lucide-megaphone').first(); }
async function openProfileMenu(page, who = 'admin') {
  const block = new DashboardPage(page).signedInEmail(accounts[who].username).locator('xpath=ancestor::div[2]');
  await block.click().catch(() => block.locator('svg').last().click());
  await page.getByText('My Profile', { exact: true }).first().waitFor({ timeout: 15_000 }).catch(() => {});
}

/** Number on the bell badge (0 when none). */
async function badge(page) {
  const t = await bell(page).locator('xpath=ancestor-or-self::*[self::button or self::div][1]').innerText().catch(() => '');
  return Number((t.match(/\d+/) || [0])[0]);
}

/** Opens the bell panel and returns its text. */
async function notificationsText(page) {
  await bell(page).click();
  await waitOrGiveUp(page.getByText(/unread notification/i).first(), 30_000);
  await pause(page, 1500);
  const panel = page.getByText(/unread notification/i).first().locator('xpath=ancestor::div[3]');
  const text = (await panel.innerText().catch(() => bodyText(page))).replace(/\s+/g, ' ');
  await page.keyboard.press('Escape').catch(() => {});
  return text;
}

/** Next weekday at least `ahead` days from today (for QA leave dates). */
function nextWorkday(ahead = 7) {
  let d = addDays(new Date(), ahead);
  while (!isWeekday(d)) d = addDays(d, 1);
  return d;
}

/** The Run-as employee applies a one-day "QA Auto" leave of the first type; returns the toast text. */
async function applyQaLeave(page, date, reason) {
  const apply = new ApplyLeavePage(page);
  await apply.open();
  await apply.leaveType.click();
  await page.locator('[cmdk-item]').first().click();
  await apply.chooseDates(date);
  await apply.reason.fill(reason);
  const mark = await startToasts(page);
  await apply.submit();
  return toastTexts(page, mark, 30_000, /Success|Error|exceed|balance|already/i);
}

// Name of the Run-as employee (skips the test as a test-data issue when missing).
const EMP_NAME = () => needEmployee('NAME');
const reEsc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

test.describe('E2E › Application shell › Frame, notifications, profile, session', () => {
  test.slow();

  // ---------------- SYS-P-03 Shell ----------------

  test('E2E-SHL-020 Admin shell frame and full menu tree @e2e @shell @prod-safe', async ({ page }) => {
    expected('Logo "HRM NEST"; menu in order Dashboard, Organization (14 items), Complete Profile, Employee Profile, Leave (4), Attendance (3), Asset Management (3), ATS (3), Shifts (4), Timesheets (2), Reports (4), Time Machine. "Build Number: <version>(<date>)" at the foot. Tags → /organization/module; Organization › Shifts → /organization/shiftpolicy titled "Shift". US13 / PROD: no Time Machine; record Billing / Settings.');
    const dash = await signIn(page, 'qaAdmin');
    // 1–2. Expand sidebar and every group
    await page.getByRole('button', { name: /Expand Sidebar/i }).first().click().catch(() => {});
    const tree = await sidebarTree(page);
    // 3. Sidebar foot
    const buildNo = await dash.readBuildNumber();
    const logo = await page.getByText(/HRM\s*NEST/i).count() + await page.locator('img[alt*="HRM" i]').count();
    // 4. Organization › Tags, then Organization › Shifts
    await openMenu(page, 'Organization', 'Tags', '/app/organization/module');
    const tagsPath = new URL(page.url()).pathname;
    await openMenu(page, 'Organization', 'Shifts', '/app/organization/shiftpolicy');
    const shiftsPath = new URL(page.url()).pathname;
    const shiftTitle = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) h1, :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) h2, :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) h3').first().innerText().catch(() => '')).trim();
    const org = ['General Info', 'Branch', 'Structure', 'Job Type', 'Designation', 'Department', 'Working hours', 'Shifts', 'Leave Policy', 'Weekend Policy', 'Attendance Policy', 'Holiday Policy', 'Roles and Permissions', 'Tags'];
    const groups = ['Dashboard', 'Organization', 'Complete Profile', 'Employee Profile', 'Leave', 'Attendance', 'Asset Management', 'ATS', 'Shifts', 'Timesheets', 'Reports'];
    if (env.name === 'US3') groups.push('Time Machine');
    const order = groups.map((g) => tree.indexOf(g));
    actual(`Menu: ${tree.join(' | ')}; build "${buildNo}"; logo ${logo > 0}; Tags → ${tagsPath}; Org › Shifts → ${shiftsPath} titled "${shiftTitle}"; Billing ${tree.includes('Billing')}, Settings ${tree.includes('Settings')}.`);
    expect(logo).toBeGreaterThan(0);
    expect(order.every((i) => i >= 0), 'every group present').toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    for (const item of org) expect(tree).toContain(item);
    if (env.name !== 'US3') expect(tree).not.toContain('Time Machine');
    expect(buildNo).toMatch(/\d+\.\d+\.\d+\s*\(\d{8}\)/);
    expect(tagsPath).toMatch(/\/organization\/module/);
    expect(shiftsPath).toMatch(/\/organization\/shiftpolicy/);
    expect(shiftTitle).toMatch(/^Shift/i);
  });

  test('E2E-SHL-021 Sidebar collapse / expand and group toggles @e2e @shell @prod-safe', async ({ page }) => {
    expected('Hamburger switches between icon rail and labelled menu ("Expand Sidebar"); groups open / close; the clicked item is highlighted and its page opens. Default state recorded.');
    await signIn(page, 'admin');
    // 1. Default state
    const width = async () => (await nav(page).boundingBox())?.width || 0;
    const w0 = await width();
    // 2–3. Hamburger twice
    const burger = page.getByRole('button', { name: /Expand Sidebar|Collapse Sidebar|menu/i }).first();
    await burger.click(); await page.waitForTimeout(800);
    const w1 = await width();
    await burger.click(); await page.waitForTimeout(800);
    const w2 = await width();
    // 4. Group chevron
    const leave = nav(page).getByRole('button', { name: /^\s*Leave\s*$/i }).first();
    await leave.click(); await page.waitForTimeout(600);
    const open1 = await nav(page).getByRole('link', { name: /^\s*Leave Status\s*$/i }).isVisible().catch(() => false);
    await leave.click(); await page.waitForTimeout(600);
    const open2 = await nav(page).getByRole('link', { name: /^\s*Leave Status\s*$/i }).isVisible().catch(() => false);
    // 5. Click an item
    await openMenu(page, 'Leave', 'Leave Status', '/app/leave/leavestatus');
    const link = nav(page).getByRole('link', { name: /^\s*Leave Status\s*$/i }).first();
    const highlighted = (await link.getAttribute('class').catch(() => '')) + (await link.getAttribute('aria-current').catch(() => ''));
    actual(`Default width ${w0}px (${w0 < 120 ? 'icon rail' : 'labelled'}); after hamburger ${w1}px, again ${w2}px; Leave group open/close ${open1}/${open2}; page ${new URL(page.url()).pathname}; item marker "${highlighted.slice(0, 80)}".`);
    expect(Math.abs(w1 - w0)).toBeGreaterThan(40);
    expect(Math.abs(w2 - w0)).toBeLessThan(10);
    expect(open1).not.toBe(open2);
    await expect(page).toHaveURL(/leavestatus/);
    expect(highlighted).toMatch(/active|page|selected|bg-/i);
  });

  test('E2E-SHL-022 Page header: title, help icon, page-level button @e2e @shell @prod-safe', async ({ page }) => {
    expected('Each page shows its title; ⓘ shows a one-line help (Dashboard: "Overview of holidays, birthdays, remaining leaves, quick links, and the employee directory"); header-right button per page (+ Add Employee, Switch to Admin View).');
    await signIn(page, 'admin');
    const pages = [
      { title: 'Dashboard', url: '/app/dashboard', button: /Switch to Admin View|Switch to User View/i, help: /Overview of holidays, birthdays, remaining leaves, quick links, and the employee directory/i },
      { title: 'Active Employee', url: '/app/employeeprofile/activeemployee', button: /Add Employee/i },
      { title: 'Leave Status', url: '/app/leave/leavestatus', button: /Switch to Admin View|Switch to User View/i },
    ];
    const results = [];
    for (const p of pages) {
      // 1. Open the page
      await page.goto(p.url, { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
      const titleShown = await page.getByText(new RegExp(`^\\s*${p.title}s?\\s*$`, 'i')).first().isVisible().catch(() => false);
      // 2. Point at ⓘ
      const info = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) svg.lucide-info, :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) [aria-label*="info" i]').first();
      await info.hover().catch(() => {});
      await page.waitForTimeout(800);
      const help = (await page.locator('[role=tooltip]').first().innerText().catch(() => '')).trim();
      // 3. Header-right button
      const btn = await page.getByRole('button', { name: p.button }).first().isVisible().catch(() => false);
      results.push({ ...p, titleShown, help, btn });
    }
    actual(results.map((r) => `${r.title}: title ${r.titleShown}, help "${r.help || 'none'}", button ${r.btn}`).join('; '));
    for (const r of results) {
      expect(r.titleShown, `${r.title} title`).toBe(true);
      expect(r.help, `${r.title} help`).not.toBe('');
      expect(r.btn, `${r.title} header button`).toBe(true);
    }
    expect(results[0].help).toMatch(pages[0].help);
  });

  test('E2E-SHL-023 Top-bar search filters the current list @e2e @shell @prod-safe', async ({ page }) => {
    expected('No search box on Dashboard; box shown on list pages. Enter filters the list to the matching QA Auto employee (pager "1 to 1 of 1"); clearing restores the full list.');
    await signIn(page, 'qaAdmin');
    const search = page.getByPlaceholder(/Search by Name and Press Enter/i).first();
    // 1. Dashboard: no search box
    const onDash = await search.isVisible().catch(() => false);
    // 2. Active Employee
    await page.goto('/app/employeeprofile/activeemployee', { waitUntil: 'domcontentloaded' }); await pause(page, 6000);
    const pager = async () => ((await bodyText(page)).match(/\d+ to \d+ of \d+/) || [''])[0];
    const full = await pager();
    const qaName = ((await bodyText(page)).match(/QA Auto [A-Za-z]+( [A-Za-z]+)?/) || [''])[0];
    test.skip(!qaName, 'Test data: no QA Auto employee in the QA Auto organisation.');
    // 3. Type the name, Enter
    await search.fill(qaName); await search.press('Enter'); await pause(page, 4000);
    const filtered = await pager();
    // 4. Clear, Enter
    await search.fill(''); await search.press('Enter'); await pause(page, 4000);
    const restored = await pager();
    actual(`Search on Dashboard ${onDash}; Active Employee pager full "${full}", after "${qaName}" "${filtered}", cleared "${restored}".`);
    expect(onDash).toBe(false);
    expect(filtered).toMatch(/1 to 1 of 1/);
    expect(restored).toBe(full);
  });

  test('E2E-SHL-024 Top-bar controls open their popups @e2e @shell @prod-safe', async ({ page }) => {
    expected('Megaphone opens Compose Announcement; bell (with unread badge) opens Notifications; avatar trigger (initial, name, e-mail, chevron) opens the Profile menu.');
    await signIn(page, 'admin');
    // 1–2. Megaphone, close
    await megaphone(page).click();
    const compose = await page.getByText(/Compose Announcement|Announcement/i).filter({ visible: true }).count();
    await page.keyboard.press('Escape'); await page.waitForTimeout(800);
    // 3–4. Bell, close
    await bell(page).click();
    const notes = await page.getByText(/unread notification|Notifications/i).filter({ visible: true }).count();
    await page.keyboard.press('Escape'); await page.waitForTimeout(800);
    // 5. Avatar
    await openProfileMenu(page, 'admin');
    const profile = await page.getByText('My Profile', { exact: true }).filter({ visible: true }).count();
    await page.keyboard.press('Escape');
    actual(`Compose Announcement opened ${compose > 0}; Notifications ${notes > 0}; Profile menu ${profile > 0}.`);
    expect(compose).toBeGreaterThan(0);
    expect(notes).toBeGreaterThan(0);
    expect(profile).toBeGreaterThan(0);
  });

  test('E2E-SHL-025 Employee-role user sees the reduced menu and top bar @e2e @shell', async ({ page }) => {
    expected('Menu: Dashboard; Leave (Leave Status, Leave Balance, Apply Leave, Leave Calendar); Attendance › CheckIn; Asset Management › View Assets; Shifts › Shift Calendar, Shift History; Timesheets › Timesheets. No Organization, Employee Profile, ATS, Reports, Time Machine. Top bar: bell + avatar, no megaphone (SYS-BR-009). Record Complete Profile (OI-093).');
    // 1–2. The Run-as employee, list the sidebar
    await signIn(page, 'employee');
    const tree = await sidebarTree(page);
    // 3. Top bar
    const hasBell = await bell(page).isVisible().catch(() => false);
    const hasMega = await megaphone(page).isVisible().catch(() => false);
    actual(`Menu: ${tree.join(' | ')}; Complete Profile shown ${tree.includes('Complete Profile')} (OI-093); bell ${hasBell}; megaphone ${hasMega}.`);
    for (const i of ['Dashboard', 'Leave Status', 'Leave Balance', 'Apply Leave', 'Leave Calendar', 'CheckIn', 'View Assets', 'Shift Calendar', 'Shift History', 'Timesheets']) expect(tree, i).toContain(i);
    for (const i of ['Organization', 'Employee Profile', 'ATS', 'Reports', 'Time Machine']) expect(tree, i).not.toContain(i);
    expect(hasBell).toBe(true);
    expect(hasMega).toBe(false);
  });

  // ---------------- SYS-P-03-M1 Notifications ----------------

  test('E2E-SHL-026 Notifications panel layout @e2e @notifications @prod-safe', async ({ page }) => {
    expected('Badge = unread count; header "You have N unread notification(s)" (singular / plural by N); each row: type chip, text, relative time, unread dot when unread; all notifications load in one scrolling panel.');
    await signIn(page, 'admin');
    // 1. Badge
    const n = await badge(page);
    // 2–4. Bell, header and rows, scroll to the end
    const text = await notificationsText(page);
    const header = (text.match(/You have (\d+) unread notifications?/i) || []);
    const times = (text.match(/\b(\d+|a|an) (second|minute|hour|day|week|month|year)s? ago\b/gi) || []).length;
    test.skip(!times && !header.length, 'Test data: the QA admin has no notifications.');
    actual(`Badge ${n}; header "${header[0] || 'not found'}"; rows with relative time ${times}.`);
    expect(header.length, 'header shown').toBeGreaterThan(0);
    expect(Number(header[1])).toBe(n);
    expect(header[0]).toMatch(n === 1 ? /notification$/i : /notifications$/i);
    expect(times).toBeGreaterThan(0);
  });

  test('E2E-SHL-027 Opening a notification marks it read @e2e @notifications', async ({ page }) => {
    expected('Row loses its dot; badge and header show N−1 (SYS-BR-012, intended). Record where the click navigates and whether mark-all / delete exist (OI-016).');
    await signIn(page, 'admin');
    // 1. Badge N
    const n = await badge(page);
    test.skip(n < 1, 'Test data: no unread notification for the QA admin.');
    // 2. Open an unread row
    await bell(page).click();
    await page.getByText(/unread notification/i).first().waitFor({ timeout: 30_000 });
    const panel = page.getByText(/unread notification/i).first().locator('xpath=ancestor::div[3]');
    const markAll = await panel.getByText(/Mark all/i).count();
    const del = await panel.locator('[aria-label*="delete" i], svg.lucide-trash, svg.lucide-trash-2').count();
    const row = panel.locator('xpath=.//*[contains(@class,"rounded-full") and (contains(@class,"bg-") )]/ancestor::*[self::li or self::div][2]').first();
    await row.click().catch(() => panel.locator('li, [role=listitem]').first().click());
    await pause(page, 3000);
    const went = new URL(page.url()).pathname;
    // 3. Reopen
    await page.keyboard.press('Escape').catch(() => {});
    const after = await badge(page);
    const header = ((await notificationsText(page)).match(/You have (\d+) unread/i) || [])[1];
    actual(`Badge ${n} → ${after}; header ${header}; click navigated to ${went}; mark-all ${markAll > 0}; delete ${del > 0} (OI-016).`);
    expect(after).toBe(n - 1);
    expect(Number(header)).toBe(n - 1);
  });

  test('E2E-SHL-028 Leave application by the employee notifies the administrator / approver @e2e @notifications', async ({ page }) => {
    expected('Badge +1; new Leave Application row "<employee> has applied for a Leave. Please review the request." (or "… has applied for leave") (SYS-BR-010, DEP-005). Intended: the approver at the current step is notified by bell and e-mail (SYS-BR-011).');
    const name = EMP_NAME();
    // 0. Admin badge
    await signIn(page, 'admin');
    const before = await badge(page);
    // 1. The Run-as employee applies a QA Auto 1-day leave
    await signIn(page, 'employee');
    const reason = `QA Auto notify ${stamp()}`;
    const msg = await applyQaLeave(page, nextWorkday(10), reason);
    test.info().annotations.push({ type: 'Created data', description: `Leave "${reason}" by ${name} (${orgName()}) — cancel after the run` });
    // 2. Admin opens the bell
    await signIn(page, 'admin');
    await pause(page, 5000);
    const after = await badge(page);
    const text = await notificationsText(page);
    const row = new RegExp(`${reEsc(name)}[^.]*has applied for (a )?leave`, 'i');
    actual(`Apply "${msg || 'none'}"; admin badge ${before} → ${after}; Leave Application row: ${row.test(text)}; chip "Leave Application": ${/Leave Application/i.test(text)}.`);
    expect(msg).toMatch(/Success/i);
    expect(after).toBe(before + 1);
    expect(text).toMatch(row);
    expect(text).toMatch(/Leave Application/i);
  });

  test('E2E-SHL-029 Leave applied on behalf, approve / reject and cancel notifications @e2e @notifications', async ({ page }) => {
    expected('Admin: "You have successfully applied leave on behalf of <employee>." and badge +1; the Run-as employee: "<admin> has applied leave on your behalf and is awaiting approval.". Intended (SYS-BR-011): approval / rejection notifies the employee (record); cancellation gives the approvers "<employee> has cancelled a leave".');
    const name = EMP_NAME();
    // 1. Admin applies a QA Auto leave on behalf of the Run-as employee (Assign Leave)
    await signIn(page, 'admin');
    const adminBefore = await badge(page);
    const apply = new ApplyLeavePage(page);
    await apply.open();
    await page.getByRole('button', { name: /Switch to Admin View/i }).click().catch(() => {});
    await pause(page, 2000);
    const empBox = page.getByText(/Employee/i).first().locator('xpath=following::*[@role="combobox"][1]');
    await empBox.click().catch(() => {});
    await page.locator('[cmdk-item], [role=option]').filter({ hasText: name }).first().click().catch(() => {});
    await page.getByRole('combobox').filter({ hasText: /Leave Type|Select/i }).first().click().catch(() => apply.leaveType.click());
    await page.locator('[cmdk-item]').first().click();
    const date = nextWorkday(12);
    await apply.chooseDates(date);
    const reason = `QA Auto behalf ${stamp()}`;
    await apply.reason.fill(reason);
    let mark = await startToasts(page);
    await apply.submit();
    const applyMsg = await toastTexts(page, mark, 30_000, /Success|Error/i);
    test.info().annotations.push({ type: 'Created data', description: `Leave "${reason}" for ${name} (${orgName()}), approved by the test` });
    // 2. Admin and Run-as employee bells
    await pause(page, 5000);
    const adminAfter = await badge(page);
    const adminText = await notificationsText(page);
    await signIn(page, 'employee');
    const empText1 = await notificationsText(page);
    // 3. Admin approves; the Run-as employee reads the bell
    await signIn(page, 'admin');
    const ls = new LeaveStatusPage(page);
    await ls.open();
    await ls.switchToAdmin.click().catch(() => {});
    await ls.search.fill(name).catch(() => {}); await ls.search.press('Enter').catch(() => {});
    await pause(page, 3000);
    await ls.row(reason).getByRole('button', { name: /Approve/i }).first().click().catch(() => ls.row(name).getByRole('button', { name: /Approve/i }).first().click());
    await page.getByRole('button', { name: /^(Yes|Confirm|Approve)$/ }).last().click().catch(() => {});
    await pause(page, 4000);
    await signIn(page, 'employee');
    const empText2 = await notificationsText(page);
    // 4. The Run-as employee cancels the future approved QA leave; admin reads the bell
    await new LeaveStatusPage(page).open();
    await page.locator('tr').filter({ hasText: reason }).first().getByRole('button', { name: /Cancel/i }).first().click().catch(() => {});
    await page.getByRole('button', { name: /^(Yes|Confirm|Cancel Leave)$/ }).last().click().catch(() => {});
    await pause(page, 4000);
    await signIn(page, 'admin');
    const adminText2 = await notificationsText(page);
    const approvedNote = /approved/i.test(empText2);
    actual(`Apply "${applyMsg || 'none'}"; admin badge ${adminBefore} → ${adminAfter}; admin row "on behalf": ${/applied leave on behalf of/i.test(adminText)}; employee "awaiting approval": ${/has applied leave on your behalf and is awaiting approval/i.test(empText1)}; employee approval notification: ${approvedNote} (record); admin "has cancelled a leave": ${new RegExp(`${reEsc(name)}[^.]*has cancelled a leave`, 'i').test(adminText2)}.`);
    expect(applyMsg).toMatch(/Success/i);
    expect(adminText).toMatch(new RegExp(`You have successfully applied leave on behalf of ${reEsc(name)}`, 'i'));
    expect(adminAfter).toBe(adminBefore + 1);
    expect(empText1).toMatch(/has applied leave on your behalf and is awaiting approval/i);
    expect(adminText2).toMatch(new RegExp(`${reEsc(name)}[^.]*has cancelled a leave`, 'i'));
    if (!approvedNote) failureType('Known defect', 'SYS-BR-011 approval notification to the employee not seen (record)');
    expect(approvedNote, 'approval notifies the employee (intended, SYS-BR-011)').toBe(true);
  });

  test('E2E-SHL-030 Named Person Responsible is notified @e2e @notifications', async ({ page }) => {
    const pr = e2eLogin('PERSON_RESPONSIBLE', `needs a QA Auto employee login in ${orgName()} to name as Person Responsible`);
    const prName = process.env.E2E_PERSON_RESPONSIBLE_NAME;
    test.skip(!prName, 'Test data: E2E_PERSON_RESPONSIBLE_NAME (display name) not set.');
    const name = EMP_NAME();
    expected('Intended: Person Responsible receives a bell notification (and e-mail) (SYS-BR-011, E2-A03). Currently: no bell notification seen — record.');
    // 0. Person Responsible badge
    await signInWith(page, pr);
    const before = await badge(page);
    // 1. The Run-as employee applies a QA leave naming the Person Responsible
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page);
    await apply.open();
    await apply.leaveType.click(); await page.locator('[cmdk-item]').first().click();
    await apply.chooseDates(nextWorkday(14));
    const reason = `QA Auto PR ${stamp()}`;
    await apply.reason.fill(reason);
    await page.getByText(/Person Responsible/i).first().locator('xpath=following::*[@role="combobox"][1]').click().catch(() => {});
    await page.locator('[cmdk-item], [role=option]').filter({ hasText: prName }).first().click().catch(() => {});
    await page.keyboard.press('Escape').catch(() => {});
    const mark = await startToasts(page);
    await apply.submit();
    const msg = await toastTexts(page, mark, 30_000, /Success|Error/i);
    test.info().annotations.push({ type: 'Created data', description: `Leave "${reason}" by ${name} naming ${prName} (${orgName()})` });
    // 2. Person Responsible opens the bell
    await signInWith(page, pr);
    await pause(page, 5000);
    const after = await badge(page);
    const text = await notificationsText(page);
    const notified = after > before || new RegExp(reEsc(name), 'i').test(text);
    actual(`Apply "${msg || 'none'}"; Person Responsible badge ${before} → ${after}; notification mentions ${name}: ${new RegExp(reEsc(name), 'i').test(text)}.`);
    expect(msg).toMatch(/Success/i);
    if (!notified) failureType('Known defect', 'E2-A03 Person Responsible not notified — still present');
    expect(notified).toBe(true);
  });

  test('E2E-SHL-031 Shift auto-allocation notifies employees, not the administrator @e2e @notifications', async ({ page }) => {
    needsYes('E2E-SHL-031', 'Auto Allocate (touches all staff)');
    expected('Employees receive shift notifications about 22 s after Confirm ("New shift slots for <shift> are available from <date>. Allocate yourself now" / "Some slots in <shift> … still vacant" / "All slots in <shift> … filled"); administrator receives none (SYS-BR-015, DEP-006).');
    await signIn(page, 'admin');
    const adminBefore = await badge(page);
    // 1. Auto Allocate › Confirm
    await openMenu(page, 'Shifts', 'Allocation', '/app/shifts/allocation');
    await page.getByRole('button', { name: /Auto Allocate/i }).first().click();
    await page.getByRole('button', { name: /^Confirm$/i }).last().click();
    // 2. Wait 30 s
    await page.waitForTimeout(30_000);
    // 3. The Run-as employee and admin open the bell
    const adminAfter = await badge(page);
    const adminText = await notificationsText(page);
    await signIn(page, 'employee');
    const empText = await notificationsText(page);
    const shiftRe = /New shift slots for .+ are available from|Some slots in .+ are still vacant|All slots in .+ have been filled/i;
    actual(`Employee shift notification: ${shiftRe.test(empText)}; admin badge ${adminBefore} → ${adminAfter}; admin shift notification ${shiftRe.test(adminText)}.`);
    expect(empText).toMatch(shiftRe);
    expect(adminAfter).toBe(adminBefore);
  });

  test('E2E-SHL-032 Shift coverage and swap responses notify the requester @e2e @notifications', async ({ page }) => {
    const second = e2eLogin('SECOND_EMPLOYEE', `needs a second QA employee login in ${orgName()} with allocated QA shifts`);
    expected('Chips Shift Coverage Response / Shift Swap Approval: "<employee> has accepted your request to cover <shift> on <date>.", "<employee> has rejected your request to cover …", "<employee> has accepted your shift swap".');
    test.info().annotations.push({ type: 'Note', description: 'Requests are raised from Shifts › Shift Calendar (the Run-as employee) and answered by the second QA employee.' });
    const answer = async (verb) => {
      await signInWith(page, second);
      await page.goto('/app/shifts/calendar', { waitUntil: 'domcontentloaded' }); await pause(page, 6000);
      await page.getByRole('button', { name: new RegExp(`^${verb}$`, 'i') }).first().click().catch(() => {});
      await pause(page, 3000);
    };
    const request = async (kind) => {
      await signIn(page, 'employee');
      await page.goto('/app/shifts/calendar', { waitUntil: 'domcontentloaded' }); await pause(page, 6000);
      await page.getByRole('button', { name: new RegExp(kind, 'i') }).first().click();
      const d = dialog(page);
      await d.getByRole('combobox').first().click().catch(() => {});
      await page.locator('[cmdk-item], [role=option]').first().click().catch(() => {});
      await d.getByRole('button', { name: /^(Request|Send|Submit|Confirm)$/i }).last().click();
      await pause(page, 3000);
    };
    // 1. Cover request → accepted
    await request('Cover|Coverage'); await answer('Accept');
    // 2. Cover request → rejected
    await request('Cover|Coverage'); await answer('Reject');
    // 3. Swap request → accepted
    await request('Swap'); await answer('Accept');
    // 4. The Run-as employee reads the bell
    await signIn(page, 'employee');
    const text = await notificationsText(page);
    actual(`Run-as employee's bell: accepted cover ${/has accepted your request to cover/i.test(text)}, rejected cover ${/has rejected your request to cover/i.test(text)}, swap accepted ${/has accepted your shift swap/i.test(text)}; chips ${/Shift Coverage Response/i.test(text)} / ${/Shift Swap Approval/i.test(text)}.`);
    expect(text).toMatch(/has accepted your request to cover .+ on /i);
    expect(text).toMatch(/has rejected your request to cover/i);
    expect(text).toMatch(/has accepted your shift swap/i);
    expect(text).toMatch(/Shift Coverage Response/i);
    expect(text).toMatch(/Shift Swap Approval/i);
  });

  test('E2E-SHL-033 Asset assignment raises no notification @e2e @notifications', async ({ page }) => {
    const emp = e2eLogin('QA_EMP', 'needs a QA Auto employee login in the QA Auto organisation');
    const name = process.env.E2E_QA_EMP_NAME;
    test.skip(!name, 'Test data: E2E_QA_EMP_NAME (display name of the QA Auto employee) not set.');
    expected('No new notification; badge unchanged (SYS-BR-013, DEP-007).');
    // 1. Employee badge
    await signInWith(page, emp);
    const before = await badge(page);
    // 2. Admin assigns "QA Auto Asset" to the employee
    await signIn(page, 'qaAdmin');
    await openMenu(page, 'Asset Management', 'View Assets', '/app/assetmanagement/viewassets');
    const row = page.locator('tbody tr').filter({ hasText: /QA Auto/ }).filter({ hasText: /Available|Unassigned|In Stock/i }).first();
    test.skip(!(await row.count()), 'Test data: no unassigned "QA Auto" asset in the QA Auto organisation.');
    const assetName = (await row.innerText()).split('\n')[0].trim();
    await row.getByRole('button', { name: /Assign/i }).first().click().catch(() => row.click());
    const d = dialog(page);
    await d.getByRole('combobox').first().click();
    await page.locator('[cmdk-item], [role=option]').filter({ hasText: name }).first().click();
    const mark = await startToasts(page);
    await d.getByRole('button', { name: /^(Assign|Save|Submit)$/i }).last().click();
    const msg = await toastTexts(page, mark, 30_000, /Success|Error/i);
    test.info().annotations.push({ type: 'Created data', description: `Asset ${assetName} assigned to ${name} (QA Auto organisation)` });
    // 3. Employee opens the bell
    await signInWith(page, emp);
    await pause(page, 5000);
    const after = await badge(page);
    actual(`Assign "${msg || 'none'}"; employee badge ${before} → ${after}.`);
    expect(msg).toMatch(/Success/i);
    expect(after).toBe(before);
  });

  // ---------------- SYS-P-03-M2 Compose Announcement ----------------

  test('E2E-SHL-034 Compose Announcement form (not published) @e2e @shell @prod-safe', async ({ page }) => {
    expected('Modal with Title*, Message*, Target Audience* ("Select Audience"), Publish. Audience options recorded (OI-019). Closing publishes nothing.');
    await signIn(page, 'admin');
    // 1. Megaphone
    await megaphone(page).click();
    const d = dialog(page);
    await d.waitFor({ timeout: 20_000 });
    // 2. Fields
    const text = (await d.innerText()).replace(/\s+/g, ' ');
    // 3. Target Audience options
    await d.getByText(/Select Audience/i).first().click().catch(() => d.getByRole('combobox').last().click());
    await page.waitForTimeout(800);
    const options = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).map((s) => s.trim()).filter(Boolean);
    await page.keyboard.press('Escape');
    // 4. Close without publishing
    const mark = await startToasts(page);
    await page.keyboard.press('Escape');
    await pause(page, 1000);
    const msg = await toastTexts(page, mark, 3000);
    actual(`Modal: ${text.slice(0, 150)}; audience options: ${options.join(', ') || 'none read'} (OI-019); message on close "${msg || 'none'}".`);
    expect(text).toMatch(/Title\s*\*/);
    expect(text).toMatch(/Message\s*\*/);
    expect(text).toMatch(/Target Audience\s*\*/);
    expect(text).toMatch(/Select Audience/);
    expect(text).toMatch(/Publish/);
    expect(msg).toBe('');
  });

  test('E2E-SHL-035 Publish an announcement to the narrowest audience @e2e @shell', async ({ page }) => {
    needsYes('E2E-SHL-035', 'sends an announcement to organisation staff');
    expected('Empty: refused (record how). Publish: no success message (SYS-BR-014). Record where recipients read it and whether a notification is raised (DEP-008, Unverified).');
    await signIn(page, 'qaAdmin');
    await megaphone(page).click();
    const d = dialog(page);
    // 1. Publish with fields empty
    let mark = await startToasts(page);
    await d.getByRole('button', { name: /^Publish$/i }).click();
    const emptyMsg = await toastTexts(page, mark, 6000);
    const emptyInline = (await d.innerText().catch(() => '')).match(/[^\n]*(required|must)[^\n]*/i);
    const stillOpen = await d.isVisible().catch(() => false);
    // 2. Title, Message, narrowest audience (last option)
    const title = `QA Auto Announcement ${stamp()}`;
    await d.getByPlaceholder(/Title/i).first().fill(title).catch(() => d.locator('input').first().fill(title));
    await d.locator('textarea').first().fill('QA Auto test');
    await d.getByText(/Select Audience/i).first().click().catch(() => d.getByRole('combobox').last().click());
    const opts = page.locator('[cmdk-item], [role=option]');
    const audience = (await opts.last().innerText()).trim();
    await opts.last().click();
    await page.keyboard.press('Escape').catch(() => {});
    // 3. Publish
    mark = await startToasts(page);
    await d.getByRole('button', { name: /^Publish$/i }).click();
    const msg = await toastTexts(page, mark, 10_000);
    test.info().annotations.push({ type: 'Created data', description: `Announcement "${title}" to ${audience} (QA Auto organisation)` });
    test.info().annotations.push({ type: 'Manual step', description: 'Step 4: log in as a QA Auto recipient; record where the announcement is read and whether the bell shows it (DEP-008).' });
    actual(`Empty publish: toast "${emptyMsg || 'none'}", inline "${emptyInline ? emptyInline[0].trim() : 'none'}", dialog still open ${stillOpen}; published to "${audience}": message "${msg || 'none'}".`);
    expect(stillOpen, 'empty form refused').toBe(true);
    expect(msg, 'no success message (SYS-BR-014)').not.toMatch(/Success/i);
  });

  // ---------------- SYS-P-03-M3 Profile menu ----------------

  test('E2E-SHL-036 Profile menu items @e2e @shell @prod-safe', async ({ page }) => {
    expected('Heading My Profile, items View Profile, Language ▸, Log out (same for every role). Language options exactly: English · Português · Español · Bahasa Melayu · العربية.');
    const results = [];
    for (const who of ['admin', 'employee']) {
      // 1. Avatar
      await signIn(page, who);
      await openProfileMenu(page, who);
      // 2. Read the menu
      const items = ['My Profile', 'View Profile', 'Language', 'Log out'];
      const seen = [];
      for (const i of items) if (await page.getByText(i, { exact: true }).filter({ visible: true }).count()) seen.push(i);
      // 3. Point to Language
      await page.getByText('Language', { exact: true }).first().hover();
      await page.waitForTimeout(800);
      const langs = [];
      for (const l of ['English', 'Português', 'Español', 'Bahasa Melayu', 'العربية']) if (await page.getByText(l, { exact: true }).filter({ visible: true }).count()) langs.push(l);
      const allSub = (await page.locator('[role=menu]').last().innerText().catch(() => '')).split('\n').map((s) => s.trim()).filter(Boolean);
      await page.keyboard.press('Escape');
      results.push({ who, seen, langs, allSub });
    }
    actual(results.map((r) => `${r.who}: items ${r.seen.join(', ')}; languages ${r.langs.join(' · ')} (sub-menu: ${r.allSub.join(' · ')})`).join('; '));
    for (const r of results) {
      expect(r.seen).toEqual(['My Profile', 'View Profile', 'Language', 'Log out']);
      expect(r.langs).toEqual(['English', 'Português', 'Español', 'Bahasa Melayu', 'العربية']);
    }
  });

  test('E2E-SHL-037 Change interface language and back @e2e @shell', async ({ page }) => {
    expected('Labels change to the chosen language; Arabic shows right-to-left; with English all dates use Western digits (record any Arabic-Indic digits — OI-023). English restored at the end.');
    await signIn(page, 'admin');
    const pickLang = async (lang) => {
      await openProfileMenu(page, 'admin');
      await page.getByText(/^(Language|Idioma|Bahasa|اللغة)$/).first().hover();
      await page.getByText(lang, { exact: true }).first().click();
      await pause(page, 3000);
    };
    try {
      // 1. Español
      await pickLang('Español');
      // 2. Dashboard, Leave Status, a report
      const es = [];
      for (const u of ['/app/dashboard', '/app/leave/leavestatus', '/app/reports/leavereport']) {
        await page.goto(u, { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
        es.push(await bodyText(page));
      }
      const spanish = es.every((t) => /[áéíóúñ]|Estado|Permiso|Panel|Licencia|Informe/i.test(t));
      // 3. العربية: layout and digits
      await pickLang('العربية');
      const dir = await page.evaluate(() => document.documentElement.dir || getComputedStyle(document.body).direction);
      // 4. English
      await pickLang('English');
      await page.goto('/app/leave/leavestatus', { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
      const enText = await bodyText(page);
      const arabicDigits = /[٠-٩]/.test(enText);
      actual(`Spanish labels on 3 pages: ${spanish}; Arabic direction "${dir}"; English restored: ${/Leave Status/.test(enText)}; Arabic-Indic digits under English: ${arabicDigits} (OI-023).`);
      expect(spanish).toBe(true);
      expect(dir).toBe('rtl');
      expect(enText).toMatch(/Leave Status/);
      expect(arabicDigits).toBe(false);
    } finally {
      // English restored at the end (own language preference)
      await pickLang('English').catch(() => {});
    }
  });

  test('E2E-SHL-038 Log out ends the session @e2e @shell @prod-safe', async ({ page }) => {
    expected('No confirmation, no message; Login page shown; typed module address shows the Login page (SYS-BR-025); Back does not restore an authenticated page.');
    const dash = await signIn(page, 'admin');
    await page.goto('/app/leave/leavestatus', { waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    // 1. Avatar › Log out
    const mark = await startToasts(page);
    await dash.logout(accounts.admin.username);
    const confirm = await page.getByRole('dialog').filter({ visible: true }).count();
    const shown = await loginShown(page, 60_000);
    const msg = await toastTexts(page, mark, 3000);
    // 2. Typed module address
    await page.goto('/app/dashboard', { waitUntil: 'domcontentloaded' });
    const typed = await loginShown(page, 60_000);
    // 3. Back
    await page.goBack({ waitUntil: 'domcontentloaded' }).catch(() => {});
    await pause(page, 4000);
    const backLogin = await loginShown(page, 30_000);
    const data = await page.getByText(/Build Number/i).count();
    actual(`Confirmation ${confirm}; message "${msg || 'none'}"; login shown ${shown}; typed /app/dashboard → login ${typed}; Back → login ${backLogin}, authenticated shell elements ${data}.`);
    expect(confirm).toBe(0);
    expect(msg).toBe('');
    expect(shown).toBe(true);
    expect(typed).toBe(true);
    expect(backLogin).toBe(true);
    expect(data).toBe(0);
  });

  // ---------------- SYS-P-04 Session ----------------

  test('E2E-SHL-039 No idle timeout @e2e @shell @negative @prod-safe', async ({ page }) => {
    // Waits 15 min + 60 min + 3 h in one run: only when the tester asks for the long waits.
    test.skip(!process.env.E2E_LONG_WAITS, 'Runs only when E2E_LONG_WAITS=1 (15 min, 60 min and 3 h idle waits).');
    test.setTimeout(5 * 60 * 60_000);
    expected('Intended: still logged in each time (SYS-BR-016). Currently sessions ended after 2 min – several days with no warning (E2-A01) — record each duration.');
    await signIn(page, 'admin');
    const results = [];
    const start = Date.now();
    for (const minutes of [15, 60, 180]) {
      // 1–2. Idle until the mark, then click a menu item
      const wait = start + minutes * 60_000 - Date.now();
      if (wait > 0) await page.waitForTimeout(wait);
      await openMenu(page, 'Leave', 'Leave Status', '/app/leave/leavestatus').catch(() => {});
      const out = await loginShown(page, 15_000);
      results.push(`${minutes} min: ${out ? 'LOGGED OUT' : 'signed in'}`);
      await page.goto('/app/dashboard', { waitUntil: 'domcontentloaded' }).catch(() => {});
      if (out) break;
    }
    actual(results.join('; '));
    if (results.some((r) => /LOGGED OUT/.test(r))) failureType('Known defect', 'E2-A01 session ended while idle — still present');
    for (const r of results) expect(r).toMatch(/signed in/);
  });

  test('E2E-SHL-040 Page reload keeps the session @e2e @shell @negative @prod-safe', async ({ page }) => {
    expected('Intended: still logged in on every reload, same page shown (SYS-BR-017). Currently some reloads end the session (E2-A02) — record.');
    await signIn(page, 'admin');
    const results = [];
    for (const u of ['/app/dashboard', '/app/leave/leavestatus', '/app/employeeprofile/activeemployee']) {
      await page.goto(u, { waitUntil: 'domcontentloaded' }); await pause(page, 4000);
      // 1. F5 twice
      for (let i = 1; i <= 2; i++) {
        await page.reload({ waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(8000);
        const out = await loginShown(page, 3000);
        results.push({ u, i, out, same: page.url().includes(u) });
        if (out) { await signIn(page, 'admin'); await page.goto(u, { waitUntil: 'domcontentloaded' }); }
      }
    }
    actual(results.map((r) => `${r.u} reload ${r.i}: ${r.out ? 'LOGGED OUT' : 'signed in'}${r.same ? '' : ' (page changed)'}`).join('; '));
    if (results.some((r) => r.out)) failureType('Known defect', 'E2-A02 reload ended the session — still present');
    for (const r of results) { expect(r.out).toBe(false); expect(r.same).toBe(true); }
  });

  test('E2E-SHL-041 Two users in one browser profile @e2e @shell @negative', async ({ page }) => {
    expected('Tab A works until reloaded; after reload tab A shows the Run-as employee\'s session (second login replaced the first, SYS-BR-018).');
    await signIn(page, 'admin');
    // 1. Tab B: log in as the Run-as employee (same browser profile)
    const tabB = await page.context().newPage();
    const loginB = new LoginPage(tabB);
    await tabB.goto('/app/', { waitUntil: 'domcontentloaded' });
    await tabB.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    await loginB.open();
    await loginB.login(accounts.employee.username, accounts.employee.password);
    await new DashboardPage(tabB).waitUntilLoaded();
    // 2. Tab A: click a menu item
    await page.bringToFront();
    await openMenu(page, 'Leave', 'Leave Status', '/app/leave/leavestatus');
    const aWorks = /leavestatus/.test(page.url()) && !(await loginShown(page, 3000));
    // 3. Reload tab A
    await page.reload({ waitUntil: 'domcontentloaded' });
    await waitOrGiveUp(new DashboardPage(page).buildNumber, 60_000);
    const empInA = await page.getByText(accounts.employee.username).count();
    const adminInA = await page.getByText(accounts.admin.username).count();
    actual(`Tab A before reload works: ${aWorks}; after reload shows the employee's session: ${empInA > 0}, admin's: ${adminInA > 0}.`);
    await tabB.close();
    expect(aWorks).toBe(true);
    expect(empInA).toBeGreaterThan(0);
    expect(adminInA).toBe(0);
  });
});
