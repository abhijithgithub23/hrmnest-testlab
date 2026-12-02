// ------------------------------------------------------------------
// E2E — ATS › Applicants: tabs, Add Applicant (Upload File / Zip), Bulk Upload History,
// Customize Table, ATS Report (E2E-ATS-025…041).
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md, part "Timesheets and ATS"
// (approved 29-Nov-2026). Reference: UserManual/Manual/C08_Recruitment_ATS.md (ATS-P-03 and modals).
// Added, not yet run.
//
// QA Auto organisation only (qaAdmin). Résumés are made-up QA PDFs built here ("QA Auto Applicant One",
// phone 9000000001). Uploads that may e-mail the applicant use a temp-mail address (createInbox — the
// inbox is never opened) and run only with the tester's yes; so does Push to On-Boarding (creates an
// employee) and the ZIP upload. The QA job comes from 08-ats-1-jobs (run state "e2e-ats").
// ------------------------------------------------------------------
const zlib = require('zlib');
const {
  test, expect, expected, actual, failureType, signIn, openMenu, tableHeaders, tableRows,
  needsYes, startToasts, toastTexts, choose, dialog, testFile,
} = require('../../utils/sanity');
const { envKey } = require('../../config/environments');
const { readState } = require('../../utils/runState');
const { createInbox } = require('../../utils/tempMail');
const { logCleanup } = require('../../utils/timeTravel');
const { ApplicantsPage, JobsPage } = require('../../pages/AtsPages');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const S = 'e2e-ats';
const JOBS = '/app/ATS/jobs';
const APPLICANTS = '/app/ATS/applicants';
const APPLICANT = 'QA Auto Applicant One';
const PHONE = '9000000001';

// ---------------- helpers (this file only) ----------------

const text = async (loc) => ((await loc.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();

async function open(page, item = 'Applicants', url = APPLICANTS, { login = true } = {}) {
  if (login) await signIn(page, 'qaAdmin');
  await openMenu(page, 'ATS', item, url);
  await pause(page, 3000);
}

/** A one-page PDF whose text holds the given lines (made-up QA résumé). */
function resumePdf(lines) {
  const body = lines.map((l, i) => `BT /F1 11 Tf 20 ${180 - i * 16} Td (${l.replace(/[()\\]/g, '')}) Tj ET`).join('\n');
  return '%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n'
    + '3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 400 200]/Contents 4 0 R/Resources<</Font<</F1 5 0 R>>>>>>endobj\n'
    + `4 0 obj<</Length ${body.length}>>stream\n${body}\nendstream endobj\n`
    + '5 0 obj<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n';
}

/** CRC-32 (for the ZIP writer). */
function crc32(buf) {
  let c; const table = [];
  for (let n = 0; n < 256; n++) { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; table[n] = c >>> 0; }
  let crc = 0xFFFFFFFF;
  for (const b of buf) crc = table[(crc ^ b) & 0xFF] ^ (crc >>> 8);
  return (crc ^ 0xFFFFFFFF) >>> 0;
}

/** A small ZIP (deflate) of { name: content } — the QA résumés for Upload Zip. */
function zipOf(files) {
  const locals = []; const centrals = []; let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content); const comp = zlib.deflateRawSync(data); const nameBuf = Buffer.from(name); const crc = crc32(data);
    const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0, 6); local.writeUInt16LE(8, 8);
    local.writeUInt32LE(0, 10); local.writeUInt32LE(crc, 14); local.writeUInt32LE(comp.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBuf.length, 26); local.writeUInt16LE(0, 28);
    const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0, 8); central.writeUInt16LE(8, 10);
    central.writeUInt32LE(0, 12); central.writeUInt32LE(crc, 16); central.writeUInt32LE(comp.length, 20); central.writeUInt32LE(data.length, 24); central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, nameBuf, comp); centrals.push(central, nameBuf);
    offset += 30 + nameBuf.length + comp.length;
  }
  const cd = Buffer.concat(centrals); const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 8); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, end]);
}

/** Option texts of a dropdown found by its label (closes it again). */
async function optionsOf(page, container, label) {
  await container.getByText(label).first().locator('xpath=following::*[@role="combobox" or self::button or self::select or self::input][1]').click().catch(() => {});
  await page.waitForTimeout(800);
  const opts = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  await page.keyboard.press('Escape').catch(() => {});
  return opts;
}

