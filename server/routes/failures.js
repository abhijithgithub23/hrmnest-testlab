// ------------------------------------------------------------------
// Failed cases — the tester is told about every failure first and decides:
//   Create bug        → bug in Bug Retesting; the failed case stays in its own section; the bug's regression
//                       case is a similar case or one created from the bug (or chosen later, at Retest)
//   Try to reproduce  → reruns that one case on the same server; the result comes back here
//   Dismiss           → not a product bug (e.g. server down), with an optional note
// Tester's rule, 29-Nov-2026: "inform the tester first; after permission create bug or try to reproduce".
// ------------------------------------------------------------------
const { route, sendJson, HttpError } = require('../http');
const { all, get, run } = require('../db');
const { audit } = require('../auth');
const { decideBug, decideDismiss } = require('../autobug');
const { evidenceOf, ensureFailureEvidence, isEvidenceName } = require('../evidence');
const { saveAttachments } = require('./testing');

/** One review line with its test case name and its evidence (screenshot / recording). */
function withCase(r) {
  const tc = get('SELECT scenario, module, priority FROM test_cases WHERE case_id = ?', r.case_id) || {};
  if (['new', 'reproducing'].includes(r.status)) ensureFailureEvidence(r);   // older failures: fetch it from the run folder once
  return { ...r, scenario: tc.scenario || '', module: tc.module || '', priority: tc.priority || '', evidence: evidenceOf('failure', r.id) };
}

/** Everything about a test case a tester needs to judge a failure (tester, 2-Dec-2026: "full details about the test case"). */
function caseFull(caseId) {
  const tc = get(`SELECT case_id, module, feature, scenario, preconditions, steps, expected, priority, test_type, state, run_mode, manual_reason,
    automation_ref, source, updated_at FROM test_cases WHERE case_id = ?`, caseId);
  if (!tc) return null;
  tc.suites = all('SELECT s.name FROM suite_cases sc JOIN suites s ON s.id = sc.suite_id WHERE sc.case_id = ?', caseId).map((x) => x.name);
  tc.lastResults = all(`SELECT e.status, e.environment, e.created_at, b.build_number FROM executions e LEFT JOIN builds b ON b.id = e.build_id
    WHERE e.case_id = ? ORDER BY e.id DESC LIMIT 5`, caseId);
  return tc;
}

/** One failure in full: the line, its test case and the bug it became (if any). */
route('GET', '/api/failures/:id/full', 'bugs.view', ({ res, params }) => {
  const r = get('SELECT * FROM failure_reviews WHERE id = ?', params.id); if (!r) throw new HttpError(404, 'Failed case not found.');
  const bug = r.bug_id ? get('SELECT id, ado_id, title, ado_state, ado_url FROM bugs WHERE id = ?', r.bug_id) : null;
  sendJson(res, 200, { ...withCase(r), case: caseFull(r.case_id), bug });
});

/** Adds a screenshot or recording to a failure (required before "Create bug" when the run kept none). */
route('POST', '/api/failures/:id/evidence', 'bugs.view', ({ res, params, body, user }) => {
  const r = get('SELECT * FROM failure_reviews WHERE id = ?', params.id); if (!r) throw new HttpError(404, 'Failed case not found.');
  const files = [].concat(body.attachments || []).filter((f) => isEvidenceName(f.name));
  if (!files.length) throw new HttpError(400, 'Attach a screenshot or a screen recording (PNG, JPG, GIF, WEBP, WEBM or MP4).');
  const ids = saveAttachments('failure', r.id, files, user.id);
  audit(user, 'failure.evidence', 'failure', r.id, { files: files.map((f) => f.name) });
  sendJson(res, 200, { added: ids.length, evidence: evidenceOf('failure', r.id) });
});

// Open = waiting for the tester (new, or a reproduce still running)
route('GET', '/api/failures', 'bugs.view', ({ res, query }) => {
  const status = query.status || 'open';
  const where = status === 'open' ? "status IN ('new', 'reproducing')" : status === 'all' ? '1 = 1' : 'status = ?';
  const args = ['open', 'all'].includes(status) ? [] : [status];
  sendJson(res, 200, all(`SELECT * FROM failure_reviews WHERE ${where} ORDER BY datetime(last_seen_at) DESC, id DESC LIMIT 500`, ...args).map(withCase));
});

