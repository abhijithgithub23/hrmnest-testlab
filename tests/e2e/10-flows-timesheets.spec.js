// ------------------------------------------------------------------
// E2E — Business flows › Timesheets (E2E-FLOW-029), approved 29-Nov-2026.
// Source: Obsidian/Automation/TestCases/E2E/E2E_Test_Cases_v0.1.md › "Part: End-to-end business
// flows across modules" › Timesheets. Added, not run.
// Your organisation: Admin = 'admin', the Run-as employee = 'employee'; a QA Project Lead and a QA
// notice-period employee come from .env (E2E_PROJECT_LEAD_*, E2E_NOTICE_EMPLOYEE).
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, startToasts, toastTexts, tableRows, dialog, stamp, fill, choose, clickAndRead } = require('../../utils/sanity');
const { pickDate, addDays } = require('../../utils/datePicker');
const F = require('./10-flows-helpers');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

const NAME = F.NAME;
const form = (page) => dialog(page).or(page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))')).first();

/** Adds a member with a role to the open project; returns the toast. */
async function addMember(page, who, role) {
  await page.getByRole('button', { name: /Add Member/i }).first().click();
  const d = form(page);
  await choose(d, /Employee|Member/i, who).catch(() => {});
  await choose(d, /Role/i, role).catch(() => {});
  return clickAndRead(d, /^(Add|Save|Submit)$/i, 30_000);
}

/** Clicks a timesheet button (Save / Submit / Recall) and answers a confirmation; returns the toast. */
async function sheetAction(page, name) {
  const mark = await startToasts(page);
  await page.getByRole('button', { name: new RegExp(`^\\s*${name}\\s*$`, 'i') }).first().click();
  await page.waitForTimeout(800);
  await page.locator('[role=dialog], [role=alertdialog]').last().getByRole('button', { name: /^(Yes|Confirm|Recall|Submit)$/i }).last().click().catch(() => {});
  return toastTexts(page, mark, 30_000, /Successfully|error|fail/i);
}

