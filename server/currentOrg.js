// ------------------------------------------------------------------
// The tester's CURRENT ORGANISATION per server (tester's request, 30-Nov-2026: "the smoke still used the
// old tenant — save the current tenant and use it everywhere, including retest").
// Every run on that server (Smoke / Sanity / Regression / E2E, Try to reproduce, bug retest runs, the step
// runner) signs in only with the tester's saved logins of this organisation. When the tester's logins on a
// server are all in one organisation, that one is current without asking; with several, the tester picks.
// ------------------------------------------------------------------
const { all, get, run } = require('./db');

run(`CREATE TABLE IF NOT EXISTS tester_orgs (
  user_id INTEGER NOT NULL,
  environment TEXT NOT NULL,             -- US13 | US3 | PRODUCTION
  tenant TEXT NOT NULL,                  -- the organisation (HRMNest tenant) read when the login was checked
  set_at TEXT DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, environment))`);

/** The organisations of the tester's checked logins on a server. */
function orgsOf(userId, env) {
  return [...new Set(all("SELECT tenant FROM hrm_accounts WHERE user_id = ? AND environment = ? AND check_status = 'ok'", userId, env)
    .map((a) => a.tenant || ''))].sort();
}

/**
 * { tenant, chosen, options } for one server: tenant = the current organisation ('' when the tester must pick),
 * chosen = picked by the tester (false: the only one there is), options = organisations of their saved logins.
 */
function currentOrg(userId, env) {
  const options = orgsOf(userId, env);
  const picked = get('SELECT tenant FROM tester_orgs WHERE user_id = ? AND environment = ?', userId, env)?.tenant;
  if (picked !== undefined && options.includes(picked)) return { tenant: picked, chosen: true, options };
  if (options.length === 1) return { tenant: options[0], chosen: false, options };
  return { tenant: '', chosen: false, options, stale: picked !== undefined ? picked : undefined };
}

function setCurrentOrg(userId, env, tenant) {
  run(`INSERT INTO tester_orgs (user_id, environment, tenant) VALUES (?, ?, ?)
       ON CONFLICT(user_id, environment) DO UPDATE SET tenant = excluded.tenant, set_at = datetime('now')`, userId, env, tenant);
}

module.exports = { currentOrg, setCurrentOrg, orgsOf };
