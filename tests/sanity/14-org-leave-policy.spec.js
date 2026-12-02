// ------------------------------------------------------------------
// SANITY — 14. Organization › Leave Policy (SAN-LP-001…007), approved 28-Nov-2026. Added, not yet run.
// QA Auto organisation only.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, seeTexts, tableHeaders, tableRows, redFields, fill, choose, clickAndRead, dialog, stamp } = require('../../utils/sanity');
const { readState, saveState } = require('../../utils/runState');
const { LeavePolicyPage } = require('../../pages/OrganizationPolicyPages');
const { pause, waitOrGiveUp } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const S = 'sanity-lp';

async function openLP(page) {
  await signIn(page, 'qaAdmin');
  const lp = new LeavePolicyPage(page);
  await lp.open();
  await waitOrGiveUp(lp.builderButton, 120_000);
}
async function openBuilder(page) {
  return new LeavePolicyPage(page).openBuilder();
}

test.describe('Sanity › Organization › Leave Policy', () => {

  test('SAN-LP-001 Leave Policy list @sanity @org-leave-policy @prod-safe', async ({ page }) => {
    expected('Columns Name, Description, Total No Of Leaves; Leave Builder; Sick / Casual 12 on new organisations.');
    await openLP(page);
    const h = await tableHeaders(page);
    const rows = await tableRows(page);
    actual(`Columns ${h.join(' | ')}; rows: ${rows.slice(0, 5).join(' || ')}`);
    for (const c of [/Name/i, /Description/i, /Total/i]) expect(h.join(' | ')).toMatch(c);
  });

  test('SAN-LP-002 Create a basic leave type @sanity @org-leave-policy', async ({ page }) => {
    expected('Type listed with 3; appears in Leave Balance of matching employees.');
    await openLP(page);
    const s = stamp(); const name = `QA Auto Leave ${s}`; const code = `Q${s.slice(-3)}`;
    const f = await openBuilder(page);
    await fill(f, /Leave Name/i, name); await fill(f, /No.? of Leaves/i, '3'); await fill(f, /Code/i, code); await fill(f, /Description/i, 'QA auto sanity');
    for (const l of [/Expir/i, /Visible/i, /Gender/i, /Marital/i, /Branch/i]) await choose(f, l).catch(() => {});
    const msg = await clickAndRead(f, /^(Add|Save|Create)$/i);
    const row = (await tableRows(page)).find((r) => r.includes(name)) || '';
    actual(`"${msg || 'none'}"; row ${row || 'not found'}`);
    if (row) { saveState(S, { name, code }); test.info().annotations.push({ type: 'Created data', description: `Leave type ${name} (${code}), 3 days` }); }
    expect(row).toMatch(/\b3\b/);
  });

  test('SAN-LP-003 Builder required fields @sanity @org-leave-policy @negative', async ({ page }) => {
    expected('Leave Name, No of Leaves, Expiry, Code, Description, Visible, Gender, Marital, Branch flagged.');
    await openLP(page);
    const f = await openBuilder(page);
    const msg = await clickAndRead(f, /^(Add|Save|Create)$/i, 8000);
    const red = await redFields(f);
    const required = await f.getByText(/required/i).count();
    actual(`"${msg || 'none'}"; ${red} red field(s); "required" ×${required}.`);
    await page.keyboard.press('Escape');
    expect(red + required).toBeGreaterThanOrEqual(5);
  });

  test('SAN-LP-004 Advanced builder tabs and entitlement options @sanity @org-leave-policy @prod-safe', async ({ page }) => {
    expected('Tabs Basic Information / Levels of Approval / Entitlement / Applicable to / Restrictions; Entitlement options as in the book.');
    await openLP(page);
    const f = await openBuilder(page);
    const adv = new LeavePolicyPage(page).advancedOption(f);
    test.skip(!(await adv.count()), 'Advanced Leave Builder not on this server/build (Leave built on US3).');
    await adv.click(); await pause(page, 1500);
    await seeTexts(f, [/Basic Information/i, /Levels of Approval/i, /Entitlement/i, /Applicable to/i, /Restrictions/i]);
    await f.getByText(/^Entitlement$/i).first().click(); await pause(page, 1000);
    const missing = await seeTexts(f, [/Effective After/i, /Accrual/i, /Reset/i, /Carry Forward/i, /Opening Balance/i, /Prorate/i, /Deductible Holidays/i], { soft: true });
    actual(`Entitlement items missing: ${missing.join(', ') || 'none'}. (Closed without saving.)`);
    await page.keyboard.press('Escape');
    expect(missing).toEqual([]);
  });

  test('SAN-LP-005 Duplicate leave code @sanity @org-leave-policy @negative', async ({ page }) => {
    const { code } = readState(S); test.skip(!code, 'Needs the leave type from SAN-LP-002.');
    expected('Refusal expected (recorded).');
    await openLP(page);
    const name = `QA Auto Leave Dup ${stamp()}`;
    const f = await openBuilder(page);
    await fill(f, /Leave Name/i, name); await fill(f, /No.? of Leaves/i, '1'); await fill(f, /Code/i, code); await fill(f, /Description/i, 'QA dup');
    for (const l of [/Expir/i, /Visible/i, /Gender/i, /Marital/i, /Branch/i]) await choose(f, l).catch(() => {});
    const msg = await clickAndRead(f, /^(Add|Save|Create)$/i);
    const saved = (await tableRows(page)).some((r) => r.includes(name));
    actual(`"${msg || 'none'}"; saved: ${saved ? 'YES' : 'no'}.`);
    if (saved) { failureType('Application defect (to confirm)', `a second leave type with code ${code} was saved`); test.info().annotations.push({ type: 'Created data', description: `Leave type ${name} (duplicate code)` }); }
    expect(saved).toBe(false);
  });

  test('SAN-LP-006 View a type @sanity @org-leave-policy @prod-safe', async ({ page }) => {
    expected('Basic Information shown; Entitlement view shows only "Effective After" (testability gap).');
    await openLP(page);
    const lp = new LeavePolicyPage(page);
    await lp.rows.first().getByRole('button').first().click().catch(async () => lp.rows.first().click());
    const d = dialog(page);
    const text = (await d.innerText().catch(() => '')).replace(/\s+/g, ' ');
    actual(`View: ${text.slice(0, 240)}`);
    await page.keyboard.press('Escape');
    expect(text).toMatch(/Basic|Leave Name|Code/i);
  });

  test('SAN-LP-007 Branch-limited type hidden elsewhere @sanity @org-leave-policy', async ({ page }) => {
    const { name } = readState(S); test.skip(!name, 'Needs the leave type from SAN-LP-002.');
    expected('A type limited to one branch is absent for an employee of another branch.');
    test.skip(true, 'Test data: needs two QA employees in different branches with logins (QA Auto has one branch with employees). Added for later.');
  });
});
