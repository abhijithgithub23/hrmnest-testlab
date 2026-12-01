// ------------------------------------------------------------------
// Applies reviewed rewrites of written test cases (tester's request, 1-Dec-2026: "fill the details so the
// cases can run"). Input: a JSON list of
//   { case_id, decision: 'convert', steps, steps_before }   → new steps in the step runner's language
//   { case_id, decision: 'manual', manual_reason, steps_before } → "Run by hand", with the reason
// steps_before = the steps the rewrite was made from: a case changed since then is skipped (never overwritten).
//
//   node scripts/apply-case-rewrites.js <file.json>            → shows what would change (changes nothing)
//   node scripts/apply-case-rewrites.js <file.json> --apply    → backs up the database, then applies
// Every converted case keeps its previous version (Test cases → the case → history), and every change is in the audit log.
// The database is the one Test Lab uses (TESTLAB_DB, else data/testlab.db).
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { get, run, transaction } = require('../server/db');
const { readiness } = require('../utils/caseSteps');

const file = process.argv[2];
const apply = process.argv.includes('--apply');
if (!file || !fs.existsSync(file)) { console.log('Usage: node scripts/apply-case-rewrites.js <file.json> [--apply]'); process.exit(1); }
const list = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));

const plan = { convert: [], manual: [], skipped: [] };
for (const x of list) {
  const tc = get('SELECT * FROM test_cases WHERE case_id = ?', x.case_id);
  if (!tc) { plan.skipped.push({ id: x.case_id, why: 'no such case' }); continue; }
  if (x.steps_before !== undefined && String(tc.steps) !== String(x.steps_before)) { plan.skipped.push({ id: x.case_id, why: 'its steps were changed since the rewrite was made' }); continue; }
  if (x.decision === 'convert') {
    const r = readiness({ ...tc, steps: x.steps });
    if (!r.ready) { plan.skipped.push({ id: x.case_id, why: `the new steps cannot run: ${r.problems.map((p) => p.message).join(' ')}` }); continue; }
    plan.convert.push({ tc, steps: x.steps });
  } else if (x.decision === 'manual') {
    if (!String(x.manual_reason || '').trim()) { plan.skipped.push({ id: x.case_id, why: 'no reason given for "run by hand"' }); continue; }
    plan.manual.push({ tc, reason: String(x.manual_reason).trim().slice(0, 500) });
  } else plan.skipped.push({ id: x.case_id, why: `unknown decision "${x.decision}"` });
}

console.log(`Steps rewritten (run automatically): ${plan.convert.length}`);
console.log(`Run by hand:                         ${plan.manual.length}`);
console.log(`Skipped:                             ${plan.skipped.length}`);
for (const s of plan.skipped) console.log(`  ${s.id}: ${s.why}`);
if (!apply) { console.log('\nNothing changed. Run again with --apply (a backup of the database is made first).'); process.exit(0); }

const dbFile = process.env.TESTLAB_DB || path.resolve(__dirname, '..', 'data', 'testlab.db');
const backupDir = path.join(path.dirname(dbFile), 'backups');
fs.mkdirSync(backupDir, { recursive: true });
const backup = path.join(backupDir, `testlab-before-case-rewrites-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}.db`);
run(`VACUUM INTO '${backup.replace(/'/g, "''")}'`);
console.log(`\nBackup: ${backup}`);

const who = 'Test Lab (case rewrite, at the tester\'s request)';
const audit = (action, caseId, details) => {
  try { run('INSERT INTO audit_log (user_name, action, object_type, object_id, details) VALUES (?, ?, ?, ?, ?)', who, action, 'case', caseId, JSON.stringify(details)); } catch { /* no audit table */ }
};
transaction(() => {
  for (const { tc, steps } of plan.convert) {
    run('INSERT INTO test_case_versions (case_id, snapshot, changed_by) VALUES (?, ?, NULL)', tc.case_id, JSON.stringify(tc));
    run("UPDATE test_cases SET steps = ?, run_mode = '', manual_reason = '', updated_at = datetime('now') WHERE case_id = ?", steps, tc.case_id);
    audit('case.update', tc.case_id, { steps: 'rewritten for the step runner' });
  }
  for (const { tc, reason } of plan.manual) {
    run("UPDATE test_cases SET run_mode = 'manual', manual_reason = ?, updated_at = datetime('now') WHERE case_id = ?", reason, tc.case_id);
    audit('case.run-by-hand', tc.case_id, { reason });
  }
});
console.log(`Applied: ${plan.convert.length} rewritten, ${plan.manual.length} run by hand.`);
