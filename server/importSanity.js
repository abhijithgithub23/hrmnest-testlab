// ------------------------------------------------------------------
// One-time import of the HRMNest Sanity catalog (Phase 2 of docs/MERGE-PLAN.md).
// Sources, only READ (HRMNest Sanity stays as it is, as the archive):
//   <Sanity>/catalog/sanity-catalog.yaml  the cases, their states and the approvals history
//   <Sanity>/catalog-state.json           the last result of each automated Sanity test
// It runs once (recorded in "imports" as 'hrmnest-sanity-catalog'), and it saves a copy of
// the database in data/backups/ before it changes anything.
//
// The tester's decisions (27-Nov-2026):
//  - tier → suite: smoke → Smoke, basic → Sanity, regression → Regression, e2e → E2E, suite → Smoke
//  - a case ID in both apps gets HRMNest Sanity's version and state; Test Lab's earlier
//    version is kept in the case's edit history
//  - six of those IDs held a different check in Test Lab: that check keeps its text and
//    moves to a new ID (MOVED below)
//  - Sanity's approvals become each case's state history; its last results become executions
// ------------------------------------------------------------------
const fs = require('fs');
const os = require('os');
const path = require('path');
const { db, get, run, transaction, DB_FILE } = require('./db');

const SANITY_DIR = process.env.SANITY_DIR || path.join(os.homedir(), 'Documents', 'hrmnest-sanity');
const CATALOG_FILE = path.join(SANITY_DIR, 'catalog', 'sanity-catalog.yaml');
const RESULTS_FILE = path.join(SANITY_DIR, 'catalog-state.json');
const IMPORT_NAME = 'hrmnest-sanity-catalog';
const IMPORTED_BY = 'HRMNest Sanity import';

const SUITE_FOR_TIER = { smoke: 'Smoke', basic: 'Sanity', regression: 'Regression', e2e: 'E2E', suite: 'Smoke' };

// Test Lab cases whose ID HRMNest Sanity uses for a different check (reviewed 27-Nov-2026).
// Sanity keeps the ID; Test Lab's check moves to the next number neither app uses.
const MOVED = {
  'SAN-AT-010': 'SAN-AT-015',   // Test Lab: Sort and pagination
  'SAN-AT-011': 'SAN-AT-016',   // Test Lab: Upload Attendance UI and template
  'SAN-LV-016': 'SAN-LV-033',   // Test Lab: Unapproved review offers four actions
  'SAN-NTF-003': 'SAN-NTF-004', // Test Lab: Leave apply/approve creates a notification
  'SAN-RP-003': 'SAN-RP-007',   // Test Lab: Create a custom role
  'SAN-WK-005': 'SAN-WK-012',   // Test Lab: Policy assignable to employee
};

// The test_cases columns filled from a Sanity case (test_type stays Test Lab's: Sanity has none)
const COLUMNS = ['module', 'feature', 'scenario', 'preconditions', 'steps', 'expected', 'priority',
  'basis', 'known_defects', 'automation_ref', 'automation_coverage', 'automation_note'];

const joinLines = (parts) => parts.filter(Boolean).join('\n');
const day = (d) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d));
const sqlTime = (iso) => String(iso).replace('T', ' ').slice(0, 19);   // UTC, like datetime('now')

/** One Sanity catalog entry → Test Lab's case fields. */
function caseFields(t) {
  const auto = t.automation || null;
  return {
    module: t.module || '',
    feature: t.feature || '',
    scenario: t.title || t.id,
    preconditions: joinLines([t.server ? `Environment: ${t.server}` : '', ...(t.preconditions || []), t.testData ? `Data: ${t.testData}` : '']),
    steps: (t.steps || []).map((s, i) => `${i + 1}. ${s}`).join('\n'),
    expected: joinLines(t.expected || []),
    priority: t.priority || 'P1',
    // "Expected result from": the basis, the assumption or ruling behind it, and where the case came from
    basis: joinLines([`${t.basis || ''}${t.assumption ? `: ${t.assumption}` : ''}`, t.source ? `Source: ${t.source}` : '',
      t.workbookConflict ? `Workbook conflict: ${t.workbookConflict}` : '', t.notes && !/^Known defect/i.test(t.notes) ? `Note: ${t.notes}` : '']),
    known_defects: joinLines([t.knownDefects, t.notes && /^Known defect/i.test(t.notes) ? t.notes : '']),
    // Sanity's test is TypeScript in the Sanity folder; it is converted into Test Lab in Phase 3
    automation_ref: auto ? `HRMNest Sanity: ${auto.spec} (${auto.tag}), not yet moved to Test Lab` : '',
    automation_coverage: auto?.coverage || '',
    automation_note: joinLines([auto?.note, t.blocked ? `Blocked: ${t.blocked}` : '']),
  };
}

