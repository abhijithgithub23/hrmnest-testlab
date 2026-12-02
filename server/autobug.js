// ------------------------------------------------------------------
// UPDATED 29-Nov (later): failures are NOT turned into bugs automatically any more.
// They go to the "Failed cases" review list; the tester chooses Create bug / Try to
// reproduce / Dismiss. bugFromFailure() below is what "Create bug" runs.
//
// Failed test case → bug in Bug Retesting + case in the Regression suite.
// Tester's rule (29-Nov-2026): "failed testcases directly go to bug creation …
// related testcases automatically in the regression suite, no duplication".
//
// For every FAILED result (automated run or manual execution):
//   1. the case exists in test_cases (automated cases are registered from the spec files)
//   2. one bug per case, never two:
//        • an OPEN bug already linked to the case  → updated (failure count, last failure)
//        • a bug that was VERIFIED                 → reopened (retest "Reopened", back in Bug Retesting)
//        • no bug yet                              → a new local bug (source 'auto', no ADO id)
//   3. the case is linked to the bug and added to the Regression suite if it is not there
//
// Failures whose type is in the setting autobug.skipTypes (default: Environment issue,
// Test-data issue, Automation script failure) do NOT create bugs — one server outage
// would otherwise create hundreds of false bugs. Change it in Settings.
// Nothing here writes to ADO (ADO writes always need the tester's yes per bug).
// ------------------------------------------------------------------
const { all, get, run, setting, settingList } = require('./db');
const { lastRetest, lastVerified, NEW_CASE_STATE, isBaselineCase, recordNewCase, changeCaseStates } = require('./workflow');
const { evidenceOf, ensureFailureEvidence, linkAttachments } = require('./evidence');

// ---- one-time additions (safe to repeat) ----
for (const sql of [
  'ALTER TABLE bugs ADD COLUMN origin_case_id TEXT',
  'ALTER TABLE bugs ADD COLUMN occurrences INTEGER DEFAULT 1',
  'ALTER TABLE bugs ADD COLUMN last_failed_at TEXT',
  'ALTER TABLE bugs ADD COLUMN last_failed_env TEXT',
  'ALTER TABLE bugs ADD COLUMN last_failed_build TEXT',
  'ALTER TABLE bugs ADD COLUMN failure_type TEXT',
  // 30-Nov-2026: "Create bug" fills the expected and actual result as their own fields
  "ALTER TABLE bugs ADD COLUMN expected_result TEXT DEFAULT ''",
  "ALTER TABLE bugs ADD COLUMN actual_result TEXT DEFAULT ''",
  // 1-Dec-2026: the data the bug was found with (who the failing run signed in as, per role, with the
  // organisation; usernames only) — a retest can use the same data or the tester's current data
  "ALTER TABLE bugs ADD COLUMN found_logins TEXT DEFAULT ''",
  // … and the data an automated retest ran with
  "ALTER TABLE retests ADD COLUMN run_logins TEXT DEFAULT ''",
  // 1-Dec-2026: the team's bug report template (Bug ID, Module, Feature, Summary, Steps, Expected, Actual,
  // Severity, Priority, Environment, Build, Browser, Status, Reported By / Date, Attachment, Remarks)
  "ALTER TABLE bugs ADD COLUMN feature TEXT DEFAULT ''",
  "ALTER TABLE bugs ADD COLUMN browser TEXT DEFAULT ''",
  "ALTER TABLE bugs ADD COLUMN reported_by TEXT DEFAULT ''",
  "ALTER TABLE bugs ADD COLUMN remarks TEXT DEFAULT ''",
]) { try { run(sql); } catch { /* column already there */ } }
run("INSERT OR IGNORE INTO settings (key, value) VALUES ('autobug.enabled', 'on')");
run("INSERT OR IGNORE INTO settings (key, value) VALUES ('autobug.skipTypes', 'Environment issue, Test-data issue, Automation script failure')");

// ---- tester's rule (29-Nov, later the same day): "when test cases fail, inform the tester first;
//      create the bug or try to reproduce only after permission". Failures therefore go to a
//      review list; bugFromFailure() runs only when the tester chooses "Create bug". ----
run(`CREATE TABLE IF NOT EXISTS failure_reviews (
  id INTEGER PRIMARY KEY, case_id TEXT NOT NULL, environment TEXT, build TEXT, build_id INTEGER,
  run_id TEXT, source TEXT, actual TEXT, expected TEXT, failure_type TEXT, occurrences INTEGER DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'new',            -- new | reproducing | bug | dismissed
  repro_run_id TEXT, repro_result TEXT,          -- 'reproduced' | 'not reproduced' | ''
  bug_id INTEGER, decided_by TEXT, decided_at TEXT, decision_note TEXT,
  created_at TEXT DEFAULT (datetime('now')), last_seen_at TEXT DEFAULT (datetime('now')))`);
