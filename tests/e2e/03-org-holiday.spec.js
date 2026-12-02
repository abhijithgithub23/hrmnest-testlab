// ------------------------------------------------------------------
// E2E — Organization (part 2) › Holiday Policy (ORG-P-12, -T1, -T2, -M1 … -M4).
// Cases E2E-ORGP-075 … 094 of E2E_Test_Cases_v0.1.md (approved 29-Nov-2026).
// Reference: UserManual/Manual/B01_Organization_Setup.md (line 1960 onwards). Added, not run.
//
// Holiday writes only in the QA Auto organisation ('qaAdmin'), "QA Auto …" names on the QA branch
// (E2E_QA_BRANCH, default your QA branch), dates far ahead unless the case needs this month.
// Leave / attendance / shift effects in your organisation (the Run-as employee) read QA holidays given in .env.
// .env keys: E2E_QA_BRANCH, E2E_QA_BRANCH_2 (second QA Auto branch), E2E_COMPANY_HOLIDAY_DATE
// (YYYY-MM-DD of a company holiday on the Run-as employee's branch), E2E_QA_SHIFT_OWN_ORG, E2E_OPTIONAL_HOLIDAY_DATE,
// E2E_HALF_DAY_ON_HOLIDAY_DATE, E2E_OTHER_BRANCH_USER / _PASSWORD, E2E_DEDUCTIBLE_LEAVE_TYPE,
// E2E_EMPTY_ORG_USER / E2E_EMPTY_ORG_PASSWORD.
// ------------------------------------------------------------------
const {
  test, expect, expected, actual, failureType, signIn, openMenu, tableHeaders, tableRows, redFields,
  needsYes, field, fill, choose, clickAndRead, startToasts, toastTexts, dialog, stamp,
} = require('../../utils/sanity');
const { ApplyLeavePage } = require('../../pages/LeavePages');
const { AttendanceStatusPage } = require('../../pages/AttendancePages');
const { ShiftListPage, AllocationPage, ShiftCalendarPage } = require('../../pages/ShiftPages');
const { LoginPage } = require('../../pages/LoginPage');
const { pickDate, addDays } = require('../../utils/datePicker');
const { hasAccount, employeeFact, needEmployee, envKey } = require('../../config/environments');
const { withTravel, logCleanup } = require('../../utils/timeTravel');
const { HolidayPolicyPage } = require('../../pages/OrganizationPolicyPages');
const { qaMaster, ensureQaMasters, ensureQaMastersOn } = require('../../utils/orgOptions');
const { pause, waitOrGiveUp } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)

const ROUTE = '/app/organization/holidaypolicy';
const QA_BRANCH = qaMaster('branch', 'E2E_QA_BRANCH');   // the tester's own QA branch (test data "QA branch")
const QA_BRANCH_2 = process.env.E2E_QA_BRANCH_2 || '';
/** The Run-as employee's name; skips the test as test data when not set. */
const NAME = () => needEmployee('NAME', 'holiday effects are read on the Run-as employee');
/** The Run-as employee's name for notes only (no skip). */
const WHO = () => employeeFact('NAME') || 'the Run-as employee';
let LEAVE = process.env.E2E_LEAVE_TYPE || '';   // else the organisation's own leave type (2-Dec-2026: never a fixed name)
useTenantLeaveTypes(test, 1, ([t]) => { if (!LEAVE) LEAVE = t; });
const isoDate = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
/** "Fri Nov 13 2026" as the list shows dates. */
const listDate = (d) => d.toDateString();

// ---------------- helpers (only for this file) ----------------

const readWho = () => (hasAccount('QAADMIN') ? 'qaAdmin' : 'admin');

async function openHoliday(page, who = readWho()) {
  await signIn(page, who);
  const hol = new HolidayPolicyPage(page);
  await hol.open();
  await waitOrGiveUp(hol.addButton, 120_000);
  await pause(page, 1500);
}

async function openTab(page, name) {
  await new HolidayPolicyPage(page).openTab(name);
}

async function openAdd(page) {
  await new HolidayPolicyPage(page).addButton.click();
  const d = dialog(page);
  await expect(d).toBeVisible({ timeout: 60_000 });
  return d;
}

/** Adds a holiday; returns the message. branches: list of names or ['All']. */
async function addHoliday(page, { name, date, type = 'Holiday', branches = [QA_BRANCH] }) {
  const hol = new HolidayPolicyPage(page);
  const d = await openAdd(page);
  await fill(d, /Holiday Policy Name/i, name);
  await pickDate(page, hol.datePicker(d), date);
  await choose(d, /Holiday Type/i, type);
  for (const b of branches) await choose(d, /^Branch/i, b).catch(() => {});
  const msg = await clickAndRead(d, /^(Add|Save)$/i);
  await pause(page, 1500);
  if (await d.isVisible().catch(() => false)) await hol.cancelButton(d).click().catch(() => page.keyboard.press('Escape'));
  if (/Success/i.test(msg)) test.info().annotations.push({ type: 'Created data', description: `Holiday "${name}" ${type} on ${date.toDateString()} (${branches.join(', ')}, QA Auto)` });
  return msg;
}

