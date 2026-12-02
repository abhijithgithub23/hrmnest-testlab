// ------------------------------------------------------------------
// E2E — Business flows › Reports reconciliation (E2E-FLOW-040…042), approved 29-Nov-2026.
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md › "Part: End-to-end business
// flows across modules" › Reports reconciliation. Added, not run.
// Read-only (PROD-RO): nothing is created or changed. 040 reads your organisation (the Run-as employee's finished
// week, from earlier flows); 041–042 read the QA Auto organisation.
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, tableRows, tableHeaders } = require('../../utils/sanity');
const { addDays, listFormat } = require('../../utils/datePicker');
const F = require('./10-flows-helpers');
F.useFlowLeaveTypes(test);   // F.CASUAL / F.SICK: the organisation's own leave types
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const NAME = F.NAME;

/** Monday of last week (the finished week). */
function lastWeekMonday() {
  let d = addDays(new Date(), -7);
  while (d.getDay() !== 1) d = addDays(d, -1);
  return d;
}

/** Counts rows of a list page across its pages. */
async function allRows(page, max = 40) {
  const out = [];
  for (let i = 0; i < max; i++) {
    out.push(...(await tableRows(page)).filter((r) => !/No data/i.test(r)));
    const next = page.getByRole('button', { name: /^(Next|›|>|»)$|next page/i }).first();
    if (!(await next.isVisible().catch(() => false)) || await next.isDisabled().catch(() => true)) break;
    await next.click(); await page.waitForTimeout(2000);
  }
  return out;
}

