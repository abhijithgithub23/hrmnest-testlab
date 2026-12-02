// ------------------------------------------------------------------
// E2E — Shifts › Rotation Patterns (SHF-P-08, -T1 Patterns, -M1 Add Rotation Pattern, -T2 Employees,
// -T3 Generate Rota): E2E-SHF-062 … 070. Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md,
// "# Part: Attendance and Shifts" › Shifts (approved 29-Nov-2026). Manual: C06_Shifts. Added, not run.
// Rotation Patterns exist only on US3 (reference build) → every case skips on other servers.
// Data: your organisation's Admin ('admin') + the Run-as employee ('employee'); pattern "QA Auto Rotation 4on3off <stamp>"
// built from E2E_QA_SHIFT (default "QA Auto Shift Day"). Empty-state cases skip as test data when a
// pattern already exists (nothing is deleted).
// Optional .env: E2E_ROTA_MANUAL_DAY / E2E_ROTA_LEAVE_DAY (YYYY-MM-DD days in the generate range with a
//   manual allocation / approved leave of the Run-as employee, E2E-SHF-070).
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, seeTexts, tableRows, startToasts, toastTexts, stamp, dialog } = require('../../utils/sanity');
const { ShiftCalendarPage } = require('../../pages/ShiftPages');
const { addDays, listFormat } = require('../../utils/datePicker');
const { readState, saveState } = require('../../utils/runState');
const { envKey, needEmployee } = require('../../config/environments');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const F = { get name() { return needEmployee('NAME'); } };
const QA_SHIFT = process.env.E2E_QA_SHIFT || 'QA Auto Shift Day';
const S = 'e2e-shift-rotation';
const us3Only = () => test.skip(envKey !== 'us3', 'US3 only: Rotation Patterns exist on the US3 reference build.');
const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const dmy = (d) => [d.getDate(), d.getMonth() + 1, d.getFullYear()].map((n, i) => String(n).padStart(i < 2 ? 2 : 4, '0')).join('-');

