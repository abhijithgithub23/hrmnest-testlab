// ------------------------------------------------------------------
// The tester's own data, never a fixed name (tester, 2-Dec-2026: "do not hard code anything, because every tester
// has to test with different test data, so use the test data in the application, or if there is lack of data
// create them").
//
// Every value is found in this order, and the first one that exists is used:
//   1. the tester's Test Data for this server + organisation (Test Lab passes it as TESTLAB_TEST_DATA);
//   2. a value found or created earlier in this run (the run's own file, shared by every browser);
//   3. what the organisation already has (read from HRMNest, e.g. a leave type the Employee holds a balance in);
//   4. created as QA test data (a QA-named item), and saved to the tester's Test Data so the next run reuses it.
// Nothing is created on Production.
// ------------------------------------------------------------------
const crypto = require('crypto');
const { readState, saveState } = require('./runState');

const TEST_DATA = (() => { try { return JSON.parse(process.env.TESTLAB_TEST_DATA || '{}'); } catch { return {}; } })();
const lower = (s) => String(s || '').toLowerCase();

/** A value from the tester's Test Data (any of the names), else '' . */
function fromTestData(...names) {
  for (const n of names) { const v = String(TEST_DATA[lower(n)] || '').trim(); if (v) return v; }
  return '';
}

/** A value found or created earlier in this run (every browser of the run shares it). */
function fromRun(name) { return String(readState('tenant-data')[lower(name)] || '').trim(); }
function rememberInRun(name, value) { saveState('tenant-data', { [lower(name)]: value }); }

/** Saves a found or created value to the tester's Test Data (Test Lab keeps it for the next run). */
async function saveToTestData(name, value, note, created) {
  rememberInRun(name, value);
  if (!process.env.TESTLAB_API || !process.env.TESTLAB_RUN_TOKEN) return;
  try {
    await fetch(`${process.env.TESTLAB_API}/api/run-data/mapping`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: process.env.TESTLAB_RUN_TOKEN, name, value, note, created: !!created }) });
  } catch { /* still used in this run */ }
}

/**
 * The name Test Lab gives a QA item it has to create in THIS tester's organisation: "QA <Kind> <4 letters>", the
 * letters taken from the server + organisation, so every run of the same tester finds (and reuses) the same item,
 * and two testers never share one.
 */
function qaNameFor(kind) {
  const { envKey } = require('../config/environments');
  const seed = `${envKey}|${process.env.TESTLAB_ORGANISATION || ''}|${lower(kind)}`;
  const h = crypto.createHash('sha1').update(seed).digest();
  const tag = [...h.subarray(0, 4)].map((b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[b % 24]).join('');
  const title = String(kind).replace(/\b\w/g, (c) => c.toUpperCase());
  return `QA ${title} ${tag}`;
}

/** Rows of Leave → Leave Balance on the current sign-in: { name: { total, applied, balance } }. */
async function balancesOn(page) {
  const { openMenu, tableHeaders } = require('./sanity');
  await openMenu(page, 'Leave', 'Leave Balance', '/app/leave/leavebalance');
  await page.locator('tbody tr').first().waitFor({ timeout: 60_000 }).catch(() => {});
  const h = await tableHeaders(page);
  const col = (re) => h.findIndex((x) => re.test(x));
  const [ti, ai, bi] = [col(/^Total/i), col(/Applied/i), col(/^Leave Balance|^Balance/i)];
  const rows = await page.locator('tbody tr').evaluateAll((rs) => rs.map((r) => [...r.querySelectorAll('td')].map((c) => c.innerText.trim())));
  const map = {};
  for (const c of rows) if (c[0] && !/No data/i.test(c[0])) map[c[0]] = { total: Number(c[ti]), applied: Number(c[ai]), balance: Number(c[bi]) };
  return map;
}

/**
 * The leave type(s) the tests apply for: `count` Day-based leave types the Run-as Employee holds a balance in.
 * Test Data "Leave type" / "Second leave type" first; else the Employee's own Leave Balance (largest balance first,
 * hour-based types left out); else QA leave types are created (Basic builder, yearly 24 days, every branch) and
 * saved to the tester's Test Data. Returns an array of names (length = count).
 */
async function ensureLeaveTypes(browser, count = 1) {
  const names = ['Leave type', 'Second leave type', 'Third leave type'].slice(0, count);
  const have = names.map((n, i) => fromTestData(n, ...(i === 0 ? ['QA leave type'] : [])) || fromRun(n));
  if (have.every(Boolean)) return have;
  const { env } = require('../config/environments');
  const { signIn } = require('./sanity');
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await signIn(page, 'employee');
    const rows = Object.entries(await balancesOn(page))
      .filter(([n, r]) => !/\(hours?\)|hourly/i.test(n) && Number.isFinite(r.balance) && r.balance >= 2 && !have.includes(n))
      .sort((a, b) => b[1].balance - a[1].balance).map(([n]) => n);
    for (let i = 0; i < count; i++) {
      if (have[i]) continue;
      const next = rows.shift();
      if (next) { have[i] = next; await saveToTestData(names[i], next, 'found: the Run-as Employee holds a balance in it', false); }
    }
    if (have.every(Boolean)) return have;
    if (env.isProduction) throw new Error('Test-data issue: the Run-as Employee has no leave type with a balance, and nothing is created on Production');
    // create the missing ones as QA leave types (Admin), reachable by every branch
    await signIn(page, 'admin');
    const { createLeaveTypeForTests } = require('./testDataResolver');
    for (let i = 0; i < count; i++) {
      if (have[i]) continue;
      have[i] = await createLeaveTypeForTests(page, { qaName: qaNameFor(i === 0 ? 'leave' : `leave ${i + 1}`), amount: 24 });
      await saveToTestData(names[i], have[i], 'created by Test Lab: the Run-as Employee had no leave type with a balance', true);
      require('./timeTravel').logCleanup(`Created as test data (the Employee had no leave type to apply): QA leave type "${have[i]}".`);
    }
    return have;
  } finally { await context.close().catch(() => {}); }
}

