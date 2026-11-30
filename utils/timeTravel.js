// ------------------------------------------------------------------
// Helpers for the time-dependent cases (tester: "try automating", 28-Nov-2026).
// Every helper here changes something beyond one QA record, so the tests that
// use them ALWAYS start with needsYes(...) — nothing here runs without a yes.
//
// 1. Time Machine (US3, Admin)  — manual C11 SET-P-02:
//    Sidebar › Time Machine (typed address renders blank) · switch OFF/ON ·
//    "Travel to*" date · "Click to Time Travel" · message "Sucess" after ~25–37 s.
//    A travel applies to EVERY organisation on the server and its credits are
//    NOT removed when switched OFF (SET-BR-001/003). withTravel() therefore
//    always switches OFF in `finally` and logs every travel to the clean-up file.
//
// 2. Branch midnight (tester's method, 23-Nov): move a QA branch's time zone so
//    its local time is a few minutes before midnight, wait for the day close,
//    read the result. Zones are restored only when that is not a backward jump
//    into a closed day; otherwise the restore is written to the clean-up file.
//
// 3. Bulk upload files (CSV) for the upload-volume cases.
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { test, expect } = require('./fixtures');
const { pickDate } = require('./datePicker');
const { startToastLog, toastsSince } = require('./toasts');

const CLEANUP = path.resolve(__dirname, '..', '..', 'Obsidian', 'Automation', 'Runs', 'Cleanup_Pending.md');

/** Appends one line to the clean-up list the tester checks after a run. */
function logCleanup(line) {
  const stamp = new Date().toISOString().replace('T', ' ').slice(0, 16);
  try {
    if (!fs.existsSync(CLEANUP)) fs.writeFileSync(CLEANUP, '# Clean-up pending after automated time-dependent cases\n\n| When (UTC) | Run | What to check / undo |\n|---|---|---|\n');
    fs.appendFileSync(CLEANUP, `| ${stamp} | ${process.env.RUN_DIR || 'local'} | ${line.replace(/\|/g, '/')} |\n`);
  } catch { /* the test annotation below still records it */ }
  test.info().annotations.push({ type: 'Clean-up', description: line });
}

/** Repeats check() every `everySec` until it returns a truthy value or `minutes` pass. Returns the last value. */
async function waitUntil(page, check, { minutes = 20, everySec = 60, label = 'condition' } = {}) {
  const end = Date.now() + minutes * 60_000;
  let last;
  while (Date.now() < end) {
    last = await check().catch(() => null);
    if (last) return last;
    await page.waitForTimeout(everySec * 1000);
  }
  test.info().annotations.push({ type: 'Note', description: `${label} not reached within ${minutes} min` });
  return last;
}

// ---------------- 1. Time Machine ----------------

async function openTimeMachine(page) {
  const nav = page.locator('nav, aside').first();
  await nav.getByRole('link', { name: /^\s*Time Machine\s*$/i }).first().click();
  await expect(page.getByText(/Click to Time Travel/i).first()).toBeVisible({ timeout: 120_000 });
}

/** Switch state as shown (the page always loads OFF, even during a travel — SET-BR-006). */
function travelSwitch(page) {
  return page.getByRole('switch').first();
}

/** Commits the current switch state with "Click to Time Travel"; returns the message (expects "Sucess"/"Success"). */
async function commitTravel(page) {
  const mark = await startToastLog(page);
  await page.getByText(/Click to Time Travel/i).first().click();
  const msgs = await toastsSince(page, mark, 90_000, /Suc+ess|error|fail/i);
  const onPage = await page.getByText(/Suc+ess/i).count();
  return msgs.join(' / ') || (onPage ? 'Sucess (on page)' : '');
}

/** Starts a forward travel to `date`. Returns the message. */
async function travelTo(page, date) {
  await openTimeMachine(page);
  const sw = travelSwitch(page);
  if ((await sw.getAttribute('aria-checked')) !== 'true') await sw.click();
  await pickDate(page, page.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}|Travel to/i }).first(), date);
  const msg = await commitTravel(page);
  logCleanup(`Time Machine travel to ${date.toDateString()} started (all organisations on this server). Credits posted stay after OFF (SET-BR-003).`);
  return msg;
}

