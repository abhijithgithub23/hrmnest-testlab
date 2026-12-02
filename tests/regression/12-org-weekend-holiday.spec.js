// ------------------------------------------------------------------
// REGRESSION — 12. Organization › Weekend / Holiday Policy (REG-WK-001…012), approved 28-Nov-2026
// (Regression_Test_Cases_v0.1.md §12, parts A and B). Added, not yet run. Part C not automated.
//
// Weekend / holiday writes only in the QA Auto organisation ('qaAdmin'), QA-named holidays on
// QA branches, dates far in the future. Leave counting (REG-WK-002) is read in your organisation (the
// Run-as employee) without submitting. Cases that need the day close (WK-004/005/009) use the tester's
// branch-midnight method: your QA branch is moved so its midnight is minutes away (needs yes);
// Saturday cases skip unless it is late Saturday evening in some time zone right now.
// Cases that need QA Auto employee logins are skipped as test data.
// ------------------------------------------------------------------
const {
  test, expect, expected, actual, failureType, signIn, openMenu, tableRows,
  needsYes, startToasts, toastTexts, fill, choose, clickAndRead, dialog, stamp,
} = require('../../utils/sanity');
const { ApplyLeavePage, LeaveStatusPage } = require('../../pages/LeavePages');
const { AttendanceStatusPage } = require('../../pages/AttendancePages');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { pickDate, addDays, listFormat } = require('../../utils/datePicker');
const { envKey, orgName } = require('../../config/environments');
const { crossBranchMidnight, logCleanup } = require('../../utils/timeTravel');
const { WeekendPolicyPage, WeekendHolidaysField, HolidayPolicyPage } = require('../../pages/OrganizationPolicyPages');
const { qaMaster, ensureQaMasters, ensureQaMastersOn } = require('../../utils/orgOptions');
const { pause, waitOrGiveUp } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const QA_BRANCH = qaMaster('branch', 'E2E_QA_BRANCH');   // the tester's own QA branch (test data "QA branch")
const NON_DEDUCTIBLE = process.env[`${envKey.toUpperCase()}_NON_DEDUCTIBLE_LEAVE`] || '';

// ---------------- branch-midnight helpers ----------------

/** The day that would close now if a branch were moved so its midnight is 6–25 min away (null if no zone fits). */
function dayClosingSomewhere(minMin = 6, maxMin = 25) {
  for (let off = -720; off <= 840; off += 15) {
    const local = new Date(Date.now() + off * 60_000);
    const toMidnight = 1440 - (local.getUTCHours() * 60 + local.getUTCMinutes());
    if (toMidnight >= minMin && toMidnight <= maxMin) return new Date(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  }
  return null;
}
/** The branch's closing day (its local date while it is just before midnight). */
function branchDate(moved) {
  const d = new Date(Date.now() + moved.offset * 60_000);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}
const saturdaysIn = (d) => { let n = 0; for (let x = new Date(d.getFullYear(), d.getMonth(), 1); x.getMonth() === d.getMonth(); x.setDate(x.getDate() + 1)) if (x.getDay() === 6) n += 1; return n; };
const nthSaturday = (d) => Math.ceil(d.getDate() / 7);

/** QA Auto employee checked by the weekend cases: <ENV>_QA_AUTO_EMPLOYEE, else the first "QA Auto …" in the list. */
async function qaAutoEmployee(page) {
  const fromEnv = process.env[`${envKey.toUpperCase()}_QA_AUTO_EMPLOYEE`];
  if (fromEnv) return fromEnv;
  const list = new EmployeeListPage(page); await list.open(); await list.searchFor('QA Auto');
  const name = (await page.getByText(/^QA Auto /).first().innerText().catch(() => '')).trim();
  test.skip(!name, 'Test data: no "QA Auto" employee in the QA organisation (run Sanity › Employee first).');
  return name;
}
/** Attendance Status row of `name` on `date` (Admin), '' when none. */
async function statusRow(page, date, name) {
  const st = new AttendanceStatusPage(page); await st.open();
  return (await st.filter(date, name))[0] || '';
}
/** The row once the day is closed (not updating / checked in), else null — used as the poll check. */
async function closedRow(page, date, name) {
  await signIn(page, 'qaAdmin');
  const row = await statusRow(page, date, name);
  return row && !/updating|checked.?in|currently/i.test(row) ? row : null;
}
/** Unapproved rows of `name` on `date` (Leave Status › Admin View). */
async function unapprovedOn(page, date, name) {
  const ls = new LeaveStatusPage(page); await ls.open();
  await ls.switchToAdmin.click(); await pause(page, 2000);
  await page.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
  await ls.search.fill(name); await ls.search.press('Enter'); await pause(page, 2500);
  return (await tableRows(page)).filter((r) => /Unapproved/.test(r) && r.includes(listFormat(date)));
}
/** Adds a weekend policy (Type, Day) on your QA branch; returns its name ('' when not saved). */
async function addWeekendPolicy(page, prefix, type, day = 'Saturday') {
  const wk = new WeekendPolicyPage(page);
  await wk.open();
  const name = `${prefix} ${stamp()}`;
  await wk.addButton.click();
  const d = dialog(page);
  await fill(d, /Name/i, name);
  await choose(d, /Type/i, type); await choose(d, /Day/i, day); await choose(d, /Branch/i, QA_BRANCH).catch(() => {});
  const msg = await clickAndRead(d, /^(Add|Save)$/i);
  const ok = (await tableRows(page)).some((r) => r.includes(name));
  if (ok) test.info().annotations.push({ type: 'Created data', description: `Weekend policy ${name} (${type}-${day}, ${QA_BRANCH}) — "${msg}"` });
  return ok ? name : '';
}
/** Adds a weekend policy chip to the employee's "Weekend Holidays" (as SAN-WK-005); returns the toast. */
async function assignWeekend(page, employee, policy) {
  const list = new EmployeeListPage(page); await list.open(); await list.searchFor(employee);
  await page.getByText(employee).first().click(); await pause(page, 3000);
  await new WeekendHolidaysField(page).tick(policy);
  const msg = await clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Update|Save)$/i);
  logCleanup(`Weekend policy "${policy}" assigned to ${employee} (QA Auto) — remove it when no longer needed.`);
  return msg;
}

