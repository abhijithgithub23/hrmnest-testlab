// ------------------------------------------------------------------
// Page objects: Timesheets (UserManual/Manual/C07_Timesheets.md) — 30-Nov-2026.
//  • Projects list  /app/timesheets/projects (TMS-P-01): title ⓘ "Manage projects for timesheet
//    tracking and task assignment", Search, + Project, columns Project ID · Project Name (link) ·
//    Employee Count · Start Date · End Date · Status, row Edit / Delete icons.
//  • Add / Edit Project modal (TMS-P-01-M1): Project Name*, Description*, Start Date*, End Date*
//    ("Pick a Date"), Enable (switch), Attachment (file input), Cancel / Add (Update on edit).
//  • Project detail /app/timesheets/projects/<name>/<id> (TMS-P-02): header card with a pencil,
//    tabs Details / Members / Tasks, top-right context button (Project / Members / Tasks),
//    "N Total" counter; Add / Update Member modal (Member Name, Member Role, Project Name locked);
//    Add Tasks modal (Task Name, Task Description).
//  • Timesheets list /app/timesheets/timesheets (TMS-P-03, tabs T1–T3): + Timesheet,
//    Switch to Admin View / Lead View, tabs Timesheets / Pending Approval (n), rows with
//    pencil / Recall / 👁; Recall dialog (TMS-P-04-M1).
//  • Weekly grid /addtimesheet/{week}/{employee} and /edittimesheet/{id}/{week}/{employee}
//    (TMS-P-04, M2–M3): "Week nn · …" with ‹ / ›, project rows with Add Task, task rows with
//    7 day boxes (Mon … Sun) and TOTAL, In Office Hours / Break / Overtime / Total Work Hours,
//    User / Project Lead / Admin Comments, Save Timesheet / Submit (employee),
//    Select (Approve / Reject) / Save / Export (Admin).
//  • TimesheetEntryForm: the same form as the sanity and regression suites find it
//    (the open dialog, else the main area) with their own, looser locators.
// ------------------------------------------------------------------
const { pickDate } = require('../utils/datePicker');
const { tableRows, fill, choose, clickAndRead, dialog, startToasts, toastTexts } = require('../utils/sanity');
const { pause, appReady } = require('../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const text = async (loc) => ((await loc.innerText().catch(() => '')) || '').replace(/\s+/g, ' ').trim();
const STATUS_RE = /Pending Submission|Pending Lead Approval|Pending Admin Approval|Approved|Rejected|Cancelled/;

/** The open dialog, else the main area (how the sanity / regression suites find a form). */
function dialogOrMain(page) {
  return dialog(page).or(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))')).first();
}

// ---------------- TMS-P-01 Projects list ----------------

class TimesheetProjectsPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.url = TimesheetProjectsPage.URL;
    this.infoIcon = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').locator('svg, [class*=info i], [aria-label*=info i]').first();
    this.helpText = page.getByText(/Manage projects for timesheet tracking and task assignment/i);
    this.searchBoxes = page.getByPlaceholder(/Search/i);
    this.searchBox = this.searchBoxes.first();
    this.addProjectButtons = page.getByRole('button', { name: /^\s*\+?\s*Project\s*$/i });
    this.addProjectButton = this.addProjectButtons.first();
    /** Sanity / regression wording: the first button named "Add" or "Project". */
    this.addOrProjectButton = page.getByRole('button', { name: /Add|Project/i }).first();
    this.rows = page.locator('tbody tr');
    this.columnHeaders = page.locator('thead th, [role=columnheader]');
    this.confirmBox = page.locator('[role=dialog], [role=alertdialog]').last();
    this.confirmYesButton = this.confirmBox.getByRole('button', { name: /^(Yes|Delete|Confirm|OK)$/i }).last();
    /** Confirmation after the row Enable switch (regression wording). */
    this.switchConfirmButton = page.getByRole('button', { name: /^(Yes|Confirm|Disable|Enable)$/i }).last();
  }

  /** Types into Search and presses Enter (empty string clears it). */
  async filter(value) {
    await this.searchBox.fill(value);
    await this.searchBox.press('Enter').catch(() => {});
    await pause(this.page, 2500);
  }

  /** Searches and returns the row texts. */
  async search(value) {
    await this.filter(value);
    return tableRows(this.page);
  }

  /** First list row containing `hasText` (text or RegExp). */
  row(hasText) { return this.rows.filter({ hasText }).first(); }

  /** Last list row containing `hasText`. */
  lastRow(hasText) { return this.rows.filter({ hasText }).last(); }

  /** First list row whose text contains the project name (as a pattern, no word bounds). */
  rowMatching(name) { return this.rows.filter({ hasText: new RegExp(esc(name)) }).first(); }

  /** The list row of a project by its exact name (whole words). */
  namedRow(name) { return this.rows.filter({ hasText: new RegExp(`(^|\\s)${esc(name)}(\\s|$)`) }).first(); }

  /** Searches for the project and returns its row. */
  async projectRow(name) {
    await this.search(name);
    return this.namedRow(name);
  }

  /** The project-name link inside a row. */
  nameLink(row, name) { return row.getByText(name, { exact: true }).first(); }

  /** Opens a project's detail page from the list (clicks its name). */
  async openProject(name) {
    const row = await this.projectRow(name);
    await this.nameLink(row, name).click();
    await appReady(this.page, { idle: 60_000, extra: 2500 });   // was networkidle (60 s) + 2.5 s (speed plan, 2-Dec-2026)
  }

  /** Sortable column header. */
  columnHeader(re) { return this.columnHeaders.filter({ hasText: re }).first(); }

  /** Edit / Delete icons of a row (first = edit, last = delete). */
  rowIcons(row) { return row.locator('svg, button'); }

  /** The Enable switch on a project's row. */
  rowSwitch(project) { return this.row(project).getByRole('switch').first(); }

  /** + Project › the Add Project modal (waits for it). */
  async openAddProject() {
    await this.addProjectButton.click();
    const modal = new ProjectFormModal(this.page);
    await modal.root.waitFor({ timeout: 30_000 });
    return modal;
  }

  /** Sanity / regression: opens a project from its row, Members, Add Member, picks the employee, saves. Returns the toast ('' on failure). */
  async addMemberFromList(project, name) {
    const detail = new ProjectDetailPage(this.page);
    await this.row(project).click();
    await detail.membersTabLoose.click().catch(() => {});
    await detail.addMemberButtonLoose.click().catch(() => {});
    await choose(detail.dialog, /Employee|Member/i, name).catch(() => {});
    return clickAndRead(detail.dialog, /^(Add|Save)$/i).catch(() => '');
  }
}
TimesheetProjectsPage.URL = '/app/timesheets/projects';

// ---------------- TMS-P-01-M1 Add / Edit Project ----------------

