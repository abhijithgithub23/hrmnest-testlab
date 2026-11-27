// ------------------------------------------------------------------
// Automated runs (the original Test Lab feature): list automated cases,
// start a REAL headed Playwright run, stream the log, list report folders.
// Every finished run is also stored as execution history in the database.
//
// Added with the HRMNest Sanity merge (27-Nov-2026):
//  - the automated cases are read from Playwright's own test list, so tests made in a
//    loop and tests that check several cases ('SAN-MST-005 E2E-01-04 …') are found;
//  - only Active cases run, unless the tester asks for a verification run;
//  - "Run as" covers every test account (config/accountRoles.js), not only Admin and Employee;
//  - tests that create, edit or delete records (@writes) run only in organisations approved
//    for writes (Settings → Writes approved).
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { route, sendJson, sendFile, HttpError } = require('../http');
const { all, get, run, setting } = require('../db');
const { can, audit } = require('../auth');
const { STATE_LABELS } = require('../workflow');
const { ACCOUNT_ROLES, roleByKey, roleFromNeedsTag } = require('../../config/accountRoles');
const { caseIdsInTitle, nameWithoutIds, suiteForId } = require('../../utils/caseIds');

const ROOT = path.resolve(__dirname, '../..');
const TESTS_DIR = path.join(ROOT, 'tests');
const REPORTS_DIR = path.join(ROOT, 'reports');
const PLAYWRIGHT_CLI = path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js');
const ENVIRONMENTS = [{ key: 'us13', name: 'US13' }, { key: 'us3', name: 'US3' }, { key: 'production', name: 'Production', needsConfirmation: true }];
const PHASES = [{ key: 'smoke', name: 'Smoke' }, { key: 'sanity', name: 'Sanity' }, { key: 'regression', name: 'Regression' }, { key: 'e2e', name: 'E2E' }];
// Tags that describe a test rather than name its module
const FLAG_TAGS = ['negative', 'prod-safe', 'once-per-build', 'writes'];

function listSpecFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => { const full = path.join(dir, e.name); return e.isDirectory() ? listSpecFiles(full) : e.name.endsWith('.spec.js') ? [full] : []; });
}

/** One automated test as the Runs page shows it. tags = without "@". */
function automatedCase(title, tags, file) {
  const ids = caseIdsInTitle(title);
  if (!ids.length) return null;
  const phase = PHASES.find((p) => tags.includes(p.key))?.key || (suiteForId(ids[0]) || 'Smoke').toLowerCase();
  return {
    id: ids[0], ids, name: nameWithoutIds(title), tags, phase,
    module: tags.find((t) => !PHASES.some((p) => p.key === t) && !FLAG_TAGS.includes(t) && !roleFromNeedsTag(t)) || 'other',
    prodSafe: tags.includes('prod-safe'),
    writes: tags.includes('writes'),                                   // creates, edits or deletes records
    needs: [...new Set(tags.map(roleFromNeedsTag).filter(Boolean))],   // test accounts besides the Admin
    file,
  };
}

/** Asks Playwright for its test list (handles loops, several IDs per test, tags given as options). */
function listFromPlaywright() {
  const out = spawnSync(process.execPath, [PLAYWRIGHT_CLI, 'test', '--list', '--reporter=json'],
    { cwd: ROOT, env: { ...process.env, ENV: 'us13', CONFIRM_PRODUCTION: '', FORCE_COLOR: '0' }, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: 120_000 });
  if (!out.stdout) throw new Error(`no answer (${(out.stderr || String(out.error || '')).split('\n')[0]})`);
  const report = JSON.parse(out.stdout);
  if (report.errors?.length) throw new Error(String(report.errors[0].message || report.errors[0]).split('\n')[0]);
  const cases = [];
  const walk = (suite) => {
    for (const spec of suite.specs || []) {
      const c = automatedCase(spec.title, spec.tags || [], `tests/${spec.file}`.replace(/\\/g, '/'));
      if (c) cases.push(c);
    }
    (suite.suites || []).forEach(walk);
  };
  (report.suites || []).forEach(walk);
  return cases;
}

