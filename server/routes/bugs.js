// ------------------------------------------------------------------
// Bugs, bug ↔ test-case links, retesting and the Retesting queue.
// Bugs come from Failed cases, are entered by hand, or come from a CSV exported
// from ADO. Re-importing updates the existing record by ADO ID, so duplicates
// cannot happen. Pushing bugs to ADO: server/routes/ado.js. A retest of a bug pushed
// from Test Lab also updates the ADO bug (server/adoRetest.js).
// ------------------------------------------------------------------
const { route, sendJson, HttpError } = require('../http');
const { all, get, run, transaction } = require('../db');
const { audit, can } = require('../auth');
const { RETEST_RESULTS, retestDecision, addToSuites, createCaseFromBug, lastRetest, lastVerified, findSimilarCases, regressionForBug } = require('../workflow');
const { saveAttachments, buildForResult } = require('./testing');
const { isEvidenceName, evidenceOf } = require('../evidence');
const { sendRetestToAdo, isPushed, targetFor } = require('../adoRetest');

// ---- Dismiss (tester, 2-Dec-2026: "add a dismiss option in bug retesting to remove all bug retesting") ----
// A dismissed bug leaves Bug Retesting, its runs and the counts; nothing is deleted (retests, links and the ADO bug
// stay), it is listed under "Dismissed" and can be restored. When its case fails again it comes back by itself.
for (const sql of [
  'ALTER TABLE bugs ADD COLUMN dismissed_at TEXT',
  'ALTER TABLE bugs ADD COLUMN dismissed_by INTEGER',
]) { try { run(sql); } catch { /* column already there */ } }

function withStatus(bug) {
  const d = retestDecision(bug);
  const v = lastVerified(bug.id);
  const l = lastRetest(bug.id);
  return { ...bug, pending: d.pending, queue_reason: d.reason, verified_in: v ? (v.build_number || 'ADO') : null, last_retest: l ? `${l.result} (${l.build_number || '?'})` : null,
    cases: all('SELECT case_id FROM bug_cases WHERE bug_id = ?', bug.id).map((c) => c.case_id) };
}

route('GET', '/api/findings', 'bugs.view', ({ res }) => {
  sendJson(res, 200, all("SELECT * FROM findings ORDER BY found_on DESC, finding_id DESC"));
});

route('GET', '/api/bugs', 'bugs.view', ({ res, query }) => {
  const where = []; const args = [];
  if (query.q) { where.push('(ado_id LIKE ? OR title LIKE ?)'); args.push(`%${query.q}%`, `%${query.q}%`); }
  if (query.module) { where.push('module LIKE ?'); args.push(`%${query.module}%`); }
  if (query.state) { where.push('ado_state = ?'); args.push(query.state); }
  if (query.severity) { where.push('severity LIKE ?'); args.push(`%${query.severity}%`); }
  if (query.since) { where.push('datetime(created_at) >= datetime(?)'); args.push(query.since); }
  where.push(query.view === 'dismissed' ? 'dismissed_at IS NOT NULL' : 'dismissed_at IS NULL');   // dismissed bugs only on their own tab
  let rows = all(`SELECT * FROM bugs ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY (source = 'auto') DESC, CAST(ado_id AS INTEGER) DESC, id DESC`, ...args).map(withStatus);
  if (query.view === 'pending') rows = rows.filter((b) => b.pending);
  if (query.view === 'verified') rows = rows.filter((b) => b.verified_in && !b.pending);
  if (query.view === 'new') rows = rows.filter((b) => !b.last_retest);
  sendJson(res, 200, rows);
});

