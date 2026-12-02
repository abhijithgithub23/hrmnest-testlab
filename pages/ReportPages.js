// ------------------------------------------------------------------
// Page objects: Reports (C10_Reports, C04 Leave Report) — no live re-read (servers down, 30-Nov-2026);
// locators moved unchanged from the Reports specs.
//  • Reports menu (sidebar group "Reports"): Employee Report, Asset Report, Attendance Report,
//    Leave Report (ATS Report where enabled).
//  • Employee Report  RPT-P-01 /app/reports/employeereport : ⓘ help, cards Employee Diversity /
//    Distribution / Addition / Headcount / Attrition / QR (each with ↗), Employee Report Preview
//    (5 rows, eye icon → Employee Details RPT-P-01-M1, header icon → Detailed report).
//  • Detailed Employee Report  RPT-P-02 /app/reports/employeereport/detailedReport : Customize Table
//    (RPT-P-02-M1 "Table Columns"), Download All, row checkboxes, pager.
//  • Attendance Report  RPT-P-03 /app/reports/attendancereport : ⓘ help, cards Daily Attendance
//    (donut; US13: Date + Filter), Monthly Attendance (US13: month selector), Attendance Summary; ↗ each.
//  • Leave Report  LEV-P-05 /app/reports/leavereport : tiles, Monthly Leave Usage (Filter → month /
//    year, Apply / Cancel), Annual Leave Distribution, panels Daily Leave Status, Workforce
//    Availability, Leave Status (↗ sub-pages with pickers, Filter, Customize Table, CSV download),
//    matrix "Employee Leave Applied/Leave Balance".
// ------------------------------------------------------------------
const { openMenu, dialog } = require('../utils/sanity');
const { pickDate } = require('../utils/datePicker');
const { pause } = require('../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

/** Shared by every report page: menu entry, ⓘ help, cards and their ↗ (expand) icon, export. */
class ReportPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.main = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))');
    this.infoIcon = this.main.locator('svg.lucide-info, [class*=info i], [aria-label*=info i]').first();
    this.tooltips = page.locator('[role=tooltip], [data-radix-popper-content-wrapper]');
    this.datePickers = this.main.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ });
    this.comboboxes = this.main.getByRole('combobox');
    this.exportButton = page.getByRole('button', { name: /Export|Download/i }).first();
    this.rangeApplyButton = page.getByRole('button', { name: /^(Apply|Filter|Search|Go)$/i }).first();
    this.yearInput = page.getByPlaceholder(/Year/i).or(page.getByRole('spinbutton')).first();
    this.noDataFound = page.getByText(/No Data Found/i);
    this.tableCells = page.locator('tbody td');
    this.customizeTableButton = page.getByRole('button', { name: /Customize Table/i }).first();
    /** "Table Columns" panel opened by Customize Table. */
    this.columnsPanel = page.locator('[role=dialog], [role=menu], [data-radix-popper-content-wrapper]').last();
  }

  /** Customize Table, then waits `waitMs`. */
  async openCustomizeTable(waitMs) {
    await this.customizeTableButton.click();
    await this.page.waitForTimeout(waitMs);
  }

  /** Reports › <item> from the sidebar (falls back to `url`), then waits `waitMs`. */
  async openFromMenu(item, url, waitMs) {
    await openMenu(this.page, 'Reports', item, url);
    await this.page.waitForTimeout(waitMs);
  }

  /** Hovers ⓘ and returns the tooltip text (spaces collapsed). */
  async helpText() {
    await this.infoIcon.hover().catch(() => {});
    await this.page.waitForTimeout(800);
    return (await this.tooltips.allInnerTexts().catch(() => [])).join(' ').replace(/\s+/g, ' ');
  }

  /** A report card (by its title). */
  card(title) {
    return this.main.getByText(title, { exact: true }).first().locator('xpath=ancestor::div[.//*[name()="svg"]][2]');
  }

  /** The ↗ (expand) icon of a card. */
  expandIcon(title) {
    return this.card(title).locator('button, svg').last();
  }

  /** Clicks a card's ↗ (failure ignored) and waits `waitMs`. */
  async expand(title, waitMs) {
    await this.expandIcon(title).click().catch(() => {});
    await this.page.waitForTimeout(waitMs);
  }

  /** Clicks a view / tab / section by its text (Daily, Monthly, Summary, QR …). */
  async view(name) {
    await this.page.getByText(name, { exact: false }).first().click().catch(() => {});
    await pause(this.page, 3000);
  }

  /** Sets the report's From / To date pickers (when the view has them), then Apply / Filter / Search / Go. */
  async setRange(from, to = from) {
    const pickers = this.datePickers;
    if (await pickers.count()) await pickDate(this.page, pickers.nth(0), from).catch(() => {});
    if (await pickers.count() > 1) await pickDate(this.page, pickers.nth(1), to).catch(() => {});
    await this.rangeApplyButton.click({ timeout: 3000 }).catch(() => {});
    await pause(this.page, 3000);
  }
}

