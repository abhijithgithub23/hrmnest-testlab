// ------------------------------------------------------------------
// Fills EMPTY fields of Test Lab's cases from the approved test-case documents (tester's request, 2-Dec-2026:
// "if any fields are missing, fill them; complete the steps"). Smoke / Sanity / Regression / E2E cases came into
// Test Lab from their spec files with only a name; their preconditions, steps and expected results are in
//   <Obsidian>/Automation/TestCases/{Smoke,Sanity,Regression,E2E}/*_Test_Cases_v0.1.md
// A field that already has text is NEVER overwritten. Every changed case keeps its previous version (history)
// and gets an audit line.
//
//   node scripts/fill-cases-from-docs.js            → shows what would change (changes nothing)
//   node scripts/fill-cases-from-docs.js --apply    → backs up the database, then fills
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { all, run, transaction } = require('../server/db');

const DOCS = process.env.TESTLAB_CASE_DOCS || path.resolve(__dirname, '..', '..', 'Obsidian', 'Automation', 'TestCases');
const FILES = ['Smoke/Smoke_Test_Cases_v0.1.md', 'Sanity/Sanity_Test_Cases_v0.1.md', 'Regression/Regression_Test_Cases_v0.1.md', 'E2E/E2E_Test_Cases_v0.1.md'];
const apply = process.argv.includes('--apply');

