// ------------------------------------------------------------------
// Approvals: the lifecycle of test cases (brought back from the earlier Test Lab, 30-Nov-2026).
//   Proposed → Awaiting approval → Approved → Active, plus Needs maintenance and Retired.
// Only Active cases run in automated runs. Every change is kept, with who made
// it and why, in case_state_history (append-only). The rules are in server/workflow.js.
// Anyone may approve for now; the permission 'cases.approve' is declared for when
// permissions are switched on.
// ------------------------------------------------------------------
const { route, sendJson, HttpError } = require('../http');
const { all, get, run, transaction } = require('../db');
const { convertCase } = require('../../utils/autoSteps');
const { audit } = require('../auth');
const { CASE_STATES, STATE_LABELS, STATE_TRANSITIONS, NEEDS_REASON, changeCaseStates, latestStatus, NEW_CASE_STATE, approveCases } = require('../workflow');
// "automated" = can run automatically: a spec of its own, or steps the step runner can follow (30-Nov-2026)
const { runnableIdSet: automatedIdSet, stepCases } = require('./automation');

/** The cases in one state (with search and module filters), and how many cases each state has. */
route('GET', '/api/approvals', 'cases.view', ({ res, query }) => {
  const state = CASE_STATES.includes(query.state) ? query.state : 'awaiting-approval';
  const where = ['tc.state = ?']; const args = [state];
  if (query.module) { where.push('tc.module = ?'); args.push(query.module); }
  if (query.q) { where.push('(tc.case_id LIKE ? OR tc.scenario LIKE ?)'); args.push(`%${query.q}%`, `%${query.q}%`); }
  const automated = automatedIdSet();
  // written cases: how many details the step runner still needs (shown in the Automated column)
  const stepInfo = new Map(stepCases().map((c) => [c.id, c]));
  const suiteName = new Map(all('SELECT id, name FROM suites').map((s) => [s.id, s.name]));
  const rows = all(`SELECT tc.case_id, tc.scenario, tc.module, tc.priority, tc.state, tc.requested_suites,
      (SELECT GROUP_CONCAT(s.name, ', ') FROM suite_cases sc JOIN suites s ON s.id = sc.suite_id WHERE sc.case_id = tc.case_id) AS suites,
      (SELECT h.changed_by_name FROM case_state_history h WHERE h.case_id = tc.case_id ORDER BY h.id DESC LIMIT 1) AS last_change_by,
      (SELECT h.created_at FROM case_state_history h WHERE h.case_id = tc.case_id ORDER BY h.id DESC LIMIT 1) AS last_change_at
    FROM test_cases tc WHERE ${where.join(' AND ')} ORDER BY tc.case_id LIMIT 2000`, ...args)
    .map((r) => ({ ...r, automated: automated.has(r.case_id), status: latestStatus(r.case_id),
      steps: stepInfo.has(r.case_id) ? { ready: stepInfo.get(r.case_id).ready, problems: stepInfo.get(r.case_id).problems.length } : null,
      // the testing type chosen for a new case: it is listed there once approved
      requested: String(r.requested_suites || '').split(',').map(Number).filter(Boolean).map((id) => suiteName.get(id)).filter(Boolean).join(', ') }));
  const counts = Object.fromEntries(CASE_STATES.map((s) => [s, 0]));
  for (const c of all('SELECT state, COUNT(*) AS n FROM test_cases GROUP BY state')) counts[c.state] = c.n;
  const modules = all("SELECT DISTINCT module FROM test_cases WHERE state = ? AND module <> '' ORDER BY module", state).map((m) => m.module);
  sendJson(res, 200, { state, rows, counts, modules, labels: STATE_LABELS, transitions: STATE_TRANSITIONS, needsReason: NEEDS_REASON });
});

/** How many new cases are waiting for approval (the menu counter). */
route('GET', '/api/approvals/count', 'cases.view', ({ res }) => {
  sendJson(res, 200, { waiting: get('SELECT COUNT(*) AS n FROM test_cases WHERE state = ?', NEW_CASE_STATE).n });
});

/**
 * Changes the state of the chosen cases (all or nothing) and keeps the history.
 * to = 'approve' is the simple flow's Approve: cases with an automated test become Active,
 * the others Approved (they become Active by themselves once their automated test is added).
 */
route('POST', '/api/approvals', 'cases.approve', ({ res, body, user }) => {
  const caseIds = [].concat(body.caseIds || []);
  let changes;
  // On approval (tester, 2-Dec-2026): a case whose free-text steps the runner cannot follow yet is converted by the
  // built-in rules (utils/autoSteps.js). Only a case whose EVERY line converts is changed — its previous text stays
  // in the case's history — and it then becomes Active and runs; the others keep their text and show what to fix.
  const converted = []; const notConverted = [];
  if (body.to === 'approve') {
    const runnable = automatedIdSet();
    for (const id of [...new Set(caseIds.map((c) => String(c).trim().toUpperCase()))]) {
      const tc = get('SELECT * FROM test_cases WHERE case_id = ?', id);
      if (!tc || runnable.has(id) || tc.run_mode === 'manual' || !String(tc.steps || '').trim()) continue;
      const conv = convertCase(tc);
      if (!conv.ready) { notConverted.push({ caseId: id, left: conv.unconverted.length || conv.problems.length }); continue; }
      transaction(() => {
        run('INSERT INTO test_case_versions (case_id, snapshot, changed_by) VALUES (?, ?, ?)', id, JSON.stringify(tc), user?.id ?? null);
        run("UPDATE test_cases SET steps = ?, updated_at = datetime('now') WHERE case_id = ?", conv.steps, id);
      });
      audit(user, 'case.update', 'case', id, { steps: 'written in the step runner\'s language by the built-in converter on approval' });
      converted.push(id);
    }
  }
  try {
    changes = transaction(() => (body.to === 'approve'
      ? approveCases(caseIds, body.note, user, automatedIdSet(), body.suiteIds)
      : changeCaseStates(caseIds, body.to, body.note, user, automatedIdSet())));
  } catch (err) {
    throw new HttpError(err.status || 400, err.message);
  }
  const targets = [...new Set(changes.map((c) => c.to))];
  audit(user, 'case.state', 'case', changes.length === 1 ? changes[0].caseId : `${changes.length} cases`,
    { to: targets.join('/'), from: [...new Set(changes.map((c) => c.from))].join('/'), cases: changes.map((c) => c.caseId), note: body.note || '' });
  const byState = Object.fromEntries(targets.map((t) => [t, changes.filter((c) => c.to === t).length]));
  sendJson(res, 200, { changed: changes.length, label: targets.map((t) => STATE_LABELS[t]).join(' / '), byState, converted, notConverted });
});

/** The state history of one case, newest first. */
route('GET', '/api/cases/:caseId/history', 'cases.view', ({ res, params }) => {
  if (!get('SELECT 1 FROM test_cases WHERE case_id = ?', params.caseId)) throw new HttpError(404, 'Test case not found.');
  sendJson(res, 200, all('SELECT * FROM case_state_history WHERE case_id = ? ORDER BY id DESC', params.caseId));
});