/** Stops any active travel (switch OFF + commit). Returns the message. */
async function stopTravel(page) {
  await openTimeMachine(page);
  const sw = travelSwitch(page);
  if ((await sw.getAttribute('aria-checked')) === 'true') await sw.click();
  const msg = await commitTravel(page);
  logCleanup(`Time Machine switched OFF (message "${msg || 'none'}"). Check the switch is really OFF if this message is empty.`);
  return msg;
}

/** Travels to `date`, runs fn(), and ALWAYS stops the travel afterwards. */
async function withTravel(page, date, fn) {
  test.skip(String(process.env.ENV || 'us13').toLowerCase() !== 'us3', 'Time Machine exists on US3 only.');
  const started = await travelTo(page, date);
  try {
    return await fn(started);
  } finally {
    await stopTravel(page).catch((e) => logCleanup(`FAILED to switch Time Machine OFF automatically (${String(e.message).split('\n')[0]}) — switch it OFF by hand now.`));
  }
}

// ---------------- 2. Branch midnight via time-zone move ----------------

/** "UTC+05:30" style offset of a zone option label, in minutes; null if none. */
function offsetOf(label) {
  const m = String(label).match(/(?:UTC|GMT)\s*([+-])\s*(\d{1,2})(?::?(\d{2}))?/i);
  if (!m) return null;
  return (m[1] === '-' ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] || 0));
}

/**
 * Moves a QA branch (QA Auto org Admin must be signed in) to the time zone whose local time is
 * between `minMinutes` and `maxMinutes` before midnight now. Returns { original, chosen, midnightInMin }.
 */
async function branchToJustBeforeMidnight(page, branchName, { minMinutes = 4, maxMinutes = 25 } = {}) {
  const nav = page.locator('nav, aside').first();
  if (!(await nav.getByRole('link', { name: /^\s*Branch\s*$/i }).first().isVisible().catch(() => false))) await nav.getByRole('button', { name: /^\s*Organization\s*$/i }).first().click();
  await nav.getByRole('link', { name: /^\s*Branch\s*$/i }).first().click();
  await page.locator('tbody tr').filter({ hasText: branchName }).first().click();
  const dlg = page.locator('[role=dialog]').last();
  const tz = dlg.locator('label').filter({ hasText: /Time Zone/i }).first().locator('xpath=following::*[@role="combobox"][1]');
  const original = (await tz.innerText()).trim();
  await tz.click();
  const options = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).map((t) => t.trim());
  const nowUtcMin = new Date().getUTCHours() * 60 + new Date().getUTCMinutes();
  // local = utc + offset ; minutes to midnight = 1440 - local (mod 1440)
  const pick = options.map((o) => { const off = offsetOf(o); if (off === null) return null; const local = ((nowUtcMin + off) % 1440 + 1440) % 1440; return { o, off, toMidnight: 1440 - local }; })
    .filter((x) => x && x.toMidnight >= minMinutes && x.toMidnight <= maxMinutes)
    .sort((a, b) => a.toMidnight - b.toMidnight)[0];
  test.skip(!pick, `No time zone has its midnight ${minMinutes}–${maxMinutes} min from now; try again later.`);
  await page.locator('[cmdk-item], [role=option]').filter({ hasText: pick.o }).first().click();
  const mark = await startToastLog(page);
  await dlg.getByRole('button', { name: /^(Update|Save)$/i }).first().click();
  const msg = (await toastsSince(page, mark, 60_000, /Success|error/i)).join(' / ');
  logCleanup(`Branch "${branchName}" time zone moved from "${original}" to "${pick.o}" (midnight in ${pick.toMidnight} min). Restore to "${original}" only after its date has caught up (no backward jump).`);
  return { original, chosen: pick.o, offset: pick.off, midnightInMin: pick.toMidnight, message: msg };
}

