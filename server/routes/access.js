// ------------------------------------------------------------------
// Sign-in, first-time setup, users, roles & permissions, settings, audit.
// ------------------------------------------------------------------
const { route, sendJson, cookies, HttpError } = require('../http');
const { all, get, run, PERMISSIONS } = require('../db');
const { hashPassword, checkPassword, passwordProblem, createSession, endSession, audit, can } = require('../auth');

const cookieFor = (token, expires) => `tl_session=${token}; HttpOnly; SameSite=Strict; Path=/; Expires=${new Date(expires).toUTCString()}`;
const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, username: u.username, role: u.role, role_id: u.role_id, status: u.status, last_login: u.last_login, created_at: u.created_at, testlab_admin: !!u.testlab_admin });

// Test Lab Admin (run speed, visible windows, parallel browsers): only a Test Lab Admin may give or take it,
// and at least one active Test Lab Admin must always remain.
function checkTestLabAdminChange(user, target, wantAdmin, wantStatus) {
  const { isTestLabAdmin } = require('../db');
  const changing = wantAdmin !== undefined && !!wantAdmin !== !!target?.testlab_admin;
  if (changing && !isTestLabAdmin(user.id)) throw new HttpError(403, 'Only a Test Lab Admin can give or remove Test Lab Admin.');
  const losesIt = target?.testlab_admin && target.status === 'active' && ((changing && !wantAdmin) || wantStatus !== 'active');
  if (losesIt && !get("SELECT COUNT(*) AS n FROM users WHERE testlab_admin = 1 AND status = 'active' AND id <> ?", target.id).n) {
    throw new HttpError(400, 'At least one active Test Lab Admin must remain.');
  }
  return changing;
}

function validateUserFields({ name, email, username }) {
  if (!name?.trim()) throw new HttpError(400, 'Name is required.');
  if (!/^\S+@\S+\.\S+$/.test(email || '')) throw new HttpError(400, 'A valid e-mail is required.');
  if (!/^[a-zA-Z0-9._-]{3,40}$/.test(username || '')) throw new HttpError(400, 'Username: 3–40 letters, numbers, dot, dash or underscore.');
}

// ---------- first-time setup: create the first Admin (only when there are no users) ----------
route('GET', '/api/setup-status', null, ({ res }) => {
  sendJson(res, 200, { needsSetup: get('SELECT COUNT(*) AS n FROM users').n === 0 });
});

route('POST', '/api/setup', null, ({ res, body }) => {
  if (get('SELECT COUNT(*) AS n FROM users').n > 0) throw new HttpError(403, 'Setup is already done.');
  validateUserFields(body);
  const problem = passwordProblem(body.password); if (problem) throw new HttpError(400, problem);
  const admin = get("SELECT id FROM roles WHERE name = 'Admin'");
  const info = run('INSERT INTO users (name, email, username, password_hash, role_id) VALUES (?, ?, ?, ?, ?)',
    body.name.trim(), body.email.trim(), body.username.trim(), hashPassword(body.password), admin.id);
  audit({ id: info.lastInsertRowid, name: body.name }, 'setup.first-admin', 'user', info.lastInsertRowid);
  const s = createSession(info.lastInsertRowid);
  sendJson(res, 200, { ok: true }, { 'Set-Cookie': cookieFor(s.token, s.expires) });
});

// ---------- sign in / out ----------
route('POST', '/api/login', null, ({ res, body }) => {
  const u = get('SELECT * FROM users WHERE username = ? OR email = ?', body.username || '', body.username || '');
  if (!u || !checkPassword(body.password || '', u.password_hash)) throw new HttpError(401, 'Wrong username or password.');
  if (u.status !== 'active') throw new HttpError(403, 'This account is deactivated. Ask an Admin.');
  const s = createSession(u.id);
  audit(u, 'login', 'user', u.id);
  sendJson(res, 200, { ok: true }, { 'Set-Cookie': cookieFor(s.token, s.expires) });
});

route('POST', '/api/logout', 'signed-in', ({ req, res }) => {
  endSession(cookies(req).tl_session);
  sendJson(res, 200, { ok: true }, { 'Set-Cookie': 'tl_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0' });
});

route('GET', '/api/me', 'signed-in', ({ res, user }) => {
  const { setting, isTestLabAdmin } = require('../db');
  sendJson(res, 200, { id: user.id, name: user.name, email: user.email, role: user.role, hrmRole: user.hrmRole ?? null, environment: user.environment ?? null, permissionsOff: !!user.permissionsOff,
    isAdmin: isTestLabAdmin(user.id),                   // Test Lab Admin: run speed + parallel browsers
    mode: setting('access.mode') === 'login' ? 'login' : 'open', permissions: user.permissions });
});

