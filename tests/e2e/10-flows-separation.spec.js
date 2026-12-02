// ------------------------------------------------------------------
// E2E — Business flows › Separation (E2E-FLOW-030…032), approved 29-Nov-2026.
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md › "Part: End-to-end business
// flows across modules" › Separation. Added, not run.
// QA Auto organisation only (qaAdmin). The QA employees "QA Auto Leaver" / "QA Auto Disabled" /
// "QA Auto Backdate" come from .env (E2E_LEAVER_NAME …) and the flows skip until they exist.
// E2E-FLOW-030 spans days: part 1 (steps 1–4) terminates with exit = today + 3; part 2 (steps 5–7)
// runs on a later run once today is after E2E_LEAVER_EXIT_DATE (YYYY-MM-DD, set by the tester).
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, needsYes, startToasts, toastTexts, tableRows, dialog, stamp, fill, choose } = require('../../utils/sanity');
const { LoginPage } = require('../../pages/LoginPage');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { AllocationPage } = require('../../pages/ShiftPages');
const { addDays, pickDate, listFormat } = require('../../utils/datePicker');
const { logCleanup } = require('../../utils/timeTravel');
const { envKey } = require('../../config/environments');
const F = require('./10-flows-helpers');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

// ---------------- helpers for this file ----------------

/** Profile › Separation › action (Terminate / Disable); fills Date of Exit when given; returns the toast. */
async function separate(page, name, action, exitDate = null) {
  await F.openEmployee(page, name, 'Separation');
  await page.getByText(new RegExp(`^\\s*${action}\\s*$`, 'i')).first().click();
  await pause(page, 1500);
  const box = dialog(page).or(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))')).first();
  const warning = (await box.innerText().catch(() => '')).replace(/\s+/g, ' ');
  if (exitDate) await pickDate(page, box.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).first(), exitDate);
  await fill(box, /Reason|Remarks|Notes/i, 'QA Auto flow').catch(() => {});
  const mark = await startToasts(page);
  await box.getByRole('button', { name: /^(Submit|Save|Update|Confirm|Yes)$/i }).last().click();
  await page.locator('[role=alertdialog], [role=dialog]').last().getByRole('button', { name: /^(Yes|Confirm)$/i }).last().click().catch(() => {});
  return { message: await toastTexts(page, mark, 30_000, /Success|moved|error|past|date/i), warning };
}

/** Which Employee Profile tabs list the name (Active / Notice Period / Disabled). */
async function tabsListing(page, name) {
  const out = [];
  for (const tab of [null, 'Notice Period', 'Disabled']) if ((await F.employeeNames(page, name, tab)).length) out.push(tab || 'Active');
  return out;
}

/** Sign-in attempt with an .env pair; returns { url, message }. */
async function tryLogin(page, prefix, what) {
  const user = F.needData(`${prefix}_USER`, `${what} login`);
  const pass = F.needData(`${prefix}_PASSWORD`, `${what} password`);
  await F.signOut(page);
  const login = new LoginPage(page);
  await login.open();
  const mark = await startToasts(page);
  await login.login(user, pass);
  const message = await toastTexts(page, mark, 20_000);
  await pause(page, 4000);
  return { url: page.url(), message };
}

/** Sets an employee enabled/disabled with the list switch; returns the toast. */
async function setEnabled(page, name, enable) {
  const list = new EmployeeListPage(page);
  await list.open();
  if (enable) await page.getByText('Disabled', { exact: true }).first().click();
  await list.searchFor(name);
  await list.entry(name).locator('xpath=ancestor::div[3]').getByRole('switch').first().click();
  const mark = await startToasts(page);
  await page.locator('[role=dialog], [role=alertdialog]').last().getByRole('button', { name: /^(Yes|Confirm|Enable|Disable|Submit)$/ }).last().click().catch(() => {});
  return toastTexts(page, mark, 30_000);
}

