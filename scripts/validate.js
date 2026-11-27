// ------------------------------------------------------------------
// Validation for Test Lab changes:   npm run validate
// Run it after every change, before handing over.
//
// Safe by design:
//  - it works on a COPY of the database in a temporary folder and on its own port,
//    so the real data/testlab.db is never touched (checked at the end);
//  - it never starts a run against HRMNest and never signs in to HRMNest.
//
// 1. Small checks of the rules: case IDs in titles, the write guard, account tags,
//    writes approval.
// 2. API checks against the copy: environments, automated cases, approvals
//    (allowed and refused changes, history, report), settings rules, runs that are
//    refused before anything starts, and that Test Lab only listens on this computer.
// 3. The HRMNest Sanity import on the same copy: every case, the moved checks, the edit
//    history, the last results, and that a second run adds nothing.
// ------------------------------------------------------------------
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const REAL_DB = path.join(ROOT, 'data', 'testlab.db');
let passed = 0;
const failures = [];

/** Runs one named check and records the outcome. */
async function check(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✓ ${name}`);
  } catch (err) {
    failures.push(name);
    console.log(`  ✕ ${name}\n      ${String(err.message).split('\n').join('\n      ')}`);
  }
}

const fingerprint = (file) => (fs.existsSync(file) ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : 'missing');

// ---------- 1. the rules ----------
async function ruleChecks() {
  console.log('Rules');
  const { isCaseId, caseIdsInTitle, nameWithoutIds, suiteForId } = require('../utils/caseIds');
  await check('case IDs: every known shape is accepted, words are not', () => {
    for (const id of ['SMK-LGN-01', 'SMK-01', 'SAN-LV-002', 'SAN-US3-LP-01', 'REG-US3-ENT-02', 'E2E-01-04', 'SUITE-SWEEP', 'BUG-10528', 'TC-CHK-001']) assert.ok(isCaseId(id), id);
    for (const word of ['Designation:', 'SMK', 'smk-01', 'SAN-', '@sanity']) assert.ok(!isCaseId(word), word);
  });
  await check('case IDs: a test that checks two cases gives both IDs and a clean name', () => {
    const title = 'SAN-MST-005 E2E-01-04 Designation: add, find, edit, delete @sanity @organization';
    assert.deepEqual(caseIdsInTitle(title), ['SAN-MST-005', 'E2E-01-04']);
    assert.equal(nameWithoutIds(title), 'Designation: add, find, edit, delete');
    assert.deepEqual(caseIdsInTitle('Smoke › Login works'), []);
    assert.equal(suiteForId('E2E-01-04'), 'E2E');
    assert.equal(suiteForId('SUITE-SWEEP'), 'Smoke');
  });

  const { blockReason } = require('../utils/writeGuard');
  await check('write guard: read-only blocks writes but lets reads and read-only POSTs through', () => {
    assert.equal(blockReason('read-only', 'GET', '/v4/organization/x/designation'), undefined);
    assert.equal(blockReason('read-only', 'POST', '/v4/organization/x/designation'), 'read-only mode');
    assert.equal(blockReason('read-only', 'POST', '/v4/organization/x/filter/employee'), undefined);
    assert.equal(blockReason('read-only', 'POST', '/realms/hrm/protocol/openid-connect/token'), undefined);
  });
  await check('write guard: safe-writes allows own records, never the denied actions', () => {
    assert.equal(blockReason('safe-writes', 'POST', '/v4/organization/x/designation'), undefined);
    assert.match(blockReason('safe-writes', 'POST', '/v4/configs'), /Time Machine/);
    assert.match(blockReason('safe-writes', 'POST', '/v4/attendance'), /check-in/);
    assert.match(blockReason('safe-writes', 'POST', '/v4/tenant/x/employee_profile'), /licence/);
    assert.match(blockReason('safe-writes', 'DELETE', '/v4/tenant/x/roles/1'), /Role/);
    assert.equal(blockReason('safe-writes', 'POST', '/v4/configs', ['timeMachine']), undefined);   // only when a spec lifts it
  });

  const { roleFromNeedsTag, ACCOUNT_ROLES } = require('../config/accountRoles');
  await check('accounts: "needs-…" tags name the right test account', () => {
    assert.equal(roleFromNeedsTag('needs-manager'), 'manager');
    assert.equal(roleFromNeedsTag('@needs-org2-admin'), 'org2Admin');
    assert.equal(roleFromNeedsTag('needs-org2-employee2'), 'org2Employee2');
    assert.equal(roleFromNeedsTag('needs-qa-admin'), 'qaAdmin');
    assert.equal(roleFromNeedsTag('needs-nobody'), null);
    assert.equal(roleFromNeedsTag('leave'), null);
    assert.equal(new Set(ACCOUNT_ROLES.map((r) => r.env)).size, ACCOUNT_ROLES.length);
  });

  await check('writes approval: only listed organisations, never another one', () => {
    const saved = process.env.WRITES_APPROVED;
    process.env.WRITES_APPROVED = 'US13/firescue, US13/max';
    const { writesApprovedFor } = require('../config/environments');
    try {
      assert.equal(writesApprovedFor('firescue'), true);
      assert.equal(writesApprovedFor('FireScue'), true);
      assert.equal(writesApprovedFor('revathy'), false);
      assert.equal(writesApprovedFor(''), false);
    } finally {
      process.env.WRITES_APPROVED = saved ?? '';
    }
  });
}

// ---------- 2. the API, on a copy ----------
function freePort() {
  return new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); }); });
}

async function apiChecks() {
  console.log('API (on a copy of the database)');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'testlab-validate-'));
  for (const suffix of ['', '-wal', '-shm']) if (fs.existsSync(REAL_DB + suffix)) fs.copyFileSync(REAL_DB + suffix, path.join(dir, 'testlab.db' + suffix));
  const port = await freePort();
  // The current US13 build on the copy before the server starts (the HRMNest Sanity import must not change it)
  const { DatabaseSync } = require('node:sqlite');
  const currentUs13 = (file) => { const d = new DatabaseSync(file, { readOnly: true }); try { return d.prepare("SELECT build_number FROM builds WHERE environment = 'US13' ORDER BY datetime(created_at) DESC, id DESC LIMIT 1").get()?.build_number; } finally { d.close(); } };
  const us13Before = currentUs13(path.join(dir, 'testlab.db'));
  // TESTLAB_HOST is set empty on purpose: the default (this computer only) must hold
  const server = spawn(process.execPath, [path.join(ROOT, 'dashboard', 'server.js')], {
    cwd: ROOT, env: { ...process.env, TESTLAB_DB: path.join(dir, 'testlab.db'), TESTLAB_PORT: String(port), TESTLAB_HOST: '' }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let serverLog = '';
  server.stdout.on('data', (d) => (serverLog += d)); server.stderr.on('data', (d) => (serverLog += d));
  const base = `http://127.0.0.1:${port}`;
  let tester = '';
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Tester': String(tester), 'X-Env': 'US13' }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };

  try {
    // wait until the server answers (it reads the test list from Playwright first)
    for (let i = 0; i < 120; i++) {
      try { if ((await fetch(base + '/api/testers')).ok) break; } catch { /* starting */ }
      await new Promise((r) => setTimeout(r, 500));
    }
    const created = await call('POST', '/api/testers', { name: `Validation ${Date.now()}` });
    tester = created.body.id;

    await check('server starts on the copy and lists the three environments', async () => {
      const r = await call('GET', '/api/environments');
      assert.equal(r.status, 200);
      assert.deepEqual(r.body.map((e) => e.environment), ['US13', 'US3', 'PRODUCTION']);
    });
    await check('automated cases come with IDs, state and the test accounts', async () => {
      const r = await call('GET', '/api/options');
      assert.equal(r.status, 200);
      assert.ok(r.body.cases.length >= 21, `only ${r.body.cases.length} automated cases`);
      for (const c of r.body.cases) { assert.ok(Array.isArray(c.ids) && c.ids.length, c.id); assert.ok(c.state, `${c.id} has no state`); }
      assert.equal(r.body.cases.find((c) => c.id === 'SMK-LGN-01')?.state, 'active', 'Test Lab\'s own SMK-LGN-01 must stay Active');
      assert.equal(r.body.accountRoles.length, 8);
    });

    const caseId = `SAN-VAL-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
    await check('a new test case starts as Proposed, with its history', async () => {
      const r = await call('POST', '/api/cases', { case_id: caseId, scenario: 'Validation case (temporary database copy)' });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      const c = await call('GET', `/api/cases/${caseId}`);
      assert.equal(c.body.state, 'proposed');
      assert.equal(c.body.stateHistory.length, 1);
    });
    await check('approvals: a change that is not allowed is refused', async () => {
      const r = await call('POST', '/api/approvals', { caseIds: [caseId], to: 'approved' });
      assert.equal(r.status, 400); assert.match(r.body.error, /not an allowed change/);
    });
    await check('approvals: Proposed → Awaiting approval → Approved, all kept in the history', async () => {
      assert.equal((await call('POST', '/api/approvals', { caseIds: [caseId], to: 'awaiting-approval' })).status, 200);
      assert.equal((await call('POST', '/api/approvals', { caseIds: [caseId], to: 'approved', note: 'validation' })).status, 200);
      const c = await call('GET', `/api/cases/${caseId}`);
      assert.equal(c.body.state, 'approved');
      assert.deepEqual(c.body.stateHistory.map((h) => h.to_state), ['approved', 'awaiting-approval', 'proposed']);
    });
    await check('approvals: a case without an automated test cannot become Active', async () => {
      const r = await call('POST', '/api/approvals', { caseIds: [caseId], to: 'active' });
      assert.equal(r.status, 400); assert.match(r.body.error, /no automated test/);
    });
    await check('approvals: Retire needs a reason; nothing changes without one', async () => {
      const r = await call('POST', '/api/approvals', { caseIds: [caseId], to: 'retired' });
      assert.equal(r.status, 400); assert.match(r.body.error, /reason/);
      assert.equal((await call('GET', `/api/cases/${caseId}`)).body.state, 'approved');
    });
    await check('approvals: all or nothing when one of several cases cannot change', async () => {
      const r = await call('POST', '/api/approvals', { caseIds: [caseId, 'SMK-LGN-01'], to: 'active' });
      assert.equal(r.status, 400);
      assert.equal((await call('GET', '/api/cases/SMK-LGN-01')).body.state, 'active');
      assert.equal((await call('GET', `/api/cases/${caseId}`)).body.state, 'approved');
    });
    await check('approvals screen and report list the change', async () => {
      const list = await call('GET', '/api/approvals?state=approved');
      assert.ok(list.body.rows.some((r) => r.case_id === caseId));
      assert.ok(list.body.counts.approved >= 1);
      const report = await call('GET', '/api/report/approvals');
      assert.ok(report.body.rows.some((r) => r[1] === caseId));
    });
    await check('settings: wrong values are refused, right ones saved', async () => {
      assert.equal((await call('PUT', '/api/settings', { 'network.share': 'maybe' })).status, 400);
      assert.equal((await call('PUT', '/api/settings', { 'writes.approved': 'Production/acme' })).status, 400);
      assert.equal((await call('PUT', '/api/settings', { 'writes.approved': 'US13/firescue, US13/max' })).status, 200);
    });
    await check('runs that must not start are refused before anything starts', async () => {
      assert.equal((await call('POST', '/api/run', { env: 'nowhere' })).status, 400);
      assert.equal((await call('POST', '/api/run', { env: 'production', phases: ['smoke'] })).status, 403);
      assert.equal((await call('POST', '/api/run', { env: 'us13', caseIds: [caseId] })).status, 400);
      assert.deepEqual((await call('GET', '/api/runs')).body, []);
    });
    await sanityImportChecks(call, path.join(dir, 'testlab.db'), us13Before, currentUs13);
    await check('Test Lab listens on this computer only (by default)', async () => {
      const info = await call('GET', '/api/server-info');
      assert.equal(info.body.host, '127.0.0.1'); assert.equal(info.body.shared, false);
      const outside = Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
      for (const address of outside) {
        const reached = await fetch(`http://${address}:${port}/api/environments`, { signal: AbortSignal.timeout(3000) }).then(() => true, () => false);
        assert.equal(reached, false, `reachable on ${address}`);
      }
    });
  } finally {
    server.kill();
    await new Promise((r) => server.once('close', r));
    fs.rmSync(dir, { recursive: true, force: true });
    if (failures.length) console.log('\nServer output:\n' + serverLog.split('\n').slice(-15).join('\n'));
  }
}

