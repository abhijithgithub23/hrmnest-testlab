// ------------------------------------------------------------------
// E2E — ATS › Jobs: tabs, Add Job, Auto-Generate Job ID, Edit Job, rounds (E2E-ATS-001…020).
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md, part "Timesheets and ATS"
// (approved 29-Nov-2026). Reference: UserManual/Manual/C08_Recruitment_ATS.md (ATS-P-01 and modals).
// Added, not yet run.
//
// Data: the tester's QA Auto organisation only (qaAdmin). Jobs are named "QA Auto Job – … <stamp>".
// Tests run in dependency order (not ID order): the happy-path job (ATS-012) is created before the
// status cases (ATS-003…006) and the Edit Job cases, and is kept in run state "e2e-ats".
// Recruiter / Hiring Manager: E2E_ATS_RECRUITER_NAME / E2E_ATS_MANAGER_NAME (QA Auto employees);
// without them the first offered employee of the QA Auto organisation is used.
// The ATS Policy mail auto-upload toggle is never touched here. Round deletes run only with the tester's yes.
// ------------------------------------------------------------------
const {
  test, expect, expected, actual, failureType, signIn, openMenu, tableHeaders, tableRows,
  needsYes, startToasts, toastTexts, fill, choose, clickAndRead, dialog, redFields, stamp,
} = require('../../utils/sanity');
const { pickDate, addDays } = require('../../utils/datePicker');
const { readState, saveState } = require('../../utils/runState');
const { JobsPage, AddJobForm, EditJobPage, ApplicantsPage } = require('../../pages/AtsPages');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const S = 'e2e-ats';
const JOBS = '/app/ATS/jobs';
const APPLICANTS = '/app/ATS/applicants';
const RECRUITER = process.env.E2E_ATS_RECRUITER_NAME || '';
const MANAGER = process.env.E2E_ATS_MANAGER_NAME || '';
const TABS = ['Active', 'Paused', 'Expired', 'Pending'];

// ---------------- helpers (this file only) ----------------

