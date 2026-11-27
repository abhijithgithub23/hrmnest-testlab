// ------------------------------------------------------------------
// The HRMNest test accounts an automated run can use, in one place.
//   key    name used in code, e.g. test.use({ role: 'manager' })
//   env    middle part of the .env names, e.g. US13_MANAGER_USER / US13_MANAGER_PASSWORD
//   label  what testers see under "Run as" and in "My HRMNest logins"
//
// Testers set these logins in the dashboard (My HRMNest logins → "Used in runs as").
// .env stays as a fallback for command-line runs. Passwords are never shown or logged.
//
// A test that needs an account other than the Admin carries a tag "@needs-<account>",
// e.g. @needs-manager, @needs-org2-admin. The Runs page uses it to ask for that login.
// ------------------------------------------------------------------
const ACCOUNT_ROLES = [
  { key: 'admin', env: 'ADMIN', label: 'Admin (Owner)', hint: 'The main account. Admin cases run as this login.' },
  { key: 'employee', env: 'EMPLOYEE', label: 'Employee', hint: 'Employee cases: applying for leave, checking in, …' },
  { key: 'manager', env: 'MANAGER', label: 'Reporting Manager', hint: "The Employee's supervisor, who approves their leave." },
  { key: 'hr', env: 'HR', label: 'HR', hint: 'An account that holds the HR role.' },
  { key: 'org2Admin', env: 'ORG2_ADMIN', label: 'Second organisation · Owner', hint: 'Owner of another organisation on the same server, to check that data stays separate.' },
  { key: 'org2Employee', env: 'ORG2_EMPLOYEE', label: 'Second organisation · Employee', hint: 'An employee of that second organisation.' },
  { key: 'org2Employee2', env: 'ORG2_EMPLOYEE2', label: 'Second organisation · Employee 2', hint: 'Another employee of that second organisation.' },
  { key: 'qaAdmin', env: 'QAADMIN', label: 'QA organisation · Admin', hint: 'Admin of the clean QA organisation used by the tests that create employees.' },
];

/** The account with this key, e.g. roleByKey('manager'). */
function roleByKey(key) {
  return ACCOUNT_ROLES.find((role) => role.key === key) || null;
}

/** The account a "needs-…" tag asks for: 'needs-org2-admin' → 'org2Admin'. Null for other tags. */
function roleFromNeedsTag(tag) {
  const match = /^@?needs-([a-z0-9-]+)$/.exec(tag);
  if (!match) return null;
  const key = match[1].replace(/-([a-z0-9])/g, (_, letter) => letter.toUpperCase());
  return roleByKey(key) ? key : null;
}

module.exports = { ACCOUNT_ROLES, roleByKey, roleFromNeedsTag };
