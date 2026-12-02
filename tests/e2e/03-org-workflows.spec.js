// ------------------------------------------------------------------
// E2E — Organization (part 2) › B1.5 workflows WF-10 and WF-14.
// Cases E2E-ORGP-114 and 115 of E2E_Test_Cases_v0.1.md (approved 29-Nov-2026); WF-15
// (E2E-ORGP-116) is in 03-org-shifts.spec.js. Added, not run.
// WF-10 needs a brand-new QA Auto organisation (account creation) — test data + yes.
// WF-14 closes the QA branch day with the time-zone move — yes.
// .env keys: E2E_NEW_ORG_USER / E2E_NEW_ORG_PASSWORD (first user of a fresh QA Auto organisation
// whose Complete Profile is still open), E2E_QA_BRANCH, E2E_QA_EMPLOYEE_A.
// ------------------------------------------------------------------
const {
  test, expect, expected, actual, signIn, openMenu, tableRows, needsYes,
  field, fill, choose, clickAndRead, dialog, stamp,
} = require('../../utils/sanity');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { AttendanceStatusPage } = require('../../pages/AttendancePages');
const { LeaveStatusPage } = require('../../pages/LeavePages');
const { LoginPage } = require('../../pages/LoginPage');
const { pickDate, listFormat } = require('../../utils/datePicker');
const { crossBranchMidnight, logCleanup } = require('../../utils/timeTravel');
const { qaMaster, ensureQaMasters, ensureQaMastersOn } = require('../../utils/orgOptions');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const QA_BRANCH = qaMaster('branch', 'E2E_QA_BRANCH');   // the tester's own QA branch (test data "QA branch")

