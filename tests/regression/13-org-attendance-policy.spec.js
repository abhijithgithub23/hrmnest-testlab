// ------------------------------------------------------------------
// REGRESSION — 13. Organization › Attendance Policy (REG-AP-001…030), approved 28-Nov-2026,
// Obsidian/Automation/TestCases/Regression/Regression_Test_Cases_v0.1.md § 13 (parts A and B).
// Part C (master workbook TC-RAP / TC-LUN-011) is NOT automated here.
// Added, not yet run.
//
// AP-001/002: QA Auto organisation ('qaAdmin'), open a policy and Cancel (nothing saved).
// Attendance / Leave: your organisation's Admin ('admin') and the Run-as employee ('employee').
//
// Midnight (12 AM engine) cases are now AUTOMATED, each behind the tester's yes
// (REGRESSION_YES=<ID> or "all"), with the tester's method (23-Nov): the QA UK branch time
// zone is moved so its midnight is minutes away (utils/timeTravel crossBranchMidnight), the
// day's punches are uploaded / self-punched, and the verdict is read after the close
// (Leave Status › Admin View Unapproved + API fields, Attendance Status labels).
// Policy edits (thresholds, method, Enable) are made on the QA UK policy named in
//   REG_AP_QA_POLICY and always restored in `finally`; every change goes to Cleanup_Pending.md.
// Thresholds in seconds = REG_AP_EXPECTED_SECONDS (the Run-as employee's working hour) × Full % / Half %.
// Uploads start at REG_AP_UPLOAD_START (branch time, default 09:00:00) on the branch's day D.
// NOTE: the 12 AM engine is being changed (tester, 19-Nov) — verdicts may change with it.
// Two-close cases (AP-024 second read, AP-026, AP-028) need the first QA zone at UTC−9:30
//   or further west (start about 14:30–17:00 IST), otherwise they skip with that reason.
// ------------------------------------------------------------------
const fs = require('fs');
const { test, expect, expected, actual, failureType, signIn, openMenu, tableHeaders, tableRows, redFields, needsYes, field, fill, choose, clickAndRead, startToasts, toastTexts, dialog, stamp } = require('../../utils/sanity');
const { AttendanceStatusPage, CheckInPage, TodaysAttendancePage } = require('../../pages/AttendancePages');
const { LeaveStatusPage, ApplyLeavePage } = require('../../pages/LeavePages');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { pickDate, addDays, listFormat } = require('../../utils/datePicker');
const { readState, saveState } = require('../../utils/runState');
const { hasAccount, envKey, employeeFact, needEmployee, orgName } = require('../../config/environments');
const { crossBranchMidnight, restoreBranchZone, waitUntil, logCleanup } = require('../../utils/timeTravel');
const { AttendancePolicyPage, WorkingHoursPage } = require('../../pages/OrganizationPolicyPages');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)

const S = 'regression-ap';
// The Run-as employee's name (no fallback to anyone's name): a test that needs it skips as a test-data issue when it is missing.
const NAME = () => needEmployee('NAME', 'attendance rows are found by it');
const BRANCH = employeeFact('BRANCH');
const POLICY = process.env.REG_AP_QA_POLICY || '';
let LEAVE_TYPE = process.env.REG_AP_LEAVE_TYPE || '';   // else the organisation's own leave type (2-Dec-2026: never a fixed name)
useTenantLeaveTypes(test, 1, ([t]) => { if (!LEAVE_TYPE) LEAVE_TYPE = t; });
// The employee's weekend (REG_AP_WEEKEND_DAYS, e.g. "Sat,Sun") and QA holidays on their branch (REG_AP_HOLIDAY_DATES, YYYY-MM-DD,…)
const WEEKEND_TEXT = process.env.REG_AP_WEEKEND_DAYS || 'Sat,Sun';
const WEEKEND = WEEKEND_TEXT.split(',').map((d) => ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(d.trim().slice(0, 3).toLowerCase())).filter((i) => i >= 0);
const HOLIDAYS = (process.env.REG_AP_HOLIDAY_DATES || '').split(',').map((s) => s.trim()).filter(Boolean);
const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };

/** Signs in (QA Auto admin by default) and opens Organization › Attendance Policy. */
async function openAP(page, who = 'qaAdmin') {
  await signIn(page, who);
  await new AttendancePolicyPage(page).open();
  await pause(page, 2000);
}

/** Opens the edit form of the first policy row (or the row containing `name`). */
async function openPolicy(page, name) {
  const rows = new AttendancePolicyPage(page).rows.filter({ hasNotText: /No data/i });
  test.skip(!(await rows.count()), 'Test data: no attendance policy in this organisation yet.');
  const row = name ? rows.filter({ hasText: name }).first() : rows.first();
  await row.getByRole('button').first().click();
  const d = dialog(page);
  await expect(d).toBeVisible({ timeout: 60_000 });
  await pause(page, 1500);
  return d;
}

async function cancel(page) {
  await new AttendancePolicyPage(page).dismissButton(dialog(page)).click().catch(() => page.keyboard.press('Escape'));
  await pause(page, 1000);
}

/** Every input value of the open form, plus the selected method, as one readable line. */
async function formValues(d) {
  const inputs = await d.locator('input').evaluateAll((i) => i.filter((x) => x.type !== 'hidden').map((x) => (x.type === 'radio' ? (x.checked ? `[${x.value}]` : '') : x.value)).filter(Boolean));
  const method = await d.locator('[role=radio][aria-checked=true], [data-state=checked]').allInnerTexts().catch(() => []);
  const dates = await new AttendancePolicyPage(d.page()).dateButtons(d).allInnerTexts().catch(() => []);
  return `${inputs.join(', ')} | method ${method.join(' ') || '?'} | date ${dates.join(' ') || '?'}`;
}

/** Reads dates such as "09/12/2026", "Wed Dec 09 2026", "09 Dec 2026". null when none. */
function parseDate(text) {
  const s = String(text);
  let m = s.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (m) return new Date(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  m = s.match(/(\w{3} \w{3} \d{2} \d{4})|(\d{1,2} \w{3,9},? \d{4})|(\w{3,9} \d{1,2},? \d{4})/);
  const d = m ? new Date(m[0]) : null;
  return d && !isNaN(d) ? d : null;
}

// ================= midnight-case helpers =================

// ---- branch clock ----
const pad = (n) => String(n).padStart(2, '0');
const DAY = 86_400_000;
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const ddmmyy = (d) => [d.getDate(), d.getMonth() + 1, d.getFullYear() % 100].map(pad).join('/');
const hms = (s) => [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map(pad).join(':');
const secOf = (t) => { const [h, m, s] = String(t).split(':').map(Number); return h * 3600 + m * 60 + (s || 0); };
const UPLOAD_START = secOf(process.env.REG_AP_UPLOAD_START || '09:00:00');
/** The branch's calendar day for a zone offset (minutes), as a local Date. */
const branchDay = (off, at = Date.now()) => { const d = new Date(at + off * 60_000); return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()); };
const branchNowSec = (off) => Math.floor(((Date.now() + off * 60_000) % DAY) / 1000);
/** Real time (ms) of the branch's next midnight. */
const branchMidnightAt = (off) => (Math.floor((Date.now() + off * 60_000) / DAY) + 1) * DAY - off * 60_000;
const zoneOffset = (t) => { const m = String(t).match(/(?:GMT|UTC)\s*([+-])\s*(\d{1,2})(?::?(\d{2}))?/i); return m ? (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] || 0)) : null; };

/** Offset the zone move will most likely choose now (approximate; the app's zone list decides). */
function predictedOffset(minMinutes = 12, maxMinutes = 32) {
  const n = new Date(); const utc = n.getUTCHours() * 60 + n.getUTCMinutes();
  for (let to = minMinutes; to <= maxMinutes; to++) for (let off = -720; off <= 840; off += 15) if (1440 - ((utc + off) % 1440 + 1440) % 1440 === to) return off;
  return null;
}
const predictedDay = () => { const o = predictedOffset(); return o === null ? null : branchDay(o); };
/** Two closes in a row need a zone ~24 h ahead of the first one, so the first must be far west. */
function needTwoCloses() {
  const o = predictedOffset();
  test.skip(o === null || o > -570, 'Timing: two day closes in a row need the first QA zone at UTC−9:30 or further west — start between about 14:30 and 17:00 IST.');
}

// ---- test data (.env) ----
function expectedSeconds() {
  const e = Number(process.env.REG_AP_EXPECTED_SECONDS || 0);
  test.skip(!e, `Test data: REG_AP_EXPECTED_SECONDS (${NAME()}'s working-hour length in seconds) not set in .env.`);
  return e;
}
function needPolicy() { test.skip(!POLICY, `Test data: REG_AP_QA_POLICY (name of the attendance policy covering ${BRANCH || 'the QA branch'}) not set in .env.`); }
/** Full / Half cut-offs in seconds for expected seconds E and policy p (%). */
const cutoffs = (E, p) => ({ full: Math.round(E * p.full / 100), half: Math.round(E * p.half / 100) });

