// ------------------------------------------------------------------
// Testing rules in one place, so they are easy to read and check:
//  - which bugs need a retest in a build (the "next-build" rule)
//  - automatic Regression Suite update after a retest
//  - current verification state of a bug
//  - the test case lifecycle (Proposed → Awaiting approval → Approved → Active …) — Approvals
// ------------------------------------------------------------------
const { all, get, run, setting, settingList } = require('./db');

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
 * Bugs raised in Test Lab and pushed to ADO follow the tester's own rule instead (pushedBugDecision).
 */
function retestDecision(bug) {
  const state = (bug.ado_state || '').toLowerCase();
  const ready = settingList('ado.states.readyForRetest').includes(state);
  const reopenedState = settingList('ado.states.reopened').includes(state);
  const closedState = settingList('ado.states.verified').includes(state);
  const verified = lastVerified(bug.id);
  const latest = lastRetest(bug.id);

  if (bug.ado_pushed_by) return pushedBugDecision(bug, verified, latest);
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

/** True when this retest is Test Lab's record of a verification done in ADO itself (server/adoSync.js, verifyFromAdo). */
const isAdoVerification = (r) => !!r && r.result === 'Verified' && !r.tester_id && String(r.ado_update || '').includes('verified in ADO');

/**
 * A bug raised in Test Lab and pushed to ADO (tester's rule, 30-Nov-2026). ADO is the source of truth:
 *  - ADO states in "ado.states.pushedVerified" (UAT, Ready To Resolve, Closed, Verified) → Verified tab.
 *    A bug that reaches one of them in ADO without a retest here gets a "Verified in ADO" record
 *    (server/adoSync.js, verifyFromAdo), so the tab, the history and the Regression suite follow;
 *  - ADO states in "ado.states.pushedPending" (New, Active, Ready To Work, QA) → Pending retests: a verified
 *    bug comes back as soon as ADO moves it to one of them after the verification (ado_state_history);
 *  - any other ADO state leaves the bug where it is;
 *  - a retest in Test Lab still counts as usual (Reopened, Blocked, Unable to Test → pending).
 */
function pushedBugDecision(bug, verified, latest) {
  const adoNote = bug.ado_state ? ` · ADO: ${bug.ado_state}` : '';
  if (latest && latest.result !== 'Verified') return { pending: true, reason: `Last retest: ${latest.result} (build ${latest.build_number || '?'})${adoNote}` };
  if (!verified) return { pending: true, reason: `Not retested yet${adoNote}` };
  const pendingStates = settingList('ado.states.pushedPending');
  const back = all(`SELECT to_state FROM ado_state_history WHERE bug_id = ? AND datetime(seen_at) > datetime(?) ORDER BY id DESC`, bug.id, verified.created_at)
    .find((h) => pendingStates.includes(String(h.to_state).toLowerCase()));
  if (back) return { pending: true, reason: `Back in "${back.to_state}" in ADO after it was verified` };
  if (isAdoVerification(verified)) return { pending: false, reason: `Verified in ADO ("${verified.ado_state_at_retest}") on ${verified.created_at.slice(0, 10)}${adoNote}` };
  return { pending: false, reason: `Verified in build ${verified.build_number || '?'} on ${verified.created_at.slice(0, 10)}${adoNote}` };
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
  // The case the bug was FOUND with (e.g. a Smoke case) stays in its own section; only the bug's regression
  // case(s) — a similar case or one created from the bug — go to Regression (tester's rule, 1-Dec-2026)
  const original = String(bug.origin_case_id || '').toUpperCase();
  if (original && caseIds.some((c) => String(c).toUpperCase() === original)) {
    outcome.push({ caseId: original, action: 'stays in its own section (the case the bug was found with)' });
  }
  for (const kind of suiteKinds) {
    const suite = get('SELECT id, name FROM suites WHERE kind = ? ORDER BY id LIMIT 1', kind);
    if (!suite) continue;
    for (const caseId of caseIds.filter((c) => String(c).toUpperCase() !== original)) {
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
  // a new case: it waits for approval (see the approval flow below); its testing type is Regression,
  // so after approval it appears in the Regression suite and guards the fix on every build
  const regression = get("SELECT id FROM suites WHERE kind = 'Regression' ORDER BY id LIMIT 1");
  run(`INSERT INTO test_cases (case_id, module, feature, scenario, preconditions, steps, expected, priority, test_type, state, requested_suites, source, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'Bug retest', ?, ?, ?, ?)`,
    caseId, fields.module || bug.module || '', '', fields.scenario || bug.title, fields.preconditions || '',
    fields.steps || bug.repro_steps || '', fields.expected || bug.expected_result || `The problem in bug ${bug.ado_id || bug.id} no longer happens.`,
    fields.priority || 'P1', NEW_CASE_STATE, regression ? String(regression.id) : '', `Created from bug ${bug.ado_id || bug.id}`, userId);
  const creator = userId ? get('SELECT id, name FROM users WHERE id = ?', userId) : null;
  recordNewCase(caseId, NEW_CASE_STATE, `Created from bug ${bug.ado_id || bug.id}`, creator);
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

// ---------- test case lifecycle (Approvals, brought back 30-Nov-2026) ----------
// proposed           written, not yet checked by a reviewer
// awaiting-approval  automated and verified by its author; waiting for a reviewer
// approved           approved, not yet in the automated runs
// active             in the automated runs (only Active cases run, unless a tester asks
//                    for a verification run on the Runs page)
// needs-maintenance  the app changed and the automated test must be fixed; it does not run
// deferred           on hold by the tester's decision (e.g. rota, 2-Dec-2026); it does not run until made Active again
// retired            the feature is gone or the case is covered elsewhere
// Anyone may approve for now; every change is kept in case_state_history with the tester's name.
const CASE_STATES = ['proposed', 'awaiting-approval', 'approved', 'active', 'needs-maintenance', 'deferred', 'retired'];
const STATE_LABELS = {
  proposed: 'Proposed', 'awaiting-approval': 'Awaiting approval', approved: 'Approved',
  active: 'Active', 'needs-maintenance': 'Needs maintenance', deferred: 'Deferred', retired: 'Retired',
};
// The changes allowed from each state
const STATE_TRANSITIONS = {
  proposed: ['awaiting-approval', 'retired'],
  'awaiting-approval': ['approved', 'active', 'proposed', 'retired'],
  approved: ['active', 'needs-maintenance', 'deferred', 'retired'],
  active: ['needs-maintenance', 'deferred', 'retired'],
  'needs-maintenance': ['awaiting-approval', 'deferred', 'retired'],
  deferred: ['active', 'retired'],
  retired: ['proposed'],
};
// These changes need a reason, so the history explains them
const NEEDS_REASON = ['proposed', 'needs-maintenance', 'deferred', 'retired'];

/**
 * Changes the state of one or more cases, all or nothing (call inside a transaction).
 * automatedIds = Set of case IDs that have an automated test (only those can become Active).
 * Returns [{ caseId, from, to }]. Throws an Error naming the first case that cannot change.
 */
function changeCaseStates(caseIds, to, note, user, automatedIds) {
  if (!CASE_STATES.includes(to)) throw new Error(`Unknown state "${to}".`);
  const reason = String(note || '').trim();
  if (NEEDS_REASON.includes(to) && !reason) throw new Error(`Please give a reason for "${STATE_LABELS[to]}".`);
  const ids = [...new Set(caseIds.map((c) => String(c).trim().toUpperCase()).filter(Boolean))];
  if (!ids.length) throw new Error('Choose at least one test case.');
  const changes = ids.map((caseId) => {
    const tc = get('SELECT case_id, state FROM test_cases WHERE case_id = ?', caseId);
    if (!tc) throw new Error(`${caseId} is not in the case list.`);
    if (!STATE_TRANSITIONS[tc.state]?.includes(to)) throw new Error(`${caseId}: ${STATE_LABELS[tc.state] || tc.state} → ${STATE_LABELS[to]} is not an allowed change.`);
    if (to === 'active' && !automatedIds.has(caseId)) throw new Error(`${caseId} has no automated test yet, so it cannot become Active.`);
    return { caseId, from: tc.state, to };
  });
  for (const c of changes) {
    run("UPDATE test_cases SET state = ?, updated_at = datetime('now') WHERE case_id = ?", c.to, c.caseId);   // no new version; updated_at so the shared case files carry the change
    run('INSERT INTO case_state_history (case_id, from_state, to_state, changed_by, changed_by_name, note) VALUES (?, ?, ?, ?, ?, ?)',
      c.caseId, c.from, c.to, user?.id ?? null, user?.name ?? 'system', reason);
  }
  return changes;
}

// ---------- approval flow for NEW test cases (tester, 30-Nov-2026) ----------
// Existing cases are never touched: they stay Active. A case that is new to Test Lab
// (written in Test Lab, created from a bug, or a new automated test in the spec files)
// starts as Awaiting approval. The reviewer then either
//   Approves it  → Active   (it has an automated test: it now runs)
//                → Approved (no automated test yet: it becomes Active by itself once its test is added)
//   Sends it back → Proposed, with a reason; the author fixes it and sends it for approval again.
const NEW_CASE_STATE = 'awaiting-approval';
let baseline = null;
/** Automated case IDs that existed when the flow started (config/approval-baseline.json): they start Active. */
function isBaselineCase(caseId) {
  if (!baseline) {
    try { baseline = new Set(require('../config/approval-baseline.json').caseIds); } catch { baseline = new Set(); }
  }
  return baseline.has(caseId);
}

/** Records the first history line of a case that was just created. */
function recordNewCase(caseId, state, note, user) {
  run('INSERT INTO case_state_history (case_id, from_state, to_state, changed_by, changed_by_name, note) VALUES (?, ?, ?, ?, ?, ?)',
    caseId, '', state, user?.id ?? null, user?.name ?? 'Test Lab', note);
}

/** Suite ids of a case: where it is listed now, and the testing type chosen for it (joins on approval). */
function caseSuites(caseId) {
  const listed = all('SELECT suite_id FROM suite_cases WHERE case_id = ?', caseId).map((r) => r.suite_id);
  const requested = String(get('SELECT requested_suites FROM test_cases WHERE case_id = ?', caseId)?.requested_suites || '')
    .split(',').map(Number).filter(Boolean);
  return { listed, requested };
}

/**
 * "Approve" on the Approvals screen: every chosen case must be Awaiting approval.
 * Cases with an automated test become Active, the others Approved. All or nothing (call inside a transaction).
 * The case is then added under its testing type (Smoke / Sanity / Regression / E2E): the type chosen when it
 * was created, or — for a case without one — the type the reviewer picks now (suiteIds).
 */
function approveCases(caseIds, note, user, automatedIds, suiteIds = []) {
  const ids = [...new Set(caseIds.map((c) => String(c).trim().toUpperCase()).filter(Boolean))];
  if (!ids.length) throw new Error('Choose at least one test case.');
  const chosen = [].concat(suiteIds || []).map(Number).filter((id) => get('SELECT 1 FROM suites WHERE id = ?', id));
  const plan = ids.map((caseId) => {
    const tc = get('SELECT state FROM test_cases WHERE case_id = ?', caseId);
    if (!tc) throw new Error(`${caseId} is not in the case list.`);
    if (tc.state !== NEW_CASE_STATE) throw new Error(`${caseId} is ${STATE_LABELS[tc.state] || tc.state}, not waiting for approval.`);
    const { listed, requested } = caseSuites(caseId);
    const add = requested.length ? requested : listed.length ? [] : chosen;
    if (!add.length && !listed.length) throw new Error(`${caseId} has no testing type yet: choose Smoke, Sanity, Regression or E2E.`);
    return { caseId, add };
  });
  const withTest = ids.filter((id) => automatedIds.has(id));
  const withoutTest = ids.filter((id) => !automatedIds.has(id));
  const changes = [
    ...(withTest.length ? changeCaseStates(withTest, 'active', note, user, automatedIds) : []),
    ...(withoutTest.length ? changeCaseStates(withoutTest, 'approved', note, user, automatedIds) : []),
  ];
  for (const p of plan) {
    for (const suiteId of p.add) {
      run('INSERT OR IGNORE INTO suite_cases (suite_id, case_id, reason_added, added_by) VALUES (?, ?, ?, ?)',
        suiteId, p.caseId, `Approved by ${user?.name || 'a reviewer'}`, user?.id ?? null);
    }
    run("UPDATE test_cases SET requested_suites = '' WHERE case_id = ?", p.caseId);
  }
  return changes;
}

// ---------- bugs entered by hand → their regression test case (tester, 30-Nov-2026) ----------
const STOP_WORDS = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'when', 'into', 'after', 'before', 'shows', 'show', 'page', 'test', 'case',
  'should', 'does', 'not', 'are', 'was', 'were', 'has', 'have', 'can', 'cannot', 'able', 'user', 'employee', 'admin']);
// a light stem, so "applies" / "applied" / "applying" all match "apply"
const stem = (w) => w.replace(/ies$/, 'y').replace(/(ing|ed|es)$/, '').replace(/s$/, '').replace(/ie$/, 'y');
const words = (s) => [...new Set(String(s || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/)
  .filter((w) => w.length >= 3 && !STOP_WORDS.has(w)).map(stem).filter((w) => w.length >= 3))];

/**
 * Existing test cases that look like this bug (shared words in the scenario; same module counts extra),
 * best first. Used before a manual bug creates a new case, so the tester can link one instead of duplicating it.
 */
function findSimilarCases(title, module, limit = 5) {
  const want = words(title);
  if (!want.length) return [];
  const like = want.slice(0, 6).map(() => 'lower(scenario) LIKE ?').join(' OR ');
  // match on the start of each word (e.g. "appl" finds apply / applies / applied); the score below is exact
  const rows = all(`SELECT case_id, scenario, module, state FROM test_cases WHERE state <> 'retired' AND (${like}) LIMIT 800`, ...want.slice(0, 6).map((w) => `%${w.slice(0, Math.max(4, w.length - 2))}%`));
  const mod = String(module || '').toLowerCase().trim();
  return rows.map((r) => {
    const have = new Set(words(r.scenario));
    const shared = want.filter((w) => have.has(w)).length;
    const sameModule = mod && String(r.module || '').toLowerCase().includes(mod) ? 1 : 0;
    // Dice overlap: words the two have in common, against the words of BOTH. A long scenario that only shares
    // some words (e.g. "cancelling an approved leave restores the balance") ranks below one about the same thing
    // (tester's demo, 30-Nov-2026). Same module adds a little; the score stays 0–100 %.
    const dice = (2 * shared) / (want.length + have.size || 1);
    return { ...r, score: dice * 0.85 + sameModule * 0.15, shared };
  }).filter((r) => r.shared >= Math.min(2, want.length)).sort((a, b) => b.score - a.score || b.shared - a.shared).slice(0, limit)
    .map(({ shared, ...r }) => ({ ...r, score: Math.round(r.score * 100) }));
}

/**
 * Puts a case linked to a bug into the Regression suite, respecting Approvals: a case still waiting
 * for approval gets Regression as its testing type and joins the suite when it is approved.
 */
function regressionForBug(caseId, bug, userId) {
  const regression = get("SELECT id FROM suites WHERE kind = 'Regression' ORDER BY id LIMIT 1");
  if (!regression) return 'no Regression suite';
  const tc = get('SELECT state, requested_suites FROM test_cases WHERE case_id = ?', caseId);
  if (['awaiting-approval', 'proposed'].includes(tc.state)) {
    const requested = new Set(String(tc.requested_suites || '').split(',').filter(Boolean));
    requested.add(String(regression.id));
    run('UPDATE test_cases SET requested_suites = ? WHERE case_id = ?', [...requested].join(','), caseId);
    return 'Regression after approval';
  }
  const added = run('INSERT OR IGNORE INTO suite_cases (suite_id, case_id, reason_added, added_from_bug_id, added_by) VALUES (?, ?, ?, ?, ?)',
    regression.id, caseId, `Linked to bug ${bug.ado_id || 'L' + bug.id} (entered by hand)`, bug.id, userId).changes;
  return added ? 'added to Regression' : 'already in Regression';
}

module.exports = { RETEST_RESULTS, retestDecision, updateRegressionSuite, addToSuites, createCaseFromBug, lastRetest, lastVerified, latestStatus, all,
  findSimilarCases, regressionForBug,
  CASE_STATES, STATE_LABELS, STATE_TRANSITIONS, NEEDS_REASON, changeCaseStates,
  NEW_CASE_STATE, isBaselineCase, recordNewCase, approveCases };