/** Test cases similar to a failed case — candidates for the bug's regression case (never the failed case itself). */
route('GET', '/api/failures/:id/similar', 'bugs.view', ({ res, params }) => {
  const r = get('SELECT * FROM failure_reviews WHERE id = ?', params.id); if (!r) throw new HttpError(404, 'Failed case not found.');
  const tc = get('SELECT scenario, module FROM test_cases WHERE case_id = ?', r.case_id) || {};
  const { findSimilarCases } = require('../workflow');
  sendJson(res, 200, findSimilarCases(tc.scenario || '', tc.module || '', 8).filter((c) => c.case_id !== r.case_id).slice(0, 5));
});

route('GET', '/api/failures/count', 'signed-in', ({ res }) => {
  sendJson(res, 200, { open: get("SELECT COUNT(*) n FROM failure_reviews WHERE status IN ('new', 'reproducing')").n });
});

/** One action on one or more failures: { ids: [...], action: 'bug' | 'reproduce' | 'dismiss', note } */
route('POST', '/api/failures/decide', 'bugs.view', ({ req, res, body, user }) => {
  const ids = [].concat(body.ids || []).map(Number).filter(Boolean);
  if (!ids.length) throw new HttpError(400, 'Choose at least one failed case.');
  const rows = ids.map((id) => get('SELECT * FROM failure_reviews WHERE id = ?', id)).filter(Boolean);
  const results = [];

  if (body.action === 'bug') {
    // regression: { <failure id>: 'case:<ID>' | 'new' | 'later' } — the bug's regression case (tester's choice)
    const choices = body.regression && typeof body.regression === 'object' ? body.regression : {};
    for (const r of rows) {
      const out = decideBug(r.id, user, { regressionChoice: choices[r.id] || 'later' });
      results.push({ id: r.id, caseId: r.case_id, ...out });
      if (out.bugId) audit(user, `bug.from-failure.${out.action}`, 'bug', out.bugId, { case: r.case_id, regression: out.regression });
    }
  } else if (body.action === 'dismiss') {
    for (const r of rows) { decideDismiss(r.id, user, body.note); results.push({ id: r.id, caseId: r.case_id, action: 'dismissed' }); }
    audit(user, 'failure.dismiss', 'failure', ids.join(','), { note: body.note || '' });
  } else if (body.action === 'reproduce') {
    // One rerun per server, with every chosen case of that server
    const { startRun, runnableIdSet } = require('./automation');
    const automated = runnableIdSet();     // a spec of its own, or steps the step runner can follow
    const byEnv = new Map();
    for (const r of rows) { const e = String(r.environment || '').toLowerCase(); if (!byEnv.has(e)) byEnv.set(e, []); byEnv.get(e).push(r); }
    for (const [env, list] of byEnv) {
      const manual = list.filter((r) => !automated.has(r.case_id));   // no automated test → the tester retests by hand
      for (const r of manual) results.push({ id: r.id, caseId: r.case_id, action: 'manual', why: 'not automated — retest it by hand and record the result' });
      const auto = list.filter((r) => !manual.includes(r));
      if (!auto.length) continue;
      try {
        // includeUnapproved: a failure may come from a verification run of a case not yet Active (Approvals)
        const started = startRun(user, { env, caseIds: auto.map((r) => r.case_id), label: `Reproduce ${auto.length} failed case(s)`, includeUnapproved: true, trace: true /* a trace of what failed (speed plan: traces only here) */, adminAccountId: body.adminAccountId, employeeAccountId: body.employeeAccountId, runCode: body.runCode, yes: body.yes /* asked on the Failed cases page (3-Dec-2026) */ },
          { local: require('../runners').isLocalRequest(req) });   // on the tester's own computer when it is connected
        for (const r of auto) {
          run("UPDATE failure_reviews SET status = 'reproducing', repro_run_id = ?, repro_result = '' WHERE id = ?", started.runId, r.id);
          results.push({ id: r.id, caseId: r.case_id, action: 'reproducing', runId: started.runId });
        }
      } catch (err) {
        for (const r of auto) results.push({ id: r.id, caseId: r.case_id, action: 'error', why: err.message });
      }
    }
  } else if (body.action === 'keep') {
    // "Not reproduced" → the tester is asked: Dismiss it, or Keep it (e.g. it may come back). Kept lines stay in
    // "Waiting for you" without being asked again (tester's rule, 1-Dec-2026: no pile of invalid failures).
    for (const r of rows.filter((x) => x.status === 'new')) {
      run("UPDATE failure_reviews SET repro_result = 'not reproduced — kept' WHERE id = ?", r.id);
      results.push({ id: r.id, caseId: r.case_id, action: 'kept' });
    }
    audit(user, 'failure.keep', 'failure', ids.join(','), {});
  } else throw new HttpError(400, 'Action must be bug, reproduce, dismiss or keep.');

  sendJson(res, 200, { results });
});

module.exports = {};
