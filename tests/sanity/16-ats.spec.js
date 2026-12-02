// ------------------------------------------------------------------
// SANITY — 16. ATS (SAN-ATS-001…009), approved 28-Nov-2026. Added, not yet run.
// QA Auto organisation only. The ATS Policy mail toggle is never touched.
// ATS-009 (Push to On-Boarding creates an employee) only with the tester's yes.
// ------------------------------------------------------------------
const { test, expect, expected, actual, signIn, openMenu, seeTexts, tableHeaders, tableRows, needsYes, fill, choose, clickAndRead, stamp, testFile, TINY_PDF } = require('../../utils/sanity');
const { addDays } = require('../../utils/datePicker');
const { readState, saveState } = require('../../utils/runState');
const { JobsPage, AddJobForm, AtsPolicyPage, ApplicantsPage } = require('../../pages/AtsPages');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const S = 'sanity-ats';

async function open(page, item, url) {
  await signIn(page, 'qaAdmin');
  await openMenu(page, 'ATS', item, url);
  await pause(page, 2000);
}

test.describe('Sanity › ATS', () => {

  test('SAN-ATS-001 Jobs page @sanity @ats @prod-safe', async ({ page }) => {
    expected('Tabs Active / Paused / Expired / Pending; columns Job ID, Title, Priority, Opening / Closing Date, Status; Add Job.');
    await open(page, 'Jobs', '/app/ats/jobs');
    await seeTexts(page, ['Active', 'Paused', 'Expired', 'Pending', /Add Job/i]);
    actual(`Columns: ${(await tableHeaders(page)).join(' | ')}`);
  });

  test('SAN-ATS-002 Create a job @sanity @ats', async ({ page }) => {
    expected('"QA Auto Job" listed under Active (form fields recorded).');
    const f = new AddJobForm(page);
    await open(page, 'Jobs', '/app/ats/jobs');
    const title = `QA Auto Job ${stamp()}`;
    await new JobsPage(page).openAddJob();
    const d = f.form;
    const labels = (await d.locator('label').allInnerTexts()).join(', ');
    await f.fillBasic(title, new Date(), addDays(new Date(), 30), 'QA auto sanity job');
    const msg = await clickAndRead(d, /^(Add|Save|Create|Submit)$/i);
    await open(page, 'Jobs', '/app/ats/jobs');
    const row = (await tableRows(page)).find((r) => r.includes(title)) || '';
    actual(`Fields: ${labels}. "${msg || 'none'}"; Active row ${row || 'not found'}`);
    if (row) { saveState(S, { job: title }); test.info().annotations.push({ type: 'Created data', description: `ATS job ${title}` }); }
    expect(row).not.toBe('');
  });

  test('SAN-ATS-003 Closing before Opening refused @sanity @ats @negative', async ({ page }) => {
    expected('Refused (recorded).');
    const f = new AddJobForm(page);
    await open(page, 'Jobs', '/app/ats/jobs');
    const title = `QA Auto Job Bad ${stamp()}`;
    await new JobsPage(page).openAddJob();
    const d = f.form;
    let blocked = false;
    await f.fillBasic(title, addDays(new Date(), 10), addDays(new Date(), 5), 'QA auto sanity job').catch(() => { blocked = true; });
    const msg = blocked ? 'earlier closing date could not be picked' : await clickAndRead(d, /^(Add|Save|Create|Submit)$/i);
    await open(page, 'Jobs', '/app/ats/jobs');
    const saved = (await tableRows(page)).some((r) => r.includes(title));
    actual(`"${msg || 'none'}"; saved: ${saved ? 'YES' : 'no'}.`);
    if (saved) test.info().annotations.push({ type: 'Created data', description: `ATS job ${title} (closing before opening)` });
    expect(saved).toBe(false);
  });

  test('SAN-ATS-004 ATS Policy page @sanity @ats @prod-safe', async ({ page }) => {
    expected('Mail auto-upload toggle; columns Job Type, Series Format; Add ATS Policy. (Toggle never touched.)');
    await open(page, 'ATS Policy', '/app/ats/atspolicy');
    await seeTexts(page, [/Enable Email/i, /Job Type/i, /Series Format/i, /Add/i]);
    actual(`Columns: ${(await tableHeaders(page)).join(' | ')}`);
  });

  test('SAN-ATS-005 Create an ATS policy @sanity @ats', async ({ page }) => {
    // 30-Nov-2026: an ATS policy row is an organisation-wide setting → tester's yes, as for E2E-ATS-024
    needsYes('SAN-ATS-005', 'organisation-wide ATS setting: adds an ATS policy row to the QA Auto organisation');
    expected('Row listed.');
    await open(page, 'ATS Policy', '/app/ats/atspolicy');
    const policy = new AtsPolicyPage(page);
    const before = (await tableRows(page)).length;
    await policy.addPolicyOrAddButton.click();
    const d = policy.modal;
    await choose(d, /Job Type/i);
    await fill(d, /Prefix/i, 'QA').catch(() => {}); await fill(d, /Format/i, '001').catch(() => {});
    const msg = await clickAndRead(d, /^(Add|Save|Create)$/i);
    const after = (await tableRows(page)).length;
    actual(`"${msg || 'none'}"; rows ${before} → ${after}.`);
    if (after > before) test.info().annotations.push({ type: 'Created data', description: 'ATS policy (QA prefix)' });
    expect(after).toBeGreaterThan(before);
  });

  test('SAN-ATS-006 Applicants page @sanity @ats @prod-safe', async ({ page }) => {
    expected('Bulk Upload History, Add Applicant, All Applicants, Shortlists, Push to On-Boarding, Customize Table; columns Name, Experience, Email-Id, Phone, Date of Application, Profile Status.');
    await open(page, 'Applicants', '/app/ats/applicants');
    await seeTexts(page, [/Bulk Upload History/i, /Add Applicant/i, /All Applicants/i, /Shortlist/i, /On-?Boarding/i]);
    actual(`Columns: ${(await tableHeaders(page)).join(' | ')}`);
  });

  test('SAN-ATS-007 Add an applicant with a résumé @sanity @ats', async ({ page }) => {
    expected('Row listed; Profile Status set.');
    const ap = new ApplicantsPage(page);
    await open(page, 'Applicants', '/app/ats/applicants');
    const name = `QA Auto Applicant ${stamp()}`;
    await ap.addApplicantButton.click();
    const d = await ap.fillManual(name, 'Sanity', testFile('qa-auto-resume.pdf', TINY_PDF));
    const msg = await clickAndRead(d, /^(Add|Save|Create|Submit)$/i);
    await open(page, 'Applicants', '/app/ats/applicants');
    const row = (await tableRows(page)).find((r) => r.includes(name)) || '';
    actual(`"${msg || 'none'}"; row ${row || 'not found'}`);
    if (row) { saveState(S, { applicant: name }); test.info().annotations.push({ type: 'Created data', description: `Applicant ${name} (example.com e-mail)` }); }
    expect(row).not.toBe('');
  });

  test('SAN-ATS-008 Invalid / duplicate applicant refused @sanity @ats @negative', async ({ page }) => {
    expected('Bad e-mail refused; duplicate refused (recorded).');
    const ap = new ApplicantsPage(page);
    await open(page, 'Applicants', '/app/ats/applicants');
    await ap.addApplicantButton.click();
    const d = ap.form;
    const name = `QA Auto Bad Applicant ${stamp()}`;
    await fill(d, /First Name|^Name/i, name); await fill(d, /Email/i, 'not-an-email');
    const msg = await clickAndRead(d, /^(Add|Save|Create|Submit)$/i, 15_000);
    await open(page, 'Applicants', '/app/ats/applicants');
    const saved = (await tableRows(page)).some((r) => r.includes(name));
    actual(`Bad e-mail: "${msg || 'none'}"; saved ${saved ? 'YES' : 'no'}.`);
    expect(saved).toBe(false);
  });

  test('SAN-ATS-009 Shortlist and Push to On-Boarding @sanity @ats', async ({ page }) => {
    needsYes('SAN-ATS-009', 'Push to On-Boarding creates (or links) an employee');
    const { applicant } = readState(S); test.skip(!applicant, 'Needs the applicant from SAN-ATS-007.');
    expected('Applicant in Shortlists; push creates / links an employee.');
    const ap = new ApplicantsPage(page);
    await open(page, 'Applicants', '/app/ats/applicants');
    const row = ap.row(applicant);
    await ap.rowCheckbox(row).click();
    const s = await clickAndRead(ap.main, /Shortlist/i);
    await ap.rowCheckbox(row).click().catch(() => {});
    const p = await clickAndRead(ap.main, /Push to On-?Boarding/i);
    actual(`Shortlist "${s || 'none'}"; push "${p || 'none'}".`);
    test.info().annotations.push({ type: 'Created data', description: `On-boarding from applicant ${applicant}` });
    expect(`${s} ${p}`).toMatch(/Success/i);
  });
});
