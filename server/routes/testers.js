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
    t.accounts = all(`SELECT id, environment, username, hrm_role, tenant, display_name, check_status, check_message, checked_at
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
  const result = await hrmCheck(env, username, password);
  audit(user, 'hrm-account.check', 'user', testerId, { environment: env, username, ok: result.ok, role: result.role, message: result.message });
  if (!result.ok) throw new HttpError(400, /Nothing was saved\.$/.test(result.message) ? result.message : `${result.message} Nothing was saved.`);
  saveAccount(testerId, env, username, password, result);
  sendJson(res, 200, { ok: true, role: result.role, tenant: result.tenant, message: result.message });
});

/** The sign-in check (npm run validate replaces it with a made-up one: it never signs in to HRMNest). */
function hrmCheck(env, username, password) {
  if (process.env.TESTLAB_FAKE_HRM_CHECK && process.env.TESTLAB_DB) {
    return Promise.resolve(/refused/.test(username) ? { ok: false, message: 'HRMNest refused the username or password.' }
      : /down/.test(username) ? { ok: false, message: "HRMNest's login page did not load (validation) — the server is slow or down. No sign-in was tried, so nothing can lock; try again later. Nothing was saved." }
        : { ok: true, role: 'Owner, Admin', roles: ['Owner', 'Admin'], allRoles: [], tenant: 'validation', name: 'Validation', message: 'Signed in (validation check).' });
  }
  return checkHrmLogin(env, username, password);
}

/** Saves a checked login, encrypted (the password is never shown or sent back). */
function saveAccount(testerId, env, username, password, result) {
  // Make every HRMNest role of this organisation known in Test Lab (new ones start with Employee permissions)
  const { ensureRole } = require('../auth');
  for (const name of [...(result.allRoles || []), ...(result.roles || [])]) ensureRole(name);
  run(`INSERT INTO hrm_accounts (user_id, environment, username, password_enc, hrm_role, tenant, display_name, check_status, check_message, checked_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'ok', ?, datetime('now'))
       ON CONFLICT(user_id, environment, username) DO UPDATE SET password_enc = excluded.password_enc, hrm_role = excluded.hrm_role,
         tenant = excluded.tenant, display_name = excluded.display_name, check_status = 'ok', check_message = excluded.check_message, checked_at = excluded.checked_at`,
    testerId, env, username, encrypt(password), result.role, result.tenant || '', result.name || '', result.message);
}

// ---------- import the tester's logins from .env (tester's request, 30-Nov-2026) ----------
// The tester presses "Import my logins from .env". Test Lab (never Claude) reads the local .env, takes the
// login pairs runs already use — <SERVER>_<ROLE>[_2…_6]_USER with its _PASSWORD, for US13 and US3 only
// (Production stays manual, with the run code) — checks each once with HRMNest and saves it encrypted.
// One sign-in per login, never retried. When a server's login page does not load, its other logins are
// skipped (no point waiting minutes for each). Passwords never leave the server: the page sees usernames.
const { ACCOUNT_ROLES } = require('../../config/accountRoles');
const ENV_FILE = () => process.env.TESTLAB_ENV_FILE || path.resolve(__dirname, '../../.env');
const imports = new Map();       // testerId → the latest import job { status, items: [...] }

/** Login pairs in .env, by server and role (no values leave this function except to the check and the save). */
function envLoginPairs() {
  let vars = {};
  try { vars = require('dotenv').parse(fs.readFileSync(ENV_FILE())); } catch { return null; }
  const pairs = [];
  for (const env of ['US13', 'US3']) {
    for (const role of ACCOUNT_ROLES) {
      for (let i = 1; i <= 6; i++) {
        const key = i === 1 ? `${env}_${role.env}` : `${env}_${role.env}_${i}`;
        const username = String(vars[`${key}_USER`] || '').trim();
        const password = String(vars[`${key}_PASSWORD`] || '');
        if (username && password) pairs.push({ environment: env, from: key, role: role.label, username, password });
      }
    }
  }
  return pairs;
}

/**
 * Checks and saves a list of logins one by one, in the background; the page follows the job by polling.
 * pairs = [{ environment, username, password, from, role }]; notes = lines that are listed but never checked
 * (e.g. a Staafin or Production address in pasted e-mails). The job keeps usernames and results only.
 */
function startImport(user, testerId, pairs, source, notes = []) {
  if (imports.get(testerId)?.status === 'running') throw new HttpError(409, 'An import is already going — wait for it to finish.');
  // the same login twice (e.g. US3_ADMIN and US3_QAADMIN, or one e-mail pasted twice) is checked once
  const unique = pairs.filter((p, i) => pairs.findIndex((q) => q.environment === p.environment && q.username.toLowerCase() === p.username.toLowerCase()) === i);
  const saved = all('SELECT environment, username, tenant FROM hrm_accounts WHERE user_id = ?', testerId);
  const savedAs = (p) => saved.find((s) => s.environment === p.environment && s.username.toLowerCase() === p.username.toLowerCase());
  const job = { status: 'running', source, started: new Date().toISOString(),
    items: [...unique.map((p) => ({ environment: p.environment, from: p.from, role: p.role, username: p.username, organisation: savedAs(p)?.tenant || '',
      status: savedAs(p) ? 'already saved' : 'waiting', message: '' })),
    ...notes.map((n) => ({ environment: n.environment || '—', from: n.from || '', role: '', username: n.username, organisation: '', status: 'skipped', message: n.message }))] };
  imports.set(testerId, job);
  audit(user, `hrm-account.import-${source}`, 'user', testerId, { found: unique.length, toCheck: job.items.filter((x) => x.status === 'waiting').length, notChecked: notes.length });
  (async () => {
    const down = new Set();
    for (const [i, pair] of unique.entries()) {
      const item = job.items[i];
      if (item.status !== 'waiting') continue;
      if (down.has(item.environment)) { item.status = 'skipped'; item.message = `${item.environment} did not load for an earlier login — try again later.`; continue; }
      item.status = 'checking';
      let result;
      try { result = await hrmCheck(pair.environment, pair.username, pair.password); } catch (err) { result = { ok: false, message: `Check failed: ${err.message.split('\n')[0]}` }; }
      audit(user, 'hrm-account.check', 'user', testerId, { environment: pair.environment, username: pair.username, ok: result.ok, role: result.role, message: result.message, from: source });
      if (result.ok) {
        saveAccount(testerId, pair.environment, pair.username, pair.password, result);
        item.status = 'saved'; item.message = result.message; item.organisation = result.tenant || ''; item.role = result.role || item.role;
      } else {
        item.status = /did not load|slow or down/.test(result.message) ? 'server down' : 'not saved';
        item.message = result.message;
        if (item.status === 'server down') down.add(item.environment);
      }
    }
    job.status = 'done'; job.finished = new Date().toISOString();
  })();
  return job;
}

route('POST', '/api/testers/:id/import-env', 'signed-in', ({ res, params, user }) => {
  const testerId = Number(params.id);
  if (user.id !== testerId) throw new HttpError(403, 'You can only import your own logins.');
  const pairs = envLoginPairs();
  if (pairs === null) throw new HttpError(400, 'No .env file was found in the Test Lab folder.');
  const job = startImport(user, testerId, pairs, 'env');
  sendJson(res, 200, { items: job.items, status: job.status });
});

// ---------- import from pasted HRMNest welcome e-mails (tester's request, 30-Nov-2026) ----------
// The tester pastes the welcome e-mails ("Dear <name>, … URL : …/app  Username : …  Password : …").
// Test Lab reads each one: the server from the URL (US13 / US3; Staafin and Production are listed, never
// checked), the username and the password, then checks and saves them like "Import from .env". The pasted
// text is only read here: it is never stored, logged or sent back (the page sees usernames and results).
const MAIL_HOSTS = [
  [/^(www\.)?us13\.hrmnest\.com$/i, 'US13'],
  [/^(www\.)?us3-test\.hrmnest\.com$/i, 'US3'],
];
function parseWelcomeMails(text) {
  const pairs = []; const notes = [];
  // one block per "URL :" line; the name is the nearest "Dear …," above it
  const lines = String(text || '').replace(/\r/g, '').split('\n').map((l) => l.trim());
  let name = '';
  for (let i = 0; i < lines.length; i++) {
    const dear = lines[i].match(/^Dear\s+(.+?),?\s*$/i);
    if (dear) { name = dear[1]; continue; }
    const url = lines[i].match(/^URL\s*:\s*(\S+)/i);
    if (!url) continue;
    let username = ''; let password = '';
    for (let j = i + 1; j < Math.min(lines.length, i + 8) && !(username && password); j++) {
      if (/^URL\s*:/i.test(lines[j]) || /^Dear\s/i.test(lines[j])) break;
      const u = lines[j].match(/^User\s*name\s*:\s*(\S+)/i); if (u) username = u[1];
      const p = lines[j].match(/^Password\s*:\s*(\S+)/i); if (p) password = p[1];
    }
    let host = ''; try { host = new URL(/^https?:/i.test(url[1]) ? url[1] : `https://${url[1]}`).hostname; } catch { /* not a URL */ }
    const env = (MAIL_HOSTS.find(([re]) => re.test(host)) || [])[1];
    const from = name ? `e-mail to ${name}` : 'e-mail';
    if (!username) { notes.push({ environment: env, username: '(no username found)', from, message: `An e-mail for ${host || 'an unknown address'} without a "Username :" line.` }); }
    else if (!env) notes.push({ environment: '—', username, from, message: /staafin/i.test(host) ? 'Staafin address — not a Test Lab server, not checked.' : /^(www\.)?hrmnest\.com$/i.test(host) ? 'Production — add it by hand, with the run code. Not checked.' : `${host || 'Unknown address'} is not US13 or US3 — not checked.` });
    else if (!password) notes.push({ environment: env, username, from, message: 'No "Password :" line found — not checked.' });
    else pairs.push({ environment: env, username, password, from, role: '' });
    name = '';
  }
  return { pairs, notes };
}

