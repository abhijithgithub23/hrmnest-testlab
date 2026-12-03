// ------------------------------------------------------------------
// REGRESSION — 8. Organization › Branches (REG-BR-001…011), approved 28-Nov-2026
// (Regression_Test_Cases_v0.1.md §8, parts A and B). Added, not yet run. Part C not automated.
//
// Writes only in the QA Auto organisation ('qaAdmin'), QA-named branches with fictional data.
// The tester's legacy branch (REG-BR-001, from test data) is only READ; its optional Update runs only with the
// tester's yes (REGRESSION_YES=REG-BR-001). Time-zone moves and downloads need a yes.
// ------------------------------------------------------------------
const {
  test, expect, expected, actual, failureType, signIn, openMenu, tableRows,
  needsYes, startToasts, toastTexts, fill, choose, clickAndRead, dialog, stamp,
} = require('../../utils/sanity');
const { BranchPage } = require('../../pages/OrganizationSetupPages');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { qaMaster } = require('../../utils/orgOptions');

/** A value from the tester's test data for this server + organisation (by its name), else from .env; '' when neither has it. */
function dataOr(name, envName) {
  let td = {}; try { td = JSON.parse(process.env.TESTLAB_TEST_DATA || '{}'); } catch { td = {}; }
  return String(td[name.toLowerCase()] || process.env[envName] || '').trim();
}
const reEsc = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// The legacy branch (saved before named time zones) and its fixed offset come from the tester's own data — never one
// organisation's branch (2-Dec-2026).
const LEGACY = dataOr('Legacy branch', 'REG_LEGACY_BRANCH');
const LEGACY_OFFSET = dataOr('Legacy branch offset', 'REG_LEGACY_BRANCH_OFFSET');   // e.g. +01:00

// ---------------- helpers (only for this file) ----------------

/** Signs in and opens Organization › Branch. Returns the branch list GET response body (for time_zone checks), or ''. */
async function openBranches(page, who = 'qaAdmin') {
  await signIn(page, who);
  const resp = page.waitForResponse((r) => r.request().method() === 'GET' && /\/(?:v4|api)\/.*branch/i.test(r.url()), { timeout: 120_000 }).catch(() => null);
  await new BranchPage(page).open();
  const res = await resp;
  return res ? JSON.stringify(await res.json().catch(() => ({}))) : '';
}

/** The JSON object of one branch (by name) inside a branch list response, as text. */
function branchJson(body, name) {
  const i = body.indexOf(`"${name}"`);
  if (i < 0) return '';
  const start = body.lastIndexOf('{', i);
  const end = body.indexOf('}', i);
  return body.slice(start, end + 1);
}

/** Fills the Add Branch form with fictional QA data; `zone` = text of the Time Zone option (first option when omitted). */
async function fillBranch(page, name, zone) {
  const d = dialog(page);
  await fill(d, /Branch Name/i, name);
  await fill(d, /Address/i, 'QA Auto Street 1');
  if (zone) await choose(d, /Time Zone/i, zone).catch(() => choose(d, /Time Zone/i)); else await choose(d, /Time Zone/i);
  await choose(d, /Country/i, 'India').catch(() => choose(d, /Country/i));
  await fill(d, /Contact/i, '9876543210');
  await fill(d, /City/i, 'Kochi').catch(async () => choose(d, /City/i));
  await fill(d, /State/i, 'Kerala').catch(async () => choose(d, /State/i));
}

/** Creates a QA branch; returns { name, msg, created }. */
async function addQaBranch(page, label, zone) {
  const name = `QA Reg ${label} ${stamp()}`;
  await new BranchPage(page).openAddForm();
  await fillBranch(page, name, zone);
  const msg = await clickAndRead(dialog(page), /^Add$/i);
  await pause(page, 2000);
  const created = (await tableRows(page)).some((r) => r.includes(name));
  if (created) test.info().annotations.push({ type: 'Created data', description: `Branch ${name} in QA Auto${zone ? ` (${zone})` : ''}` });
  return { name, msg, created };
}

