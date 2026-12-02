// ------------------------------------------------------------------
// E2E — 09. Reports › Employee Report, Preview, Employee QR, Employee Details, Detailed Employee
// Report, Customize Table (E2E-RPT-001…018), approved 29-Nov-2026.
// Source: E2E_Test_Cases_v0.1.md "# Part: Asset Management and Reports" (Reports section);
// manual C10_Reports (RPT-P-01, -T1, -T2, -M1, RPT-P-02, -M1). Added, not yet run.
// Reports are read-only (RPT-BR-001). Employee reconciliation runs in the QA Auto organisation
// ('qaAdmin'); downloads and the new-employee case need the tester's yes.
// .env: E2E_QA_AUTO_EMPLOYEE_USER / _PASSWORD (else the 'employee' login is used for RPT-007).
// ------------------------------------------------------------------
const fs = require('fs');
const { test, expect, expected, actual, failureType, signIn, seeTexts, tableHeaders, needsYes, dialog, stamp } = require('../../utils/sanity');
const { envKey } = require('../../config/environments');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { ReportsMenu, EmployeeReportPage, EmployeeDetailsModal, DetailedEmployeeReportPage } = require('../../pages/ReportPages');
const { createInbox } = require('../../utils/tempMail');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const ACTIVE = '/app/employeeprofile/activeemployee';
const EX = '/app/employeeprofile/exemployee';
const CARDS = ['Employee Diversity', 'Employee Distribution', 'Employee Addition', 'Employee Headcount', 'Employee Attrition', 'Employee QR'];

// ---------------- helpers for this file ----------------

const mainText = async (page) => (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).replace(/\s+/g, ' ');
async function rowsAsObjects(scope) {
  const headers = await scope.locator('thead th, [role=columnheader]').evaluateAll((h) => h.map((x) => x.innerText.trim()).filter(Boolean));
  const cells = await scope.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())));
  return cells.filter((c) => c.length > 1).map((c) => Object.fromEntries(headers.map((h, i) => [h, c[i] ?? ''])));
}
const col = (row, re) => { const k = Object.keys(row || {}).find((h) => re.test(h)); return k ? row[k] : undefined; };

async function open(page, who = 'qaAdmin') {
  if (who) await signIn(page, who);
  await new EmployeeReportPage(page).open();
}
/** Numbers shown in a card's text. */
const numbersIn = (t) => (t.match(/\b\d+\b/g) || []).map(Number);

