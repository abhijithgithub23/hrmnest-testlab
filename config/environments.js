// ------------------------------------------------------------------
// Central environment settings.
// The environment is chosen at run time with ENV=us13 | us3 | production
// (default: us13). URLs live here; usernames and passwords live ONLY in .env
// or, for runs started from the dashboard, in the tester's saved logins.
// ------------------------------------------------------------------
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env'), quiet: true });
const { ACCOUNT_ROLES } = require('./accountRoles');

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

// The application's own address. Pages can be opened relative to it, e.g. page.goto('dashboard');
// addresses that start with "/" (page.goto('/app/')) work as before.
current.appUrl = `${current.baseUrl.replace(/\/$/, '')}/app/`;

/** Reads a value from .env, e.g. account('ADMIN', 'USER') → US13_ADMIN_USER */
function account(role, field) {
  const key = `${envKey.toUpperCase()}_${role}_${field}`;
  const value = process.env[key];
  if (!value) throw new Error(`Missing ${key} in .env`);
  return value;
}

/** True when .env holds both username and password for this role on the current server, e.g. hasAccount('EMPLOYEE'). */
function hasAccount(role) {
  const prefix = `${envKey.toUpperCase()}_${role}_`;
  return !!(process.env[prefix + 'USER'] && process.env[prefix + 'PASSWORD']);
}

// One entry per test account (config/accountRoles.js): accounts.admin, accounts.employee,
// accounts.manager, accounts.hr, accounts.org2Admin, …, accounts.qaAdmin (Admin of our own
// clean QA organisation, used by the modules that create data).
// The values are read only when a test asks for them, so a missing login fails only that test.
const accounts = {};
for (const role of ACCOUNT_ROLES) {
  accounts[role.key] = {
    get username() { return account(role.env, 'USER'); },
    get password() { return account(role.env, 'PASSWORD'); },
  };
}

/**
 * True when tests may create, edit and delete their own "PW …" records in this organisation.
 * The approved organisations are "ENV/organisation" pairs, e.g. "US13/firescue, US13/max"
 * (dashboard: Settings → Writes approved; it is passed to runs as WRITES_APPROVED, and can
 * be set in .env for command-line runs). Production never allows writes.
 */
function writesApprovedFor(tenant) {
  if (current.isProduction || !tenant) return false;
  const wanted = `${current.name}/${tenant}`.toLowerCase();
  return String(process.env.WRITES_APPROVED || '').split(',').map((entry) => entry.trim().toLowerCase()).includes(wanted);
}

module.exports = { envKey, env: current, hasAccount, accounts, writesApprovedFor };