/** "| a | b \| c |" → ['a', 'b | c'] */
function cellsOf(line) {
  const out = []; let cur = '';
  const s = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '\\' && s[i + 1] === '|') { cur += '|'; i++; } else if (s[i] === '|') { out.push(cur.trim()); cur = ''; } else cur += s[i];
  }
  out.push(cur.trim());
  return out;
}
/** Markdown cell → plain text: <br> to new lines, no ** / backticks. */
const plain = (t) => String(t || '').replace(/<br\s*\/?>/gi, '\n').replace(/\*\*/g, '').replace(/`/g, '').replace(/[ \t]+\n/g, '\n').trim();
/** Steps / expected written inline ("1. a 2. b") or with ";" → one numbered line each. */
function lines(t, { numberIfNot = true } = {}) {
  let s = plain(t);
  if (!s) return '';
  if (!/\n/.test(s) && /(^|\s)1\.\s/.test(s) && /\s2\.\s/.test(s)) s = s.replace(/\s+(?=\d{1,2}\.\s)/g, '\n');
  let parts = s.split(/\n/).map((x) => x.trim()).filter(Boolean);
  if (parts.length === 1 && numberIfNot && /;\s/.test(parts[0])) parts = parts[0].split(/;\s+/).map((x) => x.trim()).filter(Boolean);
  if (numberIfNot && !parts.every((x) => /^\d{1,2}\.\s/.test(x))) parts = parts.map((x, i) => `${i + 1}. ${x.replace(/^\d{1,2}\.\s*/, '').replace(/^[a-z]/, (c) => c.toUpperCase())}`);
  return parts.join('\n');
}

const docCases = new Map();   // id → fields
for (const rel of FILES) {
  const file = path.join(DOCS, rel);
  if (!fs.existsSync(file)) { console.log(`(no ${rel})`); continue; }
  let h2 = ''; let h3 = ''; let header = null;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trimEnd();
    if (/^##\s/.test(line)) { h2 = line.replace(/^##\s+/, '').replace(/^\d+[.)]\s*/, '').replace(/\s*\(.*\)\s*$/, '').trim(); h3 = ''; header = null; continue; }
    if (/^#\s+Part:/i.test(line)) { h2 = line.replace(/^#\s+Part:\s*/i, '').trim(); h3 = ''; header = null; continue; }
    if (/^###\s/.test(line)) { h3 = line.replace(/^###\s+/, '').replace(/^[A-Z][.)]\s*/, '').trim(); header = null; continue; }
    if (!line.startsWith('|')) { header = null; continue; }
    const cells = cellsOf(line);
    if (/^(ID|Test Case ID)$/i.test(cells[0])) { header = cells.map((c) => c.toLowerCase()); continue; }
    if (!header || /^-+$/.test(cells[0].replace(/:/g, ''))) continue;
    const id = cells[0].replace(/\*\*/g, '').trim();
    if (!/^(SMK|SAN|REG|E2E)-[A-Z0-9]+-\d+$/.test(id)) continue;
    const col = (re) => { const i = header.findIndex((h) => re.test(h)); return i >= 0 ? cells[i] : ''; };
    const scenario = plain(col(/^scenario|defect \/ behaviour/));
    const data = plain(col(/^data( impact)?$/)); const envs = plain(col(/^(envs|servers)$/)); const source = plain(col(/^source/));
    const status = plain(col(/current status/));
    const pre = plain(col(/^preconditions$/));
    const extra = [data && `Data: ${data}`, envs && `Servers: ${envs}`, source && `Source: ${source}`, status && `Status when written: ${status}`].filter(Boolean).join('\n');
    docCases.set(id, {
      feature: [h2, h3 && !/^Functional regression$/i.test(h3) ? h3 : ''].filter(Boolean).join(' › '),
      scenario,
      preconditions: [pre, extra].filter(Boolean).join('\n'),
      steps: lines(col(/steps/)),
      expected: lines(col(/^expected/), { numberIfNot: false }),
      priority: plain(col(/^(p|priority)$/)),
      test_type: plain(col(/^(type|category)$/)),
      doc: rel,
    });
  }
}

// --show <ID>: one case as read from the documents (nothing changed)
const showAt = process.argv.indexOf('--show');
if (showAt > 0) {
  const d = docCases.get(process.argv[showAt + 1]);
  console.log(d ? Object.entries(d).map(([k, v]) => `-- ${k}:\n${v}`).join('\n') : 'not in the documents');
  process.exit(0);
}

const FIELDS = ['feature', 'scenario', 'preconditions', 'steps', 'expected', 'priority', 'test_type'];
const plan = [];
for (const tc of all("SELECT * FROM test_cases WHERE case_id GLOB 'SMK-*' OR case_id GLOB 'SAN-*' OR case_id GLOB 'REG-*' OR case_id GLOB 'E2E-*'")) {
  const d = docCases.get(tc.case_id);
  if (!d) continue;
  const set = {};
  for (const f of FIELDS) if (!String(tc[f] ?? '').trim() && d[f]) set[f] = d[f];
  if (Object.keys(set).length) plan.push({ tc, set });
}
const notInDocs = all("SELECT case_id FROM test_cases WHERE case_id GLOB 'SMK-*' OR case_id GLOB 'SAN-*' OR case_id GLOB 'REG-*' OR case_id GLOB 'E2E-*'").filter((r) => !docCases.has(r.case_id)).map((r) => r.case_id);

const count = {}; for (const p of plan) for (const f of Object.keys(p.set)) count[f] = (count[f] || 0) + 1;
console.log(`Cases in the documents: ${docCases.size}; cases to fill: ${plan.length}`);
console.log(`Fields to fill: ${FIELDS.map((f) => `${f} ${count[f] || 0}`).join(', ')}`);
console.log(`Test Lab cases not in any document: ${notInDocs.length}${notInDocs.length ? ` (${notInDocs.slice(0, 12).join(', ')}${notInDocs.length > 12 ? ' …' : ''})` : ''}`);
const sample = plan.find((p) => p.set.steps) || plan[0];
if (sample) console.log(`\nExample ${sample.tc.case_id}:\n${Object.entries(sample.set).map(([k, v]) => `-- ${k}:\n${v}`).join('\n')}`);
if (!apply) { console.log('\nNothing changed. Run again with --apply (a backup of the database is made first).'); process.exit(0); }

const dbFile = process.env.TESTLAB_DB || path.resolve(__dirname, '..', 'data', 'testlab.db');
const backupDir = path.join(path.dirname(dbFile), 'backups'); fs.mkdirSync(backupDir, { recursive: true });
const backup = path.join(backupDir, `testlab-before-fill-from-docs-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}.db`);
run(`VACUUM INTO '${backup.replace(/'/g, "''")}'`);
console.log(`\nBackup: ${backup}`);
const who = 'Test Lab (filled from the approved test-case documents, at the tester\'s request)';
transaction(() => {
  for (const { tc, set } of plan) {
    run('INSERT INTO test_case_versions (case_id, snapshot, changed_by) VALUES (?, ?, NULL)', tc.case_id, JSON.stringify(tc));
    const keys = Object.keys(set);
    run(`UPDATE test_cases SET ${keys.map((k) => `${k} = ?`).join(', ')}, updated_at = datetime('now') WHERE case_id = ?`, ...keys.map((k) => set[k]), tc.case_id);
    try { run('INSERT INTO audit_log (user_name, action, object_type, object_id, details) VALUES (?, ?, ?, ?, ?)', who, 'case.update', 'case', tc.case_id, JSON.stringify({ filled: keys, from: docCases.get(tc.case_id).doc })); } catch { /* no audit table */ }
  }
});
console.log(`Filled: ${plan.length} case(s).`);