/** The simple reader (Test Lab's first one): test('<ID> <name> @tags', …) titles in the spec files. */
function listFromTitles() {
  const cases = [];
  for (const file of listSpecFiles(TESTS_DIR)) {
    const regex = /test\(\s*'([^']+)'/g; let m;
    const text = fs.readFileSync(file, 'utf8');
    while ((m = regex.exec(text))) {
      const c = automatedCase(m[1], (m[1].match(/@[\w-]+/g) || []).map((t) => t.slice(1)), path.relative(ROOT, file).replace(/\\/g, '/'));
      if (c) cases.push(c);
    }
  }
  return cases;
}

// The list is read again only when a spec file changes.
let listCache = { key: null, cases: [] };
/** Automated cases = the tests in the spec files (tests folder) whose titles start with case IDs. */
function readAutomatedCases() {
  const key = listSpecFiles(TESTS_DIR).map((f) => `${f}:${fs.statSync(f).mtimeMs}`).join('|');
  if (listCache.key === key) return listCache.cases;
  let cases;
  try {
    cases = listFromPlaywright();
  } catch (err) {
    console.error('Reading the test list from Playwright failed, using the simple reader instead:', err.message);
    cases = listFromTitles();
  }
  listCache = { key, cases };
  return cases;
}

/** Every case ID that has an automated test. */
function automatedIdSet() {
  return new Set(readAutomatedCases().flatMap((c) => c.ids));
}

/**
 * The lifecycle state of an automated test, from its cases in the case list: 'active' when
 * all its cases are Active; otherwise the state that holds it back; 'not-in-list' when a
 * case is missing from the case list (its results cannot be saved).
 */
function stateOfTest(ids) {
  const states = ids.map((id) => get('SELECT state FROM test_cases WHERE case_id = ?', id)?.state);
  if (states.some((s) => !s)) return 'not-in-list';
  if (states.every((s) => s === 'active')) return 'active';
  return states.includes('retired') ? 'retired' : states.find((s) => s !== 'active');
}

/** Automated cases with their state and its label (for the Runs page and the suite pages). */
function automatedCasesWithState() {
  return readAutomatedCases().map((c) => {
    const state = stateOfTest(c.ids);
    return { ...c, state, stateLabel: state === 'not-in-list' ? 'Not in the case list' : STATE_LABELS[state] || state };
  });
}

/** True when tests may write in this organisation on this environment (Settings → Writes approved). */
function writesApproved(envName, tenant) {
  if (!tenant || envName === 'Production') return false;
  return setting('writes.approved').split(',').map((s) => s.trim().toLowerCase()).includes(`${envName}/${tenant}`.toLowerCase());
}

function listReports() {
  if (!fs.existsSync(REPORTS_DIR)) return [];
  return fs.readdirSync(REPORTS_DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => {
    const f = path.join(REPORTS_DIR, d.name, 'summary.json');
    let summary = null; try { summary = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; } catch { summary = null; }
    return { id: d.name, summary, hasHtml: fs.existsSync(path.join(REPORTS_DIR, d.name, 'html', 'index.html')) };
  }).sort((a, b) => (b.summary?.started || b.id).localeCompare(a.summary?.started || a.id));
}

/** Stores one finished run (summary.json) as executions + build. Safe to repeat: (run_id, case) is unique. */
function storeRunResults(runId, startedBy) {
  const f = path.join(REPORTS_DIR, runId, 'summary.json');
  if (!fs.existsSync(f)) return 0;
  let s; try { s = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return 0; }
  const env = String(s.environment || '').toUpperCase();
  let buildId = null;
  if (s.build && s.build !== 'not read') {
    run("INSERT OR IGNORE INTO builds (environment, build_number, source, release_notes) VALUES (?, ?, 'detected', 'Detected by an automated run')", env, s.build);
    buildId = get('SELECT id FROM builds WHERE environment = ? AND build_number = ?', env, s.build).id;
  }
  // Each case's result is filed under its own suite (a run may mix Smoke, Sanity, Regression, E2E)
  const phaseOf = new Map(readAutomatedCases().map((c) => [c.id, PHASES.find((p) => p.key === c.phase)?.name]));
  let stored = 0;
  for (const t of s.tests || []) {
    // A test that checks several cases gives each of them its result
    for (const caseId of t.ids?.length ? t.ids : [t.id]) {
      if (!caseId || !get('SELECT 1 FROM test_cases WHERE case_id = ?', caseId)) continue;
      const suite = get('SELECT id FROM suites WHERE kind = ?', phaseOf.get(caseId) || suiteForId(caseId) || String(s.phase || 'Smoke').split(' + ')[0]);
      // A known defect is a failure of the product (failure type "Known defect: …")
      const status = t.status === 'Passed' ? 'Pass' : t.status === 'Failed' ? 'Fail' : 'Not Run';
      const remarks = [t.failureType, t.status === 'Skipped' ? `Skipped by the test${t.skipReason ? ': ' + t.skipReason : ''}` : '', ...(t.notes || [])].filter(Boolean).join(' · ');
      const info = run(`INSERT OR IGNORE INTO executions (case_id, suite_id, build_id, environment, tester_label, status, actual_result, remarks, duration_sec, run_id, source, created_at)
                        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'automation', ?)`, caseId, suite?.id || null, buildId, env, `Automation${startedBy ? ' (started by ' + startedBy + ')' : ''}`, status,
        t.actual || '', remarks, t.durationSec, runId, (s.finished || s.started || new Date().toISOString()).replace('T', ' ').slice(0, 19));
      stored += info.changes;
    }
  }
  return stored;
}

