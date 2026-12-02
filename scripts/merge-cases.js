// ------------------------------------------------------------------
// Bring another tester's test cases into the shared Test Lab (user's decision, 2-Dec-2026: one shared Test Lab,
// the same cases for everyone). For the move from "everyone has their own Test Lab" to one shared Test Lab:
// each tester's own database may hold cases the shared one does not have (e.g. cases imported there).
//
//   npm run cases:merge -- <their testlab.db>            shows what would come in; changes nothing
//   npm run cases:merge -- <their testlab.db> --apply    brings in the cases the shared Test Lab does not have
//
// Target: the shared Test Lab's database (data/testlab.db, or TESTLAB_DB). Their database is only read.
//  • Only NEW case IDs come in, with their suites (by testing type), edit history and state history. A case ID
//    both databases have is never changed: if the two differ, it is listed so a reviewer can decide by hand.
//  • Nothing else is read from their database: no logins, ADO tokens, runs or bugs (those stay where they are).
//  • Before anything is written, the shared database is backed up to data/backups/.
// Copy their data/testlab.db (with testlab.db-wal next to it, if there is one) while their Test Lab is stopped.
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const ROOT = path.resolve(__dirname, '..');
const TARGET = process.env.TESTLAB_DB || path.join(ROOT, 'data', 'testlab.db');
const args = process.argv.slice(2);
const apply = args.includes('--apply');
const sourceArg = args.find((a) => !a.startsWith('--'));
// fields that make two versions of one case different (shown when a case ID is in both)
const COMPARED = ['scenario', 'module', 'feature', 'preconditions', 'steps', 'expected', 'priority', 'test_type', 'state'];

function fail(text) { console.error(text); process.exit(1); }

if (!sourceArg) fail('Which database? npm run cases:merge -- <path to their testlab.db> [--apply]');
const SOURCE = path.resolve(sourceArg);
if (!fs.existsSync(SOURCE)) fail(`Not found: ${SOURCE}`);
if (!fs.existsSync(TARGET)) fail(`The shared Test Lab's database is not there: ${TARGET}`);
if (fs.realpathSync(SOURCE) === fs.realpathSync(TARGET)) fail('That is the shared Test Lab\'s own database.');

const src = new DatabaseSync(SOURCE, { readOnly: true });
const dst = new DatabaseSync(TARGET);
dst.exec('PRAGMA busy_timeout = 10000; PRAGMA foreign_keys = ON;');

const columns = (db, table) => db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
const hasTable = (db, table) => !!db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table);
for (const t of ['test_cases', 'suites', 'suite_cases']) if (!hasTable(src, t)) fail(`${SOURCE} is not a Test Lab database (no ${t} table).`);

// people: their user id → the shared Test Lab's user id with the same e-mail (else nobody)
const userMap = new Map();
for (const u of src.prepare('SELECT id, email FROM users').all()) {
  const t = dst.prepare('SELECT id FROM users WHERE email = ? COLLATE NOCASE').get(u.email);
  if (t) userMap.set(u.id, t.id);
}
const mapUser = (id) => (id == null ? null : userMap.get(id) ?? null);
// suites by testing type (E2E, Smoke, Sanity, Regression)
const suiteMap = new Map();
for (const s of src.prepare('SELECT id, kind, name FROM suites').all()) {
  const t = dst.prepare('SELECT id FROM suites WHERE kind = ?').get(s.kind) || dst.prepare('SELECT id FROM suites WHERE name = ?').get(s.name);
  if (t) suiteMap.set(s.id, t.id);
}

const theirs = src.prepare('SELECT * FROM test_cases ORDER BY case_id').all();
const fresh = []; const differ = []; let same = 0;
for (const c of theirs) {
  const ours = dst.prepare('SELECT * FROM test_cases WHERE case_id = ?').get(c.case_id);
  if (!ours) { fresh.push(c); continue; }
  const fields = COMPARED.filter((f) => f in c && f in ours && String(c[f] ?? '') !== String(ours[f] ?? ''));
  if (fields.length) differ.push({ id: c.case_id, fields }); else same += 1;
}

const byPrefix = (list) => Object.entries(list.reduce((a, c) => { const p = String(c.case_id || c.id).split('-').slice(0, 2).join('-'); a[p] = (a[p] || 0) + 1; return a; }, {}))
  .sort((a, b) => b[1] - a[1]).map(([p, n]) => `${p} ${n}`).join(', ');
console.log(`Their database:   ${SOURCE}  (${theirs.length} cases)`);
console.log(`Shared database:  ${TARGET}  (${dst.prepare('SELECT COUNT(*) n FROM test_cases').get().n} cases)`);
console.log(`\nNew here:          ${fresh.length}${fresh.length ? `  (${byPrefix(fresh)})` : ''}`);
console.log(`Already the same:  ${same}`);
console.log(`Same ID, differ:   ${differ.length}${differ.length ? '  — not changed; a reviewer decides by hand:' : ''}`);
for (const d of differ.slice(0, 40)) console.log(`   ${d.id}: ${d.fields.join(', ')}`);
if (differ.length > 40) console.log(`   … and ${differ.length - 40} more`);