/** Sidebar "Reports" group. */
class ReportsMenu {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.nav = page.locator('nav, aside').first();
    this.reportsButtons = this.nav.getByRole('button', { name: /^\s*Reports\s*$/i });
    this.links = this.nav.getByRole('link');
    this.reportLinks = this.nav.getByRole('link', { name: /Report$/i });
  }

  /** Opens the Reports group (failure ignored). */
  async expand() {
    await this.reportsButtons.first().click().catch(() => {});
    await this.page.waitForTimeout(800);
  }

  /** Sidebar link texts that end in "Report", in order. */
  async reportNames() {
    return (await this.links.allInnerTexts()).map((t) => t.trim()).filter((t) => /Report$/.test(t));
  }

  /** Reports entries visible to this user (Reports group button + "… Report" links). */
  async entryCount() {
    return await this.reportsButtons.count() + await this.reportLinks.count();
  }
}

/** Attendance Report (RPT-P-03, -T1 Daily, -T2 Monthly, -T3 Summary, -M1 expanded card). */
class AttendanceReportPage extends ReportPage {
  static URL = '/app/reports/attendancereport';

  constructor(page) {
    super(page);
    this.monthControls = this.main.getByRole('button', { name: /month|previous|‹/i });
    this.editableInputs = this.main.locator('input:not([type=checkbox]):not([disabled]):not([readonly]), textarea');
    this.dialogEditableInputs = dialog(page).locator('input:not([type=checkbox]):not([disabled]):not([readonly]):not([type=search]), textarea');
    // US13 builds: Daily Attendance Date + Filter, Monthly Attendance month selector
    this.dailyDatePicker = this.card('Daily Attendance').getByRole('button', { name: /Pick a Date|Date|\d{2}\/\d{2}\/\d{4}/ }).first();
    this.dailyFilterButton = this.card('Daily Attendance').getByRole('button', { name: /Filter/i }).first();
    this.monthSelector = this.card('Monthly Attendance').getByRole('combobox').first();
    this.monthlyEmployeeFilter = this.card('Monthly Attendance').getByText(/Employee/i).filter({ has: page.locator('[role=combobox]') });
    this.summaryTab = page.getByText(/Summary/i).first();
  }

  async open(waitMs = 5000) {
    await this.openFromMenu('Attendance Report', AttendanceReportPage.URL, waitMs);
  }

  /** Pager buttons inside a card (should be none — 5 rows only). */
  cardPager(title) {
    return this.card(title).getByRole('button', { name: /next|previous|›|‹/i });
  }

  /** An option of the open month list. */
  monthOption(text) {
    return this.page.locator('[cmdk-item], [role=option]').filter({ hasText: text }).first();
  }

  /** Summary view (click failure ignored), then 3 s. */
  async openSummary() {
    await this.summaryTab.click().catch(() => {});
    await pause(this.page, 3000);
  }
}

/** Employee Report (RPT-P-01, -T1, -T2): cards, Employee Report Preview, Employee QR. */
class EmployeeReportPage extends ReportPage {
  static URL = '/app/reports/employeereport';

  constructor(page) {
    super(page);
    this.previewTitle = this.main.getByText('Employee Report Preview').first();
    this.preview = this.previewTitle.locator('xpath=ancestor::div[.//table][1]');
    /** Header icon beside "Employee Report Preview" → Detailed Employee Report. */
    this.previewHeaderIcon = this.previewTitle.locator('xpath=following::*[self::button or name()="svg"][1]');
    this.rows = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody tr');
    this.firstRow = this.rows.first();
    this.chartTooltip = page.locator('.recharts-tooltip-wrapper, [role=tooltip]').first();
    this.roleTooltips = page.locator('[role=tooltip]');
    this.topDialog = page.locator('[role=dialog], [role=alertdialog]').last();
    this.filterOrApplyButton = page.getByRole('button', { name: /Filter|Apply/i }).first();
  }

  async open(waitMs = 5000) {
    await this.openFromMenu('Employee Report', EmployeeReportPage.URL, waitMs);
  }

  /** First preview row containing `text`. */
  rowWith(text) {
    return this.rows.filter({ hasText: text }).first();
  }

  /** Action icons (eye, second icon) in a row's last cell. */
  rowActionIcons(row) {
    return row.locator('td').last().locator('button, svg');
  }

  /** Donut segments of a card (Diversity / Distribution). */
  donutSegments(title) {
    return this.card(title).locator('path.recharts-sector, path[class*=sector], svg path');
  }
}

/** Employee Details modal (RPT-P-01-M1), opened by a preview row's eye icon. */
class EmployeeDetailsModal {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page;
    this.root = dialog(page);
    this.closeButton = this.root.getByRole('button', { name: /^Close$/i });
    this.editableControls = this.root.locator('input:not([disabled]):not([readonly]), textarea:not([disabled]):not([readonly]), select:not([disabled])');
  }

  /** "Download as PDF" (top) / "Download PDF" (footer) by name. */
  downloadLink(name) {
    return this.root.getByText(name).first();
  }
}

