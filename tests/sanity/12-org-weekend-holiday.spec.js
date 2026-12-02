// ------------------------------------------------------------------
// SANITY — 12. Organization › Weekend / Holiday Policy (SAN-WK-001…010), approved 28-Nov-2026.
// Added, not yet run. QA Auto organisation only. WK-006 uses the tester's branch-midnight method
// (your QA branch moved so its Saturday midnight is minutes away; needs yes; Saturdays only).
// ------------------------------------------------------------------
const { test, expect, expected, actual, signIn, openMenu, seeTexts, tableHeaders, tableRows, redFields, needsYes, fill, choose, clickAndRead, dialog, stamp } = require('../../utils/sanity');
const { pickDate, addDays } = require('../../utils/datePicker');
const { readState, saveState } = require('../../utils/runState');
const { crossBranchMidnight, logCleanup } = require('../../utils/timeTravel');
const { AttendanceStatusPage } = require('../../pages/AttendancePages');
const { WeekendPolicyPage, WeekendHolidaysField, HolidayPolicyPage } = require('../../pages/OrganizationPolicyPages');
const { qaMaster, ensureQaMasters, ensureQaMastersOn } = require('../../utils/orgOptions');
const { pause, waitOrGiveUp } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const S = 'sanity-weekend';
const QA_BRANCH = qaMaster('branch', 'E2E_QA_BRANCH');   // the tester's own QA branch (test data "QA branch")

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

async function openWeekend(page) {
  await signIn(page, 'qaAdmin');
  const wk = new WeekendPolicyPage(page);
  await wk.open();
  await waitOrGiveUp(wk.addButton, 120_000);
}
async function openHoliday(page) {
  await signIn(page, 'qaAdmin');
  const hol = new HolidayPolicyPage(page);
  await hol.open();
  await waitOrGiveUp(hol.addButton, 120_000);
}