/** All rows of the current tab (every page). */
async function allRows(page) {
  const out = [];
  const hol = new HolidayPolicyPage(page);
  for (let p = 1; p <= 20; p++) {
    out.push(...(await tableRows(page)).filter((r) => !/No data/i.test(r)));
    const info = await hol.pager.innerText().catch(() => '');
    const m = info.match(/(\d+) to (\d+) of (\d+)/);
    if (!m || Number(m[2]) >= Number(m[3])) break;
    await hol.nextPageButton.click().catch(() => {});
    await page.waitForTimeout(1500);
  }
  return out;
}

const rowLoc = (page, name) => new HolidayPolicyPage(page).row(name);

/** Clicks the pencil (first) or trash (last) icon of a row after scrolling right. */
async function rowIcon(page, name, which = 'first') {
  await new HolidayPolicyPage(page).rowIcon(name, which);
}

/** Dashboard "Holidays This Month" number for the signed-in user. */
async function holidaysThisMonth(page) {
  await page.goto('/app/dashboard', { waitUntil: 'domcontentloaded' }); await pause(page, 6000);
  const t = (await page.getByText(/Holidays This Month/i).first().locator('xpath=..').innerText().catch(() => '')).replace(/\s+/g, ' ');
  return Number((t.match(/(\d+)/) || [0, NaN])[1]);
}

/** A date in this month at least 2 days ahead (or null at the month end). */
function laterThisMonth(offset = 2) {
  const d = addDays(new Date(), offset);
  return d.getMonth() === new Date().getMonth() ? d : null;
}