// Several runs can go at the same time — one per environment (e.g. Smoke on US13
// while Regression runs on US3). Each opens its own Chromium window.
const runs = new Map();           // runId → run
const activeOn = (env) => [...runs.values()].find((r) => r.env === env && r.status === 'running');

route('GET', '/api/options', 'signed-in', ({ res }) => {
  const lastBuild = {};
  for (const r of listReports()) { const e = r.summary?.environment?.toLowerCase(); if (e && !lastBuild[e] && r.summary.build && r.summary.build !== 'not read') lastBuild[e] = { build: r.summary.build, when: r.summary.finished }; }
  const environments = ENVIRONMENTS.map((e) => ({ ...e, lastBuild: lastBuild[e.key] || null, ready: true }));
  sendJson(res, 200, { environments, phases: PHASES, cases: automatedCasesWithState(), accountRoles: ACCOUNT_ROLES, writesApproved: setting('writes.approved') });
});

/**
 * The tester's saved HRMNest logins for one environment, as the .env names a run reads
 * (US13_ADMIN_USER / US13_ADMIN_PASSWORD, US13_MANAGER_USER, …), plus which login plays each account.
 * choice.runAs = { admin: <login id>, manager: <login id>, … } picked under "Run as"
 * ('' = "not used"; older pages send adminAccountId / employeeAccountId). When an account is not picked:
 * the login marked "Used in runs as" that account; for Admin and Employee also the first
 * Admin/Owner login and the first other login, as before.
 * Only the tester's OWN saved logins can be used.
 */
function testerLoginsFor(user, envKey, choice = {}) {
  const vars = {}; const logins = {};
  if (!user.id) return { vars, logins };
  const { decrypt } = require('../secrets');
  const prefix = envKey === 'production' ? 'PRODUCTION' : envKey.toUpperCase();
  const accs = all("SELECT * FROM hrm_accounts WHERE user_id = ? AND environment = ? AND check_status = 'ok'", user.id, prefix);
  const isAdmin = (a) => /\b(Admin|Owner)\b/.test(a.hrm_role);
  const free = (a, key) => !a.test_role || a.test_role === key;   // not reserved for another account
  const picked = { ...(choice.runAs || {}) };
  if (choice.adminAccountId && !picked.admin) picked.admin = choice.adminAccountId;
  if (choice.employeeAccountId && !picked.employee) picked.employee = choice.employeeAccountId;
  for (const role of ACCOUNT_ROLES) {
    let acc = null;
    if (picked[role.key] === '' || picked[role.key] === null) continue;   // "— not used —" chosen under Run as
    if (picked[role.key]) {
      acc = accs.find((a) => a.id === Number(picked[role.key]));
      if (!acc) throw new HttpError(400, `The login chosen for ${role.label} is not one of your saved logins for this server — pick again in Runs.`);
    } else {
      acc = accs.find((a) => a.test_role === role.key)
        || (role.key === 'admin' ? accs.find((a) => isAdmin(a) && free(a, 'admin')) : null)
        || (role.key === 'employee' ? accs.find((a) => !isAdmin(a) && free(a, 'employee')) : null);
    }
    if (!acc) continue;
    vars[`${prefix}_${role.env}_USER`] = acc.username;
    vars[`${prefix}_${role.env}_PASSWORD`] = decrypt(acc.password_enc);
    logins[role.key] = { id: acc.id, username: acc.username, tenant: acc.tenant || '' };
  }
  return { vars, logins };
}

