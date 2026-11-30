// ------------------------------------------------------------------
// Testers and their own HRMNest logins (open access mode).
// A tester = a name in Test Lab. Each tester adds the HRMNest username and
// password they use on US13 / US3 / Production. Test Lab signs in once to
// check it and reads the HRMNest role, which then decides the tester's
// permissions here. Passwords are stored encrypted and never sent back.
// ------------------------------------------------------------------
const crypto = require('crypto');
const { route, sendJson, HttpError } = require('../http');
const { all, get, run } = require('../db');
const { audit, can } = require('../auth');
const { encrypt } = require('../secrets');
const { checkHrmLogin } = require('../hrmCheck');

const ENVS = ['US13', 'US3', 'PRODUCTION'];

route('GET', '/api/testers', null, ({ res }) => {
  const testers = all("SELECT id, name, email FROM users WHERE status = 'active' ORDER BY name");
  for (const t of testers) {
    t.accounts = all(`SELECT id, environment, username, hrm_role, tenant, check_status, check_message, checked_at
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
  if (env === 'PRODUCTION') {
    require('dotenv').config({ path: require('path').resolve(__dirname, '../../.env'), override: true, quiet: true });
    if (!process.env.PROD_RUN_CODE || body.runCode !== process.env.PROD_RUN_CODE) throw new HttpError(403, 'Production logins can only be checked with the Production run code.');
  }
  const result = await checkHrmLogin(env, username, password);
  audit(user, 'hrm-account.check', 'user', testerId, { environment: env, username, ok: result.ok, role: result.role, message: result.message });
  if (!result.ok) throw new HttpError(400, /Nothing was saved\.$/.test(result.message) ? result.message : `${result.message} Nothing was saved.`);
  // Make every HRMNest role of this organisation known in Test Lab (new ones start with Employee permissions)
  const { ensureRole } = require('../auth');
  for (const name of [...(result.allRoles || []), ...(result.roles || [])]) ensureRole(name);
  run(`INSERT INTO hrm_accounts (user_id, environment, username, password_enc, hrm_role, tenant, display_name, check_status, check_message, checked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'ok', ?, datetime('now'))
       ON CONFLICT(user_id, environment, username) DO UPDATE SET password_enc = excluded.password_enc, hrm_role = excluded.hrm_role,
         tenant = excluded.tenant, display_name = excluded.display_name, check_status = 'ok', check_message = excluded.check_message, checked_at = excluded.checked_at`,
    testerId, env, username, encrypt(password), result.role, result.tenant || '', result.name || '', result.message);
  sendJson(res, 200, { ok: true, role: result.role, tenant: result.tenant, message: result.message });
});

// ---------- known test accounts (tester's request, 30-Nov-2026) ----------
// A local list of the test accounts the team knows, per server: USERNAMES ONLY, never a password.
// My HRMNest logins shows the ones a tester has not saved yet, with "Add" filling in the server and
// username, so the tester types only the password. The list lives next to the database
// (data/known-accounts.json, never in git: the repository is public); a database copy keeps its own.
const fs = require('fs');
const path = require('path');
const KNOWN_FILE = path.join(path.dirname(process.env.TESTLAB_DB || path.resolve(__dirname, '../../data/testlab.db')), 'known-accounts.json');
const SECRET_KEY = /pass|pwd|secret|token|otp/i;

function readKnown() {
  let list = [];
  try { list = JSON.parse(fs.readFileSync(KNOWN_FILE, 'utf8')); } catch { return []; }
  // usernames only: an entry that carries anything password-like is ignored (and never sent to the page)
  return (Array.isArray(list) ? list : []).filter((a) => a && !Object.keys(a).some((k) => SECRET_KEY.test(k)))
    .map((a) => ({ environment: String(a.environment || '').toUpperCase(), username: String(a.username || '').trim(), name: String(a.name || '').trim(),
      organisation: String(a.organisation || '').trim(), note: String(a.note || '').trim() }))
    .filter((a) => ENVS.includes(a.environment) && /^\S+@\S+\.\S+$/.test(a.username));
}
function writeKnown(list) {
  fs.mkdirSync(path.dirname(KNOWN_FILE), { recursive: true });
  fs.writeFileSync(KNOWN_FILE, JSON.stringify(list, null, 2));
}
const sameAcc = (a, b) => a.environment === b.environment && a.username.toLowerCase() === b.username.toLowerCase();

/** Known test accounts this tester has not saved yet: the local list, plus usernames other testers saved. */
route('GET', '/api/known-accounts', 'signed-in', ({ res, user }) => {
  const mine = all('SELECT environment, username FROM hrm_accounts WHERE user_id = ?', user.id);
  const others = all(`SELECT a.environment, a.username, a.display_name AS name, a.tenant AS organisation, u.name AS tester
                      FROM hrm_accounts a JOIN users u ON u.id = a.user_id WHERE a.user_id <> ? AND a.check_status = 'ok'`, user.id)
    .map((a) => ({ ...a, note: `saved by ${a.tester}` }));
  const out = [];
  for (const a of [...readKnown(), ...others]) {
    if (mine.some((m) => sameAcc(m, a)) || out.some((o) => sameAcc(o, a))) continue;
    out.push({ environment: a.environment, username: a.username, name: a.name || '', organisation: a.organisation || '', note: a.note || '' });
  }
  sendJson(res, 200, { accounts: out, saved: mine.length });
});

/** Adds a username to the known list (no password: that is typed only when the login is saved). */
route('POST', '/api/known-accounts', 'signed-in', ({ res, body, user }) => {
  if (Object.keys(body || {}).some((k) => SECRET_KEY.test(k))) throw new HttpError(400, 'The list holds usernames only — never a password.');
  const a = { environment: String(body.environment || '').toUpperCase(), username: String(body.username || '').trim(), name: String(body.name || '').trim(),
    organisation: String(body.organisation || '').trim() };
  if (!ENVS.includes(a.environment)) throw new HttpError(400, 'Choose US13, US3 or Production.');
  if (!/^\S+@\S+\.\S+$/.test(a.username)) throw new HttpError(400, 'Enter the HRMNest username (e-mail).');
  const list = readKnown();
  if (!list.some((x) => sameAcc(x, a))) { list.push(a); writeKnown(list); }
  audit(user, 'known-account.add', 'user', user.id, { environment: a.environment, username: a.username });
  sendJson(res, 200, { ok: true });
});

/** Removes a username from the known list (e.g. an account that no longer exists). */
route('DELETE', '/api/known-accounts', 'signed-in', ({ res, query, user }) => {
  const a = { environment: String(query.environment || '').toUpperCase(), username: String(query.username || '').trim() };
  const list = readKnown();
  const kept = list.filter((x) => !sameAcc(x, a));
  if (kept.length === list.length) throw new HttpError(404, 'That account is not in the known list (one saved by another tester stays listed).');
  writeKnown(kept);
  audit(user, 'known-account.remove', 'user', user.id, a);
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
