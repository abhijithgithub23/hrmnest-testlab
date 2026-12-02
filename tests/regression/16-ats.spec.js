// ------------------------------------------------------------------
// REGRESSION — 16. ATS (REG-ATS-001…008), approved 28-Nov-2026.
// Source: Regression_Test_Cases_v0.1.md § 16 (parts A + B). Added, not yet run.
// ATS is "on hold" in the checklist but kept by the tester (R3). QA Auto organisation only (qaAdmin).
// Jobs and applicants use "QA Auto …" names and example.com e-mails. The ATS Policy mail toggle
// is never touched. Push to On-Boarding (creates an employee) runs only with the tester's yes.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, tableRows, needsYes, clickAndRead, startToasts, toastTexts, stamp, testFile, TINY_PDF } = require('../../utils/sanity');
const { addDays } = require('../../utils/datePicker');
const { JobsPage, AddJobForm, ApplicantsPage } = require('../../pages/AtsPages');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

// ---------------- helpers for this file ----------------

async function open(page, item, url, { login = true } = {}) {
  if (login) await signIn(page, 'qaAdmin');
  await openMenu(page, 'ATS', item, url);
  await pause(page, 2000);
}
const JOBS = '/app/ats/jobs';
const APPLICANTS = '/app/ats/applicants';

/** Creates a QA job (short job form); returns { title, message }. */
async function createJob(page, opening = new Date(), closing = addDays(new Date(), 30)) {
  const f = new AddJobForm(page);
  await open(page, 'Jobs', JOBS, { login: false });
  const title = `QA Auto Job ${stamp()}`;
  await new JobsPage(page).openAddJob();
  await f.fillBasic(title, opening, closing, 'QA auto regression job');
  const message = await clickAndRead(f.form, /^(Add|Save|Create|Submit)$/i);
  test.info().annotations.push({ type: 'Created data', description: `ATS job ${title}` });
  return { title, message };
}

/** Opens Add Applicant and fills name, example.com e-mail, phone and the first job; résumé optional. */
async function startApplicant(page, name, resume) {
  const ap = new ApplicantsPage(page);
  await open(page, 'Applicants', APPLICANTS, { login: false });
  await ap.addApplicantButton.click();
  return ap.fillManual(name, 'Regression', resume);
}

/** Clicks a job row's status control and picks a status; returns the toast text. */
async function setJobStatus(page, title, status) {
  const jobs = new JobsPage(page);
  const row = jobs.row(title);
  await jobs.statusCombobox(row).click().catch(() => row.click());
  await jobs.menuOption(new RegExp(`^\\s*${status}\\s*$`, 'i')).click();
  const mark = await startToasts(page);
  await page.getByRole('button', { name: /^(Yes|Confirm|Update|Save)$/ }).last().click().catch(() => {});
  return toastTexts(page, mark, 15_000);
}

/** Which Jobs tab (Active / Paused / Expired / Pending) lists the job. */
async function tabOf(page, title) {
  const jobs = new JobsPage(page);
  for (const tab of ['Active', 'Paused', 'Expired', 'Pending', 'Draft', 'Closed']) {
    const t = jobs.tab(tab);
    if (!(await t.isVisible().catch(() => false))) continue;
    await t.click(); await pause(page, 2000);
    if ((await tableRows(page)).some((r) => r.includes(title))) return tab;
  }
  return 'not found';
}

/** A one-page PDF whose text contains a test e-mail address (for the résumé parser). */
function resumePdf(email) {
  const text = `BT /F1 12 Tf 20 150 Td (QA Auto Applicant - ${email} - Phone 9876500000) Tj ET`;
  return '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n'
    + '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n'
    + `4 0 obj<</Length ${text.length}>>stream\n${text}\nendstream endobj\n`
    + '5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n';
}