// ---- API capture (verdict fields are not all on screen) ----
function captureJson(page, urlRe) {
  const bodies = [];
  const on = async (r) => { if (urlRe.test(r.url()) && /json/i.test(r.headers()['content-type'] || '')) { try { bodies.push(await r.json()); } catch { /* not JSON */ } } };
  page.on('response', on);
  return () => { page.off('response', on); const out = []; const walk = (x) => { if (Array.isArray(x)) x.forEach(walk); else if (x && typeof x === 'object') { out.push(x); Object.values(x).forEach(walk); } }; bodies.forEach(walk); return out; };
}
const pick = (o, re) => { const k = Object.keys(o || {}).find((x) => re.test(x)); return k === undefined ? undefined : o[k]; };

// ---- QA UK policy: read / change / restore ----
async function policyValues(d) {
  const shown = (re) => field(d, re).isVisible().catch(() => false);
  const val = async (re) => ((await shown(re)) ? (await field(d, re).inputValue().catch(() => '')).trim() : '');
  const method = await d.evaluate((el) => { let p = el.querySelector('[role=radio][aria-checked=true], input[type=radio]:checked'); while (p && p !== el) { const m = (p.innerText || '').match(/Strict|Round Off|Buffer/); if (m) return m[0]; p = p.parentElement; } return ''; });
  const rounding = (await shown(/Rounding Type/i)) ? (await field(d, /Rounding Type/i).innerText()).trim() : '';
  const enabled = (await new AttendancePolicyPage(d.page()).enableSwitch(d).getAttribute('aria-checked').catch(() => 'true')) === 'true';
  return { full: Number(await val(/Full/i)), half: Number(await val(/Half/i)), method, buffer: await val(/Buffer Period/i), rounding, enabled };
}
async function readPolicy(page) {
  needPolicy(); await openAP(page, 'admin');
  const v = await policyValues(await openPolicy(page, POLICY)); await cancel(page); return v;
}
async function setPolicy(page, v) {
  await openAP(page, 'admin'); const d = await openPolicy(page, POLICY);
  const ap = new AttendancePolicyPage(page);
  if (v.method) await ap.methodCard(d, v.method).click();
  for (const [k, re] of [['full', /Full/i], ['half', /Half/i], ['buffer', /Buffer Period/i]]) {
    if (v[k] !== undefined && v[k] !== '' && await field(d, re).isVisible().catch(() => false)) await fill(d, re, v[k]);
  }
  if (v.rounding && await field(d, /Rounding Type/i).isVisible().catch(() => false)) await choose(d, /Rounding Type/i, v.rounding);
  if (v.enabled !== undefined) { const sw = ap.enableSwitch(d); if (((await sw.getAttribute('aria-checked')) === 'true') !== v.enabled) await sw.click(); }
  await ap.nextButton(d).click(); await pause(page, 1500);
  return clickAndRead(dialog(page), /^(Save Policy|Update Policy|Update|Save)$/i);
}
/** Runs fn(policy) with `edits` applied to the QA UK policy; puts the old values back in finally. */
async function withPolicy(page, edits, fn) {
  if (!edits) return fn(POLICY ? await readPolicy(page) : null);
  const was = await readPolicy(page);
  const change = Object.fromEntries(Object.entries(edits).filter(([k, v]) => String(was[k]) !== String(v)));
  if (!Object.keys(change).length) return fn(was);
  const back = { method: was.method, full: was.full, half: was.half, buffer: was.buffer, rounding: was.rounding, enabled: was.enabled };
  const msg = await setPolicy(page, change);
  logCleanup(`Attendance policy "${POLICY}" (${BRANCH}) changed ${JSON.stringify(change)} ("${msg || 'no message'}"); restore to ${JSON.stringify(back)}.`);
  try { return await fn({ ...was, ...change }); } finally {
    const r = await setPolicy(page, back).catch((e) => `FAILED (${String(e.message).split('\n')[0]}) — restore by hand`);
    logCleanup(`Attendance policy "${POLICY}" restore: ${r || 'no message'} (should show ${JSON.stringify(back)}).`);
  }
}

// ---- punches ----
/** Employee ID of NAME() from Today's Attendance (Admin signed in). */
async function employeeId(page) {
  const known = readState(S).employeeId; if (known) return known;
  const t = new TodaysAttendancePage(page); await t.open();
  const id = (((await t.rowOf(NAME())) || [''])[0] || '').trim();
  test.skip(!id, `Test data: ${NAME()} not found on Today's Attendance (Employee ID unknown).`);
  saveState(S, { employeeId: id }); return id;
}
/** Admin uploads pairs [[startSec, durationSec], …] for NAME() on the branch's day D (+ extra CSV rows). */
async function uploadPairs(page, D, pairs, { nowSec = 86_400, rows = [] } = {}) {
  for (const [s, d] of pairs) test.skip(s + d > nowSec - 60, `Timing: session ${hms(s)} + ${d} s does not end before the branch time ${hms(nowSec)}.`);
  await signIn(page, 'admin');
  const id = await employeeId(page);
  const file = test.info().outputPath(`ap-${iso(D)}-${Date.now()}.csv`);
  fs.writeFileSync(file, ['Date,Employee Name,Employee ID,Check-In,Check-Out', ...pairs.map(([s, d]) => `${ddmmyy(D)},${NAME()},${id},${hms(s)},${hms(s + d)}`), ...rows].join('\r\n') + '\r\n');
  const r = await new AttendanceStatusPage(page).upload({ date: D, branch: BRANCH, file });
  if (r.status === 504) { failureType('Environment issue', 'POST /v4/upload 504 Gateway Time-out from this computer'); expect(r.status, 'upload reached the server').not.toBe(504); }
  test.info().annotations.push({ type: 'Created data', description: `Attendance upload ${iso(D)} ${pairs.map(([s, d]) => `${hms(s)}–${hms(s + d)}`).join(', ')} for ${NAME()} (${BRANCH})` });
  return `${r.toast} ${r.rowError}`.trim();
}
/** Employee checks in now and out at `outAt` (ms). Returns the worked seconds. */
async function selfSession(page, outAt) {
  await signIn(page, 'employee');
  const ci = new CheckInPage(page); await ci.open();
  const a = await ci.press(ci.checkInButton); const t0 = Date.now();
  test.skip(/too early/i.test(a.serverMessage), `Test data: outside ${NAME()}'s check-in window (${a.serverMessage}).`);
  await page.waitForTimeout(Math.max(0, outAt - Date.now()));
  await ci.open(); await ci.press(ci.checkOutButton);
  const worked = Math.round((Date.now() - t0) / 1000);
  test.info().annotations.push({ type: 'Created data', description: `Self check-in/out for ${NAME()} (${worked} s)` });
  return worked;
}
/** Employee applies LEAVE_TYPE on D (optionally 'First Half'), Admin approves it. */
async function approvedLeave(page, D, half = null) {
  await signIn(page, 'employee');
  const apply = new ApplyLeavePage(page); await apply.open();
  await apply.chooseType(LEAVE_TYPE); await apply.chooseDates(D);
  if (half) await page.getByText(half, { exact: true }).first().click();
  await apply.reason.fill('QA Auto attendance policy regression');
  let m = await startToasts(page); await apply.submit();
  const sub = await toastTexts(page, m, 30_000, /submitted|error|already|insufficient|cannot/i);
  test.skip(!/submitted/i.test(sub), `Test data: could not apply ${LEAVE_TYPE} on ${iso(D)} ("${sub}").`);
  await signIn(page, 'admin');
  const ls = await openAdminView(page); await ls.row(listFormat(D)).click();
  m = await startToasts(page);
  await dialog(page).getByRole('button', { name: /^\s*Approve\s*$/i }).first().click(); await pause(page, 1000);
  await page.locator('[role=dialog], [role=alertdialog]').last().getByRole('button', { name: /^\s*(Approve|Yes|Confirm)\s*$/i }).last().click().catch(() => {});
  const ok = await toastTexts(page, m, 30_000, /Success|Approved|error/i);
  logCleanup(`${LEAVE_TYPE}${half ? ` (${half})` : ''} on ${iso(D)} applied and approved for ${NAME()} (balance used; cancel if needed).`);
  return `${sub} / ${ok}`;
}

