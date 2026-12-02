// ------------------------------------------------------------------
// Each tester's organisation has its own masters, so no master name is fixed in the code (1-Dec / 2-Dec-2026).
// Two kinds of use, kept apart on purpose:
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
const { pause, waitOrGiveUp } = require('./settle');   // waits for the app, not the clock (speed plan, 2-Dec-2026)
const TEST_DATA = (() => { try { return JSON.parse(process.env.TESTLAB_TEST_DATA || '{}'); } catch { return {}; } })();

/**
 * The tester's own QA master name: test data "QA <kind>" → .env key → found / created earlier in this run → the QA
 * name Test Lab gives this tester's organisation ("QA Branch ABCD", made by ensureQaMasters when missing and saved to
 * the tester's Test Data). No fixed name (tester, 2-Dec-2026: "do not hard code anything"); the third argument of
 * older callers is ignored.
 */
function qaMaster(kind, envKey, _ignored) {
  const { fromRun, qaNameFor } = require('./tenantData');
  const fromData = TEST_DATA[`qa ${String(kind).toLowerCase()}`];
  if (fromData) return fromData;
  const fromEnv = envKey ? String(process.env[envKey] || '').trim() : '';
  return fromEnv || fromRun(`qa ${kind}`) || qaNameFor(kind);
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
  await waitOrGiveUp(page.getByRole('button', { name: L.add }).first(), 120_000);
  const box = page.getByPlaceholder(/Search/i).first();
  if (await box.count()) { await box.fill(name); await box.press('Enter'); }
  await pause(page, 2500);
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
    const { saveToTestData } = require('./tenantData');
    if (await listHas(page, kind, name)) { await saveToTestData(`QA ${kind}`, name, 'found in this organisation', false); continue; }
    if (kind === 'branch') {
      // the tester's own branch's time zone, country, city and state are copied (2-Dec-2026: nothing fixed)
      const { createBranch } = require('./testDataResolver');
      await createBranch(page, { qaName: name, zone: 'own' });
    } else {
      const L = LISTS[kind];
      await page.getByRole('button', { name: L.add }).first().click();
      const d = page.locator('[role=dialog]').last();
      for (const [label, value] of Object.entries(L.fields)) await fill(d, new RegExp(label, 'i'), value === null ? name : value).catch(() => {});
      const msg = await clickAndRead(d, /^(Add|Save)$/i);
      if (!/Success/i.test(msg)) throw new Error(`Could not create the QA ${kind} "${name}": ${msg || 'no message'}`);
    }
    created.push(`${kind} "${name}"`);
    await saveToTestData(`QA ${kind}`, name, 'created by Test Lab (missing in this organisation)', true);
    logCleanup(`Created as test data (missing in this organisation): QA ${kind} "${name}".`);
  }
  return created;
}

/** Same, in a browser window of its own (for a test file's beforeAll): signs in as `who` and closes again. */
// Speed plan, Phase 1 (2-Dec-2026): once per run. A file's beforeAll used to open a browser window, sign in and read
// the lists for every test file — and again after every failed test (Playwright starts a new browser process then).
// What was checked is remembered in the run's folder (utils/runState.js), so the same check is done once per run,
// for every browser. RUN_SPEEDUPS=off: every time, as before.
async function ensureQaMasters(browser, needs, who = 'qaAdmin') {
  const { env, envKey } = require('../config/environments');
  if (env.isProduction) return [];
  const { speedupsOn } = require('./settle');
  const { readState, saveState } = require('./runState');
  const key = JSON.stringify([envKey, who, Object.entries(needs).filter(([, v]) => v).sort()]);
  if (speedupsOn() && readState('qa-masters')[key]) return [];
  const { signIn } = require('./sanity');
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await signIn(page, who);
    const created = await ensureQaMastersOn(page, needs);
    saveState('qa-masters', { [key]: new Date().toISOString() });
    return created;
  } finally { await context.close().catch(() => {}); }
}

/**
 * Makes sure the lists a new employee needs (Job Type, Branch, Designation, Department) are not empty, on the CURRENT
 * page's sign-in: an empty list gets one QA item (named for this tester's organisation). Once per run.
 * Choosing then takes the tester's Test Data value, else the organisation's first option (tester, 2-Dec-2026:
 * "use the test data in the application or if there is lack of data create them").
 */
async function ensureListsNotEmpty(page, kinds = ['job type', 'branch', 'designation', 'department']) {
  const { env } = require('../config/environments');
  if (env.isProduction) return [];
  const { readState, saveState } = require('./runState');
  const key = `${process.env.TESTLAB_ORGANISATION || ''}|${kinds.join(',')}`;
  if (readState('lists-not-empty')[key]) return [];
  const { qaNameFor } = require('./tenantData');
  const need = {};
  for (const kind of kinds) {
    const L = LISTS[kind]; if (!L) continue;
    await page.goto(L.url, { waitUntil: 'domcontentloaded' });
    await waitOrGiveUp(page.getByRole('button', { name: L.add }).first(), 120_000);
    await pause(page, 2500);
    const rows = await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => (r.querySelector('td')?.innerText || '').trim()).filter((t) => t && !/No data/i.test(t)));
    if (!rows.length) need[kind] = qaNameFor(kind);
  }
  const created = Object.keys(need).length ? await ensureQaMastersOn(page, need) : [];
  saveState('lists-not-empty', { [key]: new Date().toISOString() });
  return created;
}

/** The value of a master to CHOOSE (any will do): the tester's Test Data "QA <kind>", else '' = the first option. */
function preferredMaster(kind, envKey) {
  return String(TEST_DATA[`qa ${String(kind).toLowerCase()}`] || (envKey ? process.env[envKey] : '') || '').trim();
}

module.exports = { qaMaster, chooseOrFirst, pickQaOption, skipForMissing, ensureQaMasters, ensureQaMastersOn, ensureListsNotEmpty, preferredMaster, TEST_DATA };