const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const text = async (loc) => ((await loc.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
const ddmmyyyy = (d) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;

async function open(page, item = 'Jobs', url = JOBS, { login = true } = {}) {
  if (login) await signIn(page, 'qaAdmin');
  await openMenu(page, 'ATS', item, url);
  await pause(page, 2500);
}

/** Opens a dropdown found by its label and returns its option texts (closes it again). */
async function optionsOf(page, container, label) {
  await container.getByText(label).first().locator('xpath=following::*[@role="combobox" or self::button or self::select][1]').click().catch(async () => { await choose(container, label).catch(() => {}); });
  await page.waitForTimeout(800);
  const opts = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim()).filter(Boolean);
  await page.keyboard.press('Escape').catch(() => {});
  await page.waitForTimeout(300);
  return opts;
}

/** Add Applicant › Upload File › Applying For options (nothing uploaded). */
async function applyingFor(page) {
  const ap = new ApplicantsPage(page);
  await page.goto(APPLICANTS, { waitUntil: 'domcontentloaded' }); await pause(page, 4000);
  await ap.addApplicantButton.click();
  await pause(page, 1500);
  await ap.addOption('Upload File').click().catch(() => {});
  const opts = await optionsOf(page, ap.form, /Applying For/i);
  await page.keyboard.press('Escape');
  return opts;
}

/** Chooses a dropdown option (env name when given, else first option). */
async function chooseOr(d, label, name) { return choose(d, label, name || undefined); }

/** Creates a QA job (Add Job filled as in ATS-012; opening / closing dates may be given); returns { title, jobId, message }. */
async function createJob(page, label = 'Test Analyst', opts = {}) {
  const jobs = new JobsPage(page);
  const f = new AddJobForm(page);
  await open(page, 'Jobs', JOBS, { login: false });
  const title = `QA Auto Job – ${label} ${stamp()}`;
  await jobs.openAddJob(2000);
  const jobId = await f.fillFull(title, opts, { recruiter: RECRUITER, manager: MANAGER });
  const mark = await startToasts(page);
  await f.addButton.click();
  const message = await toastTexts(page, mark, 30_000);
  if (/Success/i.test(message)) test.info().annotations.push({ type: 'Created data', description: `ATS job ${title} (${jobId})` });
  return { title, jobId, message };
}

/** The happy-path job of this run (created by ATS-012, or here when ATS-012 did not run). */
async function runJob(page) {
  const st = readState(S);
  if (st.job) return st.job;
  const { title, jobId } = await createJob(page);
  saveState(S, { job: title, jobId });
  return title;
}

test.describe('E2E › ATS › Jobs', () => {
  test.slow();

  test('E2E-ATS-001 Jobs page layout, help text and empty state @e2e @ats @prod-safe', async ({ page }) => {
    expected('Title Jobs with ⓘ "Create, manage, and track job postings and openings"; Add Job; tabs Active, Paused, Expired, Pending; columns Job ID, Title, Priority, Opening Date, Closing Date, Status; an empty tab shows "No data found!".');
    // 1. ATS › Jobs
    const jobs = new JobsPage(page);
    await open(page);
    // 2. ⓘ
    await jobs.helpIcon.hover().catch(() => {});
    const help = await jobs.helpText.count();
    const add = await jobs.addJobButtons.count();
    const tabs = [];
    for (const t of TABS) if (await page.getByText(t, { exact: true }).count()) tabs.push(t);
    const h = (await tableHeaders(page)).join(' | ');
    // 3. A tab with no jobs
    let empty = null;
    for (const t of TABS) { await jobs.openTab(t); if ((await tableRows(page)).every((r) => /No data/i.test(r))) { empty = await jobs.noData.count(); break; } }
    actual(`Help ${help}; Add Job ${add}; tabs ${tabs.join(', ')}; columns ${h}; empty tab "No data found!": ${empty === null ? 'no empty tab' : empty > 0}.`);
    expect(help).toBeGreaterThan(0);
    expect(add).toBeGreaterThan(0);
    expect(tabs).toEqual(TABS);
    for (const c of [/Job ID/i, /Title/i, /Priority/i, /Opening Date/i, /Closing Date/i, /Status/i]) expect(h).toMatch(c);
    if (empty !== null) expect(empty).toBeGreaterThan(0);
  });

  test('E2E-ATS-002 Row controls; clicking a title does nothing @e2e @ats @prod-safe', async ({ page }) => {
    expected('Each row has a Status dropdown (Active · Paused · Expired · Pending, current status preselected) and a pencil as its only action; clicking the title does nothing (observed — recorded).');
    const jobs = new JobsPage(page);
    await open(page);
    let tab = '';
    for (const t of TABS) { await jobs.openTab(t); if ((await tableRows(page)).some((r) => /QA Auto/.test(r))) { tab = t; break; } }
    test.skip(!tab, 'Test data: no QA Auto job in the QA Auto organisation yet (E2E-ATS-012).');
    const row = jobs.row(/QA Auto/);
    // 1. The row
    const controls = await jobs.rowStatusControls(row).count();
    const icons = await jobs.rowActionIcons(row).count();
    // 2. Click the title
    const url = page.url();
    await row.getByText(/QA Auto/).first().click();
    await pause(page, 2000);
    const titleOpens = page.url() !== url || await dialog(page).isVisible().catch(() => false);
    if (titleOpens) await page.goto(url);
    // 3. Status dropdown, close without choosing
    const opts = await optionsOf(page, jobs.row(/QA Auto/), /Active|Paused|Expired|Pending/);
    const nativeOpts = await jobs.row(/QA Auto/).locator('select option').allInnerTexts().catch(() => []);
    const all = (opts.length ? opts : nativeOpts).map((x) => x.trim());
    actual(`Tab ${tab}: status controls ${controls}; action icons ${icons}; title click opens something ${titleOpens} (recorded); status options ${all.join(', ')}.`);
    expect(controls).toBeGreaterThan(0);
    expect([...all].sort()).toEqual([...TABS].sort());
    expect(icons).toBe(1);
  });

  test('E2E-ATS-007 New jobs start in Pending; each tab filters by status @e2e @ats @prod-safe', async ({ page }) => {
    expected('Pending lists every newly added job (ATS-BR-002); every tab lists only jobs whose status matches the tab; an empty tab shows "No data found!".');
    const jobs = new JobsPage(page);
    await open(page);
    const results = [];
    // 1–2. Each tab, Status column vs tab
    for (const t of TABS) {
      await jobs.openTab(t);
      const rows = (await tableRows(page)).filter((r) => !/No data/i.test(r));
      const wrong = rows.filter((r) => !r.includes(t));
      const empty = rows.length ? null : await jobs.noData.count();
      results.push({ t, rows: rows.length, wrong: wrong.length, empty });
    }
    const { job } = readState(S);
    actual(results.map((r) => `${r.t}: ${r.rows} rows, mismatched ${r.wrong}${r.empty !== null ? `, "No data found!" ${r.empty > 0}` : ''}`).join('; ') + (job ? `; run job ${job}` : ''));
    for (const r of results) { expect(r.wrong).toBe(0); if (r.empty !== null) expect(r.empty).toBeGreaterThan(0); }
  });

  // ---------------- ATS-P-01-M1 Add Job ----------------

  test('E2E-ATS-008 Add Job form: all fields, defaults and Cancel @e2e @ats @prod-safe', async ({ page }) => {
    expected('Form shows every field of ATS-P-01-M1 (Job Title* … Hiring Manager*), Auto-Generate Job ID ticked with Prefix / Suffix disabled, Fresher and Hide salary ticked, Closing Date disabled, Cancel and Add; Cancel closes it and no job is created.');
    const jobs = new JobsPage(page);
    const f = new AddJobForm(page);
    await open(page);
    const before = [];
    for (const t of TABS) { await jobs.openTab(t); before.push(...(await tableRows(page))); }
    // 1. Add Job
    await jobs.openAddJob(2500);
    const d = f.form;
    // 2. Every field
    const t = await text(d);
    const checked = async (label) => f.byLabel(label).isChecked().catch(() => null);
    const disabled = async (label) => f.byLabel(label).isDisabled().catch(() => null);
    const auto = await checked(/Auto-Generate Job ID/i);
    const fresher = await checked(/Fresher/i);
    const hide = await checked(/Hide salary From Candidate/i);
    const prefixOff = await disabled(/Prefix/i);
    const suffixOff = await disabled(/Suffix/i);
    const closingOff = await f.closingDate.isDisabled().catch(() => null);
    // 3. Job Title, 4. Cancel
    await fill(d, /Job Title/i, 'QA Auto cancel job');
    await f.cancelButton.click();
    await pause(page, 2000);
    const created = [];
    for (const tab of TABS) { await jobs.openTab(tab); created.push(...(await tableRows(page)).filter((r) => r.includes('QA Auto cancel job'))); }
    const labels = ['Job Title', 'Employement Type', 'ATS Job Type', 'Auto-Generate Job ID', 'Prefix', 'Format', 'Suffix', 'Location', 'No of Vacancies', 'Job Description', 'Job Details', 'Key Skills', 'Work Experience in Year(s) From', 'To', 'Fresher', 'Annual Salary Range From', 'Hide salary From Candidate', 'Industry', 'Sub Industry', 'Department', 'Sub Department', 'Qualification', 'Sub Qualification', 'Opening Date', 'Closing Date', 'Company Details', 'Company Location', 'Job Priority', 'Recruiter', 'Hiring Manager', 'Cancel', 'Add'];
    const missing = labels.filter((l) => !t.includes(l));
    actual(`Missing labels: ${missing.join(', ') || 'none'}; Auto-Generate ticked ${auto}; Prefix/Suffix disabled ${prefixOff}/${suffixOff}; Fresher ${fresher}; Hide salary ${hide}; Closing Date disabled ${closingOff}; "QA Auto cancel job" rows after Cancel ${created.length}.`);
    expect(missing).toEqual([]);
    expect(auto).toBe(true);
    expect(prefixOff).toBe(true);
    expect(suffixOff).toBe(true);
    expect(fresher).toBe(true);
    expect(hide).toBe(true);
    expect(closingOff).toBe(true);
    expect(created.length).toBe(0);
  });

  test('E2E-ATS-009 Dropdown options and their sources @e2e @ats @prod-safe', async ({ page }) => {
    expected('Employement Type: 6 options; ATS Job Type = the ATS Policy job types (DEP-391); Location: countries; Company Location: the branches (same-name branches listed twice, ATS-BR-009); Industry: 18 values; Department e.g. Operations, IT; Qualification Graduation, Post Graduation; Job Priority High, Medium, Low; Recruiter and Hiring Manager: every active employee (ATS-BR-008).');
    // Policy job types (DEP-391)
    await open(page, 'ATS Policy', '/app/ATS/atspolicy');
    const policyTypes = (await tableRows(page)).map((r) => r.split(/\s+-|\s{2,}/)[0].trim()).filter((r) => r && !/No data/i.test(r));
    const f = new AddJobForm(page);
    await open(page, 'Jobs', JOBS, { login: false });
    await new JobsPage(page).openAddJob(2500);
    const d = f.form;
    // 1. Each dropdown
    const o = {};
    for (const [k, l] of [['emp', /Employement Type/i], ['type', /ATS Job Type/i], ['loc', /^Location/i], ['branch', /Company Location/i], ['ind', /^Industry/i], ['dept', /^Department/i], ['qual', /^Qualification/i], ['prio', /Job Priority/i], ['rec', /Recruiter/i], ['mgr', /Hiring Manager/i]]) o[k] = await optionsOf(page, d, l);
    // 2. Cancel
    await f.cancelButton.click().catch(() => page.keyboard.press('Escape'));
    actual(`Employement Type ${o.emp.length}: ${o.emp.join(', ')}; ATS Job Type ${o.type.join(', ')} (policy: ${policyTypes.join(', ')}); Location ${o.loc.length} (India ${o.loc.includes('India')}); Company Location ${o.branch.join(', ')}; Industry ${o.ind.length}; Department ${o.dept.slice(0, 6).join(', ')}…; Qualification ${o.qual.join(', ')}; Priority ${o.prio.join(', ')}; Recruiter ${o.rec.length}, Hiring Manager ${o.mgr.length}.`);
    expect(o.emp.length).toBe(6);
    for (const e of ['Full Time', 'Part Time']) expect(o.emp.join('|')).toContain(e);
    for (const p of policyTypes) expect(o.type.join('|')).toContain(p);
    expect(o.loc).toContain('India');
    expect(o.ind.length).toBe(18);
    expect(o.ind).toEqual(expect.arrayContaining(['3D Printing', 'AI/ML']));
    expect(o.dept).toEqual(expect.arrayContaining(['Operations', 'IT']));
    expect(o.qual).toEqual(expect.arrayContaining(['Graduation', 'Post Graduation']));
    expect([...o.prio].sort()).toEqual(['High', 'Low', 'Medium']);
    expect(o.rec.length).toBeGreaterThan(0);
    expect(o.mgr).toEqual(o.rec);
  });

  test('E2E-ATS-010 Sub lists before and after choosing the parent @e2e @ats @prod-safe', async ({ page }) => {
    expected('Before a parent is chosen each sub list shows the parent list\'s values (ATS-BR-007, observed); after choosing Industry "AI/ML", Department "IT", Qualification "Graduation" each sub list shows that parent\'s sub-values (content recorded).');
    const f = new AddJobForm(page);
    await open(page);
    await new JobsPage(page).openAddJob(2500);
    const d = f.form;
    const pairs =[[/^Industry/i, /Sub Industry/i, 'AI/ML'], [/^Department/i, /Sub Department/i, 'IT'], [/^Qualification/i, /Sub Qualification/i, 'Graduation']];
    const out = [];
    for (const [parent, sub, value] of pairs) {
      // 1. Sub list without a parent
      const parentOpts = await optionsOf(page, d, parent);
      const before = await optionsOf(page, d, sub);
      // 2. Choose the parent, 3. reopen the sub list
      await choose(d, parent, value);
      const after = await optionsOf(page, d, sub);
      out.push({ value, sameAsParent: JSON.stringify(before) === JSON.stringify(parentOpts), after });
    }
    await f.cancelButton.click().catch(() => page.keyboard.press('Escape'));
    actual(out.map((r) => `${r.value}: sub list before = parent values ${r.sameAsParent}; after: ${r.after.slice(0, 8).join(', ')}`).join('; '));
    for (const r of out) expect(r.sameAsParent).toBe(true);
  });

  test('E2E-ATS-011 Empty form, date rules and rich inputs @e2e @ats @negative @prod-safe', async ({ page }) => {
    expected('Empty Add: no job, no message; red borders on Location, No of Vacancies, Job Description, Industry, Department, Qualification, Opening / Closing Date, Company Location, Job Priority, Recruiter, Hiring Manager (ATS-VR-001; un-outlined * fields recorded). Closing Date disabled before Opening Date; a past Opening Date accepted and earlier days disabled in Closing Date (ATS-VR-002); Key Skills chips add / remove; lists formatted; Fresher / Hide salary effect recorded (OI-523).');
    const f = new AddJobForm(page);
    await open(page);
    await new JobsPage(page).openAddJob(2500);
    const d = f.form;
    // 1. Add with an empty form
    const msg = await clickAndRead(d, /^Add$/i, 8000);
    const red = await redFields(d);
    const outlined = await d.locator('input, textarea, button, [contenteditable]').evaluateAll((els) => els.filter((e) => /239, 68, 68|220, 38, 38|255, 0, 0/.test(getComputedStyle(e).borderColor)).map((e) => {
      const l = e.closest('div')?.parentElement?.querySelector('label'); return (l?.innerText || e.getAttribute('placeholder') || e.tagName).trim();
    }));
    // 2. Closing Date before Opening Date
    const closingOff = await f.closingDate.isDisabled().catch(() => null);
    // 3. Past Opening Date, then Closing Date
    const past = addDays(new Date(), -5);
    await pickDate(page, f.openingDate, past);
    await f.closingDate.click();
    const cal = page.locator('[role=dialog]').last();
    const earlierDisabled = await cal.locator(`button[aria-label*="${require('../../utils/datePicker').dayLabel(addDays(past, -1))}"]`).first().isDisabled().catch(() => null);
    await page.keyboard.press('Escape');
    // 4. Key Skills chips
    const skills = f.keySkills;
    for (const s of ['Selenium', 'API']) { await skills.fill(s); await skills.press('Enter'); }
    const chips = await d.getByText(/^(Selenium|API)$/).count();
    await d.getByText('API', { exact: true }).locator('xpath=following::*[self::button or self::svg][1]').first().click().catch(() => {});
    const chipsAfter = await d.getByText(/^(Selenium|API)$/).count();
    // 5. Ordered and bullet lists in Job Description
    const editor = f.description;
    await editor.click();
    await f.orderedListButton.click().catch(() => {});
    await page.keyboard.type('QA one'); await page.keyboard.press('Enter');
    await f.bulletListButton.click().catch(() => {});
    await page.keyboard.type('QA two');
    const lists = await editor.evaluate((e) => ({ ol: e.querySelectorAll('ol').length, ul: e.querySelectorAll('ul').length }));
    // 6. Fresher / Hide salary
    const fresher = f.byLabel(/Fresher/i);
    await fresher.click().catch(() => {}); const expAfterUntick = await f.byLabel(/Experience.*From|Year\(s\) From/i).isEnabled().catch(() => null);
    await fresher.click().catch(() => {}); const expWithFresher = await f.byLabel(/Experience.*From|Year\(s\) From/i).isEnabled().catch(() => null);
    await f.byLabel(/Hide salary/i).click().catch(() => {}); await f.byLabel(/Hide salary/i).click().catch(() => {});
    // 7. Cancel
    await f.cancelButton.click().catch(() => page.keyboard.press('Escape'));
    actual(`Empty Add: message "${msg || 'none'}", red fields ${red} (${outlined.join(', ')}); Closing disabled before Opening ${closingOff}; past Opening accepted, earlier day disabled in Closing ${earlierDisabled}; chips ${chips} → after remove ${chipsAfter}; lists ${JSON.stringify(lists)}; Experience enabled unticked/ticked Fresher ${expAfterUntick}/${expWithFresher} (OI-523). Nothing saved.`);
    expect(msg).toBe('');
    expect(red).toBeGreaterThanOrEqual(12);
    expect(closingOff).toBe(true);
    expect(earlierDisabled).toBe(true);
    expect(chips).toBe(2);
    expect(chipsAfter).toBe(1);
    expect(lists.ol).toBeGreaterThan(0);
    expect(lists.ul).toBeGreaterThan(0);
  });

  test('E2E-ATS-012 Create a job (happy path) @e2e @ats', async ({ page }) => {
    expected('Toast "Job Added Successfully" (currently shown twice); the form closes; Pending lists the job with Job ID, Title, Priority High, Opening / Closing Date (DD/MM/YYYY), Status Pending (ATS-BR-002); the pencil shows the default rounds (ATS-BR-005).');
    await signIn(page, 'qaAdmin');
    // 1–8. Add Job, fill every field, Add
    const opening = new Date();
    const closing = addDays(new Date(), 30);
    const { title, jobId, message } = await createJob(page, 'Test Analyst', { opening, closing });
    const formOpen = await dialog(page).isVisible().catch(() => false);
    const jobs = new JobsPage(page);
    const edit = new EditJobPage(page);
    await open(page, 'Jobs', JOBS, { login: false });
    await jobs.openTab('Pending');
    const row = (await tableRows(page)).find((r) => r.includes(title)) || '';
    if (row) saveState(S, { job: title, jobId });
    const toastCount = (message.match(/Job Added Successfully/gi) || []).length;
    let rounds = '';
    if (row && await jobs.openEdit(title)) {
      await edit.settingsOrProcessTab.click().catch(() => {});
      await pause(page, 1500);
      rounds = await edit.mainText();
      await page.keyboard.press('Escape');
    }
    actual(`Toast "${message || 'none'}" (${toastCount}×; shown twice currently); form open ${formOpen}; Pending row "${row || 'not found'}"; Job ID from popup "${jobId}"; default rounds shown: Applicants ${rounds.includes('Applicants')}, Shortlist ${rounds.includes('Shortlist')}, Push to On-Boarding ${/Push to On-?Boarding/.test(rounds)}.`);
    expect(message).toMatch(/Job Added Successfully/i);
    expect(formOpen).toBe(false);
    expect(row).toContain(title);
    expect(row).toMatch(/High/);
    expect(row).toContain(ddmmyyyy(opening));
    expect(row).toContain(ddmmyyyy(closing));
    expect(row).toMatch(/Pending/);
    if (jobId) expect(row).toContain(jobId);
    expect(rounds).toMatch(/Applicants/);
    expect(rounds).toMatch(/Shortlist/);
    expect(rounds).toMatch(/Push to On-?Boarding/);
  });

  // ---------------- ATS-P-01-M2 Auto-Generate Job ID ----------------

  test('E2E-ATS-013 The Job ID popup proposes the next ID in the series @e2e @ats', async ({ page }) => {
    expected('Popup "Auto-Generate Job ID" shows "Auto-Generated ID:" with the next number (ATS-BR-001, DEP-390); clicking it fills Format, Prefix / Suffix stay empty and disabled; the Jobs list shows that Job ID; the next Add Job proposes the following number.');
    await signIn(page, 'qaAdmin');
    // 1–3. Add Job › ATS Job Type Full Time › read the popup › click the ID
    const jobs = new JobsPage(page);
    const f = new AddJobForm(page);
    await open(page, 'Jobs', JOBS, { login: false });
    await jobs.openAddJob(2000);
    const d = f.form;
    await choose(d, /ATS Job Type/i, 'Full Time').catch(() => choose(d, /ATS Job Type/i));
    const popup = f.jobIdPopup;
    const popupText = await text(popup);
    const first = (popupText.match(/Auto-Generated ID:\s*(\S+)/i) || [])[1] || '';
    await popup.getByText(first, { exact: true }).last().click().catch(() => {});
    const format = await f.byLabel(/Format/i).inputValue().catch(() => '');
    const prefix = await f.byLabel(/Prefix/i).inputValue().catch(() => '');
    const prefixOff = await f.byLabel(/Prefix/i).isDisabled().catch(() => null);
    const suffixOff = await f.byLabel(/Suffix/i).isDisabled().catch(() => null);
    await f.cancelButton.click().catch(() => page.keyboard.press('Escape'));
    // 4. Complete and Add
    const { title, jobId } = await createJob(page, 'Series Check');
    await open(page, 'Jobs', JOBS, { login: false });
    await jobs.openTab('Pending');
    const row = (await tableRows(page)).find((r) => r.includes(title)) || '';
    // 5. Another Add Job, same job type
    await jobs.openAddJob(2000);
    await choose(f.form, /ATS Job Type/i, 'Full Time').catch(() => choose(f.form, /ATS Job Type/i));
    const nextText = await text(f.jobIdPopup);
    const next = (nextText.match(/Auto-Generated ID:\s*(\S+)/i) || [])[1] || '';
    await page.keyboard.press('Escape');
    await f.cancelButton.click().catch(() => {});
    const num = (s) => Number((s.match(/(\d+)/) || [])[1] ?? NaN);
    actual(`Popup "${popupText}"; proposed ${first}; Format "${format}", Prefix "${prefix}", Prefix/Suffix disabled ${prefixOff}/${suffixOff}; created ${title} with ${jobId}; row "${row}"; next proposal ${next}.`);
    expect(popupText).toMatch(/Auto-Generated ID:/);
    expect(first).not.toBe('');
    expect(format).toMatch(/\d+/);
    expect(prefix).toBe('');
    expect(prefixOff).toBe(true);
    expect(suffixOff).toBe(true);
    expect(row).toContain(jobId);
    expect(num(next)).toBe(num(jobId) + 1);
  });

  test('E2E-ATS-014 Untick Auto-Generate Job ID @e2e @ats @prod-safe', async ({ page }) => {
    expected('Whether a manual Job ID can be entered and whether it is checked for uniqueness is recorded (not documented); no crash, and no job is created on Cancel.');
    const jobs = new JobsPage(page);
    const form = new AddJobForm(page);
    await open(page);
    const before = [];
    for (const t of TABS) { await jobs.openTab(t); before.push(...(await tableRows(page))); }
    await jobs.openAddJob(2000);
    // 1. Untick
    await form.byLabel(/Auto-Generate Job ID/i).click();
    // 2. Prefix / Format / Suffix
    const typed = {};
    for (const [l, v] of [[/Prefix/i, 'QA-'], [/Format/i, '99'], [/Suffix/i, '-Z']]) {
      const f = form.byLabel(l);
      await f.fill(v).catch(() => {});
      typed[String(l)] = await f.inputValue().catch(() => 'not editable');
    }
    const errors = await jobs.errorTexts.count();
    // 3. Cancel
    await form.cancelButton.click();
    await pause(page, 2000);
    const after = [];
    for (const t of TABS) { await jobs.openTab(t); after.push(...(await tableRows(page))); }
    actual(`Manual ID fields after untick: ${JSON.stringify(typed)} (recorded; uniqueness not tried); error texts ${errors}; rows ${before.length} → ${after.length}.`);
    expect(errors).toBe(0);
    expect(after.length).toBe(before.length);
  });

  // ---------------- status tabs (need the job from ATS-012) ----------------

  test('E2E-ATS-003 Publish a job: Pending → Active, offered to applicants @e2e @ats', async ({ page }) => {
    expected('Toast "Status Updated Successfully"; the job leaves Pending, is listed under Active and is offered in Applying For (DEP-395, ATS-BR-010).');
    await signIn(page, 'qaAdmin');
    const jobs = new JobsPage(page);
    const job = await runJob(page);
    await open(page, 'Jobs', JOBS, { login: false });
    // 1. Pending › Status = Active
    const msg = await jobs.setStatus(job, 'Active');
    // 2. Active tab
    const tabs = await jobs.tabsOf(job);
    // 3. Applying For
    const offered = (await applyingFor(page)).some((o) => o.includes(job));
    actual(`Toast "${msg || 'none'}"; listed under ${tabs.join(', ') || 'none'}; offered in Applying For ${offered}.`);
    expect(msg).toMatch(/Status Updated Successfully/i);
    expect(tabs).toEqual(['Active']);
    expect(offered).toBe(true);
  });

  test('E2E-ATS-004 Pause a job; it is withdrawn from Applying For @e2e @ats', async ({ page }) => {
    expected('"Status Updated Successfully" each time; the job is listed under Paused and not offered in Applying For; after going back to Active it is offered again.');
    await signIn(page, 'qaAdmin');
    const jobs = new JobsPage(page);
    const job = await runJob(page);
    await open(page, 'Jobs', JOBS, { login: false });
    if (!(await jobs.tabsOf(job)).includes('Active')) await jobs.setStatus(job, 'Active');
    // 1. Status = Paused
    const m1 = await jobs.setStatus(job, 'Paused');
    // 2. Paused tab
    const tabs = await jobs.tabsOf(job);
    // 3. Applying For
    const offeredPaused = (await applyingFor(page)).some((o) => o.includes(job));
    // 4. Back to Active
    await open(page, 'Jobs', JOBS, { login: false });
    const m2 = await jobs.setStatus(job, 'Active');
    const offeredActive = (await applyingFor(page)).some((o) => o.includes(job));
    actual(`Paused: "${m1 || 'none'}", listed under ${tabs.join(', ')}, offered ${offeredPaused}; Active again: "${m2 || 'none'}", offered ${offeredActive}.`);
    expect(m1).toMatch(/Status Updated Successfully/i);
    expect(tabs).toEqual(['Paused']);
    expect(offeredPaused).toBe(false);
    expect(m2).toMatch(/Status Updated Successfully/i);
    expect(offeredActive).toBe(true);
  });

  test('E2E-ATS-005 No automatic expiry after the Closing Date @e2e @ats', async ({ page }) => {
    expected('A paused job whose Closing Date has passed is still under Paused and not under Expired (observed, ATS-BR-003). Intended rule unclear (OI-522): recorded, not a defect.');
    await signIn(page, 'qaAdmin');
    // Precondition: a paused QA job with past dates (opening 10 days ago, closing yesterday)
    const { title, message } = await createJob(page, 'Past Closing', { opening: addDays(new Date(), -10), closing: addDays(new Date(), -1) });
    const jobs = new JobsPage(page);
    await open(page, 'Jobs', JOBS, { login: false });
    const paused = await jobs.setStatus(title, 'Paused').catch((e) => `not set (${e.message.slice(0, 40)})`);
    // 1–2. Paused and Expired tabs (the day after the Closing Date)
    const tabs = await jobs.tabsOf(title);
    actual(`Created "${message || 'none'}"; paused "${paused || 'none'}"; listed under ${tabs.join(', ') || 'none'} the day after the Closing Date (OI-522, recorded).`);
    expect(tabs).toContain('Paused');
    expect(tabs).not.toContain('Expired');
  });

  test('E2E-ATS-006 Expire a job by hand @e2e @ats', async ({ page }) => {
    expected('"Status Updated Successfully"; the job is listed under Expired only and is not offered in Applying For.');
    await signIn(page, 'qaAdmin');
    // Precondition: a QA job in Paused (a separate job, so the run job stays usable)
    const { title } = await createJob(page, 'Expire');
    const jobs = new JobsPage(page);
    await open(page, 'Jobs', JOBS, { login: false });
    await jobs.setStatus(title, 'Paused');
    // 1. Status = Expired
    const msg = await jobs.setStatus(title, 'Expired');
    // 2. Expired tab
    const tabs = await jobs.tabsOf(title);
    // 3. Applying For
    const offered = (await applyingFor(page)).some((o) => o.includes(title));
    actual(`Toast "${msg || 'none'}"; listed under ${tabs.join(', ')}; offered ${offered}.`);
    expect(msg).toMatch(/Status Updated Successfully/i);
    expect(tabs).toEqual(['Expired']);
    expect(offered).toBe(false);
  });

  // ---------------- ATS-P-01-M3 Edit Job / ATS-P-01-M4 Add Round ----------------

  // not @prod-safe (30-Nov-2026): it tries to drag a round to a new position, which would change data if HRMNest allowed it
  test('E2E-ATS-015 Edit Job: Job Description section and default rounds @e2e @ats', async ({ page }) => {
    expected('Job Description shows the saved values and Update; Selection Process lists 01 Applicants, 02 Shortlist, 03 Push to On-Boarding, each with Interviewer = the job\'s Recruiter (ATS-BR-005), edit and delete icons, plus an add-round control; rounds cannot be re-ordered (ATS-BR-006).');
    const { job } = readState(S);
    test.skip(!job, 'Needs the QA job from E2E-ATS-012 in this run.');
    const edit = new EditJobPage(page);
    await open(page);
    // 1. Pencil
    expect(await new JobsPage(page).openEdit(job)).toBe(true);
    // 2. Job Description
    await edit.openJobDescription();
    await pause(page, 1500);
    const jd = await text(edit.form);
    const update = await edit.updateButtons.count();
    const titleValue = await edit.jobTitle.inputValue().catch(() => '');
    // 3. Job Settings › Selection Process
    await edit.openSelectionProcess();
    const rounds = await edit.mainText();
    const order = ['Applicants', 'Shortlist', 'Push to On'].map((r) => rounds.indexOf(r));
    const recruiterShown = RECRUITER ? (rounds.match(new RegExp(esc(RECRUITER), 'g')) || []).length : null;
    // 4. Try to drag a round
    const items = page.getByText(/^0?2\b|Shortlist/).first();
    await items.dragTo(page.getByText(/Applicants/).first()).catch(() => {});
    await pause(page, 1000);
    const after = await edit.mainText();
    const orderAfter = ['Applicants', 'Shortlist', 'Push to On'].map((r) => after.indexOf(r));
    actual(`Job Title prefilled "${titleValue}"; Update ${update}; rounds text order ${order.join(',')} → after drag ${orderAfter.join(',')}; Recruiter shown ${recruiterShown ?? 'not checked (no E2E_ATS_RECRUITER_NAME)'}× ; JD excerpt ${jd.slice(0, 120)}.`);
    expect(titleValue).toBe(job);
    expect(update).toBeGreaterThan(0);
    expect(order.every((i) => i >= 0)).toBe(true);
    expect(order[0]).toBeLessThan(order[1]);
    expect(order[1]).toBeLessThan(order[2]);
    if (recruiterShown !== null) expect(recruiterShown).toBeGreaterThanOrEqual(3);
    expect(orderAfter[0]).toBeLessThan(orderAfter[1]);
    expect(orderAfter[1]).toBeLessThan(orderAfter[2]);
  });

  test('E2E-ATS-016 Update the job description @e2e @ats', async ({ page }) => {
    expected('Saved (message recorded, OI-534); the list shows Priority Medium and the form shows 3 vacancies.');
    await signIn(page, 'qaAdmin');
    const jobs = new JobsPage(page);
    const edit = new EditJobPage(page);
    const job = await runJob(page);
    await open(page, 'Jobs', JOBS, { login: false });
    await jobs.openEdit(job);
    await edit.openJobDescription();
    const d = edit.form;
    // 1. Vacancies 3, Priority Medium
    await fill(d, /No of Vacancies/i, '3');
    await choose(d, /Job Priority/i, 'Medium');
    // 2. Update
    const msg = await clickAndRead(d, /^Update$/i, 20_000);
    // 3. Reopen and the list
    await open(page, 'Jobs', JOBS, { login: false });
    let row = '';
    for (const t of TABS) { await jobs.openTab(t); row = (await tableRows(page)).find((r) => r.includes(job)) || row; if (row) break; }
    await jobs.openEdit(job);
    await edit.openJobDescription();
    const vac = await edit.vacancies.inputValue().catch(() => '');
    actual(`Message "${msg || 'none'}" (OI-534); list row "${row}"; vacancies in form "${vac}".`);
    expect(row).toMatch(/Medium/);
    expect(vac).toBe('3');
  });

  test('E2E-ATS-017 Edit a round @e2e @ats', async ({ page }) => {
    expected('Round 02 Shortlist shows the new Interviewer (message recorded, OI-534); round numbers unchanged.');
    await signIn(page, 'qaAdmin');
    const edit = new EditJobPage(page);
    const job = await runJob(page);
    await open(page, 'Jobs', JOBS, { login: false });
    await new JobsPage(page).openEdit(job);
    await edit.openSelectionProcess();
    const before = await edit.mainText();
    // 1. Edit icon on round 02 Shortlist
    const round = edit.round('Shortlist');
    await edit.roundEditIcon(round).click();
    const d = edit.roundDialog;
    await d.waitFor({ timeout: 20_000 });
    // 2. Another QA Auto employee as Interviewer
    const opts = await optionsOf(page, d, /Interviewer/i);
    const current = opts.find((o) => before.includes(o)) || '';
    const other = opts.find((o) => o !== current && /QA Auto/i.test(o)) || opts.find((o) => o !== current) || '';
    test.skip(!other, 'Test data: the QA Auto organisation needs a second employee to choose as Interviewer.');
    await choose(d, /Interviewer/i, other);
    // 3. Save
    const msg = await clickAndRead(d, /^(Save|Update|Add)$/i, 20_000);
    await pause(page, 1500);
    const shortlist = await text(edit.round('Shortlist'));
    const after = await edit.mainText();
    const nums = (t) => ['Applicants', 'Shortlist', 'Push to On'].map((r) => t.indexOf(r));
    actual(`Interviewer ${current || '?'} → ${other}; message "${msg || 'none'}" (OI-534); Shortlist round now "${shortlist}"; order before ${nums(before).join(',')}, after ${nums(after).join(',')}.`);
    expect(shortlist).toContain(other);
    expect(nums(after)[0]).toBeLessThan(nums(after)[1]);
    expect(nums(after)[1]).toBeLessThan(nums(after)[2]);
  });

  test('E2E-ATS-019 Add rounds, including a second Push to On-Boarding @e2e @ats', async ({ page }) => {
    expected('Selection Process offers exactly Offline Interview, Push to On-Boarding, Screening, Technical Interview, Telephonic Round, Video Interview; Interviewer lists all employees (DEP-394); each save "New Round Added Successfully"; Technical Interview becomes Round 04 after Push to On-Boarding and the second Push to On-Boarding Round 05 (ATS-BR-006).');
    await signIn(page, 'qaAdmin');
    const edit = new EditJobPage(page);
    const job = await runJob(page);
    await open(page, 'Jobs', JOBS, { login: false });
    await new JobsPage(page).openEdit(job);
    await edit.openSelectionProcess();
    const addRound = () => edit.addRoundButton;
    // 1. Add-round control
    await addRound().click();
    let d = edit.roundDialog;
    await d.waitFor({ timeout: 20_000 });
    // 2. Options
    const processes = await optionsOf(page, d, /Selection Process/i);
    const interviewers = await optionsOf(page, d, /Interviewer/i);
    // 3. Technical Interview + QA employee
    await choose(d, /Selection Process/i, 'Technical Interview');
    await chooseOr(d, /Interviewer/i, RECRUITER);
    const m1 = await clickAndRead(d, /^(Save|Add|Submit)$/i, 20_000);
    // 4. Push to On-Boarding again
    await addRound().click();
    d = edit.roundDialog;
    await d.waitFor({ timeout: 20_000 });
    await choose(d, /Selection Process/i, 'Push to On-Boarding');
    await chooseOr(d, /Interviewer/i, RECRUITER);
    const m2 = await clickAndRead(d, /^(Save|Add|Submit)$/i, 20_000);
    await pause(page, 1500);
    const rounds = await edit.mainText();
    const tech = rounds.indexOf('Technical Interview');
    const firstPush = rounds.indexOf('Push to On');
    const secondPush = rounds.indexOf('Push to On', firstPush + 1);
    if (/Success/i.test(m1 + m2)) { saveState(S, { addedRound: 'Technical Interview' }); test.info().annotations.push({ type: 'Created data', description: `Rounds Technical Interview + Push to On-Boarding on ${job}` }); }
    actual(`Selection Process ${processes.join(', ')}; Interviewers ${interviewers.length}; saves "${m1 || 'none'}" / "${m2 || 'none'}"; positions: first Push ${firstPush}, Technical ${tech}, second Push ${secondPush}.`);
    expect([...processes].sort()).toEqual(['Offline Interview', 'Push to On-Boarding', 'Screening', 'Technical Interview', 'Telephonic Round', 'Video Interview']);
    expect(interviewers.length).toBeGreaterThan(0);
    expect(m1).toMatch(/New Round Added Successfully/i);
    expect(m2).toMatch(/New Round Added Successfully/i);
    expect(tech).toBeGreaterThan(firstPush);
    expect(secondPush).toBeGreaterThan(tech);
  });

  test('E2E-ATS-018 Delete a round @e2e @ats', async ({ page }) => {
    needsYes('E2E-ATS-018', 'delete: removes the QA-added Technical Interview round of the QA job');
    expected('The QA-added round is removed (confirmation and message recorded, OI-534); the remaining rounds keep their order.');
    const { job, addedRound } = readState(S);
    test.skip(!job || !addedRound, 'Needs the round added by E2E-ATS-019 in this run.');
    const edit = new EditJobPage(page);
    await open(page);
    await new JobsPage(page).openEdit(job);
    await edit.openSelectionProcess();
    // 1. Delete icon on the added round
    const round = edit.round(addedRound);
    await edit.roundDeleteIcon(round).click();
    // 2. Confirm if asked
    const confirm = edit.confirmDialog;
    const confirmText = await confirm.isVisible().catch(() => false) ? await text(confirm) : 'no confirmation';
    const mark = await startToasts(page);
    await edit.confirmDeleteButton.click({ timeout: 5000 }).catch(() => {});
    const msg = await toastTexts(page, mark, 20_000);
    await pause(page, 1500);
    const rounds = await edit.mainText();
    const order = ['Applicants', 'Shortlist', 'Push to On'].map((r) => rounds.indexOf(r));
    actual(`Confirmation "${confirmText}"; message "${msg || 'none'}" (OI-534); "${addedRound}" still shown ${rounds.includes(addedRound)}; order ${order.join(',')}.`);
    expect(rounds).not.toContain(addedRound);
    expect(order[0]).toBeLessThan(order[1]);
    expect(order[1]).toBeLessThan(order[2]);
  });

  test('E2E-ATS-020 Required fields in Add Round @e2e @ats @negative @prod-safe', async ({ page }) => {
    expected('Blank, Selection-Process-only and Interviewer-only saves are refused; no round added (message recorded, OI-534; ATS-VR-005).');
    const { job } = readState(S);
    test.skip(!job, 'Needs the QA job from E2E-ATS-012 in this run.');
    const edit = new EditJobPage(page);
    await open(page);
    await new JobsPage(page).openEdit(job);
    await edit.openSelectionProcess();
    const before = await edit.mainText();
    const results = [];
    for (const [label, proc, who] of [['blank', false, false], ['process only', true, false], ['interviewer only', false, true]]) {
      await edit.addRoundButton.click();
      const d = edit.roundDialog;
      await d.waitFor({ timeout: 20_000 });
      if (proc) await choose(d, /Selection Process/i, 'Screening').catch(() => {});
      if (who) await choose(d, /Interviewer/i).catch(() => {});
      const msg = await clickAndRead(d, /^(Save|Add|Submit)$/i, 8000).catch(() => 'button disabled');
      results.push(`${label}: "${msg || 'none'}"`);
      if (await d.isVisible().catch(() => false)) await page.keyboard.press('Escape');
      await page.waitForTimeout(800);
    }
    const after = await edit.mainText();
    actual(`${results.join('; ')} (OI-534); rounds text unchanged ${after === before}.`);
    for (const r of results) expect(r).not.toMatch(/Success/i);
    expect((after.match(/Screening/g) || []).length).toBe((before.match(/Screening/g) || []).length);
  });
});
