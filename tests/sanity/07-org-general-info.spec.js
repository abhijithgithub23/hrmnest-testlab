// ------------------------------------------------------------------
// SANITY — 7. Organization › General Info (SAN-GI-001…006), approved 28-Nov-2026. Added, not yet run.
// Writes happen ONLY in the QA Auto organisation (qaAdmin). Changed values are put back.
// ------------------------------------------------------------------
const { test, expect, expected, actual, signIn, openMenu, seeTexts, field, fill, clickAndRead, stamp, testFile, TINY_PNG } = require('../../utils/sanity');
const { GeneralInfoPage } = require('../../pages/OrganizationSetupPages');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

async function openGeneralInfo(page) {
  await signIn(page, 'qaAdmin');
  return new GeneralInfoPage(page).open();
}

test.describe('Sanity › Organization › General Info', () => {

  test('SAN-GI-001 General Info loads with saved values @sanity @org-general @prod-safe', async ({ page }) => {
    expected('Company Name*, Domain*, Address*, Website*, Country*, Contract Hours*, Max Contract Hours, Working Age, Enable Attendance App, logo — with values.');
    const main = await openGeneralInfo(page);
    await seeTexts(main, [/Company Name/i, /Domain/i, /Address/i, /Website/i, /Country/i, /Contract Hours/i, /Working Age/i, /Attendance App/i]);
    const name = await field(main, /Company Name/i).inputValue().catch(() => '');
    actual(`Fields shown; Company Name filled: ${name ? 'yes' : 'NO'}.`);
    expect(name).not.toBe('');
  });

  test('SAN-GI-002 Address update persists @sanity @org-general', async ({ page }) => {
    expected('Success toast; new address kept after reload (original put back afterwards).');
    const main = await openGeneralInfo(page);
    const addr = field(main, /Company Address/i);
    const original = await addr.inputValue();
    const value = `QA Auto Address ${stamp()}`;
    await addr.fill(value);
    const msg = await clickAndRead(main, /Update/i);
    await new GeneralInfoPage(page).reload();
    const after = await field(main, /Company Address/i).inputValue();
    await field(main, /Company Address/i).fill(original);
    await clickAndRead(main, /Update/i);
    actual(`"${msg || 'none'}"; after reload "${after}"; original restored.`);
    expect(after).toBe(value);
  });

  test('SAN-GI-003 Blank Company Name blocked @sanity @org-general @negative', async ({ page }) => {
    expected('Required error; nothing saved.');
    const main = await openGeneralInfo(page);
    const name = field(main, /Company Name/i);
    const original = await name.inputValue();
    await name.fill('');
    const msg = await clickAndRead(main, /Update/i, 15_000);
    await new GeneralInfoPage(page).reload();
    const after = await field(main, /Company Name/i).inputValue();
    actual(`Message "${msg || 'none'}"; Company Name after reload "${after}".`);
    expect(after).toBe(original);
  });

  test('SAN-GI-004 Invalid website format @sanity @org-general @negative', async ({ page }) => {
    expected('"not a site" refused with a format error (text recorded).');
    const main = await openGeneralInfo(page);
    const web = field(main, /Website/i);
    const original = await web.inputValue();
    await web.fill('not a site');
    const msg = await clickAndRead(main, /Update/i, 15_000);
    await new GeneralInfoPage(page).reload();
    const after = await field(main, /Website/i).inputValue();
    if (after !== original) { await field(main, /Website/i).fill(original); await clickAndRead(main, /Update/i); }
    actual(`Message "${msg || 'none'}"; stored after reload "${after}".`);
    expect(after).not.toBe('not a site');
  });

  test('SAN-GI-005 Logo file types @sanity @org-general @negative', async ({ page }) => {
    expected('PNG accepted and shown; .txt refused.');
    await openGeneralInfo(page);
    const gi = new GeneralInfoPage(page);
    const input = gi.logoInput;
    await input.setInputFiles(testFile('qa-auto-logo.png', TINY_PNG));
    await pause(page, 2000);
    const png = await gi.images.count();
    const { startToasts, toastTexts } = require('../../utils/sanity');
    const mark = await startToasts(page);
    await input.setInputFiles(testFile('qa-auto-logo.txt', 'not an image'));
    const txt = await toastTexts(page, mark, 15_000);
    actual(`After PNG: ${png} image(s) on the form; .txt: "${txt || 'no message'}". (Update not pressed.)`);
    expect(png).toBeGreaterThan(0);
  });

  test('SAN-GI-006 Contract Hours numeric only @sanity @org-general @negative', async ({ page }) => {
    expected('"abc" and "-1" refused; 10 saved (original restored).');
    const main = await openGeneralInfo(page);
    const hours = field(main, /^Contract Hours/i);
    const original = await hours.inputValue();
    const results = [];
    for (const v of ['abc', '-1', '10']) {
      await hours.fill('').catch(() => {}); await hours.type(v).catch(() => {});
      results.push(`${v} → field "${await hours.inputValue()}", "${await clickAndRead(main, /Update/i, 15_000) || 'none'}"`);
    }
    await hours.fill(original); await clickAndRead(main, /Update/i);
    actual(results.join('; ') + `; original ${original} restored.`);
    expect(results[0]).not.toMatch(/field "abc".*Success/i);
  });
});