/** All employees (every status) from the Employee lists: Active (enabled / on notice / disabled) + Ex-employees. */
async function employeeLists(page) {
  const read = async (url) => {
    await page.goto(url, { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
    const m = (await mainText(page)).match(/of\s+(\d+)/i);
    const rows = await rowsAsObjects(page);
    return { total: m ? Number(m[1]) : rows.length, rows };
  };
  return { active: await read(ACTIVE), ex: await read(EX) };
}
/** Pages through the Detailed Employee Report; returns all rows. */
async function allDetailedRows(page) {
  const detailed = new DetailedEmployeeReportPage(page); await detailed.open();
  const all = [];
  for (let guard = 0; guard < 100; guard++) {
    all.push(...await rowsAsObjects(detailed.main));
    const next = detailed.nextButton;
    if (!(await next.isEnabled().catch(() => false))) break;
    await next.click(); await page.waitForTimeout(2000);
  }
  return all;
}

test.describe('E2E › Reports › Employee Report', () => {
  test.slow();

  test('E2E-RPT-001 Reports menu order and Employee Report layout @e2e @reports @prod-safe', async ({ page }) => {
    expected('Menu Employee Report, Asset Report, Attendance Report, Leave Report (no ATS Report on the reference org); ⓘ "View employee analytics including headcount, distribution, diversity, and attrition"; six cards + Employee Report Preview; each card has ↗; header icon beside the preview.');
    await signIn(page, 'qaAdmin');
    // 1. Sidebar Reports
    const reportsMenu = new ReportsMenu(page);
    await reportsMenu.expand();
    const menu = await reportsMenu.reportNames();
    // 2. Employee Report; 3. ⓘ; 4. cards
    await open(page, null);
    await expect(page).toHaveURL(/\/app\/reports\/employeereport/);
    const help = await new EmployeeReportPage(page).helpText();
    const missing = await seeTexts(page, [...CARDS, 'Employee Report Preview'], { soft: true });
    const text = await mainText(page);
    actual(`Menu ${menu.join(' · ')}; help "${help}"; missing cards ${missing.join(', ') || 'none'}; month label like "January 2025": ${/[A-Z][a-z]+ \d{4}/.test(text)}.`);
    expect(menu).toEqual(['Employee Report', 'Asset Report', 'Attendance Report', 'Leave Report']);
    expect(help).toMatch(/View employee analytics including headcount, distribution, diversity, and attrition/i);
    expect(missing).toEqual([]);
    expect(text).toMatch(/(January|February|March|April|May|June|July|August|September|October|November|December) \d{4}/);
  });

  test('E2E-RPT-002 Expand (↗) every card @e2e @reports @prod-safe', async ({ page }) => {
    expected('Enlarged view of the same card with the same figures; closes back to the page; no data changed.');
    await open(page);
    const rep = new EmployeeReportPage(page);
    const results = [];
    for (const title of CARDS) {
      const before = (await rep.card(title).innerText().catch(() => '')).replace(/\s+/g, ' ');
      await rep.expand(title, 2000);
      const big = (await dialog(page).innerText().catch(() => '')).replace(/\s+/g, ' ');
      await page.keyboard.press('Escape'); await page.waitForTimeout(800);
      const closed = !(await dialog(page).isVisible().catch(() => false));
      const same = numbersIn(before).every((x) => numbersIn(big).includes(x));
      results.push({ title, opened: big.includes(title.replace('Employee ', '')) || big.length > 0, same, closed });
    }
    actual(results.map((r) => `${r.title}: opened ${r.opened}, same figures ${r.same}, closed ${r.closed}`).join('; '));
    for (const r of results) { expect(r.opened, r.title).toBe(true); expect(r.same, r.title).toBe(true); expect(r.closed, r.title).toBe(true); }
  });

  test('E2E-RPT-003 Headcount reconciles with Employee lists (all statuses) @e2e @reports @prod-safe', async ({ page }) => {
    expected('Headcount total = all employees of every status incl. terminated and disabled; per-bar values match the list counts.');
    await signIn(page, 'qaAdmin');
    // 1. Counts from Employee Management lists
    const lists = await employeeLists(page);
    const total = lists.active.total + lists.ex.total;
    // 2. Employee Headcount (and ↗)
    await open(page, null);
    const rep = new EmployeeReportPage(page);
    await rep.expand('Employee Headcount', 2000);
    const big = (await dialog(page).innerText().catch(() => (rep.card('Employee Headcount').innerText()))).replace(/\s+/g, ' ');
    await page.keyboard.press('Escape');
    const nums = numbersIn(big).filter((x) => x < 100000 && !(x > 1900 && x < 2100));
    actual(`Active list ${lists.active.total}, ex-employees ${lists.ex.total} (total ${total}); Headcount card text "${big.slice(0, 300)}".`);
    expect(nums, 'headcount total shown').toContain(total);
  });

  test('E2E-RPT-004 Diversity and Distribution reconcile @e2e @reports @prod-safe', async ({ page }) => {
    expected('Donut segments sum to the headcount total; each segment equals the matching group count (grouping key recorded — OI-723).');
    await signIn(page, 'qaAdmin');
    const lists = await employeeLists(page);
    const rows = [...lists.active.rows, ...lists.ex.rows];
    const total = lists.active.total + lists.ex.total;
    await open(page, null);
    const rep = new EmployeeReportPage(page);
    const segments = {};
    for (const title of ['Employee Diversity', 'Employee Distribution']) {
      // Hover each donut segment and read its tooltip
      const paths = rep.donutSegments(title);
      const values = [];
      for (let i = 0; i < Math.min(await paths.count(), 12); i++) {
        await paths.nth(i).hover().catch(() => {}); await page.waitForTimeout(400);
        const tip = (await rep.chartTooltip.innerText().catch(() => '')).replace(/\s+/g, ' ');
        if (tip && !values.includes(tip)) values.push(tip);
      }
      segments[title] = values;
    }
    const sum = (vals) => vals.reduce((s, v) => s + (Number((v.match(/(\d+)\s*$/) || v.match(/(\d+)/) || [0, 0])[1]) || 0), 0);
    const byBranch = rows.reduce((m, r) => { const b = col(r, /Branch/i) || '-'; m[b] = (m[b] || 0) + 1; return m; }, {});
    actual(`Total ${total}; Diversity segments ${segments['Employee Diversity'].join(' | ')} (sum ${sum(segments['Employee Diversity'])}); Distribution segments ${segments['Employee Distribution'].join(' | ')} (sum ${sum(segments['Employee Distribution'])}); list by branch ${JSON.stringify(byBranch)} (grouping key: record, OI-723).`);
    test.skip(!segments['Employee Diversity'].length && !segments['Employee Distribution'].length, 'Donut segments could not be read (no tooltip) — check by hand.');
    expect(sum(segments['Employee Diversity'])).toBe(total);
    expect(sum(segments['Employee Distribution'])).toBe(total);
  });

  test('E2E-RPT-005 Addition and Attrition reconcile @e2e @reports @prod-safe', async ({ page }) => {
    expected('Addition bar per month = employees joined that month; Attrition = terminated / exited employees per period (formula recorded, OI-720).');
    await signIn(page, 'qaAdmin');
    const lists = await employeeLists(page);
    const rows = [...lists.active.rows, ...lists.ex.rows];
    // 1. Joining month from the list (Date of Joining column, dd/mm/yyyy)
    const byMonth = {};
    for (const r of rows) { const m = String(col(r, /Join|DOJ/i) || '').match(/(\d{2})\/(\d{2})\/(\d{4})/); if (m) byMonth[`${m[3]}-${m[2]}`] = (byMonth[`${m[3]}-${m[2]}`] || 0) + 1; }
    test.skip(!Object.keys(byMonth).length, 'The Employee list shows no Date of Joining column — compare by hand from profiles.');
    // 3. Read the Addition card for the current month and the Attrition card
    await open(page, null);
    const rep = new EmployeeReportPage(page);
    const addition = (await rep.card('Employee Addition').innerText().catch(() => '')).replace(/\s+/g, ' ');
    const attrition = (await rep.card('Employee Attrition').innerText().catch(() => '')).replace(/\s+/g, ' ');
    const now = new Date(); const key = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    actual(`Joined per month (list) ${JSON.stringify(byMonth)}; ex-employees ${lists.ex.total}; Addition card "${addition.slice(0, 200)}"; Attrition card "${attrition.slice(0, 200)}" (formula: record, OI-720).`);
    if (byMonth[key]) expect(numbersIn(addition)).toContain(byMonth[key]);
    expect(numbersIn(attrition)).toContain(lists.ex.total);
  });

  test('E2E-RPT-006 A new QA employee flows into the Employee Report @e2e @reports', async ({ page, context }) => {
    needsYes('E2E-RPT-006', 'creating QA Auto Employee R1 (temp-mail inbox, welcome mail) in the QA Auto organisation');
    test.skip(envKey === 'production', 'Never on Production.');
    expected('Headcount +1; Addition for the current month +1; a Distribution / Diversity segment +1; R1 in Detailed Employee Report.');
    await open(page);
    const rep = new EmployeeReportPage(page);
    // 1. Before
    const headBefore = numbersIn((await rep.card('Employee Headcount').innerText().catch(() => '')));
    const addBefore = numbersIn((await rep.card('Employee Addition').innerText().catch(() => '')));
    // 2. Create QA Auto Employee R1 (DOJ today) with a temp-mail address
    const inbox = await createInbox(context);
    const last = `R${stamp()}`;
    const add = new AddEmployeePage(page); await add.open();
    await add.firstName.fill('QA Auto Employee'); await add.lastName.fill(last); await add.workEmail.fill(inbox.address);
    for (const label of ['Branch', 'Department', 'Designation', 'Job Type']) await add.chooseFirst(label).catch(() => {});
    await add.acceptAutoGeneratedId().catch(() => {});
    await add.pickDate('Date of Joining', { day: new Date().getDate() }).catch(() => {});
    await add.tickSupervisorNotApplicable().catch(() => {});
    await add.save();
    await pause(page, 5000);
    test.info().annotations.push({ type: 'Created data', description: `Employee QA Auto Employee ${last} (${inbox.address}), QA Auto org` });
    await inbox.dispose().catch(() => {});
    // 3. Reload the report
    await open(page, null);
    const headAfter = numbersIn((await rep.card('Employee Headcount').innerText().catch(() => '')));
    const addAfter = numbersIn((await rep.card('Employee Addition').innerText().catch(() => '')));
    const detailed = await allDetailedRows(page);
    const listed = detailed.some((r) => Object.values(r).join(' ').includes(last));
    actual(`Headcount numbers ${headBefore.join(',')} → ${headAfter.join(',')}; Addition ${addBefore.join(',')} → ${addAfter.join(',')}; R1 in Detailed report ${listed}.`);
    expect(Math.max(...headAfter)).toBe(Math.max(...headBefore) + 1);
    expect(addAfter.reduce((s, x) => s + x, 0)).toBeGreaterThan(addBefore.reduce((s, x) => s + x, 0));
    expect(listed).toBe(true);
  });

  test('E2E-RPT-007 Employee (non-admin) has no Reports menu @e2e @reports @prod-safe', async ({ page }) => {
    expected('No Reports menu; direct route /app/reports/employeereport refused or redirected (no data shown).');
    // 1. Sign in as the QA employee
    if (process.env.E2E_QA_AUTO_EMPLOYEE_USER && process.env.E2E_QA_AUTO_EMPLOYEE_PASSWORD) {
      const login = new LoginPage(page); await login.open(); await login.login(process.env.E2E_QA_AUTO_EMPLOYEE_USER, process.env.E2E_QA_AUTO_EMPLOYEE_PASSWORD);
      await new DashboardPage(page).waitUntilLoaded();
    } else await signIn(page, 'employee');
    // 2. Reports menu
    const reportsMenu = await new ReportsMenu(page).entryCount();
    // 3. Direct route
    await page.goto(EmployeeReportPage.URL, { waitUntil: 'domcontentloaded' }); await pause(page, 6000);
    const text = await mainText(page);
    const shown = CARDS.filter((c) => text.includes(c));
    actual(`Reports entries in menu ${reportsMenu}; direct route → ${page.url()}; report cards shown: ${shown.join(', ') || 'none'}.`);
    expect(reportsMenu).toBe(0);
    expect(shown).toEqual([]);
  });

  test('E2E-RPT-008 Preview columns and 5 rows @e2e @reports @prod-safe', async ({ page }) => {
    expected('Columns Employee Name, Employee ID, Branch, Department, Status; exactly 5 rows; Status readable ("Enabled", "On notice period"; currently US3 3.9.4 showed raw `enabled`).');
    await open(page);
    const preview = new EmployeeReportPage(page).preview;
    const headers = (await preview.locator('thead th').allInnerTexts()).map((h) => h.trim()).filter(Boolean);
    const rows = await rowsAsObjects(preview);
    const statuses = rows.map((r) => col(r, /^Status$/i));
    actual(`Columns ${headers.join(' | ')}; ${rows.length} row(s); statuses ${statuses.join(', ')}.`);
    test.skip(rows.length < 5, 'Test data: the QA Auto organisation has fewer than 6 employees.');
    for (const c of ['Employee Name', 'Employee ID', 'Branch', 'Department', 'Status']) expect(headers).toContain(c);
    expect(rows.length).toBe(5);
    if (statuses.some((s) => /^[a-z_]+$/.test(s || ''))) failureType('Known defect', 'raw status code in Employee Report Preview (US3 3.9.4) — still present');
    for (const s of statuses) expect(s).toMatch(/^(Enabled|Disabled|On notice period|Terminated|[A-Z][a-z]+( [a-z]+)*)$/);
  });

  test('E2E-RPT-009 Server-dependent extra columns @e2e @reports @prod-safe', async ({ page }) => {
    expected('Where shown (US3 3.9.4 style): Email, Designation, Date of Joining (dd/mm/yyyy), Job Type and Actions; not shown on 3.10.4 / US13 (record per server, not a defect).');
    await open(page);
    const preview = new EmployeeReportPage(page).preview;
    const headers = (await preview.locator('thead th').allInnerTexts()).map((h) => h.trim()).filter(Boolean);
    const extra = ['Email', 'Designation', 'Date of Joining', 'Job Type', 'Actions'].filter((c) => headers.includes(c));
    const rows = await rowsAsObjects(preview);
    const doj = rows.map((r) => col(r, /Date of Joining/i)).filter(Boolean);
    actual(`${envKey.toUpperCase()}: extra columns ${extra.join(', ') || 'none'}; Date of Joining values ${doj.slice(0, 3).join(', ') || '-'} (record per server — E4).`);
    test.info().annotations.push({ type: 'Record', description: `${envKey.toUpperCase()} preview extra columns: ${extra.join(', ') || 'none'}` });
    for (const d of doj) expect(d).toMatch(/^\d{2}\/\d{2}\/\d{4}$/);
  });

  test('E2E-RPT-010 Preview rows reconcile with Employee profile @e2e @reports @prod-safe', async ({ page }) => {
    expected('Name, ID, Branch, Department, Status of each of the 5 preview rows equal the profile; no "undefined undefined undefined" names (record any).');
    await open(page);
    const preview = new EmployeeReportPage(page).preview;
    const rows = await rowsAsObjects(preview);
    test.skip(!rows.length, 'Test data: no rows in the preview.');
    const lists = await employeeLists(page);
    const master = [...lists.active.rows, ...lists.ex.rows];
    const diffs = []; const undef = rows.filter((r) => /undefined/i.test(col(r, /Employee Name/i) || ''));
    for (const r of rows) {
      const m = master.find((x) => Object.values(x).join(' ').includes(col(r, /Employee ID/i)));
      if (!m) { diffs.push(`${col(r, /Employee ID/i)} not on the Employee lists`); continue; }
      const mt = Object.values(m).join(' ');
      for (const re of [/Employee Name/i, /Branch/i, /Department/i]) if (col(r, re) && !mt.includes(col(r, re))) diffs.push(`${col(r, /Employee ID/i)} ${re.source} "${col(r, re)}"`);
    }
    actual(`${rows.length} preview row(s); differences from the Employee lists: ${diffs.join('; ') || 'none'}; "undefined" names ${undef.length}.`);
    if (undef.length) failureType('Known defect', '"undefined undefined undefined" name in Employee Report Preview — still present');
    expect(undef).toEqual([]);
    expect(diffs).toEqual([]);
  });

  test('E2E-RPT-011 Preview row action icons @e2e @reports @prod-safe', async ({ page }) => {
    expected('Eye icon opens Employee Details (RPT-P-01-M1); second icon\'s action recorded (OI-724).');
    await open(page);
    const rep = new EmployeeReportPage(page);
    const row = rep.firstRow;
    const icons = rep.rowActionIcons(row);
    test.skip(!(await icons.count()), 'This server\'s preview has no Actions column (E2E-RPT-009).');
    // 1. Eye icon
    await icons.nth(0).click(); await pause(page, 2000);
    const details = (await dialog(page).innerText().catch(() => '')).replace(/\s+/g, ' ');
    await page.keyboard.press('Escape'); await page.waitForTimeout(800);
    // 2. Second icon: hover, click, record (nothing confirmed)
    let second = 'none';
    if (await icons.count() > 1) {
      await icons.nth(1).hover(); await page.waitForTimeout(500);
      const tip = (await rep.roleTooltips.allInnerTexts().catch(() => [])).join(' ');
      await icons.nth(1).click().catch(() => {}); await pause(page, 2000);
      second = `tip "${tip}", opened "${(await rep.topDialog.innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 120)}", url ${page.url()}`;
      await page.keyboard.press('Escape');
    }
    actual(`Eye → "${details.slice(0, 120)}"; second icon (OI-724): ${second}.`);
    expect(details).toMatch(/Employee Details/i);
  });

  test('E2E-RPT-012 Employee QR table columns and values @e2e @reports @prod-safe', async ({ page }) => {
    expected('Columns Name, ID, Branch, Department, Status, Age, Date of Join, Email, Designation; values equal the profile; Status readable; Age from DOB and Date of Join as a date (currently Age "-" and raw epoch — OI-725).');
    await open(page);
    const rep = new EmployeeReportPage(page);
    // 1. Employee QR (↗)
    await rep.expand('Employee QR', 2500);
    const scope = (await dialog(page).isVisible().catch(() => false)) ? dialog(page) : rep.card('Employee QR');
    const headers = (await scope.locator('thead th').allInnerTexts()).map((h) => h.trim()).filter(Boolean);
    const rows = (await rowsAsObjects(scope)).slice(0, 3);
    await page.keyboard.press('Escape');
    // 3. Compare 3 rows with the Employee lists
    const lists = await employeeLists(page);
    const master = [...lists.active.rows, ...lists.ex.rows].map((x) => Object.values(x).join(' '));
    const notFound = rows.filter((r) => !master.some((m) => m.includes(col(r, /^ID$/i)) && m.includes(col(r, /^Name$/i))));
    const epoch = rows.filter((r) => /^\d{10,13}$/.test(col(r, /Date of Join/i) || ''));
    const noAge = rows.filter((r) => (col(r, /^Age$/i) || '-') === '-');
    actual(`Columns ${headers.join(' | ')}; sample ${rows.map((r) => Object.values(r).join(' · ')).join(' || ')}; not matching the lists ${notFound.length}; epoch dates ${epoch.length}; Age "-" ${noAge.length}.`);
    expect(headers).toEqual(expect.arrayContaining(['Name', 'ID', 'Branch', 'Department', 'Status', 'Age', 'Date of Join', 'Email', 'Designation']));
    expect(notFound).toEqual([]);
    for (const r of rows) expect(col(r, /^Status$/i)).not.toMatch(/^[a-z_]+$/);
    if (epoch.length || noAge.length) failureType('Known defect', 'OI-725 Employee QR Age "-" / Date of Join raw epoch — still present');
    expect(epoch).toEqual([]);
    expect(noAge).toEqual([]);
  });

  test('E2E-RPT-013 Employee Details sections reconcile with profile; Close @e2e @reports @prod-safe', async ({ page }) => {
    expected('Title "Employee Details"; Download as PDF link at top, Download PDF and Close in footer; Basic / Personal / Professional sections equal the profile; nothing editable; Close shuts the modal.');
    await open(page);
    const rep = new EmployeeReportPage(page);
    const row = rep.rowWith(/QA Auto/);
    test.skip(!(await row.count()), 'Test data: no QA Auto employee row in the preview.');
    const id = (await row.locator('td').nth(1).innerText()).trim();
    // 1. Eye icon; 2. sections
    await rep.rowActionIcons(row).first().click(); await pause(page, 2500);
    const details = new EmployeeDetailsModal(page);
    const d = details.root;
    const text = (await d.innerText()).replace(/\s+/g, ' ');
    const editable = await details.editableControls.count();
    const labels = ['Name', 'Email', 'Branch', 'Department', 'Designation', 'Status', 'Gender', 'Age', 'Marital Status', 'Blood Group', 'Nationality', 'Personal Email', 'Languages', 'Job Type'];
    const missing = labels.filter((l) => !text.includes(l));
    // 3. Compare with the employee profile (Active list row)
    await details.closeButton.click();
    const closed = !(await d.isVisible().catch(() => false));
    const lists = await employeeLists(page);
    const m = [...lists.active.rows, ...lists.ex.rows].find((x) => Object.values(x).join(' ').includes(id));
    const diff = m ? Object.values(m).filter((v) => v && v.length > 2 && !/^\d+$/.test(v) && !text.includes(v)).slice(0, 5) : ['profile not found'];
    actual(`Details of ${id}: download links ${/Download as PDF/i.test(text)} / ${/Download PDF/i.test(text)}; missing labels ${missing.join(', ') || 'none'}; editable controls ${editable}; list values not in the modal ${diff.join(', ') || 'none'}; Close shut it ${closed}.`);
    expect(text).toMatch(/Employee Details/);
    expect(text).toMatch(/Download as PDF/i);
    expect(text).toMatch(/Download PDF/i);
    expect(missing).toEqual([]);
    expect(editable).toBe(0);
    expect(diff).toEqual([]);
    expect(closed).toBe(true);
  });

  test('E2E-RPT-014 Download as PDF / Download PDF @e2e @reports', async ({ page }) => {
    needsYes('E2E-RPT-014', 'file downloads (PDF of a QA employee only)');
    expected('Each gives a PDF of that employee with the same values as the modal (output recorded — OI-726).');
    await open(page);
    const rep = new EmployeeReportPage(page);
    const row = rep.rowWith(/QA Auto/);
    test.skip(!(await row.count()), 'Test data: no QA Auto employee row in the preview.');
    await rep.rowActionIcons(row).first().click(); await pause(page, 2500);
    const details = new EmployeeDetailsModal(page);
    const files = [];
    for (const name of [/^\s*Download as PDF\s*$/i, /^\s*Download PDF\s*$/i]) {
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }).catch(() => null), details.downloadLink(name).click()]);
      const path = dl ? await dl.path() : null;
      files.push({ name: dl ? dl.suggestedFilename() : 'none', head: path ? fs.readFileSync(path).subarray(0, 5).toString() : '' });
    }
    actual(files.map((f) => `${f.name} (${f.head})`).join('; ') + ' — values vs modal: record by hand (OI-726).');
    for (const f of files) { expect(f.name).toMatch(/\.pdf$/i); expect(f.head).toBe('%PDF-'); }
  });

  test('E2E-RPT-015 Detailed Employee Report: open, layout, pager, sort @e2e @reports @prod-safe', async ({ page }) => {
    expected('Title "Detailed Employee Report"; Customize Table, Download All; row checkboxes; 10 rows per page; sorting reorders all rows; Status readable (currently raw code e.g. on_notice_period — OI-729).');
    await open(page);
    // 1. Header icon beside "Employee Report Preview"
    await new EmployeeReportPage(page).previewHeaderIcon.click().catch(() => page.goto(DetailedEmployeeReportPage.URL));
    await pause(page, 5000);
    await expect(page).toHaveURL(/employeereport\/detailedReport/);
    const detailed = new DetailedEmployeeReportPage(page);
    // 2. Header
    const text = await mainText(page);
    const first = await rowsAsObjects(detailed.main);
    const boxes = await detailed.rowCheckboxes.count();
    // 4. Sort by Name asc / desc
    const nameHeader = detailed.nameHeader;
    await nameHeader.click(); await pause(page, 2000);
    const asc = (await rowsAsObjects(detailed.main)).map((r) => col(r, /Name/i));
    await nameHeader.click(); await pause(page, 2000);
    const desc = (await rowsAsObjects(detailed.main)).map((r) => col(r, /Name/i));
    const cmp = (a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' });
    // 5. Tick row checkboxes (selection only)
    if (boxes) await detailed.rowCheckboxes.first().click().catch(() => {});
    const raw = first.map((r) => col(r, /^Status$/i)).filter((s) => /^[a-z]+(_[a-z]+)+$/.test(s || ''));
    actual(`Title ${/Detailed Employee Report/.test(text)}; Customize Table ${/Customize Table/.test(text)}; Download All ${/Download All/.test(text)}; ${first.length} rows on page 1; row checkboxes ${boxes}; asc ${asc.slice(0, 3).join(', ')}; desc ${desc.slice(0, 3).join(', ')}; raw statuses ${raw.join(', ') || 'none'}.`);
    expect(text).toMatch(/Detailed Employee Report/);
    expect(text).toMatch(/Customize Table/);
    expect(text).toMatch(/Download All/);
    expect(boxes).toBeGreaterThan(0);
    expect(first.length).toBeLessThanOrEqual(10);
    expect(asc).toEqual([...asc].sort(cmp));
    expect(desc).toEqual([...desc].sort(cmp).reverse());
    if (raw.length) failureType('Known defect', 'OI-729 raw status code in Detailed Employee Report — still present');
    expect(raw).toEqual([]);
  });

  test('E2E-RPT-016 Detailed report total reconciles with Employee lists @e2e @reports @prod-safe', async ({ page }) => {
    expected('Row total = all employees (active + disabled + terminated); the terminated and disabled QA employees are listed.');
    await signIn(page, 'qaAdmin');
    const lists = await employeeLists(page);
    const total = lists.active.total + lists.ex.total;
    // 1. Count rows across all pages
    const rows = await allDetailedRows(page);
    const status = (re) => rows.filter((r) => re.test(col(r, /^Status$/i) || ''));
    actual(`Detailed rows ${rows.length}; lists ${lists.active.total} + ${lists.ex.total} = ${total}; terminated rows ${status(/terminat/i).length}, disabled rows ${status(/disabl/i).length}.`);
    expect(rows.length).toBe(total);
    if (lists.ex.total) expect(status(/terminat|exit/i).length).toBeGreaterThan(0);
  });

  test('E2E-RPT-017 Download All (and with selected rows) @e2e @reports', async ({ page }) => {
    needsYes('E2E-RPT-017', 'file downloads containing employee data (QA Auto organisation only)');
    test.skip(envKey === 'production', 'Never on Production.');
    expected('File holds all employees with the visible columns; whether a selection limits the export is recorded (OI-727).');
    await signIn(page, 'qaAdmin');
    const rows = await allDetailedRows(page);
    const detailed = new DetailedEmployeeReportPage(page); await detailed.open();
    const download = async () => {
      const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60_000 }).catch(() => null), detailed.downloadAllButton.click()]);
      if (!dl) return { name: 'none', lines: 0, content: '' };
      const content = fs.readFileSync(await dl.path(), 'latin1');
      return { name: dl.suggestedFilename(), lines: content.split(/\r?\n/).filter(Boolean).length - 1, content };
    };
    // 1. Download All
    const all = await download();
    // 2. Tick 2 rows, download again
    const boxes = detailed.rowCheckboxes;
    await boxes.nth(0).click().catch(() => {}); await boxes.nth(1).click().catch(() => {});
    const selected = await download();
    actual(`All: ${all.name} ${all.lines} data line(s) vs ${rows.length} employees; with 2 selected: ${selected.name} ${selected.lines} line(s) (OI-727: record).`);
    expect(all.name).not.toBe('none');
    if (/\.csv$/i.test(all.name)) expect(all.lines).toBe(rows.length);
  });

  test('E2E-RPT-018 Customize Table: every option in every group @e2e @reports @prod-safe', async ({ page }) => {
    expected('Title "Table Columns"; BASIC / PERSONAL / PROFESSIONAL INFORMATION / ACTIONS groups with the documented options; each tick shows / untick hides the column; defaults, apply / close and persistence recorded (OI-727); Blood Group values empty (OI-728).');
    await signIn(page, 'qaAdmin');
    const detailed = new DetailedEmployeeReportPage(page); await detailed.open();
    // 1. Customize Table; 2. groups and defaults
    await detailed.openCustomizeTable(1500);
    const panel = detailed.columnsPanel;
    const text = (await panel.innerText()).replace(/\s+/g, ' ');
    const groups = { 'BASIC INFORMATION': ['Employee Name', 'ID', 'Email', 'Branch', 'Department', 'Designation', 'Status'], 'PERSONAL INFORMATION': ['Gender', 'Date of Birth', 'Age', 'Marital Status', 'Blood Group', 'Nationality', 'Personal Email', 'Contact Number', 'Languages Spoken', 'Permanent Address', 'Present Address'], 'PROFESSIONAL INFORMATION': ['Date of Joining', 'Job Type'], ACTIONS: ['Actions'] };
    const missing = Object.entries(groups).flatMap(([g, opts]) => [g, ...opts].filter((o) => !text.toUpperCase().includes(o.toUpperCase())));
    const boxes = detailed.columnCheckboxes;
    const defaults = await boxes.evaluateAll((b) => b.map((x) => x.getAttribute('aria-checked') === 'true' || x.checked));
    // 3. Tick every option, then untick each in turn (checking the column count)
    for (let i = 0; i < defaults.length; i++) if (!defaults[i]) await boxes.nth(i).click();
    await pause(page, 1000);
    const allCols = (await tableHeaders(page)).length;
    const wrong = [];
    for (let i = 0; i < defaults.length; i++) {
      await boxes.nth(i).click(); await page.waitForTimeout(600);
      if ((await tableHeaders(page)).length !== allCols - 1) wrong.push(i);
      await boxes.nth(i).click(); await page.waitForTimeout(600);
    }
    const blood = (await rowsAsObjects(detailed.main)).map((r) => col(r, /Blood Group/i)).filter((v) => v && v !== '-');
    // Restore the defaults, close, reload (persistence recorded)
    for (let i = 0; i < defaults.length; i++) if (!defaults[i]) await boxes.nth(i).click();
    await page.keyboard.press('Escape');
    const colsBeforeReload = (await tableHeaders(page)).length;
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 5000);
    actual(`Title "Table Columns" ${/Table Columns/i.test(text)}; missing ${missing.join(', ') || 'none'}; defaults ticked ${defaults.filter(Boolean).length}/${defaults.length}; all columns ${allCols}; toggles not hiding exactly one column: ${wrong.join(', ') || 'none'}; Blood Group values ${blood.length} (OI-728); columns ${colsBeforeReload} → ${(await tableHeaders(page)).length} after reload (OI-727).`);
    expect(text).toMatch(/Table Columns/i);
    expect(missing).toEqual([]);
    expect(wrong).toEqual([]);
    expect(blood).toEqual([]);
  });
});