// ---------- 3. the HRMNest Sanity import (Phase 2), on the same copy ----------
// The server ran the import when it started (server/importSanity.js). These checks read
// the copy and the Sanity catalog; they are skipped when HRMNest Sanity is not on this computer.
async function sanityImportChecks(call, dbFile, us13Before, currentUs13) {
  const sanityDir = process.env.SANITY_DIR || path.join(os.homedir(), 'Documents', 'hrmnest-sanity');
  const catalogFile = path.join(sanityDir, 'catalog', 'sanity-catalog.yaml');
  let yaml = null;
  try { yaml = require(path.join(sanityDir, 'node_modules', 'js-yaml')); } catch { /* not here */ }
  if (!fs.existsSync(catalogFile) || !yaml) { console.log('  – HRMNest Sanity import: skipped (HRMNest Sanity is not on this computer)'); return; }
  const tests = yaml.load(fs.readFileSync(catalogFile, 'utf8')).tests;
  const { MOVED } = require('../server/importSanity');
  const { DatabaseSync } = require('node:sqlite');
  const copy = new DatabaseSync(dbFile, { readOnly: true });
  const one = (sql, ...p) => copy.prepare(sql).get(...p);
  const SUITE = { smoke: 'Smoke', basic: 'Sanity', regression: 'Regression', e2e: 'E2E', suite: 'Smoke' };
  try {
    await check('HRMNest Sanity import: done once, with a backup first; running it again adds nothing', () => {
      const row = one("SELECT details FROM imports WHERE name = 'hrmnest-sanity-catalog'");
      assert.ok(row, 'the import is not recorded');
      assert.match(JSON.parse(row.details).backup, /^testlab-before-sanity-import-\d+\.db$/);
      const again = require('node:child_process').spawnSync(process.execPath, ['-e', 'console.log(JSON.stringify(require("./server/importSanity").importSanityCatalog()))'],
        { cwd: ROOT, env: { ...process.env, TESTLAB_DB: dbFile }, encoding: 'utf8' });
      assert.equal(again.stdout.trim(), '0', again.stderr);
    });
    await check('HRMNest Sanity import: every catalog case is here once, with its title, state and suite', () => {
      for (const t of tests) {
        const c = one('SELECT scenario, state FROM test_cases WHERE case_id = ?', t.id);
        assert.ok(c, `${t.id} missing`);
        assert.equal(c.scenario, t.title, t.id); assert.equal(c.state, t.status, t.id);
        assert.ok(one('SELECT 1 FROM suite_cases sc JOIN suites s ON s.id = sc.suite_id WHERE sc.case_id = ? AND s.kind = ?', t.id, SUITE[t.tier]), `${t.id} not in ${SUITE[t.tier]}`);
        assert.ok(one("SELECT 1 FROM case_state_history WHERE case_id = ? AND changed_by_name = 'HRMNest Sanity import'", t.id), `${t.id} has no import row in its history`);
      }
    });
    await check('HRMNest Sanity import: a shared ID shows Test Lab\'s earlier text in its edit history', async () => {
      const c = (await call('GET', '/api/cases/SAN-AP-007')).body;
      const imported = c.versions.find((v) => v.changed_by === 'Import');
      assert.ok(imported, 'no edit by the import');
      assert.equal(imported.scenario_before, 'Half% greater than Full%; >100; negative; decimal');
    });
    await check('HRMNest Sanity import: the six moved checks keep Test Lab\'s text under their new ID', () => {
      for (const [oldId, newId] of Object.entries(MOVED)) {
        const moved = one('SELECT scenario, source FROM test_cases WHERE case_id = ?', newId);
        assert.ok(moved, `${newId} missing`);
        assert.match(moved.source, new RegExp(`was ${oldId}`));
        const before = one("SELECT json_extract(snapshot, '$.scenario') AS s FROM test_case_versions WHERE case_id = ? ORDER BY id LIMIT 1", oldId);
        assert.equal(moved.scenario, before?.s, `${newId} does not hold Test Lab's ${oldId}`);
        assert.ok(one("SELECT 1 FROM suite_cases sc JOIN suites s ON s.id = sc.suite_id WHERE sc.case_id = ? AND s.kind = 'Sanity'", newId), `${newId} not in Sanity`);
      }
    });
    await check('HRMNest Sanity import: last results kept as history; the current US13 build is unchanged', () => {
      assert.ok(one("SELECT COUNT(*) AS n FROM executions WHERE run_id LIKE 'sanity:%' AND source = 'import'").n > 0, 'no results imported');
      assert.equal(one("SELECT COUNT(*) AS n FROM executions WHERE run_id LIKE 'sanity:%' AND build_id IS NULL").n, 0, 'results without a build');
      assert.equal(currentUs13(dbFile), us13Before);
    });
  } finally {
    copy.close();
  }
}

(async () => {
  const before = fingerprint(REAL_DB);
  await ruleChecks();
  await apiChecks();
  await check('the real database was not touched', () => assert.equal(fingerprint(REAL_DB), before));
  console.log(`\n${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})();
