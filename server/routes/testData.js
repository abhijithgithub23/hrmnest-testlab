// ------------------------------------------------------------------
// Test data per server (tester, 1-Dec-2026: "US3 and US13 equally important — every case exists in both").
// A written case names its data with {data:Variable employee}; this page holds the value of each name on each
// server (US3, US13, Production), so the SAME case runs on every server with that server's own employees,
// branches, shifts and policies. A run gets its server's values (TESTLAB_TEST_DATA); a name without a value
// makes the case report a test-data issue instead of running with the wrong data.
// ------------------------------------------------------------------
const { route, sendJson, HttpError } = require('../http');
const { db, all, get, run } = require('../db');
const { audit } = require('../auth');
const { dataKeys } = require('../../utils/caseSteps');

db.exec(`CREATE TABLE IF NOT EXISTS test_data (
  name TEXT NOT NULL COLLATE NOCASE, environment TEXT NOT NULL, value TEXT DEFAULT '', note TEXT DEFAULT '',
  updated_by TEXT DEFAULT '', updated_at TEXT DEFAULT (datetime('now')), PRIMARY KEY (name, environment));`);

const SERVERS = ['US3', 'US13', 'PRODUCTION'];
const serverOf = (env) => (String(env || '').toLowerCase() === 'production' ? 'PRODUCTION' : String(env || '').toUpperCase());

/** { 'variable employee': 'QA ISTVariable', … } for one server — what a run fills {data:…} with. */
function testDataFor(env) {
  const out = {};
  for (const r of all('SELECT name, value FROM test_data WHERE environment = ? AND value <> \'\'', serverOf(env))) out[r.name.trim().toLowerCase()] = r.value;
  return out;
}

/** Every name in use (by written cases that are not retired) or with a value, with its values and the cases using it. */
function testDataRows() {
  const used = new Map();
  for (const c of all("SELECT case_id, steps FROM test_cases WHERE state <> 'retired' AND steps LIKE '%{data:%'")) {
    for (const k of dataKeys(c.steps)) {
      const key = k.toLowerCase();
      if (!used.has(key)) used.set(key, { name: k, cases: [] });
      used.get(key).cases.push(c.case_id);
    }
  }
  const rows = new Map([...used.values()].map((u) => [u.name.toLowerCase(), { name: u.name, values: {}, note: '', usedBy: u.cases.length, cases: u.cases.slice(0, 40) }]));
  for (const r of all('SELECT name, environment, value, note FROM test_data')) {
    const key = r.name.toLowerCase();
    if (!rows.has(key)) rows.set(key, { name: r.name, values: {}, note: '', usedBy: 0, cases: [] });
    const row = rows.get(key);
    if (r.environment === '*') row.note = r.note; else row.values[r.environment] = r.value;
  }
  return [...rows.values()].sort((a, b) => b.usedBy - a.usedBy || a.name.localeCompare(b.name));
}

route('GET', '/api/test-data', 'cases.view', ({ res }) => {
  const rows = testDataRows();
  const missing = Object.fromEntries(SERVERS.map((s) => [s, rows.filter((r) => r.usedBy && !r.values[s]).length]));
  sendJson(res, 200, { servers: SERVERS, rows, missing });
});

/** Sets one value: { name, environment: 'US3' | 'US13' | 'PRODUCTION' | '*' (note), value } — an empty value removes it. */
route('PUT', '/api/test-data', 'cases.edit', ({ res, body, user }) => {
  const name = String(body.name || '').trim().replace(/[{}]/g, '');
  if (!name || name.length > 80) throw new HttpError(400, 'Give the test data a name (at most 80 characters).');
  const environment = body.environment === '*' ? '*' : serverOf(body.environment);
  if (environment !== '*' && !SERVERS.includes(environment)) throw new HttpError(400, 'Server must be US3, US13 or Production.');
  const value = String(body.value ?? '').trim().slice(0, 300);
  if (environment === '*') {
    run(`INSERT INTO test_data (name, environment, note, updated_by) VALUES (?, '*', ?, ?)
         ON CONFLICT(name, environment) DO UPDATE SET note = excluded.note, updated_by = excluded.updated_by, updated_at = datetime('now')`, name, value, user.name || '');
  } else if (!value) {
    run('DELETE FROM test_data WHERE name = ? AND environment = ?', name, environment);
  } else {
    run(`INSERT INTO test_data (name, environment, value, updated_by) VALUES (?, ?, ?, ?)
         ON CONFLICT(name, environment) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = datetime('now')`, name, environment, value, user.name || '');
  }
  audit(user, 'test-data.set', 'test-data', name, { environment, value: environment === '*' ? undefined : value });
  sendJson(res, 200, { ok: true });
});

module.exports = { testDataFor, testDataRows, serverOf };