class ProjectFormModal {
  /**
   * @param {import('@playwright/test').Page} page
   * @param root the modal (default: the open dialog; sanity / regression pass dialogOrMain(page))
   */
  constructor(page, root = dialog(page)) {
    this.page = page;
    this.root = root;
    this.dateOpeners = root.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ });
    this.startDate = this.dateOpeners.nth(0);
    this.endDate = this.dateOpeners.nth(1);
    this.enableSwitch = root.getByRole('switch').first();
    this.fileInput = root.locator('input[type=file]').first();
    this.images = root.locator('img');
    this.cancelButton = root.getByRole('button', { name: /^Cancel$/i });
    this.projectNameInput = root.getByLabel(/Project Name/i).first();
    this.descriptionInput = root.getByLabel(/Description/i).first();
    this.firstTextbox = root.getByRole('textbox').first();
    this.controls = root.locator('input, textarea, button');
  }

  /** Fills the Add / Edit Project form; the caller clicks Add. */
  async fillForm({ name, description = 'qa auto timesheet project', start, end, enable = true, file } = {}) {
    if (name !== undefined) await fill(this.root, /Project Name/i, name);
    if (description !== undefined) await fill(this.root, /Description/i, description).catch(() => {});
    if (start) await pickDate(this.page, this.startDate, start);
    if (end) await pickDate(this.page, this.endDate, end);
    const sw = this.enableSwitch;
    if (await sw.count()) {
      const on = (await sw.getAttribute('aria-checked')) === 'true' || (await sw.getAttribute('data-state')) === 'checked';
      if (on !== enable) await sw.click();
    }
    if (file) await this.fileInput.setInputFiles(file);
  }

  /** Is the Enable switch on? (null-safe read) */
  async isEnabledOn() {
    const sw = this.enableSwitch;
    return (await sw.getAttribute('aria-checked').catch(() => null)) === 'true' || (await sw.getAttribute('data-state').catch(() => null)) === 'checked';
  }

  /** Add; returns the toast text. */
  async add(waitMs) { return clickAndRead(this.root, /^Add$/i, waitMs); }

  /** Update / Save / Edit (edit form); returns the toast text. */
  async update() { return clickAndRead(this.root, /^(Update|Save|Edit)$/i); }

  /** Cancel, or Escape when there is no Cancel to click. */
  async cancelOrEscape() { await this.cancelButton.click().catch(() => this.page.keyboard.press('Escape')); }
}

// ---------------- TMS-P-02 Project detail (Details / Members / Tasks) ----------------

class ProjectDetailPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.main = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))');
    this.headerPencils = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').locator('svg[class*=pencil i], svg[class*=edit i], button[aria-label*=edit i]');
    this.totalCounter = page.getByText(/\d+\s*Total/i).first();
    this.rows = page.locator('tbody tr');
    /** The open modal (Edit Project / Add Member / Update Member / Add Tasks). */
    this.dialog = dialog(page);
    this.options = page.locator('[cmdk-item], [role=option]');
    this.confirmBox = page.locator('[role=dialog], [role=alertdialog]').last();
    this.confirmYesButton = this.confirmBox.getByRole('button', { name: /^(Yes|Delete|Confirm|OK)$/i }).last();
    // Sanity / regression wording
    this.membersTabLoose = page.getByText(/Members/i).first();
    this.addMemberButtonLoose = page.getByRole('button', { name: /Add Member|Add/i }).first();
    this.removeConfirmButton = page.getByRole('button', { name: /^(Yes|Remove|Confirm)$/i }).last();
  }

  /** Tab Details / Members / Tasks. */
  tabLink(name) { return this.page.getByText(name, { exact: true }).first(); }

  async tab(name) {
    await this.tabLink(name).click();
    await pause(this.page, 2000);
  }

  /** The top-right context button (Project / Members / Tasks); `label` is a pattern piece, e.g. 'Members?'. */
  contextButton(label) {
    return this.page.getByRole('button', { name: new RegExp(`^\\s*\\+?\\s*${label}\\s*$`, 'i') }).last();
  }

  /** "N Total" counter on the current tab. */
  async total() {
    const t = await text(this.totalCounter);
    return Number((t.match(/(\d+)\s*Total/i) || [])[1] ?? NaN);
  }

  /** Employee Count shown on the Details tab. */
  async employeeCount() {
    return Number(((await text(this.main)).match(/Employee Count\s*:?\s*(\d+)/i) || [])[1] ?? NaN);
  }

  memberRow(name) { return this.rows.filter({ hasText: name }).first(); }

  /** Edit / Delete icons of a row (first = edit, last = delete). */
  rowIcons(row) { return row.locator('svg, button'); }

  // ----- Add / Update Member modal -----

  /** Members button › waits for the Add Member modal. */
  async openAddMember() {
    await this.contextButton('Members').click();
    const d = this.dialog;
    await d.waitFor({ timeout: 30_000 });
    return d;
  }

  /** Edit icon on the member's row › waits for the Update Member modal. */
  async openEditMember(name) {
    await this.rowIcons(this.memberRow(name)).first().click();
    const d = this.dialog;
    await d.waitFor({ timeout: 30_000 });
    return d;
  }

  async chooseMember(d, name, role) {
    if (name) await choose(d, /Member Name/i, name);
    if (role) await choose(d, /Member Role/i, role);
  }

  /** Add Member save; returns the toast. */
  async saveMember(d, waitMs) { return clickAndRead(d, /^(Add|Save|Submit|Add Member)$/i, waitMs); }

  /** Update Member save; returns the toast. */
  async updateMember(d) { return clickAndRead(d, /^(Update|Save)$/i, 20_000); }

  /** Members tab › edit icon on the member's row › role › Update. Returns the toast. */
  async setRole(name, role) {
    await this.tab('Members');
    const d = await this.openEditMember(name);
    await choose(d, /Member Role/i, role);
    return this.updateMember(d);
  }

  /** The dropdown that follows a label in the member modal (Member Name / Member Role). */
  memberPicker(d, label) { return d.getByText(label).first().locator('xpath=following::*[@role="combobox" or self::button][1]'); }

  /** The (locked) Project Name field of the member modal. */
  lockedProjectField(d) { return d.getByLabel(/Project Name/i).first().or(d.locator('input[disabled], input[readonly]').first()); }

  /** Regression wording: a member as a table row, list item or ARIA row. */
  memberItemLoose(name) { return this.page.locator('tr, li, [role=row]').filter({ hasText: name }).first(); }

  /** Regression wording: the remove / delete control on a member item. */
  removeMemberButton(name) {
    const item = this.memberItemLoose(name);
    return item.getByRole('button', { name: /Remove|Delete/i }).or(item.locator('[aria-label*="remove" i], svg[class*="trash" i]')).first();
  }

  /** Closes a modal left open (Escape). */
  async closeIfOpen(d) {
    if (await d.isVisible().catch(() => false)) await this.page.keyboard.press('Escape');
  }

  // ----- Add Tasks modal -----

  /** Tasks button › waits for the Add Tasks modal. */
  async openAddTask() {
    await this.contextButton('Tasks').click();
    const d = this.dialog;
    await d.waitFor({ timeout: 30_000 });
    return d;
  }

  async fillTask(d, name, description) {
    if (name) await fill(d, /Task Name/i, name);
    if (description) await fill(d, /Task Description|Description/i, description);
  }

  /** Add Tasks save; returns the toast. */
  async saveTask(d, waitMs) { return clickAndRead(d, /^(Add|Save|Submit)$/i, waitMs); }

  /** Task IDs on the Tasks tab (TA001 …). */
  async taskIds() {
    return (await tableRows(this.page)).map((r) => (r.match(/\bTA\d{3}\b/) || [''])[0]).filter(Boolean);
  }
}