/** Dismiss bugs: { ids: [...] }. They leave every list but "Dismissed"; nothing is deleted. */
route('POST', '/api/bugs/dismiss', 'bugs.import', ({ res, body, user }) => {
  const ids = [...new Set([].concat(body.ids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!ids.length) throw new HttpError(400, 'Choose at least one bug to dismiss.');
  let n = 0;
  transaction(() => {
    for (const id of ids) n += run("UPDATE bugs SET dismissed_at = datetime('now'), dismissed_by = ? WHERE id = ? AND dismissed_at IS NULL", user.id, id).changes;
  });
  audit(user, 'bug.dismiss', 'bug', ids.slice(0, 50).join(','), { count: n });
  sendJson(res, 200, { dismissed: n });
});

/** Restore dismissed bugs: { ids: [...] }. */
route('POST', '/api/bugs/restore', 'bugs.import', ({ res, body, user }) => {
  const ids = [...new Set([].concat(body.ids || []).map(Number).filter((n) => Number.isInteger(n) && n > 0))];
  if (!ids.length) throw new HttpError(400, 'Choose at least one bug to restore.');
  let n = 0;
  transaction(() => { for (const id of ids) n += run('UPDATE bugs SET dismissed_at = NULL, dismissed_by = NULL WHERE id = ? AND dismissed_at IS NOT NULL', id).changes; });
  audit(user, 'bug.restore', 'bug', ids.slice(0, 50).join(','), { count: n });
  sendJson(res, 200, { restored: n });
});

/** The bug in the team's report template (bug page and "Copy bug report"). */
route('GET', '/api/bugs/:id/report', 'bugs.view', ({ res, params }) => {
  const bug = get('SELECT * FROM bugs WHERE id = ? OR ado_id = ?', params.id, params.id);
  if (!bug) throw new HttpError(404, 'Bug not found.');
  const { bugReportFields, bugReportText } = require('../bugReport');
  sendJson(res, 200, { fields: bugReportFields(bug), text: bugReportText(bug) });
});

/**
 * The template fields a tester fills by hand: Feature, Browser, Remarks. Written directly (not through the
 * ADO-synced fields), so editing them never looks like a change made in ADO.
 */
route('PUT', '/api/bugs/:id/report', 'bugs.import', ({ res, params, body, user }) => {
  const bug = get('SELECT * FROM bugs WHERE id = ?', params.id); if (!bug) throw new HttpError(404, 'Bug not found.');
  const v = (k) => (body[k] === undefined ? bug[k] : String(body[k]).trim().slice(0, k === 'remarks' ? 2000 : 120));
  run('UPDATE bugs SET feature = ?, browser = ?, remarks = ? WHERE id = ?', v('feature'), v('browser'), v('remarks'), bug.id);
  audit(user, 'bug.report', 'bug', bug.id, { feature: v('feature'), browser: v('browser') });
  sendJson(res, 200, { ok: true });
});

route('GET', '/api/bugs/:id', 'bugs.view', ({ res, params }) => {
  const bug = get('SELECT * FROM bugs WHERE id = ? OR ado_id = ?', params.id, params.id);
  if (!bug) throw new HttpError(404, 'Bug not found.');
  const out = withStatus(bug);
  // the linked test cases in full (tester, 2-Dec-2026: "full details about the test case and bug"), with their last results
  out.caseDetails = all(`SELECT tc.case_id, tc.module, tc.feature, tc.scenario, tc.preconditions, tc.steps, tc.expected, tc.priority, tc.test_type,
    tc.state, tc.run_mode, tc.manual_reason, tc.automation_ref FROM bug_cases bc JOIN test_cases tc ON tc.case_id = bc.case_id WHERE bc.bug_id = ?`, bug.id);
  for (const c of out.caseDetails) {
    c.lastResults = all(`SELECT e.status, e.environment, e.created_at, b.build_number FROM executions e LEFT JOIN builds b ON b.id = e.build_id
      WHERE e.case_id = ? ORDER BY e.id DESC LIMIT 5`, c.case_id);
  }
  // the failure the bug came from (Failed cases › Create bug): what the run did, step by step, and where it stopped
  out.failure = get(`SELECT id, case_id, environment, build, run_id, actual, expected, failure_type, steps, browser, run_logins, occurrences, last_seen_at
    FROM failure_reviews WHERE bug_id = ? ORDER BY datetime(last_seen_at) DESC, id DESC LIMIT 1`, bug.id) || null;
  out.retests = all(`SELECT r.*, b.build_number, u.name AS tester FROM retests r LEFT JOIN builds b ON b.id = r.build_id LEFT JOIN users u ON u.id = r.tester_id
                     WHERE r.bug_id = ? ORDER BY r.id DESC`, bug.id);
  for (const r of out.retests) r.attachments = all("SELECT id, original_name FROM attachments WHERE owner_type = 'retest' AND owner_id = ?", r.id);
  // proof of the failure (screenshot / recording), linked when the bug was created from Failed cases
  out.evidence = evidenceOf('bug', bug.id);
  // every ADO state Test Lab saw for a bug it pushed (server/adoSync.js), newest first
  try { out.adoHistory = all('SELECT from_state, to_state, changed_by, changed_at, source, seen_at FROM ado_state_history WHERE bug_id = ? ORDER BY id DESC', bug.id); } catch { out.adoHistory = []; }
  // what a retest does in ADO (pushed bugs only): Verified → UAT, Reopened → Ready To Work, others → comment
  out.adoTargets = isPushed(bug) ? { Verified: targetFor('Verified'), Reopened: targetFor('Reopened') } : null;
  sendJson(res, 200, out);
});

// expected_result / actual_result: own fields since 30-Nov-2026 (columns added in server/autobug.js); an ADO import without them keeps what is there
const BUG_FIELDS = ['title', 'description', 'repro_steps', 'expected_result', 'actual_result', 'module', 'severity', 'priority', 'assigned_to', 'ado_state', 'found_in_build', 'fixed_in_build',
  'feature', 'browser', 'remarks'];   // bug report template (1-Dec-2026)

/** Inserts or updates a bug by ADO id. Returns 'added' | 'updated' | 'unchanged'. */
function upsertBug(data, source) {
  const adoId = data.ado_id ? String(data.ado_id).trim() : null;
  const existing = adoId ? get('SELECT * FROM bugs WHERE ado_id = ?', adoId) : null;
  if (!existing) {
    run(`INSERT INTO bugs (ado_id, ${BUG_FIELDS.join(', ')}, ado_rev, ado_changed_at, source, last_synced) VALUES (?, ${BUG_FIELDS.map(() => '?').join(', ')}, ?, ?, ?, datetime('now'))`,
      adoId, ...BUG_FIELDS.map((f) => data[f] ?? ''), Number(data.ado_rev) || 1, data.ado_changed_at || null, source);
    return 'added';
  }
  const changed = BUG_FIELDS.some((f) => data[f] !== undefined && String(data[f]) !== String(existing[f] ?? ''));
  if (!changed) { run("UPDATE bugs SET last_synced = datetime('now') WHERE id = ?", existing.id); return 'unchanged'; }
  // A real change in ADO raises the revision; the Retesting queue uses that to bring a verified bug back.
  const newRev = Number(data.ado_rev) || (existing.ado_rev || 1) + 1;
  run(`UPDATE bugs SET ${BUG_FIELDS.map((f) => `${f} = ?`).join(', ')}, ado_rev = ?, ado_changed_at = ?, last_synced = datetime('now') WHERE id = ?`,
    ...BUG_FIELDS.map((f) => data[f] ?? existing[f]), newRev, data.ado_changed_at || new Date().toISOString(), existing.id);
  return 'updated';
}

/** Parses a CSV exported from ADO (header names as ADO shows them). */
function parseCsv(text) {
  const rows = []; let row = []; let cell = ''; let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch; }
    else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim()));
}