test.describe('E2E › Business flows › Reports reconciliation', () => {
  test.slow();

  test('E2E-FLOW-040 Known-week reconciliation: Attendance Status ↔ Summary ↔ Unapproved ↔ Leave Balance ↔ Leave Report ↔ Dashboard @e2e @flows @prod-safe', async ({ page }) => {
    F.longFlow(45);
    expected('H2 Attendance Summary uses raw punches (not verdicts), approved leave counted Absent, Working Days per rule; Leave Report = Leave Balance; detailed report includes future approved leave (currently missing, E2-C4-06); LOP identifiable by tag; filters list the masters; terminated / disabled employees in Employee reports. H3 Remaining Leave = sum of balances; Unapproved = Leave Status Unapproved this year. H4 every mismatch logged.');
    const mon = F.flowEnv('E2E_RECON_WEEK_MONDAY') ? new Date(F.flowEnv('E2E_RECON_WEEK_MONDAY')) : lastWeekMonday();
    const mismatches = [];

    // 1. Attendance Status (week); Leave Status; Leave Balance
    await signIn(page, 'admin');
    const week = {};
    for (let i = 0; i < 7; i++) { const d = addDays(mon, i); week[listFormat(d)] = (await F.attendanceRows(page, d)).join(' / '); }
    const unapproved = await F.leaveRowsByStatus(page, 'Unapproved');
    const lop = await F.leaveRowsByStatus(page, 'Loss of pay');
    await signIn(page, 'employee');
    const bal = await F.readBalances(page);
    actual(`week ${JSON.stringify(week)}; Unapproved ${unapproved.length}; LOP ${lop.length}; balance ${F.showBalances(bal)}`);

    // 2. Reports
    await signIn(page, 'admin');
    const summary = await F.reportText(page, 'Attendance Report', '/app/reports/attendancereport');
    const leaveRep = await F.reportText(page, 'Leave Report', '/app/reports/leavereport');
    const empRep = await F.reportText(page, 'Employee Report', '/app/reports/employeereport');
    const repRow = (leaveRep.match(new RegExp(`${F.escRe(NAME())}[^\\n]{0,200}`)) || [''])[0];
    const casualInRep = Number((repRow.match(new RegExp(`${F.CASUAL}[^\\d]*(\\d+(\\.\\d+)?)`)) || [])[1] ?? NaN);
    if (Number.isFinite(casualInRep) && casualInRep !== bal[F.CASUAL]?.balance) mismatches.push(`Leave Report Casual ${casualInRep} ≠ Leave Balance ${bal[F.CASUAL]?.balance}`);
    F.handOver(2, `summary lists the Run-as employee ${summary.includes(NAME())}; Leave Report row "${repRow.slice(0, 160)}"; LOP rows ${lop.length}; Employee Report has Branch/Designation/Department filters ${/Branch/.test(empRep) && /Designation/.test(empRep) && /Department/.test(empRep)}`);
    expect(summary).toContain(NAME());
    expect(leaveRep).toContain(NAME());
    expect(empRep).toMatch(/Branch/);

    // 3. Dashboard: Remaining Leave, Unapproved (This Year), Employees on leave
    await signIn(page, 'employee');
    const dash = await F.mainText(page);
    const remaining = Number((dash.match(/Remaining Leave[^\d]*(\d+(\.\d+)?)/i) || [])[1] ?? NaN);
    const sum = Object.values(bal).reduce((a, v) => a + (Number.isFinite(v.balance) ? v.balance : 0), 0);
    if (remaining !== sum) mismatches.push(`Remaining Leave ${remaining} ≠ sum of balances ${sum}`);
    await signIn(page, 'admin');
    await page.getByRole('button', { name: 'Switch to Admin View' }).click().catch(() => {});
    await pause(page, 3000);
    const adash = await F.mainText(page);
    const dashUn = Number((adash.match(/Unapproved Leaves?[^\d]*(\d+)/i) || [])[1] ?? NaN);
    const listUn = (await F.leaveRowsByStatus(page, 'Unapproved', '')).length;
    if (dashUn !== listUn) mismatches.push(`Dashboard Unapproved ${dashUn} ≠ Leave Status Unapproved ${listUn} (E2-A04)`);
    F.handOver(3, `Remaining ${remaining} vs ${sum}; Unapproved dashboard ${dashUn} vs list ${listUn}`);

    // 4. Mismatch log
    F.handOver(4, mismatches.length ? mismatches.join(' | ') : 'no mismatches');
    test.info().annotations.push({ type: 'Day-type mapping', description: `week of ${listFormat(mon)}: ${JSON.stringify(week)}` });
    if (dashUn !== listUn) failureType('Known defect', 'E2-A04 dashboard Unapproved count still differs');
    expect(remaining).toBe(sum);
    expect(dashUn).toBe(listUn);
  });

  test('E2E-FLOW-041 Headcount ↔ billing reconciliation across add / notice / disable / exit @e2e @flows @prod-safe', async ({ page }) => {
    F.longFlow(30);
    expected('H2 Staff currently in contract = enabled + notice; licences = headcount; Next invoice = licences × $10 (yearly); trial invoice $0 Paid; menu only with View Billing Info.');
    await signIn(page, 'qaAdmin');

    // 1. Count enabled + notice employees
    const countTab = async (tab) => {
      await openMenu(page, 'Employee Profile', 'Active Employee', '/app/employeeprofile/activeemployee');
      if (tab) { await page.getByText(tab, { exact: true }).first().click(); await pause(page, 2500); }
      const t = await F.mainText(page);
      return Number((t.match(/(\d+)\s*(Employees|Results|records)/i) || t.match(/of\s+(\d+)/) || [])[1] ?? NaN);
    };
    const active = await countTab(null);
    const notice = await countTab('Notice Period');
    actual(`active ${active}; notice ${notice}`);

    // 2. Billing Overview and Invoice; Billing menu per role
    const bill = await F.billingOverview(page);
    await openMenu(page, 'Billing', 'Invoice', '/app/billing/invoice');
    const inv = await tableRows(page);
    let empBlocked = null;
    if (F.flowEnv('E2E_QA_EMPLOYEE_USER')) { await F.signInWith(page, 'E2E_QA_EMPLOYEE', 'QA Auto employee'); empBlocked = (await F.visit(page, '/app/billing/overview')).blocked; }
    F.handOver(2, `in contract ${bill.inContract}; licences ${bill.licences}; next invoice ${bill.nextInvoice}; $0 Paid invoice ${inv.some((r) => /\$\s*0(\.00)?\b/.test(r) && /Paid/i.test(r))}; employee blocked from Billing ${empBlocked}`);
    expect(bill.inContract).toBe(active + notice);
    expect(bill.licences).toBe(active + notice);
    expect(bill.nextInvoice).toBe(bill.licences * 10);
    if (empBlocked !== null) expect(empBlocked).toBe(true);
  });

  test('E2E-FLOW-042 Asset and ATS report reconciliation @e2e @flows @prod-safe', async ({ page }) => {
    F.longFlow(30);
    expected('H1 same records and counts; ATS Report not in the menu of the reference organisation on 3.10.3 — record.');
    await signIn(page, 'qaAdmin');

    // 1. Asset list vs Reports › Asset Report; ATS jobs / applicants vs Reports › ATS Report (menu presence)
    await openMenu(page, 'Asset Management', 'View Assets', '/app/assets');
    const assets = await allRows(page);
    const assetRep = await F.reportText(page, 'Asset Report', '/app/assets');
    const missingAssets = assets.map((r) => r.split(' ')[0]).filter((id) => id && !assetRep.includes(id));
    const side = await F.sidebarText(page);
    const atsInMenu = /ATS Report/.test(side);
    let atsLine = 'ATS Report not in the menu (record)';
    if (atsInMenu) {
      await openMenu(page, 'ATS', 'Jobs', '/app/ats/jobs');
      const jobs = await allRows(page);
      const atsRep = await F.reportText(page, 'ATS Report', '/app/reports/atsreport');
      const missingJobs = jobs.map((r) => r.split(/\s{2,}|\t/)[0]).filter((t) => t && !atsRep.includes(t));
      atsLine = `jobs ${jobs.length}, missing in ATS Report ${missingJobs.length}`;
      expect(missingJobs).toEqual([]);
    }
    F.handOver(1, `assets ${assets.length}, missing in Asset Report ${missingAssets.length}; ${atsLine}`);
    expect(missingAssets).toEqual([]);
  });
});