// ---------------- TMS-P-03 Timesheets list (User / Admin / Lead View) ----------------

class TimesheetListPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.url = TimesheetListPage.URL;
    this.main = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))');
    this.infoIcon = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) svg').first();
    this.helpText = page.getByText(/Track your work hours and submit time entries/i);
    this.addTimesheetButtons = page.getByRole('button', { name: /\+\s*Timesheet/i });
    this.addTimesheetButton = this.addTimesheetButtons.first();
    /** Sanity / regression wording: "+ Timesheet" or "Add Timesheet". */
    this.addTimesheetButtonLoose = page.getByRole('button', { name: /\+ ?Timesheet|Add Timesheet/i }).first();
    this.switchToAdminView = page.getByRole('button', { name: /Switch to Admin View/i });
    this.switchToLeadView = page.getByRole('button', { name: /Switch to Lead View/i });
    this.switchBackButton = page.getByRole('button', { name: /Switch to User View|User View|Switch to/i }).first();
    this.timesheetsTab = page.getByText(/^Timesheets$/).first();
    this.pendingApprovalTabs = page.getByText(/Pending Approval/i);
    this.pendingApprovalTab = this.pendingApprovalTabs.first();
    this.pendingCounter = page.getByText(/Pending Approval\s*\(\d+\)/i).first();
    this.rows = page.locator('tbody tr');
    this.recallButtons = page.getByRole('button', { name: /Recall/i });
    /** Lead View date filters (Start / End). */
    this.dateFilters = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByRole('button', { name: /Pick a Date|Start|End|\d{2}\/\d{2}\/\d{4}/i });
    this.otherFilters = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) select, :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) [role=combobox], :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input[placeholder*=Search i]');
    this.clearFiltersButton = page.getByRole('button', { name: /Clear|Reset/i }).first();
    this.noDataFound = page.getByText('No data found!');
    /** Recall dialog (TMS-P-04-M1) and other confirmations. */
    this.confirmBox = page.locator('[role=dialog], [role=alertdialog]').last();
    this.recallCancelButton = this.confirmBox.getByRole('button', { name: /^Cancel$/i });
    this.recallConfirmButton = this.confirmBox.getByRole('button', { name: /^Confirm$/i });
  }

  /** A tab by its label (Timesheets / Pending Approval). */
  tab(label) { return this.page.getByText(label).first(); }

  /** First row containing all these texts. */
  row(...texts) {
    let r = this.rows;
    for (const t of texts) r = r.filter({ hasText: t });
    return r.first();
  }

  /** First row (optionally containing `hasText`) that shows a Recall button. */
  rowWithRecall(hasText) {
    let r = this.rows;
    if (hasText) r = r.filter({ hasText });
    return r.filter({ has: this.recallButtons }).first();
  }

  /** Row actions of the User View (pencil). */
  rowActions(row) { return row.locator('button, svg'); }

  /** 👁 (last icon) of an Admin / Lead View row. */
  eyeIcon(row) { return row.locator('svg, button').last(); }

  recallButton(row) { return row.getByRole('button', { name: /Recall/i }); }

  /** The first cell (row body). */
  rowBody(row) { return row.locator('td').first(); }

  /** Status buttons inside a row (Admin View). */
  statusButtons(row) { return row.locator('td button'); }

  rowSvgs(row) { return row.locator('svg'); }

  /** Switch to Admin View and wait. */
  async switchToAdmin() {
    await this.switchToAdminView.click();
    await pause(this.page, 3000);
  }

  /** Pending Approval tab and wait. */
  async openPendingApproval(waitMs = 3000) {
    await this.pendingApprovalTab.click();
    await this.page.waitForTimeout(waitMs);
  }

  /** "Pending Approval (n)" → n. */
  async pendingCount() {
    const t = await text(this.pendingCounter);
    return Number((t.match(/\((\d+)\)/) || [])[1] ?? NaN);
  }

  /** + Timesheet; with waitForGrid also waits for the /addtimesheet (or /edittimesheet) address. */
  async startNew({ waitForGrid = false } = {}) {
    await this.addTimesheetButton.click();
    if (waitForGrid) await this.page.waitForURL(/addtimesheet|edittimesheet/, { timeout: 60_000 }).catch(() => {});
    await pause(this.page, 4000);
  }

  /** Pencil on a User View row › /edittimesheet/… */
  async openWithPencil(row) {
    await this.rowActions(row).first().click();
    await this.page.waitForURL(/edittimesheet/, { timeout: 60_000 }).catch(() => {});
    await pause(this.page, 4000);
  }

  /** 👁 on an Admin View row › /edittimesheet/… */
  async openWithEye(row) {
    await this.eyeIcon(row).click();
    await this.page.waitForURL(/edittimesheet/, { timeout: 60_000 }).catch(() => {});
    await pause(this.page, 4000);
  }

  /** Sanity / regression: clicks a row and returns the opened form. */
  async openRow(row) {
    await row.click();
    await pause(this.page, 2000);
    return new TimesheetEntryForm(this.page);
  }
}
TimesheetListPage.URL = '/app/timesheets/timesheets';