if (!apply) {
  console.log(fresh.length ? '\nNothing was changed. Add --apply to bring in the new cases.' : '\nNothing to bring in.');
  process.exit(0);
}
if (!fresh.length) { console.log('\nNothing to bring in.'); process.exit(0); }

// ---------- apply ----------
const backups = path.join(path.dirname(TARGET), 'backups');
fs.mkdirSync(backups, { recursive: true });
const backup = path.join(backups, `testlab-before-merge-cases-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.db`);
dst.exec(`VACUUM INTO '${backup.replace(/'/g, "''")}'`);
console.log(`\nBackup: ${backup}`);

const caseCols = columns(src, 'test_cases').filter((c) => c !== 'id' && columns(dst, 'test_cases').includes(c));
const insertCase = dst.prepare(`INSERT INTO test_cases (${caseCols.join(', ')}) VALUES (${caseCols.map(() => '?').join(', ')})`);
const versionCols = hasTable(src, 'test_case_versions') ? ['case_id', 'snapshot', 'changed_by', 'changed_at'] : null;
const historyCols = hasTable(src, 'case_state_history') && hasTable(dst, 'case_state_history')
  ? columns(src, 'case_state_history').filter((c) => c !== 'id' && columns(dst, 'case_state_history').includes(c)) : null;
const from = path.basename(path.dirname(path.dirname(SOURCE))) + '/' + path.relative(path.dirname(path.dirname(SOURCE)), SOURCE);
let suites = 0; let versions = 0; let history = 0; const unmappedSuites = new Set();

dst.exec('BEGIN');
try {
  for (const c of fresh) {
    const row = { ...c, created_by: mapUser(c.created_by) };
    // requested testing types (suite ids, comma-separated) in the shared database's ids
    if ('requested_suites' in row) row.requested_suites = String(row.requested_suites || '').split(',').map((x) => suiteMap.get(Number(x))).filter(Boolean).join(',');
    insertCase.run(...caseCols.map((k) => row[k] ?? null));
    for (const sc of src.prepare('SELECT * FROM suite_cases WHERE case_id = ?').all(c.case_id)) {
      const suite = suiteMap.get(sc.suite_id);
      if (!suite) { unmappedSuites.add(sc.suite_id); continue; }
      suites += dst.prepare('INSERT OR IGNORE INTO suite_cases (suite_id, case_id, reason_added, added_by, added_at) VALUES (?, ?, ?, ?, ?)')
        .run(suite, c.case_id, sc.reason_added || '', mapUser(sc.added_by), sc.added_at).changes;
    }
    if (versionCols) {
      for (const v of src.prepare('SELECT * FROM test_case_versions WHERE case_id = ? ORDER BY id').all(c.case_id)) {
        versions += dst.prepare('INSERT INTO test_case_versions (case_id, snapshot, changed_by, changed_at) VALUES (?, ?, ?, ?)').run(v.case_id, v.snapshot, mapUser(v.changed_by), v.changed_at).changes;
      }
    }
    if (historyCols) {
      for (const h of src.prepare('SELECT * FROM case_state_history WHERE case_id = ? ORDER BY id').all(c.case_id)) {
        const r = { ...h, changed_by: mapUser(h.changed_by) };
        history += dst.prepare(`INSERT INTO case_state_history (${historyCols.join(', ')}) VALUES (${historyCols.map(() => '?').join(', ')})`).run(...historyCols.map((k) => r[k] ?? null)).changes;
      }
      // where the case came from, in its own history (append-only)
      dst.prepare("INSERT INTO case_state_history (case_id, from_state, to_state, changed_by_name, note, source) VALUES (?, ?, ?, 'merge', ?, 'merge')")
        .run(c.case_id, c.state || 'active', c.state || 'active', `Brought into the shared Test Lab from ${from}`);
    }
  }
  dst.prepare("INSERT INTO audit_log (user_name, action, object_type, object_id, details) VALUES ('merge', 'cases.merge', 'database', ?, ?)")
    .run(path.basename(SOURCE), JSON.stringify({ source: from, added: fresh.length, suites, versions, history, differ: differ.length, backup: path.relative(ROOT, backup) }));
  dst.exec('COMMIT');
} catch (err) {
  dst.exec('ROLLBACK');
  fail(`Nothing was changed: ${err.message}`);
}
console.log(`Brought in ${fresh.length} case(s): ${suites} suite place(s), ${versions} edit-history line(s), ${history} state-history line(s).`);
if (unmappedSuites.size) console.log(`Suites the shared Test Lab does not have (those places were left out): ${[...unmappedSuites].join(', ')}`);
if (differ.length) console.log(`${differ.length} case ID(s) differ between the two databases and were left as they are in the shared one.`);