/**
 * Job Type, Branch, Designation and Department to CHOOSE for a new employee (any will do): the tester's Test Data
 * "QA <kind>" first, else the organisation's first item in that Organization list, else a QA item is created.
 * For a test file's beforeAll: `Object.assign(MASTERS, await tenantMasters(browser))`. Once per run (shared by every
 * browser). Never used to CHANGE a master — that is qaMaster() (the tester's own QA item only).
 */
async function tenantMasters(browser, who = 'admin') {
  const KINDS = { jobType: 'job type', branch: 'branch', designation: 'designation', department: 'department' };
  const out = {};
  for (const [k, kind] of Object.entries(KINDS)) out[k] = fromTestData(`QA ${kind}`) || fromRun(`choose ${kind}`);
  if (Object.values(out).every(Boolean)) return out;
  const { signIn } = require('./sanity');
  const { listRows } = require('./orgFacts');
  const { ensureQaMastersOn } = require('./orgOptions');
  const URL = { jobType: '/app/organization/jobtypes', branch: '/app/organization/branches', designation: '/app/organization/designation', department: '/app/organization/departments' };
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await signIn(page, who);
    for (const [k, kind] of Object.entries(KINDS)) {
      if (out[k]) continue;
      const first = (await listRows(page, URL[k]).catch(() => [])).filter((r) => !r.some((c) => /^(disabled|inactive)$/i.test(String(c).trim())))   // enabled items only
        .map((r) => String(r[0] || '').trim()).find((t) => t && !/No data/i.test(t));
      out[k] = first || qaNameFor(kind);
      if (!first) await ensureQaMastersOn(page, { [kind]: out[k] });
      rememberInRun(`choose ${kind}`, out[k]);
    }
    return out;
  } finally { await context.close().catch(() => {}); }
}

/**
 * For a spec file (top level): finds the organisation's own leave type(s) once, before the file's tests, and hands
 * them to `set` (an array). Also returns an object { leaveType, leaveType2 … } filled at the same time.
 *   let TYPE = ''; useTenantLeaveTypes(test, 1, ([t]) => { TYPE = t; });
 */
function useTenantLeaveTypes(test, count = 1, set = () => {}) {
  const box = {};
  test.beforeAll(async ({ browser }) => {
    const names = await ensureLeaveTypes(browser, count);
    names.forEach((n, i) => { box[i ? `leaveType${i + 1}` : 'leaveType'] = n; });
    set(names);
  });
  return box;
}

/**
 * A Day-based leave type WITHOUT "Allow Half Day": Test Data "Leave type without half day", else created as a QA
 * Basic type with Allow Half Day off (Admin, in a window of its own) and saved to the tester's Test Data.
 */
async function ensureLeaveTypeWithoutHalfDay(browser) {
  const have = fromTestData('Leave type without half day') || fromRun('Leave type without half day');
  if (have) return have;
  const { env } = require('../config/environments');
  if (env.isProduction) throw new Error('Test-data issue: add "Leave type without half day" to your Test Data (nothing is created on Production)');
  const { signIn } = require('./sanity');
  const context = await browser.newContext();
  const page = await context.newPage();
  try {
    await signIn(page, 'admin');
    const { createLeaveTypeForTests } = require('./testDataResolver');
    const name = await createLeaveTypeForTests(page, { qaName: qaNameFor('full days'), amount: 24, noHalfDay: true });
    await saveToTestData('Leave type without half day', name, 'created by Test Lab: a Basic type with Allow Half Day off', true);
    require('./timeTravel').logCleanup(`Created as test data: QA leave type "${name}" (Allow Half Day off).`);
    return name;
  } finally { await context.close().catch(() => {}); }
}

/** A note (not the result) saying which of the organisation's own items a test used. */
function noteTestData(what) {
  try { require('@playwright/test').test.info().annotations.push({ type: 'Note', description: `Test data used (this organisation's own): ${what}.` }); } catch { /* outside a test */ }
}

module.exports = { TEST_DATA, fromTestData, fromRun, rememberInRun, saveToTestData, qaNameFor, ensureLeaveTypes, balancesOn, tenantMasters, noteTestData, useTenantLeaveTypes, ensureLeaveTypeWithoutHalfDay };
