// ------------------------------------------------------------------
// REGRESSION — 14. Organization › Leave Policy (REG-LP-001…044), approved 28-Nov-2026
// (Obsidian/Automation/TestCases/Regression/Regression_Test_Cases_v0.1.md § 14). Added, not yet run.
//   A. Functional regression  REG-LP-001…020
//   B. Defect / finding retests REG-LP-021…044 (assert the CORRECT behaviour; a known defect
//      still present is marked "Known defect").
//   C. Master workbook — not automated.
// Writes only in the QA Auto organisation (qaAdmin). New names start with "QA Auto".
// The Advanced Leave Builder (Entitlement, Applicable to, Restrictions) is built on US3, so those
// cases skip elsewhere. Time Machine cases are server-wide: they need the tester's yes and are
// done by hand.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, tableHeaders, tableRows, needsYes, manualOnly, redFields, fill, choose, clickAndRead, dialog, stamp, field } = require('../../utils/sanity');
const { addDays, pickDate } = require('../../utils/datePicker');
const { envKey } = require('../../config/environments');
const { readState, saveState } = require('../../utils/runState');
const { withTravel, waitUntil } = require('../../utils/timeTravel');
const { LeavePolicyPage } = require('../../pages/OrganizationPolicyPages');
const { pause, waitOrGiveUp } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)
const TENANT = useTenantLeaveTypes(test);   // TENANT.leaveType: a leave type the Run-as Employee holds a balance in (Test Data "Leave type", else found / created)

const S = 'regression-lp';

// ---------------- time-travel cases (tester 28-Nov: "try automating") ----------------
// Each one: create a QA policy with the setting under test → Time Machine travel past the
// credit / reset / tier date → read Leave Balance or the Ledger until the credit shows
// (credits appear ~8 min after the travel, SET-BR-007) → travel switched OFF in `finally`.
// Server-wide: every case is behind needsYes and US3 only.

/** First day of the month `n` months ahead, plus `plusDays`. */
function monthStart(n, plusDays = 1) { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + n); d.setDate(1 + plusDays); d.setHours(0, 0, 0, 0); return d; }
/** 2 January of next year (just past a calendar-year reset). */
function pastYearReset() { return new Date(new Date().getFullYear() + 1, 0, 2); }

/** Travels to `date`, then polls Leave Balance rows of `policy` until match(rows) is truthy. Returns the rows. */
async function travelAndReadBalance(page, date, policy, match = (rows) => rows.length > 0, minutes = 20) {
  return withTravel(page, date, async () => waitUntil(page, async () => {
    const rows = await balanceRowsWith(page, policy);
    return match(rows) ? rows : null;
  }, { minutes, everySec: 120, label: `credit for ${policy} after travel to ${date.toDateString()}` }));
}

/** Ledger rows of a policy (QA Auto). */
async function ledgerRows(page, policy) {
  await openMenu(page, 'Leave', 'Leave Ledger');
  await page.getByText(policy, { exact: true }).first().click().catch(() => {});
  await pause(page, 3000);
  return tableRows(page);
}

/** Numbers after the policy name in a Leave Balance row (Total, Applied, Balance …). */
const numbersAfter = (row, name) => (row.slice(row.indexOf(name) + name.length).match(/-?\d+(\.\d+)?/g) || []).map(Number);

// ---------------- small rules ----------------

/** Case runs only on US3 (Advanced Leave Builder). */
function us3Only(why) {
  test.skip(envKey !== 'us3', `US3 only: ${why}`);
}

/** Marks the failure as the known defect when it is still there. */
function stillPresent(isPresent, ids) {
  if (isPresent) failureType('Known defect', `${ids} still present`);
}

// ---------------- Leave Policy page helpers ----------------

/** QA Auto admin opens Organization › Leave Policy. */
async function openLP(page) {
  await signIn(page, 'qaAdmin');
  const lp = new LeavePolicyPage(page);
  await lp.open();
  await waitOrGiveUp(lp.builderButton, 120_000);
}

/** Opens the Leave Builder (dialog or page). */
async function openBuilder(page) {
  return new LeavePolicyPage(page).openBuilder();
}

/** Opens the Advanced builder; skips when this build has none. */
async function openAdvanced(page) {
  const f = await openBuilder(page);
  const adv = new LeavePolicyPage(page).advancedOption(f);
  test.skip(!(await adv.count()), 'Advanced Leave Builder not on this server/build (Leave built on US3).');
  await adv.click(); await pause(page, 1500);
  return f;
}

/** Clicks a builder step / tab by its name. */
async function goTab(f, name) {
  await new LeavePolicyPage(f.page()).goTab(f, name);
}

/** Clicks Next in the builder. */
async function next(f) {
  await new LeavePolicyPage(f.page()).next(f);
}

/** Visible validation on screen: toast, "required" text or red fields. */
async function validationShown(page, f) {
  return (await f.getByText(/required|please|must|invalid/i).count()) + (await redFields(f));
}

/** Fills Basic Information of an Advanced policy (Days unless told). */
async function basicInfo(f, { name, code, unit = 'Days' }) {
  await fill(f, /Leave Name|Policy Name|^Name/i, name);
  await fill(f, /Code/i, code).catch(() => {});
  await fill(f, /Description/i, 'QA auto regression').catch(() => {});
  await choose(f, /Unit/i, unit).catch(() => {});
}

/** Creates a QA Advanced days policy with the given accrual; returns { name, msg }. */
async function createAdvanced(page, { accrual = 'One Time', count = 6, extra = async () => {} } = {}) {
  const s = stamp(); const name = `QA Auto Adv ${s}`;
  const f = await openAdvanced(page);
  await basicInfo(f, { name, code: `QA${s.slice(-3)}` });
  await goTab(f, 'Entitlement');
  await choose(f, /Accrual/i, accrual).catch(() => {});
  await fill(f, /No.? ?of Leaves|Count|Accrual (Count|Value)/i, count).catch(() => {});
  await extra(f);
  await goTab(f, 'Applicable to');
  for (const l of [/Branch/i, /Gender/i, /Marital/i, /Employment|Job Type/i]) await choose(f, l).catch(() => {});
  const msg = await clickAndRead(f, /^(Save|Add|Create|Submit)$/i);
  if (/Success/i.test(msg)) test.info().annotations.push({ type: 'Created data', description: `Advanced leave policy ${name} (${accrual} ${count})` });
  return { name, msg };
}

/** Opens a row action (Edit / View / Delete) by button name or aria-label. */
async function rowAction(page, name, action) {
  return new LeavePolicyPage(page).rowAction(name, action);
}

/** First QA policy listed (name), or ''. */
async function firstQaPolicy(page) {
  return ((await tableRows(page)).find((r) => /^QA/i.test(r)) || '').split(/\s{2,}| \| /)[0].replace(/\s+\d.*$/, '').trim();
}

/** Leave Balance admin view rows that contain a text. */
async function balanceRowsWith(page, text) {
  await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
  await page.getByRole('button', { name: 'Switch to Admin View' }).click().catch(() => {});
  await pause(page, 3000);
  return (await tableRows(page)).filter((r) => r.includes(text));
}