route('POST', '/api/me/password', 'signed-in', ({ res, body, user }) => {
  const u = get('SELECT password_hash FROM users WHERE id = ?', user.id);
  if (!checkPassword(body.current || '', u.password_hash)) throw new HttpError(400, 'Current password is wrong.');
  const problem = passwordProblem(body.password); if (problem) throw new HttpError(400, problem);
  run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(body.password), user.id);
  audit(user, 'password.change', 'user', user.id);
  sendJson(res, 200, { ok: true });
});

// ---------- users (Admin / users.manage) ----------
route('GET', '/api/users', 'signed-in', ({ res, user }) => {
  // everyone may see the tester list (names only) for assignment filters; full details need users.manage
  const rows = all('SELECT u.*, r.name AS role FROM users u JOIN roles r ON r.id = u.role_id ORDER BY u.name');
  sendJson(res, 200, can(user, 'users.manage') ? rows.map(publicUser) : rows.filter((u) => u.status === 'active').map((u) => ({ id: u.id, name: u.name })));
});

route('POST', '/api/users', 'users.manage', ({ res, body, user }) => {
  validateUserFields(body);
  const problem = passwordProblem(body.password); if (problem) throw new HttpError(400, problem);
  if (!get('SELECT id FROM roles WHERE id = ?', body.role_id)) throw new HttpError(400, 'Choose a role.');
  if (get('SELECT id FROM users WHERE email = ? OR username = ?', body.email, body.username)) throw new HttpError(409, 'A user with this e-mail or username already exists.');
  const makeAdmin = checkTestLabAdminChange(user, { testlab_admin: 0 }, body.testlab_admin, 'active');
  const info = run('INSERT INTO users (name, email, username, password_hash, role_id, testlab_admin) VALUES (?, ?, ?, ?, ?, ?)',
    body.name.trim(), body.email.trim(), body.username.trim(), hashPassword(body.password), body.role_id, makeAdmin ? 1 : 0);
  audit(user, 'user.create', 'user', info.lastInsertRowid, { name: body.name, email: body.email, role_id: body.role_id, testlabAdmin: makeAdmin });
  sendJson(res, 200, { id: info.lastInsertRowid });
});

route('PUT', '/api/users/:id', 'users.manage', ({ res, params, body, user }) => {
  const before = get('SELECT u.*, r.name AS role FROM users u JOIN roles r ON r.id = u.role_id WHERE u.id = ?', params.id);
  if (!before) throw new HttpError(404, 'User not found.');
  validateUserFields({ name: body.name ?? before.name, email: body.email ?? before.email, username: before.username });
  const roleId = body.role_id ?? before.role_id;
  const status = body.status ?? before.status;
  // never lock everybody out: keep at least one active Admin
  const adminRole = get("SELECT id FROM roles WHERE name = 'Admin'").id;
  if (before.role_id === adminRole && (roleId !== adminRole || status !== 'active')) {
    const otherAdmins = get("SELECT COUNT(*) AS n FROM users WHERE role_id = ? AND status = 'active' AND id <> ?", adminRole, before.id).n;
    if (!otherAdmins) throw new HttpError(400, 'At least one active Admin must remain.');
  }
  const tlChange = checkTestLabAdminChange(user, before, body.testlab_admin, status);
  const tlAdmin = tlChange ? (body.testlab_admin ? 1 : 0) : before.testlab_admin;
  run('UPDATE users SET name = ?, email = ?, role_id = ?, status = ?, testlab_admin = ? WHERE id = ?', body.name ?? before.name, body.email ?? before.email, roleId, status, tlAdmin, before.id);
  if (body.password) {
    const problem = passwordProblem(body.password); if (problem) throw new HttpError(400, problem);
    run('UPDATE users SET password_hash = ? WHERE id = ?', hashPassword(body.password), before.id);
  }
  if (status !== 'active') run('DELETE FROM sessions WHERE user_id = ?', before.id);
  audit(user, 'user.update', 'user', before.id, { before: publicUser(before), after: { name: body.name, email: body.email, role_id: roleId, status, testlabAdmin: !!tlAdmin, passwordReset: !!body.password } });
  sendJson(res, 200, { ok: true });
});

// ---------- roles and permissions ----------
route('GET', '/api/roles', 'signed-in', ({ res }) => {
  const roles = all('SELECT r.*, (SELECT COUNT(*) FROM users u WHERE u.role_id = r.id) AS users FROM roles r ORDER BY r.is_system DESC, r.name');
  for (const r of roles) r.permissions = ['Admin', 'Owner'].includes(r.name) ? PERMISSIONS.map((p) => p[0]) : all('SELECT permission FROM role_permissions WHERE role_id = ?', r.id).map((p) => p.permission);
  sendJson(res, 200, { roles, permissions: PERMISSIONS.map(([key, label]) => ({ key, label })) });
});