const CSV_MAP = {
  ado_id: ['id', 'work item id', 'bug id'], title: ['title'], description: ['description'], repro_steps: ['repro steps', 'steps to reproduce'],
  module: ['area path', 'module', 'area'], severity: ['severity'], priority: ['priority'], assigned_to: ['assigned to'], ado_state: ['state', 'status'],
  found_in_build: ['found in', 'found in build', 'build'], fixed_in_build: ['integration build', 'fixed in build', 'resolved in build'], ado_rev: ['rev', 'revision'], ado_changed_at: ['changed date'],
};

route('POST', '/api/bugs/import-csv', 'bugs.import', ({ res, body, user }) => {
  const rows = parseCsv(String(body.csv || '').replace(/^﻿/, ''));
  if (rows.length < 2) throw new HttpError(400, 'The CSV has no data rows.');
  const header = rows[0].map((h) => h.trim().toLowerCase());
  const col = Object.fromEntries(Object.entries(CSV_MAP).map(([field, names]) => [field, header.findIndex((h) => names.includes(h))]));
  if (col.ado_id < 0 || col.title < 0) throw new HttpError(400, 'The CSV needs at least the columns "ID" and "Title".');
  const tally = { added: 0, updated: 0, unchanged: 0 };
  transaction(() => {
    for (const r of rows.slice(1)) {
      const data = Object.fromEntries(Object.entries(col).filter(([, i]) => i >= 0).map(([f, i]) => [f, (r[i] || '').trim()]));
      if (!data.ado_id || !data.title) continue;
      tally[upsertBug(data, 'ado')]++;
    }
  });
  audit(user, 'bugs.import', 'bugs', '', tally);
  sendJson(res, 200, tally);
});

