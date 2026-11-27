// ------------------------------------------------------------------
// One-time import of the existing data. Sources are only READ, never changed.
// Each source is recorded in the "imports" table, so it is imported once.
// Duplicates are impossible: test cases by Test Case ID, builds by
// (environment, build), executions by (run, case), findings by finding ID.
// ------------------------------------------------------------------
const fs = require('fs');
const path = require('path');
const { all, get, run, transaction } = require('./db');
const { importSanityCatalog } = require('./importSanity');

const VAULT = 'C:\\Users\\Haripriya\\Desktop\\Obsidian';
const SOURCES = {
  smoke: path.join(VAULT, 'Automation', 'TestCases', 'Smoke', 'Smoke_Test_Cases_v0.1.md'),
  sanity: path.join(VAULT, 'Sanity', '_build', 'sanity_data.json'),
  master: path.join(VAULT, 'Monitoring', 'Runs', '2026-11-23_US13_3.7.16_shift-phase1', '_tcdoc'),
  buildHistory: ['US13', 'US3', 'Production'].map((e) => path.join(VAULT, 'Monitoring', `${e}_Build_History.csv`)),
  findings: [['US13', 'Findings_Log.csv'], ['US3', 'US3_Findings_Log.csv'], ['PRODUCTION', 'Production_Findings_Log.csv']].map(([e, f]) => [e, path.join(VAULT, 'Monitoring', f)]),
};

const done = (name) => !!get('SELECT 1 FROM imports WHERE name = ?', name);
const mark = (name, details) => run('INSERT OR REPLACE INTO imports (name, details) VALUES (?, ?)', name, JSON.stringify(details));
const suiteId = (kind) => get('SELECT id FROM suites WHERE kind = ?', kind).id;
const clean = (s) => String(s ?? '').replace(/<br\s*\/?>/gi, '\n').replace(/\*\*/g, '').trim();

