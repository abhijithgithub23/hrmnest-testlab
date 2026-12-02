// ------------------------------------------------------------------
// E2E — Leave › Apply Leave: form, submit, User / Admin View (E2E-LV-073…087, 107, 108), approved 29-Nov-2026
// (Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md § Part: Leave; manual C04_Leave LEV-P-03, -T1, -T2).
// Added, not yet run. Admin = your organisation's Admin (Owner = HR = Admin for now), Employee = the Run-as employee.
// Writes are QA-named leaves for the Run-as employee only. Extra logins / users / QA Auto leave types come
// from .env (E2E_*) and skip as "Test data" until they exist. "needs yes" cases run only when
// RUN_YES lists their ID (or "all").
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, tableHeaders, tableRows, needsYes, startToasts, toastTexts, choose, dialog } = require('../../utils/sanity');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { ApplyLeavePage, LeaveStatusPage } = require('../../pages/LeavePages');
const { addDays, isWeekday, listFormat } = require('../../utils/datePicker');
const { employeeFact, envKey, needEmployee } = require('../../config/environments');
const { readState, saveState } = require('../../utils/runState');
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)

let TYPE = ''; let TYPE2 = '';   // two leave types the Run-as Employee holds a balance in: the organisation's own (Test Data "Leave type" / "Second leave type", else found / created) - never a fixed name (2-Dec-2026)
useTenantLeaveTypes(test, 2, ([t, t2]) => { TYPE = t; TYPE2 = t2; });
/** The Run-as employee's name; skips the test as a test-data issue when it is missing. */
const NAME = () => needEmployee('NAME');
/** The Run-as employee's first name (searches use one word) and a case-insensitive RegExp for it. */
const FIRST = () => NAME().split(/\s+/)[0];
const NAME_RE = () => new RegExp(FIRST().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
const S = 'e2e-leave';
const STATUSES = ['Pending', 'Pending from Supervisor', 'Approved', 'Rejected', 'Cancelled', 'Absconding', 'Unapproved', 'Loss of pay'];

// ---------------- shared helpers (same in every 06- file) ----------------

/** A value from .env that names test data; skips as "Test data" while it is missing. */
function testData(key, what) {
  const v = process.env[key];
  test.skip(!v, `Test data: ${what} (set ${key} in .env).`);
  return v;
}

/** Signs in with an extra QA login from .env (<PREFIX>_USER / <PREFIX>_PASSWORD). */
async function signInAs(page, prefix, what) {
  const user = testData(`${prefix}_USER`, `${what} login`);
  const pass = testData(`${prefix}_PASSWORD`, `${what} password`);
  if (page.url().startsWith('http')) {
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {});
    await page.context().clearCookies();
  }
  const login = new LoginPage(page);
  await login.open();
  await login.login(user, pass);
  await new DashboardPage(page).waitUntilLoaded();
}

/** Marks the failure as a known defect when the current (known) behaviour is still seen. */
function stillPresent(isPresent, ids) {
  if (isPresent) failureType('Known defect', `${ids} still present`);
}

/** A free weekday ≥ `from` days ahead not yet used by this run nor listed in Leave Status. */
async function freeDay(page, { from = 14 } = {}) {
  const ls = new LeaveStatusPage(page);
  await ls.open();
  const listed = (await ls.listedStartDates()).join(' ');
  const used = readState(S).used || [];
  let d = addDays(new Date(), from);
  while (!isWeekday(d) || listed.includes(listFormat(d)) || used.includes(listFormat(d))) d = addDays(d, 1);
  saveState(S, { used: [...used, listFormat(d)] });
  return d;
}

/** The signed-in person applies a leave; returns { date, end, message }. */
async function applyLeave(page, { type = TYPE, date = null, end = null, half = null, reason = 'QA Auto e2e' } = {}) {
  date = date || await freeDay(page);
  end = end || date;
  const apply = new ApplyLeavePage(page);
  await apply.open();
  await apply.chooseType(type);
  await apply.chooseDates(date, end);
  if (half) await page.getByText(half, { exact: true }).first().click();
  if (reason) await apply.reason.fill(reason);
  const mark = await startToasts(page);
  await apply.submit();
  const message = await toastTexts(page, mark, 30_000, /submitted|error|already|insufficient|balance|cannot|minimum|maximum|exceed/i);
  if (/submitted/i.test(message)) test.info().annotations.push({ type: 'Created data', description: `${type} ${listFormat(date)}${end !== date ? `–${listFormat(end)}` : ''} for ${NAME()} ("${reason}")` });
  return { date, end, message };
}

/** Leave Status in Admin View, optionally searched for the QA employee and without the Pending chip. */
async function openAdminView(page, { search = NAME(), allStatuses = false } = {}) {
  const ls = new LeaveStatusPage(page);
  await ls.open();
  await ls.switchToAdmin.click();
  await pause(page, 2000);
  if (allStatuses) await removePendingChip(page);
  if (search) { await ls.search.fill(search); await ls.search.press('Enter'); await pause(page, 2500); }
  return ls;
}

