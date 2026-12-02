// ------------------------------------------------------------------
// SANITY — 13. Organization › Attendance Policy (SAN-AP-001…011), approved 28-Nov-2026. Added, not yet run.
// QA Auto organisation only. AP-006/008/009 create / change a real policy (it starts nightly
// classification for that branch), so they run only with the tester's yes. Every other case
// cancels before submitting.
// ------------------------------------------------------------------
const { test, expect, expected, actual, signIn, openMenu, seeTexts, tableHeaders, tableRows, redFields, needsYes, fill, choose, clickAndRead, dialog, stamp } = require('../../utils/sanity');
const { readState, saveState } = require('../../utils/runState');
const { AttendancePolicyPage } = require('../../pages/OrganizationPolicyPages');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const S = 'sanity-ap';

async function openAP(page) {
  await signIn(page, 'qaAdmin');
  await new AttendancePolicyPage(page).open();
  await pause(page, 2000);
}
async function openAdd(page) {
  await new AttendancePolicyPage(page).addAnyButton.click();
  const d = dialog(page);
  await expect(d).toBeVisible({ timeout: 60_000 });
  return d;
}
async function cancel(page) {
  const d = dialog(page);
  await new AttendancePolicyPage(page).cancelOrCloseButton(d).click().catch(() => page.keyboard.press('Escape'));
}

