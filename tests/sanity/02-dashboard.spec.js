// ------------------------------------------------------------------
// SANITY — 2. Dashboard (SAN-DASH-001…008), approved 28-Nov-2026. Added, not yet run.
// Read-only except DASH-005/006 (a Quick Link on the QA account's own dashboard).
// ------------------------------------------------------------------
const { test, expect, expected, actual, signIn, openMenu, seeTexts, tableRows, stamp, startToasts, toastTexts } = require('../../utils/sanity');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

/** Number shown inside a widget whose title matches. */
async function widgetNumber(page, title) {
  const box = page.getByText(title).first().locator('xpath=ancestor::div[2]');
  const txt = await box.innerText().catch(() => '');
  return { text: txt.replace(/\s+/g, ' ').trim(), number: Number((txt.replace(title, '').match(/\d+(\.\d+)?/) || [NaN])[0]) };
}

test.describe('Sanity › Dashboard', () => {

  test('SAN-DASH-001 User-view widgets render @sanity @dashboard @prod-safe', async ({ page }) => {
    expected('Holidays This Month, Birthdays, Remaining Leave, Quick Links, Employees Directory render; no spinner or crash.');
    await signIn(page, 'employee');
    await seeTexts(page, [/Holidays/i, /Birthday/i, /Remaining Leave/i, /Quick Links/i, /Directory/i]);
    await expect(page.getByText(/Oops|went wrong/i)).toHaveCount(0);
    actual(`Widgets shown. Remaining Leave: ${(await widgetNumber(page, /Remaining Leave/i)).text.slice(0, 80)}`);
  });

  test('SAN-DASH-002 Switch to Admin View and back @sanity @dashboard @prod-safe', async ({ page }) => {
    expected('Admin widgets: Employees on Leave (Today), Birthdays, Unapproved Leaves (This Year), Quick Links, Directory; back = user widgets.');
    const dash = await signIn(page, 'admin');
    await dash.switchToAdminView.click();
    await seeTexts(page, [/on Leave/i, /Unapproved/i, /Quick Links/i]);
    await page.getByRole('button', { name: /Switch to User View/i }).click();
    await seeTexts(page, [/Remaining Leave/i, /Holidays/i]);
    actual('Admin widgets shown; switching back restored the user widgets.');
  });

  test('SAN-DASH-003 Remaining Leave equals sum of Leave Balance @sanity @dashboard @prod-safe', async ({ page }) => {
    expected('Remaining Leave on the Dashboard = sum of the Balance column in Leave › Leave Balance.');
    await signIn(page, 'employee');
    const widget = await widgetNumber(page, /Remaining Leave/i);
    await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
    const rows = await tableRows(page);
    const headers = await page.locator('thead th').allInnerTexts();
    const bi = headers.findIndex((h) => /^Balance$/i.test(h.trim()));
    const sum = (await page.locator('tbody tr').evaluateAll((rs, i) => rs.map((r) => Number((r.querySelectorAll('td')[i] || {}).innerText) || 0), bi)).reduce((a, b) => a + b, 0);
    actual(`Widget ${widget.number}; Leave Balance rows ${rows.length}, sum of Balance ${sum}.`);
    expect(widget.number).toBe(sum);
  });

  test('SAN-DASH-004 Holidays This Month matches Holiday Policy @sanity @dashboard @prod-safe', async ({ page }) => {
    expected('Widget count = Holiday Policy entries dated this month.');
    await signIn(page, 'admin');
    const widget = await widgetNumber(page, /Holidays This Month/i);
    await openMenu(page, 'Organization', 'Holiday Policy', '/app/organization/holidaypolicy');
    const now = new Date(); const month = now.toLocaleString('en-GB', { month: 'short' });
    const rows = (await tableRows(page)).filter((r) => new RegExp(`${month}\\w* ${now.getFullYear()}|/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`).test(r));
    actual(`Widget: ${widget.text.slice(0, 60)}; Holiday Policy rows this month: ${rows.length}.`);
    expect(widget.number || 0).toBe(rows.length);
  });

  test('SAN-DASH-005 Add a Quick Link and it persists @sanity @dashboard', async ({ page }) => {
    expected('"QA Auto Link" listed under Quick Links after reload.');
    await signIn(page, 'employee');
    const name = `QA Auto Link ${stamp()}`;
    const box = page.getByText(/Quick Links/i).first().locator('xpath=ancestor::div[3]');
    await box.locator('input').nth(0).fill(name);
    await box.locator('input').nth(1).fill('https://example.com');
    await box.locator('button').last().click();
    await pause(page, 3000);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByText(name).first()).toBeVisible({ timeout: 60_000 });
    actual(`"${name}" still listed after reload.`);
    test.info().annotations.push({ type: 'Created data', description: `Quick Link ${name} on the Employee dashboard` });
  });

  test('SAN-DASH-006 Invalid Quick Link URL refused @sanity @dashboard @negative', async ({ page }) => {
    expected('"not a url" refused with a message (rule not documented; recorded).');
    await signIn(page, 'employee');
    const box = page.getByText(/Quick Links/i).first().locator('xpath=ancestor::div[3]');
    const mark = await startToasts(page);
    await box.locator('input').nth(0).fill('QA Auto Bad');
    await box.locator('input').nth(1).fill('not a url');
    await box.locator('button').last().click();
    const msg = await toastTexts(page, mark);
    await page.reload({ waitUntil: 'domcontentloaded' });
    const saved = await page.getByText('QA Auto Bad').count();
    actual(`Message "${msg || 'none'}"; saved after reload: ${saved ? 'YES' : 'no'}.`);
    expect(saved, 'invalid link not saved').toBe(0);
  });

  test('SAN-DASH-007 Employees Directory columns @sanity @dashboard @prod-safe', async ({ page }) => {
    expected('Directory lists employees with ID, Name, Email, Phone ("-" when missing).');
    await signIn(page, 'admin');
    const dir = page.getByText(/Employees Directory/i).first().locator('xpath=ancestor::div[3]');
    await dir.scrollIntoViewIfNeeded();
    const text = (await dir.innerText()).replace(/\s+/g, ' ');
    actual(`Directory: ${text.replace(/[\w.+-]+@[\w.-]+/g, '<mail>').slice(0, 200)}`);
    expect(text).toMatch(/@|<mail>/);
  });

  test('SAN-DASH-008 Unapproved widget vs Leave Unapproved filter (record) @sanity @dashboard @prod-safe', async ({ page }) => {
    expected('Relation recorded (widget scope unknown) — observation, not pass/fail.');
    const dash = await signIn(page, 'admin');
    await dash.switchToAdminView.click();
    const widget = await widgetNumber(page, /Unapproved/i);
    actual(`Unapproved widget: ${widget.text.slice(0, 80)} (compare with Leave › Admin View › Unapproved in the Leave module).`);
    test.info().annotations.push({ type: 'Note', description: 'Observation only — compare with SAN-LV-010/011 filter counts.' });
  });
});