route('POST', '/api/roles', 'roles.manage', ({ res, body, user }) => {
  if (!body.name?.trim()) throw new HttpError(400, 'Role name is required.');
  if (get('SELECT id FROM roles WHERE name = ?', body.name.trim())) throw new HttpError(409, 'A role with this name already exists.');
  const info = run('INSERT INTO roles (name, description) VALUES (?, ?)', body.name.trim(), body.description || '');
  audit(user, 'role.create', 'role', info.lastInsertRowid, { name: body.name });
  sendJson(res, 200, { id: info.lastInsertRowid });
});

route('PUT', '/api/roles/:id/permissions', 'roles.manage', ({ res, params, body, user }) => {
  const role = get('SELECT * FROM roles WHERE id = ?', params.id);
  if (!role) throw new HttpError(404, 'Role not found.');
  if (['Admin', 'Owner'].includes(role.name)) throw new HttpError(400, `${role.name} always has every permission (as in HRMNest).`);
  const valid = new Set(PERMISSIONS.map((p) => p[0]));
  const wanted = (body.permissions || []).filter((p) => valid.has(p));
  const before = all('SELECT permission FROM role_permissions WHERE role_id = ?', role.id).map((p) => p.permission);
  run('DELETE FROM role_permissions WHERE role_id = ?', role.id);
  wanted.forEach((p) => run('INSERT INTO role_permissions (role_id, permission) VALUES (?, ?)', role.id, p));
  audit(user, 'role.permissions', 'role', role.id, { role: role.name, added: wanted.filter((p) => !before.includes(p)), removed: before.filter((p) => !wanted.includes(p)) });
  sendJson(res, 200, { ok: true });
});

route('DELETE', '/api/roles/:id', 'roles.manage', ({ res, params, user }) => {
  const role = get('SELECT * FROM roles WHERE id = ?', params.id);
  if (!role) throw new HttpError(404, 'Role not found.');
  if (role.is_system) throw new HttpError(400, 'Admin and Employee cannot be deleted.');
  if (get('SELECT COUNT(*) AS n FROM users WHERE role_id = ?', role.id).n) throw new HttpError(400, 'Move its users to another role first.');
  run('DELETE FROM roles WHERE id = ?', role.id);
  audit(user, 'role.delete', 'role', role.id, { name: role.name });
  sendJson(res, 200, { ok: true });
});

// ---------- settings and audit ----------
route('GET', '/api/settings', 'settings.manage', ({ res }) => {
  sendJson(res, 200, Object.fromEntries(all('SELECT key, value FROM settings').map((s) => [s.key, s.value])));
});

// Values some settings must have
const SETTING_RULES = {
  'network.share': (v) => (['on', 'off'].includes(v) ? null : 'Network sharing must be "on" or "off".'),
  'ado.sync.minutes': (v) => (/^\d{1,4}$/.test(v) && Number(v) <= 1440 ? null : 'Sync with ADO: a whole number of minutes from 0 (off) to 1440.'),
};

route('PUT', '/api/settings', 'settings.manage', ({ res, body, user }) => {
  const allowed = all('SELECT key FROM settings').map((s) => s.key);
  for (const [k, v] of Object.entries(body)) {
    const problem = SETTING_RULES[k]?.(String(v).trim());
    if (problem) throw new HttpError(400, problem);
  }
  for (const [k, v] of Object.entries(body)) if (allowed.includes(k)) run('UPDATE settings SET value = ? WHERE key = ?', String(v).trim(), k);
  audit(user, 'settings.update', 'settings', '', body);
  sendJson(res, 200, { ok: true });
});

/** Where Test Lab is listening right now (set by dashboard/server.js at start). */
/** Test Lab's own build (side panel) and whether newer code was committed since it started (server/buildInfo.js). */
route('GET', '/api/build-info', 'signed-in', ({ res }) => sendJson(res, 200, require('../buildInfo').buildInfo()));

route('GET', '/api/server-info', 'signed-in', ({ res }) => {
  const host = process.env.TESTLAB_BOUND_HOST || '127.0.0.1';
  sendJson(res, 200, { host, port: Number(process.env.TESTLAB_BOUND_PORT) || null, shared: !['127.0.0.1', 'localhost', '::1'].includes(host) });
});

route('GET', '/api/audit', 'audit.view', ({ res, query }) => {
  sendJson(res, 200, all('SELECT * FROM audit_log ORDER BY id DESC LIMIT ?', Math.min(Number(query.limit) || 200, 1000)));
});