test.describe('E2E › Business flows › Separation', () => {
  test.slow();

  test('E2E-FLOW-030 Notice period → separation → ex-employee → access removed, data kept, every module updated @e2e @flows', async ({ page }) => {
    needsYes('E2E-FLOW-030', 'termination');
    F.longFlow(60);
    expected('H1 "Success – Employee moved to On Notice Period"; asset warning (Unverified). H2 out of Active list and count, in Notice Period; Directory still lists; licences = enabled + notice. H3 leaver applies as normal; accrual continues until exit; excluded from Apply Leave (Admin) after termination (US13 observation; US3 offered — record). H4 excluded from auto allocation after the termination date; still offered as project member; still in attendance population. H5 ex-employee at end of exit day; login refused "Login Failed — Invalid User Credentials". H6 later leave cancelled; credits stop; balance frozen; leaves retained; "Leave cannot be applied after your date of exit." H7 still in Employee reports (incl. terminated); counters −1; licences −1; Activate Employee disabled for ex-employee.');
    const leaver = F.needData('E2E_LEAVER_NAME', '"QA Auto Leaver" in the QA Auto organisation (leave balance, approved leave after exit, shift allocation after exit, project membership, asset)');
    const exitIso = F.flowEnv('E2E_LEAVER_EXIT_DATE');
    await signIn(page, 'qaAdmin');

    if (!exitIso) {
      // 1. Terminate with Date of Exit = today + 3
      const bill0 = await F.billingOverview(page);
      const exit = addDays(new Date(), 3);
      const t = await separate(page, leaver, 'Terminate', exit);
      logCleanup(`"${leaver}" terminated by E2E-FLOW-030 with exit ${exit.toDateString()} — set E2E_LEAVER_EXIT_DATE=${exit.toISOString().slice(0, 10)} for part 2`);
      F.handOver(1, `"${t.message}"; asset warning seen ${/asset/i.test(t.warning)} (Unverified — record)`);
      expect(t.message).toMatch(/Employee moved to On Notice Period/i);

      // 2. Lists, Directory, Billing
      const tabs = await tabsListing(page, leaver);
      await openMenu(page, 'Dashboard', 'Dashboard', '/app/dashboard');
      const dir = (await F.mainText(page)).includes(leaver);
      const bill = await F.billingOverview(page);
      F.handOver(2, `tabs ${tabs.join(', ')}; Directory ${dir}; licences ${bill0.licences} → ${bill.licences}`);
      expect(tabs).toEqual(['Notice Period']);
      expect(dir).toBe(true);
      expect(bill.licences).toBe(bill0.licences);

      // 3. Leaver applies before exit; Apply Leave (Admin) list
      await F.signInWith(page, 'E2E_LEAVER', 'QA Auto Leaver');
      const before = await F.applyLeave(page, { date: addDays(new Date(), 1), reason: 'QA Auto before exit' });
      await signIn(page, 'qaAdmin');
      await page.goto('/app/leave/applyleave', { waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: 'Switch to Admin View' }).click().catch(() => {});
      await page.getByText(/^Employee/).first().locator('xpath=following::*[@role="combobox"][1]').click().catch(() => {});
      const offered = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).some((o) => o.includes(leaver));
      await page.keyboard.press('Escape');
      F.handOver(3, `leaver applies: "${before.message}"; offered in Apply Leave (Admin) ${offered} (${envKey}: US13 excluded / US3 offered — record)`);
      expect(before.message).toMatch(/submitted|Success/i);

      // 4. Auto allocation exclusion (recorded from the summary), project member list, attendance population
      await openMenu(page, 'Timesheets', 'Projects', '/app/timesheets/projects');
      await page.locator('tbody tr').first().click().catch(() => {});
      await page.getByRole('button', { name: /Add Member/i }).first().click().catch(() => {});
      await dialog(page).getByRole('combobox').first().click().catch(() => {});
      const member = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).some((o) => o.includes(leaver));
      await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
      await openMenu(page, 'Attendance', "Today's Attendance", '/app/attendance/today');
      const pop = (await F.mainText(page)).includes(leaver);
      F.handOver(4, `project member option ${member}; attendance population ${pop} (auto-allocation exclusion after ${listFormat(exit)}: see Auto Allocate summary — record)`);
      expect(member).toBe(true);
      test.skip(true, `Part 1 done (H1–H4). Set E2E_LEAVER_EXIT_DATE=${exit.toISOString().slice(0, 10)} in .env and re-run after that date for H5–H7.`);
    }

    const exit = new Date(exitIso);
    test.skip(new Date() <= addDays(exit, 1), `Part 2 runs after ${exitIso} (end-of-day job of the exit day).`);
    // 5. Ex-Employees list; leaver signs in
    await openMenu(page, 'Employee Profile', 'Ex-Employee', '/app/employeeprofile/exemployee');
    const ex = (await F.mainText(page)).includes(leaver);
    const login = await tryLogin(page, 'E2E_LEAVER', 'QA Auto Leaver');
    F.handOver(5, `in Ex-Employees ${ex}; login → ${login.url} "${login.message}"`);
    expect(ex).toBe(true);
    expect(login.message).toMatch(/Invalid User Credentials/i);

    // 6. Leaves after exit, balance, apply after exit (Admin)
    await signIn(page, 'qaAdmin');
    const rows = await F.leaveRowsByStatus(page, 'Cancelled', leaver);
    const late = await F.applyLeave(page, { date: addDays(exit, 2), onBehalfOf: leaver }).catch((e) => ({ message: String(e.message).split('\n')[0] }));
    F.handOver(6, `cancelled rows after exit ${rows.length}; apply after exit "${late.message}"`);
    expect(rows.length).toBeGreaterThan(0);
    expect(late.message).toMatch(/Leave cannot be applied after your date of exit\.|not found|offered/i);

    // 7. Reports, billing, Activate options
    const rep = await F.reportText(page, 'Employee Report', '/app/reports/employeereport');
    await openMenu(page, 'Employee Profile', 'Ex-Employee', '/app/employeeprofile/exemployee');
    await page.getByText(leaver, { exact: true }).first().click().catch(() => {});
    const activate = page.getByRole('button', { name: /Activate Employee/i }).first();
    const activateDisabled = !(await activate.count()) || await activate.isDisabled().catch(() => true);
    F.handOver(7, `Employee Report lists leaver ${rep.includes(leaver)}; Activate Employee disabled ${activateDisabled}`);
    expect(rep).toContain(leaver);
    expect(activateDisabled).toBe(true);
  });

  test('E2E-FLOW-031 Disable / enable: list membership, login, attendance, leave, shifts, dashboard @e2e @flows', async ({ page }) => {
    needsYes('E2E-FLOW-031', 'disabling an employee');
    F.longFlow(40);
    expected('H1 "Employee moved to Disabled". H2 in Disabled tab; Directory still lists (intent unclear — record); out of attendance, leave and allocation lists; login refused. H3 back in every list; login works.');
    const who = F.needData('E2E_DISABLED_NAME', '"QA Auto Disabled" employee in the QA Auto organisation (with login E2E_DISABLED_USER)');
    F.needData('E2E_DISABLED_USER', 'QA Auto Disabled login');
    await signIn(page, 'qaAdmin');

    /** Membership of the employee in the consuming lists. */
    async function lists() {
      await signIn(page, 'qaAdmin');
      const tabs = await tabsListing(page, who);
      await openMenu(page, 'Dashboard', 'Dashboard', '/app/dashboard');
      const dir = (await F.mainText(page)).includes(who);
      await openMenu(page, 'Attendance', "Today's Attendance", '/app/attendance/today');
      const att = (await F.mainText(page)).includes(who);
      await page.goto('/app/leave/applyleave', { waitUntil: 'domcontentloaded' });
      await page.getByRole('button', { name: 'Switch to Admin View' }).click().catch(() => {});
      await page.getByText(/^Employee/).first().locator('xpath=following::*[@role="combobox"][1]').click().catch(() => {});
      const leave = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).some((o) => o.includes(who));
      await page.keyboard.press('Escape');
      return { tabs, dir, att, leave };
    }

    // 1. Separation › Disable
    const d = await separate(page, who, 'Disable');
    logCleanup(`"${who}" disabled by E2E-FLOW-031 — re-enabled in finally`);
    try {
      F.handOver(1, `"${d.message}"`);
      expect(d.message).toMatch(/Employee moved to Disabled/i);
      // 2. Lists and login while disabled
      const off = await lists();
      const login = await tryLogin(page, 'E2E_DISABLED', 'QA Auto Disabled');
      F.handOver(2, `${JSON.stringify(off)}; login → ${login.url} "${login.message}"`);
      expect(off.tabs).toContain('Disabled');
      expect(off.att).toBe(false);
      expect(off.leave).toBe(false);
      expect(login.url).not.toMatch(/dashboard/);
    } finally {
      await signIn(page, 'qaAdmin').catch(() => {});
      await setEnabled(page, who, true).catch(() => {});
    }
    // 3. Enabled again
    const on = await lists();
    const login = await tryLogin(page, 'E2E_DISABLED', 'QA Auto Disabled');
    F.handOver(3, `${JSON.stringify(on)}; login → ${login.url}`);
    expect(on.tabs).toContain('Active');
    expect(on.leave).toBe(true);
    expect(login.url).toMatch(/\/app\/(dashboard|completeprofile)/);
  });

  test('E2E-FLOW-032 Back-dated exit is refused (intended) — currently immediate ex-employee @e2e @flows @negative', async ({ page }) => {
    needsYes('E2E-FLOW-032', 'termination');
    F.longFlow(30);
    expected('H1 past Date of Exit refused (intended) — currently accepted and the employee becomes an ex-employee at once (E2-E-02). H2 if accepted, record leave retention and licence change.');
    const who = F.needData('E2E_BACKDATE_NAME', '"QA Auto Backdate" employee in the QA Auto organisation');
    await signIn(page, 'qaAdmin');
    const bill0 = await F.billingOverview(page);

    // 1. Terminate with a past Date of Exit
    const t = await separate(page, who, 'Terminate', addDays(new Date(), -5));
    const tabs = await tabsListing(page, who);
    await openMenu(page, 'Employee Profile', 'Ex-Employee', '/app/employeeprofile/exemployee');
    const ex = (await F.mainText(page)).includes(who);
    F.handOver(1, `"${t.message}"; tabs ${tabs.join(', ') || 'none'}; ex-employee now ${ex}`);

    // 2. Lists, leave, billing (recorded when accepted)
    const bill = await F.billingOverview(page);
    F.handOver(2, `licences ${bill0.licences} → ${bill.licences}`);
    if (ex) {
      logCleanup(`"${who}" became an ex-employee immediately by a back-dated exit (E2E-FLOW-032) — known E2-E-02`);
      failureType('Known defect', 'E2-E-02 back-dated exit accepted (immediate ex-employee) still present');
    }
    expect(ex).toBe(false);
    expect(t.message).not.toMatch(/Success/i);
  });
});
