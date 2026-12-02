// ------------------------------------------------------------------
// Shared case files (tester, 2-Dec-2026: "Nishla added test cases but my UI shows the old count"). Each Test Lab keeps
// its own database; the CASES travel through GitHub as one small file per case, cases/<CASE-ID>.json:
//   • export: every case is written to its file when it changed (on start, after changes, every minute);
//   • import: on start (also after a pull — the watcher restarts Test Lab), a case this Test Lab does not have is added
//     with its state and testing types; a case changed on both sides keeps the NEWER change (updated_at) and the
//     older one stays in the case's edit history.
// Nothing else is shared: runs, results, logins, test data and bugs stay in each Test Lab.
// Only the real database takes part (a validation copy, TESTLAB_DB, does not — unless TESTLAB_CASES_DIR is given).
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { all, get, run, transaction } = require('./db');

const ROOT = path.resolve(__dirname, '..');
const DIR = process.env.TESTLAB_CASES_DIR || path.join(ROOT, 'cases');
const ENABLED = !!process.env.TESTLAB_CASES_DIR || !process.env.TESTLAB_DB;
const FIELDS = ['module', 'feature', 'scenario', 'preconditions', 'steps', 'expected', 'priority', 'test_type', 'automation_ref', 'source', 'state', 'run_mode', 'manual_reason'];
const WAITING = new Set(['proposed', 'awaiting-approval']);   // states whose requested testing types are shared
const written = new Map();   // case id → the text last written (no re-reading 2,500 files every minute)

const fileOf = (id) => path.join(DIR, `${String(id).replace(/[^A-Za-z0-9_.-]/g, '_')}.json`);
const suiteKinds = () => new Map(all('SELECT id, kind FROM suites').map((s) => [s.id, s.kind]));

/** One case as its shared file (testing types by name, not by this database's ids). */
function snapshot(row, kinds, listed) {
  const out = { case_id: row.case_id };
  for (const f of FIELDS) out[f] = row[f] ?? '';
  out.suites = (listed.get(row.case_id) || []).map((id) => kinds.get(id)).filter(Boolean).sort();
  // The testing types a case asks for count only while it waits for approval (approval clears them and lists the
  // case in its types). A leftover value on an approved case differed per Test Lab, so each one wrote its own and
  // the files kept showing as changed after every pull (2-Dec-2026): written only for waiting cases.
  out.requested_suites = WAITING.has(row.state)
    ? String(row.requested_suites || '').split(',').map(Number).filter(Boolean).map((id) => kinds.get(id)).filter(Boolean).sort()
    : [];
  out.updated_at = row.updated_at || row.created_at || '';
  return `${JSON.stringify(out, null, 2)}\n`;
}

/** Writes every case whose file is missing or different. Returns how many files were written. */
function exportCases() {
  if (!ENABLED) return 0;
  fs.mkdirSync(DIR, { recursive: true });
  const kinds = suiteKinds();
  const listed = new Map();
  for (const r of all('SELECT case_id, suite_id FROM suite_cases')) { if (!listed.has(r.case_id)) listed.set(r.case_id, []); listed.get(r.case_id).push(r.suite_id); }
  let n = 0;
  for (const row of all('SELECT * FROM test_cases ORDER BY case_id')) {
    const text = snapshot(row, kinds, listed);
    if (written.get(row.case_id) === text) continue;
    const file = fileOf(row.case_id);
    let current = null; try { current = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'); } catch { /* new */ }
    if (current !== text) { fs.writeFileSync(file, text); n += 1; }
    written.set(row.case_id, text);
  }
  return n;
}

/** Adds the cases this Test Lab does not have, and takes newer changes of the ones it has. Returns { added, updated }. */
function importCases() {
  const res = { added: 0, updated: 0 };
  if (!ENABLED || !fs.existsSync(DIR)) return res;
  const byKind = new Map(all('SELECT id, kind FROM suites').map((s) => [s.kind, s.id]));
  const who = 'Test Lab (shared case files from GitHub)';
  for (const name of fs.readdirSync(DIR).filter((f) => f.endsWith('.json'))) {
    let c; try { c = JSON.parse(fs.readFileSync(path.join(DIR, name), 'utf8')); } catch { continue; }
    if (!c || !c.case_id || !c.scenario) continue;
    const row = get('SELECT * FROM test_cases WHERE case_id = ?', c.case_id);
    const ids = (list) => (list || []).map((k) => byKind.get(k)).filter(Boolean);
    transaction(() => {
      if (!row) {
        run(`INSERT INTO test_cases (case_id, ${FIELDS.join(', ')}, requested_suites, updated_at) VALUES (?, ${FIELDS.map(() => '?').join(', ')}, ?, ?)`,
          c.case_id, ...FIELDS.map((f) => c[f] ?? (f === 'state' ? 'active' : '')), ids(c.requested_suites).join(','), c.updated_at || null);
        for (const sid of ids(c.suites)) run('INSERT OR IGNORE INTO suite_cases (suite_id, case_id, reason_added) VALUES (?, ?, ?)', sid, c.case_id, 'From the shared case files');
        run('INSERT INTO case_state_history (case_id, from_state, to_state, changed_by, changed_by_name, note) VALUES (?, ?, ?, NULL, ?, ?)',
          c.case_id, '', c.state || 'active', who, 'Added from the shared case files (another tester\'s Test Lab, via GitHub)');
        res.added += 1;
      } else if (c.updated_at && String(c.updated_at) > String(row.updated_at || '') && FIELDS.some((f) => String(c[f] ?? '') !== String(row[f] ?? ''))) {
        // the file is newer: take it; this Test Lab's version stays in the case's history
        run('INSERT INTO test_case_versions (case_id, snapshot, changed_by) VALUES (?, ?, NULL)', row.case_id, JSON.stringify(row));
        run(`UPDATE test_cases SET ${FIELDS.map((f) => `${f} = ?`).join(', ')}, updated_at = ? WHERE case_id = ?`, ...FIELDS.map((f) => c[f] ?? row[f]), c.updated_at, row.case_id);
        if ((c.state || row.state) !== row.state) {
          run('INSERT INTO case_state_history (case_id, from_state, to_state, changed_by, changed_by_name, note) VALUES (?, ?, ?, NULL, ?, ?)',
            row.case_id, row.state, c.state, who, 'Changed in another tester\'s Test Lab (shared case files)');
        }
        for (const sid of ids(c.suites)) run('INSERT OR IGNORE INTO suite_cases (suite_id, case_id, reason_added) VALUES (?, ?, ?)', sid, c.case_id, 'From the shared case files');
        res.updated += 1;
      } else if (c.updated_at && String(c.updated_at) > String(row.updated_at || '')) {
        // same content, newer time in the file: take the time too, so the export does not write the older one back
        run('UPDATE test_cases SET updated_at = ? WHERE case_id = ?', c.updated_at, row.case_id);
      }
    });
  }
  return res;
}

/**
 * On start: import, then export; afterwards export every minute (only files that changed are written).
 * dashboard/server.js imports before it registers the automated tests and passes the result as `imported`.
 */
function startCaseFiles(log = console.log, { imported = null } = {}) {
  if (!ENABLED) return;
  try {
    const r = imported || importCases();
    const n = exportCases();
    log(`Shared case files (cases/): ${r.added} added, ${r.updated} updated from GitHub; ${n} file(s) written`);
  } catch (e) { log(`Shared case files: ${e.message}`); }
  setInterval(() => { try { exportCases(); } catch { /* next minute */ } }, 60_000).unref();
}

module.exports = { exportCases, importCases, startCaseFiles, CASES_DIR: DIR };