/** Where a Sanity case came from, for the "Source" line. */
function sourceOf(t, version) {
  return [`HRMNest Sanity catalog v${version}`, t.aliases?.length ? `also known as ${t.aliases.join(', ')}` : '',
    t.automation?.legacyId ? `Sanity test ${t.automation.legacyId}` : ''].filter(Boolean).join('; ');
}

/**
 * Sanity's approvals list → one state change per case, oldest first.
 * Entries read "12 tests (ID, ID, …) proposed → awaiting-approval: note", "SAN-AP-012 a → b" or
 * "10 cases (…) added as proposals: note". The first ones use Sanity's old test numbers
 * (1.4, 3.13 …), found again through automation.legacyId. Entries that name no cases
 * (e.g. "Workbook sync 2026-10-20: …") cannot be given to a case: they are only counted.
 */
function stateChanges(approvals, tests) {
  const known = new Set(tests.map((t) => t.id));
  const byOldNumber = new Map(tests.filter((t) => t.automation?.legacyId).map((t) => [String(t.automation.legacyId), t.id]));
  const changes = []; let general = 0;
  for (const a of [...(approvals || [])].reverse()) {   // the catalog lists the newest first
    const m = String(a.scope).match(/^(?:\d+ (?:tests|cases) \(([^)]*)\)|(\S+)) (?:(\S+) → (\S+?)|added as proposals)(?::\s*([\s\S]*))?$/);
    if (!m) { general++; continue; }
    const ids = (m[1] ? m[1].split(',') : [m[2]]).map((s) => s.trim()).map((id) => (known.has(id) ? id : byOldNumber.get(id))).filter(Boolean);
    for (const caseId of ids) changes.push({ caseId, from: m[3] || '', to: m[4] || 'proposed', by: a.by || '', note: m[5] || '', date: day(a.date) });
  }
  return { changes, general };
}

/** One Sanity result → Test Lab's status and remark, in the same words as the run summary. */
function resultOf(r) {
  if (r.status === 'skipped') return { status: 'Not Run', remark: 'Skipped by the test' };
  if (r.knownIssue) {
    // a test marked as failing on a known defect: Sanity's "passed" means the defect showed up
    return r.status === 'passed' ? { status: 'Fail', remark: `Known defect: ${r.knownIssue}` }
      : { status: 'Pass', remark: `Known defect did not show up (${r.knownIssue})` };
  }
  if (r.status === 'flaky') return { status: 'Pass', remark: 'Flaky: passed on a retry' };
  return { status: r.status === 'passed' ? 'Pass' : 'Fail', remark: '' };
}

/** The US13 build of a Sanity result (Sanity ran only on US13). Spaces are ignored: "3.7.9(…)" = "3.7.9 (…)". */
function buildIdFor(number, seenAt) {
  const found = get("SELECT id FROM builds WHERE environment = 'US13' AND REPLACE(build_number, ' ', '') = ?", String(number).replace(/\s+/g, ''));
  if (found) return found.id;
  // Not known yet: added with the date of the result, so it never becomes the current build
  return Number(run("INSERT INTO builds (environment, build_number, source, release_notes, created_at) VALUES ('US13', ?, 'import', 'Seen by HRMNest Sanity runs', ?)",
    number, sqlTime(seenAt)).lastInsertRowid);
}

/** Saves a copy of the database before the import changes it; returns the copy's path. */
function backup() {
  const dir = path.join(path.dirname(DB_FILE), 'backups');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `testlab-before-sanity-import-${new Date().toISOString().slice(0, 19).replace(/[-:T]/g, '')}.db`);
  db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  return file;
}