/** Active QA job of the run (state from 08-ats-1-jobs). */
const runJob = () => readState(S).job || '';

test.describe('E2E › ATS › Applicants', () => {
  test.slow();

  test('E2E-ATS-025 Applicants page layout @e2e @ats @prod-safe', async ({ page }) => {
    expected('Help "View and manage all applicant profiles and job applications"; Bulk Upload History, + Add Applicant, All Applicants, Shortlists, Push to On-Boarding (tabs on US3, buttons on US13 / Production, OI-533), Customize Table; columns Name, Experience, Email-Id, Phone Number, Date of Application, Profile Status.');
    // 1. ATS › Applicants
    const ap = new ApplicantsPage(page);
    await open(page);
    // 2. ⓘ
    await ap.helpIcon.hover().catch(() => {});
    const help = await ap.helpText.count();
    // 3. Header, toolbar, table
    const main = await text(ap.main);
    const h = (await tableHeaders(page)).join(' | ');
    const kind = (await ap.shortlistsTabs.count()) ? 'tabs' : 'buttons';
    actual(`Help ${help}; controls shown as ${kind} (OI-533); columns ${h}; first row "${(await tableRows(page))[0] || 'none'}".`);
    expect(help).toBeGreaterThan(0);
    for (const t of ['Bulk Upload History', 'Add Applicant', 'All Applicants', 'Shortlists', 'Push to On-Boarding', 'Customize Table']) expect(main).toContain(t);
    for (const c of [/Name/i, /Experience/i, /Email-Id/i, /Phone Number/i, /Date of Application/i, /Profile Status/i]) expect(h).toMatch(c);
  });

  test('E2E-ATS-026 Column headers at a narrow width @e2e @ats @prod-safe', async ({ page }) => {
    expected('Intended: at about 860 px the headers stay readable (wrap by word or scroll horizontally). Currently they wrap one letter per line (observed on Production 3.7.10) — recorded.');
    await open(page);
    // 1. About 860 px wide
    await page.setViewportSize({ width: 860, height: 850 });
    await pause(page, 2000);
    const heads = await new ApplicantsPage(page).headerCells.evaluateAll((ths) => ths.map((th) => {
      const lines = th.innerText.split('\n').map((x) => x.trim()).filter(Boolean);
      return { text: th.innerText.replace(/\s+/g, ' ').trim(), lines: lines.length, oneLetter: lines.length > 3 && lines.every((l) => l.length <= 2), height: th.getBoundingClientRect().height };
    }));
    const broken = heads.filter((x) => x.oneLetter || x.height > 120);
    await page.setViewportSize({ width: 1440, height: 850 });
    actual(`At 860 px: ${heads.map((x) => `${x.text} (${x.lines} lines, ${Math.round(x.height)} px)`).join('; ')}.`);
    if (broken.length) failureType('Known defect', 'Applicants headers wrap one letter per line at narrow width (Production 3.7.10) — still present');
    expect(broken.map((x) => x.text)).toEqual([]);
  });

  test('E2E-ATS-027 Employee role has no ATS access @e2e @ats @negative', async ({ page }) => {
    expected('No ATS menu for the Employee role; /app/ATS/jobs, /app/ATS/atspolicy and /app/ATS/applicants are refused or empty and show no ATS data (DEP-398; OI-536).');
    // 1. QA employee (no ATS permissions)
    await signIn(page, 'employee');
    // 2. Menu
    const menu = await page.locator('nav, aside').first().getByRole('button', { name: /^\s*ATS\s*$/i }).count()
      + await page.locator('nav, aside').first().getByRole('link', { name: /^\s*(Jobs|Applicants|ATS Policy)\s*$/i }).count();
    // 3. URLs
    const results = [];
    for (const route of [JOBS, '/app/ATS/atspolicy', APPLICANTS]) {
      await page.goto(route, { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
      const data = (await tableRows(page)).filter((r) => !/No data/i.test(r)).length;
      const controls = await page.getByRole('button', { name: /Add Job|Add Applicant|Add ATS Policy/i }).count();
      results.push({ route, url: page.url(), data, controls });
    }
    actual(`ATS menu items ${menu}; ${results.map((r) => `${r.route} → ${r.url}: rows ${r.data}, add buttons ${r.controls}`).join('; ')} (OI-536).`);
    expect(menu).toBe(0);
    for (const r of results) { expect(r.data).toBe(0); expect(r.controls).toBe(0); }
  });

  test('E2E-ATS-028 All Applicants list and row actions @e2e @ats @prod-safe', async ({ page }) => {
    expected('Every applicant is listed with Name, Experience (e.g. 0), Email-Id, Phone Number, Date of Application and Profile Status; the row actions are recorded (OI-524).');
    const ap = new ApplicantsPage(page);
    await open(page);
    // 1. All Applicants
    await ap.view('All Applicants').click().catch(() => {});
    await pause(page, 2500);
    const rows = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    test.skip(!rows.length, 'Test data: no applicant in the QA Auto organisation yet (E2E-ATS-033).');
    // 2. A row
    const cells = await ap.firstRow.locator('td').allInnerTexts();
    // 3. Hover / click and record the actions
    const row = ap.firstRow;
    await row.hover();
    const hoverControls = await row.locator('button, svg, [role=checkbox]').count();
    const before = page.url();
    await row.locator('td').first().click(); await pause(page, 2500);
    const clickResult = page.url() !== before ? `opens ${page.url()}` : (await dialog(page).isVisible().catch(() => false)) ? 'opens a dialog' : 'nothing';
    actual(`${rows.length} rows; first row cells ${cells.map((c) => c.trim()).join(' | ')}; controls on hover ${hoverControls}; click on row: ${clickResult} (OI-524).`);
    expect(cells.length).toBeGreaterThanOrEqual(6);
    expect(cells.join(' ')).toMatch(/@/);
    expect(cells.join(' ')).toMatch(/\d{2}\/\d{2}\/\d{4}|\d{4}-\d{2}-\d{2}|[A-Z][a-z]{2} \d/);
  });

  test('E2E-ATS-029 Move an applicant to Shortlist and find them in Shortlists @e2e @ats', async ({ page }) => {
    expected('The Shortlists view opens (columns / actions recorded, OI-524); after the round change the applicant is listed in Shortlists with the job and round; message recorded.');
    const ap = new ApplicantsPage(page);
    await open(page);
    // 1. Shortlists before
    await ap.openView('Shortlists', 2500);
    const before = await text(ap.main);
    const cols = (await tableHeaders(page)).join(' | ');
    // 2. All Applicants › change round to Shortlist
    await ap.openView('All Applicants', 2500);
    const row = ap.row(APPLICANT);
    test.skip(!(await row.count()), `Test data: applicant "${APPLICANT}" does not exist (E2E-ATS-033 needs a yes).`);
    const mark = await startToasts(page);
    await ap.rowCheckbox(row).click().catch(() => {});
    await ap.changeRoundButton.click().catch(() => row.click());
    await ap.shortlistOption.click().catch(() => {});
    await ap.moveConfirm.click({ timeout: 5000 }).catch(() => {});
    const msg = await toastTexts(page, mark, 20_000);
    // 3. Shortlists again
    await ap.openView('Shortlists', 3000);
    const listed = (await tableRows(page)).find((r) => r.includes(APPLICANT)) || '';
    actual(`Shortlists before: columns ${cols}, has applicant ${before.includes(APPLICANT)} (OI-524); change round "${msg || 'none'}"; Shortlists row "${listed || 'not listed'}".`);
    expect(listed).toContain(APPLICANT);
  });

  test('E2E-ATS-030 Push a shortlisted applicant to On-Boarding @e2e @ats', async ({ page }) => {
    needsYes('E2E-ATS-030', 'creates an employee from the QA applicant (a welcome mail may go to its temp-mail inbox)');
    expected('Intended: an employee record is created from the applicant with name, e-mail, phone, the ATS job and an onboarding status (ATS-BR-013, DEP-396; unverified OI-525); the applicant leaves the Shortlist; every carried field recorded.');
    const ap = new ApplicantsPage(page);
    await open(page);
    // 1. Push to On-Boarding view
    await ap.openView('Push to On-Boarding', 2500);
    const view = await text(ap.main);
    // 2. Push the shortlisted applicant
    await ap.openView('Shortlists', 2500);
    const row = ap.row(APPLICANT);
    test.skip(!(await row.count()), `Precondition: "${APPLICANT}" is in Shortlists (E2E-ATS-029).`);
    const mark = await startToasts(page);
    await ap.rowCheckbox(row).click().catch(() => {});
    await ap.pushButton.click();
    await ap.pushConfirm.click({ timeout: 5000 }).catch(() => {});
    const msg = await toastTexts(page, mark, 30_000);
    test.info().annotations.push({ type: 'Created data', description: `On-boarding employee from applicant ${APPLICANT}` });
    logCleanup(`E2E-ATS-030: applicant ${APPLICANT} pushed to On-Boarding in the QA Auto organisation — check / remove the employee it created.`);
    const stillShortlisted = (await tableRows(page)).some((r) => r.includes(APPLICANT));
    // 3. Employee Management search
    await page.goto('/app/employeeprofile/activeemployee', { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
    const search = page.getByPlaceholder(/Search/i).first();
    await search.fill(APPLICANT); await search.press('Enter'); await pause(page, 3000);
    const emp = (await tableRows(page)).find((r) => r.includes(APPLICANT)) || '';
    actual(`Push to On-Boarding view: ${view.slice(0, 150)}; push "${msg || 'none'}"; still in Shortlists ${stillShortlisted}; employee row "${emp || 'not found'}" (phone ${emp.includes(PHONE)}; OI-525).`);
    expect(emp).toContain(APPLICANT);
    expect(stillShortlisted).toBe(false);
  });

  test('E2E-ATS-031 Open the Push to On-Boarding view without pushing @e2e @ats @prod-safe', async ({ page }) => {
    expected('The view opens without error; its list or columns are recorded (OI-525).');
    const ap = new ApplicantsPage(page);
    await open(page);
    // 1–2. Push to On-Boarding, read only
    await ap.openView('Push to On-Boarding', 3000);
    const errors = await ap.errorTexts.count();
    const cols = (await tableHeaders(page)).join(' | ');
    const rows = (await tableRows(page)).length;
    actual(`Columns ${cols || 'none'}; rows ${rows}; error texts ${errors} (OI-525).`);
    expect(errors).toBe(0);
  });

  // ---------------- ATS-P-03-M1 Add Applicant ----------------

  test('E2E-ATS-032 Add Applicant modal: options and sources @e2e @ats @prod-safe', async ({ page }) => {
    expected('Upload File shows Applying For (Active jobs only — the Paused job absent, ATS-BR-010; the box keeps showing "Select" after chips), Referrals (all employees, DEP-394), Source ("Linkedln" as spelled and "Naukri") and Upload Resume; no submit button; nothing created.');
    // Active and Paused jobs, for comparison
    const jobs = new JobsPage(page);
    const ap = new ApplicantsPage(page);
    await open(page, 'Jobs', JOBS);
    const jobsIn = async (tab) => { await jobs.openTab(tab); return (await tableRows(page)).filter((r) => !/No data/i.test(r)); };
    const active = await jobsIn('Active');
    const paused = await jobsIn('Paused');
    test.skip(!active.length || !paused.length, 'Test data: needs one Active and one Paused QA Auto job (08-ats-1-jobs).');
    await open(page, 'Applicants', APPLICANTS, { login: false });
    // 1–2. Add Applicant: Upload File / Upload Zip
    await ap.addApplicantButton.click();
    await pause(page, 1500);
    const options = await text(ap.form);
    const d = await (async () => { await ap.addOption('Upload File').click().catch(() => {}); return ap.form; })();
    // 3. Applying For (two chips), Referrals, Source
    const applying = await optionsOf(page, d, /Applying For/i);
    await choose(d, /Applying For/i, applying[0]).catch(() => {});
    await choose(d, /Applying For/i, applying[1]).catch(() => {});
    const stillSelect = await ap.applyingForSelect.count();
    const referrals = await optionsOf(page, d, /Referrals/i);
    const sources = await optionsOf(page, d, /Source/i);
    const upload = await ap.uploadResumeTexts.count();
    const submit = await ap.submitButtons.count();
    // 4. Close without attaching
    await page.keyboard.press('Escape');
    const pausedTitles = paused.map((r) => (r.match(/QA Auto[^|]*?(?=\s(High|Medium|Low)\b)/) || [r])[0].trim());
    actual(`Options: Upload File ${options.includes('Upload File')}, Upload Zip ${options.includes('Upload Zip')}; Applying For ${applying.join(' | ')}; paused offered ${pausedTitles.filter((p) => applying.some((a) => p.includes(a) || a.includes(p))).join(', ') || 'none'}; still shows "Select" ${stillSelect > 0}; Referrals ${referrals.length}; Source ${sources.join(', ')}; Upload Resume ${upload}; submit buttons ${submit}.`);
    expect(options).toContain('Upload File');
    expect(options).toContain('Upload Zip');
    expect(applying.length).toBe(active.length);
    for (const p of pausedTitles) expect(applying.some((a) => p.includes(a) || a.includes(p))).toBe(false);
    expect(stillSelect).toBeGreaterThan(0);
    expect(referrals.length).toBeGreaterThan(0);
    expect(sources).toEqual(expect.arrayContaining(['Linkedln', 'Naukri']));
    expect(upload).toBeGreaterThan(0);
    expect(submit).toBe(0);
  });

  test('E2E-ATS-033 Upload a QA résumé; the applicant is created @e2e @ats', async ({ page, context }) => {
    needsYes('E2E-ATS-033', 'may e-mail the applicant address (temp-mail inbox, never opened)');
    expected('Upload starts at once (ATS-BR-011); progress "Uploading file" → "Parsing PDF" / "The PDF is being evaluated"; intended: the applicant is listed with name, e-mail and phone from the PDF, Date of Application today and a Profile Status, linked to the QA job, Referral and Source. Currently a successful parse has not been seen (OI-529) — any error recorded.');
    const job = runJob();
    test.skip(!job, 'Needs the Active QA job from 08-ats-1-jobs in this run.');
    // QA résumé with a temp-mail address
    const inbox = await createInbox(context);
    const email = inbox.address;
    await inbox.dispose();
    const pdf = testFile('qa-auto-applicant-one.pdf', resumePdf([APPLICANT, `Email: ${email}`, `Phone: ${PHONE}`, 'Skills: Selenium, API', 'Experience: 0 years']));
    await open(page);
    // 1–4. Upload File, Applying For, Referrals, Source, résumé, wait up to 3 min
    const { toasts, progress } = await new ApplicantsPage(page).uploadResume(pdf, job);
    logCleanup(`E2E-ATS-033: QA applicant "${APPLICANT}" (${email}) uploaded in the QA Auto organisation.`);
    // 5. All Applicants
    await open(page, 'Applicants', APPLICANTS, { login: false });
    const row = (await tableRows(page)).find((r) => r.includes(email) || r.includes(APPLICANT)) || '';
    if (row) test.info().annotations.push({ type: 'Created data', description: `Applicant ${APPLICANT} (${email})` });
    actual(`Progress ${progress.join(' → ') || 'none seen'}; messages "${toasts || 'none'}"; listed "${row || 'not listed'}" (OI-529).`);
    expect(progress.length).toBeGreaterThan(0);
    if (!row && /Valid Email Not Found|failed to extract/i.test(toasts)) failureType('Known defect', 'OI-529 résumé parse has not succeeded — still present');
    expect(row).toContain(PHONE);
    expect(row).toContain(email);
  });

  test('E2E-ATS-034 Résumé without an e-mail address @e2e @ats @negative', async ({ page }) => {
    expected('Error toast "Valid Email Not Found" — intended once (currently repeats 4–6 times); the form closes and no applicant is created.');
    const pdf = testFile('qa-auto-no-email.pdf', resumePdf(['QA Auto Applicant NoMail', `Phone: ${PHONE}`]));
    await open(page);
    const before = (await tableRows(page)).length;
    // 1. Upload as in ATS-033
    const { toasts } = await new ApplicantsPage(page).uploadResume(pdf, runJob(), { waitMs: 90_000 });
    await pause(page, 5000);
    const repeats = (toasts.match(/Valid Email Not Found/gi) || []).length;
    const formOpen = await dialog(page).isVisible().catch(() => false);
    await open(page, 'Applicants', APPLICANTS, { login: false });
    const after = (await tableRows(page)).length;
    const created = (await tableRows(page)).some((r) => r.includes('QA Auto Applicant NoMail'));
    actual(`Messages "${toasts || 'none'}" (${repeats}×); form open ${formOpen}; rows ${before} → ${after}; created ${created}.`);
    expect(toasts).toMatch(/Valid Email Not Found/i);
    expect(formOpen).toBe(false);
    expect(created).toBe(false);
    if (repeats > 1) failureType('Known defect', '"Valid Email Not Found" repeats 4–6 times — still present');
    expect(repeats).toBe(1);
  });

  test('E2E-ATS-035 Unreadable PDF @e2e @ats @negative', async ({ page }) => {
    expected('Error toast "Error — failed to extract"; no applicant is created.');
    // A corrupt / image-only QA PDF (no text layer)
    const pdf = testFile('qa-auto-unreadable.pdf', Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(2048, 0x8f), Buffer.from('\n%%EOF\n')]));
    await open(page);
    const before = (await tableRows(page)).length;
    // 1. Upload as in ATS-033
    const { toasts } = await new ApplicantsPage(page).uploadResume(pdf, runJob(), { waitMs: 90_000 });
    await open(page, 'Applicants', APPLICANTS, { login: false });
    const after = (await tableRows(page)).length;
    actual(`Messages "${toasts || 'none'}"; rows ${before} → ${after}.`);
    expect(toasts).toMatch(/failed to extract/i);
    expect(after).toBe(before);
  });

  // not @prod-safe (30-Nov-2026): it puts files into the résumé upload; if HRMNest accepted one, an upload would start
  test('E2E-ATS-036 Non-PDF file is refused @e2e @ats @negative', async ({ page }) => {
    expected('The .docx and the .jpg are both refused — only PDF is accepted (message recorded, OI-529; ATS-VR-003); no upload or parsing starts.');
    const files = {
      docx: testFile('qa-auto-resume.docx', Buffer.from('UEsDBBQAAAAIAAAAIQAAAAAAAAAAAAAAAAAAAAAA', 'base64')),
      jpg: testFile('qa-auto-resume.jpg', Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2Q==', 'base64')),
    };
    const ap = new ApplicantsPage(page);
    await open(page);
    const results = {};
    for (const [kind, file] of Object.entries(files)) {
      // 1–2. Try each file in Upload Resume (no job chosen, nothing saved)
      await ap.openAdd('Upload File');
      const accept = await ap.fileInput.getAttribute('accept').catch(() => null);
      const mark = await startToasts(page);
      await ap.fileInput.setInputFiles(file).catch(() => {});
      await pause(page, 4000);
      const body = await text(page.locator('body'));
      const started = /Uploading file|Parsing PDF|being evaluated/.test(body);
      results[kind] = { accept, started, msg: await toastTexts(page, mark, 6000) };
      await page.keyboard.press('Escape');
      await pause(page, 1000);
    }
    actual(Object.entries(results).map(([k, r]) => `${k}: accept="${r.accept}", upload started ${r.started}, "${r.msg || 'no message'}"`).join('; ') + ' (OI-529).');
    for (const r of Object.values(results)) expect(r.started).toBe(false);
  });

  test('E2E-ATS-037 No Active job leaves Applying For empty @e2e @ats', async ({ page }) => {
    expected('With no Active job, Applying For has no options (DEP-395); after restoring, the job is offered again.');
    const jobs = new JobsPage(page);
    const ap = new ApplicantsPage(page);
    await open(page, 'Jobs', JOBS);
    await jobs.openTab('Active');
    const active = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    const nonQa = active.filter((r) => !/QA Auto/.test(r));
    test.skip(!active.length, 'Test data: no Active job to pause.');
    test.skip(nonQa.length > 0, 'Precondition: the QA Auto organisation has Active jobs that are not QA Auto jobs; they are not paused by automation.');
    const titles = active.map((r) => (r.match(/QA Auto.*?(?=\s(High|Medium|Low)\b)/) || [''])[0].trim()).filter(Boolean);
    const paused = [];
    try {
      // Pause every Active QA Auto job
      for (const t of titles) {
        const row = jobs.row(t);
        const sel = jobs.statusSelect(row);
        if (await sel.count()) await sel.selectOption({ label: 'Paused' });
        else { await jobs.statusCombobox(row).click(); await jobs.menuOption(/^\s*Paused\s*$/).click(); }
        await pause(page, 2500);
        paused.push(t);
      }
      // 1. Applying For
      await open(page, 'Applicants', APPLICANTS, { login: false });
      const d = await ap.openAdd('Upload File');
      const empty = await optionsOf(page, d, /Applying For/i);
      await page.keyboard.press('Escape');
      // 2. Restore one job and check again
      await open(page, 'Jobs', JOBS, { login: false });
      await jobs.openTab('Paused');
      for (const t of paused) {
        const row = jobs.row(t);
        const sel = jobs.statusSelect(row);
        if (await sel.count()) await sel.selectOption({ label: 'Active' });
        else { await jobs.statusCombobox(row).click(); await jobs.menuOption(/^\s*Active\s*$/).click(); }
        await pause(page, 2500);
      }
      paused.length = 0;
      await open(page, 'Applicants', APPLICANTS, { login: false });
      const again = await optionsOf(page, await ap.openAdd('Upload File'), /Applying For/i);
      await page.keyboard.press('Escape');
      actual(`Paused ${titles.length} QA job(s); Applying For with no Active job: ${empty.length} options; after restoring: ${again.join(', ')}.`);
      expect(empty.length).toBe(0);
      for (const t of titles) expect(again.some((a) => t.includes(a) || a.includes(t))).toBe(true);
    } finally {
      if (paused.length) logCleanup(`E2E-ATS-037: set these QA Auto jobs back to Active by hand: ${paused.join('; ')}`);
    }
  });

  test('E2E-ATS-038 Upload Zip of résumés @e2e @ats', async ({ page, context }) => {
    needsYes('E2E-ATS-038', 'may e-mail the applicant addresses (temp-mail inboxes, never opened)');
    expected('Zip form, progress and result recorded (OI-528). Intended: one applicant per valid PDF and a Bulk Upload History entry with file name, date, counts and status.');
    const addresses = [];
    for (let i = 0; i < 2; i++) { const inbox = await createInbox(context); addresses.push(inbox.address); await inbox.dispose(); }
    const zip = testFile('qa-auto-resumes.zip', zipOf({
      'qa-auto-zip-one.pdf': resumePdf(['QA Auto Zip One', `Email: ${addresses[0]}`, 'Phone: 9000000002']),
      'qa-auto-zip-two.pdf': resumePdf(['QA Auto Zip Two', `Email: ${addresses[1]}`, 'Phone: 9000000003']),
    }));
    const ap = new ApplicantsPage(page);
    await open(page);
    // 1. Upload Zip
    const d = await ap.openAdd('Upload Zip');
    const zipForm = await text(d);
    // 2. Attach the ZIP
    const mark = await startToasts(page);
    await ap.fileInput.setInputFiles(zip);
    const msg = await toastTexts(page, mark, 120_000);
    logCleanup(`E2E-ATS-038: ZIP of 2 QA résumés uploaded (${addresses.join(', ')}) in the QA Auto organisation.`);
    // 3. Bulk Upload History
    await open(page, 'Applicants', APPLICANTS, { login: false });
    const listed = (await tableRows(page)).filter((r) => addresses.some((a) => r.includes(a))).length;
    await ap.bulkUploadHistoryButton.click();
    await pause(page, 2500);
    const history = await text(dialog(page));
    await page.keyboard.press('Escape');
    actual(`Zip form: ${zipForm.slice(0, 150)}; messages "${msg || 'none'}"; applicants listed ${listed}/2; history: ${history.slice(0, 250)} (OI-528).`);
    expect(history).toContain('qa-auto-resumes');
    expect(listed).toBe(2);
  });

  // ---------------- ATS-P-03-M2 / M3 ----------------

  test('E2E-ATS-039 Open Bulk Upload History @e2e @ats @prod-safe', async ({ page }) => {
    expected('The popup opens without error; columns and entries recorded (OI-526); after ATS-038 the ZIP upload is listed.');
    const ap = new ApplicantsPage(page);
    await open(page);
    // 1. Bulk Upload History
    await ap.bulkUploadHistoryButton.click();
    await pause(page, 2500);
    // 2. Read it
    const pop = dialog(page);
    const open1 = await pop.isVisible().catch(() => false);
    const t = await text(pop);
    const errors = await ap.somethingWrong.count();
    // 3. Close
    await page.keyboard.press('Escape');
    await pause(page, 1000);
    const closed = !(await pop.isVisible().catch(() => false));
    actual(`Popup open ${open1}; content ${t.slice(0, 300)} (OI-526); errors ${errors}; closed ${closed}.`);
    expect(open1).toBe(true);
    expect(errors).toBe(0);
    expect(closed).toBe(true);
  });

  test('E2E-ATS-040 Hide and restore a column @e2e @ats', async ({ page }) => {
    expected('Customize Table lists the selectable columns (OI-527); after applying, Phone Number is hidden; whether it stays hidden after reload is recorded; after restoring the column is back.');
    const ap = new ApplicantsPage(page);
    await open(page);
    const toggle = (show) => ap.setPhoneNumberColumn(show);
    let hidden = false;
    try {
      // 1–3. Customize Table, hide Phone Number, apply
      const cols = await toggle(false);
      hidden = true;
      const afterHide = (await tableHeaders(page)).join(' | ');
      // 4. Reload
      await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 5000);
      const afterReload = (await tableHeaders(page)).join(' | ');
      // 5. Restore
      await toggle(true);
      hidden = false;
      const restored = (await tableHeaders(page)).join(' | ');
      actual(`Columns offered ${cols.join(', ')} (OI-527); after hide ${afterHide}; after reload (recorded) ${afterReload}; after restore ${restored}.`);
      expect(afterHide).not.toMatch(/Phone Number/i);
      expect(restored).toMatch(/Phone Number/i);
    } finally {
      if (hidden) await toggle(true).catch(() => logCleanup('E2E-ATS-040: show the Phone Number column again in ATS › Applicants › Customize Table.'));
    }
  });

  test('E2E-ATS-041 ATS data in the ATS Report @e2e @reports', async ({ page }) => {
    test.skip(envKey !== 'us3', 'US3 only: ATS Report is in the Reports menu on US3 3.9.x only.');
    expected('Counts of jobs by status and applicants match the ATS pages (DEP-397); figures shown while no ATS data exists are recorded (US3 3.9.4); the reference organisation (3.10.3) has no ATS Report → N/A.');
    // Figures from the ATS pages
    const jobs = new JobsPage(page);
    await open(page, 'Jobs', JOBS);
    const counts = {};
    for (const t of ['Active', 'Paused', 'Expired', 'Pending']) { await jobs.openTab(t); counts[t] = (await tableRows(page)).filter((r) => !/No data/i.test(r)).length; }
    await open(page, 'Applicants', APPLICANTS, { login: false });
    counts.applicants = (await tableRows(page)).filter((r) => !/No data/i.test(r)).length;
    // 1. Reports › ATS Report
    const nav = page.locator('nav, aside').first();
    await nav.getByRole('button', { name: /^\s*Reports\s*$/i }).first().click().catch(() => {});
    await page.waitForTimeout(800);
    const link = nav.getByRole('link', { name: /ATS Report/i }).first();
    test.skip(!(await link.isVisible().catch(() => false)), 'N/A: this organisation\'s Reports menu has no ATS Report (reference build 3.10.3).');
    await link.click(); await pause(page, 5000);
    // 2. Compare
    const report = await text(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'));
    const nums = (report.match(/\b\d+\b/g) || []).map(Number);
    actual(`ATS pages: ${JSON.stringify(counts)}; report text ${report.slice(0, 300)}.`);
    for (const [k, v] of Object.entries(counts)) expect(nums, `${k} count ${v} shown in the report`).toContain(v);
  });
});