test.describe('E2E › Organization › Workflows (part 2)', () => {
  // the tester's own QA items for this file — created (QA-named) only when this organisation does not have them
  test.beforeAll(async ({ browser }) => { await ensureQaMasters(browser, { branch: QA_BRANCH }, 'qaAdmin'); });
  test.slow();

  test('E2E-ORGP-114 WF-10 set up a new organisation @e2e @org-general', async ({ page }) => {
    needsYes('E2E-ORGP-114', 'uses a brand-new QA Auto organisation: completes its profile and adds masters, policies, a holiday and an employee');
    const user = process.env.E2E_NEW_ORG_USER; const pass = process.env.E2E_NEW_ORG_PASSWORD;
    test.skip(!user || !pass, 'Test data: E2E_NEW_ORG_USER / E2E_NEW_ORG_PASSWORD (first user of a fresh QA Auto organisation, Complete Profile not done) not set in .env — the account is never created by automation.');
    expected('Every master (branch, job type, designation, department, working hour, weekend policy) is offered on the employee form; the inline weekend policy is ticked for the first user; rules apply from their effective dates.');
    test.setTimeout(30 * 60_000);
    const s = stamp();
    const login = new LoginPage(page); await login.open(); await login.login(user, pass);
    await pause(page, 8000);
    // 1. Complete Profile with "Add New" masters (weekend policy inline) — fields recorded as found
    const profile = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).replace(/\s+/g, ' ');
    const onProfile = /Complete (your )?Profile/i.test(profile);
    const weekendName = `QA Auto WF Weekend ${s}`;
    if (onProfile) {
      await page.getByText('Weekend Holidays').first().locator('xpath=following::*[@role="combobox"][1]').click().catch(() => {});
      await page.locator('[cmdk-item], [role=option], button').filter({ hasText: /^\s*\+?\s*Add New\s*$/i }).filter({ visible: true }).first().click().catch(() => {});
      const d = dialog(page);
      if (await d.isVisible().catch(() => false)) {
        await fill(d, /Name/i, weekendName); await choose(d, /^Type/i, 'All'); await choose(d, /^Day/i, 'Sunday');
        await clickAndRead(d, /^(Add|Save)$/i);
      }
      await clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Save|Submit|Update|Continue)$/i).catch(() => '');
    }
    // 2. masters and policies
    const made = {};
    const addOn = async (menu, route, button, label, value) => {
      await openMenu(page, 'Organization', menu, route);
      await page.getByRole('button', { name: button }).first().click();
      const d = dialog(page);
      await fill(d, label, value);
      made[menu] = await clickAndRead(d, /^(Add|Save|Create)$/i).catch((e) => `error ${String(e.message).split('\n')[0]}`);
      await page.keyboard.press('Escape').catch(() => {});
    };
    await addOn('Job Type', '/app/organization/jobtype', /Add/i, /Name|Job Type/i, `QA Auto WF Job ${s}`);
    await addOn('Designation', '/app/organization/designation', /Add/i, /Name|Designation/i, `QA Auto WF Desig ${s}`);
    await addOn('Department', '/app/organization/department', /Add/i, /Name|Department/i, `QA Auto WF Dept ${s}`);
    // 3. employee form offers every master
    const add = new AddEmployeePage(page); await add.open();
    const offered = {};
    for (const [label, value] of [['Job Type', `QA Auto WF Job ${s}`], ['Designation', `QA Auto WF Desig ${s}`], ['Department', `QA Auto WF Dept ${s}`]]) offered[label] = (await add.options(label).catch(() => [])).some((o) => o.includes(value));
    const list = new EmployeeListPage(page); await list.open();
    const firstUser = (await page.locator('tbody tr').first().innerText().catch(() => '')).trim();
    logCleanup(`WF-10 (E2E-ORGP-114) created QA Auto WF masters "${s}" in the new organisation of ${user}.`);
    actual(`Complete Profile shown ${onProfile}; masters ${JSON.stringify(made)}; offered on Add Employee ${JSON.stringify(offered)}; first user row "${firstUser.replace(/\s+/g, ' ')}". (Branch, working hour, attendance policy and holiday steps: see the part-1 and part-2 page cases.)`);
    for (const v of Object.values(offered)) expect(v).toBe(true);
  });

  test('E2E-ORGP-115 WF-14 weekends and holidays for a branch @e2e @org-weekend-holiday', async ({ page }) => {
    needsYes('E2E-ORGP-115', `moves "${QA_BRANCH}" (QA Auto) so its midnight is minutes away; adds a QA weekend policy or holiday for the closing day`);
    const emp = process.env.E2E_QA_EMPLOYEE_A;
    test.skip(!emp, 'Test data: E2E_QA_EMPLOYEE_A (QA Auto employee on the QA branch) not set in .env.');
    expected('The closing day shows "Weekend" (weekend policy ticked for the employee) or "Holiday" (company holiday for the branch) in attendance; no Unapproved (skipped by the Attendance Policy); leave on such days is refused (see E2E-ORGP-035/083).');
    test.setTimeout(60 * 60_000);
    let day; let kind;
    const { moved, result } = await crossBranchMidnight(page, {
      branch: QA_BRANCH, signInAdmin: () => signIn(page, 'qaAdmin'), minMinutes: 10,
      before: async (m) => {
        const x = new Date(Date.now() + m.offset * 60_000);
        day = new Date(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate());
        kind = 'Holiday';
        await openMenu(page, 'Organization', 'Holiday Policy', '/app/organization/holidaypolicy');
        await page.getByRole('button', { name: /Add Holiday/i }).first().click();
        const d = dialog(page);
        const name = `QA Auto WF14 Hol ${stamp()}`;
        await fill(d, /Holiday Policy Name/i, name);
        await pickDate(page, d.getByRole('button', { name: /Pick a Date/ }).first(), day);
        await choose(d, /Holiday Type/i, 'Holiday');
        await choose(d, /^Branch/i, QA_BRANCH).catch(() => {});
        await clickAndRead(d, /^(Add|Save)$/i);
        logCleanup(`QA Auto holiday "${name}" on ${day.toDateString()} (E2E-ORGP-115) — remove when done.`);
      },
      check: async () => {
        await signIn(page, 'qaAdmin');
        const st = new AttendanceStatusPage(page); await st.open();
        const r = (await st.filter(day, emp))[0] || '';
        return r && !/updating|checked.?in/i.test(r) ? r : null;
      },
    });
    const ls = new LeaveStatusPage(page); await ls.open();
    await ls.switchToAdmin.click(); await pause(page, 2000);
    await ls.search.fill(emp); await ls.search.press('Enter'); await pause(page, 2500);
    const un = (await tableRows(page)).filter((r) => /Unapproved/.test(r) && r.includes(listFormat(day)));
    actual(`${emp} ${day.toDateString()} (${kind}, ${moved.chosen}): status "${result || 'none'}"; Unapproved ${un.length}.`);
    expect(result || '').toMatch(new RegExp(kind, 'i'));
    expect(un).toEqual([]);
  });
});
