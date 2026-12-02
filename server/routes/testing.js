// ------------------------------------------------------------------
// Test cases, suites, assignments, builds and execution history.
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { route, sendJson, sendFile, HttpError } = require('../http');
const { all, get, run, transaction } = require('../db');
const { audit, can } = require('../auth');
const { STATE_LABELS, NEW_CASE_STATE, recordNewCase, changeCaseStates } = require('../workflow');
const { readiness } = require('../../utils/caseSteps');

/** Can this case run automatically? (its own spec, or steps the step runner can follow — utils/caseSteps.js) */
function autoRunOf(tc) {
  const { automatedIdSet } = require('./automation');
  if (automatedIdSet().has(tc.case_id)) return { hasSpec: true, ready: true, problems: [], warnings: [], steps: [] };
  // "Run by hand": tested by hand on purpose — not a case whose steps need details
  if (tc.run_mode === 'manual') return { hasSpec: false, manual: true, reason: tc.manual_reason || '', ready: false, problems: [], warnings: [], steps: [] };
  const r = readiness(tc);
  // not runnable yet: the built-in converter's version of the steps (2-Dec-2026), offered with "Use these steps"
  let suggestion = null;
  if (!r.ready && String(tc.steps || '').trim()) {
    const conv = require('../../utils/autoSteps').convertCase(tc);
    if (conv.converted) suggestion = { steps: conv.suggestion, ready: conv.ready, converted: conv.converted, total: conv.total, left: conv.unconverted };
  }
  return { hasSpec: false, ready: r.ready, problems: r.problems, warnings: r.warnings, steps: r.steps.map((s) => ({ line: s.line, ok: s.ok })), suggestion };
}

const EXEC_STATUSES = ['Pass', 'Fail', 'Blocked', 'Not Run'];
const CASE_FIELDS = ['module', 'feature', 'scenario', 'preconditions', 'steps', 'expected', 'priority', 'test_type', 'automation_ref'];
// next to the database (data/attachments for the real one; a demo / validation copy keeps its own)
const { ATTACH_DIR, isEvidenceName, linkAttachments } = require('../evidence');

/** Saves base64 uploads [{name, data}] and links them to an execution or retest. */
function saveAttachments(ownerType, ownerId, files, userId) {
  if (!Array.isArray(files) || !files.length) return [];
  fs.mkdirSync(ATTACH_DIR, { recursive: true });
  return files.slice(0, 5).map((f) => {
    const safe = String(f.name || 'file').replace(/[^\w.-]/g, '_').slice(-80);
    const fileName = `${ownerType}-${ownerId}-${Date.now()}-${safe}`;
    fs.writeFileSync(path.join(ATTACH_DIR, fileName), Buffer.from(String(f.data || '').replace(/^data:[^,]+,/, ''), 'base64'));
    return run('INSERT INTO attachments (owner_type, owner_id, file_path, original_name, uploaded_by) VALUES (?, ?, ?, ?, ?)', ownerType, ownerId, fileName, f.name, userId).lastInsertRowid;
  });
}

const ENVIRONMENTS = ['US13', 'US3', 'PRODUCTION'];

/** The current (latest) build of an environment — the only build testers work on. */
function currentBuild(environment) {
  return get('SELECT * FROM builds WHERE environment = ? ORDER BY datetime(created_at) DESC, id DESC LIMIT 1', String(environment || '').toUpperCase()) || null;
}

/** Build for a new result: the environment's current build (or an explicit build id, for older clients). */
function buildForResult(body) {
  if (body.environment) {
    const b = currentBuild(body.environment);
    if (!b) throw new HttpError(400, `No current build is known for ${body.environment} yet. Set it in Environments, or run an automated smoke test to detect it.`);
    return b;
  }
  return body.build_id ? get('SELECT * FROM builds WHERE id = ?', body.build_id) : null;
}