// ---------------- helpers (only for this file) ----------------

async function openHoliday(page, who = 'qaAdmin') {
  await signIn(page, who);
  const hol = new HolidayPolicyPage(page);
  await hol.open();
  await waitOrGiveUp(hol.addButton, 120_000);
  await pause(page, 1500);
}

/** A date `days` ahead, as a Date with time 00:00. Each test uses its own offset so dates never clash between tests. */
const ahead = (days) => addDays(new Date(), days);

/** Adds a company holiday; returns the toast text. Closes the dialog if it stayed open (refused). */
async function addHoliday(page, name, date, branch = QA_BRANCH) {
  const hol = new HolidayPolicyPage(page);
  await hol.addButton.click();
  const d = dialog(page);
  await fill(d, /Name/i, name);
  await pickDate(page, hol.dateButton(d), date);
  if (branch) await choose(d, /Branch/i, branch).catch(() => {});
  const msg = await clickAndRead(d, /^(Add|Save)$/i);
  await pause(page, 1500);
  if (await d.isVisible().catch(() => false)) await hol.cancelButton(d).click().catch(() => page.keyboard.press('Escape'));
  if (/Success/i.test(msg)) test.info().annotations.push({ type: 'Created data', description: `Holiday "${name}" on ${date.toDateString()} (${branch || 'no branch'}, QA Auto)` });
  return msg;
}

/** Rows of the holiday list that contain a text. */
async function holidayRows(page, text) {
  return (await tableRows(page)).filter((r) => r.includes(text));
}

/** Another QA branch than your QA branch (from the Branch list), or ''. */
async function otherQaBranch(page) {
  await openMenu(page, 'Organization', 'Branch', '/app/organization/branches');
  await pause(page, 2000);
  const rows = await page.locator('tbody tr td:first-child').allInnerTexts();
  return (rows.map((x) => x.trim()).find((x) => /^QA/i.test(x) && x !== QA_BRANCH)) || '';
}

