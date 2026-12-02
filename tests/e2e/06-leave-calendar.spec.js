// ------------------------------------------------------------------
// E2E — Leave › Leave Calendar (E2E-LV-110…118), approved 29-Nov-2026
// (Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md § Part: Leave; manual C04_Leave LEV-P-04, -T1, -T2, -M1).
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

let TYPE = '';   // a leave type the Run-as Employee holds a balance in: the organisation's own (Test Data "Leave type", else found / created) - never a fixed name (2-Dec-2026)
useTenantLeaveTypes(test, 1, ([t]) => { TYPE = t; });
/** The Run-as employee's name; skips the test as a test-data issue when it is missing. */
const NAME = () => needEmployee('NAME');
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
const { pause, waitOrGiveUp } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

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

/** Opens Leave Calendar (optionally Admin View) and moves to the month of `date`. */
async function openCalendar(page, { admin = false, date = null } = {}) {
  await openMenu(page, 'Leave', 'Leave Calendar', '/app/leave/leaveCalendar');
  if (admin) { await page.getByRole('button', { name: 'Switch to Admin View' }).click(); await pause(page, 2500); }
  if (date) await toMonth(page, date);
}

/** Moves the calendar to the month of `date`. */
async function toMonth(page, date) {
  const want = `${MONTH_NAMES[date.getMonth()]} ${date.getFullYear()}`;
  for (let i = 0; i < 30 && !(await heading(page)).includes(want); i++) {
    const back = date < new Date(new Date().getFullYear(), new Date().getMonth(), 1);
    await page.getByRole('button', { name: back ? /^(Back|Previous|‹|<)$/ : /^(Next|›|>)$/ }).first().click(); await page.waitForTimeout(1500);
  }
}

/** The month heading text (e.g. "November 2026"). */
async function heading(page) {
  return ((await mainText(page)).match(new RegExp(`(${MONTH_NAMES.join('|')}) \\d{4}`)) || [''])[0];
}

/** Bars shown in the month: { t, bg }. */
async function bars(page) {
  return page.locator('.rbc-event').evaluateAll((els) => els.map((e) => ({ t: e.innerText.replace(/\s+/g, ' ').trim(), bg: getComputedStyle(e).backgroundColor })));
}

/** Ticks / unticks a checkbox in the left panel by its label. */
async function setBox(page, label, on) {
  const box = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByRole('checkbox', { name: new RegExp(`^\\s*${label}\\s*$`, 'i') }).first()
    .or(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) label').filter({ hasText: new RegExp(`^\\s*${label}\\s*$`, 'i') }).locator('xpath=preceding-sibling::*[1] | descendant::*[@role="checkbox"]').first());
  const checked = (await box.getAttribute('aria-checked').catch(() => null)) === 'true' || (await box.getAttribute('data-state').catch(() => null)) === 'checked' || await box.isChecked().catch(() => false);
  if (checked !== on) { await box.click(); await pause(page, 1500); }
  return checked;
}