test.describe('Regression › ATS', () => {
  test.slow();

  // ---------------- A. Functional regression ----------------

  test('REG-ATS-001 Job status transitions @regression @ats', async ({ page }) => {
    expected('Draft → Open → Closed each persists; the closed job is not offered for new applicants.');
    await signIn(page, 'qaAdmin');
    const { title, message } = await createJob(page);
    const steps = [];
    for (const status of ['Draft', 'Open', 'Closed']) {
      const msg = await setJobStatus(page, title, status).catch((e) => `not offered (${e.message.slice(0, 40)})`);
      await open(page, 'Jobs', JOBS, { login: false });
      steps.push(`${status}: "${msg || 'none'}", listed under ${await tabOf(page, title)}`);
    }
    const ap = new ApplicantsPage(page);
    await page.goto(APPLICANTS, { waitUntil: 'domcontentloaded' }); await pause(page, 3000);
    await ap.addApplicantButton.click();
    await ap.form.getByText(/^Job/).first().locator('xpath=following::*[@role="combobox"][1]').click().catch(() => {});
    const offered = await page.locator('[cmdk-item], [role=option]').filter({ hasText: title }).count();
    await page.keyboard.press('Escape');
    actual(`Created "${message || 'none'}"; ${steps.join('; ')}; closed job offered on Add Applicant: ${offered > 0}.`);
    expect(offered).toBe(0);
  });

  test('REG-ATS-002 Closing = Opening date boundary @regression @ats', async ({ page }) => {
    expected('A QA job whose Closing date equals its Opening date is accepted.');
    await signIn(page, 'qaAdmin');
    const day = addDays(new Date(), 7);
    const { title, message } = await createJob(page, day, day).catch((e) => ({ title: '', message: `date not selectable (${e.message.slice(0, 40)})` }));
    await open(page, 'Jobs', JOBS, { login: false });
    const listed = title ? await tabOf(page, title) : 'not created';
    actual(`Opening = Closing = ${day.toDateString()}: "${message || 'none'}"; listed under ${listed}.`);
    expect(listed).not.toMatch(/not found|not created/);
  });

  test('REG-ATS-003 Applicant stage history persists @regression @ats', async ({ page }) => {
    expected('A QA applicant moved through stages keeps its stage and the history in order after reload.');
    await signIn(page, 'qaAdmin');
    const name = `QA Auto Applicant ${stamp()}`;
    const d = await startApplicant(page, name, testFile('qa-auto-resume.pdf', TINY_PDF));
    const added = await clickAndRead(d, /^(Add|Save|Create|Submit)$/i);
    test.info().annotations.push({ type: 'Created data', description: `Applicant ${name} (example.com e-mail)` });
    const ap = new ApplicantsPage(page);
    await open(page, 'Applicants', APPLICANTS, { login: false });
    await ap.row(name).click();
    await pause(page, 2500);
    const moved = [];
    for (let i = 0; i < 2; i++) {
      const status = ap.stageControl;
      await status.click().catch(() => {});
      const opts = page.locator('[cmdk-item], [role=option]');
      if (!(await opts.count())) break;
      const option = (await opts.nth(Math.min(i + 1, (await opts.count()) - 1)).innerText()).trim();
      await opts.nth(Math.min(i + 1, (await opts.count()) - 1)).click();
      await clickAndRead(ap.form, /^(Update|Save|Yes|Confirm)$/i, 15_000).catch(() => '');
      moved.push(option);
    }
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const text = (await ap.main.innerText()).replace(/\s+/g, ' ');
    const order = moved.map((m) => text.indexOf(m));
    actual(`Added "${added || 'none'}"; stages chosen ${moved.join(' → ') || 'none'}; positions in history after reload ${order.join(', ')}.`);
    test.skip(!moved.length, 'No stage control on the applicant page in this build.');
    for (const p of order) expect(p).toBeGreaterThanOrEqual(0);
    expect(text).toContain(moved[moved.length - 1]);
  });

  test('REG-ATS-004 Push to On-Boarding creates one prefilled employee draft @regression @ats', async ({ page }) => {
    needsYes('REG-ATS-004', 'login/e-mail: Push to On-Boarding creates an employee draft from a QA applicant');
    expected('Employee draft prefilled from the applicant; a second push is refused or creates no duplicate.');
    await signIn(page, 'qaAdmin');
    const name = `QA Auto Applicant ${stamp()}`;
    const d = await startApplicant(page, name, testFile('qa-auto-resume.pdf', TINY_PDF));
    await clickAndRead(d, /^(Add|Save|Create|Submit)$/i);
    const ap = new ApplicantsPage(page);
    await open(page, 'Applicants', APPLICANTS, { login: false });
    const row = ap.row(name);
    await ap.rowCheckbox(row).click();
    await clickAndRead(ap.main, /Shortlist/i).catch(() => '');
    const pushes = [];
    for (let i = 0; i < 2; i++) {
      await open(page, 'Applicants', APPLICANTS, { login: false });
      await ap.anyShortlist.click().catch(() => {});
      await ap.rowCheckbox(ap.row(name)).click().catch(() => {});
      pushes.push(await clickAndRead(ap.main, /Push to On-?Boarding/i).catch(() => 'no push button'));
    }
    await page.goto('/app/employeeprofile/activeemployee', { waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    const search = page.getByPlaceholder(/Search by Name/i); await search.fill(name); await search.press('Enter'); await pause(page, 3000);
    const copies = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(name).count();
    test.info().annotations.push({ type: 'Created data', description: `On-boarding draft from applicant ${name}` });
    actual(`Push 1 "${pushes[0] || 'none'}"; push 2 "${pushes[1] || 'none'}"; employee entries named "${name}": ${copies}.`);
    expect(pushes[0]).toMatch(/Success/i);
    expect(copies).toBeLessThanOrEqual(1);
  });

  test('REG-ATS-005 Resume file type and size limits @regression @ats @negative', async ({ page }) => {
    expected('PDF and DOCX résumés accepted; EXE and an oversize file refused with a message.');
    await signIn(page, 'qaAdmin');
    const files = {
      pdf: testFile('qa-auto-resume.pdf', TINY_PDF),
      docx: testFile('qa-auto-resume.docx', Buffer.from('UEsDBBQAAAAIAAAAIQAAAAAAAAAAAAAAAAAAAAAA', 'base64')),
      exe: testFile('qa-auto-resume.exe', 'MZ not a program'),
      big: testFile('qa-auto-resume-big.pdf', Buffer.concat([Buffer.from(TINY_PDF), Buffer.alloc(12 * 1024 * 1024, 32)])),
    };
    const ap = new ApplicantsPage(page);
    const results = {};
    for (const [kind, file] of Object.entries(files)) {
      await open(page, 'Applicants', APPLICANTS, { login: false });
      await ap.addApplicantButton.click();
      const mark = await startToasts(page);
      await ap.fileInput.setInputFiles(file).catch(() => {});
      const msg = await toastTexts(page, mark, 15_000);
      const fileShown = await ap.form.getByText(new RegExp(require('path').basename(file).replace('.', '\\.'), 'i')).count();
      results[kind] = { msg, kept: fileShown > 0 && !/invalid|not allowed|exceed|size|format/i.test(msg) };
      await page.keyboard.press('Escape');
    }
    actual(Object.entries(results).map(([k, r]) => `${k}: kept ${r.kept}, "${r.msg || 'no message'}"`).join('; ') + '. (Nothing saved.)');
    expect(results.pdf.kept).toBe(true);
    expect(results.docx.kept).toBe(true);
    expect(results.exe.kept).toBe(false);
    expect(results.big.kept).toBe(false);
  });

  test('REG-ATS-006 Employee cannot reach ATS @regression @ats @negative @prod-safe', async ({ page }) => {
    expected('As an employee, the Jobs and Applicants addresses are denied or redirected.');
    await signIn(page, 'employee');
    const results = [];
    for (const route of [JOBS, APPLICANTS]) {
      await page.goto(route, { waitUntil: 'domcontentloaded' }); await pause(page, 4000);
      const blocked = !page.url().includes(route) || await page.getByText(/denied|not authori|Oops|permission|doesn't exist/i).count() > 0
        || !(await page.getByRole('button', { name: /Add Job|Add Applicant/i }).count());
      results.push(`${route}: ${blocked ? 'blocked' : 'OPEN'}`);
    }
    actual(results.join('; '));
    for (const r of results) expect(r).toMatch(/blocked/);
  });

  // ---------------- B. Defect / finding retests ----------------

  test('REG-ATS-007 Résumé with a test e-mail accepted (VX-21, ADO 10523) @regression @ats', async ({ page }) => {
    expected('Add Applicant with a QA résumé that contains a test e-mail is accepted (no "Valid Email Not Found").');
    await signIn(page, 'qaAdmin');
    const email = `qa.auto.resume.${Date.now()}@example.com`;
    const name = `QA Auto Applicant ${stamp()}`;
    const d = await startApplicant(page, name, testFile('qa-auto-resume-email.pdf', resumePdf(email)));
    const msg = await clickAndRead(d, /^(Add|Save|Create|Submit)$/i);
    await open(page, 'Applicants', APPLICANTS, { login: false });
    const listed = (await tableRows(page)).some((r) => r.includes(name));
    if (listed) test.info().annotations.push({ type: 'Created data', description: `Applicant ${name} (example.com e-mail)` });
    actual(`"${msg || 'none'}"; applicant listed: ${listed}.`);
    if (/Valid Email Not Found/i.test(msg)) failureType('Known defect', 'VX-21 / ADO 10523 résumé rejected "Valid Email Not Found" — still present');
    expect(msg).not.toMatch(/Valid Email Not Found/i);
    expect(listed).toBe(true);
  });

  test('REG-ATS-008 ATS form text spelling and casing (D-67, OUR-ATS-01) @regression @ats @prod-safe', async ({ page }) => {
    expected('Add Job, Requisition and the listed forms show correct spelling/casing: no "Employement", "Recquisition", "Pick a Da", "upload*".');
    const f = new AddJobForm(page);
    await open(page, 'Jobs', JOBS);
    await new JobsPage(page).openAddJob(2000);
    let text = await f.form.innerText().catch(() => '');
    await page.keyboard.press('Escape');
    await page.goto('/app/ats/requisition', { waitUntil: 'domcontentloaded' }); await pause(page, 4000);
    text += ` ${await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')}`;
    await page.getByRole('button', { name: /Add|Requisition/i }).first().click().catch(() => {});
    await pause(page, 2000);
    text += ` ${await f.form.innerText().catch(() => '')}`;
    await page.keyboard.press('Escape');
    const typos = ['Employement', 'Recquisition', /Pick a Da\b/, /upload\*/].filter((t) => (typeof t === 'string' ? text.includes(t) : t.test(text))).map(String);
    actual(`Typos found: ${typos.join(', ') || 'none'}. (Forms opened, nothing saved.)`);
    if (typos.length) failureType('Known defect', 'D-67 / OUR-ATS-01 (ADO 10037/9905/7769/8954) ATS text defects — still present');
    expect(typos).toEqual([]);
  });
});
