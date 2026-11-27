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
//    refused before anything starts, that no HRMNest Sanity catalog cases are in the
//    database, and that Test Lab only listens on this computer.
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
    // Decision (tester, 27-Nov-2026): HRMNest Sanity's test cases are not wanted in Test Lab;
    // the Phase 2 catalog import was removed and undone on the real database.
    await check('no HRMNest Sanity catalog cases, results or state history', () => {
      const { DatabaseSync } = require('node:sqlite');
      const copy = new DatabaseSync(path.join(dir, 'testlab.db'), { readOnly: true });
      const count = (sql) => copy.prepare(sql).get().n;
      try {
        assert.equal(count("SELECT COUNT(*) AS n FROM imports WHERE name = 'hrmnest-sanity-catalog'"), 0, 'import recorded');
        assert.equal(count("SELECT COUNT(*) AS n FROM test_cases WHERE source LIKE 'HRMNest Sanity catalog%' OR source LIKE '%until the HRMNest Sanity import%'"), 0, 'Sanity cases');
        assert.equal(count("SELECT COUNT(*) AS n FROM executions WHERE run_id LIKE 'sanity:%'"), 0, 'Sanity results');
        assert.equal(count("SELECT COUNT(*) AS n FROM case_state_history WHERE source = 'hrmnest-sanity'"), 0, 'Sanity state history');
      } finally { copy.close(); }
    });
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

(async () => {
  const before = fingerprint(REAL_DB);
  await ruleChecks();
  await apiChecks();
  await check('the real database was not touched', () => assert.equal(fingerprint(REAL_DB), before));
  console.log(`\n${passed} passed, ${failures.length} failed`);
  process.exit(failures.length ? 1 : 0);
})();
