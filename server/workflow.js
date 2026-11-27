// ------------------------------------------------------------------
// Testing rules in one place, so they are easy to read and check:
//  - which bugs need a retest in a build (the "next-build" rule)
//  - automatic Regression Suite update after a retest
//  - current verification state of a bug
// ------------------------------------------------------------------
const { all, get, run, settingList } = require('./db');

const RETEST_RESULTS = ['Verified', 'Reopened', 'Blocked', 'Unable to Test'];

/** The latest retest of a bug (any build), or null. */
function lastRetest(bugId) {
  return get('SELECT r.*, b.build_number FROM retests r LEFT JOIN builds b ON b.id = r.build_id WHERE r.bug_id = ? ORDER BY r.id DESC LIMIT 1', bugId) || null;
}

/** The latest *Verified* retest of a bug, or null. */
function lastVerified(bugId) {
  return get("SELECT r.*, b.build_number FROM retests r LEFT JOIN builds b ON b.id = r.build_id WHERE r.bug_id = ? AND r.result = 'Verified' ORDER BY r.id DESC LIMIT 1", bugId) || null;
}

/**
 * Should this bug be in the Retesting queue?
 * Yes when its ADO state means "ready for retest" (or it was reopened) AND
 *  - it has never been verified, or
 *  - ADO changed the bug after our last verification (new fix / reopen: newer revision), or
 *  - its state went back to an active / reopened state after verification, or
 *  - the latest retest was not Verified (Reopened, Blocked, Unable to Test).
 * Verified bugs therefore leave the queue in the next build, but come back
 * automatically when the bug is reopened or its fix changes.
 */
function retestDecision(bug) {
  const state = (bug.ado_state || '').toLowerCase();
  const ready = settingList('ado.states.readyForRetest').includes(state);
  const reopenedState = settingList('ado.states.reopened').includes(state);
  const closedState = settingList('ado.states.verified').includes(state);
  const verified = lastVerified(bug.id);
  const latest = lastRetest(bug.id);

  if (!verified) {
    if (latest) return { pending: true, reason: `Last retest: ${latest.result} (build ${latest.build_number || '?'})` };
    if (ready) return { pending: true, reason: 'New fix ready for retest' };
    if (bug.source !== 'ado' && !closedState) return { pending: true, reason: 'Not retested yet' };
    return { pending: false, reason: `State "${bug.ado_state || 'unknown'}" is not ready for retest` };
  }
  if (latest && latest.result !== 'Verified') return { pending: true, reason: `Last retest ${latest.result} after an earlier verification` };
  if ((bug.ado_rev || 0) > (verified.ado_rev_at_retest || 0)) return { pending: true, reason: `Changed in ADO after verification (rev ${verified.ado_rev_at_retest} → ${bug.ado_rev})` };
  if (reopenedState && verified.ado_state_at_retest && verified.ado_state_at_retest.toLowerCase() !== state) {
    return { pending: true, reason: `Reopened in ADO (state "${bug.ado_state}") after verification` };
  }
  return { pending: false, reason: `Verified in build ${verified.build_number || '?'} on ${verified.created_at.slice(0, 10)}` };
}

/**
 * After a retest: make sure every related case is in the Regression suite.
 * Adds missing cases (with the reason) and never creates duplicate cases.
 * Returns a list of what happened, for the screen and the audit log.
 */
function updateRegressionSuite(bug, caseIds, buildLabel, userId) {
  const regression = get("SELECT id FROM suites WHERE kind = 'Regression' ORDER BY id LIMIT 1");
  const outcome = [];
  for (const caseId of caseIds) {
    const exists = get('SELECT 1 FROM suite_cases WHERE suite_id = ? AND case_id = ?', regression.id, caseId);
    if (exists) {
      outcome.push({ caseId, action: 'already in Regression — bug linked' });
    } else {
      run('INSERT INTO suite_cases (suite_id, case_id, reason_added, added_from_bug_id, added_by) VALUES (?, ?, ?, ?, ?)',
        regression.id, caseId, `Added from bug ${bug.ado_id || bug.id} retest in build ${buildLabel}`, bug.id, userId);
      outcome.push({ caseId, action: 'added to Regression' });
    }
    run('INSERT OR IGNORE INTO bug_cases (bug_id, case_id, linked_by) VALUES (?, ?, ?)', bug.id, caseId, userId);
  }
  return outcome;
}

/**
 * After a VERIFIED retest: add the bug's cases to the chosen suites (Regression and/or E2E).
 * Missing cases are added with the reason; cases already there are only linked — never copied.
 */
function addToSuites(bug, caseIds, buildLabel, userId, suiteKinds) {
  const outcome = [];
  for (const kind of suiteKinds) {
    const suite = get('SELECT id, name FROM suites WHERE kind = ? ORDER BY id LIMIT 1', kind);
    if (!suite) continue;
    for (const caseId of caseIds) {
      if (get('SELECT 1 FROM suite_cases WHERE suite_id = ? AND case_id = ?', suite.id, caseId)) {
        outcome.push({ caseId, action: `already in ${suite.name}` });
      } else {
        run('INSERT INTO suite_cases (suite_id, case_id, reason_added, added_from_bug_id, added_by) VALUES (?, ?, ?, ?, ?)',
          suite.id, caseId, `Added after bug ${bug.ado_id || bug.id} was verified in build ${buildLabel}`, bug.id, userId);
        outcome.push({ caseId, action: `added to ${suite.name}` });
      }
    }
  }
  return outcome;
}

/** Creates a test case from a bug (ID BUG-<ado id>, BUG-<ado id>-2, …). Returns the new case ID. */
function createCaseFromBug(bug, fields, userId) {
  const base = `BUG-${bug.ado_id || 'L' + bug.id}`;
  let caseId = base; let n = 2;
  while (get('SELECT 1 FROM test_cases WHERE case_id = ?', caseId)) caseId = `${base}-${n++}`;
  run(`INSERT INTO test_cases (case_id, module, feature, scenario, preconditions, steps, expected, priority, test_type, source, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Bug retest', ?, ?)`,
    caseId, fields.module || bug.module || '', '', fields.scenario || bug.title, fields.preconditions || '',
    fields.steps || bug.repro_steps || '', fields.expected || `The problem in bug ${bug.ado_id || bug.id} no longer happens.`,
    fields.priority || 'P1', `Created from bug ${bug.ado_id || bug.id}`, userId);
  run('INSERT OR IGNORE INTO bug_cases (bug_id, case_id, linked_by) VALUES (?, ?, ?)', bug.id, caseId, userId);
  return caseId;
}

/** Latest execution status of a case (optionally in one build). */
function latestStatus(caseId, buildId) {
  const row = buildId
    ? get('SELECT status FROM executions WHERE case_id = ? AND build_id = ? ORDER BY id DESC LIMIT 1', caseId, buildId)
    : get('SELECT status FROM executions WHERE case_id = ? ORDER BY id DESC LIMIT 1', caseId);
  return row?.status || 'Not Run';
}

module.exports = { RETEST_RESULTS, retestDecision, updateRegressionSuite, addToSuites, createCaseFromBug, lastRetest, lastVerified, latestStatus, all };