test.describe('Regression › Organization › Leave Policy', () => {
  test.slow();

  // ======================= A. Functional regression =======================

  test('REG-LP-001 Leave Builder opens an existing policy and re-saves unchanged @regression @org-leave-policy', async ({ page }) => {
    // Data flag "needs yes: non-QA data (only if non-QA saved)": the non-QA policy is only viewed, never saved.
    expected('Single entitlement form, "No.of Leaves", Days; QA save "Updated successfully", values unchanged');
    us3Only('the QA Advanced policy is a US3 feature.');
    await openLP(page);
    // 1. A days policy of the organisation's own (2-Dec-2026: never a fixed name): view its tabs, then Close
    const v = await rowAction(page, TENANT.leaveType, 'View|Edit');
    const viewText = (await v.innerText()).replace(/\s+/g, ' ');
    await page.keyboard.press('Escape'); await pause(page, 1000);
    // 2. A QA Advanced policy: open and Save unchanged
    const qa = readState(S).advanced || await firstQaPolicy(page);
    test.skip(!qa, 'Test data: no QA policy in the QA Auto organisation yet (REG-LP-004 creates one).');
    const e = await rowAction(page, qa, 'Edit');
    const beforeText = (await e.innerText()).replace(/\s+/g, ' ');
    const msg = await clickAndRead(e, /^(Save|Update)$/i);
    const e2 = await rowAction(page, qa, 'Edit');
    const afterText = (await e2.innerText()).replace(/\s+/g, ' ');
    await page.keyboard.press('Escape');
    actual(`Casual Leave view: ${viewText.slice(0, 160)}. ${qa} save: "${msg || 'none'}"; values ${beforeText === afterText ? 'unchanged' : 'CHANGED'}.`);
    expect(viewText).toMatch(/No.? ?of Leaves/i);
    expect(viewText).toMatch(/Days/i);
    expect(msg).toMatch(/Updated successfully/i);
    expect(afterText).toBe(beforeText);
  });

  test('REG-LP-002 New basic type reaches in-audience employees at once @regression @org-leave-policy', async ({ page }) => {
    expected('Both show Total 3, Balance 3 (also covers vault REG-LP-002/007/008, ADO 10635)');
    await openLP(page);
    // 1. Create a QA basic 3-day type for the QA UK branch
    const s = stamp(); const name = `QA Auto Basic ${s}`;
    const f = await openBuilder(page);
    await fill(f, /Leave Name/i, name); await fill(f, /No.? of Leaves/i, '3'); await fill(f, /Code/i, `B${s.slice(-3)}`); await fill(f, /Description/i, 'QA auto regression');
    for (const l of [/Expir/i, /Visible/i, /Gender/i, /Marital/i]) await choose(f, l).catch(() => {});
    await choose(f, /Branch/i, 'QA UK').catch(() => choose(f, /Branch/i));
    const msg = await clickAndRead(f, /^(Add|Save|Create)$/i);
    if (/Success/i.test(msg)) test.info().annotations.push({ type: 'Created data', description: `Basic leave type ${name}, 3 days, QA UK` });
    // 2. Within 1 minute: two QA UK employees show Total 3 / Balance 3
    await page.waitForTimeout(60_000);
    const rows = await balanceRowsWith(page, name);
    const ok = rows.filter((r) => /\b3\b.*\b0\b.*\b3\b/.test(r.slice(r.indexOf(name))));
    actual(`"${msg || 'none'}"; after 1 min ${rows.length} employee row(s) with ${name}; with 3/0/3: ${ok.length}.`);
    expect(msg).toMatch(/Success/i);
    expect(ok.length).toBeGreaterThanOrEqual(2);
  });

  test('REG-LP-003 Unit of an assigned policy cannot change @regression @org-leave-policy @negative', async ({ page }) => {
    expected('Refused "Unit can\'t change after…"; balances unchanged');
    us3Only('Unit is an Advanced Leave Builder field.');
    await openLP(page);
    const qa = readState(S).advanced;
    test.skip(!qa, 'Test data: needs the assigned QA Advanced days policy from REG-LP-004.');
    const e = await rowAction(page, qa, 'Edit');
    await choose(e, /Unit/i, 'Hours').catch(() => {});
    const msg = await clickAndRead(e, /^(Save|Update)$/i, 20_000);
    const inline = await e.getByText(/Unit can.?t change/i).count();
    await page.keyboard.press('Escape');
    actual(`Unit Days → Hours on ${qa}: "${msg || 'none'}"; inline refusal ×${inline}.`);
    expect(msg).not.toMatch(/Updated successfully/i);
    expect(`${msg} ${inline ? 'Unit can\'t change' : ''}`).toMatch(/Unit can.?t change/i);
  });

  test('REG-LP-004 One Time accrual credits on the configured day @regression @org-leave-policy', async ({ page }) => {
    expected('Credited same day (Q-44): 6');
    us3Only('One Time accrual is an Advanced Leave Builder setting.');
    await openLP(page);
    // 1. Create a QA Advanced days policy, One Time 6, today
    const { name, msg } = await createAdvanced(page, { accrual: 'One Time', count: 6 });
    if (/Success/i.test(msg)) saveState(S, { advanced: name });
    // 2. Read the balances of the employees it applies to
    await page.waitForTimeout(60_000);
    const rows = await balanceRowsWith(page, name);
    const six = rows.filter((r) => /\b6\b/.test(r.slice(r.indexOf(name))));
    actual(`"${msg || 'none'}"; ${rows.length} employee row(s) with ${name}; showing 6: ${six.length}.`);
    expect(msg).toMatch(/Success/i);
    expect(rows.length).toBeGreaterThan(0);
    expect(six.length).toBe(rows.length);
  });

  test('REG-LP-005 Contract hours do not scale a days policy @regression @org-leave-policy @prod-safe', async () => {
    expected('Both 6');
    test.skip(true, 'Test data: needs two QA employees with contract hours 10 and 48 on the same 6-day policy (not set up in QA Auto).');
  });

  test('REG-LP-006 Round-off unticked keeps decimals @regression @org-leave-policy', async ({ page }) => {
    needsYes('REG-LP-006', 'Time Machine travel (server-wide; credits posted stay after OFF)');
    expected('3.33, not 4.0 (US3)');
    us3Only('Time Machine and the Advanced Leave Builder are on US3.');
    test.setTimeout(45 * 60_000);
    await openLP(page);
    // 1. QA policy: 8 per year, prorated, Round Off unticked
    const { name, msg } = await createAdvanced(page, {
      accrual: 'Yearly', count: 8,
      extra: async (f) => {
        const lp = new LeavePolicyPage(page);
        await lp.prorateBox(f).check().catch(() => {});
        const ro = lp.roundOffBox(f);
        if (await ro.isChecked().catch(() => false)) await ro.click();
      },
    });
    test.skip(!/Success/i.test(msg), `Policy not created: "${msg}"`);
    // 2. Travel past the next credit date and read the balances
    const rows = await travelAndReadBalance(page, monthStart(1), name, (r) => r.length > 0);
    const values = (rows || []).map((r) => numbersAfter(r, name)[0]).filter((n) => n !== undefined);
    const decimals = values.filter((n) => !Number.isInteger(n));
    actual(`${name}: credits after travel ${values.join(', ') || 'none'}; non-whole values ${decimals.join(', ') || 'none'}.`);
    stillPresent(values.length > 0 && decimals.length === 0, 'D-25, LV-RND-04 (rounded although Round Off unticked)');
    expect(values.length, 'credits posted').toBeGreaterThan(0);
    expect(decimals.length, 'prorated credit keeps decimals (e.g. 3.33)').toBeGreaterThan(0);
  });

  test('REG-LP-007 Each carry-forward mode saves @regression @org-leave-policy', async ({ page }) => {
    expected('Every mode persists exactly');
    us3Only('Carry Forward is an Advanced Leave Builder setting.');
    await openLP(page);
    const qa = readState(S).advanced;
    test.skip(!qa, 'Test data: needs the QA Advanced policy from REG-LP-004.');
    // Each variant: set it, save, re-open and read it back
    const variants = [
      { label: 'plain', set: async (e) => { await choose(e, /Carry Forward( Type| Mode)?/i, 'Count').catch(() => {}); await fill(e, /Count/i, 2); } },
      { label: 'with expiry', set: async (e) => { await fill(e, /Expir/i, 3).catch(() => {}); } },
      { label: 'overall limit', set: async (e) => { await fill(e, /Overall Limit|Max(imum)? Limit/i, 5).catch(() => {}); } },
      { label: 'Percentage', set: async (e) => { await choose(e, /Carry Forward( Type| Mode)?/i, 'Percentage').catch(() => {}); await fill(e, /Percentage|Count/i, 50); } },
      { label: 'Unit', set: async (e) => { await choose(e, /Carry Forward( Type| Mode)?/i, 'Unit').catch(() => {}); await fill(e, /Unit|Count/i, 1); } },
    ];
    const lost = []; const log = [];
    for (const v of variants) {
      const e = await rowAction(page, qa, 'Edit'); await goTab(e, 'Entitlement');
      await v.set(e);
      const wanted = (await e.innerText()).match(/Carry Forward[\s\S]{0,300}/i)?.[0].replace(/\s+/g, ' ') || '';
      const msg = await clickAndRead(e, /^(Save|Update)$/i);
      const e2 = await rowAction(page, qa, 'Edit'); await goTab(e2, 'Entitlement');
      const back = (await e2.innerText()).match(/Carry Forward[\s\S]{0,300}/i)?.[0].replace(/\s+/g, ' ') || '';
      await page.keyboard.press('Escape');
      log.push(`${v.label}: "${msg || 'none'}"`);
      if (!/Success/i.test(msg) || back !== wanted) lost.push(v.label);
    }
    actual(`${log.join('; ')}. Not persisted: ${lost.join(', ') || 'none'}.`);
    expect(lost).toEqual([]);
  });

  test('REG-LP-008 Switching mode/unit keeps Count and Max Limit @regression @org-leave-policy @prod-safe', async ({ page }) => {
    expected('Values kept');
    us3Only('Carry Forward is an Advanced Leave Builder setting.');
    await openLP(page);
    const f = await openAdvanced(page);
    await goTab(f, 'Entitlement');
    // Enter Count and Max Limit, then switch the mode / unit back and forth
    await fill(f, /Count/i, 4); await fill(f, /Max(imum)? Limit/i, 7);
    for (const m of ['Percentage', 'Count']) await choose(f, /Carry Forward( Type| Mode)?/i, m).catch(() => {});
    for (const u of ['Hours', 'Days']) await choose(f, /Unit/i, u).catch(() => {});
    const count = await field(f, /Count/i).inputValue().catch(() => '');
    const max = await field(f, /Max(imum)? Limit/i).inputValue().catch(() => '');
    await page.keyboard.press('Escape');
    actual(`After switching: Count "${count}", Max Limit "${max}". (Not saved.)`);
    expect([count, max]).toEqual(['4', '7']);
  });

  test('REG-LP-009 Opening Entitlement step keeps Applicable to @regression @org-leave-policy @prod-safe', async ({ page }) => {
    expected('Applicable to unchanged (use Next only)');
    us3Only('Applicable to is an Advanced Leave Builder step.');
    await openLP(page);
    const f = await openAdvanced(page);
    await goTab(f, 'Applicable to');
    const chosen = await choose(f, /Branch/i).catch(() => '');
    // Back to Entitlement with the step buttons, then forward with Next only
    await new LeavePolicyPage(page).backButton(f).click().catch(() => goTab(f, 'Entitlement'));
    await pause(page, 1000);
    await next(f);
    const now = (await field(f, /Branch/i).innerText().catch(() => '')).trim();
    await page.keyboard.press('Escape');
    actual(`Branch chosen "${chosen}"; after Entitlement and Next: "${now}". (Not saved.)`);
    expect(chosen).not.toBe('');
    expect(now).toContain(chosen);
  });

  test('REG-LP-010 Birth Month anchor with no DOB not replaced by joining month @regression @org-leave-policy', async () => {
    expected('Not silently using joining month; record behaviour');
    us3Only('Birth Month anchor is an Advanced Leave Builder setting.');
    test.skip(true, 'Test data: needs a QA employee without a Date of Birth and a credit date to read (QA Auto employees all have a DOB).');
  });

  test('REG-LP-011 Cannot be taken together lists every type; search beyond 10 @regression @org-leave-policy @prod-safe', async ({ page }) => {
    expected('All listed; search finds it');
    us3Only('"Cannot be taken together" is an Advanced Restrictions setting.');
    await openLP(page);
    const types = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    test.skip(types.length <= 10, `Test data: only ${types.length} leave types (needs more than 10).`);
    const f = await openAdvanced(page);
    await goTab(f, 'Restrictions');
    await field(f, /taken together/i).click(); await pause(page, 1000);
    const { options } = new LeavePolicyPage(page);
    const listed = await options.count();
    const eleventh = types[10].split(' ').slice(0, 3).join(' ');
    await page.keyboard.type(eleventh); await pause(page, 1000);
    const found = await options.filter({ hasText: eleventh }).count();
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    actual(`${types.length} types; listed ${listed}; search "${eleventh}" → ${found}. (Not saved.)`);
    expect(listed).toBeGreaterThanOrEqual(types.length - 1);       // all other types
    expect(found).toBeGreaterThan(0);
  });

  test('REG-LP-012 Delete dialog names the policy @regression @org-leave-policy @prod-safe', async ({ page }) => {
    expected('Dialog shows that policy\'s name');
    await openLP(page);
    const qa = readState(S).advanced || await firstQaPolicy(page);
    test.skip(!qa, 'Test data: no QA policy in the QA Auto organisation.');
    const d = new LeavePolicyPage(page).confirmDialog;
    await rowAction(page, qa, 'Delete');
    const text = (await d.innerText().catch(() => '')).replace(/\s+/g, ' ');
    // Cancel — never delete
    await d.getByRole('button', { name: /^(Cancel|No)$/i }).first().click().catch(() => page.keyboard.press('Escape'));
    actual(`Delete dialog: "${text.slice(0, 160)}". (Cancelled.)`);
    expect(text).toContain(qa);
  });

  test('REG-LP-013 Validation message on every step @regression @org-leave-policy @negative @prod-safe', async ({ page }) => {
    expected('A visible message every time; no silent block');
    us3Only('the step-by-step builder is the Advanced Leave Builder.');
    await openLP(page);
    const f = await openAdvanced(page);
    const silent = [];
    for (const step of ['Basic Information', 'Levels of Approval', 'Entitlement', 'Applicable to', 'Restrictions']) {
      await goTab(f, step).catch(() => {});
      await new LeavePolicyPage(page).nextOrSaveButton(f).click(); await pause(page, 1500);
      if (!(await validationShown(page, f))) silent.push(step);
    }
    await page.keyboard.press('Escape');
    actual(`Steps with no visible message on a blank Next: ${silent.join(', ') || 'none'}. (Not saved.)`);
    expect(silent).toEqual([]);
  });

  test('REG-LP-014 Prorate unticked: nothing for the joining period @regression @org-leave-policy', async ({ page }) => {
    needsYes('REG-LP-014', 'Time Machine travel (server-wide) + a QA employee who joined this month');
    expected('0 for joining period; first credit = next scheduled (US3)');
    us3Only('Time Machine and the Advanced Leave Builder are on US3.');
    const joiner = process.env.REG_QA_JOINER_NAME;
    test.skip(!joiner, 'Test data: set REG_QA_JOINER_NAME to a QA Auto employee who joined this month (created by SAN-EMP-004 / REG-EMP-004).');
    test.setTimeout(45 * 60_000);
    await openLP(page);
    // 1. QA policy: Monthly 1, Prorate unticked
    const { name, msg } = await createAdvanced(page, {
      accrual: 'Monthly', count: 1,
      extra: async (f) => { const p = new LeavePolicyPage(page).prorateBox(f); if (await p.isChecked().catch(() => false)) await p.click(); },
    });
    test.skip(!/Success/i.test(msg), `Policy not created: "${msg}"`);
    const before = (await balanceRowsWith(page, name)).find((r) => r.includes(joiner)) || '';
    // 2. Travel just past next month's credit and read the joiner's row
    const rows = await travelAndReadBalance(page, monthStart(1), name, (r) => r.some((x) => x.includes(joiner)));
    const after = (rows || []).find((r) => r.includes(joiner)) || '';
    const [b0] = numbersAfter(before, name); const [b1] = numbersAfter(after, name);
    actual(`${joiner} on ${name}: before travel ${b0 ?? 'no row'}; after travel to next month ${b1 ?? 'no row'}.`);
    stillPresent(b0 > 0, 'N174, LV-PRO-01 (credit for the joining period)');
    expect(b0 || 0, 'nothing for the joining period').toBe(0);
    expect(b1, 'first credit = the next scheduled one').toBe(1);
  });

  test('REG-LP-015 Effective date = later of Validity From and Effective After @regression @org-leave-policy', async ({ page }) => {
    expected('Later of the two');
    us3Only('Validity From / Effective After are Advanced Leave Builder settings.');
    await openLP(page);
    // Validity From = today + 20 days; Effective After = 1 month (later one wins)
    const from = addDays(new Date(), 20);
    const { name, msg } = await createAdvanced(page, {
      accrual: 'Monthly', count: 1,
      extra: async (f) => {
        await fill(f, /Effective After/i, 1).catch(() => {});
        await choose(f, /Effective After.*(Unit|Period)|Period/i, 'Months').catch(() => {});
        const vf = f.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).first();
        await pickDate(page, vf, from).catch(() => {});
      },
    });
    // The Ledger of a QA employee shows the first credit date
    await openMenu(page, 'Leave', 'Leave Ledger');
    await page.getByText(name, { exact: true }).first().click().catch(() => {});
    await pause(page, 3000);
    const first = (await tableRows(page)).find((r) => /credit|accru/i.test(r)) || '';
    actual(`"${msg || 'none'}"; Validity From ${from.toDateString()}; Effective After 1 month; first credit row: ${first || 'none'}.`);
    expect(msg).toMatch(/Success/i);
    expect(first, 'a first credit row').not.toBe('');
  });

  test('REG-LP-016 Advanced policy reaches employees without 20–30 min delay @regression @org-leave-policy', async ({ page }) => {
    expected('Record time to appear (delay = defect per N141)');
    us3Only('Advanced Leave Builder.');
    test.setTimeout(40 * 60_000);                       // reads at 1, 10 and 30 minutes
    await openLP(page);
    const { name, msg } = await createAdvanced(page, { accrual: 'One Time', count: 2 });
    let appeared = null;
    for (const minute of [1, 10, 30]) {
      await page.waitForTimeout((minute === 1 ? 1 : minute === 10 ? 9 : 20) * 60_000);
      if ((await balanceRowsWith(page, name)).length) { appeared = minute; break; }
    }
    actual(`"${msg || 'none'}"; first seen in Leave Balance after: ${appeared ? `${appeared} min` : 'NOT within 30 min'} (no profile saves).`);
    stillPresent(appeared !== 1, 'N141, LV-SYS-01 (delay)');
    expect(appeared).toBe(1);
  });

  test('REG-LP-017 Max Limit caps plain carry forward @regression @org-leave-policy', async ({ page }) => {
    needsYes('REG-LP-017', 'Time Machine travel past the yearly reset (server-wide)');
    expected('Carried = Max Limit');
    us3Only('Time Machine and the Advanced Leave Builder are on US3.');
    test.setTimeout(45 * 60_000);
    await openLP(page);
    // 1. QA policy: One Time 10 now, yearly reset 1 Jan, Carry Forward (plain) with Max Limit 3
    const { name, msg } = await createAdvanced(page, {
      accrual: 'One Time', count: 10,
      extra: async (f) => {
        await choose(f, /Reset/i, 'Yearly').catch(() => {});
        await choose(f, /Carry Forward/i).catch(() => {});
        await fill(f, /Max(imum)? ?Limit/i, 3).catch(() => {});
      },
    });
    test.skip(!/Success/i.test(msg), `Policy not created: "${msg}"`);
    // 2. Travel just past the reset, read the carried balance
    const rows = await travelAndReadBalance(page, pastYearReset(), name, (r) => r.length > 0);
    const balances = (rows || []).map((r) => numbersAfter(r, name).pop());
    const over = balances.filter((b) => b > 3);
    actual(`${name}: balances after the reset ${balances.join(', ') || 'none'}; above Max Limit 3: ${over.join(', ') || 'none'}.`);
    expect(balances.length).toBeGreaterThan(0);
    expect(over, 'carried amount capped at Max Limit 3').toEqual([]);
  });

  test('REG-LP-018 Monthly 0.5 credit stays 0.5 in Ledger @regression @org-leave-policy', async ({ page }) => {
    needsYes('REG-LP-018', 'Time Machine travel one month ahead (server-wide)');
    expected('0.5, not rounded');
    us3Only('Time Machine and the Leave Ledger are on US3.');
    test.setTimeout(45 * 60_000);
    await openLP(page);
    const { name, msg } = await createAdvanced(page, { accrual: 'Monthly', count: 6 });   // 6 per year = 0.5 per month
    test.skip(!/Success/i.test(msg), `Policy not created: "${msg}"`);
    await travelAndReadBalance(page, monthStart(1), name, (r) => r.length > 0);
    // The travel is OFF again here; credits stay (SET-BR-003) — read the Ledger
    const credits = (await ledgerRows(page, name)).filter((r) => /credit|accru/i.test(r));
    const rounded = credits.filter((r) => !/\b0\.5\b/.test(r));
    actual(`${credits.length} credit row(s) in the Ledger; not 0.5: ${rounded.slice(0, 3).join(' | ') || 'none'}.`);
    stillPresent(rounded.length > 0, 'N35, N137 (monthly credit rounded)');
    expect(credits.length).toBeGreaterThan(0);
    expect(rounded).toEqual([]);
  });

  test('REG-LP-019 Multiple entitlement transition @regression @org-leave-policy', async ({ page }) => {
    needsYes('REG-LP-019', 'Time Machine travel past the tier date (server-wide)');
    expected('Credit switches to tier 2 from the right date');
    us3Only('Multiple entitlement periods are an Advanced Leave Builder feature (US3).');
    test.setTimeout(60 * 60_000);
    await openLP(page);
    // Tier 1: Monthly 1 from start; tier 2: Monthly 2 effective after 2 months
    const { name, msg } = await createAdvanced(page, {
      accrual: 'Monthly', count: 1,
      extra: async (f) => {
        await new LeavePolicyPage(page).addEntitlementPeriodButton(f).click();
        await pause(f.page(), 1000);
        await fill(f.locator('[data-entitlement], fieldset, section').last(), /Effective After/i, 2).catch(() => fill(f, /Effective After/i, 2));
        await choose(f, /Accrual/i, 'Monthly').catch(() => {});
        await fill(f, /No.? ?of Leaves|Count/i, 2).catch(() => {});
      },
    });
    test.skip(!/Success/i.test(msg), `Policy not created: "${msg}"`);
    const firstTier = await travelAndReadBalance(page, monthStart(1), name);
    const secondTier = await travelAndReadBalance(page, monthStart(3), name);
    const total = (rows) => (rows || []).map((r) => numbersAfter(r, name)[0]);
    actual(`${name}: after 1 month ${total(firstTier).join(', ')}; after 3 months ${total(secondTier).join(', ')} (tier 2 = +2 per month from month 3).`);
    const step = (total(secondTier)[0] || 0) - (total(firstTier)[0] || 0);
    expect(step, 'tier 2 credits (2/month) after the tier date').toBeGreaterThanOrEqual(3);
  });

  test('REG-LP-020 Forward travel reaches Leave Balance; OFF commit; HR blocked @regression @org-leave-policy', async ({ page }) => {
    needsYes('REG-LP-020', 'Time Machine travel (server-wide; Nishla + tester)');
    expected('Credits appear; "Sucess" toast; OFF committed; HR no access (US3 only)');
    us3Only('Time Machine is on US3.');
    test.setTimeout(50 * 60_000);
    await openLP(page);
    const { name, msg } = await createAdvanced(page, { accrual: 'Monthly', count: 12 });
    test.skip(!/Success/i.test(msg), `Policy not created: "${msg}"`);
    const { travelTo, stopTravel } = require('../../utils/timeTravel');
    // 1. Forward travel: message text
    const onMsg = await travelTo(page, monthStart(1));
    let seen = []; let offMsg = '';
    try {
      // 2. Read the balance at 10, 20 and 30 minutes
      for (const wait of [10, 10, 10]) {
        await page.waitForTimeout(wait * 60_000);
        seen.push((await balanceRowsWith(page, name)).length);
      }
    } finally {
      // 3. Switch OFF and commit
      offMsg = await stopTravel(page);
    }
    // 4. HR access (only when an HR-only login is configured)
    let hr = 'not checked (set REG_HR_USER / REG_HR_PASSWORD)';
    if (process.env.REG_HR_USER && process.env.REG_HR_PASSWORD) {
      await page.evaluate(() => localStorage.clear()); await page.context().clearCookies();
      const { LoginPage } = require('../../pages/LoginPage');
      const lp = new LoginPage(page); await lp.open(); await lp.login(process.env.REG_HR_USER, process.env.REG_HR_PASSWORD);
      await pause(page, 5000);
      hr = (await page.locator('nav, aside').getByText(/Time Machine/i).count()) ? 'HR SEES Time Machine' : 'hidden for HR';
    }
    actual(`ON: "${onMsg || 'none'}"; rows with ${name} at 10/20/30 min: ${seen.join('/')}; OFF: "${offMsg || 'none'}"; HR: ${hr}.`);
    expect(onMsg).toMatch(/Suc+ess/i);
    expect(Math.max(...seen), 'credits reached Leave Balance').toBeGreaterThan(0);
    expect(offMsg).toMatch(/Suc+ess/i);
    if (!/not checked/.test(hr)) expect(hr).toBe('hidden for HR');
  });

  // ======================= B. Defect / finding retests =======================

  test('REG-LP-021 Retest MON-0041: new Advanced policy not given until profile save @regression @org-leave-policy', async ({ page }) => {
    expected('Balance visible within ~1 min (Basic does)');
    await openLP(page);
    const { name, msg } = await createAdvanced(page, { accrual: 'One Time', count: 2 });   // skips if no Advanced builder
    await page.waitForTimeout(60_000);
    const rows = await balanceRowsWith(page, name);
    actual(`"${msg || 'none'}"; after 1 min ${rows.length} employee row(s) with ${name} (no profile saved).`);
    stillPresent(rows.length === 0, 'MON-0041, MON-0024, VX-20, LV-SYS-01 (ADO 10635)');
    expect(msg).toMatch(/Success/i);
    expect(rows.length).toBeGreaterThan(0);
  });

  test('REG-LP-022 Retest D-04: default types (Casual/Sick) not assigned to later hires @regression @org-leave-policy', async () => {
    expected('Assigned');
    us3Only('D-04 is a US3 finding.');
    test.skip(true, 'Test data: needs a newly added QA employee (temp-mail inbox, Employee module); add one, then read their Leave Balance.');
  });

  test('REG-LP-023 Retest MON-0042: One Time accrual dated on joining day credits 0 @regression @org-leave-policy', async () => {
    expected('Full credit (E12 / Q-44)');
    test.skip(true, 'Test data: needs a new QA employee joining today (temp-mail inbox) on a QA One Time-on-DOJ policy.');
  });

  test('REG-LP-024 Retest D-06: Applicable-to mandatory fields not enforced @regression @org-leave-policy @negative', async ({ page }) => {
    expected('Refused');
    us3Only('D-06 is a US3 finding.');
    await openLP(page);
    const s = stamp(); const name = `QA Auto NoAud ${s}`;
    const f = await openAdvanced(page);
    await basicInfo(f, { name, code: `NA${s.slice(-3)}` });
    await goTab(f, 'Entitlement'); await choose(f, /Accrual/i, 'One Time').catch(() => {}); await fill(f, /Count|No.? ?of Leaves/i, 1).catch(() => {});
    // Applicable to left blank; switch tabs and Save
    await goTab(f, 'Applicable to'); await goTab(f, 'Restrictions');
    const msg = await clickAndRead(f, /^(Save|Add|Create|Submit)$/i, 20_000);
    const saved = /Success/i.test(msg);
    if (saved) test.info().annotations.push({ type: 'Created data', description: `Advanced policy ${name} with no audience (saved)` });
    actual(`"${msg || 'none'}"; saved: ${saved ? 'YES' : 'no'}.`);
    stillPresent(saved, 'D-06, BUG-12 (ADO 9930/6880)');
    expect(saved).toBe(false);
  });

  test('REG-LP-025 Retest D-37: Opening Entitlement tab clears Applicable To @regression @org-leave-policy @prod-safe', async ({ page }) => {
    expected('Values kept');
    us3Only('D-37 is a US3 finding.');
    await openLP(page);
    const f = await openAdvanced(page);
    await goTab(f, 'Applicable to');
    const chosen = await choose(f, /Branch/i).catch(() => '');
    // Click the Entitlement tab directly, then come back
    await goTab(f, 'Entitlement'); await goTab(f, 'Applicable to');
    const now = (await field(f, /Branch/i).innerText().catch(() => '')).trim();
    await page.keyboard.press('Escape');
    actual(`Branch "${chosen}" → after the Entitlement tab: "${now}". (Not saved.)`);
    stillPresent(!now.includes(chosen), 'D-37 (ADO 9963)');
    expect(now).toContain(chosen);
  });

  test('REG-LP-026 Retest OUR-O-24: re-choosing a select\'s current value clears it @regression @org-leave-policy @prod-safe', async ({ page }) => {
    expected('Value kept');
    us3Only('OUR-O-24 is a US3 finding.');
    await openLP(page);
    const f = await openAdvanced(page);
    const picked = await choose(f, /Unit/i, 'Days').catch(() => '');
    await choose(f, /Unit/i, 'Days').catch(() => {});                // the same value again
    const now = (await field(f, /Unit/i).innerText().catch(() => '')).trim();
    await page.keyboard.press('Escape');
    actual(`Unit "${picked}" re-chosen → shows "${now}". (Not saved.)`);
    stillPresent(!now.includes('Days'), 'OUR-O-24');
    expect(now).toContain('Days');
  });

  test('REG-LP-027 Retest D-36: CF Unit / expiry / overall-limit refused; mode switch zeroes; expiry not in Ledger @regression @org-leave-policy', async ({ page }) => {
    expected('Saves; expiry shown in Ledger');
    us3Only('D-36 is a US3 finding.');
    await openLP(page);
    const qa = readState(S).advanced;
    test.skip(!qa, 'Test data: needs the QA Advanced policy from REG-LP-004.');
    const results = [];
    for (const [label, set] of [
      ['Unit', async (e) => { await choose(e, /Carry Forward( Type| Mode)?/i, 'Unit'); await fill(e, /Unit|Count/i, 1); }],
      ['expiry', async (e) => { await fill(e, /Expir/i, 3); }],
      ['overall limit', async (e) => { await fill(e, /Overall Limit/i, 5); }],
    ]) {
      const e = await rowAction(page, qa, 'Edit'); await goTab(e, 'Entitlement');
      await set(e).catch(() => {});
      results.push({ label, msg: await clickAndRead(e, /^(Save|Update)$/i) });
      await page.keyboard.press('Escape').catch(() => {});
    }
    const refused = results.filter((r) => !/Success/i.test(r.msg));
    actual(results.map((r) => `${r.label}: "${r.msg || 'none'}"`).join('; ') + '. (Ledger expiry row checked by hand after a reset.)');
    stillPresent(refused.length > 0, 'D-36, OUR-BR-111, OUR-BR-110 (ADO 9962)');
    expect(refused.map((r) => r.label)).toEqual([]);
  });

  test('REG-LP-028 Retest D-35: Carry Forward ignores %, Count, Max; carries whole balance @regression @org-leave-policy', async ({ page }) => {
    needsYes('REG-LP-028', 'Time Machine travel past the yearly reset (server-wide)');
    expected('Only configured portion carried');
    us3Only('D-35 is a US3 finding.');
    test.setTimeout(45 * 60_000);
    await openLP(page);
    // QA policy: One Time 10 now, yearly reset, Carry Forward 50 % with Count 5
    const { name, msg } = await createAdvanced(page, {
      accrual: 'One Time', count: 10,
      extra: async (f) => {
        await choose(f, /Reset/i, 'Yearly').catch(() => {});
        await choose(f, /Carry Forward/i, 'Percentage').catch(() => choose(f, /Carry Forward/i));
        await fill(f, /Percent|%/i, 50).catch(() => {});
        await fill(f, /Count/i, 5).catch(() => {});
      },
    });
    test.skip(!/Success/i.test(msg), `Policy not created: "${msg}"`);
    const rows = await travelAndReadBalance(page, pastYearReset(), name);
    const balances = (rows || []).map((r) => numbersAfter(r, name).pop());
    const whole = balances.filter((b) => b >= 10);
    actual(`${name}: balances after the reset ${balances.join(', ') || 'none'} (configured: 50 %, max 5).`);
    stillPresent(whole.length > 0, 'D-35, OUR-BR-109 (ADO 9959)');
    expect(balances.length).toBeGreaterThan(0);
    expect(whole, 'not the whole balance carried').toEqual([]);
  });

  test('REG-LP-029 Retest D-25: Round Off cannot be disabled; 3.33 credited as 4 @regression @org-leave-policy', async ({ page }) => {
    // Data flag: the credit check (3.33) needs time travel — only the save / re-open part runs here.
    expected('Stays unticked; 3.33');
    us3Only('D-25 is a US3 finding.');
    await openLP(page);
    const qa = readState(S).advanced;
    test.skip(!qa, 'Test data: needs the QA Advanced policy from REG-LP-004.');
    const e = await rowAction(page, qa, 'Edit'); await goTab(e, 'Entitlement');
    const lp = new LeavePolicyPage(page);
    const box = lp.roundOffBox(e);
    if (await box.isChecked().catch(() => false)) await box.click();
    const msg = await clickAndRead(e, /^(Save|Update)$/i);
    const e2 = await rowAction(page, qa, 'Edit'); await goTab(e2, 'Entitlement');
    const still = await lp.roundOffBox(e2).isChecked().catch(() => null);
    await page.keyboard.press('Escape');
    actual(`Untick Round Off on ${qa}: "${msg || 'none'}"; after re-open ticked = ${still}. (3.33 credit: by hand with time travel.)`);
    stillPresent(still === true, 'D-25, OUR-BR-108, BUG-01 (ADO 9908/8607)');
    expect(still).toBe(false);
  });

  test('REG-LP-030 Retest LV-PRO-01: Prorate unticked still credits the full amount @regression @org-leave-policy', async () => {
    expected('Per N174 (no full credit)');
    us3Only('LV-PRO-01 is a US3 finding.');
    test.skip(true, 'Test data: needs a new QA employee joining mid-period (temp-mail inbox) on a prorate-off QA policy.');
  });

  test('REG-LP-031 Retest LV-RND-01: Ledger rounds regular monthly credits @regression @org-leave-policy @prod-safe', async ({ page }) => {
    expected('1.5 credited');
    us3Only('LV-RND-01 is a US3 finding.');
    const policy = process.env.REG_LP_MONTHLY_15_POLICY;
    test.skip(!policy, 'Test data: needs a 1.5/month QA policy with at least one credit (set REG_LP_MONTHLY_15_POLICY=<name>).');
    await signIn(page, 'qaAdmin');
    await openMenu(page, 'Leave', 'Leave Ledger');
    await page.getByText(policy, { exact: true }).first().click().catch(() => {});
    await pause(page, 3000);
    const credits = (await tableRows(page)).filter((r) => /credit|accru/i.test(r));
    const rounded = credits.filter((r) => !/\b1\.5\b/.test(r));
    actual(`${credits.length} credit row(s); not 1.5: ${rounded.slice(0, 3).join(' | ') || 'none'}.`);
    stillPresent(rounded.length > 0, 'LV-RND-01');
    expect(credits.length).toBeGreaterThan(0);
    expect(rounded).toEqual([]);
  });

  test('REG-LP-032 Retest LV-MEP-02/03: multiple entitlement credits both periods; no reset on transition day @regression @org-leave-policy', async ({ page }) => {
    needsYes('REG-LP-032', 'Time Machine travel across the tenure-band date (server-wide)');
    expected('Only new band; reset happens');
    us3Only('LV-MEP-02/03/04 are US3 findings.');
    test.setTimeout(60 * 60_000);
    await openLP(page);
    // Band 1: Yearly 6 with a yearly reset; band 2 (after 2 months): Yearly 12
    const { name, msg } = await createAdvanced(page, {
      accrual: 'Yearly', count: 6,
      extra: async (f) => {
        await choose(f, /Reset/i, 'Yearly').catch(() => {});
        await new LeavePolicyPage(page).addEntitlementPeriodButton(f).click();
        await fill(f, /Effective After/i, 2).catch(() => {});
        await fill(f, /No.? ?of Leaves|Count/i, 12).catch(() => {});
      },
    });
    test.skip(!/Success/i.test(msg), `Policy not created: "${msg}"`);
    const rows = await travelAndReadBalance(page, monthStart(3), name);
    const totals = (rows || []).map((r) => numbersAfter(r, name)[0]);
    const both = totals.filter((t) => t >= 18);                // 6 + 12 = both periods credited
    actual(`${name}: totals after crossing the band ${totals.join(', ') || 'none'} (both periods = 18).`);
    stillPresent(both.length > 0, 'LV-MEP-02/03/04 (ADO 9112/9119/9787)');
    expect(totals.length).toBeGreaterThan(0);
    expect(both, 'only the new band credited').toEqual([]);
  });

  test('REG-LP-033 Retest D-29: Birth Month accrual falls back to joining month when DOB empty @regression @org-leave-policy', async ({ page }) => {
    needsYes('REG-LP-033', 'Time Machine travel one month ahead (server-wide)');
    expected('No silent fallback');
    us3Only('D-29 is a US3 finding.');
    const noDob = process.env.REG_QA_NO_DOB_EMPLOYEE;
    test.skip(!noDob, 'Test data: set REG_QA_NO_DOB_EMPLOYEE to a QA Auto employee without Date of Birth who joined this month.');
    test.setTimeout(45 * 60_000);
    await openLP(page);
    const { name, msg } = await createAdvanced(page, { accrual: 'Birth Month', count: 1 });
    test.skip(!/Success/i.test(msg), `Policy not created: "${msg}"`);
    const rows = await travelAndReadBalance(page, monthStart(1), name, (r) => r.some((x) => x.includes(noDob)), 20);
    const row = (rows || []).find((r) => r.includes(noDob)) || '';
    const credited = (numbersAfter(row, name)[0] || 0) > 0;
    actual(`${noDob} (no DOB) on ${name} after one month: ${row || 'no row'}.`);
    stillPresent(credited, 'D-29 (ADO 9952) joining-month fallback');
    expect(credited, 'no silent credit without a birth month').toBe(false);
  });

  test('REG-LP-034 Retest OUR-RULE-022: negative balance forgiven at reset @regression @org-leave-policy', async ({ page }) => {
    needsYes('REG-LP-034', 'Time Machine travel past the yearly reset (server-wide)');
    expected('Debt carried (LV-RST-06)');
    us3Only('OUR-RULE-022 is a US3 finding.');
    const neg = process.env.REG_QA_NEGATIVE_POLICY;
    test.skip(!neg, 'Test data: set REG_QA_NEGATIVE_POLICY to a QA Auto policy (yearly reset, Exceed = Allow) where a QA employee has a negative balance.');
    test.setTimeout(45 * 60_000);
    await openLP(page);
    const before = (await balanceRowsWith(page, neg)).map((r) => numbersAfter(r, neg).pop()).filter((b) => b < 0);
    test.skip(!before.length, `Test data: no negative balance on ${neg} yet.`);
    const rows = await travelAndReadBalance(page, pastYearReset(), neg);
    const after = (rows || []).map((r) => numbersAfter(r, neg).pop());
    actual(`${neg}: negative balances before reset ${before.join(', ')}; after reset ${after.join(', ')}.`);
    stillPresent(after.every((b) => b >= 0), 'OUR-RULE-022 (debt forgiven at reset)');
    expect(after.some((b) => b < 0), 'debt carried through the reset').toBe(true);
  });

  test('REG-LP-035 Retest OUR-RULE-049: editing an entitlement does not change usable balance @regression @org-leave-policy', async ({ page }) => {
    expected('Recalculated (LV-POL-03)');
    us3Only('OUR-RULE-049 is a US3 finding.');
    await openLP(page);
    const qa = readState(S).advanced;
    test.skip(!qa, 'Test data: needs the QA Advanced policy (One Time 6) from REG-LP-004.');
    const before = await balanceRowsWith(page, qa);
    // Edit the entitlement 6 → 8 and save
    await new LeavePolicyPage(page).open();
    const e = await rowAction(page, qa, 'Edit'); await goTab(e, 'Entitlement');
    await fill(e, /No.? ?of Leaves|Count|Accrual (Count|Value)/i, 8);
    const msg = await clickAndRead(e, /^(Save|Update)$/i);
    await page.waitForTimeout(60_000);
    const after = await balanceRowsWith(page, qa);
    const eight = after.filter((r) => /\b8\b/.test(r.slice(r.indexOf(qa))));
    actual(`"${msg || 'none'}"; before: ${before[0] || 'none'}; after: ${after[0] || 'none'}; rows showing 8: ${eight.length}/${after.length}.`);
    stillPresent(after.length > 0 && eight.length === 0, 'OUR-RULE-049');
    expect(after.length).toBeGreaterThan(0);
    expect(eight.length).toBe(after.length);
  });

  test('REG-LP-036 Retest D-12: Cannot be taken together lists/searches only 10 types @regression @org-leave-policy @prod-safe', async ({ page }) => {
    expected('All types listed and searchable');
    us3Only('D-12 is a US3 finding.');
    await openLP(page);
    const types = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    test.skip(types.length <= 10, `Test data: only ${types.length} leave types (needs more than 10).`);
    const f = await openAdvanced(page);
    await goTab(f, 'Restrictions');
    await field(f, /taken together/i).click(); await pause(page, 1000);
    const { options } = new LeavePolicyPage(page);
    const listed = await options.count();
    const last = types[types.length - 1].split(' ').slice(0, 3).join(' ');
    await page.keyboard.type(last); await pause(page, 1000);
    const found = await options.filter({ hasText: last }).count();
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    actual(`${types.length} types; listed ${listed}; search for the last one "${last}" → ${found}. (Not saved.)`);
    stillPresent(listed <= 10 || found === 0, 'D-12, NEW-BUG-20 (ADO 9946)');
    expect(listed).toBeGreaterThan(10);
    expect(found).toBeGreaterThan(0);
  });

  test('REG-LP-037 Retest OUR-LR-085: club rule across weekend gap; half-day pairs over-blocked @regression @org-leave-policy', async () => {
    expected('Fires across weekend; half-days per rule');
    us3Only('OUR-LR-085 is a US3 finding.');
    test.skip(true, 'Test data: needs two clubbed QA leave types and a QA Auto employee login to apply Fri + Mon.');
  });

  test('REG-LP-038 Retest OUR-LR-079: half-day blocked by Minimum-per-application @regression @org-leave-policy', async () => {
    expected('Allowed');
    us3Only('OUR-LR-079 is a US3 finding.');
    test.skip(true, 'Test data: needs a QA leave type with a minimum per application and a QA Auto employee login.');
  });

  test('REG-LP-039 Retest OUR-LR-046: Min > Max restriction saved silently @regression @org-leave-policy @negative', async ({ page }) => {
    expected('Refused with message');
    us3Only('OUR-LR-046 is a US3 finding.');
    await openLP(page);
    const qa = readState(S).advanced;
    test.skip(!qa, 'Test data: needs the QA Advanced policy from REG-LP-004.');
    const e = await rowAction(page, qa, 'Edit'); await goTab(e, 'Restrictions');
    await fill(e, /Min(imum)?/i, 5); await fill(e, /Max(imum)?/i, 2);
    const msg = await clickAndRead(e, /^(Save|Update)$/i, 20_000);
    const inline = await validationShown(page, e);
    await page.keyboard.press('Escape');
    const saved = /Success/i.test(msg);
    actual(`Min 5 / Max 2: "${msg || 'none'}"; inline messages ${inline}; saved: ${saved ? 'YES' : 'no'}.`);
    stillPresent(saved, 'OUR-LR-046');
    expect(saved).toBe(false);
    expect(Boolean(msg) || inline > 0).toBe(true);
  });

  test('REG-LP-040 Retest MON-0013: leave type with past expiry saved without warning @regression @org-leave-policy @negative', async ({ page }) => {
    expected('Warn or refuse (rule)');
    await openLP(page);
    const s = stamp(); const name = `QA Auto Expired ${s}`;
    const f = await openBuilder(page);
    await fill(f, /Leave Name/i, name); await fill(f, /No.? of Leaves/i, '1'); await fill(f, /Code/i, `X${s.slice(-3)}`); await fill(f, /Description/i, 'QA past expiry');
    for (const l of [/Visible/i, /Gender/i, /Marital/i, /Branch/i]) await choose(f, l).catch(() => {});
    // Expiry = yesterday (date picker next to the Expiry label)
    const picker = f.locator('label').filter({ hasText: /Expir/i }).first().locator('xpath=ancestor::div[2]').getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).first();
    test.skip(!(await picker.count()), 'The Expiry field on this build is not a date (no past date can be set).');
    await pickDate(page, picker, addDays(new Date(), -1));
    const msg = await clickAndRead(f, /^(Add|Save|Create)$/i);
    const saved = (await tableRows(page)).some((r) => r.includes(name));
    if (saved) test.info().annotations.push({ type: 'Created data', description: `Leave type ${name} with past expiry` });
    actual(`"${msg || 'none'}"; saved: ${saved ? 'YES' : 'no'}.`);
    stillPresent(saved && !/expir|past|warn/i.test(msg), 'MON-0013');
    expect(saved && !/expir|past|warn/i.test(msg)).toBe(false);
  });

  test('REG-LP-041 Retest BUG-06/MON-0035: Total No Of Leaves "-" on every row; hours without unit @regression @org-leave-policy @prod-safe', async ({ page }) => {
    expected('Total shown with unit');
    await openLP(page);
    const h = await tableHeaders(page);
    const ti = h.findIndex((x) => /Total/i.test(x));
    const cells = await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())));
    const totals = cells.map((c) => c[ti] || '');
    const dash = totals.filter((t) => t === '-' || t === '').length;
    const noUnit = totals.filter((t) => /\d/.test(t) && !/day|hour|\bh\b|\bd\b/i.test(t)).length;
    actual(`Totals: ${totals.join(', ')}; "-" or blank: ${dash}; number without unit: ${noUnit}.`);
    stillPresent(dash > 0 || noUnit > 0, 'BUG-06, MON-0035');
    expect(dash).toBe(0);
    expect(noUnit).toBe(0);
  });

  test('REG-LP-042 Retest BUG-05: Round Off offers Quarter-Day though Duration has none @regression @org-leave-policy @prod-safe', async ({ page }) => {
    expected('No Quarter-Day');
    us3Only('BUG-05 is a US3 finding.');
    await openLP(page);
    const f = await openAdvanced(page);
    await goTab(f, 'Entitlement');
    await field(f, /Round ?Off/i).click().catch(() => {}); await pause(page, 1000);
    const options = (await new LeavePolicyPage(page).options.allInnerTexts()).map((o) => o.trim());
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    actual(`Round Off options: ${options.join(', ') || 'none read'}. (Not saved.)`);
    stillPresent(options.some((o) => /Quarter/i.test(o)), 'BUG-05');
    expect(options.join(' ')).not.toMatch(/Quarter/i);
  });

  test('REG-LP-043 Retest GAP-08: one input serves Opening Balance and Max Balance @regression @org-leave-policy @prod-safe', async ({ page }) => {
    expected('Separate, correctly labelled');
    us3Only('GAP-08 is a US3 finding.');
    await openLP(page);
    const f = await openAdvanced(page);
    await goTab(f, 'Entitlement');
    const opening = field(f, /Opening Balance/i);
    const max = field(f, /Max(imum)? Balance/i);
    const both = (await opening.count()) && (await max.count());
    const same = both ? await opening.evaluate((a, b) => a === b, await max.elementHandle()) : true;
    await page.keyboard.press('Escape');
    actual(`Opening Balance input ${await opening.count() ? 'found' : 'MISSING'}; Max Balance input ${await max.count() ? 'found' : 'MISSING'}; same element: ${same ? 'YES' : 'no'}. (Not saved.)`);
    stillPresent(same, 'GAP-08');
    expect(same).toBe(false);
  });

  test('REG-LP-044 Retest BUG-09: field-id misspellings (accural, prorateAccural, deductableHolidays) @regression @org-leave-policy @prod-safe', async ({ page }) => {
    expected('Correct ids');
    us3Only('BUG-09 is a US3 finding.');
    await openLP(page);
    const f = await openAdvanced(page);
    await goTab(f, 'Entitlement');
    // Developer note: read the id / name attributes of the form fields
    const ids = await f.locator('[id], [name]').evaluateAll((els) => els.map((e) => `${e.id} ${e.getAttribute('name') || ''}`));
    await page.keyboard.press('Escape');
    const bad = [...new Set(ids.join(' ').match(/\w*(accural|deductable)\w*/gi) || [])];
    actual(`Misspelled ids/names: ${bad.join(', ') || 'none'}. (Not saved.)`);
    stillPresent(bad.length > 0, 'BUG-09');
    expect(bad).toEqual([]);
  });
});
