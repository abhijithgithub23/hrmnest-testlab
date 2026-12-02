// ------------------------------------------------------------------
// Page objects: ATS (Recruitment) — manual chapter C08_Recruitment_ATS.
//  • Jobs            ATS-P-01     /app/ATS/jobs : ⓘ help, + Add Job, tabs Active · Paused · Expired ·
//    Pending, columns Job ID · Title · Priority · Opening Date · Closing Date · Status; each row has a
//    Status dropdown and a pencil (Edit Job).
//  • Add Job         ATS-P-01-M1  (form in a dialog or the page): Job Title* … Hiring Manager*,
//    Opening / Closing Date pickers, Job Description editor, Key Skills chips, Cancel / Add.
//  • Job ID popup    ATS-P-01-M2  "Auto-Generate Job ID" — "Auto-Generated ID: <next>".
//  • Edit Job        ATS-P-01-M3  Job Description (Update) and Job Settings › Selection Process (rounds).
//  • Add Round       ATS-P-01-M4  Selection Process*, Interviewer*.
//  • ATS Policy      ATS-P-02     /app/ATS/atspolicy : mail auto-upload toggle (READ ONLY — never
//    clicked), + Add ATS Policy, columns Job Type · Series Format.
//  • Add ATS Policy  ATS-P-02-M1  Job Type*, Prefix, Format*, Suffix, Result (read-only), Cancel / Add.
//  • Applicants      ATS-P-03     /app/ATS/applicants : Bulk Upload History, + Add Applicant,
//    All Applicants · Shortlists · Push to On-Boarding, Customize Table.
//  • Add Applicant   ATS-P-03-M1  Upload File / Upload Zip, Applying For, Referrals, Source, résumé.
//  • Bulk Upload History ATS-P-03-M2, Customize Table ATS-P-03-M3.
// Locators are kept exactly as the specs used them (moved, not changed).
// ------------------------------------------------------------------
const { dialog, fill, choose, startToasts, toastTexts, tableRows } = require('../utils/sanity');
const { pickDate, addDays } = require('../utils/datePicker');
const { pause } = require('../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

/** Visible text of a locator, whitespace collapsed ('' when it cannot be read). */
const textOf = async (loc) => ((await loc.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();

/** Job status tabs, in screen order. */
const JOB_TABS = ['Active', 'Paused', 'Expired', 'Pending'];

class JobsPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.helpIcon = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) svg').first();
    this.helpText = page.getByText(/Create, manage, and track job postings and openings/i);
    this.addJobButtons = page.getByRole('button', { name: /Add Job/i });
    this.addJobButton = this.addJobButtons.first();
    this.noData = page.getByText('No data found!');
    this.errorTexts = page.getByText(/something went wrong|error/i);
    this.statusConfirm = page.getByRole('button', { name: /^(Yes|Confirm)$/ }).last();
  }

  /** A status tab (Active / Paused / Expired / Pending …) by its exact text. */
  tab(name) { return this.page.getByText(name, { exact: true }).first(); }

  async openTab(name, waitMs = 2500) {
    await this.tab(name).click();
    await this.page.waitForTimeout(waitMs);
  }

  /** The first table row containing the text (or matching the regex). */
  row(title) { return this.page.locator('tbody tr').filter({ hasText: title }).first(); }

  /** A row's native Status select (when the build renders one). */
  statusSelect(row) { return row.locator('select').first(); }

  /** A row's Status dropdown when rendered as a combobox. */
  statusCombobox(row) { return row.getByRole('combobox').first(); }

  /** Status / menu option in the open list, by regex. */
  menuOption(re) { return this.page.locator('[cmdk-item], [role=option], [role=menuitem]').filter({ hasText: re }).first(); }

  /** Edit Job pencil on a row (last icon / button). */
  editIcon(row) { return row.locator('svg, button').last(); }

  /** Status controls in a row (native select or combobox). */
  rowStatusControls(row) { return row.locator('select, [role=combobox]'); }

  /** Action icons in a row's last cell. */
  rowActionIcons(row) { return row.locator('td:last-child svg, td:last-child button'); }

  /** Clicks + Add Job; waits waitMs when given. */
  async openAddJob(waitMs = 0) {
    await this.addJobButton.click();
    if (waitMs) await this.page.waitForTimeout(waitMs);
  }

  /** Which Jobs tabs list the job. */
  async tabsOf(title) {
    const found = [];
    for (const t of JOB_TABS) { await this.openTab(t); if ((await tableRows(this.page)).some((r) => r.includes(title))) found.push(t); }
    return found;
  }

  /** The job row's Status dropdown → status; returns the toast. */
  async setStatus(title, status) {
    const page = this.page;
    for (const t of JOB_TABS) {
      await this.openTab(t);
      const row = this.row(title);
      if (!(await row.count())) continue;
      const mark = await startToasts(page);
      const sel = this.statusSelect(row);
      if (await sel.count()) await sel.selectOption({ label: status });
      else {
        await this.statusCombobox(row).click().catch(() => row.getByText(t, { exact: true }).last().click());
        await this.menuOption(new RegExp(`^\\s*${status}\\s*$`, 'i')).click();
      }
      await this.statusConfirm.click({ timeout: 3000 }).catch(() => {});
      return toastTexts(page, mark, 15_000);
    }
    throw new Error(`Job "${title}" not found in any tab`);
  }

  /** Edit Job: pencil on the job's row (any tab). */
  async openEdit(title) {
    for (const t of JOB_TABS) {
      await this.openTab(t);
      const row = this.row(title);
      if (await row.count()) { await this.editIcon(row).click(); await pause(this.page, 3000); return true; }
    }
    return false;
  }
}

