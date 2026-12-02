// ------------------------------------------------------------------
// E2E — Settings (Integration) and Time Machine (E2E-SET-001…011), approved 29-Nov-2026
// (E2E_Test_Cases_v0.1.md, Part "Application shell, Dashboard, …" › Settings and Time Machine (C11)).
// Manual: UserManual/Manual/C11_Settings.md (SET-P-01, SET-P-02).
// Added only — not run (tester: "add only").
// Time Machine exists on US3 only and moves the leave-calculation date for EVERY organisation on
// the server: every travel case starts with needsYes and uses withTravel / stopTravel, which
// always switch OFF and write the clean-up file.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, needsYes, tableRows, startToasts, toastTexts, stamp } = require('../../utils/sanity');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { ApplyLeavePage } = require('../../pages/LeavePages');
const { envKey, env, employeeFact, orgName } = require('../../config/environments');
const { addDays, isWeekday, pickDate } = require('../../utils/datePicker');
const { withTravel, travelTo, stopTravel, openTimeMachine, logCleanup } = require('../../utils/timeTravel');
const { pause, waitOrGiveUp } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

// ---------------- helpers for this file ----------------

const bodyText = async (page) => (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ');
const usOnly3 = (what) => test.skip(envKey !== 'us3', `US3 only: ${what}`);
// Name of the Run-as employee, for notes only (no test here needs the name itself).
const EMP_LABEL = () => employeeFact('NAME') || 'the Run-as employee';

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
  await new DashboardPage(page).waitUntilLoaded().catch(() => {});
}

async function sidebarTree(page) {
  const nav = page.locator('nav, aside').first();
  for (const b of await nav.getByRole('button').all()) if ((await b.getAttribute('aria-expanded').catch(() => null)) === 'false') await b.click().catch(() => {});
  await page.waitForTimeout(800);
  return (await nav.innerText()).split('\n').map((s) => s.trim()).filter(Boolean);
}

