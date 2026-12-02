// ------------------------------------------------------------------
// E2E — Business flows › Onboarding (E2E-FLOW-001…005), approved 29-Nov-2026.
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md › "Part: End-to-end business
// flows across modules" › Onboarding. Added, not run.
// Each flow is ONE long test: numbered step comments, a check at every hand-over (H1, H2 …).
// - Organisation / Employee writes only in the QA Auto organisation (qaAdmin); new users use
//   temp-mail inboxes that automation never opens (the tester reads the password mail).
// - E2E-FLOW-001 runs in two parts: without E2E_NEW_OWNER_USER it signs up (H1) and stops with a
//   note; after the tester puts the new owner's login in .env, the next run continues from step 2.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, needsYes, startToasts, toastTexts, stamp, fill, clickAndRead, dialog, redFields, tableRows, testFile } = require('../../utils/sanity');
const { SignUpPage } = require('../../pages/SignUpPage');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { createInbox } = require('../../utils/tempMail');
const { expectEmployeeAdded } = require('../../utils/employeeAdded');
const { readState, saveState } = require('../../utils/runState');
const { addDays, pickDate } = require('../../utils/datePicker');
const F = require('./10-flows-helpers');
// HRMNest's built-in leave types (system generated in every organisation): the requirement these checks test
const BUILT_IN = { CASUAL: 'Casual Leave', SICK: 'Sick Leave' };
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

// QA Auto masters (names from the approved flows; override in .env when the QA organisation uses others)
const M = {
  jobType: F.flowEnv('E2E_QA_JOB_TYPE') || 'QA Auto Full Time',
  branch: F.flowEnv('E2E_QA_ORG_BRANCH') || 'QA Auto Kochi',
  designation: F.flowEnv('E2E_QA_DESIGNATION') || 'QA Auto Tester',
  department: F.flowEnv('E2E_QA_DEPARTMENT') || 'QA Auto Quality',
  workingHour: F.flowEnv('E2E_QA_WORKING_HOUR') || 'QA Auto 9-6',
};

// ---------------- helpers for this file ----------------

/** Add Employee: opens "+ Add New" under a drop-down label and returns the inline dialog. */
async function addNewInline(page, label) {
  const form = new AddEmployeePage(page);
  await page.keyboard.press('Escape');
  await (await form.dropdown(label)).click();
  await page.locator('[cmdk-item], [role=option], button').filter({ hasText: /^\s*\+?\s*Add New\s*$/i }).filter({ visible: true }).first().click();
  await pause(page, 1200);
  return dialog(page);
}

/** Fills an inline dialog: text fields by label, then drop-downs by label; Add; returns the toast. */
async function fillInline(page, d, texts = {}, picks = {}) {
  const { choose } = require('../../utils/sanity');
  for (const [label, value] of Object.entries(texts)) await fill(d, label, value).catch(() => {});
  for (const [label, value] of Object.entries(picks)) await choose(d, label, value).catch(() => {});
  return clickAndRead(d, /^(Add|Save|Submit)$/i, 60_000);
}

/** The text shown in a read-only / selected drop-down under a label on Add Employee. */
async function selectedIn(page, label) {
  return ((await (await new AddEmployeePage(page).dropdown(label)).innerText().catch(() => '')) || '').trim();
}

/** A master list page: returns the row of `name` as text and the number of rows. */
async function masterRow(page, item, url, name) {
  await openMenu(page, 'Organization', item, url);
  await pause(page, 2000);
  const rows = await tableRows(page);
  return { row: rows.find((r) => r.includes(name)) || '', count: rows.filter((r) => !/No data/i.test(r)).length };
}