// ---------- environments: each one is always on its latest build ----------
route('GET', '/api/environments', 'signed-in', ({ res }) => {
  sendJson(res, 200, ENVIRONMENTS.map((env) => ({ environment: env, name: env === 'PRODUCTION' ? 'Production' : env, build: currentBuild(env) })));
});

/** Sets a new current build for an environment (older builds stay only as history). */
route('POST', '/api/environments/:env/build', 'builds.manage', ({ res, params, body, user }) => {
  const env = params.env.toUpperCase(); const num = String(body.build_number || '').trim();
  if (!ENVIRONMENTS.includes(env)) throw new HttpError(400, 'Unknown environment.');
  if (!num) throw new HttpError(400, 'Build number is required.');
  const existing = get('SELECT * FROM builds WHERE environment = ? AND build_number = ?', env, num);
  if (existing) {
    // the same build again becomes current (e.g. after a rollback)
    run("UPDATE builds SET created_at = datetime('now'), release_notes = COALESCE(NULLIF(?, ''), release_notes) WHERE id = ?", body.release_notes || '', existing.id);
  } else {
    run('INSERT INTO builds (environment, build_number, release_date, release_notes, created_by) VALUES (?, ?, ?, ?, ?)', env, num, body.release_date || null, body.release_notes || '', user.id);
  }
  audit(user, 'build.current', 'environment', env, { build: num });
  sendJson(res, 200, { ok: true, build: currentBuild(env) });
});

// ---------- suites ----------
route('GET', '/api/suites', 'cases.view', ({ res }) => {
  sendJson(res, 200, all(`SELECT s.*, (SELECT COUNT(*) FROM suite_cases sc WHERE sc.suite_id = s.id) AS cases FROM suites s ORDER BY s.id`));
});

// ---------- test cases ----------
route('GET', '/api/cases', 'cases.view', ({ res, query }) => {
  const where = []; const args = [];
  if (query.suite) { where.push('tc.case_id IN (SELECT case_id FROM suite_cases WHERE suite_id = ?)'); args.push(query.suite); }
  if (query.module) { where.push('tc.module = ?'); args.push(query.module); }
  if (query.priority) { where.push('tc.priority = ?'); args.push(query.priority); }
  if (query.q) { where.push('(tc.case_id LIKE ? OR tc.scenario LIKE ? OR tc.feature LIKE ?)'); args.push(`%${query.q}%`, `%${query.q}%`, `%${query.q}%`); }
  if (query.bug) { where.push('tc.case_id IN (SELECT case_id FROM bug_cases bc JOIN bugs b ON b.id = bc.bug_id WHERE b.ado_id = ? OR b.id = ?)'); args.push(query.bug, query.bug); }
  if (query.tester) { where.push('tc.case_id IN (SELECT case_id FROM assignments WHERE tester_id = ?' + (query.suite ? ' AND suite_id = ?' : '') + ')'); args.push(query.tester); if (query.suite) args.push(query.suite); }
  const rows = all(`SELECT tc.*,
      (SELECT GROUP_CONCAT(s.name, ', ') FROM suite_cases sc JOIN suites s ON s.id = sc.suite_id WHERE sc.case_id = tc.case_id) AS suites,
      (SELECT GROUP_CONCAT(COALESCE(b.ado_id, 'L' || b.id), ', ') FROM bug_cases bc JOIN bugs b ON b.id = bc.bug_id WHERE bc.case_id = tc.case_id) AS bugs,
      (SELECT u.name FROM assignments a JOIN users u ON u.id = a.tester_id WHERE a.case_id = tc.case_id ${query.suite ? 'AND a.suite_id = ' + Number(query.suite) : ''} LIMIT 1) AS tester
    FROM test_cases tc ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY tc.case_id LIMIT 5000`, ...args);
  const buildId = query.build ? Number(query.build) : null;
  // status and actual result of the latest execution (in the chosen build, when one is given)
  const latest = buildId
    ? (id) => get('SELECT status, actual_result FROM executions WHERE case_id = ? AND build_id = ? ORDER BY id DESC LIMIT 1', id, buildId)
    : (id) => get('SELECT status, actual_result FROM executions WHERE case_id = ? ORDER BY id DESC LIMIT 1', id);
  for (const r of rows) { const e = latest(r.case_id); r.status = e?.status || 'Not Run'; r.actual = e?.actual_result || ''; }
  sendJson(res, 200, query.status ? rows.filter((r) => r.status === query.status) : rows);
});

