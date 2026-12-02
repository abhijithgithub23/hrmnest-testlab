// ------------------------------------------------------------------
// Applies reviewed text rewrites of test cases (tester, 2-Dec-2026: "remove hard code values because the app is
// for any tenant, any tester"). Input: a JSON list of
//   { case_id, before: { field: text, … }, after: { field: text, … } }
// with field = scenario | preconditions | steps | expected. `before` is the text the rewrite was made from: a case
// changed since then is skipped, never overwritten. A case whose steps run automatically keeps running: new steps
// that the step runner could not follow are refused.
//
//   node scripts/apply-case-text.js <file.json>            → shows what would change (changes nothing)
//   node scripts/apply-case-text.js <file.json> --apply    → backs up the database, then applies
// Every changed case keeps its previous version (Test cases → the case → history); every change is in the audit log.
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { get, run, transaction } = require('../server/db');
const { readiness } = require('../utils/caseSteps');

const FIELDS = ['scenario', 'preconditions', 'steps', 'expected'];
const file = process.argv[2];
const apply = process.argv.includes('--apply');
if (!file || !fs.existsSync(file)) { console.log('Usage: node scripts/apply-case-text.js <file.json> [--apply]'); process.exit(1); }
const list = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));

const plan = []; const skipped = [];
for (const x of list) {
  const tc = get('SELECT * FROM test_cases WHERE case_id = ?', x.case_id);
  if (!tc) { skipped.push({ id: x.case_id, why: 'no such case' }); continue; }
  const after = x.after || {};
  const fields = Object.keys(after).filter((f) => FIELDS.includes(f) && String(after[f]) !== String(tc[f] || ''));
  if (!fields.length) continue;
  const changedSince = fields.find((f) => x.before?.[f] === undefined || String(x.before[f]) !== String(tc[f] || ''));
  if (changedSince) { skipped.push({ id: x.case_id, why: `its ${changedSince} was changed since the rewrite was made (or no "before" text)` }); continue; }
  if (fields.some((f) => !String(after[f]).trim()) && !fields.every((f) => f === 'preconditions')) { skipped.push({ id: x.case_id, why: 'a rewrite may not empty the scenario, steps or expected result' }); continue; }
  // steps that run automatically today must still run after the rewrite
  if (fields.includes('steps') && tc.run_mode !== 'manual' && readiness(tc).ready && !readiness({ ...tc, ...pick(after, fields) }).ready) {
    skipped.push({ id: x.case_id, why: `the new steps cannot run automatically: ${readiness({ ...tc, ...pick(after, fields) }).problems.map((p) => p.message).join(' ')}` });
    continue;
  }
  plan.push({ tc, fields, after });
}
function pick(o, keys) { return Object.fromEntries(keys.map((k) => [k, o[k]])); }

const count = Object.fromEntries(FIELDS.map((f) => [f, plan.filter((p) => p.fields.includes(f)).length]));
console.log(`Cases to change: ${plan.length}  (${FIELDS.map((f) => `${f} ${count[f]}`).join(', ')})`);
console.log(`Skipped:         ${skipped.length}`);
for (const s of skipped) console.log(`  ${s.id}: ${s.why}`);
if (!apply) { console.log('\nNothing changed. Run again with --apply (a backup of the database is made first).'); process.exit(0); }

const dbFile = process.env.TESTLAB_DB || path.resolve(__dirname, '..', 'data', 'testlab.db');
const backupDir = path.join(path.dirname(dbFile), 'backups');
fs.mkdirSync(backupDir, { recursive: true });
const backup = path.join(backupDir, `testlab-before-case-text-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}.db`);
run(`VACUUM INTO '${backup.replace(/'/g, "''")}'`);
console.log(`\nBackup: ${backup}`);

const who = 'Test Lab (general wording, at the tester\'s request)';
transaction(() => {
  for (const { tc, fields, after } of plan) {
    run('INSERT INTO test_case_versions (case_id, snapshot, changed_by) VALUES (?, ?, NULL)', tc.case_id, JSON.stringify(tc));
    run(`UPDATE test_cases SET ${fields.map((f) => `${f} = ?`).join(', ')}, updated_at = datetime('now') WHERE case_id = ?`, ...fields.map((f) => String(after[f])), tc.case_id);
    try {
      run('INSERT INTO audit_log (user_name, action, object_type, object_id, details) VALUES (?, ?, ?, ?, ?)', who, 'case.update', 'case', tc.case_id, JSON.stringify({ fields, why: 'one organisation\'s names and dates replaced by general ones' }));
    } catch { /* no audit table */ }
  }
});
console.log(`Applied: ${plan.length} case(s) changed.`);
