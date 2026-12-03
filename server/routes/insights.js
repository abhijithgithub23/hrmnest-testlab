// ------------------------------------------------------------------
// Dashboard figures and reports — every number is counted from the database.
// Export: CSV (opens in Excel) and PDF (rendered by Playwright's Chromium).
// ------------------------------------------------------------------
const { route, sendJson, HttpError } = require('../http');
const { all, get } = require('../db');
const { can } = require('../auth');
const { retestDecision } = require('../workflow');

/** Latest status of every case of a suite, for one build (or across builds). */
function suiteBreakdown(suiteId, buildId) {
  const cases = all('SELECT case_id FROM suite_cases WHERE suite_id = ?', suiteId).map((c) => c.case_id);
  const tally = { total: cases.length, Pass: 0, Fail: 0, Blocked: 0, 'Not Run': 0, Recorded: 0 };
  const latest = buildId
    ? all('SELECT case_id, status FROM executions WHERE id IN (SELECT MAX(id) FROM executions WHERE build_id = ? AND suite_id = ? GROUP BY case_id)', buildId, suiteId)
    : all('SELECT case_id, status FROM executions WHERE id IN (SELECT MAX(id) FROM executions WHERE suite_id = ? GROUP BY case_id)', suiteId);
  const map = new Map(latest.map((l) => [l.case_id, l.status]));
  for (const c of cases) {
    let s = map.get(c) || 'Not Run';
    if (s === 'Skipped') s = 'Not Run';
    tally[s] = (tally[s] || 0) + 1;
  }
  return tally;
}

function currentBuilds() {
  return all(`SELECT * FROM builds b WHERE id = (SELECT id FROM builds b2 WHERE b2.environment = b.environment ORDER BY datetime(b2.created_at) DESC, b2.id DESC LIMIT 1) ORDER BY environment`);
}

/**
 * Time taken per module on a build: for each test case its LATEST automated result with a duration,
 * grouped by module and testing type. Manual results have no duration and are not counted.
 * Returns rows sorted by total time: { module, total, cases, avg, phases: {Smoke:{sec,cases}…}, slowest:{id,sec}, lastRun }.
 */
function moduleTimes(build) {
  if (!build) return [];
  const { readAutomatedCases } = require('./automation');
  const info = new Map(readAutomatedCases().map((c) => [c.id, c]));
  const PH = { smoke: 'Smoke', sanity: 'Sanity', regression: 'Regression', e2e: 'E2E' };
  const label = (m) => require('../modules').moduleName(m);          // real HRMNest module names
  // Latest RUN of each case (by when it ran, not by when it was stored), one row per case
  const rows = all(`SELECT e.case_id, e.duration_sec, e.created_at, t.module FROM executions e JOIN test_cases t ON t.case_id = e.case_id
                    WHERE e.build_id = ? AND e.duration_sec IS NOT NULL
                      AND e.id = (SELECT x.id FROM executions x WHERE x.case_id = e.case_id AND x.build_id = e.build_id AND x.duration_sec IS NOT NULL
                                  ORDER BY datetime(x.created_at) DESC, x.id DESC LIMIT 1)`, build.id);
  const by = new Map();
  for (const r of rows) {
    const c = info.get(r.case_id);
    const module = label(c?.module || r.module);
    const phase = PH[c?.phase] || (r.case_id.startsWith('SMK') ? 'Smoke' : r.case_id.startsWith('SAN') ? 'Sanity' : 'Regression');
    const m = by.get(module) || { module, total: 0, cases: 0, phases: {}, slowest: null, lastRun: '' };
    m.total += r.duration_sec; m.cases++;
    m.phases[phase] = m.phases[phase] || { sec: 0, cases: 0 };
    m.phases[phase].sec += r.duration_sec; m.phases[phase].cases++;
    if (!m.slowest || r.duration_sec > m.slowest.sec) m.slowest = { id: r.case_id, sec: r.duration_sec };
    if (r.created_at > m.lastRun) m.lastRun = r.created_at;
    by.set(module, m);
  }
  return [...by.values()].map((m) => ({ ...m, total: Math.round(m.total), avg: Math.round((m.total / m.cases) * 10) / 10 })).sort((a, b) => b.total - a.total);
}

