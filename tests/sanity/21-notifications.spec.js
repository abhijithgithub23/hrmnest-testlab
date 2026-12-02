// ------------------------------------------------------------------
// SANITY — 21. Notifications / Announcements (SAN-NTF-001…003), approved 28-Nov-2026. Added, not yet run.
// Nothing is marked read. NTF-003 applies one QA leave and checks both bells.
// ------------------------------------------------------------------
const { test, expect, expected, actual, signIn, startToasts, toastTexts } = require('../../utils/sanity');
const { ApplyLeavePage, LeaveStatusPage } = require('../../pages/LeavePages');
const { addDays, isWeekday, listFormat } = require('../../utils/datePicker');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const { useTenantLeaveTypes } = require('../../utils/tenantData');   // the organisation's own test data, never a fixed name (2-Dec-2026)
const TENANT = useTenantLeaveTypes(test);   // TENANT.leaveType: a leave type the Run-as Employee holds a balance in (Test Data "Leave type", else found / created)

/** Opens the bell; returns { badge, items }. */
async function bell(page) {
  const icon = page.locator('header, body').locator('[aria-label*=notification i], [class*=bell i], svg[class*=bell i]').first()
    .or(page.getByText(/^\d+$/).first().locator('xpath=..'));
  const badge = (await page.locator('header').getByText(/^\d+$/).first().innerText().catch(() => '')).trim();
  await icon.click();
  await pause(page, 2000);
  const panel = page.locator('[role=dialog], [data-radix-popper-content-wrapper], [role=menu]').last();
  const items = (await panel.innerText().catch(() => '')).split('\n').map((s) => s.trim()).filter(Boolean);
  await page.keyboard.press('Escape');
  return { badge, items };
}

test.describe('Sanity › Notifications', () => {

  test('SAN-NTF-001 Bell shows count and list @sanity @notifications @prod-safe', async ({ page }) => {
    expected('Count badge; list opens (mark-read behaviour recorded, nothing marked).');
    await signIn(page, 'admin');
    const b = await bell(page);
    actual(`Badge "${b.badge}"; ${b.items.length} line(s); first: ${b.items.slice(0, 3).join(' | ')}`);
    expect(b.items.length).toBeGreaterThan(0);
  });

  test('SAN-NTF-002 Announcements open @sanity @notifications @prod-safe', async ({ page }) => {
    expected('Panel opens (content recorded).');
    await signIn(page, 'admin');
    const icon = page.locator('[aria-label*=announcement i], [class*=megaphone i], [title*=announcement i]').first();
    test.skip(!(await icon.count()), 'No announcements icon on this build.');
    await icon.click(); await pause(page, 2000);
    const panel = page.locator('[role=dialog], [data-radix-popper-content-wrapper]').last();
    const text = (await panel.innerText().catch(() => '')).replace(/\s+/g, ' ');
    actual(`Panel: ${text.slice(0, 200) || 'empty'}`);
    await page.keyboard.press('Escape');
    expect(text.length).toBeGreaterThan(0);
  });

  test('SAN-NTF-003 Leave apply notifies @sanity @notifications', async ({ page }) => {
    test.slow();
    expected('After a QA leave is applied, the Admin\'s bell lists it (recipients and text recorded).');
    await signIn(page, 'admin');
    const before = await bell(page);
    await signIn(page, 'employee');
    const ls = new LeaveStatusPage(page); await ls.open();
    const listed = (await ls.listedStartDates()).join(' ');
    let d = addDays(new Date(), 40); while (!isWeekday(d) || listed.includes(listFormat(d))) d = addDays(d, 1);
    const apply = new ApplyLeavePage(page); await apply.open();
    await apply.chooseType(TENANT.leaveType); await apply.chooseDates(d); await apply.reason.fill('QA Auto notification check');
    const m = await startToasts(page); await apply.submit();
    const sub = await toastTexts(page, m, 30_000);
    test.info().annotations.push({ type: 'Created data', description: `Casual Leave ${listFormat(d)} (notification check)` });
    await signIn(page, 'admin');
    const after = await bell(page);
    const fresh = after.items.filter((i) => !before.items.includes(i));
    actual(`Leave "${sub}"; Admin bell badge ${before.badge} → ${after.badge}; new lines: ${fresh.slice(0, 3).join(' | ') || 'none'}.`);
    expect(fresh.length).toBeGreaterThan(0);
  });
});