/** Tries to put the branch zone back; only when that does not move the branch's date backwards. */
async function restoreBranchZone(page, branchName, moved) {
  const now = new Date();
  const dateAt = (off) => new Date(now.getTime() + off * 60_000).toISOString().slice(0, 10);
  const origOff = offsetOf(moved.original);
  if (origOff === null || dateAt(origOff) < dateAt(moved.offset)) {
    logCleanup(`NOT restored automatically: putting "${branchName}" back to "${moved.original}" now would move its date backwards (re-opens a closed day). Restore it after ${moved.original} reaches the same date.`);
    return false;
  }
  const nav = page.locator('nav, aside').first();
  await nav.getByRole('link', { name: /^\s*Branch\s*$/i }).first().click().catch(() => {});
  await page.locator('tbody tr').filter({ hasText: branchName }).first().click();
  const dlg = page.locator('[role=dialog]').last();
  await dlg.locator('label').filter({ hasText: /Time Zone/i }).first().locator('xpath=following::*[@role="combobox"][1]').click();
  await page.locator('[cmdk-item], [role=option]').filter({ hasText: moved.original }).first().click();
  await dlg.getByRole('button', { name: /^(Update|Save)$/i }).first().click();
  logCleanup(`Branch "${branchName}" time zone restored to "${moved.original}".`);
  return true;
}

/**
 * "+T" without waiting for real midnight — the whole cycle in one call (always behind needsYes):
 *   1. signInAdmin()  — signs in the Admin of the organisation that owns `branch`
 *   2. the branch is moved so its midnight is minMinutes–maxMinutes away
 *   3. before()       — optional: actions that must happen on the closing day (check in/out, apply leave…)
 *                       (runs right after the move, i.e. late evening of the branch's day)
 *   4. wait past the branch's midnight, then poll check() every 2 min for up to `minutes`
 *   5. the zone is restored when safe, otherwise listed in Cleanup_Pending.md
 * Returns { moved, result }. Note: the 12 AM engine is being changed (tester 19-Nov); verdicts may differ.
 */
async function crossBranchMidnight(page, { branch, signInAdmin, before = async () => {}, check, minutes = 20, minMinutes = 6, maxMinutes = 25 }) {
  test.skip(!branch, 'Test-data issue: branch name missing (e.g. <ENV>_EMPLOYEE_BRANCH in .env).');
  await signInAdmin();
  const moved = await branchToJustBeforeMidnight(page, branch, { minMinutes, maxMinutes });
  const midnightAt = Date.now() + moved.midnightInMin * 60_000;
  let result = null;
  try {
    await before(moved);
    const left = midnightAt - Date.now() + 2 * 60_000;
    if (left > 0) await page.waitForTimeout(left);                       // past the branch's midnight
    result = await waitUntil(page, check, { minutes, everySec: 120, label: `day close of ${branch}` });
    return { moved, result };
  } finally {
    await signInAdmin().catch(() => {});
    await restoreBranchZone(page, branch, moved).catch(() => logCleanup(`Could not restore "${branch}" automatically — set it back to "${moved.original}".`));
  }
}

// ---------------- 3. Bulk upload files ----------------

/** Writes a CSV with `count` rows (unique dates per employee, or duplicated) for the given employees. */
function bulkAttendanceCsv(file, employees, count, { duplicated = false } = {}) {
  const rows = ['Date,Employee Name,Employee ID,Check-In,Check-Out'];
  const start = new Date(); start.setDate(start.getDate() - 400);
  for (let i = 0; rows.length <= count; i++) {
    const e = employees[i % employees.length];
    const d = new Date(start); d.setDate(start.getDate() + (duplicated ? i % 30 : Math.floor(i / employees.length)));
    const dd = [d.getDate(), d.getMonth() + 1, d.getFullYear() % 100].map((n) => String(n).padStart(2, '0')).join('/');
    rows.push(`${dd},${e.name},${e.id},09:00:00,17:00:00`);
  }
  fs.writeFileSync(file, rows.join('\r\n') + '\r\n');
  return { file, rows: rows.length - 1 };
}

module.exports = { logCleanup, waitUntil, openTimeMachine, travelTo, stopTravel, withTravel, branchToJustBeforeMidnight, restoreBranchZone, crossBranchMidnight, bulkAttendanceCsv, CLEANUP };
