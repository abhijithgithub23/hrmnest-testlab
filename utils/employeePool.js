// ------------------------------------------------------------------
// Facts about the extra employee logins (speed plan, Phase 2, 2-Dec-2026).
//
// With employee cases on several browsers at once (Runs › "Employee cases at the same time"), browser 2 signs in with
// employee login 2, browser 3 with login 3 … (utils/loginPool.js). A test that needs "the Run-as employee's" name,
// employee ID or branch must get THAT login's facts, never login 1's (config/environments.js employeeFact):
//   name                  the saved login's HRMNest name (TESTLAB_EMPLOYEE_POOL from Test Lab, or <ENV>_EMPLOYEE_<n>_NAME)
//   ID, branch, …         the tester's test data "employee <n> ID" / "employee <n> branch" when written there, otherwise
//                         read once per run from that person's card on Active Employee (as the Run-as Admin, read only)
// Kept in the run's folder (utils/runState.js), so every browser reads them once.
// ------------------------------------------------------------------
const { readState, saveState } = require('./runState');

const FIELDS = ['ID', 'BRANCH', 'DESIGNATION', 'DEPARTMENT'];

/** [{ index: 1, username, name }, { index: 2, … }] — names only, never a password. */
function pool() {
  try { const list = JSON.parse(process.env.TESTLAB_EMPLOYEE_POOL || '[]'); if (Array.isArray(list) && list.length) return list; } catch { /* below */ }
  const prefix = (process.env.ENV || 'us13').toUpperCase();
  const out = [];
  for (let n = 1; n <= 6; n++) {
    const key = n === 1 ? `${prefix}_EMPLOYEE_` : `${prefix}_EMPLOYEE_${n}_`;
    if (process.env[`${key}USER`]) out.push({ index: n, username: process.env[`${key}USER`], name: process.env[`${key}NAME`] || '' });
  }
  return out;
}

const testData = () => { try { return JSON.parse(process.env.TESTLAB_TEST_DATA || '{}'); } catch { return {}; } };

/** A fact of employee login n (n ≥ 2): '' when not known (the test then skips it as a test-data issue). */
function factOf(n, field) {
  const login = pool().find((l) => l.index === n) || {};
  if (field === 'NAME') return login.name || testData()[`employee ${n} name`] || '';
  const written = testData()[`employee ${n} ${String(field).toLowerCase()}`];
  if (written) return written;
  return readState('employee-facts')[n]?.[field] || '';
}

/**
 * Reads the missing facts of employee logins 2 … count from Active Employee, once per run (a fixture calls it before
 * an employee-lane test). Read only: the Run-as Admin opens Active Employee and searches each name.
 */
async function ensureFacts(browser, count) {
  const missing = pool().filter((l) => l.index >= 2 && l.index <= count && l.name
    && FIELDS.some((f) => !factOf(l.index, f)) && !readState('employee-facts')[l.index]?.readAt);
  if (!missing.length) return;
  const { signIn } = require('./sanity');
  const { employeeCard } = require('./orgFacts');
  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    await signIn(page, 'admin');
    for (const l of missing) {
      const card = await employeeCard(page, l.name).catch(() => ({}));
      saveState('employee-facts', { [l.index]: { ID: card.id || '', BRANCH: card.branch || '', DESIGNATION: card.designation || '', DEPARTMENT: card.department || '', readAt: new Date().toISOString() } });
    }
  } finally { await context.close().catch(() => {}); }
}

module.exports = { pool, factOf, ensureFacts, FIELDS };
