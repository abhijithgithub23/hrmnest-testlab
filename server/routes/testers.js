// ------------------------------------------------------------------
// Testers and their own HRMNest logins (open access mode).
// A tester = a name in Test Lab. Each tester adds the HRMNest username and
// password they use on US13 / US3 / Production. Test Lab signs in once to
// check it and reads the HRMNest role, which then decides the tester's
// permissions here. Passwords are stored encrypted and never sent back.
//
// Each login can also be marked with the test account it plays in automated
// runs ("Used in runs as": Admin, Employee, Reporting Manager, HR, second
// organisation …, see config/accountRoles.js). One login per account and server.
// ------------------------------------------------------------------
const crypto = require('crypto');
const { route, sendJson, HttpError } = require('../http');
const { all, get, run } = require('../db');
const { audit, can } = require('../auth');
const { encrypt } = require('../secrets');
const { checkHrmLogin } = require('../hrmCheck');
const { roleByKey } = require('../../config/accountRoles');

const ENVS = ['US13', 'US3', 'PRODUCTION'];

/** The test account a request asks for: '' (none) or a key from config/accountRoles.js. */
function testRoleFrom(body) {
  const key = String(body.test_role || '').trim();
  if (key && !roleByKey(key)) throw new HttpError(400, 'Unknown test account.');
  return key;
}

/** Only one of a tester's logins plays each account on a server: free the account on the others. */
function freeTestRole(testerId, env, key, exceptAccountId) {
  if (key) run("UPDATE hrm_accounts SET test_role = '' WHERE user_id = ? AND environment = ? AND test_role = ? AND id <> ?", testerId, env, key, exceptAccountId || 0);
}

route('GET', '/api/testers', null, ({ res }) => {
  const testers = all("SELECT id, name, email FROM users WHERE status = 'active' ORDER BY name");
  for (const t of testers) {
    t.accounts = all(`SELECT id, environment, username, hrm_role, tenant, test_role, check_status, check_message, checked_at
                      FROM hrm_accounts WHERE user_id = ? ORDER BY environment, username`, t.id);
  }
  sendJson(res, 200, testers);
});

route('POST', '/api/testers', null, ({ res, body }) => {
  const name = String(body.name || '').trim();
  const email = String(body.email || '').trim();
  if (name.length < 2) throw new HttpError(400, 'Please enter your name.');
  if (email && !/^\S+@\S+\.\S+$/.test(email)) throw new HttpError(400, 'That e-mail does not look right.');
  if (get('SELECT 1 FROM users WHERE name = ? COLLATE NOCASE', name)) throw new HttpError(409, 'A tester with this name already exists — pick it from the list.');
  const employee = get("SELECT id FROM roles WHERE name = 'Employee'").id;
  const username = (email ? email.split('@')[0] : name.toLowerCase().replace(/[^a-z0-9]+/g, '.')) + '.' + crypto.randomBytes(2).toString('hex');
  const info = run('INSERT INTO users (name, email, username, password_hash, role_id) VALUES (?, ?, ?, ?, ?)',
    name, email || `${username}@testlab.local`, username, 'open-access (no Test Lab password)', employee);
  audit({ id: info.lastInsertRowid, name }, 'tester.create', 'user', info.lastInsertRowid);
  sendJson(res, 200, { id: info.lastInsertRowid });
});

/** Adds (or replaces) one HRMNest login after a single real sign-in check. */
route('POST', '/api/testers/:id/accounts', 'signed-in', async ({ res, params, body, user }) => {
  const testerId = Number(params.id);
  if (user.id !== testerId && !can(user, 'users.manage')) throw new HttpError(403, 'You can only add your own HRMNest logins.');
  const env = String(body.environment || '').toUpperCase();
  const username = String(body.username || '').trim();
  const password = String(body.password || '');
  if (!ENVS.includes(env)) throw new HttpError(400, 'Choose US13, US3 or Production.');
  if (!username || !password) throw new HttpError(400, 'Enter the HRMNest username and password.');
  const testRole = testRoleFrom(body);
  if (env === 'PRODUCTION') {
    require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env'), override: true, quiet: true });
    if (!process.env.PROD_RUN_CODE || body.runCode !== process.env.PROD_RUN_CODE) throw new HttpError(403, 'Production logins can only be checked with the Production run code.');
  }
  const result = await checkHrmLogin(env, username, password);
  audit(user, 'hrm-account.check', 'user', testerId, { environment: env, username, ok: result.ok, role: result.role, message: result.message });
  if (!result.ok) throw new HttpError(400, result.message + ' Nothing was saved.');
  // Make every HRMNest role of this organisation known in Test Lab (new ones start with Employee permissions)
  const { ensureRole } = require('../auth');
  for (const name of [...(result.allRoles || []), ...(result.roles || [])]) ensureRole(name);
  run(`INSERT INTO hrm_accounts (user_id, environment, username, password_enc, hrm_role, tenant, display_name, test_role, check_status, check_message, checked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ok', ?, datetime('now'))
       ON CONFLICT(user_id, environment, username) DO UPDATE SET password_enc = excluded.password_enc, hrm_role = excluded.hrm_role,
         tenant = excluded.tenant, display_name = excluded.display_name, check_status = 'ok', check_message = excluded.check_message, checked_at = excluded.checked_at,
         test_role = COALESCE(NULLIF(excluded.test_role, ''), hrm_accounts.test_role)`,
    testerId, env, username, encrypt(password), result.role, result.tenant || '', result.name || '', testRole, result.message);
  const saved = get('SELECT id FROM hrm_accounts WHERE user_id = ? AND environment = ? AND username = ?', testerId, env, username);
  freeTestRole(testerId, env, testRole, saved.id);
  sendJson(res, 200, { ok: true, role: result.role, tenant: result.tenant, message: result.message });
});

/** Changes which test account a saved login plays in runs (no password needed). */
route('PUT', '/api/testers/:id/accounts/:accountId', 'signed-in', ({ res, params, body, user }) => {
  const acc = get('SELECT * FROM hrm_accounts WHERE id = ? AND user_id = ?', params.accountId, params.id);
  if (!acc) throw new HttpError(404, 'Login not found.');
  if (user.id !== acc.user_id && !can(user, 'users.manage')) throw new HttpError(403, 'You can only change your own HRMNest logins.');
  const testRole = testRoleFrom(body);
  run('UPDATE hrm_accounts SET test_role = ? WHERE id = ?', testRole, acc.id);
  freeTestRole(acc.user_id, acc.environment, testRole, acc.id);
  audit(user, 'hrm-account.test-role', 'user', acc.user_id, { environment: acc.environment, username: acc.username, test_role: testRole || '(none)' });
  sendJson(res, 200, { ok: true });
});

route('DELETE', '/api/testers/:id/accounts/:accountId', 'signed-in', ({ res, params, user }) => {
  const acc = get('SELECT * FROM hrm_accounts WHERE id = ? AND user_id = ?', params.accountId, params.id);
  if (!acc) throw new HttpError(404, 'Login not found.');
  if (user.id !== acc.user_id && !can(user, 'users.manage')) throw new HttpError(403, 'You can only remove your own HRMNest logins.');
  run('DELETE FROM hrm_accounts WHERE id = ?', acc.id);
  audit(user, 'hrm-account.remove', 'user', acc.user_id, { environment: acc.environment, username: acc.username });
  sendJson(res, 200, { ok: true });
});

module.exports = { ENVS };
