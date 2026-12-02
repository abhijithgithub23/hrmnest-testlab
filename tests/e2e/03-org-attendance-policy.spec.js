// ------------------------------------------------------------------
// E2E — Organization (part 2) › Attendance Policy (ORG-P-11, -W1, -W2, -M1, -M2, WF-13).
// Cases E2E-ORGP-047 … 074 of E2E_Test_Cases_v0.1.md (approved 29-Nov-2026).
// Reference: UserManual/Manual/B01_Organization_Setup.md (line 1960 onwards). Added, not run.
//
// Wizard / preview cases open the form and Cancel (nothing saved) in the QA Auto organisation
// ('qaAdmin'; 'admin' on Production). Saved policies only on a QA Auto branch that no policy
// covers yet (E2E_AP_FREE_BRANCH) — behind the tester's yes.
// Daily-evaluation (12 AM) cases run on the Run-as employee's branch in your organisation with the branch time-zone
// move (crossBranchMidnight), always behind the yes. Punches are uploaded for the closing day.
// Policy edits on your organisation's policy E2E_AP_POLICY are restored in finally (+ Cleanup_Pending).
// .env keys: E2E_AP_FREE_BRANCH, E2E_AP_POLICY (attendance policy covering the Run-as employee's branch),
// E2E_AP_QA_AUTO_POLICY (QA Auto policy with Effective From today or earlier),
// E2E_AP_EXPECTED_MINUTES (the Run-as employee's working hour in minutes, default 540),
// E2E_ORGP_063_MINUTES / E2E_ORGP_065_CASE (which boundary this run closes; one close per run),
// E2E_AP_UNAPPROVED_DATE, E2E_AP_HALF_DATE, E2E_AP_ABSENCE_DATE (YYYY-MM-DD, existing records),
// E2E_ORGP_049_POLICY (policy saved the day before, for the next-day re-check),
// E2E_EMPTY_ORG_USER / E2E_EMPTY_ORG_PASSWORD.
// ------------------------------------------------------------------
const fs = require('fs');
const {
  test, expect, expected, actual, failureType, signIn, openMenu, tableHeaders, tableRows, redFields,
  needsYes, field, fill, choose, clickAndRead, startToasts, toastTexts, dialog, stamp,
} = require('../../utils/sanity');
const { AttendanceStatusPage, TodaysAttendancePage } = require('../../pages/AttendancePages');
const { LeaveStatusPage } = require('../../pages/LeavePages');
const { LoginPage } = require('../../pages/LoginPage');
const { pickDate, dayLabel, addDays, listFormat } = require('../../utils/datePicker');
const { hasAccount, needEmployee, orgName } = require('../../config/environments');
const { crossBranchMidnight, logCleanup } = require('../../utils/timeTravel');
const { AttendancePolicyPage } = require('../../pages/OrganizationPolicyPages');
const { pause, waitOrGiveUp } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)
const TENANT = useTenantLeaveTypes(test);   // TENANT.leaveType: a leave type the Run-as Employee holds a balance in (Test Data "Leave type", else found / created)

const ROUTE = '/app/organization/attendancepolicy';
/** The Run-as employee (name / branch); skips the test as test data when not set. */
const NAME = () => needEmployee('NAME', 'daily-evaluation cases upload punches and read Unapproved rows of the Run-as employee');
const BRANCH = () => needEmployee('BRANCH', 'daily-evaluation cases move the Run-as employee\'s branch midnight');
const FREE_BRANCH = process.env.E2E_AP_FREE_BRANCH || '';
const POLICY = process.env.E2E_AP_POLICY || '';
const EXPECTED_MIN = Number(process.env.E2E_AP_EXPECTED_MINUTES || 540);
const pad = (n) => String(n).padStart(2, '0');
const ddmmyyyy = (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
const ddmmyy = (d) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${pad(d.getFullYear() % 100)}`;
const hms = (s) => [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60].map(pad).join(':');
const isoDate = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
const today = () => addDays(new Date(), 0);

// ---------------- helpers (only for this file) ----------------

const readWho = () => (hasAccount('QAADMIN') ? 'qaAdmin' : 'admin');

async function openAP(page, who = readWho()) {
  await signIn(page, who);
  const ap = new AttendancePolicyPage(page);
  await ap.open();
  await waitOrGiveUp(ap.addButton, 120_000);
  await pause(page, 1500);
}

/** Opens the Create Attendance Policy wizard; returns the drawer. */
async function openWizard(page) {
  await new AttendancePolicyPage(page).addButton.click();
  const d = dialog(page);
  await expect(d).toBeVisible({ timeout: 60_000 });
  await pause(page, 1000);
  return d;
}

async function cancelWizard(page) {
  const d = dialog(page);
  if (await d.isVisible().catch(() => false)) await new AttendancePolicyPage(page).cancelFirstButton(d).click().catch(() => page.keyboard.press('Escape'));
  await page.waitForTimeout(800);
}

/** Selects a calculation method card. */
async function method(d, name) { await new AttendancePolicyPage(d.page()).selectMethod(d, name); }

/** Fills step 1 (only the given parts). */
async function step1(page, d, { name, full, half, m, buffer, branch }) {
  if (name !== undefined) await fill(d, /Policy Name/i, name);
  if (m) await method(d, m);
  if (full !== undefined) await fill(d, /Full.?\s*Day Threshold/i, full);
  if (half !== undefined) await fill(d, /Half.?\s*Day Threshold/i, half);
  if (buffer !== undefined) await fill(d, /Buffer Period/i, buffer);
  if (branch) await choose(d, /^Branch/i, branch);
}

/** Next; returns { toasts, preview (bool), text }. */
async function next(page, d) {
  const mark = await startToasts(page);
  await new AttendancePolicyPage(page).nextButton(d).click();
  await pause(page, 1500);
  const toasts = await toastTexts(page, mark, 4000);
  const text = (await dialog(page).innerText().catch(() => '')).replace(/\s+/g, ' ');
  return { toasts, preview: /Attendance Calculation Preview/i.test(text), text };
}

async function back(page) {
  await new AttendancePolicyPage(page).backButton(dialog(page)).click().catch(() => dialog(page).locator('button').first().click());
  await pause(page, 1000);
}

/** Policy rows (text). */
const policyRows = async (page) => (await tableRows(page)).filter((r) => !/No data/i.test(r));

// ---- evaluation (12 AM) helpers ----

/** The Run-as employee's Employee ID from Today's Attendance (Admin of your organisation). */
async function employeeId(page) {
  if (process.env.E2E_EMPLOYEE_ID) return process.env.E2E_EMPLOYEE_ID;
  const t = new TodaysAttendancePage(page); await t.open();
  const id = (((await t.rowOf(NAME())) || [''])[0] || '').trim();
  test.skip(!id, `Test data: ${NAME()} not on Today's Attendance (set E2E_EMPLOYEE_ID).`);
  return id;
}

/** Uploads punch pairs [[startSec, durationSec], …] for the Run-as employee on day D (Admin of your organisation). */
async function uploadPairs(page, D, pairs) {
  await signIn(page, 'admin');
  const id = await employeeId(page);
  const file = test.info().outputPath(`ap-${D.getTime()}.csv`);
  fs.writeFileSync(file, ['Date,Employee Name,Employee ID,Check-In,Check-Out', ...pairs.map(([s, d]) => `${ddmmyy(D)},${NAME()},${id},${hms(s)},${hms(s + d)}`)].join('\r\n') + '\r\n');
  const r = await new AttendanceStatusPage(page).upload({ date: D, branch: BRANCH(), file });
  test.info().annotations.push({ type: 'Created data', description: `Attendance upload ${D.toDateString()} ${pairs.map(([s, d]) => `${hms(s)}–${hms(s + d)}`).join(', ')} for ${NAME()}` });
  return `${r.toast || ''} ${r.rowError || ''}`.trim();
}

/** Unapproved rows of the Run-as employee on D (Leave Status › Admin View). */
async function unapprovedOn(page, D, who = NAME()) {
  await signIn(page, 'admin');
  const ls = new LeaveStatusPage(page); await ls.open();
  await ls.switchToAdmin.click(); await pause(page, 2000);
  await ls.search.fill(who); await ls.search.press('Enter'); await pause(page, 2500);
  return (await tableRows(page)).filter((r) => /Unapproved/.test(r) && r.includes(listFormat(D)));
}