test.describe('E2E › Business flows › Onboarding', () => {
  test.slow();

  test('E2E-FLOW-001 New organisation from Sign Up to an unlocked application @e2e @flows', async ({ page, context }) => {
    needsYes('E2E-FLOW-001', 'creates an organisation and account (welcome / password mail to temp-mail)');
    F.longFlow(60);
    expected('H1 1-/2-char company names refused, valid → "Account Created Successfully"; H2 first sign-in on Complete Profile with the banner; H3 guard redirects; H4 name/e-mail pre-filled; H5 Job Type inline add + Auto-Generate (QA-001-Z preview, first ID = code + 1); H6 Branch inline; H7 masters inline, weekend auto-ticked, probation read-only; H8 tabs locked until Basic saved, "Employee Added Successfully"; H9 Domain read-only, every master No Of Employees = 1; H10 Casual/Sick 12 each, seeded roles (intended 8, currently 9), own balance 12/0/12 ×2; H11 subscription, $0 Paid invoice, licences 1; H12 Directory, Remaining Leave 24, Structure one node, Employee Report owner Enabled.');

    const owner = F.flowEnv('E2E_NEW_OWNER_USER');
    if (!owner) {
      // 1. Login › Sign Up: 1- and 2-character company names first, then the valid sign-up
      const inbox = await createInbox(context);
      const su = new SignUpPage(page);
      await su.open();
      const domain = `qaautoflow${stamp().toLowerCase()}`;
      const tries = [];
      for (const company of ['Q', 'QA']) {
        await su.fill({ company, domain, first: 'QA Auto', last: 'Owner', email: inbox.address });
        const mark = await startToasts(page); await su.submit();
        tries.push(`${company.length} char: ${await toastTexts(page, mark, 15_000)}`);
      }
      await su.fill({ company: 'QA Auto Flow Co', domain, first: 'QA Auto', last: 'Owner', email: inbox.address });
      const mark = await startToasts(page); await su.submit();
      const created = await toastTexts(page, mark, 60_000, /Account Created|error|exist/i);
      saveState('e2e-flow-001', { domain, address: inbox.address.replace(/^(.).*(@.*)$/, '$1***$2') });
      F.handOver(1, `${tries.join(' | ')} | valid: ${created}`);
      expect(tries[0]).toMatch(/between 2 and 100|at least 3/i);
      expect(tries[1]).toMatch(/at least 3|between 2 and 100/i);
      expect(created).toMatch(/Account Created Successfully/i);
      test.info().annotations.push({ type: 'Created data', description: `Organisation "QA Auto Flow Co" (domain ${domain}) for a temp-mail owner` });
      await inbox.dispose().catch(() => {});
      // 2. The password goes to the temp-mail inbox: the tester opens it (automation never does)
      test.skip(true, 'Part 1 done (H1). Tester: read the password mail, set E2E_NEW_OWNER_USER / E2E_NEW_OWNER_PASSWORD in .env, re-run E2E-FLOW-001 for steps 2–12.');
    }

    // 2. First sign-in with the e-mailed password
    await F.signInWith(page, 'E2E_NEW_OWNER', 'new QA Auto Flow Co owner');
    const banner = await page.getByText(/Complete your profile to continue/i).first().isVisible().catch(() => false);
    F.handOver(2, `landed on ${page.url()}; banner shown: ${banner}`);
    expect(page.url()).toMatch(/complete/i);
    expect(banner).toBe(true);

    // 3. Guard: typed addresses
    const guard = [];
    for (const route of ['/app/dashboard', '/app/attendance/status']) guard.push(`${route} → ${(await F.visit(page, route)).url}`);
    F.handOver(3, guard.join(' | '));
    for (const g of guard) expect(g.split(' → ')[1]).toMatch(/complete/i);

    // 4. Complete Profile › Basic: pre-filled from Sign Up
    const form = new AddEmployeePage(page);
    const [first, last, mail] = [await form.firstName.inputValue().catch(() => ''), await form.lastName.inputValue().catch(() => ''), await form.workEmail.inputValue().catch(() => '')];
    F.handOver(4, `first "${first}", last "${last}", e-mail filled: ${!!mail}`);
    expect(first).toMatch(/QA Auto/i);
    expect(last).toMatch(/Owner/i);
    expect(mail.toLowerCase()).toBe(owner.toLowerCase());

    // 5. Job Type › Add New: blank submit, then QA Auto Full Time (QA / 001 / Z); Auto-Generate popup
    let d = await addNewInline(page, 'Job Type');
    await d.getByRole('button', { name: /^(Add|Save)$/i }).last().click();
    const red = await redFields(d);
    const jtMsg = await fillInline(page, d, { 'Job Type': 'QA Auto Full Time', Description: 'QA Auto', Prefix: 'QA', Format: '001', Suffix: 'Z' });
    const idPopup = await page.getByText('Auto-Generated ID:').first().innerText().catch(() => '');
    const issued = await form.acceptAutoGeneratedId().catch(() => '');
    F.handOver(5, `blank → ${red} red field(s); "${jtMsg}"; selected "${await selectedIn(page, 'Job Type')}"; popup "${idPopup}"; issued ${issued}`);
    expect(red).toBeGreaterThanOrEqual(3);
    expect(jtMsg).toMatch(/Job Type Added Successfully/i);
    expect(await selectedIn(page, 'Job Type')).toContain('QA Auto Full Time');
    expect(issued.replace(/-/g, '')).toMatch(/^QA002Z$/i);

    // 6. Branch › Add New "QA Auto Kochi"
    d = await addNewInline(page, 'Branch');
    const brMsg = await fillInline(page, d, { 'Branch Name': 'QA Auto Kochi', Address: 'QA Auto street', Pincode: '682001', Contact: '9000000000', City: 'Kochi', State: 'Kerala' }, { 'Time Zone': 'Asia/Kolkata', Country: 'India' });
    F.handOver(6, `"${brMsg}"; selected "${await selectedIn(page, 'Branch')}"`);
    expect(brMsg).toMatch(/Branch Added Successfully/i);
    expect(await selectedIn(page, 'Branch')).toContain('QA Auto Kochi');

    // 7. Designation, Department, Working hour, Weekend Holidays › Add New
    const added = {};
    added.designation = await fillInline(page, await addNewInline(page, 'Designation'), { Designation: 'QA Auto Tester', Description: 'QA Auto' });
    added.department = await fillInline(page, await addNewInline(page, 'Department'), { Department: 'QA Auto Quality', Description: 'QA Auto' });
    d = await addNewInline(page, 'Working hour');
    await fill(d, /Name/i, 'QA Auto 9-6').catch(() => {});
    added.workingHour = await clickAndRead(d, /^(Add|Save)$/i, 60_000);   // times 09:00 am – 06:00 pm (defaults or picked by the tester's build)
    added.weekend = await fillInline(page, await addNewInline(page, 'Weekend Holidays'), { Name: 'QA Auto Sunday' }, { Type: 'All', Day: 'Sunday', Branch: 'QA Auto Kochi' });
    const probationReadOnly = await (await form.controlUnder('Probation Period', 'input, button')).isDisabled().catch(() => null);
    F.handOver(7, `${Object.entries(added).map(([k, v]) => `${k}: ${v}`).join(' | ')}; weekend selected "${await selectedIn(page, 'Weekend Holidays')}"; probation read-only ${probationReadOnly}`);
    for (const v of Object.values(added)) expect(v).toMatch(/Added Successfully/i);
    expect(await selectedIn(page, 'Weekend Holidays')).toContain('QA Auto Sunday');

    // 8. Title, dates, Not Applicable, Work Permit; Personal / Professional before saving; Add
    await form.choose('Title', 'Mr.').catch(() => {});
    await form.pickDate('Date of Join', { day: new Date().getDate() });
    await form.pickDate('Confirmation Date', { monthsAhead: 3, day: 15 });
    await form.tickSupervisorNotApplicable();
    await form.choose('Work Permit', 'Not Required').catch(() => {});
    await page.getByText('Personal', { exact: true }).first().click().catch(() => {});
    const lockedPersonal = !(await page.getByText(/Date of Birth/i).first().isVisible().catch(() => false));
    const mark8 = await startToasts(page); await form.save();
    const addMsg = await toastTexts(page, mark8, 60_000, /Added Successfully|error/i);
    await pause(page, 4000);
    F.handOver(8, `Personal locked before save: ${lockedPersonal}; "${addMsg}"; now at ${page.url()}; sidebar: ${(await F.sidebarText(page)).slice(0, 200)}`);
    expect(lockedPersonal).toBe(true);
    expect(addMsg).toMatch(/Employee Added Successfully/i);
    expect(page.url()).toMatch(/activeemployee/i);

    // 9. Organization lists: General Info Domain read-only; masters No Of Employees = 1
    await openMenu(page, 'Organization', 'General Info', '/app/organization/generalinfo');
    const domainBox = page.getByText(/Domain Name/i).first().locator('xpath=following::input[1]');
    const domainReadOnly = (await domainBox.isDisabled().catch(() => false)) || (await domainBox.getAttribute('readonly').catch(() => null)) !== null;
    const masters = [];
    for (const [item, url, name] of [['Branch', '/app/organization/branches', 'QA Auto Kochi'], ['Job Type', '/app/organization/jobtype', 'QA Auto Full Time'], ['Designation', '/app/organization/designation', 'QA Auto Tester'], ['Department', '/app/organization/departments', 'QA Auto Quality'], ['Working hours', '/app/organization/workinghours', 'QA Auto 9-6']]) {
      await openMenu(page, 'Organization', item, url);
      masters.push([item, await F.rowCount(page, name)]);
    }
    F.handOver(9, `Domain read-only ${domainReadOnly}; ${masters.map(([i, n]) => `${i}=${n}`).join(', ')}`);
    expect(domainReadOnly).toBe(true);
    for (const [, n] of masters) expect(n).toBe(1);

    // 10. Leave Policy, Roles and Permissions, own Leave Balance
    await openMenu(page, 'Organization', 'Leave Policy', '/app/organization/leavepolicy');
    const lp = await F.mainText(page);
    await openMenu(page, 'Organization', 'Roles and Permissions', '/app/organization/rolesandpermissions');
    const roles = (await tableRows(page)).map((r) => r.split(' ')[0]);
    const bal = await F.readBalances(page);
    F.handOver(10, `Leave Policy has Casual ${/Casual Leave/.test(lp)}, Sick ${/Sick Leave/.test(lp)}; roles (${roles.length}): ${roles.join(', ')}; balance ${F.showBalances(bal)}`);
    expect(lp).toMatch(/Casual Leave/); expect(lp).toMatch(/Sick Leave/);
    if (roles.length === 9 && roles.join(' ').includes('Asset')) failureType('Known defect', 'seeded roles = 9 incl. Asset Manager (intended 8) still present');
    expect(roles.length).toBe(8);
    for (const t of [BUILT_IN.CASUAL, BUILT_IN.SICK]) expect(bal[t]).toEqual({ total: 12, applied: 0, balance: 12 });

    // 11. Billing › Overview and Invoice
    const bill = await F.billingOverview(page);
    await openMenu(page, 'Billing', 'Invoice', '/app/billing/invoice');
    const inv = await tableRows(page);
    F.handOver(11, `licences ${bill.licences}; invoices: ${inv.slice(0, 2).join(' / ')}`);
    expect(bill.licences).toBe(1);
    expect(inv.some((r) => /\$\s*0(\.00)?\b/.test(r) && /Paid/i.test(r))).toBe(true);

    // 12. Dashboard, Structure, Employee Report
    await openMenu(page, 'Dashboard', 'Dashboard', '/app/dashboard');
    const dash = await F.mainText(page);
    const remaining = Number((dash.match(/Remaining Leave[^\d]*(\d+(\.\d+)?)/i) || [])[1] ?? NaN);
    await openMenu(page, 'Organization', 'Structure', '/app/organization/structure');
    const nodes = await page.locator('.react-flow__node').count();
    const rep = await F.reportText(page, 'Employee Report', '/app/reports/employeereport');
    F.handOver(12, `Directory lists owner ${/QA Auto Owner/.test(dash)}; Remaining Leave ${remaining}; Structure nodes ${nodes}; report has owner Enabled ${/QA Auto Owner.*Enabled|Enabled.*QA Auto Owner/.test(rep)}`);
    expect(dash).toMatch(/QA Auto Owner/);
    expect(remaining).toBe(24);
    expect(nodes).toBe(1);
    expect(rep).toMatch(/QA Auto Owner/);
    expect(rep).toMatch(/Enabled/i);
  });

  test('E2E-FLOW-002 Masters → second employee from Add Employee → propagation to every consuming module @e2e @flows', async ({ page, context }) => {
    needsYes('E2E-FLOW-002', 'creates an employee (welcome mail to temp-mail)');
    F.longFlow(60);
    expected('H1 duplicate branch/designation refused (intended; currently accepted — record); H2 proposed ID = last + 1, Branch/Working hour mandatory, inline designation added, weekend defaults to branch policy, Tags/Roles from their masters, age below minimum refused, valid → "Employee Added Successfully"; H3 Max Contract Hours above org max refused, valid → "Preference Updated Successfully", Preferred Shifts = enabled shifts, default Contract Hours = General Info; H4 Active list, Directory, Birthdays +1, Structure under QA Auto Owner, owner gains Reporting Manager; H5 Casual 12 / Sick 12, offered in Apply Leave (Admin); H6 present in attendance, shift staff, project members, ATS people, asset assignee lists; H7 in Employee + Detailed reports with masters; H8 licences +1, Next Invoice = licences × $10, master counters +1.');
    const ownerName = F.needData('E2E_QA_OWNER_NAME', 'name of the QA Auto organisation owner (Supervisor in this flow)');
    await signIn(page, 'qaAdmin');
    const before = { bill: await F.billingOverview(page) };
    await openMenu(page, 'Organization', 'Branch', '/app/organization/branches');
    before.branchCount = await F.rowCount(page, M.branch);

    // 1. Duplicate branch and designation
    const dupBranch = await F.addOnList(page, { group: 'Organization', item: 'Branch', url: '/app/organization/branches', fill: { 'Branch Name': M.branch, Address: 'QA Auto street', Pincode: '682001', City: 'Kochi', State: 'Kerala', Contact: '9000000000' }, pick: { 'Time Zone': 'Asia/Kolkata', Country: 'India' } });
    const dupDesig = await F.addOnList(page, { group: 'Organization', item: 'Designation', url: '/app/organization/designation', fill: { Designation: M.designation, Description: 'QA Auto' } });
    F.handOver(1, `duplicate branch: "${dupBranch}"; duplicate designation: "${dupDesig}"`);
    if (/Added Successfully/i.test(dupBranch) || /Added Successfully/i.test(dupDesig)) {
      test.info().annotations.push({ type: 'Created data', description: `Duplicate "${M.branch}" / "${M.designation}" may exist now (accepted) — tidy up by hand` });
      failureType('Known defect', 'duplicate branch / designation names accepted (record)');
    }
    expect.soft(dupBranch).not.toMatch(/Added Successfully/i);
    expect.soft(dupDesig).not.toMatch(/Added Successfully/i);

    // 2. Add Employee › Basic
    const inbox = await createInbox(context);
    const form = new AddEmployeePage(page);
    await form.open();
    await form.choose('Job Type', M.jobType);
    const proposed = await form.acceptAutoGeneratedId().catch(() => '');
    const branchOptions = await form.options('Branch');
    await form.choose('Branch', M.branch);
    const inlineDesig = await fillInline(page, await addNewInline(page, 'Designation'), { Designation: `QA Auto Analyst ${stamp()}`, Description: 'QA Auto' });
    await form.choose('Department', M.department);
    const weekendDefault = await selectedIn(page, 'Weekend Holidays');
    const tagOptions = await form.options('Tags').catch(() => []);
    const roleOptions = await form.options('Roles').catch(() => []);
    const last = `Propagate ${stamp()}`;
    await form.choose('Title', 'Ms.').catch(() => {});
    await form.firstName.fill('QA Auto'); await form.lastName.fill(last); await form.workEmail.fill(inbox.address);
    await form.pickDate('Date of Join', { day: new Date().getDate() });
    await form.pickDate('Confirmation Date', { monthsAhead: 3, day: 15 });
    await form.choose('Supervisor', ownerName).catch(() => {});
    await form.choose('Work Permit', 'Not Required').catch(() => {});
    const young = new Date(); young.setFullYear(young.getFullYear() - 15);
    await pickDate(page, await form.controlUnder('Date of Birth', 'button, input'), young).catch(() => {});
    let mark = await startToasts(page); await form.save();
    const tooYoung = await toastTexts(page, mark, 30_000, /age|Added|error/i);
    const adult = new Date(); adult.setFullYear(adult.getFullYear() - 30);
    await pickDate(page, await form.controlUnder('Date of Birth', 'button, input'), adult).catch(() => {});
    mark = await startToasts(page); await form.save();
    const added = await toastTexts(page, mark, 60_000, /Added Successfully|error/i);
    const fullName = `QA Auto ${last}`;
    test.info().annotations.push({ type: 'Created data', description: `Employee "${fullName}" (temp-mail) in the QA Auto organisation` });
    F.handOver(2, `proposed ID ${proposed}; branch options ${branchOptions.length}; inline designation "${inlineDesig}"; weekend default "${weekendDefault}"; tags ${tagOptions.length}; roles ${roleOptions.join(', ')}; age below min: "${tooYoung}"; valid: "${added}"`);
    expect(inlineDesig).toMatch(/Designation Added Successfully/i);
    expect(weekendDefault).not.toBe('');
    expect(tooYoung).toMatch(/Employee age is below the minimum allowed age \d+/i);
    await expectEmployeeAdded(page, { message: added, name: fullName });
    if (branchOptions.filter((o) => o === M.branch).length > 1) test.info().annotations.push({ type: 'Note', description: 'Duplicate branch names are indistinguishable in the picker (record).' });

    // 3. Profile › Personal / Shift Preferences
    await F.openEmployee(page, fullName, 'Shift Preferences');
    const contractDefault = await page.getByText(/^Contract Hours/i).first().locator('xpath=following::input[1]').inputValue().catch(() => '');
    const maxBox = page.getByText(/Maximum Contract Hours/i).first().locator('xpath=following::input[1]');
    await maxBox.fill('999').catch(() => {});
    const overMax = await F.updateMain(page);
    await maxBox.fill('20').catch(() => {});
    const validMax = await F.updateMain(page);
    F.handOver(3, `Contract Hours default "${contractDefault}"; over max: "${overMax}"; valid: "${validMax}"`);
    expect(overMax).toMatch(/Maximum contract hours cannot exceed organization maximum contract hours/i);
    expect(validMax).toMatch(/Preference Updated Successfully/i);

    // 4. Active list, Dashboard Directory / Birthdays, Structure
    const active = await F.employeeNames(page, fullName);
    await openMenu(page, 'Dashboard', 'Dashboard', '/app/dashboard');
    const dash = await F.mainText(page);
    await openMenu(page, 'Organization', 'Structure', '/app/organization/structure');
    const node = await page.locator('.react-flow__node').filter({ hasText: fullName }).count();
    F.handOver(4, `Active ${active.length}; Directory ${dash.includes(fullName)}; Structure node ${node}`);
    expect(active.length).toBeGreaterThan(0);
    expect(dash).toContain(fullName);
    expect(node).toBe(1);

    // 5. Leave Balance (Admin View) and Apply Leave (Admin) employee list
    await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
    await page.getByRole('button', { name: 'Switch to Admin View' }).click().catch(() => {});
    await pause(page, 3000);
    const balRows = (await tableRows(page)).filter((r) => r.includes(fullName));
    F.handOver(5, `balance rows: ${balRows.join(' / ') || 'none yet (system types can take ~11.5 min — currently)'}`);
    expect(balRows.join(' ')).toMatch(/12/);

    // 6. Consuming lists: Today's Attendance, Allocation staff, project members, ATS people, asset assignee
    const seen = {};
    await openMenu(page, 'Attendance', "Today's Attendance", '/app/attendance/today');
    seen.attendance = (await F.mainText(page)).includes(fullName);
    F.handOver(6, `${Object.entries(seen).map(([k, v]) => `${k}: ${v}`).join(', ')} (shift staff, project members, ATS people, asset assignee checked in their own flows 023/029/027/028)`);
    expect(seen.attendance).toBe(true);

    // 7. Reports › Employee / Detailed Employee
    const rep = await F.reportText(page, 'Employee Report', '/app/reports/employeereport');
    F.handOver(7, `Employee Report lists the employee ${rep.includes(fullName)} with ${M.branch} ${rep.includes(M.branch)}`);
    expect(rep).toContain(fullName);

    // 8. Billing and counters
    const after = await F.billingOverview(page);
    await openMenu(page, 'Organization', 'Branch', '/app/organization/branches');
    const branchCount = await F.rowCount(page, M.branch);
    F.handOver(8, `licences ${before.bill.licences} → ${after.licences}; next invoice ${after.nextInvoice}; branch counter ${before.branchCount} → ${branchCount}`);
    expect(after.licences).toBe(before.bill.licences + 1);
    expect(after.nextInvoice).toBe(after.licences * 10);
    expect(branchCount).toBe(before.branchCount + 1);
    await inbox.dispose().catch(() => {});
  });

  test('E2E-FLOW-003 Bulk onboarding by file: valid / invalid rows → balances, attendance template, counters @e2e @flows', async ({ page }) => {
    needsYes('E2E-FLOW-003', 'creates employees by file (welcome mails); file download');
    F.longFlow(45);
    expected('H1–H2 valid rows imported; existing ID, blank ID and unknown branch rows refused; others still import. H3 3 new cards, counters +3, Bulk 1 has system leave types. H4 attendance template lists the new employees. H5 licences +3.');
    const existingId = F.needData('E2E_QA_EXISTING_EMPLOYEE_ID', 'an existing Employee ID in the QA Auto organisation');
    await signIn(page, 'qaAdmin');
    const before = await F.billingOverview(page);
    const s = stamp();

    // 1. Upload template rows: 3 valid, existing ID, blank ID, unknown branch
    const header = 'First Name,Last Name,Email,Employee ID,Job Type,Branch,Designation,Department,Date of Join';
    const doj = new Date().toLocaleDateString('en-GB');
    const row = (n, id, branch = M.branch) => `QA Auto,Bulk ${n} ${s},qa.auto.bulk${n}.${s.toLowerCase()}@example.com,${id},${M.jobType},${branch},${M.designation},${M.department},${doj}`;
    const file = testFile('qa-auto-bulk.csv', [header, row(1, `QAB${s}1`), row(2, `QAB${s}2`), row(3, `QAB${s}3`), row(4, existingId), row(5, ''), row(6, `QAB${s}6`, 'QA Auto Nowhere')].join('\r\n') + '\r\n');

    // 2. Employee › Upload; read the result
    await openMenu(page, 'Employee Profile', 'Active Employee', '/app/employeeprofile/activeemployee');
    await page.getByRole('button', { name: /Add Employee/ }).first().click();
    await page.getByRole('menuitem', { name: /Upload/i }).click();
    const d = dialog(page);
    const mark = await startToasts(page);
    await d.locator('input[type=file]').setInputFiles(file);
    await d.getByRole('button', { name: /^(Upload|Submit)/i }).last().click().catch(() => {});
    const result = `${await toastTexts(page, mark, 120_000)} | ${(await d.innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 400)}`;
    F.handOver(1, `result: ${result}`);
    test.info().annotations.push({ type: 'Created data', description: `Bulk employees "QA Auto Bulk 1–3 ${s}" (example.com addresses)` });
    expect(result).toMatch(/exist|duplicate/i);
    expect(result).toMatch(/blank|required|empty|Employee ID/i);
    expect(result).toMatch(/branch/i);

    // 3. Active list, counters, Leave Balance of Bulk 1
    const bulk = await F.employeeNames(page, `Bulk`);
    const mine = bulk.filter((n) => n.includes(s));
    await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
    await page.getByRole('button', { name: 'Switch to Admin View' }).click().catch(() => {});
    await pause(page, 3000);
    const b1 = (await tableRows(page)).filter((r) => r.includes(`Bulk 1 ${s}`));
    F.handOver(3, `new cards ${mine.length}: ${mine.join(', ')}; Bulk 1 balance rows: ${b1.join(' / ')}`);
    expect(mine.length).toBe(3);
    expect(b1.join(' ')).toMatch(/Casual|Sick|12/);

    // 4. Attendance › Upload Attendance template for the branch (download)
    await openMenu(page, 'Attendance', 'Attendance Status', '/app/attendance/status');
    await page.getByRole('button', { name: 'Upload Attendance' }).click();
    const ud = page.locator('[role=dialog]').filter({ hasText: 'Upload Attendance' }).last();
    await ud.getByRole('combobox').first().click();
    await page.locator('[cmdk-item]').filter({ hasText: M.branch }).first().click();
    const dl = page.waitForEvent('download', { timeout: 60_000 }).catch(() => null);
    await ud.getByText(/Download|Template/i).first().click().catch(() => {});
    const download = await dl;
    const tmpl = download ? require('fs').readFileSync(await download.path(), 'latin1') : '';
    F.handOver(4, `template downloaded ${!!download}; lists Bulk 1: ${tmpl.includes(`Bulk 1 ${s}`)}`);
    expect(download).not.toBeNull();
    expect(tmpl).toContain(`Bulk 1 ${s}`);

    // 5. Billing
    const after = await F.billingOverview(page);
    F.handOver(5, `licences ${before.licences} → ${after.licences}`);
    expect(after.licences).toBe(before.licences + 3);
  });

  test('E2E-FLOW-004 Employee first login: Complete Profile → own profile → Employee-role menus → own modules @e2e @flows', async ({ page }) => {
    needsYes('E2E-FLOW-004', 'signs in as a new test employee');
    F.longFlow(40);
    expected('H1 first sign-in goes to Complete Profile. H2 Basic read-only except Format; save opens the app. H3 own record edited; change visible to Admin. H4 menus limited to the Employee role; own balances 12/12; Check In enabled only for a Remote job type; own assets listed. H5 admin address → Not Found / refused, no admin data.');
    const empName = F.needData('E2E_NEW_EMPLOYEE_NAME', 'name of the E2E-FLOW-002 employee (QA Auto organisation)');

    // 1. Sign in as the new employee
    await F.signInWith(page, 'E2E_NEW_EMPLOYEE', 'new QA Auto employee (first login)');
    F.handOver(1, `landed on ${page.url()}`);
    expect(page.url()).toMatch(/complete/i);

    // 2. Complete Profile › Basic read-only except Employee ID Format; Personal; save
    const form = new AddEmployeePage(page);
    const firstLocked = (await form.firstName.isDisabled().catch(() => false)) || (await form.firstName.getAttribute('readonly').catch(() => null)) !== null;
    await page.getByText('Personal', { exact: true }).first().click().catch(() => {});
    const adult = new Date(); adult.setFullYear(adult.getFullYear() - 28);
    await pickDate(page, await form.controlUnder('Date of Birth', 'button, input'), adult).catch(() => {});
    const saved = await F.updateMain(page);
    await pause(page, 4000);
    F.handOver(2, `First Name locked ${firstLocked}; save "${saved}"; now at ${page.url()}`);
    expect(firstLocked).toBe(true);
    expect(page.url()).not.toMatch(/complete/i);

    // 3. Profile menu › My Profile: edit an allowed field (Personal › a QA Auto note in Address line)
    await page.goto('/app/employee', { waitUntil: 'domcontentloaded' }).catch(() => {});
    await pause(page, 3000);
    const marker = `QA Auto ${stamp()}`;
    await page.getByText('Personal', { exact: true }).first().click().catch(() => {});
    await fill(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))'), /Address|Current Address/i, marker).catch(() => {});
    const own = await F.updateMain(page);
    F.handOver(3, `own edit "${own}"`);
    expect(own).toMatch(/Success/i);

    // 4. Sidebar and own pages
    const side = await F.sidebarText(page);
    const bal = await F.readBalances(page);
    const ci = await F.checkInView(page);
    await openMenu(page, 'Asset Management', 'My Assets', '/app/assets');
    const assets = await F.mainText(page);
    F.handOver(4, `sidebar: ${side.slice(0, 250)}; balances ${F.showBalances(bal)}; Check In enabled ${ci.checkInEnabled}; assets page: ${assets.slice(0, 120)}`);
    expect(side).not.toMatch(/Roles and Permissions|Billing|General Info/);
    expect(bal[BUILT_IN.CASUAL]?.balance).toBe(12);
    expect(bal[BUILT_IN.SICK]?.balance).toBe(12);
    if (F.flowEnv('E2E_NEW_EMPLOYEE_REMOTE') === 'yes') expect(ci.checkInEnabled).toBe(true);
    else expect(ci.checkInEnabled).toBe(false);

    // 5. Admin address typed by the employee
    const v = await F.visit(page, '/app/organization/rolesandpermissions');
    F.handOver(5, `typed address → ${v.url}; blocked ${v.blocked}`);
    expect(v.blocked).toBe(true);
    expect(v.text).not.toMatch(/View Permissions/i);

    // 3 (Admin side). The change is visible to the Admin
    await signIn(page, 'qaAdmin');
    await F.openEmployee(page, empName, 'Personal');
    const seen = (await F.mainText(page)).includes(marker) || await page.locator(`input[value="${marker}"], textarea`).filter({ hasText: marker }).count() > 0;
    F.handOver(3, `Admin sees the employee's own edit: ${seen}`);
    expect(seen).toBe(true);
  });

  test('E2E-FLOW-005 Masters in use cannot be removed; masters must exist before shifts @e2e @flows @negative', async ({ page }) => {
    needsYes('E2E-FLOW-005', 'delete attempts on masters');
    F.longFlow(30);
    expected('H1–H2 delete/disable of a master in use blocked with a message naming the employees (intended; not yet observed), counters unchanged. H3 the unused department is deleted. H4 shift spots need branch, designation and department masters first; options list only existing masters.');
    const unused = F.needData('E2E_QA_UNUSED_DEPARTMENT', 'a QA Auto department with 0 employees');
    const freshBranch = F.needData('E2E_QA_FRESH_BRANCH', 'a QA Auto branch with no designation/department set up for shifts');
    await signIn(page, 'qaAdmin');

    /** Tries the row's delete (or disable) control; returns { message, countAfter }. */
    async function tryRemove(item, url, name) {
      await openMenu(page, 'Organization', item, url);
      const countBefore = await F.rowCount(page, name);
      const row = page.locator('tbody tr').filter({ hasText: name }).first();
      const mark = await startToasts(page);
      const del = row.locator('[aria-label*=delete i], button:has-text("Delete"), [class*=trash i]').first();
      if (await del.count()) await del.click(); else await row.getByRole('switch').first().click().catch(() => {});
      await page.locator('[role=dialog], [role=alertdialog]').last().getByRole('button', { name: /^(Yes|Confirm|Delete|Disable)$/i }).last().click().catch(() => {});
      const message = await toastTexts(page, mark, 20_000);
      await openMenu(page, 'Organization', item, url);
      return { message, countBefore, countAfter: await F.rowCount(page, name) };
    }

    // 1–2. Masters in use
    const results = [];
    for (const [item, url, name] of [['Designation', '/app/organization/designation', M.designation], ['Branch', '/app/organization/branches', M.branch], ['Job Type', '/app/organization/jobtype', M.jobType], ['Department', '/app/organization/departments', M.department], ['Working hours', '/app/organization/workinghours', M.workingHour]]) {
      results.push([item, await tryRemove(item, url, name)]);
    }
    F.handOver(1, results.map(([i, r]) => `${i}: "${r.message}" count ${r.countBefore}→${r.countAfter}`).join(' | '));
    for (const [, r] of results) {
      expect.soft(r.message).toMatch(/in use|assigned|employees|cannot/i);
      expect(r.countAfter).toBe(r.countBefore);
    }

    // 3. Unused department
    const del = await tryRemove('Department', '/app/organization/departments', unused);
    const still = (await tableRows(page)).some((r) => r.includes(unused));
    F.handOver(3, `unused department: "${del.message}"; still listed ${still}`);
    expect(still).toBe(false);

    // 4. Fresh branch: Add Shift spot options
    await openMenu(page, 'Organization', 'Shifts', '/app/organization/shiftpolicy');
    await page.getByRole('button', { name: /Create Shift/i }).click();
    const drawer = page.locator('[role=dialog]').filter({ hasText: 'Add Shift' }).last();
    await drawer.getByText(/^Branch/).first().locator('xpath=following::*[@role="combobox"][1]').click().catch(() => {});
    await page.locator('[cmdk-item], [role=option]').filter({ hasText: freshBranch }).first().click().catch(() => {});
    await drawer.getByText(/Add Spots/i).first().click().catch(() => {});
    await drawer.getByRole('combobox').filter({ hasText: /Department|Select/ }).last().click().catch(() => {});
    const deptOptions = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).map((t) => t.trim());
    await page.keyboard.press('Escape');
    await drawer.getByRole('button', { name: /Cancel/i }).click().catch(() => {});
    F.handOver(4, `department options in spots: ${deptOptions.join(', ') || 'none'}`);
    expect(deptOptions).not.toContain(unused);
  });
});
