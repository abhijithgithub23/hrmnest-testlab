// ------------------------------------------------------------------
// On-demand test data (tester, 1-Dec-2026): "create only what's missing, only when a test case needs it".
//  • POST /api/run-plan          before a run: what the selected cases may have to create in the tester's
//                                organisation (the Runs page asks before any QA employee — they are permanent)
//  • POST /api/run-data/mapping  during a run: a value the run found or created → the tester's own file,
//                                column "<server> · <organisation>" (so later cases and runs reuse it)
//  • POST /api/run-data/login    during a run: the login of a QA employee the run created (from its welcome
//                                mail) → the tester's own My HRMNest logins, encrypted
// The two run-data calls are accepted only with the key of a run that is still going (TESTLAB_RUN_TOKEN), and
// only for that run's tester, server and organisation. Passwords are never logged or returned.
// ------------------------------------------------------------------
const { route, sendJson, HttpError } = require('../http');
const { all, get } = require('../db');
const { audit } = require('../auth');
const { dataKeys } = require('../../utils/caseSteps');
const { planFor, requirementOf } = require('../../config/testDataCatalog');
const td = require('./testData');

/** What the selected written cases may create for this tester (their own mapping for the server + organisation). */
route('POST', '/api/run-plan', 'runs.start', ({ res, body, user }) => {
  const env = String(body.env || '').toLowerCase();
  const ids = [].concat(body.caseIds || []).map(String);
  const names = new Set();
  for (const id of ids) {
    const tc = get('SELECT steps FROM test_cases WHERE case_id = ?', id);
    if (tc) for (const k of dataKeys(tc.steps)) names.add(k);
  }
  if (!names.size) return sendJson(res, 200, { organisation: '', create: [], employees: [], blocked: [] });
  const { testerLoginsFor, runLoginsOf, extraLoginNames } = require('./automation');
  let logins = [];
  try { logins = runLoginsOf(user, env, testerLoginsFor(user, env, { adminAccountId: body.adminAccountId, employeeAccountId: body.employeeAccountId })); } catch { logins = []; }
  const organisation = td.organisationOf(logins);
  const plan = planFor([...names], td.testDataFor(env, user, logins, extraLoginNames(user, env, body.extraLogins)));
  sendJson(res, 200, { organisation, ...plan, employees: plan.employees.map((n) => ({ name: n, role: requirementOf(n).role || n })) });
});

function runOf(body) {
  const { runByToken } = require('./automation');
  const run = runByToken(String(body.token || ''));
  if (!run) throw new HttpError(403, 'Not a run that is going now.');
  if (!run.organisation) throw new HttpError(400, 'The run has no known organisation.');
  return run;
}

route('POST', '/api/run-data/mapping', null, ({ res, body }) => {
  const run = runOf(body);
  const name = String(body.name || '').trim();
  if (!name || name.length > 100) throw new HttpError(400, 'Give the data name.');
  const value = String(body.value ?? '').trim().slice(0, 300);
  if (!value) throw new HttpError(400, 'Give the value.');
  td.writeMapping({ id: run.userId, name: run.userName }, run.env, run.organisation, name, value, String(body.note || '').slice(0, 300));
  audit({ id: run.userId, name: run.userName }, 'test-data.found', 'run', run.runId, { name, value, organisation: run.organisation, created: !!body.created });
  sendJson(res, 200, { ok: true });
});

route('POST', '/api/run-data/login', null, ({ res, body }) => {
  const run = runOf(body);
  const username = String(body.username || '').trim();
  const password = String(body.password || '');
  if (!username || !password) throw new HttpError(400, 'Give the username and password.');
  const { saveAccount } = require('./testers');
  const prefix = run.env === 'production' ? 'PRODUCTION' : String(run.env).toUpperCase();
  saveAccount(run.userId, prefix, username, password, { role: String(body.role || 'Employee'), tenant: run.organisation, name: String(body.name || ''),
    message: `Created by run ${run.runId} (on-demand test data)` });
  audit({ id: run.userId, name: run.userName }, 'hrm-account.created-by-run', 'run', run.runId, { username, organisation: run.organisation, name: body.name || '' });
  sendJson(res, 200, { ok: true });
});

module.exports = {};