/** Opens Shifts › Rotation Patterns (sidebar first; address /shifts/rotation as fallback) and a tab. */
async function openRotation(page, tab) {
  const nav = page.locator('nav, aside').first();
  const link = nav.getByRole('link', { name: /^\s*Rotation Patterns\s*$/i }).first();
  if (!(await link.isVisible().catch(() => false))) await nav.getByRole('button', { name: /^\s*Shifts\s*$/i }).first().click().catch(() => {});
  if (await link.isVisible().catch(() => false)) await link.click();
  else await page.goto('/shifts/rotation', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Rotation Patterns').first()).toBeVisible({ timeout: 120_000 });
  await pause(page, 2500);
  if (tab) { await page.getByRole('tab', { name: tab }).or(page.getByRole('button', { name: tab, exact: true })).first().click(); await pause(page, 1500); }
}

/** The Add Rotation Pattern drawer (opened from Create Pattern). */
async function openDrawer(page) {
  await openRotation(page, 'Patterns');
  await page.getByRole('button', { name: /Create Pattern/ }).first().click();
  const d = page.locator('[role=dialog]').filter({ hasText: 'Add Rotation Pattern' }).last();
  await expect(d).toBeVisible({ timeout: 60_000 });
  return d;
}

/** Day n select of the drawer. */
const daySelect = (d, n) => d.locator('label, span, p').filter({ hasText: new RegExp(`^\\s*Day ${n}\\s*$`) }).first().locator('xpath=following::*[self::select or @role="combobox"][1]');

/** Sets Day n to an option (text match). Works for native select and comboboxes. */
async function setDay(page, d, n, option) {
  const sel = daySelect(d, n);
  if (await sel.evaluate((e) => e.tagName === 'SELECT').catch(() => false)) {
    const opts = await sel.locator('option').allInnerTexts();
    await sel.selectOption({ label: opts.find((o) => o.includes(option)) || option });
  } else { await sel.click(); await page.locator('[cmdk-item], [role=option]').filter({ hasText: option }).first().click(); }
}

test.describe('E2E › Shifts › Rotation Patterns (SHF-P-08)', () => {
  test.slow();

  test('E2E-SHF-062 Rotation Patterns page and tabs @e2e @shift', async ({ page }) => {
    us3Only();
    expected('Route /shifts/rotation, breadcrumb "Shifts › rotation"; title Rotation Patterns ⓘ (record help text and default tab, OI-745); each tab shows its content. Employee menu has no Rotation Patterns.');
    await signIn(page, 'admin');
    await openRotation(page);                                             // 1.
    const route = new URL(page.url()).pathname;
    await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').first().locator('svg[class*="info" i], [class*="info" i] svg').first().hover().catch(() => {});   // 2.
    await page.waitForTimeout(800);
    const tip = (await page.locator('[role=tooltip], [data-radix-popper-content-wrapper]').allInnerTexts().catch(() => [])).join(' ');
    const def = (await page.locator('[role=tab][aria-selected=true], [data-state=active]').first().innerText().catch(() => '')).trim();
    const tabs = [];
    for (const t of ['Patterns', 'Employees', 'Generate Rota']) {        // 3.
      await page.getByRole('tab', { name: t }).or(page.getByRole('button', { name: t, exact: true })).first().click(); await pause(page, 1500);
      tabs.push(`${t}: ${(await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').first().innerText()).replace(/\s+/g, ' ').length > 0}`);
    }
    await signIn(page, 'employee');                                       // 4.
    const nav = page.locator('nav, aside').first();
    await nav.getByRole('button', { name: /^\s*Shifts\s*$/i }).first().click().catch(() => {}); await page.waitForTimeout(800);
    const empItem = await nav.getByRole('link', { name: /Rotation Patterns/i }).count();
    actual(`Route ${route}; tooltip "${tip}"; default tab "${def}" (OI-745); tabs ${tabs.join(', ')}; Employee menu item ${empItem}.`);
    expect(route).toMatch(/\/shifts\/rotation$/);
    await signIn(page, 'admin'); await openRotation(page);
    await seeTexts(page, ['Rotation Patterns', 'Patterns', 'Employees', 'Generate Rota']);
    expect(empItem).toBe(0);
  });

  test('E2E-SHF-063 Patterns tab empty state and Create Pattern @e2e @shift', async ({ page }) => {
    us3Only();
    expected('"No rotation patterns yet. Create one to start building rotas."; Create Pattern opens Add Rotation Pattern.');
    await signIn(page, 'admin');
    await openRotation(page, 'Patterns');                                 // 1.
    const empty = await page.getByText('No rotation patterns yet. Create one to start building rotas.').isVisible().catch(() => false);
    test.skip(!empty, 'Test data: a rotation pattern already exists (nothing is deleted).');
    await page.getByRole('button', { name: /Create Pattern/ }).first().click();   // 2.
    const opened = await page.getByText('Add Rotation Pattern').first().isVisible({ timeout: 60_000 }).catch(() => false);
    actual(`Empty text shown ${empty}; drawer opened ${opened}.`);
    expect(opened).toBe(true);
  });

  test('E2E-SHF-064 Add Rotation Pattern drawer defaults; Close and Cancel do not save @e2e @shift', async ({ page }) => {
    us3Only();
    expected('Heading Add Rotation Pattern, Close (X), Pattern Name * (placeholder "e.g. Long days and nights"), Cycle Length (days) * = 7, Day 1 … Day 7 all Off, Preview strip with 7 chips, "Working days in the cycle: 0 / 7", Cancel, Add. Day options: Off + each defined shift code and time in Western digits (currently Arabic-Indic, OI-744); disabled shift offered? — record. Cancel / X close without saving.');
    await signIn(page, 'admin');
    await openRotation(page, 'Patterns');
    const before = (await tableRows(page)).length;
    const d = await openDrawer(page);                                     // 1–2.
    const text = (await d.innerText()).replace(/\s+/g, ' ');
    const placeholder = await d.getByPlaceholder(/e\.g\. Long days and nights/).count();
    const cycle = await d.locator('label').filter({ hasText: /Cycle Length/ }).first().locator('xpath=following::input[1]').inputValue().catch(() => '');
    const sel = daySelect(d, 1);                                          // 3. Day 1 options
    const opts = (await sel.evaluate((e) => e.tagName === 'SELECT').catch(() => false))
      ? await sel.locator('option').allInnerTexts()
      : await sel.click().then(() => page.locator('[cmdk-item], [role=option]').allInnerTexts());
    await page.keyboard.press('Escape').catch(() => {});
    await d.getByRole('button', { name: 'Cancel' }).click();              // 4. Cancel
    const closed1 = !(await d.isVisible().catch(() => false));
    const d2 = await openDrawer(page);                                    // 5. X
    await d2.getByRole('button', { name: /Close/i }).first().click().catch(() => d2.locator('button:has(svg)').first().click());
    const closed2 = !(await d2.isVisible().catch(() => false));
    await openRotation(page, 'Patterns');
    const after = (await tableRows(page)).length;
    const arabic = /[٠-٩]/.test(opts.join(' '));
    actual(`Drawer ${text.slice(0, 300)}; cycle "${cycle}"; Day 1 options ${opts.join(', ')}; Arabic-Indic digits ${arabic} (OI-744); Cancel closed ${closed1}; X closed ${closed2}; rows ${before} → ${after}.`);
    for (const t of ['Add Rotation Pattern', 'Pattern Name', 'Cycle Length', 'Day 1', 'Day 7', 'Working days in the cycle: 0 / 7', 'Cancel', 'Add']) expect(text).toContain(t);
    expect(placeholder).toBe(1);
    expect(cycle).toBe('7');
    expect(opts.map((o) => o.trim())).toContain('Off');
    if (arabic) failureType('Known defect', 'OI-744 still present (Arabic-Indic digits in day options)');
    expect(arabic, 'Western digits').toBe(false);
    expect(closed1 && closed2).toBe(true);
    expect(after, 'nothing saved').toBe(before);
  });

  test('E2E-SHF-065 Cycle length and working-days counter; validations @e2e @shift', async ({ page }) => {
    us3Only();
    expected('Day 1 … Day 4; counter "2 / 4"; preview chips reflect shifts. Invalid cycle lengths and empty name refused with a message (record text, OI-745).');
    await signIn(page, 'admin');
    const d = await openDrawer(page);
    const cycle = d.locator('label').filter({ hasText: /Cycle Length/ }).first().locator('xpath=following::input[1]');
    await cycle.fill('4'); await page.waitForTimeout(800);                // 1.
    const day5 = await d.getByText(/^\s*Day 5\s*$/).count();
    await setDay(page, d, 1, QA_SHIFT.split(' ')[0]).catch(() => setDay(page, d, 1, 'QA'));   // 2.
    await setDay(page, d, 2, QA_SHIFT.split(' ')[0]).catch(() => setDay(page, d, 2, 'QA'));
    const counter = ((await d.innerText()).match(/Working days in the cycle:\s*\d+\s*\/\s*\d+/) || [''])[0];
    const refused = [];
    for (const v of ['0', '-1', '', '32']) {                              // 3.
      await cycle.fill(v); await page.waitForTimeout(600);
      const m = await startToasts(page);
      await d.getByRole('button', { name: 'Add', exact: true }).click().catch(() => {});
      refused.push(`${v || 'blank'}: ${(await toastTexts(page, m, 3000)) || ((await d.innerText()).match(/[^\n]*(must|required|between|invalid)[^\n]*/i) || ['(no message)'])[0]}`);
      if (!(await d.isVisible().catch(() => false))) break;
    }
    await cycle.fill('4').catch(() => {});
    const m = await startToasts(page);                                    // 4. empty name
    await d.getByRole('button', { name: 'Add', exact: true }).click().catch(() => {});
    const nameMsg = (await toastTexts(page, m, 3000)) || ((await d.innerText().catch(() => '')).match(/[^\n]*required[^\n]*/i) || ['(no message)'])[0];
    const stillOpen = await d.isVisible().catch(() => false);
    if (stillOpen) await d.getByRole('button', { name: 'Cancel' }).click().catch(() => {});
    actual(`Day 5 after length 4: ${day5}; counter "${counter}"; invalid lengths ${refused.join(' | ')}; empty name "${nameMsg}" (OI-745).`);
    expect(day5, 'only Day 1 … Day 4').toBe(0);
    expect(counter).toMatch(/2\s*\/\s*4/);
    expect(refused.every((r) => !/\(no message\)/.test(r)), 'invalid lengths refused with a message').toBe(true);
    expect(stillOpen, 'empty name refused').toBe(true);
  });

  test('E2E-SHF-066 Add a pattern @e2e @shift', async ({ page }) => {
    us3Only();
    expected('Success message recorded; pattern listed (record columns and edit/delete actions, OI-745); offered in Generate Rota.');
    await signIn(page, 'admin');
    const name = `QA Auto Rotation 4on3off ${stamp()}`;
    const d = await openDrawer(page);
    await d.getByPlaceholder(/e\.g\. Long days and nights/).fill(name);  // 1.
    for (const n of [1, 2, 3, 4]) await setDay(page, d, n, QA_SHIFT.split(' ')[0]).catch(() => setDay(page, d, n, 'QA'));
    const m = await startToasts(page);
    await d.getByRole('button', { name: 'Add', exact: true }).click();    // 2.
    const msg = await toastTexts(page, m, 20_000);
    test.info().annotations.push({ type: 'Created data', description: `Rotation pattern "${name}"` });
    saveState(S, { pattern: name });
    await openRotation(page, 'Patterns');                                 // 3.
    const row = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).replace(/\s+/g, ' ');
    await openRotation(page, 'Generate Rota');                            // 4.
    await page.getByRole('combobox').first().click().catch(() => {}); await page.waitForTimeout(800);
    const offered = (await page.locator('[cmdk-item], [role=option], option').allInnerTexts()).join(' | ');
    await page.keyboard.press('Escape');
    actual(`Message "${msg}"; Patterns tab ${row.slice(0, 300)} (OI-745); Generate Rota options ${offered}.`);
    expect(row).toContain(name);
    expect(offered).toContain(name);
  });
});

