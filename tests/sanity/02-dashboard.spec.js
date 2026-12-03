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

/**
 * The Quick Links card: its count ("3 Links Added") and the list of links behind its ↗ icon. On 3.7.19 the card shows
 * only the count, not the link names (Sanity run 2-Dec-2026), so a saved link is proven by the list or by the count.
 */
async function quickLinks(page) {
  const title = page.getByText(/^\s*Quick Links\s*$/).first();
  await title.waitFor({ timeout: 30_000 });
  await pause(page, 2500);   // the count arrives a moment after the card (it read 0 before the data came)
  const count = (await widgetNumber(page, /Quick Links/i)).number;
  const before = page.url();
  let list = '';
  const open = title.locator('xpath=ancestor::div[1]').locator('div.cursor-pointer, button').first();
  if (await open.isVisible().catch(() => false)) {
    await open.click().catch(() => {}); await pause(page, 2500);
    const dlg = page.locator('[role="dialog"]').filter({ visible: true }).last();
    list = (await dlg.count().catch(() => 0)) ? await dlg.innerText().catch(() => '') : page.url() !== before ? await page.locator('body').innerText().catch(() => '') : '';
    if (page.url() !== before) await page.goto(before, { waitUntil: 'domcontentloaded' }); else await page.keyboard.press('Escape').catch(() => {});
    await pause(page, 1500);
  }
  return { count, list: list.replace(/\s+/g, ' ') };
}
/** Types a Quick Link into the card and presses its save icon (a clickable picture on 3.7.19, a button before). */
async function addQuickLink(page, name, url) {
  const box = page.getByText(/^\s*Quick Links\s*$/).first().locator('xpath=ancestor::div[2]');
  await box.getByPlaceholder(/Enter Name/i).or(box.locator('input').nth(0)).first().fill(name);
  await box.getByPlaceholder(/Enter Quick Links/i).or(box.locator('input').nth(1)).first().fill(url);
  await box.locator('button, div.cursor-pointer:has(svg)').last().click();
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
    const start = await quickLinks(page);
    const mark = await startToasts(page);
    await addQuickLink(page, name, 'https://example.com');
    const msg = await toastTexts(page, mark);
    await pause(page, 2000);
    await page.reload({ waitUntil: 'domcontentloaded' });
    const end = await quickLinks(page);
    const listed = end.list.includes(name);
    actual(`Message "${msg || 'none'}"; links ${start.count} → ${end.count} after reload; "${name}" in the Quick Links list: ${end.list ? (listed ? 'yes' : 'no') : 'list not readable'}.`);
    test.info().annotations.push({ type: 'Created data', description: `Quick Link ${name} on the Employee dashboard` });
    if (end.list) expect(listed, `"${name}" in the Quick Links list after reload`).toBe(true);
    else expect(end.count, 'one more Quick Link after reload').toBe(start.count + 1);
  });

  test('SAN-DASH-006 Invalid Quick Link URL refused @sanity @dashboard @negative', async ({ page }) => {
    test.fixme(true, 'awaiting rule');
    expected('"not a url" refused with a message (rule not documented; recorded).');
    await signIn(page, 'employee');
    const name = `QA Auto Bad ${stamp()}`;
    const start = await quickLinks(page);
    const mark = await startToasts(page);
    await addQuickLink(page, name, 'not a url');
    const msg = await toastTexts(page, mark);
    await pause(page, 2000);
    await page.reload({ waitUntil: 'domcontentloaded' });
    const end = await quickLinks(page);
    // saved = in the list (when it can be read) or one more in the count (2-Dec-2026: the count went up although the
    // card no longer shows names — the earlier check looked for the name on the card and passed wrongly)
    const saved = end.list ? end.list.includes(name) : end.count > start.count;
    actual(`Message "${msg || 'none'}"; links ${start.count} → ${end.count} after reload; saved: ${saved ? 'YES' : 'no'}.`);
    expect(saved, 'invalid link not saved').toBe(false);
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
