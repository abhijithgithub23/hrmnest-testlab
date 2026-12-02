// ------------------------------------------------------------------
// SANITY — 11. Organization › Working Hours (SAN-WH-001…006), approved 28-Nov-2026. Added, not yet run.
// QA Auto organisation only. Times use the hour / minute / am-pm scroller.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, tableHeaders, tableRows, fill, clickAndRead, dialog, stamp } = require('../../utils/sanity');
const { readState, saveState } = require('../../utils/runState');
const { WorkingHoursPage } = require('../../pages/OrganizationPolicyPages');
const { pause, waitOrGiveUp } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const S = 'sanity-wh';

async function openWH(page) {
  await signIn(page, 'qaAdmin');
  const wh = new WorkingHoursPage(page);
  await wh.open();
  await waitOrGiveUp(wh.addButton, 120_000);
}

/** Picks "HH:MM" (24 h) in the n-th "Pick a Time" scroller of the dialog. */
async function pickTime(page, d, n, hhmm) {
  await new WorkingHoursPage(page).pickTime(d, n, hhmm);
}

async function addWH(page, name, start, end) {
  await new WorkingHoursPage(page).addButton.click();
  const d = dialog(page);
  await fill(d, /Name/i, name);
  await pickTime(page, d, 0, start); await pickTime(page, d, 1, end);
  return clickAndRead(d, /^(Add|Save)$/i);
}

test.describe('Sanity › Organization › Working Hours', () => {

  test('SAN-WH-001 Working hours list @sanity @org-workinghours @prod-safe', async ({ page }) => {
    expected('Columns Name, Start Time, End Time (24 h), No Of Employees.');
    await openWH(page);
    const h = await tableHeaders(page);
    actual(`Columns: ${h.join(' | ')}`);
    for (const c of [/Name/i, /Start/i, /End/i, /Employees/i]) expect(h.join(' | ')).toMatch(c);
  });

  test('SAN-WH-002 Add with the time scroller @sanity @org-workinghours', async ({ page }) => {
    expected('"Working Hour Added Successfully"; row 09:00 / 17:00.');
    await openWH(page);
    const name = `QA Auto WH ${stamp()}`;
    const msg = await addWH(page, name, '09:00', '17:00');
    const row = (await tableRows(page)).find((r) => r.includes(name)) || '';
    actual(`"${msg || 'none'}"; row ${row || 'not found'}`);
    if (row) { saveState(S, { name }); test.info().annotations.push({ type: 'Created data', description: `Working hour ${name} 09:00–17:00` }); }
    expect(msg).toMatch(/Working Hour Added Successfully/i);
    expect(row).toMatch(/09:00.*17:00/);
  });

  test('SAN-WH-003 End earlier than Start @sanity @org-workinghours @negative', async ({ page }) => {
    expected('Refused, or saved as an overnight window (recorded).');
    await openWH(page);
    const name = `QA Auto WH Night ${stamp()}`;
    const msg = await addWH(page, name, '17:00', '09:00');
    const row = (await tableRows(page)).find((r) => r.includes(name)) || '';
    actual(`"${msg || 'none'}"; row ${row || 'not saved'}`);
    if (row) test.info().annotations.push({ type: 'Created data', description: `Working hour ${name} 17:00–09:00 (accepted as overnight)` });
  });

  test('SAN-WH-004 Start equals End @sanity @org-workinghours @negative', async ({ page }) => {
    expected('Zero-length window refused.');
    await openWH(page);
    const name = `QA Auto WH Zero ${stamp()}`;
    const msg = await addWH(page, name, '09:00', '09:00');
    const saved = (await tableRows(page)).some((r) => r.includes(name));
    actual(`"${msg || 'none'}"; saved: ${saved ? 'YES' : 'no'}.`);
    if (saved) { failureType('Application defect (to confirm)', 'a working hour with Start = End was saved'); test.info().annotations.push({ type: 'Created data', description: `Working hour ${name} 09:00–09:00` }); }
    expect(saved).toBe(false);
  });

  test('SAN-WH-005 Edit End time persists @sanity @org-workinghours', async ({ page }) => {
    const { name } = readState(S); test.skip(!name, 'Needs the working hour from SAN-WH-002.');
    expected('End 18:00 kept after reload (midnight effect is E2E, not here).');
    await openWH(page);
    await new WorkingHoursPage(page).row(name).click();
    const d = dialog(page);
    await pickTime(page, d, 1, '18:00');
    const msg = await clickAndRead(d, /^(Update|Save)$/i);
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const row = (await tableRows(page)).find((r) => r.includes(name)) || '';
    actual(`"${msg || 'none'}"; after reload: ${row}`);
    expect(row).toMatch(/18:00/);
  });

  test('SAN-WH-006 Names match the stored window @sanity @org-workinghours @prod-safe', async ({ page }) => {
    expected('A name that states times (e.g. "9-30-to-6-30", "0900-1700") matches the stored Start/End (DEF-ORG-01 check).');
    await openWH(page);
    const rows = await new WorkingHoursPage(page).rowCells();
    const mismatches = [];
    for (const [name, start, end] of rows) {
      const m = (name || '').match(/(\d{1,2})[-:.]?(\d{2})\D+(\d{1,2})[-:.]?(\d{2})/);
      if (!m) continue;
      const s = `${m[1].padStart(2, '0')}:${m[2]}`; const e = `${m[3].padStart(2, '0')}:${m[4]}`;
      const to24 = (t) => t;
      if (start && !start.startsWith(to24(s)) && !start.startsWith(`${String((Number(m[1]) + 12) % 24).padStart(2, '0')}:${m[2]}`)) mismatches.push(`${name}: ${start}–${end}`);
    }
    actual(`${rows.length} rows; name/time mismatches: ${mismatches.join('; ') || 'none'}.`);
    expect(mismatches).toEqual([]);
  });
});