// ---- verdict reads ----
/** Leave Status › Admin View, all statuses, searched for `name`. */
async function openAdminView(page, name = NAME()) {
  const ls = new LeaveStatusPage(page); await ls.open(); await ls.switchToAdmin.click(); await pause(page, 2000);
  await page.getByText('Pending', { exact: true }).locator('xpath=..').locator('svg, button').first().click().catch(() => {});
  await ls.search.fill(name); await ls.search.press('Enter'); await pause(page, 2500);
  return ls;
}
function summarise(v) {
  const r = v.records[0] || {};
  const rowDays = v.rows.length && v.dayCol >= 0 ? parseFloat(v.rows[0][v.dayCol]) : NaN;
  const days = !isNaN(rowDays) ? rowDays : Number(pick(r, /^(no_of_days|number_of_days|days|leave_days|total_days|leave_count)$/i));
  const policyResult = pick(r, /^policy_result$/i); const sf = pick(r, /^shortfall_time$/i);
  const kind = !v.rows.length && !v.records.length ? 'none' : (days === 0.5 || /half/i.test(String(policyResult)) ? 'half' : 'one');
  return { ...v, kind, days, policyResult, shortfall: sf === undefined || sf === null ? null : Number(sf), created: pick(r, /^created_?at$/i),
    text: `${kind === 'none' ? 'no Unapproved' : `Unapproved ${isNaN(days) ? '?' : days} day`}; policy_result ${policyResult ?? 'n/a'}; shortfall ${sf ?? 'n/a'}` };
}
/** Unapproved records of `name` for day D (or all when D is null): UI rows + API records, summarised. */
async function readUnapproved(page, D, name = NAME()) {
  const stop = captureJson(page, /leave/i);
  await openAdminView(page, name);
  const headers = await tableHeaders(page); const dayCol = headers.findIndex((h) => /Day/i.test(h));
  const cells = await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((td) => td.innerText.replace(/\s+/g, ' ').trim())));
  const rows = cells.filter((c) => { const t = c.join(' '); return /Unapproved/i.test(t) && t.includes(name) && (!D || t.includes(listFormat(D))); });
  await pause(page, 1000);
  const records = stop().filter((o) => (pick(o, /^(policy_result|shortfall_time|attendance_shortfall)$/i) !== undefined || /unapproved/i.test(String(pick(o, /^status$/i))))
    && /unapproved/i.test(JSON.stringify(o)) && (!D || JSON.stringify(o).includes(iso(D))));
  return summarise({ rows, records, dayCol });
}
/** check() for a close: the verdict once a record shows, or after `settleMin` minutes with none. */
function verdictCheck(page, getD, settleMin = 10, name = NAME()) {
  let first = 0;
  return async () => {
    if (!first) { first = Date.now(); await signIn(page, 'admin'); }
    const v = await readUnapproved(page, getD(), name);
    return v.kind !== 'none' || Date.now() - first >= settleMin * 60_000 ? v : null;
  };
}
/** The same as verdictCheck, as check(D) for crossNextMidnight. */
function dayVerdict(page, settleMin = 10) { let D0; const c = verdictCheck(page, () => D0, settleMin); return (D) => { D0 = D; return c(); }; }
/** Attendance Status for day D: row texts, summed Hours (s), pair count, non-zero overtime values in the API. */
async function readStatus(page, D, name = NAME()) {
  const stop = captureJson(page, /attendance/i);
  const s = new AttendanceStatusPage(page); await s.open();
  const rows = await s.filter(D, name).catch(() => []);
  const headers = await tableHeaders(page); const hi = headers.findIndex((h) => /Hours/i.test(h));
  const hours = await page.locator('tbody tr').filter({ hasText: name }).evaluateAll((rs, i) => rs.map((r) => { const c = r.querySelectorAll('td'); return ((i >= 0 ? c[i] : c[c.length - 1]) || {}).innerText || ''; }), hi);
  const secs = hours.map((t) => { const m = t.match(/(\d+):(\d{2})(?::(\d{2}))?/); return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] || 0) : 0; });
  const overtime = stop().map((o) => pick(o, /^overtime/i)).filter((x) => x !== undefined && x !== null && Number(x) !== 0);
  return { rows, text: rows.join(' | ') || 'no rows', hours: secs.reduce((a, b) => a + b, 0), pairs: rows.length, overtime };
}

// ---- the day cycle ----
/**
 * One branch day, start to verdict: policy edits (restored after) → zone move → setup({ D, nowSec, policy, midnightAt })
 * in the branch's last minutes of D → wait past midnight → check(D) (default: Unapproved verdict for D).
 * Returns { D, moved, v, policy }.
 */
async function runPolicyDay(page, { edits = null, setup = async () => {}, check = null, minMinutes = 12, settleMin = 10, branch = BRANCH }) {
  return withPolicy(page, edits, async (policy) => {
    let D = null;
    const { moved, result } = await crossBranchMidnight(page, {
      branch, signInAdmin: () => signIn(page, 'admin'), minMinutes, maxMinutes: minMinutes + 20, minutes: settleMin + 10,
      before: async (m) => {
        D = branchDay(m.offset); const midnightAt = branchMidnightAt(m.offset);
        await setup({ D, nowSec: branchNowSec(m.offset), policy, midnightAt, moved: m });
        test.skip(Date.now() > midnightAt - 30_000, 'Timing: the branch day closed before the setup finished; re-run.');
      },
      check: check ? () => check(D) : verdictCheck(page, () => D, settleMin),
    });
    return { D, moved, v: result, policy };
  });
}

/** A second close: moves the branch to a zone whose day is AFTER `after` (never backwards), then as runPolicyDay. */
async function crossNextMidnight(page, { after, original, setup = async () => {}, check, minMinutes = 12, minutes = 20 }) {
  await signIn(page, 'admin');
  await openMenu(page, 'Organization', 'Branch');
  await page.locator('tbody tr').filter({ hasText: BRANCH }).first().click();
  const dlg = dialog(page);
  const tz = dlg.locator('label').filter({ hasText: /Time Zone/i }).first().locator('xpath=following::*[@role="combobox"][1]');
  const current = (await tz.innerText()).trim(); await tz.click();
  const utc = new Date().getUTCHours() * 60 + new Date().getUTCMinutes();
  const choice = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).map((o) => ({ o: o.trim(), off: zoneOffset(o) }))
    .filter((x) => x.off !== null && branchDay(x.off) > after).map((x) => ({ ...x, to: 1440 - ((utc + x.off) % 1440 + 1440) % 1440 }))
    .filter((x) => x.to >= minMinutes && x.to <= minMinutes + 20).sort((a, b) => a.to - b.to)[0];
  if (!choice) { await page.keyboard.press('Escape'); await page.keyboard.press('Escape'); }
  test.skip(!choice, `Timing: no zone has a day after ${iso(after)} with its midnight ${minMinutes}–${minMinutes + 20} min away.`);
  await page.locator('[cmdk-item], [role=option]').filter({ hasText: choice.o }).first().click();
  await clickAndRead(dlg, /^(Update|Save)$/i);
  const moved = { original: original || current, chosen: choice.o, offset: choice.off, midnightInMin: choice.to };
  logCleanup(`Branch "${BRANCH}" time zone moved from "${current}" to "${choice.o}" (second close). Restore to "${moved.original}" once its date has caught up.`);
  try {
    const D = branchDay(choice.off); const midnightAt = branchMidnightAt(choice.off);
    await setup({ D, nowSec: branchNowSec(choice.off), midnightAt });
    test.skip(Date.now() > midnightAt - 30_000, 'Timing: the branch day closed before the setup finished; re-run.');
    await page.waitForTimeout(Math.max(0, midnightAt - Date.now() + 120_000));
    return { D, moved, v: await waitUntil(page, () => check(D), { minutes, everySec: 120, label: `second close of ${BRANCH}` }) };
  } finally {
    await signIn(page, 'admin').catch(() => {});
    await restoreBranchZone(page, BRANCH, moved).catch(() => logCleanup(`Could not restore "${BRANCH}" automatically — set it back to "${moved.original}".`));
  }
}

// ---- working hour (AP-021) ----
/** Picks "HH:MM" (24 h) in the 12-hour scroller: hour first (it resets minutes, ORG-BR-086), then minute, then am/pm. */
async function pickTime(page, opener, hhmm) {
  await new WorkingHoursPage(page).pickTimeInPopup(opener, hhmm);
}
/** Working hour `name`: reads { start, end } (24 h) and, when `to` is given, saves new times. */
async function workingHour(page, name, to = null) {
  const wh = new WorkingHoursPage(page);
  await wh.open();
  const h = await tableHeaders(page);
  const row = wh.row(name);
  test.skip(!(await row.count()), `Test data: working hour "${name}" not found.`);
  const cells = await row.locator('td').allInnerTexts();
  const was = { start: (cells[h.findIndex((x) => /Start/i.test(x))] || '').trim(), end: (cells[h.findIndex((x) => /End/i.test(x))] || '').trim() };
  if (!to) return was;
  await row.getByRole('button').first().click();
  const d = dialog(page); await expect(d).toBeVisible({ timeout: 60_000 });
  const times = wh.timeButtons(d);
  await pickTime(page, times.nth(0), to.start); await pickTime(page, times.nth(1), to.end);
  return { was, msg: await clickAndRead(d, /^(Submit|Update|Save)$/i) };
}

// ---- future-dated policy (AP-027 / AP-029) ----
const FREE_BRANCH = process.env.REG_AP_FREE_BRANCH || '';   // a QA branch of your organisation not covered by any policy
/** Status cell of the policy row `name` (Admin on the Attendance Policy list). */
async function policyStatus(page, name) {
  await openAP(page, 'admin');
  const h = await tableHeaders(page); const si = h.findIndex((x) => /Status/i.test(x));
  const cells = await new AttendancePolicyPage(page).row(name).locator('td').allInnerTexts().catch(() => []);
  return ((si >= 0 ? cells[si] : cells.join(' ')) || '').trim();
}
/**
 * Creates a QA policy on FREE_BRANCH effective the branch's D+1, reads its status on D, crosses the
 * branch's midnight and polls the status. The policy cannot be deleted, so it is disabled afterwards.
 */