test.describe('E2E › Organization › Holiday Policy', () => {
  // the tester's own QA items for this file — created (QA-named) only when this organisation does not have them
  test.beforeAll(async ({ browser }) => { await ensureQaMasters(browser, { branch: QA_BRANCH }, 'admin'); });
  test.slow();

  // ======================= ORG-P-12 Holiday Policy =======================

  test('E2E-ORGP-075 Holiday Policy page, tabs, columns, row actions @e2e @org-weekend-holiday @prod-safe', async ({ page }) => {
    expected('Route /app/organization/holidaypolicy; help "Configure holiday schedules and assign them to specific branches"; tabs Company Holidays, Optional Holidays; Add Holiday; filter funnel; Name with date appended, Date "Day Mon DD YYYY", Branches (View Branches); pencil above trash after scrolling right; pager works.');
    await openHoliday(page);
    const hol = new HolidayPolicyPage(page);
    const url = page.url();
    await hol.helpIcon(/^Holiday Policy$/).hover().catch(() => {});
    const help = await hol.helpText('Configure holiday schedules and assign them to specific branches').isVisible({ timeout: 5000 }).catch(() => false);
    const tabs = await hol.tabTitles.allInnerTexts();
    const headers = await tableHeaders(page);
    const rows = await tableRows(page);
    test.skip(!rows.filter((r) => !/No data/i.test(r)).length, 'Test data: no company holiday in this organisation.');
    const names = async () => hol.firstColumnCells.allInnerTexts();
    await hol.header('Name').click(); await pause(page, 1200);
    const asc = await names();
    await hol.header('Name').click(); await pause(page, 1200);
    const desc = await names();
    const cell = hol.lastCell(hol.rows.first());
    await cell.scrollIntoViewIfNeeded().catch(() => {});
    const icons = await cell.locator('button, svg').evaluateAll((e) => e.map((x) => x.getBoundingClientRect().top));
    const pager = await hol.pager.innerText().catch(() => '');
    actual(`URL ${url}; help ${help}; tabs ${tabs.join(', ')}; columns ${headers.join(' | ')}; first rows ${rows.slice(0, 2).join(' || ')}; asc ${asc.slice(0, 2)} desc ${desc.slice(0, 2)}; icon tops ${icons.join(', ')}; pager "${pager}".`);
    expect(url).toContain(ROUTE);
    expect(help).toBe(true);
    expect(tabs).toEqual(expect.arrayContaining(['Company Holidays', 'Optional Holidays']));
    for (const h of ['Name', 'Date', 'Branches']) expect(headers.join('|')).toContain(h);
    expect(rows[0]).toMatch(/\((Sun|Mon|Tue|Wed|Thu|Fri|Sat) \w{3} \d{2} \d{4}\)/);
    expect(rows[0]).toMatch(/(Sun|Mon|Tue|Wed|Thu|Fri|Sat) \w{3} \d{2} \d{4}/);
    expect(rows[0]).toMatch(/View Branches/i);
    if (asc.length > 1) expect(asc).not.toEqual(desc);
    expect(icons.length).toBeGreaterThanOrEqual(2);
    expect(icons[0], 'pencil above trash').toBeLessThan(icons[icons.length - 1]);
    expect(pager).toMatch(/\d+ to \d+ of \d+/);
  });

  test('E2E-ORGP-076 Branch filter @e2e @org-weekend-holiday @prod-safe', async ({ page }) => {
    expected('Funnel › Branch = QA branch › Apply: only that branch\'s holidays on the tab; switching tab keeps the filter; clearing restores all.');
    await openHoliday(page);
    const hol = new HolidayPolicyPage(page);
    const all = (await tableRows(page)).length;
    await hol.filterButton.click();
    await page.waitForTimeout(800);
    const panel = hol.filterPanel;
    await choose(panel, /Branch/i, QA_BRANCH).catch(() => {});
    await hol.applyButton(panel).click().catch(() => {});
    await pause(page, 2500);
    const filtered = await tableRows(page);
    let branchesOfFirst = '';
    if (filtered.length && !/No data/i.test(filtered[0])) {
      await hol.viewBranches(hol.rows.first()).click();
      branchesOfFirst = (await dialog(page).innerText().catch(() => '')).replace(/\s+/g, ' ');
      await page.keyboard.press('Escape');
    }
    await openTab(page, 'Optional Holidays');
    const optFiltered = (await tableRows(page)).length;
    await openTab(page, 'Company Holidays');
    await hol.clearButton.click().catch(async () => { await page.reload(); await pause(page, 4000); });
    await pause(page, 2500);
    const cleared = (await tableRows(page)).length;
    actual(`Rows all ${all}, filtered ${filtered.length} (first row branches "${branchesOfFirst}"), optional tab ${optFiltered}, cleared ${cleared}.`);
    expect(filtered.length).toBeLessThanOrEqual(all);
    if (branchesOfFirst) expect(branchesOfFirst).toContain(QA_BRANCH);
    expect(cleared).toBe(all);
  });

  test('E2E-ORGP-077 Empty tab @e2e @org-weekend-holiday', async ({ page }) => {
    expected('Optional Holidays tab shows "No data found!" when the organisation has no optional holidays.');
    const user = process.env.E2E_EMPTY_ORG_USER; const pass = process.env.E2E_EMPTY_ORG_PASSWORD;
    const hol = new HolidayPolicyPage(page);
    if (user && pass) { const l = new LoginPage(page); await l.open(); await l.login(user, pass); await pause(page, 6000); await hol.open(); } else await openHoliday(page, 'qaAdmin');
    await openTab(page, 'Optional Holidays');
    const rows = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    test.skip(rows.length > 0, 'Test data: the organisation has optional holidays; set E2E_EMPTY_ORG_USER / E2E_EMPTY_ORG_PASSWORD.');
    const shown = await hol.noDataMessage.isVisible({ timeout: 30_000 }).catch(() => false);
    actual(`"No data found!" on Optional Holidays ${shown}.`);
    expect(shown).toBe(true);
  });

  test('E2E-ORGP-078 Holiday Type decides the tab @e2e @org-weekend-holiday @prod-safe', async ({ page }) => {
    const co = process.env.E2E_QA_COMPANY_HOLIDAY; const op = process.env.E2E_QA_OPTIONAL_HOLIDAY;
    test.skip(!co || !op, 'Test data: E2E_QA_COMPANY_HOLIDAY / E2E_QA_OPTIONAL_HOLIDAY (names of one QA Holiday and one QA Optional Holiday) not set in .env.');
    expected('The Holiday is on Company Holidays only, the Optional Holiday on Optional Holidays only; both tabs have the same columns (Name, Date, Branches) and row actions.');
    await openHoliday(page);
    const cRows = await allRows(page); const cHead = await tableHeaders(page);
    await openTab(page, 'Optional Holidays');
    const oRows = await allRows(page); const oHead = await tableHeaders(page);
    actual(`Company: ${co} ${cRows.some((r) => r.includes(co))}, ${op} ${cRows.some((r) => r.includes(op))}; Optional: ${co} ${oRows.some((r) => r.includes(co))}, ${op} ${oRows.some((r) => r.includes(op))}. Headers ${cHead.join('|')} vs ${oHead.join('|')}.`);
    expect(cRows.some((r) => r.includes(co))).toBe(true);
    expect(cRows.some((r) => r.includes(op))).toBe(false);
    expect(oRows.some((r) => r.includes(op))).toBe(true);
    expect(oRows.some((r) => r.includes(co))).toBe(false);
    expect(oHead).toEqual(cHead);
  });

  test('E2E-ORGP-079 Dashboard "Holidays This Month" @e2e @org-weekend-holiday @prod-safe', async ({ page }) => {
    expected('Dashboard "Holidays This Month" counts the company holidays of the viewer\'s branch this month only; optional holidays not counted; a user of another branch does not count them.');
    const D = laterThisMonth(2);
    test.skip(!D, 'Timing: too close to the month end for a holiday later this month.');
    const prod = envKey === 'production';
    await signIn(page, readWho());
    const before = await holidaysThisMonth(page);
    let added = { co: '', op: '' };
    if (!prod) {
      await openHoliday(page, 'qaAdmin');
      const s = stamp();
      added = { co: await addHoliday(page, { name: `QA Auto Dash ${s}`, date: D }), op: await addHoliday(page, { name: `QA Auto DashOpt ${s}`, date: addDays(D, 0), type: 'Optional Holiday' }) };
      logCleanup(`QA Auto holidays "QA Auto Dash ${s}" / "QA Auto DashOpt ${s}" on ${D.toDateString()} (E2E-ORGP-079) — remove when done.`);
    }
    const after = await holidaysThisMonth(page);
    let other = null;
    const ou = process.env.E2E_OTHER_BRANCH_USER; const op = process.env.E2E_OTHER_BRANCH_PASSWORD;
    if (ou && op) { const l = new LoginPage(page); await page.evaluate(() => localStorage.clear()).catch(() => {}); await page.context().clearCookies(); await l.open(); await l.login(ou, op); await pause(page, 6000); other = await holidaysThisMonth(page); }
    actual(`Holidays This Month before ${before}, after adding company + optional on ${D.toDateString()} ("${added.co}" / "${added.op}") ${after}; other-branch user ${other ?? 'not checked (E2E_OTHER_BRANCH_USER)'}.`);
    if (!prod) expect(after - before, 'company +1, optional not counted').toBe(1);
    else expect(Number.isNaN(before)).toBe(false);
  });

  test('E2E-ORGP-080 Attendance shows "Holiday", overrides half-day leave label @e2e @org-weekend-holiday', async ({ page }) => {
    const day = process.env.E2E_HALF_DAY_ON_HOLIDAY_DATE;
    test.skip(!day, 'Test data: E2E_HALF_DAY_ON_HOLIDAY_DATE (YYYY-MM-DD: company holiday on the Run-as employee\'s branch where they have an approved half-day leave created before the holiday) not set in .env.');
    expected('Attendance Status for D shows "Holiday", not the half-day leave label.');
    await signIn(page, 'admin');
    const st = new AttendanceStatusPage(page); await st.open();
    const row = (await st.filter(isoDate(day), NAME()))[0] || '';
    actual(`${NAME()} on ${isoDate(day).toDateString()}: "${row}".`);
    expect(row).toMatch(/Holiday/i);
    expect(row).not.toMatch(/Half/i);
  });

  test('E2E-ORGP-081 Leave Calendar marks company holidays @e2e @org-weekend-holiday @prod-safe', async ({ page }) => {
    const day = (process.env.E2E_COMPANY_HOLIDAY_DATE || process.env.E2E_REVATHY_HOLIDAY_DATE);   // old key name still read (renamed 2-Dec-2026)
    test.skip(!day, 'Test data: E2E_COMPANY_HOLIDAY_DATE (YYYY-MM-DD of a company holiday on the Run-as employee\'s branch) not set in .env.');
    expected('Intended: the company holiday is marked on the Leave Calendar; currently not marked (differs from intended).');
    const D = isoDate(day);
    await signIn(page, 'admin');
    await openMenu(page, 'Leave', 'Leave Calendar', '/app/leave/leavecalendar');
    await pause(page, 4000);
    const title = `${D.toLocaleString('en-US', { month: 'long' })} ${D.getFullYear()}`;
    for (let i = 0; i < 12 && !(await page.getByText(title, { exact: true }).count()); i++) { await page.getByRole('button', { name: /Next/i }).first().click().catch(() => {}); await page.waitForTimeout(2000); }
    const marks = await page.getByText(/Holiday/i).count();
    actual(`${title}: "Holiday" markers ${marks}.`);
    if (!marks) failureType('Known defect', 'Leave Calendar does not mark company holidays (ORG-BR-076, differs from intended)');
    expect(marks).toBeGreaterThan(0);
  });

  test('E2E-ORGP-082 Shift allocation on a holiday @e2e @org-weekend-holiday', async ({ page }) => {
    const day = (process.env.E2E_COMPANY_HOLIDAY_DATE || process.env.E2E_REVATHY_HOLIDAY_DATE); const shift = process.env.E2E_QA_SHIFT_OWN_ORG || process.env.E2E_QA_SHIFT_REVATHY;
    test.skip(!day || !shift, 'Test data: E2E_COMPANY_HOLIDAY_DATE (future company holiday on the Run-as employee\'s branch, ≤ 6 weeks ahead) / E2E_QA_SHIFT_OWN_ORG (QA shift name in your organisation) not set in .env.');
    expected('Allocating the Run-as employee to the QA shift on the holiday is allowed; no holiday marker on the Shift Calendar.');
    const D = isoDate(day);
    await signIn(page, 'admin');
    const alloc = new AllocationPage(page); await alloc.openManual(); await alloc.filter(shift, D);
    const r = await alloc.allocate(NAME());
    if (/Success/i.test(r.toasts)) test.info().annotations.push({ type: 'Created data', description: `Allocation ${shift} → ${NAME()} on ${D.toDateString()} (holiday)` });
    const cal = new ShiftCalendarPage(page); await cal.open();
    const cell = ((await cal.adminWeekOf(NAME(), D)) || [])[D.getDay()] || '';
    actual(`Allocation on ${D.toDateString()}: "${r.toasts}" (status ${r.status}). Calendar cell "${cell}".`);
    expect(r.toasts).toMatch(/Success/i);
    expect(cell).toContain(shift);
    expect(cell).not.toMatch(/Holiday/i);
  });

  test('E2E-ORGP-083 Leave on a holiday date refused @e2e @org-weekend-holiday @negative', async ({ page }) => {
    const day = (process.env.E2E_COMPANY_HOLIDAY_DATE || process.env.E2E_REVATHY_HOLIDAY_DATE);   // old key name still read (renamed 2-Dec-2026)
    test.skip(!day, 'Test data: E2E_COMPANY_HOLIDAY_DATE (future company holiday on the Run-as employee\'s branch) not set in .env.');
    expected('Leave for the holiday only is refused "Cannot apply leave on holidays" (3.10.1: "Cannot apply on holidays/weekends").');
    const D = isoDate(day);
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page); await apply.open();
    await apply.chooseType(LEAVE);
    let picked = true;
    await apply.chooseDates(D).catch(() => { picked = false; });
    await page.locator('textarea[name="reason_for_leave"]').fill('QA Auto E2E holiday check').catch(() => {});
    const mark = await startToasts(page);
    if (picked) await apply.submit().catch(() => {});
    const msg = await toastTexts(page, mark, 20_000);
    if (/Success/i.test(msg)) test.info().annotations.push({ type: 'Created data', description: `Unexpected leave on holiday ${D.toDateString()} for ${WHO()} — cancel it` });
    actual(`${LEAVE} on ${D.toDateString()}: date pickable ${picked}; message "${msg}".`);
    expect(msg).not.toMatch(/Success/i);
    if (picked) expect(msg).toMatch(/Cannot apply (leave )?on holidays/i);
  });

  test('E2E-ORGP-084 Optional holiday taken via "Optional Holiday" leave type @e2e @org-weekend-holiday', async ({ page }) => {
    test.skip(envKey !== 'us3', 'US3 only: the "Optional Holiday" leave type exists on US3.');
    const day = process.env.E2E_OPTIONAL_HOLIDAY_DATE;
    test.skip(!day, 'Test data: E2E_OPTIONAL_HOLIDAY_DATE (YYYY-MM-DD of a future optional holiday on the Run-as employee\'s branch) not set in .env.');
    expected('No opt-in screen exists; the optional holiday is taken by applying the "Optional Holiday" leave type on D.');
    const D = isoDate(day);
    await signIn(page, 'employee');
    const nav = (await page.locator('nav, aside').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
    const apply = new ApplyLeavePage(page); await apply.open();
    await apply.chooseType('Optional Holiday');
    await apply.chooseDates(D);
    await page.locator('textarea[name="reason_for_leave"]').fill('QA Auto E2E optional holiday').catch(() => {});
    const mark = await startToasts(page);
    await apply.submit();
    const msg = await toastTexts(page, mark, 20_000);
    if (/Success/i.test(msg)) test.info().annotations.push({ type: 'Created data', description: `Optional Holiday leave on ${D.toDateString()} for ${WHO()}` });
    actual(`Opt-in menu entry: ${/opt.?in/i.test(nav)}. Optional Holiday leave on ${D.toDateString()}: "${msg}".`);
    expect(nav).not.toMatch(/opt.?in/i);
    expect(msg).toMatch(/Success/i);
  });

  test('E2E-ORGP-085 Deductible Holidays rules @e2e @org-weekend-holiday', async ({ page }) => {
    test.skip(envKey !== 'us3', 'US3 only: Deductible Holidays (Advanced leave policy).');
    needsYes('E2E-ORGP-085', 'adds / removes QA company holidays affecting a QA Advanced leave type with Deductible Holidays (Time Machine not used)');
    const lt = process.env.E2E_DEDUCTIBLE_LEAVE_TYPE;
    test.skip(!lt, 'Test data: E2E_DEDUCTIBLE_LEAVE_TYPE (QA Advanced leave type with Deductible Holidays, on the Run-as employee\'s branch) not set in .env.');
    expected('Only holidays inside the period are deducted; a holiday on an approved leave does not refund it; mid-year add / remove writes a new ledger line; a joiner is deducted only holidays in the effective part; optional holidays not counted (company-only unverified). This automation covers add / remove inside the period and the optional holiday; the joiner and approved-leave parts are recorded.');
    const BR = employeeFact('BRANCH');
    const readBalance = async () => {
      await signIn(page, 'employee');
      await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
      const t = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).replace(/\s+/g, ' ');
      const m = t.match(new RegExp(`${lt}[^0-9]*(\\d+(?:\\.\\d+)?)`));
      return m ? Number(m[1]) : NaN;
    };
    const b0 = await readBalance();
    await openHoliday(page, 'admin');
    const s = stamp();
    const D = addDays(new Date(), 30);
    const coMsg = await addHoliday(page, { name: `QA Auto Deduct ${s}`, date: D, branches: [BR] });
    const b1 = await readBalance();
    await openHoliday(page, 'admin');
    const opMsg = await addHoliday(page, { name: `QA Auto DeductOpt ${s}`, date: addDays(D, 1), type: 'Optional Holiday', branches: [BR] });
    const b2 = await readBalance();
    await openHoliday(page, 'admin');
    await rowIcon(page, `QA Auto Deduct ${s}`, 'last');
    await new HolidayPolicyPage(page).confirmButton(/^(Remove|Yes|Delete|Confirm)$/i).click().catch(() => {});
    await pause(page, 2000);
    const b3 = await readBalance();
    logCleanup(`QA holidays "QA Auto Deduct ${s}" (removed) / "QA Auto DeductOpt ${s}" (kept) on ${BR} (E2E-ORGP-085) — remove the optional one.`);
    actual(`${lt} balance: start ${b0}; after company holiday ${D.toDateString()} ("${coMsg}") ${b1}; after optional ("${opMsg}") ${b2}; after removing the company holiday ${b3}.`);
    expect(b0 - b1, 'company holiday inside the period deducted').toBeGreaterThan(0);
    expect(b2, 'optional holiday not counted').toBe(b1);
    expect(b3, 'removal recalculates').toBe(b0);
  });

  // ======================= ORG-P-12-M1 Add Holiday Policy =======================

  test('E2E-ORGP-086 Add drawer fields and options; Cancel @e2e @org-weekend-holiday @prod-safe', async ({ page }) => {
    expected('Drawer "Add Holiday Policy": Holiday Policy Name* ("Enter Holiday Policy Name"), Date* ("Pick a Date", single date, no range / recurrence), Holiday Type* Holiday · Optional Holiday (searchable), Branch* All + each branch, ticked shown as removable chips; Cancel closes, nothing saved.');
    await openHoliday(page);
    const before = (await tableRows(page)).length;
    const d = await openAdd(page);
    const text = (await d.innerText()).replace(/\s+/g, ' ');
    const hol = new HolidayPolicyPage(page);
    const ph = await field(d, /Holiday Policy Name/i).getAttribute('placeholder');
    await field(d, /Holiday Type/i).click(); await page.waitForTimeout(600);
    const types = (await hol.options.allInnerTexts()).map((t) => t.trim());
    await page.keyboard.type('Opt'); await page.waitForTimeout(500);
    const searched = (await hol.options.allInnerTexts()).map((t) => t.trim());
    await page.keyboard.press('Escape');
    await field(d, /^Branch/i).click(); await page.waitForTimeout(600);
    const branches = (await hol.options.allInnerTexts()).map((t) => t.trim());
    const pick = branches.filter((b) => b !== 'All').slice(0, 2);
    for (const b of pick) await hol.options.filter({ hasText: new RegExp(`^\\s*${b}\\s*$`) }).first().click();
    await page.keyboard.press('Escape');
    const box = field(d, /^Branch/i).locator('xpath=ancestor::div[1]');
    const chips1 = (await box.innerText().catch(() => '')).replace(/\s+/g, ' ');
    if (pick[0]) await box.getByText(pick[0]).locator('xpath=following::*[name()="svg" or self::button][1]').click().catch(() => {});
    const chips2 = (await box.innerText().catch(() => '')).replace(/\s+/g, ' ');
    const ranges = await d.getByText(/Repeat|Recurr|To Date|End Date/i).count();
    await hol.cancelButton(d).click();
    await page.waitForTimeout(800);
    const closed = !(await d.isVisible().catch(() => false));
    const after = (await tableRows(page)).length;
    actual(`Text ${text.slice(0, 300)}. Placeholder "${ph}"; types ${types.join(', ')}; search "Opt" → ${searched.join(', ')}; branches ${branches.join(', ')}; chips ${chips1} → after ✕ ${chips2}; range/recurrence fields ${ranges}. Cancel closed ${closed}; rows ${before} → ${after}.`);
    for (const t of ['Add Holiday Policy', 'Holiday Policy Name', 'Date', 'Holiday Type', 'Branch', 'Pick a Date']) expect(text).toContain(t);
    expect(ph).toBe('Enter Holiday Policy Name');
    expect(types).toEqual(['Holiday', 'Optional Holiday']);
    expect(searched).toEqual(['Optional Holiday']);
    expect(branches[0]).toBe('All');
    for (const b of pick) expect(chips1).toContain(b);
    if (pick[0]) expect(chips2).not.toContain(pick[0]);
    expect(ranges).toBe(0);
    expect(closed).toBe(true);
    expect(after).toBe(before);
  });

  test('E2E-ORGP-087 Add company holiday end to end @e2e @org-weekend-holiday', async ({ page }) => {
    expected('Toast "Success" "Holiday Policy Added Successfully"; on Company Holidays as "QA Auto Hol (Day Mon DD YYYY)"; Dashboard count +1 if this month (attendance "Holiday", leave refusal and Attendance Policy skip on D: see E2E-ORGP-080/083/066 with dates of your organisation).');
    const D = laterThisMonth(3) || addDays(new Date(), 60);
    await openHoliday(page, 'qaAdmin');
    const dash0 = await holidaysThisMonth(page);
    await openHoliday(page, 'qaAdmin');
    const name = `QA Auto Hol ${stamp()}`;
    const msg = await addHoliday(page, { name, date: D });
    const row = (await allRows(page)).find((r) => r.includes(name)) || '';
    const dash1 = await holidaysThisMonth(page);
    logCleanup(`QA Auto holiday "${name}" on ${D.toDateString()} (E2E-ORGP-087) — remove when done.`);
    actual(`Message "${msg}"; row "${row}"; Dashboard Holidays This Month ${dash0} → ${dash1} (date ${D.toDateString()}).`);
    expect(msg).toMatch(/Success/); expect(msg).toMatch(/Holiday Policy Added Successfully/);
    expect(row).toContain(`${name} (${listDate(D)})`);
    if (D.getMonth() === new Date().getMonth()) expect(dash1 - dash0).toBe(1);
  });

  test('E2E-ORGP-088 Add optional holiday @e2e @org-weekend-holiday', async ({ page }) => {
    expected('Optional Holiday with Branch All: success message; listed on Optional Holidays with all branches.');
    await openHoliday(page, 'qaAdmin');
    const name = `QA Auto OptHol ${stamp()}`;
    const msg = await addHoliday(page, { name, date: addDays(new Date(), 75), type: 'Optional Holiday', branches: ['All'] });
    await openTab(page, 'Optional Holidays');
    const row = (await allRows(page)).find((r) => r.includes(name)) || '';
    let listed = '';
    if (row) { await new HolidayPolicyPage(page).viewBranches(rowLoc(page, name)).click(); listed = (await dialog(page).innerText().catch(() => '')).replace(/\s+/g, ' '); await page.keyboard.press('Escape'); }
    await openMenu(page, 'Organization', 'Branch', '/app/organization/branches');
    const branches = (await page.locator('tbody tr td:first-child').allInnerTexts()).map((x) => x.trim()).filter(Boolean);
    actual(`Message "${msg}"; optional row "${row}"; View Branches "${listed}"; org branches ${branches.join(', ')}.`);
    expect(msg).toMatch(/Success/i);
    expect(row).not.toBe('');
    for (const b of branches) expect(listed).toContain(b);
  });

  test('E2E-ORGP-089 Empty required fields @e2e @org-weekend-holiday @negative @prod-safe', async ({ page }) => {
    expected('Add with every field empty: nothing created; required fields flagged (message recorded).');
    await openHoliday(page);
    const before = (await tableRows(page)).length;
    const hol = new HolidayPolicyPage(page);
    const d = await openAdd(page);
    const mark = await startToasts(page);
    await hol.saveButton(d).click();
    await pause(page, 2000);
    const red = await redFields(d);
    const msgs = (await d.innerText()).match(/[^\n]*required[^\n]*/gi) || [];
    const toasts = await toastTexts(page, mark, 3000);
    await hol.cancelButton(d).click().catch(() => page.keyboard.press('Escape'));
    const after = (await tableRows(page)).length;
    actual(`Red fields ${red}; messages "${msgs.join(' / ')}"; toasts "${toasts}"; rows ${before} → ${after}.`);
    expect(red + msgs.length).toBeGreaterThan(0);
    expect(toasts).not.toMatch(/Successfully/);
    expect(after).toBe(before);
  });

  test('E2E-ORGP-090 Second holiday same date and branch @e2e @org-weekend-holiday @negative', async ({ page }) => {
    expected('Intended: refused "A holiday already exists on this date for this branch."; currently accepted with "Holiday Policy Added Successfully" and both listed (differs from intended).');
    await openHoliday(page, 'qaAdmin');
    const D = addDays(new Date(), 90); const s = stamp();
    const first = await addHoliday(page, { name: `QA Auto Hol ${s}`, date: D });
    expect(first).toMatch(/Success/i);
    const second = await addHoliday(page, { name: `QA Auto Hol2 ${s}`, date: D });
    const both = (await allRows(page)).filter((r) => r.includes(s)).length;
    actual(`First "${first}"; second on the same date and branch "${second}"; rows listed ${both}.`);
    if (/Success/i.test(second)) failureType('Known defect', 'ORG-BR-071 not enforced: second holiday on the same date and branch accepted');
    expect(second).toMatch(/A holiday already exists on this date for this branch\./);
    expect(both).toBe(1);
  });

  test('E2E-ORGP-091 No recurrence; multi-day festival @e2e @org-weekend-holiday', async ({ page }) => {
    expected('Date takes one day only, so a 3-day QA festival needs 3 records; nothing is created for next year\'s same dates.');
    await openHoliday(page, 'qaAdmin');
    const s = stamp(); const D = addDays(new Date(), 100);
    const msgs = [];
    for (let i = 0; i < 3; i++) msgs.push(await addHoliday(page, { name: `QA Auto Fest ${s} D${'ABC'[i]}`, date: addDays(D, i) }));
    const rows = (await allRows(page)).filter((r) => r.includes(`QA Auto Fest ${s}`));
    const nextYear = rows.filter((r) => r.includes(String(D.getFullYear() + 1)));
    actual(`Messages ${msgs.join(' · ')}; festival rows ${rows.length}: ${rows.join(' || ')}; next-year rows ${nextYear.length}.`);
    for (const m of msgs) expect(m).toMatch(/Success/i);
    expect(rows.length).toBe(3);
    expect(nextYear).toEqual([]);
  });

  // ======================= ORG-P-12-M2 Edit =======================

  test('E2E-ORGP-092 Edit holiday; date change keeps old date in name @e2e @org-weekend-holiday', async ({ page }) => {
    test.skip(!QA_BRANCH_2, 'Test data: E2E_QA_BRANCH_2 (second QA Auto branch) not set in .env.');
    expected('Fields prefilled (Branch shows both); Cancel saves nothing; Update saves (message recorded — OI-173); Date column D+1 but the Name still carries the old date; Deductible Holidays recalculated on US3 (see E2E-ORGP-085).');
    await openHoliday(page, 'qaAdmin');
    const name = `QA Auto Hol ${stamp()}`; const D = addDays(new Date(), 110);
    expect(await addHoliday(page, { name, date: D, branches: [QA_BRANCH, QA_BRANCH_2] })).toMatch(/Success/i);
    await rowIcon(page, name, 'first');
    let d = dialog(page);
    const pre = { name: await field(d, /Holiday Policy Name/i).inputValue().catch(() => ''), branch: (await field(d, /^Branch/i).locator('xpath=ancestor::div[1]').innerText().catch(() => '')).replace(/\s+/g, ' ') };
    const hol = new HolidayPolicyPage(page);
    await fill(d, /Holiday Policy Name/i, `${name} X`);
    await hol.cancelButton(d).click(); await pause(page, 1000);
    const cancelled = (await allRows(page)).some((r) => r.includes(`${name} X`));
    await rowIcon(page, name, 'first');
    d = dialog(page);
    await pickDate(page, hol.datePicker(d), addDays(D, 1));
    const msg = await clickAndRead(d, /^(Update|Save)$/i);
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const row = (await allRows(page)).find((r) => r.includes(name)) || '';
    actual(`Prefilled ${JSON.stringify(pre)}; Cancel saved ${cancelled}. Update "${msg}"; row "${row}".`);
    expect(pre.name).toContain(name);
    expect(pre.branch).toContain(QA_BRANCH); expect(pre.branch).toContain(QA_BRANCH_2);
    expect(cancelled).toBe(false);
    expect(row).toContain(listDate(addDays(D, 1)));
    expect(row).toContain(`(${listDate(D)})`);
  });

  // ======================= ORG-P-12-M3 View Branches =======================

  test('E2E-ORGP-093 View Branches @e2e @org-weekend-holiday @prod-safe', async ({ page }) => {
    expected('View Branches lists both branch names of a two-branch holiday; the window closes (layout recorded — OI-186).');
    await openHoliday(page);
    const hol = new HolidayPolicyPage(page);
    const rows = hol.rows.filter({ hasText: /View Branches/i });
    test.skip(!(await rows.count()), 'Test data: no holiday with branches.');
    const target = process.env.E2E_QA_TWO_BRANCH_HOLIDAY ? rows.filter({ hasText: process.env.E2E_QA_TWO_BRANCH_HOLIDAY }).first() : rows.first();
    await hol.viewBranches(target).click();
    const d = dialog(page);
    await expect(d).toBeVisible({ timeout: 30_000 });
    const text = (await d.innerText()).replace(/\s+/g, ' ');
    await hol.doneOrCloseButton(d).click().catch(() => page.keyboard.press('Escape'));
    await page.waitForTimeout(800);
    const closed = !(await d.isVisible().catch(() => false));
    actual(`Window "${text}"; closed ${closed}.`);
    expect(text.replace(/Branches:?|Done|Close/g, '').trim().length).toBeGreaterThan(0);
    if (process.env.E2E_QA_TWO_BRANCH_HOLIDAY) { expect(text).toContain(QA_BRANCH); if (QA_BRANCH_2) expect(text).toContain(QA_BRANCH_2); }
    expect(closed).toBe(true);
  });

  // ======================= ORG-P-12-M4 Delete =======================

  test('E2E-ORGP-094 Delete a QA holiday @e2e @org-weekend-holiday', async ({ page }) => {
    needsYes('E2E-ORGP-094', 'deletes a QA Auto holiday created by this test');
    expected('Confirmation with Remove (unverified — OI-171); row removed; the day is no longer "Holiday"; Dashboard count reduced when this month (ledger recalculation: US3, see E2E-ORGP-085).');
    const D = laterThisMonth(4) || addDays(new Date(), 120);
    await openHoliday(page, 'qaAdmin');
    const name = `QA Auto Hol2 ${stamp()}`;
    expect(await addHoliday(page, { name, date: D })).toMatch(/Success/i);
    const dash0 = await holidaysThisMonth(page);
    await openHoliday(page, 'qaAdmin');
    await rowIcon(page, name, 'last');
    const confirm = (await dialog(page).innerText().catch(() => '')).replace(/\s+/g, ' ');
    const mark = await startToasts(page);
    await new HolidayPolicyPage(page).confirmButton(/^(Remove|Yes|Delete|Confirm)$/i).click().catch(() => {});
    const msg = await toastTexts(page, mark, 20_000);
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const still = (await allRows(page)).some((r) => r.includes(name));
    const dash1 = await holidaysThisMonth(page);
    actual(`Confirmation "${confirm}"; message "${msg}"; still listed ${still}; Dashboard ${dash0} → ${dash1} (date ${D.toDateString()}).`);
    expect(confirm).toMatch(/Remove/);
    expect(still).toBe(false);
    if (D.getMonth() === new Date().getMonth()) expect(dash0 - dash1).toBe(1);
  });
});
