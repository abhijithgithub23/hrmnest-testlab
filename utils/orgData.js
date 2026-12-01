// ------------------------------------------------------------------
// The organisation's own test data, for the coded specs (tests/e2e, regression, sanity, smoke).
// Tester, 1-Dec-2026: "when the tenant changes the data also changes — the job type names in one tenant may not
// be there in another, and this applies to all data including employee names". Phase 1: a spec asks for its data
// by name ('QA branch', 'QA shift', 'Casual leave type' …, see config/testDataCatalog.js) instead of writing a
// name that exists in one organisation only. Where the value comes from (first match wins):
//
//   1. your own test data for this run's server + organisation: the same file the written cases use,
//      data/test-data/<you>-<id>.json, column "US13 · <organisation>" (Test Lab runs: TESTLAB_TEST_DATA);
//   2. the spec's old .env key (E2E_QA_BRANCH …), so runs from the command line or VS Code keep working.
//      A .env value is NOT tied to an organisation, so the test's "Test data" note says where it came from;
//   3. HRMNest's own default, only for data HRMNest creates in every new organisation (Casual Leave);
//   4. nothing: the test is SKIPPED as a test-data issue that names the column to fill — never run with a
//      name from another organisation, so a different tenant is never reported as an application defect.
//
// Nothing is created or changed in HRMNest here (creating missing QA data for coded specs is a later phase).
// ------------------------------------------------------------------
const { requirementOf } = require('../config/testDataCatalog');

/** The tester's mapping for this run (lower-case name → value); empty outside a Test Lab run. */
function mapping() {
  try { return JSON.parse(process.env.TESTLAB_TEST_DATA || '{}') || {}; } catch { return {}; }
}

/** Where a missing value should go, e.g. '"US13 · revathy" (data/test-data/abhijith-1.json)'. */
function column() {
  return process.env.TESTLAB_TEST_DATA_COLUMN || '';
}

/**
 * Finds a value without skipping: { value, source } — source is 'test data', '.env <KEY>', 'HRMNest default'
 * or '' (no value). envKeys: the spec's old .env key, or several (first one set wins).
 */
function lookupData(name, envKeys = []) {
  const req = requirementOf(name);
  const mapped = mapping()[req.name.toLowerCase()];
  if (mapped !== undefined && String(mapped).trim() !== '') return { value: String(mapped).trim(), source: 'test data' };
  for (const key of [].concat(envKeys || [])) {
    const v = String(process.env[key] || '').trim();
    if (v) return { value: v, source: `.env ${key}` };
  }
  if (req.hrmnestDefault) return { value: req.hrmnestDefault, source: 'HRMNest default' };
  return { value: '', source: '' };
}

/** Plain explanation of a missing value, for the skip message. */
function missingMessage(name, envKeys = []) {
  const req = requirementOf(name);
  const what = req.note ? ` (${req.note})` : '';
  const where = column()
    ? `add it to your test data, column ${column()}`
    : `run it from Test Lab with your test data${[].concat(envKeys || []).length ? `, or set .env ${[].concat(envKeys).join(' / ')}` : ''}`;
  return `Test data: "${req.name}"${what} has no value for this organisation — ${where}.`;
}

/**
 * The value of `name` for this run's organisation. Inside a test, a missing value skips the test as a test-data
 * issue; every value used is noted on the test ("Test data" annotation) with where it came from.
 */
function orgData(name, envKeys = []) {
  const { test } = require('@playwright/test');
  const req = requirementOf(name);
  const { value, source } = lookupData(name, envKeys);
  let inTest = true;
  try { test.info(); } catch { inTest = false; }
  if (!inTest) {
    // read in the file body (e.g. const TYPE = orgData(…)): only names that always have a value may be read there;
    // anything else must be read inside the test, so a missing value skips only the tests that need it
    if (!req.hrmnestDefault) throw new Error(`orgData("${req.name}") is read outside a test — read it inside the test (or make it a function), so a missing value skips only the tests that need it.`);
    return value;
  }
  test.skip(!value, missingMessage(name, envKeys));
  const from = source === 'test data' ? `your test data${column() ? `, ${column()}` : ''}`
    : source.startsWith('.env') ? `${source} — not tied to an organisation`
      : 'HRMNest default: HRMNest adds it to every new organisation';
  const note = `${req.name} = "${value}" (${from})`;
  const list = test.info().annotations;
  if (!list.some((a) => a.type === 'Test data' && a.description === note)) list.push({ type: 'Test data', description: note });
  return value;
}

/**
 * The masters a new QA employee is added with — { jobType, branch, designation, department } — read only when
 * a test uses them (getters), so a missing one skips only the tests that need it. envKeys: the spec's old .env keys.
 */
function qaMasters(envKeys = {}) {
  const names = { jobType: 'QA job type', branch: 'QA branch', designation: 'QA designation', department: 'QA department' };
  const out = {};
  for (const [field, name] of Object.entries(names)) {
    Object.defineProperty(out, field, { enumerable: true, get: () => orgData(name, envKeys[field] || []) });
  }
  return out;
}

/**
 * The Run-as Employee's name (Test Lab run: read from HRMNest when the tester's login was checked; otherwise
 * .env <ENV>_EMPLOYEE_NAME). Unknown → skipped as a test-data issue: in the file body it skips the whole file,
 * inside a test only that test — never a name from another organisation.
 */
function runAsEmployeeName() {
  const { test } = require('@playwright/test');
  const { employeeFact, envKey } = require('../config/environments');
  const name = employeeFact('NAME');
  test.skip(!name, `Test data: the Run-as employee's name is not known — check the Employee login again in My HRMNest logins${process.env.TESTLAB_TEST_DATA ? '' : ` (or set .env ${envKey.toUpperCase()}_EMPLOYEE_NAME)`}.`);
  return name;
}

module.exports = { orgData, lookupData, missingMessage, qaMasters, runAsEmployeeName };