route('GET', '/api/cases/:caseId', 'cases.view', ({ res, params }) => {
  const tc = get('SELECT * FROM test_cases WHERE case_id = ?', params.caseId);
  if (!tc) throw new HttpError(404, 'Test case not found.');
  tc.suites = all('SELECT s.id, s.name, sc.reason_added, sc.added_at FROM suite_cases sc JOIN suites s ON s.id = sc.suite_id WHERE sc.case_id = ?', tc.case_id);
  tc.bugs = all('SELECT b.id, b.ado_id, b.title, b.ado_state FROM bug_cases bc JOIN bugs b ON b.id = bc.bug_id WHERE bc.case_id = ?', tc.case_id);
  tc.executions = all(`SELECT e.*, b.build_number, s.name AS suite FROM executions e LEFT JOIN builds b ON b.id = e.build_id LEFT JOIN suites s ON s.id = e.suite_id
                       WHERE e.case_id = ? ORDER BY e.id DESC LIMIT 200`, tc.case_id);
  for (const e of tc.executions) e.attachments = all("SELECT id, original_name FROM attachments WHERE owner_type = 'execution' AND owner_id = ?", e.id);
  tc.versions = all('SELECT v.changed_at, u.name AS changed_by FROM test_case_versions v LEFT JOIN users u ON u.id = v.changed_by WHERE v.case_id = ? ORDER BY v.id DESC', tc.case_id);
  // Approvals: the case's lifecycle state and its history (newest first)
  tc.stateLabel = STATE_LABELS[tc.state] || tc.state;
  tc.stateHistory = all('SELECT from_state, to_state, changed_by_name, note, source, created_at FROM case_state_history WHERE case_id = ? ORDER BY id DESC', tc.case_id);
  tc.autoRun = autoRunOf(tc);
  sendJson(res, 200, tc);
});

/** "Run by hand" on / off for a written case: { manual: true, reason } or { manual: false }. */
route('PUT', '/api/cases/:caseId/run-mode', 'cases.edit', ({ res, params, body, user }) => {
  const tc = get('SELECT * FROM test_cases WHERE case_id = ?', params.caseId);
  if (!tc) throw new HttpError(404, 'Test case not found.');
  const manual = !!body.manual;
  const reason = manual ? String(body.reason || '').trim().slice(0, 500) : '';
  if (manual && !reason) throw new HttpError(400, 'Say why this case is run by hand.');
  run("UPDATE test_cases SET run_mode = ?, manual_reason = ?, updated_at = datetime('now') WHERE case_id = ?", manual ? 'manual' : '', reason, tc.case_id);
  audit(user, manual ? 'case.run-by-hand' : 'case.run-automatic', 'case', tc.case_id, manual ? { reason } : undefined);
  sendJson(res, 200, { ok: true, autoRun: autoRunOf(get('SELECT * FROM test_cases WHERE case_id = ?', tc.case_id)) });
});

/** Live check while the tester writes a case: can its steps run automatically, and what is missing? */
route('POST', '/api/step-check', 'cases.view', ({ res, body }) => {
  const r = readiness({ steps: body.steps, expected: body.expected });
  sendJson(res, 200, { ready: r.ready, problems: r.problems, warnings: r.warnings, steps: r.steps.map((s) => ({ line: s.line, ok: s.ok })) });
});

