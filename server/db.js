// ------------------------------------------------------------------
// Database: one SQLite file (data/testlab.db), using Node's built-in sqlite.
// The schema is created with "IF NOT EXISTS", so starting the app never
// deletes or changes existing data. History tables are append-only.
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = path.resolve(__dirname, '../data');
fs.mkdirSync(DATA_DIR, { recursive: true });
// TESTLAB_DB lets a validation run use a separate copy; normal use = data/testlab.db
const db = new DatabaseSync(process.env.TESTLAB_DB || path.join(DATA_DIR, 'testlab.db'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
-- ---------- people and access ----------
CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, description TEXT DEFAULT '',
  is_system INTEGER NOT NULL DEFAULT 0, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS role_permissions (
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE, permission TEXT NOT NULL,
  PRIMARY KEY (role_id, permission));
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE, password_hash TEXT NOT NULL,
  role_id INTEGER NOT NULL REFERENCES roles(id), status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT DEFAULT (datetime('now')), last_login TEXT);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT DEFAULT (datetime('now')), expires_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY, at TEXT DEFAULT (datetime('now')), user_id INTEGER, user_name TEXT,
  action TEXT NOT NULL, object_type TEXT, object_id TEXT, details TEXT);

-- ---------- builds ----------
CREATE TABLE IF NOT EXISTS builds (
  id INTEGER PRIMARY KEY, environment TEXT NOT NULL, build_number TEXT NOT NULL,
  release_date TEXT, release_notes TEXT DEFAULT '', source TEXT DEFAULT 'manual',
  created_by INTEGER, created_at TEXT DEFAULT (datetime('now')),
  UNIQUE (environment, build_number));