test.describe('E2E › Leave › Leave Calendar', () => {
  test.slow();

  // ======================= LEV-P-04 Leave Calendar =======================

  test('E2E-LV-110 Calendar page, defaults and navigation @e2e @leave @prod-safe', async ({ page }) => {
    expected('Route /app/leave/leaveCalendar; breadcrumb Leave › Leave Calendar; heading ⓘ; Switch to Admin View; LABELS Approved (teal, ticked), Rejected (unticked), Pending (orange, ticked), Cancelled (unticked); Leave Types unticked; month heading; Sunday-first grid with full day names; today highlighted; › from Dec 2026 → Jan 2027; calendar icon returns to the current month; User View shows own leave only');
    await signIn(page, 'admin');
    await openCalendar(page);
    const url = page.url();
    const t = await mainText(page);
    const ticks = {};
    for (const l of ['Approved', 'Rejected', 'Pending', 'Cancelled']) {
      const box = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByRole('checkbox', { name: new RegExp(`^\\s*${l}\\s*$`) }).first();
      ticks[l] = (await box.getAttribute('aria-checked').catch(() => null)) === 'true' || (await box.getAttribute('data-state').catch(() => null)) === 'checked' || await box.isChecked().catch(() => false);
    }
    const days = await page.locator('.rbc-header').allInnerTexts();
    const today = await page.locator('.rbc-today').count();
    const now = await heading(page);
    // 4. › from December, then ‹
    await toMonth(page, new Date(2026, 11, 1));
    await page.getByRole('button', { name: /^(Next|›|>)$/ }).first().click(); await pause(page, 1500);
    const jan = await heading(page);
    await page.getByRole('button', { name: /^(Back|Previous|‹|<)$/ }).first().click(); await pause(page, 1500);
    const dec = await heading(page);
    // 5. Calendar icon → current month
    await page.getByRole('button', { name: /today|calendar/i }).first().click().catch(() => page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) button:has(svg)').first().click());
    await pause(page, 1500);
    const back = await heading(page);
    const own = new Set((await bars(page)).map((b) => b.t));
    actual(`URL ${url}; ticks ${JSON.stringify(ticks)}; headers ${days.join(', ')}; today cells ${today}; heading ${now}; Dec › ${jan}; ‹ ${dec}; icon → ${back}; bars ${[...own].slice(0, 5).join(' | ')}.`);
    expect(url).toMatch(/\/app\/leave\/leaveCalendar/i);
    expect(t).toMatch(/Leave\s*›?\s*Leave Calendar/);
    expect(t).toMatch(/Switch to Admin View/);
    expect(t).toMatch(/LABELS/i);
    expect(t).toMatch(/Leave Types/);
    expect(ticks).toEqual({ Approved: true, Rejected: false, Pending: true, Cancelled: false });
    expect(days.map((d) => d.trim())).toEqual(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']);
    expect(today).toBeGreaterThan(0);
    expect(jan).toBe('January 2027');
    expect(dec).toBe('December 2026');
    expect(back).toBe(now);
  });

  test('E2E-LV-111 Status labels filter and colours @e2e @leave @prod-safe', async ({ page }) => {
    expected('Untick Pending → pending bars removed; tick Rejected, Cancelled → rejected (dark red) and cancelled bars drawn (US13 Cancelled blue; 3.9.4 not drawn, OI-397); all unticked → nothing. Intended: Cancelled has its own colour (E2-C4-03)');
    await signIn(page, 'admin');
    await openCalendar(page, { admin: true });
    const base = await bars(page);
    // 1. Untick Pending
    await setBox(page, 'Pending', false);
    const noPending = await bars(page);
    // 2. Tick Rejected, Cancelled
    await setBox(page, 'Rejected', true); await setBox(page, 'Cancelled', true);
    const withRc = await bars(page);
    const colours = [...new Set(withRc.map((b) => b.bg))];
    // 3. Untick all
    for (const l of ['Approved', 'Rejected', 'Pending', 'Cancelled']) await setBox(page, l, false);
    const none = await bars(page);
    actual(`Bars: default ${base.length}; without Pending ${noPending.length}; with Rejected + Cancelled ${withRc.length} (colours ${colours.join(', ')}); all unticked ${none.length}.`);
    test.skip(!base.length && !withRc.length, 'Test data: no leave bars in the current month.');
    expect(noPending.length).toBeLessThanOrEqual(base.length);
    expect(withRc.length).toBeGreaterThanOrEqual(noPending.length);
    expect(none.length).toBe(0);
  });

  test('E2E-LV-112 Leave Types filter @e2e @leave @prod-safe', async ({ page }) => {
    expected('List = types with leave in the month shown; ticking shows only that type; type and status filters combine (AND) (3.9.4: no visible effect, OI-416)');
    await signIn(page, 'admin');
    await openCalendar(page);                                        // User View: bars labelled with type
    const panel = async () => (await textOf(page.getByText('Leave Types').first().locator('xpath=ancestor::div[2]'))).replace('Leave Types', '').trim();
    const list1 = await panel();
    await page.getByRole('button', { name: /^(Next|›|>)$/ }).first().click(); await pause(page, 1500);
    const list2 = await panel();
    await page.getByRole('button', { name: /^(Back|Previous|‹|<)$/ }).first().click(); await pause(page, 1500);
    const all = await bars(page);
    const first = all[0]?.t.split(/\s+-\s+|\s{2,}/)[0];
    test.skip(!first, 'Test data: no own leave in the current month.');
    const typeName = (list1.match(/[A-Z][\w ]+Leave/) || [first])[0];
    await setBox(page, typeName, true);
    const only = await bars(page);
    await setBox(page, 'Pending', false);
    const combined = await bars(page);
    actual(`Types this month: ${list1}; next month: ${list2}; ticked "${typeName}" → ${only.length} bars (${[...new Set(only.map((b) => b.t))].join(' | ')}); + Pending unticked → ${combined.length}.`);
    expect(only.every((b) => b.t.includes(typeName))).toBe(true);
    expect(combined.length).toBeLessThanOrEqual(only.length);
  });

  test('E2E-LV-113 Bars across weekends and months @e2e @leave', async ({ page }) => {
    expected('One continuous bar through Sat / Sun; cross-month leave shown in both months, counted once');
    // Leave Thu → Tue, and a leave across a month end
    await signIn(page, 'employee');
    const used = readState(S).used || [];
    let thu = addDays(new Date(), 21); while (thu.getDay() !== 4 || [0, 1, 4, 5].some((k) => used.includes(listFormat(addDays(thu, k))))) thu = addDays(thu, 1);
    const tue = addDays(thu, 5);
    let me = new Date(thu.getFullYear(), thu.getMonth() + 2, 0); while (!isWeekday(me) || !isWeekday(addDays(me, -1))) me = addDays(me, -1);
    let ms = addDays(me, -1); let me2 = addDays(me, 1); while (!isWeekday(me2)) me2 = addDays(me2, 1);
    saveState(S, { used: [...used, ...[0, 1, 4, 5].map((k) => listFormat(addDays(thu, k))), listFormat(ms), listFormat(me), listFormat(me2)] });
    const a = await applyLeave(page, { date: thu, end: tue, reason: 'QA Auto bar weekend' });
    const b = await applyLeave(page, { date: ms, end: me2, reason: 'QA Auto bar month' });
    // 1–2. View both months
    await openCalendar(page, { date: thu });
    const segA = (await bars(page)).filter((x) => x.t.includes(TYPE)).length;
    await openCalendar(page, { date: ms });
    const inM1 = (await bars(page)).filter((x) => x.t.includes(TYPE)).length;
    await page.getByRole('button', { name: /^(Next|›|>)$/ }).first().click(); await pause(page, 1500);
    const inM2 = (await bars(page)).filter((x) => x.t.includes(TYPE)).length;
    actual(`"${a.message}" / "${b.message}"; bars in ${MONTH_NAMES[thu.getMonth()]}: ${segA}; cross-month bars ${inM1} / ${inM2}.`);
    expect(segA).toBeGreaterThan(0);
    expect(inM1).toBeGreaterThan(0);
    expect(inM2).toBeGreaterThan(0);
  });

  test('E2E-LV-114 Colour after approve / LOP @e2e @leave', async ({ page }) => {
    expected('Orange → teal; LOP shown as green Approved bar; no LOP colour or filter; Absconding / Unapproved have no colour; no attendance on the calendar');
    const r = await leaveWith(page, null, { reason: 'QA Auto colour' });
    await openCalendar(page, { date: r.date });
    const pend = (await bars(page)).filter((b) => b.t.includes(TYPE)).map((b) => b.bg);
    // 2. Approve
    await signIn(page, 'admin');
    await act(page, await openReview(page, r.date), 'Approve');
    await signIn(page, 'employee');
    await openCalendar(page, { date: r.date });
    const appr = (await bars(page)).filter((b) => b.t.includes(TYPE)).map((b) => b.bg);
    // 3. LOP leave
    const lop = await leaveWith(page, 'Loss of Pay', { reason: 'QA Auto colour LOP' });
    await signIn(page, 'employee');
    await openCalendar(page, { date: lop.date });
    const lopBg = (await bars(page)).map((b) => b.bg);
    const t = await mainText(page);
    actual(`Pending colours ${pend.join(',')}; approved ${appr.join(',')}; LOP month colours ${[...new Set(lopBg)].join(',')}; LOP label in panel ${/\bLOP\b|Loss of pay/i.test(t)}.`);
    expect(pend.length).toBeGreaterThan(0);
    expect(appr.some((c) => !pend.includes(c))).toBe(true);
    expect(t).not.toMatch(/\bLOP\b|Loss of pay/i);
  });

  test('E2E-LV-115 Holidays and weekends marked @e2e @leave @prod-safe', async ({ page }) => {
    expected('Intended: holiday and weekend days marked; currently plain (E2-C4-02)');
    const hol = testData('E2E_LV_HOLIDAY_DATE', `a branch holiday (YYYY-MM-DD) in ${NAME()}'s branch`);
    const D = new Date(`${hol}T00:00:00`);
    await signIn(page, 'employee');
    await openCalendar(page, { date: D });
    const marked = await page.evaluate((day) => {
      const cells = [...document.querySelectorAll('.rbc-month-row .rbc-day-bg')];
      const dates = [...document.querySelectorAll('.rbc-month-row .rbc-date-cell')];
      const idx = dates.findIndex((c) => !c.classList.contains('rbc-off-range') && Number(c.innerText.trim()) === day);
      if (idx < 0) return null;
      const bg = getComputedStyle(cells[idx]).backgroundColor;
      const plain = getComputedStyle(cells[idx === 0 ? 1 : idx - 1]).backgroundColor;
      return { bg, plain, text: dates[idx].innerText };
    }, D.getDate());
    const holidayText = await page.getByText(/holiday/i).count();
    actual(`Holiday ${hol}: ${JSON.stringify(marked)}; "holiday" texts ${holidayText}.`);
    const isMarked = !!marked && (marked.bg !== marked.plain || holidayText > 0);
    stillPresent(!isMarked, 'E2-C4-02 (holidays / weekends not marked)');
    expect(isMarked).toBe(true);
  });

  // ======================= LEV-P-04-T1 User View =======================

  test('E2E-LV-116 Employee calendar @e2e @leave @prod-safe', async ({ page }) => {
    expected('Own leave only, bars labelled with type; current month, Sunday start, today highlighted; no Switch to Admin View for Employee (OI-423 — record); Owner sees an empty grid');
    await signIn(page, 'employee');
    await openCalendar(page);
    const b = await bars(page);
    const toAdmin = await page.getByRole('button', { name: 'Switch to Admin View' }).count();
    const first = (await page.locator('.rbc-header').first().innerText().catch(() => '')).trim();
    const today = await page.locator('.rbc-today').count();
    // 3. Owner (Admin) User View
    await signIn(page, 'admin');
    await openCalendar(page);
    const ownerBars = await bars(page);
    actual(`Employee bars ${b.map((x) => x.t).join(' | ')}; Switch to Admin View ${toAdmin} (OI-423); first column ${first}; today ${today}; Owner User View bars ${ownerBars.length}.`);
    expect(b.every((x) => !new RegExp(NAME(), 'i').test(x.t) || /Leave/.test(x.t))).toBe(true);
    expect(first).toBe('Sunday');
    expect(today).toBeGreaterThan(0);
    expect(toAdmin).toBe(0);
  });

  // ======================= LEV-P-04-T2 Admin View =======================

  test('E2E-LV-117 All Employees ⇄ Individual @e2e @leave @prod-safe', async ({ page }) => {
    expected('All Employees default: everyone\'s leave labelled with employee name; Individual: Select Employee (placeholder Select), grid blank until chosen (picker missing on a later visit, OI-398); then the Run-as employee\'s leave labelled by type');
    await signIn(page, 'admin');
    await openCalendar(page, { admin: true });
    const all = await bars(page);
    // 3. Individual
    await page.getByText('Individual', { exact: true }).first().click(); await pause(page, 2000);
    const picker = await page.getByText('Select Employee').count();
    const blank = await bars(page);
    // 5. Choose the Run-as employee
    if (picker) {
      await page.getByText('Select Employee').first().locator('xpath=following::*[@role="combobox"][1]').click();
      await page.keyboard.type(NAME().split(' ')[0]); await pause(page, 1500);
      await page.locator('[cmdk-item], [role=option]').filter({ hasText: NAME() }).first().click(); await pause(page, 2500);
    }
    const mine = await bars(page);
    actual(`All Employees bars ${all.length} (${all.slice(0, 4).map((b) => b.t).join(' | ')}); Select Employee ${picker} (OI-398); before choosing ${blank.length}; ${NAME()} bars ${mine.map((b) => b.t).join(' | ')}.`);
    expect(await page.getByText('All Employees').count()).toBeGreaterThan(0);
    expect(picker).toBeGreaterThan(0);
    expect(blank.length).toBe(0);
    expect(mine.every((b) => /Leave/.test(b.t))).toBe(true);
  });

  // ======================= LEV-P-04-M1 +N more =======================

  test('E2E-LV-118 +N more and event detail @e2e @leave @prod-safe', async ({ page }) => {
    expected('+N more opens a day overlay listing all leaves of the day; a bar opens event detail without changing the URL (US13); US3: record whether present (3.9.4 inert, OI-396)');
    await signIn(page, 'admin');
    await openCalendar(page, { admin: true });
    let more = page.locator('.rbc-show-more, button:has-text("more")').first();
    for (let i = 0; i < 6 && !(await more.count()); i++) { await page.getByRole('button', { name: /^(Next|›|>)$/ }).first().click(); await page.waitForTimeout(1500); more = page.locator('.rbc-show-more, button:has-text("more")').first(); }
    test.skip(!(await more.count()), 'Test data: no day with "+N more" in the next months.');
    const label = (await more.innerText()).trim();
    // 1. +N more
    await more.click(); await pause(page, 1000);
    const overlay = await page.locator('.rbc-overlay').count();
    const items = await page.locator('.rbc-overlay .rbc-event').count();
    // 2. Close
    await page.keyboard.press('Escape'); await page.mouse.click(5, 5);
    // 3. A bar
    const url = page.url();
    await page.locator('.rbc-event').first().click(); await pause(page, 1500);
    const detail = await page.locator('[role=dialog], .rbc-overlay, [data-radix-popper-content-wrapper]').count();
    actual(`"${label}": overlay ${overlay} with ${items} item(s); bar click detail ${detail}; URL unchanged ${page.url() === url}.`);
    expect(page.url()).toBe(url);
    if (envKey !== 'us3') { expect(overlay).toBeGreaterThan(0); expect(items).toBeGreaterThan(Number((label.match(/\d+/) || [0])[0])); expect(detail).toBeGreaterThan(0); }
  });
});