class AddJobForm {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    /** The Add Job form: a dialog, or the page itself. */
    this.form = dialog(page).or(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))')).first();
    this.datePickers = this.form.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ });
    this.openingDate = this.datePickers.nth(0);
    this.closingDate = this.datePickers.nth(1);
    this.description = this.form.locator('[contenteditable=true]').first();
    this.keySkills = this.form.getByLabel(/Key Skills/i).first().or(this.form.getByPlaceholder(/Skill/i).first()).first();
    this.orderedListButton = this.form.getByRole('button', { name: /ordered|numbered|ol/i }).first();
    this.bulletListButton = this.form.getByRole('button', { name: /bullet|unordered|ul/i }).first();
    this.atsJobTypeOpener = this.form.getByText(/ATS Job Type/i).first().locator('xpath=following::*[@role="combobox" or self::button or self::select][1]');
    this.cancelButton = this.form.getByRole('button', { name: /^Cancel$/i }).last();
    this.addButton = this.form.getByRole('button', { name: /^Add$/i }).last();
    /** ATS-P-01-M2 popup. */
    this.jobIdPopup = page.locator('[role=dialog]').filter({ hasText: /Auto-Generate Job ID/i }).last();
  }

  /** A checkbox / input of the form by its label (first match). */
  byLabel(label) { return this.form.getByLabel(label).first(); }

  /**
   * Fills every Add Job field (ATS-012 data). Opening / closing dates and ATS Job Type may be given;
   * Recruiter / Hiring Manager = the given names, else the first offered option. Returns the Job ID
   * clicked in the Auto-Generate Job ID popup ('' when no popup).
   */
  async fillFull(title, { opening = new Date(), closing = addDays(new Date(), 30), jobType = 'Full Time' } = {}, { recruiter = '', manager = '' } = {}) {
    const page = this.page;
    const d = this.form;
    await fill(d, /Job Title/i, title);
    await choose(d, /Employement Type|Employment Type/i, 'Full Time Permanent').catch(() => choose(d, /Employement Type|Employment Type/i));
    await choose(d, /ATS Job Type/i, jobType).catch(() => choose(d, /ATS Job Type/i));
    // Auto-Generate Job ID popup: click the proposed ID
    let jobId = '';
    const popup = this.jobIdPopup;
    if (await popup.waitFor({ timeout: 8000 }).then(() => true).catch(() => false)) {
      const t = await textOf(popup);
      jobId = (t.match(/Auto-Generated ID:\s*(\S+)/i) || [])[1] || '';
      await popup.getByText(jobId, { exact: true }).last().click().catch(() => popup.getByRole('button').last().click());
    }
    await choose(d, /^Location/i, 'India').catch(() => choose(d, /^Location/i));
    await fill(d, /No of Vacancies/i, '2');
    const desc = this.description;
    await desc.click(); await page.keyboard.type('QA Auto job description'); await page.keyboard.press('Enter');
    await fill(d, /Job Details/i, 'QA Auto job details').catch(() => {});
    const skills = this.keySkills;
    for (const s of ['Selenium', 'API']) { await skills.fill(s); await skills.press('Enter'); }
    await fill(d, /Work Experience in Year\(s\) From|Experience.*From/i, '1').catch(() => {});
    await fill(d, /^To$|Experience.*To/i, '3').catch(() => {});
    await fill(d, /Annual Salary Range From|Salary.*From/i, '300000').catch(() => {});
    await fill(d, /Salary.*To/i, '600000').catch(() => {});
    for (const l of [/^Industry/i, /Sub Industry/i, /^Department/i, /Sub Department/i, /^Qualification/i, /Sub Qualification/i]) await choose(d, l).catch(() => {});
    const openers = this.datePickers;
    await pickDate(page, openers.nth(0), opening);
    await pickDate(page, openers.nth(1), closing);
    await fill(d, /Company Details/i, 'QA Auto company details').catch(() => {});
    await choose(d, /Company Location/i).catch(() => {});
    await choose(d, /Job Priority/i, 'High');
    await choose(d, /Recruiter/i, recruiter || undefined);
    await choose(d, /Hiring Manager/i, manager || undefined);
    return jobId;
  }

  /** Short job form (sanity / regression): title, opening and closing dates, first option of the other drop-downs. */
  async fillBasic(title, opening, closing, description) {
    const page = this.page;
    const d = this.form;
    await fill(d, /Title|Job Title/i, title);
    await pickDate(page, this.openingDate, opening);
    await pickDate(page, this.closingDate, closing);
    for (const l of [/Priority/i, /Job Type/i, /Department/i, /Designation/i, /Branch/i]) await choose(d, l).catch(() => {});
    await fill(d, /Description/i, description).catch(() => {});
    await fill(d, /Openings|Vacanc/i, '1').catch(() => {});
  }
}

class EditJobPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.main = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))');
    this.form = dialog(page).or(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))')).first();
    this.jobDescriptionTab = page.getByText(/^Job Description$/).first();
    this.jobSettingsTab = page.getByText(/Job Settings/i).first();
    this.selectionProcessTab = page.getByText(/Selection Process/i).first();
    this.settingsOrProcessTab = page.getByText(/Job Settings|Selection Process/i).first();
    this.updateButtons = page.getByRole('button', { name: /^Update$/i });
    this.jobTitle = this.form.getByLabel(/Job Title/i).first();
    this.vacancies = this.form.getByLabel(/No of Vacancies/i).first();
    /** ATS-P-01-M4 Add Round opener. */
    this.addRoundButton = page.getByRole('button', { name: /Add Round|\+\s*Round|Add/i }).last();
    /** Add / edit round modal. */
    this.roundDialog = dialog(page);
    /** Delete-round confirmation. */
    this.confirmDialog = page.locator('[role=dialog], [role=alertdialog]').last();
    this.confirmDeleteButton = this.confirmDialog.getByRole('button', { name: /^(Yes|Delete|Confirm|OK)$/i }).last();
  }

  /** A round of the Selection Process by its text. */
  round(name) { return this.main.locator('tr, li, [class*=round i]').filter({ hasText: name }).first(); }

  /** A round's edit icon (first icon / button). */
  roundEditIcon(round) { return round.locator('svg, button').first(); }

  /** A round's delete icon (last icon / button). */
  roundDeleteIcon(round) { return round.locator('svg, button').last(); }

  async openJobDescription() { await this.jobDescriptionTab.click().catch(() => {}); }

  /** Job Settings › Selection Process. */
  async openSelectionProcess() {
    await this.jobSettingsTab.click().catch(() => {});
    await this.selectionProcessTab.click().catch(() => {});
    await pause(this.page, 1500);
  }

  /** Whole page text (rounds list). */
  async mainText() { return textOf(this.main); }
}

class AtsPolicyPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.helpIcon = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) svg').first();
    this.helpText = page.getByText(/Manage applicant tracking policies and configure hiring pipeline stages/i);
    /** Label of the mail auto-upload toggle. The toggle itself is NEVER clicked. */
    this.mailToggleLabel = page.getByText(/Enable Email for auto upload of applicants from mail/i).first();
    this.addPolicyButtons = page.getByRole('button', { name: /Add ATS Policy/i });
    this.addPolicyButton = this.addPolicyButtons.first();
    /** Sanity's wider match: "Add ATS Policy" or any "Add" button (last). */
    this.addPolicyOrAddButton = page.getByRole('button', { name: /Add ATS Policy|Add/i }).last();
    this.firstRowControls = page.locator('tbody tr').first().locator('svg, button');
    // ATS-P-02-M1 Add ATS Policy modal
    this.modal = dialog(page);
    this.modalJobTypeOpener = this.modal.getByText(/Job Type/i).first().locator('xpath=following::*[@role="combobox" or self::button or self::select or self::input][1]');
    this.modalResult = this.modal.getByLabel(/Result/i).first();
    this.modalCancel = this.modal.getByRole('button', { name: /^Cancel$/i });
    this.modalAdd = this.modal.getByRole('button', { name: /^Add$/i }).last();
  }

  /** Reads the mail auto-upload toggle WITHOUT clicking it. */
  async mailToggleState() {
    const label = this.mailToggleLabel;
    const visible = await label.isVisible().catch(() => false);
    const sw = label.locator('xpath=following::*[@role="switch" or @type="checkbox"][1] | preceding::*[@role="switch" or @type="checkbox"][1]').first();
    const state = await sw.evaluate((e) => e.getAttribute('aria-checked') ?? e.getAttribute('data-state') ?? String(e.checked)).catch(() => 'not read');
    return { visible, state };
  }

  /** + Add ATS Policy; returns the modal once shown. */
  async openAddPolicy() {
    await this.addPolicyButton.click();
    const d = this.modal;
    await d.waitFor({ timeout: 30_000 });
    return d;
  }

  /** The modal's Result value (input value, else the text after the "Result" label). */
  async resultValue() {
    const d = this.modal;
    return this.modalResult.inputValue().catch(async () => textOf(d.getByText(/Result/i).first().locator('xpath=following::*[1]')));
  }
}

class ApplicantsPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.main = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))');
    this.helpIcon = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) svg').first();
    this.helpText = page.getByText(/View and manage all applicant profiles and job applications/i);
    /** The Add Applicant form: a dialog, or the page itself. */
    this.form = dialog(page).or(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))')).first();
    this.fileInput = this.form.locator('input[type=file]').first();
    /** "Select" placeholder still shown after the Applying For label. */
    this.applyingForSelect = this.form.getByText(/Applying For/i).first().locator('xpath=following::*[contains(normalize-space(.),"Select")][1]');
    this.uploadResumeTexts = this.form.getByText(/Upload Resume/i);
    this.submitButtons = this.form.getByRole('button', { name: /^(Submit|Save|Add)$/i });
    this.addApplicantButton = page.getByRole('button', { name: /Add Applicant/i }).first();
    this.shortlistsTabs = page.getByRole('tab', { name: /Shortlists/i });
    this.anyShortlist = page.getByText(/Shortlist/i).first();
    this.bulkUploadHistoryButton = page.getByRole('button', { name: /Bulk Upload History/i }).first();
    this.customizeTableButton = page.getByRole('button', { name: /Customize Table/i }).first();
    this.headerCells = page.locator('thead th');
    this.firstRow = page.locator('tbody tr').first();
    this.changeRoundButton = page.getByRole('button', { name: /Change Round|Shortlist/i }).first();
    this.shortlistOption = page.locator('[cmdk-item], [role=option], [role=menuitem]').filter({ hasText: /^\s*Shortlist\s*$/ }).first();
    this.moveConfirm = page.getByRole('button', { name: /^(Yes|Confirm|Save|Update|Move)$/i }).last();
    this.pushButton = page.getByRole('button', { name: /Push to On-?Boarding/i }).last();
    this.pushConfirm = page.getByRole('button', { name: /^(Yes|Confirm|Push)$/i }).last();
    /** Applicant page: Profile Status / Stage dropdown. */
    this.stageControl = page.getByText(/Profile Status|Stage/i).first().locator('xpath=following::*[@role="combobox"][1]');
    this.errorTexts = page.getByText(/something went wrong|error/i);
    this.somethingWrong = page.getByText(/something went wrong/i);
  }

  /** All Applicants / Shortlists / Push to On-Boarding (tab or button) by its exact text. */
  view(name) { return this.page.getByText(name, { exact: true }).first(); }

  async openView(name, waitMs) {
    await this.view(name).click();
    await this.page.waitForTimeout(waitMs);
  }

  /** The first table row containing the text. */
  row(name) { return this.page.locator('tbody tr').filter({ hasText: name }).first(); }

  /** A row's selection checkbox. */
  rowCheckbox(row) { return row.locator('[role=checkbox], input[type=checkbox]').first(); }

  /** Upload File / Upload Zip choice inside Add Applicant. */
  addOption(name) { return this.form.getByText(name, { exact: true }).first(); }

  /** Opens Add Applicant and picks the Upload File (or Upload Zip) option. */
  async openAdd(option = 'Upload File') {
    await this.addApplicantButton.click();
    await pause(this.page, 1500);
    await this.addOption(option).click().catch(() => {});
    await pause(this.page, 1000);
    return this.form;
  }

  /** Upload File: Applying For = job, Referrals (first), Source, then the résumé. Returns the toasts / progress seen. */
  async uploadResume(file, job, { waitMs = 180_000 } = {}) {
    const page = this.page;
    const d = await this.openAdd('Upload File');
    if (job) await choose(d, /Applying For/i, job).catch(() => choose(d, /Applying For/i).catch(() => {}));
    await choose(d, /Referrals/i).catch(() => {});
    await choose(d, /Source/i, 'Naukri').catch(() => {});
    const mark = await startToasts(page);
    await d.locator('input[type=file]').first().setInputFiles(file);
    const progress = [];
    const until = Date.now() + waitMs;
    while (Date.now() < until) {
      const t = await textOf(page.locator('body'));
      for (const p of ['Uploading file', 'Parsing PDF', 'The PDF is being evaluated']) if (t.includes(p) && !progress.includes(p)) progress.push(p);
      const toasts = await toastTexts(page, mark, 3000);
      if (/Success|Error|Valid Email Not Found|failed to extract|already/i.test(toasts)) return { toasts, progress };
    }
    return { toasts: await toastTexts(page, mark, 1000), progress };
  }

  /**
   * Manual applicant form (sanity / regression): name, last name, a fresh example.com e-mail, phone,
   * first option of Job / Experience / Source, then the résumé when given. Returns the form.
   */
  async fillManual(name, lastName, resume) {
    const d = this.form;
    await fill(d, /First Name|^Name/i, name);
    await fill(d, /Last Name/i, lastName).catch(() => {});
    await fill(d, /Email/i, `qa.auto.applicant.${Date.now()}@example.com`);
    await fill(d, /Phone|Mobile/i, '9876500000').catch(() => {});
    for (const l of [/Job/i, /Experience/i, /Source/i]) await choose(d, l).catch(() => {});
    if (resume) await d.locator('input[type=file]').first().setInputFiles(resume).catch(() => {});
    return d;
  }

  /** Customize Table: shows / hides Phone Number and applies. Returns the column labels offered. */
  async setPhoneNumberColumn(show) {
    const page = this.page;
    await this.customizeTableButton.click();
    await pause(page, 1500);
    const pop = dialog(page);
    const cols = (await pop.locator('label').allInnerTexts()).map((x) => x.trim()).filter(Boolean);
    const box = pop.getByLabel(/Phone Number/i).first();
    if ((await box.isChecked().catch(() => !show)) !== show) await box.click().catch(() => pop.getByText('Phone Number', { exact: true }).click());
    await pop.getByRole('button', { name: /^(Apply|Save|Update|Done|OK)$/i }).last().click().catch(() => page.keyboard.press('Escape'));
    await pause(page, 2000);
    return cols;
  }
}

module.exports = { JobsPage, AddJobForm, EditJobPage, AtsPolicyPage, ApplicantsPage, JOB_TABS, textOf };
