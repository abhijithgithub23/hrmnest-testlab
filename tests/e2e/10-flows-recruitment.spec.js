// ------------------------------------------------------------------
// E2E — Business flows › Recruitment (E2E-FLOW-027), approved 29-Nov-2026.
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md › "Part: End-to-end business
// flows across modules" › Recruitment. Added, not run.
// QA Auto organisation only (qaAdmin). Jobs / applicants use "QA Auto …" names and example.com
// e-mails; the ATS Policy mail auto-upload toggle is never touched. Push to On-Boarding creates an
// employee (welcome mail) → needs the tester's yes.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, needsYes, startToasts, toastTexts, tableRows, dialog, stamp, testFile, fill, choose, clickAndRead } = require('../../utils/sanity');
const { pickDate, addDays } = require('../../utils/datePicker');
const F = require('./10-flows-helpers');

const form = (page) => dialog(page).or(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))')).first();

/** Options of a drop-down under a label inside a form (closed again). */
async function optionsOf(page, d, label) {
  await d.getByText(label).first().locator('xpath=following::*[@role="combobox"][1]').click().catch(() => {});
  await page.waitForTimeout(800);
  const o = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).map((t) => t.trim());
  await page.keyboard.press('Escape');
  return o;
}

test.describe('E2E › Business flows › Recruitment', () => {
  test.slow();

  test('E2E-FLOW-027 ATS end to end: ATS Policy series → Job → rounds → applicant → shortlist → Push to On-Boarding → employee → ATS report @e2e @flows', async ({ page }) => {
    needsYes('E2E-FLOW-027', 'creates an employee from an applicant (welcome mail)');
    F.longFlow(60);
    expected('H1 series saved. H2 Job ID = next number in the series; Company Location = Organization branches; Recruiter etc. = employees; "Job Added Successfully". H3 default rounds 01 Applicants, 02 Shortlist, 03 Push to On-Boarding (Interviewer = Recruiter); new round appended last. H4 Applying For = active jobs only; "The PDF is being evaluated" / "Valid Email Not Found". H5 applicant reaches Push to On-Boarding. H6 employee record created / linked with org masters and ID series (carried fields Unverified, OI-525 — record each field); licence +1 once enabled. H7 ATS report shows job and applicant; Recruiter reaches ATS pages, Employee does not.');
    const interviewer = F.needData('E2E_QA_EMPLOYEE_NAME', 'a QA Auto employee to act as Recruiter / Hiring Manager / Interviewer');
    await signIn(page, 'qaAdmin');
    const s = stamp();
    const bill0 = await F.billingOverview(page);

    // 1. ATS Policy: ATS Job Type "QA Auto Contract" series QJ-001
    await openMenu(page, 'ATS', 'ATS Policy', '/app/ats/atspolicy');
    await page.getByRole('button', { name: /Add|Create/i }).first().click();
    let d = form(page);
    await fill(d, /Job Type|Name/i, `QA Auto Contract ${s}`);
    await fill(d, /Prefix/i, 'QJ').catch(() => {});
    await fill(d, /Format|Number/i, '001').catch(() => {});
    const pol = await clickAndRead(d, /^(Add|Save|Create|Submit)$/i);
    test.info().annotations.push({ type: 'Created data', description: `ATS Policy "QA Auto Contract ${s}" (QJ-001)` });
    F.handOver(1, `"${pol}"`);
    expect(pol).toMatch(/Success/i);

    // 2. Jobs › Add Job: proposed ID, options, save
    await openMenu(page, 'Organization', 'Branch', '/app/organization/branches');
    const branches = (await tableRows(page)).map((r) => r.split(/\s{2,}|\t/)[0]);
    await openMenu(page, 'ATS', 'Jobs', '/app/ats/jobs');
    await page.getByRole('button', { name: /Add Job/i }).first().click();
    d = form(page);
    await choose(d, /ATS Job Type|Job Type/i, `QA Auto Contract ${s}`).catch(() => {});
    const jobId = await d.getByText(/Job ID/i).first().locator('xpath=following::input[1]').inputValue().catch(() => '');
    const locations = await optionsOf(page, d, /Company Location|Location/i);
    const recruiters = await optionsOf(page, d, /Recruiter/i);
    const title = `QA Auto Tester Job ${s}`;
    await fill(d, /Title|Job Title/i, title);
    await pickDate(page, d.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).nth(0), new Date()).catch(() => {});
    await pickDate(page, d.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).nth(1), addDays(new Date(), 30)).catch(() => {});
    for (const l of [/Company Location|Location/i, /Department/i, /Qualification/i, /Priority/i]) await choose(d, l).catch(() => {});
    await choose(d, /Recruiter/i, interviewer).catch(() => {});
    await choose(d, /Hiring Manager/i, interviewer).catch(() => {});
    await fill(d, /Description/i, 'QA Auto flow job').catch(() => {});
    await fill(d, /Openings|Vacanc/i, '1').catch(() => {});
    const job = await clickAndRead(d, /^(Add|Save|Create|Submit)$/i);
    test.info().annotations.push({ type: 'Created data', description: `ATS job "${title}"` });
    F.handOver(2, `Job ID "${jobId}"; locations ${locations.join(', ')}; recruiters ${recruiters.length}; "${job}"`);
    expect(jobId.replace(/-/g, '')).toMatch(/^QJ0*\d+$/i);
    for (const l of locations) expect(branches.join(' | ')).toContain(l);
    expect(recruiters).toContain(interviewer);
    expect(job).toMatch(/Job Added Successfully/i);

    // 3. Rounds: defaults, add one
    await page.locator('tbody tr').filter({ hasText: title }).first().click();
    await page.getByText(/Rounds/i).first().click().catch(() => {});
    const rounds0 = await F.mainText(page);
    await page.getByRole('button', { name: /Add Round/i }).first().click().catch(() => {});
    await fill(form(page), /Round Name|Name/i, 'QA Auto Tech').catch(() => {});
    await clickAndRead(form(page), /^(Add|Save)$/i).catch(() => '');
    const rounds1 = await F.mainText(page);
    F.handOver(3, `rounds: ${rounds1.slice(0, 250)}`);
    expect(rounds0).toMatch(/Applicants[\s\S]*Shortlist[\s\S]*Push to On-?Boarding/i);
    expect(rounds1.lastIndexOf('QA Auto Tech')).toBeGreaterThan(rounds1.lastIndexOf('Push to On'));

    // 4. Applicants › Add Applicant (résumé PDF without e-mail first)
    await openMenu(page, 'ATS', 'Applicants', '/app/ats/applicants');
    await page.getByRole('button', { name: /Add Applicant/i }).first().click();
    d = form(page);
    const applyingFor = await optionsOf(page, d, /Applying For/i);
    const mark = await startToasts(page);
    await d.locator('input[type=file]').first().setInputFiles(testFile('qa-auto-resume.pdf', require('../../utils/sanity').TINY_PDF)).catch(() => {});
    const parse = await toastTexts(page, mark, 30_000);
    await fill(d, /First Name|^Name/i, `QA Auto Applicant ${s}`);
    await fill(d, /Email/i, `qa.auto.applicant.${s.toLowerCase()}@example.com`);
    await fill(d, /Phone|Mobile/i, '9876500000').catch(() => {});
    await choose(d, /Applying For/i, title).catch(() => {});
    await choose(d, /Referral/i, interviewer).catch(() => {});
    const app = await clickAndRead(d, /^(Add|Save|Submit)$/i);
    test.info().annotations.push({ type: 'Created data', description: `Applicant "QA Auto Applicant ${s}" (example.com)` });
    F.handOver(4, `Applying For ${applyingFor.join(', ')}; résumé "${parse}"; add "${app}"`);
    expect(applyingFor).toContain(title);
    expect(parse).toMatch(/The PDF is being evaluated|Valid Email Not Found/i);

    // 5. Shortlist → Interviewer → Push to On-Boarding
    const appRow = page.locator('tbody tr').filter({ hasText: `QA Auto Applicant ${s}` }).first();
    await appRow.getByRole('combobox').first().click().catch(() => appRow.click());
    await page.locator('[cmdk-item], [role=option], [role=menuitem]').filter({ hasText: /Shortlist/i }).first().click().catch(() => {});
    await page.getByRole('button', { name: /^(Yes|Confirm|Save|Update)$/ }).last().click().catch(() => {});
    await page.getByText('Shortlists', { exact: true }).first().click().catch(() => {});
    await page.locator('tbody tr').filter({ hasText: `QA Auto Applicant ${s}` }).first().click().catch(() => {});
    await choose(form(page), /Interviewer/i, interviewer).catch(() => {});
    await page.getByRole('button', { name: /Push to On-?Boarding/i }).first().click().catch(() => {});
    const m5 = await startToasts(page);
    await page.getByRole('button', { name: /^(Yes|Confirm|Push)$/ }).last().click().catch(() => {});
    const pushed = await toastTexts(page, m5, 30_000);
    await page.getByText('Push to On-Boarding', { exact: true }).first().click().catch(() => {});
    const inPush = (await tableRows(page)).some((r) => r.includes(`QA Auto Applicant ${s}`));
    F.handOver(5, `push "${pushed}"; listed in Push to On-Boarding ${inPush}`);
    expect(inPush).toBe(true);

    // 6. Employee › Active / Add Employee; Billing
    const emp = await F.employeeNames(page, `Applicant ${s}`);
    const bill6 = await F.billingOverview(page);
    F.handOver(6, `employee records ${emp.join(', ') || 'none'} (carried fields Unverified, OI-525 — record each); licences ${bill0.licences} → ${bill6.licences}`);
    expect(emp.length).toBeGreaterThan(0);
    expect(bill6.licences).toBe(bill0.licences + 1);

    // 7. ATS Report; Recruiter-only role and Employee role
    const rep = await F.reportText(page, 'ATS Report', '/app/reports/atsreport');
    await F.signInWith(page, 'E2E_RECRUITER', 'Recruiter-only role holder (QA Auto)');
    const recr = await F.visit(page, '/app/ats/jobs');
    await F.signInWith(page, 'E2E_QA_EMPLOYEE', 'QA Auto employee with the Employee role only');
    const empV = await F.visit(page, '/app/ats/jobs');
    F.handOver(7, `report lists job ${rep.includes(title)}, applicant ${rep.includes(`QA Auto Applicant ${s}`)}; Recruiter blocked ${recr.blocked}; Employee blocked ${empV.blocked}`);
    expect(rep).toContain(title);
    expect(recr.blocked).toBe(false);
    expect(empV.blocked).toBe(true);
  });
});