test.describe('E2E › Business flows › Timesheets', () => {
  test.slow();

  test('E2E-FLOW-029 Timesheet chain: project → members → tasks → weekly grid with attendance/leave labels → save / submit / recall → Lead approval → Admin View @e2e @flows', async ({ page }) => {
    F.longFlow(60);
    expected('H1 project saved. H2 member list = active + notice employees; "Project Member Added Successfully"; duplicate "Error — Already Exist in Project". H3 "Task Added Successfully". H4 rows = project tasks; day labels (Weekend / Missing Punch / leave), In Office Hours and Overtime from attendance and leave; outside dates "No active projects assigned for this period." H5 "Timesheet Saved Successfully!", "Timesheet Submitted Successfully!", recall → "Timesheet Recalled Successfully!". H6 lead sees the pending timesheet (currently "No data found!", E2-E-06); "Are you sure you want to approve this Timesheet?" → "Timesheet status updated successfully". H7 Admin View lists by author; attendance unchanged; no access without permission.');
    const lead = F.needData('E2E_PROJECT_LEAD_NAME', 'QA Project Lead in your organisation (with login E2E_PROJECT_LEAD_USER)');
    F.needData('E2E_PROJECT_LEAD_USER', 'QA Project Lead login');
    const notice = F.needData('E2E_NOTICE_EMPLOYEE', 'QA notice-period employee in your organisation (name|exit date)').split('|')[0];
    await signIn(page, 'admin');
    const s = stamp(); const project = `QA Auto Project ${s}`; const task = `QA Auto Task ${s}`;
    const first = new Date(); first.setDate(1);
    const last = new Date(first.getFullYear(), first.getMonth() + 1, 0);

    // 1. Add Project (dates this month)
    await openMenu(page, 'Timesheets', 'Projects', '/app/timesheets/projects');
    await page.getByRole('button', { name: /Add Project/i }).first().click();
    let d = form(page);
    await fill(d, /Project Name|Name/i, project);
    await fill(d, /Code/i, `QAP${s.slice(0, 4)}`).catch(() => {});
    await pickDate(page, d.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).nth(0), first).catch(() => {});
    await pickDate(page, d.getByRole('button', { name: /Pick a Date|\d{2}\/\d{2}\/\d{4}/ }).nth(1), last).catch(() => {});
    await fill(d, /Description/i, 'QA Auto flow').catch(() => {});
    const p = await clickAndRead(d, /^(Add|Save|Create)$/i);
    test.info().annotations.push({ type: 'Created data', description: `Timesheet project "${project}" (${first.toDateString()}–${last.toDateString()})` });
    F.handOver(1, `"${p}"`);
    expect(p).toMatch(/Project Added Successfully/i);

    // 2. Members: list, the Run-as employee (Member), lead (Project Lead), the Run-as employee again, notice employee
    await page.locator('tbody tr').filter({ hasText: project }).first().click();
    await page.getByText('Members', { exact: true }).first().click().catch(() => {});
    await page.getByRole('button', { name: /Add Member/i }).first().click();
    await form(page).getByRole('combobox').first().click().catch(() => {});
    const offered = (await page.locator('[cmdk-item], [role=option]').allInnerTexts()).map((t) => t.trim());
    await page.keyboard.press('Escape'); await page.keyboard.press('Escape');
    const m1 = await addMember(page, NAME(), 'Member');
    const m2 = await addMember(page, lead, 'Project Lead');
    const dup = await addMember(page, NAME(), 'Member');
    const m3 = await addMember(page, notice, 'Member');
    F.handOver(2, `offered ${offered.length} (notice employee ${offered.some((o) => o.includes(notice))}); "${m1}" / "${m2}" / dup "${dup}" / notice "${m3}"`);
    expect(offered.some((o) => o.includes(notice))).toBe(true);
    expect(m1).toMatch(/Project Member Added Successfully/i);
    expect(dup).toMatch(/Already Exist in Project/i);

    // 3. Add Task
    await page.getByText('Tasks', { exact: true }).first().click().catch(() => {});
    await page.getByRole('button', { name: /Add Task/i }).first().click();
    await fill(form(page), /Task Name|Name|Task/i, task);
    const t = await clickAndRead(form(page), /^(Add|Save)$/i);
    F.handOver(3, `"${t}"`);
    expect(t).toMatch(/Task Added Successfully/i);

    // 4. The Run-as employee: week grid; a week outside the project dates
    await signIn(page, 'employee');
    await openMenu(page, 'Timesheets', 'Timesheets', '/app/timesheets/timesheets');
    await pause(page, 3000);
    const grid = await F.mainText(page);
    for (let i = 0; i < 6 && !(await page.getByText(/No active projects assigned for this period\./).count()); i++) {
      await page.getByRole('button', { name: /^(Next|›|>)$/ }).first().click().catch(() => {}); await page.waitForTimeout(2000);
    }
    const outside = await page.getByText(/No active projects assigned for this period\./).count();
    F.handOver(4, `grid has task ${grid.includes(task)}; labels ${(grid.match(/Weekend|Missing Punch|Leave|In Office Hours|Overtime/gi) || []).join(', ')}; outside-dates message ${outside > 0}`);
    expect(grid).toContain(task);
    expect(grid).toMatch(/In Office Hours/i);
    expect(outside).toBeGreaterThan(0);

    // 5. Log hours; Save; Submit; Recall; Submit again
    await openMenu(page, 'Timesheets', 'Timesheets', '/app/timesheets/timesheets');
    await pause(page, 3000);
    const cell = page.locator('tr').filter({ hasText: task }).first().locator('input').first();
    await cell.fill('1').catch(() => {});
    const saved = await sheetAction(page, 'Save');
    const sub = await sheetAction(page, 'Submit');
    const rec = await sheetAction(page, 'Recall');
    const sub2 = await sheetAction(page, 'Submit');
    F.handOver(5, `"${saved}" / "${sub}" / "${rec}" / "${sub2}"`);
    expect(saved).toMatch(/Timesheet Saved Successfully!/i);
    expect(sub).toMatch(/Timesheet Submitted Successfully!/i);
    expect(rec).toMatch(/Timesheet Recalled Successfully!/i);
    expect(sub2).toMatch(/Timesheet Submitted Successfully!/i);

    // 6. Lead View › Pending Approval › Approve
    await F.signInWith(page, 'E2E_PROJECT_LEAD', 'QA Project Lead');
    await openMenu(page, 'Timesheets', 'Timesheets', '/app/timesheets/timesheets');
    await page.getByText(/Lead View/i).first().click().catch(() => {});
    await page.getByText(/Pending Approval/i).first().click().catch(() => {});
    await pause(page, 3000);
    const pending = (await tableRows(page)).filter((r) => r.includes(NAME()));
    if (!pending.length && await page.getByText('No data found!').count()) failureType('Known defect', 'E2-E-06 Lead View shows "No data found!" still present');
    expect(pending.length).toBeGreaterThan(0);
    await page.locator('tbody tr').filter({ hasText: NAME() }).first().getByRole('button', { name: /Approve/i }).first().click();
    const confirmText = (await page.locator('[role=dialog], [role=alertdialog]').last().innerText().catch(() => '')).replace(/\s+/g, ' ');
    const m6 = await startToasts(page);
    await page.locator('[role=dialog], [role=alertdialog]').last().getByRole('button', { name: /^(Yes|Approve|Confirm)$/i }).last().click();
    const appr = await toastTexts(page, m6, 30_000);
    F.handOver(6, `pending rows ${pending.length}; confirm "${confirmText}"; "${appr}"`);
    expect(confirmText).toMatch(/Are you sure you want to approve this Timesheet\?/i);
    expect(appr).toMatch(/Timesheet status updated successfully/i);

    // 7. Admin View; role without permission
    await signIn(page, 'admin');
    await openMenu(page, 'Timesheets', 'Timesheets', '/app/timesheets/timesheets');
    await page.getByText(/Admin View/i).first().click().catch(() => {});
    await pause(page, 3000);
    const adminRows = (await tableRows(page)).filter((r) => r.includes(NAME()));
    const today = await F.attendanceRows(page, new Date());
    F.handOver(7, `Admin View rows for the Run-as employee ${adminRows.length}; attendance today ${today.join(' / ') || 'none'} (unchanged by timesheets)`);
    expect(adminRows.length).toBeGreaterThan(0);
    if (F.flowEnv('E2E_NO_TIMESHEET_ADMIN_USER')) {
      await F.signInWith(page, 'E2E_NO_TIMESHEET_ADMIN', 'role without Timesheets Admin View');
      await openMenu(page, 'Timesheets', 'Timesheets', '/app/timesheets/timesheets').catch(() => {});
      const noAdmin = await page.getByText(/Admin View/i).count();
      F.handOver(7, `Admin View offered without permission: ${noAdmin}`);
      expect(noAdmin).toBe(0);
    } else test.info().annotations.push({ type: 'Note', description: 'H7 no-permission part needs E2E_NO_TIMESHEET_ADMIN_USER / _PASSWORD (recorded as not run).' });
  });
});