route('POST', '/api/run', 'runs.start', ({ res, body, user }) => {
  const environment = ENVIRONMENTS.find((e) => e.key === body.env); if (!environment) throw new HttpError(400, 'Choose an environment.');
  const busy = activeOn(body.env);
  if (busy) throw new HttpError(409, `A run is already going on ${environment.name} (${busy.label}). Wait for it, or start this one on another server.`);
  require('dotenv').config({ path: path.join(ROOT, '.env'), override: true, quiet: true });
  const { vars: testerLogins, logins } = testerLoginsFor(user, body.env, { runAs: body.runAs, adminAccountId: body.adminAccountId, employeeAccountId: body.employeeAccountId });
  if (environment.needsConfirmation) {
    if (!can(user, 'runs.production')) throw new HttpError(403, 'You do not have permission to run on Production.');
    if (!process.env.PROD_RUN_CODE || body.runCode !== process.env.PROD_RUN_CODE) throw new HttpError(403, 'Production needs the correct run code.');
    if (!testerLogins.PRODUCTION_ADMIN_USER && !(process.env.PRODUCTION_ADMIN_USER && process.env.PRODUCTION_ADMIN_PASSWORD)) throw new HttpError(400, 'Add your Production HRMNest login first (My HRMNest logins).');
  }
  // What to run: testing types (several at once, e.g. Sanity + Regression) and/or exact case IDs
  const phases = [].concat(body.phases || body.phase || []).filter((p) => PHASES.some((x) => x.key === p));
  let selected = automatedCasesWithState();
  if (phases.length) selected = selected.filter((c) => phases.includes(c.phase));
  else if (!body.caseIds?.length) throw new HttpError(400, 'Choose at least one testing type.');
  if (body.modules?.length) selected = selected.filter((c) => body.modules.includes(c.module));
  if (body.caseIds?.length) selected = selected.filter((c) => body.caseIds.includes(c.id));
  if (environment.needsConfirmation) selected = selected.filter((c) => c.prodSafe);
  if (!selected.length) throw new HttpError(400, 'No automated test cases match this selection yet.');
  // Only Active cases run; a verification run (ticked on the Runs page) also takes cases not yet approved
  const runnable = selected.filter((c) => (body.includeUnapproved ? c.state !== 'retired' : c.state === 'active'));
  if (!runnable.length) {
    throw new HttpError(400, `None of these cases is Active yet (${[...new Set(selected.map((c) => c.stateLabel))].join(', ')}). Approve them on the Approvals screen, or tick "Include cases not yet approved" for a verification run.`);
  }
  selected = runnable;

  // Tests that create, edit or delete records run only in organisations approved for writes
  const writing = selected.filter((c) => c.writes);
  if (writing.length) {
    for (const key of new Set(['admin', ...writing.flatMap((c) => c.needs)])) {
      const login = logins[key];
      if (login?.tenant && !writesApproved(environment.name, login.tenant)) {
        throw new HttpError(400, `${writing.length} chosen case(s) create, edit or delete records, but your ${roleByKey(key).label} login (${login.username}) is in organisation "${login.tenant}", which is not approved for writes on ${environment.name}. Approved: ${setting('writes.approved') || 'none'} (Settings). Pick another login under Run as, or untick those cases.`);
      }
    }
  }

  const usedPhases = [...new Set(selected.map((c) => c.phase))];
  const label = body.label || usedPhases.map((p) => PHASES.find((x) => x.key === p).name).join(' + ');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const runId = `${body.env}_${usedPhases.join('+')}_${stamp}`;
  const freshEnv = fs.existsSync(path.join(ROOT, '.env')) ? require('dotenv').parse(fs.readFileSync(path.join(ROOT, '.env'))) : {};
  const childEnv = { ...process.env, ...freshEnv, ...testerLogins, ENV: body.env, PHASE: label, MODULE: body.modules?.length ? body.modules.join(', ') : 'all',
    RUN_DIR: `reports/${runId}`, CONFIRM_PRODUCTION: environment.needsConfirmation ? 'YES' : '', WRITES_APPROVED: setting('writes.approved'), FORCE_COLOR: '0' };
  // Each ID as a whole word, so SMK-01 never also picks SMK-010
  const grep = `(?<![\\w-])(?:${selected.map((c) => c.id).join('|')})(?![\\w-])`;
  const child = spawn(process.execPath, [PLAYWRIGHT_CLI, 'test', '--grep', grep], { cwd: ROOT, env: childEnv });
  const run = { runId, env: body.env, envName: environment.name, label, runDir: `reports/${runId}`, status: 'running', started: new Date().toISOString(), log: [], selected: selected.map((c) => c.id), child, startedBy: user.name };
  runs.set(runId, run);
  const addLog = (chunk) => run.log.push(...chunk.toString().replace(/(password["'=:\s]+)[^\s"',}]+/gi, '$1***').split(/\r?\n/).filter((l) => l.trim()));
  child.stdout.on('data', addLog); child.stderr.on('data', addLog);
  child.on('close', (code) => {
    run.status = run.status === 'stopped' ? 'stopped' : code === 0 ? 'passed' : 'finished with failures';
    run.finished = new Date().toISOString();
    run.stored = storeRunResults(runId, user.name);
  });
  audit(user, 'run.start', 'run', runId, { env: body.env, label, cases: selected.length, verification: !!body.includeUnapproved,
    logins: Object.keys(logins).map((k) => roleByKey(k).label).join(', ') || '.env' });
  sendJson(res, 200, { runId, cases: run.selected, label });
});

route('POST', '/api/stop', 'runs.start', ({ res, body, user }) => {
  const run = runs.get(body.runId) || [...runs.values()].find((r) => r.status === 'running');
  if (run && run.status === 'running') { run.status = 'stopped'; run.child.kill(); audit(user, 'run.stop', 'run', run.runId); }
  sendJson(res, 200, { ok: true });
});

/** Counts finished cases from the Playwright list output ("ok 3 …", "x 4 …", "- 5 …"). */
function progressOf(run) {
  const done = run.log.filter((l) => /^\s*(ok|x|✓|✘|-)\s+\d+\s/.test(l));
  return { done: done.length, passed: done.filter((l) => /^\s*(ok|✓)/.test(l)).length, failed: done.filter((l) => /^\s*(x|✘)/.test(l)).length, total: run.selected.length,
    current: run.status === 'running' ? run.selected[done.length] || null : null };
}

/** All runs of this session (running first), with progress — for the Runs screen. */
route('GET', '/api/runs', 'signed-in', ({ res }) => {
  const list = [...runs.values()].map(({ child, log, ...r }) => {
    const sf = path.join(ROOT, r.runDir, 'summary.json');
    const summary = r.status !== 'running' && fs.existsSync(sf) ? JSON.parse(fs.readFileSync(sf, 'utf8')) : null;
    return { ...r, progress: progressOf({ ...r, log }), lastLines: log.slice(-3), summary };
  }).sort((a, b) => (a.status === 'running' ? -1 : 0) - (b.status === 'running' ? -1 : 0) || b.started.localeCompare(a.started));
  sendJson(res, 200, list);
});

// kept for older pages: status of the newest run
route('GET', '/api/status', 'signed-in', ({ res, query }) => {
  const run = query.run ? runs.get(query.run) : [...runs.values()].sort((a, b) => b.started.localeCompare(a.started))[0];
  if (!run) return sendJson(res, 200, { status: 'idle' });
  const { child, ...r } = run;
  const from = Number(query.from || 0);
  const sf = path.join(ROOT, r.runDir, 'summary.json');
  const summary = r.status !== 'running' && fs.existsSync(sf) ? JSON.parse(fs.readFileSync(sf, 'utf8')) : null;
  sendJson(res, 200, { ...r, log: r.log.slice(from), logLength: r.log.length, summary });
});
route('GET', '/api/reports', 'signed-in', ({ res }) => sendJson(res, 200, listReports()));

// report files (HTML report, screenshots, summary) — signed-in users only
route('GET', '/reports/.+', 'signed-in', ({ res, url }) => sendFile(res, REPORTS_DIR, decodeURIComponent(url.pathname.slice('/reports/'.length))));

module.exports = { readAutomatedCases, automatedIdSet, listReports, storeRunResults, writesApproved };
