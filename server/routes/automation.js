// ------------------------------------------------------------------
// Automated runs (the original Test Lab feature, unchanged in behaviour):
// list automated cases, start a REAL headed Playwright run, stream the log,
// list report folders. Now behind sign-in and permissions, and every
// finished run is also stored as execution history in the database.
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { route, sendJson, sendFile, HttpError } = require('../http');
const { get, run } = require('../db');
const { can, audit } = require('../auth');

const ROOT = path.resolve(__dirname, '../..');
const TESTS_DIR = path.join(ROOT, 'tests');
const REPORTS_DIR = path.join(ROOT, 'reports');
const ENVIRONMENTS = [{ key: 'us13', name: 'US13' }, { key: 'us3', name: 'US3' }, { key: 'production', name: 'Production', needsConfirmation: true }];
const PHASES = [{ key: 'smoke', name: 'Smoke' }, { key: 'sanity', name: 'Sanity' }, { key: 'regression', name: 'Regression' }, { key: 'e2e', name: 'E2E' }];

function listSpecFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => { const full = path.join(dir, e.name); return e.isDirectory() ? listSpecFiles(full) : e.name.endsWith('.spec.js') ? [full] : []; });
}

/** Automated cases = test('<ID> <name> @tags', …) titles in the spec files. */
function readAutomatedCases() {
  const cases = [];
  for (const file of listSpecFiles(TESTS_DIR)) {
    const regex = /test\(\s*'([^']+)'/g; let m;
    const text = fs.readFileSync(file, 'utf8');
    while ((m = regex.exec(text))) {
      const title = m[1]; const id = (title.match(/^(SMK|SAN|REG|E2E)-[A-Z]+-\d+/) || [''])[0]; if (!id) continue;
      const tags = (title.match(/@[\w-]+/g) || []).map((t) => t.slice(1));
      cases.push({ id, name: title.replace(id, '').replace(/@[\w-]+/g, '').trim(), tags,
        phase: PHASES.find((p) => tags.includes(p.key))?.key || 'smoke',
        module: tags.find((t) => !PHASES.some((p) => p.key === t) && !['negative', 'prod-safe', 'once-per-build'].includes(t)) || 'other',
        prodSafe: tags.includes('prod-safe'), file: path.relative(ROOT, file).replace(/\\/g, '/') });
    }
  }
  return cases;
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
    if (!t.id || !get('SELECT 1 FROM test_cases WHERE case_id = ?', t.id)) continue;
    const suite = get('SELECT id FROM suites WHERE kind = ?', phaseOf.get(t.id) || String(s.phase || 'Smoke').split(' + ')[0]);
    const status = t.status === 'Passed' ? 'Pass' : t.status === 'Failed' ? 'Fail' : 'Not Run';
    const info = run(`INSERT OR IGNORE INTO executions (case_id, suite_id, build_id, environment, tester_label, status, actual_result, remarks, duration_sec, run_id, source, created_at)
                      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'automation', ?)`, t.id, suite?.id || null, buildId, env, `Automation${startedBy ? ' (started by ' + startedBy + ')' : ''}`, status,
      t.actual || '', t.failureType || (t.status === 'Skipped' ? 'Skipped by the test' : ''), t.durationSec, runId, (s.finished || s.started || new Date().toISOString()).replace('T', ' ').slice(0, 19));
    stored += info.changes;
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
  sendJson(res, 200, { environments, phases: PHASES, cases: readAutomatedCases() });
});

/**
 * The tester's saved HRMNest logins for one environment.
 * choice = { adminAccountId, employeeAccountId } picked in "Run as"; when not picked:
 * the first Admin/Owner login → Admin cases, the first other login → Employee cases.
 * Only the tester's OWN saved logins can be used.
 */
function testerLoginsFor(user, envKey, choice = {}) {
  const out = {};
  if (!user.id) return out;
  const { all: dbAll } = require('../db'); const { decrypt } = require('../secrets');
  const prefix = envKey === 'production' ? 'PRODUCTION' : envKey.toUpperCase();
  const accs = dbAll("SELECT * FROM hrm_accounts WHERE user_id = ? AND environment = ? AND check_status = 'ok'", user.id, prefix);
  const isAdmin = (a) => /\b(Admin|Owner)\b/.test(a.hrm_role);
  const pick = (id) => (id ? accs.find((a) => a.id === Number(id)) : null);
  if (choice.adminAccountId && !pick(choice.adminAccountId)) throw new HttpError(400, 'The chosen Admin login is not one of your saved logins for this server — pick again in Runs.');
  if (choice.employeeAccountId && !pick(choice.employeeAccountId)) throw new HttpError(400, 'The chosen Employee login is not one of your saved logins for this server — pick again in Runs.');
  const admin = pick(choice.adminAccountId) || accs.find(isAdmin);
  const employee = pick(choice.employeeAccountId) || accs.find((a) => !isAdmin(a));
  if (admin) { out[`${prefix}_ADMIN_USER`] = admin.username; out[`${prefix}_ADMIN_PASSWORD`] = decrypt(admin.password_enc); }
  if (employee) { out[`${prefix}_EMPLOYEE_USER`] = employee.username; out[`${prefix}_EMPLOYEE_PASSWORD`] = decrypt(employee.password_enc); }
  return out;
}