/** Existing test cases that look like a bug being entered (title + module), best first. */
route('GET', '/api/similar-cases', 'cases.view', ({ res, query }) => {
  sendJson(res, 200, findSimilarCases(query.title, query.module));
});

/**
 * "+ Add bug" (a bug entered by hand). Tester's rules, 30-Nov-2026:
 *  - required: title, module, steps to reproduce, expected result, actual result, and PROOF
 *    (a screenshot or screen recording) — the same as a bug created from Failed cases;
 *  - server and build come from the current build of the server being tested;
 *  - its regression test case: link an existing (similar) case, or Test Lab creates one from the bug
 *    (testing type Regression; it waits in Approvals and appears in Regression once approved).
 * Bugs imported from an ADO CSV keep their own path (their proof lives in ADO).
 */
route('POST', '/api/bugs', 'bugs.import', ({ res, body, user }) => {
  const need = [['title', 'Title'], ['module', 'Module'], ['repro_steps', 'Steps to reproduce'], ['expected_result', 'Expected result'], ['actual_result', 'Actual result']]
    .filter(([k]) => !String(body[k] || '').trim()).map(([, label]) => label);
  if (need.length) throw new HttpError(400, `Required: ${need.join(', ')}.`);
  if (!(body.attachments || []).some((f) => isEvidenceName(f.name))) {
    throw new HttpError(400, 'Attach a screenshot or a screen recording as proof of the bug (PNG, JPG, GIF, WEBP, WEBM or MP4).');
  }
  if (body.ado_id && get('SELECT 1 FROM bugs WHERE ado_id = ?', String(body.ado_id).trim())) throw new HttpError(409, `Bug ${body.ado_id} already exists.`);
  const linkCase = String(body.link_case_id || '').trim().toUpperCase();
  if (linkCase && !get('SELECT 1 FROM test_cases WHERE case_id = ?', linkCase)) throw new HttpError(404, `Test case ${linkCase} does not exist.`);
  const build = body.environment ? buildForResult(body) : null;
  const where = build ? `${build.environment} ${build.build_number}` : '';

  let bugId; let caseId; let caseAction;
  transaction(() => {
    upsertBug({ ...body, found_in_build: body.found_in_build || build?.build_number || '',
      description: [String(body.description || '').trim(), where ? `Found on ${where} by ${user.name} (entered by hand).` : `Entered by hand by ${user.name}.`].filter(Boolean).join('\n') },
    body.ado_id ? 'ado' : 'manual');
    bugId = body.ado_id ? get('SELECT id FROM bugs WHERE ado_id = ?', String(body.ado_id).trim()).id : get('SELECT id FROM bugs ORDER BY id DESC LIMIT 1').id;
    if (where) run("UPDATE bugs SET last_failed_env = ?, last_failed_build = ?, last_failed_at = datetime('now') WHERE id = ?", build.environment, build.build_number, bugId);
    run("UPDATE bugs SET reported_by = COALESCE(NULLIF(reported_by, ''), ?) WHERE id = ?", user.name || '', bugId);   // template: Reported By
    const bug = get('SELECT * FROM bugs WHERE id = ?', bugId);
    if (linkCase) {
      caseId = linkCase;
      run('INSERT OR IGNORE INTO bug_cases (bug_id, case_id, linked_by) VALUES (?, ?, ?)', bugId, caseId, user.id);
      caseAction = `linked; ${regressionForBug(caseId, bug, user.id)}`;
    } else {
      caseId = createCaseFromBug(bug, { module: body.module, scenario: `Bug ${bug.ado_id || 'L' + bugId} does not happen again: ${body.title}`, steps: body.repro_steps, expected: body.expected_result, priority: /^P[0-3]$/.test(body.priority || '') ? body.priority : 'P1' }, user.id);
      caseAction = 'created from the bug — waits in Approvals, then appears in Regression';
    }
  });
  const proof = saveAttachments('bug', bugId, body.attachments.filter((f) => isEvidenceName(f.name)), user.id);
  audit(user, 'bug.create', 'bug', bugId, { ado_id: body.ado_id, title: body.title, case: caseId, caseAction, proof: proof.length });
  sendJson(res, 200, { id: bugId, caseId, caseAction, proof: proof.length });
});