/** Detailed Employee Report (RPT-P-02) and its Customize Table panel (RPT-P-02-M1). */
class DetailedEmployeeReportPage extends ReportPage {
  static URL = '/app/reports/employeereport/detailedReport';

  constructor(page) {
    super(page);
    this.nextButton = page.getByRole('button', { name: /next|›|>/i }).last();
    this.rowCheckboxes = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody input[type=checkbox], :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) tbody [role=checkbox]');
    this.nameHeader = page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) thead th').filter({ hasText: /Employee Name|^Name$/ }).first();
    this.downloadAllButton = page.getByRole('button', { name: /Download All/i }).first();
    this.columnCheckboxes = this.columnsPanel.getByRole('checkbox');
  }

  async open() {
    await this.page.goto(DetailedEmployeeReportPage.URL, { waitUntil: 'domcontentloaded' });
    await pause(this.page, 5000);
  }
}

/** Leave Report (LEV-P-05): landing, month / year Filter, panels and their ↗ sub-pages. */
class LeaveReportPage extends ReportPage {
  static URL = '/app/reports/leavereport';

  constructor(page) {
    super(page);
    this.filterButtons = this.main.getByRole('button', { name: /^Filter$/i });
    this.filterButton = this.filterButtons.first();
    this.matrix = this.main.getByText('Employee Leave Applied/Leave Balance').first().locator('xpath=following::table[1]');
    this.dailyLeaveStatusPanel = this.main.getByText('Daily Leave Status').first().locator('xpath=ancestor::div[.//table][1]');
    /** Filter popover (landing month / year filter, sub-page filters). */
    this.popover = page.locator('[role=dialog], [data-radix-popper-content-wrapper]').last();
    this.popoverYearInput = this.popover.getByPlaceholder(/Year/i).or(this.popover.getByRole('spinbutton')).first();
    this.popoverApplyButton = this.popover.getByRole('button', { name: /^Apply$/i });
    this.popoverCancelButton = this.popover.getByRole('button', { name: /^Cancel$/i });
    this.listOptions = page.locator('[cmdk-item], [role=option], option');
    // ↗ sub-pages
    this.clearFilterButton = this.main.locator('button:has(svg.lucide-x), [aria-label*=clear i]').first();
    this.filterOrApplyButton = this.main.getByRole('button', { name: /^(Filter|Apply)$/i }).first();
    this.searchByName = page.getByPlaceholder(/Search by Name and Press Enter/i).first();
    this.prStatusCheckbox = this.columnsPanel.getByText(/^\s*PR Status\s*$/).first().locator('xpath=preceding::*[@role="checkbox" or self::input][1]');
  }

  async open(waitMs = 6000) {
    await this.openFromMenu('Leave Report', LeaveReportPage.URL, waitMs);
  }

  /** A panel heading (Daily Leave Status / Workforce Availability / Leave Status). */
  panelHeading(title) {
    return this.main.getByText(title, { exact: true }).first();
  }

  /** Opens a panel's ↗ sub-page (falls back to clicking the heading), then 5 s. */
  async openSubPage(title) {
    const heading = this.panelHeading(title);
    await heading.locator('xpath=following::*[self::button or name()="svg"][1]').click().catch(() => heading.click());
    await pause(this.page, 5000);
  }

  /** The combobox / select that follows a label ("Select Month", "Select Year") in the filter popover. */
  popoverSelect(label) {
    return this.popover.getByText(label).first().locator('xpath=following::*[@role="combobox" or self::select][1]');
  }

  /** Landing Filter: month (exact name) and year (typed, or chosen from a list), Apply, then 3 s. */
  async filterMonthYear(month, year) {
    await this.filterButton.click(); await pause(this.page, 1000);
    await this.popoverSelect(/Select Month/i).click().catch(() => {});
    await this.listOptions.filter({ hasText: new RegExp(`^\\s*${month}\\s*$`) }).first().click().catch(() => {});
    const y = this.popoverYearInput;
    if (await y.count()) await y.fill(String(year)).catch(() => {});
    else { await this.popoverSelect(/Select Year/i).click().catch(() => {}); await this.listOptions.filter({ hasText: String(year) }).first().click().catch(() => {}); }
    await this.popoverApplyButton.click().catch(() => {}); await pause(this.page, 3000);
  }

  /** A Customize Table option (exact label) in the Table Columns panel. */
  columnOption(name) {
    return this.columnsPanel.getByText(new RegExp(`^\\s*${name}\\s*$`)).first();
  }

  /** A sub-page CSV download button (Download As CSV / Download CSV). */
  csvButton(name) {
    return this.page.getByRole('button', { name }).first();
  }
}

module.exports = { ReportPage, ReportsMenu, AttendanceReportPage, EmployeeReportPage, EmployeeDetailsModal, DetailedEmployeeReportPage, LeaveReportPage };
