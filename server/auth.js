// ------------------------------------------------------------------
// Sign-in, sessions, permissions and the audit log.
// Passwords: scrypt with a random salt (never stored in plain text).
// Sessions: random token in an HttpOnly cookie; only its hash is stored.
// ------------------------------------------------------------------
const crypto = require('crypto');
const { all, get, run } = require('./db');

const SESSION_HOURS = 12;

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const key = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${key}`;
}

function checkPassword(password, stored) {
  const [, salt, key] = String(stored).split('$');
  if (!salt || !key) return false;
  const test = crypto.scryptSync(password, salt, 64);
  return crypto.timingSafeEqual(test, Buffer.from(key, 'hex'));
}

/** Basic password rule for tester accounts. */
function passwordProblem(password) {
  if (!password || password.length < 8) return 'Password must have at least 8 characters.';
  if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) return 'Password must contain letters and numbers.';
  return null;
}

const sha = (text) => crypto.createHash('sha256').update(text).digest('hex');

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_HOURS * 3600_000).toISOString();
  run('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', sha(token), userId, expires);
  run("UPDATE users SET last_login = datetime('now') WHERE id = ?", userId);
  return { token, expires };
}

function endSession(token) { if (token) run('DELETE FROM sessions WHERE token_hash = ?', sha(token)); }

/** Returns the signed-in user with role and permission list, or null. */
function userFromToken(token) {
  if (!token) return null;
  const row = get(`SELECT u.id, u.name, u.email, u.username, u.status, u.role_id, r.name AS role, s.expires_at
                   FROM sessions s JOIN users u ON u.id = s.user_id JOIN roles r ON r.id = u.role_id
                   WHERE s.token_hash = ?`, sha(token));
  if (!row || row.status !== 'active' || new Date(row.expires_at) < new Date()) return null;
  const permissions = ['Admin', 'Owner'].includes(row.role)
    ? ['*']
    : all('SELECT permission FROM role_permissions WHERE role_id = ?', row.role_id).map((p) => p.permission);
  return { ...row, permissions };
}

/**
 * Returns the Test Lab role with this HRMNest role name. A role that HRMNest has
 * but Test Lab does not yet know (e.g. "Reporting Manager") is created with the
 * Employee permissions, so an Admin can adjust it on the Roles screen.
 */
function ensureRole(name) {
  const existing = get('SELECT id, name FROM roles WHERE name = ? COLLATE NOCASE', name);
  if (existing) return existing;
  const id = run('INSERT INTO roles (name, description) VALUES (?, ?)', name, 'Created from an HRMNest role — permissions start as Employee').lastInsertRowid;
  const employee = get("SELECT id FROM roles WHERE name = 'Employee'");
  all('SELECT permission FROM role_permissions WHERE role_id = ?', employee.id).forEach((p) => run('INSERT INTO role_permissions (role_id, permission) VALUES (?, ?)', id, p.permission));
  return { id, name };
}

/**
 * Open access (no Test Lab sign-in): the tester picked in the page is sent in a header.
 * Their permissions = their HRMNest role on the chosen environment
 * (a checked HRMNest Admin account → Admin; otherwise → Employee).
 * Without a picked tester: a read-only guest.
 */
function userFromTester(testerId, environment) {
  const env = String(environment || 'US13').toUpperCase();
  const t = testerId ? get("SELECT id, name, email, username, status FROM users WHERE id = ? AND status = 'active'", Number(testerId)) : null;
  if (!t) {
    return { id: null, name: 'Guest', role: 'Guest', hrmRole: null, environment: env, permissions: ['dashboard.view', 'cases.view', 'bugs.view', 'reports.view'] };
  }
  // Roles and permissions switched off (tester's choice, 27-Nov-2026): every picked tester can do everything
  if (get("SELECT value FROM settings WHERE key = 'permissions.enabled'")?.value !== 'on') {
    return { ...t, role: 'Tester', role_id: null, hrmRole: null, environment: env, permissions: ['*'], permissionsOff: true };
  }
  // All HRMNest roles this tester holds on this environment (e.g. "Admin, Owner, Employee")
  const hrmRoles = [...new Set(all("SELECT hrm_role FROM hrm_accounts WHERE user_id = ? AND environment = ? AND check_status = 'ok'", t.id, env)
    .flatMap((r) => String(r.hrm_role || '').split(',').map((s) => s.trim()).filter(Boolean)))];
  const names = hrmRoles.length ? hrmRoles : ['Employee'];
  const roleRows = names.map((n) => ensureRole(n));
  const full = roleRows.some((r) => ['Admin', 'Owner'].includes(r.name));
  const permissions = full ? ['*'] : [...new Set(roleRows.flatMap((r) => all('SELECT permission FROM role_permissions WHERE role_id = ?', r.id).map((p) => p.permission)))];
  return { ...t, role: names.join(', '), role_id: roleRows[0].id, hrmRole: hrmRoles.join(', ') || null, environment: env, permissions };
}

function can(user, permission) {
  return !!user && (user.permissions.includes('*') || user.permissions.includes(permission));
}

/** Records an important change. details is stored as JSON text. */
function audit(user, action, objectType, objectId, details = {}) {
  run('INSERT INTO audit_log (user_id, user_name, action, object_type, object_id, details) VALUES (?, ?, ?, ?, ?, ?)',
    user?.id ?? null, user?.name ?? 'system', action, objectType, String(objectId ?? ''), JSON.stringify(details));
}

module.exports = { hashPassword, checkPassword, passwordProblem, createSession, endSession, userFromToken, userFromTester, ensureRole, can, audit };