route('POST', '/api/run', 'runs.start', ({ res, body, user }) => {
  const environment = ENVIRONMENTS.find((e) => e.key === body.env); if (!environment) throw new HttpError(400, 'Choose an environment.');
  const busy = activeOn(body.env);
  if (busy) throw new HttpError(409, `A run is already going on ${environment.name} (${busy.label}). Wait for it, or start this one on another server.`);
  require('dotenv').config({ path: path.join(ROOT, '.env'), override: true, quiet: true });
  const testerLogins = testerLoginsFor(user, body.env, { adminAccountId: body.adminAccountId, employeeAccountId: body.employeeAccountId });
  if (environment.needsConfirmation) {
    if (!can(user, 'runs.production')) throw new HttpError(403, 'You do not have permission to run on Production.');
    if (!process.env.PROD_RUN_CODE || body.runCode !== process.env.PROD_RUN_CODE) throw new HttpError(403, 'Production needs the correct run code.');
    if (!testerLogins.PRODUCTION_ADMIN_USER && !(process.env.PRODUCTION_ADMIN_USER && process.env.PRODUCTION_ADMIN_PASSWORD)) throw new HttpError(400, 'Add your Production HRMNest login first (My HRMNest logins).');
  }
  // What to run: testing types (several at once, e.g. Sanity + Regression) and/or exact case IDs
  const phases = [].concat(body.phases || body.phase || []).filter((p) => PHASES.some((x) => x.key === p));
  let selected = readAutomatedCases();
  if (phases.length) selected = selected.filter((c) => phases.includes(c.phase));
  else if (!body.caseIds?.length) throw new HttpError(400, 'Choose at least one testing type.');
  if (body.modules?.length) selected = selected.filter((c) => body.modules.includes(c.module));
  if (body.caseIds?.length) selected = selected.filter((c) => body.caseIds.includes(c.id));
  if (environment.needsConfirmation) selected = selected.filter((c) => c.prodSafe);
  if (!selected.length) throw new HttpError(400, 'No automated test cases match this selection yet.');

  const usedPhases = [...new Set(selected.map((c) => c.phase))];
  const label = body.label || usedPhases.map((p) => PHASES.find((x) => x.key === p).name).join(' + ');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const runId = `${body.env}_${usedPhases.join('+')}_${stamp}`;
  const freshEnv = fs.existsSync(path.join(ROOT, '.env')) ? require('dotenv').parse(fs.readFileSync(path.join(ROOT, '.env'))) : {};
  const childEnv = { ...process.env, ...freshEnv, ...testerLogins, ENV: body.env, PHASE: label, MODULE: body.modules?.length ? body.modules.join(', ') : 'all',
    RUN_DIR: `reports/${runId}`, CONFIRM_PRODUCTION: environment.needsConfirmation ? 'YES' : '', FORCE_COLOR: '0' };
  const cli = path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js');
  const child = spawn(process.execPath, [cli, 'test', '--grep', selected.map((c) => c.id).join('|')], { cwd: ROOT, env: childEnv });
  const run = { runId, env: body.env, envName: environment.name, label, runDir: `reports/${runId}`, status: 'running', started: new Date().toISOString(), log: [], selected: selected.map((c) => c.id), child, startedBy: user.name };
  runs.set(runId, run);
  const addLog = (chunk) => run.log.push(...chunk.toString().replace(/(password["'=:\s]+)[^\s"',}]+/gi, '$1***').split(/\r?\n/).filter((l) => l.trim()));
  child.stdout.on('data', addLog); child.stderr.on('data', addLog);
  child.on('close', (code) => {
    run.status = run.status === 'stopped' ? 'stopped' : code === 0 ? 'passed' : 'finished with failures';
    run.finished = new Date().toISOString();
    run.stored = storeRunResults(runId, user.name);
  });
  audit(user, 'run.start', 'run', runId, { env: body.env, label, cases: selected.length, logins: Object.keys(testerLogins).filter((k) => k.endsWith('_USER')).map((k) => k.replace('_USER', '')).join(', ') || '.env' });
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

module.exports = { readAutomatedCases, listReports, storeRunResults };