route('POST', '/api/cases', 'cases.edit', ({ res, body, user }) => {
  const caseId = String(body.case_id || '').trim().toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9_.-]{2,40}$/.test(caseId)) throw new HttpError(400, 'Test Case ID: 3–40 letters, numbers, dot, dash or underscore (e.g. SAN-LV-030).');
  if (!body.scenario?.trim()) throw new HttpError(400, 'Test Scenario is required.');
  if (get('SELECT 1 FROM test_cases WHERE case_id = ?', caseId)) throw new HttpError(409, `${caseId} already exists — open it instead of creating a duplicate.`);
  // the author chooses the testing type (tester, 30-Nov-2026): at least one existing suite
  const suiteIds = [].concat(body.suites || []).map(Number).filter((id) => get('SELECT 1 FROM suites WHERE id = ?', id));
  if (!suiteIds.length) throw new HttpError(400, 'Choose the testing type: Smoke, Sanity, Regression or E2E.');
  transaction(() => {
    // Approval flow (30-Nov-2026): a new case waits for approval; it runs only once Active.
    // The chosen testing type is kept as requested_suites: the case joins those suites when approved.
    run(`INSERT INTO test_cases (case_id, ${CASE_FIELDS.join(', ')}, state, requested_suites, source, created_by) VALUES (?, ${CASE_FIELDS.map(() => '?').join(', ')}, ?, ?, 'manual', ?)`,
      caseId, ...CASE_FIELDS.map((f) => body[f] ?? ''), NEW_CASE_STATE, suiteIds.join(','), user.id);
    recordNewCase(caseId, NEW_CASE_STATE, 'Created in Test Lab', user);
  });
  audit(user, 'case.create', 'case', caseId);
  sendJson(res, 200, { case_id: caseId });
});

route('PUT', '/api/cases/:caseId', 'cases.edit', ({ res, params, body, user }) => {
  const before = get('SELECT * FROM test_cases WHERE case_id = ?', params.caseId);
  if (!before) throw new HttpError(404, 'Test case not found.');
  const wasReady = autoRunOf(before);
  let stateChange = null;
  transaction(() => {
    run('INSERT INTO test_case_versions (case_id, snapshot, changed_by) VALUES (?, ?, ?)', before.case_id, JSON.stringify(before), user.id);
    run(`UPDATE test_cases SET ${CASE_FIELDS.map((f) => `${f} = ?`).join(', ')}, updated_at = datetime('now') WHERE case_id = ?`,
      ...CASE_FIELDS.map((f) => body[f] ?? before[f]), before.case_id);
    // a written case (step runner): its steps decide whether it can run automatically
    const now = autoRunOf(get('SELECT * FROM test_cases WHERE case_id = ?', before.case_id));
    if (!now.hasSpec && before.state === 'approved' && now.ready) {
      changeCaseStates([before.case_id], 'active', 'Its steps can now run automatically (step runner)', user, new Set([before.case_id]));
      stateChange = 'active';
    } else if (!now.hasSpec && before.state === 'active' && wasReady.ready && !now.ready) {
      // the edit broke steps that used to run: it leaves the runs until fixed and approved again
      changeCaseStates([before.case_id], 'needs-maintenance', `Its steps can no longer run automatically: ${now.problems.map((p) => (p.step ? `step ${p.step}: ` : '') + p.message).join(' ')}`.slice(0, 500), user, new Set());
      stateChange = 'needs-maintenance';
    }
  });
  audit(user, 'case.update', 'case', before.case_id, stateChange ? { state: stateChange } : undefined);
  sendJson(res, 200, { ok: true, stateChange });
});

// add / remove a case in a suite (the case itself is never copied or deleted)
route('POST', '/api/suites/:suiteId/cases', 'suites.manage', ({ res, params, body, user }) => {
  const ids = [].concat(body.case_ids || []);
  ids.forEach((c) => run('INSERT OR IGNORE INTO suite_cases (suite_id, case_id, reason_added, added_by) VALUES (?, ?, ?, ?)', params.suiteId, c, body.reason || 'Added manually', user.id));
  audit(user, 'suite.add', 'suite', params.suiteId, { cases: ids, reason: body.reason });
  sendJson(res, 200, { ok: true });
});

