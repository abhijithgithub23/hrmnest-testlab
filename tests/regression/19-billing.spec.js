// ------------------------------------------------------------------
// REGRESSION — 19. Billing (REG-BIL-001…006), approved 28-Nov-2026.
// Source: Regression_Test_Cases_v0.1.md § 19 (parts A + B). Added, not yet run.
// VIEW ONLY. Adding or changing a card is never automated. Invoice download = a file
// download → only with the tester's yes. QA Auto organisation (qaAdmin).
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, tableRows, needsYes } = require('../../utils/sanity');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

// ---------------- helpers for this file ----------------

const url = (item) => `/app/billing/${item.toLowerCase().replace(/\s+/g, '')}`;

async function open(page, item, { login = true } = {}) {
  if (login) await signIn(page, 'qaAdmin');
  await openMenu(page, 'Billing', item, url(item));
  await pause(page, 4000);
}

const mainText = async (page) => (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => '')).replace(/\s+/g, ' ');

/** True when the page is blocked for this user (redirected, denied or 404). */
async function blocked(page, route) {
  await page.goto(route, { waitUntil: 'domcontentloaded' }); await pause(page, 4000);
  return !page.url().includes(route) || await page.getByText(/denied|not authori|Oops|permission|doesn't exist|404/i).count() > 0;
}

test.describe('Regression › Billing', () => {
  test.slow();

  // ---------------- A. Functional regression ----------------

  test('REG-BIL-001 Seat/employee count follows active employees @regression @billing @prod-safe', async ({ page }) => {
    expected('Overview seat / employee count equals the number of active employees (or the billing-cycle rule is recorded).');
    await open(page, 'Overview');
    const text = await mainText(page);
    const seats = Number((text.match(/(Seats?|Employees?|Users?)\D{0,15}(\d+)/i) || [])[2]);
    await page.goto('/app/employeeprofile/activeemployee', { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
    const active = Number(((await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText()).match(/\d+ to \d+ of (\d+)/) || [])[1]);
    actual(`Billing seats ${seats}; Active Employees ${active}. (After a QA employee is added / disabled elsewhere, re-run to see the count follow.)`);
    test.skip(Number.isNaN(seats) || Number.isNaN(active), 'Seat count or active count not readable on this build.');
    expect(seats).toBe(active);
  });

  test('REG-BIL-002 Invoice list order, pagination and period totals @regression @billing @prod-safe', async ({ page }) => {
    expected('Walking the invoice pages: each invoice once, dates in one consistent order, an amount on every invoice.');
    await open(page, 'Invoice');
    const all = [];
    for (let p = 1; p <= 20; p++) {
      all.push(...(await tableRows(page)).filter((r) => !/No data/i.test(r)));
      const next = page.getByRole('button', { name: /next|›|»/i }).last();
      if (!(await next.isVisible().catch(() => false)) || await next.isDisabled().catch(() => true)) break;
      await next.click(); await page.waitForTimeout(2500);
    }
    test.skip(!all.length, 'Test data: QA Auto has no invoices.');
    const numbers = all.map((r) => (r.match(/\b(INV|in_)?[A-Z0-9-]{6,}\b/) || [r])[0]);
    const dupes = numbers.filter((n, i) => numbers.indexOf(n) !== i);
    const dates = all.map((r) => Date.parse((r.match(/\b\d{1,2}[ /-]\w{3,9}[ /-]\d{4}\b|\b\w{3} \d{1,2},? \d{4}\b|\b\d{4}-\d{2}-\d{2}\b/) || [''])[0])).filter((d) => !Number.isNaN(d));
    const asc = dates.every((d, i) => i === 0 || d >= dates[i - 1]);
    const desc = dates.every((d, i) => i === 0 || d <= dates[i - 1]);
    const noAmount = all.filter((r) => !/\d+\.\d{2}|[$€£₹]\s?\d/.test(r));
    actual(`${all.length} invoice row(s); duplicates ${dupes.length}; dates ordered ${asc ? 'ascending' : desc ? 'descending' : 'MIXED'}; rows without an amount ${noAmount.length}.`);
    expect(dupes).toEqual([]);
    expect(asc || desc).toBe(true);
    expect(noAmount).toEqual([]);
  });

  test('REG-BIL-003 Invoice view/download opens the same invoice @regression @billing', async ({ page }) => {
    needsYes('REG-BIL-003', 'invoice download is a file download');
    expected('The downloaded invoice has the same number, date and amount as the one viewed.');
    await open(page, 'Invoice');
    const row = page.locator('tbody tr').first();
    test.skip(!(await row.count()), 'Test data: QA Auto has no invoices.');
    const shown = (await row.innerText()).replace(/\s+/g, ' ');
    const [dl] = await Promise.all([
      page.waitForEvent('download', { timeout: 60_000 }).catch(() => null),
      row.getByRole('button', { name: /Download|View|PDF/i }).or(row.getByRole('link', { name: /Download|View|PDF/i })).first().click(),
    ]);
    test.skip(!dl, 'The invoice opened in a new page instead of downloading — compared by the tester.');
    const content = require('fs').readFileSync(await dl.path(), 'latin1');
    const tokens = (shown.match(/\b[A-Z0-9-]{6,}\b|\d+\.\d{2}/g) || []).slice(0, 3);
    const found = tokens.filter((t) => content.includes(t));
    actual(`Row: ${shown.slice(0, 120)}; file ${dl.suggestedFilename()}; values found in the file ${found.length}/${tokens.length}.`);
    expect(found.length).toBe(tokens.length);
  });

  test('REG-BIL-004 Non-admin cannot reach Billing @regression @billing @negative @prod-safe', async ({ page }) => {
    expected('As an employee (and Reporting Manager), the Billing addresses are denied or redirected; no card data shown.');
    await signIn(page, 'employee');
    const results = [];
    for (const item of ['Overview', 'Invoice', 'Payment Method']) {
      const isBlocked = await blocked(page, url(item));
      const card = /\b(Visa|Mastercard|•{2,}|\*{4}\s?\d{4})\b/i.test(await mainText(page));
      results.push({ item, isBlocked, card });
    }
    test.info().annotations.push({ type: 'Note', description: 'Reporting Manager part not run: no Reporting Manager login exists yet (test data).' });
    actual(results.map((r) => `${r.item}: ${r.isBlocked ? 'blocked' : 'OPEN'}, card data ${r.card ? 'SHOWN' : 'none'}`).join('; '));
    for (const r of results) { expect(r.isBlocked).toBe(true); expect(r.card).toBe(false); }
  });

  // ---------------- B. Defect / finding retests ----------------

  test('REG-BIL-005 Billing Overview readable on a no-plan tenant (D-17) @regression @billing @prod-safe', async () => {
    test.skip(true, 'Test data: needs a QA tenant with no billing plan (login not in .env).');
  });

  test('REG-BIL-006 Payment Method loads on direct URL and refresh (D-47) @regression @billing @prod-safe', async ({ page }) => {
    expected('Payment Method opened by its address and after a refresh shows its content (not blank). View only.');
    await signIn(page, 'qaAdmin');
    await page.goto(url('Payment Method'), { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
    const direct = (await mainText(page)).length;
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 5000);
    const refreshed = await mainText(page);
    actual(`Direct address: ${direct} characters; after refresh: ${refreshed.length} characters (${refreshed.replace(/\d{4,}/g, '####').slice(0, 100)}).`);
    if (direct < 20 || refreshed.length < 20) failureType('Known defect', 'D-47 Billing Payment Method blank on direct URL / refresh — still present');
    expect(direct).toBeGreaterThan(20);
    expect(refreshed.length).toBeGreaterThan(20);
    expect(refreshed).toMatch(/Payment|Card|Method/i);
  });
});