test.describe('Regression › Organization › Weekend / Holiday', () => {
  // the tester's own QA items for this file — created (QA-named) only when this organisation does not have them
  test.beforeAll(async ({ browser }) => { await ensureQaMasters(browser, { branch: QA_BRANCH }, 'qaAdmin'); });

  // ======================= A. Functional regression =======================

  test('REG-WK-001 Duplicate holiday date per branch @regression @org-weekend-holiday', async ({ page }) => {
    expected(`A second holiday on the same date for ${QA_BRANCH} is refused with a message; the same date on another QA branch is allowed (N208).`);
    await signIn(page, 'qaAdmin');
    const other = await otherQaBranch(page);
    test.skip(!other, 'Test data: needs a second QA branch in QA Auto (e.g. from SAN-BR-002).');
    await openHoliday(page);
    const date = ahead(120); const s = stamp();
    const first = await addHoliday(page, `QA Reg Hol A ${s}`, date);
    const second = await addHoliday(page, `QA Reg Hol B ${s}`, date);
    const third = await addHoliday(page, `QA Reg Hol C ${s}`, date, other);
    actual(`${QA_BRANCH}: first "${first}", second "${second}". ${other}: "${third}".`);
    expect(first).toMatch(/Success/i);
    expect(second, 'same date, same branch refused').not.toMatch(/Success/i);
    expect(second, 'with a message').not.toBe('');
    expect(third, 'other branch allowed').toMatch(/Success/i);
  });

  test('REG-WK-002 Leave counting skips weekend days @regression @org-weekend-holiday', async ({ page }) => {
    test.skip(!NON_DEDUCTIBLE, `Test data: <ENV>_NON_DEDUCTIBLE_LEAVE (name of a non-deductible QA leave type in ${orgName()}) missing in .env.`);
    expected('A non-deductible QA leave Friday–Monday counts 2 days (Fri, Mon).');
    await signIn(page, 'employee');
    let fri = ahead(21); while (fri.getDay() !== 5) fri = addDays(fri, 1);
    const mon = addDays(fri, 3);
    const apply = new ApplyLeavePage(page); await apply.open();
    await apply.chooseType(NON_DEDUCTIBLE);
    await apply.chooseDates(fri, mon);
    await pause(page, 2000);
    const count = await apply.numberOfLeaves.inputValue().catch(() => '');
    await page.getByRole('button', { name: /^Reset$/i }).click().catch(() => {});
    actual(`${NON_DEDUCTIBLE} ${fri.toDateString()} – ${mon.toDateString()}: Number of Leaves "${count}". Not submitted (Reset).`);
    expect(Number(count)).toBe(2);
  });

  test('REG-WK-003 Holiday on a rostered shift @regression @org-weekend-holiday', async () => {
    expected('A QA holiday on a day a Variable QA employee is rostered shows a holiday marker on the roster; whether rostered staff may check in is recorded.');
    test.skip(true, 'Test data: needs a Variable-roster QA employee with a login in the QA Auto organisation (holiday writes are QA Auto only).');
  });

  test('REG-WK-004 Weekend label and no Unapproved on weekend/holiday @regression @org-weekend-holiday', async ({ page }) => {
    needsYes('REG-WK-004', `moves "${QA_BRANCH}" (QA Auto) so its midnight is minutes away; on a non-Saturday adds a QA holiday on the closing day`);
    expected('"Weekend" / "Holiday" labels; no Unapproved records (see REG-AP-22, REG-AP-23, REG-ATT-19/20).');
    test.setTimeout(60 * 60_000);
    await signIn(page, 'qaAdmin');
    const who = await qaAutoEmployee(page);
    let day; let kind;
    const { moved, result } = await crossBranchMidnight(page, {
      branch: QA_BRANCH, signInAdmin: () => signIn(page, 'qaAdmin'), minMinutes: 10,
      before: async (m) => {
        // Saturday closes as a weekend (All-Saturday policy, SAN-WK-002/005); any other day gets a QA holiday
        day = branchDate(m); kind = day.getDay() === 6 ? 'Weekend' : 'Holiday';
        if (kind === 'Holiday') { await openHoliday(page); await addHoliday(page, `QA Reg Hol Close ${stamp()}`, day); }
      },
      check: () => closedRow(page, day, who),   // who did not punch: the close writes the label
    });
    const unapproved = await unapprovedOn(page, day, who);
    actual(`${who}, ${day.toDateString()} closed in ${moved.chosen} as a ${kind}: status "${result || 'none'}"; Unapproved ${unapproved.length}.`);
    expect(result || '').toMatch(new RegExp(kind, 'i'));
    expect(unapproved).toEqual([]);
  });

  test('REG-WK-005 Weekend policy edit affects future days only @regression @org-weekend-holiday', async ({ page }) => {
    needsYes('REG-WK-005', `moves "${QA_BRANCH}" (QA Auto) so its Saturday midnight is minutes away; adds a QA All-Saturday weekend policy and assigns it to the QA Auto employee`);
    const closing = dayClosingSomewhere(10, 25);
    test.skip(!closing || closing.getDay() !== 6, 'Run when it is late Saturday evening in some time zone (about Sat 09:30 UTC – Sun 12:00 UTC).');
    expected('After adding Saturday to a QA weekend policy, future Saturdays are weekend; past rows keep their label.');
    test.setTimeout(60 * 60_000);
    await signIn(page, 'qaAdmin');
    const who = await qaAutoEmployee(page);
    // Past Saturday's label before the edit
    const past = addDays(closing, -7);
    const pastBefore = await statusRow(page, past, who);
    test.skip(/Weekend/i.test(pastBefore), `Test data: Saturday is already a weekend for ${who} (needs an employee without a Saturday policy).`);
    let day;
    const { moved, result } = await crossBranchMidnight(page, {
      branch: QA_BRANCH, signInAdmin: () => signIn(page, 'qaAdmin'), minMinutes: 10,
      before: async (m) => {
        day = branchDate(m);
        // The edit: Saturday becomes a weekend for the employee before this Saturday closes
        const policy = await addWeekendPolicy(page, 'QA Reg Weekend Sat', 'All');
        await assignWeekend(page, who, policy);
      },
      check: () => closedRow(page, day, who),
    });
    const pastAfter = await statusRow(page, past, who);
    actual(`${who}: closing Saturday ${day.toDateString()} (${moved.chosen}) "${result || 'none'}". Past Saturday ${past.toDateString()}: before "${pastBefore}", after "${pastAfter}".`);
    expect(result || '', 'future Saturday is weekend').toMatch(/Weekend/i);
    expect(pastAfter, 'past row keeps its label').toBe(pastBefore);
  });

  test('REG-WK-006 Optional holiday applies only to the opting employee @regression @org-weekend-holiday', async () => {
    expected('A QA optional holiday applies only to the QA employee who opts in; the other employee\'s calendar is unchanged.');
    test.skip(true, 'Test data: needs two QA Auto employee logins (one opts in); only the QA Auto admin login is configured.');
  });

  test('REG-WK-007 Deleting a future holiday updates dependents @regression @org-weekend-holiday', async ({ page }) => {
    expected('A deleted future QA holiday disappears from the holiday list, the dashboard and the Leave Calendar.');
    await openHoliday(page);
    const name = `QA Reg Hol Del ${stamp()}`;
    const date = ahead(10);
    const add = await addHoliday(page, name, date);
    expect(add).toMatch(/Success/i);
    const hol = new HolidayPolicyPage(page);
    const row = hol.row(name);
    const mark = await startToasts(page);
    await hol.deleteControl(row).click();
    await hol.confirmButton(/^(Yes|Delete|Confirm)$/i).click().catch(() => {});
    const del = await toastTexts(page, mark, 20_000);
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const inList = (await holidayRows(page, name)).length;
    await openMenu(page, null, 'Dashboard', '/app/dashboard');
    const onDash = await page.getByText(name).count();
    await openMenu(page, 'Leave', 'Leave Calendar', '/app/leave/leavecalendar');
    const onCal = await page.getByText(name).count();
    actual(`Add "${add}". Delete "${del || 'none'}". Still in list ×${inList}, dashboard ×${onDash}, Leave Calendar ×${onCal}. (Leave spanning the date: covered in the Leave suite.)`);
    expect(inList + onDash + onCal).toBe(0);
  });

  test('REG-WK-008 Branch-scoped holiday hidden from other branches @regression @org-weekend-holiday', async () => {
    expected(`A QA holiday on ${QA_BRANCH} is not shown on the Leave Calendar or dashboard of an employee on another branch.`);
    test.skip(true, 'Test data: needs an employee login on another branch of the QA Auto organisation; only the QA Auto admin login is configured.');
  });

  test('REG-WK-009 Second-Saturday policy in a five-Saturday month @regression @org-weekend-holiday', async ({ page }) => {
    needsYes('REG-WK-009', `moves "${QA_BRANCH}" (QA Auto) so its Saturday midnight is minutes away; adds a QA Second-Saturday policy and assigns it to the QA Auto employee in REG_WK_SECOND_SAT_EMPLOYEE`);
    const closing = dayClosingSomewhere(10, 25);
    test.skip(!closing || closing.getDay() !== 6 || saturdaysIn(closing) !== 5, 'Run when it is late Saturday evening in some time zone in a month with five Saturdays (e.g. Jan, May, Jul 2027).');
    const who = process.env.REG_WK_SECOND_SAT_EMPLOYEE;
    test.skip(!who, 'Test data: set REG_WK_SECOND_SAT_EMPLOYEE=<QA Auto employee on your QA branch with no other Saturday weekend policy>.');
    expected('In a month with five Saturdays on a QA second-Saturday policy, only the 2nd Saturday is weekend.');
    test.setTimeout(60 * 60_000);
    let day;
    const { moved, result } = await crossBranchMidnight(page, {
      branch: QA_BRANCH, signInAdmin: () => signIn(page, 'qaAdmin'), minMinutes: 10,
      before: async (m) => {
        day = branchDate(m);
        await assignWeekend(page, who, await addWeekendPolicy(page, 'QA Reg Second Sat', 'Second'));
      },
      check: () => closedRow(page, day, who),
    });
    const nth = nthSaturday(day);
    actual(`${who}: ${day.toDateString()} is Saturday #${nth} of 5 (${moved.chosen}); status "${result || 'none'}".`);
    if (nth === 2) expect(result || '', '2nd Saturday is weekend').toMatch(/Weekend/i);
    else expect(result || '', `Saturday #${nth} is a working day`).not.toMatch(/Weekend|^$/i);
  });

  // ======================= B. Defect / finding retests =======================

  test('REG-WK-010 Second holiday on the same date for the same branch refused (US3-0001) @regression @org-weekend-holiday @negative', async ({ page }) => {
    expected(`A holiday on a date that already has one for ${QA_BRANCH} is refused (N9 / N208).`);
    await openHoliday(page);
    const date = ahead(130); const s = stamp();
    const first = await addHoliday(page, `QA Reg Hol One ${s}`, date);
    expect(first).toMatch(/Success/i);
    const second = await addHoliday(page, `QA Reg Hol Two ${s}`, date);
    actual(`First "${first}"; second on the same date "${second || 'none'}".`);
    if (/Success/i.test(second)) failureType('Known defect', 'US3-0001 still present (second holiday accepted)');
    expect(second).not.toMatch(/Success/i);
  });

  test('REG-WK-011 Holiday name independent of its date (D-64) @regression @org-weekend-holiday', async ({ page }) => {
    expected('After changing a QA holiday\'s date, its name is unchanged and not a stale date.');
    await openHoliday(page);
    const name = `QA Reg Hol Name ${stamp()}`;
    const add = await addHoliday(page, name, ahead(140));
    expect(add).toMatch(/Success/i);
    const hol = new HolidayPolicyPage(page);
    await hol.row(name).click();
    const d = dialog(page);
    await expect(d).toBeVisible({ timeout: 60_000 });
    const shownName = await hol.nameInput(d).inputValue().catch(() => '');
    const newDate = ahead(141);
    await pickDate(page, hol.editDateButton(d), newDate);
    const edit = await clickAndRead(d, /^(Update|Save)$/i);
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const rows = await holidayRows(page, name);
    actual(`Name in edit form "${shownName}". Date → ${newDate.toDateString()}: "${edit}". Rows named "${name}" after reload: ${rows.join(' || ') || 'none'}.`);
    if (shownName !== name || !rows.length) failureType('Known defect', 'D-64 still present (name stores the date)');
    expect(shownName).toBe(name);
    expect(rows.length).toBe(1);
  });

  test('REG-WK-012 GET holiday_policy returns 200 (MON-0070) @regression @org-weekend-holiday @prod-safe', async ({ page }) => {
    expected('Holiday Policy page and Dashboard: GET holiday_policy answers 200 with data (no 500).');
    const calls = [];
    page.on('response', (r) => { if (r.request().method() === 'GET' && /holiday/i.test(r.url())) calls.push(`${r.status()} ${new URL(r.url()).pathname}`); });
    await signIn(page, 'admin');
    await pause(page, 4000);
    await new HolidayPolicyPage(page).open();
    await pause(page, 4000);
    const errors = calls.filter((c) => /^5\d\d/.test(c));
    actual(`Holiday calls: ${calls.join(' || ') || 'none seen'}.`);
    if (errors.length) failureType('Known defect', 'MON-0070 still present (holiday_policy 500)');
    expect(calls.length, 'holiday_policy was called').toBeGreaterThan(0);
    expect(errors).toEqual([]);
  });
});