route('DELETE', '/api/suites/:suiteId/cases/:caseId', 'suites.manage', ({ res, params, user }) => {
  run('DELETE FROM suite_cases WHERE suite_id = ? AND case_id = ?', params.suiteId, params.caseId);
  audit(user, 'suite.remove', 'suite', params.suiteId, { case: params.caseId });
  sendJson(res, 200, { ok: true });
});

route('POST', '/api/suites/:suiteId/assign', 'suites.manage', ({ res, params, body, user }) => {
  const tester = get("SELECT id, name FROM users WHERE id = ? AND status = 'active'", body.tester_id);
  if (!tester) throw new HttpError(400, 'Choose an active tester.');
  for (const c of [].concat(body.case_ids || [])) {
    run('INSERT INTO assignments (suite_id, case_id, tester_id, assigned_by) VALUES (?, ?, ?, ?) ON CONFLICT(suite_id, case_id) DO UPDATE SET tester_id = excluded.tester_id, assigned_by = excluded.assigned_by, assigned_at = datetime(\'now\')',
      params.suiteId, c, tester.id, user.id);
  }
  audit(user, 'suite.assign', 'suite', params.suiteId, { tester: tester.name, cases: body.case_ids });
  sendJson(res, 200, { ok: true });
});

// ---------- builds ----------
route('GET', '/api/builds', 'signed-in', ({ res }) => {
  const rows = all('SELECT b.*, u.name AS created_by_name FROM builds b LEFT JOIN users u ON u.id = b.created_by ORDER BY datetime(b.created_at) DESC, b.id DESC');
  for (const b of rows) {
    const counts = all('SELECT status, COUNT(*) AS n FROM (SELECT case_id, status FROM executions WHERE build_id = ? AND id IN (SELECT MAX(id) FROM executions WHERE build_id = ? GROUP BY case_id)) GROUP BY status', b.id, b.id);
    b.results = Object.fromEntries(counts.map((c) => [c.status, c.n]));
    b.retests = get('SELECT COUNT(*) AS n FROM retests WHERE build_id = ?', b.id).n;
  }
  sendJson(res, 200, rows);
});

route('POST', '/api/builds', 'builds.manage', ({ res, body, user }) => {
  const env = String(body.environment || '').trim().toUpperCase(); const num = String(body.build_number || '').trim();
  if (!['US13', 'US3', 'PRODUCTION'].includes(env)) throw new HttpError(400, 'Choose US13, US3 or Production.');
  if (!num) throw new HttpError(400, 'Build number is required.');
  if (get('SELECT 1 FROM builds WHERE environment = ? AND build_number = ?', env, num)) throw new HttpError(409, `Build ${num} already exists for ${env}.`);
  const info = run('INSERT INTO builds (environment, build_number, release_date, release_notes, created_by) VALUES (?, ?, ?, ?, ?)', env, num, body.release_date || null, body.release_notes || '', user.id);
  audit(user, 'build.create', 'build', info.lastInsertRowid, { env, num });
  sendJson(res, 200, { id: info.lastInsertRowid });
});

route('PUT', '/api/builds/:id', 'builds.manage', ({ res, params, body, user }) => {
  const b = get('SELECT * FROM builds WHERE id = ?', params.id); if (!b) throw new HttpError(404, 'Build not found.');
  run('UPDATE builds SET release_date = ?, release_notes = ? WHERE id = ?', body.release_date ?? b.release_date, body.release_notes ?? b.release_notes, b.id);
  audit(user, 'build.update', 'build', b.id);
  sendJson(res, 200, { ok: true });
});

