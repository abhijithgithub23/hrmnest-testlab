// ------------------------------------------------------------------
// One-time cleanup for the tester's rule of 1-Dec-2026: "the related / suggested cases go to Regression,
// the original case stays in its original section".
//
// Before that rule, "Create bug" (and a Verified retest) put the case a bug was FOUND with into the
// Regression suite — e.g. a Smoke case. This removes those Regression rows when the case has a section of
// its own (it is listed in Smoke / Sanity / E2E, or its ID is a Smoke / Sanity / E2E one). The case itself,
// its other sections, its history and its link to the bug are not touched.
//
//   node scripts/cleanup-regression-originals.js            → lists what would be removed (changes nothing)
//   node scripts/cleanup-regression-originals.js --apply    → backs up the database, then removes them
// The database is the one Test Lab uses (TESTLAB_DB, else data/testlab.db).
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { all, get, run } = require('../server/db');

const apply = process.argv.includes('--apply');
const regression = get("SELECT id FROM suites WHERE kind = 'Regression' ORDER BY id LIMIT 1");
if (!regression) { console.log('No Regression suite.'); process.exit(0); }

const rows = all(`SELECT sc.case_id, sc.reason_added, sc.added_at, b.id AS bug_id, b.ado_id
  FROM suite_cases sc JOIN bugs b ON upper(b.origin_case_id) = upper(sc.case_id)
  WHERE sc.suite_id = ? GROUP BY sc.case_id ORDER BY sc.case_id`, regression.id);
const ownSection = (caseId) => {
  const other = all("SELECT s.kind FROM suite_cases sc JOIN suites s ON s.id = sc.suite_id WHERE sc.case_id = ? AND s.kind <> 'Regression'", caseId).map((r) => r.kind);
  if (other.length) return other.join(', ');
  const m = String(caseId).match(/^(SMK|SAN|E2E)-/);
  return m ? { SMK: 'Smoke', SAN: 'Sanity', E2E: 'E2E' }[m[1]] : '';
};
const targets = rows.map((r) => ({ ...r, own: ownSection(r.case_id) })).filter((r) => r.own);

console.log(`Regression rows for cases a bug was found with: ${rows.length}; with a section of their own (to remove): ${targets.length}`);
for (const t of targets) console.log(`  ${t.case_id.padEnd(14)} stays in ${t.own.padEnd(14)} bug ${t.ado_id || 'L' + t.bug_id}  (added: ${t.reason_added || '—'})`);
if (!targets.length || !apply) { if (!apply && targets.length) console.log('\nNothing changed. Run again with --apply to remove them (a backup of the database is made first).'); process.exit(0); }

// backup first: a consistent copy of the whole database
const dbFile = process.env.TESTLAB_DB || path.resolve(__dirname, '..', 'data', 'testlab.db');
const backupDir = path.join(path.dirname(dbFile), 'backups');
fs.mkdirSync(backupDir, { recursive: true });
const backup = path.join(backupDir, `testlab-before-regression-cleanup-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}.db`);
run(`VACUUM INTO '${backup.replace(/'/g, "''")}'`);
console.log(`\nBackup: ${backup}`);

for (const t of targets) {
  run('DELETE FROM suite_cases WHERE suite_id = ? AND case_id = ?', regression.id, t.case_id);
  try {
    run("INSERT INTO audit_log (user_name, action, object_type, object_id, details) VALUES ('Test Lab cleanup', 'suite.remove', 'suite', ?, ?)",
      String(regression.id), JSON.stringify({ case: t.case_id, reason: `the case bug ${t.ado_id || 'L' + t.bug_id} was found with stays in ${t.own} (rule of 1-Dec-2026)` }));
  } catch { /* no audit table in this database */ }
}
console.log(`Removed ${targets.length} case(s) from Regression. They stay in their own sections and linked to their bugs.`);