test.describe('Sanity › Organization › Attendance Policy', () => {

  test('SAN-AP-001 Attendance Policy list @sanity @org-attendance-policy @prod-safe', async ({ page }) => {
    expected('Columns Policy Name, Branch (View Branches), Effective From, Calculation Method, Status; Add; "No data found!" when empty.');
    await openAP(page);
    const h = await tableHeaders(page);
    actual(`Columns: ${h.join(' | ')}; rows ${(await tableRows(page)).length}.`);
    for (const c of [/Policy Name/i, /Branch/i, /Effective/i, /Method/i, /Status/i]) expect(h.join(' | ')).toMatch(c);
  });

  test('SAN-AP-002 Add form step 1 and defaults @sanity @org-attendance-policy @prod-safe', async ({ page }) => {
    expected('Policy Name*, Effective from* (default tomorrow), Branch (optional), Enable ON, Full-Day 100 %, Half-Day 50 %, Strict / Round Off / Buffer, Next.');
    await openAP(page);
    const d = await openAdd(page);
    await seeTexts(d, [/Policy Name/i, /Effective from/i, /Branch/i, /Full/i, /Half/i, /Strict/i, /Round Off/i, /Buffer/i, /Next/i]);
    const text = (await d.innerText()).replace(/\s+/g, ' ');
    const full = await d.locator('input').evaluateAll((i) => i.map((x) => x.value).join(','));
    actual(`Inputs: ${full}. ${/100/.test(full) && /50/.test(full) ? 'Defaults 100 / 50 present.' : 'Defaults not found.'} (Cancelled.)`);
    await cancel(page);
    expect(full).toMatch(/100/); expect(full).toMatch(/50/);
    expect(text).not.toMatch(/Branch\s*\*/);
  });

  test('SAN-AP-003 Name required, Branch optional @sanity @org-attendance-policy @negative @prod-safe', async ({ page }) => {
    expected('Next blocked without a name; allowed with a name and no branch.');
    await openAP(page);
    const ap = new AttendancePolicyPage(page);
    const d = await openAdd(page);
    await ap.nextButton(d).click(); await pause(page, 1500);
    const red = await redFields(d);
    await fill(d, /Policy Name/i, `QA Auto AP ${stamp()}`);
    await ap.nextButton(d).click(); await pause(page, 2000);
    const step2 = !(await ap.nextButton(d).isVisible().catch(() => false)) || /step 2|Submit/i.test(await d.innerText());
    actual(`Blank: ${red} red field(s). Name only: moved on = ${step2}. (Cancelled, nothing saved.)`);
    await cancel(page);
    expect(red).toBeGreaterThan(0);
    expect(step2).toBe(true);
  });

  test('SAN-AP-004 Used branches greyed out @sanity @org-attendance-policy @prod-safe', async ({ page }) => {
    expected('Branches already in a policy are not selectable.');
    await openAP(page);
    const used = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    const d = await openAdd(page);
    await d.getByText(/Branch/i).first().locator('xpath=following::*[@role="combobox"][1]').click();
    const disabled = await new AttendancePolicyPage(page).disabledOptions.allInnerTexts();
    await page.keyboard.press('Escape'); await cancel(page);
    actual(`Policies: ${used.length}; disabled branch options: ${disabled.join(', ') || 'none'}.`);
    if (used.length) expect(disabled.length).toBeGreaterThan(0);
  });

  test('SAN-AP-005 Method controls @sanity @org-attendance-policy @prod-safe', async ({ page }) => {
    expected('Buffer → Buffer Period; Round Off → Rounding Type (Minimum / Maximum / Nearest); Strict → neither.');
    await openAP(page);
    const ap = new AttendancePolicyPage(page);
    const d = await openAdd(page);
    await ap.methodLabel(d, 'Buffer').click();
    const buffer = await d.getByText(/Buffer Period/i).count();
    await ap.methodLabel(d, 'Round Off').click();
    const rounding = await d.getByText(/Rounding Type/i).count();
    await ap.methodLabel(d, 'Strict').click();
    const strict = (await d.getByText(/Buffer Period/i).count()) + (await d.getByText(/Rounding Type/i).count());
    await cancel(page);
    actual(`Buffer Period shown ${buffer}; Rounding Type shown ${rounding}; with Strict extra fields ${strict}.`);
    expect(buffer).toBeGreaterThan(0); expect(rounding).toBeGreaterThan(0); expect(strict).toBe(0);
  });

  test('SAN-AP-006 Create a policy on a free branch @sanity @org-attendance-policy', async ({ page }) => {
    needsYes('SAN-AP-006', 'a real attendance policy starts nightly attendance classification for its branch');
    expected('Policy listed Enabled; step-2 fields recorded.');
    await openAP(page);
    const name = `QA Auto AP ${stamp()}`;
    const d = await openAdd(page);
    await fill(d, /Policy Name/i, name);
    await choose(d, /Branch/i).catch(() => {});
    await new AttendancePolicyPage(page).nextButton(d).click(); await pause(page, 2000);
    const step2 = (await d.locator('label').allInnerTexts()).join(', ');
    const msg = await clickAndRead(d, /^(Submit|Save|Add)$/i);
    const row = (await tableRows(page)).find((r) => r.includes(name)) || '';
    actual(`Step 2 fields: ${step2}; "${msg || 'none'}"; row ${row || 'not found'}`);
    if (row) { saveState(S, { name }); test.info().annotations.push({ type: 'Created data', description: `Attendance policy ${name}` }); }
    expect(row).toMatch(/Enable/i);
  });

  test('SAN-AP-007 Threshold values @sanity @org-attendance-policy @negative @prod-safe', async ({ page }) => {
    expected('Half > Full, > 100, negative and decimal values: accept / refuse recorded (KD-02 expects Full < Half refused). Nothing saved.');
    await openAP(page);
    const ap = new AttendancePolicyPage(page);
    const results = [];
    for (const [full, half] of [['40', '60'], ['120', '50'], ['-10', '50'], ['75.5', '40.5']]) {
      const d = await openAdd(page);
      await fill(d, /Policy Name/i, `QA Auto AP ${stamp()}`);
      await fill(d, /Full/i, full); await fill(d, /Half/i, half);
      await ap.nextButton(d).click(); await pause(page, 1500);
      const moved = !(await ap.nextButton(d).isVisible().catch(() => false));
      results.push(`Full ${full} / Half ${half}: ${moved ? 'accepted' : 'refused'}`);
      await cancel(page);
    }
    actual(results.join('; ') + ' (all cancelled).');
    expect(results[0]).toMatch(/refused/);
  });

  test('SAN-AP-008 Edit thresholds persist @sanity @org-attendance-policy', async ({ page }) => {
    needsYes('SAN-AP-008', 'edits the real policy created by SAN-AP-006');
    const { name } = readState(S); test.skip(!name, 'Needs the policy from SAN-AP-006.');
    expected('New Full-Day % kept after reload.');
    await openAP(page);
    const ap = new AttendancePolicyPage(page);
    await ap.editButton(name).click();
    const d = dialog(page);
    await fill(d, /Full/i, '90');
    await ap.nextButton(d).click().catch(() => {});
    const msg = await clickAndRead(d, /^(Submit|Save|Update)$/i);
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 3000);
    await ap.editButton(name).click();
    const values = await dialog(page).locator('input').evaluateAll((i) => i.map((x) => x.value).join(','));
    await cancel(page);
    actual(`"${msg || 'none'}"; values after reload: ${values}`);
    expect(values).toMatch(/90/);
  });

  test('SAN-AP-009 Disable / enable @sanity @org-attendance-policy', async ({ page }) => {
    needsYes('SAN-AP-009', 'toggles the real policy created by SAN-AP-006');
    const { name } = readState(S); test.skip(!name, 'Needs the policy from SAN-AP-006.');
    expected('Status column changes, then back.');
    await openAP(page);
    const ap = new AttendancePolicyPage(page);
    const row = ap.row(name);
    const before = await row.innerText();
    await row.getByRole('switch').first().click(); await ap.confirmButton(/^(Yes|Confirm)$/).click().catch(() => {});
    await pause(page, 2000); const mid = await row.innerText();
    await row.getByRole('switch').first().click(); await ap.confirmButton(/^(Yes|Confirm)$/).click().catch(() => {});
    await pause(page, 2000);
    actual(`Status: ${before.replace(/\s+/g, ' ')} → ${mid.replace(/\s+/g, ' ')} → ${(await row.innerText()).replace(/\s+/g, ' ')}`);
    expect(mid).not.toBe(before);
  });

  test('SAN-AP-010 No Delete action @sanity @org-attendance-policy @prod-safe', async ({ page }) => {
    expected('Edit only (intended).');
    await openAP(page);
    const first = new AttendancePolicyPage(page).rows.first();
    test.skip(/No data/i.test(await first.innerText().catch(() => 'No data')), 'Test data: no policy in QA Auto yet.');
    const del = await first.getByRole('button', { name: /delete/i }).count() + await first.locator('[aria-label*=delete i], [title*=delete i]').count();
    actual(`Delete controls on a row: ${del}.`);
    expect(del).toBe(0);
  });

  test('SAN-AP-011 Cancel discards the form @sanity @org-attendance-policy @prod-safe', async ({ page }) => {
    expected('Popup closes; no policy added.');
    await openAP(page);
    const before = (await tableRows(page)).length;
    const d = await openAdd(page);
    await fill(d, /Policy Name/i, `QA Auto AP Cancel ${stamp()}`);
    await cancel(page);
    await pause(page, 1500);
    const open = await dialog(page).isVisible().catch(() => false);
    actual(`Dialog open after Cancel: ${open}; rows ${before} → ${(await tableRows(page)).length}.`);
    expect(open).toBe(false);
    expect((await tableRows(page)).length).toBe(before);
  });
});