/** What changed since the previous build of the same environment. */
route('GET', '/api/builds/:id/summary', 'signed-in', ({ res, params }) => {
  const b = get('SELECT * FROM builds WHERE id = ?', params.id); if (!b) throw new HttpError(404, 'Build not found.');
  const prev = get('SELECT * FROM builds WHERE environment = ? AND datetime(created_at) < datetime(?) ORDER BY datetime(created_at) DESC LIMIT 1', b.environment, b.created_at);
  const since = prev?.created_at || '1970-01-01';
  const { retestDecision } = require('../workflow');
  sendJson(res, 200, {
    build: b, previous: prev || null,
    newBugs: all('SELECT id, ado_id, title, ado_state FROM bugs WHERE datetime(created_at) >= datetime(?) ORDER BY id DESC', since),
    newCases: all('SELECT case_id, scenario, module FROM test_cases WHERE datetime(created_at) >= datetime(?) ORDER BY case_id', since),
    retestQueue: all('SELECT * FROM bugs WHERE dismissed_at IS NULL').map((bug) => ({ bug, d: retestDecision(bug) })).filter((x) => x.d.pending).map((x) => ({ id: x.bug.id, ado_id: x.bug.ado_id, title: x.bug.title, reason: x.d.reason })),
    regressionCases: get("SELECT COUNT(*) AS n FROM suite_cases sc JOIN suites s ON s.id = sc.suite_id WHERE s.kind = 'Regression'").n,
  });
});

// ---------- manual execution (append-only) ----------
route('POST', '/api/executions', 'executions.record', ({ res, body, user }) => {
  if (!EXEC_STATUSES.includes(body.status)) throw new HttpError(400, `Status must be one of ${EXEC_STATUSES.join(', ')}.`);
  if (!get('SELECT 1 FROM test_cases WHERE case_id = ?', body.case_id)) throw new HttpError(404, 'Test case not found.');
  const build = buildForResult(body);
  if (!build) throw new HttpError(400, 'Choose the environment you tested.');
  if (['Fail', 'Blocked'].includes(body.status) && !String(body.actual_result || '').trim()) throw new HttpError(400, 'Describe the actual result for Fail or Blocked.');
  // Evidence is mandatory for a failure (tester's rule, 30-Nov-2026)
  if (body.status === 'Fail' && !(body.attachments || []).some((f) => isEvidenceName(f.name))) {
    throw new HttpError(400, 'Attach a screenshot or a screen recording of the failure (PNG, JPG, GIF, WEBP, WEBM or MP4) — it is required for Fail.');
  }
  const info = run(`INSERT INTO executions (case_id, suite_id, build_id, environment, tester_id, tester_label, status, actual_result, remarks, source)
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'manual')`, body.case_id, body.suite_id || null, build.id, build.environment, user.id, user.name, body.status, body.actual_result || '', body.remarks || '');
  const attachmentIds = saveAttachments('execution', info.lastInsertRowid, body.attachments, user.id);
  audit(user, 'execution.record', 'case', body.case_id, { status: body.status, build: build.build_number });
  // Failed → the tester decides first (Failed cases list): Create bug / Try to reproduce / Dismiss (tester's rule, 29-Nov)
  let review = null;
  if (body.status === 'Fail') {
    const { recordFailure } = require('../autobug');
    review = recordFailure({ caseId: body.case_id, environment: build.environment, build: build.build_number, buildId: build.id,
      actual: body.actual_result, failureType: body.failure_type || 'Application defect', source: 'manual' });
    linkAttachments(attachmentIds, 'failure', review.reviewId);   // the evidence travels with the failure to the bug
  }
  sendJson(res, 200, { id: info.lastInsertRowid, review });
});

route('GET', '/api/attachments/:id', 'signed-in', ({ res, params, user }) => {
  const a = get('SELECT * FROM attachments WHERE id = ?', params.id); if (!a) throw new HttpError(404, 'Not found.');
  if (!can(user, ['retest', 'failure', 'bug'].includes(a.owner_type) ? 'bugs.view' : 'cases.view')) throw new HttpError(403, 'Not permitted.');
  sendFile(res, ATTACH_DIR, a.file_path, { 'Content-Disposition': `inline; filename="${String(a.original_name).replace(/"/g, '')}"` });
});

module.exports = { saveAttachments, currentBuild, buildForResult };
