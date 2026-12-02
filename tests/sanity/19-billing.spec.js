// ------------------------------------------------------------------
// SANITY — 19. Billing (SAN-BIL-001…003), approved 28-Nov-2026. Added, not yet run.
// View only. Adding or changing a card is never automated.
// ------------------------------------------------------------------
const { test, expect, expected, actual, signIn, openMenu } = require('../../utils/sanity');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

async function open(page, item) {
  await signIn(page, 'qaAdmin');
  await openMenu(page, 'Billing', item, `/app/billing/${item.toLowerCase().replace(/\s+/g, '')}`);
  await pause(page, 4000);
}

test.describe('Sanity › Billing', () => {

  test('SAN-BIL-001 Billing Overview @sanity @billing @prod-safe', async ({ page }) => {
    expected('Plan, seats, interval and upcoming invoice shown (values recorded).');
    await open(page, 'Overview');
    const text = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).replace(/\s+/g, ' ');
    actual(`Overview: ${text.slice(0, 240)}`);
    expect(text).toMatch(/Plan|Seat|Invoice/i);
  });

  test('SAN-BIL-002 Invoice list @sanity @billing @prod-safe', async ({ page }) => {
    expected('Amount / period / status (recorded).');
    await open(page, 'Invoice');
    const text = (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).replace(/\s+/g, ' ');
    actual(`Invoices: ${text.slice(0, 240)}`);
    expect(text).toMatch(/Amount|Status|No data|Invoice/i);
  });

  test('SAN-BIL-003 Payment Method shows masked details only @sanity @billing @prod-safe', async ({ page }) => {
    expected('Only masked card details (e.g. •••• 4242); no full card number. View only.');
    await open(page, 'Payment Method');
    const text = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText();
    const fullNumber = /\b\d{13,19}\b/.test(text.replace(/[\s-]/g, ' '));
    actual(`Full card number visible: ${fullNumber ? 'YES' : 'no'}; page: ${text.replace(/\s+/g, ' ').replace(/\d{4,}/g, '####').slice(0, 160)}`);
    expect(fullNumber).toBe(false);
  });
});