// ---------------- TMS-P-04 Weekly grid (Add / Edit Timesheet) ----------------

class WeeklyTimesheetPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.main = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))');
    this.weekLabelText = page.getByText(/Week \d+\s*·/).first();
    this.previousWeekButton = page.getByRole('button', { name: /‹|Previous/ }).first();
    this.nextWeekButton = page.getByRole('button', { name: /›|Next/ }).first();
    this.columnHeaders = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) thead th, :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) [role=columnheader]');
    this.head = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) thead');
    this.inputs = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input');
    this.textareas = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) textarea');
    this.editableFields = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) input:not([type=hidden]), :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) textarea');
    this.userCommentsInput = page.getByLabel(/User Comments/i).first();
    this.adminCommentsLabels = page.getByText(/Admin Comments/i);
    this.saveTimesheetButtons = page.getByRole('button', { name: /Save Timesheet/i });
    this.submitButtons = page.getByRole('button', { name: /^Submit$/i });
    this.saveOrSubmitButtons = page.getByRole('button', { name: /Save Timesheet|^Submit$/i });
    this.saveButtons = page.getByRole('button', { name: /^Save$/i });
    this.exportButtons = page.getByRole('button', { name: /Export/i });
    /** Admin status control: a native select, or a "Select" dropdown. */
    this.statusSelects = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) select');
    this.selectLabels = page.getByText('Select', { exact: true });
    this.options = page.locator('[cmdk-item], [role=option]');
    this.noActiveProjects = page.getByText('No active projects assigned for this period.');
    this.confirmBox = page.locator('[role=dialog], [role=alertdialog]').last();
  }

  /** "Week nn · Mon dd – Sun dd, yyyy". */
  async weekLabel() { return text(this.weekLabelText); }

  /** Status badge text (first status word on the page). */
  async badge() { return ((await text(this.main)).match(STATUS_RE) || [''])[0]; }

  /** Is › greyed? (null when it cannot be read) */
  async nextWeekGreyed() {
    return this.nextWeekButton.evaluate((e) => e.disabled || e.getAttribute('aria-disabled') === 'true' || /disabled|opacity|gray|grey/i.test(e.className)).catch(() => null);
  }

  /** A project row of the grid. */
  projectRow(project) { return this.page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tr').filter({ hasText: project }).first(); }

  /** Add Task (⊕) controls on a project row. */
  addTaskButtons(project) { return this.projectRow(project).getByRole('button'); }

  /** The last grid row showing `task` (text or RegExp). */
  taskRow(task) { return this.page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tr').filter({ hasText: task }).last(); }

  /** A grid row found by its label ("In Office Hours", "Overtime", …). */
  labelRow(label) { return this.page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tr').filter({ hasText: label }).first(); }

  /** Cell texts of a labelled grid row. */
  async labelRowCells(label) {
    return (await this.labelRow(label).locator('td, th').allInnerTexts().catch(() => [])).map((x) => x.trim());
  }

  /** Every input of a grid row (read-only checks). */
  rowInputs(row) { return row.locator('input'); }

  /** TOTAL (last cell) of a task row. */
  async rowTotal(row) { return (await row.locator('td').allInnerTexts()).map((x) => x.trim()).pop(); }

  /** A comment box (User / Project Lead / Admin Comments) by its label. */
  commentBox(label) {
    return this.page.getByLabel(label).first().or(this.page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').getByText(label).locator('xpath=following::textarea[1]')).first();
  }

  /** Is a comment box editable? (null when it cannot be read) */
  async commentEditable(label) { return this.commentBox(label).evaluate((e) => !e.disabled && !e.readOnly).catch(() => null); }

  /** The 7 day boxes (Mon … Sun) of a task row. */
  dayBoxes(row) { return row.locator('input:not([type=hidden]):not([role=combobox]):not([type=checkbox])'); }

  async boxValues(row) { return this.dayBoxes(row).evaluateAll((els) => els.slice(-7).map((e) => e.value)); }

  async boxEnabled(row) { return this.dayBoxes(row).evaluateAll((els) => els.slice(-7).map((e) => !e.disabled && !e.readOnly)); }

  /** Types a value into day `idx` (Mon = 0) of a task row and tabs out; returns what the box kept. */
  async setDay(row, idx, value) {
    const n = await this.dayBoxes(row).count();
    const box = this.dayBoxes(row).nth(n - 7 + idx);
    await box.fill(''); await box.type(value); await box.press('Tab');
    await row.page().waitForTimeout(600);
    return box.inputValue();
  }

  /** Clicks Add Task (⊕) on the project row and chooses the task; returns the new task row and the offered options. */
  async addTaskRow(project, task) {
    await this.addTaskButtons(project).first().click();
    await pause(this.page, 1000);
    const row = this.taskRow(/Select Task/i);
    await row.getByText(/Select Task/i).first().click();
    await this.page.waitForTimeout(800);
    const options = (await this.options.allInnerTexts()).map((x) => x.replace(/\s+/g, ' ').trim());
    await this.options.filter({ hasText: task }).first().click();
    await this.page.keyboard.press('Escape').catch(() => {});
    await this.page.waitForTimeout(800);
    return { row: this.taskRow(task), options };
  }

  /** Admin: Select › Approve / Reject, answers the confirmation; returns { dialogText, toast }. */
  async decide(action, answer = 'Yes') {
    const native = this.statusSelects.first();
    if (await native.count()) await native.selectOption({ label: action });
    else { await this.selectLabels.first().click(); await this.page.locator('[cmdk-item], [role=option], li').filter({ hasText: new RegExp(`^\\s*${action}\\s*$`) }).first().click(); }
    const box = this.confirmBox;
    await box.waitFor({ timeout: 15_000 });
    const dialogText = await text(box);
    const mark = await startToasts(this.page);
    await box.getByRole('button', { name: new RegExp(`^\\s*${answer}\\s*$`, 'i') }).click();
    const toast = answer === 'Yes' ? await toastTexts(this.page, mark, 30_000) : '';
    await pause(this.page, 2000);
    return { dialogText, toast };
  }
}

// ---------------- Sanity / regression view of the timesheet form ----------------

class TimesheetEntryForm {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    /** The open dialog, else the main area. */
    this.root = dialogOrMain(page);
    this.previousWeekButton = this.root.getByRole('button', { name: /‹|Previous/ }).first();
    this.previousWeekChevron = this.root.getByText('‹').first();
    this.nextWeekButton = this.root.getByRole('button', { name: /›|Next/ }).first();
    this.weekRange = this.root.getByText(/\d{1,2} \w{3} \d{4}\s*-\s*\d{1,2} \w{3} \d{4}|\d{2}\/\d{2}\/\d{4}\s*-\s*\d{2}\/\d{2}\/\d{4}/).first();
    this.headers = this.root.locator('thead th');
    /** The hours inputs (Sun…Sat for one task row). */
    this.hourInputs = this.root.locator('input[placeholder*="00" i], input[type=number], input[placeholder*=Hour i]');
    this.addTaskButton = this.root.getByRole('button', { name: /Add Task|Add Row|\+ ?Task/i }).first();
    this.commentBox = this.root.locator('textarea, input[placeholder*="omment" i]').first();
    this.projectPicker = this.root.getByText(/Project/i).first().locator('xpath=following::*[@role="combobox"][1]');
    this.options = page.locator('[cmdk-item], [role=option]');
    this.confirmBox = page.locator('[role=dialog], [role=alertdialog]').last();
  }

  /** A row of the form found by its label ("In Office", "Overtime"). */
  labelRow(label) { return this.root.locator('tr').filter({ hasText: label }).first(); }

  /** The cells (label, days …) of a labelled row. */
  labelCells(label) { return this.labelRow(label).locator('td, th'); }

  /** Buttons of the form by name (e.g. Submit / Save / Resubmit). */
  buttons(name) { return this.root.getByRole('button', { name }); }

  /** A button of the confirmation that follows (last match). */
  confirmButton(name) { return this.confirmBox.getByRole('button', { name }).last(); }
}

module.exports = {
  TimesheetProjectsPage, ProjectFormModal, ProjectDetailPage, TimesheetListPage, WeeklyTimesheetPage, TimesheetEntryForm,
  dialogOrMain, STATUS_RE,
};
