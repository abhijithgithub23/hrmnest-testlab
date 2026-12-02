// ------------------------------------------------------------------
// E2E — Billing (E2E-BIL-001…013), approved 29-Nov-2026
// (E2E_Test_Cases_v0.1.md, Part "Application shell, Dashboard, …" › Billing (C12)).
// Manual: UserManual/Manual/C12_Billing.md (BIL-P-01, -M1, -M2, BIL-P-02, BIL-P-03).
// Added only — not run (tester: "add only").
// VIEW ONLY for payments: Add Payment Method, Switch to Card Payment and Set as default are never
// clicked; no card data is ever entered. Billing writes only in the QA Auto organisation (qaAdmin).
// ------------------------------------------------------------------
const { test, expect, expected, actual, failureType, signIn, openMenu, needsYes, tableHeaders, tableRows, startToasts, toastTexts, dialog, stamp } = require('../../utils/sanity');
const { LoginPage } = require('../../pages/LoginPage');
const { DashboardPage } = require('../../pages/DashboardPage');
const { AddEmployeePage } = require('../../pages/AddEmployeePage');
const { envKey, env } = require('../../config/environments');
const { createInbox } = require('../../utils/tempMail');
const { pause } = require('../../utils/settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)

// ---------------- helpers for this file ----------------

const bodyText = async (page) => (await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main)))').innerText().catch(() => page.locator('body').innerText())).replace(/\s+/g, ' ');
const usOnly3 = (what) => test.skip(envKey !== 'us3', `US3 only: ${what}`);
const maskMail = (m) => String(m || '').replace(/^(.).*(@.*)$/, '$1***$2');
const url = (item) => `/app/billing/${item.toLowerCase().replace(/\s+/g, '')}`;

function e2eLogin(key, why) {
  const user = process.env[`E2E_${key}_USER`];
  const password = process.env[`E2E_${key}_PASSWORD`];
  test.skip(!user || !password, `Test data: ${why} (E2E_${key}_USER / E2E_${key}_PASSWORD in .env).`);
  return { user, password };
}

async function signInWith(page, { user, password }) {
  if (page.url().startsWith('http')) {
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); }).catch(() => {});
    await page.context().clearCookies();
  }
  const login = new LoginPage(page);
  await login.open();
  await login.login(user, password);
  await new DashboardPage(page).waitUntilLoaded().catch(() => {});
}

async function openBilling(page, item, { login = true } = {}) {
  if (login) await signIn(page, 'qaAdmin');
  await openMenu(page, 'Billing', item, url(item));
  await pause(page, 4000);
}