route('PUT', '/api/bugs/:id', 'bugs.import', ({ res, params, body, user }) => {
  const bug = get('SELECT * FROM bugs WHERE id = ?', params.id); if (!bug) throw new HttpError(404, 'Bug not found.');
  const result = upsertBug({ ...bug, ...body, ado_id: bug.ado_id }, bug.source);
  if (!bug.ado_id) run(`UPDATE bugs SET ${BUG_FIELDS.map((f) => `${f} = ?`).join(', ')} WHERE id = ?`, ...BUG_FIELDS.map((f) => body[f] ?? bug[f]), bug.id);
  audit(user, 'bug.update', 'bug', bug.id, { result });
  sendJson(res, 200, { ok: true });
});

route('POST', '/api/bugs/:id/cases', 'bugs.import', ({ res, params, body, user }) => {
  const bug = get('SELECT * FROM bugs WHERE id = ?', params.id); if (!bug) throw new HttpError(404, 'Bug not found.');
  const caseId = String(body.case_id || '').trim().toUpperCase();
  if (!get('SELECT 1 FROM test_cases WHERE case_id = ?', caseId)) throw new HttpError(404, `Test case ${caseId} does not exist. Create it first in Test Cases.`);
  run('INSERT OR IGNORE INTO bug_cases (bug_id, case_id, linked_by) VALUES (?, ?, ?)', bug.id, caseId, user.id);
  audit(user, 'bug.link-case', 'bug', bug.id, { case: caseId });
  sendJson(res, 200, { ok: true });
});