async function futurePolicyDay(page) {
  test.skip(!FREE_BRANCH, 'Test data: REG_AP_FREE_BRANCH (a QA branch with no attendance policy) not set in .env.');
  const D = predictedDay();
  const eff = D && addDays(D, 1);
  test.skip(!eff || eff <= today(), 'Timing: the branch\'s next day would be today or earlier on this computer (the picker allows tomorrow onward); run when the QA zone is east of IST (about 14:30–23:00 IST).');
  const name = `QA Auto AP ${stamp()}`;
  // 1. Create: name, effective D+1, the free branch, Strict, defaults 100 / 50
  await openAP(page, 'admin');
  const ap = new AttendancePolicyPage(page);
  await ap.addPolicyButtons.click();
  const d = dialog(page); await expect(d).toBeVisible({ timeout: 60_000 });
  await fill(d, /Policy Name/i, name);
  await pickDate(page, ap.effectiveDatePicker(d), eff);
  await choose(d, /^\s*Branch\s*\*?\s*$/i, FREE_BRANCH);
  await ap.methodCard(d, 'Strict').click();
  await ap.nextButton(d).click(); await pause(page, 1500);
  const msg = await clickAndRead(dialog(page), /^Save Policy$/i);
  logCleanup(`Attendance policy "${name}" created on "${FREE_BRANCH}" effective ${iso(eff)} ("${msg}"). Policies cannot be deleted — it is disabled after the run; check it shows Disabled.`);
  try {
    const before = await policyStatus(page, name);
    // 2. Cross the free branch's midnight, poll until Enabled (or 15 min)
    const { D: real, v } = await runPolicyDay(page, {
      branch: FREE_BRANCH,
      setup: async ({ D: bd }) => { if (iso(bd) !== iso(D)) test.info().annotations.push({ type: 'Note', description: `Branch day ${iso(bd)} differs from the predicted ${iso(D)}.` }); },
      check: (() => { let f = 0; return async () => { if (!f) { f = Date.now(); await signIn(page, 'admin'); } const s = await policyStatus(page, name); return /Enabled/i.test(s) || Date.now() - f >= 15 * 60_000 ? s : null; }; })(),
    });
    return { name, eff, D: real, msg, before, after: v || await policyStatus(page, name) };
  } finally {
    // 3. Disable the QA policy (no Delete exists)
    const r = await (async () => { await openAP(page, 'admin'); const p = await openPolicy(page, name); const sw = ap.enableSwitch(p);
      if ((await sw.getAttribute('aria-checked')) === 'true') await sw.click();
      await ap.nextButton(p).click(); await pause(page, 1500);
      return clickAndRead(dialog(page), /^(Save Policy|Update Policy|Update|Save)$/i); })().catch((e) => `FAILED (${String(e.message).split('\n')[0]}) — disable by hand`);
    logCleanup(`Attendance policy "${name}" disable: ${r || 'no message'}.`);
  }
}

/** Yes reasons (rule: name the zone move and any policy create/edit). */
const ZONE = `moves the ${BRANCH || 'QA UK'} branch time zone so its midnight is minutes away (org-wide branch setting)`;
const STRICT = `may switch the ${BRANCH || 'QA UK'} attendance policy to Strict for the run (restored after)`;
const NO_EDIT = 'no attendance-policy change';

/** Strict day: one uploaded session of durOf(cut) seconds on D; returns { D, v, cut, dur, msg }. */
async function strictUploadDay(page, durOf) {
  const E = expectedSeconds(); needPolicy();
  let cut; let dur; let msg;
  const r = await runPolicyDay(page, {
    edits: { method: 'Strict' },
    setup: async ({ D, nowSec, policy }) => { cut = cutoffs(E, policy); dur = durOf(cut); msg = await uploadPairs(page, D, [[UPLOAD_START, dur]], { nowSec }); },
  });
  return { ...r, cut, dur, msg };
}

