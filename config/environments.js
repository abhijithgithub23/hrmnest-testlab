// ------------------------------------------------------------------
// Central environment settings.
// The environment is chosen at run time with ENV=us13 | us3 | production
// (default: us13). URLs live here; usernames and passwords live ONLY in .env.
// ------------------------------------------------------------------
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env'), quiet: true });

const environments = {
  us13: {
    name: 'US13',
    baseUrl: 'https://us13.hrmnest.com',
    isProduction: false,
  },
  us3: {
    name: 'US3',
    baseUrl: 'https://us3-test.hrmnest.com',
    isProduction: false,
  },
  production: {
    name: 'Production',
    baseUrl: process.env.PROD_BASE_URL || 'https://hrmnest.com',
    isProduction: true,
  },
};

const envKey = (process.env.ENV || 'us13').toLowerCase();
const current = environments[envKey];
if (!current) {
  throw new Error(`Unknown ENV "${envKey}". Use us13, us3 or production.`);
}

// Production safety: the run must be confirmed explicitly.
if (current.isProduction && process.env.CONFIRM_PRODUCTION !== 'YES') {
  throw new Error('Production run blocked: Production starts only from the dashboard, by the tester, with the run code.');
}
if (current.isProduction && !current.baseUrl) {
  throw new Error('Production URL is not set (PROD_BASE_URL in .env).');
}

/** Reads a value from .env, e.g. account('ADMIN', 'USER') → US13_ADMIN_USER.
 *  With several browsers, each browser borrows its own login of the role (US13_ADMIN_2_USER …) — utils/loginPool.js. */
function account(role, field) {
  const { loginIndex } = require('../utils/loginPool');
  const prefix = envKey.toUpperCase();
  const i = loginIndex(prefix, role);
  const key = i === 0 ? `${prefix}_${role}_${field}` : `${prefix}_${role}_${i + 1}_${field}`;
  const value = process.env[key];
  if (!value) throw new Error(`Missing ${key} in .env`);
  return value;
}

/** True when .env holds both username and password for this role on the current server. */
function hasAccount(role) {
  const prefix = `${envKey.toUpperCase()}_${role}_`;
  return !!(process.env[prefix + 'USER'] && process.env[prefix + 'PASSWORD']);
}

/** Non-secret facts about the Employee login (name, branch, designation, department), from .env
 *  e.g. US13_EMPLOYEE_NAME. Empty string when not set. */
function employeeFact(field) {
  // The run's own Employee login decides (2-Dec-2026): when it is the tester's saved login, the facts in this
  // laptop's .env (e.g. "Neeraja ann") belong to another person and are never used — the name comes from the login,
  // the ID / branch from the tester's test data ("Run-as employee ID" / "Run-as employee branch").
  let logins = []; try { logins = JSON.parse(process.env.TESTLAB_LOGINS || '[]'); } catch { logins = []; }
  const emp = logins.find((l) => /^employee$/i.test(String(l.role || '').trim()));
  if (emp && emp.source === 'saved login') {
    let data = {}; try { data = JSON.parse(process.env.TESTLAB_TEST_DATA || '{}'); } catch { data = {}; }
    if (field === 'NAME') return emp.name || data['run-as employee name'] || '';
    return data[`run-as employee ${String(field).toLowerCase()}`] || '';
  }
  return process.env[`${envKey.toUpperCase()}_EMPLOYEE_${field}`] || '';
}

module.exports = {
  envKey,
  env: current,
  hasAccount,
  employeeFact,
  accounts: {
    admin: { get username() { return account('ADMIN', 'USER'); }, get password() { return account('ADMIN', 'PASSWORD'); } },
    employee: { get username() { return account('EMPLOYEE', 'USER'); }, get password() { return account('EMPLOYEE', 'PASSWORD'); } },
    // Admin of our own clean QA organisation, used by modules that create data
    qaAdmin: { get username() { return account('QAADMIN', 'USER'); }, get password() { return account('QAADMIN', 'PASSWORD'); } },
  },
};