// ---------- retest (append-only) + automatic Regression update ----------
route('POST', '/api/bugs/:id/retests', 'retest.execute', async ({ res, params, body, user }) => {
  const bug = get('SELECT * FROM bugs WHERE id = ?', params.id); if (!bug) throw new HttpError(404, 'Bug not found.');
  if (!RETEST_RESULTS.includes(body.result)) throw new HttpError(400, `Result must be one of ${RETEST_RESULTS.join(', ')}.`);
  const build = buildForResult(body); if (!build) throw new HttpError(400, 'Choose the environment you retested on.');
  if (!String(body.actual_result || '').trim()) throw new HttpError(400, 'Describe the actual result you observed.');
  // Proof is mandatory when a bug is created or persists (Reopened); for Verified it is optional (tester's rule, 30-Nov-2026:
  // "proof is optional to verify a test case or bug, but for creating a bug it is mandatory")
  if (body.result === 'Reopened' && !(body.attachments || []).some((f) => isEvidenceName(f.name))) {
    throw new HttpError(400, `Attach a screenshot or a screen recording as proof for "${body.result}" (PNG, JPG, GIF, WEBP, WEBM or MP4).`);
  }
  const caseIds = [].concat(body.case_ids || []).map((c) => String(c).trim().toUpperCase()).filter(Boolean);
  for (const c of caseIds) if (!get('SELECT 1 FROM test_cases WHERE case_id = ?', c)) throw new HttpError(404, `Test case ${c} does not exist.`);
  const wantsNewCase = !!body.new_case?.scenario?.trim();
  if (!caseIds.length && !wantsNewCase && !all('SELECT 1 FROM bug_cases WHERE bug_id = ?', bug.id).length) {
    throw new HttpError(400, 'Link a related test case, or let Test Lab create one from this bug.');
  }
  // Suites to add the bug's cases to when it is VERIFIED (Regression and/or E2E)
  const suiteKinds = [].concat(body.suites ?? ['Regression']).filter((k) => ['Regression', 'E2E'].includes(k));

  let outcome = []; let retestId; let createdCase = null;
  transaction(() => {
    if (wantsNewCase) createdCase = createCaseFromBug(bug, body.new_case, user.id);
    const allCases = [...new Set([...caseIds, ...(createdCase ? [createdCase] : []), ...all('SELECT case_id FROM bug_cases WHERE bug_id = ?', bug.id).map((c) => c.case_id)])];
    retestId = run(`INSERT INTO retests (bug_id, case_id, build_id, environment, tester_id, result, actual_result, remarks, ado_rev_at_retest, ado_state_at_retest)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, bug.id, allCases.join(', '), build.id, build.environment, user.id, body.result, body.actual_result, body.remarks || '', bug.ado_rev || 0, bug.ado_state || '').lastInsertRowid;
    allCases.forEach((c) => run('INSERT OR IGNORE INTO bug_cases (bug_id, case_id, linked_by) VALUES (?, ?, ?)', bug.id, c, user.id));
    // Verified → the bug moves to "Verified" and its cases go into the chosen suites.
    // Other results → cases are only linked (the bug stays in the retest queue).
    outcome = body.result === 'Verified'
      ? addToSuites(bug, allCases, build.build_number, user.id, suiteKinds)
      : allCases.map((c) => ({ caseId: c, action: 'linked to the bug (suites change only when Verified)' }));
    if (createdCase) outcome.unshift({ caseId: createdCase, action: 'test case created from the bug' });
  });
  saveAttachments('retest', retestId, body.attachments, user.id);
  const adoComment = `Retest ${body.result} on ${build.environment} build ${build.build_number} by ${user.name}: ${body.actual_result}${body.remarks ? ' — ' + body.remarks : ''}`;
  audit(user, 'retest.record', 'bug', bug.id, { result: body.result, build: build.build_number, regression: outcome });
  // A bug pushed from Test Lab: the retest goes to ADO now, with the tester's own connection (server/adoRetest.js).
  // Any other bug (e.g. from an ADO CSV): the comment is only prepared, never sent.
  // The tester confirms every ADO write in a window first (1-Dec-2026): sendAdo === false = "save in Test Lab only";
  // the retest then waits with a "Send to ADO" button in the bug's retest history.
  let ado = null;
  if (isPushed(bug) && can(user, 'ado.write') && body.sendAdo === false) {
    run('UPDATE retests SET ado_update = ? WHERE id = ?', 'not sent: kept in Test Lab — you chose to send it to ADO later.', retestId);
    ado = { sent: false, later: true, message: 'Kept in Test Lab. Press "Send to ADO" in the bug\'s retest history when you are ready.', notes: [] };
  } else if (isPushed(bug) && can(user, 'ado.write')) {
    ado = await sendRetestToAdo(user, bug.id, retestId);
    audit(user, ado.sent ? 'ado.retest' : 'ado.retest-not-sent', 'bug', bug.id, { ado_id: bug.ado_id, result: body.result, state: ado.state || '', message: ado.message });
  } else {
    run("UPDATE retests SET ado_update = ? WHERE id = ?", isPushed(bug) ? 'not sent: you may not send retest results to ADO (permission ado.write).' : `prepared: ${adoComment}`, retestId);
  }
  sendJson(res, 200, { id: retestId, regression: outcome, createdCase, adoComment, ado });
});

module.exports = { upsertBug };