/** Everything the import writes, in one transaction. Returns what it did. */
function importInto(catalog, lastResults, backupFile) {
  const tests = catalog.tests || [];
  const suiteId = (tier) => get('SELECT id FROM suites WHERE kind = ?', SUITE_FOR_TIER[tier] || 'Regression').id;
  const summary = { added: 0, replaced: 0, moved: [], leftForReview: [], stateChanges: 0, approvalsWithoutCases: 0, results: 0 };
  const leaveAlone = new Set();

  // 1. Test Lab checks that move to a new ID, before their old ID takes Sanity's case.
  //    A case that already has results, bugs or assignments is left alone and reported:
  //    its history would otherwise belong to the wrong check.
  for (const [oldId, newId] of Object.entries(MOVED)) {
    const before = get('SELECT * FROM test_cases WHERE case_id = ?', oldId);
    if (!before || !tests.some((t) => t.id === oldId)) continue;
    const used = get(`SELECT (SELECT COUNT(*) FROM executions WHERE case_id = ?) + (SELECT COUNT(*) FROM bug_cases WHERE case_id = ?)
                      + (SELECT COUNT(*) FROM assignments WHERE case_id = ?) AS n`, oldId, oldId, oldId).n;
    if (used) { leaveAlone.add(oldId); summary.leftForReview.push(oldId); continue; }
    const cols = Object.keys(before).filter((k) => !['id', 'case_id', 'source', 'created_at', 'updated_at'].includes(k));
    run(`INSERT INTO test_cases (case_id, source, ${cols.join(', ')}) VALUES (?, ?, ${cols.map(() => '?').join(', ')})`,
      newId, `${before.source}; was ${oldId} until the HRMNest Sanity import (that ID now holds Sanity's case)`, ...cols.map((k) => before[k]));
    run('INSERT OR IGNORE INTO suite_cases (suite_id, case_id, reason_added) SELECT suite_id, ?, ? FROM suite_cases WHERE case_id = ?', newId, `Moved from ${oldId}`, oldId);
    run("INSERT INTO case_state_history (case_id, from_state, to_state, changed_by_name, note, source) VALUES (?, '', ?, ?, ?, 'test-lab')",
      newId, before.state, IMPORTED_BY, `Moved from ${oldId}: HRMNest Sanity uses that ID for a different check (decision 27-Nov-2026)`);
    summary.moved.push(`${oldId} → ${newId}`);
  }

  // 2. Every Sanity case: added, or it replaces Test Lab's version of the same ID
  const stateBefore = new Map();   // Test Lab's state of the replaced cases
  for (const t of tests) {
    if (leaveAlone.has(t.id)) continue;
    const fields = caseFields(t);
    const before = get('SELECT * FROM test_cases WHERE case_id = ?', t.id);
    if (before) {
      run('INSERT INTO test_case_versions (case_id, snapshot, changed_by) VALUES (?, ?, NULL)', t.id, JSON.stringify(before));
      run(`UPDATE test_cases SET ${COLUMNS.map((c) => `${c} = ?`).join(', ')}, state = ?, source = ?, updated_at = datetime('now') WHERE case_id = ?`,
        ...COLUMNS.map((c) => fields[c]), t.status, `${sourceOf(t, catalog.version)}; replaces Test Lab's version (${before.source}), kept in the edit history`, t.id);
      stateBefore.set(t.id, before.state);
      summary.replaced++;
    } else {
      run(`INSERT INTO test_cases (case_id, ${COLUMNS.join(', ')}, test_type, state, source) VALUES (?, ${COLUMNS.map(() => '?').join(', ')}, '', ?, ?)`,
        t.id, ...COLUMNS.map((c) => fields[c]), t.status, sourceOf(t, catalog.version));
      summary.added++;
    }
    run('INSERT OR IGNORE INTO suite_cases (suite_id, case_id, reason_added) VALUES (?, ?, ?)', suiteId(t.tier), t.id, `HRMNest Sanity catalog (${t.tier})`);
  }

  // 3. Sanity's approvals → state history, with the dates and names Sanity recorded
  //    (Sanity kept the day only, so no time is stored)
  const { changes, general } = stateChanges(catalog.approvals, tests);
  const sanityState = new Map();
  for (const c of changes) {
    if (leaveAlone.has(c.caseId)) continue;
    // "awaiting-approval/active → retired" names two states: use the one this case was in
    const from = c.from.includes('/') ? (sanityState.get(c.caseId) || c.from) : c.from;
    run("INSERT INTO case_state_history (case_id, from_state, to_state, changed_by_name, note, source, created_at) VALUES (?, ?, ?, ?, ?, 'hrmnest-sanity', ?)",
      c.caseId, from, c.to, c.by, c.note, c.date);
    sanityState.set(c.caseId, c.to);
    summary.stateChanges++;
  }
  summary.approvalsWithoutCases = general;

  // 4. One row per case for the import itself: the state it has now in Test Lab, and why
  for (const t of tests) {
    if (leaveAlone.has(t.id)) continue;
    const replaced = stateBefore.has(t.id);
    const note = [replaced ? 'HRMNest Sanity\'s version and state replace Test Lab\'s (merge decision 27-Nov-2026); Test Lab\'s earlier text is in the edit history'
      : 'Imported from HRMNest Sanity', replaced && MOVED[t.id] ? `Test Lab's check moved to ${MOVED[t.id]}` : '',
      t.status === 'retired' && t.retiredBecause ? `retired because: ${t.retiredBecause}` : ''].filter(Boolean).join('; ');
    run("INSERT INTO case_state_history (case_id, from_state, to_state, changed_by_name, note, source) VALUES (?, ?, ?, ?, ?, 'hrmnest-sanity')",
      t.id, replaced ? stateBefore.get(t.id) : (sanityState.get(t.id) || ''), t.status, IMPORTED_BY, note);
  }

  // 5. Sanity's last result of each test → executions (one per test and case; never overwritten)
  const tierOf = new Map(tests.map((t) => [t.id, t.tier]));
  for (const [caseId, byTest] of Object.entries(lastResults || {})) {
    if (!tierOf.has(caseId) || leaveAlone.has(caseId)) continue;
    for (const [testName, r] of Object.entries(byTest)) {
      const { status, remark } = resultOf(r);
      summary.results += run(`INSERT OR IGNORE INTO executions (case_id, suite_id, build_id, environment, tester_label, status, actual_result, remarks, run_id, source, created_at)
                              VALUES (?, ?, ?, 'US13', 'HRMNest Sanity (automated)', ?, '', ?, ?, 'import', ?)`,
        caseId, suiteId(tierOf.get(caseId)), r.build ? buildIdFor(r.build, r.at) : null, status,
        [remark, `HRMNest Sanity test: ${testName}`].filter(Boolean).join(' · '), `sanity:${testName}`, sqlTime(r.at)).changes;
    }
  }

  run('INSERT INTO imports (name, details) VALUES (?, ?)', IMPORT_NAME, JSON.stringify({ ...summary, backup: path.basename(backupFile), source: SANITY_DIR }));
  return summary;
}