// the actions the automated test performed (JSON list), used as reproduction steps on "Create bug"
try { run("ALTER TABLE failure_reviews ADD COLUMN steps TEXT DEFAULT ''"); } catch { /* already there */ }
// who the failing run signed in as, per role, with the organisation (JSON list; usernames only) — 1-Dec-2026:
// when a failure comes from the data (wrong organisation, old login), the tester sees it and reruns with other data
try { run("ALTER TABLE failure_reviews ADD COLUMN run_logins TEXT DEFAULT ''"); } catch { /* already there */ }
// the browser of the failing run (bug report template "Browser") — added here, after the table exists
try { run("ALTER TABLE failure_reviews ADD COLUMN browser TEXT DEFAULT ''"); } catch { /* already there */ }
// earlier runs of a failure that was reproduced (JSON list, newest first): the line itself shows the latest run
try { run("ALTER TABLE failure_reviews ADD COLUMN earlier_runs TEXT DEFAULT ''"); } catch { /* already there */ }

const OPEN = "('new', 'reproducing')";

/**
 * Records a failed result for the tester's decision. One OPEN entry per case and server:
 * a repeat failure updates it (count, latest actual result) instead of adding a second line.
 */
function recordFailure(f) {
  const env = String(f.environment || '').toLowerCase();
  const open = get(`SELECT * FROM failure_reviews WHERE case_id = ? AND lower(environment) = ? AND status IN ${OPEN} ORDER BY id DESC LIMIT 1`, f.caseId, env);
  const steps = Array.isArray(f.steps) && f.steps.length ? JSON.stringify(f.steps.slice(0, 60)) : '';
  const browser = String(f.browser || '');                        // the browser the failing run used
  const logins = Array.isArray(f.logins) && f.logins.length
    ? JSON.stringify(f.logins.map((l) => ({ role: l.role, username: l.username, name: l.name || '', organisation: l.organisation || '', source: l.source || '' })))
    : '';
  if (open) {
    // the latest failure wins: its actual result, expected result, steps and logins describe the bug best
    run(`UPDATE failure_reviews SET occurrences = occurrences + 1, actual = ?, expected = COALESCE(NULLIF(?, ''), expected), steps = COALESCE(NULLIF(?, ''), steps),
           run_logins = ?, browser = ?, failure_type = ?, build = ?, build_id = ?, run_id = ?, source = ?, last_seen_at = datetime('now') WHERE id = ?`,
      String(f.actual || '').slice(0, 2000), String(f.expected || '').slice(0, 1000), steps, logins, browser, f.failureType || '', f.build || '', f.buildId || null, f.runId || '', f.source || '', open.id);
    return { reviewId: open.id, action: 'updated' };
  }
  const info = run(`INSERT INTO failure_reviews (case_id, environment, build, build_id, run_id, source, actual, expected, failure_type, steps, run_logins, browser)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, f.caseId, env, f.build || '', f.buildId || null, f.runId || '', f.source || '',
  String(f.actual || '').slice(0, 2000), String(f.expected || '').slice(0, 1000), f.failureType || '', steps, logins, browser);
  return { reviewId: info.lastInsertRowid, action: 'new' };
}

/** A reproduce run finished: store whether the failure came back. Returns true when the result belonged to a reproduce. */
function recordReproduce(runId, caseId, status, rerun = {}) {
  const r = get("SELECT * FROM failure_reviews WHERE repro_run_id = ? AND case_id = ? AND status = 'reproducing'", runId, caseId);
  if (!r) return false;
  const result = status === 'Fail' ? 'reproduced' : status === 'Pass' ? 'not reproduced' : `not finished (${status})`;
  run("UPDATE failure_reviews SET status = 'new', repro_result = ? WHERE id = ?", result, r.id);
  if (status === 'Fail') {
    // Reproduced (tester's request, 1-Dec-2026): the line now describes the RERUN — its actual result, steps,
    // the data it ran with ("Ran as"), browser and build — so "Create bug" reports what was just reproduced.
    // The earlier run's details are kept in the line's history (earlier_runs), newest first.
    let earlier = []; try { earlier = JSON.parse(r.earlier_runs || '[]'); } catch { /* none */ }
    earlier.unshift({ run_id: r.run_id, build: r.build, actual: r.actual, run_logins: r.run_logins || '', browser: r.browser || '', at: r.last_seen_at });
    const steps = Array.isArray(rerun.steps) && rerun.steps.length ? JSON.stringify(rerun.steps.slice(0, 60)) : '';
    const logins = Array.isArray(rerun.logins) && rerun.logins.length
      ? JSON.stringify(rerun.logins.map((l) => ({ role: l.role, username: l.username, name: l.name || '', organisation: l.organisation || '', source: l.source || '' }))) : '';
    run(`UPDATE failure_reviews SET occurrences = occurrences + 1, actual = COALESCE(NULLIF(?, ''), actual), expected = COALESCE(NULLIF(?, ''), expected),
           steps = COALESCE(NULLIF(?, ''), steps), run_logins = COALESCE(NULLIF(?, ''), run_logins), browser = COALESCE(NULLIF(?, ''), browser),
           failure_type = COALESCE(NULLIF(?, ''), failure_type), build = COALESCE(NULLIF(?, ''), build), build_id = COALESCE(?, build_id),
           run_id = ?, earlier_runs = ?, last_seen_at = datetime('now') WHERE id = ?`,
    String(rerun.actual || '').slice(0, 2000), String(rerun.expected || '').slice(0, 1000), steps, logins, String(rerun.browser || ''),
    rerun.failureType || '', rerun.build && rerun.build !== 'not read' ? rerun.build : '', rerun.buildId ?? null, runId, JSON.stringify(earlier.slice(0, 10)), r.id);
  }
  return true;
}

/** Tester chose "Create bug" for a review entry. */
function decideBug(reviewId, user, { regressionChoice } = {}) {
  const r = get('SELECT * FROM failure_reviews WHERE id = ?', reviewId);
  if (!r) return { error: 'Not found.' };
  if (r.status === 'bug') return { action: 'already', bugId: r.bug_id };
  // Evidence is mandatory (tester's rule, 30-Nov-2026): no bug without a screenshot or recording of the failure
  ensureFailureEvidence(r);
  const evidence = evidenceOf('failure', r.id);
  if (!evidence.length) return { action: 'needs-evidence', why: `${r.case_id} has no screenshot or recording yet — add one with 📎 first.` };
  let steps = [];
  try { steps = r.steps ? JSON.parse(r.steps) : []; } catch { /* older entry without steps */ }
  // the review line stores the server in lower case; bugs and retests show it as US13 / US3 / PRODUCTION
  const out = bugFromFailure({ caseId: r.case_id, environment: String(r.environment || '').toUpperCase(), build: r.build, buildId: r.build_id, actual: r.actual,
    expected: r.expected, steps, failureType: r.failure_type, runId: r.run_id, source: r.source, userId: user.id, userName: user.name, force: true,
    logins: r.run_logins || '', browser: r.browser || '' });
  if (out.bugId) {
    run("UPDATE failure_reviews SET status = 'bug', bug_id = ?, decided_by = ?, decided_at = datetime('now') WHERE id = ?", out.bugId, user.name, reviewId);
    out.evidence = linkAttachments(evidence.map((a) => a.id), 'bug', out.bugId);   // saved with the bug report
    // a NEW bug gets its regression case now if the tester chose one (an existing bug already has one, or gets it at Retest)
    if (out.action === 'created') Object.assign(out, regressionCaseFor(out.bugId, regressionChoice || 'later', user.id));
  }
  return out;
}

/** Tester chose "Dismiss" (not a product bug). */
function decideDismiss(reviewId, user, note) {
  run("UPDATE failure_reviews SET status = 'dismissed', decided_by = ?, decided_at = datetime('now'), decision_note = ? WHERE id = ?", user.name, String(note || '').slice(0, 300), reviewId);
}

const PHASE_SUITE = { smoke: 'Smoke', sanity: 'Sanity', regression: 'Regression', e2e: 'E2E' };
const SEVERITY = { P0: 'High', P1: 'Medium', P2: 'Low' };

/**
 * Adds automated cases (from the spec files) that are missing in test_cases, and puts each in its phase suite.
 * Approval flow (30-Nov-2026): an automated case that existed on 30-Nov (config/approval-baseline.json) starts
 * Active; a NEW automated test starts as Awaiting approval and does not run until a reviewer approves it.
 * A case that was Approved while it had no automated test becomes Active as soon as its test appears.
 */
function registerAutomatedCases(cases) {
  let added = 0;
  const automatedIds = new Set(cases.map((c) => c.id));
  for (const c of cases) {
    const name = c.moduleName || c.module;            // the module name as HRMNest shows it
    // the testing type comes only from the test's own tag (@smoke, @sanity, @regression, @e2e) — never guessed
    const typeTag = c.tags.find((t) => PHASE_SUITE[t]);
    const suite = typeTag ? get('SELECT id FROM suites WHERE kind = ? ORDER BY id LIMIT 1', PHASE_SUITE[typeTag]) : null;
    const existing = get('SELECT state FROM test_cases WHERE case_id = ?', c.id);
    if (!existing) {
      const state = isBaselineCase(c.id) ? 'active' : NEW_CASE_STATE;
      // a NEW test joins its suite only when approved (requested_suites); without a tag the reviewer chooses the type
      run(`INSERT INTO test_cases (case_id, module, scenario, priority, test_type, automation_ref, state, requested_suites, source)
           VALUES (?, ?, ?, 'P1', ?, ?, ?, ?, 'automation')`, c.id, name, c.name, c.tags.includes('negative') ? 'Negative' : 'Positive', c.file, state,
      state === NEW_CASE_STATE && suite ? String(suite.id) : '');
      if (state === NEW_CASE_STATE) recordNewCase(c.id, state, `New automated test found in ${c.file}`, null);
      added++;
    } else {
      // keep every automated case under the real HRMNest module name (also older imported cases)
      run('UPDATE test_cases SET module = ? WHERE case_id = ? AND module IS NOT ?', name, c.id, name);
      if (existing.state === 'approved') {
        changeCaseStates([c.id], 'active', `Its automated test was added (${c.file}); it was approved earlier`, { id: null, name: 'Test Lab' }, automatedIds);
      }
    }
    if (!suite) continue;
    const now = get('SELECT state FROM test_cases WHERE case_id = ?', c.id).state;
    if (now === NEW_CASE_STATE || now === 'proposed') {
      // not approved yet: remember the type, the case joins the suite on approval
      run("UPDATE test_cases SET requested_suites = ? WHERE case_id = ? AND COALESCE(requested_suites, '') = ''", String(suite.id), c.id);
    } else {
      run("INSERT OR IGNORE INTO suite_cases (suite_id, case_id, reason_added) VALUES (?, ?, 'Automated case')", suite.id, c.id);
    }
  }
  return added;
}

/** Should this failure create / update a bug? */
function eligible(failureType) {
  if (setting('autobug.enabled').toLowerCase() === 'off') return { ok: false, why: 'automatic bugs are switched off in Settings' };
  const type = String(failureType || '').toLowerCase();
  const skip = settingList('autobug.skipTypes').find((s) => s && type.startsWith(s));
  return skip ? { ok: false, why: `failure type "${failureType}" is not a product bug (setting autobug.skipTypes)` } : { ok: true };
}

/** The bug already tracking this case: open first, then one that was verified (to reopen). */
function existingBugFor(caseId) {
  const bugs = all(`SELECT b.* FROM bugs b JOIN bug_cases bc ON bc.bug_id = b.id WHERE bc.case_id = ?
                    ORDER BY (b.origin_case_id = ?) DESC, b.id DESC`, caseId, caseId);
  const isVerified = (b) => { const v = lastVerified(b.id); const l = lastRetest(b.id); return !!v && (!l || l.result === 'Verified'); };
  return bugs.find((b) => !isVerified(b)) ? { bug: bugs.find((b) => !isVerified(b)), state: 'open' }
    : bugs[0] ? { bug: bugs[0], state: 'verified' } : null;
}

/**
 * Steps to reproduce for a bug: where it failed, the preconditions, then the steps.
 * The case's written steps are used when it has them (manual cases); otherwise the actions the
 * automated test performed in the failing run (recorded by reporters/summary-reporter.js).
 */
function reproText(tc, f, where) {
  const written = String(tc.steps || '').trim();
  const recorded = Array.isArray(f.steps) ? f.steps.filter(Boolean) : [];
  const steps = written || (recorded.length ? recorded.map((s, i) => (/^…/.test(s) ? s : `${i + 1}. ${s}`)).join('\n') : `1. Run test case ${f.caseId}${tc.automation_ref ? ` (its automated test: ${tc.automation_ref})` : ''}. The failing run recorded no individual steps.`);
  return [
    `Server: ${where || '—'}`,
    `Test case: ${f.caseId} — ${tc.scenario}`,
    '',
    'Preconditions:',
    String(tc.preconditions || '').trim() || (f.source === 'manual' ? '—' : 'Signed in to HRMNest with the run\'s test login.'),
    '',
    `Steps to reproduce${!written && recorded.length ? ' (the actions of the automated test in the failing run)' : ''}:`,
    steps,
  ].join('\n');
}

/**
 * Handles one failed result. f = { caseId, environment, build, buildId, actual, expected, failureType, runId, source, userId, userName }
 * Returns { action: 'created' | 'updated' | 'reopened' | 'skipped', bugId?, regression: 'added' | 'already there', why? }
 */
function bugFromFailure(f) {
  // f.force = the tester chose "Create bug" (their decision overrides the skip list)
  const e = f.force ? { ok: true } : eligible(f.failureType);
  if (!e.ok) return { action: 'skipped', why: e.why };
  const tc = get('SELECT * FROM test_cases WHERE case_id = ?', f.caseId);
  if (!tc) return { action: 'skipped', why: `case ${f.caseId} is not in Test Lab` };
  const when = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const where = `${String(f.environment || '').toUpperCase()} ${f.build || ''}`.trim();
  const found = existingBugFor(f.caseId);
  let bugId; let action;

  // no vague fill-ins (language standard): say plainly what is missing and where to find the facts
  const expected = String(f.expected || tc.expected || '').trim()
    || `Not written yet: test case ${f.caseId} has no expected result. Add it here before the bug is pushed to ADO.`;
  const actual = String(f.actual || '').trim()
    || `Not recorded: the ${f.source === 'manual' ? 'tester' : 'automated test'} gave no actual result. The screenshot or recording shows what happened.`;
  if (found && found.state === 'open') {
    bugId = found.bug.id; action = 'updated';
    // keep the bug's actual result current (the latest failure); fill expected / steps when the bug had none
    run(`UPDATE bugs SET occurrences = COALESCE(occurrences, 1) + 1, last_failed_at = ?, last_failed_env = ?, last_failed_build = ?, failure_type = ?,
           actual_result = ?, expected_result = COALESCE(NULLIF(expected_result, ''), ?), repro_steps = COALESCE(NULLIF(repro_steps, ''), ?)
         WHERE id = ?`, when, f.environment || '', f.build || '', f.failureType || '', actual, expected, reproText(tc, f, where), bugId);
  } else if (found && found.state === 'verified') {
    bugId = found.bug.id; action = 'reopened';
    run(`INSERT INTO retests (bug_id, case_id, build_id, environment, tester_id, result, actual_result, remarks)
         VALUES (?, ?, ?, ?, ?, 'Reopened', ?, ?)`, bugId, f.caseId, f.buildId || null, f.environment || '', f.userId || null,
    String(f.actual || '').slice(0, 2000), `Failed again in ${f.source === 'manual' ? 'a manual execution' : `automated run ${f.runId || ''}`} on ${where} — reopened automatically.`);
    run('UPDATE bugs SET occurrences = COALESCE(occurrences, 1) + 1, last_failed_at = ?, last_failed_env = ?, last_failed_build = ?, failure_type = ?, actual_result = ? WHERE id = ?',
      when, f.environment || '', f.build || '', f.failureType || '', actual, bugId);
  } else {
    action = 'created';
    // the prefix says how the case failed: [Manual] for a tester's execution, [Auto] for an automated run (tester, 30-Nov-2026)
    const title = `${f.source === 'manual' ? '[Manual]' : '[Auto]'} ${f.caseId} failed — ${tc.scenario}`.slice(0, 250);
    // what was tested, where, how it was found, and what went wrong (language standard, section 4)
    const description = [
      `What was tested: ${tc.scenario} (test case ${f.caseId}${tc.module ? `, module ${tc.module}` : ''}).`,
      `Where: ${where || 'server not recorded'}, ${f.source === 'manual' ? `run by hand by ${f.userName || 'a tester'}` : `automated run ${f.runId || ''}`.trim()}.`,
      `What went wrong: ${actual}`,
      f.failureType ? `Failure type: ${f.failureType}` : '',
      `Created by Test Lab when ${f.userName || 'a tester'} chose "Create bug" on Failed cases. It is not in ADO yet: it goes there only when a tester pushes it.`,
    ].filter(Boolean).join('\n');
    const info = run(`INSERT INTO bugs (title, description, repro_steps, expected_result, actual_result, module, severity, priority, found_in_build, source, origin_case_id, occurrences, last_failed_at, last_failed_env, last_failed_build, failure_type)
                      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'auto', ?, 1, ?, ?, ?, ?)`,
    title, description, reproText(tc, f, where), expected, actual, tc.module || '', SEVERITY[tc.priority] || 'Medium', tc.priority || 'P1',
    f.build || '', f.caseId, when, f.environment || '', f.build || '', f.failureType || '');
    bugId = info.lastInsertRowid;
  }
  // a dismissed bug whose case fails again is back in Bug Retesting (2-Dec-2026)
  if (action !== 'created') run('UPDATE bugs SET dismissed_at = NULL, dismissed_by = NULL WHERE id = ? AND dismissed_at IS NOT NULL', bugId);
  // the data the bug was found with: set when the bug is created; an older bug without it gets it now
  if (f.logins) run("UPDATE bugs SET found_logins = ? WHERE id = ? AND COALESCE(found_logins, '') = ''", String(f.logins), bugId);
  // bug report template: Feature (from the test case), Browser (of the failing run), Reported By (the tester) — kept when already set
  run(`UPDATE bugs SET feature = COALESCE(NULLIF(feature, ''), ?), browser = COALESCE(NULLIF(browser, ''), ?), reported_by = COALESCE(NULLIF(reported_by, ''), ?) WHERE id = ?`,
    tc.feature || '', f.browser || '', f.userName || '', bugId);

  run('INSERT OR IGNORE INTO bug_cases (bug_id, case_id, linked_by) VALUES (?, ?, ?)', bugId, f.caseId, f.userId || null);
  // The failed case stays in its own section (e.g. Smoke) — it is linked to the bug, not moved to Regression.
  // The bug's REGRESSION case is a similar case or one created from the bug (decideBug's choice, or at Retest).
  // Tester's rule, 1-Dec-2026.
  return { action, bugId, regression: 'the failed case stays in its own section' };
}

/**
 * The bug's regression case, chosen with "Create bug" (tester's rule, 1-Dec-2026):
 *   'case:<ID>' — link a similar existing case (it joins Regression; after approval when it is still waiting)
 *   'new'       — create a test case from the bug (testing type Regression; it waits in Approvals)
 *   'later'     — nothing now; chosen at Retest
 */
function regressionCaseFor(bugId, choice, userId) {
  const { regressionForBug, createCaseFromBug } = require('./workflow');
  const bug = get('SELECT * FROM bugs WHERE id = ?', bugId);
  if (!bug || !choice || choice === 'later') return { regressionCase: null, regression: 'regression case: chosen later, at Retest' };
  if (choice === 'new') {
    const caseId = createCaseFromBug(bug, { module: bug.module, scenario: `Bug L${bug.id} does not happen again: ${String(bug.title || '').replace(/^\[(Auto|Manual)\]\s*/, '')}`,
      steps: bug.repro_steps, expected: bug.expected_result, priority: /^P[0-3]$/.test(bug.priority || '') ? bug.priority : 'P1' }, userId);
    return { regressionCase: caseId, regression: `${caseId} created from the bug — waits in Approvals, then appears in Regression` };
  }
  const caseId = String(choice).replace(/^case:/, '').trim().toUpperCase();
  if (!caseId || caseId === String(bug.origin_case_id || '').toUpperCase() || !get('SELECT 1 FROM test_cases WHERE case_id = ?', caseId)) {
    return { regressionCase: null, regression: `regression case ${caseId || '?'} not found — choose it at Retest` };
  }
  run('INSERT OR IGNORE INTO bug_cases (bug_id, case_id, linked_by) VALUES (?, ?, ?)', bug.id, caseId, userId || null);
  return { regressionCase: caseId, regression: `${caseId} linked — ${regressionForBug(caseId, bug, userId || null)}` };
}

module.exports = { registerAutomatedCases, bugFromFailure, eligible, recordFailure, recordReproduce, decideBug, decideDismiss, regressionCaseFor };
