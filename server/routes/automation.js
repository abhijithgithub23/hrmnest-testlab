// ------------------------------------------------------------------
// Automated runs (the original Test Lab feature, unchanged in behaviour):
// list automated cases, start a REAL headed Playwright run, stream the log,
// list report folders. Now behind sign-in and permissions, and every
// finished run is also stored as execution history in the database.
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { route, sendJson, sendFile, HttpError, safeDecode } = require('../http');
const { all, get, run, isTestLabAdmin } = require('../db');
const { STATE_LABELS } = require('../workflow');
const { can, audit } = require('../auth');
const { registerAutomatedCases, recordFailure, recordReproduce } = require('../autobug');
const { saveRunEvidence } = require('../evidence');
const { moduleName, MODULE_NAMES } = require('../modules');
const { runsOneAtATime } = require('../../config/parallel');
const { laneOf } = require('../../config/lanes');   // speed plan, Phase 2: what each test touches
const { caseLoginReader } = require('../caseLogins');   // which Run-as logins a case signs in with (3-Dec-2026)
const { readiness } = require('../../utils/caseSteps');

const ROOT = path.resolve(__dirname, '../..');
const TESTS_DIR = path.join(ROOT, 'tests');
// TESTLAB_REPORTS_DIR: only for npm run validate (its own empty folder, so checks never write into reports/)
const REPORTS_DIR = process.env.TESTLAB_REPORTS_DIR || path.join(ROOT, 'reports');
const ENVIRONMENTS = [{ key: 'us13', name: 'US13' }, { key: 'us3', name: 'US3' }, { key: 'production', name: 'Production', needsConfirmation: true }];
const PHASES = [{ key: 'smoke', name: 'Smoke' }, { key: 'sanity', name: 'Sanity' }, { key: 'regression', name: 'Regression' }, { key: 'e2e', name: 'E2E' }];

function listSpecFiles(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => { const full = path.join(dir, e.name); return e.isDirectory() ? listSpecFiles(full) : e.name.endsWith('.spec.js') ? [full] : []; });
}

// ---- the spec files are read once and again only when one of them changes (30-Nov-2026) ----
// Test Lab used to re-read all spec files and re-register every automated case for each stored run
// folder at start-up (212 folders × 1,853 cases took about two minutes).
let specCache = { sig: null, cases: [], registered: null };
function specSignature() {
  return listSpecFiles(TESTS_DIR).map((f) => { try { return `${f}:${fs.statSync(f).mtimeMs}`; } catch { return f; } }).join('|');
}
/** Automated cases from the spec files (cached until a spec file changes). */
function readAutomatedCases() {
  const sig = specSignature();
  if (sig !== specCache.sig) specCache = { sig, cases: parseAutomatedCases(), registered: specCache.registered };
  return specCache.cases;
}
/** The automated cases, registered in Test Lab's case list when the spec files changed since the last registration. */
function syncAutomatedCases() {
  const cases = readAutomatedCases();
  if (specCache.registered !== specCache.sig) { registerAutomatedCases(cases); specCache.registered = specCache.sig; }
  return cases;
}