test.describe('Sanity › Organization › Weekend / Holiday', () => {
  // the tester's own QA items for this file — created (QA-named) only when this organisation does not have them
  test.beforeAll(async ({ browser }) => { await ensureQaMasters(browser, { branch: QA_BRANCH }, 'qaAdmin'); });

  test('SAN-WK-001 Weekend policy list @sanity @org-weekend-holiday @prod-safe', async ({ page }) => {
    expected('Columns Weekend Policy Name, Weekend Policy Type, Branches (View Branches).');
    await openWeekend(page);
    const h = await tableHeaders(page);
    actual(`Columns: ${h.join(' | ')}`);
    for (const c of [/Name/i, /Type/i, /Branch/i]) expect(h.join(' | ')).toMatch(c);
  });

  test('SAN-WK-002 Add a weekend policy @sanity @org-weekend-holiday', async ({ page }) => {
    expected('Success; Type column "All-Saturday".');
    await openWeekend(page);
    const name = `QA Auto Weekend ${stamp()}`;
    await new WeekendPolicyPage(page).addButton.click();
    const d = dialog(page);
    await fill(d, /Name/i, name);
    await choose(d, /Type/i, 'All'); await choose(d, /Day/i, 'Saturday'); await choose(d, /Branch/i, QA_BRANCH);
    const msg = await clickAndRead(d, /^(Add|Save)$/i);
    const row = (await tableRows(page)).find((r) => r.includes(name)) || '';
    actual(`"${msg || 'none'}"; row ${row || 'not found'}`);
    if (row) { saveState(S, { weekend: name }); test.info().annotations.push({ type: 'Created data', description: `Weekend policy ${name} (All-Saturday)` }); }
    expect(row).toMatch(/All.?Saturday/i);
  });

  test('SAN-WK-003 Type and Day options @sanity @org-weekend-holiday @prod-safe', async ({ page }) => {
    expected('Type: All, First, Second, Third, Fourth, Last; Day: Sunday … Saturday; Branch: All or one.');
    await openWeekend(page);
    const wk = new WeekendPolicyPage(page);
    await wk.addButton.click();
    const d = dialog(page);
    const optionsOf = async (label) => { await d.getByText(label).first().locator('xpath=following::*[@role="combobox"][1]').click(); const o = await wk.options.allInnerTexts(); await page.keyboard.press('Escape'); return o.map((x) => x.trim()); };
    const types = await optionsOf(/Type/i); const days = await optionsOf(/^Day/i);
    await page.keyboard.press('Escape');
    actual(`Type: ${types.join(', ')}; Day: ${days.join(', ')}. (Cancelled.)`);
    for (const t of ['All', 'First', 'Second', 'Third', 'Fourth', 'Last']) expect(types).toContain(t);
    for (const t of ['Sunday', 'Monday', 'Saturday']) expect(days).toContain(t);
  });

  test('SAN-WK-004 Weekend required fields @sanity @org-weekend-holiday @negative', async ({ page }) => {
    expected('Name, Type, Day, Branch flagged.');
    await openWeekend(page);
    await new WeekendPolicyPage(page).addButton.click();
    await clickAndRead(dialog(page), /^(Add|Save)$/i, 8000);
    const red = await redFields(dialog(page));
    actual(`${red} red field(s).`);
    await page.keyboard.press('Escape');
    expect(red).toBeGreaterThanOrEqual(3);
  });

  test('SAN-WK-005 Assign the policy to an employee @sanity @org-weekend-holiday', async ({ page }) => {
    const { weekend } = readState(S); test.skip(!weekend, 'Needs the policy from SAN-WK-002.');
    expected('Chip on the QA employee\'s Weekend Holidays, kept after reopening.');
    await signIn(page, 'qaAdmin');
    const { EmployeeListPage } = require('../../pages/EmployeeListPage');
    const list = new EmployeeListPage(page); await list.open(); await list.searchFor('QA Auto');
    await page.getByText(/^QA Auto /).first().click(); await pause(page, 3000);
    await new WeekendHolidaysField(page).tick(weekend);
    const msg = await clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Update|Save)$/i);
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const chip = await page.getByText(weekend).count();
    actual(`"${msg || 'none'}"; chip after reload: ${chip ? 'yes' : 'NO'}.`);
    expect(chip).toBeGreaterThan(0);
  });

  test('SAN-WK-006 Second-Saturday policy labels @sanity @org-weekend-holiday', async ({ page }) => {
    needsYes('SAN-WK-006', `moves "${QA_BRANCH}" (QA Auto) so its Saturday midnight is minutes away; adds a QA Second-Saturday policy and assigns it to the QA Auto employee in REG_WK_SECOND_SAT_EMPLOYEE`);
    const closing = dayClosingSomewhere(10, 25);
    test.skip(!closing || closing.getDay() !== 6, 'Run when it is late Saturday evening in some time zone (about Sat 09:30 UTC – Sun 12:00 UTC).');
    const who = process.env.REG_WK_SECOND_SAT_EMPLOYEE;
    test.skip(!who, 'Test data: set REG_WK_SECOND_SAT_EMPLOYEE=<QA Auto employee on your QA branch with no other Saturday weekend policy>.');
    expected('Only the 2nd Saturday = Weekend.');
    test.setTimeout(60 * 60_000);
    let day;
    const { moved, result } = await crossBranchMidnight(page, {
      branch: QA_BRANCH, signInAdmin: () => signIn(page, 'qaAdmin'), minMinutes: 10,
      before: async (m) => {
        day = branchDate(m);
        // 1. Create the Second-Saturday policy (as SAN-WK-002) and assign it (as SAN-WK-005)
        await openWeekend(page);
        const name = `QA Auto Second Sat ${stamp()}`;
        await new WeekendPolicyPage(page).addButton.click();
        const d = dialog(page);
        await fill(d, /Name/i, name);
        await choose(d, /Type/i, 'Second'); await choose(d, /Day/i, 'Saturday'); await choose(d, /Branch/i, QA_BRANCH).catch(() => {});
        await clickAndRead(d, /^(Add|Save)$/i);
        const { EmployeeListPage } = require('../../pages/EmployeeListPage');
        const list = new EmployeeListPage(page); await list.open(); await list.searchFor(who);
        await page.getByText(who).first().click(); await pause(page, 3000);
        await new WeekendHolidaysField(page).tick(name);
        await clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Update|Save)$/i);
        logCleanup(`Weekend policy "${name}" (Second Saturday) assigned to ${who} (QA Auto).`);
      },
      // 2. After this Saturday closes, read its label
      check: async () => {
        await signIn(page, 'qaAdmin');
        const st = new AttendanceStatusPage(page); await st.open();
        const row = (await st.filter(day, who))[0] || '';
        return row && !/updating|checked.?in/i.test(row) ? row : null;
      },
    });
    const nth = Math.ceil(day.getDate() / 7);
    actual(`${who}: ${day.toDateString()} = Saturday #${nth} (${moved.chosen}); status "${result || 'none'}".`);
    if (nth === 2) expect(result || '').toMatch(/Weekend/i);
    else expect(result || '', `Saturday #${nth} is not a weekend`).not.toMatch(/Weekend|^$/i);
  });

  test('SAN-WK-007 Holiday Policy page @sanity @org-weekend-holiday @prod-safe', async ({ page }) => {
    expected('Tabs Company Holidays / Optional Holidays; columns Name, Date, Branches; Add Holiday.');
    await openHoliday(page);
    await seeTexts(page, [/Company Holidays/i, /Optional Holidays/i, /Add Holiday/i]);
    actual(`Columns: ${(await tableHeaders(page)).join(' | ')}`);
  });

  test('SAN-WK-008 Add a company holiday @sanity @org-weekend-holiday', async ({ page }) => {
    expected('"QA Auto Holiday" listed under Company Holidays.');
    await openHoliday(page);
    const name = `QA Auto Holiday ${stamp()}`;
    const date = addDays(new Date(), 45);
    const hol = new HolidayPolicyPage(page);
    await hol.addButton.click();
    const d = dialog(page);
    await fill(d, /Name/i, name);
    await pickDate(page, hol.dateButton(d), date);
    await choose(d, /Branch/i, QA_BRANCH);
    const msg = await clickAndRead(d, /^(Add|Save)$/i);
    const row = (await tableRows(page)).find((r) => r.includes(name)) || '';
    actual(`"${msg || 'none'}"; row ${row || 'not found'} (fields: ${(await d.locator('label').allInnerTexts().catch(() => [])).join(', ')})`);
    if (row) { saveState(S, { holiday: name, date: date.toISOString() }); test.info().annotations.push({ type: 'Created data', description: `Holiday ${name} on ${date.toDateString()}` }); }
    expect(row).not.toBe('');
  });

  test('SAN-WK-009 Holiday validation @sanity @org-weekend-holiday @negative', async ({ page }) => {
    expected('Blank refused; a second holiday on the same date handled per rule (recorded).');
    await openHoliday(page);
    const hol = new HolidayPolicyPage(page);
    await hol.addButton.click();
    await clickAndRead(dialog(page), /^(Add|Save)$/i, 8000);
    const red = await redFields(dialog(page));
    await page.keyboard.press('Escape');
    const { date } = readState(S);
    let dup = 'not tried (no WK-008 holiday)';
    if (date) {
      await hol.addButton.click();
      const d = dialog(page);
      await fill(d, /Name/i, `QA Auto Holiday Dup ${stamp()}`);
      await pickDate(page, hol.dateButton(d), new Date(date));
      dup = await clickAndRead(d, /^(Add|Save)$/i) || 'none';
      if (/Success/i.test(dup)) test.info().annotations.push({ type: 'Created data', description: 'Second holiday on the WK-008 date' });
    }
    actual(`Blank: ${red} red field(s). Same date: "${dup}".`);
    expect(red).toBeGreaterThan(0);
  });

  test('SAN-WK-010 Optional holiday @sanity @org-weekend-holiday', async ({ page }) => {
    expected('Listed under Optional Holidays.');
    await openHoliday(page);
    const hol = new HolidayPolicyPage(page);
    await hol.optionalTabText.click();
    const name = `QA Auto Optional ${stamp()}`;
    await hol.addButton.click();
    const d = dialog(page);
    await fill(d, /Name/i, name);
    await pickDate(page, hol.dateButton(d), addDays(new Date(), 50));
    await choose(d, /Branch/i, QA_BRANCH);
    const msg = await clickAndRead(d, /^(Add|Save)$/i);
    const row = (await tableRows(page)).find((r) => r.includes(name)) || '';
    actual(`"${msg || 'none'}"; row ${row || 'not found'}`);
    if (row) test.info().annotations.push({ type: 'Created data', description: `Optional holiday ${name}` });
    expect(row).not.toBe('');
  });
});