route('POST', '/api/testers/:id/import-mails', 'signed-in', ({ res, params, body, user }) => {
  const testerId = Number(params.id);
  if (user.id !== testerId) throw new HttpError(403, 'You can only import your own logins.');
  const { pairs, notes } = parseWelcomeMails(body.text);
  if (!pairs.length && !notes.length) throw new HttpError(400, 'No welcome e-mail found — paste the e-mails with their "URL :", "Username :" and "Password :" lines.');
  const job = startImport(user, testerId, pairs, 'mails', notes);
  sendJson(res, 200, { items: job.items, status: job.status });
});

/** Progress of the tester's latest import (usernames and results only — never a password). */
route('GET', '/api/testers/:id/import-env', 'signed-in', ({ res, params, user }) => {
  if (user.id !== Number(params.id)) throw new HttpError(403, 'Only your own import.');
  sendJson(res, 200, imports.get(user.id) || { status: 'none', items: [] });
});

// ---------- the organisation every run uses, per server (tester's request, 30-Nov-2026) ----------
const { currentOrg, setCurrentOrg } = require('../currentOrg');
route('GET', '/api/current-org', 'signed-in', ({ res, user }) => {
  if (!user.id) throw new HttpError(403, 'Pick your name first (Who is testing?).');
  sendJson(res, 200, Object.fromEntries(ENVS.map((e) => [e, currentOrg(user.id, e)])));
});
route('PUT', '/api/current-org', 'signed-in', ({ res, body, user }) => {
  if (!user.id) throw new HttpError(403, 'Pick your name first (Who is testing?).');
  const env = String(body.environment || '').toUpperCase();
  if (!ENVS.includes(env)) throw new HttpError(400, 'Choose US13, US3 or Production.');
  const org = currentOrg(user.id, env);
  const tenant = String(body.tenant ?? '');
  if (!org.options.includes(tenant)) throw new HttpError(400, `None of your saved ${env} logins is in organisation "${tenant}". Save a login of it first.`);
  setCurrentOrg(user.id, env, tenant);
  audit(user, 'org.current', 'user', user.id, { environment: env, tenant });
  sendJson(res, 200, currentOrg(user.id, env));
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