/**
 * Closes the Run-as employee's branch day once (time-zone move): before() runs on the closing day with D,
 * then waits for the close and returns { D, moved, status, unapproved }.
 */
async function closeDay(page, before = async () => {}, { branch = BRANCH(), who = NAME() } = {}) {
  test.skip(!branch, 'Test data: the branch to close (the Run-as employee\'s branch) is missing in your test data.');
  test.setTimeout(60 * 60_000);
  let D;
  const { moved, result } = await crossBranchMidnight(page, {
    branch, signInAdmin: () => signIn(page, 'admin'), minMinutes: 10,
    before: async (m) => { const x = new Date(Date.now() + m.offset * 60_000); D = new Date(x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate()); await before(D, m); },
    check: async () => {
      await signIn(page, 'admin');
      const st = new AttendanceStatusPage(page); await st.open();
      const row = (await st.filter(D, who))[0] || '';
      return row && !/updating|checked.?in|currently/i.test(row) ? row : null;
    },
  });
  const unapproved = await unapprovedOn(page, D, who);
  return { D, moved, status: result || '', unapproved };
}

/** Verdict from the Unapproved rows of a day: Full Day Present (none) / Half Day / Full Day Absence. */
const verdict = (rows) => (!rows.length ? 'Full Day Present' : (/0\.5|Half/i.test(rows.join(' ')) ? 'Half Day' : 'Full Day Absence'));
/** Two punch pairs from 01:00 branch time that add up to `sec` seconds. */
const twoPairs = (sec) => { const a = Math.floor(sec / 2); return [[3600, a], [3600 + a + 600, sec - a]]; };

/** Reads your organisation's policy POLICY (Admin) into { full, half, method, buffer, rounding, enabled }. */
async function readPolicy(page) {
  test.skip(!POLICY, 'Test data: E2E_AP_POLICY (attendance policy covering the Run-as employee\'s branch) not set in .env.');
  await openAP(page, 'admin');
  const ap = new AttendancePolicyPage(page);
  const d = await ap.openEdit(POLICY);
  const val = async (re) => ((await field(d, re).isVisible().catch(() => false)) ? (await field(d, re).inputValue().catch(() => '')).trim() : '');
  const m = await d.evaluate((el) => { let p = el.querySelector('[role=radio][aria-checked=true], input[type=radio]:checked'); while (p && p !== el) { const x = (p.innerText || '').match(/Strict|Round Off|Buffer/); if (x) return x[0]; p = p.parentElement; } return ''; });
  const rounding = (await field(d, /Rounding Type/i).isVisible().catch(() => false)) ? (await field(d, /Rounding Type/i).innerText()).trim() : '';
  const enabled = (await ap.enableSwitch(d).getAttribute('aria-checked').catch(() => 'true')) === 'true';
  const v = { full: await val(/Full.?\s*Day/i), half: await val(/Half.?\s*Day/i), method: m, buffer: await val(/Buffer Period/i), rounding, enabled };
  await cancelWizard(page);
  return v;
}
/** Applies values to POLICY and saves; returns the message. */
async function setPolicy(page, v) {
  await openAP(page, 'admin');
  const ap = new AttendancePolicyPage(page);
  const d = await ap.openEdit(POLICY);
  if (v.method) await method(d, v.method);
  if (v.full !== undefined && v.full !== '') await fill(d, /Full.?\s*Day/i, v.full);
  if (v.half !== undefined && v.half !== '') await fill(d, /Half.?\s*Day/i, v.half);
  if (v.buffer !== undefined && v.buffer !== '' && await field(d, /Buffer Period/i).isVisible().catch(() => false)) await fill(d, /Buffer Period/i, v.buffer);
  if (v.rounding && await field(d, /Rounding Type/i).isVisible().catch(() => false)) await choose(d, /Rounding Type/i, v.rounding);
  if (v.enabled !== undefined) { const sw = ap.enableSwitch(d); if (((await sw.getAttribute('aria-checked')) === 'true') !== v.enabled) await sw.click(); }
  await ap.nextButton(d).click(); await pause(page, 1500);
  return clickAndRead(dialog(page), /^(Save Policy|Update Policy|Update|Save)$/i);
}
/** Runs fn with edits applied to POLICY; restores the old values in finally. */
async function withPolicy(page, edits, fn) {
  const was = await readPolicy(page);
  const msg = await setPolicy(page, edits);
  logCleanup(`Attendance policy "${POLICY}" changed ${JSON.stringify(edits)} ("${msg}") by E2E; restore to ${JSON.stringify(was)}.`);
  try { return await fn(was); } finally {
    const r = await setPolicy(page, was).catch((e) => `FAILED (${String(e.message).split('\n')[0]}) — restore by hand`);
    logCleanup(`Attendance policy "${POLICY}" restore: ${r}.`);
  }
}