-- ---------- test cases and suites ----------
CREATE TABLE IF NOT EXISTS test_cases (
  id INTEGER PRIMARY KEY, case_id TEXT NOT NULL UNIQUE, module TEXT DEFAULT '', feature TEXT DEFAULT '',
  scenario TEXT NOT NULL, preconditions TEXT DEFAULT '', steps TEXT DEFAULT '', expected TEXT DEFAULT '',
  priority TEXT DEFAULT 'P1', test_type TEXT DEFAULT 'Positive', automation_ref TEXT DEFAULT '',
  source TEXT DEFAULT 'manual', created_by INTEGER, created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS test_case_versions (          -- append-only edit history
  id INTEGER PRIMARY KEY, case_id TEXT NOT NULL, snapshot TEXT NOT NULL, changed_by INTEGER,
  changed_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS suites (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, kind TEXT NOT NULL, description TEXT DEFAULT '');
CREATE TABLE IF NOT EXISTS suite_cases (                 -- one case in many suites, never copied
  suite_id INTEGER NOT NULL REFERENCES suites(id), case_id TEXT NOT NULL REFERENCES test_cases(case_id),
  reason_added TEXT DEFAULT '', added_from_bug_id INTEGER, added_by INTEGER,
  added_at TEXT DEFAULT (datetime('now')), PRIMARY KEY (suite_id, case_id));
CREATE TABLE IF NOT EXISTS assignments (
  suite_id INTEGER NOT NULL, case_id TEXT NOT NULL, tester_id INTEGER NOT NULL,
  assigned_by INTEGER, assigned_at TEXT DEFAULT (datetime('now')), PRIMARY KEY (suite_id, case_id));

-- ---------- execution history (append-only) ----------
CREATE TABLE IF NOT EXISTS executions (
  id INTEGER PRIMARY KEY, case_id TEXT NOT NULL, suite_id INTEGER, build_id INTEGER,
  environment TEXT, tester_id INTEGER, tester_label TEXT, status TEXT NOT NULL,
  actual_result TEXT DEFAULT '', remarks TEXT DEFAULT '', duration_sec REAL,
  run_id TEXT, source TEXT DEFAULT 'manual', created_at TEXT DEFAULT (datetime('now')));
CREATE UNIQUE INDEX IF NOT EXISTS ux_exec_run_case ON executions(run_id, case_id) WHERE run_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS attachments (
  id INTEGER PRIMARY KEY, owner_type TEXT NOT NULL, owner_id INTEGER NOT NULL,
  file_path TEXT NOT NULL, original_name TEXT, uploaded_by INTEGER, uploaded_at TEXT DEFAULT (datetime('now')));

-- ---------- bugs and retesting ----------
CREATE TABLE IF NOT EXISTS bugs (
  id INTEGER PRIMARY KEY, ado_id TEXT UNIQUE, title TEXT NOT NULL, description TEXT DEFAULT '',
  repro_steps TEXT DEFAULT '', module TEXT DEFAULT '', severity TEXT DEFAULT '', priority TEXT DEFAULT '',
  assigned_to TEXT DEFAULT '', ado_state TEXT DEFAULT '', found_in_build TEXT DEFAULT '',
  fixed_in_build TEXT DEFAULT '', ado_rev INTEGER DEFAULT 0, ado_changed_at TEXT,
  source TEXT DEFAULT 'manual', last_synced TEXT, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS bug_cases (
  bug_id INTEGER NOT NULL REFERENCES bugs(id), case_id TEXT NOT NULL REFERENCES test_cases(case_id),
  linked_by INTEGER, linked_at TEXT DEFAULT (datetime('now')), PRIMARY KEY (bug_id, case_id));
CREATE TABLE IF NOT EXISTS retests (                     -- append-only
  id INTEGER PRIMARY KEY, bug_id INTEGER NOT NULL REFERENCES bugs(id), case_id TEXT, build_id INTEGER,
  environment TEXT, tester_id INTEGER, result TEXT NOT NULL, actual_result TEXT DEFAULT '',
  remarks TEXT DEFAULT '', ado_rev_at_retest INTEGER DEFAULT 0, ado_state_at_retest TEXT DEFAULT '',
  ado_update TEXT DEFAULT 'none', created_at TEXT DEFAULT (datetime('now')));

-- ---------- our own findings (from the vault logs) ----------
CREATE TABLE IF NOT EXISTS findings (
  finding_id TEXT PRIMARY KEY, environment TEXT, build TEXT, module TEXT, title TEXT,
  classification TEXT, severity TEXT, status TEXT, ado_ref TEXT, found_on TEXT, source_file TEXT);

-- ---------- testers' own HRMNest accounts (password encrypted) ----------
CREATE TABLE IF NOT EXISTS hrm_accounts (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  environment TEXT NOT NULL, username TEXT NOT NULL, password_enc TEXT NOT NULL,
  hrm_role TEXT DEFAULT '', tenant TEXT DEFAULT '', display_name TEXT DEFAULT '',
  check_status TEXT DEFAULT 'not checked', check_message TEXT DEFAULT '', checked_at TEXT,
  created_at TEXT DEFAULT (datetime('now')), UNIQUE (user_id, environment, username));

-- ---------- settings and import bookkeeping ----------
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS imports (name TEXT PRIMARY KEY, done_at TEXT DEFAULT (datetime('now')), details TEXT);
`);

// ---------- permissions (fixed list; roles pick from it) ----------
const PERMISSIONS = [
  ['dashboard.view', 'See the dashboard'],
  ['cases.view', 'See test cases and suites'],
  ['cases.edit', 'Create and edit test cases'],
  ['cases.approve', 'Approve test cases and change their state (Proposed → Active, Retired …)'],
  ['suites.manage', 'Add or remove cases in suites, assign testers'],
  ['executions.record', 'Record manual execution results'],
  ['runs.start', 'Start automated runs (US13 / US3)'],
  ['runs.production', 'Start automated runs on Production (still needs the run code)'],
  ['bugs.view', 'See bugs and retest history'],
  ['bugs.import', 'Import / sync bugs (CSV or ADO)'],
  ['retest.execute', 'Record bug retest results'],
  ['ado.write', 'Push bugs to ADO and send retest results there'],
  ['builds.manage', 'Add and edit builds'],
  ['users.manage', 'Add, edit, activate and deactivate users'],
  ['roles.manage', 'Create roles and change permissions'],
  ['reports.view', 'See reports'],
  ['reports.export', 'Export reports (Excel / PDF)'],
  ['settings.manage', 'Change application settings'],
  ['audit.view', 'See the audit history'],
];
const EMPLOYEE_DEFAULT = ['dashboard.view', 'cases.view', 'executions.record', 'runs.start', 'bugs.view', 'retest.execute', 'reports.view'];

// Seed the two HRMNest-style system roles once (never overwrites later changes)
function seed() {
  const addRole = db.prepare('INSERT OR IGNORE INTO roles (name, description, is_system) VALUES (?, ?, 1)');
  addRole.run('Admin', 'Full access to everything');
  addRole.run('Employee', 'Access as permitted by the Admin');
  // The same role names as HRMNest. Admin and Owner always have full access.
  addRole.run('Owner', 'Organisation owner in HRMNest — full access');
  addRole.run('HR', 'HR in HRMNest — manages testing, builds, bugs and testers');
  const add = db.prepare('INSERT OR IGNORE INTO role_permissions (role_id, permission) VALUES (?, ?)');
  const seedPerms = (roleName, perms) => {
    const role = db.prepare('SELECT id FROM roles WHERE name = ?').get(roleName);
    if (!db.prepare('SELECT COUNT(*) AS n FROM role_permissions WHERE role_id = ?').get(role.id).n) perms.forEach((p) => add.run(role.id, p));
  };
  seedPerms('Employee', EMPLOYEE_DEFAULT);
  seedPerms('HR', [...EMPLOYEE_DEFAULT, 'cases.edit', 'cases.approve', 'suites.manage', 'bugs.import', 'builds.manage', 'users.manage', 'reports.export', 'audit.view']);
  const addSuite = db.prepare('INSERT OR IGNORE INTO suites (name, kind, description) VALUES (?, ?, ?)');
  addSuite.run('E2E', 'E2E', 'Complete business workflows across roles and modules');
  addSuite.run('Smoke', 'Smoke', 'Critical paths that must work on every build');
  addSuite.run('Sanity', 'Sanity', 'Changes and fixes in a build');
  addSuite.run('Regression', 'Regression', 'Full coverage, including cases added from bug retests');
  const setDefault = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
  setDefault.run('ado.url', 'https://ado.debugtrail.com/Netstratum/HRMNest%20Project');
  setDefault.run('ado.states.readyForRetest', 'Resolved, Ready For Test, Ready to Retest, Fixed');
  setDefault.run('ado.states.verified', 'Closed, Verified, Done');
  setDefault.run('ado.states.reopened', 'Active, Reopened, New, Ready To Work');
  setDefault.run('ado.field.module', 'System.AreaPath');
  setDefault.run('ado.field.build', 'Microsoft.VSTS.Build.FoundIn');
  // 'open' = no Test Lab sign-in; testers pick their name and their HRMNest role decides permissions.
  // 'login' = the Test Lab sign-in (kept for later).
  setDefault.run('access.mode', 'open');
  // 'off' = roles and permissions are not used for now: every tester can do everything
  // (Production still needs the run code). 'on' = permissions follow the HRMNest roles.
  setDefault.run('permissions.enabled', 'off');
  // 'off' = Test Lab opens only on this computer; 'on' = shared on the network (takes effect after a restart).
  setDefault.run('network.share', 'off');
}
seed();

/** Small helpers so route code stays short and readable. */
const all = (sql, ...params) => db.prepare(sql).all(...params);
const get = (sql, ...params) => db.prepare(sql).get(...params);
const run = (sql, ...params) => db.prepare(sql).run(...params);
function transaction(fn) {
  db.exec('BEGIN');
  try { const result = fn(); db.exec('COMMIT'); return result; } catch (err) { db.exec('ROLLBACK'); throw err; }
}
function setting(key) { return get('SELECT value FROM settings WHERE key = ?', key)?.value ?? ''; }
function settingList(key) { return setting(key).split(',').map((s) => s.trim().toLowerCase()).filter(Boolean); }

// ---------- Test Lab Admin (tester's rule, 29-Nov-2026) ----------
// Only Test Lab Admins may choose the run speed and run several browsers at once.
try { db.exec('ALTER TABLE users ADD COLUMN testlab_admin INTEGER NOT NULL DEFAULT 0'); } catch { /* already there */ }
// The first tester becomes Admin when nobody is Admin yet
if (!get('SELECT 1 FROM users WHERE testlab_admin = 1')) {
  const first = get("SELECT id FROM users WHERE status = 'active' ORDER BY id LIMIT 1");
  if (first) run('UPDATE users SET testlab_admin = 1 WHERE id = ?', first.id);
}
// ---------- Approvals: test case lifecycle (brought back from the earlier Test Lab, 30-Nov-2026) ----------
// Proposed → Awaiting approval → Approved → Active, plus Needs maintenance and Retired.
// Existing cases start as 'active', so everything that ran before still runs.
try { db.exec("ALTER TABLE test_cases ADD COLUMN state TEXT NOT NULL DEFAULT 'active'"); } catch { /* already there */ }
// The testing type chosen for a NEW case (suite ids, comma-separated). The case joins those
// suites only when it is approved (tester, 30-Nov-2026); until then it is only on Approvals.
try { db.exec("ALTER TABLE test_cases ADD COLUMN requested_suites TEXT DEFAULT ''"); } catch { /* already there */ }
// "Run by hand" (tester, 1-Dec-2026): a written case the step runner cannot do — e.g. it needs a set clock time,
// another employee, or tenant-wide changes. run_mode 'manual' = tested by hand, not pointed out as "needs details";
// manual_reason says why. '' = automatic as soon as its steps can run.
try { db.exec("ALTER TABLE test_cases ADD COLUMN run_mode TEXT DEFAULT ''"); } catch { /* already there */ }
try { db.exec("ALTER TABLE test_cases ADD COLUMN manual_reason TEXT DEFAULT ''"); } catch { /* already there */ }
// Every change of a case's state, who made it, when and why. Append-only: nothing here is ever changed or deleted.
db.exec(`CREATE TABLE IF NOT EXISTS case_state_history (
  id INTEGER PRIMARY KEY, case_id TEXT NOT NULL, from_state TEXT DEFAULT '', to_state TEXT NOT NULL,
  changed_by INTEGER, changed_by_name TEXT DEFAULT '', note TEXT DEFAULT '', source TEXT DEFAULT 'test-lab',
  created_at TEXT DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS ix_state_history_case ON case_state_history(case_id);`);

/** True when this Test Lab user is a Test Lab Admin. */
function isTestLabAdmin(userId) { return !!(userId && get('SELECT testlab_admin FROM users WHERE id = ?', userId)?.testlab_admin); }

module.exports = { db, all, get, run, transaction, setting, settingList, PERMISSIONS, EMPLOYEE_DEFAULT, isTestLabAdmin };