async function blocked(page, route) {
  await page.goto(route, { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
  return !page.url().toLowerCase().includes(route.toLowerCase()) || await page.getByText(/denied|not authori|Oops|permission|doesn't exist|404/i).count() > 0;
}

/** Overview values read from the page text. */
async function overview(page) {
  const t = await bodyText(page);
  const pick = (re) => ((t.match(re) || [])[1] || '').trim();
  return {
    text: t,
    staff: Number(pick(/Staff currently in contract:\s*(\d+)/i)),
    licenses: pick(/Licenses:\s*(\d+\s*\/\s*\d+)/i).replace(/\s/g, ''),
    status: pick(/Status\s*:?\s*([A-Za-z]+)/),
    cycle: pick(/Billing Cycle\s*:?\s*([A-Za-z]+)/),
    amount: Number(pick(/Next Invoice Amount\s*:?\s*\$\s*([\d.,]+)/i).replace(/,/g, '')),
    method: pick(/Preferred Payment Method\s*:?\s*([A-Za-z ]+?)(?=\s+Billing Email|$)/),
    email: pick(/Billing Email\s*:?\s*(\S+@\S+)/),
    effective: pick(/Subscription Effective Date\s*:?\s*([^A-Z]+?)(?=\s+Status|$)/),
  };
}

/** Enabled + notice-period employees (Active Employee pager total). */
async function activeCount(page) {
  await page.goto('/app/employeeprofile/activeemployee', { waitUntil: 'domcontentloaded' }); await pause(page, 6000);
  return Number(((await bodyText(page)).match(/\d+ to \d+ of (\d+)/) || [])[1]);
}

test.describe('E2E › Billing', () => {
  test.slow();

  // ---------------- BIL-P-01 Overview ----------------

  test('E2E-BIL-001 Billing access: menu and address @e2e @billing @prod-safe', async ({ page }) => {
    expected('Record menu presence (absent in the reference organisation; absent on US13 / PROD) (OI-076). Admin: pages open by address with breadcrumb "Billing › Overview". The Run-as employee (no View Billing Info): intended not reachable (DEP-023) — record.');
    await signIn(page, 'qaAdmin');
    // 1. Billing menu
    const nav = page.locator('nav, aside').first();
    const inMenu = await nav.getByText(/^\s*Billing\s*$/).count() > 0;
    // 2. Typed addresses
    const admin = [];
    for (const item of ['Overview', 'Invoice', 'Payment Method']) {
      const isBlocked = await blocked(page, url(item));
      const crumb = item === 'Overview' ? /Billing\s*[›>]\s*Overview/i.test(await bodyText(page)) : null;
      admin.push({ item, open: !isBlocked, crumb });
    }
    // 3. The Run-as employee types the same
    const emp = [];
    if (!env.isProduction) {
      await signIn(page, 'employee');
      for (const item of ['Overview', 'Invoice', 'Payment Method']) emp.push({ item, open: !(await blocked(page, url(item))) });
    }
    actual(`${env.name}: Billing in the menu ${inMenu} (OI-076); admin by address ${admin.map((a) => `${a.item} ${a.open ? 'opens' : 'blocked'}`).join(', ')}, breadcrumb ${admin[0].crumb}; employee ${emp.map((e) => `${e.item} ${e.open ? 'OPENS' : 'blocked'}`).join(', ') || 'not run (Production)'}.`);
    if (envKey !== 'us3') expect(inMenu).toBe(false);
    if (envKey === 'us3') { for (const a of admin) expect(a.open, a.item).toBe(true); expect(admin[0].crumb).toBe(true); }
    for (const e of emp) expect(e.open, `employee ${e.item} (DEP-023)`).toBe(false);
  });

  test('E2E-BIL-002 Overview content @e2e @billing', async ({ page }) => {
    usOnly3('Billing exists on US3 only.');
    expected('Overview with ⓘ; plan (e.g. Business) with Change Plan; "Staff currently in contract: n"; "Licenses: n/n"; Subscription Effective Date, Status (e.g. "Trialing"; OI-083), Billing Cycle, Next Renewal Date, Next Invoice Amount ("$…"), Preferred Payment Method, Billing Email with Change Email. No "undefined" or "Invalid Date".');
    // 1. Overview  2. Each row; ⓘ
    await openBilling(page, 'Overview');
    const o = await overview(page);
    const info = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) svg.lucide-info, :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) [aria-label*="info" i]').count();
    const buttons = { plan: await page.getByRole('button', { name: /Change Plan/i }).count(), mail: await page.getByRole('button', { name: /Change Email/i }).count() };
    actual(`${o.text.replace(/[\w.+-]+@[\w.-]+/g, (m) => maskMail(m)).slice(0, 400)}; ⓘ ${info}; Change Plan ${buttons.plan}; Change Email ${buttons.mail}.`);
    for (const label of ['Overview', 'Staff currently in contract:', 'Licenses:', 'Subscription Effective Date', 'Status', 'Billing Cycle', 'Next Renewal Date', 'Next Invoice Amount', 'Preferred Payment Method', 'Billing Email']) expect(o.text).toContain(label);
    expect(info).toBeGreaterThan(0);
    expect(buttons.plan).toBeGreaterThan(0);
    expect(buttons.mail).toBeGreaterThan(0);
    expect(o.text).toMatch(/\$\s*[\d.,]+/);
    expect(o.text).not.toMatch(/undefined|Invalid Date/);
  });

  test('E2E-BIL-003 Staff, licences and next invoice follow the headcount @e2e @billing', async ({ page }) => {
    usOnly3('Billing exists on US3 only.');
    expected('Staff = count (BIL-BR-001; record any difference, OI-079); Licenses n/n = Staff (BIL-BR-002); Next Invoice Amount = licences × $10 for yearly cycle (BIL-BR-003; relation to "$ 1 / month" OI-092).');
    // 1. Enabled + notice-period employees
    await signIn(page, 'qaAdmin');
    const count = await activeCount(page);
    // 2. Overview
    await openBilling(page, 'Overview', { login: false });
    const o = await overview(page);
    // 3. Licences × $10
    const lic = Number((o.licenses.split('/')[0]) || NaN);
    actual(`Active employees ${count}; Staff ${o.staff}; Licenses ${o.licenses}; cycle ${o.cycle}; Next Invoice $${o.amount} (licences × 10 = ${lic * 10}).`);
    expect(o.staff).toBe(count);
    expect(o.licenses).toBe(`${o.staff}/${o.staff}`);
    if (/Year/i.test(o.cycle)) expect(o.amount).toBe(lic * 10);
  });

  test('E2E-BIL-004 Adding / separating an employee updates billing @e2e @billing', async ({ page, browser }) => {
    usOnly3('Billing exists on US3 only.');
    needsYes('E2E-BIL-004', 'creates an employee (welcome mail) and a termination');
    expected('+1 Staff, Licenses n+1/n+1, Next Invoice +$10 (DEP-022); counted during notice period, removed after separation date (BIL-BR-001).');
    await openBilling(page, 'Overview');
    const before = await overview(page);
    // 1. Add "QA Auto Billing" employee (temp-mail work e-mail)
    const ctx = await browser.newContext();
    try {
      const inbox = await createInbox(ctx);
      const form = new AddEmployeePage(page);
      await form.open();
      const last = `Billing ${stamp()}`;
      await form.firstName.fill('QA Auto');
      await form.lastName.fill(last);
      await form.workEmail.fill(inbox.address);
      for (const combo of await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) [role=combobox], :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) button:has-text("Select")').all()) {
        await combo.click().catch(() => {});
        await page.locator('[cmdk-item], [role=option]').filter({ hasNotText: /Add New/i }).first().click().catch(() => {});
        await page.keyboard.press('Escape').catch(() => {});
      }
      const mark = await startToasts(page);
      await form.addButton.click();
      const added = await toastTexts(page, mark, 60_000, /Success|Error|required/i);
      test.info().annotations.push({ type: 'Created data', description: `Employee QA Auto ${last} (${maskMail(inbox.address)}) in the QA Auto organisation` });
      // 2. Reload Overview
      await openBilling(page, 'Overview', { login: false });
      const after = await overview(page);
      test.info().annotations.push({ type: 'Manual step', description: `Step 3: separate QA Auto ${last} with a notice period; check Overview during notice and after the separation date (BIL-BR-001).` });
      actual(`Add "${added || 'none'}"; Staff ${before.staff} → ${after.staff}; Licenses ${before.licenses} → ${after.licenses}; Next Invoice $${before.amount} → $${after.amount}.`);
      expect(added).toMatch(/Success/i);
      expect(after.staff).toBe(before.staff + 1);
      expect(after.licenses).toBe(`${before.staff + 1}/${before.staff + 1}`);
      expect(after.amount).toBe(before.amount + 10);
    } finally { await ctx.close(); }
  });

  test('E2E-BIL-005 Billing is per organisation @e2e @billing', async ({ page }) => {
    usOnly3('Billing exists on US3 only.');
    const other = e2eLogin('SIGNUP', 'needs the admin login of the second QA Auto organisation from E2E-SHL-014');
    expected('Different subscriptions matching each organisation\'s headcount (BIL-BR-004, Unverified).');
    // 1. Overview in each organisation
    await openBilling(page, 'Overview');
    const a = await overview(page);
    const countA = await activeCount(page);
    await signInWith(page, other);
    const countB = await activeCount(page);
    await page.goto(url('Overview'), { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
    const b = await overview(page);
    actual(`QA Auto: Staff ${a.staff} (employees ${countA}), effective ${a.effective}; second organisation: Staff ${b.staff} (employees ${countB}), effective ${b.effective}.`);
    expect(a.staff).toBe(countA);
    expect(b.staff).toBe(countB);
    expect(`${a.staff}|${a.effective}|${a.email}`).not.toBe(`${b.staff}|${b.effective}|${b.email}`);
  });

  // ---------------- BIL-P-01-M1 Change Plan ----------------

  test('E2E-BIL-006 Change Plan dialog content, close without change @e2e @billing', async ({ page }) => {
    usOnly3('Billing exists on US3 only.');
    expected('Title Change Plan, X; Basic "Free" (Organization Setup, Leave Management, People Management, "Free upto 10 users") with Select; Business "Currently Selected", "$ 1 / month" (Roles and Permissions, Asset Management, Advanced Leave Builder) with − / + counter showing current licences; EnterPrise "Most Popular" (Customization) with Contact Us; View Yearly link. X changes nothing (BIL-BR-006, BIL-BR-007).');
    await openBilling(page, 'Overview');
    const before = await overview(page);
    // 1. Change Plan  2. Read all cards
    await page.getByRole('button', { name: /Change Plan/i }).click();
    const d = dialog(page);
    await d.waitFor({ timeout: 30_000 });
    const text = (await d.innerText()).replace(/\s+/g, ' ');
    const counter = Number(((await d.locator('input').first().inputValue().catch(() => '')) || (text.match(/[−-]\s*(\d+)\s*\+/) || [])[1] || NaN));
    // 3. Close with X
    await d.getByRole('button', { name: /close|×|^x$/i }).first().click().catch(() => page.keyboard.press('Escape'));
    await pause(page, 1500);
    // 4. Re-read Overview
    const after = await overview(page);
    actual(`Dialog "${text.slice(0, 400)}"; counter ${counter}; Overview unchanged ${JSON.stringify([before.licenses, before.amount, before.status]) === JSON.stringify([after.licenses, after.amount, after.status])}.`);
    for (const t of ['Change Plan', 'Basic', 'Free', 'Organization Setup', 'Leave Management', 'People Management', 'Free upto 10 users', 'Select', 'Business', 'Currently Selected', '$ 1 / month', 'Roles and Permissions', 'Asset Management', 'Advanced Leave Builder', 'EnterPrise', 'Most Popular', 'Customization', 'Contact Us', 'View Yearly']) expect(text, t).toContain(t);
    expect(counter).toBe(Number(before.licenses.split('/')[0]));
    expect(after.licenses).toBe(before.licenses);
    expect(after.amount).toBe(before.amount);
  });

  test('E2E-BIL-007 View Yearly prices @e2e @billing', async ({ page }) => {
    usOnly3('Billing exists on US3 only.');
    expected('Yearly prices shown (record; compare with $10 / licence / year, OI-092); stop if a checkout opens.');
    await openBilling(page, 'Overview');
    await page.getByRole('button', { name: /Change Plan/i }).click();
    const d = dialog(page);
    // 1. View Yearly
    const popup = page.context().waitForEvent('page', { timeout: 5000 }).catch(() => null);
    await d.getByText(/View Yearly/i).first().click();
    const checkout = await popup;
    if (checkout) await checkout.close();
    await pause(page, 1500);
    // 2. Prices  3. Close with X
    const prices = ((await d.innerText().catch(() => '')).match(/\$\s*[\d.,]+\s*\/\s*\w+/g) || []);
    await d.getByRole('button', { name: /close|×|^x$/i }).first().click().catch(() => page.keyboard.press('Escape'));
    actual(`Checkout opened ${!!checkout}${checkout ? ' (closed at once)' : ''}; prices shown: ${prices.join(', ') || 'none'} (compare with $10 / licence / year, OI-092).`);
    expect(checkout).toBeNull();
    expect(prices.some((p) => /year/i.test(p))).toBe(true);
  });

  test('E2E-BIL-008 Licence counter, Select Basic and Contact Us @e2e @billing', async ({ page }) => {
    usOnly3('Billing exists on US3 only.');
    needsYes('E2E-BIL-008', 'subscription change / message to vendor (QA Auto organisation)');
    expected('Record results (OI-092). Intended: plan / licences change reflected on Overview; Business features (Roles and Permissions, Asset Management, Advanced Leave Builder) unavailable on Basic (BIL-BR-007, Unverified).');
    await openBilling(page, 'Overview');
    const before = await overview(page);
    const openPlan = async () => { await page.getByRole('button', { name: /Change Plan/i }).click(); const d = dialog(page); await d.waitFor({ timeout: 30_000 }); return d; };
    const close = async (d) => { await d.getByRole('button', { name: /close|×|^x$/i }).first().click().catch(() => page.keyboard.press('Escape')); await pause(page, 1500); };
    const notes = [];
    // 1. + once; close X
    let d = await openPlan();
    await d.getByRole('button', { name: /^\+$/ }).first().click();
    notes.push(`+: "${((await d.innerText()).match(/[−-]\s*\d+\s*\+[^$]*\$[^ ]*/) || [''])[0]}"`);
    await close(d);
    // 2. Select on Basic; stop at any payment form
    d = await openPlan();
    const mark = await startToasts(page);
    await d.getByText('Basic', { exact: true }).locator('xpath=ancestor::div[2]').getByRole('button', { name: /^Select$/i }).click();
    await pause(page, 3000);
    const payForm = await page.locator('iframe[src*="stripe" i], input[autocomplete="cc-number"]').count();
    notes.push(`Select Basic: "${await toastTexts(page, mark, 8000) || 'no message'}", payment form ${payForm > 0}`);
    await page.keyboard.press('Escape').catch(() => {});
    // 3. Contact Us
    d = await openPlan().catch(() => dialog(page));
    const popup = page.context().waitForEvent('page', { timeout: 5000 }).catch(() => null);
    await d.getByRole('button', { name: /Contact Us/i }).click().catch(() => {});
    const contact = await popup;
    notes.push(`Contact Us: ${contact ? `opened ${new URL(contact.url()).host}` : 'in-app'}`);
    if (contact) await contact.close();
    await page.keyboard.press('Escape').catch(() => {});
    // 4. Restore the plan
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 5000);
    const after = await overview(page);
    if (after.licenses !== before.licenses || !/Business/.test(after.text)) {
      test.info().annotations.push({ type: 'Clean-up', description: `Billing plan / licences changed (${before.licenses} → ${after.licenses}); restore the Business plan and licences in the QA Auto organisation by hand.` });
    }
    actual(`${notes.join('; ')}; Overview licences ${before.licenses} → ${after.licenses}, plan Business ${/Business/.test(after.text)} (OI-092).`);
    expect(notes.length).toBe(3);
  });

  // ---------------- BIL-P-01-M2 Change Email ----------------

  test('E2E-BIL-009 Change Email dialog @e2e @billing', async ({ page }) => {
    usOnly3('Billing exists on US3 only.');
    expected('Dialog recorded; Billing Email unchanged.');
    await openBilling(page, 'Overview');
    const before = (await overview(page)).email;
    // 1. Change Email  2. Fields / buttons (OI-078)
    await page.getByRole('button', { name: /Change Email/i }).click();
    const d = dialog(page);
    await d.waitFor({ timeout: 30_000 });
    const fields = await d.locator('label, input, button').evaluateAll((els) => els.map((e) => e.innerText || e.placeholder || e.getAttribute('aria-label') || '').map((s) => s.trim()).filter(Boolean));
    // 3. Close without saving
    await d.getByRole('button', { name: /^(Cancel|Close)$|×/i }).first().click().catch(() => page.keyboard.press('Escape'));
    await pause(page, 1500);
    const after = (await overview(page)).email;
    actual(`Dialog fields / buttons: ${fields.join(', ')} (OI-078); Billing Email ${maskMail(before)} → ${maskMail(after)}.`);
    expect(fields.length).toBeGreaterThan(0);
    expect(after).toBe(before);
  });

  test('E2E-BIL-010 Change billing e-mail to a QA temp-mail and back @e2e @billing', async ({ page, browser }) => {
    usOnly3('Billing exists on US3 only.');
    needsYes('E2E-BIL-010', 'billing setting change (may send mail)');
    expected('New e-mail shown in Billing Email; invalid format refused; restored at the end.');
    await openBilling(page, 'Overview');
    const original = (await overview(page)).email;
    test.skip(!original, 'Billing Email not readable on this build.');
    const change = async (value) => {
      await page.getByRole('button', { name: /Change Email/i }).click();
      const d = dialog(page);
      await d.locator('input').first().fill(value);
      const mark = await startToasts(page);
      await d.getByRole('button', { name: /^(Save|Update|Change|Submit)$/i }).last().click();
      const msg = await toastTexts(page, mark, 15_000);
      const inline = ((await d.innerText().catch(() => '')).match(/[^\n]*(invalid|valid e-?mail)[^\n]*/i) || [''])[0].trim();
      if (await d.isVisible().catch(() => false)) await page.keyboard.press('Escape');
      await pause(page, 2000);
      return { msg, inline };
    };
    const ctx = await browser.newContext();
    try {
      const inbox = await createInbox(ctx);
      // 1. QA temp-mail; save  2. Overview
      const r1 = await change(inbox.address);
      const shown = (await overview(page)).email;
      // 3. Invalid e-mail
      const r3 = await change('qa auto@');
      const afterInvalid = (await overview(page)).email;
      actual(`Temp-mail save "${r1.msg || 'none'}", Billing Email now ${maskMail(shown)}; invalid: "${r3.msg || r3.inline || 'none'}", Billing Email ${maskMail(afterInvalid)}.`);
      expect(shown).toBe(inbox.address);
      expect(afterInvalid).toBe(inbox.address);
    } finally {
      // 4. Restore the original
      await change(original).catch(() => {});
      const restored = (await overview(page)).email;
      test.info().annotations.push({ type: 'Clean-up', description: `Billing Email restored to ${maskMail(original)}: ${restored === original}` });
      await ctx.close();
    }
  });

  // ---------------- BIL-P-02 Invoice ----------------

  test('E2E-BIL-011 Invoice list and trial invoice @e2e @billing', async ({ page }) => {
    usOnly3('Billing exists on US3 only.');
    expected('Title Invoice; columns Invoice Number ("XXXXXXXX-0001" pattern), Issue Date (dd/mm/yyyy), Invoice Amount, Status, Payment Date; one "$0" "Paid" invoice issued and paid on the Subscription Effective Date (BIL-BR-005, DEP-033); no download (OI-081).');
    await openBilling(page, 'Overview');
    const o = await overview(page);
    test.skip(!/Trialing/i.test(o.status), `Test data: QA Auto organisation is not in trial (Status "${o.status}").`);
    // 1. Invoice  2. Columns and rows
    await openMenu(page, 'Billing', 'Invoice', url('Invoice'));
    await pause(page, 4000);
    const headers = await tableHeaders(page);
    const rows = (await tableRows(page)).filter((r) => !/No data/i.test(r));
    // 3. Download / row actions
    const actions = await page.locator('tbody tr').first().locator('button, a, svg').count();
    actual(`Columns ${headers.join(' | ')}; rows ${rows.join(' || ')}; row actions ${actions} (OI-081); effective date "${o.effective}".`);
    expect(await page.getByText(/^\s*Invoice\s*$/).count()).toBeGreaterThan(0);
    expect(headers).toEqual(['Invoice Number', 'Issue Date', 'Invoice Amount', 'Status', 'Payment Date']);
    expect(rows.length).toBe(1);
    expect(rows[0]).toMatch(/^[A-Z0-9]{8}-0001\b/);
    expect(rows[0]).toMatch(/\$\s*0\b/);
    expect(rows[0]).toMatch(/Paid/);
    expect(rows[0]).toMatch(/\d{2}\/\d{2}\/\d{4}/);
    expect(actions).toBe(0);
  });

  // ---------------- BIL-P-03 Payment Method ----------------

  test('E2E-BIL-012 Payment Methods page — view only @e2e @billing', async ({ page }) => {
    usOnly3('Billing exists on US3 only.');
    expected('Title Payment Methods with ⓘ; Add Payment Method button and Switch to Card Payment link visible; no method row; Overview shows "Invoice"; page survives reload (Not Found on 3.9.4). Nothing is clicked.');
    await signIn(page, 'qaAdmin');
    // 1. Address; reload
    await page.goto(url('Payment Method'), { waitUntil: 'domcontentloaded' });
    await page.reload({ waitUntil: 'domcontentloaded' }); await pause(page, 6000);
    // 2. Read the page (no clicks)
    const text = await bodyText(page);
    const add = await page.getByRole('button', { name: /Add Payment Method/i }).isVisible().catch(() => false);
    const sw = await page.getByText(/Switch to Card Payment/i).first().isVisible().catch(() => false);
    const rows = await page.getByText(/Set as default|•{2,}|\*{4}\s?\d{4}/i).count();
    const info = await page.locator(':is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) svg.lucide-info, :is(main,div.flex-1.min-h-full.overflow-hidden:not(:has(main))) [aria-label*="info" i]').count();
    // 3. Compare with Overview
    await page.goto(url('Overview'), { waitUntil: 'domcontentloaded' }); await pause(page, 5000);
    const method = (await overview(page)).method;
    actual(`Title ${/Payment Methods/.test(text)}; ⓘ ${info}; Add Payment Method ${add}; Switch to Card Payment ${sw}; method rows ${rows}; Not Found ${/Oops|doesn't exist/i.test(text)}; Overview method "${method}".`);
    expect(text).toMatch(/Payment Methods/);
    expect(text).not.toMatch(/Oops|doesn't exist/i);
    expect(info).toBeGreaterThan(0);
    expect(add).toBe(true);
    expect(sw).toBe(true);
    expect(rows).toBe(0);
    expect(method).toMatch(/Invoice/i);
  });

  test('E2E-BIL-013 Saved method row (view only) @e2e @billing', async ({ page }) => {
    usOnly3('Billing exists on US3 only.');
    const acc = e2eLogin('SAVED_PAYMENT', 'needs an admin login of an organisation with a saved payment method');
    expected('Row listed with Set as default (not clicked).');
    await signInWith(page, acc);
    // 1. Payment Methods  2. Read the row (no clicks)
    await page.goto(url('Payment Method'), { waitUntil: 'domcontentloaded' }); await pause(page, 6000);
    const setDefault = await page.getByText(/Set as default/i).count();
    const row = ((await bodyText(page)).match(/(Visa|Mastercard|Amex|Card)[^$]{0,40}/i) || [''])[0].replace(/\d{4,}/g, '####');
    actual(`Saved method row "${row || 'none'}"; Set as default shown ${setDefault > 0} (not clicked).`);
    expect(setDefault).toBeGreaterThan(0);
  });
});