test.describe('E2E › Organization › Attendance Policy', () => {
  test.slow();

  // ======================= ORG-P-11 list =======================

  test('E2E-ORGP-047 Attendance Policy list page @e2e @org-attendance-policy @prod-safe', async ({ page }) => {
    expected('Route /app/organization/attendancepolicy; title Attendance Policy; Add Attendance Policy; columns Policy Name (sortable), Branch (View Branches), Effective From ("17 Nov 2026"), Calculation Method (Strict / Round Off / Buffer), Status (Inactive / Enabled / Disabled); Edit only, no Delete; pager "1 to N of N"; no permission group for Attendance Policy.');
    await openAP(page);
    const url = page.url();
    const headers = await tableHeaders(page);
    const rows = await policyRows(page);
    test.skip(!rows.length, 'Test data: no attendance policy in this organisation.');
    const ap = new AttendancePolicyPage(page);
    const names = async () => ap.firstColumnCells.allInnerTexts();
    await ap.header('Policy Name').click(); await pause(page, 1200);
    const asc = await names();
    await ap.header('Policy Name').click(); await pause(page, 1200);
    const desc = await names();
    const first = ap.rows.first();
    const actions = (await first.getByRole('button').allInnerTexts()).join(',');
    const deletes = await page.locator('tbody').getByRole('button', { name: /Delete|Remove/i }).count() + await page.locator('tbody [class*="trash" i]').count();
    const pager = await ap.pager.innerText().catch(() => '');
    await openMenu(page, 'Organization', 'Roles and Permissions', '/app/organization/rolesandpermissions');
    await page.locator('tbody tr').first().getByText(/View Permissions/i).click().catch(() => {});
    await pause(page, 2000);
    const permText = (await dialog(page).innerText().catch(() => '')).replace(/\s+/g, ' ');
    actual(`URL ${url}; columns ${headers.join(' | ')}; rows ${rows.slice(0, 3).join(' || ')}; asc ${asc.slice(0, 3)} desc ${desc.slice(0, 3)}; first-row actions "${actions}"; delete controls ${deletes}; pager "${pager}"; permissions mention Attendance Policy ${/Attendance Policy/i.test(permText)}.`);
    expect(url).toContain(ROUTE);
    for (const h of ['Policy Name', 'Branch', 'Effective From', 'Calculation Method', 'Status']) expect(headers.join('|')).toContain(h);
    expect(rows.join(' ')).toMatch(/\d{1,2} \w{3} \d{4}/);
    expect(rows.join(' ')).toMatch(/Strict|Round Off|Buffer/);
    expect(rows.join(' ')).toMatch(/Inactive|Enabled|Disabled/);
    expect(rows.join(' ')).toMatch(/View Branches/i);
    if (asc.length > 1) expect(asc).not.toEqual(desc);
    expect(deletes).toBe(0);
    expect(pager).toMatch(/^1 to \d+ of \d+/);
    expect(permText).not.toMatch(/Attendance Policy/i);
  });

  test('E2E-ORGP-048 Empty list @e2e @org-attendance-policy', async ({ page }) => {
    expected('"No data found!" when the organisation has no attendance policies.');
    const user = process.env.E2E_EMPTY_ORG_USER; const pass = process.env.E2E_EMPTY_ORG_PASSWORD;
    const ap = new AttendancePolicyPage(page);
    if (user && pass) { const l = new LoginPage(page); await l.open(); await l.login(user, pass); await pause(page, 6000); await ap.open(); } else await openAP(page, 'qaAdmin');
    test.skip((await policyRows(page)).length > 0, 'Test data: the organisation has attendance policies; set E2E_EMPTY_ORG_USER / E2E_EMPTY_ORG_PASSWORD.');
    const shown = await ap.noDataMessage.isVisible({ timeout: 30_000 }).catch(() => false);
    actual(`"No data found!" shown ${shown}.`);
    expect(shown).toBe(true);
  });

  test('E2E-ORGP-049 Status Inactive → Enabled on effective date @e2e @org-attendance-policy', async ({ page }) => {
    needsYes('E2E-ORGP-049', `saves a QA Auto attendance policy on ${FREE_BRANCH || 'E2E_AP_FREE_BRANCH'} effective tomorrow (re-check next day with E2E_ORGP_049_POLICY)`);
    expected('Today "Inactive"; from the effective date "Enabled" (flip timing recorded — OI-161).');
    await openAP(page, 'qaAdmin');
    const saved = process.env.E2E_ORGP_049_POLICY;
    if (saved) {
      const row = (await policyRows(page)).find((r) => r.includes(saved)) || '';
      actual(`Next-day re-check (${new Date().toString()}): row "${row}".`);
      expect(row).toMatch(/Enabled/);
      return;
    }
    test.skip(!FREE_BRANCH, 'Test data: E2E_AP_FREE_BRANCH (QA Auto branch not covered by any attendance policy) not set in .env.');
    const name = `QA Auto AP ${stamp()}`;
    const d = await openWizard(page);
    await step1(page, d, { name, m: 'Strict', full: 100, half: 50, branch: FREE_BRANCH });
    await next(page, d);
    const msg = await clickAndRead(dialog(page), /^Save Policy$/i);
    await pause(page, 2000);
    const row = (await policyRows(page)).find((r) => r.includes(name)) || '';
    if (row) logCleanup(`QA Auto attendance policy "${name}" on ${FREE_BRANCH} (E2E-ORGP-049) — re-check tomorrow with E2E_ORGP_049_POLICY="${name}", then Disable it.`);
    actual(`Saved "${msg}"; today's row "${row}". Re-check after the next 12 AM with E2E_ORGP_049_POLICY.`);
    expect(msg).toMatch(/Success/i);
    expect(row).toMatch(/Inactive/);
  });

  // ======================= ORG-P-11-W1 Step 1 =======================

  test('E2E-ORGP-050 Wizard opens with sections, help texts and defaults; Close / Cancel @e2e @org-attendance-policy @prod-safe', async ({ page }) => {
    expected('Drawer "Create Attendance Policy": Policy Name* "Enter Policy Name", Effective from* = T+1 DD/MM/YYYY, Branch (no asterisk) "Select", Enable On; Attendance Thresholds help + Full- Day 100 / Half- Day 50; Working-Hour Calculation help, cards Strict · Round Off · Buffer, default Buffer with Buffer Period* 1 "Minute"; X and Cancel close, nothing saved.');
    await openAP(page);
    const before = (await policyRows(page)).length;
    const d = await openWizard(page);
    const text = (await d.innerText()).replace(/\s+/g, ' ');
    const ap = new AttendancePolicyPage(page);
    const placeholder = await field(d, /Policy Name/i).getAttribute('placeholder');
    const eff = (await ap.effectiveDate(d).innerText().catch(() => '')).trim();
    const full = await field(d, /Full.?\s*Day/i).inputValue();
    const half = await field(d, /Half.?\s*Day/i).inputValue();
    const buffer = await field(d, /Buffer Period/i).inputValue().catch(() => '');
    const sw = await ap.enableSwitch(d).getAttribute('aria-checked');
    const branchLabel = (await d.locator('label').filter({ hasText: /^Branch/ }).first().innerText().catch(() => '')).trim();
    await ap.closeButton(d).click().catch(() => page.keyboard.press('Escape'));
    await page.waitForTimeout(800);
    const xClosed = !(await d.isVisible().catch(() => false));
    const d2 = await openWizard(page);
    await fill(d2, /Policy Name/i, `QA Auto Cancel ${stamp()}`);
    await cancelWizard(page);
    const after = (await policyRows(page)).length;
    actual(`Text: ${text.slice(0, 600)}. Placeholder "${placeholder}"; Effective from "${eff}"; Full ${full}; Half ${half}; Buffer ${buffer}; Enable ${sw}; Branch label "${branchLabel}". X closed ${xClosed}; rows ${before} → ${after}.`);
    for (const t of ['Create Attendance Policy', 'Policy Information', 'Attendance Thresholds', 'Define the percentage of expected working hours required for each attendance outcome.', 'Working-Hour Calculation', 'Choose how actual working hours should be interpreted before attendance is calculated.', 'Strict', 'Exact recorded duration', 'Round Off', 'Round calculated duration', 'Buffer', 'Allow a tolerance period', 'Minute']) expect(text).toContain(t);
    expect(placeholder).toBe('Enter Policy Name');
    expect(eff).toBe(ddmmyyyy(addDays(today(), 1)));
    expect(full).toBe('100'); expect(half).toBe('50'); expect(buffer).toBe('1');
    expect(sw).toBe('true');
    expect(branchLabel).not.toContain('*');
    expect(xClosed).toBe(true);
    expect(after).toBe(before);
  });

  test('E2E-ORGP-051 Method-dependent fields @e2e @org-attendance-policy @prod-safe', async ({ page }) => {
    expected('Round Off: Rounding Type* = Nearest, options Nearest · Minimum · Maximum; Strict: no extra field; Buffer: Buffer Period* (1) and unit (Minute; options recorded — OI-185).');
    await openAP(page);
    const d = await openWizard(page);
    await method(d, 'Round Off');
    const rtDefault = (await field(d, /Rounding Type/i).innerText().catch(() => '')).trim();
    const ap = new AttendancePolicyPage(page);
    await field(d, /Rounding Type/i).click(); await page.waitForTimeout(600);
    const rtOptions = (await ap.options.allInnerTexts()).map((t) => t.trim());
    await page.keyboard.press('Escape');
    const d1 = dialog(page);
    await method(d1, 'Strict');
    const strictExtra = (await field(d1, /Rounding Type/i).isVisible().catch(() => false)) || (await field(d1, /Buffer Period/i).isVisible().catch(() => false));
    await method(d1, 'Buffer');
    const buf = await field(d1, /Buffer Period/i).inputValue().catch(() => '');
    const unit = d1.getByText(/^Minutes?$/).first();
    const unitShown = (await unit.innerText().catch(() => '')).trim();
    await unit.click().catch(() => {}); await page.waitForTimeout(600);
    const unitOptions = (await ap.options.allInnerTexts()).map((t) => t.trim());
    await page.keyboard.press('Escape');
    await cancelWizard(page);
    actual(`Round Off: default "${rtDefault}", options ${rtOptions.join(', ')}. Strict extra field ${strictExtra}. Buffer Period "${buf}", unit "${unitShown}", unit options ${unitOptions.join(', ') || 'none'}.`);
    expect(rtDefault).toMatch(/Nearest/);
    expect(rtOptions).toEqual(['Nearest', 'Minimum', 'Maximum']);
    expect(strictExtra).toBe(false);
    expect(buf).toBe('1');
    expect(unitShown).toMatch(/Minute/);
  });

  test('E2E-ORGP-052 Next without Policy Name @e2e @org-attendance-policy @negative @prod-safe', async ({ page }) => {
    expected('Toast "Error" "Please fill in all required fields"; red border on Policy Name only; stays on step 1.');
    await openAP(page);
    const d = await openWizard(page);
    const r = await next(page, d);
    const red = await redFields(d);
    const nameRed = await field(d, /Policy Name/i).evaluate((e) => /239, 68, 68|220, 38, 38|255, 0, 0/.test(getComputedStyle(e).borderColor)).catch(() => false);
    await cancelWizard(page);
    actual(`Toasts "${r.toasts}"; preview opened ${r.preview}; red fields ${red}; Policy Name red ${nameRed}.`);
    expect(r.toasts).toMatch(/Error/);
    expect(r.toasts).toMatch(/Please fill in all required fields/);
    expect(nameRed).toBe(true);
    expect(red).toBe(1);
    expect(r.preview).toBe(false);
  });

  test('E2E-ORGP-053 Full-Day Threshold boundaries @e2e @org-attendance-policy @prod-safe', async ({ page }) => {
    expected('Full 101 refused: toast "Full Day Threshold must be between 1 and 100" (older build inline "Value must be at most 100"); 100 accepted (Preview opens); Full 1 accepted (range 1–100).');
    await openAP(page);
    const d = await openWizard(page);
    await step1(page, d, { name: `QA Auto Thr ${stamp()}`, m: 'Strict', full: 101, half: 50 });
    const r101 = await next(page, d);
    const inline101 = ((await d.innerText()).match(/Value must be at most 100|between 1 and 100/) || [''])[0];
    await step1(page, d, { full: 100, half: 50 });
    const r100 = await next(page, d);
    if (r100.preview) await back(page);
    await step1(page, dialog(page), { full: 1, half: 1 });
    const r1 = await next(page, dialog(page));
    await cancelWizard(page);
    actual(`101: toasts "${r101.toasts}", inline "${inline101}", preview ${r101.preview}. 100: preview ${r100.preview}. 1/1: toasts "${r1.toasts}", preview ${r1.preview}.`);
    expect(r101.preview).toBe(false);
    expect(`${r101.toasts} ${inline101}`).toMatch(/Full Day Threshold must be between 1 and 100|Value must be at most 100/);
    expect(r100.preview).toBe(true);
    expect(r1.toasts, 'Full 1 is inside the accepted range').not.toMatch(/between 1 and 100/);
  });

  test('E2E-ORGP-054 Half-Day must be below Full-Day @e2e @org-attendance-policy @negative @prod-safe', async ({ page }) => {
    expected('Half ≥ Full refused: toast "Full Day Threshold must be greater than Half Day Threshold" (older build inline pair incl. "Half Day Threshold must be less than Full Day Threshold"); Half 79 with Full 80 accepted.');
    await openAP(page);
    const d = await openWizard(page);
    await step1(page, d, { name: `QA Auto Half ${stamp()}`, m: 'Strict', full: 80, half: 80 });
    const eq = await next(page, d);
    const eqInline = ((await d.innerText()).match(/[^.]*Half Day Threshold must be less than Full Day Threshold|Full Day Threshold must be greater than Half Day Threshold/) || [''])[0];
    await step1(page, d, { half: 90 });
    const gt = await next(page, d);
    await step1(page, d, { half: 79 });
    const ok = await next(page, d);
    await cancelWizard(page);
    actual(`80/80: "${eq.toasts}" inline "${eqInline}" preview ${eq.preview}. 80/90: "${gt.toasts}" preview ${gt.preview}. 80/79: preview ${ok.preview}.`);
    expect(eq.preview).toBe(false); expect(gt.preview).toBe(false);
    expect(`${eq.toasts} ${eqInline}`).toMatch(/Full Day Threshold must be greater than Half Day Threshold|Half Day Threshold must be less than Full Day Threshold/);
    expect(ok.preview).toBe(true);
  });

  test('E2E-ORGP-055 Half-Day 0, negative, decimal, 99 @e2e @org-attendance-policy @prod-safe', async ({ page }) => {
    expected('Half 0: field empties, "Half Day Threshold is Required"; minus sign not accepted, no message; 50.5 accepted and shown in Preview; 99 accepted; 100 refused (must be below Full 100).');
    await openAP(page);
    const d = await openWizard(page);
    await step1(page, d, { name: `QA Auto Half ${stamp()}`, m: 'Strict', full: 100 });
    const half = field(d, /Half.?\s*Day/i);
    await half.fill('0'); await page.waitForTimeout(500);
    const v0 = await half.inputValue(); const msg0 = ((await d.innerText()).match(/Half Day Threshold is Required/) || [''])[0];
    await half.fill(''); await half.type('-5'); const vneg = await half.inputValue();
    await half.fill('50.5');
    const r505 = await next(page, d);
    const in505 = /50\.5\s*%/.test(r505.text);
    if (r505.preview) await back(page);
    await fill(dialog(page), /Half.?\s*Day/i, 99);
    const r99 = await next(page, dialog(page));
    if (r99.preview) await back(page);
    await fill(dialog(page), /Half.?\s*Day/i, 100);
    const r100 = await next(page, dialog(page));
    await cancelWizard(page);
    actual(`0 → "${v0}" message "${msg0}"; typed -5 → "${vneg}"; 50.5 preview ${r505.preview} (shown ${in505}); 99 preview ${r99.preview}; 100 preview ${r100.preview} "${r100.toasts}".`);
    expect(v0).toBe(''); expect(msg0).toBe('Half Day Threshold is Required');
    expect(vneg).not.toContain('-');
    expect(r505.preview).toBe(true); expect(in505).toBe(true);
    expect(r99.preview).toBe(true);
    expect(r100.preview).toBe(false);
  });

  test('E2E-ORGP-056 Effective from picker @e2e @org-attendance-policy @prod-safe', async ({ page }) => {
    expected('T and earlier disabled; clicking the selected date clears it ("Pick a date"); T+5 shown DD/MM/YYYY (default vs hand-picked midnight — OI-167, recorded).');
    await openAP(page);
    const d = await openWizard(page);
    const ap = new AttendancePolicyPage(page);
    const opener = () => ap.effectiveDateOpener(d);
    const T = today();
    await opener().click();
    const dis = async (x) => ap.calendarDay(dayLabel(x)).isDisabled().catch(() => null);
    const tDis = await dis(T); const tm1Dis = await dis(addDays(T, -1));
    // click the selected date (T+1) → clears
    await ap.calendarDay(dayLabel(addDays(T, 1))).click();
    await page.waitForTimeout(600);
    const cleared = (await opener().innerText().catch(() => '')).trim();
    await page.keyboard.press('Escape').catch(() => {});
    if (!(await d.isVisible().catch(() => false))) { await openWizard(page); }
    await pickDate(page, opener(), addDays(T, 5));
    const shown = (await opener().innerText().catch(() => '')).trim();
    await cancelWizard(page);
    actual(`T disabled ${tDis}, T-1 disabled ${tm1Dis}; after clicking the selected date: "${cleared}"; T+5 shown "${shown}".`);
    expect(tDis).toBe(true); expect(tm1Dis).toBe(true);
    expect(cleared).toMatch(/Pick a date/i);
    expect(shown).toBe(ddmmyyyy(addDays(T, 5)));
  });

  test('E2E-ORGP-057 Branch picker: All = uncovered branches; covered branches greyed @e2e @org-attendance-policy', async ({ page }) => {
    needsYes('E2E-ORGP-057', 'saves a QA Auto attendance policy on all uncovered QA Auto branches (one policy per branch afterwards)');
    expected('Covered branch greyed and not tickable; All ticks the uncovered branches only (chips); saved policy lists them explicitly; in the next policy every branch is greyed.');
    await openAP(page, 'qaAdmin');
    const ap = new AttendancePolicyPage(page);
    let d = await openWizard(page);
    await field(d, /^Branch/i).click(); await page.waitForTimeout(700);
    const items = ap.options;
    const info = await items.evaluateAll((els) => els.map((e) => ({ t: e.innerText.trim(), off: e.getAttribute('aria-disabled') === 'true' || e.getAttribute('data-disabled') !== null && e.getAttribute('data-disabled') !== 'false' })));
    const covered = info.filter((x) => x.off && x.t !== 'All').map((x) => x.t);
    const free = info.filter((x) => !x.off && x.t !== 'All').map((x) => x.t);
    test.skip(!free.length, 'Test data: every QA Auto branch already has an attendance policy.');
    await items.filter({ hasText: /^\s*All\s*$/ }).first().click(); await page.waitForTimeout(500);
    await page.keyboard.press('Escape');
    d = dialog(page);
    const chips = (await field(d, /^Branch/i).locator('xpath=ancestor::div[1]').innerText().catch(() => '')).replace(/\s+/g, ' ');
    const name = `QA Auto AP All ${stamp()}`;
    await step1(page, d, { name, m: 'Strict', full: 100, half: 50 });
    await next(page, d);
    const msg = await clickAndRead(dialog(page), /^Save Policy$/i);
    if (/Success/i.test(msg)) logCleanup(`QA Auto attendance policy "${name}" covers ${free.join(', ')} (E2E-ORGP-057) — Disable when done.`);
    await pause(page, 2000);
    await ap.viewBranches(ap.row(name)).click();
    const listed = (await dialog(page).innerText().catch(() => '')).replace(/\s+/g, ' ');
    await page.keyboard.press('Escape');
    d = await openWizard(page);
    await field(d, /^Branch/i).click(); await page.waitForTimeout(700);
    const after = await ap.options.evaluateAll((els) => els.filter((e) => e.innerText.trim() !== 'All').map((e) => e.getAttribute('aria-disabled') === 'true' || (e.getAttribute('data-disabled') !== null && e.getAttribute('data-disabled') !== 'false')));
    await page.keyboard.press('Escape'); await cancelWizard(page);
    actual(`Covered (greyed) ${covered.join(', ') || 'none'}; free ${free.join(', ')}; chips after All "${chips}"; save "${msg}"; View Branches "${listed}"; next policy greyed ${after.filter(Boolean).length}/${after.length}.`);
    for (const b of free) { expect(chips).toContain(b); expect(listed).toContain(b); }
    for (const b of covered) expect(chips).not.toContain(b);
    expect(listed).not.toMatch(/\bAll\b/);
    expect(after.every(Boolean)).toBe(true);
  });

  test('E2E-ORGP-058 Branch optional: branchless policy affects nobody @e2e @org-attendance-policy', async ({ page }) => {
    needsYes('E2E-ORGP-058', 'saves a QA Auto attendance policy without any branch');
    expected('Next reaches Preview with no branch; saving without branch recorded (OI-184); a branchless policy evaluates nobody (day-close effect: recorded by the evaluation cases).');
    await openAP(page, 'qaAdmin');
    const d = await openWizard(page);
    const name = `QA Auto AP NoBr ${stamp()}`;
    await step1(page, d, { name, m: 'Strict', full: 100, half: 50 });
    const r = await next(page, d);
    const msg = r.preview ? await clickAndRead(dialog(page), /^Save Policy$/i) : '';
    await pause(page, 2000);
    const row = (await policyRows(page)).find((x) => x.includes(name)) || '';
    if (row) logCleanup(`QA Auto branchless attendance policy "${name}" (E2E-ORGP-058) — Disable when done.`);
    actual(`Preview without branch ${r.preview}; save "${msg}"; row "${row}".`);
    expect(r.preview).toBe(true);
  });

  // ======================= ORG-P-11-W2 Preview =======================

  test('E2E-ORGP-059 Preview with Strict 100 / 50; Back keeps values; Cancel @e2e @org-attendance-policy @prod-safe', async ({ page }) => {
    expected('Back + title Preview; "Attendance Calculation Preview"; Expected Working Hours "Based on Schedule"; Full 100 %, Half 50 %; Method Strict; "Grace Period: None"; bands ≥ 100 % Full Day Present · 50 % – < 100 % Half Day · < 50 % Full Day Absence; example 09:00:00 / 08:30:00 / 00:30:00 → Half Day with the strict sentence; Back keeps values; Cancel closes, nothing saved.');
    await openAP(page);
    const before = (await policyRows(page)).length;
    const d = await openWizard(page);
    const name = `QA Auto Prev ${stamp()}`;
    await step1(page, d, { name, m: 'Strict', full: 100, half: 50 });
    const r = await next(page, d);
    await back(page);
    const kept = { name: await field(dialog(page), /Policy Name/i).inputValue(), full: await field(dialog(page), /Full.?\s*Day/i).inputValue(), half: await field(dialog(page), /Half.?\s*Day/i).inputValue() };
    await next(page, dialog(page));
    await cancelWizard(page);
    const after = (await policyRows(page)).length;
    actual(`Preview: ${r.text.slice(0, 900)}. After Back ${JSON.stringify(kept)}; rows ${before} → ${after}.`);
    for (const t of ['Preview', 'Attendance Calculation Preview', 'Based on Schedule', '100', '50', 'Strict', 'Grace Period: None', 'Full Day Present', 'Half Day', 'Full Day Absence', '09:00:00', '08:30:00', '00:30:00',
      'Under the strict calculation method (with no buffer or grace period applied), the employee worked 08:30:00 out of 09:00:00 expected hours (94.4%). This falls in the 50% - < 100% range, resulting in Half Day.']) expect(r.text).toContain(t);
    expect(kept).toEqual({ name, full: '100', half: '50' });
    expect(after).toBe(before);
  });

  test('E2E-ORGP-060 Preview with Buffer and Round Off @e2e @org-attendance-policy @prod-safe', async ({ page }) => {
    expected('Buffer 1: example 08:59:30 → 09:00:00 Full Day Present, "shortfall 00:00:30 within buffer 1 Minute"; Buffer 15: 08:54:00 → 09:00:00 Full Day Present; Round Off: "Round Duration: 1 Minute".');
    await openAP(page);
    const d = await openWizard(page);
    await step1(page, d, { name: `QA Auto Prev ${stamp()}`, m: 'Buffer', buffer: 1, full: 100, half: 50 });
    const b1 = await next(page, d); await back(page);
    await step1(page, dialog(page), { buffer: 15 });
    const b15 = await next(page, dialog(page)); await back(page);
    await method(dialog(page), 'Round Off');
    const ro = await next(page, dialog(page));
    await cancelWizard(page);
    actual(`Buffer 1: ${b1.text.slice(0, 500)} || Buffer 15: ${b15.text.slice(0, 500)} || Round Off: ${ro.text.slice(0, 400)}`);
    expect(b1.text).toContain('08:59:30'); expect(b1.text).toContain('Full Day Present'); expect(b1.text).toMatch(/shortfall 00:00:30 within buffer 1 Minute/i);
    expect(b15.text).toContain('08:54:00'); expect(b15.text).toContain('Full Day Present');
    expect(ro.text).toContain('Round Duration: 1 Minute');
  });

  test('E2E-ORGP-061 Rule table and example follow the thresholds @e2e @org-attendance-policy @prod-safe', async ({ page }) => {
    expected('With 50 / 25: bands ≥ 50 % Full · 25 % – < 50 % Half · < 25 % Absence; example 04:00 of 09:00 = 44.4 % → Half Day (cut-offs = working hour × %).');
    await openAP(page);
    const d = await openWizard(page);
    await step1(page, d, { name: `QA Auto Prev ${stamp()}`, m: 'Strict', full: 50, half: 25 });
    const r = await next(page, d);
    await cancelWizard(page);
    actual(`Preview: ${r.text.slice(0, 800)}`);
    expect(r.text).toMatch(/≥\s*50\s*%/);
    expect(r.text).toMatch(/25\s*%\s*[–-]\s*<\s*50\s*%/);
    expect(r.text).toMatch(/<\s*25\s*%/);
    expect(r.text).toContain('44.4%');
    expect(r.text).toMatch(/resulting in Half Day/);
  });

  test('E2E-ORGP-062 Save Policy end to end @e2e @org-attendance-policy', async ({ page }) => {
    needsYes('E2E-ORGP-062', `saves "QA Auto AP" on ${FREE_BRANCH || 'E2E_AP_FREE_BRANCH'} (QA Auto)`);
    test.skip(!FREE_BRANCH, 'Test data: E2E_AP_FREE_BRANCH (QA Auto branch not covered by any attendance policy) not set in .env.');
    expected('Toast "Success" "Attendance Policy Added Successfully"; wizard closes; row Status "Inactive", Method Strict, Effective From tomorrow; no applicability step; the branch is greyed in a new policy.');
    await openAP(page, 'qaAdmin');
    const name = `QA Auto AP ${stamp()}`;
    const d = await openWizard(page);
    await step1(page, d, { name, m: 'Strict', full: 100, half: 50, branch: FREE_BRANCH });
    const r = await next(page, d);
    const steps = r.text.match(/Applicab\w*/i);
    const msg = await clickAndRead(dialog(page), /^Save Policy$/i);
    await pause(page, 2000);
    const closed = !(await dialog(page).isVisible().catch(() => false));
    const row = (await policyRows(page)).find((x) => x.includes(name)) || '';
    if (row) logCleanup(`QA Auto attendance policy "${name}" on ${FREE_BRANCH} (E2E-ORGP-062) — Disable when done.`);
    const d2 = await openWizard(page);
    await field(d2, /^Branch/i).click(); await page.waitForTimeout(700);
    const opt = new AttendancePolicyPage(page).options.filter({ hasText: FREE_BRANCH }).first();
    const greyed = (await opt.getAttribute('aria-disabled')) === 'true' || ((await opt.getAttribute('data-disabled')) ?? 'false') !== 'false';
    await page.keyboard.press('Escape'); await cancelWizard(page);
    const tomorrow = addDays(today(), 1);
    actual(`Applicability step: ${steps ? steps[0] : 'none'}. Save "${msg}"; closed ${closed}; row "${row}"; branch greyed in a new policy ${greyed}.`);
    expect(msg).toMatch(/Success/); expect(msg).toMatch(/Attendance Policy Added Successfully/);
    expect(closed).toBe(true);
    expect(row).toMatch(/Inactive/); expect(row).toMatch(/Strict/);
    expect(row).toContain(`${pad(tomorrow.getDate())} ${tomorrow.toLocaleString('en-US', { month: 'short' })} ${tomorrow.getFullYear()}`);
    expect(steps).toBeNull();
    expect(greyed).toBe(true);
  });

  // ======================= ORG-P-11 Daily evaluation (WF-13) =======================

  test('E2E-ORGP-063 Full / Half / Absence bands at exact boundaries (9 h, 100/50, Strict) @e2e @org-attendance-policy', async ({ page }) => {
    needsYes('E2E-ORGP-063', `moves "${BRANCH()}" (${orgName()}) so its midnight is minutes away; uploads ${NAME()}'s punches; sets "${POLICY || 'E2E_AP_POLICY'}" to Strict 100/50 Enabled (restored)`);
    const E = EXPECTED_MIN;
    const minutes = Number(process.env.E2E_ORGP_063_MINUTES || E);
    const band = { [E]: 'Full Day Present', [E - 1]: 'Half Day', [E / 2]: 'Half Day', [E / 2 - 1]: 'Full Day Absence' }[minutes];
    test.skip(!band, `E2E_ORGP_063_MINUTES must be one of ${E}, ${E - 1}, ${E / 2}, ${E / 2 - 1} (one boundary per run).`);
    expected(`${E} min → Full Day Present, no record; ${E - 1} → 0.5-day Unapproved; ${E / 2} → Half (≥ used, OI-164); ${E / 2 - 1} → Full Day Absence; records only after the 12 AM run; worked time = sum of all pairs. This run: ${minutes} min → ${band}.`);
    await withPolicy(page, { method: 'Strict', full: 100, half: 50, enabled: true }, async () => {
      const r = await closeDay(page, async (D) => { await uploadPairs(page, D, twoPairs(minutes * 60)); });
      actual(`${r.D.toDateString()} (${r.moved.chosen}): ${minutes} min in two pairs; status "${r.status}"; Unapproved ${r.unapproved.join(' || ') || 'none'} → ${verdict(r.unapproved)}.`);
      expect(verdict(r.unapproved)).toBe(band);
    });
  });

  test('E2E-ORGP-064 Missing / partial punches @e2e @org-attendance-policy @negative', async ({ page }) => {
    needsYes('E2E-ORGP-064', `moves "${BRANCH()}" (${orgName()}) so its midnight is minutes away; ${NAME()} checks in only (or does not punch)`);
    const kind = process.env.E2E_ORGP_064_CASE || 'checkin-only';
    expected(`A day with check-in only and a day with no punches both become Unapproved after midnight. This run: ${kind}.`);
    const r = await closeDay(page, async () => {
      if (kind === 'checkin-only') {
        await signIn(page, 'employee');
        const { CheckInPage } = require('../../pages/AttendancePages');
        const ci = new CheckInPage(page); await ci.open();
        if ((await ci.state()) !== 'active') await ci.press(ci.checkInButton);
      }
    });
    actual(`${r.D.toDateString()} (${r.moved.chosen}) ${kind}: status "${r.status}"; Unapproved ${r.unapproved.join(' || ') || 'none'}.`);
    expect(r.unapproved.length).toBeGreaterThan(0);
  });

  test('E2E-ORGP-065 Methods in evaluation @e2e @org-attendance-policy', async ({ page }) => {
    needsYes('E2E-ORGP-065', `moves "${BRANCH()}" (${orgName()}) so its midnight is minutes away; changes "${POLICY || 'E2E_AP_POLICY'}" method (restored); uploads punches`);
    const E = EXPECTED_MIN * 60;
    const cases = {
      'buffer-5-ok': { edit: { method: 'Buffer', buffer: 5 }, sec: E - 5 * 60, want: 'Full Day Present' },
      'buffer-5-short': { edit: { method: 'Buffer', buffer: 5 }, sec: E - 6 * 60, want: 'Half Day' },
      'round-min': { edit: { method: 'Round Off', rounding: 'Minimum' }, sec: E - 60 + 49, want: 'Half Day' },
      'round-max': { edit: { method: 'Round Off', rounding: 'Maximum' }, sec: E - 60 + 39, want: 'Full Day Present' },
      'round-nearest-03': { edit: { method: 'Round Off', rounding: 'Nearest' }, sec: E - 60 + 3, want: 'Half Day' },
      'round-nearest-38': { edit: { method: 'Round Off', rounding: 'Nearest' }, sec: E - 60 + 38, want: 'Full Day Present' },
    };
    const key = process.env.E2E_ORGP_065_CASE || 'buffer-5-ok';
    const c = cases[key];
    test.skip(!c, `E2E_ORGP_065_CASE must be one of ${Object.keys(cases).join(', ')} (one per run).`);
    expected(`Buffer 5: E-5 min Full, E-6 min Half; Round Off Minimum E-1 min+49 s → Half; Maximum E-1 min+39 s → Full; Nearest +03 s → Half, +38 s → Full (switches at :30 s). This run: ${key} → ${c.want}.`);
    await withPolicy(page, { ...c.edit, full: 100, half: 50, enabled: true }, async () => {
      const r = await closeDay(page, async (D) => { await uploadPairs(page, D, [[3600, c.sec]]); });
      actual(`${key}: ${r.D.toDateString()} worked ${hms(c.sec)}; Unapproved ${r.unapproved.join(' || ') || 'none'} → ${verdict(r.unapproved)}.`);
      expect(verdict(r.unapproved)).toBe(c.want);
    });
  });

  test('E2E-ORGP-066 Skipped days @e2e @org-attendance-policy', async ({ page }) => {
    needsYes('E2E-ORGP-066', `moves "${BRANCH()}" (${orgName()}) so its midnight is minutes away on a weekend / holiday / WFH / cancelled-leave day of ${NAME()}`);
    const kind = process.env.E2E_ORGP_066_KIND || '';
    test.skip(!/^(weekend|holiday|wfh|cancelled-leave)$/.test(kind), 'Test data: E2E_ORGP_066_KIND (weekend | holiday | wfh | cancelled-leave — what the closing day is for the Run-as employee) not set in .env.');
    expected(`No Unapproved for a weekend, holiday, approved WFH, or a day with any leave record (even cancelled). This run: ${kind}.`);
    const r = await closeDay(page);
    actual(`${r.D.toDateString()} (${kind}, ${r.moved.chosen}): status "${r.status}"; Unapproved ${r.unapproved.join(' || ') || 'none'}.`);
    expect(r.unapproved).toEqual([]);
  });

  test('E2E-ORGP-067 Outcome only on the Leave side @e2e @org-attendance-policy @prod-safe', async ({ page }) => {
    const day = process.env.E2E_AP_HALF_DATE;
    test.skip(!day, 'Test data: E2E_AP_HALF_DATE (YYYY-MM-DD of an existing Half Unapproved for the Run-as employee) not set in .env.');
    expected('Attendance Status shows raw hours only; attendance reports do not apply the policy; the outcome is visible only in Leave Status Unapproved.');
    const D = isoDate(day);
    await signIn(page, 'admin');
    const st = new AttendanceStatusPage(page); await st.open();
    const row = (await st.filter(D, NAME()))[0] || '';
    await openMenu(page, 'Reports', 'Attendance Report', '/app/reports/attendance').catch(() => {});
    const report = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).replace(/\s+/g, ' ');
    const un = await unapprovedOn(page, D);
    actual(`Attendance Status ${D.toDateString()}: "${row}". Attendance report mentions Half Day ${/Half Day/i.test(report)}. Unapproved: ${un.join(' || ') || 'none'}.`);
    expect(row).not.toMatch(/Half Day|Absence|Unapproved/i);
    expect(report).not.toMatch(/Half Day/i);
    expect(un.length).toBeGreaterThan(0);
  });

  test('E2E-ORGP-068 No-policy branch and days before Effective From @e2e @org-attendance-policy', async ({ page }) => {
    needsYes('E2E-ORGP-068', `moves a branch of ${orgName()} without an attendance policy (or with a future Effective From) so its midnight is minutes away`);
    const branch = process.env.E2E_AP_NO_POLICY_BRANCH; const who = process.env.E2E_AP_NO_POLICY_EMPLOYEE;
    test.skip(!branch || !who, 'Test data: E2E_AP_NO_POLICY_BRANCH / E2E_AP_NO_POLICY_EMPLOYEE (a branch of your organisation without an active policy and one of its employees) not set in .env.');
    expected('Unapproved for each working day without punches, also without an (effective) policy (rule applied — OI-165).');
    const r = await closeDay(page, async () => {}, { branch, who });
    actual(`${who} on ${branch}, ${r.D.toDateString()} (${r.moved.chosen}): status "${r.status}"; Unapproved ${r.unapproved.join(' || ') || 'none'}.`);
    expect(r.unapproved.length).toBeGreaterThan(0);
  });

  test('E2E-ORGP-069 Later punches clear the Unapproved @e2e @org-attendance-policy', async ({ page }) => {
    const day = process.env.E2E_AP_UNAPPROVED_DATE;
    test.skip(!day, 'Test data: E2E_AP_UNAPPROVED_DATE (YYYY-MM-DD of an existing Unapproved day of the Run-as employee) not set in .env.');
    expected('Intended: after uploading punches for D, they show on Attendance Status and D is no longer Unapproved; currently on US3 the Unapproved stays (OI-166).');
    const D = isoDate(day);
    const before = await unapprovedOn(page, D);
    test.skip(!before.length, `Test data: no Unapproved for ${NAME()} on ${D.toDateString()}.`);
    const up = await uploadPairs(page, D, [[9 * 3600, EXPECTED_MIN * 60]]);
    const st = new AttendanceStatusPage(page); await st.open();
    const row = (await st.filter(D, NAME()))[0] || '';
    const after = await unapprovedOn(page, D);
    actual(`Before: ${before.join(' || ')}. Upload "${up}". Attendance Status "${row}". After: ${after.join(' || ') || 'none'}.`);
    expect(row).toMatch(/\d{1,2}:\d{2}/);
    if (after.length) failureType('Known defect', 'OI-166 still present (Unapproved stays after later punches)');
    expect(after).toEqual([]);
  });

  test('E2E-ORGP-070 Balance only changes on admin action; dashboard count @e2e @org-attendance-policy', async ({ page }) => {
    const half = process.env.E2E_AP_HALF_DATE; const abs = process.env.E2E_AP_ABSENCE_DATE;
    const LEAVE = process.env.E2E_LEAVE_TYPE || TENANT.leaveType;
    test.skip(!half || !abs, 'Test data: E2E_AP_HALF_DATE / E2E_AP_ABSENCE_DATE (YYYY-MM-DD of a Half and an Absence Unapproved of the Run-as employee) not set in .env.');
    expected(`Before admin action no balance change; after Approve (Half, ${LEAVE}) 0.5 is deducted and after LOP (Absence) 1.0 LOP is recorded; Dashboard "Unapproved Leaves (This Year)" = Leave Status Unapproved for the year.`);
    const balance = async () => {
      await signIn(page, 'employee');
      await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
      const t = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).replace(/\s+/g, ' ');
      const m = t.match(new RegExp(`${LEAVE}[^0-9]*(\\d+(?:\\.\\d+)?)`));
      return m ? Number(m[1]) : NaN;
    };
    const b0 = await balance();
    const act = async (D, label, extra) => {
      await signIn(page, 'admin');
      const ls = new LeaveStatusPage(page); await ls.open();
      await ls.switchToAdmin.click(); await pause(page, 2000);
      await ls.search.fill(NAME()); await ls.search.press('Enter'); await pause(page, 2500);
      await ls.row(NAME(), listFormat(D), 'Unapproved').click();
      await page.getByRole('button', { name: new RegExp(`^${label}$`, 'i') }).last().click();
      if (extra) await extra();
      const mark = await startToasts(page);
      await page.getByRole('button', { name: /^(Confirm|Submit|Yes|Save)$/i }).last().click().catch(() => {});
      return toastTexts(page, mark, 20_000);
    };
    const m1 = await act(isoDate(half), 'Approve', async () => { await page.getByRole('combobox').last().click(); await page.locator('[cmdk-item], [role=option]').filter({ hasText: LEAVE }).first().click(); });
    const m2 = await act(isoDate(abs), 'LOP');
    test.info().annotations.push({ type: 'Created data', description: `Unapproved ${half} approved as ${LEAVE}; ${abs} marked LOP (${NAME()})` });
    const b1 = await balance();
    const dashText = (await page.goto('/app/dashboard').then(() => page.waitForTimeout(5000)).then(() => page.getByText(/Unapproved Leaves \(This Year\)/i).first().locator('xpath=..').innerText()).catch(() => '')).replace(/\s+/g, ' ');
    const dash = Number((dashText.match(/(\d+(?:\.\d+)?)/) || [0, NaN])[1]);
    await signIn(page, 'admin');
    const ls = new LeaveStatusPage(page); await ls.open();
    await ls.switchToAdmin.click(); await pause(page, 2000);
    await ls.search.fill(NAME()); await ls.search.press('Enter'); await pause(page, 2500);
    const year = String(new Date().getFullYear());
    const yearUnapproved = (await tableRows(page)).filter((r) => /Unapproved/.test(r) && r.includes(year)).length;
    actual(`${LEAVE} balance ${b0} → ${b1}. Approve "${m1}"; LOP "${m2}". Dashboard "${dashText}" (${dash}); Leave Status Unapproved this year ${yearUnapproved}.`);
    expect(b0 - b1).toBeCloseTo(0.5, 2);
    expect(dash).toBe(yearUnapproved);
  });

  test('E2E-ORGP-071 Expected hours = employee working hour; edit re-bases next midnight @e2e @org-attendance-policy', async ({ page }) => {
    needsYes('E2E-ORGP-071', `changes ${NAME()}'s working hour to E2E_AP_ALT_WORKING_HOUR (restored) and moves their branch so its midnight is minutes away`);
    const alt = process.env.E2E_AP_ALT_WORKING_HOUR; const altMin = Number(process.env.E2E_AP_ALT_WORKING_MINUTES || 480);
    test.skip(!alt, 'Test data: E2E_AP_ALT_WORKING_HOUR (name of an 8 h QA working hour in your organisation) not set in .env.');
    expected(`Preview shows "Based on Schedule"; cut-offs use the employee's own working hour: after the change to ${alt}, ${altMin} min worked is a Full Day from the next midnight run.`);
    await openAP(page, 'admin');
    const d = await openWizard(page);
    await step1(page, d, { name: `QA Auto Prev ${stamp()}`, m: 'Strict', full: 100, half: 50 });
    const prev = await next(page, d);
    await cancelWizard(page);
    const setWorkingHour = async (value) => {
      await signIn(page, 'admin');
      const { EmployeeListPage } = require('../../pages/EmployeeListPage');
      const list = new EmployeeListPage(page); await list.open(); await list.searchFor(NAME());
      await page.getByText(NAME()).first().click(); await pause(page, 3000);
      const box = page.getByText(/^Working Hours?$/).first().locator('xpath=following::*[@role="combobox"][1]');
      const was = (await box.innerText()).trim();
      await box.click(); await page.locator('[cmdk-item], [role=option]').filter({ hasText: value }).first().click();
      await clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Update|Save)$/i);
      return was;
    };
    let original = '';
    try {
      const r = await closeDay(page, async (D) => {
        original = await setWorkingHour(alt);
        logCleanup(`${NAME()}'s working hour changed "${original}" → "${alt}" (E2E-ORGP-071); restore to "${original}".`);
        await uploadPairs(page, D, twoPairs(altMin * 60));
      });
      actual(`Preview "Based on Schedule" ${/Based on Schedule/.test(prev.text)}. ${r.D.toDateString()}: ${altMin} min with ${alt}; Unapproved ${r.unapproved.join(' || ') || 'none'} → ${verdict(r.unapproved)}.`);
      expect(prev.text).toContain('Based on Schedule');
      expect(verdict(r.unapproved)).toBe('Full Day Present');
    } finally {
      if (original) await setWorkingHour(original).then(() => logCleanup(`${NAME()}'s working hour restored to "${original}".`)).catch(() => logCleanup(`Restore ${NAME()}'s working hour to "${original}" by hand.`));
    }
  });

  // ======================= ORG-P-11-M1 Edit =======================

  test('E2E-ORGP-072 Edit two-step: prefilled, date rules, Cancel, save @e2e @org-attendance-policy', async ({ page }) => {
    needsYes('E2E-ORGP-072', 'changes Half-Day of the QA Auto attendance policy E2E_AP_QA_AUTO_POLICY to 40 (restored)');
    const pol = process.env.E2E_AP_QA_AUTO_POLICY;
    test.skip(!pol, 'Test data: E2E_AP_QA_AUTO_POLICY (QA Auto attendance policy with Effective From today or earlier) not set in .env.');
    expected('Fields prefilled; every date up to and including today disabled, even the stored date; Cancel closes without saving even with the picker open; save stores Half 40 (message recorded — OI-163); list updated.');
    await openAP(page, 'qaAdmin');
    const ap = new AttendancePolicyPage(page);
    const openEdit = async () => ap.openEdit(pol);
    let d = await openEdit();
    const pre = { name: await field(d, /Policy Name/i).inputValue(), full: await field(d, /Full.?\s*Day/i).inputValue(), half: await field(d, /Half.?\s*Day/i).inputValue() };
    const stored = (await ap.effectiveDate(d).innerText().catch(() => '')).trim();
    await ap.effectiveDateOpener(d).click();
    const cal = ap.calendar;
    const [sd, sm, sy] = stored.split('/').map(Number);
    const storedDate = stored ? new Date(sy, sm - 1, sd) : today();
    const T = today();
    const tDis = await ap.calendarDay(dayLabel(T)).isDisabled().catch(() => null);
    if (storedDate.getMonth() !== T.getMonth() && await cal.locator('select').count() >= 2) { await cal.locator('select').nth(0).selectOption(String(storedDate.getMonth())); await cal.locator('select').nth(1).selectOption(String(storedDate.getFullYear())); }
    const sDis = await ap.calendarDay(dayLabel(storedDate)).isDisabled().catch(() => null);
    await ap.cancelFirstButton(d).click({ force: true }).catch(() => page.keyboard.press('Escape'));
    await pause(page, 1000);
    const closed = !(await dialog(page).isVisible().catch(() => false));
    if (!closed) await cancelWizard(page);
    d = await openEdit();
    await fill(d, /Half.?\s*Day/i, 40);
    const prev = await next(page, d);
    const msg = await clickAndRead(dialog(page), /^(Save Policy|Update Policy|Update|Save)$/i);
    logCleanup(`QA Auto attendance policy "${pol}" Half-Day changed ${pre.half} → 40 (E2E-ORGP-072); restored below.`);
    await pause(page, 1500);
    d = await openEdit();
    const saved = await field(d, /Half.?\s*Day/i).inputValue();
    await fill(d, /Half.?\s*Day/i, pre.half);
    await next(page, d);
    const restore = await clickAndRead(dialog(page), /^(Save Policy|Update Policy|Update|Save)$/i);
    actual(`Prefilled ${JSON.stringify(pre)}, stored date "${stored}". Today disabled ${tDis}; stored date disabled ${sDis}; Cancel with picker open closed ${closed}. Preview shows 40 % ${/40\s*%/.test(prev.text)}; save "${msg}"; reopened Half "${saved}"; restore "${restore}".`);
    expect(pre.name).toBe(pol);
    expect(tDis).toBe(true); expect(sDis).toBe(true);
    expect(closed).toBe(true);
    expect(prev.text).toMatch(/40\s*%/);
    expect(saved).toBe('40');
  });

  test('E2E-ORGP-073 Disable instead of delete @e2e @org-attendance-policy', async ({ page }) => {
    needsYes('E2E-ORGP-073', 'switches the QA Auto attendance policy E2E_AP_QA_AUTO_POLICY off (re-enabled at the end)');
    const pol = process.env.E2E_AP_QA_AUTO_POLICY;
    test.skip(!pol, 'Test data: E2E_AP_QA_AUTO_POLICY (Enabled QA Auto attendance policy) not set in .env.');
    expected('Status "Disabled"; no Delete anywhere; evaluation effect after disabling recorded (OI-163).');
    await openAP(page, 'qaAdmin');
    const ap = new AttendancePolicyPage(page);
    const toggle = async () => {
      const d = await ap.openEdit(pol, 1000);
      await ap.enableSwitch(d).click();
      await next(page, d);
      return clickAndRead(dialog(page), /^(Save Policy|Update Policy|Update|Save)$/i);
    };
    const msg = await toggle();
    logCleanup(`QA Auto attendance policy "${pol}" disabled (E2E-ORGP-073); re-enabled below.`);
    await pause(page, 1500);
    const row = (await policyRows(page)).find((r) => r.includes(pol)) || '';
    const deletes = await page.getByRole('button', { name: /Delete|Remove/i }).count();
    const back2 = await toggle();
    actual(`Disable "${msg}"; row "${row}"; delete controls ${deletes}; re-enable "${back2}". Next-midnight effect: not run here (OI-163).`);
    expect(row).toMatch(/Disabled/);
    expect(deletes).toBe(0);
  });

  // ======================= ORG-P-11-M2 View Branches =======================

  test('E2E-ORGP-074 View Branches lists explicit branches @e2e @org-attendance-policy @prod-safe', async ({ page }) => {
    expected('Each covered branch listed by name (not "All"); the window closes (layout recorded — OI-184).');
    await openAP(page);
    const ap = new AttendancePolicyPage(page);
    const rows = ap.rows.filter({ hasText: /View Branches/i });
    test.skip(!(await rows.count()), 'Test data: no attendance policy with branches.');
    await ap.viewBranches(rows.first()).click();
    const d = dialog(page);
    await expect(d).toBeVisible({ timeout: 30_000 });
    const text = (await d.innerText()).replace(/\s+/g, ' ');
    await ap.doneOrCloseButton(d).click().catch(() => page.keyboard.press('Escape'));
    await page.waitForTimeout(800);
    const closed = !(await d.isVisible().catch(() => false));
    actual(`Window "${text}"; closed ${closed}.`);
    expect(text).not.toMatch(/^\s*(Branches:?)?\s*All\s*$/);
    expect(text.replace(/Branches:?|Done|Close/g, '').trim().length).toBeGreaterThan(0);
    expect(closed).toBe(true);
  });
});
