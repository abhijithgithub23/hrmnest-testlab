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
  const tally = { total: cases.length, Pass: 0, Fail: 0, Blocked: 0, 'Not Run': 0 };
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

route('GET', '/api/dashboard', 'dashboard.view', ({ res, query }) => {
  const builds = currentBuilds();
  // The chosen environment's current (latest) build
  const build = query.env ? (builds.find((b) => b.environment === String(query.env).toUpperCase()) || null)
    : query.build ? get('SELECT * FROM builds WHERE id = ?', query.build) : (builds.find((b) => b.environment === 'US13') || builds[0] || null);
  const suites = all('SELECT * FROM suites ORDER BY id').map((s) => ({ ...s, stats: suiteBreakdown(s.id, build?.id) }));
  const bugs = all('SELECT * FROM bugs').map((b) => ({ ...b, d: retestDecision(b) }));
  const verifiedBugs = get("SELECT COUNT(DISTINCT bug_id) AS n FROM retests WHERE result = 'Verified'").n;
  const regression = suites.find((s) => s.kind === 'Regression');
  const totalCases = get('SELECT COUNT(*) AS n FROM test_cases').n;
  const regressionExecuted = regression ? regression.stats.total - regression.stats['Not Run'] : 0;
  // Top-row totals count every test case ONCE (a case in two suites is not counted twice)
  const latestInBuild = build
    ? all('SELECT case_id, status FROM executions WHERE id IN (SELECT MAX(id) FROM executions WHERE build_id = ? GROUP BY case_id)', build.id)
    : [];
  const totals = { Pass: 0, Fail: 0, Blocked: 0 };
  for (const l of latestInBuild) if (totals[l.status] !== undefined) totals[l.status]++;
  totals['Not Run'] = totalCases - totals.Pass - totals.Fail - totals.Blocked;
  const testers = all(`SELECT u.id, u.name,
      (SELECT COUNT(*) FROM assignments a WHERE a.tester_id = u.id) AS assigned,
      (SELECT COUNT(*) FROM executions e WHERE e.tester_id = u.id ${build ? 'AND e.build_id = ' + Number(build.id) : ''}) AS executed,
      (SELECT COUNT(*) FROM executions e WHERE e.tester_id = u.id AND e.status = 'Pass' ${build ? 'AND e.build_id = ' + Number(build.id) : ''}) AS passed,
      (SELECT COUNT(*) FROM retests r WHERE r.tester_id = u.id ${build ? 'AND r.build_id = ' + Number(build.id) : ''}) AS retests
    FROM users u WHERE u.status = 'active' ORDER BY executed DESC, u.name`);
  const activity = all(`SELECT at, user_name, action, object_type, object_id FROM audit_log WHERE action NOT IN ('login') ORDER BY id DESC LIMIT 12`);
  sendJson(res, 200, {
    build, currentBuilds: builds, suites, totalCases,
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
  suite: { title: 'Results by suite (all builds, latest result per case)', columns: ['Suite', 'Cases', 'Pass', 'Fail', 'Blocked', 'Not Run'],
    rows: () => all('SELECT * FROM suites').map((s) => { const t = suiteBreakdown(s.id, null); return [s.name, t.total, t.Pass, t.Fail, t.Blocked, t['Not Run']]; }) },
  tester: { title: 'Tester-wise execution', columns: ['Tester', 'Role', 'Assigned', 'Executions', 'Pass', 'Fail', 'Blocked', 'Retests', 'Verified'],
    rows: () => all("SELECT u.*, r.name AS role FROM users u JOIN roles r ON r.id = u.role_id ORDER BY u.name").map((u) => {
      const c = Object.fromEntries(all('SELECT status, COUNT(*) AS n FROM executions WHERE tester_id = ? GROUP BY status', u.id).map((r) => [r.status, r.n]));
      return [u.name, u.role, get('SELECT COUNT(*) AS n FROM assignments WHERE tester_id = ?', u.id).n, Object.values(c).reduce((a, b) => a + b, 0), c.Pass || 0, c.Fail || 0, c.Blocked || 0,
        get('SELECT COUNT(*) AS n FROM retests WHERE tester_id = ?', u.id).n, get("SELECT COUNT(*) AS n FROM retests WHERE tester_id = ? AND result = 'Verified'", u.id).n];
    }) },
  bugs: { title: 'Bug status and retesting', columns: ['ADO ID', 'Title', 'Module', 'Severity', 'ADO state', 'Retest queue', 'Reason', 'Last retest', 'Linked cases'],
    rows: () => all('SELECT * FROM bugs ORDER BY CAST(ado_id AS INTEGER) DESC').map((b) => {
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