/** Automated cases = test('<ID> <name> @tags', …) titles in the spec files. */
function parseAutomatedCases() {
  const cases = [];
  for (const file of listSpecFiles(TESTS_DIR)) {
    // Titles may contain an escaped apostrophe (e.g. 'Today\'s Attendance'), so allow \' inside the quotes
    const regex = /test\(\s*'((?:[^'\\]|\\.)+)'/g; let m;
    const text = fs.readFileSync(file, 'utf8');
    // cases that run only with the tester's yes for that run: needsYes('ID', 'why') in the spec (2-Dec-2026)
    const yesWhy = new Map([...text.matchAll(/needsYes\(\s*'([A-Z0-9]+-[A-Z0-9]+-\d+)'\s*,\s*(['`"])((?:\\.|(?!\2).)*)\2/g)].map((y) => [y[1], y[3].replace(/\\'/g, "'")]));
    // which Run-as logins each case signs in with (server/caseLogins.js): a run with only one of them says beforehand
    // how many cases will not run (tester, 3-Dec-2026)
    const loginsOf = caseLoginReader(text);
    while ((m = regex.exec(text))) {
      const title = m[1].replace(/\\'/g, "'"); const id = (title.match(/^(SMK|SAN|REG|E2E|LP)-[A-Z]+-\d+/) || [''])[0]; if (!id) continue;
      const tags = (title.match(/@[\w-]+/g) || []).map((t) => t.slice(1));
      const module = tags.find((t) => !PHASES.some((p) => p.key === t) && !['negative', 'prod-safe', 'once-per-build'].includes(t)) || 'other';
      cases.push({ id, name: title.replace(id, '').replace(/@[\w-]+/g, '').trim(), tags,
        phase: PHASES.find((p) => tags.includes(p.key))?.key || 'smoke',
        module, moduleName: moduleName(module),             // moduleName = as HRMNest shows it (server/modules.js)
        prodSafe: tags.includes('prod-safe'), file: path.relative(ROOT, file).replace(/\\/g, '/'),
        oneAtATime: runsOneAtATime(path.relative(ROOT, file)),   // the old split (speed-ups off)
        lane: laneOf(path.relative(TESTS_DIR, file), id),        // parallel / employee / slow / alone / one (config/lanes.js)
        signsInAs: loginsOf(m.index),                             // ['admin'] / ['employee'] / both / [] (not read)
        ...(yesWhy.has(id) ? { needsYes: true, yesWhy: yesWhy.get(id) } : {}) });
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
function storeRunResults(runId, startedBy, { autoBugs = true, live = false } = {}) {
  // live = the run is still going: live.json holds the results so far (tester's request, 1-Dec-2026 — failures
  // reach Failed cases while the run goes on). Each result is stored once (run + case), so the final
  // summary.json only adds what is new; retests and failures.json wait for the end of the run.
  const f = path.join(REPORTS_DIR, runId, live ? 'live.json' : 'summary.json');
  if (!fs.existsSync(f)) return 0;
  if (live && fs.existsSync(path.join(REPORTS_DIR, runId, 'summary.json'))) return 0;   // finished: the summary is stored instead
  // a summary saved by another tool may start with a byte-order mark (e.g. Windows PowerShell's UTF-8): ignore it
  let s; try { s = JSON.parse(fs.readFileSync(f, 'utf8').replace(/^﻿/, '')); } catch { return 0; }
  const env = String(s.environment || '').toUpperCase();
  let buildId = null;
  if (s.build && s.build !== 'not read') {
    run("INSERT OR IGNORE INTO builds (environment, build_number, source, release_notes) VALUES (?, ?, 'detected', 'Detected by an automated run')", env, s.build);
    buildId = get('SELECT id FROM builds WHERE environment = ? AND build_number = ?', env, s.build).id;
  } else {
    // The run could not read the build (e.g. Sign Up pages have no build number):
    // its results belong to the environment's current build at the time of the run.
    const when = (s.started || new Date().toISOString()).replace('T', ' ').slice(0, 19);
    buildId = get(`SELECT id FROM builds WHERE environment = ? AND datetime(created_at) <= datetime(?) ORDER BY datetime(created_at) DESC, id DESC LIMIT 1`, env, when)?.id
      || get('SELECT id FROM builds WHERE environment = ? ORDER BY datetime(created_at) DESC, id DESC LIMIT 1', env)?.id || null;
  }
  // Each case's result is filed under its own suite (a run may mix Smoke, Sanity, Regression, E2E)
  const automated = syncAutomatedCases();            // new spec cases become Test Lab cases (no duplicates)
  const phaseOf = new Map(automated.map((c) => [c.id, PHASES.find((p) => p.key === c.phase)?.name]));
  let stored = 0;
  const bugs = [];
  for (const t of s.tests || []) {
    if (!t.id || !get('SELECT 1 FROM test_cases WHERE case_id = ?', t.id)) continue;
    // a case written in Test Lab (step runner): the run's testing type it belongs to, else its first suite
    // the section of the run's testing type when the case is listed there (a case listed in Regression that ran in a
    // Regression run is a Regression result), else its spec's type, else its first section
    const inSuites = all('SELECT s.kind FROM suite_cases sc JOIN suites s ON s.id = sc.suite_id WHERE sc.case_id = ? ORDER BY s.id', t.id).map((x) => x.kind);
    const kind = inSuites.find((k) => String(s.phase || '').includes(k)) || phaseOf.get(t.id) || inSuites[0] || String(s.phase || 'Smoke').split(' + ')[0];
    const suite = get('SELECT id FROM suites WHERE kind = ?', kind);
    // "Recorded" (Record steps, 1-Dec-2026): values written down for a ruling — neither Pass nor Fail, never a failure
    const status = t.status === 'Passed' ? 'Pass' : t.status === 'Failed' ? 'Fail' : t.status === 'Recorded' ? 'Recorded' : 'Not Run';
    const info = run(`INSERT OR IGNORE INTO executions (case_id, suite_id, build_id, environment, tester_label, status, actual_result, remarks, duration_sec, run_id, source, created_at)
                      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'automation', ?)`, t.id, suite?.id || null, buildId, env, `Automation${startedBy ? ' (started by ' + startedBy + ')' : ''}`, status,
      t.actual || '', t.failureType || (t.status === 'Skipped' ? 'Skipped by the test' : ''), t.durationSec, runId, (s.finished || s.started || new Date().toISOString()).replace('T', ' ').slice(0, 19));
    stored += info.changes;
    if (!info.changes) continue;                       // this result was stored before
    // A "Try to reproduce" rerun: record whether the failure came back (no new review line)
    const reproReview = get("SELECT id FROM failure_reviews WHERE repro_run_id = ? AND case_id = ? AND status = 'reproducing'", runId, t.id);
    if (recordReproduce(runId, t.id, status, { actual: t.actual, expected: t.expected, steps: t.steps, failureType: t.failureType,
      logins: s.logins, browser: s.browser || '', build: s.build, buildId })) {
      if (status === 'Fail' && reproReview) saveRunEvidence(runId, t.id, info.lastInsertRowid, reproReview.id);   // proof that it came back
      continue;
    }
    // Failed → the tester is informed first (Failed cases list); a bug is created only on their choice
    if (autoBugs && status === 'Fail') {
      const r = recordFailure({ caseId: t.id, environment: env, build: s.build, buildId, actual: t.actual, expected: t.expected,
        steps: t.steps, failureType: t.failureType, runId, source: 'automation', logins: s.logins, browser: s.browser || '' });
      // the screenshot and video Playwright took of the failure: kept with the result and the failure (→ the bug)
      saveRunEvidence(runId, t.id, info.lastInsertRowid, r.reviewId);
      bugs.push({ caseId: t.id, ...r });
    }
  }
  if (live) return stored;
  if (bugs.length) {
    try { fs.writeFileSync(path.join(REPORTS_DIR, runId, 'failures.json'), JSON.stringify(bugs, null, 2)); } catch { /* report folder may be read-only */ }
  }
  try { recordAutomatedRetests(runId, s, env, buildId); } catch (err) { console.error(`Retest results of run ${runId} not recorded:`, err.message); }
  return stored;
}

// ---------- automated bug retests (tester's report, 30-Nov-2026) ----------
// "▶ Run retests", "▶ Run selected" and a bug's "▶ Run linked" on Bug Retesting start an automated run of the
// bugs' linked cases. The run keeps which bugs it retests (retest-bugs.json in its folder). When its results
// are stored, a bug still waiting for a retest whose linked cases all passed gets a Verified retest, exactly
// like "Retest → Pass / Verified" by hand: it moves to the Verified tab and its cases join Regression. A bug
// pushed to ADO is NOT changed there by itself: the retest waits for the tester's OK ("Send to ADO", which asks
// in a window first — tester's rule, 1-Dec-2026), then moves the ADO bug to UAT. A failing case goes to Failed cases
// as before, where the tester decides; the bug stays in Pending retests.
const RETEST_FILE = 'retest-bugs.json';

/**
 * Keeps which bugs a run retests, the linked cases of each bug that the run includes, and who started it (read
 * when its results are stored). Several browser types run one after another: only the LAST run of the chain
 * decides, from the results of every browser (earlierRuns), so one browser's pass never hides another's failure.
 */
function writeRetestPlan(runId, bugIds, user, selectedIds, { earlierRuns = [], last = true } = {}) {
  const inRun = new Set(selectedIds);
  const bugs = {};
  for (const id of new Set([].concat(bugIds || []).map(Number).filter((n) => n > 0))) {
    if (!get('SELECT 1 FROM bugs WHERE id = ?', id)) continue;
    const cases = all('SELECT case_id FROM bug_cases WHERE bug_id = ?', id).map((c) => c.case_id).filter((c) => inRun.has(c));
    if (cases.length) bugs[id] = cases;
  }
  const ids = Object.keys(bugs).map(Number);
  if (!ids.length) return [];
  const file = path.join(REPORTS_DIR, runId, RETEST_FILE);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ bugs: ids, cases: bugs, earlierRuns, last, started: new Date().toISOString(),
    testerId: user.id ?? null, testerName: user.name || '' }, null, 2));
  return ids;
}

/** Case id → status in one stored run (its summary.json); empty when the run left no summary. */
function runResults(runId) {
  try {
    const s = JSON.parse(fs.readFileSync(path.join(REPORTS_DIR, runId, 'summary.json'), 'utf8'));
    return new Map((s.tests || []).filter((t) => t.id).map((t) => [t.id, t.status]));
  } catch { return new Map(); }
}

function recordAutomatedRetests(runId, summary, env, buildId) {
  const file = path.join(REPORTS_DIR, runId, RETEST_FILE);
  if (!fs.existsSync(file)) return;
  const plan = JSON.parse(fs.readFileSync(file, 'utf8'));
  // A run's plan is decided ONCE. Test Lab stores every report folder again at each start (importer), and an old
  // pass must never verify a bug that was reopened since (audit 1-Dec-2026).
  if (plan.decided) return;
  const decided = {};
  const markDecided = () => {
    try { fs.writeFileSync(file, JSON.stringify({ ...plan, decided: new Date().toISOString(), outcome: decided }, null, 2)); }
    catch (err) { console.error(`Retest plan of run ${runId} not marked as decided:`, err.message); }
  };
  if (plan.last === false) { decided.all = 'decided by the last browser type of this run'; return markDecided(); }
  const { retestDecision, addToSuites } = require('../workflow');
  const { userFromTester } = require('../auth');
  const { isPushed } = require('../adoRetest');
  const user = userFromTester(plan.testerId, env);
  const tester = { ...user, name: user.id ? user.name : (plan.testerName || 'Automation') };
  // the results of every browser type of this run (earlier ones first, this one last)
  const resultSets = [...(plan.earlierRuns || []).map(runResults), new Map((summary.tests || []).filter((t) => t.id).map((t) => [t.id, t.status]))];
  const since = plan.started || summary.started || new Date().toISOString();
  const build = buildId ? get('SELECT * FROM builds WHERE id = ?', buildId) : null;
  for (const bugId of plan.bugs || []) {
    const bug = get('SELECT * FROM bugs WHERE id = ?', bugId);
    if (!bug) { decided[bugId] = 'bug deleted'; continue; }
    if (!retestDecision(bug).pending) { decided[bugId] = 'already verified'; continue; }
    if (get('SELECT 1 FROM retests WHERE bug_id = ? AND remarks LIKE ?', bug.id, `%run ${runId}%`)) { decided[bugId] = 'stored before'; continue; }
    // something happened to the bug after this run started (a retest by hand, a change in ADO): that is newer
    if (get('SELECT 1 FROM retests WHERE bug_id = ? AND datetime(created_at) > datetime(?)', bug.id, since)
      || get('SELECT 1 FROM ado_state_history WHERE bug_id = ? AND datetime(seen_at) > datetime(?)', bug.id, since)) {
      decided[bugId] = 'not verified: the bug changed while the run was going'; continue;
    }
    // EVERY linked case this run included must have passed, in every browser type: a skipped, not-run or failed
    // case leaves the bug in Pending retests (the tester decides, as before)
    const ran = plan.cases?.[bugId] || all('SELECT case_id FROM bug_cases WHERE bug_id = ?', bug.id).map((c) => c.case_id);
    const notPassed = ran.filter((c) => resultSets.some((r) => r.get(c) !== 'Passed'));
    if (!ran.length || notPassed.length) { decided[bugId] = `not verified: ${notPassed.join(', ') || 'no linked case'} did not pass`; continue; }
    decided[bugId] = 'verified';
    const cases = all('SELECT case_id FROM bug_cases WHERE bug_id = ?', bug.id).map((c) => c.case_id);
    const retestId = run(`INSERT INTO retests (bug_id, case_id, build_id, environment, tester_id, result, actual_result, remarks, ado_rev_at_retest, ado_state_at_retest)
                          VALUES (?, ?, ?, ?, ?, 'Verified', ?, ?, ?, ?)`, bug.id, ran.join(', '), build?.id ?? null, env, user.id ?? null,
    `Automated retest passed: ${ran.join(', ')}.`, `Automated retest, run ${runId}`, bug.ado_rev || 0, bug.ado_state || '').lastInsertRowid;
    // the data this retest ran with (who the run signed in as, with the organisation), shown with the retest
    if (summary.logins?.length) run('UPDATE retests SET run_logins = ? WHERE id = ?', JSON.stringify(summary.logins), retestId);
    const regression = addToSuites(bug, cases, build?.build_number || '?', user.id ?? null, ['Regression']);
    audit(tester, 'retest.record', 'bug', bug.id, { result: 'Verified', build: build?.build_number || '', automated: runId, regression });
    // a bug pushed to ADO: the result is NOT sent by itself — the tester confirms every ADO write in a window
    // (1-Dec-2026). It waits with a "Send to ADO" button in the bug's retest history (Verified → UAT there).
    if (isPushed(bug) && can(user, 'ado.write')) {
      run('UPDATE retests SET ado_update = ? WHERE id = ?', 'not sent: automated retest — waiting for your OK to send it to ADO.', retestId);
    } else {
      run('UPDATE retests SET ado_update = ? WHERE id = ?', isPushed(bug)
        ? 'not sent: the tester who started the run may not send retest results to ADO (permission ado.write).'
        : `prepared: Retest Verified on ${env} build ${build?.build_number || '?'} by automation: ${ran.join(', ')} passed`, retestId);
    }
  }
  markDecided();
}

/**
 * After a run (finished, failed or stopped): the clean-up list its tests wrote (reports/<run>/cleanup.md,
 * utils/timeTravel.js). A Time Machine travel that was started and not switched OFF changes EVERY organisation on
 * that server, so it becomes a warning on the run, in its log and in the audit (audit 1-Dec-2026: a stopped run or a
 * failed switch-OFF left it on without anyone being told).
 */
function warnAboutCleanup(run, user) {
  const file = path.join(ROOT, run.runDir, 'cleanup.md');
  if (!fs.existsSync(file)) return;
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((l) => /^\|\s*\d{4}-/.test(l));
  const started = lines.filter((l) => /Time Machine travel .*started/i.test(l)).length;
  const off = lines.filter((l) => /Time Machine switched OFF/i.test(l)).length;
  const failed = lines.filter((l) => /FAILED to switch|switch (Time Machine|it) OFF by hand/i.test(l)).length;
  const where = path.relative(ROOT, file).replace(/\\/g, '/');
  if (started > off || failed) {
    run.warning = `Time Machine may still be ON on ${run.envName} — for EVERY organisation on that server. Switch it OFF by hand (sidebar › Time Machine › switch OFF › Click to Time Travel), then check ${where}.`;
    run.log.push(`⚠ ${run.warning}`);
    audit(user, 'run.cleanup', 'run', run.runId, { timeMachine: 'may be ON', started, switchedOff: off, failed });
  } else if (lines.length) {
    run.log.push(`Clean-up notes from this run (${lines.length}): ${where}`);
  }
}

// Several runs can go at the same time — one per environment (e.g. Smoke on US13
// while Regression runs on US3). Each opens its own Chromium window.
const runs = new Map();           // runId → run
// a run keeps its server until its process has really ended — also after Stop, while Playwright closes (audit 1-Dec-2026)
const activeOn = (env) => [...runs.values()].find((r) => r.env === env && !r.closed);

// ---------- additional logins (tester, 2-Dec-2026: "an optional tab for additional logins … if a case needs one,
// give it to the user"): test-data names of kind "login" beyond the Run-as Admin / Employee, e.g. Supervisor ----------
const CATALOG = require('../../config/testDataCatalog').CATALOG;
const EXTRA_LOGINS = Object.entries(CATALOG).filter(([, r]) => r.kind === 'login' && r.role && !/^(Admin|Employee)$/.test(r.role))
  .map(([name, r]) => ({ name, role: r.role, pickOnly: !!r.pickOnly }));
function extraLoginsOf(steps) {
  const { dataKeys } = require('../../utils/caseSteps');
  const want = new Set(dataKeys(steps).map((k) => k.toLowerCase()));
  return EXTRA_LOGINS.filter((x) => want.has(x.name.toLowerCase())).map((x) => x.name);
}
/** { "Supervisor": accountId } picked on the Runs page → { "Supervisor": "<HRMNest name>" } (only the tester's own saved logins). */
function extraLoginNames(user, envKey, picked) {
  const out = {};
  if (!picked || typeof picked !== 'object' || !user?.id) return out;
  const prefix = envKey === 'production' ? 'PRODUCTION' : String(envKey).toUpperCase();
  for (const [name, id] of Object.entries(picked)) {
    if (!EXTRA_LOGINS.some((x) => x.name === name) || !id) continue;
    const a = get("SELECT display_name FROM hrm_accounts WHERE id = ? AND user_id = ? AND environment = ? AND check_status = 'ok'", Number(id), user.id, prefix);
    if (a?.display_name) out[name] = a.display_name;
  }
  return out;
}

route('GET', '/api/options', 'signed-in', ({ res }) => {
  const lastBuild = {};
  for (const r of listReports()) { const e = r.summary?.environment?.toLowerCase(); if (e && !lastBuild[e] && r.summary.build && r.summary.build !== 'not read') lastBuild[e] = { build: r.summary.build, when: r.summary.finished }; }
  const environments = ENVIRONMENTS.map((e) => ({ ...e, lastBuild: lastBuild[e.key] || null, ready: true }));
  syncAutomatedCases();                              // keeps Test Lab's case list and suites in step with the spec files
  // written cases join the run list once their steps can run; the others are pointed out (Runs page)
  const written = stepCases();
  const needsDetails = written.filter((c) => !c.ready && !c.manual && !['retired', 'deferred'].includes(c.state)).map((c) => ({ id: c.id, name: c.name, phases: c.phases, problems: c.problems.length }));
  const byHand = written.filter((c) => c.manual).map((c) => ({ id: c.id, name: c.name, phases: c.phases, reason: c.manualReason }));
  sendJson(res, 200, { environments, phases: PHASES, cases: withStates(withListedPhases([...readAutomatedCases(), ...written.filter((c) => c.ready)])), needsDetails, byHand,
    extraLogins: EXTRA_LOGINS });
});

// ---------- Approvals: only Active cases run (unless a verification run is asked for) ----------
/** Every case ID that has an automated test of its own (a spec file). */
function automatedIdSet() { return new Set(readAutomatedCases().map((c) => c.id)); }

// ---------- cases written in Test Lab, run by the step runner (tester's decision, 30-Nov-2026) ----------
// A case without a spec of its own runs automatically from its steps (tests/manual/step-cases.spec.js)
// when the steps are written in the step runner's form (utils/caseSteps.js). Whatever is missing is
// pointed out to the tester (case form, case details, Approvals, Runs). Never on Production: the steps
// may change data, and only read-only @prod-safe cases run there.
const STEP_SPEC = 'tests/manual/step-cases.spec.js';
const PHASE_OF_KIND = { Smoke: 'smoke', Sanity: 'sanity', Regression: 'regression', E2E: 'e2e' };
/** The module key the Runs page groups by ("Leave" → "leave"), so written and spec cases share a chip. */
function moduleKey(name) {
  const n = String(name || '').trim().toLowerCase();
  return Object.keys(MODULE_NAMES).find((k) => k === n || MODULE_NAMES[k].toLowerCase() === n) || n || 'other';
}
/** Every case written in Test Lab (no spec of its own, not retired), with what the step runner says about it. */
function stepCases() {
  const automated = automatedIdSet();
  const kindOf = new Map(all('SELECT id, kind FROM suites').map((s) => [s.id, s.kind]));
  const listed = new Map();
  for (const r of all('SELECT case_id, suite_id FROM suite_cases')) {
    if (!listed.has(r.case_id)) listed.set(r.case_id, []);
    listed.get(r.case_id).push(kindOf.get(r.suite_id));
  }
  return all("SELECT case_id, scenario, module, steps, expected, state, requested_suites, run_mode, manual_reason FROM test_cases WHERE state <> 'retired' ORDER BY case_id")
    .filter((r) => !automated.has(r.case_id))
    .map((r) => {
      // its testing types: the suites it is in, or (waiting for approval) the ones its author chose
      const kinds = listed.get(r.case_id) || String(r.requested_suites || '').split(',').map((id) => kindOf.get(Number(id))).filter(Boolean);
      const phases = Object.keys(PHASE_OF_KIND).filter((k) => kinds.includes(k)).map((k) => PHASE_OF_KIND[k]);
      // "Run by hand" (1-Dec-2026): never in a run, never "needs details"
      const manual = r.run_mode === 'manual';
      const rd = manual ? { ready: false, problems: [], warnings: [] } : readiness(r);
      return { manual, manualReason: r.manual_reason || '', id: r.case_id, name: r.scenario, scenario: r.scenario, steps: r.steps, expected: r.expected, state: r.state, phases, phase: phases[0] || 'smoke',
        tags: [...phases, 'steps'], module: moduleKey(r.module), moduleName: moduleName(r.module || 'Other'), prodSafe: false, file: STEP_SPEC,
        oneAtATime: true, stepRunner: true, ready: rd.ready, problems: rd.problems, warnings: rd.warnings,
        // "This case needs the tester's yes: …" — the run asks for the yes first (2-Dec-2026)
        ...((rd.steps || []).find((s) => s.ok && s.action === 'needsYes') ? { needsYes: true, yesWhy: rd.steps.find((s) => s.ok && s.action === 'needsYes').why } : {}),
        // logins beyond Run as Admin / Employee that its steps sign in with (e.g. {data:Supervisor}) — Runs › Additional logins
        extraLogins: extraLoginsOf(r.steps),
        // the Run-as logins its "Sign in as Admin / Employee" steps use (QA organisation Admin = the Run-as Admin)
        signsInAs: ['admin', 'employee'].filter((role) => (rd.steps || []).some((s) => s.ok && s.action === 'signIn' && (s.role === 'qaAdmin' ? 'admin' : s.role) === role)) };
    })
    .filter((c) => c.phases.length);
}
/**
 * An automated case runs in its spec's testing type AND in every section it is listed in (tester, 1-Dec-2026:
 * a case added to Regression — e.g. a bug's similar case — must run in Regression runs, not only be listed).
 */
function withListedPhases(cases) {
  const listed = new Map();
  for (const r of all('SELECT sc.case_id, s.kind FROM suite_cases sc JOIN suites s ON s.id = sc.suite_id')) {
    const p = PHASE_OF_KIND[r.kind]; if (!p) continue;
    if (!listed.has(r.case_id)) listed.set(r.case_id, new Set());
    listed.get(r.case_id).add(p);
  }
  return cases.map((c) => (c.stepRunner ? c : { ...c, phases: [...new Set([c.phase, ...(listed.get(c.id) || [])])] }));
}
/** What can run automatically: cases with a spec, and written cases whose steps the step runner can follow. */
function runnableCases() { return withListedPhases([...readAutomatedCases(), ...stepCases().filter((c) => c.ready)]); }
/** IDs that can become Active on approval (an automated test, or steps that run automatically). */
function runnableIdSet() { return new Set(runnableCases().map((c) => c.id)); }
/** Automated cases with their lifecycle state from the case list (a case not listed yet counts as Active). */
function withStates(cases) {
  const states = new Map(all('SELECT case_id, state FROM test_cases').map((r) => [r.case_id, r.state]));
  return cases.map((c) => { const state = states.get(c.id) || 'active'; return { ...c, state, stateLabel: STATE_LABELS[state] || state }; });
}

/**
 * The tester's saved HRMNest logins for one environment.
 * choice = { adminAccountId, employeeAccountId } picked in "Run as"; when not picked:
 * the first Admin/Owner login → Admin cases, the first other login → Employee cases.
 * Only the tester's OWN saved logins can be used — from ANY of their organisations (tester, 1-Dec-2026:
 * "the tester can select any organisation's users; just point out the tenant"). Which login and which
 * organisation each role used is recorded with the run (runLoginsOf) and shown with every failure.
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
  // Login 1 = the "Run as" choice; logins 2…6 = the tester's other saved logins of that role.
  // With several browsers each browser borrows its own (HRMNest allows one login in one browser at a time).
  const put = (role, list) => list.slice(0, 6).forEach((a, i) => {
    const key = i === 0 ? `${prefix}_${role}_` : `${prefix}_${role}_${i + 1}_`;
    out[key + 'USER'] = a.username; out[key + 'PASSWORD'] = decrypt(a.password_enc);
  });
  // only logins of the SAME organisation as the chosen one (tests build on each other's data)
  const sameOrg = (a, b) => (a.tenant || '') === (b.tenant || '');
  if (admin) put('ADMIN', [admin, ...accs.filter((a) => isAdmin(a) && a.id !== admin.id && sameOrg(a, admin))]);
  if (employee) {
    const employees = [employee, ...accs.filter((a) => !isAdmin(a) && a.id !== employee.id && sameOrg(a, employee))].slice(0, 6);
    put('EMPLOYEE', employees);
    // their HRMNest names, so a browser on employee login 2 uses login 2's facts (Phase 2; names only, never a password)
    out.TESTLAB_EMPLOYEE_POOL = JSON.stringify(employees.map((a, i) => ({ index: i + 1, username: a.username, name: a.display_name || '' })));
  }
  // Tester's rule, 1-Dec-2026: "use the tester's credentials (Run as)". The tests that sign in as the
  // "QA organisation Admin" (e.g. E2E) use the Run-as Admin too — never an organisation from .env.
  if (admin) put('QAADMIN', [admin, ...accs.filter((a) => isAdmin(a) && a.id !== admin.id && sameOrg(a, admin))]);
  // every saved login of this server by its HRMNest name, for the step "Sign in as "{data:Variable employee}"" (1-Dec-2026).
  // Separate _USER / _PASSWORD names, so the report's masking (any name with PASS) hides them like the others.
  let n = 0;
  for (const a of accs.slice(0, 30)) {
    let password; try { password = decrypt(a.password_enc); } catch { continue; }   // one unreadable login must not stop the run
    n += 1;
    out[`${prefix}_NAMED_${n}_NAME`] = a.display_name || a.username;
    out[`${prefix}_NAMED_${n}_USER`] = a.username;
    out[`${prefix}_NAMED_${n}_PASSWORD`] = password;
  }
  return out;
}
// the tester has saved logins for the server → only those are used in the run (server/runLogins.js)
const { onlyTesterLogins } = require('../runLogins');

/**
 * Who a run signs in as, per role: username, name and organisation (never a password). Saved logins carry
 * the organisation read when they were checked; a role filled from .env shows "from .env" (its
 * organisation is not known). Kept with the run and every failure, so a data problem is visible.
 */
function runLoginsOf(user, envKey, childEnv) {
  const prefix = envKey === 'production' ? 'PRODUCTION' : envKey.toUpperCase();
  const { ACCOUNT_ROLES } = require('../../config/accountRoles');
  const saved = user.id ? all("SELECT username, tenant, display_name FROM hrm_accounts WHERE user_id = ? AND environment = ? AND check_status = 'ok'", user.id, prefix) : [];
  const out = [];
  for (const role of ACCOUNT_ROLES) {
    const username = String(childEnv[`${prefix}_${role.env}_USER`] || '').trim();
    if (!username) continue;
    const s = saved.find((a) => a.username.toLowerCase() === username.toLowerCase());
    out.push({ role: role.label, username, name: s?.display_name || '', organisation: s ? (s.tenant || 'not read') : '', source: s ? 'saved login' : '.env' });
  }
  return out;
}

/** Saved Admin logins in the same organisation as the "Run as" Admin = the most browsers usable at once. */
function adminLoginCount(user, envKey, adminAccountId) {
  if (!user.id) return 0;
  const { all: dbAll } = require('../db');
  const prefix = envKey === 'production' ? 'PRODUCTION' : envKey.toUpperCase();
  const admins = dbAll("SELECT id, hrm_role, tenant FROM hrm_accounts WHERE user_id = ? AND environment = ? AND check_status = 'ok'", user.id, prefix)
    .filter((a) => /\b(Admin|Owner)\b/.test(a.hrm_role));
  const chosen = admins.find((a) => a.id === Number(adminAccountId)) || admins[0];
  return chosen ? admins.filter((a) => (a.tenant || '') === (chosen.tenant || '')).length : 0;
}

route('POST', '/api/run', 'runs.start', ({ req, res, body, user }) => {
  const r = startRun(user, body, { local: runners().isLocalRequest(req) });
  sendJson(res, 200, r);
});

// ---------- where a run goes (user's decision, 2-Dec-2026: the browser opens on the tester's own computer) ----------
// The tester's computer when Test Lab Runner is connected there (server/runners.js, scripts/runner.js); otherwise this
// computer — but only for a tester sitting at it: a run started from another computer would open its browser on a
// screen nobody watches.
const runners = () => require('../runners');
function runnerForRun(user, body, opts) {
  if (body._runnerId) {
    const same = runners().onlineRunner(body._runnerId);
    if (!same) throw new HttpError(409, 'The computer that ran the first browser type is not connected any more.');
    return same;
  }
  const mine = runners().runnerFor(user.id);
  if (mine) return mine;
  if (opts.local || body._local) return null;
  throw new HttpError(409, 'Your computer is not connected to Test Lab, so the test browser cannot open on your screen. Start Test Lab Runner on your computer (npm run runner) and connect it: Runs › "Connect my computer".');
}

// ---------- .env as it is NOW (tester's report, 30-Nov-2026: "it still uses the old data") ----------
// Each run reads .env again, so a changed value counts at once. A line DELETED from .env must stop counting
// too: before, its old value stayed in Test Lab's memory (process.env) until Test Lab restarted, and runs
// kept using it (e.g. SIGNUP_USER after the tester removed it). Only key names are tracked here.
const ENV_PATH = () => process.env.TESTLAB_ENV_FILE || path.join(ROOT, '.env');
const envFileKeys = new Set();          // every key that came from .env during this Test Lab's life
function freshDotEnv() {
  let vars = {};
  try { vars = require('dotenv').parse(fs.readFileSync(ENV_PATH())); } catch { /* no .env */ }
  for (const k of envFileKeys) if (!(k in vars)) delete process.env[k];      // deleted from .env → gone
  for (const [k, v] of Object.entries(vars)) { envFileKeys.add(k); process.env[k] = v; }
  return vars;
}
freshDotEnv();                           // remember what .env held when Test Lab started

// ---------- run speed (speed plan, user's decisions 2-Dec-2026): Automatic unless a Test Lab Admin picks one ----------
const { resolveSpeed, SPEED_NAMES } = require('../runSpeed');

/** Starts a real headed Playwright run (also used by "Try to reproduce"). Returns { runId, cases, label }. */
function startRun(user, body, opts = {}) {
  const environment = ENVIRONMENTS.find((e) => e.key === body.env); if (!environment) throw new HttpError(400, 'Choose an environment.');
  const busy = activeOn(body.env);
  if (busy) throw new HttpError(409, `A run is already going on ${environment.name} (${busy.label}${busy.computer ? `, on ${busy.computer}` : ''}). Wait for it, or start this one on another server.`);
  // the tester's own computer (Test Lab Runner) or this one
  const runner = runnerForRun(user, body, opts);
  freshDotEnv();
  const testerLogins = testerLoginsFor(user, body.env, { adminAccountId: body.adminAccountId, employeeAccountId: body.employeeAccountId });
  if (environment.needsConfirmation) {
    if (!can(user, 'runs.production')) throw new HttpError(403, 'You do not have permission to run on Production.');
    if (!process.env.PROD_RUN_CODE || body.runCode !== process.env.PROD_RUN_CODE) throw new HttpError(403, 'Production needs the correct run code.');
    // an Admin OR an Employee login is enough (tester, 3-Dec-2026): the cases of the missing one do not run
    const prodLogin = (role) => testerLogins[`PRODUCTION_${role}_USER`] || (process.env[`PRODUCTION_${role}_USER`] && process.env[`PRODUCTION_${role}_PASSWORD`]);
    if (!prodLogin('ADMIN') && !prodLogin('EMPLOYEE')) throw new HttpError(400, 'No Production login is saved. Add an Admin or an Employee login for Production in My HRMNest logins, then run again.');
  }
  // What to run: testing types (several at once, e.g. Sanity + Regression) and/or exact case IDs.
  // A discovery run (screen map, 1-Dec-2026) runs only tests/discovery/screen-map.spec.js — read only, no cases.
  const discovery = !!body.discovery && !environment.needsConfirmation;
  // "Prepare employee browsers" (speed plan, Phase 3, 2-Dec-2026): a set-up run that adds QA employees made like the
  // Run-as employee (tests/setup/employee-clones.spec.js) — Test Lab Admin, never Production, no cases
  const prepare = environment.needsConfirmation ? 0 : Math.max(0, Math.min(5, Number(body.prepareEmployees) || 0));
  if (prepare && !isTestLabAdmin(user.id)) throw new HttpError(403, 'Only a Test Lab Admin can prepare employee browsers.');
  const special = discovery || prepare > 0;
  const phases = special ? [] : [].concat(body.phases || body.phase || []).filter((p) => PHASES.some((x) => x.key === p));
  let selected = special ? [] : withStates(runnableCases());
  if (!special) {
    if (phases.length) selected = selected.filter((c) => (c.phases || [c.phase]).some((p) => phases.includes(p)));
    else if (!body.caseIds?.length) throw new HttpError(400, 'Choose at least one testing type.');
    if (body.modules?.length) selected = selected.filter((c) => body.modules.includes(c.module));
    if (body.caseIds?.length) selected = selected.filter((c) => body.caseIds.includes(c.id));
    if (environment.needsConfirmation) selected = selected.filter((c) => c.prodSafe);
    if (!selected.length) throw new HttpError(400, 'No automated test cases match this selection yet.');
    // Approvals: only Active cases run; a verification run (ticked on the Runs page) also takes cases not yet approved
    const runnable = selected.filter((c) => (body.includeUnapproved ? !['retired', 'deferred'].includes(c.state) : c.state === 'active'));
    if (!runnable.length) {
      throw new HttpError(400, `None of these cases is Active yet (${[...new Set(selected.map((c) => c.stateLabel))].join(', ')}). Approve them on the Approvals screen, or tick "Include cases not yet approved" on the Runs page for a verification run.`);
    }
    selected = runnable;
  }

  const usedPhases = discovery ? ['discovery'] : prepare ? ['setup'] : [...new Set(selected.map((c) => c.phase))];
  const label = discovery ? 'Screen map (discovery, read only)' : prepare ? `Prepare ${prepare} employee browser(s)`
    : body.label || usedPhases.map((p) => PHASES.find((x) => x.key === p).name).join(' + ');
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const browserTag = [].concat(body.browsers || [])[0];
  const runId = `${body.env}_${usedPhases.join('+')}_${stamp}${browserTag && browserTag !== 'chromium' && !environment.needsConfirmation ? '_' + browserTag : ''}`;
  // Speed and parallel browsers: only a Test Lab Admin may choose them (tester's rule, 29-Nov-2026); everyone else
  // gets the automatic speed (speed plan, user's decisions 2-Dec-2026: server/runSpeed.js).
  // Production always runs on ONE visible browser at watch speed (the tester is present and follows it)
  const admin = isTestLabAdmin(user.id);
  const askedSpeed = !admin && body.speed === 'watch' ? 'auto' : body.speed;     // pages before 2-Dec-2026 sent "watch" for every tester
  const speedups = !(body.speedups === false || body.speedups === 'off');       // off = a run the old way, to compare before / after
  let workers = environment.needsConfirmation ? 1 : Math.min(16, Math.max(1, Number(body.workers) || 1));
  // Phase 2 (2-Dec-2026): every browser may use the Run-as Admin login at once (after the tester checked it), and the
  // Run-as employee's cases may run on one browser per employee login
  // (speed-ups off = the old way: neither of them)
  const shareAdmin = speedups && !environment.needsConfirmation && (body.shareAdmin === true || body.shareAdmin === 'on');
  let employeeWorkers = environment.needsConfirmation || !speedups ? 1 : Math.min(6, Math.max(1, Number(body.employeeWorkers) || 1));
  if ((['fast', 'background'].includes(askedSpeed) || workers > 1 || !speedups || shareAdmin || employeeWorkers > 1) && !admin) {
    throw new HttpError(403, 'Only a Test Lab Admin can choose the run speed, use more than one browser, share the Admin login or run without the speed-ups.');
  }
  const speed = resolveSpeed({ asked: askedSpeed, production: environment.needsConfirmation, phases: usedPhases, cases: selected.length, speedups });
  const trace = !!body.trace;                       // traces only for "Try to reproduce" (server/routes/failures.js)
  // HRMNest allows one login in one browser at a time → one saved Admin login per browser
  // (a Run button on another page may carry a browser count from another server: use as many as there are logins)
  const workersAsked = workers;
  if (!shareAdmin) workers = Math.max(1, Math.min(workers, adminLoginCount(user, body.env, body.adminAccountId)));
  if (special) workers = 1;                          // a screen map or a set-up run: one browser
  // Browser types: run one after another (never side by side — they would use the same logins and data).
  // Production: Chromium only.
  const browsers = environment.needsConfirmation ? ['chromium']
    : [...new Set([].concat(body.browsers || []).filter((b) => BROWSER_NAMES[b]))];
  if (!browsers.length) browsers.push('chromium');
  if ((browsers.length > 1 || browsers[0] !== 'chromium') && !isTestLabAdmin(user.id)) throw new HttpError(403, 'Only a Test Lab Admin can choose the browser type.');
  const missing = browsers.filter((b) => !(runner ? runner.browsers.includes(b) : browserInstalled(b)));
  if (missing.length) throw new HttpError(400, `${missing.map((b) => BROWSER_NAMES[b]).join(', ')} is not installed on ${runner ? runner.name : 'the Test Lab computer'}.`);
  const [browser, ...nextBrowsers] = browsers;
  const baseLabel = body._baseLabel || label;
  const runLabel = browsers.length > 1 || body._baseLabel || browser !== 'chromium' ? `${baseLabel} · ${BROWSER_NAMES[browser]}` : baseLabel;
  const freshEnv = freshDotEnv();
  const childEnv = { ...process.env, ...freshEnv, ...testerLogins, ENV: body.env, PHASE: runLabel, MODULE: body.modules?.length ? body.modules.join(', ') : 'all',
    RUN_DIR: path.relative(ROOT, path.join(REPORTS_DIR, runId)), CONFIRM_PRODUCTION: environment.needsConfirmation ? 'YES' : '', FORCE_COLOR: '0',
    RUN_SPEED: speed, RUN_WORKERS: String(workers), RUN_BROWSER: browser, RUN_SPEEDUPS: speedups ? 'on' : 'off', RUN_TRACE: trace ? 'on' : 'off' };
  // who this run signs in as, per role, with the organisation (shown on the run and with each failure)
  const blankedLogins = onlyTesterLogins(childEnv, body.env, testerLogins);   // .env logins of other organisations: not used
  // employee browsers: never more than browsers, nor than the employee logins this run has (login 1, 2 … of the role, after other organisations' .env logins were blanked)
  const envPrefix = body.env === 'production' ? 'PRODUCTION' : String(body.env).toUpperCase();
  const employeeLogins = [1, 2, 3, 4, 5, 6].filter((n) => childEnv[n === 1 ? `${envPrefix}_EMPLOYEE_USER` : `${envPrefix}_EMPLOYEE_${n}_USER`]).length;
  employeeWorkers = Math.max(1, Math.min(employeeWorkers, workers, employeeLogins || 1));
  childEnv.RUN_SHARE_ADMIN = shareAdmin ? 'on' : '';
  childEnv.RUN_EMPLOYEE_WORKERS = String(employeeWorkers);
  const runLogins = runLoginsOf(user, body.env, childEnv);
  childEnv.TESTLAB_LOGINS = JSON.stringify(runLogins);       // usernames and organisations only: the report keeps them
  // the test data of the tester who starts the run ({data:…} in written cases) — their own file only, never another
  // tester's (tester, 1-Dec-2026: "this is my data — it must not be used by other testers"); login names from
  // their own saved logins
  const td = require('./testData');
  // + the additional logins picked for this run (Runs › Run as › Additional logins), by their HRMNest names
  const extra = extraLoginNames(user, body.env, body.extraLogins);
  childEnv.TESTLAB_TEST_DATA = JSON.stringify(td.testDataFor(body.env, user, runLogins, extra));
  const org = td.organisationOf(runLogins);
  childEnv.TESTLAB_TEST_DATA_COLUMN = org
    ? `"${td.columnOf(body.env, org)}" (${path.relative(ROOT, td.fileOf(user)).replace(/\\/g, '/')})`
    : `${td.serverOf(body.env)} — the organisation of your Run-as logins is not known; check them in My HRMNest logins`;
  // on-demand test data (1-Dec-2026): the run finds or creates what a case needs and saves it back through Test
  // Lab with this run's own key; QA employees (permanent) only when the tester confirmed it before the run
  const runToken = require('crypto').randomBytes(24).toString('hex');
  childEnv.TESTLAB_RUN_TOKEN = runToken;
  childEnv.TESTLAB_API = `http://127.0.0.1:${Number(process.env.TESTLAB_PORT) || 4600}`;
  childEnv.TESTLAB_ALLOW_EMPLOYEES = body.allowEmployees ? '1' : '';
  childEnv.TESTLAB_ORGANISATION = org;
  // cases written in Test Lab: the step runner reads them (with their steps as they are now) from the run's folder
  const written = selected.filter((c) => c.stepRunner);
  if (written.length) {
    const file = path.join(REPORTS_DIR, runId, 'step-cases.json');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const runPhase = (c) => (c.phases || [c.phase]).find((p) => !phases.length || phases.includes(p)) || c.phase;
    fs.writeFileSync(file, JSON.stringify(written.map((c) => ({ id: c.id, scenario: c.scenario, steps: c.steps, expected: c.expected, phase: runPhase(c) })), null, 2));
    childEnv.STEP_CASES_FILE = file;
  }
  // a retest from Bug Retesting: the bugs it retests (their results become retests when the run is stored)
  const retestBugs = body.retestBugs
    ? writeRetestPlan(runId, body.retestBugs, user, selected.map((c) => c.id), { earlierRuns: body._retestRuns || [], last: !nextBrowsers.length })
    : [];
  if (discovery) childEnv.TESTLAB_DISCOVERY = '1';
  if (prepare) { childEnv.PREPARE_EMPLOYEES = String(prepare); childEnv.TESTLAB_ALLOW_EMPLOYEES = '1'; }   // the tester confirmed on the Runs page
  if (discovery && body.only) childEnv.TESTLAB_DISCOVERY_ONLY = String(body.only).slice(0, 300);   // e.g. "leavepolicy": map only those screens
  // the tester's yes for this run only (cases that create permanent data, e.g. employees by upload): RUN_YES for
  // needsYes(); only IDs that are in this run, and every yes is in the audit log (1-Dec-2026)
  const yes = [].concat(body.yes || []).map((x) => String(x).trim().toUpperCase()).filter((x) => selected.some((c) => c.id.toUpperCase() === x));
  if (yes.length) childEnv.RUN_YES = [childEnv.RUN_YES, ...yes].filter(Boolean).join(',');
  const args = discovery
    ? ['test', 'tests/discovery/screen-map.spec.js', '--reporter=list', '--workers=1']
    : prepare ? ['test', 'tests/setup/employee-clones.spec.js', '--workers=1']
      : ['test', '--grep', selected.map((c) => c.id).join('|')];
  const run = { runId, env: body.env, envName: environment.name, label: runLabel, runDir: path.relative(ROOT, path.join(REPORTS_DIR, runId)), status: 'running', started: new Date().toISOString(), startedMs: Date.now(), log: [], selected: selected.map((c) => c.id), startedBy: user.name, speed, workers, speedups, trace, shareAdmin, employeeWorkers,
    browser, nextBrowsers, logins: runLogins, runToken, userId: user.id, userName: user.name, organisation: org,
    computer: runner ? runner.name : 'the Test Lab computer', runnerId: runner ? runner.id : null };
  // only one of the two Run-as logins saved (tester, 3-Dec-2026): the run starts; the cases that sign in with the missing
  // one do not run (test-data issue). With saved logins, .env cannot fill the missing one (server/runLogins.js).
  const saved = { Admin: !!testerLogins[`${envPrefix}_ADMIN_USER`], Employee: !!testerLogins[`${envPrefix}_EMPLOYEE_USER`] };
  const noLogin = special || !(saved.Admin || saved.Employee) ? '' : !saved.Admin ? 'Admin' : !saved.Employee ? 'Employee' : '';
  if (noLogin) {
    const without = selected.filter((c) => (c.signsInAs || []).includes(noLogin.toLowerCase())).length;
    run.log.push(`No ${noLogin} login is saved for ${environment.name}: about ${without} of the ${selected.length} case(s) sign in as the ${noLogin} and will not run (test-data issue). The other cases run. To run them too, add an ${noLogin} login in My HRMNest logins.`);
  }
  run.addLog = (chunk) => { run.log.push(...chunk.toString().replace(/(password["'=:\s]+)[^\s"',}]+/gi, '$1***').split(/\r?\n/).filter((l) => l.trim())); notifyRuns(); };
  /** The run ended (code = Playwright's exit code; null = it did not say): store, warn, next browser type. */
  run.finish = (code, note = '') => {
    if (run.closed) return;
    run.closed = true; clearTimeout(run.forceStop);
    if (note) run.log.push(note);
    run.status = run.status === 'stopped' ? 'stopped' : code === 0 ? 'passed' : code === null ? 'ended without a result' : 'finished with failures';
    run.finished = new Date().toISOString();
    try { importLiveResults(); } catch { /* the summary below has everything */ }
    // no summary from Playwright: stopped on Windows (no real signals, so its reporters never reach onEnd), ended by
    // an error, or a tester's computer that went silent — the summary is made from the results so far (live.json)
    if (!run.runnerId || code === null) {
      const why = run.status === 'stopped' ? 'Stopped: the summary was made from the results so far.' : 'Playwright ended without writing its summary: the summary was made from the results so far.';
      if (writeSummaryFromLive(path.join(REPORTS_DIR, runId), why, { environment: body.env, phase: runLabel, started: run.started })) run.log.push(why);
    }
    try { run.stored = (run.liveStored || 0) + storeRunResults(runId, user.name); }   // results stored while it ran + the rest
    catch (err) { run.stored = run.liveStored || 0; run.log.push(`Results not stored: ${err.message}`); }
    try { warnAboutCleanup(run, user); } catch (err) { console.error(`Clean-up check of run ${runId}:`, err.message); }
    // next browser type (not after Stop), on the same computer
    if (run.status !== 'stopped' && code !== null && nextBrowsers.length) {
      try { run.nextRunId = startRun(user, { ...body, browsers: nextBrowsers, _baseLabel: baseLabel, _retestRuns: [...(body._retestRuns || []), runId], _runnerId: run.runnerId || undefined, _local: !run.runnerId }, opts).runId; }
      catch (e) { run.log.push(`Could not start ${BROWSER_NAMES[nextBrowsers[0]]}: ${e.message}`); }
    }
    notifyRuns();
  };

  if (runner) {
    // ---- on the tester's computer: Test Lab Runner gets the job (sealed with that computer's own key) ----
    fs.mkdirSync(path.join(REPORTS_DIR, runId), { recursive: true });
    // which computer may send this run's files and results (kept in the folder, so it holds after a restart)
    fs.writeFileSync(path.join(REPORTS_DIR, runId, 'runner.json'), JSON.stringify({ runnerId: runner.id, computer: runner.name, userId: user.id ?? null, userName: user.name || '', started: run.started }, null, 2));
    // only what Test Lab decided for this run travels; the computer adds its own settings (its .env) underneath
    const jobEnv = {};
    for (const [k, v] of Object.entries(childEnv)) if (v !== undefined && process.env[k] !== v) jobEnv[k] = String(v);
    for (const k of ['RUN_DIR', 'STEP_CASES_FILE', 'TESTLAB_API']) delete jobEnv[k];      // the computer sets its own
    // a role without a saved login: the computer's own .env fills it (this computer's .env is never sent), so the
    // run shows only the saved logins it was given
    const fromEnv = runLogins.filter((l) => l.source === '.env').map((l) => l.role);
    if (fromEnv.length) {
      run.logins = runLogins.filter((l) => l.source !== '.env');
      jobEnv.TESTLAB_LOGINS = JSON.stringify(run.logins);
      run.log.push(`No saved login for ${fromEnv.join(', ')}: ${runner.name} uses its own .env for ${fromEnv.length === 1 ? 'it' : 'them'}, if it has one.`);
    }
    const stepCases = written.length ? JSON.parse(fs.readFileSync(childEnv.STEP_CASES_FILE, 'utf8')) : null;
    runners().send(runner.id, { type: 'run', runId, envKey: body.env, env: jobEnv, args, stepCases, label: runLabel });
    run.log.push(`Runs on ${runner.name} (the tester's computer): the browser opens there.`);
    if (runner.commit && require('../buildInfo').buildInfo().commit && runner.commit !== require('../buildInfo').buildInfo().commit) {
      run.log.push(`⚠ ${runner.name} has other Test Lab code (${runner.commit}) than the shared Test Lab (${require('../buildInfo').buildInfo().commit}): run "git pull" there, or the tests may not match the cases.`);
    }
  } else {
    // ---- on this computer ----
    const cli = path.join(ROOT, 'node_modules', '@playwright', 'test', 'cli.js');
    run.child = spawn(process.execPath, [cli, ...args], { cwd: ROOT, env: childEnv });
    run.child.stdout.on('data', run.addLog); run.child.stderr.on('data', run.addLog);
    run.child.on('close', (code) => run.finish(code));
  }
  runs.set(runId, run);
  notifyRuns();
  run.log.push(`Signs in as: ${run.logins.map((l) => `${l.role} ${l.name || l.username}${l.organisation ? ` (org ${l.organisation})` : ''}`).join(' · ') || 'no login'}`);
  run.log.push(`Speed: ${SPEED_NAMES[speed]}${['watch', 'fast', 'background'].includes(askedSpeed) && !environment.needsConfirmation ? ' (chosen by a Test Lab Admin)' : ' (automatic)'} · ${workers} browser(s)${workers > 1 ? `${shareAdmin ? ' sharing the Admin login' : ''} · employee cases on ${employeeWorkers} browser(s)` : ''} · speed-ups ${speedups ? 'on' : 'OFF (the old way, to compare)'} · traces ${trace || !speedups ? 'on' : 'off'}`);
  if (Object.keys(extra).length) run.log.push(`Additional logins: ${Object.entries(extra).map(([k, v]) => `${k} = ${v}`).join(' · ')}`);
  if (blankedLogins.length) run.log.push(`Not used (your saved logins only): ${blankedLogins.length} other ${environment.name} login(s) from .env — tests that need such a role are skipped as a test-data issue.`);
  audit(user, 'run.start', 'run', runId, { env: body.env, label: runLabel, cases: selected.length, speed, speedups: speedups ? 'on' : 'off', trace: trace ? 'on' : undefined, browserType: browser, browsers: workers, shareAdmin: shareAdmin || undefined, employeeBrowsers: employeeWorkers > 1 ? employeeWorkers : undefined, computer: run.computer, yes: yes.join(', ') || undefined, logins: run.logins.map((l) => `${l.role}: ${l.username} (${l.organisation || l.source})`).join('; ') || '.env' });   // names only, never passwords
  return { runId, cases: run.selected, label: runLabel, workers, workersAsked, browsers, retestBugs, computer: run.computer, onTesterComputer: !!runner, speed, speedups, shareAdmin, employeeWorkers };
}

// ---------- browser types (server/browsers.js: also used by Test Lab Runner on a tester's computer) ----------
const { BROWSER_NAMES, browserInstalled } = require('../browsers');
const { writeSummaryFromLive } = require('../stoppedSummary');   // a stopped run without a summary (Windows)

// the browser types of the computer the tester's runs go to (their own, when Test Lab Runner is connected)
route('GET', '/api/browsers', 'signed-in', ({ res, user }) => {
  const runner = runners().runnerFor(user?.id);
  sendJson(res, 200, Object.entries(BROWSER_NAMES).map(([key, name]) => ({ key, name, installed: runner ? runner.browsers.includes(key) : browserInstalled(key), computer: runner ? runner.name : '' })));
});

route('POST', '/api/stop', 'runs.start', ({ res, body, user }) => {
  // only the run the page names: a page left open from before a restart must never stop another tester's run
  const run = body.runId ? runs.get(String(body.runId)) : null;
  if (!run) throw new HttpError(404, 'This run is not going any more (Test Lab may have restarted): open Runs again.');
  if (run.status === 'running') {
    run.status = 'stopped';
    if (run.runnerId) {
      // on the tester's computer: Test Lab Runner stops it there the same way (SIGINT, then for good after 30 s)
      runners().send(run.runnerId, { type: 'stop', runId: run.runId });
      run.log.push(`Stopped by ${user.name || 'a tester'}: ${run.computer} closes the tests …`);
      audit(user, 'run.stop', 'run', run.runId, { computer: run.computer }); notifyRuns();
      return sendJson(res, 200, { ok: true });
    }
    // SIGINT first, like Ctrl+C: Playwright closes the tests and still writes the summary and the report. If it has
    // not ended after 30 s it is ended for good (audit 1-Dec-2026: a plain kill skipped the summary)
    run.child.kill('SIGINT');
    run.forceStop = setTimeout(() => {
      if (run.closed) return;
      run.log.push('Playwright did not stop within 30 s: ended for good.');
      try { run.child.kill('SIGTERM'); } catch { /* gone */ }
      setTimeout(() => { if (!run.closed) try { run.child.kill('SIGKILL'); } catch { /* gone */ } }, 15_000).unref();
    }, 30_000);
    run.forceStop.unref();
    run.log.push(`Stopped by ${user.name || 'a tester'}: closing the tests …`);
    audit(user, 'run.stop', 'run', run.runId); notifyRuns();
  }
  sendJson(res, 200, { ok: true });
});

/** Counts finished cases from the Playwright list output ("ok 3 …", "x 4 …", "- 5 …"). */
function progressOf(run) {
  const done = run.log.filter((l) => /^\s*(ok|x|✓|✘|-)\s+\d+\s/.test(l) && !/\[start\]/.test(l));   // not the lanes' start marker
  return { done: done.length, passed: done.filter((l) => /^\s*(ok|✓)/.test(l)).length, failed: done.filter((l) => /^\s*(x|✘)/.test(l)).length, total: run.selected.length,
    current: run.status === 'running' ? run.selected[done.length] || null : null };
}

/**
 * A run as the pages may see it: without the process, the log (sent separately) and the run's own key. The key
 * (on-demand test data saves) never leaves the server: anyone who can see the run list could otherwise save a
 * login or test data into that tester's account (audit 1-Dec-2026).
 */
function publicRun({ child, log, runToken, addLog, finish, forceStop, ...r }) { return r; }

/** All runs of this session (running first), with progress — for the Runs screen. */
const finishedSummaries = new Map();   // runId → summary.json of a finished run (read from disk once)
function summaryOf(r) {
  if (r.status === 'running') return null;
  if (finishedSummaries.has(r.runId)) return finishedSummaries.get(r.runId);
  const sf = path.join(ROOT, r.runDir, 'summary.json');
  if (!fs.existsSync(sf)) return null;                       // not written yet: look again next time
  let summary;
  try { summary = JSON.parse(fs.readFileSync(sf, 'utf8')); }
  catch { return null; }                                     // half written (a stopped run): look again next time
  finishedSummaries.set(r.runId, summary);
  return summary;
}
function runList() {
  return [...runs.values()].map((run) => { const r = publicRun(run); return { ...r, progress: progressOf(run), lastLines: run.log.slice(-3), summary: summaryOf(r) }; })
    .sort((a, b) => (a.status === 'running' ? -1 : 0) - (b.status === 'running' ? -1 : 0) || b.started.localeCompare(a.started));
}
route('GET', '/api/runs', 'signed-in', ({ res }) => sendJson(res, 200, runList()));

// Runs screen, live (1-Dec-2026): the server sends the run list when a run starts, moves on or ends, instead
// of the page asking every 2 s. Nothing is sent while nothing runs. At most one message a second during a run.
const runStreams = new Set();          // open Runs screens (server-sent events)
let runsNotice = null; let lastRunsSent = '';
function notifyRuns() {
  if (!runStreams.size || runsNotice) return;
  runsNotice = setTimeout(() => {
    runsNotice = null;
    const data = JSON.stringify(runList());
    if (data === lastRunsSent) return;
    lastRunsSent = data;
    for (const res of runStreams) res.write(`data: ${data}\n\n`);
  }, 1000);
}
route('GET', '/api/runs/stream', 'signed-in', ({ req, res }) => {
  res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
  res.write(`retry: 3000\ndata: ${JSON.stringify(runList())}\n\n`);      // the list as it is now; reconnects after 3 s
  runStreams.add(res);
  req.on('close', () => runStreams.delete(res));
});
// a comment line now and then keeps idle connections open (shared on the network, sleeping laptops)
setInterval(() => { for (const res of runStreams) res.write(': still here\n\n'); }, 30_000).unref();
/** Ends the open Runs screens' connections (a restart waits for open connections: dashboard/server.js). */
function closeRunStreams() { for (const res of runStreams) res.end(); runStreams.clear(); }

// kept for older pages: status of the newest run
route('GET', '/api/status', 'signed-in', ({ res, query }) => {
  const run = query.run ? runs.get(query.run) : [...runs.values()].sort((a, b) => b.started.localeCompare(a.started))[0];
  if (!run) return sendJson(res, 200, { status: 'idle' });
  const r = { ...publicRun(run), log: run.log };        // the run's key stays on the server (publicRun)
  const from = Number(query.from || 0);
  const sf = path.join(ROOT, r.runDir, 'summary.json');
  const summary = r.status !== 'running' && fs.existsSync(sf) ? JSON.parse(fs.readFileSync(sf, 'utf8')) : null;
  sendJson(res, 200, { ...r, log: r.log.slice(from), logLength: r.log.length, summary });
});
route('GET', '/api/reports', 'signed-in', ({ res }) => sendJson(res, 200, listReports()));

// ---------- where the time went, and a before / after comparison (speed plan, Phase 0, 2-Dec-2026) ----------
// From a run's summary.json (reporters/summary-reporter.js writes each test's time per kind of work). With
// ?compare=<other run>: the same for that run, and the cases whose result differs between the two.
function readSummary(runId) {
  const id = String(runId || '');
  if (!/^[\w.+-]+$/.test(id)) return null;                     // a folder name in reports/, nothing else
  try { return JSON.parse(fs.readFileSync(path.join(REPORTS_DIR, id, 'summary.json'), 'utf8').replace(/^﻿/, '')); } catch { return null; }
}
function runTiming(runId) {
  const s = readSummary(runId);
  if (!s) return null;
  const modules = new Map(readAutomatedCases().map((c) => [c.id, require('../modules').moduleName(c.module)]));
  const tests = s.tests || [];
  const add = (into, t) => { for (const [k, v] of Object.entries(t || {})) into[k] = Math.round(((into[k] || 0) + v) * 10) / 10; return into; };
  const byModule = new Map();
  for (const t of tests) {
    const name = modules.get(t.id) || 'Other';
    const m = byModule.get(name) || { module: name, tests: 0, sec: 0, buckets: {} };
    m.tests++; m.sec = Math.round((m.sec + (t.durationSec || 0)) * 10) / 10; add(m.buckets, t.timing);
    byModule.set(name, m);
  }
  const wall = s.timing?.wallSec ?? (s.started && s.finished ? Math.round((new Date(s.finished) - new Date(s.started)) / 1000) : 0);
  return {
    id: String(runId), environment: s.environment, build: s.build, phase: s.phase, started: s.started, finished: s.finished,
    settings: s.settings || null, totals: s.totals || {}, tests: tests.length,
    wallSec: wall, testSec: Math.round(tests.reduce((a, t) => a + (t.durationSec || 0), 0)),
    hasTiming: tests.some((t) => t.timing),
    buckets: tests.reduce((a, t) => add(a, t.timing), {}),
    labels: require('../../reporters/summary-reporter').TIME_LABELS,
    byModule: [...byModule.values()].sort((a, b) => b.sec - a.sec),
    slowest: [...tests].sort((a, b) => (b.durationSec || 0) - (a.durationSec || 0)).slice(0, 10)
      .map((t) => ({ id: t.id, name: t.name, status: t.status, sec: t.durationSec, timing: t.timing || {} })),
    results: Object.fromEntries(tests.filter((t) => t.id).map((t) => [t.id, { status: t.status, sec: t.durationSec, name: t.name }])),
  };
}
route('GET', '/api/run-timing', 'signed-in', ({ res, query }) => {
  const run = runTiming(query.run);
  if (!run) throw new HttpError(404, 'This run has no summary yet (it is still going, or it was stopped before Playwright wrote one).');
  let compare = null; let differences = null;
  if (query.compare) {
    compare = runTiming(query.compare);
    if (!compare) throw new HttpError(404, 'The run to compare with has no summary.');
    const ids = Object.keys(run.results); const other = Object.keys(compare.results);
    const same = ids.filter((id) => compare.results[id]);
    differences = {
      sameCases: same.length,
      onlyInRun: ids.filter((id) => !compare.results[id]).length,
      onlyInCompare: other.filter((id) => !run.results[id]).length,
      // a result that changed between the two runs: Phase 1 must not change any pass / fail (speed plan)
      changed: same.filter((id) => run.results[id].status !== compare.results[id].status)
        .map((id) => ({ id, name: run.results[id].name, run: run.results[id].status, compare: compare.results[id].status })),
      // the same cases only: seconds here and there
      sameCasesSec: { run: Math.round(same.reduce((a, id) => a + (run.results[id].sec || 0), 0)), compare: Math.round(same.reduce((a, id) => a + (compare.results[id].sec || 0), 0)) },
    };
  }
  const slim = (r) => { if (!r) return r; const { results, ...rest } = r; return rest; };
  sendJson(res, 200, { run: slim(run), compare: slim(compare), differences });
});

// report files (HTML report, screenshots, summary, traces) — a real tester only, never a Guest who picked nobody:
// failure traces hold what the test typed, the password included (audit 1-Dec-2026)
route('GET', '/reports/.+', 'signed-in', ({ res, url, user }) => {
  if (!user?.id) return sendJson(res, 401, { error: 'Pick yourself as the tester in Test Lab first: run reports are for testers only.' });
  const file = safeDecode(url.pathname.slice('/reports/'.length));
  if (file === null) return sendJson(res, 400, { error: 'This address is not valid.' });
  return sendFile(res, REPORTS_DIR, file);
});

// ---------- runs started outside Test Lab: VS Code, a terminal (tester's report, 30-Nov-2026) ----------
// Test Lab stores its own runs when they finish (above). A run started in VS Code or with "npm run smoke" only
// writes its report folder, so its failures never reached Failed cases. Test Lab now looks every few seconds for
// a new or changed summary.json and stores it the same way: the results, the failures in Failed cases, and their
// screenshot / recording. Safe to repeat: a result is stored once per run and case.
const seenSummaries = new Map();   // report folder → time its summary.json was last written
function importOutsideRuns({ remember = false } = {}) {
  if (!fs.existsSync(REPORTS_DIR)) return 0;
  let stored = 0;
  for (const d of fs.readdirSync(REPORTS_DIR, { withFileTypes: true })) {
    if (!d.isDirectory() || runs.has(d.name)) continue;            // Test Lab's own runs are stored when they finish
    if (fs.existsSync(path.join(REPORTS_DIR, d.name, 'runner.json'))) continue;   // a tester's computer's run: stored when it says it finished
    let written;
    try { written = fs.statSync(path.join(REPORTS_DIR, d.name, 'summary.json')).mtimeMs; } catch { continue; }
    if (seenSummaries.get(d.name) === written) continue;
    seenSummaries.set(d.name, written);
    if (remember) continue;                                           // at start-up: already imported by importAll
    try { stored += storeRunResults(d.name, 'VS Code or a terminal'); } catch (err) { console.error(`Could not store run ${d.name}:`, err.message); }
  }
  return stored;
}
/**
 * Results of runs that are still going (Test Lab's own and VS Code / terminal runs): the reporter rewrites
 * live.json after each test, and each new result is stored at once — a failure reaches Failed cases while the
 * run goes on (tester's request, 1-Dec-2026). Stops for a run as soon as its summary.json exists.
 */
const seenLive = new Map();   // report folder → time its live.json was last read
function importLiveResults() {
  if (!fs.existsSync(REPORTS_DIR)) return 0;
  let stored = 0;
  for (const d of fs.readdirSync(REPORTS_DIR, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    let written;
    try { written = fs.statSync(path.join(REPORTS_DIR, d.name, 'live.json')).mtimeMs; } catch { continue; }
    if (seenLive.get(d.name) === written) continue;
    seenLive.set(d.name, written);
    if (fs.existsSync(path.join(REPORTS_DIR, d.name, 'summary.json'))) continue;   // finished: stored from its summary
    const own = runs.get(d.name);
    try {
      const n = storeRunResults(d.name, own ? own.startedBy : 'VS Code or a terminal', { live: true });
      if (own) own.liveStored = (own.liveStored || 0) + n;
      stored += n;
    } catch (err) { console.error(`Could not store the live results of run ${d.name}:`, err.message); }
  }
  return stored;
}

/** Starts looking for runs started outside Test Lab (dashboard/server.js). Every 10 s; TESTLAB_IMPORT_SECONDS for checks.
 *  Results of runs still going are read every 3 s (or TESTLAB_IMPORT_SECONDS when it is shorter). */
function startOutsideRunImport() {
  importOutsideRuns({ remember: true });
  const every = Math.max(1, Number(process.env.TESTLAB_IMPORT_SECONDS) || 10);
  setInterval(() => importOutsideRuns(), every * 1000).unref();
  setInterval(() => importLiveResults(), Math.min(every, 3) * 1000).unref();
  return every;
}

/** Runs still going (a code-change restart waits for them: dashboard/server.js). */
function runningRuns() { return [...runs.values()].filter((r) => !r.closed); }   // stopped but still closing counts too

/** A run given to a tester's computer (Test Lab Runner), while Test Lab knows it (server/runners.js). */
function remoteRun(runId) { const r = runs.get(runId); return r && r.runnerId ? r : null; }

/** The running run that owns this key (on-demand test data saves), or null. */
function runByToken(token) { return token ? [...runs.values()].find((r) => r.status === 'running' && r.runToken === token) || null : null; }

module.exports = { remoteRun, notifyRuns, extraLoginNames, EXTRA_LOGINS, readAutomatedCases, listReports, storeRunResults, startRun, automatedIdSet, withStates, startOutsideRunImport, runningRuns, stepCases, runnableCases, runnableIdSet, freshDotEnv, runByToken, testerLoginsFor, runLoginsOf, closeRunStreams, publicRun, warnAboutCleanup };
