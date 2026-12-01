// ------------------------------------------------------------------
// Which HRMNest logins a run may use (no database, no secrets read here).
//
// Tester's rule, 1-Dec-2026: "use the tester's credentials (Run as)". When the tester has saved logins for
// the server, the run signs in with THOSE only. Every other HRMNest login of that server that .env holds
// (extra browsers' logins, Manager, HR, second organisation, QA organisation …) is blanked, so no test can sign
// in to an organisation the tester did not choose (report: US3 runs still used an old, invalid organisation
// from .env). Blank, not removed: the test process reads .env again and fills only names that are missing.
// A test whose role has no saved login is then skipped as a test-data issue.
// ------------------------------------------------------------------

/** Blanks, in childEnv, the server's login names that are not the tester's. Returns the blanked *_USER names. */
function onlyTesterLogins(childEnv, envKey, testerLogins) {
  const prefix = envKey === 'production' ? 'PRODUCTION' : String(envKey).toUpperCase();
  if (!testerLogins[`${prefix}_ADMIN_USER`] && !testerLogins[`${prefix}_EMPLOYEE_USER`]) return [];   // nothing saved: .env as before
  const login = new RegExp(`^${prefix}_[A-Z0-9_]+_(USER|PASSWORD)$`);
  const blanked = [];
  for (const k of Object.keys(childEnv)) {
    if (login.test(k) && !(k in testerLogins) && childEnv[k]) { childEnv[k] = ''; if (k.endsWith('_USER')) blanked.push(k); }
  }
  return blanked;
}

/**
 * .env's facts about the Employee login (<ENV>_EMPLOYEE_NAME, _BRANCH, _ID …) describe the .env employee. When the
 * run signs in as another employee (a saved login with another username), they are blanked in childEnv, so no
 * test uses another person's name or branch (tester, 1-Dec-2026: "the data changes when the tenant changes").
 * dotEnv: .env as read for this run; returns the blanked names.
 */
function onlyRunAsEmployeeFacts(childEnv, envKey, dotEnv, testerLogins) {
  const prefix = envKey === 'production' ? 'PRODUCTION' : String(envKey).toUpperCase();
  const chosen = String(testerLogins[`${prefix}_EMPLOYEE_USER`] || '').trim().toLowerCase();
  const fromEnv = String((dotEnv || {})[`${prefix}_EMPLOYEE_USER`] || process.env[`${prefix}_EMPLOYEE_USER`] || '').trim().toLowerCase();
  if (!chosen || chosen === fromEnv) return [];   // .env's employee (or no saved Employee login): its facts still apply
  const fact = new RegExp(`^${prefix}_EMPLOYEE_(NAME|BRANCH|DEPARTMENT|DESIGNATION|GENDER|ID|JOB_TYPE)$`);
  const blanked = [];
  for (const k of Object.keys(childEnv)) if (fact.test(k) && childEnv[k]) { childEnv[k] = ''; blanked.push(k); }
  return blanked;
}

module.exports = { onlyTesterLogins, onlyRunAsEmployeeFacts };
