// ------------------------------------------------------------------
// E2E — ATS › ATS Policy and Add ATS Policy (E2E-ATS-021…024).
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md, part "Timesheets and ATS"
// (approved 29-Nov-2026). Reference: UserManual/Manual/C08_Recruitment_ATS.md (ATS-P-02, ATS-P-02-M1).
// Added, not yet run.
//
// QA Auto organisation only (qaAdmin). "Enable Email for auto upload of applicants from mail" is
// NEVER clicked — only its state is read (tester's standing rule). Adding a policy row is an
// organisation-wide ATS setting and runs only with the tester's yes.
// ------------------------------------------------------------------
const {
  test, expect, expected, actual, signIn, openMenu, tableHeaders, tableRows,
  needsYes, fill, choose, clickAndRead,
} = require('../../utils/sanity');
const { AtsPolicyPage, JobsPage, AddJobForm } = require('../../pages/AtsPages');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const POLICY = '/app/ATS/atspolicy';
const JOBS = '/app/ATS/jobs';

const text = async (loc) => ((await loc.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();

async function open(page, item = 'ATS Policy', url = POLICY, { login = true } = {}) {
  if (login) await signIn(page, 'qaAdmin');
  await openMenu(page, 'ATS', item, url);
  await pause(page, 2500);
}

test.describe('E2E › ATS › ATS Policy', () => {
  test.slow();

  test('E2E-ATS-021 ATS Policy page (look only; the email toggle is never touched) @e2e @ats @prod-safe', async ({ page }) => {
    expected('Help "Manage applicant tracking policies and configure hiring pipeline stages"; the mail auto-upload toggle is visible (on/off recorded only); Add ATS Policy; columns Job Type and Series Format, e.g. "Full Time" / "-00-" (ATS-BR-012); row controls recorded (OI-531); on Production whether the page exists is recorded (OI-521).');
    // 1. ATS › ATS Policy
    const policy = new AtsPolicyPage(page);
    await open(page);
    // 2. ⓘ
    await policy.helpIcon.hover().catch(() => {});
    const help = await policy.helpText.count();
    // 3. Toggle state, read only
    const toggle = await policy.mailToggleState();
    // 4. Table and row controls
    const add = await policy.addPolicyButtons.count();
    const h = (await tableHeaders(page)).join(' | ');
    const rows = await tableRows(page);
    const controls = await policy.firstRowControls.count().catch(() => 0);
    actual(`URL ${page.url()}; help ${help}; mail toggle visible ${toggle.visible}, state ${toggle.state} (not clicked); Add ATS Policy ${add}; columns ${h}; rows ${rows.join(' || ')}; controls in first row ${controls} (OI-531).`);
    expect(help).toBeGreaterThan(0);
    expect(toggle.visible).toBe(true);
    expect(add).toBeGreaterThan(0);
    expect(h).toMatch(/Job Type/i);
    expect(h).toMatch(/Series Format/i);
    expect(rows.length).toBeGreaterThan(0);
  });

  test('E2E-ATS-022 Add ATS Policy modal, Result preview and Cancel @e2e @ats @prod-safe', async ({ page }) => {
    expected('Fields Job Type* (type and options recorded, OI-531), Prefix, Format*, Suffix, Result (read-only), Cancel / Add; Result previews the series (e.g. "QA000T") and updates while typing; Cancel saves nothing.');
    const policy = new AtsPolicyPage(page);
    await open(page);
    const before = await tableRows(page);
    // 1. Add ATS Policy
    const d = await policy.openAddPolicy();
    // 2. Fields
    const t = await text(d);
    const typeOptions = await (async () => {
      await policy.modalJobTypeOpener.click().catch(() => {});
      await page.waitForTimeout(800);
      const o = await page.locator('[cmdk-item], [role=option]').allInnerTexts();
      await page.keyboard.press('Escape').catch(() => {});
      return o.map((x) => x.trim());
    })();
    // 3. Prefix QA, Format 000, Suffix T (Result read after each)
    const result = () => policy.resultValue();
    await fill(d, /Prefix/i, 'QA');
    const r1 = await result();
    await fill(d, /Format/i, '000');
    const r2 = await result();
    await fill(d, /Suffix/i, 'T');
    const r3 = await result();
    const resultReadOnly = await policy.modalResult.evaluate((e) => e.disabled || e.readOnly).catch(() => null);
    // 4. Cancel
    await policy.modalCancel.click();
    await pause(page, 2000);
    const after = await tableRows(page);
    actual(`Modal: ${t.slice(0, 250)}; Job Type options ${typeOptions.join(', ') || 'free text / none'} (OI-531); Result "${r1}" → "${r2}" → "${r3}" (read-only ${resultReadOnly}); rows ${before.length} → ${after.length}.`);
    for (const l of [/Job Type\s*\*/i, /Prefix/i, /Format\s*\*/i, /Suffix/i, /Result/i, /Cancel/i, /Add/i]) expect(t).toMatch(l);
    expect(r3).toBe('QA000T');
    expect(r2).not.toBe(r3);
    expect(resultReadOnly).toBe(true);
    expect(after.length).toBe(before.length);
  });

  test('E2E-ATS-023 Required Job Type and Format @e2e @ats @negative @prod-safe', async ({ page }) => {
    expected('Blank, Job-Type-only and Format-only are all refused (disabled button or message recorded, OI-531; ATS-VR-004); no row added.');
    const policy = new AtsPolicyPage(page);
    await open(page);
    const before = await tableRows(page);
    const results = [];
    for (const [label, type, format] of [['blank', false, false], ['Job Type only', true, false], ['Format only', false, true]]) {
      const d = await policy.openAddPolicy();
      if (type) await choose(d, /Job Type/i).catch(() => fill(d, /Job Type/i, 'QA Auto Type'));
      if (format) await fill(d, /Format/i, '00');
      const addBtn = policy.modalAdd;
      const disabled = await addBtn.isDisabled().catch(() => false);
      const msg = disabled ? 'button disabled' : await clickAndRead(d, /^Add$/i, 8000);
      results.push(`${label}: "${msg || 'none'}"`);
      if (await d.isVisible().catch(() => false)) await policy.modalCancel.click().catch(() => page.keyboard.press('Escape'));
      await pause(page, 1000);
    }
    const after = await tableRows(page);
    actual(`${results.join('; ')} (OI-531); rows ${before.length} → ${after.length}.`);
    for (const r of results) expect(r).not.toMatch(/Success/i);
    expect(after.length).toBe(before.length);
  });

  test('E2E-ATS-024 New series row drives ATS Job Type and the Job ID @e2e @ats', async ({ page }) => {
    needsYes('E2E-ATS-024', 'organisation-wide ATS setting: adds the "Part Time" / "QAPT-00" series to the QA Auto organisation');
    expected('Row "Part Time" / "QAPT-00" listed (message recorded, OI-531); ATS Job Type now offers Part Time (DEP-391); the Job ID popup proposes "QAPT-01" (ATS-BR-001, DEP-390).');
    const policy = new AtsPolicyPage(page);
    await open(page);
    const existing = (await tableRows(page)).some((r) => /Part Time/i.test(r));
    test.skip(existing, 'Precondition: "Part Time" is already in the ATS Policy of the QA Auto organisation.');
    // 1. Add ATS Policy: Part Time, QAPT-, 00
    const d = await policy.openAddPolicy();
    await choose(d, /Job Type/i, 'Part Time').catch(() => fill(d, /Job Type/i, 'Part Time'));
    await fill(d, /Prefix/i, 'QAPT-');
    await fill(d, /Format/i, '00');
    const msg = await clickAndRead(d, /^Add$/i, 20_000);
    const row = (await tableRows(page)).find((r) => /Part Time/i.test(r)) || '';
    if (row) test.info().annotations.push({ type: 'Created data', description: 'ATS Policy series Part Time / QAPT-00 (QA Auto organisation)' });
    // 2. Jobs › Add Job › ATS Job Type
    const jobForm = new AddJobForm(page);
    await open(page, 'Jobs', JOBS, { login: false });
    await new JobsPage(page).openAddJob(2500);
    await jobForm.atsJobTypeOpener.click().catch(() => {});
    await page.waitForTimeout(800);
    const types = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).map((x) => x.trim());
    // 3. Part Time → popup
    await page.locator('[cmdk-item], [role=option]').filter({ hasText: /^\s*Part Time\s*$/ }).first().click().catch(() => {});
    const popup = await text(jobForm.jobIdPopup);
    await page.keyboard.press('Escape');
    await jobForm.cancelButton.click().catch(() => {});
    actual(`Add "${msg || 'none'}" (OI-531); row "${row}"; ATS Job Type options ${types.join(', ')}; popup "${popup}".`);
    expect(row).toMatch(/QAPT-00/);
    expect(types).toContain('Part Time');
    expect(popup).toMatch(/QAPT-01/);
  });
});