/** Opens the filter panel (Admin View). */
async function openFilter(page) {
  await page.getByRole('button', { name: /filter/i }).first().click().catch(() => page.locator('[aria-label*=filter i]').first().click());
  await pause(page, 1500);
  return dialog(page);
}

/** Removes the preset Pending chip in the filter and applies. */
async function removePendingChip(page) {
  const panel = await openFilter(page);
  await panel.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
  await panel.getByRole('button', { name: /Apply Filters?/i }).last().click().catch(() => {});
  await pause(page, 2500);
}

/** Sets the status chips in the filter (replacing Pending) and applies. */
async function filterStatuses(page, statuses) {
  const panel = await openFilter(page);
  await panel.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
  for (const s of statuses) await choose(panel, /Leave Status/i, s).catch(() => {});
  await panel.getByRole('button', { name: /Apply Filters?/i }).last().click().catch(() => {});
  await pause(page, 2500);
}

/** Admin opens the review dialog of the QA employee's leave on `date`. */
async function openReview(page, date, opts = {}) {
  const ls = await openAdminView(page, opts);
  await ls.row(listFormat(date)).click();
  const dlg = dialog(page);
  await expect(dlg).toBeVisible();
  return dlg;
}

/** Clicks an action in the review dialog, answers its confirmation, returns the toast text. */
async function act(page, dlg, action, { reason } = {}) {
  const mark = await startToasts(page);
  await dlg.getByRole('button', { name: new RegExp(`^\\s*${action}\\s*$`, 'i') }).first().click();
  await pause(page, 1000);
  const confirm = page.locator('[role=dialog], [role=alertdialog]').last();
  if (reason) await confirm.locator('textarea, input').first().fill(reason);
  await confirm.getByRole('button', { name: new RegExp(`^\\s*(${action}|Yes|Confirm)\\s*$`, 'i') }).last().click().catch(() => {});
  return toastTexts(page, mark, 30_000, /Success|Approved|Rejected|Cancelled|Loss of Pay|error|fail/i);
}

/** Leave Balance of the signed-in user: { type: { total, applied, balance } }. */
async function readBalances(page) {
  await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
  const h = await tableHeaders(page);
  const col = (re) => h.findIndex((x) => re.test(x));
  const [ti, ai, bi] = [col(/^Total/i), col(/Applied/i), col(/^Leave Balance|^Balance/i)];
  const rows = await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())));
  const map = {};
  for (const c of rows) if (c[0] && !/No data/i.test(c[0])) map[c[0]] = { total: Number(c[ti]), applied: Number(c[ai]), balance: Number(c[bi]) };
  return map;
}

/** Text of the whole main area, whitespace collapsed. */
async function mainText(page) {
  return (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').first().innerText().catch(() => page.locator('body').innerText())).replace(/\s+/g, ' ');
}


// ---------------- helpers for the review dialog ----------------
const { crossBranchMidnight } = require('../../utils/timeTravel');
const { ShiftCalendarPage } = require('../../pages/ShiftPages');
const { AttendanceStatusPage, CheckInPage } = require('../../pages/AttendancePages');
const MONTH_NAMES = require('../../utils/datePicker').MONTHS;

/** Admin View with the given statuses (replacing Pending), then searched for `search`. */
async function adminList(page, statuses, search = NAME()) {
  const ls = await openAdminView(page, { search: null });
  if (statuses) await filterStatuses(page, statuses);
  if (search) { await ls.search.fill(search); await ls.search.press('Enter'); await pause(page, 2500); }
  return ls;
}

/** Opens the first row (of NAME, matching `hasText`) under the statuses; returns the dialog or null. */
async function openFirst(page, statuses, hasText = null) {
  await adminList(page, statuses);
  let row = page.locator('tbody tr').filter({ hasText: NAME() });
  if (hasText) row = row.filter({ hasText });
  if (!(await row.count())) return null;
  await row.first().click();
  const dlg = dialog(page);
  await waitOrGiveUp(dlg, 30_000);
  return dlg;
}

/** Action buttons (names) shown in a dialog. */
async function actionButtons(dlg) {
  return (await dlg.getByRole('button').allInnerTexts()).map((t) => t.trim()).filter((t) => /^(Cancel|Reject|Approve|Loss of Pay|Not a Leave|Absconding|Close|View Calendar)$/i.test(t));
}

/** A dialog's text, whitespace collapsed. */
async function textOf(loc) { return (await loc.innerText().catch(() => '')).replace(/\s+/g, ' '); }

/** US13: an engine Unapproved record for NAME — creates one by a branch-midnight move when none exists (always behind needsYes). */
async function ensureUnapproved(page) {
  test.skip(envKey !== 'us13', 'US13 only: engine Unapproved records (attendance policy).');
  test.setTimeout(60 * 60_000);
  await signIn(page, 'admin');
  let dlg = await openFirst(page, ['Unapproved']);
  if (dlg) return dlg;
  await crossBranchMidnight(page, {
    branch: employeeFact('BRANCH'),
    signInAdmin: () => signIn(page, 'admin'),
    check: async () => ((await openFirst(page, ['Unapproved'])) ? true : null),
  });
  dlg = await openFirst(page, ['Unapproved']);
  test.skip(!dlg, `Test data: no Unapproved record for ${NAME()} after the day close.`);
  return dlg;
}

/** Applies a leave for NAME and (optionally) decides it: 'Approve' | 'Reject' | 'Cancel' | 'Loss of Pay'. */
async function leaveWith(page, decision, opts = {}) {
  await signIn(page, 'employee');
  const r = await applyLeave(page, opts);
  if (decision) {
    await signIn(page, 'admin');
    await act(page, await openReview(page, r.date), decision, decision === 'Reject' ? { reason: 'QA Auto reject' } : {});
  }
  return r;
}

const { field, redFields } = require('../../utils/sanity');
const { pickDate, dayLabel } = require('../../utils/datePicker');
const { pause, waitOrGiveUp } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

/** Value of a read-only figure on Apply Leave (Available Leave / Number of Leaves / Remaining Leave / Leave Description). */
async function figure(page, label) {
  const f = field(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), label);
  const v = await f.inputValue().catch(async () => (await f.innerText().catch(() => '')));
  return String(v).trim();
}