async function blocked(page, route) {
  await page.goto(route, { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
  return !page.url().toLowerCase().includes(route.toLowerCase()) || await page.getByText(/denied|not authori|Oops|permission|doesn't exist|404/i).count() > 0;
}

/** Leave Balance table as "type: balance" text of the signed-in user. */
async function balances(page) {
  await page.goto('/app/leave/leavebalance', { waitUntil: 'domcontentloaded' });
  await waitOrGiveUp(page.locator('tbody tr').first(), 60_000);
  return (await tableRows(page)).join(' | ');
}

const firstOfNextMonth = () => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + 1, 1); };

test.describe('E2E › Settings and Time Machine', () => {
  test.slow();

  // ---------------- SET-P-01 Integration ----------------

  test('E2E-SET-001 Settings menu presence and address @e2e @settings @prod-safe', async ({ page }) => {
    expected('Record menu presence (absent in the reference organisation on 3.10.3; absent on US13 / PROD; OI-076) and whether the page opens by address.');
    await signIn(page, 'qaAdmin');
    // 1. Settings › Integration in the menu
    const tree = await sidebarTree(page);
    const inMenu = tree.includes('Settings') || tree.includes('Integration');
    // 2. Typed address
    const opens = !(await blocked(page, '/app/settings/integration'));
    actual(`${env.name}: Settings › Integration in the menu ${inMenu}; /app/settings/integration opens ${opens} (OI-076).`);
    if (envKey !== 'us3') expect(inMenu, 'absent on US13 / Production').toBe(false);
    expect(typeof opens).toBe('boolean');
  });

  test('E2E-SET-002 Integration page content @e2e @settings', async ({ page }) => {
    usOnly3('Settings › Integration exists on US3 only.');
    expected('Title with ⓘ "Manage webhook integrations and third-party connectors"; "Connect your favorite apps and services…"; single card Connect Website "Connect your website to enable integration." with Connect.');
    await signIn(page, 'qaAdmin');
    // 1. Title, ⓘ, intro, card
    await openMenu(page, 'Settings', 'Integration', '/app/settings/integration');
    test.skip(!page.url().includes('/settings/integration'), 'Page not reachable (menu or address) on this organisation — see E2E-SET-001.');
    await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) svg.lucide-info, :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) [aria-label*="info" i]').first().hover().catch(() => {});
    await page.waitForTimeout(800);
    const help = (await page.locator('[role=tooltip]').first().innerText().catch(() => '')).trim();
    const text = await bodyText(page);
    const connects = await page.getByRole('button', { name: /^Connect$/i }).count();
    actual(`Help "${help}"; intro ${/Connect your favorite apps and services/i.test(text)}; Connect Website card ${/Connect Website/.test(text)}; Connect buttons ${connects}.`);
    expect(help).toMatch(/Manage webhook integrations and third-party connectors/i);
    expect(text).toMatch(/Connect your favorite apps and services/i);
    expect(text).toMatch(/Connect Website/);
    expect(text).toMatch(/Connect your website to enable integration\./);
    expect(connects).toBe(1);
  });

  test('E2E-SET-003 Connect Website flow @e2e @settings', async ({ page }) => {
    usOnly3('Settings › Integration exists on US3 only.');
    needsYes('E2E-SET-003', 'organisation-wide integration setting');
    expected('Flow recorded; organisation website connection only in QA Auto organisation.');
    await signIn(page, 'qaAdmin');
    await openMenu(page, 'Settings', 'Integration', '/app/settings/integration');
    // 1. Connect
    const popup = page.context().waitForEvent('page', { timeout: 10_000 }).catch(() => null);
    await page.getByRole('button', { name: /^Connect$/i }).click();
    const external = await popup;
    await pause(page, 3000);
    // 2. Record each step / field / message (OI-070)
    const dlg = page.locator('[role=dialog]').last();
    const fields = await dlg.locator('label, input, button').evaluateAll((els) => els.map((e) => e.innerText || e.placeholder || e.getAttribute('aria-label') || '').map((s) => s.trim()).filter(Boolean)).catch(() => []);
    // 3. Stop before any external authorisation
    if (external) await external.close();
    await page.keyboard.press('Escape').catch(() => {});
    actual(`Connect opened ${external ? `an external page (${new URL(external.url()).host}) — closed before authorising` : 'in the app'}; fields / buttons: ${fields.join(', ') || 'none'} (OI-070).`);
    expect(external || fields.length).toBeTruthy();
  });

  // ---------------- SET-P-02 Time Machine ----------------

  test('E2E-SET-004 Time Machine page (switch not touched) @e2e @settings', async ({ page }) => {
    usOnly3('Time Machine exists on US3 only.');
    expected('/app/timeMachine; title Time Machine; ⓘ tooltip; switch OFF labelled Click to Time Travel; no top bar. Intended help describes moving the leave-calculation date forward (E2-A09); currently "View historical snapshots of employee data at any point in time". Typed address renders the page (blank on 3.9.4).');
    await signIn(page, 'admin');
    // 1. Sidebar › Time Machine
    await openTimeMachine(page);
    const path = new URL(page.url()).pathname;
    // 2. Page and ⓘ
    const sw = page.getByRole('switch').first();
    const state = await sw.getAttribute('aria-checked');
    await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) svg.lucide-info, :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) [aria-label*="info" i]').first().hover().catch(() => {});
    await page.waitForTimeout(800);
    const help = (await page.locator('[role=tooltip]').first().innerText().catch(() => '')).trim();
    const topBar = await page.locator('[aria-label*="otification" i], svg.lucide-bell').count();
    // 3. Typed address in a new tab
    const tab = await page.context().newPage();
    await tab.goto('/app/timeMachine', { waitUntil: 'domcontentloaded' });
    const typed = await tab.getByText(/Click to Time Travel/i).first().isVisible({ timeout: 60_000 }).catch(() => false);
    await tab.close();
    actual(`Address ${path}; switch aria-checked ${state}; help "${help}"; top-bar controls ${topBar}; typed address renders ${typed}.`);
    expect(path).toBe('/app/timeMachine');
    expect(state).toBe('false');
    expect(topBar).toBe(0);
    expect(typed).toBe(true);
    if (/View historical snapshots/i.test(help)) failureType('Known defect', 'E2-A09 Time Machine help text describes snapshots, not moving the leave-calculation date');
    expect(help).toMatch(/leave/i);
  });

  test('E2E-SET-005 Switch ON shows Travel to; empty date @e2e @settings @negative', async ({ page }) => {
    usOnly3('Time Machine exists on US3 only.');
    needsYes('E2E-SET-005', 'Time Machine (switch may commit — OI-087)');
    expected('Travel to* appears with calendar (years 2014 … current year; later months via arrows; future days selectable); default recorded (OI-088); empty date refused (record message, OI-087).');
    await signIn(page, 'admin');
    await openTimeMachine(page);
    // 1. Switch ON
    await page.getByRole('switch').first().click();
    const travelTo = await page.getByText(/Travel to\s*\*/i).first().isVisible({ timeout: 10_000 }).catch(() => false);
    // 2. Picker: years, months, future days; default
    const opener = page.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}|Travel to/i }).first();
    const def = (await opener.innerText().catch(() => '')).trim();
    await opener.click();
    await page.waitForTimeout(800);
    const years = (await page.locator('[role=dialog] select option, [role=listbox] [role=option]').allInnerTexts()).filter((y) => /^\d{4}$/.test(y.trim()));
    const futureDays = await page.locator('[role=gridcell] button:not([disabled])').count();
    await page.keyboard.press('Escape');
    // 3. Clear the date; Click to Time Travel
    await opener.locator('xpath=following::*[contains(@aria-label,"lear") or contains(@class,"lucide-x")][1]').click().catch(() => {});
    const mark = await startToasts(page);
    await page.getByText(/Click to Time Travel/i).first().click();
    const msg = await toastTexts(page, mark, 60_000, /Suc+ess|error|required|select/i);
    if (/Suc+ess/i.test(msg)) {
      logCleanup('E2E-SET-005: empty-date commit returned success — switching Time Machine OFF.');
      await stopTravel(page).catch(() => logCleanup('E2E-SET-005: switch Time Machine OFF by hand.'));
    }
    actual(`Travel to* shown ${travelTo}; default "${def}" (OI-088); years ${years[0] || '?'} … ${years[years.length - 1] || '?'}; selectable days ${futureDays}; empty-date commit "${msg || 'none'}" (OI-087).`);
    expect(travelTo).toBe(true);
    expect(futureDays).toBeGreaterThan(0);
    expect(msg).not.toMatch(/Suc+ess/i);
  });

  test('E2E-SET-006 Forward travel posts credits in every organisation @e2e @settings', async ({ page, browser }) => {
    usOnly3('Time Machine exists on US3 only.');
    needsYes('E2E-SET-006', 'Time Machine (environment-wide)');
    test.setTimeout(100 * 60_000);
    expected('Message SET-MSG-002 after ~25–37 s, no progress indicator (intended "Success"; currently "Sucess", OI-089). Credits due up to the date appear in both organisations (SET-BR-001, SET-BR-007); still present at 60 min; Ledger Current Date and CheckIn date stay real (SET-BR-004).');
    // Balances before (your organisation / the Run-as employee and the QA Auto organisation)
    await signIn(page, 'employee');
    const empBefore = await balances(page);
    const qaCtx = await browser.newContext({ baseURL: env.baseUrl });
    const qa = await qaCtx.newPage();
    try {
      await signIn(qa, 'qaAdmin');
      const qaBefore = await balances(qa);
      await signIn(page, 'admin');
      // 1–2. Switch ON; Travel to = first day of next month; time the message
      const t0 = Date.now();
      await withTravel(page, firstOfNextMonth(), async (msg) => {
        const seconds = Math.round((Date.now() - t0) / 1000);
        // 3. Leave Balance at +8, +15, +60 min in both organisations
        const reads = [];
        for (const mark of [8, 15, 60]) {
          const wait = t0 + mark * 60_000 - Date.now();
          if (wait > 0) await page.waitForTimeout(wait);
          await signIn(page, 'employee');
          reads.push({ mark, emp: await balances(page), qa: await balances(qa) });
        }
        // 4. Leave Ledger Current Date and CheckIn date line
        await page.goto('/app/attendance/checkin', { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
        const today = new Date();
        const checkInReal = (await bodyText(page)).includes(String(today.getDate())) && !(await bodyText(page)).includes(firstOfNextMonth().toDateString());
        actual(`Message "${msg || 'none'}" after ~${seconds}s; ${orgName()} balances changed at ${reads.filter((r) => r.emp !== empBefore).map((r) => `+${r.mark}`).join(', ') || 'never'}; QA Auto changed at ${reads.filter((r) => r.qa !== qaBefore).map((r) => `+${r.mark}`).join(', ') || 'never'}; CheckIn date real ${checkInReal}.`);
        if (/Sucess/.test(msg)) failureType('Known defect', 'OI-089 message spelled "Sucess"');
        expect(msg).toMatch(/Suc+ess/i);
        expect(reads[2].emp).not.toBe(empBefore);
        expect(reads[2].qa).not.toBe(qaBefore);
        expect(checkInReal).toBe(true);
        expect(msg).toMatch(/Success/);
      });
    } finally { await qaCtx.close(); }
  });

  test('E2E-SET-007 Page loads OFF while a travel is active @e2e @settings', async ({ page }) => {
    usOnly3('Time Machine exists on US3 only.');
    test.skip(!process.env.E2E_TRAVEL_ACTIVE, 'Test data: runs only while an approved travel is active (E2E_TRAVEL_ACTIVE=1, set by the tester during E2E-SET-006).');
    expected('Switch shows OFF; no indication of an active travel or date (SET-BR-006).');
    await signIn(page, 'admin');
    // 1. Leave and reopen Time Machine
    await openTimeMachine(page);
    await page.goto('/app/dashboard', { waitUntil: 'domcontentloaded' });
    await new DashboardPage(page).waitUntilLoaded();
    await openTimeMachine(page);
    const state = await page.getByRole('switch').first().getAttribute('aria-checked');
    const dateShown = (await bodyText(page)).match(/\d{2}\/\d{2}\/\d{4}|travel(l)?ing|active/i);
    actual(`Switch aria-checked ${state}; travel indication "${dateShown ? dateShown[0] : 'none'}".`);
    expect(state).toBe('false');
    expect(dateShown).toBeNull();
  });

  test('E2E-SET-008 Earlier date needs OFF first @e2e @settings @negative', async ({ page }) => {
    usOnly3('Time Machine exists on US3 only.');
    needsYes('E2E-SET-008', 'Time Machine');
    expected('Intended: earlier date reached only after OFF (SET-BR-002); record result of step 1.');
    await signIn(page, 'admin');
    const d2 = addDays(firstOfNextMonth(), 14);
    const d1 = firstOfNextMonth();
    try {
      // Travel active to D2
      const m0 = await travelTo(page, d2);
      // 1. Switch ON, Travel to D1 < D2; commit
      const m1 = await travelTo(page, d1);
      // 3. Switch OFF; commit; then travel to D1
      const off = await stopTravel(page);
      const m3 = await travelTo(page, d1);
      actual(`Travel to D2 ${d2.toDateString()}: "${m0 || 'none'}"; D1 ${d1.toDateString()} while active: "${m1 || 'none'}" (record); OFF "${off || 'none'}"; D1 after OFF "${m3 || 'none'}".`);
      expect(m0).toMatch(/Suc+ess/i);
      expect(m3).toMatch(/Suc+ess/i);
    } finally {
      await stopTravel(page).catch(() => logCleanup('E2E-SET-008: switch Time Machine OFF by hand.'));
    }
  });

  test('E2E-SET-009 Stopping travel keeps posted credits and applications @e2e @settings', async ({ page }) => {
    usOnly3('Time Machine exists on US3 only.');
    needsYes('E2E-SET-009', 'Time Machine');
    expected('SET-MSG-002; credits remain (SET-BR-003, DEP-266); leave stays on its travelled-to dates (LEV-BR-594).');
    await signIn(page, 'admin');
    const target = firstOfNextMonth();
    let during = ''; let reason = '';
    await withTravel(page, target, async () => {
      // The Run-as employee applies a "QA Auto" leave during the travel
      await signIn(page, 'employee');
      during = await balances(page);
      reason = `QA Auto travel ${stamp()}`;
      let d = addDays(target, 7);
      while (!isWeekday(d)) d = addDays(d, 1);
      const apply = new ApplyLeavePage(page);
      await apply.open();
      await apply.leaveType.click(); await page.locator('[cmdk-item]').first().click();
      await apply.chooseDates(d);
      await apply.reason.fill(reason);
      await apply.submit();
      await pause(page, 4000);
      test.info().annotations.push({ type: 'Created data', description: `Leave "${reason}" by ${EMP_LABEL()} applied during travel (${orgName()})` });
      await signIn(page, 'admin');
    });
    // 1. Switch OFF (done by withTravel) — 2. Leave Balance and the QA leave
    await signIn(page, 'employee');
    const after = await balances(page);
    await page.goto('/app/leave/leavestatus', { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
    const leaveRow = (await tableRows(page)).find((r) => r.includes(reason)) || '';
    actual(`Balances during travel "${during.slice(0, 120)}"; after OFF "${after.slice(0, 120)}"; QA leave row "${leaveRow.slice(0, 120)}".`);
    expect(after).toBe(during);
    expect(leaveRow).not.toBe('');
  });

  test('E2E-SET-010 Regular run posts its own credit on the real date @e2e @settings', async ({ page }) => {
    usOnly3('Time Machine exists on US3 only.');
    needsYes('E2E-SET-010', 'Time Machine; wait for real date (midnight)');
    expected('Regular run posts its credit again (SET-BR-005) — record resulting balance vs B.');
    // Two phases: (a) travel 1–2 days ahead and OFF, note B; (b) after the real date passes, read again.
    const target = process.env.E2E_SET010_TARGET_DATE;
    const b = process.env.E2E_SET010_BALANCE;
    if (target && b && new Date() >= new Date(target)) {
      // 2. Read Leave Balance after the real date reached the travelled-to date
      await signIn(page, 'employee');
      const now = await balances(page);
      actual(`Balance B (after travel + OFF) "${b}"; now, after the real date ${target}: "${now.slice(0, 160)}" (record).`);
      expect(now).not.toBe(b);
      return;
    }
    await signIn(page, 'admin');
    const date = addDays(new Date(), 2);
    await withTravel(page, date, async () => {});
    await signIn(page, 'employee');
    const balance = await balances(page);
    test.info().annotations.push({ type: 'Manual step', description: `After ${date.toDateString()} passes, set E2E_SET010_TARGET_DATE=${date.toISOString().slice(0, 10)} and E2E_SET010_BALANCE to the balance noted here, then run this case again (phase 2).` });
    actual(`Phase 1: travelled to ${date.toDateString()} and switched OFF; balance B "${balance.slice(0, 160)}". Phase 2 waits for the real date.`);
    expect(balance).not.toBe('');
  });

  test('E2E-SET-011 Time Machine access by role and environment @e2e @settings @prod-safe', async ({ page }) => {
    expected('Not available to Employee or HR (intended, E2-A08; HR could open on 3.9.4 — record; HR = Admin for now); absent on US13 and Production.');
    const results = [];
    // 1. The Run-as employee: menu; typed address
    if (!env.isProduction) {
      await signIn(page, 'employee');
      const tree = await sidebarTree(page);
      results.push({ who: 'Employee', menu: tree.includes('Time Machine'), opens: !(await blocked(page, '/app/timeMachine')) });
    }
    // 2. HR user (needs a role change — only when the tester has given an HR login)
    if (process.env.E2E_HR_USER && process.env.E2E_HR_PASSWORD && !env.isProduction) {
      await signInWith(page, { user: process.env.E2E_HR_USER, password: process.env.E2E_HR_PASSWORD });
      const tree = await sidebarTree(page);
      results.push({ who: 'HR', menu: tree.includes('Time Machine'), opens: !(await blocked(page, '/app/timeMachine')) });
    } else test.info().annotations.push({ type: 'Note', description: 'HR part not run: no HR login (E2E_HR_USER / _PASSWORD; needs a role change with the tester\'s yes).' });
    // 3. Admin: look for the item
    await signIn(page, 'admin');
    const adminTree = await sidebarTree(page);
    results.push({ who: `Admin (${env.name})`, menu: adminTree.includes('Time Machine'), opens: null });
    actual(results.map((r) => `${r.who}: menu ${r.menu}${r.opens === null ? '' : `, typed address opens ${r.opens}`}`).join('; '));
    for (const r of results.filter((x) => x.who === 'Employee')) { expect(r.menu).toBe(false); expect(r.opens).toBe(false); }
    const hr = results.find((r) => r.who === 'HR');
    if (hr && (hr.menu || hr.opens)) failureType('Known defect', 'E2-A08 HR reaches Time Machine (record; HR = Admin for now)');
    if (hr) expect(hr.menu || hr.opens).toBe(false);
    if (envKey !== 'us3') expect(results[results.length - 1].menu).toBe(false);
  });
});