/** Opens a branch row (edit form) by name. */
async function openBranch(page, name) {
  await new BranchPage(page).row(name).click();
  const d = dialog(page);
  await expect(d).toBeVisible({ timeout: 60_000 });
  await pause(page, 1500);
  return d;
}

/** Disables a branch with its row switch (QA branches only). Returns the toast text. */
async function disableBranch(page, name) {
  const br = new BranchPage(page);
  const sw = br.rowSwitch(br.row(name));
  if ((await sw.getAttribute('aria-checked').catch(() => '')) !== 'true') return 'already disabled / no switch';
  const mark = await startToasts(page);
  await sw.click();
  await br.confirmButton(/^(Yes|Confirm|Disable)$/i).click().catch(() => {});
  return toastTexts(page, mark, 20_000);
}

/** Did the tester give a yes for this ID in this run? (for an optional step inside a normal test) */
function hasYes(id) {
  const yes = [process.env.REGRESSION_YES, process.env.RUN_YES].filter(Boolean).join(',').split(',').map((s) => s.trim().toUpperCase());
  return yes.includes('ALL') || yes.includes(id);
}

test.describe('Regression › Organization › Branches', () => {

  // ======================= A. Functional regression =======================

  test('REG-BR-001 Legacy branch keeps its fixed offset @regression @org-branch', async ({ page }) => {
    test.skip(!LEGACY || !/^[+-]\d{2}:\d{2}$/.test(LEGACY_OFFSET), 'Test data: "Legacy branch" (a branch saved before named time zones) and "Legacy branch offset" (its fixed offset, e.g. +01:00) are not in your test data (or REG_LEGACY_BRANCH / REG_LEGACY_BRANCH_OFFSET in .env).');
    expected(`${LEGACY}: zone ${LEGACY_OFFSET}, no time_zone_name added; default working hours unchanged (optional Update only with the tester's yes).`);
    // The legacy branch lives in your organisation → read with the Admin login.
    const body = await openBranches(page, 'admin');
    const row = (await tableRows(page)).find((r) => r.includes(LEGACY));
    test.skip(!row, `Test data: legacy branch ${LEGACY} not in this organisation.`);
    const d = await openBranch(page, LEGACY);
    const form = (await d.innerText()).replace(/\s+/g, ' ');
    let update = 'not done (no yes for REG-BR-001)';
    let after = '';
    if (hasYes('REG-BR-001')) {
      update = await clickAndRead(d, /^(Update|Save)$/i);
      after = branchJson(await openBranches(page, 'admin'), LEGACY);
    } else {
      await new BranchPage(page).dialogCancel.click().catch(() => page.keyboard.press('Escape'));
    }
    const json = after || branchJson(body, LEGACY);
    actual(`Form: ${form.slice(0, 300)}. Update: "${update}". Stored: ${json.slice(0, 300) || 'not found in GET'}.`);
    const [sign, hh] = [LEGACY_OFFSET[0], LEGACY_OFFSET.slice(1, 3)];
    const shown = [reEsc(LEGACY_OFFSET), ...(LEGACY_OFFSET.endsWith(':00') ? [`${reEsc(`GMT${sign}${Number(hh)}`)}\\b`, reEsc(`UTC${sign}${hh}`)] : [])];
    expect(form).toMatch(new RegExp(shown.join('|')));
    expect(json).toMatch(new RegExp(reEsc(LEGACY_OFFSET)));
    expect(json).not.toMatch(/"time_zone_name"\s*:\s*"[^"]+"/);
  });

  test('REG-BR-002 New non-UK branch stored with a fixed offset @regression @org-branch', async ({ page }) => {
    expected('A QA branch at UTC+09:00 is stored with time_zone +09:00 and a matching zone code; disabled afterwards.');
    await openBranches(page);
    const b = await addQaBranch(page, 'Tokyo', '+09:00');
    expect(b.created, 'QA branch created').toBe(true);
    const json = branchJson(await openBranches(page), b.name);
    const off = await disableBranch(page, b.name);
    actual(`Add: "${b.msg}". Stored: ${json.slice(0, 300) || 'not found in GET'}. Disable: "${off}".`);
    expect(json).toMatch(/\+09:00/);
    expect(json, 'zone code matches +09:00').toMatch(/JST|KST|\+09/);
  });

  test('REG-BR-003 Branch in use cannot be deleted @regression @org-branch @negative', async ({ page }) => {
    expected('Deleting a QA branch with employees is refused with a reason; the branch stays.');
    await openBranches(page);
    const br = new BranchPage(page);
    const row = br.rowWithEmployees(/QA/);
    test.skip(!(await row.count()), 'Test data: no QA branch with employees in QA Auto.');
    const name = (await br.nameCell(row).innerText()).trim();
    const del = br.deleteButtonOf(row);
    const hasDelete = await del.isVisible().catch(() => false);
    let msg = 'no delete action offered';
    if (hasDelete) {
      const mark = await startToasts(page);
      await del.click();
      await br.confirmButton(/^(Yes|Delete|Confirm)$/i).click().catch(() => {});
      msg = await toastTexts(page, mark, 20_000);
    }
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const still = (await tableRows(page)).some((r) => r.includes(name));
    actual(`Branch "${name}": delete ${hasDelete ? `→ "${msg || 'none'}"` : 'not offered'}; still listed: ${still}.`);
    expect(still).toBe(true);
    if (hasDelete) expect(msg, 'refusal gives a reason').toMatch(/employee|in use|cannot|assigned/i);
  });

  test('REG-BR-004 New branch appears in dependent lists @regression @org-branch', async ({ page }) => {
    expected('A new QA branch is listed and selectable (not greyed) in the Attendance Policy branch list and the Upload branch list.');
    await openBranches(page);
    const b = await addQaBranch(page, 'Lists');
    expect(b.created).toBe(true);
    const optionState = async () => {
      await page.getByText(/Branch/i).first().locator('xpath=following::*[@role="combobox"][1]').click().catch(() => {});
      await pause(page, 1200);
      const opt = page.locator('[cmdk-item], [role=option]').filter({ hasText: b.name }).first();
      const shown = await opt.isVisible().catch(() => false);
      const greyed = shown ? /true/.test(`${await opt.getAttribute('aria-disabled')} ${await opt.getAttribute('data-disabled')}`) : false;
      await page.keyboard.press('Escape');
      return { shown, greyed };
    };
    await openMenu(page, 'Organization', 'Attendance Policy', '/app/organization/attendancepolicy');
    await page.getByRole('button', { name: /Add|Create/i }).first().click().catch(() => {});
    const policy = await optionState();
    await page.keyboard.press('Escape');
    await openMenu(page, 'Attendance', 'Attendance Status', '/app/attendance/status');
    await page.getByRole('button', { name: /Upload/i }).first().click().catch(() => {});
    const upload = await optionState();
    await page.keyboard.press('Escape');
    actual(`Attendance Policy: listed ${policy.shown}, greyed ${policy.greyed}. Upload: listed ${upload.shown}, greyed ${upload.greyed}.`);
    expect(policy).toEqual({ shown: true, greyed: false });
    expect(upload).toEqual({ shown: true, greyed: false });
  });

  test('REG-BR-005 Leave audience by branch @regression @org-branch', async () => {
    expected('A branch-limited QA leave type is offered in Apply Leave only to that branch\'s employee.');
    test.skip(true, 'Test data: needs two QA Auto employee logins on different branches; only the QA Auto admin login is configured.');
  });

  test('REG-BR-006 Upload template per branch @regression @org-branch', async ({ page }) => {
    needsYes('REG-BR-006', 'downloads the attendance upload template file');
    expected('Upload › QA branch › download template: the file has the branch\'s employees and the exact headers.');
    await signIn(page, 'qaAdmin');
    await openMenu(page, 'Attendance', 'Attendance Status', '/app/attendance/status');
    await page.getByRole('button', { name: /Upload/i }).first().click();
    const d = dialog(page);
    await choose(d, /Branch/i, qaMaster('branch', 'E2E_QA_BRANCH')).catch(() => choose(d, /Branch/i));   // the tester's QA branch, else the first
    const dl = page.waitForEvent('download', { timeout: 60_000 });
    await d.getByText(/Template|Download/i).first().click();
    const file = await dl;
    const path = test.info().outputPath(file.suggestedFilename());
    await file.saveAs(path);
    const text = require('fs').readFileSync(path).toString('latin1');
    await page.keyboard.press('Escape');
    actual(`Downloaded ${file.suggestedFilename()} (${text.length} bytes); first line: ${text.split(/\r?\n/)[0].slice(0, 200)}.`);
    expect(text).toMatch(/Employee|Emp/i);
    expect(text).toMatch(/QA Auto/);
  });

  // ======================= B. Defect / finding retests =======================

  test('REG-BR-007 Duplicate branch name refused (MON-0001, PRD-0002/0004/0014, US3-0003) @regression @org-branch @negative', async ({ page }) => {
    expected('Adding a branch with an existing QA branch name is refused (N112) with a readable error; editing the City of the existing one works.');
    await openBranches(page);
    const first = await addQaBranch(page, 'Dup');
    expect(first.created).toBe(true);
    await new BranchPage(page).openAddForm();
    await fillBranch(page, first.name);
    const dup = await clickAndRead(dialog(page), /^Add$/i);
    await page.keyboard.press('Escape').catch(() => {});
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const count = (await tableRows(page)).filter((r) => r.includes(first.name)).length;
    const d = await openBranch(page, first.name);
    await fill(d, /City/i, 'Ernakulam').catch(async () => choose(d, /City/i));
    const edit = await clickAndRead(d, /^(Update|Save)$/i);
    actual(`Duplicate add: "${dup || 'none'}"; rows named "${first.name}": ${count}. Edit City: "${edit || 'none'}".`);
    if (count > 1 || /already_exists/.test(edit)) {
      failureType('Known defect', 'MON-0001 / PRD-0002 / PRD-0004 / PRD-0014 / US3-0003 still present');
      test.info().annotations.push({ type: 'Created data', description: `Duplicate branch ${first.name}` });
    }
    expect(count).toBe(1);
    expect(dup).not.toMatch(/Success/i);
    expect(dup, 'readable error, not a raw code').not.toMatch(/already_exists/);
    expect(edit).toMatch(/Success/i);
  });

  test('REG-BR-008 Branch zone code matches the chosen zone (MON-0032, MON-0052) @regression @org-branch', async ({ page }) => {
    needsYes('REG-BR-008', 'changes a QA branch time zone (Amsterdam, then Nuku\'alofa)');
    expected('Saving a QA branch as Amsterdam stores CET/CEST (not WET); as Nuku\'alofa stores TOT (not PHOT).');
    await openBranches(page);
    const b = await addQaBranch(page, 'Zone', 'Amsterdam');
    expect(b.created).toBe(true);
    const ams = branchJson(await openBranches(page), b.name);
    const d = await openBranch(page, b.name);
    await choose(d, /Time Zone/i, 'Nuku').catch(() => {});
    const msg = await clickAndRead(d, /^(Update|Save)$/i);
    const ton = branchJson(await openBranches(page), b.name);
    await disableBranch(page, b.name);
    actual(`Amsterdam: ${ams.slice(0, 250)}. Nuku'alofa ("${msg}"): ${ton.slice(0, 250)}.`);
    if (/WET/.test(ams) || /PHOT/.test(ton)) failureType('Known defect', 'MON-0032 / MON-0052 still present');
    expect(ams).not.toMatch(/WET/);
    expect(ams).toMatch(/CET|CEST|Amsterdam/);
    expect(ton).not.toMatch(/PHOT/);
  });

  test('REG-BR-009 DST zones stored with their IANA name (MON-0056) @regression @org-branch', async ({ page }) => {
    needsYes('REG-BR-009', 'changes a QA branch time zone to Auckland');
    expected('Re-saving a QA branch to Auckland stores the IANA name; the time label shows GMT+13 during DST (guard: fixed 24-Nov for re-saved branches).');
    await openBranches(page);
    const b = await addQaBranch(page, 'Auckland', 'Auckland');
    expect(b.created).toBe(true);
    const d = await openBranch(page, b.name);
    const msg = await clickAndRead(d, /^(Update|Save)$/i);
    const json = branchJson(await openBranches(page), b.name);
    const d2 = await openBranch(page, b.name);
    const label = ((await d2.innerText()).match(/GMT[+-]\d{1,2}(:\d{2})?/) || ['none'])[0];
    await page.keyboard.press('Escape');
    await disableBranch(page, b.name);
    actual(`Re-save: "${msg}". Stored: ${json.slice(0, 300)}. Label: ${label}.`);
    if (!/Pacific\/Auckland/.test(json)) failureType('Known defect', 'MON-0056 still present (fixed offset stored)');
    expect(json).toMatch(/Pacific\/Auckland/);
  });

  test('REG-BR-010 Overnight Default Working Hours on a branch warns (US3-0010) @regression @org-branch', async ({ page }) => {
    expected('Setting a night (overnight) working hour as a QA branch\'s Default Working Hours shows a warning (3.10.1 note).');
    await openBranches(page);
    const br = new BranchPage(page);
    const row = br.row(/QA Reg|QA Auto Branch/);
    test.skip(!(await row.count()), 'Test data: no QA-created branch to edit.');
    const name = (await br.nameCell(row).innerText()).trim();
    const d = await openBranch(page, name);
    await br.defaultWorkingHoursCombo.click();
    await pause(page, 1200);
    const night = br.option(/Night/i);
    test.skip(!(await night.isVisible().catch(() => false)), 'Test data: no night working hour (e.g. "QA Auto WH Night") in QA Auto.');
    await night.click();
    await page.keyboard.press('Escape').catch(() => {});
    const inline = (await d.innerText()).replace(/\s+/g, ' ');
    const msg = await clickAndRead(d, /^(Update|Save)$/i);
    actual(`Branch ${name} → night working hours: message "${msg || 'none'}"; inline ${(inline.match(/[^.]*(overnight|night|next day|warning)[^.]*/i) || ['none'])[0]}.`);
    const warned = /overnight|next day|warning|crosses/i.test(`${msg} ${inline}`);
    if (!warned) failureType('Known defect', 'US3-0010 still present (no warning)');
    expect(warned).toBe(true);
  });

  test('REG-BR-011 Visible clear option for branch Default Working Hours (US3-0012) @regression @org-branch @prod-safe', async ({ page }) => {
    expected('The branch edit form offers a visible clear / "None" for Default Working Hours. Nothing saved.');
    await openBranches(page);
    const br = new BranchPage(page);
    const name = (await br.firstCell.innerText().catch(() => '')).trim();
    test.skip(!name, 'Test data: no branch rows.');
    const d = await openBranch(page, name);
    const box = br.defaultWorkingHoursCombo;
    const clearIcon = await br.defaultWorkingHoursClear.count();
    await box.click(); await pause(page, 1200);
    const noneOption = await br.popupOptions.filter({ hasText: /^\s*(None|Clear|Select)\s*$/i }).count();
    await page.keyboard.press('Escape');
    await br.dialogCancel.click().catch(() => page.keyboard.press('Escape'));
    actual(`Branch ${name}: clear icon ×${clearIcon}; None/Clear option ×${noneOption}. Cancelled.`);
    if (!clearIcon && !noneOption) failureType('Known defect', 'US3-0012 still present');
    expect(clearIcon + noneOption).toBeGreaterThan(0);
  });
});
