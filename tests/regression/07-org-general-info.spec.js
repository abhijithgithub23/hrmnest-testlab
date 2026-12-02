// ------------------------------------------------------------------
// REGRESSION — 7. Organization › General Info (REG-GI-001…010), approved 28-Nov-2026.
// Source: Obsidian/Automation/TestCases/Regression/Regression_Test_Cases_v0.1.md § 7 (parts A + B).
// Added, not yet run. Writes happen ONLY in the QA Auto organisation (qaAdmin).
// Every General Info value that a test changes is put back before the test ends.
// "needs yes" cases run only when REGRESSION_YES lists the ID (or "all") for the run.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, field, clickAndRead, needsYes, startToasts, toastTexts, stamp, testFile, TINY_PNG } = require('../../utils/sanity');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { EmployeeListPage } = require('../../pages/EmployeeListPage');
const { pickDate, dayLabel } = require('../../utils/datePicker');
const { env } = require('../../config/environments');
const { GeneralInfoPage } = require('../../pages/OrganizationSetupPages');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

// ---------------- helpers for this file ----------------

/** Signs in to QA Auto and opens Organization › General Info. Returns the page's main area. */
async function openGeneralInfo(page) {
  await signIn(page, 'qaAdmin');
  return new GeneralInfoPage(page).open();
}

/** Reloads General Info (after an Update) and returns the main area again. */
async function reloadGeneralInfo(page) {
  return new GeneralInfoPage(page).reload();
}

/** On / off state of the switch or tick box that follows a label text on General Info ('on' | 'off' | 'not found'). */
async function switchState(page, label) {
  const box = new GeneralInfoPage(page).toggleAfter(label);
  if (!(await box.count())) return 'not found';
  const aria = await box.getAttribute('aria-checked').catch(() => null);
  const state = await box.getAttribute('data-state').catch(() => null);
  const checked = await box.isChecked().catch(() => false);
  return aria === 'true' || state === 'checked' || checked ? 'on' : 'off';
}

/** The two number boxes after "Working Age" (minimum, maximum). */
async function workingAge(page) {
  const boxes = new GeneralInfoPage(page).workingAgeInputs;
  return { min: Number(await boxes.nth(0).inputValue()), max: Number(await boxes.nth(1).inputValue()) };
}

/** Today minus whole years (plus extra days). */
function yearsAgo(years, extraDays = 0) {
  const d = new Date(); d.setHours(0, 0, 0, 0);
  d.setFullYear(d.getFullYear() - years); d.setDate(d.getDate() + extraDays);
  return d;
}

/** Opens the date of birth calendar on Add Employee and reports whether that day can be clicked. */
async function dobSelectable(page, date) {
  const form = new AddEmployeePage(page);
  const opener = await form.controlUnder('Date of Birth', 'button, input');
  await opener.click();
  const calendar = page.locator('[role="dialog"]').last();
  await calendar.waitFor();
  const selects = calendar.locator('select');
  if (await selects.count() >= 2) {
    await selects.nth(0).selectOption(String(date.getMonth())).catch(() => {});
    await selects.nth(1).selectOption(String(date.getFullYear())).catch(() => {});
  }
  const day = calendar.locator(`button[aria-label*="${dayLabel(date)}"]`).first();
  const selectable = (await day.count()) > 0 && !(await day.isDisabled());
  await page.keyboard.press('Escape');
  return selectable;
}

/** Name of a QA employee in QA Auto (search "QA Auto"); skips the test when none exists yet. */
async function qaEmployeeName(page) {
  const list = new EmployeeListPage(page);
  await list.open();
  await list.searchFor('QA Auto');
  const names = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(/^QA Auto\s/).allInnerTexts()).map((s) => s.trim());
  test.skip(!names.length, 'Test data: no QA Auto employee exists yet (run Sanity › Employee first).');
  return names[0];
}

async function openEmployee(page, name) {
  const list = new EmployeeListPage(page);
  await list.open(); await list.searchFor(name);
  await list.openProfile(name);
  await pause(page, 3000);
}

/** A 1×1 GIF and a 6 MB PNG-looking file, for the size / type checks. */
const TINY_GIF = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const BIG_PNG = Buffer.concat([TINY_PNG, Buffer.alloc(6 * 1024 * 1024, 0)]);