function addCase(c, suiteKind, reason) {
  const exists = get('SELECT 1 FROM test_cases WHERE case_id = ?', c.case_id);
  if (!exists) {
    run(`INSERT INTO test_cases (case_id, module, feature, scenario, preconditions, steps, expected, priority, test_type, automation_ref, source)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, c.case_id, c.module || '', c.feature || '', c.scenario || c.case_id, c.preconditions || '', c.steps || '', c.expected || '', c.priority || 'P1', c.test_type || '', c.automation_ref || '', c.source);
  }
  run('INSERT OR IGNORE INTO suite_cases (suite_id, case_id, reason_added) VALUES (?, ?, ?)', suiteId(suiteKind), c.case_id, reason);
  return exists ? 0 : 1;
}

/** Reads CSV text into objects (handles quotes). */
function csvObjects(text) {
  const rows = []; let row = []; let cell = ''; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; }
    else if (ch === '"') q = true; else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const [head, ...body] = rows.filter((r) => r.some((c) => c.trim()));
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.replace(/^\uFEFF/, '').trim(), r[i] ?? ''])));
}

function importSmoke(automated) {
  if (done('smoke-v0.1') || !fs.existsSync(SOURCES.smoke)) return 0;
  const auto = new Map(automated.map((a) => [a.id, a]));
  let module = ''; let n = 0;
  transaction(() => {
    for (const line of fs.readFileSync(SOURCES.smoke, 'utf8').split(/\r?\n/)) {
      const h = line.match(/^## \d+\.\s*(?:Added:\s*)?(.+?)(?:\s*\(|$)/); if (h) module = h[1].trim();
      if (!/^\|\s*SMK-/.test(line)) continue;
      const c = line.trim().replace(/^\||\|$/g, '').split('|').map((x) => x.trim());
      const a = auto.get(c[0]);
      n += addCase({ case_id: c[0], module, feature: '', scenario: clean(c[1]), preconditions: clean(c[2]), steps: clean(c[3]), expected: clean(c[4]), priority: c[5], test_type: clean(c[6]),
        automation_ref: a ? `${a.file} › ${c[0]}` : '', source: 'Smoke_Test_Cases_v0.1.md (approved 27-Nov-2026)' }, 'Smoke', 'Approved Smoke case (27-Nov-2026)');
    }
  });
  mark('smoke-v0.1', { added: n });
  return n;
}

function importSanity() {
  if (done('sanity-181') || !fs.existsSync(SOURCES.sanity)) return 0;
  const data = JSON.parse(fs.readFileSync(SOURCES.sanity, 'utf8'));
  let n = 0;
  transaction(() => {
    for (const t of data.tcs || []) {
      if (!t[0]) continue;
      n += addCase({ case_id: t[0], module: t[1], feature: t[2], scenario: t[3], preconditions: [t[4], t[5] ? `Data: ${t[5]}` : ''].filter(Boolean).join('\n'),
        steps: String(t[6] || '').split('|').map((s, i) => `${i + 1}. ${s.trim()}`).join('\n'), expected: t[7], priority: t[8], test_type: t[9], source: 'Basic Sanity v2026-11-02' }, 'Sanity', 'Basic Sanity run book');
    }
  });
  mark('sanity-181', { added: n });
  return n;
}

function importMaster() {
  if (done('master-654') || !fs.existsSync(SOURCES.master)) return 0;
  let n = 0; let ex = 0;
  run("INSERT OR IGNORE INTO builds (environment, build_number, source, release_notes) VALUES ('US13', '3.7.16', 'history', 'Shift phase 1 build (master workbook results recorded here)')");
  const build = get("SELECT id FROM builds WHERE environment = 'US13' AND build_number = '3.7.16'");
  transaction(() => {
    for (const file of fs.readdirSync(SOURCES.master).filter((f) => /^part_.*\.json$/.test(f))) {
      for (const c of JSON.parse(fs.readFileSync(path.join(SOURCES.master, file), 'utf8'))) {
        const steps = Array.isArray(c.steps) ? c.steps.join('\n') : String(c.steps || '');
        const expected = [Array.isArray(c.expected) ? c.expected.join('\n') : c.expected, c.expected_final].filter(Boolean).join('\n');
        n += addCase({ case_id: c.id, module: c.area, feature: c.subarea, scenario: c.title, preconditions: [c.preconditions, c.test_data ? `Data: ${c.test_data}` : ''].filter(Boolean).join('\n'),
          steps, expected, priority: c.priority, test_type: c.type, source: `Master shift × leave workbook (${file})` }, 'Regression', 'Master shift × leave regression set (24-Nov-2026)');
        // keep the recorded result as history on build 3.7.16 (never overwritten later)
        const map = { Pass: 'Pass', Fail: 'Fail', Partial: 'Fail', Blocked: 'Blocked' };
        if (map[c.status]) {
          ex += run(`INSERT OR IGNORE INTO executions (case_id, suite_id, build_id, environment, tester_label, status, actual_result, remarks, run_id, source, created_at)
                     VALUES (?, ?, ?, 'US13', 'Imported (manual run 23–24 Nov)', ?, ?, ?, ?, 'import', '2026-11-24 15:14:00')`,
            c.id, suiteId('Regression'), build.id, map[c.status], clean(c.actual), [c.status === 'Partial' ? 'Recorded as Partial' : '', c.bug_ref ? `Bug ref: ${c.bug_ref}` : ''].filter(Boolean).join(' · '), 'import-master-654').changes;
        }
      }
    }
  });
  mark('master-654', { added: n, executions: ex });
  return n;
}

function importBuildHistory() {
  if (done('build-history')) return 0;
  let n = 0;
  for (const file of SOURCES.buildHistory.filter((f) => fs.existsSync(f))) {
    for (const r of csvObjects(fs.readFileSync(file, 'utf8'))) {
      if (!r.Environment || !r.Build) continue;
      n += run("INSERT OR IGNORE INTO builds (environment, build_number, release_date, release_notes, source, created_at) VALUES (?, ?, ?, ?, 'history', ?)",
        r.Environment.toUpperCase(), r.Build.trim(), r.First_seen || null, [r.Notes, r.Tenant ? `Tenant ${r.Tenant}` : ''].filter(Boolean).join(' · '), (r.First_seen || '2026-01-01') + ' 00:00:00').changes;
    }
  }
  mark('build-history', { added: n });
  return n;
}

function importFindings() {
  if (done('findings')) return 0;
  let n = 0;
  for (const [env, file] of SOURCES.findings.filter(([, f]) => fs.existsSync(f))) {
    for (const r of csvObjects(fs.readFileSync(file, 'utf8'))) {
      const id = r.Finding_ID || r.ID || r.Id; if (!id) continue;
      n += run('INSERT OR IGNORE INTO findings (finding_id, environment, build, module, title, classification, severity, status, ado_ref, found_on, source_file) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
        id, r.Environment || env, r.Build || '', r.Module || '', r.Title || '', r.Classification || '', r.Severity_rec || r.Severity || '', r.Status || '', r.Case_or_ADO || '', r.Date_found || '', path.basename(file)).changes;
    }
  }
  mark('findings', { added: n });
  return n;
}

/** Runs every import that has not run yet, then stores any run folders not yet stored. */
function importAll({ automated, storeRunResults, listReports }) {
  const result = { smoke: importSmoke(automated), sanity: importSanity(), master: importMaster(), builds: importBuildHistory(), findings: importFindings(), runs: 0 };
  // HRMNest Sanity's catalog (server/importSanity.js), after the Basic Sanity cases it partly replaces
  result.hrmnestSanity = importSanityCatalog();
  for (const r of listReports()) if (r.summary) result.runs += storeRunResults(r.id, null);
  return result;
}

module.exports = { importAll };