test.describe('E2E › Shifts › Rotation — Employees and Generate Rota (SHF-P-08-T2, -T3)', () => {
  test.slow();

  test('E2E-SHF-067 Assign Employees refused without a pattern @e2e @shift @negative', async ({ page }) => {
    us3Only();
    expected('Empty text "No employees are on a rotation yet."; red toast "Error" / "Create a rotation pattern first"; form not opened.');
    await signIn(page, 'admin');
    await openRotation(page, 'Patterns');
    test.skip(!(await page.getByText('No rotation patterns yet').isVisible().catch(() => false)), 'Test data: a rotation pattern exists (case needs none; nothing is deleted).');
    await openRotation(page, 'Employees');                                // 1.
    const empty = await page.getByText('No employees are on a rotation yet.').isVisible().catch(() => false);
    const m = await startToasts(page);
    await page.getByRole('button', { name: /Assign Employees/ }).first().click();   // 2.
    const t = await toastTexts(page, m, 8000);
    const formOpen = await page.locator('[role=dialog]').count();
    actual(`Empty text ${empty}; toast "${t}"; dialogs ${formOpen}.`);
    expect(empty).toBe(true);
    expect(t).toMatch(/Create a rotation pattern first/i);
    expect(formOpen).toBe(0);
  });

  test('E2E-SHF-068 Place the QA employee on a rotation @e2e @shift', async ({ page }) => {
    us3Only();
    expected('Dialog opens; she is listed on the tab (record fields, columns, messages, OI-746).');
    const pattern = readState(S).pattern || process.env.E2E_QA_ROTATION_PATTERN || '';
    test.skip(!pattern, 'Test data: no QA rotation pattern (run E2E-SHF-066 or set E2E_QA_ROTATION_PATTERN).');
    await signIn(page, 'admin');
    await openRotation(page, 'Employees');
    await page.getByRole('button', { name: /Assign Employees/ }).first().click();   // 1.
    const d = dialog(page); await expect(d).toBeVisible({ timeout: 60_000 });
    const fields = (await d.innerText()).replace(/\s+/g, ' ');
    const combos = d.getByRole('combobox');                               // 2. pattern, employee, start date
    await combos.nth(0).click(); await page.locator('[cmdk-item], [role=option]').filter({ hasText: pattern }).first().click();
    await combos.nth(1).click(); await page.locator('[cmdk-item], [role=option]').filter({ hasText: F.name }).first().click();
    await page.keyboard.press('Escape').catch(() => {});
    const date = d.locator('input[type=date]').first();
    if (await date.count()) await date.fill(addDays(today(), 7).toISOString().slice(0, 10));
    const m = await startToasts(page);
    await d.getByRole('button', { name: /^(Save|Assign|Add)$/ }).last().click();   // 3.
    const msg = await toastTexts(page, m, 20_000);
    test.info().annotations.push({ type: 'Created data', description: `${F.name} placed on rotation "${pattern}"` });
    await openRotation(page, 'Employees');
    const list = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).replace(/\s+/g, ' ');
    actual(`Dialog fields ${fields.slice(0, 200)}; message "${msg}"; Employees tab ${list.slice(0, 250)} (OI-746).`);
    expect(list).toContain(F.name);
  });

  test('E2E-SHF-069 Generate Rota form defaults and enabling @e2e @shift', async ({ page }) => {
    us3Only();
    expected('Rotation Pattern "All patterns"; From/To empty (dd-mm-yyyy); note "Days that already have a shift or leave are skipped, never overwritten. Generated shifts appear in the Shift Calendar."; Preview and Generate disabled until From and To given, then enabled.');
    await signIn(page, 'admin');
    await openRotation(page, 'Generate Rota');                            // 1.
    const text = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).replace(/\s+/g, ' ');
    const btn = (n) => page.getByRole('button', { name: n, exact: true });
    const dates = page.locator('input[type=date], input[placeholder*="dd-mm-yyyy" i]');
    const e0 = [await btn('Preview').isDisabled(), await btn('Generate').isDisabled()];   // 2.
    const from = addDays(today(), 7); const to = addDays(from, 13);
    const fill = async (i, d) => { const el = dates.nth(i); if ((await el.getAttribute('type')) === 'date') await el.fill(d.toISOString().slice(0, 10)); else await el.fill(dmy(d)); };
    await fill(0, from);                                                  // 3. From only
    const e1 = [await btn('Preview').isDisabled(), await btn('Generate').isDisabled()];
    await fill(1, to);                                                    // 4. To
    const e2 = [await btn('Preview').isDisabled(), await btn('Generate').isDisabled()];
    actual(`Form ${text.slice(0, 300)}; disabled empty ${e0}; From only ${e1}; both ${e2}.`);
    expect(text).toContain('All patterns');
    expect(text).toContain('Days that already have a shift or leave are skipped, never overwritten. Generated shifts appear in the Shift Calendar.');
    expect(e0).toEqual([true, true]);
    expect(e1).toEqual([true, true]);
    expect(e2).toEqual([false, false]);
  });

  test('E2E-SHF-070 WF-75 Preview and Generate; existing shift / leave days skipped @e2e @shift', async ({ page }) => {
    us3Only();
    expected('Preview lists shifts to be generated; Generate creates shifts on free days only following the 4-on-3-off cycle; X keeps the manual shift, Y keeps the leave (not overwritten); generated shifts visible in Shift Calendar. Record messages and relation to Allocation list (OI-747).');
    const pattern = readState(S).pattern || process.env.E2E_QA_ROTATION_PATTERN || '';
    test.skip(!pattern, 'Test data: no QA rotation pattern with the Run-as employee placed (run E2E-SHF-066 / 068).');
    const X = process.env.E2E_ROTA_MANUAL_DAY; const Y = process.env.E2E_ROTA_LEAVE_DAY;
    test.skip(!X || !Y, 'Test data: E2E_ROTA_MANUAL_DAY / E2E_ROTA_LEAVE_DAY (manual allocation day and approved leave day of the Run-as employee in the range) missing.');
    const x = new Date(`${X}T00:00:00`); const y = new Date(`${Y}T00:00:00`);
    const from = new Date(Math.min(x, y)); const to = addDays(from, 13);
    await signIn(page, 'admin');
    const cal0 = new ShiftCalendarPage(page); await cal0.open();
    const beforeX = ((await cal0.adminWeekOf(F.name, x)) || [])[x.getDay()] || '';
    await openRotation(page, 'Generate Rota');                            // 1.
    await page.getByRole('combobox').first().click().catch(() => {});
    await page.locator('[cmdk-item], [role=option]').filter({ hasText: pattern }).first().click().catch(() => {});
    const dates = page.locator('input[type=date], input[placeholder*="dd-mm-yyyy" i]');
    for (const [i, d] of [[0, from], [1, to]]) { const el = dates.nth(i); if ((await el.getAttribute('type')) === 'date') await el.fill(d.toISOString().slice(0, 10)); else await el.fill(dmy(d)); }
    await page.getByRole('button', { name: 'Preview', exact: true }).click(); await pause(page, 4000);   // 2.
    const preview = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).replace(/\s+/g, ' ');
    const m = await startToasts(page);
    await page.getByRole('button', { name: 'Generate', exact: true }).click();   // 3.
    const msg = await toastTexts(page, m, 60_000);
    test.info().annotations.push({ type: 'Created data', description: `Rota generated ${listFormat(from)}–${listFormat(to)} for pattern "${pattern}"` });
    const cal = new ShiftCalendarPage(page); await cal.open();            // 4.
    const wx = (await cal.adminWeekOf(F.name, x)) || []; const wy = (await cal.adminWeekOf(F.name, y)) || [];
    actual(`Preview ${preview.slice(0, 300)}; message "${msg}" (OI-747); X ${listFormat(x)} before "${beforeX}" after "${wx[x.getDay()]}"; Y ${listFormat(y)} "${wy[y.getDay()]}"; week of X ${wx.join(' | ')}.`);
    expect(preview).toMatch(/\d{2}:\d{2}|QA/);
    expect(wx[x.getDay()], 'X keeps the manual shift').toBe(beforeX);
    expect(wy[y.getDay()] || '', 'Y keeps the leave (no generated shift)').not.toMatch(/\d{2}:\d{2}/);
    expect(wx.filter((c) => /\d{2}:\d{2}/.test(c)).length, 'generated shifts visible').toBeGreaterThan(0);
  });
});