test.describe('Regression › Organization › Attendance Policy › A. Functional', () => {
  test.slow();

  test('REG-AP-001 Policy form values; read thresholds (no save) @regression @org-attendance-policy @prod-safe', async ({ page }) => {
    expected('Full %, Half %, method and effective date read; same values after Cancel and re-open (used for every engine expectation).');
    await openAP(page);
    const name = ((await tableRows(page))[0] || '').split(' ').slice(0, 4).join(' ');
    const first = await formValues(await openPolicy(page));
    await cancel(page);
    const again = await formValues(await openPolicy(page));
    await cancel(page);
    saveState(S, { liveThresholds: first });
    actual(`Policy "${name}…": ${first}; after re-open: ${again}. (Cancelled, nothing saved.)`);
    expect(first).toMatch(/\d/);
    expect(again).toBe(first);
  });

  test('REG-AP-002 Edit refuses what create refuses @regression @org-attendance-policy @negative @prod-safe', async ({ page }) => {
    expected('Edit: Full 40 / Half 60 refused, blank name refused (as on create, KD-02); after Discard the saved values stay.');
    await openAP(page);
    const d = await openPolicy(page);
    const before = await formValues(d);
    const ap = new AttendancePolicyPage(page);
    await fill(d, /Full/i, '40'); await fill(d, /Half/i, '60');
    await ap.nextButton(d).click(); await pause(page, 1500);
    const thresholdsRefused = await ap.nextButton(d).isVisible().catch(() => false);
    await cancel(page);
    const d2 = await openPolicy(page);
    await fill(d2, /Policy Name/i, '');
    await ap.nextButton(d2).click(); await pause(page, 1500);
    const red = await redFields(d2);
    const nameRefused = red > 0 || await ap.nextButton(d2).isVisible().catch(() => false);
    await cancel(page);
    const after = await formValues(await openPolicy(page));
    await cancel(page);
    actual(`Full 40 / Half 60: ${thresholdsRefused ? 'refused' : 'accepted (moved to step 2)'}; blank name: ${nameRefused ? `refused (${red} red field(s))` : 'accepted'}; values before ${before} / after ${after}. (Discarded, nothing saved.)`);
    expect(thresholdsRefused).toBe(true);
    expect(nameRefused).toBe(true);
    expect(after).toBe(before);
  });

  test('REG-AP-003 Strict: exactly Full (4620 s) = full day @regression @org-attendance-policy', async ({ page }) => {
    needsYes('REG-AP-003', `midnight engine run: ${ZONE}; ${STRICT}; uploads exactly Full seconds for ${NAME()}`);
    expected('Full; no Unapproved; no overtime.');
    test.setTimeout(60 * 60_000);
    // Upload exactly the Full cut-off on the branch's day, let the day close
    const { D, v, cut, dur, msg } = await strictUploadDay(page, (c) => c.full);
    const st = await readStatus(page, D);
    actual(`D ${iso(D)}; Full ${cut.full} s / Half ${cut.half} s; uploaded ${dur} s ("${msg}"); ${v.text}; Status ${st.text}; overtime ${st.overtime.join(',') || 'none'}.`);
    expect(v.kind).toBe('none');
    expect(st.overtime).toEqual([]);
  });

  test('REG-AP-004 Strict: Full − 1 s = half day @regression @org-attendance-policy', async ({ page }) => {
    needsYes('REG-AP-004', `midnight engine run: ${ZONE}; ${STRICT}; uploads Full − 1 s for ${NAME()}`);
    expected('0.5 Unapproved; shortfall 1 s.');
    test.setTimeout(60 * 60_000);
    const { D, v, cut, dur, msg } = await strictUploadDay(page, (c) => c.full - 1);
    actual(`D ${iso(D)}; Full ${cut.full} s; uploaded ${dur} s ("${msg}"); ${v.text}.`);
    expect(v.kind).toBe('half');
    if (v.shortfall !== null) expect(v.shortfall).toBe(1);
  });

  test('REG-AP-005 Strict: middle of the half band @regression @org-attendance-policy', async ({ page }) => {
    needsYes('REG-AP-005', `midnight engine run: ${ZONE}; ${STRICT}; uploads a session between Half and Full for ${NAME()}`);
    expected('0.5 Unapproved; shortfall 1020 s.');
    test.setTimeout(60 * 60_000);
    // 1020 s was the shortfall for Full 4620 / 3600 worked; here: Full − the middle of the band
    const { D, v, cut, dur, msg } = await strictUploadDay(page, (c) => Math.floor((c.full + c.half) / 2));
    actual(`D ${iso(D)}; Full ${cut.full} s / Half ${cut.half} s; uploaded ${dur} s ("${msg}"); expected shortfall ${cut.full - dur} s; ${v.text}.`);
    expect(v.kind).toBe('half');
    if (v.shortfall !== null) expect(v.shortfall).toBe(cut.full - dur);
  });

  test('REG-AP-006 Strict: exactly Half (2310 s) @regression @org-attendance-policy', async ({ page }) => {
    needsYes('REG-AP-006', `midnight engine run: ${ZONE}; ${STRICT}; uploads exactly Half seconds for ${NAME()}`);
    expected('half_day_present (≥, N118); record if absent.');
    test.setTimeout(60 * 60_000);
    const { D, v, cut, dur, msg } = await strictUploadDay(page, (c) => c.half);
    actual(`D ${iso(D)}; Half ${cut.half} s; uploaded ${dur} s ("${msg}"); ${v.text}.`);
    // Boundary operator is still open (REQ-035): absent here is a question, not a defect
    if (v.kind === 'one') test.info().annotations.push({ type: 'Question', description: 'Exactly Half gave a 1-day (absent) Unapproved — boundary operator REQ-035 / N118 to confirm.' });
    expect(v.kind, 'an Unapproved record exists for D').not.toBe('none');
  });

  test('REG-AP-007 Strict: Half − 1 s = absent @regression @org-attendance-policy', async ({ page }) => {
    needsYes('REG-AP-007', `midnight engine run: ${ZONE}; ${STRICT}; uploads Half − 1 s for ${NAME()}`);
    expected('1-day Unapproved; shortfall 2311 s.');
    test.setTimeout(60 * 60_000);
    const { D, v, cut, dur, msg } = await strictUploadDay(page, (c) => c.half - 1);
    actual(`D ${iso(D)}; Full ${cut.full} s / Half ${cut.half} s; uploaded ${dur} s ("${msg}"); expected shortfall ${cut.full - dur} s; ${v.text}.`);
    expect(v.kind).toBe('one');
    if (v.shortfall !== null) expect(v.shortfall).toBe(cut.full - dur);
  });

  test('REG-AP-008 No punch on a working day @regression @org-attendance-policy', async ({ page }) => {
    needsYes('REG-AP-008', `midnight engine run: ${ZONE}; ${NO_EDIT}; ${NAME()} does not punch on D`);
    expected('1-day Unapproved; policy_result null.');
    test.setTimeout(60 * 60_000);
    let before = null;
    const { D, v } = await runPolicyDay(page, {
      // Make sure D really has no punch (an earlier punch is test data, not a result)
      setup: async ({ D }) => { before = await readStatus(page, D); test.skip(before.hours > 0, `Test data: ${NAME()} already has punches on ${iso(D)} (${before.text}).`); },
    });
    actual(`D ${iso(D)}; Status before close ${before ? before.text : '?'}; ${v.text}.`);
    expect(v.kind).toBe('one');
    expect(v.policyResult ?? null).toBeNull();
  });

  test('REG-AP-009 Over Full: no Unapproved, no overtime @regression @org-attendance-policy', async ({ page }) => {
    needsYes('REG-AP-009', `midnight engine run: ${ZONE}; edits the ${BRANCH || 'QA UK'} attendance policy to Full 2 % / Half 1 % so a short self punch is over Full (restored after); ${NAME()} checks in/out`);
    expected('Not listed; hours 5400; no overtime field.');
    test.setTimeout(90 * 60_000);
    const E = expectedSeconds(); needPolicy();
    const cut = cutoffs(E, { full: 2, half: 1 });
    let worked = 0;
    // Low thresholds; the zone move leaves at least Full + 5 min before midnight for the self punch
    const { D, v } = await runPolicyDay(page, {
      edits: { full: 2, half: 1 }, minMinutes: Math.ceil(cut.full / 60) + 6,
      setup: async ({ midnightAt }) => { worked = await selfSession(page, midnightAt - 90_000); },
    });
    const st = await readStatus(page, D);
    actual(`D ${iso(D)}; Full ${cut.full} s; self punch ${worked} s; Status ${st.text} (${st.hours} s); ${v.text}; overtime ${st.overtime.join(',') || 'none'}.`);
    expect(worked).toBeGreaterThanOrEqual(cut.full);
    expect(v.kind).toBe('none');
    expect(st.hours).toBeGreaterThanOrEqual(cut.full);
    expect(st.overtime).toEqual([]);
  });

  test('REG-AP-010 Pairs are summed before comparing @regression @org-attendance-policy', async ({ page }) => {
    needsYes('REG-AP-010', `midnight engine run: ${ZONE}; ${STRICT}; uploads two pairs for ${NAME()}`);
    expected('4800 ≥ 4620 → Full; both pairs kept.');
    test.setTimeout(60 * 60_000);
    const E = expectedSeconds(); needPolicy();
    let cut; let p;
    // Two pairs, each below Full (alone a half day), together ≥ Full
    const { D, v } = await runPolicyDay(page, {
      edits: { method: 'Strict' },
      setup: async ({ D, nowSec, policy }) => {
        cut = cutoffs(E, policy); p = Math.ceil(cut.full / 2) + 60;
        await uploadPairs(page, D, [[UPLOAD_START, p], [UPLOAD_START + p + 600, p]], { nowSec });
      },
    });
    const st = await readStatus(page, D);
    actual(`D ${iso(D)}; Full ${cut.full} s; pairs 2 × ${p} s = ${2 * p} s; ${v.text}; Status ${st.text} (${st.pairs} row(s), ${st.hours} s).`);
    expect(v.kind).toBe('none');
    expect(st.pairs).toBeGreaterThanOrEqual(2);
  });

  test('REG-AP-011 Today is non-final until the close @regression @org-attendance-policy @prod-safe', async ({ page }) => {
    expected('Before branch midnight there is no verdict for today: no "Unapproved leave" / "Missing punch" / "Absent" on today\'s Status rows and no Unapproved leave dated today.');
    await signIn(page, 'admin');
    const s = new AttendanceStatusPage(page); await s.open();
    const pickers = () => page.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ });
    await pickDate(page, pickers().nth(0), today());
    await pickDate(page, pickers().nth(1), today());
    await s.filterButton.click(); await pause(page, 4000);
    const h = await tableHeaders(page); const hi = h.findIndex((x) => /Hours/i.test(x));
    const labels = await page.locator('tbody tr').evaluateAll((rs, i) => rs.map((r) => { const c = r.querySelectorAll('td'); return ((i >= 0 ? c[i] : c[c.length - 1]) || {}).innerText || ''; }).map((t) => t.trim()), hi);
    const verdicts = labels.filter((l) => /Unapproved|Missing punch|Absent/i.test(l));
    const ls = new LeaveStatusPage(page); await ls.open(); await ls.switchToAdmin.click(); await pause(page, 2500);
    const unapprovedToday = (await tableRows(page)).filter((r) => /Unapproved/i.test(r) && r.includes(listFormat(today())));
    actual(`Status today: ${[...new Set(labels)].join(', ') || 'no rows'}; verdict labels ${verdicts.length}; Unapproved leave dated today: ${unapprovedToday.length}.`);
    expect(verdicts).toEqual([]);
    expect(unapprovedToday).toEqual([]);
  });

  test('REG-AP-012 Unapproved created at branch midnight @regression @org-attendance-policy', async ({ page }) => {
    needsYes('REG-AP-012', `midnight engine run: ${ZONE}; ${NO_EDIT}; ${NAME()} does not punch on D`);
    expected('≈ 04:30 IST D+1, not earlier.');
    test.setTimeout(60 * 60_000);
    // 04:30 IST was Rig A's branch midnight; here: the moved branch's midnight
    let midnight = 0;
    const { D, v } = await runPolicyDay(page, {
      setup: async ({ D, midnightAt }) => { midnight = midnightAt; const st = await readStatus(page, D); test.skip(st.hours > 0, `Test data: ${NAME()} already has punches on ${iso(D)}.`); },
    });
    const created = v.created ? new Date(v.created).getTime() : NaN;
    actual(`D ${iso(D)}; branch midnight ${new Date(midnight).toISOString()}; ${v.text}; record created ${v.created || 'not in the API'}.`);
    expect(v.kind).not.toBe('none');
    test.skip(isNaN(created), 'Test data: creation time not found in the Leave Status API answer (field name differs) — read it by hand.');
    expect(created).toBeGreaterThanOrEqual(midnight - 60_000);
    expect(created - midnight).toBeLessThan(30 * 60_000);
  });

  test('REG-AP-013 Worked weekend, short hours: no shortfall @regression @org-attendance-policy', async ({ page }) => {
    needsYes('REG-AP-013', `midnight engine run: ${ZONE}; ${NO_EDIT}; uploads 300 s for ${NAME()} on their weekend`);
    expected('No Unapproved, no shortfall.');
    test.setTimeout(60 * 60_000);
    // The moved branch's day must be a weekend day of the employee (REG_AP_WEEKEND_DAYS, default Sat,Sun)
    const isWeekend = (d) => d && WEEKEND.includes(d.getDay());
    test.skip(!isWeekend(predictedDay()), `Timing: the branch's day after the move would not be a weekend day (${WEEKEND_TEXT}); run on that day.`);
    const { D, v } = await runPolicyDay(page, {
      setup: async ({ D, nowSec }) => { test.skip(!isWeekend(D), `Timing: branch day ${iso(D)} is not a weekend day.`); await uploadPairs(page, D, [[UPLOAD_START, 300]], { nowSec }); },
    });
    actual(`D ${iso(D)} (weekend); uploaded 300 s; ${v.text}.`);
    expect(v.kind).toBe('none');
  });

  test('REG-AP-014 Worked holiday, short hours: no shortfall @regression @org-attendance-policy', async ({ page }) => {
    needsYes('REG-AP-014', `midnight engine run: ${ZONE}; ${NO_EDIT}; uploads 300 s for ${NAME()} on a QA holiday`);
    expected('No Unapproved; hours 300 kept.');
    test.setTimeout(60 * 60_000);
    const isHoliday = (d) => d && HOLIDAYS.includes(iso(d));
    test.skip(!HOLIDAYS.length, `Test data: REG_AP_HOLIDAY_DATES (YYYY-MM-DD QA holidays on ${BRANCH || 'the QA branch'}) not set in .env.`);
    test.skip(!isHoliday(predictedDay()), 'Timing: the branch\'s day after the move would not be a listed QA holiday; run on that day.');
    const { D, v } = await runPolicyDay(page, {
      setup: async ({ D, nowSec }) => { test.skip(!isHoliday(D), `Timing: branch day ${iso(D)} is not a QA holiday.`); await uploadPairs(page, D, [[UPLOAD_START, 300]], { nowSec }); },
    });
    const st = await readStatus(page, D);
    actual(`D ${iso(D)} (holiday); uploaded 300 s; ${v.text}; Status ${st.text} (${st.hours} s).`);
    expect(v.kind).toBe('none');
    expect(st.hours).toBe(300);
  });

  test('REG-AP-015 Weekend, no punch: no Unapproved @regression @org-attendance-policy', async ({ page }) => {
    needsYes('REG-AP-015', `midnight engine run: ${ZONE}; ${NO_EDIT}; ${NAME()} does not punch on their weekend`);
    expected('No Unapproved; label "Weekend".');
    test.setTimeout(60 * 60_000);
    const isWeekend = (d) => d && WEEKEND.includes(d.getDay());
    test.skip(!isWeekend(predictedDay()), `Timing: the branch's day after the move would not be a weekend day (${WEEKEND_TEXT}); run on that day.`);
    const { D, v } = await runPolicyDay(page, { setup: async ({ D }) => test.skip(!isWeekend(D), `Timing: branch day ${iso(D)} is not a weekend day.`) });
    const st = await readStatus(page, D);
    actual(`D ${iso(D)} (weekend, no punch); ${v.text}; Status ${st.text}.`);
    expect(v.kind).toBe('none');
    expect(st.text).toMatch(/Weekend/i);
  });

  test('REG-AP-016 Holiday, no punch: no Unapproved @regression @org-attendance-policy', async ({ page }) => {
    needsYes('REG-AP-016', `midnight engine run: ${ZONE}; ${NO_EDIT}; ${NAME()} does not punch on a QA holiday`);
    expected('No Unapproved; label "Holiday".');
    test.setTimeout(60 * 60_000);
    const isHoliday = (d) => d && HOLIDAYS.includes(iso(d));
    test.skip(!HOLIDAYS.length, `Test data: REG_AP_HOLIDAY_DATES (YYYY-MM-DD QA holidays on ${BRANCH || 'the QA branch'}) not set in .env.`);
    test.skip(!isHoliday(predictedDay()), 'Timing: the branch\'s day after the move would not be a listed QA holiday; run on that day.');
    const { D, v } = await runPolicyDay(page, { setup: async ({ D }) => test.skip(!isHoliday(D), `Timing: branch day ${iso(D)} is not a QA holiday.`) });
    const st = await readStatus(page, D);
    actual(`D ${iso(D)} (holiday, no punch); ${v.text}; Status ${st.text}.`);
    expect(v.kind).toBe('none');
    expect(st.text).toMatch(/Holiday/i);
  });

  test('REG-AP-017 Approved full-day leave: no Unapproved @regression @org-attendance-policy', async ({ page }) => {
    needsYes('REG-AP-017', `midnight engine run: ${ZONE}; ${NO_EDIT}; applies and approves a ${LEAVE_TYPE} for ${NAME()} on D (uses balance)`);
    expected('No Unapproved; label = leave type.');
    test.setTimeout(60 * 60_000);
    let msg = '';
    // Leave approved on the branch's day, kept through the close
    const { D, v } = await runPolicyDay(page, { minMinutes: 15, setup: async ({ D }) => { msg = await approvedLeave(page, D); } });
    const st = await readStatus(page, D);
    actual(`D ${iso(D)}; leave "${msg}"; ${v.text}; Status ${st.text}.`);
    expect(v.kind).toBe('none');
    expect(st.text).toContain(LEAVE_TYPE);
  });

  test('REG-AP-018 Half-day leave plus a short worked half @regression @org-attendance-policy', async ({ page }) => {
    needsYes('REG-AP-018', `midnight engine run: ${ZONE}; ${NO_EDIT}; approves a First-Half ${LEAVE_TYPE} for ${NAME()} on D (uses balance) and uploads 300 s`);
    expected('Record 0.5 Unapproved or none (no rule yet).');
    test.setTimeout(60 * 60_000);
    let msg = '';
    const { D, v } = await runPolicyDay(page, {
      minMinutes: 18,
      setup: async ({ D, nowSec }) => { msg = await approvedLeave(page, D, 'First Half'); await uploadPairs(page, D, [[UPLOAD_START, 300]], { nowSec }); },
    });
    actual(`D ${iso(D)}; half-day leave "${msg}"; uploaded 300 s; ${v.text} (no rule yet — recorded).`);
    expect(['none', 'half']).toContain(v.kind);
  });

  test('REG-AP-019 No policy in force: no-punch days still Unapproved (N101) @regression @org-attendance-policy @prod-safe', async ({ page }) => {
    expected('For days before the policy effective dates, Unapproved leave exists for active staff (gaps = question), in two tenants.');
    const results = [];
    const check = async (tenant) => {
      await new AttendancePolicyPage(page).open();
      await pause(page, 2000);
      const dates = (await tableRows(page)).map(parseDate).filter(Boolean).sort((a, b) => a - b);
      const ls = new LeaveStatusPage(page); await ls.open(); await ls.switchToAdmin.click(); await pause(page, 2500);
      const before = (await tableRows(page)).filter((r) => /Unapproved/i.test(r) && dates[0] && parseDate(r) && parseDate(r) < dates[0]);
      results.push({ tenant, earliest: dates[0] ? listFormat(dates[0]) : 'no policy', count: before.length });
    };
    await signIn(page, 'admin'); await check(orgName());
    // A second organisation: the tester's login there, when kept in .env as <ENV>_SECOND_ORG_USER / _PASSWORD
    const second = hasAccount('SECOND_ORG') ? 'SECOND_ORG' : hasAccount('BJSDBJ') ? 'BJSDBJ' : '';   // old key name still read (renamed 2-Dec-2026)
    if (second) {
      await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }); await page.context().clearCookies();
      const p = `${envKey.toUpperCase()}_${second}_`;
      const login = new LoginPage(page); await login.open(); await login.login(process.env[p + 'USER'], process.env[p + 'PASSWORD']);
      await new DashboardPage(page).waitUntilLoaded();
      await check('a second organisation');
    } else test.info().annotations.push({ type: 'Note', description: 'A second organisation was not checked: no <ENV>_SECOND_ORG_USER / _PASSWORD in .env (the tester checks it by hand).' });
    actual(results.map((r) => `${r.tenant}: earliest policy ${r.earliest}; Unapproved before it ${r.count}`).join('; '));
    const withPolicy = results.filter((r) => r.earliest !== 'no policy');
    test.skip(!withPolicy.length, 'Test data: no attendance policy with an effective date in the checked tenant(s).');
    for (const r of withPolicy) expect(r.count, `${r.tenant}: Unapproved before the policy`).toBeGreaterThan(0);
  });

  test('REG-AP-020 Disabled policy reverts to no-policy behaviour @regression @org-attendance-policy', async ({ page }) => {
    needsYes('REG-AP-020', `midnight engine run: ${ZONE}; switches the ${BRANCH || 'QA UK'} attendance policy Enable OFF for the day (re-enabled after); uploads 300 s for ${NAME()}`);
    expected('No shortfall leave; no-punch still Unapproved.');
    test.setTimeout(60 * 60_000);
    needPolicy();
    const other = process.env.REG_AP_NOPUNCH_EMPLOYEE_NAME || '';   // optional: a QA UK colleague with no punch on D
    let otherV = null;
    const { D, v } = await runPolicyDay(page, {
      edits: { enabled: false },
      setup: async ({ D, nowSec }) => { await uploadPairs(page, D, [[UPLOAD_START, 300]], { nowSec }); },
      // Read both after the engine had time to run (10 min settle, as verdictCheck)
      check: (() => { let first = 0; return async (D) => {
        if (!first) { first = Date.now(); await signIn(page, 'admin'); }
        const r = await readUnapproved(page, D); if (other) otherV = await readUnapproved(page, D, other);
        return r.kind !== 'none' || Date.now() - first >= 10 * 60_000 ? r : null;
      }; })(),
    });
    actual(`D ${iso(D)}; policy disabled; ${NAME()} 300 s → ${v ? v.text : 'not read'}; no-punch colleague: ${other ? `${other} → ${otherV ? otherV.text : 'not read'}` : 'not checked (REG_AP_NOPUNCH_EMPLOYEE_NAME not set)'}.`);
    expect(v && v.kind).toBe('none');
    if (other) expect(otherV && otherV.kind).not.toBe('none');
  });

  test('REG-AP-021 Working-hours edit before the close re-bases the threshold @regression @org-attendance-policy', async ({ page }) => {
    const wh = process.env.REG_AP_QA_WORKING_HOUR || '';   // a QA working hour assigned to the employee only
    needsYes('REG-AP-021', `midnight engine run: ${ZONE}; ${NO_EDIT} (thresholds read only); edits working hour "${wh || 'QA'}" to a 14-min window before the close (restored after); uploads 900 s for ${NAME()}`);
    expected('900 ≥ 840 → Full, no Unapproved.');
    test.setTimeout(60 * 60_000);
    test.skip(!wh, `Test data: REG_AP_QA_WORKING_HOUR (a QA working hour assigned to ${NAME()} only) not set in .env.`);
    needPolicy();
    let was = null; let msg = '';
    try {
      const { D, v, policy } = await runPolicyDay(page, {
        minMinutes: 15,
        setup: async ({ D, nowSec }) => {
          await uploadPairs(page, D, [[UPLOAD_START, 900]], { nowSec });
          // Expected hours become 14 min (840 s): 900 s worked is ≥ Full at any Full % ≤ 100
          await signIn(page, 'admin');
          was = await workingHour(page, wh);
          ({ msg } = await workingHour(page, wh, { start: '23:00', end: '23:14' }));
          logCleanup(`Working hour "${wh}" changed ${was.start}–${was.end} → 23:00–23:14 ("${msg}"); restore to ${was.start}–${was.end}.`);
        },
      });
      actual(`D ${iso(D)}; policy Full ${policy.full} % → ${Math.round(840 * policy.full / 100)} s; uploaded 900 s; working hour "${wh}" 23:00–23:14 ("${msg}"); ${v.text}.`);
      expect(v.kind).toBe('none');
    } finally {
      if (was) {
        await signIn(page, 'admin').catch(() => {});
        const r = await workingHour(page, wh, was).then((x) => x.msg).catch((e) => `FAILED (${String(e.message).split('\n')[0]}) — restore by hand`);
        logCleanup(`Working hour "${wh}" restore to ${was.start}–${was.end}: ${r || 'no message'}.`);
      }
    }
  });

  test('REG-AP-022 Same worked time, different schedules, different verdicts @regression @org-attendance-policy', async ({ page }) => {
    needsYes('REG-AP-022', `midnight engine run: ${ZONE}; ${STRICT}; uploads the same session for ${NAME()} and a second QA UK employee`);
    expected('Rig A absent (shortfall 3320 s); Rig B Full.');
    test.setTimeout(60 * 60_000);
    // "Rig A" = a second employee on the same branch with a LONGER working hour (.env); "Rig B" = NAME()
    const [oName, oId, oE] = ['REG_AP_OTHER_EMPLOYEE_NAME', 'REG_AP_OTHER_EMPLOYEE_ID', 'REG_AP_OTHER_EXPECTED_SECONDS'].map((k) => process.env[k] || '');
    test.skip(!oName || !oId || !oE, 'Test data: REG_AP_OTHER_EMPLOYEE_NAME / _ID / REG_AP_OTHER_EXPECTED_SECONDS (a second employee on the same branch with a longer working hour) not set in .env.');
    const E = expectedSeconds(); needPolicy();
    let w = 0; let cutA; let other = null;
    const { D, v } = await runPolicyDay(page, {
      edits: { method: 'Strict' },
      setup: async ({ D, nowSec, policy }) => {
        w = cutoffs(E, policy).full; cutA = cutoffs(Number(oE), policy);
        test.skip(w >= cutA.half, `Test data: ${w} s is not below the second employee's Half (${cutA.half} s); pick an employee with a longer working hour.`);
        await uploadPairs(page, D, [[UPLOAD_START, w]], { nowSec, rows: [`${ddmmyy(D)},${oName},${oId},${hms(UPLOAD_START)},${hms(UPLOAD_START + w)}`] });
      },
      // NAME's verdict (with settle), then the second employee's for the same day
      check: (() => { const mine = dayVerdict(page); return async (D) => { const r = await mine(D); if (r) other = await readUnapproved(page, D, oName); return r; }; })(),
    });
    actual(`D ${iso(D)}; both worked ${w} s; ${oName} (Full ${cutA.full} s): ${other ? other.text : 'not read'}; ${NAME()} (Full ${w} s): ${v.text}.`);
    expect(other && other.kind).toBe('one');
    if (other && other.shortfall !== null) expect(other.shortfall).toBe(cutA.full - w);
    expect(v.kind).toBe('none');
  });

  test('REG-AP-023 Unapproved records show policy fields in Leave Status @regression @org-attendance-policy', async ({ page }) => {
    needsYes('REG-AP-023', `midnight engine run when a record kind is missing: ${ZONE}; ${STRICT} (only when a half-day record must be made)`);
    expected('0.5 for half, 1 for absent / no punch; counts match API.');
    test.setTimeout(60 * 60_000);
    const daysOf = (s) => s.rows.map((r) => parseFloat(r[s.dayCol])).filter((n) => !isNaN(n));
    await signIn(page, 'admin');
    let all = await readUnapproved(page, null);
    // Make the missing kind with one close: a half-band upload, else a no-punch day
    if (!daysOf(all).includes(0.5) && process.env.REG_AP_EXPECTED_SECONDS && POLICY) await strictUploadDay(page, (c) => Math.floor((c.full + c.half) / 2));
    else if (!daysOf(all).includes(1)) await runPolicyDay(page, {});
    await signIn(page, 'admin');
    all = await readUnapproved(page, null);
    // Open one record of each kind and read its dialog
    const opened = [];
    for (const k of [0.5, 1]) {
      const i = all.rows.findIndex((r) => parseFloat(r[all.dayCol]) === k);
      if (i < 0) continue;
      await page.locator('tbody tr').filter({ hasText: /Unapproved/ }).filter({ hasText: NAME() }).nth(i).click();
      const t = (await dialog(page).innerText().catch(() => '')).replace(/\s+/g, ' ');
      opened.push({ k, shows: new RegExp(`\\b${k}\\b`).test(t) }); await page.keyboard.press('Escape');
    }
    actual(`UI Unapproved rows ${all.rows.length} (days ${daysOf(all).join(', ') || 'none'}); API records ${all.records.length}; opened ${opened.map((o) => `${o.k}: ${o.shows ? 'shown' : 'NOT shown'} in the dialog`).join('; ') || 'none'}.`);
    test.skip(!all.rows.length, `Test data: no Unapproved record for ${NAME()}.`);
    for (const d of daysOf(all)) expect([0.5, 1]).toContain(d);
    for (const o of opened) expect(o.shows, `dialog shows ${o.k}`).toBe(true);
    if (all.records.length) expect(all.rows.length).toBe(all.records.length);
  });

  test('REG-AP-024 Late punches clear an Unapproved @regression @org-attendance-policy', async ({ page }) => {
    needsYes('REG-AP-024', `midnight engine run (up to two closes): ${ZONE} (twice when needed); ${NO_EDIT}; uploads a full day for ${NAME()} on the closed day D`);
    expected('Unapproved for D cleared (N64); record when.');
    test.setTimeout(120 * 60_000);
    const E = expectedSeconds(); needPolicy();
    // 1. Day D closes with no punch → Unapproved for D
    const first = await runPolicyDay(page, { setup: async ({ D }) => { const st = await readStatus(page, D); test.skip(st.hours > 0, `Test data: ${NAME()} already has punches on ${iso(D)}.`); } });
    const { D, policy } = first;
    test.skip(first.v.kind === 'none', `Test data: no Unapproved was made for ${iso(D)} (nothing to clear).`);
    // 2. Next day: upload a full day for D, read at once
    const msg = await uploadPairs(page, D, [[UPLOAD_START, cutoffs(E, policy).full]]);
    await signIn(page, 'admin');
    const now = await readUnapproved(page, D);
    let when = now.kind === 'none' ? 'at once after the upload' : '';
    actual(`D ${iso(D)}: ${first.v.text}; full-day upload ("${msg}"); right after: ${now.text}.`);
    // 3. Still there → read again after the next close (only when a later zone exists)
    if (!when) {
      let f = 0;   // poll until D's record is gone, or 10 min after the close
      const gone = async () => { if (!f) { f = Date.now(); await signIn(page, 'admin'); } const r = await readUnapproved(page, D); return r.kind === 'none' || Date.now() - f >= 10 * 60_000 ? r : null; };
      const next = await crossNextMidnight(page, { after: D, original: first.moved.original, check: gone });
      if (next.v && next.v.kind === 'none') when = `after the next close (${iso(next.D)})`;
      actual(`After the next close (${iso(next.D)}): ${next.v ? next.v.text : 'not read'}.`);
    }
    test.info().annotations.push({ type: 'Note', description: `Unapproved for ${iso(D)} cleared: ${when || 'NO'}` });
    expect(when, 'Unapproved for D cleared').not.toBe('');
  });

  test('REG-AP-025 Cancelled leave not back-processed @regression @org-attendance-policy', async ({ page }) => {
    needsYes('REG-AP-025', `midnight engine run: ${ZONE}; ${NO_EDIT}; approves a ${LEAVE_TYPE} for ${NAME()} on D, then cancels it after the close`);
    expected('Day keeps old label (KD-04).');
    test.setTimeout(60 * 60_000);
    // 1. Approved leave on D, through the close
    const { D } = await runPolicyDay(page, { minMinutes: 15, setup: async ({ D }) => { await approvedLeave(page, D); } });
    const before = await readStatus(page, D);
    // 2. Admin cancels the now-past leave
    await openAdminView(page); await new LeaveStatusPage(page).row(listFormat(D)).click();
    const m = await startToasts(page);
    await dialog(page).getByRole('button', { name: /^\s*Cancel( leave)?\s*$/i }).first().click(); await pause(page, 1000);
    await page.locator('[role=dialog], [role=alertdialog]').last().getByRole('button', { name: /^\s*(Cancel( leave)?|Yes|Confirm)\s*$/i }).last().click().catch(() => {});
    const msg = await toastTexts(page, m, 30_000, /Cancel|Success|error/i);
    logCleanup(`${LEAVE_TYPE} on ${iso(D)} for ${NAME()} cancelled after the close ("${msg}").`);
    // 3. The day is not re-processed: same label
    const after = await readStatus(page, D);
    actual(`D ${iso(D)}; Status before cancel ${before.text}; cancel "${msg || 'none'}"; after ${after.text}.`);
    expect(before.text).toContain(LEAVE_TYPE);
    expect(after.text).toBe(before.text);
  });

  test('REG-AP-026 Buffer method: shortfall = buffer vs buffer + 1 min @regression @org-attendance-policy', async ({ page }) => {
    needsYes('REG-AP-026', `midnight engine run, two closes: ${ZONE} (twice); edits the ${BRANCH || 'QA UK'} attendance policy to Buffer 5 min (restored after); uploads two sessions for ${NAME()}`);
    expected('First: no leave; second: shortfall leave.');
    test.setTimeout(150 * 60_000);
    const E = expectedSeconds(); needPolicy(); needTwoCloses();
    const B = 5 * 60;
    await withPolicy(page, { method: 'Buffer', buffer: 5 }, async (policy) => {
      const F = cutoffs(E, policy).full;
      // Day 1: Full − buffer → still a full day
      const d1 = await runPolicyDay(page, { setup: async ({ D, nowSec }) => { await uploadPairs(page, D, [[UPLOAD_START, F - B]], { nowSec }); } });
      // Day 2: Full − buffer − 1 min → shortfall
      const d2 = await crossNextMidnight(page, { after: d1.D, original: d1.moved.original,
        setup: async ({ D, nowSec }) => { await uploadPairs(page, D, [[UPLOAD_START, F - B - 60]], { nowSec }); },
        check: dayVerdict(page) });
      actual(`Full ${F} s, buffer ${B} s. ${iso(d1.D)}: ${F - B} s → ${d1.v.text}; ${iso(d2.D)}: ${F - B - 60} s → ${d2.v ? d2.v.text : 'not read'}.`);
      expect(d1.v.kind).toBe('none');
      expect(d2.v && d2.v.kind).not.toBe('none');
    });
  });

  test('REG-AP-027 Future-dated policy Inactive until effective, then Enabled @regression @org-attendance-policy', async ({ page }) => {
    needsYes('REG-AP-027', `midnight engine run: moves the ${FREE_BRANCH || 'free QA'} branch time zone so its midnight is minutes away; creates a QA attendance policy on that branch effective its next day (cannot be deleted; disabled after)`);
    expected('Inactive today; Enabled tomorrow.');
    test.setTimeout(60 * 60_000);
    const r = await futurePolicyDay(page);
    actual(`Policy "${r.name}" effective ${iso(r.eff)} ("${r.msg}"); on ${iso(r.D)}: ${r.before || '?'}; after the branch's midnight: ${r.after || '?'}.`);
    expect(r.before).toMatch(/Inactive/i);
    expect(r.after).toMatch(/Enabled/i);
  });

  test('REG-AP-028 Round-Off method rounds worked time before comparing @regression @org-attendance-policy', async ({ page }) => {
    needsYes('REG-AP-028', `midnight engine run, two closes: ${ZONE} (twice); edits the ${BRANCH || 'QA UK'} attendance policy to Round Off / Nearest (restored after); uploads two sessions for ${NAME()}`);
    expected('Full − 7 min rounds up to Full; Full − 8 min gives half / shortfall.');
    test.setTimeout(150 * 60_000);
    const E = expectedSeconds(); needPolicy(); needTwoCloses();
    await withPolicy(page, { method: 'Round Off', rounding: 'Nearest' }, async (policy) => {
      const F = cutoffs(E, policy).full;
      // Day 1: Full − 7 min → rounds up to Full (no leave)
      const d1 = await runPolicyDay(page, { setup: async ({ D, nowSec }) => { await uploadPairs(page, D, [[UPLOAD_START, F - 420]], { nowSec }); } });
      // Day 2: Full − 8 min → half / shortfall
      const d2 = await crossNextMidnight(page, { after: d1.D, original: d1.moved.original,
        setup: async ({ D, nowSec }) => { await uploadPairs(page, D, [[UPLOAD_START, F - 480]], { nowSec }); },
        check: dayVerdict(page) });
      // The manual records a fixed 1-minute rounding step (US13 3.7.14); the case assumes 15 min — a fail here may be that
      actual(`Full ${F} s, Round Off Nearest. ${iso(d1.D)}: ${F - 420} s → ${d1.v.text}; ${iso(d2.D)}: ${F - 480} s → ${d2.v ? d2.v.text : 'not read'}.`);
      expect(d1.v.kind).toBe('none');
      expect(d2.v && d2.v.kind).not.toBe('none');
    });
  });
});

