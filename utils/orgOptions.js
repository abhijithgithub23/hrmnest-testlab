// ------------------------------------------------------------------
// Each tester's organisation has its own masters (1-Dec-2026: Nishla's "peli" on US13 has no "QA Full Time" or
// "QA Branch Kochi"). Two kinds of use, kept apart on purpose:
//
//  • CHOOSING an option for something the test creates (a new QA employee's Job Type, a new shift's Branch …):
//    any option will do → chooseOrFirst(): the preferred QA option when it exists, else the first real option.
//
//  • CHANGING a master itself (disable the QA branch, move its clock, add a holiday or weekend to it …):
//    it must be the tester's OWN QA item → qaMaster(): the name from the tester's test data for this server and
//    organisation ("QA branch", "QA department", "QA designation", "QA job type"), else .env, else the old default.
//    Never "the first branch": that could disable or move a real branch.
// ------------------------------------------------------------------

// the run starter's own test data (this server + organisation), lower-case name → value (Test Lab passes it)
const TEST_DATA = (() => { try { return JSON.parse(process.env.TESTLAB_TEST_DATA || '{}'); } catch { return {}; } })();

/** The tester's own QA master name: test data "QA <kind>" → .env key → the old default. */
function qaMaster(kind, envKey, fallback) {
  const fromData = TEST_DATA[`qa ${String(kind).toLowerCase()}`];
  if (fromData) return fromData;
  const fromEnv = envKey ? String(process.env[envKey] || '').trim() : '';
  return fromEnv || fallback;
}

/**
 * Opens a list with `open` (an async function) and picks the preferred option when present, else the first real
 * option (never "Add New"). Returns the chosen text ('' when the list is empty).
 */
async function chooseOrFirst(page, open, preferred) {
  await open();
  await page.waitForTimeout(500);
  const items = page.locator('[cmdk-item], [role="option"]').filter({ visible: true }).filter({ hasNotText: /^\s*(\+\s*)?Add New/i });
  await items.first().waitFor({ timeout: 15_000 }).catch(() => {});
  const esc = String(preferred || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const exact = preferred ? items.filter({ hasText: new RegExp(`^\\s*${esc}\\s*$`) }) : null;
  const pick = exact && (await exact.count()) ? exact.first() : items.first();
  if (!(await pick.count())) return '';
  const text = (await pick.innerText()).replace(/\s+/g, ' ').trim();
  await pick.click();
  return text;
}

/**
 * In an open list, clicks the tester's own QA option (exact text). When this organisation does not have it, the
 * test is skipped as a test-data issue and nothing is changed — never another (real) option.
 */
async function pickQaOption(page, name, kind = 'branch') {
  const esc = String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const opt = page.locator('[cmdk-item], [role="option"]').filter({ visible: true }).filter({ hasText: new RegExp(`^\\s*${esc}\\s*$`) }).first();
  await opt.waitFor({ timeout: 10_000 }).catch(() => {});
  if (!(await opt.count())) {
    await page.keyboard.press('Escape').catch(() => {});
    skipForMissing(name, kind);
  }
  await opt.click();
}

/** Skips the test: the tester's QA item is not in this organisation (nothing was changed). */
function skipForMissing(name, kind = 'branch') {
  const { test } = require('@playwright/test');
  test.info().annotations.push({ type: 'Failure type', description: `Test-data issue: no QA ${kind} "${name}" in this organisation — add "QA ${kind}" to your test data for this server` });
  test.skip(true, `Test-data issue: no QA ${kind} "${name}" in this organisation (nothing was changed). Add "QA ${kind}" to your test data for this server.`);
}

// ---------------- create the tester's QA items when they are missing (tester, 1-Dec-2026: "if you don't have the
// option the test case needs, create it") — QA-named, only what is missing, never on Production, never changing
// existing data ----------------
const LISTS = {
  branch: { url: '/app/organization/branches', add: /Add Branch/i },
  department: { url: '/app/organization/departments', add: /Add Department/i, item: 'Department', fields: { '^Department Name|^Name|^Department': null, Description: 'QA automation test data' } },
  designation: { url: '/app/organization/designation', add: /Add Designation/i, item: 'Designation', fields: { '^Designation Name|^Name|^Designation': null, Description: 'QA automation test data' } },
  'job type': { url: '/app/organization/jobtypes', add: /Add Job Type/i, item: 'Job Type', fields: { '^Job Type': null, Description: 'QA automation test data', Prefix: 'QA', Format: '001' } },
};

/** Is there a row whose first cell is exactly `name` in this Organization list? (the list's own search is used) */
async function listHas(page, kind, name) {
  const L = LISTS[kind];
  await page.goto(L.url, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: L.add }).first().waitFor({ timeout: 120_000 }).catch(() => {});
  const box = page.getByPlaceholder(/Search/i).first();
  if (await box.count()) { await box.fill(name); await box.press('Enter'); }
  await page.waitForTimeout(2500);
  const firsts = await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => (r.querySelector('td')?.innerText || '').trim()));
  return firsts.some((t) => t.toLowerCase() === String(name).toLowerCase());
}

/** Makes sure each named QA item exists on the CURRENT page's sign-in; creates only the missing ones. */
async function ensureQaMastersOn(page, needs) {
  const { env } = require('../config/environments');
  if (env.isProduction) return [];                       // never create anything on Production
  const { logCleanup } = require('./timeTravel');
  const { fill, clickAndRead } = require('./sanity');
  const created = [];
  for (const [kind, name] of Object.entries(needs)) {
    if (!name || !LISTS[kind]) continue;
    if (!/^QA\b/i.test(name)) continue;                  // only QA-named items are ever created
    if (await listHas(page, kind, name)) continue;
    if (kind === 'branch') {
      const { createBranch } = require('./testDataResolver');
      await createBranch(page, { qaName: name, zone: { offset: '+05:30', label: /UTC\+05:30/ } });
    } else {
      const L = LISTS[kind];
      await page.getByRole('button', { name: L.add }).first().click();
      const d = page.locator('[role=dialog]').last();
      for (const [label, value] of Object.entries(L.fields)) await fill(d, new RegExp(label, 'i'), value === null ? name : value).catch(() => {});
      const msg = await clickAndRead(d, /^(Add|Save)$/i);
      if (!/Success/i.test(msg)) throw new Error(`Could not create the QA ${kind} "${name}": ${msg || 'no message'}`);
    }
    created.push(`${kind} "${name}"`);
    logCleanup(`Created as test data (missing in this organisation): QA ${kind} "${name}".`);
  }
  return created;
}

/** Same, in a browser window of its own (for a test file's beforeAll): signs in as `who` and closes again. */
async function ensureQaMasters(browser, needs, who = 'qaAdmin') {
  const { env } = require('../config/environments');
  if (env.isProduction) return [];
  const { signIn } = require('./sanity');
  const context = await browser.newContext();
  const page = await context.newPage();
  try { await signIn(page, who); return await ensureQaMastersOn(page, needs); } finally { await context.close().catch(() => {}); }
}

module.exports = { qaMaster, chooseOrFirst, pickQaOption, skipForMissing, ensureQaMasters, ensureQaMastersOn, TEST_DATA };