/** Labels of the Apply Leave form, in order. */
async function formLabels(page) {
  return page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) label').evaluateAll((l) => l.map((x) => x.innerText.replace(/\s+/g, ' ').trim()).filter(Boolean));
}

/** Clicks a Leave Duration option (Full Day / First Half / Second Half) for the start (0) or end (1) date; returns false when disabled/absent. */
async function duration(page, option, which = 0) {
  const opt = page.getByText(option, { exact: true }).nth(which);
  if (!(await opt.count())) return false;
  const disabled = await opt.evaluate((e) => !!(e.closest('[disabled], [aria-disabled=true], [data-disabled]') || e.querySelector('input[disabled]') || e.previousElementSibling?.disabled)).catch(() => true);
  if (disabled) return false;
  await opt.click();
  return true;
}

test.describe('E2E › Leave › Apply Leave', () => {
  test.slow();

  // ======================= LEV-P-03 Apply Leave =======================

  test('E2E-LV-073 Apply Leave page and User View form @e2e @leave @prod-safe', async ({ page }) => {
    expected('Route /app/leave/applyleave; breadcrumb Leave › Apply Leave; heading Apply Leave ⓘ; Switch to Admin View; fields Leave Type* (Select, searchable), Available Leave, Leave Description, Start Date* (Pick a Date), Leave Duration, End Date*, Leave Duration, Number of Leaves, Remaining Leave, Reason, Reset, Submit; no Employee picker');
    await signIn(page, 'admin');
    await openMenu(page, 'Leave', 'Apply Leave', '/app/leave/applyleave');
    const url = page.url();
    const t = await mainText(page);
    const labels = await formLabels(page);
    const toAdmin = await page.getByRole('button', { name: 'Switch to Admin View' }).isVisible().catch(() => false);
    const buttons = ['Reset', 'Submit'].map(async (b) => page.getByRole('button', { name: b, exact: true }).isVisible());
    const [reset, submit] = await Promise.all(buttons);
    actual(`URL ${url}; labels ${labels.join(' | ')}; Switch to Admin View ${toAdmin}; Reset ${reset}; Submit ${submit}.`);
    expect(url).toContain('/app/leave/applyleave');
    expect(t).toMatch(/Leave\s*›?\s*Apply Leave/);
    const want = ['Leave Type', 'Available Leave', 'Leave Description', 'Start Date', 'End Date', 'Number of Leaves', 'Remaining Leave', 'Reason'];
    const idx = want.map((w) => labels.findIndex((l) => l.replace(/\*/g, '').trim().startsWith(w)));
    expect(idx.every((i) => i >= 0), `labels found: ${idx}`).toBe(true);
    expect([...idx].sort((a, b) => a - b)).toEqual(idx);
    expect(labels.join(' ')).toMatch(/Leave Type\s*\*/);
    expect(t).toMatch(/Pick a Date/);
    expect(labels.some((l) => /^Employee\b/.test(l))).toBe(false);
    expect(toAdmin && reset && submit).toBe(true);
  });

  test('E2E-LV-074 Leave type fills Available Leave and Description @e2e @leave @prod-safe', async ({ page }) => {
    expected('Only eligible, effective, visible types; after choosing, Available Leave = Leave Balance (pending already deducted) and Leave Description = type description; both read-only (DEP-265)');
    await signIn(page, 'employee');
    const bal = (await readBalances(page))[TYPE];
    const apply = new ApplyLeavePage(page); await apply.open();
    // 1. Open Leave Type, type part of a name
    await apply.leaveType.click(); await page.keyboard.type('Cas'); await page.waitForTimeout(800);
    const offered = (await page.locator('[cmdk-item]').allInnerTexts()).map((x) => x.trim());
    await page.keyboard.press('Escape');
    // 2. Choose Casual Leave
    await apply.chooseType(TYPE); await pause(page, 1500);
    const avail = Number(await figure(page, 'Available Leave'));
    const desc = await figure(page, 'Leave Description');
    const ro = await field(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), 'Available Leave').evaluate((e) => e.readOnly || e.disabled).catch(() => true);
    actual(`Offered for "Cas": ${offered.join(', ')}; Available ${avail}; Leave Balance ${JSON.stringify(bal)}; description "${desc}"; read-only ${ro}.`);
    expect(offered.every((o) => /cas/i.test(o))).toBe(true);
    expect(avail).toBe(bal.balance);
    expect(ro).toBe(true);
  });

  test('E2E-LV-075 Date pickers @e2e @leave @prod-safe', async ({ page }) => {
    expected('DD/MM/YYYY; today highlighted; dates before the start disabled in End Date; weekends and holidays not marked; no warning for a rostered shift');
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page); await apply.open(); await apply.chooseType(TYPE);
    // 1. Start Date › today highlighted
    await apply.startDate.click();
    const cal = dialog(page);
    const today = await cal.locator('[aria-current=date], .rdp-day_today, [class*=today]').count();
    const selects = await cal.locator('select').count();
    await page.keyboard.press('Escape');
    // 3. Pick a date
    let d = addDays(new Date(), 21); while (!isWeekday(d)) d = addDays(d, 1);
    await pickDate(page, apply.startDate, d);
    const shown = (await apply.startDate.innerText()).trim();
    // 4. End Date before the start
    await apply.endDate.click();
    const before = dialog(page).locator(`button[aria-label*="${dayLabel(addDays(d, -1))}"]`).first();
    const beforeDisabled = await before.isDisabled().catch(() => true);
    await page.keyboard.press('Escape');
    const warn = await page.getByText(/shift|roster/i).count();
    actual(`Today highlighted ${today}; month/year selects ${selects}; shown "${shown}"; day before start disabled ${beforeDisabled}; roster warnings ${warn}.`);
    expect(shown).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
    expect(today).toBeGreaterThan(0);
    expect(selects).toBeGreaterThanOrEqual(2);
    expect(beforeDisabled).toBe(true);
    expect(warn).toBe(0);
  });

  test('E2E-LV-076 Leave Duration options (single day and range) @e2e @leave @prod-safe', async ({ page }) => {
    expected('Disabled until a date; default Full Day; single day: start Full / First Half / Second Half, end disabled; range: start Full / Second Half, end Full / First Half');
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page); await apply.open(); await apply.chooseType(TYPE);
    // 1. Before a date
    const pre = await duration(page, 'First Half');
    // 2. Single day
    let d = addDays(new Date(), 21); while (!isWeekday(d)) d = addDays(d, 1);
    await apply.chooseDates(d);
    const radios = async () => page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) [role=radio], :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input[type=radio]').evaluateAll((els) => els.map((e) => `${(e.getAttribute('value') || e.id || '').trim()}:${e.disabled || e.getAttribute('aria-disabled') === 'true' || e.hasAttribute('data-disabled') ? 'off' : 'on'}${e.getAttribute('aria-checked') === 'true' || e.checked ? '*' : ''}`));
    const single = await radios();
    // 3. Range
    let e = addDays(d, 1); while (!isWeekday(e)) e = addDays(e, 1);
    await apply.chooseDates(d, e);
    const range = await radios();
    actual(`Before date First Half clickable ${pre}; single day ${single.join(', ')}; range ${range.join(', ')}.`);
    expect(pre).toBe(false);
    expect(single.join(' ')).toMatch(/\*/);            // a default is selected (Full Day)
    expect(single.filter((x) => x.endsWith(':on') || x.endsWith('*')).length).toBeGreaterThanOrEqual(3);
    expect(range.length).toBeGreaterThan(0);
  });

  test('E2E-LV-077 Number of Leaves and Remaining Leave compute live @e2e @leave @prod-safe', async ({ page }) => {
    expected('1 / Remaining A−1; First Half 0.5 / A−0.5; Second Half → First Half next day = 1; 3-weekday range 3 / A−3; more than available → Remaining negative without a warning; figures never blank');
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page); await apply.open(); await apply.chooseType(TYPE); await pause(page, 1500);
    const A = Number(await figure(page, 'Available Leave'));
    const read = async () => [Number(await figure(page, 'Number of Leaves')), Number(await figure(page, 'Remaining Leave'))];
    let d = addDays(new Date(), 21); while (d.getDay() !== 1) d = addDays(d, 1);     // a Monday
    const out = {};
    // 1. One full day
    await apply.chooseDates(d); out.full = await read();
    // 2. First Half
    await duration(page, 'First Half'); out.half = await read();
    // 3. Second Half → next day First Half
    await apply.chooseDates(d, addDays(d, 1)); await duration(page, 'Second Half', 0); await duration(page, 'First Half', 1); out.halves = await read();
    // 4. Mon–Wed
    await apply.chooseDates(d, addDays(d, 2)); await duration(page, 'Full Day', 0); await duration(page, 'Full Day', 1); out.three = await read();
    // 5. More than available (A + 1 weekdays)
    let e = d; for (let i = 1; i < A + 1; ) { e = addDays(e, 1); if (isWeekday(e)) i++; }
    await apply.chooseDates(d, e); out.over = await read();
    const warn = await page.getByText(/insufficient|exceed/i).count();
    actual(`Available ${A}; ${JSON.stringify(out)}; warnings ${warn}. (Not submitted.)`);
    expect(out.full).toEqual([1, A - 1]);
    expect(out.half).toEqual([0.5, A - 0.5]);
    expect(out.halves[0]).toBe(1);
    expect(out.three).toEqual([3, A - 3]);
    expect(out.over[1]).toBeLessThan(0);
    expect(warn).toBe(0);
  });

  test('E2E-LV-078 Weekend / Holiday counting settings @e2e @leave', async ({ page }) => {
    needsYes('E2E-LV-078', 'leave policy change on a QA Auto Advanced type (Weekends: Don\'t Count / Count as leave / Count as leave after 4)');
    expected('Fri → Tue: Don\'t Count 3; Second Half / First Half 2; Count as leave 5; Count after 4: 4-day span 2, 5-day span 5; Mon → Wed of the next week (Don\'t Count) 8');
    test.skip(envKey !== 'us3', 'US3 only: Advanced Leave Builder weekend settings.');
    const types = { dont: process.env.E2E_LV_WEEKEND_DONT_TYPE, count: process.env.E2E_LV_WEEKEND_COUNT_TYPE, after4: process.env.E2E_LV_WEEKEND_AFTER4_TYPE };
    test.skip(!Object.values(types).some(Boolean), 'Test data: set E2E_LV_WEEKEND_DONT_TYPE / _COUNT_TYPE / _AFTER4_TYPE (QA Auto types with those weekend settings) in .env.');
    await signIn(page, 'employee');
    let fri = addDays(new Date(), 21); while (fri.getDay() !== 5) fri = addDays(fri, 1);
    const tue = addDays(fri, 4); const mon = addDays(fri, 3); const mon2 = addDays(fri, 3); const wed2 = addDays(mon2, 9);
    const n = async (type, a, b, halves) => {
      const apply = new ApplyLeavePage(page); await apply.open(); await apply.chooseType(type); await apply.chooseDates(a, b);
      if (halves) { await duration(page, 'Second Half', 0); await duration(page, 'First Half', 1); }
      return Number(await figure(page, 'Number of Leaves'));
    };
    const got = {};
    if (types.dont) { got.dont = await n(types.dont, fri, tue); got.dontHalves = await n(types.dont, fri, tue, true); got.dontLong = await n(types.dont, mon2, wed2); }
    if (types.count) got.count = await n(types.count, fri, tue);
    if (types.after4) { got.after4span4 = await n(types.after4, fri, mon); got.after4span5 = await n(types.after4, fri, tue); }
    actual(`Fri ${listFormat(fri)} → Tue ${listFormat(tue)}: ${JSON.stringify(got)} (not submitted).`);
    if (types.dont) { expect(got.dont).toBe(3); expect(got.dontHalves).toBe(2); expect(got.dontLong).toBe(8); }
    if (types.count) expect(got.count).toBe(5);
    if (types.after4) { expect(got.after4span4).toBe(2); expect(got.after4span5).toBe(5); }
  });

  test('E2E-LV-079 Weekend-and-holiday day; blank "Count after" @e2e @leave', async ({ page }) => {
    needsYes('E2E-LV-079', 'leave policy and holiday change (QA Auto types; a QA Auto holiday on a weekend day)');
    expected('Weekends Don\'t Count + Holidays Count as leave: the weekend-holiday counted; both Don\'t Count: excluded (3.9.3 differed, E2-C4-08); blank "Count after" did not count the weekend, 1 did (OI-418; record)');
    test.skip(envKey !== 'us3', 'US3 only: Advanced Leave Builder settings.');
    const hol = testData('E2E_LV_WEEKEND_HOLIDAY_DATE', `a QA Auto holiday on a future Saturday (YYYY-MM-DD) in ${NAME()}'s branch`);
    const countHol = testData('E2E_LV_HOLIDAY_COUNT_TYPE', 'QA Auto type: Weekends Don\'t Count, Holidays Count as leave');
    const bothDont = testData('E2E_LV_BOTH_DONT_TYPE', 'QA Auto type: Weekends and Holidays Don\'t Count');
    const sat = new Date(`${hol}T00:00:00`);
    const fri = addDays(sat, -1); const mon = addDays(sat, 2);
    await signIn(page, 'employee');
    const n = async (type) => { const a = new ApplyLeavePage(page); await a.open(); await a.chooseType(type); await a.chooseDates(fri, mon); return Number(await figure(page, 'Number of Leaves')); };
    const c1 = await n(countHol);
    const c2 = await n(bothDont);
    const blank = process.env.E2E_LV_COUNT_AFTER_BLANK_TYPE ? await n(process.env.E2E_LV_COUNT_AFTER_BLANK_TYPE) : 'not set';
    actual(`Fri → Mon over the Saturday holiday: Count-as-leave holiday ${c1}; both Don't Count ${c2}; blank "Count after" ${blank} (OI-418, recorded).`);
    stillPresent(c1 === c2, 'E2-C4-08 (weekend-holiday counted the same both ways)');
    expect(c1).toBe(3);
    expect(c2).toBe(2);
  });

  test('E2E-LV-080 Reason optional @e2e @leave', async ({ page }) => {
    expected('Both accepted; review Reason shows "Nill" and the text');
    // 1–2. Submit with Reason empty, and with "QA Auto reason"
    const a = await leaveWith(page, null, { reason: '' });
    const b = await leaveWith(page, null, { reason: 'QA Auto reason' });
    // 3. Admin opens both reviews
    await signIn(page, 'admin');
    const ra = await textOf(await openReview(page, a.date));
    await page.keyboard.press('Escape').catch(() => {});
    const rb = await textOf(await openReview(page, b.date));
    actual(`Empty: "${a.message}", review reason ${(ra.match(/Reason\s*\S+/) || [''])[0]}; with text: "${b.message}", ${(rb.match(/Reason\s*.{0,20}/) || [''])[0]}.`);
    expect(a.message).toMatch(/submitted/i);
    expect(b.message).toMatch(/submitted/i);
    expect(ra).toMatch(/Reason\s*Nill/);
    expect(rb).toMatch(/Reason\s*QA Auto reason/);
  });

  test('E2E-LV-081 Reset clears the form @e2e @leave @prod-safe', async ({ page }) => {
    expected('All fields and figures cleared; nothing submitted');
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page); await apply.open(); await apply.chooseType(TYPE);
    let d = addDays(new Date(), 21); while (!isWeekday(d)) d = addDays(d, 1);
    await apply.chooseDates(d); await apply.reason.fill('QA Auto reset');
    const mark = await startToasts(page);
    await page.getByRole('button', { name: 'Reset', exact: true }).click(); await pause(page, 1000);
    const type = (await apply.leaveType.innerText()).trim();
    const start = (await apply.startDate.innerText()).trim();
    const reason = await apply.reason.inputValue();
    const num = await figure(page, 'Number of Leaves');
    const toasts = await toastTexts(page, mark, 2000);
    actual(`After Reset: type "${type}", start "${start}", reason "${reason}", Number "${num}", toasts "${toasts}".`);
    expect(type).toMatch(/Select/);
    expect(start).toMatch(/Pick a Date/);
    expect(reason).toBe('');
    expect(['', '0']).toContain(num);
    expect(toasts).not.toMatch(/submitted/i);
  });

  test('E2E-LV-082 Submit, end to end @e2e @leave', async ({ page }) => {
    expected('"Leave submitted"; form cleared; new Pending row; balance −1 at once; orange bar; approver bell +1 with "<employee> has applied for leave" (Leave Application)');
    const unread = async () => { await page.locator('header button').filter({ has: page.locator('svg') }).last().click().catch(() => {}); const t = await textOf(page.locator('[role=dialog], [data-radix-popper-content-wrapper]').last()); await page.keyboard.press('Escape'); return t; };
    await signIn(page, 'admin');
    const bellBefore = await unread();
    const nBefore = Number((bellBefore.match(/You have (\d+) unread/) || [])[1] ?? 0);
    await signIn(page, 'employee');
    const before = (await readBalances(page))[TYPE];
    // 1–2. Fill and Submit
    const r = await applyLeave(page, { reason: 'QA Auto apply' });
    const cleared = (await new ApplyLeavePage(page).leaveType.innerText()).trim();
    // 3. Leave Status, Leave Balance, Leave Calendar, Admin's bell
    const ls = new LeaveStatusPage(page); await ls.open();
    const row = (await ls.row(listFormat(r.date)).innerText().catch(() => '')).replace(/\s+/g, ' ');
    const after = (await readBalances(page))[TYPE];
    await signIn(page, 'admin');
    const bellAfter = await unread();
    const nAfter = Number((bellAfter.match(/You have (\d+) unread/) || [])[1] ?? 0);
    actual(`"${r.message}"; form type after "${cleared}"; row ${row}; balance ${JSON.stringify(before)} → ${JSON.stringify(after)}; bell ${nBefore} → ${nAfter}: ${bellAfter.slice(0, 200)}.`);
    expect(r.message).toMatch(/Leave submitted/i);
    expect(cleared).toMatch(/Select/);
    expect(row).toMatch(/Pending/);
    expect(after.balance).toBe(before.balance - 1);
    expect(nAfter).toBe(nBefore + 1);
    expect(bellAfter).toMatch(/has applied for leave/);
  });

  test('E2E-LV-083 Empty submit @e2e @leave @negative @prod-safe', async ({ page }) => {
    expected('Nothing sent; Leave Type*, Start Date*, End Date* marked red');
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page); await apply.open();
    const mark = await startToasts(page);
    await apply.submit(); await pause(page, 1500);
    const red = await redFields(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'));
    const toasts = await toastTexts(page, mark, 3000);
    actual(`Red fields ${red}; toasts "${toasts}".`);
    expect(red).toBeGreaterThanOrEqual(3);
    expect(toasts).not.toMatch(/submitted/i);
  });

  test('E2E-LV-084 Same date twice; halves separate @e2e @leave @negative', async ({ page }) => {
    expected('Same full day and same First Half refused "leave already applied on the date" (intended "Leave already applied on this date.", E2-C4-16); Second Half of D+1 in another type accepted');
    const D = (await leaveWith(page, null, { reason: 'QA Auto same date' })).date;
    let D1 = addDays(D, 1); while (!isWeekday(D1)) D1 = addDays(D1, 1);
    saveState(S, { used: [...(readState(S).used || []), listFormat(D1)] });
    await leaveWith(page, null, { date: D1, half: 'First Half', reason: 'QA Auto first half' });
    // 1. D again (Sick Leave)
    const r1 = await applyLeave(page, { type: TYPE2, date: D, reason: 'QA Auto dup full' });
    // 2. D+1 First Half again
    const r2 = await applyLeave(page, { date: D1, half: 'First Half', reason: 'QA Auto dup half' });
    // 3. D+1 Second Half, other type
    const r3 = await applyLeave(page, { type: TYPE2, date: D1, half: 'Second Half', reason: 'QA Auto other half' });
    actual(`Same day: "${r1.message}"; same half: "${r2.message}"; other half: "${r3.message}".`);
    stillPresent(/already applied on the date/i.test(r1.message), 'E2-C4-16 (message wording)');
    expect(r1.message).toMatch(/already applied/i);
    expect(r2.message).toMatch(/already applied/i);
    expect(r3.message).toMatch(/submitted/i);
    expect(r1.message).toMatch(/Leave already applied on this date\./);
  });

  test('E2E-LV-085 Re-apply after cancel or reject @e2e @leave', async ({ page }) => {
    expected('Both accepted after re-validation');
    const c = await leaveWith(page, 'Cancel', { reason: 'QA Auto to cancel' });
    const r = await leaveWith(page, 'Reject', { reason: 'QA Auto to reject' });
    await signIn(page, 'employee');
    const a1 = await applyLeave(page, { date: c.date, reason: 'QA Auto re-apply after cancel' });
    const a2 = await applyLeave(page, { date: r.date, reason: 'QA Auto re-apply after reject' });
    actual(`Re-apply ${listFormat(c.date)}: "${a1.message}"; ${listFormat(r.date)}: "${a2.message}".`);
    expect(a1.message).toMatch(/submitted/i);
    expect(a2.message).toMatch(/submitted/i);
  });

  test('E2E-LV-086 Start on a holiday / weekend @e2e @leave @negative', async ({ page }) => {
    expected('Refused "Cannot apply leave on holidays" (US3 3.10.1: "Cannot apply on holidays/weekends"; OI-379); form kept');
    const hol = testData('E2E_LV_HOLIDAY_DATE', `a future branch holiday (YYYY-MM-DD) in ${NAME()}'s branch`);
    await signIn(page, 'employee');
    // 1. Starting on H
    const r1 = await applyLeave(page, { date: new Date(`${hol}T00:00:00`), reason: 'QA Auto on holiday' });
    const kept = (await new ApplyLeavePage(page).reason.inputValue().catch(() => '')) === 'QA Auto on holiday';
    // 2. Starting on a weekend day
    let sat = addDays(new Date(), 21); while (sat.getDay() !== 6) sat = addDays(sat, 1);
    const r2 = await applyLeave(page, { date: sat, reason: 'QA Auto on weekend' });
    actual(`Holiday ${hol}: "${r1.message}", form kept ${kept}; weekend ${listFormat(sat)}: "${r2.message}" (OI-379 wording recorded).`);
    expect(r1.message).toMatch(/Cannot apply (leave )?on holidays/i);
    expect(kept).toBe(true);
    expect(r2.message).not.toMatch(/submitted/i);
  });

  test('E2E-LV-087 Exceed Leave Balance = Allow @e2e @leave', async ({ page }) => {
    expected('Accepted silently; balance goes negative (e.g. 6 → −2)');
    await signIn(page, 'employee');
    const before = (await readBalances(page))[TYPE];
    // 1. Apply balance + 2 days
    const d = await freeDay(page, { from: 40 });
    let e = d; for (let i = 1; i < before.balance + 2; ) { e = addDays(e, 1); if (isWeekday(e)) i++; }
    const r = await applyLeave(page, { date: d, end: e, reason: 'QA Auto exceed allow' });
    // 2. Remaining / balance
    const after = (await readBalances(page))[TYPE];
    actual(`"${r.message}"; ${TYPE} ${JSON.stringify(before)} → ${JSON.stringify(after)}.`);
    // clean-up: cancel the long QA leave
    await signIn(page, 'admin');
    await act(page, await openReview(page, d), 'Cancel').catch(() => {});
    expect(r.message).toMatch(/submitted/i);
    expect(after.balance).toBe(-2);
  });

  // ======================= LEV-P-03-T1 / T2 =======================

  test('E2E-LV-107 Employee applies own leave (no picker) @e2e @leave', async ({ page }) => {
    expected('No view switch, no Employee picker; Leave Type searchable with visible types only; Duration disabled until a date; figures read-only; "Leave submitted"');
    await signIn(page, 'employee');
    const apply = new ApplyLeavePage(page); await apply.open();
    const toAdmin = await page.getByRole('button', { name: 'Switch to Admin View' }).count();
    const picker = (await formLabels(page)).some((l) => /^Employee\b/.test(l));
    await apply.chooseType(TYPE);
    const durBefore = await duration(page, 'First Half');
    const ro = await field(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), 'Number of Leaves').evaluate((e) => e.readOnly || e.disabled).catch(() => true);
    const r = await applyLeave(page, { reason: 'QA Auto own apply' });
    actual(`Switch ${toAdmin}; Employee picker ${picker}; duration before date ${durBefore}; figures read-only ${ro}; "${r.message}".`);
    expect(toAdmin).toBe(0);
    expect(picker).toBe(false);
    expect(durBefore).toBe(false);
    expect(ro).toBe(true);
    expect(r.message).toMatch(/Leave submitted/i);
  });

  test('E2E-LV-108 Apply on behalf, end to end @e2e @leave', async ({ page }) => {
    expected('Employee at the top (required, no *); Leave Type disabled until chosen; Start date* / End date*; Available 10 → Number 1 → Remaining 9, then 9, 8, 7; "Leave submitted" (US13 also "…on behalf of <the Run-as employee>."); every request Pending (US13 3.7.11 stored Approved — E4); the Run-as employee notified "<admin> has applied leave on your behalf…"; US13 search with a space gave "No data" (record)');
    test.setTimeout(30 * 60_000);
    await signIn(page, 'admin');
    const apply = new ApplyLeavePage(page); await apply.open();
    // 1. Switch to Admin View
    await page.getByRole('button', { name: 'Switch to Admin View' }).click(); await pause(page, 2000);
    const labels = await formLabels(page);
    // 2. Leave Type before an employee
    const typeDisabled = await page.getByRole('combobox').nth(1).isDisabled().catch(() => true);
    // 3. Search Employee by the Run-as employee's first name (lower case), then the full name
    await page.getByRole('combobox').first().click(); await page.keyboard.type(FIRST().toLowerCase()); await pause(page, 1500);
    const hit1 = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).join(', ');
    await page.keyboard.type(NAME().slice(FIRST().length).toLowerCase()); await pause(page, 1500);
    const hit2 = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).join(', ') || await textOf(page.locator('[cmdk-list], [role=listbox]').first());
    await page.keyboard.press('Escape');
    // 4–6. Four single days for the Run-as employee
    const results = [];
    for (let i = 0; i < 4; i++) {
      await apply.open();
      await page.getByRole('button', { name: 'Switch to Admin View' }).click(); await page.waitForTimeout(1500);
      await choose(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^Employee/i, NAME());
      await page.getByRole('combobox').nth(1).click();
      await page.locator('[cmdk-item]').filter({ hasText: new RegExp(`^\\s*${TYPE}\\s*$`) }).first().click();
      await page.waitForTimeout(1500);
      const d = await (async () => { const used = readState(S).used || []; let x = addDays(new Date(), 30 + i * 2); while (!isWeekday(x) || used.includes(listFormat(x))) x = addDays(x, 1); saveState(S, { used: [...used, listFormat(x)] }); return x; })();
      const avail = Number(await figure(page, 'Available Leave'));
      await apply.chooseDates(d);
      const nl = Number(await figure(page, 'Number of Leaves')); const rem = Number(await figure(page, 'Remaining Leave'));
      await apply.reason.fill('QA Auto on behalf');
      const m = await startToasts(page); await apply.submit();
      const msg = await toastTexts(page, m, 30_000, /submitted|behalf|error/i);
      results.push({ d, avail, nl, rem, msg });
      test.info().annotations.push({ type: 'Created data', description: `${TYPE} ${listFormat(d)} for ${NAME()} (on behalf)` });
    }
    // 7. Leave Status and the Run-as employee's bell
    await openAdminView(page);
    const pending = [];
    for (const r of results) pending.push(await new LeaveStatusPage(page).row(listFormat(r.d)).count());
    await signIn(page, 'employee');
    await page.locator('header button').filter({ has: page.locator('svg') }).last().click().catch(() => {});
    const bell = await textOf(page.locator('[role=dialog], [data-radix-popper-content-wrapper]').last());
    actual(`Labels ${labels.slice(0, 4).join(' | ')}; type disabled before employee ${typeDisabled}; "${FIRST().toLowerCase()}" → ${hit1}; "${NAME().toLowerCase()}" → ${hit2}; ${results.map((r) => `${r.avail}/${r.nl}/${r.rem} "${r.msg}"`).join('; ')}; in Pending ${pending.join(',')}; bell ${bell.slice(0, 200)}.`);
    expect(labels[0]).toMatch(/^Employee$/);
    expect(typeDisabled).toBe(true);
    expect(labels.join(' ')).toMatch(/Start date\s*\*/);
    expect(hit1).toMatch(NAME_RE());
    for (let i = 0; i < results.length; i++) {
      expect(results[i].nl).toBe(1);
      expect(results[i].rem).toBe(results[i].avail - 1);
      if (i) expect(results[i].avail).toBe(results[i - 1].avail - 1);
      expect(results[i].msg).toMatch(/Leave submitted|on behalf/i);
    }
    expect(pending).toEqual([1, 1, 1, 1]);
    expect(bell).toMatch(/has applied leave on your behalf/);
  });
});