test.describe('Regression › Organization › Attendance Policy › B. Defect retests', () => {
  test.slow();

  test('REG-AP-029 Policy Enabled on its effective date (MON-0007) @regression @org-attendance-policy', async ({ page }) => {
    needsYes('REG-AP-029', `midnight wait — moves the ${FREE_BRANCH || 'free QA'} branch time zone so its midnight is minutes away (also creates a real policy: needs the tester's yes; effective the branch's next day, disabled after)`);
    expected('Enabled on the effective date (not still Inactive).');
    test.setTimeout(60 * 60_000);
    const r = await futurePolicyDay(page);
    actual(`Policy "${r.name}" effective ${iso(r.eff)}; before the close: ${r.before || '?'}; after the branch's midnight: ${r.after || '?'}.`);
    if (!/Enabled/i.test(r.after)) failureType('Known defect', 'MON-0007 still present');
    expect(r.after).toMatch(/Enabled/i);
  });

  test('REG-AP-030 Every enabled policy has a branch or "All" (OUR-OBS-B) @regression @org-attendance-policy @prod-safe', async ({ page }) => {
    expected('Every enabled attendance policy shows a branch or "All".');
    const found = [];
    for (const who of ['admin', 'qaAdmin']) {
      await openAP(page, who);
      const h = await tableHeaders(page);
      const bi = h.findIndex((x) => /Branch/i.test(x));
      const ap = new AttendancePolicyPage(page);
      const rows = ap.rows.filter({ hasText: /Enable/i });
      for (let i = 0; i < await rows.count(); i++) {
        const row = rows.nth(i);
        const cells = await row.locator('td').allInnerTexts();
        let branch = (cells[bi >= 0 ? bi : 1] || '').trim();
        if (/View Branches/i.test(branch)) {
          await ap.viewBranches(row).first().click();
          await page.waitForTimeout(1500);
          branch = (await dialog(page).innerText().catch(() => '')).replace(/View Branches|Close|Branches/gi, '').replace(/\s+/g, ' ').trim();
          await page.keyboard.press('Escape'); await page.waitForTimeout(800);
        }
        found.push({ who, policy: (cells[0] || '').trim(), branch });
      }
    }
    const empty = found.filter((f) => !f.branch || /^-$/.test(f.branch));
    actual(`Enabled policies: ${found.map((f) => `${f.who}/${f.policy} → ${f.branch || 'none'}`).join('; ') || 'none'}.`);
    test.skip(!found.length, 'Test data: no enabled attendance policy to check.');
    if (empty.length) failureType('Known defect', 'OUR-OBS-B still present (on hold, NV)');
    expect(empty).toEqual([]);
  });
});