test.describe('Regression › Organization › General Info', () => {
  test.slow();

  // ---------------- A. Functional regression ----------------

  test('REG-GI-001 General Info loads; new shift switches default OFF @regression @org-general @prod-safe', async ({ page }) => {
    expected('Contract 9, Max 10, App ON; three new boxes OFF; grace/early hidden.');
    const main = await openGeneralInfo(page);
    const contract = await field(main, /^Contract Hours/i).inputValue().catch(() => '?');
    const max = await field(main, /Max(imum)? Contract Hours/i).inputValue().catch(() => '?');
    const app = await switchState(page, /Attendance App/i);
    const night = await switchState(page, /Night Shift/i);
    const early = await switchState(page, /Block Early/i);
    const auto = await switchState(page, /Auto Check-?out/i);
    const graceShown = await new GeneralInfoPage(page).graceOrEarlyText.isVisible().catch(() => false);
    actual(`Contract ${contract}, Max ${max}, App ${app}; night shifts ${night}, block early ${early}, auto check-out ${auto}; grace/early fields shown: ${graceShown}.`);
    for (const s of [night, early, auto]) expect(s).not.toBe('on');
    expect(graceShown).toBe(false);
  });

  test('REG-GI-002 Saving General Info with no change keeps old behaviour @regression @org-general', async ({ page }) => {
    needsYes('REG-GI-002', 'org-wide setting: General Info is saved (no value changed)');
    expected('Saved; switches still OFF; other values unchanged.');
    let main = await openGeneralInfo(page);
    const gi = new GeneralInfoPage(page);
    const before = await gi.inputs.evaluateAll((els) => els.map((e) => (e.type === 'checkbox' ? String(e.checked) : e.value)));
    const msg = await clickAndRead(main, /Update/i);
    main = await reloadGeneralInfo(page);
    const after = await gi.inputs.evaluateAll((els) => els.map((e) => (e.type === 'checkbox' ? String(e.checked) : e.value)));
    const switches = [await switchState(page, /Night Shift/i), await switchState(page, /Block Early/i), await switchState(page, /Auto Check-?out/i)];
    actual(`"${msg || 'none'}"; ${before.length} values before, changed after reload: ${before.filter((v, i) => v !== after[i]).length}; switches ${switches.join(' / ')}.`);
    expect(msg).toMatch(/Success/i);
    expect(after).toEqual(before);
    for (const s of switches) expect(s).not.toBe('on');
  });

  test('REG-GI-003 Contract Hours boundaries @regression @org-general @negative', async ({ page }) => {
    needsYes('REG-GI-003', 'org-wide setting: invalid Contract Hours are submitted (restored if any is accepted)');
    expected('0, -1, decimal and Maximum + 1 each refused with a message; stored value unchanged.');
    let main = await openGeneralInfo(page);
    const original = await field(main, /^Contract Hours/i).inputValue();
    const max = Number(await field(main, /Max(imum)? Contract Hours/i).inputValue().catch(() => '0')) || 0;
    const results = [];
    for (const v of ['0', '-1', '8.5', String(max + 1)]) {
      main = await reloadGeneralInfo(page);
      await field(main, /^Contract Hours/i).fill(v).catch(() => {});
      const msg = await clickAndRead(main, /Update/i, 15_000);
      main = await reloadGeneralInfo(page);
      const stored = await field(main, /^Contract Hours/i).inputValue();
      results.push({ v, msg, stored });
      if (stored !== original) { await field(main, /^Contract Hours/i).fill(original); await clickAndRead(main, /Update/i); }
    }
    actual(results.map((r) => `${r.v} → "${r.msg || 'no message'}", stored ${r.stored}`).join('; ') + `; original ${original} kept / restored.`);
    for (const r of results) expect(r.stored, `Contract Hours ${r.v} must be refused`).toBe(original);
  });

  test('REG-GI-004 Working age limits drive employee DOB validation @regression @org-general @prod-safe', async ({ page }) => {
    expected('Employee form follows the org values exactly (DOB at the limits accepted, outside refused). Nothing saved.');
    await openGeneralInfo(page);
    const age = await workingAge(page);
    test.skip(!age.min || !age.max, 'Test data: Working Age is not set in QA Auto General Info.');
    const form = new AddEmployeePage(page);
    await form.open();
    const atMin = await dobSelectable(page, yearsAgo(age.min));
    const tooYoung = await dobSelectable(page, yearsAgo(age.min, 1));
    const atMax = await dobSelectable(page, yearsAgo(age.max, 1));
    const tooOld = await dobSelectable(page, yearsAgo(age.max + 1, -1));
    actual(`Working Age ${age.min}–${age.max}. DOB selectable — at min: ${atMin}, one day too young: ${tooYoung}, at max: ${atMax}, beyond max: ${tooOld}. (Form not saved.)`);
    expect(atMin).toBe(true);
    expect(atMax).toBe(true);
    expect(tooYoung).toBe(false);
    expect(tooOld).toBe(false);
  });

  test('REG-GI-005 Attendance App passcode change takes effect @regression @org-general', async ({ page }) => {
    needsYes('REG-GI-005', 'org-wide setting: the Attendance App passcode is changed and restored');
    expected('Old passcode refused, new accepted (tablet check by the tester); new passcode stored; original restored.');
    let main = await openGeneralInfo(page);
    const pass = () => field(new GeneralInfoPage(page).main, /Passcode/i);
    const original = await pass().inputValue();
    const changed = `qa${stamp().toLowerCase()}`.slice(0, 8);
    await pass().fill(changed);
    const msg = await clickAndRead(main, /Update/i);
    main = await reloadGeneralInfo(page);
    const stored = await pass().inputValue();
    test.info().annotations.push({ type: 'Note', description: 'Old-refused / new-accepted on the Attendance App tablet is checked by the tester while the new passcode is active.' });
    await pass().fill(original); await clickAndRead(main, /Update/i);
    actual(`"${msg || 'none'}"; stored after reload matches the new value: ${stored === changed}; original restored.`);
    expect(stored).toBe(changed);
  });

  test('REG-GI-006 Logo served from the server\'s own host @regression @org-general @prod-safe', async ({ page }) => {
    expected('Logo URL host = the environment\'s own host (General Info and header).');
    const main = await openGeneralInfo(page);
    const own = new URL(env.baseUrl).hostname.split('.').slice(-2).join('.');
    const srcs = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) img, header img').evaluateAll((imgs) => imgs.map((i) => i.currentSrc || i.src).filter((s) => /^https?:/.test(s)));
    const hosts = [...new Set(srcs.map((s) => new URL(s).hostname))];
    const foreign = hosts.filter((h) => !h.endsWith(own));
    actual(`Environment host ${new URL(env.baseUrl).hostname}; logo hosts: ${hosts.join(', ') || 'none'}.`);
    expect(srcs.length).toBeGreaterThan(0);
    expect(foreign).toEqual([]);
    await expect(main).toBeVisible();
  });

  test('REG-GI-007 Each mandatory field blocks Update when blank @regression @org-general @negative', async ({ page }) => {
    expected('Field-level message for each blank mandatory field; nothing saved.');
    let main = await openGeneralInfo(page);
    const results = [];
    for (const label of [/Company Name/i, /Domain/i, /Company Address|^Address/i, /Website/i, /^Contract Hours/i]) {
      main = await reloadGeneralInfo(page);
      const f = field(main, label);
      if (!(await f.count()) || await f.isDisabled().catch(() => true)) { results.push({ label: String(label), skipped: true }); continue; }
      const original = await f.inputValue();
      await f.fill('');
      const msg = await clickAndRead(main, /Update/i, 15_000);
      const inline = await new GeneralInfoPage(page).inlineErrors.count();
      main = await reloadGeneralInfo(page);
      const stored = await field(main, label).inputValue();
      if (stored !== original) { await field(main, label).fill(original); await clickAndRead(main, /Update/i); }
      results.push({ label: String(label), msg, inline, saved: stored !== original });
    }
    actual(results.map((r) => (r.skipped ? `${r.label}: read-only` : `${r.label}: message "${r.msg || 'none'}", inline ${r.inline}, saved blank ${r.saved}`)).join('; '));
    for (const r of results.filter((x) => !x.skipped)) {
      expect(r.saved, `${r.label} saved blank`).toBe(false);
      expect(r.inline + (r.msg ? 1 : 0), `${r.label} gave no message`).toBeGreaterThan(0);
    }
  });

  // ---------------- B. Defect / finding retests ----------------

  test('REG-GI-008 Working Age min/max enforced on DOB (D-34) @regression @org-general @negative', async ({ page, browser }) => {
    needsYes('REG-GI-008', 'creates a QA employee (welcome e-mail goes to a temp-mail inbox) if the DOB is wrongly accepted');
    expected('Adding a QA employee with a DOB outside Working Age is refused.');
    await openGeneralInfo(page);
    const age = await workingAge(page);
    test.skip(!age.min,'Test data: Working Age is not set in QA Auto General Info.');
    const { createInbox } = require('../../utils/tempMail');
    const ctx = await browser.newContext();
    let msg = '';
    try {
      const inbox = await createInbox(ctx);
      const form = new AddEmployeePage(page);
      await form.open();
      await form.chooseFirst('Job Type');
      await form.acceptAutoGeneratedId().catch(() => {});
      await form.choose('Title', 'Ms.').catch(() => {});
      await form.firstName.fill('QA');
      await form.lastName.fill(`Auto DOB ${stamp()}`);
      await form.workEmail.fill(inbox.address);
      for (const l of ['Branch', 'Designation', 'Department']) await form.chooseFirst(l).catch(() => {});
      await form.pickDate('Date of Join', { day: new Date().getDate() }).catch(() => {});
      await form.tickSupervisorNotApplicable().catch(() => {});
      await form.choose('Work Permit', 'Not Required').catch(() => {});
      await pickDate(page, await form.controlUnder('Date of Birth', 'button, input'), yearsAgo(Math.max(age.min - 2, 1))).catch(() => {});
      const mark = await startToasts(page);
      await form.save();
      msg = await toastTexts(page, mark, 60_000, /Success|error|age|invalid|required/i);
    } finally { await ctx.close(); }
    actual(`Working Age ${age.min}–${age.max}; DOB ${age.min - 2} years ago → "${msg || 'no message'}".`);
    if (/Added Successfully/i.test(msg)) {
      test.info().annotations.push({ type: 'Created data', description: 'QA Auto DOB employee (under-age DOB accepted)' });
      failureType('Known defect', 'D-34 / OUR-GI-01 / EM-05 Working Age not enforced on DOB — still present');
    }
    expect(msg).not.toMatch(/Added Successfully/i);
  });

  test('REG-GI-009 Photo upload refuses .gif and 6 MB (MON-0016) @regression @org-general @negative', async ({ page }) => {
    expected('.gif and a 6 MB image refused, as the hint "PNG, JPEG, SVG (Max 5MB)" says. (Employee photo; the org logo is not touched.)');
    await signIn(page, 'qaAdmin');
    const name = await qaEmployeeName(page);
    await openEmployee(page, name);
    const input = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input[type=file]').first();
    let mark = await startToasts(page);
    await input.setInputFiles(testFile('qa-auto-photo.gif', TINY_GIF));
    const gif = await toastTexts(page, mark, 20_000);
    mark = await startToasts(page);
    await input.setInputFiles(testFile('qa-auto-photo-6mb.png', BIG_PNG));
    const big = await toastTexts(page, mark, 30_000);
    await page.reload({ waitUntil: 'domcontentloaded' });              // leave without saving anything else
    actual(`${name}: .gif → "${gif || 'no message'}"; 6 MB → "${big || 'no message'}".`);
    const accepted = /success/i.test(gif) || /success/i.test(big);
    if (accepted) failureType('Known defect', 'MON-0016 photo upload accepts .gif / 6 MB — still present');
    expect(gif).not.toMatch(/success/i);
    expect(big).not.toMatch(/success/i);
  });

  test('REG-GI-010 Employee contract hours capped by org Contract / Max hours (MON-0020, MON-0031) @regression @org-general @negative', async ({ page }) => {
    expected('Consistent cap (ruling awaited): an employee cannot save contract hours above the org Max Contract Hours.');
    const main = await openGeneralInfo(page);
    const max = Number(await field(main, /Max(imum)? Contract Hours/i).inputValue().catch(() => '0')) || 0;
    test.skip(!max, 'Test data: Max Contract Hours not set in QA Auto.');
    const name = await qaEmployeeName(page);
    await openEmployee(page, name);
    const hours = field(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /Contract Hours/i);
    test.skip(!(await hours.count()), 'No Contract Hours field on the employee profile in this build.');
    const original = await hours.inputValue();
    await hours.fill(String(max + 5));
    const msg = await clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Update|Save)$/i, 30_000);
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 3000);
    const stored = await field(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /Contract Hours/i).inputValue();
    if (stored !== original) { await field(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /Contract Hours/i).fill(original); await clickAndRead(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /^(Update|Save)$/i); }
    actual(`Org Max ${max}; ${name}: tried ${max + 5} → "${msg || 'none'}", stored ${stored}; original ${original} restored.`);
    if (Number(stored) > max) failureType('Known defect', 'MON-0020 / MON-0031 employee contract hours above org maximum saved — still present (awaiting rule)');
    expect(Number(stored)).toBeLessThanOrEqual(max);
  });
});