/**
 * Estimated duration (seconds) of every automated case:
 *   measured before  → the median of its past automated durations (any build, any server)
 *   never run        → spec case: the average of measured cases in the same module, else of the same testing type,
 *                      else 60 s; case written in Test Lab (step runner): from its own steps (stepSeconds)
 * Returns Map(caseId → { sec, measured: true|false }).
 * Note: cases behind a yes / skipped for test data finish in seconds when skipped; the estimate is for a real run.
 * 2-Dec-2026 (tester): cases that run from their steps were missing here (only spec files were read), so adding
 * test cases did not change the estimate. Every runnable case is now included.
 */
const STEP_SEC = 4;          // one ordinary step (click, type, check) with the runner's settle time
const START_SEC = 15;        // browser start and sign-in
/** Seconds a written case's steps take: waits as written, every other step STEP_SEC. */
function stepSeconds(steps) {
  const lines = String(steps || '').split(/\r?\n/).map((l) => l.replace(/^\s*\d+[.)]\s*/, '').trim()).filter((l) => l && !/^finally:?$/i.test(l));
  let sec = START_SEC;
  for (const l of lines) {
    const s = l.match(/^wait\s+(\d+)\s+seconds?\b/i); const m = l.match(/^wait\s+(\d+)\s+minutes?\b/i);
    if (s) sec += Number(s[1]);
    else if (m) sec += Number(m[1]) * 60;
    else if (/^wait until\b/i.test(l)) sec += 30 * 60;               // waiting for a branch clock: up to the next half hour or so
    else sec += STEP_SEC;
  }
  return sec;
}
function caseEstimates() {
  const { runnableCases } = require('./automation');
  const cases = runnableCases();                     // spec cases + cases whose steps run automatically
  const hist = new Map();
  for (const r of all("SELECT case_id, duration_sec FROM executions WHERE source = 'automation' AND duration_sec > 0")) {
    if (!hist.has(r.case_id)) hist.set(r.case_id, []);
    hist.get(r.case_id).push(r.duration_sec);
  }
  const median = (a) => { const s = [...a].sort((x, y) => x - y); const m = Math.floor(s.length / 2); return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const known = new Map(cases.filter((c) => hist.has(c.id)).map((c) => [c.id, median(hist.get(c.id))]));
  const avgOf = (filter) => { const v = cases.filter((c) => known.has(c.id) && filter(c)).map((c) => known.get(c.id)); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const out = new Map();
  for (const c of cases) {
    if (known.has(c.id)) { out.set(c.id, { sec: known.get(c.id), measured: true }); continue; }
    if (c.stepRunner) { out.set(c.id, { sec: stepSeconds(c.steps), measured: false }); continue; }
    const est = avgOf((x) => x.module === c.module) ?? avgOf((x) => x.phase === c.phase) ?? avgOf(() => true) ?? 60;
    out.set(c.id, { sec: est, measured: false });
  }
  return { cases, est: out };
}

/** Estimated full-run time per module and testing type, for the dashboard. */
function moduleEstimates() {
  const { cases, est } = caseEstimates();
  const PH = { smoke: 'Smoke', sanity: 'Sanity', regression: 'Regression', e2e: 'E2E' };
  const label = (m) => require('../modules').moduleName(m);          // real HRMNest module names
  const by = new Map();
  for (const c of cases) {
    const module = label(c.module); const phase = PH[c.phase] || 'Smoke'; const e = est.get(c.id);
    const m = by.get(module) || { module, sec: 0, cases: 0, measured: 0, phases: {} };
    m.sec += e.sec; m.cases++; if (e.measured) m.measured++;
    m.phases[phase] = m.phases[phase] || { sec: 0, cases: 0 };
    m.phases[phase].sec += e.sec; m.phases[phase].cases++;
    by.set(module, m);
  }
  return [...by.values()].map((m) => ({ ...m, sec: Math.round(m.sec) }));
}

// Per-case estimates for the Runs page ("▶ Run 12 (≈ 9m)")
route('GET', '/api/estimates', 'dashboard.view', ({ res }) => {
  const { est } = caseEstimates();
  sendJson(res, 200, Object.fromEntries([...est].map(([id, e]) => [id, Math.round(e.sec)])));
});

route('GET', '/api/dashboard', 'dashboard.view', ({ res, query }) => {
  const builds = currentBuilds();
  // The chosen environment's current (latest) build
  const build = query.env ? (builds.find((b) => b.environment === String(query.env).toUpperCase()) || null)
    : query.build ? get('SELECT * FROM builds WHERE id = ?', query.build) : (builds.find((b) => b.environment === 'US13') || builds[0] || null);
  // automated = Active cases of the suite that ▶ Run runs (same rule as the suite page), shown next to the total (2-Dec-2026)
  const { runnableCases, withStates } = require('./automation');
  const activeRunnable = withStates(runnableCases()).filter((c) => c.state === 'active');
  const suites = all('SELECT * FROM suites ORDER BY id').map((s) => {
    const phase = s.kind.toLowerCase(); const stats = suiteBreakdown(s.id, build?.id);
    const inSuite = new Set(all('SELECT case_id FROM suite_cases WHERE suite_id = ?', s.id).map((r) => r.case_id));
    stats.automated = activeRunnable.filter((c) => inSuite.has(c.id) && (c.phases || [c.phase]).includes(phase)).length;
    return { ...s, stats };
  });
  const bugs = all('SELECT * FROM bugs WHERE dismissed_at IS NULL').map((b) => ({ ...b, d: retestDecision(b) }));   // dismissed bugs not counted
  const verifiedBugs = get("SELECT COUNT(DISTINCT bug_id) AS n FROM retests WHERE result = 'Verified'").n;
  const regression = suites.find((s) => s.kind === 'Regression');
  const totalCases = get('SELECT COUNT(*) AS n FROM test_cases').n;
  const regressionExecuted = regression ? regression.stats.total - regression.stats['Not Run'] : 0;
  // Top-row totals count every test case ONCE (a case in two suites is not counted twice)
  const latestInBuild = build
    ? all('SELECT case_id, status FROM executions WHERE id IN (SELECT MAX(id) FROM executions WHERE build_id = ? GROUP BY case_id)', build.id)
    : [];
  const totals = { Pass: 0, Fail: 0, Blocked: 0, Recorded: 0 };
  for (const l of latestInBuild) if (totals[l.status] !== undefined) totals[l.status]++;
  totals['Not Run'] = totalCases - totals.Pass - totals.Fail - totals.Blocked - totals.Recorded;
  const testers = all(`SELECT u.id, u.name,
      (SELECT COUNT(*) FROM assignments a WHERE a.tester_id = u.id) AS assigned,
      (SELECT COUNT(*) FROM executions e WHERE e.tester_id = u.id ${build ? 'AND e.build_id = ' + Number(build.id) : ''}) AS executed,
      (SELECT COUNT(*) FROM executions e WHERE e.tester_id = u.id AND e.status = 'Pass' ${build ? 'AND e.build_id = ' + Number(build.id) : ''}) AS passed,
      (SELECT COUNT(*) FROM retests r WHERE r.tester_id = u.id ${build ? 'AND r.build_id = ' + Number(build.id) : ''}) AS retests
    FROM users u WHERE u.status = 'active' ORDER BY executed DESC, u.name`);
  const activity = all(`SELECT at, user_name, action, object_type, object_id FROM audit_log WHERE action NOT IN ('login') ORDER BY id DESC LIMIT 12`);
  sendJson(res, 200, {
    build, currentBuilds: builds, suites, totalCases, moduleTimes: moduleTimes(build), moduleEstimates: moduleEstimates(),
    totals, pendingRetests: bugs.filter((b) => b.d.pending).length, verifiedBugs, totalBugs: bugs.length,
    regression: { cases: regression?.stats.total || 0, executedThisBuild: regressionExecuted, coveragePct: totalCases ? Math.round(((regression?.stats.total || 0) / totalCases) * 100) : 0 },
    testers, activity,
  });
});

// ---------- reports ----------
const REPORTS = {
  build: { title: 'Results by build', columns: ['Environment', 'Build', 'Release date', 'Executed', 'Pass', 'Fail', 'Blocked', 'Pass %', 'Retests', 'Verified bugs'],
    rows: () => all('SELECT * FROM builds ORDER BY datetime(created_at) DESC').map((b) => {
      const c = Object.fromEntries(all('SELECT status, COUNT(*) AS n FROM executions WHERE id IN (SELECT MAX(id) FROM executions WHERE build_id = ? GROUP BY case_id) GROUP BY status', b.id).map((r) => [r.status, r.n]));
      const executed = (c.Pass || 0) + (c.Fail || 0) + (c.Blocked || 0);
      return [b.environment, b.build_number, b.release_date || '', executed, c.Pass || 0, c.Fail || 0, c.Blocked || 0, executed ? Math.round(((c.Pass || 0) / executed) * 100) + '%' : '—',
        get('SELECT COUNT(*) AS n FROM retests WHERE build_id = ?', b.id).n, get("SELECT COUNT(DISTINCT bug_id) AS n FROM retests WHERE build_id = ? AND result = 'Verified'", b.id).n];
    }) },
  module: { title: 'Results by module (latest result per case)', columns: ['Module', 'Cases', 'Pass', 'Fail', 'Blocked', 'Not Run', 'Pass %'],
    rows: () => all("SELECT COALESCE(NULLIF(module, ''), '(none)') AS module, case_id FROM test_cases").reduce((acc, r) => {
      const s = get('SELECT status FROM executions WHERE case_id = ? ORDER BY id DESC LIMIT 1', r.case_id)?.status || 'Not Run';
      const m = acc.get(r.module) || { n: 0, Pass: 0, Fail: 0, Blocked: 0, 'Not Run': 0 }; m.n++; m[s === 'Skipped' ? 'Not Run' : s] = (m[s === 'Skipped' ? 'Not Run' : s] || 0) + 1; acc.set(r.module, m); return acc;
    }, new Map()) },
  suite: { title: 'Results by testing type (all builds, latest result per case)', columns: ['Suite', 'Cases', 'Pass', 'Fail', 'Blocked', 'Not Run'],
    rows: () => all('SELECT * FROM suites').map((s) => { const t = suiteBreakdown(s.id, null); return [s.name, t.total, t.Pass, t.Fail, t.Blocked, t['Not Run']]; }) },
  tester: { title: 'Tester-wise execution', columns: ['Tester', 'Role', 'Assigned', 'Executions', 'Pass', 'Fail', 'Blocked', 'Retests', 'Verified'],
    rows: () => all("SELECT u.*, r.name AS role FROM users u JOIN roles r ON r.id = u.role_id ORDER BY u.name").map((u) => {
      const c = Object.fromEntries(all('SELECT status, COUNT(*) AS n FROM executions WHERE tester_id = ? GROUP BY status', u.id).map((r) => [r.status, r.n]));
      return [u.name, u.role, get('SELECT COUNT(*) AS n FROM assignments WHERE tester_id = ?', u.id).n, Object.values(c).reduce((a, b) => a + b, 0), c.Pass || 0, c.Fail || 0, c.Blocked || 0,
        get('SELECT COUNT(*) AS n FROM retests WHERE tester_id = ?', u.id).n, get("SELECT COUNT(*) AS n FROM retests WHERE tester_id = ? AND result = 'Verified'", u.id).n];
    }) },
  bugs: { title: 'Bug status and retesting', columns: ['ADO ID', 'Title', 'Module', 'Severity', 'ADO state', 'Retest queue', 'Reason', 'Last retest', 'Linked cases'],
    rows: () => all('SELECT * FROM bugs WHERE dismissed_at IS NULL ORDER BY CAST(ado_id AS INTEGER) DESC').map((b) => {
      const d = retestDecision(b); const l = get('SELECT r.result, bl.build_number FROM retests r LEFT JOIN builds bl ON bl.id = r.build_id WHERE bug_id = ? ORDER BY r.id DESC LIMIT 1', b.id);
      return [b.ado_id || `L${b.id}`, b.title, b.module, b.severity, b.ado_state, d.pending ? 'Pending' : 'No', d.reason, l ? `${l.result} (${l.build_number})` : '—', all('SELECT case_id FROM bug_cases WHERE bug_id = ?', b.id).map((c) => c.case_id).join(', ')];
    }) },
  regression: { title: 'Regression coverage and cases added from bugs', columns: ['Test Case ID', 'Module', 'Scenario', 'Reason added', 'From bug', 'Added on', 'Latest result'],
    rows: () => all(`SELECT sc.*, tc.module, tc.scenario, b.ado_id FROM suite_cases sc JOIN suites s ON s.id = sc.suite_id JOIN test_cases tc ON tc.case_id = sc.case_id
                     LEFT JOIN bugs b ON b.id = sc.added_from_bug_id WHERE s.kind = 'Regression' ORDER BY sc.added_at DESC`)
      .map((r) => [r.case_id, r.module, r.scenario, r.reason_added, r.ado_id || '', r.added_at.slice(0, 10), get('SELECT status FROM executions WHERE case_id = ? ORDER BY id DESC LIMIT 1', r.case_id)?.status || 'Not Run']) },
  history: { title: 'Execution history (latest 1000)', columns: ['When', 'Test Case ID', 'Suite', 'Environment', 'Build', 'Tester', 'Status', 'Actual result', 'Source'],
    rows: () => all(`SELECT e.*, s.name AS suite, b.build_number FROM executions e LEFT JOIN suites s ON s.id = e.suite_id LEFT JOIN builds b ON b.id = e.build_id ORDER BY e.id DESC LIMIT 1000`)
      .map((e) => [e.created_at, e.case_id, e.suite || '', e.environment || '', e.build_number || '', e.tester_label || '', e.status, e.actual_result, e.source]) },
  newcases: { title: 'Test cases added (latest first)', columns: ['Test Case ID', 'Module', 'Scenario', 'Priority', 'Source', 'Created'],
    rows: () => all('SELECT * FROM test_cases ORDER BY datetime(created_at) DESC, case_id LIMIT 1000').map((t) => [t.case_id, t.module, t.scenario, t.priority, t.source, t.created_at]) },
  approvals: { title: 'Approvals: test case state changes (latest 2000)', columns: ['When', 'Test Case ID', 'Scenario', 'From', 'To', 'By', 'Reason', 'Source'],
    rows: () => {
      const { STATE_LABELS } = require('../workflow');
      const label = (s) => (s ? STATE_LABELS[s] || s : '(new)');
      return all(`SELECT h.*, tc.scenario FROM case_state_history h LEFT JOIN test_cases tc ON tc.case_id = h.case_id ORDER BY h.id DESC LIMIT 2000`)
        .map((h) => [h.created_at, h.case_id, h.scenario || '', label(h.from_state), label(h.to_state), h.changed_by_name, h.note, h.source]);
    } },
};

function buildReport(kind) {
  const def = REPORTS[kind]; if (!def) throw new HttpError(404, 'Unknown report.');
  let rows = def.rows();
  if (rows instanceof Map) rows = [...rows.entries()].map(([m, v]) => { const ex = v.Pass + v.Fail + v.Blocked; return [m, v.n, v.Pass, v.Fail, v.Blocked, v['Not Run'], ex ? Math.round((v.Pass / ex) * 100) + '%' : '—']; });
  return { kind, title: def.title, columns: def.columns, rows, generated: new Date().toISOString() };
}

/**
 * The latest runs, newest first (tester, 3-Dec-2026: "after each run the report must be up to date — the tester finds
 * how many cases passed or failed in the latest run"). Counts come from the stored results of each run; the run's
 * label, testing type, logins and whether it is still going come from its folder (live.json / summary.json).
 * ?env=US3 → only that server; ?limit=n (≤ 20).
 */
route('GET', '/api/report-latest-runs', 'reports.view', ({ res, query }) => {
  const env = String(query.env || '').toUpperCase();
  const limit = Math.min(20, Math.max(1, Number(query.limit) || 6));
  const rows = all(`SELECT e.run_id, e.environment, MIN(e.created_at) AS first_result, MAX(e.created_at) AS last_result, MAX(b.build_number) AS build,
      COUNT(*) AS total, SUM(e.status = 'Pass') AS pass, SUM(e.status = 'Fail') AS fail, SUM(e.status = 'Blocked') AS blocked,
      SUM(e.status = 'Not Run') AS not_run, SUM(e.status = 'Recorded') AS recorded, MAX(e.tester_label) AS tester
    FROM executions e LEFT JOIN builds b ON b.id = e.build_id
    WHERE e.run_id IS NOT NULL ${env ? 'AND UPPER(e.environment) = ?' : ''}
    GROUP BY e.run_id ORDER BY datetime(MAX(e.created_at)) DESC LIMIT ?`, ...(env ? [env, limit] : [limit]));
  const fs = require('fs'); const path = require('path');
  const dir = process.env.TESTLAB_REPORTS_DIR || path.join(__dirname, '..', '..', 'reports');
  for (const r of rows) {
    const read = (f) => { try { return JSON.parse(fs.readFileSync(path.join(dir, r.run_id, f), 'utf8').replace(/^﻿/, '')); } catch { return null; } };
    const s = read('summary.json'); const l = s ? null : read('live.json'); const meta = s || l || {};
    r.label = meta.phase || ''; r.started = meta.started || r.first_result; r.finished = s ? (meta.finished || r.last_result) : '';
    r.state = s ? 'finished' : l && l.live ? 'running or stopped' : 'finished';
    r.logins = (meta.logins || []).map((x) => ({ role: x.role, name: x.name || '', organisation: x.organisation || '' }));
    r.passRate = (r.pass + r.fail + r.blocked) ? Math.round((r.pass / (r.pass + r.fail + r.blocked)) * 100) : null;
  }
  sendJson(res, 200, rows);
});

/** The cases of one run with one result (Pass / Fail / Blocked / Not Run / Recorded): what each case is and what
 *  happened — for a skipped case, why it did not run (tester, 3-Dec-2026: "how to show skipped cases"). */
route('GET', '/api/report-run-cases', 'reports.view', ({ res, query }) => {
  const runId = String(query.run || '');
  const status = ['Pass', 'Fail', 'Blocked', 'Not Run', 'Recorded'].includes(query.status) ? query.status : 'Not Run';
  if (!runId) throw new HttpError(400, 'Which run?');
  sendJson(res, 200, all(`SELECT e.case_id, e.status, e.actual_result, e.remarks, e.duration_sec, tc.scenario, tc.module, tc.priority
    FROM executions e LEFT JOIN test_cases tc ON tc.case_id = e.case_id WHERE e.run_id = ? AND e.status = ? ORDER BY tc.module, e.case_id`, runId, status));
});

route('GET', '/api/reports-list', 'reports.view', ({ res }) => {
  sendJson(res, 200, Object.entries(REPORTS).map(([kind, d]) => ({ kind, title: d.title })));
});

route('GET', '/api/report/:kind', 'reports.view', async ({ res, params, query, user }) => {
  const report = buildReport(params.kind);
  if (!query.format) return sendJson(res, 200, report);
  if (!can(user, 'reports.export')) throw new HttpError(403, 'You do not have permission to export reports.');
  const fileBase = `HRMNest_${params.kind}_${new Date().toISOString().slice(0, 10)}`;
  if (query.format === 'csv') {
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const csv = '﻿' + [report.columns, ...report.rows].map((r) => r.map(esc).join(',')).join('\r\n');
    res.writeHead(200, { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="${fileBase}.csv"` });
    return res.end(csv);
  }
  if (query.format === 'pdf') {
    const { chromium } = require('@playwright/test');
    const esc = (v) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const html = `<html><head><meta charset="utf-8"><style>body{font:11px "Segoe UI",sans-serif;color:#17211f}h1{font-size:18px;color:#0f6e5e}table{border-collapse:collapse;width:100%}th,td{border:1px solid #dfe5e3;padding:4px 6px;text-align:left;vertical-align:top}th{background:#e4f3ef}</style></head>
      <body><h1>HRMNest Test Lab — ${esc(report.title)}</h1><p>Generated ${esc(report.generated)} by ${esc(user.name)}</p>
      <table><thead><tr>${report.columns.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${report.rows.map((r) => `<tr>${r.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table></body></html>`;
    const browser = await chromium.launch(); // headless is fine here: this only prints a PDF
    try {
      const page = await browser.newPage(); await page.setContent(html);
      const pdf = await page.pdf({ format: 'A4', landscape: true, margin: { top: '12mm', bottom: '12mm', left: '10mm', right: '10mm' } });
      res.writeHead(200, { 'Content-Type': 'application/pdf', 'Content-Disposition': `attachment; filename="${fileBase}.pdf"` });
      return res.end(pdf);
    } finally { await browser.close(); }
  }
  throw new HttpError(400, 'Format must be csv or pdf.');
});