/** Runs the import if it has not run yet and HRMNest Sanity is on this computer. */
function importSanityCatalog() {
  if (get('SELECT 1 FROM imports WHERE name = ?', IMPORT_NAME) || !fs.existsSync(CATALOG_FILE)) return 0;
  // The catalog is YAML. It is read with HRMNest Sanity's own reader (js-yaml in its
  // node_modules), so Test Lab needs no new package for an import that runs once.
  let yaml;
  try { yaml = require(path.join(SANITY_DIR, 'node_modules', 'js-yaml')); } catch {
    return { notImported: `js-yaml not found in ${SANITY_DIR}/node_modules (run "npm install" there)` };
  }
  const catalog = yaml.load(fs.readFileSync(CATALOG_FILE, 'utf8'));
  const lastResults = fs.existsSync(RESULTS_FILE) ? JSON.parse(fs.readFileSync(RESULTS_FILE, 'utf8')) : {};
  // A new ID must be free in both apps, or nothing is imported
  const sanityIds = new Set((catalog.tests || []).flatMap((t) => [t.id, ...(t.aliases || [])]));
  const taken = Object.values(MOVED).filter((id) => sanityIds.has(id) || get('SELECT 1 FROM test_cases WHERE case_id = ?', id));
  if (taken.length) return { notImported: `new IDs already in use: ${taken.join(', ')}` };
  const backupFile = backup();
  return transaction(() => importInto(catalog, lastResults, backupFile));
}

module.exports = { importSanityCatalog, MOVED, stateChanges, resultOf };
